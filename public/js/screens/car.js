// العربية: العداد، والحاجات اللي بتتغير (زيت، فلتر، كاوتش…)، والبنزين.
// «الجاي» بيتحسب من آخر مرة اتعملت، وتاريخ الحاجة بالكيلو بيتقدّر من متوسط كيلومترات آخر ٦٠ يوم.

import { act, api, closeSheet, egp, esc, formSheet, menuSheet, nf, rowMore, sheet, shell, toast } from '../core.js';
import { render } from '../router.js';

const num2 = (v) => nf.format(Math.round(Number(v) || 0));
// التاريخ بالعربي: «3 يونيو 2027» أوضح من 03-06-2027 اللي بتتلخبط في واجهة من اليمين
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const dateAr = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${Number(m[3])} ${MONTHS_AR[Number(m[2]) - 1]} ${m[1]}` : String(iso || '');
};

// شريط تقدّم للحاجة: نسبة اللي عدّى من المدة (كيلو أو أيام)، بيتحول لـ«قربت» و«فاتت»
export function carBar(it) {
  let pct = 0;
  if (it.due_km != null && it.last_km != null && it.interval_km) {
    const used = Math.max(0, (it.due_km - it.left_km) - it.last_km);
    pct = Math.min(100, Math.round((used / it.interval_km) * 100));
  } else if (it.interval_months && it.left_days != null) {
    const total = it.interval_months * 30;
    pct = Math.min(100, Math.round(((total - it.left_days) / total) * 100));
  }
  return `<div class="cbar ${it.overdue ? 'bad' : it.soon ? 'warn' : ''}"><i style="width:${Math.max(2, pct)}%"></i></div>`;
}

const leftLine = (it) => {
  const bits = [];
  if (it.left_km != null) bits.push(it.left_km <= 0 ? `فات بـ${num2(-it.left_km)} كم` : `فاضل ${num2(it.left_km)} كم`);
  if (it.due_date) bits.push(`المعاد ${dateAr(it.due_date)}`);
  else if (it.eta_date) bits.push(`متوقع حوالي ${dateAr(it.eta_date)}`);
  return bits.join(' · ');
};

export function carCard(v) {
  return `<section class="card ccard">
    <div class="chead"><h2>${esc(v.name)}</h2><button class="link fs13" data-editv="${v.id}">تعديل</button></div>
    <div class="sub">${v.plate ? esc(v.plate) + ' · ' : ''}العداد <b>${num2(v.km)}</b> كم${v.km_per_day ? ` · بمعدل ${nf.format(v.km_per_day)} كم/يوم` : ''}</div>
    <div class="cbtns"><button class="btn alt sm" data-km="${v.id}">حدّثي العداد</button><button class="btn alt sm" data-fuel="${v.id}">سجّل تعبئة</button><button class="btn alt sm" data-gps="${v.id}">استورد تقرير المتتبع</button></div>
    <div class="citems">
      ${v.items.length ? v.items.map((it) => `<div class="citem ${it.overdue ? 'bad' : it.soon ? 'warn' : ''}">
        <div class="cihead"><span class="cit">${esc(it.title)}</span>
          <span class="chip ${it.overdue ? 'bad' : it.soon ? 'warn' : ''}">${it.overdue ? 'فاتت' : it.soon ? 'قربت' : 'تمام'}</span></div>
        <div class="cisub">${esc(leftLine(it))}</div>
        ${carBar(it)}
        <div class="ciacts"><button class="btn alt sm" data-done="${it.id}">اتعملت</button>${rowMore(it.id, `خيارات ${it.title}`)}</div>
      </div>`).join('') : '<div class="empty">ضيفي حاجة بتتغير: زيت كل 5000 كم، ترخيص كل سنة…</div>'}
    </div>
    <button class="btn alt sm mt8" data-additem="${v.id}">+ حاجة جديدة</button>
    <div class="cfuel">
      ${v.km_per_litre ? `<div class="sub">الاستهلاك <b>${nf.format(v.km_per_litre)}</b> كم/لتر · تكلفة الكيلو <b>${nf.format(v.cost_per_km)}</b> ج</div>` : '<div class="sub">سجّل تعبئتين «فل» على الأقل عشان أحسب الاستهلاك. مش بتخمّن.</div>'}
      ${v.fuel.length ? `<div class="sub">آخر ${nf.format(v.fuel.length)} تعبئة: ${v.fuel.slice(-3).map((f) => `${esc(dateAr(f.day))} · ${nf.format(f.litres)} لتر`).join(' · ')}</div>` : ''}
    </div>
  </section>`;
}

export async function carView() {
  const d = await api('GET', '/api/car');
  shell('car', `
  <div class="mnav"><b>العربية</b><span class="mnavend"><span class="sub">${d.vehicles.length ? `${nf.format(d.vehicles.length)} عربية` : ''}</span><button class="addbtn" id="addcar" aria-label="عربية جديدة" title="عربية جديدة">+</button></span></div>
  ${d.vehicles.length ? d.vehicles.map(carCard).join('') : '<section class="card"><div class="empty">ضيفي عربيتك: الاسم والعداد، وبعدها الحاجات اللي بتتغير والبنزين</div></section>'}
  <div class="sub note2">التنبيه بييجي الساعة 9 صباحًا: قبل الترخيص والتأمين بـ30 و7 ويوم ويومهم، ولما المسافة تقرب من الزيت أو الفلتر (500 كم قبلها).</div>`);
  document.getElementById('addcar').onclick = () => carForm();
  d.vehicles.forEach((v) => {
    const el = document.querySelector(`[data-km="${v.id}"]`);
    if (el) el.onclick = () => kmSheet(v);
    const fu = document.querySelector(`[data-fuel="${v.id}"]`);
    if (fu) fu.onclick = () => fuelSheet(v);
    const gp = document.querySelector(`[data-gps="${v.id}"]`);
    if (gp) gp.onclick = () => gpsSheet(v);
    const ev = document.querySelector(`[data-editv="${v.id}"]`);
    if (ev) ev.onclick = () => carForm(v);
    const ai = document.querySelector(`[data-additem="${v.id}"]`);
    if (ai) ai.onclick = () => itemForm(v, null, d.kinds);
  });
  document.querySelectorAll('[data-done]').forEach((b) => { b.onclick = () => act(async () => { await api('POST', `/api/car/items/${b.dataset.done}/done`, {}); toast('اتسجلت، والحاجة الجاية بدأت من هنا'); render(); }); });
  // زرار واحد لكل حاجة في العربية: تعديل ومسح جوّه منيو صغيرة، والمسح بيسأل الأول
  document.querySelectorAll('[data-menu]').forEach((b) => { b.onclick = async () => {
    const v = d.vehicles.find((x) => x.items.some((i) => String(i.id) === b.dataset.menu));
    const it = v && v.items.find((i) => String(i.id) === b.dataset.menu);
    if (!it) return;
    const pick = await menuSheet(it.title, [['edit', 'تعديل'], ['del', 'مسح', true]]);
    if (pick === 'edit') itemForm(v, it, d.kinds);
    if (pick === 'del') {
      if (!confirm(`تمسح «${it.title}» من العربية؟`)) return;
      act(async () => { await api('DELETE', `/api/car/items/${it.id}`); toast('اتمسحت'); render(); });
    }
  }; });
}


// استيراد تقرير المتتبع: بنرفع الـPDF زي ما هو، والسيرفر بيقراه. لو الشكل مش متوقع،
// بيرفض ويقول المتوقع بالظبط — مفيش تخمين على أعمدة.
function gpsSheet(v) {
  const s = sheet(`<div class="f"><h2>تقرير المتتبع · ${esc(v.name)}</h2>
    <input type="file" id="gpsfile" accept="application/pdf,.pdf" aria-label="ملف التقرير">
    <div class="sub">الملف اللي المتتبع بيطلعه (Trip Report): فيه الفترة والمسافة الكلية. المسافة بتتسجل للفترة دي، ومابتتجمعش مع قرايات العداد لنفس الأيام.</div>
    <button class="btn" id="gpssend">استورد</button>
    <button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#gpssend').onclick = () => act(async () => {
    const f = s.querySelector('#gpsfile').files[0];
    if (!f) throw new Error('اختاري ملف التقرير الأول');
    const qs = new URLSearchParams({ vehicle_id: String(v.id), name: f.name });
    const r = await fetch('/api/car/gps?' + qs.toString(), { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: f });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'الملف مش مقروء');
    closeSheet();
    toast(j.duplicate ? j.message : `اتسجل ${nf.format(j.km)} كم من ${j.from} لـ ${j.to}`);
    if (j.plate_note) toast(j.plate_note);
    render();
  });
}

