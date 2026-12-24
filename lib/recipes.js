// قاموس أسماء المكونات: ملف بيانات (data/ingredients-ar.json) مش كود، عشان يكبر لوحده.
// القاعدة: مفيش مكوّن إنجليزي يدخل قايمة مشترياته — اللي مش في القاموس بيتعرض زي ما هو
// ومعاه علامة «مش مترجم»، ومابيتضافش للمشتريات بالعربي الغلط.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DICT_PATH = process.env.RECIPES_DICT || path.join(HERE, '..', 'data', 'ingredients-ar.json');
// مرادفات المطبخ المصري: «فراخ» و«دجاج» و«فرخة» نفس الحاجة، و«بصل» و«بصلة» كمان.
// المطابقة التامة وحدها بتخلّي القسم يبان فاضي وهو مش فاضي.
const SYN_PATH = process.env.RECIPES_SYNONYMS || path.join(HERE, '..', 'data', 'synonyms-ar.json');
let dict = null;
function dictionary() {
  if (dict) return dict;
  try { dict = JSON.parse(fs.readFileSync(DICT_PATH, 'utf8')); } catch { dict = {}; }
  return dict;
}

/** تطبيع الاسم: تشكيل، أ/إ/آ، ة/ه، ى/ي، ال في الأول، مسافات زيادة */
export function normAr(s) {
  return String(s || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/^ال/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** الاسم العربي لمكوّن جاي من المصدر (بالإنجليزي)، أو '' لو مش في القاموس */
export function arName(name) {
  const key = String(name || '').trim().toLowerCase();
  const d = dictionary();
  if (d[key]) return d[key];
  // «egyptian rice washed» → أطول مفتاح موجود ككلمة كاملة جوه الاسم.
  // شرط الكلمة الكاملة مهم: «spice» لو اتطابقت جوه «mystery spice xyz» بالجزء هتطلع غلط (كانت بتطلع «تلج»).
  const words = key.replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  const singular = words.map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w)).join(' ');
  const cands = [];
  for (const k of Object.keys(d)) {
    if (k.length < 4) continue;
    const kk = k.replace(/s$/, '');
    const re = new RegExp(`(^|\\s)${kk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s)?($|\\s)`);
    if (re.test(singular) || re.test(key)) cands.push(k);
  }
  cands.sort((a, b) => b.length - a.length);
  return cands.length ? d[cands[0]] : '';
}

/** الاسم الإنجليزي لمكوّن كتبه بالعربي — عشان نبحث عند المصدر بلغته. '' لو مش في القاموس */
let revDict = null;
export function enName(name) {
  const n = normAr(name);
  if (!n) return '';
  if (!revDict) {
    revDict = new Map();
    const d = dictionary();
    for (const [en, ar] of Object.entries(d)) {
      const k = normAr(ar);
      if (k && !revDict.has(k)) revDict.set(k, en);
    }
  }
  if (revDict.has(n)) return revDict.get(n);
  // «فراخ» ≠ «فرخة»: بنقبل الاحتواء بس لو واحد منهم جوه التاني بكلمة كاملة، ومش بنخمّن أكتر من كده
  for (const [k, en] of revDict) {
    if (k.length >= 4 && (n.startsWith(k + ' ') || n.endsWith(' ' + k) || n.includes(' ' + k + ' ') || k.startsWith(n + ' '))) return en;
  }
  return '';
}

// الوصفات من مصدر خارجي (Cookwala، API موثّق للقراءة بس). القواعد اللي بنلتزم بيها:
// ١. مفيش وصفة مخترعة: كل حاجة بتيجي من المصدر، ولو المصدر ماعندهوش خطوات بنقول كده.
// ٢. المصدر والترخيص بيظهروا مع كل وصفة (الشروط بتاعتهم بتمنع إننا نشيلهم أو نغلطهم).
// ٣. الكاش إجباري: المصدر مجاني وليه حدود، فمفيش ضرب لكل فتحة شاشة.
// ٤. لو المصدر وقع أو اتحدّ، بنعرض اللي متكاش مع عمره ونقول إن الباقي مش متاح — مش شاشة فاضية.
const BASE = (process.env.RECIPES_BASE || 'https://mcp.cookwala.ai').replace(/\/+$/, '');
const TTL_MS = Number(process.env.RECIPES_TTL_MINUTES || 720) * 60e3;   // ١٢ ساعة
const TIMEOUT_MS = Number(process.env.RECIPES_TIMEOUT_MS || 8000);

