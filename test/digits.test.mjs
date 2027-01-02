// الأرقام في الواجهة كلها لاتينية (1 2 3)، زي معظم الشاشة. الأرقام العربية-الهندية (٠١٢٣)
// كانت بتخلط على نفس الشاشة («٥٠٠٠ كم» جنب «100,000 كم»)، فممنوعة في أي نص بيظهر للمستخدم.
// الاستثناء الوحيد: نصوص الأذكار ومواقيت الصلاة اللي جاية من المصدر زي ما هي.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const AR = /[\u0660-\u0669]/;
const ALLOW = new Set(['public/js/screens/adhkar.js', 'public/js/screens/prayer.js']);
// ثوابت التحويل نفسها في core.js (AR = '٠١٢٣٤٥٦٧٨٩' و norm اللي بيحوّل منها) — دي مش نص للمستخدم
const ALLOW_LINES = new Set(['public/js/core.js:55', 'public/js/core.js:57']);

const files = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f.endsWith('.js')) files.push(p);
  }
};
walk('public/js');

const bad = [];
for (const f of files) {
  if (ALLOW.has(f)) continue;
  readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    if (ALLOW_LINES.has(`${f}:${i + 1}`)) return;
    if (line.trim().startsWith('//')) return;         // التعليقات مش نص للمستخدم
    if (AR.test(line)) bad.push(`${f}:${i + 1}  ${line.trim().slice(0, 90)}`);
  });
}
assert.deepEqual(bad, [], `أرقام عربية-هندية في نص بيظهر للمستخدم:\n${bad.join('\n')}`);
console.log('ok كل الأرقام في الواجهة لاتينية (مفيش ٠-٩ في أي نص بيظهر)، ما عدا نصوص الأذكار والصلاة');
