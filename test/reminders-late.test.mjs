// التذكير اللي وقته فات والموبايل كان مقفول: بيوصل متأخر ومكتوب عليه وقته، مش بيختفي في صمت.
// كان فيه نافذة ٩٠/١٢٠ دقيقة، وأي حاجة برّاها كانت بتضيع من غير أثر.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4890 + Math.floor(Math.random() * 40);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
const hhmm = (minsAgo) => {
  const t = new Date(Date.now() - minsAgo * 60e3);
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(t);
};
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const tok = (await him('POST', '/api/device/token', { label: 'موبايل' })).body.token;
  const days = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];
  // موعد فات بثلاث ساعات، وروتين فات بثلاث ساعات
  const at = hhmm(180);
  await him('POST', '/api/schedules', { title: 'موعد فات', start: at, days });
  await him('POST', '/api/routines', { kind: 'other', title: 'روتين فات', at, days });

  const j = await (await fetch(base + '/api/reminders/due', { headers: { Authorization: 'Bearer ' + tok } })).json();
  const appt = (j.items || []).find((x) => String(x.key).startsWith('appt:'));
  const rout = (j.items || []).find((x) => String(x.key).startsWith('routine:'));
  assert.ok(appt, 'الموعد اللي فات بيوصل متأخر');
  assert.equal(appt.late, true, 'ومعلّم إنه متأخر');
  assert.equal(appt.due, at, 'ومعاه وقته الأصلي');
  assert.ok(appt.body.includes('وقته كان'), 'ونصه بيقول وقته كان إمتى');
  assert.ok(rout, 'والروتين كمان');
  assert.equal(rout.late, true);
  ok('التذكير اللي فات بيوصل متأخر ومكتوب عليه وقته');

  // حاجة أقدم من ١٢ ساعة مش بتتبعت تاني (مش مفيدة، ومكانها «فات النهارده»)
  const old = hhmm(13 * 60);
  await him('POST', '/api/schedules', { title: 'موعد قديم', start: old, days });
  const j2 = await (await fetch(base + '/api/reminders/due', { headers: { Authorization: 'Bearer ' + tok } })).json();
  assert.ok(!(j2.items || []).some((x) => x.body && x.body.includes('موعد قديم')), 'الأقدم من ١٢ ساعة مابيتكررش');
  ok('الأقدم من ١٢ ساعة مابيتكررش');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
