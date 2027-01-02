// الجمعية: كل شهر بشريك ثابت، ودور كل واحد بييجي مرة. الشاشة بتحسب من التاريخ: أنا بدفع كل دور،
// وبستلم في أدواري أنا. الصافي = اللي استلمته ناقص اللي دفعته.

import { act, api, closeSheet, egp, esc, formSheet, nf, sheet, shell, toast } from '../core.js';
import { render } from '../router.js';

const monthYear = (iso) => {
  const [y, m] = iso.split('-');
  const M = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  return `${M[Number(m) - 1]} ${y}`;
};
const rotDays = (iso) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z')) / 86400000);
// الأرقام السالبة لازم تتعزل، وإلا السالب بيطلع في آخر الرقم في واجهة عربية
const signed = (n) => `<span class="iso" dir="ltr">${n >= 0 ? '+' : '−'}${nf.format(Math.abs(n))}</span>`;
const rotParts = (n) => (n === 1 ? 'مشارك واحد' : n === 2 ? 'مشاركين' : `${nf.format(n)} مشاركين`);
const whenText = (iso) => { const n = rotDays(iso); return n === 0 ? 'النهارده' : n === 1 ? 'بكرة' : n === -1 ? 'فات يوم' : n === 2 ? 'بعد يومين' : n > 0 ? `بعد ${nf.format(n)} يوم` : `فات ${nf.format(-n)} يوم`; };

export function rotationCard(r) {
  const mine = r.slots.length ? ` · دوري ${r.slots.map((s) => nf.format(s)).join(' و')}` : '';
  return `<button class="rotcard" data-rot="${r.id}">
    <div class="rhead"><span class="rt">${esc(r.name)}</span><span class="chip ${r.net >= 0 ? 'ok' : ''}">${signed(r.net)} ج</span></div>
    <div class="rm">${rotParts(r.participants)} · شريك ${egp(r.share)}${mine}</div>
    <div class="rbar"><i style="width:${Math.round((r.paid_count / r.participants) * 100)}%"></i></div>
    <div class="rm">دفعت ${nf.format(r.paid_count)} من ${nf.format(r.participants)} · فاضل ${egp(r.remaining)}</div>
    ${r.next ? `<div class="rm">${r.next.mine ? 'الدور الجاي دوري أستلم' : 'الدور الجاي'} · ${esc(monthYear(r.next.date))}${r.next.late ? ' · متأخر' : ` · ${when(r.next.date)}`}</div>` : ''}
  </button>`;
}

export async function rotationsView() {
  const d = await api('GET', '/api/rotations');
  shell('rotations', `
  <div class="mnav"><b>الجمعية</b><span class="mnavend"><span class="sub">${d.rotations.length ? `${nf.format(d.rotations.length)} جمعية` : ''}</span><button class="addbtn" id="addrot" aria-label="جمعية جديدة" title="جمعية جديدة">+</button></span></div>
  ${d.rotations.length ? `<section class="card"><h2>الصافي</h2>
    <div class="grid3"><div><div class="n">${signed(d.totals.net)}</div><div class="l">صافي موقفي</div></div>
      <div><div class="n">${nf.format(d.totals.remaining)}</div><div class="l">فاضل أدفعه</div></div>
      <div><div class="n">${nf.format(d.rotations.reduce((s, r) => s + r.collect_total, 0))}</div><div class="l">هستلمه</div></div></div></section>` : ''}
  <section class="card"><h2>جمعياتي</h2>
    ${d.rotations.length ? d.rotations.map(rotationCard).join('') : '<div class="empty">ضيفي جمعيتك: الشريك وعدد المشاركين ودوري أنا، والباقي بيتحسب لوحده</div>'}
  </section>
  <div class="sub note2">التنبيه بييجي الساعة 9 صباحًا: يوم الشريك كل دور، و«دورك تستلم» في الدور اللي أنت بتستلم فيه.</div>`);
  document.getElementById('addrot').onclick = () => rotationForm();
  document.querySelectorAll('[data-rot]').forEach((b) => { b.onclick = () => rotationSheet(d.rotations.find((x) => String(x.id) === b.dataset.rot)); });
}