// فئات البيت: «الارديحي» كلمة صاحب البيت، ومعناها مكتوب معاها عشان محدش يخمّن
export const CATEGORIES = [
  { id: 'veg', label: 'الارديحي — بدون لحوم أو سمك', query: { q: 'نباتي' } },
  { id: 'beef', label: 'لحمة', query: { q: 'لحمة' } },
  { id: 'chicken', label: 'فراخ', query: { q: 'فراخ' } },
  { id: 'fish', label: 'سمك', query: { q: 'سمك' } },
];

// حاجات لو ظهرت في مقادير «وصفة نباتية» تبقى مش نباتية — الفحص على المكونات مش على تصنيف الموقع
// أسماء المكونات بتيجي من المصدر بالإنجليزي، فالقايمة لازم تشمل الاتنين — وإلا الفلترة مش بتشتغل
export const MEAT = [
  'لحم', 'لحمة', 'لحوم', 'دجاج', 'فراخ', 'سمك', 'جمبري', 'روبيان', 'سجق', 'بسطرمة', 'كبدة', 'مرقة دجاج', 'شوربة لحمة', 'تونة', 'سلمون', 'بلطي', 'بوري',
  // المأكولات البحرية كلها بروتين حيواني: «أرديحي» معناها من غير أي حاجة حيّة
  'أخطبوط', 'اخطبوط', 'سبيط', 'كاليماري', 'كابوريا', 'إستاكوزا', 'استاكوزا', 'محار', 'سرطان البحر', 'ميدوز', 'ركوي',
  // أسماء أطباق لحمة مشهورة: الكلمة نفسها مش فيها «لحم» بس الطبق بروتين
  'كباب', 'كفتة', 'شاورما', 'برجر', 'بانيه', 'ناجتس', 'سوسيس', 'سلامي', 'بيبروني', 'ستريبس', 'فسيخ', 'رنجة', 'ملوحة', 'ممبار', 'كبد',
  'beef', 'lamb', 'mutton', 'veal', 'chicken', 'turkey', 'duck', 'fish', 'shrimp', 'prawn', 'sausage', 'bacon', 'ham', 'liver', 'stock', 'broth', 'tuna', 'salmon', 'sardine', 'anchovy', 'mince', 'minced',
  'octopus', 'squid', 'calamari', 'crab', 'lobster', 'oyster', 'mussel', 'clam', 'scallop', 'caviar', 'seafood',
  'kebab', 'kofta', 'shawarma', 'burger', 'nugget', 'strips', 'pepperoni', 'salami', 'meatball', 'steak', 'wings', 'brisket',
];

const cache = new Map();          // في الذاكرة: أسرع حاجة، وبتتصفّر مع إعادة التشغيل
const now = () => Date.now();

export class RecipeError extends Error {}

async function getJson(path, timeout = TIMEOUT_MS) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  try {
    const r = await fetch(BASE + path, { headers: { accept: 'application/json' }, signal: ac.signal });
    if (!r.ok) throw new RecipeError(`المصدر رد ${r.status}`);
    return await r.json();
  } catch (e) {
    if (e instanceof RecipeError) throw e;
    throw new RecipeError(e.name === 'AbortError' ? 'المصدر ماردّش في الوقت' : `مش قادر أوصل المصدر: ${e.message}`);
  } finally { clearTimeout(t); }
}

