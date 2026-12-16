// مواقيت الصلاة لإسكندرية، محسوبة هنا: من غير إنترنت ومن غير أي مكتبة، زي lib/solar.js.
// الطريقة: الهيئة المصرية العامة للمساحة (الفجر 19.5°، العشاء 17.5°، العصر ظل المثل)، وهي نفس
// الطريقة اللي تقويمات الموبايل في مصر ماشية عليها. الحساب هنا هو المصدر الوحيد للشروق والمغرب
// في البرنامج كله: الأذكار بتاخد منهم (lib/solar.js)، فمافيش «مغرب» مختلف في شاشتين.
// وكل وقت صلاة يبدأ بيزيد دقيقة احتياطًا، عشان البرنامج مايقولش «دخل الوقت» قبل ما يدخل فعلًا.

const rad = Math.PI / 180;
const sin = (d) => Math.sin(d * rad);
const cos = (d) => Math.cos(d * rad);
const tan = (d) => Math.tan(d * rad);
const asin = (x) => Math.asin(x) / rad;
const acos = (x) => Math.acos(x) / rad;
const atan = (x) => Math.atan(x) / rad;
const norm = (d) => ((d % 360) + 360) % 360;

const TZ = 'Africa/Cairo';
const START_SAFETY_MIN = 1;   // وقت الصلاة يبدأ بعد الدقيقة اللي بيقولها التقويم، مش قبلها

// إسكندرية، اللي البيت كله فيه
export const ALEX = { lat: 31.2001, lon: 29.9187 };

const FAJR_ANGLE = 19.5;
const ISHA_ANGLE = 17.5;

// ميل الشمس في لحظة معينة (بالساعة اليوليانية). معادلات solar.js نفسها.
function declinationAt(jd, lon) {
  const n = jd - 2451545 + 0.0008;
  const jStar = n - lon / 360;
  const M = norm(357.5291 + 0.98560028 * jStar);
  const C = 1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M);
  const lambda = norm(M + C + 180 + 102.9372);
  return asin(sin(lambda) * sin(23.44));
}

// شمس اليوم: لحظة الزوال بالساعة اليوليانية، وميل الشمس وقت الزوال
function sunOfDay(dateISO, lon) {
  const [y, m, d] = String(dateISO).split('-').map(Number);
  const julian0 = Math.floor(Date.UTC(y, m - 1, d) / 86400000) + 2440588;
  const n = julian0 - 2451545 + 0.0008;
  const jStar = n - lon / 360;
  const M = norm(357.5291 + 0.98560028 * jStar);
  const C = 1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M);
  const lambda = norm(M + C + 180 + 102.9372);
  const jTransit = 2451545 + jStar + 0.0053 * sin(M) - 0.0069 * sin(2 * lambda);
  return { jTransit, dec: asin(sin(lambda) * sin(23.44)) };
}

// زاوية الساعة لارتفاع معين تحت/فوق الأفق؛ null لو الشمس ما بتوصلش الارتفاع ده (مش بيحصل هنا)
function hourAngle(altitude, lat, dec) {
  const c = (sin(altitude) - sin(lat) * sin(dec)) / (cos(lat) * cos(dec));
  if (c > 1 || c < -1) return null;
  return acos(c);
}

const toDate = (j) => new Date((j - 2440587.5) * 86400000);
const clock = (date, extraMin) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })
  .format(new Date(date.getTime() + extraMin * 60000));

// { fajr, sunrise, dhuhr, asr, maghrib, isha } كـ "HH:MM" بتوقيت القاهرة
export function prayerTimes(dateISO, place = ALEX) {
  const { jTransit, dec } = sunOfDay(dateISO, place.lon);
  // الميل بيتغير خلال اليوم، ووقت العصر بالذات حساس ليه. خطوة تصحيح واحدة بترجّع الفرق
  // لتقويم الهيئة لدقيقة، بدل ما نحسبه على ميل الزوال ونسيبه.
  const at = (altitudeOf, sign, extra = START_SAFETY_MIN) => {
    let decNow = dec; let jd = jTransit;
    for (let i = 0; i < 2; i++) {
      const h = hourAngle(altitudeOf(decNow), place.lat, decNow);
      if (h == null) return null;
      jd = jTransit + (sign * h) / 360;
      decNow = declinationAt(jd, place.lon);
    }
    return clock(toDate(jd), extra);
  };
  // العصر: طول الظل مثل الشيء (مذهب الجمهور). الارتفاع = ظل عكسي لـ (١ + ظل فرق العرض والميل)
  const asrAltitude = (d) => atan(1 / (1 + tan(Math.abs(place.lat - d))));
  return {
    fajr: at(() => -FAJR_ANGLE, -1),
    sunrise: at(() => -0.833, -1, 0),           // الشروق حدّ نهاية الفجر، مش وقت صلاة تبدأ
    dhuhr: clock(toDate(jTransit), START_SAFETY_MIN),
    asr: at(asrAltitude, 1),
    maghrib: at(() => -0.833, 1),
    isha: at(() => -ISHA_ANGLE, 1),
  };
}

// الصلوات الخمس بالترتيب، اللي بيتبني عليها التنبيه وكارت «الصلاة الجاية»
export const PRAYERS = [
  ['fajr', 'الفجر'],
  ['dhuhr', 'الظهر'],
  ['asr', 'العصر'],
  ['maghrib', 'المغرب'],
  ['isha', 'العشاء'],
];
export const PRAYER_AR = Object.fromEntries(PRAYERS);
export const SUNRISE_AR = 'الشروق';

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// الصلاة الجاية من دلوقتي. بعد العشاء بتبقى فجر بكرة، ومعاها اسم اليوم عشان الشاشة تقوله.
export function nextPrayer(nowHHMM, todayISO, place = ALEX) {
  const today = prayerTimes(todayISO, place);
  for (const [key, name] of PRAYERS) {
    if (minutes(today[key]) > minutes(nowHHMM)) return { key, name, at: today[key], day: 'today', in_minutes: minutes(today[key]) - minutes(nowHHMM) };
  }
  const [y, m, d] = todayISO.split('-').map(Number);
  const tomorrowISO = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  const tomorrow = prayerTimes(tomorrowISO, place);
  return { key: 'fajr', name: 'الفجر', at: tomorrow.fajr, day: 'tomorrow', in_minutes: 24 * 60 - minutes(nowHHMM) + minutes(tomorrow.fajr) };
}

// كل حاجة الشاشة والتنبيه محتاجينها ليوم واحد، في مكان واحد
export function prayerDay(nowHHMM, dateISO, place = ALEX) {
  const times = prayerTimes(dateISO, place);
  return { date: dateISO, times, next: nextPrayer(nowHHMM, dateISO, place), list: PRAYERS.map(([key, name]) => ({ key, name, at: times[key] })) };
}
