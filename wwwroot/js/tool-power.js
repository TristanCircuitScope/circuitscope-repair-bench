"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const B = window.CsBench, P = window.CsPsu;
  if (!B || !P) return;
  const esc = B.esc, CFG = window.CS_POWER || {};
  const COLORS = ["#f59e0b", "#4cc9f0", "#a78bfa", "#22c55e", "#f472b6"];
  let cur = null, all = [], cap = null, lastCap = null, board = CFG.board || null, refs = [], picked = new Set();
  const graph = B.Graph($("pwGraph"), { window: 30, unit: "A", unit2: "V", color: "#f59e0b", color2: "#4cc9f0" });

  const sup = P.support();
  $("pwKind").innerHTML = Object.keys(P.KINDS).map(k => { const K = P.KINDS[k], ok = sup[K.needs]; return `<option value="${k}"${ok ? "" : " disabled"}>${esc(K.label)}${ok ? "" : " (not in this browser)"}</option>`; }).join("");
  const lk = P.lastKind(); $("pwKind").value = lk && P.KINDS[lk] && sup[P.KINDS[lk].needs] ? lk : (Object.keys(P.KINDS).find(k => sup[P.KINDS[k].needs]) || "demo");
  $("pwProf").innerHTML = Object.keys(P.SCPI_PROFILES).map(k => `<option value="${k}">${esc(P.SCPI_PROFILES[k].label)}</option>`).join("");
  const M = typeof CsMeter !== "undefined" ? CsMeter : null;
  if (M) { const ms = M.support(); $("pwMeterKind").innerHTML = Object.keys(M.KINDS).map(k => `<option value="${k}"${ms[M.KINDS[k].needs] ? "" : " disabled"}>${esc(M.KINDS[k].label)}</option>`).join(""); }
  function kindUi() {
    const k = $("pwKind").value;
    $("pwKindHint").textContent = (P.KINDS[k] || {}).hint || "";
    $("pwScpi").hidden = !(k === "scpi" || k === "usbtmc"); $("pwBaudWrap").hidden = k !== "scpi";
    $("pwMeterOpts").hidden = k !== "meter";
  }
  $("pwKind").addEventListener("change", kindUi); kindUi();
  $("pwConnect").addEventListener("click", async () => {
    $("pwStatus").textContent = "Connecting…";
    try { await P.connect($("pwKind").value, { profile: $("pwProf").value, baud: $("pwBaud").value, meterKind: $("pwMeterKind").value, volts: parseFloat($("pwSupplyV").value) || null }); }
    catch (e) { $("pwStatus").textContent = e.message || String(e); }
  });
  $("pwDisc").addEventListener("click", () => P.disconnect());
  $("pwSupplyV").addEventListener("change", () => { const d = P.device(); if (d && d.setSupply) d.setSupply(parseFloat($("pwSupplyV").value) || null); });

  P.onStatus((s) => {
    const on = s.state === "on", d = P.device(), ctl = on && d && d.caps && d.caps.set;
    $("pwDot").textContent = on ? "connected" : s.state === "connecting" ? "connecting…" : "off"; $("pwDot").className = "pw-flag" + (on ? " on" : "");
    $("pwDisc").hidden = !on; $("pwConnect").innerHTML = on ? '<i class="fas fa-link"></i> Connect a different one' : '<i class="fas fa-link"></i> Connect';
    $("pwStatus").textContent = on ? "Connected: " + (s.name || "") + (s.message ? " — " + s.message : "") : (s.message || "");
    $("pwCtl").hidden = !ctl; $("pwSafety").hidden = !ctl; $("pwAutoOnWrap").hidden = !(on && d && d.caps.output);
    $("pwCap").disabled = !on;
    if (!on) { cur = null; render(); }
  });

  let filled = false;
  P.onReading((r) => {
    cur = r; all.push(r); if (all.length > 200000) all.splice(0, 50000);
    graph.add(r.t, isFinite(r.i) ? r.i : NaN, r.v != null && isFinite(r.v) ? r.v : null);
    if (!filled && r.vset != null) { $("pwVset").value = r.vset; $("pwIset").value = r.iset; filled = true; }
    if (cap) capture(r);
    render();
    B.live("power", { i: r.i, v: r.v, p: r.p, on: r.on, cc: r.cc, t: r.t });
  });
  function render() {
    const r = cur;
    $("pwI").textContent = r && isFinite(r.i) ? B.fmt(r.i, "A") : "—";
    $("pwV").textContent = r && r.v != null && isFinite(r.v) ? B.fmt(r.v, "V") : "—";
    $("pwP").textContent = r && r.p != null && isFinite(r.p) ? B.fmt(r.p, "W") : "—";
    const fl = [];
    if (!r) fl.push('<span class="pw-flag">' + (P.status().state === "on" ? "Waiting for a reading…" : "Not connected") + "</span>");
    else {
      if (r.on === true) fl.push('<span class="pw-flag on">Output on</span>'); else if (r.on === false) fl.push('<span class="pw-flag">Output off</span>');
      if (r.cc === true) fl.push('<span class="pw-flag warn">CC — at the current limit</span>'); else if (r.cc === false && r.on) fl.push('<span class="pw-flag">CV</span>');
      if (r.prot) fl.push('<span class="pw-flag bad">' + esc(r.prot) + " tripped</span>");
      if (r.vset != null) fl.push('<span class="pw-flag">Set ' + esc(B.fmt(r.vset, "V")) + " · " + esc(B.fmt(r.iset, "A")) + "</span>");
      if (r.vin != null) fl.push('<span class="pw-flag">Input ' + esc(B.fmt(r.vin, "V")) + "</span>");
      if (r.dp != null) fl.push('<span class="pw-flag">D+ ' + r.dp.toFixed(2) + " V · D− " + r.dn.toFixed(2) + " V</span>");
      if (r.temp != null) fl.push('<span class="pw-flag">' + r.temp.toFixed(1) + " °C</span>");
    }
    $("pwFlags").innerHTML = fl.join("");
    const ob = $("pwOut"); if (r && r.on != null) { ob.classList.toggle("on", !!r.on); ob.innerHTML = '<i class="fas fa-power-off"></i> Output ' + (r.on ? "on" : "off"); }
  }
  setInterval(() => graph.draw(), 200);
  $("pwWin").addEventListener("change", () => graph.setWindow(+$("pwWin").value));
  $("pwCsv").addEventListener("click", () => {
    if (!all.length) return;
    B.csv("power-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".csv", [["time", "volts", "amps", "watts", "output", "cc"]].concat(all.map(r => [new Date(r.t).toISOString(), r.v, r.i, r.p, r.on, r.cc])));
  });

  function num(id) { const v = parseFloat(String($(id).value).replace(",", ".")); return isFinite(v) ? v : null; }
  $("pwApply").addEventListener("click", async () => {
    const d = P.device(); if (!d || !d.caps.set) return;
    const v = num("pwVset"), a = num("pwIset");
    if (v != null && v > 20 && !confirm("Set the output to " + v + " V? Most console and phone boards want 5–20 V.")) return;
    try { if (v != null) await d.setVolt(v); if (a != null) await d.setCurr(a); $("pwStatus").textContent = "Set " + (v != null ? v + " V " : "") + (a != null ? a + " A limit" : ""); }
    catch (e) { $("pwStatus").textContent = e.message; }
  });
  $("pwOut").addEventListener("click", async () => {
    const d = P.device(); if (!d || !d.caps.output) return;
    const want = !(cur && cur.on);
    try { await d.output(want); } catch (e) { $("pwStatus").textContent = e.message; }
  });

  $("pwCap").addEventListener("click", async () => {
    if (cap) { finish(); return; }
    const d = P.device(); if (!d) return;
    const secs = +$("pwDur").value, auto = d.caps.output && $("pwAutoOn").checked;
    cap = { secs, t0: null, pts: [], volts: cur && cur.v, src: d.name, armed: !auto, auto };
    $("pwCap").innerHTML = '<i class="fas fa-stop"></i> Stop'; $("pwRes").hidden = true;
    if (auto) {
      $("pwCapMsg").textContent = "Switching the output off and on…";
      try { if (cur && cur.on) { await d.output(false); await new Promise(r => setTimeout(r, 1200)); } cap.t0 = Date.now(); await d.output(true); $("pwCapMsg").textContent = "Recording…"; }
      catch (e) { cap = null; $("pwCapMsg").textContent = e.message; $("pwCap").innerHTML = '<i class="fas fa-circle"></i> Capture'; }
    } else $("pwCapMsg").textContent = "Waiting for the current to start (above 5 mA) — power the board now.";
  });
  function capture(r) {
    if (!isFinite(r.i)) return;
    if (cap.armed && cap.t0 == null) { if (r.i > 0.005) cap.t0 = r.t - 50; else return; $("pwCapMsg").textContent = "Recording…"; }
    if (cap.t0 == null || r.t < cap.t0) return;
    cap.pts.push([r.t - cap.t0, r.i]); if (r.v != null && isFinite(r.v) && r.v > 0) cap.volts = r.v;
    if (r.t - cap.t0 >= cap.secs * 1000) finish();
  }
  function analyse(pts, secs, limit) {
    const is = pts.map(p => p[1]), peak = Math.max(...is), tail = is.slice(Math.floor(is.length * 0.8)).sort((a, b) => a - b), settled = tail[tail.length >> 1] || 0;
    const steps = []; let lvl = null, since = 0, lo = 0, sum = 0;
    for (let k = 0; k < pts.length; k++) {
      sum += pts[k][1]; while (pts[lo][0] < pts[k][0] - 200) { sum -= pts[lo][1]; lo++; }
      const m = sum / (k - lo + 1);
      if (lvl == null) { lvl = m; since = pts[k][0]; continue; }
      if (Math.abs(m - lvl) > Math.max(0.02, Math.abs(lvl) * 0.15)) { if (pts[k][0] - since >= 400 && (!steps.length || Math.abs(steps[steps.length - 1].a - lvl) > 0.01)) steps.push({ t: since, a: lvl }); lvl = m; since = pts[k][0]; }
      else lvl = lvl * 0.9 + m * 0.1;
    }
    if (lvl != null && (!steps.length || Math.abs(steps[steps.length - 1].a - lvl) > 0.01)) steps.push({ t: since, a: lvl });
    const hints = [];
    const atLimit = limit && pts.filter(p => p[1] >= limit * 0.97).length * (secs * 1000 / Math.max(1, pts.length)) > 500;
    if (atLimit) hints.push("It sat at the current limit — a short or a very heavy load. With the limit low, feel or use a thermal camera / isopropyl to find the part getting warm, and check the rail in diode mode.");
    if (peak < 0.005) hints.push("It drew almost nothing — power isn't getting in: check the fuse, the power connector and switch, and the input MOSFET; some boards also wait for the power button.");
    else if (settled < Math.max(0.005, peak * 0.1) && peak > 0.05) hints.push("It started, then the current dropped back to almost nothing — something shut it down (protection, or a rail that failed and turned the rest off). Compare where it stopped with a known-good curve, and read the error log if the board has one.");
    else if (!atLimit) hints.push("Compare it with a known-good curve for this board: the step where yours differs points to the stage that failed (standby, main rails, CPU/GPU, booting).");
    return { peak, settled, steps, hints };
  }
  function finish() {
    const c = cap; cap = null;
    $("pwCap").innerHTML = '<i class="fas fa-circle"></i> Capture';
    if (!c || c.pts.length < 3) { $("pwCapMsg").textContent = "Nothing recorded — was the board getting power?"; return; }
    const limit = cur && cur.iset;
    const a = analyse(c.pts, c.secs, limit);
    lastCap = { name: "", t: Date.now(), volts: c.volts || null, secs: c.secs, src: c.src, pts: c.pts, peak: a.peak, settled: a.settled, steps: a.steps };
    $("pwCapMsg").textContent = "Recorded " + c.pts.length + " readings over " + (c.pts[c.pts.length - 1][0] / 1000).toFixed(1) + " s.";
    $("pwRes").hidden = false; $("pwResActs").hidden = false; $("pwCmp").hidden = false;
    $("pwRes").innerHTML = `<div class="pw-row" style="gap:1.2rem;"><span>Peak <b>${esc(B.fmt(a.peak, "A"))}</b></span><span>Settles at <b>${esc(B.fmt(a.settled, "A"))}</b></span>` +
      (c.volts ? `<span>at <b>${esc(B.fmt(c.volts, "V"))}</b></span>` : "") + `<span>${a.steps.length} stage${a.steps.length === 1 ? "" : "s"}</span></div>` +
      (a.steps.length ? '<div style="font-size:.85rem;color:var(--text2);margin-top:.3rem;">' + a.steps.map(s => (s.t / 1000).toFixed(1) + " s: " + esc(B.fmt(s.a, "A"))).join(" → ") + "</div>" : "") +
      "<ul>" + a.hints.map(h => "<li>" + esc(h) + "</li>").join("") + "</ul>";
    if ($("pwShare")) $("pwShare").disabled = !$("pwShWorks").checked;
    drawCmp();
    if (window.csRepair && window.csRepair.active()) {
      B.addToRepair({ tool: "power", title: "Start-up current: peak " + B.fmt(a.peak, "A") + ", settles " + B.fmt(a.settled, "A"), summary: (c.volts ? B.fmt(c.volts, "V") + " supply · " : "") + a.steps.map(s => (s.t / 1000).toFixed(1) + "s " + B.fmt(s.a, "A")).join(" → ") + (a.hints[0] ? " · " + a.hints[0] : "") }).catch(() => { });
    }
    B.live("power-capture", { peak: a.peak, settled: a.settled, steps: a.steps.length });
  }

  const KEY = "cs-power-curves";
  function mine() { try { return JSON.parse(localStorage.getItem(KEY) || "[]") || []; } catch (e) { return []; } }
  function keepMine(list) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(-20))); } catch (e) { alert("This browser couldn't keep it (storage full or private mode)."); } }
  $("pwKeep").addEventListener("click", () => {
    if (!lastCap) return;
    const list = mine(); const c = Object.assign({}, lastCap, { id: "m" + Date.now().toString(36), name: $("pwName").value.trim() || new Date(lastCap.t).toLocaleString(), pts: decimate(lastCap.pts, 1200) });
    list.push(c); keepMine(list); picked.add(c.id); drawLists(); drawCmp();
  });
  function decimate(pts, n) { if (pts.length <= n) return pts.map(p => [Math.round(p[0]), +p[1].toFixed(5)]); const out = [], step = pts.length / n; for (let k = 0; k < n; k++) { const p = pts[Math.floor(k * step)]; out.push([Math.round(p[0]), +p[1].toFixed(5)]); } return out; }
  function drawLists() {
    const m = mine();
    $("pwMine").innerHTML = m.length ? m.slice().reverse().map(c => item(c.id, c.name, `peak ${B.fmt(c.peak, "A")} · settles ${B.fmt(c.settled, "A")}${c.volts ? " · " + B.fmt(c.volts, "V") : ""}`, true)).join("") : '<span class="text-muted" style="font-size:.85rem;">None yet.</span>';
    $("pwRefs").innerHTML = !board ? '<span class="text-muted" style="font-size:.85rem;">Pick a board to see them.</span>'
      : refs.length ? refs.map(c => item("r" + c.id, c.title + (c.waiting ? " (waiting for a moderator)" : ""), `peak ${B.fmt(c.peak, "A")} · settles ${B.fmt(c.settled, "A")} · ${B.fmt(c.volts, "V")}${c.by ? " · " + c.by : ""}${c.date ? " · " + c.date : ""}`, false)).join("")
      : '<span class="text-muted" style="font-size:.85rem;">No curves for this board yet' + (B.signedIn() ? " — share yours once you've captured a working one." : ".") + "</span>";
  }
  function colorOf(id) { const ids = [...picked]; const k = ids.indexOf(id); return COLORS[(k + 1) % COLORS.length]; }
  function item(id, title, sub, del) {
    return `<label class="pw-item"><input type="checkbox" data-pick="${esc(id)}"${picked.has(id) ? " checked" : ""}><i class="sw" style="background:${picked.has(id) ? colorOf(id) : "transparent"}"></i><span style="flex:1;min-width:0;">${esc(title)}<br><small>${esc(sub)}</small></span>` +
           (del ? `<button type="button" class="btn btn-sm btn-link" data-del="${esc(id)}" title="Remove">×</button>` : "") + "</label>";
  }
  document.addEventListener("change", (e) => {
    const id = e.target.getAttribute && e.target.getAttribute("data-pick"); if (!id) return;
    if (e.target.checked) { if (picked.size >= 4) { e.target.checked = false; return; } picked.add(id); } else picked.delete(id);
    drawLists(); drawCmp();
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-del]"); if (!b) return; e.preventDefault();
    keepMine(mine().filter(c => c.id !== b.getAttribute("data-del"))); picked.delete(b.getAttribute("data-del")); drawLists(); drawCmp();
  });
  function curves() {
    const out = [];
    if (lastCap) out.push({ name: "This capture", pts: lastCap.pts, color: COLORS[0] });
    const m = mine();
    for (const id of picked) {
      if (id[0] === "m") { const c = m.find(x => x.id === id); if (c) out.push({ name: c.name, pts: c.pts, color: colorOf(id) }); }
      else { const c = refs.find(x => "r" + x.id === id); if (c) { let pts = c.pts; if (!pts) { try { pts = JSON.parse(c.data); } catch (e) { pts = []; } c.pts = pts; } out.push({ name: "Known-good: " + c.title, pts, color: colorOf(id), dash: true }); } }
    }
    return out;
  }
  function drawCmp() {
    const cv = $("pwCmp"), list = curves(); if (!list.length) { cv.hidden = true; return; }
    cv.hidden = false;
    const r = cv.getBoundingClientRect(), dpr = devicePixelRatio || 1; cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    const c = cv.getContext("2d"), W = cv.width, H = cv.height, L = 62 * dpr, R = 10 * dpr, T = 22 * dpr, Bt = 22 * dpr;
    const tmax = Math.max(...list.map(s => s.pts.length ? s.pts[s.pts.length - 1][0] : 0), 1000), amax = Math.max(...list.map(s => Math.max(0, ...s.pts.map(p => p[1]))), 0.01) * 1.1;
    c.clearRect(0, 0, W, H); c.font = (11 * dpr) + "px system-ui,sans-serif"; c.fillStyle = "#94a3b8"; c.strokeStyle = "rgba(148,163,184,.18)";
    for (let k = 0; k <= 4; k++) { const y = T + (H - T - Bt) * k / 4; c.beginPath(); c.moveTo(L, y); c.lineTo(W - R, y); c.stroke(); c.textAlign = "right"; c.fillText(B.fmt(amax * (1 - k / 4), "A"), L - 4 * dpr, y + 4 * dpr); }
    c.textAlign = "center"; for (let k = 0; k <= 5; k++) c.fillText((tmax / 1000 * k / 5).toFixed(1) + " s", L + (W - L - R) * k / 5, H - 6 * dpr);
    let lx = L;
    list.forEach(s => {
      c.strokeStyle = s.color; c.lineWidth = 2 * dpr; c.setLineDash(s.dash ? [6 * dpr, 4 * dpr] : []); c.beginPath();
      s.pts.forEach((p, k) => { const x = L + (W - L - R) * p[0] / tmax, y = T + (H - T - Bt) * (1 - p[1] / amax); if (!k) c.moveTo(x, y); else c.lineTo(x, y); });
      c.stroke(); c.setLineDash([]);
      c.fillStyle = s.color; c.textAlign = "left"; const label = s.name.length > 34 ? s.name.slice(0, 33) + "…" : s.name; c.fillText("■ " + label, lx, 13 * dpr); lx += c.measureText("■ " + label).width + 14 * dpr;
    });
  }
  window.addEventListener("resize", drawCmp);

  let bt = 0;
  $("pwBoardQ").addEventListener("input", () => {
    clearTimeout(bt); const q = $("pwBoardQ").value.trim();
    bt = setTimeout(() => {
      if (q.length < 2) { $("pwBoardSug").hidden = true; return; }
      fetch("/api/search?q=" + encodeURIComponent(q)).then(r => r.json()).then(d => {
        const bs = d.boards || [];
        $("pwBoardSug").innerHTML = bs.map(b => `<button type="button" data-b="${b.boardId}" data-n="${esc(b.boardName)}">${esc(b.boardName)}${b.modelNumber ? ' <small class="text-muted">' + esc(b.modelNumber) + "</small>" : ""}</button>`).join("") || '<div style="padding:.4rem .6rem;" class="text-muted">No boards match.</div>';
        $("pwBoardSug").hidden = false;
      }).catch(() => { });
    }, 250);
  });
  $("pwBoardSug").addEventListener("click", (e) => { const b = e.target.closest("[data-b]"); if (!b) return; setBoard({ id: +b.getAttribute("data-b"), name: b.getAttribute("data-n") }); $("pwBoardSug").hidden = true; });
  function setBoard(b) {
    board = b; $("pwBoardQ").value = b.name; refs = []; drawLists();
    fetch("/tools/power/profiles?board=" + b.id).then(r => r.json()).then(d => {
      refs = (d.profiles || []).map(p => Object.assign(p, { pts: null }));
      if (CFG.curve) { const want = refs.find(p => String(p.id) === String(CFG.curve)); if (want) picked.add("r" + want.id); CFG.curve = null; }
      $("pwBoardMsg").textContent = refs.length ? refs.length + " curve" + (refs.length === 1 ? "" : "s") + " for " + b.name + "." : "";
      drawLists(); drawCmp();
    }).catch(() => { $("pwBoardMsg").textContent = "Couldn't load the curves."; });
  }
  if (board) setBoard(board); else drawLists();

  if ($("pwSave")) $("pwSave").addEventListener("click", () => {
    if (!lastCap) return; const b = $("pwSave"); b.disabled = true; $("pwSaved").textContent = "Saving…";
    const name = $("pwName").value.trim();
    B.saveLog({ tool: "power", deviceName: board ? board.name : null, boardId: board ? board.id : null,
      summary: ((name ? name + ": " : "") + "peak " + B.fmt(lastCap.peak, "A") + ", settles " + B.fmt(lastCap.settled, "A") + (lastCap.volts ? " at " + B.fmt(lastCap.volts, "V") : "")).slice(0, 300),
      data: JSON.stringify({ name, supply: lastCap.src, volts: lastCap.volts, seconds: lastCap.secs, peak: lastCap.peak, settled: lastCap.settled, steps: lastCap.steps, curve: decimate(lastCap.pts, 1500) }) })
      .then(d => { $("pwSaved").innerHTML = d.ok ? 'Saved — <a href="' + esc(d.url) + '">open your repair log</a>' : esc(d.error || "Couldn't save."); })
      .finally(() => { b.disabled = false; });
  });
  $("pwCapCsv").addEventListener("click", () => { if (lastCap) B.csv("startup-current.csv", [["ms", "amps"]].concat(lastCap.pts)); });
  if ($("pwShWorks")) $("pwShWorks").addEventListener("change", () => { $("pwShare").disabled = !($("pwShWorks").checked && lastCap); });
  if ($("pwShare")) $("pwShare").addEventListener("click", () => {
    if (!lastCap) return; if (!board) { $("pwShMsg").textContent = "Pick the board above first."; return; }
    $("pwShare").disabled = true; $("pwShMsg").textContent = "Sending…";
    fetch("/tools/power/share", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", RequestVerificationToken: B.token() },
      body: JSON.stringify({ boardId: board.id, title: $("pwShTitle").value, notes: $("pwShNotes").value, volts: lastCap.volts || 0, peak: lastCap.peak, settled: lastCap.settled, seconds: lastCap.secs, source: lastCap.src, data: decimate(lastCap.pts, 1200), working: $("pwShWorks").checked }) })
      .then(r => r.json()).then(d => { $("pwShMsg").textContent = d.ok ? (d.live ? "Shared — it's live." : "Sent — a moderator checks it before it shows to others.") : (d.error || "Couldn't share."); if (d.ok) setBoard(board); })
      .catch(() => { $("pwShMsg").textContent = "Couldn't share — try again."; }).finally(() => { $("pwShare").disabled = false; });
  });
  if (window.csRepair) window.csRepair.button($("pwResActs"), () => lastCap ? { tool: "power", title: "Start-up current: peak " + B.fmt(lastCap.peak, "A") + ", settles " + B.fmt(lastCap.settled, "A"), summary: lastCap.steps.map(s => (s.t / 1000).toFixed(1) + "s " + B.fmt(s.a, "A")).join(" → ") } : null);

  render();
  window.csPowerTool = { last: () => lastCap, cur: () => cur, analyse };
})();
