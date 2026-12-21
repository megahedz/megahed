// التنبيهات: الاشتراك، والتشخيص، وسطر «فات النهارده».

import { api, handTokenToShell, toast } from './core.js';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// inside the phone app there is no Notification API at all: the shell raises them natively, so the page
// asks it instead of deciding it is an unsupported browser

export const shellNotify = () => { try { return window.MHNotify && window.MHNotify.supported && window.MHNotify.supported() ? window.MHNotify : null; } catch { return null; } };
// the shell's own account of the reminder chain: is the service asking, and what did the server answer.
// Shown under التنبيهات, because a reminder that stopped asking looks exactly like one with nothing to say.

export async function shellDiag() {
  const sn = shellNotify();
  if (!sn || !sn.diag) return [];
  let d = null;
  try { d = JSON.parse(String(sn.diag() || '{}')); } catch { return []; }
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
  lines.push(d.perm ? (d.allowed ? 'الإذن: ممنوح' : 'الإذن: ممنوح، بس أندرويد قافل إشعارات التطبيق') : 'الإذن: مش مدّي — مش هيوصلك حاجة');
  const imp = Number(d.ch);
  if (imp === 99) lines.push('القناة: لسه ماتعملتش (هتتعمل أول تذكير)');
  else if (imp === -1) lines.push('القناة: أندرويد قديم، مفيش قنوات');
  else if (imp === 0) lines.push('القناة: مقفولة من إعدادات الإشعارات');
  else if (imp >= 4) lines.push(`القناة: عالية (${imp}) — صوت وبانر`);
  else if (imp >= 3) lines.push(`القناة: متوسطة (${imp}) — من غير صوت`);
  else lines.push(`القناة: ${imp} — هادية، ممكن تبان في السجل بس`);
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

export async function pushState() {
  const sn = shellNotify();
  if (sn) {
    const st = String(sn.state());
    if (st === 'on') return { on: true, why: 'شغالة في التطبيق، وبتوصل والبرنامج مقفول.' };
    if (st === 'blocked') return { on: false, why: 'مفعّلة في التطبيق، بس أندرويد رافض إشعاراته. افتح إعدادات الموبايل ← التطبيقات ← Megahed\'s Home ← الإشعارات واسمح بها.' };
    // مفعّلة، بس الخدمة نفسها مش شغالة: مفيش حاجة بتسأل السيرفر، فمفيش تذكير بيوصل
    if (st === 'stalled') return { on: false, why: 'مفعّلة، بس خدمة التذكيرات واقفة دلوقتي. دوس «شغّل» وهترجع تسأل السيرفر كل دقيقة.' };
    return { on: false, why: 'لسه متفعّلتش في التطبيق.' };
  }
  // a plain http address on the home network is not a secure context: no service worker, no push,
  // no install. Say that plainly instead of blaming the browser.
  if (!window.isSecureContext) return { on: false, why: 'الإشعارات والتركيب محتاجين https. من الشبكة البرنامج بيفتح عادي، بس عشان التنبيهات توصلك افتحه من لينك تيلسكيل.' };
  if (!pushSupported()) return { on: false, why: 'المتصفح ده مش بيدعم الإشعارات.' };
  if (Notification.permission === 'denied') return { on: false, why: 'الإشعارات مرفوضة من إعدادات الموبايل. افتح إعدادات الموقع وفعّلها.' };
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
  if (perm !== 'granted') throw new Error('محتاج توافق على الإشعارات');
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
