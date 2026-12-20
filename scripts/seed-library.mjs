// بناء مكتبة أطباق البرنامج من نفس مصدر الوصفات (Cookwala) — مفيش طبق مكتوب من دماغنا.
// كل طبق هنا جاي من وصفة حقيقية عند المصدر: عنوانها، مقاديرها، وقتها، مصدرها، ترخيصها، ولينك صفحتها.
// السكربت بيشتغل على مراحل: بيحفظ اللي جمعه في /tmp/seed-raw.json وكل تشغيل بيكمّل عليه.
//
//   node scripts/seed-library.mjs "كشري" "مسقعة" ...
//
// المخرَج النهائي: data/dish-library.json
import fs from 'node:fs';
import { one, arName } from '../lib/recipes.js';

const RAW = process.env.SEED_RAW || '/tmp/seed-raw.json';
const OUT = process.env.SEED_OUT || new URL('../data/dish-library.json', import.meta.url).pathname;
const PER_QUERY = Number(process.env.SEED_PER_QUERY || 6);      // كام طبق نقبلهم من كل بحث
const TRY = Number(process.env.SEED_TRY || 14);                  // وكام مرشّح نجرّبهم
const BASE = (process.env.RECIPES_BASE || 'https://mcp.cookwala.ai').replace(/\/+$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const raw = fs.existsSync(RAW) ? JSON.parse(fs.readFileSync(RAW, 'utf8')) : { done: [], items: [] };
const done = new Set(raw.done);
const have = new Set(raw.items.map((x) => x.id));
const queries = process.env.SEED_QUERIES_FILE
  ? fs.readFileSync(process.env.SEED_QUERIES_FILE, 'utf8').split('\n').map((x) => x.trim()).filter(Boolean)
  : process.argv.slice(2);
if (!queries.length) { console.error('usage: node scripts/seed-library.mjs "كشري" "مسقعة" …'); process.exit(1); }

const search = async (q) => {
  const r = await fetch(BASE + '/api/search?' + new URLSearchParams({ q, lang: 'ar', cuisine: 'EG', limit: '8' }), { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('search ' + r.status);
  return (await r.json()).items || [];
};

for (const q of queries) {
  if (done.has(q)) { console.error('skip', q); continue; }
  let got = 0;
  let tried = 0;
  try {
    const items = await search(q);
    for (const it of items) {
      if (got >= PER_QUERY || tried >= TRY) break;
      if (!it.id || have.has(String(it.id))) continue;
      tried++;
      let full;
      try { full = await one(it.id); } catch { continue; }
      const ings = (full.ingredients || []).filter((x) => x.name && x.translated);
      const bad = (full.ingredients || []).filter((x) => x.name && !x.translated).length;
      // العنوان من نتيجة البحث: رد التفاصيل مابيرجّعش عنوان أصلاً
      const title = String(it.title_ar || it.title || '').trim();
      if (!title || ings.length < 4 || ings.length > 26 || bad > 0) continue;
      raw.items.push({
        id: String(it.id),
        query: q,
        title,
        minutes: full.minutes || null,
        servings: full.servings || null,
        source: full.source || 'Cookwala',
        licence: full.licence || '',
        url: full.link || '',
        ingredients: [...new Set(ings.map((x) => x.name))],
        amounts: ings.map((x) => ({ name: x.name, amount: x.amount || '' })),
      });
      have.add(String(it.id));
      got++;
      await sleep(120);
    }
  } catch (e) { console.error('fail', q, e.message); }
  done.add(q);
  raw.done = [...done];
  fs.writeFileSync(RAW, JSON.stringify(raw, null, 1));
  console.error(q, '→', got, '| total', raw.items.length);
}

// تنقية: البيت المصري. اللي عنوانه بيقول إنه مطبخ تاني بيتشال — مش تأليف، مجرد اختيار
// مش عربي خالص: بيتشال. عربي غير مصري: بيفضل بس في المرتبة التانية.
const NOT_ARAB = /تركي|هندي|صيني|ياباني|إيطالي|مكسيكي|يوناني|فرنسي|أمريكي|كوري|تايلاندي|قبرص/;
const ARAB_OTHER = /تونسي|مغربي|جزائري|لبنان|شامي|سوري|أردني|فلسطين|خليجي|سعودي|إمارات|كويتي|قطري|بحرين|عماني|يمني|سوداني|عراقي/;
const kept = raw.items.filter((x) => !NOT_ARAB.test(x.title)).map((x) => ({ ...x, tier: ARAB_OTHER.test(x.title) ? 1 : 0 }));
kept.sort((a, b) => a.tier - b.tier);
fs.writeFileSync(OUT, JSON.stringify(kept, null, 1) + '\n');
console.log('wrote', OUT, kept.length, 'dishes (من', raw.items.length + ')');
