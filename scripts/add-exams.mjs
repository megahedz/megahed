#!/usr/bin/env node
// امتحانات الترم الأول — Junior 1 (أحمد): بتنزل في «المواعيد» في البرنامج، ومعاها تذكيرين لكل
// امتحان بنفس الطريقة اللي البرنامج بيستخدمها أصلًا: صف في جدول schedules، والتذكير بيطلع من
// /api/reminders/due في وقته. مفيش نظام تذكير تاني ولا كرون.
//
// الموعد نفسه بيوم واحد (on_date) مش كل أسبوع، والتذكيرين صفين بيومينهم: ٧ م الليلة اللي قبل
// الامتحان، و٧ ص الصبح يوم الامتحان.
//
// التشغيل أكتر من مرة مابيعملش تكرار: كل صف بيتعرف عليه بعنوانه ويومه ووقته.
//
//   node scripts/add-exams.mjs            تنزيل الامتحانات
//   node scripts/add-exams.mjs --dry      يقول هيعمل إيه من غير ما يكتب
//
// البيانات من صاحب البيت: المدرسة «ماجد شاكر الرسمية لغات»، والميعاد ٨:٠٠–٩:٣٠.
import { pool, q, one, migrate } from '../lib/db.js';

const DRY = process.argv.includes('--dry');
const SCHOOL = 'مدرسة ماجد شاكر';
const START = '08:00', END = '09:30';

// التواريخ والأيام من التقويم نفسه، مش محسوبة بالتقريب
const EXAMS = [
  { date: '2027-01-02', subject: 'التربية الدينية' },
  { date: '2027-01-03', subject: 'اللغة الأجنبية (مستوى رفيع)' },
  { date: '2027-01-09', subject: 'اللغة العربية والخط' },
  { date: '2027-01-11', subject: 'اللغة الأجنبية' },
  { date: '2027-01-12', subject: 'الرياضيات' },
];

const AR_DAYS = { sat: 'السبت', sun: 'الأحد', mon: 'الاتنين', tue: 'الثلاثاء', wed: 'الأربعاء', thu: 'الخميس', fri: 'الجمعة' };
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const weekday = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short' }).format(new Date(d + 'T12:00:00Z')).slice(0, 3).toLowerCase();
const pretty = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'long' }).format(new Date(d + 'T12:00:00Z'));
  return `${AR_DAYS[weekday(d)]} ${dd} ${AR_MONTHS[m - 1]} ${y}`;
};
const dayBefore = (d) => new Date(Date.parse(d + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);

await migrate();

const owner = await one("SELECT * FROM users WHERE role='owner' ORDER BY id LIMIT 1");
if (!owner) {
  console.error('وقفت: مفيش صاحب بيت في الداتابيز — اعمل الإعداد الأول من البرنامج وبعدين شغّل ده');
  process.exit(1);
}
const hid = owner.household_id;

/** الصف موجود خلاص؟ (نفس العنوان ونفس اليوم ونفس الوقت) — ده اللي بيمنع التكرار */
const exists = (title, onDate, at) => one(
  `SELECT id FROM schedules WHERE household_id=$1 AND title=$2 AND start_time=$3::time AND active
     AND ((on_date = $4::date) OR (on_date IS NULL AND $4::date IS NULL))`,
  hid, title, at, onDate);

async function put({ title, onDate, at, end, place, kind = 'other' }) {
  const found = await exists(title, onDate, at);
  if (found) { console.log(`  موجودة خلاص: ${title} — ${onDate || 'كل أسبوع'} ${at}`); return false; }
  if (DRY) { console.log(`  هتتضاف: ${title} — ${onDate || 'كل أسبوع'} ${at}${end ? '–' + end : ''}`); return true; }
  await q(`INSERT INTO schedules (household_id,user_id,kind,title,days,start_time,end_time,place,on_date,active)
           VALUES ($1,NULL,$2,$3,'{}'::text[],$4::time,$5::time,$6,$7::date,true)`,
    hid, kind, title, at, end || null, place, onDate);
  console.log(`  اتضافت: ${title} — ${onDate} ${at}${end ? '–' + end : ''}`);
  return true;
}

let added = 0;
console.log(`امتحانات Junior 1 — الترم الأول (${EXAMS.length} امتحانات)، لصاحب البيت رقم ${owner.id}:`);
for (const e of EXAMS) {
  const title = `امتحان أحمد — ${e.subject}`;
  console.log(`\n${pretty(e.date)} · ${e.subject}`);
  // الموعد نفسه: ٨:٠٠ لـ٩:٣٠ في المدرسة، بيومه هو
  if (await put({ title, onDate: e.date, at: START, end: END, place: SCHOOL })) added++;
  // تذكير الليلة اللي قبل، ٧ م — بالطريقة نفسها: صف في المواعيد في يومه
  if (await put({ title: `تذكير: ${title} بكرة`, onDate: dayBefore(e.date), at: '19:00', place: SCHOOL })) added++;
  // وتذكير الصبح، ٧ ص
  if (await put({ title: `تذكير: ${title} النهارده`, onDate: e.date, at: '07:00', place: SCHOOL })) added++;
}

console.log(`\n${DRY ? 'تجربة من غير كتابة: ' : ''}${added} صف جديد. الباقي كان موجود وماتكررش.`);
console.log('التذكيرات بتطلع من نفس مسار البرنامج (/api/reminders/due)، فالموبايل هيوصّلها في وقتها زي أي موعد.');
await pool.end();
