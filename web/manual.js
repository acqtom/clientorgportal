// Manual handoff, from Today: pick a booked prospect, fill the form (or drop the call in and Claude fills it), and it posts
// to the same handoff channel as the automatic ones, ticking the call's boxes on Today.
(function () {
  const A = window.App, C = window.Calc;
  const { $, $$, esc, today, day, icon, db, callsFor, options, openDialog, ACT } = A;
  const { cfg, names, clientOf, clock, byTime, saveCall } = window.Client;
  const PRECALL = ['Assets watched', 'Booking confirmed', 'Prospect hyped'], AHEAD = 2; // days: calls are booked up to 48 hours out
  const AUDIO = /\.(mp3|m4a|wav|aac|ogg|webm|mp4)$/i;
  let picked = null, offer = null;

  const dayLabel = (d) => { const t = today(), word = d === t ? 'Today' : d === C.addDays(t, 1) ? 'Tomorrow' : day(d, { weekday: 'long' }); return `${word} · ${day(d, { weekday: 'short', month: 'short', day: 'numeric' })}`; };
  const yn = (name, on, help = '') => `<div class="mh-yn"><span>${esc(help)}</span><div class="seg" data-name="${name}"><button type="button" data-act="mhyn" data-v="1" aria-pressed="${!!on}">Yes</button><button type="button" data-act="mhyn" data-v="0" aria-pressed="${!on}">No</button></div><input type="hidden" name="${name}" value="${on ? 1 : 0}"></div>`;
  const daily = (o) => cfg(o.id).steps.filter(([w, , when]) => w === 'setter' && /on the call/i.test(when || ''));

  ACT.manualhand = (d) => {
    const o = clientOf(d.offer), t = today(); offer = o; picked = null;
    const list = callsFor(o.id).filter((c) => !c.outcome && c.date >= t && c.date <= C.addDays(t, AHEAD)).sort(byTime), days = [...new Set(list.map((c) => c.date))];
    const crm = A.links().some((l) => l.offer === o.id && ['ghl', 'close'].includes(l.service)), q = cfg(o.id).questions;
    const row = (c) => `<button type="button" class="mh-row" data-act="mhpick" data-id="${esc(c.id)}" data-find="${esc([c.prospect, c.email, c.phone].join(' ').toLowerCase())}"><span class="num">${c.time ? clock(c.time) : '—'}</span><span><b>${esc(c.prospect || 'No name')}</b><small>${esc(c.email || c.phone || '')}</small></span>${c.handoff?.sent ? `<span class="mh-done">${icon('check')}Handed off</span>` : ''}</button>`;
    const field = (label, hint, input) => `<label class="wide">${label}${hint ? ` <span class="mute">${hint}</span>` : ''}${input}</label>`;
    const ask = (x, i) => field(esc(x), '', `<textarea name="q${i}" rows="2"></textarea>`);
    const notes = q.map((x, i) => [x, i]).filter(([x]) => /note|else|anything/i.test(x)), main = q.map((x, i) => [x, i]).filter(([x]) => !/note|else|anything/i.test(x)), flag = main.findIndex(([x]) => /red flag|objection|concern/i.test(x));
    const scores = `<label>Money read /10 <span class="mute">score + price to pitch</span><input name="money" placeholder="8/10 — pitch pay in full"></label><label>Heat score /10 <span class="mute">how ready</span><input name="heat" inputmode="numeric" placeholder="0–10"></label>`;
    const before = flag < 0 ? main : main.slice(0, flag), after = flag < 0 ? [] : main.slice(flag);
    openDialog('Manual handoff', `<div class="mh-pick wide">
        <label class="mh-search">${icon('search')}<input data-mh="q" placeholder="Find a booked prospect…" aria-label="Find a booked prospect" autocomplete="off"></label>
        <p class="mute mh-note">Booked calls for the next ${AHEAD + 1} days · times in Eastern</p>
        ${days.map((x) => `<section class="mh-group"><h3>${dayLabel(x)}</h3>${list.filter((c) => c.date === x).map(row).join('')}</section>`).join('') || '<p class="empty">No booked calls in the next few days.</p>'}
      </div>
      <div class="mh-form wide" hidden>
        <div class="mh-who"><div><b data-mh="who"></b><span class="mute" data-mh="when"></span></div><button type="button" class="quiet" data-act="mhback">Change</button></div>
        <div class="form">
          <label>Handoff from <span class="mute">the setter who set it</span><select name="setter"><option value="">Select a setter…</option>${options(names(o, 'setter'))}<option value="-">Self-set (closer)</option></select></label>
          <label>Lead bucket <span class="mute">which type of lead</span><select name="bucket"><option value="">Pick a bucket…</option>${options(window.BUCKETS)}</select></label>
          <label>Name<input name="name" autocomplete="off"></label><label>Phone number<input name="phone" placeholder="+1…" autocomplete="off"></label>
          <label class="wide mh-drop"><input type="file" data-mh="file" accept=".txt,.vtt,.srt,text/plain,audio/*,.mp3,.m4a,.wav"><span class="mh-wave">${icon('mic')}</span><b>Drop the call transcript here</b><span class="mute">or click to choose a file. The handoff below is written for you.</span></label>
          ${crm ? '<div class="wide mh-pull"><button type="button" class="pill line" data-act="mhpull">Pull the setter’s call from the CRM</button><span class="mute">Finds their call by email, phone or name and reads it</span></div>' : ''}
          <p class="wide mh-status" role="status"></p>
          ${before.map(([x, i]) => ask(x, i)).join('')}${scores}${after.map(([x, i]) => ask(x, i)).join('')}
          <fieldset class="wide mh-box"><legend>Pre-call checks <span class="mute">must be Yes</span></legend><div class="mh-three">${PRECALL.map((l, i) => yn('pc' + i, false, l)).join('')}</div></fieldset>
          <div class="wide"><p class="mh-label">Set on phone or text <span class="mute">phone-sets close higher</span></p><div class="seg mh-on" data-name="seton"><button type="button" data-act="mhyn" data-v="Phone" aria-pressed="true">${icon('phone')}Phone</button><button type="button" data-act="mhyn" data-v="Text" aria-pressed="false">${icon('mail')}Text</button></div><input type="hidden" name="seton" value="Phone"></div>
          ${notes.map(([x, i]) => ask(x, i)).join('')}
          ${daily(o).length ? `<fieldset class="wide mh-box"><legend>Daily calendar <span class="mute">Yes ticks the box on this call’s row</span></legend>${daily(o).map(([, l], i) => yn('st' + i, false, l + '?')).join('')}</fieldset>` : ''}
        </div>
      </div>`, submit, '<span class="mh-ready"></span>', 'Submit handoff');
    const dlg = $('dialog'); dlg.classList.add('mhd'); dlg.addEventListener('close', () => dlg.classList.remove('mhd'), { once: true });
    $('.mh-ready', dlg).hidden = true; $('[data-mh=q]', dlg).focus();
  };

  const form = () => $('dialog form'), set = (n, v) => { const e = form().elements[n]; if (e) e.value = v ?? ''; };
  const press = (name, v) => { const box = $(`dialog [data-name="${name}"]`); if (!box) return; $$('button', box).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v)))); set(name, v); };
  const ready = () => { const el = $('dialog .mh-ready'); if (!el || !picked) return; const open = PRECALL.filter((_, i) => form().elements['pc' + i].value !== '1').length; el.hidden = false; el.className = `mh-ready ${open ? 'no' : 'ok'}`; el.textContent = open ? '⚠ Not fully ready' : '✓ Ready to close'; };
  const status = (text, bad) => { const el = $('dialog .mh-status'); if (el) { el.textContent = text; el.classList.toggle('bad', !!bad); } };

  ACT.mhpick = (d) => {
    const c = db.calls.find((x) => x.id === d.id), o = offer, h = c.handoff || {}, q = cfg(o.id).questions; picked = c.id;
    $('dialog .mh-pick').hidden = true; $('dialog .mh-form').hidden = false;
    $('dialog [data-mh=who]').textContent = c.prospect || 'No name';
    $('dialog [data-mh=when]').textContent = ` · ${day(c.date, { weekday: 'short', month: 'short', day: 'numeric' })}${c.time ? ' · ' + clock(c.time) + ' ET' : ''}${c.closer ? ' with ' + c.closer : ''}`;
    set('setter', c.setter && names(o, 'setter').includes(c.setter) ? c.setter : ''); set('bucket', window.BUCKETS.includes(h.bucket) ? h.bucket : ''); set('name', c.prospect); set('phone', c.phone);
    q.forEach((x, i) => set('q' + i, h.answers?.[x]));
    set('money', h.money ? `${h.money}/10${h.pitch ? ' — ' + h.pitch : ''}` : ''); set('heat', h.heat || '');
    const was = new Map(Array.isArray(h.precall) ? h.precall : []); PRECALL.forEach((l, i) => press('pc' + i, was.get(l) ? 1 : 0));
    press('seton', h.setOn === 'Text' ? 'Text' : 'Phone');
    daily(o).forEach(([w, l], i) => press('st' + i, window.Steps.ticked(c, `${w}:${l}`) ? 1 : 0));
    status(''); ready(); form().elements.setter.focus();
  };
  ACT.mhback = () => { picked = null; $('dialog .mh-pick').hidden = false; $('dialog .mh-form').hidden = true; $('dialog .mh-ready').hidden = true; $('dialog [data-mh=q]').focus(); };
  ACT.mhyn = (d, el) => { press(el.closest('[data-name]').dataset.name, d.v); ready(); };

  // What Claude read goes into the form, for the setter to check before it's sent.
  async function fill(body, label) {
    const busy = $$('dialog [data-act=mhpull], dialog [data-mh=file]'); busy.forEach((b) => { b.disabled = true; }); status(`${label}…`);
    try {
      const r = await A.api('readhand', { id: picked, ...body }), q = cfg(offer.id).questions;
      q.forEach((x, i) => { if (r.answers[x] != null) set('q' + i, r.answers[x]); });
      if (r.money) set('money', `${r.money}/10${r.pitch ? ' — ' + r.pitch : ''}`); if (r.heat) set('heat', r.heat);
      if (r.bucket && window.BUCKETS.includes(r.bucket)) set('bucket', r.bucket);
      if (!form().elements.setter.value && names(offer, 'setter').includes(r.from)) set('setter', r.from);
      status(`Written from ${r.from ? r.from + '’s call' : 'the call'}. Check it, then submit.`);
    } catch (e) { status(e.message, true); }
    busy.forEach((b) => { b.disabled = false; });
  }
  ACT.mhpull = () => fill({}, 'Finding the setter’s call and reading it');
  // Subtitle files carry numbers and timings on their own lines: only the words are kept.
  const words = (text) => text.split(/\r?\n/).filter((l) => !/^\s*(WEBVTT|\d+|[\d:.,]+\s*-->\s*[\d:.,]+.*)\s*$/.test(l)).join('\n');
  async function file(f) {
    if (!f || !picked) return;
    if (AUDIO.test(f.name) || f.type.startsWith('audio/')) return status('A recording needs turning into text first. Drop the transcript instead, or pull the setter’s call from the CRM.', true);
    if (f.size > 5e6) return status('That file is too big. Drop the transcript as a text file.', true);
    fill({ transcript: words(await f.text()), setter: form().elements.setter.value === '-' ? '' : form().elements.setter.value }, `Reading ${f.name}`);
  }
  document.addEventListener('change', (e) => { if (e.target.matches?.('dialog [data-mh=file]')) { file(e.target.files[0]); e.target.value = ''; } });
  document.addEventListener('dragover', (e) => { const z = e.target.closest?.('.mh-drop'); if (z) { e.preventDefault(); z.classList.add('over'); } });
  document.addEventListener('dragleave', (e) => { e.target.closest?.('.mh-drop')?.classList.remove('over'); });
  document.addEventListener('drop', (e) => { const z = e.target.closest?.('.mh-drop'); if (!z) return; e.preventDefault(); z.classList.remove('over'); file(e.dataTransfer.files[0]); });
  document.addEventListener('input', (e) => {
    if (!e.target.matches?.('dialog [data-mh=q]')) return;
    const want = e.target.value.trim().toLowerCase();
    $$('dialog .mh-row').forEach((r) => { r.hidden = !!want && !r.dataset.find.includes(want); });
    $$('dialog .mh-group').forEach((g) => { g.hidden = !$$('.mh-row', g).some((r) => !r.hidden); });
  });

  function submit(f) {
    if (!picked) return 'Pick a booked prospect first.';
    const c = db.calls.find((x) => x.id === picked), o = offer, q = cfg(o.id).questions, who = f.get('setter');
    if (!who) return 'Pick the setter who set this lead.';
    const answers = Object.fromEntries(q.map((x, i) => [x, String(f.get('q' + i) || '').trim()]).filter((x) => x[1]));
    if (!Object.keys(answers).length) return 'Fill in at least one answer, or drop the call in.';
    const m = /^\s*(\d{1,2})(?:\s*\/\s*10)?\s*[—–\-·:,]?\s*(.*)$/s.exec(String(f.get('money') || '')), money = m && +m[1] >= 1 && +m[1] <= 10 ? +m[1] : 0, pitch = money ? m[2].trim().slice(0, 120) : String(f.get('money') || '').trim().slice(0, 120);
    const heat = Math.round(+f.get('heat')); if (String(f.get('heat') || '').trim() && !(heat >= 0 && heat <= 10)) return 'Heat score has to be from 0 to 10.';
    const checks = { ...c.checks }; daily(o).forEach(([w, l], i) => { checks[`${w}:${l}`] = f.get('st' + i) === '1'; });
    const handoff = { answers, ...(money ? { money } : {}), ...(pitch ? { pitch } : {}), ...(heat > 0 ? { heat } : {}), ...(f.get('bucket') ? { bucket: f.get('bucket') } : {}), setOn: f.get('seton') === 'Text' ? 'Text' : 'Phone', precall: PRECALL.map((l, i) => [l, f.get('pc' + i) === '1']), sent: false, manual: true };
    const next = { ...c, prospect: String(f.get('name') || '').trim() || c.prospect, phone: String(f.get('phone') || '').trim(), checks, handoff, ...(who === '-' ? { setter: '', setBy: 'hand' } : { setter: who, setBy: 'hand' }) };
    if (!saveCall(next)) return 'Not saved.';
    const posts = A.links().some((l) => l.offer === o.id && ['slack', 'discord'].includes(l.service));
    if (!posts) return undefined; // saved: it's on the Handoffs page, ready to copy
    return (async () => { if (!(await A.saved())) return 'Not saved yet. Try again in a moment.'; try { await A.api('handoff', { id: c.id }); A.sync(true); } catch (e) { return `Saved, but not posted: ${e.message}`; } })();
  }
})();