function carForm(v = null) {
  formSheet({
    title: v ? 'تعديل العربية' : 'عربية جديدة', submit: v ? 'احفظي' : 'ضيفي',
    fields: [
      { name: 'name', placeholder: 'اسم العربية (اللانسر، عربية المدام…)', required: true, max: 60, wide: true, value: v ? v.name : '' },
      { name: 'plate', placeholder: 'النمرة (اختياري)', value: v ? v.plate : '' },
      { name: 'km', placeholder: 'قراية العداد دلوقتي', inputmode: 'numeric', value: v ? v.km : '' },
    ],
    onSubmit: (x) => api(v ? 'PATCH' : 'POST', v ? `/api/car/vehicles/${v.id}` : '/api/car/vehicles', { name: x.name, plate: x.plate, km: x.km }),
  });
}

function kmSheet(v) {
  const s = sheet(`<div class="f"><h2>عداد ${esc(v.name)}</h2>
    <input name="km" inputmode="numeric" value="${v.km}" placeholder="القراية الجديدة" aria-label="العداد">
    <div class="sub">آخر قراية مسجلة: ${num2(v.km)} كم. العداد مابيرجعش لورا.</div>
    <button class="btn" id="kmsave">سجّل</button>
    <button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#kmsave').onclick = () => act(async () => {
    await api('POST', `/api/car/vehicles/${v.id}/km`, { km: s.querySelector('[name=km]').value });
    closeSheet(); toast('اتسجلت'); render();
  });
}

function fuelSheet(v) {
  formSheet({
    title: 'تعبئة بنزين', submit: 'سجّل',
    fields: [
      { name: 'litres', placeholder: 'كام لتر؟', inputmode: 'decimal', required: true },
      { name: 'cost', placeholder: 'اتكلفت كام؟', inputmode: 'decimal' },
      { name: 'km', placeholder: 'قراية العداد', inputmode: 'numeric', value: v.km },
      { name: 'full', options: [['1', 'فل (عشان الحساب)'], ['0', 'مش فل']], value: '1' },
    ],
    onSubmit: (x) => api('POST', `/api/car/vehicles/${v.id}/fuel`, { litres: x.litres, cost: x.cost, km: x.km, full: x.full === '1' }),
  });
}

function itemForm(v, it = null, kinds = ['زيت', 'فلتر', 'كاوتش', 'بطارية', 'فحص', 'ترخيص', 'تأمين', 'أخرى']) {
  formSheet({
    title: it ? 'تعديل الحاجة' : `حاجة جديدة في ${v.name}`, submit: it ? 'احفظي' : 'ضيفي',
    fields: [
      { name: 'kind', options: kinds.map((k) => [k, k]), value: it ? it.kind : kinds[0] },
      { name: 'title', placeholder: 'اسم زيادة لو تحب (زيت موتور)', value: it ? it.title : '' },
      { name: 'interval_km', placeholder: 'كل كام كيلو؟ (اختياري)', inputmode: 'numeric', value: it && it.interval_km ? it.interval_km : '' },
      { name: 'interval_months', placeholder: 'أو كل كام شهر؟ (اختياري)', inputmode: 'numeric', value: it && it.interval_months ? it.interval_months : '' },
      { name: 'last_km', placeholder: 'آخر مرة اتعملت على كام كم؟', inputmode: 'numeric', value: it && it.last_km != null ? it.last_km : v.km },
      { name: 'last_date', type: 'date', value: it && it.last_date ? it.last_date : new Date().toISOString().slice(0, 10) },
    ],
    onSubmit: (x) => api(it ? 'PATCH' : 'POST', it ? `/api/car/items/${it.id}` : `/api/car/vehicles/${v.id}/items`, {
      kind: x.kind, title: x.title, interval_km: x.interval_km, interval_months: x.interval_months, last_km: x.last_km, last_date: x.last_date,
    }),
  });
}
