// زرار «ممكن تعمليلي كوباية»: رسالة في شات البيت بنصه هو، إشعار لصاحب البيت التاني،
// طلب واحد كل ١٠ دقايق، وأول كوباية بعد الطلب بتتعلم إنها جات من طلب (ومفيش عدّاد).
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4795 + Math.floor(Math.random() * 40);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'Her-home-2026' });

  // 1. الطلب بيتبعت في شات البيت بنصه بالظبط
  const r = await him('POST', '/api/coffee/request', { drink: 'coffee' });
  assert.equal(r.status, 200);
  assert.equal(r.body.told, 1, 'واحد في البيت هيوصله');
  const msgs = (await her('GET', '/api/messages')).body.messages;
  assert.equal(msgs[0].body, 'ممكن تعمليلي كوباية قهوة؟', 'نصه زي ما قاله بالظبط');
  ok('الطلب بيوصل شات البيت بنصه');

  // 2. تاني طلب في نفس العشر دقايق بيترفض وبيقول ليه
  const again = await him('POST', '/api/coffee/request', { drink: 'coffee' });
  assert.equal(again.status, 429);
  assert.match(again.body.error || again.body.message || '', /استنى/, 'بيقوله استنى');
  const after = (await her('GET', '/api/messages')).body.messages.filter((m) => m.body === 'ممكن تعمليلي كوباية قهوة؟');
  assert.equal(after.length, 1, 'مفيش رسالة تانية');
  ok('طلب واحد كل ١٠ دقايق، والتاني بيقول «استنى»');

  // 3. الشاي طلب لوحده (مش نفس نافذة القهوة)
  assert.equal((await him('POST', '/api/coffee/request', { drink: 'tea' })).status, 200);
  ok('الشاي ليه نافذته لوحده');

  // 4. أول كوباية قهوة بعد الطلب بتتعلم إنها جات من طلب
  const cup = await him('POST', '/api/coffee/drink', { drink: 'coffee', set: 1 });
  assert.equal(cup.status, 200);
  assert.deepEqual(cup.body.request_cups.coffee, [1], 'الكوباية الأولانية معلمة');
  const cup2 = await him('POST', '/api/coffee/drink', { drink: 'coffee', set: 2 });
  assert.deepEqual(cup2.body.request_cups.coffee, [1], 'التانية مابقتش من طلب — الطلب اتحسب مرة واحدة');
  ok('أول كوباية بعد الطلب بتتعلم، واللي بعدها لأ');

  // 5. كوباية من غير طلب مابتتعلمش
  const plain = await him('POST', '/api/coffee/drink', { drink: 'espresso', set: 1 });
  assert.deepEqual(plain.body.request_cups.espresso, [], 'إسبريسو من غير طلب مابيتعلمش');
  ok('كوباية من غير طلب مابتتحسبش على حد');
} finally {
  srv.kill(); await db.drop();
}
