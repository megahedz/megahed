// تحديث التطبيق من نفسه: البرنامج بيقول نسخته، وبيقدّم الملف من نفس العنوان اللي الشل متصل بيه،
// ومن غير حساب مفيش حاجة. الملف اللي بيتقدّم هو اللي مكتوب في latest.json وبس — مفيش مسارات من بره.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 3700 + Math.floor(Math.random() * 300);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-apk-'));
const apkName = 'megaheds-home-abc1234.apk';
const apkBytes = Buffer.alloc(20000, 7);
fs.writeFileSync(path.join(dir, apkName), apkBytes);
fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({
  file: apkName, sha: 'abc1234', code: 42, size: apkBytes.length, cert: 'f'.repeat(64), built_at: '2026-12-20T00:00:00+02:00',
}));

const { srv, base } = await startServer(db.url, port, { MH_APK_DIR: dir, PUBLIC_ORIGIN: 'https://megahed.tail6c6fc1.ts.net:8443' });
const him = client(base), anon = client(base);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

try {
  // حساب واحد يفتح البيت، زي أول تشغيل
  const setup = await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  assert.equal(setup.status, 200, 'الإعداد الأول');

  // 1. من غير حساب: مفيش نسخة ولا ملف
  assert.equal((await anon('GET', '/api/app/version')).status, 401, 'النسخة مش متاحة من غير حساب');
  assert.equal((await anon('GET', '/api/app/apk')).status, 401, 'والملف كمان');

  // 2. اللي على السيرفر: رقم البناء والبصمة والحجم، والرابط من نفس العنوان
  const v = (await him('GET', '/api/app/version')).body;
  assert.equal(v.available, true);
  assert.equal(v.code, 42, 'رقم البناء من latest.json');
  assert.equal(v.sha, 'abc1234', 'والكوميت');
  assert.equal(v.size, apkBytes.length, 'والحجم الحقيقي للملف');
  assert.equal(v.cert, 'f'.repeat(64), 'وبصمة المفتاح اللي الشل يقدر يطابقها');
  assert.equal(v.url, '/api/app/apk', 'والملف من نفس السيرفر، مش من صفحة تانية');
  ok('نسخة التطبيق: رقم البناء والبصمة والحجم من السيرفر نفسه');

  // 3. الملف نفسه بيتقدّم زي ما هو
  const r = await fetch(base + '/api/app/apk', { headers: { cookie: him.cookie() } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.equal(Number(r.headers.get('content-length')), apkBytes.length);
  assert.match(r.headers.get('content-disposition') || '', new RegExp(apkName.replace('.', '\\.')), 'وباسمه اللي هيظهر على الموبايل');
  const got = Buffer.from(await r.arrayBuffer());
  assert.equal(got.length, apkBytes.length, 'والملف كامل، مش صفحة خطأ');
  assert.ok(got.equals(apkBytes), 'ونفس البايتات');
  ok('ملف التحديث: بيتقدّم كامل من نفس العنوان، بنوعه واسمه');

  // 4. latest.json بيشاور على ملف بره المجلد: بيتمسك، ومفيش قراية من أي مكان تاني
  fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ file: '../server.js', sha: 'x', code: 99, size: 1 }));
  const bad = await him('GET', '/api/app/version');
  assert.equal(bad.body.available, false, 'مسار بره المجلد = مفيش نسخة');
  assert.equal((await him('GET', '/api/app/apk')).status, 404, 'ومفيش ملف');

  // 5. مفيش نسخة خالص: الشل بيسأل وبياخد «لأ» واضحة، مش خطأ
  fs.rmSync(path.join(dir, 'latest.json'));
  const none = (await him('GET', '/api/app/version')).body;
  assert.equal(none.available, false, 'من غير ملف = مفيش نسخة');
  assert.equal(none.code, 0);
  assert.equal(none.url, null);
  ok('مفيش نسخة: رد واضح، ومفيش طلوع بره مجلد الملفات');

  console.log(`\nall ${n} checks passed`);
} catch (err) { console.error('FAILED', err); process.exitCode = 1; } finally { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); await db.drop(); }
