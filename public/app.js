// Megahed's Home - phase 1 client. Plain JS, no build step.
import { pi } from '/icons.js';   // Phosphor, self-hosted: no CDN, works with no internet
const $app = document.getElementById('app');
const state = { me: null, month: null, needsMonth: null, moneyMonth: null, chatAbout: null, poll: null, open: {}, adhkarPart: null, pushOn: false, drawer: false };

// ---------- theme: follows the phone until a theme is picked by hand, then that choice sticks ----------
const THEME_KEY = 'mh-theme';
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const THEME_ICON = {
  auto: pi('circle-half'), dark: pi('moon'), light: pi('sun'),
};
const THEME_LABEL = { auto: 'المظهر زي الموبايل', dark: 'المظهر غامق', light: 'المظهر فاتح' };
const themePref = () => { try { return localStorage.getItem(THEME_KEY) || 'light'; } catch { return 'light'; } };
// in the phone app the page does not own the whole screen: the shell paints the bars above the
// header and below the bottom bar, so it is told the theme too, on every load and on every toggle
const tellShell = (dark) => { try { if (window.MHTheme) window.MHTheme.set(dark ? 'dark' : 'light'); } catch { /* a browser has no shell */ } };
function applyTheme() {
  const pref = themePref();
  const dark = pref === 'dark' || (pref === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  tellShell(dark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0f1514' : '#16706a');
  const b = document.getElementById('theme');
  // in the drawer the row carries its label next to the icon, so the whole row is redrawn
  if (b) { b.innerHTML = `${THEME_ICON[pref]}<span>${THEME_LABEL[pref]}</span>`; b.setAttribute('aria-label', THEME_LABEL[pref]); b.title = THEME_LABEL[pref]; }
}
darkQuery.addEventListener('change', () => { if (themePref() === 'auto') applyTheme(); });
function cycleTheme() {
  const pref = themePref();
  const next = pref === 'light' ? 'dark' : pref === 'dark' ? 'auto' : 'light';
  try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: the theme just will not stick */ }
  applyTheme();
  toast(THEME_LABEL[next]);
}
applyTheme();

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AR = '٠١٢٣٤٥٦٧٨٩';
const norm = (v) => String(v ?? '').replace(/[٠-٩]/g, (d) => AR.indexOf(d)).replace(/[٫,]/g, '.').replace(/٬/g, '').trim();
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const egp = (n) => (n == null ? '—' : `${nf.format(n)} ج`);
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const shiftMonth = (m, d) => { const [y, mo] = m.split('-').map(Number); const t = new Date(Date.UTC(y, mo - 1 + d, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; };
const KINDS = { bank: 'بنك', cash: 'كاش', card: 'كريديت كارد', invest: 'استثمار' };
const CATS = { house: 'البيت', car: 'العربية', card: 'الكريديت كارد', other: 'تاني' };
const timeFmt = (iso) => new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }).format(new Date(iso));

// «فاضل ٥٥ دقيقة» / «فاضل ساعة و٢٠ دقيقة»: أرقام لاتينية زي باقي البرنامج
const waitLine = (m) => { if (m <= 0) return 'دلوقتي'; if (m < 60) return `فاضل ${m} دقيقة`; const h = Math.floor(m / 60), r = m % 60; return `فاضل ${h} ساعة${r ? ' و' + r + ' دقيقة' : ''}`; };
const prayerTimesLine = (d) => `<div class="ptimes">${d.list.map((p) => `<span class="${p.key === d.next.key ? 'on' : ''}">${p.name} <b>${p.at}</b></span>`).join('')}<span>الشروق <b>${d.times.sunrise}</b></span></div>`;

function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); }
async function api(method, url, body) {
  let r;
  try { r = await fetch(url, { method, headers: method !== 'GET' ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : (method !== 'GET' ? '{}' : undefined), credentials: 'same-origin' }); }
  catch { throw new Error('مفيش نت دلوقتي'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && state.me) { state.me = null; go('#/login'); }
  if (!r.ok) throw new Error(j.error || 'حصلت مشكلة');
  return j;
}
// a pressed button shows a spinner while its action runs, so a slow request never looks like a dead tap
let lastPress = { el: null, at: 0 };
document.addEventListener('pointerdown', (e) => { const b = e.target.closest && e.target.closest('button'); if (b) lastPress = { el: b, at: Date.now() }; }, true);
const act = async (fn) => {
  const b = lastPress.el && Date.now() - lastPress.at < 4000 && lastPress.el.isConnected ? lastPress.el : null;
  if (b) { b.classList.add('busy'); b.setAttribute('aria-busy', 'true'); }
  try { await fn(); } catch (e) { toast(e.message); }
  finally { if (b) { b.classList.remove('busy'); b.removeAttribute('aria-busy'); } }
};

const ICON = {
  today: pi('house'), habits: pi('calendar-dots'), wants: pi('bag-simple'), money: pi('wallet'),
  media: pi('film-strip'), adhkar: pi('moon-stars'), files: pi('folder-simple'), private: pi('lock-simple'),
  account: pi('user'), menu: pi('list'), ext: pi('arrow-square-out'), chat: pi('chat-circle-dots'),
  prayer: pi('mosque'), news: pi('newspaper'), server: pi('server'), plus: pi('plus'), bell: pi('bell'),
};
// the drawer's own buttons: every screen the app has, for whoever is looking
const MENU_SCREENS = [
  ['today', 'الرئيسية'], ['habits', 'المواعيد'], ['wants', 'الاحتياجات'], ['money', 'شهري'],
  ['prayer', 'مواقيت الصلاة'], ['news', 'الأخبار'], ['media', 'الميديا'], ['server', 'السيرفر'], ['adhkar', 'الأذكار'],
  ['chat', 'الشات'], ['account', 'الحساب'],
];
// التاريخ والتحية في الهيدر: من ساعة القاهرة، مش من ساعة الموبايل لو هي مضبوطة على بلد تانية
const cairoNow = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const cairoHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hour12: false }).format(new Date()));
const greetWord = () => (cairoHour() < 12 ? 'صباح الخير' : 'مساء الخير');
const weekdayAr = () => new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long' }).format(new Date());
const dayNum = () => Number(cairoNow().slice(8, 10));
const firstName = () => String((state.me && state.me.name) || '').trim().split(/\s+/)[0] || '';
const initial = () => String(firstName() || 'م').charAt(0);
// ٩:٠٠ ص بدل 09:00 — زي ما البيت بيتكلم
const time12 = (t) => {
  if (!t) return '';
  const [h0, m] = String(t).split(':').map(Number);
  const part = h0 < 12 ? 'ص' : 'م';
  const h = h0 % 12 === 0 ? 12 : h0 % 12;
  return `${h}:${String(m).padStart(2, '0')} ${part}`;
};

function shell(active, inner, { wide } = {}) {
  // السيرفر للمالك وحده: ده جهازه هو. شهري للاتنين زي ما هي.
  const screens = MENU_SCREENS.filter(([k]) => k !== 'server' || state.me.role === 'owner');
  // البار اللي هو اختاره: خمس خانات بأسمائها، والزائد في النص يفتح الإضافة السريعة.
  // الشات طلع من البار للهيدر، ونقطته الحمرا هي اللي بتقول إن فيه رسالة جديدة.
  const tabs = [['today', 'الرئيسية'], ['habits', 'المواعيد'], null, ['wants', 'الاحتياجات'], ['money', 'شهري']];
  const unread = Number(state.unread || 0);
  const bar = tabs.map((x) => (x
    ? `<a href="#/${x[0]}" class="tab ${x[0] === active ? 'on' : ''}">${ICON[x[0]]}<span>${x[1]}</span></a>`
    : `<button class="tabplus" id="quickadd" aria-label="إضافة سريعة" title="إضافة">${ICON.plus}</button>`)).join('');
  $app.innerHTML = `<header class="top2">
    <a href="#/account" class="avatar" aria-label="حسابك" title="حسابك">${esc(initial())}</a>
    <div class="greet"><b>${greetWord()} يا ${esc(firstName())}</b><span>${weekdayAr()} ${dayNum()} ${MONTHS[Number(cairoNow().slice(5, 7)) - 1]}</span></div>
    <div class="hacts">
      <a href="#/chat" class="hbtn ${active === 'chat' ? 'on' : ''}" id="chatbtn" aria-label="الشات" title="الشات">${ICON.chat}${unread ? `<i class="ndot" aria-label="${unread} رسالة جديدة"></i>` : ''}</a>
      <button class="hbtn" id="menu" aria-label="القائمة" title="القائمة">${ICON.menu}</button>
    </div></header>
  <main>${inner}</main>
  <nav class="tabs">${bar}</nav>  <div class="drawer" id="drawer" hidden><div class="drawer-panel" role="dialog" aria-label="القائمة">
    <div class="dhead"><b>القائمة</b><button class="link dclose" id="dclose" aria-label="اقفل">✕</button></div>
    <div class="dlist">${screens.map(([k, l]) => `<a class="drow ${k === active ? 'on' : ''}" href="#/${k}">${ICON[k] || ICON.today}<span>${l}</span></a>`).join('')}</div>
    <button class="drow" id="theme">${THEME_ICON[themePref()]}<span>${THEME_LABEL[themePref()]}</span></button>
  </div></div>`;
  document.getElementById('theme').onclick = cycleTheme;
  const qa = document.getElementById('quickadd');
  if (qa) qa.onclick = quickAdd;
  // long press on the greeting tells which shell build is running
  const title = document.querySelector('header.top2 .greet b');
  if (title) {
    let timer = null;
    const tell = () => toast(shellId() ? `shell ${shellId()}` : 'المتصفح');
    const start = () => { clearTimeout(timer); timer = setTimeout(tell, 800); };
    const stop = () => clearTimeout(timer);
    title.addEventListener('touchstart', start, { passive: true });
    title.addEventListener('touchend', stop);
    title.addEventListener('touchcancel', stop);
    title.addEventListener('mousedown', start);
    title.addEventListener('mouseup', stop);
    title.addEventListener('mouseleave', stop);
    title.addEventListener('contextmenu', (e) => { e.preventDefault(); tell(); });
  }
  wireDrawer();
}

