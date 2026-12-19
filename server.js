// Serves the portal, checks who is signed in, and stores everything in one SQLite file. No dependencies.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');

const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
const file = path.join(DIR, 'portal.db');
const db = new DatabaseSync(file);
fs.chmodSync(file, 0o600);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, offers TEXT NOT NULL, password TEXT);
  CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS items(kind TEXT, id TEXT, offer TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(kind, id));
  CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER NOT NULL);
  INSERT OR IGNORE INTO meta VALUES('version', 1);`);
const one = (sql, ...a) => db.prepare(sql).get(...a), all = (sql, ...a) => db.prepare(sql).all(...a), run = (sql, ...a) => db.prepare(sql).run(...a);
const version = () => one("SELECT v FROM meta WHERE k='version'").v;
const bump = () => run("UPDATE meta SET v=v+1 WHERE k='version'");
function transaction(fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

// ---------- passwords and tokens ----------
const DAY = 864e5, scrypt = promisify(crypto.scrypt), COST = { N: 32768, r: 8, p: 1, maxmem: 2 ** 26 };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashPassword = async (pw) => { const salt = crypto.randomBytes(16); return `${salt.toString('hex')}:${(await scrypt(pw, salt, 32, COST)).toString('hex')}`; };
async function checkPassword(pw, stored) {
  const [salt, want] = (stored || `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':'); // an unknown email takes as long as a known one
  return crypto.timingSafeEqual(await scrypt(pw, Buffer.from(salt, 'hex'), 32, COST), Buffer.from(want, 'hex')) && !!stored;
}
class Stop extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, message, status = 400) => { if (!ok) throw new Stop(status, message); };
const text = (v, max) => (typeof v === 'string' && v.length <= max ? v.trim() : '');
const newPassword = (v) => { need(typeof v === 'string' && v.length >= 10 && v.length <= 200, 'Use at least 10 characters for the password.'); return v; };
const isEmail = (e) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e);

// Ten wrong tries on an account from one address, then a 15 minute wait.
const tries = new Map();
function countTry(key) {
  const now = Date.now();
  for (const [k, t] of tries) if (t.until < now) tries.delete(k);
  const t = tries.get(key) || { n: 0, until: now + 15 * 6e4 };
  need(t.n < 10, 'Too many tries. Wait 15 minutes and try again.', 429);
  t.n++; tries.set(key, t);
}

function startSession(req, res, user) {
  const token = crypto.randomBytes(32).toString('base64url');
  run('DELETE FROM sessions WHERE expires<?', Date.now());
  run('INSERT INTO sessions VALUES(?,?,?)', sha(token), user, Date.now() + 30 * DAY);
  setCookie(req, res, token, 30 * 86400);
}
const setCookie = (req, res, value, age) => res.setHeader('Set-Cookie', `pc_session=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
const tokenOf = (req) => /(?:^|;\s*)pc_session=([\w-]+)/.exec(req.headers.cookie || '')?.[1] || '';
function userOf(req) {
  const u = one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user WHERE s.hash=? AND s.expires>?', sha(tokenOf(req)), Date.now());
  return u && { ...u, offers: JSON.parse(u.offers), owner: u.role === 'owner' };
}
function inviteLink(id) {
  const token = crypto.randomBytes(32).toString('base64url');
  run('DELETE FROM invites WHERE user=? OR expires<?', id, Date.now());
  run('INSERT INTO invites VALUES(?,?,?)', sha(token), id, Date.now() + 7 * DAY);
  return `/login#invite=${token}`; // after the #, so it never reaches a server log
}
const invited = (token) => one('SELECT u.* FROM invites i JOIN users u ON u.id=i.user WHERE i.hash=? AND i.expires>?', sha(text(token, 100)), Date.now());