/** نتيجة واحدة بشكل موحّد: عشان تبديل المصدر يبقى تغيير في الملف ده بس */
const normRaw = (x) => ({
  id: String(x.id || ''),
  title: String(x.title_ar || x.title || ''),
  desc: String(x.summary || x.description || ''),
  minutes: Number(x.time_min || 0) || null,
  servings: Number(x.servings || 0) || null,
  cuisine: Array.isArray(x.cuisine) ? x.cuisine.join(',') : String(x.cuisine || ''),
  source: String((typeof x.source === 'string' ? x.source : (x.source && x.source.name)) || x.collection || 'Cookwala'),
  licence: String(x.licence || x.license || ''),
  link: (() => {
    const cand = x.url || (x.links && x.links.source && (x.links.source.url || x.links.source)) || '';
    if (typeof cand === 'string') return cand;
    return (cand && (cand.href || cand.url || '')) || '';
  })(),
});

// وحدات القياس: المصدر بيرجّعها إنجليزي لما مفيش نص عربي جاهز
const UNITS = { pcs: 'حبة', piece: 'حبة', pieces: 'حبة', cup: 'كوب', cups: 'كوب', g: 'جم', gram: 'جم', grams: 'جم',
  kg: 'كجم', ml: 'مل', l: 'لتر', tbsp: 'معلقة كبيرة', tsp: 'معلقة صغيرة', pinch: 'رشة', clove: 'فص', cloves: 'فص', slice: 'شريحة', can: 'علبة' };

// العنوان والوقت مش موجودين في رد التفاصيل (المصدر بيرجّعهم في نتيجة البحث بس)،
// فبنحفظ اللي شفناه من القوايم ونكمّله في صفحة الوصفة.
const itemsById = new Map();
const norm = (x) => {
  const o = normRaw(x);
  // رد التفاصيل مالوش عنوان — مابنمسحش اللي عرفناه من القايمة
  if (o.id && o.title) itemsById.set(o.id, { ...(itemsById.get(o.id) || {}), ...o });
  return o;
};

const hasMeat = (text) => MEAT.some((w) => String(text || '').includes(w));

/** كل المكونات كنص واحد، من أي شكل رجّعه المصدر */
const ingText = (r) => JSON.stringify(r.ingredients || r.items || r.recipe_ingredients || '');

/**
 * بحث بالفئة. بيرجّع { items, stale, at, unavailable } — ومابيرميش استثناء للواجهة:
 * الواجهة محتاجة تعرض اللي عندها بصدق بدل شاشة فاضية.
 */
export async function byCategory(id) {
  const cat = CATEGORIES.find((c) => c.id === id);
  if (!cat) throw new RecipeError('فئة مش معروفة');
  const qs = new URLSearchParams({ ...cat.query, lang: 'ar', cuisine: 'EG', limit: '8' });
  const key = 'cat:' + id;
  return cached(key, async () => {
    const j = await getJson('/api/search?' + qs.toString());
    let items = (j.items || []).map(norm);
    if (id === 'veg') {
      // بنجيب المقادير لكل مرشّح وبنشيل أي حاجة فيها لحوم/فراخ/سمك — الفحص على المكونات
      const checked = [];
      for (const it of items) {
        try {
          const full = await getJson(`/api/recipes/${encodeURIComponent(it.id)}?include=ingredients`);
          if (!hasMeat(ingText(full))) checked.push(it);
        } catch { /* مرشّح مش مقروء: مابنحطّهوش، أحسن من وصفة مش متأكدين منها */ }
        if (checked.length >= 6) break;
      }
      items = checked;
    }
    return items;
  });
}

