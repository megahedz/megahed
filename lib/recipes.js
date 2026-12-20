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
const MEAT = [
  'لحم', 'لحمة', 'لحوم', 'دجاج', 'فراخ', 'سمك', 'جمبري', 'روبيان', 'سجق', 'بسطرمة', 'كبدة', 'مرقة دجاج', 'شوربة لحمة', 'تونة', 'سلمون', 'بلطي', 'بوري',
  'beef', 'lamb', 'mutton', 'veal', 'chicken', 'turkey', 'duck', 'fish', 'shrimp', 'prawn', 'sausage', 'bacon', 'ham', 'liver', 'stock', 'broth', 'tuna', 'salmon', 'sardine', 'anchovy', 'mince', 'minced',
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
const norm = (x) => ({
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
    const j = await getJson('/api/search?' + new URLSearchParams({ ingredient: have.join(','), lang: 'ar', limit: '8' }).toString());
    return (j.items || []).map(norm);
  });
}

/** وصفة كاملة: مقادير وخطوات ومصدر. لو المصدر مابنشرش الخطوات، بنقول كده بدل ما نألّف */
export async function one(id) {
  const j = await getJson(`/api/recipes/${encodeURIComponent(id)}?include=ingredients,steps,links`);
  const base = norm(j);
  // الشكل الحقيقي: ingredients = { items: [{ ingredient (بالإنجليزي), quantity, unit, amount_local }] }
  const ings = ((j.ingredients && j.ingredients.items) || []).map((x) => ({
    name: String(x.ingredient || ''),
    amount: String(x.amount_local || [x.quantity, x.unit].filter(Boolean).join(' ')).trim(),
  })).filter((x) => x.name);
  // الخطوات: المصدر بينشر ترتيب العمليات بس لبعض المجموعات، والنص نفسه مش منشور
  const published = !!(j.steps && j.steps.step_text_published);
  const steps = published ? ((j.steps.steps || []).map((x) => String(x.text || '')).filter(Boolean)) : [];
  const src = (j.links && j.links.source) || (j.steps && j.steps.source) || {};
  return {
    ...base,
    source: base.source !== 'Cookwala' ? base.source : String(src.name || 'Cookwala'),
    link: base.link || (typeof src.url === 'string' ? src.url : (src.url && (src.url.href || src.url['@id'])) || (j.steps && typeof j.steps.original === 'string' ? j.steps.original : '')),
    ingredients: ings,
    steps,
    has_steps: steps.length > 0,
    steps_note: published ? '' : 'نص الخطوات مش منشور من المصدر (بيسمح بحقائق منظمة بس). ترتيب العمليات موجود، والطريقة الكاملة في لينك المصدر.',
    // أسماء المكونات بتيجي من المصدر بالإنجليزي — بنعرضها زي ما هي وما بنترجمهاش من عندنا
    ingredients_lang: 'en',
  };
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
