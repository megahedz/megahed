import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4798, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', N8N_MONITOR_URL: '', N8N_MONITOR_TOKEN: '' });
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
  await p.goto(base + '/#/server', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2000));
  await p.screenshot({ path: `/downloads/mh-shots/server-${theme}.png`, fullPage: false });
  await p.evaluate(() => window.scrollTo(0, 900));
  await new Promise((r) => setTimeout(r, 500));
  await p.screenshot({ path: `/downloads/mh-shots/server-${theme}-mid.png`, fullPage: false });
  await p.evaluate(() => window.scrollTo(0, 1800));
  await new Promise((r) => setTimeout(r, 500));
  await p.screenshot({ path: `/downloads/mh-shots/server-${theme}-low.png`, fullPage: false });
  if (theme === 'light') {
    await p.evaluate(() => document.getElementById('monsetup')?.click());
    await new Promise((r) => setTimeout(r, 1200));
    await p.screenshot({ path: '/downloads/mh-shots/server-monsetup.png', fullPage: false });
  }
  await p.close();
}
clearTimeout(guard);
await br.close(); srv.kill(); await db.drop();
console.log('done');
