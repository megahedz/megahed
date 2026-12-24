// B5: الإشعار التجريبي الحقيقي — السيرفر بيعمل تذكير وقته عدّى، والفون بيسحبه من نفس المسار
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 3750 + Math.floor(Math.random() * 60);
const { srv, base } = await startServer(db.url, port, {});
const him = client(base);
try {
  assert.equal((await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' })).status, 200);
  const before = await him('GET', '/api/reminders/due');
  assert.ok(Array.isArray(before.body.items), 'السحب شغال');
  const made = await him('POST', '/api/notify/now-test', {});
  assert.equal(made.status, 200, 'السيرفر عمل التذكير: ' + JSON.stringify(made.body));
  assert.ok(made.body.key && made.body.key.startsWith('routine:'), 'ومعاه مفتاح زي أي تذكير');
  const after = await him('GET', '/api/reminders/due');
  const item = (after.body.items || []).find((i) => i.key === made.body.key);
  assert.ok(item, 'الفون بيسحبه من /api/reminders/due زي أي تذكير: ' + JSON.stringify(after.body.items));
  assert.match(String(item.body || item.title), /اختبار إشعار/, 'وبنص واضح إنه اختبار: ' + JSON.stringify(item));
  assert.equal(after.body.missed.some((m) => m.key === made.body.key), false, 'ومش بيتحسب «فات» في نفس اللحظة');
  ok('التذكير التجريبي: السيرفر بيعمله، والفون بيسحبه من نفس مسار التذكيرات');
  const polls = await him('GET', '/api/reminders/polls');
  assert.ok(JSON.stringify(polls.body).includes(made.body.key), 'وسجل السحب بيبان فيه إن الفون سأل وهو جواه');
  assert.ok(polls.body.summary, 'ومعاه ملخص جاهز للتشخيص');
  assert.ok(polls.body.summary.total >= 1 && polls.body.summary.last_hour >= 1, 'الملخص بيعدّ الأسئلة في آخر ساعة: ' + JSON.stringify(polls.body.summary));
  assert.equal(polls.body.summary.ips >= 1, true, 'وبيقول من كام عنوان');
  assert.ok(polls.body.summary.last_at, 'ووقت آخر سؤال');
  ok('سجل السحب بيثبت إن الفون سأل والتذكير كان في الرد، والملخص بيجاوب على طول');
} finally { srv.kill(); await db.drop(); }
