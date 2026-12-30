// عدّاد الودجت: الأساس اللي Chronometer بيمشي منه لازم يكون بنفس ساعة elapsedRealtime،
// مش وقت الحائط (epoch) — ده اللي كان بيطلع «فاضل ٤٩٩٥٤٩ ساعة».
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SRC = 'android/app/src/main/java/eg/megahed/home';
let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);

// ١) الكود نفسه: العدّاد نص محسوب من Countdown (مفيش Chronometer أصلاً)
const wu = readFileSync(`${SRC}/WidgetUpdate.java`, 'utf8');
assert.ok(wu.includes('Countdown.label('), 'الودجت بيحسب نص العدّاد من Countdown');
assert.ok(!wu.includes('setChronometer'), 'مفيش Chronometer في رسم الودجت');
ok('الودجت بيحسب العدّاد بنفسه: س:دد من غير Chronometer');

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

// ٢ب) الصلاة الجاية: بعد العصر لازم المغرب، وبعد العشاء لازم فجر بكرة
const dir2 = dir;
const java2 = join(dir2, 'Next.java');
writeFileSync(java2, `import eg.megahed.home.Countdown;
public class Next {
  public static void main(String[] a) {
    // خمس مواقيت اليوم (فجر، ظهر، عصر، مغرب، عشاء) بنفس ترتيب الودجت
    long[] t = { 1000, 2000, 3000, 4000, 5000 };
    System.out.println(Countdown.nextIndex(t, 3500));   // بعد العصر (3000) → المغرب = 3
    System.out.println(Countdown.nextIndex(t, 5500));   // بعد العشاء → -1 (فجر بكرة)
    System.out.println(Countdown.nextMs(t, 5500));      // 1000 + ٢٤ ساعة
    System.out.println(Countdown.nextIndex(t, 1500));   // بين الفجر والظهر → الظهر = 1
    System.out.println(Countdown.remainingMs(3000, 3500)); // اللي فات = صفر مش سالب
  }
}`);
execFileSync(jdk + 'javac', ['-encoding', 'UTF-8', '-d', dir2, `${SRC}/Countdown.java`, java2], { stdio: 'pipe' });
const nx = execFileSync(jdk + 'java', ['-cp', dir2, 'Next'], { encoding: 'utf8' }).trim().split('\n').map((x) => x.trim());
assert.equal(nx[0], '3', 'بعد العصر: الصلاة الجاية المغرب');
assert.equal(nx[1], '-1', 'بعد العشاء: مفيش صلاة جاية النهارده');
assert.equal(nx[2], String(1000 + 86400000), 'وبعد العشاء بيقول فجر بكرة');
assert.equal(nx[3], '1', 'بين الفجر والظهر: الظهر');
assert.equal(nx[4], '0', 'والعداد مابيبقاش سالب');
ok('الصلاة الجاية: بعد العصر → المغرب، بعد العشاء → فجر بكرة، والعداد مش سالب');


// نص العدّاد من دالة جافا نفسها (مش من نسخة JS)
function Countdown_label(ms) {
  const j4 = join(dir, 'Lbl.java');
  writeFileSync(j4, `import eg.megahed.home.Countdown;
public class Lbl { public static void main(String[] a) { System.out.println(Countdown.label(Long.parseLong(a[0]))); } }`);
  execFileSync(jdk + 'javac', ['-encoding', 'UTF-8', '-d', dir, `${SRC}/Countdown.java`, j4], { stdio: 'pipe' });
  return execFileSync(jdk + 'java', ['-cp', dir, 'Lbl', String(ms)], { encoding: 'utf8' }).trim();
}

