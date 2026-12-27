// المزامنة بين الفون والسيرفر: المواعيد والتذكيرات بتتحفظ على الفون الأول، والسيرفر بيلحق.
// المهم هنا: مفيش تكرار لما الشل يبعت نفس العملية تاني، والسيرفر بيكسب لو هو الأحدث،
// والمسح بيبقى علامة (active=false) مش اختفاء.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 3600 + Math.floor(Math.random() * 300);
const { srv, base } = await startServer(db.url, port, { PUBLIC_ORIGIN: 'https://megahed.tail6c6fc1.ts.net:8443', LIVE_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const PW = 'Megahed-Home-2026!';

try {
  const up = await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: PW });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  const inv = await him('POST', '/api/invite', {});
  assert.equal(inv.status, 200, JSON.stringify(inv.body));
  const reg = await her('POST', '/api/register', { invite: inv.body.code, email: 'her@example.com', name: 'بسنت', password: PW });
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  ok('حسابين في بيت واحد');

  // ---------- السحب ----------
  const p0 = await him('GET', '/api/sync');
  assert.equal(p0.status, 200, JSON.stringify(p0.body));
  assert.ok(Array.isArray(p0.body.schedules) && Array.isArray(p0.body.routines), 'الشكل فيه مواعيد وتذكيرات');
  assert.ok(p0.body.now && !Number.isNaN(Date.parse(p0.body.now)), 'now وقت صالح');
  ok('السحب بيرجع مواعيد وتذكيرات ووقت السيرفر');

  // ---------- إنشاء من الفون (بمعرّف محلي) ----------
  const t0 = new Date().toISOString();
  const created = await him('POST', '/api/sync', { ops: [
    { op_id: 'op-1', kind: 'schedule', action: 'create', local_id: 'local-abc',
      fields: { title: 'اختبار محلي', at: '10:42', days: ['daily'], kind: 'other' } },
  ] });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.deepEqual(created.body.applied, ['op-1'], 'العملية اتطبقت');
  assert.equal(created.body.conflicts.length, 0, 'مفيش تعارض');
  const map = created.body.mapped.find((m) => m.local_id === 'local-abc');
  assert.ok(map && map.id > 0, 'المعرّف المحلي اتربط بمعرّف السيرفر');
  const sched = created.body.schedules.find((s) => s.id === map.id);
  assert.equal(sched.title, 'اختبار محلي');
  assert.equal(sched.at, '10:42');
  assert.ok(Date.parse(sched.updated_at) >= Date.parse(t0) - 2000, 'وقت التعديل اتحط');
  ok('الإنشاء من الفون بيرجع معرّف السيرفر ووقت التعديل');

  // ---------- نفس العملية تاني: مفيش تكرار ----------
  const again = await him('POST', '/api/sync', { ops: [
    { op_id: 'op-1', kind: 'schedule', action: 'create', local_id: 'local-abc', fields: { title: 'اختبار محلي', at: '10:42', days: ['daily'] } },
  ] });
  assert.deepEqual(again.body.applied, ['op-1']);
  assert.equal(again.body.schedules.filter((s) => s.title === 'اختبار محلي').length, 1, 'مفيش صف تاني');
  ok('نفس البصمة مابتتنفذش مرتين');

  // ---------- تعديل مبني على النسخة الصح ----------
  const upd = await him('POST', '/api/sync', { ops: [
    { op_id: 'op-2', kind: 'schedule', action: 'update', id: map.id, base_updated_at: sched.updated_at, fields: { title: 'اختبار بعد التعديل', at: '11:05' } },
  ] });
  assert.deepEqual(upd.body.applied, ['op-2'], JSON.stringify(upd.body.conflicts));
  const afterUpd = upd.body.schedules.find((s) => s.id === map.id);
  assert.equal(afterUpd.title, 'اختبار بعد التعديل');
  assert.equal(afterUpd.at, '11:05');
  assert.ok(Date.parse(afterUpd.updated_at) > Date.parse(sched.updated_at), 'وقت التعديل اتحرك');
  ok('التعديل اللي مبني على النسخة الصح بيتطبق');

  // ---------- تعديل مبني على نسخة قديمة: السيرفر يكسب ----------
  const stale = await him('POST', '/api/sync', { ops: [
    { op_id: 'op-3', kind: 'schedule', action: 'update', id: map.id, base_updated_at: sched.updated_at, fields: { title: 'تعديل فون قديم' } },
  ] });
  assert.equal(stale.body.applied.length, 0, 'ماتطبقش');
  const cf = stale.body.conflicts.find((c) => c.op_id === 'op-3');
  assert.ok(cf && cf.reason === 'newer', JSON.stringify(stale.body.conflicts));
  const keep = stale.body.schedules.find((s) => s.id === map.id);
  assert.equal(keep.title, 'اختبار بعد التعديل', 'السيرفر هو اللي فضل');
  ok('التعديل المبني على نسخة قديمة بيترجع كتعارض والسيرفر بيكسب');

  // ---------- المسح ----------
  const del = await him('POST', '/api/sync', { ops: [
    { op_id: 'op-4', kind: 'schedule', action: 'delete', id: map.id, base_updated_at: afterUpd.updated_at },
  ] });
  assert.deepEqual(del.body.applied, ['op-4'], JSON.stringify(del.body.conflicts));
  const gone = del.body.schedules.find((s) => s.id === map.id);
  assert.equal(gone.active, false, 'المسح علامة مش اختفاء');
  ok('المسح بيبقى active=false والصف لسه باين');

  // ---------- مسح مبني على نسخة قديمة: مابيمسحش ----------
  const delStale = await him('POST', '/api/sync', { ops: [
    { op_id: 'op-5', kind: 'schedule', action: 'delete', id: map.id, base_updated_at: sched.updated_at },
  ] });
  assert.equal(delStale.body.conflicts[0].reason, 'newer');
  assert.equal(delStale.body.schedules.find((s) => s.id === map.id).active, false, 'الصف فضل زي ما هو');
  ok('مسح مبني على نسخة قديمة مابيمسحش حاجة');

  // ---------- since بيرجع اللي اتغيّر بس ----------
  const since = await him('GET', `/api/sync?since=${encodeURIComponent(new Date(Date.now() + 3600e3).toISOString())}`);
  assert.equal(since.status, 200);
  assert.equal(since.body.schedules.length, 0, 'مفيش جديد بعد وقت في المستقبل');
  assert.equal(since.body.routines.length, 0);
  const sinceOld = await him('GET', `/api/sync?since=${encodeURIComponent(t0)}`);
  assert.ok(sinceOld.body.schedules.length >= 1, 'اللي اتغيّر بعد t0 رجع');
  ok('since بيرجع التغييرات من وقته وبس');

  // ---------- التذكيرات: تبع صاحبها ----------
  const rt = await him('POST', '/api/sync', { ops: [
    { op_id: 'op-6', kind: 'routine', action: 'create', local_id: 'local-r1', fields: { title: 'ورد الفون', at: '19:00', days: ['sat'], kind: 'wird' } },
  ] });
  assert.deepEqual(rt.body.applied, ['op-6'], JSON.stringify(rt.body.conflicts));
  const rid = rt.body.mapped.find((m) => m.local_id === 'local-r1').id;
  const herPull = await her('GET', '/api/sync');
  assert.equal(herPull.body.routines.filter((r) => r.id === rid).length, 0, 'تذكيره مش عندها');
  const herTouch = await her('POST', '/api/sync', { ops: [
    { op_id: 'op-7', kind: 'routine', action: 'delete', id: rid, base_updated_at: rt.body.routines.find((r) => r.id === rid).updated_at },
  ] });
  assert.equal(herTouch.body.conflicts[0].reason, 'gone', 'مش قادرة تلمس تذكيره');
  assert.equal(herTouch.body.routines.filter((r) => r.id === rid).length, 0);
  const stillThere = await him('GET', '/api/sync');
  assert.equal(stillThere.body.routines.find((r) => r.id === rid).active, true, 'تذكيره لسه شغال');
  ok('تذكيرات كل واحد لوحده، ومحدش يقدر يمسح تذكير التاني');

  // ---------- العملية الغلط مابتوقعش الطلب كله ----------
  const bad1 = await him('POST', '/api/sync', { ops: [
    { op_id: 'op-8', kind: 'schedule', action: 'create', fields: { title: '', at: '10:00', days: ['daily'] } },
    { op_id: 'op-9', kind: 'schedule', action: 'create', fields: { title: 'سليم', at: '12:00', days: ['daily'] } },
  ] });
  assert.equal(bad1.body.conflicts[0].op_id, 'op-8');
  assert.ok(bad1.body.applied.includes('op-9'), 'الصالح اتطبق');
  assert.ok(bad1.body.schedules.some((s) => s.title === 'سليم'));
  ok('عملية غلط بترجع تعارض لوحدها والباقي بيتطبق');

  console.log(`\nall ${n} checks passed`);
} finally {
  srv.kill();
  await db.drop();
}
