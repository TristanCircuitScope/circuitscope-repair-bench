(function () {
    document.addEventListener('keydown', function (e) { if (!loaded && e.key !== '?' && e.key !== 'Escape') e.stopImmediatePropagation(); }, true);
    
    var ownOpen = new URLSearchParams(location.search).get('open');
    var boardId = 'own-' + (ownOpen || 'new');
    var svgEl   = document.getElementById('bv-overlay');
    var imgEl   = document.getElementById('bv-image');
    var panelEl = document.getElementById('bv-panel-content');
    var emptyEl = document.getElementById('bv-empty');
    var summary = document.getElementById('bv-summary');
    var countEl = document.getElementById('v-count');

    var btnFront = document.getElementById('v-front');
    var btnBack  = document.getElementById('v-back');
    var cbMirror = document.getElementById('v-mirror');

    function showEmpty(msg) {
        var p = emptyEl.querySelector('p'); if (p && msg) p.textContent = msg;
        emptyEl.style.display = 'flex';
    }
    function hideEmpty() { emptyEl.style.display = 'none'; }
    function setActive(which) {
        btnFront.className = 'btn btn-sm ' + (which === 0 ? 'btn-primary' : 'btn-outline-secondary');
        btnBack.className  = 'btn btn-sm ' + (which === 1 ? 'btn-primary' : 'btn-outline-secondary');
    }
    function updateCount(side) {
        var n = (typeof BoardView.sideCount === 'function') ? BoardView.sideCount(side) : 0;
        countEl.textContent = n + ' ' + (n === 1 ? 'part' : 'parts') + (side === 1 ? ' · back' : ' · front');
    }

    var loadingEl = document.getElementById('bv-loading'), retryBtn = document.getElementById('bv-retry'), loaded = false;
    retryBtn.onclick = function () { emptyEl.style.display = 'none'; retryBtn.hidden = true; loadBoard(); };
    loadBoard();
    window.csOwnShow = function (id) { ownOpen = id; loadBoard(); };
    function loadBoard() {
    if (!ownOpen) { CsOwnFiles.start(null); return; }
    loadingEl.hidden = false;
    var slowTimer = setTimeout(function () { document.getElementById('bv-loading-text').textContent = 'Still loading. Big boards take a moment.'; }, 6000);
    var ctl = window.AbortController ? new AbortController() : null, giveUp = setTimeout(function () { if (ctl) ctl.abort(); }, 60000);
    CsOwnFiles.load(ownOpen)
        .then(function (data) {
            clearTimeout(slowTimer); clearTimeout(giveUp); loadingEl.hidden = true;
            if (loaded) return; loaded = true;
            var total = 0;
            try { total = BoardView.load(data, { svg: svgEl, image: imgEl, panel: panelEl, viewer: true, boardId: boardId,
                                                  boardMm: window.Board3D && data.board ? Board3D.boardMm(data.board.dimensionsMm) : null }); }
            catch (e) { console.error('BoardView.load failed', e); showEmpty('Could not render this board.'); return; }

            if (!total) {
                summary.textContent = 'No positioned components yet.';
                countEl.textContent = '';
                showEmpty('No parts with positions were found in that file.');
                return;
            }
            hideEmpty();
            setup3d(data);
                CsOwnFiles.shown(data);
                summary.textContent = [data.format, data.sizeMm ? 'about ' + data.sizeMm : null, total + ' parts'].filter(Boolean).join(' · ');
                try {
                    if (typeof BoardView.setSide === 'function') {
                        BoardView.setSide(0, false); setActive(0); updateCount(0);
                        if (!BoardView.hasSide(1)) { btnBack.disabled = true; btnBack.title = 'This file has no back-side parts'; }
                        if (typeof BoardView.onSide === 'function') BoardView.onSide(function (side, mir) { setActive(side); updateCount(side); cbMirror.checked = !!mir; });
                        var flipOwn = function (side) { BoardView.flip(side, false); };
                        btnFront.onclick = function () { flipOwn(0); };
                        btnBack.onclick = function () { if (!btnBack.disabled) flipOwn(1); };
                        window.csFlipBoard = function () { if (!btnBack.disabled) flipOwn(BoardView.side() === 1 ? 0 : 1); };
                        cbMirror.onchange = function () { BoardView.setMirror(cbMirror.checked); if (view3d && view3d.isOn()) view3d.redraw(); };
                    }
                } catch (e) { console.error('viewer wiring error', e); }
                if (window.csRestoreRotation) window.csRestoreRotation();
                try { startView(data); } catch (e) { console.error('view restore', e); }
        })
        .catch(function (err) {
            clearTimeout(slowTimer); clearTimeout(giveUp); loadingEl.hidden = true;
            CsOwnFiles.start(err && err.message === 'gone' ? 'That file is not kept here any more. Open it again.' : null);
        });
    }

    document.body.classList.add('bv-viewer-page');
    document.documentElement.classList.add('bv-viewer-html');
    document.body.removeAttribute('data-ptr');
    var sheet = document.getElementById('bv-sheet'), handle = document.getElementById('bv-sheet-handle'), sheetLabel = document.getElementById('bv-sheet-label');
    var mobile = function () { return window.matchMedia('(max-width: 900px)').matches; };
    var backStack = [], skipPop = 0;
    function pushBack(kind) { try { history.pushState({ bv: kind }, '', location.href); backStack.push(kind); } catch (e) { } }
    function dropBack(kind) {
        var i = backStack.lastIndexOf(kind); if (i < 0) return;
        if (i === backStack.length - 1) { backStack.pop(); skipPop++; try { history.back(); } catch (e) { skipPop--; } } else backStack.splice(i, 1);
    }
    window.addEventListener('popstate', function () {
        if (skipPop) { skipPop--; return; }
        var k = backStack.pop();
        if (k === 'sheet') setSheet(false, true);
        else if (k === 'full') setFull(false, true);
    });
    function setSheet(open, fromBack) {
        var was = sheet.classList.contains('open');
        sheet.classList.toggle('open', open); handle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open && !was && mobile()) pushBack('sheet');
        if (!open && was && !fromBack) dropBack('sheet');
    }
    handle.addEventListener('click', function () { setSheet(!sheet.classList.contains('open')); });
    document.getElementById('bv-sheet-close').addEventListener('click', function () { setSheet(false); });
    if (typeof BoardView.onSelect === 'function') BoardView.onSelect(function (c) {
        sheetLabel.textContent = c ? (c.refDesignator || 'Part') + (c.partNumber ? ' · ' + c.partNumber : '') : 'Parts and nets';
        if (c && mobile()) { setSheet(true); document.getElementById('bv-panel-content').scrollTop = 0; }
    });
    function fit() {
        if (!mobile()) { document.documentElement.style.removeProperty('--bv-h'); return; }
        var top = svgEl.getBoundingClientRect().top + window.scrollY;
        var vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
        document.documentElement.style.setProperty('--bv-h', Math.max(280, Math.round(vh - top - 60)) + 'px');
    }
    fit();
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', function () { setTimeout(fit, 250); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);

    var view3d = null, svg3d = document.getElementById('bv-3d'), b2d = document.getElementById('v-2d'), b3d = document.getElementById('v-3d');
    function setup3d(data) {
        if (!window.Board3D) { b3d.style.display = 'none'; return; }
        view3d = Board3D.orbitView(svg3d, {
            state: function () { return BoardView.state(); },
            onPick: function (id) { BoardView.select(id); },
            boardMm: Board3D.boardMm(data.board && data.board.dimensionsMm) || 150
        });
        var tapped3d = 0;
        svg3d.addEventListener('pointerdown', function () { tapped3d = Date.now(); });
        BoardView.onSelect(function (c) {
            if (!view3d || !view3d.isOn()) return;
            if (c && Date.now() - tapped3d > 800) view3d.focus(c.componentId); else view3d.redraw();
        });
        if (BoardView.onSide) BoardView.onSide(function () { if (view3d && view3d.isOn()) view3d.redraw(); });
        if (BoardView.onNet) BoardView.onNet(function () { if (view3d && view3d.isOn()) view3d.redraw(); });
        window.addEventListener('resize', function () { if (view3d && view3d.isOn()) view3d.redraw(); });
        document.querySelectorAll('#bv-3d-nav [data-n]').forEach(function (b) {
            b.onclick = function () {
                var n = b.getAttribute('data-n');
                if (n === 'left') view3d.turn(-15, 0); else if (n === 'right') view3d.turn(15, 0);
                else if (n === 'up') view3d.turn(0, -10); else if (n === 'down') view3d.turn(0, 10);
                else if (n === 'top') view3d.topView(); else view3d.reset();
            };
        });
    }
    function setMode(three) {
        if (!view3d) return;
        b2d.className = 'btn btn-sm ' + (three ? 'btn-outline-secondary' : 'btn-primary');
        b3d.className = 'btn btn-sm ' + (three ? 'btn-primary' : 'btn-outline-secondary');
        svgEl.style.display = three ? 'none' : 'block';
        svgEl.parentNode.classList.toggle('is-3d', three);
        if (three && BoardView.measureOn && BoardView.measureOn()) setMeasureBtn(false);
        if (three && typeof BoardPhoto !== "undefined") BoardPhoto.close();
        if (three && typeof BoardOutline !== "undefined") BoardOutline.close();
        ['v-ghost', 'v-measure', 'v-note', 'v-align', 'v-outline'].forEach(function (id) { var b = document.getElementById(id); if (b) b.style.display = three ? 'none' : ''; });
        document.getElementById('bv-3d-nav').hidden = !three;
        if (!three && BoardView.overlayShown) BoardView.overlayShown();
        if (three) view3d.show(); else view3d.hide();
    }
    b2d.onclick = function () { setMode(false); };
    b3d.onclick = function () { setMode(true); };

    var zi = document.getElementById('v-zoom-in');  if (zi) zi.onclick = function () { if (view3d && view3d.isOn()) view3d.zoomBy(1.25); else BoardView.zoomIn(); };
    var zo = document.getElementById('v-zoom-out'); if (zo) zo.onclick = function () { if (view3d && view3d.isOn()) view3d.zoomBy(0.8); else BoardView.zoomOut(); };
    var rs = document.getElementById('v-reset');    if (rs) rs.onclick = function () { if (view3d && view3d.isOn()) view3d.reset(); else BoardView.reset(); };

    (function () {
        var KEY = 'cs-bv-rot-' + boardId, l = document.getElementById('v-rot-l'), r = document.getElementById('v-rot-r'), z = document.getElementById('v-rot-0');
        if (!l || typeof BoardView.rotateBy !== 'function') { if (l) { l.style.display = r.style.display = 'none'; } return; }
        function in3d() { return typeof view3d !== 'undefined' && view3d && view3d.isOn(); }
        function turn(d) { BoardView.rotateBy(d); if (in3d()) view3d.redraw(); }
        BoardView.onRotate(function (a) {
            z.hidden = !a; z.textContent = a + '\u00b0';
            try { if (a) localStorage.setItem(KEY, String(a)); else localStorage.removeItem(KEY); } catch (e) { }
        });
        l.onclick = function () { turn(-90); };
        r.onclick = function () { turn(90); };
        z.onclick = function () { BoardView.setRotation(0); if (in3d()) view3d.redraw(); };
        window.csTurnBoard = turn;
        window.csRestoreRotation = function () { try { var a = parseFloat(localStorage.getItem(KEY)); if (a) BoardView.setRotation(a); } catch (e) { } };
    })();

    var bGhost = document.getElementById('v-ghost'), bMeasure = document.getElementById('v-measure'), bFull = document.getElementById('v-full');
    function setGhostBtn(on) { if (!BoardView.setGhost) return; on = BoardView.setGhost(on); bGhost.classList.toggle('active', on); }
    function setMeasureBtn(on) { if (!BoardView.setMeasure) return; on = BoardView.setMeasure(on); bMeasure.classList.toggle('active', on); }
    if (bGhost) bGhost.onclick = function () { setGhostBtn(!BoardView.ghostOn()); };
    if (bMeasure) bMeasure.onclick = function () { setMeasureBtn(!BoardView.measureOn()); };
    function isFull() { return document.body.classList.contains('bv-full'); }
    function setFull(on, fromBack) {
        var was = isFull();
        document.body.classList.toggle('bv-full', on);
        if (on && !was) pushBack('full');
        if (!on && was && !fromBack) dropBack('full');
        bFull.classList.toggle('active', on);
        bFull.querySelector('i').className = on ? 'fas fa-compress-arrows-alt' : 'fas fa-expand-arrows-alt';
        try {
            if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(function () { });
            if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () { });
            if (on && screen.orientation && screen.orientation.lock && mobile()) screen.orientation.lock('landscape').catch(function () { });
        } catch (e) { }
        setTimeout(function () { fit(); if (BoardView.overlayShown) BoardView.overlayShown(); if (view3d && view3d.isOn()) view3d.redraw(); }, 120);
    }
    if (bFull) bFull.onclick = function () { setFull(!isFull()); };
    document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement && isFull()) setFull(false); });

    var keysBtn = document.getElementById('v-keys'), keysPop = document.getElementById('v-keys-pop');
    if (keysBtn) keysBtn.onclick = function (e) { e.stopPropagation(); keysPop.hidden = !keysPop.hidden; keysBtn.setAttribute('aria-expanded', keysPop.hidden ? 'false' : 'true'); };
    document.addEventListener('click', function (e) { if (keysPop && !keysPop.hidden && !e.target.closest('.bv-keys')) keysPop.hidden = true; });
    document.addEventListener('keydown', function (e) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
        var in3d = view3d && view3d.isOn(), k = e.key;
        if (e.target.closest && e.target.closest('.bv-menu-pop')) return;
        if (in3d && view3d.key(e)) { e.preventDefault(); return; }
        if (!in3d && e.target !== svgEl && /^(Arrow(Left|Right|Up|Down)|\[|\])$/.test(k) && !(e.target.closest && e.target.closest('.bv-viewer-panel'))
            && BoardView.keyNav && BoardView.keyNav(e)) { e.preventDefault(); return; }
        if (in3d && /^[gmpGMP]$/.test(k)) { e.preventDefault(); toast('That works in 2D. Switch to 2D to use it'); return; }
        if (k === 'c' || k === 'C') { e.preventDefault(); document.getElementById('v-colours').click(); return; }
        if (k === 'r' || k === 'R') { e.preventDefault(); if (window.csTurnBoard) window.csTurnBoard(e.shiftKey ? -90 : 90); }
        else if (k === ' ' || k === 'Spacebar') { e.preventDefault(); if (window.csFlipBoard) window.csFlipBoard(); }
        else if (k === '/') { e.preventDefault(); if (mobile()) setSheet(true); BoardView.focusSearch && BoardView.focusSearch(); }
        else if (k === 'f' || k === 'F') { e.preventDefault(); if (in3d) view3d.reset(); else if (BoardView.fit) BoardView.fit(); else BoardView.reset(); }
        else if (k === '+' || k === '=') { e.preventDefault(); if (in3d) view3d.zoomBy(1.25); else BoardView.zoomIn(); }
        else if (k === '-' || k === '_') { e.preventDefault(); if (in3d) view3d.zoomBy(0.8); else BoardView.zoomOut(); }
        else if ((k === 'g' || k === 'G') && !in3d) { e.preventDefault(); setGhostBtn(!BoardView.ghostOn()); }
        else if ((k === 'm' || k === 'M') && !in3d) { e.preventDefault(); setMeasureBtn(!BoardView.measureOn()); }
        else if ((k === 'p' || k === 'P') && !in3d) { e.preventDefault(); var nb = document.getElementById('v-note'); if (nb) nb.click(); }
        else if ((k === 'n' || k === 'N') && BoardView.hasNets && BoardView.hasNets()) { e.preventDefault(); if (mobile()) setSheet(true); BoardView.setTab('nets'); if (BoardView.showList) BoardView.showList(true); }
        else if (k === 'Escape') {
            if (keysPop && !keysPop.hidden) { keysPop.hidden = true; return; }
            if (BoardView.clear) { BoardView.clear(); if (!BoardView.measureOn()) bMeasure.classList.remove('active'); }
            if (mobile()) setSheet(false);
        }
    });
    function closeMenus(except) {
        document.querySelectorAll('.bv-menu-pop').forEach(function (p) { if (p !== except) { p.hidden = true; var b = document.querySelector('[aria-controls="' + p.id + '"]'); if (b) b.setAttribute('aria-expanded', 'false'); } });
    }
    function keepIn(pop) { if (pop.hidden) return; pop.style.translate = ''; var r = pop.getBoundingClientRect(), dx = r.left < 6 ? 6 - r.left : r.right > innerWidth - 6 ? innerWidth - 6 - r.right : 0; if (dx) pop.style.translate = dx + 'px 0'; }
    function toggleMenu(btn, pop) { requestAnimationFrame(function () { keepIn(pop); });
        var open = pop.hidden; closeMenus(pop); pop.hidden = !open; btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) { var f = pop.querySelector('input, button'); if (f) f.focus(); }
    }
    document.addEventListener('click', function (e) { if (!e.target.closest('.bv-menu')) closeMenus(); });
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        closeMenus();
        if (e.target && e.target.id === 'bv-search') { e.target.blur(); svgEl.focus({ preventScroll: true }); }
    });

    var bLayers = document.getElementById('v-layers'), layersPop = document.getElementById('v-layers-pop'), layersList = document.getElementById('v-layers-list');
    function drawLayers() {
        if (!BoardView.layers) return;
        var n = BoardView.layerCounts(), any = false;
        var sep = false, sepCu = false;
        layersList.innerHTML = BoardView.layers().map(function (l) {
            var count = n[l.key] || 0;
            if (!count && l.key !== 'labels') return '';
            if (!l.on && !l.highlight && !l.copper) any = true;
            var pre = l.highlight && !sep ? (sep = true, '<div class="bv-menu-sep"></div><strong style="display:block;margin:.2rem 0;">Highlight</strong>') : '';
            if (l.copper && !sepCu) { sepCu = true; pre += '<div class="bv-menu-sep"></div><strong style="display:block;margin:.2rem 0;">Copper</strong>'; }
            var sw = l.colour ? '<i style="display:inline-block;width:.8em;height:.8em;border-radius:2px;background:' + l.colour + ';margin-right:.3rem;vertical-align:-.05em;"></i>' : '';
            return pre + '<label class="bv-layer"><input type="checkbox" data-layer="' + l.key + '"' + (l.on ? ' checked' : '') + '> <span>' + sw + l.label + '</span>' +
                   (['pins', 'labels', 'outline'].indexOf(l.key) < 0 || l.key === 'pins' ? '<small>' + count + '</small>' : '') + '</label>';
        }).join('');
        layersList.querySelectorAll('input[data-layer]').forEach(function (cb) { cb.onchange = function () { BoardView.setLayer(cb.getAttribute('data-layer'), cb.checked); markLayersBtn(); }; });
        markLayersBtn();
    }
    function markLayersBtn() { var off = BoardView.layers ? BoardView.layers().some(function (l) { return l.copper ? false : l.highlight ? l.on : !l.on; }) : false; bLayers.classList.toggle('active', off); bLayers.setAttribute('aria-pressed', off ? 'true' : 'false'); }
    bLayers.onclick = function (e) { e.stopPropagation(); drawLayers(); toggleMenu(bLayers, layersPop); };
    var COLKEY = 'cs-bv-colours';
    var SCHEMES = [['std', 'Standard'], ['cvd', 'Colour-blind friendly'], ['contrast', 'High contrast'], ['light', 'Light (good for printing)'], ['classic', 'Black (classic boardview)'], ['custom', 'My colours']];
    var COL_LABELS = { bg: 'Background', board: 'Board', edge: 'Board edge', part: 'Parts', partEdge: 'Part edges', label: 'Names', gnd: 'Ground pins', pwr: 'Power pins', sig: 'Signal pins', sel: 'Picked part', net: 'Picked net' };
    var bCol = document.getElementById('v-colours'), colPop = document.getElementById('v-colours-pop'), colList = document.getElementById('v-schemes'),
        colCustom = document.getElementById('v-custom'), colGrid = document.getElementById('v-custom-grid');
    var colState = { scheme: 'std', custom: {} };
    try { var loc = JSON.parse(localStorage.getItem(COLKEY) || 'null'); if (loc && loc.scheme) colState = loc; } catch (e) { }
    function fillCustomFrom(name) { var p = BoardView.presets()[name] || BoardView.colours(); colState.custom = Object.assign({}, p); }
    function applyColourState() {
        if (!BoardView.setPalette) return;
        if (colState.scheme === 'custom' && (!colState.custom || !Object.keys(colState.custom).length)) fillCustomFrom('std');
        BoardView.setPalette(colState.scheme, colState.custom);
        bCol.classList.toggle('active', colState.scheme !== 'std');
        if (view3d && view3d.isOn()) view3d.redraw();
    }
    function storeColours() { try { localStorage.setItem(COLKEY, JSON.stringify(colState)); } catch (e) { } }
    function drawSchemes() {
        var presets = BoardView.presets();
        colList.innerHTML = SCHEMES.map(function (sc) {
            var p = sc[0] === 'custom' ? (colState.custom && Object.keys(colState.custom).length ? colState.custom : presets.std) : presets[sc[0]];
            var sw = ['bg', 'board', 'sig', 'pwr', 'sel'].map(function (k) { return '<i style="background:' + (/^#[0-9a-f]{6}$/i.test(p[k] || '') ? p[k] : '#000') + '"></i>'; }).join('');
            return '<label class="bv-scheme"><input type="radio" name="bv-scheme" value="' + sc[0] + '"' + (colState.scheme === sc[0] ? ' checked' : '') + '> <span>' + sc[1] + '</span><span class="bv-swatch">' + sw + '</span></label>';
        }).join('');
        colList.querySelectorAll('input[name="bv-scheme"]').forEach(function (r) {
            r.onchange = function () {
                colState.scheme = r.value;
                if (r.value === 'custom' && (!colState.custom || !Object.keys(colState.custom).length)) fillCustomFrom('std');
                applyColourState(); storeColours(r.value !== 'custom'); drawCustom();
            };
        });
        drawCustom();
    }
    function drawCustom() {
        colCustom.hidden = colState.scheme !== 'custom';
        if (colCustom.hidden) return;
        colGrid.innerHTML = BoardView.colourKeys().map(function (k) {
            var v = colState.custom[k] || BoardView.colours()[k];
            return '<label><input type="color" data-k="' + k + '" value="' + v + '"> <span>' + COL_LABELS[k] + '</span></label>';
        }).join('');
        colGrid.querySelectorAll('input[type=color]').forEach(function (inp) {
            inp.oninput = function () { colState.custom[inp.getAttribute('data-k')] = inp.value; applyColourState(); };
        });
    }
    document.getElementById('v-col-save').onclick = function () { storeColours(true); drawSchemes(); toast('Your colours are saved'); };
    document.getElementById('v-col-from').onclick = function () {
        var names = SCHEMES.filter(function (x) { return x[0] !== 'custom'; });
        var pick = prompt('Start from which scheme?\n' + names.map(function (x, i) { return (i + 1) + '. ' + x[1]; }).join('\n'), '1');
        var i = parseInt(pick, 10) - 1; if (!(i >= 0 && i < names.length)) return;
        fillCustomFrom(names[i][0]); applyColourState(); drawCustom();
    };
    bCol.onclick = function (e) { e.stopPropagation(); drawSchemes(); toggleMenu(bCol, colPop); };
    window.csApplyColours = applyColourState;

    var bMore = document.getElementById('v-more'), morePop = document.getElementById('v-more-pop');
    bMore.onclick = function (e) {
        e.stopPropagation();
        var items = [['fa-palette', 'Colours', function () { drawSchemes(); toggleMenu(bCol, colPop); }],
                     ['fa-image', 'Save as a picture', function () { savePop.querySelector('[data-act="png"]').click(); }],
                     ['fa-print', 'Print', function () { window.print(); }],
                     ['fa-screwdriver-wrench', 'Add the picture to my repair', function () { savePop.querySelector('[data-act="repair"]').click(); }]];
        var ol = document.getElementById('v-outline');
        if (ol && !ol.hidden && ol.style.display !== 'none') items.push(['fa-draw-polygon', 'Edit the board outline', function () { ol.click(); }]);
        var ed = document.getElementById('v-editor');
        if (ed) items.push(['fa-object-group', 'Open the overlay editor', function () { location.href = ed.getAttribute('href'); }]);
        morePop.innerHTML = '';
        items.filter(Boolean).forEach(function (it) {
            var b = document.createElement('button'); b.type = 'button'; b.className = 'bv-menu-item';
            b.innerHTML = '<i class="fas ' + it[0] + '"></i> ' + it[1];
            b.onclick = function (ev) { ev.stopPropagation(); closeMenus(); it[2](); };
            morePop.appendChild(b);
        });
        toggleMenu(bMore, morePop);
    };
    document.addEventListener('keydown', function (e) {
        if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]'))) { e.preventDefault(); bLayers.click(); }
    });

    var toastEl = document.getElementById('bv-toast'), toastT = 0;
    function toast(t) { toastEl.textContent = t; toastEl.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { toastEl.hidden = true; }, 2600); }
    window.csToast = toast;

    function viewUrl(v) {
        var q = new URLSearchParams(location.search);
        ['side', 'part', 'net', 'v', 'r'].forEach(function (k) { q.delete(k); });
        if (v.side === 1) q.set('side', 'back');
        if (v.part != null) q.set('part', v.part); else if (v.net) q.set('net', v.net);
        if (v.vb && v.vb.w < 999) q.set('v', [v.vb.x, v.vb.y, v.vb.w].join(','));
        if (v.angle) q.set('r', v.angle);
        var qs = q.toString();
        return location.pathname + (qs ? '?' + qs : '') + location.hash;
    }
    var PREF = 'cs-bv-view-' + boardId;
    function startView(data) {
        if (!BoardView.getView) return;
        var q = new URLSearchParams(location.search), stored = null;
        try { stored = JSON.parse(localStorage.getItem(PREF) || 'null'); } catch (e) { }
        if (stored) {
            (stored.layers || []).forEach(function (k) { BoardView.setLayer(k, false); });
            if (stored.palette === 'cvd' && colState.scheme === 'std') colState.scheme = 'cvd';
            if (stored.ghost && document.getElementById('v-ghost')) setGhostBtn(true);
        }
        markLayersBtn();
        applyColourState();
        var linkSide = q.get('side'), part = parseInt(q.get('part') || '', 10), net = q.get('net'), v = q.get('v'), r = parseFloat(q.get('r') || '');
        var fromLink = !!(linkSide || part || net || v);
        var side = linkSide ? (linkSide === 'back' ? 1 : 0) : (stored && stored.side === 1 ? 1 : 0);
        if (side === 1 && BoardView.hasSide(1)) { BoardView.setSide(1, false); setActive(1); updateCount(1); }
        if (part) BoardView.pickPart(part);
        else if (net) BoardView.selectNetByName(net);
        var vv = v ? v.split(',').map(parseFloat) : null;
        if (vv && vv.length === 3 && vv.every(isFinite)) BoardView.setView({ vb: { x: vv[0], y: vv[1], w: vv[2] }, angle: isFinite(r) ? r : 0 });
        else if (!fromLink && stored && stored.vb && !part && !net) BoardView.setView({ vb: stored.vb, angle: stored.angle || 0 });
        BoardView.onView(function (vw) {
            try { history.replaceState(history.state, '', viewUrl(vw)); } catch (e) { }
            try { localStorage.setItem(PREF, JSON.stringify({ side: vw.side, vb: vw.vb, angle: vw.angle, ghost: vw.ghost, layers: vw.layers, palette: vw.palette })); } catch (e) { }
        });
    }
    var bSave = document.getElementById('v-save'), savePop = document.getElementById('v-save-pop');
    bSave.onclick = function (e) { e.stopPropagation(); toggleMenu(bSave, savePop); };
    savePop.querySelectorAll('[data-act]').forEach(function (b) {
        b.onclick = function () {
            closeMenus();
            if (b.getAttribute('data-act') === 'print') { window.print(); return; }
            if (!loaded) { toast('Open a board first.'); return; }
            var toRepair = b.getAttribute('data-act') === 'repair';
            if (toRepair && !(window.csRepair && csRepair.active())) { toast('Open a repair first, so the picture has somewhere to go.'); return; }
            toast('Making the picture…');
            var three = view3d && view3d.isOn();
            BoardView.toImage(2400, three ? svg3d : null).then(function (blob) {
                if (toRepair) {
                    var title = document.getElementById('bv-title').textContent, at = BoardView.getView ? BoardView.getView() : {}, what = at.net ? 'Net ' + at.net : '';
                    return csRepair.upload(blob, 'board.png').then(function (url) { return csRepair.add({ tool: 'board', title: 'Board: ' + title, summary: [BoardView.side() === 1 ? 'Back' : 'Front', what].filter(Boolean).join(', '), image: url }); });
                }
                var a = document.createElement('a');
                var name = (document.querySelector('.bv-viewer-head .page-title') || {}).textContent || 'board';
                a.download = name.trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() + (BoardView.side() === 1 ? '-back' : '-front') + (three ? '-3d' : '') + '.png';
                a.href = URL.createObjectURL(blob); document.body.appendChild(a); a.click();
                setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
                toast('Picture saved');
            }).catch(function (err) { console.error('save picture', err); toast('The picture could not be made. Try Print instead.'); });
        };
    });

    document.querySelectorAll('.bv-viewer-toolbar button[title]').forEach(function (b) { if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', b.getAttribute('title')); });
    ['v-ghost', 'v-measure', 'v-photo', 'v-full', 'v-note'].forEach(function (id) {
        var b = document.getElementById(id); if (!b) return;
        b.setAttribute('aria-pressed', b.classList.contains('active') ? 'true' : 'false');
        new MutationObserver(function () { b.setAttribute('aria-pressed', b.classList.contains('active') ? 'true' : 'false'); }).observe(b, { attributes: true, attributeFilter: ['class'] });
    });

})();
