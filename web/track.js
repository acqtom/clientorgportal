// Counts a funnel for the paidcoaching.com portal: page views, form starts, each question answered and submits.
// No names, emails, phone numbers or answers are sent: only which question was answered.
(function () {
  var me = document.currentScript; if (!me || window.paidcoaching) return;
  var site = me.getAttribute('data-site'), api = new URL('/api/collect', me.src).href, day = new Date().toISOString().slice(0, 10), order = {};
  function send(e, x) {
    var body = JSON.stringify(Object.assign({ site: site, e: e }, x || {}));
    try { if (navigator.sendBeacon && navigator.sendBeacon(api, new Blob([body], { type: 'text/plain' }))) return; } catch (_) {}
    try { fetch(api, { method: 'POST', body: body, keepalive: true, mode: 'no-cors', headers: { 'Content-Type': 'text/plain' } }).catch(function () {}); } catch (_) {}
  }
  // Each visitor counts once a day for each thing, however often they reload.
  function once(k) { try { var key = 'pc:' + site + ':' + day + ':' + k; if (localStorage.getItem(key)) return false; localStorage.setItem(key, '1'); } catch (_) {} return true; }
  function step(name, n) {
    name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60); if (!name) return;
    if (!n) { if (!order[name]) order[name] = Object.keys(order).length + 1; n = order[name]; }
    if (once('step:' + name)) send('step', { step: name, n: n });
  }
  window.paidcoaching = { track: function (e, x) { x = x || {}; if (e === 'step') return step(x.step, x.n); if ((e === 'view' || e === 'start' || e === 'submit') && once(e)) send(e); } };
  if (me.getAttribute('data-view') !== 'off' && once('view')) send('view');
  function nameOf(el) {
    var q = el.closest('[data-question]'); if (q) return q.getAttribute('data-question');
    if (el.labels && el.labels[0]) return el.labels[0].textContent;
    return el.getAttribute('aria-label') || el.name || el.placeholder || '';
  }
  var auto = me.getAttribute('data-auto') !== 'off';
  document.addEventListener('focusin', function (ev) { if (auto && ev.target.closest && ev.target.closest('form') && once('start')) send('start'); }, true);
  document.addEventListener('change', function (ev) {
    var el = ev.target, form = auto && el.closest && el.closest('form'); if (!form) return;
    var names = [];
    Array.prototype.forEach.call(form.elements, function (x) { if (/^(hidden|submit|button|reset)$/.test(x.type) || x.tagName === 'FIELDSET') return; var n = nameOf(x); if (n && names.indexOf(n) < 0) names.push(n); });
    var name = nameOf(el); step(name, names.indexOf(name) + 1 || undefined);
  }, true);
  document.addEventListener('submit', function () { if (auto && once('submit')) send('submit'); }, true);
})();
