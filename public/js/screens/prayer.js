// مواقيت الصلاة.

import { ICON, act, api, esc, shell, toast, waitLine } from '../core.js';
import { render } from '../router.js';

export async function prayerView() {
  const d = await api('GET', '/api/prayer');
  shell('prayer', `
  <div class="mnav"><a class="link fs14" href="#/today">${ICON.chevron} الرئيسية</a><b>مواقيت الصلاة</b><span class="w52"></span></div>
  <section class="card"><h2>${d.next.day === 'tomorrow' ? 'فجر بكرة' : 'الصلاة الجاية'}</h2>
    <div class="pnext"><span class="who">${d.next.name}</span><span class="at">${d.next.at}</span></div>
    <div class="sub">${waitLine(d.next.in_minutes)} · ${esc(d.city)}</div>
  </section>
  <section class="card"><h2>مواقيت النهارده</h2>
    ${d.list.map((p) => `<div class="row ${p.key === d.next.key ? 'now' : ''}"><div><div class="t">${p.name}</div></div><div><b>${p.at}</b></div></div>`).join('')}
    <div class="row"><div><div class="t">الشروق</div><div class="m">آخر وقت الفجر</div></div><div><b>${d.times.sunrise}</b></div></div>
  </section>
  <section class="card"><h2>التنبيه</h2>
    <label class="switch"><span class="lbl">نبّهني على كل صلاة</span><input type="checkbox" id="pr" ${d.remind ? 'checked' : ''}></label>
    <div class="sub">إشعار على الموبايل وقت كل صلاة، حتى لو البرنامج مقفول.</div>
    <div class="leads"><span class="lbl">قبل الصلاة بـ</span><select id="plead">${[0, 5, 10, 15, 20].map((n) => `<option value="${n}" ${Number(d.lead) === n ? 'selected' : ''}>${n === 0 ? 'وقت الأذان' : n + ' دقيقة'}</option>`).join('')}</select></div>
    <div class="sub mt8">${d.remind ? 'التنبيه شغال.' : 'التنبيه مقفول. المواقيت بتظهر في الرئيسية وفي الشاشة دي على طول، من غير إشعار.'}</div>
  </section>
  <section class="card"><h2>إزاي بتحسب</h2>
    <div class="sub">محسوبة على السيرفر لإسكندرية، وبتشتغل والنت مقطوع.</div>
    <details class="fold"><summary>طريقة الحساب والفرق عن تقويم الهيئة</summary>
      <div class="sub">بطريقة ${esc(d.method)}: الفجر 19.5°، العشاء 17.5°، والعصر على ظل المثل. مافيش أي طلب لموقع بره.</div>
      <div class="sub mt8">بينها وبين تقويم الهيئة دقيقة أو دقيقتين (تلاتة في أقصى حال)، وهي دايمًا بعده مش قبله، وفوق كده وقت بداية كل صلاة متأخّر دقيقة احتياطًا. لو بتتبع أذان مسجد معيّن، خدي وقته منه.</div>
    </details>
  </section>`);
  const pr = document.getElementById('pr');
  pr.onchange = () => act(async () => { await api('PUT', '/api/prefs', { key: 'prayer_remind', value: pr.checked }); toast(pr.checked ? 'التنبيه شغال' : 'التنبيه اتقفل'); render(); });
  document.getElementById('plead').onchange = (e) => act(async () => { await api('PUT', '/api/prefs', { key: 'prayer_lead', value: Number(e.target.value) }); toast('اتحفظ'); render(); });
}

// ---------- السيرفر: أرقام اللابتوب اللي البرنامج نفسه شغال عليه ----------
// كل حاجة هنا من رد واحد بيجي من الـ webhook بتاع بوت n8n على السيرفر. الشاشة بتسأل عنه
// كل ٢٠ ثانية وهي مفتوحة، ولو الرد وقف أو جاله مشكلة بتقول كده بدل ما تعرض رقم قديم كأنه دلوقتي.
