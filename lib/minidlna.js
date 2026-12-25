// MiniDLNA over UPnP: our server asks the ContentDirectory service what is in a folder, and hands the
// app its own /api/media/file/<id> links. Nothing points at MiniDLNA from the page: the file itself
// is streamed through this server, so it plays over the Tailscale address from outside the house and
// MiniDLNA stays a LAN-only service with no port open to the internet.
const BASE = (process.env.MINIDLNA_URL || '').trim().replace(/\/+$/, '');

export const dlnaConfigured = () => !!BASE;
export const dlnaBase = () => BASE;

const SERVICE = 'urn:schemas-upnp-org:service:ContentDirectory:1';
const CONTROL = '/ctl/ContentDir';

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A Browse as MiniDLNA parses it (upnpsoap.c): ObjectID and BrowseFlag are the two it insists on,
// BrowseFlag has to be exactly one of the two names, and StartingIndex/RequestedCount must not be
// negative. SortCriteria is left empty, which it accepts for a plain browse.
export function envelope(objectId, flag, { start = 0, count = 0, sort = '' } = {}) {
  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body><u:Browse xmlns:u="${SERVICE}">
<ObjectID>${xml(objectId)}</ObjectID>
<BrowseFlag>${flag}</BrowseFlag>
<Filter>*</Filter>
<StartingIndex>${Math.max(0, start)}</StartingIndex>
<RequestedCount>${Math.max(0, count)}</RequestedCount>
<SortCriteria>${xml(sort)}</SortCriteria>
</u:Browse></s:Body></s:Envelope>`;
}

const unxml = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&amp;/g, '&');

// MiniDLNA answers every UPnP error with HTTP 500 and puts the real reason in the fault body, so a
// bare "500" says nothing: the code and the description are what name the problem.
export function faultOf(body) {
  const s = String(body || '');
  const code = (s.match(/<errorCode>\s*(\d+)\s*<\/errorCode>/i) || [])[1] || '';
  const desc = (s.match(/<errorDescription>\s*([\s\S]*?)\s*<\/errorDescription>/i) || [])[1] || '';
  if (code || desc) return { code: code || '?', description: unxml(desc).trim() || '(بدون وصف)' };
  const text = s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? { code: '?', description: text.slice(0, 300) } : null;
}

// what a browser can play on its own, and what it cannot, so the app never shows a dead player
const OK = {
  video: ['video/mp4', 'video/webm', 'video/ogg'],
  audio: ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/flac', 'audio/webm'],
  image: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp'],
};
export function playable(mime, url) {
  const m = String(mime || '').split(';')[0].trim().toLowerCase();
  const ext = (String(url || '').match(/\.([a-z0-9]{2,5})(?:$|\?)/i) || [])[1]?.toLowerCase() || '';
  const kind = m.startsWith('video/') ? 'video' : m.startsWith('audio/') ? 'audio' : m.startsWith('image/') ? 'image' : '';
  if (kind && OK[kind].includes(m)) return { ok: true, kind };
  if (!kind) {
    if (['mp4', 'm4v', 'webm', 'ogv'].includes(ext)) return { ok: true, kind: 'video' };
    if (['mp3', 'm4a', 'aac', 'ogg', 'oga', 'wav', 'flac'].includes(ext)) return { ok: true, kind: 'audio' };
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext)) return { ok: true, kind: 'image' };
  }
  const label = m || (ext ? `.${ext}` : 'صيغة مش معروفة');
  return { ok: false, kind: kind || 'file', why: `${label} مش بيتشغل في المتصفح` };
}

function parse(didl) {
  const items = [];
  const grab = (block, tag) => { const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i')); return m ? unxml(m[1]).trim() : ''; };
  const attr = (attrs, name) => { const m = attrs.match(new RegExp(`${name}="([^"]*)"`, 'i')); return m ? unxml(m[1]) : ''; };
  for (const m of didl.matchAll(/<container\b([^>]*)>([\s\S]*?)<\/container>/gi)) {
    const id = attr(m[1], 'id');
    if (!id) continue;
    items.push({ id, parent: attr(m[1], 'parentID'), title: grab(m[2], 'dc:title') || attr(m[1], 'title') || 'فولدر', is_dir: true, cls: grab(m[2], 'upnp:class') });
  }
  for (const m of didl.matchAll(/<item\b([^>]*)>([\s\S]*?)<\/item>/gi)) {
    const id = attr(m[1], 'id');
    if (!id) continue;
    // MiniDLNA can offer more than one resource for the same item: the original and, when it has
    // thumbnails turned on, a small JPEG_TN. The small one is what a folder cover should be.
    const all = [...m[2].matchAll(/<res\b([^>]*)>([\s\S]*?)<\/res>/gi)].map((r) => ({
      url: unxml(r[2]).trim(),
      mime: ((r[1].match(/protocolInfo="([^"]*)"/i) || [])[1] || '').split(':')[2] || '',
      size: Number((r[1].match(/size="(\d+)"/i) || [])[1] || 0),
      pn: (r[1].match(/DLNA\.ORG_PN=([A-Z_]+)/i) || [])[1] || '',
    }));
    const res = m[2].match(/<res\b([^>]*)>([\s\S]*?)<\/res>/i);
    const attrs = res ? res[1] : '';
    const url = res ? unxml(res[2]).trim() : '';
    const small = all.filter((r) => r.url && r.url !== url && (r.mime.startsWith('image/') || r.pn === 'JPEG_TN'))
      .sort((a, b) => (a.pn === 'JPEG_TN' ? 0 : 1) - (b.pn === 'JPEG_TN' ? 0 : 1) || (a.size || 1e15) - (b.size || 1e15))[0];
    const thumb = small ? small.url : '';
    // protocolInfo is "http-get:*:video/mp4:*": the third field is the mime type
    const mime = ((attrs.match(/protocolInfo="([^"]*)"/i) || [])[1] || '').split(':')[2] || '';
    const size = Number((attrs.match(/size="(\d+)"/i) || [])[1] || 0);
    const duration = (attrs.match(/duration="([^"]*)"/i) || [])[1] || '';
    const date = grab(m[2], 'dc:date');
    const cls = grab(m[2], 'upnp:class');
    const p = playable(mime, url);
    items.push({
      id, parent: attr(m[1], 'parentID'), title: grab(m[2], 'dc:title') || attr(m[1], 'title') || 'ملف',
      is_dir: false, cls, url, mime, size, duration, date, kind: p.kind, playable: p.ok, why: p.why || '', thumb,
    });
  }
  return items;
}

// ---------- كاش صغير في الذاكرة ----------
// كل نداء لـMiniDLNA رحلة كاملة على الشبكة (وفي الشاشة اللي جوه البرنامج كانت بتتعمل مرتين لكل
// صورة: مرة تسأل عن الملف ومرة تنزّل الصورة). الكاش ده بيخلّي نفس السؤال ما يتكررش: نتيجة الفولدر
// بتتحفظ ثواني، والملف نفسه بيتحفظ دقايق، وأي قايمة بتتقرا بتغذّي كاش الملفات على طول — فالضغطة
// على الصورة أو الفيديو مش محتاجة تسأل MiniDLNA تاني خالص.
// قيمة الكاش قابلة للتغيير من بره: ٠ في الاختبارات اللي بتقيس مسار الخطأ، و٢٠ ثانية في التشغيل
const BROWSE_TTL = Number(process.env.MINIDLNA_CACHE_MS ?? 20000);
const ITEM_TTL = 10 * 60e3;  // ملف واحد: عشر دقايق
const BROWSE_MAX = 120, ITEM_MAX = 4000;
const browseCache = new Map();   // مفتاح: نوع الطلب + الأوبجكت + البداية + العدد
const itemCache = new Map();     // مفتاح: id الملف
const nowMs = () => Date.now();

export function forgetCache() { browseCache.clear(); itemCache.clear(); }

function rememberItem(it) {
  if (!it || !it.id) return;
  if (itemCache.size >= ITEM_MAX) itemCache.clear();
  itemCache.set(it.id, { at: nowMs(), item: it });
}
export function cachedItem(id) {
  const hit = itemCache.get(id);
  if (!hit) return null;
  if (nowMs() - hit.at > ITEM_TTL) { itemCache.delete(id); return null; }
  return hit.item;
}

/** one Browse. `flag` is BrowseDirectChildren (a folder's contents) or BrowseMetadata (one object). */
async function browseOnce(objectId, flag, { start = 0, count = 0, sort = '', timeout = 8000 } = {}) {
  if (!dlnaConfigured()) { const e = new Error('MiniDLNA is not configured'); e.code = 'DLNA_OFF'; throw e; }
  const ck = `${flag}|${objectId}|${start}|${count}|${sort}`;
  const hit = browseCache.get(ck);
  if (hit && nowMs() - hit.at < BROWSE_TTL) return { ...hit.result, cached: true };
  const body = envelope(objectId, flag, { start, count, sort });
  const req = { url: BASE + CONTROL, action: `"${SERVICE}#Browse"`, body };
  const res = await fetch(req.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPACTION: req.action },
    body,
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  if (!res.ok) {
    const fault = faultOf(text);
    const e = new Error(fault ? `MiniDLNA: ${fault.code} ${fault.description}` : `MiniDLNA answered ${res.status}`);
    e.code = 'DLNA_HTTP'; e.status = res.status; e.fault = fault; e.request = req;
    throw e;
  }
  const result = text.match(/<Result>([\s\S]*?)<\/Result>/i);
  if (!result) {
    const e = new Error('MiniDLNA sent no result');
    e.code = 'DLNA_BAD'; e.fault = faultOf(text); e.request = req; e.status = res.status;
    throw e;
  }
  const items = parse(unxml(result[1]));
  const total = Number((text.match(/<TotalMatches>(\d+)<\/TotalMatches>/i) || [])[1] || items.length);
  for (const it of items) rememberItem(it);
  if (browseCache.size >= BROWSE_MAX) browseCache.clear();
  browseCache.set(ck, { at: nowMs(), result: { items, total, request: req } });
  return { items, total, request: req };
}

export async function browse(objectId = '0', opts = {}) {
  return browseOnce(objectId, 'BrowseDirectChildren', { count: 500, ...opts });
}

/** the object itself, which is where its real resource URL and mime type come from */
export async function item(objectId, opts = {}) {
  const known = cachedItem(objectId);
  if (known) return known;
  try {
    const { items } = await browseOnce(objectId, 'BrowseMetadata', { count: 1, ...opts });
    return items.find((i) => i.id === objectId) || items[0] || null;
  } catch (e) {
    // 701 is "No such object": for a file link that is simply a 404, not a broken server
    if (e.fault && String(e.fault.code) === '701') return null;
    throw e;
  }
}

/**
 * The bytes of one item, opened on the server so the browser never needs MiniDLNA's address. Range is
 * passed straight through, which is what makes seeking inside a video work.
 */
export async function stream(objectId, { range = '', timeout = 20000, thumb = false } = {}) {
  const it = await item(objectId, { timeout });
  if (!it || !it.url) { const e = new Error('الميديا مش موجودة في MiniDLNA'); e.code = 'DLNA_NOFILE'; throw e; }
  // الكوفر بياخد النسخة الصغيرة لو MiniDLNA عنده واحدة، وأي حاجة تانية بتاخد الأصل
  if (thumb && it.thumb) it.url = it.thumb;
  // MiniDLNA writes its own address into the resource URL, which can be an interface only it can see;
  // the path is what matters, and the configured address is the one this server knows how to reach.
  let target;
  try { const u = new URL(it.url); target = BASE + u.pathname + u.search; } catch { target = it.url; }
  const headers = {};
  if (range) headers.Range = range;
  const res = await fetch(target, { headers, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
  if (!res.ok && res.status !== 206) {
    const e = new Error(`مش قادر أجيب الملف من MiniDLNA (${res.status})`);
    e.code = 'DLNA_STREAM'; e.status = res.status;
    throw e;
  }
  return { item: it, res, target };
}
