// الأساس: الحالة، النداءات للسيرفر، الهيدر والبار والدرج، والأدوات اللي كل الشاشات بتستخدمها.

// Megahed's Home - phase 1 client. Plain JS, no build step.
import { pi } from '/icons.js';   // Phosphor, self-hosted: no CDN, works with no internet
import { offlineWrite, mirrorWrite, writeCache, readCache, mirrorHabits } from './local.js';

import { quickAdd, render } from './router.js';

export const $app = document.getElementById('app');

export const state = { me: null, month: null, needsMonth: null, moneyMonth: null, chatAbout: null, poll: null, open: {}, adhkarPart: null, pushOn: false, drawer: false };

// ---------- theme: follows the phone until a theme is picked by hand, then that choice sticks ----------

export const THEME_KEY = 'mh-theme';

export const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

export const THEME_ICON = {
  auto: pi('circle-half'), dark: pi('moon'), light: pi('sun'),
};

export const THEME_LABEL = { auto: 'المظهر زي الموبايل', dark: 'المظهر غامق', light: 'المظهر فاتح' };

// التنزيل الجديد بيمشي على مظهر الموبايل؛ الاختيار المحفوظ بيحترم زي ما هو
export const themePref = () => { try { return localStorage.getItem(THEME_KEY) || 'auto'; } catch { return 'auto'; } };

// جهاز ضعيف (2 جيجا رام أو أقل): بنشيل البلور ونستخدم خلفيات صلبة، الصفحة تفضل سريعة
try { if (Number(navigator.deviceMemory || 8) <= 2) document.documentElement.classList.add('low-end'); } catch { /* متصفح قديم */ }
// in the phone app the page does not own the whole screen: the shell paints the bars above the
// header and below the bottom bar, so it is told the theme too, on every load and on every toggle

export const tellShell = (dark) => { try { if (window.MHTheme) window.MHTheme.set(dark ? 'dark' : 'light'); } catch { /* a browser has no shell */ } };

