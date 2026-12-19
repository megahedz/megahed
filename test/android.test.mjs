// القشرة بتاعت الموبايل: الحاجات اللي بتخلي التذكيرات توصل، وبتتكسر في صمت لو اتغيّرت.
// مش اختبار للأندرويد نفسه — دي فحوص على الملفات: المانيفست بيدي كل إذن لنوع الخدمة اللي بيعلنه،
// والبرنامج بيشغّل خدمة التذكيرات مع كل فتحة (تحديث الـAPK بيقتل العملية، والخدمة لازم ترجع لوحدها)،
// والخدمة بتسأل السيرفر عن اللي مستني، والشاشة بتقول الحقيقة لما الخدمة تكون واقفة.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const man = read('android/app/src/main/AndroidManifest.xml');
const svc = read('android/app/src/main/java/eg/megahed/home/ReminderService.java');
const main = read('android/app/src/main/java/eg/megahed/home/MainActivity.java');
const boot = read('android/app/src/main/java/eg/megahed/home/BootReceiver.java');
const build = read('android/build.sh');
const page = read('public/app.js');

// 1. كل نوع خدمة في المقدمة بيعلنه المانيفست لازم يبقى معاه إذنه.
//    أندرويد ١٤ بيرفض startForeground من غير الإذن، وبيرفضه برمي استثناء: الخدمة كانت بتقف في صمت.
const types = [...man.matchAll(/foregroundServiceType="([^"]+)"/g)].flatMap((m) => m[1].split('|'));
assert.ok(types.includes('dataSync'), 'خدمة التذكيرات بتعلن نوع dataSync');
for (const t of types) {
  const perm = 'android.permission.FOREGROUND_SERVICE_' + t.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
  assert.ok(man.includes(perm), `المانيفست بيعلن نوع ${t} ولازم يعلن إذنه ${perm}`);
}
assert.match(build, /--target-sdk-version 34/, 'التارجت ٣٤، يعني قواعد أندرويد ١٤ سارية');
assert.ok(man.includes('android.permission.POST_NOTIFICATIONS'), 'إذن الإشعارات نفسه');

// 2. الخدمة بتسأل السيرفر بنفس المسار اللي الويب بيستخدمه، وبالتوكن، وكل دقيقة
assert.ok(svc.includes('/api/reminders/due'), 'الخدمة بتسأل /api/reminders/due');
assert.ok(svc.includes('Authorization", "Bearer '), 'وبتوكن الجهاز، من غير كوكي');
assert.match(svc, /EVERY_MS = 60_000/, 'وكل دقيقة');
assert.ok(svc.includes('key + "@" + d'), 'وكل تذكير بيتسجّل مرة واحدة في اليوم');

// 3. الخدمة بترجع لوحدها: مع كل فتحة للبرنامج، ومع إقلاع الموبايل، ومع تفعيل التنبيهات
assert.ok(main.includes('if (!Prefs.of(this).getString("token", "").isEmpty()) startReminders();'),
  'البرنامج بيشغّل الخدمة في كل فتحة، مش بس لما التوكن يتغيّر');
assert.ok(boot.includes('ReminderService.class'), 'وبعد إقلاع الموبايل');
assert.ok((main.match(/startReminders\(\)/g) || []).length >= 3, 'وكل الطرق بتعدي على نفس الدالة');
assert.ok(main.includes('getBoolean("notify_on", false)) return;'), 'ومفتاح التنبيهات هو اللي بيقرر: مقفول يعني مفيش خدمة');

// 4. فشل startForeground مابقاش بيقتل الخدمة في صمت
assert.ok(!/startForeground\([\s\S]{0,400}stopSelf\(\)/.test(svc), 'مفيش stopSelf بعد فشل startForeground');
assert.ok(svc.includes('FOREGROUND_SERVICE_TYPE_DATA_SYNC'), 'وبتحاول بالنوع الأول');

// 5. الشاشة بتقول الحقيقة: «شغالة» معناها الخدمة شغالة فعلًا، وفيه سطر بيوري آخر مرة سألت السيرفر
assert.ok(main.includes('return ReminderService.RUNNING ? "on" : "stalled";'), 'الحالة بتحكي عن الخدمة نفسها');
assert.ok(main.includes('public String diag()'), 'وفيه تشخيص للسلسلة كلها');
assert.ok(page.includes("'stalled'"), 'والصفحة عارفة حالة «الخدمة واقفة»');
assert.ok(page.includes('shellDiag'), 'وبتوري آخر مرة الخدمة سألت السيرفر');

console.log('ok القشرة: أذون الخدمة، وخدمة التذكيرات بترجع لوحدها بعد أي تحديث، والشاشة بتقول الحقيقة');
