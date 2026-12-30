"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const stage = $("msStage"), cv = $("msCanvas"), g = cv.getContext("2d"), video = $("msVideo");
  let stream = null, still = null, frozen = false, running = false;
  let s = 1, ox = 0, oy = 0, fitted = false, flipH = false, flipV = false, rot = 0;
  let grid = false, cross = false, measuring = false, lines = [], draft = null, mmPerPx = null, shots = [];
  let fps = 0, frames = 0, fpsT = performance.now();
  let fresh = null, reader = null, copy = null, turn = 0; const out = document.createElement("canvas");
  async function follow(track) {
    if (reader) { reader.cancel().catch(() => { }); reader = null; } if (copy) { copy.stop(); copy = null; } if (fresh) { fresh.close(); fresh = null; }
    if (!window.MediaStreamTrackProcessor || track.readyState !== "live") return;
    copy = track.clone();
    const mine = reader = new MediaStreamTrackProcessor({ track: copy }).readable.getReader();
    try { for (;;) { const r = await mine.read(); if (r.done || mine !== reader) { if (r.value) r.value.close(); break; } if (fresh) fresh.close(); fresh = r.value; } } catch (e) { }
  }
  const ptrs = new Map(); let pinch = null, drag = null;

  document.body.insertAdjacentHTML("beforeend", '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="msSharpen"><feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix="0 -1 0 -1 5 -1 0 -1 0"/></filter></svg>');

  const srcW = () => frozen && still ? still.width : video.videoWidth || 1280;
  const srcH = () => frozen && still ? still.height : video.videoHeight || 720;
  const imgW = () => rot % 180 ? srcH() : srcW();
  const imgH = () => rot % 180 ? srcW() : srcH();

  async function start(deviceId) {
    const mine = ++turn;
    try {
      if (stream) stream.getTracks().forEach((t) => t.stop()); if (copy) { copy.stop(); copy = null; }
      const [w, h] = $("msRes").value.split("x").map(Number);
      const next = await navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: { ideal: w }, height: { ideal: h } }, audio: false });
      if (mine !== turn) { next.getTracks().forEach((t) => t.stop()); return; }
      stream = next; video.srcObject = stream; await video.play(); if (mine !== turn) return; follow(stream.getVideoTracks()[0]);
      $("msEmpty").hidden = true; $("msBar").hidden = false; frozen = false; still = null; fitted = false;
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
      const cur = stream.getVideoTracks()[0].getSettings().deviceId;
      $("msCam").innerHTML = devs.map((d, i) => '<option value="' + d.deviceId + '"' + (d.deviceId === cur ? " selected" : "") + ">" + (d.label || "Camera " + (i + 1)).replace(/</g, "&lt;") + "</option>").join("");
      $("msCam").disabled = devs.length < 2;
      if (!running) { running = true; requestAnimationFrame(frame); }
    } catch (e) {
      if (mine !== turn) return;
      $("msErr").textContent = e && e.name === "NotAllowedError" ? "Camera access was blocked — allow it in the address bar and try again." : "No camera could be opened" + (e && e.name ? " (" + e.name + ")" : "") + ".";
    }
  }
  const area = () => cv.getBoundingClientRect();
  function fit() {
    const r = area();
    s = Math.min(r.width / imgW(), r.height / imgH()); ox = (r.width - imgW() * s) / 2; oy = (r.height - imgH() * s) / 2;
  }
  function toImg(x, y) { return [(x - ox) / s, (y - oy) / s]; }

  function frame() {
    requestAnimationFrame(frame);
    if (!stream) return;
    const r = area(), dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); fitted = false; }
    if (!fitted && video.videoWidth) { fit(); fitted = true; }
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#000"; g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(s * dpr, 0, 0, s * dpr, ox * dpr, oy * dpr);
    drawPicture(g);
    drawLines(g, 1 / s);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (grid) { g.strokeStyle = "rgba(255,255,255,.35)"; g.lineWidth = 1; g.beginPath(); const step = Math.max(24, Math.min(r.width, r.height) / 10);
      for (let x = r.width / 2 % step; x < r.width; x += step) { g.moveTo(x, 0); g.lineTo(x, r.height); } for (let y = r.height / 2 % step; y < r.height; y += step) { g.moveTo(0, y); g.lineTo(r.width, y); } g.stroke(); }
    if (cross) { g.strokeStyle = "rgba(255,40,40,.9)"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(r.width / 2, 0); g.lineTo(r.width / 2, r.height); g.moveTo(0, r.height / 2); g.lineTo(r.width, r.height / 2); g.stroke();
      g.beginPath(); g.arc(r.width / 2, r.height / 2, Math.min(r.width, r.height) * 0.08, 0, Math.PI * 2); g.stroke(); }
    if (frozen) { g.fillStyle = "rgba(220,38,38,.85)"; g.font = "600 13px system-ui"; g.fillText("FROZEN", 10, 20); }
    frames++; const now = performance.now(); if (now - fpsT > 1000) { fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now; info(); }
  }
  function drawPicture(ctx) {
    const W = srcW(), H = srcH();
    ctx.save();
    ctx.filter = "brightness(" + $("msBright").value + "%) contrast(" + $("msContrast").value + "%)" + ($("msSharp").checked ? " url(#msSharpen)" : "");
    ctx.translate(imgW() / 2, imgH() / 2); ctx.rotate(rot * Math.PI / 180); ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(frozen && still ? still : document.hidden && fresh ? fresh : video, -W / 2, -H / 2, W, H);
    ctx.restore();
  }
  function drawLines(ctx, px) {
    const all = draft ? lines.concat([draft]) : lines;
    ctx.lineWidth = 2 * px; ctx.font = (13 * px) + "px system-ui"; ctx.lineCap = "round";
    all.forEach((l, i) => {
      ctx.strokeStyle = l === draft ? "#facc15" : "#22d3ee"; ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.moveTo(l.a[0], l.a[1]); ctx.lineTo(l.b[0], l.b[1]); ctx.stroke();
      [l.a, l.b].forEach((p) => { ctx.beginPath(); ctx.arc(p[0], p[1], 3 * px, 0, Math.PI * 2); ctx.fill(); });
      const t = label(l), mx = (l.a[0] + l.b[0]) / 2, my = (l.a[1] + l.b[1]) / 2;
      ctx.fillStyle = "rgba(0,0,0,.65)"; const tw = ctx.measureText(t).width; ctx.fillRect(mx + 6 * px, my - 16 * px, tw + 8 * px, 18 * px);
      ctx.fillStyle = "#fff"; ctx.fillText(t, mx + 10 * px, my - 3 * px);
    });
  }
  const len = (l) => Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]);
  const label = (l) => mmPerPx ? (len(l) * mmPerPx).toFixed(len(l) * mmPerPx < 10 ? 2 : 1) + " mm" : Math.round(len(l)) + " px";
  function info() {
    $("msInfo").textContent = video.videoWidth ? video.videoWidth + " × " + video.videoHeight + " · " + fps + " fps · " + (s * 100).toFixed(0) + "% of camera pixels" : "";
    const last = lines[lines.length - 1];
    $("msSetScale").disabled = !last;
    $("msMeasureOut").innerHTML = (mmPerPx ? "Scale: <b>" + (1 / mmPerPx).toFixed(1) + "</b> camera pixels per mm" : "No scale yet — lines show in pixels.") + (last ? "<br>Last line: <b>" + label(last) + "</b>" : "");
  }

  cv.addEventListener("pointerdown", (e) => {
    cv.setPointerCapture(e.pointerId); const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    ptrs.set(e.pointerId, [x, y]);
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s, ox, oy, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; draft = null; drag = null; return; }
    if (measuring) { const p = toImg(x, y); draft = { a: p, b: p }; } else drag = { x, y, ox, oy };
  });
  cv.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; ptrs.set(e.pointerId, [x, y]);
    if (pinch && ptrs.size === 2) { const [a, b] = [...ptrs.values()], k = Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d; zoomTo(pinch.s * k, pinch.cx, pinch.cy, pinch); return; }
    if (draft) draft.b = toImg(x, y); else if (drag) { ox = drag.ox + x - drag.x; oy = drag.oy + y - drag.y; }
  });
  const up = (e) => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (draft && ptrs.size === 0) { if (len(draft) > 3) lines.push(draft); draft = null; info(); }
    if (ptrs.size === 0) drag = null;
  };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  function zoomTo(ns, cx, cy, base) {
    const b = base || { s, ox, oy };
    ns = Math.max(0.05, Math.min(ns, 40)); const k = ns / b.s;
    ox = cx - (cx - b.ox) * k; oy = cy - (cy - b.oy) * k; s = ns;
  }
  cv.addEventListener("wheel", (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomTo(s * Math.pow(1.0015, -e.deltaY), e.clientX - r.left, e.clientY - r.top); }, { passive: false });

  function toggle(btn, on) { btn.classList.toggle("on", on); }
  function freeze() {
    if (!stream) return;
    frozen = !frozen;
    if (frozen) { still = document.createElement("canvas"); still.width = video.videoWidth; still.height = video.videoHeight; still.getContext("2d").drawImage(video, 0, 0); }
    $("msFreeze").innerHTML = frozen ? '<i class="fas fa-play"></i> Live' : '<i class="fas fa-pause"></i> Freeze'; toggle($("msFreeze"), frozen);
  }
  function snapshot() {
    if (!stream) return;
    const c = document.createElement("canvas"); c.width = imgW(); c.height = imgH();
    const ctx = c.getContext("2d"); if (twin) { twin.jpeg(1920); c.width = out.width; c.height = out.height; ctx.drawImage(out, 0, 0); } else { drawPicture(ctx); drawLines(ctx, Math.max(1, c.width / 1200)); }
    const stamp = new Date(), name = "microscope-" + stamp.toISOString().slice(0, 19).replace(/[-:T]/g, "").replace(/(\d{8})(\d{6})/, "$1-$2") + ".png";
    c.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob); shots.unshift({ url, name });
      if (shots.length > 12) URL.revokeObjectURL(shots.pop().url);
      $("msShots").innerHTML = shots.map((sh, i) => '<a href="' + sh.url + '" download="' + sh.name + '" title="Download ' + sh.name + '"><img src="' + sh.url + '" alt="Snapshot ' + (i + 1) + '" /></a>').join("");
      $("msShotN").textContent = "— " + shots.length;
      if (window.csRepair && window.csRepair.active()) {
        const lines = document.getElementById("msMeasureOut"), note = lines ? lines.textContent.replace(/\s+/g, " ").trim().slice(0, 600) : "";
        window.csRepair.upload(blob, name).then((u) => window.csRepair.add({ tool: "microscope", title: "Microscope snapshot", summary: note || null, image: u }))
          .catch((x) => { alert(x.message + " — it was downloaded instead."); const a2 = document.createElement("a"); a2.href = url; a2.download = name; document.body.appendChild(a2); a2.click(); a2.remove(); });
        return;
      }
      const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    }, "image/png");
  }
  function measure() { measuring = !measuring; cv.classList.toggle("measuring", measuring); toggle($("msMeasure"), measuring); }
  function full() { if (document.fullscreenElement) document.exitFullscreen(); else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => { }); }
  $("msStart").addEventListener("click", () => start());
  $("msCam").addEventListener("change", (e) => start(e.target.value));
  $("msRes").addEventListener("change", () => stream && start($("msCam").value || undefined));
  $("msFreeze").addEventListener("click", freeze);
  $("msSnap").addEventListener("click", snapshot);
  $("msMeasure").addEventListener("click", measure);
  $("msGrid").addEventListener("click", () => { grid = !grid; toggle($("msGrid"), grid); });
  $("msCross").addEventListener("click", () => { cross = !cross; toggle($("msCross"), cross); });
  $("msFit").addEventListener("click", fit);
  $("msFull").addEventListener("click", full);
  $("msFlipH").addEventListener("click", () => { flipH = !flipH; toggle($("msFlipH"), flipH); });
  $("msFlipV").addEventListener("click", () => { flipV = !flipV; toggle($("msFlipV"), flipV); });
  $("msRot").addEventListener("click", () => { rot = (rot + 90) % 360; lines = []; fit(); info(); });
  $("msPreset").addEventListener("change", (e) => { if (e.target.value) $("msKnown").value = e.target.value; });
  $("msSetScale").addEventListener("click", () => {
    const mm = parseFloat(($("msKnown").value || "").replace(",", ".")), last = lines[lines.length - 1];
    if (!(mm > 0) || !last) { $("msMeasureOut").innerHTML = '<span class="tq-warn">Draw a line over something of known size and type its size in mm first.</span>'; return; }
    mmPerPx = mm / len(last); info();
  });
  $("msClearLines").addEventListener("click", () => { lines = []; draft = null; info(); });
  document.addEventListener("keydown", (e) => {
    if (!stream || /INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || "")) return;
    const k = e.key.toLowerCase();
    if (k === " ") { e.preventDefault(); freeze(); } else if (k === "s") snapshot(); else if (k === "m") measure(); else if (k === "g") $("msGrid").click(); else if (k === "c") $("msCross").click(); else if (k === "0") fit(); else if (k === "f") full();
  });
  window.addEventListener("resize", () => { fitted = false; });
  const wrap = document.querySelector(".ms-wrap"), view = $("msView");
  const HKEY = "cs.scope.h", WKEY = "cs.scope.w";
  const SIDE = 300, GAP = 16, MINW = 280;
  const setH = (h) => { if (h) stage.style.height = Math.max(200, Math.min(h, window.innerHeight * 1.5)) + "px"; else stage.style.height = ""; fitted = false; };
  let wantW = 0;
  const setW = (w) => {
    wantW = w || 0;
    if (!wrap) return;
    const avail = wrap.clientWidth, twoCols = window.innerWidth > 1000;
    wrap.classList.remove("sized", "full");
    if (!wantW) { wrap.style.removeProperty("--ms-w"); fitted = false; return; }
    if (twoCols && wantW > avail - SIDE - GAP + 40) { wrap.classList.add("full"); fitted = false; return; }
    const w2 = Math.round(Math.max(MINW, Math.min(wantW, twoCols ? avail - SIDE - GAP : avail)));
    wrap.style.setProperty("--ms-w", w2 + "px"); wrap.classList.add("sized"); fitted = false;
  };
  try { const h = +localStorage.getItem(HKEY), w = +localStorage.getItem(WKEY); if (h) setH(h); if (w) setW(w); } catch (e) { }
  window.addEventListener("resize", () => { if (wantW) setW(wantW); });
  const save = () => { try { if (stage.style.height) localStorage.setItem(HKEY, Math.round(stage.getBoundingClientRect().height)); if (wantW) localStorage.setItem(WKEY, Math.round(wantW)); } catch (x) { } };
  function dragger(el, dx, dy) {
    if (!el) return;
    let x0 = 0, y0 = 0, w0 = 0, h0 = 0;
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault(); el.setPointerCapture(e.pointerId); x0 = e.clientX; y0 = e.clientY; h0 = stage.getBoundingClientRect().height;
      w0 = wrap && wrap.classList.contains("full") ? wrap.clientWidth : view.getBoundingClientRect().width;
    });
    el.addEventListener("pointermove", (e) => {
      if (!el.hasPointerCapture(e.pointerId)) return;
      if (dx) setW(w0 + e.clientX - x0);
      if (dy) setH(h0 + e.clientY - y0);
    });
    el.addEventListener("pointerup", (e) => { if (!el.hasPointerCapture(e.pointerId)) return; el.releasePointerCapture(e.pointerId); save(); });
    el.addEventListener("dblclick", () => {
      if (dx) { setW(0); try { localStorage.removeItem(WKEY); } catch (x) { } }
      if (dy) { setH(0); try { localStorage.removeItem(HKEY); } catch (x) { } }
    });
  }
  dragger($("msGrip"), false, true);
  dragger($("msVGrip"), true, false);
  dragger($("msCorner"), true, true);
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $("msStart").disabled = true; $("msErr").textContent = "This browser can't open a camera (it needs a secure https page)."; }
  let twin = null;
  function side() {
    if (twin) { twin.stop(); twin = null; cv.style.width = ""; $("msTwinWrap").hidden = true; fitted = false; toggle($("msTwin"), false); return; }
    const w = $("msTwinWrap"), c2 = $("msRef"), g2 = c2.getContext("2d"), ref = { img: null, cam: null, s: 1, x: 0, y: 0, fit: true, name: "" };
    cv.style.width = "50%"; w.hidden = false; fitted = false; toggle($("msTwin"), true);
    const pic = () => ref.cam && ref.cam.videoWidth ? [ref.cam, ref.cam.videoWidth, ref.cam.videoHeight] : ref.img ? [ref.img, ref.img.naturalWidth, ref.img.naturalHeight] : null;
    const paint = () => { const r = c2.getBoundingClientRect(), d = devicePixelRatio || 1, W = Math.max(2, Math.round(r.width * d)), H = Math.max(2, Math.round(r.height * d)); if (c2.width !== W || c2.height !== H) { c2.width = W; c2.height = H; ref.fit = true; } g2.setTransform(1, 0, 0, 1, 0, 0); g2.fillStyle = "#0b1220"; g2.fillRect(0, 0, W, H); const p = pic(); if (!p) return; if (ref.fit) { ref.s = Math.min(r.width / p[1], r.height / p[2]); ref.x = (r.width - p[1] * ref.s) / 2; ref.y = (r.height - p[2] * ref.s) / 2; ref.fit = false; } g2.setTransform(ref.s * d, 0, 0, ref.s * d, ref.x * d, ref.y * d); g2.drawImage(p[0], 0, 0); };
    const t = setInterval(paint, 60); let from = null;
    c2.onpointerdown = (e) => { c2.setPointerCapture(e.pointerId); from = [e.clientX - ref.x, e.clientY - ref.y]; }; c2.onpointermove = (e) => { if (from) { ref.x = e.clientX - from[0]; ref.y = e.clientY - from[1]; } }; c2.onpointerup = c2.onpointercancel = () => { from = null; };
    c2.onwheel = (e) => { e.preventDefault(); const r = c2.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, n = Math.max(0.03, Math.min(40, ref.s * Math.pow(1.0015, -e.deltaY))), k = n / ref.s; ref.x = x - (x - ref.x) * k; ref.y = y - (y - ref.y) * k; ref.s = n; };
    const off = () => { if (ref.cam) { ref.cam.srcObject.getTracks().forEach((q) => q.stop()); ref.cam = null; } };
    const show = (url, name) => { off(); const i = new Image(); i.onload = () => { ref.img = i; ref.fit = true; ref.name = name || ""; $("msPick").hidden = true; }; i.src = url; };
    const choose = async () => {
      const box = $("msPick"); box.hidden = false; box.replaceChildren(el("p", { textContent: "Choose what to compare with" }));
      const s = await api("state").catch(() => ({})), now = s.active ? await api("repairs/" + s.active.id) : null, L = now ? [[now.number, now.files]] : [];
      if (now) for (const o of [...new Set((await api("repairs/" + now.id + "/past").catch(() => [])).map((x) => x.id))].slice(0, 4)) { const r = await api("repairs/" + o); L.push([r.number, r.files]); }
      const pics = L.flatMap(([n, f]) => f.filter((x) => x.kind === "photo" || x.kind === "screenshot").slice(-12).map((x) => [n, x])), file = el("input", { type: "file", accept: "image/*", hidden: true, onchange: () => file.files[0] && show(URL.createObjectURL(file.files[0]), "") });
      const cams = (await navigator.mediaDevices.enumerateDevices()).filter((x) => x.kind === "videoinput"), used = stream && stream.getVideoTracks()[0].getSettings().deviceId;
      box.append(el("div", { className: "rb-acts", style: "justify-content:center" }, el("button", { type: "button", className: "btn btn-sm btn-primary", textContent: "Open a picture", onclick: () => file.click() }), el("button", { type: "button", className: "btn btn-sm btn-secondary", textContent: "Use the picture now", disabled: !stream, onclick: () => { const c = document.createElement("canvas"); c.width = imgW(); c.height = imgH(); drawPicture(c.getContext("2d")); show(c.toDataURL("image/jpeg", 0.92), ""); } }), ...cams.filter((x) => x.deviceId !== used).map((x) => el("button", { type: "button", className: "btn btn-sm btn-secondary", translate: false, textContent: x.label || "Camera", onclick: run(async () => { off(); const z = document.createElement("video"); z.muted = true; z.srcObject = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: x.deviceId } } }); await z.play(); ref.cam = z; ref.fit = true; box.hidden = true; }) })), file),
        el("div", { className: "ms-thumbs" }, ...pics.map(([n, x]) => el("button", { type: "button", title: x.note || x.name, onclick: () => show(x.url, n) }, el("img", { src: x.url, alt: "" }), el("small", { textContent: n, translate: false })))));
    };
    $("msOther").onclick = () => run(choose)();
    twin = {
      stop() { clearInterval(t); off(); },
      jpeg(width) { const a = area(), c = out, h = Math.round(width * a.height / (a.width * 2)); c.width = width; c.height = h; const q = c.getContext("2d"); q.setTransform(1, 0, 0, 1, 0, 0); q.drawImage(cv, 0, 0, width / 2 - 2, h); q.drawImage(c2, width / 2 + 2, 0, width / 2 - 2, h); return new Promise((r) => c.toBlob(r, "image/jpeg", 0.82)); }
    };
    run(choose)();
  }
  $("msTwin").addEventListener("click", side);
  window.csScope = { size: () => ({ w: Math.round(view.getBoundingClientRect().width), h: Math.round(stage.getBoundingClientRect().height), mode: wrap.className }), state: () => ({ s, ox, oy, lines: lines.length, mmPerPx, frozen, shots: shots.length, w: video.videoWidth }) };
  window.csMicro = {
    on: () => !!stream && !!video.videoWidth,
    jpeg(width) {
      if (twin) return twin.jpeg(width);
      const r = area(), x0 = Math.max(0, ox), y0 = Math.max(0, oy), W = Math.max(20, Math.min(r.width, ox + imgW() * s) - x0), H = Math.max(20, Math.min(r.height, oy + imgH() * s) - y0), k = width / W;
      out.width = width; out.height = Math.max(2, Math.round(H * k)); const c = out.getContext("2d");
      c.fillStyle = "#000"; c.fillRect(0, 0, out.width, out.height); c.setTransform(s * k, 0, 0, s * k, (ox - x0) * k, (oy - y0) * k); drawPicture(c); drawLines(c, 1 / s); c.setTransform(1, 0, 0, 1, 0, 0);
      const b = atob(out.toDataURL("image/jpeg", 0.8).split(",")[1]), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return Promise.resolve(new Blob([a], { type: "image/jpeg" }));
    }
  };
})();
