// حسابك: هويتك، دعوة المدام، النسخة الاحتياطية، والخروج.

import { act, api, cairoNow, closeSheet, esc, go, menuSheet, nf, rowMore, shell, sheet, state, time12, toast } from '../core.js';
import { disablePush, enablePush, missedLine, openGuide, pushHeadline, pushState, shellDiag, shellDiagRaw, shellNotify } from '../push.js';
import { render } from '../router.js';
import { usersPanel } from './control.js';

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
    <div class="row flat pushrow"><div><div class="t" id="pushtitle">${ps.on ? 'شغالة على الجهاز ده' : 'مقفولة'}</div><div class="m" id="pushsub">${ps.on ? 'بتوصل والبرنامج مقفول.' : ps.why}</div></div>
    ${ps.on ? '' : '<button class="btn alt sm" id="pushon">شغّلي</button>'}</div>
    <details class="fold"><summary>تفاصيل</summary>
      ${shellNotify() ? '<div class="mt8"><button class="btn alt sm" id="pushtest">جرّبي إشعار دلوقتي</button></div><div class="mt8"><button class="btn ghost sm" id="notifguide">دليل التشغيل</button></div>' : ''}
      ${ps.on ? '<div class="mt8"><button class="btn ghost sm" id="serverpush">جرّبي من السيرفر</button></div><div class="mt8"><button class="link muted13" id="pushoff">اقفلي</button></div>' : ''}
      <div class="sub mt8" id="pushdiag"></div>
      <div class="sub mt8" id="pollline"></div>
      ${missedLine(missed, (() => { try { return JSON.parse(localStorage.getItem(`mh-adhkar-${state.me.id}-${cairoNow()}`) || '{}'); } catch { return {}; } })())}
      <div class="sub mt8" id="alarmline"></div>
    </details>
  </section>
  ${bioCard()}
  <section class="card"><h2>${esc(me.name)}</h2>
    <div class="sub">${me.role === 'owner' ? 'صاحب البيت' : 'فرد في البيت'} · ${esc(me.members.map((m) => m.name).join(' · '))}</div>
    ${me.phone ? `<div class="sub tend" dir="ltr">${esc(me.phone.replace('+20', '0'))}</div>` : ''}
    <div class="sub mt6">متصل من: <b>${esc(VIA[me.via] || VIA.other)}</b>${VIA_HINT[me.via] ? ` — ${VIA_HINT[me.via]}` : ''}</div>
  </section>
  <section class="card"><h2>غيّر الباسورد</h2>
    <div class="sub">${me.weak
      ? 'باسوردك الحالي 4 أرقام، وبيتقبل من شبكة البيت أو تيلسكيل بس — مش من النت العادي. غيّره لـ8 حروف على الأقل وهتدخل من أي مكان.'
      : 'بعد التغيير، أي جهاز تاني داخل بحسابك بيخرج ويسجّل دخول من جديد.'}</div>
    <input id="pwold" type="password" placeholder="الباسورد الحالي" autocomplete="current-password" dir="auto">
    <input class="mt8" id="pwnew" type="password" placeholder="الباسورد الجديد (8 حروف على الأقل)" autocomplete="new-password" dir="auto">
    <button class="btn alt sm mt10" id="pwgo">غيّره</button>
  </section>
  ${me.role === 'owner' ? `<section class="card"><h2>المدام</h2><div class="sub">كود لمرة واحدة، صالح 3 أيام. هي تفتح نفس اللينك وتدوس «عندي كود دعوة».</div><div id="invbox"></div><button class="btn alt sm mt10" id="inv">اعمل كود دعوة</button></section>` : ''}
  ${me.role === 'owner' ? `<section class="card"><h2>نسخة احتياطية</h2><div class="sub">ملف واحد فيه كل حاجة: فلوسك وحساباتك، حساب المدام، الاحتياجات، الشات والعادات. نزّله واحفظه بره الموبايل.</div><a class="btn alt sm btnlink" href="/api/export" download>نزّل نسخة</a><div class="sub mt8">الرجوع من النسخة بيستبدل قاعدة البيانات كلها، فمش معمول بزرار في البرنامج. لو احتجته، قوللي وأنا أعمله — مش محتاج تكتب أي أمر.</div></section>` : ''}
  ${me.role === 'owner' ? '<section class="card"><h2>التحقق بخطوتين</h2><div class="sub" id="totpbox"><span class="skel" aria-label="بيجيب"></span></div><div id="totpacts" class="mt10"></div></section>' : ''}
  <section class="card"><h2>التطبيق</h2><div class="sub" id="appup"><span class="skel" aria-label="بيجيب"></span></div>
    <div class="sub mt8" id="shellorigin"></div></section>
  <section class="card"><h2>الأجهزة اللي داخلة</h2><div id="devices" class="sub"><span class="skel" aria-label="بيجيب"></span></div></section>
  <section class="card"><h2>خروج</h2><button class="btn ghost" id="logout">خروج من الجهاز ده</button>
    <div class="sub mt8">الخروج بيلغي توكن الجهاز ده كمان، فمش هيرجع يدخّلك لوحده.</div></section>
  ${me.role === 'owner' ? '<div id="usersec"></div>' : ''}
