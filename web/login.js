// Sign in, or choose a password from an invite link.
(function () {
  const $ = (s) => document.querySelector(s), form = $('form'), button = $('button');
  const token = /^#invite=([\w-]+)$/.exec(location.hash)?.[1];
  async function post(name, body) {
    const r = await fetch('/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const out = await r?.json().catch(() => null);
    if (!r?.ok) throw Error(out?.error || 'The portal can’t be reached. Check your connection and try again.');
    return out;
  }
  const fail = (e) => { $('.error').textContent = e.message; };
  addEventListener('hashchange', () => location.reload());
  if (token) {
    button.textContent = 'Create password'; $('#help').hidden = true; $('#pwlabel').textContent = 'Choose a password (10 characters or more)';
    form.elements.password.autocomplete = 'new-password'; form.elements.email.readOnly = true; button.disabled = true;
    post('invited', { token }).then((u) => {
      $('h1').textContent = `Welcome, ${u.name}`; $('#note').textContent = 'Choose a password to finish setting up your account.';
      form.elements.email.value = u.email; button.disabled = false; form.elements.password.focus();
    }).catch(fail);
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); if (button.disabled) return;
    button.disabled = true; $('.error').textContent = '';
    const email = form.elements.email.value, password = form.elements.password.value;
    try { await (token ? post('join', { token, password }) : post('login', { email, password })); location.replace('/'); } catch (err) { fail(err); button.disabled = false; }
  });
})();
