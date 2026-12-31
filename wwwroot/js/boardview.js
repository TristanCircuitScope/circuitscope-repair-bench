"use strict";
const BoardView = (() => {
    const NS = "http://www.w3.org/2000/svg";
    let svg, imgEl, panelEl, listEl, detailEl, searchEl, canvasEl;
    let comps = [], allComps = [], byId = {}, allById = {}, boardName = "", selectedId = null;
    let curSide = null, mirror = false;
    let frontImg = null, backImg = null;
    const aiCache = {};
    let vb = { x: 0, y: 0, w: 1000, h: 1000 };
    let angle = 0;
    let rotCbs = [];
    let fixedView = false;
    let knowledge = null;
    let layout = null;
    let selNet = null;
    const onSelectCbs = [];
    const sideCbs = [], netCbs = [];

    let opts = { viewer: false, boardId: 0, boardMm: null };
    let pcb = false, ghost = false;
    let padList = [], padGrid = new Map(), compGroups = {};
    const CELL = 25;
    let netInfo = null;
    let tab = "parts", netFilter = "all";
    let tipEl = null, miniEl = null, measEl = null, tipTimer = 0, pinTimer = 0;
    const measure = { on: false, a: null, b: null };
    let notes = [], noteClickCb = null, pickCb = null, tipExtra = null;
    const hiddenLayers = new Set();
    let palette = "std", netMarks = new Set(), viewTimer = 0, cullTimer = 0, liveEl = null;
    const COLOUR_KEYS = ["bg", "board", "edge", "part", "partEdge", "label", "gnd", "pwr", "sig", "sel", "net"];
    const PRESETS = {
        std:      { bg: "#0e1116", board: "#0b4a2e", edge: "#d9e0e3", part: "#050806", partEdge: "#d9e0e3", label: "#ffffff", gnd: "#8d96a0", pwr: "#e5534b", sig: "#c9a227", sel: "#ff6600", net: "#ffd600" },
        cvd:      { bg: "#0e1116", board: "#123a4a", edge: "#d9e0e3", part: "#050806", partEdge: "#d9e0e3", label: "#ffffff", gnd: "#9e9e9e", pwr: "#0072b2", sig: "#e69f00", sel: "#cc79a7", net: "#f0e442" },
        contrast: { bg: "#000000", board: "#00170b", edge: "#ffffff", part: "#000000", partEdge: "#ffffff", label: "#ffffff", gnd: "#bdbdbd", pwr: "#ff3b30", sig: "#ffe600", sel: "#00e5ff", net: "#ff2bd6" },
        light:    { bg: "#f4f6f8", board: "#dfece3", edge: "#1f2937", part: "#ffffff", partEdge: "#374151", label: "#111827", gnd: "#6b7280", pwr: "#dc2626", sig: "#b45309", sel: "#2563eb", net: "#f59e0b" },
        classic:  { bg: "#000000", board: "#000000", edge: "#bfbfbf", part: "#000000", partEdge: "#9a9a9a", label: "#e6e6e6", gnd: "#6f6f6f", pwr: "#e04848", sig: "#d6b23a", sel: "#ff4040", net: "#3ddc84" }
    };
    let COL = Object.assign({}, PRESETS.std);
    const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
    const dark = (h) => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) < 128; };
    const viewCbs = [], partCbs = [];
    const pinCbs = [], pinsCbs = [];
    let pinMarks = new Map();
    let netIdx = null;
    let photoFit = {};
    const LAYERS = [["ic", "Chips (3+ pins)"], ["passive", "Two-pin parts"], ["conn", "Connectors"], ["pad", "Test pads (1 pin)"], ["other", "Other parts"],
                    ["pins", "Pins"], ["labels", "Names"], ["outline", "Board outline"]];
    const coarse = () => !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

    function el(tag, attrs) {
        const e = document.createElementNS(NS, tag);
        for (const k in attrs) if (attrs[k] !== "" && attrs[k] != null) e.setAttribute(k, attrs[k]);
        return e;
    }
    function esc(s) {
        return (s == null ? "" : String(s)).replace(/[&<>"']/g,
            c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
    function hex(c, fallback) { return c && /^#/.test(c) ? c : (fallback || "#00c853"); }
    const cbs = (list, arg, arg2) => list.forEach(fn => { try { fn(arg, arg2); } catch (e) { } });

    function rotPt(x, y, deg, ox, oy) {
        if (!deg) return { x: x, y: y };
        const a = deg * Math.PI / 180, s = Math.sin(a), co = Math.cos(a), dx = x - ox, dy = y - oy;
        return { x: ox + dx * co - dy * s, y: oy + dx * s + dy * co };
    }
    const toBoard = (p) => rotPt(p.x, p.y, -angle, 500, 500);
    const toView = (p) => rotPt(p.x, p.y, angle, 500, 500);
    function pxPerUnit() {
        try { const m = svg && svg.getScreenCTM(); return m ? Math.hypot(m.c, m.d) : 0;  } catch (e) { return 0; }
    }
    function compCentre(c) { return { x: (mirror ? (1 - c.positionX) : c.positionX) * 1000, y: c.positionY * 1000 }; }
    function rotOf(c) { return (c.rotation || 0) * (mirror ? -1 : 1); }
    function catOf(c) {
        if (c._cat) return c._cat;
        const t = ((c.componentType || "") + " " + (c.package || "")).toLowerCase(), ref = String(c.refDesignator || "").toUpperCase();
        let k;
        if (/connector|header|socket|port|jack|fpc|slot/.test(t) || /^(J|CN|CON|P)[-_]?\d/.test(ref) || /^(YXJ-)?J-/.test(ref)) k = "conn";
        else if (c._pins === 1) k = "pad";
        else if (c._pins === 2 || (!c._pins && /resistor|capacitor|inductor|diode|fuse|ferrite/.test(t))) k = "passive";
        else if (c._pins >= 3 || /\bic\b|chip|bga|qfn|qfp|soc|cpu|gpu|ram|memory|flash|regulator|controller|mosfet|transistor/.test(t)) k = "ic";
        else k = "other";
        return (c._cat = k);
    }
    const layerOff = (c) => hiddenLayers.has(catOf(c));
    function sideOf(c) { return (c.side || 0) === 1 ? 1 : 0; }

    const GND_RX = /^(GND|DGND|AGND|PGND|SGND|CGND|VSS|VSSA|GROUND|EARTH|0V)$|^GND[_\-]|[_\-]GND$/i;
    const PWR_RX = /^(\+|VCC|VDD|VBAT|VBUS|VSYS|VIN|VOUT|VCORE|VREG|VPP|VDDQ|VREF|VMAIN|PWR|PP\d|P\d+V\d*|\d+V\d*(_|$)|\d+P\d+V|V\d+P\d+|V\d+_|.*_\d+V\d*$|.*_\d+P\d+V)/i;
    function kindOfName(name) { name = String(name || ""); return GND_RX.test(name) ? "g" : PWR_RX.test(name) ? "p" : "s"; }
    function computeNetInfo() {
        netInfo = null;
        if (!layout || !Array.isArray(layout.nets) || !layout.pads) return;
        const info = layout.nets.map((name, n) => ({ n: n, name: String(name || ("Net " + n)), kind: kindOfName(name), f: 0, b: 0 }));
        allComps.forEach(c => {
            const pads = padsOf(c); if (!pads) return;
            const s = sideOf(c);
            pads.forEach(pd => { const i = pd[2]; if (i >= 0 && i < info.length) { if (s) info[i].b++; else info[i].f++; } });
        });
        netInfo = info.filter(x => x.f + x.b > 0).sort((a, b) => (b.f + b.b) - (a.f + a.b) || a.name.localeCompare(b.name));
        netInfo.byIndex = {}; netInfo.forEach(x => netInfo.byIndex[x.n] = x);
    }
    function netKind(n) { return netInfo && netInfo.byIndex[n] ? netInfo.byIndex[n].kind : "s"; }

    function load(data, refs) {
        svg = refs.svg; imgEl = refs.image; panelEl = refs.panel;
        canvasEl = svg.parentNode;
        fixedView = !!refs.fixed;
        const board = data.board || {};
        boardName = board.boardName || "Board";
        knowledge = data.knowledge || null;
        layout = (data.layout && typeof data.layout === "object") ? data.layout : null;
        opts = { viewer: !!refs.viewer && !fixedView, boardId: refs.boardId || board.boardId || 0, boardMm: refs.boardMm || null };
        pcb = opts.viewer && !!layout;
        if (opts.viewer) applyColours();
        selNet = null;
        allComps = (data.components || []).filter(c => c.positionX != null && c.positionY != null);
        allById = {}; allComps.forEach(c => { allById[c.componentId] = c; const pd = padsOf(c); c._pins = pd ? pd.length : 0; });
        netIdx = null; series = null; pathNets = null; cmp = []; cmpArm = false; cuShow = null; cmpShared = null; selPartNets = new Set();
        sizeTestPads();
        computeNetInfo();
        curSide = null; mirror = false;
        applySideFilter();
        selectedId = null;
        angle = 0;
        vb = { x: 0, y: 0, w: 1000, h: 1000 };

        photoFit = layout && layout.photo && typeof layout.photo === "object" ? Object.assign({}, layout.photo) : {};
        frontImg = board.boardImagePath || null;
        backImg  = board.boardImageBackPath || null;
        if (imgEl) { setSideImage(); imgEl.style.display = "none"; }
        if (opts.viewer) setupExtras();
        rotGroup();
        renderSvg();
        buildPanel();
        applyViewBox();
        return comps.length;
    }

    function applySideFilter() {
        comps = (curSide == null) ? allComps.slice()
              : allComps.filter(c => ((c.side || 0) === curSide));
        byId = {}; comps.forEach(c => byId[c.componentId] = c);
    }
    function setSide(side, mir) {
        curSide = (side == null ? null : side);
        if (mir !== undefined) mirror = !!mir;
        selectedId = null; selNet = null;
        measure.a = measure.b = null;
        applySideFilter();
        setSideImage();
        renderSvg();
        if (searchEl) renderList(searchEl.value); else if (listEl) renderList("");
        if (detailEl) renderDetail(null);
        cbs(onSelectCbs, null);
        if (opts.viewer) { clearNetOtherSide(); clearPinMark(); viewChanged(); }
        return comps.length;
    }
    function flip(side, mir) {
        const prevSide = curSide, prevMirror = mirror;
        const go = () => {
            setSide(side, mir);
            const turned = prevSide != null && curSide != null && ((prevSide !== curSide) !== (prevMirror !== mirror));
            if (turned && opts.viewer) {
                vb.x = 1000 - vb.x - vb.w;
                angle = norm(-angle); applyRotation(); clampVb(); applyViewBox();
                cbs(rotCbs, angle);
            }
            cbs(sideCbs, curSide, mirror);
        };
        const still = !opts.viewer || !svg || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        if (still) { go(); return Promise.resolve(comps.length); }
        return new Promise(res => {
            svg.style.transition = "transform .15s ease-in";
            svg.style.transform = "scaleX(0.02)";
            setTimeout(() => {
                go();
                svg.style.transition = "transform .15s ease-out";
                svg.style.transform = "";
                setTimeout(() => { svg.style.transition = ""; afterView(); res(comps.length); }, 160);
            }, 150);
        });
    }
    function setSideImage() {
        if (!imgEl) return;
        const src = (curSide === 1 ? backImg : frontImg) || frontImg || backImg;
        if (src) imgEl.setAttribute("href", src); else imgEl.removeAttribute("href");
        applyPhotoFit();
    }
    function applyPhotoFit() {
        if (!imgEl) return;
        const m = photoFit[String(curSide === 1 ? 1 : 0)];
        let t = m && m.length === 6 ? "matrix(" + m.map(v => +(+v).toFixed(6)).join(" ") + ")" : "";
        if (mirror && opts.viewer && layout) t = "translate(1000 0) scale(-1 1) " + t;
        if (t) imgEl.setAttribute("transform", t.trim()); else imgEl.removeAttribute("transform");
    }
    function setMirror(on) { mirror = !!on; applyPhotoFit(); renderSvg(); select(selectedId); cbs(sideCbs, curSide, mirror); }
    function hasSide(side) {
        if (allComps.some(c => (c.side || 0) === side)) return true;
        const cu = layout && layout.copper;
        return !!(cu && Array.isArray(cu.layers) && cu.layers.some(L => L && L.s === side));
    }
    function sideCount(side) { return allComps.filter(c => (c.side || 0) === side).length; }
    const photoShown = () => !!(imgEl && imgEl.style.display !== "none" && imgEl.getAttribute("href"));

    function rotGroup() {
        let g = svg.querySelector("#bv-rot");
        if (!g) { g = el("g", { id: "bv-rot" }); svg.appendChild(g); }
        if (imgEl && imgEl.parentNode === svg) g.insertBefore(imgEl, g.firstChild);
        applyRotation();
        return g;
    }
    function applyRotation() {
        const g = svg && svg.querySelector("#bv-rot");
        if (!g) return;
        if (angle) g.setAttribute("transform", "rotate(" + angle + " 500 500)"); else g.removeAttribute("transform");
        g.querySelectorAll(".bv-label").forEach(t => {
            if (angle) t.setAttribute("transform", "rotate(" + (-angle) + " " + t.getAttribute("x") + " " + t.getAttribute("y") + ")");
            else t.removeAttribute("transform");
        });
        if (miniEl) updateMini();
    }

    function outlinePolys(side) {
        return layout && layout.outline ? (layout.outline[String(side === 1 ? 1 : 0)] || layout.outline["0"]) : null;
    }
    function outlinePath(side, mir) {
        const polys = outlinePolys(side);
        if (!Array.isArray(polys) || !polys.length) return "";
        let d = "";
        polys.forEach(poly => {
            if (!Array.isArray(poly) || poly.length < 3) return;
            poly.forEach((pt, i) => { const x = mir ? 1000 - pt[0] : pt[0]; d += (i ? "L" : "M") + (+x).toFixed(1) + " " + (+pt[1]).toFixed(1); });
            d += "Z";
        });
        return d;
    }
    function renderOutline() {
        const old = svg.querySelector("#bv-outline");
        if (old) old.remove();
        const d = outlinePath(curSide, mirror);
        if (!d) return;
        const g = el("g", { id: "bv-outline", class: "lay-outline", "pointer-events": "none" });
        const photo = photoShown();
        g.appendChild(el("path", { d: d, fill: pcb ? COL.board : "#0d3b2a", "fill-opacity": photo ? "0" : (pcb ? "0.92" : "0.55"),
                                   stroke: pcb ? COL.edge : "#34c38f", "stroke-width": pcb ? 1.2 : 1.6, "fill-rule": "evenodd", "vector-effect": "non-scaling-stroke" }));
        const rg = rotGroup();
        rg.insertBefore(g, rg.querySelector("#bv-ghost") || rg.querySelector("#bv-comps") || null);
    }
    function sizeTestPads() {
        [0, 1].forEach(side => {
            const list = allComps.filter(c => c._pins === 1 && sideOf(c) === side)
                .map(c => ({ c: c, x: c.positionX * 1000, y: c.positionY * 1000 })).sort((a, b) => a.x - b.x);
            list.forEach((p, i) => {
                let best = Infinity;
                for (let j = i + 1; j < list.length && list[j].x - p.x < best; j++) best = Math.min(best, Math.hypot(list[j].x - p.x, list[j].y - p.y));
                for (let j = i - 1; j >= 0 && p.x - list[j].x < best; j--) best = Math.min(best, Math.hypot(list[j].x - p.x, list[j].y - p.y));
                const box = Math.min((p.c.width || 0.045) * 1000, (p.c.height || 0.045) * 1000) / 2;
                p.c._padR = Math.max(0.25, Math.min(box * 0.8, isFinite(best) ? best * 0.42 : box * 0.8));
            });
        });
    }
    function padsOf(c) { return layout && layout.pads ? layout.pads[String(c.componentId)] || null : null; }
    function netName(i) { return layout && Array.isArray(layout.nets) && i >= 0 && i < layout.nets.length ? layout.nets[i] : null; }

    function paintShape(rect, c, st) {
        const selCol = pcb ? COL.sel : hex(c.highlightColor, "#ff6600");
        if (st === "sel") { rect.setAttribute("fill", selCol + "cc"); rect.setAttribute("stroke", selCol); return; }
        if (st === "net") { rect.setAttribute("fill", (pcb ? COL.net : "#ffd600") + "66"); rect.setAttribute("stroke", pcb ? COL.net : "#e6b800"); return; }
        if (pcb) {
            const photo = photoShown();
            rect.setAttribute("fill", photo ? "#00000000" : COL.part + (st === "dim" ? "55" : "99"));
            rect.setAttribute("stroke", COL.partEdge + (st === "dim" ? "99" : ""));
            return;
        }
        rect.setAttribute("fill", hex(c.overlayColor) + (st === "dim" ? "22" : "55"));
        rect.setAttribute("stroke", hex(c.overlayColor));
    }
    function padColour(p) {
        const k = p.getAttribute("data-k");
        if (!pcb) return COL.sig;
        return k === "g" ? COL.gnd : k === "p" ? COL.pwr : COL.sig;
    }

    function padRadius(pads, w, h) {
        if (pads._r && pads._w === w && pads._h === h) return pads._r;
        let r;
        if (pads.length < 2) r = Math.min(w, h) * 0.3;
        else {
            const pts = pads.map(p => [p[0] * w, p[1] * h]).sort((a, b) => a[0] - b[0]);
            let best = Infinity;
            for (let i = 0; i < pts.length; i++)
                for (let j = i + 1; j < pts.length && pts[j][0] - pts[i][0] < best; j++) {
                    const d = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
                    if (d > 1e-6 && d < best) best = d;
                }
            r = Math.min(best * 0.38, Math.min(w, h) * 0.45);
        }
        r = Math.max(0.2, Math.min(5, isFinite(r) ? r : 1));
        pads._r = r; pads._w = w; pads._h = h;
        return r;
    }

    function renderSvg() {
        const old = svg.querySelector("#bv-comps");
        if (old) old.remove();
        renderOutline();
        renderCopper();
        renderGhost();
        padList = []; padGrid = new Map(); compGroups = {};
        const g = el("g", { id: "bv-comps" });
        comps.forEach(c => {
            const w = (c.width || 0.045) * 1000, h = (c.height || 0.045) * 1000;
            const { x: cx, y: cy } = compCentre(c);
            const rot = rotOf(c);
            const grp = el("g", {
                class: "bv-comp" + (opts.viewer ? " cat-" + catOf(c) : ""), "data-id": c.componentId,
                transform: rot ? `rotate(${rot} ${cx} ${cy})` : ""
            });
            compGroups[c.componentId] = grp;
            const paint = { class: "bv-shape", "stroke-width": pcb ? 1 : 2, "vector-effect": pcb ? "non-scaling-stroke" : "" };
            let shape;
            if (pcb && c._padR) shape = el("circle", Object.assign({ cx: cx, cy: cy, r: c._padR }, paint));
            else if (c.shape === "circle") shape = el("ellipse", Object.assign({ cx: cx, cy: cy, rx: w / 2, ry: h / 2 }, paint));
            else shape = el("rect", Object.assign({ x: cx - w / 2, y: cy - h / 2, width: w, height: h, rx: pcb ? 0.6 : 2 }, paint));
            paintShape(shape, c, "base");
            grp.appendChild(shape);
            const pads = padsOf(c);
            if (pads && pads.length) {
                const pr = c._padR ? c._padR * 0.78 : padRadius(pads, w, h);
                pads.forEach((pd, i) => {
                    const u = mirror ? -pd[0] : pd[0];
                    const lx = cx + u * w, ly = cy + pd[1] * h, net = pd[2];
                    const k = pcb && net >= 0 ? netKind(net) : "s";
                    const a = { class: "bv-pad" + (net >= 0 && netMarks.has(net) ? " bv-hasread" : ""), stroke: "#000", "stroke-width": pr * 0.15, "data-net": net, "data-k": k };
                    if (opts.viewer && isNc(net)) a["data-nc"] = "1";
                    const dot = (pcb && i === 0 && pads.length > 2)
                        ? el("rect", Object.assign({ x: lx - pr, y: ly - pr, width: pr * 2, height: pr * 2 }, a))
                        : el("circle", Object.assign({ cx: lx, cy: ly, r: pr }, a));
                    dot.setAttribute("fill", padColour(dot));
                    if (!opts.viewer) dot.addEventListener("click", ev => { ev.stopPropagation(); if (net >= 0) selectNet(net); else select(c.componentId); });
                    grp.appendChild(dot);
                    if (opts.viewer) {
                        const wp = rotPt(lx, ly, rot, cx, cy);
                        const entry = { x: wp.x, y: wp.y, lx: lx, ly: ly, r: pr, net: net, c: c, i: i };
                        padList.push(entry);
                        const key = Math.floor(wp.x / CELL) + "," + Math.floor(wp.y / CELL);
                        let cell = padGrid.get(key); if (!cell) padGrid.set(key, cell = []); cell.push(entry);
                    }
                });
            }
            const label = String(c.refDesignator || "");
            const lw = pcb && c._padR ? c._padR * 2 : w, lh = pcb && c._padR ? c._padR * 2 : h;
            const fs = Math.min(lh * 0.55, lw / Math.max(1, label.length * 0.62), 34);
            if (label && fs >= 1.2) {
                const bucket = Math.max(0, Math.min(6, Math.floor(Math.log2(fs)) + 1));
                const t = el("text", {
                    x: cx, y: cy, class: "bv-label" + (opts.viewer ? " bv-l" + bucket : ""), "text-anchor": "middle",
                    "dominant-baseline": "central", "font-size": +fs.toFixed(2), "pointer-events": "none"
                });
                t.textContent = label;
                grp.appendChild(t);
            }
            if (!opts.viewer) grp.addEventListener("click", ev => { ev.stopPropagation(); select(c.componentId); });
            g.appendChild(grp);
        });
        const rg = rotGroup();
        rg.insertBefore(g, rg.querySelector("#bv-netlines") || rg.querySelector("#bv-measure") || null);
        clearNetLines();
        applyRotation();
        if (opts.viewer) { svg.onclick = onBoardClick; renderMeasure(); renderNotes(); applyLayers(); drawPinMarks(); cullAll(true); hlStyle(); HIGHLIGHTS.forEach(([k]) => svg.classList.toggle("bv-" + k, highlights.has(k))); }
        else svg.onclick = () => select(null);
        if (fixedView) { svg.onwheel = svg.onpointerdown = svg.onpointermove = null; svg._csPanZoom = false; }
        else setupPanZoom();
        afterView();
    }

    function renderGhost() {
        const old = svg.querySelector("#bv-ghost");
        if (old) old.remove();
        if (!opts.viewer || !ghost || curSide == null) return;
        const other = allComps.filter(c => (c.side || 0) !== curSide);
        if (!other.length) return;
        const g = el("g", { id: "bv-ghost", "pointer-events": "none" });
        let d = "";
        other.forEach(c => {
            const w = (c.width || 0.045) * 1000, h = (c.height || 0.045) * 1000;
            const cx = (mirror ? c.positionX : 1 - c.positionX) * 1000, cy = c.positionY * 1000;
            const rot = (c.rotation || 0) * (mirror ? 1 : -1);
            const pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(p => rotPt(cx + p[0], cy + p[1], rot, cx, cy));
            d += "M" + pts.map(p => p.x.toFixed(1) + " " + p.y.toFixed(1)).join("L") + "Z";
        });
        g.appendChild(el("path", { d: d, fill: "#7fb3ff14", stroke: "#7fb3ff", "stroke-opacity": 0.45, "stroke-width": 0.8, "vector-effect": "non-scaling-stroke" }));
        const rg = rotGroup();
        rg.insertBefore(g, rg.querySelector("#bv-comps") || null);
    }
    function setGhost(on) { ghost = !!on; renderGhost(); viewChanged(); return ghost; }

    let cuShow = null, cuVias = true, cuZones = true;
    const CU_COL = ["#d98c3f", "#a66bd3", "#3fbf7f", "#e0c341", "#e06b9a", "#46c1c9", "#9fb84a", "#c97a46"];
    function copperData() { const c = layout && layout.copper; return c && Array.isArray(c.layers) && c.layers.length ? c : null; }
    function cuColour(i) { const L = copperData().layers[i]; return L.s === 0 ? "#d98c3f" : L.s === 1 ? "#4a95dc" : CU_COL[(i % (CU_COL.length - 1)) + 1]; }
    function cuVisible() {
        const cu = copperData(); if (!cu) return new Set();
        if (cuShow) return cuShow;
        const side = curSide === 1 ? 1 : 0, s2 = new Set();
        cu.layers.forEach((L, i) => { if (L.s === side) s2.add(i); });
        return s2;
    }
    const cuFlip = () => (curSide === 1) !== mirror;
    function renderCopper() {
        const old = svg.querySelector("#bv-copper"); if (old) old.remove();
        const cu = copperData(); if (!opts.viewer || !cu || curSide == null) return;
        const vis = cuVisible();
        const g = el("g", { id: "bv-copper", class: "lay-copper", "pointer-events": "none", transform: cuFlip() ? "matrix(-1 0 0 1 1000 0)" : "", style: "--bv-net:" + COL.net });
        const n2 = (v) => (+v).toFixed(1);
        const order = [...vis].sort((a, b) => { const sa = cu.layers[a].s, sb = cu.layers[b].s, me = curSide === 1 ? 1 : 0; return (sa === me) - (sb === me) || (sa === 2) - (sb === 2); });
        order.forEach(li => {
            const col = cuColour(li);
            if (cuZones) {
                const byNet = new Map();
                (cu.zones || []).forEach(z => { if (z.l !== li || !Array.isArray(z.p)) return; let d = byNet.get(z.net) || ""; z.p.forEach(poly => { if (Array.isArray(poly) && poly.length > 2) d += "M" + poly.map(q => n2(q[0]) + " " + n2(q[1])).join("L") + "Z"; }); byNet.set(z.net, d); });
                byNet.forEach((d, net) => { if (d) g.appendChild(el("path", { d: d, class: "cu-zone", fill: col, "fill-opacity": 0.22, "fill-rule": "evenodd", "data-net": net })); });
            }
            const groups = new Map();
            (cu.tracks || []).forEach(t => { if (t[0] !== li) return; const key = t[6] + "|" + t[5]; groups.set(key, (groups.get(key) || "") + "M" + n2(t[1]) + " " + n2(t[2]) + "L" + n2(t[3]) + " " + n2(t[4])); });
            groups.forEach((d, key) => { const [net, w] = key.split("|"); g.appendChild(el("path", { d: d, class: "cu-trk", fill: "none", stroke: col, "stroke-width": w, "stroke-linecap": "round", "stroke-linejoin": "round", "stroke-opacity": 0.85, "data-net": net })); });
        });
        if (cuVias && vis.size) {
            const byNet = new Map();
            (cu.vias || []).forEach(v => { const r = +v[2], d = "M" + n2(v[0] - r) + " " + n2(v[1]) + "a" + r + " " + r + " 0 1 0 " + 2 * r + " 0a" + r + " " + r + " 0 1 0 " + (-2 * r) + " 0"; byNet.set(v[3], (byNet.get(v[3]) || "") + d); });
            byNet.forEach((d, net) => g.appendChild(el("path", { d: d, class: "cu-via", fill: "#b9c0c8", stroke: "#20242a", "stroke-width": 0.15, "data-net": net })));
        }
        const rg = rotGroup();
        rg.insertBefore(g, rg.querySelector("#bv-ghost") || rg.querySelector("#bv-comps") || null);
        paintCopper();
    }
    function paintCopper() {
        const g = svg && svg.querySelector("#bv-copper"); if (!g) return;
        const test = selNet != null ? (n) => n === selNet : pathNets ? (n) => pathNets.has(n) : cmpShared ? (n) => cmpShared.has(n) : selectedId != null ? (n) => selPartNets.has(n) : null;
        g.classList.toggle("dim", !!test);
        g.querySelectorAll("[data-net]").forEach(p => p.classList.toggle("on", !!test && +p.getAttribute("data-net") >= 0 && test(+p.getAttribute("data-net"))));
    }
    let cmpShared = null, selPartNets = new Set();
    function trackAt(p, tolPx) {
        const cu = copperData(); if (!cu || curSide == null) return null;
        const vis = cuVisible(), x = cuFlip() ? 1000 - p.x : p.x, y = p.y, pxu = pxPerUnit() || 1;
        let best = null, bd = Infinity;
        for (const t of cu.tracks) {
            if (!vis.has(t[0]) || t[6] < 0) continue;
            const dx = t[3] - t[1], dy = t[4] - t[2], L2 = dx * dx + dy * dy;
            const u = L2 ? Math.max(0, Math.min(1, ((x - t[1]) * dx + (y - t[2]) * dy) / L2)) : 0;
            const d = Math.hypot(x - (t[1] + u * dx), y - (t[2] + u * dy)) - t[5] / 2;
            if (d < bd) { bd = d; best = t; }
        }
        if (cuVias) for (const v of cu.vias) { if (v[3] < 0) continue; const d = Math.hypot(x - v[0], y - v[1]) - v[2]; if (d < bd) { bd = d; best = [-1, 0, 0, 0, 0, 0, v[3]]; } }
        return best && bd <= tolPx / pxu ? best[6] : null;
    }
    function setCopperLayer(k, on) {
        const cu = copperData(); if (!cu) return false;
        if (k === "cu-vias") cuVias = !!on;
        else if (k === "cu-zones") cuZones = !!on;
        else { const i = parseInt(k.slice(3), 10); if (!(i >= 0)) return false; cuShow = new Set(cuVisible()); if (on) cuShow.add(i); else cuShow.delete(i); }
        renderCopper(); viewChanged();
        return on;
    }
    function copperLayers() {
        const cu = copperData(); if (!opts.viewer || !cu) return [];
        const vis = cuVisible();
        return cu.layers.map((L, i) => ({ key: "cu-" + i, label: L.n, on: vis.has(i), copper: true, colour: cuColour(i) }))
            .concat([{ key: "cu-vias", label: "Vias", on: cuVias, copper: true }, { key: "cu-zones", label: "Copper areas (pours)", on: cuZones, copper: true }]);
    }

    function paintPads(fn) {
        svg.querySelectorAll(".bv-pad").forEach(p => {
            const col = fn(p);
            p.setAttribute("fill", col || padColour(p));
            p.setAttribute("fill-opacity", col ? "1" : (selNet != null || selectedId != null || cmp.length || pathNets ? "0.45" : "1"));
        });
    }
    function clearNetLines() { const o = svg && svg.querySelector("#bv-netlines"); if (o) o.remove(); }
    function drawNetLines(n) {
        clearNetLines();
        if (!opts.viewer) return 0;
        const pts = padList.filter(p => p.net === n);
        if (pts.length < 2 || pts.length > 700) return pts.length;
        const N = pts.length, inTree = new Uint8Array(N), best = new Float64Array(N).fill(Infinity), from = new Int32Array(N).fill(-1);
        best[0] = 0; let d = "";
        for (let k = 0; k < N; k++) {
            let u = -1, bu = Infinity;
            for (let i = 0; i < N; i++) if (!inTree[i] && best[i] < bu) { bu = best[i]; u = i; }
            if (u < 0) break;
            inTree[u] = 1;
            if (from[u] >= 0) d += "M" + pts[from[u]].x.toFixed(1) + " " + pts[from[u]].y.toFixed(1) + "L" + pts[u].x.toFixed(1) + " " + pts[u].y.toFixed(1);
            for (let i = 0; i < N; i++) if (!inTree[i]) {
                const dd = (pts[i].x - pts[u].x) ** 2 + (pts[i].y - pts[u].y) ** 2;
                if (dd < best[i]) { best[i] = dd; from[i] = u; }
            }
        }
        const g = el("g", { id: "bv-netlines", "pointer-events": "none" });
        g.appendChild(el("path", { d: d, fill: "none", stroke: COL.net, "stroke-width": 1.4, "stroke-opacity": 0.9, "stroke-linecap": "round", "vector-effect": "non-scaling-stroke" }));
        const rg = rotGroup();
        rg.insertBefore(g, rg.querySelector("#bv-measure") || null);
        return N;
    }
    function selectNet(n) {
        if (cmp.length) { cmp = []; cmpArm = false; if (svg) svg.classList.remove("bv-cmp-arm"); }
        pathNets = null;
        selNet = n; selectedId = null; clearPinMark();
        const on = new Set();
        svg.querySelectorAll(".bv-comp").forEach(grp => {
            const has = grp.querySelector('.bv-pad[data-net="' + n + '"]');
            const c = byId[grp.getAttribute("data-id")], rect = grp.querySelector(".bv-shape");
            grp.classList.remove("sel", "net");
            if (!c || !rect) return;
            if (has) { on.add(c.componentId); grp.classList.add("net"); paintShape(rect, c, "net"); }
            else paintShape(rect, c, "dim");
        });
        paintPads(p => p.getAttribute("data-net") === String(n) ? COL.net : null);
        cmpShared = null; paintCopper();
        const drawn = drawNetLines(n);
        renderNetDetail(n, on, drawn);
        drawNetOtherSide(n);
        announce("Net " + (netName(n) || n) + ", " + on.size + " parts");
        viewChanged();
        if (listEl) listEl.querySelectorAll(".bv-li").forEach(li => li.classList.toggle("active", li.getAttribute("data-net") === String(n)));
        cbs(onSelectCbs, null);
    }
    function renderNetDetail(n, onIds, drawn) {
        if (!detailEl) return;
        const parts = comps.filter(c => onIds.has(c.componentId));
        const pins = svg.querySelectorAll('.bv-pad[data-net="' + n + '"]').length;
        const info = netInfo && netInfo.byIndex[n];
        const otherPins = info && curSide != null ? (curSide === 1 ? info.f : info.b) : 0;
        const kind = info ? info.kind : "s";
        const kindTxt = kind === "g" ? "Ground" : kind === "p" ? "Power" : "Signal";
        let h = '<div class="bv-detail-head"><span class="bv-ref"><i class="fas fa-route"></i> ' + esc(netName(n) || ("Net " + n)) + '</span>' +
                (opts.viewer ? '<span class="bv-kind k-' + kind + '">' + kindTxt + '</span>' : '') + '</div>' +
                '<p class="text-muted" style="font-size:.85rem;">' + pins + ' pin' + (pins === 1 ? '' : 's') + ' on ' + parts.length + ' part' + (parts.length === 1 ? '' : 's') +
                (curSide != null ? ' on this side' : '') + '.' +
                (opts.viewer && drawn > 700 ? ' Too many pins to draw lines between them all.' : '') +
                (otherPins ? ' <a href="#" class="bv-flipnet">' + otherPins + ' more on the ' + (curSide === 1 ? 'front' : 'back') + ' <i class="fas fa-repeat"></i></a>' : '') + '</p>';
        if (opts.viewer) {
            const links = seriesFrom(n).length;
            if (links) h += '<div class="bv-path-go"><button type="button" class="btn btn-sm btn-outline-primary" data-path="' + n + '"><i class="fas fa-route"></i> Follow the path</button>' +
                            '<span class="text-muted"> through ' + links + ' series part' + (links === 1 ? '' : 's') + ' (resistors, coils, beads, fuses, diodes)</span></div><div id="bv-path"></div>';
        }
        h += '<div id="bv-net-extra" data-net="' + n + '"></div>';
        h += '<div class="bv-list" style="max-height:260px;overflow:auto;">' + parts.map(c =>
            '<div class="bv-li" data-id="' + c.componentId + '"><span class="bv-li-ref">' + esc(c.refDesignator || "?") + '</span><span class="bv-li-type">' + esc(c.componentType || "") + '</span></div>').join("") + '</div>';
        detailEl.innerHTML = h;
        detailEl.querySelectorAll(".bv-li").forEach(li => li.onclick = () => { const id = parseInt(li.getAttribute("data-id"), 10); select(id); if (opts.viewer) focusComp(byId[id]); });
        const pg = detailEl.querySelector("[data-path]");
        if (pg) pg.onclick = () => showPath(n);
        const fl = detailEl.querySelector(".bv-flipnet");
        if (fl) fl.onclick = (e) => { e.preventDefault(); flip(curSide === 1 ? 0 : 1, false).then(() => { selectNet(n); fitNet(n); }); };
        cbs(netCbs, { index: n, name: netName(n) || ("Net " + n), kind: kind, el: detailEl.querySelector("#bv-net-extra") });
    }

    function select(id) {
        if (cmp.length && !cmpBusy) { cmp = []; cmpArm = false; if (svg) svg.classList.remove("bv-cmp-arm"); }
        pathNets = null;
        selectedId = id; selNet = null;
        clearNetLines(); clearNetOtherSide(); clearPinMark();
        const sel = id != null ? byId[id] : null;
        if (sel) announce((sel.refDesignator || "Part") + (sel.componentType ? ", " + sel.componentType : "") + " selected");
        const net = sel && sel.netName && !pcb ? sel.netName : null;
        svg.querySelectorAll(".bv-comp").forEach(grp => {
            const c = byId[grp.getAttribute("data-id")];
            const rect = grp.querySelector(".bv-shape");
            if (!c || !rect) return;
            grp.classList.remove("sel", "net");
            if (id != null && c.componentId === id) { grp.classList.add("sel"); paintShape(rect, c, "sel"); }
            else if (net && c.netName && c.netName === net) { grp.classList.add("net"); paintShape(rect, c, "net"); }
            else paintShape(rect, c, id != null ? "dim" : "base");
        });
        const mine = sel && padsOf(sel) ? true : false;
        cmpShared = null; selPartNets = new Set(sel ? (padsOf(sel) || []).map(pd => pd[2]).filter(x => x >= 0 && netKind(x) !== "g") : []); paintCopper();
        paintPads(p => (mine && p.closest(".bv-comp") && p.closest(".bv-comp").getAttribute("data-id") === String(id)) ? COL.sel : null);
        if (detailEl) renderDetail(sel);
        if (sel) noteRecent(sel.componentId);
        cbs(onSelectCbs, sel);
        if (listEl) listEl.querySelectorAll(".bv-li").forEach(li =>
            li.classList.toggle("active", li.getAttribute("data-id") === String(id)));
        if (opts.viewer) { schedulePinNums(); viewChanged(); }
    }

    function fitBox(x0, y0, x1, y1, minW) {
        const c = toView({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
        const w = Math.min(extent(), Math.max(minW || 120, Math.max(x1 - x0, y1 - y0) * 1.5));
        vb = { x: c.x - w / 2, y: c.y - w / 2, w: w, h: w };
        clampVb(); applyViewBox();
    }
    function focusComp(c) {
        if (!c || !opts.viewer) return;
        const p = compCentre(c), w = (c.width || 0.045) * 1000, h = (c.height || 0.045) * 1000, m = Math.max(w, h) * 0.7 + 25;
        fitBox(p.x - m, p.y - m, p.x + m, p.y + m, 120);
    }
    function fitPads(test) {
        const pts = padList.filter(test);
        if (!pts.length) return;
        fitBox(Math.min(...pts.map(p => p.x)), Math.min(...pts.map(p => p.y)), Math.max(...pts.map(p => p.x)), Math.max(...pts.map(p => p.y)), 160);
    }
    function fitNet(n) {
        const pts = padList.filter(p => p.net === n);
        if (!pts.length) return;
        fitBox(Math.min(...pts.map(p => p.x)), Math.min(...pts.map(p => p.y)), Math.max(...pts.map(p => p.x)), Math.max(...pts.map(p => p.y)), 160);
    }

    let series = null, pathNets = null;
    const NOT_SERIES_REF = /^(ZD|TVS|ESD|LED|DS|RN|RP|RA|FL\d+[A-Z]|D\d+[A-Z]?_?LED)/i;
    const SERIES_TYPE = /resistor|inductor|choke|coil|ferrite|bead|fuse|polyfuse|diode|schottky|rectifier|jumper|link/i, NOT_SERIES_TYPE = /zener|tvs|esd|led|array|network|capacitor/i;
    function seriesKind(c) {
        const t = (c.componentType || ""), ref = String(c.refDesignator || "");
        if (NOT_SERIES_TYPE.test(t) || NOT_SERIES_REF.test(ref)) return null;
        const r = ref.toUpperCase().replace(/^P(?=[RLDF]\d)/, "");
        if (/resistor/i.test(t) || /^R\d/.test(r)) return "resistor";
        if (/ferrite|bead/i.test(t) || /^(FB|BEAD|LB)\d/.test(r)) return "ferrite bead";
        if (/inductor|choke|coil/i.test(t) || /^L\d/.test(r)) return "coil";
        if (/fuse/i.test(t) || /^(F|FU|PF)\d/.test(r)) return "fuse";
        if (/diode|schottky|rectifier/i.test(t) || /^D\d/.test(r)) return "diode";
        if (/jumper|link/i.test(t) || /^(XW|JP|SJ)\d/.test(r)) return "link";
        return SERIES_TYPE.test(t) ? "series part" : null;
    }
    function buildSeries() {
        series = new Map();
        allComps.forEach(c => {
            const pads = padsOf(c); if (!pads || pads.length !== 2) return;
            const a = pads[0][2], b = pads[1][2];
            if (a < 0 || b < 0 || a === b || netKind(a) === "g" || netKind(b) === "g") return;
            const k = seriesKind(c); if (!k) return;
            const add = (x, y) => { let l = series.get(x); if (!l) series.set(x, l = []); l.push({ c: c, to: y, kind: k }); };
            add(a, b); add(b, a);
        });
    }
    function seriesFrom(n) { if (!series) buildSeries(); return series.get(n) || []; }
    function netPinCount(n) { const x = netInfo && netInfo.byIndex[n]; return x ? x.f + x.b : 0; }
    function tracePath(n, maxDepth, maxNets) {
        maxDepth = maxDepth || 4; maxNets = maxNets || 60;
        const out = [{ net: n, via: null, kind: null, from: null, depth: 0 }], seen = new Set([n]);
        let frontier = [n];
        for (let d = 1; d <= maxDepth && frontier.length && out.length < maxNets; d++) {
            const next = [];
            for (const f of frontier) {
                if (f !== n && (netPinCount(f) > 40 || netKind(f) === "g")) continue;
                for (const e of seriesFrom(f)) {
                    if (seen.has(e.to)) continue;
                    seen.add(e.to); out.push({ net: e.to, via: e.c, kind: e.kind, from: f, depth: d }); next.push(e.to);
                    if (out.length >= maxNets) break;
                }
                if (out.length >= maxNets) break;
            }
            frontier = next;
        }
        out.capped = out.length >= maxNets;
        return out;
    }
    const PATH_COL = "#00d1ff";
    function showPath(n) {
        const path = tracePath(n);
        pathNets = new Map(path.map(x => [x.net, x.depth]));
        const vias = new Set(path.filter(x => x.via).map(x => x.via.componentId));
        svg.querySelectorAll(".bv-comp").forEach(grp => {
            const c = byId[grp.getAttribute("data-id")], rect = grp.querySelector(".bv-shape"); if (!c || !rect) return;
            grp.classList.remove("sel", "net");
            const onPath = [...grp.querySelectorAll(".bv-pad")].some(p => pathNets.has(+p.getAttribute("data-net")));
            if (vias.has(c.componentId)) { grp.classList.add("sel"); paintShape(rect, c, "sel"); }
            else if (onPath) { grp.classList.add("net"); paintShape(rect, c, "net"); }
            else paintShape(rect, c, "dim");
        });
        paintPads(p => { const k = +p.getAttribute("data-net"); return !pathNets.has(k) ? null : pathNets.get(k) === 0 ? COL.net : PATH_COL; });
        paintCopper();
        const box = detailEl && detailEl.querySelector("#bv-path");
        if (box) {
            const label = (x) => esc(netName(x) || ("Net " + x));
            let h = '<div class="bv-path"><div class="bv-path-h"><span><i class="fas fa-route"></i> ' + (path.length - 1) + ' net' + (path.length === 2 ? '' : 's') + ' beyond ' + label(n) + '</span>' +
                    '<span class="bv-path-key"><i style="background:' + COL.net + '"></i> this net <i style="background:' + PATH_COL + '"></i> further on</span></div><ul>';
            path.slice(1).forEach(x => {
                const pins = netPinCount(x.net), big = pins > 40 || netKind(x.net) === "g";
                h += '<li style="padding-left:' + ((x.depth - 1) * 14) + 'px"><button type="button" class="bv-path-part" data-id="' + x.via.componentId + '" title="' + esc(x.kind) + (x.via.value ? ' ' + esc(x.via.value) : '') + '">' + esc(x.via.refDesignator || "?") +
                     (x.via.value ? ' <small>' + esc(x.via.value) + '</small>' : '') + '</button> <i class="fas fa-arrow-right-long"></i> ' +
                     '<a href="#" class="bv-path-net" data-net="' + x.net + '"><span class="bv-dot k-' + netKind(x.net) + '"></span>' + label(x.net) + '</a> <small class="text-muted">' + pins + ' pin' + (pins === 1 ? '' : 's') + (big ? ' · not followed further' : '') + '</small></li>';
            });
            h += '</ul>' + (path.capped ? '<p class="text-muted" style="font-size:.78rem;margin:.3rem 0 0;">Stopped at ' + path.length + ' nets.</p>' : '') +
                 '<p class="text-muted" style="font-size:.75rem;margin:.35rem 0 0;">Follows two-pin resistors, coils, ferrite beads, fuses, diodes and links — not capacitors, ground or big rails. A part named oddly in the file may be missed.</p></div>';
            box.innerHTML = h;
            box.querySelectorAll(".bv-path-net").forEach(a => a.onclick = (e) => { e.preventDefault(); pickNet(+a.getAttribute("data-net")); });
            box.querySelectorAll(".bv-path-part").forEach(b => b.onclick = () => pickPart(+b.getAttribute("data-id")));
            const go = detailEl.querySelector(".bv-path-go"); if (go) go.hidden = true;
        }
        fitPads(p => pathNets.has(p.net));
        announce("Path from " + (netName(n) || n) + ": " + (path.length - 1) + " more nets");
        return path;
    }

    let cmp = [], cmpArm = false, cmpBusy = false;
    function netsOf(c) { const s2 = new Set(); (padsOf(c) || []).forEach(pd => { if (pd[2] >= 0) s2.add(pd[2]); }); return s2; }
    function addCompare(id) {
        if (!allById[id]) return;
        if (!cmp.length && selectedId != null && selectedId !== id) cmp = [selectedId];
        const i = cmp.indexOf(id);
        if (i >= 0) cmp.splice(i, 1); else cmp.push(id);
        renderCompare();
    }
    function renderCompare() {
        if (!svg) return;
        svg.classList.toggle("bv-cmp-arm", cmpArm);
        const parts = cmp.map(id => allById[id]).filter(Boolean);
        selectedId = null; selNet = null; pathNets = null; clearNetLines(); clearNetOtherSide(); clearPinMark();
        const sets = parts.map(netsOf), count = new Map();
        sets.forEach(st => st.forEach(n => count.set(n, (count.get(n) || 0) + 1)));
        const shared = [...count.entries()].filter(([, k]) => k >= 2).map(([n, k]) => ({ n: n, k: k, g: netKind(n) === "g" }))
            .sort((a, b) => (b.k - a.k) || (a.g - b.g) || String(netName(a.n)).localeCompare(String(netName(b.n))));
        const sharedSet = new Set(shared.map(x => x.n)), ids = new Set(cmp);
        svg.querySelectorAll(".bv-comp").forEach(grp => {
            const c = byId[grp.getAttribute("data-id")], rect = grp.querySelector(".bv-shape"); if (!c || !rect) return;
            grp.classList.remove("sel", "net");
            if (ids.has(c.componentId)) { grp.classList.add("sel"); paintShape(rect, c, "sel"); } else paintShape(rect, c, parts.length ? "dim" : "base");
        });
        paintPads(p => { const g = p.closest(".bv-comp"); return g && ids.has(+g.getAttribute("data-id")) && sharedSet.has(+p.getAttribute("data-net")) ? COL.net : null; });
        cmpShared = parts.length >= 2 ? new Set(shared.filter(x => !x.g).map(x => x.n)) : null; paintCopper();
        if (parts.length >= 2) fitPads(p => ids.has(p.c.componentId));
        if (!detailEl) return;
        const names = parts.map(c => esc(c.refDesignator || "?"));
        let h = '<div class="bv-detail-head"><span class="bv-ref"><i class="fas fa-code-compare"></i> Shared nets</span></div>';
        if (parts.length < 2) h += '<p class="text-muted" style="font-size:.88rem;">' + (parts.length ? names[0] + ' picked. ' : '') + '<b>Tap another part</b> on the board' + (coarse() ? '' : ' (or Shift-click parts)') + ' to see which nets they share.</p>';
        else {
            const sig = shared.filter(x => !x.g), gnd = shared.filter(x => x.g);
            h += '<p class="text-muted" style="font-size:.85rem;">' + names.join(', ') + ': ' + (sig.length ? sig.length + ' shared net' + (sig.length === 1 ? '' : 's') : 'no shared nets') + (gnd.length ? ' (plus ground)' : '') + '.</p>';
            const row = (x) => '<div class="bv-li bv-net-li" data-net="' + x.n + '"><span class="bv-li-ref"><span class="bv-dot k-' + netKind(x.n) + '"></span>' + esc(netName(x.n) || "Net " + x.n) + '</span><span class="bv-li-type">' +
                (parts.length > 2 ? 'on ' + parts.filter((c, i) => sets[i].has(x.n)).map(c => esc(c.refDesignator)).join(', ') : '') + '</span></div>';
            h += '<div class="bv-list" style="max-height:280px;overflow:auto;">' + sig.map(row).join("") + (gnd.length ? '<div class="bv-li-group">Ground</div>' + gnd.map(row).join("") : '') + '</div>';
        }
        h += '<div class="bv-cmp-parts">' + parts.map(c => '<button type="button" data-rm="' + c.componentId + '" title="Take it out of the comparison">' + esc(c.refDesignator || "?") + ' <i class="fas fa-xmark"></i></button>').join("") +
             '<button type="button" class="btn btn-sm btn-secondary" data-cmp-done>Done</button></div>';
        detailEl.innerHTML = h;
        detailEl.querySelectorAll(".bv-li[data-net]").forEach(li => li.onclick = () => { cmp = []; cmpArm = false; svg.classList.remove("bv-cmp-arm"); pickNet(+li.getAttribute("data-net")); });
        detailEl.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { cmp = cmp.filter(x => x !== +b.getAttribute("data-rm")); renderCompare(); });
        const done = detailEl.querySelector("[data-cmp-done]"); if (done) done.onclick = () => { cmp = []; cmpArm = false; select(null); };
        announce(parts.length >= 2 ? shared.length + " shared nets" : "Compare: tap another part");
        cbs(onSelectCbs, null);
    }

    const NC_RX = /^(NC|N\/C|N\.C\.?|NC[_\-]?\d+|NO[_\-]?CONNECT|UNCONNECTED.*|NET[_\-]?NC|DNC|DNP)$/i;
    function isNc(n) { if (n < 0) return true; const nm = netName(n); return !!nm && NC_RX.test(nm); }
    const highlights = new Set();
    const HIGHLIGHTS = [["hl-gnd", "Highlight ground pins"], ["hl-nc", "Highlight not-connected pins"]];
    function setHighlight(k, on) { if (on) highlights.add(k); else highlights.delete(k); if (svg) svg.classList.toggle("bv-" + k, on); return on; }
    function hlStyle() {
        if (document.getElementById("bv-hl-style")) return;
        const st = document.createElement("style"); st.id = "bv-hl-style";
        st.textContent = "svg.bv-hl-gnd .bv-pad[data-k=\"g\"]{fill:#2ecc71!important;fill-opacity:1!important;stroke:#eafff2}" +
            "svg.bv-hl-nc .bv-pad[data-nc]{fill:#ff2bd6!important;fill-opacity:1!important;stroke:#fff}" +
            "svg.bv-cmp-arm{cursor:copy}" +
            "#bv-copper.dim [data-net]{opacity:.22}#bv-copper.dim [data-net].on{opacity:1}#bv-copper .cu-trk.on{stroke:var(--bv-net);stroke-opacity:1}" +
            "#bv-copper .cu-zone.on{fill:var(--bv-net);fill-opacity:.4}#bv-copper .cu-via.on{fill:var(--bv-net)}" +
            ".bv-path{margin:.5rem 0;padding:.55rem .6rem;border:1px solid var(--border);border-radius:10px;background:var(--surface-2,rgba(127,127,127,.06))}" +
            ".bv-path-h{display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;font-weight:700;font-size:.85rem;margin-bottom:.35rem}" +
            ".bv-path-key{font-weight:400;font-size:.72rem;color:var(--text3)}.bv-path-key i{display:inline-block;width:.7em;height:.7em;border-radius:50%;margin:0 .2rem 0 .5rem;vertical-align:-.05em}" +
            ".bv-path ul{list-style:none;margin:0;padding:0;max-height:300px;overflow:auto}.bv-path li{padding:.18rem 0;font-size:.84rem}" +
            ".bv-path-part{border:1px solid var(--border);background:transparent;border-radius:6px;padding:.05rem .4rem;font-weight:600;color:inherit}.bv-path-part small{font-weight:400;color:var(--text3)}" +
            ".bv-path-go,.bv-cmp-go{margin:.5rem 0;font-size:.8rem}.bv-cmp-parts{display:flex;flex-wrap:wrap;gap:.3rem;margin-top:.5rem}" +
            ".bv-cmp-parts button[data-rm]{border:1px solid var(--border);background:transparent;border-radius:14px;padding:.1rem .55rem;font-size:.8rem;color:inherit}";
        document.head.appendChild(st);
    }

    function buildPanel() {
        if (!opts.viewer) {
            panelEl.innerHTML =
                '<input id="bv-search" class="form-control form-control-sm" placeholder="Search RefDes, part, type..." />' +
                '<div id="bv-list" class="bv-list"></div>' +
                '<div id="bv-detail" class="bv-detail"><p class="text-muted">Click a component on the board or in the list to see its data.</p></div>';
        } else {
            const hasNets = !!(netInfo && netInfo.length);
            panelEl.innerHTML =
                '<input id="bv-search" class="form-control form-control-sm" type="search" autocomplete="off" placeholder="Search parts, nets, pins (U12.3)… ( / )" aria-label="Search parts, nets and pins" />' +
                (hasNets ? '<div class="bv-tabs" role="tablist">' +
                    '<button type="button" role="tab" data-tab="parts">Parts <small id="bv-tab-parts"></small></button>' +
                    '<button type="button" role="tab" data-tab="nets">Nets <small>' + netInfo.length + '</small></button></div>' +
                    '<div class="bv-chips" id="bv-netfilter" hidden>' +
                    ['all:All', 'p:Power', 'g:Ground', 's:Signal'].map(x => { const [k, t] = x.split(":"); return '<button type="button" data-f="' + k + '"' + (k === netFilter ? ' class="on"' : '') + '>' + t + '</button>'; }).join("") +
                    '</div>' : '') +
                '<div id="bv-list" class="bv-list"></div>' +
                '<div id="bv-recent" class="bv-recent" hidden></div>' +
                '<div id="bv-detail" class="bv-detail"><p class="text-muted">Tap a part or a pin on the board, search above, or open Parts / Nets to browse.</p></div>';
            panelEl.querySelectorAll(".bv-tabs button").forEach(b => b.onclick = () => {
                const t = b.getAttribute("data-tab");
                if (t === tab && listOpen) { listManual = false; showList(false); return; }
                setTab(t); listManual = true; showList(true);
            });
            panelEl.querySelectorAll("#bv-netfilter button").forEach(b => b.onclick = () => {
                netFilter = b.getAttribute("data-f");
                panelEl.querySelectorAll("#bv-netfilter button").forEach(x => x.classList.toggle("on", x === b));
                renderList(searchEl.value);
            });
        }
        searchEl = panelEl.querySelector("#bv-search");
        listEl = panelEl.querySelector("#bv-list");
        detailEl = panelEl.querySelector("#bv-detail");
        searchEl.oninput = () => { renderList(searchEl.value); if (opts.viewer) showList(searchEl.value.trim().length > 0 || listManual); };
        if (opts.viewer) {
            searchEl.onkeydown = (e) => {
                if (e.key === "Enter") { e.preventDefault(); const first = listEl.querySelector(".bv-li"); if (first) first.click(); }
                if (e.key === "Escape") { searchEl.value = ""; renderList(""); listManual = false; showList(false); searchEl.blur(); }
            };
            searchEl.addEventListener("focus", () => { if (searchEl.value.trim()) showList(true); });
            setTab(tab); if (panelEl.querySelector(".bv-tabs")) showList(false);
        } else renderList("");
    }
    let listOpen = true, listManual = false;
    function showList(on) {
        if (!opts.viewer || !listEl || !panelEl) return;
        listOpen = !!on; listEl.hidden = !listOpen;
        const nf = panelEl.querySelector("#bv-netfilter"); if (nf) nf.hidden = !listOpen || tab !== "nets";
        panelEl.querySelectorAll(".bv-tabs button").forEach(b => { b.classList.toggle("open", listOpen && b.getAttribute("data-tab") === tab); b.setAttribute("aria-expanded", listOpen && b.getAttribute("data-tab") === tab ? "true" : "false"); });
        panelEl.classList.toggle("bv-list-open", listOpen);
    }
    function foldList() { if (!opts.viewer || !listOpen || !panelEl || !panelEl.querySelector(".bv-tabs")) return; listManual = false; showList(false); }
    let recent = [];
    function noteRecent(id) {
        if (!opts.viewer || id == null || !panelEl) return;
        recent = [id].concat(recent.filter(x => x !== id)).slice(0, 6);
        const el = panelEl.querySelector("#bv-recent"); if (!el) return;
        const list = recent.slice(1).map(x => allById[x]).filter(Boolean);
        el.hidden = !list.length;
        el.innerHTML = '<span class="bv-recent-l">Recent</span>' + list.map(c => '<button type="button" data-id="' + c.componentId + '">' + esc(c.refDesignator || "?") + '</button>').join("");
        el.querySelectorAll("button").forEach(b => b.onclick = () => pickPart(parseInt(b.getAttribute("data-id"), 10)));
    }
    function setTab(t) {
        tab = (t === "nets" && netInfo && netInfo.length) ? "nets" : "parts";
        if (!panelEl) return;
        panelEl.querySelectorAll(".bv-tabs button").forEach(b => { const on = b.getAttribute("data-tab") === tab; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); });
        const nf = panelEl.querySelector("#bv-netfilter"); if (nf) nf.hidden = tab !== "nets" || (opts.viewer && !listOpen);
        if (searchEl) renderList(searchEl.value);
    }

    function renderList(q) {
        if (opts.viewer && tab === "nets") {
            const tp = panelEl.querySelector("#bv-tab-parts"); if (tp) tp.textContent = comps.length;
            return renderNets(q);
        }
        q = (q || "").trim().toLowerCase();
        const match = c => !q ||
            (c.refDesignator && c.refDesignator.toLowerCase().includes(q)) ||
            (c.partNumber && c.partNumber.toLowerCase().includes(q)) ||
            (c.componentType && c.componentType.toLowerCase().includes(q)) ||
            (c.value && c.value.toLowerCase().includes(q));
        const pool = (opts.viewer && q) ? allComps : comps;
        const rows = pool.filter(match);
        if (opts.viewer) {
            rows.sort((a, b) => {
                const ea = String(a.refDesignator || "").toLowerCase() === q ? 0 : 1, eb = String(b.refDesignator || "").toLowerCase() === q ? 0 : 1;
                const sa = curSide != null && (a.side || 0) !== curSide ? 1 : 0, sb = curSide != null && (b.side || 0) !== curSide ? 1 : 0;
                return ea - eb || sa - sb;
            });
            const tp = panelEl.querySelector("#bv-tab-parts"); if (tp) tp.textContent = q ? rows.length : comps.length;
        }
        const LIMIT = opts.viewer ? 400 : 100000;
        let h = "";
        const pm = opts.viewer && layout ? (q.match(/^([a-z0-9_*\-]+?)\s*(?:[.:#]|\s+pin\s*)(\d{1,4})$/i) || q.match(/^([a-z0-9_*]+)\s+(\d{1,4})$/i)) : null;
        if (pm) {
            const pins = allComps.filter(c => String(c.refDesignator || "").toLowerCase() === pm[1].toLowerCase())
                .map(c => ({ c: c, pads: padsOf(c) })).filter(x => x.pads && x.pads.length >= +pm[2]).slice(0, 8);
            if (pins.length) h += '<div class="bv-li-group">Pins</div>' + pins.map(x => {
                const pd = x.pads[+pm[2] - 1], nm = pd[2] >= 0 ? (netName(pd[2]) || "Net " + pd[2]) : "no net";
                const other = curSide != null && (x.c.side || 0) !== curSide;
                return '<div class="bv-li" data-pin="' + x.c.componentId + ':' + (+pm[2]) + '"><span class="bv-li-ref">' + esc(x.c.refDesignator) + ' pin ' + (+pm[2]) +
                    (other ? ' <span class="bv-side-tag">' + ((x.c.side || 0) === 1 ? 'back' : 'front') + '</span>' : '') + '</span>' +
                    '<span class="bv-li-type">' + (pd[2] >= 0 ? '<span class="bv-dot k-' + netKind(pd[2]) + '"></span>' : '') + esc(nm) + '</span></div>';
            }).join("");
        }
        if (opts.viewer && q && netInfo) {
            const rank = x => { const l = x.name.toLowerCase(); return l === q ? 0 : l.startsWith(q) ? 1 : 2; };
            const nets = netInfo.filter(x => x.name.toLowerCase().includes(q)).sort((a, b) => rank(a) - rank(b)).slice(0, 6);
            if (nets.length) h += '<div class="bv-li-group">Nets</div>' + nets.map(netRow).join("") + (rows.length ? '<div class="bv-li-group">Parts</div>' : '');
        }
        h += rows.slice(0, LIMIT).map(c => {
            const other = opts.viewer && curSide != null && (c.side || 0) !== curSide;
            return '<div class="bv-li" data-id="' + c.componentId + '">' +
                '<span class="bv-li-ref">' + esc(c.refDesignator || "?") + (other ? ' <span class="bv-side-tag">' + ((c.side || 0) === 1 ? 'back' : 'front') + '</span>' : '') + '</span>' +
                '<span class="bv-li-type">' + esc(c.componentType || "") +
                (c.partNumber ? " · " + esc(c.partNumber) : "") + '</span></div>';
        }).join("");
        if (rows.length > LIMIT) h += '<div class="text-muted" style="padding:0.5rem;font-size:.8rem;">+' + (rows.length - LIMIT) + ' more — type to narrow it down.</div>';
        listEl.innerHTML = h || '<div class="text-muted" style="padding:0.5rem;">No matches.</div>';
        wireList();
        if (selectedId != null) {
            const a = listEl.querySelector('.bv-li[data-id="' + selectedId + '"]');
            if (a) a.classList.add("active");
        }
    }
    function netRow(x) {
        const other = curSide != null ? (curSide === 1 ? x.f : x.b) : 0, here = curSide == null ? x.f + x.b : (curSide === 1 ? x.b : x.f);
        return '<div class="bv-li bv-net-li" data-net="' + x.n + '"><span class="bv-li-ref"><span class="bv-dot k-' + x.kind + '"></span>' + esc(x.name) + '</span>' +
            '<span class="bv-li-type">' + here + ' pin' + (here === 1 ? '' : 's') + (other ? ' · ' + other + ' on the ' + (curSide === 1 ? 'front' : 'back') : '') + '</span></div>';
    }
    function renderNets(q) {
        q = (q || "").trim().toLowerCase();
        const rows = (netInfo || []).filter(x => (netFilter === "all" || x.kind === netFilter) && (!q || x.name.toLowerCase().includes(q)));
        const LIMIT = 400;
        listEl.innerHTML = rows.slice(0, LIMIT).map(netRow).join("") +
            (rows.length > LIMIT ? '<div class="text-muted" style="padding:0.5rem;font-size:.8rem;">+' + (rows.length - LIMIT) + ' more — type to narrow it down.</div>' : '') ||
            '<div class="text-muted" style="padding:0.5rem;">No nets match.</div>';
        wireList();
        if (selNet != null) { const a = listEl.querySelector('.bv-li[data-net="' + selNet + '"]'); if (a) a.classList.add("active"); }
    }
    function wireList() {
        listEl.querySelectorAll(".bv-li[data-id]").forEach(li => li.onclick = () => { foldList(); pickPart(parseInt(li.getAttribute("data-id"), 10)); });
        listEl.querySelectorAll(".bv-li[data-net]").forEach(li => li.onclick = () => { foldList(); pickNet(parseInt(li.getAttribute("data-net"), 10)); });
        listEl.querySelectorAll(".bv-li[data-pin]").forEach(li => li.onclick = () => { foldList(); const [a, b] = li.getAttribute("data-pin").split(":"); pickPin(+a, +b); });
    }
    function pickPart(id) {
        if (!opts.viewer) return select(id);
        const c = allById[id]; if (!c) return;
        const go = () => { select(id); focusComp(byId[id]); };
        if (curSide != null && (c.side || 0) !== curSide) flip(c.side || 0, false).then(go); else go();
    }
    function pickNet(n) {
        const x = netInfo && netInfo.byIndex[n];
        const here = !x || curSide == null ? 1 : (curSide === 1 ? x.b : x.f);
        const go = () => { selectNet(n); fitNet(n); };
        if (!here && x) flip(curSide === 1 ? 0 : 1, false).then(go); else go();
    }

    function renderDetail(c) {
        if (!detailEl) return;
        if (!c) {
            detailEl.innerHTML = '<p class="text-muted">' + (opts.viewer ? 'Tap a part or a pin on the board, search above, or open Parts / Nets to browse.' : 'Click a component on the board or in the list to see its data.') + '</p>';
            return;
        }
        let h = '<div class="bv-detail-head"><span class="bv-ref">' + esc(c.refDesignator || "?") + '</span>';
        if (c.componentType) h += '<span class="badge badge-secondary">' + esc(c.componentType) + '</span>';
        h += '</div>';
        const row = (l, v) => v ? '<div class="bv-kv"><span>' + l + '</span><b>' + esc(v) + '</b></div>' : '';
        h += row("Part number", c.partNumber);
        h += row("Value", c.value);
        h += row("Package", c.package);
        h += row("Sub-type", c.subType);
        h += row("Net", c.netName);
        h += row("Voltage", c.voltageRating);
        h += row("Current", c.currentRating);
        if (c.shortDescription) h += '<p class="bv-desc" data-more="220">' + esc(c.shortDescription) + '</p>';
        if (c.functionNotes) h += '<p class="bv-desc text-muted" data-more="160">' + esc(c.functionNotes) + '</p>';

        const safeUrl = (u) => /^https?:\/\//i.test(String(u || "").trim());
        const localUrl = (u) => /^\/(?!\/)/.test(String(u || "").trim());
        const okUrl = (u) => safeUrl(u) || localUrl(u);
        if (okUrl(c.pageUrl)) h += '<a class="btn btn-primary btn-sm bv-fullpage" href="' + esc(c.pageUrl) + '">Full component page <i class="fas fa-arrow-right"></i></a>';
        const bvSlug = opts.viewer && okUrl(c.pageUrl) ? (/^\/board\/([^/]+)\//.exec(c.pageUrl) || [])[1] : null;
        if (bvSlug) h += '<a class="btn btn-outline-secondary btn-sm bv-identify" href="/tools/identify?board=' + encodeURIComponent(bvSlug) + '&part=' + encodeURIComponent(c.componentId) + '" target="_blank" rel="noopener" title="Photograph the part to check what is really fitted"><i class="fas fa-magnifying-glass-chart"></i> Identify from a photo</a>';
        if (okUrl(c.photo)) h += '<a href="' + esc(okUrl(c.pageUrl) ? c.pageUrl : c.photo) + '" class="bv-photo"><img src="' + esc(c.photo) + '" alt="' + esc(c.refDesignator || "") + '" loading="lazy" /></a>';

        const pagePins = opts.viewer && pinsCbs.length > 0;
        if (pagePins) h += '<div id="bv-part-pins" data-id="' + c.componentId + '"></div>';
        const bvPads = padsOf(c);
        if (!pagePins && bvPads && bvPads.length && layout && layout.nets) {
            h += '<div class="bv-sec"><div class="bv-sec-h"><i class="fas fa-route"></i> Pins and nets <small>' + bvPads.length + '</small></div><table class="bv-pins"><tbody>' +
                bvPads.slice(0, 40).map((pd, i) => '<tr><td>' + (i + 1) + '</td><td>' + (pd[2] >= 0
                    ? (opts.viewer ? '<span class="bv-dot k-' + netKind(pd[2]) + '"></span>' : '') +
                      '<a href="#" class="bv-netlink" data-net="' + pd[2] + '">' + esc(netName(pd[2]) || ("Net " + pd[2])) + '</a>' : '<span class="text-muted">—</span>') + '</td></tr>').join("") +
                '</tbody></table>' + (bvPads.length > 40 ? '<div class="bv-more">+' + (bvPads.length - 40) + ' more</div>' : '') + '</div>';
        }

        const pins = Array.isArray(c.pins) ? c.pins : [];
        if (pagePins) { if (okUrl(c.pinoutImageUrl)) h += '<a href="' + esc(c.pinoutImageUrl) + '" target="_blank" rel="noopener" class="bv-more"><i class="fas fa-image"></i> Pinout diagram</a>'; }
        else if (pins.length || okUrl(c.pinoutImageUrl)) {
            h += '<div class="bv-sec"><div class="bv-sec-h"><i class="fas fa-microchip"></i> Pinout' + (pins.length ? ' <small>' + pins.length + ' pin' + (pins.length === 1 ? '' : 's') + '</small>' : '') + '</div>';
            if (pins.length) {
                h += '<table class="bv-pins"><tbody>' + pins.slice(0, 16).map(p =>
                    '<tr><td>' + esc(p.pin) + '</td><td><b>' + esc(p.name || "") + '</b></td><td>' + esc(p.function || "") +
                    (p.expected ? ' <span class="bv-exp">' + esc(p.expected) + '</span>' : '') + '</td></tr>').join("") + '</tbody></table>';
                if (pins.length > 16) h += '<div class="bv-more">+' + (pins.length - 16) + ' more on the full page</div>';
            }
            if (okUrl(c.pinoutImageUrl)) h += '<a href="' + esc(c.pinoutImageUrl) + '" target="_blank" rel="noopener" class="bv-more"><i class="fas fa-image"></i> Pinout diagram</a>';
            h += '</div>';
        }

        const rd = Array.isArray(c.readings) ? c.readings : [];
        if (rd.length) {
            h += '<div class="bv-sec"><div class="bv-sec-h"><i class="fas fa-gauge-high"></i> Expected readings</div><ul class="bv-list">' +
                rd.slice(0, 8).map(r => '<li><b>' + esc(r.test) + '</b> ' + esc(r.range || "") +
                    (r.condition ? ' <span class="text-muted">(' + esc(r.condition) + ')</span>' : '') + '</li>').join("") + '</ul>' +
                (rd.length > 8 ? '<div class="bv-more">+' + (rd.length - 8) + ' more on the full page</div>' : '') + '</div>';
        }

        if (knowledge) {
            const id = c.componentId, ref = String(c.refDesignator || "").trim(), pn = String(c.partNumber || "").trim();
            const refRx = ref ? new RegExp("(^|[^A-Za-z0-9])" + ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^A-Za-z0-9]|$)", "i") : null;
            const mentions = (t) => { t = String(t || ""); return (refRx && refRx.test(t)) || (pn.length >= 4 && t.toLowerCase().indexOf(pn.toLowerCase()) >= 0); };
            const has = (arr) => Array.isArray(arr) && arr.indexOf(id) >= 0;
            const codes = [];
            (knowledge.codes || []).forEach(k => {
                const fx = k.fixes || [];
                const linked = has(k.comps) || fx.some(f => has(f.comps));
                const ment = !linked && (mentions(k.text) || fx.some(f => mentions(f.text)));
                if (linked || ment) codes.push({ k: k, linked: linked, fx: fx });
            });
            codes.sort((a, b) => (b.linked - a.linked));
            if (codes.length) {
                h += '<div class="bv-sec"><div class="bv-sec-h"><i class="fas fa-triangle-exclamation"></i> Error codes &amp; fixes</div><ul class="bv-list">' +
                    codes.slice(0, 12).map(x => {
                        const v = x.fx.filter(f => f.verified).length;
                        const meta = x.fx.length ? x.fx.length + ' fix' + (x.fx.length === 1 ? '' : 'es') + (v ? ' · ' + v + ' verified' : '') : 'no fixes yet';
                        return '<li><a href="' + esc(x.k.url) + '"><code>' + esc(x.k.code) + '</code> ' + esc(x.k.title || "") + '</a>' +
                            '<div class="bv-meta">' + meta + (x.linked ? '' : ' · <i>mentions ' + esc(ref || pn) + '</i>') + '</div></li>';
                    }).join("") + '</ul></div>';
            }
            const guides = (knowledge.guides || []).map(g => ({ g: g, linked: has(g.comps) })).filter(x => x.linked || mentions(x.g.text));
            guides.sort((a, b) => (b.linked - a.linked));
            if (guides.length) {
                h += '<div class="bv-sec"><div class="bv-sec-h"><i class="fas fa-book"></i> Guides</div><ul class="bv-list">' +
                    guides.slice(0, 10).map(x => '<li><a href="' + esc(x.g.url) + '">' + esc(x.g.title) + '</a>' +
                        (x.g.summary ? '<div class="bv-meta">' + esc(x.g.summary) + '</div>' : '') + '</li>').join("") + '</ul></div>';
            }
        }

        const links = [];
        if (safeUrl(c.datasheetUrl)) links.push('<a href="' + esc(c.datasheetUrl) + '" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Datasheet</a>');
        if (safeUrl(c.buyUrl)) links.push('<a href="' + esc(c.buyUrl) + '" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Buy</a>');
        if (safeUrl(c.wikiUrl)) links.push('<a href="' + esc(c.wikiUrl) + '" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">Wiki</a>');
        if (links.length) h += '<div class="bv-links">' + links.join("") + '</div>';

        if (opts.viewer && pcb && padsOf(c)) h += '<div class="bv-cmp-go"><button type="button" class="btn btn-sm btn-outline-secondary" data-cmp="' + c.componentId + '" title="Pick other parts to see which nets they share with this one (or Shift-click parts on the board)"><i class="fas fa-code-compare"></i> Compare nets with another part</button></div>';
        if (opts.viewer) h += '<div id="bv-part-extra" data-id="' + c.componentId + '"></div>';
        detailEl.innerHTML = h; if (window.csClampText) window.csClampText(detailEl);
        detailEl.querySelectorAll(".bv-netlink").forEach(a => a.onclick = (e) => { e.preventDefault(); selectNet(parseInt(a.getAttribute("data-net"), 10)); });
        const cb = detailEl.querySelector("[data-cmp]");
        if (cb) cb.onclick = () => { cmp = [c.componentId]; cmpArm = true; renderCompare(); };
        if (pagePins) cbs(pinsCbs, { c: c, el: detailEl.querySelector("#bv-part-pins") });
        if (opts.viewer) cbs(partCbs, { c: c, el: detailEl.querySelector("#bv-part-extra") });
    }

    async function aiInfo(id) {
        const c = byId[id]; if (!c) return;
        const box = document.getElementById("bv-ai-" + id);
        if (aiCache[id]) { renderAi(id, aiCache[id]); return; }
        if (box) box.innerHTML = '<span class="text-muted"><span class="spinner-border spinner-border-sm"></span> Asking AI…</span>';
        try {
            const resp = await fetch("/api/component-info", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ componentId: id, partNumber: c.partNumber, refDesignator: c.refDesignator, boardName: boardName })
            });
            const data = await resp.json();
            if (data.disabled) { if (box) box.innerHTML = '<span class="text-muted">' + (data.message || 'AI insights are turned off.') + '</span>'; return; }
            aiCache[id] = data.info || {};
            renderAi(id, aiCache[id]);
        } catch (e) {
            if (box) box.innerHTML = '<span class="text-danger">Could not load AI info.</span>';
        }
    }
    function renderAi(id, info) {
        const box = document.getElementById("bv-ai-" + id);
        if (!box || !info) return;
        let h = "";
        if (info.summary) h += '<p>' + esc(info.summary) + '</p>';
        if (info.function) h += '<p class="text-muted">' + esc(info.function) + '</p>';
        const list = (title, arr) => (arr && arr.length)
            ? '<div class="bv-ai-sub"><strong>' + title + '</strong><ul>' + arr.map(x => '<li>' + esc(x) + '</li>').join("") + '</ul></div>' : '';
        h += list("Common failures", info.commonFailures);
        h += list("Test points", info.testPoints);
        if (info.replacementNotes) h += '<p class="text-muted">' + esc(info.replacementNotes) + '</p>';
        box.innerHTML = h || '<span class="text-muted">No extra detail.</span>';
    }

    function nearestPad(p, tol) {
        let best = null, bd = Infinity;
        const gx0 = Math.floor((p.x - tol) / CELL), gx1 = Math.floor((p.x + tol) / CELL);
        const gy0 = Math.floor((p.y - tol) / CELL), gy1 = Math.floor((p.y + tol) / CELL);
        for (let gx = gx0; gx <= gx1; gx++) for (let gy = gy0; gy <= gy1; gy++) {
            const cell = padGrid.get(gx + "," + gy); if (!cell) continue;
            for (const q of cell) {
                if (hiddenLayers.has("pins") || layerOff(q.c)) continue;
                const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = q; }
            }
        }
        return best ? { pad: best, d: bd } : null;
    }
    function compAt(p, minHalf) {
        let best = null, ba = Infinity;
        for (const c of comps) {
            if (opts.viewer && layerOff(c)) continue;
            const w = (c.width || 0.045) * 1000, h = (c.height || 0.045) * 1000, ctr = compCentre(c);
            const q = rotPt(p.x, p.y, -rotOf(c), ctr.x, ctr.y);
            const hw = Math.max(w / 2, minHalf), hh = Math.max(h / 2, minHalf);
            if (Math.abs(q.x - ctr.x) <= hw && Math.abs(q.y - ctr.y) <= hh && w * h < ba) { ba = w * h; best = c; }
        }
        return best;
    }
    function hit(evt) {
        const pxu = pxPerUnit(); if (!pxu) return {};
        const p = toBoard(svgPoint(evt));
        const tolPx = coarse() ? 16 : 7;
        const np = nearestPad(p, tolPx / pxu);
        if (np && np.pad.r * pxu >= 1.6 && np.d <= Math.max(np.pad.r, Math.min(tolPx / pxu, np.pad.r * 3))) return { p: p, pad: np.pad };
        const c = compAt(p, (coarse() ? 10 : 4) / pxu);
        return { p: p, comp: c };
    }
    function onBoardClick(e) {
        if (svg._csDragged) { svg._csDragged = false; return; }
        const h = hit(e);
        if (!pickCb && !measure.on && (h.pad || h.comp)) foldList();
        if (pickCb) {
            const p = h.p; if (!p) return;
            const cb = pickCb; pickCb = null; svg.classList.remove("bv-picking");
            cb({ side: curSide === 1 ? 1 : 0, x: Math.round((mirror ? 1000 - p.x : p.x) * 100) / 100, y: Math.round(p.y * 100) / 100, clientX: e.clientX, clientY: e.clientY,
                 raw: { x: p.x, y: p.y }, pad: h.pad ? { x: h.pad.x, y: h.pad.y, name: (h.pad.c.refDesignator || "") + " pin " + (h.pad.i + 1) } : null });
            return;
        }
        if (measure.on) { measureClick(h); return; }
        const hc = h.pad ? h.pad.c : h.comp;
        if (hc && (cmpArm || e.shiftKey || e.ctrlKey || e.metaKey)) { addCompare(hc.componentId); return; }
        if (h.pad && h.pad.net >= 0) selectNet(h.pad.net);
        else if (h.pad) select(h.pad.c.componentId);
        if (h.pad) emitPin(h.pad);
        else if (h.comp) select(h.comp.componentId);
        else { const tn = h.p ? trackAt(h.p, coarse() ? 14 : 6) : null; if (tn != null) selectNet(tn); else select(null); }
        if (e.pointerType === "touch" || e.pointerType === "pen") { showTip(h, e); clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 1800); }
    }

    function setupExtras() {
        if (!canvasEl) return;
        if (!liveEl) { liveEl = document.createElement("div"); liveEl.className = "bv-sr"; liveEl.setAttribute("aria-live", "polite"); canvasEl.appendChild(liveEl); }
        setupKeys();
        if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "bv-tip"; tipEl.hidden = true; canvasEl.appendChild(tipEl); }
        if (!miniEl) {
            miniEl = document.createElement("div"); miniEl.className = "bv-mini"; miniEl.hidden = true;
            miniEl.innerHTML = '<svg viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid meet"><g class="bv-mini-rot"><path class="bv-mini-board"></path></g><rect class="bv-mini-view"></rect></svg>';
            canvasEl.appendChild(miniEl);
            const ms = miniEl.querySelector("svg");
            const jump = (e) => {
                const m = ms.getScreenCTM(); if (!m) return;
                const pt = ms.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const q = pt.matrixTransform(m.inverse());
                vb.x = q.x - vb.w / 2; vb.y = q.y - vb.h / 2; clampVb(); applyViewBox();
            };
            let down = false;
            ms.addEventListener("pointerdown", e => { down = true; ms.setPointerCapture && ms.setPointerCapture(e.pointerId); jump(e); e.stopPropagation(); });
            ms.addEventListener("pointermove", e => { if (down) jump(e); });
            ms.addEventListener("pointerup", () => { down = false; });
            ms.addEventListener("pointercancel", () => { down = false; });
        }
        if (!measEl) {
            measEl = document.createElement("div"); measEl.className = "bv-measure-box"; measEl.hidden = true;
            canvasEl.appendChild(measEl);
        }
        if (!svg._csTip) {
            svg._csTip = true;
            let pending = null;
            svg.addEventListener("pointermove", e => {
                if (e.pointerType !== "mouse" || e.buttons) { if (e.pointerType === "mouse") hideTip(); return; }
                if (pending) { pending = e; return; }
                pending = e;
                requestAnimationFrame(() => { const ev = pending; pending = null; if (ev) showTip(hit(ev), ev); });
            });
            svg.addEventListener("pointerleave", hideTip);
        }
    }
    function showTip(h, evt) {
        if (!tipEl || !h) return;
        let html = "";
        if (h.pad) {
            const c = h.pad.c, nm = h.pad.net >= 0 ? (netName(h.pad.net) || "Net " + h.pad.net) : null;
            html = '<b>' + esc(c.refDesignator || "?") + '</b> pin ' + (h.pad.i + 1) +
                   (nm ? '<br><span class="bv-dot k-' + netKind(h.pad.net) + '"></span>' + esc(nm) : '<br><span class="text-muted">no net</span>');
            if (nm && tipExtra) { try { const x = tipExtra(nm); if (x) html += '<div class="bv-tip-x">' + x + '</div>'; } catch (er) { } }
        } else if (h.comp) {
            const c = h.comp;
            html = '<b>' + esc(c.refDesignator || "?") + '</b>' + (c.componentType ? ' · ' + esc(c.componentType) : '') +
                   (c.partNumber ? '<br>' + esc(c.partNumber) : '') + (c.value ? (c.partNumber ? ' · ' : '<br>') + esc(c.value) : '');
        }
        if (!html) { hideTip(); return; }
        tipEl.innerHTML = html; tipEl.hidden = false;
        const r = canvasEl.getBoundingClientRect();
        let x = evt.clientX - r.left + 14, y = evt.clientY - r.top + 14;
        const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
        if (x + tw > r.width - 6) x = evt.clientX - r.left - tw - 12;
        if (y + th > r.height - 6) y = evt.clientY - r.top - th - 12;
        tipEl.style.left = Math.max(4, x) + "px"; tipEl.style.top = Math.max(4, y) + "px";
    }
    function hideTip() { if (tipEl) tipEl.hidden = true; }

    function updateMini() {
        if (!miniEl) return;
        const e = extent(), zoomed = vb.w < e * 0.92 && svg && svg.style.display !== "none";
        miniEl.hidden = !zoomed;
        if (!zoomed) return;
        const ms = miniEl.querySelector("svg");
        ms.setAttribute("viewBox", (500 - e / 2) + " " + (500 - e / 2) + " " + e + " " + e);
        const rg = ms.querySelector(".bv-mini-rot");
        if (angle) rg.setAttribute("transform", "rotate(" + angle + " 500 500)"); else rg.removeAttribute("transform");
        const d = outlinePath(curSide, mirror) || "M20 20H980V980H20Z";
        const path = ms.querySelector(".bv-mini-board");
        if (path.getAttribute("d") !== d) path.setAttribute("d", d);
        const r = ms.querySelector(".bv-mini-view");
        r.setAttribute("x", vb.x); r.setAttribute("y", vb.y); r.setAttribute("width", vb.w); r.setAttribute("height", vb.h);
    }

    const scaleKey = () => "cs-bv-scale-" + opts.boardId + "-" + (curSide === 1 ? 1 : 0);
    function mmPerUnit() {
        try { const v = parseFloat(localStorage.getItem(scaleKey())); if (v > 0) return { v: v, src: "set" }; } catch (e) { }
        const polys = outlinePolys(curSide);
        if (opts.boardMm && Array.isArray(polys) && polys.length) {
            const pts = polys.flat();
            const w = Math.max(...pts.map(p => p[0])) - Math.min(...pts.map(p => p[0])), h = Math.max(...pts.map(p => p[1])) - Math.min(...pts.map(p => p[1]));
            if (Math.max(w, h) > 10) return { v: opts.boardMm / Math.max(w, h), src: "board" };
        }
        const est = layout && layout.mm ? +layout.mm[String(curSide === 1 ? 1 : 0)] : 0;
        if (est > 0) return { v: est, src: layout.mmRough ? "rough" : "est" };
        return null;
    }
    function setMeasure(on) {
        measure.on = !!on; measure.a = measure.b = null;
        if (svg) svg.classList.toggle("bv-measuring", measure.on);
        renderMeasure();
        return measure.on;
    }
    function measureClick(h) {
        const p = h.pad ? { x: h.pad.x, y: h.pad.y } : h.p;
        if (!p) return;
        if (!measure.a || measure.b) { measure.a = p; measure.b = null; } else measure.b = p;
        renderMeasure();
    }
    function renderMeasure() {
        const old = svg && svg.querySelector("#bv-measure");
        if (old) old.remove();
        if (!measEl) return;
        measEl.hidden = !measure.on;
        if (!measure.on) return;
        const pxu = pxPerUnit() || 1;
        const s = mmPerUnit();
        let html;
        if (!measure.a) html = '<i class="fas fa-ruler"></i> Tap two points to measure' + (coarse() ? '' : ' (pins snap)');
        else if (!measure.b) html = '<i class="fas fa-ruler"></i> Now tap the second point';
        else {
            const d = Math.hypot(measure.b.x - measure.a.x, measure.b.y - measure.a.y);
            html = '<i class="fas fa-ruler"></i> ' + (s ? '<b>' + (d * s.v).toFixed(d * s.v < 10 ? 2 : 1) + ' mm</b>' + (s.src === "board" ? ' <span class="bv-mut">from the board size</span>' : s.src === "est" ? ' <span class="bv-mut">estimated from the parts</span>' : s.src === "rough" ? ' <span class="bv-mut">a rough estimate</span>' : '')
                                                       : '<b>' + d.toFixed(1) + '</b> <span class="bv-mut">board units</span>') +
                   ' <button type="button" class="bv-mlink" data-act="set">' + (s ? 'Correct it' : 'Set the scale') + '</button>' +
                   (s && s.src === "set" ? ' <button type="button" class="bv-mlink" data-act="clear">Reset</button>' : '') +
                   '<form class="bv-mset" hidden>This distance is <input type="number" step="any" min="0.01" inputmode="decimal" required> mm <button type="submit" class="bv-mlink">Save</button></form>';
        }
        measEl.innerHTML = html;
        const setBtn = measEl.querySelector('[data-act="set"]'), clr = measEl.querySelector('[data-act="clear"]'), form = measEl.querySelector(".bv-mset");
        if (setBtn) setBtn.onclick = () => { form.hidden = false; form.querySelector("input").focus(); };
        if (clr) clr.onclick = () => { try { localStorage.removeItem(scaleKey()); } catch (e) { } renderMeasure(); };
        if (form) form.onsubmit = (e) => {
            e.preventDefault();
            const mm = parseFloat(form.querySelector("input").value), d = Math.hypot(measure.b.x - measure.a.x, measure.b.y - measure.a.y);
            if (mm > 0 && d > 0) { try { localStorage.setItem(scaleKey(), String(mm / d)); } catch (er) { } }
            renderMeasure();
        };
        if (!measure.a) return;
        const g = el("g", { id: "bv-measure", "pointer-events": "none" });
        const dot = (p) => g.appendChild(el("circle", { cx: p.x, cy: p.y, r: 4 / pxu, fill: "#00e5ff", stroke: "#003b44", "stroke-width": 1, "vector-effect": "non-scaling-stroke" }));
        if (measure.b) {
            g.appendChild(el("line", { x1: measure.a.x, y1: measure.a.y, x2: measure.b.x, y2: measure.b.y, stroke: "#00e5ff", "stroke-width": 2, "stroke-dasharray": "6 4", "vector-effect": "non-scaling-stroke" }));
            const d = Math.hypot(measure.b.x - measure.a.x, measure.b.y - measure.a.y);
            const mx = (measure.a.x + measure.b.x) / 2, my = (measure.a.y + measure.b.y) / 2;
            const t = el("text", { x: mx, y: my - 8 / pxu, "font-size": 13 / pxu, "text-anchor": "middle", fill: "#00e5ff", stroke: "#000", "stroke-width": 3, "paint-order": "stroke", "vector-effect": "non-scaling-stroke", "font-weight": 700,
                                   transform: angle ? "rotate(" + (-angle) + " " + mx + " " + my + ")" : "" });
            t.textContent = s ? (s.src === "est" || s.src === "rough" ? "≈ " : "") + (d * s.v).toFixed(d * s.v < 10 ? 2 : 1) + " mm" : d.toFixed(1);
            g.appendChild(t);
            dot(measure.b);
        }
        dot(measure.a);
        rotGroup().appendChild(g);
    }

    function renderNotes() {
        const old = svg && svg.querySelector("#bv-notes");
        if (old) old.remove();
        if (!opts.viewer || !notes.length) return;
        const side = curSide === 1 ? 1 : 0, pxu = pxPerUnit() || 1, k = 1 / pxu;
        const mine = notes.filter(n => (n.side || 0) === side);
        if (!mine.length) return;
        const g = el("g", { id: "bv-notes" });
        mine.forEach(n => {
            const x = mirror ? 1000 - n.x : n.x, y = n.y;
            const pin = el("g", { class: "bv-note" + (n.pending ? " pending" : ""), "data-note": n.id,
                                  transform: "translate(" + x + " " + y + ") rotate(" + (-angle) + ") scale(" + k + ")" });
            pin.appendChild(el("path", { d: "M0 0 C-3 -7 -9 -10 -9 -17 A9 9 0 1 1 9 -17 C9 -10 3 -7 0 0Z", fill: n.pending ? "#f59e0b" : "#3b82f6", stroke: "#fff", "stroke-width": 1.5 }));
            pin.appendChild(el("circle", { cx: 0, cy: -17, r: 3.2, fill: "#fff" }));
            pin.addEventListener("click", ev => { ev.stopPropagation(); if (svg._csDragged) { svg._csDragged = false; return; } if (noteClickCb) noteClickCb(n, ev); });
            g.appendChild(pin);
        });
        rotGroup().appendChild(g);
    }
    function setNotes(list, onClick) { notes = Array.isArray(list) ? list : []; if (onClick) noteClickCb = onClick; if (svg) renderNotes(); }
    function pickPoint(cb) { pickCb = cb; if (svg) svg.classList.toggle("bv-picking", !!cb); if (cb && measure.on) setMeasure(false); }

    function schedulePinNums() { clearTimeout(pinTimer); pinTimer = setTimeout(renderPinNums, 110); }
    function renderPinNums() {
        if (!svg) return;
        svg.querySelectorAll(".bv-pinno").forEach(t => t.remove());
        if (!opts.viewer || !padList.length) return;
        const pxu = pxPerUnit(); if (!pxu) return;
        const cs = [toBoard({ x: vb.x, y: vb.y }), toBoard({ x: vb.x + vb.w, y: vb.y }), toBoard({ x: vb.x, y: vb.y + vb.h }), toBoard({ x: vb.x + vb.w, y: vb.y + vb.h })];
        const x0 = Math.min(...cs.map(p => p.x)), x1 = Math.max(...cs.map(p => p.x)), y0 = Math.min(...cs.map(p => p.y)), y1 = Math.max(...cs.map(p => p.y));
        let n = 0;
        for (const q of padList) {
            if (q.c._pins === 1 || q.r * pxu < 5.5 || q.x < x0 || q.x > x1 || q.y < y0 || q.y > y1) continue;
            const grp = compGroups[q.c.componentId]; if (!grp) continue;
            const label = String(q.i + 1), fs = Math.min(q.r * 1.15, (q.r * 1.8) / Math.max(1, label.length * 0.6));
            const t = el("text", { x: q.lx, y: q.ly, class: "bv-pinno", "font-size": +fs.toFixed(2), "text-anchor": "middle", "dominant-baseline": "central", "pointer-events": "none",
                                   transform: "rotate(" + (-(angle + rotOf(q.c))) + " " + q.lx + " " + q.ly + ")" });
            t.textContent = label;
            grp.appendChild(t);
            if (++n >= 1500) break;
        }
    }

    function afterView() {
        if (!opts.viewer || !svg) return;
        const pxu = pxPerUnit();
        if (pxu) {
            svg.setAttribute("data-lmin", String(Math.max(0, Math.min(7, Math.ceil(Math.log2(7 / pxu))))));
            svg.setAttribute("data-lfade", String(Math.max(1, Math.min(8, Math.floor(Math.log2(90 / pxu)) + 1))));
        }
        updateMini();
        if (measure.on && measure.a) renderMeasure();
        if (notes.length) renderNotes();
        schedulePinNums();
        scheduleCull();
        viewChanged();
    }

    function applyLayers() {
        if (!svg) return;
        LAYERS.forEach(([k]) => svg.classList.toggle("hide-" + k, hiddenLayers.has(k)));
    }
    function setLayer(k, on) {
        if (on) hiddenLayers.delete(k); else hiddenLayers.add(k);
        applyLayers(); hideTip(); viewChanged();
        return !hiddenLayers.has(k);
    }
    function layerCounts() {
        const n = {}; LAYERS.forEach(([k]) => n[k] = 0);
        comps.forEach(c => n[catOf(c)]++);
        n.pins = padList.length; n.labels = comps.length; n.outline = outlinePolys(curSide) ? 1 : 0;
        n["hl-gnd"] = padList.filter(p => p.net >= 0 && netKind(p.net) === "g").length; n["hl-nc"] = padList.filter(p => isNc(p.net)).length;
        const cu = copperData();
        if (cu) {
            cu.layers.forEach((L, i) => n["cu-" + i] = cu.tracks.filter(t => t[0] === i).length + (cu.zones || []).filter(z => z.l === i).length);
            n["cu-vias"] = (cu.vias || []).length; n["cu-zones"] = (cu.zones || []).length;
        }
        return n;
    }

    function scheduleCull() { clearTimeout(cullTimer); cullTimer = setTimeout(() => cullAll(false), 140); }
    function cullAll(force) {
        if (!opts.viewer || !svg) return;
        const all = vb.w >= extent() * 0.7 || comps.length < 600;
        let x0 = -1e9, y0 = -1e9, x1 = 1e9, y1 = 1e9;
        if (!all) {
            const cs = [toBoard({ x: vb.x, y: vb.y }), toBoard({ x: vb.x + vb.w, y: vb.y }), toBoard({ x: vb.x, y: vb.y + vb.h }), toBoard({ x: vb.x + vb.w, y: vb.y + vb.h })];
            const m = vb.w * 0.25;
            x0 = Math.min(...cs.map(p => p.x)) - m; x1 = Math.max(...cs.map(p => p.x)) + m;
            y0 = Math.min(...cs.map(p => p.y)) - m; y1 = Math.max(...cs.map(p => p.y)) + m;
        }
        comps.forEach(c => {
            const grp = compGroups[c.componentId]; if (!grp) return;
            const p = compCentre(c), r = Math.max(c.width || 0.045, c.height || 0.045) * 1000;
            const out = p.x + r < x0 || p.x - r > x1 || p.y + r < y0 || p.y - r > y1;
            if (force || (grp._out || false) !== out) { grp.style.display = out ? "none" : ""; grp._out = out; }
        });
    }

    function clearNetOtherSide() { const o = svg && svg.querySelector("#bv-netother"); if (o) o.remove(); }
    function drawNetOtherSide(n) {
        clearNetOtherSide();
        if (!opts.viewer || curSide == null || !layout) return;
        const g = el("g", { id: "bv-netother", "pointer-events": "none" });
        let cnt = 0;
        allComps.forEach(c => {
            if ((c.side || 0) === curSide) return;
            const pads = padsOf(c); if (!pads) return;
            const w = (c.width || 0.045) * 1000, h = (c.height || 0.045) * 1000;
            const cx = (mirror ? c.positionX : 1 - c.positionX) * 1000, cy = c.positionY * 1000;
            const rot = (c.rotation || 0) * (mirror ? 1 : -1), pr = padRadius(pads, w, h);
            pads.forEach(pd => {
                if (pd[2] !== n) return;
                const u = mirror ? pd[0] : -pd[0];
                const q = rotPt(cx + u * w, cy + pd[1] * h, rot, cx, cy);
                g.appendChild(el("circle", { cx: q.x, cy: q.y, r: Math.max(pr, 1), fill: "none", stroke: COL.net, "stroke-width": 1.2, "stroke-dasharray": "2 2", "stroke-opacity": 0.75, "vector-effect": "non-scaling-stroke" }));
                cnt++;
            });
        });
        if (cnt) rotGroup().insertBefore(g, rotGroup().querySelector("#bv-comps"));
    }

    function clearPinMark() { const o = svg && svg.querySelector("#bv-pinmark"); if (o) o.remove(); }
    function markPin(q) {
        clearPinMark();
        const g = el("g", { id: "bv-pinmark", "pointer-events": "none" });
        g.appendChild(el("circle", { cx: q.x, cy: q.y, r: Math.max(q.r * 2.2, 2), fill: "none", stroke: "#00e5ff", "stroke-width": 2.5, "vector-effect": "non-scaling-stroke", class: "bv-pulse" }));
        rotGroup().appendChild(g);
    }
    function pickPin(id, pinNo) {
        const c = allById[id]; if (!c) return;
        const go = () => {
            const q = padList.find(p => p.c.componentId === id && p.i === pinNo - 1);
            if (!q) { select(id); focusComp(byId[id]); return; }
            if (q.net >= 0) selectNet(q.net); else select(id);
            const m = Math.max(q.r * 12, 20);
            fitBox(q.x - m, q.y - m, q.x + m, q.y + m, 40);
            markPin(q); emitPin(q);
            announce((c.refDesignator || "Part") + " pin " + pinNo + (q.net >= 0 ? ", net " + (netName(q.net) || q.net) : ""));
        };
        if (curSide != null && (c.side || 0) !== curSide) flip(c.side || 0, false).then(go); else go();
    }

    function emitPin(q) { cbs(pinCbs, { c: q.c, pin: q.i + 1, net: q.net, netName: q.net >= 0 ? netName(q.net) : null, side: q.c.side || 0 }); }
    function partPins(id) {
        const c = allById[id]; if (!c) return [];
        return (padsOf(c) || []).map((pd, i) => ({ pin: i + 1, net: pd[2], netName: pd[2] >= 0 ? netName(pd[2]) : null }));
    }
    const MARK = { ok: "#22c55e", warn: "#facc15", bad: "#ef4444", info: "#38bdf8" };
    const RANK = { bad: 3, warn: 2, ok: 1, info: 0 };
    function drawPinMarks() {
        if (!svg) return;
        svg.querySelectorAll(".bv-pinmark").forEach(x => x.remove());
        if (!pinMarks.size) return;
        const worst = {};
        padList.forEach(q => {
            let st = pinMarks.get(q.c.componentId + ":" + (q.i + 1)), via = false;
            if (!st && q.net >= 0) { st = pinMarks.get("net:" + netName(q.net)); via = !!st; }
            if (!st) return;
            const grp = compGroups[q.c.componentId]; if (!grp) return;
            const r = q.r * (via ? 1.6 : 1.9), sq = pcb && q.i === 0 && (padsOf(q.c) || []).length > 2;
            const a = { class: "bv-pinmark pm-" + st + (via ? " pm-via" : ""), fill: "none", stroke: MARK[st] || MARK.info, "stroke-width": via ? 1.6 : 2.5, "vector-effect": "non-scaling-stroke", "pointer-events": "none" };
            if (via) a["stroke-dasharray"] = "3 2";
            grp.appendChild(sq ? el("rect", Object.assign({ x: q.lx - r, y: q.ly - r, width: r * 2, height: r * 2 }, a)) : el("circle", Object.assign({ cx: q.lx, cy: q.ly, r: r }, a)));
            const id = q.c.componentId; if (!via && (worst[id] == null || RANK[st] > RANK[worst[id]])) worst[id] = st;
        });
        Object.keys(worst).forEach(id => {
            const c = byId[id], grp = compGroups[id]; if (!c || !grp) return;
            const w = (c.width || 0.045) * 1000, h = (c.height || 0.045) * 1000, ctr = compCentre(c), rr = Math.max(0.8, Math.min(6, Math.min(w, h) * 0.07));
            grp.appendChild(el("circle", { class: "bv-pinmark pm-dot pm-" + worst[id], cx: ctr.x + w / 2, cy: ctr.y - h / 2, r: rr, fill: MARK[worst[id]], stroke: "#000",
                                          "stroke-width": 1, "vector-effect": "non-scaling-stroke", "pointer-events": "none" }));
        });
    }
    function netPins(name) {
        const i = netIndexByName(name); if (i < 0) return [];
        if (!netIdx) { netIdx = new Map(); allComps.forEach(c => (padsOf(c) || []).forEach((pd, k) => { if (pd[2] >= 0) { let a = netIdx.get(pd[2]); if (!a) netIdx.set(pd[2], a = []); a.push({ c: c, pin: k + 1 }); } })); }
        return (netIdx.get(i) || []).map(x => ({ id: x.c.componentId, ref: x.c.refDesignator || "", type: x.c.componentType || "", side: x.c.side || 0, pin: x.pin, pins: (padsOf(x.c) || []).length }));
    }
    function setPinMarks(m) { pinMarks = m instanceof Map ? m : new Map(Object.entries(m || {})); drawPinMarks(); }

    function viewChanged() { clearTimeout(viewTimer); viewTimer = setTimeout(() => cbs(viewCbs, getView()), 250); }
    function getView() {
        return { side: curSide, mirror: mirror, part: selectedId, net: selNet != null ? netName(selNet) : null,
                 vb: { x: Math.round(vb.x * 10) / 10, y: Math.round(vb.y * 10) / 10, w: Math.round(vb.w * 10) / 10 }, angle: angle,
                 ghost: ghost, layers: [...hiddenLayers], palette: palette };
    }
    function setView(v) {
        if (!v) return;
        if (v.angle != null && isFinite(v.angle)) { angle = norm(+v.angle); applyRotation(); }
        if (v.vb && isFinite(v.vb.x) && isFinite(v.vb.y) && isFinite(v.vb.w) && v.vb.w > 0) { vb = { x: +v.vb.x, y: +v.vb.y, w: +v.vb.w, h: +v.vb.w }; clampVb(); }
        applyViewBox();
        cbs(rotCbs, angle);
    }
    function netIndexByName(name) { if (!layout || !Array.isArray(layout.nets)) return -1; return layout.nets.indexOf(name); }

    function setPalette(p, custom) {
        const base = PRESETS[p] ? PRESETS[p] : PRESETS.std;
        palette = PRESETS[p] || p === "custom" ? p : "std";
        COL = Object.assign({}, base);
        if (palette === "custom" && custom) COLOUR_KEYS.forEach(k => { if (isHex(custom[k])) COL[k] = custom[k].toLowerCase(); });
        applyColours();
        if (svg && svg.querySelector("#bv-comps")) {
            const keepNet = selNet, keepId = selectedId;
            renderSvg();
            if (keepNet != null) selectNet(keepNet); else if (keepId != null) select(keepId);
        }
        viewChanged();
        return palette;
    }
    function applyColours() {
        if (svg) {
            svg.style.background = COL.bg;
            svg.style.setProperty("--bv-label", COL.label);
            svg.style.setProperty("--bv-label-edge", dark(COL.label) ? "rgba(255,255,255,.75)" : "rgba(0,0,0,.65)");
            if (canvasEl) canvasEl.style.background = COL.bg;
        }
        if (panelEl) { panelEl.style.setProperty("--k-g", COL.gnd); panelEl.style.setProperty("--k-p", COL.pwr); panelEl.style.setProperty("--k-s", COL.sig); }
    }
    const colours = () => Object.assign({}, COL);
    function setNetMarks(names) {
        netMarks = new Set();
        if (layout && Array.isArray(layout.nets)) {
            const want = new Set(names || []);
            layout.nets.forEach((nm, i) => { if (want.has(nm)) netMarks.add(i); });
        }
        if (svg) svg.querySelectorAll(".bv-pad").forEach(d => d.classList.toggle("bv-hasread", netMarks.has(+d.getAttribute("data-net"))));
    }

    function announce(t) { if (liveEl) { liveEl.textContent = ""; setTimeout(() => { if (liveEl) liveEl.textContent = t; }, 30); } }

    async function toImage(px, other) {
        const src3 = other || null, node = src3 || svg;
        const r = node.getBoundingClientRect();
        if (!r.width || !r.height) throw new Error("nothing on screen");
        const W = Math.round(px || 2000), H = Math.round(W * (r.height / r.width));
        const clone = node.cloneNode(true);
        clone.setAttribute("xmlns", NS); clone.setAttribute("width", W); clone.setAttribute("height", H);
        clone.removeAttribute("style");
        const st = document.createElementNS(NS, "style");
        if (!src3) {
            clone.querySelectorAll(".bv-comp").forEach(g => { if (g.style.display === "none") g.remove(); });
            st.textContent = ".bv-label{fill:" + COL.label + ";font-weight:700;font-family:Arial,sans-serif;paint-order:stroke;stroke:" + (dark(COL.label) ? "rgba(255,255,255,.75)" : "rgba(0,0,0,.65)") + ";stroke-width:2px}" +
                ".bv-pinno{fill:#111;font-weight:700;font-family:Arial,sans-serif}" +
                (() => { const lm = +(svg.getAttribute("data-lmin") || 0); let r = ""; for (let b = 0; b < lm && b < 7; b++) r += ".bv-l" + b + "{display:none}"; return r; })() +
                LAYERS.map(([k]) => hiddenLayers.has(k) ? (k === "pins" ? ".bv-pad{display:none}" : k === "labels" ? ".bv-label{display:none}" : k === "outline" ? ".lay-outline{display:none}" : ".cat-" + k + "{display:none}") : "").join("");
        } else st.textContent = "text{font-family:Arial,sans-serif}";
        clone.insertBefore(st, clone.firstChild);
        const v = (clone.getAttribute("viewBox") || "0 0 " + r.width + " " + r.height).split(/[\s,]+/).map(Number);
        const bg = document.createElementNS(NS, "rect");
        bg.setAttribute("x", v[0] - v[2]); bg.setAttribute("y", v[1] - v[3]); bg.setAttribute("width", v[2] * 3); bg.setAttribute("height", v[3] * 3); bg.setAttribute("fill", COL.bg);
        clone.insertBefore(bg, st.nextSibling);
        for (const img of [...clone.querySelectorAll("image")]) {
            const href = img.getAttribute("href");
            if (!href || (img.style && img.style.display === "none")) { img.remove(); continue; }
            if (/^data:/.test(href)) continue;
            try {
                const resp = await fetch(href, { credentials: "same-origin" });
                if (!resp.ok) throw new Error("photo");
                const b = await resp.blob();
                img.setAttribute("href", await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); }));
            } catch (e) { img.remove(); }
        }
        const draw = async (svgNode) => {
            const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svgNode)], { type: "image/svg+xml;charset=utf-8" }));
            try {
                const pic = new Image();
                await new Promise((res, rej) => { pic.onload = res; pic.onerror = rej; pic.src = url; });
                const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
                const ctx = cv.getContext("2d"); ctx.fillStyle = COL.bg; ctx.fillRect(0, 0, W, H); ctx.drawImage(pic, 0, 0, W, H);
                const out = await new Promise(res => cv.toBlob(res, "image/png"));
                if (!out) throw new Error("png");
                return out;
            } finally { URL.revokeObjectURL(url); }
        };
        try { return await draw(clone); }
        catch (e) { clone.querySelectorAll("image").forEach(i => i.remove()); return await draw(clone); }
    }

    function setupKeys() {
        if (svg._csKeys) return; svg._csKeys = true;
        svg.setAttribute("tabindex", "0");
        svg.setAttribute("role", "application");
        svg.setAttribute("aria-label", "Board view. Arrow keys move, plus and minus zoom, square brackets step through the parts, Enter opens the part.");
        svg.addEventListener("keydown", e => { if (keyNav(e, true)) e.preventDefault(); });
    }
    function keyNav(e, onBoard) {
        if (!svg || e.ctrlKey || e.metaKey || e.altKey) return false;
        const step = vb.w * (e.shiftKey ? 0.35 : 0.12);
        const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        if (moves[e.key]) { vb.x += moves[e.key][0]; vb.y += moves[e.key][1]; clampVb(); applyViewBox(); return true; }
        if (e.key === "]" || e.key === "[") {
            const list = comps.filter(c => !layerOff(c)).sort((a, b) => (a.positionY - b.positionY) || (a.positionX - b.positionX));
            if (!list.length) return true;
            let i = list.findIndex(c => c.componentId === selectedId);
            i = i < 0 ? 0 : (i + (e.key === "]" ? 1 : -1) + list.length) % list.length;
            select(list[i].componentId); focusComp(list[i]);
            return true;
        }
        if (e.key === "Enter" && onBoard && selectedId != null) { cbs(onSelectCbs, byId[selectedId]); return true; }
        return false;
    }

    function applyViewBox() { svg.setAttribute("viewBox", vb.x + " " + vb.y + " " + vb.w + " " + vb.h); afterView(); }
    function extent() { const a = angle * Math.PI / 180; return 1000 * (Math.abs(Math.cos(a)) + Math.abs(Math.sin(a))); }
    function zoom(factor, cx, cy) {
        cx = cx == null ? vb.x + vb.w / 2 : cx;
        cy = cy == null ? vb.y + vb.h / 2 : cy;
        const nw = Math.min(extent(), Math.max(opts.viewer ? 25 : 120, vb.w * factor));
        const nh = nw;
        vb.x = cx - (cx - vb.x) * (nw / vb.w);
        vb.y = cy - (cy - vb.y) * (nh / vb.h);
        vb.w = nw; vb.h = nh;
        clampVb(); applyViewBox();
    }
    function clampVb() {
        const e = extent(), lo = 500 - e / 2, hi = 500 + e / 2;
        if (vb.w > e) { vb.w = vb.h = e; }
        vb.x = Math.max(lo, Math.min(vb.x, hi - vb.w));
        vb.y = Math.max(lo, Math.min(vb.y, hi - vb.h));
    }

    function norm(a) { a = a % 360; if (a > 180) a -= 360; if (a <= -180) a += 360; return Math.round(a * 10) / 10; }
    function setRotation(deg) {
        const was = vb.w >= extent() * 0.98;
        angle = norm(deg || 0);
        applyRotation();
        if (was) { const e = extent(); vb = { x: 500 - e / 2, y: 500 - e / 2, w: e, h: e }; }
        clampVb(); applyViewBox();
        cbs(rotCbs, angle);
        return angle;
    }
    function rotateBy(deg) {
        if (Math.abs(deg) === 90) return setRotation(deg > 0 ? (Math.floor(angle / 90 + 1e-6) + 1) * 90 : (Math.ceil(angle / 90 - 1e-6) - 1) * 90);
        return setRotation(angle + deg);
    }
    function svgPoint(evt) {
        const m = svg.getScreenCTM && svg.getScreenCTM();
        if (m) { const p = svg.createSVGPoint(); p.x = evt.clientX; p.y = evt.clientY; const q = p.matrixTransform(m.inverse()); return { x: q.x, y: q.y }; }
        const r = svg.getBoundingClientRect();
        return { x: vb.x + ((evt.clientX - r.left) / r.width) * vb.w, y: vb.y + ((evt.clientY - r.top) / r.height) * vb.h };
    }
    function setupPanZoom() {
        if (svg._csPanZoom) return;
        svg._csPanZoom = true;
        svg.onwheel = (e) => {
            e.preventDefault();
            if (e.shiftKey) { rotateBy((e.deltaY || e.deltaX) > 0 ? 15 : -15); return; }
            const p = svgPoint(e); zoom(e.deltaY > 0 ? 1.15 : 0.87, p.x, p.y);
        };
        const pts = new Map();
        let last = null, pinch = null, moved = 0;
        svg.onpointerdown = (e) => {
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pts.size === 1) { last = { x: e.clientX, y: e.clientY }; moved = 0; svg._csDragged = false; }
            if (pts.size === 2) {
                const [a, b] = [...pts.values()];
                pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), t: Math.atan2(b.y - a.y, b.x - a.x), a0: angle, turned: 0 };
            }
        };
        const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (pts.size === 1) { const [a] = [...pts.values()]; last = { x: a.x, y: a.y }; } if (pts.size === 0) last = null; };
        svg.onpointerup = end; svg.onpointercancel = end;
        window.addEventListener("pointerup", end);
        svg.onpointermove = (e) => {
            if (!pts.has(e.pointerId)) return;
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const m = svg.getScreenCTM();
            const scale = m ? 1 / m.a : vb.w / svg.getBoundingClientRect().width;
            if (pts.size >= 2 && pinch) {
                const [a, b] = [...pts.values()];
                const d = Math.hypot(a.x - b.x, a.y - b.y);
                if (pinch.d > 0 && d > 0) {
                    const mid = svgPoint({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
                    zoom(pinch.d / d, mid.x, mid.y);
                }
                pinch.d = d;
                let tw = (Math.atan2(b.y - a.y, b.x - a.x) - pinch.t) * 180 / Math.PI;
                tw = ((tw + 540) % 360) - 180;
                if (Math.abs(tw) > 12 || pinch.turned) {
                    pinch.turned = 1;
                    let na = pinch.a0 + tw;
                    const q = Math.round(na / 90) * 90;
                    if (Math.abs(na - q) < 7) na = q;
                    if (norm(na) !== angle) setRotation(na);
                }
                moved += 10;
                return;
            }
            if (!last) return;
            const dx = e.clientX - last.x, dy = e.clientY - last.y;
            moved += Math.abs(dx) + Math.abs(dy);
            vb.x -= dx * scale; vb.y -= dy * scale;
            last = { x: e.clientX, y: e.clientY };
            clampVb(); applyViewBox();
        };
        svg.addEventListener("click", (e) => { if (moved > 8) { e.stopPropagation(); e.preventDefault(); moved = 0; svg._csDragged = true; } }, true);
    }

    function reset() { angle = 0; applyRotation(); vb = { x: 0, y: 0, w: 1000, h: 1000 }; applyViewBox(); cbs(rotCbs, 0); }
    function fit() { const e = extent(); vb = { x: 500 - e / 2, y: 500 - e / 2, w: e, h: e }; applyViewBox(); }
    function setOpacity(v) { if (svg) svg.style.opacity = Math.max(0, Math.min(1, v)); }
    function showBoardPhoto(on) {
        if (imgEl) imgEl.style.display = on ? "" : "none";
        if (!svg) return;
        if (pcb) { renderSvg(); if (selectedId != null) select(selectedId); else if (selNet != null) selectNet(selNet); }
        else renderOutline();
    }
    function clear() {
        if (pickCb) { pickPoint(null); return; }
        if (measure.on && (measure.a || measure.b)) { measure.a = measure.b = null; renderMeasure(); return; }
        if (measure.on) { setMeasure(false); return; }
        select(null);
    }

    return { load, select, aiInfo, zoomIn: () => zoom(0.8), zoomOut: () => zoom(1.25), reset, fit, setOpacity, showBoardPhoto,
             setSide, setMirror, hasSide, sideCount, onSelect: (fn) => { onSelectCbs.push(fn); },
             rotateBy, setRotation, rotation: () => angle, onRotate: (fn) => { rotCbs.push(fn); },
             flip, onSide: (fn) => { sideCbs.push(fn); }, side: () => curSide, mirrored: () => mirror,
             setGhost, ghostOn: () => ghost, setMeasure, measureOn: () => measure.on, clear,
             focusSearch: () => { if (searchEl) { if (tab !== "parts") setTab("parts"); searchEl.focus(); searchEl.select(); } }, setTab, showList: (on) => { listManual = !!on; showList(on); },
             onNet: (fn) => { netCbs.push(fn); }, hasNets: () => !!(netInfo && netInfo.length),
             selectNet: (n) => pickNet(n), pickPart, overlayShown: () => { afterView(); },
             setNotes, pickPoint, picking: () => !!pickCb, setTipExtra: (fn) => { tipExtra = fn; }, boardId: () => opts.boardId,
             layers: () => LAYERS.map(([k, label]) => ({ key: k, label: label, on: !hiddenLayers.has(k) }))
                 .concat(opts.viewer && pcb ? HIGHLIGHTS.map(([k, label]) => ({ key: k, label: label, on: highlights.has(k), highlight: true })) : [])
                 .concat(copperLayers()),
             setLayer: (k, on) => /^hl-/.test(k) ? setHighlight(k, on) : /^cu-/.test(k) ? setCopperLayer(k, on) : setLayer(k, on), layerCounts,
             hasCopper: () => !!copperData(),
             tracePath: (n) => tracePath(n), showPath, compare: (ids) => { cmp = (ids || []).slice(); cmpArm = false; renderCompare(); },
             getView, setView, onView: (fn) => { viewCbs.push(fn); }, keyNav: (e) => keyNav(e, false), setPalette, palette: () => palette, colours, presets: () => JSON.parse(JSON.stringify(PRESETS)), colourKeys: () => COLOUR_KEYS.slice(), setNetMarks, toImage, pickPin,
             selectNetByName: (name) => { const i = netIndexByName(name); if (i >= 0) { pickNet(i); return true; } return false; },
             hasLayout: () => !!layout,
             onPart: (fn) => { partCbs.push(fn); },
             onPin: (fn) => { pinCbs.push(fn); }, onPartPins: (fn) => { pinsCbs.push(fn); }, partPins, setPinMarks,
             part: (id) => allById[id] || null, parts: () => Object.values(allById), netNameOf: (i) => netName(i), selectedPart: () => selectedId,
             knowledge: () => knowledge, boardName: () => boardName,
             nets: () => layout && Array.isArray(layout.nets) ? layout.nets.slice() : [], netPins,
             showPin: (id, pinNo, zoom) => {
                 const c = allById[id]; if (!c) return Promise.resolve(false);
                 const go = () => {
                     const q = padList.find(p => p.c.componentId === id && p.i === pinNo - 1); if (!q) return false;
                     markPin(q);
                     if (zoom) { const m = Math.max(q.r * 14, 24), vis = q.x >= vb.x && q.x <= vb.x + vb.w && q.y >= vb.y && q.y <= vb.y + vb.h;
                                 if (!vis || vb.w > m * 8) fitBox(q.x - m, q.y - m, q.x + m, q.y + m, 40); }
                     return true;
                 };
                 if (curSide != null && (c.side || 0) !== curSide) return flip(c.side || 0, false).then(go);
                 return Promise.resolve(go());
             },
             renamePart: (id, name) => { const c = allById[id]; if (!c) return; c.refDesignator = name; if (svg) { renderSvg(); if (selectedId === id) select(id); } if (searchEl) renderList(searchEl.value); },
             photoInfo: () => ({ href: imgEl && imgEl.getAttribute("href"), side: curSide === 1 ? 1 : 0, fit: photoFit[String(curSide === 1 ? 1 : 0)] || null, el: imgEl }),
             setPhotoFit: (side, m) => { if (m) photoFit[String(side)] = m; else delete photoFit[String(side)]; applyPhotoFit(); },
             clientToBoard: (x, y) => svg ? toBoard(svgPoint({ clientX: x, clientY: y })) : null,
             editLayer: () => { if (!svg) return null; const rg = rotGroup(); let g = rg.querySelector("#bv-edit"); if (!g) { g = el("g", { id: "bv-edit" }); rg.appendChild(g); } return g; },
             pxPerUnit: () => pxPerUnit(),
             setOutline: (side, polys) => { if (!layout) return false; layout.outline = layout.outline || {}; layout.outline[String(side === 1 ? 1 : 0)] = polys; renderOutline(); return true; },
             outlineBox: (side) => {
                 const polys = outlinePolys(side == null ? curSide : side); if (!Array.isArray(polys) || !polys.length) return null;
                 const pts = polys.flat(); return { x0: Math.min(...pts.map(p => p[0])), y0: Math.min(...pts.map(p => p[1])), x1: Math.max(...pts.map(p => p[0])), y1: Math.max(...pts.map(p => p[1])) };
             },
             outlinePolys: (side) => outlinePolys(side == null ? curSide : side),
             pickRaw: (cb) => { pickCb = (pt) => cb(pt); if (svg) svg.classList.add("bv-picking"); },
             focusPoint: (side, x, y) => { const go = () => { const px = mirror ? 1000 - x : x; fitBox(px - 60, y - 60, px + 60, y + 60, 160); };
                                           if (curSide != null && side !== curSide) flip(side, false).then(go); else go(); },
             state: () => ({ comps: comps.slice(), mirror, selectedId,
                             netName: selectedId != null && byId[selectedId] && !layout ? byId[selectedId].netName || null : null,
                             photo: (curSide === 1 ? backImg : frontImg) || frontImg || backImg, side: curSide, rotation: angle,
                             outline: outlinePolys(curSide) || null,
                             photoOn: !imgEl || imgEl.style.display !== "none", photoFit: photoFit[String(curSide === 1 ? 1 : 0)] || null, photoFlip: !!(mirror && layout),
                             mmPerUnit: (mmPerUnit() || {}).v || 0, colours: Object.assign({}, COL), palette: palette,
                             netIds: selNet != null ? comps.filter(c => (padsOf(c) || []).some(pd => pd[2] === selNet)).map(c => c.componentId) : null }) };
})();