// الزائد اللي في نص البار: الأربع حاجات اللي بتتضاف كل يوم، كل واحدة على نفس الشيت بتاعها
function quickAdd() {
  const s = sheet(`<div class="f"><h2>تحب تضيف إيه؟</h2>
    <div class="qgrid">
      <button class="qbtn" data-q="need">${ICON.wants}<span>احتياج</span></button>
      <button class="qbtn" data-q="spend">${ICON.money}<span>مصروف</span></button>
      <button class="qbtn" data-q="appt">${ICON.habits}<span>موعد</span></button>
      <button class="qbtn" data-q="routine">${ICON.adhkar}<span>ورد أو حفظ</span></button>
    </div>
    <button class="btn ghost" type="button" id="cancelsheet">إلغاء</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => {
    const q = b.dataset.q;
    if (q === 'need') {
      const month = state.month || cairoNow().slice(0, 7);
      formSheet({ title: 'احتياج جديد', submit: 'إضافة',
        fields: [{ name: 'title', placeholder: 'إيه المطلوب؟', required: true, max: 120, wide: true }, { name: 'est', placeholder: 'تمن تقريبي', inputmode: 'decimal', wide: true }],
        onSubmit: (v) => api('POST', '/api/needs', { month, title: v.title, est: norm(v.est) }) });
    } else if (q === 'spend') {
      formSheet({ title: 'مصروف', submit: 'تسجيل',
        fields: [{ name: 'amount', placeholder: 'المبلغ', inputmode: 'decimal', required: true, wide: true }, { name: 'note', placeholder: 'على إيه؟ (اختياري)', wide: true }],
        onSubmit: (v) => api('POST', '/api/small-spend', { amount: norm(v.amount), title: v.note }) });
    } else if (q === 'appt') appointmentForm();
    else routineSheet();
  });
}

const go = (h) => { if (location.hash === h) render(); else location.hash = h; };

// which shell build is running, when the app is opened by the Android app (it puts ?shell= in the url)
const shellId = () => { try { return new URLSearchParams(location.search).get('shell') || ''; } catch (e) { return ''; } };

// ---------- the Android shell: give it a device token once, so its service can fetch reminders ----------
async function handTokenToShell() {
  if (!window.MHToken || !window.MHToken.set) return;   // a plain browser: nothing to hand over
  try {
    // the shell may already hold this phone's token; reuse it so it never drifts from what it sends
    const held = state.freshLogin ? '' : (window.MHToken.get ? String(window.MHToken.get() || '') : '');
    let t = held || localStorage.getItem('mh-device-token') || '';
    if (!t || state.freshLogin) { const d = await api('POST', '/api/device/token'); t = d.token; localStorage.setItem('mh-device-token', t); state.freshLogin = false; }
    if (t !== held) window.MHToken.set(t);
  } catch (e) { /* the app works in the browser either way */ }
}

// ---------- the side drawer ----------
function openDrawer() {
  const d = document.getElementById('drawer'); if (!d) return;
  state.drawer = true; d.hidden = false;
  requestAnimationFrame(() => d.classList.add('open'));
  document.documentElement.style.overflow = 'hidden';
}
function closeDrawer() {
  const d = document.getElementById('drawer'); state.drawer = false;
  document.documentElement.style.overflow = '';
  if (!d) return;
  d.classList.remove('open'); setTimeout(() => { if (!state.drawer) d.hidden = true; }, 220);
}
function wireDrawer() {
  const d = document.getElementById('drawer');
  document.getElementById('menu').onclick = () => (state.drawer ? closeDrawer() : openDrawer());
  document.getElementById('dclose').onclick = closeDrawer;
  d.onclick = (e) => { if (e.target === d) closeDrawer(); };
  // الصفوف اللي بتفتح شاشة هي اللي بتقفل الدرج؛ صف المظهر بيفضل مفتوح عشان يشوف اللون الجديد
  d.querySelectorAll('a.drow').forEach((a) => { a.onclick = closeDrawer; });
  if (state.drawer) openDrawer();
}
// ---------- auth ----------
async function authView(mode) {
  const st = await api('GET', '/api/status');
  const setup = st.needs_setup;
  const m = setup ? 'setup' : mode === 'register' ? 'register' : 'login';
  const title = { setup: 'إعداد أول مرة', register: 'حساب جديد', login: 'دخول' }[m];
  $app.innerHTML = `<form class="auth" id="af" autocomplete="on"><img class="logo" src="/icon-192.png" alt=""><h1>Megahed's Home</h1><div class="sub">${title}</div>
    ${m === 'setup' ? '<input name="code" placeholder="كود الإعداد" autocomplete="off" required>' : ''}
    ${m === 'register' ? '<input name="invite" placeholder="كود الدعوة" autocomplete="off" required>' : ''}
    ${m !== 'login' ? '<input name="name" placeholder="اسمك" autocomplete="name" required>' : ''}
    ${m === 'login'
      ? '<input name="email" type="text" inputmode="text" placeholder="الإيميل أو رقم التليفون" autocomplete="username" dir="auto" required>'
      : '<input name="email" type="email" placeholder="الإيميل" autocomplete="email" dir="auto" required>'}
    <input name="password" type="password" placeholder="${m === 'login' ? 'الباسورد' : 'الباسورد (٨ حروف على الأقل)'}" autocomplete="${m === 'login' ? 'current-password' : 'new-password'}" dir="auto" required>
    <div class="err" id="err"></div><button class="btn" type="submit">${title}</button>
    ${m === 'login' ? '<button type="button" class="link" id="sw">عندي كود دعوة</button>' : m === 'register' ? '<button type="button" class="link" id="sw">رجوع للدخول</button>' : ''}
    ${shellId() ? `<div class="sub" style="text-align:center;opacity:.7;font-size:11px">shell ${esc(shellId())}</div>` : ''}</form>`;
  const sw = document.getElementById('sw'); if (sw) sw.onclick = () => authView(m === 'login' ? 'register' : 'login');
  // the same hidden way to the build id while signed out, which is exactly when it is needed
  const authTitle = document.querySelector('.auth h1');
  if (authTitle) {
    let timer = null;
    const tell = () => toast(shellId() ? `shell ${shellId()}` : 'المتصفح');
    const start = () => { clearTimeout(timer); timer = setTimeout(tell, 800); };
    const stop = () => clearTimeout(timer);
    authTitle.addEventListener('touchstart', start, { passive: true });
    authTitle.addEventListener('touchend', stop);
    authTitle.addEventListener('mousedown', start);
    authTitle.addEventListener('mouseup', stop);
    authTitle.addEventListener('contextmenu', (e) => { e.preventDefault(); tell(); });
  }
  document.getElementById('af').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { await api('POST', m === 'setup' ? '/api/setup' : m === 'register' ? '/api/register' : '/api/login', d); state.me = await api('GET', '/api/me'); state.freshLogin = true; go('#/today'); }
    catch (er) { document.getElementById('err').textContent = er.message; }
  };
}

// ---------- الرئيسية ----------
// الصلاة الجاية فوق في كتلة زرقا، وبعدها «النهاردة» قايمة واحدة بتتعلّم، وبعدها فلوس البيت،
// وبعدها «دلوقتي» (الحرارة والدولار والغسيل والدهب)، والقهوة، وسطر الأخبار.
// كل رقم هنا جاي من السيرفر. اللي مصدره مش راجع بيقول «مش متاح» بدل ما يخترع رقم.
const KIND_SUB = (r) => (r.kind === 'wird' ? 'ورد' : r.kind === 'quran' ? 'حفظ'
  : r.every_days ? `حاجات البيت · كل ${r.every_days} أيام` : (KIND_AR[r.kind] || 'حاجة'));

// كل اللي بيتعمل النهارده في قايمة واحدة: المواعيد، والورد والحفظ، وحاجات البيت
function todayRows(hb) {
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

const todayRowHtml = (r) => `<div class="trow ${r.done ? 'done' : ''}">
  <div class="ttime">${r.at ? time12(r.at) : 'أي وقت'}</div>
  <div class="tbody"><div class="tt">${esc(r.title)}</div><div class="tm">${esc(r.sub)}</div></div>
  <button class="tick ${r.done ? 'on' : ''}" data-${r.k === 'sched' ? 'ticksched' : 'tick'}="${r.id}" ${r.mine ? '' : 'disabled'} aria-label="اتعمل">${r.done ? '✓' : ''}</button>
</div>`;

// «دلوقتي»: أربع خلايا صغيرة من /api/live. مصدر وقع يعني «مش متاح»، مش صفر ولا رقم قديم من غير وقته
function nowCell(id, label, value, sub, { tone = '' } = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = 'ncard' + (id === 'now-gold' ? ' gold' : '') + (tone ? ' ' + tone : '');
  el.innerHTML = `<span class="nl">${esc(label)}</span><b class="nv">${value}</b><span class="ns">${sub}</span>`;
}
function liveNow(d) {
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
  nowCell('now-gold', 'الدهب · عيار 21', gr != null ? `${nf.format(gr)} <small>ج</small>` : '—', gr != null ? 'الجرام' : 'مش متاح');
  const cnt = document.getElementById('newscount');
  if (cnt) cnt.textContent = d && d.sections ? `${d.sections} أقسام` : '';
}
async function loadLive() {
  try { liveNow(await api('GET', '/api/live')); } catch { liveNow(null); }
}

// ورد أو حفظ جديد — نفس الشيت اللي الزائد في البار بيفتحه
function routineSheet() {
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

async function todayView() {
  const t = await api('GET', '/api/today'); const h = t.household; const hb = t.habits;
  state.unread = Number(t.unread || 0); state.month = t.month;
  // اللي وقته عدّى النهارده بيتعرض في الإعدادات تحت التنبيهات، مش على الرئيسية
  const due = await api('GET', '/api/reminders/due').catch(() => ({ items: [], missed: [] }));
  state.missed = due.missed || [];
  const read = (() => { try { return JSON.parse(localStorage.getItem(`mh-adhkar-${state.me.id}-${cairoNow()}`) || '{}'); } catch { return {}; } })();
  const pr = t.prayer; const cur = hb.adhkar;
  const over = h.remaining != null && h.remaining < 0;
  const pct = h.budget ? Math.min(100, Math.max(0, (h.spent / h.budget) * 100)) : 0;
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

  <section class="card mcard">
    <h2>الباقي من مصروف البيت</h2>
    ${h.budget == null
      ? `<div class="big muted">—</div><div class="sub">${state.me.role === 'owner' ? 'لسه مكتبتش مصروف الشهر ده.' : 'لسه مصروف الشهر ده متكتبش.'}</div>`
      : `<div class="mbig"><b class="${over ? 'neg' : ''}">${egp(h.remaining)}</b><span>من ${egp(h.budget)}</span></div>
         <div class="bar ${over ? 'over' : ''}"><i style="width:${pct}%"></i></div>
         <div class="mfoot"><span>اتصرف ${egp(h.spent)}</span><span>${t.open_needs ? `${nf.format(t.open_needs)} احتياجات لسه متشتروش` : 'مفيش احتياجات ناقصة'}</span></div>`}
    <a class="link mlink" href="#/needs">احتياجات الشهر ‹</a>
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
const MI = {
  dir: pi('folder'), audio: pi('music-notes'), image: pi('image'), file: pi('file'), video: pi('film-slate'),
};
const sizeAr = (b) => (!b ? '' : b >= 1e9 ? `${(b / 1e9).toFixed(1)} جيجا` : b >= 1e6 ? `${Math.round(b / 1e6)} ميجا` : `${Math.round(b / 1e3)} كيلو`);
const durAr = (s) => { const m = String(s || '').match(/(\d+):(\d{2}):(\d{2})/); return m ? `${Number(m[1]) ? Number(m[1]) + ':' : ''}${m[2]}:${m[3]}` : ''; };
async function mediaView() {
  const stack = state.mediaStack || [{ id: '0', title: 'الميديا' }];
  const cur = stack[stack.length - 1];
  const d = await api('GET', `/api/media?parent=${encodeURIComponent(cur.id)}`);
  const dirs = d.items.filter((i) => i.is_dir); const files = d.items.filter((i) => !i.is_dir);
  shell('media', `
  <div class="mnav">${stack.length > 1 ? '<button class="link" id="up">‹ رجوع</button>' : '<span style="width:52px"></span>'}<b>${esc(cur.title)}</b><button class="link" id="mreport" style="font-size:13px">تقرير</button></div>
  ${!d.ok ? `<div class="warnbox">${esc(d.why)}</div>
    ${d.detail ? `<div class="warnbox" dir="ltr" style="text-align:start">${esc(d.detail)}</div>` : ''}
    ${d.debug ? `<details class="card"><summary>الطلب اللي اتبعت والرد</summary>
      <pre dir="ltr" style="white-space:pre-wrap;word-break:break-all;font-size:11px;margin:8px 0 0">${esc(`POST ${d.debug.url}\nSOAPACTION: ${d.debug.action}\n\n${d.debug.body}`)}</pre></details>` : ''}
    <div class="sub" style="text-align:center;padding:10px 0 20px">لو الخدمة واقفة على السيرفر: <span dir="ltr">sudo systemctl restart minidlna</span> (أو الكونتينر بتاعها لو هي في دوكر).</div>` : ''}
  ${d.ok && !d.items.length ? '<div class="empty">الفولدر فاضي</div>' : ''}
  ${dirs.length ? `<section class="card"><h2>فولدرات (${nf.format(dirs.length)})</h2><div class="mgrid">${dirs.map((i) => `<button class="mcard" data-open="${esc(i.id)}" data-title="${esc(i.title)}" type="button">
    ${i.cover ? `<img class="mcover" src="${esc(i.cover.url)}" alt="" loading="lazy" decoding="async">` : `<div class="mnoimg">${MI.dir}</div>`}
    <span class="mname">${esc(i.title)}</span></button>`).join('')}</div></section>` : ''}
  ${files.length ? `<section class="card"><h2>ملفات (${nf.format(files.length)})</h2>${files.map((i) => `<div class="row mrow ${i.playable ? '' : 'off'}" ${i.playable ? `data-play="${esc(i.id)}"` : `data-cant="${esc(i.why)}"`}>
    <div class="mt">${MI[i.kind] || MI.file}<span>${esc(i.title)}</span></div>
    <div class="mm">${i.playable ? `<span class="pill">${i.kind === 'video' ? 'فيديو' : i.kind === 'audio' ? 'صوت' : 'صورة'}</span>` : '<span class="pill gold">مش بيتشغل هنا</span>'}<span class="sub" style="font-size:12px">${[sizeAr(i.size), durAr(i.duration)].filter(Boolean).join(' · ')}</span></div>
  </div>`).join('')}</section>` : ''}
  ${d.ok ? `<div class="sub" style="text-align:center;margin:6px 0 18px">الملفات بتمر من السيرفر، فبتشتغل وإنت في البيت أو بره على تيلسكيل.</div>` : ''}`);
  const up = document.getElementById('up');
  if (up) up.onclick = () => { state.mediaStack = stack.slice(0, -1); render(); };
  const rep = document.getElementById('mreport');
  if (rep) rep.onclick = () => act(async () => {
    const r = await api('GET', '/api/media/report');
    sheet(`<div class="player"><h2>تقرير الفولدرات</h2>
      <div class="sub">${nf.format(r.files)} ملف في ${nf.format(r.rows.length)} فولدر${r.truncated ? ' (التقرير طويل، وقف عند حد)' : ''}</div>
      <div style="max-height:52vh;overflow:auto;margin-top:10px">${r.rows.map((x) => `<div class="row"><div><div class="t">${esc(x.path)}</div><div class="m">${x.error ? 'خطأ: ' + esc(x.error) : `${nf.format(x.files)} ملف · ${sizeAr(x.bytes) || '—'}${x.newest ? ' · أحدث ' + esc(x.newest) : ''}`}</div></div></div>`).join('')}</div>
      <button class="btn ghost" id="cancelsheet" type="button" style="margin-top:12px">اقفل</button></div>`).querySelector('#cancelsheet').onclick = closeSheet;
  });
  $app.querySelectorAll('[data-open]').forEach((r) => { r.onclick = () => { state.mediaStack = [...stack, { id: r.dataset.open, title: r.dataset.title }]; render(); }; });
  $app.querySelectorAll('[data-cant]').forEach((r) => { r.onclick = () => toast(r.dataset.cant); });
  $app.querySelectorAll('[data-play]').forEach((r) => {
    r.onclick = () => {
      const it = files.find((x) => String(x.id) === r.dataset.play); if (!it) return;
      const tag = it.kind === 'audio' ? 'audio' : it.kind === 'image' ? 'img' : 'video';
      const s = sheet(`<div class="player"><h2>${esc(it.title)}</h2>
        <div class="pstage"><${tag} src="${esc(it.url)}" controls autoplay playsinline ${tag === 'img' ? 'alt=""' : ''}></${tag}></div>
        <div class="f two" style="margin-top:12px"><button class="btn alt" id="pfull" type="button">ملء الشاشة</button><button class="btn ghost" id="cancelsheet" type="button">اقفل</button></div></div>`);
      s.querySelector('#cancelsheet').onclick = closeSheet;
      const stage = s.querySelector('.pstage');
      const setFull = (on) => {
        stage.classList.toggle('full', on);
        document.documentElement.classList.toggle('pfull', on);
        document.getElementById('sheetwrap').classList.toggle('pfull', on);
        try { if (window.MHPlayer) { on ? window.MHPlayer.enter() : window.MHPlayer.exit(); } } catch { /* a browser has no shell */ }
        const b = s.querySelector('#pfull'); if (b) b.textContent = on ? 'اقفل ملء الشاشة' : 'ملء الشاشة';
      };
      s.querySelector('#pfull').onclick = () => setFull(!stage.classList.contains('full'));
      // the usual player gesture: swipe up/down on the right half for brightness, on the left for volume
      let y0 = null, side = 0, done = 0;
      stage.addEventListener('touchstart', (e) => { const t = e.touches[0]; y0 = t.clientY; side = t.clientX > stage.clientWidth / 2 ? 1 : -1; done = 0; }, { passive: true });
      stage.addEventListener('touchmove', (e) => {
        if (y0 == null) return;
        const dy = y0 - e.touches[0].clientY;
        if (Math.abs(dy) < 24) return;
        if (Math.abs(dy) - done < 24) return;
        done = Math.abs(dy);
        try {
          if (!window.MHPlayer) return;
          if (side > 0) window.MHPlayer.brightness(dy > 0 ? 0.06 : -0.06);
          else window.MHPlayer.volume(dy > 0 ? 1 : -1);
        } catch { /* nothing to do outside the app */ }
      }, { passive: true });
      stage.addEventListener('touchend', () => { y0 = null; }, { passive: true });
    };
  });
}

// ---------- المواعيد: appointments only, a note on each one goes to the other phone ----------
const KIND_OPTS = [['nursery', 'حضانة'], ['training', 'تمرين'], ['wird', 'ورد'], ['other', 'موعد']];
function sheet(inner) {
  const w = document.getElementById('sheetwrap');
  w.hidden = false; w.querySelector('.sheet').innerHTML = inner;
  w.querySelector('.sheet').scrollTop = 0;
  requestAnimationFrame(() => w.classList.add('open'));
  w.onclick = (e) => { if (e.target === w) closeSheet(); };
  return w.querySelector('.sheet');
}
function closeSheet() {
  const w = document.getElementById('sheetwrap'); if (!w) return;
  w.classList.remove('open'); setTimeout(() => { w.hidden = true; }, 180);
}
// Every screen that adds a row opens the same sheet: same slide up, same way out, same buttons.
function formSheet({ title, fields, submit, onSubmit }) {
  const s = sheet(`<form id="sheetform" class="f">
    <h2>${esc(title)}</h2>
    ${fields.map((f) => (f.options
      ? `<select name="${f.name}">${f.options.map(([v, l]) => `<option value="${v}" ${f.value === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`
      : `<input name="${f.name}" ${f.type ? `type="${f.type}"` : ''} ${f.inputmode ? `inputmode="${f.inputmode}"` : ''} placeholder="${esc(f.placeholder || '')}" value="${f.value ?? ''}" ${f.required ? 'required' : ''} maxlength="${f.max || 200}" ${f.wide ? 'style="grid-column:1/-1"' : ''}>`)).join('')}
    ${fields.some((f) => f.note) ? `<div class="sub">${esc(fields.find((f) => f.note).note)}</div>` : ''}
    <div class="f two"><button class="btn" type="submit">${esc(submit)}</button><button class="btn ghost" type="button" id="cancelsheet">إلغاء</button></div>
  </form>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#sheetform').onsubmit = (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(s.querySelector('#sheetform')));
    act(async () => { await onSubmit(v); closeSheet(); toast('اتحفظ'); render(); });
  };
}
function appointmentForm(a) {
  const s = sheet(`<form id="apf" class="f">
    <h2>${a ? 'تعديل موعد' : 'ميعاد جديد'}</h2>
    <input name="title" placeholder="اسم الموعد" required maxlength="120" value="${a ? esc(a.title) : ''}">
    <div class="f two"><select name="kind">${KIND_OPTS.map(([k, l]) => `<option value="${k}" ${a && a.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select><input name="place" placeholder="المكان (اختياري)" maxlength="80" value="${a ? esc(a.place) : ''}"></div>
    ${dayChips()}
    <div class="f two"><input name="start" type="time" required value="${a ? a.start : '08:00'}"><input name="end" type="time" value="${a && a.end ? a.end : ''}"></div>
    <div class="f two"><button class="btn" type="submit">${a ? 'احفظ' : 'ضيف'}</button><button class="btn ghost" type="button" id="cancelsheet">إلغاء</button></div>
  </form>`);
  if (a) for (const d of a.days) { const b = s.querySelector(`input[name=days][value=${d}]`); if (b) b.checked = true; }
  wireDays(s);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#apf').onsubmit = (e) => {
    e.preventDefault(); const f = new FormData(s.querySelector('#apf'));
    const body = { title: f.get('title'), kind: f.get('kind'), place: f.get('place'), days: pickedDays(s.querySelector('#apf')), start: f.get('start'), end: f.get('end') || null };
    act(async () => {
      if (a) await api('PATCH', `/api/appointments/${a.id}`, body); else await api('POST', '/api/appointments', body);
      closeSheet(); toast(a ? 'اتعدل' : 'اتضاف'); render();
    });
  };
}
async function appointmentsView() {
  const d = await api('GET', '/api/appointments');
  const active = d.items.filter((x) => x.active); const gone = d.items.filter((x) => !x.active);
  const noteRow = (a) => {
    const notes = a.notes || [];
    return `<div class="notes">
      ${notes.map((n) => `<div class="note-item"><span class="who">${esc(n.author)}</span> ${esc(n.body)}<span class="seen">${n.mine ? (n.seen ? 'شافها' : 'لسه ما شافهاش') : ''}</span></div>`).join('')}
      <div class="notewrite"><input data-note="${a.id}" placeholder="اكتب ملاحظة" maxlength="300"><button class="btn sm" data-send="${a.id}" aria-label="ابعت الملاحظة">✓</button></div>
    </div>`;
  };
  shell('habits', `
  <div class="mnav"><b>المواعيد</b><span></span></div>
  <button class="btn" id="addap" style="margin-bottom:12px">+ ميعاد جديد</button>
  ${d.others === 0 ? '<div class="warnbox">مفيش حد تاني في البيت لسه. الملاحظات هتتسجل عندك، ومش هتوصل لحد.</div>'
    : d.other_devices === 0 ? '<div class="warnbox">الملاحظات بتتسجل، بس مفيش موبايل مفعّل عليه الإشعارات للطرف التاني، فمش هيوصله تنبيه لحد ما يفتح البرنامج.</div>' : ''}
  <section class="card"><h2>المواعيد (${nf.format(active.length)})</h2>
    ${active.length ? active.map((a) => `<div class="appt" data-aid="${a.id}">
      <div class="row" style="border:0;padding:0">
        <div><div class="t">${esc(a.title)}</div><div class="m">${daysLabel(a.days)} · ${a.start}${a.end ? ' – ' + a.end : ''}${a.place ? ' · ' + esc(a.place) : ''}</div></div>
        <div class="acts"><button class="link" data-edit="${a.id}">تعديل</button><button class="link" data-cancel="${a.id}" style="color:var(--red)">إلغاء</button></div>
      </div>
      ${noteRow(a)}
    </div>`).join('') : '<div class="empty">مفيش مواعيد</div>'}
  </section>
  ${gone.length ? `<section class="card"><h2>ملغية (${nf.format(gone.length)})</h2>${gone.map((a) => `<div class="row"><div><div class="t" style="text-decoration:line-through;opacity:.6">${esc(a.title)}</div><div class="m">${daysLabel(a.days)} · ${a.start}</div></div><button class="link" data-restore="${a.id}">رجّعها</button></div>`).join('')}</section>` : ''}`);
  document.getElementById('addap').onclick = () => appointmentForm(null);
  $app.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => appointmentForm(active.find((x) => String(x.id) === b.dataset.edit)); });
  $app.querySelectorAll('[data-cancel]').forEach((b) => { b.onclick = () => { if (confirm('تلغي الموعد ده؟')) act(async () => { await api('DELETE', `/api/appointments/${b.dataset.cancel}`); render(); }); }; });
  $app.querySelectorAll('[data-restore]').forEach((b) => { b.onclick = () => act(async () => { await api('PATCH', `/api/appointments/${b.dataset.restore}`, { active: true }); render(); }); });
  $app.querySelectorAll('[data-send]').forEach((b) => {
    b.onclick = () => act(async () => {
      const box = b.parentElement.querySelector('input'); const text = box.value.trim();
      if (!text) return toast('اكتب الملاحظة الأول');
      const r = await api('POST', `/api/appointments/${b.dataset.send}/notes`, { body: text });
      if (r.devices > 0) toast('اتبعتت على موبايله');
      else if (r.told > 0) toast('اتسجلت، بس مفيش إشعارات متفعّلة عنده');
      else toast('اتسجلت عندك بس');
      render();
    });
  });
  // notes the other one wrote are marked seen here, and that tells them
  for (const a of active) for (const n of a.notes || []) if (!n.mine && !n.seen) { api('POST', `/api/notes/${n.id}/seen`).catch(() => {}); }
}

// ---------- الاحتياجات: things to buy, separate from the monthly needs ----------
const VIA_AR = { cash: 'كاش', instalment: 'قسط على الكريديت كارد', invested: 'من المبلغ المستثمر' };
async function wantsView() {
  const d = await api('GET', '/api/wants');
  const row = (w) => `<div class="need" data-wid="${w.id}">
    ${w.status === 'open' ? `<button class="check" data-done="${w.id}" aria-label="اتجابت">✓</button>` : '<span class="check on">✓</span>'}
    <div class="body"><div class="t">${esc(w.title)}</div>
      <div class="m">${w.est ? egp(w.est) : 'من غير تكلفة'}${w.status === 'done' ? ` · ${VIA_AR[w.paid_via] || 'اتجابت'}${w.months ? ' · ' + nf.format(w.months) + ' شهور' : ''}${w.paid_amount ? ' · ' + egp(w.paid_amount) : ''}` : ''}</div></div>
    <div class="acts">${w.status === 'open' ? `<button class="link" data-edit="${w.id}">تعديل</button>` : `<button class="link" data-reopen="${w.id}">رجّع</button>`}<button class="link" data-del="${w.id}" style="color:var(--red)">مسح</button></div>
  </div>`;
  shell('wants', `
  <div class="mnav"><b>الاحتياجات</b><span></span></div>
  <button class="btn addbtn" id="addwant">+ حاجة جديدة</button>
  <section class="card"><h2>مطلوبة (${nf.format(d.open.length)})</h2>${d.open.length ? d.open.map(row).join('') : '<div class="empty">مفيش حاجة مطلوبة</div>'}</section>
  <section class="card"><h2>احتياجات اتنفذت (${nf.format(d.done.length)})</h2>${d.done.length ? d.done.map(row).join('') : '<div class="empty">لسه مفيش</div>'}</section>`);
  document.getElementById('addwant').onclick = () => formSheet({
    title: 'حاجة جديدة', submit: 'إضافة',
    fields: [{ name: 'title', placeholder: 'إيه الحاجة؟', required: true, max: 120, wide: true }, { name: 'est', placeholder: 'التكلفة المتوقعة', inputmode: 'decimal', wide: true }],
    onSubmit: (v) => api('POST', '/api/wants', { title: v.title, est: norm(v.est) }),
  });
  $app.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => { const w = d.open.find((x) => String(x.id) === b.dataset.edit); const t = prompt('اسم الحاجة', w.title); if (t === null) return; const v = prompt('التكلفة المتوقعة', w.est ?? ''); if (v === null) return; act(async () => { await api('PATCH', `/api/wants/${w.id}`, { title: t, est: norm(v) }); render(); }); }; });
  $app.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { if (confirm('تمسحها؟')) act(async () => { await api('DELETE', `/api/wants/${b.dataset.del}`); render(); }); }; });
  $app.querySelectorAll('[data-reopen]').forEach((b) => { b.onclick = () => act(async () => { await api('PATCH', `/api/wants/${b.dataset.reopen}`, { status: 'open' }); render(); }); });
  $app.querySelectorAll('[data-done]').forEach((b) => { b.onclick = () => buySheet(d.open.find((x) => String(x.id) === b.dataset.done)); });
}
function buySheet(w) {
  const s = sheet(`<div class="f"><h2>اشتريت «${esc(w.title)}» إزاي؟</h2>
    <input name="amount" inputmode="decimal" placeholder="المبلغ اللي اتدفع" value="${w.est ?? ''}" aria-label="المبلغ">
    <button class="btn alt" data-via="cash">كاش</button>
    <button class="btn alt" data-via="instalment">قسط على الكريديت كارد</button>
    <div class="f two" id="monthsrow" hidden><input name="months" inputmode="numeric" placeholder="على كام شهر؟" value="6" aria-label="عدد الشهور"><button class="btn" data-via="instalment-go">ضيف القسط</button></div>
    <button class="btn alt" data-via="invested">من المبلغ المستثمر</button>
    <button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div>`);
  const amount = () => s.querySelector('[name=amount]').value;
  s.querySelector('#cancelsheet').onclick = closeSheet;
  const go = (via, months) => act(async () => {
    const r = await api('POST', `/api/wants/${w.id}/buy`, { via, amount: norm(amount()), months });
    closeSheet();
    if (r.plan) toast(`اتضاف قسط ${egp(r.plan.per)} على ${nf.format(r.plan.months)} شهور في شهري`);
    else toast('اتسجلت');
    render();
  });
  s.querySelectorAll('[data-via]').forEach((b) => {
    b.onclick = () => {
      const v = b.dataset.via;
      if (v === 'instalment') { s.querySelector('#monthsrow').hidden = false; return; }
      if (v === 'instalment-go') return go('instalment', Number(s.querySelector('[name=months]').value) || 1);
      go(v);
    };
  });
}