/** بحث بمكونات المستخدم: هو اللي بيكتبها، مش لازم التهجئة تكون مضبوطة */
export async function byIngredients(list) {
  const have = (list || []).map((s) => String(s).trim()).filter(Boolean).slice(0, 12);
  if (!have.length) return { items: [], stale: false, at: null, unavailable: false };
  const key = 'ing:' + have.join(',').toLowerCase();
  return cached(key, async () => {
    // المصدر بيفهم أسماء المكونات بالإنجليزي، فهو بياخد المترجم من القاموس
    const en = have.map((x) => enName(x)).filter(Boolean);
    const search = async (terms) => {
      const j = await getJson('/api/search?' + new URLSearchParams({ ingredient: terms.join(','), lang: 'ar', limit: '8' }).toString());
      return (j.items || []).map(norm);
    };
    let items = [];
    if (en.length) items = await search(en);
    if (!items.length) {
      // مفيش نتيجة مجمّعة: بنجرّب كل مكوّن لوحده ونجمع — أحسن من شاشة فاضية
      const seen = new Set();
      for (const t of (en.length ? en : have)) {
        let got = [];
        try { got = await search([t]); } catch { got = []; }
        for (const it of got) if (!seen.has(it.id)) { seen.add(it.id); items.push(it); }
        if (items.length >= 8) break;
      }
      items = items.slice(0, 8);
    }
    // «عندك ٤ من ٦»: بنجيب مقادير أول ٦ وصفات بس (محدود ومتكاش)، عشان الشاشة تقولها بصدق
    for (const it of items.slice(0, 6)) {
      try {
        const full = await one(it.id);
        it.match = match(full.ingredients, have);
      } catch { /* وصفة مش مقروءة: بيفضل بدون عدّ */ }
    }
    // الترتيب: اللي بيستخدم مكوناته أكتر الأول. ترتيب المصدر مش معناه إن الوصفة على مكوناته
    const score = (it) => (it.match ? it.match.have * 10 - it.match.missing.length : -1);
    items.sort((a, b) => score(b) - score(a));
    return items;
  });
}

/** وصفة كاملة: مقادير وخطوات ومصدر. لو المصدر مابنشرش الخطوات، بنقول كده بدل ما نألّف */
export async function one(id) {
  const j = await getJson(`/api/recipes/${encodeURIComponent(id)}?include=ingredients,steps,links`);
  const base = norm(j);
  // الشكل الحقيقي: ingredients = { items: [{ ingredient (بالإنجليزي), quantity, unit, amount_local }] }
  const ings = ((j.ingredients && j.ingredients.items) || []).map((x) => {
    const raw = String(x.ingredient || '');
    const ar = arName(raw);
    return {
      name: ar || raw,          // العربي لو موجود، وإلا زي ما جاء
      name_source: raw,          // الأصل بالإنجليزي دايمًا (للشفافية ولينك المصدر)
      translated: !!ar,
      // مفيش كمية من المصدر = مفيش رقم، فمابنكتبش الوحدة لوحدها (كان بيطلع «جم» لوحده)
      amount: (() => {
        if (x.amount_local) return String(x.amount_local).trim();
        const qty = x.quantity == null || x.quantity === '' ? '' : String(x.quantity);
        if (!qty || Number(qty) === 0) return '';   // صفر مش كمية: مابنكتبش «0 جم»
        const unit = UNITS[String(x.unit || '').toLowerCase()] || x.unit || '';
        return [qty, unit].filter(Boolean).join(' ').trim();
      })(),
    };
  }).filter((x) => x.name);
  // الخطوات: المصدر بينشر ترتيب العمليات بس لبعض المجموعات، والنص نفسه مش منشور
  const published = !!(j.steps && j.steps.step_text_published);
  const steps = published ? ((j.steps.steps || []).map((x) => String(x.text || '')).filter(Boolean)) : [];
  const src = (j.links && j.links.source) || (j.steps && j.steps.source) || {};
  const known = itemsById.get(String(id)) || {};
  return {
    ...base,
    title: base.title || known.title || '',
    minutes: base.minutes || known.minutes || null,
    servings: base.servings || known.servings || null,
    source: base.source !== 'Cookwala' ? base.source : String(src.name || 'Cookwala'),
    link: base.link || (typeof src.url === 'string' ? src.url : (src.url && (src.url.href || src.url['@id'])) || (j.steps && typeof j.steps.original === 'string' ? j.steps.original : '')),
    ingredients: ings,
    steps,
    has_steps: steps.length > 0,
    steps_note: published ? '' : 'نص الخطوات مش منشور من المصدر (بيسمح بحقائق منظمة بس). ترتيب العمليات موجود، والطريقة الكاملة في لينك المصدر.',
    // أسماء المكونات بتيجي من المصدر بالإنجليزي — بنعرضها زي ما هي وما بنترجمهاش من عندنا
    ingredients_lang: 'en',
    // الفيديو من روابط المصدر: لو فيه فيديو للطبق، الشاشة بتعرض «شوف الفيديو» بدل «شوف الوصفة»
    videos: (((j.links && j.links.videos) || []).map((v) => String(v.url || '')).filter(Boolean)),
    has_video: !!((j.links && j.links.videos) || []).length,
  };
}


