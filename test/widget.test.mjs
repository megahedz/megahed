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

// <View> العادي مش من الكلاسات المسموحة في RemoteViews، واللانشر بيرفض الودجت كله بسببه
// («Error inflating class android.view.View») — الفحص البرمجي القديم كان بيعدّيه.
for (const f of ['widget_safe.xml', 'widget_mini.xml', 'widget_1x4.xml', 'widget_1x5.xml', 'widget_2x5.xml']) {
  const x = fs.readFileSync('android/app/src/main/res/layout/' + f, 'utf8');
  assert.ok(!/<View[\s/>]/.test(x), `${f}: فيه <View> عادي — لازم كلاس مسموح في RemoteViews`);
}
const checker = fs.readFileSync('scripts/check-widget-layout.mjs', 'utf8');
assert.ok(!/'View',/.test(checker) && !/\b'View'\b/.test(checker), 'فاحص الـAPK مايعتبرش <View> مسموح');
assert.match(checker, /كلاس مش مسموح في RemoteViews/, 'وبيقول السبب بصراحة');
ok('مفيش <View> عادي في أي layout ودجت، والفاحص بيرفضه لو رجع');

// ---------- خطة ب + الفحص اللي بيتشغّل من الشاشة ----------
// الودجت البسيط: TextView واحد هو الجذر — مفيش حاوية ولا Chronometer ولا drawable.
const mini = fs.readFileSync('android/app/src/main/res/layout/widget_mini.xml', 'utf8');
assert.match(mini, /^<TextView /m, 'الودجت البسيط جذره TextView واحد');
assert.ok(!/<LinearLayout/.test(mini), 'مفيش LinearLayout جواه');
assert.ok(!/<Chronometer/.test(mini), 'ومفيش Chronometer');
assert.ok(!/@drawable\//.test(mini), 'وخلفيته لون سادة مش drawable');
const miniInfo = fs.readFileSync('android/app/src/main/res/xml/widget_info_mini.xml', 'utf8');
assert.match(miniInfo, /android:initialLayout="@layout\/widget_mini"/, 'الإضافة بتبدأ بالشكل البسيط نفسه');
assert.match(miniInfo, /android:previewImage="@drawable\/widget_mini_preview"/, 'ومعاينته صورة PNG حقيقية');
assert.ok(!/android:previewLayout/.test(miniInfo), 'مفيش previewLayout');
const miniPng = fs.readFileSync('android/app/src/main/res/drawable-nodpi/widget_mini_preview.png');
assert.equal(miniPng.slice(0, 8).toString('hex'), '89504e470d0a1a0a', 'ملف المعاينة PNG فعلاً');
const man2 = fs.readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
assert.match(man2, /android:name="\.WidgetMini"/, 'الودجت البسيط مسجّل كمدخل تاني');
assert.match(man2, /@xml\/widget_info_mini/, 'ومعه إعداداته');
const miniJava = fs.readFileSync('android/app/src/main/java/eg/megahed/home/WidgetMini.java', 'utf8');
assert.match(miniJava, /R\.layout\.widget_mini/, 'بيرسم بالشكل البسيط');
assert.match(miniJava, /catch \(Throwable t\)/, 'وأي استثناء بيتمسك');
// الفحص: بيفتح الـlayouts بـLayoutInflater من ثيم محايد، وبيبني RemoteViews ويعملها apply،
// وبيطبع اسم الاستثناء بالكامل — عشان «Couldn't add widget» يبقى ليه سبب مقروء من صورة.
const probe = fs.readFileSync('android/app/src/main/java/eg/megahed/home/WidgetProbe.java', 'utf8');
assert.match(probe, /LayoutInflater\.from\(/, 'الفحص بيفتح الـlayout بـLayoutInflater');
assert.match(probe, /ContextThemeWrapper\(ctx, android\.R\.style\.Theme_DeviceDefault\)/, 'بثيم محايد مش ثيم البرنامج');
assert.match(probe, /new RemoteViews\(ctx\.getPackageName\(\), layout\)/, 'وبيبني RemoteViews');
assert.match(probe, /\.apply\(neutral,/, 'ويعملها apply زي اللانشر');
assert.match(probe, /getAppWidgetIds/, 'وبيشوف الودجتات المضافة فعلًا');
assert.match(probe, /getClass\(\)\.getName\(\)/, 'واسم الاستثناء بالكامل');
for (const f of ['widget_safe', 'widget_mini', 'widget_1x4', 'widget_1x5', 'widget_2x5']) assert.ok(probe.includes('R.layout.' + f), `الفحص بيغطي ${f}`);
const mainJava = fs.readFileSync('android/app/src/main/java/eg/megahed/home/MainActivity.java', 'utf8');
assert.match(mainJava, /new WidgetBridge\(\), "MHWidget"/, 'الشل بيرجّع نتيجة الفحص للصفحة');
const acc = fs.readFileSync('public/js/screens/account.js', 'utf8');
assert.match(acc, /افحص الودجت/, 'وفي شاشة التشخيص زرار «افحص الودجت»');
assert.match(acc, /window\.MHWidget/, 'والزرار بيوصل للشل');
assert.match(acc, /sh\.probe\(\)/, 'وبينادي الفحص');
ok('خطة ب: ودجت TextView واحد، وزرار «افحص الودجت» في الشاشة بيرجّع اسم أي استثناء');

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
  assert.equal(w.v, 3, 'نسخة البايلود ٣: فيها جدول التاريخ الهجري');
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
  assert.match(java, /Countdown\.label\(/, 'العداد بيتحسب على الجهاز (س:دد)');
  assert.match(java, /setExactAndAllowWhileIdle/, 'ومنبّه على كل وقت صلاة عشان الشاشة تقلب في اللحظة');
  assert.match(java, /optJSONArray\("prayers"\)/, 'والصلاة الجاية بتتحسب من المواقيت المخزّنة');
  const tick = fs.readFileSync('android/app/src/main/java/eg/megahed/home/WidgetTick.java', 'utf8');
  assert.match(tick, /WidgetUpdate\.updateAll/, 'المنبّه بيرسم الشاشة');
  assert.match(tick, /WidgetUpdate\.arm/, 'وبيحجز اللي بعده');
  const build = fs.readFileSync('android/build.sh', 'utf8');
  assert.match(build, /WidgetProvider WidgetJob WidgetUpdate WidgetTick WidgetScreenOn UnlockReceiver/, 'والبناء بيتأكد إن كلاسات الويدجت اتبنت');
  ok('الشل: تلات مقاسات مسجّلين، منبّه لكل صلاة، والعداد على الجهاز');
} finally {
  srv.kill(); await db.drop();
}

// اسم الصلاة مابيتحطش عليه خلفية خالص: كان فيه «حبة» حوالين الاسم جوه المربع الكبير
{
  const wu = fs.readFileSync('android/app/src/main/java/eg/megahed/home/WidgetUpdate.java', 'utf8');
  // الخلفية بتتحط على **الحاوية** (w_b0..w_b4) مش على نص الاسم — الحبة اللي جوه المربع كانت على nId
  assert.ok(!/setBackgroundResource"\s*,\s*[^)]*nId/.test(wu), 'مفيش خلفية على نص الاسم');
  assert.ok(/setBackgroundResource"\s*,\s*bg/.test(wu) && /bId/.test(wu), 'والخلفية بتتحط على حاوية الصلاة');
  for (const lay of ['widget_1x5.xml', 'widget_2x5.xml']) {
    const x = fs.readFileSync('android/app/src/main/res/layout/' + lay, 'utf8');
    assert.ok(x.includes('@drawable/w_chip'), lay + ': المربع الكبير لكل صلاة موجود في الـlayout');
  }
  ok('اسم الصلاة من غير أي حبة/خلفية — المربع الكبير بس، والتمييز باللون');
}

// العدّاد نص محسوب (ساعات:دقايق) — الـChronometer كان بيكمّل لتحت الصفر
{
  const wu = fs.readFileSync('android/app/src/main/java/eg/megahed/home/WidgetUpdate.java', 'utf8');
  assert.ok(!/setChronometer/.test(wu), 'مفيش Chronometer في رسم الودجت');
  assert.match(wu, /Countdown\.label\(/, 'العدّاد بيتحسب من الفاضل الحقيقي');
  for (const lay of ['widget_1x5.xml', 'widget_2x5.xml', 'widget_1x4.xml']) {
    const x = fs.readFileSync('android/app/src/main/res/layout/' + lay, 'utf8');
    assert.ok(!/Chronometer/.test(x), lay + ': العدّاد TextView مش Chronometer');
    assert.ok(/@\+id\/w_(count|c0)/.test(x), lay + ': العنصر موجود');
  }
  const tick = fs.readFileSync('android/app/src/main/java/eg/megahed/home/WidgetTick.java', 'utf8');
  assert.match(tick, /ACTION_MINUTE/, 'فيه إجراء دقيقة');
  assert.match(wu, /screenInteractive/, 'وتحديث الدقيقة مربوط بإن الشاشة شغالة (بطارية)');
  ok('العدّاد: نص س:دد، من غير Chronometer، والتحديث كل دقيقة والشاشة شغالة بس');
}
console.log(`\nall ${n} checks passed`);
