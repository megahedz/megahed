// دمج مصادر المكتبة في ملف واحد: Cookwala (من scripts/seed-library.mjs) + فتافيت (scripts/seed-fatafeat.mjs).
// مفيش اختراع هنا: كل سطر جاي من سكربت مصدره صفحة حقيقية، والدمج بس بيشيل التكرار ويحط المرتبة.
import fs from 'node:fs';
const CW = process.argv[2] || '/tmp/cw-raw.json';
const FF = process.argv[3] || '/tmp/ff-raw.json';
const OUT = process.argv[4] || new URL('../data/dish-library.json', import.meta.url).pathname;

const cwRaw = fs.existsSync(CW) ? JSON.parse(fs.readFileSync(CW, 'utf8')) : { items: [] };
const ffRaw = fs.existsSync(FF) ? JSON.parse(fs.readFileSync(FF, 'utf8')) : { items: [] };
const NOT_ARAB = /تركي|هندي|صيني|ياباني|إيطالي|مكسيكي|يوناني|فرنسي|أمريكي|كوري|تايلاندي|قبرص/;
const ARAB_OTHER = /تونسي|مغربي|جزائري|لبنان|شامي|سوري|أردني|فلسطين|خليجي|سعودي|إمارات|كويتي|قطري|بحرين|عماني|يمني|سوداني|عراقي/;

const norm = (s) => String(s || '').replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
const seen = new Set();
const out = [];
const push = (d) => {
  if (!d.title || !Array.isArray(d.ingredients) || d.ingredients.length < 4) return;
  if (NOT_ARAB.test(d.title)) return;
  const key = norm(d.title);
  if (seen.has(key)) return;
  seen.add(key);
  out.push({
    id: d.id,
    title: d.title.trim(),
    minutes: d.minutes || null,
    servings: d.servings || null,
    source: d.source || '',
    licence: d.licence || '',
    url: d.url || '',
    video: /youtube|youtu\.be|vimeo|dailymotion/.test(String(d.url || d.video_url || '')),
    tier: ARAB_OTHER.test(d.title) ? 1 : 0,
    ingredients: [...new Set(d.ingredients.map((x) => String(x).trim()).filter(Boolean))],
    amounts: (d.amounts || []).map((a) => ({ name: String(a.name || '').trim(), amount: String(a.amount || '').trim() })),
  });
};

// المصري/العربي الأول: Cookwala بعدين فتافيت، والاتنين بمرتبة واحدة
for (const d of cwRaw.items) push(d);
for (const d of ffRaw.items) push({ ...d, video: !!d.video_url });
out.sort((a, b) => a.tier - b.tier || a.title.localeCompare(b.title, 'ar'));
fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
const by = {};
for (const d of out) by[d.source] = (by[d.source] || 0) + 1;
console.log('total', out.length, by);
