// شريط «دلوقتي»: التحويل من ردّ المصدر للي الشريط بيرسمه. الردود دي اتسحبت فعلًا من المصادر
// الأربعة ليلة ١٦ ديسمبر ٢٠٢٦، فالتست بيمشي على نفس الشكل اللي رجع، من غير أي طلب لبره.
import assert from 'node:assert/strict';
import { parseGoldenCircle, parseBtcCoingecko, parseBtcCoinbase, parseBtcKraken, parseWeather, laundry, parseFx, parseGold, parseGoldSpot, parseGoldLocal, parseGoldComputed, parseRss, SOURCES, LIVE_KEYS, NEWS_TOPICS, newsUrl } from '../lib/live.js';

// --- الحرارة: open-meteo، إسكندرية، ١٧.٤ في يوم ١٧ ديسمبر ---
// رد open-meteo بشكل حقيقي (نفس الحقول اللي بيرجعها)، عشان التست يمشي على الشكل اللي جاي مش على اختراع
const wx = ({ now = '2026-12-17T09:00', code = 2, temp = 17.4, hum = 58, wind = 16, tmin = 15, tmax = 18, rain = {} } = {}) => {
  const time = []; for (const d of ['2026-12-17', '2026-12-18']) for (let h = 0; h < 24; h += 1) time.push(`${d}T${String(h).padStart(2, '0')}:00`);
  return {
    current: { time: now, temperature_2m: temp, weather_code: code, relative_humidity_2m: hum, wind_speed_10m: wind, precipitation: 0 },
    hourly: {
      time,
      precipitation_probability: time.map((t) => (rain[t] && rain[t].p) || 0),
      precipitation: time.map((t) => (rain[t] && rain[t].mm) || 0),
      relative_humidity_2m: time.map(() => hum),
    },
    daily: { temperature_2m_max: [tmax], temperature_2m_min: [tmin], precipitation_probability_max: [53], precipitation_sum: [1.2] },
  };
};
const w = parseWeather(wx());
assert.equal(w.value, 17); assert.equal(w.unit, '°'); assert.equal(w.text, 'غائم جزئيًا'); assert.equal(w.at, '2026-12-17T09:00');
assert.equal(parseWeather(wx({ temp: -3.6, code: 0 })).value, -4, 'الدرجات السالبة بتتقرب صح');
assert.throws(() => parseWeather({}), /temperature/, 'رد مفيهوش حرارة بيفشل، مش بيرجع صفر');
console.log('ok الحرارة: من رد open-meteo نفسه، والرد الفاضي بيفشل مش بيخترع رقم');

// --- الغسيل: القرار من طقس النهارده، والساعات اللي جاية هي اللي بتحكم ---
const day = (o) => parseWeather(wx(o)).wash;
const clear = day({});
assert.equal(clear.verdict, 'انشري براحتك', 'يوم صافي: تنشر براحتها');
assert.equal(clear.rain_at, null);
assert.equal(clear.temp_min, 15); assert.equal(clear.temp_max, 18); assert.equal(clear.humidity, 58); assert.equal(clear.wind, 16);
assert.ok(clear.lines.length === 2 && clear.lines.every((l) => l.length > 10), 'سطرين بيت قصيرين ومعاهم معنى');
// المطر اللي كان الفجر خلاص فات، فمش بيمنع النشر بعد الضهر
const passed = day({ rain: { '2026-12-17T06:00': { p: 53, mm: 0.4 }, '2026-12-17T07:00': { p: 48, mm: 0.3 } } });
assert.equal(passed.verdict, 'انشري براحتك', 'مطر الصبح اللي فات مش سبب تمنع النشر');
// مطر جاي بعد الضهر
const later = day({ rain: { '2026-12-17T16:00': { p: 60, mm: 0.4 } } });
assert.equal(later.verdict, 'اوعي تنشري', 'مطر متوقع: متعرضهاش');
assert.match(later.reason, /الساعة 4 بعد الضهر/, 'والسبب بيقول إمتى بالظبط: ' + later.reason);
assert.equal(later.rain_at, 16);
assert.match(later.lines.join(' '), /الزرع/, 'وفي سطر عن الزرع');
// احتمال مطر بس، مش مضمون
const maybe = day({ rain: { '2026-12-17T14:00': { p: 30 } } });
assert.equal(maybe.verdict, 'الأحسن تستني', 'الاحتمال بيقول إنه مش مضمون، مش بيطمن ولا بيرعب');
assert.match(maybe.reason, /30%/, 'والنسبة مكتوبة');
// رطوبة عالية: تنشف بطيء
const wet = day({ hum: 85 });
assert.equal(wet.verdict, 'انشري براحتك');
assert.match(wet.lines.join(' '), /الرطوبة|رطبة/, 'الرطوبة العالية بتتقال في سطر البيت');
// هوا شديد
assert.match(day({ wind: 26, hum: 55 }).lines.join(' '), /هوا/, 'الهوا الشديد بيتقال');
// برد
assert.match(day({ tmin: 8, hum: 55, wind: 10 }).lines.join(' '), /البرد|برّد|البرّد/, 'البرد بيطوّل النشفان');
// رد ناقص: بنفشل، مش بنخترع قرار
assert.throws(() => parseWeather({ current: { temperature_2m: 17, weather_code: 0 } }), /hourly/, 'من غير ساعات مفيش قرار');
assert.throws(() => laundry(wx({ now: '2026-12-19T09:00' }), '2026-12-19T09:00'), /hours/, 'من غير ساعات النهارده مفيش قرار');
console.log('ok الغسيل: قرار واحد من طقس النهارده، والسبب مكتوب، ومفيش قرار من غير بيانات');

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

