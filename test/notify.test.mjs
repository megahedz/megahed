// Every notification carries the screen it belongs to. This is the whole contract a tap relies on.
import assert from 'node:assert/strict';
import { adhkarPayload, routinePayload, appointmentPayload, notePayload, seenPayload, testPayload, prayerPayload, taxPayload, ROUTES } from '../lib/notify.js';

assert.equal(adhkarPayload('morning', 'الشروق 06:52 · فاضل 30 دقيقة').url, '/#/adhkar?part=morning');
assert.equal(adhkarPayload('evening', 'المغرب 17:02 · فاضل 30 دقيقة').url, '/#/adhkar?part=evening');
assert.equal(adhkarPayload('morning', 'x').title, 'أذكار الصباح');
console.log('ok the adhkar reminder carries the set it is about');

assert.equal(routinePayload('متابعة حفظ الولاد', '19:30').url, '/#/today');
assert.equal(routinePayload('متابعة حفظ الولاد', '19:30', true).body, 'متابعة حفظ الولاد · كان 19:30');
console.log('ok a routine reminder opens الرئيسية, where the routines are');

assert.equal(appointmentPayload('وردي', '19:00').url, '/#/habits');
assert.equal(appointmentPayload('وردي', '19:00', true).body, 'وردي · كان 19:00');
console.log('ok an appointment reminder opens المواعيد');

assert.equal(notePayload('حضانة عبدالله', 'هتتأخر شوية').url, '/#/habits');
assert.equal(seenPayload('حضانة عبدالله', 'هتتأخر شوية').title, 'ملاحظتك اتشافت');
assert.equal(testPayload().url, '/#/today');
assert.equal(prayerPayload('العصر', '14:43').url, '/#/prayer');
assert.equal(prayerPayload('العصر', '14:43').title, 'صلاة العصر');
assert.equal(taxPayload('إقرار ضريبة القيمة المضافة (نموذج 10)', '2026-12-31', 5).url, '/#/tax');
assert.ok(taxPayload('إقرار ضريبة القيمة المضافة (نموذج 10)', '2026-12-31', 5).body.includes('باقي 5 يوم'));
assert.ok(taxPayload('إقرار ضريبة القيمة المضافة (نموذج 10)', '2026-12-31', 0).body.includes('النهارده آخر ميعاد'));
console.log('ok notes and the test notification have their screens too');

// nothing may point at a screen the router does not have
for (const url of [ROUTES.today, ROUTES.appointments, ROUTES.adhkar('morning'), ROUTES.adhkar('evening'), ROUTES.media, ROUTES.wants, ROUTES.prayer, ROUTES.tax]) {
  assert.ok(/^\/#\/[a-z]+(\?part=(morning|evening))?$/.test(url), `unexpected route ${url}`);
}
console.log('ok every route is a hash the app knows');

// the worker half of the tap: tell the open app where to go, and open it there when it is closed
import { readFileSync } from 'node:fs';
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const click = sw.slice(sw.indexOf("addEventListener('notificationclick'"));
assert.ok(/data\.url/.test(click), 'the tap reads the url the push carried');
assert.ok(/postMessage\(\{ type: 'route', url \}\)/.test(click), 'an open app is told to move to that screen');
assert.ok(/openWindow\(url\)/.test(click), 'a closed app is opened straight on that screen');
assert.ok(/navigate\(url\)/.test(click), 'a tab the worker does not control is still moved');
assert.ok(!/c\.navigate\(url\); return c\.focus\(\)/.test(click), 'focusing without waiting for the move is gone');
console.log('ok the tap moves the open app and opens a closed one on the right screen');
