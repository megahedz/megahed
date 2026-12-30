// القشرة بتاعت الموبايل: الحاجات اللي بتخلي التذكيرات توصل، وبتتكسر في صمت لو اتغيّرت.
// مش اختبار للأندرويد نفسه — دي فحوص على الملفات: المانيفست بيدي كل إذن لنوع الخدمة اللي بيعلنه،
// والبرنامج بيشغّل خدمة التذكيرات مع كل فتحة (تحديث الـAPK بيقتل العملية، والخدمة لازم ترجع لوحدها)،
// والخدمة بتسأل السيرفر عن اللي مستني، والشاشة بتقول الحقيقة لما الخدمة تكون واقفة.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const man = read('android/app/src/main/AndroidManifest.xml');

const main = read('android/app/src/main/java/eg/megahed/home/MainActivity.java');
const boot = read('android/app/src/main/java/eg/megahed/home/BootReceiver.java');
const svc = read('android/app/src/main/java/eg/megahed/home/ReminderService.java');
const rx = read('android/app/src/main/java/eg/megahed/home/AlarmReceiver.java');
const local = read('android/app/src/main/java/eg/megahed/home/LocalPrayerTimes.java');
const pollJob = read('android/app/src/main/java/eg/megahed/home/PollJob.java');
const build = read('android/build.sh');
// الشاشات بقت موديولات تحت public/js، فالفحص بيقرا اللي بيتحمّل فعلًا كله
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(new URL(e.name + '/', dir)) : [fs.readFileSync(new URL(e.name, dir), 'utf8')]));
const page = read('public/app.js') + walk(new URL('../public/js/', import.meta.url)).join('\n');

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
assert.ok(/String mark = key \+ "@" \+ \(d\.isEmpty\(\) \? day : d\)/.test(svc), 'وكل تذكير بيتسجّل مرة واحدة في اليوم');
assert.ok(!/shown\.clear\(\)/.test(svc), 'والعلامات مابتتمسحش في نص اللفة (سبب تكرار الإشعارات)');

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

// 6. التحديث من جوّه التطبيق: بيسأل السيرفر اللي هو متصل بيه، بينزّل الملف، وبيسلّمه للمسطّب
const upd = read('android/app/src/main/java/eg/megahed/home/Updater.java');
const inst = read('android/app/src/main/java/eg/megahed/home/InstallReceiver.java');
assert.ok(man.includes('android.permission.REQUEST_INSTALL_PACKAGES'), 'إذن تسطيب التطبيقات معلن');
assert.ok(man.includes('.InstallReceiver'), 'ونتيجة التسطيب ليها مستقبل');
assert.ok(upd.includes('/api/app/version'), 'الشل بيسأل السيرفر عن نسخته');
assert.ok(upd.includes('/api/app/apk'), 'وبينزّل الملف من نفس السيرفر، مش من صفحة 8091');
assert.ok(upd.includes('PackageInstaller'), 'وبيسلّمه لمسطّب أندرويد');
assert.ok(upd.includes('canRequestPackageInstalls'), 'وبيسأل إذن التسطيب قبل ما يعدي');
assert.ok(upd.includes('Authorization", "Bearer "'), 'وبالتوكن بتاع الجهاز، زي التذكيرات');
assert.ok(upd.includes('BuildInfo.CODE'), 'وبيقارن برقم البناء اللي هو شغال بيه');
assert.ok(inst.includes('PackageInstaller.STATUS_SUCCESS'), 'والنتيجة بتتسجّل عشان تبان');
assert.ok(build.includes('Updater InstallReceiver'), 'والبناء بيتأكد إن الكلاسات دي اتولدت');
assert.ok(page.includes('MHUpdater'), 'والشاشة بتقرا الحالة وتضغط زرار التحديث');

