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
    <div class="sub note3">المكتبة دي جاية مع البرنامج من وصفات منشورة (فتافيت، Cookwala، كتب طبخ) — كل طبق بمصدره ولينكه، ومفيش طبق مكتوب من عندنا. أطباقك انت فوقها وبتتعدل.</div>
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

// اختيار الوجبة: هو بيكتب «فراخ وبطاطس» ويدوس «اقترح لي»، والاقتراحات بتيجي من مكتبة
// البرنامج (٥٤٨ طبق) ومن أطباق البيت. اللي بيختاره بيتحفظ في مربع اليوم، والدوس عليه تاني
// بيفتح الوصفة/الفيديو ويقدر يغيّرها.
function slotSheet(day, slot, d) {
  const meal = (d.days.find((x) => x.day === day) || { meals: {} }).meals[slot];
  const head = `<h2>${esc(d.slots[slot])} · ${esc(day)}</h2>`;
  if (meal) return mealSheet(day, slot, d, meal, head);

  const s = sheet(`<div class="f">${head}
    <input name="q" placeholder="اكتب اسم الأكل أو مكوناته (فراخ وبطاطس)" aria-label="اسم الأكل">
    <button class="btn" id="find">اقترح لي</button>
    <div id="res" class="sub">اكتب وادوس «اقترح لي»: بندوّر في مكتبتك الأول، ولو مش موجودة بندوّر بره.</div>
    <button class="btn ghost" id="freesave">احفظ الاسم زي ما كتبته</button>
    <button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  const box = s.querySelector('#res');
  const btn = s.querySelector('#find');
  const save = async (payload) => { await api('POST', '/api/meals', { day, slot, ...payload }); closeSheet(); toast('اتحفظ'); render(); };
  const saveWeb = async (item) => { await api('POST', '/api/meals/from-web', { day, slot, ...item }); closeSheet(); toast('اتحفظ'); render(); };
  const q = () => String(s.querySelector('[name=q]').value || '').trim();
  // آخر بحث هو اللي بيرسم بس. البحث القديم مابيرسمش ومابيسيبش السبينر شغال لوحده.
  let seq = 0;
  const label = (x, words) => {
    const mins = x.minutes ? ` · ${nf.format(x.minutes)} دقيقة` : '';
    if (x.cov >= 1) return `فيه كل اللي كتبته${mins}`;
    const miss = (x.missing_words || []).join('، ');
    return `فيه ${nf.format(x.covered)} من ${nf.format(words.length)}${miss ? ` · ناقص ${esc(miss)}` : ''}${mins}`;
  };
  const sugLib = (x, words) => `<button class="sug" data-lib="${x.library_id || ''}" data-dish="${x.dish_id || ''}">
    <b>${esc(x.title)}</b><span>${label(x, words)}${x.video ? ' · فيديو' : ''}</span></button>`;
  const sugWeb = (x, words) => `<button class="sug" data-web="${esc(x.web_id)}">
    <b>${esc(x.title)} <span class="pill">من النت</span></b>
    <span>${label(x, words)}${x.video ? ' · فيديو' : ''}</span></button>`;
  const bindRows = (root, items) => root.querySelectorAll('.sug').forEach((b) => { b.onclick = () => act(async () => {
    if (b.dataset.web) {
      const it = items.find((x) => String(x.web_id) === b.dataset.web);
      if (!it) return;
      await saveWeb({ web_id: it.web_id, title: it.title, minutes: it.minutes, url: it.url, video: it.video, ingredients: it.ingredients });
    } else if (b.dataset.lib) await save({ library_id: Number(b.dataset.lib) });
    else await save({ dish_id: Number(b.dataset.dish) });
  }); });
  const find = async () => {
    const term = q();
    const mine = ++seq;
    box.innerHTML = 'بيدوّر…';
    btn.classList.add('busy');
    let r;
    try { r = await api('GET', `/api/meals/find?q=${encodeURIComponent(term)}`); }
    catch (e) { if (mine === seq) { box.innerHTML = esc(e.message); btn.classList.remove('busy'); } return; }
    if (mine !== seq) return;                        // فيه بحث أحدث: النتيجة دي قديمة ومش بنرسمها
    btn.classList.remove('busy');
    if (!term) { box.innerHTML = 'المكتبة فيها أطباق كتير — اكتب مكوّن أو اسم طبق.'; return; }
    if (!r.items.length && !r.need_web) { box.innerHTML = `مفيش حاجة فيها «${esc(term)}» في مكتبتك. جرّب كلمة تانية، أو احفظ الاسم زي ما هو.`; return; }
    box.innerHTML = `${r.items.length ? `<div class="sub">من مكتبتك${r.partial ? ' — مفيش طبق فيه كل اللي كتبته، دي أقرب حاجة' : ''}</div>` : ''}
      ${r.items.map((x) => sugLib(x, r.words)).join('')}`;
    bindRows(box, r.items);
    if (!r.need_web) return;
    const note = document.createElement('div');
    note.className = 'sub mt8';
    note.textContent = 'بدوّر بره المكتبة كمان…';
    box.appendChild(note);
    let w;
    try { w = await api('GET', `/api/meals/web?q=${encodeURIComponent(term)}`); }
    catch { if (mine === seq) note.textContent = 'مش قادر أوصل لوصفات النت دلوقتي.'; return; }
    if (mine !== seq) return;
    if (!w.ok) { note.textContent = w.reason || 'مش قادر أوصل لوصفات النت دلوقتي.'; return; }
    if (!w.items.length) { note.textContent = 'ومفيش برضه في النت حاجة فيها كل اللي كتبته.'; return; }
    note.remove();
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="sub mt8">من النت — مش من مكتبتك، ومكتوب كل واحد مصدره</div>${w.items.map((x) => sugWeb(x, r.words)).join('')}`;
    box.appendChild(wrap);
    bindRows(wrap, w.items);
  };
  btn.onclick = find;
  let typing = null;
  s.querySelector('[name=q]').oninput = (e) => {
    clearTimeout(typing);
    const v = String(e.target.value || '').trim();
    if (v.length < 3) return;
    typing = setTimeout(find, 350);          // وقفة قصيرة: مش طلب لكل حرف
  };
  s.querySelector('#freesave').onclick = () => act(async () => {
    const t = String(s.querySelector('[name=q]').value || '').trim();
    if (!t) { toast('اكتب اسم الأكل الأول'); return; }
    await save({ title: t });
  });
}