// ---------- needs ----------
async function needsView() {
  const month = state.needsMonth || state.me.month; const d = await api('GET', `/api/needs?month=${month}`); const s = d.summary; const owner = state.me.role === 'owner';
  const over = s.remaining != null && s.remaining < 0; const cur = month === state.me.month;
  const open = d.needs.filter((n) => !n.bought), done = d.needs.filter((n) => n.bought);
  const row = (n) => `<div class="need ${n.bought ? 'done' : ''}" data-id="${n.id}">
    <button class="check ${n.bought ? 'on' : ''}" data-a="${n.bought ? 'unbuy' : 'buy'}" aria-label="${n.bought ? 'رجّعها مش متجابة' : 'اتجابت'}">${n.bought ? '✓' : ''}</button>
    <div class="body"><div class="t">${esc(n.title)} ${n.recurring ? '<span class="pill gold">متكرر</span>' : ''}${n.small ? '<span class="pill">صغير</span>' : ''}</div>
      <div class="m">${n.bought ? `${egp(n.actual)} · ${esc(d.people[n.bought_by] || '')}` : `${n.est != null ? 'تقديري ' + egp(n.est) : 'من غير تمن'} · ${esc(d.people[n.added_by] || '')}`}</div></div>
    <div class="acts"><button class="link" data-a="files" aria-label="ورق">ورق${n.files ? ' ' + nf.format(n.files) : ''}</button><button class="link" data-a="chat" aria-label="نقاش">نقاش</button><button class="link" data-a="del" aria-label="مسح" style="color:var(--red)">مسح</button></div></div>`;
  shell('needs', `
  <div class="mnav"><button class="link" id="pm">‹ ${monthName(shiftMonth(month, -1))}</button><b>${monthName(month)}</b><button class="link" id="nm">${monthName(shiftMonth(month, 1))} ›</button></div>
  <section class="card"><div class="grid3"><div><div class="n">${egp(s.budget)}</div><div class="l">مصروف البيت</div></div><div><div class="n">${egp(s.spent)}</div><div class="l">اتصرف</div></div><div><div class="n" style="color:${over ? 'var(--red)' : 'var(--teal)'}">${egp(s.remaining)}</div><div class="l">الباقي</div></div></div>
    ${s.budget_date ? `<div class="sub" style="margin-top:8px">اتحوّل ${esc(s.budget_date)}</div>` : ''}
    ${owner ? `<form id="bf" class="f two" style="grid-template-columns:2fr 1fr"><input name="amount" inputmode="decimal" placeholder="مصروف ${monthName(month)}" value="${s.budget ?? ''}" required><button class="btn alt" type="submit">حفظ</button></form>` : ''}</section>
  <button class="btn addbtn" id="addneed">+ احتياج جديد</button>
  ${cur ? '<button class="btn ghost sm" id="small" style="margin-bottom:14px">مصروف صغير سريع (١٠ ج)</button>' : ''}
  <section class="card"><h2>لسه (${nf.format(open.length)})</h2>${open.length ? open.map(row).join('') : '<div class="empty">مفيش حاجة مطلوبة</div>'}</section>
  <section class="card"><h2>اتجاب (${nf.format(done.length)})</h2>${done.length ? done.map(row).join('') : '<div class="empty">لسه مفيش</div>'}</section>
  <section class="card"><h2>المصروفات المتكررة</h2><div class="sub">بتنزل لوحدها في قايمة كل شهر بمبلغها الحالي. لو غيّرت المبلغ، الشهور اللي فاتت بتفضل زي ما كانت.</div>
    ${d.recurring.map((r) => `<div class="row" data-rid="${r.id}"><div><div class="t">${esc(r.title)}</div><div class="m">آخر تعديل ${esc(r.changed_at)}</div></div><div><b>${egp(r.amount)}</b> <button class="link" data-a="redit">تعديل</button><button class="link" data-a="rdel" style="color:var(--red)">إيقاف</button></div></div>`).join('')}
    <button class="btn alt sm addbtn" id="addrec" style="margin-top:10px">+ متكرر جديد</button></section>`);
  document.getElementById('pm').onclick = () => { state.needsMonth = shiftMonth(month, -1); render(); };
  document.getElementById('nm').onclick = () => { state.needsMonth = shiftMonth(month, 1); render(); };
  const bf = document.getElementById('bf'); if (bf) bf.onsubmit = (e) => { e.preventDefault(); act(async () => { await api('PUT', '/api/budget', { month, amount: norm(new FormData(bf).get('amount')) }); toast('اتحفظ'); render(); }); };
  document.getElementById('addneed').onclick = () => formSheet({
    title: 'احتياج جديد', submit: 'إضافة',
    fields: [{ name: 'title', placeholder: 'إيه المطلوب؟', required: true, max: 120, wide: true }, { name: 'est', placeholder: 'تمن تقريبي', inputmode: 'decimal', wide: true }],
    onSubmit: (v) => api('POST', '/api/needs', { month, title: v.title, est: norm(v.est) }),
  });
  document.getElementById('addrec').onclick = () => formSheet({
    title: 'مصروف متكرر', submit: 'إضافة',
    fields: [{ name: 'title', placeholder: 'مثلاً: حضانة عبدالله', required: true, max: 120, wide: true }, { name: 'amount', placeholder: 'المبلغ', inputmode: 'decimal', required: true, wide: true }],
    onSubmit: (v) => api('POST', '/api/recurring', { title: v.title, amount: norm(v.amount) }),
  });
  const sm = document.getElementById('small'); if (sm) sm.onclick = () => { const v = prompt('المبلغ بالجنيه', '10'); if (v) act(async () => { await api('POST', '/api/small-spend', { amount: norm(v) }); toast('اتسجل'); render(); }); };
  $app.querySelectorAll('.need [data-a]').forEach((b) => b.onclick = () => {
    const id = b.closest('.need').dataset.id; const n = d.needs.find((x) => String(x.id) === id); const a = b.dataset.a;
    if (a === 'buy') { const v = prompt(`اتجابت بكام؟ (${n.title})`, n.est ?? ''); if (v === null) return; act(async () => { await api('PATCH', `/api/needs/${id}`, { bought: true, actual: norm(v) }); render(); }); }
    else if (a === 'unbuy') act(async () => { await api('PATCH', `/api/needs/${id}`, { bought: false }); render(); });
    else if (a === 'del') { if (confirm(`تمسح «${n.title}»؟`)) act(async () => { await api('DELETE', `/api/needs/${id}`); render(); }); }
    else if (a === 'chat') { state.chatAbout = { id: n.id, title: n.title }; go('#/chat'); }
    else if (a === 'files') { state.filesNeed = n.id; state.filesCat = null; go('#/files'); }
  });
  $app.querySelectorAll('[data-rid] [data-a]').forEach((b) => b.onclick = () => {
    const id = b.closest('[data-rid]').dataset.rid; const r = d.recurring.find((x) => String(x.id) === id);
    if (b.dataset.a === 'redit') { const v = prompt(`المبلغ الجديد لـ ${r.title}`, r.amount); if (v) act(async () => { await api('PATCH', `/api/recurring/${id}`, { amount: norm(v) }); render(); }); }
    else if (confirm(`توقف «${r.title}» من الشهر ده؟`)) act(async () => { await api('DELETE', `/api/recurring/${id}`); render(); });
  });
}