`);
  // قسم الحسابات تحت حسابك، للمالك بس
  if (me.role === 'owner') {
    const sec = document.getElementById('usersec');
    if (sec) {
      const panel = await usersPanel().catch(() => null);
      if (panel && sec.isConnected) { sec.innerHTML = panel.html; panel.bind(sec); }
    }
  }
  const pdl = document.getElementById('pushdiag');
  // العنوان من حالة السلسلة نفسها: لو المنبّهات أو البطارية ممانعين، مابنقولش «بتوصل»
  const raw = shellDiagRaw();
  const head = pushHeadline(raw, ps);
  const tEl = document.getElementById('pushtitle');
  const sEl = document.getElementById('pushsub');
  if (head && tEl && sEl) { tEl.textContent = head.title; sEl.textContent = head.sub; }
  // الحالة بتتقرا من جديد كل ما الشاشة تبان: هو بيغيّر الإذن من إعدادات أندرويد ويرجع،
  // فلازم الكارت يقول الحقيقة وقت ما هو شايفه، مش اللي كان وقت ما الشاشة اترسمت
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); }, { once: true });
  if (pdl) shellDiag().then((lines) => {
    if (!lines || !lines.length || !pdl.isConnected) return;
    // كل سطر حلقة في السلسلة، عشان اللي يقرا يعرف فين بالظبط الوقفة
    pdl.innerHTML = lines.map((l) => `<div class="sub mt6">${esc(l)}</div>`).join('');
    // كل سطر ممكن يبقى غلط وله إعداد بيفتح من هنا، والإذن أهمهم:
    // من غير إذن أندرويد مفيش إشعار بيطلع أصلاً، مهما عملت الخدمة.
    const fixes = [];
    if (!raw || !raw.perm || !raw.allowed) {
      fixes.push(['notif', 'افتحي إعدادات إشعارات التطبيق', 'أندرويد رافض إشعارات التطبيق ده. من الشاشة اللي هتفتح: الإشعارات ← اسمحي.']);
    }
    // القناة نفسها مكتومة: القناة بتتعمل مرة واحدة، واسمها القديم كان زي قناة الخدمة بالظبط،
    // فممكن يكون كتم «تذكيرات البيت» بالغلط وهو فاكر إنه بيكتم سطر الخدمة.
    if (raw && Number(raw.ch) === 0) fixes.push(['channel', 'افتحي قناة التذكيرات', 'قناة «تذكيرات البيت» مكتومة من إعدادات أندرويد. من الشاشة اللي هتفتح: خلّيها مسموحة.']);
    if (raw && raw.exact === false) fixes.push(['exact', 'اسمحي بالمنبّهات الدقيقة', 'أندرويد مش مدّي إذن المنبّهات الدقيقة، فالتذكير ممكن يتأخر دقايق.']);
    if (raw && raw.batt === false) fixes.push(['battery', 'افتحي إعدادات البطارية', 'أندرويد ممكن يقفل الخدمة وهي شغالة. استثني التطبيق من تحسين البطارية.']);
    fixes.push(['app', 'افتحي إعدادات التطبيق', 'لو فيه حاجة تانية مقفولة (بيانات في الخلفية، أو بدء تشغيل تلقائي).']);
    pdl.insertAdjacentHTML('beforeend', fixes.map(([k, label, why]) =>
      `<div class="mt8"><button class="btn alt sm" data-fix="${k}">${esc(label)}</button><div class="sub mt6">${esc(why)}</div></div>`).join(''));
    // «افحص الودجت»: نفس اللي اللانشر بيعمله — بيفتح الـlayouts من غير ثيم البرنامج، وبيبني
    // RemoteViews ويعملها apply — وبيطبع اسم أي استثناء بالكامل. النتيجة تفضل على الشاشة عشان تتصوّر.
    pdl.insertAdjacentHTML('beforeend', '<div class="mt8"><button class="btn alt sm" id="wprobe" type="button">افحص الودجت</button><div class="sub mt6" id="wprobeout"></div></div>');
    const wbtn = pdl.querySelector('#wprobe'), wout = pdl.querySelector('#wprobeout');
    if (wbtn) wbtn.onclick = () => {
      const sh = (() => { try { return window.MHWidget || null; } catch { return null; } })();
      if (!sh || !sh.probe) { if (wout) wout.textContent = 'الفحص ده في التطبيق بس'; return; }
      if (wout) wout.textContent = 'بيفحص…';
      let r = null;
      try { r = JSON.parse(String(sh.probe() || '{}')); } catch { r = null; }
      if (!wout) return;
      wout.innerHTML = (!r || !Array.isArray(r.lines)) ? 'الفحص مش رجع نتيجة'
        : r.lines.map((l) => `<div class="mt6">${esc(String(l))}</div>`).join('');
    };
    pdl.querySelectorAll('[data-fix]').forEach((b) => { b.onclick = () => act(async () => {
      const sn = shellNotify();
      if (!sn) { toast('الإعدادات دي في التطبيق بس'); return; }
      try {
        if (b.dataset.fix === 'exact') sn.askExact();
        else sn.settings(b.dataset.fix);
      } catch { toast('افتحي الإعدادات بالإيد من إعدادات الموبايل'); }
    }); });
  });
  const ng = document.getElementById('notifguide');
  if (ng) ng.onclick = () => openGuide();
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
      + (latest != null ? `<br>اللي على السيرفر: <b>${esc(String(latest))}</b>${srv.sha ? ` (${esc(String(srv.sha))})` : ''}` : '')
      // الريل الأقدم من السيرفر: مابنعرضوش كتحديث، بنقوله بصراحة
      + (srv && srv.behind
        ? `<br><b>النسخة الجاهزة على السيرفر أقدم من الكود اللي شغال عليه</b>${srv.running ? ` (${esc(String(srv.running))})` : ''}. مش هننزّلها — استني بناء جديد.`
        : newer ? '<br>فيه نسخة أحدث جاهزة.' : (cur != null && latest != null ? '<br>إنت على آخر نسخة.' : ''));
    if (newer && sh && !(srv && srv.behind)) {
      const b = document.createElement('button');
      b.className = 'btn alt sm'; b.id = 'appupd'; b.textContent = 'حدّثي التطبيق'; b.style.marginTop = '10px';
      b.onclick = () => {
        const r = String(sh.install() || '');
        toast(r === 'downloading' ? 'بنزّل النسخة الجديدة، وشاشة التسطيب هتفتح لوحدها' :
          r === 'perm' ? 'أندرويد محتاج إذن مرة واحدة: اسمحي لـ Megahed\'s Home إنه يثبّت تطبيقات، وبعد كده كل التحديثات بتعدي' :
          r === 'current' ? 'إنت على آخر نسخة' :
          r === 'noauth' ? 'سجّل دخول الأول' : 'التحديث مش عارف يبدأ دلوقتي');
      };
      upBox.after(b);
    }
  }
  // آخر أسئلة الموبايل للسيرفر: لو الخدمة وقفت، الفراغ بيبان هنا قبل أي حاجة تانية
  try {
    const lg = await api('GET', '/api/reminders/log');
    const box = document.getElementById('pollline');
    if (box && lg && Array.isArray(lg.polls)) {
      if (!lg.polls.length) box.textContent = 'الموبايل لسه ماسألش السيرفر ولا مرة.';
      else {
        const hm = (s) => { const t = new Date(s); return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`; };
        box.innerHTML = lg.polls.slice(0, 3).map((p) => `<div>آخر سؤال (من سجلي السيرفر) ${hm(p.at)} · رجّع ${nf.format(p.n)} ${p.n === 1 ? 'بند' : 'بنود'}</div>`).join('');
      }
    }
  } catch { /* الشاشة بتفضل شغالة */ }
  // تذكير الصلوات: الافتراضي على السيرفر مقفول (prayer_remind = '0')، ولو مقفول مفيش تذكير
  // صلاة بيتبعت أصلاً — والحالة دي كانت بتبان زي «مفيش إشعار» بالظبط. بنسمّيها هنا.
  try {
    const pr = await api('GET', '/api/prayer');
    const host = document.getElementById('alarmline');
    if (host && pr && pr.remind === false) {
      const d = document.createElement('div');
      d.className = 'goldmt4';
      d.innerHTML = 'تذكير الصلوات: <b>مقفول</b> — <a class="link" href="#/prayer">شغّله من مواقيت الصلاة</a>';
      host.after(d);
    }
  } catch { /* الشاشة بتفضل شغالة */ }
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
        b.className = 'btn alt sm'; b.textContent = 'اسمحي بالمنبّهات الدقيقة'; b.style.marginTop = '10px';
        b.onclick = () => { try { sn.askExact(); } catch { toast('من إعدادات الموبايل: التطبيقات ← Megahed\'s Home ← المنبّهات والتذكيرات'); } };
        alBox.after(b);
      }
      if (a.battery_ok === false) {
        const b = document.createElement('button');
        b.className = 'btn alt sm'; b.textContent = 'اسمحي بالبطارية'; b.style.marginTop = '10px';
        b.onclick = () => { try { sn.askBattery(); } catch { toast('من إعدادات الموبايل: البطارية ← بدون قيود'); } };
        alBox.after(b);
      }
    }
  }
  const pwgo = document.getElementById('pwgo');
  if (pwgo) pwgo.onclick = () => act(async () => {
    const old = String((document.getElementById('pwold') || {}).value || '');
    const nw = String((document.getElementById('pwnew') || {}).value || '');
    if (!old || !nw) { toast('اكتبي الباسورد القديم والجديد'); return; }
    await api('POST', '/api/password', { old, new: nw });
    toast('اتغيّر. سجّل دخول تاني بالباسورد الجديد.');
    state.me = null; go('#/');
  });
  const bio = document.getElementById('biotoggle');
  if (bio) bio.onclick = () => {
    const sn = shellNotify();
    if (!sn || typeof sn.bioSet !== 'function') { toast('قفل البصمة في التطبيق بس'); return; }
    const on = !(typeof sn.bioOn === 'function' && sn.bioOn());
    sn.bioSet(on);
    toast(on ? 'القفل اتفعّل — بصمة واحدة عشان يتأكد' : 'القفل اتقفل');
    setTimeout(render, 800);
  };
  const pon = document.getElementById('pushon'); if (pon) pon.onclick = () => act(async () => { await enablePush(); render(); });
  const poff = document.getElementById('pushoff'); if (poff) poff.onclick = () => act(async () => { await disablePush(); render(); });
  // B5: إشعار حقيقي من السيرفر — بيتحط تذكير وقته عدّى، والفون بيسحبه في سؤاله الدوري
  const sp = document.getElementById('serverpush'); if (sp) sp.onclick = () => act(async () => {
    const r = await api('POST', '/api/notify/now-test', {});
    toast(`السيرفر حطي تذكير الساعة ${r.at} — هيوصلك مع سحب الفون (خلال دقايق)`);
  });
  const pt = document.getElementById('pushtest'); if (pt) pt.onclick = () => act(async () => {
    const sn = shellNotify();
    if (!sn) { toast('التجربة دي في التطبيق بس'); return; }
    const r = String(sn.test() || '');
    toast(r === 'sent' ? 'الإشعار جايلك بعد 5 ثواني. اقفلي البرنامج وشوفيه وهو مقفول.' :
      r === 'no_perm' ? 'أندرويد مش مدي للتطبيق إذن الإشعارات. افتحي إعدادات الموبايل ← التطبيقات ← Megahed\'s Home ← الإشعارات واسمح بها.' :
      r === 'blocked' ? 'الإشعارات مقفولة من إعدادات الموبايل للتطبيق ده.' :
      r === 'channel_off' ? 'قناة التذكيرات مقفولة في إعدادات الإشعارات.' :
      r === 'no_exact' ? 'أندرويد مش مدّي إذن المنبّهات الدقيقة. افتحي: إعدادات الموبايل ← التطبيقات ← Megahed\'s Home ← المنبّهات والتذكيرات ← اسمحي.' : 'التجربة ماجاتش');
  });
  // الأجهزة: كل واحد بيتشال من هنا، والتوكن بتاعه بيبقى لاغي في الساعة دي
  // من أنهي عنوان التطبيق فاتح دلوقتي: شبكة البيت، تيلسكيل، ولا الفانل العام — واللي اترد منه
  const so = document.getElementById('shellorigin');
  if (so) {
    let origin = '', codes = '', build = '';
    try { origin = window.MHShell && window.MHShell.origin ? String(window.MHShell.origin() || '') : ''; codes = window.MHShell && window.MHShell.codes ? String(window.MHShell.codes() || '') : ''; build = window.MHShell && window.MHShell.build ? String(window.MHShell.build() || '') : ''; } catch { /* a browser has no shell */ }
    if (!origin) so.textContent = 'مفتوح في المتصفح، مش في التطبيق.';
    else {
      const kind = origin.includes('192.168.') ? 'شبكة البيت' : origin.includes('100.') ? 'تيلسكيل' : origin.includes('ts.net') ? 'الفانل العام (من أي شبكة)' : 'عنوان مخصص';
      so.innerHTML = `متصل من: <b>${esc(kind)}</b><div class="iso" dir="ltr">${esc(origin)}</div>${codes ? `<div class="iso" dir="ltr">${esc(codes)}</div>` : ''}${build ? `<div class="muted13">نسخة التطبيق: <span dir="ltr">${esc(build)}</span></div>` : ''}`;
    }
  }
  api('GET', '/api/devices').then((d) => {
    const box = document.getElementById('devices');
    if (!box) return;
    box.innerHTML = d.devices.length ? d.devices.map((x) => `<div class="row" data-dev="${x.id}"><div><div class="t">${esc(x.label || 'جهاز')}</div>
        <div class="m">من ${esc(x.since)}${x.seen ? ' · آخر استخدام ' + esc(x.seen) : ''}${x.expired ? ' · منتهي' : ''}</div></div>
        ${rowMore(x.id, `خيارات ${x.label || 'جهاز'}`)}</div>`).join('') : 'مفيش أجهزة مسجلة';
    // شيل الجهاز بيسأل الأول: ده اللي بيطلّع أي جهاز تاني من الحساب
    box.querySelectorAll('[data-menu]').forEach((b) => { b.onclick = async () => {
      const dev = d.devices.find((x) => String(x.id) === b.dataset.menu);
      if (!dev) return;
      const pick = await menuSheet(dev.label || 'جهاز', [['del', 'شيله من الحساب', true]]);
      if (pick !== 'del') return;
      if (!confirm(`نشيل «${dev.label || 'جهاز'}» من الأجهزة الداخلة؟`)) return;
      act(async () => { await api('DELETE', `/api/devices/${dev.id}`); toast('اتشال'); render(); });
    }; });
  }).catch(() => { const box = document.getElementById('devices'); if (box) box.textContent = 'مش متاح دلوقتي'; });
  const iv = document.getElementById('inv');
  if (iv) iv.onclick = () => act(async () => { const r = await api('POST', '/api/invite'); document.getElementById('invbox').innerHTML = `<div class="big big26" dir="ltr">${esc(r.code)}</div>`; });
  loadTotp();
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

