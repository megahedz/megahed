// التحكم في السيرفر والحاويات — للمالك بس. كل أمر بيعدي على بوابة السيرفر: مالك، مش من
// الفانل، وتصريح باسورد صالح ٥ دقايق. الصفحة بتخلي التصريح في الميموري وبس (مابيتخزنش)،
// وأي 401 معناه «اكتب الباسورد تاني».
import { pi } from '/icons.js';
import { api, esc, formSheet, sheet, closeSheet, toast, act } from '../core.js';
import { render } from '../router.js';

export const CONTROL_ICON = { control: pi('sliders'), users: pi('users-three') };

/** التصريح في الميموري: عمره ٥ دقايق على السيرفر، وبيتبعت مع كل أمر */
let grant = '';
export const hasGrant = () => !!grant;

/** بيسأل الباسورد ويفتح التحكم — شيت واحد بيستخدمه التحكم والحسابات */
export function askPassword(what = 'التحكم في السيرفر') {
  const s = sheet(`<div class="player"><h2>${esc(what)}</h2>
    <div class="sub">اكتب باسوردك. التصريح بيبقى صالح ٥ دقايق وبعدها بيطلب تاني.</div>
    <input id="ctlpass" type="password" placeholder="الباسورد" autocomplete="current-password" dir="auto" class="mt8">
    <div class="err" id="ctlerr"></div>
    <div class="f two mt12"><button class="btn" id="ctlgo" type="button">افتح</button><button class="btn ghost" id="cancelsheet" type="button">إلغاء</button></div></div>`);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#ctlgo').onclick = () => act(async () => {
    const pw = String(s.querySelector('#ctlpass').value || '');
    if (!pw) { s.querySelector('#ctlerr').textContent = 'اكتب الباسورد'; return; }
    const r = await api('POST', '/api/control/unlock', { password: pw });
    grant = r.grant;
    closeSheet();
    toast('التحكم مفتوح ٥ دقايق');
    render();
  }, s.querySelector('#ctlgo'));
}

/** أي نداء تحكم: لو التصريح خلص، بنقول للمستخدم يكتب الباسورد تاني بدل ما نقول «خطأ» */
async function call(method, url, body) {
  if (!grant) { askPassword(); throw new Error('اكتب الباسورد الأول'); }
  try {
    return await api(method, url, body, { 'x-mh-grant': grant });
  } catch (e) {
    if (String(e.message).includes('الباسورد مطلوب')) { grant = ''; askPassword(); }
    throw e;
  }
}

const fmtDate = (s) => (s ? String(s).replace(' ', ' · ') : '—');


// تأكيد قبل أي أمر بيمس السيرفر. البرنامج مفتوح على النت من الفانل، فالأوامر دي مش بتتنفذ
// بدوسة واحدة: الشيت بيقول اللي هيحصل بالظبط، وأخطر أمر (تنويم السيرفر) بيتطلب كتابة الكلمة.
function confirmDanger({ title, what, ok, word }) {
  return new Promise((resolve) => {
    const s = sheet(`<div class="f"><h2>${esc(title)}</h2>
      <div class="sub">${what}</div>
      ${word ? `<input name="c" placeholder="اكتب «${esc(word)}» للتأكيد" aria-label="تأكيد" autocomplete="off">` : ''}
      <button class="btn danger" id="dyes">${esc(ok || 'أيوه، نفّذ')}</button>
      <button class="btn ghost" id="dno" type="button">لأ، رجوع</button></div>`);
    let done = false;
    const finish = (v) => { if (done) return; done = true; closeSheet(); resolve(v); };
    s.querySelector('#dno').onclick = () => finish(false);
    s.querySelector('#dyes').onclick = () => {
      if (word) {
        const typed = String(s.querySelector('[name=c]').value || '').trim();
        if (typed !== word) { toast(`اكتب «${word}» زي ما هي عشان تأكد`); return; }
      }
      finish(true);
    };
  });
}

