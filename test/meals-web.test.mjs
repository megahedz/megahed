// نطبخ إيه: الترتيب على تغطية اللي كتبه (الاتنين مع بعض، والاسم الأول)، واللي مش في مكتبته
// بيتجاب من النت بنفس الشكل ومعلَّم إنه من بره — ويفضل محفوظ بعد تنضيف المكتبة.
import assert from 'node:assert/strict';
import http from 'node:http';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';
import { rankCoverage } from '../lib/recipes.js';
import { seedLibrary } from '../lib/library.js';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// ١. الترتيب نفسه: وحدة، من غير سيرفر
{
  const rows = [
    { title: 'شوربة خضار', ingredients: ['جزر', 'كوسة'], tier: 0 },
    { title: 'مكرونة بالجبنة', ingredients: ['مكرونة', 'جبنة'], tier: 0 },
    { title: 'فراخ مشوية بالبصل', ingredients: ['فراخ', 'بصل'], tier: 0 },
    { title: 'فراخ وبطاطس في الفرن', ingredients: ['دجاج', 'بطاطس', 'بصل'], tier: 0 },
  ];
  const r = rankCoverage(rows, ['فراخ', 'بطاطس']);
  assert.deepEqual(r.items.map((x) => x.title), ['فراخ وبطاطس في الفرن'], 'بس اللي فيه الاتنين');
  assert.equal(r.partial, false);
  const r2 = rankCoverage(rows, ['فراخ', 'كيوي']);
  assert.equal(r2.items.length, 2, 'مفيش تغطية كاملة: بنعرض اللي فيه فراخ بس، مش شوربة الخضار');
  assert.equal(r2.partial, true, 'وبيقول إنها ناقصة');
  assert.ok(r2.items.every((x) => x.covered === 1), 'مفيش حاجة صفر تغطية');
  const nameFirst = rankCoverage([{ title: 'طبق فيه فراخ', ingredients: ['بطاطس', 'فراخ'] }, { title: 'فراخ بطاطس', ingredients: ['بطاطس', 'فراخ'] }], ['فراخ', 'بطاطس']);
  assert.equal(nameFirst.items[0].title, 'فراخ بطاطس', 'اللي اسمه زي ما كتبه بيطلع الأول');
  ok('الترتيب على التغطية: الاتنين مع بعض، والاسم الأول، والناقص بيتقال');
}

// ٢. النت: مصدر مزيّف محلي، عشان الاختبار مايعتمدش على الشبكة
const stub = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const j = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/search') {
    return j({ total: 3, items: [
      { id: 'w1', title_ar: 'طاجن فراخ بالبطاطس بالبشاميل الحار', time_min: 55 },
      { id: 'w3', title_ar: 'فراخ مشوية في البرطمان', time_min: 40 },   // ده أصلًا في مكتبته
      { id: 'w2', title_ar: 'شوربة خضار', time_min: 20 },
    ] });
  }
  if (u.pathname.startsWith('/api/recipes/')) {
    const id = u.pathname.split('/').pop();
    if (id === 'w3') return j({ title_ar: 'فراخ مشوية في البرطمان', time_min: 40,
      ingredients: { items: [{ ingredient: 'chickens' }, { ingredient: 'potatoes' }] }, links: {}, steps: {} });
    if (id === 'w1') return j({ title_ar: 'طاجن فراخ بالبطاطس بالبشاميل الحار', time_min: 55,
      ingredients: { items: [{ ingredient: 'chickens', quantity: 1, unit: 'kg' }, { ingredient: 'potatoes', quantity: 1, unit: 'kg' }, { ingredient: 'onions' }] },
      links: { videos: [{ url: 'https://www.youtube.com/watch?v=abc123' }], source: { name: 'يوتيوب', url: 'https://www.youtube.com/watch?v=abc123' } },
      steps: { step_text_published: false, steps: [] } });
    return j({ title_ar: 'شوربة خضار', ingredients: { items: [{ ingredient: 'carrots' }] }, links: {}, steps: { step_text_published: false } });
  }
  res.writeHead(404); res.end('{}');
});
await new Promise((r) => stub.listen(0, '127.0.0.1', r));
const stubBase = `http://127.0.0.1:${stub.address().port}`;

const db = await scratchDb();
const port = 4950 + Math.floor(Math.random() * 20);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', RECIPES_BASE: stubBase });
const him = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });

  // البحث في المكتبة: اللي مش موجود بيقول إنه محتاج يدوّر بره
  const find = (await him('GET', '/api/meals/find?q=' + encodeURIComponent('فراخ وكيوي'))).body;
  assert.equal(find.need_web, true, 'مكتبته مافيهاش الحاجة دي: لازم يدوّر بره');
  assert.ok(find.items.every((x) => x.covered === find.best), 'وكل اللي رجّعه بنفس أعلى تغطية');
  ok('البحث في المكتبة بيقول لما محتاج يدوّر بره، ومابيرجّعش أي حاجة فيها كلمة');

  // النت
  const web = (await him('GET', '/api/meals/web?q=' + encodeURIComponent('فراخ وبطاطس'))).body;
  assert.equal(web.ok, true);
  assert.equal(web.items.length, 1, 'الطبق اللي فيه الاتنين بس');
  assert.equal(web.hidden_dupes, 1, 'واللي أصلًا في مكتبته اتشال من قسم النت');
  const w = web.items[0];
  assert.equal(w.origin, 'web', 'معلَّم إنه من النت');
  assert.equal(w.title, 'طاجن فراخ بالبطاطس بالبشاميل الحار');
  assert.equal(w.minutes, 55, 'ووقته');
  assert.equal(w.video, true, 'وفيه فيديو');
  assert.equal(w.url, 'https://www.youtube.com/watch?v=abc123', 'ولينك الوصفة');
  assert.ok(w.covered === 2, 'وبيغطي الكلمتين');
  ok('النت بيرجّع نفس شكل الطبق: اسم، وقت، لينك، فيديو، وتغطية محسوبة من المكونات');

  // اختياره بيتحفظ في اليوم وفي المكتبة معلَّم
  const day = (await him('GET', '/api/meals')).body.today;
  const saved = (await him('POST', '/api/meals/from-web', { day, slot: 'dinner', ...w })).body;
  assert.equal(saved.ok, true);
  const meal = (await him('GET', '/api/meals')).body.days.find((d) => d.day === day).meals.dinner;
  assert.equal(meal.title, w.title);
  assert.equal(meal.url, w.url, 'والوصفة/الفيديو مربوطين');
  assert.equal(meal.source, 'من النت', 'ومكتوب إنه من النت');
  ok('الطبق اللي من النت اتحفظ في مربع اليوم ومعاه اللينك');

  // تنضيف المكتبة عند الإقلاع مايمسحوش
  const c = new pg.Client({ connectionString: db.url, ssl: false });
  await c.connect();
  const before = await c.query("SELECT id, tier FROM dish_library WHERE source_id LIKE 'web:%'");
  assert.equal(before.rows.length, 1, 'الطبق اتحفظ في المكتبة');
  assert.equal(before.rows[0].tier, 9, 'ومعلَّم إنه من النت');
  await seedLibrary((text, ...p) => c.query(text, p));   // نفس اللي بيحصل عند الإقلاع
  const after = await c.query("SELECT id FROM dish_library WHERE source_id LIKE 'web:%'");
  await c.end();
  assert.equal(after.rows.length, 1, 'وتنضيف المكتبة مامسحوش');
  ok('طبق النت بيفضل في المكتبة بعد تنضيفها عند الإقلاع');
} finally {
  srv.kill(); stub.close(); await db.drop();
}
