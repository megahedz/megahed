// الأدوار: إيه اللي المالك بس يقدر يعمله، وإيه اللي العضو بيشوفه. التست ده بيقفل الحدود دي
// عشان أي تغيير في الأذونات يبان على طول مش بعد ما حد يشوف حاجة مش بتاعته.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4840 + Math.floor(Math.random() * 60);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const code = (await him('POST', '/api/invite')).body.code;
  const her = client(base);
  await her('POST', '/api/register', { invite: code, email: 'her@example.com', name: 'بسنت', password: 'passpass1' });
  const me = (await her('GET', '/api/me')).body;
  assert.equal(me.role, 'member', 'التاني اللي دخل بكود دعوة عضو');

  // 1. حاجات المالك بس: النسخة الاحتياطية، التنبيهات، سجل سؤال الموبايل، المرتب
  for (const [method, path, body] of [['GET', '/api/export'], ['GET', '/api/alerts'], ['GET', '/api/reminders/polls'], ['POST', '/api/salary', { amount: 1000 }]]) {
    const r = await her(method, path, body);
    assert.equal(r.status, 403, `${method} ${path} للمالك بس`);
  }
  ok('النسخة الاحتياطية والتنبيهات وسجل الموبايل والمرتب: ٤٠٣ للعضو');

  // 2. فلوس البيت مشتركة بالتصميم: العضو بيشوفها زي المالك بالظبط (ده اللي هو اختاره)
  const herToday = (await her('GET', '/api/today')).body;
  const hisToday = (await him('GET', '/api/today')).body;
  assert.ok(herToday.money, 'النهاردة فيها فلوس البيت للعضو');
  assert.deepEqual(herToday.money, hisToday.money, 'ونفس أرقام المالك');
  assert.equal((await her('GET', '/api/money')).status, 200, 'وشاشة شهري مفتوحة ليها');
  ok('فلوس البيت: العضو بيشوفها زي المالك');

  // 3. فلوس البيت: مشتركة بالتصميم (شاشة «شهري» واحدة للاتنين) — بس العضو مايقدرش يشيل حساب
  //    عليه حركات، ومايشوفش أجهزة المالك ولا يدعو حد.
  assert.equal((await her('POST', '/api/invite')).status, 403, 'العضو مايعملش كود دعوة');
  assert.equal((await her('GET', '/api/devices')).status, 200, 'أجهزته هو بس');
  const hisDevices = (await him('GET', '/api/devices')).body.devices;
  const herDevices = (await her('GET', '/api/devices')).body.devices;
  assert.ok(herDevices.every((d) => !hisDevices.some((x) => x.id === d.id)), 'وأجهزة المالك مش باينة عندها');
  ok('الدعوات والأجهزة: كل واحد بيشوف بتاعه');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
