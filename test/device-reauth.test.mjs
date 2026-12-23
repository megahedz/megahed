// التوكن بتاع الجهاز لما يترفض: لازم الشل يعرف السبب، عشان يفرّق بين «الباسورد اتغيّر»
// (يصك توكن جديد بكوكي الجلسة ويكمّل) و«الجهاز اتشال بإيده» أو «الحساب مقفول» (يقف ويقول السبب).
// من غير التفريق ده الإشعارات كانت بتقف ساكتة: الخدمة تلف على ٤٠١ كل دقيقة والكارت يقول «شغالة».
import assert from 'node:assert/strict';
import { scratchDb, startServer } from './lib.mjs';

const db = await scratchDb();
const port = 3900 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, {});
const J = (r) => r.json();
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);

try {
  const setup = await fetch(base + '/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'setup-secret-1', name: 'محمد', email: 'him@example.com', password: 'password-123' }) });
  assert.equal(setup.status, 200);
  const cookie = (setup.headers.get('set-cookie') || '').split(';')[0];
  const asCookie = (p, init = {}) => fetch(base + p, { ...init, headers: { 'Content-Type': 'application/json', cookie, ...(init.headers || {}) } });
  const asToken = (p, tok, init = {}) => fetch(base + p, { ...init, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, ...(init.headers || {}) } });

  // ١) توكن شغال
  const t1 = (await J(await asCookie('/api/device/token', { method: 'POST', body: '{}' }))).token;
  assert.ok(t1 && t1.length > 20, 'الجهاز بياخد توكن');
  assert.equal((await asToken('/api/me', t1)).status, 200, 'والتوكن بيفتح');

  // ٢) باسورد اتغيّر: التوكن القديم يترفض، والسبب بيقول كده — والجلسة نفسها لسه شغالة
  const pw = await asCookie('/api/password', { method: 'POST', body: JSON.stringify({ old: 'password-123', new: 'password-456' }) });
  assert.equal(pw.status, 200, 'الباسورد اتغيّر');
  const denied = await asToken('/api/me', t1);
  assert.equal(denied.status, 401, 'التوكن القديم مابقاش شغال');
  const body = await J(denied);
  assert.equal(body.reason, 'password_changed', 'والسبب: الباسورد اتغيّر');
  assert.equal((await asCookie('/api/me')).status, 200, 'والجلسة نفسها لسه صالحة — فالتجديد ممكن');

  // ٣) الشل يصك توكن جديد بكوكي الجلسة ويكمّل (ده اللي الخدمة هتعمله عند ٤٠١)
  const t2 = (await J(await asCookie('/api/device/token', { method: 'POST', body: JSON.stringify({ label: 'موبايل محمد' }) }))).token;
  assert.notEqual(t2, t1, 'توكن جديد');
  assert.equal((await asToken('/api/me', t2)).status, 200, 'والتوكن الجديد بيفتح من غير أي تدخّل من صاحبه');
  ok('باسورد اتغيّر: السبب بيوصل، والتوكن الجديد بيتصك بكوكي الجلسة والخدمة تكمّل');

  // ٤) جهاز اتشال بإيده: السبب «revoked»، والشل مابيصكش توكن جديد
  const list = await J(await asCookie('/api/devices'));
  const mine = list.devices.find((d) => !d.expired);
  assert.ok(mine, 'الجهاز ظاهر في القايمة');
  assert.equal((await asCookie('/api/devices/' + mine.id, { method: 'DELETE' })).status, 200, 'اتشال');
  const gone = await asToken('/api/me', t2);
  assert.equal(gone.status, 401, 'والتوكن وقع');
  assert.equal((await J(gone)).reason, 'revoked', 'والسبب: اتشال من شاشة الأجهزة');
  ok('جهاز اتشال: السبب «revoked» — الشل يقف وميرجّعش جهاز هو شاله');

  // ٥) حساب مقفول: السبب «locked»
  const t3 = (await J(await asCookie('/api/device/token', { method: 'POST', body: '{}' }))).token;
  assert.equal((await asToken('/api/me', t3)).status, 200, 'توكن شغال قبل القفل');
  const { default: pg } = await import('pg');
  const c = new pg.Client({ connectionString: db.url }); await c.connect();
  await c.query('UPDATE users SET locked=true WHERE email=$1', ['him@example.com']);
  await c.end();
  const locked = await asToken('/api/me', t3);
  assert.equal(locked.status, 401, 'الحساب المقفول مابيقبلش التوكن');
  assert.equal((await J(locked)).reason, 'locked', 'والسبب: مقفول');
  ok('حساب مقفول: السبب «locked» — الشل يقف ويقول السبب، ومفيش تجديد يعمل حاجة');

  console.log(`\nكل ${n} حالات عدّت`);
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { srv.kill(); await db.drop(); process.exit(process.exitCode || 0); }
