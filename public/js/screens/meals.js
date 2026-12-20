// نطبخ إيه: خطة أسبوع (فطار/غدا/عشا) من مكتبة أطباق البيت، واقتراح من اللي مش متخطّط،
// وزرار واحد بيحوّل مكونات الأسبوع لمشتريات الشهر.

import { act, api, closeSheet, esc, formSheet, monthName, nf, sheet, shell, toast } from '../core.js';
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
  const fr = await api('GET', '/api/fridge').catch(() => ({ items: [], vegetables: [], carbs: [], units: [] }));
  // التاريخين معزولين، وإلا الترتيب بيتقلب في واجهة من اليمين
  const weekLabel = `من <span class="iso" dir="ltr">${mealDate(d.days[0].day)}</span> لـ <span class="iso" dir="ltr">${mealDate(d.days[6].day)}</span>`;
  shell('meals', `
  <div class="mnav"><b>نطبخ إيه</b><span class="sub">${weekLabel}</span></div>
  <div class="mweek">
    <a class="link fs14" href="#/meals" id="wprev">‹ الأسبوع اللي فات</a>
    <a class="link fs14" id="wnext" href="#/meals">الأسبوع الجاي ›</a>
  </div>
  <section class="card"><h2>عندي إيه في التلاجة</h2>
    ${fr.restock && fr.restock.due ? `<div class="restock"><span>${fr.restock.from ? `استوك ${monthName(fr.restock.month)} — نفس حاجات الشهر اللي فات، عدّل الكميات بس` : `استوك ${monthName(fr.restock.month)} — ابدأ من اللي عندك دلوقتي`}</span>
      <button class="btn sm" id="restock">ابدأ الاستوك</button></div>` : ''}
    ${fr.items.length ? fr.items.map((x) => `<div class="fridge"><span class="fn">${esc(x.name)}</span>
      <span class="fq">${x.qty > 0 ? `${nf.format(x.qty)} ${esc(x.unit)}` : 'خلص'}</span>
      <button class="link fs13" data-fedit="${x.id}">تعديل</button></div>`).join('') : '<div class="empty">لسه مفيش حاجة. ضيف اللي عندك: فراخ ٢ فرخة، لحمة ١ كيلو…</div>'}
    <button class="btn alt sm mt10" id="addfridge">+ ضيف حاجة للتلاجة</button>
  </section>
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
  <div class="sub note2">الاقتراح بيختار طبق مش متخطّط في آخر ٧ أيام. ومفيش أي سحب من مواقع وصفات: المكتبة هي اللي البيت بيكتبه.</div>`);

  const goWeek = (shift) => { location.hash = `#/meals?week=${shiftDays(d.start, shift * 7)}`; };
  document.getElementById('wprev').onclick = (e) => { e.preventDefault(); goWeek(-1); };
  document.getElementById('wnext').onclick = (e) => { e.preventDefault(); goWeek(1); };
  document.getElementById('adddish').onclick = () => dishForm(null, d);
  document.querySelectorAll('[data-editd]').forEach((b) => { b.onclick = () => dishForm(d.dishes.find((x) => String(x.id) === b.dataset.editd), d); });
  document.querySelectorAll('[data-day]').forEach((b) => { b.onclick = () => slotSheet(b.dataset.day, b.dataset.slot, d, fr); });
  const addFridge = () => fridgeForm(null, fr);
  document.getElementById('addfridge').onclick = addFridge;
  const rs = document.getElementById('restock');
  if (rs) rs.onclick = () => restockSheet(fr);
  document.querySelectorAll('[data-fedit]').forEach((b) => { b.onclick = () => fridgeForm(fr.items.find((x) => String(x.id) === b.dataset.fedit), fr); });
  document.getElementById('shop').onclick = () => act(async () => {
    const r = await api('POST', '/api/meals/shopping', { week: d.start });
    toast(r.total ? `اتضاف ${nf.format(r.added)}، و${nf.format(r.skipped)} كان موجود` : 'مفيش مكونات في أطباق الأسبوع ده');
  });
}

const shiftDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// بناء الوجبة: البروتين من التلاجة، والخضار من قايمة كاملة (ممكن أكتر من واحدة)، والطبق الآخر
// (ممكن اتنين). الاقتراح من مكتبته على قد اللي اختاره، والوصفة بتفتح في نفس الشيت.
// لو مش عاجبه، بيقترح من النت — واللي يختاره بيتحفظ في مربع اليوم.
function slotSheet(day, slot, d, fr) {
  const meal = (d.days.find((x) => x.day === day) || { meals: {} }).meals[slot];
  const head = `<h2>${esc(d.slots[slot])} · ${esc(day)}</h2>`;
  if (meal) return mealSheet(day, slot, d, meal, head);

  const pick = { protein: '', vegs: [], carbs: [] };
  const proteins = (fr.items || []).filter((x) => x.kind === 'protein');
  const s = sheet(`<div class="f">${head}
    <div class="sub">اختار من اللي عندك في البيت، وإحنا نقترح.</div>
    <div class="bstep"><b>١. البروتين</b><div id="bp" class="seg chips wrap"></div></div>
    <div class="bstep"><b>٢. الخضار المتاح عندي</b><div id="bv" class="seg chips wrap"></div></div>
    <div class="bstep"><b>٣. الطبق الآخر</b><div id="bc" class="seg chips wrap"></div></div>
    <button class="btn" id="bsug">اقترح الوجبة</button>
    <div id="bres"></div>
    <button class="btn ghost" id="bcancel" type="button">إلغاء</button></div>`);
  s.querySelector('#bcancel').onclick = closeSheet;
  const res = s.querySelector('#bres');

  const drawPick = () => {
    const bp = s.querySelector('#bp');
    const bv = s.querySelector('#bv');
    const bc = s.querySelector('#bc');
    bp.innerHTML = proteins.length
      ? proteins.map((x) => `<button class="chipx${pick.protein === x.name ? ' on' : ''}" data-p="${esc(x.name)}">${esc(x.name)} <i>${nf.format(x.qty)} ${esc(x.unit)}</i></button>`).join('')
      : '<span class="sub">التلاجة فاضية من البروتين. اقفل وضيف اللي عندك فوق.</span>';
    bv.innerHTML = (fr.vegetables || []).map((v) => `<button class="chipx${pick.vegs.includes(v) ? ' on' : ''}" data-v="${esc(v)}">${esc(v)}</button>`).join('');
    bc.innerHTML = (fr.carbs || []).map((c) => `<button class="chipx${pick.carbs.includes(c) ? ' on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    bp.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { pick.protein = pick.protein === b.dataset.p ? '' : b.dataset.p; drawPick(); }; });
    bv.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { const v = b.dataset.v; pick.vegs = pick.vegs.includes(v) ? pick.vegs.filter((x) => x !== v) : [...pick.vegs, v]; drawPick(); }; });
    bc.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { const c = b.dataset.c; pick.carbs = pick.carbs.includes(c) ? pick.carbs.filter((x) => x !== c) : [...pick.carbs, c]; drawPick(); }; });
  };
  drawPick();

  // بعد الحفظ: بنقول من التلاجة اتخصم إيه بالظبط، ولو حاجة مش واضحة بنقولها
  const sayUsed = (r) => {
    const takes = (r && r.fridge && r.fridge.takes) || [];
    const notes = (r && r.fridge && r.fridge.notes) || [];
    const line = takes.map((t) => `${t.name} ${nf.format(t.take)} ${t.unit}`).join('، ');
    const msg = [line ? `اتحفظ · خصمت ${line}` : 'اتحفظ', ...notes].join(' · ');
    toast(msg.length > 180 ? `${msg.slice(0, 177)}…` : msg);
  };
  const saveLib = async (x) => { const r = await api('POST', '/api/meals', { day, slot, ...(x.library_id ? { library_id: x.library_id } : { dish_id: x.dish_id }) }); closeSheet(); sayUsed(r); render(); };
  const saveWeb = async (x) => { const r = await api('POST', '/api/meals/from-web', { day, slot, web_id: x.web_id, title: x.title, minutes: x.minutes, url: x.url, video: x.video, ingredients: x.ingredients }); closeSheet(); sayUsed(r); render(); };

  const recipe = (x, fromWeb) => {
    res.innerHTML = `<div class="mealbig"><b>${esc(x.title)}${fromWeb ? ' <span class="pill">من النت</span>' : ''}</b>
        <span>${[x.minutes ? `${nf.format(x.minutes)} دقيقة` : '', fromWeb ? 'من النت' : (x.source || '')].filter(Boolean).join(' · ')}</span></div>
      <div class="sub">${esc((x.ingredients || []).join('، ') || 'المقادير في الوصفة')}</div>
      ${x.url ? `<a class="btn alt sm" href="${esc(x.url)}" target="_blank" rel="noopener">${x.video ? 'شوف الفيديو' : 'شوف الوصفة'}</a>` : ''}
      <button class="btn" id="bput">حطها في ${esc(d.slots[slot])}</button>
      <button class="btn ghost" id="bback">رجّع الاقتراحات</button>`;
    res.querySelector('#bput').onclick = () => act(async () => { if (fromWeb) await saveWeb(x); else await saveLib(x); });
    res.querySelector('#bback').onclick = () => drawSug(lastLib, lastWeb);
  };

  let lastLib = null; let lastWeb = null;
  const sugRow = (x, fromWeb) => `<button class="sug" data-${fromWeb ? 'w' : 'l'}="${esc(String(fromWeb ? x.web_id : (x.library_id || x.dish_id)))}">
    <b>${esc(x.title)}${fromWeb ? ' <span class="pill">من النت</span>' : ''}</b>
    <span>${x.cov >= 1 ? 'فيه كل اللي اختارته' : `فيه ${nf.format(x.covered)} من ${nf.format(lastLib ? lastLib.words.length : 0)}`}${x.minutes ? ` · ${nf.format(x.minutes)} دقيقة` : ''}${x.video ? ' · فيديو' : ''}</span></button>`;

  const drawSug = (lib, web) => {
    lastLib = lib || lastLib; lastWeb = web || lastWeb;
    const L = (lastLib && lastLib.items) || [];
    const W = (lastWeb && lastWeb.items) || [];
    if (!L.length && !W.length) {
      res.innerHTML = '<div class="sub mt8">مفيش اقتراح على اللي اختارته. جرّب اختيار تاني، أو دوّر من النت.</div>';
    } else {
      res.innerHTML = `${L.length ? `<div class="sub mt8">${lastLib.partial ? 'مفيش طبق فيه كل اللي اختارته — دي أقرب حاجة' : 'من مكتبتك'}</div>${L.map((x) => sugRow(x, false)).join('')}` : ''}
        ${W.length ? '<div class="sub mt8">من النت — مش من مكتبتك</div>' + W.map((x) => sugRow(x, true)).join('') : ''}`;
    }
    res.querySelectorAll('[data-l]').forEach((b) => { b.onclick = () => recipe(L.find((x) => String(x.library_id || x.dish_id) === b.dataset.l), false); });
    res.querySelectorAll('[data-w]').forEach((b) => { b.onclick = () => recipe(W.find((x) => String(x.web_id) === b.dataset.w), true); });
    const webBtn = res.querySelector('#bweb');
    if (webBtn) webBtn.onclick = () => askWeb();
  };
  const askWeb = async () => {
    const note = document.createElement('div');
    note.className = 'sub mt8';
    note.textContent = 'بدوّر بره المكتبة…';
    res.appendChild(note);
    try {
      const w = await api('POST', '/api/meals/build/web', { protein: pick.protein, veg: pick.vegs, carbs: pick.carbs });
      note.remove();
      if (!w.ok) { res.insertAdjacentHTML('beforeend', '<div class="sub mt8">مش قادر أوصل لوصفات النت دلوقتي.</div>'); return; }
      drawSug(lastLib, w);
    } catch { note.textContent = 'مش قادر أوصل لوصفات النت دلوقتي.'; }
  };

  s.querySelector('#bsug').onclick = async () => {
    if (!pick.protein && !pick.vegs.length && !pick.carbs.length) { toast('اختار حاجة الأول'); return; }
    res.innerHTML = 'بدوّر…';
    try {
      const r = await api('POST', '/api/meals/build', { protein: pick.protein, veg: pick.vegs, carbs: pick.carbs });
      lastLib = r; lastWeb = null;
      drawSug(r, null);
      if (r.need_web) {
        res.insertAdjacentHTML('beforeend', '<button class="btn ghost" id="bweb">مش عاجبني — اقترح من النت</button>');
        const wb = res.querySelector('#bweb');
        if (wb) wb.onclick = () => askWeb();
        // مكتبته مافيهاش اللي اختاره: بندوّر بره على طول بدل ما نقول «أقرب حاجة» وخلاص
        if (r.partial || !r.items.length) askWeb();
      }
    } catch (e) {
      res.innerHTML = `مش قادر أجيب اقتراح: ${esc(e.message || String(e))}`;
    }
  };
}

// التلاجة: الاسم والكمية والوحدة، وإضافة/تعديل/حذف
function fridgeForm(item, fr) {
  const fs = formSheet({
    title: item ? 'تعديل حاجة في التلاجة' : 'حاجة جديدة في التلاجة', submit: item ? 'احفظ' : 'ضيف',
    fields: [
      { name: 'name', placeholder: 'الاسم (فراخ، لحمة، بانيه…)', required: true, max: 60, wide: true, value: item ? item.name : '' },
      { name: 'qty', placeholder: 'الكمية', inputmode: 'decimal', value: item ? String(item.qty) : '1' },
      { name: 'unit', options: (fr.units || ['كيلو']).map((u) => [u, u]), value: item ? item.unit : 'كيلو' },
      { name: 'kind', options: [['protein', 'بروتين'], ['veg', 'خضار'], ['other', 'حاجة تانية']], value: item ? item.kind : 'protein' },
    ],
    onSubmit: (v) => api(item ? 'PATCH' : 'POST', item ? `/api/fridge/${item.id}` : '/api/fridge', v),
  });
  if (item) {
    // الحذف من نفس الشيت: زرار تحت خالص
    const box = fs.querySelector('.f') || fs;
    const del = document.createElement('button');
    del.className = 'btn ghost';
    del.type = 'button';
    del.textContent = 'شيلها من التلاجة';
    del.onclick = () => act(async () => { await api('DELETE', `/api/fridge/${item.id}`); closeSheet(); toast('اتشالت'); render(); });
    box.appendChild(del);
  }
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
