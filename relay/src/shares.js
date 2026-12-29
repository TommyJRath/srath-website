// Shared drawings: the short links from the furniture drawing board (/tools/moebeltegner/, opened as /m/#<id>)
// and the architecture simulator (/tools/arkitektur/, opened as /a/#<id>). Both kinds are kept together and share the limits below.
//
//   POST /designs            { design }  -> { id, key }          saves a drawing; the key can delete it
//   GET  /designs/<id>                   -> { design, months }   opens it
//   POST /designs/<id>/delete { key }    -> { deleted: true }
//
// Stored: the drawing itself, its key, and the days it was made and last opened. No names, no IP addresses.
// A drawing nobody has opened for KEEP_DAYS is deleted. All drawings live in one Durable Object with SQLite
// storage (included in the Workers Free plan).
//
// The page cleans every drawing it opens (clean() in the furniture tool, normalise() in the simulator), so nothing in one can run as code there.

import { DurableObject } from 'cloudflare:workers';

const MONTHS = 6;
const KEEP_DAYS = 183;
const MAX_BODY = 300 * 1024;             // a big wall unit is well under 100 KB
const MAX_PARTS = 500;                   // the furniture tool's own limit
const MAX_NODES = 150;                   // the simulator's (LIMITS in its js/model.js)
const PER_ADDRESS = 20;                  // new links a day from one address (kept in memory only)
const PER_DAY = 1000;                    // new links a day from everyone together
const MAX_TOTAL = 2 * 1024 ** 3;         // stop at 2 GB; the free plan has 5 GB for everything in the account
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';   // no i, l, o, 0 or 1 to mix up

function json(data, status, cors) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors } });
}

function randomText(length) {
  let out = '';
  while (out.length < length) {
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < 248 && out.length < length) out += LETTERS[b % 31];   // 248 = 8 * 31, so every letter is as likely
    }
  }
  return out;
}

function today() { return Math.floor(Date.now() / 86400000); }

export async function handleShares(request, env, url) {
  const origin = request.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return new Response('Forbidden', { status: 403 });
  const cors = { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' };
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '86400' } });
  }

  const match = url.pathname.match(/^\/designs(?:\/([a-z2-9]{10})(\/delete)?)?$/);
  if (!match) return json({ error: 'not found' }, 404, cors);
  const [, id, del] = match;
  const store = env.SHARES.get(env.SHARES.idFromName('shares'));

  if (request.method === 'GET' && id && !del) {
    const text = await store.open(id);
    return text ? json({ design: JSON.parse(text), months: MONTHS }, 200, cors) : json({ error: 'gone' }, 404, cors);
  }
  if (request.method !== 'POST' || (id && !del)) return json({ error: 'method' }, 405, cors);

  if (Number(request.headers.get('content-length')) > MAX_BODY) return json({ error: 'too big' }, 413, cors);
  const raw = await request.text();
  if (raw.length > MAX_BODY) return json({ error: 'too big' }, 413, cors);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: 'bad json' }, 400, cors); }

  if (del) {
    const ok = typeof body?.key === 'string' && await store.remove(id, body.key);
    return ok ? json({ deleted: true }, 200, cors) : json({ error: 'gone' }, 404, cors);
  }

  const d = body?.design, list = (l, max) => Array.isArray(l) && l.length > 0 && l.length <= max;
  if (!d || typeof d !== 'object' || !(list(d.parts, MAX_PARTS) || (d.parts === undefined && list(d.nodes, MAX_NODES)))) return json({ error: 'not a design' }, 400, cors);
  const made = await store.save(JSON.stringify(d), request.headers.get('CF-Connecting-IP') || '');
  return made.error ? json(made, made.error === 'full' ? 507 : 429, cors) : json(made, 200, cors);
}

export class Shares extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS designs (id TEXT PRIMARY KEY, key TEXT NOT NULL, design TEXT NOT NULL, made INTEGER NOT NULL, opened INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS days (day INTEGER PRIMARY KEY, n INTEGER NOT NULL)');
    this.rates = new Map();   // address -> { day, count }; in memory only, never stored
  }

  async save(design, ip) {
    const day = today();
    if (this.rates.size > 5000) this.rates.clear();
    let r = this.rates.get(ip);
    if (!r || r.day !== day) { r = { day, count: 0 }; this.rates.set(ip, r); }
    if (++r.count > PER_ADDRESS) return { error: 'slow down' };
    const made = this.sql.exec('SELECT n FROM days WHERE day = ?', day).toArray()[0]?.n || 0;
    if (made >= PER_DAY) return { error: 'slow down' };
    if (this.sql.databaseSize > MAX_TOTAL) return { error: 'full' };

    const id = randomText(10), key = randomText(24);
    this.sql.exec('INSERT INTO designs (id, key, design, made, opened) VALUES (?, ?, ?, ?, ?)', id, key, design, day, day);
    this.sql.exec('INSERT INTO days (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1', day);
    if (await this.ctx.storage.getAlarm() === null) await this.ctx.storage.setAlarm(Date.now() + 86400000);
    return { id, key };
  }

  async open(id) {
    const row = this.sql.exec('SELECT design, opened FROM designs WHERE id = ?', id).toArray()[0];
    if (!row) return null;
    if (row.opened !== today()) this.sql.exec('UPDATE designs SET opened = ? WHERE id = ?', today(), id);
    return row.design;
  }

  async remove(id, key) {
    return this.sql.exec('DELETE FROM designs WHERE id = ? AND key = ? RETURNING id', id, key).toArray().length > 0;
  }

  // Once a day, as long as there are drawings: delete the ones nobody has opened for KEEP_DAYS.
  async alarm() {
    this.sweep(today());
    if (this.sql.exec('SELECT 1 FROM designs LIMIT 1').toArray().length) await this.ctx.storage.setAlarm(Date.now() + 86400000);
  }

  sweep(day) {
    this.sql.exec('DELETE FROM designs WHERE opened < ?', day - KEEP_DAYS);
    this.sql.exec('DELETE FROM days WHERE day < ?', day - 2);
  }
}
