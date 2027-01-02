// تأكيد ملاحظتين من المدام/محمد: كارت «محتاج خطوة منك» بقى سطر واحد، وشرايط ورق البيت بتلتف على 320.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from '/downloads/repo/test/lib.mjs';

const OUT = '/downloads/mh-ui2';
fs.mkdirSync(OUT, { recursive: true });
const db = await scratchDb();
const port = 3991 + Math.floor(Math.random() * 8);
const { srv, base } = await startServer(db.url, port, {
  LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0',
  DOCS_DIR: '/tmp/mh-docs-shots',
});
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  for (const width of [320, 393]) {
    const p = await ctx.newPage();
    await p.setViewport({ width, height: 800, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true });
    await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    await p.goto(base + '#/bills', { waitUntil: 'networkidle0' });
    await p.evaluate(() => localStorage.setItem('mh-theme', 'light'));
    await p.reload({ waitUntil: 'networkidle0' });
    await p.waitForNetworkIdle({ idleTime: 400, timeout: 15000 }).catch(() => {});
    await sleep(600);
    await p.screenshot({ path: `${OUT}/bills-${width}.png` });
    const overflow = await p.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth }));
    console.log('bills', width, JSON.stringify(overflow));
    await p.evaluate(() => { location.hash = '#/docs'; });
    await p.waitForNetworkIdle({ idleTime: 400, timeout: 15000 }).catch(() => {});
    await sleep(700);
    await p.screenshot({ path: `${OUT}/docs-${width}.png` });
    const ov2 = await p.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth }));
    console.log('docs', width, JSON.stringify(ov2));
    await p.close();
  }
  await browser.close();
} finally { srv.kill(); await db.drop(); }
