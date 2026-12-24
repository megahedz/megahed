import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const db = await scratchDb();
const { srv, base } = await startServer(db.url, 8227, {});
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', name: 'محمد', email: 'him@example.com', password: 'password-123' });
for (const [name, qty, unit, kind] of [['فراخ', '2', 'فرخة', 'protein'], ['لحمة', '1', 'كيلو', 'protein'], ['رز', '2', 'كيلو', 'carb'], ['بصل', '3', 'حبة', 'vegetable'], ['طماطم', '1', 'كيلو', 'vegetable']]) {
  await him('POST', '/api/fridge', { name, qty, unit, kind });
}
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox'] });
const p = await browser.newPage();
p.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 160)));
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
const [ckn, ...ckv] = him.cookie().split('=');
await p.setCookie({ name: ckn, value: ckv.join('='), url: base });
await p.goto(base + '/#/meals', { waitUntil: 'networkidle2' });
await sleep(1500);
await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.includes('ابدأ الاستوك')); if (b) b.click(); });
await sleep(900);
const rows = await p.evaluate(() => [...document.querySelectorAll('.mrrow')].map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
console.log('rows', JSON.stringify(rows));
const ov = await p.evaluate(() => { const r = document.querySelector('.mrrow'); if (!r) return null; const b = r.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), scrollW: r.scrollWidth }; });
console.log('row', JSON.stringify(ov));
await p.screenshot({ path: '/downloads/mh-shots/meals-restock2.png' });
await browser.close(); srv.kill(); await db.drop(); process.exit(0);
