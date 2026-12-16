// تقويم الالتزامات الضريبية: قواعد بتواريخها وأسانيدها، والحساب منها هنا من غير إنترنت.
// كل قاعدة ليها مصدر مكتوب معاها، والقاعدة اللي ملهاش مصدر ما بتتحطش. التواريخ دي مواعيد
// قانونية عامة، والشغل الفعلي ممكن يكون قبليها بمدة (المراجعة الداخلية، التوقيع، البوابة)،
// فالتنبيه بييجي قبل الميعاد بعدد أيام هو بيحدده.
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const QUARTER_AR = ['الأول', 'التاني', 'التالت', 'الرابع'];

const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();      // m بالعدّ العادي 1..12
const monthOf = (iso) => ({ y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)) });
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
function addMonths({ y, m }, n) {
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1 };
}
const endOfMonth = ({ y, m }) => iso(y, m, lastDay(y, m));

// المصادر: كلها صفحات مصلحة الضرائب المصرية أو نصوص القانون نفسه
const SRC = {
  vat: { title: 'مصلحة الضرائب: مهلة إقرار القيمة المضافة خلال الشهر التالي', url: 'https://eta.gov.eg/ar/news/aqrybt-ly-alqymt-almdaft-yqdm-shhryana-ly-nmwdhj-rqm10' },
  vatLaw: { title: 'قانون القيمة المضافة ٤٨ لسنة ٢٠١٨، مادة ٣٦', url: 'http://madar.tax/vat/law/article/36' },
  law14: { title: 'قانون الضريبة على الدخل ٩١ لسنة ٢٠٠٥، مادة ١٤ (توريد المحجوز)', url: 'https://wipolex-res.wipo.int/edocs/lexdocs/laws/ar/eg/eg077ar.html' },
  law15: { title: 'قانون الضريبة على الدخل ٩١ لسنة ٢٠٠٥، مادة ١٥ (الإقرار الربع سنوي)', url: 'https://wipolex-res.wipo.int/edocs/lexdocs/laws/ar/eg/eg077ar.html' },
  quarterly: { title: 'مصلحة الضرائب: آخر أبريل لآخر موعد لنموذج ٤ ونموذج ٤١', url: 'https://eta.gov.eg/ar/news/aqrar-drybt-almrtbat-alrb-snwy-wnmwdhj-41-khsm-wthsyl' },
  settle: { title: 'مصلحة الضرائب: التسوية السنوية لضريبة المرتبات آخر يناير', url: 'https://eta.gov.eg/ar/news/tqdym-aqrar-dryby-altswyt-alsnwyt-alnhayyt-ldrybt-almrtbat-wdhlk-fy-mwd-aqsah-nhayt-shhr-ynayr' },
  annual: { title: 'مصلحة الضرائب: ٣٠ أبريل آخر موعد لإقرارات الأشخاص الاعتبارية', url: 'https://eta.gov.eg/ar/news/alkhmys-30-abryl-2026-akhr-mwd-ltqdym-alaqrarat-aldrybyt-llashkhas-alatbaryt-alshrkat-n-am' },
};

