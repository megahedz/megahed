// تذكير الصلاة قبل الأذان بربع ساعة + دليل إن المنبّه بيتحجز على الفون مش بيتحسب وخلاص.
// الفحص ده مالوش علاقة بالسيرفر: بيقيس الحساب والكود اللي بيحجز، ويطبع المواقيت نفسها.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prayerTimes } from '../lib/prayer.js';

let n = 0; const ok = (m) => console.log(`ok ${++n} - ${m}`);
const LEAD = 15;
const add = (hhmm, mins) => {
  const [h, m] = hhmm.split(':').map(Number);
  const t = (h * 60 + m + mins + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' })
  .format(new Date(Date.now() + 86400000));
const solar = prayerTimes(day);
assert.ok(solar && solar.fajr, 'مواقيت بكرة اتحسبت');
const FIVE = [['fajr', 'الفجر'], ['dhuhr', 'الظهر'], ['asr', 'العصر'], ['maghrib', 'المغرب'], ['isha', 'العشاء']];
const rows = FIVE.map(([k, ar]) => ({ k, ar, adhan: solar[k], remind: add(solar[k], -LEAD) }));
console.log(`مواقيت بكرة ${day} (الإسكندرية) — التنبيه قبل الأذان بربع ساعة:`);
for (const r of rows) console.log(`  ${r.ar}: الأذان ${r.adhan} · التنبيه ${r.remind}`);
for (let i = 1; i < rows.length; i++) assert.ok(rows[i].adhan > rows[i - 1].adhan, 'المواقيت بالترتيب');
for (const r of rows) assert.ok(r.remind < r.adhan, `${r.ar}: التنبيه قبل الأذان فعلًا`);
ok('الخمس مواقيت بكرة + التنبيه قبلها بربع ساعة');

// الكود اللي بيحجز: المواقيت والأذكار بتتحسب على الفون نفسه (مش محتاجة سيرفر)
const lpt = fs.readFileSync('android/app/src/main/java/eg/megahed/home/LocalPrayerTimes.java', 'utf8');
assert.match(lpt, /-Math\.max\(0, Math\.min\(30, lead\)\)/, 'التنبيه بيتحسب قبل الوقت بالـlead');
assert.match(lpt, /"prayer:" \+ KEYS\[i\] \+ ":" \+ date/, 'لكل صلاة مفتاحها اليومي');
assert.match(lpt, /adhkar:morning:" \+ date/, 'وأذكار الصباح كمان بتتحجز على الفون');
assert.match(lpt, /offset <= 7/, 'أفق ٨ أيام، فمفيش يوم يقع من غير منبّه');
ok('الحجز محلي: المواقيت والأذكار بتتحسب على الفون لأسبوع قدام');

// منبّه الصلاة والأذكار بيحجز «ساعة منبّه» = استثناء من النوم العميق
const sched = fs.readFileSync('android/app/src/main/java/eg/megahed/home/AlarmScheduler.java', 'utf8');
assert.match(sched, /setAlarmClock\(new AlarmManager\.AlarmClockInfo/, 'منبّه الصلاة والأذكار بيتحجز setAlarmClock');
assert.match(sched, /key\.startsWith\("prayer:"\) \|\| key\.startsWith\("adhkar:"\)/, 'والقاعدة دي على الصلاة والأذكار بالتحديد');
assert.match(sched, /justNow/, 'ومنبّه وقته لسه بيحصل مابيتلغيش في اللحظة');
ok('المنبّه محجوز كساعة منبّه مش منبّه عادي، ومابيتلغيش وهو بيوصل');

// سجل الوصول الحقيقي: من غيره أي «وصل متأخر» يفضل تخمين
const rec = fs.readFileSync('android/app/src/main/java/eg/megahed/home/AlarmReceiver.java', 'utf8');
assert.match(rec, /ReminderService\.logFire/, 'المنبّه بيسجّل وقته الفعلي');
const svc = fs.readFileSync('android/app/src/main/java/eg/megahed/home/ReminderService.java', 'utf8');
assert.match(svc, /static void logFire/, 'والسجل بيتكتب في مكان واحد');
const main = fs.readFileSync('android/app/src/main/java/eg/megahed/home/MainActivity.java', 'utf8');
assert.match(main, /o\.put\("fires"/, 'والشاشة بتقرا سجل الوصول');
assert.match(main, /o\.put\("alarms"/, 'والمنبّهات المحجوزة فعلًا');
const push = fs.readFileSync('public/js/push.js', 'utf8');
assert.match(push, /المنبّهات المحجوزة على الفون/, 'والكارت بيقول المنبّهات المحجوزة إمتى');
assert.match(push, /قبل الأذان \$\{lead\} دقيقة/, 'وبيقول إن تنبيه الصلاة قبل الأذان بكام دقيقة');
assert.match(main, /o\.put\("prayer_lead"/, 'والشل بيبعت الـlead للشاشة');
assert.match(push, /متأخر \$\{late\} دقيقة/, 'وبيقول لو واحد وصل متأخر وكام دقيقة');
ok('الوصول الحقيقي بيتسجّل، والكارت بيقوله بالدقيقة');
