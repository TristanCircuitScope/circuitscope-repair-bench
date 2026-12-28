(function () {
  'use strict';
  var body = document.body;
  if (!body || !body.classList.contains('cs-toolapp')) return;
  var key = body.getAttribute('data-tool') || 'tool', embed = body.classList.contains('cs-embed');
  var STORE = 'cs-guide', SEEN = 'cs-guide-seen';
  function prefs() { try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { return {}; } }
  function setPref(on) { try { var p = prefs(); if (on) p[key] = 1; else delete p[key]; localStorage.setItem(STORE, JSON.stringify(p)); localStorage.setItem(SEEN, '1'); } catch (e) { } }

  function build() {
    var main = document.querySelector('main.app-main'); if (!main) return;
    var pc = main.querySelector('.page-container'); if (!pc) return;
    var hdr = pc.querySelector('.page-header-row'), back = pc.querySelector('.tool-back');
    var title = hdr ? hdr.querySelector('.page-title') : pc.querySelector('.page-title');
    if (!title) return;
    var bar = document.createElement('div'); bar.className = 'cs-ta-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Tool');

    if (back) {
      var crumb = document.createElement('nav'); crumb.className = 'cs-ta-crumb'; crumb.setAttribute('aria-label', 'Back');
      Array.prototype.forEach.call(back.querySelectorAll('a'), function (a, i) {
        if (i) { var s = document.createElement('span'); s.className = 'sep'; s.textContent = '·'; crumb.appendChild(s); }
        crumb.appendChild(a);
      });
      bar.appendChild(crumb); back.remove();
    }
    var sub = hdr ? hdr.querySelector('.page-subtitle') : null;
    bar.appendChild(title);
    var tools = document.createElement('div'); tools.className = 'cs-ta-tools';
    if (hdr) Array.prototype.forEach.call(hdr.children, function (c) {
      if (c.contains(title) || (sub && c.contains(sub))) { Array.prototype.forEach.call(c.querySelectorAll('.btn, a.btn, button'), function (b) { if (!sub || !sub.contains(b)) tools.appendChild(b); }); return; }
      tools.appendChild(c);
    });
    bar.appendChild(tools);

    var guide = document.getElementById('csGuide');
    var hasHelp = !!document.querySelector('[data-guide], [data-guide-panel]');
    if (guide || hasHelp || sub) {
      if (!guide) { guide = document.createElement('section'); guide.id = 'csGuide'; guide.className = 'cs-ta-guide'; guide.innerHTML = '<div class="cs-ta-guide-h"><i class="fas fa-route"></i> How to use it <button type="button" data-ta="guide-x">Hide the guide</button></div>'; }
      guide.hidden = false;
      if (sub && !guide.querySelector('.cs-ta-intro')) { var intro = document.createElement('p'); intro.className = 'cs-ta-intro'; intro.innerHTML = sub.innerHTML; guide.querySelector('.cs-ta-guide-h').insertAdjacentElement('afterend', intro); }
      var gb = btn('guide', 'fa-circle-question', 'Guide', '?', 'Show or hide the step-by-step guide and help notes (?)');
      tools.appendChild(gb);
    }
    if (!embed) tools.appendChild(btn('focus', 'fa-expand', 'Focus', null, 'Just the tool — hide the site around it (Esc to leave)'));
    if (hdr) hdr.replaceWith(bar); else pc.insertBefore(bar, pc.firstChild);
    if (guide) bar.insertAdjacentElement('afterend', guide);
    if (guide) Array.prototype.forEach.call(document.querySelectorAll('[data-guide-panel]'), function (el) { el.classList.add('cs-ta-extra'); guide.appendChild(el); });

    if (prefs()[key]) setGuide(true, true);
    var seen = false; try { seen = !!localStorage.getItem(SEEN); } catch (e) { }
    if (!seen && gb && !embed) {
      var h = document.createElement('span'); h.className = 'cs-ta-hint'; h.textContent = 'New here? The guide shows you how, step by step';
      gb.appendChild(h); setTimeout(function () { h.remove(); }, 7000);
      try { localStorage.setItem(SEEN, '1'); } catch (e) { }
    }

    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ta]'); if (!b) return;
      if (b.getAttribute('data-ta') === 'guide') setGuide(!body.classList.contains('cs-guide-on'));
      else if (b.getAttribute('data-ta') === 'focus') setFocus(!body.classList.contains('cs-ta-focus'));
    });
    if (guide) guide.addEventListener('click', function (e) { if (e.target.closest('[data-ta="guide-x"]')) setGuide(false); });
    document.addEventListener('keydown', function (e) {
      if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key === '?' && guide) { e.preventDefault(); setGuide(!body.classList.contains('cs-guide-on')); }
      else if (e.key === 'Escape' && body.classList.contains('cs-ta-focus')) setFocus(false);
    });
    status();
  }
  function btn(what, icon, label, kbd, title) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'cs-ta-btn'; b.setAttribute('data-ta', what); b.title = title;
    b.setAttribute('aria-pressed', 'false');
    b.innerHTML = '<i class="fas ' + icon + '"></i><span class="lbl">' + label + '</span>' + (kbd ? '<kbd>' + kbd + '</kbd>' : '');
    return b;
  }
  function setGuide(on, quiet) {
    body.classList.toggle('cs-guide-on', on);
    var b = document.querySelector('[data-ta="guide"]'); if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); var hh = b.querySelector('.cs-ta-hint'); if (hh) hh.remove(); }
    if (!quiet) { setPref(on); if (on) { var g = document.getElementById('csGuide'); if (g && g.getBoundingClientRect().top < 0) g.scrollIntoView({ block: 'start', behavior: 'smooth' }); } }
    window.dispatchEvent(new Event('resize'));
  }
  function setFocus(on) {
    body.classList.toggle('cs-ta-focus', on);
    var b = document.querySelector('[data-ta="focus"]');
    if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.querySelector('i').className = 'fas ' + (on ? 'fa-compress' : 'fa-expand'); b.querySelector('.lbl').textContent = on ? 'Exit focus' : 'Focus'; }
    window.dispatchEvent(new Event('resize'));
  }
  function status() {
    var msg = document.querySelector('[data-app-status]'); if (!msg || embed) return;
    var dot = document.querySelector('[data-app-dot]'), name = (document.querySelector('.cs-ta-bar .page-title') || {}).textContent || '';
    var sb = document.createElement('div'); sb.className = 'cs-ta-status'; sb.setAttribute('aria-hidden', 'true');
    sb.innerHTML = '<span><span class="dot"></span><b></b></span><span class="msg"></span><span><kbd>?</kbd> guide</span><span><kbd>Esc</kbd> leave focus</span>';
    sb.querySelector('b').textContent = name.trim();
    document.body.appendChild(sb); body.classList.add('cs-ta-has-status');
    function sync() {
      var t = (msg.textContent || '').trim(); sb.querySelector('.msg').textContent = t || 'Not connected';
      var on = dot ? (dot.classList.contains('on') || /\bon\b/.test(dot.className) || (dot.textContent || '').trim() === 'on') : !!t;
      sb.querySelector('.dot').classList.toggle('on', on);
    }
    sync();
    if (window.MutationObserver) { var mo = new MutationObserver(sync); mo.observe(msg, { childList: true, subtree: true, characterData: true }); if (dot) mo.observe(dot, { attributes: true, childList: true, characterData: true, subtree: true }); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
