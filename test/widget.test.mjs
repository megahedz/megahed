// الويدجت: الخمس مواقيت اللي الشاشة الرئيسية بتسألها (بمقاساتها التلاتة)، وربطها في الشل.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
// ---------- الشكل اللي اللانشر بيرسمه لحظة الإضافة ----------
// لو ده رجع لشكل معقّد، «Couldn't add widget» بيرجع معاه: اللانشر بيفتح الـlayout ده في العمليّة
// بتاعته هو، وأي حاجة فيه مش قادرة تتفتح هناك بتوقف الإضافة نفسها.
const xmlDir = new URL('../android/app/src/main/res/xml/', import.meta.url);
const infoFiles = ['widget_info.xml', 'widget_info_1x5.xml', 'widget_info_2x5.xml'];
for (const f of infoFiles) {
  const t = fs.readFileSync(new URL(f, xmlDir), 'utf8');
  assert.match(t, /android:initialLayout="@layout\/widget_safe"/, `${f}: الإضافة بتبدأ بشكل بسيط مضمون`);
  assert.match(t, /android:previewImage="@drawable\/widget_preview"/, `${f}: المعاينة صورة PNG حقيقية مش layout ومش أيقونة متكيّفة`);
  assert.ok(!/android:previewLayout/.test(t), `${f}: مفيش previewLayout يتفتح جوه اللانشر`);
}
const safe = fs.readFileSync(new URL('../android/app/src/main/res/layout/widget_safe.xml', import.meta.url), 'utf8');
assert.match(safe, /<LinearLayout/, 'الشكل الآمن جذره LinearLayout');
assert.match(safe, /<TextView/, 'وفيه نص واحد');
assert.ok(!/<Chronometer/.test(safe), 'مفيش Chronometer في الشكل اللي اللانشر بيفتحه');
assert.ok(!/@drawable\//.test(safe), 'مفيش drawable في الشكل الآمن — لون سادة بس');
const provider = fs.readFileSync(new URL('../android/app/src/main/java/eg/megahed/home/WidgetProvider.java', import.meta.url), 'utf8');
assert.match(provider, /catch \(Throwable t\)/, 'استثناء في أي دالة في الويدجت بيتمسك');
assert.match(provider, /onEnabled/, 'الويدجت بيتظبط كمان أول ما يتضاف (onEnabled)');
assert.match(provider, /WidgetUpdate\.fallback/, 'ولو الرسم وقع، بيتعرض شكل بسيط بدل مساحة فاضية');
ok('الويدجت بيتضاف بشكل مضمون: layout بسيط في الأول، معاينة صورة، وكل الدوال مأمّنة');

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

  // 2. الشكل: الخمس مواقيت + الصلاة الجاية، وكل واحدة بوقتها بالميلي ثانية
  const tok = (await him('POST', '/api/device/token', { label: 'شاشة' })).body.token;
  const r = await fetch(base + '/api/widget', { headers: { Authorization: 'Bearer ' + tok } });
  assert.equal(r.status, 200, 'بتوكن الجهاز بتشتغل');
  const w = await r.json();
  assert.equal(w.v, 2);
  assert.equal(w.day, TODAY, 'اليوم بتوقيت القاهرة');
  assert.ok(Array.isArray(w.prayers) && w.prayers.length === 5, 'الخمس مواقيت كلهم في الرد');
  assert.deepEqual(w.prayers.map((p) => p.name), ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء'], 'بالترتيب');
  for (const p of w.prayers) {
    assert.match(p.at, /^\d\d:\d\d$/, `${p.name} بوقت ٢٤ ساعة`);
    assert.match(p.label, /^\d{1,2}:\d{2} [صم]$/, `${p.name} بصيغة ١٢ ساعة عربي`);
    assert.ok(p.at_ms > 0, `${p.name} بوقتها بالميلي ثانية`);
  }
  for (let i = 1; i < 5; i++) assert.ok(w.prayers[i].at_ms > w.prayers[i - 1].at_ms, 'المواقيت بالترتيب الزمني');
  assert.ok(w.prayer && w.prayer.name && /^\d\d:\d\d$/.test(w.prayer.at), 'الصلاة الجاية باسمها ووقتها');
  assert.ok(w.prayer.at_ms > Date.now(), 'ووقتها في المستقبل (العداد بيتحسب منه على الجهاز)');
  ok('القراءة: خمس مواقيت بترتيبها وبصيغة ١٢ ساعة، والصلاة الجاية بوقتها بالميلي ثانية');

  // 3. الشاشة بقت مواقيت بس: مفيش قوايم احتياجات ولا فواتير
  await him('POST', '/api/bills', { title: 'كهرباء', expected: '300', due_day: Number(TODAY.slice(8, 10)) });
  const w2 = await (await fetch(base + '/api/widget', { headers: { Authorization: 'Bearer ' + tok } })).json();
  assert.equal(w2.items, undefined, 'مفيش قايمة حاجات في الويدجت');
  assert.equal(w2.bills, undefined, 'ومفيش فواتير');
  ok('الويدجت: مواقيت وصلاة جاية بس، والفواتير والقوايم اتشالت');

  // 4. الشل: التلات layouts والمانيفست والبناء
  const man = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
  assert.match(man, /android:name="\.WidgetProvider"/, 'الـprovider مسجّل');
  assert.match(man, /android.appwidget.action.APPWIDGET_UPDATE/, 'وبيسمع لتحديث الويدجت');
  assert.match(man, /@xml\/widget_info/, 'ومعه ملف الإعدادات');
  assert.match(man, /android:name="\.WidgetJob"/, 'والـJobService مسجّل');
  assert.match(man, /android:name="\.WidgetTick"/, 'ومستقبل منبّه الصلاة مسجّل');
  assert.match(man, /android:name="\.UnlockReceiver"/, 'وفتح الشاشة بيحدّث');
  const info = fs.readFileSync('android/app/src/main/res/xml/widget_info.xml', 'utf8');
  assert.match(info, /targetCellWidth="4"/, 'بيبدأ ١×٤');
  assert.match(info, /minHeight="40dp"/, 'وصف واحد');
  assert.match(info, /resizeMode="horizontal\|vertical"/, 'وبيكبر لـ١×٥ و٢×٥');
  const L = 'android/app/src/main/res/layout/';
  for (const f of ['widget_1x4.xml', 'widget_1x5.xml', 'widget_2x5.xml']) assert.ok(fs.existsSync(L + f), `${f} موجود`);
  assert.ok(!fs.existsSync(L + 'widget_small.xml') && !fs.existsSync(L + 'widget_wide.xml'), 'والقديمين اتشالوا');
  for (const f of ['widget_1x4.xml', 'widget_1x5.xml', 'widget_2x5.xml']) {
    const x = fs.readFileSync(L + f, 'utf8');
    for (const i of [0, 1, 2, 3, 4]) assert.match(x, new RegExp(`@\\+id/w_n${i}"`), `${f}: خانة ${i + 1}`);
  }
  assert.ok(fs.existsSync('android/app/src/main/res/values-night/colors.xml'), 'والألوان الليلية موجودة');
  const java = fs.readFileSync('android/app/src/main/java/eg/megahed/home/WidgetUpdate.java', 'utf8');
  assert.match(java, /setChronometerCountDown/, 'العداد بيتحسب على الجهاز');
  assert.match(java, /setExactAndAllowWhileIdle/, 'ومنبّه على كل وقت صلاة عشان الشاشة تقلب في اللحظة');
  assert.match(java, /optJSONArray\("prayers"\)/, 'والصلاة الجاية بتتحسب من المواقيت المخزّنة');
  const tick = fs.readFileSync('android/app/src/main/java/eg/megahed/home/WidgetTick.java', 'utf8');
  assert.match(tick, /WidgetUpdate\.updateAll/, 'المنبّه بيرسم الشاشة');
  assert.match(tick, /WidgetUpdate\.arm/, 'وبيحجز اللي بعده');
  const build = fs.readFileSync('android/build.sh', 'utf8');
  assert.match(build, /WidgetProvider WidgetJob WidgetUpdate WidgetTick UnlockReceiver/, 'والبناء بيتأكد إن كلاسات الويدجت اتبنت');
  ok('الشل: تلات مقاسات مسجّلين، منبّه لكل صلاة، والعداد على الجهاز');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
