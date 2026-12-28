// التحكم في السيرفر من جوّه البرنامج: نفس اللي بوت n8n بيعمله في تيليجرام، بس بالصلاحيات
// والمراجعة بتاعة البيت.
//
// البرنامج مابيشوفش docker socket ولا بيشغّل أوامر: كل حاجة بتعدي على webhook واحد في n8n
// (deploy/n8n/mh-control) بنفس أسلوب mh-server-status — توكن في الهيدر، ورد JSON.
//
// ثلاث حواجز قبل أي أمر:
//   ١. المالك بس (role=owner) — بيتحقق في السيرفر مش في الواجهة.
//   ٢. ممنوع من الفانل العام: أي طلب جاي بـ Tailscale-Funnel-Request بيترفض. التحكم من
//      شبكة البيت أو تيلسكيل بس.
//   ٣. الباسورد بيتكتب تاني، والتصريح بيبقى صالح ٥ دقايق، وبعدها لازم يتكتب من جديد.
// وكل أمر — نجح أو فشل — بيتكتب في audit_log: مين، إيه، على إيه، إمتى، والنتيجة.
// عنوان التحكم: لو متظبطش في .env، بنشتقّه من عنوان شاشة «السيرفر» اللي شغال عنده خلاص —
// نفس الـn8n ونفس الـwebhook host، والاسم بس بيتغيّر لـmh-control. والتوكن بيبقى نفس توكن
// الـHeader Auth اللي عملها مرة واحدة. يعني مفيش سطر جديد لازم يتكتب في .env عشان التحكم يشتغل.
const MONITOR_URL = (process.env.N8N_MONITOR_URL || '').trim();
function deriveControlUrl() {
  if (!MONITOR_URL) return '';
  try {
    const u = new URL(MONITOR_URL);
    u.pathname = u.pathname.replace(/[^/]+\/?$/, 'mh-control');
    return u.toString();
  } catch { return ''; }
}
// الإعدادات بتيجي من شاشة «السيرفر» في البرنامج (بتتحفظ في الداتابيز)، و.env بيبقى الخطة
// البديلة لو الشاشة لسه مظبطتش حاجة. اللي في الشاشة بيكسب دايمًا.
const ENV_URL = (process.env.N8N_CONTROL_URL || '').trim() || deriveControlUrl();
const ENV_TOKEN = (process.env.N8N_CONTROL_TOKEN || process.env.N8N_MONITOR_TOKEN || '').trim();
export let CONTROL_URL = ENV_URL;
let TOKEN = ENV_TOKEN;
// اسم الهيدر اللي n8n مستنيه (Header Auth). الافتراضي x-mh-token، وبيتظبط من الشاشة
// عشان لو الـCredential في n8n اسمها حاجة تانية مايفضلش التحكم فاشل من غير ما يعرف ليه.
let HEADER = (process.env.N8N_CONTROL_HEADER || 'x-mh-token').trim();
export let SOURCE = ENV_URL ? 'env' : 'none';

/** بينادي عليه السيرفر عند الإقلاع وبعد أي تعديل من الشاشة. القيم الفاضية بترجّع .env. */
export function configure({ url, token, header, containers, protectedList } = {}) {
  const u = String(url || '').trim();
  CONTROL_URL = u || ENV_URL;
  if (token !== undefined && token !== null && String(token).trim()) TOKEN = String(token).trim();
  else if (token === null) TOKEN = '';
  if (u) SOURCE = 'screen';
  else SOURCE = ENV_URL ? 'env' : 'none';
  if (header !== undefined && String(header).trim()) HEADER = String(header).trim();
  if (Array.isArray(containers)) ALLOWED = containers.map((x) => String(x).trim()).filter(Boolean);
  if (Array.isArray(protectedList)) PROTECTED = protectedList.map((x) => String(x).trim()).filter(Boolean);
  return { url: CONTROL_URL, source: SOURCE, containers: ALLOWED, protected: PROTECTED, header: HEADER, token: !!TOKEN };
}
const TIMEOUT_MS = Math.max(3000, Number(process.env.CONTROL_TIMEOUT_MS || 20000));

