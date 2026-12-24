// The shell's own way in: at launch it POSTs the phone's token to /auth/device as a form, the server
// sets the session cookie and redirects to the app root. No hand-written cookies, no JS injection.
import os from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './lib.mjs';

const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
if (!lan) { console.log('skip: no non-loopback address here'); process.exit(0); }
const db = await scratchDb();
const port = 3960 + Math.floor(Math.random() * 30);
const { srv } = await startServer(db.url, port, { NODE_ENV: 'production', ALLOW_LOCAL_DB: '1' });
const origin = `http://${lan.address}:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox'] });
try {
  const phone = client(origin);
  await phone('POST', '/api/setup', { code: 'setup-secret-1', name: 'محمد', email: 'him@example.com', password: 'password-123' });
  const token = (await phone('POST', '/api/device/token')).body.token;

  // only the hash is kept, so a copy of the database cannot be replayed
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: db.url, ssl: false }); await c.connect();
  const row = (await c.query('SELECT token, token_hash FROM device_tokens')).rows[0];
  assert.ok(row.token && row.token !== token && /^[0-9a-f]{64}$/.test(row.token), 'the stored value is a hash, not the token');
  await c.end();

  // a phone that has never signed in, with the token it kept: form post, then the app opens signed in
  const page = await (await browser.defaultBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  await page.goto(origin, { waitUntil: 'networkidle0' });        // login form first
  await page.evaluate((t) => {
    const f = document.createElement('form');
    f.method = 'POST'; f.action = '/auth/device';
    const i = document.createElement('input'); i.name = 'token'; i.value = t; f.appendChild(i);
    document.body.appendChild(f); f.submit();
  }, token);
  await page.waitForNavigation({ waitUntil: 'networkidle0' }).catch(() => {});
  await sleep(900);
  const shown = await page.evaluate(() => document.body.innerText);
  assert.ok(shown.includes('مصروفات شهرية'), 'the token post signs the phone in and lands on the app');
  assert.equal(await page.evaluate(() => location.pathname), '/', 'and it is the app root');

  // a wrong token lands on the app root too, but signed out: the app shows its own login
  const ctx2 = await (browser.createBrowserContext ? browser.createBrowserContext() : browser.createIncognitoBrowserContext());
  const other = await ctx2.newPage();
  await other.goto(origin, { waitUntil: 'networkidle0' });
  await other.evaluate(() => {
    const f = document.createElement('form');
    f.method = 'POST'; f.action = '/auth/device';
    const i = document.createElement('input'); i.name = 'token'; i.value = 'nonsense'; f.appendChild(i);
    document.body.appendChild(f); f.submit();
  });
  await other.waitForNavigation({ waitUntil: 'networkidle0' }).catch(() => {}); await sleep(600);
  assert.ok((await other.evaluate(() => document.body.innerText)).includes('عندي كود دعوة'), 'a wrong token gets the login form, not an error');

  // a form login from someone already signed in goes straight to the app
  const r = await fetch(origin + '/api/login', { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: phone.cookie() },
    body: 'email=him%40example.com&password=password-123' });
  assert.equal(r.status, 302, 'a form login answers with a redirect');
  assert.equal(r.headers.get('location'), '/', 'to the app root');
  console.log('ok the token is stored hashed, the form post signs the phone in and lands on the app, and a stale login form does not');
} finally { await browser.close(); srv.kill(); await db.drop(); }
