// الوصفات: من فئة (الارديحي/لحمة/فراخ/سمك) أو من مكونات هو بيكتبها. كل وصفة بتقول مصدرها،
// وبتقول هو عنده كام من كام، والطريقة الكاملة عند المصدر (مفيش تلفيق خطوات).
//
// المكونات بتتكتب بالـEnter (مفيش زرار «ضيف»)، وكل فئة ليها شاشة لوحدها فيها اللي عنده
// وزرار «اقترح عليا» اللي بيرجّع وجبات من مكتبته ووصفات من المصدر على المكونات دي بالظبط.
import { ICON, act, api, closeSheet, esc, nf, sheet, shell, toast } from '../core.js';
import { render } from '../router.js';

const KEY = 'recipes-ingredients';
const MAX_HAVE = 12;

// الاقتراح بيفضل معروض لحد ما المكونات تتغير: أي تغيير بيلغي الاقتراح القديم بدل ما يفضل غلط
let sug = { key: '', data: null };

const chips = (list) => `<div class="chips wrap">${list.map((x) => `<button class="chipx" data-drop="${esc(x)}" type="button">${esc(x)} ${ICON.x}</button>`).join('')}</div>`;

function haveList() {
  try { return JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { return []; }
}
const setHave = (list) => sessionStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_HAVE)));
const dropSug = () => { sug = { key: '', data: null }; };

const ingField = () => '<form class="f" id="ingform"><input name="ing" placeholder="اكتب مكوّن (طماطم، بصل…)" aria-label="مكوّن" autocomplete="off" enterkeyhint="done"></form>';

const haveCard = (have, hint) => `<section class="card">
    <h2>مكونات عندك</h2>
    ${ingField()}
    ${have.length ? chips(have) : `<div class="sub">${esc(hint)}</div>`}
    ${have.length ? '<button class="link fs13 mt8" id="clearings" type="button">امسح الكل</button>' : ''}
  </section>`;

const matchLine = (r) => {
  const m = r.match || { have: 0, total: 0, missing: [] };
  if (!m.total) return '';
  const miss = m.missing.length ? ` · ناقص: ${m.missing.slice(0, 4).map(esc).join('، ')}` : '';
  return `<div class="sub">عندك <b>${nf.format(m.have)}</b> من <b>${nf.format(m.total)}</b>${miss}</div>`;
};

const recipeRow = (r) => `<div class="row flat" data-open="${esc(r.id)}"><div>
      <div class="t">${esc(r.title)}</div>
      <div class="m">${[r.minutes ? `${nf.format(r.minutes)} دقيقة` : '', r.servings ? `${nf.format(r.servings)} أفراد` : '', r.source].filter(Boolean).map(esc).join(' · ')}</div>
      ${matchLine(r)}
    </div><b>${ICON.chevron}</b></div>`;

const dishRow = (x) => `<div class="row flat"><div>
      <div class="t">${esc(x.name)}</div>
      <div class="sub">عندك <b>${nf.format(x.have)}</b> من <b>${nf.format(x.total)}</b>${x.missing.length ? ` · ناقص: ${x.missing.slice(0, 4).map(esc).join('، ')}` : ''}</div>
    </div>${x.missing.length ? '' : '<span class="pill">كله عندك</span>'}</div>`;

// اسم المصدر في السطر: بعض المصادر عناوين كتب طويلة، فبنقصّرها بدل ما تاخد سطرين
const srcLabel = (x) => {
  const t = String(x.source || '');
  return t.length > 24 ? t.slice(0, 22).trim() + '…' : t;
};

// طبق من مكتبة البرنامج: نفس الشكل، ومعاه لينكه (فيديو أو صفحة الوصفة) ومصدره
const libRow = (x) => `<div class="row flat"><div>
      <div class="t">${esc(x.title)}</div>
      <div class="m">${[x.minutes ? `${nf.format(x.minutes)} دقيقة` : '', x.servings ? `${nf.format(x.servings)} أفراد` : '', srcLabel(x)].filter(Boolean).map(esc).join(' · ')}</div>
      <div class="sub">عندك <b>${nf.format(x.have)}</b> من <b>${nf.format(x.total)}</b>${x.missing.length ? ` · ناقص: ${x.missing.slice(0, 4).map(esc).join('، ')}` : ''}</div>
    </div>${x.url && !/^https?:\/\/(www\.)?cookwala\.ai/i.test(x.url)
      ? `<a class="pill gold" href="${esc(x.url)}" target="_blank" rel="noopener">${x.video ? 'فيديو' : 'الوصفة'}</a>`
      : (x.missing.length ? '' : '<span class="pill">كله عندك</span>')}</div>`;

