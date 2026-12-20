import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4796, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', N8N_CONTROL_URL: '', N8N_CONTROL_TOKEN: '' });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
const cookie = him.cookie().split(';')[0];
const [n, v] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)];
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 70000);
for (const theme of ['light', 'dark']) {
  const p = await br.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch {} }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name: n, value: v, url: base });
  await p.goto(base + '/#/control', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1800));
  await p.screenshot({ path: `/downloads/mh-shots/control-${theme}.png`, fullPage: false });
  await p.close();
}
// شيت الإعداد
const p2 = await br.newPage();
await p2.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await p2.setCookie({ name: n, value: v, url: base });
await p2.goto(base + '/#/control', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1600));
await p2.evaluate(() => document.getElementById('ctlsetup')?.click());
await new Promise((r) => setTimeout(r, 1200));
await p2.screenshot({ path: '/downloads/mh-shots/control-setup.png', fullPage: false });
clearTimeout(guard);
await br.close(); srv.kill(); await db.drop();
console.log('done');
