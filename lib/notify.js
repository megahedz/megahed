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
  rotations: '/#/rotations',
  car: '/#/car',
  meals: '/#/meals',
};

export function adhkarPayload(part, line) {
  return { title: part === 'evening' ? 'أذكار المساء' : 'أذكار الصباح', body: line, url: ROUTES.adhkar(part) };
}
export function routinePayload(title, at, late = false) {
  return { title: "Megahed's Home", body: late ? `${title} · وقته كان ${at}` : `${title} · ${at}`, url: ROUTES.today };
}
export function appointmentPayload(title, at, late = false) {
  return { title: 'موعد النهارده', body: late ? `${title} · وقته كان ${at}` : `${title} · ${at}`, url: ROUTES.appointments };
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
// تنبيه القهوة: «طلبت كوباية من ٦ دقايق ولسه مجاتش» — بيتبعت ٥ مرات بحد أقصى كل ٣ دقايق
export function coffeePayload(drink, mins) {
  const label = drink === 'tea' ? 'شاي' : 'قهوة';
  return { title: `كوباية ${label} لسه مستنية`, body: `طلبتها من ${mins} دقيقة — لسه محدش عملها`, url: ROUTES.today };
}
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

// الجمعية: يوم الشريك، و«دورك تستلم» في الدور اللي أنا باستلم فيه
export function rotationPayload(name, kind, amount) {
  const t = String(name || 'الجمعية').slice(0, 60);
  const money = amount == null ? '' : ` · ${nf0(amount)} ج`;
  return kind === 'receive'
    ? { title: 'دورك تستلم في الجمعية', body: `${t}${money}`, url: ROUTES.rotations }
    : { title: 'شريك الجمعية النهارده', body: `${t}${money}`, url: ROUTES.rotations };
}
// رقم بفاصلة الآلاف من غير مكتبات (التنبيهات نص عادي مش صفحة)
const nf0 = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// العربية: قبل ميعاد الحاجة (٣٠/٧/يوم) أو لما المسافة تقرب (٥٠٠ كم)
export function carPayload(vehicle, title, leadDays, dueDate, leftKm) {
  const v = String(vehicle || 'العربية').slice(0, 30);
  const t = String(title || 'حاجة في العربية').slice(0, 40);
  if (leftKm != null) return { title: 'العربية قربت من الصيانة', body: `${v}: ${t} · فاضل ${nf0(leftKm)} كم`, url: ROUTES.car };
  if (leadDays === 0) return { title: 'معاد حاجة في العربية النهارده', body: `${v}: ${t} · ${dueDate}`, url: ROUTES.car };
  return { title: 'حاجة في العربية قربت', body: `${v}: ${t} · ${dueDate}`, url: ROUTES.car };
}

// «النهارده هنطبخ …» في الساعة اللي هو حددها
export function mealPayload(line) {
  return { title: 'النهارده هنطبخ', body: String(line || '').slice(0, 120), url: ROUTES.meals };
}

export function testPayload() {
  return { title: "Megahed's Home", body: 'التنبيهات شغالة', url: ROUTES.today };
}
