// الوصفات من ناحية السيرفر: الفئات، البحث بالمكونات، صفحة الوصفة، و«ضيف الناقص للمشتريات»
// بيمشي على قاعدة مؤقتة ومصدر مزيّف (RECIPES_BASE) — مفيش نت، ومفيش لمس لقاعدة البيت.
import assert from 'node:assert/strict';
import http from 'node:http';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// مصدر مزيّف: بيرد بشكل Cookwala — مكونات إنجليزي، مكوّن مش في القاموس، ومفيش خطوات منشورة
const RECIPES = {
  'r1': { id: 'r1', title_ar: 'كشري', time_min: 60, servings: 4, licence: 'CC BY 4.0',
    ingredients: { items: [
      { ingredient: 'rice', quantity: 2, unit: 'cup', amount_local: '٢ كوب' },
      { ingredient: 'lentils', quantity: 1, unit: 'cup', amount_local: '١ كوب' },
      { ingredient: 'quux', quantity: 1, unit: 'tsp' },
    ] },
    steps: { step_text_published: false, steps: [] },
    links: { source: { name: 'أرشيف', url: 'https://example.org/r1' } } },
  'r2': { id: 'r2', title_ar: 'مسقعة', time_min: 40, servings: 4,
    ingredients: { items: [{ ingredient: 'aubergine', amount_local: '٢ حبة' }] },
    steps: { step_text_published: false, steps: [] } },
};
const src = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const out = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/search') {
    const list = [RECIPES.r1, RECIPES.r2].map(({ ingredients, steps, ...r }) => r);
    return out({ items: list });
  }
  const m = /^\/api\/recipes\/([^/]+)$/.exec(u.pathname);
  if (m) { const { title_ar, title, time_min, servings, ...rest } = RECIPES[m[1]] || {}; return out(rest); }
  res.writeHead(404); res.end('no');
});
await new Promise((r) => src.listen(0, '127.0.0.1', r));
const db = await scratchDb();
const port = 3600 + Math.floor(Math.random() * 200);
const { srv, base } = await startServer(db.url, port, {
  RECIPES_BASE: `http://127.0.0.1:${src.address().port}`,
  LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0',
});
const him = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });

  // 1. الفئات: أربعة، والليبل بيشرح «الارديحي»
  const cats = await him('GET', '/api/recipes/categories');
  assert.equal(cats.status, 200);
  assert.equal(cats.body.categories.length, 4);
  assert.ok(cats.body.categories.some((c) => c.label === 'الارديحي — بدون لحوم أو سمك'));
  ok('الفئات: أربعة وليبل «الارديحي» بيقول معناها');

  // 2. بحث بالفئة: بيرجّع وصفات بعنوانها ووقتها
  const byCat = await him('GET', '/api/recipes?category=chicken');
  assert.equal(byCat.status, 200);
  assert.equal(byCat.body.items.length, 2);
  assert.equal(byCat.body.items[0].title, 'كشري');
  assert.equal(byCat.body.items[0].minutes, 60);
  ok('بحث بالفئة بيرجّع وصفات كاملة البيانات');

  // 3. بحث بمكوناته: المكوّن العربي بيتبعت للمصدر مترجم، والوصفة بتيجي بترجمتها
  const byIng = await him('GET', '/api/recipes?ingredients=' + encodeURIComponent('باذنجان,طماطم'));
  assert.equal(byIng.status, 200);
  assert.ok(byIng.body.items.length >= 1);
  ok('بحث بمكوناته شغال');

  // 4. صفحة الوصفة: المقادير بالعربي، اللي مش في القاموس بيتعلّم، ومفيش خطوات ملفّقة
  const one = await him('GET', '/api/recipes/r1');
  assert.equal(one.status, 200);
  const rice = one.body.ingredients.find((x) => x.name_source === 'rice');
  assert.equal(rice.name, 'رز');
  assert.equal(rice.translated, true);
  assert.equal(rice.amount, '٢ كوب', 'الكمية العربي زي ما المصدر بعتها');
  const unknown = one.body.ingredients.find((x) => x.name_source === 'quux');
  assert.equal(unknown.translated, false, 'المش معروف بيتعلّم إنه مش مترجم');
  assert.equal(one.body.has_steps, false);
  assert.match(one.body.steps_note, /مش منشور/);
  assert.equal(one.body.link, 'https://example.org/r1');
  ok('صفحة الوصفة: عربي، «مش مترجم» واضحة، ومفيش خطوات ملفّقة');

  // 5. «ضيف الناقص للمشتريات»: العربي بس، من غير تكرار
  const add = await him('POST', '/api/recipes/r1/missing-to-needs', {});
  assert.equal(add.status, 200);
  assert.ok(add.body.added.length >= 2, 'اتضاف على الأقل رز وعدس');
  assert.deepEqual(add.body.skipped, ['quux'], 'اللي مش مترجم بيتقال إنه اتخطى');
  let needs = (await him('GET', '/api/needs')).body.needs;
  const titles = needs.map((x) => x.title);
  assert.ok(titles.includes('رز'), 'رز اتضاف');
  assert.ok(titles.includes('عدس'), 'عدس اتضاف');
  assert.ok(!titles.some((t) => /quux/i.test(t)), 'مفيش إنجليزي في المشتريات');
  const again = await him('POST', '/api/recipes/r1/missing-to-needs', {});
  assert.equal(again.body.added.length, 0, 'تاني مرة مابيضيفش تكرار');
  needs = (await him('GET', '/api/needs')).body.needs;
  assert.equal(needs.filter((x) => x.title === 'رز').length, 1, 'رز مرة واحدة بس');
  ok('«ضيف الناقص» بيضيف العربي بس، ومن غير تكرار');
  // 6. «اقترح عليا»: وجبات من مكتبته على مكوناته + وصفات المصدر، والترتيب باللي بيستخدم مكوناته أكتر
  await him('POST', '/api/dishes', { name: 'مسقعة', ingredients: ['باذنجان', 'طماطم', 'بصل'] });
  await him('POST', '/api/dishes', { name: 'كشري', ingredients: ['رز', 'عدس'] });
  await him('POST', '/api/dishes', { name: 'بطاطس بالفراخ في الفرن', ingredients: ['فراخ', 'بطاطس', 'بصل'] });
  const sug = await him('GET', '/api/recipes/suggest?ingredients=' + encodeURIComponent('باذنجان,طماطم'));
  assert.equal(sug.status, 200, 'المسار مش بيتلخبط مع /api/recipes/:id');
  assert.deepEqual(sug.body.ingredients, ['باذنجان', 'طماطم']);
  assert.equal(sug.body.dishes.length, 1, 'الأطباق اللي فيها مكوناته بس');
  assert.equal(sug.body.dishes[0].name, 'مسقعة', 'الأكتر استخدامًا لمكوناته الأول');
  assert.equal(sug.body.dishes[0].have, 2);
  assert.equal(sug.body.dishes[0].total, 3);
  assert.deepEqual(sug.body.dishes[0].missing, ['بصل']);
  assert.ok(sug.body.recipes.items.length >= 1, 'وفي وصفات من المصدر على نفس المكونات');
  const syn = await him('GET', '/api/recipes/suggest?ingredients=' + encodeURIComponent('دجاج,بصلة'));
  assert.equal(syn.body.dishes[0].name, 'بطاطس بالفراخ في الفرن', 'دجاج بيطابق طبق فيه فراخ');
  assert.equal(syn.body.dishes[0].have, 2, 'وبصلة بتطابق بصل');
  assert.ok(syn.body.dishes.length >= 1);
  const none = await him('GET', '/api/recipes/suggest?ingredients=');
  assert.deepEqual(none.body.dishes, [], 'من غير مكونات مفيش اقتراح');
  assert.equal(none.body.recipes.items.length, 0);
  ok('«اقترح عليا»: وجبات مكتبته + وصفات المصدر على مكوناته');
  // 7. مكتبة البرنامج: بتيجي مع البرنامج، من نفس المصدر، وبتشارك في الاقتراح مع أطباقه
  const meals = await him('GET', '/api/meals');
  assert.equal(meals.status, 200);
  assert.ok(meals.body.library.length >= 30, `مكتبة البرنامج فيها ${meals.body.library.length} طبق`);
  const lib = meals.body.library[0];
  assert.ok(lib.title && lib.ingredients.length, 'كل طبق بعنوانه ومقاديره');
  assert.ok(lib.source, 'وبمصدره');
  const two = await him('GET', '/api/recipes/suggest?ingredients=' + encodeURIComponent('بصل,طماطم'));
  assert.ok(two.body.library.length >= 1, 'مكونين كفاية إن المكتبة تقترح');
  assert.ok(two.body.library.every((x) => x.have > 0), 'وكل اقتراح فيه واحد من اللي كتبه على الأقل');
  assert.ok(two.body.library[0].have >= two.body.library[two.body.library.length - 1].have, 'الترتيب بالأكتر استخدامًا لمكوناته');
  ok('مكتبة البرنامج: جاهزة من غير إعداد، وبمصدرها، وبتشارك في الاقتراح');
} finally {
  srv.kill(); src.close(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