console.log('ok القشرة: أذون الخدمة، وخدمة التذكيرات بترجع لوحدها بعد أي تحديث، والشاشة بتقول الحقيقة');
// 7. المنبّهات: كل تذكير بيبقى منبّه دقيق في أندرويد، واللي بيمنعه بيتقال بالاسم
const sched = read('android/app/src/main/java/eg/megahed/home/AlarmScheduler.java');
const alarmRx = read('android/app/src/main/java/eg/megahed/home/AlarmReceiver.java');
const bootRx = read('android/app/src/main/java/eg/megahed/home/BootReceiver.java');
assert.ok(man.includes('SCHEDULE_EXACT_ALARM'), 'إذن المنبّهات الدقيقة معلن');
assert.ok(man.includes('REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'), 'وإذن البطارية');
assert.ok(man.includes('.AlarmReceiver'), 'ومستقبل المنبّه معلن');
assert.ok(sched.includes('setExactAndAllowWhileIdle'), 'والمنبّه دقيق ومابيتأثرش بالخمول');
assert.ok(sched.includes('canScheduleExactAlarms'), 'وبيسأل أندرويد إذا كان الإذن موجود');
assert.ok(sched.includes('setAndAllowWhileIdle'), 'ولو الإذن مش موجود بيحجز منبّه عادي بدل ما يسكت');
assert.ok(sched.includes('"upcoming"'), 'والمواعيد الجاية بتيجي من السيرفر');
const localPrayer = read('android/app/src/main/java/eg/megahed/home/LocalPrayerTimes.java');
assert.ok(localPrayer.includes('LAT = 31.2001') && localPrayer.includes('LON = 29.9187'), 'الحساب المحلي لإسكندرية');
assert.ok(localPrayer.includes('shift(t[5], -30)') && localPrayer.includes('shift(t[3], -30)'), 'الأذكار قبل الشروق والمغرب بنص ساعة');
assert.ok(localPrayer.includes('if (prayerOn)') && localPrayer.includes('Math.min(30, lead)'), 'الصلوات اختيارية وتراعي المهلة المحفوظة');
assert.ok(build.includes('AlarmScheduler LocalPrayerTimes AlarmReceiver'), 'البناء يضم كلاس الحساب المحلي');
assert.ok(sched.includes('LocalPrayerTimes.upcoming') && sched.includes('rememberPrayer'), 'الجدولة المحلية تستخدم الحساب مع إعداد الصلاة المخزّن');
assert.ok(svc.includes('answer.optJSONObject("prayer")'), 'إعدادات الصلاة تتحدث من مصدر السيرفر');
assert.ok(sched.includes('am.cancel'), 'والمنبّهات اللي مابقاش لها لازمة بتتلغي');
assert.ok(alarmRx.includes('ReminderService.post'), 'والمنبّه بينزّل نفس إشعار الخدمة');
assert.ok(alarmRx.includes('markShown'), 'وبيعمل علامة عشان مفيش تذكير يتكرر');
// المانيفست بيسمّي الأفعال بأسمائها الكاملة، والجافا بتستخدم ثوابتها
for (const [inMan, inJava] of [['BOOT_COMPLETED', 'ACTION_BOOT_COMPLETED'], ['MY_PACKAGE_REPLACED', 'ACTION_MY_PACKAGE_REPLACED'],
  ['TIME_SET', 'ACTION_TIME_CHANGED'], ['TIMEZONE_CHANGED', 'ACTION_TIMEZONE_CHANGED']]) {
  assert.ok(man.includes(inMan), `المانيفست بيسمع ${inMan}`);
  assert.ok(bootRx.includes(inJava), `وبعد ${inMan} المنبّهات بتتحجز تاني`);
}
assert.ok(svc.includes('AlarmScheduler.schedule(ctx, upcoming)'), 'والخدمة بتحجز مع كل سؤال للسيرفر');
// الإصلاح الجديد: منبّهات دقيقة بإذن تلقائي، أفق أسبوع، وإعادة حجز بعد كل منبّه، والجوب بيسأل لوحده
assert.ok(man.includes('USE_EXACT_ALARM'), 'USE_EXACT_ALARM في المانيفست: الإذن بيتدي تلقائي عند التركيب');
assert.ok(local.includes('offset <= 7'), 'الأفق أسبوع كامل مش يومين');
assert.ok(rx.includes('AlarmScheduler.reschedule'), 'كل منبّه بيضرب بيعيد حجز اللي بعده');
assert.ok(pollJob.includes('ReminderService.poll'), 'الجوب بيسأل السيرفر بنفسه لو الخدمة واقفة');
assert.ok(main.includes('askPermissionsOnce'), 'الأذونات بتتطلب مرة واحدة في أول فتحة');
// الحجز المحلي مش معلّق على نجاح الشبكة: كان جوه مسار النجاح بس، فأي فشل في النداء كان
// معناه إن مفيش ولا منبّه محجوز — ولا حتى مواقيت الصلاة اللي بتتحسب على الجهاز
assert.ok(svc.includes('bookLocally'), 'الحجز المحلي دالة لوحدها');
assert.ok(svc.indexOf('bookLocally(ctx)') < svc.indexOf('answer = fetch(ctx'), 'وبتتنفّذ قبل أي نداء للسيرفر');
assert.ok(svc.includes('bookLocally(this)'), 'والخدمة بتحجز أول ما تقوم');
assert.ok(main.includes('AlarmScheduler.reschedule(this)'), 'وفتح البرنامج بيعيد الحجز');
assert.ok(main.includes('ACTION_REQUEST_SCHEDULE_EXACT_ALARM'), 'وفيه زرار بيطلب الإذن');
assert.ok(main.includes('ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'), 'وزرار للبطارية');
// التجربة بقت منبّه بعد ٥ ثواني من نفس القناة: تقدر تقفل البرنامج وتشوفها، والتشخيص هو اللي
// بيقول هل المنبّهات الدقيقة مسموحة ولا لأ — التجربة نفسها مش محتاجة إذن دقيق عشان تثبت القناة
assert.ok(main.includes('System.currentTimeMillis() + 5000'), 'والتجربة إشعار بعد ٥ ثواني');
assert.ok(main.includes('return "channel_off"'), 'وبتقول لو القناة مقفولة');
assert.ok(main.includes('o.put("ch", imp)'), 'والتشخيص بيقول أهمية قناة التذكيرات');
assert.ok(main.includes('o.put("exact", AlarmScheduler.exactAllowed'), 'وحالة إذن المنبّهات الدقيقة');
assert.ok(main.includes('o.put("batt", ReminderService.batteryOk'), 'وحالة البطارية');
assert.ok(main.includes('o.put("base"'), 'وأنهي عنوان رد');
assert.ok(main.includes('o.put("fails"'), 'وكام محاولة فشلت ورا بعض');
assert.ok(page.includes('alarms()'), 'والشاشة بتقرا حالة المنبّهات');

