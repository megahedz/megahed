// الوصفات: الفئات الأربعة، «الارديحي» بتتشال منها أي حاجة فيها لحوم أو سمك، الكاش بيمنع الضرب
// على المصدر، ولو المصدر وقع بنعرض المتكاش بعمره بدل شاشة فاضية.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// مصدر مزيّف: بيرد زي Cookwala، وفيه وصفة «نباتية» فيها دجاج عمدًا عشان نتأكد إننا بنشيلها
const calls = [];
let fail = false;
const RECIPES = {
  'r1': { id: 'r1', title_ar: 'كشري', time_min: 60, servings: 4, cuisine: ['EG'], licence: 'CC BY 4.0',
    ingredients: { items: [{ ingredient: 'rice', amount_local: '٢ كوب' }, { ingredient: 'lentils', amount_local: '١ كوب' }, { ingredient: 'black pepper', unit: 'g' }] },
    steps: { step_text_published: true, steps: [{ text: 'اسلق العدس' }, { text: 'حط الرز فوقه' }] },
    links: { source: { name: 'أرشيف', url: 'https://example.org/r1' } } },
  'r2': { id: 'r2', title_ar: 'مسقعة بالدجاج', time_min: 45, servings: 4, cuisine: ['EG'],
    ingredients: { items: [{ ingredient: 'aubergine' }, { ingredient: 'chicken' }] }, steps: { step_text_published: true, steps: [{ text: 'اقلي' }] } },
  'r3': { id: 'r3', title_ar: 'مسقعة بدون لحمة', time_min: 40, servings: 4, cuisine: ['EG'],
    ingredients: { items: [{ ingredient: 'aubergine' }, { ingredient: 'tomato' }] }, steps: { step_text_published: false, steps: [] },
    links: { source: { name: 'أرشيف', url: 'https://example.org/r3' } } },
};
const srv = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  calls.push(u.pathname + u.search);
  if (fail) { res.writeHead(503); return res.end('down'); }
  const out = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/search') return out({ items: [RECIPES.r1, RECIPES.r2, RECIPES.r3].map(({ ingredients, steps, ...r }) => r) });
  const m = /^\/api\/recipes\/([^/]+)$/.exec(u.pathname);
  // زي المصدر الحقيقي: التفاصيل مافيهاش عنوان ولا وقت (بييجوا في نتيجة البحث بس)
  if (m) { const { title_ar, title, time_min, servings, ...rest } = RECIPES[m[1]] || {}; return out(rest); }
  res.writeHead(404); res.end('no');
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
process.env.RECIPES_BASE = `http://127.0.0.1:${srv.address().port}`;
const R = await import('../lib/recipes.js');

