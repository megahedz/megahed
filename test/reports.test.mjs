// التقارير: أرقام الشهر والتصنيفات وكل واحد، والفواتير، وإن كل واحد بيشوف فلوسه هو بس،
// والتصدير (xlsx + PDF) بيطلع ملفات حقيقية فيها نفس الأرقام، وقسم العربية بالكيلومترات والبنزين.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';
import { readZip } from '../lib/xlsx.js';
import { Pdf } from '../lib/pdf.js';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4800 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
const him = client(base);
const cairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TODAY = cairo();
const MONTH = TODAY.slice(0, 7);
const shift = (d) => new Date(Date.parse(TODAY + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  // حساب تاني في نفس البيت
  const inv = (await him('POST', '/api/invite')).body.code;
  const her = client(base);
  assert.equal((await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'هي', password: 'passpass1' })).status, 200, 'هي سجلت');

  // 1. مصروفات الشهر ده (كل واحد من حسابه، والتصنيف الحر هو اللي بيتجمّع عليه التقرير)
  const aHim = (await him('POST', '/api/accounts', { name: 'البنك', kind: 'bank', balance: '1000' })).body.id;
  const aHer = (await her('POST', '/api/accounts', { name: 'كاش', kind: 'cash', balance: '0' })).body.id;
  await him('POST', '/api/expenses', { account_id: aHim, amount: 1500, category: 'house', category_text: 'لحمة', note: 'لحمة العيد' });
  await him('POST', '/api/expenses', { account_id: aHim, amount: 250, category: 'car', category_text: 'مواصلات' });
  await her('POST', '/api/expenses', { account_id: aHer, amount: 400, category: 'house', category_text: 'خضار', note: 'سوق' });
  const d = (await him('GET', `/api/reports?month=${MONTH}`)).body;
  assert.equal(d.total, 2150, 'إجمالي البيت كله');
  assert.equal(d.count, 3);
  assert.equal(d.by_category[0].name, 'لحمة');
  assert.equal(d.by_category[0].amount, 1500, 'الأكبر الأول');
  ok('الشهر: الإجمالي والتصنيفات وعدد المصروفات');

  // 2. لكل واحد
  const himP = d.by_person.find((p) => p.name === 'محمد');
  const herP = d.by_person.find((p) => p.name === 'هي');
  assert.equal(himP.amount, 1750);
  assert.equal(herP.amount, 400);
  ok('لكل واحد: مجموع كل واحد لوحده');

  // 3. الخصوصية: كل واحد بيشوف فلوسه هو بس في المرتب، والمصروف مشترك
  await him('POST', '/api/salary', { account_id: aHim, amount: 12000 });
  const dHim = (await him('GET', `/api/reports?month=${MONTH}`)).body;
  const dHer = (await her('GET', `/api/reports?month=${MONTH}`)).body;
  assert.equal(dHim.salary_total, 12000, 'هو بيشوف مرتبه');
  assert.equal(dHer.salary_total, 0, 'هي مابتشوفش مرتبه هو');
  assert.equal(dHer.total, 2150, 'المصروف بتاع البيت للاتنين');
  assert.equal((await her('POST', '/api/salary', { account_id: aHer, amount: 8000 })).status, 403, 'مش هي اللي بتسجّل المرتب');
  ok('الخصوصية: المرتب بتاع صاحبه بس، والمصروف مشترك');

  // 4. المقارنة بالشهر اللي فات
  assert.ok(dHim.previous, 'فيه مقارنة');
  assert.equal(dHim.previous.month.length, 7);
  ok('المقارنة: الشهر اللي فات موجود');

  // 5. تصنيف جديد بيظهر في القائمة
  await him('POST', '/api/report-categories', { name: 'مدارس' });
  const d2 = (await him('GET', `/api/reports?month=${MONTH}`)).body;
  assert.ok(d2.categories.includes('مدارس'), 'التصنيف الجديد في القائمة');
  ok('التصنيفات: الجديد بيضاف');

  // 6. العربية: كيلومترات وبنزين وصيانة بفلوس
  const v = (await him('POST', '/api/car/vehicles', { name: 'اللانسر', plate: 'أ ب ج 123', km: 100000 })).body.id;
  await him('POST', `/api/car/vehicles/${v}/km`, { km: 100000, date: shift(-20) });
  await him('POST', `/api/car/vehicles/${v}/km`, { km: 100600, date: shift(-10) });
  await him('POST', `/api/car/vehicles/${v}/km`, { km: 101200 });
  await him('POST', `/api/car/vehicles/${v}/fuel`, { litres: 40, cost: 1000, km: 100600, full: true });
  await him('POST', `/api/car/vehicles/${v}/fuel`, { litres: 30, cost: 800, km: 101200, full: true });
  const oil = (await him('POST', `/api/car/vehicles/${v}/items`, { kind: 'زيت', interval_km: 5000, last_km: 100000 })).body.id;
  await him('POST', `/api/car/items/${oil}/done`, { km: 101200, cost: 700 });
  const dc = (await him('GET', `/api/reports?month=${MONTH}`)).body;
  const c = dc.car.find((x) => x.id === v);
  assert.ok(c, 'العربية في التقرير');
  assert.equal(c.start_km, 100000, 'عداد أول الفترة');
  assert.equal(c.end_km, 101200, 'عداد آخر الفترة');
  assert.equal(c.km_driven, 1200, 'الكيلومترات');
  assert.equal(c.litres, 70, 'اللترات');
  assert.equal(c.fuel_cost, 1800, 'تكلفة البنزين');
  assert.equal(c.km_per_litre, 20, 'الاستهلاك من تعبئات الفل: ٦٠٠ كم على ٣٠ لتر');
  assert.equal(c.service_cost, 700, 'الصيانة بفلوسها');
  assert.equal(c.cost_per_km, 2.08, 'تكلفة الكيلو (بنزين + صيانة)');
  assert.equal(c.services.length, 1);
  assert.equal(c.services[0].title, 'زيت');
  ok('العربية: عداد وكيلومترات وبنزين واستهلاك وتكلفة الكيلو وصيانة بفلوسها');

  // 7. الإكسل: ملف حقيقي بيتقرا تاني، فيه شيت العربية
  const x = await him.raw(`/api/reports/export.xlsx?month=${MONTH}`);
  assert.equal(x.status, 200);
  assert.match(x.headers.get('content-type'), /spreadsheetml/);
  const buf = Buffer.from(await x.arrayBuffer());
  const files = readZip(buf);
  const wb = files['xl/workbook.xml'].toString('utf8');
  assert.match(wb, /العربية/, 'شيت العربية موجود');
  assert.match(wb, /بالتصنيف/);
  const shared = files['xl/sharedStrings.xml'];
  if (shared) assert.match(shared.toString('utf8'), /اللانسر/, 'اسم العربية جوه الملف');
  ok('الإكسل: شيتات التقرير + ورقة العربية');

  // 8. الـPDF: ملف حقيقي وبيبدأ بـ%PDF
  const p = await him.raw(`/api/reports/export.pdf?month=${MONTH}`);
  assert.equal(p.status, 200);
  assert.match(p.headers.get('content-type'), /application\/pdf/);
  const pb = Buffer.from(await p.arrayBuffer());
  assert.equal(pb.subarray(0, 8).toString('latin1'), '%PDF-1.4');
  assert.ok(pb.length > 20000, `الملف فيه محتوى (${pb.length} بايت)`);
  assert.ok(pb.includes(Buffer.from('/FontFile2')), 'الخط العربي مدمج');
  // كل حرف في التقرير لازم يكون موجود في الخط، وإلا بيطلع فراغ في الورقة
  const doc = new Pdf();
  doc.text('تقرير البيت ٢٠٢٦');
  doc.row('إجمالي المصروف', `${new Intl.NumberFormat('en-US').format(2140.5)} ج`);
  doc.row('الكيلومترات', '1,200 كم');
  doc.row('كم لكل لتر', '20');
  doc.table(['التصنيف', 'المبلغ'], [['لحمة', '1,500 ج']], [1, 1]);
  assert.equal([...doc.missing].join(''), '', 'مفيش حرف ناقص في الخط');
  // ولا سطر بيتكتب على حد الورقة: أقل خط بداية لازم يكون فوق الهامش السفلي بسطر كامل
  const baselines = [...pb.toString('latin1').matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm/g)].map((m) => Number(m[1]));
  assert.ok(baselines.length > 10, 'فيه سطور في الملف');
  assert.ok(Math.min(...baselines) >= 55, `أقل سطر على بعد ${Math.min(...baselines)} من تحت، مش على الحد`);
  ok('الـPDF: ملف سليم، الخط مدمج، وكل حروف التقرير موجودة في الخط');

  // 9. CSV
  const csv = await him.raw(`/api/reports/export.csv?month=${MONTH}`);
  const text = await csv.text();
  assert.match(text, /لحمة العيد/);
  assert.match(text, /التصنيف,الإجمالي/);
  assert.match(text, /^\uFEFF?التاريخ,على إيه/, 'CSV بيبدأ بترويسة عربية');
  ok('CSV: نفس الأرقام');

  // 10. مدى تاريخ مخصص
  const dr = (await him('GET', `/api/reports?from=${shift(-40)}&to=${TODAY}`)).body;
  assert.equal(dr.range.from, shift(-40));
  assert.ok(dr.total >= 2150);
  assert.equal((await him('GET', `/api/reports?from=${TODAY}&to=${shift(-40)}`)).status, 400, 'مدى مقلوب مرفوض');
  ok('المدى: من تاريخ لتاريخ، والمقلوب مرفوض');

  // 11. الشاشة في القائمة والروابط
  const core = await (await fetch(base + '/js/core.js')).text();
  assert.match(core, /\['reports', 'التقارير'\]/);
  const scr = await (await fetch(base + '/js/screens/reports.js')).text();
  assert.match(scr, /export\.pdf/, 'زرار الـPDF في الشاشة');
  assert.match(scr, /العربية/, 'قسم العربية في الشاشة');
  ok('الشاشة: في القائمة، وفيها تصدير PDF وقسم العربية');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
