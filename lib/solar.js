// Sunrise and sunset for a place and a day, from the standard sunrise equation.
// No network, no dependency: the same numbers a prayer calendar uses for Shuruq and Maghrib.
import { ALEX, prayerTimes } from './prayer.js';

const rad = Math.PI / 180;
const sin = (d) => Math.sin(d * rad);
const cos = (d) => Math.cos(d * rad);
const asin = (x) => Math.asin(x) / rad;
const acos = (x) => Math.acos(x) / rad;
const norm = (d) => ((d % 360) + 360) % 360;

// نفس حساب الصلاة بالظبط: الشروق والمغرب من lib/prayer.js، عشان مايبقاش فيه مصدرين
// بيقولوا حاجتين مختلفين عن نفس اليوم.
export function sunTimes(dateISO, lat = ALEX.lat, lon = ALEX.lon) {
  const t = prayerTimes(dateISO, { lat, lon });
  if (!t) return null;
  const toDate = (hhmm) => {
    const [y, m, d] = String(dateISO).split('-').map(Number);
    const [hh, mi] = hhmm.split(':').map(Number);
    const guess = Date.UTC(y, m - 1, d, hh, mi);
    // القاهرة +٢ أو +٣ (التوقيت الصيفي): بنقيس الفرق من نفس اللحظة بدل ما نفترضه
    const local = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(guess)).replace(', ', 'T'));
    return new Date(guess + (guess - local.getTime()));
  };
  return { sunrise: toDate(t.sunrise), sunset: toDate(t.maghrib) };
}

// "HH:MM" in the given timezone, and the same instant minus `minusMinutes`
export function clockIn(date, timeZone = 'Africa/Cairo') {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

// Alexandria, where the household is. The prayer module owns the place and the clock strings,
// so the adhkar reminders and the prayer screen can never disagree about sunrise or maghrib.
export { ALEX } from './prayer.js';
const TZ = 'Africa/Cairo';
const shift = (hhmm, minutes) => {
  const total = (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + minutes + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

// { sunrise, maghrib, morning, evening } as "HH:MM" Cairo time; morning and evening are half an hour before.
export function prayerDay(dateISO, place = ALEX) {
  const t = prayerTimes(dateISO, place);
  if (!t) return null;
  return { sunrise: t.sunrise, maghrib: t.maghrib, morning: shift(t.sunrise, -30), evening: shift(t.maghrib, -30) };
}