/** أقسام التحكم جاهزة للعرض: html + دالة ربط. الشاشة الموحّدة «السيرفر» بتحطها تحت الحالة. */
export async function controlPanel() {
  const st = await api('GET', '/api/control/state', undefined, grant ? { 'x-mh-grant': grant } : {});
  const locked = !grant;
  const containers = st.containers || [];
  const prot = new Set(st.protected || []);
  const rows = containers.map((c) => {
    const safe = prot.has(c.name);
    return `<div class="crow" data-c="${esc(c.name)}">
      <div class="cn" dir="ltr">${esc(c.name)}${safe ? ' <span class="pchip">محمية</span>' : ''}</div>
      <div class="cm">${esc(c.state || '')}${c.status ? ' · ' + esc(String(c.status).slice(0, 40)) : ''}${safe ? ' · الوركفلو بيرفض يوقفها' : ''}</div>
      <div class="cbtns">${safe ? '<span class="sub">مفيش أوامر عليها من هنا</span>' : `<button class="btn alt sm" data-act="start">شغّل</button><button class="btn alt sm" data-act="stop">وقّف</button>
      <button class="btn alt sm" data-act="restart">ريستارت</button>`}<button class="link fs13" data-logs="1">اللوج</button></div>
    </div>`;
  }).join('');

  const html = `
  ${locked ? `<section class="card"><h2>مقفول</h2><div class="sub">التحكم محتاج باسوردك، وبيبقى مفتوح ٥ دقايق. وده بيشتغل من شبكة البيت أو تيلسكيل بس — مش من النت العادي.</div>
    <button class="btn mt10" id="unlock">اكتب الباسورد</button></section>` : ''}
  ${st.ok === false ? `<section class="card"><h2>مش متظبط</h2><div class="sub">${esc(st.why || '')}</div>
    <button class="btn mt10" id="ctlsetup">ظبط التحكم من هنا</button>
    <div class="sub mt8">العنوان والتوكن بيتحفظوا في قاعدة البيانات ومابيتعرضوش تاني. مش محتاج تفتح <span dir="ltr">.env</span>.</div>
    ${(st.steps || []).map((x, i) => `<div class="row"><div><div class="t">${i + 1}. ${esc(x.text)}</div>${x.cmd ? `<pre class="cmd" dir="ltr">${esc(x.cmd)}</pre>` : ''}</div></div>`).join('')}</section>` : ''}
  <section class="card"><h2>الحاويات <button class="link fs13" id="ctlsetup2">تعديل</button></h2>
    ${rows || `<div class="sub">${st.ok === false ? 'مفيش قايمة لحد ما التحكم يتظبط.' : 'مفيش حاويات في القايمة المسموح بها.'}</div>`}
    <div class="sub mt8">الأوامر دي بتمشي على n8n على السيرفر. أسماء الحاويات بتتظبط من هنا (زرار «تعديل»)، وأي اسم مش في القايمة بيترفض قبل ما يوصل لـ n8n.</div>
  </section>
  <section class="card"><h2>السيرفر</h2>
    <div class="f two"><button class="btn alt sm" id="disk">المساحة</button><button class="btn alt sm" id="dls">التحميلات</button></div>
    <div class="sub mt10">«نيّم السيرفر» بيوقف الجهاز والبرنامج والتيليجرام لحد ما الوقت يخلص. مش هتقدر توقّظه من هنا — بتصحّى لوحدها في الوقت، أو بزرار الباور.</div>
    <div class="f two mt8"><input id="mins" inputmode="numeric" placeholder="دقايق (افتراضي ٦٠)" dir="auto"><button class="btn ghost" id="sleep">نيّم السيرفر</button></div>
    <button class="btn ghost mt10" id="restart">ريستارت البرنامج</button>
    <div id="ctlout" class="sub mt10"></div>
  </section>
  <section class="card"><h2>آخر الأوامر</h2><div class="auditbox sub">بيجيب…</div></section>`;
  return { html, bind: bindControl };
}

export async function controlView() {
  const panel = await controlPanel();
  const { shell } = await import('../core.js');
  shell('control', `<div class="mnav"><a class="link fs14" href="#/today">‹ الرئيسية</a><b>التحكم في السيرفر</b><span class="w52"></span></div>${panel.html}`);
  panel.bind(document);
}

