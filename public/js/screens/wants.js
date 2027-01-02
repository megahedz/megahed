// الاحتياجات والاحتياجات الشهرية.

import { $app, act, api, closeSheet, egp, emptySection, esc, formSheet, go, ICON, monthName, nf, norm, sheet, shell, shiftMonth, state, swipePeriod, toast } from '../core.js';
import { render } from '../router.js';

export const VIA_AR = { cash: 'كاش', instalment: 'قسط على الكريديت كارد', invested: 'من المبلغ المستثمر' };

export async function wantsView() {
  const d = await api('GET', '/api/wants');
  const row = (w) => `<div class="need" data-wid="${w.id}">
    ${w.status === 'open' ? `<button class="check" data-done="${w.id}" aria-label="اتجابت">${ICON.check}</button>` : `<span class="check on">${ICON.check}</span>`}
    <div class="body"><div class="t">${esc(w.title)}</div>
      <div class="m">${w.est ? egp(w.est) : 'من غير تكلفة'}${w.status === 'done' ? ` · ${VIA_AR[w.paid_via] || 'اتجابت'}${w.months ? ' · ' + nf.format(w.months) + ' شهور' : ''}${w.paid_amount ? ' · ' + egp(w.paid_amount) : ''}` : ''}</div></div>
    <div class="acts">${w.status === 'open' ? `<button class="link" data-edit="${w.id}">تعديل</button>` : `<button class="link" data-reopen="${w.id}">رجّع</button>`}<button class="link red" data-del="${w.id}">مسح</button></div>
  </div>`;
  shell('wants', `
  <div class="mnav"><b>الاحتياجات</b><button class="addbtn" id="addwant" aria-label="حاجة جديدة" title="حاجة جديدة">+</button></div>
  ${d.open.length ? `<section class="card"><h2>مطلوبة (${nf.format(d.open.length)})</h2>${d.open.map(row).join('')}</section>` : emptySection('مطلوبة', 'مفيش حاجة مطلوبة')}
  ${d.done.length ? `<section class="card"><h2>احتياجات اتنفذت (${nf.format(d.done.length)})</h2>${d.done.map(row).join('')}</section>` : emptySection('احتياجات اتنفذت', 'لسه مفيش')}`);
  document.getElementById('addwant').onclick = () => formSheet({
    title: 'حاجة جديدة', submit: 'إضافة',
    fields: [{ name: 'title', placeholder: 'إيه الحاجة؟', required: true, max: 120, wide: true }, { name: 'est', placeholder: 'التكلفة المتوقعة', inputmode: 'decimal', wide: true }],
    onSubmit: (v) => api('POST', '/api/wants', { title: v.title, est: norm(v.est) }),
  });
  $app.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => { const w = d.open.find((x) => String(x.id) === b.dataset.edit); const t = prompt('اسم الحاجة', w.title); if (t === null) return; const v = prompt('التكلفة المتوقعة', w.est ?? ''); if (v === null) return; act(async () => { await api('PATCH', `/api/wants/${w.id}`, { title: t, est: norm(v) }); render(); }); }; });
  $app.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { if (confirm('تمسحها؟')) act(async () => { await api('DELETE', `/api/wants/${b.dataset.del}`); render(); }); }; });
  $app.querySelectorAll('[data-reopen]').forEach((b) => { b.onclick = () => act(async () => { await api('PATCH', `/api/wants/${b.dataset.reopen}`, { status: 'open' }); render(); }); });
  $app.querySelectorAll('[data-done]').forEach((b) => { b.onclick = () => buySheet(d.open.find((x) => String(x.id) === b.dataset.done)); });
}

