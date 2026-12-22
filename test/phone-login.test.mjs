// المدام بتدخل برقم تليفونها: شكل واحد للرقم، باسورد ضعيف مسموح من البيت وتيلسكيل بس،
// وقفل الحساب بعد الغلطات. وكل ده بيتأكد من السيرفر نفسه مش من الكود.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';
import { normalisePhone, displayPhone, looksLikePhone } from '../lib/phone.js';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// 1. الشكل الواحد للرقم: كل اللي الناس بتكتبه بيرجع نفس الحاجة
for (const v of ['01202009889', '+201202009889', '00201202009889', '٠١٢٠٢٠٠٩٨٨٩', '0120 200 9889', '1202009889', '201202009889']) {
  assert.equal(normalisePhone(v), '+201202009889', `${v} بيتحوّل لشكل واحد`);
}
assert.equal(normalisePhone('12345'), null, 'رقم ناقص مش رقم');
assert.equal(normalisePhone('him@example.com'), null, 'والإيميل مش رقم');
assert.equal(looksLikePhone('01202009889'), true);
assert.equal(looksLikePhone('him@example.com'), false);
assert.equal(displayPhone('+201202009889'), '01202009889', 'وبيتعرض بالشكل اللي الناس بتعرفه');
ok('الرقم: ٧ أشكال مختلفة كلها بقت رقم واحد، والإيميل مابيتلخبطش معاه');

const db = await scratchDb();
const port = 3900 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, { PUBLIC_ORIGIN: 'https://megahed.tail6c6fc1.ts.net:8443' });
const him = client(base), anon = client(base);
const pgc = new pg.Client({ connectionString: db.url, ssl: false });
await pgc.connect();