// ---------- شهري: the month's plan, what it eats, and what is left ----------
async function moneyView() {
  const month = state.moneyMonth || state.me.month;
  const d = await api('GET', `/api/plan?month=${month}`);
  const m = await api('GET', `/api/money?month=${month}`).catch(() => ({ accounts: [] }));
  const sectionCard = (s) => `<section class="card">
    <h2>${esc(s.label)}</h2>
    ${s.rows.length ? s.rows.map((r) => `<div class="planrow ${r.cancelled ? 'off' : ''}" data-pid="${r.id}">
      <div class="row" style="border:0;padding:6px 0">
        <div><div class="t">${esc(r.label)}</div>
          <div class="m">${r.kind === 'instalment' ? `ناقص ${nf.format(r.remaining_count ?? 0)} قسط · الباقي ${egp(r.remaining_amount)}` : r.kind === 'group' ? 'مربعات تحت' : ''}</div></div>
        <div class="amt"><b>${egp(r.amount)}</b><button class="link" data-pedit="${r.id}">تعديل</button><button class="link" data-pcancel="${r.id}" style="color:var(--red)">${r.cancelled ? 'رجّع' : 'إلغاء'}</button></div>
      </div>
      ${r.boxes.length ? `<div class="boxes">${r.boxes.map((b) => `<label class="box"><span>${esc(b.label)}</span><input inputmode="decimal" data-box="${b.id}" value="${b.paid ?? ''}" placeholder="${b.amount ? nf.format(b.amount) : '0'}"></label>`).join('')}</div>` : ''}
    </div>`).join('') : '<div class="empty">مفيش بنود</div>'}
    <button class="btn alt sm addbtn" data-addbtn="${s.key}" style="margin-top:10px">+ بند في ${esc(s.label)}</button>
    <div class="row total"><span>إجمالي ${esc(s.label)}</span><b>${egp(s.total)}</b></div>
  </section>`;
  shell('money', `
  <div class="mnav"><button class="link" id="pm">‹ ${monthName(shiftMonth(month, -1))}</button><b>المصروف الشهري</b><button class="link" id="nm">${monthName(shiftMonth(month, 1))} ›</button></div>
  <section class="card"><h2>${monthName(month)}</h2>
    <div class="grid3"><div><div class="n">${egp(d.salary)}</div><div class="l">المرتب</div></div><div><div class="n">${egp(d.carry)}</div><div class="l">اترحل من اللي فات</div></div><div><div class="n ${d.net < 0 ? 'neg' : 'pos'}">${egp(d.net)}</div><div class="l">الصافي</div></div></div>
    <button class="btn alt sm" id="editsal" style="margin-top:12px">${d.salary ? 'تعديل المرتب' : '+ سجّل المرتب'}</button>
    <div class="sub" style="margin-top:8px">${d.carry ? `اللي اترحل من الشهر اللي فات ${egp(d.carry)} وبيتحسب قبل المرتب.` : 'مفيش حاجة اترحلت من الشهر اللي فات.'}</div>
  </section>
  ${d.sections.map(sectionCard).join('')}
  <section class="card"><h2>الصافي</h2>
    <div class="big ${d.net < 0 ? 'neg' : 'pos'}">${egp(d.net)}</div>
    <div class="sub">المرتب ${egp(d.salary)} + اللي اترحل ${egp(d.carry)} − المصروف ${egp(d.total)}</div>
  </section>
  <section class="card"><h2>حساباتي</h2>
    ${m.accounts.length ? m.accounts.map((a) => `<div class="row" data-aid="${a.id}"><div><div class="t">${esc(a.name)}</div><div class="m">${KINDS[a.kind] || a.kind}</div></div><div><b>${egp(a.balance)}</b> <button class="link" data-aedit="${a.id}">تعديل</button></div></div>`).join('') : '<div class="empty">لسه مفيش حسابات</div>'}
    <button class="btn alt sm addbtn" id="addacc" style="margin-top:10px">+ حساب جديد</button>
  </section>`);
  document.getElementById('pm').onclick = () => { state.moneyMonth = shiftMonth(month, -1); render(); };
  document.getElementById('nm').onclick = () => { state.moneyMonth = shiftMonth(month, 1); render(); };
  document.getElementById('editsal').onclick = () => formSheet({
    title: 'المرتب الشهري', submit: 'حفظ',
    fields: [{ name: 'amount', placeholder: 'المرتب', inputmode: 'decimal', value: d.salary || '', wide: true }],
    onSubmit: (v) => api('POST', '/api/plan/salary', { month, amount: norm(v.amount) }),
  });
  $app.querySelectorAll('[data-addbtn]').forEach((b) => {
    const label = (d.sections.find((x) => x.key === b.dataset.addbtn) || {}).label || '';
    b.onclick = () => formSheet({
      title: `بند جديد في ${label}`, submit: 'إضافة',
      fields: [{ name: 'label', placeholder: 'اسم البند', required: true, max: 120, wide: true }, { name: 'amount', placeholder: 'المبلغ', inputmode: 'decimal', wide: true }],
      onSubmit: (v) => api('POST', '/api/plan/items', { month, section: b.dataset.addbtn, label: v.label, amount: norm(v.amount) }),
    });
  });
  $app.querySelectorAll('[data-pedit]').forEach((b) => {
    b.onclick = () => {
      const all = d.sections.flatMap((s) => s.rows); const r = all.find((x) => String(x.id) === b.dataset.pedit);
      const v = prompt(`المبلغ الجديد لـ ${r.label}`, r.amount); if (v === null) return;
      act(async () => { await api('PATCH', `/api/plan/items/${r.id}`, { amount: norm(v) }); render(); });
    };
  });
  $app.querySelectorAll('[data-pcancel]').forEach((b) => {
    b.onclick = () => {
      const all = d.sections.flatMap((s) => s.rows); const r = all.find((x) => String(x.id) === b.dataset.pcancel);
      act(async () => { await api('PATCH', `/api/plan/items/${r.id}`, { cancelled: !r.cancelled }); render(); });
    };
  });
  $app.querySelectorAll('[data-box]').forEach((i) => {
    i.onchange = () => act(async () => { await api('PATCH', `/api/plan/items/${i.dataset.box}`, { paid: norm(i.value) }); render(); });
  });
  document.getElementById('addacc').onclick = () => formSheet({
    title: 'حساب جديد', submit: 'إضافة',
    fields: [
      { name: 'name', placeholder: 'اسم الحساب', required: true, max: 60, wide: true },
      { name: 'kind', options: Object.entries(KINDS), wide: true },
      { name: 'balance', placeholder: 'الرصيد الحالي', inputmode: 'decimal', wide: true },
    ],
    onSubmit: (v) => api('POST', '/api/accounts', { name: v.name, kind: v.kind, balance: norm(v.balance) || '0' }),
  });
  $app.querySelectorAll('[data-aedit]').forEach((b) => { b.onclick = () => { const a = m.accounts.find((x) => String(x.id) === b.dataset.aedit); const v = prompt('الرصيد الجديد', a.balance); if (v !== null) act(async () => { await api('PATCH', `/api/accounts/${a.id}`, { balance: norm(v) }); render(); }); }; });
}

