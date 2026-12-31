"use strict";
window.CsOwnFiles = (() => {
    const DB = "cs-own-boardviews", STORE = "files", KEEP = 8;
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const csrf = () => (typeof window.csCsrf === "function" ? window.csCsrf() : "") || ((document.querySelector('input[name="__RequestVerificationToken"]') || {}).value || "");

    let dbp = null;
    function db() {
        if (dbp) return dbp;
        dbp = new Promise((res, rej) => {
            if (!window.indexedDB) { rej(new Error("no-idb")); return; }
            const r = indexedDB.open(DB, 1);
            r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: "id" }); };
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error || new Error("idb"));
        });
        return dbp;
    }
    function tx(mode, fn) {
        return db().then((d) => new Promise((res, rej) => {
            const t = d.transaction(STORE, mode), st = t.objectStore(STORE);
            let out;
            const req = fn(st);
            if (req) req.onsuccess = () => { out = req.result; };
            t.oncomplete = () => res(out);
            t.onerror = () => rej(t.error || new Error("idb"));
            t.onabort = () => rej(t.error || new Error("idb"));
        }));
    }
    const getAll = () => tx("readonly", (st) => st.getAll()).then((a) => (a || []).sort((x, y) => (y.used || 0) - (x.used || 0)));
    const get = (id) => tx("readonly", (st) => st.get(id));
    const put = (rec) => tx("readwrite", (st) => st.put(rec));
    const del = (id) => tx("readwrite", (st) => st.delete(id));

    let unsaved = null;

    let cur = null;
    function load(id) {
        if (unsaved && unsaved.id === id) { cur = unsaved; return Promise.resolve(unsaved.data); }
        return get(id).then((rec) => {
            if (!rec || !rec.data) throw new Error("gone");
            rec.used = Date.now(); rec.notes = rec.notes || []; rec.readings = rec.readings || []; rec.expected = rec.expected || null;
            cur = rec; save();
            return rec.data;
        });
    }
    function save() { if (cur && cur !== unsaved) put(cur).catch(() => { if (window.csToast) window.csToast("The board could not be kept on this PC. Save a package to keep your notes."); }); }

    let shownOne = false;
    function shown(data) {
        shownOne = true;
        const name = data && (data.name || (data.board && data.board.boardName));
        if (name) { const t = $("bv-title"); if (t) t.textContent = name; document.title = name + " | Repair Bench"; }
        const st = $("bv-own-start"); if (st) st.hidden = true;
        widen(false);
        const rb = $("bv-own-recentbtn"); if (rb) { rb.hidden = false; rb.onclick = (e) => { e.preventDefault(); e.stopPropagation(); location.href = "/tools/board"; }; }
        const ex = $("bv-own-export"); if (ex) { ex.hidden = false; ex.onclick = exportPackage; }
        const ob = $("bv-own-obdata"), obf = $("bv-own-obfile");
        if (ob && obf) { ob.hidden = false; ob.onclick = () => { obf.value = ""; obf.click(); }; obf.onchange = () => { if (obf.files && obf.files[0]) loadObdata(obf.files[0]); }; }
        obButton();
        setupMine();
        if (data && data.warnings && data.warnings.length && window.csToast) window.csToast(data.warnings[0]);
    }

    const KINDS = { diode: { label: "Diode mode", ph: "e.g. 0.452 (or OL)" }, voltage: { label: "Voltage", ph: "e.g. 3.3 V" }, resistance: { label: "Resistance", ph: "e.g. 120 Ω" } };
    const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const stamp = (t) => { try { return new Date(t).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } };
    let pop = null, canvas = null, noteBtn = null, curNet = null;
    function closePop() { if (pop) { pop.remove(); pop = null; } }
    function openPop(html, ev) {
        closePop();
        pop = document.createElement("div"); pop.className = "bvc-pop"; pop.innerHTML = html;
        canvas.appendChild(pop);
        const r = canvas.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
        let x = ev && ev.clientX != null ? ev.clientX - r.left - w / 2 : (r.width - w) / 2;
        let y = ev && ev.clientY != null ? ev.clientY - r.top + 14 : 12;
        if (y + h > r.height - 8) y = ev && ev.clientY != null ? ev.clientY - r.top - h - 30 : 12;
        pop.style.left = Math.max(8, Math.min(x, r.width - w - 8)) + "px"; pop.style.top = Math.max(8, y) + "px";
        const c = pop.querySelector(".bvc-close"); if (c) c.onclick = () => { closePop(); BoardView.pickPoint(null); if (noteBtn) noteBtn.classList.remove("active"); };
        return pop;
    }
    function drawNotes() {
        if (!cur) return;
        BoardView.setNotes(cur.notes.map(n => ({ id: n.id, side: n.side, x: n.x, y: n.y, text: n.text })), openNote);
        if (BoardView.setNetMarks) BoardView.setNetMarks(cur.readings.map(r => r.net));
        if (noteBtn) { const k = noteBtn.querySelector(".bvc-count"); if (k) k.textContent = cur.notes.length ? " " + cur.notes.length : ""; }
    }
    function openNote(n, ev) {
        const note = cur.notes.find(x => x.id === n.id); if (!note) return;
        const p = openPop('<div class="bvc-pop-h"><i class="fas fa-thumbtack"></i> Your note<button type="button" class="bvc-close" aria-label="Close">&times;</button></div>' +
            '<p class="bvc-text">' + esc(note.text) + '</p><div class="bv-meta">' + esc(stamp(note.at)) + '</div>' +
            '<div class="bvc-acts"><button type="button" class="btn btn-sm btn-outline-danger" data-act="delete"><i class="fas fa-trash"></i> Delete</button></div>', ev);
        p.querySelector("[data-act]").onclick = () => {
            if (!(window.csDlgWin || window).confirm("Delete this note?")) return;
            cur.notes = cur.notes.filter(x => x.id !== note.id); save(); drawNotes(); closePop();
        };
    }
    function startNote() {
        closePop();
        if (BoardView.picking()) { BoardView.pickPoint(null); noteBtn.classList.remove("active"); return; }
        noteBtn.classList.add("active");
        const hint = openPop('<div class="bvc-pop-h"><i class="fas fa-thumbtack"></i> Tap the spot on the board for your note<button type="button" class="bvc-close" aria-label="Cancel">&times;</button></div>');
        hint.classList.add("hint");
        BoardView.pickPoint((pt) => {
            noteBtn.classList.remove("active");
            const p = openPop('<div class="bvc-pop-h"><i class="fas fa-thumbtack"></i> New note<button type="button" class="bvc-close" aria-label="Cancel">&times;</button></div>' +
                '<form><textarea class="form-control form-control-sm" rows="3" maxlength="500" required placeholder="e.g. Reflowed this, check again after a week"></textarea>' +
                '<div class="bvc-acts"><button type="submit" class="btn btn-sm btn-primary">Pin it</button></div><div class="bv-meta">Kept with this file on this PC.</div></form>', { clientX: pt.clientX, clientY: pt.clientY });
            const ta = p.querySelector("textarea"); ta.focus();
            p.querySelector("form").onsubmit = (e) => {
                e.preventDefault();
                const text = ta.value.trim(); if (!text) return;
                cur.notes.push({ id: newId(), side: pt.side, x: pt.x, y: pt.y, text: text.slice(0, 500), at: Date.now() });
                save(); drawNotes(); closePop();
            };
        });
    }
    const repair = () => { try { return window.csRepair && window.csRepair.active(); } catch (e) { return null; } };
    const meterText = () => { try { const t = parent !== window && parent.RB ? parent.RB.tools()["/tools/meter"] : ""; return /\d|OL/.test(t || "") ? t : ""; } catch (e) { return ""; } };
    function meterButton(f) {
        const b = f.querySelector(".bvo-meter"); if (!b) return;
        const draw = () => { if (!b.isConnected || f.hidden) return clearInterval(tick); const t = meterText(); b.hidden = !t; if (t) b.innerHTML = '<i class="fas fa-gauge-high"></i> <span>From the meter</span> <b translate="no">' + esc(t) + '</b>'; };
        const tick = setInterval(draw, 400); draw();
        b.onclick = () => {
            const t = meterText(); if (!t) return;
            const m = (() => { try { return parent.RB.meterMode || ""; } catch (e) { return ""; } })(), k = /diode/i.test(m) ? "diode" : /Ω/.test(t) ? "resistance" : /V/.test(t) ? "voltage" : null, r = k && f.querySelector('input[value="' + k + '"]');
            if (r) { r.checked = true; r.onchange(); }
            f.querySelector(".bvc-v").value = t.slice(0, 40);
        };
    }
    function markHtml(j) {
        if (!j) return "";
        const m = JUDGE[j];
        return ' <span class="bvo-mark" style="background:' + m[0] + '" title="' + esc(m[1]) + '" aria-label="' + esc(m[1]) + '"></span>';
    }
    function renderNet(info) {
        curNet = info;
        const el = info.el; if (!el || !el.isConnected || !cur) return;
        const rs = cur.readings.filter(r => r.net === info.name), ex = expectedFor(info.name);
        let h = expectedHtml(info) + '<div class="bv-sec bvc"><div class="bv-sec-h"><i class="fas fa-gauge-high"></i> Your readings' + (rs.length ? ' <small>' + rs.length + '</small>' : '') + '</div>';
        h += rs.length ? '<ul class="bvc-list">' + rs.map(r => '<li data-r="' + esc(r.id) + '"><div><span class="bvc-kind">' + esc((KINDS[r.kind] || KINDS.voltage).label) + '</span> <b class="bvc-val">' + esc(r.value) + '</b>' + markHtml(ex ? judge(r.kind, r.value, ex.vals) : null) + '</div>' +
                (r.note ? '<div class="bvc-note">' + esc(r.note) + '</div>' : '') +
                '<div class="bv-meta">' + esc(stamp(r.at)) + ' <button type="button" class="bvc-btn del" data-act="delete" title="Delete"><i class="fas fa-trash"></i></button></div></li>').join("") + '</ul>'
             : '<p class="text-muted" style="font-size:.82rem;margin:.2rem 0 .4rem;">None yet.</p>';
        h += '<button type="button" class="btn btn-sm btn-outline-primary bvc-add"><i class="fas fa-plus"></i> Add a reading</button>' +
             '<form class="bvc-form" hidden><div class="bvc-kinds">' + Object.keys(KINDS).map((k, i) => '<label><input type="radio" name="bvo-kind" value="' + k + '"' + (i === 0 ? ' checked' : '') + '> ' + KINDS[k].label + '</label>').join("") + '</div>' +
             '<input class="form-control form-control-sm bvc-v" maxlength="40" required placeholder="' + KINDS.diode.ph + '" autocomplete="off">' +
             '<input class="form-control form-control-sm bvc-n" maxlength="200" placeholder="How you measured it (optional)">' +
             '<button type="button" class="btn btn-sm btn-outline-secondary bvo-meter" hidden></button>' +
             (repair() ? '<label class="bvo-rep"><input type="checkbox" class="bvo-add" checked> Add to <b translate="no">' + esc(repair().name) + '</b></label>' : '') +
             '<div style="display:flex;gap:.4rem;"><button type="submit" class="btn btn-sm btn-primary">Save</button><button type="button" class="btn btn-sm btn-secondary bvc-cancel">Cancel</button></div></form></div>';
        el.innerHTML = h;
        const add = el.querySelector(".bvc-add"), f = el.querySelector(".bvc-form");
        add.onclick = () => { add.hidden = true; f.hidden = false; f.querySelector(".bvc-v").focus(); meterButton(f); };
        f.querySelector(".bvc-cancel").onclick = () => { add.hidden = false; f.hidden = true; };
        f.querySelectorAll('input[name="bvo-kind"]').forEach(r => r.onchange = () => { f.querySelector(".bvc-v").placeholder = KINDS[r.value].ph; });
        f.onsubmit = (e) => {
            e.preventDefault();
            const kind = (f.querySelector('input[name="bvo-kind"]:checked') || {}).value || "diode", v = f.querySelector(".bvc-v").value.trim();
            if (!v) return;
            cur.readings.push({ id: newId(), net: info.name, kind: kind, value: v.slice(0, 40), note: f.querySelector(".bvc-n").value.trim().slice(0, 200), at: Date.now() });
            const r = cur.readings[cur.readings.length - 1], box = f.querySelector(".bvo-add");
            if (box && box.checked) window.csRepair.add({ tool: "board", title: r.net + ": " + r.value, summary: [KINDS[kind].label, String(cur.name || ""), r.note].filter(Boolean).join(" · "), data: { board: cur.name, net: r.net, kind: kind, value: r.value } }).catch((x) => { if (window.csToast) window.csToast(x.message); });
            save(); drawNotes(); renderNet(info);
        };
        const obr = el.querySelector("[data-act=ob-remove]");
        if (obr) obr.onclick = () => {
            if (!(window.csDlgWin || window).confirm("Remove the expected readings from this board? You can load the .obdata file again any time.")) return;
            cur.expected = null; obIndex = null; save(); obButton(); renderNet(info);
        };
        el.querySelectorAll("li[data-r] [data-act=delete]").forEach(b => b.onclick = () => {
            const id = b.closest("li").getAttribute("data-r");
            cur.readings = cur.readings.filter(r => r.id !== id); save(); drawNotes(); renderNet(info);
        });
    }
    const OB_KIND = { d: "diode", v: "voltage", r: "resistance" }, OB_KIND_SET = new Set(["diode", "voltage", "resistance"]);
    function splitObLine(line) {
        const m = /^(\S+)\s+(\S+)\s*(.*)$/.exec(line); if (!m) return null;
        let rest = m[3].trim(), value = "", comment = "";
        const q = rest.indexOf("'");
        if (q === 0) comment = rest; else if (q > 0) { value = rest.slice(0, q).trim(); comment = rest.slice(q); } else value = rest;
        comment = comment.replace(/^'+|'+$/g, "").trim();
        return { name: m[1], type: m[2], value: value, comment: comment };
    }
    function parseObdata(text) {
        const lines = String(text).replace(/^\uFEFF/, "").split(/\r?\n/);
        if (!/OBDATA_V\d+/i.test(lines.slice(0, 20).join("\n")) && !/NETS_DATA_START/.test(text)) throw new Error("That isn't an OpenBoardData (.obdata) file.");
        const out = { header: {}, nets: {}, aliases: {}, comps: {}, notes: {}, count: 0 };
        let sec = "";
        for (let i = 0; i < lines.length && i < 400000; i++) {
            const raw = lines[i].trim(); if (!raw || raw.startsWith("#")) continue;
            const mk = /^([A-Z]+)_DATA_(START|END)$/.exec(raw);
            if (mk) { sec = mk[2] === "START" ? mk[1] : ""; continue; }
            if (sec === "HEADER") {
                const h = /^(\S+)\s*(.*)$/.exec(raw); if (!h) continue;
                if (/^OBDATA_V/i.test(h[1])) { out.header.version = h[1].slice(0, 20); out.header.home = h[2].slice(0, 200); }
                else if (Object.keys(out.header).length < 20) out.header[h[1].toLowerCase().slice(0, 20)] = h[2].slice(0, 200);
            } else if (sec === "NETS") {
                const l = splitObLine(raw); if (!l) continue;
                const name = l.name.slice(0, 200), t = l.type.toLowerCase();
                if (OB_KIND[t]) {
                    if (!l.value) continue;
                    (out.nets[name] = out.nets[name] || []).push({ k: OB_KIND[t], v: l.value.slice(0, 40), c: l.comment.slice(0, 200) });
                    out.count++;
                } else if (t === "a" && l.value) out.aliases[l.value.slice(0, 200)] = name;
                else if (t === "t" && (l.comment || l.value)) out.notes[name] = (l.comment || l.value).slice(0, 300);
            } else if (sec === "COMPONENTS") {
                const l = splitObLine(raw); if (!l || !l.value) continue;
                const list = (out.comps[l.name.slice(0, 40)] = out.comps[l.name.slice(0, 40)] || []);
                if (list.length < 10) list.push({ k: l.type.slice(0, 2), v: l.value.slice(0, 80), c: l.comment.slice(0, 200) });
            }
        }
        if (!out.count && !Object.keys(out.notes).length) throw new Error("There are no net readings in that file.");
        return out;
    }
    function boardNets() {
        const set = new Set(), d = cur && cur.data;
        if (d && d.layout && Array.isArray(d.layout.nets)) d.layout.nets.forEach(n => { if (n) set.add(n); });
        if (d && Array.isArray(d.components)) d.components.forEach(c => { if (c && c.netName) set.add(c.netName); });
        return set;
    }
    let obIndex = null;
    function expectedFor(net) {
        const e = cur && cur.expected; if (!e || !net) return null;
        if (e.nets[net]) return { name: net, vals: e.nets[net], note: e.notes[net] };
        if (!obIndex) { obIndex = {}; Object.keys(e.nets).concat(Object.keys(e.notes)).forEach(n => { obIndex[n.toLowerCase()] = n; }); Object.keys(e.aliases).forEach(a => { obIndex[a.toLowerCase()] = e.aliases[a]; }); }
        const n = e.aliases[net] || obIndex[String(net).toLowerCase()];
        return n && (e.nets[n] || e.notes[n]) ? { name: n, vals: e.nets[n] || [], note: e.notes[n] } : null;
    }
    function rnum(s) {
        const t = String(s || "").trim().toLowerCase().replace(/,/g, ".").replace(/\s+/g, "");
        if (!t) return null;
        if (/^(ol|o\.l\.?|open|inf|∞|-+)$/.test(t)) return Infinity;
        const m = /^(-?\d*\.?\d+)(m|k|meg|m(?=ω|ohm)|u|µ)?(v|mv|ω|ohm|ohms|r)?$/.exec(t);
        if (!m) return null;
        let v = parseFloat(m[1]); const p = m[2] || "", u = m[3] || "";
        if (u === "mv") v /= 1000;
        if (p === "k") v *= 1e3; else if (p === "meg") v *= 1e6; else if (p === "m") v *= (u === "ω" || u === "ohm" || u === "ohms" || u === "r") ? 1e6 : 1e-3; else if (p === "u" || p === "µ") v *= 1e-6;
        return isFinite(v) ? v : null;
    }
    function judge(kind, mine, vals) {
        const a = rnum(mine), exp = vals.filter(x => x.k === kind).map(x => rnum(x.v)).filter(x => x !== null);
        if (a === null || !exp.length) return null;
        const finite = exp.filter(isFinite);
        if (!isFinite(a)) return finite.length < exp.length ? "good" : "off";
        if (!finite.length) return "off";
        const lo = Math.min.apply(null, finite), hi = Math.max.apply(null, finite);
        if (a >= lo && a <= hi) return "good";
        const e = a < lo ? lo : hi, d = Math.abs(a - e), rel = e !== 0 ? d / Math.abs(e) : Infinity;
        const T = kind === "diode" ? [0.02, 0.05, 0.06, 0.12] : kind === "voltage" ? [0.05, 0.05, 0.15, 0.12] : [0.5, 0.10, 2, 0.25];
        if (d <= T[0] || rel <= T[1]) return "good";
        if (d <= T[2] || rel <= T[3]) return "close";
        return "off";
    }
    const JUDGE = { good: ["#16a34a", "Matches the expected reading"], close: ["#d97706", "Near the expected reading. Check again."], off: ["#dc2626", "Different from the expected reading"] };
    function obButton() {
        const b = $("bv-own-obdata"); if (!b) return;
        const e = cur && cur.expected;
        b.classList.toggle("btn-success", !!e); b.classList.toggle("btn-secondary", !e);
        b.innerHTML = '<i class="fas fa-list-check"></i> ' + (e ? "Expected readings: " + esc(e.matched) + (e.matched === 1 ? " net" : " nets") : "Add expected readings");
        b.title = e ? "From " + e.file + ". Click to load a different .obdata file." : "Load an OpenBoardData (.obdata) file with known-good readings for this board";
    }
    function loadObdata(file) {
        if (!cur) { msg("Open a board first, then add its .obdata file.", true); return; }
        if (file.size > 20 * 1000 * 1000) { if (window.csToast) window.csToast("That .obdata file is too big (20 MB at most)."); return; }
        file.text().then((t) => {
            const o = parseObdata(t), nets = boardNets();
            let matched = 0, inFile = 0;
            const lower = new Set(Array.from(nets).map(n => String(n).toLowerCase()));
            Object.keys(o.nets).forEach(n => { inFile++; if (nets.has(n) || lower.has(n.toLowerCase())) matched++; });
            Object.keys(o.aliases).forEach(a => { if (nets.has(a) || lower.has(a.toLowerCase())) matched++; });
            cur.expected = { file: String(file.name).slice(0, 200), header: o.header, nets: o.nets, aliases: o.aliases, notes: o.notes, comps: o.comps, count: o.count, inFile: inFile, matched: matched, at: Date.now() };
            obIndex = null; save(); obButton();
            if (curNet) renderNet(curNet);
            if (window.csToast) window.csToast(matched
                ? "Loaded " + o.count + " expected readings. " + matched + " of " + inFile + " nets match this board. Pick a net to see them."
                : "Loaded " + o.count + " readings, but none of its " + inFile + " net names are on this board. It was probably made for a different board file.");
        }).catch((e) => { if (window.csToast) window.csToast(e && e.message && !/JSON|undefined/.test(e.message) ? e.message : "That .obdata file couldn't be read."); });
    }
    function expectedHtml(info) {
        const e = cur && cur.expected; if (!e) return "";
        const x = expectedFor(info.name);
        let h = '<div class="bv-sec bvc bvo-exp"><div class="bv-sec-h"><i class="fas fa-list-check"></i> Expected readings' + (x && x.vals.length ? ' <small>' + x.vals.length + '</small>' : '') + '</div>';
        if (!x) h += '<p class="text-muted" style="font-size:.82rem;margin:.2rem 0 .3rem;">' + esc(e.file) + ' has nothing for this net.</p>';
        else {
            const by = {};
            x.vals.forEach(v => { (by[v.k] = by[v.k] || []).push(v); });
            h += '<ul class="bvc-list">' + Object.keys(by).map(k => {
                const vs = by[k], nums = vs.map(v => rnum(v.v)).filter(n => n !== null && isFinite(n));
                const shown = vs.length > 1 && nums.length === vs.length ? (Math.min.apply(null, nums) === Math.max.apply(null, nums) ? vs[0].v : vs.map(v => v.v).sort((a, b) => rnum(a) - rnum(b))[0] + " – " + vs.map(v => v.v).sort((a, b) => rnum(b) - rnum(a))[0]) : vs.map(v => v.v).join(", ");
                const notes = vs.map(v => v.c).filter(Boolean);
                return '<li><div><span class="bvc-kind">' + esc((KINDS[k] || KINDS.voltage).label) + '</span> <b class="bvc-val">' + esc(shown) + '</b>' + (vs.length > 1 ? ' <small class="text-muted">' + vs.length + ' readings</small>' : '') + '</div>' +
                    (notes.length ? '<div class="bvc-note">' + esc(notes.slice(0, 3).join(" · ")) + '</div>' : '') + '</li>';
            }).join("") + '</ul>';
            if (x.note) h += '<div class="bvc-note" style="margin-bottom:.3rem;"><i class="fas fa-comment-dots"></i> ' + esc(x.note) + '</div>';
            if (x.name !== info.name) h += '<div class="bv-meta">Listed as ' + esc(x.name) + ' in the file.</div>';
        }
        h += '<div class="bv-meta bvo-src">From <b>' + esc(e.file) + '</b> · <a href="https://openboarddata.org" target="_blank" rel="noopener">OpenBoardData</a> (ODbL) · <button type="button" class="bvc-btn del" data-act="ob-remove" title="Remove these expected readings from this board"><i class="fas fa-xmark"></i> Remove</button></div></div>';
        return h;
    }

    let mineSet = false;
    function setupMine() {
        if (mineSet || !cur || typeof BoardView === "undefined") return; mineSet = true;
        canvas = document.querySelector(".bv-viewer-canvas"); noteBtn = $("v-note");
        if (noteBtn) noteBtn.onclick = startNote;
        if (BoardView.onNet) BoardView.onNet(renderNet);
        drawNotes();
    }

    function exportPackage() {
        if (!cur) return;
        const pkg = { kind: "circuitscope.boardview", v: 1, name: cur.name, format: cur.format, saved: new Date().toISOString(),
                      board: cur.data, notes: cur.notes || [], readings: cur.readings || [], expected: cur.expected || null };
        const blob = new Blob([JSON.stringify(pkg)], { type: "application/json" });
        const a = document.createElement("a");
        a.download = String(cur.name || "board").replace(/\.[a-z0-9_]+$/i, "").replace(/[^\w\- .]+/g, "").trim().slice(0, 80) + ".csbv";
        a.href = URL.createObjectURL(blob); document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
        if (window.csToast) window.csToast("Package saved. Open it on any computer to get the board, notes and readings back.");
    }
    const str = (v, n) => typeof v === "string" ? v.slice(0, n) : null;
    const num = (v) => typeof v === "number" && isFinite(v) ? v : null;
    function cleanCopper(c) {
        if (!c || typeof c !== "object" || !Array.isArray(c.layers)) return null;
        const rows = (a, min, n) => (Array.isArray(a) ? a : []).slice(0, n).filter(q => Array.isArray(q) && q.length >= min && q.length <= 12 && q.every(x => num(x) != null));
        const layers = c.layers.slice(0, 64).map(l => ({ n: str(l && l.n, 60) || "", s: num(l && l.s) || 0 }));
        const zones = (Array.isArray(c.zones) ? c.zones : []).slice(0, 5000).filter(z => z && num(z.l) != null && Array.isArray(z.p)).map(z => ({ l: z.l, net: num(z.net) == null ? -1 : z.net, p: z.p.slice(0, 500).filter(Array.isArray).map(q => q.slice(0, 20000).filter(t => Array.isArray(t) && num(t[0]) != null && num(t[1]) != null).map(t => [t[0], t[1]])) }));
        return { layers: layers, tracks: rows(c.tracks, 4, 200000), vias: rows(c.vias, 2, 100000), zones: zones };
    }
    function cleanPackage(p) {
        if (!p || p.kind !== "circuitscope.boardview" || !p.board || !Array.isArray(p.board.components)) throw new Error("That is not a boardview package.");
        const b = p.board;
        const comps = b.components.slice(0, 60000).map(c => c && ({
            componentId: num(c.componentId), refDesignator: str(c.refDesignator, 40) || "", componentType: str(c.componentType, 40), partNumber: str(c.partNumber, 100),
            value: str(c.value, 100), package: str(c.package, 100), shortDescription: str(c.shortDescription, 480), netName: str(c.netName, 80),
            positionX: num(c.positionX), positionY: num(c.positionY), width: num(c.width), height: num(c.height), side: c.side === 1 ? 1 : 0, rotation: num(c.rotation)
        })).filter(c => c && c.componentId != null && c.positionX != null && c.positionY != null);
        if (!comps.length) throw new Error("The package has no parts in it.");
        let layout = null;
        const L = b.layout;
        if (L && typeof L === "object") {
            const pt = (q) => Array.isArray(q) && q.length >= 2 && num(q[0]) != null && num(q[1]) != null ? [q[0], q[1]] : null;
            const outline = {};
            ["0", "1"].forEach(k => { if (Array.isArray(L.outline && L.outline[k])) outline[k] = L.outline[k].slice(0, 200).filter(Array.isArray).map(poly => poly.slice(0, 20000).map(pt).filter(Boolean)); });
            const pads = {};
            if (L.pads && typeof L.pads === "object") Object.keys(L.pads).slice(0, 60000).forEach(k => {
                if (!/^\d{1,9}$/.test(k) || !Array.isArray(L.pads[k])) return;
                pads[k] = L.pads[k].slice(0, 5000).filter(q => Array.isArray(q) && q.length >= 3 && q.slice(0, 3).every(x => num(x) != null)).map(q => [q[0], q[1], Math.trunc(q[2])]);
            });
            const mm = {}; if (L.mm && typeof L.mm === "object") ["0", "1"].forEach(k => { if (num(L.mm[k]) != null) mm[k] = L.mm[k]; });
            layout = { v: 1, outline: outline, nets: Array.isArray(L.nets) ? L.nets.slice(0, 100000).map(n => str(n, 200) || "") : [], pads: pads,
                       mm: Object.keys(mm).length ? mm : null, mmFrom: str(L.mmFrom, 200), mmRough: L.mmRough === true, copper: cleanCopper(L.copper) };
        }
        const name = str(p.name, 200) || "board";
        const notes = (Array.isArray(p.notes) ? p.notes : []).slice(0, 2000).map(n => n && num(n.x) != null && num(n.y) != null && str(n.text, 500) ?
            { id: str(n.id, 40) || newId(), side: n.side === 1 ? 1 : 0, x: n.x, y: n.y, text: str(n.text, 500), at: num(n.at) || Date.now() } : null).filter(Boolean);
        const readings = (Array.isArray(p.readings) ? p.readings : []).slice(0, 20000).map(r => r && str(r.net, 200) && str(r.value, 40) ?
            { id: str(r.id, 40) || newId(), net: str(r.net, 200), kind: KINDS[r.kind] ? r.kind : "voltage", value: str(r.value, 40), note: str(r.note, 200) || "", at: num(r.at) || Date.now() } : null).filter(Boolean);
        const expected = cleanExpected(p.expected);
        const data = { ok: true, success: true, name: name, format: str(p.format, 80) || "CircuitScope package", warnings: [], sizeMm: str(b.sizeMm, 40),
                       board: { boardId: 0, boardName: str(b.board && b.board.boardName, 200) || name, dimensionsMm: str(b.board && b.board.dimensionsMm, 40) },
                       components: comps, layout: layout, knowledge: null };
        return { name: name, format: data.format, data: data, notes: notes, readings: readings, expected: expected };
    }
    function cleanExpected(e) {
        if (!e || typeof e !== "object" || !e.nets || typeof e.nets !== "object") return null;
        const nets = {}, aliases = {}, notes = {}, header = {};
        let count = 0;
        Object.keys(e.nets).slice(0, 100000).forEach(n => {
            if (!Array.isArray(e.nets[n])) return;
            const vs = e.nets[n].slice(0, 50).map(v => v && OB_KIND_SET.has(v.k) && str(v.v, 40) ? { k: v.k, v: str(v.v, 40), c: str(v.c, 200) || "" } : null).filter(Boolean);
            if (vs.length) { nets[String(n).slice(0, 200)] = vs; count += vs.length; }
        });
        if (e.aliases && typeof e.aliases === "object") Object.keys(e.aliases).slice(0, 20000).forEach(a => { const t = str(e.aliases[a], 200); if (t) aliases[String(a).slice(0, 200)] = t; });
        if (e.notes && typeof e.notes === "object") Object.keys(e.notes).slice(0, 20000).forEach(n => { const t = str(e.notes[n], 300); if (t) notes[String(n).slice(0, 200)] = t; });
        if (e.header && typeof e.header === "object") Object.keys(e.header).slice(0, 20).forEach(k => { const t = str(e.header[k], 200); if (t) header[String(k).slice(0, 20)] = t; });
        if (!count && !Object.keys(notes).length) return null;
        return { file: str(e.file, 200) || "expected readings", header: header, nets: nets, aliases: aliases, notes: notes, comps: {}, count: count,
                 inFile: num(e.inFile) || Object.keys(nets).length, matched: num(e.matched) || 0, at: num(e.at) || Date.now() };
    }
    function openPackage(file) {
        busy = true; start(); msg("Opening the package…");
        file.text().then((t) => {
            const p = cleanPackage(JSON.parse(t));
            const rec = { id: newId() + "p", name: p.name, format: p.format, parts: p.data.components.length, size: file.size, used: Date.now(), data: p.data, notes: p.notes, readings: p.readings, expected: p.expected || null };
            return keep(rec);
        }).catch((e) => { busy = false; msg(e && e.message && !/JSON/.test(e.message) ? e.message : "That package could not be read. It may be damaged.", true); });
    }
    function keep(rec) {
        return put(rec)
            .then(() => getAll().then((all) => Promise.all(all.slice(KEEP).map((o) => del(o.id)))))
            .then(() => { location.href = "/tools/board?open=" + encodeURIComponent(rec.id); })
            .catch(() => {
                busy = false;
                if (shownOne || typeof window.csOwnShow !== "function") { msg("Files cannot be kept here, so one is shown at a time. Reload the page and open the file again.", true); return; }
                unsaved = rec; window.csOwnShow(rec.id);
            });
    }

    function msg(text, err) {
        const m = $("bv-own-msg"); if (!m) return;
        m.hidden = !text; m.textContent = text || ""; m.classList.toggle("err", !!err);
    }
    function bar(pct) {
        const b = $("bv-own-bar"); if (!b) return;
        b.hidden = pct == null; if (pct != null) b.firstElementChild.style.width = Math.max(3, Math.min(100, pct)) + "%";
    }
    function when(t) {
        const d = new Date(t), now = new Date();
        return d.toDateString() === now.toDateString() ? "today " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString();
    }
    function listRecent() {
        const box = $("bv-own-recent"), list = $("bv-own-list");
        if (!box || !list) return;
        getAll().then((all) => {
            box.hidden = !all.length;
            list.innerHTML = all.map((r) =>
                '<div class="bv-own-row"><i class="fas fa-file-lines" style="opacity:.6"></i><div><b title="' + esc(r.name) + '">' + esc(r.name) + '</b>' +
                '<small>' + esc([r.format, r.parts ? r.parts + " parts" : null, (r.notes || []).length ? r.notes.length + " notes" : null, (r.readings || []).length ? r.readings.length + " readings" : null, r.expected ? "expected readings" : null, r.used ? "opened " + when(r.used) : null].filter(Boolean).join(" · ")) + '</small></div>' +
                '<a class="btn btn-sm btn-primary" href="/tools/board?open=' + encodeURIComponent(r.id) + '">Open</a>' +
                '<button type="button" class="btn btn-sm btn-outline-secondary" data-forget="' + esc(r.id) + '" title="Remove it from the list" aria-label="Remove ' + esc(r.name) + ' from the list"><i class="fas fa-xmark"></i></button></div>').join("");
            list.querySelectorAll('a[href^="/tools/board"]').forEach((a) => a.onclick = (e) => { if (e.ctrlKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); location.href = a.getAttribute("href"); });
            list.querySelectorAll("[data-forget]").forEach((b) => b.onclick = () => del(b.getAttribute("data-forget")).then(listRecent));
        }).catch(() => { box.hidden = true; });
    }
    function widen(on) {
        const lay = document.querySelector(".bv-viewer-layout"); if (!lay || lay.classList.contains("bv-own-empty") === on) return;
        lay.classList.toggle("bv-own-empty", on);
        window.dispatchEvent(new Event("resize"));
        if (window.BoardView && BoardView.overlayShown) try { BoardView.overlayShown(); } catch (e) { }
    }
    function start(message) {
        const st = $("bv-own-start"); if (st) st.hidden = false;
        if (!shownOne) widen(true);
        msg(message, !!message);
        listRecent();
    }

    let busy = false;
    function send(file) {
        if (!file || busy) return;
        if (/\.csbv$/i.test(file.name)) { openPackage(file); return; }
        if (/\.obdata$/i.test(file.name)) { if (cur && shownOne) loadObdata(file); else { start(); msg("Open the board first, then add its .obdata file with Add expected readings.", true); } return; }
        const inp = $("bv-own-file"), max = (inp && +inp.dataset.max) || 25 * 1000 * 1000;
        if (file.size > max) { start(); msg("That file is too big. The viewer takes files up to " + Math.round(max / 1e6) + " MB (a zip of it may be smaller).", true); return; }
        busy = true; start(); msg("Opening " + file.name + "…"); bar(0);
        const fd = new FormData(); fd.append("file", file, file.name);
        const x = new XMLHttpRequest();
        x.open("POST", "/tools/board/open");
        x.setRequestHeader("RequestVerificationToken", csrf());
        x.setRequestHeader("X-Requested-With", "fetch");
        x.upload.onprogress = (e) => { if (e.lengthComputable) { bar(e.loaded / e.total * 90); if (e.loaded >= e.total) msg("Reading the board…"); } };
        x.onerror = () => { busy = false; bar(null); msg("The file could not be opened. Check that Repair Bench is still running.", true); };
        x.onload = () => {
            busy = false; bar(null);
            let r = null; try { r = JSON.parse(x.responseText); } catch (e) { }
            if (x.status === 401 || x.status === 403 || /\/account\/login/i.test(x.responseURL || "")) { msg("Sign in to open files.", true); return; }
            if (x.status === 429) { msg((r && r.error) || "You've opened a lot of files in a short time — wait a few minutes and try again.", true); return; }
            if (!r || !r.ok) { msg((r && r.error) || "That file couldn't be read.", true); return; }
            bar(100);
            const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
            busy = true;
            keep({ id: id, name: r.name || file.name, format: r.format || "", parts: (r.components || []).length, size: file.size, used: Date.now(), data: r, notes: [], readings: [] });
        };
        x.send(fd);
    }

    function wire() {
        const input = $("bv-own-file");
        if (!input) return;
        document.querySelectorAll("[data-own-open]").forEach((b) => b.addEventListener("click", () => { input.value = ""; input.click(); }));
        input.addEventListener("change", () => { if (input.files && input.files[0]) send(input.files[0]); });
        const area = document.querySelector(".bv-viewer-canvas") || document.body, st = $("bv-own-start");
        let depth = 0;
        const has = (e) => e.dataTransfer && [].some.call(e.dataTransfer.types || [], (t) => t === "Files");
        area.addEventListener("dragenter", (e) => { if (!has(e)) return; e.preventDefault(); depth++; if (st) { st.hidden = false; st.classList.add("drag"); } });
        area.addEventListener("dragover", (e) => { if (has(e)) e.preventDefault(); });
        area.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; if (st) st.classList.remove("drag"); } });
        area.addEventListener("drop", (e) => {
            if (!has(e)) return; e.preventDefault(); depth = 0; if (st) st.classList.remove("drag");
            const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) send(f);
        });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();

    return { load, shown, start };
})();
