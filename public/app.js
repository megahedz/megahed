// Megahed's Home - phase 1 client. Plain JS, no build step.
const $app = document.getElementById('app');
const state = { me: null, month: null, needsMonth: null, moneyMonth: null, chatAbout: null, poll: null, open: {}, adhkarPart: null, filesNeed: null, filesCat: null, pushOn: false };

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
function applyTheme() {
  const pref = themePref();
  const dark = pref === 'dark' || (pref === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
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
const KINDS = { bank: 'بنك', cash: 'كاش', card: 'كريديت كارد' };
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
};
function shell(active, inner, { wide } = {}) {
  const tabs = [['today', 'النهارده'], ...(state.me.role === 'owner' ? [['money', 'فلوسي']] : []), ['needs', 'القايمة'], ['habits', 'العادات'], ['chat', 'الشات']];
  $app.innerHTML = `<header class="top"><h1>Megahed's Home</h1><span class="who"><a href="#/account" class="who-link">${esc(state.me.name)}</a><button class="link" id="theme" aria-label="${THEME_LABEL[themePref()]}">${THEME_ICON[themePref()]}</button></span></header>
  <main>${inner}</main>
  <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/${k}" class="${k === active ? 'on' : ''}">${ICON[k]}<span>${l}</span></a>`).join('')}</nav>`;
  document.getElementById('theme').onclick = cycleTheme;
}
const go = (h) => { if (location.hash === h) render(); else location.hash = h; };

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
    ${m === 'login' ? '<button type="button" class="link" id="sw">عندي كود دعوة</button>' : m === 'register' ? '<button type="button" class="link" id="sw">رجوع للدخول</button>' : ''}</form>`;
  const sw = document.getElementById('sw'); if (sw) sw.onclick = () => authView(m === 'login' ? 'register' : 'login');
  document.getElementById('af').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { await api('POST', m === 'setup' ? '/api/setup' : m === 'register' ? '/api/register' : '/api/login', d); state.me = await api('GET', '/api/me'); go('#/today'); }
    catch (er) { document.getElementById('err').textContent = er.message; }
  };
}

