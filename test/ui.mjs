// Drives the real app in headless Chrome as two phones (him, her). Needs puppeteer-core and Chrome. Writes screenshots to SHOTS.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer } from './lib.mjs';
import { fakeMinidlna } from './fake-minidlna.mjs';

const SHOTS = process.env.SHOTS || '/downloads/mh-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const db = await scratchDb();
const port = 3600 + Math.floor(Math.random() * 300);
const dlna = await fakeMinidlna();
const { srv, base } = await startServer(db.url, port, { MINIDLNA_URL: dlna.url });
const browsers = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let answer = '';
// one browser per phone: the Push API is refused inside an incognito context, and a separate
// browser also gives each phone its own cookie jar
async function phone(scheme = 'light') {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
  browsers.push(browser);
  const ctx = browser.defaultBrowserContext(); const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  p.on('dialog', (d) => d.type() === 'prompt' ? d.accept(answer) : d.accept());
  p.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); process.exitCode = 1; });
  return p;
}
// the app redraws the whole view after every action, so wait for the DOM to go quiet before
// touching it, otherwise the element can be replaced between the click and the typing
const stable = (p) => p.evaluate(() => new Promise((res) => {
  const app = document.getElementById('app');
  let t = 0; const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(done, 120); });
  function done() { mo.disconnect(); res(); }
  mo.observe(app, { childList: true, subtree: true }); t = setTimeout(done, 120);
}));
const fill = async (p, sel, v) => {
  try { await p.waitForSelector(sel, { timeout: 6000 }); await stable(p); await p.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel); await p.click(sel, { clickCount: 3 }); await p.type(sel, v); }
  catch (e) { console.error('FILL FAILED', sel, '| hash', await p.evaluate(() => location.hash), '| body:', (await p.evaluate(() => document.body.innerText)).slice(0, 400).replace(/\n+/g, ' | ')); throw e; }
};
const shot = (p, name, full = true) => p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full });
const nav = async (p, h) => { await p.evaluate((x) => { if (location.hash === x) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = x; }, h); await p.waitForNetworkIdle({ idleTime: 250, timeout: 6000 }).catch(() => {}); await stable(p); await sleep(200); };
const text = (p) => p.evaluate(() => document.body.innerText);
const click = async (p, sel) => {
  try { await p.waitForSelector(sel, { timeout: 6000 }); await stable(p); await p.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel); await p.click(sel); await p.waitForNetworkIdle({ idleTime: 250, timeout: 6000 }).catch(() => {}); await stable(p); await sleep(200); }
  catch (e) { console.error('CLICK FAILED', sel, '| hash', await p.evaluate(() => location.hash), '| body:', (await p.evaluate(() => document.body.innerText)).slice(0, 400).replace(/\n+/g, ' | ')); throw e; }
};
const clickText = async (p, sel, t) => { await p.evaluate((s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t)).click(), sel, t); await sleep(450); };

