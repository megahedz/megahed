// الدخول والتسجيل والإعداد أول مرة.

import { $app, api, esc, go, shell, shellId, state, toast } from './core.js';

export async function authView(mode) {
  const st = await api('GET', '/api/status');
  const setup = st.needs_setup;
  const m = setup ? 'setup' : mode === 'register' ? 'register' : 'login';
  const title = { setup: 'إعداد أول مرة', register: 'حساب جديد', login: 'دخول' }[m];
  $app.innerHTML = `<form class="auth" id="af" autocomplete="on"><img class="logo" src="/icon.svg" alt=""><div class="dots" id="adots" hidden><i></i><i></i><i></i></div><h1>Megahed's Home</h1><div class="sub">${title}</div>
    ${m === 'setup' ? '<input name="code" placeholder="كود الإعداد" autocomplete="off" required>' : ''}
    ${m === 'register' ? '<input name="invite" placeholder="كود الدعوة" autocomplete="off" required>' : ''}
    ${m !== 'login' ? '<input name="name" placeholder="اسمك" autocomplete="name" required>' : ''}
    ${m === 'login'
      ? '<input name="email" type="text" inputmode="text" placeholder="الإيميل أو رقم التليفون" autocomplete="username" dir="auto" required>'
      : '<input name="email" type="email" placeholder="الإيميل" autocomplete="email" dir="auto" required>'}
    <input name="password" type="password" placeholder="${m === 'login' ? 'الباسورد' : 'الباسورد (8 حروف على الأقل)'}" autocomplete="${m === 'login' ? 'current-password' : 'new-password'}" dir="auto" required>
    <div class="err" id="err"></div><button class="btn" type="submit">${title}</button>
    ${m === 'login' ? '<button type="button" class="link" id="sw">عندي كود دعوة</button>' : m === 'register' ? '<button type="button" class="link" id="sw">رجوع للدخول</button>' : ''}
    ${shellId() ? `<div class="sub shellid">shell ${esc(shellId())}</div>` : ''}</form>`;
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
  const adots = document.getElementById('adots');
  const dotsOn = (on) => { if (adots) adots.hidden = !on; };
  document.getElementById('af').onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    document.getElementById('err').textContent = '';
    dotsOn(true);
    try {
      const r = await api('POST', m === 'setup' ? '/api/setup' : m === 'register' ? '/api/register' : '/api/login', d);
      // التحقق بخطوتين: الباسورد عدّى، والباقي كود من أبليكيشن المصادقة
      if (r && r.need_totp) { totpStep(r.ticket); return; }
      state.me = await api('GET', '/api/me'); state.freshLogin = true; go('#/today');
    } catch (er) { document.getElementById('err').textContent = er.message; dotsOn(false); }
  };
}

// ---------- الرئيسية ----------
// الصلاة الجاية فوق في كتلة زرقا، وبعدها «النهاردة» قايمة واحدة بتتعلّم، وبعدها فلوس البيت،
// وبعدها «دلوقتي» (الحرارة والدولار والغسيل والدهب)، والقهوة، وسطر الأخبار.
// كل رقم هنا جاي من السيرفر. اللي مصدره مش راجع بيقول «مش متاح» بدل ما يخترع رقم.

// خطوة الكود: بتظهر بعد الباسورد بس، ومفيش جلسة قبلها. كود الاسترجاع في نفس الخانة لو
// الموبايل ضاع أو الأبليكيشن اتمسح — بيتكتب زي ما هو بالسطر.
function totpStep(ticket) {
  $app.innerHTML = `<form class="auth" id="tf"><img class="logo" src="/icon.svg" alt=""><div class="dots" id="tdots" hidden><i></i><i></i><i></i></div><h1>Megahed's Home</h1>
    <div class="sub">كود التحقق</div>
    <input name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="6 أرقام من أبليكيشن المصادقة" dir="ltr" required autofocus>
    <div class="sub mt6">مش معاك الموبايل؟ اكتبي كود استرجاع بدل الأرقام (زي ABCDE-12345).</div>
    <div class="err" id="err"></div>
    <button class="btn" type="submit">دخول</button>
    <button class="btn ghost" type="button" id="back">رجوع</button></form>`;
  document.getElementById('back').onclick = () => authView('login');
  const tdots = document.getElementById('tdots');
  document.getElementById('tf').onsubmit = async (e) => {
    e.preventDefault();
    const code = String(new FormData(e.target).get('code') || '');
    document.getElementById('err').textContent = '';
    if (tdots) tdots.hidden = false;
    try {
      await api('POST', '/api/login/totp', { ticket, code });
      state.me = await api('GET', '/api/me'); state.freshLogin = true; go('#/today');
    } catch (er) { document.getElementById('err').textContent = er.message; if (tdots) tdots.hidden = true; }
  };
}
