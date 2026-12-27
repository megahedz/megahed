// البند ٧: دليل أول تشغيل للإشعارات — الخطوات العامة، خطوات كل شركة، والفحوصات، وربطه بالشل والصفحة.
// دليل خطوة بخطوة للي عايز يشغّل الإشعارات على موبايله من غير ما يسأل حد.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { brandKey, brandGuide, guideChecks, guideNeeds } from '../public/js/guide.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// ١) الشركة المصنّعة: الشل بيبعتها من Build.MANUFACTURER، وكل واحدة ليها خطواتها
assert.equal(brandKey('Xiaomi'), 'xiaomi');
assert.equal(brandKey('Redmi'), 'xiaomi');
assert.equal(brandKey('POCO'), 'xiaomi');
assert.equal(brandKey('samsung'), 'samsung');
assert.equal(brandKey('HUAWEI'), 'huawei');
assert.equal(brandKey('HONOR'), 'huawei');
assert.equal(brandKey('OPPO'), 'oppo');
assert.equal(brandKey('realme'), 'oppo');
assert.equal(brandKey('OnePlus'), 'oppo');
assert.equal(brandKey(''), 'other');
assert.equal(brandKey(null), 'other');
assert.equal(brandKey('Nokia'), 'other');
ok('الشركة المصنّعة بتتحدد من اسمها: شاومي، سامسونج، هواوي، أوبو/ريلمي، وغيرها');

// ٢) كل شركة ليها اسم وخطوات عربية قصيرة، والشاومي/سامسونج/هواوي/أوبو كلهم بيغطوا التشغيل في الخلفية
const expectations = {
  xiaomi: /التشغيل التلقائي/,
  samsung: /البطارية/,
  huawei: /بدء التشغيل/,
  oppo: /بدء التشغيل التلقائي/,
  other: /البطارية/,
};
for (const [mfr, must] of Object.entries(expectations)) {
  const g = brandGuide(mfr);
  assert.equal(g.key, mfr);
  assert.ok(g.name && g.name.length > 2, `اسم الشركة ${mfr}`);
  assert.ok(g.steps.length >= 3, `خطوات ${mfr} مش أقل من تلاتة`);
  assert.ok(g.steps.every((x) => typeof x === 'string' && x.length > 10 && /[\u0600-\u06FF]/.test(x)),
    `خطوات ${mfr} بالعربي وواضحة`);
  assert.match(g.steps.join(' '), must, `خطوات ${mfr} فيها خطوة ${must}`);
  assert.match(g.steps.join(' '), /الإشعارات|الإشعار/, `خطوات ${mfr} بتقول مكان إشعارات التطبيق`);
}
assert.notDeepEqual(brandGuide('Xiaomi').steps, brandGuide('Samsung').steps, 'كل شركة ليها خطواتها، مش نفس الكلام');
assert.notDeepEqual(brandGuide('Huawei').steps, brandGuide('Oppo').steps);
ok('لكل شركة خطواتها بالعربي: تفعيل الإشعارات، البطارية، والتشغيل في الخلفية');

// ٣) الفحوصات: كل فحص في السلسلة بيبان بحالته لوحده
const allGood = { perm: true, allowed: true, ch: 4, batt: true, exact: true, run: true };
assert.equal(guideNeeds(allGood), false, 'كل حاجة تمام = الدليل مش لازم يظهر لوحده');
assert.equal(guideChecks({}).find((x) => x.key === 'notif').ok, true, 'شل قديم مابيبعتش perm مش معناه ممنوع');
for (const [patch, key] of [
  [{ perm: false }, 'notif'], [{ allowed: false }, 'notif'], [{ ch: 0 }, 'channel'],
  [{ batt: false }, 'battery'], [{ exact: false }, 'exact'], [{ run: false }, 'service'],
]) {
  const d = { ...allGood, ...patch };
  assert.equal(guideChecks(d).find((x) => x.key === key).ok, false, `${key} بيتعلّم عطلان: ${JSON.stringify(patch)}`);
  assert.equal(guideNeeds(d), true, `والدليل لازم يظهر لوحده لما ${key} عطلان`);
}
ok('الفحوصات: الإذن، القناة، البطارية، المنبّهات الدقيقة، والخدمة — وكل واحد بيبان لوحده');

