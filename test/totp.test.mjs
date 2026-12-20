// التحقق بخطوتين: الباسورد لوحده مابيدخلش المالك، الكود بيدخّل، الكود مايتكررش،
// أكواد الاسترجاع بتشتغل مرة واحدة، وحساب المدام بيفضل باسورد وبس.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';
import * as totp from '../lib/totp.js';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4780 + Math.floor(Math.random() * 60);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base), other = client(base);
const PW = 'Home-megahed1';

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: PW });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'Her-home-2026' });

  // 1. التفعيل
  assert.equal((await him('POST', '/api/totp/start', { password: 'غلط' })).status, 400, 'الباسورد الغلط مايبدأش');
  const st = await him('POST', '/api/totp/start', { password: PW });
  assert.equal(st.status, 200);
  assert.ok(st.body.secret && st.body.otpauth.startsWith('otpauth://totp/'), 'فيه سر ولينك otpauth');
  assert.ok(st.body.qr.includes('<svg'), 'وفيه QR');
  const code = totp.totp(st.body.secret);
  const en = await him('POST', '/api/totp/enable', { code });
  assert.equal(en.status, 200);
  assert.equal(en.body.recovery.length, 10, '١٠ أكواد استرجاع');
  ok('التفعيل: سر + QR + ١٠ أكواد استرجاع');

  // 2. الدخول بقى خطوتين، ومفيش جلسة قبل الكود
  const fresh = client(base);
  const l1 = await fresh('POST', '/api/login', { email: 'him@example.com', password: PW });
  assert.equal(l1.status, 200);
  assert.equal(l1.body.need_totp, true, 'الباسورد لوحده مابيدخلش');
  assert.equal((await fresh('GET', '/api/me')).status, 401, 'مفيش جلسة قبل الكود');
  assert.equal((await fresh('POST', '/api/login/totp', { ticket: l1.body.ticket, code: '000000' })).status, 401, 'كود غلط مرفوض');
  const l2 = await fresh('POST', '/api/login/totp', { ticket: l1.body.ticket, code: totp.totp(st.body.secret) });
  assert.equal(l2.status, 200, 'الكود الصح بيدخّل');
  assert.equal((await fresh('GET', '/api/me')).body.name, 'محمد');
  ok('الدخول: باسورد ← كود، ومفيش جلسة قبل الكود');

  // 3. نفس الكود مايتقبلش تاني
  const again = client(base);
  const t2 = (await again('POST', '/api/login', { email: 'him@example.com', password: PW })).body.ticket;
  assert.equal((await again('POST', '/api/login/totp', { ticket: t2, code: totp.totp(st.body.secret) })).status, 401, 'نفس الكود مرفوض');
  ok('الكود مايتقبلش مرتين');

  // 4. كود الاسترجاع بيشتغل مرة واحدة
  const rc = client(base);
  const t3 = (await rc('POST', '/api/login', { email: 'him@example.com', password: PW })).body.ticket;
  const r1 = await rc('POST', '/api/login/totp', { ticket: t3, code: en.body.recovery[0] });
  assert.equal(r1.status, 200, 'كود الاسترجاع بيدخّل');
  assert.equal(r1.body.used_recovery, true);
  const rc2 = client(base);
  const t4 = (await rc2('POST', '/api/login', { email: 'him@example.com', password: PW })).body.ticket;
  assert.equal((await rc2('POST', '/api/login/totp', { ticket: t4, code: en.body.recovery[0] })).status, 401, 'ومابيشتغلش تاني');
  ok('كود الاسترجاع: مرة واحدة بس');

  // 5. الجلسة اللي داخلة خلاص مابتتأثرش
  assert.equal((await him('GET', '/api/me')).status, 200, 'الجلسة القديمة زي ما هي');
  ok('الجلسات اللي داخلة خلاص فاضلة داخلة');

  // 6. المدام باسورد وبس
  const herNew = client(base);
  const hl = await herNew('POST', '/api/login', { email: 'her@example.com', password: 'Her-home-2026' });
  assert.equal(hl.status, 200);
  assert.ok(!hl.body.need_totp, 'عضوية المدام مابتطلبش كود');
  assert.equal((await her('POST', '/api/totp/start', { password: 'Her-home-2026' })).status, 403, 'ومابتقدرش تفعّله');
  ok('المدام: باسورد وبس، والتحقق بخطوتين للمالك');

  // 7. الإلغاء محتاج باسورد + كود
  assert.equal((await him('POST', '/api/totp/disable', { password: PW })).status, 400, 'من غير كود مايتلغيش');
  assert.equal((await him('POST', '/api/totp/disable', { password: PW, code: totp.totp(st.body.secret) })).status, 200);
  assert.equal((await client(base)('POST', '/api/login', { email: 'him@example.com', password: PW })).body.need_totp, undefined, 'بعد الإلغاء دخول عادي');
  ok('الإلغاء: باسورد + كود، وبعده الدخول عادي');
} finally {
  srv.kill(); await db.drop();
}
