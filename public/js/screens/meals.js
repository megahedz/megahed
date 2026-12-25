// الغدا إيه: الغدا النهاردة فوق (وجبة واحدة، من الاستوك أو أرديحي أو هطبخ أنا)،
// وتحتيه خطة الأسبوع وزرار واحد بيحوّل مكونات الأسبوع لمشتريات الشهر.

import { act, api, closeSheet, esc, formSheet, ICON, monthName, nf, sheet, shell, swipePeriod, toast } from '../core.js';
import { render } from '../router.js';

const DAY_NAME = ['السبت', 'الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const mealDate = (iso) => `${Number(String(iso).slice(8, 10))}/${Number(String(iso).slice(5, 7))}`;
// «السبت 19/12» بدل 2026-12-19 — التاريخ الخام مكانش بيتقرا
const dayLabel = (iso) => {
  const when = new Date(`${iso}T12:00:00`);
  return Number.isNaN(when.getTime()) ? String(iso) : `${DAY_NAME[(when.getDay() + 1) % 7]} ${mealDate(iso)}`;
};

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
  <div class="mnav"><b>الغدا إيه</b><span class="sub">${weekLabel}</span></div>
  ${(() => {
    const at = d.days.findIndex((x) => x.day === d.today);
    const lunch = at >= 0 ? (d.days[at].meals || {}).lunch : null;
    return `<section class="card ghadacard">
      <div class="chead"><h2>الغدا النهاردة</h2><span class="sub">${at >= 0 ? `${DAY_NAME[at]} ${mealDate(d.today)}` : ''}</span></div>
      <button class="ghadabig${lunch ? ' filled' : ''}" id="gtoday" type="button">
        <b>${lunch ? esc(lunch.title) : 'لسه مفيش غدا'}</b>
        <span>${lunch ? 'دوس تغيّره' : 'اختار من الاستوك'}</span>
      </button>
    </section>`;
  })()}
  <section class="card"><h2>عندي إيه في التلاجة</h2>
    ${fr.restock && fr.restock.due ? `<div class="restock"><span>${fr.restock.from ? `استوك ${monthName(fr.restock.month)} — نفس حاجات الشهر اللي فات، عدّل الكميات بس` : `استوك ${monthName(fr.restock.month)} — ابدأ من اللي عندك دلوقتي`}</span>
      <button class="btn sm" id="restock">ابدأ الاستوك</button></div>` : ''}
    ${fr.items.length ? `<div class="fridgegrid">${fr.items.map((x) => `<div class="fridge" data-frow="${x.id}">
      <span class="fn">${esc(x.name)}</span>
      <span class="fq">${x.qty > 0 ? `${nf.format(x.qty)} ${esc(x.unit)}` : 'خلص'}</span>
      <button class="fpen" data-fedit="${x.id}" aria-label="تعديل">✎</button></div>`).join('')}</div>` : '<div class="empty">لسه مفيش حاجة. ضيف اللي عندك: فراخ ٢ فرخة، لحمة ١ كيلو…</div>'}
    <button class="btn alt sm mt10" id="addfridge">+ ضيف حاجة للتلاجة</button>
  </section>
  <button class="btn alt" id="shop">ضيف مكونات الأسبوع للمشتريات</button>
  <div class="mweek">
    <a class="link fs14" href="#/meals" id="wprev">${ICON.chevron} الأسبوع اللي فات</a>
    <a class="link fs14" id="wnext" href="#/meals">الأسبوع الجاي <span class="flip">${ICON.chevron}</span></a>
  </div>
  <section class="card"><h2>الأسبوع</h2>
    ${d.days.map((x, i) => `<div class="mday ${x.day === d.today ? 'today' : ''}">
      <div class="mdh">${DAY_NAME[i]} <span class="sub">${mealDate(x.day)}</span></div>
      <div class="mslots">${['breakfast', 'lunch', 'dinner'].map((s) => mealSlot(x.day, s, x.meals[s], d.slots)).join('')}</div>
    </div>`).join('')}
  </section>
  <section class="card"><h2>مكتبة الأطباق (${nf.format(d.dishes.length)})</h2>
    ${d.dishes.length ? d.dishes.map((x) => `<div class="dishrow"><span class="dn">${x.favourite ? ICON.star + ' ' : ''}${esc(x.name)}</span>
      <span class="dm">${x.ingredients.length ? esc(x.ingredients.join('، ')) : 'من غير مكونات'}</span>
      <button class="link fs13" data-editd="${x.id}">تعديل</button></div>`).join('') : '<div class="empty">ضيف أطباق البيت: الاسم والمكونات</div>'}
    <button class="btn alt sm mt10" id="adddish">+ طبق جديد</button>
  </section>
  <div class="sub note2">الاقتراح بيختار طبق مش متخطّط في آخر ٧ أيام. ومفيش أي سحب من مواقع وصفات: المكتبة هي اللي البيت بيكتبه.</div>`);

  const goWeek = (shift) => { location.hash = `#/meals?week=${shiftDays(d.start, shift * 7)}`; };
  swipePeriod(document.querySelector('main'), { prev: () => goWeek(-1), next: () => goWeek(1) });
  const wp = document.getElementById('wprev'), wn = document.getElementById('wnext');
  if (wp) wp.onclick = (e) => { e.preventDefault(); goWeek(-1); };
  if (wn) wn.onclick = (e) => { e.preventDefault(); goWeek(1); };
  const ad = document.getElementById('adddish'); if (ad) ad.onclick = () => dishForm(null, d);
  document.querySelectorAll('[data-editd]').forEach((b) => { b.onclick = () => dishForm(d.dishes.find((x) => String(x.id) === b.dataset.editd), d); });
  document.querySelectorAll('[data-day]').forEach((b) => { b.onclick = () => slotSheet(b.dataset.day, b.dataset.slot, d, fr); });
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
      <div class="sub">عدّل الكميات اللي عندك دلوقتي، والحفظ بيخصم الفرق من الاستوك.</div>
      <div class="mrlist">${rows}</div>
      <button class="btn mt12" id="rsave" type="button">احفظ الاستوك</button>
      <button class="btn ghost mt8" id="rcancel" type="button">اقفل</button>`);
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
  const shopB = document.getElementById('shop'); if (shopB) shopB.onclick = () => act(async () => {
    const r = await api('POST', '/api/meals/shopping', { week: d.start });
    toast(r.total ? `اتضاف ${nf.format(r.added)}، و${nf.format(r.skipped)} كان موجود` : 'مفيش مكونات في أطباق الأسبوع ده');
  });
}

const shiftDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// بناء الوجبة: البروتين من التلاجة، والخضار من قايمة كاملة (ممكن أكتر من واحدة)، والطبق الآخر
// (ممكن اتنين). الاقتراح من مكتبته على قد اللي اختاره، والوصفة بتفتح في نفس الشيت.
// لو مش عاجبه، بيقترح من النت — واللي يختاره بيتحفظ في مربع اليوم.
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
    <input class="mtitle" id="btitle" maxlength="80" placeholder="اكتب اسم الأكل اللي هتعمله">
    <button class="btn" id="bsave" type="button">هطبخ أنا — حطها في ${esc(d.slots[slot])}</button>
    <button class="btn ghost sm mt8" id="bweb" type="button">اقترح من النت</button>
    <div id="bres"></div>
    <button class="btn ghost" id="bcancel" type="button">إلغاء</button></div>`);
  view.querySelector('#bcancel').onclick = closeSheet;
  const quickBox = view.querySelector('#bquick');
  const titleBox = view.querySelector('#btitle');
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
    if (!items.length) { toast('التلاجة فاضية — ضيف اللي عندك الأول'); return; }
    quickBox.innerHTML = `<div class="sub mt8">اختار الصنف وحدد الكمية</div>
      <div class="mrlist">${items.map((x) => {
        const chosen = picks.find((z) => z.name === x.name);
        return `<div class="mrrow">
          <button type="button" class="tickbtn${chosen ? ' on' : ''}" data-sadd="${x.id}" aria-label="اختار">${chosen ? '✓' : ''}</button>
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
    if (!words.length && !ready) { toast('اختار من الاستوك أو أرديحي الأول عشان أدوّر بيه'); return; }
    webBox.innerHTML = '<div class="sub mt8" id="bwait">بدوّر في النت…</div>';
    let answer;
    try {
      answer = await api('GET', `/api/meals/web?q=${encodeURIComponent(words.join(' '))}`);
    } catch (err) {
      webBox.innerHTML = '<div class="sub mt8">مفيش نت دلوقتي — جرّب تاني لما النت يرجع.</div>';
      return;
    }
    if (!answer || answer.ok === false) {
      webBox.innerHTML = `<div class="sub mt8">${esc((answer && answer.reason) || 'مش قادر أوصل لوصفات النت دلوقتي')}</div>`;
      return;
    }
    const items = answer.items || [];
    if (!items.length) { webBox.innerHTML = '<div class="sub mt8">النت مجابش وصفة على اللي اختارته. جرّب اختيار تاني.</div>'; return; }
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
    const title = String(titleBox.value || '').trim() || ready || picks.map((p) => p.name).join('، ');
    if (!title) { toast('اختار من الاستوك أو اكتب اسم الأكل'); return; }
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
    title: item ? 'تعديل حاجة في التلاجة' : 'حاجة جديدة في التلاجة', submit: item ? 'احفظ' : 'ضيف',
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
