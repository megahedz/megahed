import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4801, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
const inv = (await him('POST', '/api/invite')).body.code;
const her = client(base);
await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'Her-home-2026' });
const cookie = him.cookie().split(';')[0];
const [n, v] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)];
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 80000);
for (const theme of ['light', 'dark']) {
  const p = await br.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch {} }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name: n, value: v, url: base });
  await p.goto(base + '/#/account', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2200));
  await p.screenshot({ path: `/downloads/mh-shots/account-${theme}.png`, fullPage: false });
  await p.evaluate(() => { const el = document.querySelector('#usersec'); if (el) el.scrollIntoView({ block: 'start' }); });
  await new Promise((r) => setTimeout(r, 700));
  await p.screenshot({ path: `/downloads/mh-shots/account-users-${theme}.png`, fullPage: false });
  await p.close();
}
// عضوية عادية: مفيش قسم حسابات
const p2 = await br.newPage();
await p2.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
const c2 = her.cookie().split(';')[0];
const [n2, v2] = [c2.slice(0, c2.indexOf('=')), c2.slice(c2.indexOf('=') + 1)];
await p2.setCookie({ name: n2, value: v2, url: base });
await p2.goto(base + '/#/account', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1800));
console.log('member sees usersec:', await p2.evaluate(() => !!document.querySelector('#usersec')));
await p2.screenshot({ path: '/downloads/mh-shots/account-member.png', fullPage: false });
clearTimeout(guard);
await br.close(); srv.kill(); await db.drop();
console.log('done');
