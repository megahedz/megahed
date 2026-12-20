// حسابك: هويتك، دعوة المدام، النسخة الاحتياطية، والخروج.

import { act, api, cairoNow, esc, go, shell, state, time12, toast } from '../core.js';
import { disablePush, enablePush, missedLine, pushState, shellDiag, shellNotify } from '../push.js';
import { render } from '../router.js';

// الطريق اللي الطلب وصل منه، من السيرفر نفسه (via في /api/me)
const VIA = { lan: 'شبكة البيت', tailnet: 'تيلسكيل', funnel: 'الإنترنت (فانل)', other: 'عنوان تاني' };
const VIA_HINT = { funnel: 'من بره البيت، والتحكم والحسابات مابيشتغلوش من هنا', other: 'مش شبكة البيت ولا تيلسكيل' };

export async function accountView() {
  const me = await api('GET', '/api/me');
  const ps = await pushState();
  const missed = state.missed || [];
  shell('account', `
  <div class="mnav"><b>حسابك</b><span></span></div>
  <section class="card"><h2>التنبيهات</h2>
    <div class="row flat"><div><div class="t">${ps.on ? 'شغالة على الجهاز ده' : 'مقفولة'}</div><div class="m">${ps.on ? 'بتوصل والبرنامج مقفول.' : ps.why}</div></div>
    ${ps.on ? '<button class="btn alt sm" id="pushtest">تجربة</button><button class="link muted13" id="pushoff">اقفل</button>' : '<button class="btn alt sm" id="pushon">شغّل</button>'}</div>
    <div class="sub mt8" id="pushdiag"></div>
    ${missedLine(missed, (() => { try { return JSON.parse(localStorage.getItem(`mh-adhkar-${state.me.id}-${cairoNow()}`) || '{}'); } catch { return {}; } })())}
    <div class="sub mt8" id="alarmline"></div>
  </section>
  <section class="card"><h2>${esc(me.name)}</h2>
    <div class="sub">${me.role === 'owner' ? 'صاحب البيت' : 'فرد في البيت'} · ${esc(me.members.map((m) => m.name).join(' · '))}</div>
    ${me.phone ? `<div class="sub tend" dir="ltr">${esc(me.phone.replace('+20', '0'))}</div>` : ''}
    <div class="sub mt6">متصل من: <b>${esc(VIA[me.via] || VIA.other)}</b>${VIA_HINT[me.via] ? ` — ${VIA_HINT[me.via]}` : ''}</div>
  </section>
  <section class="card"><h2>غيّر الباسورد</h2>
    <div class="sub">${me.weak
      ? 'باسوردك الحالي ٤ أرقام، وبيتقبل من شبكة البيت أو تيلسكيل بس — مش من النت العادي. غيّره لـ٨ حروف على الأقل وهتدخل من أي مكان.'
      : 'بعد التغيير، أي جهاز تاني داخل بحسابك بيخرج ويسجّل دخول من جديد.'}</div>
    <input id="pwold" type="password" placeholder="الباسورد الحالي" autocomplete="current-password" dir="auto">
    <input class="mt8" id="pwnew" type="password" placeholder="الباسورد الجديد (٨ حروف على الأقل)" autocomplete="new-password" dir="auto">
    <button class="btn alt sm mt10" id="pwgo">غيّره</button>
  </section>
  ${me.role === 'owner' ? `<section class="card"><h2>المدام</h2><div class="sub">كود لمرة واحدة، صالح ٣ أيام. هي تفتح نفس اللينك وتدوس «عندي كود دعوة».</div><div id="invbox"></div><button class="btn alt sm mt10" id="inv">اعمل كود دعوة</button></section>` : ''}
  ${me.role === 'owner' ? `<section class="card"><h2>نسخة احتياطية</h2><div class="sub">ملف واحد فيه كل حاجة: فلوسك وحساباتك، حساب المدام، الاحتياجات، الشات والعادات. نزّله واحفظه بره الموبايل.</div><a class="btn alt sm btnlink" href="/api/export" download>نزّل نسخة</a><div class="sub mt8">الرجوع منه بيتم من السيرفر بالأمر المكتوب في README.</div></section>` : ''}
  <section class="card"><h2>التطبيق</h2><div class="sub" id="appup">بيجيب…</div>
    <div class="sub mt8" id="shellorigin"></div></section>
  <section class="card"><h2>الأجهزة اللي داخلة</h2><div id="devices" class="sub">بيجيب…</div></section>
  <section class="card"><h2>خروج</h2><button class="btn ghost" id="logout">خروج من الجهاز ده</button>
    <div class="sub mt8">الخروج بيلغي توكن الجهاز ده كمان، فمش هيرجع يدخّلك لوحده.</div></section>`);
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
      alBox.innerHTML = bits.map((b, i) => `<div class="goldmt4"${i ? '' : ''}>${esc(b)}</div>`).join('');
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
  // من أنهي عنوان التطبيق فاتح دلوقتي: شبكة البيت، تيلسكيل، ولا الفانل العام — واللي اترد منه
  const so = document.getElementById('shellorigin');
  if (so) {
    let origin = '', codes = '';
    try { origin = window.MHShell && window.MHShell.origin ? String(window.MHShell.origin() || '') : ''; codes = window.MHShell && window.MHShell.codes ? String(window.MHShell.codes() || '') : ''; } catch { /* a browser has no shell */ }
    if (!origin) so.textContent = 'مفتوح في المتصفح، مش في التطبيق.';
    else {
      const kind = origin.includes('192.168.') ? 'شبكة البيت' : origin.includes('100.') ? 'تيلسكيل' : origin.includes('ts.net') ? 'الفانل العام (من أي شبكة)' : 'عنوان مخصص';
      so.innerHTML = `متصل من: <b>${esc(kind)}</b><div class="iso" dir="ltr">${esc(origin)}</div>${codes ? `<div class="iso" dir="ltr">${esc(codes)}</div>` : ''}`;
    }
  }
  api('GET', '/api/devices').then((d) => {
    const box = document.getElementById('devices');
    if (!box) return;
    box.innerHTML = d.devices.length ? d.devices.map((x) => `<div class="row" data-dev="${x.id}"><div><div class="t">${esc(x.label || 'جهاز')}</div>
        <div class="m">من ${esc(x.since)}${x.seen ? ' · آخر استخدام ' + esc(x.seen) : ''}${x.expired ? ' · منتهي' : ''}</div></div>
        <button class="link red13" data-devdel="${x.id}">شيله</button></div>`).join('') : 'مفيش أجهزة مسجلة';
    box.querySelectorAll('[data-devdel]').forEach((b) => { b.onclick = () => act(async () => { await api('DELETE', `/api/devices/${b.dataset.devdel}`); render(); }); });
  }).catch(() => { const box = document.getElementById('devices'); if (box) box.textContent = 'مش متاح دلوقتي'; });
  const iv = document.getElementById('inv');
  if (iv) iv.onclick = () => act(async () => { const r = await api('POST', '/api/invite'); document.getElementById('invbox').innerHTML = `<div class="big big26" dir="ltr">${esc(r.code)}</div>`; });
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
