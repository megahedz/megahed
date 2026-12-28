// امتحانات أحمد: بتنزل في المواعيد بنفس آلية البرنامج (schedules)، والتذكيرين في يومهم،
// والتشغيل مرتين مابيكررش حاجة.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 3900 + Math.floor(Math.random() * 80);
const { srv, base } = await startServer(db.url, port, {});
const him = client(base);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const pgc = new pg.Client({ connectionString: db.url, ssl: false });
await pgc.connect();

const run = () => spawnSync('node', ['--no-warnings', 'scripts/add-exams.mjs'], {
  cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8',
  env: { ...process.env, DATABASE_URL: db.url },
});

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });

  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const rows1 = (await pgc.query(`SELECT title, to_char(on_date,'YYYY-MM-DD') AS on_date, start_time, end_time, place
    FROM schedules WHERE household_id=1 ORDER BY on_date, start_time`)).rows;
  // ٥ امتحانات + ٥ تذكيرات (تذكير واحد لكل امتحان)
  assert.equal(rows1.length, 10, `١٠ صف (لقيت ${rows1.length})`);
  const exams = rows1.filter((r) => r.title.startsWith('امتحان أحمد — '));
  assert.equal(exams.length, 5, 'خمس امتحانات');
  const gotDates = exams.map((r) => r.on_date).sort();
  assert.deepEqual(gotDates, ['2027-01-02', '2027-01-03', '2027-01-09', '2027-01-11', '2027-01-12'], 'بتواريخها الصح: ' + gotDates.join(', '));
  for (const e of exams) {
    assert.equal(e.start_time, '08:00:00');
    assert.equal(e.end_time, '09:30:00');
    assert.equal(e.place, 'مدرسة ماجد شاكر');
  }
  assert.ok(exams[0].title.includes('التربية الدينية'), 'والعنوان بيقول المادة');
  const reminders = rows1.filter((r) => r.title.startsWith('تذكير:'));
  assert.equal(reminders.length, 5, 'ولكل امتحان تذكير واحد بس');
  assert.ok(reminders.every((r) => r.start_time === '19:00:00'), 'كله الليلة اللي قبل، ٧ م');
  assert.equal(reminders[0].on_date, '2027-01-01', 'تذكير الليلة اللي قبل بيوم قبل الامتحان');
  // مفيش تذكير صبح تاني — طلب صاحب البيت إشعار واحد لكل امتحان
  assert.ok(!reminders.some((r) => r.start_time === '07:00:00'), 'ومفيش تذكير صبح زايد');
  ok('الامتحانات: ٥ مواعيد بتواريخها ووقتها ومكانها، ومعاهم ٥ تذكيرات (واحد لكل امتحان)');

  // التشغيل تاني: مفيش أي تكرار
  const second = run();
  assert.equal(second.status, 0, second.stderr);
  const rows2 = (await pgc.query('SELECT count(*)::int c FROM schedules')).rows[0].c;
  assert.equal(rows2, 10, 'التشغيل التاني مازوّدش ولا صف');
  assert.match(second.stdout, /موجودة خلاص/, 'وبيقول إنها موجودة');
  ok('التكرار: تشغيل تاني مابيزوّدش صف واحد وبيقول إنها موجودة');

  // إشعار واحد بس: موعد الامتحان مابيضربش تنبيه وقت بدايته، والتذكير اللي قبله بيفضل
  {
    const now = new Date();
    const cairo = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const hm = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
    const anHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const today = cairo(now), at = hm(anHourAgo);
    const examId = (await him('POST', '/api/appointments', { title: 'امتحان تجربة — مشروع', kind: 'other', days: [], on_date: today, start: at })).body.id;
    const plainId = (await him('POST', '/api/appointments', { title: 'موعد تجربة عادي', kind: 'other', days: [], on_date: today, start: at })).body.id;
    const due = (await him('GET', '/api/reminders/due')).body.items.map((i) => i.key);
    assert.ok(!due.includes('appt:' + examId), 'موعد الامتحان مابيضربش تنبيه وقت بدايته');
    assert.ok(due.includes('appt:' + plainId), 'أي موعد تاني بيضرب زي العادي');
    // وكمان مش بيتحجز له منبّه محلي على الفون من قايمة «الجاي في ٢٤ ساعة»
    const later = new Date(now.getTime() + 60 * 60 * 1000);
    const examLater = (await him('POST', '/api/appointments', { title: 'امتحان تجربة — بكرة', kind: 'other', days: [], on_date: cairo(later), start: hm(later) })).body.id;
    const plainLater = (await him('POST', '/api/appointments', { title: 'موعد تجربة جاي', kind: 'other', days: [], on_date: cairo(later), start: hm(later) })).body.id;
    const up = (await him('GET', '/api/reminders/due')).body.upcoming.map((i) => i.key);
    assert.ok(!up.includes('appt:' + examLater), 'ومفيش منبّه محلي محجوز للامتحان');
    assert.ok(up.includes('appt:' + plainLater), 'والموعد العادي بيتحجز له منبّه');
    const day = (await him('GET', '/api/habits?day=' + today)).body;
    assert.ok(day.schedules.some((x) => x.title === 'امتحان تجربة — مشروع'), 'والامتحان لسه ظاهر في يومه');
    ok('إشعار واحد: الامتحان مابينبّهش ٨ الصبح، وبيظهر في يومه زي أي موعد');
  }

  // البرنامج نفسه بيشوف الامتحان في يومه (زي أي موعد)، ومش في يوم تاني
  const onExamDay = (await him('GET', '/api/habits?day=2027-01-02')).body;
  assert.ok(onExamDay.schedules.some((s) => s.title.includes('التربية الدينية')), 'الامتحان بيظهر في يومه');
  assert.ok(onExamDay.schedules.some((s) => s.title.includes('امتحان أحمد')), 'والامتحان بيظهر في يومه بس');
  const otherDay = (await him('GET', '/api/habits?day=2027-01-05')).body;
  assert.ok(!otherDay.schedules.some((s) => s.title.includes('امتحان أحمد')), 'ومش بيظهر في يوم مالوش علاقة');
  ok('الشاشة: الامتحان والتذكيرات بيظهروا في يومهم بس، والمواعيد الأسبوعية زي ما هي');

  // ومش بيتكرر كل أسبوع زي المواعيد القديمة
  const nextWeek = (await him('GET', '/api/habits?day=2027-01-09')).body;
  assert.ok(nextWeek.schedules.filter((s) => s.title.includes('التربية الدينية')).length === 0, 'امتحان ٢ يناير مابيرجعش ٩ يناير');
  ok('اليوم الواحد: الامتحان مابيتكررش كل أسبوع');

  // شاشة المواعيد لازم تقول التاريخ، مش سايباه فاضي
  const list = (await him('GET', '/api/appointments')).body.items.filter((a) => a.active && a.title.startsWith('امتحان أحمد'));
  assert.equal(list.length, 5, 'خمس امتحانات في الشاشة');
  assert.deepEqual(list.map((a) => a.on_date).sort(), ['2027-01-02', '2027-01-03', '2027-01-09', '2027-01-11', '2027-01-12'], 'وكل واحد بتاريخه');
  ok('شاشة المواعيد بترجّع تاريخ كل امتحان (كانت راجعة فاضي)');

  // المسح النهائي: للملغي بس، والشغال بيترفض
  const live = list[0].id;
  const refuse = await him('DELETE', `/api/appointments/${live}?purge=1`);
  assert.equal(refuse.status, 400, 'موعد شغال مايتسمحش');
  await him('DELETE', `/api/appointments/${live}`);
  const purge = await him('DELETE', `/api/appointments/${live}?purge=1`);
  assert.equal(purge.status, 200, 'الملغي بيتمسح نهائي');
  const left = (await pgc.query('SELECT count(*)::int c FROM schedules WHERE id=$1', [live])).rows[0].c;
  assert.equal(left, 0, 'ومش فاضل منه صف');
  ok('«امسحها» بتمسح الموعد الملغي نهائي، والشغال بيترفض');

  console.log(`\nall ${n} checks passed`);
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { await pgc.end(); srv.kill(); await db.drop(); }
