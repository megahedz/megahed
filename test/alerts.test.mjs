// تنبيهات السيرفر: القرار نفسه (إمتى تنبّه، وإمتى تسكت، وإمتى تقول «رجع طبيعي») + الطريق في الـAPI.
// الجزء الأول حسابات بس بأرقام زي اللي بترجع من n8n، والتاني سيرفر حقيقي على داتابيز فاضية.
import assert from 'node:assert/strict';
import http from 'node:http';
import { evaluate, normalise, inQuiet } from '../lib/alerts.js';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// ---------- ١. القرار ----------
const allowed = ['app', 'db', 'n8n'];
const NOW = Date.parse('2026-12-20T10:00:00+02:00');
const body = (over = {}) => ({
  ok: true, ts: NOW,
  containers: [{ name: 'app', state: 'running' }, { name: 'db', state: 'running' }, { name: 'n8n', state: 'running' }],
  disks: [{ mount: '/', pct: 40, avail: 50e9, total: 100e9 }],
  mem: { total: 8e9, used: 4e9, swap_total: 2e9, swap_used: 0 },
  temp_max: 55,
  backup: { at: NOW - 3600e3, age_h: 1 },
  ...over,
});
const run = (status, state, settings, now = NOW) => evaluate({ status, state, settings: settings || {}, allowed, now });
const on = normalise({});

// حاوية واقفة: مش من أول قراءة، وبعدها تنبيه واحد بس
{
  const down = body({ containers: [{ name: 'app', state: 'exited' }, { name: 'db', state: 'running' }, { name: 'n8n', state: 'running' }] });
  const a = run(down, {}, on);
  assert.equal(a.notices.length, 0, 'قراءة واحدة مش كفاية');
  const b = run(down, a.state, on);
  assert.equal(b.notices.length, 1, 'تاني قراءة = تنبيه');
  assert.match(b.notices[0].body, /app/, 'وبتقول أنهي حاوية');
  const c = run(down, b.state, on);
  assert.equal(c.notices.length, 0, 'ومابتتكررش تاني ولا تالت');
  assert.equal(c.problems.length, 1, 'والمشكلة لسه ظاهرة في الشاشة');
  const up = run(body(), c.state, on);
  assert.equal(up.notices.length, 1, 'ولما ترجع: «رجع طبيعي» مرة واحدة');
  assert.equal(up.notices[0].title, 'رجع طبيعي');
  const again = run(body(), up.state, on);
  assert.equal(again.notices.length, 0, 'ومفيش تكرار للرجوع');
  ok('الحاويات: تنبيه واحد بعد قراءتين، سكوت، و«رجع طبيعي» مرة واحدة');
}

// الديسك: تحذير عند ٨٥ وخطر عند ٩٣، وكل مونتاج لوحده
{
  const w = run(body({ disks: [{ mount: '/', pct: 86, avail: 14e9 }, { mount: '/mnt/hdd', pct: 94, avail: 6e9 }] }), {}, on);
  const kinds = w.notices.map((x) => x.key).sort();
  assert.deepEqual(kinds, ['d:/', 'd:/mnt/hdd'], 'التنبيهين الاتنين');
  assert.match(w.notices.find((x) => x.key === 'd:/mnt/hdd').title, /اتملى/);
  assert.match(w.notices.find((x) => x.key === 'd:/').title, /بيتملى/);
  const low = run(body({ disks: [{ mount: '/', pct: 60 }] }), {}, on);
  assert.equal(low.notices.length, 0, 'تحت الحد مفيش تنبيه');
  ok('الديسك: ٨٦٪ تحذير، ٩٤٪ خطر، وكل مونتاج بيتحسب لوحده');
}

// الحرارة: ٣ قراءات ورا بعض
{
  const hot = body({ temp_max: 91 });
  let st = {}; let sent = 0;
  for (let i = 0; i < 3; i++) { const r = run(hot, st, on); st = r.state; sent += r.notices.length; }
  assert.equal(sent, 1, '٣ قراءات = تنبيه واحد');
  const cool = run(body(), st, on);
  assert.equal(cool.notices.length, 1, 'ولما تبرد: رجع طبيعي');
  ok('الحرارة: ٣ قراءات ورا بعض قبل ما تقلق، وبعدها رجوع واحد');
}

// السواب والباكاب
{
  const sw = run(body({ mem: { swap_total: 2e9, swap_used: 1.4e9 } }), {}, on);
  assert.equal(sw.notices.length, 0, 'قراءة واحدة على السواب مش كفاية');
  const sw2 = run(body({ mem: { swap_total: 2e9, swap_used: 1.4e9 } }), sw.state, on);
  assert.equal(sw2.notices.length, 1, 'وتاني قراءة تنبّه');
  const old = run(body({ backup: { at: NOW - 40 * 3600e3, age_h: 40 } }), {}, on);
  assert.equal(old.notices.length, 1, 'باكاب ٤٠ ساعة = تنبيه');
  assert.match(old.notices[0].body, /يوم/, 'وبيقول فات قد إيه');
  const none = run(body({ backup: undefined }), {}, on);
  assert.equal(none.notices.length, 0, 'النود القديم اللي مابيبعتش عمر الباكاب مابيخترعش تنبيه');
  ok('السواب والباكاب: السواب بعد قراءتين، والباكاب لما يعدّي ٣٠ ساعة');
}

