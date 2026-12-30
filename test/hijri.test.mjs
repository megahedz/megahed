// التاريخ الهجري في الودجت: بيتحسب على السيرفر بتقويم أم القرى (نفس اللي جوجل والهيئة المصرية
// بيستخدموه)، وبيوصل جدول لأربعين يوم عشان الودجت يقلب لوحده عند منتصف الليل من غير نت.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4880 + Math.floor(Math.random() * 30);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0' });
const him = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });
  const w = (await him('GET', '/api/widget')).body;
  assert.ok(w.hijri && typeof w.hijri === 'object', 'البايلود فيه جدول التاريخ الهجري');
  const days = Object.keys(w.hijri).sort();
  assert.ok(days.length >= 40, `الجدول فيه ٤٠ يوم على الأقل (${days.length})`);
  assert.equal(days[0], w.day, 'وأول يوم فيه هو النهارده');
  // أرقام عربية-هندية وشهر بالاسم العربي وسنة
  for (const d of days.slice(0, 3)) {
    assert.match(w.hijri[d], /^[٠-٩]+ [\u0600-\u06FF ]+ [٠-٩]+$/, `صيغة التاريخ: ${w.hijri[d]}`);
  }
  // التسلسل: كل يوم بعده بيزيد يوم واحد (أو يبدأ شهر جديد بـ١)
  for (let i = 1; i < days.length; i++) {
    const prev = w.hijri[days[i - 1]].split(' ');
    const cur = w.hijri[days[i]].split(' ');
    const pn = Number(prev[0].replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
    const cn = Number(cur[0].replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
    assert.ok(cn === pn + 1 || (cn === 1 && cur[1] !== prev[1]), `${days[i]}: ${w.hijri[days[i]]} بعد ${w.hijri[days[i - 1]]}`);
  }
  ok('جدول التاريخ الهجري: ٤٠+ يوم، أرقام عربية، شهور بالاسم، وكل يوم بيزيد واحد');

  // التاريخ النهارده (٣٠ ديسمبر ٢٠٢٦ = ٢١ رجب ١٤٤٨ حسب تقويم الهيئة/جوجل)
  assert.equal(w.hijri['2026-12-30'], '٢١ رجب ١٤٤٨', `تاريخ النهارده: ${w.hijri['2026-12-30']}`);
  assert.equal(w.hijri['2026-12-31'], '٢٢ رجب ١٤٤٨', 'وبكرة ٢٢ رجب');
  ok('التاريخ مطابق للمصدر الرسمي: ٣٠ ديسمبر = ٢١ رجب، ٣١ ديسمبر = ٢٢ رجب');
} finally {
  srv.kill(); await db.drop();
}
