// ورق البيت: المستندات على السيرفر بس، مشفّرة، ومحدش يشوف الخاص غير صاحبه.
//
// الرفع من الموبايل: بنصغّر الصورة على الجهاز نفسه (٢٠٠٠ بكسل، JPEG ٠٫٨٥) وبعدين بنرفعها كبايتات
// مش base64. وبنعمل صورة صغيرة (٣٢٠ بكسل) بترفع معاها كصفحة رقم ٩٩، فالشبكة بتعرض مصغّرات
// من غير ما تنزّل الصور الكبيرة كلها.

import { ICON, act, api, closeSheet, downloadFile, esc, formSheet, nf, sheet, shell, toast } from '../core.js';
import { render } from '../router.js';

const THUMB_POS = 99;
const MAX_PX = 2000;
const THUMB_PX = 320;

// تصغير الصور على الجهاز قبل الرفع: الملف الأصلي مش بيطلع من الموبايل زي ما هو
async function shrink(file, maxPx, quality = 0.85) {
  if (!String(file.type || '').startsWith('image/')) return file;
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { return file; }
  const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
  return blob || file;
}

const kb = (n) => (n > 1024 * 1024 ? `${nf.format(Math.round((n / 1024 / 1024) * 10) / 10)} ميجا` : `${nf.format(Math.round(n / 1024))} كيلو`);
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
// العربي بيفرّق بين يوم ويومين وأيام: «بعد 8 أيام» مش «بعد 8 يوم»
const daysText = (n) => (n === 0 ? 'النهارده' : n === 1 ? 'بكرة' : n === 2 ? 'بعد يومين' : n <= 10 ? `بعد ${nf.format(n)} أيام` : `بعد ${nf.format(n)} يوم`);
const daysTo = (iso) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(todayISO() + 'T00:00:00Z')) / 86400000);

export function docThumb(d) {
  const img = d.files.find((f) => f.position === THUMB_POS);
  if (img) return `<img class="dthumb" src="/api/docs/${d.id}/file/${THUMB_POS}" alt="${esc(d.title)}" loading="lazy">`;
  const first = d.files.find((f) => f.position !== THUMB_POS);
  if (first && String(first.mime).startsWith('image/')) return `<img class="dthumb" src="/api/docs/${d.id}/file/${first.position}" alt="${esc(d.title)}" loading="lazy">`;
  // ملف مش صورة: أيقونة من أيقونات البرنامج نفسها، مش إيموجي (الإيموجي بيطلع مربع فاضي على ناس كتير)
  return `<span class="dthumb dicon" aria-hidden="true">${ICON.docs}</span>`;
}

export function docCard(d) {
  const soon = d.expiry ? daysTo(d.expiry) : null;
  return `<button class="dcard" data-doc="${d.id}">
    ${docThumb(d)}
    <span class="dt">${esc(d.title)}</span>
    <span class="dm">${esc(d.type)}${d.private ? ' · خاص' : ''}</span>
    ${soon != null && soon <= 30 ? `<span class="chip ${soon < 0 ? 'bad' : soon <= 7 ? 'warn' : ''}">${soon < 0 ? 'منتهي' : `بينتهي ${daysText(soon)}`}</span>` : ''}
  </button>`;
}