// وجبة محفوظة: الوصفة والفيديو، وتغييرها، وشيلها
function mealSheet(day, slot, d, meal, head) {
  const s = sheet(`<div class="f">${head}
    <div class="mealbig"><b>${esc(meal.title)}</b>
      <span>${[meal.minutes ? `${nf.format(meal.minutes)} دقيقة` : '', meal.source || '', meal.video ? 'فيديو' : ''].filter(Boolean).join(' · ')}</span></div>
    ${meal.url ? `<button class="btn" id="recipe">${meal.video ? 'شوف الفيديو' : 'شوف الوصفة'}</button>` : '<div class="sub">الطبق ده مكتوب بالإيد، مفيش وصفة أو فيديو مربوطين بيه.</div>'}
    <button class="btn alt" id="change">غيّر الوجبة</button>
    <button class="btn ghost" id="clearmeal">شيل الوجبة</button>
    <button class="btn ghost" id="cancelsheet" type="button">اقفل</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  const rc = s.querySelector('#recipe');
  if (rc) rc.onclick = () => { window.open(meal.url, '_blank', 'noopener'); };
  s.querySelector('#change').onclick = () => { closeSheet(); slotSheet(day, slot, d); };
  s.querySelector('#clearmeal').onclick = () => act(async () => { await api('DELETE', `/api/meals/${day}/${slot}`); closeSheet(); render(); });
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
