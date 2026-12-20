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
  // للتصدير: بيرجع الرد زي ما هو عشان الملفات (xlsx/pdf) تتقري بايتات
  f.raw = (url) => fetch(base + url, { headers: { cookie: ck } });
  return f;
}

// the fake Nextcloud lives on its own so a test can use it without a database
