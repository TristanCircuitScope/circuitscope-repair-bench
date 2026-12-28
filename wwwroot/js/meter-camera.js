"use strict";
const CsSevenSeg = (() => {
    const PATTERNS = {
        abcdef: "0", bc: "1", abdeg: "2", abcdg: "3", bcfg: "4", acdfg: "5", acdefg: "6", abc: "7", abcf: "7", abcdefg: "8", abcdfg: "9", abcfg: "9",
        def: "L", g: "-", adefg: "E", eg: "r", ceg: "n", abefg: "P", bcefg: "H", adef: "C", cde: "u", cdeg: "o", bcde: "J"
    };
    const BOX = { a: [.28, .72, 0, .16], b: [.72, 1, .14, .44], c: [.72, 1, .56, .86], d: [.28, .72, .84, 1], e: [0, .28, .56, .86], f: [0, .28, .14, .44], g: [.28, .72, .42, .58] };

    function grey(img) {
        const n = img.width * img.height, g = new Uint8Array(n), d = img.data;
        for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114) / 1000;
        return g;
    }
    function otsu(g) {
        const hist = new Array(256).fill(0); for (let i = 0; i < g.length; i++) hist[g[i]]++;
        let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
        let sB = 0, wB = 0, best = 0, th = 128;
        for (let t = 0; t < 256; t++) {
            wB += hist[t]; if (!wB) continue; const wF = g.length - wB; if (!wF) break;
            sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, between = wB * wF * (mB - mF) * (mB - mF);
            if (between > best) { best = between; th = t; }
        }
        return th;
    }
    function inkMap(g, w, h, th, darkInk, skew) {
        const out = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) {
            const shift = Math.round((y - h / 2) * skew);
            for (let x = 0; x < w; x++) {
                const sx = x + shift; if (sx < 0 || sx >= w) continue;
                const v = g[y * w + sx];
                out[y * w + x] = darkInk ? (v <= th ? 1 : 0) : (v > th ? 1 : 0);
            }
        }
        return out;
    }
    function colProfile(m, w, h, y0, y1) {
        const p = new Array(w).fill(0);
        for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) p[x] += m[y * w + x];
        return p;
    }
    function findSkew(g, w, h, th, darkInk) {
        let best = 0, bestScore = -1;
        for (let deg = -16; deg <= 16; deg += 2) {
            const sk = Math.tan(deg * Math.PI / 180), m = inkMap(g, w, h, th, darkInk, sk), p = colProfile(m, w, h, 0, h);
            let score = 0; for (const v of p) score += v * v;
            if (score > bestScore) { bestScore = score; best = sk; }
        }
        return best;
    }
    function band(m, w, h) {
        const rows = []; for (let y = 0; y < h; y++) { let c = 0; for (let x = 0; x < w; x++) c += m[y * w + x]; rows.push(c); }
        const min = Math.max(1, w * 0.02), runs = [];
        let s0 = -1, ink = 0;
        for (let y = 0; y <= h; y++) {
            if (y < h && rows[y] >= min) { if (s0 < 0) { s0 = y; ink = 0; } ink += rows[y]; }
            else if (s0 >= 0) { runs.push({ a: s0, b: y, ink }); s0 = -1; }
        }
        if (!runs.length) return null;
        let k = 0; runs.forEach((r, i) => { if (r.ink > runs[k].ink) k = i; });
        let lo = k, hi = k;
        for (let grew = true; grew;) {
            grew = false;
            const a = runs[lo].a, b = runs[hi].b, ht = b - a;
            const up = runs[lo - 1], dn = runs[hi + 1];
            if (up && a - up.b <= ht * 0.5 && up.b - up.a >= ht * 0.4) { lo--; grew = true; continue; }
            if (dn && dn.a - b <= ht * 0.5 && dn.b - dn.a >= ht * 0.4) { hi++; grew = true; }
        }
        return [runs[lo].a, runs[hi].b];
    }
    function frac(m, w, x0, x1, y0, y1) {
        x0 = Math.max(0, Math.floor(x0)); y0 = Math.floor(y0); x1 = Math.ceil(x1); y1 = Math.ceil(y1);
        let on = 0, all = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { all++; on += m[y * w + x]; }
        return all ? on / all : 0;
    }
    function inkRows(m, w, x0, x1, y0, y1) {
        let top = -1, bot = -1;
        for (let y = y0; y < y1; y++) { let any = 0; for (let x = x0; x < x1; x++) any |= m[y * w + x]; if (any) { if (top < 0) top = y; bot = y; } }
        return top < 0 ? null : [top, bot + 1];
    }

    function blobs(m, w, h) {
        const seen = new Uint8Array(m.length), out = [], stack = [];
        for (let i = 0; i < m.length; i++) {
            if (!m[i] || seen[i]) continue;
            const c = { x0: w, y0: h, x1: 0, y1: 0, n: 0, px: [] }; seen[i] = 1; stack.push(i);
            while (stack.length) {
                const j = stack.pop(), x = j % w, y = (j / w) | 0;
                c.px.push(j); c.n++; if (x < c.x0) c.x0 = x; if (y < c.y0) c.y0 = y; if (x + 1 > c.x1) c.x1 = x + 1; if (y + 1 > c.y1) c.y1 = y + 1;
                if (x > 0 && m[j - 1] && !seen[j - 1]) { seen[j - 1] = 1; stack.push(j - 1); }
                if (x < w - 1 && m[j + 1] && !seen[j + 1]) { seen[j + 1] = 1; stack.push(j + 1); }
                if (y > 0 && m[j - w] && !seen[j - w]) { seen[j - w] = 1; stack.push(j - w); }
                if (y < h - 1 && m[j + w] && !seen[j + w]) { seen[j + w] = 1; stack.push(j + w); }
            }
            out.push(c);
        }
        return out;
    }

    function read(img, opts) {
        opts = opts || {};
        const w = img.width, h = img.height;
        if (w < 8 || h < 8) return { ok: false, why: "too small" };
        const g = grey(img), th = opts.threshold != null ? opts.threshold : otsu(g);
        let darkInk = opts.ink === "dark" ? true : opts.ink === "light" ? false : null;
        if (darkInk == null) { let dark = 0; for (let i = 0; i < g.length; i++) if (g[i] <= th) dark++; darkInk = dark < g.length / 2; }
        const skew = opts.skew != null ? Math.tan(opts.skew * Math.PI / 180) : findSkew(g, w, h, th, darkInk);
        const m = inkMap(g, w, h, th, darkInk, skew);
        const b = band(m, w, h); if (!b) return { ok: false, why: "no digits found", map: m };
        const [top, bot] = b, H = bot - top; if (H < 6) return { ok: false, why: "digits too small", map: m };
        const dps = [];
        for (const c of blobs(m, w, h)) {
            const bw = c.x1 - c.x0, bh = c.y1 - c.y0;
            const speck = c.n < Math.max(3, H * H * 0.004);
            const point = bw < H * 0.3 && bh < H * 0.3 && c.y0 >= top + H * 0.6 && c.y1 <= bot + H * 0.15;
            if (speck || point) { if (point && !speck) dps.push((c.x0 + c.x1) / 2); for (const i of c.px) m[i] = 0; }
        }
        const prof = colProfile(m, w, h, top, bot), minCol = Math.max(1, Math.round(H * 0.03)), gap = Math.max(1, Math.round(H * 0.04));
        const runs = []; let s = -1, lastInk = -1;
        for (let x = 0; x <= w; x++) {
            const ink = x < w && prof[x] >= minCol;
            if (ink) { if (s < 0) s = x; lastInk = x; }
            else if (s >= 0 && (x === w || x - lastInk > gap)) { runs.push([s, lastInk + 1]); s = -1; }
        }
        const widths = runs.map(r => r[1] - r[0]).filter(v => v > H * 0.35 && v < H * 0.9).sort((p, q) => p - q);
        const dw = widths.length ? widths[widths.length >> 1] : H * 0.55;
        for (let i = 0; i < runs.length; i++) {
            const [a0, a1] = runs[i]; if (a1 - a0 <= dw * 1.45) continue;
            let best = -1, bv = Infinity, mx = 0;
            for (let x = a0; x < a1; x++) mx = Math.max(mx, prof[x]);
            for (let x = Math.round(a0 + dw * 0.6); x < a1 - dw * 0.6; x++) if (prof[x] < bv) { bv = prof[x]; best = x; }
            if (best < 0 || bv > mx * 0.4) continue;
            runs.splice(i, 1, [a0, best], [best + 1, a1]); i--;
        }
        let text = "", got = 0, unknown = 0, neg = false, dpUsed = false;
        for (let i = 0; i < runs.length; i++) {
            let [x0, x1] = runs[i];
            if (!dpUsed && text && dps.some(cx => cx < x0 + 1 && (i === 0 || cx > runs[i - 1][1] - 2))) { text += "."; dpUsed = true; }
            const rr = inkRows(m, w, x0, x1, top, bot); if (!rr) continue;
            const rw = x1 - x0, rTop = (rr[0] - top) / H, rBot = (rr[1] - top) / H;
            if (rw < H * 0.24 && rTop > 0.68) { if (text && !dpUsed) { text += "."; dpUsed = true; } continue; }
            if (rTop > 0.3 && rBot < 0.72 && rw > H * 0.25) { if (!text) neg = true; else text += "-"; continue; }
            if (rBot - rTop < 0.45) continue;
            let xl = x0;
            while (x1 - xl > 2) { const cr = inkRows(m, w, xl, xl + 1, top, bot); if (cr && (cr[0] - top) / H > 0.74) xl++; else break; }
            if (xl > x0 && xl - x0 <= H * 0.25) { x0 = xl; if (text && !dpUsed) { text += "."; dpUsed = true; } }
            let dp = false, xs = x1;
            while (xs - x0 > 2) {
                const cr = inkRows(m, w, xs - 1, xs, top, bot);
                if (cr && (cr[0] - top) / H > 0.74) xs--; else break;
            }
            if (xs < x1 && x1 - xs <= H * 0.25) { x1 = xs; dp = true; }
            const cw = x1 - x0;
            let ch;
            if (cw < H * 0.3) ch = "1";
            else {
                const f = {}; let mx = 0;
                for (const k in BOX) { const q = BOX[k]; f[k] = frac(m, w, x0 + q[0] * cw, x0 + q[1] * cw, top + q[2] * H, top + q[3] * H); if (f[k] > mx) mx = f[k]; }
                const on = Object.keys(BOX).filter(k => f[k] > Math.max(0.22, mx * 0.45)).sort().join("");
                ch = PATTERNS[on];
                if (ch == null) { ch = "?"; unknown++; }
            }
            text += ch; got++;
            if (dp && !dpUsed) { text += "."; dpUsed = true; }
        }
        text = text.replace(/\.$/, "");
        const ol = /^0?\.?L$/.test(text.replace(/\./g, ".")) || /0\.?L/.test(text) || text === "L";
        if (!got) return { ok: false, why: "no digits found", map: m };
        if (unknown) return { ok: false, why: "couldn't read every digit", text: (neg ? "-" : "") + text, map: m };
        let value = NaN;
        if (!ol) {
            let t = text;
            if (opts.decimals != null && opts.decimals !== "" && !isNaN(+opts.decimals)) { t = t.replace(/\./g, ""); const n = +opts.decimals; if (n > 0) t = t.slice(0, Math.max(1, t.length - n)) + "." + t.slice(-n); }
            if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false, why: "not a number", text, map: m };
            value = parseFloat(t) * (neg ? -1 : 1); text = t;
        }
        return { ok: true, text: ol ? "OL" : (neg ? "-" : "") + text, value, ol, neg, digits: got, conf: 1, skew: Math.round(Math.atan(skew) * 180 / Math.PI), map: m, band: b };
    }
    return { read, otsu, PATTERNS };
})();
if (typeof module !== "undefined") module.exports = { CsSevenSeg };

