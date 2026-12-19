// شاشة «السيرفر»: أرقام اللابتوب اللي البرنامج نفسه شغال عليه.
//
// الأرقام مش بتتقري من جوه الحاوية: mh-monitor.sh بيشتغل على السيرفر (systemd) وبيقرا /proc
// و/sys و`docker ps`، وبيّكتب ملف صغير في /var/lib/megaheds-monitor/status.json. الحاوية
// بتشوف الملف ده بس (mount للقراءة)، فمفيش docker socket ولا صلاحيات زيادة جوه حاجة منشورة
// على الإنترنت.
//
// والقاعدة هنا زي شريط «دلوقتي»: مفيش رقم مخترع. لو الملف مش موجود، أو مش مقروء، أو أقدم من
// دقيقتين، الشاشة بتقول كده بدل ما تعرض قراءة قديمة كأنها دلوقتي.
import fs from 'node:fs/promises';

export const STATUS_PATH = process.env.MONITOR_STATUS || '/monitor/status.json';
// القراءة كل ٣٠ ثانية، فدقيقتين = ٤ قرايات فايتة: بعد كده الرقم قديم ولازم يتقال
export const STALE_MS = 2 * 60e3;
export const INSTALL_CMD = 'cd /opt/megaheds-home && sudo bash deploy/monitor/install.sh';

const missing = (why, extra = {}) => ({
  ok: false, why, install: INSTALL_CMD, path: STATUS_PATH, ...extra,
});

export async function serverStatus() {
  let raw;
  try {
    raw = await fs.readFile(STATUS_PATH, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') {
      return missing('المراقبة لسه مش متظبطة على السيرفر: مفيش قراءة بتتكتب.');
    }
    return missing('مش قادر أقرا قراءة السيرفر.', { detail: String(e.code || e.message) });
  }

  let j;
  try { j = JSON.parse(raw); } catch { return missing('ملف القراءة مش سليم (JSON غلط).'); }
  if (!j || j.ok === false || !Number.isFinite(Number(j.ts))) return missing('ملف القراءة مش سليم.');

  const ageMs = Math.max(0, Date.now() - Number(j.ts));
  return {
    ...j,
    ok: true,
    age_s: Math.round(ageMs / 1000),
    stale: ageMs > STALE_MS,
  };
}