/** أسماء الحاويات المسموح التحكم فيها — من .env وبس، ومفيش أي اسم جاي من العميل */
// أسماء الحاويات اللي على سيرفره فعلًا (من شاشة «السيرفر»). لو السطر مش موجود في .env،
// دي هي القايمة — أحسن من شاشة تقول «مش متظبط» وهو ماعملش حاجة غلط.
export const DEFAULT_CONTAINERS = ['megaheds-home-app', 'megaheds-home-db', 'n8n', 'jellyfin', 'vaultwarden', 'nextcloud'];
const listed = String(process.env.CONTROL_CONTAINERS || '').split(',').map((s) => s.trim()).filter(Boolean);
export let ALLOWED = listed.length ? listed : DEFAULT_CONTAINERS;
// حاويات محمية: الوركفلو المحصّن بيرفض يوقفها/يعملها ريستارت، فالشاشة بتقول كده من الأول
// بدل ما هو يدوس وياخد رفض مش فاهمه. القايمة بتتعدل من شاشة «السيرفر».
const DEFAULT_PROTECTED = ['megaheds-home-db', 'db', 'n8n', 'jellyfin', 'vaultwarden', 'nextcloud'];
const envProtected = String(process.env.CONTROL_PROTECTED || '').split(',').map((x) => x.trim()).filter(Boolean);
export let PROTECTED = envProtected.length ? envProtected : DEFAULT_PROTECTED;
export const isProtected = (name) => PROTECTED.includes(String(name || ''));

export const configured = () => !!CONTROL_URL;
export const allowed = (name) => ALLOWED.includes(String(name || ''));

const SETUP = [
  { text: 'في n8n: استورد الملف ده (Import from File):', cmd: 'deploy/n8n/mh-control.nodes.json' },
  { text: 'افتحي نود الـWebhook واختار نفس الـCredential بتاع Header Auth اللي مستخدمها في شاشة «السيرفر».' },
  { text: 'دوسي Active. خلاص — البرنامج بيعرف العنوان والتوكن من إعدادات شاشة «السيرفر» اللي شغالة عندك.' },
];

const fail = (why) => ({ ok: false, why, steps: SETUP });
const hostOf = () => { try { return new URL(CONTROL_URL).host; } catch { return CONTROL_URL || '(مفيش عنوان)'; } };

function reason(e) {
  const code = String((e && e.cause && e.cause.code) || (e && e.code) || '');
  if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) return 'n8n مش بيرد (اتأخر أكتر من ' + Math.round(TIMEOUT_MS / 1000) + ' ثانية).';
  if (code === 'ECONNREFUSED') return `مفيش حاجة بترد على ${hostOf()} (البورت مقفول أو العنوان غلط). لو الاسم ده هو الفانل بتاع البرنامج، فهو بيوصل للبرنامج مش لـn8n — استخدمي IP الشبكة المحلية مع بورت n8n.`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `اسم ${hostOf()} مش بيتحل من السيرفر. جرّبي IP الشبكة المحلية بدل الاسم.`;
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'مش قادر أوصل لعنوان n8n من جوه الحاوية.';
  return 'مش قادر أكلّم n8n.';
}

/**
 * النداء الوحيد: action + target + minutes. بيرجع الرد زي ما n8n بعته، أو {ok:false, why}
 * بالعربي لو حصلت مشكلة قبل ما نوصل أصلًا.
 */
export async function call(action, { target = '', minutes = 0, lines = 200 } = {}) {
  if (!CONTROL_URL) return fail('التحكم مش متظبط: مفيش عنوان متحط. دوسي «ظبط التحكم من هنا» وحط عنوان الـwebhook والتوكن — مش محتاجة أي ملف إعدادات ولا أوامر على السيرفر.');
  if (target && !allowed(target)) return fail(`الحاوية «${target}» مش في قايمة CONTROL_CONTAINERS، ومش هتتنفذ.`);
  let res;
  try {
    res = await fetch(CONTROL_URL, {
      method: 'POST',
      headers: { [HEADER]: TOKEN, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ action, target, minutes: Number(minutes) || 0, lines: Number(lines) || 200 }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (e) {
    return fail(reason(e));
  }
  if (res.status === 401 || res.status === 403) {
    return fail(`n8n رفض الطلب (${res.status}). البرنامج بعت الهيدر «${HEADER}» على ${hostOf()} — لازم الاسم ده يكون نفسه اللي في Credential الـHeader Auth على الـwebhook، والقيمة نفسها.`);
  }
  if (res.status === 404) {
    return fail(`مفيش webhook بالمسار ده على ${hostOf()} (404). اتأكدي إن العنوان آخره /webhook/mh-control (مش /webhook-test/)، وإن الوركفلو Active.`);
  }
  const text = await res.text().catch(() => '');
  if (!res.ok) return fail(`n8n رد بكود ${res.status}: ${text.slice(0, 200)}`);
  let body;
  try { body = JSON.parse(text); } catch { return fail('رد n8n مش JSON: ' + text.slice(0, 200)); }
  return { ok: body.ok !== false, ...body };
}
