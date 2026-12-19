// الدخول والتسجيل والإعداد أول مرة.

import { $app, api, esc, go, shell, shellId, state, toast } from './core.js';

export async function authView(mode) {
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
