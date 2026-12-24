// تنزيل مرفق من «ورق البيت»: في شل الأندرويد بيتسلّم لـDownloadManager (بيكمل والبرنامج مقفول)،
// وفي متصفح عادي بيروح لرابط تنزيل عادي. المهم إن الاتنين بيستخدموا **نفس مسار الملف**
// اللي العارض بيقرا منه، ومفيش مسار جديد ولا نسخة تانية من الملف.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 3995 + Math.floor(Math.random() * 4);
// خزنة المستندات: مفتاح ومجلد مؤقتين زي تست الورق نفسه
const DOCS_KEY = (await import('node:crypto')).randomBytes(32).toString('hex');
const DOCS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mhdl-'));
const { srv, base } = await startServer(db.url, port, { DOCS_KEY, DOCS_DIR, LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0' });
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  // مستند حقيقي: صفحة PDF صغيرة مرفوعة على نفس المسار اللي البرنامج بيرفع بيه
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  const qs = `?title=${encodeURIComponent('ورقة تنزيل')}&type=${encodeURIComponent('ورق')}&position=1&mime=application/pdf`;
  const up = await fetch(base + '/api/docs' + qs, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', cookie: him.cookie() }, body: pdf });
  assert.equal(up.status, 200, 'المستند اترفع');
  const docs = (await him('GET', '/api/docs')).body.documents;
  const doc = docs.find((d) => d.title === 'ورقة تنزيل');
  assert.ok(doc, 'وظهر في القايمة');
  const fileUrl = `/api/docs/${doc.id}/file/1`;
  const got = await fetch(base + fileUrl, { headers: { cookie: him.cookie() } });
  assert.equal(got.status, 200, 'مسار الملف نفسه بيرد');
  ok('المستند اترفع، ومسار الملف بيرد 200');

  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  // شل وهمي: بنسجّل اللي الجسر بياخده بدل ما ينزّل فعلاً
  await p.evaluateOnNewDocument(() => {
    window.__dl = [];
    window.MHDownload = { supported: () => true, save: (u, n) => { window.__dl.push({ u, n }); return 'queued:7'; } };
  });
  await p.goto(base + '#/docs', { waitUntil: 'networkidle0' });
  await sleep(800);
  await p.evaluate(() => { const b = [...document.querySelectorAll('[data-doc]')].find((e) => e.closest('.dcard') ? false : false) || document.querySelector('[data-doc]'); if (b) b.click(); });
  await sleep(500);
  const btn = await p.evaluate(() => { const b = document.getElementById('dget'); return b ? { url: b.dataset.url, text: b.textContent.trim() } : null; });
  assert.ok(btn, 'زرار التنزيل موجود في شيت المستند');
  assert.equal(btn.url, fileUrl, 'وبيستخدم نفس مسار الملف · ' + btn.url);
  await p.evaluate(() => document.getElementById('dget').click());
  await sleep(300);
  const calls = await p.evaluate(() => window.__dl);
  assert.equal(calls.length, 1, 'دوسة واحدة = تنزيل واحد');
  assert.equal(calls[0].u, fileUrl, 'والمسار اللي وصل للجسر هو مسار الملف');
  assert.ok(calls[0].n.includes('ورقة تنزيل'), 'والاسم من عنوان المستند · ' + calls[0].n);
  ok('في شل الأندرويد: الزرار بيسلّم مسار الملف نفسه واسمه لـDownloadManager');

  // الجسر في الأندرويد: DownloadManager + توكن الجهاز + مجلد التنزيلات
  const main = fs.readFileSync(new URL('../android/app/src/main/java/eg/megahed/home/MainActivity.java', import.meta.url), 'utf8');
  assert.ok(main.includes('"MHDownload"'), 'الجسر مسجّل باسم MHDownload');
  assert.ok(main.includes('DownloadManager.Request') && main.includes('dm.enqueue'), 'وبيستخدم DownloadManager');
  assert.ok(main.includes('addRequestHeader("Authorization", "Bearer " + tok)'), 'وبيبعت توكن الجهاز مع الطلب');
  assert.ok(main.includes('DIRECTORY_DOWNLOADS'), 'والملف بيروح مجلد التنزيلات');
  assert.ok(main.includes('VISIBILITY_VISIBLE_NOTIFY_COMPLETED'), 'وبيبان في شريط الإشعارات');
  ok('الجسر: DownloadManager + توكن الجهاز + مجلد التنزيلات + إشعار');

  // وفي متصفح عادي (مفيش جسر): رايح لرابط تنزيل عادي، مش بلوب في الميموري
  const p2 = await ctx.newPage();
  await p2.setViewport({ width: 390, height: 844 });
  await p2.goto(base + '#/docs', { waitUntil: 'networkidle0' }); await sleep(600);
  const hasBridge = await p2.evaluate(() => !!window.MHDownload);
  assert.equal(hasBridge, false, 'المتصفح مافيهوش جسر');
  const core = fs.readFileSync(new URL('../public/js/core.js', import.meta.url), 'utf8');
  assert.ok(/downloadFile/.test(core) && core.includes("a.download = name"), 'وفي المتصفح: رابط <a download> عادي');
  assert.ok(!/Blob|createObjectURL/.test(core), 'مفيش تحميل كله في الميموري');
  ok('متصفح عادي: رابط تنزيل عادي من غير تجميع الملف في الميموري');
  console.log(`\n${n} حالات عدّت`);
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { await browser.close(); srv.kill(); await db.drop(); process.exitCode = process.exitCode || 0; }
