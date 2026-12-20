// التلاجة: اللي عنده في البيت بالنوع والكمية، وقوايم الخضار والطبق الآخر اللي الشاشة بتعرضها.
// الاقتراح بيتبني من اللي عنده فعلًا، مش من نص مكتوب.
import { sameName, normAr } from './recipes.js';

/** الأقسام اللي الشاشة بتعرضها: قايمة أول، وتحت كل قسم قايمته */
export const CATEGORIES = [
  { key: 'protein', label: 'بروتين' },
  { key: 'veg_cook', label: 'خضار طبيخ' },
  { key: 'veg_salad', label: 'خضار سلطة' },
  { key: 'carb', label: 'نشويات' },
  { key: 'legume', label: 'بقوليات' },
  { key: 'ready', label: 'أرديحي' },
];

/** خضار الطبيخ: اللي بيتطبخ ويتحط في الحلة */
export const VEG_COOK = [
  'طماطم', 'بصل', 'كوسة', 'باذنجان', 'فاصوليا خضراء', 'بسلة', 'جزر', 'بامية', 'ملوخية', 'سبانخ', 'سلق',
  'بطاطس', 'فلفل أخضر', 'فلفل ألوان', 'قرنبيط', 'بروكلي', 'مشروم', 'قلقاس', 'كرنب', 'كرنبيت', 'لفت', 'شمندر',
];
/** خضار السلطة: اللي بيتقطع ويتحط في طبق جنب */
export const VEG_SALAD = [
  'خيار', 'طماطم', 'خس', 'جرجير', 'فجل', 'بصل أخضر', 'فلفل أخضر', 'ذرة', 'كرفس', 'بقدونس', 'كزبرة', 'شبت',
  'ثوم', 'كراث', 'ورق عنب', 'زيتون', 'ليمون',
];
/** النشويات */
export const CARBS = ['رز', 'مكرونة', 'شعرية', 'برغل', 'فريك', 'كسكسي', 'بطاطس محمرة', 'عيش'];
/** البقوليات */
export const LEGUMES = ['عدس أصفر', 'عدس بني', 'فاصوليا ناشفة', 'لوبيا', 'حمص', 'فول', 'ترمس', 'بصارة'];

/** قايمة واحدة مسطّحة للخضار (بتستعمل في الفحص وفي الشاشة القديمة) */
export const VEGETABLES = [...new Set([...VEG_COOK, ...VEG_SALAD])];
export const UNITS = ['كيلو', 'فرخة', 'حبة', 'جرام', 'لتر', 'علبة', 'كيس'];

/** الكلمات اللي بننادي بيها المكتبة: البروتين + الخضار + النشويات اللي اختارها */
export const buildWords = (protein, veg, carbs) =>
  [protein, ...String(veg || '').split(/\s+/), ...(Array.isArray(carbs) ? carbs : [])].map((x) => String(x || '').trim()).filter(Boolean);

/** الاسم بعد التطبيع للمقارنة بين اللي عنده واللي في المكتبة */
export const fridgeKey = (s) => String(s || '').trim();

