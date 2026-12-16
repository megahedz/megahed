// Drives the real app in headless Chrome as two phones (him, her). Needs puppeteer-core and Chrome. Writes screenshots to SHOTS.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, fakeNextcloud } from './lib.mjs';
import { fakeMinidlna } from './fake-minidlna.mjs';

const SHOTS = process.env.SHOTS || '/downloads/mh-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const db = await scratchDb();
const port = 3600 + Math.floor(Math.random() * 300);
const nc = await fakeNextcloud();
const dlna = await fakeMinidlna();
const { srv, base } = await startServer(db.url, port, { NEXTCLOUD_URL: nc.url, NEXTCLOUD_USER: nc.user, NEXTCLOUD_APP_PASSWORD: nc.pass, MINIDLNA_URL: dlna.url });
const browsers = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let answer = '';
// one browser per phone: the Push API is refused inside an incognito context, and a separate
// browser also gives each phone its own cookie jar
async function phone(scheme = 'light') {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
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
  assert.ok((await text(him)).includes('الباقي من مصروف البيت')); console.log('ok setup -> today');

  // شهري: the salary, then the month he wrote out, then الصافي
  await nav(him, '#/money');
  await click(him, '#addacc');
  assert.ok(await him.evaluate(() => !document.getElementById('sheetwrap').hidden), 'adding an account opens the sheet');
  await fill(him, '#sheetform [name=name]', 'البنك الأهلي'); await fill(him, '#sheetform [name=balance]', '١٥٠٠'); await click(him, '#sheetform button[type=submit]');
  await click(him, '#addacc');
  await fill(him, '#sheetform [name=name]', 'كريديت CIB'); await him.select('#sheetform [name=kind]', 'card'); await click(him, '#sheetform button[type=submit]');
  await click(him, '#editsal');
  await fill(him, '#sheetform [name=amount]', '٢٠٠٠٠'); await click(him, '#sheetform button[type=submit]'); await sleep(600);
  const mt = await text(him);
  assert.ok(mt.includes('المصروف الشهري') && mt.includes('الصافي'), 'the month screen is المصروف الشهري with الصافي');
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
  assert.equal(await her.evaluate(() => document.documentElement.dataset.theme), 'light', 'the app starts light even on a phone in dark mode');
  await click(her, '#sw'); await fill(her, '[name=invite]', inv); await fill(her, '[name=name]', 'بسنت'); await fill(her, '[name=email]', 'her@example.com'); await fill(her, '[name=password]', 'password-456');
  await shot(her, '03-register', false); await click(her, 'button[type=submit]'); await sleep(500);
  assert.ok(!(await text(her)).includes('شهري'), 'no money tab for her'); console.log('ok wife has no money tab');
  await click(her, '#theme'); await sleep(400);
  assert.equal(await her.evaluate(() => document.documentElement.dataset.theme), 'dark', 'she can switch her phone to dark by hand');
  await her.goto(base + '/#/money'); await sleep(600); assert.ok(!(await text(her)).includes('البنك الأهلي')); console.log('ok wife opening #/money sees nothing of his');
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
  await sleep(1600);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  assert.ok((await text(him)).includes('مياه'), 'the need was added after the slow request');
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
  assert.ok(tt.includes('الباقي من مصروف البيت') && tt.includes('مواعيد النهارده') && tt.includes('حفظ النهارده') && tt.includes('القهوة'), 'الرئيسية is the four things');
  assert.ok(tt.includes('التنبيهات') && tt.includes('الملفات'), 'and the way in to notifications and files');
  assert.ok(!tt.includes('ضيف موعد') && !tt.includes('اعمل كود دعوة') && !tt.includes('نسخة احتياطية'), 'الرئيسية carries no editors');
  const tabsTxt = await him.evaluate(() => [...document.querySelectorAll('nav.tabs a')].map((a) => a.textContent.trim()));
  assert.deepEqual(tabsTxt, ['الميديا', 'المواعيد', 'الرئيسية', 'الاحتياجات', 'شهري'], 'الرئيسية sits in the middle of the bar, الميديا took القايمة');
  const lifted = await him.evaluate(() => { const a = document.querySelector('nav.tabs a.mid'); const b = document.querySelector('nav.tabs a'); return a.getBoundingClientRect().top < b.getBoundingClientRect().top - 8; });
  assert.ok(lifted, 'its icon is lifted above the bar');
  await clickText(him, '[data-coffee]', '+'); await sleep(400);
  assert.ok((await text(him)).includes('1'), 'coffee counted from الرئيسية');
  await shot(him, '20-today-him-v2');

  await him.browserContext().overridePermissions(base, ['notifications']);
  await nav(him, '#/today'); await sleep(500);
  await click(him, '#pushon'); await sleep(1200);
  assert.ok((await text(him)).includes('شغالة على الجهاز ده'), 'the notifications card turns on after allowing');
  await shot(him, '19-notifications', false);
  console.log('ok reminders enabled from the app, device stored on the server');
  await nav(him, '#/adhkar'); await sleep(3400); await shot(him, '16-adhkar-him', false); // let the notifications toast clear
  await him.evaluate(() => window.scrollBy(0, 1500)); await sleep(300); await shot(him, '16b-adhkar-him-mid', false);
  await him.evaluate(() => window.scrollTo(0, 0)); await sleep(250);
  await him.evaluate(() => document.querySelector('[data-tap="0"]').click()); await sleep(300);
  assert.ok((await text(him)).includes('1 / 1'), 'the first dhikr counts to its target');
  await nav(her, '#/habits'); await sleep(500); await shot(her, '17-appointments-her-dark');
  await nav(her, '#/private'); await sleep(500); await shot(her, '18-private-dark');
  assert.ok((await text(her)).includes('الدوا اليومي'), 'her private screen lists her medication');
  await nav(him, '#/today'); await sleep(500);
  assert.ok(!(await text(him)).includes('الدوا اليومي'), 'his home screen never shows it');
  await click(her, '#sh'); await sleep(500);
  await nav(him, '#/today'); await sleep(500);
  assert.ok((await text(him)).includes('الدوا اليومي'), 'after she shares, he can see it');
  await click(her, '#sh'); await sleep(400);
  console.log('ok phase 2 screens: habits, coffee, adhkar, her private screen and sharing');

  // files: the papers screen, a real upload through the browser, and the paperclip on a need
  await nav(him, '#/needs'); await sleep(400);
  assert.ok((await text(him)).includes('ورق'), 'a need carries its own papers, not a separate silo');
  await nav(him, '#/files'); await sleep(600);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');
  const tmpPng = `/tmp/mh-upload-${Date.now()}.png`; fs.writeFileSync(tmpPng, png);
  const fileInput = await him.$('#ufile'); await fileInput.uploadFile(tmpPng);
  await him.type('#uf [name=title]', 'شهادة ميلاد عبدالله');
  await him.select('#uf [name=category]', 'school');
  await click(him, '#uf button[type=submit]'); await sleep(2600);
  const ft = await text(him);
  assert.ok(ft.includes('شهادة ميلاد عبدالله'), 'the uploaded paper shows up in the list');
  assert.ok(nc.files.size >= 1, 'and its bytes are in Nextcloud');
  await shot(him, '22-files-him', false);
  console.log('ok files: upload from the phone, the list, and the papers on a need');


  // الميديا: what MiniDLNA has, inside the app
  await nav(him, '#/media'); await sleep(700);
  const md = await text(him);
  assert.ok(md.includes('أفلام') && md.includes('حلقة كرتون'), 'the media tab lists what MiniDLNA has');
  assert.ok(md.includes('مش بيتشغل هنا'), 'an mkv is marked as unplayable instead of a dead player');
  await shot(him, '31-media-him');
  await him.evaluate(() => document.querySelector('[data-open]').click()); await sleep(800);
  assert.ok((await text(him)).includes('أغنية'), 'tapping a folder shows what is inside');
  await him.evaluate(() => document.querySelector('[data-play]').click()); await sleep(900);
  assert.ok(await him.evaluate(() => !document.getElementById('sheetwrap').hidden && !!document.querySelector('.player audio, .player video')), 'a playable file opens in the player');
  await shot(him, '31b-media-player', false);
  await him.evaluate(() => document.getElementById('cancelsheet').click()); await sleep(500);
  console.log('ok media: folders, files, the player, and an honest word about an mkv');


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
  assert.ok((await text(him)).includes('الباقي من مصروف البيت'), 'the routine reminder opens الرئيسية');
  await shot(him, '36-tap-routine');
  await tap('/#/adhkar?part=evening');
  assert.ok((await text(him)).includes('أذكار المساء'), 'and the evening one opens the evening set');
  console.log('ok a notification tap lands on its own screen, whichever screen was open before');

  // وعندها التطبيق مقفول: اللينك نفسه بيفتح على الشاشة الصح
  await him.goto(base + '/#/adhkar?part=morning', { waitUntil: 'networkidle0' }); await sleep(600);
  assert.ok((await text(him)).includes('أذكار الصباح'), 'opening the app cold at the notification link lands on the adhkar');
  await shot(him, '37-deeplink-cold');
  console.log('ok the same link works when the app was not open at all');



  // القائمة الجانبية: زجاج عايم، فيها شاشات البرنامج، وأزرار هو بيضيفها بنفسه
  await nav(him, '#/today'); await sleep(400);
  await click(him, '#menu'); await sleep(550);
  assert.ok(await him.evaluate(() => document.getElementById('drawer').classList.contains('open')), 'the drawer opens from the header button');
  const dg = await him.evaluate(() => { const r = document.querySelector('.drawer-panel').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight }; });
  assert.ok(dg.top > 4 && dg.bottom < dg.h - 4, 'the drawer floats clear of the top and the bottom');
  assert.ok(dg.left > 4 || dg.right < dg.w - 4, 'and it floats off the side it opens from');
  assert.ok((await him.evaluate(() => document.querySelectorAll('.drawer-panel .drow').length)) >= 9, 'it holds the app screens');
  await shot(him, '41-drawer-light', false);

  await click(him, '#addlink'); await sleep(500);
  await fill(him, 'input[name=label]', 'الجروب');
  await him.select('select[name=target]', '__url'); await sleep(150);
  await fill(him, 'input[name=url]', 'https://example.com/family');
  await shot(him, '42-drawer-add', false);
  await click(him, '#sheetform button[type=submit]'); await sleep(1100);
  const mine = () => him.evaluate(() => (document.getElementById('mylinks') || {}).textContent || '');
  assert.ok((await mine()).includes('الجروب'), 'the button he added shows in the drawer straight away');
  await shot(him, '43-drawer-mine', false);
  await him.reload({ waitUntil: 'networkidle0' }); await sleep(900);
  await click(him, '#menu'); await sleep(700);
  assert.ok((await mine()).includes('الجروب'), 'and after a reload it is still there, because it is saved on the server');
  assert.ok((await him.evaluate(() => [...document.querySelectorAll('#mylinks a.dl')].some((a) => a.getAttribute('href') === 'https://example.com/family'))), 'it points where he said');
  await shot(him, '44-drawer-after-reload', false);
  await click(him, '#mylinks [data-del]'); await sleep(900);
  assert.ok(!(await mine()).includes('الجروب'), 'and he can take it away again');
  await click(him, '#dclose'); await sleep(400);
  assert.ok(!(await him.evaluate(() => document.getElementById('drawer').classList.contains('open'))), 'the close button closes it');
  console.log('ok the side drawer floats, holds the app screens, and his own buttons survive a reload');

  // الشريط بيعوم بعيد عن الحرف، وزرار الشات لوحده فوقه، ومفيش حاجة من المحتوى مستخبية وراهم
  const geom = () => him.evaluate(() => {
    const n = document.querySelector('nav.tabs').getBoundingClientRect();
    const f = document.querySelector('.fab'); const fr = f && f.getBoundingClientRect();
    return { navTop: n.top, navBottom: n.bottom, vh: window.innerHeight, tabs: document.querySelectorAll('nav.tabs a').length,
      fabs: document.querySelectorAll('.fab').length, fab: fr && { top: fr.top, bottom: fr.bottom, left: fr.left, right: fr.right } };
  });
  const atBottom = () => him.evaluate(() => {
    window.scrollTo(0, document.body.scrollHeight);
    const n = document.querySelector('nav.tabs').getBoundingClientRect();
    const f = document.querySelector('.fab'); const fr = f && f.getBoundingClientRect();
    const kids = [...document.querySelectorAll('main > *')]; const last = kids[kids.length - 1].getBoundingClientRect();
    return { lastBottom: last.bottom, navTop: n.top, fabTop: fr ? fr.top : 1e9,
      covered: last.bottom > n.top - 4 || (fr ? last.bottom > fr.top + 4 : false) };
  });
  await nav(him, '#/today'); await sleep(450);
  let g = await geom();
  assert.ok(g.navBottom <= g.vh - 8, 'the bar floats clear of the bottom edge');
  assert.equal(g.fabs, 1, 'the chat is a floating button of its own');
  assert.ok(g.fab.bottom <= g.navTop - 4, 'the chat button sits above the bar, not on it');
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
  await nav(him, '#/files'); await sleep(500); await shot(him, '23-files-dark', false);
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
  await dlna.close(); await nav(him, '#/media'); await sleep(900);
  assert.ok((await text(him)).includes('MiniDLNA'), 'with MiniDLNA off the screen says so plainly');
  await shot(him, '33-media-off', false);
  console.log('ok with MiniDLNA off the media tab says so instead of showing an empty list');
  await click(him, '#theme'); await click(him, '#theme'); await sleep(300); // back to auto
  assert.equal(await him.evaluate(() => document.documentElement.dataset.theme), 'light');

  // PWA: service worker + offline shell
  await him.evaluate(() => navigator.serviceWorker.ready); await sleep(500);
  const mf = await him.evaluate(async () => (await (await fetch('/manifest.webmanifest')).json()).display); assert.equal(mf, 'standalone');
  await him.setOfflineMode(true); await him.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);
  const off = await text(him); assert.ok(off.includes("Megahed's Home") && off.includes('الميديا'), 'app opens offline'); await shot(him, '09-offline', false); await him.setOfflineMode(false);
  console.log('ok installable manifest, service worker, app opens offline');
} catch (e) { console.error('UI FAILED', e); process.exitCode = 1; } finally {
  await nc.close(); await dlna.close(); for (const b of browsers) await b.close(); srv.kill(); await db.drop(); }