export function buySheet(w) {
  const s = sheet(`<div class="f"><h2>اشتريت «${esc(w.title)}» إزاي؟</h2>
    <input name="amount" inputmode="decimal" placeholder="المبلغ اللي اتدفع" value="${w.est ?? ''}" aria-label="المبلغ">
    <button class="btn alt" data-via="cash">كاش</button>
    <button class="btn alt" data-via="instalment">قسط على الكريديت كارد</button>
    <div class="f two" id="monthsrow" hidden><input name="months" inputmode="numeric" placeholder="على كام شهر؟" value="6" aria-label="عدد الشهور"><button class="btn" data-via="instalment-go">ضيفي القسط</button></div>
    <button class="btn alt" data-via="invested">من المبلغ المستثمر</button>
    <button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div>`);
  const amount = () => s.querySelector('[name=amount]').value;
  s.querySelector('#cancelsheet').onclick = closeSheet;
  const go = (via, months) => act(async () => {
    const r = await api('POST', `/api/wants/${w.id}/buy`, { via, amount: norm(amount()), months });
    closeSheet();
    if (r.plan) toast(`اتضاف قسط ${egp(r.plan.per)} على ${nf.format(r.plan.months)} شهور في شهري`);
    else toast('اتسجلت');
    render();
  });
  s.querySelectorAll('[data-via]').forEach((b) => {
    b.onclick = () => {
      const v = b.dataset.via;
      if (v === 'instalment') { s.querySelector('#monthsrow').hidden = false; return; }
      if (v === 'instalment-go') return go('instalment', Number(s.querySelector('[name=months]').value) || 1);
      go(v);
    };
  });
}

// ---------- needs ----------

