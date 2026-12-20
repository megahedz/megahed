// الرئيسية: الصلاة الجاية، النهارده، فلوس البيت، ودلوقتي.

import { $app, ICON, KIND_AR, MENU_SCREENS, OWNER_ONLY, act, api, bindTicks, cairoNow, closeSheet, dayChips, egp, esc, nf, pickedDays, sheet, shell, state, time12, toast, waitLine, wireDays } from '../core.js';
import { render } from '../router.js';

export const KIND_SUB = (r) => (r.kind === 'wird' ? 'ورد' : r.kind === 'quran' ? 'حفظ'
  : r.every_days ? `حاجات البيت · كل ${r.every_days} أيام` : (KIND_AR[r.kind] || 'حاجة'));

// كل اللي بيتعمل النهارده في قايمة واحدة: المواعيد، والورد والحفظ، وحاجات البيت

// اختصارات الرئيسية: مصدرها قائمة القائمة الجانبية نفسها (MENU_SCREENS) عشان مايفترقوش أبدًا.
// الرئيسية نفسها مش محتاجة اختصار، والمالك بس بيشوف شاشاته.
const quickFor = () => MENU_SCREENS
  .filter(([k]) => k !== 'today' && (!OWNER_ONLY.has(k) || state.me.role === 'owner'))
  .slice(0, 8);

export function todayRows(hb) {
  const rows = [];
  for (const x of hb.schedules) {
    rows.push({ k: 'sched', id: x.id, title: x.title, sub: KIND_AR[x.kind] || 'موعد', at: x.start || null, done: !!x.done,
      mine: x.user_id == null || x.user_id === state.me.id });
  }
  for (const r of hb.routines) {
    if (!r.today) continue;
    rows.push({ k: 'routine', id: r.id, title: r.title, sub: KIND_SUB(r), at: r.at || null, done: !!r.done, mine: r.user_id === state.me.id });
  }
  // اللي وقته معروف الأول، وبعده اللي «أي وقت»
  rows.sort((a, b) => (a.at ? 0 : 1) - (b.at ? 0 : 1) || String(a.at || '').localeCompare(String(b.at || '')));
  return rows;
}

export const todayRowHtml = (r) => `<div class="trow ${r.done ? 'done' : ''}">
  <div class="ttime">${r.at ? time12(r.at) : 'أي وقت'}</div>
  <div class="tbody"><div class="tt">${esc(r.title)}</div><div class="tm">${esc(r.sub)}</div></div>
  <button class="tick ${r.done ? 'on' : ''}" data-${r.k === 'sched' ? 'ticksched' : 'tick'}="${r.id}" ${r.mine ? '' : 'disabled'} aria-label="اتعمل">${r.done ? '✓' : ''}</button>
</div>`;

// «دلوقتي»: أربع خلايا صغيرة من /api/live. مصدر وقع يعني «مش متاح»، مش صفر ولا رقم قديم من غير وقته

export function nowCell(id, label, value, sub, { tone = '' } = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = 'ncard' + (id === 'now-gold' ? ' gold' : '') + (tone ? ' ' + tone : '');
  el.innerHTML = `<span class="nl">${esc(label)}</span><b class="nv">${value}</b><span class="ns">${sub}</span>`;
}

