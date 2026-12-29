// مواقيت الصلاة لإسكندرية، محسوبة هنا: من غير إنترنت ومن غير أي مكتبة، زي lib/solar.js.
// الطريقة: الهيئة المصرية العامة للمساحة (الفجر 19.5°، العشاء 17.5°، العصر ظل المثل)، وهي نفس
// الطريقة اللي تقويمات الموبايل في مصر ماشية عليها. الحساب هنا هو المصدر الوحيد للشروق والمغرب
// في البرنامج كله: الأذكار بتاخد منهم (lib/solar.js)، فمافيش «مغرب» مختلف في شاشتين.

const rad = Math.PI / 180;
const sin = (d) => Math.sin(d * rad);
const cos = (d) => Math.cos(d * rad);
const tan = (d) => Math.tan(d * rad);
const asin = (x) => Math.asin(x) / rad;
const acos = (x) => Math.acos(x) / rad;
const atan = (x) => Math.atan(x) / rad;
const norm = (d) => ((d % 360) + 360) % 360;

const TZ = 'Africa/Cairo';

// إسكندرية، اللي البيت كله فيه
export const ALEX = { lat: 31.2001, lon: 29.9187 };

const FAJR_ANGLE = 19.5;
const ISHA_ANGLE = 17.5;

// ---- الحساب: معادلات Meeus اللي بتستخدمها NOAA (نفس اللي astral وGoogle ماشيين عليه) ----
// قبل كده كان فيه هامش دقيقة «احتياطي» (START_SAFETY_MIN) فوق كل وقت، والمواقيت كانت متأخرة
// دقيقتين عن الهيئة المصرية. الهامش اتشال، والحساب نفسه بقى بالمعادلات الكاملة (معادلة الزمن
// والانحراف بالميل الحقيقي)، فالمواقيت بقت تطابق الهيئة لدقيقة.
const J2000 = 2451545.0;
const jdOfDay = (y, m, d) => Date.UTC(y, m - 1, d) / 86400000 + 2440587.5;
const century = (jd) => (jd - J2000) / 36525;
const L0 = (c) => norm(280.46646 + c * (36000.76983 + 0.0003032 * c));
const meanAnomaly = (c) => 357.52911 + c * (35999.05029 - 0.0001537 * c);
const eccEarth = (c) => 0.016708634 - c * (0.000042037 + 0.0000001267 * c);
const eqCenter = (c) => {
  const m = meanAnomaly(c);
  return sin(m) * (1.914602 - c * (0.004817 + 0.000014 * c)) + sin(2 * m) * (0.019993 - 0.000101 * c) + sin(3 * m) * 0.000289;
};
const appLong = (c) => L0(c) + eqCenter(c) - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * c);
const obliquity = (c) => {
  const sec = 21.448 - c * (46.815 + c * (0.00059 - c * 0.001813));
  return 23 + (26 + sec / 60) / 60 + 0.00256 * cos(125.04 - 1934.136 * c);
};
const declAt = (c) => asin(sin(obliquity(c)) * sin(appLong(c)));
// معادلة الزمن بالدقايق: سالبة معناها الشمس متأخرة عن الساعة (الظهر بييجي بعد ١٢:٠٠)
function eqOfTime(c) {
  const l = L0(c), e = eccEarth(c), m = meanAnomaly(c), y = Math.pow(tan(obliquity(c) / 2), 2);
  const e0 = y * sin(2 * l) - 2 * e * sin(m) + 4 * e * y * sin(m) * cos(2 * l) - 0.5 * y * y * sin(4 * l) - 1.25 * e * e * sin(2 * m);
  return (e0 / rad) * 4;   // e0 بالراديان، والدرجة ٤ دقايق
}
// الدقايق من ٠٠:٠٠ UT لوقت صلاة بارتفاع معين (zenith بالدرجات)، الصبح أو بعد الضهر
function eventUTC(y, m, d, zenith, rising, place) {
  const jd0 = jdOfDay(y, m, d);
  let adjust = 0, minutes = 0;
  for (let i = 0; i < 2; i++) {
    const c = century(jd0 + adjust);
    let h = acos((cos(zenith) - sin(place.lat) * sin(declAt(c))) / (cos(place.lat) * cos(declAt(c))));
    if (!rising) h = -h;
    const delta = -place.lon - h;
    let off = delta * 4 - eqOfTime(c);
    if (off < -720) off += 1440;
    minutes = 720 + off;
    adjust = minutes / 1440;
  }
  return minutes;
}
const roundMinute = (ms) => new Date(ms + 30000);   // أقرب دقيقة، زي ما التقويمات بتعرضها
const fromMinutes = (dateISO, minutes) => {
  const [y, m, d] = String(dateISO).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + minutes * 60000);
};
const clock = (date) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(roundMinute(date.getTime()));

// { fajr, sunrise, dhuhr, asr, maghrib, isha } كـ "HH:MM" بتوقيت القاهرة
export function prayerTimes(dateISO, place = ALEX) {
  const [y, m, d] = String(dateISO).split('-').map(Number);
  const c = century(jdOfDay(y, m, d) + 0.5);
  // العصر: طول الظل مثل الشيء (مذهب الجمهور) — الارتفاع وقت الزوال
  const asrAltitude = 90 - atan(1 / (1 + tan(Math.abs(place.lat - declAt(c)))));
  const dhuhrMin = 720 - place.lon * 4 - eqOfTime(c);
  return {
    fajr: clock(fromMinutes(dateISO, eventUTC(y, m, d, 90 + FAJR_ANGLE, true, place))),
    sunrise: clock(fromMinutes(dateISO, eventUTC(y, m, d, 90.833, true, place))),
    dhuhr: clock(fromMinutes(dateISO, dhuhrMin)),
    asr: clock(fromMinutes(dateISO, eventUTC(y, m, d, asrAltitude, false, place))),
    maghrib: clock(fromMinutes(dateISO, eventUTC(y, m, d, 90.833, false, place))),
    isha: clock(fromMinutes(dateISO, eventUTC(y, m, d, 90 + ISHA_ANGLE, false, place))),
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
