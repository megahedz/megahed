// الحاجات اللي بتتفتح على النت: حد المحاولات، وتوكن الجهاز، وإلغاؤه، وعنوان الرجوع بعد الدخول.
// كل فحص هنا بيغطي غلطة كانت موجودة فعلًا في الكود.
import assert from 'node:assert/strict';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 3990 + Math.floor(Math.random() * 20);
const { srv, base } = await startServer(db.url, port);
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', name: 'محمد', email: 'him@example.com', password: 'password-123' });
const post = (url, body, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const bearer = (t) => ({ Authorization: 'Bearer ' + t });

// 1. الحد بيرجع لآخر عنوان في X-Forwarded-For (اللي البروكسي ضافه)، مش الأول اللي العميل بيكتبه
let last = 0;
for (let i = 0; i < 9; i++) {
  // العميل بيغيّر أول عنوان كل مرة — الحيلة اللي كانت بتفتح الباب
  const r = await post('/api/login', { email: 'him@example.com', password: 'غلط' }, { 'x-forwarded-for': `10.0.0.${i}, 100.64.0.9` });
  last = r.status;
}
assert.equal(last, 429, 'بعد ٨ محاولات غلط بيتقفل، حتى لو العميل بيغيّر أول عنوان في الهيدر');
console.log('ok محاولات الباسورد بتتقفل حتى مع X-Forwarded-For مغيّر');

// 2. توكن الجهاز: بيشتغل، وبيتقفل بالخروج، ومابيشتغلش بعد ما ينتهي
const tok = (await him('POST', '/api/device/token', { label: 'موبايل محمد' })).body.token;
const due = await fetch(base + '/api/reminders/due', { headers: bearer(tok) });
assert.equal(due.status, 200, 'التوكن بيفتح التذكيرات');
const devices = (await him('GET', '/api/devices')).body.devices;
assert.ok(devices.some((d) => d.label === 'موبايل محمد'), 'والجهاز بيبان في قايمة الأجهزة');
const out = await fetch(base + '/api/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ device_token: tok }) });
assert.equal(out.status, 200);
assert.equal((await fetch(base + '/api/reminders/due', { headers: bearer(tok) })).status, 401, 'وبعد الخروج التوكن بقى لاغي');
const tok2 = (await him('POST', '/api/device/token')).body.token;
const c = new pg.Client({ connectionString: db.url, ssl: false }); await c.connect();
await c.query("UPDATE device_tokens SET expires_at = now() - interval '1 day' WHERE token_hash = encode(sha256($1::bytea),'hex')", [tok2]);
assert.equal((await fetch(base + '/api/reminders/due', { headers: bearer(tok2) })).status, 401, 'وتوكن منتهي مابيفتحش حاجة');
// سقف الأجهزة: عشرة وبس
for (let i = 0; i < 12; i++) await him('POST', '/api/device/token', { label: 'جهاز ' + i });
const count = (await c.query('SELECT count(*)::int n FROM device_tokens')).rows[0].n;
assert.ok(count <= 10, 'عدد أجهزة المستخدم مابيعديش ١٠: ' + count);
await c.end();
console.log('ok توكن الجهاز: بينتهي، بيتلغي بالخروج، وليه سقف');

// 3. /auth/device بيرجع للشاشة اللي الإشعار بيوصل عليها، ومسار البرنامج بس
const tok3 = (await him('POST', '/api/device/token')).body.token;
const form = (body) => fetch(base + '/auth/device', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
const goTo = async (next) => { const r = await form(new URLSearchParams({ token: tok3, next, shell: 'abc123' }).toString()); return r.headers.get('location'); };
assert.equal(await goTo('/#/chat'), '/#/chat?shell=abc123', 'شاشة الشات مع رقم البناء');
assert.equal(await goTo('//evil.example/x'), '/?shell=abc123', 'عنوان موقع تاني بيترفض ويرجع للرئيسية');
assert.equal(await goTo('https://evil.example/'), '/?shell=abc123');
assert.equal(await goTo('/\\evil'), '/?shell=abc123');
console.log('ok /auth/device بيرجع لشاشة البرنامج بس، مش لأي موقع');
srv.kill(); await db.drop(); process.exit(0);
