// «شهري ولا مرة واحدة» في شهري: الافتراضي بيتكرر (زي ما كان)، واللي مرة واحدة بيفضل في شهره.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4850 + Math.floor(Math.random() * 40);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
const next = (m, k) => { const [y, mm] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mm - 1 + k, 1)); return d.toISOString().slice(0, 7); };

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
  const m0 = (await him('GET', '/api/plan')).body.month;
  const m1 = next(m0, 1), m2 = next(m0, 2);

  // 1. بند جديد افتراضيًا بيتكرر
  const rent = (await him('POST', '/api/plan/items', { month: m0, section: 'home', label: 'إيجار', amount: '6000' })).body.id;
  const fix = (await him('POST', '/api/plan/items', { month: m0, section: 'home', label: 'تصليح تكييف', amount: '900' })).body.id;
  let p = (await him('GET', `/api/plan?month=${m0}`)).body;
  const rowOf = (pl, label) => pl.sections.flatMap((s) => s.rows).find((r) => r.label === label);
  assert.equal(rowOf(p, 'إيجار').once_only, false, 'الافتراضي: بيتكرر');
  ok('بند جديد افتراضيًا «كل شهر»');

  // 2. تعليم بند «مرة واحدة» بدوسة واحدة
  assert.equal((await him('PATCH', `/api/plan/items/${fix}`, { once_only: true })).status, 200);
  p = (await him('GET', `/api/plan?month=${m0}`)).body;
  assert.equal(rowOf(p, 'تصليح تكييف').once_only, true);
  ok('التعليم بيتم بدوسة واحدة والعلامة بتظهر');

  // 3. الشهر الجاي: المتكرر بيتنقل لوحده، والمرة الواحدة لأ
  const p1 = (await him('GET', `/api/plan?month=${m1}`)).body;
  assert.ok(rowOf(p1, 'إيجار'), 'الإيجار اتنقل لوحده');
  assert.equal(rowOf(p1, 'إيجار').amount, 6000, 'بنفس المبلغ');
  assert.ok(!rowOf(p1, 'تصليح تكييف'), 'المرة الواحدة مابتتنقلش');
  ok('الشهر الجاي: المتكرر اتنقل، والمرة الواحدة فضل في شهره');

  // 4. نسخة جديدة مستقلة: تعديل الشهر الجديد مابيرجعش للشهر اللي فاته
  const r1 = rowOf(p1, 'إيجار');
  await him('PATCH', `/api/plan/items/${r1.id}`, { amount: '6500' });
  assert.equal(rowOf((await him('GET', `/api/plan?month=${m0}`)).body, 'إيجار').amount, 6000, 'الشهر القديم زي ما هو');
  ok('كل شهر نسخة لوحده — تعديل شهر مابيغيّرش اللي فاته');

  // 5. والتغيير بيمشي قدام: الشهر اللي بعده بيتنسخ من آخر نسخة
  const p2 = (await him('GET', `/api/plan?month=${m2}`)).body;
  assert.equal(rowOf(p2, 'إيجار').amount, 6500, 'الشهر الجديد بياخد آخر مبلغ');
  ok('التعديل بيمشي قدام من الشهر اللي بعده');

  // 6. تحويل بند لمرة واحدة بيمنعه من الشهر اللي بعده
  await him('PATCH', `/api/plan/items/${rowOf(p2, 'إيجار').id}`, { once_only: true });
  const m3 = next(m0, 3);
  assert.ok(!rowOf((await him('GET', `/api/plan?month=${m3}`)).body, 'إيجار'), 'اتعلّم مرة واحدة فمابقاش يتنقل');
  ok('تحويله لمرة واحدة بيوقّف نقله من الشهر اللي بعده');
} finally {
  srv.kill(); await db.drop();
}
