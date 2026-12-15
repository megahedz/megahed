// Sunrise and sunset for a place and a day, from the standard sunrise equation.
// No network, no dependency: the same numbers a prayer calendar uses for Shuruq and Maghrib.
const rad = Math.PI / 180;
const sin = (d) => Math.sin(d * rad);
const cos = (d) => Math.cos(d * rad);
const asin = (x) => Math.asin(x) / rad;
const acos = (x) => Math.acos(x) / rad;
const norm = (d) => ((d % 360) + 360) % 360;

// returns { sunrise: Date, sunset: Date } in UTC for the calendar day `dateISO` at lat/lon
export function sunTimes(dateISO, lat, lon) {
  const [y, m, d] = String(dateISO).split('-').map(Number);
  const julian0 = Math.floor(Date.UTC(y, m - 1, d) / 86400000) + 2440588; // Julian day at 00:00 UTC
  const n = julian0 - 2451545 + 0.0008;
  const jStar = n - lon / 360;
  const M = norm(357.5291 + 0.98560028 * jStar);
  const C = 1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M);
  const lambda = norm(M + C + 180 + 102.9372);
  const jTransit = 2451545 + jStar + 0.0053 * sin(M) - 0.0069 * sin(2 * lambda);
  const dec = asin(sin(lambda) * sin(23.44));
  const cosH = (sin(-0.833) - sin(lat) * sin(dec)) / (cos(lat) * cos(dec));
  if (cosH > 1 || cosH < -1) return null; // polar day or night, never here
  const H = acos(cosH);
  const toDate = (j) => new Date((j - 2440587.5) * 86400000);
  return { sunrise: toDate(jTransit - H / 360), sunset: toDate(jTransit + H / 360) };
}

// "HH:MM" in the given timezone, and the same instant minus `minusMinutes`
export function clockIn(date, timeZone = 'Africa/Cairo') {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

// Alexandria, where the household is.
export const ALEX = { lat: 31.2001, lon: 29.9187 };
const TZ = 'Africa/Cairo';
// our own figures land about a minute after the Egyptian General Authority calendar
// (Aladhan, method 5), so this lines the app up with the times on his phone.
const CALIBRATION_MIN = -1;
const at = (d, extra = 0) => clockIn(new Date(d.getTime() + (CALIBRATION_MIN + extra) * 60000), TZ);

// { sunrise, maghrib, morning, evening } as "HH:MM" Cairo time; morning and evening are half an hour before.
export function prayerDay(dateISO, place = ALEX) {
  const t = sunTimes(dateISO, place.lat, place.lon);
  if (!t) return null;
  return { sunrise: at(t.sunrise), maghrib: at(t.sunset), morning: at(t.sunrise, -30), evening: at(t.sunset, -30) };
}
