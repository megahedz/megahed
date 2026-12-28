// الرئيسية بعد دفعة ٢٣ ديسمبر: كارت مصروف البيت اتشال، مكانه كارت سيرفر (قراءة بس، بيفتح شاشة
// السيرفر الموجودة)، وكارت الدولار بيعرض تلات أسعار مستقلة كل واحد بوحدته.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 4030 + Math.floor(Math.random() * 9);
const { srv, base } = await startServer(db.url, port, { LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0' });
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
let c = null;
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  c = new pg.Client({ connectionString: db.url }); await c.connect();
  const seed = async (key, body) => {
    if (body === null) { await c.query('DELETE FROM live_cache WHERE key=$1', [key]); return; }
    await c.query(`INSERT INTO live_cache (key, body, fetched_at, ok, error) VALUES ($1,$2::jsonb, now(), true, NULL)
      ON CONFLICT (key) DO UPDATE SET body=excluded.body, fetched_at=now(), ok=true, error=NULL`, [key, JSON.stringify(body)]);
  };
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  // بيانات السيرفر بتتظبط من غير ما نلمس السيرفر الحقيقي: نفس شكل /api/server/direct
  let serverJson = { available: true, host: { disk: { pct: 42, free: 259e9, total: 447e9 } }, containers: [{ name: 'app', up: true }, { name: 'db', up: true }] };
  await p.setRequestInterception(true);
  p.on('request', (r) => {
    if (r.url().includes('/api/server/direct')) return r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(serverJson) });
    return r.continue();
  });
  const home = async () => {
    await p.goto('about:blank');
    await p.goto(base + '#/today', { waitUntil: 'networkidle0' });
    await sleep(900);
    return p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  };

  // ١) كارت مصروف البيت اتشال، وكارت السيرفر واخد مكانه
  let t = await home();
  assert.ok(!t.includes('الباقي من مصروف البيت'), 'كارت مصروف البيت مش موجود · ' + t.slice(0, 120));
  assert.ok(t.includes('السيرفر'), 'كارت السيرفر موجود');
  const mini = await p.evaluate(() => { const e = document.getElementById('srvmini'); return e ? { href: e.getAttribute('href'), text: e.innerText.replace(/\s+/g, ' ') } : null; });
  assert.ok(mini, 'الكارت له عنصر');
  assert.equal(mini.href, '#/server', 'وبيفتح شاشة السيرفر الموجودة');
  assert.ok(/الديسك 42%/.test(mini.text), 'وبيعرض نسبة الديسك · ' + mini.text);
  assert.ok(/من 447 جيجا/.test(mini.text), 'وإجمالي الديسك اللي البرنامج شايفه · ' + mini.text);
  assert.ok(/فاضي/.test(mini.text) && /من/.test(mini.text), 'ومساحة فاضية من الإجمالي (عشان تعرف ده أنهي ديسك) · ' + mini.text);
  assert.ok(/2 خدمة شغالة/.test(mini.text), 'وعدد الخدمات الشغالة · ' + mini.text);
  ok('الرئيسية: كارت المصروف اتشال، وكارت السيرفر بيفتح #/server ويوري الديسك والخدمات');

  // ٢) الديسك قرب يخلص → لون تحذير
  serverJson = { available: true, host: { disk: { pct: 92, free: 12e9, total: 900e9 } }, containers: [{ name: 'app', up: true }] };
  await home();
  const cls = await p.evaluate(() => document.getElementById('srvmini').className);
  assert.ok(/bad/.test(cls), 'الديسك ٩٢% = تحذير أحمر · ' + cls);
  // ٣) داتا السيرفر واقعة → كارت مختصر مش واقع
  serverJson = { available: false, host: {}, containers: [] };
  await home();
  const mini2 = await p.evaluate(() => document.getElementById('srvmini').innerText.replace(/\s+/g, ' '));
  assert.ok(mini2.includes('مش متقروة') || mini2.includes('مش متاح'), 'الكارت بيقول إن الداتا مش متاحة · ' + mini2);
  ok('كارت السيرفر: تحذير لما الديسك يقرب يخلص، ومختصر لما الداتا مش متاحة');

  // ٤) كارت الدهب الواحد: سعر الصاغة، وتحته الجنيه الذهب والدولارين — كل واحد بوحدته
  await seed('gold', { value: 5605, unit: 'ج', gram21_sell: 5605, pound_sell: 44840, pound_buy: 45000, sagha_usd: 55.49, source: 'shop', checked_at: new Date().toISOString() });
  await seed('fx', { value: 53.83, unit: 'ج' });
  // دولار البنك من مصدره (البنك المركزي): شراء/بيع وتاريخ السعر
  await seed('bank', { value: 48.61, unit: 'ج', buy: 48.55, sell: 48.61, date_text: '27 ديسمبر 2026' });
  t = await home();
  const usd = await p.evaluate(() => document.getElementById('now-gold').innerText.replace(/\s+/g, ' '));
  assert.equal(await p.evaluate(() => document.getElementById('now-usd')), null, 'مفيش كارت دولار لوحده — بقوا جوّه كارت الدهب');
  assert.ok(usd.includes('5,605'), 'وسعر الصاغة فوق في نفس الكارت · ' + usd);
  assert.ok(usd.includes('الجنيه الذهب') && usd.includes('بيبيع 45,000') && usd.includes('بيشتري 44,840'), 'الجنيه الذهب بسعرينه · ' + usd);
  assert.ok(usd.includes('ج.م'), 'ومعلّم إنه بالجنيه المصري');
  // تلات مصادر مختلفة: البنك (مصدر بنكي) والسوق (السوق الحر) والصاغة (الشارع) — كل واحد رقمه
  assert.ok(usd.includes('دولار البنك') && usd.includes('بيبيع 48.61') && usd.includes('بيشتري 48.55'), 'دولار البنك: بيبيع أعلى من بيشتري · ' + usd);
  assert.ok(usd.includes('27 ديسمبر 2026'), 'ومعاه تاريخ سعر البنك · ' + usd);
  assert.ok(usd.includes('دولار السوق') && usd.includes('53.83'), 'دولار السوق من مصدره · ' + usd);
  assert.ok(usd.includes('دولار الصاغة') && usd.includes('55.49'), 'ودولار الصاغة من الشارع · ' + usd);
  assert.ok((usd.match(/ج\/دولار/g) || []).length === 3, 'والتلاتة معلّمين «ج/دولار» · ' + usd);
  ok('كارت الدهب: الجنيه الذهب بالجنيه، ودولار البنك ودولار الصاغة بالدولار — جوّه نفس الكارت وكل واحد معلّم بوحدته');

  // ٥) سعر ناقص مايخربش التانيين
  await seed('gold', { value: 5605, unit: 'ج', gram21_sell: 5605, checked_at: new Date().toISOString() });
  t = await home();
  const usd2 = await p.evaluate(() => document.getElementById('now-gold').innerText.replace(/\s+/g, ' '));
  assert.ok(usd2.includes('دولار البنك') && usd2.includes('بيبيع 48.61'), 'دولار البنك فضل · ' + usd2);
  // الصف مابيختفيش لو مصدره ناقص: بيقول «غير متاح» — اختفاؤه كان بيخلي الكارت ناقص من غير سبب
  assert.ok(usd2.includes('دولار الصاغة') && usd2.includes('—'), 'والصاغة الناقصة بتكتب «—» مش رقم محسوب · ' + usd2);
  ok('سعر ناقص: بيبان ناقص لوحده، والتانيين زي ما هما');
  // ٦) الشيت: الدولارين موجودين بالاسم، ولو واحد ناقص بيقول «غير متاح» مش بيختفي
  await seed('gold', { value: 5605, unit: 'ج', gram21_buy: 5630, gram21_sell: 5610, gram24_buy: 6434, gram24_sell: 6411, gram18_buy: 4826, gram18_sell: 4809, pound_buy: 45040, pound_sell: 44880, gram24: 6434, usd_gram: 115.94, sagha_usd: 55.49, source: 'shop', checked_at: new Date().toISOString() });
  await seed('fx', { value: 53.83, unit: 'ج', text: 'سعر السوق' });
  await home();
  await p.evaluate(() => document.getElementById('now-gold').click());
  await sleep(400);
  const sheetTxt = await p.evaluate(() => (document.getElementById('sheetwrap') || document.body).innerText.replace(/\s+/g, ' '));
  assert.ok(sheetTxt.includes('دولار البنك') && sheetTxt.includes('53.83'), 'الشيت فيه دولار البنك برقمه · ' + sheetTxt.slice(0, 300));
  assert.ok(sheetTxt.includes('دولار الصاغة') && sheetTxt.includes('55.49'), 'ودولار الصاغة من سعر الشارع (٦٤٣٤ ÷ ١١٥.٩٤ = ٥٥.٤٩) · ' + sheetTxt.slice(0, 300));
  assert.ok(sheetTxt.includes('دولار السوق') && sheetTxt.includes('53.83'), 'ودولار السوق رقم تاني · ' + sheetTxt.slice(0, 300));
  assert.ok(sheetTxt.includes('دولار البنك') && sheetTxt.includes('بيبيع 48.61'), 'ودولار البنك رقم تالت من مصدره · ' + sheetTxt.slice(0, 300));
  assert.ok(sheetTxt.includes('بيشتري 48.55') && sheetTxt.includes('البنك المركزي'), 'والشيت بيقول بيبيع/بيشتري ومصدره · ' + sheetTxt.slice(0, 300));
  // كل عيار: اللي المحل بيبيع بيه أعلى من اللي بيشتري بيه — مفيش مقلوب
  const pairs = [...sheetTxt.matchAll(/بيبيع ([\d,.]+)[^]*?بيشتري ([\d,.]+)/g)].map((m) => [Number(m[1].replace(/,/g, '')), Number(m[2].replace(/,/g, ''))]);
  assert.ok(pairs.length >= 5, 'الشيت فيه سعرين لكل عيار ولكل جرام + البنك · ' + pairs.length);
  for (const [ask, bid] of pairs) assert.ok(ask > bid, `بيبيع ${ask} أعلى من بيشتري ${bid}`);
  ok('الشيت: دولار البنك ودولار الصاغة موجودين بالاسم والرقم، والصاغة بتتحسب لو الفيد ناقص');

  // ٦) كارت الورد وقسم «مواعيد قريبة» اتشالوا من الرئيسية (طلبه ٢٧ ديسمبر):
  // الورد في «العادات»، والمواعيد في «النهارده» تحت — مفيش نفس الحاجة مرتين.
  const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  await him('POST', '/api/routines', { title: 'ورد', kind: 'wird', days: ['daily'], at: '08:00' });
  await him('POST', '/api/schedules', { title: 'حضانة عبدالله', kind: 'other', days: ['daily'], start: TODAY });
  t = await home();
  assert.ok(!t.includes('مواعيد قريبة'), 'قسم «مواعيد قريبة» مش موجود · ' + t.slice(0, 200));
  assert.equal(await p.evaluate(() => document.querySelectorAll('.apptcard, .wirdcard').length), 0, 'ولا كارت الورد');
  assert.ok(t.includes('النهارده'), '«النهارده» فضل زي ما هو');
  assert.ok(t.includes('حضانة عبدالله'), 'والمواعيد بتبان فيه');
  assert.ok(t.includes('كل المواعيد'), 'وزرار «كل المواعيد» زي ما هو');
  ok('الرئيسية: كارت الورد و«مواعيد قريبة» اتشالوا، و«النهارده / كل المواعيد» زي ما هو');

  // ٧) شريط الاقتراحات كله اتشال من الرئيسية (طلبه ٢٧ ديسمبر): مفيش أي سطر اقتراح فوق
  // «النهارده» — لا تكرار ولا جديد. الرئيسية: كارت الصلاة، وبعده «النهارده» وخلاص.
  const TM = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 86400000));
  await him('POST', '/api/schedules', { title: 'كشف الأسنان', kind: 'other', on_date: TM, start: '17:30' });
  t = await home();
  assert.equal(await p.evaluate(() => document.querySelectorAll('.sugstrip, .sugline').length), 0, 'مفيش شريط اقتراحات خالص');
  assert.ok(!t.includes('كشف الأسنان'), 'ولا اقتراح لموعد بكرة · ' + t.slice(0, 300));
  assert.equal((t.match(/حضانة عبدالله/g) || []).length, 1, 'والموعد النهارده بيتكتب مرة واحدة · ' + t.slice(0, 300));
  assert.ok(t.includes('النهارده') && t.includes('كل المواعيد'), 'و«النهارده / كل المواعيد» زي ما هو');
  ok('الرئيسية: شريط الاقتراحات كله اتشال، ومفيش سطر فوق «النهارده»');


  console.log(`\n${n} حالات عدّت`);
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { await browser.close(); if (c) await c.end().catch(() => {}); srv.kill(); await db.drop(); process.exitCode = process.exitCode || 0; }
