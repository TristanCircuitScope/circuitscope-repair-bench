"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const F = window.CsFlash, N = window.csNor, B = window.CsBench;
  if (!F) return;
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const hex = (n, w) => "0x" + n.toString(16).toUpperCase().padStart(w || 1, "0");
  const human = (n) => n >= 1 << 20 ? +(n / (1 << 20)).toFixed(2) + " MB" : n >= 1024 ? +(n / 1024).toFixed(1) + " KB" : n + " bytes";
  const parseNum = (s) => { s = String(s || "").trim(); if (!s) return NaN; return /^0x/i.test(s) ? parseInt(s, 16) : /[a-f]/i.test(s) ? parseInt(s, 16) : parseInt(s, 10); };
  const KEY = "cs-flash";
  let pref = {}; try { pref = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch (e) { } };

  let prog = null, chip = null, info = null, busy = false, stopNow = false;
  let bufs = [], main = -1, nextId = 1;

  const sup = F.support();
  $("flKind").innerHTML = Object.keys(F.KINDS).map(k => { const K = F.KINDS[k], ok = sup[K.needs]; return `<option value="${k}"${ok ? "" : " disabled"}>${esc(K.label)}${ok ? "" : " (not in this browser)"}</option>`; }).join("");
  $("flKind").value = pref.kind && F.KINDS[pref.kind] && sup[F.KINDS[pref.kind].needs] ? pref.kind : sup.serial ? "serprog" : "practice";
  if (pref.freq) $("flFreq").value = pref.freq; if (pref.baud) $("flBaud").value = pref.baud;
  [1, 2, 4, 8, 16, 32, 64, 128].forEach(m => $("flSize").insertAdjacentHTML("beforeend", `<option value="${m << 20}">${m} MB</option>`));
  ["512", "1024"].forEach(k => $("flSize").insertAdjacentHTML("beforeend", `<option value="${k * 1024}">${k === "1024" ? "1 MB (8 Mbit)" : "512 KB"}</option>`));
  function kindUi() { const k = $("flKind").value; $("flKindHint").textContent = F.KINDS[k].hint; $("flSerOpts").hidden = k !== "serprog"; }
  $("flKind").addEventListener("change", kindUi); kindUi();
  function connUi() {
    const on = !!prog;
    $("flDot").textContent = on ? "on" : "off"; $("flDot").className = "fl-flag" + (on ? " on" : "");
    $("flDisc").hidden = !on; $("flConnect").innerHTML = on ? '<i class="fas fa-link"></i> Connect a different one' : '<i class="fas fa-link"></i> Connect';
    $("flDetect").disabled = !on || busy; actUi();
  }
  function actUi() {
    const ready = !!(prog && chip && size() && !busy);
    $("flRead").disabled = !ready; $("flErase").disabled = !ready; $("flVerify").disabled = !(ready && cur());
    $("flWrite").disabled = !(ready && cur() && $("flBackupOk").checked);
    $("flDetect").disabled = !prog || busy;
    if ($("flSave")) $("flSave").disabled = !cur() && !info;
  }
  $("flBackupOk").addEventListener("change", actUi);
  $("flConnect").addEventListener("click", async () => {
    if (busy) return;
    pref.kind = $("flKind").value; pref.freq = $("flFreq").value; pref.baud = $("flBaud").value; keep();
    await disconnect(); $("flStatus").textContent = "Connecting…";
    try {
      prog = await F.open($("flKind").value, { freq: +$("flFreq").value, baud: +$("flBaud").value });
      chip = F.chip(prog); $("flStatus").textContent = "Connected: " + prog.name + ".";
      connUi(); detect();
    } catch (e) { prog = null; chip = null; connUi(); $("flStatus").textContent = e && e.name === "NotFoundError" ? "Nothing picked." : (e.message || String(e)); }
  });
  async function disconnect() { const p = prog; prog = null; chip = null; info = null; if (p) try { await p.close(); } catch (e) { } connUi(); }
  $("flDisc").addEventListener("click", () => { if (!busy) disconnect().then(() => { $("flStatus").textContent = "Disconnected."; }); });

  const size = () => +$("flSize").value || (info && info.size) || 0;
  async function detect() {
    if (!chip || busy) return;
    $("flChipMsg").className = "fl-msg"; $("flChipMsg").textContent = "Asking the chip…";
    try {
      info = await chip.id();
      if (info.blank) { $("flChip").hidden = true; $("flChipMsg").className = "fl-msg bad"; $("flChipMsg").textContent = "No chip answered (ID " + info.id + "). Check the clip or wires, pin 1, the chip's power, and the voltage."; info = null; actUi(); return; }
      const sf = await chip.sfdpSize(); if (sf) { info.sfdp = sf; info.size = sf; }
      const st = await chip.status(); info.sr = st;
      const prot = (st & 0x9C) !== 0;
      $("flChip").hidden = false;
      $("flChip").innerHTML = `<dt>Maker</dt><dd>${esc(info.maker || "—")}</dd><dt>Chip</dt><dd>${esc(info.name || "not in the list — that's fine for most 25-series chips")}</dd>` +
        `<dt>JEDEC ID</dt><dd>${esc(info.id)}</dd><dt>Size</dt><dd>${info.size ? human(info.size) + (info.sfdp ? " (from the chip)" : " (from its ID)") : "unknown — pick it above"}</dd>` +
        `<dt>Voltage</dt><dd>${info.low ? '<span class="fl-flag bad">1.8 V chip</span>' : "3.3 V"}</dd><dt>Protection</dt><dd>${prot ? '<span class="fl-flag warn">write-protected (status ' + hex(st, 2) + ")</span>" : "none (status " + hex(st, 2) + ")"}</dd>`;
      $("flUnprot").hidden = !prot;
      $("flChipMsg").className = "fl-msg" + (info.low ? " bad" : " ok");
      $("flChipMsg").textContent = info.low ? "This is a 1.8 V chip — only read or write it through a 1.8 V adapter." : "Found it. Read it next (twice, to be sure).";
    } catch (e) { $("flChipMsg").className = "fl-msg bad"; $("flChipMsg").textContent = e.message || String(e); info = null; }
    actUi();
  }
  $("flDetect").addEventListener("click", detect);
  $("flSize").addEventListener("change", actUi);
  $("flUnprot").addEventListener("click", async () => {
    if (!confirm("Clear the chip's write-protection bits (status register to 0)? Some boards set these on purpose; you can still read without clearing them.")) return;
    try { const s = await chip.unprotect(); $("flChipMsg").textContent = "Status is now " + hex(s, 2) + "."; } catch (e) { $("flChipMsg").textContent = e.message; }
    detect();
  });

  let t0 = 0;
  function progress(done, total, what) {
    $("flBarBox").hidden = false; $("flBar").style.width = (total ? done / total * 100 : 0).toFixed(1) + "%";
    const secs = (Date.now() - t0) / 1000, rate = done / Math.max(0.05, secs), left = rate ? (total - done) / rate : 0;
    $("flProg").textContent = what + " — " + human(done) + " of " + human(total) + " · " + human(rate) + "/s" + (done < total && secs > 2 ? " · about " + (left > 90 ? Math.round(left / 60) + " min" : Math.round(left) + " s") + " left" : "");
  }
  async function job(fn) {
    if (busy) return; busy = true; stopNow = false; $("flStop").hidden = false; connUi();
    try { await fn(); }
    catch (e) { $("flProg").textContent = (e.message || String(e)); $("flWriteMsg").className = "fl-msg bad"; }
    finally { try { if (chip) await chip.finish(); } catch (e) { } busy = false; $("flStop").hidden = true; connUi(); }
  }
  $("flStop").addEventListener("click", () => { stopNow = true; });

  $("flRead").addEventListener("click", () => job(async () => {
    const n = size(); await chip.setSize(n);
    const passes = $("flTwice").checked ? 2 : 1, got = [];
    for (let p = 1; p <= passes; p++) {
      t0 = Date.now();
      const d = await chip.read(0, n, (a, b) => progress(a, b, "Reading" + (passes > 1 ? " (" + p + " of " + passes + ")" : "")), () => stopNow);
      got.push(d);
    }
    const label = (info && (info.name || info.maker) ? (info.name || info.maker).split(" (")[0] : "chip") + " read";
    const ids = got.map((d, i) => addBuf(label + (got.length > 1 ? " " + (i + 1) : ""), d, "chip"));
    setMain(ids[0]);
    if (got.length > 1) {
      const c = diffCount(got[0], got[1]);
      $("flProg").innerHTML = c.n === 0 ? '<span style="color:#22c55e;"><i class="fas fa-circle-check"></i> Both reads match byte for byte — a stable read.</span>'
        : '<span style="color:#ef4444;"><i class="fas fa-circle-xmark"></i> The two reads differ in ' + c.n.toLocaleString() + " bytes (first at " + hex(c.first) + ") — the connection isn't reliable. Re-seat the clip, lower the SPI speed, and read again.</span>";
    } else $("flProg").textContent = "Read " + human(n) + " in " + ((Date.now() - t0) / 1000).toFixed(1) + " s.";
  }));
  function diffCount(a, b) { let n = Math.abs(a.length - b.length), first = -1; const m = Math.min(a.length, b.length); for (let i = 0; i < m; i++) if (a[i] !== b[i]) { n++; if (first < 0) first = i; } return { n, first: first < 0 ? m : first }; }

  function consoleKind(b) {
    const tx = new TextDecoder("latin1").decode(b.subarray(0, 64));
    if (/^SONY (COMPUTER|INTERACTIVE) ENTERTAINMENT/i.test(tx)) return "PlayStation";
    const at = (o, arr) => arr.every((x, i) => b[o + i] === x);
    const P3 = [0, 0, 0, 0, 0x0F, 0xAC, 0xE0, 0xFF], P3s = [0, 0, 0, 0, 0xAC, 0x0F, 0xFF, 0xE0];
    if (at(0x10, P3) || at(0x10, P3s) || (b.length > 0x40020 && (at(0x40010, P3) || at(0x40010, P3s)))) return "PS3";
    if (N && N.detect(b) === "x360") return "Xbox 360";
    return null;
  }
  function addBuf(name, bytes, from) {
    const id = nextId++, ck = N ? N.analyse(bytes) : null;
    const b = { id, name, bytes, orig: bytes.slice(), from, check: ck, crc: N ? N.crc32(bytes) : "", sha: "", console: consoleKind(bytes), undo: [] };
    bufs.push(b);
    if (crypto && crypto.subtle) crypto.subtle.digest("SHA-256", bytes).then(h => { b.sha = Array.from(new Uint8Array(h), x => x.toString(16).padStart(2, "0")).join(""); drawBufs(); });
    drawBufs(); return id;
  }
  const cur = () => bufs.find(b => b.id === main) || null;
  function verdict(b) {
    const c = b.check; if (!c) return { cls: "", txt: "" };
    const bad = c.checks.filter(x => x.level === "bad"), warn = c.checks.filter(x => x.level === "warn");
    return bad.length ? { cls: "bad", txt: bad[0].title } : warn.length ? { cls: "warn", txt: warn[0].title } : { cls: "ok", txt: "Looks like a good " + (c.typeLabel || "dump") };
  }
  function drawBufs() {
    if (!bufs.length) { $("flBufs").innerHTML = '<span class="text-muted" style="font-size:.85rem;">Nothing yet — read the chip or open a .bin file.</span>'; return; }
    $("flBufs").innerHTML = bufs.map(b => {
      const v = verdict(b), edited = b.undo.length;
      return `<div class="fl-buf${b.id === main ? " main" : ""}" data-id="${b.id}">
        <input type="radio" name="flMain" ${b.id === main ? "checked" : ""} title="Make this the main dump (editor, writing)" />
        <div><b>${esc(b.name)}</b>${b.id === main ? ' <span class="fl-flag on">main</span>' : ""}${edited ? ' <span class="fl-flag warn">edited</span>' : ""}${b.console ? ' <span class="fl-flag">' + esc(b.console) + " · read-only</span>" : ""}
          <small>${human(b.bytes.length)} · CRC32 ${b.crc}${b.sha ? " · SHA-256 " + b.sha.slice(0, 16) + "…" : ""}</small>
          <span class="v ${v.cls}">${esc(v.txt)}</span>
          <details><summary style="font-size:.75rem;cursor:pointer;">All checks</summary><ul class="fl-checks">${(b.check ? b.check.checks : []).map(c => `<li class="${c.level}"><b>${esc(c.title)}</b> ${esc(c.text)}</li>`).join("")}</ul></details></div>
        <div class="fl-row"><button type="button" class="btn btn-sm btn-outline-secondary" data-a="cmp" title="Compare with main"${b.id === main ? " disabled" : ""}><i class="fas fa-code-compare"></i></button>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-a="dl" title="Download"><i class="fas fa-download"></i></button>
          <button type="button" class="btn btn-sm btn-outline-secondary" data-a="rm" title="Remove"><i class="fas fa-xmark"></i></button></div></div>`;
    }).join("");
    const opts = bufs.filter(b => b.id !== main).map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join("");
    const dv = $("flDiffWith").value; $("flDiffWith").innerHTML = '<option value="">No compare</option>' + opts; if (bufs.some(b => String(b.id) === dv && b.id !== main)) $("flDiffWith").value = dv;
    $("flRgSrc").innerHTML = bufs.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join("");
    actUi();
  }
  $("flBufs").addEventListener("click", (e) => {
    const row = e.target.closest(".fl-buf"); if (!row) return; const b = bufs.find(x => x.id === +row.dataset.id); if (!b) return;
    if (e.target.matches('input[type="radio"]')) { setMain(b.id); return; }
    const a = e.target.closest("[data-a]"); if (!a) return;
    if (a.dataset.a === "dl") B ? B.download(fileName(b), new Blob([b.bytes])) : null;
    else if (a.dataset.a === "rm") { if (b.undo.length && !confirm("Remove " + b.name + "? Your edits to it are lost.")) return; bufs = bufs.filter(x => x !== b); if (main === b.id) main = bufs.length ? bufs[0].id : -1; drawBufs(); edUi(); }
    else if (a.dataset.a === "cmp") { const m = cur(); if (!m) return; const c = diffCount(m.bytes, b.bytes);
      $("flCmp").innerHTML = c.n === 0 ? '<span style="color:#22c55e;">' + esc(b.name) + " and " + esc(m.name) + " are identical.</span>" : esc(b.name) + " differs from " + esc(m.name) + " in " + c.n.toLocaleString() + " bytes, first at " + hex(c.first) + (m.bytes.length !== b.bytes.length ? " (and the sizes differ)" : "") + ".";
      $("flDiffWith").value = String(b.id); hexDraw(); if (c.n) jump(c.first); }
  });
  const fileName = (b) => (($("flName").value.trim() || b.name).replace(/[^\w\- .]+/g, "").trim().replace(/\s+/g, "-") || "dump") + (b.undo.length ? "-edited" : "") + ".bin";
  function setMain(id) { if (main !== id) { curOff = -1; hits = []; box.scrollTop = 0; } main = id; drawBufs(); edUi(); }
  $("flFile").addEventListener("change", async () => {
    for (const f of Array.from($("flFile").files || [])) {
      if (f.size > 256 << 20) { alert(f.name + " is over 256 MB — too big for the browser."); continue; }
      const id = addBuf(f.name, new Uint8Array(await f.arrayBuffer()), "file"); if (main < 0) setMain(id);
    }
    $("flFile").value = "";
  });

  const box = $("flHex"), rowsEl = box.querySelector(".rows"), sp = box.querySelector(".sp"), RH = 20;
  let curOff = -1, nib = 0, hits = [];
  function edUi() {
    const b = cur(); $("flEdCard").hidden = !b; if (!b) return;
    $("flEdName").textContent = b.name + " · " + human(b.bytes.length) + (b.console ? " · " + b.console + " dumps are read-only here" : "");
    $("flUndo").disabled = !b.undo.length; $("flRegionBox").hidden = !!b.console;
    sp.style.height = Math.ceil(b.bytes.length / 16) * RH + "px"; hexDraw();
  }
  function hexDraw() {
    const b = cur(); if (!b) return;
    const other = bufs.find(x => String(x.id) === $("flDiffWith").value) || null; $("flDiffNext").disabled = !other;
    const first = Math.floor(box.scrollTop / RH), count = Math.ceil(box.clientHeight / RH) + 2, rows = Math.ceil(b.bytes.length / 16);
    rowsEl.style.top = first * RH + "px";
    let html = "";
    for (let r = first; r < Math.min(rows, first + count); r++) {
      const o = r * 16; let hx = "", tx = "";
      for (let i = 0; i < 16 && o + i < b.bytes.length; i++) {
        const at = o + i, v = b.bytes[at];
        const cls = (v !== b.orig[at] ? "ed " : "") + (other && other.bytes[at] !== v ? "df " : "") + (at === curOff ? "cur " : "") + (hits.length && hits[0] <= at && at < hits[0] + hits[1] ? "hit " : "") + (v === 0xFF ? "ff" : "");
        hx += `<span data-o="${at}" class="${cls}">${v.toString(16).toUpperCase().padStart(2, "0")}</span>`;
        tx += `<span data-o="${at}" class="${cls}">${v >= 32 && v < 127 ? esc(String.fromCharCode(v)) : "."}</span>`;
      }
      html += `<div class="r"><span class="a">${o.toString(16).toUpperCase().padStart(8, "0")}</span><span class="b">${hx}</span><span class="t">${tx}</span></div>`;
    }
    rowsEl.innerHTML = html;
  }
  box.addEventListener("scroll", hexDraw);
  box.addEventListener("click", (e) => { const s = e.target.closest("[data-o]"); if (!s) return; curOff = +s.dataset.o; nib = 0; box.focus(); hexDraw(); $("flEdMsg").textContent = "Offset " + hex(curOff) + " = " + hex(cur().bytes[curOff], 2); });
  function jump(o) { const b = cur(); if (!b) return; o = Math.max(0, Math.min(b.bytes.length - 1, o)); curOff = o; nib = 0; box.scrollTop = Math.max(0, Math.floor(o / 16) * RH - box.clientHeight / 3); hexDraw(); }
  box.addEventListener("keydown", (e) => {
    const b = cur(); if (!b || curOff < 0) return;
    const mv = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16, PageUp: -256, PageDown: 256 }[e.key];
    if (mv) { e.preventDefault(); jump(curOff + mv); return; }
    if (/^[0-9a-f]$/i.test(e.key)) {
      e.preventDefault();
      if (b.console) { $("flEdMsg").textContent = b.console + " dumps can't be edited here — read, check, save and write them back as they are."; return; }
      const v = parseInt(e.key, 16), old = b.bytes[curOff], nv = nib === 0 ? (v << 4) | (old & 15) : (old & 0xF0) | v;
      if (nib === 0) b.undo.push([curOff, old]);
      b.bytes[curOff] = nv;
      if (nib === 1) { nib = 0; jump(curOff + 1); } else { nib = 1; hexDraw(); }
      changedBuf(b);
    }
  });
  function changedBuf(b) {
    b.sha = ""; $("flUndo").disabled = !b.undo.length;
    clearTimeout(changedBuf.t);
    changedBuf.t = setTimeout(() => {
      b.crc = N ? N.crc32(b.bytes) : ""; b.check = N ? N.analyse(b.bytes) : null; drawBufs();
      if (crypto && crypto.subtle) crypto.subtle.digest("SHA-256", b.bytes).then(h => { b.sha = Array.from(new Uint8Array(h), x => x.toString(16).padStart(2, "0")).join(""); drawBufs(); });
    }, 600);
  }
  $("flUndo").addEventListener("click", () => {
    const b = cur(); if (!b || !b.undo.length) return;
    const u = b.undo.pop();
    if (u.region) b.bytes.set(u.region, u.at); else b.bytes[u[0]] = u[1];
    jump(u.region ? u.at : u[0]); changedBuf(b);
  });
  $("flGo").addEventListener("keydown", (e) => { if (e.key === "Enter") { const o = parseNum($("flGo").value); if (isFinite(o)) jump(o); } });
  function needle() {
    const s = $("flFind").value.trim(); if (!s) return null;
    if (/^([0-9a-f]{2}\s*)+$/i.test(s) && s.replace(/\s+/g, "").length % 2 === 0) return Uint8Array.from(s.replace(/\s+/g, "").match(/../g).map(x => parseInt(x, 16)));
    return new TextEncoder().encode(s);
  }
  function findNext() {
    const b = cur(), nd = needle(); if (!b || !nd) return;
    const from = curOff + 1, n = b.bytes.length;
    for (let k = 0; k < n; k++) {
      const i = (from + k) % n; if (b.bytes[i] !== nd[0]) continue;
      let ok = true; for (let j = 1; j < nd.length; j++) if (b.bytes[i + j] !== nd[j]) { ok = false; break; }
      if (ok) { hits = [i, nd.length]; jump(i); $("flEdMsg").textContent = "Found at " + hex(i) + "."; return; }
    }
    hits = []; $("flEdMsg").textContent = "Not found."; hexDraw();
  }
  $("flFindBtn").addEventListener("click", findNext); $("flFind").addEventListener("keydown", (e) => { if (e.key === "Enter") findNext(); });
  $("flDiffWith").addEventListener("change", hexDraw);
  $("flDiffNext").addEventListener("click", () => {
    const b = cur(), o = bufs.find(x => String(x.id) === $("flDiffWith").value); if (!b || !o) return;
    const n = Math.min(b.bytes.length, o.bytes.length);
    for (let k = 1; k <= n; k++) { const i = (curOff + k + n) % n; if (b.bytes[i] !== o.bytes[i]) { jump(i); $("flEdMsg").textContent = "Difference at " + hex(i) + ": " + hex(b.bytes[i], 2) + " here, " + hex(o.bytes[i], 2) + " there."; return; } }
    $("flEdMsg").textContent = "No differences.";
  });
  function region(fill) {
    const b = cur(); if (!b || b.console) return;
    const len = parseNum($("flRgLen").value), to = parseNum($("flRgTo").value);
    if (!(len > 0) || !(to >= 0) || to + len > b.bytes.length) { $("flEdMsg").textContent = "Check the length and the 'to' offset (they must fit inside the main dump)."; return; }
    let data;
    if (fill) data = new Uint8Array(len).fill(0xFF);
    else {
      const src = bufs.find(x => String(x.id) === $("flRgSrc").value), from = parseNum($("flRgFrom").value);
      if (!src || !(from >= 0) || from + len > src.bytes.length) { $("flEdMsg").textContent = "Check the source dump and its 'at' offset."; return; }
      if (src.console) { $("flEdMsg").textContent = "Copying out of console dumps isn't allowed here."; return; }
      data = src.bytes.slice(from, from + len);
    }
    b.undo.push({ region: b.bytes.slice(to, to + len), at: to });
    b.bytes.set(data, to); jump(to); changedBuf(b);
    $("flEdMsg").textContent = (fill ? "Filled " : "Copied ") + human(len) + " at " + hex(to) + ". Undo puts it back.";
  }
  $("flRgCopy").addEventListener("click", () => region(false)); $("flRgFill").addEventListener("click", () => region(true));

  $("flWrite").addEventListener("click", () => {
    const b = cur(), n = size(); if (!b) return;
    if (b.bytes.length !== n) { $("flWriteMsg").className = "fl-msg bad"; $("flWriteMsg").textContent = "The main dump is " + human(b.bytes.length) + " but the chip is " + human(n) + " — they must be the same size."; return; }
    const v = verdict(b);
    if (!confirm("Write \"" + b.name + "\" (" + human(n) + ") to the chip?\n\n" + (v.cls === "bad" ? "Warning: the checker says: " + v.txt + "\n\n" : "") + "Only blocks that differ are erased and written; each is read back and checked.")) return;
    job(async () => {
      $("flWriteMsg").className = "fl-msg"; $("flWriteMsg").textContent = "Writing…";
      await chip.setSize(n); t0 = Date.now();
      const r = await chip.write(b.bytes, (a, t) => progress(a, t, "Writing and checking"), () => stopNow);
      $("flWriteMsg").className = "fl-msg ok";
      $("flWriteMsg").textContent = "Written and verified in " + ((Date.now() - t0) / 1000).toFixed(1) + " s — " + human(r.programmed) + " written, " + human(r.erased) + " erased, " + human(r.skipped) + " already the same.";
      lastWrite = { name: b.name, crc: b.crc, at: new Date().toISOString() };
    });
  });
  let lastWrite = null;
  $("flVerify").addEventListener("click", () => {
    const b = cur(); if (!b) return;
    job(async () => {
      await chip.setSize(size()); t0 = Date.now();
      const r = await chip.verify(b.bytes, (a, t) => progress(a, t, "Verifying"), () => stopNow);
      $("flWriteMsg").className = "fl-msg " + (r.ok ? "ok" : "bad");
      $("flWriteMsg").textContent = r.ok ? "The chip matches " + b.name + " exactly." : "The chip differs from " + b.name + " at " + hex(r.at) + ".";
    });
  });
  $("flErase").addEventListener("click", () => {
    if (!confirm("Erase the WHOLE chip? Everything on it becomes FF. Make sure you have a backup.")) return;
    job(async () => {
      $("flWriteMsg").className = "fl-msg"; $("flWriteMsg").textContent = "Erasing — a big chip can take a few minutes…";
      await chip.eraseChip(ms => { $("flProg").textContent = "Erasing… " + Math.round(ms / 1000) + " s"; });
      $("flWriteMsg").className = "fl-msg ok"; $("flWriteMsg").textContent = "Erased.";
    });
  });

  function summary() {
    const b = cur(), parts = [];
    if (info) parts.push((info.maker || "") + " " + (info.name ? info.name.split(" (")[0] : "") + " (" + info.id + ")");
    if (b) parts.push(b.name + ", " + human(b.bytes.length) + ", CRC32 " + b.crc + (verdict(b).txt ? ", " + verdict(b).txt : ""));
    if (lastWrite) parts.push("written: " + lastWrite.name + " (CRC32 " + lastWrite.crc + ")");
    return parts.join(" · ").replace(/\s+/g, " ").trim();
  }
  if ($("flSave")) $("flSave").addEventListener("click", () => {
    const b = cur(), btn = $("flSave"); btn.disabled = true; $("flSaved").textContent = "Saving…";
    const name = $("flName").value.trim();
    B.saveLog({ tool: "flash", summary: ((name ? name + ": " : "") + summary()).slice(0, 300),
      data: JSON.stringify({ name, programmer: prog ? prog.name : null, chip: info ? { id: info.id, maker: info.maker, name: info.name, size: info.size, low: info.low, status: info.sr } : null,
        dumps: bufs.map(x => ({ name: x.name, from: x.from, size: x.bytes.length, crc32: x.crc, sha256: x.sha, edited: x.undo.length > 0, type: x.check && x.check.typeLabel, checks: x.check ? x.check.checks.map(c => ({ level: c.level, title: c.title })) : [] })),
        written: lastWrite }) })
      .then(d => { $("flSaved").innerHTML = d.ok ? 'Saved — <a href="' + esc(d.url) + '">open your repair log</a>' : esc(d.error || "Couldn't save."); })
      .finally(() => { btn.disabled = false; });
  });
  if (window.csRepair) window.csRepair.button($("flActs"), () => (cur() || info) ? { tool: "flash", title: $("flName").value.trim() || "Flash chip" + (info && info.name ? ": " + info.name.split(" (")[0] : ""), summary: summary() } : null);

  connUi(); drawBufs();
  window.csFlashTool = { bufs: () => bufs, info: () => info, main: () => cur(), prog: () => prog };
})();
