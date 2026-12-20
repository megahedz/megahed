import puppeteer from 'puppeteer-core';
import pg from 'pg';
import { scratchDb, startServer, client } from './test/lib.mjs';

const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4777, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
await him('GET', '/api/bills/accounts');

const pgc = new pg.Client({ connectionString: db.url, ssl: false }); await pgc.connect();
const seed = [
  ['كهرباء البيت', { name: 'محمد/محمود احمد مجاهد', invoice: '33960', meter: '105746', month: '2026-12', consumption: 212, total: 29080, due: 29080 }],
  ['كهرباء المخزن', { name: 'احمد مجاهد محمد الطبلاوى', invoice: '33950', meter: '113610', month: '2026-12', consumption: 1048, total: 300900, due: 300900 }],
  ['مياه عداد محمود', { name: 'مناولة / محمود احمد مجاهد محمد الطملاوى', month: '2026-12', receipt: 8844, previous: -8844, due: 0 }],
  ['مياه عداد محمد', { name: 'مناولة / محمد احمد مجاهد محمد الطملاوى', month: '2026-12', receipt: 19344, previous: -19344, due: 0 }],
];
for (const [label, data] of seed) {
  await pgc.query(`UPDATE bill_accounts SET ref='0000', data=$2::jsonb, fetched_at=now() - interval '3 hours', checked_at=now() WHERE label=$1`, [label, JSON.stringify(data)]);
}

// نسدّد واحدة منهم عشان الصورة تبان فيها الحالة (كهرباء المخزن)
const accts = (await him('GET', '/api/bills/accounts')).body.accounts;
const wh = accts.find((a) => a.label === 'كهرباء المخزن');
if (wh) await him('POST', `/api/bills/accounts/${wh.id}/settle`, {});
const cookie = him.cookie().split(';')[0];
const [name, value] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)];
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
for (const theme of ['light', 'dark']) {
  const p = await b.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch {} }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name, value, domain: '127.0.0.1', path: '/' });
  await p.goto(base + '/#/bills', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1500));
  await p.screenshot({ path: `/downloads/mh-shots/bills-${theme}.png`, fullPage: false });
  console.log('shot', theme);
  await p.close();
}
await b.close(); srv.kill(); await pgc.end(); await db.drop();