function rotationForm(r = null) {
  formSheet({
    title: r ? 'تعديل الجمعية' : 'جمعية جديدة', submit: r ? 'احفظي' : 'ضيفي',
    fields: [
      { name: 'name', placeholder: 'اسم الجمعية (جمعية الشغل، جمعية العيلة…)', required: true, max: 80, wide: true, value: r ? r.name : '' },
      { name: 'share', placeholder: 'الشريك في الشهر', inputmode: 'decimal', value: r ? r.share : '' },
      { name: 'participants', placeholder: 'عدد المشاركين', inputmode: 'numeric', value: r ? r.participants : 10 },
      { name: 'start_date', type: 'date', value: r ? r.start_date : new Date().toISOString().slice(0, 10) },
      { name: 'payout_day', placeholder: 'يوم الدفع في الشهر (افتراضي: يوم البداية)', inputmode: 'numeric', value: r ? (r.payout_day || '') : '' },
      { name: 'slots', placeholder: 'أدواري أنا (أرقام مفصولة بفاصلة، مثال: 3)', inputmode: 'numeric', value: r ? r.slots.join(',') : '' },
      { name: 'note', placeholder: 'ملاحظة: أسماء المشاركين (اختياري)', value: r ? r.note : '' },
      { name: 'private', options: [['0', 'البيت كله يشوفها'], ['1', 'خاصة بيا']], value: r && r.private ? '1' : '0' },
    ],
    onSubmit: (v) => api(r ? 'PATCH' : 'POST', r ? `/api/rotations/${r.id}` : '/api/rotations', {
      name: v.name, share: v.share, participants: v.participants, start_date: v.start_date,
      payout_day: v.payout_day === '' ? null : v.payout_day, slots: v.slots, note: v.note, private: v.private === '1',
    }),
  });
}

// التفاصيل: تايملاين الأدوار، والشريك اللي عليّ، والدور اللي بستلم فيه
function rotationSheet(r) {
  if (!r) return;
  const rows = r.cycles.map((c) => {
    const done = c.mine ? c.received : c.paid;
    return `<div class="cyc ${c.mine ? 'mine' : ''} ${done ? 'done' : ''}">
    <span class="cn">${nf.format(c.cycle)}</span>
    <span class="cd">${esc(monthYear(c.date))}</span>
    <span class="cs">${c.mine ? 'أستلم' : 'أدفع'}</span>
    ${done ? `<span class="chip ok">${c.mine ? 'استلمت' : 'دفعت'}</span>` : `${c.late ? '<span class="chip bad">متأخر</span>' : ''}<button class="link fs13" data-cyc="${c.cycle}" data-kind="${c.mine ? 'receive' : 'pay'}">علّم</button>`}
  </div>`;
  }).join('');
  const s = sheet(`<div class="f"><h2>${esc(r.name)}</h2>
    <div class="sub">${rotParts(r.participants)} · شريك ${egp(r.share)} · بدأت ${esc(monthYear(r.start_date))}${r.private ? ' · خاصة بيك' : ''}</div>
    <div class="grid3"><div><div class="n">${nf.format(r.paid_total)}</div><div class="l">دفعت</div></div>
      <div><div class="n">${nf.format(r.remaining)}</div><div class="l">فاضل</div></div>
      <div><div class="n">${signed(r.net)}</div><div class="l">الصافي</div></div></div>
    <div class="sub mt8">كل دور بستلم فيه: ${egp(r.collect_each)}${r.slots.length ? ` · أدواري: ${r.slots.map((x) => nf.format(x)).join(' و')}` : ' · لسه ماحددتش أدوارك'}</div>
    ${r.note ? `<div class="sub">${esc(r.note)}</div>` : ''}
    <div class="cycs">${rows}</div>
    <div class="f two"><button class="btn alt" id="redit">تعديل</button><button class="btn ghost" id="rdel">مسح</button></div>
    <button class="btn ghost" id="cancelsheet" type="button">اقفلي</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#redit').onclick = () => { closeSheet(); rotationForm(r); };
  s.querySelector('#rdel').onclick = () => { if (!confirm('تمسح الجمعية وكل أدوارها؟')) return; act(async () => { await api('DELETE', `/api/rotations/${r.id}`); closeSheet(); toast('اتمسحت'); render(); }); };
  s.querySelectorAll('[data-cyc]').forEach((b) => { b.onclick = () => act(async () => {
    await api('POST', `/api/rotations/${r.id}/pay`, { cycle: Number(b.dataset.cyc), kind: b.dataset.kind, done: true });
    closeSheet(); toast(b.dataset.kind === 'receive' ? 'اتسجل إنك استلمت' : 'اتسجل إنك دفعت'); render();
  }); });
}
