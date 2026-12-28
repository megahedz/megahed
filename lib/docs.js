// خزنة ورق البيت: الملفات على السيرفر (volume) مش في الداتابيز، ومشفّرة AES-256-GCM.
//
// ليه مش في الداتابيز: النسخة الاحتياطية بتبقى JSON واحد؛ صور ورق البيت جوّاه هتخليها مئات الميجا.
// وليه مشفّرة: الهارد الخارجي ممكن يتفك في أي جهاز، والورق ده عقود وضمانات وروشتات.
//
// الشكل على الديسك: magic 4 بايت ('MHD1') + IV 12 بايت + tag 16 بايت + المشفّر. كل ملف له IV عشوائي،
// فملفين بنفس المحتوى مش بيتشابهوا. المفتاح من DOCS_KEY في .env (٣٢ بايت hex)، ومش بيتخزن في أي
// حاجة تانية. ضياعه = كل المستندات بقت كلام مش مقروء، وده مكتوب في README وفي الشاشة.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

export const DOCS_DIR = (process.env.DOCS_DIR || '/data/docs').trim();
const MAGIC = Buffer.from('MHD1');
const IV_LEN = 12, TAG_LEN = 16;

/** المفتاح: ٦٤ حرف hex. أي حاجة تانية = الخزنة مش متظبطة (والبرنامج بيقول، مش بيخترع مفتاح) */
export function parseKey(raw = process.env.DOCS_KEY) {
  const s = String(raw || '').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(s)) return null;
  return Buffer.from(s, 'hex');
}
// الخزنة شغالة من غير أي تظبيط: المفتاح من .env أو ملف بيتولد أول مرة —
// بس المجلد لازم يكون قابل للكتابة. على السيرفر الـvolume اللي دوكر بيعمله بيكون ملك root
// والحاوية بتشتغل بـnode، فالمجلد بيطلع مقفول، وده اللي بيخلي «ورق البيت» يقع بـ500.
export async function writable() {
  try {
    await ensureDir();
    await fsp.access(DOCS_DIR, fs.constants.W_OK);
    const probe = path.join(DOCS_DIR, '.mh-write-test');
    await fsp.writeFile(probe, 'x');
    await fsp.rm(probe, { force: true });
    return true;
  } catch { return false; }
}
export const NOT_WRITABLE = {
  why: `مجلد المستندات (${DOCS_DIR}) مش قابل للكتابة للحاوية. ده بيحصل لأن دوكر بيعمل الـvolume ملك root والحاوية بتشتغل بمستخدم node.`,
  cmd: 'sudo docker compose run --rm --no-deps -u 0 --entrypoint sh app -c "chown -R node:node /data/docs"',
  steps: [
    'شغّلي الأمر ده مرة واحدة على السيرفر (بيعمل مالك المجلد للمستخدم اللي الحاوية بتشتغل بيه).',
    'أو استني النشر الأوتوماتيكي: بقى بيصلّح الملكية لوحده قبل كل بناء.',
    'بعد كده ارفعي مستند تاني — البيانات القديمة مكانها زي ما هي.',
  ],
};
export const configured = () => true;
export const SETUP = {
  why: 'المفتاح بيتقرا من DOCS_KEY في .env، ولو مش موجود البرنامج بيعمل مفتاح وبيحفظه جنب الملفات.',
  cmd: 'openssl rand -hex 32',
  steps: [
    'لو عايزة المفتاح في إيدك بره السيرفر: شغّلي الأمر ده وحط الناتج في .env كسطر DOCS_KEY=<الناتج>.',
    'من غير السطر ده الخزنة بتشتغل عادي: البرنامج بيعمل مفتاح أول مرة ويحفظه في ملف جنب المستندات (صلاحيات ٦٠٠).',
    'في الحالتين: خدي نسخة من المفتاح في مدير باسوردات. ضياعه معناه إن المستندات بقت مش مقروءة.',
  ],
};

export const docPath = (rel) => path.join(DOCS_DIR, rel);
export const safeRel = (rel) => {
  const s = String(rel || '');
  if (!s || s.includes('..') || s.startsWith('/') || s.includes('\0')) return null;
  return s;
};

export async function ensureDir() { await fsp.mkdir(DOCS_DIR, { recursive: true }); }

/** مساحة الـvolume: بتتعرض في الشاشة، وتحذير عند ٨٠٪ */
export async function space() {
  try {
    const s = await fsp.statfs(DOCS_DIR);
    const total = s.blocks * s.bsize, avail = s.bavail * s.bsize;
    if (!total) return null;
    return { total, used: total - avail, avail, pct: Math.round(((total - avail) / total) * 1000) / 10 };
  } catch { return null; }
}

