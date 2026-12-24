// ورق البيت: الملف بيتخزن مشفّر على الـvolume، بيرجع زي ما هو بالظبط، والخاص لصاحبه بس،
// ومن غير مفتاح الخزنة بتقول إزاي تتظبط بدل ما تخترع مفتاح.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4500 + Math.floor(Math.random() * 90);
const KEY = crypto.randomBytes(32).toString('hex');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mhdocs-'));
const { srv, base } = await startServer(db.url, port, { DOCS_KEY: KEY, DOCS_DIR: DIR, PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base);
const upload = (who, buf, qs) => fetch(base + '/api/docs' + qs, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', cookie: who.cookie() }, body: buf });

// ٠) الحاوية لازم تكون عملت /data/docs ملك المستخدم اللي بتشتغل بيه، وإلا أول volume بيطلع
// ملك root والرفع بيرجع 500 (ده اللي كان بيخلي «ورق البيت» مش شغال على سيرفره).
{
  const dockerfile = fs.readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(dockerfile, /RUN mkdir -p \/data\/docs && chown -R node:node \/data\/docs/,
    'الصورة بتعمل مجلد المستندات ملك node قبل ما الـvolume يتعمل');
  assert.match(dockerfile, /USER node/, 'والحاوية بتشتغل بـnode مش root');
  const deploy = fs.readFileSync(new URL('../deploy/autodeploy.sh', import.meta.url), 'utf8');
  assert.match(deploy, /chown -R node:node \/data\/docs/, 'والنشر بيصلّح ملكية volume قديم قبل ما الحاوية تقوم');
  ok('ورق البيت: مجلد المستندات ملك المستخدم الصح في الصورة، والنشر بيصلّح القديم');
}

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'passpass2' });

  // 1. رفع صفحة، والتأكد إن اللي على الديسك مشفّر فعلًا
  const png = crypto.randomBytes(40000);
  const up = await upload(him, png, '?title=' + encodeURIComponent('عقد الشقة') + '&type=' + encodeURIComponent('ضمان') + '&mime=image/jpeg');
  const upJson = await up.json();
  assert.equal(up.status, 200, JSON.stringify(upJson));
  const id = upJson.id;
  assert.equal(upJson.size, png.length, 'الحجم اللي اتسجل هو حجم الملف الأصلي');
  const onDisk = fs.readFileSync(path.join(DIR, '1', String(id), '1.bin'));
  assert.equal(onDisk.subarray(0, 4).toString(), 'MHD1', 'الملف على الديسك مشفّر وله غلاف');
  assert.ok(!onDisk.includes(png.subarray(0, 64)), 'ومفيش أي بايت من الأصل ظاهر');
  assert.equal(crypto.createHash('sha256').update(png).digest('hex'), upJson.sha256, 'والبصمة للتحقق');
  ok('الرفع: الملف بيتخزن مشفّر على الـvolume، ومفيش بايت من الأصل على الديسك');

  // 2. القراءة بترجع نفس البايتات بالظبط
  const got = await fetch(base + `/api/docs/${id}/file/1`, { headers: { cookie: him.cookie() } });
  assert.equal(got.status, 200);
  const back = Buffer.from(await got.arrayBuffer());
  assert.ok(back.equals(png), 'الملف رجع زي ما هو بالظبط بعد فك التشفير');
  ok('القراءة: نفس البايتات بعد فك التشفير');

  // 3. صفحة تانية على نفس المستند
  const p2 = crypto.randomBytes(1200);
  const up2 = await (await upload(him, p2, `?id=${id}&position=2&mime=image/jpeg`)).json();
  assert.equal(up2.position, 2);
  const list = (await him('GET', '/api/docs')).body;
  assert.equal(list.documents[0].files.length, 2, 'المستند بقى صفحتين');
  assert.equal(list.documents[0].title, 'عقد الشقة');
  assert.equal(list.documents[0].type, 'ضمان');
  ok('الصفحات: المستند الواحد بياخد أكتر من صفحة');

  // 4. الخاص: بيشوفه صاحبه بس
  const priv = await (await upload(him, crypto.randomBytes(500), '?title=' + encodeURIComponent('تحاليل') + '&private=1')).json();
  assert.ok((await him('GET', '/api/docs')).body.documents.some((d) => d.id === priv.id), 'صاحبه بيشوفه');
  assert.ok(!(await her('GET', '/api/docs')).body.documents.some((d) => d.id === priv.id), 'والمدام مابتشوفهوش');
  assert.equal((await fetch(base + `/api/docs/${priv.id}/file/1`, { headers: { cookie: her.cookie() } })).status, 404, 'ولا بتقرا ملفه');
  assert.equal((await her('DELETE', `/api/docs/${priv.id}`)).status, 404, 'ولا بتمسحه');
  ok('الخصوصية: المستند الخاص لصاحبه بس، شوفة وقراية ومسح');

  // 5. التعديل والمسح
  await him('PATCH', `/api/docs/${id}`, { title: 'عقد الشقة الجديد', expiry: '2027-05-01', tags: 'بيت,عقد' });
  const after = (await him('GET', '/api/docs')).body.documents.find((d) => d.id === id);
  assert.equal(after.title, 'عقد الشقة الجديد');
  assert.equal(after.expiry, '2027-05-01');
  assert.deepEqual(after.tags, ['بيت', 'عقد']);
  await him('DELETE', `/api/docs/${id}`);
  assert.ok(!fs.existsSync(path.join(DIR, '1', String(id))), 'وملفات المستند اتشالت من الديسك مع الصف');
  ok('التعديل والمسح: البيانات بتتغيّر، والملفات بتتشال مع المستند');

  // 5b. الربط بفاتورة: بيتسجل، بيظهر في القايمة، وبيتشال
  const bill = (await him('POST', '/api/bills', { title: 'كهرباء', expected: '200', due_day: 10 })).body.id;
  assert.equal((await him('POST', `/api/docs/${priv.id}/link`, { kind: 'bill', ref_id: bill })).status, 200, 'الربط اتعمل');
  const linkedList = (await him('GET', '/api/docs')).body.documents.find((d) => d.id === priv.id);
  assert.deepEqual(linkedList.links, [{ kind: 'bill', ref_id: bill }], 'والربط ظاهر');
  assert.equal((await her('POST', `/api/docs/${priv.id}/link`, { kind: 'bill', ref_id: bill })).status, 404, 'والمدام مابتقدرش تربط مستند مش بتاعها');
  assert.equal((await him('POST', `/api/docs/${priv.id}/link`, { kind: 'need', ref_id: 999999 })).status, 404, 'ومابتربطش بحاجة مش موجودة');
  await him('DELETE', `/api/docs/${priv.id}/link/bill/${bill}`);
  const unlinked = (await him('GET', '/api/docs')).body.documents.find((d) => d.id === priv.id);
  assert.deepEqual(unlinked.links, [], 'وبيتشال');
  ok('الربط: بيتسجل بفاتورة، وبيتشال، والمستند الخاص محدش يربطه غيره');

  // 6. النسخة الاحتياطية: المستندات وملفاتها جوّاها
  const data = JSON.parse((await him('GET', '/api/export')).text);
  assert.ok(Array.isArray(data.documents) && data.documents.length >= 1);
  assert.ok(Array.isArray(data.document_files) && data.document_files.length >= 1);
  assert.ok(data.documents.every((d) => !('path' in d)), 'المسار على الديسك مش في النسخة، بس الصف');
  ok('النسخة الاحتياطية: المستندات وملفاتها داخلين');

  // 7. من غير DOCS_KEY: الخزنة بتشتغل عادي، والمفتاح بيتحفظ جنب الملفات بصلاحيات ٦٠٠، والشاشة بتحذّر
  const db2 = await scratchDb();
  const port2 = port + 1;
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mhdocs2-'));
  const noKey = await startServer(db2.url, port2, { DOCS_KEY: '', DOCS_DIR: dir2, PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
  try {
    const c = client(noKey.base);
    await c('POST', '/api/setup', { code: 'setup-secret-1', email: 'x@example.com', name: 'محمد', password: 'passpass1' });
    const st = (await c('GET', '/api/docs')).body;
    assert.equal(st.configured, true, 'الخزنة شغالة من غير أي تظبيط');
    assert.equal(st.key_mode, 'file', 'والمفتاح بقى في ملف جنب المستندات');
    assert.match(st.key_warning, /نفس السيرفر/, 'والشاشة بتحذّر إن المفتاح على نفس الجهاز');
    const up2 = await fetch(noKey.base + '/api/docs?title=' + encodeURIComponent('ورق'), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', cookie: c.cookie() }, body: crypto.randomBytes(600) });
    assert.equal(up2.status, 200, 'والرفع شغال من غير سطر في .env');
    const keyFile = path.join(dir2, '.docs-key');
    assert.ok(fs.existsSync(keyFile), 'ملف المفتاح اتعمل');
    assert.equal(fs.statSync(keyFile).mode & 0o777, 0o600, 'بصلاحيات ٦٠٠');
    assert.match(fs.readFileSync(keyFile, 'utf8').trim(), /^[0-9a-f]{64}$/, 'ومفتاح ٣٢ بايت hex');
    const k = (await c('GET', '/api/docs/key')).body;
    assert.equal(k.mode, 'file', 'والشاشة تقدر تعرضه للنسخ');
    assert.equal(k.key, fs.readFileSync(keyFile, 'utf8').trim(), 'ونفس اللي في الملف');
    // والملف اللي اترفع بيتقرا بالمفتاح ده
    const list = (await c('GET', '/api/docs')).body;
    const got = await fetch(noKey.base + `/api/docs/${list.documents[0].id}/file/1`, { headers: { cookie: c.cookie() } });
    assert.equal(got.status, 200, 'والقراءة شغالة بالمفتاح اللي اتولد');
  } finally { noKey.srv.kill(); await db2.drop(); fs.rmSync(dir2, { recursive: true, force: true }); }
  ok('من غير DOCS_KEY: مفتاح بيتولد ويتحفظ ٦٠٠، الخزنة شغالة، والشاشة بتحذّر إن المفتاح على نفس الجهاز');

  // 8. مع DOCS_KEY: هو اللي يمشي، ومفيش مفتاح بيرجع من الشاشة
  const envKey = (await him('GET', '/api/docs/key')).body;
  assert.equal(envKey.mode, 'env', 'الوضع من .env');
  assert.equal(envKey.key, null, 'ومفيش مفتاح بيتعرض (هو في .env بره الملفات)');
  ok('مع DOCS_KEY: المفتاح من .env، والشاشة مابتخزنش ولا بتعرض مفتاح');

  // ١١) مجلد مش قابل للكتابة (زي volume ملك root): الشاشة بتقول السبب والأمر، مش 500
  {
    const RO = fs.mkdtempSync(path.join(os.tmpdir(), 'mhro-'));
    fs.chmodSync(RO, 0o555);
    const ro = await startServer(db.url, port + 1, { DOCS_KEY: KEY, DOCS_DIR: RO, PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
    try {
      const cookie = him.cookie();
      const r = await fetch(ro.base + '/api/docs', { headers: { cookie } });
      const body = await r.json();
      assert.equal(r.status, 200, 'الشاشة بتفتح، مش 500 · ' + JSON.stringify(body).slice(0, 200));
      assert.equal(body.configured, false, 'وبتقول إنها مش متظبطة');
      assert.ok(body.blocked && /مش قابل للكتابة/.test(body.blocked.why), 'والسبب: المجلد مش قابل للكتابة');
      assert.match(body.blocked.cmd, /chown -R node:node \/data\/docs/, 'ومعاه الأمر اللي بيصلّحه');
      const up2 = await fetch(ro.base + '/api/docs?title=x&type=' + encodeURIComponent('أخرى') + '&mime=image/png',
        { method: 'POST', headers: { cookie, 'Content-Type': 'application/octet-stream' }, body: Buffer.from('x') });
      assert.ok(up2.status >= 400, 'والرفع بيرفض بدل ما يعدي');
      ok('مجلد مقفول: الشاشة بتقول السبب والأمر بدل 500');
    } finally { ro.srv.kill(); fs.rmSync(RO, { recursive: true, force: true }); }
  }
} finally {
  srv.kill(); await db.drop();
  fs.rmSync(DIR, { recursive: true, force: true });
}
console.log(`\nall ${n} checks passed`);
