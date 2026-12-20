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
export const configured = () => !!parseKey();
export const SETUP = {
  why: 'خزنة المستندات محتاجة مفتاح تشفير في .env، والملف بيتشفر بيه ومش بيتقرا من غيره.',
  cmd: 'openssl rand -hex 32',
  steps: [
    'شغّل الأمر ده مرة واحدة وانسخ الناتج (٦٤ حرف):',
    'حطّه في .env كسطر DOCS_KEY=<الناتج>',
    'ضيف الـ volume في docker-compose: docs:/data/docs، وبعدين sudo docker compose up -d',
    'احفظ نسخة من المفتاح بره السيرفر (مدير باسوردات مثلًا): ضياعه معناه إن كل المستندات بقت مش مقروءة.',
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
export async function writeEncrypted(rel, source) {
  const key = parseKey();
  if (!key) throw Object.assign(new Error('docs-key'), { friendly: 'خزنة المستندات محتاجة DOCS_KEY في .env.' });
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
  const key = parseKey();
  if (!key) throw Object.assign(new Error('docs-key'), { friendly: 'خزنة المستندات محتاجة DOCS_KEY في .env.' });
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