// ---------- today: a summary of the day, never a form ----------
async function todayView() {
  const t = await api('GET', '/api/today'); const h = t.household; const hb = t.habits;
  const over = h.remaining != null && h.remaining < 0;
  const pct = h.budget ? Math.min(100, Math.max(0, (h.spent / h.budget) * 100)) : 0;
  const todays = hb.routines.filter((r) => r.today);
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
    <a class="link" href="#/needs" style="display:inline-block;margin-top:10px;padding-inline:0">القايمة ›</a>
  </section>
  <section class="card"><h2>مواعيد النهارده</h2>
    ${hb.schedules.length ? hb.schedules.map((x) => `<div class="row"><div><div class="t">${esc(x.title)}</div><div class="m">${x.start}${x.end ? ' – ' + x.end : ''}${x.place ? ' · ' + esc(x.place) : ''}</div></div><span class="pill">${KIND_AR[x.kind] || 'موعد'}</span></div>`).join('') : '<div class="empty">مفيش مواعيد النهارده</div>'}
  </section>
  <section class="card"><h2>ورد وحفظ النهارده</h2>
    ${todays.length ? todays.map((r) => routineRow(r)).join('') : '<div class="empty">مفيش ورد النهارده</div>'}
    <div class="need ${adhkarDone ? 'done' : ''}"><span class="check ${adhkarDone ? 'on' : ''}" style="display:grid">${adhkarDone ? '✓' : ''}</span>
      <div class="body"><div class="t">أذكار ${hb.adhkar === 'morning' ? 'الصباح' : 'المساء'}</div><div class="m">اضغط تفتح وتعدّ</div></div>
      <a class="link" href="#/adhkar" style="font-size:13px">افتح</a></div>
  </section>
  <section class="card"><h2>القهوة</h2>
    <div class="grid3"><div><div class="n">${nf.format(hb.coffee.cups)}</div><div class="l">فنجان النهارده</div></div><div><div class="n">${nf.format(hb.coffee.limit)}</div><div class="l">حدك</div></div><div><div class="n">${nf.format(Math.max(0, hb.coffee.limit - hb.coffee.cups))}</div><div class="l">فاضل</div></div></div>
    ${hb.coffee.cups >= hb.coffee.limit ? '<div class="sub" style="color:var(--red);margin-top:10px;font-weight:600">وصلت حدك النهارده. خفّف الباقي.</div>' : ''}
    <div style="display:flex;gap:8px;margin-top:12px"><button class="btn sm" data-coffee="1" style="flex:1">+ فنجان</button><button class="btn ghost sm" data-coffee="-1" style="flex:1">− فنجان</button></div>
  </section>`);
  bindTicks($app);
  $app.querySelectorAll('[data-coffee]').forEach((b) => { b.onclick = () => act(async () => { await api('POST', '/api/coffee', { delta: Number(b.dataset.coffee) }); render(); }); });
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
  <section class="card"><h2>ضيف احتياج</h2><form id="nf" class="f two" style="grid-template-columns:2fr 1fr"><input name="title" placeholder="إيه المطلوب؟" required maxlength="120"><input name="est" inputmode="decimal" placeholder="تمن تقريبي"><button class="btn" type="submit" style="grid-column:1/-1">إضافة</button></form>
    ${cur ? '<button class="btn ghost sm" id="small" style="margin-top:10px">مصروف صغير سريع (١٠ ج)</button>' : ''}</section>
  <section class="card"><h2>لسه (${nf.format(open.length)})</h2>${open.length ? open.map(row).join('') : '<div class="empty">مفيش حاجة مطلوبة</div>'}</section>
  <section class="card"><h2>اتجاب (${nf.format(done.length)})</h2>${done.length ? done.map(row).join('') : '<div class="empty">لسه مفيش</div>'}</section>
  <section class="card"><h2>المصروفات المتكررة</h2><div class="sub">بتنزل لوحدها في قايمة كل شهر بمبلغها الحالي. لو غيّرت المبلغ، الشهور اللي فاتت بتفضل زي ما كانت.</div>
    ${d.recurring.map((r) => `<div class="row" data-rid="${r.id}"><div><div class="t">${esc(r.title)}</div><div class="m">آخر تعديل ${esc(r.changed_at)}</div></div><div><b>${egp(r.amount)}</b> <button class="link" data-a="redit">تعديل</button><button class="link" data-a="rdel" style="color:var(--red)">إيقاف</button></div></div>`).join('')}
    <form id="rf" class="f two" style="grid-template-columns:2fr 1fr"><input name="title" placeholder="مثلاً: حضانة عبدالله" required maxlength="120"><input name="amount" inputmode="decimal" placeholder="المبلغ" required><button class="btn alt" type="submit" style="grid-column:1/-1">إضافة متكرر</button></form></section>`);
  document.getElementById('pm').onclick = () => { state.needsMonth = shiftMonth(month, -1); render(); };
  document.getElementById('nm').onclick = () => { state.needsMonth = shiftMonth(month, 1); render(); };
  const bf = document.getElementById('bf'); if (bf) bf.onsubmit = (e) => { e.preventDefault(); act(async () => { await api('PUT', '/api/budget', { month, amount: norm(new FormData(bf).get('amount')) }); toast('اتحفظ'); render(); }); };
  document.getElementById('nf').onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); act(async () => { await api('POST', '/api/needs', { month, title: f.get('title'), est: norm(f.get('est')) }); render(); }); };
  document.getElementById('rf').onsubmit = (e) => { e.preventDefault(); const f = new FormData(e.target); act(async () => { await api('POST', '/api/recurring', { title: f.get('title'), amount: norm(f.get('amount')) }); render(); }); };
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

