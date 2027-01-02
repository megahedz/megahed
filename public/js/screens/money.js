// شهري: خطة الشهر وفلوسه.

import { $app, act, api, egp, egpSigned, esc, formSheet, ICON, KINDS, monthName, nf, norm, sheet, shell, shiftMonth, state, swipePeriod, toast } from '../core.js';
import { render } from '../router.js';
import { pi } from '/icons.js';

export async function moneyView() {
  const month = state.moneyMonth || state.me.month;
  // الطلبين مستقلين: بالتوازي مش واحد ورا التاني (الشاشة كانت بتستنى ~٢×زمن الشبكة)
  const [d, m] = await Promise.all([
    api('GET', `/api/plan?month=${month}`),
    api('GET', `/api/money?month=${month}`).catch(() => ({ accounts: [] })),
  ]);
  // بند الجمعية بيتعرض من تاب الجمعية نفسه (auto)، فمفيش تعديل ولا إلغاء عليه هنا —
  // الرقم واحد في المكانين، والتعديل من تاب الجمعية.
  const autoRow = (r) => `<div class="planrow auto">
    <div class="row flat6">
      <div><div class="t">${esc(r.label)}</div>
        <div class="m">من تاب الجمعية${r.next ? ` · الجاي ${esc(r.next)}` : ''}${r.remaining ? ` · فاضل ${nf.format(r.remaining)} ج` : ''}</div></div>
      <div class="amt"><b>${egp(r.amount)}</b></div>
    </div></div>`;
  const HUE = { home: 'blue', mine: 'teal', credit: 'coral', charity: 'green', jam3eya: 'amber' };
  // علامة «اتجابت»: البند بيفضل بمبلغه والإجمالي ما بيتغيرش، والعلامة بتبان للاتنين
  const tick = (r) => `<button class="ptick${r.bought ? ' on' : ''}" data-pbought="${r.id}" type="button"
    aria-label="${r.bought ? 'اتجابت' : 'علّم إنها اتجابت'}" title="${r.bought ? 'اتجابت' : 'علّم إنها اتجابت'}">${pi(r.bought ? 'check' : 'circle', 'regular')}</button>`;
  // اللي اتجاب بينزل تحت، فاللي لسه ناقص يفضل فوق
  const sorted = (rows) => [...rows].sort((a, b) => (a.bought ? 1 : 0) - (b.bought ? 1 : 0));
  const rowHtml = (r) => (r.auto ? autoRow(r) : `<div class="planrow ${r.cancelled ? 'off' : ''}${r.bought ? ' got' : ''}" data-pid="${r.id}">
      <div class="row flat6">
        ${tick(r)}
        <div><div class="t">${esc(r.label)}</div>
          <div class="m">${r.kind === 'instalment' ? `ناقص ${nf.format(r.remaining_count ?? 0)} قسط · الباقي ${egp(r.remaining_amount)}` : r.kind === 'group' ? 'مربعات تحت' : ''}</div></div>
        <div class="amt"><b>${egp(r.amount)}</b><button class="link" data-pedit="${r.id}">تعديل</button><button class="link red" data-pcancel="${r.id}">${r.cancelled ? 'رجّع' : 'إلغاء'}</button></div>
      </div>
      <div class="reprow"><button class="repchip${r.once_only ? ' once' : ''}" data-prec="${r.id}" title="دوسي تغيّر">${r.once_only ? 'مرة واحدة' : 'كل شهر'}</button>
      </div>
      ${r.boxes.length ? `<div class="boxes">${r.boxes.map((b) => `<label class="box"><span>${esc(b.label)}</span><input inputmode="decimal" data-box="${b.id}" value="${b.paid ?? ''}" placeholder="${b.amount ? nf.format(b.amount) : '0'}"></label>`).join('')}</div>` : ''}
    </div>`);
  const addLabel = (s) => (s.key === 'jam3eya' ? '+ جمعية جديدة' : `+ بند في ${esc(s.label)}`);
  // الكارت في نص العرض: العنوان + الإجمالي + البنود كسطور قصيرة، والضغط عليه بيفتح الشيت الكامل
  const secCard = (s) => `<button type="button" class="card sec sec-${HUE[s.key] || 'blue'}" data-open="${esc(s.key)}">
    <div class="sec-h"><h2><span class="secdot"></span>${esc(s.label)}</h2><b class="sectot">${egp(s.total)}</b></div>
    <div class="seclines">${s.rows.length ? s.rows.slice(0, 3).map((r) => `<div class="secline"><span>${esc(r.label)}</span><b>${egp(r.amount)}</b></div>`).join('') : '<div class="secline muted13">مفيش بنود</div>'}</div>
    <div class="secfoot"><span>${s.rows.length > 3 ? `+${nf.format(s.rows.length - 3)} كمان` : `${nf.format(s.rows.length)} ${s.rows.length === 1 ? 'بند' : 'بنود'}`}</span><span class="link">افتحي</span></div>
  </button>`;
  // الشيت: البنود كاملة بتعديلها وإلغائها ومربعاتها، وزرار الإضافة
  const openSec = (s) => {
    const el = sheet(`<h2>${esc(s.label)}</h2>
      <div class="seclist">${s.rows.length ? sorted(s.rows).map(rowHtml).join('') : '<div class="empty">مفيش بنود</div>'}</div>
      ${s.key === 'jam3eya' ? '<div class="sub mt8">الأرقام دي من تاب الجمعية نفسه — نفس السجل.</div>' : ''}
      <button class="btn alt sm addbtn mt10" data-addbtn="${s.key}">${addLabel(s)}</button>
      <div class="row total"><span>إجمالي ${esc(s.label)}</span><b>${egp(s.total)}</b></div>`);
    wirePlan(el);
  };
  shell('money', `
  <div class="mnav"><button class="link" id="pm">${ICON.chevron} ${monthName(shiftMonth(month, -1))}</button><b>مصروفات شهرية</b><button class="link" id="nm">${monthName(shiftMonth(month, 1))} <span class="flip">${ICON.chevron}</span></button></div>
  <section class="card"><h2>${monthName(month)}</h2>
    <div class="grid3"><div><div class="n">${egp(d.salary)}</div><div class="l">المرتب</div></div><div><div class="n ${d.carry < 0 ? 'neg' : ''}">${egpSigned(d.carry)}</div><div class="l">مُرحَّل</div></div><div><div class="n ${d.net < 0 ? 'neg' : 'pos'}">${egpSigned(d.net)}</div><div class="l">الصافي</div></div></div>
    <button class="btn alt sm mt12" id="editsal">${d.salary ? 'تعديل المرتب' : '+ سجّل المرتب'}</button>
    <div class="sub mt8">${d.carry ? `اللي اترحل من الشهر اللي فات ${egp(d.carry)} وبيتحسب قبل المرتب.` : 'مفيش حاجة اترحلت من الشهر اللي فات.'}</div>
    ${m.cleanup && m.cleanup.expenses != null ? `<div class="sub mt8">تنضيف قبل ${esc(m.cleanup.cutoff)}: اتمسح ${nf.format(m.cleanup.expenses)} مصروف و${nf.format(m.cleanup.plan_items)} بند في ${nf.format(m.cleanup.plan_months)} شهر. النسخة محفوظة${m.cleanup.file ? ' على السيرفر' : ' في الداتابيز'} لو حبيت ترجّعها.</div>` : ''}
  </section>
  <div class="secgrid">${d.sections.map(secCard).join('')}</div>
  <section class="card"><h2>الصافي</h2>
    <div class="big ${d.net < 0 ? 'neg' : 'pos'}">${egpSigned(d.net)}</div>
    <div class="sub">المرتب ${egp(d.salary)} + اللي اترحل ${egp(d.carry)} − المصروف ${egp(d.total)}</div>
  </section>
  <section class="card"><h2>حساباتي</h2>
    ${m.accounts.length ? m.accounts.map((a) => `<div class="row" data-aid="${a.id}"><div><div class="t">${esc(a.name)}</div><div class="m">${KINDS[a.kind] || a.kind}</div></div><div><b>${egp(a.balance)}</b> <button class="link" data-aedit="${a.id}">تعديل</button></div></div>`).join('') : '<div class="empty">لسه مفيش حسابات</div>'}
    <button class="btn alt sm addbtn mt10" id="addacc">+ حساب جديد</button>
  </section>`);
  // سحب: يمين = الشهر اللي فات، شمال = الجاي (نفس زرارين الشاشة)
  swipePeriod(document.querySelector('main'), {
    prev: () => { state.moneyMonth = shiftMonth(month, -1); render(); },
    next: () => { state.moneyMonth = shiftMonth(month, 1); render(); },
  });
  document.getElementById('pm').onclick = () => { state.moneyMonth = shiftMonth(month, -1); render(); };
  document.getElementById('nm').onclick = () => { state.moneyMonth = shiftMonth(month, 1); render(); };
  document.getElementById('editsal').onclick = () => formSheet({
    title: 'المرتب الشهري', submit: 'حفظ',
    fields: [{ name: 'amount', placeholder: 'المرتب', inputmode: 'decimal', value: d.salary || '', wide: true }],
    onSubmit: (v) => api('POST', '/api/plan/salary', { month, amount: norm(v.amount) }),
  });
  // الجمعية سجل واحد: الزرار بيكتب في نفس جدول تاب الجمعية (rotations)، مش بند في الخطة.
  // فالإضافة من هنا بتظهر في التاب، والتعديل/الحذف من التاب بيبانوا هنا — من غير أي عدّ مزدوج.
  const newRotation = () => formSheet({
    title: 'جمعية جديدة', submit: 'إضافة',
    fields: [
      { name: 'name', placeholder: 'اسم الجمعية (جمعية الشغل، جمعية العيلة…)', required: true, max: 80, wide: true },
      { name: 'share', placeholder: 'الشريك في الشهر', inputmode: 'decimal' },
      { name: 'participants', placeholder: 'عدد المشاركين', inputmode: 'numeric', value: 10 },
      { name: 'start_date', type: 'date', value: new Date().toISOString().slice(0, 10) },
      { name: 'slots', placeholder: 'أدواري أنا (أرقام مفصولة بفاصلة، مثال: 3)', inputmode: 'numeric' },
    ],
    onSubmit: async (v) => {
      await api('POST', '/api/rotations', {
        name: v.name, share: norm(v.share), participants: Number(norm(v.participants)) || 10,
        start_date: v.start_date || new Date().toISOString().slice(0, 10),
        slots: String(v.slots || '').split(',').map((x) => Number(String(x).trim())).filter((x) => x >= 1),
      });
      toast('اتضافت — وهي نفسها في تاب الجمعية');
    },
  });
  const wirePlan = (root) => {
  root.querySelectorAll('[data-addbtn]').forEach((b) => {
    if (b.dataset.addbtn === 'jam3eya') { b.onclick = newRotation; return; }
    const label = (d.sections.find((x) => x.key === b.dataset.addbtn) || {}).label || '';
    b.onclick = () => formSheet({
      title: `بند جديد في ${label}`, submit: 'إضافة',
      fields: [{ name: 'label', placeholder: 'اسم البند', required: true, max: 120, wide: true }, { name: 'amount', placeholder: 'المبلغ', inputmode: 'decimal', wide: true }],
      onSubmit: (v) => api('POST', '/api/plan/items', { month, section: b.dataset.addbtn, label: v.label, amount: norm(v.amount) }),
    });
  });
  root.querySelectorAll('[data-pedit]').forEach((b) => {
    b.onclick = () => {
      const all = d.sections.flatMap((s) => s.rows); const r = all.find((x) => String(x.id) === b.dataset.pedit);
      const v = prompt(`المبلغ الجديد لـ ${r.label}`, r.amount); if (v === null) return;
      act(async () => { await api('PATCH', `/api/plan/items/${r.id}`, { amount: norm(v) }); render(); });
    };
  });
  root.querySelectorAll('[data-prec]').forEach((b) => {
    b.onclick = () => {
      const all = d.sections.flatMap((s) => s.rows); const r = all.find((x) => String(x.id) === b.dataset.prec);
      const next = !r.once_only;
      act(async () => {
        await api('PATCH', `/api/plan/items/${r.id}`, { once_only: next });
        toast(next ? 'البند ده مرة واحدة — مش هينتقل للشهر الجاي' : 'البند ده كل شهر — هينتقل لوحده');
        render();
      });
    };
  });
  root.querySelectorAll('[data-pcancel]').forEach((b) => {
    b.onclick = () => {
      const all = d.sections.flatMap((s) => s.rows); const r = all.find((x) => String(x.id) === b.dataset.pcancel);
      act(async () => { await api('PATCH', `/api/plan/items/${r.id}`, { cancelled: !r.cancelled }); render(); });
    };
  });
  // علامة «اتجابت»: بتتحفظ على السيرفر، فبتفضل للاتنين وبعد إعادة التحميل
  // الصف نفسه بيفتح/يقفل «اتجابت» — زي صفوف المواعيد والاحتياجات. الأزرار والمربعات
  // اللي جواه ليها شغلها، فالدوس عليها مابيعلّمش الصف.
  root.querySelectorAll('.planrow[data-pid]').forEach((row) => {
    row.onclick = (e) => {
      if (e.target.closest('button, input, label, a, select')) return;
      const all = d.sections.flatMap((s) => s.rows); const r = all.find((x) => String(x.id) === row.dataset.pid);
      if (!r) return;
      act(async () => { await api('PATCH', `/api/plan/items/${r.id}`, { bought: !r.bought }); render(); });
    };
  });
  root.querySelectorAll('[data-pbought]').forEach((b) => {
    b.onclick = () => {
      const all = d.sections.flatMap((s) => s.rows); const r = all.find((x) => String(x.id) === b.dataset.pbought);
      act(async () => { await api('PATCH', `/api/plan/items/${r.id}`, { bought: !r.bought }); render(); });
    };
  });
  root.querySelectorAll('[data-box]').forEach((i) => {
    i.onchange = () => act(async () => { await api('PATCH', `/api/plan/items/${i.dataset.box}`, { paid: norm(i.value) }); render(); });
  });
  };
  wirePlan($app);
  $app.querySelectorAll('[data-open]').forEach((b) => {
    b.onclick = () => { const s2 = d.sections.find((x) => x.key === b.dataset.open); if (s2) openSec(s2); };
  });
  document.getElementById('addacc').onclick = () => formSheet({
    title: 'حساب جديد', submit: 'إضافة',
    fields: [
      { name: 'name', placeholder: 'اسم الحساب', required: true, max: 60, wide: true },
      { name: 'kind', options: Object.entries(KINDS), wide: true },
      { name: 'balance', placeholder: 'الرصيد الحالي', inputmode: 'decimal', wide: true },
    ],
    onSubmit: (v) => api('POST', '/api/accounts', { name: v.name, kind: v.kind, balance: norm(v.balance) || '0' }),
  });
  $app.querySelectorAll('[data-aedit]').forEach((b) => { b.onclick = () => { const a = m.accounts.find((x) => String(x.id) === b.dataset.aedit); const v = prompt('الرصيد الجديد', a.balance); if (v !== null) act(async () => { await api('PATCH', `/api/accounts/${a.id}`, { balance: norm(v) }); render(); }); }; });
}

// ---------- «دلوقتي»: الحرارة والدولار والدهب، كل واحدة في كارت لوحدها، والأخبار ليها شاشة ----------
// الكروت بتترسم فاضية وبعدين تتملى، فالرئيسية ما بتستناش أي موقع بره. القيمة اللي مصدرها وقع
// بتفضل معروضة مع وقتها، واللي ما اتسحبتش ولا مرة بتقول «مش متاح» مش صفر.
