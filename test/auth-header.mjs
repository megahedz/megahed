// The session without the app's own login cookie at all: the phone keeps a device token in its own
// preferences and the shell plants it into the WebView at every launch, so a WebView that forgets
// its cookie jar does not sign anyone out. This is that exact path, in a real browser, on a
// plain-http origin that is not localhost.
import os from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './lib.mjs';

const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
if (!lan) { console.log('skip: no non-loopback address here'); process.exit(0); }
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
  assert.ok(token, 'the phone holds a token of its own');

  // a brand new browser, no login cookie, only what the shell plants from its preferences
  const page = await (await browser.defaultBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  const cdp = await page.createCDPSession();
  await cdp.send('Network.enable');
  await cdp.send('Network.setCookie', { name: 'mh_device', value: token, domain: lan.address, path: '/', expires: Math.floor(Date.now() / 1000) + 31536000 });
  await page.goto(origin, { waitUntil: 'networkidle0' }); await sleep(900);

  const { cookies } = await cdp.send('Network.getCookies', { urls: [origin] });
  assert.equal(cookies.filter((c) => c.name === 'mh').length, 0, 'there is no login cookie in this browser at all');
  const shown = await page.evaluate(() => document.body.innerText);
  assert.ok(shown.includes('الباقي من مصروف البيت'), 'and the app still opens signed in, on the phone token alone');
  assert.ok(!shown.includes('عندي كود دعوة'), 'no login form is shown');

  // the token is a credential, not a back door: a wrong one gets nothing
  const other = await (await browser.defaultBrowserContext()).newPage();
  const cdp2 = await other.createCDPSession();
  await cdp2.send('Network.enable');
  await cdp2.send('Network.setCookie', { name: 'mh_device', value: 'not-a-real-token', domain: lan.address, path: '/' });
  await other.goto(origin, { waitUntil: 'networkidle0' }); await sleep(700);
  assert.ok((await other.evaluate(() => document.body.innerText)).includes('عندي كود دعوة'), 'a made-up token shows the login form');
  console.log('ok with no login cookie at all, the phone token alone opens the app, and a wrong token does not');
} finally { await browser.close(); srv.kill(); await db.drop(); }
