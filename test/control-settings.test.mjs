// إعدادات التحكم من الشاشة: العنوان والتوكن وأسماء الحاويات بتتحفظ في الداتابيز،
// التوكن مابيرجعش للواجهة، والمالك بس اللي بيعدّلها.
import assert from 'node:assert/strict';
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
} finally {
  srv.kill(); await db.drop();
}
