// التقارير: شهر أو مدى، إجماليات وتصنيفات ومقارنة، وتصدير Excel/CSV.
// الرسوم SVG صغيرة مرسومة هنا، مفيش مكتبة رسم، والخصوصية زي «شهري»: كل واحد بيشوف اللي مسموح له.

import { act, api, egp, esc, monthName, nf, shell, shiftMonth, swipePeriod, toast } from '../core.js';

// أعمدة أفقية للتصنيفات: نسبة كل تصنيف لأكبر واحد
export function catBars(rows) {
  if (!rows.length) return '<div class="empty">مفيش مصروفات في المدى ده</div>';
  const max = Math.max(...rows.map((r) => r.amount), 1);
  return rows.map((r) => `<div class="rbar2"><span class="rl">${esc(r.name)}</span>
    <span class="rt"><i style="width:${Math.max(2, Math.round((r.amount / max) * 100))}%"></i></span>
    <span class="rv">${nf.format(Math.round(r.amount))}</span></div>`).join('');
}

// مقارنة شهر بشهر: عمودين لكل شهر في المدى
export function monthBars(rows) {
  if (rows.length < 2) return '';
  const max = Math.max(...rows.map((r) => r.amount), 1);
  const w = 34, gap = 10, h = 54;
  const bars = rows.map((r, i) => {
    const bh = Math.max(3, Math.round((r.amount / max) * h));
    return `<g><rect x="${i * (w + gap)}" y="${h - bh}" width="${w}" height="${bh}" rx="4"></rect>
      <text x="${i * (w + gap) + w / 2}" y="${h + 12}" text-anchor="middle">${esc(r.month.slice(5))}</text></g>`;
  }).join('');
  return `<svg class="mchart" viewBox="0 0 ${rows.length * (w + gap)} ${h + 18}" width="${rows.length * (w + gap)}" height="${h + 18}" aria-label="المصروف شهر بشهر">${bars}</svg>`;
}

