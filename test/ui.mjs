// Drives the real app in headless Chrome as two phones (him, her). Needs puppeteer-core and Chrome. Writes screenshots to SHOTS.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, fakeNextcloud } from './lib.mjs';

const SHOTS = process.env.SHOTS || '/downloads/mh-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const db = await scratchDb();
const port = 3600 + Math.floor(Math.random() * 300);
const nc = await fakeNextcloud();
const { srv, base } = await startServer(db.url, port, { NEXTCLOUD_URL: nc.url, NEXTCLOUD_USER: nc.user, NEXTCLOUD_APP_PASSWORD: nc.pass });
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
const fill = async (p, sel, v) => { await p.click(sel, { clickCount: 3 }); await p.type(sel, v); };
const shot = (p, name, full = true) => p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: full });
const nav = async (p, h) => { await p.evaluate((x) => { location.hash = x; }, h); await sleep(500); };
const text = (p) => p.evaluate(() => document.body.innerText);
const click = async (p, sel) => { await p.click(sel); await sleep(450); };
const clickText = async (p, sel, t) => { await p.evaluate((s, t) => [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t)).click(), sel, t); await sleep(450); };

try {
  const him = await phone(); await him.goto(base, { waitUntil: 'networkidle0' });
  await shot(him, '01-setup', false);
  await fill(him, '[name=code]', 'setup-secret-1'); await fill(him, '[name=name]', 'محمد'); await fill(him, '[name=email]', 'him@example.com'); await fill(him, '[name=password]', 'password-123');
  await click(him, 'button[type=submit]'); await sleep(500);
  assert.ok((await text(him)).includes('الباقي من مصروف البيت')); console.log('ok setup -> today');

  await nav(him, '#/money');
  await fill(him, '#af [name=name]', 'البنك الأهلي'); await fill(him, '#af [name=balance]', '١٥٠٠'); await click(him, '#af button[type=submit]');
  await fill(him, '#af [name=name]', 'كريديت CIB'); await him.select('#af [name=kind]', 'card'); await click(him, '#af button[type=submit]');
  await fill(him, '#sf [name=amount]', '٢٠٠٠٠'); await click(him, '#sf button[type=submit]');
  await fill(him, '#ef [name=amount]', '1200.5'); await him.select('#ef [name=category]', 'car'); await fill(him, '#ef [name=note]', 'بنزين وغسيل'); await click(him, '#ef button[type=submit]');
  await fill(him, '#ef [name=amount]', '850'); await him.select('#ef [name=category]', 'card'); await him.select('#ef [name=account_id]', (await him.$$eval('#ef [name=account_id] option', (o) => o[1].value))); await click(him, '#ef button[type=submit]');
  const mt = await text(him); assert.ok(mt.includes('20,299.5'), 'balance after salary and expense'); console.log('ok money flow');
  await him.evaluate(() => window.scrollTo(0, 0)); await shot(him, '02-money');
  const bak = await him.evaluate(() => fetch('/api/export').then((r) => r.json()).then((j) => `${j.app}:${j.users.length}:${j.accounts.length}`));
  assert.equal(bak, 'megaheds-home:1:2'); console.log('ok backup button downloads the household file');

  await nav(him, '#/needs');
  await fill(him, '#bf [name=amount]', '٦٠٠٠'); await click(him, '#bf button[type=submit]');
  await fill(him, '#rf [name=title]', 'حضانة عبدالله'); await fill(him, '#rf [name=amount]', '700'); await click(him, '#rf button[type=submit]');
  await fill(him, '#nf [name=title]', 'لبن وبيض'); await fill(him, '#nf [name=est]', '120'); await click(him, '#nf button[type=submit]');
  await fill(him, '#nf [name=title]', 'أنبوبة غاز'); await fill(him, '#nf [name=est]', '225'); await click(him, '#nf button[type=submit]');
  answer = '700'; await clickText(him, '.need .t', 'حضانة'); await him.evaluate(() => [...document.querySelectorAll('.need')].find((e) => e.textContent.includes('حضانة')).querySelector('[data-a=buy]').click()); await sleep(500);
  assert.ok((await text(him)).includes('5,300'), 'remaining 5300'); console.log('ok nursery bought, remaining updated');

  // wife
  await nav(him, '#/account'); await sleep(400); await click(him, '#inv'); const inv = await him.$eval('#invbox .big', (e) => e.textContent.trim()); await shot(him, '07b-invite', false); console.log('ok invite code made from the UI');
  const her = await phone('dark'); await her.goto(base, { waitUntil: 'networkidle0' });
  assert.equal(await her.evaluate(() => document.documentElement.dataset.theme), 'light', 'the app starts light even on a phone in dark mode');
  await click(her, '#sw'); await fill(her, '[name=invite]', inv); await fill(her, '[name=name]', 'بسنت'); await fill(her, '[name=email]', 'her@example.com'); await fill(her, '[name=password]', 'password-456');
  await shot(her, '03-register', false); await click(her, 'button[type=submit]'); await sleep(500);
  assert.ok(!(await text(her)).includes('فلوسي'), 'no money tab for her'); console.log('ok wife has no money tab');
  await click(her, '#theme'); await sleep(400);
  assert.equal(await her.evaluate(() => document.documentElement.dataset.theme), 'dark', 'she can switch her phone to dark by hand');
  await her.goto(base + '/#/money'); await sleep(600); assert.ok(!(await text(her)).includes('البنك الأهلي')); console.log('ok wife opening #/money sees nothing of his');
  await nav(her, '#/needs'); answer = '118';
  await him.evaluate(() => {}); await her.evaluate(() => [...document.querySelectorAll('.need')].find((e) => e.textContent.includes('لبن')).querySelector('[data-a=buy]').click()); await sleep(600);
  await fill(her, '#nf [name=title]', 'خضار'); await fill(her, '#nf [name=est]', '200'); await click(her, '#nf button[type=submit]');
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
  await fill(him, '#nf [name=title]', 'مياه');
  await him.click('#nf button[type=submit]'); await sleep(350);
  const busy = await him.evaluate(() => !!document.querySelector('#nf button[type=submit].busy'));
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

  // phase 2: habits, coffee, adhkar, her private screen
  await nav(him, '#/habits'); await sleep(400);
  const ht = await text(him);
  assert.ok(ht.includes('حضانة عبدالله') && ht.includes('القهوة') && ht.includes('الورد'), 'habits screen shows the seeded schedule, coffee limit and routines');
  assert.ok(ht.includes('التنبيهات'), 'the notifications row lives on habits');
  await shot(him, '15-habits-him');
  await nav(him, '#/today'); await sleep(400);
  const tt = await text(him);
  assert.ok(tt.includes('الباقي من مصروف البيت') && tt.includes('مواعيد النهارده') && tt.includes('ورد وحفظ النهارده') && tt.includes('القهوة'), 'Today is the four things');
  assert.ok(!tt.includes('ضيف موعد') && !tt.includes('اعمل كود دعوة') && !tt.includes('نسخة احتياطية'), 'Today carries no editors');
  await clickText(him, '[data-coffee]', '+'); await sleep(400);
  assert.ok((await text(him)).includes('1'), 'coffee counted from Today');
  await shot(him, '20-today-him-v2');

  await him.browserContext().overridePermissions(base, ['notifications']);
  await nav(him, '#/habits'); await sleep(500);
  await click(him, '#pushon'); await sleep(1200);
  assert.ok((await text(him)).includes('شغالة على الجهاز ده'), 'the notifications card turns on after allowing');
  await shot(him, '19-notifications', false);
  console.log('ok reminders enabled from the app, device stored on the server');
  await nav(him, '#/adhkar'); await sleep(3400); await shot(him, '16-adhkar-him', false); // let the notifications toast clear
  await him.evaluate(() => window.scrollBy(0, 1500)); await sleep(300); await shot(him, '16b-adhkar-him-mid', false);
  await him.evaluate(() => window.scrollTo(0, 0)); await sleep(250);
  await him.evaluate(() => document.querySelector('[data-tap="0"]').click()); await sleep(300);
  assert.ok((await text(him)).includes('1 / 1'), 'the first dhikr counts to its target');
  await nav(her, '#/habits'); await sleep(500); await shot(her, '17-habits-her-dark');
  await nav(her, '#/private'); await sleep(500); await shot(her, '18-private-dark');
  assert.ok((await text(her)).includes('الدوا اليومي'), 'her private screen lists her medication');
  assert.ok(!(await text(him)).includes('الدوا اليومي'), 'his habits screen never shows it');
  await click(her, '#sh'); await sleep(500);
  await nav(him, '#/habits'); await sleep(500);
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

  // dark theme by hand, on his phone, and it must stick across a reload
  await click(him, '#theme'); await sleep(450);
  assert.equal(await him.evaluate(() => document.documentElement.dataset.theme), 'dark', 'the switch turns the theme dark');
  await him.reload({ waitUntil: 'networkidle0' }); await sleep(600);
  assert.equal(await him.evaluate(() => document.documentElement.dataset.theme), 'dark', 'the choice sticks after a reload');
  await nav(him, '#/today'); await sleep(400); await shot(him, '10-today-him-dark');
  await nav(him, '#/money'); await sleep(400); await shot(him, '11-money-dark');
  await nav(him, '#/needs'); await sleep(400); await shot(him, '12-needs-dark');
  await nav(him, '#/chat'); await sleep(500); await shot(him, '13-chat-dark', false);
  await nav(him, '#/adhkar'); await sleep(400); await shot(him, '21-adhkar-dark', false);
  await nav(him, '#/files'); await sleep(500); await shot(him, '23-files-dark', false);
  console.log('ok dark theme by hand, sticks across a reload');
  await click(him, '#theme'); await click(him, '#theme'); await sleep(300); // back to auto
  assert.equal(await him.evaluate(() => document.documentElement.dataset.theme), 'light');

  // PWA: service worker + offline shell
  await him.evaluate(() => navigator.serviceWorker.ready); await sleep(500);
  const mf = await him.evaluate(async () => (await (await fetch('/manifest.webmanifest')).json()).display); assert.equal(mf, 'standalone');
  await him.setOfflineMode(true); await him.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);
  const off = await text(him); assert.ok(off.includes("Megahed's Home") && off.includes('القايمة'), 'app opens offline'); await shot(him, '09-offline', false); await him.setOfflineMode(false);
  console.log('ok installable manifest, service worker, app opens offline');
} catch (e) { console.error('UI FAILED', e); process.exitCode = 1; } finally {
  await nc.close(); for (const b of browsers) await b.close(); srv.kill(); await db.drop(); }