// ---------- الخصم من التلاجة لما الوجبة تتحفظ ----------
// القاعدة: بنخصم بنفس الوحدة اللي هو كتبها. لو الوصفة مكتوبة بوحدة تتحوّل للوحدة بتاعته، بنحوّلها
// (كجم→كيلو، جم→جرام، لتر→لتر). لو مكتوبة رقم من غير وحدة والوحدة بتاعته بالعدد، بناخد الرقم.
// ولو الحالتين مش واضحين، بنخصم ١ من وحدته وبنقول ده بالنص — مفيش تخمين ساكت.
const WEIGHT = { كيلو: 1, كجم: 1, كيلوجرام: 1, ك: 1, جرام: 0.001, جم: 0.001, غرام: 0.001, غ: 0.001 };
const VOLUME = { لتر: 1, لترات: 1, مل: 0.001, مللي: 0.001 };
const COUNTABLE = new Set(['فرخة', 'فرخات', 'حبة', 'حبات', 'عدد', 'علبة', 'علب', 'كيس', 'أكياس', 'رغيف', 'رغفان', 'قطعة', 'قطع']);
const num = (v) => {
  const t = String(v == null ? '' : v).trim();
  if (!t) return null;
  const frac = /^(\d+)\s*\/\s*(\d+)$/.exec(t);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const n = Number(t.replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};
/** كمية الوصفة لمكوّن معيّن: رقم + وحدة (لو مكتوبة) */
function recipeAmount(dish, name) {
  const amounts = Array.isArray(dish.amounts) ? dish.amounts : [];
  const hit = amounts.find((a) => a && a.name && sameName(a.name, name));
  if (!hit) return { qty: null, unit: '' };
  const text = String(hit.amount || '').trim();
  const m = /^([\d./\s]+)\s*(\S+)?$/.exec(text);
  if (!m) return { qty: null, unit: '' };
  return { qty: num(m[1]), unit: String(m[2] || '').trim() };
}
// «فراخ» اللي في التلاجة بتتحسب في «صدور فراخ»: اسمه كله موجود كلمة كلمة جوه اسم المكوّن
const words = (s) => normAr(s).split(/\s+/).filter(Boolean).map((t) => t.replace(/^ال/, ''));
const nameInIngredient = (ingredient, name) => {
  const want = words(name);
  if (!want.length) return false;
  const have = words(ingredient);
  return want.every((w) => have.some((t) => t === w || sameName(t, w) || (w.length > 3 && (t.startsWith(w) || w.startsWith(t)))));
};
/** الوصفة فيها المكوّن ده؟ بالاسم، أو بالمرادفات، أو الاسم جوه اسم المكوّن */
const dishHas = (dish, name) => (dish.ingredients || []).some((x) => String(x || '').trim() && (sameName(x, name) || nameInIngredient(x, name)));

/**
 * اللي هيتخصم من التلاجة لو الوجبة دي اتحفظت.
 * بيرجّع { takes: [{id,name,take,unit,left,why}], notes: [نص يتقال له] } — والأخير لللي مش واضح.
 */
export function planUse(items, dish) {
  const takes = []; const notes = [];
  for (const it of items || []) {
    if (!dishHas(dish, it.name)) continue;
    const amt = recipeAmount(dish, it.name);
    const unit = String(it.unit || '').trim();
    const qty = Number(it.qty) || 0;
    let take = null; let why = '';
    const au = amt.unit;
    if (amt.qty != null && au) {
      if (WEIGHT[au] && WEIGHT[unit]) take = amt.qty * WEIGHT[au] / WEIGHT[unit];
      else if (VOLUME[au] && VOLUME[unit]) take = amt.qty * VOLUME[au] / VOLUME[unit];
      else if (COUNTABLE.has(unit) && (/^(pcs|piece|pieces|حبة|حبات|عدد)$/i.test(au) || COUNTABLE.has(au))) take = amt.qty;
    }
    if (take == null && amt.qty != null && COUNTABLE.has(unit) && !au) take = amt.qty;   // رقم من غير وحدة + وحدة بالعدد
    if (take == null || !(take > 0)) {
      take = 1;
      why = `الوصفة مش مكتوبة بنفس وحدة «${it.name}»، فخصمت ١ ${unit}`;
    }
    take = Math.round(take * 100) / 100;
    const left = Math.max(0, Math.round((qty - take) * 100) / 100);
    takes.push({ id: it.id, name: it.name, take: Math.min(take, qty), unit, left, why });
    if (why) notes.push(why);
    if (left === 0) notes.push(`«${it.name}» خلص من التلاجة`);
  }
  return { takes, notes };
}

/** البروتينات الشايعة: بتتعرض في القايمة حتى لو مش في التلاجة، عشان يقدر يخطط ويضيفها */
export const PROTEINS = ['فراخ', 'لحمة', 'بانيه', 'سمك', 'كبدة', 'سجق', 'جمبري', 'بوفتيك', 'لحمة مفرومة', 'ديك رومي'];
