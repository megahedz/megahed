// التنبيهات: الاشتراك، والتشخيص، وسطر «فات النهارده».

import { api, closeSheet, esc, handTokenToShell, sheet, toast } from './core.js';
import { brandGuide, guideChecks, guideNeeds } from './guide.js';

// دليل أول تشغيل: بيظهر لوحده مرة واحدة بعد التركيب، وبعد كده لما أي فحص في السلسلة يبقى عطلان
// (مرة في كل فتحة، مش مع كل تنقل). وزرايره بتروح لإعدادات أندرويد الصح.
let guideOpen = false, guideShown = false;

export function openGuide() {
  const sn = shellNotify();
  if (!sn) { toast('الدليل ده في التطبيق بس'); return; }
  const d = shellDiagRaw();
  const g = brandGuide(d && d.mfr);
  const checks = d ? guideChecks(d) : [];
  guideOpen = true;
  const done = () => {
    guideOpen = false;
    try { if (sn.guideDone) sn.guideDone(); } catch { /* شل قديم */ }
    closeSheet();
  };
  const s = sheet(`<div class="f"><h2>تشغيل الإشعارات على الموبايل</h2>
    <div class="sub">التذكيرات بتوصل من التطبيق نفسه. أربع خطوات بسيطة وخلاص — ولو حاجة مش مظبوطة، الزر جنبها بيفتح الإعداد الصح.</div>
    ${checks.map((c) => `<div class="sub mt6">${c.ok ? 'تمام' : 'عطلان'} · ${esc(c.label)}${c.ok ? '' : ` <button class="btn alt sm" data-gfix="${esc(c.key)}">إصلاح</button>`}</div>`).join('')}
    <div class="sub mt10"><b>خطوات ${esc(g.name)}</b></div>
    <ol class="sub">${g.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    <button class="btn" id="gdone">تمام</button>
    <button class="btn ghost" id="glater" type="button">بعدين</button></div>`);
  s.querySelector('#gdone').onclick = done;
  s.querySelector('#glater').onclick = done;
  s.querySelectorAll('[data-gfix]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.gfix;
      try {
        if (k === 'exact') sn.askExact();
        else if (k === 'service') sn.enable();
        else sn.settings(k === 'notif' ? 'notif' : k === 'channel' ? 'channel' : k === 'battery' ? 'battery' : 'app');
      } catch { toast('افتحي الإعدادات بالإيد من إعدادات الموبايل'); }
    };
  });
}

// الدليل ما بيفتحش لوحده خلاص: محمد قال إن شاشة أول الدخول مش عايزها، ومفيش حاجة تقف بين
// تسجيل الدخول والرئيسية. الدليل موجود في كارت التنبيهات (زرار «تشغيل الإشعارات») وفي شاشة
// السيرفر، وبيتفتح بالقصد بس.

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// inside the phone app there is no Notification API at all: the shell raises them natively, so the page
// asks it instead of deciding it is an unsupported browser

export const shellNotify = () => { try { return window.MHNotify && window.MHNotify.supported && window.MHNotify.supported() ? window.MHNotify : null; } catch { return null; } };
// the shell's own account of the reminder chain: is the service asking, and what did the server answer.
// Shown under التنبيهات, because a reminder that stopped asking looks exactly like one with nothing to say.

// قراءة الشبكة اللي جاية من الشل مش دليل قاطع: ساعات بيقول «مش على شبكة» والموبايل عليه نت
// (واي فاي من غير إنترنت، أو الشبكة بتتغيّر في نفس اللحظة). فبناخد رأي تاني من المتصفح نفسه،
// وما بنقولش «مفيش نت» غير لما الاتنين يقولوا كده — الكارت مايقولش حاجة غلط عن شبكته.
export function onlineNow() {
  try { return navigator.onLine !== false; } catch { return true; }
}

export function shellDiagRaw() {
  const sn = shellNotify();
  if (!sn || !sn.diag) return null;
  try { return JSON.parse(String(sn.diag() || '{}')); } catch { return null; }
}