const staleLine = (d) => (d && d.stale && d.at
  ? `<div class="sub note3">الوصفات من ${new Date(d.at).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })} — الباقي مش متاح دلوقتي.</div>` : '');

function wireHave() {
  const form = document.getElementById('ingform');
  if (form) {
    form.onsubmit = (e) => {
      e.preventDefault();
      const v = String(new FormData(e.target).get('ing') || '').trim();
      if (!v) return;
      setHave([...new Set([...haveList(), v])]);
      dropSug();
      render();
    };
  }
  document.querySelectorAll('[data-drop]').forEach((b) => {
    b.onclick = () => { setHave(haveList().filter((x) => x !== b.dataset.drop)); dropSug(); render(); };
  });
  const cl = document.getElementById('clearings');
  if (cl) cl.onclick = () => { setHave([]); dropSug(); render(); };
  document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => recipeSheet(b.dataset.open, haveList()); });
}

// ---------- الشاشة الأولى: مكوناتك + الفئات ----------

export async function recipesView() {
  const have = haveList();
  const cats = (await api('GET', '/api/recipes/categories')).categories;
  const d = have.length ? await api('GET', '/api/recipes?ingredients=' + encodeURIComponent(have.join(','))) : null;

  shell('recipes', `
  <div class="mnav"><b>نطبخ إيه؟</b><span class="sub">${have.length ? 'بمكوناتك' : 'اختار فئة'}</span></div>
  ${haveCard(have, 'اكتب اللي عندك واضغط Enter. مش لازم التهجئة تكون مضبوطة.')}
  <section class="card">
    <h2>فئات</h2>
    <div class="chips wrap">${cats.map((c) => `<a class="chipx" href="#/recipes/cat/${c.id}">${esc(c.label)}</a>`).join('')}</div>
    <div class="sub mt8">دوس على الفئة: تكتب فيها اللي عندك، وبعدها «اقترح عليا».</div>
  </section>
  ${d && d.unavailable ? `<section class="card"><h2>مش متاح دلوقتي</h2><div class="sub">${esc(d.reason || 'المصدر ماردّش.')}</div></section>` : ''}
  ${staleLine(d)}
  ${d && d.items.length ? `<section class="card"><h2>وصفات بمكوناتك (${nf.format(d.items.length)})</h2>
    ${d.items.map(recipeRow).join('')}
  </section>` : ''}
  ${d && !d.items.length && !d.unavailable ? '<section class="card"><div class="empty">مفيش وصفات بالحاجات دي. جرّب تشيل مكوّن.</div></section>' : ''}
  <div class="sub note3">الوصفات من Cookwala (مصدر مفتوح للقراءة). كل وصفة بتيجي بمصدرها وترخيصها ولينك صفحتها.</div>`);

  wireHave();
}

// ---------- شاشة الفئة: اللي عنده + «اقترح عليا» ----------

