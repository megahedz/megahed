import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';
const OUT = '/downloads/mh-shots/money-sep';
fs.mkdirSync(OUT, { recursive: true });
const db = await scratchDb();
const { srv, base } = await startServer(db.url, 3921, { LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0' });
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  // جمعية حقيقية عشان رقمها يبان في الشاشة من نفس مصدر التاب
  await him('POST', '/api/rotations', { name: 'جمعية الشغل', share: '1750', participants: 6, slots: [3], start_date: '2026-10-01' });
  const plan = (await him('GET', '/api/plan')).body;
  console.log('sections:', plan.sections.map((s) => s.key + ':' + s.label + '=' + s.total).join(' | '));
  console.log('rotations:', JSON.stringify(plan.rotations), 'total:', plan.total, 'net:', plan.net);
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  for (const theme of ['light', 'dark']) {
    await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    await p.goto(base + '#/money', { waitUntil: 'networkidle0' });
    await p.evaluate((t) => localStorage.setItem('mh-theme', t), theme);
    await p.reload({ waitUntil: 'networkidle0' });
    await p.waitForNetworkIdle({ idleTime: 500, timeout: 20000 }).catch(() => {});
    await sleep(900);
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.screenshot({ path: `${OUT}/money-top-${theme}.png`, fullPage: false });
    // ننزل على كارت الكريديت والجمعية
    await p.evaluate(() => { const el = [...document.querySelectorAll('section.card h2')].find((h) => h.textContent.includes('الكريديت')); if (el) el.scrollIntoView({ block: 'start' }); });
    await sleep(500);
    await p.screenshot({ path: `${OUT}/money-credit-${theme}.png`, fullPage: false });
    const txt = await p.evaluate(() => [...document.querySelectorAll('section.card')].map((s) => s.querySelector('h2')?.textContent + ' → ' + s.querySelector('.total b')?.textContent).join(' | '));
    console.log(theme, txt);
  }
  // الدرج: الاسم الجديد
  await p.goto(base + '#/today', { waitUntil: 'networkidle0' }); await sleep(700);
  await p.click('#menu'); await sleep(500);
  const drawer = await p.evaluate(() => [...document.querySelectorAll('.drow')].map((r) => r.textContent.trim()).join(','));
  console.log('drawer:', drawer);
  await p.screenshot({ path: `${OUT}/drawer.png`, fullPage: false });
  await browser.close();
} finally { srv.kill(); await db.drop(); }