/**
 * مطابقة اللي عنده مع مكونات الوصفة: بترجع اللي موجود والناقص.
 * المطابقة على العربي المطبّع (اللي هو كتبه ضد اللي عندنا)، مع سماح بالجمع/الزيادة البسيطة.
 * مابنوسّعش المطابقة عشان وصفة تبان «كل حاجة عندك» وفيها حاجة ناقصة — العكس هو الصح.
 */
let synMap = null;
function synonyms() {
  if (synMap) return synMap;
  synMap = new Map();
  try {
    const groups = JSON.parse(fs.readFileSync(SYN_PATH, 'utf8'));
    for (const [id, list] of Object.entries(groups)) {
      for (const w of (Array.isArray(list) ? list : [])) {
        const k = normAr(w);
        if (k && !synMap.has(k)) synMap.set(k, id);
      }
    }
  } catch { /* مفيش ملف: المطابقة تفضل تامة، مابنخمّنش */ }
  return synMap;
}

/**
 * نفس المكوّن؟ بعد نفس التطبيع، وكمان لو الاتنين في نفس مجموعة المرادفات
 * أو بيرجعوا لنفس الاسم الإنجليزي في القاموس. مفيش احتواء جزئي: «لحمة مفرومة» مش «لحمة».
 */
// المطابقة بتتنادى آلاف المرات في البحث الواحد (٥٤٦ طبق × مكوناته × كلمات)، وكل نداء كان بيلف على
// القاموس كله. النتيجة ثابتة لكل كلمة، فبنحفظها: البحث رجع من ثواني لأقل من ثانية.
const canonCache = new Map();
function canonical(word) {
  const key = String(word == null ? '' : word);
  const hit = canonCache.get(key);
  if (hit !== undefined) return hit;
  const val = canonicalRaw(key);
  if (canonCache.size < 20000) canonCache.set(key, val);
  return val;
}
function canonicalRaw(word) {
  const n = normAr(word);
  if (!n) return '';
  const syn = synonyms();
  if (syn.has(n)) return 'g:' + syn.get(n);
  // إنجليزي → عربي (القاموس)، وبعدها نشوف العربي في المرادفات
  const ar = arName(n);
  if (ar) {
    const an = normAr(ar);
    if (syn.has(an)) return 'g:' + syn.get(an);
    return 'a:' + an;
  }
  const en = enName(n);
  if (en) return 'e:' + en;
  return 'a:' + n;
}


/** بحث حر عند المصدر (كلمة واحدة، لأن ده اللي المصدر بيفهمه). بيرجّع نتيجة موحّدة ومخزّنة */
export async function searchText(q, limit = 10) {
  const term = String(q || '').trim();
  if (!term) return { items: [], stale: false, at: null, unavailable: false };
  const key = 'q:' + normAr(term) + ':' + limit;
  return cached(key, async () => {
    const j = await getJson('/api/search?' + new URLSearchParams({ q: term, lang: 'ar', limit: String(limit) }).toString());
    return (j.items || []).map(norm);
  });
}

/** كلمات البحث بعد التطبيع، من غير «ال» في أول الكلمة */
const tokens = (s) => normAr(s).replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean).map((t) => t.replace(/^ال/, ''));

/** اسم الطبق فيه الكلمة؟ بالمرادفات وبالكلمة الكاملة، مش بالجزء العشوائي */
function nameHas(title, word) {
  const want = tokens(word);
  if (!want.length) return false;
  const have = tokens(title);
  return want.every((x) => have.some((t) => t === x || sameName(t, x) || (x.length > 3 && (t.startsWith(x) || x.startsWith(t)))));
}

/**
 * ترتيب نتايج «اقترح لي» على قد تغطية الوصفة للي هو كتبه، مش على عدد المكونات اللي اتقابلت.
 * «فراخ وبطاطس» معناه الاتنين: اللي فيه فراخ بس مش إجابة. لو مفيش حاجة فيها الاتنين،
 * بنعرض بس أعلى تغطية وصلها — مش أي حاجة فيها كلمة منهم — وبنقول إنها ناقصة.
 */
