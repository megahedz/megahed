// التحكم في السيرفر وإدارة الحسابات: مالك بس، مش من الفانل، وبالباسورد، وكل أمر في audit_log.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';
import { fakeControl } from './fake-control.mjs';

const db = await scratchDb();
const port = 4100 + Math.floor(Math.random() * 80);
const n8n = await fakeControl();
const { srv, base } = await startServer(db.url, port, {
  N8N_CONTROL_URL: n8n.url, N8N_CONTROL_TOKEN: 'control-token-1', CONTROL_CONTAINERS: 'app,db,apk',
});
const him = client(base), her = client(base);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const pgc = new pg.Client({ connectionString: db.url, ssl: false }); await pgc.connect();
const withGrant = (grant, extra = {}) => (method, url, body) => fetch(base + url, {
  method, headers: { 'Content-Type': 'application/json', cookie: him.cookie(), 'x-mh-grant': grant, ...extra },
  body: body ? JSON.stringify(body) : undefined,
});
const funnel = { 'Tailscale-Funnel-Request': '1' };

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  // المدام: عضو، بجلسة حقيقية
  await pgc.query(`INSERT INTO users (household_id,email,name,pass,role,phone,weak_password_ok)
    VALUES (1,'h@phone.local','المدام',$1,'member','+201202009889',true)`,
    [(await import('../lib/pass.js')).hashPass('1992')]);
  assert.equal((await her('POST', '/api/login', { email: '01202009889', password: '1992' })).status, 200);

  // 1. العضو مش بيوصل لحاجة من دول
  for (const [m, u] of [['GET', '/api/users'], ['GET', '/api/control/containers'], ['GET', '/api/audit'], ['POST', '/api/control/restart']]) {
    const r = await her(m, u, m === 'POST' ? {} : undefined);
    assert.equal(r.status, 403, `العضو مرفوض على ${u}`);
  }
  ok('الصلاحية: العضو مابيوصلش لشاشة الحسابات ولا التحكم ولا السجل');

  // 2. من غير تصريح باسورد: مفيش أمر
  assert.equal((await him('GET', '/api/control/containers')).status, 401, 'من غير باسورد مفيش تحكم');
  assert.equal((await him('POST', '/api/control/unlock', { password: 'غلط' })).status, 401, 'وباسورد غلط مابيفتحش');
  const unlock = await him('POST', '/api/control/unlock', { password: 'passpass1' });
  assert.equal(unlock.status, 200);
  const grant = unlock.body.grant;
  assert.ok(grant && unlock.body.expires_in === 300, 'والباسورد الصح بيدي تصريح ٥ دقايق');
  ok('الباسورد: مفيش أمر من غيره، والتصريح ٥ دقايق');

  // 3. الفانل: مرفوض حتى بالتصريح
  const g = withGrant(grant);
  assert.equal((await g('GET', '/api/control/containers', undefined)).status, 200, 'من البيت بيمشي');
  for (const [m, u, b] of [['GET', '/api/control/containers'], ['POST', '/api/control/restart', {}], ['GET', '/api/users'], ['GET', '/api/audit']]) {
    const r = await g(m, u, b);
    const r2 = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json', cookie: him.cookie(), 'x-mh-grant': grant, ...funnel }, body: b ? JSON.stringify(b) : undefined });
    assert.equal(r2.status, 403, `الفانل مرفوض على ${u}`);
  }
  ok('الفانل: كل التحكم وإدارة الحسابات مرفوضين من بره البيت');

  // 4. الحاويات: القايمة من n8n، والأوامر بتمشي، واللي بره القايمة بيترفض قبل ما يوصل
  const list = await (await g('GET', '/api/control/containers')).json();
  assert.equal(list.ok, true);
  assert.ok(list.containers.some((c) => c.name === 'app'), 'القايمة جاية من n8n');
  const before = n8n.calls.length;
  assert.equal((await g('POST', '/api/control/containers/jellyfin/restart', {})).status, 400, 'حاوية بره القايمة مرفوضة');
  assert.equal(n8n.calls.length, before, 'وماتوصلش لـ n8n أصلًا');
  const restart = await (await g('POST', '/api/control/containers/app/restart', {})).json();
  assert.equal(restart.ok, true);
  assert.deepEqual(n8n.calls.at(-1), { action: 'restart', target: 'app', minutes: 0, lines: 200 }, 'الأمر وصل صح');
  assert.equal((await g('POST', '/api/control/containers/app/rm', {})).status, 400, 'أمر مش في القايمة مرفوض');
  ok('الحاويات: القايمة من n8n، والبدء/الإيقاف/الريستارت بيمشوا، والاسم الغلط بيترفض قبل n8n');

  // 5. التنويم: المدة بحدود، واللوج والمساحة والتحميلات بترجع
  assert.equal((await g('POST', '/api/control/suspend', { minutes: 0 })).status, 400, 'مدة صفر مرفوضة');
  assert.equal((await g('POST', '/api/control/suspend', { minutes: 9000 })).status, 400, 'وأكتر من ١٢ ساعة مرفوضة');
  assert.equal((await (await g('POST', '/api/control/suspend', { minutes: 30 })).json()).ok, true, 'ونص ساعة بيمشي');
  assert.ok((await (await g('GET', '/api/control/containers/app/logs')).json()).lines.length, 'اللوج بيرجع');
  assert.ok((await (await g('GET', '/api/control/disk')).json()).disks.length, 'والمساحة');
  assert.ok((await (await g('GET', '/api/control/downloads')).json()).items.length, 'والتورنت');
  ok('التحكم: تنويم بحدود، ولوج ومساحة وتحميلات من نفس الـ webhook');

  // 6. السجل: كل أمر اتكتب
  const audit = (await (await g('GET', '/api/audit')).json()).entries;
  assert.ok(audit.some((e) => e.action === 'restart' && e.target === 'app' && e.result === 'تم'), 'الريستارت في السجل');
  assert.ok(audit.some((e) => e.action === 'suspend'), 'والتنويم');
  assert.ok(audit.some((e) => e.action === 'unlock' && e.result === 'اتفتح'), 'وفتح الباسورد نفسه');
  ok('السجل: كل أمر — وفتح الباسورد كمان — متسجّل بمين وإيه وإمتى');

  // 7. إدارة الحسابات: القايمة، الإضافة، القفل بيوقف الجلسة والتوكن
  const users = (await (await g('GET', '/api/users')).json()).users;
  assert.equal(users.length, 2, 'حسابين');
  const owner = users.find((u) => u.role === 'owner');
  assert.equal(owner.self, true, 'وبيعرف نفسه');
  const added = await (await g('POST', '/api/users', { name: 'عضو جديد', phone: '0100 000 0000', password: '1234' })).json();
  assert.ok(added.id && added.weak === true, 'حساب جديد بباسورد ضعيف');
  assert.equal((await g('POST', '/api/users', { name: 'تكرار', phone: '01000000000', password: '1234' })).status, 400, 'ونفس الرقم مرفوض');

  // جلسة وتوكن للمدام قبل القفل
  const devTok = (await her('POST', '/api/device/token')).body.token;
  assert.equal((await her('GET', '/api/me')).status, 200, 'الجلسة شغالة قبل القفل');
  const herId = users.find((u) => u.role === 'member').id;
  assert.equal((await g('POST', `/api/users/${herId}/lock`, {})).status, 200, 'القفل بيتم');
  assert.equal((await her('GET', '/api/me')).status, 401, 'والجلسة القديمة بقت مرفوضة');
  const tok = await fetch(base + '/api/me', { headers: { Authorization: 'Bearer ' + devTok } });
  assert.equal(tok.status, 401, 'وتوكن الجهاز القديم كمان');
  const lockedRow = (await (await g('GET', '/api/users')).json()).users.find((u) => u.id === herId);
  assert.equal(lockedRow.locked, true, 'ومكتوب في القايمة إنه مقفول');
  assert.equal((await her('POST', '/api/login', { email: '01202009889', password: '1992' })).status, 403, 'والدخول مرفوض لأنه مقفول');
  assert.equal((await g('POST', `/api/users/${herId}/unlock`, {})).status, 200, 'وفتحه');
  assert.equal((await her('POST', '/api/login', { email: '01202009889', password: '1992' })).status, 200, 'وبقى يدخل تاني');
  ok('القفل: بيقطع الجلسة والتوكن والدخول، والفتح بيرجّعهم');

  // 8. المالك مابيقفلش ولا يحذف نفسه، والحذف مابيضيّعش بيانات
  assert.equal((await g('POST', `/api/users/${owner.id}/lock`, {})).status, 400, 'مابيقفلش نفسه');
  assert.equal((await g('DELETE', `/api/users/${owner.id}`)).status, 400, 'ومابيحذفش نفسه');
  // صف حقيقي ليها (عداد القهوة) عشان الحذف يبقى هيديّع بيانات فعلًا
  await pgc.query(`INSERT INTO coffee (user_id, day, cups) VALUES ($1, '2026-12-20', 2)`, [herId]);
  const del = await g('DELETE', `/api/users/${herId}`);
  assert.equal(del.status, 409, 'حذف حساب ليه بيانات مرفوض');
  assert.match((await del.json()).error, /اقفليه بدل ما تحذفه/, 'وبيقول اقفليه بدل ما تحذفه');
  const clean = await g('DELETE', `/api/users/${added.id}`);
  assert.equal(clean.status, 200, 'والحساب اللي مالوش بيانات بيتحذف');
  ok('الحذف: مابيخليش بيانات يتيمة — الحساب اللي ليه صفوف بيترفض، والمالك مابيحذفش نفسه');

  // 9. وكل ده في السجل
  const audit2 = (await (await g('GET', '/api/audit')).json()).entries;
  for (const a of ['user_add', 'user_lock', 'user_unlock', 'user_delete']) {
    assert.ok(audit2.some((e) => e.action === a), `${a} في السجل`);
  }
  ok('سجل الحسابات: الإضافة والقفل والفتح والحذف كلهم متسجّلين');

  // 10. وركفلو n8n نفسه: أوامر حقيقية من بوت الموميغا، مش مخترعة
  const wf = JSON.parse(fs.readFileSync(new URL('../deploy/n8n/mh-control.nodes.json', import.meta.url), 'utf8'));
  const js = wf.nodes.map((x) => x.parameters?.jsCode || '').join('\n');
  assert.ok(js.includes('docker-proxy:2375'), 'بيكلم docker-proxy زي البوت');
  assert.ok(js.includes("/containers/json?all=true"), 'وقايمة الحاويات من Docker API');
  assert.ok(js.includes("'?t=10'"), 'والأوامر بنفس مهلة الإيقاف اللي في البوت (t=10)');
  assert.ok(js.includes("'/containers/' + hit.Id + '/' + action"), 'والأمر بيتنفّذ على الحاوية نفسها بالـid');
  assert.ok(js.includes('/home/node/.n8n/rest-request'), 'والنوم عن طريق ملف الجسر اللي جسر الهوست بيراقبه');
  assert.ok(js.includes("Math.min(240, Math.max(5, mins))"), 'وبحدود البوت نفسه: ٥ دقايق لـ٤ ساعات');
  assert.ok(js.includes('/api/v2/auth/login') && js.includes('/api/v2/torrents/info'), 'وqBittorrent بنفس مساراته');
  assert.ok(js.includes('QB_USER') && js.includes('QB_PASS'), 'وبياخد بيانات qB من متغيرات بيئة n8n');
  assert.ok(!/PUT_QB_USERNAME|PUT_QB_PASSWORD/.test(js), 'ومفيش باسورد مزروع في الملف');
  const webhook = wf.nodes.find((x) => x.type === 'n8n-nodes-base.webhook');
  assert.equal(webhook.parameters.authentication, 'headerAuth', 'والـwebhook محمي بـHeader Auth');
  const sw = wf.nodes.find((x) => x.type === 'n8n-nodes-base.switch');
  const outs = wf.connections['أي أمر؟'].main.length;
  assert.equal(outs, 8, 'وثمانية أوامر مفرّزة');
  for (const branch of wf.connections['أي أمر؟'].main) {
    assert.ok(branch[0] && wf.connections[branch[0].node], `الفرع ${branch[0]?.node} متوصل لمكان`);
  }
  ok('وركفلو n8n: نفس أوامر البوت (docker-proxy، ملف النوم، qBittorrent) وكل فرع متوصل برد');

} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { await pgc.end(); srv.kill(); await n8n.close(); await db.drop(); }
