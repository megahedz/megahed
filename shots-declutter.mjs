// Screenshots for the declutter round (§3.1 banner, §3.2 docs fold, §3.3 notifications fold, §3.5 ⋯ menu).
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from '/downloads/repo/test/lib.mjs';

const OUT = '/downloads/mh-ui2';
fs.mkdirSync(OUT, { recursive: true });
const db = await scratchDb();
const port = 3985 + Math.floor(Math.random() * 9);
const { srv, base } = await startServer(db.url, port, {
  LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0',
  DOCS_DIR: '/tmp/mh-docs-shots',
});
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  // بيانات كفاية عشان الشاشات تبان حقيقية: فاتورة، وعربية بحاجة بتتغير
  await him('POST', '/api/bills', { title: 'كهرباء البيت', category: 'كهرباء', expected: 45000, due_day: 12, recurrence: 'monthly', every_months: 3, remind_days: 2, to_expense: false, private: false });
  const v = await him('POST', '/api/car/vehicles', { name: 'النترا', km: 85000, plate: 'أ ب ج 123' });
  const vid = v.body.id;
  if (!vid) { console.log('car seed failed', JSON.stringify(v.body)); }
  await him('POST', `/api/car/vehicles/${vid}/items`, { kind: 'زيت', title: 'زيت الموتور', interval_km: 5000, last_km: 82000 });

  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.error('PAGE ERROR', e.message));
  await p.setViewport({ width: 393, height: 873, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  const stable = () => p.evaluate(() => new Promise((res) => {
    const app = document.getElementById('app'); let t = 0;
    const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(done, 150); });
    function done() { mo.disconnect(); res(); } mo.observe(app, { childList: true, subtree: true }); t = setTimeout(done, 150);
  }));
  const nav = async (h) => {
    await p.evaluate((x) => { if (location.hash === x) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = x; }, h);
    await p.waitForNetworkIdle({ idleTime: 250, timeout: 8000 }).catch(() => {});
    await stable(); await sleep(300); await p.evaluate(() => window.scrollTo(0, 0));
  };
  await p.goto(base + '#/today', { waitUntil: 'networkidle0' });
  await p.evaluate(() => localStorage.setItem('mh-theme', 'light'));
  await p.reload({ waitUntil: 'networkidle0' });
  await p.waitForNetworkIdle({ idleTime: 500, timeout: 20000 }).catch(() => {});
  await stable(); await sleep(400);

  for (const [hash, name] of [['#/bills', 'bills'], ['#/docs', 'docs'], ['#/account', 'account'], ['#/car', 'car']]) {
    await nav(hash);
    await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
    await p.screenshot({ path: `${OUT}/${name}-full.png`, fullPage: true });
    console.log('shot', name, (await p.evaluate(() => document.body.innerText)).slice(0, 160).replace(/\n+/g, ' | '));
  }
  // منيو السطر: نفس الزرار في الفواتير والعربية
  for (const [hash, name] of [['#/bills', 'bills-menu'], ['#/car', 'car-menu']]) {
    await nav(hash);
    const more = await p.$('[data-menu]');
    if (!more) { console.log('NO MENU BUTTON on', name); continue; }
    await more.click();
    await sleep(500);
    await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
    console.log('shot', name, (await p.evaluate(() => document.getElementById('sheetwrap').innerText)).slice(0, 120).replace(/\n+/g, ' | '));
    await p.evaluate(() => document.getElementById('sheetwrap').click());
    await sleep(400);
  }
  // الفولد: دوكس مقفول، وبعد الضغط
  await nav('#/docs');
  const sum = await p.$('#keyfold > summary');
  if (sum) { await sum.click(); await sleep(400); await p.screenshot({ path: `${OUT}/docs-keyopen.png`, fullPage: false }); console.log('shot docs-keyopen'); }
  else console.log('NO keyfold on docs');
  await nav('#/account');
  const fsum = await p.$('details.fold > summary');
  if (fsum) { await fsum.click(); await sleep(500); await p.screenshot({ path: `${OUT}/account-open.png`, fullPage: true }); console.log('shot account-open'); }
  else console.log('NO fold on account');
  await browser.close();
} finally { srv.kill(); await db.drop(); }
