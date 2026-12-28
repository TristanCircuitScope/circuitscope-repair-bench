(function () {
  'use strict';
  var CFG = window.CT_CFG || {};
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function h(tag, attrs, html) { var e = document.createElement(tag); for (var k in (attrs || {})) e.setAttribute(k, attrs[k]); if (html != null) e.innerHTML = html; return e; }
  function pct(v) { return Math.round(v * 100) + '%'; }
  function css(name, fb) { return getComputedStyle(document.body).getPropertyValue(name).trim() || fb; }

  var T = { pad: 'gamepad', arc: 'arcade', whl: 'wheel', fly: 'flight', gtr: 'guitar', drm: 'drums', buzz: 'buzz', dance: 'dance', wii: 'wiimote', raw: 'raw' };
  var PROFILES = {
    '054c:0ce6': ['DualSense', T.pad, 'ps'], '054c:0df2': ['DualSense Edge', T.pad, 'ps'], '054c:05c4': ['DualShock 4', T.pad, 'ps'],
    '054c:09cc': ['DualShock 4 (v2)', T.pad, 'ps'], '054c:0ba0': ['DualShock 4 USB adapter', T.pad, 'ps'], '054c:0268': ['DualShock 3', T.pad, 'ps'],
    '054c:0cda': ['PlayStation Classic controller', T.pad, 'ps'], '054c:0002': ['Buzz! buzzers (wired)', T.buzz, 'ps'], '054c:1000': ['Buzz! buzzers (wireless)', T.buzz, 'ps'],
    '045e:0b12': ['Xbox Series X|S controller', T.pad, 'xbox'], '045e:0b13': ['Xbox Series X|S controller', T.pad, 'xbox'], '045e:0b20': ['Xbox Series X|S controller', T.pad, 'xbox'],
    '045e:0b21': ['Xbox Series X|S controller', T.pad, 'xbox'], '045e:0b00': ['Xbox Elite Series 2', T.pad, 'xbox'], '045e:0b05': ['Xbox Elite Series 2', T.pad, 'xbox'],
    '045e:0b22': ['Xbox Elite Series 2', T.pad, 'xbox'], '045e:02e3': ['Xbox Elite controller', T.pad, 'xbox'], '045e:02dd': ['Xbox One controller', T.pad, 'xbox'],
    '045e:02ea': ['Xbox One S controller', T.pad, 'xbox'], '045e:02e0': ['Xbox One S controller', T.pad, 'xbox'], '045e:02fd': ['Xbox One S controller', T.pad, 'xbox'],
    '045e:0b0a': ['Xbox Adaptive Controller', T.pad, 'xbox'], '045e:028e': ['Xbox 360 controller', T.pad, 'xbox'], '045e:0719': ['Xbox 360 wireless receiver', T.pad, 'xbox'],
    '057e:2009': ['Switch Pro Controller', T.pad, 'nin'], '057e:2006': ['Joy-Con (L)', T.pad, 'nin'], '057e:2007': ['Joy-Con (R)', T.pad, 'nin'], '057e:200e': ['Joy-Con charging grip', T.pad, 'nin'],
    '057e:2017': ['SNES controller (Switch Online)', T.pad, 'nin'], '057e:2019': ['N64 controller (Switch Online)', T.pad, 'nin'], '057e:201e': ['Mega Drive controller (Switch Online)', T.pad, 'nin'],
    '057e:0306': ['Wii Remote', T.wii, 'nin'], '057e:0330': ['Wii Remote Plus / Wii U Pro', T.wii, 'nin'], '057e:0337': ['GameCube adapter (Nintendo)', T.pad, 'nin'],
    '046d:c24f': ['Logitech G29', T.whl, 'logi'], '046d:c260': ['Logitech G29', T.whl, 'logi'], '046d:c262': ['Logitech G920', T.whl, 'logi'], '046d:c261': ['Logitech G920', T.whl, 'logi'],
    '046d:c266': ['Logitech G923 (PlayStation)', T.whl, 'logi'], '046d:c267': ['Logitech G923 (PlayStation)', T.whl, 'logi'], '046d:c26d': ['Logitech G923 (Xbox)', T.whl, 'logi'],
    '046d:c26e': ['Logitech G923 (Xbox)', T.whl, 'logi'], '046d:c29b': ['Logitech G27', T.whl, 'logi'], '046d:c299': ['Logitech G25', T.whl, 'logi'], '046d:c29a': ['Logitech Driving Force GT', T.whl, 'logi'],
    '046d:c294': ['Logitech Driving Force', T.whl, 'logi'], '046d:ca03': ['Logitech MOMO Racing', T.whl, 'logi'], '046d:c295': ['Logitech MOMO Force', T.whl, 'logi'],
    '046d:c215': ['Logitech Extreme 3D Pro', T.fly, 'logi'], '046d:c214': ['Logitech Attack 3', T.fly, 'logi'], '046d:c287': ['Logitech G940 HOTAS', T.fly, 'logi'],
    '046d:c216': ['Logitech F310 (D mode)', T.pad, 'xbox'], '046d:c21d': ['Logitech F310', T.pad, 'xbox'], '046d:c21f': ['Logitech F710', T.pad, 'xbox'], '046d:c219': ['Logitech F710 (D mode)', T.pad, 'xbox'],
    '044f:b677': ['Thrustmaster T150', T.whl, 'tm'], '044f:b65d': ['Thrustmaster wheel (setup mode)', T.whl, 'tm'], '044f:b66e': ['Thrustmaster T300 RS', T.whl, 'tm'],
    '044f:b66f': ['Thrustmaster T300 RS', T.whl, 'tm'], '044f:b66d': ['Thrustmaster T300 RS (PS4 mode)', T.whl, 'tm'], '044f:b67f': ['Thrustmaster TMX', T.whl, 'tm'],
    '044f:b696': ['Thrustmaster T248', T.whl, 'tm'], '044f:b669': ['Thrustmaster TX', T.whl, 'tm'], '044f:b10a': ['Thrustmaster T.16000M', T.fly, 'tm'],
    '044f:b108': ['Thrustmaster T.Flight HOTAS X', T.fly, 'tm'], '044f:b67b': ['Thrustmaster T.Flight HOTAS 4', T.fly, 'tm'], '044f:b679': ['Thrustmaster TFRP rudder pedals', T.fly, 'tm'],
    '044f:b687': ['Thrustmaster TWCS throttle', T.fly, 'tm'],
    '06a3:075c': ['Saitek X52', T.fly, 'saitek'], '06a3:0762': ['Saitek X52 Pro', T.fly, 'saitek'], '06a3:0763': ['Saitek Pro Flight rudder pedals', T.fly, 'saitek'],
    '12ba:0100': ['Guitar Hero guitar (PS3)', T.gtr, 'ps'], '12ba:0120': ['Guitar Hero drums (PS3)', T.drm, 'ps'], '12ba:0140': ['DJ Hero turntable (PS3)', T.raw, 'ps'],
    '12ba:0200': ['Rock Band guitar (PS3)', T.gtr, 'ps'], '12ba:0210': ['Rock Band drums (PS3)', T.drm, 'ps'],
    '1bad:0004': ['Rock Band guitar (Wii)', T.gtr, 'nin'], '1bad:0005': ['Rock Band drums (Wii)', T.drm, 'nin'], '1bad:3110': ['Rock Band drums (Wii)', T.drm, 'nin'],
    '1430:474c': ['Guitar Hero guitar (PS3 dongle)', T.gtr, 'ps'],
    '18d1:9400': ['Stadia controller', T.pad, 'xbox'], '28de:1102': ['Steam Controller', T.pad, 'xbox'], '28de:1142': ['Steam Controller (wireless)', T.pad, 'xbox'], '28de:1205': ['Steam Deck', T.pad, 'xbox'],
    '0ca3:0024': ['Mega Drive Mini controller', T.pad, 'xbox'], '0079:1843': ['Mayflash GameCube adapter', T.pad, 'nin'], '0079:1844': ['Mayflash GameCube adapter', T.pad, 'nin'],
    '0810:0001': ['PS2 controller USB adapter', T.pad, 'ps'], '0810:0003': ['PS2 controller USB adapter', T.pad, 'ps'], '2c22:2000': ['Qanba arcade stick', T.arc, 'ps'], '2c22:2300': ['Qanba arcade stick', T.arc, 'ps']
  };
  var VENDOR_GUESS = { '0eb7': ['Fanatec wheel', T.whl, 'xbox'], '346e': ['Moza wheel', T.whl, 'xbox'], '2dc8': ['8BitDo controller', T.pad, 'xbox'], '20d6': ['PowerA controller', T.pad, 'xbox'],
                       '0e6f': ['PDP controller', T.pad, 'xbox'], '1532': ['Razer controller', T.pad, 'xbox'], '0f0d': ['Hori controller', T.pad, 'ps'], '0738': ['Mad Catz controller', T.pad, 'xbox'] };
  var NAME_GUESS = [
    [/wheel|racing|g2[579]\b|g9[22]3?\b|driving force|t[0-9]{3}\b|tmx|\bt-?gt\b|csl|clubsport|momo/i, T.whl], [/hotas|flight|joystick|t\.?16000|extreme 3d|x5[256]\b|throttle|rudder|pedals?\b/i, T.fly],
    [/guitar|rock ?band.*guitar|strat|les ?paul/i, T.gtr], [/drum/i, T.drm], [/buzz/i, T.buzz], [/dance|ddr|step ?mania|\bmat\b/i, T.dance],
    [/arcade|fight ?stick|fightstick|qanba|victrix|hori.*(stick|rap)|\brap\b/i, T.arc]
  ];
  function ids(id) {
    id = (id || '').toLowerCase();
    var m = id.match(/vendor:\s*([0-9a-f]{4}).*product:\s*([0-9a-f]{4})/) || id.match(/\b([0-9a-f]{4})-([0-9a-f]{4})\b/);
    return m ? { v: m[1], p: m[2] } : { v: '', p: '' };
  }
  function brandFromName(id) { id = (id || '').toLowerCase(); return /054c|dualsense|dualshock|wireless controller|playstation/.test(id) ? 'ps' : /057e|nintendo|pro controller|joy-con/.test(id) ? 'nin' : 'xbox'; }
  function profileFor(gp) {
    var i = ids(gp.id), key = i.v + ':' + i.p, p = PROFILES[key] || VENDOR_GUESS[i.v];
    var name = (gp.id || '').replace(/\s*\(.*$/, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim();
    if (p) return { key: key, name: p[0], type: p[1], brand: p[2], known: !!PROFILES[key] };
    for (var k = 0; k < NAME_GUESS.length; k++) if (NAME_GUESS[k][0].test(gp.id)) return { key: key, name: name || 'Controller', type: NAME_GUESS[k][1], brand: brandFromName(gp.id), known: false };
    var std = gp.mapping === 'standard';
    return { key: key, name: name || 'Controller', type: std ? T.pad : T.raw, brand: brandFromName(gp.id), known: false };
  }
  var TYPE_NAMES = { gamepad: 'Gamepad', arcade: 'Arcade / fight stick', wheel: 'Steering wheel & pedals', flight: 'Flight stick / HOTAS', guitar: 'Guitar (Guitar Hero / Rock Band)',
                     drums: 'Drum kit', buzz: 'Buzz! buzzers', dance: 'Dance mat', raw: 'Any device (raw view)' };

  var NAMES = {
    xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'Up', 'Down', 'Left', 'Right', 'Xbox', 'Share'],
    ps:   ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right', 'PS', 'Touchpad'],
    nin:  ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', 'Minus', 'Plus', 'L stick', 'R stick', 'Up', 'Down', 'Left', 'Right', 'Home', 'Capture']
  };
  var GROUP = ['Face', 'Face', 'Face', 'Face', 'Bumper', 'Bumper', 'Trigger', 'Trigger', 'Menu', 'Menu', 'Stick click', 'Stick click', 'D-pad', 'D-pad', 'D-pad', 'D-pad', 'Home', 'Extra'];

  var GUIDES = {
    arcade: [['Up', 'b'], ['Up-right', 'd'], ['Right', 'b'], ['Down-right', 'd'], ['Down', 'b'], ['Down-left', 'd'], ['Left', 'b'], ['Up-left', 'd'],
             ['Button 1 (top left)', 'b'], ['Button 2', 'b'], ['Button 3', 'b'], ['Button 4', 'b', 1], ['Button 5 (bottom left)', 'b'], ['Button 6', 'b'], ['Button 7', 'b'], ['Button 8', 'b', 1], ['Start', 'b'], ['Select / Share', 'b', 1]],
    wheel: [['Turn the wheel fully left and fully right, then back to the middle', 'a2', 0, 'Wheel'], ['Press the throttle fully, then let go', 'a', 0, 'Throttle'],
            ['Press the brake fully, then let go', 'a', 0, 'Brake'], ['Press the clutch fully, then let go', 'a', 1, 'Clutch'], ['Left paddle', 'b'], ['Right paddle', 'b'],
            ['Gear shifter: 1st gear', 'b', 1], ['Gear shifter: reverse', 'b', 1]],
    flight: [['Stick: fully left and fully right, then centre', 'a2', 0, 'Stick X'], ['Stick: fully forward and back, then centre', 'a2', 0, 'Stick Y'],
             ['Twist the stick fully both ways, then centre', 'a2', 1, 'Twist'], ['Move the throttle from one end to the other', 'ar', 1, 'Throttle'],
             ['Trigger', 'b'], ['Hat switch: up', 'b', 1], ['Hat switch: down', 'b', 1], ['Hat switch: left', 'b', 1], ['Hat switch: right', 'b', 1],
             ['Rudder pedals: push fully both ways, then centre', 'a2', 1, 'Rudder']],
    guitar: [['Green fret', 'b'], ['Red fret', 'b'], ['Yellow fret', 'b'], ['Blue fret', 'b'], ['Orange fret', 'b'], ['Strum up', 'b'], ['Strum down', 'b'],
             ['Start / +', 'b'], ['Select / Star Power / −', 'b', 1], ['Whammy bar: push all the way, then let go', 'a', 1, 'Whammy'], ['Tilt the guitar up, then back down', 'ta', 1, 'Tilt']],
    drums: [['Red pad', 'b'], ['Yellow pad', 'b'], ['Blue pad', 'b'], ['Green pad', 'b'], ['Orange cymbal / pad', 'b', 1], ['Yellow cymbal', 'b', 1], ['Blue cymbal', 'b', 1], ['Green cymbal', 'b', 1],
            ['Kick pedal', 'b'], ['Start / +', 'b'], ['Select / −', 'b', 1]],
    dance: [['Up arrow', 'b'], ['Down arrow', 'b'], ['Left arrow', 'b'], ['Right arrow', 'b'], ['Up-left (X)', 'b', 1], ['Up-right (O)', 'b', 1], ['Down-left', 'b', 1], ['Down-right', 'b', 1], ['Start', 'b'], ['Select', 'b', 1]]
  };
  function isAxisKind(k) { return k === 'a' || k === 'a2' || k === 'ar' || k === 'ta'; }
  var GUIDE_COLOURS = { 'Green fret': '#16a34a', 'Red fret': '#dc2626', 'Yellow fret': '#eab308', 'Blue fret': '#2563eb', 'Orange fret': '#ea580c',
                        'Red pad': '#dc2626', 'Yellow pad': '#eab308', 'Blue pad': '#2563eb', 'Green pad': '#16a34a', 'Orange cymbal / pad': '#ea580c',
                        'Yellow cymbal': '#ca8a04', 'Blue cymbal': '#1d4ed8', 'Green cymbal': '#15803d', 'Kick pedal': '#64748b' };

  var S = null;
  var COL = {};
  function fresh(gp) {
    var pr = profileFor(gp);
    return {
      index: gp.index, id: gp.id, std: gp.mapping === 'standard', nb: gp.buttons.length, na: gp.axes.length,
      profile: pr, brand: pr.brand, type: pr.type, typeAuto: pr.type,
      tested: {}, count: {}, stuck: {}, lastDown: {}, trigMax: [0, 0],
      trail: [[], []], reach: [new Array(72).fill(0), new Array(72).fill(0)], drift: [null, null], circ: [null, null], circOn: false,
      rumbleTried: false, felt: null, match: null,
      ax: [], hats: {},
      guide: null, noise: null, dirsSeen: {}, hid: null
    };
  }
  function axisStat(i) { return S.ax[i] || (S.ax[i] = { v: 0, min: Infinity, max: -Infinity, last: null, spikes: 0, moved: false, rest: null }); }
  function nameOf(i) { var n = (NAMES[S.brand] || NAMES.xbox)[i]; return S.std && S.type === T.pad && n ? n : 'Button ' + (i + 1); }
  function groupOf(i) { return S.std && S.type === T.pad && GROUP[i] ? GROUP[i] : '#' + i; }

  function pads() { return Array.prototype.filter.call(navigator.getGamepads ? navigator.getGamepads() : [], function (g) { return g && g.connected; }); }

  var HAT_DIRS = ['u', 'ur', 'r', 'dr', 'd', 'dl', 'l', 'ul'];
  function hatDir(v) { if (v > 1.05 || v < -1.05) return ''; return HAT_DIRS[Math.max(0, Math.min(7, Math.round((v + 1) / (2 / 7))))]; }
  var DIR_LABEL = { u: 'Up', ur: 'Up-right', r: 'Right', dr: 'Down-right', d: 'Down', dl: 'Down-left', l: 'Left', ul: 'Up-left' };

  function currentDir(gp) {
    var u = false, d = false, l = false, r = false;
    if (S.std && gp.buttons.length > 15) { u = gp.buttons[12].pressed; d = gp.buttons[13].pressed; l = gp.buttons[14].pressed; r = gp.buttons[15].pressed; }
    for (var k in S.hats) { var hd = hatDir(gp.axes[k]); if (hd) { u = u || hd.indexOf('u') >= 0; d = d || hd.indexOf('d') >= 0; l = l || hd.indexOf('l') >= 0; r = r || hd.indexOf('r') >= 0; } }
    if (S.type === T.arc || S.type === T.dance) {
      var x = gp.axes[0] || 0, y = gp.axes[1] || 0;
      if (!S.hats[0] && !S.hats[1]) { if (x < -0.5) l = true; if (x > 0.5) r = true; if (y < -0.5) u = true; if (y > 0.5) d = true; }
    }
    return (u ? 'u' : d ? 'd' : '') + (l ? 'l' : r ? 'r' : '');
  }

  var PICK_SKIP = { '054c:0ba0': 1, '045e:0719': 1, '057e:200e': 1, '044f:b65d': 1, '057e:0337': 1 };
  var PICK_EXTRA = { '054c:0e45': ['PS VR2 Sense controller (left)', 'vr2', 'ps'], '054c:0e46': ['PS VR2 Sense controller (right)', 'vr2', 'ps'] };
  var PICK_GROUPS = ['PlayStation', 'Xbox', 'Nintendo', 'Steering wheels & pedals', 'Flight sticks & HOTAS', 'Music games', 'Other controllers'];
  var CONSOLES = [
    [0, 'PlayStation 5', /DualSense|VR2/], [0, 'PlayStation 4', /DualShock 4/], [0, 'PlayStation 3', /DualShock 3|Buzz!.*wireless/],
    [0, 'PlayStation 2', /PS2|Buzz!.*wired/], [0, 'PlayStation Classic', /PlayStation Classic/],
    [1, 'Xbox Series X|S', /Series X|Elite Series 2|Adaptive/], [1, 'Xbox One', /Xbox One|Elite controller/], [1, 'Xbox 360', /360/],
    [2, 'Switch', /Switch Pro|Joy-Con/], [2, 'Switch Online (retro controllers)', /Switch Online/], [2, 'Wii & Wii U', /Wii/], [2, 'GameCube', /GameCube/]
  ];
  function consoleOf(it) {
    for (var i = 0; i < CONSOLES.length; i++) if (CONSOLES[i][0] === it.group && CONSOLES[i][2].test(it.name)) return { n: CONSOLES[i][1], o: i };
    return it.group <= 2 ? { n: 'Other and third-party', o: 99 } : null;
  }
  var PICKED = null;
  function catalogue() {
    var seen = {}, out = [];
    function add(key, p) {
      if (PICK_SKIP[key] || seen[p[0]]) return; seen[p[0]] = 1;
      var g = p[1] === T.whl ? 3 : p[1] === T.fly ? 4 : (p[1] === T.gtr || p[1] === T.drm || p[1] === T.raw) ? 5
            : (p[2] === 'ps' && p[1] !== T.arc) ? 0 : key.indexOf('045e:') === 0 ? 1 : p[2] === 'nin' ? 2 : 6;
      out.push({ key: key, name: p[0], type: p[1], brand: p[2], group: g });
    }
    Object.keys(PROFILES).forEach(function (k) { add(k, PROFILES[k]); });
    Object.keys(PICK_EXTRA).forEach(function (k) { add(k, PICK_EXTRA[k]); });
    Object.keys(VENDOR_GUESS).forEach(function (v) { add(v + ':', VENDOR_GUESS[v]); });
    return out;
  }
  var CATALOGUE = catalogue();
  function pickId(it) { var k = it.key.split(':'); return 'Vendor: ' + k[0] + (k[1] ? ' Product: ' + k[1] : ''); }
  function connectTips(it) {
    if (it.type === T.wii) return 'Pair it with the computer over Bluetooth (hold <b>1 + 2</b>), then press <b>Connect a Wii Remote</b> below. Chrome or Edge on a computer.';
    if (it.type === 'vr2') return 'Browsers don\'t see VR2 Sense controllers as game controllers, so the button and stick tests can\'t run. You can still check and calibrate the stick with a <b>USB-C cable</b> in Chrome or Edge — see <b>Calibrate</b> below.';
    if (it.type === T.whl) return 'Plug the wheel into USB <b>and</b> into its power supply. Many wheels turn themselves lock to lock when switched on — let that finish, then press a button. Check any PS / Xbox / PC mode switch is set for a computer.';
    if (it.type === T.fly) return 'Plug it (and any throttle or pedals) into USB, then press a button.';
    if (it.type === T.gtr || it.type === T.drm) return 'Plug in its USB dongle (or the instrument itself), switch it on and press a button. Wii instruments use their own USB dongle too.';
    if (it.type === T.buzz) return 'Plug the buzzers\' USB receiver in, then press a buzzer.';
    if (it.brand === 'ps') return 'Use a <b>USB cable</b>, or pair over Bluetooth (hold <b>PS</b> + <b>Create/Share</b> until the light flashes). A cable gives the most tests in Chrome or Edge.';
    if (it.key.indexOf('045e:') === 0) return /360/.test(it.name) ? 'Plug the wired controller into USB, or use the Xbox 360 wireless receiver (it isn\'t Bluetooth).' : 'Use a USB cable, the Xbox Wireless Adapter, or Bluetooth (newer controllers: hold the pair button until the Xbox button flashes fast).';
    if (it.brand === 'nin') return /Joy-Con/.test(it.name) ? 'Pair the Joy-Con over Bluetooth: hold the small sync button on its rail until the lights run.' : 'Pair over Bluetooth (hold the sync button on top) or, for the Pro Controller, use a USB cable.';
    return 'Plug it in with a USB cable (or its dongle) or pair it over Bluetooth, then press any button.';
  }
  function testList(it) {
    if (it.type === 'vr2') return ['Stick centre and range (calibration)'];
    if (it.type === T.wii) return ['Every button', 'Motion sensor', 'Nunchuk stick and buttons', 'Rumble, lights and battery'];
    if (it.type === T.pad) {
      var l = ['Every button (with ' + (it.brand === 'ps' ? 'PlayStation' : it.brand === 'nin' ? 'Nintendo' : 'Xbox') + ' names)', 'Triggers — do they reach 100%?', 'Stick drift and how evenly the sticks reach the edge', 'Rumble'];
      if (/DualSense|DualShock 4/.test(it.name)) l.push('Chrome/Edge extras: touchpad, motion sensors, battery, light bar' + (/DualSense/.test(it.name) ? ', mic light and adaptive triggers' : ''));
      return l;
    }
    var g = (GUIDES[it.type] || []).map(function (s) { return s[3] || s[0]; });
    return (g.length ? ['A guided check: ' + g.slice(0, 6).join(', ') + (g.length > 6 ? '…' : '')] : ['Every button and axis (raw view)']).concat(['Worn sensors: jumps and noise while held still']);
  }
  function calNote(it) {
    if (/^054c:(0ce6|0df2|05c4|09cc|0e45|0e46)$/.test(it.key)) return '<span class="ok">Yes</span> — stick centre and range, with a USB cable.';
    if (/^057e:(2006|2007|2009)$/.test(it.key)) return '<span class="ok">Yes</span> — stick centre and range.';
    if (it.key.indexOf('045e:') === 0) return 'No — Xbox controllers have no calibration we can change.';
    if (it.type === T.whl || it.type === T.fly) return 'With the maker\'s software or Windows\' Game Controllers settings — we\'ll show you where.';
    return 'Not needed for this kind of controller.';
  }
  var PICK_ICON = { 0: 'fab fa-playstation', 1: 'fab fa-xbox', 2: 'fas fa-gamepad', 3: 'fas fa-car', 4: 'fas fa-plane', 5: 'fas fa-guitar', 6: 'fas fa-gamepad' };
  var pickGroup = 0;
  function itemIcon(it) { return it.type === T.whl ? 'fas fa-car' : it.type === T.fly ? 'fas fa-plane' : it.type === T.gtr ? 'fas fa-guitar' : it.type === T.drm ? 'fas fa-drum' : it.type === T.buzz ? 'fas fa-circle-dot' : it.type === T.wii ? 'fas fa-wand-magic' : it.type === 'vr2' ? 'fas fa-vr-cardboard' : it.type === T.arc ? 'fas fa-gamepad' : PICK_ICON[it.group] || 'fas fa-gamepad'; }
  var pickConsole = null;
  function renderPickList() {
    var box = $('ctPickList'); if (!box) return;
    var consBox = $('ctCons');
    var q = ($('ctPickSearch').value || '').trim().toLowerCase();
    var cons = [];
    if (!q) CATALOGUE.forEach(function (it) {
      if (it.group !== pickGroup) return;
      var c = consoleOf(it); if (c && !cons.some(function (x) { return x.n === c.n; })) cons.push(c);
    });
    cons.sort(function (a, b) { return a.o - b.o; });
    var byConsole = cons.length > 1;
    if (byConsole && !cons.some(function (c) { return c.n === pickConsole; })) pickConsole = cons[0].n;
    if (consBox) {
      consBox.hidden = !byConsole;
      consBox.innerHTML = byConsole ? cons.map(function (c) {
        var on = c.n === pickConsole;
        return '<button type="button" class="ct-con" data-con="' + esc(c.n) + '" aria-pressed="' + on + '">' + esc(c.n) + '</button>';
      }).join('') : '';
    }
    var items = CATALOGUE.filter(function (it) {
      if (q) return it.name.toLowerCase().indexOf(q) >= 0 || ((consoleOf(it) || {}).n || '').toLowerCase().indexOf(q) >= 0;
      return it.group === pickGroup && (!byConsole || (consoleOf(it) || {}).n === pickConsole);
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
    box.innerHTML = items.length ? items.map(function (it) {
      var on = PICKED && PICKED.key === it.key, con = consoleOf(it);
      return '<button type="button" class="ct-pk" data-pk="' + esc(it.key) + '" aria-pressed="' + (on ? 'true' : 'false') + '"><i class="' + itemIcon(it) + '"></i><span>' + esc(it.name) +
        (q ? ' <small>' + esc(PICK_GROUPS[it.group] + (con && con.n.indexOf(PICK_GROUPS[it.group]) !== 0 ? ' · ' + con.n : '')) + '</small>' : '') + '</span></button>';
    }).join('') : '<p class="ct-help" style="margin:0;">No controller matches. Connect it anyway — the tester works with almost anything.</p>';
    document.querySelectorAll('#ctGroups [data-g]').forEach(function (a) { var on = !q && +a.getAttribute('data-g') === pickGroup; a.classList.toggle('active', on); a.setAttribute('aria-current', on ? 'true' : 'false'); });
  }
  function artKind(it) {
    if (!it) return 'pad';
    var n = it.name || '';
    if (it.type === 'vr2') return 'vr';
    if (it.type === T.wii) return 'wiimote';
    if (it.type === T.pad) {
      if (/DualSense Edge/.test(n)) return 'ds5e';
      if (/DualSense/.test(n)) return 'ds5';
      if (/DualShock 4/.test(n)) return 'ds4';
      if (/DualShock 3|PS2/.test(n)) return 'ds3';
      if (/PlayStation Classic/.test(n)) return 'psclassic';
      if (/Adaptive/.test(n)) return 'xadaptive';
      if (/Elite/.test(n)) return 'xelite';
      if (/360/.test(n)) return 'x360';
      if (/Series X/.test(n)) return 'xsx';
      if (/Xbox/.test(n)) return 'xone';
      if (/Joy-Con \(L\)/.test(n)) return 'jcl';
      if (/Joy-Con \(R\)/.test(n)) return 'jcr';
      if (/Switch Pro|charging grip/.test(n)) return 'swpro';
      if (/SNES/.test(n)) return 'snes';
      if (/N64/.test(n)) return 'n64';
      if (/Mega Drive|Genesis/.test(n)) return 'md';
      if (/GameCube/.test(n)) return 'gc';
      return it.brand === 'ps' ? 'padsym' : 'pad';
    }
    return { arcade: 'arcade', wheel: 'wheel', flight: 'flight', guitar: 'guitar', drums: 'drums', buzz: 'buzz', dance: 'dance' }[it.type] || 'pad';
  }
  var ART_LABELS = {
    x360: { 8: 'Back', 9: 'Start', 16: 'Guide' },
    ds3: { 8: 'Select', 9: 'Start' }, psclassic: { 8: 'Select', 9: 'Start' },
    snes: { 8: 'Select', 9: 'Start' },
    n64: { 0: 'A', 2: 'B', 4: 'L', 5: 'R', 6: 'Z', 9: 'Start' },
    md: { 2: 'A', 0: 'B', 1: 'C', 3: 'X', 4: 'Y', 5: 'Z', 9: 'Start' },
    gc: { 0: 'A', 2: 'B', 1: 'X', 3: 'Y', 5: 'Z', 6: 'L', 7: 'R', 9: 'Start' },
    wiimote: { 0: 'A', 1: 'B', 2: '1', 3: '2', 8: '−', 9: '+', 16: 'Home' }
  };
  function artLabel(brand, b) { var l = (NAMES[brand] || NAMES.xbox)[b]; return l && l.length <= 3 ? l : ''; }
  function psGlyph(b, x, y) {
    if (b === 3) return '<path class="a-gl" d="M' + x + ',' + (y - 4) + 'L' + (x + 4) + ',' + (y + 3) + 'H' + (x - 4) + 'Z"/>';
    if (b === 1) return '<circle class="a-gl" cx="' + x + '" cy="' + y + '" r="3.6"/>';
    if (b === 0) return '<path class="a-gl" d="M' + (x - 3.4) + ',' + (y - 3.4) + 'L' + (x + 3.4) + ',' + (y + 3.4) + 'M' + (x + 3.4) + ',' + (y - 3.4) + 'L' + (x - 3.4) + ',' + (y + 3.4) + '"/>';
    if (b === 2) return '<rect class="a-gl" x="' + (x - 3.4) + '" y="' + (y - 3.4) + '" width="6.8" height="6.8"/>';
    return '';
  }
  function artSvg(kind, uid, brand) {
    var n = 0; uid = uid || 'a';
    var names = (NAMES[brand] || NAMES.xbox).slice(), ov = ART_LABELS[kind] || {};
    Object.keys(ov).forEach(function (k) { names[+k] = ov[k]; });
    var glyphs = brand === 'ps' && !ov[0];
    function lab(b) { var l = names[b]; return l && l.length <= 3 ? l : ''; }
    function hl(svg, b, extra) {
      var d = (n++ * 0.45).toFixed(2), t = b != null && names[b] ? '<title>' + esc(names[b]) + '</title>' : '';
      return '<g class="hl"' + (b != null ? ' data-b="' + b + '"' : '') + (extra || '') + ' style="animation-delay:' + d + 's">' + t + svg + '</g>';
    }
    function txt(x, y, s, size) { return s ? '<text x="' + x + '" y="' + (y + (size || 7) * 0.36) + '" text-anchor="middle" style="font-size:' + (size || 7) + 'px">' + esc(s) + '</text>' : ''; }
    function btn(x, y, r, b, show) {
      r = r || 7; var l = '';
      if (b != null && b <= 3 && glyphs) l = psGlyph(b, x, y);
      else if (b != null && (b <= 7 || show) && brand) l = txt(x, y, lab(b), r >= 9 ? 9 : r >= 7 ? 7.5 : 6);
      return hl('<circle cx="' + x + '" cy="' + y + '" r="' + r + '"/>' + l, b);
    }
    function pill(x, y, w, h, b, label) { return hl('<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + Math.min(h, w) / 2 + '"/>' + txt(x + w / 2, y + h / 2, label != null ? label : (b >= 4 && b <= 7 ? lab(b) : ''), Math.min(7, h - 3)), b); }
    function sq(x, y, s, b) { return hl('<rect x="' + (x - s / 2) + '" y="' + (y - s / 2) + '" width="' + s + '" height="' + s + '" rx="2"/>', b); }
    function extra() { return ''; }
    function stick(x, y, side, b, r) { r = r || 11; return '<circle cx="' + x + '" cy="' + y + '" r="' + (r + 7) + '" class="a-well"/>' + hl('<circle cx="' + x + '" cy="' + y + '" r="' + r + '"/><circle cx="' + x + '" cy="' + y + '" r="' + Math.max(3, r * 0.36) + '" class="a-dot"/>', b, side ? ' data-s="' + side + '"' : ''); }
    function dpad(x, y, k) {
      k = k || 1;
      function arm(rx, ry, w, h, b) { return hl('<rect x="' + rx + '" y="' + ry + '" width="' + w + '" height="' + h + '" rx="2.5"/>', b); }
      return arm(x - 5 * k, y - 16 * k, 10 * k, 12 * k, 12) + arm(x - 5 * k, y + 4 * k, 10 * k, 12 * k, 13) + arm(x - 16 * k, y - 5 * k, 12 * k, 10 * k, 14) + arm(x + 4 * k, y - 5 * k, 12 * k, 10 * k, 15);
    }
    function arrows(x, y) { return btn(x, y - 13, 5.5, 12) + btn(x, y + 13, 5.5, 13) + btn(x - 13, y, 5.5, 14) + btn(x + 13, y, 5.5, 15); }
    function trig(x, b, w) {
      w = w || 30;
      var id = uid + '-t' + b, r = 'x="' + x + '" y="-36" width="' + w + '" height="28" rx="10"';
      return hl('<clipPath id="' + id + '"><rect ' + r + '/></clipPath><rect ' + r + '/><rect class="t-f" clip-path="url(#' + id + ')" x="' + x + '" y="-8" width="' + w + '" height="0" data-top="-36" data-h="28"/>' + txt(x + w / 2, -22, lab(b), 8), b, ' data-t="1"');
    }
    function ring(cx, cy, rx, ry, w) {
      function e(a, b) { return 'M' + (cx - a) + ',' + cy + 'a' + a + ',' + b + ' 0 1,0 ' + (2 * a) + ',0a' + a + ',' + b + ' 0 1,0 ' + (-2 * a) + ',0Z'; }
      return '<path fill-rule="evenodd" d="' + e(rx, ry) + e(rx - w, ry - w) + '"/>';
    }
    function face(x, y, r, gap) { gap = gap || 15; return btn(x, y - gap, r, 3) + btn(x + gap, y, r, 1) + btn(x, y + gap, r, 0) + btn(x - gap, y, r, 2); }
    function shoulders() { return trig(69, 6) + trig(161, 7) + pill(62, 10, 44, 12, 4) + pill(154, 10, 44, 12, 5); }
    var BODY_ROUND = '<path d="M70,26H190C222,26 240,48 246,86L252,128C255,150 238,160 222,151L196,124H64L38,151C22,160 5,150 8,128L14,86C20,48 38,26 70,26Z"/>';
    var BODY_GRIPS = '<path d="M66,24H194C224,24 240,42 246,76L254,136C257,160 236,168 222,156L194,116H66L38,156C24,168 3,160 6,136L14,76C20,42 36,24 66,24Z"/>';
    var BODY_SLIM = '<path d="M62,36H198C228,36 246,58 246,86C246,116 226,134 200,134C182,134 172,122 160,116H100C88,122 78,134 60,134C34,134 14,116 14,86C14,58 32,36 62,36Z"/>';
    var BODY_WIDE = '<rect x="10" y="36" width="240" height="100" rx="50"/>';
    var body = '', parts = '', vb = '0 0 260 170', MOD = '0 -42 260 212';
    switch (kind) {
      case 'pad': case 'xone': case 'xsx': case 'xelite':
        vb = MOD; body = BODY_ROUND;
        parts = shoulders() + stick(70, 70, 'L', 10) + dpad(104, 104) + face(188, 70) + stick(156, 104, 'R', 11) +
          btn(112, 66, 4.5, 8) + btn(148, 66, 4.5, 9) + btn(130, 44, 8, 16);
        if (kind === 'xsx') parts += pill(124, 74, 12, 7, 17, '');
        if (kind === 'xelite') parts += extra('<rect x="40" y="128" width="20" height="9" rx="4.5"/><rect x="62" y="138" width="20" height="9" rx="4.5"/><rect x="178" y="138" width="20" height="9" rx="4.5"/><rect x="200" y="128" width="20" height="9" rx="4.5"/>', 'Back paddles (the browser can\'t read these)') +
          extra('<rect x="122" y="76" width="16" height="6" rx="3"/>', 'Profile switch');
        break;
      case 'x360':
        vb = MOD; body = BODY_ROUND;
        parts = shoulders() + stick(70, 70, 'L', 10) + dpad(104, 104) + face(188, 70) + stick(156, 104, 'R', 11) +
          btn(108, 66, 4.5, 8) + btn(152, 66, 4.5, 9) + extra('<circle cx="130" cy="62" r="13" fill="none"/>', 'Ring of light') + btn(130, 62, 10, 16);
        break;
      case 'xadaptive':
        body = '<rect x="8" y="30" width="244" height="112" rx="18"/>';
        parts = dpad(52, 86, 1.5) + btn(148, 86, 24, 0, true) + btn(208, 86, 24, 1, true) + btn(96, 52, 5, 8) + btn(96, 120, 5, 9) + btn(130, 44, 8, 16) +
          extra('<g>' + [30, 50, 70, 90, 110, 130, 150, 170, 190, 210, 230].map(function (x) { return '<circle cx="' + x + '" cy="136" r="3"/>'; }).join('') + '</g>', 'Sockets for extra switches');
        break;
      case 'padsym': case 'ds5': case 'ds5e':
        vb = MOD; body = BODY_GRIPS;
        parts = shoulders() + dpad(68, 68) + face(192, 68) + stick(102, 104, 'L', 10) + stick(158, 104, 'R', 11) +
          hl('<rect x="96" y="30" width="68" height="40" rx="8"/>', 17) + pill(80, 32, 6, 14, 8, '') + pill(174, 32, 6, 14, 9, '') + btn(130, 84, 6, 16);
        if (kind !== 'padsym') parts += extra('<rect x="123" y="94" width="14" height="5" rx="2.5"/>', 'Mute (the browser can\'t read this)') +
          '<path class="a-light" d="M92,34V66M168,34V66"/>';
        if (kind === 'ds5e') parts += extra('<rect x="88" y="128" width="12" height="6" rx="3"/><rect x="160" y="128" width="12" height="6" rx="3"/>', 'Fn buttons') +
          extra('<rect x="44" y="134" width="22" height="9" rx="4.5"/><rect x="194" y="134" width="22" height="9" rx="4.5"/>', 'Back buttons (the browser can\'t read these)');
        break;
      case 'ds4':
        vb = MOD; body = BODY_GRIPS;
        parts = shoulders() + dpad(68, 68) + face(192, 68) + stick(102, 104, 'L', 10) + stick(158, 104, 'R', 11) +
          hl('<rect x="104" y="32" width="52" height="34" rx="6"/>', 17) + pill(88, 36, 6, 13, 8, '') + pill(166, 36, 6, 13, 9, '') + btn(130, 82, 6, 16) +
          '<rect class="a-light" x="104" y="25" width="52" height="3" rx="1.5"/>';
        break;
      case 'ds3':
        vb = MOD; body = BODY_GRIPS;
        parts = shoulders() + dpad(68, 68) + face(192, 68) + stick(102, 104, 'L', 10) + stick(158, 104, 'R', 11) +
          pill(104, 64, 14, 6, 8, '') + pill(142, 64, 14, 6, 9, '') + btn(130, 84, 7, 16);
        break;
      case 'psclassic':
        body = BODY_SLIM;
        parts = pill(40, 22, 40, 9, 6, 'L2') + pill(40, 32, 44, 9, 4, 'L1') + pill(180, 22, 40, 9, 7, 'R2') + pill(176, 32, 44, 9, 5, 'R1') +
          dpad(64, 82) + face(194, 82, 8, 16) + pill(108, 84, 16, 6, 8, '') + pill(136, 84, 16, 6, 9, '');
        break;
      case 'swpro':
        vb = MOD; body = BODY_GRIPS;
        parts = shoulders() + stick(70, 68, 'L', 10) + dpad(104, 104) + face(190, 68) + stick(156, 104, 'R', 11) +
          btn(108, 44, 4.5, 8) + btn(152, 44, 4.5, 9) + sq(116, 68, 7, 17) + btn(144, 68, 5, 16);
        break;
      case 'jcl':
        vb = '40 -12 180 184'; body = '<rect x="100" y="12" width="60" height="150" rx="28"/>';
        parts = pill(104, -10, 40, 9, 6, 'ZL') + pill(104, 1, 40, 9, 4, 'L') + btn(146, 26, 4, 8) + stick(130, 54, 'L', 10) + arrows(130, 104) + sq(130, 140, 7, 17) +
          extra('<rect x="160" y="40" width="5" height="16" rx="2"/><rect x="160" y="110" width="5" height="16" rx="2"/>', 'SL / SR');
        break;
      case 'jcr':
        vb = '40 -12 180 184'; body = '<rect x="100" y="12" width="60" height="150" rx="28"/>';
        parts = pill(116, -10, 40, 9, 7, 'ZR') + pill(116, 1, 40, 9, 5, 'R') + btn(114, 26, 4, 9) + face(130, 56, 6, 13) + stick(130, 106, 'R', 11) + btn(130, 140, 5, 16) +
          extra('<rect x="95" y="40" width="5" height="16" rx="2"/><rect x="95" y="110" width="5" height="16" rx="2"/>', 'SL / SR');
        break;
      case 'snes':
        body = BODY_SLIM;
        parts = pill(36, 26, 52, 10, 4) + pill(172, 26, 52, 10, 5) + dpad(64, 84) + face(192, 84, 8, 16) +
          pill(106, 86, 18, 7, 8, '') + pill(136, 86, 18, 7, 9, '');
        break;
      case 'n64':
        body = BODY_WIDE;
        parts = pill(28, 28, 52, 10, 4) + pill(180, 28, 52, 10, 5) + dpad(52, 82) + stick(130, 104, 'L', 10) + btn(130, 64, 6, 9) +
          btn(178, 100, 9, 0) + btn(160, 84, 8, 2) +
          extra('<circle cx="214" cy="64" r="5"/><circle cx="226" cy="76" r="5"/><circle cx="214" cy="88" r="5"/><circle cx="202" cy="76" r="5"/>', 'C buttons') +
          hl('<rect x="112" y="128" width="36" height="10" rx="5"/>' + txt(130, 133, 'Z', 7), 6);
        break;
      case 'md':
        body = BODY_SLIM;
        parts = dpad(66, 86, 1.1) + btn(156, 98, 9, 2) + btn(182, 92, 9, 0) + btn(208, 86, 9, 1) +
          btn(162, 72, 6, 3) + btn(186, 66, 6, 4) + btn(210, 60, 6, 5) + pill(116, 58, 26, 8, 9, '') + extra('<rect x="222" y="34" width="14" height="6" rx="3"/>', 'Mode');
        break;
      case 'gc':
        vb = MOD; body = BODY_ROUND;
        parts = trig(69, 6) + trig(161, 7) + pill(154, 10, 44, 12, 5) + stick(68, 66, 'L', 11) + dpad(96, 112, 0.8) + stick(166, 110, 'R', 8) +
          btn(196, 74, 13, 0) + btn(172, 92, 7, 2) + btn(222, 66, 7, 1) + btn(198, 48, 7, 3) + btn(130, 70, 6, 9);
        break;
      case 'wiimote':
        vb = '45 0 170 170'; body = '<rect x="104" y="4" width="52" height="162" rx="22"/>';
        parts = extra('<rect x="124" y="12" width="12" height="7" rx="2"/>', 'Power') + dpad(130, 40, 0.9) + btn(130, 74, 10, 0, true) +
          hl('<rect x="116" y="90" width="28" height="8" rx="4"/>' + txt(130, 94, 'B', 6), 1) +
          btn(114, 112, 5, 8, true) + btn(130, 112, 5, 16) + btn(146, 112, 5, 9, true) + btn(130, 132, 7, 2, true) + btn(130, 150, 7, 3, true);
        break;
      case 'retro':
        body = BODY_SLIM;
        parts = pill(36, 26, 52, 10, 4) + pill(172, 26, 52, 10, 5) + dpad(64, 84) + face(192, 84, 8, 16) + pill(106, 86, 18, 7, 8, '') + pill(136, 86, 18, 7, 9, '');
        break;
      case 'vr':
        body = ring(130, 52, 66, 44, 13) + '<rect x="106" y="62" width="48" height="102" rx="20"/>';
        parts = stick(130, 92) + btn(130, 126, 6) + btn(130, 146, 6) + hl('<rect x="100" y="98" width="6" height="22" rx="3"/>');
        break;
      case 'wheel':
        body = ring(130, 85, 72, 72, 13) + '<path d="M62,92H198L176,102H150L138,148H122L110,102H84Z"/><circle cx="130" cy="96" r="20"/>';
        parts = btn(96, 80, 6) + btn(164, 80, 6) + btn(120, 94, 4) + btn(140, 94, 4) + hl('<rect x="124" y="12" width="12" height="14" rx="3"/>');
        break;
      case 'flight':
        body = '<path d="M60,150H200L188,128H72Z"/><rect x="122" y="70" width="16" height="62" rx="6"/><path d="M110,20C110,10 150,10 152,22L158,78C158,88 102,88 104,78Z"/>';
        parts = btn(130, 28, 7) + hl('<rect x="104" y="40" width="8" height="18" rx="4"/>') + btn(146, 46, 5) + btn(84, 140, 5) + btn(176, 140, 5);
        break;
      case 'guitar':
        body = '<rect x="18" y="72" width="140" height="22" rx="6"/><path d="M150,40C190,30 250,50 248,86C246,124 190,140 150,128C162,110 162,58 150,40Z"/><rect x="6" y="66" width="22" height="34" rx="6"/>';
        parts = ['g', 'r', 'y', 'b', 'o'].map(function (c, i) { return hl('<rect class="f-' + c + '" x="' + (40 + i * 22) + '" y="76" width="16" height="14" rx="3"/>'); }).join('') +
          hl('<rect x="180" y="74" width="40" height="18" rx="9"/>') + btn(222, 112, 5);
        break;
      case 'drums':
        body = '<path d="M40,150L70,110M220,150L190,110M130,150V110M62,110H198" class="a-ring"/><ellipse cx="200" cy="36" rx="40" ry="10"/>';
        parts = hl('<ellipse cx="62" cy="92" rx="30" ry="14" class="f-r"/>') + hl('<ellipse cx="108" cy="70" rx="26" ry="12" class="f-y"/>') +
          hl('<ellipse cx="156" cy="70" rx="26" ry="12" class="f-b"/>') + hl('<ellipse cx="200" cy="92" rx="30" ry="14" class="f-g"/>');
        break;
      case 'buzz':
        body = '<path d="M96,40C96,20 164,20 164,40L176,156H84Z"/>';
        parts = btn(130, 46, 22) + hl('<rect x="104" y="80" width="52" height="12" rx="6" class="f-b"/>') + hl('<rect x="104" y="98" width="52" height="12" rx="6" class="f-o"/>') +
          hl('<rect x="104" y="116" width="52" height="12" rx="6" class="f-g"/>') + hl('<rect x="104" y="134" width="52" height="12" rx="6" class="f-y"/>');
        break;
      case 'dance':
        body = '<rect x="60" y="6" width="140" height="158" rx="10"/>';
        [[130, 36, 0], [90, 85, -90], [170, 85, 90], [130, 134, 180]].forEach(function (a) {
          parts += hl('<path transform="translate(' + a[0] + ',' + a[1] + ') rotate(' + a[2] + ')" d="M0,-20L18,0H8V18H-8V0H-18Z"/>');
        });
        parts += btn(90, 36, 6) + btn(170, 36, 6);
        break;
      case 'arcade':
        body = '<path d="M14,70H246L232,150H28Z"/><path d="M14,70L40,52H220L246,70" class="a-top"/>';
        parts = '<rect x="64" y="84" width="8" height="30" rx="4" class="a-well"/>' + hl('<circle cx="68" cy="80" r="16"/>');
        for (var r = 0; r < 2; r++) for (var c = 0; c < 4; c++) parts += btn(138 + c * 26 - r * 4, 92 + r * 26, 9);
        break;
    }
    return '<svg viewBox="' + vb + '" role="img" aria-hidden="true" focusable="false"><g class="a-body">' + body + '</g><g class="a-parts">' + parts + '</g></svg>';
  }
  function drawArt(el, kind, uid, brand) {
    if (!el || el.getAttribute('data-kind') === kind + '/' + (brand || '')) return;
    el.setAttribute('data-kind', kind + '/' + (brand || ''));
    el.innerHTML = artSvg(kind, uid, brand);
    el._parts = null;
  }
  function setArt(it) { drawArt($('ctArt'), artKind(it), 'w', it && (it.type === T.pad || it.type === T.wii) ? it.brand : null); }
  function setLive() {
    var el = $('ctLive'); if (!el) return;
    var show = !!(S && S.type === T.pad && S.std);
    el.hidden = !show;
    if (!show) return;
    var kind = artKind({ name: S.profile.name, type: T.pad, brand: S.brand });
    drawArt(el, kind, 'l', S.brand);
  }
  function liveFrame(gp) {
    var el = $('ctLive'); if (!el || el.hidden) return;
    var parts = el._parts || (el._parts = Array.prototype.slice.call(el.querySelectorAll('[data-b]')));
    for (var i = 0; i < parts.length; i++) {
      var g = parts[i], b = gp.buttons[+g.getAttribute('data-b')]; if (!b) continue;
      if (g.hasAttribute('data-t')) {
        var f = g.querySelector('.t-f'), top = +f.getAttribute('data-top'), h = +f.getAttribute('data-h'), v = Math.max(0, Math.min(1, b.value || (b.pressed ? 1 : 0)));
        f.setAttribute('y', (top + h * (1 - v)).toFixed(1)); f.setAttribute('height', (h * v).toFixed(1));
        g.classList.toggle('on', v > 0.05);
        continue;
      }
      g.classList.toggle('on', b.pressed || b.value > 0.5);
      var side = g.getAttribute('data-s');
      if (side) {
        var k = side === 'R' ? 2 : 0, x = gp.axes[k] || 0, y = gp.axes[k + 1] || 0, d = Math.sqrt(x * x + y * y);
        if (d > 1) { x /= d; y /= d; }
        g.setAttribute('transform', 'translate(' + (x * 8).toFixed(1) + ' ' + (y * 8).toFixed(1) + ')');
      }
    }
  }

  function buildPicker() {
    var groups = $('ctGroups'); if (!groups) return;
    groups.innerHTML = PICK_GROUPS.map(function (g, gi) { return '<button type="button" class="cs-acct-tab" data-g="' + gi + '"><i class="' + PICK_ICON[gi] + '"></i> ' + esc(g) + '</button>'; }).join('');
    groups.addEventListener('click', function (e) { var b = e.target.closest('[data-g]'); if (!b) return; pickGroup = +b.getAttribute('data-g'); pickConsole = null; $('ctPickSearch').value = ''; renderPickList(); });
    if ($('ctCons')) $('ctCons').addEventListener('click', function (e) { var b = e.target.closest('[data-con]'); if (!b) return; pickConsole = b.getAttribute('data-con'); renderPickList(); });
    $('ctPickSearch').addEventListener('input', renderPickList);
    $('ctPickList').addEventListener('click', function (e) { var b = e.target.closest('[data-pk]'); if (b) choose(b.getAttribute('data-pk'), true); });
    var main = $('ctPickMain');
    if (main) {
      var opts = '<option value="">Not listed / not sure</option>';
      PICK_GROUPS.forEach(function (g, gi) {
        var items = CATALOGUE.filter(function (it) { return it.group === gi && it.type !== 'vr2'; })
          .sort(function (a, b) { var ca = consoleOf(a), cb = consoleOf(b); return ((ca ? ca.o : 0) - (cb ? cb.o : 0)) || a.name.localeCompare(b.name); });
        var cur = null;
        items.forEach(function (it) {
          var con = consoleOf(it), label = con ? (con.n.indexOf(g) === 0 ? con.n : g + ' · ' + con.n) : g;
          if (label !== cur) { opts += (cur !== null ? '</optgroup>' : '') + '<optgroup label="' + esc(label) + '">'; cur = label; }
          opts += '<option value="' + esc(it.key) + '">' + esc(it.name) + '</option>';
        });
        if (cur !== null) opts += '</optgroup>';
      });
      main.innerHTML = opts;
      main.addEventListener('change', function () { choose(this.value, true); applyPickToConnected(); });
    }
    var m = /[?&]c=([0-9a-f]{4})(?:-([0-9a-f]{4}))?/i.exec(location.search), chosen = false;
    if (m) { var key = m[1].toLowerCase() + ':' + (m[2] || '').toLowerCase(); var it = CATALOGUE.filter(function (x) { return x.key === key; })[0]; if (it) { pickGroup = it.group; choose(key, false); chosen = true; } }
    if (!chosen) { renderPickList(); setArt(null); }
  }
  function applyPickToConnected() {
    if (!S || !PICKED || PICKED.type === 'vr2' || PICKED.type === T.wii) return;
    S.profile.name = PICKED.name; S.brand = PICKED.brand;
    if (PICKED.type !== S.type) { S.type = PICKED.type; S.guide = null; }
    $('ctName').textContent = PICKED.name;
    buildTypeSelect(); applyType(); lookUp(); summary();
  }
  function choose(key, push) {
    var it = CATALOGUE.filter(function (x) { return x.key === key; })[0] || null, box = $('ctPickInfo');
    PICKED = it ? { key: it.key, name: it.name, type: it.type, brand: it.brand, id: pickId(it) } : null;
    if (push) { try { var u = new URL(location.href); if (it) u.searchParams.set('c', it.key.replace(':', '-').replace(/-$/, '')); else u.searchParams.delete('c'); history.replaceState(null, '', u); } catch (e) { } }
    if (it) { pickGroup = it.group; var pc = consoleOf(it); if (pc) pickConsole = pc.n; }
    renderPickList();
    var main = $('ctPickMain'); if (main && main.value !== (it ? it.key : '')) main.value = it ? it.key : '';
    setArt(it);
    var wii = !!(it && it.type === T.wii), wb = $('ctWiiBox'), st = $('ctStep2');
    if (wb) wb.hidden = !wii;
    if (st) st.textContent = wii ? '2. Pair it with the computer, then press Connect' : '2. Connect it, then press any button on it';
    if (!box) return;
    if (!it) { box.innerHTML = '<h2><i class="fas fa-circle-info"></i> About your controller</h2><p class="ct-help" style="margin:0;">Pick your controller above to see how to connect it, what we\'ll test, whether it can be calibrated, and its repair guides and board.</p>'; return; }
    document.title = it.name + ' tester — CircuitScope';
    var tips = $('ctConnectTips'); if (tips) tips.innerHTML = connectTips(it);
    box.innerHTML = '<h2><i class="' + itemIcon(it) + '"></i> ' + esc(it.name) + ' <span class="ct-sub">' + esc(it.type === 'vr2' ? 'VR controller' : TYPE_NAMES[it.type] || 'Controller') + '</span></h2>' +
      '<b class="ct-lbl">What we\'ll test</b><ul class="ct-help" style="margin:0;padding-left:1.1rem;">' + testList(it).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
      '<b class="ct-lbl">Calibration</b><p class="ct-help" style="margin:0;">' + calNote(it) + '</p>' +
      '<b class="ct-lbl">Repair info</b><div class="ct-links" id="ctPickLinks"><span class="ct-help">Looking it up…</span></div>';
    fetch('/tools/controller/match?id=' + encodeURIComponent(pickId(it)) + '&name=' + encodeURIComponent(it.name) + '&type=' + encodeURIComponent(it.type === 'vr2' ? T.pad : it.type), { headers: { 'X-Requested-With': 'fetch' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var el = $('ctPickLinks'); if (!el || !PICKED || PICKED.key !== it.key) return;
        var html = '';
        ((d && d.boards) || []).forEach(function (b) { html += '<a href="' + esc(b.url) + '"><i class="fas fa-memory"></i> ' + esc(b.name) + (b.model ? ' (' + esc(b.model) + ')' : '') + '<span class="ct-sub">Board: parts, photos and error codes</span></a>'; });
        ((d && d.guides) || []).slice(0, 5).forEach(function (g) { html += '<a href="' + esc(g.url) + '"><i class="fas fa-book"></i> ' + esc(g.title) + '<span class="ct-sub">Guide</span></a>'; });
        el.innerHTML = html || '<span class="ct-help">Not in the database yet — <a href="/user/requestboard">ask for it to be added</a>.</span>';
      }).catch(function () { var el = $('ctPickLinks'); if (el) el.innerHTML = ''; });
  }

  function pick(gp) {
    S = fresh(gp);
    connReset();
    var note = $('ctPickNote');
    if (PICKED && PICKED.type !== 'vr2' && PICKED.type !== T.wii) {
      var i = ids(gp.id), key = i.v + ':' + i.p;
      if (!S.profile.known && (PICKED.key === key || PICKED.key === i.v + ':' || !i.v)) {
        S.profile.name = PICKED.name; S.brand = PICKED.brand; S.type = S.typeAuto = PICKED.type;
      } else if (note && PICKED.key !== key && PICKED.key !== i.v + ':' && S.profile.name !== PICKED.name) {
        note.style.display = ''; note.innerHTML = '<i class="fas fa-circle-info"></i> You picked <b>' + esc(PICKED.name) + '</b>, but a <b>' + esc(S.profile.name) + '</b> connected — showing that one.';
      }
    }
    COL = { line: css('--border', '#888'), txt: css('--text3', '#888'), accent: css('--cs-primary', '#4361ee') };
    $('ctStart').hidden = true; $('ctMain').hidden = false;
    $('ctRawId').textContent = gp.id;
    $('ctName').textContent = S.profile.name;
    buildTypeSelect();
    applyType();
    listPads();
    lookUp();
  }
  function buildTypeSelect() {
    var sel = $('ctType');
    sel.innerHTML = Object.keys(TYPE_NAMES).map(function (k) { return '<option value="' + k + '"' + (k === S.type ? ' selected' : '') + '>' + esc(TYPE_NAMES[k]) + (k === S.typeAuto ? ' (detected)' : '') + '</option>'; }).join('');
  }
  $('ctType').addEventListener('change', function () { if (!S) return; S.type = this.value; S.guide = null; applyType(); lookUp(); });

  function applyType() {
    var t = S.type, gp = navigator.getGamepads()[S.index];
    var isPad = t === T.pad;
    $('ctPadCards').hidden = !isPad;
    $('ctOther').hidden = isPad;
    $('ctNonStd').style.display = isPad && !S.std ? '' : 'none';
    setLive();
    if (isPad) {
      $('ctTLName').textContent = S.brand === 'ps' ? 'L2' : S.brand === 'nin' ? 'ZL' : 'Left trigger (LT)';
      $('ctTRName').textContent = S.brand === 'ps' ? 'R2' : S.brand === 'nin' ? 'ZR' : 'Right trigger (RT)';
      var html = '';
      for (var i = 0; i < S.nb; i++) html += '<div class="ct-b' + (S.tested[i] ? ' done' : '') + '" id="ctB' + i + '">' + esc(nameOf(i)) + '<small>' + esc(groupOf(i)) + '</small></div>';
      $('ctBtns').innerHTML = html;
    }
    var act = gp && gp.vibrationActuator, canRumble = !!(act && (act.playEffect || act.pulse));
    $('ctRumbleCard').hidden = !canRumble && !isPad;
    $('ctRumbleBtns').style.display = canRumble ? '' : 'none';
    if ($('ctRumbleCustom')) $('ctRumbleCustom').style.display = canRumble ? '' : 'none';
    $('ctNoRumble').style.display = canRumble ? 'none' : '';
    $('ctTrigRumble').hidden = !(act && act.effects && act.effects.indexOf && act.effects.indexOf('trigger-rumble') >= 0);
    if (!isPad) buildOther();
    buildHidOffer();
    summary();
  }

  function buildOther() {
    var t = S.type;
    $('ctOtherTitle').innerHTML = '<i class="fas ' + ({ wheel: 'fa-car', flight: 'fa-plane', arcade: 'fa-gamepad', guitar: 'fa-guitar', drums: 'fa-drum', buzz: 'fa-bell', dance: 'fa-shoe-prints', raw: 'fa-sliders' }[t] || 'fa-sliders') + '"></i> ' + esc(TYPE_NAMES[t] || 'Device');
    var v = $('ctVisual'); v.innerHTML = '';
    if (t === T.whl) v.innerHTML = '<div class="ct-wheel"><svg viewBox="-110 -110 220 220" id="ctWheelSvg" aria-label="Wheel position"><circle r="96" fill="none" stroke-width="14" class="ct-wrim"/><rect x="-96" y="-6" width="192" height="12" rx="6" class="ct-wspoke"/><rect x="-6" y="0" width="12" height="90" rx="6" class="ct-wspoke"/><rect x="-6" y="-104" width="12" height="20" rx="3" fill="#dc2626"/></svg><div class="ct-read" id="ctWheelRead">0%</div></div><div id="ctPedals" class="ct-pedals"></div>';
    else if (t === T.fly) v.innerHTML = '<div class="ct-fly"><div><canvas id="ctFlyStick" width="360" height="360" aria-label="Stick position"></canvas><div class="ct-read" id="ctFlyRead"></div></div><div class="ct-hat" id="ctHat" aria-label="Hat switch">' + hatCells() + '</div></div><div id="ctPedals" class="ct-pedals"></div>';
    else if (t === T.arc || t === T.dance) v.innerHTML = '<div class="ct-hat ct-hat-big" id="ctHat" aria-label="Direction">' + hatCells() + '</div><p class="ct-help" style="text-align:center;margin:0.4rem 0 0;">' + (t === T.arc ? 'Every direction you push gets a tick — diagonals too.' : 'Step on each arrow — it lights up and gets a tick.') + '</p>';
    else if (t === T.gtr) v.innerHTML = '<div class="ct-frets" id="ctFrets"></div><div class="ct-row" style="justify-content:center;margin-top:0.6rem;gap:1rem;"><span class="ct-pill" id="ctStrumU">Strum up</span><span class="ct-pill" id="ctStrumD">Strum down</span></div><div id="ctPedals" class="ct-pedals"></div>';
    else if (t === T.drm) v.innerHTML = '<div class="ct-frets ct-drums" id="ctFrets"></div>';
    else if (t === T.buzz) v.innerHTML = buzzHtml();
    else v.innerHTML = '<p class="ct-help" style="margin:0;">All the device\'s buttons and axes are listed below with their live values. Move and press everything to check it.</p>';
    var steps = GUIDES[t];
    $('ctGuideCard').hidden = !steps;
    $('ctRawCard').hidden = t === T.buzz;
    if (steps && !S.guide) startGuide();
    renderGuide();
    renderRaw(true);
    if (t === T.gtr || t === T.drm) renderFrets();
  }
  function hatCells() {
    return ['ul', 'u', 'ur', 'l', '', 'r', 'dl', 'd', 'dr'].map(function (d) {
      var arrow = { ul: '↖', u: '↑', ur: '↗', l: '←', r: '→', dl: '↙', d: '↓', dr: '↘' }[d] || '•';
      return '<div class="ct-hc' + (d ? '' : ' mid') + '" data-dir="' + d + '">' + arrow + '</div>';
    }).join('');
  }
  var BUZZ_KEYS = ['Red buzzer', 'Yellow', 'Green', 'Orange', 'Blue'];
  var BUZZ_COL = ['#dc2626', '#eab308', '#16a34a', '#ea580c', '#2563eb'];
  function buzzHtml() {
    var o = '<div class="ct-buzz">';
    for (var p = 0; p < 4; p++) {
      o += '<div class="ct-bz"><b>Player ' + (p + 1) + '</b>';
      for (var k = 0; k < 5; k++) { var i = p * 5 + k; o += '<div class="ct-bzb' + (k === 0 ? ' big' : '') + (S.tested[i] ? ' done' : '') + '" id="ctB' + i + '" style="--c:' + BUZZ_COL[k] + '">' + (k === 0 ? 'BUZZ' : esc(BUZZ_KEYS[k])) + '</div>'; }
      o += '<button type="button" class="btn btn-sm btn-outline-secondary ct-led" data-led="' + p + '" hidden>Light</button></div>';
    }
    return o + '</div>';
  }

  function startGuide() {
    var steps = GUIDES[S.type]; if (!steps) { S.guide = null; return; }
    var gp = navigator.getGamepads()[S.index];
    S.guide = {
      i: 0, steps: steps.map(function (s) { return { label: s[0], kind: s[1], opt: !!s[2], short: s[3] || null, ok: null, src: null, travel: 0, min: null, max: null }; }),
      rest: gp ? Array.prototype.slice.call(gp.axes) : [], used: {}, claimedAxis: null, reached: false
    };
  }
  function guideStep() { return S.guide && S.guide.steps[S.guide.i]; }
  function nextStep(ok) {
    var st = guideStep(); if (!st) return;
    if (ok !== undefined) st.ok = ok;
    S.guide.i++; S.guide.claimedAxis = null; S.guide.reached = false;
    var gp = navigator.getGamepads()[S.index]; if (gp) S.guide.rest = Array.prototype.slice.call(gp.axes);
    renderGuide(); renderFrets(); summary();
  }
  function renderGuide() {
    var g = S && S.guide; if (!g) return;
    var st = guideStep();
    $('ctGuideNow').innerHTML = st ? '<span class="ct-step-n">' + (g.i + 1) + ' / ' + g.steps.length + '</span> ' + esc(st.label) + (st.opt ? ' <span class="ct-sub">(skip if it hasn\'t got one)</span>' : '')
      : '<span class="ok"><i class="fas fa-circle-check"></i> Guided check finished</span>';
    $('ctGuideBar').style.display = st && isAxisKind(st.kind) ? '' : 'none';
    $('ctGuideSkip').hidden = !st; $('ctGuideNo').hidden = !st;
    $('ctGuideList').innerHTML = g.steps.map(function (s, i) {
      var cls = s.ok === true ? 'ok' : s.ok === false ? 'bad' : s.ok === 'skip' ? 'muted' : i === g.i ? 'now' : '';
      var ic = s.ok === true ? 'fa-circle-check' : s.ok === false ? 'fa-circle-xmark' : s.ok === 'skip' ? 'fa-circle-minus' : i === g.i ? 'fa-circle-dot' : 'fa-circle';
      var extra = s.ok === true && isAxisKind(s.kind) && s.src && s.src.charAt(0) === 'a' ? ' — ' + pct(s.travel) + ' travel' : s.ok === true && s.src ? ' — ' + esc(srcName(s.src)) : '';
      return '<li class="' + cls + '"><i class="fas ' + ic + '"></i> ' + esc(s.label) + '<span class="ct-sub">' + extra + '</span></li>';
    }).join('');
  }
  function srcName(src) { return src.charAt(0) === 'b' ? 'button ' + (+src.slice(1) + 1) : src.charAt(0) === 'd' ? DIR_LABEL[src.slice(1)] || src : src.charAt(0) === 'a' ? 'axis ' + (+src.slice(1) + 1) : src; }
  $('ctGuideSkip').addEventListener('click', function () { if (guideStep()) nextStep('skip'); });
  $('ctGuideNo').addEventListener('click', function () { if (guideStep()) nextStep(false); });
  $('ctGuideRestart').addEventListener('click', function () { if (S) { startGuide(); renderGuide(); renderFrets(); summary(); } });

  function guideFrame(gp, edges, dir, dirEdge) {
    var g = S.guide, st = guideStep(); if (!g || !st) return;
    if (st.kind === 'b' || st.kind === 'd') {
      var src = null;
      if (st.kind === 'd') { if (dirEdge && dir.length === 2) src = 'd' + dir; }
      else {
        for (var k = 0; k < edges.length; k++) if (!g.used['b' + edges[k]]) { src = 'b' + edges[k]; break; }
        if (!src && dirEdge && dir.length === 1 && !g.used['d' + dir]) src = 'd' + dir;
      }
      if (src) { st.src = src; g.used[src] = true; nextStep(true); }
      return;
    }
    var rest = g.rest, best = -1, bestD = 0;
    for (var a = 0; a < gp.axes.length; a++) {
      if (S.hats[a] || g.used['a' + a]) continue;
      var dd = Math.abs((gp.axes[a] || 0) - (rest[a] || 0));
      if (dd > bestD) { bestD = dd; best = a; }
    }
    if (g.claimedAxis == null) {
      if (best >= 0 && bestD > 0.4) { g.claimedAxis = best; st.src = 'a' + best; st.min = st.max = gp.axes[best]; st.rest = rest[best] || 0; }
      else if (st.kind === 'ta' && edges.length) { var sb = 'b' + edges[0]; if (!g.used[sb]) { st.src = sb; st.travel = 1; g.used[sb] = true; nextStep(true); } }
      $('ctGuideFill').style.width = '0%';
      return;
    }
    var ca = g.claimedAxis, v = gp.axes[ca] || 0, r = rest[ca] || 0;
    st.min = Math.min(st.min, v); st.max = Math.max(st.max, v);
    var travel, back = Math.abs(v - r) < 0.12;
    if (st.kind === 'a2') travel = Math.min(1, Math.min(st.max - r, r - st.min));
    else if (st.kind === 'ar') { travel = Math.min(1, (st.max - st.min) / 2); back = true; }
    else travel = Math.min(1, Math.max(Math.abs(st.max - r), Math.abs(st.min - r)) / (Math.abs(r) > 0.85 ? 2 : 1));
    st.travel = Math.max(0, travel);
    $('ctGuideFill').style.width = (st.travel * 100) + '%';
    if (st.travel >= 0.95) g.reached = true;
    if (g.reached && back) { g.used['a' + ca] = true; nextStep(true); }
  }
  function guideSrcFor(label) {
    if (!S.guide) return null;
    for (var i = 0; i < S.guide.steps.length; i++) if (S.guide.steps[i].label === label && S.guide.steps[i].ok === true) return S.guide.steps[i].src;
    return null;
  }
  function srcDown(src, gp, dir) {
    if (!src) return false;
    if (src.charAt(0) === 'b') { var b = gp.buttons[+src.slice(1)]; return !!b && (b.pressed || b.value > 0.5); }
    if (src.charAt(0) === 'd') return dir.indexOf(src.slice(1)) >= 0 && (src.length === 2 ? dir === src.slice(1) : true);
    return false;
  }
  function renderFrets() {
    if (!S || (S.type !== T.gtr && S.type !== T.drm)) return;
    var el = $('ctFrets'); if (!el) return;
    var labels = (GUIDES[S.type] || []).map(function (s) { return s[0]; }).filter(function (l) { return GUIDE_COLOURS[l]; });
    el.innerHTML = labels.map(function (l) {
      var src = guideSrcFor(l);
      return '<div class="ct-fret' + (src ? ' mapped' : '') + '" data-label="' + esc(l) + '" style="--c:' + GUIDE_COLOURS[l] + '">' + esc(l.replace(/ (fret|pad)$/, '').replace(' / pad', '')) + '<small>' + (src ? esc(srcName(src)) : 'not found yet') + '</small></div>';
    }).join('');
  }

  var rawBuilt = false;
  function renderRaw(rebuild) {
    var gp = navigator.getGamepads()[S.index]; if (!gp) return;
    if (rebuild || !rawBuilt) {
      var b = '';
      if (S.type !== T.buzz)
        for (var i = 0; i < gp.buttons.length; i++) b += '<div class="ct-b' + (S.tested[i] ? ' done' : '') + '" id="ctB' + i + '">' + (i + 1) + '<small>button</small></div>';
      $('ctRawBtns').innerHTML = b;
      var a = '';
      for (var k = 0; k < gp.axes.length; k++) a += '<div class="ct-axrow"><span class="ct-axn" id="ctAxN' + k + '">Axis ' + (k + 1) + '</span><div class="ct-axbar"><i id="ctAxR' + k + '"></i><b id="ctAxV' + k + '"></b></div><span class="ct-read" id="ctAxT' + k + '"></span></div>';
      $('ctRawAxes').innerHTML = a || '<p class="ct-help" style="margin:0;">No axes.</p>';
      rawBuilt = true;
    }
  }
  function axisLabel(k) {
    if (S.hats[k]) return 'Hat switch';
    if (S.guide) for (var i = 0; i < S.guide.steps.length; i++) { var s = S.guide.steps[i]; if (s.src === 'a' + k && s.ok === true) return s.short || s.label; }
    if (S.type === T.whl && k === 0) return 'Wheel';
    if (S.type === T.fly && k < 2) return k ? 'Stick Y' : 'Stick X';
    return 'Axis ' + (k + 1);
  }

  var test = null;
  function msg(t, cls) { var m = $(S && S.type === T.pad ? 'ctTestMsg' : 'ctNoiseMsg'); if (m) { m.textContent = t; m.className = 'ct-help ' + (cls || ''); } }
  function countdown(then) {
    var n = 3; msg('Let go of everything… starting in ' + n);
    var iv = setInterval(function () { n--; if (n > 0) { msg('Let go of everything… starting in ' + n); return; } clearInterval(iv); then(); }, 1000);
  }
  $('ctNoise').addEventListener('click', function () {
    if (!S) return;
    countdown(function () { test = { kind: 'noise', until: performance.now() + 3000, samples: [], buttons: {} }; msg('Measuring — hands (and feet) off…', 'warn'); });
  });
  function finishNoise() {
    var out = [];
    var n = test.samples.length ? test.samples[0].length : 0;
    for (var a = 0; a < n; a++) {
      if (S.hats[a]) continue;
      var vals = test.samples.map(function (s) { return s[a]; });
      var mean = vals.reduce(function (x, y) { return x + y; }, 0) / vals.length;
      var sd = Math.sqrt(vals.reduce(function (x, y) { return x + (y - mean) * (y - mean); }, 0) / vals.length);
      var range = Math.max.apply(null, vals) - Math.min.apply(null, vals);
      out.push({ axis: a, label: axisLabel(a), mean: +mean.toFixed(3), sd: +sd.toFixed(4), range: +range.toFixed(3), verdict: range <= 0.02 ? 'ok' : range <= 0.06 ? 'warn' : 'bad' });
    }
    S.noise = out; S.stuck = test.buttons;
    Object.keys(S.stuck).forEach(function (i) { var el = $('ctB' + i); if (el) el.classList.add('stuck'); });
    test = null;
    var bad = out.some(function (o) { return o.verdict === 'bad'; });
    msg(bad ? 'Done — some axes are jumpy, see the results.' : 'Done — everything held still.', bad ? 'bad' : 'ok');
    summary();
  }

  $('ctDrift').addEventListener('click', function () {
    if (!S) return;
    countdown(function () { test = { kind: 'drift', until: performance.now() + 3000, samples: [[], []], buttons: {} }; msg('Measuring — hands off…', 'warn'); });
  });
  $('ctCirc').addEventListener('click', function () {
    if (!S) return;
    S.circOn = !S.circOn;
    if (S.circOn) { S.reach = [new Array(72).fill(0), new Array(72).fill(0)]; msg('Roll each stick slowly round its outer edge 3 times, then press this button again.', 'warn'); this.innerHTML = '<i class="fas fa-stop"></i> Finish circularity test'; }
    else { finishCirc(); this.innerHTML = '<i class="fas fa-circle-notch"></i> Circularity test'; msg(''); }
  });
  $('ctClear').addEventListener('click', function () { if (S) { S.trail = [[], []]; S.reach = [new Array(72).fill(0), new Array(72).fill(0)]; } });
  function finishDrift() {
    for (var s = 0; s < 2; s++) {
      var sm = test.samples[s]; if (!sm.length) continue;
      var mx = 0, sum = 0; sm.forEach(function (d) { mx = Math.max(mx, d); sum += d; });
      S.drift[s] = { mean: +(sum / sm.length).toFixed(3), max: +mx.toFixed(3) };
    }
    S.stuck = test.buttons;
    Object.keys(S.stuck).forEach(function (i) { var el = $('ctB' + i); if (el) el.classList.add('stuck'); });
    test = null;
    var bad = S.drift.some(function (d) { return d && d.max > 0.12; });
    msg(bad ? 'Done — drift found, see the results.' : 'Done.', bad ? 'bad' : 'ok');
    verdicts(); summary();
  }
  function finishCirc() {
    for (var s = 0; s < 2; s++) {
      var r = S.reach[s], hit = r.filter(function (v) { return v > 0.3; });
      if (hit.length < 54) { S.circ[s] = null; continue; }
      var err = hit.reduce(function (a, v) { return a + Math.abs(1 - Math.min(v, 1.2)); }, 0) / hit.length;
      S.circ[s] = { err: +(err * 100).toFixed(1), shortSpots: r.filter(function (v) { return v > 0.3 && v < 0.85; }).length, covered: Math.round(hit.length / 72 * 100) };
    }
    verdicts(); summary();
  }
  function driftWord(d) { return !d ? '' : d.max <= 0.06 ? 'ok' : d.max <= 0.12 ? 'warn' : 'bad'; }
  function circWord(c) { return !c ? '' : c.err <= 8 && c.shortSpots <= 4 ? 'ok' : c.err <= 15 ? 'warn' : 'bad'; }
  function verdicts() {
    ['L', 'R'].forEach(function (k, s) {
      var d = S.drift[s], c = S.circ[s], out = [];
      if (d) { var w = driftWord(d); out.push('<span class="' + w + '">' + (w === 'ok' ? 'No drift' : w === 'warn' ? 'Slight drift' : 'Drift') + ' (rests at ' + d.max.toFixed(2) + ')</span>'); }
      if (c) { var w2 = circWord(c); out.push('<span class="' + w2 + '">' + (w2 === 'ok' ? 'Round' : w2 === 'warn' ? 'A bit uneven' : 'Uneven') + ' (' + c.err + '% off)</span>'); }
      $('ctVer' + k).innerHTML = out.join(' · ');
    });
  }
  function drawStick(cv, x, y, reach, trail) {
    var c = cv.getContext('2d'), W = cv.width, R = W / 2 - 18, cx = W / 2, cy = W / 2;
    c.clearRect(0, 0, W, W);
    c.lineWidth = 2; c.strokeStyle = COL.line;
    c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
    c.setLineDash([6, 6]); c.beginPath(); c.arc(cx, cy, R * 0.1, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy - R); c.lineTo(cx, cy + R); c.stroke();
    if (reach && reach.some(function (r) { return r > 0; })) {
      c.strokeStyle = '#16a34a'; c.lineWidth = 3; c.beginPath();
      for (var k = 0; k <= 72; k++) { var a = (k % 72) * 5 * Math.PI / 180, r = reach[k % 72] * R; var px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r; if (k === 0) c.moveTo(px, py); else c.lineTo(px, py); }
      c.stroke();
    }
    if (trail) { c.fillStyle = COL.txt; for (var i = 0; i < trail.length; i++) { c.globalAlpha = 0.15 + 0.5 * i / trail.length; c.fillRect(cx + trail[i][0] * R - 2, cy + trail[i][1] * R - 2, 4, 4); } c.globalAlpha = 1; }
    c.fillStyle = COL.accent; c.beginPath(); c.arc(cx + Math.max(-1.1, Math.min(1.1, x)) * R, cy + Math.max(-1.1, Math.min(1.1, y)) * R, 13, 0, Math.PI * 2); c.fill();
  }

  $('ctRumbleBtns').addEventListener('click', function (e) {
    var b = e.target.closest('[data-rumble]'); if (!b || !S) return;
    var gp = navigator.getGamepads()[S.index]; var act = gp && gp.vibrationActuator; if (!act) return;
    var k = b.getAttribute('data-rumble');
    var p = k === 'trigger' ? { duration: 800, leftTrigger: 1, rightTrigger: 1, strongMagnitude: 0, weakMagnitude: 0 }
                            : { duration: 800, startDelay: 0, strongMagnitude: k === 'weak' ? 0 : 1, weakMagnitude: k === 'strong' ? 0 : 1 };
    try { act.playEffect ? act.playEffect(k === 'trigger' ? 'trigger-rumble' : 'dual-rumble', p) : act.pulse(1, 800); } catch (er) { }
    S.rumbleTried = true; summary();
  });
  document.addEventListener('change', function (e) { if (e.target.name === 'ctFelt' && S) { S.felt = e.target.value; summary(); } });

  function actuator() { var gp = S && navigator.getGamepads()[S.index]; return gp && gp.vibrationActuator; }
  var rumbleTimers = [];
  function rumbleStop() { rumbleTimers.forEach(clearTimeout); rumbleTimers = []; var a = actuator(); try { if (a && a.reset) a.reset(); } catch (e) { } }
  function rumblePlay(steps) {
    var a = actuator(); if (!a) return;
    rumbleStop();
    var t = 0;
    steps.forEach(function (s) {
      rumbleTimers.push(setTimeout(function () {
        try { a.playEffect ? a.playEffect('dual-rumble', { duration: s[2], startDelay: 0, strongMagnitude: s[0], weakMagnitude: s[1] }) : a.pulse(Math.max(s[0], s[1]), s[2]); } catch (e) { }
      }, t));
      t += s[2] + (s[3] || 0);
    });
    S.rumbleTried = true; summary();
  }
  var PATTERNS = {
    pulse: [[1, 1, 150, 150], [1, 1, 150, 150], [1, 1, 150, 0]],
    alt: [[1, 0, 300, 100], [0, 1, 300, 100], [1, 0, 300, 100], [0, 1, 300, 0]],
    ramp: [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1].map(function (v) { return [v, v, 250, 0]; }),
    heart: [[1, 0.6, 120, 120], [0.6, 0.3, 120, 500], [1, 0.6, 120, 120], [0.6, 0.3, 120, 0]]
  };
  var rc = $('ctRumbleCustom');
  if (rc) {
    function rv(id) { return (+$(id).value || 0) / 100; }
    ['ctRStrong', 'ctRWeak'].forEach(function (id) { $(id).addEventListener('input', function () { $(id + 'V').textContent = this.value + '%'; }); });
    rc.addEventListener('click', function (e) {
      var b = e.target.closest('[data-rp]'); if (!b || !S) return;
      var k = b.getAttribute('data-rp');
      if (k === 'stop') { rumbleStop(); return; }
      if (k === 'play') { var ms = +$('ctRDur').value || 1000; rumblePlay([[rv('ctRStrong'), rv('ctRWeak'), ms, 0]]); return; }
      if (PATTERNS[k]) rumblePlay(PATTERNS[k]);
    });
  }

  var CONN;
  function connReset() { CONN = { stamps: [], lastTs: null, lastAt: 0, lastAxes: null, prevMoved: false, moveStart: 0, lastMove: 0, gaps: 0, longest: 0 }; connPaint(true); }
  connReset();
  function connSample() {
    if (!S || S.wii) return;
    var gp = navigator.getGamepads()[S.index]; if (!gp || !gp.connected) return;
    connFrame(gp);
  }
  setInterval(connSample, 4);
  function connFrame(gp) {
    var now = performance.now(), ts = gp.timestamp;
    if (ts !== CONN.lastTs) {
      var ax = Array.prototype.slice.call(gp.axes, 0, 4), moved = false;
      if (CONN.lastAxes) for (var a = 0; a < ax.length; a++) if (!S.hats[a] && Math.abs((ax[a] || 0) - (CONN.lastAxes[a] || 0)) > 0.01) moved = true;
      if (moved) {
        if (now - CONN.lastMove > 200) { CONN.moveStart = now; CONN.stamps = []; }
        if (CONN.prevMoved && CONN.lastAt) {
          var gap = now - CONN.lastAt;
          if (gap > CONN.longest) CONN.longest = gap;
          if (gap > 60) CONN.gaps++;
        }
        CONN.stamps.push(now); CONN.lastMove = now;
      }
      CONN.prevMoved = moved; CONN.lastTs = ts; CONN.lastAt = now; CONN.lastAxes = ax;
    }
    while (CONN.stamps.length && now - CONN.stamps[0] > 1000) CONN.stamps.shift();
    if (now - CONN.lastMove < 100 && now - CONN.moveStart >= 1000 && CONN.stamps.length > 5)
      S.conn = { rate: Math.max(CONN.stamps.length, (S.conn && S.conn.rate) || 0), gaps: CONN.gaps, longestMs: Math.round(CONN.longest) };
    connPaint();
  }
  var connPainted = 0;
  function connPaint(force) {
    var now = performance.now(); if (!force && now - connPainted < 250) return; connPainted = now;
    var el = $('ctConnStats'); if (!el) return;
    var moving = now - CONN.lastMove < 500;
    var c = S && S.conn;
    var word = !c ? '' : c.gaps === 0 && c.rate >= 55 ? 'ok' : c.gaps <= 2 && c.rate >= 30 ? 'warn' : 'bad';
    el.innerHTML = !c ? '<span class="ct-help">Move a stick round in circles for a few seconds…</span>' :
      '<div><b>' + (c.rate >= 245 ? '250+' : c.rate) + '</b><span>updates a second (best)' + (moving ? '' : ', last measured') + '</span></div>' +
      '<div><b>' + c.longestMs + ' ms</b><span>longest gap while moving</span></div>' +
      '<div><b class="' + (c.gaps ? 'bad' : 'ok') + '">' + c.gaps + '</b><span>hiccups (gaps over 60 ms)</span></div>' +
      '<p class="ct-verdict ' + word + '" style="grid-column:1/-1;margin:0;">' + (word === 'ok' ? 'Steady connection.' : word === 'warn' ? 'A few small hiccups — fine for most games.' :
        'Choppy — on Bluetooth try moving closer, a USB cable, or away from Wi-Fi routers and USB 3 ports.') + '</p>';
  }
  if ($('ctConnReset')) $('ctConnReset').addEventListener('click', function () { if (S) { S.conn = null; connReset(); } });

  var LOG = [], logStart = 0, downAt = {};
  function logInput(i, down) {
    var box = $('ctLog'); if (!box || !S) return;
    var now = performance.now(); if (!logStart) logStart = now;
    var name = nameOf(i), line;
    if (down) { downAt[i] = now; line = '<b>' + esc(name) + '</b> pressed'; }
    else { line = esc(name) + ' released' + (downAt[i] ? ' <span class="ct-sub">held ' + Math.round(now - downAt[i]) + ' ms</span>' : ''); delete downAt[i]; }
    LOG.unshift('<li><code>' + ((now - logStart) / 1000).toFixed(3) + 's</code> ' + line + '</li>');
    if (LOG.length > 40) LOG.length = 40;
    box.innerHTML = LOG.join('');
  }
  if ($('ctLogClear')) $('ctLogClear').addEventListener('click', function () { LOG = []; logStart = 0; $('ctLog').innerHTML = ''; });

  var HID_OK = 'hid' in navigator;
  function hidKind() {
    var i = ids(S.id);
    if (i.v === '054c' && (i.p === '0ce6' || i.p === '0df2')) return 'dualsense';
    if (i.v === '054c' && (i.p === '05c4' || i.p === '09cc' || i.p === '0ba0')) return 'ds4';
    if (S.type === T.buzz) return 'buzz';
    if (S.type === T.pad && S.brand === 'ps' && /dualsense/i.test(S.id)) return 'dualsense';
    return null;
  }
  function buildHidOffer() {
    var kind = hidKind();
    $('ctHidCard').hidden = !kind;
    if (!kind) return;
    $('ctHidTitle').textContent = kind === 'buzz' ? 'Buzzer lights' : kind === 'dualsense' ? 'Touchpad, motion, battery, firmware, lights, triggers, speaker and mic' : 'Touchpad, motion, battery, firmware and lights';
    $('ctHidIntro').innerHTML = !HID_OK ? 'These extra tests need <b>Chrome or Edge on a computer</b>.'
      : kind === 'buzz' ? 'Chrome and Edge can switch on each buzzer\'s red light. Press <b>Connect</b> and choose the buzzers in the box that appears.'
      : 'Chrome and Edge can read the touchpad, motion sensors and battery, and set the light bar' + (kind === 'dualsense' ? ', mic light and adaptive triggers' : '') + '. Press <b>Connect</b> and choose the controller in the box that appears' + (kind === 'dualsense' ? ' (lights and triggers need a USB cable)' : '') + '.';
    $('ctHidConnect').hidden = !HID_OK || !!S.hid;
  }
  $('ctHidConnect').addEventListener('click', function () {
    var kind = hidKind(); if (!kind || !HID_OK) return;
    var filters = kind === 'buzz' ? [{ vendorId: 0x054c, productId: 0x0002 }, { vendorId: 0x054c, productId: 0x1000 }]
      : [{ vendorId: 0x054c, productId: 0x0ce6 }, { vendorId: 0x054c, productId: 0x0df2 }, { vendorId: 0x054c, productId: 0x05c4 }, { vendorId: 0x054c, productId: 0x09cc }, { vendorId: 0x054c, productId: 0x0ba0 }];
    navigator.hid.requestDevice({ filters: filters }).then(function (devs) {
      var dev = devs && devs[0]; if (!dev) return;
      return (dev.opened ? Promise.resolve() : dev.open()).then(function () { startHid(kind, dev); });
    }).catch(function (e) { $('ctHidMsg').textContent = 'Couldn\'t connect: ' + (e && e.message || e); });
  });

  function startHid(kind, dev) {
    S.hid = { kind: kind, dev: dev, bt: false, touchGrid: new Array(16 * 9).fill(0), touches: [], gyro: null, accel: null, gyroMax: 0, battery: null, charging: null,
              results: {}, packets: 0 };
    $('ctHidConnect').hidden = true;
    $('ctHidMsg').innerHTML = '<span class="ok"><i class="fas fa-link"></i> Connected to ' + esc(dev.productName || 'the controller') + '</span>';
    var p = $('ctHidPanel'); p.hidden = false;
    if (kind === 'buzz') {
      p.innerHTML = '<p class="ct-help" style="margin:0 0 0.4rem;">Press a button to light that buzzer. Did each one light up?</p><div class="ct-row">' +
        [0, 1, 2, 3].map(function (i) { return '<button type="button" class="btn btn-sm btn-secondary" data-bled="' + i + '">Player ' + (i + 1) + '</button>'; }).join('') +
        '<button type="button" class="btn btn-sm btn-secondary" data-bled="all">All</button><button type="button" class="btn btn-sm btn-outline-secondary" data-bled="off">Off</button></div>' +
        '<div class="ct-row" style="margin-top:0.5rem;"><span class="ct-help">All lights work?</span><label class="ct-help"><input type="radio" name="ctLeds" value="yes"> Yes</label><label class="ct-help"><input type="radio" name="ctLeds" value="no"> No</label></div>';
      p.addEventListener('click', function (e) {
        var b = e.target.closest('[data-bled]'); if (!b) return;
        var w = b.getAttribute('data-bled'), l = [0, 0, 0, 0];
        if (w === 'all') l = [1, 1, 1, 1]; else if (w !== 'off') l[+w] = 1;
        dev.sendReport(0, new Uint8Array([0x00, l[0] ? 0xff : 0, l[1] ? 0xff : 0, l[2] ? 0xff : 0, l[3] ? 0xff : 0, 0x00, 0x00])).catch(function () { });
        S.hid.results.ledsTried = true; summary();
      });
      p.addEventListener('change', function (e) { if (e.target.name === 'ctLeds') { S.hid.results.ledsWork = e.target.value; summary(); } });
      return;
    }
    p.innerHTML =
      '<div class="ct-hidgrid"><div><b class="ct-lbl">Touchpad</b><canvas id="ctTouch" width="480" height="270" aria-label="Touchpad"></canvas>' +
      '<div class="ct-help" id="ctTouchMsg">Slide a finger over the whole touchpad — grey squares are places it hasn\'t felt your finger yet.</div>' +
      '<button type="button" class="btn btn-sm btn-outline-secondary" id="ctTouchClear" style="margin-top:0.3rem;">Start again</button></div>' +
      '<div><b class="ct-lbl">Motion</b><div class="ct-read" id="ctGyro">—</div><div class="ct-help" id="ctGyroMsg">Tilt and turn the controller: all three numbers should change.</div>' +
      '<b class="ct-lbl" style="margin-top:0.7rem;">Battery</b><div id="ctBatt" class="ct-read">—</div>' +
      '<b class="ct-lbl" style="margin-top:0.7rem;">Firmware</b><div id="ctFw" class="ct-read">—</div>' +
      '<b class="ct-lbl" style="margin-top:0.7rem;">Light bar</b><div class="ct-row"><input type="color" id="ctLight" value="#1e90ff" aria-label="Light bar colour" /><button type="button" class="btn btn-sm btn-secondary" id="ctLightSet">Set colour</button></div>' +
      (kind === 'dualsense' ? '<b class="ct-lbl" style="margin-top:0.7rem;">Mic light</b><div class="ct-row"><button type="button" class="btn btn-sm btn-secondary" data-mic="1">On</button><button type="button" class="btn btn-sm btn-outline-secondary" data-mic="0">Off</button></div>' +
        '<b class="ct-lbl" style="margin-top:0.7rem;">Adaptive triggers</b><div class="ct-row"><button type="button" class="btn btn-sm btn-secondary" data-trig="light">Light</button><button type="button" class="btn btn-sm btn-secondary" data-trig="firm">Firm</button><button type="button" class="btn btn-sm btn-secondary" data-trig="click">Click halfway</button><button type="button" class="btn btn-sm btn-outline-secondary" data-trig="off">Off</button></div>' +
        '<div class="ct-row" style="margin-top:0.3rem;"><span class="ct-help">Did L2 and R2 push back?</span><label class="ct-help"><input type="radio" name="ctTrigFelt" value="yes"> Yes</label><label class="ct-help"><input type="radio" name="ctTrigFelt" value="no"> No</label></div>' +
        '<b class="ct-lbl" style="margin-top:0.7rem;">Speaker and microphone <span class="ct-help">(USB cable)</span></b><div class="ct-row"><button type="button" class="btn btn-sm btn-secondary" id="ctSpk"><i class="fas fa-volume-high"></i> Test speaker and mic</button></div>' +
        '<div class="ct-help" id="ctSpkMsg"></div><div class="sd-meter" id="ctMicBar" hidden style="height:10px;border-radius:5px;background:var(--bg4);overflow:hidden;margin-top:0.3rem;"><div style="height:100%;width:0;background:#16a34a;transition:width .05s;"></div></div>' +
        '<div class="ct-row" id="ctSpkAsk" hidden style="margin-top:0.3rem;"><span class="ct-help">Did the chime come from the controller?</span><label class="ct-help"><input type="radio" name="ctSpkHeard" value="yes"> Yes</label><label class="ct-help"><input type="radio" name="ctSpkHeard" value="no"> No</label></div>' : '') +
      '<div class="ct-row" style="margin-top:0.5rem;"><span class="ct-help">Light bar' + (kind === 'dualsense' ? ' and mic light' : '') + ' work?</span><label class="ct-help"><input type="radio" name="ctLightOk" value="yes"> Yes</label><label class="ct-help"><input type="radio" name="ctLightOk" value="no"> No</label></div>' +
      '<div class="ct-help" id="ctHidOut"></div></div></div>';
    $('ctTouchClear').addEventListener('click', function () { S.hid.touchGrid.fill(0); });
    if ($('ctSpk')) $('ctSpk').addEventListener('click', speakerTest);
    $('ctLightSet').addEventListener('click', function () { var c = $('ctLight').value; hidOut({ light: [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)] }); S.hid.results.lightTried = true; summary(); });
    p.addEventListener('click', function (e) {
      var m = e.target.closest('[data-mic]'); if (m) { hidOut({ mic: m.getAttribute('data-mic') === '1' }); S.hid.results.lightTried = true; }
      var t = e.target.closest('[data-trig]'); if (t) { hidOut({ trig: t.getAttribute('data-trig') }); S.hid.results.trigTried = true; summary(); }
    });
    p.addEventListener('change', function (e) {
      if (e.target.name === 'ctTrigFelt') S.hid.results.trigFelt = e.target.value;
      if (e.target.name === 'ctLightOk') S.hid.results.lightOk = e.target.value;
      if (e.target.name === 'ctSpkHeard') S.hid.results.speaker = e.target.value;
      summary();
    });
    dev.addEventListener('inputreport', onHidReport);
    if (kind === 'dualsense') dev.receiveFeatureReport(0x05).catch(function () { });
    if (kind === 'ds4') dev.receiveFeatureReport(0x02).catch(function () { });
    readSerial(kind, dev);
    readFirmware(kind, dev);
    requestAnimationFrame(drawTouch);
  }

  function readFirmware(kind, dev) {
    var hex = function (n, w) { return '0x' + ('00000000' + (n >>> 0).toString(16)).slice(-w); };
    var txt = function (d, a, b) { var t = ''; for (var i = a; i < b && i < d.byteLength; i++) { var c = d.getUint8(i); if (c >= 32 && c < 127) t += String.fromCharCode(c); } return t.trim(); };
    var p = kind === 'dualsense' ? dev.receiveFeatureReport(0x20).then(function (d) {
        if (d.byteLength < 32) return null;
        return { hw: hex(d.getUint32(24, true), 8), fw: hex(d.getUint32(28, true), 8), built: (txt(d, 1, 12) + ' ' + txt(d, 12, 20)).trim(), update: d.byteLength >= 46 ? hex(d.getUint16(44, true), 4) : null };
      })
      : kind === 'ds4' ? dev.receiveFeatureReport(0xa3).then(function (d) {
        if (d.byteLength < 43) return null;
        return { hw: hex(d.getUint16(35, true), 4), fw: hex(d.getUint16(41, true), 4), built: (txt(d, 1, 17) + ' ' + txt(d, 17, 33)).trim() };
      }) : null;
    if (!p) return;
    p.then(function (f) {
      if (!f || !S || !S.hid) return;
      S.hid.firmware = f;
      var el = $('ctFw'); if (el) el.textContent = 'Firmware ' + f.fw + (f.update ? ' (update ' + f.update + ')' : '') + ' · hardware ' + f.hw + (f.built ? ' · built ' + f.built : '');
      summary();
    }).catch(function () { var el = $('ctFw'); if (el) el.textContent = 'Not readable over this connection — try a USB cable.'; });
  }

  function speakerTest() {
    var msg = $('ctSpkMsg'), bar = $('ctMicBar'), ask = $('ctSpkAsk');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.textContent = 'This browser can\'t reach sound devices.'; return; }
    msg.textContent = 'Allow the microphone when the browser asks, so it can find the controller\'s speaker and mic…';
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (first) {
      return navigator.mediaDevices.enumerateDevices().then(function (devs) {
        first.getTracks().forEach(function (t) { t.stop(); });
        var re = /dualsense|wireless controller/i;
        var inp = devs.find(function (d) { return d.kind === 'audioinput' && re.test(d.label); });
        var out = devs.find(function (d) { return d.kind === 'audiooutput' && re.test(d.label); });
        if (!inp && !out) { msg.innerHTML = 'The controller\'s speaker and mic weren\'t found. Connect it with a <b>USB cable</b> — over Bluetooth the computer can\'t use them.'; return; }
        if (out) {
          var rate = 24000, n = Math.round(rate * 0.9), buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
          var w = function (o, str) { for (var i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
          w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
          v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
          for (var i = 0; i < n; i++) { var t = i / rate, f = t < 0.45 ? 880 : 1320, env = Math.min(1, (t % 0.45) * 40) * Math.max(0, 1 - (t % 0.45) / 0.45); v.setInt16(44 + i * 2, Math.sin(2 * Math.PI * f * t) * env * 26000, true); }
          var a = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
          var play = function () { a.play().then(function () { ask.hidden = false; }).catch(function () { }); };
          if (a.setSinkId) a.setSinkId(out.deviceId).then(play).catch(function () { msg.textContent = 'The browser couldn\'t send sound to the controller.'; });
          else msg.textContent = 'This browser can\'t choose where sound plays — set the controller as the sound output in your computer\'s settings and use the speaker tester.';
        }
        if (!inp) { msg.textContent = out ? 'Playing a chime through the controller. Its microphone wasn\'t found.' : msg.textContent; return; }
        return navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: inp.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(function (st) {
          msg.innerHTML = (out ? 'Playing a chime through the controller. ' : '') + '<b>Speak towards the controller</b> for a few seconds…';
          var ac = new (window.AudioContext || window.webkitAudioContext)(), an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(st).connect(an);
          var data = new Float32Array(an.fftSize), peak = -100, t0 = performance.now(); bar.hidden = false;
          (function tick() {
            an.getFloatTimeDomainData(data); var sum = 0; for (var k = 0; k < data.length; k++) sum += data[k] * data[k];
            var db = 20 * Math.log10(Math.sqrt(sum / data.length) || 1e-6); peak = Math.max(peak, db);
            bar.firstChild.style.width = Math.max(0, Math.min(100, (db + 70) / 70 * 100)) + '%';
            if (performance.now() - t0 < 6000) { requestAnimationFrame(tick); return; }
            st.getTracks().forEach(function (tr) { tr.stop(); }); ac.close(); bar.hidden = true;
            S.hid.results.mic = peak > -50 ? 'ok' : 'silent';
            msg.innerHTML = peak > -50 ? '<span class="ok">The microphone heard you (loudest ' + peak.toFixed(0) + ' dB).</span>' : '<span class="bad">The microphone stayed silent — the mic, its flex cable or the controller\'s board.</span>';
            summary();
          })();
        });
      });
    }).catch(function (e) { msg.textContent = e && e.name === 'NotAllowedError' ? 'Microphone access was blocked — allow it in the address bar to test the controller\'s speaker and mic.' : 'Couldn\'t open the sound devices.'; });
  }

  function readSerial(kind, dev) {
    function size(id) { var n = 0; (dev.collections || []).forEach(function (c) { (c.featureReports || []).forEach(function (r) { if (r.reportId === id) (r.items || []).forEach(function (it) { n += (it.reportCount || 0) * (it.reportSize || 8) / 8; }); }); }); return n; }
    function pad(id, arr) { var out = new Uint8Array(Math.max(arr.length, size(id))); out.set(arr); return out; }
    function done(v) { if (!v || !S || !S.hid) return; S.hid.serial = v; var el = $('ctSerial'); if (el && !el.value) el.value = v; scheduleSave(); }
    var p;
    if (kind === 'dualsense' && size(0x80)) p = dev.sendFeatureReport(0x80, pad(0x80, [1, 19])).then(function () { return dev.receiveFeatureReport(0x81); })
      .then(function (d) { if (d.getUint8(1) === 1 && d.getUint8(2) === 19 && d.getUint8(3) === 2) return new TextDecoder().decode(d.buffer.slice(4, 21)).replace(/\0/g, '').trim(); });
    else if (kind === 'ds4' && size(0x12)) p = dev.receiveFeatureReport(0x12).then(function (d) { var b = []; for (var i = 6; i >= 1; i--) b.push(('0' + d.getUint8(i).toString(16)).slice(-2)); return b.join(':'); });
    if (p) p.then(done).catch(function () { });
  }

  function onHidReport(e) {
    var H = S && S.hid; if (!H) return;
    var d = e.data, id = e.reportId, o;
    H.packets++;
    if (H.kind === 'dualsense') {
      if (id === 0x01 && d.byteLength >= 60) { o = 0; H.bt = false; }
      else if (id === 0x31 && d.byteLength >= 70) { o = 1; H.bt = true; }
      else return;
      H.gyro = [d.getInt16(o + 15, true), d.getInt16(o + 17, true), d.getInt16(o + 19, true)];
      H.accel = [d.getInt16(o + 21, true), d.getInt16(o + 23, true), d.getInt16(o + 25, true)];
      H.touches = [touchAt(d, o + 32), touchAt(d, o + 36)].filter(Boolean);
      var st = d.getUint8(o + 52); H.battery = Math.min(100, (st & 0x0f) * 10 + 5); H.charging = (st >> 4) === 1 ? 'charging' : (st >> 4) === 2 ? 'full' : 'on battery';
      H.touchW = 1920; H.touchH = 1080;
    } else if (H.kind === 'ds4') {
      if (id === 0x01 && d.byteLength >= 40) o = 0;
      else if (id === 0x11 && d.byteLength >= 42) { o = 2; H.bt = true; }
      else return;
      H.gyro = [d.getInt16(o + 12, true), d.getInt16(o + 14, true), d.getInt16(o + 16, true)];
      H.accel = [d.getInt16(o + 18, true), d.getInt16(o + 20, true), d.getInt16(o + 22, true)];
      var b = d.getUint8(o + 29), cable = !!(b & 0x10), lvl = b & 0x0f;
      H.battery = Math.min(100, Math.round(lvl * (cable ? 100 / 11 : 10))); H.charging = cable ? (lvl >= 11 ? 'full' : 'charging') : 'on battery';
      H.touches = [touchAt(d, o + 34), touchAt(d, o + 38)].filter(Boolean);
      H.touchW = 1920; H.touchH = 943;
    }
    if (H.gyro) H.gyroMax = Math.max(H.gyroMax, Math.abs(H.gyro[0]), Math.abs(H.gyro[1]), Math.abs(H.gyro[2]));
    H.touches.forEach(function (t) {
      var gx = Math.min(15, Math.floor(t.x / H.touchW * 16)), gy = Math.min(8, Math.floor(t.y / H.touchH * 9));
      H.touchGrid[gy * 16 + gx] = 1;
    });
  }
  function touchAt(d, o) {
    if (d.byteLength < o + 4) return null;
    var c = d.getUint8(o); if (c & 0x80) return null;
    var b1 = d.getUint8(o + 1), b2 = d.getUint8(o + 2), b3 = d.getUint8(o + 3);
    return { id: c & 0x7f, x: b1 | ((b2 & 0x0f) << 8), y: (b2 >> 4) | (b3 << 4) };
  }
  function drawTouch() {
    var H = S && S.hid; if (!H || H.kind === 'buzz') return;
    requestAnimationFrame(drawTouch);
    var cv = $('ctTouch'); if (!cv) return;
    var c = cv.getContext('2d'), W = cv.width, Hh = cv.height, cw = W / 16, ch = Hh / 9;
    c.clearRect(0, 0, W, Hh);
    for (var i = 0; i < H.touchGrid.length; i++) {
      c.fillStyle = H.touchGrid[i] ? 'rgba(22,163,74,0.35)' : 'rgba(148,163,184,0.18)';
      c.fillRect((i % 16) * cw + 1, Math.floor(i / 16) * ch + 1, cw - 2, ch - 2);
    }
    H.touches.forEach(function (t) { c.fillStyle = COL.accent; c.beginPath(); c.arc(t.x / H.touchW * W, t.y / H.touchH * Hh, 12, 0, Math.PI * 2); c.fill(); });
    var cover = Math.round(H.touchGrid.reduce(function (a, b) { return a + b; }, 0) / H.touchGrid.length * 100);
    H.results.touchCover = cover;
    $('ctTouchMsg').textContent = cover >= 97 ? 'The whole touchpad responds (' + cover + '%).' : cover + '% of the touchpad covered so far — slide over the grey squares.';
    $('ctTouchMsg').className = 'ct-help' + (cover >= 97 ? ' ok' : '');
    if (H.gyro) $('ctGyro').textContent = 'gyro ' + H.gyro.join(' / ') + ' · accel ' + H.accel.join(' / ');
    H.results.motion = H.gyroMax > 2000 ? 'ok' : H.packets > 50 ? 'still' : null;
    if (H.gyroMax > 2000) { $('ctGyroMsg').textContent = 'Motion sensors respond.'; $('ctGyroMsg').className = 'ct-help ok'; }
    if (H.battery != null) $('ctBatt').textContent = H.battery + '% · ' + H.charging + (H.bt ? ' · Bluetooth' : ' · USB');
    if (H.packets % 30 === 1) summary();
  }
  function trigOff() { var e = new Array(11).fill(0); e[0] = 0x05; return e; }
  function trigFeedback(pos, strength) {
    var e = new Array(11).fill(0), force = (strength - 1) & 7, zones = 0, active = 0;
    for (var i = pos; i < 10; i++) { zones += force * Math.pow(2, 3 * i); active |= 1 << i; }
    e[0] = 0x21; e[1] = active & 0xff; e[2] = (active >> 8) & 0xff;
    for (var b = 0; b < 4; b++) e[3 + b] = Math.floor(zones / Math.pow(2, 8 * b)) & 0xff;
    return e;
  }
  function trigWeapon(start, end, strength) {
    var e = new Array(11).fill(0), z = (1 << start) | (1 << end);
    e[0] = 0x25; e[1] = z & 0xff; e[2] = (z >> 8) & 0xff; e[3] = strength - 1;
    return e;
  }
  function hidOut(o) {
    var H = S.hid; if (!H) return;
    if (H.bt) { $('ctHidOut').textContent = 'Lights and triggers can only be set over a USB cable.'; return; }
    var r;
    if (H.kind === 'dualsense') {
      r = new Uint8Array(47);
      if (o.light) { r[1] |= 0x04; r[38] |= 0x02; r[41] = 0x02; r[44] = o.light[0]; r[45] = o.light[1]; r[46] = o.light[2]; }
      if (o.mic != null) { r[1] |= 0x01; r[8] = o.mic ? 1 : 0; }
      if (o.trig) {
        r[0] |= 0x04 | 0x08;
        var eff = o.trig === 'light' ? trigFeedback(0, 3) : o.trig === 'firm' ? trigFeedback(0, 8) : o.trig === 'click' ? trigWeapon(4, 6, 8) : trigOff();
        for (var i = 0; i < 11; i++) { r[10 + i] = eff[i]; r[21 + i] = eff[i]; }
      }
      H.dev.sendReport(0x02, r).catch(function (e) { $('ctHidOut').textContent = 'Couldn\'t send: ' + e.message; });
    } else {
      r = new Uint8Array(31); r[0] = 0x07;
      var L = o.light || H.lastLight || [0, 0, 64]; H.lastLight = L;
      r[5] = L[0]; r[6] = L[1]; r[7] = L[2];
      H.dev.sendReport(0x05, r).catch(function (e) { $('ctHidOut').textContent = 'Couldn\'t send: ' + e.message; });
    }
  }

  var WII = null;
  var WII_BTN = [['Left', 0, 0x01], ['Right', 0, 0x02], ['Down', 0, 0x04], ['Up', 0, 0x08], ['+', 0, 0x10], ['2', 1, 0x01], ['1', 1, 0x02], ['B', 1, 0x04], ['A', 1, 0x08], ['−', 1, 0x10], ['Home', 1, 0x80]];
  var wiiBtn = $('ctWiiConnect');
  if (wiiBtn) {
    if (!HID_OK) { wiiBtn.disabled = true; $('ctWiiNote').innerHTML = 'Testing a Wii Remote needs <b>Chrome or Edge on a computer</b>.'; }
    wiiBtn.addEventListener('click', function () {
      navigator.hid.requestDevice({ filters: [{ vendorId: 0x057e, productId: 0x0306 }, { vendorId: 0x057e, productId: 0x0330 }] }).then(function (devs) {
        var dev = devs && devs[0]; if (!dev) return;
        return (dev.opened ? Promise.resolve() : dev.open()).then(function () { startWii(dev); });
      }).catch(function (e) { $('ctWiiNote').textContent = 'Couldn\'t connect: ' + (e && e.message || e); });
    });
  }
  function wiiSend(id, bytes) { return WII.dev.sendReport(id, new Uint8Array(bytes)).catch(function () { }); }
  function wiiMode() { return wiiSend(0x12, [0x04 | (WII.rumble ? 1 : 0), WII.ext ? 0x35 : 0x31]); }
  function startWii(dev) {
    WII = { dev: dev, tested: {}, down: {}, accel: null, accMin: [255, 255, 255], accMax: [0, 0, 0], battery: null, ext: false, nun: null, nunSeen: {}, rumble: false, leds: 0x10, rumbleFelt: null, ledsOk: null };
    S = S || { type: 'wiimote', profile: { name: 'Wii Remote', type: 'wiimote', brand: 'nin' }, id: dev.productName || 'Wii Remote', match: null, wii: true };
    S.type = 'wiimote'; S.wii = true; S.profile = { name: dev.productName || 'Wii Remote', type: 'wiimote', brand: 'nin', key: '057e:' + dev.productId.toString(16).padStart(4, '0') };
    $('ctStart').hidden = true; $('ctMain').hidden = false;
    ['ctPadCards', 'ctOther', 'ctRumbleCard', 'ctHidCard'].forEach(function (k) { $(k).hidden = true; });
    $('ctTypeRow').hidden = true; $('ctWiiCard').hidden = false;
    $('ctName').textContent = S.profile.name; $('ctRawId').textContent = (dev.productName || '') + ' (Vendor: 057e Product: ' + dev.productId.toString(16).padStart(4, '0') + ')';
    $('ctConn').textContent = 'connected (Chrome/Edge direct)'; $('ctConn').className = 'ct-sub ok';
    $('ctWiiBtns').innerHTML = WII_BTN.map(function (b, i) { return '<div class="ct-b" id="ctW' + i + '">' + esc(b[0]) + '</div>'; }).join('') +
      '<div class="ct-b" id="ctWC" hidden>C<small>Nunchuk</small></div><div class="ct-b" id="ctWZ" hidden>Z<small>Nunchuk</small></div>';
    dev.addEventListener('inputreport', onWii);
    wiiSend(0x11, [WII.leds]);
    wiiSend(0x15, [0x00]);
    wiiMode();
    lookUp();
    summary();
  }
  $('ctWiiPanel') && $('ctWiiPanel').addEventListener('click', function (e) {
    if (!WII) return;
    var r = e.target.closest('[data-wrum]');
    if (r) { WII.rumble = true; wiiSend(0x11, [WII.leds | 1]); setTimeout(function () { WII.rumble = false; wiiSend(0x11, [WII.leds]); }, 700); WII.rumbleTried = true; summary(); }
    var l = e.target.closest('[data-wled]');
    if (l) { var n = +l.getAttribute('data-wled'); WII.leds = n === 0 ? 0xf0 : (0x10 << (n - 1)); wiiSend(0x11, [WII.leds]); WII.ledsTried = true; summary(); }
  });
  $('ctWiiPanel') && $('ctWiiPanel').addEventListener('change', function (e) {
    if (!WII) return;
    if (e.target.name === 'ctWiiRum') WII.rumbleFelt = e.target.value;
    if (e.target.name === 'ctWiiLed') WII.ledsOk = e.target.value;
    summary();
  });
  function onWii(e) {
    var d = e.data, id = e.reportId;
    if (d.byteLength < 2) return;
    var b0 = d.getUint8(0), b1 = d.getUint8(1), changed = false;
    WII_BTN.forEach(function (b, i) {
      var down = !!((b[1] ? b1 : b0) & b[2]);
      var el = $('ctW' + i); if (el) el.classList.toggle('down', down);
      if (down && !WII.tested[i]) { WII.tested[i] = true; if (el) el.classList.add('done'); changed = true; }
    });
    if (id === 0x20 && d.byteLength >= 6) {
      WII.battery = Math.round(d.getUint8(5) / 0xc8 * 100);
      var ext = !!(d.getUint8(2) & 0x02);
      if (ext && !WII.ext) { WII.ext = true; wiiSend(0x16, [0x04, 0xa4, 0x00, 0xf0, 0x01, 0x55].concat(new Array(15).fill(0))); setTimeout(function () { wiiSend(0x16, [0x04, 0xa4, 0x00, 0xfb, 0x01, 0x00].concat(new Array(15).fill(0))); }, 60); }
      if (!ext) WII.ext = false;
      setTimeout(wiiMode, 150);
      $('ctWiiBatt').textContent = WII.battery + '%' + (WII.ext ? ' · Nunchuk plugged in' : '');
      changed = true;
    }
    if ((id === 0x31 || id === 0x35) && d.byteLength >= 5) {
      WII.accel = [d.getUint8(2), d.getUint8(3), d.getUint8(4)];
      for (var k = 0; k < 3; k++) { WII.accMin[k] = Math.min(WII.accMin[k], WII.accel[k]); WII.accMax[k] = Math.max(WII.accMax[k], WII.accel[k]); }
      $('ctWiiAcc').textContent = 'x ' + WII.accel[0] + ' · y ' + WII.accel[1] + ' · z ' + WII.accel[2];
    }
    if (id === 0x35 && d.byteLength >= 11 && WII.ext) {
      var sx = d.getUint8(5), sy = d.getUint8(6), bz = d.getUint8(10);
      WII.nun = { x: sx, y: sy, c: !(bz & 0x02), z: !(bz & 0x01) };
      $('ctWC').hidden = false; $('ctWZ').hidden = false;
      $('ctWC').classList.toggle('down', WII.nun.c); $('ctWZ').classList.toggle('down', WII.nun.z);
      if (WII.nun.c && !WII.nunSeen.c) { WII.nunSeen.c = true; $('ctWC').classList.add('done'); changed = true; }
      if (WII.nun.z && !WII.nunSeen.z) { WII.nunSeen.z = true; $('ctWZ').classList.add('done'); changed = true; }
      WII.nunMin = WII.nunMin || [255, 255]; WII.nunMax = WII.nunMax || [0, 0];
      WII.nunMin = [Math.min(WII.nunMin[0], sx), Math.min(WII.nunMin[1], sy)]; WII.nunMax = [Math.max(WII.nunMax[0], sx), Math.max(WII.nunMax[1], sy)];
      $('ctWiiNun').textContent = 'stick x ' + sx + ' · y ' + sy + ' (range ' + (WII.nunMax[0] - WII.nunMin[0]) + ' × ' + (WII.nunMax[1] - WII.nunMin[1]) + ')';
    }
    if (changed) summary();
  }

  var STD_COUNT = 17;
  function summary() {
    if (!S) return;
    var items = [];
    if (S.wii && WII) {
      var n = Object.keys(WII.tested).length;
      items.push(n === WII_BTN.length ? ['ok', 'fa-circle-check', 'All ' + n + ' buttons work'] : ['', 'fa-circle', n + ' of ' + WII_BTN.length + ' buttons pressed']);
      var moved = WII.accMax.some(function (v, k) { return v - WII.accMin[k] > 40; });
      items.push(moved ? ['ok', 'fa-circle-check', 'Motion sensor responds'] : ['', 'fa-circle', 'Motion: tilt and shake the remote']);
      if (WII.ext) items.push(WII.nunSeen.c && WII.nunSeen.z && WII.nunMax && WII.nunMax[0] - WII.nunMin[0] > 150 ? ['ok', 'fa-circle-check', 'Nunchuk stick and buttons work'] : ['', 'fa-circle', 'Nunchuk: press C and Z and move the stick round']);
      if (WII.rumbleTried) items.push(WII.rumbleFelt === 'yes' ? ['ok', 'fa-circle-check', 'Rumble works'] : WII.rumbleFelt === 'no' ? ['bad', 'fa-circle-exclamation', 'Rumble didn\'t work'] : ['', 'fa-circle', 'Rumble: did you feel it?']);
      if (WII.ledsTried) items.push(WII.ledsOk === 'yes' ? ['ok', 'fa-circle-check', 'Lights work'] : WII.ledsOk === 'no' ? ['bad', 'fa-circle-exclamation', 'A light doesn\'t work'] : ['', 'fa-circle', 'Lights: did all four light?']);
      if (WII.battery != null) items.push([WII.battery < 20 ? 'warn' : '', 'fa-battery-half', 'Battery ' + WII.battery + '%']);
      return paint(items);
    }
    var gp = navigator.getGamepads()[S.index];
    if (S.type === T.pad) {
      var want = S.std ? Math.min(S.nb, STD_COUNT) : S.nb, done = 0, missing = [];
      for (var i = 0; i < want; i++) { if (S.tested[i]) done++; else missing.push(nameOf(i)); }
      $('ctBtnCount').textContent = done + ' of ' + want + ' pressed';
      var stuck = Object.keys(S.stuck).map(function (k) { return nameOf(+k); });
      items.push(stuck.length ? ['bad', 'fa-circle-exclamation', 'Pressed on their own: ' + stuck.join(', ')]
        : done === want ? ['ok', 'fa-circle-check', 'All ' + want + ' buttons work']
        : ['', 'fa-circle', done + ' of ' + want + ' buttons pressed' + (missing.length <= 6 ? ' — still to press: ' + missing.join(', ') : '')]);
      if (S.trigMax[0] > 0 || S.trigMax[1] > 0) {
        var tOk = S.trigMax[0] >= 0.97 && S.trigMax[1] >= 0.97;
        items.push([tOk ? 'ok' : 'warn', tOk ? 'fa-circle-check' : 'fa-circle-exclamation', 'Triggers reached ' + pct(S.trigMax[0]) + ' / ' + pct(S.trigMax[1]) + (tOk ? '' : ' — should reach 100%')]);
      }
      ['Left', 'Right'].forEach(function (nm, s) {
        var d = S.drift[s]; if (d) { var w = driftWord(d); items.push([w, w === 'ok' ? 'fa-circle-check' : 'fa-circle-exclamation', nm + ' stick: ' + (w === 'ok' ? 'no drift' : w === 'warn' ? 'slight drift' : 'drift') + ' (rests at ' + d.max.toFixed(2) + ')']); }
        var c = S.circ[s]; if (c) { var w2 = circWord(c); items.push([w2, w2 === 'ok' ? 'fa-circle-check' : 'fa-circle-exclamation', nm + ' stick movement ' + (w2 === 'ok' ? 'is round' : 'is uneven') + ' (' + c.err + '% off)']); }
      });
      if (!S.drift[0] && !S.drift[1]) items.push(['', 'fa-circle', 'Sticks: run the drift test']);
    } else {
      if (S.type === T.buzz) {
        var bz = 0; for (var q = 0; q < 20; q++) if (S.tested[q]) bz++;
        items.push(bz === 20 ? ['ok', 'fa-circle-check', 'All 20 buzzer buttons work'] : ['', 'fa-circle', bz + ' of 20 buzzer buttons pressed']);
      }
      if (S.guide) {
        var g = S.guide.steps, ok = g.filter(function (s) { return s.ok === true; }).length, bad = g.filter(function (s) { return s.ok === false; });
        var left = g.filter(function (s) { return s.ok === null; }).length;
        items.push(bad.length ? ['bad', 'fa-circle-exclamation', 'Not working: ' + bad.map(function (s) { return s.short || s.label.replace(/,.*$/, ''); }).join(', ')]
          : left ? ['', 'fa-circle', 'Guided check: ' + ok + ' done, ' + left + ' to go'] : ['ok', 'fa-circle-check', 'Guided check passed (' + ok + ' controls)']);
        g.filter(function (s) { return s.ok === true && isAxisKind(s.kind) && s.src && s.src.charAt(0) === 'a' && s.travel < 0.95; })
          .forEach(function (s) { items.push(['warn', 'fa-circle-exclamation', (s.short || s.label) + ': only ' + pct(s.travel) + ' travel']); });
      }
      if (S.type === T.arc || S.type === T.dance) {
        var need = S.type === T.arc ? HAT_DIRS : ['u', 'd', 'l', 'r'];
        var seen = need.filter(function (d) { return S.dirsSeen[d]; }).length;
        items.push(seen === need.length ? ['ok', 'fa-circle-check', 'All ' + need.length + ' directions work'] : ['', 'fa-circle', seen + ' of ' + need.length + ' directions pushed']);
      }
      var stuck2 = Object.keys(S.stuck).map(function (k) { return 'button ' + (+k + 1); });
      if (stuck2.length) items.push(['bad', 'fa-circle-exclamation', 'Pressed on their own: ' + stuck2.join(', ')]);
      var spiky = S.ax.map(function (a, k) { return a && a.spikes >= 3 && !S.hats[k] ? axisLabel(k) + ' (' + a.spikes + ' jumps)' : null; }).filter(Boolean);
      if (spiky.length) items.push(['warn', 'fa-circle-exclamation', 'Jumpy readings — often a worn sensor: ' + spiky.join(', ')]);
      if (S.noise) {
        var noisy = S.noise.filter(function (o) { return o.verdict !== 'ok'; });
        items.push(noisy.length ? ['bad', 'fa-circle-exclamation', 'Moves on its own: ' + noisy.map(function (o) { return o.label + ' (±' + (o.range / 2).toFixed(3) + ')'; }).join(', ')]
          : ['ok', 'fa-circle-check', 'Every axis held still']);
      } else if (S.na > 0) items.push(['', 'fa-circle', 'Run the hold-still test']);
    }
    if (S.rumbleTried) items.push(S.felt === 'yes' ? ['ok', 'fa-circle-check', 'Rumble works'] : S.felt === 'no' ? ['bad', 'fa-circle-exclamation', 'Rumble didn\'t work'] : ['', 'fa-circle', 'Rumble: did you feel it?']);
    if (S.hid) {
      var R = S.hid.results;
      if (S.hid.kind === 'buzz') { if (R.ledsTried) items.push(R.ledsWork === 'yes' ? ['ok', 'fa-circle-check', 'Buzzer lights work'] : R.ledsWork === 'no' ? ['bad', 'fa-circle-exclamation', 'A buzzer light doesn\'t work'] : ['', 'fa-circle', 'Buzzer lights: did they light?']); }
      else {
        if (R.touchCover != null) items.push([R.touchCover >= 97 ? 'ok' : '', R.touchCover >= 97 ? 'fa-circle-check' : 'fa-circle', 'Touchpad: ' + R.touchCover + '% responds']);
        if (R.motion) items.push(R.motion === 'ok' ? ['ok', 'fa-circle-check', 'Motion sensors respond'] : ['', 'fa-circle', 'Motion: tilt and turn the controller']);
        if (S.hid.battery != null) items.push([S.hid.battery < 20 ? 'warn' : '', 'fa-battery-half', 'Battery ' + S.hid.battery + '% (' + S.hid.charging + ')']);
        if (R.trigTried) items.push(R.trigFelt === 'yes' ? ['ok', 'fa-circle-check', 'Adaptive triggers work'] : R.trigFelt === 'no' ? ['bad', 'fa-circle-exclamation', 'Adaptive triggers don\'t push back'] : ['', 'fa-circle', 'Adaptive triggers: did they push back?']);
        if (R.lightOk) items.push(R.lightOk === 'yes' ? ['ok', 'fa-circle-check', 'Lights work'] : ['bad', 'fa-circle-exclamation', 'A light doesn\'t work']);
        if (R.speaker) items.push(R.speaker === 'yes' ? ['ok', 'fa-circle-check', 'Controller speaker works'] : ['bad', 'fa-circle-exclamation', 'Controller speaker silent']);
        if (R.mic) items.push(R.mic === 'ok' ? ['ok', 'fa-circle-check', 'Controller microphone works'] : ['bad', 'fa-circle-exclamation', 'Controller microphone silent']);
        if (S.hid.firmware) items.push(['', 'fa-microchip', 'Firmware ' + S.hid.firmware.fw + ' · hardware ' + S.hid.firmware.hw]);
      }
    }
    paint(items);
  }
  function paint(items) {
    if (S && S.calib) items.push(S.calib.ok ? ['ok', 'fa-sliders', S.calib.text] : ['warn', 'fa-sliders', S.calib.text]);
    $('ctSum').innerHTML = items.map(function (it) { return '<li class="' + it[0] + '"><i class="fas ' + it[1] + '"></i><span>' + esc(it[2]) + '</span></li>'; }).join('');
    showLinks();
    if (typeof scheduleSave === 'function') scheduleSave();
  }
  function summaryText() { return Array.prototype.map.call($('ctSum').querySelectorAll('li span'), function (s) { return s.textContent; }).join(' · ').slice(0, 300); }
  function faults() {
    var f = [];
    if (!S) return f;
    if (S.drift && S.drift.some(function (d) { return d && driftWord(d) !== 'ok'; })) f.push('stick');
    if (S.circ && S.circ.some(function (c) { return c && circWord(c) === 'bad'; })) f.push('stick');
    if (S.stuck && Object.keys(S.stuck).length) f.push('button');
    if (S.felt === 'no' || (WII && WII.rumbleFelt === 'no')) f.push('rumble');
    if (S.trigMax && ((S.trigMax[0] > 0 && S.trigMax[0] < 0.97) || (S.trigMax[1] > 0 && S.trigMax[1] < 0.97))) f.push('trigger');
    if (S.noise && S.noise.some(function (o) { return o.verdict === 'bad'; })) f.push(S.type === T.whl ? 'pedal' : 'sensor');
    if (S.guide && S.guide.steps.some(function (s) { return s.ok === false; })) f.push('button');
    if (S.hid && S.hid.results.trigFelt === 'no') f.push('trigger');
    if (S.hid && S.hid.results.touchCover != null && S.hid.results.touchCover < 90 && S.hid.packets > 600) f.push('touchpad');
    return f.filter(function (x, i) { return f.indexOf(x) === i; });
  }

  function lookUp() {
    if (!S) return;
    var q = '/tools/controller/match?id=' + encodeURIComponent(S.id || '') + '&name=' + encodeURIComponent(S.profile.name || '') + '&type=' + encodeURIComponent(S.type || '');
    fetch(q, { headers: { 'X-Requested-With': 'fetch' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (!d || !S) return; S.match = d; showLinks(); })
      .catch(function () { });
  }
  function showLinks() {
    var d = S && S.match; if (!d) return;
    var f = faults(), html = '';
    var fixWord = { stick: 'stick drift', button: 'buttons', rumble: 'rumble', trigger: 'the triggers', pedal: 'the pedals', sensor: 'a worn sensor', touchpad: 'the touchpad' };
    $('ctLinksTitle').textContent = f.length ? 'Fixing ' + f.map(function (x) { return fixWord[x]; }).join(', ') : 'Repair info — ' + (S.profile.name || d.model || 'this device');
    (d.boards || []).forEach(function (b) { html += '<a href="' + esc(b.url) + '"><i class="fas fa-memory"></i> ' + esc(b.name) + (b.model ? ' (' + esc(b.model) + ')' : '') + '<span class="ct-sub">Board: parts, photos and error codes</span></a>'; });
    (d.guides || []).forEach(function (g) { html += '<a href="' + esc(g.url) + '"><i class="fas fa-book"></i> ' + esc(g.title) + '<span class="ct-sub">Guide' + (g.board ? ' · ' + esc(g.board) : '') + '</span></a>'; });
    if (f.indexOf('stick') >= 0 && d.stickParts) html += '<a href="' + esc(d.stickParts) + '"><i class="fas fa-microchip"></i> Joystick modules<span class="ct-sub">Replacement parts in the components list</span></a>';
    if ((f.indexOf('pedal') >= 0 || f.indexOf('sensor') >= 0) && d.sensorParts) html += '<a href="' + esc(d.sensorParts) + '"><i class="fas fa-microchip"></i> Potentiometers and sensors<span class="ct-sub">Replacement parts in the components list</span></a>';
    if (!html) html = '<p class="ct-help" style="margin:0;">We don\'t have this device in the database yet. <a href="/user/requestboard">Ask for it to be added</a>.</p>';
    $('ctLinks').innerHTML = html; $('ctLinksCard').hidden = false;
    var dev = $('ctDev'); if (dev && !dev.value) dev.value = S.profile.name || d.model || '';
  }

  var save = $('ctSave');
  function payload() {
    var data = {
      device: { id: S.id, name: S.profile.name, type: S.type, detectedType: S.typeAuto, profile: S.profile.key, standardLayout: S.std },
      faults: faults(), results: summaryText().split(' · '), browser: navigator.userAgent
    };
    if (S.wii && WII) data.wii = { buttons: WII_BTN.map(function (b, i) { return { n: b[0], pressed: !!WII.tested[i] }; }), accelRange: WII.accMax.map(function (v, k) { return v - WII.accMin[k]; }),
                                   battery: WII.battery, nunchuk: WII.ext ? { c: !!WII.nunSeen.c, z: !!WII.nunSeen.z, range: WII.nunMax ? [WII.nunMax[0] - WII.nunMin[0], WII.nunMax[1] - WII.nunMin[1]] : null } : null,
                                   rumble: WII.rumbleFelt, lights: WII.ledsOk };
    else {
      data.buttons = []; for (var i = 0; i < (S.nb || 0); i++) data.buttons.push({ n: S.type === T.pad ? nameOf(i) : 'Button ' + (i + 1), pressed: !!S.tested[i], times: S.count[i] || 0, stuck: !!S.stuck[i] });
      if (S.type === T.pad) { data.triggers = { left: +S.trigMax[0].toFixed(2), right: +S.trigMax[1].toFixed(2) }; data.sticks = { left: { drift: S.drift[0], circularity: S.circ[0] }, right: { drift: S.drift[1], circularity: S.circ[1] } }; }
      else data.axes = S.ax.map(function (a, k) { return a ? { n: axisLabel(k), min: +a.min.toFixed(3), max: +a.max.toFixed(3), jumps: a.spikes, hat: !!S.hats[k] } : null; });
      if (S.guide) data.guided = S.guide.steps.map(function (s) { return { control: s.label, result: s.ok === true ? 'ok' : s.ok === false ? 'not working' : s.ok === 'skip' ? 'skipped' : 'not tested', input: s.src, travel: isAxisKind(s.kind) ? +s.travel.toFixed(2) : undefined }; });
      if (S.noise) data.holdStill = S.noise;
      if (S.conn) data.connection = S.conn;
      if (S.type === T.arc || S.type === T.dance) data.directions = Object.keys(S.dirsSeen);
      data.rumble = { tried: S.rumbleTried, felt: S.felt };
      if (S.calib) data.calibration = S.calib;
      if (S.hid) data.extras = { kind: S.hid.kind, connection: S.hid.bt ? 'bluetooth' : 'usb', battery: S.hid.battery, charging: S.hid.charging, firmware: S.hid.firmware || null, results: S.hid.results };
    }
    var boardId = S.match && S.match.boards && S.match.boards.length === 1 ? S.match.boards[0].id : null;
    var serial = ($('ctSerial') && $('ctSerial').value) || (S.hid && S.hid.serial) || (S.calib && S.calib.serial) || '';
    if (serial && $('ctSerial') && !$('ctSerial').value) $('ctSerial').value = serial;
    data.savedAt = new Date().toISOString();
    return { tool: 'controller', deviceName: $('ctDev').value || S.profile.name, boardId: boardId, serial: serial, summary: summaryText(), data: JSON.stringify(data), notes: $('ctNotes').value };
  }
  function worthSaving() {
    if (!S) return false;
    if (S.wii) return !!(WII && Object.keys(WII.tested).length);
    return Object.keys(S.tested).length > 0 || (S.drift && (S.drift[0] || S.drift[1])) || (S.circ && (S.circ[0] || S.circ[1])) || !!S.noise || !!S.calib || !!(S.hid && Object.keys(S.hid.results || {}).length);
  }
  var saveTimer = null, saving = false;
  function autoOn() { var c = $('ctAuto'); return !!(save && c && c.checked); }
  function scheduleSave() { if (!autoOn() || !worthSaving() || saveTimer) return; saveTimer = setTimeout(function () { saveTimer = null; doSave(false); }, 4000); }
  function doSave(manual) {
    if (!S || !save || saving) return;
    var body = payload(), sig = JSON.stringify(Object.assign({}, body, { data: body.data.replace(/"savedAt":"[^"]*"/, '') }));
    if (!manual && sig === S.saveSig) return;
    var tok = document.querySelector('input[name="__RequestVerificationToken"]');
    saving = true; if (manual) { save.disabled = true; $('ctSaved').textContent = 'Saving…'; }
    var url = S.logId ? '/tools/log/' + S.logId + '/update' : '/tools/log';
    fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', 'RequestVerificationToken': tok ? tok.value : '' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.gone) { S.logId = null; S.saveSig = null; return doSaveLater(); }
        if (!d || !d.ok) { $('ctSaved').innerHTML = '<span class="bad">' + esc((d && d.error) || 'Couldn\'t save.') + '</span>'; return; }
        S.logId = d.id; S.saveSig = sig;
        $('ctSaved').innerHTML = '<span class="ok"><i class="fas fa-check"></i> Saved to your repair log at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.</span> ' +
          '<a href="' + esc(d.url) + '">Open</a> · <button type="button" class="btn btn-link btn-sm p-0" id="ctDelLog">Delete this entry</button>';
      })
      .catch(function () { $('ctSaved').innerHTML = '<span class="bad">Couldn\'t save — check your connection; it will try again.</span>'; })
      .finally(function () { saving = false; save.disabled = false; });
  }
  function doSaveLater() { setTimeout(function () { doSave(false); }, 500); }
  if (save) {
    save.addEventListener('click', function () { doSave(true); });
    try { var pref = localStorage.getItem('cs-ct-autosave'); if (pref === '0') $('ctAuto').checked = false; } catch (e) { }
    $('ctAuto').addEventListener('change', function () { try { localStorage.setItem('cs-ct-autosave', this.checked ? '1' : '0'); } catch (e) { } if (this.checked) scheduleSave(); });
    ['ctDev', 'ctNotes', 'ctSerial'].forEach(function (id) { var el = $(id); if (el) el.addEventListener('input', scheduleSave); });
    document.addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('#ctDelLog') || !S || !S.logId) return;
      if (!confirm('Delete this entry from your repair log? Automatic saving is switched off for this test.')) return;
      var tok = document.querySelector('input[name="__RequestVerificationToken"]');
      fetch('/tools/log/' + S.logId + '/delete', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', 'RequestVerificationToken': tok ? tok.value : '' } })
        .then(function () { S.logId = null; S.saveSig = null; $('ctAuto').checked = false; $('ctSaved').innerHTML = '<span class="muted">Deleted. Press <b>Save now</b> to save it again.</span>'; });
    });
  }

  function listPads() {
    var ps = pads();
    $('ctPads').innerHTML = ps.length > 1 ? ps.map(function (g) {
      return '<button type="button" class="btn btn-sm ' + (S && g.index === S.index ? 'btn-primary' : 'btn-outline-secondary') + '" data-pad="' + g.index + '">' + esc(profileFor(g).name) + '</button>';
    }).join('') : '';
  }
  $('ctPads').addEventListener('click', function (e) {
    var b = e.target.closest('[data-pad]'); if (!b) return;
    var gp = pads().filter(function (g) { return g.index === +b.getAttribute('data-pad'); })[0]; if (gp) { rawBuilt = false; pick(gp); }
  });
  window.addEventListener('gamepadconnected', function (e) { if (!S || S.wii) { if (!S) pick(e.gamepad); } else listPads(); });
  window.addEventListener('gamepaddisconnected', function (e) {
    if (S && e.gamepad.index === S.index) { $('ctConn').textContent = 'disconnected — reconnect it and press a button'; $('ctConn').className = 'ct-sub bad'; }
    listPads();
  });

  var lastSum = 0, lastDir = '';
  function frame(now) {
    requestAnimationFrame(frame);
    if (!('getGamepads' in navigator)) return;
    if (!S) { var g0 = pads()[0]; if (g0) pick(g0); return; }
    if (S.wii) return;
    var gp = navigator.getGamepads()[S.index];
    if (!gp || !gp.connected) return;
    $('ctConn').textContent = 'connected'; $('ctConn').className = 'ct-sub ok';
    var changed = false, edges = [];
    connFrame(gp);

    for (var a = 0; a < gp.axes.length; a++) {
      var v = gp.axes[a] || 0, st = axisStat(a);
      if (Math.abs(v) > 1.05 && !S.hats[a]) { S.hats[a] = true; changed = true; }
      if (!S.hats[a]) {
        if (st.last != null) {
          var dv = Math.abs(v - st.last);
          if (dv > 0.35 && st.prevDelta != null && st.prevDelta < 0.05) { st.spikes++; changed = true; }
          st.prevDelta = dv;
        }
        st.min = Math.min(st.min, v); st.max = Math.max(st.max, v);
      }
      st.last = v; st.v = v;
    }
    for (var i = 0; i < gp.buttons.length; i++) {
      var b = gp.buttons[i], down = b.pressed || b.value > 0.5, el = $('ctB' + i);
      if (el) el.classList.toggle('down', down);
      if (down !== !!S.lastDown[i]) logInput(i, down);
      if (down && !S.lastDown[i]) { edges.push(i); S.count[i] = (S.count[i] || 0) + 1; if (!S.tested[i]) { S.tested[i] = true; if (el) el.classList.add('done'); changed = true; } }
      S.lastDown[i] = down;
      if (test && b.value > 0.15 && !(S.type === T.pad && S.std && (i === 6 || i === 7) && b.value < 0.3)) test.buttons[i] = true;
    }
    var dir = currentDir(gp), dirEdge = dir && dir !== lastDir;
    if (dir) { if (!S.dirsSeen[dir]) { S.dirsSeen[dir] = true; changed = true; } if (dir.length === 2) { S.dirsSeen[dir[0]] = S.dirsSeen[dir[0]] || false; } }
    lastDir = dir;

    if (S.type === T.pad) { padFrame(gp, now); liveFrame(gp); }
    else otherFrame(gp, dir);
    if (S.guide) guideFrame(gp, edges, dir, dirEdge);

    if (test) {
      if (test.kind === 'drift') for (var s = 0; s < 2; s++) { var x = gp.axes[s * 2] || 0, y = gp.axes[s * 2 + 1] || 0; test.samples[s].push(Math.sqrt(x * x + y * y)); }
      else test.samples.push(Array.prototype.slice.call(gp.axes));
      if (now > test.until) { if (test.kind === 'drift') finishDrift(); else finishNoise(); }
    }
    if (changed && now - lastSum > 150) { lastSum = now; summary(); }
  }

  function padFrame(gp, now) {
    if (S.std && gp.buttons.length > 7) {
      [6, 7].forEach(function (bi, s) {
        var v = gp.buttons[bi].value || 0, k = s ? 'R' : 'L';
        if (v > S.trigMax[s]) S.trigMax[s] = v;
        $('ctT' + k).textContent = pct(v); $('ctT' + k + 'Bar').style.width = (v * 100) + '%';
        $('ctT' + k + 'Max').style.left = 'calc(' + (S.trigMax[s] * 100) + '% - 2px)';
      });
    }
    for (var s = 0; s < 2; s++) {
      var x = gp.axes[s * 2] || 0, y = gp.axes[s * 2 + 1] || 0, dist = Math.min(1.5, Math.sqrt(x * x + y * y));
      var t = S.trail[s]; t.push([x, y]); if (t.length > 160) t.shift();
      if (dist > 0.3) { var an = Math.atan2(y, x); if (an < 0) an += Math.PI * 2; var k2 = Math.round(an * 180 / Math.PI / 5) % 72; if (dist > S.reach[s][k2]) S.reach[s][k2] = dist; }
      $(s ? 'ctReadR' : 'ctReadL').textContent = 'x ' + x.toFixed(3) + ' · y ' + y.toFixed(3) + ' · ' + dist.toFixed(3);
      drawStick($(s ? 'ctStickR' : 'ctStickL'), x, y, S.reach[s], t);
    }
  }

  var lastAxisPaint = 0;
  function otherFrame(gp, dir) {
    var t = S.type;
    var now = performance.now();
    if (now - lastAxisPaint > 50) {
      lastAxisPaint = now;
      for (var k = 0; k < gp.axes.length; k++) {
        var st = S.ax[k], v = gp.axes[k] || 0, n = $('ctAxN' + k); if (!n) continue;
        n.textContent = axisLabel(k);
        if (S.hats[k]) { $('ctAxV' + k).style.left = '50%'; $('ctAxR' + k).style.cssText = 'left:0;width:0'; $('ctAxT' + k).textContent = DIR_LABEL[hatDir(v)] || 'centre'; continue; }
        var lo = Math.max(-1, isFinite(st.min) ? st.min : 0), hi = Math.min(1, isFinite(st.max) ? st.max : 0);
        $('ctAxR' + k).style.cssText = 'left:' + ((lo + 1) * 50) + '%;width:' + ((hi - lo) * 50) + '%';
        $('ctAxV' + k).style.left = 'calc(' + ((Math.max(-1, Math.min(1, v)) + 1) * 50) + '% - 1px)';
        $('ctAxT' + k).textContent = v.toFixed(3) + (st.spikes ? ' · ' + st.spikes + ' jumps' : '');
      }
    }
    var hat = $('ctHat');
    if (hat) Array.prototype.forEach.call(hat.children, function (c) {
      var d = c.getAttribute('data-dir'); if (!d) return;
      c.classList.toggle('down', dir === d || (d.length === 1 && dir.indexOf(d) >= 0 && dir.length === 1));
      if (S.dirsSeen[d]) c.classList.add('done');
    });
    if (t === T.whl) {
      var w = gp.axes[0] || 0, svg = $('ctWheelSvg');
      if (svg) svg.style.transform = 'rotate(' + (w * 135) + 'deg)';
      $('ctWheelRead').textContent = (w < 0 ? 'left ' : w > 0 ? 'right ' : '') + pct(Math.abs(w));
      pedals(gp, ['Throttle', 'Brake', 'Clutch']);
    } else if (t === T.fly) {
      drawStick($('ctFlyStick'), gp.axes[0] || 0, gp.axes[1] || 0, null, null);
      $('ctFlyRead').textContent = 'x ' + (gp.axes[0] || 0).toFixed(3) + ' · y ' + (gp.axes[1] || 0).toFixed(3);
      pedals(gp, ['Twist', 'Throttle', 'Rudder']);
    } else if (t === T.gtr || t === T.drm) {
      var fr = $('ctFrets');
      if (fr) Array.prototype.forEach.call(fr.children, function (c) { c.classList.toggle('down', srcDown(guideSrcFor(c.getAttribute('data-label')), gp, dir)); });
      if (t === T.gtr) {
        $('ctStrumU').classList.toggle('down', srcDown(guideSrcFor('Strum up'), gp, dir));
        $('ctStrumD').classList.toggle('down', srcDown(guideSrcFor('Strum down'), gp, dir));
        pedals(gp, ['Whammy', 'Tilt']);
      }
    }
  }
  function pedals(gp, shorts) {
    var box = $('ctPedals'); if (!box || !S.guide) return;
    var rows = S.guide.steps.filter(function (s) { return s.ok === true && s.src && s.src.charAt(0) === 'a' && shorts.indexOf(s.short) >= 0; }).map(function (s) {
      var k = +s.src.slice(1), v = gp.axes[k] || 0, amt;
      if (s.kind === 'a2' || s.kind === 'ar') amt = (Math.max(-1, Math.min(1, v)) + 1) / 2;
      else amt = Math.min(1, Math.abs(v - s.rest) / Math.max(0.01, Math.abs(s.max - s.rest), Math.abs(s.min - s.rest)));
      return '<div class="ct-axrow"><span class="ct-axn">' + esc(s.short) + '</span><div class="ct-bar"><i style="width:' + (amt * 100).toFixed(1) + '%"></i></div><span class="ct-read">' + pct(amt) + '</span></div>';
    }).join('');
    if (box.innerHTML !== rows) box.innerHTML = rows;
  }

  window.CT_API = { state: function () { return S; }, pick: function () { return PICKED; }, ids: ids, refresh: function () { summary(); } };
  buildPicker();

  if (!('getGamepads' in navigator)) { $('ctNoApi').style.display = ''; }
  requestAnimationFrame(frame);
})();
