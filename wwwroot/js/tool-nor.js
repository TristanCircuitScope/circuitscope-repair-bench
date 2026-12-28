(function (root) {
  'use strict';
  var KB = 1024, MB = 1024 * 1024;

  function hex(n, w) { var s = n.toString(16).toUpperCase(); while (s.length < (w || 1)) s = '0' + s; return '0x' + s; }
  function size(n) { return n >= MB ? (n / MB).toFixed(n % MB ? 2 : 0) + ' MB' : n >= KB ? (n / KB).toFixed(n % KB ? 1 : 0) + ' KB' : n + ' bytes'; }
  function eq(b, off, arr) { if (off + arr.length > b.length) return false; for (var i = 0; i < arr.length; i++) if (b[off + i] !== arr[i]) return false; return true; }
  function ascii(s) { return Array.prototype.map.call(s, function (c) { return c.charCodeAt(0); }); }
  function find(b, arr, from, to) {
    to = Math.min(to == null ? b.length : to, b.length) - arr.length;
    outer: for (var i = from || 0; i <= to; i++) { if (b[i] !== arr[0]) continue; for (var j = 1; j < arr.length; j++) if (b[i + j] !== arr[j]) continue outer; return i; }
    return -1;
  }
  function fill(b, from, to) {
    from = Math.max(0, from); to = Math.min(b.length, to); if (to <= from) return null;
    var f = b[from]; if (f !== 0xFF && f !== 0) return null;
    for (var i = from + 1; i < to; i++) if (b[i] !== f) return null;
    return f === 0xFF ? 'ff' : '00';
  }
  function fvCount(b, max) { var c = 0, at = 0; while (c < max && (at = find(b, [0x5F, 0x46, 0x56, 0x48], at)) >= 0) { c++; at += 4; } return c; }
  function swap16(b) { var o = new Uint8Array(b.length); for (var i = 0; i + 1 < b.length; i += 2) { o[i] = b[i + 1]; o[i + 1] = b[i]; } if (b.length & 1) o[b.length - 1] = b[b.length - 1]; return o; }
  function u32be(b, o) { return o + 4 <= b.length ? ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3] : -1; }
  function u16be(b, o) { return o + 2 <= b.length ? (b[o] << 8) + b[o + 1] : -1; }
  function sameHalves(b) { var h = b.length / 2; if (h < 64 * KB || h % 1) return false; for (var i = 0; i < h; i++) if (b[i] !== b[i + h]) return false; return true; }

  function stats(b, blocks) {
    var counts = new Float64Array(256), n = b.length, per = Math.max(4 * KB, Math.ceil(n / (blocks || 256) / 512) * 512), map = [];
    for (var s = 0; s < n; s += per) {
      var c = new Uint32Array(256), e = Math.min(n, s + per);
      for (var i = s; i < e; i++) c[b[i]]++;
      var len = e - s, ent = 0;
      for (var k = 0; k < 256; k++) { if (c[k]) { var p = c[k] / len; ent -= p * Math.log2(p); counts[k] += c[k]; } }
      map.push({ at: s, len: len, ff: c[255] / len, zero: c[0] / len, ent: ent });
    }
    var entAll = 0; for (var k2 = 0; k2 < 256; k2++) if (counts[k2]) { var p2 = counts[k2] / n; entAll -= p2 * Math.log2(p2); }
    return { ff: counts[255] / n, zero: counts[0] / n, ent: entAll, map: map, per: per };
  }
  function stuckBits(b) {
    var n0 = new Float64Array(8), n1 = new Float64Array(8), n = b.length;
    for (var i = 0; i < n; i++) { var v = b[i]; for (var k = 0; k < 8; k++) { if (v & (1 << k)) n1[k]++; else n0[k]++; } }
    var out = [], min = n * 0.01;
    for (var k3 = 0; k3 < 8; k3++) {
      var others0 = 0, others1 = 0;
      for (var j = 0; j < 8; j++) if (j !== k3) { others0 = Math.max(others0, n0[j]); others1 = Math.max(others1, n1[j]); }
      if (n0[k3] === 0 && others0 > min) out.push({ bit: k3, stuck: 1 });
      if (n1[k3] === 0 && others1 > min) out.push({ bit: k3, stuck: 0 });
    }
    return out;
  }

  var PS3_HDR = [0, 0, 0, 0, 0x0F, 0xAC, 0xE0, 0xFF, 0, 0, 0, 0, 0xDE, 0xAD, 0xBE, 0xEF];
  var PS3_HDR2 = [0, 0, 0, 0, 0x0F, 0xAC, 0xE0, 0xFF, 0, 0, 0, 0, 0xDE, 0xAD, 0xFA, 0xCE];
  var TYPES = {
    ps3nor: 'PS3 NOR (16 MB)', ps3nand: 'PS3 NAND (256 MB, both chips joined)', ps4nor: 'PS4 NOR (32 MB)',
    x360: 'Xbox 360 NAND', bios: 'PC / laptop BIOS', other: 'Other flash dump'
  };
  function detect(b) {
    var n = b.length;
    if (n === 16 * MB && (eq(b, 0x10, PS3_HDR) || eq(b, 0x10, swap16(PS3_HDR)))) return 'ps3nor';
    if (n === 256 * MB && (eq(b, 0x40010, PS3_HDR) || eq(b, 0x40010, swap16(PS3_HDR)))) return 'ps3nand';
    if (n === 0x1080000 || n === 0x4200000 || n === 0x10800000 || n === 0x21000000) return 'x360';
    if ((n === 16 * MB || n === 64 * MB) && b[0] === 0xFF && find(b, ascii('Microsoft'), 0x10, 0x100) >= 0) return 'x360';
    if (n === 32 * MB && !eq(b, 0x10, [0x5A, 0xA5, 0xF0, 0x0F]) && fvCount(b, 2) < 2) return 'ps4nor';
    if (n >= 512 * KB && n <= 64 * MB && (n & (n - 1)) === 0 && (eq(b, 0x10, [0x5A, 0xA5, 0xF0, 0x0F]) || find(b, ascii('_FVH'), 0, Math.min(n, 16 * MB)) >= 0)) return 'bios';
    if (n === 16 * MB) return 'ps3nor';
    return 'other';
  }

  function analyse(input, type) {
    var b = input, r = { size: b.length, checks: [], type: null, notes: [] };
    function add(level, title, text) { r.checks.push({ level: level, title: title, text: text || '' }); }
    var n = b.length;
    r.type = type && TYPES[type] ? type : detect(b);
    r.typeLabel = TYPES[r.type];

    if (n === 0) { add('bad', 'The file is empty', 'Nothing was read. Check the programmer, the clip and the chip\'s power.'); return r; }
    var f = fill(b, 0, n);
    if (f === 'ff') { add('bad', 'The whole dump is 0xFF (blank)', 'Either the chip is erased, or the programmer read nothing — check the clip or the soldered wires, the chip type selected, and that the chip has power.'); return r; }
    if (f === '00') { add('bad', 'The whole dump is 0x00', 'The chip didn\'t answer: usually a bad clip contact, a missing power or ground wire, or the wrong voltage (1.8 V chips need a 1.8 V adapter).'); return r; }
    var one = b[0], allOne = true; for (var i = 1; i < n && allOne; i++) if (b[i] !== one) allOne = false;
    if (allOne) { add('bad', 'Every byte is ' + hex(one, 2), 'That isn\'t real data — the programmer is reading a stuck line. Check the wiring and the chip type.'); return r; }

    if (sameHalves(b)) add('bad', 'Both halves of the file are identical', 'The programmer was set to a chip twice the size of the one fitted, so it read the chip twice. Your chip is probably ' + size(n / 2) + ' — set the right chip and read again.');

    var st = stuckBits(b);
    st.forEach(function (s) { add('bad', 'Data bit ' + s.bit + ' is stuck ' + (s.stuck ? 'high (always 1)' : 'low (always 0)'), 'One data line never changes — a bad contact on the clip or wire, a damaged pin, or a failing chip. Re-seat the clip and read again.'); });

    var s = stats(b);
    r.stats = s;

    if (r.type === 'ps3nor') ps3nor(b, add, r);
    else if (r.type === 'ps3nand') ps3nand(b, add);
    else if (r.type === 'ps4nor') ps4nor(b, add, s);
    else if (r.type === 'x360') x360(b, add, r);
    else if (r.type === 'bios') bios(b, add);
    else add('info', 'Unknown layout', 'This doesn\'t match a console layout we know, so only the general checks were done. Compare two reads to be sure it\'s a good read.');

    if (!r.checks.some(function (c) { return c.level === 'bad'; })) add('info', 'Compare two reads to be sure', 'These checks catch common bad reads, but not every one. Read the chip twice (or three times) and add the files: if they\'re identical byte for byte, the read is stable.');
    return r;
  }

  function ps3nor(b0, add, r) {
    var b = b0, swapped = false;
    if (b0.length !== 16 * MB) add('warn', 'Not 16 MB', 'A PS3 NOR dump is 16 MB (16,777,216 bytes); this one is ' + size(b0.length) + '.');
    if (eq(b0, 0x10, PS3_HDR)) add('ok', 'Flash header found at 0x10', '0FACE0FF DEADBEEF — the NOR\'s own header is where it should be.');
    else if (eq(b0, 0x10, swap16(PS3_HDR))) {
      swapped = true; b = swap16(b0); r.swapped = true;
      add('warn', 'The dump is byte-swapped', 'Each pair of bytes is the other way round (some programmers and Teensy/E3 tools read it like this). That\'s not damage, but most tools want the normal order — use "Download byte-swapped copy" below.');
    } else { add('bad', 'No flash header at 0x10', 'The 0FACE0FF DEADBEEF header is missing (in both byte orders), so the start of the chip didn\'t read correctly — or this isn\'t a PS3 NOR dump.'); return; }
    if (fill(b, 0, 0x10) === '00') add('ok', 'The first 16 bytes are zero', ''); else add('warn', 'The first 16 bytes aren\'t zero', 'On a good dump the 16 bytes before the header are 0x00.');
    if (eq(b, 0x200, ascii('IFI'))) add('ok', '"IFI" flash format block at 0x200', ''); else add('bad', 'The "IFI" block at 0x200 is missing', 'The flash format block should start with IFI.');
    if (eq(b, 0xF00010, PS3_HDR2)) add('ok', 'Second header found at 0xF00010', '0FACE0FF DEADFACE.'); else add('bad', 'The second header at 0xF00010 is missing', 'It should read 0FACE0FF DEADFACE — the end of the chip may not have read correctly.');
    var names = ['asecure_loader', 'eEID', 'cISD', 'cCSD', 'trvk_prg0', 'trvk_prg1', 'trvk_pkg0', 'trvk_pkg1', 'ros0', 'ros1', 'cvtrm'];
    var missing = names.filter(function (nm) { return find(b, ascii(nm), 0x400, 0x800) < 0; });
    if (!missing.length) add('ok', 'Region table has all ' + names.length + ' entries', names.join(', ') + '.');
    else add('bad', 'Region table entries missing: ' + missing.join(', '), 'The table at 0x400–0x7FF lists the NOR\'s regions; missing names mean a bad read or a damaged chip.');
    var regions = [['asecure_loader', 0x800, 0x2F000], ['eEID', 0x2F000, 0x3F000], ['cISD', 0x3F000, 0x3F800], ['ros0', 0xC0000, 0x7C0000], ['ros1', 0x7C0000, 0xEC0000], ['bootldr', 0xFC0000, 0x1000000]];
    var blank = [];
    regions.forEach(function (g) { var f = fill(b, g[1], g[2]); if (f) blank.push(g[0] + ' (' + hex(g[1], 6) + '–' + hex(g[2] - 1, 6) + ', all ' + (f === 'ff' ? '0xFF' : '0x00') + ')'); });
    if (!blank.length) add('ok', 'Every main region has data', regions.map(function (g) { return g[0]; }).join(', ') + '.');
    else add('bad', 'Empty regions: ' + blank.length, blank.join('; ') + '. These must hold data on a working console — the chip was partly erased, or those areas didn\'t read.');
    add('info', 'Structure only', 'This checks the layout and that each area has data; it can\'t prove every byte is right (the contents are encrypted and are never decrypted here). Compare two reads as well.');
  }

  function ps3nand(b0, add) {
    var b = b0;
    if (eq(b0, 0x40010, PS3_HDR)) add('ok', 'Flash header found at 0x40010', '0FACE0FF DEADBEEF.');
    else if (eq(b0, 0x40010, swap16(PS3_HDR))) { b = swap16(b0); add('warn', 'The dump is byte-swapped', 'Each pair of bytes is the other way round.'); }
    else { add('bad', 'No flash header at 0x40010', 'The two NAND chips may not be joined (interleaved) correctly, or a chip didn\'t read.'); return; }
    if (eq(b, 0xEC0000, ascii('SCEIVTRM'))) add('ok', '"SCEIVTRM" found at 0xEC0000', ''); else add('warn', '"SCEIVTRM" not found at 0xEC0000', 'The VTRM area\'s marker is missing.');
    if (find(b, ascii('cell_ext_os_area'), 0xE780000, 0xE780020) >= 0) add('ok', '"cell_ext_os_area" found at 0xE780000', ''); else add('warn', '"cell_ext_os_area" not found at 0xE780000', '');
    var r1 = fill(b, 0, 0x40000), r2 = fill(b, 0xF000000, 0xF040000);
    if (r1 || r2) add('bad', 'A bootloader copy is empty', (r1 ? 'The first (0x0000000)' : 'The second (0xF000000)') + ' bootloader area is all ' + ((r1 || r2) === 'ff' ? '0xFF' : '0x00') + '.');
    else add('ok', 'Both bootloader areas have data', '');
  }

  function ps4nor(b, add, s) {
    if (b.length !== 32 * MB) add('warn', 'Not 32 MB', 'A PS4 NOR dump is 32 MB; this one is ' + size(b.length) + '.');
    else add('ok', 'Size is right for a PS4 NOR (32 MB)', '');
    var blankMb = [];
    for (var m = 0; m < b.length / MB; m++) if (fill(b, m * MB, (m + 1) * MB)) blankMb.push(m);
    if (blankMb.length > 8) add('bad', 'Large empty areas', blankMb.length + ' of the 32 megabytes are completely blank or zero (MB ' + blankMb.join(', ') + '). A good PS4 NOR has data spread through it — this looks like a partial read or a partly erased chip.');
    else if (blankMb.length) add('info', 'Some empty megabytes', 'MB ' + blankMb.join(', ') + ' are blank. Some unused space is normal.');
    add('info', 'Overall', 'Entropy ' + s.ent.toFixed(3) + ' bits per byte; 0xFF ' + (s.ff * 100).toFixed(1) + '%, 0x00 ' + (s.zero * 100).toFixed(1) + '%. A good PS4 NOR is mostly encrypted data (high entropy) with some blank space.');
    add('info', 'Structure only', 'The PS4 NOR is encrypted and is never decrypted here, so the strongest check is comparing two reads.');
  }

  function x360(b, add, r) {
    var n = b.length, spare = n === 0x1080000 || n === 0x4200000 || n === 0x10800000 || n === 0x21000000;
    var data = b;
    if (spare) {
      var pages = n / 528; data = new Uint8Array(pages * 512);
      for (var p = 0; p < pages; p++) data.set(b.subarray(p * 528, p * 528 + 512), p * 512);
      add('ok', 'Raw dump with spare data (' + size(data.length) + ' of data)', 'Each 512-byte page is followed by its 16-byte spare area, as J-Runner and NAND-X read it.');
    } else if (n === 16 * MB || n === 64 * MB) add('info', 'Dump without spare data', 'Most tools want the raw dump with the spare area (' + size(n * 528 / 512) + '); bad blocks can\'t be checked without it.');
    else add('warn', 'Unusual size for an Xbox 360 NAND', size(n) + '. Expected 16.5 MB, 66 MB (or 16 / 64 MB without spare).');
    r.dataView = data;

    if (data[0] === 0xFF) add('ok', 'Header starts with 0xFF', ''); else add('bad', 'The header doesn\'t start with 0xFF', 'The first byte of a valid Xbox 360 NAND image is 0xFF.');
    var cp = find(data, ascii('Microsoft'), 0x10, 0x100), zp = find(data, ascii('zeropair'), 0x10, 0x100);
    if (cp >= 0 || zp >= 0) add('ok', 'Copyright text found in the header', cp >= 0 ? '"Microsoft" at ' + hex(cp, 2) + '.' : '"zeropair" (a modified image).'); else add('bad', 'No copyright text in the header', 'Valid images have Microsoft\'s copyright notice near 0x10 — the start didn\'t read correctly.');
    var cb = u32be(data, 8);
    if (cb > 0 && cb < data.length) {
      var magic = String.fromCharCode(data[cb], data[cb + 1]);
      if (/^[A-Z]{2}$/.test(magic)) add('info', 'First bootloader at ' + hex(cb), magic + ' header, build ' + u16be(data, cb + 2) + '.');
      else add('warn', 'First bootloader pointer at 0x08 looks wrong', 'It points to ' + hex(cb) + ', where there\'s no bootloader header.');
    } else add('bad', 'First bootloader pointer at 0x08 is out of range', hex(cb < 0 ? 0 : cb) + '.');
    var kv = u32be(data, 0x6C);
    if (kv > 0 && kv + 0x4000 <= data.length) { var f = fill(data, kv, kv + 0x4000); if (f) add('bad', 'The key vault area is empty', 'At ' + hex(kv) + ' it\'s all ' + (f === 'ff' ? '0xFF' : '0x00') + ' — the console\'s unique data is missing.'); else add('ok', 'Key vault area has data (' + hex(kv) + ')', ''); }

    if (spare) {
      var pagesN = n / 528, small = 0, big = 0;
      for (var blk = 0; blk < pagesN / 256; blk++) { var so = blk * 256 * 528 + 512; if (fill(b, so, so + 16) === 'ff') continue; if (b[so] === 0xFF) big++; else small++; }
      var isBig = n >= 0x4200000 && big > small * 3;
      var per = isBig ? 256 : 32, byteAt = isBig ? 0 : 5, bad = [];
      for (var k = 0; k < pagesN / per; k++) { var o = k * per * 528 + 512; if (b[o + byteAt] !== 0xFF && !(b[o] === 0xFF && fill(b, o, o + 16) === 'ff')) bad.push(k); }
      r.layout = isBig ? 'big' : 'small';
      if (!bad.length) add('ok', 'No blocks marked bad', (isBig ? 'Big-block' : 'Small-block') + ' layout.');
      else if (bad.length <= 8) add('info', bad.length + ' block' + (bad.length > 1 ? 's' : '') + ' marked bad', 'Block ' + bad.map(function (x) { return hex(x, 3); }).join(', ') + ' (' + (isBig ? 'big' : 'small') + '-block layout). A few bad blocks are normal — the console moves them to spare blocks at the end.');
      else add('warn', bad.length + ' blocks marked bad', 'That\'s a lot — the chip may be failing, or the read was bad. First few: ' + bad.slice(0, 12).map(function (x) { return hex(x, 3); }).join(', ') + '.');
      var zeroPages = 0; for (var q = 0; q < pagesN; q++) if (fill(b, q * 528, q * 528 + 528) === '00') zeroPages++;
      if (zeroPages > pagesN * 0.02) add('warn', zeroPages + ' pages are all zero, spare included', 'Whole zero pages usually mean the chip stopped answering part-way through the read.');
    }
    add('info', 'Structure only', 'The bootloaders and key vault are encrypted and are never decrypted here. Compare two reads too.');
  }

  function bios(b, add) {
    if (eq(b, 0x10, [0x5A, 0xA5, 0xF0, 0x0F])) add('ok', 'Intel flash descriptor found at 0x10', 'Signature 0x0FF0A55A — the start of the chip read correctly.');
    var fv = fvCount(b, 200);
    if (fv) add('ok', fv + ' UEFI firmware volume' + (fv > 1 ? 's' : '') + ' found', 'Each has a "_FVH" header.');
    else add('warn', 'No UEFI firmware volumes found', 'Most modern BIOS chips have several; an older BIOS or an EC / embedded controller dump won\'t.');
  }

  function compare(list) {
    var a = list[0], out = { same: true, sizes: list.map(function (x) { return x.length; }), diffs: [], count: 0 };
    for (var k = 1; k < list.length; k++) {
      var b = list[k];
      if (b.length !== a.length) { out.same = false; out.diffs.push({ read: k + 1, sizeDiff: true }); continue; }
      var ranges = [], cur = null, count = 0;
      for (var i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) { count++; if (cur && i - cur.end <= 64) cur.end = i; else { cur = { start: i, end: i }; ranges.push(cur); } }
      }
      if (count) out.same = false;
      out.count += count;
      out.diffs.push({ read: k + 1, count: count, ranges: ranges.slice(0, 50), more: Math.max(0, ranges.length - 50) });
    }
    return out;
  }

  function crc32(b) {
    var t = crc32.t; if (!t) { t = crc32.t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } }
    var crc = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) crc = t[(crc ^ b[i]) & 0xFF] ^ (crc >>> 8);
    return ((crc ^ 0xFFFFFFFF) >>> 0).toString(16).toUpperCase().padStart(8, '0');
  }

  var api = { analyse: analyse, compare: compare, detect: detect, stats: stats, swap16: swap16, crc32: crc32, size: size, hex: hex, TYPES: TYPES };
  root.csNor = api;
  if (typeof module !== 'undefined') module.exports = api;

  if (typeof document === 'undefined') return;
  var $ = function (id) { return document.getElementById(id); };
  var drop = $('nrDrop'); if (!drop) return;
  var input = $('nrFile'), out = $('nrOut'), typeSel = $('nrType'), files = [];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var ICON = { ok: 'fa-circle-check', warn: 'fa-triangle-exclamation', bad: 'fa-circle-xmark', info: 'fa-circle-info' };

  drop.addEventListener('click', function () { input.click(); });
  drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('on'); });
  drop.addEventListener('dragleave', function () { drop.classList.remove('on'); });
  drop.addEventListener('drop', function (e) { e.preventDefault(); drop.classList.remove('on'); take(e.dataTransfer.files); });
  input.addEventListener('change', function () { take(input.files); input.value = ''; });
  typeSel.addEventListener('change', function () { if (files.length) run(); });
  $('nrClear').addEventListener('click', function () { files = []; out.textContent = ''; $('nrClear').hidden = true; });

  function take(list) {
    var add = Array.prototype.slice.call(list || []);
    if (!add.length) return;
    files = files.concat(add).slice(-3);
    var big = files.filter(function (f) { return f.size > 600 * MB; });
    if (big.length) { out.textContent = ''; out.appendChild(el('div', 'tq-note', big[0].name + ' is over 600 MB — too big to check in the browser.')); files = []; return; }
    $('nrClear').hidden = false;
    run();
  }

  function run() {
    out.textContent = ''; out.appendChild(el('p', 'nr-busy', 'Reading ' + files.length + ' file' + (files.length > 1 ? 's' : '') + '…'));
    Promise.all(files.map(function (f) { return f.arrayBuffer().then(function (ab) { return new Uint8Array(ab); }); })).then(function (bufs) {
      setTimeout(function () { show(bufs); }, 20);
    }, function () { out.textContent = ''; out.appendChild(el('div', 'tq-note', 'The file couldn\'t be read.')); });
  }

  function show(bufs) {
    out.textContent = '';
    var r = analyse(bufs[0], typeSel.value === 'auto' ? null : typeSel.value);
    if (bufs.length > 1) r.checks = r.checks.filter(function (c) { return c.title !== 'Compare two reads to be sure'; });
    var card = el('div', 'tq-card');
    var head = el('div', 'nr-head');
    head.appendChild(el('strong', null, files[0].name));
    head.appendChild(el('span', 'nr-meta', size(r.size) + ' (' + r.size.toLocaleString() + ' bytes) · ' + r.typeLabel + (typeSel.value === 'auto' ? ' (detected)' : '')));
    card.appendChild(head);
    var worst = r.checks.some(function (c) { return c.level === 'bad'; }) ? 'bad' : r.checks.some(function (c) { return c.level === 'warn'; }) ? 'warn' : 'ok';
    card.appendChild(el('div', 'nr-verdict ' + worst, worst === 'bad' ? 'This dump looks bad — don\'t write it back or rely on it.' : worst === 'warn' ? 'Mostly fine, with a few things to look at.' : 'No problems found in the structure.'));
    var ul = el('ul', 'nr-checks');
    r.checks.forEach(function (c) {
      var li = el('li', 'nr-' + c.level); var i = el('i', 'fas ' + ICON[c.level]); li.appendChild(i);
      var d = el('div'); d.appendChild(el('strong', null, c.title)); if (c.text) d.appendChild(el('span', null, c.text)); li.appendChild(d); ul.appendChild(li);
    });
    card.appendChild(ul);
    if (r.stats) card.appendChild(mapBlock(r.stats, r.size));
    var tools = el('div', 'tq-btns');
    var dl = el('button', 'btn btn-secondary btn-sm'); dl.type = 'button'; dl.innerHTML = '<i class="fas fa-right-left"></i> Download byte-swapped copy';
    dl.onclick = function () { save(swap16(bufs[0]), files[0].name.replace(/(\.[^.]*)?$/, '_swapped$1')); };
    tools.appendChild(dl);
    card.appendChild(tools);
    var hashes = el('p', 'nr-hash', 'CRC32 ' + crc32(bufs[0]));
    card.appendChild(hashes);
    if (root.crypto && crypto.subtle) crypto.subtle.digest('SHA-256', bufs[0]).then(function (h) {
      hashes.textContent += ' · SHA-256 ' + Array.prototype.map.call(new Uint8Array(h), function (x) { return x.toString(16).padStart(2, '0'); }).join('');
    });
    out.appendChild(card);

    if (bufs.length > 1) {
      var c = compare(bufs), cc = el('div', 'tq-card');
      cc.appendChild(el('strong', null, 'Comparing ' + bufs.length + ' reads'));
      cc.appendChild(el('div', 'nr-verdict ' + (c.same ? 'ok' : 'bad'), c.same ? 'All ' + bufs.length + ' reads are identical byte for byte — the read is stable.' : 'The reads are different — the connection to the chip isn\'t stable. Re-seat the clip (or check the wires), keep the board powered off, and read again until two reads match.'));
      c.diffs.forEach(function (d) {
        var p = el('p', 'nr-diff');
        if (d.sizeDiff) p.textContent = files[d.read - 1].name + ': a different size (' + size(c.sizes[d.read - 1]) + ').';
        else if (!d.count) p.textContent = files[d.read - 1].name + ': identical to the first.';
        else {
          p.textContent = files[d.read - 1].name + ': ' + d.count.toLocaleString() + ' byte' + (d.count > 1 ? 's' : '') + ' differ, in ' + (d.ranges.length + d.more) + ' place' + (d.ranges.length + d.more > 1 ? 's' : '') + ': ' +
            d.ranges.slice(0, 12).map(function (g) { return g.start === g.end ? hex(g.start) : hex(g.start) + '–' + hex(g.end); }).join(', ') + (d.ranges.length + d.more > 12 ? ' …' : '');
        }
        cc.appendChild(p);
      });
      out.appendChild(cc);
    }
  }

  function mapBlock(s, total) {
    var wrap = el('div', 'nr-map');
    wrap.appendChild(el('div', 'nr-map-h', 'Block map — each square is ' + size(s.per)));
    var grid = el('div', 'nr-grid');
    s.map.forEach(function (m) {
      var cls = m.ff === 1 ? 'ff' : m.zero === 1 ? 'zero' : m.ent > 7.5 ? 'hi' : m.ent > 4 ? 'mid' : 'lo';
      var d = el('span', 'nr-b ' + cls); d.title = hex(m.at) + ' – ' + hex(Math.min(total, m.at + m.len) - 1) + ': ' + (cls === 'ff' ? 'blank (0xFF)' : cls === 'zero' ? 'all 0x00' : 'entropy ' + m.ent.toFixed(2) + ', 0xFF ' + (m.ff * 100).toFixed(0) + '%');
      grid.appendChild(d);
    });
    wrap.appendChild(grid);
    var key = el('div', 'nr-key');
    [['hi', 'encrypted / compressed'], ['mid', 'mixed data'], ['lo', 'mostly one value'], ['ff', 'blank 0xFF'], ['zero', 'all 0x00']].forEach(function (k) { var s2 = el('span'); s2.appendChild(el('i', 'nr-b ' + k[0])); s2.appendChild(document.createTextNode(k[1])); key.appendChild(s2); });
    wrap.appendChild(key);
    return wrap;
  }

  function save(bytes, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
})(typeof window !== 'undefined' ? window : globalThis);