// ---------- portal data ----------
// Which client each kind of record belongs to. Settings are stored one section at a time.
const offerOf = {
  clients: (id) => id, calls: (id, v) => v.offer, leads: (id, v) => v.offer,
  entries: (id) => id.split('|')[0], funnel: (id) => id.split('|')[0], settings: (id) => id.split('|')[0], ended: (id) => id.split('|')[1],
};
const maySee = (u, offer) => u.owner || u.offers.includes(offer);
// Members work calls, leads, numbers and the kill list. Setup stays with the king admin.
const mayWrite = (u, kind, id, offer) => u.owner || (maySee(u, offer) && kind !== 'clients' && (kind !== 'settings' || id.split('|')[1] === 'kill'));
const DENIED = 'Only the king admin can change that.';
function change(u, { set = [], del = [] }) {
  need(Array.isArray(set) && Array.isArray(del), 'Bad request.');
  transaction(() => {
    const check = (kind, id) => {
      need(typeof kind === 'string' && Object.hasOwn(offerOf, kind) && typeof id === 'string' && id && id.length < 300, 'Bad request.');
      return one('SELECT offer FROM items WHERE kind=? AND id=?', kind, id);
    };
    for (const row of set) {
      need(Array.isArray(row), 'Bad request.');
      const [kind, id, value] = row, old = check(kind, id), record = ['clients', 'calls', 'leads'].includes(kind);
      need(value !== undefined && (!record || (value && value.id === id && /^[\w-]+$/.test(id))), 'Bad request.');
      const offer = offerOf[kind](id, value);
      need(typeof offer === 'string' && /^[a-z0-9-]+$/.test(offer), 'Bad request.');
      need((!old || maySee(u, old.offer)) && mayWrite(u, kind, id, offer), DENIED, 403);
      need(kind === 'clients' || one("SELECT 1 FROM items WHERE kind='clients' AND id=?", offer), 'That client has been deleted.', 409);
      run('INSERT INTO items VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET offer=excluded.offer, value=excluded.value', kind, id, offer, JSON.stringify(value));
    }
    for (const row of del) {
      need(Array.isArray(row), 'Bad request.');
      const [kind, id] = row, old = check(kind, id);
      if (!old) continue;
      need(mayWrite(u, kind, id, old.offer), DENIED, 403);
      if (kind !== 'clients') { run('DELETE FROM items WHERE kind=? AND id=?', kind, id); continue; }
      run('DELETE FROM items WHERE offer=?', id);
      for (const p of all('SELECT id, offers FROM users')) run('UPDATE users SET offers=? WHERE id=?', JSON.stringify(JSON.parse(p.offers).filter((o) => o !== id)), p.id);
    }
    bump();
  });
  return { version: version() };
}

// ---------- requests ----------
const open = { // no sign-in needed
  async login(b, req, res) {
    const email = text(b.email, 200).toLowerCase(), pw = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
    const ip = (process.env.TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',').at(-1).trim()) || req.socket.remoteAddress, key = `${email}|${ip}`;
    countTry(key);
    const u = one('SELECT * FROM users WHERE email=?', email);
    need(await checkPassword(pw, u?.password), 'That email and password don’t match.', 401);
    tries.delete(key); startSession(req, res, u.id); return {};
  },
  invited(b) { const u = invited(b.token); need(u, 'This link has expired or was already used. Ask for a new one.', 404); return { name: u.name, email: u.email }; },
  async join(b, req, res) {
    need(invited(b.token), 'This link has expired or was already used. Ask for a new one.', 404);
    const hash = await hashPassword(newPassword(b.password));
    const u = transaction(() => {
      const x = invited(b.token); need(x, 'This link was already used.', 404); // checked again, so a link works once
      run('UPDATE users SET password=? WHERE id=?', hash, x.id); run('DELETE FROM invites WHERE user=?', x.id); run('DELETE FROM sessions WHERE user=?', x.id);
      return x;
    });
    startSession(req, res, u.id); return {};
  },
  logout(b, req, res) { run('DELETE FROM sessions WHERE hash=?', sha(tokenOf(req))); setCookie(req, res, '', 0); return {}; },
};
const signedIn = {
  data(b, req, res, u) {
    const v = version();
    if (b.version === v) return { version: v };
    const items = all('SELECT kind, id, offer, value FROM items ORDER BY rowid').filter((r) => maySee(u, r.offer)).map((r) => [r.kind, r.id, JSON.parse(r.value)]);
    return { version: v, user: { name: u.name, email: u.email, owner: u.owner }, items };
  },
  save(b, req, res, u) { return change(u, b); },
  async password(b, req, res, u) {
    countTry('pw|' + u.id);
    need(await checkPassword(String(b.current || '').slice(0, 200), u.password), 'Your current password isn’t right.', 403);
    const hash = await hashPassword(newPassword(b.next));
    tries.delete('pw|' + u.id);
    run('UPDATE users SET password=? WHERE id=?', hash, u.id); run('DELETE FROM sessions WHERE user=?', u.id);
    startSession(req, res, u.id); return {};
  },
};
const clientIds = (v) => { need(Array.isArray(v) && v.every((x) => typeof x === 'string'), 'Bad request.'); return JSON.stringify(v.filter((id) => one("SELECT 1 FROM items WHERE kind='clients' AND id=?", id))); };
const member = (id) => { const u = one('SELECT * FROM users WHERE id=?', text(id, 100)); need(u, 'That person was already removed.', 404); need(u.role !== 'owner', 'The king admin can’t be changed here.'); return u; };
const ownerOnly = {
  people() { return { people: all("SELECT id, name, email, role, offers, password IS NOT NULL AS joined FROM users ORDER BY role='owner' DESC, name").map((p) => ({ ...p, offers: JSON.parse(p.offers) })) }; },
  invite(b) {
    const name = text(b.name, 60), email = text(b.email, 200).toLowerCase(), id = crypto.randomUUID(), offers = clientIds(b.offers);
    need(name, 'Add their name.'); need(isEmail(email), 'Enter a valid email address.');
    need(!one('SELECT 1 FROM users WHERE email=?', email), 'That person is already on the list.');
    run('INSERT INTO users VALUES(?,?,?,?,?,NULL)', id, email, name, 'member', offers);
    return { link: inviteLink(id) };
  },
  link(b) { return { link: inviteLink(member(b.id).id) }; },
  access(b) { run('UPDATE users SET offers=? WHERE id=?', clientIds(b.offers), member(b.id).id); bump(); return {}; },
  remove(b) { run('DELETE FROM users WHERE id=?', member(b.id).id); return {}; },
};

