// الوصفات: من فئة (الارديحي/لحمة/فراخ/سمك) أو من مكونات هو بيكتبها. كل وصفة بتقول مصدرها،
// وبتقول هو عنده كام من كام، والطريقة الكاملة عند المصدر (مفيش تلفيق خطوات).
import { act, api, closeSheet, esc, nf, sheet, shell, state, toast } from '../core.js';
import { render } from '../router.js';

const KEY = 'recipes-ingredients';

const chips = (list) => `<div class="chips">${list.map((x) => `<button class="chipx" data-drop="${esc(x)}" type="button">${esc(x)} <i>✕</i></button>`).join('')}</div>`;

function haveList() {
  try { return JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { return []; }
}
const setHave = (list) => sessionStorage.setItem(KEY, JSON.stringify(list.slice(0, 12)));

const matchLine = (r) => {
  const m = r.match || { have: 0, total: 0, missing: [] };
  if (!m.total) return '';
  const miss = m.missing.length ? ` · ناقص: ${m.missing.slice(0, 4).map(esc).join('، ')}` : '';
  return `<div class="sub">عندك <b>${nf.format(m.have)}</b> من <b>${nf.format(m.total)}</b>${miss}</div>`;
};

export async function recipesView() {
  const have = haveList();
  const params = new URLSearchParams(location.hash.includes('?') ? location.hash.split('?')[1] : '');
  const cat = params.get('category') || 'beef';
  const q = have.length ? `ingredients=${encodeURIComponent(have.join(','))}` : `category=${encodeURIComponent(cat)}`;
  const d = await api('GET', '/api/recipes?' + q);
  const cats = (await api('GET', '/api/recipes/categories')).categories;
  const stale = d.stale && d.at ? `الأسعار/الوصفات من ${new Date(d.at).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}` : '';

  shell('recipes', `
  <div class="mnav"><b>نطبخ إيه؟</b><span class="sub">${have.length ? 'بمكوناتك' : 'بالفئة'}</span></div>
  <section class="card">
    <h2>مكونات عندك</h2>
    <form class="f" id="ingform"><input name="ing" placeholder="اكتب مكوّن (طماطم، بصل…)" aria-label="مكوّن" autocomplete="off">
      <button class="btn alt" type="submit">ضيف</button></form>
    ${have.length ? chips(have) : '<div class="sub">اكتب اللي عندك، أو اختار فئة تحت. مش لازم التهجئة تكون مضبوطة.</div>'}
    ${have.length ? '<button class="link fs13 mt8" id="clearings">امسح الكل</button>' : ''}
  </section>
  <section class="card">
    <h2>فئات</h2>
    <div class="chips wrap">${cats.map((c) => `<a class="chipx ${!have.length && c.id === cat ? 'on' : ''}" href="#/recipes?category=${c.id}">${esc(c.label)}</a>`).join('')}</div>
  </section>
  ${d.unavailable ? `<section class="card"><h2>مش متاح دلوقتي</h2><div class="sub">${esc(d.reason || 'المصدر ماردّش.')}</div></section>` : ''}
  ${d.stale ? `<div class="sub note3">${esc(stale)} — الباقي مش متاح دلوقتي.</div>` : ''}
  ${d.items.length ? `<section class="card"><h2>وصفات (${nf.format(d.items.length)})</h2>
    ${d.items.map((r) => `<div class="row flat" data-open="${esc(r.id)}"><div>
      <div class="t">${esc(r.title)}</div>
      <div class="m">${[r.minutes ? `${nf.format(r.minutes)} دقيقة` : '', r.servings ? `${nf.format(r.servings)} أفراد` : '', r.source].filter(Boolean).map(esc).join(' · ')}</div>
      ${matchLine(r)}
    </div><b>‹</b></div>`).join('')}
  </section>` : (d.unavailable ? '' : '<section class="card"><div class="empty">مفيش وصفات بالحاجات دي. جرّب تشيل مكوّن أو تغيّر الفئة.</div></section>')}
  <div class="sub note3">الوصفات من Cookwala (مصدر مفتوح للقراءة). كل وصفة بتيجي بمصدرها وترخيصها ولينك صفحتها.</div>`);

  document.getElementById('ingform').onsubmit = (e) => {
    e.preventDefault();
    const v = String(new FormData(e.target).get('ing') || '').trim();
    if (!v) return;
    setHave([...new Set([...haveList(), v])]);
    render();
  };
  document.querySelectorAll('[data-drop]').forEach((b) => { b.onclick = () => { setHave(haveList().filter((x) => x !== b.dataset.drop)); render(); }; });
  const cl = document.getElementById('clearings');
  if (cl) cl.onclick = () => { setHave([]); render(); };
  document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => recipeSheet(b.dataset.open, haveList()); });
}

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
