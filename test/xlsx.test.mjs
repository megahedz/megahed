// كاتب xlsx: الملف لازم يتقرا كـZIP فيه XML سليم، والأرقام ترجع أرقام، والعربي يرجع عربي،
// والشيت من اليمين لليسار. والـCSV بيبدأ بـBOM عشان Excel يقرا العربي صح.
import assert from 'node:assert/strict';
import { buildXlsx, buildCsv, readZip, crc32, sheetXml } from '../lib/xlsx.js';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// 1. CRC32 معروف (اختبار المرجع: "123456789" = 0xCBF43926)
assert.equal(crc32(Buffer.from('123456789')), 0xCBF43926, 'CRC32 مطابق للمرجع');
ok('CRC32: مطابق للقيمة المرجعية');

// 2. ملف كامل: شيتين، أرقام ونصوص وعناوين
const buf = buildXlsx([
  { name: 'المصروفات', rows: [
    [{ v: 'البند', t: 'h' }, { v: 'المبلغ', t: 'h' }],
    ['أكل وشرب', 1234.5],
    ['بيت', 3000],
    [{ v: 'الإجمالي', t: 'h' }, { v: 4234.5, t: 'n' }],
  ] },
  { name: 'الفواتير/الشهر', rows: [['كهرباء', 480]] },
]);
const files = readZip(buf);
const parts = Object.keys(files);
for (const p of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) {
  assert.ok(parts.includes(p), `${p} موجود`);
}
ok(`الملف: ZIP فيه ${parts.length} جزء، وكل الأجزاء المطلوبة`);

const sheet1 = files['xl/worksheets/sheet1.xml'].toString('utf8');
assert.match(sheet1, /rightToLeft="1"/, 'الشيت من اليمين لليسار');
assert.match(sheet1, /<v>1234\.5<\/v>/, 'الرقم اتكتب رقم مش نص');
assert.match(sheet1, /<v>4234\.5<\/v>/, 'والإجمالي كمان');
assert.match(sheet1, /أكل وشرب/, 'والعربي رجع زي ما هو');
assert.match(sheet1, /s="1"/, 'والأرقام عليها ستايل التنسيق');
assert.match(sheet1, /s="3"/, 'والعناوين عليها ستايل العنوان');
assert.match(sheet1, /<pane ySplit="1"/, 'والصف الأول متجمّد');
ok('الشيت: أرقام كأرقام، عربي سليم، RTL، وعناوين متنسّقة');

// 3. أسماء الشيتات: بتتقصّر ٣١ حرف وبتتشال منها الرموز الممنوعة
const long = buildXlsx([{ name: 'تقرير/شهر[12]:كامل*جدًا؟'.repeat(3), rows: [['x']] }]);
const wb = readZip(long)['xl/workbook.xml'].toString('utf8');
const name = /<sheet name="([^"]+)"/.exec(wb)[1];
assert.ok(name.length <= 31, `اسم الشيت ${name.length} حرف`);
assert.doesNotMatch(name, /[\\/?*[\]:]/, 'ومفيش رموز ممنوعة');
ok('أسماء الشيتات: ٣١ حرف بالكتير، ومن غير الرموز اللي Excel بيرفضها');

// 4. الهروب من XML: نص فيه < و & مايكسرش الملف
const escaped = sheetXml([[{ v: 'أ & ب < ج > د "هـ"' }]]).toString?.() || sheetXml([[{ v: 'أ & ب < ج > د "هـ"' }]]);
assert.match(escaped, /&amp;/, 'الـ& اتهرب');
assert.match(escaped, /&lt;/, 'والـ< اتهرب');
assert.match(escaped, /&quot;/, 'والعلامات اتهربت');
ok('الهروب: نص فيه رموز XML مايكسرش الملف');

// 5. CSV: BOM، وفواصل صح، والاقتباس للنص اللي فيه فاصلة
const csv = buildCsv([['البند', 'المبلغ'], ['أكل, وشرب', 1234.5], ['سطر\nجديد', 3]]).toString('utf8');
assert.equal(csv.charCodeAt(0), 0xFEFF, 'بيبدأ بـBOM');
assert.match(csv, /"أكل, وشرب"/, 'النص اللي فيه فاصلة بين علامات اقتباس');
assert.match(csv, /"سطر\nجديد"/, 'واللي فيه سطر جديد كمان');
ok('CSV: BOM، واقتباس صحيح، وعربي سليم');

console.log(`\nall ${n} checks passed`);
