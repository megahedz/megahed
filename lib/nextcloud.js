// Nextcloud over WebDAV. The household's papers (school sheets, receipts, warranties) live there,
// and this app is the front door: every call is server-side, so the browser never sees the app password.
// Nothing here touches the disk: a file goes straight from the request into Nextcloud.
const BASE = (process.env.NEXTCLOUD_URL || '').trim().replace(/\/+$/, '');
const USER = (process.env.NEXTCLOUD_USER || '').trim();
const PASS = process.env.NEXTCLOUD_APP_PASSWORD || '';
const ROOT = (process.env.NEXTCLOUD_DIR || 'MegahedsHome').replace(/^\/+|\/+$/g, '');

export const ncConfigured = () => !!(BASE && USER && PASS);
export const ncBase = () => BASE;
export const ncRoot = () => ROOT;

const auth = () => 'Basic ' + Buffer.from(`${USER}:${PASS}`).toString('base64');
const enc = (p) => String(p).split('/').filter(Boolean).map(encodeURIComponent).join('/');
const davUrl = (rel) => `${BASE}/remote.php/dav/files/${encodeURIComponent(USER)}/${enc(ROOT + '/' + rel)}`;

function missing() { const e = new Error('Nextcloud is not connected'); e.code = 'NC_OFFLINE'; return e; }

async function dav(method, rel, { body, headers = {}, timeout = 20000 } = {}) {
  if (!ncConfigured()) throw missing();
  const res = await fetch(davUrl(rel), {
    method,
    headers: { Authorization: auth(), ...headers },
    body,
    signal: AbortSignal.timeout(timeout),
  });
  return res;
}

// make every folder on the way, ignoring "already there" (405) and "no parent" (409 retried by the caller)
async function ensureDir(rel) {
  const parts = String(rel).split('/').filter(Boolean);
  let cur = '';
  for (const p of parts) {
    cur = cur ? `${cur}/${p}` : p;
    const res = await dav('MKCOL', cur);
    if (!res.ok && res.status !== 405 && res.status !== 301) throw new Error(`MKCOL ${cur} failed: ${res.status}`);
  }
}

export async function putFile(rel, data, mime = 'application/octet-stream') {
  const dir = rel.split('/').slice(0, -1).join('/');
  if (dir) await ensureDir(dir);
  const res = await dav('PUT', rel, { body: data, headers: { 'Content-Type': mime }, timeout: 60000 });
  if (!res.ok) throw new Error(`PUT ${rel} failed: ${res.status}`);
  return true;
}

export async function getFile(rel) {
  const res = await dav('GET', rel, { timeout: 60000 });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${rel} failed: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return { data: buf, mime: res.headers.get('content-type') || 'application/octet-stream' };
}

export async function delFile(rel) {
  const res = await dav('DELETE', rel);
  if (!res.ok && res.status !== 404) throw new Error(`DELETE ${rel} failed: ${res.status}`);
  return true;
}

// one level under `rel`, names and sizes only: enough for a listing screen
export async function listDir(rel = '') {
  const res = await dav('PROPFIND', rel, { headers: { Depth: '1', 'Content-Type': 'application/xml' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:getcontentlength/><d:getcontenttype/><d:resourcetype/><d:getlastmodified/></d:prop></d:propfind>' });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`PROPFIND ${rel} failed: ${res.status}`);
  const xml = await res.text();
  const out = [];
  for (const m of xml.matchAll(/<(?:d:)?response>([\s\S]*?)<\/(?:d:)?response>/g)) {
    const block = m[1];
    const href = (block.match(/<(?:d:)?href>([\s\S]*?)<\/(?:d:)?href>/) || [])[1] || '';
    const name = decodeURIComponent((block.match(/<(?:d:)?displayname>([\s\S]*?)<\/(?:d:)?displayname>/) || [])[1] || '');
    const size = Number((block.match(/<(?:d:)?getcontentlength>(\d+)<\/(?:d:)?getcontentlength>/) || [])[1] || 0);
    const mime = (block.match(/<(?:d:)?getcontenttype>([\s\S]*?)<\/(?:d:)?getcontenttype>/) || [])[1] || '';
    const isDir = /<(?:d:)?collection\s*\/>/.test(block);
    if (!name || isDir) continue;
    out.push({ name, size, mime, href });
  }
  return out;
}