export function applyTheme() {
  const pref = themePref();
  const dark = pref === 'dark' || (pref === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  tellShell(dark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#000000' : '#eff5fc');
  const b = document.getElementById('theme');
  // in the drawer the row carries its label next to the icon, so the whole row is redrawn
  if (b) { b.innerHTML = `${THEME_ICON[pref]}<span>${THEME_LABEL[pref]}</span>`; b.setAttribute('aria-label', THEME_LABEL[pref]); b.title = THEME_LABEL[pref]; }
}
darkQuery.addEventListener('change', () => { if (themePref() === 'auto') applyTheme(); });

export function cycleTheme() {
  const pref = themePref();
  const next = pref === 'light' ? 'dark' : pref === 'dark' ? 'auto' : 'light';
  try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: the theme just will not stick */ }
  applyTheme();
  toast(THEME_LABEL[next]);
}
applyTheme();

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const AR = '٠١٢٣٤٥٦٧٨٩';

export const norm = (v) => String(v ?? '').replace(/[٠-٩]/g, (d) => AR.indexOf(d)).replace(/[٫,]/g, '.').replace(/٬/g, '').trim();

export const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

// المبلغ: الرقم جوّه <bdi dir="ltr"> عشان السالب يطلع «−17,065» مش «17,065−»، والأرقام
// ماتتقلبش في وسط الكلام العربي. نفس الحاجة لكل رقم بعلامة (فرق، صافي، رصيد).
export const egp = (n) => (n == null ? '—' : `<bdi dir="ltr">${nf.format(n)}</bdi> ج`);
// المبلغ بعلامته: السالب «−» والموجب «+» في الأول، وكل واحد بلونه
// قسم فاضي = سطر واحد (عنوان + «مفيش» + زرار لو فيه)، مش كارت مبطن فاضي
export const emptySection = (title, text = 'مفيش', action = '') =>
  `<div class="emptyline"><b>${esc(title)}</b><span>${esc(text)}</span>${action ? `<span class="elact">${action}</span>` : ''}</div>`;

export const egpSigned = (n) => {
  if (n == null) return '—';
  const v = Number(n) || 0;
  const sign = v < 0 ? '−' : v > 0 ? '+' : '';
  return `<bdi dir="ltr">${sign}${nf.format(Math.abs(v))}</bdi> ج`;
};

export const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

export const monthName = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export const shiftMonth = (m, d) => { const [y, mo] = m.split('-').map(Number); const t = new Date(Date.UTC(y, mo - 1 + d, 1)); return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`; };

export const KINDS = { bank: 'بنك', cash: 'كاش', card: 'كريديت كارد', invest: 'استثمار' };

export const CATS = { house: 'البيت', car: 'العربية', card: 'الكريديت كارد', other: 'تاني' };

export const timeFmt = (iso) => new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }).format(new Date(iso));

// «فاضل ٥٥ دقيقة» / «فاضل ساعة و٢٠ دقيقة»: أرقام لاتينية زي باقي البرنامج

export const waitLine = (m) => { if (m <= 0) return 'دلوقتي'; if (m < 60) return `فاضل ${m} دقيقة`; const h = Math.floor(m / 60), r = m % 60; return `فاضل ${h} ساعة${r ? ' و' + r + ' دقيقة' : ''}`; };

export const prayerTimesLine = (d) => `<div class="ptimes">${d.list.map((p) => `<span class="${p.key === d.next.key ? 'on' : ''}">${p.name} <b>${p.at}</b></span>`).join('')}<span>الشروق <b>${d.times.sunrise}</b></span></div>`;

// أي نص بيتعرض له (توست، رسالة خطأ، نص إشعار) بيتعمله مسح للأسرار الأول: توكن في رسالة خطأ
// على الشاشة هو نفس التسريب اللي في لوج. نفس أشكال اللي في lib/serverctl.js
const SECRETS = [
  [/\b(authorization|cookie|set-cookie)\b\s*[:=][^\n]*/gi, '$1: •••'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/-]{8,}=*/gi, '$1 •••'],
  [/\b(auth|token|access_token|refresh_token|api[_-]?key|apikey|secret|password|passwd|pwd)\b["']?\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;&"']+)/gi, '$1: •••'],
  [/\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'@/]+:[^\s"'@/]+@/gi, (m) => m.replace(/\/\/[^@]*@/, '//•••@')],
  [/\b(ghp|gho|ghs|github_pat|sk|xoxb|glpat|AKIA)[_-][A-Za-z0-9_\-]{8,}/g, '•••'],
  [/\b[A-Fa-f0-9]{32,}\b/g, (m) => (/[0-9]/.test(m) && /[a-f]/i.test(m) ? '•••' : m)],
];
export function maskSecrets(text) {
  let out = String(text == null ? '' : text);
  for (const [re, rep] of SECRETS) out = out.replace(re, rep);
  return out;
}

export function toast(msg) { const t = document.getElementById('toast'); t.textContent = maskSecrets(msg); t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); }

export async function api(method, url, body, headers = {}) {
  let r;
  const h = { ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}), ...headers };
  try { r = await fetch(url, { method, headers: h, body: body ? JSON.stringify(body) : (method !== 'GET' ? '{}' : undefined), credentials: 'same-origin' }); }
  catch {
    // مفيش نت: الموعد/التذكير بيتحفظ على الفون والمنبّه بيتحجز، والشاشة بتقرا آخر نسخة محفوظة
    const off = offlineWrite(method, url, body);
    if (off) return off;
    const cached = method === 'GET' ? readCache(url) : null;
    if (cached) return cached;
    throw new Error('مفيش نت دلوقتي');
  }
  const j = await r.json().catch(() => ({}));
  // 401 معناه الجلسة راحت. إلا لو الطلب كان بتصريح باسورد (التحكم): ساعتها اللي راح هو التصريح
  if (r.status === 401 && state.me && !headers['x-mh-grant']) { state.me = null; go('#/login'); }
  if (!r.ok) throw new Error(j.error || 'حصلت مشكلة');
  // السيرفر حفظ: نسخة محلية للمنبّه على طول + مزامنة فورية، مش استنى اللفة الجاية
  if (method === 'GET') { writeCache(url, j); if (String(url).split('?')[0] === '/api/habits') mirrorHabits(j); }
  else mirrorWrite(method, url, body, j);
  return j;
}
// a pressed button shows a spinner while its action runs, so a slow request never looks like a dead tap

export let lastPress = { el: null, at: 0 };
document.addEventListener('pointerdown', (e) => { const b = e.target.closest && e.target.closest('button'); if (b) lastPress = { el: b, at: Date.now() }; }, true);

export const act = async (fn) => {
  const b = lastPress.el && Date.now() - lastPress.at < 4000 && lastPress.el.isConnected ? lastPress.el : null;
  if (b) { b.classList.add('busy'); b.setAttribute('aria-busy', 'true'); }
  try { await fn(); } catch (e) { toast(maskSecrets(e.message)); }
  finally { if (b) { b.classList.remove('busy'); b.removeAttribute('aria-busy'); } }
};

// One icon per screen, the same everywhere it appears: bar, menu, home tile, page title.
export const SCREEN_ICON = {
  today: 'house', habits: 'calendar-dots', wants: 'shopping-bag', money: 'wallet', bills: 'receipt',
  chat: 'chat-circle-text', server: 'hard-drives', news: 'newspaper', adhkar: 'mosque', prayer: 'mosque',
  car: 'car', rotations: 'piggy-bank', docs: 'folder-open', menu: 'list', meals: 'cooking-pot',
  recipes: 'book-open', reports: 'chart-bar', media: 'film-strip', account: 'user', files: 'folder-open',
  private: 'lock-simple', ext: 'arrow-square-out', plus: 'plus', bell: 'bell', control: 'sliders',
  users: 'users-three', check: 'check', x: 'x', star: 'star', chevron: 'caret-left',
};
// cards, tiles, menu rows and empty states use duotone; the bar asks pi() for regular / fill.
export const ICON = Object.fromEntries(Object.entries(SCREEN_ICON).map(([k, n]) => [k, pi(n, 'duotone')]));
// one palette of six hues for the rounded-square feature tiles
export const SCREEN_HUE = {
  today: 'blue', habits: 'violet', wants: 'teal', money: 'green', bills: 'amber', chat: 'blue',
  server: 'violet', news: 'coral', adhkar: 'teal', prayer: 'teal', car: 'coral', rotations: 'amber',
  docs: 'blue', menu: 'violet', meals: 'green', recipes: 'amber', reports: 'blue', media: 'violet', account: 'teal',
};
// the drawer's own buttons: every screen the app has, for whoever is looking

export const MENU_SCREENS = [
  ['today', 'الرئيسية'], ['habits', 'المواعيد'], ['wants', 'الاحتياجات'], ['money', 'مصروفات شهرية'],
  ['bills', 'الفواتير'], ['docs', 'ورق البيت'], ['rotations', 'الجمعية'], ['car', 'العربية'], ['meals', 'الغدا إيه'], ['reports', 'التقارير'], ['prayer', 'مواقيت الصلاة'], ['news', 'الأخبار'], ['media', 'الميديا'], ['server', 'السيرفر'], ['adhkar', 'الأذكار'],

  ['chat', 'الشات'], ['account', 'الحساب'],
];
// شاشات المالك بس: السيرفر والتحكم والحسابات. التصفية دي للعرض — السيرفر بيرفضها كمان
export const OWNER_ONLY = new Set(['server']);
// التاب بار في مكان واحد: الاختصارات في الرئيسية بتستبعد اللي فيه عشان ماتتكررش
// (كانت «شهري» و«المواعيد» في البار وفي الشورت كت في نفس الشاشة).
// البار مختلف لحساب المالك: محمد طلب «السيرفر» مكان «الغدا إيه» في باره هو بس.
// حسابها هي ما بيتغيرش، وشاشة الطبخ فضلت موجودة للمالك في القائمة الجانبية.
const TAB_MEALS = [['today', 'الرئيسية'], ['habits', 'المواعيد'], null, ['meals', 'الغدا إيه'], ['menu', 'القائمة']];
const TAB_SERVER = [['today', 'الرئيسية'], ['habits', 'المواعيد'], null, ['server', 'السيرفر'], ['menu', 'القائمة']];
export const TAB_BAR = TAB_MEALS;
export const tabBar = () => (state.me && state.me.role === 'owner' ? TAB_SERVER : TAB_MEALS);
const tabKeysOf = (bar) => new Set(bar.filter(Boolean).map(([k]) => k).filter((k) => k !== 'menu'));
export const TAB_KEYS = new Set([...tabKeysOf(TAB_MEALS), ...tabKeysOf(TAB_SERVER)]);
// التاريخ والتحية في الهيدر: من ساعة القاهرة، مش من ساعة الموبايل لو هي مضبوطة على بلد تانية

export const cairoNow = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const cairoHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hour12: false }).format(new Date()));

export const greetWord = () => (cairoHour() < 12 ? 'صباح الخير' : 'مساء الخير');

export const weekdayAr = () => new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long' }).format(new Date());
// الساعة بتوقيت القاهرة من مصدر واحد: بناخد الوقت من /api/time مرة ونحسب الفرق، فلو ساعة
// الموبايل غلط أو منطقتها غلط، المعروض يفضل صح.
let clockOffset = 0;
export const syncClock = async () => {
  try {
    const t = await api('GET', '/api/time');
    if (t && t.utc) clockOffset = Date.parse(t.utc) - Date.now();
  } catch { /* من غير نت بنكمل بساعة الموبايل */ }
};
export const clockText = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(Date.now() + clockOffset));

export const dayNum = () => Number(cairoNow().slice(8, 10));

export const firstName = () => String((state.me && state.me.name) || '').trim().split(/\s+/)[0] || '';

export const initial = () => String(firstName() || 'م').charAt(0);
// ٩:٠٠ ص بدل 09:00 — زي ما البيت بيتكلم

export const time12 = (t) => {
  if (!t) return '';
  const [h0, m] = String(t).split(':').map(Number);
  const part = h0 < 12 ? 'ص' : 'م';
  const h = h0 % 12 === 0 ? 12 : h0 % 12;
  return `${h}:${String(m).padStart(2, '0')} ${part}`;
};

// مجموعة الشاشات في الدرج: أربع مجموعات ثابتة، والترتيب جوه كل مجموعة زي ما هو في القايمة.
// الشات في الهيدر مش هنا (زي ما هو)، والمظهر في آخر الدرج.
const DRAWER_GROUPS = [
  ['يومي', ['wants', 'habits', 'meals', 'prayer', 'adhkar']],
  ['الفلوس', ['money', 'bills', 'car']],
  ['البيت', ['docs', 'news', 'media', 'rotations']],
  ['النظام', ['server', 'account']],
];
export function drawerGroups(screens, active) {
  const byKey = new Map(screens.map(([k, l]) => [k, l]));
  const used = new Set();
  const rows = (keys) => keys.filter((k) => byKey.has(k)).map((k) => {
    used.add(k);
    return `<a class="drow ${k === active ? 'on' : ''}" href="#/${k}"><span class="itile hue-${SCREEN_HUE[k] || 'blue'}">${ICON[k] || ICON.today}</span><span>${esc(byKey.get(k))}</span></a>`;
  }).join('');
  const groups = DRAWER_GROUPS.map(([name, keys]) => {
    const r = rows(keys);
    return r ? `<div class="dgroup"><div class="dglabel">${name}</div>${r}</div>` : '';
  }).join('');
  // أي شاشة جديدة مالهاش مجموعة بعد: بتظهر في «زيادة» بدل ما تختفي
  const rest = rows([...byKey.keys()].filter((k) => !used.has(k)));
  return groups + (rest ? `<div class="dgroup"><div class="dglabel">زيادة</div>${rest}</div>` : '');
}

export const screenTitle = (active) => (MENU_SCREENS.find(([k]) => k === active) || [, ''])[1];

/** العنوان الرفيع اللي بيثبت فوق لما تنزل في الشاشة: بيعرفها من غير ما تشيل عينك */
let stickyBound = false;
function bindSticky() {
  if (stickyBound) return;
  stickyBound = true;
  let raf = 0;
  const onScroll = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const el = document.getElementById('stickytitle');
      if (el) el.classList.toggle('on', window.scrollY > 64);
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('visibilitychange', onScroll);
}

export function shell(active, inner, { wide } = {}) {
  // السيرفر للمالك وحده: ده جهازه هو. شهري للاتنين زي ما هي.
  const screens = MENU_SCREENS.filter(([k]) => !OWNER_ONLY.has(k) || state.me.role === 'owner');
  // البار اللي هو اختاره: خمس خانات بأسمائها، والزائد في النص يفتح الإضافة السريعة.
  // الشات طلع من البار للهيدر، ونقطته الحمرا هي اللي بتقول إن فيه رسالة جديدة.
  // البار (من اليمين للشمال): الرئيسية · المواعيد · [+] · الغدا إيه · القائمة.
  // «شهري» طلعت من البار وفضلت في القائمة وفي الرئيسية، فمفيش شاشة اتلاشت.
  const unread = Number(state.unread || 0);
  const bar = tabBar().map((x) => {
    if (!x) return `<button class="tabplus" id="quickadd" aria-label="إضافة سريعة" title="إضافة">${pi('plus', 'regular')}</button>`;
    const [k, label] = x;
    if (k === 'menu') return `<button class="tab ${active === 'menu' ? 'on' : ''}" id="menu" aria-label="القائمة" title="القائمة">${pi('list', 'regular')}<span>${label}</span></button>`;
    const on = k === active;
    return `<a href="#/${k}" class="tab ${on ? 'on' : ''}">${pi(SCREEN_ICON[k], on ? 'fill' : 'regular')}<span>${label}</span></a>`;
  }).join('');
  $app.innerHTML = `<header class="top2">
    <a href="#/account" class="avatar" aria-label="حسابك" title="حسابك">${esc(initial())}</a>
    <div class="greet"><b>${greetWord()} يا ${esc(firstName())}</b><span>${weekdayAr()} ${dayNum()} ${MONTHS[Number(cairoNow().slice(5, 7)) - 1]} · <b class="hclock" id="hclock">${clockText()}</b></span></div>
    <div class="hacts">
      <a href="#/chat" class="hbtn ${active === 'chat' ? 'on' : ''}" id="chatbtn" aria-label="الشات" title="الشات">${ICON.chat}${unread ? `<i class="ndot" aria-label="${unread} رسالة جديدة"></i>` : ''}</a>
    </div></header>
  <div class="stickytitle" id="stickytitle" aria-hidden="true">${esc(screenTitle(active))}</div>
  <main>${inner}</main>
  <nav class="tabs">${bar}</nav>  <div class="drawer" id="drawer" hidden><div class="drawer-panel" role="dialog" aria-label="القائمة">
    <div class="dhead"><b>القائمة</b><button class="link dclose" id="dclose" aria-label="اقفلي">${ICON.x}</button></div>
    <input class="dsearch" id="dsearch" type="search" placeholder="دوّري على شاشة" autocomplete="off" aria-label="بحث في القايمة">
    <div class="dgroups" id="dgroups">${drawerGroups(screens, active)}</div>
    <button class="drow" id="theme">${THEME_ICON[themePref()]}<span>${THEME_LABEL[themePref()]}</span></button>
  </div></div>`;
  // البحث بيفلتر الصفوف زي ما بتكتب: بيخفي المجموعة كلها لو مفيش فيها نتيجة
  const ds = document.getElementById('dsearch');
  if (ds) ds.oninput = () => {
    const q = ds.value.trim();
    document.querySelectorAll('#dgroups .dgroup').forEach((g) => {
      let shown = 0;
      g.querySelectorAll('.drow').forEach((r) => {
        const hit = !q || r.textContent.includes(q);
        r.hidden = !hit;
        if (hit) shown++;
      });
      g.hidden = shown === 0;
    });
  };
  document.getElementById('theme').onclick = cycleTheme;
  bindSticky();
  const st = document.getElementById('stickytitle');
  if (st) st.classList.toggle('on', window.scrollY > 64);
  // الساعة في الهيدر: بتتحدث كل ٣٠ ثانية، ومؤقت واحد بس مهما اتنقلنا بين الشاشات
  clearInterval(clockTimer);
  clockTimer = setInterval(() => { const el = document.getElementById('hclock'); if (el) el.textContent = clockText(); else clearInterval(clockTimer); }, 30000);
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

let clockTimer = null;

export const go = (h) => { if (location.hash === h) render(); else location.hash = h; };

// which shell build is running, when the app is opened by the Android app (it puts ?shell= in the url)

export const shellId = () => { try { return new URLSearchParams(location.search).get('shell') || ''; } catch (e) { return ''; } };

// ---------- the Android shell: give it a device token once, so its service can fetch reminders ----------

// التنزيل: في شل الأندرويد بنسلّم الرابط لـDownloadManager (بيكمل والبرنامج مقفول، والملف بيروح
// مجلد التنزيلات، وبيبع نفس توكن الجهاز). في متصفح عادي بنعمل رابط تنزيل عادي.
export function shellDownload() {
  try { return window.MHDownload && window.MHDownload.supported && window.MHDownload.supported() ? window.MHDownload : null; } catch { return null; }
}

export function downloadFile(url, name = '') {
  const d = shellDownload();
  if (d) {
    let r = '';
    try { r = String(d.save(url, name) || ''); } catch (e) { r = 'error:' + e.message; }
    if (r.startsWith('queued:')) { toast('بينزل في مجلد التنزيلات — تقدري تقفلي البرنامج'); return true; }
    toast('التنزيل ماحصلش: ' + r.replace(/^error:/, ''));
    return false;
  }
  const a = document.createElement('a');
  a.href = url; a.download = name || ''; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  return true;
}

export async function handTokenToShell() {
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

export function openDrawer() {
  const d = document.getElementById('drawer'); if (!d) return;
  state.drawer = true; d.hidden = false;
  requestAnimationFrame(() => d.classList.add('open'));
  document.documentElement.style.overflow = 'hidden';
}

export function closeDrawer() {
  const d = document.getElementById('drawer'); state.drawer = false;
  document.documentElement.style.overflow = '';
  if (!d) return;
  d.classList.remove('open'); setTimeout(() => { if (!state.drawer) d.hidden = true; }, 220);
}

export function wireDrawer() {
  const d = document.getElementById('drawer');
  document.getElementById('menu').onclick = () => (state.drawer ? closeDrawer() : openDrawer());
  document.getElementById('dclose').onclick = closeDrawer;
  d.onclick = (e) => { if (e.target === d) closeDrawer(); };
  // الصفوف اللي بتفتح شاشة هي اللي بتقفل الدرج؛ صف المظهر بيفضل مفتوح عشان يشوف اللون الجديد
  d.querySelectorAll('a.drow').forEach((a) => { a.onclick = closeDrawer; });
  if (state.drawer) openDrawer();
}
// ---------- auth ----------

export function sheet(inner) {
  const w = document.getElementById('sheetwrap');
  w.hidden = false; w.querySelector('.sheet').innerHTML = inner;
  w.querySelector('.sheet').scrollTop = 0;
  requestAnimationFrame(() => w.classList.add('open'));
  w.onclick = (e) => { if (e.target === w) closeSheet(); };
  return w.querySelector('.sheet');
}

// منيو صغيرة لسطر واحد: بتفتح شيت، وترجّع مفتاح اللي اتختار (أو null لو اتقفلت).
// اللينكات الصغيرة جنب بعض («تعديل / مسح») بقت زرار واحد، والمسح بيسأل قبل ما يعمل حاجة.
export const menuSheet = (title, items) => new Promise((resolve) => {
  const s = sheet(`<div class="f"><h2>${esc(title)}</h2>
    ${items.map(([k, label, danger]) => `<button class="btn ${danger ? 'danger' : 'alt'}" data-pick="${esc(k)}">${esc(label)}</button>`).join('')}
    <button class="btn ghost" id="menucancel" type="button">اقفلي</button></div>`);
  let done = false;
  const finish = (v) => { if (done) return; done = true; closeSheet(); resolve(v); };
  s.querySelectorAll('[data-pick]').forEach((b) => { b.onclick = () => finish(b.dataset.pick); });
  s.querySelector('#menucancel').onclick = () => finish(null);
});

// زرار «⋯» للسطر: 44px، والنقط مرسومة بالـCSS مش حرف
export const rowMore = (id, label = 'خيارات') => `<button class="rowmore" data-menu="${esc(String(id))}" aria-label="${esc(label)}"></button>`;

export function closeSheet() {
  const w = document.getElementById('sheetwrap'); if (!w) return;
  w.classList.remove('open'); setTimeout(() => { w.hidden = true; }, 180);
}

/** الشيت مفتوح دلوقتي؟ (الرجوع بيقفله قبل أي حاجة تانية) */
export function sheetOpen() {
  const w = document.getElementById('sheetwrap');
  return !!(w && !w.hidden && w.classList.contains('open'));
}

/**
 * زرار الرجوع بتاع الموبايل: بيرجع true لو البرنامج عرف يتصرف (بيقفل حاجة مفتوحة)،
 * وfalse لو مفيش حاجة — ساعتها الشل بيرجع لصفحة قبلها أو يقفل التطبيق.
 * الشل بينادي `window.__mhBack()` (MainActivity.onBackPressed).
 */
export function backAction() {
  if (sheetOpen()) { closeSheet(); return true; }
  // الدرج (القائمة) بيتقفل بالرجوع كمان، مش بس بالضغط على برّه
  if (state.drawer) { closeDrawer(); return true; }
  return false;
}
if (typeof window !== 'undefined') window.__mhBack = backAction;
// Every screen that adds a row opens the same sheet: same slide up, same way out, same buttons.

export function formSheet({ title, fields, submit, onSubmit }) {
  const s = sheet(`<form id="sheetform" class="f">
    <h2>${esc(title)}</h2>
    ${fields.map((f) => (f.options
      ? `<select name="${f.name}">${f.options.map(([v, l]) => `<option value="${v}" ${f.value === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`
      : `<input class="span2" name="${f.name}" ${f.type ? `type="${f.type}"` : ''} ${f.inputmode ? `inputmode="${f.inputmode}"` : ''} placeholder="${esc(f.placeholder || '')}" value="${f.value ?? ''}" ${f.required ? 'required' : ''} maxlength="${f.max || 200}" ${f.wide ? '' : ''}>`)).join('')}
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

export function bindTicks(root, after) {
  root.querySelectorAll('[data-tick]').forEach((b) => {
    b.onclick = () => act(async () => {
      const done = !b.classList.contains('on');
      await api('POST', `/api/routines/${b.dataset.tick}/tick`, { done });
      after ? after() : render();
    });
  });
}

// ---------- reminders ----------

export const KIND_AR = { training: 'تمرين', nursery: 'حضانة', other: 'موعد', wird: 'ورد', quran: 'حفظ', medication: 'دوا' };

export const DAY_AR = { sat: 'السبت', sun: 'الأحد', mon: 'الاتنين', tue: 'الثلاثاء', wed: 'الأربعاء', thu: 'الخميس', fri: 'الجمعة' };

export const DAY_ORDER = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];

export const daysLabel = (days) => (days.includes('daily') ? 'كل يوم' : DAY_ORDER.filter((d) => days.includes(d)).map((d) => DAY_AR[d]).join('، '));

export const dayChips = () => `<div class="days">${DAY_ORDER.map((d) => `<label><input type="checkbox" name="days" value="${d}"><span>${DAY_AR[d]}</span></label>`).join('')}<button type="button" class="link fs13" data-all="1">كل يوم</button></div>`;

export const wireDays = (form) => { const all = form.querySelector('[data-all]'); if (!all) return; all.onclick = () => { const boxes = [...form.querySelectorAll('input[name=days]')]; const every = boxes.every((b) => b.checked); boxes.forEach((b) => { b.checked = !every; }); }; };

export const pickedDays = (form) => [...form.querySelectorAll('input[name=days]:checked')].map((x) => x.value);

// سحب أفقي بين الفترات (أسبوع/شهر): يمين = اللي فات، شمال = الجاي — نفس اتجاه أزرار الشاشة.
// بيتحمّل على حاوية الشاشة، ومابيتدخّلش في أي تمرير رأسي أو تمرير أفقي طبيعي: لازم الحركة
// تكون أفقية بنسبة واضحة وأكتر من ٦٠px، وإلا بنسيبها للمتصفح.
export function swipePeriod(el, { prev, next } = {}) {
  if (!el) return;
  let x0 = null, y0 = 0, t0 = 0, axis = null;
  el.addEventListener('touchstart', (e) => {
    const t = e.touches && e.touches[0];
    if (!t) return;
    x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); axis = null;
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (x0 == null || axis) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    const dx = Math.abs(t.clientX - x0), dy = Math.abs(t.clientY - y0);
    if (dx > 12 || dy > 12) axis = dx > dy * 1.6 ? 'x' : 'y';
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const t = (e.changedTouches && e.changedTouches[0]) || null;
    const dx = t ? t.clientX - x0 : 0;
    const dy = t ? t.clientY - y0 : 0;
    const dt = Date.now() - t0;
    const wasX = axis === 'x';
    x0 = null; axis = null;
    if (!wasX || dt > 900) return;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    if (dx > 0) { if (prev) prev(); } else if (next) next();
  }, { passive: true });
}

export const routineRow = (r, { withDays } = {}) => {
  const mine = r.user_id === state.me.id;
  return `<div class="need ${r.done ? 'done' : ''}"><button class="check ${r.done ? 'on' : ''} dim" data-tick="${r.id}" ${mine ? '' : 'disabled'}>${r.done ? ICON.check : ''}</button>
    <div class="body"><div class="t">${esc(r.title)} ${r.private ? '<span class="pill">خاص</span>' : ''}</div>
    <div class="m">${esc(r.who)}${r.at ? ' · ' + r.at : ''}${r.detail ? ' · ' + esc(r.detail) : ''}${withDays ? ' · ' + (r.every_days ? `كل ${r.every_days} أيام` : daysLabel(r.days)) : ''}</div></div></div>`;
};
