// شريط «دلوقتي»: حرارة إسكندرية، أخبار وزارة التربية والتعليم، سعر الدولار، وسعر الدهب.
// كل حاجة بتتسحب على السيرفر كل ساعة وبتتخزن في live_cache، فالموبايل ما بيكلمش أي موقع بره،
// والشريط بيفضل شغال والنت مقطوع (بس بيقول القيمة دي من امتى). لو مصدر وقع، القيمة القديمة
// بتفضل معاها وقتها، ومصدر ما اتسحبش ولا مرة بيقول «مش متاح» بدل ما يخترع رقم.
// نفس المصدر، بس بنسأل كمان عن الرطوبة والهوا والمطر: الساعات الجاية هي اللي بتقرر
// إذا كان ينفع تنشر الغسيل بره ولا لأ.
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast?latitude=31.2001&longitude=29.9187'
  + '&current=temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m,precipitation'
  + '&hourly=precipitation_probability,precipitation,relative_humidity_2m'
  + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum'
  + '&timezone=Africa/Cairo&forecast_days=2';
// سعر السوق (مش سعر البنك المركزي). بيتحدث مرة في اليوم، والشريط بيقول كده.
const FX_URL = 'https://open.er-api.com/v6/latest/USD';
// سعر الأونصة العالمي بالجنيه، والجرام بيتحسب منه. ده مش سعر الصاغة المصري، والشريط بيقول كده.
// نفس المصدر بالجنيه وبالدولار، عشان سعر الأونصة بالدولار والجرامات بالجنيه يجيبوا من مكان واحد
// goldprice.org بقى بيرد 403 على أي طلب مش من متصفح، فبناخد الأونصة من gold-api.com
// وسعر الدولار من نفس مصدر الدولار بتاعنا، ونحسب الجرامات هنا — الأرقام بتتفق مع بعضها.
const GOLD_SPOT_URL = 'https://api.gold-api.com/price/XAU';
// سعر الذهب المصري الحقيقي (صاغة) بالجنيه: عيارات + الجنيه الذهب، شراء/بيع، بيتحدّث كل دقيقة
// خلال ساعات سوق الذهب. ده المصدر اللي بيقيس عليه الصاغة، مش سعر الأونصة العالمي.
const GOLD_LOCAL_URL = 'https://api.gramaty.app/v1/latest.json';
// جولدن سيركل: المصدر اللي محمد بيقارن بيه (golden-circle.net). الصفحة Next.js والأرقام جاية من
// API بتاعهم: /api/current-prices بيرجّع sell_/buy_ لكل عيار + الأونصة + الدولار + وقت التحديث.
const GOLD_SHOP_URL = 'https://golden-circle.net/api/current-prices';
// الدولار الرسمي من البنك المركزي المصري: صفحة أسعار الصرف فيها جدول «متوسط سعر السوق»
// بالشراء والبيع لكل عملة، وتحته تاريخ السعر. مفيش API عام للسعر الرسمي، فبنقرا الجدول نفسه.
const BANK_URL = 'https://www.cbe.org.eg/en/economic-research/statistics/exchange-rates';
const MONTHS_AR = { jan: 'يناير', feb: 'فبراير', mar: 'مارس', apr: 'أبريل', may: 'مايو', jun: 'يونيو',
  jul: 'يوليو', aug: 'أغسطس', sep: 'سبتمبر', oct: 'أكتوبر', nov: 'نوفمبر', dec: 'ديسمبر' };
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

