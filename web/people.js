// People: who can sign in and which clients they see. Also your own password, and bringing in data from the old version.
(function () {
  const { $, esc, icon, db, put, openDialog, dialog, render, api, pages, ACT } = window.App, C = window.Calc;
  let people = [];
  const picks = (chosen) => `<fieldset class="wide picks"><legend>Clients they can see</legend>${db.clients.map((o) => `<label><input type="checkbox" name="offer" value="${esc(o.id)}" ${chosen.includes(o.id) ? 'checked' : ''}>${esc(o.name)}</label>`).join('') || '<p class="mute">Add a client first.</p>'}</fieldset>`;
  // Saves through the server, and shows its message if it says no.
  const send = async (name, body) => { try { return await api(name, body); } catch (e) { return { error: e.message }; } };
  const find = (d) => people.find((p) => p.id === d.id);

  // ---------- logins on a client's Team page ----------
  const same = (a, b) => !!a && String(a).trim().toLowerCase() === String(b || '').trim().toLowerCase(), login = (p) => people.find((x) => same(x.email, p.email));
  const status = (u) => (u.joined ? ['green', 'Active'] : u.open ? ['amber', 'Pending'] : ['red', 'Invite expired']);
  function cell(o, p, i) {
    const u = p.email && login(p), say = (dot, text) => `<i class="dot ${dot}"></i>${text}`, act = (label, what) => ` <button class="quiet blue" data-act="teaminvite" data-offer="${esc(o.id)}" data-i="${i}" aria-label="${what} ${esc(p.name)}">${label}</button>`;
    if (!p.email) return '<span class="mute">Add their email</span>';
    if (!u) return say('grey', 'Not invited') + act('Invite', 'Invite');
    if (u.role === 'owner') return say('green', 'Active');
    if (!u.offers.includes(o.id)) return say('grey', 'No access') + act('Give access', 'Give access to');
    return say(...status(u)) + (u.joined ? '' : act('Resend', 'Resend the invite to'));
  }
  const refresh = async () => { const r = await send('people', {}); if (r.people) people = r.people; return r.error; };
  // Gives someone a login for this client: a new invite, another email if they haven't joined, or just access if they already have one.
  async function letIn(offer, p) {
    const error = await refresh(); if (error) return { error };
    const u = login(p); if (u?.role === 'owner') return { joined: true };
    if (!u) return send('invite', { name: p.name, email: p.email, offers: [offer] });
    if (!u.offers.includes(offer)) { const r = await send('access', { id: u.id, offers: [...u.offers, offer] }); if (r.error) return r; }
    return u.joined ? { joined: true } : send('link', { id: u.id });
  }
  const told = (p, r) => { if (r.joined) alert(`${p.name} already has a login, so they can now see this client. No email was needed.`); else showLink(r.problem ? 'Invite ready' : 'Invite sent', p.name, r); };
  window.People = {
    cell, letIn, told,
    async fill(o) { const at = $('[data-team]'), error = await refresh(); if (!at?.isConnected) return; at.querySelectorAll('[data-login]').forEach((td) => { td.innerHTML = error ? '<span class="mute">Couldn’t check</span>' : cell(o, o.team[+td.dataset.login], +td.dataset.login); }); },
    sees: (offer, p) => { const u = login(p); return !!u && u.role !== 'owner' && u.offers.includes(offer); },
    async letOut(offer, p) { const u = login(p); return (await send('access', { id: u.id, offers: u.offers.filter((x) => x !== offer) })).error; },
  };
  ACT.teaminvite = async (d, b) => {
    const p = db.clients.find((o) => o.id === d.offer).team[+d.i]; b.disabled = true; b.textContent = 'Sending…';
    const r = await letIn(d.offer, p); render(); if (r.error) alert(r.error); else told(p, r);
  };

  pages.people = ['People', async () => {
    const el = $('.page');
    el.innerHTML = `<div class="row head"><h1 class="title">People</h1><button class="pill main" data-act="invite">${icon('plus')}Invite someone</button></div><p class="mute">Only people on this list can sign in. They get an email with a link to create their password. Members can log calls, leads and numbers for the clients you pick. Only you can change setup or invite people.</p><section class="card scroll gapt list"><p class="empty">Loading…</p></section>
      <section class="card pad row gapt"><div><h2>Bring in old data</h2><p class="mute">Open the old version of the portal, download your data there, then choose that file here.</p></div><label class="pill line file">Choose file<input type="file" accept=".json" data-change="import"></label></section>`;
    const r = await send('people', {});
    if (!el.isConnected) return;
    if (r.error) { $('.list', el).innerHTML = `<p class="empty">${esc(r.error)}</p>`; return; }
    people = r.people;
    const names = (p) => p.offers.map((id) => db.clients.find((o) => o.id === id)?.name).filter(Boolean).join(', ');
    $('.list', el).innerHTML = `<table><thead><tr><th>Name</th><th class="l">Email</th><th class="l">Access</th><th class="l">Status</th><th></th></tr></thead><tbody>${people.map((p) => { const king = p.role === 'owner'; return `<tr><td><b>${esc(p.name)}</b></td><td class="l">${esc(p.email)}</td><td class="l wrap">${king ? '<span class="tag blue">King admin</span>' : esc(names(p)) || '<em class="mute">No clients yet</em>'}</td><td class="l"><i class="dot ${status(p)[0]}"></i>${status(p)[1]}</td><td>${king ? '' : `<div class="tools end"><button class="quiet" data-act="access" data-id="${p.id}">Change access</button><button class="quiet" data-act="newlink" data-id="${p.id}">${p.joined ? 'Reset password' : 'New link'}</button><button class="quiet danger2" data-act="unperson" data-id="${p.id}">Remove</button></div>`}</td></tr>`; }).join('')}</tbody></table>`;
  }];

  // The server emails the link. It is shown here too, in case the email can't be sent or goes missing.
  function showLink(title, name, { link, email, problem }) {
    const how = problem ? `<b>${esc(problem)}</b> Send this link to ${esc(name)} yourself.` : `We emailed ${esc(email)}. You can also send the link yourself.`;
    openDialog(title, `<p class="mute wide">${how} It works once, for 7 days. Anyone who has it can set the password, so send it privately.</p><label class="wide">Link<input name="link" readonly value="${esc(link)}"></label>`, () => {}, '', 'Done');
    const cancel = $('.actions .line', dialog);
    cancel.textContent = 'Copy link'; cancel.dataset.act = 'copylink';
  }
  ACT.copylink = async (d, b) => { const i = $('[name=link]', dialog); try { await navigator.clipboard.writeText(i.value); b.textContent = 'Copied'; } catch { i.select(); } };
  ACT.invite = () => openDialog('Invite someone', `<label class="wide">Name<input name="name" maxlength="60" autofocus></label><label class="wide">Email<input name="email" type="email"></label>${picks([])}`, async (f) => {
    const r = await send('invite', { name: f.get('name'), email: f.get('email'), offers: f.getAll('offer') });
    if (r.error) return r.error;
    setTimeout(() => showLink(r.problem ? 'Invite ready' : 'Invite sent', f.get('name').trim(), r));
  }, '', 'Send invite');
  ACT.access = (d) => { const p = find(d); openDialog(`Access for ${p.name}`, picks(p.offers), async (f) => (await send('access', { id: p.id, offers: f.getAll('offer') })).error); };
  ACT.newlink = async (d) => { const p = find(d), r = await send('link', { id: p.id }); if (r.error) alert(r.error); else showLink(p.joined ? 'Password reset link' : 'New invite link', p.name, r); };
  ACT.unperson = async (d) => { const p = find(d); if (!confirm(`Remove ${p.name}? They’re signed out straight away. Calls they logged stay.`)) return; const r = await send('remove', { id: p.id }); if (r.error) alert(r.error); render(); };
  ACT.password = () => openDialog('Change your password', '<label class="wide">Current password<input name="current" type="password" autocomplete="current-password" autofocus></label><label class="wide">New password (10 characters or more)<input name="next" type="password" autocomplete="new-password"></label>', async (f) => (await send('password', { current: f.get('current'), next: f.get('next') })).error, '', 'Change password');

  window.App.CHANGE.import = async (v, d, el) => {
    let old; try { old = JSON.parse(await el.files[0].text()); } catch { /* handled below */ }
    if (!old || !Array.isArray(old.clients || old.calls)) return alert('That file isn’t saved portal data.');
    if (!confirm('Add this data to the portal? If a record is in both places, the one in the file wins.')) return render();
    const byId = (a, b = []) => [...new Map([...a, ...b].map((x) => [x.id, x])).values()];
    put('clients', byId(db.clients, old.clients)); // first: everything else belongs to a client
    const has = (id) => db.clients.some((o) => o.id === id), only = (map, part) => Object.fromEntries(Object.entries(map || {}).filter(([k]) => has(k.split('|')[part])));
    put('calls', byId(db.calls, (old.calls || []).map(C.normalise).filter((c) => has(c.offer)))); put('leads', byId(db.leads, (old.leads || []).filter((l) => has(l.offer))));
    put('entries', { ...db.entries, ...only(old.entries, 0) }); put('funnel', { ...db.funnel, ...only(old.funnel, 0) }); put('settings', { ...db.settings, ...only(old.settings, 0) }); put('ended', { ...db.ended, ...only(old.ended, 1) });
    if (await window.App.saved()) alert('Your old data is in.');
    render();
  };

  window.App.start();
})();
