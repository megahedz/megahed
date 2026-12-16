// Every push the app sends carries the screen it belongs to, so tapping it lands there instead of
// on whatever was open last. One place for the four kinds, so a new one cannot forget its link.
export const ROUTES = {
  today: '/#/today',
  appointments: '/#/habits',
  adhkar: (part) => `/#/adhkar?part=${part === 'evening' ? 'evening' : 'morning'}`,
  media: '/#/media',
  wants: '/#/wants',
  prayer: '/#/prayer',
  tax: '/#/tax',
};

export function adhkarPayload(part, line) {
  return { title: part === 'evening' ? 'أذكار المساء' : 'أذكار الصباح', body: line, url: ROUTES.adhkar(part) };
}
export function routinePayload(title, at, late = false) {
  return { title: "Megahed's Home", body: late ? `${title} · كان ${at}` : `${title} · ${at}`, url: ROUTES.today };
}
export function appointmentPayload(title, at, late = false) {
  return { title: 'موعد النهارده', body: late ? `${title} · كان ${at}` : `${title} · ${at}`, url: ROUTES.appointments };
}
export function notePayload(scheduleTitle, text) {
  return { title: 'ملاحظة على موعد', body: `${scheduleTitle}: ${text}`.slice(0, 140), url: ROUTES.appointments };
}
export function seenPayload(scheduleTitle, text) {
  return { title: 'ملاحظتك اتشافت', body: `${scheduleTitle}: ${text}`.slice(0, 140), url: ROUTES.appointments };
}
export function prayerPayload(name, at) {
  return { title: `صلاة ${name}`, body: `${name} · ${at}`, url: ROUTES.prayer };
}
// التنبيه الضريبي بيقول الميعاد وفاضل كام يوم، ويفتح التقويم نفسه
export function taxPayload(title, due, days) {
  const when = days === 0 ? 'النهارده آخر ميعاد' : days === 1 ? 'بكرة آخر ميعاد' : `باقي ${days} يوم`;
  return { title: 'التزام ضريبي', body: `${title} · ${due} · ${when}`.slice(0, 160), url: ROUTES.tax };
}
export function testPayload() {
  return { title: "Megahed's Home", body: 'التنبيهات شغالة', url: ROUTES.today };
}