// المراقبة نفسها: ١٠ دقايق سكوت وبعدها تنبيه واحد، ومن غير ما ندّعي إن حاجة تانية «رجعت»
{
  const down = { ok: false, why: 'n8n مش بيرد' };
  let st = run(body({ disks: [{ mount: '/', pct: 90 }] }), {}, on).state; // فيه مشكلة ديسك شغالة
  assert.ok(Object.keys(st).length, 'الحالة فيها مشكلة');
  const t0 = NOW + 60e3;
  let r = run(down, st, on, t0);
  assert.equal(r.notices.length, 0, 'أول دقيقة: لسه بدري');
  r = run(down, r.state, on, t0 + 11 * 60e3);
  assert.equal(r.notices.length, 1, 'بعد ١١ دقيقة: تنبيه واحد إن المراقبة مش بترد');
  assert.equal(r.notices[0].kind, 'monitor');
  assert.ok(!r.notices.some((x) => x.title === 'رجع طبيعي'), 'وعميان يعني مابنقولش إن الديسك رجع');
  const back = run(body({ disks: [{ mount: '/', pct: 90 }], ts: t0 + 12 * 60e3 }), r.state, on, t0 + 12 * 60e3);
  assert.deepEqual(back.notices.map((x) => x.kind).sort(), ['monitor'], 'ولما ترجع: رجوع المراقبة بس');
  assert.ok(back.problems.some((p) => p.key === 'd:/'), 'والديسك لسه ظاهر مشكلة');
  ok('المراقبة: ١٠ دقايق قبل ما تقلق، ومابتقولش «رجع طبيعي» لحاجة هي مش شايفاها');
}

// وقت الهدوء: التنبيه الجديد بيستنى، والرجوع بييجي عادي
{
  const quiet = normalise({ quiet: true, quiet_from: '23:00', quiet_to: '07:00' });
  const late = Date.parse('2026-12-20T23:30:00+02:00');
  assert.equal(inQuiet(quiet, late), true, '٢٣:٣٠ جوّه الهدوء');
  assert.equal(inQuiet(quiet, Date.parse('2026-12-20T06:59:00+02:00')), true, 'و٠٦:٥٩ كمان');
  assert.equal(inQuiet(quiet, Date.parse('2026-12-20T07:00:00+02:00')), false, 'و٠٧:٠٠ خلص');
  const down = body({ disks: [{ mount: '/', pct: 95 }] });
  const a = evaluate({ status: { ...down, ts: late }, state: {}, settings: quiet, allowed, now: late });
  assert.equal(a.notices.length, 0, 'مفيش تنبيه في وقت الهدوء');
  const morning = Date.parse('2026-12-21T07:05:00+02:00');
  const b = evaluate({ status: { ...down, ts: morning }, state: a.state, settings: quiet, allowed, now: morning });
  assert.equal(b.notices.length, 1, 'وبعد الهدوء بيوصل');
  ok('وقت الهدوء: الجديد بيستنى لبعد الهدوء، ومابيتلغيش');
}

// الإعدادات: مفتاح مقفول = مفيش تنبيه، والقيم الغريبة بترجع لحدود معقولة
{
  const off = normalise({ on: false });
  const r = run(body({ disks: [{ mount: '/', pct: 99 }], temp_max: 100 }), {}, off);
  assert.equal(r.notices.length, 0, 'المفتاح الكبير مقفول = سكوت');
  const junk = normalise({ disk: { warn: 5, urgent: 500 }, temp: { c: -20 }, backup: { hours: 100000 }, monitor: { minutes: 0 }, quiet_from: '99:99' });
  assert.equal(junk.disk.warn, 50, 'الحد الأدنى للتحذير ٥٠٪');
  assert.equal(junk.disk.urgent, 100, 'والأقصى للخطر ١٠٠٪');
  assert.equal(junk.temp.c, 50, 'وحرارة أقل من ٥٠ مش منطقية');
  assert.equal(junk.backup.hours, 240, 'وباكاب ١٠٠ ألف ساعة لأ');
  assert.equal(junk.monitor.minutes, 2, 'ومراقبة بدقيقة لأ');
  assert.equal(junk.quiet_from, '23:00', 'ووقت غلط بيرجع للافتراضي');
  const only = normalise({ containers: { on: false } });
  const c = run(body({ containers: [{ name: 'app', state: 'exited' }] }), {}, only);
  assert.equal(c.notices.length, 0, 'ولو قفل الحاويات لوحده، مفيش تنبيه حاويات');
  ok('الإعدادات: المفتاح بيقفل، والقيم الغريبة بترجع لحدود معقولة');
}

