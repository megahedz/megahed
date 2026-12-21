// الرصيد لازم يرجع زي ما كان بالقرش بعد أي إضافة ومسح. كان مسح المرتب بيخصم رقم المستخدم
// (١ قرش) بدل المبلغ، فالحساب كان بيفضل زايد بقيمة المرتب للأبد ومن غير أي رسالة.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4870 + Math.floor(Math.random() * 40);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
const balanceOf = async (id) => (await him('GET', '/api/money')).body.accounts.find((a) => a.id === id).balance;
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const acc = (await him('POST', '/api/accounts', { name: 'الحساب', kind: 'bank', balance: '1000' })).body;
  assert.ok(acc.id, 'الحساب اتفتح');
  const before = await balanceOf(acc.id);

  // 1. مرتب: يضاف ويتشال، والرصيد يرجع بالقرش
  const s = (await him('POST', '/api/salary', { account_id: acc.id, amount: '9000.75', date: '2026-12-01' })).body;
  assert.equal(await balanceOf(acc.id), Math.round((before + 9000.75) * 100) / 100, 'المرتب زوّد الرصيد');
  assert.equal((await him('DELETE', `/api/salary/${s.id}`)).status, 200, 'المرتب اتمسح');
  assert.equal(await balanceOf(acc.id), before, 'والرصيد رجع زي ما كان بالظبط');
  ok('مسح مرتب: الرصيد رجع بالقرش');

  // 2. مصروف: يضاف ويتشال، والرصيد يرجع بالقرش (المصروف بينقص من الحساب العادي)
  const e = (await him('POST', '/api/expenses', { account_id: acc.id, amount: '250.25', category: 'house' })).body;
  assert.equal(await balanceOf(acc.id), Math.round((before - 250.25) * 100) / 100, 'المصروف نقص الرصيد');
  assert.equal((await him('DELETE', `/api/expenses/${e.id}`)).status, 200, 'المصروف اتمسح');
  assert.equal(await balanceOf(acc.id), before, 'والرصيد رجع زي ما كان');
  ok('مسح مصروف: الرصيد رجع بالقرش');

  // 3. كارت: المصروف بيزيد المديونية، ومسحه بيرجّعها
  const card = (await him('POST', '/api/accounts', { name: 'كارت', kind: 'card', balance: '0' })).body;
  const ce = (await him('POST', '/api/expenses', { account_id: card.id, amount: '100', category: 'card' })).body;
  assert.equal(await balanceOf(card.id), 100, 'المصروف على الكارت زوّد المديونية');
  await him('DELETE', `/api/expenses/${ce.id}`);
  assert.equal(await balanceOf(card.id), 0, 'ومسحه رجّعها صفر');
  ok('الكارت: المديونية بتزيد وتنقص صح');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
