import http from 'node:http';
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, chownSync } from 'node:fs';
import { join, extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { WebSocketServer } from 'ws';
import { Tables } from './tables.js';
import { RuleError } from './game.js';

const PORT = +process.env.PORT || 8080;
const DATA = process.env.DATA_DIR || './data';
const PASSWORD = process.env.PASSWORD || '';
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;

// Started as root in Docker: take ownership of the data folder, then run as an ordinary user.
if (process.getuid?.() === 0 && process.env.PUID) {
  const uid = +process.env.PUID, gid = +(process.env.PGID || uid);
  mkdirSync(DATA, { recursive: true });
  for (const f of ['.', ...readdirSync(DATA)]) chownSync(join(DATA, f), uid, gid);
  process.setgroups([gid]); process.setgid(gid); process.setuid(uid);
}

const tables = new Tables(DATA);
try { await tables.load(); mkdirSync(DATA, { recursive: true }); }
catch (e) { console.error(`Can't use the data folder ${DATA}: ${e.message}\nCheck that the container's user can write to it.`); process.exit(1); }

/* ---- optional shared password ---- */
const keyFile = join(DATA, 'secret');
let secret;
try { secret = readFileSync(keyFile, 'utf8'); } catch { secret = randomBytes(32).toString('hex'); writeFileSync(keyFile, secret, { mode: 0o600 }); }
const sha = s => createHash('sha256').update(String(s)).digest();
const session = createHmac('sha256', secret).update('session:' + PASSWORD).digest('hex');
const allowed = req => !PASSWORD || (req.headers.cookie || '').split(/;\s*/).some(c => c.startsWith('twobam=') && timingSafeEqual(sha(c.slice(7)), sha(session)));
let tries = 0; setInterval(() => { tries = Math.max(0, tries - 5); }, 30_000).unref();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-ancestors 'self'" };
const cache = new Map();

const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { ...HEADERS, 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
async function body(req) {
  let n = 0; const parts = [];
  for await (const c of req) { n += c.length; if (n > 100_000) throw new RuleError('That is too large.'); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch { throw new RuleError("That request couldn't be read."); }
}

async function serveFile(req, res, path) {
  let rel; try { rel = normalize(decodeURIComponent(path)); } catch { return send(res, 400, { error: 'Bad address' }); }
  const file = join(PUBLIC, rel === sep ? 'index.html' : rel);
  if (!file.startsWith(PUBLIC)) return send(res, 404, { error: 'Not found' });
  let f = cache.get(file);
  if (!f) {
    try { if (!(await stat(file)).isFile()) throw 0; } catch { return send(res, 404, { error: 'Not found' }); }
    const raw = await readFile(file), type = TYPES[extname(file)] || 'application/octet-stream';
    f = { raw, type, etag: `"${createHash('sha1').update(raw).digest('hex').slice(0, 16)}"`, gz: /text|json|svg/.test(type) ? gzipSync(raw) : null };
    cache.set(file, f);
  }
  const h = { ...HEADERS, 'Content-Type': f.type, ETag: f.etag, Vary: 'Accept-Encoding', 'Cache-Control': /\.(woff2|png)$/.test(file) ? 'public, max-age=604800' : 'no-cache' };
  if (req.headers['if-none-match']?.includes(f.etag.slice(1, -1))) { res.writeHead(304, h); return res.end(); }
  const gz = f.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (gz) h['Content-Encoding'] = 'gzip';
  res.writeHead(200, h); res.end(req.method === 'HEAD' ? undefined : gz ? f.gz : f.raw);
}

const server = http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/healthz') return send(res, 200, { ok: true, version: VERSION });
    if (path === '/api/session') return send(res, 200, { ok: allowed(req), version: VERSION });
    if (path === '/api/login' && req.method === 'POST') {
      const b = await body(req);
      if (tries >= 20) return send(res, 429, { error: 'Too many tries. Wait a minute and try again.' });
      if (!PASSWORD || !timingSafeEqual(sha(b.password ?? ''), sha(PASSWORD))) { tries++; return send(res, 401, { error: "That password isn't right." }); }
      const https = req.headers['x-forwarded-proto'] === 'https';
      res.setHeader('Set-Cookie', `twobam=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${https ? '; Secure' : ''}`);
      return send(res, 200, { ok: true });
    }
    if (path === '/api/card') {
      if (!allowed(req)) return send(res, 401, { error: 'Sign in first.' });
      if (req.method === 'GET') return send(res, 200, tables.ownRaw || { name: 'My card', hands: [] });
      if (req.method === 'PUT') {
        if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Send JSON.' });
        try { await tables.saveOwn(await body(req)); } catch (e) { return send(res, 400, { error: e.message }); }
        return send(res, 200, tables.ownRaw);
      }
    }
    if (path.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Not allowed' });
    await serveFile(req, res, path);
  } catch (e) {
    if (!(e instanceof RuleError)) console.error(e);
    if (!res.headersSent) send(res, e instanceof RuleError ? 400 : 500, { error: e instanceof RuleError ? e.message : 'Something went wrong.' });
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
server.on('upgrade', (req, sock, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/ws' || !allowed(req)) { sock.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
  wss.handleUpgrade(req, sock, head, ws => wss.emit('connection', ws));
});
wss.on('connection', ws => {
  let token = null, table = null;
  ws.alive = true; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => {});
  const say = m => ws.send(JSON.stringify(m));
  const move = t => { if (table) tables.detach(table, token, ws); table = t; if (t) tables.attach(t, token, ws); };
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    try {
      if (m.type === 'hello') { if (/^[\w-]{16,64}$/.test(m.token || '')) token = m.token; return say({ type: 'ready' }); }
      if (!token) throw new RuleError('Reload the page and try again.');
      if (m.type === 'ping') return say({ type: 'pong' });
      if (m.type === 'create') { const t = tables.create(token, m.name, m.opts, !!m.start); move(t); if (m.start) tables.start(t); return; }
      if (m.type === 'join') return move(tables.join(m.code, token, m.name));
      if (m.type === 'leave') { const t = table; if (t) { table = null; tables.leave(t, token); } return say({ type: 'left' }); }
      if (m.type === 'away') return move(null);
      if (!table) throw new RuleError('Join a table first.');
      tables.act(table, token, m);
    } catch (e) {
      if (!(e instanceof RuleError)) console.error(e);
      say({ type: 'error', of: m.type, error: e instanceof RuleError ? e.message : 'Something went wrong.' });
      if (table) say(tables.view(table, table.seats.findIndex(s => s.token === token)));
    }
  });
  ws.on('close', () => { if (table) tables.detach(table, token, ws); });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 25_000).unref();

server.listen(PORT, () => console.log(`Two Bam ${VERSION} is listening on port ${PORT}${PASSWORD ? ' (password on)' : ''}`));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { tables.flush(); } catch (e) { console.error(e.message); } process.exit(0); });