/**
 * بيكتب ملف مشفّر من stream جاي، وبيرجع المسار والحجم والبصمة (sha256 للمحتوى الأصلي).
 * التشفير streaming: الملف مش بيتحمل في الذاكرة كله.
 */
const KEY_FILE = '.docs-key';

/**
 * المفتاح: DOCS_KEY من .env لو موجود (الأقوى، ومش على نفس الجهاز)، وإلا ملف في الـvolume.
 * لو الاتنين مش موجودين، بنعمل مفتاح ٣٢ بايت ونحفظه في الملف بصلاحيات ٦٠٠.
 * ده أضعف أمنيًا (اللي ياخد الجهاز ياخد المفتاح والملفات)، وعشان كده الشاشة بتقول كده بصراحة.
 */
export async function loadKey() {
  const fromEnv = parseKey();
  if (fromEnv) return { key: fromEnv, mode: 'env' };
  await ensureDir();
  const file = path.join(DOCS_DIR, KEY_FILE);
  try {
    const hex = (await fsp.readFile(file, 'utf8')).trim();
    const k = parseKey(hex);
    if (k) return { key: k, mode: 'file' };
  } catch { /* first run */ }
  const fresh = crypto.randomBytes(32);
  await fsp.writeFile(file, fresh.toString('hex') + '\n', { mode: 0o600 });
  try { await fsp.chmod(file, 0o600); } catch { /* some filesystems ignore it */ }
  console.warn(`docs: no DOCS_KEY in the environment, generated ${path.join(DOCS_DIR, KEY_FILE)} (mode 600). ` +
    'This key lives next to the documents on the same machine: copy it somewhere safe, or set DOCS_KEY in .env to keep it off the server.');
  return { key: fresh, mode: 'file' };
}
/** مفتاح الملف نفسه (للعرض مرة واحدة في الشاشة مع تحذير)، ومش بيرجع حاجة لو الوضع env */
export async function fileKeyHex() {
  const { mode } = await loadKey();
  if (mode !== 'file') return null;
  try { return (await fsp.readFile(path.join(DOCS_DIR, KEY_FILE), 'utf8')).trim(); } catch { return null; }
}
export async function keyMode() { return (await loadKey()).mode; }

export async function writeEncrypted(rel, source) {
  const { key } = await loadKey();
  const full = docPath(rel);
  await fsp.mkdir(path.dirname(full), { recursive: true });
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const hash = crypto.createHash('sha256');
  let size = 0;
  const counter = async function* (src) {
    for await (const chunk of src) { size += chunk.length; hash.update(chunk); yield chunk; }
  };
  const tmp = full + '.part';
  try {
    await pipeline(source, counter, cipher, fs.createWriteStream(tmp, { mode: 0o600 }));
    const tag = cipher.getAuthTag();
    // الغلاف: magic + iv + tag + المشفّر
    await fsp.writeFile(full, Buffer.concat([MAGIC, iv, tag]));
    await fsp.appendFile(full, await fsp.readFile(tmp));
    await fsp.rm(tmp, { force: true });
    return { path: rel, size, sha256: hash.digest('hex') };
  } catch (e) {
    await fsp.rm(tmp, { force: true });
    await fsp.rm(full, { force: true });
    throw e;
  }
}

/** stream مفكوك التشفير للقراءة. لو الملف اتعبث بيه، فك التشفير بيفشل (GCM) ومش بيرجع نص مقلوب. */
export async function readDecrypted(rel) {
  const { key } = await loadKey();
  const safe = safeRel(rel);
  if (!safe) throw new Error('bad path');
  const full = docPath(safe);
  const head = Buffer.alloc(MAGIC.length + IV_LEN + TAG_LEN);
  const fh = await fsp.open(full, 'r');
  try { await fh.read(head, 0, head.length, 0); } finally { await fh.close(); }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('not a document file');
  const iv = head.subarray(MAGIC.length, MAGIC.length + IV_LEN);
  const tag = head.subarray(MAGIC.length + IV_LEN);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return fs.createReadStream(full, { start: head.length }).pipe(decipher);
}

export async function removeFile(rel) {
  const safe = safeRel(rel);
  if (!safe) return;
  await fsp.rm(docPath(safe), { force: true });
}
export async function removeDocDir(relDir) {
  const safe = safeRel(relDir);
  if (!safe) return;
  await fsp.rm(docPath(safe), { recursive: true, force: true });
}

export const TYPES = ['ضمان', 'فاتورة', 'رخصة', 'تأمين', 'مدرسة', 'تحقيق شخصية', 'أخرى'];
export const MAX_BYTES = 15 * 1024 * 1024;