// ٤) الربط: الشل بيقول الشركة وهل الدليل اتقفل، والصفحة بتفتحه لوحدها وبتقفل العلامة
const main = read('android/app/src/main/java/eg/megahed/home/MainActivity.java');
assert.ok(main.includes('o.put("mfr", mfr)'), 'الشل بيبعت الشركة المصنّعة في diag');
assert.ok(main.includes('Build.MANUFACTURER'), 'من Build.MANUFACTURER نفسه');
assert.ok(main.includes('o.put("guide", !p.getBoolean("guide_done", false))'), 'وبيقول هل دليل أول تشغيل لسه مطلوب');
assert.ok(main.includes('public void guideDone()') && main.includes('putBoolean("guide_done", true)'),
  'ولما يتقفل في الصفحة بيتسجّل في الشل عشان مايظهرش لوحده تاني');

const push = read('public/js/push.js');
assert.ok(push.includes('export function openGuide()'), 'فيه openGuide() في push.js');
// الدليل مابقاش يفتح لوحده: محمد طلب إن مفيش حاجة تقف بين الدخول والرئيسية،
// فهو موجود في كارت التنبيهات وبيتفتح بالقصد بس.
assert.ok(!push.includes('maybeFirstRunGuide'), 'الدليل مابيفتحش لوحده خلاص');
assert.ok(push.includes('sn.guideDone') && push.includes('sn.askExact'), 'والزراير بتنده على الجسر الصح');
// «مفيش نت» مابتتقالش غلط: الشل ساعات بيقول «مش على شبكة» والموبايل عليه نت، فبناخد رأي تاني
// من المتصفح نفسه (navigator.onLine) وما بنقولش «مفيش نت» غير لما الاتنين يقولوا كده.
assert.ok(push.includes('export function onlineNow()'), 'فيه رأي تاني عن الشبكة من المتصفح');
assert.ok(push.includes('d.net === false && !onlineNow()'), 'و«مفيش نت» مابتتقالش غير لما الاتنين يقولوا مفيش شبكة');
const today = read('public/js/screens/today.js');
assert.ok(!today.includes('maybeFirstRunGuide'), 'الرئيسية مابتفتحش الدليل لوحده');
const acct = read('public/js/screens/account.js');
assert.ok(acct.includes('id="notifguide"') && acct.includes('openGuide()'), 'وفي كارت التنبيهات زرار بيفتح الدليل في أي وقت');
ok('الربط: الدليل مابيفتحش لوحده، وبيفتح من كارت التنبيهات، وزراره بيفتح إعدادات أندرويد');

// ٥) قناة التذكيرات: أهمية HIGH بصوت واهتزاز ووصول لشاشة القفل
const svc = read('android/app/src/main/java/eg/megahed/home/ReminderService.java');
assert.ok(svc.includes('IMPORTANCE_HIGH'), 'قناة التذكيرات HIGH');
assert.ok(svc.includes('setLockscreenVisibility(Notification.VISIBILITY_PUBLIC)'), 'وبتبان على شاشة القفل');
assert.ok(svc.includes('enableVibration(true)'), 'وبتهتز');
assert.ok(svc.includes('RingtoneManager.TYPE_NOTIFICATION'), 'وبصوت إشعار');
const ch = svc.slice(svc.indexOf('NotificationChannel ch = new NotificationChannel(CHANNEL'));
assert.ok(ch.indexOf('setLockscreenVisibility') < ch.indexOf('nm.createNotificationChannel(ch)'), 'الصوت والاهتزاز والقفل بيتظبطوا قبل إنشاء القناة');
ok('قناة mh-reminders عالية بصوت واهتزاز وعلى شاشة القفل');

// ٦) سجل الأسئلة فيه ملخص جاهز للتشخيص: آخر سؤال، وآخر ساعة، ومن كام عنوان
const srv = read('server.js');
assert.ok(srv.includes('count(*) FILTER (WHERE at > now() - interval \'1 hour\')::int AS last_hour'), 'ملخص: عدد الأسئلة في آخر ساعة');
assert.ok(srv.includes('count(DISTINCT ip)::int AS ips'), 'ومن كام عنوان');
assert.ok(srv.includes('summary: { total: s.total, last_hour: s.last_hour, last_day: s.last_day, ips: s.ips, last_at: s.last_local || null }'),
  'وبيرجع في /api/reminders/polls');
ok('سجل الأسئلة بقى معاه ملخص جاهز للتشخيص');

console.log(`ok ${n} - دليل أول تشغيل للإشعارات`);
