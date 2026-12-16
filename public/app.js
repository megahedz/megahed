// Megahed's Home - phase 1 client. Plain JS, no build step.
const $app = document.getElementById('app');
const state = { me: null, month: null, needsMonth: null, moneyMonth: null, chatAbout: null, poll: null, open: {}, adhkarPart: null, filesNeed: null, filesCat: null, pushOn: false, drawer: false };

// ---------- theme: follows the phone until a theme is picked by hand, then that choice sticks ----------
const THEME_KEY = 'mh-theme';
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const THEME_ICON = {
  auto: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none"/></svg>',
  dark: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>',
  light: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M18.8 5.2l-1.4 1.4M6.6 17.4l-1.4 1.4"/></svg>',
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
  if (b) { b.innerHTML = THEME_ICON[pref]; b.setAttribute('aria-label', THEME_LABEL[pref]); b.title = THEME_LABEL[pref]; }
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
  today: '<svg viewBox="0 0 24 24"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/></svg>',
  money: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/><circle cx="16" cy="14.5" r="1.2"/></svg>',
  needs: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  habits: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8.5 14.5l2 2 4-4"/></svg>',
  wants: '<svg viewBox="0 0 24 24"><path d="M6 8h12l-1.2 12H7.2z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/></svg>',
  media: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.5l5 2.5-5 2.5z"/></svg>',
  adhkar: '<svg viewBox="0 0 24 24"><path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5 6.6 6.6 0 0 1-8.5-8.5z"/></svg>',
  files: '<svg viewBox="0 0 24 24"><path d="M4 7h5l2 2.5h9V19H4z"/></svg>',
  private: '<svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
  account: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.5"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6"/><path d="M20 4l-8.5 8.5"/><path d="M18 14v5.5H5V6.5h5"/></svg>',
};
// the drawer's own buttons: every screen the app has, for whoever is looking
const MENU_SCREENS = [
  ['today', 'الرئيسية'], ['habits', 'المواعيد'], ['wants', 'الاحتياجات'], ['money', 'شهري'],
  ['media', 'الميديا'], ['adhkar', 'الأذكار'], ['files', 'الملفات'], ['private', 'الخاص'],
  ['chat', 'الشات'], ['account', 'الحساب'],
];
function shell(active, inner, { wide } = {}) {
  const screens = MENU_SCREENS.filter(([k]) => k !== 'money' || state.me.role === 'owner');
  // الرئيسية sits in the middle of the bar, and the bar keeps five slots for both of them, because a
  // lifted middle tab only looks right with two either side. The chat is its own floating button.
  const tabs = [['media', 'الميديا'], ['habits', 'المواعيد'], ['today', 'الرئيسية'], ['wants', 'الاحتياجات'],
    ...(state.me.role === 'owner' ? [['money', 'شهري']] : [['files', 'الملفات']])];
  // on the chat itself the button would sit on top of the composer, so it steps aside there
  const fab = active === 'chat' ? '' : `<a href="#/chat" class="fab" aria-label="الشات" title="الشات">${ICON.chat}</a>`;
  $app.innerHTML = `<header class="top"><button class="link menu-btn" id="menu" aria-label="القائمة" title="القائمة">${ICON.menu}</button><h1>Megahed's Home</h1><span class="who"><a href="#/account" class="who-link">${esc(state.me.name)}</a><button class="link" id="theme" aria-label="${THEME_LABEL[themePref()]}">${THEME_ICON[themePref()]}</button></span></header>
  <main>${inner}</main>${fab}
  <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/${k}" class="${k === active ? 'on' : ''}${k === 'today' ? ' mid' : ''}">${ICON[k]}<span>${l}</span></a>`).join('')}</nav>
  <div class="drawer" id="drawer" hidden><div class="drawer-panel" role="dialog" aria-label="القائمة">
    <div class="dhead"><b>القائمة</b><button class="link dclose" id="dclose" aria-label="اقفل">✕</button></div>
    <div class="dlist">${screens.map(([k, l]) => `<a class="drow ${k === active ? 'on' : ''}" href="#/${k}">${ICON[k] || ICON.today}<span>${l}</span></a>`).join('')}</div>
    <div class="dsec">أزرارك</div>
    <div class="dlist" id="mylinks"></div>
    <button class="btn alt dadd" id="addlink">+ زرار جديد</button>
  </div></div>`;
  document.getElementById('theme').onclick = cycleTheme;
  // the build id is not on screen, but a long press on the title tells us which build is running
  const title = document.querySelector('header.top h1');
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
  loadMyLinks();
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
  d.querySelectorAll('.drow').forEach((a) => { a.onclick = closeDrawer; });
  document.getElementById('addlink').onclick = addLinkSheet;
  if (state.drawer) openDrawer(); else loadMyLinks();
}
// his own buttons: read fresh every time the drawer opens, so a change made on another phone shows up
async function loadMyLinks() {
  const box = document.getElementById('mylinks'); if (!box) return;
  try {
    const d = await api('GET', '/api/menu');
    box.innerHTML = d.links.length ? d.links.map((l) => `<div class="drow mine">
      <a class="dl" href="${l.kind === 'screen' ? '#/' + esc(l.target) : esc(l.target)}"${l.kind === 'url' ? ' target="_blank" rel="noopener"' : ''}>${l.kind === 'url' ? ICON.ext : (ICON[l.target] || ICON.today)}<span>${esc(l.label)}</span></a>
      <button class="x" data-del="${l.id}" aria-label="شيل ${esc(l.label)}" title="شيل">✕</button></div>`).join('')
      : '<div class="sub dnone">لسه مفيش أزرار من عندك</div>';
    box.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); act(async () => { await api('DELETE', '/api/menu/' + b.dataset.del); await loadMyLinks(); toast('اتشال'); }); };
    });
    box.querySelectorAll('a.dl').forEach((a) => { a.onclick = closeDrawer; });
  } catch (e) { box.innerHTML = `<div class="sub dnone">${esc(e.message)}</div>`; }
}
function addLinkSheet() {
  const screens = MENU_SCREENS.filter(([k]) => k !== 'money' || state.me.role === 'owner');
  formSheet({
    title: 'زرار جديد',
    fields: [
      { name: 'label', placeholder: 'اسم الزرار', required: true, max: 40 },
      { name: 'target', options: [...screens, ['__url', 'لينك بره (تحت)']] },
      { name: 'url', placeholder: 'https://…', wide: true, max: 500, note: 'اختار شاشة من البرنامج، أو سيبها على «لينك بره» واكتب اللينك تحت.' },
    ],
    submit: 'أضف',
    onSubmit: async (v) => {
      const url = String(v.url || '').trim();
      const body = url ? { label: v.label, kind: 'url', target: url } : { label: v.label, kind: 'screen', target: v.target };
      if (!url && v.target === '__url') throw new Error('اكتب اللينك أو اختار شاشة');
      await api('POST', '/api/menu', body);
      state.drawer = true;   // the render that follows brings the drawer back, with the new button in it
    },
  });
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
    <input name="email" type="email" placeholder="الإيميل" autocomplete="email" dir="auto" required>
    <input name="password" type="password" placeholder="الباسورد (٨ حروف على الأقل)" autocomplete="${m === 'login' ? 'current-password' : 'new-password'}" dir="auto" required>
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

// ---------- الرئيسية: a summary of the day, and the way in to everything else ----------
async function todayView() {
  const t = await api('GET', '/api/today'); const h = t.household; const hb = t.habits;
  const ps = await pushState(); state.pushOn = ps.on;
  const over = h.remaining != null && h.remaining < 0;
  const pct = h.budget ? Math.min(100, Math.max(0, (h.spent / h.budget) * 100)) : 0;
  const todays = hb.routines.filter((r) => r.today && r.kind !== 'wird'); // الورد بقى في المواعيد
  let adhkarDone = false;
  try {
    const k = `mh-dhikr-${state.me.id}-${new Date().toISOString().slice(0, 10)}-${hb.adhkar}`;
    const c = JSON.parse(localStorage.getItem(k) || '{}');
    adhkarDone = Object.keys(c).length >= (hb.adhkar_total || 6);
  } catch { adhkarDone = false; }
  shell('today', `
  <div class="sub" style="margin-top:6px">أهلاً ${esc(t.name)} · ${esc(hb.day_name)} ${monthName(t.month)}</div>
  <section class="card"><h2>الباقي من مصروف البيت</h2>
    ${h.budget == null ? `<div class="big">—</div><div class="sub">${state.me.role === 'owner' ? 'لسه مكتبتش مصروف الشهر ده.' : 'لسه مصروف الشهر ده متكتبش.'}</div>`
      : `<div class="big ${over ? 'neg' : 'pos'}">${egp(h.remaining)}</div><div class="sub">من ${egp(h.budget)} · اتصرف ${egp(h.spent)}</div><div class="bar ${over ? 'over' : ''}"><i style="width:${pct}%"></i></div>`}
    <a class="link" href="#/needs" style="display:inline-block;margin-top:10px;padding-inline:0">احتياجات الشهر ›</a>
  </section>
  <section class="card"><h2>مواعيد النهارده</h2>
    ${hb.schedules.length ? hb.schedules.map((x) => `<div class="row"><div><div class="t">${esc(x.title)}</div><div class="m">${x.start}${x.end ? ' – ' + x.end : ''}${x.place ? ' · ' + esc(x.place) : ''}</div></div><span class="pill">${KIND_AR[x.kind] || 'موعد'}</span></div>`).join('') : '<div class="empty">مفيش مواعيد النهارده</div>'}
    <a class="link" href="#/habits" style="display:inline-block;margin-top:10px;padding-inline:0">كل المواعيد ›</a>
  </section>
  <section class="card"><h2>حفظ النهارده</h2>
    ${todays.length ? todays.map((r) => routineRow(r)).join('') : '<div class="empty">مفيش حفظ النهارده</div>'}
    <button class="btn alt sm addbtn" id="addroutine" style="margin-top:10px">+ حفظ جديد</button>
    <div class="need ${adhkarDone ? 'done' : ''}"><span class="check ${adhkarDone ? 'on' : ''}" style="display:grid">${adhkarDone ? '✓' : ''}</span>
      <div class="body"><div class="t">أذكار ${hb.adhkar === 'morning' ? 'الصباح' : 'المساء'}</div><div class="m">اضغط تفتح وتعدّ</div></div>
      <a class="link" href="#/adhkar" style="font-size:13px">افتح</a></div>
  </section>
  <section class="card"><h2>القهوة</h2>
    <div class="grid3"><div><div class="n">${nf.format(hb.coffee.cups)}</div><div class="l">فنجان النهارده</div></div><div><div class="n">${nf.format(hb.coffee.limit)}</div><div class="l">حدك</div></div><div><div class="n">${nf.format(Math.max(0, hb.coffee.limit - hb.coffee.cups))}</div><div class="l">فاضل</div></div></div>
    ${hb.coffee.cups >= hb.coffee.limit ? '<div class="sub" style="color:var(--red);margin-top:10px;font-weight:600">وصلت حدك النهارده. خفّف الباقي.</div>' : ''}
    <div style="display:flex;gap:8px;margin-top:12px"><button class="btn sm" data-coffee="1" style="flex:1">+ فنجان</button><button class="btn ghost sm" data-coffee="-1" style="flex:1">− فنجان</button></div>
  </section>
  <section class="card"><h2>الملفات والخاص</h2>
    <div class="quick">
      <a href="#/files"><span class="qi"><svg viewBox="0 0 24 24"><path d="M6 3h7l5 5v13H6z"/><path d="M13 3v5h5"/></svg></span>الملفات</a>
      <a href="#/private"><span class="qi"><svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2.5"/><path d="M8.5 10V7.5a3.5 3.5 0 0 1 7 0V10"/></svg></span>الخاص</a>
      <a href="#/wants"><span class="qi">${ICON.wants}</span>الاحتياجات</a>
    </div>
  </section>
  <section class="card" style="padding:14px 18px">
    <div class="row" style="border:0;padding:0"><div><div class="t">التنبيهات</div><div class="m">${ps.on ? 'شغالة على الجهاز ده، وبتوصل والبرنامج مقفول.' : 'مقفولة. البرنامج بيفكّرك وإنت فاتحه بس.'}</div></div>
    ${ps.on ? '<button class="btn alt sm" id="pushtest">تجربة</button><button class="link" id="pushoff" style="color:var(--ink2);font-size:13px">اقفل</button>' : '<button class="btn alt sm" id="pushon">شغّل</button>'}</div>
  </section>`);
  bindTicks($app);
  $app.querySelectorAll('[data-coffee]').forEach((b) => { b.onclick = () => act(async () => { await api('POST', '/api/coffee', { delta: Number(b.dataset.coffee) }); render(); }); });
  document.getElementById('addroutine').onclick = () => {
    const s = sheet(`<form id="sheetform" class="f"><h2>ورد أو حفظ جديد</h2>
      <input name="title" placeholder="اسم الحاجة" required maxlength="120">
      <input name="detail" placeholder="تفاصيل (اختياري)" maxlength="200">
      <div class="f two"><select name="kind"><option value="quran">حفظ</option><option value="medication">دوا</option><option value="other">تاني</option></select><input name="at" type="time" value="19:00"></div>
      ${dayChips()}
      <label class="switch"><span class="lbl">خاص بيك<span class="hint">محدش يشوفه غيرك</span></span><input type="checkbox" name="private"></label>
      <div class="f two"><button class="btn" type="submit">إضافة</button><button class="btn ghost" type="button" id="cancelsheet">إلغاء</button></div></form>`);
    wireDays(s);
    s.querySelector('#cancelsheet').onclick = closeSheet;
    s.querySelector('#sheetform').onsubmit = (e) => {
      e.preventDefault(); const f = new FormData(s.querySelector('#sheetform'));
      act(async () => {
        await api('POST', '/api/routines', { kind: f.get('kind'), title: f.get('title'), detail: f.get('detail'), days: pickedDays(s.querySelector('#sheetform')), at: f.get('at') || null, private: f.get('private') === 'on' });
        closeSheet(); toast('اتحفظ'); render();
      });
    };
  };
  const pon = document.getElementById('pushon'); if (pon) pon.onclick = () => act(async () => { await enablePush(); render(); });
  const poff = document.getElementById('pushoff'); if (poff) poff.onclick = () => act(async () => { await disablePush(); render(); });
  const pt = document.getElementById('pushtest'); if (pt) pt.onclick = () => act(async () => { const r = await api('POST', '/api/push/test'); toast(r.sent ? 'اتبعتت تجربة' : 'مش عارفة تبعت، جرّب تقفلها وتفعّلها تاني'); });
}


// ---------- الميديا: what MiniDLNA has, browsed here and played by the phone ----------
const MI = {
  dir: '<svg viewBox="0 0 24 24"><path d="M3 7.5A2 2 0 0 1 5 5.5h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  video: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.5l5 2.5-5 2.5z"/></svg>',
  audio: '<svg viewBox="0 0 24 24"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4 4 3 3-2 4 3"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M6 3h7l5 5v13H6z"/><path d="M13 3v5h5"/></svg>',
};
const sizeAr = (b) => (!b ? '' : b >= 1e9 ? `${(b / 1e9).toFixed(1)} جيجا` : b >= 1e6 ? `${Math.round(b / 1e6)} ميجا` : `${Math.round(b / 1e3)} كيلو`);
const durAr = (s) => { const m = String(s || '').match(/(\d+):(\d{2}):(\d{2})/); return m ? `${Number(m[1]) ? Number(m[1]) + ':' : ''}${m[2]}:${m[3]}` : ''; };
async function mediaView() {
  const stack = state.mediaStack || [{ id: '0', title: 'الميديا' }];
  const cur = stack[stack.length - 1];
  const d = await api('GET', `/api/media?parent=${encodeURIComponent(cur.id)}`);
  const dirs = d.items.filter((i) => i.is_dir); const files = d.items.filter((i) => !i.is_dir);
  shell('media', `
  <div class="mnav">${stack.length > 1 ? '<button class="link" id="up">‹ رجوع</button>' : '<span style="width:52px"></span>'}<b>${esc(cur.title)}</b><span style="width:52px"></span></div>
  ${!d.ok ? `<div class="warnbox">${esc(d.why)}</div><div class="sub" style="text-align:center;padding:10px 0 20px">لو الخدمة واقفة على السيرفر: <span dir="ltr">sudo systemctl restart minidlna</span> (أو الكونتينر بتاعها لو هي في دوكر).</div>` : ''}
  ${d.ok && !d.items.length ? '<div class="empty">الفولدر فاضي</div>' : ''}
  ${dirs.length ? `<section class="card"><h2>فولدرات (${nf.format(dirs.length)})</h2>${dirs.map((i) => `<div class="row mrow" data-open="${esc(i.id)}" data-title="${esc(i.title)}"><div class="mt">${MI.dir}<span>${esc(i.title)}</span></div><span class="pill">فولدر</span></div>`).join('')}</section>` : ''}
  ${files.length ? `<section class="card"><h2>ملفات (${nf.format(files.length)})</h2>${files.map((i) => `<div class="row mrow ${i.playable ? '' : 'off'}" ${i.playable ? `data-play="${esc(i.id)}"` : `data-cant="${esc(i.why)}"`}>
    <div class="mt">${MI[i.kind] || MI.file}<span>${esc(i.title)}</span></div>
    <div class="mm">${i.playable ? `<span class="pill">${i.kind === 'video' ? 'فيديو' : i.kind === 'audio' ? 'صوت' : 'صورة'}</span>` : '<span class="pill gold">مش بيتشغل هنا</span>'}<span class="sub" style="font-size:12px">${[sizeAr(i.size), durAr(i.duration)].filter(Boolean).join(' · ')}</span></div>
  </div>`).join('')}</section>` : ''}
  ${d.ok ? `<div class="sub" style="text-align:center;margin:6px 0 18px">الملفات بتتفتح من نكلاود ميديا على الشبكة، فبتشتغل وإنت في البيت.</div>` : ''}`);
  const up = document.getElementById('up');
  if (up) up.onclick = () => { state.mediaStack = stack.slice(0, -1); render(); };
  $app.querySelectorAll('[data-open]').forEach((r) => { r.onclick = () => { state.mediaStack = [...stack, { id: r.dataset.open, title: r.dataset.title }]; render(); }; });
  $app.querySelectorAll('[data-cant]').forEach((r) => { r.onclick = () => toast(r.dataset.cant); });
  $app.querySelectorAll('[data-play]').forEach((r) => {
    r.onclick = () => {
      const it = files.find((x) => String(x.id) === r.dataset.play); if (!it) return;
      const tag = it.kind === 'audio' ? 'audio' : it.kind === 'image' ? 'img' : 'video';
      const s = sheet(`<div class="player"><h2>${esc(it.title)}</h2>
        <${tag} src="${esc(it.url)}" controls autoplay playsinline ${tag === 'img' ? 'alt=""' : ''}></${tag}>
        <div class="f two" style="margin-top:12px"><a class="btn alt" href="${esc(it.url)}" target="_blank" rel="noreferrer" style="text-decoration:none;display:grid;place-items:center">افتح في تاب جديد</a><button class="btn ghost" id="cancelsheet" type="button">اقفل</button></div></div>`);
      s.querySelector('#cancelsheet').onclick = closeSheet;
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

// ---------- chat ----------
async function chatView() {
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
    <div class="m">${esc(r.who)}${r.at ? ' · ' + r.at : ''}${r.detail ? ' · ' + esc(r.detail) : ''}${withDays ? ' · ' + daysLabel(r.days) : ''}</div></div></div>`;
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
const urlB64 = (s) => { const pad = '='.repeat((4 - (s.length % 4)) % 4); const b = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...b].map((c) => c.charCodeAt(0))); };
async function pushState() {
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

async function privateView() {
  const d = await api('GET', '/api/private');
  shell('private', `
  <div class="mnav"><a class="link" href="#/today" style="font-size:14px">‹ الرئيسية</a><b>الخاص</b><span style="width:52px"></span></div>
  <section class="card"><h2>المشاركة</h2>
    <label class="switch"><span class="lbl">خلي المدام تشوف اللي هنا<span class="hint">مقفول: محدش يشوفه غيرك. مفتوح: تشوفه بس متقدرش تعدّله.</span></span><input type="checkbox" id="sh" ${d.share_private ? 'checked' : ''}></label>
  </section>
  <section class="card"><h2>حاجاتك</h2>
    ${d.routines.length ? d.routines.map((r) => routineRow(r, { withDays: true })).join('') : '<div class="empty">لسه مفيش حاجة</div>'}
    <form id="pf" class="f">
      <div class="f two"><select name="kind"><option value="quran">حفظ</option><option value="medication">دوا</option><option value="wird">ورد</option><option value="other">تاني</option></select><input name="at" type="time" value="21:00"></div>
      <input name="title" placeholder="اسم الحاجة" required maxlength="120">
      <input name="detail" placeholder="تفاصيل (اختياري)" maxlength="200">
      ${dayChips()}
      <button class="btn alt" type="submit">ضيف في الخاص</button>
    </form>
  </section>`);
  bindTicks($app);
  document.getElementById('sh').onchange = (e) => act(async () => { await api('PUT', '/api/prefs', { key: 'share_private', value: e.target.checked }); toast(e.target.checked ? 'الظاهر للمدام اتفعّل' : 'بقى خاص بيك'); });
  const pf = document.getElementById('pf'); wireDays(pf);
  pf.onsubmit = (e) => { e.preventDefault(); const f = new FormData(pf); act(async () => {
    await api('POST', '/api/routines', { kind: f.get('kind'), title: f.get('title'), detail: f.get('detail'), days: pickedDays(pf), at: f.get('at') || null, private: true });
    render(); }); };
}

// ---------- files: the household's papers, listed here and kept in Nextcloud ----------
const FILE_CAT_AR = { school: 'مدرسة', receipt: 'فواتير', warranty: 'ضمانات', other: 'تاني' };
const fileSize = (n) => (n >= 1048576 ? `${nf.format(Math.round((n / 1048576) * 10) / 10)} ميجا` : n >= 1024 ? `${nf.format(Math.round(n / 1024))} ك` : `${nf.format(n)} بايت`);

async function filesView() {
  const q = new URLSearchParams();
  if (state.filesNeed) q.set('need', String(state.filesNeed));
  if (state.filesCat) q.set('category', state.filesCat);
  const d = await api('GET', '/api/files' + (q.toString() ? `?${q}` : ''));
  const cat = d.category || 'all';
  const chips = [['all', 'الكل'], ...Object.entries(FILE_CAT_AR)];
  shell('files', `
  <div class="mnav"><a class="link" href="#/today" style="font-size:14px">‹ الرئيسية</a><b>الملفات</b><span style="width:52px"></span></div>
  ${d.need ? `<div class="sub" style="text-align:center;margin:2px 0 10px">ورق «${esc(d.need.title)}» · <a class="link" id="allfiles">كل الملفات</a></div>` : ''}
  <div class="seg chips">${chips.map(([k, l]) => `<button data-c="${k}" class="${cat === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  ${d.ready ? `<section class="card"><h2>ارفع ملف</h2>
    <form id="uf" class="f">
      <div class="pick"><input type="file" id="ufile" required><label class="btn ghost sm" for="ufile">اختار ملف</label><span class="picked" id="ufname">مفيش ملف مختار</span></div>
      <input name="title" placeholder="اسم الملف (اختياري)" maxlength="120">
      <div class="f two"><select name="category">${Object.entries(FILE_CAT_AR).map(([k, l]) => `<option value="${k}" ${(cat === k ? 'selected' : '')}>${l}</option>`).join('')}</select>
        <label class="switch"><span class="lbl">خاص بيا</span><input type="checkbox" name="private"></label></div>
      <button class="btn" type="submit">ارفع</button>
    </form>
    <div class="sub" style="margin-top:10px">لحد ${nf.format(d.max_mb)} ميجا للملف. «خاص بيا» يعني مش باين لحد غيرك، وزي شاشة «الخاص» بالظبط.</div>
  </section>` : `<section class="card"><h2>نكلاود لسه مش متوصل</h2>
    <div class="sub">الملفات بتتخزن في نكلاود على السيرفر بتاعك. أول ما تشغّله، الشاشة دي هتشتغل لوحدها.</div>
    <div class="sub" dir="ltr" style="margin-top:10px;font-family:ui-monospace,monospace;font-size:12px;word-break:break-all">cd /opt/megaheds-nextcloud && sudo docker compose up -d</div></section>`}
  <section class="card"><h2>الملفات (${nf.format(d.items.length)})</h2>
    ${d.items.length ? d.items.map((f) => `<div class="row" data-fid="${f.id}"><div><div class="t">${esc(f.title)} ${f.private ? '<span class="pill">خاص</span>' : ''}</div>
      <div class="m">${FILE_CAT_AR[f.category] || ''} · ${fileSize(f.size)} · ${esc(f.owner)} · ${esc(f.at)}</div></div>
      <div class="acts"><a class="link" href="/api/files/${f.id}/open" target="_blank" rel="noopener">افتح</a>${f.owner_id === state.me.id || (state.me.role === 'owner' && !f.private) ? `<button class="link" data-fa="del" style="color:var(--red)">مسح</button>` : ''}</div></div>`).join('') : '<div class="empty">مفيش ملفات هنا لسه</div>'}
  </section>`);
  $app.querySelectorAll('.seg [data-c]').forEach((b) => { b.onclick = () => { state.filesCat = b.dataset.c === 'all' ? null : b.dataset.c; render(); }; });
  const allBtn = document.getElementById('allfiles'); if (allBtn) allBtn.onclick = () => { state.filesNeed = null; render(); };
  const uf = document.getElementById('uf');
  const ufile = document.getElementById('ufile');
  if (ufile) ufile.onchange = () => { const n = document.getElementById('ufname'); if (n) n.textContent = ufile.files[0] ? ufile.files[0].name : 'مفيش ملف مختار'; };
  if (uf) uf.onsubmit = (e) => {
    e.preventDefault(); const f = new FormData(uf); const file = document.getElementById('ufile').files[0];
    if (!file) return toast('اختار ملف الأول');
    act(async () => {
      const p = new URLSearchParams({ category: f.get('category') || 'other', title: String(f.get('title') || file.name).slice(0, 120), name: file.name, private: f.get('private') ? '1' : '0' });
      if (state.filesNeed) p.set('need', String(state.filesNeed));
      const r = await fetch('/api/files?' + p, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file, credentials: 'same-origin' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'الرفع فشل');
      toast('اترفع'); render();
    });
  };
  $app.querySelectorAll('[data-fid] [data-fa="del"]').forEach((b) => b.onclick = () => {
    const id = b.closest('[data-fid]').dataset.fid; const f = d.items.find((x) => String(x.id) === id);
    if (confirm(`تمسح «${f.title}»؟`)) act(async () => { await api('DELETE', `/api/files/${id}`); render(); });
  });
}

// ---------- account: your identity, her invite, the backup, signing out ----------
async function accountView() {
  const me = await api('GET', '/api/me');
  shell('account', `
  <div class="mnav"><b>حسابك</b><span></span></div>
  <section class="card"><h2>${esc(me.name)}</h2>
    <div class="sub">${me.role === 'owner' ? 'صاحب البيت' : 'فرد في البيت'} · ${esc(me.members.map((m) => m.name).join(' · '))}</div>
  </section>
  ${me.role === 'owner' ? `<section class="card"><h2>المدام</h2><div class="sub">كود لمرة واحدة، صالح ٣ أيام. هي تفتح نفس اللينك وتدوس «عندي كود دعوة».</div><div id="invbox"></div><button class="btn alt sm" id="inv" style="margin-top:10px">اعمل كود دعوة</button></section>` : ''}
  ${me.role === 'owner' ? `<section class="card"><h2>نسخة احتياطية</h2><div class="sub">ملف واحد فيه كل حاجة: فلوسك وحساباتك، حساب المدام، الاحتياجات، الشات والعادات. نزّله واحفظه بره الموبايل.</div><a class="btn alt sm" href="/api/export" download style="display:inline-block;margin-top:10px;text-decoration:none">نزّل نسخة</a><div class="sub" style="margin-top:8px">الرجوع منه بيتم من السيرفر بالأمر المكتوب في README.</div></section>` : ''}
  <section class="card"><h2>خروج</h2><button class="btn ghost" id="logout">خروج من الجهاز ده</button></section>`);
  const iv = document.getElementById('inv');
  if (iv) iv.onclick = () => act(async () => { const r = await api('POST', '/api/invite'); document.getElementById('invbox').innerHTML = `<div class="big" dir="ltr" style="font-size:26px;margin-top:8px">${esc(r.code)}</div>`; });
  document.getElementById('logout').onclick = () => act(async () => { await api('POST', '/api/logout'); if (window.caches) await caches.delete('mh-data'); state.me = null; go('#/login'); });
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
    if (name === 'money' && state.me.role !== 'owner') return go('#/today');
    await ({ today: todayView, money: moneyView, needs: needsView, chat: chatView, habits: appointmentsView, wants: wantsView, media: mediaView, adhkar: adhkarView, files: filesView, private: privateView, account: accountView }[name] || todayView)();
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
