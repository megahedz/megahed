// الفواتير: اللي بيتدفع كل شهر في ميعاده، واللي اتأخر، واللي جاي.
//
// الفاتورة قالب بيتكرر، والدفعة بتتسجل لكل شهر لوحده. فالشهر اللي فات بيفضل في سجله «متأخرة»
// لو مادفعتهوش، والشهر الجديد بيبدأ نضيف. المبلغ اللي بيتسجل هو الحقيقي، مش المتوقع.

import { ICON, act, api, closeSheet, egp, esc, formSheet, menuSheet, monthName, nf, norm, rowMore, sheet, shell, state, toast } from '../core.js';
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
      <div class="bacts">${b.status === 'paid' ? '' : `<button class="btn alt sm" data-pay="${b.id}">اتدفعت</button>`}${rowMore(b.id, `خيارات ${b.title}`)}</div></div>
    ${billTrend(b.history)}
  </div>`;
}

const daysFrom = (date) => Math.round((Date.parse(String(date) + 'T00:00:00Z') - Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')) / 86400000);

export async function billsView() {
  const d = await api('GET', '/api/bills');
  const acc = await api('GET', '/api/bills/accounts').catch(() => ({ accounts: [] }));
  const accounts = acc.accounts || [];
  const total = d.totals;
  shell('bills', `
  <div class="mnav"><b>الفواتير</b><span class="mnavend"><span class="sub">${esc(monthName(d.month))}</span><button class="addbtn" id="addbill" aria-label="فاتورة جديدة" title="فاتورة جديدة">+</button></span></div>
  ${accountsCard(accounts)}
  <section class="card"><h2>الشهر ده</h2>
    <div class="grid3"><div><div class="n">${nf.format(total.expected)}</div><div class="l">المتوقع</div></div>
      <div><div class="n">${nf.format(total.paid)}</div><div class="l">اتدفع</div></div>
      <div><div class="n">${nf.format(total.remaining)}</div><div class="l">فاضل</div></div></div>
    <div class="sub mt8">${total.count ? `${nf.format(total.unpaid)} من ${nf.format(total.count)} لسه مادفعوش` : 'مفيش فواتير الشهر ده'}</div>
  </section>
  <section class="card"><h2>الفواتير</h2>
    ${d.bills.length ? d.bills.map(billRow).join('') : '<div class="empty">ضيفي أول فاتورة، والميعاد هيفضل يتفكرك لوحده</div>'}
  </section>
  <div class="sub note2">التنبيه بييجي الساعة 9 صباحًا: قبل المعاد بـ${nf.format(2)} أيام (أو اللي تحدده)، ويوم المعاد، وصباح اليوم اللي بعده لو لسه مادفعتهاش.</div>`);

  document.getElementById('addbill').onclick = () => billForm();
  const all = document.getElementById('refreshall');
  if (all) all.onclick = () => act(async () => { await api('POST', '/api/bills/accounts/refresh'); toast('حدّثت اللي عرفت أوصله'); render(); });
  const refx = document.getElementById('refnotex');
  if (refx) refx.onclick = () => { try { localStorage.setItem('mh-bills-refnote', '1'); } catch { /* private mode */ } document.getElementById('refnote').remove(); };
  document.querySelectorAll('[data-ref]').forEach((btn) => { btn.onclick = (e) => { e.stopPropagation(); const a = accounts.find((x) => String(x.id) === btn.dataset.ref); if (a) refSheet(a); }; });
  document.querySelectorAll('[data-why]').forEach((btn) => { btn.onclick = (e) => { e.stopPropagation(); const a = accounts.find((y) => String(y.id) === btn.dataset.why); if (a) accountSheet(a); }; });
  document.querySelectorAll('[data-acct]').forEach((el) => { el.onclick = () => { const a = accounts.find((x) => String(x.id) === el.dataset.acct); accountSheet(a); }; });
  document.querySelectorAll('[data-settle]').forEach((btn) => { btn.onclick = (e) => { e.stopPropagation(); act(async () => {
    await api('POST', `/api/bills/accounts/${btn.dataset.settle}/settle`, {});
    toast('اتعلمت مسددة');
    render();
  }); }; });
  document.querySelectorAll('[data-pay]').forEach((btn) => { btn.onclick = () => { const b = d.bills.find((x) => String(x.id) === btn.dataset.pay); paySheet(b); }; });
  // زرار واحد لكل فاتورة: السجل، و«رجّعي» لو مدفوعة — والرجوع بيسأل الأول
  document.querySelectorAll('[data-menu]').forEach((btn) => { btn.onclick = async () => {
    const b = d.bills.find((x) => String(x.id) === btn.dataset.menu);
    if (!b) return;
    const items = [['open', 'السجل'], ...(b.status === 'paid' ? [['unpay', 'رجّعي (لسه مادفعتش)', true]] : [])];
    const pick = await menuSheet(b.title, items);
    if (pick === 'open') billDetail(b);
    if (pick === 'unpay') {
      if (!confirm(`ترجّع «${b.title}» لسه مادفعتش؟`)) return;
      act(async () => { await api('DELETE', `/api/bills/${b.id}/pay/${b.period}`); toast('اتشالت، ورجعت لسه مادفعتش'); render(); });
    }
  }; });
}

// الإضافة والتعديل على نفس الشيت: نفس الحقول بالظبط، والفرق بس في العنوان
export function billForm(bill = null, presets = null) {
  const cats = presets || ['كهرباء', 'غاز', 'مياه', 'إنترنت', 'موبايل', 'مصاريف المدرسة', 'إيجار', 'قسط', 'تأمين', 'اشتراك', 'تاني'];
  formSheet({
    title: bill ? 'تعديل الفاتورة' : 'فاتورة جديدة', submit: bill ? 'احفظي' : 'ضيفي',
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
    toast(r.expense ? 'اتسجلت، واتحسبت مصروف كمان' : 'اتسجلت. لو غلط، «رجّع» متاح 24 ساعة');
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
    <button class="btn ghost" id="cancelsheet" type="button">اقفلي</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#bedit').onclick = () => { closeSheet(); billForm(b); };
  s.querySelector('#bdel').onclick = () => { if (!confirm('تمسح الفاتورة وسجلها كله؟')) return; act(async () => { await api('DELETE', `/api/bills/${b.id}`); closeSheet(); toast('اتمسحت'); render(); }); };
}

// ── الفواتير أونلاين ────────────────────────────────────────────────────────────
// كل حساب بيتعرض بحالته الحقيقية: المبلغ اللي البوابة قالته، أو سبب إنها مارجعتش حاجة.
// مفيش «صفر» مكان مجهول، ومفيش تاريخ استحقاق مخترع.
// البوابة بالجنيه والمخزّن بالقروش. الفلوس بتتعرض زي ما هو بيكتبها: ٢٩٠.٨٠ و٣.٠٠٩
const billsMoney = (p) => {
  if (p == null) return null;
  const v = Number(p) / 100;
  const f = Number.isInteger(v) ? nf : new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return f.format(v) + ' ج';
};
const monthTxt = (m) => {
  if (!m) return '';
  const [y, mo] = String(m).split('-');
  return y && mo ? monthName(`${y}-${mo}`) : '';
};

function acctBody(a) {
  const d = a.data || {};
  if (a.state === 'ok') {
    if (a.provider === 'water') {
      return `<div class="alines"><div class="aline"><span>قيمة الإيصال</span><b>${billsMoney(d.receipt) ?? '—'}</b></div>
        <div class="aline"><span>الرصيد السابق</span><b>${billsMoney(d.previous) ?? '—'}</b></div>
        <div class="aline"><span>المستحق</span><b>${billsMoney(d.due) ?? '—'}</b></div></div>`;
    }
    const amount = d.due ?? d.total;
    if (d.noAmount) return `<div class="m">البوابة عرفت الرقم${d.name ? ` (${esc(d.name)})` : ''}، بس مفيش مبلغ معروض${d.month ? ` لشهر ${esc(monthTxt(d.month))}` : ''}. ده مش «مفيش فاتورة» ولا صفر — البوابة مابتقولش المبلغ.</div>`;
    const bits = [monthTxt(d.month), d.consumption ? `استهلاك ${nf.format(d.consumption)}` : ''].filter(Boolean).join(' · ');
    return `<div class="amt">${amount == null ? (d.noAmount ? 'البوابة عرفت الرقم بس مفيش مبلغ معروض' : 'مفيش مبلغ معروض') : billsMoney(amount)}</div>
      ${bits ? `<div class="m">${esc(bits)}</div>` : ''}`;
  }
  // سطر «محتاج رقم الحساب» بيتقال مرة واحدة فوق المجموعة، مش على كل كارت
  if (a.state === 'need_ref') return '';
  // الشرح الطويل بيتقري في الشيت، والسطر هنا بيقول الحالة بس
  if (a.state === 'blocked') return '<div class="m">البوابة عايزة خطوة منك الأول</div>';
  if (a.state === 'error') return `<div class="m">${esc(a.error || 'البوابة مارجعتش حاجة')}</div>`;
  return '<div class="m">جاهز للاستعلام</div>';
}

const CHIPA = { ok: '', ready: '', need_ref: 'warn', blocked: 'warn', error: 'bad' };
const chipOf = (a) => (a.mismatch ? ['warn', 'البوابة بتقول فيه مبلغ'] : a.settled ? ['ok', 'سددت'] : [CHIPA[a.state] || '', STATETXT[a.state] || '']);
const STATETXT = { ok: 'من البوابة', ready: 'لسه', need_ref: 'محتاج رقم', blocked: 'محتاج خطوة منك', error: 'مارجعش' };

function accountsCard(accounts) {
  if (!accounts.length) return '';
  const fresh = accounts.filter((a) => a.fetched_at).sort((x, y) => String(y.fetched_at).localeCompare(String(x.fetched_at)))[0];
  // الشرح الطويل بيتقال مرة واحدة فوق المجموعة، وبيقفل بزرار، ومابيرجعش تاني على الجهاز ده
  let noteOff = false; try { noteOff = localStorage.getItem('mh-bills-refnote') === '1'; } catch { noteOff = false; }
  const needRef = accounts.some((a) => a.state === 'need_ref');
  return `<section class="card"><h2>الفواتير أونلاين
      <button class="link fs13" id="refreshall">حدّثي الكل</button></h2>
    ${needRef && !noteOff ? `<div class="banner" id="refnote"><span>رقم الحساب بيتطلب مرة واحدة، وبيتحفظ بعدها.</span><button class="bclose" id="refnotex" aria-label="اقفلي التنبيه">${ICON.x}</button></div>` : ''}
    ${(() => { const owed = accounts.filter((a) => a.due != null && !a.settled).reduce((t, a) => t + Number(a.due), 0);
      return owed > 0 ? `<div class="owedline">المطلوب سداده: <b>${billsMoney(owed)}</b></div>` : ''; })()}

    <div class="accts">${accounts.map((a) => {
      const [cls, txt] = chipOf(a);
      const owed = a.due != null && Number(a.due) > 0 && !a.settled;
      return `<div class="acct${a.settled ? ' done' : ''}" data-acct="${a.id}">
      <div class="ahead"><div class="t">${esc(a.label)}</div><div class="chip ${cls}">${txt}</div></div>
      ${acctBody(a)}
      ${a.mismatch ? '<div class="amis">قلتي سددتي، بس البوابة لسه بتقول فيه مبلغ — بصي عليه</div>' : ''}
      ${owed ? `<button class="btn alt sm asettle" data-settle="${a.id}">سددت</button>` : ''}
      ${a.state === 'need_ref' ? `<button class="btn alt sm asettle" data-ref="${a.id}">حطي رقم الحساب</button>` : ''}
      ${a.state === 'blocked' ? `<button class="btn alt sm asettle" data-why="${a.id}">الخطوة</button>` : ''}
    </div>`; }).join('')}</div>
    <div class="sub note2">${fresh ? `آخر استعلام من بوابة حقيقية: ${esc(new Date(fresh.fetched_at).toLocaleString('ar-EG', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))}` : 'لسه مفيش استعلام'}</div>
  </section>`;
}

function accountSheet(a) {
  const d = a.data || {};
  const rows = a.provider === 'water'
    ? [['قيمة الإيصال', billsMoney(d.receipt)], ['الرصيد السابق', billsMoney(d.previous)], ['المستحق', billsMoney(d.due)]]
    : [['المبلغ المطلوب', billsMoney(d.due ?? d.total)], ['الشهر', monthTxt(d.month)], ['الاستهلاك', d.consumption ? nf.format(d.consumption) : ''], ['رقم الفاتورة', d.invoice || ''], ['رقم العداد', d.meter || '']];
  const s = sheet(`<div class="f"><h2>${esc(a.label)}</h2>
    <div class="sub">${esc(a.state === 'ok' ? (d.name || '') : (a.note || a.error || ''))}</div>
    ${rows.filter(([, v]) => v).map(([k, v]) => `<div class="row flat"><div><div class="t">${esc(k)}</div></div><div class="m">${esc(v)}</div></div>`).join('')}
    <div class="sub note2">${a.fetched_at ? `آخر استعلام: ${esc(new Date(a.fetched_at).toLocaleString('ar-EG'))}` : 'لسه ماستعلمتش'}</div>
    ${a.due != null && Number(a.due) > 0 && !a.settled ? '<button class="btn" id="asettle">سددت</button>' : ''}
    ${a.settled || a.mismatch ? '<button class="btn alt" id="aundo">رجّعي «مسددة»</button>' : ''}
    <button class="btn${a.amount != null && !a.settled ? ' alt' : ''}" id="arefresh">${a.has_ref ? 'استعلم دلوقتي' : 'حطي رقم الحساب'}</button>
    ${a.has_ref ? '<button class="btn alt" id="achange">غيّر الرقم</button>' : ''}
    <button class="btn ghost" id="cancelsheet" type="button">اقفلي</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#arefresh').onclick = () => { if (a.has_ref) { act(async () => { closeSheet(); const r = await api('POST', `/api/bills/accounts/${a.id}/refresh`); toast(r.account.state === 'ok' ? 'وصلت الفاتورة' : (r.account.error || 'البوابة مارجعتش حاجة')); render(); }); } else refSheet(a); };
  if (a.has_ref) s.querySelector('#achange').onclick = () => refSheet(a);
  const st = s.querySelector('#asettle');
  if (st) st.onclick = () => act(async () => { closeSheet(); await api('POST', `/api/bills/accounts/${a.id}/settle`, {}); toast('اتعلمت مسددة'); render(); });
  const un = s.querySelector('#aundo');
  if (un) un.onclick = () => act(async () => { closeSheet(); await api('POST', `/api/bills/accounts/${a.id}/settle`, { undo: true }); toast('رجعت مفتوحة'); render(); });
}

function refSheet(a) {
  formSheet({
    title: `رقم ${a.label}`, submit: 'احفظي واستعلم',
    fields: [{ name: 'ref', placeholder: a.provider === 'gas' ? 'رقم المشترك (16 رقم)' : 'رقم الحساب زي ما هو على الفاتورة', required: true, inputmode: 'numeric', wide: true }],
    onSubmit: (v) => api('POST', `/api/bills/accounts/${a.id}/ref`, { ref: v.ref }),
  });
}
