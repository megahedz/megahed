// الرنة (buzz): زرار في الشات بيرن تليفون الطرف التاني لحد ما تتقفل.
// اللي بيتأكد هنا: الرنة بتتحفظ مفتوحة، الموبايل بيسأل وبيستنى (long-poll) وبيرجع في اللحظة،
// الرنة بتتقفل لما الشات يتفتح أو «إيقاف» يتداس، والضغط المتكرر بيعمل رنة واحدة مش إزعاج.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4840 + Math.floor(Math.random() * 40);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'Her-home-2026' });

  // ١) مفيش رنة في الأول
  const none = await her('GET', '/api/buzz/pending');
  assert.equal(none.status, 200); assert.equal(none.body.buzz, null, 'مفيش رنة قبل ما حد يدوس');
  ok('مفيش رنة قبل ما حد يدوس على الزرار');

  // ٢) هو داس: رنة مفتوحة مستنية على تليفونها
  const b = await him('POST', '/api/buzz', {});
  assert.equal(b.status, 200);
  assert.ok(b.body.id > 0, 'الرنة ليها رقم');
  const mine = await him('GET', '/api/buzz/pending');
  assert.equal(mine.body.buzz, null, 'اللي بعت الرنة مايوصلهوش رنة نفسه');
  const hers = await her('GET', '/api/buzz/pending');
  assert.equal(hers.body.buzz.id, b.body.id, 'الرنة وصلت للطرف التاني');
  assert.equal(hers.body.buzz.from, 'محمد', 'وبتقول مين اللي رن');
  ok('الرنة بتوصل للطرف التاني بس، ومعاها اسم اللي رن');

  // ٣) سطر في الشات: مين رن وامتى، ورسالة عادية مش نص
  const msgs = (await her('GET', '/api/messages')).body.messages;
  const line = msgs[msgs.length - 1];
  assert.equal(line.kind, 'buzz', 'السطر في الشات نوعه رنة');
  assert.equal(line.user_id, 1, 'ومكتوب إنه من اللي رن');
  ok('سطر الرنة بيبان في الشات بنوعه');

  // ٤) الضغط المتكرر: رنة واحدة في الدقيقة
  const again = await him('POST', '/api/buzz', {});
  assert.equal(again.body.id, b.body.id, 'دوسة تانية ورا بعض = نفس الرنة');
  assert.equal(again.body.repeat, true);
  const buzzes = (await her('GET', '/api/messages')).body.messages.filter((m) => m.kind === 'buzz');
  assert.equal(buzzes.length, 1, 'مفيش سطر تاني في الشات');
  ok('الدوس المتكرر بيعمل رنة واحدة، مش إزعاج متواصل');

  // ٥) long-poll: الطلب بيفضل مستني، وبيرجع في اللحظة اللي الرنة بتتبعت فيها
  // (الرنة الأولى اتقفلت الأول — زي ما بيحصل لما الشات يتفتح — عشان الجديدة تبقى رنة جديدة)
  await her('POST', '/api/buzz/ack', { id: b.body.id });
  const waiting = her('GET', '/api/buzz/pending?wait=10');
  await new Promise((r) => setTimeout(r, 300));
  const t0 = Date.now();
  const late = await him('POST', '/api/buzz', {});
  const got = await waiting;
  const ms = Date.now() - t0;
  assert.ok(late.body.id > b.body.id, 'الرنة التانية بعد ما الأولى اتقفلت بتبقى رنة جديدة');
  assert.equal(got.body.buzz.id, late.body.id, 'اللي كان مستني رجع بالرنة الجديدة');
  assert.ok(ms < 3000, `الرد جه في اللحظة (${ms}ms) مش بعد ما الطلب يخلص`);
  ok('الموبايل بيستنى على السيرفر، والرنة توصل في اللحظة (مش كل دقيقة)');

  // ٦) فتح الشات بيقفل الرنة، واللي بعدها مفيش رنة مستنية
  const ack = await her('POST', '/api/buzz/ack', { id: late.body.id });
  assert.equal(ack.status, 200);
  assert.equal((await her('GET', '/api/buzz/pending')).body.buzz, null, 'الرنة اتقفلت');
  const stop = await him('POST', '/api/buzz/ack', { id: late.body.id });
  assert.equal(stop.status, 200, 'إقفال تاني من صاحبها مش بيكسر حاجة');
  ok('فتح الشات بيقفل الرنة، وبيقفلها مرة واحدة');

  // ٧) إشعار الرسالة العادي مايتعملش لسطر الرنة (الرنة ليها رنتها)
  const due = await her('GET', '/api/reminders/due');
  assert.equal(due.status, 200);
  const items = due.body.items || [];
  assert.ok(!items.some((i) => /رنة/.test(i.title || '')), 'مفيش إشعار «رسالة جديدة» لسطر الرنة');
  ok('سطر الرنة مايتحوّلش لإشعار رسالة عادي');
} finally {
  srv.kill();
  await db.drop();
}
