"use strict";
const CsBench = (() => {
    const PRE = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"]];
    function fmt(v, unit, digits) {
        if (v == null || isNaN(v)) return "—";
        if (!isFinite(v)) return "OL" + (unit ? " " + unit : "");
        if (!unit || unit === "%" || unit === "°C" || unit === "°F" || unit === "hFE") return (+v.toFixed(digits == null ? 3 : digits)) + (unit ? " " + unit : "");
        const a = Math.abs(v);
        let p = PRE.find(x => a >= x[0]) || PRE[PRE.length - 1]; if (a === 0) p = [1, ""];
        const d = v / p[0];
        const dig = digits != null ? digits : Math.abs(d) >= 100 ? 1 : Math.abs(d) >= 10 ? 2 : 3;
        return d.toFixed(dig) + " " + p[1] + unit;
    }
    const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    function token() { return (document.querySelector('meta[name="csrf-token"]') || {}).content || (document.querySelector('input[name="__RequestVerificationToken"]') || {}).value || ""; }
    function signedIn() { return document.body.classList.contains("cs-authed"); }

    function csv(name, rows) {
        const txt = rows.map(r => r.map(c => { const s = c == null ? "" : String(c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(",")).join("\r\n");
        const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv" })); a.download = name;
        document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    function download(name, blob) {
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
    }
    function saveLog(body) {
        return fetch("/tools/log", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", RequestVerificationToken: token() }, body: JSON.stringify(body) })
            .then(r => r.json().catch(() => ({ ok: false, error: r.status === 401 || r.status === 403 ? "Saving needs an account." : "Couldn't save." })));
    }
    function addToRepair(entry) { return window.csRepair && window.csRepair.active() ? window.csRepair.add(entry) : Promise.reject(new Error("No repair is open.")); }

    function Graph(cv, opts) {
        opts = opts || {};
        let pts = [], pts2 = [], win = opts.window || 60, unit = opts.unit || "", unit2 = opts.unit2 || "", paused = false;
        const colA = opts.color || "#4cc9f0", colB = opts.color2 || "#f59e0b";
        function add(t, v, v2) {
            if (paused) return;
            pts.push([t, v]); if (v2 != null) pts2.push([t, v2]);
            const cut = t - Math.max(win, 600) * 1000;
            if (pts.length > 20000 || (pts[0] && pts[0][0] < cut)) pts = pts.filter(p => p[0] >= cut);
            if (pts2.length > 20000 || (pts2[0] && pts2[0][0] < cut)) pts2 = pts2.filter(p => p[0] >= cut);
        }
        function range(list, t0) {
            let lo = Infinity, hi = -Infinity;
            for (const p of list) if (p[0] >= t0 && isFinite(p[1])) { if (p[1] < lo) lo = p[1]; if (p[1] > hi) hi = p[1]; }
            if (lo === Infinity) return [0, 1];
            if (opts.zero !== false && lo > 0 && lo < hi * 0.6) lo = 0;
            if (hi - lo < Math.max(1e-9, Math.abs(hi) * 0.02)) { const m = (hi + lo) / 2, d = Math.max(Math.abs(m) * 0.02, 1e-6); lo = m - d; hi = m + d; }
            const pad = (hi - lo) * 0.08; return [lo - (lo === 0 ? 0 : pad), hi + pad];
        }
        function draw() {
            const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
            if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
            const c = cv.getContext("2d"), W = cv.width, H = cv.height, L = 62 * dpr, R = (pts2.length ? 62 : 10) * dpr, T = 8 * dpr, B = 20 * dpr;
            c.clearRect(0, 0, W, H);
            const cs = getComputedStyle(document.body), grid = "rgba(148,163,184,.18)", txt = cs.getPropertyValue("--text3") || "#94a3b8";
            const now = pts.length ? Math.max(Date.now(), pts[pts.length - 1][0]) : Date.now(), t0 = now - win * 1000;
            const [lo, hi] = range(pts, t0);
            c.font = (11 * dpr) + "px system-ui,sans-serif"; c.fillStyle = txt; c.strokeStyle = grid; c.lineWidth = 1;
            for (let i = 0; i <= 4; i++) {
                const y = T + (H - T - B) * i / 4, v = hi - (hi - lo) * i / 4;
                c.beginPath(); c.moveTo(L, y); c.lineTo(W - R, y); c.stroke();
                c.textAlign = "right"; c.fillText(fmt(v, unit), L - 4 * dpr, y + 4 * dpr);
            }
            c.textAlign = "center";
            for (let i = 0; i <= 4; i++) { const x = L + (W - L - R) * i / 4; c.fillText("-" + Math.round(win * (1 - i / 4)) + " s", x, H - 5 * dpr); }
            const line = (list, lo2, hi2, col) => {
                c.strokeStyle = col; c.lineWidth = 2 * dpr; c.beginPath(); let first = true;
                for (const p of list) {
                    if (p[0] < t0) continue;
                    const x = L + (W - L - R) * (p[0] - t0) / (win * 1000), v = isFinite(p[1]) ? p[1] : hi2, y = T + (H - T - B) * (1 - (v - lo2) / (hi2 - lo2 || 1));
                    if (first) { c.moveTo(x, y); first = false; } else c.lineTo(x, y);
                }
                c.stroke();
            };
            line(pts, lo, hi, colA);
            if (pts2.length) {
                const [lo2, hi2] = range(pts2, t0); line(pts2, lo2, hi2, colB);
                c.fillStyle = colB; c.textAlign = "left";
                for (let i = 0; i <= 4; i++) { const y = T + (H - T - B) * i / 4; c.fillText(fmt(hi2 - (hi2 - lo2) * i / 4, unit2), W - R + 4 * dpr, y + 4 * dpr); }
            }
        }
        return { add, draw, clear() { pts = []; pts2 = []; draw(); }, setWindow(s) { win = s; draw(); }, setUnit(u, u2) { unit = u || ""; if (u2 != null) unit2 = u2; },
                 pause(p) { paused = !!p; }, points: () => pts.slice(), points2: () => pts2.slice() };
    }

    function Beeper() {
        let ac = null, osc = null, gain = null;
        const ctx = () => { if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ac = new A(); } if (ac.state === "suspended") ac.resume(); return ac; };
        return {
            on(freq) {
                const a = ctx(); if (!a) return;
                if (!osc) { osc = a.createOscillator(); gain = a.createGain(); gain.gain.value = 0.08; osc.type = "square"; osc.connect(gain).connect(a.destination); osc.start(); }
                osc.frequency.value = freq || 2600;
            },
            off() { if (osc) { try { osc.stop(); } catch (e) { } osc.disconnect(); osc = null; } },
            chirp(freq, ms) {
                const a = ctx(); if (!a) return;
                const o = a.createOscillator(), g = a.createGain(); g.gain.value = 0.08; o.frequency.value = freq || 1400; o.connect(g).connect(a.destination);
                o.start(); o.stop(a.currentTime + (ms || 120) / 1000);
            }
        };
    }

    function steady(list, secs, tolRel, tolAbs) {
        if (!list.length) return false;
        const now = list[list.length - 1].t, from = now - secs * 1000;
        const recent = list.filter(r => r.t >= from); if (recent.length < 2 || recent[0].t > from + 250) return false;
        if (recent.some(r => !isFinite(r.value))) return recent.every(r => !isFinite(r.value));
        const vs = recent.map(r => r.value), lo = Math.min(...vs), hi = Math.max(...vs), mid = (lo + hi) / 2;
        return hi - lo <= Math.max(Math.abs(mid) * (tolRel == null ? 0.005 : tolRel), tolAbs || 0);
    }

    const liveHooks = [];
    function live(kind, payload) { liveHooks.forEach(fn => { try { fn(kind, payload); } catch (e) { } }); }

    return { fmt, esc, csv, download, saveLog, addToRepair, Graph, Beeper, steady, live, onLive: (fn) => liveHooks.push(fn), signedIn, token };
})();
if (typeof window !== "undefined") window.CsBench = CsBench;
if (typeof module !== "undefined") module.exports = CsBench;
