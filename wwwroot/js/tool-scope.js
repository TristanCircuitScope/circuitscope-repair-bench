"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const B = window.CsBench, S = window.CsScope;
  if (!B || !S) return;
  const esc = B.esc, KEY = "cs-scope";
  const SERIES = [1e-9, 2e-9, 5e-9]; for (let i = 0; SERIES.length < 36; i++) SERIES.push(+(SERIES[SERIES.length - 3] * 10).toPrecision(3));
  const TDIVS = SERIES.filter(x => x >= 1e-7 && x <= 1);
  const VDIVS = SERIES.filter(x => x >= 1e-3 && x <= 50);
  let pref = {}; try { pref = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { }
  const savePref = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch (e) { } };

  let dev = null, running = false, single = false, frame = null, shown = null, cursors = { a: null, b: null }, liveAt = 0, shotBlob = null;
  const chCfg = [0, 1, 2, 3].map(k => Object.assign({ on: true, vdiv: "auto", centre: "" }, (pref.ch || [])[k] || {}));

  $("scTdiv").innerHTML = '<option value="fit">Fit capture</option>' + TDIVS.map(t => `<option value="${t}">${B.fmt(t, "s", 0)}/div</option>`).join("");
  $("scTdiv").value = pref.tdiv || "fit"; $("scMode").value = pref.mode || "time"; $("scTrig").value = pref.trig || "auto"; $("scEdge").value = pref.edge || "1"; $("scLevel").value = pref.level || "";
  ["scTdiv", "scMode", "scTrig", "scEdge", "scLevel", "scTrigCh"].forEach(id => $(id).addEventListener("change", () => {
    pref.tdiv = $("scTdiv").value; pref.mode = $("scMode").value; pref.trig = $("scTrig").value; pref.edge = $("scEdge").value; pref.level = $("scLevel").value; pref.trigCh = $("scTrigCh").value; savePref();
    if (frame) show(frame, true);
  }));
  const sup = S.support();
  $("scKind").innerHTML = Object.keys(S.KINDS).map(k => { const K = S.KINDS[k], ok = sup[K.needs]; return `<option value="${k}"${ok ? "" : " disabled"}>${esc(K.label)}${ok ? "" : " (not in this browser)"}</option>`; }).join("");
  $("scKind").value = pref.kind && S.KINDS[pref.kind] && sup[S.KINDS[pref.kind].needs] ? pref.kind : (sup.usb ? "usbtmc" : "demo");
  $("scRate").innerHTML = Object.keys(S.HT.rates).sort((a, b) => S.HT.rates[a] - S.HT.rates[b]).map(k => `<option value="${k}">${B.fmt(S.HT.rates[k], "S/s", 0)}${S.HT.rates[k] >= 30e6 ? " (CH1 only)" : ""}</option>`).join("");
  $("scRate").value = "1";
  ["scRange1", "scRange2"].forEach(id => { $(id).innerHTML = Object.keys(S.HT.ranges).map(k => `<option value="${k}">${S.HT.ranges[k]}</option>`).join(""); });
  function kindUi() {
    const k = $("scKind").value;
    $("scKindHint").textContent = (S.KINDS[k] || {}).hint || "";
    $("scHantek").hidden = k !== "hantek"; $("scSound").hidden = k !== "sound";
    if (k === "sound" && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) navigator.mediaDevices.enumerateDevices().then(list => {
      const ins = list.filter(d => d.kind === "audioinput" && d.deviceId); if (!ins.length) return;
      $("scMic").innerHTML = '<option value="">Default input</option>' + ins.map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || "Input " + (i + 1))}</option>`).join("");
    }).catch(() => { });
  }
  $("scKind").addEventListener("change", kindUi); kindUi();
  if (pref.cal) $("scCal").value = pref.cal;

  function setStatus(t) { $("scStatus").textContent = t || ""; }
  function connUi() {
    const on = !!dev;
    $("scDot").textContent = on ? "on" : "off"; $("scDot").className = "sc-flag" + (on ? " on" : "");
    $("scConnect").innerHTML = on ? '<i class="fas fa-link"></i> Connect a different one' : '<i class="fas fa-link"></i> Connect';
    $("scDisc").hidden = !on; $("scRun").disabled = !on; $("scSingle").disabled = !on;
    $("scRemote").hidden = !(on && dev.caps.remote); $("scGrab").hidden = !(on && dev.caps.screenshot);
    runUi();
  }
  function runUi() {
    $("scRun").classList.toggle("on", running && !single);
    $("scRun").innerHTML = running && !single ? '<i class="fas fa-pause"></i> Stop' : '<i class="fas fa-play"></i> Run';
  }
  async function disconnect() { running = false; const d = dev; dev = null; if (d) try { await d.close(); } catch (e) { } connUi(); }
  $("scConnect").addEventListener("click", async () => {
    const kind = $("scKind").value; pref.kind = kind; savePref();
    await disconnect(); setStatus("Connecting…");
    try {
      dev = await S.connect(kind, { deviceId: $("scMic").value, cal: parseFloat($("scCal").value) || 1 });
      if (kind === "hantek") { await hantekRate(); await dev.setRange(1, $("scRange1").value); await dev.setRange(2, $("scRange2").value); }
      setStatus("Connected: " + dev.name + "."); chUi(dev.caps.channels); connUi();
      start(false);
    } catch (e) { dev = null; connUi(); setStatus(e && e.name === "NotFoundError" ? "Nothing picked." : (e.message || String(e))); }
  });
  $("scDisc").addEventListener("click", () => { disconnect(); setStatus("Disconnected."); });
  async function hantekRate() { await dev.setRate($("scRate").value); if (dev.setChannels) await dev.setChannels(S.HT.rates[$("scRate").value] >= 30e6 ? 1 : 2); }
  $("scRate").addEventListener("change", () => { if (dev && dev.setRate) hantekRate().catch(e => setStatus(e.message)); });
  ["scRange1", "scRange2"].forEach((id, k) => $(id).addEventListener("change", () => { if (dev && dev.setRange) dev.setRange(k + 1, $(id).value).catch(e => setStatus(e.message)); }));
  $("scCal").addEventListener("change", () => { pref.cal = $("scCal").value; savePref(); if (dev && dev.setCal) dev.setCal(parseFloat($("scCal").value) || 1); });
  document.querySelectorAll("#scRemote [data-r]").forEach(b => b.addEventListener("click", () => {
    if (!dev || !dev[b.dataset.r]) return;
    Promise.resolve(dev[b.dataset.r]()).then(() => setStatus("Sent " + b.textContent + " to the scope.")).catch(e => setStatus(e.message));
  }));

  function chUi(n) {
    n = n || 2;
    $("scTrigCh").innerHTML = Array.from({ length: n }, (_, k) => `<option value="${k}">CH${k + 1}</option>`).join("");
    $("scTrigCh").value = pref.trigCh && +pref.trigCh < n ? pref.trigCh : "0";
    $("scChs").innerHTML = Array.from({ length: n }, (_, k) => `
      <div class="sc-ch" data-k="${k}">
        <header><label style="display:flex;gap:.35rem;align-items:center;margin:0;"><input type="checkbox" data-f="on"${chCfg[k].on ? " checked" : ""} /><i style="background:${S.COL[k]}"></i><span data-f="name">CH${k + 1}</span></label></header>
        <div class="row">
          <select class="form-select form-select-sm" data-f="vdiv" style="width:auto;" title="Volts per division"><option value="auto">Auto V/div</option>${VDIVS.map(v => `<option value="${v}">${B.fmt(v, "V", 0)}/div</option>`).join("")}</select>
          <input class="form-control form-control-sm" data-f="centre" style="width:5.5rem;" inputmode="decimal" placeholder="centre V" title="The voltage at the middle line (blank = automatic)" />
        </div>
        <table class="sc-meas" data-f="meas"></table>
      </div>`).join("");
    $("scChs").querySelectorAll(".sc-ch").forEach(el => {
      const k = +el.dataset.k, c = chCfg[k];
      el.querySelector('[data-f="vdiv"]').value = String(c.vdiv); el.querySelector('[data-f="centre"]').value = c.centre;
      el.addEventListener("change", (e) => {
        const f = e.target.dataset.f; if (!f) return;
        c[f] = f === "on" ? e.target.checked : e.target.value;
        pref.ch = chCfg; savePref(); if (frame) show(frame, true);
      });
    });
  }
  chUi(2);

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  function winSamples(f) { const t = $("scTdiv").value; return t === "fit" ? f.ch[0].v.length : Math.max(16, Math.round(+t * 10 / f.dt)); }
  async function start(once) {
    if (!dev) return;
    single = !!once; if (running) { runUi(); return; }
    running = true; runUi();
    while (running && dev) {
      let f;
      try {
        const want = $("scTdiv").value === "fit" ? 20000 : Math.round(+$("scTdiv").value * 10 * ((dev.kind === "hantek" && S.HT.rates[$("scRate").value]) || 1e6) * 2);
        f = await dev.capture({ points: Math.min(262144, Math.max(10240, Math.ceil(want / 1024) * 1024)) });
      } catch (e) { setStatus("The scope stopped answering: " + (e.message || e)); running = false; break; }
      if (!f || !f.ch.length) { await sleep(300); continue; }
      const trig = show(f);
      if (single && trig) { running = false; break; }
      const k = dev ? dev.kind : ""; await sleep(k === "usbtmc" ? 250 : k === "sound" ? 60 : 20);
    }
    running = false; single = false; runUi();
  }
  $("scRun").addEventListener("click", () => { if (running && !single) { running = false; runUi(); } else start(false); });
  $("scSingle").addEventListener("click", () => { if (running) { single = true; runUi(); } else start(true); });

  const cv = $("scCv"), ctx = cv.getContext("2d");
  const DIVX = 10, DIVY = 8;
  function nice(x) { return VDIVS.find(v => v >= x) || VDIVS[VDIVS.length - 1]; }
  function fit() {
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(300, Math.round(r.width * dpr)), h = Math.max(210, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return dpr;
  }
  function grid(dpr) {
    const W = cv.width, H = cv.height;
    ctx.fillStyle = "#05070a"; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(148,163,184,.16)"; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < DIVX; i++) { const x = Math.round(W * i / DIVX) + .5; ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let i = 1; i < DIVY; i++) { const y = Math.round(H * i / DIVY) + .5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
    ctx.strokeStyle = "rgba(148,163,184,.38)"; ctx.beginPath(); ctx.moveTo(W / 2 + .5, 0); ctx.lineTo(W / 2 + .5, H); ctx.moveTo(0, H / 2 + .5); ctx.lineTo(W, H / 2 + .5); ctx.stroke();
    ctx.font = (11 * dpr) + "px ui-monospace, monospace";
  }
  function scaleFor(k, v) {
    const c = chCfg[k]; let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < v.length; i++) { if (v[i] < lo) lo = v[i]; if (v[i] > hi) hi = v[i]; }
    const vdiv = c.vdiv === "auto" ? nice(Math.max(1e-3, (hi - lo) / 6)) : +c.vdiv;
    const centre = c.centre !== "" && isFinite(parseFloat(c.centre)) ? parseFloat(c.centre) : c.vdiv === "auto" ? Math.round((lo + hi) / 2 / vdiv) * vdiv : 0;
    return { vdiv, centre };
  }
  function trace(v, sc, color, x0, x1) {
    const W = cv.width, H = cv.height, n = v.length; if (!n) return;
    const Y = (x) => H / 2 - (x - sc.centre) / sc.vdiv * (H / DIVY);
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, W / 900); ctx.beginPath();
    const span = x1 - x0;
    if (n > W * 2) {
      for (let px = 0; px < span; px++) {
        const a = Math.floor(px * n / span), b = Math.max(a + 1, Math.floor((px + 1) * n / span));
        let lo = Infinity, hi = -Infinity; for (let i = a; i < b && i < n; i++) { if (v[i] < lo) lo = v[i]; if (v[i] > hi) hi = v[i]; }
        ctx.moveTo(x0 + px + .5, Y(hi)); ctx.lineTo(x0 + px + .5, Y(lo) + 1);
      }
    } else {
      for (let i = 0; i < n; i++) { const x = x0 + (n === 1 ? 0 : i * span / (n - 1)), y = Y(v[i]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    }
    ctx.stroke();
  }

  function show(f, redraw) {
    const mode = $("scMode").value, n = f.ch[0].v.length, ws = Math.min(n, winSamples(f));
    let startI = 0, trig = true, trigI = -1;
    const tk = Math.min(+$("scTrigCh").value || 0, f.ch.length - 1), tv = f.ch[tk].v, tm = $("scTrig").value;
    let level = parseFloat($("scLevel").value);
    if (!isFinite(level)) { let lo = Infinity, hi = -Infinity; for (let i = 0; i < tv.length; i++) { if (tv[i] < lo) lo = tv[i]; if (tv[i] > hi) hi = tv[i]; } level = (lo + hi) / 2; }
    if (mode !== "fft" && tm !== "off") {
      const pre = Math.floor(ws / 2);
      trigI = S.trigger(tv, level, $("scEdge").value === "1", Math.max(1, pre));
      if (trigI >= 0 && trigI - pre + ws <= n) startI = trigI - pre;
      else if (trigI >= 0) startI = Math.max(0, n - ws);
      else { trig = false; if (tm === "normal" && shown && !redraw) { flag("Waiting", "warn"); return false; } }
    }
    flag(tm === "off" || mode === "fft" ? "free run" : trig ? "Trig'd" : "Auto", trig ? "on" : "warn");
    frame = f;
    if ($("scChs").children.length !== f.ch.length) chUi(f.ch.length);
    const slices = f.ch.map(c => c.v.subarray(startI, startI + ws));
    shown = { f, startI, ws, slices, level, tk, trigI: trig && trigI >= 0 ? trigI - startI : -1, dur: ws * f.dt };
    draw();
    measureAll();
    pushLive();
    return trig;
  }
  function flag(t, cls) { const el = $("scTrigd"); el.textContent = t; el.className = "sc-flag" + (cls ? " " + cls : ""); }

  function draw() {
    const dpr = fit(); grid(dpr);
    const W = cv.width, H = cv.height;
    if (!shown) {
      ctx.fillStyle = "rgba(226,232,240,.55)"; ctx.textAlign = "center"; ctx.font = (14 * dpr) + "px system-ui, sans-serif";
      ctx.fillText(dev ? "Press Run" : "Connect a scope (or pick Demo signals) to start", W / 2, H / 2 - 10 * dpr); ctx.textAlign = "left"; return;
    }
    const mode = $("scMode").value, f = shown.f;
    const scs = shown.slices.map((v, k) => scaleFor(k, v));
    if (mode === "fft") return drawFft(dpr);
    if (mode === "xy" && shown.slices.length >= 2) {
      const a = shown.slices[0], b = shown.slices[1], sa = scs[0], sb = scs[1];
      ctx.strokeStyle = S.COL[0]; ctx.globalAlpha = .7; ctx.lineWidth = Math.max(1, W / 900); ctx.beginPath();
      const step = Math.max(1, Math.floor(a.length / 20000));
      for (let i = 0; i < a.length; i += step) { const x = W / 2 + (a[i] - sa.centre) / sa.vdiv * (W / DIVX), y = H / 2 - (b[i] - sb.centre) / sb.vdiv * (H / DIVY); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
      ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = "#cbd5e1"; ctx.fillText("X: CH1 " + B.fmt(sa.vdiv, "V", 0) + "/div   Y: CH2 " + B.fmt(sb.vdiv, "V", 0) + "/div", 6 * dpr, H - 7 * dpr);
      return;
    }
    shown.slices.forEach((v, k) => { if (chCfg[k].on) trace(v, scs[k], S.COL[k] || f.ch[k].color, 0, W); });
    if (shown.trigI >= 0 && $("scTrig").value !== "off") {
      const x = shown.trigI / Math.max(1, shown.ws - 1) * W, sc = scs[shown.tk], y = H / 2 - (shown.level - sc.centre) / sc.vdiv * (H / DIVY);
      ctx.fillStyle = "#f97316"; ctx.beginPath(); ctx.moveTo(x - 6 * dpr, 0); ctx.lineTo(x + 6 * dpr, 0); ctx.lineTo(x, 8 * dpr); ctx.fill();
      ctx.beginPath(); ctx.moveTo(W, y - 6 * dpr); ctx.lineTo(W, y + 6 * dpr); ctx.lineTo(W - 8 * dpr, y); ctx.fill();
    }
    const tdiv = shown.dur / DIVX; strip(dpr);
    let lx = 6 * dpr;
    shown.slices.forEach((v, k) => { if (!chCfg[k].on) return; ctx.fillStyle = S.COL[k]; const t = f.ch[k].name + " " + B.fmt(scs[k].vdiv, "V", 0) + "/div" + (scs[k].centre ? " @" + B.fmt(scs[k].centre, "V") : ""); ctx.fillText(t, lx, H - 7 * dpr); lx += ctx.measureText(t).width + 14 * dpr; });
    ctx.fillStyle = "#cbd5e1"; ctx.textAlign = "right";
    const tb = B.fmt(tdiv, "s") + "/div · " + B.fmt(1 / f.dt, "S/s", 0);
    if (W - lx - 6 * dpr > ctx.measureText(tb).width + 10 * dpr) { ctx.fillText(tb, W - 6 * dpr, H - 7 * dpr); if (f.info) ctx.fillText(f.info, W - 6 * dpr, 14 * dpr); }
    else ctx.fillText(tb, W - 6 * dpr, 14 * dpr);
    ctx.textAlign = "left";
    drawCursors(dpr, scs);
  }
  function drawCursors(dpr, scs) {
    const W = cv.width, H = cv.height, out = [];
    ["a", "b"].forEach(k => {
      const fx = cursors[k]; if (fx == null) return;
      const x = fx * W; ctx.strokeStyle = k === "a" ? "#e2e8f0" : "#94a3b8"; ctx.setLineDash([5 * dpr, 4 * dpr]); ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, H); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle; ctx.fillText(k.toUpperCase(), x + 4 * dpr, 28 * dpr);
    });
    const txt = [];
    const at = (fx) => { const i = Math.min(shown.ws - 1, Math.max(0, Math.round(fx * (shown.ws - 1)))); return shown.slices.map(v => v[i]); };
    if ($("scMode").value === "fft") { $("scCur").textContent = cursors.a != null ? "A: " + B.fmt(fftFreqAt(cursors.a), "Hz") + (cursors.b != null ? "   B: " + B.fmt(fftFreqAt(cursors.b), "Hz") : "") : "Click the spectrum to read a frequency."; return; }
    if (cursors.a != null) { const va = at(cursors.a); txt.push("A " + B.fmt(cursors.a * shown.dur, "s") + " " + va.map((v, k) => "CH" + (k + 1) + " " + B.fmt(v, "V")).join(" ")); }
    if (cursors.b != null) { const vb = at(cursors.b); txt.push("B " + B.fmt(cursors.b * shown.dur, "s") + " " + vb.map((v, k) => "CH" + (k + 1) + " " + B.fmt(v, "V")).join(" ")); }
    if (cursors.a != null && cursors.b != null) {
      const dt = Math.abs(cursors.b - cursors.a) * shown.dur, va = at(cursors.a), vb = at(cursors.b);
      txt.push("Δt " + B.fmt(dt, "s") + (dt > 0 ? " (1/Δt " + B.fmt(1 / dt, "Hz") + ")" : "") + " · " + va.map((v, k) => "ΔCH" + (k + 1) + " " + B.fmt(vb[k] - v, "V")).join(" "));
    }
    $("scCur").textContent = txt.length ? txt.join("   ·   ") : "Click the screen to place cursor A, shift-click (or long-press) for cursor B. Double-click clears them.";
    void out; void scs;
  }
  let fftCache = null;
  function fftFreqAt(fx) { if (!fftCache) return 0; const { f0, f1 } = fftCache; return Math.exp(Math.log(f0) + fx * (Math.log(f1) - Math.log(f0))); }
  function strip(dpr) { ctx.fillStyle = "rgba(5,7,10,.82)"; ctx.fillRect(0, cv.height - 20 * dpr, cv.width, 20 * dpr); }
  function drawFft(dpr) {
    const W = cv.width, H = cv.height, f = shown.f;
    const specs = f.ch.map((c, k) => chCfg[k].on ? S.spectrum(c.v, f.dt) : null);
    const any = specs.find(Boolean); if (!any) return;
    const f0 = Math.max(any.f[1], 1), f1 = any.f[any.f.length - 1]; fftCache = { f0, f1 };
    let top = -Infinity; specs.forEach(s => { if (s) for (let i = 1; i < s.db.length; i++) if (s.db[i] > top) top = s.db[i]; });
    top = Math.ceil(top / 10) * 10 + 5; const bottom = top - 100;
    const X = (fr) => (Math.log(fr) - Math.log(f0)) / (Math.log(f1) - Math.log(f0)) * W, Y = (d) => (top - d) / (top - bottom) * H;
    ctx.fillStyle = "rgba(203,213,225,.7)";
    for (let d = Math.ceil(f0 / Math.pow(10, Math.floor(Math.log10(f0)))) * Math.pow(10, Math.floor(Math.log10(f0))), e = Math.pow(10, Math.floor(Math.log10(f0))); d <= f1; ) {
      if (Math.round(d / e) === 1) ctx.fillText(B.fmt(d, "Hz", 0), X(d) + 3 * dpr, 14 * dpr);
      d += e; if (d >= e * 10 - e / 2) e *= 10;
    }
    const peaks = [];
    specs.forEach((s, k) => {
      if (!s) return; ctx.strokeStyle = S.COL[k]; ctx.lineWidth = Math.max(1, W / 900); ctx.beginPath();
      let first = true, pk = 1, col = -1, best = -Infinity;
      const put = () => { if (col < 0) return; const y = Y(best); if (first) { ctx.moveTo(col, y); first = false; } else ctx.lineTo(col, y); };
      for (let i = 1; i < s.f.length; i++) {
        const x = Math.round(X(s.f[i])); if (x !== col) { put(); col = x; best = -Infinity; }
        if (s.db[i] > best) best = s.db[i]; if (s.db[i] > s.db[pk]) pk = i;
      }
      put();
      ctx.stroke(); peaks.push(f.ch[k].name + " peak " + B.fmt(s.f[pk], "Hz") + " " + s.db[pk].toFixed(1) + " dBV");
    });
    strip(dpr); ctx.fillStyle = "#cbd5e1"; ctx.fillText(peaks.join("   "), 6 * dpr, H - 7 * dpr);
    ctx.textAlign = "right"; ctx.fillText("10 dB/div · top " + top + " dBV", W - 6 * dpr, H - 7 * dpr); ctx.textAlign = "left";
    drawCursors(dpr);
  }

  let lastMeas = [];
  function measureAll() {
    lastMeas = shown.slices.map((v, k) => {
      const m = S.measure(v, shown.f.dt);
      if (m && !m.freq && shown.f.ch[k].v.length > v.length) { const w = S.measure(shown.f.ch[k].v, shown.f.dt); if (w) { m.freq = w.freq; m.period = w.period; m.duty = w.duty; if (!m.rise) m.rise = w.rise; } }
      return m;
    });
    $("scChs").querySelectorAll(".sc-ch").forEach(el => {
      const k = +el.dataset.k, m = lastMeas[k], t = el.querySelector('[data-f="meas"]');
      if (shown.f.ch[k]) el.querySelector('[data-f="name"]').textContent = shown.f.ch[k].name;
      if (!m || !chCfg[k]) { t.innerHTML = ""; return; }
      const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
      t.innerHTML = row("Pk-pk", B.fmt(m.pp, "V")) + row("Max / min", B.fmt(m.max, "V") + " / " + B.fmt(m.min, "V")) + row("Mean · RMS", B.fmt(m.avg, "V") + " · " + B.fmt(m.rms, "V"))
        + row("Frequency", m.freq ? B.fmt(m.freq, "Hz") + " (" + B.fmt(m.period, "s") + ")" : "—") + row("Duty · rise", (m.duty != null ? m.duty.toFixed(1) + " %" : "—") + " · " + (m.rise ? B.fmt(m.rise, "s") : "—"));
    });
    ["scPng", "scCsv", "scSave"].forEach(id => { if ($(id)) $(id).disabled = false; });
  }
  function summary() {
    if (!shown) return "";
    return shown.f.ch.map((c, k) => { const m = lastMeas[k]; if (!m || !chCfg[k] || !chCfg[k].on) return null; return c.name + " " + B.fmt(m.pp, "V") + " pk-pk" + (m.freq ? " " + B.fmt(m.freq, "Hz") : "") + (m.duty != null ? " " + m.duty.toFixed(0) + "%" : "") + ", mean " + B.fmt(m.avg, "V"); }).filter(Boolean).join(" · ");
  }
  function decimate(v, max) { if (v.length <= max) return Array.from(v, x => +x.toPrecision(5)); const out = [], st = v.length / max; for (let i = 0; i < max; i++) out.push(+v[Math.floor(i * st)].toPrecision(5)); return out; }

  function pushLive() {
    const now = Date.now(); if (now - liveAt < (window.csLiveGap || 500) || !shown) return; liveAt = now;
    B.live("scope", { info: shown.f.info || "", tdiv: shown.dur / DIVX, ch: shown.slices.map((v, k) => chCfg[k] && chCfg[k].on ? { name: shown.f.ch[k].name, color: S.COL[k], v: decimate(v, 240), sc: scaleFor(k, v), m: lastMeas[k] && { pp: lastMeas[k].pp, freq: lastMeas[k].freq, avg: lastMeas[k].avg } } : null).filter(Boolean) });
  }

  let drag = null, pressT = 0;
  cv.addEventListener("pointerdown", (e) => {
    if (!shown || $("scMode").value === "xy") return;
    const r = cv.getBoundingClientRect(), fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const near = ["a", "b"].find(k => cursors[k] != null && Math.abs(cursors[k] - fx) * r.width < 10);
    const prevA = cursors.a;
    drag = near || (e.shiftKey ? "b" : "a"); cursors[drag] = fx; pressT = Date.now();
    cv.setPointerCapture(e.pointerId); draw();
    const at = fx; setTimeout(() => { if (drag === "a" && Date.now() - pressT >= 550 && cursors.a === at && !near) { cursors.a = prevA; cursors.b = at; drag = null; draw(); } }, 600);
  });
  cv.addEventListener("pointermove", (e) => { if (!drag) return; const r = cv.getBoundingClientRect(); cursors[drag] = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); draw(); });
  cv.addEventListener("pointerup", () => { drag = null; });
  cv.addEventListener("dblclick", () => { cursors = { a: null, b: null }; draw(); });
  window.addEventListener("resize", () => draw());

  const name = () => $("scName").value.trim();
  function png() {
    return new Promise(res => {
      draw();
      const o = document.createElement("canvas"), dpr = Math.min(2, window.devicePixelRatio || 1), pad = Math.round(26 * dpr);
      o.width = cv.width; o.height = cv.height + pad; const c = o.getContext("2d");
      c.fillStyle = "#0b0f14"; c.fillRect(0, 0, o.width, o.height); c.drawImage(cv, 0, 0);
      c.fillStyle = "#e2e8f0"; c.font = (12 * dpr) + "px system-ui, sans-serif";
      c.fillText(((name() ? name() + " — " : "") + summary()).slice(0, 160), 6 * dpr, cv.height + 17 * dpr);
      c.textAlign = "right"; c.fillStyle = "#94a3b8"; c.fillText("circuitscope · " + new Date().toLocaleString(), o.width - 6 * dpr, cv.height + 17 * dpr);
      o.toBlob(b => res(b), "image/png");
    });
  }
  const fileBase = () => (name() || "scope").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "scope";
  $("scPng").addEventListener("click", () => png().then(b => B.download(fileBase() + ".png", b)));
  $("scCsv").addEventListener("click", () => {
    if (!shown) return; const f = shown.f, n = Math.min(shown.ws, 200000);
    const rows = [["seconds"].concat(f.ch.map(c => c.name + " (V)"))];
    for (let i = 0; i < n; i++) rows.push([((i) * f.dt).toPrecision(6)].concat(shown.slices.map(v => +v[i].toPrecision(6))));
    B.csv(fileBase() + ".csv", rows);
  });
  if ($("scSave")) $("scSave").addEventListener("click", () => {
    if (!shown) return; const b = $("scSave"); b.disabled = true; $("scSaved").textContent = "Saving…";
    B.saveLog({ tool: "scope", summary: ((name() ? name() + ": " : "") + summary()).slice(0, 300),
      data: JSON.stringify({ name: name(), info: shown.f.info, dt: shown.f.dt, seconds: shown.dur, channels: shown.f.ch.map((c, k) => ({ name: c.name, meas: lastMeas[k], step: shown.ws > 2000 ? shown.ws / 2000 * shown.f.dt : shown.f.dt, v: decimate(shown.slices[k], 2000) })) }) })
      .then(d => { $("scSaved").innerHTML = d.ok ? 'Saved — <a href="' + esc(d.url) + '">open your repair log</a>' : esc(d.error || "Couldn't save."); })
      .finally(() => { b.disabled = false; });
  });
  if (window.csRepair) {
    window.csRepair.button($("scActs"), () => shown ? png().then(b => window.csRepair.upload(b, fileBase() + ".png")).then(u => ({ tool: "scope", title: name() || "Oscilloscope", summary: summary(), image: u })) : null);
    window.csRepair.button($("scShotActs"), () => shotBlob ? window.csRepair.upload(shotBlob, "scope-screen." + (shotBlob.type === "image/bmp" ? "bmp" : shotBlob.type === "image/jpeg" ? "jpg" : "png")).then(u => ({ tool: "scope", title: name() || "Scope screen", summary: dev ? dev.name : null, image: u })) : null);
  }

  function showShot(blob, from) {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d").drawImage(img, 0, 0);
      c.toBlob(b => { shotBlob = b || blob; $("scShot").src = URL.createObjectURL(shotBlob); $("scShotBox").hidden = false; $("scShotMsg").textContent = from; URL.revokeObjectURL(url); }, "image/png");
    };
    img.onerror = () => { $("scShotMsg").textContent = "That picture couldn't be opened."; URL.revokeObjectURL(url); };
    img.src = url;
  }
  $("scGrab").addEventListener("click", async () => {
    if (!dev || !dev.screenshot) return; $("scShotMsg").textContent = "Fetching the scope's screen…";
    const was = running; running = false; await sleep(300);
    try { showShot(await dev.screenshot(), "From " + dev.name + "."); } catch (e) { $("scShotMsg").textContent = "Couldn't get the screen: " + (e.message || e); }
    if (was) start(false);
  });
  $("scFile").addEventListener("change", () => { const f = $("scFile").files[0]; if (f) showShot(f, f.name); $("scFile").value = ""; });
  $("scShotDl").addEventListener("click", () => { if (shotBlob) B.download("scope-screen.png", shotBlob); });
  $("scSnap").addEventListener("click", async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $("scShotMsg").textContent = "This browser can't use a camera here — add a picture file instead."; return; }
    const box = document.createElement("div"); box.className = "sc-cam";
    box.innerHTML = '<div><div class="sc-bar" style="margin:0 0 .5rem;"><select class="form-select form-select-sm" style="flex:1;"></select></div><video playsinline autoplay muted></video><div class="sc-bar"><button type="button" class="btn btn-primary btn-sm">Take photo</button><button type="button" class="btn btn-secondary btn-sm">Cancel</button></div></div>';
    document.body.appendChild(box);
    const sel = box.querySelector("select"), vid = box.querySelector("video"), [take, cancel] = box.querySelectorAll("button");
    let stream = null;
    const stop = () => { if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
    const close = () => { stop(); box.remove(); };
    async function open(id) {
      stop();
      try { stream = await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id }, width: { ideal: 1920 } } : { facingMode: "environment", width: { ideal: 1920 } } }); vid.srcObject = stream; }
      catch (e) { $("scShotMsg").textContent = "The camera didn't start: " + (e.message || e); close(); return; }
      const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
      const curId = stream.getVideoTracks()[0].getSettings().deviceId;
      sel.innerHTML = cams.map((d, i) => `<option value="${esc(d.deviceId)}"${d.deviceId === curId ? " selected" : ""}>${esc(d.label || "Camera " + (i + 1))}</option>`).join("");
    }
    sel.addEventListener("change", () => open(sel.value));
    cancel.addEventListener("click", close);
    take.addEventListener("click", () => {
      const c = document.createElement("canvas"); c.width = vid.videoWidth; c.height = vid.videoHeight; c.getContext("2d").drawImage(vid, 0, 0);
      c.toBlob(b => { close(); if (b) showShot(b, "Camera photo."); }, "image/jpeg", 0.92);
    });
    open(null);
  });

  connUi(); draw();
  window.csScopeTool = { frame: () => frame, shown: () => shown, meas: () => lastMeas, start, stop: () => { running = false; }, summary };
})();
