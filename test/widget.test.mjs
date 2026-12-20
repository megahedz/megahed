// الويدجت: القراءة الصغيرة اللي الشاشة الرئيسية بتسألها، وربطها في الشل (ملفات ومانيفست وبناء).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4600 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
const him = client(base);
const cairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TODAY = cairo();
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });

  // 1. من غير توكن مفيش قراءة
  assert.equal((await fetch(base + '/api/widget')).status, 401, 'الويدجت محتاج توكن الجهاز');
  ok('الصلاحية: من غير توكن مفيش قراءة');

  // 2. الشكل: صلاة جاية + حاجات النهارده + فواتير
  const tok = (await him('POST', '/api/device/token', { label: 'شاشة' })).body.token;
  const r = await fetch(base + '/api/widget', { headers: { Authorization: 'Bearer ' + tok } });
  assert.equal(r.status, 200, 'بتوكن الجهاز بتشتغل');
  const w = await r.json();
  assert.equal(w.v, 1);
  assert.equal(w.day, TODAY, 'اليوم بتوقيت القاهرة');
  assert.ok(w.prayer && w.prayer.name && /^\d\d:\d\d$/.test(w.prayer.at), 'الصلاة الجاية باسمها ووقتها');
  assert.ok(w.prayer.at_ms > Date.now(), 'ووقتها بالميلي ثانية في المستقبل (العداد بيتحسب منه على الجهاز)');
  assert.ok(Array.isArray(w.items) && w.items.length <= 3, '٣ حاجات على الأكثر');
  assert.ok(Array.isArray(w.bills) && w.bills.length <= 3);
  ok('القراءة: صلاة جاية بوقتها بالميلي ثانية، ٣ حاجات، وفواتير');

  // 3. الفاتورة القريبة بتوصل للويدجت
  await him('POST', '/api/bills', { title: 'كهرباء', expected: '300', due_day: Number(TODAY.slice(8, 10)) });
  const w2 = await (await fetch(base + '/api/widget', { headers: { Authorization: 'Bearer ' + tok } })).json();
  assert.ok(w2.bills.some((b) => b.title === 'كهرباء'), 'الفاتورة المستحقة النهارده ظاهرة في الويدجت');
  ok('الفواتير: المستحق خلال ٣ أيام بيوصل للشاشة الرئيسية');

  // 4. الشل: الملفات والمانيفست والبناء
  const man = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
  assert.match(man, /android:name="\.WidgetProvider"/, 'الـprovider مسجّل');
  assert.match(man, /android.appwidget.action.APPWIDGET_UPDATE/, 'وبيسمع لتحديث الويدجت');
  assert.match(man, /@xml\/widget_info/, 'ومعه ملف الإعدادات');
  assert.match(man, /android:name="\.WidgetJob"/, 'والـJobService مسجّل');
  assert.match(man, /android:name="\.UnlockReceiver"/, 'وفتح الشاشة بيحدّث');
  const info = fs.readFileSync('android/app/src/main/res/xml/widget_info.xml', 'utf8');
  assert.match(info, /minWidth="110dp"/, 'الحجم الصغير ٢×٢');
  assert.match(info, /resizeMode="horizontal\|vertical"/, 'وبيكبر لـ٤×٢');
  for (const f of ['widget_small.xml', 'widget_wide.xml']) assert.ok(fs.existsSync('android/app/src/main/res/layout/' + f), `${f} موجود`);
  assert.ok(fs.existsSync('android/app/src/main/res/values-night/colors.xml'), 'والألوان الليلية موجودة');
  const java = fs.readFileSync('android/app/src/main/java/eg/megahed/home/WidgetUpdate.java', 'utf8');
  assert.match(java, /setChronometerCountDown/, 'العداد بيتحسب على الجهاز');
  assert.match(java, /آخر تحديث/, 'ولما القراءة تقدم، بيقول آخر تحديث');
  const build = fs.readFileSync('android/build.sh', 'utf8');
  assert.match(build, /WidgetProvider WidgetJob WidgetUpdate UnlockReceiver/, 'والبناء بيتأكد إن كلاسات الويدجت اتبنت');
  ok('الشل: provider وjob وunlock مسجّلين، الحجمين موجودين، والعداد بيتحسب على الجهاز');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