export async function categoryView(id) {
  const cats = (await api('GET', '/api/recipes/categories')).categories;
  const cat = cats.find((c) => c.id === id) || cats[0];
  const have = haveList();
  const key = have.join('|');
  const shown = sug.key === key && sug.data ? sug.data : null;
  const d = shown ? null : await api('GET', '/api/recipes?category=' + encodeURIComponent(cat.id));

  // أطباقه هو الأول لما تكون موجودة. لو لسه مفيش، مكتبة البرنامج بتطلع الأول
  // ووراها سطر واحد بيقول له إزاي يضيف أطباقه — مش كارت كبير فاضي في وش النتايج.
  const ownCard = shown && shown.dishes.length ? `<section class="card"><h2>أطباقك (${nf.format(shown.dishes.length)})</h2>
        ${shown.dishes.map(dishRow).join('')}
      </section>` : '';
  const libCard = shown && shown.library && shown.library.length ? `<section class="card"><h2>من مكتبة البرنامج (${nf.format(shown.library.length)})</h2>
        ${shown.library.map(libRow).join('')}
        <div class="sub note3">المكتبة دي جاية مع البرنامج من وصفات منشورة (فتافيت، Cookwala، كتب طبخ) — كل طبق مكتوب عليه مصدره ولينكه، ومفيش طبق مكتوب من عندنا.</div>
      </section>` : '';
  const hintCard = shown && !shown.dishes.length ? `<section class="card">
        <div class="sub">مكتبتك انت لسه مفيش فيها طبق بالمكونات دي. تحب تضيف أطباقك؟
          تاب «نطبخ إيه» تحت → كارت «مكتبة الأطباق» → «+ طبق جديد».</div>
        <a class="btn alt sm btnlink mt10" href="#/meals">افتح مكتبة الأطباق</a>
      </section>` : '';

  const results = shown
    ? `<div id="sugbox"></div>${ownCard}${libCard}${hintCard}
      ${shown.recipes.unavailable ? `<section class="card"><h2>وصفات</h2><div class="sub">${esc(shown.recipes.reason || 'المصدر ماردّش.')}</div></section>` : ''}
      ${shown.recipes.items.length ? `<section class="card"><h2>وصفات بمكوناتك (${nf.format(shown.recipes.items.length)})</h2>
        ${shown.recipes.items.map(recipeRow).join('')}
      </section>` : (shown.recipes.unavailable ? '' : '<section class="card"><div class="empty">مفيش وصفة بالمكونات دي عند المصدر. جرّب مكوّن تاني.</div></section>')}
      ${staleLine(shown.recipes)}
      <div class="sub note3">الاقتراح مبني على: ${shown.ingredients.map(esc).join('، ')}</div>`
    : `${d.unavailable ? `<section class="card"><h2>مش متاح دلوقتي</h2><div class="sub">${esc(d.reason || 'المصدر ماردّش.')}</div></section>` : ''}
      ${staleLine(d)}
      ${d.items.length ? `<section class="card"><h2>وصفات ${esc(cat.label)} (${nf.format(d.items.length)})</h2>
        ${d.items.map(recipeRow).join('')}
      </section>` : (d.unavailable ? '' : '<section class="card"><div class="empty">مفيش وصفات في الفئة دي دلوقتي.</div></section>')}`;

  shell('recipes', `
  <div class="mnav"><a class="link" href="#/recipes">${ICON.chevron} نطبخ إيه</a><b>${esc(cat.label)}</b></div>
  ${haveCard(have, 'اكتب اللي عندك في البيت واضغط Enter، وبعدها دوس «اقترح عليا».')}
  <div class="btnbar"><button class="btn" id="suggestbtn" type="button">اقترح عليا</button></div>
  ${results}`);

  wireHave();
  document.getElementById('suggestbtn').onclick = () => act(async () => {
    const hv = haveList();
    if (!hv.length) { toast('اكتب مكوّن واحد على الأقل'); return; }
    const data = await api('GET', '/api/recipes/suggest?ingredients=' + encodeURIComponent(hv.join(',')));
    sug = { key: hv.join('|'), data };
    await render();
    const box = document.getElementById('sugbox');
    // النتايج تبدأ تحت الهيدر بالظبط، مش مستخبية وراه
    if (box) window.scrollTo({ top: box.getBoundingClientRect().top + window.scrollY - 78, behavior: 'smooth' });
  });
}

// ---------- صفحة الوصفة ----------

function recipeSheet(id, have) {
  act(async () => {
    const r = await api('GET', '/api/recipes/' + encodeURIComponent(id));
    const s = sheet(`<div class="f"><h2>${esc(r.title)}</h2>
      <div class="sub">${[r.minutes ? `${nf.format(r.minutes)} دقيقة` : '', r.servings ? `${nf.format(r.servings)} أفراد` : ''].filter(Boolean).map(esc).join(' · ')}</div>
      <h3 class="mt10">المقادير</h3>
      <div>${r.ingredients.map((x) => `<div class="row flat"><div class="t">${esc(x.name)}${x.translated ? '' : ' <span class="pill gold">مش مترجم</span>'}</div><b>${esc(x.amount)}</b></div>`).join('')}</div>
      <h3 class="mt10">الطريقة</h3>
      ${r.has_steps ? `<div>${r.steps.map((x, i) => `<div class="sub">${nf.format(i + 1)}. ${esc(x)}</div>`).join('')}</div>`
        : `<div class="sub">${esc(r.steps_note || 'الطريقة مش منشورة من المصدر.')}</div>`}
      ${r.link ? `<a class="btn alt sm btnlink mt10" href="${esc(r.link)}" target="_blank" rel="noopener">الطريقة الكاملة عند المصدر</a>` : ''}
      <div class="sub mt8">المصدر: ${esc(r.source)}${r.licence ? ` · ${esc(r.licence)}` : ''}</div>
      <button class="btn mt10" id="addmiss">ضيف الناقص للمشتريات</button>
      <button class="btn ghost" id="closesheet" type="button">اقفل</button></div>`);
    s.querySelector('#closesheet').onclick = closeSheet;
    s.querySelector('#addmiss').onclick = () => act(async () => {
      const out = await api('POST', `/api/recipes/${encodeURIComponent(id)}/missing-to-needs`, { have });
      closeSheet();
      toast(out.added.length ? `اتضاف ${nf.format(out.added.length)} للمشتريات` : 'مفيش حاجة ناقصة تتضاف');
      if (out.skipped.length) toast(`${nf.format(out.skipped.length)} مكوّن مش مترجم ماتضافش`);
    });
  });
}
