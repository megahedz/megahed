// إعدادات التحكم من الشاشة: العنوان والتوكن وأسماء الحاويات بتتحفظ في الداتابيز،
// التوكن مابيرجعش للواجهة، والمالك بس اللي بيعدّلها.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4890 + Math.floor(Math.random() * 40);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', N8N_CONTROL_URL: '', N8N_CONTROL_TOKEN: '' });
const him = client(base), her = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'Her-home-2026' });

  // 1. في الأول: مش متظبط
  let s = (await him('GET', '/api/control/settings')).body;
  assert.equal(s.source, 'none');
  assert.equal(s.token_set, false);
  ok('قبل أي حاجة: التحكم مش متظبط');

  // 2. الحفظ من الشاشة
  const saved = await him('POST', '/api/control/settings', {
    url: 'http://192.168.100.8:5678/webhook/mh-control',
    token: 'secret-token-123',
    containers: 'n8n, jellyfin, vaultwarden',
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.url, 'http://192.168.100.8:5678/webhook/mh-control');
  assert.equal(saved.body.source, 'screen', 'الشاشة بقت المصدر');
  assert.equal(saved.body.token_set, true);
  assert.deepEqual(saved.body.containers, ['n8n', 'jellyfin', 'vaultwarden'], 'أسماء الحاويات اتغيرت');
  ok('العنوان والتوكن والحاويات اتحفظوا من الشاشة');

  // 3. التوكن مابيرجعش أبدًا
  const again = await him('GET', '/api/control/settings');
  assert.ok(!JSON.stringify(again.body).includes('secret-token-123'), 'التوكن مش في الرد');
  assert.equal(again.body.token_set, true, 'بس بيقول إنه محفوظ');
  ok('التوكن مابيرجعش للواجهة');

  // 4. الشاشة بتكسب على .env، وتعديل الأسماء بيغير المسموح
  await him('POST', '/api/control/settings', { containers: 'n8n, nextcloud' });
  const st = (await him('GET', '/api/control/state')).body;
  assert.deepEqual(st.allowed, ['n8n', 'nextcloud'], 'القايمة اللي على الشاشة هي اللي ماشية');
  ok('الشاشة بتكسب، وأي اسم برّا القايمة بيترفض');

  // 5. المدام مابتقدرش
  assert.equal((await her('GET', '/api/control/settings')).status, 403);
  assert.equal((await her('POST', '/api/control/settings', { url: 'http://x/y' })).status, 403);
  ok('الإعدادات للمالك بس');

  // 6. عنوان غلط بيترفض
  assert.equal((await him('POST', '/api/control/settings', { url: 'n8n:5678' })).status, 400);
  ok('عنوان من غير http بيترفض');

  // 7. المراقبة: إعداداتها منفصلة وعنوانها الافتراضي تيلسكيل
  const m0 = (await him('GET', '/api/monitor/settings')).body;
  assert.equal(m0.source, 'none');
  assert.match(m0.example, /^http:\/\/100\.126\.253\.34:5678\/webhook\/mh-server-status$/, 'المثال تيلسكيل مش LAN');
  ok('المراقبة: مثالها عنوان تيلسكيل وبآخره mh-server-status');

  const ms = await him('POST', '/api/monitor/settings', { url: m0.example, token: 'monitor-token-xyz', header: 'x-mh-token' });
  assert.equal(ms.status, 200);
  assert.equal(ms.body.source, 'screen');
  assert.equal(ms.body.token_set, true);
  assert.ok(!JSON.stringify(ms.body).includes('monitor-token-xyz'), 'توكن المراقبة مابيرجعش');
  ok('المراقبة: العنوان والتوكن بيتحفظوا من الشاشة والتوكن مايظهرش');

  // 8. توكن المراقبة مش هو توكن التحكم
  const ctl = (await him('GET', '/api/control/settings')).body;
  assert.equal(ctl.token_set, true, 'التحكم لسه بتوكنه');
  const rows = await new Promise((res, rej) => {
    const c = new (require('pg').Client)({ connectionString: db.url, ssl: false });
    c.connect().then(() => c.query("SELECT key FROM settings WHERE key LIKE '%token%' ORDER BY key")).then((r) => { c.end(); res(r.rows.map((x) => x.key)); }).catch(rej);
  });
  assert.deepEqual(rows, ['control_token', 'monitor_token'], 'مفتاحين منفصلين في الداتابيز');
  ok('توكن المراقبة وتوكن التحكم منفصلين');
} finally {
  srv.kill(); await db.drop();
}
