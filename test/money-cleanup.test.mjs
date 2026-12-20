// شهري: كل مصروف قبل ديسمبر ٢٠٢٦ بيتشال بعد ما تاخد نسخة منه، ونسخ الشهر مابينقلش حاجة من قبل ديسمبر.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4970 + Math.floor(Math.random() * 20);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', MONEY_BACKUP_DIR: '/tmp/mh-money-backup' });
const him = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
  const acc = (await him('POST', '/api/accounts', { name: 'كاش', kind: 'cash', balance: 1000 })).body;

  // شهر نوفمبر بخطة وبند معدّل، ومصروفين: واحد قبل ديسمبر وواحد في ديسمبر
  const nov = (await him('GET', '/api/plan?month=2026-11')).body;
  const firstItem = nov.sections[0].rows[0];
  await him('PATCH', `/api/plan/items/${firstItem.id}`, { label: 'بند نوفمبر القديم' });
  const e1 = (await him('POST', '/api/expenses', { account_id: acc.id, amount: 120, category: 'house', date: '2026-11-10', note: 'قبل ديسمبر' })).body;
  const e2 = (await him('POST', '/api/expenses', { account_id: acc.id, amount: 300, category: 'house', date: '2026-12-05', note: 'في ديسمبر' })).body;

  // التنضيف
  const r = (await him('POST', '/api/money/cleanup')).body;
  const row = r.done.find((x) => x.expenses != null);
  assert.ok(row, 'اتنفذ ومرجّع عدّ');
  assert.equal(row.expenses, 1, 'مصروف واحد قبل ديسمبر');
  assert.equal(row.plan_months, 1, 'وشهر خطة واحد قبل ديسمبر');
  ok('التنضيف شال مصروف نوفمبر وشهر نوفمبر، وقال الكميات');

  const dec = (await him('GET', '/api/money?month=2026-12')).body;
  assert.equal(dec.expenses.length, 1, 'مصروف ديسمبر فضل');
  assert.equal(dec.expenses[0].id, e2.id);
  assert.ok(dec.cleanup && dec.cleanup.expenses === 1, 'الشاشة بتعرف تقول اتمسح كام');
  ok('مصروف ديسمبر فضل زي ما هو، والشاشة عندها العدّ');

  const nov2 = (await him('GET', '/api/money?month=2026-11')).body;
  assert.equal(nov2.expenses.length, 0, 'مصروف نوفمبر مشي');
  ok('مصروف نوفمبر مشي من الشهر');

  // نسخة ترجع: الصف في settings فيه اللي اتشال
  const c = new pg.Client({ connectionString: db.url, ssl: false });
  await c.connect();
  const noteRow = await c.query("SELECT value FROM settings WHERE key='money_cleanup_2026_12'");
  const plan = await c.query('SELECT count(*)::int c FROM plan_months WHERE month=$1', ['2026-11']);
  await c.end();
  assert.equal(plan.rows[0].c, 0, 'شهر نوفمبر اتشال');
  assert.ok(noteRow.rows[0], 'في صف في settings بيقول اتمسح إيه');
  assert.ok(row.file && fs.existsSync(row.file), 'وملف النسخة موجود');
  const dump = JSON.parse(fs.readFileSync(row.file, 'utf8'));
  assert.equal(dump.expenses.length, 1, 'النسخة فيها المصروف');
  assert.equal(dump.expenses[0].id, e1.id);
  assert.equal(dump.expenses[0].amount, '12000', 'بالمليم مش بالجنيه');
  assert.equal(dump.plan_months.length, 1, 'والشهر');
  assert.equal(dump.plan_items.length, 22, 'وبنود الشهر');
  ok('النسخة الكاملة محفوظة (المصروف + الشهر + بنوده) في ملف على السيرفر');

  // نسخ الشهر مابينقلش حاجة من قبل ديسمبر: نعمل نوفمبر تاني ببند اسمه معروف، ونشوف ديسمبر
  const novAgain = (await him('GET', '/api/plan?month=2026-11')).body;
  await him('PATCH', `/api/plan/items/${novAgain.sections[0].rows[0].id}`, { label: 'علامة قبل ديسمبر' });
  const decPlan = (await him('GET', '/api/plan?month=2026-12')).body;
  const labels = decPlan.sections.flatMap((s) => s.rows.map((x) => x.label));
  assert.ok(!labels.includes('علامة قبل ديسمبر'), 'البند اللي من نوفمبر ماتنسخش');
  assert.ok(labels.length > 0, 'وفيه بنود الشهر الأساسية');
  ok('نسخ الشهر مابينقلش أي بند من قبل ديسمبر');

  // تاني مرة: مفيش حاجة جديدة، ومابيتمسحش حاجة من ديسمبر
  const again = (await him('POST', '/api/money/cleanup')).body;
  assert.ok(again.done.every((x) => x.already || x.nothing), 'التنضيف بيشتغل مرة واحدة');
  assert.equal((await him('GET', '/api/money?month=2026-12')).body.expenses.length, 1, 'ومسحش حاجة تانية');
  ok('التنضيف مرة واحدة بس، ومابيلمسش ديسمبر');
} finally {
  srv.kill(); await db.drop();
}
