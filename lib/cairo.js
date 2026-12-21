// وقت القاهرة → لحظة حقيقية بالميلي ثانية، من غير افتراض +٢.
// مصر رجّعت التوقيت الصيفي سنة ٢٠٢٣ (آخر أبريل → آخر أكتوبر)، فالفرق بيتغيّر خلال السنة.
// الطريقة: بنبني تخمين على UTC، وبعدين نقيس الساعة اللي القاهرة بتقولها للحظة دي ونصحّح الفرق —
// فلو أندرويد/نود عارفين التوقيت الصيفي، إحنا كمان بنعرفه، ولو التوقيت اتغيّر تاني الحساب بيمشي وراه.

const TZ = 'Africa/Cairo';

const hhmm = (d = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const minutes = (t) => Number(String(t).slice(0, 2)) * 60 + Number(String(t).slice(3, 5));

/** لحظة (يوم + ساعة:دقيقة بتوقيت القاهرة) كـ epoch ms */
export function cairoMs(dayISO, hhmmStr) {
  const guess = Date.parse(`${dayISO}T${hhmmStr}:00Z`);
  if (!Number.isFinite(guess)) return null;
  const diff = minutes(hhmmStr) - minutes(hhmm(new Date(guess)));
  return guess + diff * 60e3;
}
