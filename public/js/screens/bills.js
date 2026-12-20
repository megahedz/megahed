// الفواتير: اللي بيتدفع كل شهر في ميعاده، واللي اتأخر، واللي جاي.
//
// الفاتورة قالب بيتكرر، والدفعة بتتسجل لكل شهر لوحده. فالشهر اللي فات بيفضل في سجله «متأخرة»
// لو مادفعتهوش، والشهر الجديد بيبدأ نضيف. المبلغ اللي بيتسجل هو الحقيقي، مش المتوقع.

import { act, api, closeSheet, egp, esc, formSheet, monthName, nf, norm, sheet, shell, state, toast } from '../core.js';
import { render } from '../router.js';

const REC = { monthly: 'كل شهر', yearly: 'كل سنة', months: 'كل كام شهر' };
const CHIP = { paid: 'ok', late: 'bad', soon: 'warn', due: '' };

// مدة بسيطة: «بعد ٣ أيام» / «فات يومين» — بالعربي زي باقي البرنامج
const daysLine = (n) => (n === 0 ? 'النهارده' : n === 1 ? 'بكرة' : n === -1 ? 'فات يوم' : n === 2 ? 'بعد يومين' : n === -2 ? 'فات يومين' : n > 0 ? `بعد ${nf.format(n)} أيام` : `فات ${nf.format(-n)} أيام`);

// سجل المبلغ: أعمدة صغيرة، نسبةً لأكبر مبلغ اتدفع. مفيش مكتبة رسم، SVG من الإيد.
export function billTrend(history) {
  const vals = (history || []).map((h) => Number(h.amount) || 0);
  if (vals.length < 2) return '';
  const max = Math.max(...vals, 1);
  const w = 8, gap = 3, h = 26;
  const bars = vals.map((v, i) => {
    const bh = Math.max(2, Math.round((v / max) * h));
    return `<rect x="${i * (w + gap)}" y="${h - bh}" width="${w}" height="${bh}" rx="2"></rect>`;
  }).join('');
  return `<svg class="btrend" viewBox="0 0 ${vals.length * (w + gap)} ${h}" width="${vals.length * (w + gap)}" height="${h}" aria-hidden="true">${bars}</svg>`;
}

export function billRow(b) {
  const amount = b.paid ? b.paid.amount : b.expected;
  // التصنيف بيتكتب بس لو مختلف عن الاسم، وإلا السطر كان بيقول نفس الكلمة مرتين
  const sub = [REC[b.recurrence], `يوم ${nf.format(b.due_day)}`, b.category && b.category !== b.title ? b.category : '', b.private ? 'خاص' : ''].filter(Boolean).join(' · ');
  return `<div class="bill ${b.status === 'paid' ? 'done' : ''}" data-bill="${b.id}">
    <div class="bhead"><div class="t">${esc(b.title)}</div>
      <div class="chip ${CHIP[b.status] || ''}">${esc(b.status === 'paid' ? 'اتدفعت' : b.status === 'late' ? 'متأخرة' : b.status === 'soon' ? 'قريبة' : 'لسه')}</div></div>
    <div class="m">${esc(sub)}</div>
    <div class="brow"><div><b class="amt">${amount == null ? 'من غير مبلغ' : egp(amount)}</b>
      <span class="sub">${b.status === 'paid' ? 'اتدفعت' : daysLine(daysFrom(b.due_date))}</span></div>
      <div class="bacts">${b.status === 'paid'
        ? '<button class="link red13" data-unpay="' + b.id + '">رجّع</button>'
        : `<button class="btn alt sm" data-pay="${b.id}">اتدفعت</button>`}
        <button class="link fs13" data-open="${b.id}">السجل</button></div></div>
    ${billTrend(b.history)}
  </div>`;
}

