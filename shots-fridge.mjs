import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4805, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
for (const it of [
  { name: 'فراخ', kind: 'protein', qty: 2, unit: 'فرخة' },
  { name: 'لحمة', kind: 'protein', qty: 1, unit: 'كيلو' },
  { name: 'بانيه', kind: 'protein', qty: 2, unit: 'كيلو' },
]) await him('POST', '/api/fridge', it);
const ck = him.cookie().split(';')[0];
const [n, v] = [ck.slice(0, ck.indexOf('=')), ck.slice(ck.indexOf('=') + 1)];
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 160000);
const page = async (theme) => {
  const p = await br.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch {} }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name: n, value: v, url: base });
  await p.goto(base + '/#/meals', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2200));
  return p;
};

for (const theme of ['light', 'dark']) {
  const p = await page(theme);
  await p.screenshot({ path: `/downloads/mh-shots/fridge-${theme}.png`, fullPage: false });
  // افتح غدا النهاردة
  await p.evaluate(() => { const b = document.querySelector('[data-slot="lunch"]'); if (b) b.click(); });
  await new Promise((r) => setTimeout(r, 900));
  await p.evaluate(() => {
    const chip = [...document.querySelectorAll('[data-p]')].find((x) => x.textContent.includes('فراخ'));
    if (chip) chip.click();
    const veg = [...document.querySelectorAll('[data-v]')].find((x) => x.textContent.includes('بطاطس'));
    if (veg) veg.click();
    const carb = [...document.querySelectorAll('[data-c]')].find((x) => x.textContent.includes('رز'));
    if (carb) carb.click();
  });
  await new Promise((r) => setTimeout(r, 500));
  await p.screenshot({ path: `/downloads/mh-shots/builder-${theme}.png`, fullPage: false });
  await p.evaluate(() => document.getElementById('bsug').click());
  await new Promise((r) => setTimeout(r, 5000));
  await p.evaluate(() => { const b = document.querySelector('#bres'); if (b) b.scrollIntoView({ block: 'start' }); });
  await new Promise((r) => setTimeout(r, 600));
  await p.screenshot({ path: `/downloads/mh-shots/builder-sug-${theme}.png`, fullPage: false });
  // افتح أول اقتراح: الوصفة في نفس الشيت
  await p.evaluate(() => { const b = document.querySelector('#bres [data-l]'); if (b) b.click(); });
  await new Promise((r) => setTimeout(r, 700));
  await p.evaluate(() => { const b = document.querySelector('#bres'); if (b) b.scrollIntoView({ block: 'start' }); });
  await new Promise((r) => setTimeout(r, 400));
  await p.screenshot({ path: `/downloads/mh-shots/builder-recipe-${theme}.png`, fullPage: false });
  console.log(theme, 'ok');
  await p.close();
}
clearTimeout(guard);
await br.close(); srv.kill(); await db.drop();
console.log('done');
