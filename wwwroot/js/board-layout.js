(function () {
    var layout = document.querySelector('.bv-viewer-layout'), split = document.getElementById('bv-split'), grip = document.getElementById('bv-hgrip');
    if (!layout || !split) return;
    var W_KEY = 'cs-bv-panel-w', H_KEY = 'cs-bv-desk-h';
    function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function put(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { } }
    function setW(pct, keep) { pct = Math.max(22, Math.min(70, pct)); layout.style.setProperty('--bv-panel-w', pct.toFixed(1) + '%'); split.setAttribute('aria-valuenow', Math.round(pct)); if (keep) put(W_KEY, pct.toFixed(1)); }
    function setH(px, keep) { px = Math.max(320, Math.min(Math.round(window.innerHeight * 0.96), px)); document.documentElement.style.setProperty('--bv-desk-h', px + 'px'); if (keep) put(H_KEY, String(px)); }
    var w = parseFloat(get(W_KEY)); if (w > 0) setW(w, false);
    var h = parseFloat(get(H_KEY)); if (h > 0) setH(h, false);
    var settle = 0;
    function changed() { clearTimeout(settle); settle = setTimeout(function () { window.dispatchEvent(new Event('resize')); if (window.BoardView && BoardView.overlayShown) BoardView.overlayShown(); }, 60); }
    function drag(handle, onMove, onEnd) {
        handle.addEventListener('pointerdown', function (e) {
            if (e.button !== 0) return;
            e.preventDefault(); handle.setPointerCapture && handle.setPointerCapture(e.pointerId);
            handle.classList.add('drag'); document.body.classList.add('bv-resizing'); document.body.style.cursor = getComputedStyle(handle).cursor;
            var move = function (ev) { onMove(ev); changed(); };
            var up = function () { handle.classList.remove('drag'); document.body.classList.remove('bv-resizing'); document.body.style.cursor = '';
                                   handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up); onEnd(); changed(); };
            handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
        });
    }
    var lastW = null, lastH = null;
    var POS_KEY = 'cs-bv-pos', P_KEY = 'cs-bv-panel-h', canvasEl = document.querySelector('.bv-viewer-canvas');
    var stacked = function () { return layout.classList.contains('bv-stack') && window.matchMedia('(min-width: 901px)').matches; };
    function panelH() { var v = parseFloat(get(P_KEY)); return v > 0 ? v : Math.round(window.innerHeight * 0.5); }
    function setPanelH(px, keep) { px = Math.max(260, Math.min(Math.round(window.innerHeight * 0.95), px)); if (keep) put(P_KEY, String(px)); return px; }
    function setPos(p, keep) {
        layout.classList.toggle('bv-stack', p === 'stack');
        split.setAttribute('aria-orientation', p === 'stack' ? 'horizontal' : 'vertical');
        split.title = p === 'stack' ? 'Drag to share the height between the board and the panel · double-click to reset' : 'Drag to resize · double-click to reset';
        if (keep) put(POS_KEY, p);
        if (typeof matchHeight === 'function') matchHeight();
        changed();
    }
    window.csBvLayout = { pos: function () { return layout.classList.contains('bv-stack') ? 'stack' : 'side'; }, setPos: function (p) { setPos(p, true); } };
    var dragStart = null;
    split.addEventListener('pointerdown', function (e) {
        dragStart = { y: e.clientY, h: canvasEl ? canvasEl.getBoundingClientRect().height : 0, p: sheet ? sheet.getBoundingClientRect().height : 0 };
    });
    var lastP = null;
    drag(split, function (e) {
        if (stacked()) {
            if (!dragStart) return;
            var dy = e.clientY - dragStart.y; lastH = dragStart.h + dy; lastP = dragStart.p - dy;
            setH(lastH, false); if (sheet) sheet.style.height = setPanelH(lastP, false) + 'px';
            return;
        }
        var r = layout.getBoundingClientRect(); lastW = (r.right - e.clientX) / r.width * 100; setW(lastW, false);
    }, function () {
        if (stacked()) { if (lastH != null) setH(lastH, true); if (lastP != null) setPanelH(lastP, true); lastH = lastP = null; dragStart = null; return; }
        if (lastW != null) setW(lastW, true); dragStart = null;
    });
    split.addEventListener('dblclick', function () {
        if (stacked()) { document.documentElement.style.removeProperty('--bv-desk-h'); put(H_KEY, null); put(P_KEY, null); matchHeight(); changed(); return; }
        layout.style.removeProperty('--bv-panel-w'); put(W_KEY, null); changed();
    });
    split.addEventListener('keydown', function (e) {
        if (stacked()) {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault(); e.stopPropagation();
            var d = e.key === 'ArrowDown' ? 40 : -40, ch = canvasEl.getBoundingClientRect().height;
            setH(ch + d, true); if (sheet) sheet.style.height = setPanelH(panelH() - d, true) + 'px'; changed(); return;
        }
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault(); e.stopPropagation();
        var cur = parseFloat(get(W_KEY)) || 40; setW(cur + (e.key === 'ArrowLeft' ? 2 : -2), true); changed();
    });
    var stage = document.querySelector('.bv-viewer-stage'), sheet = document.getElementById('bv-sheet');
    function matchHeight() {
        if (!stage || !sheet || sheet.ownerDocument !== document) return;
        var desk = window.matchMedia('(min-width: 901px)').matches && !document.body.classList.contains('bv-full');
        sheet.style.height = !desk ? '' : stacked() ? panelH() + 'px' : Math.round(stage.getBoundingClientRect().height) + 'px';
    }
    if (get(POS_KEY) === 'stack') setPos('stack', false);
    if (window.ResizeObserver && stage) new ResizeObserver(matchHeight).observe(stage);
    window.addEventListener('resize', matchHeight); matchHeight();
    if (window.MutationObserver) new MutationObserver(matchHeight).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    if (grip) {
        var canvas = document.querySelector('.bv-viewer-canvas');
        drag(grip, function (e) { var top = canvas.getBoundingClientRect().top; lastH = e.clientY - top; setH(lastH, false); },
                   function () { if (lastH != null) setH(lastH, true); });
        grip.addEventListener('dblclick', function () { document.documentElement.style.removeProperty('--bv-desk-h'); put(H_KEY, null); changed(); });
        grip.addEventListener('keydown', function (e) {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault(); e.stopPropagation();
            var cur = canvas.getBoundingClientRect().height; setH(cur + (e.key === 'ArrowDown' ? 40 : -40), true); changed();
        });
    }
})();
(function () {
    var layout = document.querySelector('.bv-viewer-layout'), sheet = document.getElementById('bv-sheet');
    if (!layout || !sheet) return;
    var pop = null, home = null, bar = null;
    function copyLook(w) {
        var d = w.document;
        d.title = document.title.replace(/\s*\|\s*Repair Bench\s*$/, '') + ': panel';
        [].forEach.call(document.documentElement.attributes, function (a) { try { d.documentElement.setAttribute(a.name, a.value); } catch (e) { } });
        var head = d.head || d.documentElement.insertBefore(d.createElement('head'), d.body);
        head.insertAdjacentHTML('beforeend', '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">');
        document.querySelectorAll('link[rel="stylesheet"], style').forEach(function (n) {
            var c = n.cloneNode(true); if (c.tagName === 'LINK') c.href = n.href; head.appendChild(c);
        });
        d.body.className = document.body.className + ' bv-popout';
    }
    function showBar() {
        if (!bar) {
            bar = document.createElement('div'); bar.className = 'bv-popbar';
            bar.innerHTML = '<i class="fas fa-up-right-from-square"></i> <span>The panel is in its own window. Tap pins here and it follows.</span>' +
                            '<button type="button" class="btn btn-sm btn-outline-secondary" data-pb="show">Show it</button>' +
                            '<button type="button" class="btn btn-sm btn-primary" data-pb="back"><i class="fas fa-right-to-bracket"></i> Put it back</button>';
            bar.querySelector('[data-pb="show"]').onclick = function () { try { pop.focus(); } catch (e) { } };
            bar.querySelector('[data-pb="back"]').onclick = dock;
            layout.parentNode.insertBefore(bar, layout);
        }
        bar.hidden = false;
    }
    async function open(kind) {
        if (pop) { try { pop.focus(); } catch (e) { } return; }
        var w = null, h = Math.min((screen.availHeight || 900) - 60, 900), wd = Math.max(420, Math.min(720, Math.round(sheet.getBoundingClientRect().width) || 520));
        try {
            if (kind === 'pip' && window.documentPictureInPicture) w = await window.documentPictureInPicture.requestWindow({ width: Math.min(wd, 520), height: Math.min(h, 780) });
            else {
                w = window.open('', 'cs-bv-panel-@Model.BoardId', 'popup=yes,width=' + wd + ',height=' + h);
                if (w) { w.document.open(); w.document.write('<!doctype html><html><head></head><body></body></html>'); w.document.close(); }
            }
        } catch (e) { w = null; }
        if (!w) { alert('The browser blocked the pop-out window. Allow pop-ups for Repair Bench and try again.'); return; }
        copyLook(w);
        home = document.createComment('panel'); sheet.parentNode.insertBefore(home, sheet);
        sheet.style.height = ''; sheet.classList.remove('open');
        w.document.body.appendChild(sheet);
        pop = w; window.csDlgWin = w; layout.classList.add('bv-popped');
        showBar();
        w.addEventListener('pagehide', function () { if (pop === w) dock(); });
        if (typeof BoardRepair !== 'undefined' && BoardRepair.attachDoc) BoardRepair.attachDoc(w.document);
        window.dispatchEvent(new Event('resize'));
    }
    function dock() {
        if (!pop) return;
        var w = pop; pop = null; window.csDlgWin = null;
        if (home && home.parentNode) { home.parentNode.insertBefore(document.adoptNode(sheet), home); home.parentNode.removeChild(home); }
        home = null; layout.classList.remove('bv-popped'); if (bar) bar.hidden = true;
        try { w.close(); } catch (e) { }
        if (typeof BoardRepair !== 'undefined' && BoardRepair.attachDoc) BoardRepair.attachDoc(document);
        window.dispatchEvent(new Event('resize'));
    }
    window.addEventListener('pagehide', function () { if (pop) try { pop.close(); } catch (e) { } });
    window.csBvPop = { open: open, dock: dock, isOut: function () { return !!pop; }, pipOk: !!window.documentPictureInPicture };
})();