export async function shellDiag() {
  const d = shellDiagRaw();
  if (!d) return [];
  const hm = (ms) => { if (!ms) return ''; const t = new Date(Number(ms)); return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`; };
  const howMany = (n) => (n === 0 ? 'مفيش حاجة مستنية' : n === 1 ? 'تذكير واحد مستني' : n === 2 ? 'تذكيرين مستنيين' : n <= 10 ? `${n} تذكيرات مستنية` : `${n} تذكير مستني`);
  const where = (b) => (!b ? '' : b.includes('192.168.') ? 'شبكة البيت' : b.includes('100.') ? 'تيلسكيل' : b.includes('ts.net') ? 'الفانل' : b);
  // سطر لكل حلقة في السلسلة: الخدمة، آخر سؤال، الإذن، القناة، المنبّهات، البطارية.
  // الشاشة بتعرضهم كلهم، عشان «مفيش إشعار» يبقى معروف سببه من أول نظرة.
  const lines = [];
  lines.push(d.run ? `الخدمة: شغالة${d.start ? ' من ' + hm(d.start) : ''}` : 'الخدمة: واقفة — مفيش حاجة بتسأل السيرفر');
  const okAt = Number(d.ok) || 0, tryAt = Number(d.at) || 0;
  if (okAt) lines.push(`آخر سؤال نجح ${hm(okAt)} · السيرفر رد ${d.code || '—'} · ${howMany(Number(d.n) || 0)}${d.base ? ' · من ' + where(d.base) : ''}`);
  else if (tryAt) lines.push(`آخر محاولة ${hm(tryAt)} فشلت${d.fails ? ` (${d.fails === 1 ? 'محاولة واحدة' : d.fails === 2 ? 'محاولتين' : `${d.fails} محاولات`} ورا بعض)` : ''}${d.err ? ' · ' + d.err : ' · مفيش رد'}`);
  else lines.push('السيرفر: لسه مسألش ولا مرة');
  if (okAt && Number(d.fails) > 0) lines.push(`بعد آخر نجاح: ${d.fails === 1 ? 'محاولة فشلت' : `${d.fails} محاولات فشلت`}`);
  // السبب بالاسم، مش مدفون في «فشلت»: 401/403 = السيرفر رافض توكن الجهاز،
  // وكود 0 = مفيش رد خالص من أي عنوان. الاتنين كانوا بيسكتوا التذكيرات من غير ما حد يعرف ليه.
  if (d.auth) lines.push(String(d.auth) + (d.mint ? ' · محاولة الصك: ' + d.mint : ''));
  const code = Number(d.code) || 0;
  if (!okAt && tryAt && (code === 401 || code === 403)) lines.push('التوكن مرفوض — السيرفر مش قابله. سجّل خروج ودخول تاني على الجهاز ده.');
  else if (!okAt && tryAt && code === 0) {
    // «مفيش نت» كانت بتتقال والموبايل على الشبكة، وده اللي ضلّله. بنقول الحقيقة: الشبكة شغالة،
    // والسيرفر اللي ماردّش — وأي عنوان بالاسم.
    // الشل القديم مابيبعتش net خالص: ساعتها مانقولش «عليه نت» ولا «مفيش نت» — الحقيقة الوحيدة
    // اللي عندنا إن السيرفر ماردّش، وبنقولها.
    // «مفيش نت» بتتقال بس لما الشل والمتصفح الاتنين يقولوا إن مفيش شبكة. لو الشل قال «مش على شبكة»
    // والمتصفح شايف شبكة، بنقول اللي حصل فعلًا (مفيش رد من السيرفر) وبنسمّي الاختلاف، بدل ما نضلّله.
    const off = d.net === false && !onlineNow();
    lines.push(off ? 'الموبايل مش على شبكة دلوقتي — مفيش نت خالص.'
      : d.net === false ? 'الشل شايف إن الموبايل مش على شبكة، والمتصفح شايف شبكة — والأكيد إن مفيش رد من السيرفر من أي عنوان.'
      : d.net === true ? 'الموبايل عليه نت، بس السيرفر ماردّش من أي عنوان.'
      : 'مفيش رد من السيرفر من أي عنوان. لو الموبايل على نت، المشكلة في الوصول للسيرفر.');
    if (d.tries) lines.push(`اللي اتجرب: ${d.tries}`);
  }
  // الإذن من مصدرين مختلفين، وبنسمّي اللي بيقول «مقفول» بدل ما نجمعهم في كلمة واحدة:
  //   perm    = checkSelfPermission(POST_NOTIFICATIONS) — إذن أندرويد للتطبيق
  //   allowed = areNotificationsEnabled() — مفتاح إشعارات التطبيق في إعدادات النظام
  // الشل القديم مابيبعتش perm أصلاً، و«مش عارف» مش معناها «ممنوع».
  if (d.perm === undefined || d.perm === null) {
    lines.push('الإذن: الشل ده مابيبعتش حالة الإذن — حدّثي التطبيق عشان السطر ده يبان صح');
  } else if (!d.perm) {
    lines.push('الإذن: مرفوض من أندرويد — من غير إذن مفيش إشعار بيطلع، دوسي «افتحي إعدادات إشعارات التطبيق» تحت');
  } else if (d.allowed === false) {
    lines.push('الإذن: ممنوح للتطبيق، بس إشعارات التطبيق مقفولة من إعدادات النظام');
  } else {
    lines.push('الإذن: ممنوح');
  }
  const imp = Number(d.ch);
  if (imp === 99) lines.push('القناة: لسه ماتعملتش (هتتعمل أول تذكير)');
  else if (imp === -1) lines.push('القناة: أندرويد قديم، مفيش قنوات');
  else if (imp === 0) lines.push('القناة: «تذكيرات البيت» مكتومة من إعدادات أندرويد — التذكيرات مش هتوصلك غير لما تفتحها');
  else if (imp >= 4) lines.push(`القناة: عالية (${imp}) — صوت وبانر`);
  else if (imp >= 3) lines.push(`القناة: متوسطة (${imp}) — من غير صوت`);
  else lines.push(`القناة: ${imp} — هادية، ممكن تبان في السجل بس`);
  // المنبّهات المحجوزة فعليًا على الفون، وآخر منبّه وصل إمتى بالنسبة لوقته. السطرين دول هما
  // اللي بيخلوا «التذكير وصل متأخر» يتقاس بالدقيقة بدل التخمين.
  const nameOf = (k) => {
    const s2 = String(k || '');
    if (s2.startsWith('adhkar:morning')) return 'أذكار الصباح';
    if (s2.startsWith('adhkar:evening')) return 'أذكار المساء';
    if (s2.startsWith('prayer:')) return 'صلاة ' + ({ fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' }[s2.split(':')[1]] || s2.split(':')[1]);
    if (s2.startsWith('routine:')) return 'تذكير';
    if (s2.startsWith('appt:')) return 'موعد';
    return s2.split(':')[0] || 'منبّه';
  };
  const al = d.alarms;
  // بنسمّي الوقت اللي المنبّه محجوز عليه وقته هو، ولو ده تنبيه صلاة بنقول إنه قبل الأذان
  // بالفرق الحقيقي — «صلاة الظهر ١١:٤٨» لوحدها بتتقرا كأن الصلاة ١١:٤٨.
  const lead = Number(d.prayer_lead ?? 0) || 0;
  const whenOf = (k, ms) => {
    const t = hm(Number(ms));
    if (String(k).startsWith('prayer:') && lead > 0) return `${t} (قبل الأذان ${lead} دقيقة)`;
    return t;
  };
  if (al && Array.isArray(al.booked) && al.booked.length) {
    const three = al.booked.slice(0, 3).map((b) => `${nameOf(b.key)} ${whenOf(b.key, b.at)}`).join(' · ');
    lines.push(`المنبّهات المحجوزة على الفون (${al.n}): ${three}${al.exact ? '' : ' — مش دقيقة، اسمحي بالمنبّهات الدقيقة'}`);
  } else if (al) lines.push('مفيش منبّه محجوز على الفون دلوقتي');
  for (const f of (Array.isArray(d.fires) ? d.fires : []).slice(0, 3)) {
    const late = Math.round((Number(f.fired) - Number(f.at)) / 60000);
    lines.push(`${nameOf(f.key)}: محجوز ${whenOf(f.key, f.at)} · وصل ${hm(Number(f.fired))}${late >= 2 ? ` · متأخر ${late} دقيقة` : ' · في وقته'}`);
  }
  lines.push(d.exact ? 'المنبّهات الدقيقة: مسموحة' : 'المنبّهات الدقيقة: ممنوعة — التذكير بييجي متأخر دقايق');
  lines.push(d.batt ? 'البطارية: البرنامج مستثنى' : 'البطارية: محسّنة — أندرويد ممكن يقفل الخدمة');
  return lines;
}

// التذكير اللي وقته عدّى قبل ما الموبايل يسأل: بيتقال على الشاشة بدل ما يختفي،
// إلا لو هو قارا الأذكار خلاص — ساعتها مفيش حاجة فاتته

export function missedLine(missed, read) {
  const m = (missed || []).filter((x) => String(x.key).startsWith('adhkar:') && !(read || {})[String(x.key).split(':')[1]]);
  if (!m.length) return '';
  return `<div class="sub mt6muted">فات النهارده: ${m.map((x) => `${x.title} · وقتها ${x.at} لغاية ${x.until}`).join(' · ')}</div>`;
}

export const urlB64 = (s) => { const pad = '='.repeat((4 - (s.length % 4)) % 4); const b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...b].map((c) => c.charCodeAt(0))); };

/**
 * عنوان الكارت من حالة السلسلة نفسها، مش جملة مطمّنة ثابتة.
 * لو المنبّهات الدقيقة ممنوعة أو البطارية محسّنة، مابنقولش «بتوصل والبرنامج مقفول» — بنقول الحقيقة.
 */
export function pushHeadline(d, ps) {
  if (!d || d.run === undefined) return null;
  if (d.perm === false) return { on: false, title: 'مقفولة', sub: 'أندرويد مرفّض إذن الإشعارات للتطبيق. افتحي إعدادات إشعارات التطبيق من تحت واسمح.' };
  if (d.allowed === false) return { on: false, title: 'مقفولة', sub: 'الإذن ممنوح، بس إشعارات التطبيق مقفولة من إعدادات النظام.' };
  if (Number(d.ch) === 0) return { on: false, title: 'مقفولة', sub: 'قناة التذكيرات نفسها مقفولة في إعدادات الإشعارات.' };
  if (d.run === false) return { on: false, title: 'واقفة', sub: 'مفيش حاجة بتسأل السيرفر دلوقتي. دوسي «شغّلي» وترجعي تسألي كل دقيقة.' };
  if (d.exact === false && d.batt === false) return { on: true, title: 'شغالة، بس ممكن تتأخر', sub: 'أندرويد مش مدّي إذن المنبّهات الدقيقة، والبطارية محسّنة. اسمحي بالاتنين تحت عشان تيجي في وقتها.' };
  if (d.exact === false) return { on: true, title: 'شغالة، بس ممكن تتأخر', sub: 'أندرويد مش مدّي إذن المنبّهات الدقيقة. اسمحي له تحت عشان تيجي في وقتها.' };
  if (d.batt === false) return { on: true, title: 'شغالة، بس ممكن تتأخر', sub: 'تحسين البطارية ممكن يقفل الخدمة. اسمحي بالبطارية تحت.' };
  // الخدمة نفسها بتبعت رسالة الوقفة بالعربي (توكن مرفوض / مقفول / اتشال) — دي أدق من أي تخمين هنا
  if (d.auth) return { on: false, title: 'واقفة', sub: String(d.auth) };
  const code = Number(d.code) || 0;
  if (!d.ok && (code === 401 || code === 403)) return { on: false, title: 'التوكن مرفوض', sub: 'السيرفر رافض توكن الجهاز ده. سجّل خروج ودخول تاني، والتذكيرات هترجع.' };
  if (!d.ok && code === 0 && Number(d.fails) > 0) {
    // نفس القاعدة: «مفيش نت» محتاجة الشل والمتصفح الاتنين يقولوا إن مفيش شبكة، وإلا فالحقيقة
    // الوحيدة اللي عندنا إن السيرفر ماردّش — وده اللي بنقوله.
    if (d.net === false && !onlineNow()) return { on: false, title: 'مفيش نت', sub: 'الموبايل مش على شبكة دلوقتي. أول ما ترجع، التذكيرات ترجع لوحدها.' };
    return { on: false, title: 'السيرفر مش رادّ', sub: 'الموبايل عليه نت، بس مفيش رد من السيرفر. بيحاول تاني كل دقيقة — والشبكة اللي اتجربت تحت.' };
  }
  if (!d.ok) return { on: true, title: 'شغالة، بس السيرفر مش رادّ', sub: 'الخدمة شغالة وآخر سؤال للسيرفر فشل. شوفي السطر اللي تحت.' };
  return { on: true, title: 'شغالة في وقتها', sub: 'بتوصل والبرنامج مقفول، والمنبّهات مسموحة.' };
}

export async function pushState() {
  const sn = shellNotify();
  if (sn) {
    const st = String(sn.state());
    if (st === 'on') return { on: true, why: 'شغالة في التطبيق، وبتوصل والبرنامج مقفول.' };
    if (st === 'blocked') return { on: false, why: 'مفعّلة في التطبيق، بس أندرويد رافض إشعاراته. افتحي إعدادات الموبايل ← التطبيقات ← Megahed\'s Home ← الإشعارات واسمح بها.' };
    // مفعّلة، بس الخدمة نفسها مش شغالة: مفيش حاجة بتسأل السيرفر، فمفيش تذكير بيوصل
    if (st === 'stalled') return { on: false, why: 'مفعّلة، بس خدمة التذكيرات واقفة دلوقتي. دوسي «شغّلي» وهترجعي تسألي السيرفر كل دقيقة.' };
    return { on: false, why: 'لسه متفعّلتش في التطبيق.' };
  }
  // a plain http address on the home network is not a secure context: no service worker, no push,
  // no install. Say that plainly instead of blaming the browser.
  if (!window.isSecureContext) return { on: false, why: 'الإشعارات والتركيب محتاجين https. من الشبكة البرنامج بيفتح عادي، بس عشان التنبيهات توصلك افتحيه من لينك تيلسكيل.' };
  if (!pushSupported()) return { on: false, why: 'المتصفح ده مش بيدعم الإشعارات.' };
  if (Notification.permission === 'denied') return { on: false, why: 'الإشعارات مرفوضة من إعدادات الموبايل. افتحي إعدادات الموقع وفعّلها.' };
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub ? { on: true, why: 'هتوصلك حتى لو البرنامج مقفول.' } : { on: false, why: 'لسه متفعّلتش على الجهاز ده.' };
  } catch { return { on: false, why: 'لسه متفعّلتش على الجهاز ده.' }; }
}

export async function enablePush() {
  const sn = shellNotify();
  if (sn) { await handTokenToShell(); sn.enable(); toast('التنبيهات اتفعّلت'); return; }
  if (!pushSupported()) throw new Error('المتصفح ده مش بيدعم الإشعارات');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('محتاجة موافقة على الإشعارات');
  const { key } = await api('GET', '/api/push/key');
  if (!key) throw new Error('الإشعارات مش متظبطة على السيرفر');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(key) }));
  await api('POST', '/api/push/subscribe', { subscription: sub.toJSON() });
  toast('التنبيهات اتفعّلت');
}

export async function disablePush() {
  const sn = shellNotify();
  if (sn) { sn.disable(); toast('اتقفلت على الجهاز ده'); return; }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) { await api('DELETE', '/api/push/subscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
  toast('اتقفلت على الجهاز ده');
}
