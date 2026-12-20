import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4793, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
const inv = (await him('POST', '/api/invite')).body.code;
await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'Her-home-2026' });

await him('POST', '/api/coffee/request', { drink: 'coffee' });
for (const [drink, set] of [['coffee', 2], ['tea', 1], ['espresso', 1], ['macchiato', 1]]) {
  await him('POST', '/api/coffee/drink', { drink, set });
}
console.log('coffee', JSON.stringify((await him('GET', '/api/today')).body.coffee?.mg));

const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 80000);
const shot = async (who, pathName, hash, theme, sel) => {
  const c = who.cookie().split(';')[0];
  const [n, v] = [c.slice(0, c.indexOf('=')), c.slice(c.indexOf('=') + 1)];
  const p = await b.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch {} }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name: n, value: v, url: base });
  await p.goto(base + hash, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1800));
  if (sel) {
    const el = await p.$(sel);
    if (el) { await el.screenshot({ path: `/downloads/mh-shots/${pathName}.png` }); await p.close(); return; }
  }
  await p.screenshot({ path: `/downloads/mh-shots/${pathName}.png`, fullPage: false });
  await p.close();
};
for (const theme of ['light', 'dark']) await shot(him, `coffee-${theme}`, '/#/', theme, '.coffeecard2');
await shot(her, 'coffee-her-chat', '/#/chat', 'dark', null);
clearTimeout(guard);
await b.close(); srv.kill(); await db.drop();
console.log('done');
