import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
// من غير LIVE_INTERVAL_MINUTES=0: السحب شغال زي على سيرفره
const { srv, base } = await startServer(db.url, 4803, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
const ck = him.cookie().split(';')[0];
const [n, v] = [ck.slice(0, ck.indexOf('=')), ck.slice(ck.indexOf('=') + 1)];
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 160000);
const p = await br.newPage();
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await p.setCookie({ name: n, value: v, url: base });
await new Promise((r) => setTimeout(r, 14000));      // السحب بيبدأ بعد ٥ ثواني
await p.goto(base + '/#/today', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 2500));
await p.evaluate(() => { const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.includes('دلوقتي')); if (h) h.scrollIntoView({ block: 'start' }); });
await new Promise((r) => setTimeout(r, 500));
await p.screenshot({ path: '/downloads/mh-shots/today-live.png', fullPage: false });
const live = await him('GET', '/api/live').body;
console.log('LIVE', JSON.stringify(live).slice(0, 600));
// البحث تاني: مفيش تكرار
const w = (await him('GET', '/api/meals/web?q=' + encodeURIComponent('فراخ وبطاطس'))).body;
console.log('WEB', JSON.stringify(w.items.map((x) => x.title)), 'hidden', w.hidden_dupes);
clearTimeout(guard);
await br.close(); srv.kill(); await db.drop();