const PUBLIC = { '/login': 'login.html', '/login.js': 'login.js', '/theme.js': 'theme.js', '/styles.css': 'styles.css', '/assets/logo-icon.png': 'assets/logo-icon.png' };
const PRIVATE = { '/': 'index.html', ...Object.fromEntries(['config', 'calc', 'metrics', 'app', 'client', 'funnel', 'people'].map((n) => [`/${n}.js`, `${n}.js`])) };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
const read = (req, max) => new Promise((done, fail) => {
  const parts = []; let size = 0;
  req.on('data', (d) => { size += d.length; if (size > max) { fail(new Stop(413, 'That is too large to save.')); req.resume(); req.removeAllListeners('data'); } else parts.push(d); });
  req.on('end', () => done(Buffer.concat(parts).toString())); req.on('error', fail);
});

const server = http.createServer(async (req, res) => {
  const reply = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Cache-Control', 'no-store');
  try {
    const url = req.url.split('?')[0], user = userOf(req);
    if (url.startsWith('/api/')) {
      const name = url.slice(5);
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
    res.end(req.method === 'HEAD' ? '' : fs.readFileSync(path.join(__dirname, name)));
  } catch (e) {
    if (!(e instanceof Stop)) console.error(e);
    if (!res.headersSent) reply(e.status || 500, { error: e instanceof Stop ? e.message : 'Something went wrong. Nothing was saved.' });
  }
});

(async () => {
  if (!one("SELECT 1 FROM users WHERE role='owner'")) {
    const { OWNER_EMAIL = '', OWNER_PASSWORD = '', OWNER_NAME = 'Admin' } = process.env;
    if (!isEmail(OWNER_EMAIL) || OWNER_PASSWORD.length < 10) { console.error('First start: set OWNER_NAME, OWNER_EMAIL and OWNER_PASSWORD (10 characters or more) to create the king admin.'); process.exit(1); }
    run('INSERT INTO users VALUES(?,?,?,?,?,?)', crypto.randomUUID(), OWNER_EMAIL.trim().toLowerCase(), OWNER_NAME, 'owner', '[]', await hashPassword(OWNER_PASSWORD));
    const first = { id: 'investors-blueprint', name: 'Investors Blueprint', team: [{ name: 'Ben', role: 'closer' }, { name: 'Alonzo', role: 'setter' }] };
    run('INSERT OR IGNORE INTO items VALUES(?,?,?,?)', 'clients', first.id, first.id, JSON.stringify(first));
    console.log('King admin created.');
  }
  server.listen(process.env.PORT || 4100, process.env.HOST || '127.0.0.1', () => console.log(`Portal running at http://localhost:${server.address().port}`));
})();
