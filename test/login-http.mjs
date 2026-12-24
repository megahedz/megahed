// Signing in from a plain-http origin that is NOT localhost: exactly his phone on the home network,
// with the server running the way his server runs it (NODE_ENV=production). A Secure cookie here is
// silently dropped by the browser, so this test is the one that would have caught the login failure.
import os from 'node:os';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer } from './lib.mjs';

const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
if (!lan) { console.log('skip: no non-loopback address here'); process.exit(0); }
const db = await scratchDb();
const port = 3900 + Math.floor(Math.random() * 90);
const { srv } = await startServer(db.url, port, { NODE_ENV: 'production', ALLOW_LOCAL_DB: '1' });
const origin = `http://${lan.address}:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox'] });
try {
  const page = await (await browser.defaultBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  await page.goto(origin, { waitUntil: 'networkidle0' });
  await page.type('[name=code]', 'setup-secret-1'); await page.type('[name=name]', 'محمد');
  await page.type('[name=email]', 'him@example.com'); await page.type('[name=password]', 'password-123');
  await page.click('button[type=submit]'); await sleep(1200);

  const cdp = await page.createCDPSession();
  const { cookies } = await cdp.send('Network.getCookies', { urls: [origin] });
  assert.ok(cookies.some((c) => c.name === 'mh' && c.secure === false), 'the browser keeps the session cookie on the http origin');
  assert.equal(await page.evaluate(() => (document.getElementById('err') || {}).textContent || ''), '', 'no error under the form');
  assert.equal(await page.evaluate(() => location.hash), '#/today', 'and signing in lands on الرئيسية, not back on the form');

  // and it survives a reload, i.e. the cookie is really stored rather than held in memory
  await page.reload({ waitUntil: 'networkidle0' }); await sleep(900);
  assert.equal(await page.evaluate(() => location.hash), '#/today', 'a reload keeps him signed in');
  console.log('ok signing in over the plain-http home address keeps the session, and it survives a reload');
} finally { await browser.close(); srv.kill(); await db.drop(); }