export async function needsView() {
  const month = state.needsMonth || state.me.month; const d = await api('GET', `/api/needs?month=${month}`); const s = d.summary; const owner = state.me.role === 'owner';
  const over = s.remaining != null && s.remaining < 0; const cur = month === state.me.month;
  const open = d.needs.filter((n) => !n.bought), done = d.needs.filter((n) => n.bought);
  const row = (n) => `<div class="need ${n.bought ? 'done' : ''}" data-id="${n.id}">
    <button class="check ${n.bought ? 'on' : ''}" data-a="${n.bought ? 'unbuy' : 'buy'}" aria-label="${n.bought ? 'رجّعها مش متجابة' : 'اتجابت'}">${n.bought ? ICON.check : ''}</button>
    <div class="body"><div class="t">${esc(n.title)} ${n.recurring ? '<span class="pill gold">متكرر</span>' : ''}${n.small ? '<span class="pill">صغير</span>' : ''}</div>
      <div class="m">${n.bought ? `${egp(n.actual)} · ${esc(d.people[n.bought_by] || '')}` : `${n.est != null ? 'تقديري ' + egp(n.est) : 'من غير تمن'} · ${esc(d.people[n.added_by] || '')}`}</div></div>
    <div class="acts"><button class="link" data-a="files" aria-label="ورق">ورق${n.files ? ' ' + nf.format(n.files) : ''}</button><button class="link" data-a="chat" aria-label="نقاش">نقاش</button><button class="link red" data-a="del" aria-label="مسح">مسح</button></div></div>`;
  shell('needs', `
  <div class="mnav"><button class="link" id="pm">${ICON.chevron} ${monthName(shiftMonth(month, -1))}</button><b>${monthName(month)}</b><button class="link" id="nm">${monthName(shiftMonth(month, 1))} <span class="flip">${ICON.chevron}</span></button></div>
  <section class="card"><div class="grid3"><div><div class="n">${egp(s.budget)}</div><div class="l">مصروف البيت</div></div><div><div class="n">${egp(s.spent)}</div><div class="l">اتصرف</div></div><div><div class="n" style="color:${over ? 'var(--red)' : 'var(--teal)'}">${egp(s.remaining)}</div><div class="l">الباقي</div></div></div>
    ${s.budget_date ? `<div class="sub mt8">اتحوّل ${esc(s.budget_date)}</div>` : ''}
    ${owner ? `<form id="bf" class="f two grid21"><input name="amount" inputmode="decimal" placeholder="مصروف ${monthName(month)}" value="${s.budget ?? ''}" required><button class="btn alt" type="submit">حفظ</button></form>` : ''}</section>
  <button class="btn addbtn" id="addneed">+ احتياج جديد</button>
  ${cur ? '<button class="btn ghost sm mb14" id="small">مصروف صغير سريع (10 ج)</button>' : ''}
  <section class="card"><h2>لسه (${nf.format(open.length)})</h2>${open.length ? open.map(row).join('') : '<div class="empty">مفيش حاجة مطلوبة</div>'}</section>
  <section class="card"><h2>اتجاب (${nf.format(done.length)})</h2>${done.length ? done.map(row).join('') : '<div class="empty">لسه مفيش</div>'}</section>
  <section class="card"><h2>المصروفات المتكررة</h2><div class="sub">بتنزل لوحدها في قايمة كل شهر بمبلغها الحالي. لو غيّرت المبلغ، الشهور اللي فاتت بتفضل زي ما كانت.</div>
    ${d.recurring.map((r) => `<div class="row" data-rid="${r.id}"><div><div class="t">${esc(r.title)}</div><div class="m">آخر تعديل ${esc(r.changed_at)}</div></div><div><b>${egp(r.amount)}</b> <button class="link" data-a="redit">تعديل</button><button class="link red" data-a="rdel">إيقاف</button></div></div>`).join('')}
    <button class="btn alt sm addbtn mt10" id="addrec">+ متكرر جديد</button></section>`);
  // سحب: يمين = الشهر اللي فات، شمال = الجاي
  swipePeriod(document.querySelector('main'), {
    prev: () => { state.needsMonth = shiftMonth(month, -1); render(); },
    next: () => { state.needsMonth = shiftMonth(month, 1); render(); },
  });
  document.getElementById('pm').onclick = () => { state.needsMonth = shiftMonth(month, -1); render(); };
  document.getElementById('nm').onclick = () => { state.needsMonth = shiftMonth(month, 1); render(); };
  const bf = document.getElementById('bf'); if (bf) bf.onsubmit = (e) => { e.preventDefault(); act(async () => { await api('PUT', '/api/budget', { month, amount: norm(new FormData(bf).get('amount')) }); toast('اتحفظ'); render(); }); };
  document.getElementById('addneed').onclick = () => formSheet({
    title: 'احتياج جديد', submit: 'إضافة',
    fields: [{ name: 'title', placeholder: 'إيه المطلوب؟', required: true, max: 120, wide: true }, { name: 'est', placeholder: 'تمن تقريبي', inputmode: 'decimal', wide: true }],
    onSubmit: (v) => api('POST', '/api/needs', { month, title: v.title, est: norm(v.est) }),
  });
  document.getElementById('addrec').onclick = () => formSheet({
    title: 'مصروف متكرر', submit: 'إضافة',
    fields: [{ name: 'title', placeholder: 'مثلاً: حضانة عبدالله', required: true, max: 120, wide: true }, { name: 'amount', placeholder: 'المبلغ', inputmode: 'decimal', required: true, wide: true }],
    onSubmit: (v) => api('POST', '/api/recurring', { title: v.title, amount: norm(v.amount) }),
  });
  const sm = document.getElementById('small'); if (sm) sm.onclick = () => { const v = prompt('المبلغ بالجنيه', '10'); if (v) act(async () => { await api('POST', '/api/small-spend', { amount: norm(v) }); toast('اتسجل'); render(); }); };
  $app.querySelectorAll('.need [data-a]').forEach((b) => b.onclick = () => {
    const id = b.closest('.need').dataset.id; const n = d.needs.find((x) => String(x.id) === id); const a = b.dataset.a;
    if (a === 'buy') { const v = prompt(`اتجابت بكام؟ (${n.title})`, n.est ?? ''); if (v === null) return; act(async () => { await api('PATCH', `/api/needs/${id}`, { bought: true, actual: norm(v) }); render(); }); }
    else if (a === 'unbuy') act(async () => { await api('PATCH', `/api/needs/${id}`, { bought: false }); render(); });
    else if (a === 'del') { if (confirm(`تمسح «${n.title}»؟`)) act(async () => { await api('DELETE', `/api/needs/${id}`); render(); }); }
    else if (a === 'chat') { state.chatAbout = { id: n.id, title: n.title }; go('#/chat'); }
    else if (a === 'files') { state.filesNeed = n.id; state.filesCat = null; go('#/files'); }
  });
  $app.querySelectorAll('[data-rid] [data-a]').forEach((b) => b.onclick = () => {
    const id = b.closest('[data-rid]').dataset.rid; const r = d.recurring.find((x) => String(x.id) === id);
    if (b.dataset.a === 'redit') { const v = prompt(`المبلغ الجديد لـ ${r.title}`, r.amount); if (v) act(async () => { await api('PATCH', `/api/recurring/${id}`, { amount: norm(v) }); render(); }); }
    else if (confirm(`توقف «${r.title}» من الشهر ده؟`)) act(async () => { await api('DELETE', `/api/recurring/${id}`); render(); });
  });
}

// ---------- شهري: the month's plan, what it eats, and what is left ----------