try {
  // 1. الفئات الأربعة، والليبل بيشرح كلمة صاحب البيت
  const labels = R.CATEGORIES.map((c) => c.label);
  assert.equal(labels.length, 4);
  assert.ok(labels.includes('الارديحي — بدون لحوم أو سمك'), 'الليبل بيشرح المعنى');
  ok('الفئات: أربعة، والارديحي ليبلها بيقول معناها');

  // 2. البحث مش بالكلمة نفسها، و«الارديحي» بتشيل اللي فيه دجاج
  const veg = await R.byCategory('veg');
  assert.ok(!calls.some((c) => c.includes('%D8%A7%D9%84%D8%A7%D8%B1%D8%AF%D9%8A%D8%AD%D9%8A')), 'مش بنبحث بكلمة الارديحي');
  assert.equal(veg.items.length, 2, 'اتشالت وصفة الدجاج');
  assert.ok(veg.items.every((x) => x.title !== 'مسقعة بالدجاج'), 'والفحص على المكونات');
  ok('الارديحي: بحث نباتي وفلترة بالمكونات (دجاج = مرفوض)');

  // 3. لحمة/فراخ/سمك بتروح بكويري واضح
  await R.byCategory('beef'); await R.byCategory('chicken'); await R.byCategory('fish');
  assert.ok(calls.some((c) => decodeURIComponent(c).includes('q=لحمة')));
  assert.ok(calls.some((c) => decodeURIComponent(c).includes('q=فراخ')));
  assert.ok(calls.some((c) => decodeURIComponent(c).includes('q=سمك')));
  ok('الفئات: كل واحدة بتطلب الكلمة الصح من المصدر');

  // 4. الكاش: نفس الفئة تاني = مفيش طلب جديد
  const before = calls.length;
  await R.byCategory('beef');
  assert.equal(calls.length, before, 'مفيش طلب جديد في الكاش');
  ok('الكاش: نفس البحث مابيضربش المصدر تاني');

  // 5. وصفة كاملة: مقادير وخطوات ومصدر وترخيص، و«مفيش خطوات» بتتقال
  const full = await R.one('r1');
  assert.equal(full.title, 'كشري', 'العنوان جاي من القايمة لأن التفاصيل مش فيها عنوان');
  assert.equal(full.ingredients.length, 3);
  const pepper = full.ingredients.find((x) => x.name_source === 'black pepper');
  assert.equal(pepper.amount, '', 'مفيش كمية = مفيش وحدة معلّقة لوحدها');
  assert.equal(full.steps.length, 2);
  assert.equal(full.has_steps, true);
  assert.equal(full.licence, 'CC BY 4.0', 'الترخيص بيوصل مع الوصفة');
  assert.equal(full.source, 'أرشيف', 'والمصدر كمان');
  assert.equal(full.link, 'https://example.org/r1', 'ولينك الصفحة الأصلية');
  assert.equal(full.ingredients_lang, 'en', 'أسماء المكونات بتيجي من المصدر زي ما هي');
  const noSteps = await R.one('r3');
  assert.equal(noSteps.has_steps, false, 'وصفة مفيهاش خطوات بتتقال صريح');
  assert.match(noSteps.steps_note, /مش منشور/, 'وبنقول ليه');
  assert.equal(noSteps.link, 'https://example.org/r3', 'وبنلينك المصدر');
  ok('الوصفة: مقادير وخطوات ومصدر وترخيص، ومفيش تلفيق لخطوات');

  // 6. المصدر واقع: بنعرض المتكاش بعمره، ومابنكسرش
  fail = true;
  R.clearCache();
  await R.byCategory('beef');                    // يملأ الكاش
  R.clearCache();                                 // نمسح الذاكرة عشان نشوف سلوك الفشل
  const down = await R.byCategory('beef');
  assert.equal(down.unavailable, true, 'مفيش كاش: بنقول مش متاح');
  assert.ok(down.reason && down.reason.length > 3, 'ومعاه السبب');
  fail = false;
  ok('المصدر وقع: بنقول مش متاح بسبب، مفيش شاشة فاضية ولا انتظار');

  // 7. البحث بالمكونات اللي هو بيكتبها
  const beforeIng = calls.length;
  const ing = await R.byIngredients(['باذنجان', 'طماطم']);
  const sent = calls.slice(beforeIng).map(decodeURIComponent).filter((c) => c.includes('ingredient='));
  // المصدر بيفهم إنجليزي، فالمكوّن بيتبعت مترجم من القاموس — مفيش عربي في الطلب
  assert.ok(sent.some((c) => c.includes('ingredient=aubergine,tomato')), 'بيتبعت مترجم: ' + sent.join(' | '));
  assert.ok(!sent.some((c) => /[\u0600-\u06FF]/.test(c)), 'مفيش عربي في طلب المصدر');
  assert.ok(ing.items.length >= 1);
  ok('بالمكونات: بيتبعت مترجم للإنجليزي ويرجّع وصفات');

  // 7ب. مكوّن مش في القاموس: بيتبعت زي ما هو بدل ما يتبعت فاضي
  R.clearCache();
  const before2 = calls.length;
  await R.byIngredients(['حاجة غريبة جدا']);
  const sent2 = calls.slice(before2).map((c) => decodeURIComponent(c.replace(/\+/g, ' '))).filter((c) => c.includes('ingredient='));
  assert.ok(sent2.some((c) => c.includes('حاجة غريبة جدا')), 'المش معروف بيتبعت زي ما هو');
  ok('مكوّن مش في القاموس بيتبعت زي ما هو');

  // 8. القاموس: أسماء المكونات بالعربي، واللي مش في القاموس بيتعرض زي ما هو بعلامة
  const full2 = await R.one('r1');
  const rice = full2.ingredients.find((x) => x.name_source === 'rice');
  assert.equal(rice.name, 'رز', 'الاسم العربي من القاموس');
  assert.equal(rice.translated, true);
  assert.equal(rice.amount, '٢ كوب', 'والكمية زي ما المصدر كتبها');
  assert.equal(R.arName('xyzzy unknown item'), '', 'اللي مش في القاموس مابنخمّنوش');
  assert.equal(R.arName('mystery spice xyz'), 'بهارات', 'ومابنطابقش بالجزء الغلط: spice كلمة كاملة');
  assert.equal(R.arName('chicken breast'), 'صدور فراخ', 'والأطول بيكسب (صدور فراخ مش فراخ)');
  ok('القاموس: عربي للمعروف، و«مش مترجم» للي مش موجود');

  // 9. المطابقة: عندك كام من كام، والناقص باسمه
  const m = R.match([{ name: 'رز' }, { name: 'عدس' }, { name: 'طماطم' }], ['رز', 'العدس']);
  assert.equal(m.total, 3);
  assert.equal(m.have, 2, 'الرز والعدس موجودين (بـ«ال» أو من غيرها)');
  assert.deepEqual(m.missing, ['طماطم'], 'والناقص بيتقال باسمه');
  const strict = R.match([{ name: 'لحمة مفرومة' }], ['لحمة']);
  assert.equal(strict.have, 0, 'مابنوسّعش المطابقة عشان وصفة تبان جاهزة وهي مش جاهزة');
  ok('المطابقة: عدّ صحيح، والناقص باسمه، ومفيش تمديد كداب');

  // 10. المرادفات: فراخ = دجاج، بصل = بصلة — والقطعة مش المكوّن كله
  assert.equal(R.sameName('فراخ', 'دجاج'), true, 'فراخ و دجاج نفس الحاجة');
  assert.equal(R.sameName('بصل', 'بصلة'), true);
  assert.equal(R.sameName('طماطم', 'بندورة'), true);
  assert.equal(R.sameName('chicken', 'فراخ'), true, 'إنجليزي وعربي بيتقابلوا من القاموس');
  assert.equal(R.sameName('فراخ', 'سمك'), false);
  assert.equal(R.sameName('لحمة', 'لحمة مفرومة'), false, 'المفرومة مش اللحمة');
  assert.equal(R.sameName('بصل', 'بصل صغير'), false, 'والبصل الصغير مش البصل');
  const syn = R.match([{ name: 'دجاج' }, { name: 'بصل' }, { name: 'طماطم' }], ['فراخ', 'بصلة']);
  assert.equal(syn.have, 2, 'الطبق اللي فيه دجاج وبصل بيتطابق مع فراخ وبصلة');
  ok('المرادفات: فراخ=دجاج وبصل=بصلة، والقطعة مش المكوّن كله');
  // 11. القاموس لازم يدخل الصورة: الحاوية من غيره كل مكوّن بيطلع إنجليزي بعلامة «مش مترجم»
  const dict = JSON.parse(fs.readFileSync(new URL('../data/ingredients-ar.json', import.meta.url), 'utf8'));
  assert.ok(Object.keys(dict).length >= 250, `القاموس فيه ${Object.keys(dict).length} مفتاح`);
  assert.equal(dict.shallots, 'بصل صغير', 'ومفردات المطبخ اللي كانت إنجليزي جواه');
  const docker = fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(docker, /COPY data \.\/data/, 'الصورة بتشيل data/');
  assert.ok(!/^data$/m.test(fs.readFileSync(new URL('../.dockerignore', import.meta.url), 'utf8')), '.dockerignore مش بيستثني data');
  assert.match(fs.readFileSync(new URL('../.gitignore', import.meta.url), 'utf8'), /!data\/\*\.json/, 'والقاموس والمرادفات متتبَّعين في git');
  assert.ok(Object.keys(JSON.parse(fs.readFileSync(new URL('../data/synonyms-ar.json', import.meta.url), 'utf8'))).length >= 50, 'ومرادفات المطبخ جوه الصورة كمان');
  ok('القاموس بيدخل الصورة: COPY في Dockerfile، ومفيش استثناء في .dockerignore أو .gitignore');
} finally { srv.close(); }
console.log(`\nall ${n} checks passed`);
