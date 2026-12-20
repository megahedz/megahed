// تنضيف أسماء مكتبة الأطباق: اسم عربي واحد نضيف لكل طبق.
//  ١. اللاتيني الملزوق في آخر الاسم بيتشال («دجاج مقلي مقرمش-Crispy Fried Chicken» ← «دجاج مقلي مقرمش»).
//  ٢. الأقواس اللي مش جزء من الاسم بتتشال («أم علي (بودينغ الخبز المصري بالكرواسون)» ← «أم علي»).
//  ٣. عناوين المقالات اللي فيها أكتر من طبق (وصفات قلاية فيليبس، «سادل… رولات الكيمتشي…») بتتشال،
//     لأنها مش طبق واحد. والعنوان اللي بيفضل قصير أوي أو فاضي بيتشال.
//  ٤. الأطباق الأجنبية اللي اسمها مش مصري بتفضل في المكتبة بس بتنزل آخر الترتيب (tier 2).
// الملف بيعدّل data/dish-library.json في مكانه، وبيطبع الأرقام.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(HERE, '..', 'data', 'dish-library.json');

const FOREIGN = /(كيمتشي|سادل|تارتليت|باشن فروت|غواساكاكا|بولفورونيس|فيمتو|أدوبو|تشيتشارون|بريوش|بروسكيتا|ريزوتو|بانيه|كرواسون|موس|جاتو|بان كيك|وافل|براوني|دونات|تشيز كيك|بيتزا|لازانيا|سوشي|تاكو|كاري|كوسكوس|كسكس)/;

const latinTail = (t) => t.replace(/\s*[-–—]\s*[A-Za-z][A-Za-z0-9 '&.,!-]*\s*$/, '');
const parens = (t) => t.replace(/\s*\([^)]*\)/g, ' ');
const tidy = (t) => t.replace(/\u0640/g, '').replace(/\s+/g, ' ').replace(/\s*[،,]\s*$/,'').trim();

// عنوان فيه أكتر من طبق: مقالة وصفات مش طبخة واحدة
const multi = (t) => /(ثنائي الطبق|باستخدام قلاية|مع خاصية البخار)/.test(t);
// الاسم الطويل بيتقصّر على الطبق الأساسي (قبل أول «،» أو « مع ») بدل ما يتشال
const core = (t) => {
  if (t.length <= 48) return t;
  const cut = t.split(/،|,/)[0].trim();
  if (cut.length >= 10) return cut;
  const m = t.split(/\s+مع\s+/)[0].trim();
  return m.length >= 10 ? m : t;
};

// أسماء مش متأكد منها ومش عارف أتحقق من صفحة المصدر (كتب مش متاحة أونلاين) — بتتشال
// وبنسجلها في التقرير بدل ما تخمّن اسم أحسن.
const EXCLUDE = new Map([
  ['ec-185', '«طاجن حوصلات بالخضار» — الاسم في الكتاب مش واضح ومش قادر أتحقق من صفحة ٨٤'],
]);

const list = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const seen = new Set();
const out = [];
const report = { total: list.length, latin: 0, parens: 0, dropped: [], foreign: 0, dup: 0, renamed: 0 };

for (const d of list) {
  const before = d.title;
  if (EXCLUDE.has(d.id)) { report.dropped.push({ id: d.id, was: before, why: EXCLUDE.get(d.id) }); continue; }
  let t = tidy(parens(latinTail(before)));
  const changed = t !== before;
  if (changed) { if (/[A-Za-z]/.test(before)) report.latin++; if (/[()]/.test(before)) report.parens++; }
  t = core(t);
  if (!t || t.length < 3 || multi(t)) { report.dropped.push({ id: d.id, was: before, why: !t || t.length < 3 ? 'اسم فاضي/قصير' : 'أكتر من طبق في عنوان واحد' }); continue; }
  if (seen.has(t)) { report.dup++; continue; }
  seen.add(t);
  const foreign = FOREIGN.test(t);
  if (foreign) report.foreign++;
  if (changed) report.renamed++;
  out.push({ ...d, title: t, tier: foreign ? 2 : (d.tier || 0) });
}

fs.writeFileSync(FILE, JSON.stringify(out, null, 1) + '\n', 'utf8');
console.log(JSON.stringify({
  before: report.total, after: out.length,
  renamed: report.renamed, latin_fixed: report.latin, parens_fixed: report.parens,
  duplicates: report.dup, foreign_lowered: report.foreign,
  dropped: report.dropped,
}, null, 1));