// ---------- ٢. الطريق في الـAPI ----------
const fake = { body: body({ ts: Date.now() }) };
const fakeSrv = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ...fake.body, ts: Date.now() }));
});
await new Promise((r) => fakeSrv.listen(0, '127.0.0.1', r));
const fakeUrl = `http://127.0.0.1:${fakeSrv.address().port}/webhook/mh-server-status`;

const db = await scratchDb();
const port = 4200 + Math.floor(Math.random() * 80);
const { srv, base } = await startServer(db.url, port, {
  N8N_MONITOR_URL: fakeUrl, N8N_MONITOR_TOKEN: 'monitor-token-1',
  CONTROL_CONTAINERS: 'app,db', ALERTS_INTERVAL_MINUTES: '0', MONITOR_CACHE_MS: '0', PUSH_INTERVAL_MINUTES: '0',
});
const him = client(base), her = client(base);
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'passpass2' });

  assert.equal((await her('GET', '/api/alerts')).status, 403, 'العضو مابيشوفش تنبيهات السيرفر');
  assert.equal((await her('PUT', '/api/alerts', { settings: { on: true } })).status, 403, 'ومابيغيّرهاش');
  assert.equal((await her('POST', '/api/alerts/check', {})).status, 403, 'ومابيشغّلش فحص');
  ok('الصلاحية: شاشة تنبيهات السيرفر للمالك بس');

  const g = await him('GET', '/api/alerts');
  assert.equal(g.status, 200);
  assert.equal(g.body.settings.on, true, 'الافتراضي شغال');
  assert.equal(g.body.settings.disk.warn, 85);
  assert.deepEqual(g.body.allowed, ['app', 'db'], 'والحاويات اللي بيتابعها هي اللي مسموحة');
  assert.equal(g.body.backup_reported, true, 'وعمر الباكاب واصل من النود');
  const put = await him('PUT', '/api/alerts', { settings: { on: true, quiet: true, disk: { warn: 80, urgent: 90 }, temp: { c: 80 } } });
  assert.equal(put.status, 200);
  const g2 = await him('GET', '/api/alerts');
  assert.equal(g2.body.settings.quiet, true, 'الإعداد اتحفظ');
  assert.equal(g2.body.settings.disk.warn, 80);
  assert.equal(g2.body.settings.temp.c, 80);
  ok('الإعدادات: بتتحفظ وترجع زي ما هي، والافتراضي هو اللي في الكود');

  // حاوية واقفة: الفحص الأول مابيبعتش، التاني بيسجّل المشكلة
  fake.body = body({ containers: [{ name: 'app', state: 'exited' }, { name: 'db', state: 'running' }] });
  const c1 = await him('POST', '/api/alerts/check', {});
  assert.equal(c1.body.problems.length, 0, 'قراءة واحدة مش كفاية');
  const c2 = await him('POST', '/api/alerts/check', {});
  assert.equal(c2.body.problems.length, 1, 'وتاني قراءة بتسجّل المشكلة');
  assert.match(c2.body.problems[0].body, /app/);
  const state = await him('GET', '/api/alerts');
  assert.equal(state.body.problems.length, 1, 'والمشكلة ظاهرة في الشاشة');
  assert.ok(state.body.problems[0].since, 'ومن إمتى');

  // وفي النسخة الاحتياطية كمان
  const exp = await him('GET', '/api/export');
  const data = JSON.parse(exp.text);
  assert.ok(Array.isArray(data.alert_state), 'جدول حالة التنبيهات في النسخة الاحتياطية');
  assert.equal(data.alert_state.length, 1, 'وفيه المشكلة الشغالة');

  // لما ترجع: بتتشال من الشاشة
  fake.body = body();
  await him('POST', '/api/alerts/check', {});
  const cleared = await him('GET', '/api/alerts');
  assert.equal(cleared.body.problems.length, 0, 'رجعت طبيعية = مفيش مشكلة ظاهرة');
  ok('الفحص: قراءتين قبل التسجيل، والمشكلة بتظهر في الشاشة وفي النسخة الاحتياطية، وبتتشال لما تتحل');

  // الشاشة نفسها: البطاقة موجودة في صفحة السيرفر
  const html = await (await fetch(base + '/js/screens/server.js')).text();
  assert.match(html, /تنبيهات السيرفر/);
  assert.match(html, /aNum\('disk_warn'/);
  assert.match(html, /quiet_from/);
  ok('الشاشة: بطاقة «تنبيهات السيرفر» فيها مفتاح وحدّ لكل نوع ووقت هدوء');
} finally {
  srv.kill(); fakeSrv.close();
  await db.drop();
}
console.log(`\nall ${n} checks passed`);
