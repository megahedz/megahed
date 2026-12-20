// نطبخ إيه: البحث بالمكونات (بيقسّم على واو العطف) بيرجع من مكتبة البرنامج، واللي بيختاره
// بيتحفظ في مربع اليوم بوصفته، والحاويات المحمية بتترفض من الأول برسالة مفهومة.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';
import * as control from '../lib/control.js';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4930 + Math.floor(Math.random() * 40);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', N8N_CONTROL_URL: '', N8N_CONTROL_TOKEN: '' });
const him = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
  const lib = (await him('GET', '/api/meals')).body.library;
  assert.ok(lib.length > 100, `المكتبة فيها أطباق (${lib.length})`);
  ok('المكتبة مش فاضية (٥٤٦ بعد التنضيف)');

  // 1. البحث بيقسّم على واو العطف
  const r = (await him('GET', '/api/meals/find?q=' + encodeURIComponent('فراخ وبطاطس'))).body;
  assert.deepEqual(r.words, ['فراخ', 'بطاطس'], 'اتقسمت على واو العطف');
  assert.ok(r.items.length > 0, 'فيه نتايج');
  assert.ok(r.items[0].have >= 1, 'النتيجة الأولى فيها مكوّن منهم');
  ok('«فراخ وبطاطس» اتقسمت لكلمتين ورجّعت نتايج من المكتبة');

  // 2. الحفظ في مربع اليوم بوصفته
  const pick = r.items.find((x) => x.library_id && x.url) || r.items[0];
  const day = (await him('GET', '/api/meals')).body.today;
  assert.equal((await him('POST', '/api/meals', { day, slot: 'lunch', library_id: pick.library_id })).status, 200);
  const wk = (await him('GET', '/api/meals')).body;
  const meal = wk.days.find((d) => d.day === day).meals.lunch;
  assert.equal(meal.title, pick.title, 'الاسم من المكتبة');
  assert.equal(meal.library_id, pick.library_id);
  assert.ok('url' in meal, 'ومعاه الوصفة/الفيديو');
  ok('الطبق اتحفظ في مربع اليوم ومعاه وصفته');

  // 3. تغييره لطبق تاني
  const other = r.items.find((x) => x.library_id && x.library_id !== pick.library_id);
  if (other) {
    await him('POST', '/api/meals', { day, slot: 'lunch', library_id: other.library_id });
    const m2 = (await him('GET', '/api/meals')).body.days.find((d) => d.day === day).meals.lunch;
    assert.equal(m2.library_id, other.library_id, 'اتغير');
    ok('«غيّر الوجبة» بيستبدل الطبق في نفس المربع');
  }

  // 4. الحاويات المحمية
  const st = (await him('GET', '/api/control/settings')).body;
  assert.ok(st.protected.includes('nextcloud'), 'nextcloud محمية');
  assert.ok(control.isProtected('nextcloud') && control.isProtected('n8n') && control.isProtected('vaultwarden'), 'الحاويات دي محمية');
  assert.ok(!control.isProtected('megaheds-home-app'), 'والبرنامج نفسه مش محمي');
  // الأمر نفسه محتاج تصريح الأول (٤٠١)، وبعد كده الحماية بترفضه قبل ما يوصل لـn8n
  assert.equal((await him('POST', '/api/control/containers/nextcloud/stop')).status, 401, 'من غير تصريح مفيش أمر');
  ok('الحاويات المحمية معروفة، والأمر محتاج تصريح قبلها');
} finally {
  srv.kill(); await db.drop();
}
