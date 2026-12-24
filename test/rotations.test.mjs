// الجمعية: الأدوار بتتحسب من التاريخ، والشريك والاستلام والصافي بيتحسبوا صح،
// والخاصة لصاحبها بس، والتذكيرات الساعة ٩، والنسخة الاحتياطية شايلاها.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const db = await scratchDb();
const port = 4700 + Math.floor(Math.random() * 90);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base);
const cairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TODAY = cairo();

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@example.com', name: 'بسنت', password: 'passpass2' });

  // 1. جمعية من ٦ مشاركين، شريك ٥٠٠، بدأت الشهر اللي فات، دوري ٣
  const start = (() => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); })();
  const made = await him('POST', '/api/rotations', { name: 'جمعية الشغل', share: '500', participants: 6, start_date: start, slots: '3', payout_day: 5 });
  assert.equal(made.status, 200, 'الجمعية اتضافت');
  const d = (await him('GET', '/api/rotations')).body;
  const r = d.rotations[0];
  assert.equal(r.cycles.length, 6, '٦ أدوار');
  assert.equal(r.collect_each, 3000, 'اللي بستلمه = ٦ × ٥٠٠');
  assert.equal(r.remaining, 3000, 'لسه مادفعتش حاجة = ٦ × ٥٠٠');
  assert.deepEqual(r.slots, [3], 'دوري رقم ٣');
  assert.ok(r.cycles[2].mine, 'والدور التالت متعلم إنه دوري');
  assert.equal(r.cycles[0].date, start.slice(0, 8) + '05', 'يوم الدفع ٥');
  assert.ok(r.cycles[0].late, 'الدور الأول عدّى ومادفعتهوش = متأخر');
  ok('الحساب: الأدوار من التاريخ، والاستلام = المشاركين × الشريك، والدور اللي عدّى متأخر');

  // 2. تعليم الأدوار: دفع، واستلام
  await him('POST', `/api/rotations/${r.id}/pay`, { cycle: 1, kind: 'pay', done: true });
  await him('POST', `/api/rotations/${r.id}/pay`, { cycle: 2, kind: 'pay', done: true });
  let r2 = (await him('GET', '/api/rotations')).body.rotations[0];
  assert.equal(r2.paid_count, 2, 'دورين اتدفعوا');
  assert.equal(r2.paid_total, 1000);
  assert.equal(r2.remaining, 2000);
  assert.equal(r2.net, -1000, 'الصافي سالب لحد ما أستلم');
  await him('POST', `/api/rotations/${r2.id}/pay`, { cycle: 3, kind: 'receive', done: true });
  r2 = (await him('GET', '/api/rotations')).body.rotations[0];
  assert.equal(r2.collected, 3000, 'استلمت ٣٠٠٠ في دوري');
  assert.equal(r2.net, 2000, 'الصافي بقى +٢٠٠٠');
  // والرجوع: تعليم بالعكس بيشيل العلامة
  await him('POST', `/api/rotations/${r2.id}/pay`, { cycle: 1, kind: 'pay', done: false });
  r2 = (await him('GET', '/api/rotations')).body.rotations[0];
  assert.equal(r2.paid_count, 1, 'العلامة اتشالت');
  ok('الأدوار: دفع واستلام وعلامة بتتشال، والصافي بيتحدّث');

  // 3. الخاصة: هو بيشوفها وهي لأ
  const priv = (await him('POST', '/api/rotations', { name: 'جمعية سرية', share: '1000', participants: 4, start_date: TODAY, slots: '1', private: true })).body.id;
  // واحدة بتبدأ بكرة كمان: عشان التذكير الجاي يبقى في الـ٢٤ ساعة دايمًا، مهما كان الوقت دلوقتي
  const TOMORROW = new Date(Date.parse(TODAY + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  await him('POST', '/api/rotations', { name: 'جمعية بكرة', share: '250', participants: 5, start_date: TOMORROW, slots: '1', private: true });
  assert.ok((await him('GET', '/api/rotations')).body.rotations.some((x) => x.id === priv), 'صاحبها بيشوفها');
  assert.ok(!(await her('GET', '/api/rotations')).body.rotations.some((x) => x.id === priv), 'والمدام مابتشوفهاش');
  assert.equal((await her('POST', `/api/rotations/${priv}/pay`, { cycle: 1, kind: 'pay' })).status, 404, 'ولا بتعلّم أدوارها');
  assert.equal((await her('DELETE', `/api/rotations/${priv}`)).status, 404, 'ولا بتمسحها');
  ok('الخصوصية: الجمعية الخاصة لصاحبها بس');

  // 4. التذكيرات: يوم الشريك ودور الاستلام الساعة ٩
  const rem = (await him('GET', '/api/reminders/due')).body;
  const up = rem.upcoming.filter((x) => String(x.key).startsWith('rot:'));
  const hhmm = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  assert.ok(up.every((x) => hhmm(x.at) === '09:00'), 'كل تذكيرات الجمعية الساعة ٩');
  assert.ok(up.length >= 1, 'وفيه تذكير جاي في الـ٢٤ ساعة');
  assert.ok(up.some((x) => /دورك تستلم|شريك الجمعية/.test(x.title)), 'وبيقول دوره يستلم ولا شريك');
  ok('التذكيرات: يوم الشريك ودور الاستلام، الساعة ٩ بتوقيت القاهرة');

  // 5. النسخة الاحتياطية
  const data = JSON.parse((await him('GET', '/api/export')).text);
  assert.ok(Array.isArray(data.rotations) && data.rotations.length >= 2, 'الجمعيات في النسخة');
  assert.ok(Array.isArray(data.rotation_payments) && data.rotation_payments.length >= 2, 'وأدوارها كمان');
  ok('النسخة الاحتياطية: الجمعيات وأدوارها داخلين');

  // 6. الشاشة موجودة ومربوطة
  const js = await (await fetch(base + '/js/screens/rotations.js')).text();
  assert.match(js, /دورك تستلم|أستلم/);
  const core = await (await fetch(base + '/js/core.js')).text();
  assert.match(core, /\['rotations', 'الجمعية'\]/, 'وفي القائمة');
  ok('الشاشة: في القائمة، وفيها التايملاين وعلامة الاستلام');

  // 6. «مصروفات شهرية»: الجمعية جوّاها من نفس مصدر تاب الجمعية — نفس الرقم مش حساب تاني
  {
    const plan = (await him('GET', '/api/plan')).body;
    const jam = plan.sections.find((s) => s.key === 'jam3eya');
    assert.ok(jam, 'فيه قسم «الجمعية» لوحده في مصروفات شهرية');
    const auto = jam.rows.filter((r) => r.auto);
    const actives = (await him('GET', '/api/rotations')).body.rotations.filter((r) => r.active);
    assert.equal(auto.length, actives.length, 'بند لكل جمعية شغالة');
    assert.ok(actives.length >= 1, 'وفيه جمعية شغالة في التست');
    for (const r of actives) {
      const row = auto.find((x) => x.label === r.name);
      assert.ok(row, 'الجمعية ' + r.name + ' موجودة في مصروفات شهرية');
      assert.equal(row.amount, r.share, 'وبنفس شريك تاب الجمعية (' + r.share + ')');
    }
    assert.equal(plan.rotations.monthly, actives.reduce((s2, r) => s2 + r.share, 0), 'وملخص الشهرية في الرد نفس مجموع الشرايك');
    assert.ok(!jam.rows.some((r) => r.label === 'قسط الجمعية' && !r.auto), 'والبند اليدوي القديم اتشال عشان مايتحسبش مرتين');
    assert.equal(plan.sections.find((s) => s.key === 'credit').rows.length >= 0, true, 'والكريديت كارد في كارت لوحده');
    ok('مصروفات شهرية: الجمعية من تاب الجمعية نفسه (' + plan.rotations.monthly + ' ج) — رقم واحد في المكانين');

    // 7. سجل واحد: إضافة من كارت الجمعية (POST /api/rotations) بتظهر في التاب والكارت،
    //    والحذف من التاب بيشيلها من الكارت. وبند يدوي في قسم الجمعية مرفوض.
    const before = (await him('GET', '/api/plan')).body.sections.find((s2) => s2.key === 'jam3eya').rows.filter((r) => r.auto).length;
    const made = await him('POST', '/api/rotations', { name: 'جمعية الكارت', share: '900', participants: 5, start_date: TODAY, slots: [1] });
    assert.equal(made.status, 200, 'الزرار بيعمل سجل جمعية حقيقي');
    const afterAdd = (await him('GET', '/api/plan')).body.sections.find((s2) => s2.key === 'jam3eya');
    assert.equal(afterAdd.rows.filter((r) => r.auto).length, before + 1, 'وبيبان في كارت الجمعية على طول');
    const rowNew = afterAdd.rows.find((r) => r.auto && r.label === 'جمعية الكارت');
    assert.ok(rowNew && rowNew.amount === 900, 'بنفس الشريك اللي اتكتب');
    const inTab = (await him('GET', '/api/rotations')).body.rotations.find((r) => r.name === 'جمعية الكارت');
    assert.ok(inTab, 'ونفس السجل موجود في تاب الجمعية');
    assert.equal(inTab.share, rowNew.amount, 'والرقم واحد في المكانين');
    // تعديل من التاب بيبان في الكارت
    await him('PATCH', '/api/rotations/' + inTab.id, { share: '1200' });
    const afterEdit = (await him('GET', '/api/plan')).body.sections.find((s2) => s2.key === 'jam3eya').rows.find((r) => r.auto && r.label === 'جمعية الكارت');
    assert.equal(afterEdit.amount, 1200, 'التعديل من التاب وصل للكارت');
    // بند يدوي في قسم الجمعية مرفوض
    const manual = await him('POST', '/api/plan/items', { month: plan.month, section: 'jam3eya', label: 'جمعية بإيدي', amount: '500' });
    assert.equal(manual.status, 400, 'بند يدوي في الجمعية مرفوض — سجل واحد بس');
    // الحذف من التاب بيشيلها من الكارت
    await him('DELETE', '/api/rotations/' + inTab.id);
    const afterDel = (await him('GET', '/api/plan')).body.sections.find((s2) => s2.key === 'jam3eya');
    assert.ok(!afterDel.rows.some((r) => r.auto && r.label === 'جمعية الكارت'), 'والحذف من التاب شالها من الكارت');
    assert.equal(afterDel.rows.filter((r) => r.auto).length, before, 'والعدد رجع زي الأول');
    ok('الجمعية سجل واحد: إضافة من الكارت، تعديل وحذف من التاب — كله بيبان في الاتنين');
  }
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
