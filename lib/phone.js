// أرقام الموبايل المصرية: شكل واحد بس، مهما كتبها إزاي.
// 01202009889 / +201202009889 / 00201202009889 / ٠١٢٠٢٠٠٩٨٨٩ / 0120 200 9889 — كلهم نفس الرقم.
const AR = '٠١٢٣٤٥٦٧٨٩', FA = '۰۱۲۳۴۵۶۷۸۹';
const toLatin = (s) => String(s || '').replace(/[٠-٩]/g, (d) => String(AR.indexOf(d))).replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)));

/**
 * بيرجّع الشكل الواحد (+201202009889) أو null لو ده مش رقم مصري.
 * الأرقام الأرضية بتتقبل كمان (02... و03...)، لأن البيت ممكن يستخدم رقم أرضي.
 */
export function normalisePhone(input) {
  let s = toLatin(input).replace(/[\s\-().]/g, '');
  if (!s) return null;
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+')) {
    if (s.startsWith('0')) s = '+20' + s.slice(1);          // 01202009889
    else if (s.startsWith('20')) s = '+' + s;                // 201202009889
    else if (/^1[0125]\d{8}$/.test(s)) s = '+20' + s;        // 1202009889 من غير الصفر
    else if (/^[23]\d{7,8}$/.test(s)) s = '+20' + s;         // أرضي: 23456789
    else return null;
  }
  const m = /^\+20(1[0125]\d{8}|[23]\d{7,8})$/.exec(s);
  return m ? s : null;
}

/** اللي بيتعرض على الشاشة: 01202009889 (الشكل اللي الناس بتعرفه) */
export function displayPhone(canonical) {
  const s = String(canonical || '');
  if (!s.startsWith('+20')) return s;
  return '0' + s.slice(3);
}

/** اللي بيتخزن ويتبعت: نفس الشكل الواحد */
export const isPhone = (v) => normalisePhone(v) !== null;

/** إيميل ولا رقم؟ ده اللي بيحدد إزاي ندور على الحساب */
export const looksLikePhone = (v) => /^[+\d٠-٩۰-۹][\d\s\-().٠-٩۰-۹]*$/.test(String(v || '').trim()) && normalisePhone(v) !== null;