export async function reportsView() {
  const qs = location.hash.includes('?') ? location.hash.split('?')[1] : '';
  const params = new URLSearchParams(qs);
  const month = params.get('month') || '';
  const q = month ? `?month=${month}` : '';
  const d = await api('GET', '/api/reports' + q);
  const prev = d.previous;
  const diff = prev && prev.total ? Math.round(((d.total - prev.total) / prev.total) * 100) : null;
  shell('reports', `
  <div class="mnav"><b>التقارير</b><span class="sub">${esc(monthName(d.range.from.slice(0, 7)))}</span></div>
  <section class="card">
    <input type="month" id="rmonth" value="${esc(d.range.from.slice(0, 7))}" aria-label="الشهر">
    <div class="sub mt8">من ${esc(d.range.from)} لـ ${esc(d.range.to)} · ${nf.format(d.count)} مصروف</div>
  </section>
  <section class="card"><h2>الإجمالي</h2>
    <div class="srvbig">${nf.format(Math.round(d.total))}<small>ج</small></div>
    ${diff != null ? `<div class="sub ${diff > 0 ? 'goldmt4' : ''}">${diff === 0 ? 'زي الشهر اللي فات' : diff > 0 ? `أكتر من ${esc(monthName(prev.month))} بـ${nf.format(Math.abs(diff))}٪` : `أقل من ${esc(monthName(prev.month))} بـ${nf.format(Math.abs(diff))}٪`}</div>` : ''}
    <div class="srvmeta"><div><b>${nf.format(Math.round(d.salary_total))}</b>المرتب</div>
      <div><b>${nf.format(Math.round(d.bills.expected))}</b>فواتير متوقعة</div>
      <div><b>${nf.format(Math.round(d.bills.paid))}</b>اتدفع منها</div></div>
    ${monthBars(d.by_month)}
  </section>
  <section class="card"><h2>بالتصنيف</h2>${catBars(d.by_category)}
    <button class="btn alt sm mt10" id="addcat">+ تصنيف جديد</button>
    <div class="sub mt8">${d.categories.map((c) => esc(c)).join(' · ')}</div>
  </section>
  <section class="card"><h2>لكل واحد</h2>${catBars(d.by_person)}</section>
  <section class="card"><h2>أعلى المصروفات</h2>
    ${d.top.length ? d.top.map((t) => `<div class="row flat"><div><div class="t">${esc(t.note || t.category)}</div>
      <div class="m">${esc(t.date)} · ${esc(t.category)} · ${esc(t.who)}</div></div><b>${egp(t.amount)}</b></div>`).join('') : '<div class="empty">مفيش</div>'}
  </section>
  ${d.needs.length ? `<section class="card"><h2>حاجات البيت اللي اتجابت</h2>
    ${d.needs.map((n) => `<div class="row flat"><div><div class="t">${esc(n.title)}</div><div class="m">${esc(n.day)}${n.who ? ' · ' + esc(n.who) : ''}</div></div><b>${n.amount == null ? '—' : egp(n.amount)}</b></div>`).join('')}
  </section>` : ''}
  ${d.car.length ? d.car.map((c) => `<section class="card"><h2>العربية · ${esc(c.name)}</h2>
    <div class="srvmeta"><div><b>${c.km_driven == null ? '—' : nf.format(c.km_driven)}</b>كيلومتر</div>
      <div><b>${nf.format(c.litres)}</b>لتر بنزين</div>
      <div><b>${egp(c.fuel_cost)}</b>تكلفة البنزين</div></div>
    <div class="row flat"><div><div class="t">العداد</div><div class="m">${c.start_km == null ? 'مفيش قراية أول الفترة' : `من ${nf.format(c.start_km)} لـ ${nf.format(c.end_km)} كم`}</div></div>
      <b>${c.readings.length ? `${nf.format(c.readings.length)} قراية` : '—'}</b></div>
    <div class="row flat"><div><div class="t">الكيلومترات من</div><div class="m">${c.km_source === 'both' ? 'العداد والمتتبع الاتنين بيغطوا الفترة دي — بنحسب من العداد وبس، مش بنجمع' : c.km_source === 'gps' ? 'تقرير المتتبع (مفيش قرايات عداد في الفترة)' : c.km_source === 'odometer' ? 'قرايات العداد' : 'مفيش بيانات في الفترة'}</div></div>
      <b>${c.gps_km ? `${nf.format(c.gps_km)} كم متتبع` : '—'}</b></div>
    <div class="row flat"><div><div class="t">الاستهلاك</div><div class="m">كم لكل لتر</div></div><b>${c.km_per_litre == null ? 'مش معروف' : nf.format(c.km_per_litre)}</b></div>
    <div class="row flat"><div><div class="t">تكلفة الكيلو</div><div class="m">بنزين + صيانة على الكيلومترات</div></div><b>${c.cost_per_km == null ? 'مش معروف' : egp(c.cost_per_km)}</b></div>
    ${c.services.length ? c.services.map((x) => `<div class="row flat"><div><div class="t">${esc(x.title)}</div><div class="m">${esc(x.day)}${x.km == null ? '' : ' · ' + nf.format(x.km) + ' كم'}</div></div><b>${egp(x.cost)}</b></div>`).join('') : '<div class="empty">مفيش صيانة اتسجلت في الفترة دي</div>'}
  </section>`).join('') : ''}
  <section class="card"><h2>تصدير</h2>
    <div class="assave"><a class="btn alt sm btnlink" href="/api/reports/export.xlsx${q}" download>Excel (xlsx)</a>
      <a class="btn alt sm btnlink" href="/api/reports/export.pdf${q}" download>PDF</a>
      <a class="btn alt sm btnlink" href="/api/reports/export.csv${q}" download>CSV</a></div>
    <div class="sub mt8">الإكسل فيه شيتس: ملخص، بالتصنيف، أعلى المصروفات، الفواتير، لكل واحد، وورقة لكل عربية. والـPDF نفس الكلام على ورقة مطبوعة.</div>
  </section>`);

  // سحب: يمين = الشهر اللي فات، شمال = الجاي
  const thisMonth = d.range.from.slice(0, 7);
  const goMonth = (m) => { location.hash = `#/reports?month=${m}`; };
  swipePeriod(document.querySelector('main'), { prev: () => goMonth(shiftMonth(thisMonth, -1)), next: () => goMonth(shiftMonth(thisMonth, 1)) });
  document.getElementById('rmonth').onchange = (e) => { location.hash = `#/reports?month=${e.target.value}`; };
  document.getElementById('addcat').onclick = () => act(async () => {
    const name = prompt('اسم التصنيف الجديد');
    if (!name) return;
    await api('POST', '/api/report-categories', { name });
    toast('اتضاف');
    location.hash = `#/reports${q}`;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}