const daysFrom = (date) => Math.round((Date.parse(String(date) + 'T00:00:00Z') - Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')) / 86400000);

export async function billsView() {
  const d = await api('GET', '/api/bills');
  const total = d.totals;
  shell('bills', `
  <div class="mnav"><b>الفواتير</b><span class="sub">${esc(monthName(d.month))}</span></div>
  <button class="btn addbtn" id="addbill">+ فاتورة جديدة</button>
  <section class="card"><h2>الشهر ده</h2>
    <div class="grid3"><div><div class="n">${nf.format(total.expected)}</div><div class="l">المتوقع</div></div>
      <div><div class="n">${nf.format(total.paid)}</div><div class="l">اتدفع</div></div>
      <div><div class="n">${nf.format(total.remaining)}</div><div class="l">فاضل</div></div></div>
    <div class="sub mt8">${total.count ? `${nf.format(total.unpaid)} من ${nf.format(total.count)} لسه مادفعوش` : 'مفيش فواتير الشهر ده'}</div>
  </section>
  <section class="card"><h2>الفواتير</h2>
    ${d.bills.length ? d.bills.map(billRow).join('') : '<div class="empty">ضيف أول فاتورة، والميعاد هيفضل يتفكرك لوحده</div>'}
  </section>
  <div class="sub note2">التنبيه بييجي الساعة ٩ صباحًا: قبل المعاد بـ${nf.format(2)} أيام (أو اللي تحدده)، ويوم المعاد، وصباح اليوم اللي بعده لو لسه مادفعتهاش.</div>`);

  document.getElementById('addbill').onclick = () => billForm();
  document.querySelectorAll('[data-pay]').forEach((btn) => { btn.onclick = () => { const b = d.bills.find((x) => String(x.id) === btn.dataset.pay); paySheet(b); }; });
  document.querySelectorAll('[data-unpay]').forEach((btn) => { btn.onclick = () => act(async () => {
    const b = d.bills.find((x) => String(x.id) === btn.dataset.unpay);
    await api('DELETE', `/api/bills/${b.id}/pay/${b.period}`);
    toast('اتشالت، ورجعت لسه مادفعتش');
    render();
  }); });
  document.querySelectorAll('[data-open]').forEach((btn) => { btn.onclick = () => { const b = d.bills.find((x) => String(x.id) === btn.dataset.open); billDetail(b); }; });
}

// الإضافة والتعديل على نفس الشيت: نفس الحقول بالظبط، والفرق بس في العنوان
export function billForm(bill = null, presets = null) {
  const cats = presets || ['كهرباء', 'غاز', 'مياه', 'إنترنت', 'موبايل', 'مصاريف المدرسة', 'إيجار', 'قسط', 'تأمين', 'اشتراك', 'تاني'];
  formSheet({
    title: bill ? 'تعديل الفاتورة' : 'فاتورة جديدة', submit: bill ? 'احفظ' : 'ضيف',
    fields: [
      { name: 'title', placeholder: 'اسم الفاتورة (مثلًا: كهرباء البيت)', required: true, max: 80, wide: true, value: bill ? bill.title : '' },
      { name: 'category', options: cats.map((c) => [c, c]), value: bill ? bill.category : cats[0] },
      { name: 'expected', placeholder: 'المبلغ المتوقع (اختياري)', inputmode: 'decimal', value: bill && bill.expected != null ? bill.expected : '' },
      { name: 'due_day', placeholder: 'يوم الاستحقاق في الشهر', inputmode: 'numeric', value: bill ? bill.due_day : 1 },
      { name: 'recurrence', options: [['monthly', REC.monthly], ['yearly', REC.yearly], ['months', REC.months]], value: bill ? bill.recurrence : 'monthly' },
      { name: 'every_months', placeholder: 'كل كام شهر؟ (لو اخترت كل كام شهر)', inputmode: 'numeric', value: bill ? bill.every_months : 3 },
      { name: 'remind_days', placeholder: 'تنبيه قبل المعاد بكام يوم؟', inputmode: 'numeric', value: bill ? bill.remind_days : 2 },
      { name: 'to_expense', options: [['0', 'مش عايزها مصروف في شهري'], ['1', 'سجّلها مصروف في شهري كمان']], value: bill && bill.to_expense ? '1' : '0' },
      { name: 'private', options: [['0', 'البيت كله يشوفها'], ['1', 'خاصة بيا']], value: bill && bill.private ? '1' : '0' },
    ],
    onSubmit: (v) => api(bill ? 'PATCH' : 'POST', bill ? `/api/bills/${bill.id}` : '/api/bills', {
      title: v.title, category: v.category, expected: v.expected === '' ? null : norm(v.expected),
      due_day: v.due_day, recurrence: v.recurrence, every_months: v.every_months, remind_days: v.remind_days,
      to_expense: v.to_expense === '1', private: v.private === '1',
    }),
  });
}

// «اتدفعت»: بيسأل المبلغ الحقيقي (المتوقع جاهز جوّه الخانة)، ويقدر يكتب ملاحظة
function paySheet(b) {
  const s = sheet(`<div class="f"><h2>اتدفعت «${esc(b.title)}» بكام؟</h2>
    <input name="amount" inputmode="decimal" value="${b.expected != null ? b.expected : ''}" placeholder="المبلغ اللي اتدفع فعلًا" aria-label="المبلغ">
    <input name="note" placeholder="ملاحظة (اختياري)" aria-label="ملاحظة">
    <div class="sub">${b.to_expense ? 'هتتسجل مصروف في شهري كمان.' : 'مش هتتسجل مصروف في شهري (تقدر تغيّر ده من تعديل الفاتورة).'}</div>
    <button class="btn" id="paysave">سجّلها</button>
    <button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#paysave').onclick = () => act(async () => {
    const amount = norm(s.querySelector('[name=amount]').value);
    const note = String(s.querySelector('[name=note]').value || '');
    const r = await api('POST', `/api/bills/${b.id}/pay`, { period: b.period, amount, note });
    closeSheet();
    toast(r.expense ? 'اتسجلت، واتحسبت مصروف كمان' : 'اتسجلت. لو غلط، «رجّع» متاح ٢٤ ساعة');
    render();
  });
}

// السجل: كل الشهور اللي اتدفعت، وترند المبلغ، وتعديل ومسح
function billDetail(b) {
  const hist = (b.history || []).slice().reverse();
  const s = sheet(`<div class="f"><h2>${esc(b.title)}</h2>
    <div class="sub">${esc(REC[b.recurrence])} · يوم ${nf.format(b.due_day)} · ${b.expected == null ? 'من غير مبلغ متوقع' : egp(b.expected)}${b.private ? ' · خاصة بيك' : ''}</div>
    ${billTrend(hist)}
    ${hist.length ? hist.map((h) => `<div class="row flat"><div><div class="t">${esc(h.period)}</div><div class="m">${egp(h.amount)}</div></div></div>`).join('') : '<div class="empty">لسه مفيش دفعات مسجلة</div>'}
    <div class="f two"><button class="btn alt" id="bedit">تعديل</button><button class="btn ghost" id="bdel">مسح الفاتورة</button></div>
    <button class="btn ghost" id="cancelsheet" type="button">اقفل</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#bedit').onclick = () => { closeSheet(); billForm(b); };
  s.querySelector('#bdel').onclick = () => { if (!confirm('تمسح الفاتورة وسجلها كله؟')) return; act(async () => { await api('DELETE', `/api/bills/${b.id}`); closeSheet(); toast('اتمسحت'); render(); }); };
}
