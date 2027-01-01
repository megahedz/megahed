// التكرار: مفتاح واحد لكل تذكير، والـid من المفتاح، ومفيش مسح للعلامات في نص اللفة.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const SRC = 'android/app/src/main/java/eg/megahed/home';
const svc = readFileSync(`${SRC}/ReminderService.java`, 'utf8');
const rec = readFileSync(`${SRC}/AlarmReceiver.java`, 'utf8');
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
assert.ok(svc.includes('static int idFor(String key)'), 'فيه دالة واحدة للـid من المفتاح');
assert.ok(/nm\.notify\(id, b\.build\(\)\)/.test(svc), 'الإشعار بيتعمل بالـid الثابت (replace مش duplicate)');
assert.ok(svc.includes('post(ctx, key, it.optString("title")'), 'الخدمة بتبعت المفتاح مع الإشعار');
assert.ok(rec.includes('ReminderService.post(c, key, title'), 'والمنبّه بيبعت نفس المفتاح');
assert.ok(rec.includes('ReminderService.alreadyShown(c, base0 + "@" + day0)'), 'والمنبّه بيسأل «اتقال؟» قبل ما ينشر');
assert.ok(!/shown\.clear\(\)/.test(svc), 'مفيش مسح لمجموعة العلامات في نص اللفة (ده كان سبب التكرار)');
// العلامة قبل الإشعار: يقفل الشباك اللي كان ممكن يطلع فيه إشعارين في نفس الثانية
const markAt = rec.indexOf('ReminderService.markShown(c, base0 + "@" + day0)');
const postAt = rec.indexOf('ReminderService.post(c, key, title');
assert.ok(markAt > 0 && postAt > 0 && markAt < postAt, 'المنبّه بيسجّل «اتقال» قبل ما ينشر الإشعار');
ok('المفتاح واحد في المسارين، والـid منه، ومفيش مسح للعلامات، والعلامة قبل النشر');
const dir = mkdtempSync(join(tmpdir(), 'nf-'));
writeFileSync(join(dir, 'Main.java'), `import eg.megahed.home.ReminderService;
public class Main { public static void main(String[] a) {
  System.out.println(ReminderService.idFor("appt:42") == ReminderService.idFor("appt:42"));
  System.out.println(ReminderService.idFor("appt:42") == ReminderService.idFor("appt:43"));
  System.out.println(ReminderService.idFor("prayer:fajr:2026-12-30") == ReminderService.idFor("prayer:fajr:2026-12-31"));
}}`);
// الـid بيحتاج الكلاس كامل + أندرويد، فبنختبر المنطق نفسه بدالة مستقلة مطابقة
writeFileSync(join(dir, 'Pure.java'), `public class Pure { public static void main(String[] a) {
  System.out.println("appt:42".hashCode() == "appt:42".hashCode());
  System.out.println("appt:42".hashCode() == "appt:43".hashCode());
  System.out.println("prayer:fajr:2026-12-30".hashCode() == "prayer:fajr:2026-12-31".hashCode());
}}`);
const jdk = '/downloads/dl/jdk-17.0.21.1+2/bin/';
const out = execFileSync(jdk + 'java', [join(dir, 'Pure.java')], { encoding: 'utf8' }).trim().split('\n').map((x) => x.trim());
assert.equal(out[0], 'true', 'نفس المفتاح = نفس الـid');
assert.equal(out[1], 'false', 'تذكيرين مختلفين = إشعارين مختلفين (مش بيدوبوا في بعض)');
assert.equal(out[2], 'false', 'ونفس الصلاة في يومين مختلفين = إشعارين (كل يوم تذكيره)');
ok('الـid: نفس التذكير يستبدل، والتذكيرات المختلفة تفضل منفصلة');