// ---------- «دلوقتي»: الحرارة والدولار والدهب، كل واحدة في كارت لوحدها، والأخبار ليها شاشة ----------
// الكروت بتترسم فاضية وبعدين تتملى، فالرئيسية ما بتستناش أي موقع بره. القيمة اللي مصدرها وقع
// بتفضل معروضة مع وقتها، واللي ما اتسحبتش ولا مرة بتقول «مش متاح» مش صفر.
const liveAge = (m) => {
  if (m == null) return '';
  if (m < 2) return 'الآن';
  if (m < 60) return `قبل ${m} دقيقة`;
  const h = Math.round(m / 60);
  return h === 1 ? 'قبل ساعة' : h === 2 ? 'قبل ساعتين' : `قبل ${h} ساعة`;
};
// «قبل ساعتين» للخبر: من وقت النشر نفسه، مش من وقت السحب
const sincePublished = (iso) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (Number.isNaN(m)) return '';
  if (m < 60) return liveAge(Math.max(0, m));
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? 'قبل ساعة' : h === 2 ? 'قبل ساعتين' : `قبل ${h} ساعة`;
  const d = Math.round(h / 24);
  return d === 1 ? 'امبارح' : d === 2 ? 'قبل يومين' : `قبل ${d} يوم`;
};
// ---------- شاشة الأخبار: قسم لكل حاجة بتفرق معاه ----------
async function newsView() {
  const d = await api('GET', '/api/news');
  const sec = (s) => `<section class="card">
    <div class="nhead"><h2>${esc(s.title)}</h2>${s.feed ? `<a class="link" href="${esc(s.feed)}" target="_blank" rel="noreferrer" style="font-size:12px">المزيد ›</a>` : ''}</div>
    ${s.ok && s.items.length ? s.items.map((i) => `<a class="newsitem" href="${esc(i.link)}" target="_blank" rel="noreferrer">
        <div class="ntitle">${esc(i.title)}</div>
        <div class="nmeta">${esc(i.publisher || 'جوجل نيوز')}${i.published ? ' · ' + esc(sincePublished(i.published)) : ''}</div></a>`).join('')
      : `<div class="empty">${s.ok ? 'مفيش أخبار في الموضوع ده دلوقتي' : 'مش متاح دلوقتي'}</div>`}
  </section>`;
  shell('news', `
  <div class="mnav"><a class="link" href="#/today" style="font-size:14px">‹ الرئيسية</a><b>الأخبار</b><span style="width:52px"></span></div>
  <div class="sub" style="margin:2px 2px 10px">بيتحدث كل ساعة على السيرفر، وكل خبر مكتوب تحته مصدره ووقت نشره.</div>
  ${d.sections.map(sec).join('')}
  <div class="sub" style="text-align:center;margin:4px 0 22px">المصدر: جوجل نيوز (آر إس إس)، من غير مفتاح ولا حساب.</div>`);
}

// ---------- مواقيت الصلاة: الخمس صلوات والشروق، والتنبيه اختياري ----------
async function prayerView() {
  const d = await api('GET', '/api/prayer');
  shell('prayer', `
  <div class="mnav"><a class="link" href="#/today" style="font-size:14px">‹ الرئيسية</a><b>مواقيت الصلاة</b><span style="width:52px"></span></div>
  <section class="card"><h2>${d.next.day === 'tomorrow' ? 'فجر بكرة' : 'الصلاة الجاية'}</h2>
    <div class="pnext"><span class="who">${d.next.name}</span><span class="at">${d.next.at}</span></div>
    <div class="sub">${waitLine(d.next.in_minutes)} · ${esc(d.city)}</div>
  </section>
  <section class="card"><h2>مواقيت النهارده</h2>
    ${d.list.map((p) => `<div class="row ${p.key === d.next.key ? 'now' : ''}"><div><div class="t">${p.name}</div></div><div><b>${p.at}</b></div></div>`).join('')}
    <div class="row"><div><div class="t">الشروق</div><div class="m">آخر وقت الفجر</div></div><div><b>${d.times.sunrise}</b></div></div>
  </section>
  <section class="card"><h2>التنبيه</h2>
    <label class="switch"><span class="lbl">نبّهني على كل صلاة</span><input type="checkbox" id="pr" ${d.remind ? 'checked' : ''}></label>
    <div class="sub">إشعار على الموبايل وقت كل صلاة، حتى لو البرنامج مقفول.</div>
    <div class="leads"><span class="lbl">قبل الصلاة بـ</span><select id="plead">${[0, 5, 10, 15, 20].map((n) => `<option value="${n}" ${Number(d.lead) === n ? 'selected' : ''}>${n === 0 ? 'وقت الأذان' : n + ' دقيقة'}</option>`).join('')}</select></div>
    <div class="sub" style="margin-top:8px">${d.remind ? 'التنبيه شغال.' : 'التنبيه مقفول. المواقيت بتظهر في الرئيسية وفي الشاشة دي على طول، من غير إشعار.'}</div>
  </section>
  <section class="card"><h2>إزاي بتحسب</h2>
    <div class="sub">محسوبة على السيرفر لإسكندرية بطريقة ${esc(d.method)}: الفجر 19.5°، العشاء 17.5°، والعصر على ظل المثل. مافيش أي طلب لموقع بره، فبتشتغل والنت مقطوع.</div>
    <div class="sub" style="margin-top:8px">بينها وبين تقويم الهيئة اللي على الموبايل دقيقة أو دقيقتين (تلاتة في أقصى حال)، وهي دايمًا بعده مش قبله، وفوق كده وقت بداية كل صلاة متأخّر دقيقة احتياطًا. لو بتتبع أذان مسجد معيّن، خد وقته منه.</div>
  </section>`);
  const pr = document.getElementById('pr');
  pr.onchange = () => act(async () => { await api('PUT', '/api/prefs', { key: 'prayer_remind', value: pr.checked }); toast(pr.checked ? 'التنبيه شغال' : 'التنبيه اتقفل'); render(); });
  document.getElementById('plead').onchange = (e) => act(async () => { await api('PUT', '/api/prefs', { key: 'prayer_lead', value: Number(e.target.value) }); toast('اتحفظ'); render(); });
}