export function liveNow(d) {
  const by = Object.fromEntries(((d && d.items) || []).map((i) => [i.key, i]));
  const w = by.weather, f = by.fx, g = by.gold;
  nowCell('now-weather', 'الحرارة · إسكندرية', w && w.ok ? `${nf.format(w.value)}°` : '—',
    w && w.ok ? esc(w.text || '') : 'مش متاح');
  nowCell('now-fx', 'الدولار', f && f.ok ? `${nf.format(f.value)} <small>ج</small>` : '—',
    f && f.ok ? esc(f.text || 'سعر السوق') : 'مش متاح');
  const wash = w && w.ok && w.extra ? w.extra.wash : null;
  nowCell('now-wash', 'الغسيل', wash ? esc(wash.verdict) : '—', wash ? esc(wash.reason) : 'مش متاح',
    { tone: wash ? (wash.rain_at != null || wash.rain_pct >= 40 ? 'no' : wash.rain_pct >= 25 ? 'maybe' : 'yes') : '' });
  const gr = g && g.ok && g.extra ? g.extra.gram21 : null;
  // السعر عالمي محوّل من الأونصة + الدولار، ومش سعر الصاغة — وبنقول آخر تحديث امتى
  const goldAt = gr != null && g.extra.at ? new Date(g.extra.at) : null;
  const goldWhen = goldAt && !Number.isNaN(goldAt.getTime())
    ? `آخر تحديث ${goldAt.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })} · عالمي`
    : 'سعر عالمي محوّل';
  nowCell('now-gold', 'الدهب · عيار 21', gr != null ? `${nf.format(gr)} <small>ج</small>` : '—', gr != null ? goldWhen : 'مش متاح');
  const goldEl = document.getElementById('now-gold');
  if (goldEl) {
    goldEl.title = 'محسوب من الأونصة العالمية × سعر الدولار — مش سعر الصاغة (من غير مصنعية ولا دمغة)';
    // يدوس على الكارت يفتح باقي العيارات (٢٤، ٢٢، ٢١، ١٨) والجنيه الذهب
    if (gr != null) { goldEl.setAttribute('role', 'button'); goldEl.setAttribute('tabindex', '0'); goldEl.onclick = () => goldSheet(g); }
  }
  const cnt = document.getElementById('newscount');
  if (cnt) cnt.textContent = d && d.sections ? `${d.sections} أقسام` : '';
}

// باقي العيارات: نفس السعر العالمي محوّل، وكل عيار بنسبته من الجرام ٢٤
export function goldSheet(g) {
  const x = (g && g.extra) || {};
  const when = x.at && !Number.isNaN(new Date(x.at).getTime())
    ? new Date(x.at).toLocaleString('ar-EG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '';
  const row = (label, val) => (val == null ? '' : `<div class="row flat"><div class="t">${esc(label)}</div><b>${nf.format(val)} <small>ج</small></b></div>`);
  sheet(`<div class="f"><h2>الدهب النهارده</h2>
    <div class="sub">${when ? `آخر تحديث ${esc(when)}` : 'سعر عالمي محوّل'}</div>
    <div class="mt10">
      ${row('جرام 24', x.gram24)}
      ${row('جرام 22', x.gram22)}
      ${row('جرام 21', x.gram21)}
      ${row('جرام 18', x.gram18)}
      ${row('الجنيه الذهب (٨ جرام عيار ٢١)', x.pound)}
    </div>
    <h3 class="mt10">الأونصة والدولار</h3>
    <div>
      ${x.ounce_usd != null ? `<div class="row flat"><div class="t">الأونصة بالدولار</div><b>$${nf.format(x.ounce_usd)}</b></div>` : ''}
      ${x.ounce_egp != null ? `<div class="row flat"><div class="t">الأونصة بالجنيه</div><b>${nf.format(x.ounce_egp)} <small>ج</small></b></div>` : ''}
      ${x.usd_egp != null ? `<div class="row flat"><div class="t">الدولار</div><b>${esc(String(x.usd_egp))} <small>ج</small></b></div>` : ''}
    </div>
    <div class="sub mt10">سعر عالمي محوّل من الأونصة × سعر الدولار — <b>مش سعر الصاغة</b>: مفيش مصنعية ولا دمغة ولا فرق محلات.
    لو هتشتري، سعر المحل بيزيد عن كده.</div>
    <button class="btn alt mt10" id="goldclose">اقفل</button></div>`);
  const b = document.getElementById('goldclose');
  if (b) b.onclick = closeSheet;
}

export async function loadLive() {
  try { liveNow(await api('GET', '/api/live')); } catch { liveNow(null); }
}

// ورد أو حفظ جديد — نفس الشيت اللي الزائد في البار بيفتحه

export function routineSheet() {
  const s = sheet(`<form id="sheetform" class="f"><h2>ورد أو حفظ جديد</h2>
    <input name="title" placeholder="اسم الحاجة" required maxlength="120">
    <input name="detail" placeholder="تفاصيل (اختياري)" maxlength="200">
    <div class="f two"><select name="kind"><option value="quran">حفظ</option><option value="medication">دوا</option><option value="other">تاني</option></select><input name="at" type="time" value="19:00"></div>
    <div class="f two"><select name="repeat"><option value="days">أيام معينة في الأسبوع</option><option value="every">كل كام يوم</option></select><input name="every" type="number" min="1" max="365" inputmode="numeric" placeholder="كل كام يوم؟"></div>
    <div id="daybox">${dayChips()}</div>
    <label class="switch"><span class="lbl">خاص بيك<span class="hint">محدش يشوفه غيرك</span></span><input type="checkbox" name="private"></label>
    <div class="f two"><button class="btn" type="submit">إضافة</button><button class="btn ghost" type="button" id="cancelsheet">إلغاء</button></div></form>`);
  wireDays(s);
  const rep = s.querySelector('select[name=repeat]');
  rep.onchange = () => { const ev = rep.value === 'every'; s.querySelector('#daybox').style.display = ev ? 'none' : ''; s.querySelector('input[name=every]').required = ev; };
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#sheetform').onsubmit = (e) => {
    e.preventDefault(); const f = new FormData(s.querySelector('#sheetform'));
    const every = f.get('repeat') === 'every' ? Number(f.get('every') || 0) || null : null;
    if (f.get('repeat') === 'every' && !every) { toast('اكتب كل كام يوم'); return; }
    act(async () => {
      await api('POST', '/api/routines', { kind: f.get('kind'), title: f.get('title'), detail: f.get('detail'), days: every ? [] : pickedDays(s.querySelector('#sheetform')), every_days: every, at: f.get('at') || null, private: f.get('private') === 'on' });
      closeSheet(); toast('اتحفظ'); render();
    });
  };
}