export async function docsView() {
  const d = await api('GET', '/api/docs');
  if (d.blocked) {
    shell('docs', `
  <div class="mnav"><b>ورق البيت</b><span></span></div>
  <div class="warnbox">${esc(d.blocked.why)}</div>
  <section class="card"><h2>الإصلاح مرة واحدة</h2>
    <pre class="cmd" dir="ltr">${esc(d.blocked.cmd)}</pre>
    <div class="blocksteps">${d.blocked.steps.map((x, i) => `<div class="srvrow"><span class="step">${nf.format(i + 1)}</span><span class="n">${esc(x)}</span></div>`).join('')}</div>
  </section>`);
    return;
  }
  if (!d.configured) {
    shell('docs', `<div class="mnav"><b>ورق البيت</b><span></span></div>
      <div class="warnbox">الخزنة مش متظبطة: مفتاح التشفير مش موجود.</div>
      <section class="card"><h2>التظبيط مرة واحدة</h2>
        ${d.setup.steps.map((s, i) => `<div class="srvrow"><span class="step">${nf.format(i + 1)}</span><span class="n">${esc(s)}</span></div>`).join('')}
        <pre class="cmd mt8" dir="ltr">${esc(d.setup.cmd)}</pre>
      </section>
      <div class="sub note2">من غير المفتاح مفيش مستند بيتخزن: البرنامج مابيخترعش مفتاح، لأن مفتاح عشوائي معناه إن الورق يضيع أول restart.</div>`);
    return;
  }
  const sp = d.space;
  const full = sp && sp.pct >= 80;
  // المفتاح: لو على نفس السيرفر، بنقوله بصراحة مع زرار نسخ. لو في .env، بنطمنه في سطر.
  // الشرح الطويل بيتخبّى تحت سؤال واحد: سطر حالة، وباقي الكلام على الضغط، والجهاز بيفتكر اختياره
  const keyCard = d.key_mode === 'file' ? `<section class="card keycard">
    <h2>مفتاح التشفير</h2>
    <div class="sub">على نفس السيرفر. خدي نسخة في مدير باسوردات.</div>
    <details class="fold" id="keyfold">
      <summary>إيه ده وإزاي أحفظه؟</summary>
      <div class="sub">${esc(d.key_warning || '')}</div>
      <button class="btn alt sm mt10" id="copykey">انسخي المفتاح</button>
      <div class="sub mt8" id="keyout"></div>
    </details>
  </section>` : `<div class="sub note2">مفتاح التشفير في <span class="iso" dir="ltr">.env</span> (بره السيرفر). خدي نسخة منه في مدير باسوردات.</div>`;
  shell('docs', `
  <div class="mnav"><b>ورق البيت</b><span class="mnavend"><span class="sub">${d.documents.length ? `${nf.format(d.documents.length)} مستند · ${kb(d.documents.reduce((s, x) => s + x.size, 0))}` : ''}</span><button class="addbtn" id="adddoc" aria-label="ورق جديد" title="ورق جديد">+</button></span></div>
  ${keyCard}
  ${full ? `<div class="warnbox">مساحة الورق قربت تتملى (${nf.format(sp.pct)}٪ من ${kb(sp.total)}). نزّل نسخة من المهم وامسح اللي مش محتاجه.</div>` : ''}
  <section class="card">
    <input id="dq" placeholder="دوّر بالاسم أو التاج" aria-label="بحث">
    <div class="chips wrap" id="dtypes"><button class="chip on" data-t="">الكل</button>${d.types.map((t) => `<button class="chip" data-t="${esc(t)}">${esc(t)}</button>`).join('')}<button class="chip" id="dexp">بتنتهي قريب</button></div>
  </section>
  <section class="card"><div class="dgrid" id="dgrid">${d.documents.length ? d.documents.map(docCard).join('') : '<div class="empty">لسه مفيش ورق. صوّر الضمان أو الفاتورة وارفعها من هنا.</div>'}</div></section>
  <div class="sub note2">الملفات مشفّرة على السيرفر. ${d.key_mode === 'file' ? 'المفتاح على نفس السيرفر دلوقتي (فوق)، ولو ضاع مفيش طريقة ترجّع المستندات.' : 'المفتاح في <span class="iso" dir="ltr">.env</span> بره الملفات، وخد نسخة منه في مدير باسوردات.'}</div>`);

  let filterType = '';
  let onlyExpiring = false;
  const grid = document.getElementById('dgrid');
  const draw = () => {
    const q = String(document.getElementById('dq').value || '').trim();
    const rows = d.documents.filter((x) => {
      if (filterType && x.type !== filterType) return false;
      if (onlyExpiring && !(x.expiry && daysTo(x.expiry) <= 30)) return false;
      if (!q) return true;
      return x.title.includes(q) || (x.tags || []).some((t) => t.includes(q));
    });
    grid.innerHTML = rows.length ? rows.map(docCard).join('') : '<div class="empty">مفيش حاجة بالفلتر ده</div>';
    wireCards(rows);
  };
  const wireCards = (rows) => grid.querySelectorAll('[data-doc]').forEach((b) => {
    b.onclick = () => docSheet(rows.find((x) => String(x.id) === b.dataset.doc));
  });
  document.getElementById('dq').oninput = draw;
  document.querySelectorAll('#dtypes [data-t]').forEach((b) => { b.onclick = () => { filterType = b.dataset.t; document.querySelectorAll('#dtypes .chip').forEach((x) => x.classList.toggle('on', x === b)); draw(); }; });
  document.getElementById('dexp').onclick = (e) => { onlyExpiring = !onlyExpiring; e.currentTarget.classList.toggle('on', onlyExpiring); draw(); };
  wireCards(d.documents);
  document.getElementById('adddoc').onclick = () => newDocSheet(d);
  const kf = document.getElementById('keyfold');
  if (kf) {
    try { kf.open = localStorage.getItem('mh-docs-keyfold') === '1'; } catch { kf.open = false; }
    kf.ontoggle = () => { try { localStorage.setItem('mh-docs-keyfold', kf.open ? '1' : '0'); } catch { /* private mode */ } };
  }
  const copy = document.getElementById('copykey');
  if (copy) copy.onclick = () => act(async () => {
    const k = await api('GET', '/api/docs/key');
    const out = document.getElementById('keyout');
    let copied = false;
    try { await navigator.clipboard.writeText(k.key); copied = true; } catch { copied = false; }
    if (out) out.innerHTML = `${copied ? 'اتنسخ.' : 'النسخ التلقائي مش شغال هنا، انسخه بإيدك:'}
      <div class="keybox" dir="ltr">${esc(k.key || '')}</div><div class="sub">${esc(k.warning || '')}</div>`;
  });
}

