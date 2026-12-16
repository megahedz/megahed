// The notification line is worked out at send time, so a late push tells the truth.
// 06:52 sunrise, 17:02 maghrib, reminders half an hour before each.
import assert from 'node:assert/strict';
import { adhkarLine } from '../lib/adhkar.js';

const solar = { sunrise: '06:52', morning: '06:22', maghrib: '17:02', evening: '16:32' };
const at = (h, m) => h * 60 + m;

assert.equal(adhkarLine('morning', solar, at(6, 22)), 'الشروق 06:52 · فاضل 30 دقيقة');
console.log('ok on time: the reminder says half an hour to sunrise');

// the case from his phone: due 06:22, arrived 07:24, and the old text still said "half an hour"
const late = adhkarLine('morning', solar, at(7, 24));
assert.equal(late, 'الشروق 06:52 · فاتت 32 دقيقة');
assert.ok(!late.includes('فاضل'), 'a late reminder must not claim time is left');
console.log('ok late: says 32 minutes past sunrise, never "in half an hour"');

assert.equal(adhkarLine('morning', solar, at(6, 52)), 'الشروق 06:52 · دلوقتي');
assert.equal(adhkarLine('morning', solar, at(6, 30)), 'الشروق 06:52 · فاضل 22 دقيقة');
console.log('ok the countdown follows the actual time');

assert.equal(adhkarLine('evening', solar, at(16, 32)), 'المغرب 17:02 · فاضل 30 دقيقة');
assert.equal(adhkarLine('evening', solar, at(17, 40)), 'المغرب 17:02 · فاتت 38 دقيقة');
console.log('ok evening uses maghrib');
