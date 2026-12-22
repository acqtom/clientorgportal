// Postgres. Online it uses the Supabase database connected in Vercel as STORAGE, else DATABASE_URL; on a computer, with no DATABASE_URL, it runs a small Postgres inside the app and keeps it in data/.
const path = require('node:path');
const { Stop } = require('./stop.js');
// Supabase signs its certificates itself, which pg rejects by default. This keeps the connection encrypted without checking the signer.
function address(raw) {
  if (!raw) return '';
  const u = new URL(raw);
  if (/\.supabase\.(com|co)$/.test(u.hostname)) { u.searchParams.set('sslmode', 'require'); u.searchParams.set('uselibpqcompat', 'true'); }
  return u.href;
}
// Supabase connected under the name STORAGE comes first: the Neon one (DATABASE_URL) ran out of its free allowance.
// That Supabase database also holds another app's tables, so the portal keeps its own in a schema named portal and never sees theirs.
// Its session connection (not the pooled one) keeps the schema setting for as long as the connection lasts.
const E = process.env, own = !!(E.STORAGE_POSTGRES_URL_NON_POOLING || E.STORAGE_POSTGRES_URL), PLACE = own ? 'portal' : '';
const url = address(E.STORAGE_POSTGRES_URL_NON_POOLING || E.STORAGE_POSTGRES_URL || E.DATABASE_URL || E.POSTGRES_URL);

