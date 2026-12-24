// A git pull on the server has to show on the next launch. This is the regression test for the app
// keeping old screens: the service worker used to answer the page and app.js from its cache, so the
// phone kept running the old code until the worker itself happened to update.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 3420 + Math.floor(Math.random() * 40);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const appPath = new URL('../public/app.js', import.meta.url);
const original = fs.readFileSync(appPath);
let a = await startServer(db.url, port, {});
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox'] });
try {
  // headers: the page revalidates, the hashed assets are cacheable forever
  const page = await (await browser.defaultBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  const home = await fetch(a.base + '/');
  assert.match(home.headers.get('cache-control') || '', /no-cache/, 'the page itself always revalidates');
  assert.ok(home.headers.get('etag'), 'and carries an ETag so revalidating is cheap');
  const html = await home.text();
  const m = html.match(/src="\/app\.js\?v=([0-9a-f]+)"/);
  assert.ok(m, 'the page points at a hashed app.js');
  const asset = await fetch(a.base + '/app.js?v=' + m[1]);
  assert.match(asset.headers.get('cache-control') || '', /immutable/, 'a hashed asset can be cached forever');
  const again = await fetch(a.base + '/app.js?v=' + m[1], { headers: { 'If-None-Match': asset.headers.get('etag') } });
  assert.equal(again.status, 304, 'and revalidates with a 304 when it has not changed');
  console.log('ok the page revalidates, the assets carry a content hash and a 304');

  // now the deploy: sign in, let the worker install, then change app.js and restart the server
  const phone = client(a.base);
  await phone('POST', '/api/setup', { code: 'setup-secret-1', name: 'محمد', email: 'him@example.com', password: 'password-123' });
  await page.goto(a.base, { waitUntil: 'networkidle0' });
  await page.type('[name=email]', 'him@example.com'); await page.type('[name=password]', 'password-123');
  await page.click('button[type=submit]'); await sleep(900);
  await page.evaluate(() => navigator.serviceWorker.ready); await sleep(700);

  fs.writeFileSync(appPath, original + '\nwindow.__mhDeploy = "the new code";\n');
  a.srv.kill(); await sleep(400);
  a = await startServer(db.url, port, {});
  await page.reload({ waitUntil: 'domcontentloaded' });
  // the worker takes over on activation and the app reloads into it, so wait across navigations
  const ran = await page.waitForFunction(() => window.__mhDeploy === 'the new code', { timeout: 20000 })
    .then(() => true).catch(() => false);
  assert.ok(ran, 'after a deploy the next load runs the new code');
  console.log('ok a server-side change shows on the next launch, worker installed and all');
} finally {
  fs.writeFileSync(appPath, original);
  await browser.close(); a.srv.kill(); await db.drop();
}
