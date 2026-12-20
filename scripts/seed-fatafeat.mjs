// مصدر تاني للمكتبة: فتافيت (fatafeat.com) — وصفات مكتوبة بالعربي أصلاً، فمفيش ترجمة ولا خطر «مش مترجم».
// كل طبق من صفحة حقيقية: بنقرا الـJSON-LD بتاع schema.org/Recipe + جدول المقادير من الصفحة نفسها.
// robots.txt بيسمح بكل حاجة (Disallow فاضي)، وبنمشي بهدوء: ٣ طلبات في نفس الوقت ووقفة صغيرة.
//
//   node scripts/seed-fatafeat.mjs /tmp/ff-urls.txt
import fs from 'node:fs';

const FILE = process.argv[2] || '/tmp/ff-urls.txt';
const RAW = process.env.FF_RAW || '/tmp/ff-raw.json';
const LIMIT = Number(process.env.FF_LIMIT || 0);
const CONC = Number(process.env.FF_CONC || 3);
const UA = 'Mozilla/5.0 (compatible; MegahedsHome/1.0; +https://github.com/megahedz/megahed)';

const urls = fs.readFileSync(FILE, 'utf8').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, LIMIT || undefined);
const raw = fs.existsSync(RAW) ? JSON.parse(fs.readFileSync(RAW, 'utf8')) : { done: [], items: [] };
const done = new Set(raw.done);

const UNITS = ['جرام', 'غرام', 'جرامات', 'غم', 'غ', 'جم', 'كيلو', 'كيلوجرام', 'كجم', 'كوب', 'أكواب', 'اكواب', 'ملعقة', 'ملاعق', 'كبيرة', 'صغيرة',
  'حبة', 'حبات', 'فص', 'فصوص', 'رشة', 'علبة', 'علب', 'كيس', 'أكياس', 'لتر', 'مل', 'مللي', 'قطعة', 'قطع', 'شريحة', 'شرائح',
  'مكعب', 'مكعبات', 'سنتميتر', 'سنتيمتر', 'سم', 'عدد', 'إلى', 'الي', 'أو', 'او', 'ما', 'يعادل', 'حوالي'];
const NUM = /^[\d٠-٩/.,٫٥]+$/;

// أدوات مطبخ مش مكونات: سطر «صينية خبز مبطنة بورق» مش مكوّن، ومابنحطّهوش في مكتبة أكل
const TOOLS = /^(صينية|قالب|قوالب|طبق|أطباق|منخل|مضرب|وعاء|كيس|أكياس|ورق خبز|قفاز|فرشاة|مصفاة|مقص|سكين|معلقة خشب|كمية|حسب|بحسب)/;
const cleanName = (s) => {
  let t = String(s || '').replace(/\s+/g, ' ').trim();
  t = t.replace(/ما يعادل.*$/, '').trim();
  t = t.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const words = t.split(' ');
  let i = 0;
  while (i < words.length && (NUM.test(words[i]) || UNITS.includes(words[i]))) i++;
  const name = words.slice(i).join(' ').trim();
  const out = name || t;
  return TOOLS.test(out) ? '' : out;
};
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const mins = (iso) => {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(String(iso || ''));
  if (!m) return null;
  const v = (Number(m[1] || 0) * 1440) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
  return v || null;
};

async function grab(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const html = await r.text();
  const ld = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => { try { return JSON.parse(m[1].trim()); } catch { return null; } })
    .filter(Boolean).find((j) => j['@type'] === 'Recipe' || (Array.isArray(j['@type']) && j['@type'].includes('Recipe')));
  if (!ld) throw new Error('no recipe ld+json');
  const pairs = [...html.matchAll(/class="ingredient w-25[^"]*"[^>]*>([\s\S]*?)<\/\w+>([\s\S]*?)class="ingredient w-75[^"]*"[^>]*>([\s\S]*?)<\/\w+>/g)]
    .map((m) => ({ amount: text(m[1]), name: cleanName(text(m[3])) }))
    .filter((x) => x.name);
  const ings = pairs.length ? pairs
    : (ld.recipeIngredient || []).map((s) => ({ amount: '', name: cleanName(String(s)) })).filter((x) => x.name);
  // لينك الفيديو من الـJSON-LD بس: لينك القناة في الفوتر مش فيديو الطبق
  const vid = (() => {
    const v = ld.video;
    const u = typeof v === 'string' ? v : (v && (v.contentUrl || v.embedUrl || v.url)) || '';
    return /youtube|youtu\.be|vimeo|dailymotion/.test(String(u)) ? String(u) : '';
  })();
  const id = (url.match(/\/recipe\/(\d+)/) || [])[1] || url;
  return {
    id: 'ff:' + id,
    title: String(ld.name || '').trim(),
    minutes: mins(ld.totalTime || ld.cookTime || ld.prepTime),
    servings: Number(String(ld.recipeYield || '').replace(/[^\d]/g, '')) || null,
    source: 'فتافيت',
    licence: '',
    url,
    video_url: vid,
    ingredients: [...new Set(ings.map((x) => x.name))],
    amounts: ings,
  };
}

let idx = 0;
const todo = urls.filter((u) => !done.has(u));
console.error('urls', urls.length, 'todo', todo.length, 'have', raw.items.length);
async function worker() {
  while (idx < todo.length) {
    const u = todo[idx++];
    try {
      const d = await grab(u);
      if (d.title && d.ingredients.length >= 4) raw.items.push(d);
    } catch { /* صفحة مش مقروءة: بنسيبها */ }
    done.add(u);
    if (idx % 25 === 0) { raw.done = [...done]; fs.writeFileSync(RAW, JSON.stringify(raw)); console.error('…', idx, 'items', raw.items.length); }
    await new Promise((r) => setTimeout(r, 120));
  }
}
await Promise.all(Array.from({ length: CONC }, worker));
raw.done = [...done];
fs.writeFileSync(RAW, JSON.stringify(raw));
console.log('done', raw.items.length, 'dishes from fatafeat');