/** قفل البصمة: شطر في حسابك، وبيبان بس لو الجهاز بيدعمه */
function bioCard() {
  const sn = shellNotify();
  if (!sn || typeof sn.bioSupported !== 'function' || !sn.bioSupported()) return '';
  let on = false;
  try { on = !!(sn.bioOn && sn.bioOn()); } catch { on = false; }
  return `<section class="card"><h2>قفل البرنامج</h2>
    <div class="row flat"><div><div class="t">افتحي البرنامج بالبصمة</div><div class="m">البصمة بتحرس فتح البرنامج على الجهاز ده. البصمة نفسها مابتتخزنش، ولو شيلتها من الموبايل بيرجع يطلب باسورد حسابك.</div></div>
    <button class="btn ${on ? 'alt' : ''} sm" id="biotoggle">${on ? 'اقفله' : 'شغّله'}</button></div>
  </section>`;
}

// ---------- router ----------

// ---------- التحقق بخطوتين ----------
// TOTP قياسي: السر بيتولد على السيرفر، والـQR بيتولد على السيرفر كمان (مفيش خدمة برة بتشوف
// السر). لو ماعرفش يصوّر الـQR، فيه المفتاح مكتوب بيتكتب بالإيد في الأبليكيشن.
async function loadTotp() {
  const box = document.getElementById('totpbox');
  if (!box) return;
  const acts = document.getElementById('totpacts');
  const st = await api('GET', '/api/totp').catch(() => null);
  if (!st) { box.textContent = 'مش متاح دلوقتي'; return; }
  if (st.on) {
    box.innerHTML = 'مفعّل. الدخول من أي جهاز جديد بيطلب كود من أبليكيشن المصادقة، وأكواد الاسترجاع اللي حفظتها بتشتغل مكانه.';
    acts.innerHTML = '<button class="btn ghost sm" id="totpoff">اقفله</button>';
    document.getElementById('totpoff').onclick = totpOff;
  } else {
    box.innerHTML = 'مقفول. لو فعّلته، أي دخول جديد هيطلب كود من أبليكيشن المصادقة (Google Authenticator أو أي واحد بيقرا TOTP).';
    acts.innerHTML = '<button class="btn sm" id="totpon">فعّله</button>';
    document.getElementById('totpon').onclick = totpOn;
  }
}

