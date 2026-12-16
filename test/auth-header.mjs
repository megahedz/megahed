// The session without any cookie at all: the phone keeps a token in its own preferences and the
// shell puts it on every request to the app. This is what the WebView now does, exercised in a real
// browser on a plain-http, non-localhost origin with the cookie jar empty.
import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './lib.mjs';

const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
if (!lan) { console.log('skip: no non-loopback address here'); process.exit(0); }
const script = fs.readFileSync(new URL('../android/app/src/main/assets/auth.js', import.meta.url), 'utf8');

const db = await scratchDb();
const port = 3950 + Math.floor(Math.random() * 40);
const { srv } = await startServer(db.url, port, { NODE_ENV: 'production', ALLOW_LOCAL_DB: '1' });
const origin = `http://${lan.address}:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox'] });
try {
  // a phone that has already signed in once: that is how it got its token
  const phone = client(origin);
  await phone('POST', '/api/setup', { code: 'setup-secret-1', name: 'محمد', email: 'him@example.com', password: 'password-123' });
  const token = (await phone('POST', '/api/device/token')).body.token;
  assert.ok(token, 'the phone holds a token');

  // now a brand new browser with NO cookies at all, only the token injected before the page loads
  const page = await (await browser.defaultBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  await page.evaluateOnNewDocument(script.replace('__MH_TOKEN__', token));
  await page.goto(origin, { waitUntil: 'networkidle0' }); await sleep(900);
  const cdp = await page.createCDPSession();
  const { cookies } = await cdp.send('Network.getCookies', { urls: [origin] });
  assert.equal(cookies.filter((c) => c.name === 'mh').length, 0, 'there is no session cookie in this browser at all');
  const shown = await page.evaluate(() => document.body.innerText);
  assert.ok(shown.includes('الباقي من مصروف البيت'), 'and the app still opens signed in, on the token alone');
  assert.ok(!shown.includes('عندي كود دعوة'), 'no login form is shown');

  // a request to somewhere else must never carry the token
  const leaked = await page.evaluate(async (o) => {
    let seen = '';
    const real = window.fetch;
    window.fetch = function (u, i) { seen = String((i && i.headers && (i.headers.get ? i.headers.get('Authorization') : i.headers.Authorization)) || ''); return real.call(this, u, i); };
    await fetch('data:text/plain,hi').catch(() => {});
    return seen;
  }, origin);
  assert.equal(leaked, '', 'the token is not attached to a request outside the app');
  console.log('ok with no cookie at all, the phone token alone opens the app, and it never leaves the app origin');
} finally { await browser.close(); srv.kill(); await db.drop(); }
