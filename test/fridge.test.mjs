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
  assert.ok(f.carbs.includes('عدس أصفر') && f.carbs.includes('فاصوليا ناشفة'), 'والنشويات');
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

  const none = (await him('POST', '/api/meals/build', {})).body;
  assert.ok(none.error, 'من غير اختيار: بيقول اختار حاجة');
  ok('مفيش اختيار = رسالة مفهومة');

  const web = (await him('POST', '/api/meals/build/web', { protein: 'فراخ', veg: 'بطاطس' })).body;
  assert.equal(web.ok, false, 'المصدر مش متاح في الاختبار: بيقول كده بدل ما يقع');
  assert.ok(web.reason, 'ورسالته موجودة');
  ok('لو النت مش متاح بيقول، مابيقعش');

  const del = (await him('DELETE', `/api/fridge/${ch.id}`)).status;
  assert.equal(del, 200);
  assert.equal((await him('GET', '/api/fridge')).body.items.length, 1, 'اتشال');
  ok('الحاجة بتتشال من التلاجة');
} finally {
  srv.kill(); await db.drop();
}
