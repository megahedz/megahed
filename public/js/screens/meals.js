// نطبخ إيه: خطة أسبوع (فطار/غدا/عشا) من مكتبة أطباق البيت، واقتراح من اللي مش متخطّط،
// وزرار واحد بيحوّل مكونات الأسبوع لمشتريات الشهر.

import { act, api, closeSheet, esc, formSheet, nf, sheet, shell, toast } from '../core.js';
import { render } from '../router.js';

const DAY_NAME = ['السبت', 'الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const mealDate = (iso) => `${Number(String(iso).slice(8, 10))}/${Number(String(iso).slice(5, 7))}`;

export function mealSlot(day, slot, meal, slots) {
  return `<button class="mslot ${meal ? 'filled' : ''}" data-day="${day}" data-slot="${slot}">
    <span class="msl">${esc(slots[slot])}</span>
    <span class="msv">${meal ? esc(meal.title) : '—'}</span>
  </button>`;
}

export async function mealsView() {
  const d = await api('GET', '/api/meals');
  // التاريخين معزولين، وإلا الترتيب بيتقلب في واجهة من اليمين
  const weekLabel = `من <span class="iso" dir="ltr">${mealDate(d.days[0].day)}</span> لـ <span class="iso" dir="ltr">${mealDate(d.days[6].day)}</span>`;
  shell('meals', `
  <div class="mnav"><b>نطبخ إيه</b><span class="sub">${weekLabel}</span></div>
  <div class="mweek">
    <a class="link fs14" href="#/meals" id="wprev">‹ الأسبوع اللي فات</a>
    <a class="link fs14" id="wnext" href="#/meals">الأسبوع الجاي ›</a>
  </div>
  <button class="btn alt" id="shop">ضيف مكونات الأسبوع للمشتريات</button>
  <section class="card"><h2>الأسبوع</h2>
    ${d.days.map((x, i) => `<div class="mday ${x.day === d.today ? 'today' : ''}">
      <div class="mdh">${DAY_NAME[i]} <span class="sub">${mealDate(x.day)}</span></div>
      <div class="mslots">${['breakfast', 'lunch', 'dinner'].map((s) => mealSlot(x.day, s, x.meals[s], d.slots)).join('')}</div>
    </div>`).join('')}
  </section>
  <section class="card"><h2>مكتبة الأطباق (${nf.format(d.dishes.length)})</h2>
    ${d.dishes.length ? d.dishes.map((x) => `<div class="dishrow"><span class="dn">${x.favourite ? '★ ' : ''}${esc(x.name)}</span>
      <span class="dm">${x.ingredients.length ? esc(x.ingredients.join('، ')) : 'من غير مكونات'}</span>
      <button class="link fs13" data-editd="${x.id}">تعديل</button></div>`).join('') : '<div class="empty">ضيف أطباق البيت: الاسم والمكونات</div>'}
    <button class="btn alt sm mt10" id="adddish">+ طبق جديد</button>
  </section>
  ${d.library && d.library.length ? `<section class="card"><h2>مكتبة البرنامج (${nf.format(d.library.length)})</h2>
    ${d.library.map((x) => `<div class="dishrow"><span class="dn">${esc(x.title)}</span>
      <span class="dm">${[x.minutes ? `${nf.format(x.minutes)} دقيقة` : '', x.servings ? `${nf.format(x.servings)} أفراد` : '', (x.ingredients || []).slice(0, 4).map(esc).join('، ')].filter(Boolean).join(' · ')}</span>
      ${x.url && !/^https?:\/\/(www\.)?cookwala\.ai/i.test(x.url) ? `<a class="link fs13" href="${esc(x.url)}" target="_blank" rel="noopener">${x.video ? 'فيديو' : 'الوصفة'}</a>` : ''}</div>`).join('')}
    <div class="sub note3">المكتبة دي جاية مع البرنامج من ${esc((d.library[0] && d.library[0].source) || 'Cookwala')} — كل طبق بمصدره ولينكه، ومفيش طبق مكتوب من عندنا. أطباقك انت فوقها وبتتعدل.</div>
  </section>` : ''}
  <div class="sub note2">الاقتراح بيختار طبق مش متخطّط في آخر ٧ أيام. ومفيش أي سحب من مواقع وصفات: المكتبة هي اللي البيت بيكتبه.</div>`);

  const goWeek = (shift) => { location.hash = `#/meals?week=${shiftDays(d.start, shift * 7)}`; };
  document.getElementById('wprev').onclick = (e) => { e.preventDefault(); goWeek(-1); };
  document.getElementById('wnext').onclick = (e) => { e.preventDefault(); goWeek(1); };
  document.getElementById('adddish').onclick = () => dishForm(null, d);
  document.querySelectorAll('[data-editd]').forEach((b) => { b.onclick = () => dishForm(d.dishes.find((x) => String(x.id) === b.dataset.editd), d); });
  document.querySelectorAll('[data-day]').forEach((b) => { b.onclick = () => slotSheet(b.dataset.day, b.dataset.slot, d); });
  document.getElementById('shop').onclick = () => act(async () => {
    const r = await api('POST', '/api/meals/shopping', { week: d.start });
    toast(r.total ? `اتضاف ${nf.format(r.added)}، و${nf.format(r.skipped)} كان موجود` : 'مفيش مكونات في أطباق الأسبوع ده');
  });
}

const shiftDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

function slotSheet(day, slot, d) {
  const meal = (d.days.find((x) => x.day === day) || { meals: {} }).meals[slot];
  const s = sheet(`<div class="f"><h2>${esc(d.slots[slot])} · ${esc(day)}</h2>
    <input name="free" placeholder="اكتب اسم الأكل (أو اختار من المكتبة)" value="${meal && !meal.dish_id ? esc(meal.title) : ''}" aria-label="اسم الأكل">
    <button class="btn" id="freesave">احفظ الاسم</button>
    <button class="btn alt" id="suggest">اقترح لي</button>
    ${d.dishes.length ? `<div class="dpick">${d.dishes.map((x) => `<button class="btn ghost sm" data-dish="${x.id}">${esc(x.name)}</button>`).join('')}</div>` : '<div class="sub">مكتبة الأطباق فاضية.</div>'}
    ${meal ? '<button class="btn ghost" id="clearmeal">شيل الوجبة</button>' : ''}
    <button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#freesave').onclick = () => act(async () => {
    await api('POST', '/api/meals', { day, slot, title: s.querySelector('[name=free]').value });
    closeSheet(); toast('اتحفظ'); render();
  });
  s.querySelector('#suggest').onclick = () => act(async () => {
    const r = await api('GET', `/api/meals/suggest?day=${day}`);
    if (!r.dish) { toast(r.why || 'مفيش اقتراح'); return; }
    await api('POST', '/api/meals', { day, slot, dish_id: r.dish.id });
    closeSheet(); toast(`اقترحت: ${r.dish.name}`); render();
  });
  s.querySelectorAll('[data-dish]').forEach((b) => { b.onclick = () => act(async () => {
    await api('POST', '/api/meals', { day, slot, dish_id: Number(b.dataset.dish) });
    closeSheet(); toast('اتحفظ'); render();
  }); });
  const cl = s.querySelector('#clearmeal');
  if (cl) cl.onclick = () => act(async () => { await api('DELETE', `/api/meals/${day}/${slot}`); closeSheet(); render(); });
}

function dishForm(dish, d) {
  formSheet({
    title: dish ? 'تعديل الطبق' : 'طبق جديد', submit: dish ? 'احفظ' : 'ضيف',
    fields: [
      { name: 'name', placeholder: 'اسم الطبق (كفتة، مسقعة…)', required: true, max: 80, wide: true, value: dish ? dish.name : '' },
      { name: 'ingredients', placeholder: 'المكونات مفصولة بفاصلة (لحمة، بصل، طماطم)', wide: true, value: dish ? dish.ingredients.join('، ') : '' },
      { name: 'notes', placeholder: 'ملاحظات (اختياري)', value: dish ? dish.notes : '' },
      { name: 'favourite', options: [['0', 'عادي'], ['1', 'من المفضلة']], value: dish && dish.favourite ? '1' : '0' },
    ],
    onSubmit: (v) => api(dish ? 'PATCH' : 'POST', dish ? `/api/dishes/${dish.id}` : '/api/dishes', {
      name: v.name, ingredients: v.ingredients, notes: v.notes, favourite: v.favourite === '1',
    }),
  });
}
