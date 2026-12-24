// مسارات تطبيق الموبايل: نسخته وملفه.
// الشل بيسأل «فيه نسخة أحدث من اللي أنا شغال بيها؟» وياخد الملف من نفس السيرفر اللي هو متصل بيه،
// بدل ما ينزل من صفحة 8091 بإيده. الأرقام بتتكتب وقت البناء في android/build/latest.json.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export function appRoutes({ route, HttpError, BUILD_SHA, rootDir }) {
  const APK_DIR = process.env.MH_APK_DIR || path.join(rootDir, 'android', 'build');
  const apkLatest = () => {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(APK_DIR, 'latest.json'), 'utf8'));
      const file = path.basename(String(j.file || ''));            // basename: مفيش طلوع بره المجلد
      const full = path.join(APK_DIR, file);
      if (!file || !fs.existsSync(full)) return null;
      const st = fs.statSync(full);
      if (!st.isFile() || st.size < 10000) return null;
      return { file, full, size: st.size, sha: String(j.sha || ''), code: Number(j.code || 0), cert: String(j.cert || ''), built_at: String(j.built_at || st.mtime.toISOString()) };
    } catch { return null; }
  };
  // الريل المنشور: رقم البناء والرابط والبصمة، بيتكتبوا مع كل نشرة. البصمة بتتقرا من هنا
  // (سيرفره) مش من جنب الملف، وإلا التحقق مابيثبتش حاجة.
  // مسار الريل قابل للتغيير في التست بس، عشان يجرّب «الريل أحدث» و«السيرفر أحدث» من غير ما يلمس ملف النشرة الحقيقي.
  const RELEASE_FILE = process.env.MH_RELEASE_FILE || path.join(rootDir, 'deploy', 'apk-release.json');
  const apkRelease = () => {
    try {
      const j = JSON.parse(fs.readFileSync(RELEASE_FILE, 'utf8'));
      if (!j.url || !j.sha256 || !Number(j.code)) return null;
      return { url: String(j.url), sha256: String(j.sha256), code: Number(j.code), commit: String(j.commit || ''), size: Number(j.size || 0) };
    } catch { return null; }
  };

  // حالة تطبيق الموبايل: آخر نسخة اتبنت على السيرفر، أو سبب آخر فشل — الاتنين من مجلد البناء
  async function apkState() {
    const a = apkLatest();
    let error = '';
    try { error = (await fsp.readFile(path.join(APK_DIR, 'build-error.txt'), 'utf8')).trim().slice(0, 300); } catch { /* مفيش */ }
    if (!a) return { known: false, error };
    return { known: true, file: a.file, sha: a.sha, code: a.code, size: a.size, built_at: a.built_at, error };
  }

  route('GET', '/api/app/version', {}, async () => {
    const a = apkLatest();
    // الكوميت اللي السيرفر شغال بيه دلوقتي: لو الريل أحدث منه، التطبيق بيقوله بدل ما ينزّل
    // نسخة أقدم من اللي شغالة (حصلت مرة وضيّعت يوم).
    const running = BUILD_SHA || null;
    const rel = apkRelease();
    // مين الأحدث: اللي على السيرفر ولا الريل؟ لو الريل أحدث (الأوتوبيلد واقف مثلاً) بناخده.
    if (rel && (!a || rel.code > a.code)) {
      const behindRel = !!(running && rel.commit && !running.startsWith(rel.commit) && !rel.commit.startsWith(running));
      return {
        available: true, code: rel.code, sha: rel.commit || null, size: rel.size, cert: null, built_at: null,
        url: rel.url, file_sha256: rel.sha256, running, behind: behindRel, source: 'release',
      };
    }
    if (!a) return { available: false, code: 0, sha: null, size: 0, url: null, running };
    // بصمة الملف نفسه: التطبيق بيتحقق منها قبل التسطيب، مش بيثق في الطول بس
    let fileSha = null;
    try { fileSha = crypto.createHash('sha256').update(fs.readFileSync(a.full)).digest('hex'); } catch { /* الملف اتقري قبل شوية */ }
    const behind = !!(running && a.sha && !running.startsWith(a.sha) && !a.sha.startsWith(running));
    return {
      available: true, code: a.code, sha: a.sha, size: a.size, cert: a.cert, built_at: a.built_at,
      url: '/api/app/apk', file_sha256: fileSha, running, behind, source: 'server',
    };
  });
  route('GET', '/api/app/apk', {}, async ({ res }) => {
    const a = apkLatest();
    if (!a) throw new HttpError(404, 'مفيش نسخة جاهزة على السيرفر');
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': a.size,
      'Content-Disposition': `attachment; filename="${a.file}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    await new Promise((ok, no) => {
      const st = fs.createReadStream(a.full);
      st.on('error', no); res.on('finish', ok); res.on('close', ok);
      st.pipe(res);
    });
  });

  return { apkState };
}