// --- الدهب من gold-api: أونصة بالدولار × سعر الدولار، ومفيش أرقام مخترعة لو الرد ناقص ---
// الصاغة: سعر مصري حقيقي + دولار صاغة محسوب من الجرام ٢٤ ÷ الجرام العالمي
const local = parseGoldLocal({
  prices: { '24': { buy: 6531, sell: 6508 }, '21': { buy: 5715, sell: 5695 }, '18': { buy: 4899, sell: 4882 }, gold_pound: { buy: 45720, sell: 45560 } },
  price_changed_at: '2026-12-21T20:47:03Z', checked_at: '2026-12-21T21:59:03Z', date_cairo: '2026-12-21',
  market_hours: { open: '11:00', close: '23:59' },
}, { price: 3664.37 });
assert.equal(local.gram21_sell, 5695, 'جرام ٢١ بيع الصاغة زي ما الفيد رجّعه');
assert.equal(local.pound_sell, 45560, 'والجنيه الذهب من الفيد مباشرة، مش محسوب');
assert.equal(local.gram18_sell, 4882, 'وجرام ١٨ كمان من الفيد');
assert.equal(local.sagha_usd, 55.44, 'دولار الصاغة = ٦٥٣١ (سعر بيع المحل، الأعلى) ÷ ١١٧.٨١');
assert.equal(local.gram24_ask, 6531, 'والأعلى هو اللي المحل بيبيع بيه');
assert.equal(local.gram24_bid, 6508, 'والأقل هو اللي بيشتري بيه');
assert.equal(local.checked_at, '2026-12-21T21:59:03Z', 'ومعاه وقت آخر تحديث');
assert.throws(() => parseGoldLocal({ prices: {} }, { price: 3600 }), /gold/i, 'فيد من غير عيارات بيفشل');
const noSpot = parseGoldLocal({ prices: { '24': { sell: 6508 }, '21': { sell: 5695 } } }, {});
assert.equal(noSpot.sagha_usd, null, 'لو الأونصة وقعت، الصاغة بتفضل ودولار الصاغة بيبقى null مش صفر');
console.log('ok الصاغة: أسعار مصرية حقيقية، الجنيه من الفيد، ودولار الصاغة محسوب ومعلّم');

const spot = parseGoldSpot({ price: 3657.75, updatedAt: '2026-12-20T09:16:01Z' }, { result: 'success', rates: { EGP: 54.146039 } });
assert.equal(spot.ounce_usd, 3658);
assert.equal(spot.ounce_egp, Math.round(3657.75 * 54.146039), 'الأونصة بالجنيه = الدولار × سعر الدولار');
assert.equal(spot.gram21, Math.round(3657.75 * 54.146039 / 31.1034768 * 21 / 24));
assert.equal(spot.value, spot.gram21);
assert.equal(spot.at, '2026-12-20T09:16:01Z', 'وقت آخر تحديث من المصدر نفسه');
assert.ok(spot.value > 3000 && spot.value < 9000, 'في حدود المعقول: ' + spot.value);
assert.throws(() => parseGoldSpot({}, { rates: { EGP: 54 } }), /gold/, 'من غير سعر أونصة بيفشل');
assert.throws(() => parseGoldSpot({ price: 3600 }, { rates: {} }), /EGP/, 'من غير سعر دولار بيفشل — مفيش رقم مخترع');
console.log('ok الدهب (gold-api): أونصة × دولار = جرام ٢١، ووقت آخر تحديث، وفشل واضح لو الرد ناقص');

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

