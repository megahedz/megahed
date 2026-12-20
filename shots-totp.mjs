import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './test/lib.mjs';
import * as totp from './lib/totp.js';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4781, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
const PW = 'Home-megahed1';
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: PW });
const st = await him('POST', '/api/totp/start', { password: PW });
await him('POST', '/api/totp/enable', { code: totp.totp(st.body.secret) });

const cookie = him.cookie().split(';')[0];
const [cname, cvalue] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)];
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 85000);

// 1) شاشة الحساب: كارت التحقق بخطوتين
for (const theme of ['light', 'dark']) {
  const p = await b.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch {} }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name: cname, value: cvalue, url: base });
  await p.goto(base + '/#/account', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1500));
  const card = await p.evaluateHandle(() => [...document.querySelectorAll('.card')].find((c) => c.textContent.includes('التحقق بخطوتين')));
  if (card && card.asElement()) await card.asElement().screenshot({ path: `/downloads/mh-shots/totp-account-${theme}.png` });
  else { await p.screenshot({ path: `/downloads/mh-shots/totp-account-${theme}.png`, fullPage: false }); console.log('card missing'); }
  await p.close();
}

// 2) شاشة الدخول: خطوة الكود
const p = await b.newPage();
await p.evaluateOnNewDocument(() => { try { localStorage.setItem('mh-theme', 'dark'); } catch {} });
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await p.goto(base + '/', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));
await p.evaluate(([em, pw]) => {
  const f = document.getElementById('af');
  f.querySelector('input[name=email]').value = em;
  f.querySelector('input[name=password]').value = pw;
  f.dispatchEvent(new Event('submit', { cancelable: true }));
}, ['him@example.com', PW]);
await new Promise((r) => setTimeout(r, 2500));
await p.screenshot({ path: '/downloads/mh-shots/totp-login-step.png', fullPage: false });
console.log('login step done');

// 3) الـQR
const p2 = await b.newPage();
await p2.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await p2.setCookie({ name: cname, value: cvalue, url: base });
await p2.goto(base + '/#/account', { waitUntil: 'networkidle2' });
await new Promise((r) => setTimeout(r, 1200));
await p2.evaluate(() => document.getElementById('totpon')?.click());
await new Promise((r) => setTimeout(r, 700));
await p2.evaluate((pw) => { const i = document.querySelector('.sheet input[name=password]') || document.querySelector('input[name=password]'); if (i) i.value = pw; }, PW);
await p2.evaluate(() => document.getElementById('tnext').click());
await new Promise((r) => setTimeout(r, 1800));
await p2.screenshot({ path: '/downloads/mh-shots/totp-qr.png', fullPage: false });
console.log('qr shot done');

clearTimeout(guard); await b.close(); srv.kill(); await db.drop();
