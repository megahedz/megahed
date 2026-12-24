// نطبخ إيه: خطة أسبوع (فطار/غدا/عشا) من مكتبة أطباق البيت، واقتراح من اللي مش متخطّط،
// وزرار واحد بيحوّل مكونات الأسبوع لمشتريات الشهر.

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
  <div class="mnav"><b>نطبخ إيه</b><span class="sub">${weekLabel}</span></div>
  <div class="mweek">
    <a class="link fs14" href="#/meals" id="wprev">${ICON.chevron} الأسبوع اللي فات</a>
    <a class="link fs14" id="wnext" href="#/meals">الأسبوع الجاي <span class="flip">${ICON.chevron}</span></a>
  </div>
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
function slotSheet(day, slot, d, fr) {
  const meal = (d.days.find((x) => x.day === day) || { meals: {} }).meals[slot];
  const head = `<h2>${esc(d.slots[slot])} · ${esc(dayLabel(day))}</h2>`;
  if (meal) return mealSheet(day, slot, d, meal, head);

  // الاختيارات: كل واحدة باسمها وقسمها والكمية اللي هيعملها. الأول قسم، وتحت القسم قايمته.
  const picks = [];        // [{name, cat, qty, unit}]
  let ready = '';          // طبق أرديحي جاهز من غير بروتين
  const open = new Set();  // الأقسام المفتوحة
  const inFridge = (name) => (fr.items || []).find((x) => x.name === name);
  const defaultUnit = (name) => (inFridge(name) || {}).unit || 'كيلو';

  const s = sheet(`<div class="f">${head}
    <div class="twoway">
      <button class="btn" id="bstock" type="button">من الاستوك</button>
      <button class="btn alt" id="bready" type="button">أرديحي</button>
    </div>
    <div id="bquick"></div>
    <button class="btn ghost sm mt8" id="binstant" type="button">اقترح على طول</button>
    <div class="sub mt8">أو اختار بنفسك من اللي عندك، وحدد هتعمل قد إيه.</div>
    <div id="bpick"></div>
    <div id="bcats"></div>
    <button class="btn" id="bsug">اقترح الوجبة</button>
    <div id="bres"></div>
    <button class="btn ghost" id="bcancel" type="button">إلغاء</button></div>`);
  s.querySelector('#bcancel').onclick = closeSheet;
  const pickBox = s.querySelector('#bpick');
  const catsBox = s.querySelector('#bcats');
  const res = s.querySelector('#bres');
  // قايمة الاستوك وأرديحي بتظهر فوق خالص تحت الزرارين مباشرة — مكانها تحت كان بيخليها بره الشاشة
  const quick = s.querySelector('#bquick');

  const drawPicks = () => {
    if (!picks.length && !ready) { pickBox.innerHTML = ''; return; }
    pickBox.innerHTML = `<div class="sub mt8">هتعمل إيه</div>${picks.map((p, i) => `<div class="pickrow">
      <span class="pn">${esc(p.name)}</span>
      <input class="pq" data-q="${i}" inputmode="decimal" value="${p.qty}">
      <span class="pu">${esc(p.unit)}</span>
      <button class="link red13" data-del="${i}">شيل</button></div>`).join('')}
      ${ready ? `<div class="pickrow"><span class="pn">${esc(ready)}</span><span class="pu">أرديحي</span><button class="link" data-saveready="1">حطها</button><button class="link red13" data-delr="1">شيل</button></div>` : ''}`;
    pickBox.querySelectorAll('[data-q]').forEach((el) => { el.oninput = () => { picks[Number(el.dataset.q)].qty = Number(el.value) || 0; }; });
    pickBox.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { picks.splice(Number(b.dataset.del), 1); drawPicks(); drawCats(); }; });
    const dr = pickBox.querySelector('[data-delr]');
    if (dr) dr.onclick = () => { ready = ''; drawPicks(); drawCats(); };
    const sr = pickBox.querySelector('[data-saveready]');
    if (sr) sr.onclick = () => act(async () => {
      const used = picks.filter((p) => p.qty > 0 && inFridge(p.name)).map((p) => ({ name: p.name, qty: p.qty, unit: p.unit }));
      const r = await api('POST', '/api/meals', { day, slot, title: ready, used });
      closeSheet(); sayUsed(r); render();
    });
  };

  const drawCats = () => {
    catsBox.innerHTML = (fr.categories || []).map((c) => {
      const chosen = picks.filter((p) => p.cat === c.key).map((p) => p.name);
      const isOpen = open.has(c.key);
      return `<div class="bstep"><button class="catrow" data-cat="${c.key}">${esc(c.label)}
          <span class="cnt">${chosen.length ? chosen.join('، ') : `${nf.format((c.options || []).length)}`}</span></button>
        ${isOpen ? `<div class="catlist">${(c.options || []).map((o) => {
          const on = c.key === 'ready' ? ready === o : chosen.includes(o);
          return `<button class="chipx${on ? ' on' : ''}" data-o="${esc(o)}" data-k="${c.key}">${esc(o)}${inFridge(o) ? ` <i>${nf.format(inFridge(o).qty)} ${esc(inFridge(o).unit)}</i>` : ''}</button>`;
        }).join('')}
          <button class="chipx add" data-add="${c.key}">+ ضيف</button></div>` : ''}</div>`;
    }).join('');
    catsBox.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => { const k = b.dataset.cat; if (open.has(k)) open.delete(k); else open.add(k); drawCats(); }; });
    catsBox.querySelectorAll('[data-o]').forEach((b) => { b.onclick = () => {
      const name = b.dataset.o; const k = b.dataset.k;
      if (k === 'ready') { ready = ready === name ? '' : name; drawPicks(); drawCats(); return; }
      const at = picks.findIndex((p) => p.name === name && p.cat === k);
      if (at >= 0) picks.splice(at, 1);
      // الكمية الافتراضية ١ من وحدته (فرخة، كيلو) — هو بيعدّلها لللي هيعمله فعلًا
      else picks.push({ name, cat: k, qty: 1, unit: defaultUnit(name) });
      drawPicks(); drawCats();

    }; });
    catsBox.querySelectorAll('[data-add]').forEach((b) => { b.onclick = () => fridgeForm(null, { ...fr, kind: b.dataset.add }); });
  };
  drawPicks(); drawCats();

  // «من الاستوك»: أصناف التلاجة نفسها، وكل صنف بكمية تزيد/تقل، وبضغطة واحدة يدخل في الوجبة
  const stockItems = () => (fr.items || []);
  const pickOf = (name) => picks.find((z) => z.name === name);
  const stockSheet = () => {
    const items = stockItems();
    if (!items.length) { toast('التلاجة فاضية — ضيف اللي عندك الأول'); return; }
    quick.innerHTML = `<div class="sub mt8">اختار الصنف وحدد الكمية</div>
      <div class="mrlist">${items.map((x) => {
        const p = pickOf(x.name);
        return `<div class="mrrow">
          <button type="button" class="tickbtn${p ? ' on' : ''}" data-sadd="${x.id}" aria-label="اختار">${p ? '✓' : ''}</button>
          <span class="mrname">${esc(x.name)}<span class="mrun">${esc(x.unit || '')}</span></span>
          <span class="mrctl"><button type="button" class="mrbtn" data-sdec="${x.id}">−</button><input class="mrq" data-sq="${x.id}" inputmode="decimal" value="${p ? p.qty : 1}"><button type="button" class="mrbtn" data-sinc="${x.id}">+</button></span>
        </div>`;
      }).join('')}</div>
      <button class="btn mt12" id="sdone" type="button">خلصت</button>`;
    const qOf = (id) => quick.querySelector(`[data-sq="${id}"]`);
    quick.querySelectorAll('[data-sinc]').forEach((b) => { b.onclick = () => { const i = qOf(b.dataset.sinc); i.value = String((Number(i.value) || 0) + 1); }; });
    quick.querySelectorAll('[data-sdec]').forEach((b) => { b.onclick = () => { const i = qOf(b.dataset.sdec); i.value = String(Math.max(0, (Number(i.value) || 0) - 1)); }; });
    quick.querySelectorAll('[data-sadd]').forEach((b) => { b.onclick = () => {
      const item = items.find((z) => String(z.id) === String(b.dataset.sadd));
      if (!item) return;
      const qty = Number(qOf(b.dataset.sadd).value);
      if (!Number.isFinite(qty) || qty <= 0) { toast('الكمية لازم تكون أكبر من صفر'); return; }
      const cat = item.kind === 'carb' ? 'carb' : (item.kind === 'vegetable' ? 'vegetable' : 'protein');
      const at = picks.findIndex((z) => z.name === item.name);
      if (at >= 0) picks[at].qty = qty; else picks.push({ name: item.name, cat, qty, unit: item.unit || 'كيلو' });
      toast(`اتضاف: ${item.name} ${nf.format(qty)} ${item.unit || ''}`.trim());
      drawPicks(); drawCats();
      b.classList.add('on'); b.textContent = '✓';
    }; });
    quick.querySelector('#sdone').onclick = () => { quick.innerHTML = ''; };
  };

  // «أرديحي»: أطباق جاهزة من غير بروتين، اختيار واحد بس
  const readyList = () => {
    const cat = (fr.categories || []).find((z) => z.key === 'ready');
    return (cat && cat.options) || [];
  };
  const readySheet = () => {
    const list = readyList();
    if (!list.length) { toast('مفيش أطباق أرديحي في المكتبة'); return; }
    quick.innerHTML = `<div class="sub mt8">أكل من غير بروتين — اختار واحد</div>
      <div class="catlist open">${list.map((o) => `<button class="chipx${ready === o ? ' on' : ''}" data-rdy="${esc(o)}">${esc(o)}</button>`).join('')}</div>
      <button class="btn ghost mt8" id="rdone" type="button">خلصت</button>`;
    quick.querySelectorAll('[data-rdy]').forEach((b) => { b.onclick = () => {
      ready = b.dataset.rdy;
      quick.querySelectorAll('[data-rdy]').forEach((z) => z.classList.toggle('on', z.dataset.rdy === ready));
      drawPicks(); drawCats();
    }; });
    quick.querySelector('#rdone').onclick = () => { quick.innerHTML = ''; };
  };

  // الزرارين اللي فوق: أي فشل يبان في توست، مش ضغطة صامتة
  s.querySelector('#bstock').onclick = () => {
    try { stockSheet(); } catch (err) { toast('مش قادر أفتح الاستوك: ' + ((err && err.message) || err)); }
  };
  s.querySelector('#bready').onclick = () => {
    try { readySheet(); } catch (err) { toast('مش قادر أفتح أرديحي: ' + ((err && err.message) || err)); }
  };

  const saveLib = async (x) => {
    const used = picks.filter((p) => p.qty > 0 && inFridge(p.name)).map((p) => ({ name: p.name, qty: p.qty, unit: p.unit }));
    const r = await api('POST', '/api/meals', { day, slot, used, ...(x.library_id ? { library_id: x.library_id } : { dish_id: x.dish_id }) });
    closeSheet(); sayUsed(r); render();
  };
  const saveWeb = async (x) => {
    const used = picks.filter((p) => p.qty > 0 && inFridge(p.name)).map((p) => ({ name: p.name, qty: p.qty, unit: p.unit }));
    const r = await api('POST', '/api/meals/from-web', { day, slot, used, web_id: x.web_id, title: x.title, minutes: x.minutes, url: x.url, video: x.video, ingredients: x.ingredients });
    closeSheet(); sayUsed(r); render();
  };
  const sayUsed = (r) => {
    const takes = (r && r.fridge && r.fridge.takes) || [];
    const notes = (r && r.fridge && r.fridge.notes) || [];
    const line = takes.map((t) => `${t.name} ${nf.format(t.take)} ${t.unit}`).join('، ');
    const msg = [line ? `اتحفظ · خصمت ${line}` : 'اتحفظ', ...notes].join(' · ');
    toast(msg.length > 180 ? `${msg.slice(0, 177)}…` : msg);
  };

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
  // groupName: صف من قسم «وجبات كذا لوحدها» — مش لازم يقول «فيه كل اللي اختارته»
  const sugRow = (x, fromWeb, groupName) => `<button class="sug" data-${fromWeb ? 'w' : 'l'}="${esc(String(fromWeb ? x.web_id : (x.library_id || x.dish_id)))}">
    <b>${esc(x.title)}${fromWeb ? ' <span class="pill">من النت</span>' : ''}</b>
    <span>${groupName ? `وجبة ${esc(groupName)}` : (x.cov >= 1 ? 'فيه كل اللي اختارته' : `فيه ${nf.format(x.covered)} من ${nf.format((lastLib && lastLib.core_total) || 0)}`)}${x.minutes ? ` · ${nf.format(x.minutes)} دقيقة` : ''}${x.video ? ' · فيديو' : ''}</span></button>`;

  const drawSug = (lib, web) => {
    lastLib = lib || lastLib; lastWeb = web || lastWeb;
    const L = (lastLib && lastLib.items) || [];
    const W = (lastWeb && lastWeb.items) || [];
    const E = (lastLib && lastLib.each) || [];
    res.innerHTML = `${L.length ? `<div class="sub mt8">${lastLib.partial ? 'مفيش طبق فيه كل اللي اختارته — دي أقرب حاجة' : 'اللي فيه كل اللي اختارته'}</div>${L.map((x) => sugRow(x, false)).join('')}` : ''}
      ${E.map((g) => `<div class="sub mt8">وجبات ${esc(g.name)} لوحدها</div>${g.items.map((x) => sugRow(x, false, g.name)).join('')}`).join('')}
      ${W.length ? '<div class="sub mt8">من النت — مش من مكتبتك</div>' + W.map((x) => sugRow(x, true)).join('') : ''}
      ${!L.length && !W.length && !E.length ? '<div class="sub mt8">مفيش اقتراح على اللي اختارته. جرّب اختيار تاني، أو دوّر من النت.</div>' : ''}`;
    const all = [...L, ...E.flatMap((g) => g.items)];
    res.querySelectorAll('[data-l]').forEach((b) => { b.onclick = () => recipe(all.find((x) => String(x.library_id || x.dish_id) === b.dataset.l), false); });
    res.querySelectorAll('[data-w]').forEach((b) => { b.onclick = () => recipe(W.find((x) => String(x.web_id) === b.dataset.w), true); });
  };
  const askWeb = async () => {
    const note = document.createElement('div');
    note.className = 'sub mt8';
    note.textContent = 'بدوّر بره المكتبة…';
    res.appendChild(note);
    try {
      const w = await api('POST', '/api/meals/build/web', { picks, ready });
      note.remove();
      if (!w.ok) { res.insertAdjacentHTML('beforeend', '<div class="sub mt8">مش قادر أوصل لوصفات النت دلوقتي.</div>'); return; }
      drawSug(lastLib, w);
    } catch { note.textContent = 'مش قادر أوصل لوصفات النت دلوقتي.'; }
  };

  // «اقترح على طول»: زرار واحد — البرنامج بياخد من التلاجة بنفسه ويقترح، و«اقتراح تاني» بيكمّل
  let skip = [];
  let lastUsed = [];
  const showInstant = (it) => {
    res.innerHTML = `<div class="mealbig"><b>${esc(it.title)}${it.origin === 'web' ? ' <span class="pill">من النت</span>' : ''}</b>
        <span>${[it.minutes ? `${nf.format(it.minutes)} دقيقة` : '', it.origin === 'web' ? 'من النت' : (it.source || '')].filter(Boolean).join(' · ')}</span></div>
      <div class="sub">${esc((it.ingredients || []).join('، ') || 'المقادير في الوصفة')}</div>
      ${it.url ? `<a class="btn alt sm" href="${esc(it.url)}" target="_blank" rel="noopener">${it.video ? 'شوف الفيديو' : 'شوف الوصفة'}</a>` : ''}
      <button class="btn" id="bput">حطها في ${esc(d.slots[slot])}</button>
      <button class="btn alt" id="bagain">اقتراح تاني</button>
      ${it.origin === 'web' ? '' : '<button class="btn ghost" id="bweb">مش عاجبني — من النت</button>'}`;
    res.querySelector('#bput').onclick = () => act(async () => {
      const used = lastUsed.filter((u) => inFridge(u.name));
      if (it.origin === 'web') {
        const r = await api('POST', '/api/meals/from-web', { day, slot, used, web_id: it.web_id, title: it.title, minutes: it.minutes, url: it.url, video: it.video, ingredients: it.ingredients });
        closeSheet(); sayUsed(r); render();
      } else {
        const r = await api('POST', '/api/meals', { day, slot, used, ...(it.library_id ? { library_id: it.library_id } : { dish_id: it.dish_id }) });
        closeSheet(); sayUsed(r); render();
      }
    });
    res.querySelector('#bagain').onclick = () => instant();
    const wb = res.querySelector('#bweb');
    if (wb) wb.onclick = () => instantWeb();
  };
  const instant = async () => {
    res.innerHTML = 'بدوّر…';
    try {
      const r = await api('POST', '/api/meals/instant', { skip });
      if (!r.ok) {
        if (r.need_web) { await instantWeb(r.words); return; }
        res.innerHTML = `<div class="sub">${esc(r.reason || 'مفيش اقتراح دلوقتي')}</div>`;
        return;
      }
      lastUsed = r.used || [];
      skip = [...skip, r.item.library_id ? 'l' + r.item.library_id : 'd' + r.item.dish_id];
      showInstant(r.item);
    } catch (e) { res.innerHTML = `مش قادر أجيب اقتراح: ${esc(e.message || String(e))}`; }
  };
  const instantWeb = async (words) => {
    res.innerHTML = 'بدوّر بره المكتبة…';
    try {
      const w = await api('POST', '/api/meals/build/web', words && words.length ? { picks: words.map((n) => ({ name: n, cat: 'other' })) } : { picks });
      if (!w.ok || !w.items.length) { res.innerHTML = '<div class="sub">مفيش اقتراح برضه من النت دلوقتي.</div>'; return; }
      const it = { ...w.items[0], origin: 'web' };
      lastUsed = picks.map((p) => ({ name: p.name, qty: p.qty, unit: p.unit }));
      showInstant(it);
    } catch { res.innerHTML = '<div class="sub">مش قادر أوصل لوصفات النت دلوقتي.</div>'; }
  };
  s.querySelector('#binstant').onclick = () => instant();

  s.querySelector('#bsug').onclick = async () => {
    if (!picks.length && !ready) { toast('اختار حاجة الأول'); return; }
    res.innerHTML = 'بدوّر…';
    try {
      const r = await api('POST', '/api/meals/build', { picks: picks.map((p) => ({ name: p.name, cat: p.cat, qty: p.qty, unit: p.unit })), ready });
      lastLib = r; lastWeb = null;
      drawSug(r, null);
      if (r.need_web) {
        res.insertAdjacentHTML('beforeend', '<button class="btn ghost" id="bweb">مش عاجبني — اقترح من النت</button>');
        const wb = res.querySelector('#bweb');
        if (wb) wb.onclick = () => askWeb();
        if (r.partial || !r.items.length) askWeb();
      }
    } catch (e) {
      res.innerHTML = `مش قادر أجيب اقتراح: ${esc(e.message || String(e))}`;
    }
  };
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