const CsMeterCamera = (() => {
    const MODES = [
        ["dcv", "", "V DC"], ["dcv", "m", "mV DC"], ["acv", "", "V AC"], ["acv", "m", "mV AC"], ["diode", "", "Diode (V)"],
        ["ohm", "", "Ω"], ["ohm", "k", "kΩ"], ["ohm", "M", "MΩ"], ["cont", "", "Continuity (Ω)"],
        ["dca", "", "A DC"], ["dca", "m", "mA DC"], ["dca", "µ", "µA DC"], ["aca", "", "A AC"], ["aca", "m", "mA AC"],
        ["cap", "n", "nF"], ["cap", "µ", "µF"], ["hz", "", "Hz"], ["hz", "k", "kHz"], ["tc", "", "°C"], ["duty", "", "%"]
    ];
    const PRE = { n: 1e-9, "µ": 1e-6, m: 1e-3, "": 1, k: 1e3, M: 1e6 };
    const KEY = "cs-meter-cam";
    let ui = null;

    function css() {
        if (document.getElementById("cs-mc-style")) return;
        const st = document.createElement("style"); st.id = "cs-mc-style";
        st.textContent = `
.cs-mc{position:fixed;inset:0;z-index:2147483000;background:rgba(2,6,23,.72);display:flex;align-items:center;justify-content:center;padding:1rem}
.cs-mc-box{background:var(--bg2,#111827);color:var(--text,#e5e7eb);border:1px solid var(--border,#334155);border-radius:14px;max-width:980px;width:100%;max-height:96vh;overflow:auto;padding:1rem;display:grid;grid-template-columns:minmax(0,1fr) 270px;gap:1rem}
@media (max-width:800px){.cs-mc-box{grid-template-columns:1fr}}
.cs-mc h3{font-size:1.05rem;margin:0 0 .5rem}
.cs-mc-stage{position:relative;background:#000;border-radius:10px;overflow:hidden;aspect-ratio:4/3;touch-action:none;user-select:none;cursor:crosshair}
.cs-mc-stage canvas{position:absolute;inset:0;width:100%;height:100%}
.cs-mc label{display:block;font-size:.78rem;color:var(--text3,#94a3b8);margin:.55rem 0 .15rem}
.cs-mc select,.cs-mc input[type=range]{width:100%}
.cs-mc-read{font:700 2rem/1.1 ui-monospace,monospace;margin:.4rem 0}
.cs-mc-why{font-size:.8rem;color:var(--text3,#94a3b8);min-height:1.2em}
.cs-mc-prev{width:100%;image-rendering:pixelated;background:#fff;border-radius:6px;border:1px solid var(--border,#334155);margin-top:.3rem}
.cs-mc-mini{position:fixed;left:12px;bottom:12px;z-index:2147482000;background:var(--bg2,#111827);color:var(--text,#e5e7eb);border:1px solid var(--border,#334155);border-radius:10px;padding:.4rem .5rem;display:flex;gap:.5rem;align-items:center;box-shadow:0 6px 24px rgba(0,0,0,.4);font-size:.8rem}
.cs-mc-mini canvas{width:120px;height:44px;border-radius:5px;background:#000}
.cs-mc-mini b{font:700 1rem ui-monospace,monospace}
body.cs-embed .cs-mc-mini{bottom:6px;left:6px}`;
        document.head.appendChild(st);
    }
    const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    function load() { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } }
    function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { } }

    async function start(cb) {
        if (ui) ui.close();
        css();
        const saved = load();
        const wrap = document.createElement("div"); wrap.className = "cs-mc"; wrap.setAttribute("role", "dialog"); wrap.setAttribute("aria-label", "Read a meter's screen with a camera");
        wrap.innerHTML = `<div class="cs-mc-box">
  <div>
    <h3><i class="fas fa-camera"></i> Read the meter's screen</h3>
    <div class="cs-mc-stage"><canvas></canvas></div>
    <div class="cs-mc-why" data-k="tip">Drag a box round just the number on the meter's display. Keep the camera still and the screen free of glare.</div>
  </div>
  <div>
    <label>Camera</label><select class="form-select form-select-sm" data-k="cam"><option value="">Starting the camera…</option></select>
    <label>The meter is set to</label><select class="form-select form-select-sm" data-k="mode">${MODES.map((m, i) => `<option value="${i}">${esc(m[2])}</option>`).join("")}</select>
    <label>Decimal point</label><select class="form-select form-select-sm" data-k="dec"><option value="">Read it from the screen</option><option value="0">None</option><option value="1">1 place</option><option value="2">2 places</option><option value="3">3 places</option><option value="4">4 places</option></select>
    <label>Digits are</label><select class="form-select form-select-sm" data-k="ink"><option value="auto">Work it out</option><option value="dark">Dark on a light screen</option><option value="light">Light on a dark screen (backlit)</option></select>
    <label>Slant <span data-k="skv">auto</span></label><input type="range" class="form-range" min="-17" max="16" step="1" value="-17" data-k="skew" title="All the way left = work it out">
    <label>Threshold <span data-k="thv">auto</span></label><input type="range" class="form-range" min="0" max="255" step="1" value="0" data-k="th" title="All the way left = work it out">
    <div class="cs-mc-read" data-k="read">—</div>
    <div class="cs-mc-why" data-k="why"></div>
    <canvas class="cs-mc-prev" data-k="prev" width="240" height="70"></canvas>
    <div style="display:flex;gap:.4rem;margin-top:.7rem;flex-wrap:wrap;">
      <button type="button" class="btn btn-primary btn-sm" data-k="use" disabled><i class="fas fa-check"></i> Use it</button>
      <button type="button" class="btn btn-secondary btn-sm" data-k="cancel">Cancel</button>
    </div>
  </div></div>`;
        document.body.appendChild(wrap);
        const q = (k) => wrap.querySelector(`[data-k="${k}"]`);
        const stage = wrap.querySelector(".cs-mc-stage"), cv = stage.querySelector("canvas"), ctx = cv.getContext("2d", { willReadFrequently: true });
        const video = document.createElement("video"); video.muted = true; video.playsInline = true;
        let stream = null, box = saved.box || null, drag = null, running = true, mini = null, chosen = false, resolveStart, rejectStart, lastText = null, lastSent = null, lastAt = 0, frames = 0;
        const done = new Promise((res, rej) => { resolveStart = res; rejectStart = rej; });
        if (saved.mode != null) q("mode").value = saved.mode;
        if (saved.dec != null) q("dec").value = saved.dec;
        if (saved.ink) q("ink").value = saved.ink;
        if (saved.skew != null) q("skew").value = saved.skew;
        if (saved.th != null) q("th").value = saved.th;
        const opts = () => {
            const sk = +q("skew").value, t = +q("th").value;
            q("skv").textContent = sk <= -17 ? "auto" : sk + "°"; q("thv").textContent = t <= 0 ? "auto" : t;
            return { skew: sk <= -17 ? null : sk, threshold: t <= 0 ? null : t, ink: q("ink").value, decimals: q("dec").value === "" ? null : +q("dec").value };
        };
        const remember = () => save({ cam: q("cam").value, box, mode: q("mode").value, dec: q("dec").value, ink: q("ink").value, skew: q("skew").value, th: q("th").value });
        ["mode", "dec", "ink", "skew", "th"].forEach(k => q(k).addEventListener("input", () => { remember(); lastText = null; }));

        async function openCam(id) {
            if (stream) stream.getTracks().forEach(t => t.stop());
            stream = await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
            video.srcObject = stream; await video.play().catch(() => { });
            const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
            const cur = stream.getVideoTracks()[0], curId = cur && cur.getSettings ? cur.getSettings().deviceId : id;
            q("cam").innerHTML = cams.map((c, i) => `<option value="${esc(c.deviceId)}"${c.deviceId === curId ? " selected" : ""}>${esc(c.label || "Camera " + (i + 1))}</option>`).join("");
            remember();
        }
        q("cam").addEventListener("change", () => openCam(q("cam").value).catch(e => { q("why").textContent = e.message; }));
        try { await openCam(saved.cam || ""); } catch (e) {
            try { if (saved.cam) await openCam(""); else throw e; } catch (e2) { wrap.remove(); throw new Error(e2 && e2.name === "NotAllowedError" ? "Camera permission was refused." : "Couldn't start a camera: " + ((e2 && e2.message) || e2)); }
        }

        function fit() {
            const r = stage.getBoundingClientRect(), vw = video.videoWidth || 640, vh = video.videoHeight || 480;
            cv.width = Math.round(r.width * devicePixelRatio); cv.height = Math.round(r.height * devicePixelRatio);
            const s = Math.min(cv.width / vw, cv.height / vh); return { s, ox: (cv.width - vw * s) / 2, oy: (cv.height - vh * s) / 2, vw, vh };
        }
        function toVid(e) {
            const r = cv.getBoundingClientRect(), f = fit(), px = (e.clientX - r.left) * devicePixelRatio, py = (e.clientY - r.top) * devicePixelRatio;
            return [Math.max(0, Math.min(f.vw, (px - f.ox) / f.s)), Math.max(0, Math.min(f.vh, (py - f.oy) / f.s))];
        }
        cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); const p = toVid(e); drag = { x: p[0], y: p[1] }; box = null; });
        cv.addEventListener("pointermove", (e) => { if (!drag) return; const p = toVid(e); box = { x: Math.min(drag.x, p[0]), y: Math.min(drag.y, p[1]), w: Math.abs(p[0] - drag.x), h: Math.abs(p[1] - drag.y) }; });
        cv.addEventListener("pointerup", () => { drag = null; if (box && (box.w < 12 || box.h < 8)) box = null; remember(); lastText = null; });

        const work = document.createElement("canvas"), wctx = work.getContext("2d", { willReadFrequently: true });
        const prev = q("prev"), pctx = prev.getContext("2d");
        function readNow() {
            if (!box || !video.videoWidth) return null;
            const scale = Math.min(1, 320 / box.w), W = Math.max(8, Math.round(box.w * scale)), H = Math.max(8, Math.round(box.h * scale));
            work.width = W; work.height = H; wctx.drawImage(video, box.x, box.y, box.w, box.h, 0, 0, W, H);
            const img = wctx.getImageData(0, 0, W, H), r = CsSevenSeg.read(img, opts());
            r.W = W; r.H = H; return r;
        }
        function drawPreview(r) {
            if (!r || !r.map) { pctx.clearRect(0, 0, prev.width, prev.height); return; }
            const id = pctx.createImageData(r.W, r.H);
            for (let i = 0; i < r.map.length; i++) { const v = r.map[i] ? 0 : 255; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
            prev.width = r.W; prev.height = r.H; pctx.putImageData(id, 0, 0);
        }
        function emit(r) {
            const md = MODES[+q("mode").value] || MODES[0];
            const o = { mode: md[0], prefix: md[1], ol: !!r.ol, value: r.ol ? Infinity : r.value * (PRE[md[1]] || 1), digits: r.text.indexOf(".") >= 0 ? r.text.length - r.text.indexOf(".") - 1 : 0, ac: md[0] === "acv" || md[0] === "aca" };
            if (cb && cb.onReading) cb.onReading(o);
        }
        function loop() {
            if (!running) return;
            const f = fit();
            if (!mini) {
                ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cv.width, cv.height);
                if (video.videoWidth) ctx.drawImage(video, f.ox, f.oy, f.vw * f.s, f.vh * f.s);
                if (box) { ctx.strokeStyle = "#22c55e"; ctx.lineWidth = 2 * devicePixelRatio; ctx.strokeRect(f.ox + box.x * f.s, f.oy + box.y * f.s, box.w * f.s, box.h * f.s); }
            }
            if (++frames % 3 === 0) {
                const r = readNow();
                const out = mini ? mini.querySelector("b") : q("read"), why = q("why");
                if (!r) { out.textContent = "—"; if (!mini) why.textContent = box ? "" : "Drag a box round the number."; }
                else {
                    if (!mini) drawPreview(r);
                    if (r.ok) {
                        const md = MODES[+q("mode").value] || MODES[0];
                        out.textContent = r.text + " " + md[2].replace(/ \(.*\)/, "");
                        if (!mini) why.textContent = "Read " + r.digits + " digit" + (r.digits === 1 ? "" : "s") + (r.skew ? ", slant " + r.skew + "°" : "") + ".";
                        if (chosen && r.text === lastText && (r.text !== lastSent || Date.now() - lastAt > 700)) { emit(r); lastSent = r.text; lastAt = Date.now(); }
                        lastText = r.text;
                        q("use").disabled = false;
                    } else { if (!mini) why.textContent = "Can't read it yet: " + r.why + (r.text ? " (" + r.text + ")" : "") + "."; lastText = null; }
                    if (mini) { const mc = mini.querySelector("canvas"), mcx = mc.getContext("2d"); mc.width = r.W; mc.height = r.H; mcx.drawImage(work, 0, 0); }
                }
            }
            requestAnimationFrame(loop);
        }
        requestAnimationFrame(loop);

        function stop() {
            running = false; if (stream) stream.getTracks().forEach(t => t.stop());
            wrap.remove(); if (mini) mini.remove(); ui = null;
        }
        function close() { stop(); if (cb && cb.onClose) cb.onClose(); }
        function minimise() {
            wrap.style.display = "none";
            if (!mini) {
                mini = document.createElement("div"); mini.className = "cs-mc-mini";
                mini.innerHTML = '<canvas></canvas><div><div style="color:var(--text3,#94a3b8)">Camera reading</div><b>—</b></div><button type="button" class="btn btn-sm btn-secondary" data-m="adjust" title="Adjust the box and settings"><i class="fas fa-sliders"></i></button><button type="button" class="btn btn-sm btn-link" data-m="x" title="Stop reading the meter with the camera">×</button>';
                mini.addEventListener("click", (e) => {
                    const b = e.target.closest("[data-m]"); if (!b) return;
                    if (b.getAttribute("data-m") === "x") close();
                    else { mini.remove(); mini = null; wrap.style.display = ""; }
                });
                document.body.appendChild(mini);
            }
        }
        q("use").addEventListener("click", () => {
            chosen = true; lastSent = null; minimise();
            const label = q("cam").selectedOptions[0] ? q("cam").selectedOptions[0].textContent : "camera";
            if (resolveStart) { resolveStart({ name: label, stop, setMode }); resolveStart = null; }
        });
        q("cancel").addEventListener("click", () => {
            if (resolveStart) { stop(); const e = new Error("Cancelled"); e.name = "AbortError"; rejectStart(e); resolveStart = null; }
            else minimise();
        });
        function setMode(mode) {
            const cur = MODES[+q("mode").value] || MODES[0];
            let i = MODES.findIndex(m => m[0] === mode && m[1] === cur[1]); if (i < 0) i = MODES.findIndex(m => m[0] === mode);
            if (i < 0) return Promise.reject(new Error("The camera reader doesn't know that function."));
            q("mode").value = String(i); q("mode").dispatchEvent(new Event("input", { bubbles: true }));
            return Promise.resolve();
        }
        ui = { close };
        return done;
    }
    return { start, MODES };
})();
if (typeof window !== "undefined") { window.CsSevenSeg = CsSevenSeg; window.CsMeterCamera = CsMeterCamera; }
if (typeof module !== "undefined") module.exports = { CsSevenSeg, CsMeterCamera };
