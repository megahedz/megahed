// Every push the app sends carries the screen it belongs to, so tapping it lands there instead of
// on whatever was open last. One place for the four kinds, so a new one cannot forget its link.
export const ROUTES = {
  today: '/#/today',
  appointments: '/#/habits',
  adhkar: (part) => `/#/adhkar?part=${part === 'evening' ? 'evening' : 'morning'}`,
  media: '/#/media',
  wants: '/#/wants',
  prayer: '/#/prayer',
  chat: '/#/chat',
  server: '/#/server',
  bills: '/#/bills',
  docs: '/#/docs',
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
/** a message from the other side of the house, on the chat screen it belongs to */
export function messagePayload(who, text) {
  const line = String(text || '').replace(/\s+/g, ' ').trim();
  return { title: who ? `رسالة من ${who}` : 'رسالة جديدة', body: line.length > 120 ? line.slice(0, 120) + '…' : line, url: ROUTES.chat };
}

// الفاتورة: قبل معادها، ويوم المعاد، وصباح اليوم اللي بعده لو لسه مادفعتهاش
export function billPayload(title, due, kind) {
  const t = String(title || 'فاتورة').slice(0, 60);
  if (kind === 'late') return { title: 'فاتورة لسه مادفعتهاش', body: `${t} كان معادها ${due}`, url: ROUTES.bills };
  if (kind === 'due') return { title: 'فاتورة معادها النهارده', body: `${t} · ${due}`, url: ROUTES.bills };
  return { title: 'فاتورة قربت', body: `${t} معادها ${due}`, url: ROUTES.bills };
}

// ورق البيت: قبل انتهاء المستند بـ٣٠ و٧ ويوم (أو اللي هو محدده)
export function docPayload(title, expiry, lead) {
  const t = String(title || 'مستند').slice(0, 60);
  return { title: lead <= 1 ? 'مستند بينتهي بكرة' : `مستند بينتهي بعد ${lead} يوم`, body: `${t} · ${expiry}`, url: ROUTES.docs };
}

export function testPayload() {
  return { title: "Megahed's Home", body: 'التنبيهات شغالة', url: ROUTES.today };
}