// ---------- السيرفر: أرقام اللابتوب اللي البرنامج نفسه شغال عليه ----------
// كل حاجة هنا من رد واحد بيجي من الـ webhook بتاع بوت n8n على السيرفر. الشاشة بتسأل عنه
// كل ٢٠ ثانية وهي مفتوحة، ولو الرد وقف أو جاله مشكلة بتقول كده بدل ما تعرض رقم قديم كأنه دلوقتي.
const srvGB = (n) => nf.format(Math.round((Number(n || 0) / 1e9) * 10) / 10);
// العد بالعربي: يوم/يومين/٣ أيام، مش «2 يوم»
const arCount = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${nf.format(n)} ${few}` : `${nf.format(n)} ${many}`);
const srvUptime = (s) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(arCount(d, 'يوم', 'يومين', 'أيام', 'يوم'));
  if (h) parts.push(arCount(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة'));
  if (!d && !h && m) parts.push(arCount(m, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة'));
  return parts.length ? `شغال من ${parts.slice(0, 2).join(' و')}` : 'شغال دلوقتي';
};
const srvAge = (s) => (s < 45 ? 'دلوقتي' : s < 3600 ? `قبل ${nf.format(Math.round(s / 60))} دقيقة` : `قبل ${nf.format(Math.round(s / 3600))} ساعة`);
const srvLevel = (pct, warn, bad) => (pct >= bad ? 'bad' : pct >= warn ? 'warn' : '');
const SRV_DISK = { '/': 'الديسك الرئيسي', '/home': 'ملفات البيت', '/mnt/hdd': 'الهارد الخارجي' };
const SRV_STATE = { running: 'شغال', exited: 'واقف', restarting: 'بيعيد التشغيل', paused: 'موقوف', created: 'لسه ما اشتغلش', dead: 'مات', removing: 'بيتشال' };
// حالة الكونتينر من دوكر بالإنجليزي (Up 3 hours / Exited (1) 4 hours ago) بتتقال بالعربي،
// واللي مش معروف بيتقال زي ما هو بدل ما يتخمّن
const SRV_UNIT = {
  second: ['ثانية', 'ثانيتين', 'ثواني', 'ثانية'], minute: ['دقيقة', 'دقيقتين', 'دقايق', 'دقيقة'],
  hour: ['ساعة', 'ساعتين', 'ساعات', 'ساعة'], day: ['يوم', 'يومين', 'أيام', 'يوم'],
  week: ['أسبوع', 'أسبوعين', 'أسابيع', 'أسبوع'], month: ['شهر', 'شهرين', 'شهور', 'شهر'],
};
const srvSpan = (txt) => {
  const s = String(txt || '').trim();
  const m = /^(\d+) (second|minute|hour|day|week|month)s?$/.exec(s);
  if (m) { const u = SRV_UNIT[m[2]]; return arCount(Number(m[1]), u[0], u[1], u[2], u[3]); }
  if (/^About an? hour$/.test(s)) return 'ساعة تقريبًا';
  if (/^About an? minute$/.test(s)) return 'دقيقة تقريبًا';
  if (/^Less than a second$/.test(s)) return 'أقل من ثانية';
  return s;
};
const srvBoxText = (c) => {
  const s = String(c.status || '');
  if (c.state === 'running') { const m = /^Up (.+)$/.exec(s); return m ? `شغال من ${srvSpan(m[1])}` : 'شغال'; }
  const ex = /^Exited \((\d+)\)(?: (.+) ago)?$/.exec(s);
  if (ex) return `وقف بكود ${ex[1]}${ex[2] ? ` من ${srvSpan(ex[2])}` : ''}`;
  const rs = /^Restarting \((\d+)\)(?: (.+) ago)?$/.exec(s);
  if (rs) return `بيعيد التشغيل${rs[2] ? ` من ${srvSpan(rs[2])}` : ''}`;
  return `${SRV_STATE[c.state] || c.state}${s ? ' · ' + s : ''}`;
};
const srvBar = (pct, lvl) => `<div class="bar ${lvl}"><i style="width:${Math.max(0, Math.min(100, Number(pct) || 0))}%"></i></div>`;

function srvHtml(d) {
  if (!d.ok) {
    return `<div class="warnbox">${esc(d.why)}</div>
      <section class="card"><h2>إزاي تظبطها</h2>
        <div class="sub">الأرقام بتيجي من الـ webhook بتاع بوت n8n على السيرفر. الخطوات دي مرة واحدة:</div>
        ${(d.steps || []).map((step, i) => `<div class="srvrow"><span class="step">${nf.format(i + 1)}</span><span class="n" style="white-space:normal;font-weight:500;font-size:13.5px;line-height:1.6">${esc(step.text)}
          ${step.cmd ? `<pre class="cmd" dir="ltr" style="margin-top:8px">${esc(step.cmd)}</pre>` : ''}</span></div>`).join('')}
        ${d.detail ? `<pre class="cmd" dir="ltr">${esc(d.detail)}</pre>` : ''}
      </section>`;
  }
  const h = d.host || {}, cpu = d.cpu || {}, mem = d.mem || null;
  const cores = Array.isArray(cpu.per_core) ? cpu.per_core : [];
  const load = Array.isArray(h.load) ? h.load : [0, 0, 0];
  const down = Number(d.containers_down) || 0;
  const boxes = (d.containers || []).slice().sort((a, b) => (a.state === 'running') - (b.state === 'running') || String(a.name).localeCompare(String(b.name)));
  const memPct = mem && mem.total ? (mem.used / mem.total) * 100 : 0;
  const temp = d.temp_max;
  const hot = temp == null ? '' : temp >= 80 ? 'bad' : temp >= 70 ? 'warn' : '';
  const others = (d.temps || []).filter((t) => t.c !== temp).slice(0, 4);
  return `
  ${d.stale ? `<div class="warnbox">القراءة وقفت: آخر قراءة ${srvAge(d.age_s)}. اللي بيقرا على السيرفر ممكن يكون واقف، وجرّب الأمر ده على السيرفر:</div>
    <pre class="cmd" dir="ltr" style="margin-bottom:12px">sudo systemctl restart megaheds-monitor</pre>` : ''}
  <section class="card">
    <div class="srvhero"><span class="dot ${down ? 'bad' : d.docker_error ? 'warn' : ''}"></span>
      <div><div class="srvstate ${down ? 'bad' : ''}">${down ? (down === 1 ? 'فيه كونتينر واقف' : down === 2 ? 'فيه كونتينرين واقفين' : `فيه ${nf.format(down)} كونتينرات واقفة`) : d.docker_error ? 'حالة الكونتينرات مش معروفة' : 'كل حاجة شغالة'}</div>
      <div class="sub">${esc(h.name || 'السيرفر')} · ${srvUptime(Number(h.uptime_s) || 0)}</div></div>
    </div>
    <div class="srvmeta"><div><b dir="ltr" style="unicode-bidi:isolate">${esc(h.kernel || '—')}</b>النواة</div><div><b>${nf.format(Number(h.cores) || 0)}</b>أنوية</div><div><b>${srvAge(d.age_s)}</b>آخر قراءة</div></div>
  </section>
  <section class="card"><h2>المعالج</h2>
    <div class="srvbig">${nf.format(Math.round(Number(cpu.pct || 0) * 10) / 10)}<small>%</small></div>
    ${srvBar(cpu.pct, srvLevel(cpu.pct, 80, 95))}
    <div class="srvmeta"><div><b>${nf.format(load[0])}</b>حمل دقيقة</div><div><b>${nf.format(load[1])}</b>٥ دقايق</div><div><b>${nf.format(load[2])}</b>١٥ دقيقة</div></div>
    ${cores.length ? `<div class="srvcores" aria-hidden="true">${cores.map((c) => `<i style="--h:${Math.max(2, Math.min(100, Number(c) || 0))}%"></i>`).join('')}</div>` : ''}
    ${cores.length ? `<div class="sub" style="margin-top:6px">كل عمود نواة، وارتفاعه قد إيه هي مشغولة.</div>` : ''}
  </section>
  <section class="card"><h2>الرام</h2>
    ${mem ? `<div class="srvbig">${srvGB(mem.used)}<small>من ${srvGB(mem.total)} جيجا</small></div>
      ${srvBar(memPct, srvLevel(memPct, 85, 95))}
      <div class="sub" style="margin-top:8px">فاضي ${srvGB(mem.avail)} جيجا${mem.swap_total ? ` · سواب ${srvGB(mem.swap_used)} من ${srvGB(mem.swap_total)}` : ' · مفيش سواب'}</div>`
      : '<div class="empty">الرام ما اتقريتش</div>'}
  </section>
  <section class="card"><h2>الديسك</h2>
    ${(d.disks || []).length ? d.disks.map((k) => `<div class="disk">
      <div class="dtop"><span>${esc(SRV_DISK[k.mount] || k.mount)} <span class="sub" dir="ltr">${esc(k.mount)}</span></span><b>${nf.format(Math.round(k.pct))}%</b></div>
      ${srvBar(k.pct, srvLevel(k.pct, 85, 93))}
      <div class="sub">${srvGB(k.used)} من ${srvGB(k.total)} جيجا · فاضل ${srvGB(k.avail)} جيجا</div>
    </div>`).join('') : '<div class="empty">مفيش ديسك اتقرا</div>'}
    ${(d.missing || []).includes('/mnt/hdd') ? `<div class="sub" style="margin-top:10px;color:var(--gold)">الهارد الخارجي (/mnt/hdd) مش مربوط في n8n، فمساحته مش ظاهرة. ضيف السطر ده لخدمة n8n في <span dir="ltr" style="unicode-bidi:isolate">docker-compose</span>:</div>
      <pre class="cmd" dir="ltr" style="margin-top:8px">- /mnt/hdd:/host/mnt/hdd:ro</pre>` : ''}
  </section>
  <section class="card"><h2>الحرارة</h2>
    ${temp == null ? '<div class="empty">مفيش حساس حرارة بيرد على السيرفر</div>' : `
      <div class="srvbig ${hot}">${nf.format(Math.round(temp * 10) / 10)}<small>°C</small></div>
      <div class="sub">${esc(d.temp_label || 'أعلى حساس')}${temp >= 80 ? ' · سخن، شوف الهوا' : temp >= 70 ? ' · بقى دافي' : ''}</div>
      ${others.length ? `<div class="srvmeta">${others.map((t) => `<div><b>${nf.format(Math.round(t.c))}°</b>${esc(t.label)}</div>`).join('')}</div>` : ''}`}
  </section>
  <section class="card"><h2>الكونتينرات</h2>
    ${d.docker_error ? `<div class="warnbox" dir="auto">${esc(d.docker_error)}</div>` : ''}
    ${boxes.length ? `<div class="sub" style="margin-bottom:2px">${nf.format(boxes.length - down)} شغال من ${nf.format(boxes.length)}</div>
      ${boxes.map((c) => `<div class="srvrow ${c.state === 'running' ? '' : 'off'}"><span class="dot ${c.state === 'running' ? '' : c.state === 'restarting' ? 'warn' : 'bad'}"></span>
        <span class="n">${esc(c.name)}</span>
        <span class="s">${esc(srvBoxText(c))}</span></div>`).join('')}`
      : (d.docker_error ? '' : '<div class="empty">مفيش كونتينرات</div>')}
  </section>
  <div class="sub" style="text-align:center;margin:6px 0 22px">بيتقرأ من السيرفر عبر بوت n8n، والشاشة بتسأل كل ٢٠ ثانية وهي مفتوحة.</div>`;
}

async function serverView() {
  shell('server', `<div class="mnav"><a class="link" href="#/today" style="font-size:14px">‹ الرئيسية</a><b>السيرفر</b><button class="link" id="srvrefresh" style="font-size:13px">حدّث</button></div>
  <div id="srv"><div class="sub" style="text-align:center;padding:16px 0">بيقرا…</div></div>`);
  const box = document.getElementById('srv');
  const load = async () => {
    let d;
    try { d = await api('GET', '/api/server'); }
    catch (e) { box.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
    box.innerHTML = srvHtml(d);
  };
  await load();
  document.getElementById('srvrefresh').onclick = () => act(load);
  clearInterval(state.poll);
  state.poll = setInterval(() => {
    if (!location.hash.startsWith('#/server')) return clearInterval(state.poll);
    load();
  }, 20000);
}

// ---------- chat ----------
async function chatView() {
  state.unread = 0;   // فتح الشات هو الإشارة: النقطة الحمرا بتختفي
  let last = 0;
  const draw = (d, first) => {
    const box = document.getElementById('msgs'); if (!box) return;
    const near = first || box.scrollHeight - window.scrollY - window.innerHeight < 160;
    box.insertAdjacentHTML('beforeend', d.messages.map((m) => `<div class="msg ${m.user_id === state.me.id ? 'me' : ''}">${m.user_id === state.me.id ? '' : `<div class="who">${esc(d.people[m.user_id] || '')}</div>`}${m.need_title ? `<span class="about">عن: ${esc(m.need_title)}</span>` : ''}${esc(m.body)}<time>${timeFmt(m.ts)}</time></div>`).join(''));
    if (d.messages.length) last = d.messages[d.messages.length - 1].id;
    if (near) window.scrollTo(0, document.body.scrollHeight);
  };
  shell('chat', `<div class="chat" id="msgs"></div>
  <form class="composer" id="cf">${state.chatAbout ? `<div class="tag">عن: ${esc(state.chatAbout.title)} <button type="button" class="link" id="untag" style="padding:0 6px;min-height:0">شيل</button></div>` : ''}<input name="body" placeholder="اكتب رسالة" autocomplete="off" required maxlength="1000"><button class="btn" type="submit">إرسال</button></form>`);
  const first = await api('GET', '/api/messages'); if (!first.messages.length) document.getElementById('msgs').innerHTML = '<div class="empty" id="none">ابدأ المحادثة</div>';
  draw(first, true);
  const ut = document.getElementById('untag'); if (ut) ut.onclick = () => { state.chatAbout = null; render(); };
  document.getElementById('cf').onsubmit = (e) => { e.preventDefault(); const f = e.target; const body = f.body.value.trim(); if (!body) return;
    act(async () => { await api('POST', '/api/messages', { body, need_id: state.chatAbout?.id }); f.body.value = ''; const n = document.getElementById('none'); if (n) n.remove(); draw(await api('GET', `/api/messages?after=${last}`), true); }); };
  // no push in phase 1: new messages show up while the chat is open, or next time the app is opened
  clearInterval(state.poll); state.poll = setInterval(() => { if (!location.hash.startsWith('#/chat')) return clearInterval(state.poll);
    api('GET', `/api/messages?after=${last}`).then((d) => { if (d.messages.length) { const n = document.getElementById('none'); if (n) n.remove(); draw(d, false); } }).catch(() => {}); }, 5000);
}

// ---------- phase 2: appointments, wird and memorisation, adhkar, coffee, her private screen ----------
const KIND_AR = { training: 'تمرين', nursery: 'حضانة', other: 'موعد', wird: 'ورد', quran: 'حفظ', medication: 'دوا' };
const DAY_AR = { sat: 'السبت', sun: 'الأحد', mon: 'الاتنين', tue: 'الثلاثاء', wed: 'الأربعاء', thu: 'الخميس', fri: 'الجمعة' };
const DAY_ORDER = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];
const daysLabel = (days) => (days.includes('daily') ? 'كل يوم' : DAY_ORDER.filter((d) => days.includes(d)).map((d) => DAY_AR[d]).join('، '));
const dayChips = () => `<div class="days">${DAY_ORDER.map((d) => `<label><input type="checkbox" name="days" value="${d}"><span>${DAY_AR[d]}</span></label>`).join('')}<button type="button" class="link" data-all="1" style="font-size:13px">كل يوم</button></div>`;
const wireDays = (form) => { const all = form.querySelector('[data-all]'); if (!all) return; all.onclick = () => { const boxes = [...form.querySelectorAll('input[name=days]')]; const every = boxes.every((b) => b.checked); boxes.forEach((b) => { b.checked = !every; }); }; };
const pickedDays = (form) => [...form.querySelectorAll('input[name=days]:checked')].map((x) => x.value);
const routineRow = (r, { withDays } = {}) => {
  const mine = r.user_id === state.me.id;
  return `<div class="need ${r.done ? 'done' : ''}"><button class="check ${r.done ? 'on' : ''}" data-tick="${r.id}" ${mine ? '' : 'disabled style="opacity:.45"'}>${r.done ? '✓' : ''}</button>
    <div class="body"><div class="t">${esc(r.title)} ${r.private ? '<span class="pill">خاص</span>' : ''}</div>
    <div class="m">${esc(r.who)}${r.at ? ' · ' + r.at : ''}${r.detail ? ' · ' + esc(r.detail) : ''}${withDays ? ' · ' + (r.every_days ? `كل ${r.every_days} أيام` : daysLabel(r.days)) : ''}</div></div></div>`;
};
function bindTicks(root, after) {
  root.querySelectorAll('[data-tick]').forEach((b) => {
    b.onclick = () => act(async () => {
      const done = !b.classList.contains('on');
      await api('POST', `/api/routines/${b.dataset.tick}/tick`, { done });
      after ? after() : render();
    });
  });
}

// ---------- reminders ----------
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// inside the phone app there is no Notification API at all: the shell raises them natively, so the page
// asks it instead of deciding it is an unsupported browser
const shellNotify = () => { try { return window.MHNotify && window.MHNotify.supported && window.MHNotify.supported() ? window.MHNotify : null; } catch { return null; } };
// the shell's own account of the reminder chain: is the service asking, and what did the server answer.
// Shown under التنبيهات, because a reminder that stopped asking looks exactly like one with nothing to say.
async function shellDiag() {
  const sn = shellNotify();
  if (!sn || !sn.diag) return '';
  let d = null;
  try { d = JSON.parse(String(sn.diag() || '{}')); } catch { return ''; }
  const hm = (ms) => { if (!ms) return ''; const t = new Date(Number(ms)); return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`; };
  const bits = [d.run ? (d.start ? `الخدمة شغالة من ${hm(d.start)}` : 'الخدمة شغالة') : 'الخدمة واقفة'];
  if (!d.perm) bits.push('إذن الإشعارات مش مدّي');
  else if (!d.allowed) bits.push('إشعارات التطبيق مقفولة من أندرويد');
  const n = Number(d.n) || 0;
  const howMany = n === 0 ? 'مفيش حاجة مستنية' : n === 1 ? 'تذكير واحد مستني' : n === 2 ? 'تذكيرين مستنيين' : n <= 10 ? `${n} تذكيرات مستنية` : `${n} تذكير مستني`;
  if (d.at) bits.push(d.code === 200 ? `آخر سؤال للسيرفر ${hm(d.at)} · ${howMany}` : `آخر محاولة ${hm(d.at)} · ${d.err || 'مفيش رد'}`);
  else bits.push('لسه مسألش السيرفر ولا مرة');
  return bits.join(' · ');
}
// التذكير اللي وقته عدّى قبل ما الموبايل يسأل: بيتقال على الشاشة بدل ما يختفي،
// إلا لو هو قارا الأذكار خلاص — ساعتها مفيش حاجة فاتته
function missedLine(missed, read) {
  const m = (missed || []).filter((x) => String(x.key).startsWith('adhkar:') && !(read || {})[String(x.key).split(':')[1]]);
  if (!m.length) return '';
  return `<div class="sub" style="margin-top:6px;color:var(--ink2)">فات النهارده: ${m.map((x) => `${x.title} · وقتها ${x.at} لغاية ${x.until}`).join(' · ')}</div>`;
}
const urlB64 = (s) => { const pad = '='.repeat((4 - (s.length % 4)) % 4); const b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...b].map((c) => c.charCodeAt(0))); };
async function pushState() {
  const sn = shellNotify();
  if (sn) {
    const st = String(sn.state());
    if (st === 'on') return { on: true, why: 'شغالة في التطبيق، وبتوصل والبرنامج مقفول.' };
    if (st === 'blocked') return { on: false, why: 'مفعّلة في التطبيق، بس أندرويد رافض إشعاراته. افتح إعدادات الموبايل ← التطبيقات ← Megahed\'s Home ← الإشعارات واسمح بها.' };
    // مفعّلة، بس الخدمة نفسها مش شغالة: مفيش حاجة بتسأل السيرفر، فمفيش تذكير بيوصل
    if (st === 'stalled') return { on: false, why: 'مفعّلة، بس خدمة التذكيرات واقفة دلوقتي. دوس «شغّل» وهترجع تسأل السيرفر كل دقيقة.' };
    return { on: false, why: 'لسه متفعّلتش في التطبيق.' };
  }
  // a plain http address on the home network is not a secure context: no service worker, no push,
  // no install. Say that plainly instead of blaming the browser.
  if (!window.isSecureContext) return { on: false, why: 'الإشعارات والتركيب محتاجين https. من الشبكة البرنامج بيفتح عادي، بس عشان التنبيهات توصلك افتحه من لينك تيلسكيل.' };
  if (!pushSupported()) return { on: false, why: 'المتصفح ده مش بيدعم الإشعارات.' };
  if (Notification.permission === 'denied') return { on: false, why: 'الإشعارات مرفوضة من إعدادات الموبايل. افتح إعدادات الموقع وفعّلها.' };
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return sub ? { on: true, why: 'هتوصلك حتى لو البرنامج مقفول.' } : { on: false, why: 'لسه متفعّلتش على الجهاز ده.' };
  } catch { return { on: false, why: 'لسه متفعّلتش على الجهاز ده.' }; }
}
async function enablePush() {
  const sn = shellNotify();
  if (sn) { await handTokenToShell(); sn.enable(); toast('التنبيهات اتفعّلت'); return; }
  if (!pushSupported()) throw new Error('المتصفح ده مش بيدعم الإشعارات');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('محتاج توافق على الإشعارات');
  const { key } = await api('GET', '/api/push/key');
  if (!key) throw new Error('الإشعارات مش متظبطة على السيرفر');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(key) }));
  await api('POST', '/api/push/subscribe', { subscription: sub.toJSON() });
  toast('التنبيهات اتفعّلت');
}
async function disablePush() {
  const sn = shellNotify();
  if (sn) { sn.disable(); toast('اتقفلت على الجهاز ده'); return; }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) { await api('DELETE', '/api/push/subscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
  toast('اتقفلت على الجهاز ده');
}

async function adhkarView() {
  const d = await api('GET', '/api/adhkar' + (state.adhkarPart ? `?part=${state.adhkarPart}` : ''));
  state.adhkarPart = d.part;
  const key = `mh-dhikr-${state.me.id}-${new Date().toISOString().slice(0, 10)}-${d.part}`;
  let counts = {}; try { counts = JSON.parse(localStorage.getItem(key) || '{}'); } catch { counts = {}; }
  shell('adhkar', `
  <div class="mnav"><a class="link" href="#/today" style="font-size:14px">‹ الرئيسية</a><b>أذكار ${d.part === 'morning' ? 'الصباح' : 'المساء'}</b><span style="width:52px"></span></div>
  <div class="seg"><button data-p="morning" class="${d.part === 'morning' ? 'on' : ''}">الصباح</button><button data-p="evening" class="${d.part === 'evening' ? 'on' : ''}">المساء</button></div>
  <div class="sub" style="text-align:center;margin:2px 0 14px">${d.part === 'morning' ? 'الشروق' : 'المغرب'} ${d.times[d.part === 'morning' ? 'sunrise' : 'maghrib']} · خلّصت ${d.items.filter((it, i) => (counts[i] || 0) >= it.count).length} من ${d.items.length}</div>
  ${d.items.map((it, i) => { const c = Math.min(it.count, counts[i] || 0); return `<section class="card dhikr ${c >= it.count ? 'done' : ''}" data-i="${i}">
    <h2>${esc(it.title)}</h2><div class="text">${esc(it.text)}</div>
    ${it.note ? `<div class="sub">${esc(it.note)}</div>` : ''}
    <div class="meta"><span class="count">${nf.format(c)} / ${nf.format(it.count)}</span><button class="btn alt sm" data-tap="${i}">عدّ</button></div></section>`; }).join('')}
  <div class="sub" style="text-align:center;margin:4px 0 22px">أذكار الصباح والمساء كاملة، بنفس الصياغة والتكرار من حصن المسلم.</div>`);
  $app.querySelectorAll('.seg [data-p]').forEach((b) => { b.onclick = () => { state.adhkarPart = b.dataset.p; render(); }; });
  $app.querySelectorAll('[data-tap]').forEach((b) => {
    b.onclick = () => {
      const i = Number(b.dataset.tap); const it = d.items[i];
      const c = Math.min(it.count, (counts[i] || 0) + 1); counts[i] = c;
      try { localStorage.setItem(key, JSON.stringify(counts)); } catch { /* private mode */ }
      const card = b.closest('.dhikr');
      card.querySelector('.count').textContent = `${nf.format(c)} / ${nf.format(it.count)}`;
      if (c >= it.count) { card.classList.add('done'); b.textContent = 'خلص'; b.classList.add('busy-none'); b.disabled = true; }
    };
  });
}



// ---------- account: your identity, her invite, the backup, signing out ----------
async function accountView() {
  const me = await api('GET', '/api/me');
  const ps = await pushState();
  const missed = state.missed || [];
  shell('account', `
  <div class="mnav"><b>حسابك</b><span></span></div>
  <section class="card"><h2>التنبيهات</h2>
    <div class="row" style="border:0;padding:0"><div><div class="t">${ps.on ? 'شغالة على الجهاز ده' : 'مقفولة'}</div><div class="m">${ps.on ? 'بتوصل والبرنامج مقفول.' : ps.why}</div></div>
    ${ps.on ? '<button class="btn alt sm" id="pushtest">تجربة</button><button class="link" id="pushoff" style="color:var(--ink2);font-size:13px">اقفل</button>' : '<button class="btn alt sm" id="pushon">شغّل</button>'}</div>
    <div class="sub" id="pushdiag" style="margin-top:8px"></div>
    ${missedLine(missed, (() => { try { return JSON.parse(localStorage.getItem(`mh-adhkar-${state.me.id}-${cairoNow()}`) || '{}'); } catch { return {}; } })())}
    <div class="sub" id="alarmline" style="margin-top:8px"></div>
  </section>
  <section class="card"><h2>${esc(me.name)}</h2>
    <div class="sub">${me.role === 'owner' ? 'صاحب البيت' : 'فرد في البيت'} · ${esc(me.members.map((m) => m.name).join(' · '))}</div>
    ${me.phone ? `<div class="sub" dir="ltr" style="text-align:end">${esc(me.phone.replace('+20', '0'))}</div>` : ''}
  </section>
  <section class="card"><h2>غيّر الباسورد</h2>
    <div class="sub">${me.weak
      ? 'باسوردك الحالي ٤ أرقام، وبيتقبل من شبكة البيت أو تيلسكيل بس — مش من النت العادي. غيّره لـ٨ حروف على الأقل وهتدخل من أي مكان.'
      : 'بعد التغيير، أي جهاز تاني داخل بحسابك بيخرج ويسجّل دخول من جديد.'}</div>
    <input id="pwold" type="password" placeholder="الباسورد الحالي" autocomplete="current-password" dir="auto">
    <input id="pwnew" type="password" placeholder="الباسورد الجديد (٨ حروف على الأقل)" autocomplete="new-password" dir="auto" style="margin-top:8px">
    <button class="btn alt sm" id="pwgo" style="margin-top:10px">غيّره</button>
  </section>
  ${me.role === 'owner' ? `<section class="card"><h2>المدام</h2><div class="sub">كود لمرة واحدة، صالح ٣ أيام. هي تفتح نفس اللينك وتدوس «عندي كود دعوة».</div><div id="invbox"></div><button class="btn alt sm" id="inv" style="margin-top:10px">اعمل كود دعوة</button></section>` : ''}
  ${me.role === 'owner' ? `<section class="card"><h2>نسخة احتياطية</h2><div class="sub">ملف واحد فيه كل حاجة: فلوسك وحساباتك، حساب المدام، الاحتياجات، الشات والعادات. نزّله واحفظه بره الموبايل.</div><a class="btn alt sm" href="/api/export" download style="display:inline-block;margin-top:10px;text-decoration:none">نزّل نسخة</a><div class="sub" style="margin-top:8px">الرجوع منه بيتم من السيرفر بالأمر المكتوب في README.</div></section>` : ''}
  <section class="card"><h2>التطبيق</h2><div class="sub" id="appup">بيجيب…</div></section>
  <section class="card"><h2>الأجهزة اللي داخلة</h2><div id="devices" class="sub">بيجيب…</div></section>
  <section class="card"><h2>خروج</h2><button class="btn ghost" id="logout">خروج من الجهاز ده</button>
    <div class="sub" style="margin-top:8px">الخروج بيلغي توكن الجهاز ده كمان، فمش هيرجع يدخّلك لوحده.</div></section>`);
  const pdl = document.getElementById('pushdiag');
  if (pdl) shellDiag().then((line) => { if (line && pdl.isConnected) pdl.textContent = line; });
  // التطبيق: رقم البناء اللي على الموبايل، واللي على السيرفر، والتحديث من جوّه البرنامج نفسه
  const upBox = document.getElementById('appup');
  if (upBox) {
    const sh = typeof window !== 'undefined' ? window.MHUpdater : null;
    let st = null; try { st = sh ? JSON.parse(String(sh.state() || '{}')) : null; } catch { st = null; }
    let srv = null; try { srv = await api('GET', '/api/app/version'); } catch { srv = null; }
    const cur = st && st.current ? Number(st.current) : null;
    const latest = srv && srv.available ? Number(srv.code) : null;
    const newer = cur != null && latest != null && latest > cur;
    upBox.innerHTML = (cur != null
      ? `اللي على الموبايل: <b>${esc(String(cur))}</b>${st.id ? ` (${esc(String(st.id))})` : ''}`
      : 'رقم البناء بيبان جوّه التطبيق. من المتصفح مفيش نسخة على الجهاز ده تتحدّث.')
      + (latest != null ? `<br>اللي على السيرفر: <b>${esc(String(latest))}</b>` : '')
      + (newer ? '<br>فيه نسخة أحدث جاهزة.' : (cur != null && latest != null ? '<br>إنت على آخر نسخة.' : ''));
    if (newer && sh) {
      const b = document.createElement('button');
      b.className = 'btn alt sm'; b.id = 'appupd'; b.textContent = 'حدّث التطبيق'; b.style.marginTop = '10px';
      b.onclick = () => {
        const r = String(sh.install() || '');
        toast(r === 'downloading' ? 'بنزّل النسخة الجديدة، وشاشة التسطيب هتفتح لوحدها' :
          r === 'perm' ? 'أندرويد محتاج إذن مرة واحدة: اسمح لـ Megahed\'s Home إنه يثبّت تطبيقات، وبعد كده كل التحديثات بتعدي' :
          r === 'current' ? 'إنت على آخر نسخة' :
          r === 'noauth' ? 'سجّل دخول الأول' : 'التحديث مش عارف يبدأ دلوقتي');
      };
      upBox.after(b);
    }
  }
  // المنبّهات: التذكيرات بقت منبّهات دقيقة في أندرويد، واللي بيمنعها بيبان هنا بالاسم
  const alBox = document.getElementById('alarmline');
  if (alBox) {
    const sn = shellNotify();
    if (!sn || typeof sn.alarms !== 'function') alBox.textContent = 'المنبّهات الدقيقة جوّه التطبيق بس.';
    else {
      let a = {}; try { a = JSON.parse(String(sn.alarms() || '{}')); } catch { a = {}; }
      const when = a.next ? time12(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(a.next))) : '';
      const bits = [a.n ? `${a.n} منبّه محجوز${when ? ` · أقربها ${when}` : ''}` : 'مفيش منبّه محجوز دلوقتي'];
      if (a.exact_allowed === false) bits.push('أندرويد مش مدّي إذن المنبّهات الدقيقة، فالتذكير ممكن يتأخر دقايق');
      if (a.battery_ok === false) bits.push('تحسين البطارية ممكن يقفل الخدمة في الخلفية');
      alBox.innerHTML = bits.map((b, i) => `<div${i ? ' style="color:var(--gold);margin-top:4px"' : ''}>${esc(b)}</div>`).join('');
      if (a.exact_allowed === false) {
        const b = document.createElement('button');
        b.className = 'btn alt sm'; b.textContent = 'اسمح بالمنبّهات الدقيقة'; b.style.marginTop = '10px';
        b.onclick = () => { try { sn.askExact(); } catch { toast('من إعدادات الموبايل: التطبيقات ← Megahed\'s Home ← المنبّهات والتذكيرات'); } };
        alBox.after(b);
      }
      if (a.battery_ok === false) {
        const b = document.createElement('button');
        b.className = 'btn alt sm'; b.textContent = 'اسمح بالبطارية'; b.style.marginTop = '10px';
        b.onclick = () => { try { sn.askBattery(); } catch { toast('من إعدادات الموبايل: البطارية ← بدون قيود'); } };
        alBox.after(b);
      }
    }
  }
  const pwgo = document.getElementById('pwgo');
  if (pwgo) pwgo.onclick = () => act(async () => {
    const old = String((document.getElementById('pwold') || {}).value || '');
    const nw = String((document.getElementById('pwnew') || {}).value || '');
    if (!old || !nw) { toast('اكتب الباسورد القديم والجديد'); return; }
    await api('POST', '/api/password', { old, new: nw });
    toast('اتغيّر. سجّل دخول تاني بالباسورد الجديد.');
    state.me = null; go('#/');
  });
  const pon = document.getElementById('pushon'); if (pon) pon.onclick = () => act(async () => { await enablePush(); render(); });
  const poff = document.getElementById('pushoff'); if (poff) poff.onclick = () => act(async () => { await disablePush(); render(); });
  const pt = document.getElementById('pushtest'); if (pt) pt.onclick = () => act(async () => {
    const sn = shellNotify();
    if (!sn) { toast('التجربة دي في التطبيق بس'); return; }
    const r = String(sn.test() || '');
    toast(r === 'sent' ? 'اتبعتت تجربة' :
      r === 'no_perm' ? 'أندرويد مش مدي للتطبيق إذن الإشعارات. افتح إعدادات الموبايل ← التطبيقات ← Megahed\'s Home ← الإشعارات واسمح بها.' :
      r === 'blocked' ? 'الإشعارات مقفولة من إعدادات الموبايل للتطبيق ده.' :
      r === 'channel_off' ? 'قناة التذكيرات مقفولة في إعدادات الإشعارات.' :
      r === 'no_exact' ? 'أندرويد مش مدّي إذن المنبّهات الدقيقة. افتح: إعدادات الموبايل ← التطبيقات ← Megahed\'s Home ← المنبّهات والتذكيرات ← اسمح.' : 'التجربة ماجاتش');
  });
  // الأجهزة: كل واحد بيتشال من هنا، والتوكن بتاعه بيبقى لاغي في الساعة دي
  api('GET', '/api/devices').then((d) => {
    const box = document.getElementById('devices');
    if (!box) return;
    box.innerHTML = d.devices.length ? d.devices.map((x) => `<div class="row" data-dev="${x.id}"><div><div class="t">${esc(x.label || 'جهاز')}</div>
        <div class="m">من ${esc(x.since)}${x.seen ? ' · آخر استخدام ' + esc(x.seen) : ''}${x.expired ? ' · منتهي' : ''}</div></div>
        <button class="link" data-devdel="${x.id}" style="color:var(--red);font-size:13px">شيله</button></div>`).join('') : 'مفيش أجهزة مسجلة';
    box.querySelectorAll('[data-devdel]').forEach((b) => { b.onclick = () => act(async () => { await api('DELETE', `/api/devices/${b.dataset.devdel}`); render(); }); });
  }).catch(() => { const box = document.getElementById('devices'); if (box) box.textContent = 'مش متاح دلوقتي'; });
  const iv = document.getElementById('inv');
  if (iv) iv.onclick = () => act(async () => { const r = await api('POST', '/api/invite'); document.getElementById('invbox').innerHTML = `<div class="big" dir="ltr" style="font-size:26px;margin-top:8px">${esc(r.code)}</div>`; });
  document.getElementById('logout').onclick = () => act(async () => {
    let dev = '';
    try { dev = window.MHToken && window.MHToken.get ? String(window.MHToken.get() || '') : ''; } catch { /* a browser has no shell */ }
    await api('POST', '/api/logout', { device_token: dev });
    // الشل ينسى التوكن كمان، وإلا أول فتحة بعد الخروج كانت هتدخّله تاني بنفس التوكن
    try { if (window.MHToken && window.MHToken.clear) window.MHToken.clear(); } catch { /* older shell */ }
    if (window.caches) await caches.delete('mh-data');
    state.me = null; go('#/login');
  });
}