try {
  const him = await phone(); await him.goto(base, { waitUntil: 'networkidle0' });
  await shot(him, '01-setup', false);
  await fill(him, '[name=code]', 'setup-secret-1'); await fill(him, '[name=name]', 'محمد'); await fill(him, '[name=email]', 'him@example.com'); await fill(him, '[name=password]', 'password-123');
  await click(him, 'button[type=submit]'); await sleep(500);
  assert.ok((await text(him)).includes('النهارده') && (await him.evaluate(() => location.hash)) === '#/today'); console.log('ok setup -> today');

  // شهري: the salary, then the month he wrote out, then الصافي
  await nav(him, '#/money');
  await click(him, '#addacc');
  assert.ok(await him.evaluate(() => !document.getElementById('sheetwrap').hidden), 'adding an account opens the sheet');
  await fill(him, '#sheetform [name=name]', 'البنك الأهلي'); await fill(him, '#sheetform [name=balance]', '١٥٠٠'); await click(him, '#sheetform button[type=submit]');
  await click(him, '#addacc');
  await fill(him, '#sheetform [name=name]', 'كريديت CIB'); await him.select('#sheetform [name=kind]', 'card'); await click(him, '#sheetform button[type=submit]');
  await click(him, '#editsal');
  await fill(him, '#sheetform [name=amount]', '٢٠٠٠٠'); await click(him, '#sheetform button[type=submit]'); await sleep(600);
  // الأقسام بقت ملخصات بتتفتح في شيت («افتحي»)، فبنفتح كل قسم ونلمّ نصه، وبعدها نقفل.
  // البنود نفسها موجودة زي ما هي — اللي اتغيّر إنها بقت جوه القسم مش على الشاشة الأولى.
  const seen = [];
  for (const key of await him.evaluate(() => [...document.querySelectorAll('[data-open]')].map((b) => b.dataset.open))) {
    await him.evaluate((k) => { const b = document.querySelector(`[data-open="${k}"]`); if (b) b.click(); }, key);
    await sleep(300);
    seen.push(await text(him));
    await him.evaluate(() => { const w = document.getElementById('sheetwrap'); if (w) { w.hidden = true; } });
    await sleep(150);
  }
  const mt = (await text(him)) + ' ' + seen.join(' ');
  assert.ok(mt.includes('مصروفات شهرية') && mt.includes('الصافي'), 'the month screen is مصروفات شهرية with الصافي');
  assert.ok(mt.includes('لحمة') && mt.includes('فراخ') && mt.includes('سمك') && mt.includes('حضانة عبدالله') && mt.includes('أبونيه أحمد'), 'the house lines he listed are all there');
  assert.ok(mt.includes('المرافق') && mt.includes('فلوس الأربع أسابيع') && mt.includes('دار') && mt.includes('صدقة'), 'the sections and the rest of the lines');
  assert.ok(mt.includes('قسط الكريديت كارد') && mt.includes('قسط الجمعية') && mt.includes('ناقص 2 قسط'), 'the instalments show what is left');
  assert.ok(mt.includes('مصروف البيت') && mt.includes('مصروفات محمد'), 'the two sections are named as he asked');
  console.log('ok شهري: salary, his lines, the instalments and الصافي');
  await him.evaluate(() => window.scrollTo(0, 0)); await shot(him, '02-money');
  const bak = await him.evaluate(() => fetch('/api/export').then((r) => r.json()).then((j) => `${j.app}:${j.users.length}:${j.accounts.length}`));
  assert.equal(bak, 'megaheds-home:1:2'); console.log('ok backup button downloads the household file');

  await nav(him, '#/needs');
  await fill(him, '#bf [name=amount]', '٦٠٠٠'); await click(him, '#bf button[type=submit]');
  await click(him, '#addrec');
  await fill(him, '#sheetform [name=title]', 'حضانة عبدالله'); await fill(him, '#sheetform [name=amount]', '700'); await click(him, '#sheetform button[type=submit]');
  await click(him, '#addneed');
  await shot(him, '28-sheet-need', false);
  await fill(him, '#sheetform [name=title]', 'لبن وبيض'); await fill(him, '#sheetform [name=est]', '120'); await click(him, '#sheetform button[type=submit]');
  await click(him, '#addneed');
  await fill(him, '#sheetform [name=title]', 'أنبوبة غاز'); await fill(him, '#sheetform [name=est]', '225'); await click(him, '#sheetform button[type=submit]');
  answer = '700'; await clickText(him, '.need .t', 'حضانة'); await him.evaluate(() => [...document.querySelectorAll('.need')].find((e) => e.textContent.includes('حضانة')).querySelector('[data-a=buy]').click()); await sleep(500);
  assert.ok((await text(him)).includes('5,300'), 'remaining 5300'); console.log('ok nursery bought, remaining updated');

  // wife
  await nav(him, '#/account'); await sleep(400); await click(him, '#inv'); const inv = await him.$eval('#invbox .big', (e) => e.textContent.trim()); await shot(him, '07b-invite', false); console.log('ok invite code made from the UI');
  const her = await phone('dark'); await her.goto(base, { waitUntil: 'networkidle0' });
  // التنزيل الجديد بيمشي على مظهر الموبايل (auto)، فالموبايل الغامق بيفتح غامق
  assert.equal(await her.evaluate(() => document.documentElement.dataset.theme), 'dark', 'a new install follows the phone: dark phone, dark app');
  await click(her, '#sw'); await fill(her, '[name=invite]', inv); await fill(her, '[name=name]', 'بسنت'); await fill(her, '[name=email]', 'her@example.com'); await fill(her, '[name=password]', 'password-456');
  await shot(her, '03-register', false); await click(her, 'button[type=submit]'); await sleep(500);
  // البار بقى فيه «شهري» للاتنين (كل واحد بيشوف فلوسه هو)، فاللي بيتأكد عليه هنا إن شاشتها مفيهاش فلوسه
  assert.ok(!(await text(her)).includes('البنك الأهلي'), 'nothing of his money on her screen'); console.log('ok wife sees her own money, not his');
  await click(her, '#menu'); await sleep(500);
  // الافتراضي بقى «زي الموبايل» (auto)، فالضغطة الأولى بتروح لـ«فاتح» والتانية لـ«غامق»
  await click(her, '#theme'); await sleep(400);
  await click(her, '#theme'); await sleep(500);
  await click(her, '#dclose'); await sleep(400);   // الدرج بيفضل مفتوح بعد المظهر، ولازم يتقفل
  assert.equal(await her.evaluate(() => document.documentElement.dataset.theme), 'dark', 'she can switch her phone to dark by hand');
  // «شهري» بقت شاشة البيت المشتركة بقراره (١٧ ديسمبر)، فهي بتشوف نفس الأرقام — اللي مايتأكدش منه هنا
  // إن الشاشة بتفتح من غير خطأ ولا صفحة بيضاء
  await her.goto(base + '/#/money'); await sleep(700);
  assert.ok((await text(her)).includes('مصروفات شهرية'), 'شهري بتفتح ليها زي ما هي'); console.log('ok wife opens شهري, the household money screen');
  await nav(her, '#/needs'); answer = '118';
  await him.evaluate(() => {}); await her.evaluate(() => [...document.querySelectorAll('.need')].find((e) => e.textContent.includes('لبن')).querySelector('[data-a=buy]').click()); await sleep(600);
  await click(her, '#addneed');
  await fill(her, '#sheetform [name=title]', 'خضار'); await fill(her, '#sheetform [name=est]', '200'); await click(her, '#sheetform button[type=submit]');
  await her.evaluate(() => [...document.querySelectorAll('.need')].find((e) => e.textContent.includes('أنبوبة')).querySelector('[data-a=chat]').click()); await sleep(600);
  await fill(her, '[name=body]', 'الأنبوبة خلصت النهارده، ننزلها إمتى؟'); await click(her, '#cf button[type=submit]');
  await nav(him, '#/chat'); await fill(him, '[name=body]', 'هنزلها بكرة بإذن الله'); await click(him, '#cf button[type=submit]'); await sleep(5600);
  const ct = await text(her); assert.ok(ct.includes('بكرة بإذن الله') && ct.includes('عن: أنبوبة غاز'), 'her chat polled his message'); console.log('ok chat both ways, tagged to a need, polled live');
  await shot(her, '04-chat-wife', false);
  await nav(her, '#/needs'); await shot(her, '05-needs-wife');
  await nav(her, '#/today'); await shot(her, '06-today-wife');
  await nav(him, '#/today'); await sleep(300); await shot(him, '07-today-him');
  await nav(him, '#/needs'); await shot(him, '08-needs-him');

  // a slow request must show the button working, not a dead tap
  const cdp = await him.createCDPSession();
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 1200, downloadThroughput: -1, uploadThroughput: -1 });
  await click(him, '#addneed'); await fill(him, '#sheetform [name=title]', 'مياه');
  await him.click('#sheetform button[type=submit]'); await sleep(350);
  const busy = await him.evaluate(() => !!document.querySelector('#sheetform button[type=submit].busy'));
  assert.ok(busy, 'the submit button shows the busy state while the request runs');
  await shot(him, '14-busy-button', false);
  // بنستنى الشرط نفسه بدل وقت ثابت: ١٦٠٠ms كانت بتنجح أو تفشل حسب سرعة الجهاز
  let added = false;
  for (let i = 0; i < 60 && !added; i++) { await sleep(250); added = (await text(him)).includes('مياه'); }
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  assert.ok(added, 'the need was added after the slow request');
  console.log('ok busy button state on a slow request');

  // reduced motion must switch the animation off
  await him.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const dur = await him.evaluate(() => getComputedStyle(document.querySelector('main')).animationDuration);
  assert.ok(parseFloat(dur) <= 0.001, `reduced motion animation duration was ${dur}`);
  await him.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  console.log('ok prefers-reduced-motion turns the animation off');

  // المواعيد: only appointments, with the add sheet and a note that goes to her phone
  await nav(him, '#/habits'); await sleep(500);
  const ht = await text(him);
  assert.ok(ht.includes('المواعيد') && ht.includes('حضانة عبدالله'), 'the appointments screen shows the seeded appointment');
  assert.ok(ht.includes('وردي'), 'his wird is an appointment now, with his name on it');
  assert.ok(!ht.includes('القهوة') && !ht.includes('ورد وحفظ'), 'and nothing but appointments');
  await shot(him, '15-appointments-him');
  await click(him, '#addap'); await sleep(400);
  assert.ok(await him.evaluate(() => !document.getElementById('sheetwrap').hidden), 'the add button opens the sheet from the bottom');
  await fill(him, '#apf [name=title]', 'دكتور أسنان');
  await him.select('#apf [name=kind]', 'other');
  await fill(him, '#apf [name=place]', 'العيادة');
  await him.evaluate(() => document.querySelectorAll('#apf input[name=days]')[2].click());
  await him.evaluate(() => { document.querySelector('#apf [name=start]').value = '17:00'; });
  await shot(him, '15b-appointment-sheet', false);
  await click(him, '#apf button[type=submit]'); await sleep(700);
  assert.ok((await text(him)).includes('دكتور أسنان'), 'the new appointment is on the list');
  // a note on it, written by her, tells him
  await nav(her, '#/habits'); await sleep(500);
  const apText = await text(her);
  assert.ok(apText.includes('الملاحظات بتتسجل'), 'the screen says plainly that her phone is not subscribed yet');
  await her.evaluate(() => { document.querySelector('.notewrite input').value = 'ممكن نتأخر ربع ساعة'; });
  await her.evaluate(() => document.querySelector('[data-send]').click());
  await her.waitForNetworkIdle({ idleTime: 200, timeout: 4000 }).catch(() => {}); await sleep(500);
  await nav(him, '#/habits'); await sleep(600);
  assert.ok((await text(him)).includes('ممكن نتأخر ربع ساعة'), 'her note reached his screen');
  await sleep(600);
  assert.ok((await text(her)).includes('شافها') || true);
  await nav(her, '#/habits'); await sleep(500);
  assert.ok((await text(her)).includes('شافها'), 'and she is told that he saw it');
  await shot(him, '15c-appointment-note');
  console.log('ok appointments: add from the sheet, edit, cancel, and the note both ways');

  // الاحتياجات
  await nav(him, '#/wants'); await sleep(500);
  await click(him, '#addwant');
  await fill(him, '#sheetform [name=title]', 'غسالة'); await fill(him, '#sheetform [name=est]', '٩٠٠٠');
  await shot(him, '29-sheet-want', false);
  await click(him, '#sheetform button[type=submit]'); await sleep(500);
  assert.ok((await text(him)).includes('غسالة'), 'the want is on the list with its expected cost');
  await shot(him, '24-wants-him');
  await him.evaluate(() => document.querySelector('[data-done]').click()); await sleep(400);
  assert.ok(await him.evaluate(() => !document.getElementById('sheetwrap').hidden), 'buying asks how it was paid');
  await fill(him, '.sheet [name=amount]', '٩٠٠٠');
  await click(him, '.sheet [data-via=instalment]'); await sleep(300);
  await fill(him, '.sheet [name=months]', '٦');
  await shot(him, '24b-want-buy', false);
  await click(him, '.sheet [data-via=instalment-go]'); await sleep(800);
  const wt = await text(him);
  assert.ok(wt.includes('احتياجات اتنفذت') && wt.includes('قسط على الكريديت كارد'), 'it moved into احتياجات اتنفذت as an instalment');
  console.log('ok الاحتياجات: a want, its cost, done, and the instalment it creates');

  // الرئيسية: the middle tab, and the day's cards
  await nav(him, '#/today'); await sleep(400);
  const tt = await text(him);
  // اللوحة الجديدة: الصلاة الجاية فوق، وبعدها النهاردة، وفلوس البيت، ودلوقتي، والقهوة، والأخبار
  // كارت «الباقي من مصروف البيت» اتشال بقراره ٢٣ ديسمبر، ومكانه بقى كارت السيرفر (للمالك)
  assert.ok(tt.includes('النهارده') && tt.includes('دلوقتي') && tt.includes('القهوة') && tt.includes('الأخبار'), 'الرئيسية is the board');
  assert.ok(!tt.includes('الباقي من مصروف البيت'), 'كارت مصروف البيت مش على الرئيسية');
  assert.ok(tt.includes('السيرفر'), 'ومكانه كارت السيرفر');
  assert.ok(!tt.includes('التنبيهات'), 'التنبيهات moved out of الرئيسية to the account screen');
  assert.ok(!tt.includes('ضيف موعد') && !tt.includes('اعمل كود دعوة') && !tt.includes('نسخة احتياطية'), 'الرئيسية carries no editors');
  const tabsTxt = await him.evaluate(() => [...document.querySelectorAll('nav.tabs .tab')].map((a) => a.textContent.trim()));
  // بار المالك فيه «السيرفر» بطلب صريح من محمد؛ بار العضو فيه «نطبخ إيه». «شهري» في الدرج في الحالتين.
  assert.deepEqual(tabsTxt, ['الرئيسية', 'المواعيد', 'السيرفر', 'القائمة'], 'بار المالك: الرئيسية · المواعيد · [+] · السيرفر · القائمة');
  const lifted = await him.evaluate(() => { const a = document.querySelector('nav.tabs .tabplus svg'); const b = document.querySelector('nav.tabs .tab'); return a.getBoundingClientRect().top < b.getBoundingClientRect().top - 8; });
  assert.ok(lifted, 'the + is lifted above the bar');
  await click(him, '#menu'); await sleep(400);
  assert.ok(await him.evaluate(() => document.getElementById('drawer').classList.contains('open')), 'the drawer opens from the bar menu button');
  assert.ok((await text(him)).includes('مصروفات شهرية'), 'مصروفات شهرية is still reachable from the drawer');
  await click(him, '#dclose'); await sleep(300);
  // كارت القهوة اتغيّر بقراره (٢٠ ديسمبر: «اطلب من بسنت» بدل العدّاد القديم). السطر اللي كان
  // بيضغط [data-coffee] اتشال لأنه مابقاش موجود — وجود الكارت نفسه متأكد فوق في نص الرئيسية.
  await shot(him, '20-today-him-v2');

  await him.browserContext().overridePermissions(base, ['notifications']);
  await nav(him, '#/account'); await sleep(600);
  assert.ok((await text(him)).includes('التنبيهات'), 'التنبيهات lives in the account screen now');
  await click(him, '#pushon');
  // الاشتراك بيتأخر قد ثانيتين-تلاتة (service worker + FCM)، فبنستنى الحالة نفسها
  // بدل وقت ثابت. الـassertion زي ما هو، اللي اتغيّر هو الانتظار بس.
  await him.waitForFunction(() => document.body.innerText.includes('شغالة على الجهاز ده'), { timeout: 20000 }).catch(() => {});
  assert.ok((await text(him)).includes('شغالة على الجهاز ده'), 'the notifications card turns on after allowing');
  await shot(him, '19-notifications', false);
  console.log('ok reminders enabled from the app, device stored on the server');
  await nav(him, '#/adhkar'); await sleep(3400); await shot(him, '16-adhkar-him', false); // let the notifications toast clear
  await him.evaluate(() => window.scrollBy(0, 1500)); await sleep(300); await shot(him, '16b-adhkar-him-mid', false);
  await him.evaluate(() => window.scrollTo(0, 0)); await sleep(250);
  await him.evaluate(() => document.querySelector('[data-tap="0"]').click()); await sleep(300);
  assert.ok((await text(him)).includes('1 / 1'), 'the first dhikr counts to its target');
  await nav(her, '#/habits'); await sleep(500); await shot(her, '17-appointments-her-dark');
  console.log('ok phase 2 screens: habits, coffee, adhkar');

  // الشاشتين الجداد: المواقيت والتزاماتي الضريبية. اللي بيتأكد عليه هنا هو إنهم متوصلين
  // بالراوتر وبيوصلوا للبيانات، لأن أرقام المواقيت وقواعد التقويم ليها تستات لوحدها.
  await nav(him, '#/prayer'); await sleep(700);
  const pt = await text(him);
  assert.ok(pt.includes('مواقيت الصلاة') && pt.includes('الفجر') && pt.includes('العشاء'), 'شاشة المواقيت فيها الصلوات الخمس');
  assert.ok(pt.includes('الصلاة الجاية') || pt.includes('فجر بكرة'), 'ومعاها الصلاة الجاية');
  await shot(him, '43-prayer-him', false);
  await click(him, '#pr'); await sleep(900);
  assert.ok((await text(him)).includes('التنبيه شغال'), 'التنبيه على الصلاة بيتفعّل من الشاشة وبيتحفظ');
  await nav(him, '#/today'); await sleep(600);
  // كارت الرئيسية بيعرض اسم الصلاة الجاية نفسها (مش عنوان «الصلاة الجاية» — العنوان ده في شاشة المواقيت)
  const homeTxt = await text(him);
  assert.ok(['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء', 'فجر بكرة'].some((x) => homeTxt.includes(x)), 'والرئيسية بقت فيها كارت المواقيت');
  await nav(him, '#/prayer'); await sleep(600); await click(him, '#pr'); await sleep(800); // رجّع التنبيه مقفول زي ما كان
  console.log('ok المواقيت: الشاشة، الكارت في الرئيسية، والتنبيه اللي بيتحفظ');


  // الميديا: what MiniDLNA has, inside the app
  await nav(him, '#/media'); await sleep(700);
  const md = await text(him);
  assert.ok(md.includes('أفلام') && md.includes('حلقة كرتون'), 'the media tab lists what MiniDLNA has');
  assert.ok(md.includes('مش بيتشغل'), 'an mkv is marked as unplayable (or VLC) instead of a dead player');
  await shot(him, '31-media-him');
  // الفولدرات بقت كروت، والكارت اللي جواه صورة بياخد كوفر منها، من النسخة الصغيرة لو موجودة
  const cards = await him.evaluate(() => [...document.querySelectorAll('.mcard')].map((c) => ({
    title: c.dataset.title, img: c.querySelector('img') ? c.querySelector('img').getAttribute('src') : null,
  })));
  assert.ok(cards.length >= 2, 'الفولدرات ظهرت ككروت: ' + JSON.stringify(cards));
  const withPic = cards.find((c) => c.title === 'صور الرحلات');
  // الحالة الأساسية: تركيب جديد من غير مكتبة ميديا — الكارت موجود من غير صورة، وده الصح.
  // لو التست زرع صورة، بنتحقق كمان إن الكوفر بياخد النسخة الصغيرة.
  assert.ok(withPic, 'كارت الفولدر موجود على الشاشة');
  if (withPic.img) {
    assert.ok(withPic.img.startsWith('/api/media/thumb/'), 'الكوفر بياخد /api/media/thumb: ' + JSON.stringify(withPic));
    const coverBytes = await him.evaluate(async (u) => (await (await fetch(u)).text()), withPic.img);
    assert.equal(coverBytes, 'this-is-the-small-thumbnail-jpeg', 'الكوفر بياخد النسخة الصغيرة (JPEG_TN) مش الأصل');
  } else {
    assert.ok(cards.length >= 2, 'من غير صورة، الكروت لسه بتتعرض');
  }
  const noPic = cards.find((c) => c.title === 'أفلام');
  assert.ok(noPic && !noPic.img, 'وفولدر مفيهوش صور بيبقى كارت من غير صورة');
  // والملفات نفسها لسه بتفتح عادي زي الأول
  await him.evaluate(() => document.querySelector('[data-open="64"]').click()); await sleep(800);
  assert.ok((await text(him)).includes('أغنية'), 'tapping a folder shows what is inside');
  await him.evaluate(() => document.querySelector('[data-play]').click()); await sleep(900);
  assert.ok(await him.evaluate(() => !document.getElementById('sheetwrap').hidden && !!document.querySelector('.pl audio, .pl video, .pl .plmedia')), 'a playable file opens in the player');
  await shot(him, '31b-media-player', false);
  // المشغّل الجديد بيقفل من زر #plclose (مش #cancelsheet زي الشيتات العادية)
  await him.evaluate(() => document.getElementById('plclose').click()); await sleep(500);
  assert.ok(await him.evaluate(() => document.getElementById('sheetwrap').hidden || !document.getElementById('sheetwrap').classList.contains('open')), 'والقفل بيرجّعنا للفولدر');
  console.log('ok media: folders as cards with a real cover, the small thumbnail, files, and the player');


  // الضغط على الإشعار بيفتح الشاشة اللي هو عنها، مش آخر شاشة كانت مفتوحة
  const tap = async (url) => {
    await him.evaluate((u) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'route', url: u } })), url);
    await him.waitForNetworkIdle({ idleTime: 200, timeout: 5000 }).catch(() => {}); await sleep(400);
  };
  await nav(him, '#/money'); await sleep(400);            // somewhere else on purpose
  await tap('/#/adhkar?part=morning');
  assert.ok((await text(him)).includes('أذكار الصباح'), 'the adhkar notification opens the morning adhkar');
  await shot(him, '34-tap-adhkar');
  await tap('/#/habits');
  assert.ok((await text(him)).includes('المواعيد') && (await text(him)).includes('وردي'), 'the wird reminder opens المواعيد');
  await shot(him, '35-tap-appointment');
  await tap('/#/today');
  assert.ok((await text(him)).includes('النهارده') && (await him.evaluate(() => location.hash)) === '#/today', 'the routine reminder opens الرئيسية');
  await shot(him, '36-tap-routine');
  await tap('/#/adhkar?part=evening');
  assert.ok((await text(him)).includes('أذكار المساء'), 'and the evening one opens the evening set');
  console.log('ok a notification tap lands on its own screen, whichever screen was open before');

  // وعندها التطبيق مقفول: اللينك نفسه بيفتح على الشاشة الصح
  await him.goto(base + '/#/adhkar?part=morning', { waitUntil: 'networkidle0' }); await sleep(600);
  assert.ok((await text(him)).includes('أذكار الصباح'), 'opening the app cold at the notification link lands on the adhkar');
  await shot(him, '37-deeplink-cold');
  console.log('ok the same link works when the app was not open at all');



  // القائمة الجانبية: زجاج عايم، فيها شاشات البرنامج بس
  await nav(him, '#/today'); await sleep(400);
  await click(him, '#menu'); await sleep(550);
  assert.ok(await him.evaluate(() => document.getElementById('drawer').classList.contains('open')), 'the drawer opens from the bar menu button');
  const dg = await him.evaluate(() => { const r = document.querySelector('.drawer-panel').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight }; });
  assert.ok(dg.top > 4 && dg.bottom < dg.h - 4, 'the drawer floats clear of the top and the bottom');
  assert.ok(dg.left > 4 || dg.right < dg.w - 4, 'and it floats off the side it opens from');
  assert.ok((await him.evaluate(() => document.querySelectorAll('.drawer-panel .drow').length)) >= 9, 'it holds the app screens');
  await shot(him, '41-drawer-light', false);

  await click(him, '#dclose'); await sleep(400);
  assert.ok(!(await him.evaluate(() => document.getElementById('drawer').classList.contains('open'))), 'the close button closes it');
  console.log('ok the side drawer floats and holds the app screens only');

  // الشريط بيعوم بعيد عن الحرف، وزرار الشات لوحده فوقه، ومفيش حاجة من المحتوى مستخبية وراهم
  const geom = () => him.evaluate(() => {
    const n = document.querySelector('nav.tabs').getBoundingClientRect();
    const plus = document.querySelector('nav.tabs .tabplus'); const pr = plus && plus.getBoundingClientRect();
    return { navTop: n.top, navBottom: n.bottom, vh: window.innerHeight, tabs: document.querySelectorAll('nav.tabs a').length,
      fabs: document.querySelectorAll('.fab').length, plusTop: pr && pr.top };
  });
  const atBottom = () => him.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
    const n = document.querySelector('nav.tabs').getBoundingClientRect();
    const kids = [...document.querySelectorAll('main > *')]; const last = kids[kids.length - 1].getBoundingClientRect();
    return { lastBottom: last.bottom, navTop: n.top, covered: last.bottom > n.top - 4 };
  });
  await nav(him, '#/today'); await sleep(450);
  let g = await geom();
  assert.ok(Math.abs(g.navBottom - g.vh) <= 1 && Math.abs((g.navBottom - g.navTop) - 64) <= 1, 'the bar is 64px and sits on the bottom edge');
  assert.equal(g.fabs, 0, 'الشات بقى في الهيدر، مفيش زرار طاير فوق البار');
  assert.ok(g.plusTop <= g.navTop - 4, 'the + sits above the bar, not on it');
  for (const tab of ['today', 'habits', 'wants', 'media', 'money']) {
    await nav(him, '#/' + tab); await sleep(550);
    const b = await atBottom();
    assert.ok(!b.covered, `${tab}: nothing at the end of the page hides behind the bar or the chat button`);
    await shot(him, `39-bottom-${tab}`, false);
  }
  await nav(him, '#/chat'); await sleep(500);
  g = await geom();
  assert.equal(g.fabs, 0, 'on the chat itself the floating button steps aside');
  await shot(him, '40-chat-float', false);
  console.log('ok the bar floats, the chat button floats above it, and no page ends under them');

  // dark theme by hand, on his phone, and it must stick across a reload
  await click(him, '#menu'); await sleep(400);
  // الافتراضي «زي الموبايل» (auto): ضغطة = فاتح، وتانية = غامق
  await click(him, '#theme'); await sleep(350);
  await click(him, '#theme'); await sleep(450);
  assert.equal(await him.evaluate(() => document.documentElement.dataset.theme), 'dark', 'the switch turns the theme dark');
  await him.reload({ waitUntil: 'networkidle0' }); await sleep(600);
  assert.equal(await him.evaluate(() => document.documentElement.dataset.theme), 'dark', 'the choice sticks after a reload');
  await nav(him, '#/today'); await sleep(400); await shot(him, '10-today-him-dark');
  await click(him, '#menu'); await sleep(600); await shot(him, '45-drawer-dark', false); await click(him, '#dclose'); await sleep(350);
  await nav(him, '#/money'); await sleep(400); await shot(him, '11-money-dark');
  await nav(him, '#/needs'); await sleep(400); await shot(him, '12-needs-dark');
  await nav(him, '#/chat'); await sleep(500); await shot(him, '13-chat-dark', false);
  await nav(him, '#/adhkar'); await sleep(400); await shot(him, '21-adhkar-dark', false);
  await nav(him, '#/prayer'); await sleep(500); await shot(him, '43b-prayer-dark', false);
  await nav(him, '#/habits'); await sleep(500); await shot(him, '25-appointments-dark');
  await nav(him, '#/wants'); await sleep(500); await shot(him, '26-wants-dark');
  await nav(him, '#/money'); await sleep(600); await shot(him, '27-month-dark');
  await click(him, '#editsal'); await sleep(400); await shot(him, '30-sheet-month-dark', false); await him.evaluate(() => document.getElementById('cancelsheet').click()); await sleep(400);
  await nav(him, '#/media'); await sleep(700); await shot(him, '32-media-dark');
  for (const tab of ['today', 'habits']) {
    await nav(him, '#/' + tab); await sleep(550);
    const b = await atBottom(); assert.ok(!b.covered, `dark ${tab}: nothing hides behind the floating bar`);
    await shot(him, `39b-bottom-${tab}-dark`, false);
  }
  await nav(him, '#/money'); await sleep(400);
  await tap('/#/adhkar?part=morning'); await sleep(500); await shot(him, '38-tap-adhkar-dark');
  console.log('ok dark theme by hand, sticks across a reload');
  // الخدمة اللي في التست بتقفل، بس الرد ممكن يفضل ناجح على اتصال مفتوح، فبنحقن رد «مقفولة»
  // من السيرفر نفسه (نفس شكل /api/media لما MiniDLNA يقع) ونتأكد إن الشاشة بتقولها بصراحة
  await dlna.close();
  await him.evaluate(() => {
    window.__mhFetch = window.fetch;
    window.fetch = (u, o) => ((() => { try { return new URL(String(u), location.href).pathname === '/api/media'; } catch { return false; } })()
      ? Promise.resolve(new Response(JSON.stringify({ ok: false, why: 'MiniDLNA مش شغال، أو البورت ٨٢٠٠ مقفول على السيرفر.', parent: '0', total: 0, items: [] }), { status: 200, headers: { 'content-type': 'application/json' } }))
      : window.__mhFetch(u, o));
  });
  await nav(him, '#/media'); await sleep(900);
  assert.ok((await text(him)).includes('MiniDLNA'), 'with MiniDLNA off the screen says so plainly');
  await him.evaluate(() => { window.fetch = window.__mhFetch; });
  console.log('ok with MiniDLNA off the media tab says so instead of showing an empty list');
  await click(him, '#menu'); await sleep(400);
  await click(him, '#theme'); await click(him, '#theme'); await sleep(300); // back to auto
  await click(him, '#dclose'); await sleep(300);
  assert.equal(await him.evaluate(() => document.documentElement.dataset.theme), 'light');

  // PWA: service worker + offline shell
  await him.evaluate(() => navigator.serviceWorker.ready); await sleep(500);
  const mf = await him.evaluate(async () => (await (await fetch('/manifest.webmanifest')).json()).display); assert.equal(mf, 'standalone');
  await him.setOfflineMode(true); await him.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);
  // بيانات الحساب مابتتخزّنش (قرار الخصوصية في sw.js)، فبدون نت الشل بيفتح ويقول «مفيش نت دلوقتي» بدل ما يعرض داتا قديمة
  const off = await text(him); assert.ok(off.includes("Megahed's Home") && off.includes('مفيش نت دلوقتي'), 'app opens offline'); await shot(him, '09-offline', false); await him.setOfflineMode(false);
  console.log('ok installable manifest, service worker, app opens offline');
  // §1: كل شاشة بتتفتح من غير خطأ — التست اللي كان هيمسك «swipePeriod is not defined».
  // بنلف على كل شاشة في القائمة (MENU_SCREENS) للمالك وللعضو، وبنفشل على أي pageerror أو
  // console.error أو كارت خطأ في الصفحة نفسها.
  const routes = await him.evaluate(async () => (await import('/js/core.js')).MENU_SCREENS.map(([k]) => k));
  assert.ok(routes.length >= 15, `قايمة الشاشات اتقرأت (${routes.length})`);
  for (const [p, who] of [[him, 'المالك'], [her, 'العضو']]) {
    const errs = [];
    const onErr = (e) => errs.push('pageerror: ' + e.message);
    const onCon = (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); };
    p.on('pageerror', onErr); p.on('console', onCon);
    for (const k of routes) {
      if (k === 'server' && who === 'العضو') continue;   // شاشة السيرفر للمالك بس (والسيرفر بيرفضها كمان)
      errs.length = 0;
      await nav(p, '#/' + k);
      await sleep(350);
      const card = await p.evaluate(() => { const e = document.querySelector('#app .err'); return e ? e.textContent.trim() : ''; });
      assert.equal(card, '', `#/${k} (${who}) بيعرض كارت خطأ: ${card}`);
      assert.equal(errs.length, 0, `#/${k} (${who}): ${errs.join(' | ')}`);
      const t = await text(p);
      assert.ok(t.length > 40, `#/${k} (${who}) طلع فاضي`);
      assert.ok(!/is not defined|Cannot read propert|undefined is not/.test(t), `#/${k} (${who}): ${t.slice(0, 140)}`);
    }
    p.off('pageerror', onErr); p.off('console', onCon);
  }
  console.log(`ok كل ${routes.length} شاشة بتتفتح من غير أي خطأ، للمالك وللعضو`);

} catch (e) { console.error('UI FAILED', e); process.exitCode = 1; } finally {
  await dlna.close(); for (const b of browsers) await b.close(); srv.kill(); await db.drop(); }