export async function todayView() {
  const t = await api('GET', '/api/today'); const h = t.household; const hb = t.habits;
  state.unread = Number(t.unread || 0); state.month = t.month;
  // اللي وقته عدّى النهارده بيتعرض في الإعدادات تحت التنبيهات، مش على الرئيسية
  const due = await api('GET', '/api/reminders/due').catch(() => ({ items: [], missed: [] }));
  state.missed = due.missed || [];
  const read = (() => { try { return JSON.parse(localStorage.getItem(`mh-adhkar-${state.me.id}-${cairoNow()}`) || '{}'); } catch { return {}; } })();
  const pr = t.prayer; const cur = hb.adhkar;
  const rows = todayRows(hb);
  // نصيب اليوم ده هو اللي بلونه المليان؛ التاني بيبان لما تدوس عليه
  const adh = (part) => `<a class="hact ${part === cur ? 'solid' : 'ghost'} ${read[part] ? 'done' : ''}" href="#/adhkar?part=${part}">${read[part] ? '✓ ' : ''}${part === 'morning' ? 'أذكار الصباح' : 'أذكار المساء'}</a>`;
  shell('today', `
  <section class="hero">
    <div class="hrow">
      <div class="hbig"><span class="hk">${pr.next.day === 'tomorrow' ? 'فجر بكرة' : pr.next.name}</span><b>${time12(pr.next.at).replace(' ', ' <small>')}</small></b></div>
      <div class="hpill">${waitLine(pr.next.in_minutes)}</div>
    </div>
    <div class="pchips">${pr.list.map((p) => `<a class="pchip ${pr.next.day === 'today' && p.key === pr.next.key ? 'on' : ''}" href="#/prayer"><span>${p.name}</span><b>${time12(p.at)}</b></a>`).join('')}</div>
    <div class="hbtns">${adh('evening')}${adh('morning')}</div>
  </section>

  <section class="card tcard">
    <div class="chead"><h2>النهارده</h2><a class="link" href="#/habits">كل المواعيد ‹</a></div>
    ${rows.length ? rows.map(todayRowHtml).join('') : '<div class="empty">مفيش حاجة النهارده</div>'}
  </section>

  ${(t.bills || []).length ? `<section class="card billcard">
    <div class="chead"><h2>فواتير مستنية</h2><a class="link" href="#/bills">الفواتير ‹</a></div>
    ${t.bills.map((b) => `<a class="brow2" href="#/bills"><span class="dot ${b.late ? 'bad' : 'warn'}"></span>
      <span class="bn">${esc(b.title)}</span>
      <span class="bs">${b.late ? `فات معادها (${esc(b.due_date.slice(8))})` : b.days === 0 ? 'معادها النهارده' : b.days === 1 ? 'بكرة' : `بعد ${nf.format(b.days)} أيام`}</span>
      ${b.amount == null ? '' : `<span class="bv">${egp(b.amount)}</span>`}</a>`).join('')}
  </section>` : ''}

  ${(t.meals && (t.meals.lunch || t.meals.dinner)) ? `<a class="card mealcard" href="#/meals">
    <div class="mchead"><b>النهارده هنطبخ</b><i class="chev">‹</i></div>
    <div class="mcline">${t.meals.lunch ? `<span>غدا · ${esc(t.meals.lunch)}</span>` : ''}${t.meals.dinner ? `<span>عشا · ${esc(t.meals.dinner)}</span>` : ''}</div>
  </a>` : ''}

  <section class="card qscard"><h2>روح على طول</h2>
    <div class="qgrid">${quickFor().map(([k, label]) => `<a class="qtile" href="#/${k}">${ICON[k] || ICON.menu}<span>${esc(label)}</span></a>`).join('')}</div>
  </section>

  <div class="secthead">دلوقتي</div>
  <div class="nowgrid">
    <div class="ncard" id="now-weather"><span class="nl">الحرارة · إسكندرية</span><b class="nv">—</b><span class="ns">بيجيب…</span></div>
    <div class="ncard" id="now-fx"><span class="nl">الدولار</span><b class="nv">—</b><span class="ns">بيجيب…</span></div>
    <div class="ncard" id="now-wash"><span class="nl">الغسيل</span><b class="nv">—</b><span class="ns">بيجيب…</span></div>
    <div class="ncard gold" id="now-gold"><span class="nl">الدهب · عيار 21</span><b class="nv">—</b><span class="ns">بيجيب…</span></div>
  </div>

  <section class="card coffeecard">
    <div class="cbody"><b>القهوة</b><span>${nf.format(hb.coffee.cups)} من ${nf.format(hb.coffee.limit)} النهارده</span></div>
    <div class="cbtns"><button class="cbtn plus" data-coffee="1" aria-label="فنجان زيادة" title="فنجان زيادة">+</button><button class="cbtn" data-coffee="-1" aria-label="فنجان أقل" title="فنجان أقل">−</button></div>
  </section>

  <a class="card newsrow" href="#/news"><div class="ninfo"><b>الأخبار</b><span id="newscount">بيجيب…</span></div><i class="chev">‹</i></a>`);
  bindTicks($app);
  loadLive();
  // المواعيد بتتعلّم زيّ الورد: علامة لكل يوم
  $app.querySelectorAll('[data-ticksched]').forEach((b) => {
    b.onclick = () => act(async () => {
      const done = !b.classList.contains('on');
      await api('POST', `/api/schedules/${b.dataset.ticksched}/tick`, { done });
      render();
    });
  });
  $app.querySelectorAll('[data-coffee]').forEach((b) => { b.onclick = () => act(async () => { await api('POST', '/api/coffee', { delta: Number(b.dataset.coffee) }); render(); }); });
}

// ---------- الميديا: what MiniDLNA has, browsed here and played by the phone ----------
