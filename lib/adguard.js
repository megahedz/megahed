// AdGuard Home من برّه: بنكلّمه على REST API بتاعه (مش على ملفاته)، وبنسأله نسخته الأول
// لأن الـendpoints بتتغيّر بين النسخ: اللي مش موجود في نسخته بنقوله بصراحة بدل ما نخترع.
//
// إيه اللي مابنعملهوش هنا: إعدادات الـDNS بتاعه (upstreams) وباسورد الأدمن بتاعه — دول بره البرنامج.

const TIMEOUT_MS = Number(process.env.ADGUARD_TIMEOUT_MS || 8000);

export class AdGuardError extends Error {
  constructor(message, { status = 0, body = '' } = {}) { super(message); this.status = status; this.body = body; }
}

export function config() {
  const url = (process.env.ADGUARD_URL || '').replace(/\/+$/, '');
  return { url, user: process.env.ADGUARD_USER || '', password: process.env.ADGUARD_PASSWORD || '' };
}

export const configured = () => !!config().url;

async function call(path, { method = 'GET', body, timeout = TIMEOUT_MS } = {}) {
  const { url, user, password } = config();
  if (!url) throw new AdGuardError('AdGuard مش متظبّط (ADGUARD_URL ناقص في .env)');
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  try {
    const r = await fetch(url + path, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(user ? { Authorization: 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64') } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: ac.signal,
    });
    const text = await r.text();
    if (!r.ok) {
      // AdGuard بيرجّع رسالة عربية/إنجليزية واضحة، بنوصّلها زي ما هي بدل ما نستبدلها بكلام عام
      throw new AdGuardError(`AdGuard رفض الطلب (${r.status})${text ? ': ' + text.slice(0, 200) : ''}`, { status: r.status, body: text });
    }
    if (!text) return null;
    try { return JSON.parse(text); } catch { return { raw: text }; }
  } catch (e) {
    if (e instanceof AdGuardError) throw e;
    if (e.name === 'AbortError') throw new AdGuardError('AdGuard ماردّش في الوقت (اتأكدي إنه شغال والرابط صح)');
    throw new AdGuardError(`مش قادر أوصل AdGuard: ${e.message}`);
  } finally {
    clearTimeout(t);
  }
}

// النسخة: من /control/status. بنقارن أرقام (0.107.0 مثلًا) عشان نعرف الـendpoint المتاح.
const versionParts = (v) => String(v || '').replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
export const versionAtLeast = (have, want) => {
  const a = versionParts(have), b = versionParts(want);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0, y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return true;
};

export async function status() {
  const s = await call('/control/status');
  return {
    version: s.version || '',
    running: !!s.running,
    protection_enabled: !!s.protection_enabled,
    dns_addresses: s.dns_addresses || [],
    dns_port: s.dns_port || 0,
    upstreams: s.upstreams || [], // للعرض بس، مفيش أي كتابة عليها
    http_port: s.http_port || 0,
  };
}

export async function stats() {
  const s = await call('/control/stats');
  const num = (v) => Number(v || 0);
  const total = num(s.num_dns_queries);
  const blocked = num(s.num_blocked_filtering);
  const pct = total > 0 ? Math.round((blocked / total) * 1000) / 10 : null;
  const top = (arr) => (Array.isArray(arr) ? arr.slice(0, 10).map((x) => ({ name: String(x?.[0] ?? ''), count: num(x?.[1]) })) : []);
  return {
    queries: total, blocked, blocked_pct: pct,
    top_blocked: top(s.top_blocked_domains),
    top_clients: top(s.top_clients),
    top_upstreams: top(s.top_upstreams),
    time_units: s.time_units || 'hours',
  };
}

export async function clients() {
  const c = await call('/control/clients');
  const list = (c?.clients || []).map((x) => ({
    name: x.name || '',
    ids: x.ids || [],
    ip: (x.ids || []).find((i) => /^\d+\.\d+\.\d+\.\d+$/.test(i)) || (x.ids || [])[0] || '',
    blocked_services: x.blocked_services || [],
    use_global_blocked_services: x.use_global_blocked_services !== false,
    schedule: x.blocked_services_schedule || null,
  }));
  const auto = (c?.auto_clients || []).map((x) => ({ name: x.name || x.ip || '', ids: x.ip ? [x.ip] : [], ip: x.ip || '', auto: true }));
  return { clients: list, auto, supported: !!c };
}

export async function services(version = '') {
  // النسخ الجديدة: /control/blocked_services/list. القديمة (قبل 0.107): get/all
  if (versionAtLeast(version || '0.107.0', '0.107.0')) {
    try {
      const r = await call('/control/blocked_services/list');
      return normalizeServices(r);
    } catch (e) {
      if (e.status !== 404 && e.status !== 400) throw e;
    }
  }
  try { return normalizeServices(await call('/control/blocked_services/get')); } catch (e) {
    if (e.status === 404 || e.status === 400) return { supported: false, services: [] };
    throw e;
  }
}

function normalizeServices(r) {
  const arr = Array.isArray(r) ? r : (r?.blocked_services || []);
  return {
    supported: true,
    services: arr.map((x) => ({
      id: x.id, name: x.name || x.id,
      rules: (x.rules || []).length,
      // الحالة العامة: مفيش schedule = مفعّل دايمًا لو موجود في القايمة
      enabled: !!x.enabled,
    })),
  };
}

export async function setService(id, blocked) {
  return call('/control/blocked_services/update', { method: 'POST', body: { id, blocked } });
}

export async function setClient(name, data) {
  return call('/control/clients/update', { method: 'POST', body: { name, data } });
}

// «وقّف النت» لجهاز: AdGuard ماعندهوش «وقفة مؤقتة»، فأقرب حاجة مدعومة إننا نضيف الـIP بتاعه
// في قايمة المنع العامة (access set → disallowed_clients)، والبرنامج بيرجّعه في معاده.
export async function access() {
  const a = await call('/control/access/list');
  return {
    allowed_clients: a?.allowed_clients || [],
    disallowed_clients: a?.disallowed_clients || [],
    blocked_hosts: a?.blocked_hosts || [],
    supported: !!a,
  };
}

export async function setAccess({ allowed_clients, disallowed_clients, blocked_hosts }) {
  return call('/control/access/set', {
    method: 'POST',
    body: {
      allowed_clients: allowed_clients || [],
      disallowed_clients: disallowed_clients || [],
      blocked_hosts: blocked_hosts || [],
    },
  });
}

export const callRaw = call;