// «ورق جديد»: الأول بنسأله صورة بالموبايل ولا ملف من الجهاز، وبعدين بيانات المستند، وبعدين الرفع
// صفحة صفحة. في التطبيق الاتنين بيفتحوا منتقي أندرويد الحقيقي (الشيل بيعمل onShowFileChooser).
function newDocSheet(meta) {
  const s = sheet(`<div class="f"><h2>ورق جديد</h2>
    <div class="sub">صوّر الورقة بالموبايل، أو اختاري ملف جاهز من الجهاز (صورة أو PDF).</div>
    <button class="btn" id="ndcam">صوّر بالموبايل</button>
    <button class="btn alt" id="ndfile">اختاري من الجهاز</button>
    <button class="btn ghost" id="ndlater" type="button">بعدين</button></div>`);
  s.querySelector('#ndcam').onclick = () => { closeSheet(); pickFiles(meta, { capture: true }); };
  s.querySelector('#ndfile').onclick = () => { closeSheet(); pickFiles(meta); };
  s.querySelector('#ndlater').onclick = closeSheet;
}

// capture=true معناه «افتح الكاميرا»: نفس الـinput، بس بالخاصية اللي الشيل بيقراها
function pickFiles(meta, { capture = false } = {}) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = capture ? 'image/*' : 'image/*,application/pdf';
  if (capture) { input.capture = 'environment'; input.multiple = false; } else input.multiple = true;
  input.onchange = async () => {
    const files = [...input.files];
    if (!files.length) return;
    const big = files.find((f) => f.size > meta.max_bytes);
    if (big) { toast(`«${big.name}» أكبر من 15 ميجا`); return; }
    docMetaSheet(files, meta);
  };
  input.click();
}

function docMetaSheet(files, meta) {
  formSheet({
    title: `ورق جديد (${nf.format(files.length)} ملف)`, submit: 'ارفعي',
    fields: [
      { name: 'title', placeholder: 'اسم المستند (ضمان الغسالة، عقد الشقة…)', required: true, max: 120, wide: true },
      { name: 'type', options: meta.types.map((t) => [t, t]), value: meta.types[0] },
      { name: 'expiry', type: 'date', placeholder: 'بينتهي إمتى؟ (اختياري)' },
      { name: 'tags', placeholder: 'تاجات مفصولة بفاصلة (اختياري)' },
      { name: 'private', options: [['0', 'البيت كله يشوفه'], ['1', 'خاص بيا']], value: '0' },
      { name: 'notes', placeholder: 'ملاحظات (اختياري)' },
    ],
    onSubmit: async (v) => {
      let id = null;
      let i = 0;
      for (const f of files) {
        i += 1;
        const isImage = String(f.type || '').startsWith('image/');
        const body = isImage ? await shrink(f, MAX_PX) : f;
        if (body.size > meta.max_bytes) throw new Error(`«${f.name}» أكبر من 15 ميجا بعد التصغير`);
        const qs = new URLSearchParams();
        if (!id) {
          qs.set('title', v.title); qs.set('type', v.type); qs.set('private', v.private);
          qs.set('mime', body.type || f.type || 'application/octet-stream');
          if (v.expiry) qs.set('expiry', v.expiry);
          if (v.tags) qs.set('tags', v.tags);
          if (v.notes) qs.set('notes', v.notes);
        } else { qs.set('id', String(id)); qs.set('mime', body.type || f.type || 'application/octet-stream'); }
        qs.set('position', String(i));
        const r = await fetch('/api/docs?' + qs.toString(), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body });
        if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || 'الرفع فشل'); }
        const out = await r.json();
        id = out.id;
        // صورة صغيرة للمصغّرات، مشفّرة زي أي صفحة
        if (isImage) {
          const thumb = await shrink(f, THUMB_PX, 0.7);
          const tq = new URLSearchParams({ id: String(id), position: String(THUMB_POS), mime: thumb.type || 'image/jpeg' });
          await fetch('/api/docs?' + tq.toString(), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: thumb }).catch(() => {});
        }
      }
      toast('اترفع، ومحفوظ مشفّر');
    },
  });
}