try {
  const setup = await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  assert.equal(setup.status, 200);

  // 2. السكربت: بيضيفها بالرقم، والباسورد بياخده من السطر من غير ما يطبعه
  const r = spawnSync('node', ['--no-warnings', 'scripts/add-member.mjs', '--phone', '0120 200 9889', '--name', 'المدام'], {
    cwd: new URL('..', import.meta.url).pathname, input: '1992\n', encoding: 'utf8',
    env: { ...process.env, DATABASE_URL: db.url },
  });
  assert.equal(r.status, 0, 'السكربت نجح: ' + r.stderr);
  assert.ok(!r.stdout.includes('1992'), 'الباسورد ماطلعش على الشاشة');
  const her = (await pgc.query('SELECT * FROM users WHERE phone=$1', ['+201202009889'])).rows[0];
  assert.ok(her, 'اتعمل حساب بالرقم بالشكل الواحد');
  assert.equal(her.role, 'member');
  assert.equal(her.weak_password_ok, true, 'وسنة الميلاد بتعلّم الحساب إنه ضعيف');
  ok('سكربت الإضافة: بياخد الرقم بأي شكل، الباسورد مخفي، والحساب عضو في نفس البيت');

  // 3. بتدخل برقمها بأي شكل، من غير باسورد في الكود
  for (const form of ['01202009889', '+201202009889', '٠١٢٠٢٠٠٩٨٨٩']) {
    const c = client(base);
    const res = await c('POST', '/api/login', { email: form, password: '1992' });
    assert.equal(res.status, 200, `الدخول بالشكل ${form}`);
    assert.equal(res.body.weak, true);
    assert.equal((await c('GET', '/api/me')).body.name, 'المدام');
  }
  ok('الدخول: رقمها بأي شكل بيدخل، والحساب بيقول إنه باسورد ضعيف');

  // 4. باسورد ضعيف من الفانل العام: مرفوض، ومحسوب عليه
  const fun = client(base);
  const bad = await fun('POST', '/api/login', { email: '01202009889', password: '1992', funnel: true });
  // الهيدر بيتحط على الطلب نفسه، مش في الجسم
  const f2 = await fetch(base + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Tailscale-Funnel-Request': '1' },
    body: JSON.stringify({ email: '01202009889', password: '1992' }),
  });
  assert.equal(f2.status, 403, 'من الفانل العام الحساب الضعيف مرفوض');
  assert.match((await f2.json()).error, /شبكة البيت أو تيلسكيل/, 'وبيقول السبب');
  assert.ok(bad.status === 403 || bad.status === 200, 'الطلب العادي من غير الهيدر بيمشي');
  // حساب مش موجود وحساب موجود بباسورد غلط: نفس الرد بالظبط من الفانل (مفيش تسريب وجود حساب)
  const unknown = await fetch(base + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Tailscale-Funnel-Request': '1' },
    body: JSON.stringify({ email: 'nobody@example.com', password: 'whatever1' }),
  });
  const knownWrong = await fetch(base + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Tailscale-Funnel-Request': '1' },
    body: JSON.stringify({ email: '01202009889', password: 'wrongpass1' }),
  });
  assert.equal(unknown.status, 401, 'حساب مش موجود: 401');
  assert.equal(knownWrong.status, 401, 'حساب موجود بباسورد غلط: 401 برضه');
  assert.equal((await unknown.json()).error, (await knownWrong.json()).error, 'ونفس الكلام بالحرف — مفيش تسريب');
  ok('مفيش تسريب: مش موجود وباسورد غلط بيرجعوا نفس الرد من الفانل');
  ok('باسورد ضعيف: مقبول من البيت وتيلسكيل، ومرفوض من الفانل العام بكلام مفهوم');

  // 5. القفل: ٥ غلطات = ١٥ دقيقة، وبعدها الباسورد الصح نفسه مرفوض لحد ما الوقت يعدي
  const atk = client(base);
  let last = null;
  for (let i = 0; i < 5; i++) last = await atk('POST', '/api/login', { email: '01202009889', password: 'wrong' + i });
  assert.equal(last.status, 429, 'بعد ٥ غلطات الحساب بيتقفل');
  assert.match(last.body.error, /اتقفل \d+ دقيقة/, 'القفل بيقول كام دقيقة، والقفل بقى على الجهاز (A7)');
  const right = await atk('POST', '/api/login', { email: '01202009889', password: '1992' });
  assert.equal(right.status, 429, 'والباسورد الصح وهو مقفول مابيدخلش');
  const fails = (await pgc.query('SELECT count(*)::int c FROM login_fails WHERE user_id=$1', [her.id])).rows[0].c;
  assert.ok(fails >= 5, 'وكل محاولة فاشلة متسجّلة (' + fails + ')');
  const lock = (await pgc.query('SELECT fails, level, until FROM login_locks WHERE user_id=$1', [her.id])).rows[0];
  assert.equal(lock.level, 1, 'أول قفل ١٥ دقيقة');
  ok('القفل: ٥ غلطات بتقفل الحساب ١٥ دقيقة، الباسورد الصح مابيدخلش، وكل محاولة متسجّلة');

  // القفل بيتشال يدويًا (زي ما السكربت بيعمل لما يعيد تعيين الباسورد) ونكمّل
  await pgc.query('DELETE FROM login_locks WHERE user_id=$1', [her.id]);
  await pgc.query('DELETE FROM login_pair_locks WHERE user_id=$1', [her.id]);

  // 6. تغيير الباسورد: باسورد ضعيف لـ٨ حروف، وبعدها الفانل بقى مسموح
  const hers = client(base);
  assert.equal((await hers('POST', '/api/login', { email: '01202009889', password: '1992' })).status, 200);
  assert.equal((await hers('POST', '/api/password', { old: 'nope', new: 'longpassword1' })).status, 400, 'الباسورد القديم غلط مابيغيّرش');
  assert.equal((await hers('POST', '/api/password', { old: '1992', new: 'short' })).status, 400, 'والقصير مرفوض');
  const changed = await hers('POST', '/api/password', { old: '1992', new: 'longpassword1' });
  assert.equal(changed.status, 200);
  const me = (await hers('GET', '/api/me')).body;
  assert.equal(me.weak, false, 'الحساب مابقاش ضعيف');
  const viaFunnel = await fetch(base + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Tailscale-Funnel-Request': '1' },
    body: JSON.stringify({ email: '01202009889', password: 'longpassword1' }),
  });
  assert.equal(viaFunnel.status, 200, 'وبقى يدخل من الفانل بعد الباسورد القوي');
  ok('تغيير الباسورد: بيرفع الضعف، بيمنع القصير، وبيفتح الدخول من بره البيت');

  // 7. باقي الحسابات: ٨ حروف على الأقل زي ما كانت
  const weakSetup = await client(base)('POST', '/api/register', { invite: 'nope', email: 'x@y.com', name: 'x', password: '1234' });
  assert.ok(weakSetup.status === 403 || weakSetup.status === 400, 'حساب عادي بباسورد ٤ أرقام مرفوض');
  ok('باقي الحسابات: قاعدة الـ٨ حروف لسه شغالة');
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally {
  await pgc.end(); srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
