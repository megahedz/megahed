// مكتبة الأطباق اللي بتيجي مع البرنامج.
// المصدر: نفس مصدر الوصفات (Cookwala). الملف data/dish-library.json بيتولّد بـscripts/seed-library.mjs
// من وصفات حقيقية: عنوان، مقادير مترجمة، وقت، مصدر، ترخيص، ولينك (فيديو أو صفحة الوصفة).
// مفيش طبق هنا مكتوب من عندنا، ومفيش مقادير مخمّنة: اللي مش لاقي له وصفة حقيقية مش موجود.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.DISH_LIBRARY || path.join(HERE, '..', 'data', 'dish-library.json');

export function libraryFile() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return []; }
}

const VIDEO = /(youtube\.com|youtu\.be|vimeo\.com|facebook\.com\/.*video|dailymotion\.com)/i;
export const isVideo = (url) => VIDEO.test(String(url || ''));

/** تحميل المكتبة في الداتابيز عند الإقلاع: upsert بالمصدر، ومابيمسحش حاجة */
export async function seedLibrary(q) {
  const list = libraryFile();
  if (!Array.isArray(list) || !list.length) return { seeded: 0 };
  let n = 0;
  for (const d of list) {
    if (!d || !d.id || !d.title || !Array.isArray(d.ingredients) || !d.ingredients.length) continue;
    await q(
      `INSERT INTO dish_library (source_id,title,ingredients,amounts,minutes,servings,source,licence,url,video,tier)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (source_id) DO UPDATE SET title=$2, ingredients=$3, amounts=$4::jsonb, minutes=$5,
         servings=$6, source=$7, licence=$8, url=$9, video=$10, tier=$11`,
      String(d.id), String(d.title).slice(0, 160), d.ingredients, JSON.stringify(d.amounts || []),
      d.minutes || null, d.servings || null, String(d.source || '').slice(0, 80),
      String(d.licence || '').slice(0, 120), String(d.url || '').slice(0, 400), !!isVideo(d.url), Number(d.tier) || 0,
    );
    n++;
  }
  // اللي بيتشال من الملف (اسم غلط اتصلّح أو طبق اتشال) بيتشال من الداتابيز كمان،
  // وإلا المكتبة في البرنامج تفضل فيها نسخة قديمة للأبد
  const keep = list.map((d) => String(d.id));
  // اللي هو اختاره من النت (source_id بيبدأ بـweb:) مش جزء من الملف، فالتنضيف مابيمسحهوش
  const gone = await q("DELETE FROM dish_library WHERE NOT (source_id = ANY($1::text[])) AND source_id NOT LIKE 'web:%'", [keep]);
  return { seeded: n, removed: gone.rowCount || 0 };
}
