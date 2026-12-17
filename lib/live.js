// شريط «دلوقتي»: حرارة إسكندرية، أخبار وزارة التربية والتعليم، سعر الدولار، وسعر الدهب.
// كل حاجة بتتسحب على السيرفر كل ساعة وبتتخزن في live_cache، فالموبايل ما بيكلمش أي موقع بره،
// والشريط بيفضل شغال والنت مقطوع (بس بيقول القيمة دي من امتى). لو مصدر وقع، القيمة القديمة
// بتفضل معاها وقتها، ومصدر ما اتسحبش ولا مرة بيقول «مش متاح» بدل ما يخترع رقم.
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=31.2001&longitude=29.9187&current=temperature_2m,weather_code&timezone=Africa/Cairo';
// سعر السوق (مش سعر البنك المركزي). بيتحدث مرة في اليوم، والشريط بيقول كده.
const FX_URL = 'https://open.er-api.com/v6/latest/USD';
// سعر الأونصة العالمي بالجنيه، والجرام بيتحسب منه. ده مش سعر الصاغة المصري، والشريط بيقول كده.
// نفس المصدر بالجنيه وبالدولار، عشان سعر الأونصة بالدولار والجرامات بالجنيه يجيبوا من مكان واحد
const GOLD_URL = 'https://data-asg.goldprice.org/dbXRates/EGP';
const GOLD_URL_USD = 'https://data-asg.goldprice.org/dbXRates/USD';
// الأخبار: جوجل نيوز RSS لكل موضوع، من غير مفتاح ولا حساب. كل موضوع ليه طلب بحث عربي
// مظبوط على مصر (hl=ar&gl=EG)، واللي بيرجع منه أخبار عامة أو مالوش علاقة بيتشال.
const NEWS_TOPICS = [
  { key: 'cabinet', title: 'رئاسة الوزراء', q: 'رئاسة الوزراء مصر' },
  { key: 'cbe', title: 'البنك المركزي', q: 'البنك المركزي المصري' },
  { key: 'holidays', title: 'الإجازات الرسمية', q: 'الإجازات الرسمية مصر' },
  { key: 'fuel', title: 'أسعار البنزين والسولار', q: 'أسعار البنزين مصر' },
  { key: 'moe', title: 'وزارة التربية والتعليم', q: 'وزارة التربية والتعليم مصر' },
  { key: 'alex', title: 'محافظة الإسكندرية', q: 'محافظة الإسكندرية' },
];
export const newsUrl = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=ar&gl=EG&ceid=EG:ar`;

const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36';
const OUNCE_GRAMS = 31.1034768;

const WEATHER_AR = {
  0: 'صافي', 1: 'صافي أغلب الوقت', 2: 'غائم جزئيًا', 3: 'غائم', 45: 'شبورة', 48: 'شبورة متجمدة',
  51: 'رذاذ خفيف', 53: 'رذاذ', 55: 'رذاذ تقيل', 56: 'رذاذ متجمد', 57: 'رذاذ متجمد تقيل',
  61: 'مطر خفيف', 63: 'مطر', 65: 'مطر تقيل', 66: 'مطر متجمد', 67: 'مطر متجمد تقيل',
  71: 'تلج خفيف', 73: 'تلج', 75: 'تلج تقيل', 77: 'حبيبات تلج',
  80: 'مطر متقطع خفيف', 81: 'مطر متقطع', 82: 'مطر متقطع جامد',
  85: 'تلج متقطع', 86: 'تلج متقطع تقيل', 95: 'عاصفة رعدية', 96: 'عاصفة رعدية مع تلج', 99: 'عاصفة رعدية جامدة',
};

async function get(url, { headers = {}, timeout = 15000 } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
  return res;
}

const tidy = (t) => String(t || '').replace(/\s*\.\s*\./g, '.').replace(/\s{2,}/g, ' ').trim();

export function parseWeather(j) {
  const t = j && j.current && j.current.temperature_2m;
  if (typeof t !== 'number') throw new Error('no temperature in the answer');
  return { value: Math.round(t), unit: '°', text: WEATHER_AR[j.current.weather_code] || '', at: j.current.time || '' };
}
export function parseFx(j) {
  const r = j && j.rates && j.rates.EGP;
  if (j.result !== 'success' || typeof r !== 'number') throw new Error('no EGP rate in the answer');
  return { value: Math.round(r * 100) / 100, unit: 'ج', text: 'سعر السوق', at: j.time_last_update_utc || '' };
}
// الأونصة بالجنيه وبالدولار من نفس الرد، وكل الجرامات والجنيه الذهب محسوبين من الأونصة بالجنيه،
// فالأرقام كلها بتتفق مع بعضها. الجنيه الذهب = ٨ جرام عيار ٢١.
export function parseGold(jEgp, jUsd) {
  const oz = jEgp && jEgp.items && jEgp.items[0] && jEgp.items[0].xauPrice;
  if (typeof oz !== 'number' || !(oz > 0)) throw new Error('no gold price in the answer');
  const ozUsd = jUsd && jUsd.items && jUsd.items[0] && jUsd.items[0].xauPrice;
  const gram24 = oz / OUNCE_GRAMS;
  const gram21 = gram24 * 21 / 24;
  const gram18 = gram24 * 18 / 24;
  const round = (n) => Math.round(n);
  return {
    value: round(gram21), unit: 'ج', text: 'جرام 21', at: jEgp.date || '',
    ounce_usd: typeof ozUsd === 'number' && ozUsd > 0 ? round(ozUsd) : null,
    ounce_egp: round(oz),
    gram24: round(gram24), gram21: round(gram21), gram18: round(gram18),
    pound: round(gram21 * 8),
  };
}
// آر إس إس جوجل نيوز: العنوان واللينك والتاريخ، وأول تلاتة بس، ولينك القايمة كلها
// عنوان جوجل نيوز بييجي "الخبر - اسم الجريدة"، فبنفصل اسم المصدر عن العنوان
function splitPublisher(title) {
  const m = String(title).match(/^(.*?)\s+-\s+([^-]{2,40})$/);
  if (!m) return { title: String(title), publisher: '' };
  return { title: m[1].trim(), publisher: m[2].trim() };
}

export function parseRss(xml, limit = 3) {
  const un = (s) => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, '');
  const items = [...String(xml || '').matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  const out = [];
  for (const it of items) {
    const title = tidy(un((it.match(/<title>([\s\S]*?)<\/title>/) || [])[1]));
    const link = un((it.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '').trim();
    const date = ((it.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '').trim();
    if (title && link) {
      const { title: head, publisher } = splitPublisher(title);
      const when = date ? new Date(date) : null;
      out.push({ title: head.slice(0, 160), publisher, link, date, published: when && !Number.isNaN(when.getTime()) ? when.toISOString() : '' });
    }
    if (out.length >= limit) break;
  }
  if (!out.length) throw new Error('the feed answered with no items');
  const feed = un((String(xml).match(/<channel>[\s\S]*?<link>([\s\S]*?)<\/link>/) || [])[1] || '').trim();
  return { value: out.length, unit: '', text: out[0].title, items: out, at: out[0].date, feed };
}

// كل مصدر: بيرجع الشكل اللي الشريط بيرسمه، أو بيرمي غلط. مفيش قيمة افتراضية ولا صفر.
export const SOURCES = {
  weather: {
    title: 'الحرارة', source: 'open-meteo.com',
    async fetch() { return parseWeather(await (await get(WEATHER_URL)).json()); },
  },
  fx: {
    title: 'الدولار', source: 'open.er-api.com', note: 'سعر السوق، بيتحدث مرة في اليوم',
    async fetch() { return parseFx(await (await get(FX_URL)).json()); },
  },
  gold: {
    title: 'الدهب', source: 'goldprice.org', note: 'محسوب من الأونصة العالمية، مش سعر الصاغة',
    async fetch() {
      // الموقع بيرفض أي طلب من غير Referer بيقول إنه جاي من نفسه
      const h = { headers: { Referer: 'https://goldprice.org/', Origin: 'https://goldprice.org', Accept: 'application/json' } };
      // ورا بعض مش في نفس اللحظة: طلبين متزامنين على نفس الموقع بيرجعوا Forbidden
      const egp = await (await get(GOLD_URL, h)).json();
      const usd = await (await get(GOLD_URL_USD, h)).json();
      return parseGold(egp, usd);
    },
  },
};
// كل موضوع خبر بيفضل مصدر مستقل، فلو موضوع وقع الباقي بيفضل شغال
for (const t of NEWS_TOPICS) {
  SOURCES['news:' + t.key] = {
    title: t.title, source: 'جوجل نيوز', topic: t.key, feed: newsUrl(t.q),
    async fetch() { return parseRss(await (await get(newsUrl(t.q))).text(), 3); },
  };
}
export { NEWS_TOPICS };

export const LIVE_KEYS = Object.keys(SOURCES);

// سحب كل المصادر مرة واحدة. أي واحد يفشل بيتسجل فشله، والباقي بيكمل.
export async function fetchAll() {
  const out = {};
  await Promise.all(LIVE_KEYS.map(async (key) => {
    try { out[key] = { ok: true, body: await SOURCES[key].fetch() }; }
    catch (e) { out[key] = { ok: false, error: String(e.message || e).slice(0, 200) }; }
  }));
  return out;
}
