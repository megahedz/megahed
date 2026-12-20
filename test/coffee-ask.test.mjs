// زرار «ممكن تعمليلي كوباية»: رسالة في شات البيت بنصه هو، إشعار لصاحب البيت التاني،
// طلب واحد كل ١٠ دقايق، وأول كوباية بعد الطلب بتتعلم إنها جات من طلب (ومفيش عدّاد).
import assert from 'node:assert/strict';
import pg from 'pg';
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

  // 6. سلسلة التنبيهات: بعد ٣ دقايق، وكل ٣، لحد ٥، وبتقف على ردها أو على الكوباية
  const c = new pg.Client({ connectionString: db.url, ssl: false });
  await c.connect();
  const dueCoffee = async () => (await him('GET', '/api/reminders/due')).body.items.filter((i) => i.key.startsWith('coffee:'));
  // لسه مفيش ٣ دقايق
  assert.deepEqual(await dueCoffee(), [], 'قبل ٣ دقايق مفيش تنبيه');
  const teaReq = (await c.query("SELECT id FROM coffee_requests WHERE drink='tea' ORDER BY id DESC LIMIT 1")).rows[0].id;
  await c.query("UPDATE coffee_requests SET at = now() - interval '7 minutes' WHERE drink='tea'");
  const step2 = await dueCoffee();
  assert.equal(step2.length, 1, 'بعد ٧ دقايق تنبيه واحد');
  assert.equal(step2[0].key, `coffee:${teaReq}:2`, 'والتنبيه التاني في السلسلة (٦ دقايق)');
  assert.match(step2[0].title, /شاي/, 'وبيقول شاي مش قهوة');
  // بعد ١٦ دقيقة: التنبيه الخامس، وبعد كده خلاص
  await c.query("UPDATE coffee_requests SET at = now() - interval '16 minutes' WHERE drink='tea'");
  const fifth = await dueCoffee();
  assert.equal(fifth.length, 1); assert.equal(fifth[0].key, `coffee:${teaReq}:5`, 'الخامس');
  await c.query("UPDATE coffee_requests SET at = now() - interval '19 minutes' WHERE drink='tea'");
  assert.deepEqual(await dueCoffee(), [], 'مفيش سادس: السلسلة بتقف عند ٥');
  ok('التنبيهات كل ٣ دقايق، ٥ مرات كتير، وكل مشروب سلسلته');

  // ردها بيوقف السلسلة
  await c.query("UPDATE coffee_requests SET at = now() - interval '4 minutes' WHERE drink='tea'");
  assert.equal((await dueCoffee()).length, 1, 'رجع التنبيه الأول');
  await her('POST', '/api/messages', { body: 'حاضر، ثانية' });
  assert.deepEqual(await dueCoffee(), [], 'بسنت ردت: السلسلة وقفت');
  ok('ردها في الشات بيوقف التنبيهات');

  // الكوباية بتوقفها كمان
  const fresh = (await c.query(`INSERT INTO coffee_requests (household_id,user_id,drink,at)
      SELECT household_id, id, 'coffee', now() - interval '4 minutes' FROM users WHERE email='him@example.com' RETURNING id`)).rows[0];
  assert.equal((await dueCoffee()).length, 1, 'قهوة مستنية: تنبيه');
  await him('POST', '/api/coffee/drink', { drink: 'coffee', set: 4 });
  assert.deepEqual(await dueCoffee(), [], 'الكوباية اتعلّمت: التنبيهات وقفت');
  assert.ok(fresh, 'والسلسلة كانت شغالة قبلها');
  ok('تعليم الكوباية بيوقف التنبيهات');
  await c.end();
} finally {
  srv.kill(); await db.drop();
}