// ٢ج) الأربع حالات اللي طلبها على ساعة محاكاة: قبل الأذان ١٠ دقايق، بعد الأذان بدقيقة،
// بعد منتصف الليل قبل الفجر، وبعد العشاء (الفجر بكرة). الصيغة س:دد ومن غير سالب.
{
  const j3 = join(dir, 'Cases.java');
  writeFileSync(j3, `import eg.megahed.home.Countdown;
public class Cases {
  static long m(int h, int mm) { return (h * 60L + mm) * 60_000L; }
  public static void main(String[] a) {
    // مواقيت اليوم زي ما هي في البرنامج: ٥:٢٥ · ١٢:٠٣ · ٢:٤٩ · ٥:٠٧ · ٦:٣١
    long[] t = { m(5,25), m(12,3), m(14,49), m(17,7), m(18,31) };
    String[] names = { "الفجر", "الظهر", "العصر", "المغرب", "العشاء" };
    long[] nows = { m(16,57), m(17,8), m(0,30), m(19,0) };
    for (long now : nows) {
      int i = Countdown.nextIndex(t, now);
      long at = Countdown.nextMs(t, now);
      System.out.println(i + "|" + Countdown.label(Countdown.remainingMs(at, now)));
    }
  }
}`);
  execFileSync(jdk + 'javac', ['-encoding', 'UTF-8', '-d', dir, `${SRC}/Countdown.java`, j3], { stdio: 'pipe' });
  const out4 = execFileSync(jdk + 'java', ['-cp', dir, 'Cases'], { encoding: 'utf8' }).trim().split('\n').map((x) => x.trim());
  // ٣ = المغرب، ٤ = العشاء، ٠ = الفجر، -1 = فجر بكرة
  assert.equal(out4[0], '3|0:10', 'قبل المغرب بـ١٠ دقايق: المغرب وفاضل 0:10');
  assert.equal(out4[1], '4|1:23', 'بعد المغرب بدقيقة: العشاء وفاضل 1:23 (مش -0:01)');
  assert.equal(out4[2], '0|4:55', 'بعد منتصف الليل: فجر نفس اليوم وفاضل 4:55');
  assert.equal(out4[3], '-1|10:25', 'بعد العشاء: فجر بكرة وفاضل 10:25');
  for (const line of out4) assert.ok(!line.split('|')[1].includes('-'), 'مفيش إشارة سالبة في العدّاد: ' + line);
  // الصيغة س:دد مش م:ث
  assert.equal(Countdown_label(3600000), '1:00');
  assert.equal(Countdown_label(570000), '0:10');
  assert.equal(Countdown_label(0), '0:00');
  assert.equal(Countdown_label(-5000), '0:00');
  ok('الأربع حالات: قبل الأذان ١٠ دقايق، بعد الأذان بدقيقة، بعد منتصف الليل، وبعد العشاء — س:دد ومن غير سالب');
}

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

// ٢ج) الحالة اللي محمد شافها بالظبط: ٥:١٥ م، المغرب ٥:٠٧، العشاء ٦:٣١.
// العدّاد لازم يكون للصلاة الجاية (العشاء) = فاضل ١:١٦، مش الوقت اللي فات من المغرب (٠:٠٩).
const java3 = join(dir, 'Case.java');
writeFileSync(java3, `import eg.megahed.home.Countdown;
public class Case {
  public static void main(String[] a) {
    long base = 1_000_000_000L;                       // أي لحظة، الفرق هو اللي بيفرق
    long m = 60_000L;
    // فجر ٥:٢٥، ظهر ١٢:٠٣، عصر ٢:٤٩، مغرب ٥:٠٧، عشاء ٦:٣١ — و"دلوقتي" ٥:١٥
    long[] day = { base, base + 2*m, base + 3*m, base + 4*m, base + 4*m + 84*m };
    long now = base + 4*m + 8*m;                      // ٨ دقايق بعد المغرب
    int next = Countdown.nextIndex(day, now);
    System.out.println(next);                          // ٤ = العشاء
    System.out.println(Countdown.label(Countdown.remainingMs(Countdown.nextMs(day, now), now)));  // 1:16
    System.out.println(Countdown.label(45*m));         // أقل من ساعة: 0:45 مش 45
    System.out.println(Countdown.label(9*m));          // 0:09
    System.out.println(Countdown.label(-5*m));         // مفيش سالب
    System.out.println(Countdown.nextMs(day, base + 200*m) - (base + 200*m)); // بعد العشاء = فجر بكرة
  }
}`);
execFileSync(jdk + 'javac', ['-encoding', 'UTF-8', '-d', dir, `${SRC}/Countdown.java`, java3], { stdio: 'pipe' });
const out3 = execFileSync(jdk + 'java', ['-cp', dir, 'Case'], { encoding: 'utf8' }).trim().split('\n').map((x) => x.trim());
assert.equal(out3[0], '4', 'الصلاة الجاية بعد المغرب هي العشاء (مش المغرب نفسه)');
assert.equal(out3[1], '1:16', 'والعدّاد «1:16» — مش 0:09 اللي فات من المغرب');
assert.equal(out3[2], '0:45', 'أقل من ساعة بيبان 0:45 مش 45');
assert.equal(out3[3], '0:09', 'وتسع دقايق 0:09');
assert.equal(out3[4], '0:00', 'ومفيش عدّاد سالب');
assert.equal(out3[5], String(86400000 - 200 * 60000), 'وبعد العشاء بيرجع لفجر بكرة (مش صفر)');
ok('حالة ٥:١٥ بالظبط: العدّاد للصلاة الجاية ١:١٦، وأقل من ساعة ٠:٤٥');
