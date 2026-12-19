// شاشة «السيرفر»: أرقام اللابتوب اللي البرنامج نفسه شغال عليه، بتيجي من الـ webhook بتاع بوت n8n
// اللي على نفس السيرفر (deploy/n8n/mh-server-status).
//
// ليه كده: بوت n8n بيشتغل جوه السيرفر وعنده /proc و/sys ووصلة docker-proxy، فالقراءة بتتم هناك
// وترجع في رد واحد. البرنامج بيقرا الرد ده بس، ومش محتاج docker socket ولا صلاحيات على الهوست.
//
// والقاعدة زي شريط «دلوقتي»: مفيش رقم مخترع. الرد اللي مش راجع، أو اللي جاي من غير توكن، أو اللي
// أقدم من دقيقتين، بيتقال بصراحة بدل ما تتعرض قراءة قديمة كأنها دلوقتي.
export const MONITOR_URL = (process.env.N8N_MONITOR_URL || '').trim();
const TOKEN = (process.env.N8N_MONITOR_TOKEN || '').trim();
const TIMEOUT_MS = 9000;
// الرد بيتجاب من n8n مباشرة، فالكاش ثواني بس: بيمنع إن كل فتحة شاشة تبقى تنفيذ جديد في n8n
// (زي LIVE_INTERVAL_MINUTES=0 في التستات: MONITOR_CACHE_MS=0 بيقفله)
const CACHE_MS = Math.max(0, Number(process.env.MONITOR_CACHE_MS ?? 15000));
// لو الرد نفسه أقدم من كده يبقى فيه حاجة غلط (ساعة مقلوبة أو رد قديم محفوظ)
export const STALE_MS = 2 * 60e3;

export const SETUP_STEPS = [
  { text: 'افتح الوركفلو في n8n واستورد النودز من الملف ده (أو الملف الكامل اللي جنبه):', cmd: 'deploy/n8n/mh-server-status.nodes.json' },
  { text: 'اعمل Credential من نوع Header Auth اسمها MH Monitor Token: الهيدر x-mh-token، وقيمته نفس التوكن.' },
  { text: 'حط السطرين دول في .env بتاع البرنامج، بنفس التوكن اللي فوق:', cmd: 'N8N_MONITOR_URL=http://192.168.100.8:5678/webhook/mh-server-status\nN8N_MONITOR_TOKEN=<التوكن>' },
  { text: 'وبعدين شغّل البرنامج من جديد:', cmd: 'cd /opt/megaheds-home && sudo docker compose up -d' },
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
    headers: { 'x-mh-token': TOKEN, accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  if (res.status === 401 || res.status === 403) {
    throw Object.assign(new Error('token'), { friendly: 'n8n رفض الطلب: التوكن مش مظبوط (Header Auth على الـ Webhook).' });
  }
  if (res.status === 404) {
    throw Object.assign(new Error('missing'), { friendly: 'الـ webhook مش موجود في n8n: المسار غلط أو الوركفلو مقفول (Active).' });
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
    return fail('المراقبة مش متظبطة: عنوان الـ webhook أو التوكن مش متحطين في ملف إعدادات البرنامج.');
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
