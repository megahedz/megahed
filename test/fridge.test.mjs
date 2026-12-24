// التلاجة والوجبة: مفيش مكتبة أطباق محلية. «من الاستوك» و«أرديحي» اختيار مباشر،
// والاقتراح (لو طلبه) من النت وقت الطلب. الاختبار ده بيحرس القرار ده.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4990 + Math.floor(Math.random() * 9);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', RECIPES_BASE: 'http://127.0.0.1:1' });
const him = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });

  const f = (await him('GET', '/api/fridge')).body;
  assert.ok(f.vegetables.includes('باذنجان') && f.vegetables.includes('ورق عنب') && f.vegetables.includes('كرنبيت'), 'قايمة الخضار فيها اللي قاله');
  assert.ok(f.vegetables.includes('ملوخية') && f.vegetables.length > 20, 'وفيها اللي المطبخ المصري فيه كله');
  const cat = (k) => (f.categories || []).find((c) => c.key === k) || { options: [] };
  assert.ok(cat('legume').options.includes('عدس أصفر') && cat('legume').options.includes('فاصوليا ناشفة'), 'والبقوليات');
  assert.ok(cat('carb').options.includes('رز') && cat('carb').options.includes('مكرونة'), 'والنشويات');
  assert.ok(f.vegetables.includes('فاصوليا خضراء') && !f.vegetables.includes('فاصوليا ناشفة'), 'الفاصوليا الخضراء في الخضار مش النشويات');
  const keys = (f.categories || []).map((c) => c.key);
  assert.deepEqual(keys, ['protein', 'veg_cook', 'veg_salad', 'carb', 'legume'], 'الأقسام بقت خمسة: أرديحي مش قايمة أطباق');
  ok('قوايم الخضار والنشويات كاملة، ومفيش قسم أطباق جاهزة');

  const ch = (await him('POST', '/api/fridge', { name: 'فراخ', kind: 'protein', qty: 2, unit: 'فرخة' })).body;
  assert.equal(ch.qty, 2); assert.equal(ch.unit, 'فرخة');
  await him('POST', '/api/fridge', { name: 'لحمة', kind: 'protein', qty: 1, unit: 'كيلو' });
  assert.equal((await him('POST', '/api/fridge', { name: 'بانيه', qty: 0, unit: 'كيلو' })).status, 400, 'كمية صفر مرفوضة');
  const patched = (await him('PATCH', `/api/fridge/${ch.id}`, { qty: 1 })).body;
  assert.equal(patched.qty, 1, 'الكمية بتتعدل');
  assert.equal((await him('GET', '/api/fridge')).body.items.length, 2, 'اللي في التلاجة');
  ok('التلاجة: إضافة وتعديل، والكمية بالوحدة، وصفر مرفوض');

  // مفيش مكتبة في رد الخطة
  const plan = (await him('GET', '/api/meals')).body;
  assert.equal(plan.library, undefined, 'مفيش مكتبة أطباق في رد الخطة');
  assert.equal(plan.days.length, 7, 'الأسبوع ٧ أيام');
  ok('الخطة بقت من غير مكتبة');

  // «من الاستوك»: اختيار مباشر + الكمية اللي هو قالها هي اللي بتتخصم
  const meatBefore = (await him('GET', '/api/fridge')).body.items.find((x) => x.name === 'لحمة');
  const day = plan.today;
  const saved = (await him('POST', '/api/meals', { day, slot: 'lunch', title: 'لحمة وبطاطس', used: [{ name: 'لحمة', qty: 0.5, unit: 'كيلو' }] })).body;
  assert.equal(saved.fridge.takes[0].take, 0.5, 'خصم نص كيلو بس');
  const afterMeat = (await him('GET', '/api/fridge')).body.items.find((x) => x.name === 'لحمة');
  assert.equal(Number(afterMeat.qty), Number(meatBefore.qty) - 0.5, 'والكمية قلت بنص كيلو');
  const lunch = (await him('GET', '/api/meals')).body.days.find((x) => x.day === day).meals.lunch;
  assert.equal(lunch.title, 'لحمة وبطاطس', 'الوجبة اتحفظت باسمها');
  assert.equal(lunch.dish_id, null, 'من غير طبق من مكتبة');
  ok('الوجبة من الاستوك: عنوان حر، والكمية اللي قالها هي اللي بتتخصم');

  // «أرديحي»: اختيار مباشر واحد، من غير أي قايمة أطباق
  await him('POST', '/api/meals', { day, slot: 'dinner', title: 'أرديحي' });
  const dinner = (await him('GET', '/api/meals')).body.days.find((x) => x.day === day).meals.dinner;
  assert.equal(dinner.title, 'أرديحي', 'أرديحي اتحفظ كاختيار مباشر');
  ok('أرديحي: اختيار مباشر، مفيش قايمة أطباق وراه');

  // الطبق اللي من أطباقه هو بيتسجّل زي الأول
  const kof = (await him('POST', '/api/dishes', { name: 'كفتة', ingredients: 'لحمة، بصل' })).body.id;
  const byDish = (await him('POST', '/api/meals', { day, slot: 'breakfast', dish_id: kof })).body;
  assert.ok(byDish.dish_id, 'طبق من أطباقه اتحفظ');
  assert.equal((await him('GET', '/api/meals')).body.days.find((x) => x.day === day).meals.breakfast.title, 'كفتة');
  ok('طبق من أطباق البيت لسه شغال');

  // الاقتراح من النت: المصدر مش متاح في الاختبار، فلازم يقول كده بدل ما يقع
  const web = (await him('GET', '/api/meals/web?q=%D9%81%D8%B1%D8%A7%D8%AE')).body;
  assert.equal(web.ok, false, 'المصدر مش متاح: بيقول كده');
  assert.ok(web.reason, 'ورسالته موجودة');
  ok('مفيش نت: رسالة واضحة، مفيش نسخة محلية احتياطية');

  // مسارات المكتبة القديمة اتشالت خلاص
  for (const [m, path] of [['POST', '/api/meals/build'], ['POST', '/api/meals/build/web'], ['GET', '/api/meals/find'], ['POST', '/api/meals/instant']]) {
    const r = m === 'GET' ? await him(m, path) : await him(m, path, {});
    assert.equal(r.status, 404, `${path} اتشال`);
  }
  ok('مسارات الاقتراح المحلي بقت ٤٠٤');

  // اللي من النت بيتحفظ بالعنوان واللينك من غير أي مكتبة
  const webSave = (await him('POST', '/api/meals/from-web', { day, slot: 'dinner', web_id: 'x1', title: 'طاجن فراخ بالبطاطس', minutes: 40, url: 'https://example.test/r/1', video: true, ingredients: ['فراخ', 'بطاطس'] })).body;
  const dishes = (await him('GET', '/api/meals')).body.dishes;
  assert.ok(dishes.find((x) => x.id === webSave.dish_id && x.name === 'طاجن فراخ بالبطاطس'), 'اتسجّل في أطباق البيت باسمه');
  ok('اللي من النت بيتسجّل باسمه من غير مكتبة');

  // استوك الشهر
  const rf = (await him('GET', '/api/fridge')).body;
  assert.equal(rf.restock.due, true, 'الشهر لسه مابدأش: محتاج استوك');
  const rs = (await him('POST', '/api/fridge/restock', { items: [{ name: 'فراخ', kind: 'protein', qty: 3, unit: 'فرخة' }, { name: 'لحمة', kind: 'protein', qty: 2, unit: 'كيلو' }] })).body;
  assert.equal(rs.items.find((x) => x.name === 'فراخ').qty, 3, 'الكمية اتحدثت');
  assert.equal((await him('GET', '/api/fridge')).body.restock.done, true, 'الاستوك اتحفظ للشهر');
  ok('استوك الشهر بيعدّل الكميات ويحفظ صورة الشهر');

  const del = (await him('DELETE', `/api/fridge/${ch.id}`)).status;
  assert.equal(del, 200);
  assert.equal((await him('GET', '/api/fridge')).body.items.length, 1, 'اتشال');
  ok('الحاجة بتتشال من التلاجة');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