function bindControl(root) {
  const un = root.querySelector('#unlock'); if (un) un.onclick = () => askPassword();
  const su = root.querySelector('#ctlsetup'); if (su) su.onclick = () => controlSetup();
  const su2 = root.querySelector('#ctlsetup2'); if (su2) su2.onclick = () => controlSetup();

  root.querySelectorAll('[data-c]').forEach((row) => {
    const name = row.dataset.c;
    row.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => act(async () => {
      const act2 = b.dataset.act;
      const ok = await confirmDanger({
        title: `${act2 === 'stop' ? 'توقيف' : act2 === 'restart' ? 'ريستارت' : act2} «${name}»`,
        what: act2 === 'stop'
          ? `الحاوية «${name}» هتقف. أي حاجة شغالة عليها هتقطع لحد ما ترجعها.`
          : `الحاوية «${name}» هترجع من الأول. أي حاجة جواها هتقف شوية.`,
        ok: act2 === 'stop' ? 'أيوه، وقّفها' : 'أيوه، اعمل ريستارت',
      });
      if (!ok) return;
      const r = await call('POST', `/api/control/containers/${encodeURIComponent(name)}/${act2}`);
      toast(r.ok ? `${act2} ${name}: تم` : (r.why || 'ماحصلش'));
      render();
    }); });
    const lg = row.querySelector('[data-logs]');
    if (lg) lg.onclick = () => act(async () => {
      const r = await call('GET', `/api/control/containers/${encodeURIComponent(name)}/logs`);
      const lines = Array.isArray(r.lines) ? r.lines : [];
      sheet(`<div class="player"><h2>لوج ${esc(name)}</h2><div class="scroll52"><pre class="keyline" dir="ltr">${esc(lines.join('\n') || r.why || 'مفيش')}</pre></div>
        <button class="btn ghost mt12" id="cancelsheet" type="button">اقفل</button></div>`).querySelector('#cancelsheet').onclick = closeSheet;
    });
  });

  const out = root.querySelector('#ctlout');
  const show = (r) => { out.innerHTML = r.ok ? `<pre class="keyline" dir="ltr">${esc(JSON.stringify(r, null, 1))}</pre>` : `<span class="red">${esc(r.why || 'ماحصلش')}</span>`; };
  const dk = root.querySelector('#disk'); if (dk) dk.onclick = () => act(async () => show(await call('GET', '/api/control/disk')));
  const dl = root.querySelector('#dls'); if (dl) dl.onclick = () => act(async () => show(await call('GET', '/api/control/downloads')));
  const sl = root.querySelector('#sleep'); if (sl) sl.onclick = () => act(async () => {
    const m = String(root.querySelector('#mins').value || '').trim();
    const ok = await confirmDanger({
      title: 'تنويم السيرفر',
      what: `السيرفر هينام${m ? ' ' + esc(m) + ' دقيقة' : ' ساعة'}. البرنامج والتيليجرام والتنبيهات كلها هتقف، ومش هتقدر تصحّيه من هنا — بيصحى لوحده في الوقت، أو بزرار الباور.`,
      ok: 'أيوه، نيّم السيرفر', word: 'نوم',
    });
    if (!ok) return;
    show(await call('POST', '/api/control/suspend', m ? { minutes: Number(m) } : {}));
  });
  const rs = root.querySelector('#restart'); if (rs) rs.onclick = () => act(async () => {
    const ok = await confirmDanger({ title: 'ريستارت البرنامج', what: 'البرنامج هيقف شوية ويرجع لوحده. أي حد فاتح الشاشة دلوقتي هيتقطع عنه.', ok: 'أيوه، ريستارت' });
    if (!ok) return;
    show(await call('POST', '/api/control/restart'));
  });

  api('GET', '/api/audit?limit=20').then((r) => {
    const box = root.querySelector('.auditbox');
    if (!box) return;
    box.innerHTML = (r.entries || []).length
      ? r.entries.map((e) => `<div class="row"><div><div class="t">${esc(e.action)}${e.target ? ' · ' + esc(e.target) : ''}</div>
          <div class="m">${esc(e.who)} · ${esc(fmtDate(e.at))} · ${esc(e.result)}</div></div></div>`).join('')
      : 'مفيش أوامر لسه';
  }).catch(() => { const box = root.querySelector('.auditbox'); if (box) box.textContent = 'مش متاح دلوقتي'; });
}