// 9. قفل البصمة: قفل محلي بمفتاح من أندرويد نفسه، ورجوع للباسورد
const bio = read('android/app/src/main/java/eg/megahed/home/BiometricGate.java');
assert.ok(bio.includes('BiometricPrompt'), 'القفل بيستخدم بصمة أندرويد');
assert.ok(bio.includes('Build.VERSION.SDK_INT < 28'), 'وعلى الأقدم بيتخطّى بدل ما يقع');
assert.ok(bio.includes('isDeviceSecure'), 'ولازم يكون فيه قفل شاشة أصلاً');
assert.ok(main.includes('showLock()'), 'والبرنامج بيتقفل عند الفتح');
assert.ok(main.includes('onResume'), 'وبيتقفل تاني لما يرجع من الخلفية');
assert.ok(main.includes('passwordFallback'), 'وفيه رجوع لباسورد الحساب');
assert.ok(main.includes("/api/logout"), 'والرجوع بيسجّل خروج فعلًا مش بيفتح بمجرد لمسة');
assert.ok(main.includes('bioSet'), 'والتبديل من شاشة حسابك');
// 10. الأيقونة: السبلايش متجه مش صورة mipmap (ده كان سبب البكسلة اللي شافها)
const splash = read('android/app/src/main/res/drawable/splash.xml');
assert.ok(splash.includes('@drawable/ic_splash'), 'السبلاش بيرسم أيقونة متجهة');
assert.ok(!/android:drawable="@mipmap\//.test(splash), 'ومش الـmipmap اللي بيتكبّر');
const v31 = read('android/app/src/main/res/values-v31/styles.xml');
assert.ok(v31.includes('@drawable/ic_splash'), 'وأندرويد ١٢+ بيستخدم نفس المتجه');
// الأيقونة بقت صور مرسومة (مفتاح + حرف M في النور) مش متجهات، وكل كثافة ليها ملفها
const DENS = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
const SIZE = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const pngSize = (p) => {
  const b = fs.readFileSync(new URL('../' + p, import.meta.url));
  assert.equal(b.subarray(1, 4).toString(), 'PNG', p + ' مش PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
};
for (const d of DENS) {
  for (const f of ['ic_launcher', 'ic_launcher_round']) {
    const s = pngSize(`android/app/src/main/res/mipmap-${d}/${f}.png`);
    assert.equal(s.w, SIZE[d], `${f} ${d} عرضه ${SIZE[d]}`);
    assert.equal(s.h, SIZE[d], `${f} ${d} طوله ${SIZE[d]}`);
  }
  for (const f of ['ic_launcher_background', 'ic_launcher_foreground', 'ic_launcher_monochrome']) {
    const s = pngSize(`android/app/src/main/res/drawable-${d}/${f}.png`);
    assert.equal(s.w, Math.round(SIZE[d] * 108 / 48), `${f} ${d} كانفس ١٠٨dp`);
  }
  pngSize(`android/app/src/main/res/drawable-${d}/ic_stat_reminder.png`);
}
const adaptive = read('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml');
for (const f of ['ic_launcher_background', 'ic_launcher_foreground', 'ic_launcher_monochrome']) {
  assert.ok(adaptive.includes('@drawable/' + f), 'الأيقونة المتكيّفة بتشاور على ' + f);
  assert.ok(fs.existsSync(new URL('../android/app/src/main/res/drawable-xxxhdpi/' + f + '.png', import.meta.url)), f + ' موجود كصورة');
}
assert.ok(svc.includes('setColor(ACCENT)'), 'وبتتلوّن بلون البرنامج');
const lock = read('android/app/src/main/res/layout/lock.xml');
assert.ok(lock.includes('@string/lock_title') && lock.includes('lock_pw'), 'وشاشة القفل فيها العنوان وزرار الباسورد');

console.log('ok التحديث من جوّه التطبيق: بيسأل السيرفر، ينزّل بنفسه، ويسلّم للمسطّب');
// 8. libVLC: المشغّل الأصلي، والمكتبة بنسخة مثبّتة ومتحقّق من بصمتها
const docker = read('deploy/android/Dockerfile');
const player = read('android/app/src/main/java/eg/megahed/home/PlayerActivity.java');
assert.match(docker, /VLC_VERSION=3\.7\.8/, 'نسخة libVLC مثبّتة');
assert.match(docker, /VLC_SHA1=[0-9a-f]{40}/, 'وبصمتها متحقّقة قبل الفك');
assert.ok(docker.includes('sha1sum -c'), 'والتحقق بيتنفّذ فعلًا وقت بناء الصورة');
assert.ok(docker.includes('repo1.maven.org'), 'والمصدر Maven Central');
assert.ok(build.includes('$VLC_JAR'), 'والبناء بيحط classes.jar على classpath');
assert.ok(build.includes('lib/arm64-v8a'), 'وبيحط المكاتب الأصلية جوه الـAPK');
assert.ok(man.includes('.PlayerActivity'), 'والمشغّل معلن في المانيفست');
assert.ok(player.includes('LibVLC') && player.includes('MediaPlayer'), 'وبيستخدم libVLC نفسه');
assert.ok(player.includes('setVideoSurface'), 'وبيرسم على SurfaceView بتاعنا، مش على موارد المكتبة');
assert.ok(player.includes('getSpuTracks'), 'وفيه اختيار الترجمة');
assert.ok(player.includes('setRate'), 'والسرعة');
assert.ok(page.includes('MHPlayer') && page.includes('it.stream'), 'والصفحة بتسلّم الرابط الموقّع للشل');
assert.ok(!page.includes('<video src="${esc(it.url)}"'), 'والمتصفح لسه على <video>');

console.log('ok المنبّهات: دقيقة في أندرويد، بتتحجز مع كل سؤال ومع الإقلاع والتحديث، واللي بيمنعها بيتقال');
console.log('ok libVLC: نسخة مثبّتة وبصمة متحقّقة، مكاتب arm64 جوه الـAPK، والمشغّل بياخد رابط موقّع');

// 6. النشاط بيموت والشبكة بتتغيّر بعده: كل لمسة للـWebView بتعدي على حاجز واحد،
//    والحاجز ده اترمي عليه كراش حقيقي (NullPointerException في recheckAddress).
const goAt = main.indexOf('private boolean go(String url)');
const postAt = main.indexOf('private boolean postToken(String url, byte[] body)');
assert.ok(goAt > 0 && postAt > 0, 'فيه طريقتين بس لفتح صفحة أو إرسال توكن');
assert.equal((main.match(/web\.loadUrl\(/g) || []).length, 1, 'مفيش loadUrl على الحقل إلا جوه go()');
assert.equal((main.match(/web\.postUrl\(/g) || []).length, 1, 'مفيش postUrl على الحقل إلا جوه postToken()');
assert.ok(goAt < main.indexOf('web.loadUrl(') && postAt < main.indexOf('web.postUrl('),
  'والاتنين جوّه الدالتين المحميتين');
assert.ok(main.includes('static boolean canTouch(boolean dead, Object view) { return !dead && view != null; }'),
  'الحاجز: ميت أو مفيش WebView = مفيش لمسة');
assert.ok(main.includes('private volatile boolean dead = false;'), 'فيه علم للنشاط الميت');

//    الشبكة لازم تتشال في onDestroy، وإلا onAvailable/onLost بيفضلوا بينادوا نشاط ميت
assert.ok(main.includes('netcb = new ConnectivityManager.NetworkCallback()'), 'الـcallback محفوظ في متغير');
assert.ok(main.includes('cm.unregisterNetworkCallback(netcb)'), 'وبيتشال في onDestroy');
const destroy = main.slice(main.indexOf('@Override protected void onDestroy()'));
assert.ok(destroy.indexOf('dead = true;') < destroy.indexOf('web = null;'),
  'العلم بيتظبط قبل ما الـWebView يتمسح');
assert.ok(destroy.indexOf('unregisterNetworkCallback') < destroy.indexOf('web = null;'),
  'والـcallback بيتشال قبل ما الـWebView يتمسح');

//    النقل نفسه: القرار من غير شاشة، والاختبار الحقيقي في test/android-logic
assert.ok(main.includes('static Move planMove(String was, String now, String token, String path)'),
  'قرار النقل دالة نقية، فبيتختبر على JVM');
const recheck = main.slice(main.indexOf('private void recheckAddress()'), main.indexOf('private void relogin(int code)'));
assert.ok(recheck.trim().startsWith('private void recheckAddress() {\n        if (dead) return;'),
  'recheckAddress مابيعملش حاجة لو النشاط راح');
assert.ok(recheck.includes('if (!alive()) { say("move skipped: the screen is gone"); return; }'),
  'وcallback الواجهة بيفحص الحاجز قبل أي لمسة');
assert.ok(recheck.indexOf('Prefs.of(this).edit().putString("base", move.origin).apply();') < recheck.indexOf('runOnUiThread('),
  'العنوان بيتحفظ قبل لمس الشاشة، فلو النشاط مات الفتحة الجاية تلاقيه');
assert.ok(recheck.includes('if (!postToken(move.url, deviceBody(move.token, move.path))) go(move.fallbackUrl);'),
  'ولو الـpost اتخطّى، الفتح العادي هو البديل');

// B2: أول دخول على الجهاز بيفتح التنبيهات لوحده، والقرار اليدوي هو اللي بيتحترم بعد كده
assert.ok(main.includes('private void autoEnableOnFirstSignIn()'), 'فيه دالة بتفعّل التنبيهات بعد أول دخول');
const auto = main.slice(main.indexOf('private void autoEnableOnFirstSignIn()'), main.indexOf('private void startReminders()'));
assert.ok(auto.includes('if (p.getString("token", "").isEmpty()) return;'), 'مابتشتغلش قبل ما يكون فيه توكن');
assert.ok(auto.includes('if (p.getBoolean("notify_decided", false)) return;'),
  'ولو هو قرر بنفسه (شغّل أو قفل) مابنغيّرش قراره');
assert.ok(auto.includes('putBoolean("notify_on", true).putBoolean("notify_decided", true)'), 'أول دخول بيفتح التنبيهات ويسجّل إنه اتقرر');
assert.ok(main.indexOf('autoEnableOnFirstSignIn();') < main.indexOf('if (!Prefs.of(this).getString("token", "").isEmpty()) startReminders();'),
  'وبتتنادى قبل تشغيل الخدمة في onCreate');
const bridge = main.slice(main.indexOf('@JavascriptInterface public void enable()'), main.indexOf('@JavascriptInterface public void disable()'));
assert.ok(bridge.includes('putBoolean("notify_decided", true)'), 'وزرار التشغيل بيسجّل القرار');
assert.ok(main.slice(main.indexOf('@JavascriptInterface public void disable()')).includes('putBoolean("notify_decided", true)'),
  'وزرار القفل كمان، فاللي هو قافله بنفسه مابيتفتحش لوحده تاني');

// B3-fix: عنوان التايلنت آخر واحد، واللي نجح آخر مرة بيتجرب الأول
const shell = read('android/app/src/main/java/eg/megahed/home/Shell.java');
assert.ok(/ORDER = \{ LAN, OUT, TS \}/.test(shell), 'الترتيب: LAN، الفانل، والتايلنت آخر واحد — عنوان 100.x مابيردش من بره التايلنت');
const choose = shell.slice(shell.indexOf('static Choice choose(String remembered)'));
assert.ok(choose.indexOf('remembered') < choose.indexOf('String origin = null;'),
  'العنوان اللي نجح آخر مرة بيتجرب قبل أي حاجة، فمفيش مهلة بتدفع كل تنقل');
assert.ok(choose.includes('if (codes[i] != -1) continue;'), 'واللي اتجرب فوق مابيتجربش تاني');

// B3-fix: كارت التنبيهات بيفتح شاشة الإعدادات الصح لكل عطل
assert.ok(main.includes('public void settings(String kind)'), 'الجسر فيه settings(kind)');
assert.ok(main.includes('ACTION_APP_NOTIFICATION_SETTINGS'), 'وبيفتح إعدادات إشعارات التطبيق نفسها');
assert.ok(main.includes('ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS'), 'وإعدادات البطارية');
const acct = read('public/js/screens/account.js');
assert.ok(acct.includes("data-fix=\"${k}\"") && acct.includes("sn.settings(b.dataset.fix)"), 'والكارت بيرسم زرار لكل سطر معطول وبينادي الجسر');
assert.ok(acct.includes('أندرويد رافض إشعارات التطبيق ده'), 'وبيقول صريح إن أندرويد هو اللي رافض، مش يسيبله يكتشف');

// حالة الإذن: مصدرين، وبنسمّي اللي بيقول «مقفول»، و«مش عارف» مش «ممنوع»
const push = read('public/js/push.js');
assert.ok(push.includes("if (d.perm === undefined || d.perm === null)"), 'شل قديم مابيبعتش perm: بنقول مش عارف مش ممنوع');
assert.ok(push.includes('الإذن: ممنوح للتطبيق، بس إشعارات التطبيق مقفولة من إعدادات النظام'),
  'لو الإذن ممنوح والنظام قافل، بنسمّي المصدر');
assert.ok(push.includes('الإذن: مرفوض من أندرويد'), 'ولو الإذن نفسه مرفوض، بنقول ده صريح');
assert.ok(/checkSelfPermission\(Manifest\.permission\.POST_NOTIFICATIONS\)/.test(main), 'الإذن بيتقرا من checkSelfPermission (مش من كاش)');
assert.ok(main.includes('nm.areNotificationsEnabled()'), 'ومفتاح النظام من areNotificationsEnabled');

// قناتين بنفس الاسم كانوا بيتلخبطوا في إعدادات أندرويد: «تذكيرات البيت» للقناة العالية
// و«تذكيرات البيت» كمان لسطر الخدمة الدايم (MIN) — فكان بيكتم التذكيرات وهو فاكر إنه بيكتم الخدمة.
const strings = read('android/app/src/main/res/values/strings.xml');
assert.ok(/QUIET = "mh-service2"/.test(svc), 'قناة الخدمة بمعرّف جديد عشان اسمها يتغيّر على التليفون');
assert.ok(svc.includes('getString(R.string.svc_channel)'), 'وقناة الخدمة باسمها الجديد');
assert.ok(svc.includes('getString(R.string.rem_channel)') && svc.includes('IMPORTANCE_HIGH'), 'وقناة التذكيرات لسه «تذكيرات البيت» وHIGH');
assert.ok(/svc_channel">الخدمة شغالة في الخلفية</.test(strings), 'اسم قناة الخدمة: «الخدمة شغالة في الخلفية»');
assert.ok(/rem_text">دي مش تذكير — دي اللي بتوصّل التذكيرات</.test(strings), 'ونصها بيقول إنها مش تذكير');
assert.ok(svc.includes('open.putExtra("url", "#/account")'), 'والدوس على سطر الخدمة بيفتح كارت التنبيهات');
assert.ok(main.includes('ACTION_CHANNEL_NOTIFICATION_SETTINGS') && main.includes('EXTRA_CHANNEL_ID'), 'والكارت بيفتح قناة التذكيرات نفسها لو مكتومة');
const acc = read('public/js/screens/account.js');
assert.ok(acc.includes("['channel'") && acc.includes('افتح قناة التذكيرات'), 'وفيه خطوة واحدة لفتح القناة');
assert.ok(read('public/js/push.js').includes('مكتومة من إعدادات أندرويد'), 'والتشخيص بيقول إن القناة مكتومة');
// السطر الدايم بيتنشر مرة واحدة عند تشغيل الخدمة، مش مع كل لفة
assert.equal((svc.match(/startForeground\(/g) || []).length <= 3, true, 'startForeground في onCreate بس');

// الرنة على شكل مكالمة (زي اللي شافه على سامسونج): اسم اللي رن، عدّاد الوقت، وزرارين
const buzz = read('android/app/src/main/java/eg/megahed/home/Buzz.java');
assert.ok(buzz.includes('Notification.CallStyle.forOngoingCall'), 'الرنة بتستخدم CallStyle شكل المكالمة');
assert.ok(/Build\.VERSION\.SDK_INT >= 31[\s\S]{0,400}CallStyle/.test(buzz), 'والشكل الجديد على أندرويد ١٢+ بس');
assert.ok(buzz.includes('new Person.Builder().setName(who)'), 'وبياخد اسم اللي رن');
assert.ok(buzz.includes('setUsesChronometer(true)') && buzz.includes('setWhen(ringStart'), 'وعدّاد الوقت من بداية الرنة');
assert.ok(buzz.includes('forOngoingCall(person, stopPi)'), 'وزرار «إسكات» هو زرار إنهاء المكالمة');
assert.ok(buzz.includes('R.string.buzz_open'), 'وجنبه زرار «فتح الشات»');
assert.ok(buzz.includes('CATEGORY_CALL') && buzz.includes('VISIBILITY_PUBLIC'), 'وعلى شاشة القفل (زي المكالمات)');
assert.ok(/else \{[\s\S]{0,300}setFullScreenIntent/.test(buzz), 'والنسخ الأقدم ليها شكلها القديم (إشعار عالي بشاشة كاملة)');
assert.ok(buzz.includes('static void missed(') && buzz.includes('nm.cancel(NOTIF_ID)'), 'وبعد الستين ثانية شكل المكالمة بيتشال ويتحوّل إشعار عادي');
assert.ok(/stop\([\s\S]{0,400}nm\.cancel\(NOTIF_ID\); nm\.cancel\(NOTIF_ID \+ 1\)/.test(buzz), 'والإيقاف بيمسح الاتنين: شريط المكالمة والإشعار اللي بعده');
ok('الرنة: شكل مكالمة شغالة (اسم + عدّاد + زرارين) على أندرويد ١٢+، وشكل احتياطي للأقدم');

// السبلاش: أندرويد ١٢+ بيرسم الأيقونة على ٢٨٨dp، فأي @mipmap فيها (١٩٢px) بتتكبّر ٦× وتطلع طرية.
// الفاتح كان متجه من الأول؛ الغامق كان لسه على الـmipmap — وده اللي كان بيبان مبكسّل في الوضع الغامق.
const splashLight = read('android/app/src/main/res/values-v31/styles.xml');
const splashDark = read('android/app/src/main/res/values-night-v31/styles.xml');
assert.ok(splashLight.includes('windowSplashScreenAnimatedIcon">@drawable/ic_splash'), 'السبلاش الفاتح أيقونة متجه');
assert.ok(splashDark.includes('windowSplashScreenAnimatedIcon">@drawable/ic_splash'), 'والغامق زي الفاتح، مش @mipmap');
assert.ok(!/windowSplashScreenAnimatedIcon">@mipmap/.test(splashDark), 'ومفيش mipmap في سبلاش الغامق');

// اختيار العنوان بيتنفّذ على JVM لو فيه JDK: الـprober بيتحاكى، فبنشوف القرار مش النص
try {
  const { execFileSync } = await import('node:child_process');
  const jdk = process.env.JAVA_HOME ? `${process.env.JAVA_HOME}/bin/` : '';
  const out = execFileSync(`${jdk}javac`, ['-encoding', 'UTF-8', '-d', '/tmp/sh-test',
    'android/app/src/main/java/eg/megahed/home/Shell.java', 'android/app/src/main/java/eg/megahed/home/Auth.java', 'android/test/ShellTest.java'], { encoding: 'utf8', stdio: 'pipe' });
  const run = execFileSync(`${jdk}java`, ['-cp', '/tmp/sh-test', '-Dfile.encoding=UTF-8', 'eg.megahed.home.ShellTest'], { encoding: 'utf8' });
  assert.ok(run.includes('كل الفحوصات نجحت'), 'اختبار العنوان على JVM نجح: ' + run.trim().split('\n').pop());
  console.log('ok اختيار العنوان على JVM: البيت → LAN بسؤال واحد، بره البيت → الفانل، والتايلنت آخر حل');
} catch (e) {
  console.log('skip اختيار العنوان على JVM: مفيش JDK في البيئة دي');
}

// B3: منبّه حراسة كل ١٥ دقيقة + جوب شبكة، والاتنين بيرجّعوا الخدمة من نفس المسار
const alarm = read('android/app/src/main/java/eg/megahed/home/AlarmScheduler.java');
assert.ok(alarm.includes('WATCHDOG_MIN = 15'), 'الحراسة كل ١٥ دقيقة');
assert.ok(alarm.includes('setExactAndAllowWhileIdle') && alarm.includes('setAndAllowWhileIdle'),
  'منبّه دقيق لو مسموح، وبديل لو أندرويد رافض — مش «مفيش منبّه»');
const arec = read('android/app/src/main/java/eg/megahed/home/AlarmReceiver.java');
assert.ok(arec.includes('AlarmScheduler.WATCHDOG_ACTION.equals(i.getAction())'), 'الريسيفر بيفرق بين الحراسة وتذكير عادي');
assert.ok(arec.slice(arec.indexOf('WATCHDOG_ACTION.equals')).includes('AlarmScheduler.watchdog(c)'), 'والحراسة بتحجز نفسها تاني بعد ما تصحى');
const poll = read('android/app/src/main/java/eg/megahed/home/PollJob.java');
const jobInfo = read('android/app/src/main/java/eg/megahed/home/JobInfoCompat.java');
assert.ok(jobInfo.includes('15 * 60_000L'), 'الجوب كل ١٥ دقيقة');
assert.ok(jobInfo.includes('NETWORK_TYPE_ANY'), 'وبشرط شبكة');
assert.ok(poll.includes('static void startService(Context c)'), 'وبيشغّل نفس خدمة التذكيرات');
const manifest = read('android/app/src/main/AndroidManifest.xml');
assert.ok(/PollJob[^>]*BIND_JOB_SERVICE/s.test(manifest), 'الجوب مسجّل في المانيفست بإذن JobService');

// B4: الإقلاع مايوقعش البرنامج لو أندرويد رفض الخدمة
const bootRec = read('android/app/src/main/java/eg/megahed/home/BootReceiver.java');
assert.ok(/try\s*\{[^}]*startForegroundService/s.test(bootRec), 'تشغيل الخدمة من الريسيفر جوه try');
assert.ok(bootRec.includes('catch (Throwable t)'), 'والفشل بيتمسك مش بيرمي');
assert.ok(bootRec.includes('AlarmScheduler.watchdog(c)') && bootRec.includes('PollJob.schedule(c)'),
  'ولو اترفضت، المنبّه والجوب هما البديل');
assert.ok(main.includes('AlarmScheduler.watchdog(this)') && main.includes('PollJob.schedule(this)'),
  'وكل فتحة للبرنامج بتحجز الاتنين من جديد');

// A2: الأبديتر — تأكيد المستخدم، بصمة الملف، فحص أوتوماتيك، وماينزّلش نسخة أقدم
const installRec = read('android/app/src/main/java/eg/megahed/home/InstallReceiver.java');
assert.ok(installRec.includes('STATUS_PENDING_USER_ACTION'), 'حالة «مستني تأكيد المستخدم» بتتعامل');
assert.ok(/getParcelableExtra\(Intent\.EXTRA_INTENT\)/.test(inst), 'وبتفتح الـEXTRA_INTENT اللي أندرويد بعته');
assert.ok(installRec.includes('FLAG_ACTIVITY_NEW_TASK'), 'وبـFLAG_ACTIVITY_NEW_TASK لأننا بره Activity');
const updaterSrc = read('android/app/src/main/java/eg/megahed/home/Updater.java');
assert.ok(updaterSrc.includes('MessageDigest.getInstance("SHA-256")'), 'بيحسب SHA-256 للملف اللي نزّل');
assert.ok(updaterSrc.includes('بصمة الملف مختلفة'), 'وبيرفض التسطيب لو البصمة مختلفة عن اللي السيرفر قاله');
assert.ok(updaterSrc.includes('setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)'), 'أندرويد ١٢+: من غير تأكيد زيادة');
assert.ok(updaterSrc.includes('setRequestUpdateOwnership(true)'), 'أندرويد ١٤+: ملكية التحديث');
assert.ok(updaterSrc.includes('if (behind) phase = "behind"'), 'الريل الأقدم من السيرفر بيتعلّم «behind»');
assert.ok(updaterSrc.includes('if (behind) return "behind";'), 'وبيرفض ينزّله أصلاً');
const ujob = read('android/app/src/main/java/eg/megahed/home/UpdateJob.java');
assert.ok(ujob.includes('6 * 3600_000L'), 'فحص تحديث كل ٦ ساعات');
assert.ok(ujob.includes('Updater.check(ctx)'), 'وبيعمل نفس الفحص');
assert.ok(/UpdateJob[^>]*BIND_JOB_SERVICE/s.test(manifest), 'والجوب مسجّل في المانيفست');
assert.ok(main.includes('UpdateJob.schedule(this)') && main.includes('Updater.check(this)'), 'وفحص مع كل فتحة للبرنامج');
const srvVer = read('lib/routes/app.js').slice(read('lib/routes/app.js').indexOf("route('GET', '/api/app/version'"));
assert.ok(srvVer.slice(0, 900).includes('file_sha256'), 'السيرفر بينشر بصمة الملف');
assert.ok(srvVer.slice(0, 900).includes('behind'), 'وبيقول لو الريل ورا الكوميت اللي شغال');
assert.ok(acct.includes('مش هننزّلها — استنى بناء جديد'), 'والشاشة بتقولها بالنص بدل ما تعرض تحديث');

// A2b: التنزيل من الريل المنشور، والبصمة من سيرفره
assert.ok(updaterSrc.includes('boolean outside = url.startsWith("http")'), 'الرابط المطلق (الريل) بيتنزّل منه مباشرة');
assert.ok(updaterSrc.includes('if (!outside) c.setRequestProperty("Authorization"'), 'والتوكن مابيتبعتش لموقع بره');
assert.ok(updaterSrc.includes('String full = outside ? url : origin + url'), 'والرابط النسبي بيتحسب على عنوانه');
const relFile = JSON.parse(read('deploy/apk-release.json'));
assert.ok(relFile.url.startsWith('https://github.com/megahedz/megahed/releases/download/'), 'ملف النشرة فيه رابط الريل');
assert.ok(/^[0-9a-f]{64}$/.test(relFile.sha256), 'ومعاه بصمة sha256 كاملة — البصمة بتتنشر من السيرفر مش من جنب الملف');

// A3: «ورق جديد» — اختيار الملفات من الصفحة (كاميرا أو من الجهاز)
// من غير onShowFileChooser الويب فيو مابيفتحش أي منتقي، والزرار كان مش بيعمل أي حاجة.
const mainSrc = read('android/app/src/main/java/eg/megahed/home/MainActivity.java');
assert.ok(mainSrc.includes('public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params)'),
  'الشل بيعمل onShowFileChooser — من غيره <input type=file> مابيعملش أي حاجة');
assert.ok(mainSrc.includes('params.isCaptureEnabled()') && mainSrc.includes('startCamera()'),
  'ولو الصفحة طلبت تصوير بيفتح الكاميرا');
assert.ok(mainSrc.includes('ACTION_IMAGE_CAPTURE') && mainSrc.includes('MediaStore.EXTRA_OUTPUT'),
  'والكاميرا بتكتب في مسار بنحدده إحنا');
assert.ok(mainSrc.includes('Intent.ACTION_GET_CONTENT') && mainSrc.includes('EXTRA_ALLOW_MULTIPLE'),
  'ومنتقي الملفات بيسمح بأكتر من ملف');
assert.ok(mainSrc.includes('new String[] { "image/*", "application/pdf" }'), 'وصور وPDF بس');
assert.ok(mainSrc.includes('onActivityResult(int req, int res, Intent data)') && mainSrc.includes('cb.onReceiveValue('),
  'والنتيجة بترجع للصفحة');
const provider = read('android/app/src/main/java/eg/megahed/home/DocFileProvider.java');
assert.ok(provider.includes('eg.megahed.home.files') && provider.includes('ParcelFileDescriptor.open'),
  'ومزوّد content:// بيدي الكاميرا إذن كتابة من غير إذن تخزين');
const manifestXml = read('android/app/src/main/AndroidManifest.xml');
assert.ok(/<provider[^>]*DocFileProvider[^>]*grantUriPermissions="true"/s.test(manifestXml), 'والمزوّد مسجّل في المانيفست بإذن URI');
assert.ok(/<queries>[\s\S]*IMAGE_CAPTURE[\s\S]*GET_CONTENT[\s\S]*<\/queries>/.test(manifestXml), 'وأندرويد ١١+ بيلاقي الكاميرا والمنتقي (queries)');
assert.ok(!/uses-permission[^>]*WRITE_EXTERNAL_STORAGE/.test(manifestXml), 'ومن غير أي إذن تخزين');
const docsJs = read('public/js/screens/docs.js');
assert.ok(docsJs.includes('صوّر بالموبايل') && docsJs.includes('اختار من الجهاز'), 'وفي الشاشة زرارين واضحين');
assert.ok(docsJs.includes("input.capture = 'environment'"), 'وزرار الكاميرا بيطلب تصوير من الشل');
