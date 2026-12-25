// نطبخ إيه: خطة الأسبوع، الاقتراح اللي مابيكررش طبق من آخر ٧ أيام، مكونات الأسبوع بيدخلوا
// مشتريات الشهر مرة واحدة بس، والتذكير اليومي الاختياري.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4900 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base);
const cairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TODAY = cairo();

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'passpass2' });

  // 1. مكتبة الأطباق
  const kof = (await him('POST', '/api/dishes', { name: 'كفتة', ingredients: 'لحمة، بصل، بقدونس' })).body.id;
  const mac = (await him('POST', '/api/dishes', { name: 'مكرونة', ingredients: 'مكرونة، صلصة' })).body.id;
  await him('POST', '/api/dishes', { name: 'مسقعة', ingredients: 'باذنجان، لحمة' });
  let d = (await him('GET', '/api/meals')).body;
  assert.equal(d.dishes.length, 3, '٣ أطباق في المكتبة');
  assert.deepEqual(d.dishes.find((x) => x.id === kof).ingredients, ['لحمة', 'بصل', 'بقدونس'], 'المكونات اتقسمت');
  assert.equal(d.days.length, 7, 'الأسبوع ٧ أيام');
  ok('المكتبة: أطباق ومكونات، والأسبوع ٧ أيام');

  // 2. خطة اليوم: طبق من المكتبة، ونص حر
  await him('POST', '/api/meals', { day: TODAY, slot: 'lunch', dish_id: kof });
  await him('POST', '/api/meals', { day: TODAY, slot: 'dinner', title: 'فول وطعمية' });
  d = (await him('GET', '/api/meals')).body;
  const today = d.days.find((x) => x.day === TODAY);
  assert.equal(today.meals.lunch.title, 'كفتة', 'الغدا كفتة');
  assert.equal(today.meals.dinner.title, 'فول وطعمية', 'والعشا نص حر');
  assert.equal(today.meals.lunch.dish_id, kof);
  // والبيت كله بيشوف الخطة
  assert.equal((await her('GET', '/api/meals')).body.days.find((x) => x.day === TODAY).meals.lunch.title, 'كفتة', 'والمدام شايفة نفس الخطة');
  ok('الخطة: طبق من المكتبة أو نص حر، والبيت كله شايفها');

  // 3. «اقترح لي»: مش بيقترح حاجة متخطّطة في آخر ٧ أيام
  const picks = new Set();
  for (let i = 0; i < 12; i++) {
    const r = (await him('GET', `/api/meals/suggest?day=${TODAY}`)).body;
    assert.ok(r.dish, 'فيه اقتراح');
    picks.add(r.dish.name);
  }
  assert.ok(!picks.has('كفتة'), 'الكفتة متخطّطة النهارده فمش بتتاقترح');
  assert.ok(picks.size >= 1, 'وفيه اقتراحات تانية');
  ok('الاقتراح: بيختار من اللي مش متخطّط في آخر ٧ أيام');

  // 4. مكونات الأسبوع → مشتريات الشهر، من غير تكرار
  const shop = (await him('POST', '/api/meals/shopping', { week: d.start })).body;
  assert.ok(shop.added >= 3, `اتضاف ${shop.added} مكون`);
  const needs = (await him('GET', '/api/needs')).body;
  const titles = needs.needs.filter((x) => x.month === d.today.slice(0, 7)).map((x) => x.title);
  for (const t of ['لحمة', 'بصل', 'بقدونس']) assert.ok(titles.includes(t), `${t} دخل المشتريات`);
  const again = (await him('POST', '/api/meals/shopping', { week: d.start })).body;
  assert.equal(again.added, 0, 'تاني مرة مابيضيفش حاجة');
  assert.equal(again.skipped, shop.total, 'وبيقول إن كله موجود');
  const small = needs.needs.find((x) => x.title === 'لحمة');
  assert.equal(small.small, true, 'ومتسجل كحاجة صغيرة');
  assert.equal(small.est, 0, 'ومن غير تمن');
  ok('المشتريات: مكونات الأسبوع بتدخل مرة واحدة، مدمجة، كحاجات صغيرة من غير تمن');

  // 5. «النهارده» فيها أكل اليوم
  const t = (await him('GET', '/api/today')).body;
  assert.equal(t.meals.lunch, 'كفتة', 'الرئيسية بتعرف أكل النهارده');
  assert.equal(t.meals.dinner, 'فول وطعمية');
  ok('الرئيسية: أكل النهارده ظاهر');

  // 6. التنبيه اليومي الاختياري
  assert.equal((await him('PUT', '/api/prefs', { key: 'meal_remind', value: '99:99' })).status, 400, 'وقت غلط مرفوض');
  const hhmmNow = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  assert.equal((await him('PUT', '/api/prefs', { key: 'meal_remind', value: hhmmNow })).status, 200, 'الوقت الحالي اتقبل');
  const rem = (await him('GET', '/api/reminders/due')).body;
  const mealItem = rem.items.find((x) => String(x.key).startsWith('meal:'));
  assert.ok(mealItem, 'التنبيه ظهر في وقته');
  assert.match(mealItem.body, /كفتة/, 'وبيقول أكل النهارده');
  assert.equal((await him('PUT', '/api/prefs', { key: 'meal_remind', value: '' })).status, 200, 'وينقفل بتفريغ الوقت');
  ok('التنبيه: اختياري، في الساعة اللي يحددها، وبيقوله أكل النهارده');

  // 7. النسخة الاحتياطية + الشاشة
  const data = JSON.parse((await him('GET', '/api/export')).text);
  // الأطباق بقت بتتسجّل لما الوجبة تتحفظ، فبيزيد عددها عن التلاتة اللي اتكتبوا بإيدهم
  assert.ok(Array.isArray(data.dishes) && data.dishes.length >= 3, 'أطباق البيت في النسخة: ' + (data.dishes || []).length);
  assert.ok(Array.isArray(data.meal_plan) && data.meal_plan.length >= 2);
  const core = await (await fetch(base + '/js/core.js')).text();
  assert.match(core, /\['meals', 'الغدا إيه'\]/);
  ok('النسخة الاحتياطية والشاشة: الأطباق والخطة داخلين، والشاشة في القائمة');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