function totpOn() {
  const s = sheet(`<div class="f"><h2>تفعيل التحقق بخطوتين</h2>
    <div class="sub">اكتبي باسوردك الأول، وبعدها هتشوف QR تمسحه بالأبليكيشن.</div>
    <input name="password" type="password" placeholder="الباسورد" autocomplete="current-password" dir="auto">
    <button class="btn" id="tnext">التالي</button>
    <button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#tnext').onclick = () => act(async () => {
    const password = s.querySelector('[name=password]').value;
    const r = await api('POST', '/api/totp/start', { password });
    totpScan(r);
  });
}

function totpScan({ secret, qr }) {
  const pretty = String(secret).replace(/(.{4})/g, '$1 ').trim();
  const s = sheet(`<div class="f"><h2>امسحي الكود</h2>
    <div class="sub">افتحي أبليكيشن المصادقة وامسح الـQR. لو مش عارفة تصوّريه، اكتبي المفتاح بالإيد.</div>
    <div class="qrbox">${qr}</div>
    <div class="sub mt6">المفتاح (لو محتاج تكتبه):</div>
    <pre class="keyline" dir="ltr">${esc(pretty)}</pre>
    <div class="sub mt6">وبعدها اكتبي الكود اللي الأبليكيشن بيظهره:</div>
    <input name="code" inputmode="numeric" placeholder="6 أرقام" dir="ltr" autocomplete="one-time-code">
    <button class="btn" id="tcode">خلّص التفعيل</button>
    <button class="btn ghost" id="cancelsheet" type="button">بعدين</button></div>`);
  s.querySelector('#cancelsheet').onclick = () => { closeSheet(); loadTotp(); };
  s.querySelector('#tcode').onclick = () => act(async () => {
    const r = await api('POST', '/api/totp/enable', { code: String(s.querySelector('[name=code]').value || '') });
    totpCodes(r.recovery || []);
  });
}

function totpCodes(codes) {
  const text = codes.join('\n');
  const s = sheet(`<div class="f"><h2>أكواد الاسترجاع</h2>
    <div class="sub">دي بتتعرض مرة واحدة. كل كود بيشتغل مرة واحدة بدل كود الأبليكيشن لو الموبايل ضاع أو الأبليكيشن اتمسح. احفظهم أو اطبعهم دلوقتي.</div>
    <pre class="keyline codes" dir="ltr">${esc(text)}</pre>
    <button class="btn alt" id="tdl">نزّلهم ملف</button>
    <button class="btn alt" id="tprint">اطبعهم</button>
    <button class="btn ghost" id="cancelsheet" type="button">حفظتهم، اقفلي</button></div>`);
  s.querySelector('#cancelsheet').onclick = () => { closeSheet(); render(); };
  s.querySelector('#tdl').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`Megahed's Home — أكواد الاسترجاع\nكل كود بيشتغل مرة واحدة.\n\n${text}\n`], { type: 'text/plain;charset=utf-8' }));
    a.download = 'megaheds-home-recovery-codes.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  s.querySelector('#tprint').onclick = () => window.print();
}

function totpOff() {
  const s = sheet(`<div class="f"><h2>إلغاء التحقق بخطوتين</h2>
    <div class="sub">الباسورد + الكود الحالي. بعد كده الدخول هيبقى باسورد وبس.</div>
    <input name="password" type="password" placeholder="الباسورد" autocomplete="current-password" dir="auto">
    <input name="code" inputmode="numeric" placeholder="الكود الحالي" dir="ltr">
    <button class="btn danger solid" id="toff">اقفله</button>
    <button class="btn ghost" id="cancelsheet" type="button">رجوع</button></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#toff').onclick = () => act(async () => {
    await api('POST', '/api/totp/disable', { password: s.querySelector('[name=password]').value, code: s.querySelector('[name=code]').value });
    closeSheet(); toast('اتقفل'); render();
  });
}
