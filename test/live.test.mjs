// شريط «دلوقتي»: التحويل من ردّ المصدر للي الشريط بيرسمه. الردود دي اتسحبت فعلًا من المصادر
// الأربعة ليلة ١٦ ديسمبر ٢٠٢٦، فالتست بيمشي على نفس الشكل اللي رجع، من غير أي طلب لبره.
import assert from 'node:assert/strict';
import { parseWeather, parseFx, parseGold, parseRss, SOURCES, LIVE_KEYS } from '../lib/live.js';

// --- الحرارة: open-meteo، إسكندرية، ١٧.٤ في يوم ١٧ ديسمبر ---
const w = parseWeather({ current: { time: '2026-12-17T09:00', temperature_2m: 17.4, weather_code: 2 } });
assert.deepEqual(w, { value: 17, unit: '°', text: 'غائم جزئيًا', at: '2026-12-17T09:00' });
assert.equal(parseWeather({ current: { temperature_2m: -3.6, weather_code: 0 } }).value, -4, 'الدرجات السالبة بتتقرب صح');
assert.throws(() => parseWeather({}), /temperature/, 'رد مفيهوش حرارة بيفشل، مش بيرجع صفر');
console.log('ok الحرارة: من رد open-meteo نفسه، والرد الفاضي بيفشل مش بيخترع رقم');

// --- الدولار: open.er-api، سعر السوق، مش سعر البنك المركزي ---
const f = parseFx({ result: 'success', rates: { EGP: 54.201924 }, time_last_update_utc: 'Thu, 17 Dec 2026 00:02:32 +0000' });
assert.equal(f.value, 54.2); assert.equal(f.unit, 'ج'); assert.equal(f.text, 'سعر السوق', 'الشريط بيقول أنهي سعر ده');
assert.throws(() => parseFx({ result: 'error', rates: {} }), /EGP/, 'رد غلط بيفشل');
assert.throws(() => parseFx({ result: 'success', rates: { USD: 1 } }), /EGP/, 'من غير جنيه مصري بيفشل');
console.log('ok الدولار: سعر السوق بالجنيه، ومكتوب جنبه إنه سعر سوق');

// --- الدهب: سعر الأونصة بالجنيه، والجرام بيتحسب منه ---
const g = parseGold({ items: [{ curr: 'EGP', xauPrice: 199391.6172 }], date: 'Dec 17th 2026, 02:05:35 am NY' });
assert.equal(g.unit, 'ج'); assert.equal(g.text, 'جرام 21');
assert.equal(g.gram24, Math.round(199391.6172 / 31.1034768), 'الأونصة ÷ 31.1035 = جرام 24');
assert.equal(g.value, Math.round((199391.6172 / 31.1034768) * 21 / 24), 'وجرام 21 = جرام 24 × 21/24');
assert.ok(g.value > 5000 && g.value < 7000, 'في حدود المعقول لسعر ديسمبر ٢٠٢٦: ' + g.value);
assert.throws(() => parseGold({ items: [] }), /gold/, 'رد مفيهوش سعر بيفشل');
console.log('ok الدهب: من الأونصة العالمية للجرام 21، ومفيش صفر لو الرد فاضي');

// --- أخبار الوزارة: آر إس إس جوجل نيوز، بنفس الشكل اللي رجع ---
const rss = `<?xml version="1.0"?><rss><channel><title>"وزارة التربية والتعليم مصر"</title>
<link>https://news.google.com/search?q=x&amp;hl=ar&amp;gl=EG&amp;ceid=EG:ar</link>
<item><title>وزارة التربية والتعليم المصرية. . تقرير مصور لزيارة الوزير</title><link>https://news.google.com/rss/articles/AAA</link><pubDate>Wed, 16 Dec 2026 19:51:28 GMT</pubDate></item>
<item><title><![CDATA[تشديد مصري على حظر النقاب - الشرق الأوسط]]></title><link>https://news.google.com/rss/articles/BBB</link><pubDate>Wed, 16 Dec 2026 22:10:08 GMT</pubDate></item>
<item><title>خبر تالت</title><link>https://news.google.com/rss/articles/CCC</link><pubDate>Thu, 17 Dec 2026 04:39:11 GMT</pubDate></item>
<item><title>خبر رابع</title><link>https://news.google.com/rss/articles/DDD</link><pubDate>Thu, 17 Dec 2026 05:00:00 GMT</pubDate></item>
</channel></rss>`;
const n = parseRss(rss, 3);
assert.equal(n.items.length, 3, 'تلاتة أخبار بالكتير');
assert.equal(n.items[0].title, 'وزارة التربية والتعليم المصرية. تقرير مصور لزيارة الوزير', 'النقط المكررة والمسافات بتتنضف');
assert.equal(n.items[1].title, 'تشديد مصري على حظر النقاب - الشرق الأوسط', 'CDATA بتتفك');
assert.equal(n.items[1].link, 'https://news.google.com/rss/articles/BBB');
assert.equal(n.feed, 'https://news.google.com/search?q=x&hl=ar&gl=EG&ceid=EG:ar', 'ولينك القايمة كلها');
assert.throws(() => parseRss('<rss><channel><title>x</title></channel></rss>'), /no items/, 'قايمة فاضية بتفشل، مش بتطلع فاضي');
console.log('ok أخبار الوزارة: العنوان واللينك والتاريخ، والقايمة الفاضية بتفشل');

// --- الشريط نفسه: أربع تلاتات، كل واحدة ليها مصدرها، ومفيش قيمة افتراضية في الكود ---
assert.deepEqual(LIVE_KEYS, ['weather', 'fx', 'gold', 'moe'], 'ترتيب الشريط زي ما طلبه');
for (const key of LIVE_KEYS) {
  assert.ok(SOURCES[key].title && SOURCES[key].source, `${key}: لازم يكون ليه اسم ومصدر`);
  assert.equal(typeof SOURCES[key].fetch, 'function');
}
console.log('ok الشريط: أربع مصادر، كل واحدة باسمها ومصدرها');
