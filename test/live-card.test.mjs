// كارت الدهب: الرقم هو اللي بيقرر الحالة. جسم قديم أو ناقص من غير سعر لازم يقول «مش متاح»
// نضيفة — قبل كده كان بيرسم شرطة مكان السعر وصف دولار كله شرطات.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 3970 + Math.floor(Math.random() * 20);
const { srv, base } = await startServer(db.url, port, { LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0' });
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
let client_ = null;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  client_ = new pg.Client({ connectionString: db.url }); await client_.connect();
  const seed = async (key, body) => {
    if (body === null) { await client_.query('DELETE FROM live_cache WHERE key=$1', [key]); return; }
    await client_.query(`INSERT INTO live_cache (key, body, fetched_at, ok, error) VALUES ($1,$2::jsonb, now(), true, NULL)
      ON CONFLICT (key) DO UPDATE SET body=excluded.body, fetched_at=now(), ok=true, error=NULL`, [key, JSON.stringify(body)]);
  };
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  const cardText = async () => {
    // goto على نفس العنوان بالـhash مابيعملش reload، فالرندر القديم بيفضل — بنعمل about:blank الأول
    await p.goto('about:blank');
    await p.goto(base + '#/today', { waitUntil: 'networkidle0' });
    await p.waitForNetworkIdle({ idleTime: 500, timeout: 15000 }).catch(() => {});
    await sleep(700);
    return p.evaluate(() => { const e = document.getElementById('now-gold'); return e ? e.innerText.replace(/\s+/g, ' ') : ''; });
  };

  // ١) مفيش جسم خالص
  await seed('gold', null);
  let t = await cardText();
  assert.ok(t.includes('مش متاح'), 'من غير جسم: «مش متاح» · ' + t);
  assert.ok(!t.includes('دولار الصاغة'), 'ومن غير صف دولار فاضي · ' + t);
  ok('مفيش جسم: «مش متاح» نضيفة، ومفيش صف دولار');

  // ٢) جسم قديم/ناقص: عنده وقت تحديث بس مفيش سعر
  await seed('gold', { at: '2026-12-23T01:04:00Z', checked_at: '2026-12-23T01:04:00Z', unit: 'ج', text: 'جرام ٢١' });
  t = await cardText();
  assert.ok(t.includes('مش متاح'), 'جسم من غير سعر: «مش متاح» · ' + t);
  assert.ok(!/—\s*ج/.test(t), 'ومفيش شرطة مكان السعر · ' + t);
  assert.ok(!t.includes('دولار الصاغة'), 'ومفيش صف دولار · ' + t);
  ok('جسم ناقص من غير سعر: مفيش شرطة ومفيش صف فاضي');

  // ٣) جسم سليم: الرقم وصف الدولارين
  await seed('gold', { value: 5605, unit: 'ج', text: 'الجرام عيار ٢١ · صاغة', gram21_sell: 5605, gram21_buy: 5625, sagha_usd: 55.26, checked_at: new Date().toISOString() });
  await seed('fx', { value: 53.83, unit: 'ج' });
  t = await cardText();
  assert.ok(t.includes('5,605'), 'الرقم بيظهر · ' + t);
  // أسعار الدولار انتقلت لكارت الدولار (مش مكررة في كارت الدهب)
  const usd = await p.evaluate(() => { const e = document.getElementById('now-usd'); return e ? e.innerText.replace(/\s+/g, ' ') : ''; });
  assert.ok(usd.includes('دولار الصاغة') && usd.includes('55.26'), 'ودولار الصاغة في كارت الدولار · ' + usd);
  assert.ok(!t.includes('دولار الصاغة'), 'ومش مكرر في كارت الدهب · ' + t);
  ok('جسم سليم: السعر وصف الدولارين زي ما هما');
  // ٤) الرقم محسوب من الأونصة (الصاغة نفسها ماجاتش): الكارت بيقول «محسوب» ومش «صاغة»
  await seed('gold', { value: 4378, unit: 'ج', text: 'محسوب من الأونصة العالمية × الدولار', computed: true,
    gram21_sell: 4378, sagha_usd: 55.3, checked_at: new Date().toISOString() });
  t = await cardText();
  assert.ok(t.includes('محسوب'), 'الكارت بيقول محسوب · ' + t);
  assert.ok(t.includes('· محسوب') && !t.includes('· صاغة'), 'عنوانه «محسوب» مش «صاغة» · ' + t);
  assert.ok(t.includes('مش سعر صاغة'), 'وبيقول صريح إنه مش سعر صاغة · ' + t);
  assert.ok(t.includes('4,378'), 'والرقم موجود · ' + t);
  ok('دهب محسوب: «محسوب من الأونصة العالمية» ومش «صاغة»');
  console.log(`\n${n} حالات عدّت`);
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { await browser.close(); if (client_) await client_.end().catch(() => {}); srv.kill(); await db.drop(); process.exitCode = process.exitCode || 0; }
