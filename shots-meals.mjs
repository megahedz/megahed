import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4797, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
const cookie = him.cookie().split(';')[0];
const [n, v] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)];
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 90000);
const open = async (theme) => {
  const p = await br.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch {} }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name: n, value: v, url: base });
  await p.goto(base + '/#/meals', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1600));
  return p;
};
for (const theme of ['light', 'dark']) {
  const p = await open(theme);
  const idx = theme === 'light' ? 0 : 1;
  await p.evaluate((i) => document.querySelectorAll('[data-day]')[i]?.click(), idx);
  await new Promise((r) => setTimeout(r, 900));
  const hasSheet = await p.evaluate(() => !!document.querySelector('.sheet input[name=q]'));
  if (!hasSheet) { console.log('sheet not open', theme); await p.screenshot({ path: `/downloads/mh-shots/meals-${theme}.png` }); await p.close(); continue; }
  await p.evaluate(() => { const i = document.querySelector('.sheet input[name=q]'); i.value = 'فراخ وبطاطس'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await new Promise((r) => setTimeout(r, 900));
  await p.evaluate(() => document.getElementById('find')?.click());
  await new Promise((r) => setTimeout(r, 2000));
  await p.screenshot({ path: `/downloads/mh-shots/meals-${theme}.png`, fullPage: false });
  await p.evaluate(() => document.querySelector('.sug')?.click());
  await new Promise((r) => setTimeout(r, 1500));
  await p.evaluate((i) => document.querySelectorAll('[data-day]')[i]?.click(), idx);
  await new Promise((r) => setTimeout(r, 1200));
  await p.screenshot({ path: `/downloads/mh-shots/meals-saved-${theme}.png`, fullPage: false });
  await p.close();
}
clearTimeout(guard);
await br.close(); srv.kill(); await db.drop();
console.log('done');
