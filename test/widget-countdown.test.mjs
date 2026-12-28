// عدّاد الودجت: الأساس اللي Chronometer بيمشي منه لازم يكون بنفس ساعة elapsedRealtime،
// مش وقت الحائط (epoch) — ده اللي كان بيطلع «فاضل ٤٩٩٥٤٩ ساعة».
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SRC = 'android/app/src/main/java/eg/megahed/home';
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);

// ١) الكود نفسه: مفيش setChronometer بالوقت الخام، وفيه Countdown.chronometerBase
const wu = readFileSync(`${SRC}/WidgetUpdate.java`, 'utf8');
assert.ok(wu.includes('Countdown.chronometerBase('), 'الودجت بيحسب الأساس من Countdown');
assert.ok(!/setChronometer\([^;]*,\s*nextMs\s*,/.test(wu), 'مفيش setChronometer بالوقت الخام (epoch)');
ok('الودجت مابيديش الـChronometer وقت الحائط');

// ٢) الحساب نفسه: من وقت معروف لازم يطلع فاضل منطقي، وصفر بعد الأذان
const dir = mkdtempSync(join(tmpdir(), 'cdt-'));
const java = join(dir, 'Main.java');
writeFileSync(java, `import eg.megahed.home.Countdown;
public class Main {
  public static void main(String[] a) {
    // الصلاة ١٢:٠٣ م، دلوقتي ١١:١٤:٠٠ ص → فاضل ٤٩ دقيقة
    long next = 1000000L + 49 * 60 * 1000L, now = 1000000L;
    System.out.println(Countdown.remainingMs(next, now));
    System.out.println(Countdown.text(Countdown.remainingMs(next, now)));
    // الأساس = elapsed + الفاضل، يعني العدّاد بيبدأ من ٤٩ دقيقة مش من ١.٧ مليار
    long elapsed = 9876543L;
    long base = Countdown.chronometerBase(next, now, elapsed);
    System.out.println(base - elapsed);
    System.out.println(Countdown.chronometerBase(now - 5000L, now, elapsed) - elapsed); // بعد الأذان = صفر
    System.out.println(Countdown.text(Countdown.remainingMs(now - 5000L, now)));
  }
}`);
const jdk = '/downloads/dl/jdk-17.0.21.1+2/bin/';
execFileSync(jdk + 'javac', ['-encoding', 'UTF-8', '-d', dir, `${SRC}/Countdown.java`, java], { stdio: 'pipe' });
const out = execFileSync(jdk + 'java', ['-cp', dir, 'Main'], { encoding: 'utf8' }).trim().split('\n').map((x) => x.trim());
assert.equal(out[0], String(49 * 60 * 1000), 'الفاضل ٤٩ دقيقة بالميلي ثانية');
assert.equal(out[1], '0:49:00', 'والنص «0:49:00»');
assert.equal(out[2], String(49 * 60 * 1000), 'الأساس = elapsed + الفاضل (مش epoch)');
assert.equal(out[3], '0', 'بعد الأذان الأساس = elapsed نفسه');
assert.equal(out[4], '0:00:00', 'والنص صفر');
assert.ok(Number(out[2]) < 24 * 3600 * 1000, 'الأساس قريب من الآن، مش ٥٧ سنة');
ok('العدّاد: ٤٩ دقيقة لصلاة ١٢:٠٣، وصفر بعد الأذان، والأساس بنفس ساعة الجهاز');

// ٣) حالة الصلاة اللي بعد نص الليل: الفاضل بيفضل ساعات قليلة مش يوم كامل
writeFileSync(java, `import eg.megahed.home.Countdown;
public class Main {
  public static void main(String[] a) {
    long now = 0L;
    long fajr = 5 * 3600 * 1000L; // ٥:٢٥ ص من نص الليل
    System.out.println(Countdown.text(Countdown.remainingMs(fajr, now)));
  }
}`);
execFileSync(jdk + 'javac', ['-encoding', 'UTF-8', '-d', dir, `${SRC}/Countdown.java`, java], { stdio: 'pipe' });
const out2 = execFileSync(jdk + 'java', ['-cp', dir, 'Main'], { encoding: 'utf8' }).trim();
assert.equal(out2, '5:00:00', 'الفجر بعد ٥ ساعات = 5:00:00');
ok('الفجر بعد نص الليل: ٥ ساعات، مش رقم مستحيل');
console.log(`\n${n} حالات عدّت`);
