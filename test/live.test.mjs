// شريط «دلوقتي»: التحويل من ردّ المصدر للي الشريط بيرسمه. الردود دي اتسحبت فعلًا من المصادر
// الأربعة ليلة ١٦ ديسمبر ٢٠٢٦، فالتست بيمشي على نفس الشكل اللي رجع، من غير أي طلب لبره.
import assert from 'node:assert/strict';
import { parseWeather, parseFx, parseGold, parseRss, SOURCES, LIVE_KEYS, NEWS_TOPICS, newsUrl } from '../lib/live.js';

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
const g = parseGold({ items: [{ curr: 'EGP', xauPrice: 199391.6172 }], date: 'Dec 17th 2026, 02:05:35 am NY' },
  { items: [{ curr: 'USD', xauPrice: 3683.025 }] });
const gram24 = 199391.6172 / 31.1034768;
assert.equal(g.unit, 'ج'); assert.equal(g.text, 'جرام 21');
assert.equal(g.ounce_usd, 3683, 'سعر الأونصة بالدولار زي ما رجع من نفس المصدر');
assert.equal(g.ounce_egp, 199392, 'وسعرها بالجنيه');
assert.equal(g.gram24, Math.round(gram24), 'الأونصة ÷ 31.1035 = جرام 24');
assert.equal(g.gram21, Math.round(gram24 * 21 / 24), 'جرام 21 = جرام 24 × 21/24');
assert.equal(g.gram18, Math.round(gram24 * 18 / 24), 'وجرام 18 كمان');
assert.equal(g.value, g.gram21, 'القيمة المعروضة هي جرام 21');
assert.equal(g.pound, Math.round(gram24 * 21 / 24 * 8), 'الجنيه الذهب = ٨ جرام عيار ٢١');
assert.ok(g.gram24 > g.gram21 && g.gram21 > g.gram18, 'الترتيب منطقي: ٢٤ أغلى من ٢١ أغلى من ١٨');
assert.ok(g.value > 3000 && g.value < 9000, 'في حدود المعقول لسعر ديسمبر ٢٠٢٦: ' + g.value);
assert.ok(g.pound > g.gram21 * 7.9, 'الجنيه أغلى من جرام واحد بحوالي ٨ مرات');
assert.throws(() => parseGold({ items: [] }, {}), /gold/, 'رد مفيهوش سعر بيفشل');
// من غير سعر الدولار الكارت بيفضل شغال، والأونصة بالدولار بس هي اللي بتغيب
const noUsd = parseGold({ items: [{ xauPrice: 199391.6172 }], date: 'x' }, { items: [] });
assert.equal(noUsd.ounce_usd, null, 'من غير الأونصة بالدولار مفيش رقم مخترع');
assert.ok(noUsd.gram21 > 0, 'وباقي الجرامات شغالة');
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
assert.equal(n.items[1].title, 'تشديد مصري على حظر النقاب', 'CDATA بتتفك واسم الجريدة بيتفصل عن العنوان');
assert.equal(n.items[1].publisher, 'الشرق الأوسط', 'واسم الجريدة لوحده، عشان يبان تحت الخبر');
assert.equal(n.items[1].published, '2026-12-16T22:10:08.000Z', 'ووقت النشر بيتحول لتاريخ');
assert.equal(n.items[0].publisher, '', 'الخبر اللي مالهوش اسم جريدة بيفضل من غير مصدر، مش باسم مخترع');
assert.equal(n.items[1].link, 'https://news.google.com/rss/articles/BBB');
assert.equal(n.feed, 'https://news.google.com/search?q=x&hl=ar&gl=EG&ceid=EG:ar', 'ولينك القايمة كلها');
assert.throws(() => parseRss('<rss><channel><title>x</title></channel></rss>'), /no items/, 'قايمة فاضية بتفشل، مش بتطلع فاضي');
console.log('ok أخبار الوزارة: العنوان واللينك والتاريخ، والقايمة الفاضية بتفشل');

// --- الكروت والأخبار: تلات أرقام + ستة مواضيع، كل واحد ليه مصدره ---
assert.deepEqual(LIVE_KEYS.slice(0, 3), ['weather', 'fx', 'gold'], 'التلات أرقام الأول');
for (const key of LIVE_KEYS) {
  assert.ok(SOURCES[key].title && SOURCES[key].source, `${key}: لازم يكون ليه اسم ومصدر`);
  assert.equal(typeof SOURCES[key].fetch, 'function');
}
// المواضيع اللي طلبها بالترتيب، وكل واحد ليه بحثه على جوجل نيوز
assert.deepEqual(NEWS_TOPICS.map((t) => t.title), ['رئاسة الوزراء', 'البنك المركزي', 'الإجازات الرسمية', 'أسعار البنزين والسولار', 'وزارة التربية والتعليم', 'محافظة الإسكندرية']);
for (const t of NEWS_TOPICS) {
  assert.ok(SOURCES['news:' + t.key], `موضوع ${t.title} لازم يكون مصدر`);
  assert.match(newsUrl(t.q), /^https:\/\/news\.google\.com\/rss\/search\?q=.+&hl=ar&gl=EG&ceid=EG:ar$/, `${t.title}: بحث عربي لمصر`);
}
assert.ok(!NEWS_TOPICS.some((t) => /ماجد|شاكر/.test(t.q)), 'أخبار المدرسة مش موجودة: مفيش مصدر موثوق ليها');
console.log('ok تلات أرقام وستة مواضيع أخبار، كل واحد باسمه ومصدره');
