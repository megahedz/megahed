// شاشة «السيرفر»: أرقام اللابتوب اللي البرنامج نفسه شغال عليه، بتيجي من الـ webhook بتاع بوت n8n
// اللي على نفس السيرفر (deploy/n8n/mh-server-status).
//
// ليه كده: بوت n8n بيشتغل جوه السيرفر وعنده /proc و/sys ووصلة docker-proxy، فالقراءة بتتم هناك
// وترجع في رد واحد. البرنامج بيقرا الرد ده بس، ومش محتاج docker socket ولا صلاحيات على الهوست.
//
// والقاعدة زي شريط «دلوقتي»: مفيش رقم مخترع. الرد اللي مش راجع، أو اللي جاي من غير توكن، أو اللي
// أقدم من دقيقتين، بيتقال بصراحة بدل ما تتعرض قراءة قديمة كأنها دلوقتي.
// الإعدادات بتيجي من شاشة «السيرفر» (بتتحفظ في الداتابيز)، و.env بديل لو الشاشة لسه فاضية.
// اللي في الشاشة بيكسب. المراقبة ليها توكنها وعنوانها المنفصلين عن التحكم.
const ENV_URL = (process.env.N8N_MONITOR_URL || '').trim();
const ENV_TOKEN = (process.env.N8N_MONITOR_TOKEN || '').trim();
export let MONITOR_URL = ENV_URL;
let TOKEN = ENV_TOKEN;
export let HEADER = (process.env.N8N_MONITOR_HEADER || 'x-mh-token').trim();
export let SOURCE = ENV_URL ? 'env' : 'none';

export function configure({ url, token, header } = {}) {
  const u = String(url || '').trim();
  MONITOR_URL = u || ENV_URL;
  if (token !== undefined && token !== null && String(token).trim()) TOKEN = String(token).trim();
  if (header !== undefined && String(header).trim()) HEADER = String(header).trim();
  SOURCE = u ? 'screen' : (ENV_URL ? 'env' : 'none');
  return { url: MONITOR_URL, source: SOURCE, header: HEADER, token: !!TOKEN };
}
const TIMEOUT_MS = 9000;
// الرد بيتجاب من n8n مباشرة، فالكاش ثواني بس: بيمنع إن كل فتحة شاشة تبقى تنفيذ جديد في n8n
// (زي LIVE_INTERVAL_MINUTES=0 في التستات: MONITOR_CACHE_MS=0 بيقفله)
const CACHE_MS = Math.max(0, Number(process.env.MONITOR_CACHE_MS ?? 15000));
// لو الرد نفسه أقدم من كده يبقى فيه حاجة غلط (ساعة مقلوبة أو رد قديم محفوظ)
export const STALE_MS = 2 * 60e3;

export const EXAMPLE_URL = 'http://100.126.253.34:5678/webhook/mh-server-status';

// خطوتين بس، ومفيش .env ولا أوامر: استيراد الوركفلو، وبعدها القيمتين على الشاشة.
export const SETUP_STEPS = [
  { text: 'في n8n: استورد الوركفلو من الملف ده (Import from File) ودوس Active.', cmd: 'deploy/n8n/mh-server-status.nodes.json' },
  { text: `وبعدها هنا في «ظبط المراقبة»: حطي عنوان الـwebhook (${EXAMPLE_URL}) والتوكن اللي في الـCredential، ودوسي احفظي.` },
];

let cache = { at: 0, body: null };

const fail = (why, extra = {}) => ({ ok: false, why, steps: SETUP_STEPS, ...extra });

function reason(e) {
  const code = String((e && e.cause && e.cause.code) || (e && e.code) || '');
  if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) return 'n8n مش بيرد (اتأخر أكتر من ٩ ثواني).';
  if (code === 'ECONNREFUSED') return 'مفيش حاجة بترد على عنوان n8n (البورت مقفول أو العنوان غلط).';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'عنوان n8n مش بيتحل من السيرفر.';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'مش قادر أوصل لعنوان n8n من جوه الحاوية.';
  return 'مش قادر أقرا من n8n.';
}

async function readFromN8n() {
  const res = await fetch(MONITOR_URL, {
    headers: { [HEADER]: TOKEN, accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  if (res.status === 401 || res.status === 403) {
    throw Object.assign(new Error('token'), { friendly: `n8n رفض الطلب (${res.status}): التوكن مش مظبوط أو اسم الهيدر. البرنامج بعت الهيدر «${HEADER}» — لازم يطابق اللي في Credential الـHeader Auth، والقيمة نفسها.` });
  }
  if (res.status === 404) {
    throw Object.assign(new Error('missing'), { friendly: 'مفيش webhook بالمسار ده (404): اتأكدي إن العنوان آخره /webhook/mh-server-status (مش /webhook-test/) وإن الوركفلو Active.' });
  }
  if (!res.ok) throw Object.assign(new Error('http'), { friendly: `n8n رد بكود ${res.status}.`, detail: (await res.text().catch(() => '')).slice(0, 300) });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { throw Object.assign(new Error('json'), { friendly: 'رد n8n مش JSON.', detail: text.slice(0, 300) }); }
  return body;
}

const decorate = (j) => ({
  ...j,
  ok: true,
  age_s: Math.max(0, Math.round((Date.now() - Number(j.ts || 0)) / 1000)),
  stale: Date.now() - Number(j.ts || 0) > STALE_MS,
});

export async function serverStatus() {
  if (!MONITOR_URL || !TOKEN) {
    return fail(MONITOR_URL
      ? 'المراقبة محتاجة التوكن: العنوان متحط، والتوكن لسه. دوسي «ظبط المراقبة» وحط التوكن من الـCredential اللي في n8n.'
      : 'المراقبة مش متظبطة: مفيش عنوان ولا توكن. دوسي «ظبط المراقبة» وحط الاتنين — العنوان بآخره /webhook/mh-server-status.');
  }
  if (cache.body && Date.now() - cache.at < CACHE_MS) return decorate(cache.body);
  let body;
  try {
    body = await readFromN8n();
  } catch (e) {
    cache = { at: 0, body: null };
    return fail(e.friendly || reason(e), e.detail ? { detail: e.detail } : {});
  }
  if (!body || body.ok === false) {
    cache = { at: 0, body: null };
    return fail(body && body.why ? String(body.why) : 'n8n رجع رد من غير أرقام.');
  }
  if (!Number.isFinite(Number(body.ts))) body.ts = Date.now();
  cache = { at: Date.now(), body };
  return decorate(body);
}
