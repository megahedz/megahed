// MiniDLNA over UPnP: our server asks the ContentDirectory service what is in a folder and hands
// the app a direct link for each item. Nothing is proxied: the browser plays the file from the
// MiniDLNA address itself, which is why the media plays at home and not from outside the house.
const BASE = (process.env.MINIDLNA_URL || '').trim().replace(/\/+$/, '');

export const dlnaConfigured = () => !!BASE;
export const dlnaBase = () => BASE;

const SOAP_ACTION = 'urn:schemas-upnp-org:service:ContentDirectory:1#Browse';
function envelope(objectId, count) {
  return `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body><u:Browse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">
<ObjectID>${objectId}</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter>
<StartingIndex>0</StartingIndex><RequestedCount>${count}</RequestedCount><SortCriteria></SortCriteria>
</u:Browse></s:Body></s:Envelope>`;
}

const unxml = (s) => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d))).replace(/&amp;/g, '&');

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
    const res = m[2].match(/<res\b([^>]*)>([\s\S]*?)<\/res>/i);
    const attrs = res ? res[1] : '';
    const url = res ? unxml(res[2]).trim() : '';
    // protocolInfo is "http-get:*:video/mp4:*": the third field is the mime type
    const mime = ((attrs.match(/protocolInfo="([^"]*)"/i) || [])[1] || '').split(':')[2] || '';
    const size = Number((attrs.match(/size="(\d+)"/i) || [])[1] || 0);
    const duration = (attrs.match(/duration="([^"]*)"/i) || [])[1] || '';
    const cls = grab(m[2], 'upnp:class');
    const p = playable(mime, url);
    items.push({
      id, parent: attr(m[1], 'parentID'), title: grab(m[2], 'dc:title') || attr(m[1], 'title') || 'ملف',
      is_dir: false, cls, url, mime, size, duration, kind: p.kind, playable: p.ok, why: p.why || '',
    });
  }
  return items;
}

export async function browse(objectId = '0', { count = 300, timeout = 8000 } = {}) {
  if (!dlnaConfigured()) { const e = new Error('MiniDLNA is not configured'); e.code = 'DLNA_OFF'; throw e; }
  const res = await fetch(`${BASE}/ctl/ContentDir`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPACTION: `"${SOAP_ACTION}"` },
    body: envelope(objectId, count),
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) { const e = new Error(`MiniDLNA answered ${res.status}`); e.code = 'DLNA_HTTP'; e.status = res.status; throw e; }
  const xml = await res.text();
  const result = xml.match(/<Result>([\s\S]*?)<\/Result>/i);
  if (!result) { const e = new Error('MiniDLNA sent no result'); e.code = 'DLNA_BAD'; throw e; }
  const items = parse(unxml(result[1]));
  const total = Number((xml.match(/<TotalMatches>(\d+)<\/TotalMatches>/i) || [])[1] || items.length);
  return { items, total };
}
