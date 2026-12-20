// الشبكة (AdGuard): مالك بس، من غير فانل، وبالباسورد، وكل تغيير في السجل.
// والوقفة المؤقتة بتمنع الجهاز من DNS السيرفر وبترجّعه لوحدها.
import assert from 'node:assert/strict';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';
import { fakeAdguard } from './fake-adguard.mjs';

const db = await scratchDb();
const port = 4200 + Math.floor(Math.random() * 80);
const agh = await fakeAdguard();
const { srv, base } = await startServer(db.url, port, {
  ADGUARD_URL: agh.url, ADGUARD_USER: 'admin', ADGUARD_PASSWORD: 's3cret',
  ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', NET_RESTORE_INTERVAL_MINUTES: '0',
});
const him = client(base), her = client(base);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const pgc = new pg.Client({ connectionString: db.url, ssl: false }); await pgc.connect();
const asHim = (grant, extra = {}) => (method, url, body) => fetch(base + url, {
  method, headers: { 'Content-Type': 'application/json', cookie: him.cookie(), ...(grant ? { 'x-mh-grant': grant } : {}), ...extra },
  body: body ? JSON.stringify(body) : undefined,
});
const funnel = { 'Tailscale-Funnel-Request': '1' };

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  await pgc.query(`INSERT INTO users (household_id,email,name,pass,role,phone,weak_password_ok)
    VALUES (1,'h@phone.local','المدام',$1,'member','+201202009889',true)`,
    [(await import('../lib/pass.js')).hashPass('1992')]);
  await her('POST', '/api/login', { email: '01202009889', password: '1992' });

  // 1. الحالة: نسخة وإحصائيات وأجهزة وخدمات من AdGuard نفسه
  let st = (await him('GET', '/api/net/state')).body;
  assert.equal(st.configured, true);
  assert.equal(st.status.version, '0.107.52', 'النسخة من /control/status');
  assert.equal(st.stats.queries, 1200);
  assert.equal(st.stats.blocked, 300);
  assert.equal(st.stats.blocked_pct, 25, 'نسبة المنع');
  assert.equal(st.stats.top_blocked[0].name, 'facebook.com');
  assert.equal(st.clients.length, 1);
  assert.equal(st.clients[0].ip, '192.168.1.20');
  assert.equal(st.auto_clients[0].ip, '192.168.1.30');
  assert.ok(st.services.services.some((x) => x.id === 'facebook'), 'خدمات المنع موجودة');
  assert.equal(st.access.disallowed_clients.length, 1);
  ok('الحالة: النسخة والإحصائيات والأجهزة والخدمات من AdGuard');

  // 2. غير المالك مرفوض
  assert.equal((await her('GET', '/api/net/state')).status, 403, 'مش للمالك');
  ok('الخصوصية: غير المالك مرفوض');

  // 3. تغيير من غير باسورد مرفوض
  assert.equal((await him('POST', '/api/net/service', { id: 'facebook', blocked: true })).status, 401, 'الباسورد مطلوب');
  const grant = (await him('POST', '/api/control/unlock', { password: 'passpass1' })).body.grant;
  assert.ok(grant);
  ok('التغيير: من غير الباسورد مرفوض');

  // 4. من الفانل مرفوض (حتى بالباسورد)
  assert.equal((await asHim(grant, funnel)('GET', '/api/net/state')).status, 403, 'الشاشة من الفانل مرفوضة');
  assert.equal((await asHim(grant, funnel)('POST', '/api/net/service', { id: 'tiktok', blocked: true })).status, 403, 'التغيير من الفانل مرفوض');
  ok('الأمان: الشبكة مابتتظبطش من بره البيت (فانل)');

  // 5. تفعيل خدمة: بيوصل AdGuard ويتكتب في السجل
  const on = await asHim(grant)('POST', '/api/net/service', { id: 'facebook', blocked: true });
  assert.equal(on.status, 200);
  assert.deepEqual(agh.state.blocked_on, ['facebook'], 'AdGuard استلم الأمر');
  const off = await asHim(grant)('POST', '/api/net/service', { id: 'facebook', blocked: false });
  assert.equal(off.status, 200);
  assert.deepEqual(agh.state.blocked_on, [], 'ورجّعها');
  const logs = (await pgc.query("SELECT action, target, result FROM audit_log WHERE action LIKE 'net-%' ORDER BY id")).rows;
  assert.ok(logs.some((r) => r.action === 'net-block' && r.target === 'facebook'), 'التفعيل في السجل');
  assert.ok(logs.some((r) => r.action === 'net-unblock'), 'الإيقاف في السجل');
  ok('الخدمات: تفعيل وإيقاف بيوصلوا AdGuard، وكل واحد سطر في السجل');

  // 6. وقفة جهاز ٣٠ دقيقة: الـIP بينزل من قايمة المنع، والوقفة متسجلة
  const pause = await (await asHim(grant)('POST', '/api/net/pause', { device: 'موبايل محمد', ip: '192.168.1.20', for: '30' })).json();
  assert.ok(pause.id);
  assert.ok(agh.state.access.disallowed_clients.includes('192.168.1.20'), 'الجهاز اتمنع');
  const row = (await pgc.query('SELECT device, ip, restored FROM net_pauses WHERE id=$1', [pause.id])).rows[0];
  assert.equal(row.device, 'موبايل محمد');
  assert.equal(row.restored, false);
  ok('الوقفة: الجهاز اتمنع من DNS السيرفر والوقفة متسجلة بميعاد');

  // 7. الاسترجاع اليدوي بيرجّع الجهاز
  assert.equal((await asHim(grant)('POST', '/api/net/resume', { id: pause.id })).status, 200);
  assert.ok(!agh.state.access.disallowed_clients.includes('192.168.1.20'), 'الجهاز رجع');
  ok('الاسترجاع: الجهاز بيرجع بقايمة المنع');

  // 8. وقفة خلص وقتها بترجع لوحدها (اللي البرنامج بيعمله كل دقيقة)
  const p2 = await (await asHim(grant)('POST', '/api/net/pause', { device: 'تابلت', ip: '192.168.1.40', for: '60' })).json();
  await pgc.query("UPDATE net_pauses SET until = now() - interval '1 minute' WHERE id=$1", [p2.id]);
  await (await asHim(grant)('POST', '/api/net/pause', { device: 'لابتوب', ip: '192.168.1.30', for: 'tomorrow' })).json();
  // نشغّل نفس دالة الاسترجاع عن طريق راوت الحالة: بنتحقق من الجدول بعد ما نستدعي الدورة يدويًا
  assert.ok(agh.state.access.disallowed_clients.includes('192.168.1.40'), 'الجهاز اتمنع');
  // فتح الشاشة بيمرّ على الوقفات اللي خلص وقتها، فبيرجّع اللي وقفته خلص وبس
  const st2 = (await him('GET', '/api/net/state')).body;
  assert.ok(!agh.state.access.disallowed_clients.includes('192.168.1.40'), 'اللي وقفته خلص رجع لوحده');
  assert.ok(agh.state.access.disallowed_clients.includes('192.168.1.30'), 'واللي لسه في وقفته فاضل ممنوع');
  assert.equal((await pgc.query('SELECT restored FROM net_pauses WHERE id=$1', [p2.id])).rows[0].restored, true);
  assert.ok(st2.pauses.some((x) => x.device === 'لابتوب'), 'الوقفة اللي لسه شغالة ظاهرة في الشاشة');
  ok('الاسترجاع التلقائي: اللي وقفته خلص بيرجع لوحده، واللي لسه شغال بيفضل ممنوع');

  // 9. جدول جهاز: خدمات ممنوعة في وقت معيّن
  const sched = await asHim(grant)('POST', '/api/net/client', { name: 'موبايل محمد', services: ['tiktok', 'youtube'], schedule: { time_zone: 'Africa/Cairo', mon: { start: 8, end: 14 } } });
  assert.equal(sched.status, 200);
  assert.equal(agh.state.clientUpdates.length, 1);
  assert.deepEqual(agh.state.clientUpdates[0].data.blocked_services, ['tiktok', 'youtube']);
  assert.equal(agh.state.clientUpdates[0].data.blocked_services_schedule.mon.end, 14);
  ok('الجدول: خدمات الجهاز وأوقاتها بتوصل AdGuard');

  // 10. IP غلط مرفوض برسالة مفهومة
  assert.equal((await asHim(grant)('POST', '/api/net/pause', { device: 'حاجة', ip: 'مش-آي-بي', for: '30' })).status, 400);
  ok('الوقفة: جهاز من غير IP معروف مرفوض بكلام مفهوم');

  // 11. النسخة الاحتياطية فيها الوقفات
  const dump = JSON.parse((await him('GET', '/api/export')).text);
  assert.ok(Array.isArray(dump.net_pauses) && dump.net_pauses.length >= 2, 'net_pauses في النسخة');
  ok('النسخة الاحتياطية: وقفات الشبكة جوّاها');
} finally {
  srv.kill(); await agh.close(); await pgc.end(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
