var Board3D = (function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  function el(tag, a) { var e = document.createElementNS(NS, tag); for (var k in a) if (a[k] != null) e.setAttribute(k, a[k]); return e; }

  function kindOf(c) {
    var chosen = String(c.look3d || c.look3D || '').toLowerCase();
    if (chosen && STYLE[chosen]) return chosen;
    var t = ((c.componentType || '') + ' ' + (c.subType || '') + ' ' + (c.package || '')).toLowerCase();
    var ref = (c.refDesignator || '').toUpperCase();
    if (c._pins === 1) return 'pad';
    var fp = String(c.package || c.refDesignator || '').trim();
    if (/^(01005|0201|0402|0603|0805|1206|1210|2010|2512)$/.test(fp)) return 'chip';
    if (/electrolytic|e-cap|polymer cap|tantalum can/.test(t)) return 'ecap';
    if (/hdmi|usb|port|socket|jack|rj45|ethernet|dc jack|card|slot/.test(t)) return 'port';
    if (/connector|header|fpc|zif|ribbon/.test(t) || /^(J|CN|P|CON)\d/.test(ref)) return 'conn';
    if (/crystal|oscillator|resonator/.test(t) || /^(Y|X)\d/.test(ref)) return 'xtal';
    if (/inductor|coil|choke/.test(t) || /^L\d/.test(ref) && !/led/.test(t)) return 'ind';
    if (/led/.test(t) || /^LED/.test(ref)) return 'led';
    if (/button|switch|tactile/.test(t) || /^(SW|S|K)\d/.test(ref)) return 'btn';
    if (/resistor/.test(t) || /^R\d/.test(ref)) return 'res';
    if (/capacitor/.test(t) || /^C\d/.test(ref)) return 'cap';
    if (/diode|transistor|mosfet|fet\b/.test(t) || /^(D|Q|T)\d/.test(ref)) return 'disc';
    if (/fuse/.test(t) || /^F\d/.test(ref)) return 'fuse';
    if (/ic|soc|cpu|gpu|apu|ram|memory|flash|nand|emmc|ufs|pmic|controller|chip|mcu|regulator|bga|qfp|qfn|soic|tssop|sop/.test(t) || /^U\d/.test(ref)) return 'ic';
    return 'box';
  }
  var STYLE = {
    ic:   { h: 1.0, body: '#1d1f26', top: '#2a2d36' },
    ecap: { h: 5.5, body: '#1f3f9e', top: '#c9d1da' },
    port: { h: 3.2, body: '#aab3bd', top: '#cfd6de' },
    conn: { h: 1.6, body: '#22252b', top: '#30343c' },
    xtal: { h: 0.9, body: '#b8c0c9', top: '#d5dbe1' },
    ind:  { h: 1.6, body: '#3a3d44', top: '#4a4e57' },
    led:  { h: 0.8, body: '#e9eef3', top: '#ff5a5a' },
    btn:  { h: 1.8, body: '#2b2e35', top: '#9aa3ad' },
    res:  { h: 0.35, body: '#202226', top: '#2b2e33', ends: true },
    cap:  { h: 0.6, body: '#b48a5a', top: '#c79c69', ends: true },
    chip: { h: 0.3, body: '#a07a4e', top: '#b88d5c', ends: true },
    pad:  { h: 0.04, body: '#c9a227', top: '#e0b93a' },
    disc: { h: 1.0, body: '#25272c', top: '#32353b' },
    fuse: { h: 0.8, body: '#e8dfcf', top: '#f3ecdf', ends: true },
    box:  { h: 1.2, body: '#3b3f47', top: '#4b505a' }
  };
  var EXAGGERATE = 1.0;
  var LEADED = /soic|\bsop|ssop|tssop|msop|qfp|lqfp|tqfp|plcc|\bdip\b|sot-?23|sot-?223|\bso-?\d/i;

  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    var m = function (v) { return Math.max(0, Math.min(255, Math.round(v * f))); };
    return 'rgb(' + m(r) + ',' + m(g) + ',' + m(b) + ')';
  }
  var LIGHT = (function () { var v = [-0.45, -0.55, -0.7], l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })();
  function light(n) { var d = -(n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]); return 0.55 + 0.6 * Math.max(0, d); }

  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  function create(svg, opts) {
    opts = opts || {};
    var parts = [], cfg = {}, picked = null;
    svg.addEventListener('click', function (e) {
      var hit = (e.clientX || e.clientY) ? document.elementFromPoint(e.clientX, e.clientY) : null;
      var t = hit && svg.contains(hit) ? hit : e.target;
      var g = t.closest && t.closest('[data-id]');
      if (opts.onPick) opts.onPick(g ? parseInt(g.getAttribute('data-id'), 10) : null);
      e.stopPropagation();
    });

    function setParts(list, c) {
      cfg = c || {};
      var r = cfg.boardRect || { x0: 0, y0: 0, x1: 1000, y1: 1000 };
      var longest = Math.max(r.x1 - r.x0, r.y1 - r.y0);
      var unitsPerMm = cfg.mmPerUnit > 0 ? 1 / cfg.mmPerUnit : longest / (cfg.boardMm || 150);
      var netIds = cfg.netIds ? new Set(cfg.netIds) : null;
      parts = (list || []).filter(function (p) { return p.positionX != null && p.positionY != null; }).map(function (p) {
        var k = kindOf(p), st = STYLE[k];
        var w = (p.width || 0.045) * 1000, h = (p.height || 0.045) * 1000;
        var cx = (cfg.mirror ? 1 - p.positionX : p.positionX) * 1000, cy = p.positionY * 1000;
        var rot = (p.rotation || 0) * Math.PI / 180 * (cfg.mirror ? -1 : 1);
        if (k === 'pad' && p._padR) { w = h = p._padR * 2; }
        var hz = st.h * EXAGGERATE * unitsPerMm, narrow = Math.min(w, h);
        hz = Math.min(hz, k === 'ecap' ? narrow * 1.3 : narrow * 0.9);
        hz = Math.max(hz, Math.min(0.15 * unitsPerMm, narrow * 0.3));
        return { c: p, kind: k, st: st, cx: cx, cy: cy, w: w, h: h, rot: rot, hz: hz, inNet: !!(netIds && netIds.has(p.componentId)) };
      });
    }
    function setSelection(id, net) { cfg.selectedId = id; cfg.netName = net; }

    function at(p, u, v) {
      var cs = Math.cos(p.rot), sn = Math.sin(p.rot);
      return [p.cx + u * cs - v * sn, p.cy + u * sn + v * cs];
    }

    function render(proj) {
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      var faces = [];
      var P = function (x, y, z) { return proj.p(x, y, z); };
      var visible = function (n, q) {
        if (proj.ortho) return dot(n, proj.toViewer) > 1e-6;
        return dot(n, sub(proj.eye, q)) > 1e-6;
      };

      if (cfg.showBoard) {
        var r = cfg.boardRect || { x0: 0, y0: 0, x1: 1000, y1: 1000 };
        var th = 1.0 * (cfg.mmPerUnit > 0 ? 1 / cfg.mmPerUnit : (Math.max(r.x1 - r.x0, r.y1 - r.y0)) / (cfg.boardMm || 150));
        var Cb = cfg.colours || {}, boardCol = Cb.board || '#0d3b2a', edgeCol = Cb.edge || '#34c38f';
        var polys = (cfg.outline && cfg.outline.length) ? cfg.outline.map(function (poly) {
          return poly.map(function (pt) { return [cfg.mirror ? 1000 - pt[0] : pt[0], pt[1]]; });
        }) : [[[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]]];
        polys.forEach(function (bc) {
          var area = 0;
          for (var k = 0; k < bc.length; k++) { var u = bc[k], w2 = bc[(k + 1) % bc.length]; area += u[0] * w2[1] - w2[0] * u[1]; }
          var sgn = area >= 0 ? 1 : -1;
          for (var i = 0; i < bc.length; i++) {
            var a = bc[i], b = bc[(i + 1) % bc.length];
            if (a[0] === b[0] && a[1] === b[1]) continue;
            var q = [P(a[0], a[1], 0), P(b[0], b[1], 0), P(b[0], b[1], th), P(a[0], a[1], th)];
            var nx0 = (b[1] - a[1]) * sgn, ny0 = -(b[0] - a[0]) * sgn, l0 = Math.hypot(nx0, ny0) || 1;
            if (visible([nx0 / l0, ny0 / l0, 0], [a[0], a[1], th / 2])) faces.push({ depth: avgDepth(q) + 1e6, pts: q, fill: shade(boardCol, 0.75), id: null, base: true });
          }
          if ((!cfg.photo || cfg.photoOn === false) && cfg.outline && cfg.outline.length) {
            var top = bc.map(function (pt) { return P(pt[0], pt[1], 0); });
            faces.push({ depth: 5e5, pts: top, fill: boardCol, stroke: edgeCol, id: null, base: true });
          }
        });
      }

      var C = cfg.colours || {};
      var selCol = C.sel || '#ff7a1a', netCol = C.net || '#e6b800';
      var drawn = parts.map(function (p) {
        var c0 = P(p.cx, p.cy, 0);
        return { p: p, depth: c0[4], sx: c0[0], sy: c0[1] };
      });
      drawn.sort(function (a, b) { return b.depth - a.depth; });

      faces.sort(function (a, b) { return b.depth - a.depth; });
      faces.forEach(function (f) { svg.appendChild(poly(f)); });
      if (cfg.showBoard && cfg.photo && cfg.photoOn !== false) drawPhoto(P);

      var W = svg.clientWidth || 4000, Hs = svg.clientHeight || 4000;
      drawn.forEach(function (d) {
        var p = d.p;
        var reach = Math.max(p.w, p.h) * (proj.scale || 1) + 40;
        if (proj.ortho && (d.sx < -reach || d.sy < -reach || d.sx > W + reach || d.sy > Hs + reach)) return;
        var sel = cfg.selectedId != null && p.c.componentId === cfg.selectedId;
        var inNet = !sel && (p.inNet || (cfg.netName && p.c.netName === cfg.netName));
        var hw = p.w / 2, hh = p.h / 2, H = -p.hz;
        var ring;
        if (p.c.shape === 'circle' || p.kind === 'pad') {
          ring = [];
          for (var k = 0; k < 16; k++) { var ang = k / 16 * Math.PI * 2; ring.push([Math.cos(ang) * hw, Math.sin(ang) * hh]); }
        } else if (p.kind === 'ecap') {
          var rr = Math.min(hw, hh); ring = [];
          for (var k = 0; k < 10; k++) { var ang = k / 10 * Math.PI * 2; ring.push([Math.cos(ang) * rr, Math.sin(ang) * rr]); }
        } else ring = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
        var bodyCol = sel ? selCol : inNet ? netCol : p.st.body;
        var topCol = sel ? selCol : inNet ? netCol : p.st.top;
        var own = [];
        if (p.kind === 'ic' && p.c.shape !== 'circle' && LEADED.test((p.c.package || '') + ' ' + (p.c.componentType || '') + ' ' + (p.c.subType || ''))) {
          var four = /qfp|plcc/i.test(p.c.package || '');
          var ext = Math.min(p.w, p.h) * 0.08 + 1, ph = -Math.max(0.4, p.hz * 0.25);
          var lw = (p.w >= p.h || four) ? hw + ext : hw * 0.86, lh = (p.h > p.w || four) ? hh + ext : hh * 0.86;
          addPrism(own, p, [[-lw, -lh], [lw, -lh], [lw, lh], [-lw, lh]], 0, ph, '#c3cad3', '#d9dee4', visible, P, sel);
        }
        addPrism(own, p, ring, 0, H, bodyCol, topCol, visible, P, sel, true);
        if (p.st.ends && !sel && !inNet && p.c.shape !== 'circle') {
          var ew = hw * 0.28;
          [[-hw, -hw + ew], [hw - ew, hw]].forEach(function (e) {
            addPrism(own, p, [[e[0], -hh], [e[1], -hh], [e[1], hh], [e[0], hh]], 0, H * 1.02, '#b9c0c8', '#dde2e7', visible, P, false);
          });
        }
        var g = el('g', { 'data-id': p.c.componentId, class: 'b3d-part' });
        own.forEach(function (f) { g.appendChild(poly(f)); if (f.label) addLabel(g, f); });
        svg.appendChild(g);
      });
    }
    function poly(f) {
      return el('polygon', {
        points: f.pts.map(function (q) { return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' '),
        fill: f.fill, stroke: f.stroke || 'rgba(0,0,0,0.35)', 'stroke-width': f.stroke ? 2 : 0.6, 'stroke-linejoin': 'round'
      });
    }

    function avgDepth(q) { var s = 0; q.forEach(function (x) { s += x[4]; }); return s / q.length; }

    function addPrism(out, p, ring, z0, z1, side, topCol, visible, P, sel, isBody) {
      var base = ring.map(function (uv) { var xy = at(p, uv[0], uv[1]); return P(xy[0], xy[1], z0); });
      var top = ring.map(function (uv) { var xy = at(p, uv[0], uv[1]); return P(xy[0], xy[1], z1); });
      var n = ring.length, sides = [];
      for (var i = 0; i < n; i++) {
        var j = (i + 1) % n;
        var q = [base[i], base[j], top[j], top[i]];
        var a = at(p, ring[i][0], ring[i][1]), b = at(p, ring[j][0], ring[j][1]);
        var nx = b[1] - a[1], ny = -(b[0] - a[0]), l = Math.hypot(nx, ny) || 1;
        var nrm = [nx / l, ny / l, 0];
        if (!visible(nrm, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (z0 + z1) / 2])) continue;
        sides.push({ depth: avgDepth(q), pts: q, fill: shade(side.indexOf('#') === 0 ? side : '#888888', light(nrm) * 0.85) });
      }
      sides.sort(function (x, y) { return y.depth - x.depth; });
      sides.forEach(function (f) { out.push(f); });
      var tc = at(p, 0, 0);
      if (visible([0, 0, -1], [tc[0], tc[1], z1])) {
        out.push({
          pts: top, fill: shade(topCol.indexOf('#') === 0 ? topCol : '#999999', light([0, 0, -1])),
          stroke: sel && isBody ? (cfg.colours && cfg.colours.sel || '#ff7a1a') : null, label: isBody && p.kind !== 'pad' ? (p.c.refDesignator || '') : null, part: p, top: top
        });
      }
    }

    function addLabel(g, f) {
      var p = f.part, t = f.top;
      if (!f.label || t.length !== 4) return;
      var ax = t[1][0] - t[0][0], ay = t[1][1] - t[0][1], bx = t[3][0] - t[0][0], by = t[3][1] - t[0][1];
      var w = Math.hypot(ax, ay), h = Math.hypot(bx, by);
      if (w < 14 || h < 8) return;
      var W = p.w || 1, H = p.h || 1;
      if (H > W * 1.25) { var tx = ax, ty = ay; ax = bx; ay = by; bx = -tx; by = -ty; var tW = W; W = H; H = tW; }
      var fsB = Math.min(H * 0.5, (W * 0.88) / Math.max(2, f.label.length * 0.62));
      if (fsB * Math.min(Math.hypot(ax, ay) / W, Math.hypot(bx, by) / H) < 5) return;
      if (ax * by - ay * bx < 0) { bx = -bx; by = -by; }
      if (ax < -1e-6 || (Math.abs(ax) < 1e-6 && ay < 0)) { ax = -ax; ay = -ay; bx = -bx; by = -by; }
      var cx = (t[0][0] + t[2][0]) / 2, cy = (t[0][1] + t[2][1]) / 2;
      var txt = el('text', {
        'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': fsB.toFixed(2), 'font-weight': 700,
        fill: p.kind === 'xtal' || p.kind === 'port' || p.kind === 'fuse' || p.kind === 'led' ? '#1f2937' : '#e5e7eb',
        transform: 'matrix(' + [ax / W, ay / W, bx / H, by / H, cx, cy].map(function (n) { return +n.toFixed(5); }).join(',') + ')',
        'pointer-events': 'none'
      });
      txt.textContent = f.label;
      g.appendChild(txt);
    }

    function drawPhoto(P) {
      var o = P(0, 0, 0), x = P(1000, 0, 0), y = P(0, 1000, 0);
      var A = [(x[0] - o[0]) / 1000, (x[1] - o[1]) / 1000, (y[0] - o[0]) / 1000, (y[1] - o[1]) / 1000, o[0], o[1]];
      if (cfg.photoFlip) A = mul(A, [-1, 0, 0, 1, 1000, 0]);
      if (cfg.photoFit && cfg.photoFit.length === 6) A = mul(A, cfg.photoFit.map(Number));
      var img = el('image', {
        href: cfg.photo, x: 0, y: 0, width: 1000, height: 1000, preserveAspectRatio: 'xMidYMid meet',
        transform: 'matrix(' + A.map(function (n) { return +n.toFixed(5); }).join(',') + ')',
        opacity: cfg.photoOpacity == null ? 1 : cfg.photoOpacity, 'pointer-events': 'none'
      });
      svg.appendChild(img);
    }
    function mul(m1, m2) {
      return [m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1], m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
              m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5]];
    }

    return { setParts: setParts, setSelection: setSelection, render: render, config: function () { return cfg; } };
  }

  function poseFromHomography(M, f, cx, cy) {
    var self = {};
    var Ki = [1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1];
    var A = new Array(9);
    for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) A[r * 3 + c] = Ki[r * 3] * M[c] + Ki[r * 3 + 1] * M[3 + c] + Ki[r * 3 + 2] * M[6 + c];
    var h1 = [A[0], A[3], A[6]], h2 = [A[1], A[4], A[7]], h3 = [A[2], A[5], A[8]];
    var lam = 2 / (Math.hypot(h1[0], h1[1], h1[2]) + Math.hypot(h2[0], h2[1], h2[2]));
    if (h3[2] * lam < 0) lam = -lam;
    var r1 = h1.map(function (v) { return v * lam; }), r2 = h2.map(function (v) { return v * lam; }), t = h3.map(function (v) { return v * lam; });
    var n1 = Math.hypot(r1[0], r1[1], r1[2]); r1 = r1.map(function (v) { return v / n1; });
    var d = dot(r1, r2); r2 = [r2[0] - d * r1[0], r2[1] - d * r1[1], r2[2] - d * r1[2]];
    var n2 = Math.hypot(r2[0], r2[1], r2[2]); r2 = r2.map(function (v) { return v / n2; });
    var r3 = cross(r1, r2);
    var s = (n1 + n2) / 2;
    var eye = [-(r1[0] * t[0] + r1[1] * t[1] + r1[2] * t[2]) / s, -(r2[0] * t[0] + r2[1] * t[1] + r2[2] * t[2]) / s, -(r3[0] * t[0] + r3[1] * t[1] + r3[2] * t[2]) / s];
    return {
      ortho: false, eye: eye,
      p: function (X, Y, Z) {
        var x = s * (r1[0] * X + r2[0] * Y) + r3[0] * Z * s + t[0];
        var y = s * (r1[1] * X + r2[1] * Y) + r3[1] * Z * s + t[1];
        var z = s * (r1[2] * X + r2[2] * Y) + r3[2] * Z * s + t[2];
        return [f * x / z + cx, f * y / z + cy, x, y, z];
      }
    };
  }

  function orbit(yaw, tilt, scale, sx, sy, cxB, cyB) {
    var a = yaw * Math.PI / 180, b = tilt * Math.PI / 180;
    var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    return {
      ortho: true, scale: scale,
      toViewer: [sa * sb, ca * sb, -cb],
      p: function (X, Y, Z) {
        var x = X - cxB, y = Y - cyB;
        var x1 = ca * x - sa * y, y1 = sa * x + ca * y;
        var y2 = cb * y1 + sb * Z, z2 = -sb * y1 + cb * Z;
        return [sx + x1 * scale, sy + y2 * scale, x1, y2, z2];
      }
    };
  }

  function rectForPhoto(w, h) {
    if (!w || !h) return { x0: 0, y0: 0, x1: 1000, y1: 1000 };
    var k = 1000 / Math.max(w, h), ox = (1000 - w * k) / 2, oy = (1000 - h * k) / 2;
    return { x0: ox, y0: oy, x1: 1000 - ox, y1: 1000 - oy };
  }
  function boardMm(dim) {
    var nums = String(dim || '').match(/\d+(\.\d+)?/g);
    if (!nums) return null;
    var m = Math.max.apply(null, nums.map(Number));
    return m >= 20 && m <= 1000 ? m : null;
  }

  function orbitView(svg, o) {
    var r = create(svg, { onPick: function (id) { if (!dragged && o.onPick) o.onPick(id); } });
    var yaw = -20, tilt = 50, zoom = 1, on = false, dragged = false, rect = null, photoFor = null;
    var target = null;
    var ZMIN = 0.4, ZMAX = 40, frame = 0;
    function ensureRect(photo, done) {
      if (photo === photoFor && rect) return done();
      photoFor = photo; rect = rectForPhoto(0, 0);
      if (!photo) return done();
      var img = new Image();
      img.onload = function () { rect = rectForPhoto(img.naturalWidth, img.naturalHeight); done(); };
      img.onerror = done;
      img.src = photo;
    }
    var last3 = null;
    function boardRectFor(st) {
      var useRect = rect;
      if (st.outline && st.outline.length) {
        var xs = [], ys = [];
        st.outline.forEach(function (poly) { poly.forEach(function (pt) { xs.push(st.mirror ? 1000 - pt[0] : pt[0]); ys.push(pt[1]); }); });
        if (xs.length > 2) useRect = { x0: Math.min.apply(null, xs), y0: Math.min.apply(null, ys), x1: Math.max.apply(null, xs), y1: Math.max.apply(null, ys) };
      }
      return useRect || { x0: 0, y0: 0, x1: 1000, y1: 1000 };
    }
    function draw() {
      frame = 0;
      if (!on) return;
      var st = o.state();
      ensureRect(st.photo, function () {
        var bw = svg.clientWidth || svg.getBoundingClientRect().width, bh = svg.clientHeight || svg.getBoundingClientRect().height;
        if (!bw || !bh) return;
        svg.setAttribute('viewBox', '0 0 ' + bw + ' ' + bh);
        var br = boardRectFor(st);
        var longest = Math.max(br.x1 - br.x0, br.y1 - br.y0);
        var scale = Math.min(bw, bh) / (longest * 1.2) * zoom;
        var t = target || [(br.x0 + br.x1) / 2, (br.y0 + br.y1) / 2];
        var C = st.colours;
        svg.style.background = C && st.palette && st.palette !== 'std' ? C.bg : '';
        r.setParts(st.comps, { mirror: st.mirror, boardRect: br, boardMm: o.boardMm || 150, mmPerUnit: st.mmPerUnit, photo: st.photo, showBoard: true, outline: st.outline,
                               selectedId: st.selectedId, netName: st.netName, netIds: st.netIds, colours: C, photoFit: st.photoFit, photoFlip: st.photoFlip, photoOn: st.photoOn });
        var Y = yaw + (st.rotation || 0);
        last3 = { yaw: Y, tilt: tilt, scale: scale, cx: bw / 2, cy: bh / 2, t: t };
        r.render(orbit(Y, tilt, scale, bw / 2, bh / 2, t[0], t[1]));
      });
    }
    function redraw() { if (!on || frame) return; frame = (window.requestAnimationFrame || setTimeout)(draw); }
    function redrawNow() { if (frame && window.cancelAnimationFrame) window.cancelAnimationFrame(frame); frame = 0; draw(); }

    function screenToBoard(dx, dy, cam) {
      cam = cam || last3; if (!cam) return [0, 0];
      var a = cam.yaw * Math.PI / 180, b = cam.tilt * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), cb = Math.max(0.05, Math.cos(b));
      var u = dx / cam.scale, v = dy / (cam.scale * cb);
      return [ca * u + sa * v, -sa * u + ca * v];
    }
    function currentTarget() { return target || (last3 ? last3.t.slice() : null); }
    function pan(dx, dy) {
      var t = currentTarget(); if (!t) return;
      var d = screenToBoard(dx, dy);
      target = [t[0] - d[0], t[1] - d[1]]; redraw();
    }
    function zoomAt(f, sx, sy) {
      var nz = Math.max(ZMIN, Math.min(ZMAX, zoom * f));
      if (nz === zoom) return;
      var t = currentTarget();
      if (t && last3 && sx != null) {
        var dx = sx - last3.cx, dy = sy - last3.cy, d = screenToBoard(dx, dy);
        var spot = [t[0] + d[0], t[1] + d[1]];
        var cam2 = Object.assign({}, last3, { scale: last3.scale * nz / zoom });
        var d2 = screenToBoard(dx, dy, cam2);
        target = [spot[0] - d2[0], spot[1] - d2[1]];
      }
      zoom = nz; redraw();
    }
    function turn(dy, dt) { yaw += dy; tilt = Math.max(0, Math.min(88, tilt + dt)); redraw(); }
    function svgXY(e) { var b = svg.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }

    var pts = new Map(), last = null, pinch = 0, mid = null, mode = 'turn';
    svg.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    svg.addEventListener('pointerdown', function (e) {
      pts.set(e.pointerId, [e.clientX, e.clientY]); dragged = false;
      if (pts.size === 1) { last = [e.clientX, e.clientY]; mode = (e.button === 2 || e.button === 1 || e.shiftKey || e.ctrlKey) ? 'pan' : 'turn'; }
      if (pts.size === 2) { var v = Array.from(pts.values()); pinch = Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]); mid = [(v[0][0] + v[1][0]) / 2, (v[0][1] + v[1][1]) / 2]; }
      try { svg.setPointerCapture(e.pointerId); } catch (x) { }
      try { svg.focus({ preventScroll: true }); } catch (x) { }
    });
    svg.addEventListener('pointermove', function (e) {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        var v = Array.from(pts.values()), d = Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]);
        var m = [(v[0][0] + v[1][0]) / 2, (v[0][1] + v[1][1]) / 2], b = svg.getBoundingClientRect();
        if (mid) pan(m[0] - mid[0], m[1] - mid[1]);
        if (pinch > 0) zoomAt(d / pinch, m[0] - b.left, m[1] - b.top);
        pinch = d; mid = m; dragged = true; return;
      }
      if (!last) return;
      var dx = e.clientX - last[0], dy = e.clientY - last[1];
      if (Math.abs(dx) + Math.abs(dy) > 2) dragged = true;
      if (mode === 'pan') pan(dx, dy); else turn(dx * 0.4, dy * 0.3);
      last = [e.clientX, e.clientY];
    });
    var end = function (e) { pts.delete(e.pointerId); if (pts.size === 0) last = null; if (pts.size < 2) { pinch = 0; mid = null; } if (pts.size === 1) last = Array.from(pts.values())[0]; };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var p = svgXY(e);
      if (e.shiftKey) { turn(e.deltaY > 0 ? 5 : -5, 0); return; }
      zoomAt(Math.pow(1.0015, -e.deltaY * (e.deltaMode === 1 ? 30 : 1)), p[0], p[1]);
    }, { passive: false });
    svg.addEventListener('dblclick', function (e) {
      var hit = document.elementFromPoint(e.clientX, e.clientY), g = hit && hit.closest && hit.closest('[data-id]');
      if (g) { var p = svgXY(e); zoomAt(2.5, p[0], p[1]); } else reset();
    });
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('aria-label', '3-D board view. Drag to turn, right-drag or Shift-drag to move, scroll to zoom. Arrow keys turn, Shift and arrows or W A S D move, plus and minus zoom, T looks straight down.');
    function key(e) {
      if (!on || e.ctrlKey || e.metaKey || e.altKey) return false;
      var k = e.key, step = 60;
      if (e.shiftKey && /^Arrow/.test(k)) {
        var mv = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[k];
        pan(mv[0], mv[1]); return true;
      }
      var mv2 = { w: [0, step], a: [step, 0], s: [0, -step], d: [-step, 0] }[k.toLowerCase()];
      if (mv2 && k.length === 1) { pan(mv2[0], mv2[1]); return true; }
      if (k === 'ArrowLeft') { turn(-8, 0); return true; }
      if (k === 'ArrowRight') { turn(8, 0); return true; }
      if (k === 'ArrowUp') { turn(0, -6); return true; }
      if (k === 'ArrowDown') { turn(0, 6); return true; }
      if (k === 'PageUp') { zoomAt(1.25); return true; }
      if (k === 'PageDown') { zoomAt(0.8); return true; }
      if (k === 't' || k === 'T') { topView(); return true; }
      return false;
    }
    function topView() { tilt = 0; yaw = 0; redraw(); }
    function reset() { yaw = -20; tilt = 50; zoom = 1; target = null; redraw(); }
    function focus(id) {
      var st = o.state(), c = (st.comps || []).filter(function (x) { return x.componentId === id; })[0];
      if (!c || c.positionX == null) return;
      target = [(st.mirror ? 1 - c.positionX : c.positionX) * 1000, c.positionY * 1000];
      var size = Math.max(c.width || 0.02, c.height || 0.02) * 1000;
      zoom = Math.max(zoom, Math.min(ZMAX, Math.max(2, 120 / Math.max(size, 4))));
      redraw();
    }
    return {
      show: function () { on = true; svg.style.display = ''; redrawNow(); },
      hide: function () { on = false; svg.style.display = 'none'; },
      redraw: redraw, redrawNow: redrawNow, reset: reset, key: key, turn: turn, pan: pan, topView: topView, focus: focus,
      zoomBy: function (f) { zoomAt(f); },
      isOn: function () { return on; }
    };
  }

  return { create: create, poseFromHomography: poseFromHomography, orbit: orbit, kindOf: kindOf, rectForPhoto: rectForPhoto, boardMm: boardMm, orbitView: orbitView };
})();
