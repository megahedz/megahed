// Shared test plumbing: a throwaway Postgres database, a real server process, a cookie-keeping client.
import { spawn } from 'node:child_process';
import http from 'node:http';
import pg from 'pg';

const ADMIN = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!ADMIN) throw new Error('TEST_DATABASE_URL (or DATABASE_URL) must point at a Postgres this test may create databases on');

export async function scratchDb() {
  const admin = new pg.Client({ connectionString: ADMIN, ssl: false });
  await admin.connect();
  const name = 'mh_test_' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  await admin.query(`CREATE DATABASE ${name}`);
  const u = new URL(ADMIN); u.pathname = '/' + name;
  return {
    name, url: u.toString(),
    async drop() { try { await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); } finally { await admin.end(); } },
  };
}

export async function startServer(dbUrl, port, env = {}) {
  const srv = spawn('node', ['--no-warnings', 'server.js'], {
    env: { ...process.env, PORT: String(port), DATABASE_URL: dbUrl, SETUP_CODE: 'setup-secret-1', SESSION_SECRET: 'x'.repeat(40), ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(base + '/healthz'); if (r.ok) return { srv, base }; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  srv.kill(); throw new Error('server did not come up');
}

export function client(base) {
  let ck = '';
  const f = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}), cookie: ck }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0];
    const text = await r.text();
    let json = {}; try { json = JSON.parse(text); } catch { json = { raw: text }; }
    return { status: r.status, body: json, text, headers: r.headers };
  };
  f.cookie = () => ck;
  return f;
}

// A stand-in for Nextcloud: enough WebDAV for the files screen to work end to end without a real server.
// It also refuses a wrong password, so the app's Basic auth is really exercised.
export async function fakeNextcloud({ user = 'home', pass = 'app-password-1' } = {}) {
  const files = new Map(); // path -> { data, mime } | { dir: true }
  const want = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
  const srv = http.createServer(async (req, res) => {
    if ((req.headers.authorization || '') !== want) { res.writeHead(401); return res.end('auth'); }
    const url = new URL(req.url, 'http://x');
    const prefix = `/remote.php/dav/files/${user}/`;
    if (!url.pathname.startsWith(prefix)) { res.writeHead(404); return res.end('not dav'); }
    const rel = decodeURIComponent(url.pathname.slice(prefix.length)).replace(/\/+$/, '');
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    if (req.method === 'MKCOL') { files.set(rel, { dir: true }); res.writeHead(201); return res.end(); }
    if (req.method === 'PUT') { files.set(rel, { data: body, mime: req.headers['content-type'] || 'application/octet-stream' }); res.writeHead(201); return res.end(); }
    if (req.method === 'GET') {
      const f = files.get(rel);
      if (!f || f.dir) { res.writeHead(404); return res.end('nope'); }
      res.writeHead(200, { 'Content-Type': f.mime, 'Content-Length': f.data.length }); return res.end(f.data);
    }
    if (req.method === 'DELETE') { files.delete(rel); res.writeHead(204); return res.end(); }
    if (req.method === 'PROPFIND') {
      const kids = [...files.entries()].filter(([k, v]) => !v.dir && k.startsWith(rel + '/') && !k.slice(rel.length + 1).includes('/'));
      const body = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${kids.map(([k, v]) => `<d:response><d:href>${encodeURI(k)}</d:href><d:propstat><d:prop><d:displayname>${k.split('/').pop()}</d:displayname><d:getcontentlength>${v.data.length}</d:getcontentlength><d:getcontenttype>${v.mime}</d:getcontenttype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`).join('')}</d:multistatus>`;
      res.writeHead(207, { 'Content-Type': 'application/xml' }); return res.end(body);
    }
    res.writeHead(405); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  return { url, user, pass, files, close: () => new Promise((r) => srv.close(r)) };
}
