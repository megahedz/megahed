// كل شاشة بتتفتح من غير خطأ — للمالك وللعضو. ده التست اللي كان هيمسك
// «swipePeriod is not defined» في شاشة التقارير قبل ما توصل لمحمد.
// بيلف على MENU_SCREENS زي ما هي في public/js/core.js، وبيفشل على أي pageerror،
// أي console.error، أو كارت خطأ في الصفحة.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer } from './lib.mjs';

let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
const db = await scratchDb();
const port = 3660 + Math.floor(Math.random() * 80);
const { srv, base } = await startServer(db.url, port, {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browsers = [];

async function phone() {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
  browsers.push(b);
  const p = await (await b.defaultBrowserContext()).newPage();
  await p.setViewport({ width: 393, height: 873, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  p.on('dialog', (d) => d.accept());
  return p;
}
const fill = async (p, sel, v) => { await p.waitForSelector(sel, { timeout: 8000 }); await p.click(sel, { clickCount: 3 }); await p.type(sel, v); };
const text = (p) => p.evaluate(() => document.body.innerText);
const nav = async (p, h) => { await p.evaluate((x) => { if (location.hash === x) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = x; }, h); await sleep(450); };

try {
  const him = await phone();
  await him.goto(base + '/#/setup', { waitUntil: 'networkidle2' });
  await fill(him, '[name=code]', 'setup-secret-1'); await fill(him, '[name=name]', 'محمد');
  await fill(him, '[name=email]', 'him@example.com'); await fill(him, '[name=password]', 'password-123');
  await him.click('button[type=submit]'); await sleep(1200);
  // دعوة لعضو تاني من نفس الشاشة، عشان نجرّب شاشاتها كمان
  await nav(him, '#/account'); await sleep(400);
  const inv = await him.evaluate(async () => {
    const r = await fetch('/api/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    return (await r.json()).code;
  });
  const her = await phone();
  await her.goto(base + '/#/register', { waitUntil: 'networkidle2' });
  await sleep(500);
  await her.evaluate(() => { const b = document.getElementById('sw'); if (b) b.click(); });   // من دخول لتسجيل بكود دعوة
  await sleep(300);
  await fill(her, '[name=invite]', inv); await fill(her, '[name=name]', 'بسنت');
  await fill(her, '[name=email]', 'her@example.com'); await fill(her, '[name=password]', 'password-456');
  await her.click('button[type=submit]'); await sleep(1200);
  assert.equal(await her.evaluate(() => location.hash), '#/today', 'العضو دخل على الرئيسية');

  const routes = await him.evaluate(async () => (await import('/js/core.js')).MENU_SCREENS.map(([k]) => k));
  assert.ok(routes.length >= 15, `قايمة الشاشات اتقرأت (${routes.length})`);
  ok(`${routes.length} شاشة في القايمة`);

  for (const [p, who] of [[him, 'المالك'], [her, 'العضو']]) {
    const errs = [];
    const onErr = (e) => errs.push('pageerror: ' + e.message);
    const onCon = (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); };
    p.on('pageerror', onErr); p.on('console', onCon);
    const bad = [];
    for (const k of routes) {
      if (k === 'server' && who === 'العضو') continue;   // السيرفر للمالك بس (والسيرفر بيرفضه كمان)
      errs.length = 0;
      await nav(p, '#/' + k);
      const card = await p.evaluate(() => { const e = document.querySelector('#app .err'); return e ? e.textContent.trim() : ''; });
      const t = await text(p);
      if (card) bad.push(`#/${k}: كارت خطأ «${card}»`);
      else if (errs.length) bad.push(`#/${k}: ${errs.join(' | ')}`);
      else if (t.length < 40) bad.push(`#/${k}: الشاشة فاضية`);
      else if (/is not defined|Cannot read propert|undefined is not/.test(t)) bad.push(`#/${k}: ${t.slice(0, 100)}`);
    }
    p.off('pageerror', onErr); p.off('console', onCon);
    assert.deepEqual(bad, [], `${who}: شاشات وقعت — ${bad.join(' · ')}`);
    ok(`${who}: كل الشاشات بتتفتح من غير خطأ`);
  }
} finally {
  for (const b of browsers) await b.close();
  srv.kill(); await db.drop();
}