// ---------- my money ----------
async function moneyView() {
  const month = state.moneyMonth || state.me.month; const d = await api('GET', `/api/money?month=${month}`);
  const accName = (id) => (d.accounts.find((a) => a.id === id) || {}).name || '';
  const today = new Date().toISOString().slice(0, 10);
  shell('money', `
  <div class="mnav"><button class="link" id="pm">‹ ${monthName(shiftMonth(month, -1))}</button><b>${monthName(month)}</b><button class="link" id="nm">${monthName(shiftMonth(month, 1))} ›</button></div>
  <section class="card"><h2>الشهر ده</h2><div class="grid3"><div><div class="n">${egp(d.salary_total)}</div><div class="l">مرتب</div></div><div><div class="n">${egp(d.total_spent)}</div><div class="l">صرفت</div></div><div><div class="n">${egp(d.balance_total)}</div><div class="l">رصيدك الكلي</div></div></div>
    <div style="margin-top:10px">${Object.entries(CATS).map(([k, l]) => `<div class="row"><span>${l}</span><b>${egp(d.by_category[k])}</b></div>`).join('')}</div></section>
  <section class="card"><h2>حساباتي</h2>${d.accounts.length ? d.accounts.map((a) => `<div class="row" data-aid="${a.id}"><div><div class="t">${esc(a.name)}</div><div class="m">${KINDS[a.kind]}${a.kind === 'card' ? ' · المستحق' : ''}</div></div><div><b>${egp(a.balance)}</b> <button class="link" data-a="aedit">تعديل</button></div></div>`).join('') : '<div class="empty">لسه مفيش حسابات</div>'}
    <form id="af" class="f two"><input name="name" placeholder="اسم الحساب" required maxlength="60"><select name="kind"><option value="bank">بنك</option><option value="cash">كاش</option><option value="card">كريديت كارد</option></select><input name="balance" inputmode="decimal" placeholder="الرصيد الحالي" style="grid-column:1/-1"><button class="btn alt" type="submit" style="grid-column:1/-1">إضافة حساب</button></form></section>
  ${d.accounts.length ? `<section class="card"><h2>سجّل المرتب</h2>${d.salaries.map((s) => `<div class="row"><div><div class="t">${egp(s.amount)}</div><div class="m">${esc(s.date)} · ${esc(accName(s.account_id))}</div></div><button class="link" data-del="salary/${s.id}" style="color:var(--red)">مسح</button></div>`).join('')}
    <form id="sf" class="f two"><input name="amount" inputmode="decimal" placeholder="المرتب" required><select name="account_id">${d.accounts.filter((a) => a.kind !== 'card').map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select><input name="date" type="date" value="${today}" style="grid-column:1/-1"><button class="btn alt" type="submit" style="grid-column:1/-1">سجّل المرتب</button></form></section>
  <section class="card"><h2>سجّل مصروف</h2>
    <form id="ef" class="f two"><input name="amount" inputmode="decimal" placeholder="المبلغ" required><select name="category">${Object.entries(CATS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select><select name="account_id" style="grid-column:1/-1">${d.accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select><input name="note" placeholder="ملاحظة (اختياري)" style="grid-column:1/-1" maxlength="200"><input name="date" type="date" value="${today}" style="grid-column:1/-1"><button class="btn" type="submit" style="grid-column:1/-1">سجّل</button></form>
    <div style="margin-top:10px">${d.expenses.map((e) => `<div class="row"><div><div class="t">${egp(e.amount)} · ${CATS[e.category]}</div><div class="m">${esc(e.date)} · ${esc(accName(e.account_id))}${e.note ? ' · ' + esc(e.note) : ''}</div></div><button class="link" data-del="expenses/${e.id}" style="color:var(--red)">مسح</button></div>`).join('')}</div></section>` : ''}
`);
  document.getElementById('pm').onclick = () => { state.moneyMonth = shiftMonth(month, -1); render(); };
  document.getElementById('nm').onclick = () => { state.moneyMonth = shiftMonth(month, 1); render(); };
  const submit = (id, url, map) => { const f = document.getElementById(id); if (f) f.onsubmit = (e) => { e.preventDefault(); const x = Object.fromEntries(new FormData(f)); act(async () => { await api('POST', url, map(x)); toast('اتسجل'); render(); }); }; };
  submit('af', '/api/accounts', (x) => ({ ...x, balance: norm(x.balance) || '0' }));
  submit('sf', '/api/salary', (x) => ({ ...x, amount: norm(x.amount), month: (x.date || '').slice(0, 7) }));
  submit('ef', '/api/expenses', (x) => ({ ...x, amount: norm(x.amount) }));
  $app.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { if (confirm('تمسح الحركة دي؟ الرصيد هيرجع زي ما كان.')) act(async () => { await api('DELETE', `/api/${b.dataset.del}`); render(); }); });
  $app.querySelectorAll('[data-aid] [data-a]').forEach((b) => b.onclick = () => { const id = b.closest('[data-aid]').dataset.aid; const v = prompt('الرصيد الجديد', d.accounts.find((a) => String(a.id) === id).balance); if (v !== null) act(async () => { await api('PATCH', `/api/accounts/${id}`, { balance: norm(v) }); render(); }); });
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

async function habitsView() {
  const d = await api('GET', '/api/habits');
  const ps = await pushState(); state.pushOn = ps.on;
  const dhikr = d.adhkar === 'morning' ? 'الصباح' : 'المساء';
  shell('habits', `
  <div class="mnav"><b>العادات</b><a class="link" href="#/files" style="font-size:14px">الملفات ›</a><a class="link" href="#/adhkar" style="font-size:14px">أذكار ${dhikr} ›</a></div>
  <section class="card" style="padding:14px 18px">
    <div class="row" style="border:0;padding:0"><div><div class="t">التنبيهات</div><div class="m">${ps.on ? 'شغالة على الجهاز ده، وبتوصل والبرنامج مقفول.' : 'مقفولة. البرنامج بيفكّرك وإنت فاتحه بس.'}</div></div>
    ${ps.on ? '<button class="btn alt sm" id="pushtest">تجربة</button><button class="link" id="pushoff" style="color:var(--ink2);font-size:13px">اقفل</button>' : '<button class="btn alt sm" id="pushon">شغّل</button>'}</div>
  </section>
  <div class="h3">المواعيد</div>
  <section class="card"><h2>المواعيد الأسبوعية</h2>
    ${d.all_schedules.map((x) => `<div class="row" data-sid="${x.id}"><div><div class="t">${esc(x.title)}</div><div class="m">${daysLabel(x.days)} · ${x.start}${x.end ? ' – ' + x.end : ''}${x.place ? ' · ' + esc(x.place) : ''}</div></div><button class="link" data-del="${x.id}" style="color:var(--red);font-size:13px">مسح</button></div>`).join('') || '<div class="empty">مفيش مواعيد</div>'}
    <form id="sf" class="f">
      <input name="title" placeholder="اسم الموعد" required maxlength="120">
      <div class="f two"><select name="kind"><option value="nursery">حضانة</option><option value="training">تمرين</option><option value="other">تاني</option></select><input name="place" placeholder="المكان (اختياري)" maxlength="80"></div>
      ${dayChips()}
      <div class="f two"><input name="start" type="time" required value="08:00"><input name="end" type="time"></div>
      <button class="btn alt" type="submit">ضيف موعد</button>
    </form>
  </section>
  <div class="h3">الورد والحفظ</div>
  <section class="card"><h2>كل الورد</h2>
    ${d.routines.map((r) => routineRow(r, { withDays: true })).join('') || '<div class="empty">لسه مفيش</div>'}
    <form id="rf" class="f">
      <div class="f two"><select name="kind"><option value="wird">ورد</option><option value="quran">حفظ</option><option value="medication">دوا</option><option value="other">تاني</option></select><input name="at" type="time" value="19:00"></div>
      <input name="title" placeholder="اسم الحاجة" required maxlength="120">
      <input name="detail" placeholder="تفاصيل (اختياري، مثلاً الجزء)" maxlength="200">
      ${dayChips()}
      <label class="switch"><span class="lbl">خاص بيك<span class="hint">محدش يشوفه غيرك</span></span><input type="checkbox" name="private"></label>
      <button class="btn alt" type="submit">ضيف</button>
    </form>
  </section>
  <div class="h3">إعدادات</div>
  <section class="card"><h2>القهوة</h2>
    <div class="sub">حدك ${nf.format(d.coffee.limit)} فنجان في اليوم، والنهارده ${nf.format(d.coffee.cups)}.</div>
    <form id="lf" class="f two" style="grid-template-columns:1fr 1fr"><input name="limit" inputmode="numeric" value="${d.coffee.limit}" aria-label="حد القهوة"><button class="btn alt" type="submit">حد القهوة</button></form>
  </section>
  <section class="card"><h2>الخاص</h2><div class="sub">حاجتك اللي محدش شايفها غيرك، وإنت اللي تقرر تشاركها ولا لأ.</div><a class="btn alt sm" href="#/private" style="display:inline-block;margin-top:10px;text-decoration:none">افتح الخاص</a></section>`);

  bindTicks($app);
  const pon = document.getElementById('pushon'); if (pon) pon.onclick = () => act(async () => { await enablePush(); render(); });
  const poff = document.getElementById('pushoff'); if (poff) poff.onclick = () => act(async () => { await disablePush(); render(); });
  const pt = document.getElementById('pushtest'); if (pt) pt.onclick = () => act(async () => { const r = await api('POST', '/api/push/test'); toast(r.sent ? 'اتبعتت تجربة' : 'مش عارفة تبعت، جرّب تقفلها وتفعّلها تاني'); });
  $app.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { if (confirm('تمسح الموعد ده؟')) act(async () => { await api('DELETE', `/api/schedules/${b.dataset.del}`); render(); }); }; });
  const lf = document.getElementById('lf');
  lf.onsubmit = (e) => { e.preventDefault(); act(async () => { await api('PUT', '/api/prefs', { key: 'coffee_limit', value: Number(new FormData(lf).get('limit')) }); toast('اتحفظ'); render(); }); };
  const sf = document.getElementById('sf'); wireDays(sf);
  sf.onsubmit = (e) => { e.preventDefault(); const f = new FormData(sf); act(async () => {
    await api('POST', '/api/schedules', { title: f.get('title'), kind: f.get('kind'), place: f.get('place'), days: pickedDays(sf), start: f.get('start'), end: f.get('end') || null });
    render(); }); };
  const rf = document.getElementById('rf'); wireDays(rf);
  rf.onsubmit = (e) => { e.preventDefault(); const f = new FormData(rf); act(async () => {
    await api('POST', '/api/routines', { kind: f.get('kind'), title: f.get('title'), detail: f.get('detail'), days: pickedDays(rf), at: f.get('at') || null, private: f.get('private') === 'on' });
    render(); }); };
}

async function adhkarView() {
  const d = await api('GET', '/api/adhkar' + (state.adhkarPart ? `?part=${state.adhkarPart}` : ''));
  state.adhkarPart = d.part;
  const key = `mh-dhikr-${state.me.id}-${new Date().toISOString().slice(0, 10)}-${d.part}`;
  let counts = {}; try { counts = JSON.parse(localStorage.getItem(key) || '{}'); } catch { counts = {}; }
  shell('adhkar', `
  <div class="mnav"><a class="link" href="#/habits" style="font-size:14px">‹ العادات</a><b>أذكار ${d.part === 'morning' ? 'الصباح' : 'المساء'}</b><span style="width:52px"></span></div>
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
  <div class="mnav"><a class="link" href="#/habits" style="font-size:14px">‹ العادات</a><b>الخاص</b><span style="width:52px"></span></div>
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
  <div class="mnav"><a class="link" href="#/habits" style="font-size:14px">‹ العادات</a><b>الملفات</b><span style="width:52px"></span></div>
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
  const h = location.hash || '#/today'; const name = h.replace('#/', '');
  try {
    if (!state.me) { try { state.me = await api('GET', '/api/me'); } catch { state.me = null; } }
    if (!state.me) return authView('login');
    if (name === 'login' || name === '') return go('#/today');
    if (name === 'money' && state.me.role !== 'owner') return go('#/today');
    await ({ today: todayView, money: moneyView, needs: needsView, chat: chatView, habits: habitsView, adhkar: adhkarView, files: filesView, private: privateView, account: accountView }[name] || todayView)();
  } catch (e) { $app.innerHTML = `<div class="auth"><h1>Megahed's Home</h1><div class="err">${esc(e.message)}</div><button class="btn" onclick="location.reload()">جرّب تاني</button></div>`; }
}
window.addEventListener('hashchange', render);

// ---------- install + self-update ----------
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('/sw.js').then((reg) => { setInterval(() => reg.update(), 30 * 60e3); document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update(); }); }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had || reloaded) return; reloaded = true; location.reload(); }); // new version took over: reload into it
}
render();