// «الساعة 4 بعد الضهر» بدل 16:00، عشان الكارت يتقري زي الكلام
const hourAr = (h) => {
  const part = h >= 19 || h < 5 ? 'بالليل' : h >= 17 ? 'قبل المغرب' : h >= 13 ? 'بعد الضهر' : 'الصبح';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${part}`;
};

// الغسيل: القرار من الساعات اللي جاية النهارده، مش من رقم اليوم كله.
// مطر متوقع → «اوعي تنشر». احتمال بس → بنقول إنه مش مضمون. صافي → «انشري براحتك».
// ومع القرار سطرين بيت بيت عن الزرع والشبابيك ونشفان الهدوم من نفس أرقام الطقس.
export function laundry(j, nowLocal) {
  const h = j && j.hourly;
  const c = (j && j.current) || {};
  const now = String(nowLocal || c.time || '');
  const day = now.slice(0, 10);
  if (!h || !Array.isArray(h.time) || !h.time.length || !day) throw new Error('no hourly forecast in the answer');
  // من الساعة اللي إحنا فيها لآخر اليوم. اللي فات مش مهم، والمهم اللي جاي.
  const idx = h.time.map((t, i) => (t.slice(0, 10) === day && t.slice(0, 13) >= now.slice(0, 13) ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) throw new Error('no hours left today in the answer');
  const prob = idx.map((i) => Number((h.precipitation_probability || [])[i]) || 0);
  const mm = idx.map((i) => Number((h.precipitation || [])[i]) || 0);
  const hum = idx.map((i) => Number((h.relative_humidity_2m || [])[i]) || 0).filter((x) => x > 0);
  const hours = idx.map((i) => Number(h.time[i].slice(11, 13)));
  const rainAt = prob.findIndex((p, k) => p >= 40 || mm[k] >= 0.3);
  const rainPct = Math.max(...prob);
  const d = (j && j.daily) || {};
  const tempMax = num((d.temperature_2m_max || [])[0]);
  const tempMin = num((d.temperature_2m_min || [])[0]);
  const wind = num(c.wind_speed_10m);
  const humidity = hum.length ? Math.round(hum.reduce((a, b) => a + b, 0) / hum.length) : num(c.relative_humidity_2m);

  let verdict; let reason;
  if (rainAt >= 0) {
    verdict = 'اوعي تنشري';
    reason = `في مطر متوقع الساعة ${hourAr(hours[rainAt])} (${prob[rainAt]}%)`;
  } else if (rainPct >= 25) {
    verdict = 'الأحسن تستني';
    reason = `في احتمال مطر ${rainPct}% النهارده، والاحتمال مش مضمون`;
  } else {
    verdict = 'انشري براحتك';
    reason = hours[hours.length - 1] >= 20 ? 'مفيش مطر لحد بالليل' : 'مفيش مطر لحد آخر النهار';
  }

  const lines = [];
  if (rainAt >= 0 || rainPct >= 40) {
    lines.push('الزرع مش محتاج ميه النهارده، في مطر جاي.');
    lines.push('التراب هيرجع تاني، سيحي المكنسة لبكرة.');
  } else if (humidity != null && humidity >= 80) {
    lines.push('الرطوبة عالية، الهدوم هتطول تنشف — سيبها لآخر النهار.');
    lines.push('اقفلي الشبابيك بدري، الرطوبة بترجع الهدوم رطبة تاني.');
  } else if (wind != null && wind >= 20) {
    lines.push('في هوا، الهدوم هتنشف بسرعة — بس ثبّتي الحاجة اللي بتطير.');
    lines.push('ده وقت كويس تفتح الشبابيك وتغيّر هوا الأوض.');
  } else if (tempMax != null && tempMax >= 30) {
    lines.push('شمس قوية، الغسيل هينشف بسرعة.');
    lines.push('الزرع يشرب بعد المغرب مش في الحر.');
  } else if (tempMin != null && tempMin <= 12) {
    lines.push('البرّد بيطوّل نشاف الهدوم، متستعجليش عليها.');
    lines.push('الهدوم التقيلة أحسن تتعلق بدري النهارده.');
  } else {
    lines.push('الجو معتدل، الغسيل ينشف في 3-4 ساعات.');
    lines.push('الزرع محتاج شرب الصبح، والشمس مش قوية النهارده.');
  }

  return { verdict, reason, lines: lines.slice(0, 2), temp_min: tempMin, temp_max: tempMax, humidity, wind, rain_pct: rainPct, rain_at: rainAt >= 0 ? hours[rainAt] : null };
}
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);

export function parseWeather(j) {
  const t = j && j.current && j.current.temperature_2m;
  if (typeof t !== 'number') throw new Error('no temperature in the answer');
  return { value: Math.round(t), unit: '°', text: WEATHER_AR[j.current.weather_code] || '', at: j.current.time || '', wash: laundry(j, j.current.time) };
}
export function parseFx(j) {
  const r = j && j.rates && j.rates.EGP;
  if (j.result !== 'success' || typeof r !== 'number') throw new Error('no EGP rate in the answer');
  return { value: Math.round(r * 100) / 100, unit: 'ج', text: 'سعر السوق', at: j.time_last_update_utc || '' };
}
// سعر البنك المركزي: صف «US Dollar» في جدول الصفحة = خليتين ورا بعض (شراء/بيع)،
// وتاريخ السعر مكتوب فوق الجدول («Average Market Rate in EGP» وتحته 27 Dec 2026).
export function parseBankRate(html) {
  const h = String(html || '');
  const m = h.match(/US Dollar\s*<\/td>\s*<td[^>]*>\s*([\d.]+)\s*<\/td>\s*<td[^>]*>\s*([\d.]+)\s*<\/td>/i);
  if (!m) throw new Error('no US Dollar row in the CBE page');
  const buy = Number(m[1]);
  const sell = Number(m[2]);
  if (!(buy > 0) || !(sell > 0)) throw new Error('bad US Dollar numbers in the CBE page');
  const head = h.match(/Average Market Rate in EGP([\s\S]{0,160})/i);
  const d = head && head[1].match(/(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})/i);
  const monthIdx = d ? 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(d[2].toLowerCase()) + 1 : 0;
  const rateDate = d ? `${d[3]}-${String(monthIdx).padStart(2, '0')}-${String(Number(d[1])).padStart(2, '0')}` : '';
  const dateText = d ? `${Number(d[1])} ${MONTHS_AR[d[2].toLowerCase()]} ${d[3]}` : '';
  const r2 = (n) => Math.round(n * 100) / 100;
  return {
    // الرقم اللي على الواجهة = بيع البنك (اللي بتدفعه لو اشتريت دولار)، والشراء جنبه
    value: r2(sell), unit: 'ج', text: 'سعر البنك المركزي',
    buy: r2(buy), sell: r2(sell), mid: r2((buy + sell) / 2),
    date_text: dateText, rate_date: rateDate,
  };
}

// الأونصة العالمية بالدولار × سعر الدولار = الأونصة بالجنيه، وكل الجرامات والجنيه الذهب
// محسوبين منها. الجنيه الذهب = ٨ جرام عيار ٢١. ده سعر عالمي محوّل — مش سعر الصاغة.
export function parseGoldSpot(jSpot, jFx) {
  const usdOz = jSpot && jSpot.price;
  if (typeof usdOz !== 'number' || !(usdOz > 0)) throw new Error('no gold price in the answer');
  const egp = jFx && jFx.rates && jFx.rates.EGP;
  if (typeof egp !== 'number' || !(egp > 0)) throw new Error('no EGP rate in the answer');
  const ozEgp = usdOz * egp;
  const gram24 = ozEgp / OUNCE_GRAMS;
  const gram22 = gram24 * 22 / 24;
  const gram21 = gram24 * 21 / 24;
  const gram18 = gram24 * 18 / 24;
  const round = (n) => Math.round(n);
  return {
    value: round(gram21), unit: 'ج', text: 'الجرام', at: jSpot.updatedAt || '',
    ounce_usd: round(usdOz), ounce_egp: round(ozEgp),
    gram24: round(gram24), gram22: round(gram22), gram21: round(gram21), gram18: round(gram18),
    pound: round(gram21 * 8),
    usd_egp: Math.round(egp * 100) / 100,
  };
}

// سعر الصاغة المحلي: جرام ٢١ شراء/بيع + الجنيه الذهب، وسعر «دولار الصاغة» المحسوب
// (الجرام المحلي عيار ٢٤ ÷ الجرام العالمي بالدولار) — نفس معادلة مواقع الصاغة، وبنقول إنه محسوب.
export function parseGoldLocal(jLocal, jSpot) {
  const p = jLocal && jLocal.prices;
  if (!p || !p['24'] || !p['21']) throw new Error('no Egyptian gold prices in the answer');
  const num = (v) => (typeof v === 'number' && v > 0 ? v : null);
  const usdOz = jSpot && jSpot.price;
  const round = (n) => Math.round(n);
  const g24 = p['24'], g21 = p['21'];
  const pound = p.gold_pound || {};
  const usdGram = typeof usdOz === 'number' && usdOz > 0 ? usdOz / OUNCE_GRAMS : null;
  // سعرين لكل عيار: اللي المحل بيبيع بيه (الأعلى دايمًا) واللي بيشتري بيه (الأقل).
  // الفيد نفسه بيقول في definitions إن buy = اللي المشتري بيدفعه للمحل (الأعلى) وsell = اللي
  // المحل بيدفعه للبايع (الأقل)، فبناخد max/min بدل ما نعتمد على اسم الحقل.
  const hi = (o) => { const a = num(o && o.buy), b = num(o && o.sell); if (a == null && b == null) return null; return Math.max(a || 0, b || 0); };
  const lo = (o) => { const a = num(o && o.buy), b = num(o && o.sell); if (a == null && b == null) return null; return Math.min(a || Infinity, b || Infinity); };
  const g24Ask = hi(g24);
  // دولار الصاغة: سعر بيع المحل لجرام ٢٤ (الأعلى) ÷ سعر الجرام العالمي بالدولار
  const sagha = usdGram && g24Ask ? Math.round((g24Ask / usdGram) * 100) / 100 : null;
  return {
    value: num(g21.sell) || num(g21.buy), unit: 'ج', text: 'الجرام عيار ٢١ · صاغة',
    at: jLocal.price_changed_at || jLocal.checked_at || '',
    checked_at: jLocal.checked_at || '',
    date_cairo: jLocal.date_cairo || '',
    gram21_buy: num(g21.buy), gram21_sell: num(g21.sell),
    gram24_sell: num(g24.sell), gram24_buy: num(g24.buy),
    gram18_sell: p['18'] ? num(p['18'].sell) : null, gram18_buy: p['18'] ? num(p['18'].buy) : null,
    pound_buy: num(pound.buy), pound_sell: num(pound.sell),
    ounce_usd: typeof usdOz === 'number' ? round(usdOz) : null,
    usd_gram: usdGram ? Math.round(usdGram * 100) / 100 : null,
    // دولار الصاغة = سعر بيع المحل لجرام ٢٤ ÷ الجرام العالمي بالدولار. ده اللي بيدي رقم الشارع
    // (٦٤٣٤ ÷ ١١٥.٩٤ = ٥٥.٤٩، وموقع الشارع بيقول ٥٥.٤٣) — مش الجرام المحسوب من الأونصة.
    sagha_usd: sagha,
    // الأعلى = المحل بيبيع، والأقل = المحل بيشتري — لكل عيار ولكل جرام، ومابيتأثروش باسم الحقل
    gram21_ask: hi(g21), gram21_bid: lo(g21),
    gram24_ask: g24Ask, gram24_bid: lo(g24),
    gram18_ask: p['18'] ? hi(p['18']) : null, gram18_bid: p['18'] ? lo(p['18']) : null,
    pound_ask: hi(pound), pound_bid: lo(pound),
    // الأربعة كلهم بحقيقتهم: ٢١ و٢٤ و١٨ والجنيه — شراء وبيع من نفس الفيد
    karats: {
      24: { buy: num(g24.buy), sell: num(g24.sell) },
      21: { buy: num(g21.buy), sell: num(g21.sell) },
      18: { buy: p['18'] ? num(p['18'].buy) : null, sell: p['18'] ? num(p['18'].sell) : null },
      pound: { buy: num(pound.buy), sell: num(pound.sell) },
    },
    source: 'shop',
    market_hours: (jLocal.market_hours && jLocal.market_hours.open + '–' + jLocal.market_hours.close) || '',
  };
}

// الشكل القديم (goldprice.org) — مسيبه عشان أي كاش قديم يتقرأ زي ما هو
export function parseGold(jEgp, jUsd) {
  const oz = jEgp && jEgp.items && jEgp.items[0] && jEgp.items[0].xauPrice;
  if (typeof oz !== 'number' || !(oz > 0)) throw new Error('no gold price in the answer');
  const ozUsd = jUsd && jUsd.items && jUsd.items[0] && jUsd.items[0].xauPrice;
  const gram24 = oz / OUNCE_GRAMS;
  const gram22 = gram24 * 22 / 24;
  const gram21 = gram24 * 21 / 24;
  const gram18 = gram24 * 18 / 24;
  const round = (n) => Math.round(n);
  return {
    value: round(gram21), unit: 'ج', text: 'جرام 21', at: jEgp.date || '',
    ounce_usd: typeof ozUsd === 'number' && ozUsd > 0 ? round(ozUsd) : null,
    ounce_egp: round(oz),
    gram24: round(gram24), gram22: round(gram22), gram21: round(gram21), gram18: round(gram18),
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
// بديل لما سعر الصاغة نفسه مايوصلش: الجرام من الأونصة العالمية بالدولار × سعر الدولار ÷ ٣١.١٠٣٥،
// وبعدين معامل العيار. الرقم ده **مش سعر صاغة** (مفيش مصنعية ولا سوق محلي)، وبيتقول كده على الشاشة.
export function parseGoldComputed(spot, fx) {
  const usdOz = spot && spot.price;
  const rate = fx && fx.rates && fx.rates.EGP;
  if (!(usdOz > 0) || !(rate > 0)) throw new Error('مفيش أونصة أو دولار للحساب');
  const usdGram = usdOz / OUNCE_GRAMS;
  const egp24 = usdGram * rate;
  const r = (n) => Math.round(n);
  const now = new Date().toISOString();
  return {
    value: r(egp24 * 21 / 24), unit: 'ج', text: 'محسوب من الأونصة العالمية × الدولار',
    computed: true, at: now, checked_at: now,
    gram21_sell: r(egp24 * 21 / 24), gram21_buy: r(egp24 * 21 / 24),
    gram24_sell: r(egp24), gram18_sell: r(egp24 * 18 / 24),
    // الجنيه الذهب = ٨ جرام عيار ٢١ (نفس تعريف المصدر: piece, 8 g of 21k)
    pound_sell: r(egp24 * 21 / 24 * 8), pound_buy: r(egp24 * 21 / 24 * 8),
    ounce_usd: r(usdOz), usd_gram: Math.round(usdGram * 100) / 100, fx: rate,
    market_hours: '',
  };
}

/**
 * جولدن سيركل: sell_/buy_ لكل عيار. عندهم الاسمين متلخبطين بين الصفحة والـAPI، فبناخد
 * الأعلى = اللي المحل بيبيع بيه (اللي بتدفعه)، والأقل = اللي بيشتري بيه — نفس قاعدة البرنامج.
 * وكمان بنطلع «معامل المحل» = سعر المحل ÷ قيمة المعدن، عشان الفولباك المحسوب يبقى قريب من السوق.
 */
export function parseGoldenCircle(j) {
  const p = j && j.prices;
  if (!p) throw new Error('no prices in the golden-circle answer');
  const n = (v) => (typeof v === 'number' && v > 0 ? Math.round(v * 100) / 100 : null);
  const pair = (sell, buy) => {
    const a = n(sell); const b = n(buy);
    if (a == null && b == null) return [null, null];
    if (a == null || b == null) return [a ?? b, a ?? b];
    return [Math.max(a, b), Math.min(a, b)];
  };
  const [g24Ask, g24Bid] = pair(p.sell_24, p.buy_24);
  const [g21Ask, g21Bid] = pair(p.sell_21, p.buy_21);
  const [g18Ask, g18Bid] = pair(p.sell_18, p.buy_18);
  const [g14Ask, g14Bid] = pair(p.sell_14, p.buy_14);
  const ounceUsd = n(p.screen) ?? n(p.ounce);
  const dollar = n(p.dollar);
  const pound = n(p.pound);
  if (g21Ask == null || ounceUsd == null) throw new Error('golden-circle: ناقص سعر الجرام أو الأونصة');
  // معامل المحل: كام سعر المحل أعلى من قيمة المعدن (الأونصة × الدولار ÷ ٣١.١٠٣٥)
  const usdGram = ounceUsd / OUNCE_GRAMS;
  const metal24 = dollar ? usdGram * dollar : null;
  const shopFactor = metal24 && g24Ask ? Math.round((g24Ask / metal24) * 10000) / 10000 : null;
  const at = j.timestamp || new Date().toISOString();
  return {
    value: g21Ask, unit: 'ج', text: 'الجرام عيار ٢١ · جولدن سيركل',
    source: 'shop', shop: 'golden-circle', shop_name: 'جولدن سيركل',
    at, checked_at: at,
    gram21_ask: g21Ask, gram21_bid: g21Bid,
    gram24_ask: g24Ask, gram24_bid: g24Bid,
    gram18_ask: g18Ask, gram18_bid: g18Bid,
    gram14_ask: g14Ask, gram14_bid: g14Bid,
    // توافق مع الشكل القديم (الفيد التاني) عشان الكاش القديم والاختبارات
    gram21_sell: g21Bid, gram21_buy: g21Ask,
    gram24_sell: g24Bid, gram24_buy: g24Ask,
    gram18_sell: g18Bid, gram18_buy: g18Ask,
    pound_ask: pound, pound_bid: pound,
    pound_sell: pound, pound_buy: pound,
    ounce_usd: Math.round(ounceUsd), usd_gram: Math.round(usdGram * 100) / 100,
    usd_egp: dollar, shop_factor: shopFactor,
    // دولار الصاغة: سعر بيع المحل لجرام ٢٤ ÷ الجرام العالمي بالدولار (سعر الشارع)
    sagha_usd: g24Ask && usdGram ? Math.round((g24Ask / usdGram) * 100) / 100 : null,
    market_hours: '',
  };
}

// البيتكوين: مصدر أساسي مجاني من غير مفتاح، ومصدرين بديلين لو الأول وقع.
// كلهم بيرجّعوا السعر بالدولار، ووقت التحديث من المصدر نفسه لو متاح (مش وقت السحب).
const BTC_PRIMARY = 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_last_updated_at=true';
const BTC_FALLBACK = 'https://api.coinbase.com/v2/prices/BTC-USD/spot';
const BTC_FALLBACK2 = 'https://api.kraken.com/0/public/Ticker?pair=XBTUSD';

export function parseBtcCoingecko(j) {
  const b = j && j.bitcoin;
  const usd = b && Number(b.usd);
  if (!(usd > 0)) throw new Error('مفيش سعر بيتكوين في رد coingecko');
  const at = b.last_updated_at ? new Date(Number(b.last_updated_at) * 1000).toISOString() : new Date().toISOString();
  return { value: Math.round(usd * 100) / 100, unit: '$', text: 'البيتكوين', usd: Math.round(usd * 100) / 100, at, checked_at: at, source: 'coingecko' };
}
export function parseBtcCoinbase(j) {
  const usd = j && j.data && Number(j.data.amount);
  if (!(usd > 0)) throw new Error('مفيش سعر بيتكوين في رد coinbase');
  const now = new Date().toISOString();
  return { value: Math.round(usd * 100) / 100, unit: '$', text: 'البيتكوين', usd: Math.round(usd * 100) / 100, at: now, checked_at: now, source: 'coinbase' };
}
export function parseBtcKraken(j) {
  const r = j && j.result && (j.result.XXBTZUSD || j.result.XBTUSD);
  const usd = r && r.c && Number(r.c[0]);
  if (!(usd > 0)) throw new Error('مفيش سعر بيتكوين في رد kraken');
  const now = new Date().toISOString();
  return { value: Math.round(usd * 100) / 100, unit: '$', text: 'البيتكوين', usd: Math.round(usd * 100) / 100, at: now, checked_at: now, source: 'kraken' };
}

export const SOURCES = {
  weather: {
    title: 'الحرارة', source: 'open-meteo.com',
    async fetch() { return parseWeather(await (await get(WEATHER_URL)).json()); },
  },
  fx: {
    title: 'الدولار', source: 'open.er-api.com', note: 'سعر السوق، بيتحدث مرة في اليوم',
    async fetch() { return parseFx(await (await get(FX_URL)).json()); },
  },
  bank: {
    title: 'دولار البنك', source: 'cbe.org.eg (البنك المركزي المصري)',
    note: 'سعر الشراء/البيع الرسمي، البنك المركزي بينشره مرة كل يوم عمل',
    async fetch() { return parseBankRate(await (await get(BANK_URL)).text()); },
  },
  btc: {
    title: 'البيتكوين', source: 'coingecko.com (وبديل: coinbase · kraken)',
    note: 'سعر البيتكوين بالدولار، بيتحدث كل ٥ دقايق',
    async fetch() {
      try { return parseBtcCoingecko(await (await get(BTC_PRIMARY, { headers: { Accept: 'application/json' } })).json()); }
      catch (e1) {
        try { return parseBtcCoinbase(await (await get(BTC_FALLBACK, { headers: { Accept: 'application/json' } })).json()); }
        catch (e2) {
          const out = parseBtcKraken(await (await get(BTC_FALLBACK2, { headers: { Accept: 'application/json' } })).json());
          out.error_first = String(e1.message || e1).slice(0, 80) + ' | ' + String(e2.message || e2).slice(0, 80);
          return out;
        }
      }
    },
  },
  gold: {
    title: 'الدهب', source: 'api.gramaty.app (صاغة) + api.gold-api.com',
    note: 'سعر الصاغة المصري بالجنيه، ودولار الصاغة محسوب من الجرام ÷ الأونصة العالمية',
    async fetch() {
      let spot = null;
      try { spot = await (await get(GOLD_SPOT_URL)).json(); } catch { /* الأونصة لو وقعت، الصاغة بتفضل */ }
      // المصدر الأول: جولدن سيركل (اللي محمد بيقارن بيه)
      try {
        const gc = await (await get(GOLD_SHOP_URL, { headers: { Accept: 'application/json' } })).json();
        return parseGoldenCircle(gc);
      } catch (gcErr) {
        // المصدر التاني: الفيد المصري القديم
        try {
          const local = await (await get(GOLD_LOCAL_URL)).json();
          return parseGoldLocal(local, spot);
        } catch (e) {
          // الاتنين واقعين: بنحسب من الأونصة × الدولار + فرق المحل اللي اتقاس آخر مرة
          const fx = await (await get(FX_URL)).json();
          const out = parseGoldComputed(spot, fx);
          out.local_error = String(gcErr.message || gcErr).slice(0, 120) + ' | ' + String(e.message || e).slice(0, 120);
          return out;
        }
      }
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
export async function fetchAll(keys = LIVE_KEYS) {
  const out = {};
  await Promise.all(keys.map(async (key) => {
    try { out[key] = { ok: true, body: await SOURCES[key].fetch() }; }
    catch (e) {
      // «fetch failed» من undici مش بتقول حاجة. السبب الحقيقي في e.cause.code
      // (ENOTFOUND / ECONNRESET / ETIMEDOUT / CERT_HAS_EXPIRED ...) وبنكتبه، عشان لو رجع
      // تاني نعرف سببه من غير تخمين.
      const c = e && e.cause ? e.cause : null;
      const cause = c ? (c.code || c.message || '') : '';
      const where = c ? (c.address || c.hostname || '') : '';
      const msg = String((e && e.message) || e);
      const full = [msg, cause && `(${cause})`, where && `@${where}`].filter(Boolean).join(' ');
      out[key] = { ok: false, error: full.slice(0, 200) };
    }
  }));
  return out;
}
