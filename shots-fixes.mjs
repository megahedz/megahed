import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4802, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
const ck = him.cookie().split(';')[0];
const [n, v] = [ck.slice(0, ck.indexOf('=')), ck.slice(ck.indexOf('=') + 1)];
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 170000);

async function page(theme) {
  const p = await br.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch {} }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name: n, value: v, url: base });
  return p;
}

for (const theme of ['light', 'dark']) {
  const p = await page(theme);
  await p.goto(base + '/#/today', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2500));
  await p.evaluate(() => { const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.includes('روح على طول')); if (h) h.scrollIntoView({ block: 'start' }); });
  await new Promise((r) => setTimeout(r, 600));
  await p.screenshot({ path: `/downloads/mh-shots/quick-${theme}.png`, fullPage: false });
  await p.close();
}

for (const theme of ['light', 'dark']) {
  const p = await page(theme);
  await p.goto(base + '/#/meals', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2200));
  // افتح أول مربع وجبة واكتب اللي هو كتبه
  await p.evaluate(() => { const b = document.querySelector('[data-slot], .slotbox, .mealbox, .mday button'); if (b) b.click(); });
  await new Promise((r) => setTimeout(r, 800));
  const typed = await p.evaluate(() => {
    const inp = document.querySelector('input[name=q]');
    if (!inp) return false;
    inp.focus();
    inp.value = 'فراخ وبطاطس';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  });
  if (!typed) { console.log('no input found on', theme); await p.screenshot({ path: `/downloads/mh-shots/meals-open-${theme}.png` }); await p.close(); continue; }
  await new Promise((r) => setTimeout(r, 1200));
  await p.screenshot({ path: `/downloads/mh-shots/meals-search-${theme}.png`, fullPage: false });
  await new Promise((r) => setTimeout(r, 9000));   // النت بياخد وقت
  await p.screenshot({ path: `/downloads/mh-shots/meals-search-web-${theme}.png`, fullPage: false });
  const st = await p.evaluate(() => ({
    res: (document.querySelector('#res') || {}).textContent?.slice(0, 400),
    busy: !!document.querySelector('#find.busy'),
  }));
  console.log(theme, JSON.stringify(st));
  await p.close();
}
clearTimeout(guard);
await br.close(); srv.kill(); await db.drop();
console.log('done');
