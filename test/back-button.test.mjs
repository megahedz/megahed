// زرار الرجوع: الشل بيسأل البرنامج الأول (window.__mhBack) — الشيت والدرج بيتقفلوا بيه،
// وبعد كده بيرجع في تاريخ الشاشات، وعلى الرئيسية بس بيقفل التطبيق بتأكيد.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 3950 + Math.floor(Math.random() * 40);
const { srv, base } = await startServer(db.url, port, { LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0' });
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  const goto = async (h) => { await p.goto('about:blank'); await p.goto(base + h, { waitUntil: 'networkidle0' }); await sleep(700); };

  await goto('#/today');
  // ١) مفيش حاجة مفتوحة على الرئيسية: البرنامج بيقول «مش أنا»
  assert.equal(await p.evaluate(() => window.__mhBack()), false, 'على الرئيسية مفيش حاجة تتقفل');
  ok('الرئيسية ومفيش حاجة مفتوحة: الرجوع مش بتاع البرنامج (الشل بيقفل التطبيق بتأكيد)');

  // ٢) الدرج (القائمة) بيتقفل بالرجوع
  await p.evaluate(() => document.getElementById('menu').click());
  await sleep(400);
  assert.equal(await p.evaluate(() => document.getElementById('drawer').hidden), false, 'الدرج اتفتح');
  assert.equal(await p.evaluate(() => window.__mhBack()), true, 'الرجوع بيرجّع true والدرج مفتوح');
  await sleep(400);
  assert.equal(await p.evaluate(() => document.getElementById('drawer').hidden), true, 'والدرج اتقفل');
  ok('الدرج: بيتقفل بالرجوع مش بيتنقل لشاشة تانية');

  // ٣) الشيت (إضافة سريعة) بيتقفل بالرجوع
  await p.evaluate(() => document.getElementById('quickadd').click());
  await sleep(400);
  const open1 = await p.evaluate(() => !document.getElementById('sheetwrap').hidden);
  assert.equal(open1, true, 'الشيت اتفتح');
  assert.equal(await p.evaluate(() => window.__mhBack()), true, 'الرجوع بيرجّع true والشيت مفتوح');
  await sleep(400);
  assert.equal(await p.evaluate(() => document.getElementById('sheetwrap').hidden), true, 'والشيت اتقفل');
  assert.equal(await p.evaluate(() => location.hash), '#/today', 'والشاشة ما اتغيرتش (الشيت مش history)');
  ok('الشيت: بيتقفل بالرجوع والشاشة اللي تحته زي ما هي');

  // ٤) من تاب لتاب: الرجوع في التاريخ بيرجّع الشاشة اللي قبلها
  await p.evaluate(() => { location.hash = '#/money'; });
  await sleep(900);
  assert.equal(await p.evaluate(() => location.hash), '#/money', 'فاتح «مصروفات شهرية»');
  await p.evaluate(() => history.back());
  await sleep(900);
  assert.equal(await p.evaluate(() => location.hash), '#/today', 'والرجوع رجّع للرئيسية');
  ok('من تاب لتاب: الرجوع بيرجع للشاشة اللي قبلها في التاريخ');

  // ٥) من شاشة تفاصيل للي قبلها (شيت جوه شاشة: مواعيد → ميعاد جديد → رجوع)
  await p.evaluate(() => { location.hash = '#/habits'; });
  await sleep(900);
  await p.evaluate(() => document.getElementById('addap').click());
  await sleep(400);
  assert.equal(await p.evaluate(() => window.__mhBack()), true, 'شيت «ميعاد جديد» بيتقفل بالرجوع');
  await sleep(400);
  assert.equal(await p.evaluate(() => location.hash), '#/habits', 'ولسه في شاشة المواعيد');
  await p.evaluate(() => history.back());
  await sleep(800);
  assert.equal(await p.evaluate(() => location.hash), '#/today', 'وبعدين الرجوع بينقل للرئيسية');
  ok('من شاشة تفاصيل: الشيت الأول، وبعدين الشاشة اللي قبلها');

  // ٦) الشل بيسأل البرنامج قبل ما يقفل التطبيق
  const main = readFileSync('android/app/src/main/java/eg/megahed/home/MainActivity.java', 'utf8');
  assert.match(main, /window\.__mhBack/, 'الشل بينادي window.__mhBack');
  assert.match(main, /web\.canGoBack\(\)/, 'وبعد كده بيرجع في تاريخ الشاشات');
  assert.match(main, /اضغط مرة تانية للخروج/, 'وعلى الرئيسية بيطلب ضغطة تانية');
  assert.match(main, /evaluateJavascript/, 'والنداء جوه WebView');
  ok('الشل: شيت → تاريخ الشاشات → خروج بتأكيد، بنفس الترتيب');
  console.log(`\n${n} حالات عدّت`);
} catch (e) { console.error('FAILED', e); process.exitCode = 1; }
finally { await browser.close(); srv.kill(); await db.drop(); }
