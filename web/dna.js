// Lead DNA: who the marketing brings in. Form answers on one side, what Claude heard on sales calls on the other, and Claude's read of both on top.
(function () {
  const A = window.App, C = window.Calc;
  const { esc, num, today, day, db, api, callsFor, render, clientPages, ACT } = A;
  const { page, box } = window.Client;
  const RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days']], TOOK = (c) => c.outcome && !['No-Show', 'Cancelled', 'Rescheduled'].includes(c.outcome);
  let days = 30, reading = false;
  const owner = () => !document.body.classList.contains('member'), claude = () => !owner() || A.links().some((l) => l.service === 'claude' && l.ready); // members aren't told about Claude's key
  const forms = { key: '', at: 0, data: null, error: '' }; // the form answers come from the server, not from the synced data
  async function load(o) {
    const key = `${o.id}|${days}`; if (forms.loading === key) return;
    forms.loading = key;
    try { forms.data = await api('dna', { offer: o.id, days }); forms.error = ''; } catch (e) { forms.data = null; forms.error = e.message; }
    Object.assign(forms, { key, at: Date.now(), loading: '' }); render();
  }

  const share = (n, of) => (of ? Math.round((n / of) * 100) : 0);
  const bar = (label, pc, right = `${pc}%`) => `<div class="dbar"><div class="dlabel"><span>${esc(label)}</span><b class="num">${right}</b></div><div class="dtrack"><i style="width:${Math.max(2, Math.min(100, pc))}%"></i></div></div>`;
  const ago = (t) => { const m = Math.round((Date.now() - t) / 6e4); return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 120 ? 'an hour ago' : m < 1440 ? `${Math.round(m / 60)} hours ago` : day(new Date(t).toISOString().slice(0, 10)); };
  const fit = (n) => `<span class="fit ${n >= 7 ? 'good' : n >= 5 ? 'mid' : 'low'}">${n}/10</span>`;

  // ---------- Claude's read of both ----------
  function summary(o) {
    const d = db.settings[o.id]?.dna, on = claude();
    const button = owner() && on ? `<button class="pill line" data-act="dnaread" data-offer="${o.id}" ${reading ? 'disabled' : ''}>${reading ? 'Reading…' : 'Read again'}</button>` : '';
    if (!d) return box('The average lead', 'Claude’s read of the forms and calls', `<p class="mute">${on ? 'Nothing read yet. It reads once a day by itself, as soon as there are form answers or sales calls to read.' : 'Connect Claude on the Integrations page. It reads the form answers and sales calls and writes this up.'}</p>`, button);
    const list = (title, items, none) => `<div><h4>${title}</h4>${items.length ? items.map((x) => bar(x.theme, x.share)).join('') : `<p class="mute">${none}</p>`}</div>`;
    const line = (label, text) => (text ? `<div class="dline"><b>${label}</b><p>${esc(text)}</p></div>` : '');
    return box('The average lead', `Claude’s read of ${num(d.forms)} form ${d.forms === 1 ? 'answer' : 'answers'} and ${num(d.calls)} sales ${d.calls === 1 ? 'call' : 'calls'} from the last ${d.days} days · ${ago(d.at)}`,
      `<p class="dhead">${esc(d.average)}</p>
      <div class="three dthemes">${list('Problems', d.problems, 'Not enough to tell yet.')}${list('What they want', d.desires, 'Not enough to tell yet.')}${list('Objections on calls', d.objections, d.calls ? 'None heard.' : 'No calls read yet.')}</div>
      ${line('Lead quality', d.quality)}${line('Form vs calls', d.gap)}${line('What to change', d.fix)}`, button);
  }

  // ---------- form answers ----------
  function formBox(o) {
    if (forms.key !== `${o.id}|${days}` || Date.now() - forms.at > 12e4) { load(o); if (forms.key !== `${o.id}|${days}`) return box('Form answers', 'What people picked and wrote', '<p class="mute">Loading…</p>'); }
    if (forms.error) return box('Form answers', 'What people picked and wrote', `<p class="mute">${esc(forms.error)}</p>`);
    const f = forms.data, sub = `${num(f.responses)} ${f.responses === 1 ? 'application' : 'applications'} in the last ${days} days`;
    if (!f.responses) return box('Form answers', sub, '<p class="mute">No answers yet. They come from Typeform, and from a custom form’s picked options, from when it was connected. Names, emails and phone numbers are never kept.</p>');
    return box('Form answers', sub, f.questions.map((q) => `<div class="dq"><h4>${esc(q.q)}<span class="mute num">${num(q.n)}</span></h4>${
      q.kind === 'number' ? `<p class="dbig num">${q.avg == null ? '—' : num(q.avg, 1)}<span class="mute"> average</span></p>`
      : q.kind === 'text' ? q.texts.map((t) => `<blockquote>${esc(t)}</blockquote>`).join('') || '<p class="mute">No written answers.</p>'
      : q.top.map(([l, n]) => bar(l, share(n, q.n), `${share(n, q.n)}%`)).join('')}</div>`).join(''));
  }

  // ---------- sales calls ----------
  function callBox(o) {
    const from = C.addDays(today(), 1 - days), read = callsFor(o.id).filter((c) => c.lead && c.date >= from && c.date <= today()).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    const sub = `${num(read.length)} ${read.length === 1 ? 'call' : 'calls'} read by Claude in the last ${days} days`;
    if (!read.length) return box('Sales calls', sub, `<p class="mute">${claude() ? 'No calls read yet. Each Fathom recording of a sales call is read once Fathom has it, and the last 4 weeks are read again for this.' : 'Connect Fathom and Claude on the Integrations page. Claude listens to each sales call and notes who the prospect is.'}</p>`);
    const scored = read.filter((c) => c.lead.score), avg = scored.length ? scored.reduce((n, c) => n + c.lead.score, 0) / scored.length : null;
    const closeRate = (list) => { const live = list.filter(TOOK); return live.length ? `${share(live.filter((c) => c.outcome === 'Closed').length, live.length)}%` : '—'; };
    const good = scored.filter((c) => c.lead.score >= 7), rest = scored.filter((c) => c.lead.score < 7);
    const top = (k) => { const m = new Map(); for (const c of read) for (const x of c.lead[k]) { const w = x.toLowerCase(); m.set(w, [x, (m.get(w)?.[1] || 0) + 1]); } return [...m.values()].sort((a, b) => b[1] - a[1]).slice(0, 5); };
    const repeat = (k, title) => { const t = top(k).filter(([, n]) => n > 1); return t.length ? `<div class="dq"><h4>${title}</h4>${t.map(([l, n]) => bar(l, share(n, read.length), `${n} calls`)).join('')}</div>` : ''; };
    return box('Sales calls', sub, `<div class="dstats"><div><span>Average fit</span><b class="num">${avg == null ? '—' : num(avg, 1) + '/10'}</b></div><div><span>Good fit (7+)</span><b class="num">${scored.length ? share(good.length, scored.length) + '%' : '—'}</b></div><div><span>Close rate, 7+</span><b class="num">${closeRate(good)}</b></div><div><span>Close rate, under 7</span><b class="num">${closeRate(rest)}</b></div></div>
      ${repeat('problems', 'Problems heard more than once')}${repeat('objections', 'Objections heard more than once')}
      <h4 class="gapt">Call by call</h4>${read.slice(0, 15).map((c) => `<div class="dcall"><div class="row"><b>${esc(c.prospect)}</b><span class="mute">${day(c.date)} · ${esc(c.outcome || 'Not logged')}</span>${c.lead.score ? fit(c.lead.score) : ''}</div>${c.lead.who ? `<p>${esc(c.lead.who)}</p>` : ''}${[...c.lead.problems.map((x) => ['Problem', x]), ...c.lead.desires.map((x) => ['Wants', x]), ...c.lead.objections.map((x) => ['Objection', x])].map(([k, x]) => `<span class="tag ${k.toLowerCase()}">${esc(x)}</span>`).join('')}</div>`).join('')}${read.length > 15 ? `<p class="mute gapt">And ${read.length - 15} more.</p>` : ''}`);
  }

  clientPages.dna = (o) => {
    page(`<div class="row head bar"><div class="named"><h1 class="title">Lead DNA</h1><span class="mute">Who our marketing is bringing in</span></div><div class="seg">${RANGES.map(([n, l]) => `<button data-act="dnadays" data-k="${n}" aria-pressed="${n === days}">${l}</button>`).join('')}</div></div>
      ${summary(o)}<div class="halves gapt">${formBox(o)}${callBox(o)}</div>`);
  };
  ACT.dnadays = (d) => { days = +d.k; render(); };
  ACT.dnaread = async (d) => {
    reading = true; render();
    try { await api('dnaread', { offer: d.offer }); await A.sync(true); } catch (e) { alert(e.message); } finally { reading = false; render(); }
  };
})();