const SCHEMA = [
  'SELECT pg_advisory_xact_lock(4100)', // two servers starting at once take turns
  ...(PLACE ? [`CREATE SCHEMA IF NOT EXISTS ${PLACE}`, `SET LOCAL search_path TO ${PLACE}`] : []),
  'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, offers TEXT NOT NULL, password TEXT)',
  'CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires BIGINT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires BIGINT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS tries(key TEXT PRIMARY KEY, n INTEGER NOT NULL, expires BIGINT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS items(seq BIGSERIAL, kind TEXT, id TEXT, offer TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(kind, id))',
  // Every saved record gets the next change number, and a deleted one leaves a note, so an open portal fetches only what changed (portal.js data).
  'CREATE SEQUENCE IF NOT EXISTS item_ver',
  'ALTER TABLE items ADD COLUMN IF NOT EXISTS ver BIGINT',
  'CREATE TABLE IF NOT EXISTS gone(kind TEXT, id TEXT, offer TEXT NOT NULL, ver BIGINT NOT NULL, PRIMARY KEY(kind, id))',
  `CREATE OR REPLACE FUNCTION item_ver() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $f$ BEGIN
    IF TG_OP = 'DELETE' THEN INSERT INTO gone VALUES(OLD.kind, OLD.id, OLD.offer, nextval('item_ver')) ON CONFLICT(kind, id) DO UPDATE SET offer=excluded.offer, ver=excluded.ver; RETURN OLD; END IF;
    NEW.ver := nextval('item_ver'); IF TG_OP = 'INSERT' THEN DELETE FROM gone WHERE kind=NEW.kind AND id=NEW.id; END IF; RETURN NEW;
  END $f$`,
  'CREATE OR REPLACE TRIGGER items_ver BEFORE INSERT OR UPDATE OR DELETE ON items FOR EACH ROW EXECUTE FUNCTION item_ver()',
  'UPDATE items SET ver=0 WHERE ver IS NULL', // records from before: the trigger numbers them
  'CREATE INDEX IF NOT EXISTS items_by_ver ON items(ver)',
  'CREATE TABLE IF NOT EXISTS hits(site TEXT, day TEXT, k TEXT, n INTEGER NOT NULL, PRIMARY KEY(site, day, k))', // what a custom page counted: see web/track.js
  'CREATE TABLE IF NOT EXISTS answers(offer TEXT, id TEXT, at BIGINT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(offer, id))', // form answers, for Lead DNA: see connections.js
  'CREATE TABLE IF NOT EXISTS meta(one BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (one), v INTEGER NOT NULL)',
  'INSERT INTO meta(v) VALUES(1) ON CONFLICT DO NOTHING',
  'ALTER TABLE meta ADD COLUMN IF NOT EXISTS owner TEXT',
  'ALTER TABLE meta ADD COLUMN IF NOT EXISTS imported BIGINT', // when the old database's data was copied in: see migrate.js // which OWNER_EMAIL and OWNER_PASSWORD the king admin was last given: see portal.js
  "CREATE TABLE IF NOT EXISTS connections(id TEXT PRIMARY KEY, offer TEXT NOT NULL, service TEXT NOT NULL, key TEXT NOT NULL, hint TEXT NOT NULL, state TEXT NOT NULL, ready BOOLEAN NOT NULL DEFAULT FALSE, error TEXT NOT NULL DEFAULT '', synced BIGINT NOT NULL DEFAULT 0, busy BIGINT NOT NULL DEFAULT 0, UNIQUE(offer, service))",
  "ALTER TABLE connections ADD COLUMN IF NOT EXISTS extra TEXT NOT NULL DEFAULT '{}'",
  'CREATE TABLE IF NOT EXISTS synced(offer TEXT, service TEXT, ref TEXT, value TEXT NOT NULL, PRIMARY KEY(offer, service, ref))', // what each service last sent: see records.js
  // Supabase also offers tables through a public web API. With this on and no policies, that API sees nothing. The portal owns the tables, so it still can.
  ...['users', 'invites', 'sessions', 'tries', 'items', 'meta', 'connections', 'synced', 'hits', 'answers', 'gone'].map((t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`),
];
const helpers = (query) => ({
  one: async (sql, ...a) => (await query(sql, a)).rows[0],
  all: async (sql, ...a) => (await query(sql, a)).rows,
  run: async (sql, ...a) => { await query(sql, a); },
});

// When every connection is taken, wait a moment and try again: they're given back within a second or two.
const BUSY = /max clients reached|EMAXCONN|too many clients|remaining connection slots/i;
async function full(go) { for (let i = 0; ; i++) { try { return await go(); } catch (e) { if (i >= 4 || !BUSY.test(e?.message || '')) throw e; await new Promise((r) => setTimeout(r, 400 * (i + 1))); } } }
async function connect() {
  if (url) {
    const { Pool } = require('pg');
    // Supabase lets 15 connections in at once. Each server copy gives its connections back a second after its last query,
    // and Vercel waits for that before pausing it, so paused copies don't hold any.
    const pool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 1000, connectionTimeoutMillis: 10000, ...(PLACE ? { options: `-c search_path=${PLACE}` } : {}) });
    if (process.env.VERCEL) require('@vercel/functions').attachDatabasePool(pool);
    if (PLACE) pool.on('connect', (c) => { c.query(`SET search_path TO ${PLACE}`).catch(() => {}); }); // in case the connection drops the startup setting
    pool.on('error', (e) => console.error('Database connection dropped:', e.message));
    return {
      ...helpers((sql, a) => full(() => pool.query(sql, a))),
      async transaction(fn) {
        const c = await full(() => pool.connect()); let broken;
        try { await c.query('BEGIN'); const r = await fn(helpers((sql, a) => c.query(sql, a))); await c.query('COMMIT'); return r; } catch (e) { await c.query('ROLLBACK').catch((x) => { broken = x; }); throw e; } finally { c.release(broken); }
      },
    };
  }
  if (process.env.VERCEL) throw new Stop(503, 'Setup isn’t finished: connect a Postgres database to this project in Vercel, then redeploy.');
  const name = '@electric-sql/pglite', { PGlite } = await import(name); // named this way so Vercel leaves it out
  const dir = process.env.DATA_DIR || path.join(__dirname, 'data');
  require('node:fs').mkdirSync(dir, { recursive: true, mode: 0o700 });
  const pg = await PGlite.create(path.join(dir, 'postgres'));
  return { ...helpers((sql, a) => pg.query(sql, a)), transaction: (fn) => pg.transaction((t) => fn(helpers((sql, a) => t.query(sql, a)))) };
}
let opening, db;
// A database that can't be reached or set up says why, in its own words: these carry no one's data.
const ready = () => (opening ??= connect().then(async (x) => { await x.transaction(async (q) => { for (const sql of SCHEMA) await q.run(sql); }); db = x; }).catch((e) => { opening = null; if (e instanceof Stop) throw e; console.error(e); throw new Stop(503, BUSY.test(e?.message || '') ? 'The database is busy right now. Try again in a minute.' : `The database isn’t working: ${String(e.message || e).slice(0, 300)}`); }));
// The database used before Supabase, if it is still connected: its data can be copied in once (migrate.js).
const oldUrl = own && (E.DATABASE_URL || E.POSTGRES_URL) ? E.DATABASE_URL || E.POSTGRES_URL : '';
module.exports = { oldUrl, address, ready, one: (...a) => db.one(...a), all: (...a) => db.all(...a), run: (...a) => db.run(...a), transaction: (fn) => db.transaction(fn) };
