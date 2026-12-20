import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4778, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
for (const [drink, set] of [['espresso', 2], ['macchiato', 1], ['tea', 3]]) {
  const r = await him('POST', '/api/coffee/drink', { drink, set });
  if (r.status !== 200) console.log('coffee fail', drink, r.status, JSON.stringify(r.body));
}
console.log('coffee now', JSON.stringify((await him('GET', '/api/home')).body.coffee));

const cookie = him.cookie().split(';')[0];
const [name, value] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)];
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
for (const theme of ['light', 'dark']) {
  const p = await b.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch {} }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name, value, domain: '127.0.0.1', path: '/' });
  await p.goto(base + '/#/', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2000));
  const el = await p.$('.coffeecard2');
  if (el) await el.screenshot({ path: `/downloads/mh-shots/coffee-${theme}.png` });
  else { await p.screenshot({ path: `/downloads/mh-shots/coffee-${theme}.png`, fullPage: false }); console.log('card not found'); }
  console.log('shot', theme);
  await p.close();
}
await b.close(); srv.kill(); await db.drop();
