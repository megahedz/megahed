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
export const CONTROL_URL = (process.env.N8N_CONTROL_URL || '').trim();
const TOKEN = (process.env.N8N_CONTROL_TOKEN || '').trim();
const TIMEOUT_MS = Math.max(3000, Number(process.env.CONTROL_TIMEOUT_MS || 20000));

/** أسماء الحاويات المسموح التحكم فيها — من .env وبس، ومفيش أي اسم جاي من العميل */
export const ALLOWED = String(process.env.CONTROL_CONTAINERS || '')
  .split(',').map((s) => s.trim()).filter(Boolean);

export const configured = () => !!CONTROL_URL;
export const allowed = (name) => ALLOWED.includes(String(name || ''));

const SETUP = [
  { text: 'استورد نودز الـ webhook من الملف ده في n8n:', cmd: 'deploy/n8n/mh-control.nodes.json' },
  { text: 'اعمل Credential من نوع Header Auth اسمها MH Control Token: الهيدر x-mh-token.' },
  { text: 'حط السطور دول في .env (CONTROL_CONTAINERS أسماء الحاويات المسموح بها وبس):', cmd: 'N8N_CONTROL_URL=http://192.168.100.8:5678/webhook/mh-control\nN8N_CONTROL_TOKEN=<التوكن>\nCONTROL_CONTAINERS=app,db,apk,n8n,jellyfin,qbittorrent' },
  { text: 'وبعدين شغّل البرنامج من جديد:', cmd: 'cd /opt/megaheds-home && sudo docker compose up -d' },
];

const fail = (why) => ({ ok: false, why, steps: SETUP });

function reason(e) {
  const code = String((e && e.cause && e.cause.code) || (e && e.code) || '');
  if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) return 'n8n مش بيرد (اتأخر أكتر من ' + Math.round(TIMEOUT_MS / 1000) + ' ثانية).';
  if (code === 'ECONNREFUSED') return 'مفيش حاجة بترد على عنوان n8n (البورت مقفول أو العنوان غلط).';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'عنوان n8n مش بيتحل من السيرفر.';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'مش قادر أوصل لعنوان n8n من جوه الحاوية.';
  return 'مش قادر أكلّم n8n.';
}

/**
 * النداء الوحيد: action + target + minutes. بيرجع الرد زي ما n8n بعته، أو {ok:false, why}
 * بالعربي لو حصلت مشكلة قبل ما نوصل أصلًا.
 */
export async function call(action, { target = '', minutes = 0, lines = 200 } = {}) {
  if (!CONTROL_URL) return fail('التحكم مش متظبط: N8N_CONTROL_URL فاضي في .env.');
  if (target && !allowed(target)) return fail(`الحاوية «${target}» مش في قايمة CONTROL_CONTAINERS، ومش هتتنفذ.`);
  let res;
  try {
    res = await fetch(CONTROL_URL, {
      method: 'POST',
      headers: { 'x-mh-token': TOKEN, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ action, target, minutes: Number(minutes) || 0, lines: Number(lines) || 200 }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (e) {
    return fail(reason(e));
  }
  if (res.status === 401 || res.status === 403) return fail('n8n رفض الطلب: التوكن مش مظبوط (Header Auth على الـ Webhook).');
  if (res.status === 404) return fail('الـ webhook مش موجود في n8n: المسار غلط أو الوركفلو مش Active.');
  const text = await res.text().catch(() => '');
  if (!res.ok) return fail(`n8n رد بكود ${res.status}: ${text.slice(0, 200)}`);
  let body;
  try { body = JSON.parse(text); } catch { return fail('رد n8n مش JSON: ' + text.slice(0, 200)); }
  return { ok: body.ok !== false, ...body };
}
