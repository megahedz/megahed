// المواعيد «مرة واحدة» + الدوس على بند المصروف بيعلمه «اتجابت».
// بيتشغّل على متصفح حقيقي، لأن اللي بيتمسّ هنا هو الشاشة نفسها.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 4700 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, { LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0' });
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const month = (await him('GET', '/api/me')).body.month;
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  await p.setViewport({ width: 360, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  p.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); process.exitCode = 1; });

  // ١) المواعيد: «مرة واحدة» اختيار واضح في الشيت، والتاريخ بدل أيام الأسبوع
  await p.goto(base + '#/habits', { waitUntil: 'networkidle0' });
  await sleep(700);
  await p.click('#addap');
  await sleep(400);
  const sheetText = await p.evaluate(() => document.getElementById('sheetwrap').innerText);
  assert.ok(sheetText.includes('مرة واحدة'), 'في الشيت زرار «مرة واحدة» · ' + sheetText.slice(0, 200));
  await p.evaluate(() => { const t = document.querySelector('#apf [name=title]'); t.value = 'امتحان'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.evaluate(() => document.getElementById('aponce').click());
  const swapped = await p.evaluate(() => ({ days: document.getElementById('apdays').hidden, date: !document.getElementById('apdatewrap').hidden, chip: document.getElementById('aponce').className }));
  assert.ok(swapped.days, 'أيام الأسبوع بتختفي');
  assert.ok(swapped.date, 'والتاريخ بيظهر مكانها');
  assert.ok(/once/.test(swapped.chip), 'والزرار بيبان مفعّل');
  const D = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 2 * 86400000));
  await p.evaluate((d) => { const i = document.querySelector('#apf [name=on_date]'); i.value = d; i.dispatchEvent(new Event('input', { bubbles: true })); }, D);
  assert.ok((await p.evaluate(() => document.getElementById('apdatear').textContent)).length > 4, 'والتاريخ مكتوب بالعربي تحته');
  await p.screenshot({ path: '/downloads/appt-once-sheet.png', fullPage: false });
  await p.evaluate(() => document.querySelector('#apf button[type=submit]').click());
  await sleep(900);
  const appts = (await him('GET', '/api/appointments')).body.items;
  const made = appts.find((x) => x.title === 'امتحان');
  assert.ok(made, 'الموعد اتحفظ');
  assert.equal(made.on_date, D, 'محفوظ بتاريخه');
  assert.deepEqual(made.days, [], 'ومن غير أيام أسبوع');
  assert.ok((await p.evaluate(() => document.body.innerText)).includes('امتحان'), 'وبيان في القايمة');
  ok('المواعيد: «مرة واحدة» اختيار في الشيت، وبيتحفظ بتاريخه بدل أيام الأسبوع');
  // والطريق القديم (كل أسبوع) لسه زي ما هو
  await p.goto(base + '#/habits', { waitUntil: 'networkidle0' }); await sleep(700);
  await p.click('#addap'); await sleep(400);
  await p.evaluate(() => { const t = document.querySelector('#apf [name=title]'); t.value = 'تمرين'; t.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.evaluate(() => { document.querySelectorAll('#apf input[name=days]')[2].click(); });
  await p.evaluate(() => document.querySelector('#apf button[type=submit]').click());
  await sleep(900);
  const weekly = (await him('GET', '/api/appointments')).body.items.find((x) => x.title === 'تمرين');
  assert.ok(weekly, 'الموعد الأسبوعي بيتضاف زي الأول');
  assert.equal(weekly.on_date, null, 'من غير تاريخ');
  assert.ok(weekly.days.length > 0, 'وبأيامه');
  ok('المواعيد: الطريق القديم (كل أسبوع) لسه شغال زي ما هو');

  // ٢) المصروف: الدوس على الصف نفسه بيعلّمه «اتجابت»، ودوس تاني بيرجّعه
  await him('POST', '/api/plan/items', { month, section: 'home', label: 'كهرباء', amount: '300' });
  await p.goto('about:blank');
  await p.goto(base + '#/money', { waitUntil: 'networkidle0' });
  await sleep(800);
  const openSheet = async () => {
    await p.evaluate(() => document.querySelector('[data-open="home"]').click());
    await sleep(400);
    return p.evaluate(() => !!document.querySelector('.planrow[data-pid]'));
  };
  assert.ok(await openSheet(), 'شيت البنود بيفتح');
  // دوس على نص الصف نفسه — مش على الدايرة
  // بند حقيقي من بنود البيت (لحمة ١,٥٠٠) عشان الصورة تبان زي شاشته
  await p.evaluate(() => { const t = [...document.querySelectorAll('.planrow[data-pid] .t')].find((x) => x.textContent.trim() === 'لحمة'); t.click(); });
  await sleep(900);
  const lamb = async () => ((await him('GET', `/api/plan?month=${month}`)).body.sections.flatMap((s) => s.rows).find((r) => r.label === 'لحمة') || {}).bought;
  assert.equal(await lamb(), true, 'الدوس على الصف علّمه «اتجابت»');
  assert.ok(await openSheet(), 'الشيت بيفتح تاني');
  await p.evaluate(() => { const t = [...document.querySelectorAll('.planrow[data-pid] .t')].find((x) => x.textContent.trim() === 'لحمة'); t.scrollIntoView({ block: 'center' }); });
  await sleep(300);
  await p.screenshot({ path: '/downloads/expense-done.png', fullPage: false });
  await p.evaluate(() => { const t = [...document.querySelectorAll('.planrow[data-pid] .t')].find((x) => x.textContent.trim() === 'لحمة'); t.click(); });
  await sleep(900);
  assert.equal(await lamb(), false, 'ودوس تاني بيرجّعه');
  ok('المصروف: الدوس على الصف بيعلّمه «اتجابت» ويرجّعه');
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { await browser.close(); srv.kill(); await db.drop(); }
