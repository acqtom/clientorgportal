// Every request comes through here: pages, sign-in, invites, and saving. Runs on Vercel (api/index.js) or on a computer (server.js).
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), zlib = require('node:zlib');
const { promisify } = require('node:util');
const { ready, one, all, run, transaction } = require('./db.js');
const { Stop, need } = require('./stop.js');
const sendEmail = require('./email.js'), connections = require('./connections.js');

const version = async () => (await one('SELECT v FROM meta')).v;

// ---------- passwords and tokens ----------
const DAY = 864e5, scrypt = promisify(crypto.scrypt), COST = { N: 32768, r: 8, p: 1, maxmem: 2 ** 26 };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashPassword = async (pw) => { const salt = crypto.randomBytes(16); return `${salt.toString('hex')}:${(await scrypt(pw, salt, 32, COST)).toString('hex')}`; };
async function checkPassword(pw, stored) {
  const [salt, want] = (stored || `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':'); // an unknown email takes as long as a known one
  return crypto.timingSafeEqual(await scrypt(pw, Buffer.from(salt, 'hex'), 32, COST), Buffer.from(want, 'hex')) && !!stored;
}
const text = (v, max) => (typeof v === 'string' && v.length <= max ? v.trim() : '');
const newPassword = (v) => { need(typeof v === 'string' && v.length >= 10 && v.length <= 200, 'Use at least 10 characters for the password.'); return v; };
const isEmail = (e) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e);

// Ten wrong tries on an account from one address, then a 15 minute wait.
async function countTry(key) {
  const now = Date.now();
  const t = await one(`INSERT INTO tries VALUES($1,1,$2) ON CONFLICT(key) DO UPDATE SET
    n=CASE WHEN tries.expires<$3 THEN 1 ELSE tries.n+1 END, expires=CASE WHEN tries.expires<$3 THEN excluded.expires ELSE tries.expires END RETURNING n`, sha(key), now + 15 * 6e4, now);
  need(t.n <= 10, 'Too many tries. Wait 15 minutes and try again.', 429);
}
const clearTries = (key) => run('DELETE FROM tries WHERE key=$1 OR expires<$2', sha(key), Date.now());

async function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('base64url');
  await run('DELETE FROM sessions WHERE expires<$1', Date.now());
  await run('INSERT INTO sessions VALUES($1,$2,$3)', sha(token), user, Date.now() + 30 * DAY);
  setCookie(req, res, token, 30 * 86400);
}
const setCookie = (req, res, value, age) => res.setHeader('Set-Cookie', `pc_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
const tokenOf = (req) => /(?:^|;\s*)pc_session=([\w-]+)/.exec(req.headers.cookie || '')?.[1] || '';
async function userOf(req) {
  const token = tokenOf(req);
  const u = token && await one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=$1 AND s.expires>$2', sha(token), Date.now());
  return u ? { ...u, offers: JSON.parse(u.offers), owner: u.role === 'owner' } : null;
}
const invited = (token) => one('SELECT u.* FROM invites i JOIN users u ON u.id=i.user_id WHERE i.hash=$1 AND i.expires>$2', sha(text(token, 100)), Date.now());
// Makes a one-time link and emails it. If the email can't be sent, the king admin gets the link to pass on.
async function sendInvite(req, u) {
  const token = crypto.randomBytes(32).toString('base64url');
  await run('DELETE FROM invites WHERE user_id=$1 OR expires<$2', u.id, Date.now());
  await run('INSERT INTO invites VALUES($1,$2,$3)', sha(token), u.id, Date.now() + 7 * DAY);
  const site = process.env.PORTAL_URL || `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${req.headers.host}`;
  const link = `${site.replace(/\/$/, '')}/login#invite=${token}`; // after the #, so it never reaches a server log
  return { link, email: u.email, problem: await sendEmail(u, link) };
}

// ---------- portal data ----------
// Which client each kind of record belongs to. Settings are stored one section at a time.
const offerOf = {
  clients: (id) => id, calls: (id, v) => v.offer, leads: (id, v) => v.offer,
  entries: (id) => id.split('|')[0], huddles: (id) => id.split('|')[0], funnel: (id) => id.split('|')[0], settings: (id) => id.split('|')[0], ended: (id) => id.split('|')[1],
};
const maySee = (u, offer) => u.owner || u.offers.includes(offer);
// Members work calls, leads, numbers and huddles. Setup stays with the king admin.
const mayWrite = (u, kind, id, offer) => u.owner || (maySee(u, offer) && !['clients', 'settings'].includes(kind));
const DENIED = 'Only the king admin can change that.';
const isOffer = (o) => typeof o === 'string' && /^[a-z0-9-]+$/.test(o);
async function change(u, { set = [], del = [] }) {
  need(Array.isArray(set) && Array.isArray(del), 'Bad request.');
  const seen = new Set();
  for (const row of [...set, ...del]) {
    need(Array.isArray(row), 'Bad request.');
    const [kind, id] = row, key = `${kind}|${id}`;
    need(typeof kind === 'string' && Object.hasOwn(offerOf, kind) && typeof id === 'string' && id && id.length < 300 && !seen.has(key), 'Bad request.');
    seen.add(key);
  }
  for (const [kind, id, value] of set) {
    need(value !== undefined && (!['clients', 'calls', 'leads'].includes(kind) || (value && value.id === id && /^[\w-]+$/.test(id))) && isOffer(offerOf[kind](id, value)), 'Bad request.');
  }
  return transaction(async (q) => {
    const { v } = await q.one('UPDATE meta SET v=v+1 RETURNING v'); // also makes two saves at once take turns
    const keys = [...set, ...del], old = new Map((await q.all('SELECT kind, id, offer FROM items WHERE (kind, id) IN (SELECT * FROM unnest($1::text[], $2::text[]))', keys.map((k) => k[0]), keys.map((k) => k[1]))).map((x) => [`${x.kind}|${x.id}`, x.offer]));
    const clients = new Set([...(await q.all("SELECT id FROM items WHERE kind='clients'")).map((x) => x.id), ...set.filter((x) => x[0] === 'clients').map((x) => x[1])]);
    const rows = set.map(([kind, id, value]) => {
      const offer = offerOf[kind](id, value), was = old.get(`${kind}|${id}`);
      need((!was || maySee(u, was)) && mayWrite(u, kind, id, offer), DENIED, 403);
      need(clients.has(offer), 'That client has been deleted.', 409);
      return [kind, id, offer, JSON.stringify(value)];
    });
    if (rows.length) await q.run('INSERT INTO items(kind, id, offer, value) SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) ON CONFLICT(kind, id) DO UPDATE SET offer=excluded.offer, value=excluded.value', ...[0, 1, 2, 3].map((i) => rows.map((x) => x[i])));
    const gone = del.filter(([kind, id]) => old.has(`${kind}|${id}`));
    for (const [kind, id] of gone) need(mayWrite(u, kind, id, old.get(`${kind}|${id}`)), DENIED, 403);
    if (gone.length) await q.run('DELETE FROM items WHERE (kind, id) IN (SELECT * FROM unnest($1::text[], $2::text[]))', gone.map((k) => k[0]), gone.map((k) => k[1]));
    const closed = gone.filter(([kind]) => kind === 'clients').map(([, id]) => id);
    if (closed.length) {
      await q.run('DELETE FROM items WHERE offer=ANY($1::text[])', closed); for (const t of ['connections', 'synced']) await q.run(`DELETE FROM ${t} WHERE offer=ANY($1::text[])`, closed);
      for (const p of await q.all('SELECT id, offers FROM users')) await q.run('UPDATE users SET offers=$1 WHERE id=$2', JSON.stringify(JSON.parse(p.offers).filter((o) => !closed.includes(o))), p.id);
    }
    return { version: v };
  });
}

// ---------- requests ----------
const EXPIRED = 'This link has expired or was already used. Ask for a new one.';
const address = (req) => ((process.env.VERCEL || process.env.TRUST_PROXY) && String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim()) || req.socket?.remoteAddress;
const open = { // no sign-in needed
  async login(b, req, res) {
    const email = text(b.email, 200).toLowerCase(), pw = typeof b.password === 'string' ? b.password.slice(0, 200) : '', key = `${email}|${address(req)}`;
    await countTry(key);
    const u = await one('SELECT * FROM users WHERE email=$1', email);
    need(await checkPassword(pw, u?.password), 'That email and password don’t match.', 401);
    await clearTries(key); await startSession(req, res, u.id); return {};
  },
  async invited(b) { const u = await invited(b.token); need(u, EXPIRED, 404); return { name: u.name, email: u.email }; },
  async join(b, req, res) {
    need(await invited(b.token), EXPIRED, 404);
    const hash = await hashPassword(newPassword(b.password));
    const id = await transaction(async (q) => {
      const x = await q.one('DELETE FROM invites WHERE hash=$1 AND expires>$2 RETURNING user_id', sha(b.token), Date.now()); // so a link works once
      need(x, EXPIRED, 404);
      await q.run('UPDATE users SET password=$1 WHERE id=$2', hash, x.user_id); await q.run('DELETE FROM sessions WHERE user_id=$1', x.user_id);
      return x.user_id;
    });
    await startSession(req, res, id); return {};
  },
  async logout(b, req, res) { await run('DELETE FROM sessions WHERE hash=$1', sha(tokenOf(req))); setCookie(req, res, '', 0); return {}; },
};
const signedIn = {
  async data(b, req, res, u) {
    const v = await version(), links = await connections.links(u);
    if (b.version === v) return { version: v, links };
    // Only what changed since the portal last asked, when it says where it got to and can still see the same clients.
    // A save can finish just after a later one, so the last few changes are sent again: they simply replace themselves.
    const scope = u.owner ? '*' : [...u.offers].sort().join(','), since = Number.isSafeInteger(b.since) && b.since > 0 && b.scope === scope ? b.since : 0;
    const last = Number((await one('SELECT COALESCE(max(ver), 0) AS n FROM items')).n), from = Math.max(0, since - 200);
    const items = (await all(`SELECT kind, id, value FROM items WHERE ($1::boolean OR offer=ANY($2::text[]))${since ? ' AND ver>$3' : ''} ORDER BY seq`, u.owner, u.offers, ...(since ? [from] : []))).map((r) => [r.kind, r.id, JSON.parse(r.value)]);
    const gone = since ? (await all('SELECT kind, id FROM gone WHERE ($1::boolean OR offer=ANY($2::text[])) AND ver>$3', u.owner, u.offers, from)).map((r) => [r.kind, r.id]) : undefined;
    return { version: v, since: last, scope, user: { name: u.name, email: u.email, owner: u.owner }, links, items, ...(since ? { partial: true, gone } : {}) };
  },
  async save(b, req, res, u) {
    const out = await change(u, b); // a result or a number someone typed may be news for Discord
    for (const offer of new Set((b.set || []).filter(([kind]) => ['calls', 'entries'].includes(kind)).map(([kind, id, v]) => offerOf[kind](id, v)))) await connections.announce(offer).catch(console.error);
    return out;
  },
  sync(b, req, res, u) { return connections.sync(u, b); },
  dna(b, req, res, u) { return connections.dna(u, b); },
  handoff(b, req, res, u) { return connections.handoff(u, b); },
  autohand(b, req, res, u) { return connections.autoHand(u, b); },
  readhand(b, req, res, u) { return connections.readHand(u, b); },
  async password(b, req, res, u) {
    await countTry('pw|' + u.id);
    need(await checkPassword(String(b.current || '').slice(0, 200), u.password), 'Your current password isn’t right.', 403);
    const hash = await hashPassword(newPassword(b.next));
    await clearTries('pw|' + u.id);
    await run('UPDATE users SET password=$1 WHERE id=$2', hash, u.id); await run('DELETE FROM sessions WHERE user_id=$1', u.id);
    await startSession(req, res, u.id); return {};
  },
};
const clientIds = async (v) => { need(Array.isArray(v) && v.every((x) => typeof x === 'string'), 'Bad request.'); return JSON.stringify((await all("SELECT id FROM items WHERE kind='clients' AND id=ANY($1::text[])", v)).map((x) => x.id)); };
const member = async (id) => { const u = await one('SELECT * FROM users WHERE id=$1', text(id, 100)); need(u, 'That person was already removed.', 404); need(u.role !== 'owner', 'The king admin can’t be changed here.'); return u; };
const ownerOnly = {
  connect: (b) => connections.connect(b), disconnect: (b) => connections.disconnect(b), events: (b) => connections.events(b), choose: (b) => connections.choose(b), announce: (b) => connections.announceNow(b), dnaread: (b) => connections.profile(String(b.offer || '')), copyold: () => require('./migrate.js').copyOld(),
  async setup() { return connections.isSetUp() ? { ready: true } : { ready: false, value: crypto.randomBytes(32).toString('base64url') }; },
  async people() { return { people: (await all("SELECT id, name, email, role, offers, password IS NOT NULL AS joined, EXISTS(SELECT 1 FROM invites WHERE user_id=users.id AND expires>$1) AS open FROM users ORDER BY role='owner' DESC, name", Date.now())).map((p) => ({ ...p, offers: JSON.parse(p.offers) })) }; },
  async invite(b, req) {
    const u = { id: crypto.randomUUID(), name: text(b.name, 60), email: text(b.email, 200).toLowerCase() }, offers = await clientIds(b.offers);
    need(u.name, 'Add their name.'); need(isEmail(u.email), 'Enter a valid email address.');
    need(await one("INSERT INTO users VALUES($1,$2,$3,'member',$4,NULL) ON CONFLICT DO NOTHING RETURNING id", u.id, u.email, u.name, offers), 'That person is already on the list.');
    return sendInvite(req, u);
  },
  async link(b, req) { return sendInvite(req, await member(b.id)); },
  async access(b) { await run('UPDATE users SET offers=$1 WHERE id=$2', await clientIds(b.offers), (await member(b.id)).id); await run('UPDATE meta SET v=v+1'); return {}; },
  async remove(b) { await run('DELETE FROM users WHERE id=$1', (await member(b.id)).id); return {}; },
};

// The first time the portal meets an empty database it creates the king admin.
// After that, changing OWNER_PASSWORD (or OWNER_EMAIL) in Vercel and redeploying sets the king admin's sign-in to it, once:
// Vercel can't show a sensitive value again, so this is the way back in. The mark is hashed like a password, so it can't be used to guess one.
const ownerPair = (email, password) => (isEmail(email) && password.length >= 10 ? `${email}\n${password}` : null);
async function ownerFromVercel(owner, email, name, password) {
  const pair = ownerPair(email, password), was = (await one('SELECT owner FROM meta'))?.owner; if (!pair || (/^[0-9a-f]{32}:[0-9a-f]{64}$/.test(was || '') && await checkPassword(pair, was))) return;
  if (was) { // changed in Vercel since last time
    const taken = await one('SELECT 1 AS x FROM users WHERE email=$1 AND id<>$2', email, owner.id);
    await run(`UPDATE users SET password=$1, name=$2${taken ? '' : ', email=$4'} WHERE id=$3`, await hashPassword(password), name, owner.id, ...(taken ? [] : [email]));
    await run('DELETE FROM sessions WHERE user_id=$1', owner.id); // signed out everywhere, to sign in with the new password
  }
  await run('UPDATE meta SET owner=$1', await hashPassword(pair));
}
let setup;
const prepare = () => (setup ??= (async () => {
  await ready();
  const { OWNER_EMAIL = '', OWNER_PASSWORD = '', OWNER_NAME = 'Admin' } = process.env, email = OWNER_EMAIL.trim().toLowerCase();
  const owner = await one("SELECT id FROM users WHERE role='owner' LIMIT 1");
  if (owner) return ownerFromVercel(owner, email, OWNER_NAME, OWNER_PASSWORD);
  need(isEmail(OWNER_EMAIL.trim()) && OWNER_PASSWORD.length >= 10, 'Setup isn’t finished: add OWNER_NAME, OWNER_EMAIL and OWNER_PASSWORD (10 characters or more), then redeploy.', 503);
  const hash = await hashPassword(OWNER_PASSWORD), first = { id: 'investors-blueprint', name: 'Investors Blueprint', team: [{ name: 'Ben', role: 'closer' }, { name: 'Alonzo', role: 'setter' }] };
  await transaction(async (q) => {
    await q.one('SELECT v FROM meta FOR UPDATE'); // two first visits at once still make one king admin
    if (await q.one("SELECT 1 AS x FROM users WHERE role='owner'")) return;
    await q.run("INSERT INTO users VALUES($1,$2,$3,'owner','[]',$4)", crypto.randomUUID(), email, OWNER_NAME, hash);
    await q.run('UPDATE meta SET owner=$1', await hashPassword(ownerPair(email, OWNER_PASSWORD)));
    await q.run("INSERT INTO items(kind, id, offer, value) VALUES('clients',$1,$1,$2) ON CONFLICT DO NOTHING", first.id, JSON.stringify(first));
  });
})().catch((e) => { setup = null; throw e; }));

const PUBLIC = { '/track.js': 'track.js', '/login': 'login.html', '/login.js': 'login.js', '/theme.js': 'theme.js', '/styles.css': 'styles.css', '/assets/logo-icon.png': 'assets/logo-icon.png', '/assets/mentem-mark.png': 'assets/mentem-mark.png' };
const PRIVATE = { '/': 'index.html', ...Object.fromEntries(['config', 'questions', 'steps', 'calc', 'metrics', 'app', 'client', 'funnel', 'people', 'reflect', 'huddles', 'dna', 'manual'].map((n) => [`/${n}.js`, `${n}.js`])) };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const read = (req, max) => new Promise((done, fail) => {
  const parts = []; let size = 0;
  req.on('data', (d) => { size += d.length; if (size > max) { fail(new Stop(413, 'That is too large to save.')); req.resume(); req.removeAllListeners('data'); } else parts.push(d); });
  req.on('end', () => done(Buffer.concat(parts).toString())); req.on('error', fail);
});

async function handler(req, res) {
  const reply = (status, body) => {
    let out = Buffer.from(JSON.stringify(body)); const small = out.length > 1e5 && /\bgzip\b/.test(req.headers['accept-encoding'] || ''); // Vercel limits one answer to 4.5 MB
    if (small) out = zlib.gzipSync(out);
    res.writeHead(status, { 'Content-Type': 'application/json', ...(small ? { 'Content-Encoding': 'gzip' } : {}) }); res.end(out);
  };
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Cache-Control', 'no-store');
  try {
    const url = req.url.split('?')[0], isApi = url.startsWith('/api/');
    // Sign-in files never need the database. Without a session cookie neither does anything else.
    const user = isApi || (!Object.hasOwn(PUBLIC, url) && tokenOf(req)) ? await prepare().then(() => userOf(req)) : null;
    if (isApi) {
      const name = url.slice(5);
      if (name === 'tick' && req.method === 'GET') return reply(200, await connections.tick());
      // A custom funnel page on another website counts here. It is never signed in and can only add to counts.
      if (name === 'collect') {
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' }); return res.end(); }
        need(req.method === 'POST', 'Bad request.', 405);
        let body; try { body = JSON.parse(await read(req, 6000)); } catch (e) { if (e instanceof Stop) throw e; }
        need(body && typeof body === 'object', 'Bad request.');
        await connections.collect(body, address(req)); res.writeHead(204); return res.end();
      }
      need(req.method === 'POST' && /^application\/json\b/.test(req.headers['content-type'] || ''), 'Bad request.', 405);
      // Another website can't act as someone who is signed in here.
      if (req.headers.origin) need(URL.parse(req.headers.origin)?.host === req.headers.host, 'Bad request.', 403);
      const group = [open, signedIn, ownerOnly].find((g) => Object.hasOwn(g, name));
      need(group, 'Not found.', 404);
      need(group === open || user, 'Sign in again.', 401);
      need(group !== ownerOnly || user.owner, DENIED, 403);
      let body; try { body = JSON.parse(await read(req, group === open ? 1e4 : 2e7)); } catch (e) { if (e instanceof Stop) throw e; }
      need(body && typeof body === 'object', 'Bad request.');
      return reply(200, await group[name](body, req, res, user));
    }
    need(req.method === 'GET' || req.method === 'HEAD', 'Bad request.', 405);
    const name = Object.hasOwn(PUBLIC, url) ? PUBLIC[url] : user && Object.hasOwn(PRIVATE, url) ? PRIVATE[url] : null;
    if (!name) { if (url === '/') { res.writeHead(302, { Location: '/login' }); return res.end(); } throw new Stop(404, 'Not found.'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)] });
    res.end(req.method === 'HEAD' ? '' : fs.readFileSync(path.join(__dirname, 'web', name)));
  } catch (e) {
    if (!(e instanceof Stop)) console.error(e);
    if (!res.headersSent) reply(e.status || 500, { error: e instanceof Stop ? e.message : 'Something went wrong. Nothing was saved.' });
  }
}
module.exports = { handler, prepare };