// العارض: الصفحات واحدة ورا التانية، وPDF بيتفتح من التطبيق نفسه
function docSheet(doc) {
  if (!doc) return;
  const pages = doc.files.filter((f) => f.position !== THUMB_POS).sort((a, b) => a.position - b.position);
  const first = pages[0];
  const isImg = first && String(first.mime).startsWith('image/');
  const soon = doc.expiry ? daysTo(doc.expiry) : null;
  const s = sheet(`<div class="f"><h2>${esc(doc.title)}</h2>
    <div class="sub">${esc(doc.type)}${doc.private ? ' · خاص بيك' : ''} · ${kb(doc.size)}${doc.expiry ? ` · بينتهي ${esc(doc.expiry)}${soon != null ? ` (${soon < 0 ? 'فات' : daysText(soon)})` : ''}` : ''}</div>
    ${doc.tags && doc.tags.length ? `<div class="sub">${doc.tags.map((t) => `<span class="pill">${esc(t)}</span>`).join(' ')}</div>` : ''}
    ${doc.notes ? `<div class="sub">${esc(doc.notes)}</div>` : ''}
    ${isImg ? `<div class="dview" id="dview">${pages.map((p) => `<img src="/api/docs/${doc.id}/file/${p.position}" alt="صفحة ${nf.format(p.position)}" loading="lazy">`).join('')}</div>
      <div class="sub">اضغطي على الصورة تكبّريها وترجّعيها.</div>`
      : `<div class="f two"><a class="btn alt btnlink" href="/api/docs/${doc.id}/file/${first ? first.position : 1}" target="_blank" rel="noopener">افتحي الملف</a>
         <button class="btn ghost" id="dget" type="button" data-url="/api/docs/${doc.id}/file/${first ? first.position : 1}">نزّلي على الموبايل</button></div>`}
    ${doc.links && doc.links.length ? `<div class="sub">مربوط بـ: ${doc.links.map((l) => l.kind === 'bill' ? `فاتورة #${l.ref_id}` : `احتياج #${l.ref_id}`).join(' · ')}</div>` : ''}
    <div class="f two"><button class="btn alt" id="dlink">اربطيه بفاتورة</button><button class="btn ghost" id="ddel">امسحي</button></div>
    <button class="btn ghost" id="cancelsheet" type="button">اقفلي</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  // التنزيل بنفس مسار الملف اللي العارض بيقرا منه، والاسم من عنوان المستند
  const dg = s.querySelector('#dget');
  if (dg) dg.onclick = () => downloadFile(dg.dataset.url, `${doc.title}${String(first ? first.mime : '').startsWith('image/') ? '.jpg' : ''}`);
  const view = s.querySelector('#dview');
  if (view) view.querySelectorAll('img').forEach((img) => { img.onclick = () => img.classList.toggle('zoom'); });
  s.querySelector('#ddel').onclick = () => { if (!confirm('تمسح المستند وكل صفحاته؟')) return; act(async () => { await api('DELETE', `/api/docs/${doc.id}`); closeSheet(); toast('اتمسح'); render(); }); };
  s.querySelector('#dlink').onclick = () => act(async () => {
    const b = await api('GET', '/api/bills');
    const s2 = sheet(`<div class="f"><h2>اربطيه بفاتورة إيه؟</h2>
      ${b.bills.length ? b.bills.map((x) => `<button class="btn alt" data-b="${x.id}">${esc(x.title)} · ${esc(x.period)}</button>`).join('') : '<div class="empty">مفيش فواتير الشهر ده</div>'}
      <button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div>`);
    s2.querySelector('#cancelsheet').onclick = closeSheet;
    s2.querySelectorAll('[data-b]').forEach((btn) => { btn.onclick = () => act(async () => {
      await api('POST', `/api/docs/${doc.id}/link`, { kind: 'bill', ref_id: Number(btn.dataset.b) });
      closeSheet(); toast('اتربط'); render();
    }); });
  });
}