// ---------- router ----------
async function render() {
  clearInterval(state.poll);
  // a notification carries its screen, e.g. #/adhkar?part=morning
  const raw = (location.hash || '#/today').replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const name = path || 'today';
  const params = new URLSearchParams(qs || '');
  if (name === 'adhkar' && params.get('part')) state.adhkarPart = params.get('part');
  try {
    if (!state.me) { try { state.me = await api('GET', '/api/me'); } catch { state.me = null; } }
    if (!state.me) return authView('login');
    if (name === 'login' || name === '') return go('#/today');
    await ({ today: todayView, money: moneyView, needs: needsView, chat: chatView, habits: appointmentsView, wants: wantsView, media: mediaView, adhkar: adhkarView, account: accountView, prayer: prayerView, news: newsView, server: serverView }[name] || todayView)();
    handTokenToShell();
  } catch (e) { $app.innerHTML = `<div class="auth"><h1>Megahed's Home</h1><div class="err">${esc(e.message)}</div><button class="btn" onclick="location.reload()">جرّب تاني</button></div>`; }
}
window.addEventListener('hashchange', render);

// ---------- install + self-update ----------
if ('serviceWorker' in navigator) {
  // the service worker hands the tap over as a message, so the open app moves to that screen
  navigator.serviceWorker.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.type !== 'route' || !d.url) return;
    const h = String(d.url).replace(/^.*#/, '#');
    if (location.hash === h) render(); else location.hash = h;
  });
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('/sw.js').then((reg) => { setInterval(() => reg.update(), 30 * 60e3); document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update(); }); }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had || reloaded) return; reloaded = true; location.reload(); }); // new version took over: reload into it
}
render();
