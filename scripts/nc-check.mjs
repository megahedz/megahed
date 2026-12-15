// Does the files screen really work? This runs the same code the app runs, against the same
// credentials, and prints one line per thing that can be wrong. Run it inside the app container:
//   sudo docker compose --project-directory /opt/megaheds-home exec -T app node scripts/nc-check.mjs
// Nothing here prints the app password, and the test file it writes is deleted before it exits.
import { ncConfigured, ncBase, ncRoot, putFile, getFile, delFile } from '../lib/nextcloud.js';

const B = ncBase();
const U = (process.env.NEXTCLOUD_USER || '').trim();
const P = process.env.NEXTCLOUD_APP_PASSWORD || '';
let bad = 0;
// undici hides the real reason a few levels down, and a dual-stack refusal arrives as an AggregateError
function code(e) {
  const seen = new Set(); const q = [e];
  while (q.length) {
    const x = q.shift();
    if (!x || typeof x !== 'object' || seen.has(x)) continue;
    seen.add(x);
    if (typeof x.code === 'string' && x.code) return x.code;
    for (const k of ['cause', 'errors']) {
      const v = x[k];
      if (Array.isArray(v)) q.push(...v); else if (v) q.push(v);
    }
  }
  return '';
}
const ok = (m) => console.log('  ok    ' + m);
const no = (m) => { console.log('  خطأ  ' + m); bad++; };

console.log('فحص نكلاود');
console.log('  العنوان  ' + (B || '(فاضي)'));
console.log('  المستخدم ' + (U || '(فاضي)'));
console.log('  التوكن   ' + (P ? `${P.length} حرف` : '(فاضي)'));
console.log('  الفولدر  ' + ncRoot());

if (!ncConfigured()) {
  no('واحد من NEXTCLOUD_URL و NEXTCLOUD_USER و NEXTCLOUD_APP_PASSWORD فاضي في .env، والبرنامج مش هيقدر يرفع حاجة.');
  process.exit(1);
}

// 1. is there a Nextcloud at that address at all
let status = null;
try {
  const r = await fetch(B + '/status.php', { signal: AbortSignal.timeout(10000) });
  const t = await r.text();
  try { status = JSON.parse(t); } catch { status = null; }
  if (r.ok && status && status.installed) ok(`نكلاود شغال، نسخة ${status.versionstring || status.version || '؟'}`);
  else no(`العنوان بيرد (${r.status}) بس مش نكلاود متسطّب. ${String(t).slice(0, 120)}`);
} catch (e) {
  const c = code(e);
  if (c === 'ECONNREFUSED') no(`مفيش حاجة بترد على ${B}: الخدمة واقفة أو البورت غلط.`);
  else if (c === 'ENOTFOUND' || c === 'EAI_AGAIN') no(`الاسم في ${B} مش بيتحل من جوه الكونتينر.`);
  else if (c === 'CERT_HAS_EXPIRED' || c === 'DEPTH_ZERO_SELF_SIGNED_CERT' || c === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') no(`شهادة https بتاعة ${B} مش مقبولة (${c}).`);
  else no(`مش قادر أوصل ${B}${c ? ` (${c})` : ''}.`);
}

// 2. the app password, over the same WebDAV path the app uses
const dav = `${B}/remote.php/dav/files/${encodeURIComponent(U)}/`;
const auth = { Authorization: 'Basic ' + Buffer.from(`${U}:${P}`).toString('base64') };
try {
  const r = await fetch(dav, { method: 'PROPFIND', headers: { ...auth, Depth: '0' }, redirect: 'manual', signal: AbortSignal.timeout(15000) });
  if (r.status === 207) ok('التوكن مقبول والحساب موجود.');
  else if (r.status === 401) no('نكلاود رفض المستخدم أو التوكن: اتأكد إن NEXTCLOUD_USER هو اسم الدخول، والتوكن من Settings ← Security (باسورد تطبيق، مش باسورد الحساب).');
  else if (r.status === 404) no(`الحساب «${U}» مش موجود على السيرفر ده.`);
  else if (r.status >= 300 && r.status < 400) no(`العنوان بيرد بتحويل (${r.status}) لـ ${r.headers.get('location') || '؟'}، وده بيضيّع التوكن. اكتب العنوان النهائي في NEXTCLOUD_URL.`);
  else no(`رد غير متوقع على WebDAV: ${r.status}.`);
} catch (e) { const c = code(e); no(`WebDAV مش راد${c ? ` (${c})` : ''}.`); }

// 3. write, read and delete a file of our own, so an upload can't fail on a permission or quota problem
if (!bad) {
  const rel = `${ncRoot()}/.nc-check.txt`;
  const body = Buffer.from('megaheds-home check ' + new Date().toISOString());
  try {
    await putFile(rel, body, 'text/plain');
    ok('الكتابة شغالة (رفعت ملف تجربة).');
    const got = await getFile(rel);
    if (got && got.data.length === body.length) ok('القراءة شغالة.');
    else no('الملف اترفع بس اللي رجع مختلف.');
    await delFile(rel);
    ok('المسح شغال، وملف التجربة اتشال.');
  } catch (e) {
    const m = String(e.message || e);
    if (/507/.test(m)) no('المساحة في نكلاود خلصت (507).');
    else if (/403/.test(m)) no('التوكن مش مسموح له يكتب (403).');
    else no('الرفع فشل: ' + m);
  }
}

console.log(bad ? '\nالنتيجة: لسه فيه مشكلة، شوف السطور اللي فوق.' : '\nالنتيجة: تمام، شاشة الملفات هتشتغل.');
process.exit(bad ? 1 : 0);