// --- جولدن سيركل: المصدر اللي محمد بيقارن بيه (sell_/buy_ لكل عيار) ---
const gc = parseGoldenCircle({ code: 200, success: true, timestamp: '2026-12-28T17:17:00+02:00',
  prices: { sell_24: 6366.39, buy_24: 6386.39, sell_21: 5568.09, buy_21: 5588.09, sell_18: 4769.79, buy_18: 4789.79,
            sell_14: 3705.39, buy_14: 3725.39, ounce: 198894.45, dollar: 53.79, pound: 44544.72, screen: 3591.55 } });
assert.equal(gc.gram21_ask, 5588.09, 'الأعلى = اللي المحل بيبيع بيه (زي ما الصفحة بتعرضه)');
assert.equal(gc.gram21_bid, 5568.09, 'والأقل = اللي بيشتري بيه');
assert.equal(gc.gram24_ask, 6386.39); assert.equal(gc.gram18_bid, 4769.79);
assert.equal(gc.source, 'shop'); assert.equal(gc.shop, 'golden-circle');
assert.equal(gc.checked_at, '2026-12-28T17:17:00+02:00', 'ومعاه وقت تحديث المصدر');
assert.equal(gc.ounce_usd, 3592, 'والأونصة بالدولار');
assert.ok(Math.abs(gc.sagha_usd - 55.3) < 0.2, 'دولار الصاغة من سعر المحل: ' + gc.sagha_usd);
assert.ok(gc.shop_factor > 1.02 && gc.shop_factor < 1.05, 'وفرق المحل عن قيمة المعدن محسوب: ' + gc.shop_factor);
assert.throws(() => parseGoldenCircle({}), /prices/, 'رد من غير أسعار بيفشل');
console.log('ok جولدن سيركل: بيع/شراء كل عيار + وقت التحديث + فرق المحل، والرد الناقص بيفشل');

// --- البيتكوين: مصدر أساسي وبديلين، وكلهم بالدولار ---
const bt1 = parseBtcCoingecko({ bitcoin: { usd: 48725, last_updated_at: 1798472244 } });
assert.equal(bt1.usd, 48725, 'coingecko: السعر بالدولار');
assert.equal(bt1.source, 'coingecko');
assert.equal(bt1.at, new Date(1798472244 * 1000).toISOString(), 'ووقت تحديث المصدر نفسه');
const bt2 = parseBtcCoinbase({ data: { amount: '48685.72', base: 'BTC', currency: 'USD' } });
assert.equal(bt2.usd, 48685.72); assert.equal(bt2.source, 'coinbase');
const bt3 = parseBtcKraken({ result: { XXBTZUSD: { c: ['48690.10000', '0.00031684'] } } });
assert.equal(bt3.usd, 48690.1); assert.equal(bt3.source, 'kraken');
assert.throws(() => parseBtcCoingecko({}), /بيتكوين/, 'رد ناقص بيفشل مش بيخترع سعر');
console.log('ok البيتكوين: تلات مصادر بالدولار، وقت تحديث المصدر، والرد الناقص بيفشل');

// --- الكروت والأخبار: تلات أرقام + ستة مواضيع، كل واحد ليه مصدره ---
assert.deepEqual(LIVE_KEYS.slice(0, 5), ['weather', 'fx', 'bank', 'btc', 'gold'], 'الأرقام الخمسة الأول: حرارة، سوق، بنك، بيتكوين، دهب');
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

// البديل لما سعر الصاغة نفسه مايوصلش: الأونصة × الدولار ÷ ٣١.١٠٣٥، ومعلّم إنه محسوب
{
  const spot = { price: 3605.659912 };
  const fx = { rates: { EGP: 53.82674 } };
  const g = parseGoldComputed(spot, fx);
  const egp24 = (3605.659912 / 31.1034768) * 53.82674;
  assert.equal(g.gram24_sell, Math.round(egp24), 'جرام ٢٤ = الأونصة ÷ ٣١.١٠٣٥ × الدولار');
  assert.equal(g.gram21_sell, Math.round(egp24 * 21 / 24), 'وعيار ٢١ = × 21/24');
  assert.equal(g.gram18_sell, Math.round(egp24 * 18 / 24), 'وعيار ١٨ = × 18/24');
  assert.equal(g.computed, true, 'معلّم إنه محسوب، عشان الكارت مايقولش عليه «صاغة»');
  assert.ok(g.text.includes('محسوب'), 'ونصه بيقول محسوب: ' + g.text);
  assert.throws(() => parseGoldComputed({ price: 0 }, fx), /مفيش أونصة أو دولار/, 'من غير أونصة أو دولار مفيش رقم مخترع');
  console.log('ok الدهب البديل: محسوب من الأونصة × الدولار، ومعلّم إنه مش سعر صاغة');
}

