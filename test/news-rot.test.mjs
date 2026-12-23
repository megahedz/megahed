// كارت الأخبار اللي بيلف: آخر خبر من كل قسم، ٣ ثواني لكل واحد، انتقال تلاشي، بيلف بلا نهاية،
// بيقف لما الشاشة مش ظاهرة، مابيعملش layout shift، وبيختفي خالص لو مفيش أخبار.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 4065 + Math.floor(Math.random() * 9);
const { srv, base } = await startServer(db.url, port, { LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0' });
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  // الأخبار بتتظبط من غير ما نلمس جوجل نيوز: نفس شكل /api/news
  const mk = (n2) => ({ sections: Array.from({ length: 6 }, (_, i) => ({ key: 'k' + i, title: ['رئاسة الوزراء', 'البنك المركزي', 'الإجازات', 'البنزين', 'التربية والتعليم', 'الإسكندرية'][i], items: [{ title: `خبر ${i + 1} رقم ${n2}`, link: 'https://example.com/' + i }] })) });
  let news = mk(1);
  await p.setRequestInterception(true);
  p.on('request', (r) => r.url().includes('/api/news')
    ? r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(news) })
    : r.continue());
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

  // ٢) التبديل كل ٣ ثواني، والارتفاع مايتغيّرش
  await sleep(3200);
  const after = await p.evaluate(() => { const box = document.getElementById('newsrot'); const els = [...document.querySelectorAll('#nrbody .nri')]; return { on: els.findIndex((e) => e.classList.contains('on')), h: Math.round(box.getBoundingClientRect().height) }; });
  assert.equal(after.on, 1, 'بعد ٣ ثواني بقى التاني');
  assert.equal(after.h, st.h, 'الارتفاع ثابت — مفيش layout shift (' + st.h + 'px)');
  await sleep(3000);
  const third = await p.evaluate(() => [...document.querySelectorAll('#nrbody .nri')].findIndex((e) => e.classList.contains('on')));
  assert.equal(third, 2, 'وبعد ٣ كمان بقى التالت');
  ok('بيلف كل ٣ ثواني بالظبط، والارتفاع ثابت');

  // ٣) بيلف بلا نهاية: بعد الستة يرجع للأول
  await sleep(3000 * 4);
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

  // ٥) مفيش أخبار: الكارت يختفي
  news = { sections: [] };
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });
  await open();
  const empty = await p.evaluate(() => document.getElementById('newsrot').hidden);
  assert.equal(empty, true, 'من غير أخبار الكارت مش بيبان');
  ok('مفيش أخبار: الكارت بيختفي خالص مش يبان فاضي');
  console.log(`\n${n} حالات عدّت`);
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { await browser.close(); srv.kill(); await db.drop(); process.exitCode = process.exitCode || 0; }
