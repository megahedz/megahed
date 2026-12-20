// التلاجة وبناء الوجبة: البروتين + الخضار + النشويات = اقتراح من مكتبته، واللي مش موجود بيتجاب من النت.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';
import { VEGETABLES, CARBS } from '../lib/fridge.js';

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
  ok('قوايم الخضار والنشويات كاملة، والفاصوليا متفرّقة');

  const ch = (await him('POST', '/api/fridge', { name: 'فراخ', kind: 'protein', qty: 2, unit: 'فرخة' })).body;
  assert.equal(ch.qty, 2); assert.equal(ch.unit, 'فرخة');
  await him('POST', '/api/fridge', { name: 'لحمة', kind: 'protein', qty: 1, unit: 'كيلو' });
  assert.equal((await him('POST', '/api/fridge', { name: 'بانيه', qty: 0, unit: 'كيلو' })).status, 400, 'كمية صفر مرفوضة');
  const patched = (await him('PATCH', `/api/fridge/${ch.id}`, { qty: 1 })).body;
  assert.equal(patched.qty, 1, 'الكمية بتتعدل');
  const list = (await him('GET', '/api/fridge')).body.items;
  assert.equal(list.length, 2, 'اللي في التلاجة');
  ok('التلاجة: إضافة وتعديل، والكمية بالوحدة، وصفر مرفوض');

  const b = (await him('POST', '/api/meals/build', { protein: 'فراخ', veg: 'بطاطس', carbs: ['رز'] })).body;
  assert.deepEqual(b.words.sort(), ['رز', 'فراخ', 'بطاطس'].sort(), 'التلاتة اختيارات بقوا كلمات البحث');
  assert.ok(b.items.length > 0, 'فيه اقتراحات');
  assert.ok(b.items.every((x) => x.covered === b.best), 'والكل بنفس أعلى تغطية');
  assert.ok(b.items[0].ingredients.length > 0, 'والاقتراح معاه مقاديره (الوصفة في نفس الصفحة)');
  ok('بناء الوجبة بيرجّع اقتراحات من مكتبته على قد اللي عنده');

  const two = (await him('POST', '/api/meals/build', { protein: 'فراخ', veg: ['باذنجان', 'طماطم'], carbs: ['رز', 'فاصوليا ناشفة'] })).body;
  assert.ok(two.words.includes('باذنجان') && two.words.includes('فاصوليا ناشفة'), 'الخضار المتعددة والنشويات المتعددة بيشتغلوا');
  ok('ممكن يعلّم على أكتر من خضار وأكتر من نشوي');

  // الرز مش مكوّن لازم: الطبق اللي فيه الفراخ والبطاطس بيكسب من غير ما «رز» تتحسب عليه،
  // ومفيش طبق من غير البروتين اللي اختاره (سمك مش اقتراح لحد عايز لحمة)
  const cp = (await him('POST', '/api/meals/build', { protein: 'فراخ', veg: 'بطاطس', carbs: ['رز'] })).body;
  assert.equal(cp.partial, false, 'فيه طبق فيه الفراخ والبطاطس: مش «أقرب حاجة»');
  assert.ok(cp.items.length > 0);
  assert.ok(cp.items.every((x) => x.covered === 2), 'واللي رجع فيهم الاتنين');
  assert.ok(cp.items.every((x) => /فراخ|دجاج/.test(x.title) || (x.ingredients || []).some((i) => /فراخ|دجاج/.test(i))), 'وكلهم فيهم الفراخ');
  ok('الفراخ + البطاطس بيرجّع اللي فيهم الاتنين، والرز مش شرط');

  const noVeg = (await him('POST', '/api/meals/build', { protein: 'لحمة', veg: 'باذنجان', carbs: ['رز'] })).body;
  assert.equal(noVeg.need_web, true, 'مفيش طبق فيه الاتنين: يروح للنت');
  assert.ok(noVeg.items.every((x) => (x.covered_words || []).includes('لحمة')), 'واللي بيتعرض فيه اللحمة، مش سمك بالبتنجان');
  ok('لما المكتبة مافيهاش الاختيار بيروح للنت، ومابيعرضش طبق من غير البروتين');

  // الأقسام الجديدة: قايمة أول وتحت كل قسم قايمته، وأرديحي أطباق من غير بروتين
  const cats = (await him('GET', '/api/fridge')).body.categories;
  const keys = cats.map((c) => c.key);
  assert.deepEqual(keys, ['protein', 'veg_cook', 'veg_salad', 'carb', 'legume', 'ready'], 'الأقسام الستة');
  const ready = cats.find((c) => c.key === 'ready');
  assert.ok(ready.options.length > 0, 'أرديحي فيه أطباق جاهزة');
  assert.ok(!ready.options.some((t) => /فراخ|لحم|سمك|دجاج/.test(t)), 'ومفيش ولا طبق فيه بروتين');
  ok('الأقسام: بروتين/خضار طبيخ/خضار سلطة/نشويات/بقوليات/أرديحي، والأرديحي من غير بروتين');

  const readyPick = (await him('POST', '/api/meals/build', { ready: ready.options[0] })).body;
  assert.ok(readyPick.items.length > 0, 'اختيار طبق أرديحي بيرجّع اقتراح');
  assert.equal(readyPick.core_total, 1, 'والمطلوب منه كلمة واحدة');
  ok('طبق أرديحي بيقترح من غير ما يطلب بروتين');

  // الكمية اللي هو قالها هي اللي بتتخصم: نص كيلو من اللحمة مش الكيلو كله
  const meatBefore = (await him('GET', '/api/fridge')).body.items.find((x) => x.name === 'لحمة');
  const day2 = (await him('GET', '/api/meals')).body.today;
  const lib2 = (await him('GET', '/api/meals')).body.library.find((x) => (x.ingredients || []).some((i) => /لحم/.test(i)));
  const saved2 = (await him('POST', '/api/meals', { day: day2, slot: 'dinner', library_id: lib2.id, used: [{ name: 'لحمة', qty: 0.5, unit: 'كيلو' }] })).body;
  assert.equal(saved2.fridge.takes[0].take, 0.5, 'خصم نص كيلو بس');
  const after2 = (await him('GET', '/api/fridge')).body.items.find((x) => x.name === 'لحمة');
  assert.equal(Number(after2.qty), Number(meatBefore.qty) - 0.5, 'والكمية قلت بنص كيلو');
  ok('الكمية اللي بيقولها هي اللي بتتخصم، مش الوصفة ولا التلاجة كلها');

  const none = (await him('POST', '/api/meals/build', {})).body;
  assert.ok(none.error, 'من غير اختيار: بيقول اختار حاجة');
  ok('مفيش اختيار = رسالة مفهومة');

  const web = (await him('POST', '/api/meals/build/web', { protein: 'فراخ', veg: 'بطاطس' })).body;
  assert.equal(web.ok, false, 'المصدر مش متاح في الاختبار: بيقول كده بدل ما يقع');
  assert.ok(web.reason, 'ورسالته موجودة');
  ok('لو النت مش متاح بيقول، مابيقعش');

  // الخصم من التلاجة لما الوجبة تتحفظ: بنفس الوحدة، وبيقف عند صفر
  const lib = (await him('GET', '/api/meals')).body.library;
  const chickenDish = lib.find((x) => (x.ingredients || []).some((i) => /فراخ|دجاج/.test(i)));
  assert.ok(chickenDish, 'فيه طبق فراخ في المكتبة');
  const before = (await him('GET', '/api/fridge')).body.items.find((x) => x.name === 'فراخ');
  const day = (await him('GET', '/api/meals')).body.today;
  const saved = (await him('POST', '/api/meals', { day, slot: 'lunch', library_id: chickenDish.id })).body;
  assert.ok(saved.fridge, 'الحفظ بيرجّع اللي اتخصم');
  const took = saved.fridge.takes.find((t) => t.name === 'فراخ');
  assert.ok(took, 'الفراخ اتخصمت');
  assert.equal(took.unit, 'فرخة', 'بنفس الوحدة اللي كتبها');
  const afterFridge = (await him('GET', '/api/fridge')).body.items.find((x) => x.name === 'فراخ');
  assert.ok(afterFridge.qty < before.qty, 'الكمية قلت');
  ok('الوجبة بتخصم من التلاجة بنفس الوحدة، وبتقول خصمت إيه');

  // مش بتنزل تحت الصفر
  await him('POST', '/api/meals', { day, slot: 'dinner', library_id: chickenDish.id });
  await him('POST', '/api/meals', { day, slot: 'breakfast', library_id: chickenDish.id });
  const zero = (await him('GET', '/api/fridge')).body.items.find((x) => x.name === 'فراخ');
  assert.ok(zero.qty >= 0, 'مش بيبقى سالب');
  assert.ok(saved.fridge.notes !== undefined, 'وفي notes لما الحاجة مش واضحة');
  ok('الخصم بيقف عند صفر ومابينزلش سالب');

  // استوك الشهر: نفس الحاجات بأرقام جديدة، ومرة واحدة في الشهر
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
