// الراوتر: مين يتفتح على أي عنوان، وخدمة العمل (service worker) والتحديث الذاتي.

import { authView } from './auth.js';
import { $app, ICON, api, cairoNow, closeSheet, esc, formSheet, go, handTokenToShell, norm, sheet, state, syncClock } from './core.js';
export function quickAdd() {
  const s = sheet(`<div class="f"><h2>تحب تضيف إيه؟</h2>
    <div class="qgrid">
      <button class="qbtn" data-q="need">${ICON.wants}<span>احتياج</span></button>
      <button class="qbtn" data-q="spend">${ICON.money}<span>مصروف</span></button>
      <button class="qbtn" data-q="appt">${ICON.habits}<span>موعد</span></button>
      <button class="qbtn" data-q="routine">${ICON.adhkar}<span>ورد أو حفظ</span></button>
    </div>
    <button class="btn ghost" type="button" id="cancelsheet">إلغاء</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelectorAll('[data-q]').forEach((b) => b.onclick = async () => {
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
    } else if (q === 'appt') (await import('./screens/appointments.js')).appointmentForm();
    else (await import('./screens/today.js')).routineSheet();
  });
}

// كل شاشة بتتحمّل لما تتفتح: أول رسم بياخد today بس، والباقي على الطلب (import()).
// المتصفح بيكاش الموديول بعد أول مرة، والـservice worker بيحفظهم للعمل من غير نت.
const SCREENS = {
  today: () => import('./screens/today.js').then((m) => m.todayView),
  money: () => import('./screens/money.js').then((m) => m.moneyView),
  needs: () => import('./screens/wants.js').then((m) => m.needsView),
  wants: () => import('./screens/wants.js').then((m) => m.wantsView),
  chat: () => import('./screens/chat.js').then((m) => m.chatView),
  habits: () => import('./screens/appointments.js').then((m) => m.appointmentsView),
  media: () => import('./screens/media.js').then((m) => m.mediaView),
  adhkar: () => import('./screens/adhkar.js').then((m) => m.adhkarView),
  account: () => import('./screens/account.js').then((m) => m.accountView),
  users: () => import('./screens/account.js').then((m) => m.accountView),
  prayer: () => import('./screens/prayer.js').then((m) => m.prayerView),
  news: () => import('./screens/news.js').then((m) => m.newsView),
  server: () => import('./screens/server.js').then((m) => m.serverView),
  control: () => import('./screens/server.js').then((m) => m.serverView),
  bills: () => import('./screens/bills.js').then((m) => m.billsView),
  docs: () => import('./screens/docs.js').then((m) => m.docsView),
  rotations: () => import('./screens/rotations.js').then((m) => m.rotationsView),
  car: () => import('./screens/car.js').then((m) => m.carView),
  meals: () => import('./screens/meals.js').then((m) => m.mealsView),
  recipes: () => import('./screens/recipes.js').then((m) => m.recipesView),
  reports: () => import('./screens/reports.js').then((m) => m.reportsView),
};

export async function render() {
  clearInterval(state.poll);
  // a notification carries its screen, e.g. #/adhkar?part=morning
  const raw = (location.hash || '#/today').replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  const name = path || 'today';
  const params = new URLSearchParams(qs || '');
  if (name === 'adhkar' && params.get('part')) state.adhkarPart = params.get('part');
  try {
    if (!state.me) { try { state.me = await api('GET', '/api/me'); } catch { state.me = null; } }
    if (!state.me) { await authView('login'); return; }
    if (name === 'login' || name === '') return go('#/today');
    // الفئة ليها شاشة لوحدها: #/recipes/cat/chicken
    if (name.startsWith('recipes/cat/')) { const m = await import('./screens/recipes.js'); await m.categoryView(decodeURIComponent(name.slice(12))); handTokenToShell(); return; }
    const load = SCREENS[name] || SCREENS.today;
    await (await load())();
    handTokenToShell();
  } catch (e) { $app.innerHTML = `<div class="auth"><h1>Megahed's Home</h1><div class="err">${esc(e.message)}</div><button class="btn" onclick="location.reload()">جرّبي تاني</button></div>`; }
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
// الوقت من السيرفر مرة عند الإقلاع: الهيدر بيعرض ساعة القاهرة الصح مهما كانت ساعة الموبايل
syncClock();
