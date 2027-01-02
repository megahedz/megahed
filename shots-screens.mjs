// لقطات شاشات: node shots-screens.mjs <tag> [light|dark]
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from '/downloads/repo/test/lib.mjs';

const TAG = process.argv[2] || 'after';
const THEME = process.argv[3] || 'light';
const OUT = '/downloads/mh-ui3';
fs.mkdirSync(OUT, { recursive: true });
const db = await scratchDb();
const port = 3971 + Math.floor(Math.random() * 9);
const { srv, base } = await startServer(db.url, port, {
  LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0',
  DOCS_DIR: '/tmp/mh-docs-shots',
});
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  await him('POST', '/api/bills', { title: 'كهرباء البيت', category: 'كهرباء', expected: 45000, due_day: 12, recurrence: 'monthly', every_months: 3, remind_days: 2, to_expense: false, private: false });
  const v = await him('POST', '/api/car/vehicles', { name: 'النترا', km: 85000, plate: 'أ ب ج 123' });
  if (v.body && v.body.id) await him('POST', `/api/car/vehicles/${v.body.id}/items`, { kind: 'زيت', title: 'زيت الموتور', interval_km: 5000, last_km: 82000 });
  await him('PUT', '/api/prefs', { key: 'salary', value: 1200000 }).catch(() => {});

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
  await p.setViewport({ width: 393, height: 873, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: THEME }]);
  const stable = () => p.evaluate(() => new Promise((res) => {
    const app = document.getElementById('app'); let t = 0;
    const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(done, 150); });
    function done() { mo.disconnect(); res(); } mo.observe(app, { childList: true, subtree: true }); t = setTimeout(done, 150);
  }));
  await p.goto(base + '#/today', { waitUntil: 'networkidle0' });
  await p.evaluate((t) => localStorage.setItem('mh-theme', t), THEME);
  await p.reload({ waitUntil: 'networkidle0' });
  await p.waitForNetworkIdle({ idleTime: 500, timeout: 20000 }).catch(() => {});
  await stable(); await sleep(500);
  const screens = (process.argv[4] || 'today,habits,wants,money,bills,docs,rotations,car,meals,reports,prayer,news,media,chat,account,server').split(',');
  for (const s of screens) {
    await p.evaluate((h) => { if (location.hash === h) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; }, '#/' + s);
    await p.waitForNetworkIdle({ idleTime: 300, timeout: 9000 }).catch(() => {});
    await stable(); await sleep(350);
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.screenshot({ path: `${OUT}/${TAG}-${s}-${THEME}.png` });
    const bad = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, err: document.body.innerText.includes('undefined') }));
    console.log(s, JSON.stringify(bad));
  }
  await browser.close();
} finally { srv.kill(); await db.drop(); }
