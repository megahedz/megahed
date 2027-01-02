// الغدا إيه: الغدا النهاردة فوق (وجبة واحدة، من الاستوك أو أرديحي أو هطبخ أنا)،
// وتحتيه خطة الأسبوع وزرار واحد بيحوّل مكونات الأسبوع لمشتريات الشهر.

import { act, api, closeSheet, emptySection, esc, formSheet, ICON, monthName, nf, sheet, shell, toast } from '../core.js';
import { render } from '../router.js';

const DAY_NAME = ['السبت', 'الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
// الغدا والحلو في نفس الوجبة: عنوان واحد في الداتابيز، وبفاصل ثابت بنعرضه سطرين.
// مفيش عمود جديد ولا تغيير في الجدول.
const SWEET_SEP = ' • ';
export const splitMeal = (title) => {
  const raw = String(title || '');
  const at = raw.indexOf(SWEET_SEP);
  return at < 0 ? { main: raw, sweet: '' } : { main: raw.slice(0, at), sweet: raw.slice(at + SWEET_SEP.length) };
};
const mealDate = (iso) => `${Number(String(iso).slice(8, 10))}/${Number(String(iso).slice(5, 7))}`;
// «السبت 19/12» بدل 2026-12-19 — التاريخ الخام مكانش بيتقرا
const dayLabel = (iso) => {
  const when = new Date(`${iso}T12:00:00`);
  return Number.isNaN(when.getTime()) ? String(iso) : `${DAY_NAME[(when.getDay() + 1) % 7]} ${mealDate(iso)}`;
};

export async function mealsView() {
  const d = await api('GET', '/api/meals');
  const fr = await api('GET', '/api/fridge').catch(() => ({ items: [], vegetables: [], carbs: [], units: [] }));
  shell('meals', `
  <div class="mnav"><b>الغدا إيه</b><span class="sub">النهاردة ${mealDate(d.today)}</span></div>
  ${(() => {
    const at = d.days.findIndex((x) => x.day === d.today);
    const lunch = at >= 0 ? (d.days[at].meals || {}).lunch : null;
    return `<section class="card ghadacard">
      <div class="chead"><h2>الغدا النهاردة</h2><span class="sub">${at >= 0 ? `${DAY_NAME[at]} ${mealDate(d.today)}` : ''}</span></div>
      <button class="ghadabig${lunch ? ' filled' : ''}" id="gtoday" type="button">
        <b>${lunch ? esc(splitMeal(lunch.title).main) : 'لسه مفيش غدا'}</b>
        ${lunch && splitMeal(lunch.title).sweet ? `<b class="sweet">حلو · ${esc(splitMeal(lunch.title).sweet)}</b>` : ''}
        <span>${lunch ? 'دوسي تغيّره' : 'اختاري من الاستوك'}</span>
      </button>
    </section>`;
  })()}
  <section class="card"><h2>عندي إيه في التلاجة</h2>
    ${fr.restock && fr.restock.due ? `<div class="restock"><span>${fr.restock.from ? `استوك ${monthName(fr.restock.month)} — نفس حاجات الشهر اللي فات، عدّل الكميات بس` : `استوك ${monthName(fr.restock.month)} — ابدأ من اللي عندك دلوقتي`}</span>
      <button class="btn sm" id="restock">ابدأ الاستوك</button></div>` : ''}
    ${fr.items.length ? `<div class="fridgegrid">${fr.items.map((x) => `<div class="fridge" data-frow="${x.id}">
      <span class="fn">${esc(x.name)}</span>
      <span class="fq">${x.qty > 0 ? `${nf.format(x.qty)} ${esc(x.unit)}` : 'خلص'}</span>
      <button class="fpen" data-fedit="${x.id}">تعديل</button></div>`).join('')}</div>` : '<div class="empty">لسه مفيش حاجة. ضيفي اللي عندك: فراخ 2 فرخة، لحمة 1 كيلو…</div>'}
    <button class="btn alt sm mt10" id="addfridge">+ ضيفي حاجة للتلاجة</button>
  </section>
  ${d.dishes.length ? `<section class="card"><h2>مكتبة الأطباق (${nf.format(d.dishes.length)})</h2>
    ${d.dishes.map((x) => `<div class="dishrow"><span class="dn">${x.favourite ? ICON.star + ' ' : ''}${esc(x.name)}</span>
      <span class="dm">${x.ingredients.length ? esc(x.ingredients.join('، ')) : 'من غير مكونات'}</span>
      <button class="link fs13" data-editd="${x.id}">تعديل</button></div>`).join('')}
    <button class="btn alt sm mt10" id="adddish">+ طبق جديد</button>
  </section>
  <div class="sub note2">مكتبة الأطباق دي اللي البيت بيكتبه بإيده.</div>`
    : emptySection('مكتبة الأطباق', 'ضيفي أطباق البيت: الاسم والمكونات', '<button class="btn alt sm" id="adddish2">+ طبق جديد</button>')}`);

  const ad = document.getElementById('adddish') || document.getElementById('adddish2'); if (ad) ad.onclick = () => dishForm(null, d);
  document.querySelectorAll('[data-editd]').forEach((b) => { b.onclick = () => dishForm(d.dishes.find((x) => String(x.id) === b.dataset.editd), d); });
  // «الغدا النهاردة»: نفس شيت الغدا، على يوم النهاردة
  const gt = document.getElementById('gtoday');
  if (gt) gt.onclick = () => slotSheet(d.today, 'lunch', d, fr);
  const addFridge = () => fridgeForm(null, fr);
  const addf = document.getElementById('addfridge'); if (addf) addf.onclick = addFridge;
  const rs = document.getElementById('restock');
  // الزرار يتوصّل أول حاجة: أي خطأ في أي سطر تحته كان بيمنع الوصلة ويسيب الزرار ميّت
  if (rs) rs.onclick = () => {
    try { restockSheet(fr); } catch (err) { toast('مش قادر أفتح الاستوك: ' + ((err && err.message) || err)); }
  };
  // استوك الشهر: شيت فيه كل حاجة في التلاجة بكمية تزيد/تقل، والحفظ بيبعت الفرق بس.
  // (الزرار ده كان بينادي دالة مش موجودة أصلاً من ٢٠ ديسمبر، فمكانش بيعمل حاجة.)
  const restockSheet = (data) => {
    const items = (data.items || []).map((x) => ({ ...x, q: Number(x.qty) || 0 }));
    if (!items.length) { toast('مفيش حاجة في التلاجة تتعمل عليها استوك'); return; }
    const rows = items.map((x) => `<div class="mrrow" data-rid="${x.id}">
      <span class="mrname">${esc(x.name)}<span class="mrun">${esc(x.unit || '')}</span></span>
      <span class="mrctl"><button type="button" class="mrbtn" data-rdec="${x.id}">−</button><input class="mrq" data-rq="${x.id}" inputmode="decimal" value="${x.q}"><button type="button" class="mrbtn" data-rinc="${x.id}">+</button></span>
    </div>`).join('');
    const el = sheet(`<h2>استوك الشهر</h2>
      <div class="sub">عدّلي الكميات اللي عندك دلوقتي، والحفظ بيخصم الفرق من الاستوك.</div>
      <div class="mrlist">${rows}</div>
      <button class="btn mt12" id="rsave" type="button">احفظي الاستوك</button>
      <button class="btn ghost mt8" id="rcancel" type="button">اقفلي</button>`);
    el.querySelector('#rcancel').onclick = closeSheet;
    el.querySelectorAll('[data-rinc]').forEach((b) => { b.onclick = () => { const i = el.querySelector(`[data-rq="${b.dataset.rinc}"]`); i.value = String((Number(i.value) || 0) + 1); }; });
    el.querySelectorAll('[data-rdec]').forEach((b) => { b.onclick = () => { const i = el.querySelector(`[data-rq="${b.dataset.rdec}"]`); i.value = String(Math.max(0, (Number(i.value) || 0) - 1)); }; });
    el.querySelector('#rsave').onclick = () => act(async () => {
      let n = 0;
      for (const x of items) {
        const inp = el.querySelector(`[data-rq="${x.id}"]`);
        const q = Number(inp.value);
        if (!Number.isFinite(q) || q === x.q) continue;
        if (q <= 0) { await api('DELETE', `/api/fridge/${x.id}`).catch(() => {}); n++; continue; }
        await api('PATCH', `/api/fridge/${x.id}`, { qty: q }); n++;
      }
      closeSheet();
      toast(n ? `اتظبط ${nf.format(n)} حاجة في الاستوك` : 'مفيش حاجة اتغيّرت');
      render();
    });
  };
  document.querySelectorAll('[data-fedit]').forEach((b) => { b.onclick = () => fridgeForm(fr.items.find((x) => String(x.id) === b.dataset.fedit), fr); });
}

// شيت الوجبة: اختيار مباشر من الاستوك، أو «أرديحي»، أو اقتراح من النت وقت الطلب.
// مفيش مكتبة أطباق محلية: اللي هو بيختاره هو الوجبة، والاقتراح (لو طلبه) من النت بس.
function sayUsed(r) {
  const takes = (r && r.fridge && r.fridge.takes) || [];
  const notes = (r && r.fridge && r.fridge.notes) || [];
  const line = takes.map((t) => `${t.name} ${nf.format(t.take)} ${t.unit}`).join('، ');
  const msg = [line ? `اتحفظ · خصمت ${line}` : 'اتحفظ', ...notes].join(' · ');
  toast(msg.length > 180 ? `${msg.slice(0, 177)}…` : msg);
}

function slotSheet(day, slot, d, fr) {
  const meal = (d.days.find((x) => x.day === day) || { meals: {} }).meals[slot];
  const head = `<h2>${esc(d.slots[slot])} · ${esc(dayLabel(day))}</h2>`;
  if (meal) return mealSheet(day, slot, d, meal, head);

  const picks = [];   // [{name, cat, qty, unit}]
  let ready = '';     // «أرديحي» اختيار واحد مباشر، من غير أي قايمة أطباق
  const stockItems = () => (fr.items || []);
  const inFridge = (name) => stockItems().find((x) => x.name === name);

  const view = sheet(`<div class="f">${head}
    <div class="twoway">
      <button class="btn" id="bstock" type="button">من الاستوك</button>
      <button class="btn alt" id="bready" type="button">أرديحي</button>
    </div>
    <div id="bquick"></div>
    <div class="sub mt8">هطبخ أنا — اسم الطبق</div>
    <input class="mtitle" id="btitle" maxlength="80" placeholder="اكتبي اسم الأكل اللي هتعمله">
    <input class="mtitle" id="bsweet" maxlength="60" placeholder="الحلو (اختياري)">
    <button class="btn" id="bsave" type="button">هطبخ أنا — حطها في ${esc(d.slots[slot])}</button>
    <button class="btn ghost sm mt8" id="bweb" type="button">اقترح من النت</button>
    <div id="bres"></div>
    <button class="btn ghost" id="bcancel" type="button">إلغاء</button></div>`);
  view.querySelector('#bcancel').onclick = closeSheet;
  const quickBox = view.querySelector('#bquick');
  const titleBox = view.querySelector('#btitle');
  const sweetBox = view.querySelector('#bsweet');
  const webBox = view.querySelector('#bres');

  // مفيش قايمة مكونات تحت: الاختيار بيتشال من نفس قايمة الاستوك (الدايرة)، والاسم بيتكتب تحت
  const drawPicks = () => {
    const readyBtn = view.querySelector('#bready');
    readyBtn.classList.toggle('on', !!ready);
    if (!titleBox.dataset.mine) titleBox.value = ready || picks.map((p) => p.name).join('، ');
  };

  // من الاستوك: أصناف التلاجة نفسها، كل صنف بدايرة اختيار وكمية تزيد/تقل أو تتكتب
  const drawStock = () => {
    const items = stockItems();
    if (!items.length) { toast('التلاجة فاضية — ضيفي اللي عندك الأول'); return; }
    quickBox.innerHTML = `<div class="sub mt8">اختاري الصنف وحدد الكمية</div>
      <div class="mrlist">${items.map((x) => {
        const chosen = picks.find((z) => z.name === x.name);
        return `<div class="mrrow">
          <button type="button" class="tickbtn${chosen ? ' on' : ''}" data-sadd="${x.id}" aria-label="اختاري">${chosen ? ICON.check : ''}</button>
          <span class="mrname">${esc(x.name)}<span class="mrun">${esc(x.unit || '')}</span></span>
          <span class="mrctl"><button type="button" class="mrbtn" data-sdec="${x.id}">−</button><input class="mrq" data-sq="${x.id}" inputmode="decimal" value="${chosen ? chosen.qty : 1}"><button type="button" class="mrbtn" data-sinc="${x.id}">+</button></span>
        </div>`;
      }).join('')}</div>
      <button class="btn mt12" id="sdone" type="button">خلصت</button>`;
    const qtyOf = (id) => quickBox.querySelector(`[data-sq="${id}"]`);
    quickBox.querySelectorAll('[data-sinc]').forEach((b) => { b.onclick = () => { const box = qtyOf(b.dataset.sinc); box.value = String((Number(box.value) || 0) + 1); }; });
    quickBox.querySelectorAll('[data-sdec]').forEach((b) => { b.onclick = () => { const box = qtyOf(b.dataset.sdec); box.value = String(Math.max(0, (Number(box.value) || 0) - 1)); }; });
    quickBox.querySelectorAll('[data-sadd]').forEach((b) => { b.onclick = () => {
      const item = items.find((z) => String(z.id) === String(b.dataset.sadd));
      if (!item) return;
      const qty = Number(qtyOf(b.dataset.sadd).value);
      if (!Number.isFinite(qty) || qty <= 0) { toast('الكمية لازم تكون أكبر من صفر'); return; }
      const at = picks.findIndex((z) => z.name === item.name);
      if (at >= 0) picks.splice(at, 1);
      else picks.push({ name: item.name, cat: item.kind || 'protein', qty, unit: item.unit || 'كيلو' });
      drawPicks(); drawStock();
    }; });
    quickBox.querySelector('#sdone').onclick = () => { quickBox.innerHTML = ''; };
  };

  view.querySelector('#bstock').onclick = () => {
    try { drawStock(); } catch (err) { toast('مش قادر أفتح الاستوك: ' + ((err && err.message) || err)); }
  };
  view.querySelector('#bready').onclick = () => {
    ready = ready ? '' : 'أرديحي';
    drawPicks();
    toast(ready ? 'أرديحي — من غير بروتين' : 'اتشال');
  };

  // الاقتراح: من النت وقت الطلب بس. حالة تحميل واضحة، ورسالة لو مفيش نت، ومفيش نسخة محلية احتياطية.
  view.querySelector('#bweb').onclick = async () => {
    const words = picks.map((p) => p.name);
    if (!words.length && !ready) { toast('اختاري من الاستوك أو أرديحي الأول عشان أدوّر بيه'); return; }
    webBox.innerHTML = '<div class="sub mt8" id="bwait">بدوّر في النت…</div>';
    let answer;
    try {
      answer = await api('GET', `/api/meals/web?q=${encodeURIComponent(words.join(' '))}`);
    } catch (err) {
      webBox.innerHTML = '<div class="sub mt8">مفيش نت دلوقتي — جرّبي تاني لما النت يرجع.</div>';
      return;
    }
    if (!answer || answer.ok === false) {
      webBox.innerHTML = `<div class="sub mt8">${esc((answer && answer.reason) || 'مش قادر أوصل لوصفات النت دلوقتي')}</div>`;
      return;
    }
    const items = answer.items || [];
    if (!items.length) { webBox.innerHTML = '<div class="sub mt8">النت مجابش وصفة على اللي اختارته. جرّبي اختيار تاني.</div>'; return; }
    webBox.innerHTML = `<div class="sub mt8">من النت</div>${items.map((it, i) => `<button class="sug" type="button" data-web="${i}">
      <b>${esc(it.title)}</b>
      <span>${[it.minutes ? `${nf.format(it.minutes)} دقيقة` : '', it.video ? 'فيديو' : ''].filter(Boolean).join(' · ') || 'وصفة'}</span></button>`).join('')}`;
    webBox.querySelectorAll('[data-web]').forEach((b) => { b.onclick = () => act(async () => {
      const it = items[Number(b.dataset.web)];
      const used = picks.filter((p) => p.qty > 0 && inFridge(p.name)).map((p) => ({ name: p.name, qty: p.qty, unit: p.unit }));
      const r = await api('POST', '/api/meals/from-web', { day, slot, used, web_id: it.web_id, title: it.title, minutes: it.minutes, url: it.url, video: it.video, ingredients: it.ingredients });
      closeSheet(); sayUsed(r); render();
    }); });
  };

  titleBox.oninput = () => { titleBox.dataset.mine = titleBox.value.trim() ? '1' : ''; };

  view.querySelector('#bsave').onclick = () => act(async () => {
    const used = picks.filter((p) => p.qty > 0 && inFridge(p.name)).map((p) => ({ name: p.name, qty: p.qty, unit: p.unit }));
    const main = String(titleBox.value || '').trim() || ready || picks.map((p) => p.name).join('، ');
    if (!main) { toast('اختاري من الاستوك أو اكتبي اسم الأكل'); return; }
    const sweet = String(sweetBox.value || '').trim();
    const title = sweet ? `${main}${SWEET_SEP}${sweet}` : main;
    const r = await api('POST', '/api/meals', { day, slot, title, used });
    closeSheet(); sayUsed(r); render();
  });
}

// التلاجة: الاسم والكمية والوحدة، وإضافة/تعديل/حذف
function fridgeForm(item, fr) {
  const cats = (fr.categories || []).map((c) => [c.key, c.label]);
  if (!cats.length) cats.push(['protein', 'بروتين']);
  cats.push(['other', 'حاجة تانية']);
  const fs = formSheet({
    title: item ? 'تعديل حاجة في التلاجة' : 'حاجة جديدة في التلاجة', submit: item ? 'احفظي' : 'ضيفي',
    fields: [
      { name: 'name', placeholder: 'الاسم (فراخ، لحمة، بانيه…)', required: true, max: 60, wide: true, value: item ? item.name : '' },
      { name: 'qty', placeholder: 'الكمية', inputmode: 'decimal', value: item ? String(item.qty) : '1' },
      { name: 'unit', options: (fr.units || ['كيلو']).map((u) => [u, u]), value: item ? item.unit : 'كيلو' },
      { name: 'kind', options: cats, value: item ? item.kind : (fr.kind || 'protein') },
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
    <div class="mealbig"><b>${esc(splitMeal(meal.title).main)}</b>
      ${splitMeal(meal.title).sweet ? `<b class="sweet">حلو · ${esc(splitMeal(meal.title).sweet)}</b>` : ''}
      <span>${[meal.minutes ? `${nf.format(meal.minutes)} دقيقة` : '', meal.source || '', meal.video ? 'فيديو' : ''].filter(Boolean).join(' · ')}</span></div>
    ${meal.url ? `<button class="btn" id="recipe">${meal.video ? 'شوفي الفيديو' : 'شوفي الوصفة'}</button>` : '<div class="sub">الطبق ده مكتوب بالإيد، مفيش وصفة أو فيديو مربوطين بيه.</div>'}
    <button class="btn alt" id="change">غيّر الوجبة</button>
    <button class="btn ghost" id="clearmeal">شيل الوجبة</button>
    <button class="btn ghost" id="cancelsheet" type="button">اقفلي</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  const rc = s.querySelector('#recipe');
  if (rc) rc.onclick = () => { window.open(meal.url, '_blank', 'noopener'); };
  s.querySelector('#change').onclick = () => { closeSheet(); slotSheet(day, slot, d); };
  s.querySelector('#clearmeal').onclick = () => act(async () => { await api('DELETE', `/api/meals/${day}/${slot}`); closeSheet(); render(); });
}

function dishForm(dish, d) {
  formSheet({
    title: dish ? 'تعديل الطبق' : 'طبق جديد', submit: dish ? 'احفظي' : 'ضيفي',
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
