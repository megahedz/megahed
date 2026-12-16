// تقويم الالتزامات الضريبية: التواريخ نفسها هي اللي بتوصل له في التنبيه، فبتتجرّب لوحدها
// على شهور مختلفة، ومعاها إن كل قاعدة ليها مصدر (القاعدة اللي ملهاش مصدر ما بتتحطش أصلًا).
import assert from 'node:assert/strict';
import { RULES, occurrences, daysBetween, dueLine, ruleByKey } from '../lib/tax.js';

const dues = (from, to) => occurrences(from, to).map((o) => `${o.key} ${o.due}`);

// القيمة المضافة: آخر يوم في الشهر اللي بعد الفترة الضريبية، وفبراير و٣١ يوم بيتقفلوا صح
assert.ok(dues('2026-12-01', '2026-12-31').includes('vat 2026-12-31'), 'قيمة مضافة نوفمبر → ٣١ ديسمبر');
assert.ok(dues('2027-01-01', '2027-01-31').includes('vat 2027-01-31'), 'قيمة مضافة ديسمبر → ٣١ يناير');
assert.ok(dues('2027-02-01', '2027-02-28').includes('vat 2027-02-28'), 'قيمة مضافة يناير → ٢٨ فبراير');
assert.ok(dues('2027-03-01', '2027-03-31').includes('vat 2027-03-31'), 'قيمة مضافة فبراير → ٣١ مارس');
assert.ok(dues('2028-02-01', '2028-02-29').includes('vat 2028-02-29'), 'سنة كبيسة: ٢٩ فبراير');
console.log('ok القيمة المضافة: آخر يوم في الشهر اللي بعده، وفبراير و٢٩ فبراير مظبوطين');

// توريد المخصوم: أول ١٥ يوم من الشهر اللي بعده
assert.ok(dues('2026-12-01', '2026-12-31').includes('deposit 2026-12-15'));
assert.ok(dues('2027-01-01', '2027-01-31').includes('deposit 2027-01-15'));
console.log('ok المخصوم الشهري: يوم ١٥ من الشهر اللي بعده');

// الربع سنوي: آخر يوم في الشهر اللي بعد نهاية الربع
assert.ok(dues('2027-01-01', '2027-01-31').includes('f4 2027-01-31'), 'الربع الرابع → آخر يناير');
assert.ok(dues('2027-01-01', '2027-01-31').includes('f41 2027-01-31'), 'نموذج ٤١ نفس الميعاد');
assert.ok(dues('2027-04-01', '2027-04-30').includes('f4 2027-04-30'), 'الربع الأول → آخر أبريل');
assert.ok(!dues('2027-02-01', '2027-02-28').some((x) => x.startsWith('f4 ')), 'مفيش ربع سنوي في فبراير');
console.log('ok نموذج ٤ ونموذج ٤١: آخر يوم في الشهر اللي بعد الربع، ومش كل شهر');

// السنوي: التسوية آخر يناير، وإقرار الأشخاص الاعتبارية ٣٠ أبريل، عن السنة اللي قبلها
assert.ok(dues('2027-01-01', '2027-01-31').includes('payroll-annual 2027-01-31'));
assert.ok(dues('2027-04-01', '2027-04-30').includes('cit-annual 2027-04-30'));
const jan = occurrences('2027-01-01', '2027-01-31').find((o) => o.key === 'payroll-annual');
assert.equal(jan.period, 'سنة 2026', 'التسوية اللي في يناير ٢٠٢٧ عن سنة ٢٠٢٦');
const apr = occurrences('2027-04-01', '2027-04-30').find((o) => o.key === 'cit-annual');
assert.equal(apr.period, 'سنة 2026', 'إقرار أبريل ٢٠٢٧ عن سنة ٢٠٢٦');
console.log('ok السنوي: آخر يناير للتسوية و٣٠ أبريل للإقرار، وعن السنة اللي قبلها');

// كل قاعدة ليها مصدر مفتوح ومكتوب، والتواريخ كلها سليمة ومرتبة
for (const r of RULES) {
  assert.ok(r.sources && r.sources.length > 0, `${r.key} ملهاش مصدر`);
  for (const s of r.sources) {
    assert.match(s.url, /^https?:\/\//, `${r.key}: مصدر مش لينك`);
    assert.ok(s.title && s.title.length > 5, `${r.key}: مصدر من غير عنوان`);
  }
  assert.ok(Number.isInteger(r.lead) && r.lead >= 0 && r.lead <= 90, `${r.key}: مدة تنبيه غريبة`);
  assert.ok(r.basis && r.basis.length > 5, `${r.key}: مفيش شرح للميعاد`);
}
console.log('ok كل التزام وراه مصدر مكتوب ولينك، وله مدة تنبيه معقولة');

const many = occurrences('2026-01-01', '2027-12-31');
assert.ok(many.length > 60, 'سنتين فيهم استحقاقات كتير');
assert.deepEqual(many.map((o) => o.due), [...many.map((o) => o.due)].sort(), 'القايمة مرتبة بالميعاد');
assert.equal(new Set(many.map((o) => `${o.key}|${o.due}`)).size, many.length, 'مفيش استحقاق مكرر');
assert.ok(many.every((o) => /^\d{4}-\d{2}-\d{2}$/.test(o.due) && o.due.slice(5, 7) <= '12' && o.due.slice(8, 10) <= '31'), 'كل التواريخ YYYY-MM-DD سليمة');
assert.ok(many.every((o) => o.title && o.short && o.period), 'كل استحقاق ليه عنوان وفترة');
console.log('ok سنة كاملة: مرتبة، من غير تكرار، وكل التواريخ سليمة');

// الشباك شامل الطرفين، واللي بره الشباك مابيجيش
assert.ok(dues('2026-12-31', '2026-12-31').includes('vat 2026-12-31'));
assert.ok(!dues('2026-12-01', '2026-12-30').includes('vat 2026-12-31'));
console.log('ok الشباك شامل اليومين، ومابيطلّعش حاجة بره');

// العدّاد والكلام اللي بيتكتب جنب الميعاد
assert.equal(daysBetween('2026-12-16', '2026-12-31'), 15);
assert.equal(daysBetween('2026-12-31', '2026-12-16'), -15);
assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
assert.equal(dueLine(0), 'النهارده');
assert.equal(dueLine(1), 'بكرة');
assert.equal(dueLine(5), 'باقي 5 يوم');
assert.equal(dueLine(-1), 'فات يوم');
assert.equal(dueLine(-3), 'فات 3 يوم');
assert.equal(ruleByKey('vat').key, 'vat');
assert.equal(ruleByKey('nope'), null);
console.log('ok العدّاد بالأيام والكلام اللي جنبه');
