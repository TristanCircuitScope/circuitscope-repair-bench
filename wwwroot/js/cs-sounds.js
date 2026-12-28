"use strict";
const CsSounds = (() => {
    const SLOTS = {
        cont:   { label: "Continuity beep", note: "Keeps going while the probes are connected", loop: true, def: "beep" },
        alarm:  { label: "Alarm", note: "Keeps going while a reading is outside your alarm range", loop: true, def: "alarm" },
        logged: { label: "Reading logged", note: "When a reading logs itself", def: "chirp" },
        good:   { label: "Good reading", note: "Board viewer: the reading is as expected", def: "ding" },
        unsure: { label: "Not sure", note: "Board viewer: a little off", def: "double" },
        bad:    { label: "Wrong reading", note: "Board viewer: well off", def: "buzz" }
    };
    const BUILT = {
        beep:   { label: "Beep", tones: [[2600, 0.12, "square", 0]], loopTone: [2600, "square"] },
        soft:   { label: "Soft tone", tones: [[880, 0.18, "sine", 0]], loopTone: [880, "sine"] },
        alarm:  { label: "Alarm", tones: [[900, 0.15, "square", 0.08], [700, 0.15, "square", 0]], loopEvery: 0.6 },
        chirp:  { label: "Chirp", tones: [[1600, 0.09, "sine", 0]] },
        ding:   { label: "Ding", tones: [[1046, 0.12, "sine", 0]] },
        double: { label: "Double blip", tones: [[660, 0.07, "sine", 0.05], [660, 0.07, "sine", 0]], loopEvery: 0.5 },
        buzz:   { label: "Buzz", tones: [[196, 0.28, "square", 0]], loopEvery: 0.7 },
        click:  { label: "Click", tones: [[3000, 0.015, "square", 0]], loopEvery: 0.25 },
        rise:   { label: "Rising", tones: [[660, 0.07, "sine", 0], [880, 0.07, "sine", 0], [1320, 0.1, "sine", 0]] },
        bell:   { label: "Bell", tones: [[1318, 0.5, "bell", 0]] }
    };
    const MAX_BYTES = 30 * 1024 * 1024, MAX_SECS = 10;
    const KEY = "cs-sounds";
    let prefs = {}; try { prefs = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { } };
    const pref = (slot) => Object.assign({ kind: "built", name: SLOTS[slot].def, vol: 70 }, prefs[slot] || {});

    let ctx = null;
    const ac = () => { if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; ctx = new C(); } if (ctx.state === "suspended") ctx.resume().catch(() => { }); return ctx; };

    const idb = () => new Promise((ok, bad) => { if (!window.indexedDB) return bad(new Error("This browser can't keep sounds.")); const r = indexedDB.open("cs-sounds", 1); r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
    async function idbDo(mode, fn) { const db = await idb(); return new Promise((ok, bad) => { const t = db.transaction("files", mode), q = fn(t.objectStore("files")); t.oncomplete = () => { db.close(); ok(q && q.result); }; t.onerror = t.onabort = () => { db.close(); bad(t.error); }; }); }
    const buffers = {};
    async function bufferFor(slot) {
        if (buffers[slot]) return buffers[slot];
        const a = ac(); if (!a) return null;
        const bytes = await idbDo("readonly", st => st.get(slot)).catch(() => null);
        if (!bytes) return null;
        try { buffers[slot] = await a.decodeAudioData(bytes.slice(0)); } catch (e) { return null; }
        return buffers[slot];
    }

    function toneAt(a, out, f, d, type, t) {
        if (type === "bell") {
            [[1, 1], [2.76, 0.4], [5.4, 0.2]].forEach(([m, g0]) => {
                const o = a.createOscillator(), g = a.createGain(); o.type = "sine"; o.frequency.value = f * m;
                g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25 * g0, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + d * (m === 1 ? 1 : 0.5));
                o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.05);
            });
            return;
        }
        const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.value = f;
        const peak = type === "square" ? 0.09 : 0.22;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.008); g.gain.setValueAtTime(peak, t + Math.max(0.01, d - 0.02)); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.02);
    }
    function builtOnce(a, out, name) {
        const B = BUILT[name]; if (!B) return 0; let t = a.currentTime + 0.01;
        B.tones.forEach(([f, d, type, gap]) => { toneAt(a, out, f, d, type, t); t += d + (gap || 0.02); });
        return t - a.currentTime;
    }
    function gainNode(a, vol) { const g = a.createGain(); g.gain.value = Math.max(0, Math.min(1, (vol == null ? 70 : vol) / 100)); g.connect(a.destination); return g; }

    async function play(slot) {
        if (!SLOTS[slot]) return; const p = pref(slot); if (p.kind === "off") return;
        const a = ac(); if (!a) return; const out = gainNode(a, p.vol);
        if (p.kind === "file") {
            const buf = await bufferFor(slot); if (!buf) return builtOnce(a, out, SLOTS[slot].def);
            const s = a.createBufferSource(); s.buffer = buf; s.connect(out); s.start(); return;
        }
        builtOnce(a, out, p.name);
    }
    const running = {};
    async function start(slot) {
        if (running[slot] || !SLOTS[slot]) return;
        const p = pref(slot); if (p.kind === "off") { running[slot] = { stop() { } }; return; }
        const a = ac(); if (!a) return; const out = gainNode(a, p.vol);
        const h = { stopped: false, stop() { this.stopped = true; try { out.gain.setTargetAtTime(0, a.currentTime, 0.01); } catch (e) { } clearInterval(this.iv); if (this.src) try { this.src.stop(a.currentTime + 0.05); } catch (e) { } setTimeout(() => { try { out.disconnect(); } catch (e) { } }, 200); } };
        running[slot] = h;
        if (p.kind === "file") {
            const buf = await bufferFor(slot);
            if (h.stopped) return;
            if (buf) { const s = a.createBufferSource(); s.buffer = buf; s.loop = true; s.connect(out); s.start(); h.src = s; return; }
        }
        let name = p.kind === "file" ? SLOTS[slot].def : p.name; if (!BUILT[name]) name = SLOTS[slot].def;
        const B = BUILT[name];
        if (B.loopTone) { const o = a.createOscillator(); o.type = B.loopTone[1]; o.frequency.value = B.loopTone[0]; const g = a.createGain(); g.gain.value = B.loopTone[1] === "square" ? 0.08 : 0.2; o.connect(g).connect(out); o.start(); h.src = o; return; }
        const every = Math.max(B.loopEvery || 0.6, builtOnce(a, out, name) + 0.1);
        h.iv = setInterval(() => { if (!h.stopped) builtOnce(a, out, name); }, every * 1000);
    }
    function stop(slot) { const h = running[slot]; if (h) { h.stop(); delete running[slot]; } }
    function stopAll() { Object.keys(running).forEach(stop); }

    async function setFile(slot, file) {
        if (!file) throw new Error("No file picked.");
        if (file.size > MAX_BYTES) throw new Error("That file is " + (file.size / 1048576).toFixed(1) + " MB — sounds can be up to 30 MB.");
        const a = ac(); if (!a) throw new Error("This browser can't play sounds.");
        const bytes = await file.arrayBuffer();
        let buf; try { buf = await a.decodeAudioData(bytes.slice(0)); } catch (e) { throw new Error("That file couldn't be played — try an MP3, WAV, OGG or M4A file."); }
        if (buf.duration > MAX_SECS + 0.05) throw new Error("That sound is " + buf.duration.toFixed(1) + " seconds long — sounds can be up to 10 seconds.");
        await idbDo("readwrite", st => st.put(bytes, slot));
        buffers[slot] = buf;
        prefs[slot] = Object.assign(pref(slot), { kind: "file", file: (file.name || "sound").slice(0, 80), secs: +buf.duration.toFixed(1) }); save();
        if (running[slot]) { stop(slot); start(slot); }
    }

    const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    function css() {
        if (document.getElementById("cs-snd-css")) return;
        const s = document.createElement("style"); s.id = "cs-snd-css";
        s.textContent = `.cs-snd{position:fixed;inset:0;z-index:2147483000;background:rgba(2,6,23,.7);display:flex;align-items:center;justify-content:center;padding:1rem}
.cs-snd-box{background:var(--bg2,#111827);color:var(--text,#e5e7eb);border:1px solid var(--border,#334155);border-radius:14px;max-width:560px;width:100%;max-height:92vh;overflow:auto;padding:1rem 1.1rem}
.cs-snd-box h3{font-size:1.05rem;margin:0 0 .2rem;display:flex;align-items:center;gap:.5rem}.cs-snd-box h3 button{margin-left:auto}
.cs-snd-row{border-top:1px solid var(--border,#334155);padding:.6rem 0;display:grid;gap:.35rem}
.cs-snd-row b{font-size:.92rem}.cs-snd-row small{color:var(--text3,#94a3b8);font-size:.76rem}
.cs-snd-ctl{display:flex;gap:.4rem;align-items:center;flex-wrap:wrap}.cs-snd-ctl select{width:auto;max-width:15rem}
.cs-snd-ctl input[type=range]{width:7rem}.cs-snd-err{color:#ef4444;font-size:.78rem}.cs-snd-file{font-size:.76rem;color:var(--text2,#cbd5e1)}`;
        document.head.appendChild(s);
    }
    function open() {
        css();
        const wrap = document.createElement("div"); wrap.className = "cs-snd"; wrap.setAttribute("role", "dialog"); wrap.setAttribute("aria-label", "Sounds");
        const opts = (slot) => { const p = pref(slot); return Object.keys(BUILT).map(k => `<option value="b:${k}"${p.kind === "built" && p.name === k ? " selected" : ""}>${esc(BUILT[k].label)}</option>`).join("") +
            (p.file ? `<option value="file"${p.kind === "file" ? " selected" : ""}>Your sound: ${esc(p.file)}</option>` : "") + `<option value="pick">Your own sound…</option><option value="off"${p.kind === "off" ? " selected" : ""}>No sound</option>`; };
        wrap.innerHTML = `<div class="cs-snd-box"><h3><i class="fas fa-volume-high"></i> Sounds <button type="button" class="btn btn-sm btn-secondary" data-x>Done</button></h3>
  <p style="font-size:.84rem;color:var(--text3,#94a3b8);margin:0 0 .5rem;">Pick a sound for each, or use your own — an audio file up to 30 MB and 10 seconds. Your sounds stay in this browser; nothing is uploaded.</p>
  ${Object.keys(SLOTS).map(s => `<div class="cs-snd-row" data-slot="${s}"><div><b>${esc(SLOTS[s].label)}</b> <small>${esc(SLOTS[s].note)}</small></div>
    <div class="cs-snd-ctl"><select class="form-select form-select-sm" data-sel>${opts(s)}</select>
      <input type="range" min="0" max="100" step="5" value="${pref(s).vol}" data-vol title="Volume" aria-label="Volume">
      <button type="button" class="btn btn-sm btn-outline-secondary" data-test><i class="fas fa-play"></i> Test</button>
      <input type="file" accept="audio/*" hidden data-file></div><div class="cs-snd-err" data-err></div></div>`).join("")}
  <div style="display:flex;justify-content:space-between;margin-top:.4rem;"><button type="button" class="btn btn-sm btn-link" data-reset>Back to the standard sounds</button></div></div>`;
        document.body.appendChild(wrap);
        let testing = null;
        const endTest = () => { if (testing) { stop(testing); testing = null; } };
        const rerow = (row) => { row.querySelector("[data-sel]").innerHTML = opts(row.dataset.slot); };
        wrap.addEventListener("change", async (e) => {
            const row = e.target.closest("[data-slot]"); if (!row) return; const slot = row.dataset.slot, err = row.querySelector("[data-err]"); err.textContent = "";
            if (e.target.matches("[data-sel]")) {
                const v = e.target.value;
                if (v === "pick") { rerow(row); row.querySelector("[data-file]").click(); return; }
                prefs[slot] = Object.assign(pref(slot), v === "off" ? { kind: "off" } : v === "file" ? { kind: "file" } : { kind: "built", name: v.slice(2) }); save();
                if (running[slot]) { stop(slot); start(slot); }
            } else if (e.target.matches("[data-file]")) {
                const f = e.target.files[0]; e.target.value = ""; if (!f) return;
                err.textContent = "Checking the sound…";
                try { await setFile(slot, f); err.textContent = ""; rerow(row); play(slot); }
                catch (x) { err.textContent = x.message; rerow(row); }
            }
        });
        wrap.addEventListener("input", (e) => { const row = e.target.closest("[data-slot]"); if (row && e.target.matches("[data-vol]")) { prefs[row.dataset.slot] = Object.assign(pref(row.dataset.slot), { vol: +e.target.value }); save(); } });
        wrap.addEventListener("click", (e) => {
            if (e.target === wrap || e.target.closest("[data-x]")) { endTest(); wrap.remove(); return; }
            const t = e.target.closest("[data-test]");
            if (t) { const slot = t.closest("[data-slot]").dataset.slot; endTest(); if (SLOTS[slot].loop) { testing = slot; start(slot); setTimeout(() => { if (testing === slot) endTest(); }, 1500); } else play(slot); }
            if (e.target.closest("[data-reset]")) { if (!confirm("Use the standard sounds again? Your own sounds are removed from this browser.")) return; prefs = {}; save(); Object.keys(buffers).forEach(k => delete buffers[k]); idbDo("readwrite", st => st.clear()).catch(() => { }); wrap.querySelectorAll("[data-slot]").forEach(r => { rerow(r); r.querySelector("[data-vol]").value = 70; }); }
        });
        document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { endTest(); wrap.remove(); document.removeEventListener("keydown", esc); } });
    }
    function button(el, label) {
        if (!el) return null;
        const b = document.createElement("button"); b.type = "button"; b.className = "btn btn-sm btn-outline-secondary cs-snd-btn";
        b.innerHTML = '<i class="fas fa-volume-high"></i> ' + (label || "Sounds"); b.title = "Change the sounds, or use your own";
        b.addEventListener("click", open); el.appendChild(b); return b;
    }
    return { SLOTS, BUILT, play, start, stop, stopAll, open, button, setFile, MAX_BYTES, MAX_SECS, pref };
})();
if (typeof window !== "undefined") window.CsSounds = CsSounds;
