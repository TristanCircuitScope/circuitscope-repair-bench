(function () {
  'use strict';
  var embed = /[?&]embed=1\b/.test(location.search);
  var KEY = 'cs-active-job';
  function hostWin() {
    try { if (window.parent && window.parent !== window && window.parent.csRepairHost) return window.parent; } catch (e) { }
    try { if (window.opener && window.opener.csRepairHost) return window.opener; } catch (e) { }
    return null;
  }
  function job() {
    var h = hostWin();
    if (h) { try { var n = h.csRepairHost.info(); if (n) return { name: n.name, via: 'host', host: h }; } catch (e) { } return null; }
    if (!document.body.classList.contains('cs-authed')) return null;
    try {
      var j = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (j && j.id && Date.now() - (j.at || 0) < 12 * 3600 * 1000) return { name: j.name || 'Repair', id: j.id, board: j.board, via: 'server' };
    } catch (e) { }
    return null;
  }
  function token() { return (document.querySelector('meta[name="csrf-token"]') || {}).content || (document.querySelector('input[name="__RequestVerificationToken"]') || {}).value || ''; }
  function add(entry) {
    var j = job(); if (!j) return Promise.reject(new Error('No repair is open.'));
    entry = Object.assign({ id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), t: new Date().toISOString(), url: location.pathname + location.search.replace(/([?&])embed=1&?/, '$1').replace(/[?&]$/, '') }, entry || {});
    if (j.via === 'host') { try { return Promise.resolve(j.host.csRepairHost.add(entry)).then(function () { done(j, entry); return entry; }); } catch (e) { return Promise.reject(e); } }
    return fetch('/tools/log/' + j.id + '/attach', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'RequestVerificationToken': token() }, body: JSON.stringify(entry) })
      .then(function (r) { return r.json(); }).then(function (d) {
        if (!d.ok) { if (d.gone) { try { localStorage.removeItem(KEY); } catch (e) { } bar(); } throw new Error(d.error || 'Couldn’t add it.'); }
        try { var bc = new BroadcastChannel('cs-repair'); bc.postMessage({ type: 'attached', job: j.id, entry: d.entry }); bc.close(); } catch (e) { }
        done(j, d.entry); return d.entry;
      });
  }
  function done(j, entry) {
    if (window.CsOverlay) window.CsOverlay.push('repair', { job: j.name, tool: entry.tool || '', title: entry.title || '', summary: entry.summary || '' });
    if (j.via !== 'host') toast('Added to “' + j.name + '”: ' + (entry.title || 'result')); }
  function toast(t) { if (window.csToast) window.csToast(t); else { var m = document.getElementById('csRepairMsg'); if (m) { m.textContent = t; setTimeout(function () { m.textContent = ''; }, 3500); } } }
  function upload(blob, name) {
    var fd = new FormData(); fd.append('file', blob, name || 'snapshot.png'); fd.append('source', 'Board');
    return fetch('/media/upload', { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'RequestVerificationToken': token() } })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.url) throw new Error(j.error || 'The picture couldn’t be uploaded.'); return j.url; }); });
  }
  var buttons = [];
  function button(el, getEntry, label) {
    if (!el) return null;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-sm btn-outline-primary cs-repair-btn';
    b.innerHTML = '<i class="fas fa-screwdriver-wrench"></i> ' + (label || 'Add to repair');
    b.addEventListener('click', function () {
      var e; try { e = getEntry(); } catch (x) { e = null; }
      if (!e) return;
      b.disabled = true;
      Promise.resolve(e).then(add).then(function () { b.innerHTML = '<i class="fas fa-check"></i> Added'; setTimeout(function () { b.disabled = false; b.innerHTML = '<i class="fas fa-screwdriver-wrench"></i> ' + (label || 'Add to repair'); }, 2500); })
        .catch(function (x) { b.disabled = false; alert(x.message); });
    });
    b.classList.add('cs-add'); el.appendChild(b); buttons.push(b); b.hidden = !job();
    return b;
  }

  function bar() {
    var j = job(), el = document.getElementById('csRepairBar');
    buttons.forEach(function (b) { b.hidden = !j; });
    if (!j) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'csRepairBar'; el.className = 'cs-repair-bar';
      el.innerHTML = '<i class="fas fa-screwdriver-wrench"></i> <span>Adding to <b></b></span> <button type="button" class="btn btn-sm btn-secondary" data-r="note"><i class="fas fa-note-sticky"></i> Note</button>' +
                     '<button type="button" class="btn btn-sm btn-link" data-r="stop" title="Stop adding to this repair">×</button><span id="csRepairMsg" class="cs-repair-msg" aria-live="polite"></span>';
      el.addEventListener('click', function (e) {
        var b = e.target.closest('[data-r]'); if (!b) return;
        if (b.getAttribute('data-r') === 'note') {
          var t = prompt('A note for this repair (e.g. what you saw, what you changed):'); if (!t || !t.trim()) return;
          add({ tool: 'note', title: 'Note', summary: t.trim().slice(0, 2000) }).catch(function (x) { alert(x.message); });
        } else {
          if (job() && job().via === 'server') { try { localStorage.removeItem(KEY); } catch (x) { } }
          el.remove(); buttons.forEach(function (b2) { b2.hidden = true; });
        }
      });
      document.body.appendChild(el);
    }
    el.querySelector('b').textContent = j.name;
  }
  window.addEventListener('storage', function (e) { if (e.key === KEY) bar(); });

  if (embed) {
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href]'); if (!a || a.target === '_blank' || e.defaultPrevented) return;
      var u; try { u = new URL(a.getAttribute('href'), location.href); } catch (x) { return; }
      if (u.origin !== location.origin) { a.target = '_blank'; a.rel = 'noopener'; return; }
      if (/^\/tools\//.test(u.pathname) && !/^\/tools\/(log|boardview)/.test(u.pathname)) { if (!u.searchParams.has('embed')) { u.searchParams.set('embed', '1'); a.href = u.pathname + u.search + u.hash; } }
      else if (!u.hash || u.pathname !== location.pathname) { a.target = '_blank'; }
    }, true);
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin || !e.data || e.data.type !== 'cs-repair-part') return;
    window.dispatchEvent(new CustomEvent('csrepair:part', { detail: e.data.part }));
  });

  window.csRepair = { active: function () { var j = job(); return j ? { name: j.name, via: j.via, board: j.board } : null; }, add: add, upload: upload, button: button, embed: embed };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bar); else bar();
})();
