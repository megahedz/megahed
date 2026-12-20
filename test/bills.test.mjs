// الفواتير: القالب اللي بيتكرر، الدفعة لكل شهر، المتأخر والقريب، الرجوع ٢٤ ساعة،
// الفاتورة الخاصة، والربط الاختياري بالمصروفات. وعلى الآخر: داخلين في النسخة الاحتياطية.
import assert from 'node:assert/strict';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4400 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base);
const pgc = new pg.Client({ connectionString: db.url, ssl: false }); await pgc.connect();
const cairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TODAY = cairo();
const month = TODAY.slice(0, 7);
const shift = (days) => new Date(Date.parse(TODAY + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
const dayOf = (iso) => Number(iso.slice(8, 10));
const cairoMin = () => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()); const [h, m] = p.split(':').map(Number); return h * 60 + m; };

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'passpass2' });

  // 1. فاتورة جديدة بتظهر في الشهر ده بميعادها وحالتها
  const made = await him('POST', '/api/bills', { title: 'كهرباء البيت', category: 'كهرباء', expected: '450', due_day: dayOf(shift(2)), recurrence: 'monthly', remind_days: 2 });
  assert.equal(made.status, 200, 'الفاتورة اتضافت');
  let list = (await him('GET', '/api/bills')).body;
  assert.equal(list.bills.length, 1);
  const b1 = list.bills[0];
  assert.equal(b1.title, 'كهرباء البيت');
  assert.equal(b1.expected, 450, 'المبلغ بالجنيه زي ما اتكتب');
  assert.equal(b1.due_date, shift(2), 'وميعادها يوم الاستحقاق');
  assert.equal(b1.status, 'soon', 'وقريبة لأنها بعد يومين');
  assert.equal(list.totals.expected, 450);
  assert.equal(list.totals.unpaid, 1);
  assert.ok(list.presets.includes('كهرباء') && list.presets.includes('إيجار'), 'والقوايم الجاهزة موجودة');
  ok('فاتورة جديدة: بتظهر بميعادها وحالتها (قريبة)، والمجاميع بتتحسب');

  // 2. «اتدفعت» بالمبلغ الحقيقي، والرجوع ٢٤ ساعة
  const paid = await him('POST', `/api/bills/${b1.id}/pay`, { period: month, amount: '487.5', note: 'زادت' });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.amount, 487.5, 'المبلغ الحقيقي هو اللي اتسجل');
  assert.ok(paid.body.undo_until, 'والرجوع مفتوح ٢٤ ساعة');
  list = (await him('GET', '/api/bills')).body;
  assert.equal(list.bills[0].status, 'paid');
  assert.equal(list.bills[0].paid.amount, 487.5);
  assert.equal(list.totals.paid, 487.5, 'والمجموع اتحدّث بالمبلغ الحقيقي مش المتوقع');
  const un = await him('DELETE', `/api/bills/${b1.id}/pay/${month}`);
  assert.equal(un.status, 200, 'الرجوع شغال');
  list = (await him('GET', '/api/bills')).body;
  assert.equal(list.bills[0].status, 'soon', 'ورجع لسه مادفعتش');
  // وبعد ٢٤ ساعة مفيش رجوع
  await him('POST', `/api/bills/${b1.id}/pay`, { period: month, amount: '450' });
  await pgc.query("UPDATE bill_payments SET paid_at = now() - interval '25 hours' WHERE bill_id=$1", [b1.id]);
  const tooLate = await him('DELETE', `/api/bills/${b1.id}/pay/${month}`);
  assert.equal(tooLate.status, 400, 'بعد ٢٤ ساعة الرجوع مرفوض');
  assert.match(tooLate.body.error, /٢٤/);
  ok('اتدفعت والرجوع: المبلغ الحقيقي بيتسجل، والرجوع ٢٤ ساعة وبعدها مرفوض');

  // 3. دفعتين لنفس الشهر مابيتكرروش: التانية بتحدّث الأولى
  await him('POST', `/api/bills/${b1.id}/pay`, { period: month, amount: '500' });
  const rows = await pgc.query('SELECT count(*)::int c, max(amount) m FROM bill_payments WHERE bill_id=$1', [b1.id]);
  assert.equal(rows.rows[0].c, 1, 'دفعة واحدة للشهر');
  assert.equal(Number(rows.rows[0].m), 50000, 'والمبلغ اتحدّث (بالبياستر)');
  ok('الشهر الواحد ليه دفعة واحدة بس، والتعديل بيحدّثها');

  // 4. الفاتورة الخاصة: هو بيشوفها، هي لأ
  const priv = (await him('POST', '/api/bills', { title: 'اشتراك خاص', expected: '100', due_day: 20, private: true })).body.id;
  const himList = (await him('GET', '/api/bills')).body;
  const herList = (await her('GET', '/api/bills')).body;
  assert.ok(himList.bills.some((x) => x.id === priv), 'صاحبها بيشوفها');
  assert.ok(!herList.bills.some((x) => x.id === priv), 'والمدام مابتشوفهاش');
  assert.equal((await her('POST', `/api/bills/${priv}/pay`, { period: month, amount: '100' })).status, 404, 'ومابتقدرش تدفعها');
  assert.equal((await her('PATCH', `/api/bills/${priv}`, { title: 'خربها' })).status, 404, 'ولا تعدّلها');
  assert.equal((await her('DELETE', `/api/bills/${priv}`)).status, 404, 'ولا تمسحها');
  // وفاتورة البيت العادية هي بتشوفها وتدفعها عادي (البيت واحد)
  assert.ok(herList.bills.some((x) => x.id === b1.id), 'فاتورة البيت بيشوفها الاتنين');
  assert.equal((await her('POST', `/api/bills/${b1.id}/pay`, { period: month, amount: '450' })).status, 200, 'وبتدفعها');
  ok('الخصوصية: الخاصة لصاحبها بس (شوفة ودفع وتعديل ومسح)، وفاتورة البيت للاتنين');

  // 5. التكرار: السنوية بتظهر في شهرها بس، و«كل كام شهر» بتمشي على دورتها
  const yearly = (await him('POST', '/api/bills', { title: 'ترخيص العربية', expected: '3000', due_day: 10, recurrence: 'yearly', due_month: 3 })).body.id;
  const thisMonthList = (await him('GET', `/api/bills?month=${month}`)).body;
  assert.ok(!thisMonthList.bills.some((x) => x.id === yearly), 'السنوية مش في الشهر ده');
  const march = (await him('GET', '/api/bills?month=2027-03')).body;
  assert.ok(march.bills.some((x) => x.id === yearly), 'وبتظهر في مارس');
  const every3 = (await him('POST', '/api/bills', { title: 'صيانة التكييف', due_day: 5, recurrence: 'months', every_months: 3, start_month: '2026-12' })).body.id;
  const dec = (await him('GET', '/api/bills?month=2026-12')).body;
  const jan = (await him('GET', '/api/bills?month=2027-01')).body;
  const mar = (await him('GET', '/api/bills?month=2027-03')).body;
  assert.ok(dec.bills.some((x) => x.id === every3), 'كل ٣ شهور: شهر البداية');
  assert.ok(!jan.bills.some((x) => x.id === every3), 'والشهر اللي بعده لأ');
  assert.ok(mar.bills.some((x) => x.id === every3), 'وبعد ٣ شهور أيوه');
  ok('التكرار: السنوية في شهرها، و«كل كام شهر» بتمشي على دورتها من شهر البداية');

  // 6. المتأخرة: ميعادها عدّى ولسه مادفعتش
  const late = (await him('POST', '/api/bills', { title: 'غاز', expected: '200', due_day: dayOf(shift(-4)), start_month: shift(-40).slice(0, 7) })).body.id;
  const l2 = (await him('GET', `/api/bills?month=${shift(-4).slice(0, 7)}`)).body;
  const lateRow = l2.bills.find((x) => x.id === late);
  assert.equal(lateRow.status, 'late', 'فاتورة معادها فات ومادفعتش = متأخرة');
  const todayList = (await him('GET', '/api/today')).body;
  assert.ok(Array.isArray(todayList.bills), '«النهارده» فيها فواتير');
  assert.ok(todayList.bills.some((x) => x.id === late), 'والمتأخرة ظاهرة فيه');
  ok('المتأخرة: معادها عدّى ومادفعتش، وبتظهر في «النهارده»');

  // 7. الربط بالمصروفات: مقفول افتراضيًا، ولو اتفتح بيتسجل مصروف وبيتشال مع الرجوع
  const acc = (await him('POST', '/api/accounts', { name: 'البنك', kind: 'bank', balance: '10000' })).body.id;
  const plain = (await him('POST', '/api/bills', { title: 'إنترنت', expected: '300', due_day: dayOf(shift(1)) })).body.id;
  const p1 = await him('POST', `/api/bills/${plain}/pay`, { period: month, amount: '300' });
  assert.equal(p1.body.expense, false, 'مفيش مصروف افتراضيًا');
  const linked = (await him('POST', '/api/bills', { title: 'مياه', expected: '150', due_day: dayOf(shift(1)), to_expense: true })).body.id;
  const p2 = await him('POST', `/api/bills/${linked}/pay`, { period: month, amount: '160' });
  assert.equal(p2.body.expense, true, 'ولما يتفتح، الدفعة بتتسجل مصروف');
  const exp = await pgc.query("SELECT amount, category, note FROM expenses WHERE note LIKE 'فاتورة مياه%' AND user_id=(SELECT id FROM users WHERE email='him@example.com')");
  assert.equal(exp.rows.length, 1, 'مصروف واحد اتسجل');
  assert.equal(Number(exp.rows[0].amount), 16000, 'بالمبلغ اللي اتدفع');
  assert.equal(exp.rows[0].category, 'house');
  await him('DELETE', `/api/bills/${linked}/pay/${month}`);
  const gone = await pgc.query("SELECT count(*)::int c FROM expenses WHERE note LIKE 'فاتورة مياه%'");
  assert.equal(gone.rows[0].c, 0, 'والرجوع بيشيل المصروف كمان');
  ok('المصروفات: الربط مقفول افتراضيًا، ولو اتفتح بيتسجل ويتشال مع الرجوع');

  // 8. التذكيرات: الساعة ٩ قبل المعاد ويومه وصباح اللي بعده
  const mins = cairoMin();
  const rem = (await him('GET', '/api/reminders/due')).body;
  const billItems = rem.items.filter((x) => String(x.key).startsWith('bill:'));
  const billUp = rem.upcoming.filter((x) => String(x.key).startsWith('bill:'));
  if (mins >= 9 * 60 && mins < 12 * 60) {
    assert.ok(billItems.length >= 1, 'في نافذة ٩ الصبح: فيه تذكير فاتورة');
  }
  const cairoHHMM = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  assert.ok(billUp.every((x) => cairoHHMM(x.at) === '09:00'), 'وكل تذكيرات الفواتير الساعة ٩ بتوقيت القاهرة بالظبط');
  assert.ok(billUp.length >= 1 || mins >= 9 * 60, 'واللي جاي في الـ٢٤ ساعة فيه تذكير فاتورة');
  ok('التذكيرات: الساعة ٩، وقبل المعاد ويومه وصباح اللي بعده');

  // 9. النسخة الاحتياطية: الفواتير ودفعاتها جوّاها
  const data = JSON.parse((await him('GET', '/api/export')).text);
  assert.ok(Array.isArray(data.bills) && data.bills.length >= 4, 'الفواتير في النسخة');
  assert.ok(Array.isArray(data.bill_payments) && data.bill_payments.length >= 2, 'والدفعات كمان');
  ok('النسخة الاحتياطية: الفواتير ودفعاتها داخلين فيها');

  // 10. الشاشة نفسها موجودة ومربوطة
  const js = await (await fetch(base + '/js/screens/bills.js')).text();
  assert.match(js, /اتدفعت/);
  assert.match(js, /billTrend/);
  const core = await (await fetch(base + '/js/core.js')).text();
  assert.match(core, /\['bills', 'الفواتير'\]/, 'وفي القائمة');
  ok('الشاشة: في القائمة، وفيها زر «اتدفعت» وترند المبلغ');
} finally {
  srv.kill(); await pgc.end(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
