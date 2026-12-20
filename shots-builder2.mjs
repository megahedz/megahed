import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';
const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4810, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', RECIPES_BASE: 'http://127.0.0.1:1' });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
for (const it of [
  { name: 'فراخ', kind: 'protein', qty: 2, unit: 'فرخة' },
  { name: 'لحمة', kind: 'protein', qty: 1, unit: 'كيلو' },
  { name: 'بانيه', kind: 'protein', qty: 2, unit: 'كيلو' },
  { name: 'بطاطس', kind: 'veg_cook', qty: 2, unit: 'كيلو' },
]) await him('POST', '/api/fridge', it);
const ck = him.cookie().split(';')[0];
const [n, v] = [ck.slice(0, ck.indexOf('=')), ck.slice(ck.indexOf('=') + 1)];
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 150000);
const p = await br.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await p.setCookie({ name: n, value: v, url: base });
await p.goto(base + '/#/meals', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 2200));
await p.evaluate(() => document.querySelector('[data-slot="lunch"]').click());
await new Promise((r) => setTimeout(r, 900));
await p.screenshot({ path: '/downloads/mh-shots/builder2-cats.png' });
// افتح قسم البروتين واختار فراخ
await p.evaluate(() => { document.querySelector('[data-cat="protein"]').click(); });
await new Promise((r) => setTimeout(r, 400));
await p.evaluate(() => { const b = [...document.querySelectorAll('[data-o]')].find((x) => x.textContent.includes('فراخ')); if (b) b.click(); });
await new Promise((r) => setTimeout(r, 400));
await p.screenshot({ path: '/downloads/mh-shots/builder2-pick.png' });
// اختار خضار طبيخ: بطاطس
await p.evaluate(() => { document.querySelector('[data-cat="veg_cook"]').click(); });
await new Promise((r) => setTimeout(r, 300));
await p.evaluate(() => { const b = [...document.querySelectorAll('[data-o]')].find((x) => x.textContent.trim().startsWith('بطاطس')); if (b) b.click(); });
await new Promise((r) => setTimeout(r, 300));
// قلّل الكمية: نص كيلو
await p.evaluate(() => { const q = document.querySelector('[data-q="1"]'); if (q) { q.value = '0.5'; q.dispatchEvent(new Event('input', { bubbles: true })); } });
await new Promise((r) => setTimeout(r, 300));
await p.evaluate(() => document.getElementById('bsug').click());
await new Promise((r) => setTimeout(r, 4000));
await p.evaluate(() => { const b = document.querySelector('#bres'); if (b) b.scrollIntoView({ block: 'start' }); });
await new Promise((r) => setTimeout(r, 500));
await p.screenshot({ path: '/downloads/mh-shots/builder2-sug.png' });
console.log('ok', await p.evaluate(() => document.querySelector('#bres').textContent.slice(0, 120)));
clearTimeout(guard);
await br.close(); srv.kill(); await db.drop();
console.log('done');
