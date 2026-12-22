// A7: القفل بقى لكل (حساب + IP). الغلطات من جهاز واحد مابتقفلش الحساب على الناس التانية،
// والقفل العام بقى تأخير متزايد مش رفض دخول، وتوكن الفون بيفضل شغال.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 3600 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, { PUBLIC_ORIGIN: 'https://megahed.tail6c6fc1.ts.net:8443' });

// كل محاولة بتيجي من IP مختلف عن طريق الهيدر اللي السيرفر بيقراه
const hit = async (ip, email, password) => {
  const t0 = Date.now();
  const r = await fetch(base + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ email, password }),
  });
  return { status: r.status, ms: Date.now() - t0, body: await r.json().catch(() => ({})) };
};

try {
  const him = client(base);
  assert.equal((await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' })).status, 200);
  // توكن الفون قبل أي قفل
  const tok = (await him('POST', '/api/device/token', { label: 'الموبايل' })).body.token;
  assert.ok(tok, 'اتعمل توكن للجهاز');

  // ١. خمس غلطات من نفس الجهاز: ٤ رفض عادي وواحدة قفل
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await hit('203.0.113.9', 'him@example.com', 'wrong')).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 429], 'الخمسة: ' + codes.join(','));
  ok('خمس غلطات من نفس الـIP: أربع رفض عادي والخامسة قفل للجهاز ده');

  // ٢. القفل العام بقى تأخير مش رفض: المستوى بقى ١ (٥ غلطات)، فمحاولة من IP جديد
  //    بتتعامل عادي (٤٠١ عشان الباسورد غلط) بس بعد تأخير
  const slow = await hit('192.0.2.44', 'him@example.com', 'wrong-again');
  assert.equal(slow.status, 401, 'مش مرفوض بالقفل العام');
  assert.ok(slow.ms >= 300, 'الرد اتأخر شوية: ' + slow.ms + 'ms');
  ok('القفل العام بيبطّأ الرد (' + slow.ms + 'ms) ومابيرفضش الدخول');

  // ٣. الجهاز المقفول لسه مقفول حتى بالباسورد الصح
  assert.equal((await hit('203.0.113.9', 'him@example.com', 'passpass1')).status, 429);
  ok('الجهاز المقفول مابيدخلش حتى بالباسورد الصح');

  // ٤. نفس الحساب من جهاز تاني: بيدخل عادي، مفيش قفل على الحساب كله
  const other = await hit('198.51.100.7', 'him@example.com', 'passpass1');
  assert.equal(other.status, 200, 'الدخول من جهاز تاني: ' + JSON.stringify(other.body));
  ok('نفس الحساب من IP تاني بيدخل بالباسورد الصح — القفل على الجهاز مش على الحساب');

  // ٥. توكن الفون شغال والحساب في قفل
  const r = await fetch(base + '/api/me', { headers: { authorization: 'Bearer ' + tok } });
  assert.equal(r.status, 200, 'توكن الجهاز شغال وقت القفل');
  ok('توكن الفون بيفضل شغال وقت القفل');
} finally {
  srv.kill();
  await db.drop();
}
