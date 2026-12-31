"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const B = window.CsBench, M = typeof CsMeter !== "undefined" ? CsMeter : null;
  if (!B || !M) return;
  const esc = B.esc;
  const MODE_NAMES = { dcv: "V DC", acv: "V AC", dca: "A DC", aca: "A AC", ohm: "Resistance", cont: "Continuity", diode: "Diode", cap: "Capacitance", ind: "Inductance", hz: "Frequency", duty: "Duty cycle", tc: "Temperature", tf: "Temperature", hfe: "hFE" };
  const PRE = { n: 1e-9, "µ": 1e-6, u: 1e-6, m: 1e-3, "": 1, k: 1e3, K: 1e3, M: 1e6 };

  let cur = null, held = null, rel = null, all = [], stats = null, logs = [], demoTimer = 0, modeKey = "";
  let autoArmed = true, lastAutoAt = 0, recTimer = 0, alarmOn = false, beeping = null;
  const graph = B.Graph($("mtGraph"), { window: 120 });
  const S = window.CsSounds || null, beeper = B.Beeper();
  if (S) S.button($("mtSounds"));
  const snd = {
    on(slot) { if (S) S.start(slot); else beeper.on(slot === "cont" ? 2600 : 900); },
    off(slot) { if (S) S.stop(slot); else beeper.off(); },
    once(slot) { if (S) S.play(slot); else beeper.chirp(1600, 90); }
  };

  const FUNCS = [
    ["dcv", "V", "DC volts", "Black probe on ground, red on the point. The board needs power for voltages."],
    ["acv", "V~", "AC volts", "Mains, transformer and AC adapter outputs. Take great care near mains — keep one hand away."],
    ["ohm", "Ω", "Resistance", "Power off first. Readings on a powered board are wrong and can damage the meter; parts around it on the board change the reading too."],
    ["cont", "))", "Continuity", "Power off. The meter beeps on a low resistance (under about 30–50 Ω on most meters) — tick \"Beep on continuity\" to hear it here as well."],
    ["diode", "▶|", "Diode", "Power off. Boardview diode readings are usually taken \"to ground\": red probe on ground, black on the point. OL means open; near 0 means a short."],
    ["cap", "F", "Capacitance", "Power off and discharge the capacitor first. On the board, parts in parallel can change the reading."],
    ["dca", "A", "DC amps", "Current: move the red lead to the A or mA socket and put the meter in series — break the circuit and let the current go through the meter. Not sure how much? Start on the 10 A socket. Never put the probes across a supply on an amps range."],
    ["aca", "A~", "AC amps", "AC current, in series like DC amps — or use a clamp meter around one wire."],
    ["hz", "Hz", "Frequency", "The frequency of a signal. For its shape, use the oscilloscope."],
    ["tc", "°C", "Temperature", "Needs the meter's thermocouple probe."]
  ];
  const FUNC = Object.fromEntries(FUNCS.map(f => [f[0], f]));
  const HOW = {
    set: "Tap a function and the page switches the meter to it.",
    cycle: "Tap a function and the page presses the meter's Select button until it's there — it can't turn the dial, so turn that to the right position first (V, Ω, A…).",
    camera: "The camera reads the digits, not the symbols, so tap the function the meter is on — that sets what the camera reader reports.",
    dial: "This meter can't be switched from the page — turn its dial. The page follows it and lights up the function it's on.",
    none: "Connect a meter (or try the demo) — then the page shows the function it's on."
  };
  let demoMode = null, modeBusy = false;
  $("mtModes").innerHTML = FUNCS.map(f => `<button type="button" class="mt-mode" data-mode="${f[0]}" title="${esc(f[2])}"><b>${esc(f[1])}</b> ${esc(f[2])}</button>`).join("");
  function modeUi(picked) {
    const now = (cur && cur.mode) || null, show = picked || (now === "tf" ? "tc" : now);
    $("mtModes").querySelectorAll("[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === (now === "tf" ? "tc" : now)));
    const f = FUNC[show], how = demoTimer ? "set" : M.modeControl();
    $("mtModeTip").innerHTML = (f ? "<b>" + esc(f[2]) + ":</b> " + esc(f[3]) : "Pick what you're measuring — volts, resistance, diode mode, continuity, amps…") + '<span class="how">' + esc(HOW[how] || HOW.dial) + "</span>";
  }
  $("mtModes").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-mode]"); if (!b || modeBusy) return;
    const m = b.dataset.mode;
    if (demoTimer) { demoMode = m; modeUi(m); return; }
    if (!M.connected()) { modeUi(m); return; }
    modeBusy = true; b.classList.add("busy");
    try { await M.setMode(m); modeUi(m); }
    catch (x) {
      modeUi(m);
      $("mtModeTip").innerHTML = "<b>" + esc(FUNC[m][2]) + ":</b> " + esc(FUNC[m][3]) + '<span class="how">' + esc(x && x.dial ? "Turn the meter's dial to " + FUNC[m][2].toLowerCase() + " — the page can't switch this meter to it." : (x && x.message) || "Couldn't switch the meter.") + "</span>";
    } finally { modeBusy = false; b.classList.remove("busy"); }
  });

  const sup = M.support();
  const kinds = Object.keys(M.KINDS);
  $("mtKind").innerHTML = kinds.map(k => {
    const K = M.KINDS[k], ok = sup[K.needs];
    return `<option value="${k}"${ok ? "" : " disabled"}>${esc(K.label)}${ok ? "" : " (not in this browser)"}</option>`;
  }).join("");
  const firstOk = kinds.find(k => sup[M.KINDS[k].needs]) || kinds[0];
  const lastKind = M.lastKind(); $("mtKind").value = lastKind && sup[(M.KINDS[lastKind] || {}).needs] ? lastKind : firstOk;
  function kindUi() {
    const k = $("mtKind").value, K = M.KINDS[k];
    $("mtKindHint").textContent = K ? K.hint : "";
    $("mtSerialOpts").hidden = !(k === "scpi" || k === "text");
    $("mtScpiOpts").hidden = k !== "scpi";
  }
  $("mtKind").addEventListener("change", kindUi); kindUi();

  $("mtConnect").addEventListener("click", async () => {
    stopDemo();
    const k = $("mtKind").value;
    $("mtStatus").textContent = "Connecting…";
    try { await M.connect(k, { baud: $("mtBaud").value, command: $("mtCmd").value }); }
    catch (e) { $("mtStatus").textContent = e.message || String(e); }
  });
  $("mtDisc").addEventListener("click", () => { stopDemo(); M.disconnect(); });

  M.onStatus((s) => {
    const on = s.state === "on";
    $("mtDot").classList.toggle("on", on);
    $("mtDisc").hidden = !on; $("mtConnect").innerHTML = on ? '<i class="fas fa-link"></i> Connect a different one' : '<i class="fas fa-link"></i> Connect';
    $("mtStatus").textContent = on ? "Connected: " + (s.name || "meter") : s.state === "connecting" ? "Connecting to " + (s.name || "the meter") + "…" : (s.message || (s.state === "off" ? "" : ""));
    if (!on) { cur = null; render(); setLogEnabled(); if (beeping) { snd.off(beeping); beeping = null; } }
    modeUi();
    keysUi();
  });
  function keysUi() {
    const ks = M.keys();
    $("mtKeysCard").hidden = !ks.length;
    $("mtKeys").innerHTML = ks.map(k => `<button type="button" class="btn btn-sm btn-secondary" data-key="${esc(k.key)}">${esc(k.label)}</button>`).join("");
  }
  $("mtKeys").addEventListener("click", (e) => {
    const b = e.target.closest("[data-key]"); if (!b) return;
    b.disabled = true; M.press(b.getAttribute("data-key")).catch(x => { $("mtStatus").textContent = x.message; }).finally(() => setTimeout(() => { b.disabled = false; }, 250));
  });

  function stopDemo() { if (demoTimer) { clearInterval(demoTimer); demoTimer = 0; } }
  $("mtDemo").addEventListener("click", async () => {
    stopDemo();
    await M.useSource("Demo meter (pretend readings)", async () => stopDemo(), "demo", async (m) => { demoMode = m; });
    const seq = [["dcv", 3.301, ""], ["dcv", 1.802, ""], ["dcv", 0.0, ""], ["diode", 0.452, ""], ["ohm", 10020, "k"]];
    const ONE = { dcv: ["dcv", 3.301, ""], acv: ["acv", 12.05, ""], ohm: ["ohm", 10020, "k"], cont: ["cont", 0.4, ""], diode: ["diode", 0.452, ""], cap: ["cap", 10.1e-6, "µ"], dca: ["dca", 0.452, "m"], aca: ["aca", 0.121, ""], hz: ["hz", 1000.2, "k"], tc: ["tc", 24.5, ""] };
    let i = 0, n = 0; demoMode = null;
    demoTimer = setInterval(() => {
      n++;
      if (n % 14 === 0) i = (i + 1) % seq.length;
      const s = demoMode ? ONE[demoMode] : seq[i], lifted = n % 14 > 10;
      if (lifted) M.feed({ mode: s[0], ol: true, prefix: s[2] });
      else M.feed({ mode: s[0], value: s[1] * (1 + (Math.random() - 0.5) * 0.002), prefix: s[2], digits: s[0] === "ohm" ? 2 : s[2] === "m" ? 1 : 3, auto: true }, "demo");
    }, 250);
  });

  function resetStats() { stats = { min: Infinity, max: -Infinity, sum: 0, n: 0 }; }
  resetStats();
  M.onReading((r) => {
    const key = r.mode + "|" + r.unit;
    if (key !== modeKey) { modeKey = key; graph.clear(); graph.setUnit(r.unit); resetStats(); rel = null; all.length = 0; autoArmed = true; }
    cur = r;
    all.push({ t: r.t, value: r.value, mode: r.mode, unit: r.unit, display: r.display, ol: r.ol });
    if (all.length > 50000) all.splice(0, 10000);
    if (isFinite(r.value)) { stats.min = Math.min(stats.min, r.value); stats.max = Math.max(stats.max, r.value); stats.sum += r.value; stats.n++; }
    graph.add(r.t, isFinite(r.value) ? r.value - (rel || 0) : NaN);
    beepAndAlarm(r);
    autoLog();
    render();
    if (!modeBusy) modeUi();
    B.live("meter", { display: show(r).txt, unit: show(r).unit, mode: MODE_NAMES[r.mode] || r.mode, value: r.value, ol: r.ol, t: r.t });
  });
  function show(r) {
    if (!r) return { txt: "—", unit: "" };
    if (r.ol) return { txt: "OL", unit: (r.prefix || "") + r.unit };
    let v = r.value; if (rel != null) v -= rel;
    const p = r.prefix || "", d = v / (PRE[p] || 1);
    return { txt: (r.digits != null && rel == null ? d.toFixed(r.digits) : String(+d.toPrecision(5))), unit: p + r.unit };
  }
  function render() {
    const r = held || cur, s = show(r);
    $("mtVal").textContent = s.txt; $("mtVal").classList.toggle("held", !!held); $("mtUnit").textContent = s.unit;
    const fl = [];
    if (!M.connected()) fl.push('<span class="mt-flag">Not connected</span>');
    if (r) {
      fl.push(`<span class="mt-flag on">${esc(MODE_NAMES[r.mode] || r.mode || "Reading")}</span>`);
      if (r.ac) fl.push('<span class="mt-flag">AC</span>');
      if (r.auto) fl.push('<span class="mt-flag">AUTO</span>');
      if (r.hold) fl.push('<span class="mt-flag warn">HOLD on meter</span>');
      if (r.lowBat) fl.push('<span class="mt-flag bad">Meter battery low</span>');
      if (r.src === "camera") fl.push('<span class="mt-flag">Camera</span>');
    }
    if (held) fl.push('<span class="mt-flag warn">Held</span>');
    if (rel != null) fl.push(`<span class="mt-flag warn">Δ from ${esc(B.fmt(rel, (cur && cur.unit) || ""))}</span>`);
    if (alarmOn) fl.push('<span class="mt-flag bad">Outside the alarm range</span>');
    if (cur && B.steady(all, +$("mtSteady").value, 0.005, stepOf(cur))) fl.push('<span class="mt-flag on">Steady</span>');
    $("mtFlags").innerHTML = fl.join("");
    const u = (cur && cur.unit) || "";
    $("mtMin").textContent = stats.n ? B.fmt(stats.min, u) : "—"; $("mtMax").textContent = stats.n ? B.fmt(stats.max, u) : "—";
    $("mtAvg").textContent = stats.n ? B.fmt(stats.sum / stats.n, u) : "—"; $("mtN").textContent = stats.n;
    setLogEnabled();
  }
  function stepOf(r) { return r && r.digits != null ? Math.pow(10, -r.digits) * (PRE[r.prefix || ""] || 1) * 2 : 0; }
  setInterval(() => graph.draw(), 250);
  window.addEventListener("resize", () => graph.draw());

  $("mtHold").addEventListener("click", () => { held = held ? null : cur; $("mtHold").classList.toggle("btn-warning", !!held); render(); });
  $("mtRel").addEventListener("click", () => { rel = rel != null ? null : (cur && isFinite(cur.value) ? cur.value : null); $("mtRel").classList.toggle("btn-warning", rel != null); graph.clear(); render(); });
  $("mtReset").addEventListener("click", () => { resetStats(); render(); });
  $("mtWin").addEventListener("change", () => graph.setWindow(+$("mtWin").value));
  let paused = false;
  $("mtPause").addEventListener("click", () => { paused = !paused; graph.pause(paused); $("mtPause").innerHTML = paused ? '<i class="fas fa-play"></i>' : '<i class="fas fa-pause"></i>'; });
  $("mtCsv").addEventListener("click", () => {
    if (!all.length) return;
    B.csv("meter-readings-" + new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-") + ".csv",
      [["time", "value", "unit", "function", "display"]].concat(all.map(a => [new Date(a.t).toISOString(), isFinite(a.value) ? a.value : "OL", a.unit, a.mode, a.display])));
  });

  function parseNum(s) {
    const m = String(s || "").trim().match(/^([+-]?\d+(?:\.\d+)?)\s*(n|u|µ|m|k|K|M)?/); if (!m) return null;
    return parseFloat(m[1]) * (PRE[m[2] || ""] || 1);
  }
  function beepAndAlarm(r) {
    const cont = $("mtBeep").checked && (r.mode === "cont" || r.mode === "ohm") && isFinite(r.value) && r.value < 50;
    const lo = parseNum($("mtLo").value), hi = parseNum($("mtHi").value);
    alarmOn = (lo != null || hi != null) && (!isFinite(r.value) || (lo != null && r.value < lo) || (hi != null && r.value > hi));
    $("mtAlarmTxt").textContent = lo != null || hi != null ? (alarmOn ? "⚠ outside" : "✓ inside") : "";
    const slot = cont ? "cont" : alarmOn ? "alarm" : null;
    if (slot !== beeping) { if (beeping) snd.off(beeping); if (slot) snd.on(slot); beeping = slot; }
  }

  function setLogEnabled() {
    $("mtLog").disabled = !cur;
    const has = logs.length > 0;
    if ($("mtSave")) $("mtSave").disabled = !has;
    $("mtLogCsv").disabled = !has; $("mtClear").disabled = !has;
    $("mtLogN").textContent = has ? logs.length : "";
  }
  function logNow(how) {
    if (!cur) return null;
    const s = show(held || cur), r = held || cur;
    const row = { t: Date.now(), label: $("mtLabel").value.trim(), display: r.ol ? "OL" : s.txt + (s.unit ? " " + s.unit : ""), value: r.ol ? null : r.value - (rel || 0), unit: r.unit, mode: r.mode, how: how || "hand", note: "" };
    logs.push(row); if (logs.length > 2000) logs.shift();
    drawRows(); setLogEnabled();
    B.live("meter-log", { label: row.label, display: row.display, mode: MODE_NAMES[row.mode] || row.mode, t: row.t });
    if (how !== "rec" && window.csRepair && window.csRepair.active()) {
      B.addToRepair({ tool: "meter", title: (row.label ? row.label + ": " : "Reading: ") + row.display, summary: (MODE_NAMES[row.mode] || row.mode) + " · " + M.status().name }).catch(() => { });
    }
    return row;
  }
  function drawRows() {
    if (!logs.length) { $("mtRows").innerHTML = '<tr><td colspan="5" class="text-muted">Nothing logged yet.</td></tr>'; return; }
    $("mtRows").innerHTML = logs.slice().reverse().slice(0, 400).map((r, i) => {
      const idx = logs.length - 1 - i;
      return `<tr${i === 0 ? ' class="new"' : ""}><td>${esc(new Date(r.t).toLocaleTimeString())}</td><td>${esc(r.label || "—")}${r.how === "auto" ? ' <span class="mt-flag">auto</span>' : r.how === "rec" ? ' <span class="mt-flag">rec</span>' : ""}</td>` +
             `<td class="v">${esc(r.display)}</td><td><input class="form-control form-control-sm" data-note="${idx}" value="${esc(r.note)}" maxlength="200" style="min-width:7rem;"></td>` +
             `<td><button type="button" class="btn btn-sm btn-link" data-del="${idx}" title="Remove">×</button></td></tr>`;
    }).join("");
  }
  $("mtRows").addEventListener("input", (e) => { const i = e.target.getAttribute("data-note"); if (i != null && logs[+i]) logs[+i].note = e.target.value; });
  $("mtRows").addEventListener("click", (e) => { const b = e.target.closest("[data-del]"); if (!b) return; logs.splice(+b.getAttribute("data-del"), 1); drawRows(); setLogEnabled(); });
  $("mtLog").addEventListener("click", () => logNow("hand"));
  document.addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input,textarea,select")) return;
    if (e.code === "Space") { e.preventDefault(); logNow("hand"); }
    else if (e.key === "h" || e.key === "H") $("mtHold").click();
    else if (e.key === "r" || e.key === "R") $("mtRel").click();
  });
  function autoLog() {
    if (!$("mtAuto").checked || !cur) return;
    const secs = +$("mtSteady").value, st = B.steady(all, secs, 0.005, stepOf(cur));
    const volts = cur.mode === "dcv" || cur.mode === "acv", amps = cur.mode === "dca" || cur.mode === "aca";
    const lifted = cur.ol || (isFinite(cur.value) && ((volts && Math.abs(cur.value) < Math.max(0.02, stepOf(cur) * 3)) || (amps && Math.abs(cur.value) < stepOf(cur) * 3)));
    if (!autoArmed) {
      const last = logs.length ? logs[logs.length - 1] : null;
      const moved = last && last.value != null && isFinite(cur.value) && Math.abs(cur.value - last.value) > Math.max(Math.abs(last.value) * 0.05, stepOf(cur) * 5);
      if (lifted || moved) autoArmed = true;
      return;
    }
    if (st && !lifted && Date.now() - lastAutoAt > 800) {
      logNow("auto"); autoArmed = false; lastAutoAt = Date.now(); snd.once("logged");
    }
  }
  function recUi() {
    clearInterval(recTimer); recTimer = 0;
    if ($("mtRec").checked) recTimer = setInterval(() => { if (cur && M.connected()) logNow("rec"); }, +$("mtRecEvery").value * 1000);
  }
  $("mtRec").addEventListener("change", recUi); $("mtRecEvery").addEventListener("change", recUi);

  window.addEventListener("csrepair:part", (e) => { const p = e.detail || {}; if (p.ref) $("mtLabel").value = p.ref + (p.pin ? " pin " + p.pin : "") + (p.net ? " (" + p.net + ")" : ""); });
  const qp = new URLSearchParams(location.search);
  if (qp.get("label")) $("mtLabel").value = qp.get("label").slice(0, 120);

  $("mtLogCsv").addEventListener("click", () => {
    B.csv("meter-log-" + new Date().toISOString().slice(0, 10) + ".csv",
      [["time", "what", "reading", "value", "unit", "function", "how", "note"]].concat(logs.map(r => [new Date(r.t).toISOString(), r.label, r.display, r.value, r.unit, r.mode, r.how, r.note])));
  });
  $("mtClear").addEventListener("click", () => { if (logs.length && !confirm("Clear the logged readings?")) return; logs = []; drawRows(); setLogEnabled(); });
  if ($("mtSave")) $("mtSave").addEventListener("click", () => {
    const b = $("mtSave"); b.disabled = true; $("mtSaved").textContent = "Saving…";
    const labels = [...new Set(logs.map(r => r.label).filter(Boolean))];
    const summary = logs.length + " reading" + (logs.length === 1 ? "" : "s") + (labels.length ? ": " + labels.slice(0, 6).join(", ") + (labels.length > 6 ? "…" : "") : "");
    const data = { meter: M.status().name || "", readings: logs.slice(-1500).map(r => ({ t: new Date(r.t).toISOString(), what: r.label, reading: r.display, value: r.value, unit: r.unit, mode: r.mode, how: r.how, note: r.note })) };
    B.saveLog({ tool: "meter", deviceName: ($("mtDev").value || "").trim() || null, summary: summary.slice(0, 300), data: JSON.stringify(data) })
      .then(d => { $("mtSaved").innerHTML = d.ok ? 'Saved — <a href="' + esc(d.url) + '">open your repair log</a>' : esc(d.error || "Couldn't save."); })
      .catch(() => { $("mtSaved").textContent = "Couldn't save — try again."; })
      .finally(() => { b.disabled = !logs.length; });
  });
  if (window.csRepair) window.csRepair.button($("mtSaveRow"), () => logs.length ? {
    tool: "meter", title: "Meter: " + logs.length + " reading" + (logs.length === 1 ? "" : "s"),
    summary: logs.slice(-30).map(r => (r.label ? r.label + " " : "") + r.display).join(" · ").slice(0, 1800)
  } : null, "Add all to repair");

  render(); modeUi();
  window.csMeterTool = { logs: () => logs, cur: () => cur, logNow, stats: () => stats };
})();
