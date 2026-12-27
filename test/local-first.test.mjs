// المواعيد والتذكيرات محليًا: الحفظ على الفون، حجز المنبّه في نفس اللحظة، والمزامنة بعدين.
// الاختبار ده بيشتغل على منطق الصفحة (التحويل والكاش) وعلى الكود اللي في الشل اللي بيعمل الحجز.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { reminderRoute, offlineWrite, mirrorWrite, mergeLocal, readCache, writeCache } from '../public/js/local.js';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// ---------- التحويل من مسارات الشاشة للشل ----------
assert.deepEqual(reminderRoute('POST', '/api/schedules'), { kind: 'schedule', action: 'create' });
assert.deepEqual(reminderRoute('PATCH', '/api/schedules/12'), { kind: 'schedule', action: 'update', id: '12' });
assert.deepEqual(reminderRoute('DELETE', '/api/schedules/12'), { kind: 'schedule', action: 'delete', id: '12' });
assert.deepEqual(reminderRoute('POST', '/api/routines'), { kind: 'routine', action: 'create' });
assert.deepEqual(reminderRoute('PATCH', '/api/routines/7?x=1'), { kind: 'routine', action: 'update', id: '7' });
assert.deepEqual(reminderRoute('DELETE', '/api/routines/7'), { kind: 'routine', action: 'delete', id: '7' });
assert.equal(reminderRoute('GET', '/api/schedules'), null, 'القراية مش كتابة');
assert.equal(reminderRoute('POST', '/api/money'), null, 'مسارات تانية مالهاش علاقة');
ok('المسارات اللي بتتحفظ محليًا هي المواعيد والتذكيرات بس');

// ---------- الشل الوهمي ----------
const calls = [];
globalThis.window = { MHAlarms: {
  supported: () => true,
  save: (kind, json, queue) => { calls.push({ kind, json: JSON.parse(json), queue }); return 'local-abc'; },
  remove: (kind, id, queue) => { calls.push({ kind, id, queue }); },
  syncNow: () => { calls.push({ sync: true }); },
  list: (kind) => JSON.stringify(kind === 'schedule'
    ? [{ id: 'local-abc', title: 'اختبار', at: '10:42', days: ['daily'], active: true, pending: true }]
    : [{ id: 'local-r', title: 'ورد', at: '19:00', days: ['sat'], active: true, pending: true }]),
  pending: () => 1,
} };

// ---------- مفيش نت: الحفظ بيتم محليًا وبيتحجز ----------
calls.length = 0;
const off = offlineWrite('POST', '/api/schedules', { title: 'اختبار', at: '10:42', days: ['daily'] });
assert.equal(off.pending, true);
assert.equal(calls.length, 1);
assert.equal(calls[0].queue, true, 'بيتحفظ في طابور الرفع');
assert.equal(calls[0].kind, 'schedule');
ok('من غير نت الموعد بيتحفظ على الفون في طابور الرفع');

calls.length = 0;
offlineWrite('DELETE', '/api/routines/9', null);
assert.deepEqual(calls[0], { kind: 'routine', id: '9', queue: true });
ok('المسح من غير نت بيتسجل كعملية مستنية كمان');

// ---------- السيرفر حفظ: نسخة محلية بس، من غير طابور ----------
calls.length = 0;
mirrorWrite('POST', '/api/schedules', { title: 'اختبار', at: '10:42' }, { id: 31 });
assert.equal(calls[0].queue, false, 'مايتسجلش في الطابور تاني');
assert.equal(calls[0].json.id, 31, 'بياخد رقم السيرفر');
assert.ok(calls.some((c) => c.sync), 'وبيطلب مزامنة فورية');
ok('لما السيرفر يحفظ، النسخة المحلية بتاخد رقمه وبتتحجز فورًا');

// ---------- الشاشة بتبان لما النت يقطع ----------
const payload = { day: '2026-12-27', day_key: 'sun', schedules: [], all_schedules: [], routines: [] };
const merged = mergeLocal(payload);
assert.equal(merged.all_schedules.length, 1, 'الموعد اللي على الفون بان في القايمة');
assert.equal(merged.schedules.length, 1, 'وبان في مواعيد النهاردة');
assert.equal(merged.routines.length, 1, 'والتذكير كمان');
assert.equal(merged.all_schedules[0].pending, true, 'ومعلّم إنه لسه مرفوعش');
assert.equal(merged.schedules[0].start, '10:42', 'بوقته اللي اتحفظ بيه');
ok('قايمة المواعيد بتدمج اللي على الفون مع آخر رد من السيرفر');

// الكاش نفسه
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
writeCache('/api/habits', payload);
const back = readCache('/api/habits');
assert.equal(back.offline, true);
assert.equal(back.all_schedules.length, 1, 'الكاش رجع وفيه اللي على الفون');
assert.equal(readCache('/api/money'), null, 'مش كل حاجة بتتكاش');
ok('الكاش بيرجع آخر نسخة واللي على الفون فوقها');

// ---------- الشل نفسه ----------
const read = (p) => fs.readFileSync(new URL('../android/app/src/main/java/eg/megahed/home/' + p, import.meta.url), 'utf8');
const svc = read('ReminderService.java');
assert.ok(/HandlerThread/.test(svc) && /new Handler\(worker\.getLooper\(\)\)/.test(svc),
  'اللفة على خيط خلفي: على الخيط الرئيسي أندرويد بيرفض الاتصال وده كان سبب «مفيش رد»');
assert.ok(/Sync\.round\(ctx, LAST_BASE, token\)/.test(svc), 'بعد نجاح اللفة بيتم رفع اللي اتعمل على الفون');
const sched = read('AlarmScheduler.java');
assert.ok(/LocalStore\.upcoming/.test(sched), 'الحجز بيضم اللي على الفون مع اللي جاي من السيرفر');
const store2 = read('LocalStore.java');
assert.ok(/enqueue/.test(store2) && /base_updated_at/.test(store2), 'كل عملية بتتسجل ببصمة ونسخة أساس');
assert.ok(/keepLost/.test(store2), 'التعديل اللي اترجع بيتحفظ مش بيضيع');
const act = read('MainActivity.java');
assert.ok(/new Alarms\(\), "MHAlarms"/.test(act), 'الجسر متسجل للصفحة');
assert.ok(/private void bookNow\(\)/.test(act), 'الحجز الفوري موجود');
ok('الشل بيحجز على خيط خلفي، بيضم المحلي، وبيزامن بعد النجاح');

console.log(`\nall ${n} checks passed`);
