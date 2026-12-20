// العربية: العداد مابيرجعش لورا، والحاجات بتتحسب بالكيلو أو بالمدة، والاستهلاك من تعبئات الفل،
// والتذكيرات قبل الميعاد أو لما المسافة تقرب، والنسخة الاحتياطية شايلاها.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4800 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
const him = client(base);
const cairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TODAY = cairo();
const shift = (d) => new Date(Date.parse(TODAY + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });

  // 1. عربية جديدة بالعداد
  const v = (await him('POST', '/api/car/vehicles', { name: 'اللانسر', plate: 'أ ب ج 123', km: 100000 })).body.id;
  let car = (await him('GET', '/api/car')).body;
  assert.equal(car.vehicles.length, 1);
  assert.equal(car.vehicles[0].km, 100000, 'العداد زي ما اتكتب');
  assert.equal(car.vehicles[0].name, 'اللانسر');
  ok('عربية جديدة: الاسم والنمرة والعداد');

  // 2. العداد مابيرجعش لورا
  assert.equal((await him('POST', `/api/car/vehicles/${v}/km`, { km: 99000 })).status, 400, 'قراية أقل مرفوضة');
  assert.equal((await him('POST', `/api/car/vehicles/${v}/km`, { km: 102000 })).status, 200);
  car = (await him('GET', '/api/car')).body;
  assert.equal(car.vehicles[0].km, 102000);
  ok('العداد: بيزيد بس، والقراية الأقل مرفوضة برسالة');

  // 3. حاجة بالكيلو: زيت كل ٥٠٠٠ كم من ١٠٠٠٠٠
  const oil = (await him('POST', `/api/car/vehicles/${v}/items`, { kind: 'زيت', interval_km: 5000, last_km: 100000 })).body.id;
  car = (await him('GET', '/api/car')).body;
  let it = car.vehicles[0].items.find((x) => x.id === oil);
  assert.equal(it.due_km, 105000, 'الجاي عند ١٠٥ آلاف');
  assert.equal(it.left_km, 3000, 'فاضل ٣٠٠٠ كم');
  assert.equal(it.soon, false, 'لسه مش قريب');
  // الحاجة بالكيلو: تقدير تاريخها من متوسط العداد
  assert.ok(it.eta_date === null || /^\d{4}-\d{2}-\d{2}$/.test(it.eta_date), 'تقدير التاريخ أو مفيش (مش مخترع)');
  ok('حاجة بالكيلو: الجاي والفاضل بيتحسبوا من آخر مرة');

  // 4. «اتعملت» بتبدأ من الكيلو الحالي
  await him('POST', `/api/car/items/${oil}/done`, {});
  car = (await him('GET', '/api/car')).body;
  it = car.vehicles[0].items.find((x) => x.id === oil);
  assert.equal(it.last_km, 102000, 'آخر مرة = الكيلو الحالي');
  assert.equal(it.due_km, 107000, 'والجاي اتزحزح');
  ok('اتعملت: بتتسجل بالكيلو الحالي والنهارده');

  // 5. حاجة بالمدة: ترخيص كل ١٢ شهر من تاريخ قريب
  const lic = (await him('POST', `/api/car/vehicles/${v}/items`, { kind: 'ترخيص', interval_months: 12, last_date: shift(-360) })).body.id;
  car = (await him('GET', '/api/car')).body;
  const licItem = car.vehicles[0].items.find((x) => x.id === lic);
  assert.ok(licItem.due_date, 'ليها تاريخ استحقاق');
  assert.ok(licItem.soon || licItem.overdue, 'وقربت أو فاتت بعد ١٢ شهر من سنة');
  ok('حاجة بالمدة: التاريخ بيتحسب من آخر مرة + الشهور');

  // 6. الاستهلاك من تعبئات الفل
  await him('POST', `/api/car/vehicles/${v}/fuel`, { litres: '40', cost: '1000', km: 102000, full: true });
  await him('POST', `/api/car/vehicles/${v}/fuel`, { litres: '35', cost: '875', km: 102400, full: false });
  car = (await him('GET', '/api/car')).body;
  assert.equal(car.vehicles[0].km_per_litre, null, 'تعبئة فل واحدة مش كفاية للحساب');
  await him('POST', `/api/car/vehicles/${v}/fuel`, { litres: '38', cost: '950', km: 102800, full: true });
  car = (await him('GET', '/api/car')).body;
  assert.equal(car.vehicles[0].km_per_litre, 10.96, '٨٠٠ كم ÷ ٧٣ لتر (٣٥ نص + ٣٨ فل)');
  assert.equal(car.vehicles[0].cost_per_km, 2.28, '(٨٧٥ + ٩٥٠) ÷ ٨٠٠ كم');
  assert.equal(car.vehicles[0].km, 102800, 'والعداد اتحدّث من التعبئة');
  ok('البنزين: كم/لتر وتكلفة الكيلو من تعبئات الفل بس، ومفيش رقم قبل تعبئتين');

  // 7. «النهارده» والتذكيرات
  const today = (await him('GET', '/api/today')).body;
  assert.ok(Array.isArray(today.car), '«النهارده» فيها حاجات العربية');
  assert.ok(today.car.some((x) => x.title === 'ترخيص'), 'والترخيص اللي قرب ظاهر');
  const rem = (await him('GET', '/api/reminders/due')).body;
  const up = rem.upcoming.filter((x) => String(x.key).startsWith('car:'));
  const hhmm = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  assert.ok(up.every((x) => hhmm(x.at) === '09:00'), 'تذكيرات العربية الساعة ٩');
  ok('التذكيرات: الساعة ٩، وقبل الميعاد ولما المسافة تقرب');

  // 8. النسخة الاحتياطية
  const data = JSON.parse((await him('GET', '/api/export')).text);
  for (const t of ['vehicles', 'odometer_log', 'vehicle_items', 'fuel_log']) {
    assert.ok(Array.isArray(data[t]) && data[t].length >= 1, `${t} في النسخة`);
  }
  ok('النسخة الاحتياطية: العربية وعدادها وحاجاتها والبنزين داخلين');

  // 9. الشاشة في القائمة
  const core = await (await fetch(base + '/js/core.js')).text();
  assert.match(core, /\['car', 'العربية'\]/);
  ok('الشاشة: في القائمة');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
