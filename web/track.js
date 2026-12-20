// Counts a funnel for the paidcoaching.com portal: page views, form starts, each question answered and submits.
// Nothing anyone types is sent: no names, emails, phone numbers or written answers. Only which question was reached and, on submit, the options picked (like an income range).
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
  // A form's own code can pass what was picked: paidcoaching.track('submit', { answers: { 'Monthly income': '$5k-$10k' } }).
  function pairs(o) { var out = []; for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) out.push([k, o[k]]); return out; }
  window.paidcoaching = { track: function (e, x) { x = x || {}; if (e === 'step') return step(x.step, x.n); if ((e === 'view' || e === 'start' || e === 'submit') && once(e)) send(e, e === 'submit' && x.answers ? { a: pairs(x.answers) } : null); } };
  if (me.getAttribute('data-view') !== 'off' && once('view')) send('view');
  function nameOf(el) {
    var q = el.closest('[data-question]'); if (q) return q.getAttribute('data-question');
    if (/^(radio|checkbox)$/.test(el.type)) { var set = el.closest('fieldset'), legend = set && set.querySelector('legend'); if (legend) return legend.textContent; if (el.name && document.querySelectorAll('input[name="' + el.name.replace(/"/g, '') + '"]').length > 1) return el.name; } // the question, not the option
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
  // Options picked: radio buttons, tick boxes and drop-downs. Never boxes people type in.
  function picked(form) {
    var got = {}, order = [];
    Array.prototype.forEach.call(form.elements, function (x) {
      var v = x.tagName === 'SELECT' ? (x.multiple ? Array.prototype.filter.call(x.options, function (o) { return o.selected && o.value; }).map(function (o) { return o.text; }) : x.value && x.options[x.selectedIndex] ? [x.options[x.selectedIndex].text] : []) : /^(radio|checkbox)$/.test(x.type) && x.checked ? [x.labels && x.labels[0] ? x.labels[0].textContent : x.value] : null;
      if (!v || !v.length) return; var n = String(nameOf(x)).replace(/\s+/g, ' ').trim().slice(0, 80); if (!n) return;
      if (!got[n]) { got[n] = []; order.push(n); } v.forEach(function (y) { y = String(y).replace(/\s+/g, ' ').trim().slice(0, 80); if (y) got[n].push(y); });
    });
    return order.slice(0, 30).map(function (n) { return [n, got[n]]; });
  }
  document.addEventListener('submit', function (ev) { if (auto && once('submit')) send('submit', me.getAttribute('data-answers') === 'off' ? null : { a: picked(ev.target) }); }, true);
})();
