// كارت الأخبار اللي بيلف: آخر خبر من كل قسم، ٥ ثواني لكل واحد، انتقال تلاشي، بيلف بلا نهاية،
// بيقف لما الشاشة مش ظاهرة، مابيعملش layout shift، وبيختفي خالص لو مفيش أخبار.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 4065 + Math.floor(Math.random() * 9);
const { srv, base } = await startServer(db.url, port, { LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0' });
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
let c = null;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  // الأخبار في كاش السيرفر بنفس مفاتيح الأقسام — نفس اللي /api/news بيقراه، ومفيش اعتراض شبكة
  // (الـservice worker بيخدم /api/news بعد أول تحميل، فالاعتراض مش مضمون).
  c = new pg.Client({ connectionString: db.url }); await c.connect();
  const KEYS = ['cabinet', 'cbe', 'holidays', 'fuel', 'moe', 'alex'];
  const TITLES = ['رئاسة الوزراء', 'البنك المركزي', 'الإجازات الرسمية', 'أسعار البنزين', 'التربية والتعليم', 'الإسكندرية'];
  // dates: تاريخ نشر لكل خبر (null = الخبر مالوش تاريخ خالص). من غيرها = دلوقتي.
  const seedNews = async (list, dates = null) => {
    await c.query("DELETE FROM live_cache WHERE key LIKE 'news:%'");
    for (const [i, title] of (list || []).entries()) {
      const published = dates ? dates[i] : new Date().toISOString();
      const item = { title, link: 'https://example.com/' + KEYS[i] };
      if (published) item.published = published;
      await c.query(`INSERT INTO live_cache (key, body, fetched_at, ok, error) VALUES ($1,$2::jsonb, now(), true, NULL)`,
        ['news:' + KEYS[i], JSON.stringify({ items: [item] })]);
    }
  };
  const daysAgo = (d) => new Date(Date.now() - d * 864e5).toISOString();
  await seedNews(TITLES.map((t, i) => `خبر ${i + 1} رقم 1`));
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  // الأخبار بتتظبط من غير ما نلمس جوجل نيوز: نفس شكل /api/news
  const mk = (n2) => ({ sections: Array.from({ length: 6 }, (_, i) => ({ key: 'k' + i, title: ['رئاسة الوزراء', 'البنك المركزي', 'الإجازات', 'البنزين', 'التربية والتعليم', 'الإسكندرية'][i], items: [{ title: `خبر ${i + 1} رقم ${n2}`, link: 'https://example.com/' + i }] })) });
  const open = async () => {
    await p.goto('about:blank');
    await p.goto(base + '#/today', { waitUntil: 'networkidle0' });
    await sleep(900);
  };
  await open();

  // ١) ست أخبار، أول واحد ظاهر
  const st = await p.evaluate(() => {
    const box = document.getElementById('newsrot');
    const els = [...document.querySelectorAll('#nrbody .nri')];
    const b = box.getBoundingClientRect();
    return { hidden: box.hidden, href: box.getAttribute('href'), n: els.length, on: els.filter((e) => e.classList.contains('on')).length, h: Math.round(b.height), titles: els.map((e) => e.innerText.split('\n')[0]) };
  });
  assert.equal(st.hidden, false, 'الكارت ظاهر');
  assert.equal(st.href, '#/news', 'وبيفتح شاشة الأخبار');
  assert.equal(st.n, 6, 'ست أخبار (واحد من كل قسم)');
  assert.equal(st.on, 1, 'واحد بس ظاهر في اللحظة');
  assert.equal(st.titles[0], 'خبر 1 رقم 1', 'وبادئ من أول قسم');
  ok('الكارت: ست أخبار، واحد ظاهر، وبيفتح #/news');

  // ٢) التبديل كل ٥ ثواني، والارتفاع مايتغيّرش
  await sleep(5200);
  const after = await p.evaluate(() => { const box = document.getElementById('newsrot'); const els = [...document.querySelectorAll('#nrbody .nri')]; return { on: els.findIndex((e) => e.classList.contains('on')), h: Math.round(box.getBoundingClientRect().height) }; });
  assert.equal(after.on, 1, 'بعد ٥ ثواني بقى التاني');
  assert.equal(after.h, st.h, 'الارتفاع ثابت — مفيش layout shift (' + st.h + 'px)');
  await sleep(5000);
  const third = await p.evaluate(() => [...document.querySelectorAll('#nrbody .nri')].findIndex((e) => e.classList.contains('on')));
  assert.equal(third, 2, 'وبعد ٥ كمان بقى التالت');
  ok('بيلف كل ٥ ثواني بالظبط، والارتفاع ثابت');

  // ٣) بيلف بلا نهاية: بعد الستة يرجع للأول
  await sleep(5000 * 4);
  const back = await p.evaluate(() => [...document.querySelectorAll('#nrbody .nri')].findIndex((e) => e.classList.contains('on')));
  assert.equal(back, 0, 'رجع للأول بعد الستة — بلا نهاية');
  ok('بيلف بلا نهاية ويرجع للأول');

  // ٤) بيقف لما الشاشة مش ظاهرة
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  const idx1 = await p.evaluate(() => [...document.querySelectorAll('#nrbody .nri')].findIndex((e) => e.classList.contains('on')));
  await sleep(6500);
  const idx2 = await p.evaluate(() => [...document.querySelectorAll('#nrbody .nri')].findIndex((e) => e.classList.contains('on')));
  assert.equal(idx2, idx1, 'وهو مش ظاهر مافيش تبديل خالص');
  ok('التايمر بيقف لما الشاشة مش ظاهرة (مفيش استهلاك في الخلفية)');

  // ٤ب) عنوان طويل جدًا على شاشة ضيقة: بيتقصّر سطرين + «…»، والارتفاع مايتغيّرش
  await seedNews(['وزارة التربية والتعليم تعلن تفاصيل الخطة الجديدة للامتحانات والضوابط الخاصة بالصفوف الإعدادية والثانوية للعام الدراسي القادم بكل المحافظات']);
  await p.setViewport({ width: 320, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });
  await open();
  const long = await p.evaluate(() => {
    const box = document.getElementById('newsrot');
    const t = document.querySelector('#nrbody .nrt');
    const cs = getComputedStyle(t);
    return { cardH: Math.round(box.getBoundingClientRect().height), bodyH: Math.round(document.getElementById('nrbody').getBoundingClientRect().height),
      clamp: cs.webkitLineClamp, overflow: cs.overflow, tH: Math.round(t.getBoundingClientRect().height), lh: Math.round(parseFloat(cs.lineHeight) || 0),
      inside: box.scrollHeight <= box.clientHeight + 1 };
  });
  assert.equal(long.clamp, '2', 'مثبّت على سطرين');
  assert.ok(long.tH <= long.lh * 2 + 4, 'والعنوان الطويل بيتقصّر على سطرين (' + long.tH + 'px، سطر ' + long.lh + 'px)');
  assert.ok(long.inside, 'ومفيش محتوى بيطلع بره الكارت');
  assert.equal(long.bodyH, 62, 'وارتفاع جسم الكارت زي ما هو على شاشة ٣٢٠');
  ok('عنوان طويل على شاشة ٣٢٠px: سطرين + قص، والارتفاع ثابت ٦٢px');

  // ٥) مفيش أخبار: الكارت يختفي
  await seedNews([]);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });
  await open();
  const empty = await p.evaluate(() => document.getElementById('newsrot').hidden);
  assert.equal(empty, true, 'من غير أخبار الكارت مش بيبان');
  ok('مفيش أخبار: الكارت بيختفي خالص مش يبان فاضي');

  // ٦) خبر عدّى عليه ١٠ أيام بيتشال من الكارت: الدور بيلف على الأقسام الجديدة بس
  await seedNews(['جديد ١', 'جديد ٢', 'قديم ٣', 'قديم ٤', 'قديم ٥', 'قديم ٦'], [daysAgo(1), daysAgo(9), daysAgo(15), daysAgo(11), daysAgo(40), daysAgo(10.5)]);
  await open();
  const aged = await p.evaluate(() => ({ hidden: document.getElementById('newsrot').hidden, n: document.querySelectorAll('#nrbody .nri').length, titles: [...document.querySelectorAll('#nrbody .nri .nrt')].map((e) => e.innerText) }));
  assert.equal(aged.hidden, false, 'الكارت لسه ظاهر');
  assert.equal(aged.n, 2, 'بس فيه خبرين داخل الـ١٠ أيام بس');
  assert.deepEqual(aged.titles, ['جديد ١', 'جديد ٢'], 'والقديم اتشال من الدور');
  ok('الكارت: الأقسام اللي أخبارها أقدم من ١٠ أيام خرجت من الدور');

  // ٧) خبر مالوش تاريخ بيفضل: مانخبيش خبر لأننا مش عارفين تاريخه
  await seedNews(['بلا تاريخ ١', 'بلا تاريخ ٢', 'بلا تاريخ ٣', 'بلا تاريخ ٤', 'بلا تاريخ ٥', 'بلا تاريخ ٦'], [null, null, null, null, null, null]);
  await open();
  assert.equal(await p.evaluate(() => document.querySelectorAll('#nrbody .nri').length), 6, 'ستة من غير تاريخ = الستة بيفضلوا');
  ok('خبر مالوش تاريخ مابيتشالش');

  // ٨) كله قديم: الكارت يختفي زي وهو فاضي
  await seedNews(['قديم ١', 'قديم ٢', 'قديم ٣', 'قديم ٤', 'قديم ٥', 'قديم ٦'], [daysAgo(12), daysAgo(12), daysAgo(12), daysAgo(12), daysAgo(12), daysAgo(12)]);
  await open();
  assert.equal(await p.evaluate(() => document.getElementById('newsrot').hidden), true, 'كله قديم = مفيش كارت');
  ok('كل الأخبار عدّى عليها ١٠ أيام: الكارت مش بيبان');

  // ٩) شاشة الأخبار: نفس الفلتر، والقسم اللي مفيش فيه جديد بيقول «مفيش جديد»
  await seedNews(['جديد في الأول', 'قديم في التاني', 'قديم في التالت', 'قديم في الرابع', 'قديم في الخامس', 'قديم في السادس'], [daysAgo(0.2), daysAgo(20), daysAgo(30), daysAgo(20), daysAgo(20), daysAgo(20)]);
  await p.goto('about:blank');
  await p.goto(base + '#/news', { waitUntil: 'networkidle0' });
  await sleep(900);
  const screen = await p.evaluate(() => {
    const t = document.body.innerText;
    const thin = [...document.querySelectorAll('section.card.nempty')];
    const full = [...document.querySelectorAll('section.card:not(.nempty)')];
    const h = (e) => Math.round(e.getBoundingClientRect().height);
    return { fresh: t.includes('جديد في الأول'), old: t.includes('قديم في التاني'), empty: (t.match(/مفيش جديد/g) || []).length,
      thin: thin.length, thinH: thin.length ? h(thin[0]) : 0, fullH: full.length ? h(full[0]) : 0,
      lines: thin.length ? Math.round(thin[0].getBoundingClientRect().height / 24) : 0 };
  });
  assert.equal(screen.fresh, true, 'الجديد ظاهر');
  assert.equal(screen.old, false, 'والقديم مش موجود خالص');
  assert.equal(screen.empty, 5, 'وخمسة أقسام بتقول مفيش جديد');
  assert.equal(screen.thin, 5, 'وخمسة كروت نحيفة');
  assert.ok(screen.thinH <= 48, 'الكارت النحيف سطر واحد قصير (' + screen.thinH + 'px)');
  assert.ok(screen.fullH >= screen.thinH * 3, 'وأقصر بكتير من كارت فيه خبر (' + screen.thinH + 'px مقابل ' + screen.fullH + 'px)');
  ok('شاشة الأخبار: القديم اتشال، والقسم اللي مفيش فيه جديد سطر نحيف ' + screen.thinH + 'px مقابل ' + screen.fullH + 'px');
  console.log(`\n${n} حالات عدّت`);
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { await browser.close(); if (c) await c.end().catch(() => {}); srv.kill(); await db.drop(); process.exitCode = process.exitCode || 0; }