export async function usersView() {
  const { shell } = await import('../core.js');
  const data = await api('GET', '/api/users');
  const users = data.users || [];
  shell('users', `
  <div class="mnav"><a class="link fs14" href="#/today">‹ الرئيسية</a><b>الحسابات</b><span class="w52"></span></div>
  ${!grant ? `<section class="card"><h2>مقفول</h2><div class="sub">إدارة الحسابات محتاجة باسوردك، وبتشتغل من البيت أو تيلسكيل بس.</div>
    <button class="btn mt10" id="unlock">اكتب الباسورد</button></section>` : ''}
  <section class="card"><h2>اللي عندهم حساب</h2>
    ${users.map((u) => `<div class="crow" data-u="${u.id}">
      <div class="cn">${esc(u.name)}${u.self ? ' (انت)' : ''}${u.role === 'owner' ? ' · صاحب البيت' : ''}</div>
      <div class="cm">${u.phone ? esc(u.phone.replace('+20', '0')) : esc(u.email)} · ${u.devices} جهاز${u.seen ? ' · آخر استخدام ' + esc(u.seen) : ''}${u.weak_password_ok ? ' · باسورد ضعيف' : ''}${u.locked ? ' · <b class="red">مقفول</b>' : ''}</div>
      <div class="cbtns">${u.self ? '' : (u.locked
        ? `<button class="btn alt sm" data-unlock="1">افتح</button>`
        : `<button class="btn alt sm" data-lock="1">اقفل</button>`)}
        ${u.self ? '' : '<button class="link red13" data-del="1">شيله</button>'}</div>
    </div>`).join('')}
  </section>
  <section class="card"><h2>حساب جديد</h2>
    <div class="sub">بيتدخل برقم التليفون. لو الباسورد أقل من ٨ حروف، الحساب بيتعلّم «باسورد ضعيف» ويدخل من البيت وتيلسكيل بس.</div>
    <input id="nname" placeholder="الاسم" dir="auto" class="mt8">
    <input id="nphone" inputmode="tel" placeholder="01xxxxxxxxx" dir="auto" class="mt8">
    <input id="npass" type="password" placeholder="الباسورد" autocomplete="new-password" dir="auto" class="mt8">
    <button class="btn mt10" id="adduser">ضيفه</button>
    <div class="sub mt8">القفل بيوقف الدخول وكل الأجهزة الداخلة بحسابه، ومابيمسحش أي بيانات. الحذف مابيتمّش لو الحساب ليه بيانات في البيت.</div>
  </section>`);

  const un = document.getElementById('unlock'); if (un) un.onclick = () => askPassword('إدارة الحسابات');

  document.querySelectorAll('[data-u]').forEach((row) => {
    const id = row.dataset.u;
    const lock = row.querySelector('[data-lock]');
    if (lock) lock.onclick = () => act(async () => {
      if (!confirm('قفل الحساب هيخرّج كل أجهزته. أكمل؟')) return;
      await call('POST', `/api/users/${id}/lock`); toast('اتقفل'); render();
    });
    const unlock = row.querySelector('[data-unlock]');
    if (unlock) unlock.onclick = () => act(async () => { await call('POST', `/api/users/${id}/unlock`); toast('اتفتح'); render(); });
    const del = row.querySelector('[data-del]');
    if (del) del.onclick = () => act(async () => {
      if (!confirm('حذف الحساب نهائي. لو ليه بيانات في البيت هيترفض.')) return;
      try { await call('DELETE', `/api/users/${id}`); toast('اتحذف'); render(); }
      catch (e) { toast(e.message); }
    });
  });

  const add = document.getElementById('adduser');
  if (add) add.onclick = () => act(async () => {
    const name = String(document.getElementById('nname').value || '').trim();
    const phone = String(document.getElementById('nphone').value || '').trim();
    const password = String(document.getElementById('npass').value || '');
    if (!name || !phone || !password) { toast('كمّل الاسم والرقم والباسورد'); return; }
    await call('POST', '/api/users', { name, phone, password });
    toast('اتضاف'); render();
  });
}

// إعدادات التحكم: العنوان والتوكن وأسماء الحاويات، مرة واحدة من الشاشة.
async function controlSetup() {
  const cur = await api('GET', '/api/control/settings').catch(() => ({}));
  formSheet({
    title: 'ظبط التحكم', submit: 'احفظ',
    fields: [
      { name: 'url', placeholder: 'عنوان الـwebhook', wide: true, value: cur.url || '', note: 'العنوان زي ما بتفتحه في المتصفح وبآخره /webhook/mh-control. التوكن هو بتاع Header Auth في n8n. اللي هنا بيكسب على .env.' },
      { name: 'token', placeholder: cur.token_set ? 'التوكن محفوظ — سيبها فاضية' : 'التوكن', wide: true },
      { name: 'header', placeholder: 'اسم الهيدر', wide: true, value: cur.header || 'x-mh-token', note: 'اسم الهيدر لازم يطابق اللي في Credential الـHeader Auth في n8n. الافتراضي x-mh-token.' },
      { name: 'containers', placeholder: 'أسماء الحاويات بينهم فاصلة', wide: true, value: (cur.containers || []).join(', ') },
      { name: 'protected', placeholder: 'حاويات محمية (الوركفلو بيرفض يوقفها)', wide: true, value: (cur.protected || []).join(', ') },
    ],
    onSubmit: (v) => api('POST', '/api/control/settings', {
      url: v.url, containers: v.containers, protected: v.protected, header: v.header,
      ...(String(v.token || '').trim() ? { token: String(v.token).trim() } : {}),
    }),
  });
}
