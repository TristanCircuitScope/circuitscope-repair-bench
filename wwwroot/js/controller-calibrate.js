(function () {
  'use strict';
  var CFG = window.CT_CFG || {};
  var $ = function (id) { return document.getElementById(id); };
  var card = $('calCard'); if (!card) return;
  var HID_OK = 'hid' in navigator;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function hx(n, w) { return ('0000000' + (n >>> 0).toString(16).toUpperCase()).slice(-(w || 8)); }
  function bytesHex(a) { return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function hexBytes(s) { var o = []; s = String(s || '').replace(/[^0-9a-f]/gi, ''); for (var i = 0; i + 1 < s.length; i += 2) o.push(parseInt(s.substr(i, 2), 16)); return o; }
  function withTimeout(p, ms, what) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error((what || 'The controller') + ' didn\'t answer')); }, ms);
      p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }

  var PS = { '05c4': { key: 'ds4', name: 'DualShock 4 (first version)' }, '09cc': { key: 'ds4', name: 'DualShock 4 (second version)' },
             '0ce6': { key: 'ds5', name: 'DualSense' }, '0df2': { key: 'edge', name: 'DualSense Edge' },
             '0e45': { key: 'vr2', name: 'PS VR2 Sense controller (left)', one: true }, '0e46': { key: 'vr2', name: 'PS VR2 Sense controller (right)', one: true } };
  var NS = { '2006': { key: 'jcl', name: 'Joy-Con (L)', sticks: [0] }, '2007': { key: 'jcr', name: 'Joy-Con (R)', sticks: [1] },
             '2009': { key: 'pro', name: 'Switch Pro Controller', sticks: [0, 1] } };
  var VENDOR_HELP = {
    '046d': ['Logitech', 'Logitech G HUB → choose the wheel → the pedal and wheel settings (older models: Logitech Gaming Software).'],
    '044f': ['Thrustmaster', 'the Thrustmaster Control Panel, installed with the Thrustmaster driver (Windows: Game Controllers → Properties).'],
    '0eb7': ['Fanatec', 'the Fanatec App / FanaLab — pedal calibration and the wheel\'s tuning menu.'],
    '346e': ['Moza', 'MOZA Pit House → Pedals / Wheel base → calibration.'],
    '06a3': ['Saitek / Logitech', 'Logitech G HUB, or the Windows Game Controllers calibration below.'],
    '231d': ['VKB', 'VKB\'s VKBDevCfg tool → calibration.'],
    '3344': ['Virpil', 'Virpil\'s VPC Configuration Tool → calibration.'],
    '2dc8': ['8BitDo', '8BitDo\'s Ultimate Software; some models also have a button combination for stick calibration in their manual.'],
  };
  function family(S) {
    if (!S) return null;
    var i = window.CT_API.ids(S.id);
    if (!i.v) { var mv = /vendor:\s*([0-9a-f]{4})/i.exec(S.id || ''); if (mv) i = { v: mv[1].toLowerCase(), p: '' }; }
    if (i.v === '054c' && PS[i.p]) return { kind: 'ps', model: PS[i.p], pid: parseInt(i.p, 16) };
    if (i.v === '057e' && NS[i.p]) return { kind: 'ns', model: NS[i.p], pid: parseInt(i.p, 16) };
    if (i.v === '057e' && (i.p === '200e' || /joy-?con/i.test(S.id))) return { kind: 'ns-pair' };
    return { kind: 'other', vendor: i.v };
  }

  function verdict(S, fam) {
    if (fam && fam.kind === 'ps' && fam.model.key === 'vr2') return '<p class="ct-help" style="margin:0;">Browsers can\'t run the stick tests on VR2 Sense controllers. If the stick drifts in games, calibrate it below — the live view shows where the stick rests.</p>';
    if (S.picked) return '<p class="ct-help" style="margin:0;"><i class="fas fa-circle-info"></i> Connect the controller and run the <b>drift</b> and <b>stick movement</b> tests to see whether it needs calibrating.</p>';
    var canCal = fam && (fam.kind === 'ps' || fam.kind === 'ns' || fam.kind === 'ns-pair');
    if (S.wii) return '<p class="ct-help" style="margin:0;">The Wii Remote has no sticks to calibrate. The Nunchuk re-centres its stick every time it\'s plugged in — leave the stick alone while you plug it in.</p>';
    if (S.type !== 'gamepad') return '';
    var d = S.drift || [], c = S.circ || [];
    if (!d[0] && !d[1] && !c[0] && !c[1]) return '<p class="ct-help" style="margin:0;"><i class="fas fa-circle-info"></i> Run the <b>drift</b> and <b>stick movement</b> tests above first — they show whether calibrating will help.</p>';
    var out = [];
    ['Left', 'Right'].forEach(function (nm, s) {
      var dd = d[s], cc = c[s];
      if (dd) {
        if (dd.max > 0.25) out.push(['bad', nm + ' stick rests at ' + dd.max.toFixed(2) + ' — too far off for calibration to fix well. The stick module (or its potentiometers) is probably worn or dirty: clean it with contact cleaner or replace it.']);
        else if (dd.max > 0.06) out.push(['warn', nm + ' stick drifts a little (rests at ' + dd.max.toFixed(2) + '). ' + (canCal ? 'A centre calibration should fix this.' : 'This controller can\'t be calibrated — clean or replace the stick if it bothers you.')]);
        else out.push(['ok', nm + ' stick centres properly.']);
      }
      if (cc) {
        if (cc.covered < 70) out.push(['', nm + ' stick: go all the way round slowly in the stick-movement test to measure its range.']);
        else if (cc.err > 15 || cc.shortSpots > 4) out.push(['warn', nm + ' stick doesn\'t reach the edge evenly (' + cc.err + '% off). ' + (canCal ? 'A range calibration can help; if it doesn\'t, the stick is worn.' : 'This usually means a worn stick module.')]);
        else out.push(['ok', nm + ' stick reaches the edge evenly.']);
      }
    });
    return '<ul class="cal-v">' + out.map(function (o) { return '<li class="' + o[0] + '">' + esc(o[1]) + '</li>'; }).join('') + '</ul>';
  }

  function otherHelp(S, fam) {
    var vh = VENDOR_HELP[fam.vendor];
    var parts = [];
    if (S.type === 'gamepad' && (fam.vendor === '045e' || S.brand === 'xbox') && !vh)
      parts.push('<p class="ct-help" style="margin:0 0 0.4rem;"><b>Xbox controllers can\'t be calibrated</b> — neither the controller nor the Xbox Accessories app keeps a stick calibration you can change. Small drift is usually dirt in the stick\'s potentiometers (contact cleaner helps); larger drift means replacing the stick module.</p>');
    else if (S.type === 'gamepad' && S.brand === 'ps')
      parts.push('<p class="ct-help" style="margin:0 0 0.4rem;">Only <b>original</b> DualShock 4, DualSense and DualSense Edge controllers can be calibrated here. This one wasn\'t recognised as one of those (it may be a third-party or clone controller) — check the maker\'s own software.</p>');
    else if (S.type === 'gamepad' && S.brand === 'nin')
      parts.push('<p class="ct-help" style="margin:0 0 0.4rem;">Only <b>original</b> Switch Pro Controllers and Joy-Con can be calibrated here. Third-party Switch controllers keep their own calibration — check the maker\'s instructions.</p>');
    else if (S.type === 'gamepad')
      parts.push('<p class="ct-help" style="margin:0 0 0.4rem;">This controller can\'t be calibrated from a browser.</p>');
    if (vh) parts.push('<p class="ct-help" style="margin:0 0 0.4rem;"><b>' + esc(vh[0]) + ':</b> calibrate with ' + esc(vh[1]) + '</p>');
    if (S.type === 'wheel' || S.type === 'flight' || (S.type !== 'gamepad' && vh))
      parts.push('<p class="ct-help" style="margin:0 0 0.4rem;"><b>Windows:</b> press <kbd>Win</kbd>+<kbd>R</kbd>, type <code>joy.cpl</code>, choose the device → <b>Properties</b> → <b>Settings</b> → <b>Calibrate</b> (only shown when the device\'s driver supports it). Then come back and test again here.</p>');
    if (S.type === 'guitar' || S.type === 'drums' || S.type === 'dance' || S.type === 'buzz' || S.type === 'arcade')
      parts.push('<p class="ct-help" style="margin:0 0 0.4rem;">These are mostly buttons, so there\'s nothing to calibrate on the controller itself — games adjust things like the whammy bar, tilt and timing in their own settings.</p>');
    return parts.join('');
  }

  var STORE = 'cs-calib-backups';
  function listBackups() { try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch (e) { return []; } }
  function keepBackup(b) { try { var l = listBackups(); l.unshift(b); localStorage.setItem(STORE, JSON.stringify(l.slice(0, 20))); } catch (e) { } }
  function download(name, obj) {
    var blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  function saveToLog(b, summary) {
    var tok = document.querySelector('input[name="__RequestVerificationToken"]');
    if (!CFG.canLog || !tok) return Promise.resolve(null);
    return fetch('/tools/log', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', 'RequestVerificationToken': tok.value },
      body: JSON.stringify({ tool: 'controller', deviceName: b.model + (b.id ? ' ' + b.id : ''), summary: summary, data: JSON.stringify({ kind: 'calibration-backup', backup: b }) })
    }).then(function (r) { return r.json(); }).catch(function () { return null; });
  }
  function backupName(b) { return 'calibration-' + b.model.replace(/[^a-z0-9]+/gi, '-').toLowerCase() + (b.id ? '-' + String(b.id).replace(/[^a-z0-9]+/gi, '') : '') + '-' + b.date.slice(0, 10) + '.json'; }
  function pickBackup(kind, onPick) {
    var mine = listBackups().filter(function (b) { return b.kind === kind; });
    var box = document.createElement('div'); box.className = 'cal-pick';
    box.innerHTML = '<b class="ct-lbl">Put back a backup</b>' +
      (mine.length ? mine.map(function (b, i) { return '<button type="button" class="btn btn-sm btn-outline-secondary" data-b="' + i + '">' + esc(b.model + (b.id ? ' · ' + b.id : '') + ' · ' + new Date(b.date).toLocaleString()) + '</button>'; }).join('') : '<div class="ct-help">No backups saved in this browser yet.</div>') +
      '<label class="ct-help" style="display:block;margin-top:0.35rem;">Or choose a backup file: <input type="file" accept=".json,application/json" data-f /></label>';
    box.addEventListener('click', function (e) { var t = e.target.closest('[data-b]'); if (t) onPick(mine[+t.getAttribute('data-b')]); });
    box.querySelector('[data-f]').addEventListener('change', function () {
      var f = this.files && this.files[0]; if (!f) return;
      f.text().then(function (t) { var b = JSON.parse(t); if (b && b.backup) b = b.backup; if (!b || b.kind !== kind) throw new Error('not a backup for this kind of controller'); onPick(b); })
        .catch(function (e) { alert('That file couldn\'t be used: ' + (e && e.message || e)); });
    });
    return box;
  }

  function reportBytes(dev, kind, id) {
    var n = 0;
    (dev.collections || []).forEach(function (c) {
      (c[kind] || []).forEach(function (r) { if (r.reportId === id) (r.items || []).forEach(function (it) { n += (it.reportCount || 0) * (it.reportSize || 8) / 8; }); });
    });
    return n;
  }
  function padded(dev, kind, id, arr) { var n = Math.max(arr.length, reportBytes(dev, kind, id)); var out = new Uint8Array(n); out.set(arr.slice(0, n)); return out; }
  function hasReport(dev, kind, id) { return reportBytes(dev, kind, id) > 0; }

  function PlayStation(dev, model) { this.dev = dev; this.m = model; this.k = model.key; this.usb = null; this.sticks = [[128, 128], [128, 128]]; var me = this;
    this.one = !!model.one;
    dev.addEventListener('inputreport', function (e) {
      var d = e.data;
      if (me.k === 'vr2') { if (e.reportId === 0x31) me.usb = false; else if (d.byteLength >= 4) { me.usb = true; me.sticks = [[d.getUint8(0), d.getUint8(1)], [128, 128]]; } return; }
      if (e.reportId === 0x01 && d.byteLength >= 60) { me.usb = true; me.sticks = [[d.getUint8(0), d.getUint8(1)], [d.getUint8(2), d.getUint8(3)]]; }
      else if (e.reportId !== 0x01) me.usb = false;
    });
  }
  PlayStation.prototype.send = function (id, arr) { return this.dev.sendFeatureReport(id, padded(this.dev, 'featureReports', id, arr)); };
  PlayStation.prototype.recv = function (id, ms) { return withTimeout(this.dev.receiveFeatureReport(id), ms || 3000); };
  PlayStation.prototype.info = async function () {
    var r = { genuine: true, problems: [] };
    if (this.k === 'ds4') {
      var v = await this.recv(0xa3);
      if (v.byteLength !== 49 || v.getUint8(0) !== 0xa3) r.genuine = false;
      try { if (r.genuine) await this.recv(0x81, 1000); } catch (e) { r.genuine = false; }
      if (v.byteLength >= 0x25) {
        var minor = v.getUint16(0x23, true), a = minor >> 8;
        r.board = a === 0x31 ? 'JDM-001' : a === 0x43 ? 'JDM-011' : a === 0x54 ? 'JDM-030' : (a >= 0x64 && a <= 0x74) ? 'JDM-040' : ((a > 0x80 && a < 0x84) || a === 0x93) ? 'JDM-020' : (a === 0xa4 || a === 0x90 || a === 0xa0) ? 'JDM-050' : a === 0xb4 ? 'JDM-055' : null;
        r.firmware = new TextDecoder().decode(v.buffer.slice(1, 0x20)).replace(/\0/g, ' ').replace(/\s+/g, ' ').trim();
      }
      if (r.genuine) { try { var bd = await this.recv(0x12); r.id = Array.prototype.slice.call(new Uint8Array(bd.buffer, 1, 6)).reverse().map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join(':'); } catch (e) { } }
    } else {
      var w = await this.recv(0x20);
      if (w.byteLength !== 64 || w.getUint8(0) !== 0x20) { r.genuine = false; return r; }
      var date = new TextDecoder().decode(w.buffer.slice(1, 12)), time = new TextDecoder().decode(w.buffer.slice(12, 20));
      r.firmware = (date + ' ' + time).trim();
      var year = parseInt(date.trim().slice(-4), 10);
      if (year > new Date().getFullYear()) r.genuine = false;
      if (/ 2020| 2021/.test(date)) r.problems.push('old-firmware');
      if (this.k === 'ds5') { var hw = w.getUint32(24, true), b = (hw >> 8) & 0xff; r.board = { 3: 'BDM-010', 4: 'BDM-020', 5: 'BDM-030', 6: 'BDM-040', 7: 'BDM-050', 8: 'BDM-050', 9: 'BDM-060R', 0x11: 'BDM-060M', 0x13: 'BDM-060X' }[b] || null; }
      try { r.finetune = await this.readFinetune(); if (!r.finetune) r.genuine = false; } catch (e) { r.genuine = false; }
      try { await this.send(0x80, [1, 19]); var s = await this.recv(0x81); if (s.getUint8(1) === 1 && s.getUint8(2) === 19 && s.getUint8(3) === 2) r.id = new TextDecoder().decode(s.buffer.slice(4, 21)).replace(/\0/g, '').trim(); } catch (e) { }
    }
    return r;
  };
  PlayStation.prototype.nv = async function () {
    if (this.k === 'ds4') { await this.send(0x08, [0xff, 0, 12]); var a = await this.recv(0x11); var c = a.getUint8(1); return c === 1 ? 'locked' : c === 0 ? 'unlocked' : 'unknown'; }
    await this.send(0x80, [3, 3]); var b = await this.recv(0x81); var v = b.getUint32(1, false);
    return v === 0x03030201 ? 'locked' : v === 0x03030200 ? 'unlocked' : v === 0x15010100 ? 'restart' : 'unknown';
  };
  PlayStation.prototype.lock = async function () { if (this.k === 'ds4') await this.send(0xa0, [10, 1, 0]); else { await this.send(0x80, [3, 1]); await this.recv(0x81); } };
  PlayStation.prototype.unlock = async function () { if (this.k === 'ds4') await this.send(0xa0, [10, 2, 0x3e, 0x71, 0x7f, 0x89]); else { await this.send(0x80, [3, 2, 101, 50, 64, 12]); await this.recv(0x81); } };
  PlayStation.prototype.saveForGood = async function () { await this.unlock(); await sleep(50); await this.lock(); };
  PlayStation.prototype.restart = async function () { try { if (this.k === 'ds4') await this.send(0xa0, [4, 1, 0]); else await this.send(0x80, [1, 1]); } catch (e) { } };
  PlayStation.prototype.readFinetune = async function () {
    if (this.k === 'ds4') return null;
    await this.send(0x80, [12, this.k === 'edge' ? 4 : 2]); await sleep(100);
    var d = await this.recv(0x81);
    if (d.getUint8(0) !== 129 || d.getUint8(1) !== 12 || (d.getUint8(2) !== 2 && d.getUint8(2) !== 4) || d.getUint8(3) !== 2) return null;
    var out = []; for (var i = 0; i < 12; i++) out.push(d.getUint16(4 + i * 2, true)); return out;
  };
  PlayStation.prototype.writeFinetune = async function (vals) {
    var pkg = [12, 1]; vals.forEach(function (v) { pkg.push(v & 0xff, (v >> 8) & 0xff); });
    await this.send(0x80, pkg);
  };
  var DS4_CMD = { cb: [[1, 1, 1], 0x91010101, 0x920101ff], cs: [[3, 1, 1], 0x91010101, 0x920101ff], ce: [[2, 1, 1], 0x91010102, 0x92010101],
                  rb: [[1, 1, 2], 0x91010201, 0x920102ff], re: [[2, 1, 2], 0x91010202, 0x92010201] };
  var DS5_CMD = { cb: [[1, 1, 1], 0x83010101], cs: [[3, 1, 1], 0x83010101], ce: [[2, 1, 1], 0x83010102], rb: [[1, 1, 2], 0x83010201], re: [[2, 1, 2], 0x83010202] };
  var EDGE_END = { ce: [0x83010101, [0x83010103, 0x83010312]], re: [0x83010201, [0x83010203]] };
  PlayStation.prototype.step = async function (st) {
    if (this.k === 'ds4') {
      var c = DS4_CMD[st]; await this.send(0x90, c[0]); await sleep(200);
      var a = await this.recv(0x91), b = await this.recv(0x92);
      var x = a.byteLength >= 4 ? a.getUint32(0, false) : 0, y = b.byteLength >= 4 ? b.getUint32(0, false) : 0;
      if (x !== c[1] || y !== c[2]) throw new Error('the controller answered ' + hx(x) + ' / ' + hx(y));
      return;
    }
    if (this.k === 'edge' && EDGE_END[st]) {
      var e = EDGE_END[st], cmd = DS5_CMD[st][0];
      await this.send(0x82, cmd); var r1 = (await this.recv(0x83)).getUint32(0, false);
      if (r1 !== e[0]) throw new Error('the controller answered ' + hx(r1));
      await this.send(0x82, cmd); var r2 = (await this.recv(0x83)).getUint32(0, false);
      if (e[1].indexOf(r2) < 0) throw new Error('the controller answered ' + hx(r2));
      return;
    }
    var d = DS5_CMD[st]; await this.send(0x82, d[0]); await sleep(50);
    var r = (await this.recv(0x83)).getUint32(0, false);
    if (r !== d[1]) throw new Error('the controller answered ' + hx(r));
  };

  var NEUTRAL_RUMBLE = [0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40];
  var USER_CAL = 0x8010, USER_CAL_LEN = 22;
  function Switch(dev, model) {
    this.dev = dev; this.m = model; this.k = model.key; this.pkt = 0; this.wait = {}; this.raw = [[2048, 2048], [2048, 2048]]; var me = this;
    dev.addEventListener('inputreport', function (e) {
      var d = e.data;
      if ((e.reportId === 0x30 || e.reportId === 0x21) && d.byteLength >= 12) { me.raw = [me.unpack(d, 5), me.unpack(d, 8)]; }
      if (e.reportId === 0x21 && d.byteLength >= 14) { var w = me.wait[d.getUint8(13)]; if (w) { delete me.wait[d.getUint8(13)]; w(d); } }
    });
  }
  Switch.prototype.unpack = function (d, o) { var b0 = d.getUint8(o), b1 = d.getUint8(o + 1), b2 = d.getUint8(o + 2); return [b0 | ((b1 & 0x0f) << 8), (b1 >> 4) | (b2 << 4)]; };
  Switch.prototype.sub = async function (id, args, ms) {
    var me = this;
    for (var attempt = 0; attempt < 3; attempt++) {
      var reply = new Promise(function (res) { me.wait[id] = res; });
      var body = [me.pkt++ & 0x0f].concat(NEUTRAL_RUMBLE, [id], args || []);
      await me.dev.sendReport(0x01, padded(me.dev, 'outputReports', 0x01, body));
      try { return await withTimeout(reply, ms || 800); } catch (e) { delete me.wait[id]; if (attempt === 2) throw e; }
    }
  };
  Switch.prototype.init = async function () {
    if (hasReport(this.dev, 'outputReports', 0x80)) {
      for (var c of [0x02, 0x03, 0x02, 0x04]) { try { await this.dev.sendReport(0x80, padded(this.dev, 'outputReports', 0x80, [c])); } catch (e) { } await sleep(120); }
    }
    await this.sub(0x03, [0x30]);
    var info = await this.sub(0x02, []);
    var mac = []; for (var i = 18; i < 24 && i < info.byteLength; i++) mac.push(('0' + info.getUint8(i).toString(16)).slice(-2));
    return { firmware: info.getUint8(14) + '.' + ('0' + info.getUint8(15)).slice(-2), id: mac.join(':') };
  };
  function a32(a) { return [a & 0xff, (a >> 8) & 0xff, (a >> 16) & 0xff, (a >>> 24) & 0xff]; }
  Switch.prototype.read = async function (addr, len) {
    var out = [];
    while (len > 0) {
      var n = Math.min(len, 0x1d);
      var d = await this.sub(0x10, a32(addr).concat([n]));
      if (d.getUint8(12) !== 0x90 || d.getUint32(14, true) !== addr || d.getUint8(18) !== n) throw new Error('the controller sent back the wrong memory');
      for (var i = 0; i < n; i++) out.push(d.getUint8(19 + i));
      addr += n; len -= n;
    }
    return out;
  };
  Switch.prototype.writeRaw = async function (addr, bytes) {
    for (var o = 0; o < bytes.length; o += 0x1d) {
      var part = bytes.slice(o, o + 0x1d);
      var d = await this.sub(0x11, a32(addr + o).concat([part.length], part), 1500);
      if (d.getUint8(14) !== 0) throw new Error(d.getUint8(14) === 1 ? 'the controller\'s memory is write-protected' : 'the write failed (' + d.getUint8(14) + ')');
    }
  };
  Switch.prototype.writeChecked = async function (addr, bytes, progress, onSector) {
    progress('Writing…');
    await this.writeRaw(addr, bytes);
    var back = await this.read(addr, bytes.length);
    if (bytesHex(back) === bytesHex(bytes)) return 'direct';
    progress('Reading the whole calibration area first (0 %)…');
    var base = addr & ~0xfff, sector = [];
    for (var o = 0; o < 0x1000; o += 0x1d * 4) {
      sector = sector.concat(await this.read(base + o, Math.min(0x1d * 4, 0x1000 - o)));
      progress('Reading the whole calibration area first (' + Math.round(o / 0x1000 * 100) + ' %)…');
    }
    onSector(base, sector);
    var img = sector.slice(); for (var i = 0; i < bytes.length; i++) img[addr - base + i] = bytes[i];
    progress('Erasing the calibration area…');
    var er = await this.sub(0x12, a32(base), 3000);
    if (er.getUint8(14) !== 0) throw new Error('the erase failed (' + er.getUint8(14) + ')');
    for (var p = 0; p < 0x1000; p += 0x1d) {
      var chunk = img.slice(p, Math.min(p + 0x1d, 0x1000));
      if (chunk.some(function (b) { return b !== 0xff; })) await this.writeRaw(base + p, chunk);
      if (p % (0x1d * 16) === 0) progress('Writing it back (' + Math.round(p / 0x1000 * 100) + ' %)…');
    }
    back = await this.read(addr, bytes.length);
    if (bytesHex(back) !== bytesHex(bytes)) throw new Error('the new calibration didn\'t read back correctly');
    return 'erased';
  };
  function decodeCal(b, right) {
    if (!b || b.length < 9) return null;
    var v = [ ((b[1] << 8) & 0xf00) | b[0], (b[2] << 4) | (b[1] >> 4), ((b[4] << 8) & 0xf00) | b[3], (b[5] << 4) | (b[4] >> 4), ((b[7] << 8) & 0xf00) | b[6], (b[8] << 4) | (b[7] >> 4) ];
    return right ? { cx: v[0], cy: v[1], xMin: v[2], yMin: v[3], xMax: v[4], yMax: v[5] } : { xMax: v[0], yMax: v[1], cx: v[2], cy: v[3], xMin: v[4], yMin: v[5] };
  }
  function encodeCal(c, right) {
    var v = right ? [c.cx, c.cy, c.xMin, c.yMin, c.xMax, c.yMax] : [c.xMax, c.yMax, c.cx, c.cy, c.xMin, c.yMin], o = [];
    for (var i = 0; i < 6; i += 2) { var a = v[i] & 0xfff, b = v[i + 1] & 0xfff; o.push(a & 0xff, ((a >> 8) & 0x0f) | ((b & 0x0f) << 4), (b >> 4) & 0xff); }
    return o;
  }
  function calText(c) { return c ? 'centre ' + c.cx + ', ' + c.cy + ' · reach −' + c.xMin + '/+' + c.xMax + ' across, −' + c.yMin + '/+' + c.yMax + ' up/down' : 'none'; }

  function drawSticks(canvases, pts, reach) {
    canvases.forEach(function (cv, s) {
      if (!cv) return;
      var c = cv.getContext('2d'), W = cv.width, R = W / 2 - 8, col = getComputedStyle(document.body);
      c.clearRect(0, 0, W, W);
      c.strokeStyle = col.getPropertyValue('--border').trim() || '#ccc'; c.lineWidth = 2;
      c.beginPath(); c.arc(W / 2, W / 2, R, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.moveTo(W / 2, 8); c.lineTo(W / 2, W - 8); c.moveTo(8, W / 2); c.lineTo(W - 8, W / 2); c.stroke();
      if (reach && reach[s]) {
        c.fillStyle = 'rgba(22,163,74,.35)';
        reach[s].forEach(function (on, k) { if (!on) return; var a = k / reach[s].length * Math.PI * 2; c.beginPath(); c.arc(W / 2 + Math.cos(a) * R, W / 2 + Math.sin(a) * R, 4, 0, Math.PI * 2); c.fill(); });
      }
      var p = pts[s]; if (!p) return;
      c.fillStyle = col.getPropertyValue('--cs-primary').trim() || '#4361ee';
      c.beginPath(); c.arc(W / 2 + Math.max(-1, Math.min(1, p[0])) * R, W / 2 + Math.max(-1, Math.min(1, p[1])) * R, 7, 0, Math.PI * 2); c.fill();
    });
  }

  var lastKey = null, busy = false, session = null;
  function tick() {
    var S = window.CT_API && window.CT_API.state();
    if (!S && window.CT_API && window.CT_API.pick && !session) {
      var P = window.CT_API.pick();
      if (P) S = { id: P.id, type: P.type === 'vr2' ? 'gamepad' : P.type, brand: P.brand, drift: [], circ: [], picked: true, wii: P.type === 'wiimote' };
    }
    if (!S && session) return;
    card.hidden = !S;
    var slot = $(window.CT_API.state() ? 'calSlotMain' : 'calSlotStart');
    if (slot && card.parentNode !== slot) slot.appendChild(card);
    if (!S) { lastKey = null; return; }
    var fam = family(S);
    var key = (S.picked ? 'p' : '') + S.id + '|' + S.type + '|' + JSON.stringify(S.drift) + JSON.stringify(S.circ) + (S.wii ? 'w' : '');
    if (key === lastKey) return;
    lastKey = key;
    $('calVerdict').innerHTML = verdict(S, fam);
    if (busy || session) return;
    renderStart(S, fam);
  }
  setInterval(tick, 700);

  function warningHtml(kind) {
    var ps = kind === 'ps';
    return '<div class="cal-warn"><b><i class="fas fa-triangle-exclamation"></i> Before you calibrate</b><ul>' +
      '<li>This writes new settings to the controller. It\'s at your own risk — we can\'t accept responsibility for a controller that stops working properly.</li>' +
      '<li>Original ' + (ps ? 'Sony' : 'Nintendo') + ' controllers only. Clones and third-party controllers are refused.</li>' +
      '<li>Charge it first, ' + (ps ? 'connect it with a <b>USB cable</b>' : 'keep it close to the computer') + ', and don\'t disconnect it while it\'s working.</li>' +
      '<li><b>Back up the current calibration first</b> — you\'ll be able to put it back.' + (ps ? ' (The DualShock 4 doesn\'t let us read its calibration, so for it the safety net is that nothing is permanent until you press <b>Save to controller</b>.)' : '') + '</li>' +
      (ps ? '<li>The new calibration is temporary until you press <b>Save to controller</b> — restart the controller to go back.</li>' : '<li>On Switch controllers the new calibration is written straight into the controller\'s memory, so check the preview before you write it.</li>') +
      '<li>Calibration can\'t fix a worn or broken stick — if the drift test shows a big offset, the stick needs replacing.</li></ul>' +
      '<label class="ct-help"><input type="checkbox" id="calAgree" /> I\'ve read this and want to go ahead</label></div>';
  }

  function renderStart(S, fam) {
    var b = $('calBody');
    if (!fam || fam.kind === 'other') { b.innerHTML = otherHelp(S, fam || {}); return; }
    if (!CFG.member) { b.innerHTML = '<p class="ct-help" style="margin:0;"><a href="/account/login?returnUrl=%2Ftools%2Fcontroller">Sign in</a> or <a href="/account/register">create a free account</a> to calibrate this controller\'s sticks here.</p>'; return; }
    if (!HID_OK) { b.innerHTML = '<p class="ct-help" style="margin:0;">Calibrating needs <b>Chrome or Edge on a computer</b>.</p>'; return; }
    if (fam.kind === 'ns-pair') { b.innerHTML = '<p class="ct-help" style="margin:0;">Joy-Con are calibrated one at a time. Disconnect the pair, connect just one Joy-Con to this computer by Bluetooth, and press Connect when it appears in the tester.</p>'; return; }
    var name = fam.model.name;
    b.innerHTML = '<p class="ct-help" style="margin:0 0 0.5rem;">This <b>' + esc(name) + '</b> can be calibrated here: ' +
      (fam.kind === 'ps' ? 'the stick <b>centre</b> (fixes slight drift) and <b>range</b> (makes the stick reach the edge evenly), using the controller\'s own calibration.' : 'we measure the stick\'s centre and range and write them to the controller as its user calibration.') + '</p>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="calStart"><i class="fas fa-sliders"></i> Calibrate this controller…</button>' +
      '<div id="calWarn" hidden>' + warningHtml(fam.kind) +
      '<button type="button" class="btn btn-primary btn-sm" id="calConnect" disabled><i class="fas fa-link"></i> Connect to calibrate</button> <span class="ct-help" id="calMsg"></span></div>';
    $('calStart').addEventListener('click', function () { this.hidden = true; $('calWarn').hidden = false; });
    $('calAgree').addEventListener('change', function () { $('calConnect').disabled = !this.checked; });
    $('calConnect').addEventListener('click', function () { connect(fam); });
  }

  function say(t, cls) { var m = $('calMsg'); if (m) { m.className = 'ct-help ' + (cls || ''); m.innerHTML = t; } }
  function setResult(ok, text, extra) {
    var S = window.CT_API.state(); if (!S) return;
    S.calib = Object.assign({ ok: ok, text: text, at: new Date().toISOString(), serial: session && session.info && session.info.id || undefined }, extra || {});
    window.CT_API.refresh();
  }

  function connect(fam) {
    var filters = fam.kind === 'ps' ? [{ vendorId: 0x054c, productId: fam.pid }] : [{ vendorId: 0x057e, productId: fam.pid }];
    navigator.hid.requestDevice({ filters: filters }).then(function (devs) {
      var dev = devs && devs[0]; if (!dev) return;
      return (dev.opened ? Promise.resolve() : dev.open()).then(function () { return fam.kind === 'ps' ? startPs(dev, fam.model) : startNs(dev, fam.model); });
    }).catch(function (e) { busy = false; say('Couldn\'t connect: ' + esc(e && e.message || e), 'bad'); });
  }
  if (HID_OK) navigator.hid.addEventListener('disconnect', function (e) {
    if (session && session.dev === e.device) { session = null; busy = false; $('calBody').innerHTML = '<p class="ct-help bad" style="margin:0;"><i class="fas fa-plug-circle-xmark"></i> The controller was disconnected. If it was mid-calibration, connect it again and repeat the step (on PlayStation controllers nothing is kept until it\'s saved).</p>'; lastKey = null; }
  });

  function stepsHtml(list) { return '<ol class="cal-steps">' + list.map(function (s) { return '<li class="' + (s[1] || '') + '">' + s[0] + '</li>'; }).join('') + '</ol>'; }

  async function startPs(dev, model) {
    busy = true; var ps = new PlayStation(dev, model); session = { dev: dev, ps: ps };
    var b = $('calBody');
    b.innerHTML = '<p class="ct-help">Checking the controller…</p>';
    try {
      for (var w = 0; w < 15 && ps.usb === null; w++) await sleep(100);
      if (ps.usb !== true) throw new Error('it isn\'t connected by USB cable (or isn\'t sending anything) — plug it in with a USB cable and try again');
      var info = await ps.info();
      session.info = info;
      if (!info.genuine) throw new Error('this doesn\'t answer like an original Sony controller, so calibration is blocked to protect it');
      if (info.problems.indexOf('old-firmware') >= 0) throw new Error('its firmware is from 2020/2021. Update it first (connect it to a PS5, or use Sony\'s "Firmware updater for DualSense wireless controller" for Windows), then come back');
      var nv = await ps.nv();
      if (nv === 'restart') throw new Error('it\'s waiting for a restart after a save — unplug it, wait a few seconds, plug it back in and connect again');
      if (nv === 'unlocked') { await ps.lock(); nv = await ps.nv(); }
      session.nv = nv;
    } catch (e) {
      busy = false; session = null;
      b.innerHTML = '<p class="ct-help bad" style="margin:0;"><i class="fas fa-ban"></i> Can\'t calibrate: ' + esc(e.message || e) + '.</p>';
      setResult(false, 'Calibration not possible: ' + (e.message || e));
      return;
    }
    busy = false;
    renderPs();
  }

  function psBackupObj() {
    var s = session, i = s.info;
    return { kind: 'playstation', model: s.ps.m.name, controller: s.ps.k, id: i.id || null, board: i.board || null, firmware: i.firmware || null,
             finetune: i.finetune || null, date: new Date().toISOString(), note: i.finetune ? 'Stick calibration values (finetune) read from the controller.' : 'The DualShock 4 doesn\'t let us read its calibration — this records the controller only.' };
  }

  function renderPs(note) {
    var s = session, ps = s.ps, i = s.info, b = $('calBody');
    var canBackup = !!i.finetune, backedUp = !!s.backup;
    var ready = backedUp || (!canBackup && s.ackNoBackup);
    b.innerHTML =
      '<div class="cal-info"><span><b>' + esc(ps.m.name) + '</b>' + (i.board ? ' · board ' + esc(i.board) : '') + '</span>' + (i.id ? '<span>' + esc(i.id) + '</span>' : '') +
      '<span class="ok"><i class="fas fa-circle-check"></i> Original controller</span><span>Mode: ' + (s.saved ? 'saved' : 'temporary until saved') + '</span></div>' +
      (note ? '<div class="cal-note">' + note + '</div>' : '') +
      stepsHtml([
        ['<b>Back up</b> the current calibration. ' + (canBackup ? '<button type="button" class="btn btn-sm ' + (backedUp ? 'btn-outline-secondary' : 'btn-primary') + '" id="calBackup"><i class="fas fa-floppy-disk"></i> ' + (backedUp ? 'Back up again' : 'Back up now') + '</button>' +
          (backedUp ? ' <span class="ok"><i class="fas fa-check"></i> Saved' + (s.backupWhere ? ' (' + esc(s.backupWhere) + ')' : '') + '</span>' : '')
          : '<span class="ct-help">The DualShock 4 doesn\'t let us read its calibration, so there\'s nothing to back up. Nothing is permanent until you press Save.</span> <label class="ct-help"><input type="checkbox" id="calAck" ' + (s.ackNoBackup ? 'checked' : '') + ' /> OK, carry on without a backup</label>'), backedUp || s.ackNoBackup ? 'done' : ''],
        ['<b>Centre calibration</b> — fixes slight drift. <button type="button" class="btn btn-sm btn-secondary" id="calCentre" ' + (ready ? '' : 'disabled') + '><i class="fas fa-crosshairs"></i> Start</button>' + (s.centreDone ? ' <span class="ok"><i class="fas fa-check"></i> Done</span>' : ''), s.centreDone ? 'done' : ''],
        ['<b>Range calibration</b> — makes the sticks reach the edge evenly. <button type="button" class="btn btn-sm btn-secondary" id="calRange" ' + (ready ? '' : 'disabled') + '><i class="fas fa-circle-notch"></i> Start</button>' + (s.rangeDone ? ' <span class="ok"><i class="fas fa-check"></i> Done</span>' : ''), s.rangeDone ? 'done' : ''],
        [ps.one ? '<b>Check it</b> in a game — browsers can\'t run the stick tests on VR2 Sense controllers.' : '<b>Check it</b> with the drift and stick-movement tests above (they read the new calibration straight away).', ''],
        ['<b>Keep it or undo it.</b> ' + (ps.k === 'edge'
          ? '<span class="ct-help">The DualSense Edge stores calibration inside its swappable stick modules, which can\'t be saved from a browser, so this calibration lasts until the controller restarts.</span>'
          : '<button type="button" class="btn btn-sm btn-success" id="calSave" ' + (s.centreDone || s.rangeDone || s.restored ? '' : 'disabled') + '><i class="fas fa-download"></i> Save to controller</button>') +
          ' <button type="button" class="btn btn-sm btn-outline-secondary" id="calUndo"><i class="fas fa-rotate-left"></i> Undo — restart the controller</button>', s.saved ? 'done' : ''],
      ]) +
      (canBackup ? '<div id="calRestoreBox"></div>' : '') +
      '<div class="ct-help" id="calMsg" aria-live="polite"></div><div id="calStage"></div>';
    var bk = $('calBackup'); if (bk) bk.addEventListener('click', psBackup);
    var ack = $('calAck'); if (ack) ack.addEventListener('change', function () { s.ackNoBackup = this.checked; renderPs(); });
    $('calCentre').addEventListener('click', psCentre);
    $('calRange').addEventListener('click', psRange);
    var sv = $('calSave'); if (sv) sv.addEventListener('click', psSave);
    $('calUndo').addEventListener('click', async function () { if (!confirm('Restart the controller? Anything not saved is undone, and it disconnects for a moment.')) return; await ps.restart(); setResult(true, 'Calibration undone (controller restarted)'); });
    if (canBackup) $('calRestoreBox').appendChild(pickBackup('playstation', psRestore));
  }

  async function psBackup() {
    var s = session;
    try {
      s.info.finetune = await s.ps.readFinetune() || s.info.finetune;
      var bk = psBackupObj(); s.backup = bk; keepBackup(bk); download(backupName(bk), bk);
      var where = ['downloaded', 'kept in this browser'];
      var r = await saveToLog(bk, 'Calibration backup — ' + bk.model + (bk.id ? ' ' + bk.id : ''));
      if (r && r.ok) where.push('saved to your repair log');
      s.backupWhere = where.join(', ');
      renderPs();
    } catch (e) { say('Couldn\'t read the calibration: ' + esc(e.message || e), 'bad'); }
  }

  async function psRestore(bk) {
    var s = session;
    if (!bk.finetune || bk.finetune.length !== 12) { alert('That backup has no calibration values in it.'); return; }
    if (bk.controller !== s.ps.k) { alert('That backup is from a ' + bk.model + ', not this controller type.'); return; }
    if (bk.id && s.info.id && bk.id !== s.info.id && !confirm('That backup came from a different controller (' + bk.id + '). Put it on this one anyway?')) return;
    if (!confirm('Put back the calibration from ' + new Date(bk.date).toLocaleString() + '? It\'s temporary until you press Save to controller.')) return;
    try {
      await s.ps.writeFinetune(bk.finetune); await sleep(150);
      var now = await s.ps.readFinetune();
      if (!now || now.join() !== bk.finetune.join()) throw new Error('the controller didn\'t take the values');
      s.restored = true; s.info.finetune = now;
      setResult(true, 'Calibration backup put back (temporary until saved)', { controller: s.ps.m.name });
      renderPs('<i class="fas fa-check ok"></i> Backup put back. Test the sticks, then <b>Save to controller</b> to keep it.');
    } catch (e) { say('Couldn\'t put the backup back: ' + esc(e.message || e), 'bad'); }
  }

  var CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  async function psCentre() {
    var s = session, st = $('calStage'); busy = true;
    var i = 0, failed = false;
    try { await s.ps.step('cb'); } catch (e) { busy = false; say('Couldn\'t start: ' + esc(e.message || e), 'bad'); return; }
    function show() {
      st.innerHTML = '<div class="cal-wiz"><b>Centre calibration — ' + (i + 1) + ' of 4</b><p>Push <b>' + (s.ps.one ? 'the stick' : 'both sticks') + '</b> to the <b>' + CORNERS[i] + '</b> corner, then let go. When they\'ve sprung back to the middle, press Continue.</p>' +
        '<p class="ct-help">Don\'t disconnect the controller until this finishes.</p><button type="button" class="btn btn-primary btn-sm" id="calNext">Continue</button></div>';
      $('calNext').addEventListener('click', next);
    }
    async function next() {
      $('calNext').disabled = true;
      try {
        await s.ps.step('cs'); i++;
        if (i < 4) { show(); return; }
        st.innerHTML = '<p class="ct-help">Storing the calibration…</p>';
        await sleep(300);
        await s.ps.step('ce');
        s.centreDone = true; busy = false;
        setResult(true, 'Sticks centre-calibrated (temporary until saved)', { controller: s.ps.m.name });
        renderPs('<i class="fas fa-check ok"></i> Centre calibration done.' + (s.ps.one ? '' : ' Run the drift test above to check it.'));
      } catch (e) { busy = false; failed = true; st.innerHTML = '<p class="ct-help bad">Calibration failed: ' + esc(e.message || e) + '. Nothing has been saved — restart the controller and try again.</p>'; }
    }
    show();
  }

  async function psRange() {
    var s = session, st = $('calStage'); busy = true;
    try { await s.ps.step('rb'); } catch (e) { busy = false; say('Couldn\'t start: ' + esc(e.message || e), 'bad'); return; }
    var reach = [new Array(48).fill(0), new Array(48).fill(0)], started = Date.now(), raf = 0;
    st.innerHTML = '<div class="cal-wiz"><b>Range calibration</b><p>Slowly rotate <b>' + (s.ps.one ? 'the stick' : 'both sticks') + '</b> round the edge — at least twice one way and twice the other way.</p>' +
      '<div class="cal-sticks"><canvas id="calL" width="160" height="160"></canvas>' + (s.ps.one ? '' : '<canvas id="calR" width="160" height="160"></canvas>') + '</div>' +
      '<p class="ct-help" id="calProg">Keep rotating…</p><button type="button" class="btn btn-primary btn-sm" id="calDone" disabled>Done</button></div>';
    function loop() {
      var pts = s.ps.sticks.map(function (p) { return [(p[0] - 128) / 127, (p[1] - 128) / 127]; });
      pts.forEach(function (p, k) { var m = Math.hypot(p[0], p[1]); if (m > 0.6) reach[k][Math.floor(((Math.atan2(p[1], p[0]) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * 48) % 48] = 1; });
      drawSticks([$('calL'), $('calR')], pts, reach);
      var n0 = reach[0].reduce(function (a, b) { return a + b; }, 0), n1 = reach[1].reduce(function (a, b) { return a + b; }, 0);
      var cov = Math.round(s.ps.one ? n0 / 48 * 100 : (n0 + n1) / 96 * 100);
      var secs = Math.max(0, 15 - Math.floor((Date.now() - started) / 1000));
      var p = $('calProg'); if (p) p.textContent = 'Covered ' + cov + '% of the edge' + (secs > 0 && cov < 95 ? ' · Done unlocks in ' + secs + ' s (or when you\'ve gone all the way round)' : '');
      var d = $('calDone'); if (d) d.disabled = !(cov >= 95 || secs === 0);
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);
    $('calDone').addEventListener('click', async function () {
      cancelAnimationFrame(raf); this.disabled = true;
      try {
        await s.ps.step('re');
        s.rangeDone = true; busy = false;
        setResult(true, 'Stick range calibrated (temporary until saved)', { controller: s.ps.m.name });
        renderPs('<i class="fas fa-check ok"></i> Range calibration done.' + (s.ps.one ? '' : ' Try the stick-movement test above.'));
      } catch (e) { busy = false; st.innerHTML = '<p class="ct-help bad">Calibration failed: ' + esc(e.message || e) + '. Nothing has been saved — restart the controller and try again.</p>'; }
    });
  }

  async function psSave() {
    var s = session;
    if (!confirm('Save the new calibration into the controller? It will replace what\'s stored now' + (s.backup ? ' (you have a backup).' : '.') + ' Keep the cable plugged in.')) return;
    try {
      await s.ps.saveForGood();
      s.saved = true;
      var nv = 'locked'; try { nv = await s.ps.nv(); } catch (e) { }
      setResult(true, 'Stick calibration saved to the controller', { controller: s.ps.m.name, finetune: await s.ps.readFinetune().catch(function () { return null; }) });
      renderPs('<i class="fas fa-check ok"></i> Saved to the controller.' + (nv === 'restart' ? ' Unplug it and plug it back in to finish.' : ''));
    } catch (e) { say('Saving failed: ' + esc(e.message || e) + '. The old calibration is still stored.', 'bad'); }
  }

  async function startNs(dev, model) {
    busy = true; var sw = new Switch(dev, model); session = { dev: dev, sw: sw };
    var b = $('calBody'); b.innerHTML = '<p class="ct-help">Checking the controller…</p>';
    try {
      var info = await sw.init();
      var factory = await sw.read(0x603d, 18);
      if (factory.every(function (x) { return x === 0xff; }) || factory.every(function (x) { return x === 0; })) throw new Error('it has no factory calibration — it doesn\'t look like an original Nintendo controller');
      var user = await sw.read(USER_CAL, USER_CAL_LEN);
      session.info = { firmware: info.firmware, id: info.id, factory: factory, user: user };
    } catch (e) {
      busy = false; session = null;
      b.innerHTML = '<p class="ct-help bad" style="margin:0;"><i class="fas fa-ban"></i> Can\'t calibrate: ' + esc(e.message || e) + '.</p>';
      setResult(false, 'Calibration not possible: ' + (e.message || e));
      return;
    }
    busy = false; renderNs();
  }
  function nsCurrent(s, stick) {
    var u = s.info.user, f = s.info.factory, o = stick === 0 ? 0 : 11;
    if (u[o] === 0xb2 && u[o + 1] === 0xa1) return { from: 'user', cal: decodeCal(u.slice(o + 2, o + 11), stick === 1) };
    return { from: 'factory', cal: decodeCal(f.slice(stick === 0 ? 0 : 9, stick === 0 ? 9 : 18), stick === 1) };
  }
  function nsBackupObj() {
    var s = session, i = s.info;
    return { kind: 'switch', model: s.sw.m.name, controller: s.sw.k, id: i.id || null, firmware: i.firmware, date: new Date().toISOString(),
             userCalibration: { address: '0x8010', bytes: bytesHex(i.user) }, factoryCalibration: { address: '0x603D', bytes: bytesHex(i.factory) },
             sector: s.sector || null, note: 'User stick calibration (0x8010–0x8025) and, for reference, the factory calibration (never changed).' };
  }
  function renderNs(note) {
    var s = session, sw = s.sw, i = s.info, b = $('calBody');
    var cur = sw.m.sticks.map(function (k) { var c = nsCurrent(s, k); return '<li>' + (k === 0 ? 'Left' : 'Right') + ' stick: ' + esc(calText(c.cal)) + ' <span class="muted">(' + (c.from === 'user' ? 'user calibration' : 'factory calibration') + ')</span></li>'; }).join('');
    b.innerHTML =
      '<div class="cal-info"><span><b>' + esc(sw.m.name) + '</b> · firmware ' + esc(i.firmware) + '</span><span>' + esc(i.id) + '</span><span class="ok"><i class="fas fa-circle-check"></i> Factory calibration found</span></div>' +
      '<ul class="ct-help" style="margin:0 0 0.5rem;padding-left:1.1rem;">' + cur + '</ul>' +
      (note ? '<div class="cal-note">' + note + '</div>' : '') +
      stepsHtml([
        ['<b>Back up</b> the current calibration. <button type="button" class="btn btn-sm ' + (s.backup ? 'btn-outline-secondary' : 'btn-primary') + '" id="calBackup"><i class="fas fa-floppy-disk"></i> ' + (s.backup ? 'Back up again' : 'Back up now') + '</button>' + (s.backup ? ' <span class="ok"><i class="fas fa-check"></i> Saved (' + esc(s.backupWhere) + ')</span>' : ''), s.backup ? 'done' : ''],
        ['<b>Measure the centre</b> — let go of the stick' + (sw.m.sticks.length > 1 ? 's' : '') + '. <button type="button" class="btn btn-sm btn-secondary" id="calCentre" ' + (s.backup ? '' : 'disabled') + '><i class="fas fa-crosshairs"></i> Measure</button>' + (s.centre ? ' <span class="ok"><i class="fas fa-check"></i> Done</span>' : ''), s.centre ? 'done' : ''],
        ['<b>Measure the range</b> — rotate the stick' + (sw.m.sticks.length > 1 ? 's' : '') + ' round the edge. <button type="button" class="btn btn-sm btn-secondary" id="calRange" ' + (s.centre ? '' : 'disabled') + '><i class="fas fa-circle-notch"></i> Measure</button>' + (s.range ? ' <span class="ok"><i class="fas fa-check"></i> Done</span>' : ''), s.range ? 'done' : ''],
        ['<b>Check the preview and write it.</b> <button type="button" class="btn btn-sm btn-success" id="calWrite" ' + (s.newCal ? '' : 'disabled') + '><i class="fas fa-download"></i> Write to controller</button>' + (s.written ? ' <span class="ok"><i class="fas fa-check"></i> Written</span>' : ''), s.written ? 'done' : ''],
      ]) +
      '<div id="calPreview"></div><div id="calRestoreBox"></div>' +
      '<p class="ct-help" style="margin:0.4rem 0 0;"><button type="button" class="btn btn-link btn-sm p-0" id="calFactory">Use the factory calibration instead</button> — removes the user calibration (needs a backup first).</p>' +
      '<div class="ct-help" id="calMsg" aria-live="polite"></div><div id="calStage"></div>';
    $('calBackup').addEventListener('click', nsBackup);
    $('calCentre').addEventListener('click', nsCentre);
    $('calRange').addEventListener('click', nsRange);
    $('calWrite').addEventListener('click', function () { nsWrite(s.newBytes, 'the new calibration'); });
    $('calFactory').addEventListener('click', function () {
      if (!s.backup) { say('Back up first.', 'warn'); return; }
      var ff = new Array(USER_CAL_LEN).fill(0xff); nsWrite(ff, 'the factory calibration (user calibration removed)');
    });
    $('calRestoreBox').appendChild(pickBackup('switch', nsRestore));
    if (s.newCal) nsPreview();
  }
  async function nsBackup() {
    var s = session;
    try {
      s.info.user = await s.sw.read(USER_CAL, USER_CAL_LEN);
      var bk = nsBackupObj(); s.backup = bk; keepBackup(bk); download(backupName(bk), bk);
      var where = ['downloaded', 'kept in this browser'];
      var r = await saveToLog(bk, 'Calibration backup — ' + bk.model + (bk.id ? ' ' + bk.id : ''));
      if (r && r.ok) where.push('saved to your repair log');
      s.backupWhere = where.join(', '); renderNs();
    } catch (e) { say('Couldn\'t read the calibration: ' + esc(e.message || e), 'bad'); }
  }
  function nsCentre() {
    var s = session, st = $('calStage'), samples = [[], []], t0 = 0;
    st.innerHTML = '<div class="cal-wiz"><b>Measuring the centre</b><p>Put the controller down and don\'t touch the stick' + (s.sw.m.sticks.length > 1 ? 's' : '') + '…</p><p class="ct-help" id="calProg">Starting in 2 s</p></div>';
    busy = true;
    setTimeout(function () {
      t0 = Date.now();
      var iv = setInterval(function () {
        s.sw.m.sticks.forEach(function (k) { samples[k].push(s.sw.raw[k].slice()); });
        var left = 2000 - (Date.now() - t0); var p = $('calProg'); if (p) p.textContent = 'Measuring… ' + Math.max(0, Math.ceil(left / 1000)) + ' s';
        if (left > 0) return;
        clearInterval(iv); busy = false;
        s.centre = {}; var noisy = [];
        s.sw.m.sticks.forEach(function (k) {
          var xs = samples[k].map(function (v) { return v[0]; }), ys = samples[k].map(function (v) { return v[1]; });
          var avg = function (a) { return Math.round(a.reduce(function (x, y) { return x + y; }, 0) / a.length); };
          s.centre[k] = { cx: avg(xs), cy: avg(ys), spread: Math.max(Math.max.apply(null, xs) - Math.min.apply(null, xs), Math.max.apply(null, ys) - Math.min.apply(null, ys)) };
          if (s.centre[k].spread > 120) noisy.push(k === 0 ? 'left' : 'right');
        });
        renderNs(noisy.length ? '<i class="fas fa-triangle-exclamation warn"></i> The ' + noisy.join(' and ') + ' stick jitters a lot while still — calibration won\'t fix that; the stick may be worn.' : '<i class="fas fa-check ok"></i> Centre measured. Now measure the range.');
      }, 16);
    }, 2000);
  }
  function nsRange() {
    var s = session, st = $('calStage'), sticks = s.sw.m.sticks, mm = {}, reach = [new Array(48).fill(0), new Array(48).fill(0)], started = Date.now(), raf = 0;
    sticks.forEach(function (k) { mm[k] = { x0: 4095, x1: 0, y0: 4095, y1: 0 }; });
    busy = true;
    st.innerHTML = '<div class="cal-wiz"><b>Measuring the range</b><p>Slowly rotate the stick' + (sticks.length > 1 ? 's' : '') + ' round the edge, pushing firmly — at least three times.</p>' +
      '<div class="cal-sticks">' + (sticks.indexOf(0) >= 0 ? '<canvas id="calL" width="160" height="160"></canvas>' : '') + (sticks.indexOf(1) >= 0 ? '<canvas id="calR" width="160" height="160"></canvas>' : '') + '</div>' +
      '<p class="ct-help" id="calProg"></p><button type="button" class="btn btn-primary btn-sm" id="calDone" disabled>Done</button></div>';
    function loop() {
      var pts = [null, null];
      sticks.forEach(function (k) {
        var r = s.sw.raw[k], m = mm[k], c = s.centre[k];
        m.x0 = Math.min(m.x0, r[0]); m.x1 = Math.max(m.x1, r[0]); m.y0 = Math.min(m.y0, r[1]); m.y1 = Math.max(m.y1, r[1]);
        var nx = (r[0] - c.cx) / Math.max(400, r[0] >= c.cx ? m.x1 - c.cx : c.cx - m.x0), ny = -(r[1] - c.cy) / Math.max(400, r[1] >= c.cy ? m.y1 - c.cy : c.cy - m.y0);
        pts[k] = [nx, ny];
        if (Math.hypot(nx, ny) > 0.8) reach[k][Math.floor(((Math.atan2(ny, nx) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * 48) % 48] = 1;
      });
      drawSticks([$('calL'), $('calR')], pts, reach);
      var cov = Math.round(sticks.reduce(function (a, k) { return a + reach[k].reduce(function (x, y) { return x + y; }, 0); }, 0) / (48 * sticks.length) * 100);
      var secs = Math.max(0, 12 - Math.floor((Date.now() - started) / 1000));
      var p = $('calProg'); if (p) p.textContent = 'Covered ' + cov + '% of the edge' + (secs > 0 ? ' · keep going for ' + secs + ' s' : '');
      var d = $('calDone'); if (d) d.disabled = !(cov >= 90 && secs === 0);
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);
    $('calDone').addEventListener('click', function () {
      cancelAnimationFrame(raf); busy = false;
      var problems = [], cal = {};
      sticks.forEach(function (k) {
        var m = mm[k], c = s.centre[k], shrink = 0.96;
        var v = { cx: c.cx, cy: c.cy, xMin: Math.round((c.cx - m.x0) * shrink), xMax: Math.round((m.x1 - c.cx) * shrink), yMin: Math.round((c.cy - m.y0) * shrink), yMax: Math.round((m.y1 - c.cy) * shrink) };
        var ok = v.cx > 600 && v.cx < 3500 && v.cy > 600 && v.cy < 3500 && [v.xMin, v.xMax, v.yMin, v.yMax].every(function (d) { return d >= 500 && d <= 2047; });
        if (!ok) problems.push(k === 0 ? 'left' : 'right');
        cal[k] = v;
      });
      if (problems.length) { renderNs('<i class="fas fa-triangle-exclamation bad"></i> The ' + problems.join(' and ') + ' stick\'s measurements look wrong (it didn\'t move far enough, or the stick is faulty). Nothing was written — try measuring again.'); return; }
      s.range = true; s.newCal = cal;
      var bytes = s.info.user.slice();
      sticks.forEach(function (k) { var o = k === 0 ? 0 : 11; bytes[o] = 0xb2; bytes[o + 1] = 0xa1; encodeCal(cal[k], k === 1).forEach(function (x, j) { bytes[o + 2 + j] = x; }); });
      s.newBytes = bytes;
      renderNs('<i class="fas fa-check ok"></i> Measured. Check the preview below, then write it to the controller.');
    });
  }
  var previewRaf = 0;
  function nsPreview() {
    var s = session, box = $('calPreview'); if (!box || !s.newCal) return;
    box.innerHTML = '<div class="cal-wiz"><b>Preview with the new calibration</b><ul class="ct-help" style="margin:0.2rem 0 0.4rem;padding-left:1.1rem;">' +
      s.sw.m.sticks.map(function (k) { return '<li>' + (k === 0 ? 'Left' : 'Right') + ': ' + esc(calText(s.newCal[k])) + '</li>'; }).join('') + '</ul>' +
      '<div class="cal-sticks">' + (s.sw.m.sticks.indexOf(0) >= 0 ? '<canvas id="calPL" width="140" height="140"></canvas>' : '') + (s.sw.m.sticks.indexOf(1) >= 0 ? '<canvas id="calPR" width="140" height="140"></canvas>' : '') + '</div>' +
      '<p class="ct-help" style="margin:0;">Let go: the dot should sit in the middle. Push to the edge: it should touch the circle.</p></div>';
    cancelAnimationFrame(previewRaf);
    (function loop() {
      if (!session || !$('calPreview')) return;
      var pts = [null, null];
      s.sw.m.sticks.forEach(function (k) { var c = s.newCal[k], r = s.sw.raw[k]; pts[k] = [(r[0] - c.cx) / (r[0] >= c.cx ? c.xMax : c.xMin), -(r[1] - c.cy) / (r[1] >= c.cy ? c.yMax : c.yMin)]; });
      drawSticks([$('calPL'), $('calPR')], pts, null);
      previewRaf = requestAnimationFrame(loop);
    })();
  }
  async function nsWrite(bytes, what) {
    var s = session;
    if (!s.backup) { say('Back up first.', 'warn'); return; }
    if (!bytes || bytes.length !== USER_CAL_LEN) return;
    if (!confirm('Write ' + what + ' to the controller now? This replaces its stored user calibration (you have a backup). Keep it connected until it finishes.')) return;
    busy = true; var st = $('calStage');
    try {
      var how = await s.sw.writeChecked(USER_CAL, bytes, function (t) { st.innerHTML = '<p class="ct-help">' + esc(t) + '</p>'; },
        function (base, sector) {
          s.sector = { address: '0x' + base.toString(16).toUpperCase(), bytes: bytesHex(sector) };
          var bk = nsBackupObj(); bk.note += ' Includes a full copy of the 4 KB calibration area taken just before it was erased.';
          s.backup = bk; keepBackup(bk); download(backupName(bk).replace('.json', '-full.json'), bk);
        });
      s.info.user = await s.sw.read(USER_CAL, USER_CAL_LEN);
      s.written = true; busy = false;
      setResult(true, 'Stick calibration written to the controller (' + what + ')', { controller: s.sw.m.name, userCalibration: bytesHex(s.info.user), method: how });
      renderNs('<i class="fas fa-check ok"></i> Written and checked. Disconnect the controller and connect it again (to the Switch or this computer) for it to use the new calibration.');
    } catch (e) {
      busy = false;
      st.innerHTML = '<p class="ct-help bad"><i class="fas fa-triangle-exclamation"></i> Writing failed: ' + esc(e.message || e) + '. Your backup is safe — use "Put back a backup" below to restore it, or keep the controller connected and try again.</p>';
    }
  }
  function nsRestore(bk) {
    var s = session;
    if (bk.controller !== s.sw.k && !confirm('That backup is from a ' + bk.model + '. Put it on this ' + s.sw.m.name + ' anyway?')) return;
    if (bk.id && s.info.id && bk.id !== s.info.id && !confirm('That backup came from a different controller (' + bk.id + '). Put it on this one anyway?')) return;
    var bytes = hexBytes(bk.userCalibration && bk.userCalibration.bytes);
    if (bytes.length !== USER_CAL_LEN) { alert('That backup has no calibration in it.'); return; }
    nsWrite(bytes, 'the backup from ' + new Date(bk.date).toLocaleString());
  }

  tick();
})();