// القواعد: الفترة اللي بيحسب عليها، وإزاي التاريخ بيتحسب، والتنبيه الافتراضي قبلها بكام يوم
export const RULES = [
  {
    key: 'vat', title: 'إقرار ضريبة القيمة المضافة (نموذج 10)',
    short: 'القيمة المضافة', every: 'month', lead: 5,
    basis: 'آخر يوم في الشهر اللي بعد الفترة الضريبية، والسداد معاه',
    sources: [SRC.vat, SRC.vatLaw],
    due: (p) => endOfMonth(addMonths(p, 1)),
    periodLabel: (p) => `${MONTHS_AR[p.m - 1]} ${p.y}`,
  },
  {
    key: 'deposit', title: 'توريد المخصوم: مرتبات وخصم وإضافة',
    short: 'المخصوم الشهري', every: 'month', lead: 3,
    basis: 'خلال أول ١٥ يوم من الشهر اللي بعده',
    sources: [SRC.law14],
    due: (p) => { const n = addMonths(p, 1); return iso(n.y, n.m, 15); },
    periodLabel: (p) => `${MONTHS_AR[p.m - 1]} ${p.y}`,
  },
  {
    key: 'f4', title: 'إقرار المرتبات الربع سنوي (نموذج 4)',
    short: 'نموذج 4', every: 'quarter', lead: 7,
    basis: 'آخر يوم في الشهر اللي بعد نهاية الربع',
    sources: [SRC.quarterly, SRC.law15],
    due: (p) => endOfMonth(addMonths(p, 1)),
    periodLabel: (p) => `الربع ${QUARTER_AR[Math.floor((p.m - 1) / 3)]} ${p.y}`,
  },
  {
    key: 'f41', title: 'نموذج 41 خصم وتحصيل',
    short: 'نموذج 41', every: 'quarter', lead: 7,
    basis: 'آخر يوم في الشهر اللي بعد نهاية الربع',
    sources: [SRC.quarterly, SRC.law15],
    due: (p) => endOfMonth(addMonths(p, 1)),
    periodLabel: (p) => `الربع ${QUARTER_AR[Math.floor((p.m - 1) / 3)]} ${p.y}`,
  },
  {
    key: 'payroll-annual', title: 'التسوية السنوية لضريبة المرتبات',
    short: 'تسوية المرتبات', every: 'year', lead: 14,
    basis: 'آخر يناير، عن السنة اللي قبلها',
    sources: [SRC.settle],
    due: (p) => iso(p.y, 1, 31),
    periodLabel: (p) => `سنة ${p.y - 1}`,
  },
  {
    key: 'cit-annual', title: 'الإقرار السنوي لضريبة الدخل (الأشخاص الاعتبارية)',
    short: 'الإقرار السنوي', every: 'year', lead: 21,
    basis: '٣٠ أبريل، عن السنة اللي قبلها (السنة المالية الميلادية)',
    sources: [SRC.annual],
    due: (p) => iso(p.y, 4, 30),
    periodLabel: (p) => `سنة ${p.y - 1}`,
  },
];

export const RULE_KEYS = RULES.map((r) => r.key);
export const ruleByKey = (key) => RULES.find((r) => r.key === key) || null;

// كل الاستحقاقات اللي تاريخها بين اليومين، مرتبة بالميعاد
export function occurrences(fromISO, toISO) {
  const from = monthOf(fromISO), to = monthOf(toISO);
  const out = [];
  const push = (rule, period, periodLabel) => {
    const due = rule.due(period);
    if (due < fromISO || due > toISO) return;
    out.push({ key: rule.key, title: rule.title, short: rule.short, due, period: periodLabel, basis: rule.basis, lead: rule.lead, sources: rule.sources });
  };
  // شهور: نبدأ شهر قبل بداية الشباك عشان استحقاق الشهر ده ممكن يقع جوّه الشباك
  for (let i = -1; ; i++) {
    const p = addMonths(from, i);
    if (iso(p.y, p.m, 1) > toISO) break;
    for (const rule of RULES.filter((r) => r.every === 'month')) push(rule, p, rule.periodLabel(p));
    if ([3, 6, 9, 12].includes(p.m)) for (const rule of RULES.filter((r) => r.every === 'quarter')) push(rule, p, rule.periodLabel(p));
  }
  for (let y = from.y - 1; y <= to.y + 1; y++) {
    for (const rule of RULES.filter((r) => r.every === 'year')) push(rule, { y, m: 1 }, rule.periodLabel({ y, m: 1 }));
  }
  return out.sort((a, b) => (a.due === b.due ? a.key.localeCompare(b.key) : a.due.localeCompare(b.due)));
}

// الفرق بالأيام بين تاريخين (YYYY-MM-DD)، موجب يعني لسه جاي
export function daysBetween(fromISO, toISO) {
  const d = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((d(toISO) - d(fromISO)) / 86400000);
}

// «باقي ٥ أيام» / «النهارده» / «فات يومين»
export function dueLine(days) {
  if (days === 0) return 'النهارده';
  if (days === 1) return 'بكرة';
  if (days === 2) return 'بعد بكرة';
  if (days > 2) return `باقي ${days} يوم`;
  if (days === -1) return 'فات يوم';
  return `فات ${-days} يوم`;
}
