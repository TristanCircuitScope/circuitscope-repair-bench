(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var CFG = window.UART_CFG || {};
  function token() { var t = document.querySelector('input[name="__RequestVerificationToken"]'); return t ? t.value : ''; }

  function Port() { this.port = null; this.reader = null; this.writer = null; this.buf = ''; this.lines = []; this.waiters = []; this.onLine = null; this.onRaw = null; this.open = false; }
  Port.prototype.connect = function (baud) {
    var self = this;
    return navigator.serial.requestPort().then(function (p) {
      self.port = p;
      return p.open({ baudRate: baud, dataBits: 8, stopBits: 1, parity: 'none', bufferSize: 65536 });
    }).then(function () {
      self.open = true;
      try { self.port.setSignals({ requestToSend: true }); } catch (e) { }
      self.writer = self.port.writable.getWriter();
      self.readLoop();
      return self.port.getInfo ? self.port.getInfo() : {};
    });
  };
  Port.prototype.readLoop = function () {
    var self = this, dec = new TextDecoder();
    self.reader = self.port.readable.getReader();
    (function pump() {
      self.reader.read().then(function (r) {
        if (r.done) return;
        var text = dec.decode(r.value, { stream: true });
        if (self.onRaw) self.onRaw(text);
        self.buf += text;
        var i;
        while ((i = self.buf.search(/\r?\n|\r/)) >= 0) {
          var line = self.buf.slice(0, i); self.buf = self.buf.slice(i + (self.buf.charAt(i) === '\r' && self.buf.charAt(i + 1) === '\n' ? 2 : 1));
          if (!line.length) continue;
          window.dispatchEvent(new CustomEvent('uart-line', { detail: line }));
          if (self.onLine) self.onLine(line);
          if (self.waiters.length) self.waiters.shift()(line); else { self.lines.push(line); if (self.lines.length > 500) self.lines.shift(); }
        }
        pump();
      }).catch(function (e) { if (self.open && self.onError) self.onError(e); });
    })();
  };
  Port.prototype.write = function (text) { return this.writer.write(new TextEncoder().encode(text)); };
  Port.prototype.nextLine = function (ms) {
    var self = this;
    if (self.lines.length) return Promise.resolve(self.lines.shift());
    return new Promise(function (res) {
      var done = false, w = function (l) { if (!done) { done = true; res(l); } };
      self.waiters.push(w);
      setTimeout(function () { if (!done) { done = true; var k = self.waiters.indexOf(w); if (k >= 0) self.waiters.splice(k, 1); res(null); } }, ms);
    });
  };
  Port.prototype.drain = function () { this.lines = []; };
  Port.prototype.close = function () {
    var self = this; self.open = false;
    return Promise.resolve().then(function () { return self.reader && self.reader.cancel().catch(function () { }); })
      .then(function () { try { self.reader && self.reader.releaseLock(); } catch (e) { } try { self.writer && self.writer.releaseLock(); } catch (e) { } })
      .then(function () { return self.port && self.port.close().catch(function () { }); });
  };

  function ps5Cmd(s) { var sum = 0; for (var i = 0; i < s.length; i++) sum += s.charCodeAt(i); return s + ':' + ('0' + (sum & 0xff).toString(16).toUpperCase()).slice(-2); }
  window.CsUart = { ps5Cmd: ps5Cmd };

  function logLine(text, cls) {
    var box = $('uaLog'); if (!box) return;
    var atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 30;
    var d = document.createElement('div'); d.className = 'ua-l ' + (cls || ''); d.textContent = text; box.appendChild(d);
    while (box.childNodes.length > 4000) box.removeChild(box.firstChild);
    if (atEnd) box.scrollTop = box.scrollHeight;
    return d;
  }
  function status(t, cls) { var s = $('uaStatus'); if (s) { s.innerHTML = t; s.className = 'ua-status ' + (cls || ''); } }

  var HAS_SERIAL = 'serial' in navigator;
  (function () { var w = $('uaWiring'); try { if (w && HAS_SERIAL && localStorage.getItem('cs-ua-wired') === '1') w.open = false; } catch (e) { } })();
  function foldWiring() { var w = $('uaWiring'); if (w) w.open = false; try { localStorage.setItem('cs-ua-wired', '1'); } catch (e) { } }

  var kept = false, onKept = [];
  function markKept() { if (kept) return; kept = true; onKept.forEach(function (f) { f(); }); }
  function newRead() { kept = false; var n = $('uaClearNote'); if (n) n.textContent = 'Clearing can\'t be undone, so copy, download or save the codes first.'; }
  function copyText(t) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
    return new Promise(function (res, rej) { var a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select();
      try { document.execCommand('copy') ? res() : rej(); } catch (e) { rej(e); } a.remove(); });
  }
  function downloadText(t, name) {
    var blob = new Blob([t], { type: 'text/plain;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
  }
  function stamp() { return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16); }
  function flash(b, label) { if (b.__busy) return; b.__busy = true; var old = b.innerHTML; b.innerHTML = '<i class="fas fa-check"></i> ' + label; setTimeout(function () { b.innerHTML = old; b.__busy = false; }, 1600); }
  function resultsBar(getText, stem) {
    var bar = $('uaResultsBar'); if (!bar) return { show: function () { } };
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ua]'); if (!b) return;
      var t = getText(); if (!t) return;
      if (b.getAttribute('data-ua') === 'copy') copyText(t).then(function () { flash(b, 'Copied'); markKept(); }, function () { flash(b, 'Couldn\'t copy'); });
      else { downloadText(t, stem + '-' + stamp() + '.txt'); flash(b, 'Downloaded'); markKept(); }
    });
    return { show: function (on) { bar.hidden = !on; } };
  }
  function boardLabel() { var sel = $('uaBoard'); return sel && sel.value && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : ''; }
  function reportHead(title) {
    return 'CircuitScope — ' + title + '\n' + (boardLabel() ? 'Board: ' + boardLabel() + '\n' : '') + 'Read: ' + new Date().toLocaleString() + '\n' + location.origin + location.pathname + '\n\n';
  }
  function watchLink(secs, noData, isQuiet) {
    var got = 0, junk = 0, t = setTimeout(function () { if (!got && (!isQuiet || isQuiet())) status(noData, 'warn'); }, secs * 1000);
    return function (text) {
      got += text.length;
      for (var i = 0; i < text.length && junk < 1000; i++) { var c = text.charCodeAt(i); if (c === 0xFFFD || (c < 32 && c !== 9 && c !== 10 && c !== 13)) junk++; }
      if (got > 60 && junk / got > 0.2 && !watchLink.warned) { watchLink.warned = true; status('What\'s coming in is garbled — usually the wrong speed, or the adapter isn\'t at the board\'s voltage, or GND isn\'t connected.', 'bad'); }
      if (got) clearTimeout(t);
    };
  }

  var PRI = { high: 'Look at first', med: 'Worth checking', unk: 'Not identified yet', low: 'Usually harmless' }, PRI_ORDER = ['high', 'med', 'unk', 'low'];
  function priority(r) {
    if (!r.found || /^known unknown/i.test(r.title || '')) return 'unk';
    var t = ((r.title || '') + ' ' + (r.description || '')).toLowerCase();
    if (/unexpected power|power cut|power loss|lost power|shutdown fail|plug was pulled|didn't shut down|rest mode/.test(t)) return 'low';
    if (/damag|replace|fail|short|vrm|apu|gddr|ddr\d|nand|ssd|\bnor\b|fatal|panic|overheat|thermal|fan\b|tpm/.test(t)) return 'high';
    return 'med';
  }
  function niceTitle(r) {
    var m = /^known unknown\s*(\d+)\s*(?:\(([^)]*)\))?/i.exec(r.title || '');
    if (!m) return r.title || ('Error ' + r.code);
    var hint = (m[2] || '').trim();
    return 'Not identified yet (#' + m[1] + ')' + (/^rare$/i.test(hint) ? ' — rare' : hint ? ' — possibly ' + hint.toLowerCase() : '');
  }

  function lookup(boardId, codes) {
    return fetch('/tools/uart/lookup', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', 'RequestVerificationToken': token() },
      body: JSON.stringify({ boardId: boardId, codes: codes })
    }).then(function (r) { return r.json(); });
  }
  function renderResults(box, data, extra, opts) {
    opts = opts || {};
    if (!data || !data.ok) { box.innerHTML = '<p class="bad">' + esc(data && data.error || 'Couldn\'t look the codes up.') + '</p>'; return; }
    if (!data.results.length) { box.innerHTML = '<p class="ua-help">No error codes to look up.</p>'; return; }
    var latest = opts.latest || null;
    var list = data.results.slice().map(function (r, i) { return { r: r, i: i, p: priority(r) }; });
    list.sort(function (a, b) { return PRI_ORDER.indexOf(a.p) - PRI_ORDER.indexOf(b.p) || (opts.rank ? (opts.rank[b.r.code] || 0) - (opts.rank[a.r.code] || 0) : a.i - b.i); });
    var sum = list.length > 1 ? '<div class="ua-sum">' + list.map(function (x) {
      return '<div class="ua-sum-row"><span class="ua-pri ' + x.p + '">' + PRI[x.p] + '</span><code>' + esc(x.r.code) + '</code><span>' + esc(x.r.found ? niceTitle(x.r) : 'Not in our database yet') + '</span>' +
        (latest && latest === x.r.code ? '<span class="ua-latest">latest</span>' : '') + '</div>';
    }).join('') + '</div>' : '';
    box.innerHTML = sum + list.map(function (x) {
      var r = x.r, ex = ((extra && extra[r.code]) || '') + (latest && latest === r.code ? '<span class="ua-latest">latest</span>' : '');
      if (!r.found) return '<div class="ua-res"><div class="ua-code">' + esc(r.code) + '</div><div><b>Not in our database yet</b>' + ex +
        '<div class="ua-help">If you work out what it means, <a href="' + esc(r.reportUrl) + '">add it to the board\'s error codes</a> so the next person knows.</div></div></div>';
      var unk = /^known unknown/i.test(r.title || '');
      var h = '<div class="ua-res"><div class="ua-code">' + esc(r.code) + '<div><span class="ua-pri ' + x.p + '">' + PRI[x.p] + '</span></div></div><div style="min-width:0;"><b>' + esc(niceTitle(r)) + '</b>' + ex;
      if (unk) h += '<div class="ua-help">Nobody has pinned this one down yet. If you find the cause, <a href="' + esc(r.url) + '">tell us what you found</a> so the next person knows.</div>';
      if (r.description && r.description !== r.title) h += '<div class="ua-desc">' + esc(r.description) + '</div>';
      if (r.fixes && r.fixes.length) h += '<div class="ua-sec">Fixes</div>' + r.fixes.map(function (f) {
        return '<details class="ua-fix"><summary>' + (f.verified ? '<i class="fas fa-circle-check ok" title="Checked by the team"></i> ' : '') + esc(f.title) + (f.confirms ? ' <span class="ua-help">· worked for ' + f.confirms + '</span>' : '') + '</summary>' +
          (f.description ? '<div class="ua-desc">' + esc(f.description) + '</div>' : '') + (f.solution ? '<div class="ua-desc" style="white-space:pre-line;">' + esc(f.solution) + '</div>' : '') + '</details>';
      }).join('');
      if (r.guides && r.guides.length) h += '<div class="ua-sec">Guides</div>' + r.guides.map(function (g) { return '<a class="ua-link" href="' + esc(g.url) + '"><i class="fas fa-book"></i> ' + esc(g.title) + '</a>'; }).join('');
      if (r.parts && r.parts.length) h += '<div class="ua-sec">Parts to check</div><div class="ua-parts">' + r.parts.map(function (p) {
        return '<a class="ua-part" href="' + esc(p.url) + '" title="' + esc(p.what || p.type) + '"><b>' + esc(p.refDes) + '</b> ' + esc(p.part || p.type) + (p.datasheet ? ' <i class="fas fa-file-pdf" title="Datasheet"></i>' : '') + '</a>';
      }).join('') + '</div>';
      h += '<div class="ua-foot"><a href="' + esc(r.url) + '">Open in troubleshooting</a>' + (r.sourceUrl ? ' · Source: <a href="' + esc(r.sourceUrl) + '" target="_blank" rel="noopener">' + esc(r.sourceName || 'link') + '</a>' : '') + '</div>';
      return h + '</div></div>';
    }).join('');
  }
  function save(tool, body) {
    return fetch('/tools/log', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', 'RequestVerificationToken': token() },
      body: JSON.stringify(Object.assign({ tool: tool }, body))
    }).then(function (r) { return r.json(); });
  }
  function wireSave(tool, build) {
    var b = $('uaSave'), box = $('uaSaveBox'); if (!b || !box) return;
    if (window.UART_GUEST) {
      var back = encodeURIComponent(location.pathname + location.search);
      box.innerHTML = '<h2><i class="fas fa-floppy-disk"></i> Save your log</h2>' +
        '<p class="ua-help" style="margin:0;"><i class="fas fa-circle-info"></i> To save your logs to your repair log, ' +
        '<a href="/account/register?returnUrl=' + back + '">register</a> or <a href="/account/login?returnUrl=' + back + '">sign in</a> — it\'s free. ' +
        'Until then nothing is kept, so note the codes down' + ($('uaDownload') ? ' or press <b>Download</b>' : '') + ' before you leave the page.</p>';
      return;
    }
    var logId = null, sig = null, busy = false, stopped = false;
    function visible() { return !box.hidden && getComputedStyle(box).display !== 'none'; }
    function go(manual) {
      if (busy || (!manual && (stopped || !visible()))) return;
      var body = build(); if (!body) return;
      var s2 = JSON.stringify(body).replace(/\\?"at\\?":\\?"[^"\\]*\\?"/g, '');
      if (!manual && s2 === sig) return;
      busy = true; if (manual) { b.disabled = true; $('uaSaved').textContent = 'Saving…'; }
      var url = logId ? '/tools/log/' + logId + '/update' : '/tools/log';
      fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', 'RequestVerificationToken': token() }, body: JSON.stringify(Object.assign({ tool: tool }, body)) })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.gone) { logId = null; sig = null; return; }
          if (!d || !d.ok) { $('uaSaved').innerHTML = '<span class="bad">' + esc((d && d.error) || 'Couldn\'t save.') + '</span>'; return; }
          logId = d.id; sig = s2; if (manual) stopped = false; markKept();
          $('uaSaved').innerHTML = '<span class="ok"><i class="fas fa-check"></i> Saved to your repair log at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.</span> <a href="' + esc(d.url) + '">Open</a> · <button type="button" class="btn btn-link btn-sm p-0" data-ua-del>Delete this entry</button>';
        })
        .catch(function () { $('uaSaved').innerHTML = '<span class="bad">Couldn\'t save — it will try again.</span>'; })
        .finally(function () { busy = false; b.disabled = false; });
    }
    b.addEventListener('click', function () { go(true); });
    setInterval(function () { go(false); }, 5000);
    ['uaDev', 'uaSerial', 'uaNotes'].forEach(function (id) { var el = $(id); if (el) el.addEventListener('change', function () { go(false); }); });
    $('uaSaved').addEventListener('click', function (e) {
      if (!e.target.closest('[data-ua-del]') || !logId) return;
      if (!confirm('Delete this read-out from your repair log? It won\'t be saved again unless you press Save.')) return;
      fetch('/tools/log/' + logId + '/delete', { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', 'RequestVerificationToken': token() } })
        .then(function () { logId = null; sig = null; stopped = true; $('uaSaved').innerHTML = '<span class="muted">Deleted. Press <b>Save</b> to save it again.</span>'; });
    });
  }

  if (!HAS_SERIAL) (function () {
    var n = $('uaNoSerial'), c = $('uaConnect'), w = $('uaWiring');
    if (c) c.disabled = true;
    if (w) w.open = true;
    if (!n) return;
    n.hidden = false;
    var url = location.origin + location.pathname, msg = n.querySelector('[data-ua-ns="msg"]');
    var mail = n.querySelector('[data-ua-ns="mail"]');
    if (mail) mail.href = 'mailto:?subject=' + encodeURIComponent('CircuitScope: ' + document.title) + '&body=' + encodeURIComponent('Open this on a computer in Chrome or Edge:\n' + url);
    n.querySelector('[data-ua-ns="copy"]').addEventListener('click', function () { copyText(url).then(function () { msg.textContent = 'Link copied.'; }, function () { msg.textContent = url; }); });
    var sh = n.querySelector('[data-ua-ns="share"]');
    if (sh && navigator.share) { sh.hidden = false; sh.addEventListener('click', function () { navigator.share({ title: document.title, url: url }).catch(function () { }); }); }
  })();

  if (CFG.mode === 'ps5') (function () {
    var PS4 = CFG.console === 'ps4';
    var SLOTS = PS4 ? 32 : 11;
    function slotArg(i) { return PS4 ? i.toString(16).toUpperCase() : String(i); }
    var port = null, readCodes = [], rawLines = [], lastResults = null;
    var serialNo = '', lastSent = null, quiet = false, rtc = {}, emptySlots = [], didRead = false;
    function boardId() { return +$('uaBoard').value; }
    function setBusy(b) {
      ['uaRead', 'uaSend'].forEach(function (k) { var e = $(k); if (e) e.disabled = b || !port; });
      var c = $('uaClear'); if (c) c.disabled = b || !port || !kept;
    }
    onKept.push(function () { var n = $('uaClearNote'); if (n) n.innerHTML = '<i class="fas fa-circle-check ok"></i> Codes kept — you can clear the log now if you want to.'; setBusy(false); });
    function ranges(list) {
      var out = [], i = 0;
      while (i < list.length) { var j = i; while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++; out.push(slotArg(list[i]) + (j > i ? '–' + slotArg(list[j]) : '')); i = j + 1; }
      return out.join(', ');
    }
    var bar = resultsBar(function () {
      if (!didRead) return '';
      var res = (lastResults && lastResults.results) || [], by = {}; res.forEach(function (r) { by[r.code] = r; });
      var t = reportHead((PS4 ? 'PS4' : 'PS5') + ' UART error log') + (readCodes.length ? readCodes.length + ' stored error' + (readCodes.length === 1 ? '' : 's') + ':\n' : 'The error log is empty.\n');
      readCodes.forEach(function (c) {
        var r = by[c.code];
        t += '\nSlot ' + slotArg(c.slot) + '  ' + c.code + '  ' + (r ? (r.found ? niceTitle(r) : 'not in our database yet') : '') + '\n';
        if (r && r.found) { if (r.description && r.description !== r.title) t += '  ' + r.description + '\n'; (r.fixes || []).forEach(function (f) { t += '  Fix: ' + f.title + '\n'; }); }
      });
      if (emptySlots.length) t += '\nEmpty slots: ' + ranges(emptySlots) + '\n';
      return t;
    }, PS4 ? 'ps4-error-log' : 'ps5-error-log');

    $('uaConnect').addEventListener('click', function () {
      if (port) { port.close().then(function () { port = null; status('Disconnected.'); $('uaConnect').innerHTML = '<i class="fas fa-plug"></i> Connect adapter'; setBusy(false); }); return; }
      port = new Port();
      port.onLine = function (l) {
        var t = l.trim();
        if (lastSent && t === lastSent) return;
        if (quiet && !/^OK/.test(t) && !/^[0-9A-F]{2}\s+[0-9A-F]{8}\b/i.test(t)) return;
        logLine(l, /^OK/.test(t) ? 'ok' : /^NG/.test(t) ? 'muted' : '');
      };
      port.onError = function (e) { status('The adapter stopped answering: ' + esc(e.message || e), 'bad'); };
      port.connect(115200).then(function (info) {
        var usb = info && info.usbVendorId ? ' (USB ' + info.usbVendorId.toString(16).padStart(4, '0') + ':' + (info.usbProductId || 0).toString(16).padStart(4, '0') + ')' : '';
        status('<i class="fas fa-link"></i> Connected' + usb + ' at 115200 baud — checking the console answers…', 'warn');
        $('uaConnect').innerHTML = '<i class="fas fa-plug-circle-xmark"></i> Disconnect';
        foldWiring(); setBusy(true);
        quiet = true; logLine('> errlog ' + slotArg(0) + ' (checking the console answers)', 'me');
        return ask('errlog ' + slotArg(0), 1500).then(function (lines) {
          quiet = false; setBusy(false);
          var answered = lines.some(function (x) { return /^(OK|NG)\b/.test(x.trim()); });
          var junk = lines.some(function (x) { return /[^\x09\x20-\x7E]/.test(x); });
          if (answered) status('<i class="fas fa-circle-check"></i> Connected' + usb + ' — the console is answering. Press <b>Read error codes</b>.', 'ok');
          else if (junk) status('Connected, but what comes back is garbled. Check the adapter is set to <b>3.3 V</b>, <b>GND</b> is connected, and nothing else is using the adapter.', 'bad');
          else status('Connected to the adapter, but <b>the console isn\'t answering</b>. Check: TX and RX crossed over (try swapping them), <b>GND</b> connected, the console\'s <b>power cable plugged in</b>, adapter at <b>3.3 V</b>. Then press <b>Read error codes</b> to try again.', 'bad');
        });
      }).catch(function (e) { port = null; if (e && e.name !== 'NotFoundError') status('Couldn\'t open the adapter: ' + esc(e.message || e), 'bad'); });
    });

    function send(cmd) { var line = ps5Cmd(cmd); lastSent = line; if (!quiet) logLine('> ' + line, 'me'); return port.write(line + '\n'); }

    function ask(cmd, wait) {
      port.drain();
      return send(cmd).then(function () {
        var got = [];
        function more(first) {
          return port.nextLine(first ? wait : 250).then(function (l) {
            if (l == null) return got;
            if (l.indexOf(cmd) === 0) return more(first);
            got.push(l); return more(false);
          });
        }
        return more(true);
      });
    }

    $('uaRead').addEventListener('click', function () {
      if (!port) return;
      newRead(); setBusy(true); readCodes = []; rawLines = []; rtc = {}; emptySlots = []; quiet = true;
      logLine('> errlog 0 … ' + slotArg(SLOTS - 1), 'me');
      status('Reading the error log…', 'warn');
      var i = 0, answered = 0;
      (function next() {
        if (i >= SLOTS) return finish();
        ask('errlog ' + slotArg(i), 1500).then(function (lines) {
          var got = null;
          lines.forEach(function (l) {
            rawLines.push({ slot: i, line: l });
            var t = l.trim(), w = t.split(/\s+/);
            if (w[0] === 'OK' || w[0] === 'NG') answered++;
            var row = w[0] === 'OK' ? 2 : /^[0-9A-F]{2}$/i.test(w[0]) && /^[0-9A-F]{8}$/i.test(w[1] || '') ? 1 : -1;
            var c = row > 0 ? w[row] : null;
            if (c && /^[0-9A-F]{8}$/i.test(c) && !/^F{8}$/i.test(c) && !/^0{8}$/.test(c) && !got) {
              got = c.toUpperCase();
              if (/^[0-9A-F]{8}$/i.test(w[row + 1] || '')) { var v = parseInt(w[row + 1], 16); if (!rtc[got] || v > rtc[got]) rtc[got] = v; }
            }
            if (got && !readCodes.some(function (r) { return r.slot === i; })) readCodes.push({ slot: i, code: got, line: t });
          });
          if (!got && lines.some(function (l) { return /^NG\b/.test(l.trim()); })) emptySlots.push(i);
          $('uaProg').style.width = ((i + 1) / SLOTS * 100) + '%';
          i++; next();
        });
      })();
      function finish() {
        quiet = false; setBusy(false);
        var withCode = readCodes.map(function (c) { return c.slot; });
        logLine('Read ' + SLOTS + ' slots: ' + (withCode.length ? 'errors in slot' + (withCode.length === 1 ? ' ' : 's ') + ranges(withCode) : 'no errors') + (emptySlots.length ? ' · slot' + (emptySlots.length === 1 ? ' ' : 's ') + ranges(emptySlots) + ' empty' : ''), 'muted');
        if (!answered) { status('The console didn\'t answer. Check the wiring (TX ↔ RX crossed, ground connected), that the adapter is set to 3.3 V, and that the console\'s power cable is plugged in.', 'bad'); return; }
        var uniq = []; readCodes.forEach(function (c) { if (uniq.indexOf(c.code) < 0) uniq.push(c.code); });
        status(uniq.length ? '<i class="fas fa-circle-check"></i> Found ' + readCodes.length + ' stored error' + (readCodes.length === 1 ? '' : 's') + ' (' + uniq.length + ' different). Looking them up…' : '<i class="fas fa-circle-check"></i> The error log is empty.', 'ok');
        $('uaSaveBox').hidden = false; didRead = true; bar.show(true);
        if (!uniq.length) { $('uaResults').innerHTML = '<p class="ok"><i class="fas fa-circle-check"></i> No errors stored on this console.</p>'; lastResults = { ok: true, results: [] }; return; }
        var extra = {};
        readCodes.forEach(function (c) { extra[c.code] = (extra[c.code] || '') + ' <span class="ua-help">· slot ' + slotArg(c.slot) + '</span>'; });
        lookup(boardId(), uniq).then(function (d) { lastResults = d; renderResults($('uaResults'), d, extra, resultOpts()); status('<i class="fas fa-circle-check"></i> ' + uniq.length + ' error code' + (uniq.length === 1 ? '' : 's') + ' looked up — see Results.', 'ok'); })
          .catch(function () { status('Read the codes, but couldn\'t look them up — check your internet connection.', 'bad'); });
      }
    });

    $('uaClear').addEventListener('click', function () {
      if (!port || !confirm('Clear the error log on this console? Read and save the codes first — they can\'t be got back afterwards.')) return;
      setBusy(true);
      ask('errlog clear', 2000).then(function (lines) {
        setBusy(false);
        var ok = lines.some(function (l) { return /^OK/.test(l.trim()); }), ng = lines.some(function (l) { return /^NG/.test(l.trim()); });
        status(ok ? '<i class="fas fa-circle-check"></i> Error log cleared. Power the console on, then read the log again to see what comes back.' : ng ? 'The console said no (NG) — try again.' : 'No answer to the clear command.', ok ? 'ok' : 'bad');
      });
    });

    $('uaSendForm').addEventListener('submit', function (e) {
      e.preventDefault(); if (!port) return;
      var v = $('uaCmd').value.trim(); if (!v) return;
      var withSum = $('uaSum').checked;
      var line = withSum ? ps5Cmd(v) : v;
      logLine('> ' + line, 'me'); port.write(line + '\n');
      $('uaCmd').value = '';
    });

    function resultOpts() {
      var codes = Object.keys(rtc), uniq = []; readCodes.forEach(function (c) { if (uniq.indexOf(c.code) < 0) uniq.push(c.code); });
      if (uniq.length < 2 || codes.length !== uniq.length) return {};
      var best = codes.reduce(function (a, b) { return rtc[b] > rtc[a] ? b : a; });
      return { latest: best, rank: rtc };
    }
    $('uaBoard').addEventListener('change', function () { if (readCodes.length) { var uniq = []; readCodes.forEach(function (c) { if (uniq.indexOf(c.code) < 0) uniq.push(c.code); }); var extra = {}; readCodes.forEach(function (c) { extra[c.code] = (extra[c.code] || '') + ' <span class="ua-help">· slot ' + slotArg(c.slot) + '</span>'; }); lookup(boardId(), uniq).then(function (d) { lastResults = d; renderResults($('uaResults'), d, extra, resultOpts()); }); } });

    wireSave(PS4 ? 'uart-ps4' : 'uart-ps5', function () {
      var sel = $('uaBoard'), name = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : (PS4 ? 'PS4' : 'PS5');
      var found = (lastResults && lastResults.results || []).map(function (r) { return r.code + (r.found ? ' ' + (r.title || '') : ' (unknown)'); });
      return {
        deviceName: $('uaDev').value || name, boardId: boardId(), serial: $('uaSerial').value,
        summary: (readCodes.length ? readCodes.length + ' stored error' + (readCodes.length === 1 ? '' : 's') + ': ' + found.join(' · ') : 'Error log empty').slice(0, 300),
        data: JSON.stringify({ codes: readCodes, lines: rawLines, lookedUp: (lastResults && lastResults.results || []).map(function (r) { return { code: r.code, found: r.found, title: r.title }; }), at: new Date().toISOString() }),
        notes: $('uaNotes').value
      };
    });
    setBusy(false);
  })();

  if (CFG.mode === 'monitor') (function () {
    var port = null, board = CFG.board || null, known = {}, spotted = {}, spottedOrder = [], codeRe = null, all = [];
    function buildRe() {
      var list = Object.keys(known).filter(function (c) { return c.length >= 3; }).sort(function (a, b) { return b.length - a.length; })
        .map(function (c) { return c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
      codeRe = list.length ? new RegExp('(^|[^0-9A-Za-z])(' + list.join('|') + ')(?![0-9A-Za-z])', 'gi') : null;
    }
    function loadBoard(id) {
      return fetch('/tools/uart/codes?board=' + id, { headers: { 'X-Requested-With': 'fetch' } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (!d) return;
        board = d.board; known = {}; d.codes.forEach(function (c) { known[c.toUpperCase()] = true; }); buildRe();
        var nm = d.board.name + (d.board.model && d.board.name.toLowerCase().indexOf(String(d.board.model).toLowerCase()) < 0 ? ' (' + d.board.model + ')' : '');
        $('uaBoardName').innerHTML = '<a href="' + esc(d.board.url) + '">' + esc(nm) + '</a> · ' + d.codes.length + ' known codes';
        $('uaBoardId').value = d.board.id;
      });
    }
    var t = null;
    $('uaFind').addEventListener('input', function () {
      clearTimeout(t); var q = this.value.trim();
      if (q.length < 2) { $('uaFindList').innerHTML = ''; return; }
      t = setTimeout(function () {
        fetch('/api/search?q=' + encodeURIComponent(q), { headers: { 'X-Requested-With': 'fetch' } }).then(function (r) { return r.json(); }).then(function (d) {
          $('uaFindList').innerHTML = (d.boards || []).map(function (b) { return '<button type="button" class="ua-pick" data-id="' + b.boardId + '">' + esc(b.boardName) + (b.modelNumber ? ' <span class="ua-help">' + esc(b.modelNumber) + '</span>' : '') + '</button>'; }).join('') || '<div class="ua-help">No boards found.</div>';
        });
      }, 250);
    });
    $('uaFindList').addEventListener('click', function (e) {
      var b = e.target.closest('[data-id]'); if (!b) return;
      $('uaFindList').innerHTML = ''; $('uaFind').value = '';
      loadBoard(+b.getAttribute('data-id'));
    });
    if (board && board.id) loadBoard(board.id);

    function onLine(l) {
      all.push(l); if (all.length > 20000) all.shift();
      var d = logLine(l);
      if (!codeRe || !d) return;
      codeRe.lastIndex = 0; var m, hit = false;
      while ((m = codeRe.exec(l))) {
        var code = m[2].toUpperCase(); hit = true;
        if (!spotted[code]) { spotted[code] = 0; spottedOrder.push(code); }
        spotted[code]++;
      }
      if (hit) { d.classList.add('hit'); renderSpotted(); }
    }
    var lookTimer = null, lastData = null;
    var mbar = resultsBar(function () {
      if (!spottedOrder.length) return '';
      var by = {}; ((lastData && lastData.results) || []).forEach(function (r) { by[r.code] = r; });
      var t = reportHead('serial monitor') + (board ? 'Board: ' + board.name + '\n\n' : '') + 'Codes seen in the output:\n';
      spottedOrder.forEach(function (c) { var r = by[c]; t += '\n' + c + '  ×' + spotted[c] + '  ' + (r ? (r.found ? niceTitle(r) : 'not in our database yet') : '') + '\n'; if (r && r.found) (r.fixes || []).forEach(function (f) { t += '  Fix: ' + f.title + '\n'; }); });
      return t;
    }, 'uart-codes');
    function renderSpotted() {
      $('uaSpotCount').textContent = spottedOrder.length ? spottedOrder.length + ' spotted' : '';
      clearTimeout(lookTimer);
      lookTimer = setTimeout(function () {
        if (!board) return;
        var extra = {}; spottedOrder.forEach(function (c) { extra[c] = ' <span class="ua-help">· seen ' + spotted[c] + '×</span>'; });
        lookup(board.id, spottedOrder.slice(-40)).then(function (d) { lastData = d; renderResults($('uaResults'), d, extra); mbar.show(true); });
      }, 600);
    }

    $('uaConnect').addEventListener('click', function () {
      if (port) { port.close().then(function () { port = null; status('Disconnected.'); $('uaConnect').innerHTML = '<i class="fas fa-plug"></i> Connect adapter'; }); return; }
      var baud = +$('uaBaud').value || 115200;
      port = new Port(); port.onLine = onLine;
      port.onRaw = watchLink(8, 'Connected, but nothing has come in yet. Switch the board on (most print as they start). Still nothing? Swap TX and RX, and check GND is connected.');
      port.onError = function (e) { status('The adapter stopped answering: ' + esc(e.message || e), 'bad'); };
      port.connect(baud).then(function () {
        status('<i class="fas fa-link"></i> Connected at ' + baud + ' baud — power the device on and watch its output. Gibberish usually means the wrong speed.', 'ok');
        $('uaConnect').innerHTML = '<i class="fas fa-plug-circle-xmark"></i> Disconnect'; foldWiring();
      }).catch(function (e) { port = null; if (e && e.name !== 'NotFoundError') status('Couldn\'t open the adapter: ' + esc(e.message || e), 'bad'); });
    });
    $('uaSendForm').addEventListener('submit', function (e) {
      e.preventDefault(); if (!port) return;
      var v = $('uaCmd').value; if (!v) return;
      var end = { lf: '\n', crlf: '\r\n', cr: '\r', none: '' }[$('uaEol').value];
      logLine('> ' + v, 'me'); port.write(v + end); $('uaCmd').value = '';
    });
    $('uaClearLog').addEventListener('click', function () { $('uaLog').innerHTML = ''; all = []; spotted = {}; spottedOrder = []; $('uaResults').innerHTML = ''; $('uaSpotCount').textContent = ''; mbar.show(false); });
    $('uaDownload').addEventListener('click', function () {
      var blob = new Blob([all.join('\n')], { type: 'text/plain' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'uart-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.txt'; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    });
    wireSave('uart', function () {
      if (!all.length) { $('uaSaved').innerHTML = '<span class="bad">Nothing captured yet.</span>'; return null; }
      return {
        deviceName: $('uaDev').value || (board ? board.name : 'Serial device'), boardId: board ? board.id : null, serial: $('uaSerial').value,
        summary: (spottedOrder.length ? 'Codes seen: ' + spottedOrder.join(', ') : all.length + ' lines captured, no known codes').slice(0, 300),
        data: JSON.stringify({ baud: +$('uaBaud').value, spotted: spotted, lines: all.slice(-1500), at: new Date().toISOString() }),
        notes: $('uaNotes').value
      };
    });
  })();

  if (CFG.mode === 'xbox') (function () {
    var port = null, DB = null, events = [], last = {}, refsDone = {}, boardInfo = null;
    var xbar = resultsBar(function () {
      if (!events.length) return '';
      var t = reportHead('Xbox POST codes') + 'Console: ' + (MODEL_NAMES[model()] || model()) + '\n\nLatest: ' + ['SMC', 'SP', 'CPU', 'OS'].filter(function (f) { return last[f]; }).map(function (f) { return f + ' ' + hex(last[f].code) + (last[f].hit ? ' ' + last[f].hit.name : ''); }).join(' · ') + '\n';
      var errs = [], seen = {}; for (var i = events.length - 1; i >= 0; i--) { var e = events[i], k = e.flavor + e.code; if (seen[k]) continue; seen[k] = true; if (e.hit && e.hit.error) errs.push(e); }
      t += '\n' + (errs.length ? 'Errors:\n' + errs.map(function (e) { return e.flavor + ' ' + hex(e.code) + '  ' + e.hit.name + (e.hit.description ? '\n  ' + e.hit.description : ''); }).join('\n') : 'No error codes, only progress codes.') + '\n';
      t += '\nStep by step (oldest first):\n' + events.slice(-80).map(function (e) { return e.at.toLocaleTimeString() + '  ' + e.flavor + ' ' + hex(e.code) + (e.hit ? '  ' + e.hit.name : '') + (e.count > 1 ? '  ×' + e.count : ''); }).join('\n') + '\n';
      return t;
    }, 'xbox-post');
    var MODEL_NAMES = { XOP: 'Xbox One (original)', XOS: 'Xbox One S', XOX: 'Xbox One X', XSS: 'Xbox Series S', XSX: 'Xbox Series X' };
    function model() { return $('uaModel').value; }
    function boardId() { return +($('uaBoard').value || 0); }
    function guessModel() {
      var n = ($('uaBoard').options[$('uaBoard').selectedIndex] || {}).text || '';
      var m = /series\s*x/i.test(n) ? 'XSX' : /series\s*s/i.test(n) ? 'XSS' : /one\s*x/i.test(n) ? 'XOX' : /one\s*s/i.test(n) ? 'XOS' : /one/i.test(n) ? 'XOP' : null;
      if (m) $('uaModel').value = m;
    }
    $('uaBoard').addEventListener('change', function () { guessModel(); refsDone = {}; render(); });
    $('uaModel').addEventListener('change', function () { events.forEach(function (e) { e.hit = decode(e.flavor, e.code); }); render(); });
    guessModel();

    fetch('/tools/uart/xbox/codes', { headers: { 'X-Requested-With': 'fetch' } }).then(function (r) { return r.json(); }).then(function (d) {
      DB = d;
      DB.codes.forEach(function (c) { try { c.big = BigInt(c.code); c.bigMask = c.mask ? BigInt(c.mask) : null; c.models = c.console.split(',').map(function (x) { return x.trim(); }); } catch (e) { c.big = null; } });
      DB.masks.forEach(function (c) { try { c.big = BigInt(c.code); c.bigMask = BigInt(c.mask || '0xFFFF'); c.models = c.console.split(','); } catch (e) { c.big = null; } });
      $('uaDbInfo').innerHTML = DB.codes.length + ' codes from <a href="' + esc(DB.site) + '" target="_blank" rel="noopener">errors.xboxresearch.com</a>' + (DB.live ? ' (up to date)' : ' (saved copy)');
    }).catch(function () { $('uaDbInfo').textContent = 'Couldn\'t load the code list.'; });

    function bits(n) { var c = 0; while (n > 0n) { c += Number(n & 1n); n >>= 1n; } return c; }
    function decode(flavor, code) {
      if (!DB) return null;
      var m = model(), best = null, bestBits = -1;
      DB.codes.forEach(function (c) {
        if (c.big == null || c.type.toUpperCase() !== flavor) return;
        if (c.models.indexOf(m) < 0 && c.models.indexOf('ALL') < 0) return;
        var ok = c.bigMask == null ? c.big === code : (code & c.bigMask) === (c.big & c.bigMask);
        if (!ok) return;
        var b = c.bigMask == null ? 64 : bits(c.bigMask);
        if (b > bestBits) { best = c; bestBits = b; }
      });
      if (!best && flavor === 'SMC') DB.masks.forEach(function (c) { if (c.big != null && (code & c.bigMask) === (c.big & c.bigMask) && c.models.indexOf(m) >= 0) best = { name: c.name, description: c.description, error: /^(FATAL|THERMAL)$/i.test(c.name), category: true }; });
      return best;
    }
    function hex(code) { var h = code.toString(16).toUpperCase(); return '0x' + (h.length < 4 ? '0000'.slice(h.length) + h : h); }
    function refsIn(text) {
      var out = [], re = /\b([A-Z]{1,3}[0-9]{1,2}[A-Z]{0,2}[0-9]{0,3})\b/g, m;
      while ((m = re.exec(text || ''))) if (/[0-9]/.test(m[1]) && out.indexOf(m[1]) < 0) out.push(m[1]);
      return out;
    }

    function onLine(l) {
      var clean = l.replace(/\x1b\[[0-9;]*m/g, '');
      var m = clean.match(/^\s*(CPU|SP|SMC|OS)\s*:\s*0x([0-9a-f]+)/i);
      logLine(clean, m ? 'ok' : '');
      if (!m) return;
      var flavor = m[1].toUpperCase(), code;
      try { code = BigInt('0x' + m[2]); } catch (e) { return; }
      var prev = events[events.length - 1];
      if (prev && prev.flavor === flavor && prev.code === code) { prev.count++; prev.at = new Date(); }
      else events.push({ flavor: flavor, code: code, count: 1, at: new Date(), hit: decode(flavor, code) });
      if (events.length > 2000) events.shift();
      last[flavor] = events[events.length - 1];
      render();
    }

    var renderTimer = null;
    function render() { clearTimeout(renderTimer); renderTimer = setTimeout(doRender, 120); }
    function doRender() {
      $('uaNow').innerHTML = ['SMC', 'SP', 'CPU', 'OS'].map(function (f) {
        var e = last[f]; if (!e) return '<div class="ua-now"><span class="ua-help">' + f + '</span><b>—</b></div>';
        var bad = e.hit && e.hit.error;
        return '<div class="ua-now' + (bad ? ' err' : '') + '"><span class="ua-help">' + f + '</span><b>' + esc(hex(e.code)) + '</b><small>' + esc(e.hit ? e.hit.name : 'not in the list') + '</small></div>';
      }).join('');
      var errs = [], seen = {};
      for (var i = events.length - 1; i >= 0; i--) {
        var e = events[i], k = e.flavor + e.code;
        if (seen[k]) continue; seen[k] = true;
        if (e.hit && e.hit.error) errs.push(e);
      }
      var refs = [];
      errs.forEach(function (e) { refsIn(e.hit.description).forEach(function (r) { if (refs.indexOf(r) < 0) refs.push(r); }); });
      $('uaResults').innerHTML = errs.length ? errs.map(function (e) {
        var h = e.hit, rs = refsIn(h.description);
        return '<div class="ua-res"><div class="ua-code">' + esc(e.flavor) + ' ' + esc(hex(e.code)) + '</div><div style="min-width:0;"><b>' + esc(h.name) + '</b>' + (h.category ? ' <span class="ua-help">(category only)</span>' : '') +
          (e.count > 1 ? ' <span class="ua-help">· ×' + e.count + '</span>' : '') +
          (h.description ? '<div class="ua-desc">' + esc(h.description) + '</div>' : '') +
          (rs.length ? '<div class="ua-sec">Parts named</div><div class="ua-parts">' + rs.map(function (r) { var p = refsDone[r]; return p ? '<a class="ua-part" href="' + esc(p.url) + '" title="' + esc(p.what || p.type) + '"><b>' + esc(p.refDes) + '</b> ' + esc(p.part || p.type) + (p.datasheet ? ' <i class="fas fa-file-pdf" title="Datasheet"></i>' : '') + '</a>' : '<span class="ua-part muted">' + esc(r) + '</span>'; }).join('') + '</div>' : '') +
          '<div class="ua-foot">From the <a href="' + esc(DB.site) + '" target="_blank" rel="noopener">xboxresearch error list</a>' + (boardInfo ? ' · <a href="' + esc(boardInfo.troubleshooting) + '">' + esc(boardInfo.name) + ' troubleshooting</a>' : '') + '</div></div></div>';
      }).join('') : '<p class="ua-help" style="margin:0;">' + (events.length ? 'No error codes so far — the console is reporting progress codes only.' : 'Codes appear here once the console starts.') + '</p>';
      var want = refs.filter(function (r) { return !(r in refsDone); });
      if (want.length && boardId()) {
        want.forEach(function (r) { refsDone[r] = null; });
        fetch('/tools/uart/refs', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', 'RequestVerificationToken': token() },
          body: JSON.stringify({ boardId: boardId(), refs: want }) }).then(function (r) { return r.json(); }).then(function (d) {
            if (!d.ok) return; boardInfo = d.board;
            d.parts.forEach(function (p) { refsDone[p.refDes.toUpperCase()] = p; });
            if (d.parts.length) render();
          }).catch(function () { });
      }
      $('uaTimeline').innerHTML = events.slice(-60).reverse().map(function (e) {
        return '<div class="ua-tl' + (e.hit && e.hit.error ? ' err' : '') + '"><span class="ua-help">' + e.at.toLocaleTimeString() + '</span> <b>' + esc(e.flavor) + '</b> <code>' + esc(hex(e.code)) + '</code> ' +
          esc(e.hit ? e.hit.name : '') + (e.count > 1 ? ' <span class="ua-help">×' + e.count + '</span>' : '') + '</div>';
      }).join('');
      if (events.length) { $('uaSaveBox').hidden = false; xbar.show(true); }
    }

    function startPost() { if (port) port.write('\x03').then(function () { return port.write('post\r\n'); }); }
    $('uaConnect').addEventListener('click', function () {
      if (port) { port.close().then(function () { port = null; status('Disconnected.'); $('uaConnect').innerHTML = '<i class="fas fa-plug"></i> Connect Pico'; $('uaStart').disabled = true; }); return; }
      port = new Port(); port.onLine = onLine;
      port.onRaw = watchLink(6, 'Connected, but nothing has come from the Pico yet. Is it running <b>PicoDurangoPOST</b> (it shows up as a serial port once flashed), and did you pick the right port? Press <b>Start monitoring</b> to ask again.');
      port.onError = function (e) { status('The Pico stopped answering: ' + esc(e.message || e), 'bad'); };
      port.connect(115200).then(function () {
        status('<i class="fas fa-link"></i> Connected to the Pico. Plug the console\'s power in (and press the power button) — POST codes appear as it starts.', 'ok');
        $('uaConnect').innerHTML = '<i class="fas fa-plug-circle-xmark"></i> Disconnect'; $('uaStart').disabled = false; foldWiring();
        setTimeout(startPost, 400);
      }).catch(function (e) { port = null; if (e && e.name !== 'NotFoundError') status('Couldn\'t open the Pico: ' + esc(e.message || e), 'bad'); });
    });
    $('uaStart').addEventListener('click', startPost);
    $('uaReset').addEventListener('click', function () { events = []; last = {}; $('uaLog').innerHTML = ''; xbar.show(false); render(); });

    wireSave('uart-xbox', function () {
      if (!events.length) return null;
      var errs = events.filter(function (e) { return e.hit && e.hit.error; });
      var names = []; errs.forEach(function (e) { var t = e.flavor + ' ' + hex(e.code) + ' ' + e.hit.name; if (names.indexOf(t) < 0) names.push(t); });
      return {
        deviceName: $('uaDev').value || MODEL_NAMES[model()], boardId: boardId() || null, serial: $('uaSerial').value,
        summary: (names.length ? 'Errors: ' + names.join(' · ') : events.length + ' POST codes, no errors').slice(0, 300),
        data: JSON.stringify({ model: model(), source: DB && DB.source, events: events.slice(-1000).map(function (e) { return { at: e.at.toISOString(), flavor: e.flavor, code: hex(e.code), count: e.count, name: e.hit && e.hit.name, error: !!(e.hit && e.hit.error) }; }) }),
        notes: $('uaNotes').value
      };
    });
  })();

  if (CFG.mode === 'ps3') (function () {
    var port = null, rx = '', authed = false, readCodes = [], rawAll = '';
    var AUTH1 = '10' + new Array(127).join('0');
    var C = window.CsCodes && window.CsCodes.ps3;
    function type() { return $('uaType').value; }
    function baud() { return type() === 'CXRF' ? 115200 : 57600; }
    function hex2(n) { return ('0' + (n & 0xff).toString(16).toUpperCase()).slice(-2); }
    function sum(str) { var t = 0; for (var i = 0; i < str.length; i++) t += str.charCodeAt(i); return t % 0x100; }
    function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function setBusy(b) {
      ['uaAuth', 'uaRead', 'uaSend'].forEach(function (k) { var e = $(k); if (e) e.disabled = b || !port; });
      var c = $('uaClear'); if (c) c.disabled = b || !port || !kept;
    }
    onKept.push(function () { var n = $('uaClearNote'); if (n) n.innerHTML = '<i class="fas fa-circle-check ok"></i> Codes kept — you can clear the log now if you want to.'; setBusy(false); });
    var didRead = false;
    var p3bar = resultsBar(function () {
      if (!didRead) return '';
      var t = reportHead('PS3 Syscon error log') + 'Syscon: ' + type() + '\n\n' + (readCodes.length ? readCodes.length + ' error code' + (readCodes.length === 1 ? '' : 's') + ':\n' : 'No errors recorded.\n');
      readCodes.forEach(function (e) { t += '\n' + e.code + '  ' + e.category + ' ' + e.err + (e.frequent ? ' (happens often)' : '') + '\n  ' + (e.meaning || 'Not in the known list yet.') + '\n  Happened ' + e.when + '.\n'; });
      return t;
    }, 'ps3-error-log');

    function command(com, wait) {
      wait = wait || 1000;
      var t = type(), chunks = [];
      var pre = Promise.resolve();
      if (t === 'CXR') {
        var cs = hex2(sum(com));
        if (com.length <= 10) chunks.push('C:' + cs + ':' + com + '\r\n');
        else {
          var j = 10; chunks.push('C:' + cs + ':' + com.slice(0, j));
          for (var i = com.length - j; i > 15; i -= 15) { chunks.push(com.slice(j, j + 15)); j += 15; }
          chunks.push(com.slice(j) + '\r\n');
        }
      } else if (t === 'SW') {
        if (com.length >= 0x40) pre = command('SETCMDLONG FF FF', 500);
        chunks.push(com + ':' + hex2(sum(com)) + '\r\n');
      } else chunks.push(com + '\r\n');
      return pre.then(function () {
        rx = '';
        logLine('> ' + com.slice(0, 80) + (com.length > 80 ? '…' : ''), 'me');
        return chunks.reduce(function (p, c) { return p.then(function () { return port.write(c); }); }, Promise.resolve());
      }).then(function () { return sleep(wait); }).then(function () {
        var raw = rx.trim(); rawAll += raw + '\n';
        if (raw) raw.split(/\r?\n/).forEach(function (l) { if (l.trim()) logLine(l.trim()); });
        return parse(raw);
      });
    }
    function parse(raw) {
      var t = type();
      if (t === 'CXR') {
        var a = raw.split(':');
        if (a.length !== 3) return { code: -1, data: [], raw: raw, error: 'Unexpected answer' };
        if (a[0] !== 'R' && a[0] !== 'E') return { code: -1, data: [], raw: raw, error: 'Bad answer start' };
        if (a[1] !== hex2(sum(a[2]))) return { code: -1, data: [], raw: raw, error: 'Checksum' };
        var d = a[2].split(' ');
        return { code: parseInt(d[1], 16), data: d[0] === 'OK' ? d.slice(2) : [], raw: raw };
      }
      if (t === 'SW') {
        var lines = raw.split('\n').map(function (l) { return l.replace(/\r/g, ''); }).filter(Boolean), body = [];
        for (var i = 0; i < lines.length; i++) {
          var k = lines[i].lastIndexOf(':'); if (k < 0) return { code: -1, data: [], raw: raw, error: 'Unexpected answer' };
          var txt = lines[i].slice(0, k), c = lines[i].slice(k + 1);
          if (c !== hex2(sum(txt))) return { code: -1, data: [], raw: raw, error: 'Checksum' };
          body.push(txt);
        }
        var last = (body[body.length - 1] || '').split(' ');
        var code = /^[0-9A-F]{8}$/i.test(last[1] || '') ? parseInt(last[1], 16) : 0;
        return { code: code, data: body.length === 1 ? last.slice(2) : body.slice(0, -1), raw: raw };
      }
      return { code: 0, data: [raw], raw: raw };
    }

    $('uaConnect').addEventListener('click', function () {
      if (port) { port.close().then(function () { port = null; authed = false; status('Disconnected.'); $('uaConnect').innerHTML = '<i class="fas fa-plug"></i> Connect adapter'; setBusy(false); }); return; }
      port = new Port(); port.onRaw = function (t) { rx += t; };
      port.onError = function (e) { status('The adapter stopped answering: ' + esc(e.message || e), 'bad'); };
      port.connect(baud()).then(function () {
        status('<i class="fas fa-link"></i> Connected at ' + baud() + ' baud (' + esc(type()) + '). Press <b>Authenticate</b>.', 'ok');
        $('uaConnect').innerHTML = '<i class="fas fa-plug-circle-xmark"></i> Disconnect'; setBusy(false); foldWiring();
      }).catch(function (e) { port = null; if (e && e.name !== 'NotFoundError') status('Couldn\'t open the adapter: ' + esc(e.message || e), 'bad'); });
    });
    $('uaType').addEventListener('change', function () { if (port) status('Disconnect and connect again to use the new syscon type (it changes the speed).', 'warn'); });

    function serverAuth(auth1) {
      return fetch('/tools/uart/ps3/auth', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', 'RequestVerificationToken': token() },
        body: JSON.stringify({ auth1: auth1 }) }).then(function (r) { return r.json(); });
    }
    $('uaAuth').addEventListener('click', function () {
      if (!port) return; setBusy(true); status('Authenticating…', 'warn');
      var t = type(), fail = function (m) { setBusy(false); status('Authentication failed: ' + esc(m) + '. Check the wiring and the syscon type, then try again (it sometimes takes a couple of tries).', 'bad'); };
      var p;
      if (t === 'CXR' || t === 'SW') {
        p = command('AUTH1 ' + AUTH1, 1500).then(function (r) {
          var a1 = r.code === 0 && r.data[0] ? r.data[0] : ((r.raw.match(/10100000FFFFFFFF[0-9A-F]{96}/i) || [])[0]);
          if (!a1) throw new Error(!r.raw ? 'no answer at all — swap TX and RX, check GND, make sure the power cable is in and the syscon type (speed) is right' : (r.error || 'no AUTH1 answer'));
          return serverAuth(a1);
        }).then(function (d) {
          if (!d.ok) throw new Error(d.error);
          return command('AUTH2 ' + d.auth2, 1500);
        }).then(function (r) { if (r.code !== 0) throw new Error('the syscon didn\'t accept AUTH2'); });
      } else {
        p = command('scopen', 1000).then(function (r) {
          if (r.raw.indexOf('SC_READY') < 0) throw new Error('no SC_READY — is the syscon in internal mode?');
          return command(AUTH1, 1500);
        }).then(function (r) {
          var a1 = (r.raw.match(/10100000FFFFFFFF[0-9A-F]{96}/i) || [])[0];
          if (!a1) throw new Error('no AUTH1 answer');
          return serverAuth(a1);
        }).then(function (d) {
          if (!d.ok) throw new Error(d.error);
          return command(d.auth2, 1500);
        }).then(function (r) { if (r.raw.indexOf('SC_SUCCESS') < 0) throw new Error('the syscon didn\'t say SC_SUCCESS'); });
      }
      p.then(function () { authed = true; setBusy(false); status('<i class="fas fa-circle-check"></i> Authenticated. Press <b>Read error log</b>.', 'ok'); })
       .catch(function (e) { fail(e.message || String(e)); });
    });

    function decode(code) {
      var s = code.toUpperCase(), st = s.slice(2, 4), cat = s.charAt(4), err = s.slice(4, 8);
      var when = st === '80' ? 'while the console was running' : st === '90' ? 'while it was switching off' : st === 'A0' ? 'just after the syscon reset (standby)'
        : parseInt(st, 16) <= 0x7F ? 'at start-up step ' + st + (C && C.steps[st] ? ' (' + C.steps[st] + ')' : '') : 'at stage ' + st;
      return { code: s, frequent: s.charAt(1) === 'F', when: when, category: (C && C.categories[cat]) || 'Error', meaning: (C && C.errors[err]) || null, err: err };
    }
    $('uaRead').addEventListener('click', function () {
      if (!port) return;
      if (!authed && !confirm('You haven\'t authenticated yet — most syscons won\'t give the error log until you do. Try anyway?')) return;
      newRead(); setBusy(true); status('Reading the error log…', 'warn');
      command('errlog', 2500).then(function (r) {
        setBusy(false);
        var found = [], m, re = /\b(A[0-9A-F]{7})\b/gi;
        while ((m = re.exec(r.raw))) { var c = m[1].toUpperCase(); if (found.indexOf(c) < 0) found.push(c); }
        readCodes = found.map(decode);
        readCodes.sort(function (a, b) { return (/fatal/i.test(b.category) ? 1 : 0) - (/fatal/i.test(a.category) ? 1 : 0); });
        $('uaSaveBox').hidden = false; if (r.raw) { didRead = true; p3bar.show(true); }
        if (!r.raw) { status('No answer. Authenticate first, and check the wiring.', 'bad'); return; }
        if (!found.length) { status('<i class="fas fa-circle-check"></i> Read the log — no error codes in it. (The raw answer is in the Syscon pane.)', 'ok'); $('uaResults').innerHTML = '<p class="ok">No errors recorded.</p>'; return; }
        status('<i class="fas fa-circle-check"></i> Found ' + found.length + ' error code' + (found.length === 1 ? '' : 's') + '.', 'ok');
        render();
        lookup(+$('uaBoard').value || 0, found).then(function (d) { if (d && d.ok) render(d.results); }).catch(function () { });
      });
    });
    function render(db) {
      var byCode = {}; (db || []).forEach(function (x) { if (x.found) byCode[x.code.toUpperCase()] = x; });
      var pri = function (e) { return /fatal/i.test(e.category) ? 'high' : 'med'; };
      var sum = readCodes.length > 1 ? '<div class="ua-sum">' + readCodes.map(function (e) {
        return '<div class="ua-sum-row"><span class="ua-pri ' + pri(e) + '">' + PRI[pri(e)] + '</span><code>' + esc(e.code) + '</code><span>' + esc((e.meaning || e.category).split(' — ')[0]) + '</span></div>';
      }).join('') + '</div>' : '';
      $('uaResults').innerHTML = sum + readCodes.map(function (e) {
        var x = byCode[e.code];
        return '<div class="ua-res"><div class="ua-code">' + esc(e.code) + '</div><div style="min-width:0;"><b>' + esc(e.category) + ' ' + esc(e.err) + '</b>' + (e.frequent ? ' <span class="ua-help">· happens often</span>' : '') +
          '<div class="ua-desc">' + esc(e.meaning || 'Not in the known list yet.') + '</div><div class="ua-help">Happened ' + esc(e.when) + '.</div>' +
          (x ? '<div class="ua-sec">In our database</div><a class="ua-link" href="' + esc(x.url) + '"><i class="fas fa-screwdriver-wrench"></i> ' + esc(x.title || x.code) + '</a>' +
               (x.fixes || []).map(function (f) { return '<div class="ua-desc">• ' + esc(f.title) + '</div>'; }).join('') +
               (x.guides || []).map(function (g) { return '<a class="ua-link" href="' + esc(g.url) + '"><i class="fas fa-book"></i> ' + esc(g.title) + '</a>'; }).join('') : '') +
          '<div class="ua-foot">Meaning from <a href="https://www.psdevwiki.com/ps3/Syscon_Error_Codes" target="_blank" rel="noopener">psdevwiki</a></div></div></div>';
      }).join('');
    }
    $('uaClear').addEventListener('click', function () {
      if (!port || !confirm('Clear the error log on this PS3? Read and save the codes first — they can\'t be got back afterwards.')) return;
      setBusy(true);
      command('clearerrlog', 1500).then(function (r) { setBusy(false); status(r.code === 0 || /OK/i.test(r.raw) ? '<i class="fas fa-circle-check"></i> Error log cleared. Try switching the console on, then read the log again.' : 'The clear command didn\'t answer as expected — see the Syscon pane.', r.code === 0 ? 'ok' : 'warn'); });
    });
    $('uaSendForm').addEventListener('submit', function (e) { e.preventDefault(); if (!port) return; var v = $('uaCmd').value.trim(); if (!v) return; $('uaCmd').value = ''; command(v, 1200); });
    wireSave('uart-ps3', function () {
      var sel = $('uaBoard'), name = sel.value ? sel.options[sel.selectedIndex].text : 'PS3';
      return {
        deviceName: $('uaDev').value || name, boardId: +sel.value || null, serial: $('uaSerial').value,
        summary: (readCodes.length ? readCodes.map(function (e) { return e.code + ' ' + (e.meaning || e.category).split(' — ')[0]; }).join(' · ') : 'Error log empty').slice(0, 300),
        data: JSON.stringify({ syscon: type(), codes: readCodes, raw: rawAll.slice(-20000), at: new Date().toISOString() }), notes: $('uaNotes').value
      };
    });
    setBusy(false);
  })();

  if (CFG.mode === 'x360') (function () {
    var port = null, events = [], cur = null, T = (window.CsCodes && window.CsCodes.x360) || {};
    var x3bar = resultsBar(function () {
      if (!events.length) return '';
      var l = events[events.length - 1].info;
      return reportHead('Xbox 360 POST codes') + 'Latest: 0x' + l.code + ' ' + l.name + (l.stage ? ' (' + l.stage + ')' : '') + '\n' + (HINTS[l.code] ? HINTS[l.code] + '\n' : '') +
        '\nStep by step (oldest first):\n' + events.slice(-120).map(function (e) { return e.at.toLocaleTimeString() + '  0x' + e.info.code + '  ' + e.info.name + (e.info.stage ? '  ' + e.info.stage : ''); }).join('\n') + '\n';
    }, 'x360-post');
    var HINTS = {
      '2E': 'Stuck at HWINIT usually means the memory or GPU isn\'t starting — typical of "red ring" hardware faults (GPU/RAM solder joints or the chips themselves).',
      'A9': 'HWINIT failed — memory or GPU initialisation; check the GPU and RAM areas.',
      'AF': 'The console found an unsupported amount of RAM — a RAM chip or its solder joints.',
      '79': 'Reached LOAD_XAM: the hardware started and the dashboard is loading — the fault is probably software, the hard drive or the video output.',
      '72': 'Stopped at the boot animation — often a video, hard drive or software problem rather than a dead board.'
    };
    function hex(v) { return ('0' + v.toString(16).toUpperCase()).slice(-2); }
    function rev(v) { var r = 0; for (var i = 0; i < 8; i++) { r = (r << 1) | (v & 1); v >>= 1; } return r; }
    function info(v) { var k = hex(v), t = T[k]; return { code: k, name: t ? t[0] : 'Not in the list', stage: t ? t[1] : '', panic: /PANIC/i.test(t ? t[0] : '') || v >= 0x81 && v <= 0x98 || v === 0xFF }; }
    function parseLine(l) {
      var m;
      l = l.replace(/\x1b\[[0-9;]*m/g, '').trim();
      if ((m = l.match(/^[01]{8}$/))) return parseInt(l, 2);
      if ((m = l.match(/^POST\s*:?\s*(?:0x)?([0-9A-F]{1,2})\b/i))) return parseInt(m[1], 16);
      if ((m = l.match(/^(?:0x)?([0-9A-F]{2})$/i))) return parseInt(m[1], 16);
      return null;
    }
    function onLine(l) {
      var v = parseLine(l);
      if (v == null) { logLine(l); return; }
      if ($('uaInvert').checked) v ^= 0xFF;
      if ($('uaReverse').checked) v = rev(v);
      if (cur && cur.v === v) { cur.count++; return; }
      cur = { v: v, count: 1, at: new Date(), info: info(v) };
      events.push(cur); if (events.length > 2000) events.shift();
      logLine('POST 0x' + hex(v) + '  ' + cur.info.name, cur.info.panic ? 'hit' : 'ok');
      render();
    }
    var rt = null;
    function render() { clearTimeout(rt); rt = setTimeout(function () {
      if (!cur) return;
      var i = cur.info;
      $('uaNowBox').className = 'ua-now big' + (i.panic ? ' err' : '');
      $('uaNowBox').innerHTML = '<span class="ua-help">Latest code</span><b>0x' + esc(i.code) + '</b><small>' + esc(i.name) + (i.stage ? ' · ' + esc(i.stage) : '') + '</small>';
      var hint = HINTS[i.code] || (i.panic ? 'A panic: the console stopped at this point of start-up.' : '');
      $('uaHint').innerHTML = hint ? '<i class="fas fa-lightbulb"></i> ' + esc(hint) : '<span class="ua-help">When the console stops changing, the last code shows where it stopped.</span>';
      $('uaTimeline').innerHTML = events.slice(-80).reverse().map(function (e) {
        return '<div class="ua-tl' + (e.info.panic ? ' err' : '') + '"><span class="ua-help">' + e.at.toLocaleTimeString() + '</span> <code>0x' + esc(e.info.code) + '</code> ' + esc(e.info.name) + ' <span class="ua-help">' + esc(e.info.stage) + '</span></div>';
      }).join('');
      $('uaSaveBox').hidden = false; x3bar.show(true);
    }, 100); }
    $('uaConnect').addEventListener('click', function () {
      if (port) { port.close().then(function () { port = null; status('Disconnected.'); $('uaConnect').innerHTML = '<i class="fas fa-plug"></i> Connect'; }); return; }
      var baud = +$('uaBaud').value;
      port = new Port(); port.onLine = onLine;
      port.onRaw = watchLink(10, 'Connected, but nothing has come from the reader yet. Switch the console on. Using our Pico script? It must be saved on the Pico as <b>main.py</b>. POSTduino? Choose 1,000,000 baud.');
      port.onError = function (e) { status('The reader stopped answering: ' + esc(e.message || e), 'bad'); };
      port.connect(baud).then(function () {
        status('<i class="fas fa-link"></i> Connected at ' + baud + ' baud. Switch the console on — codes appear as it starts.', 'ok');
        $('uaConnect').innerHTML = '<i class="fas fa-plug-circle-xmark"></i> Disconnect'; foldWiring();
      }).catch(function (e) { port = null; if (e && e.name !== 'NotFoundError') status('Couldn\'t open the reader: ' + esc(e.message || e), 'bad'); });
    });
    $('uaReset').addEventListener('click', function () { events = []; cur = null; x3bar.show(false); $('uaLog').innerHTML = ''; $('uaTimeline').innerHTML = ''; $('uaNowBox').innerHTML = '<span class="ua-help">Latest code</span><b>—</b>'; $('uaHint').innerHTML = ''; });
    wireSave('uart-x360', function () {
      if (!events.length) return null;
      var sel = $('uaBoard'), last = events[events.length - 1].info;
      return {
        deviceName: $('uaDev').value || (sel.value ? sel.options[sel.selectedIndex].text : 'Xbox 360'), boardId: +sel.value || null, serial: $('uaSerial').value,
        summary: ('Stopped at 0x' + last.code + ' ' + last.name + ' (' + events.length + ' codes)').slice(0, 300),
        data: JSON.stringify({ events: events.slice(-1000).map(function (e) { return { at: e.at.toISOString(), code: '0x' + e.info.code, name: e.info.name, stage: e.info.stage }; }) }),
        notes: $('uaNotes').value
      };
    });
  })();
})();