export function rankCoverage(rows, words, opts = {}) {
  const qs = (words || []).map((w) => String(w || '').trim()).filter(Boolean);
  // «الأساسي» هو اللي الطبق لازم يكون فيه (البروتين والخضار)، و«الزيادة» هي اللي بتتقدم معاه
  // (رز/مكرونة/عدس): وجودها بيرجّح الطبق، وغيابها مش سبب يخليه غلط — الرز مش مكوّن في الشوربة.
  const core = Array.isArray(opts.core) && opts.core.length ? opts.core.map((w) => String(w || '').trim()).filter(Boolean) : qs;
  const extra = Array.isArray(opts.extra) ? opts.extra.map((w) => String(w || '').trim()).filter(Boolean) : [];
  const scored = (rows || []).map((row) => {
    const list = (Array.isArray(row.ingredients) ? row.ingredients : []).filter(Boolean);
    const title = String(row.title || '');
    const inName = core.filter((w) => nameHas(title, w));
    const inIng = core.filter((w) => list.some((x) => sameName(x, w)));
    const got = list.filter((x) => qs.some((w) => sameName(x, w)));
    const covered = core.filter((w) => inName.includes(w) || inIng.includes(w));
    const extraGot = extra.filter((w) => nameHas(title, w) || list.some((x) => sameName(x, w)));
    return { ...row, got, have: got.length, total: list.length, nameHits: inName.length,
      covered: covered.length, coveredWords: covered, extra: extraGot.length,
      cov: core.length ? covered.length / core.length : 0, missingWords: core.filter((w) => !covered.includes(w)) };
  });
  const best = scored.reduce((m, x) => Math.max(m, x.covered), 0);
  const kept = scored.filter((x) => x.covered > 0 && (x.cov === 1 || x.covered === best));
  // الأساسي الأول، وبعده الزيادة (رز/مكرونة) كترجيح، وبعده إن الاسم فيه اللي طلبه
  kept.sort((a, b) => b.cov - a.cov || b.extra - a.extra || b.nameHits - a.nameHits || (a.tier ?? 0) - (b.tier ?? 0) || a.total - b.total);
  return { items: kept, best, coreTotal: core.length, partial: best > 0 && best < core.length };
}

export function sameName(a, b) {
  const x = canonical(a);
  const y = canonical(b);
  return !!x && x === y;
}

export function match(ingredients, have) {
  const haveList = (have || []).filter((x) => String(x || '').trim());
  const has = (name) => {
    if (!String(name || '').trim()) return false;
    // مطابقة بالمرادفات بس — مفيش احتواء: الوصفة تبان جاهزة وهي ناقصة أسوأ من مكوّن زيادة
    return haveList.some((h) => sameName(name, h));
  };
  const got = [];
  const missing = [];
  for (const ing of ingredients || []) {
    (has(ing.name) ? got : missing).push(ing.name);
  }
  return { have: got.length, total: (ingredients || []).length, got, missing };
}

/** الكاش: بيخزن النتيجة والوقت، ولو المصدر وقع بيرجّع القديم بعمره */
async function cached(key, load) {
  const hit = cache.get(key);
  if (hit && now() - hit.at < TTL_MS) return { items: hit.items, stale: false, at: hit.at, unavailable: false };
  try {
    const items = await load();
    cache.set(key, { items, at: now() });
    return { items, stale: false, at: now(), unavailable: false };
  } catch (e) {
    if (hit) return { items: hit.items, stale: true, at: hit.at, unavailable: false, reason: e.message };
    return { items: [], stale: false, at: null, unavailable: true, reason: e.message };
  }
}

export const clearCache = () => cache.clear();

/** طبق من غير أي بروتين حيواني؟ بنفحص المقادير كلها، وأي كلمة لحوم/فراخ/سمك بتخرّجه */
export const isVegetarian = (dish) => {
  if (!dish) return false;
  const text = [dish.title || '', ...(dish.ingredients || [])].join(' ');
  return !MEAT.some((w) => text.includes(w));
};
