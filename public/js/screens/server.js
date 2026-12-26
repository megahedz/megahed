// السيرفر: أرقام الجهاز اللي البرنامج شغال عليه.

import { ICON, act, api, closeSheet, esc, nf, sheet, shell, state, toast } from '../core.js';

// كل خطأ بيوصل للشاشة بيتقال بالعربي وبس: مفيش رسالة سيرفر خام، ولا إنجليزي، ولا JSON.
// اللي بيحصل: إما مفيش نت، أو السيرفر مش رادّ، أو الشاشة مش لحسابك. خلاص.
export const calmError = (e) => {
  const m = String((e && e.message) || '');
  if (/مفيش نت/.test(m)) return 'مفيش نت دلوقتي — جرّب تاني لما الشبكة ترجع.';
  if (/مش متاح لحسابك/.test(m)) return 'الشاشة دي للمالك بس.';
  if (/الباسورد/.test(m)) return m;
  return 'السيرفر مش بيرد دلوقتي — جرّب تاني بعد شوية.';
};

export const srvGB = (n) => nf.format(Math.round((Number(n || 0) / 1e9) * 10) / 10);
// العد بالعربي: يوم/يومين/٣ أيام، مش «2 يوم»

export const arCount = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${nf.format(n)} ${few}` : `${nf.format(n)} ${many}`);

export const srvUptime = (s) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(arCount(d, 'يوم', 'يومين', 'أيام', 'يوم'));
  if (h) parts.push(arCount(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة'));
  if (!d && !h && m) parts.push(arCount(m, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة'));
  return parts.length ? `شغال من ${parts.slice(0, 2).join(' و')}` : 'شغال دلوقتي';
};

export const srvAge = (s) => (s < 45 ? 'دلوقتي' : s < 3600 ? `قبل ${nf.format(Math.round(s / 60))} دقيقة` : `قبل ${nf.format(Math.round(s / 3600))} ساعة`);

export const srvLevel = (pct, warn, bad) => (pct >= bad ? 'bad' : pct >= warn ? 'warn' : '');

export const SRV_DISK = { '/': 'الديسك الرئيسي', '/home': 'ملفات البيت', '/mnt/hdd': 'الهارد الخارجي' };

export const SRV_STATE = { running: 'شغال', exited: 'واقف', restarting: 'بيعيد التشغيل', paused: 'موقوف', created: 'لسه ما اشتغلش', dead: 'مات', removing: 'بيتشال' };
// حالة الكونتينر من دوكر بالإنجليزي (Up 3 hours / Exited (1) 4 hours ago) بتتقال بالعربي،
// واللي مش معروف بيتقال زي ما هو بدل ما يتخمّن

export const SRV_UNIT = {
  second: ['ثانية', 'ثانيتين', 'ثواني', 'ثانية'], minute: ['دقيقة', 'دقيقتين', 'دقايق', 'دقيقة'],
  hour: ['ساعة', 'ساعتين', 'ساعات', 'ساعة'], day: ['يوم', 'يومين', 'أيام', 'يوم'],
  week: ['أسبوع', 'أسبوعين', 'أسابيع', 'أسبوع'], month: ['شهر', 'شهرين', 'شهور', 'شهر'],
};

export const srvSpan = (txt) => {
  const s = String(txt || '').trim();
  const m = /^(\d+) (second|minute|hour|day|week|month)s?$/.exec(s);
  if (m) { const u = SRV_UNIT[m[2]]; return arCount(Number(m[1]), u[0], u[1], u[2], u[3]); }
  if (/^About an? hour$/.test(s)) return 'ساعة تقريبًا';
  if (/^About an? minute$/.test(s)) return 'دقيقة تقريبًا';
  if (/^Less than a second$/.test(s)) return 'أقل من ثانية';
  return s;
};

// حالة الحاوية من دوكر بتيجي إنجليزي («Up 3 hours (healthy)»، «Exited (1) 2 hours ago»).
// بنقولها بالعربي: شغال/واقف/بيعيد التشغيل + المدة، والسليم/المشكلة جنبها.
export const srvStatus = (c) => {
  const raw = String((c && c.status) || '');
  const state = String((c && c.state) || '');
  const span = (raw.match(/\d+ (?:second|minute|hour|day|week|month)s?/) || [])[0] || '';
  const ar = span ? srvSpan(span) : '';
  const withSpan = ar ? ` من ${ar}` : '';
  if (/^Up /i.test(raw)) return `شغال${withSpan}${/\(healthy\)/i.test(raw) ? ' · سليم' : /\(unhealthy\)/i.test(raw) ? ' · فيه مشكلة' : ''}`;
  if (/^Exited/i.test(raw)) return `واقف${withSpan}`;
  if (/^Restarting/i.test(raw)) return `بيعيد التشغيل${withSpan}`;
  if (/^Paused/i.test(raw)) return 'موقوف مؤقتًا';
  if (/^Created/i.test(raw)) return 'لسه ما اشتغلش';
  return SRV_STATE[state] || 'حالته مش معروفة';
};

export const ALERT_KIND = {
  containers: { t: 'حاوية واقفة', h: 'لو أي حاوية من الستة وقفت قراءتين ورا بعض' },
  disk: { t: 'الديسك', h: 'تحذير عند النسبة الأولى، وخطر عند التانية' },
  temp: { t: 'حرارة المعالج', h: '٣ قراءات ورا بعض فوق الحد' },
  swap: { t: 'السواب', h: 'لو السيرفر بدأ يستخدم السواب كتير' },
  backup: { t: 'الباكاب', h: 'لو آخر باكاب ناجح عدّى الحد' },
  monitor: { t: 'المراقبة نفسها', h: 'لو n8n مش بيرد خالص' },
};

const aSw = (name, on, label, hint) => `<label class="asrow"><span class="lbl">${esc(label)}${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</span>
  <input type="checkbox" data-a="${name}" ${on ? 'checked' : ''}></label>`;

const aNum = (name, val, min, max, unit) => `<input type="number" data-a="${name}" value="${esc(String(val))}" min="${min}" max="${max}" inputmode="numeric" aria-label="${esc(unit)}">`;

export function alertsHtml(a) {
  const s = a.settings || {};
  const probs = a.problems || [];
  const meta = a.meta || {};
  const when = meta.at ? `آخر فحص ${srvAge(Math.max(0, Math.round((Date.now() - Date.parse(meta.at)) / 1000)))}` : 'لسه مافيش فحص';
  const probRows = probs.length
    ? probs.map((p) => `<div class="asrow"><span class="dot ${p.severity === 'bad' ? 'bad' : 'warn'}"></span><span class="lbl">${esc(p.title)}
        <span class="hint">${esc(p.body)}</span></span></div>`).join('')
    : `<div class="sub">مفيش مشكلة شغالة دلوقتي · ${esc(when)}</div>`;
  return `<section class="card"><h2>تنبيهات السيرفر</h2>
    ${probRows}
    <div class="sub mt8">المشكلة بتتنبّه <b>مرة واحدة</b> لما تتأكد، وبعدها سكوت لحد ما تتحل، وساعتها بيجي «رجع طبيعي» مرة واحدة. مش كل قراءة.</div>
    ${aSw('on', s.on !== false, 'ابعتلي تنبيه على الموبايل', 'المفتاح الكبير: لو مقفول مفيش أي تنبيه سيرفر')}
    ${aSw('containers', s.containers && s.containers.on, ALERT_KIND.containers.t, ALERT_KIND.containers.h)}
    <label class="asrow"><span class="lbl">${esc(ALERT_KIND.disk.t)}<span class="hint">${esc(ALERT_KIND.disk.h)}</span></span>
      ${aNum('disk_warn', s.disk ? s.disk.warn : 85, 50, 99, 'نسبة التحذير')}<span class="sub">%</span>
      ${aNum('disk_urgent', s.disk ? s.disk.urgent : 93, 51, 100, 'نسبة الخطر')}<span class="sub">%</span></label>
    <label class="asrow"><span class="lbl">${esc(ALERT_KIND.temp.t)}<span class="hint">${esc(ALERT_KIND.temp.h)}</span></span>
      ${aNum('temp_c', s.temp ? s.temp.c : 85, 50, 110, 'حد الحرارة')}<span class="sub">°C</span></label>
    ${aSw('swap', s.swap && s.swap.on, ALERT_KIND.swap.t, ALERT_KIND.swap.h)}
    <label class="asrow"><span class="lbl">${esc(ALERT_KIND.backup.t)}<span class="hint">${esc(ALERT_KIND.backup.h)}</span></span>
      ${aNum('backup_hours', s.backup ? s.backup.hours : 30, 6, 240, 'حد الباكاب')}<span class="sub">ساعة</span></label>
    <label class="asrow"><span class="lbl">${esc(ALERT_KIND.monitor.t)}<span class="hint">${esc(ALERT_KIND.monitor.h)}</span></span>
      ${aNum('monitor_minutes', s.monitor ? s.monitor.minutes : 10, 2, 240, 'دقايق السكوت')}<span class="sub">دقيقة</span></label>
    ${aSw('quiet', s.quiet, 'وقت هدوء', 'التنبيهات الجديدة بتستنى لبعد الهدوء، و«رجع طبيعي» بييجي عادي')}
    <label class="asrow"><span class="lbl">الهدوء من<span class="hint">بتوقيت القاهرة</span></span>
      <input type="time" data-a="quiet_from" value="${esc(s.quiet_from || '23:00')}" aria-label="الهدوء من">
      <input type="time" data-a="quiet_to" value="${esc(s.quiet_to || '07:00')}" aria-label="الهدوء لحد"></label>
    <div class="assave"><button class="btn alt sm" id="asave">احفظ</button><button class="link fs13" id="acheck">افحص دلوقتي</button></div>
    <div class="sub mt8" id="acheckout"></div>
    ${a.backup_reported === false ? `<div class="sub mt8 goldmt4">تنبيه الباكاب لسه مش شغال: الجزء اللي على السيرفر لسه بيبعت الشكل القديم. محتاج يتحدّث عشان الشاشة تعرف عمر آخر باكاب.</div>` : ''}
    <div class="sub mt8">لو السيرفر نفسه فاصل، مفيش حاجة عليه تقدر تنبّه — ده حد حقيقي مش عيب في البرنامج.</div>
  </section>`;
}

const aVal = (root, name) => {
  const el = root.querySelector(`[data-a="${name}"]`);
  if (!el) return undefined;
  return el.type === 'checkbox' ? el.checked : el.value;
};

export function alertsSettingsFrom(root) {
  return {
    on: aVal(root, 'on'), quiet: aVal(root, 'quiet'),
    quiet_from: aVal(root, 'quiet_from'), quiet_to: aVal(root, 'quiet_to'),
    containers: { on: aVal(root, 'containers') },
    disk: { on: true, warn: aVal(root, 'disk_warn'), urgent: aVal(root, 'disk_urgent') },
    temp: { on: true, c: aVal(root, 'temp_c') },
    swap: { on: aVal(root, 'swap') },
    backup: { on: true, hours: aVal(root, 'backup_hours') },
    monitor: { on: true, minutes: aVal(root, 'monitor_minutes') },
  };
}

// ---------- السيرفر ----------
// شاشة واحدة: الحالة فوق، وبعدها التحكم، وبعدها المراقبة. كل الأرقام من الجهاز نفسه،
// والحاويات من محرك دوكر مباشرة — مفيش توكن ولا ويب هوك ولا n8n في الطريق.

export async function serverView() {
  // الشاشة دي للمالك. أي حد تاني بيشوف كارت واحد مفهوم بدل شاشة فاضية أو رسالة خطأ.
  if (!state.me || state.me.role !== 'owner') {
    shell('server', `<section class="card"><h2>السيرفر</h2>
      <div class="sub">شاشة السيرفر للمالك بس — فيها أرقام الجهاز والتحكم في الحاويات.</div>
      <a class="btn alt sm mt10" href="#/today">رجوع للرئيسية</a></section>`);
    return;
  }
  shell('server', `<div class="mnav"><a class="link fs14" href="#/today">${ICON.chevron} الرئيسية</a><b>السيرفر</b><button class="link fs13" id="srvrefresh">حدّث</button></div>
  <div id="srvstat"></div>
  <div id="srvctl"></div>
  <div id="srvmon"></div>
  <div id="alerts"></div>`);
  const statBox = document.getElementById('srvstat');
  const ctlBox = document.getElementById('srvctl');
  const monBox = document.getElementById('srvmon');
  const abox = document.getElementById('alerts');

  const level = (pct) => (pct >= 90 ? 'bad' : pct >= 75 ? 'warn' : '');
  const tile = (label, value, note, lvl) => `<div class="srvtile ${lvl || ''}"><div class="v">${value}</div><div class="l">${esc(label)}</div><div class="n">${esc(note || '')}</div></div>`;

  // الحالة: أرقام الجهاز + الحاويات الواقفة. بتتعرض حتى لو السوكيت مش متاح.
  const drawStatus = (d) => {
    const h = d.host || {};
    const list = d.containers || [];
    const down = list.filter((c) => !c.up);
    const cpu = (h.cpu && h.cpu.pct) || 0;
    const mem = (h.mem && h.mem.pct) || 0;
    const dsk = (h.disk && h.disk.pct) || 0;
    statBox.innerHTML = `<section class="card"><h2>الحالة</h2>
      <div class="srvgrid">
        ${tile('المعالج', `${nf.format(cpu)}%`, h.cpu ? `${nf.format(h.cpu.cores)} نواة · حمل ${nf.format(h.cpu.load)}` : '', level(cpu))}
        ${tile('الذاكرة', `${nf.format(mem)}%`, h.mem ? `${srvGB(h.mem.used)} من ${srvGB(h.mem.total)} جيجا` : '', level(mem))}
        ${tile('الديسك', `${nf.format(dsk)}%`, h.disk ? `فاضي ${srvGB(h.disk.free)} جيجا` : 'مش متاح', level(dsk))}
        ${tile('الحرارة', h.temp == null ? 'مش متاح' : `${nf.format(h.temp)}°`, h.temp == null ? 'حساس الجهاز مش مقروء من جوه الحاوية' : '', h.temp == null ? 'muted' : level(h.temp >= 65 ? 80 : 0))}
      </div>
      <div class="sub mt10">${d.available
    ? (down.length
      ? `<b class="red">${arCount(down.length, 'حاوية واقفة', 'حاويتين واقفين', 'حاويات واقفة', 'حاوية واقفة')}:</b> ${down.slice(0, 4).map((c) => esc(c.name)).join('، ')}`
      : `كل الحاويات شغالة${list.length ? ` (${nf.format(list.length)})` : ''}.`)
    : 'الحاويات مش بتتقري دلوقتي.'}</div>
      <div class="sub">${esc(srvUptime(h.uptime || 0))}${d.portfolio && d.portfolio.ok != null ? ` · البورتفوليو ${d.portfolio.ok ? 'شغال' : 'مش رادّ'}` : ''}</div>
    </section>`;
  };

  const boxRow = (c) => `<div class="srvrow ${c.up ? '' : 'off'}"><i class="dot ${c.up ? '' : 'bad'}"></i>
      <div class="nwrap">
        <div class="n">${esc(c.name)}${c.protected ? ' <span class="pill">محمية</span>' : ''}</div>
        <div class="s">${esc(srvStatus(c))}</div>
      </div>
      <div class="cbtns">
        <button class="btn alt sm" data-logs="${esc(c.name)}">لوجز</button>
        ${c.protected ? '' : (c.up
          ? `<button class="btn sm" data-restart="${esc(c.name)}">ريستارت</button><button class="btn ghost sm" data-stop="${esc(c.name)}">وقّف</button>`
          : `<button class="btn sm" data-start="${esc(c.name)}">شغّلها</button>`)}
      </div>
    </div>`;

  // التحكم: نفس أزرار البوت، على الشاشة. لو السوكيت مش متاح بنقول ليه بالعربي، مش أصفار.
  const drawControl = (d) => {
    if (!d.available) {
      // مفيش تحكم = مفيش أزرار. اللي مش شغال مايتعرضش، والشاشة بتقول الحقيقة بهدوء وبتدي «جرّب تاني».
      ctlBox.innerHTML = `<section class="card"><h2>التحكم</h2>
        <div class="sub">التحكم في الحاويات مش متاح دلوقتي — البرنامج مش شايف محرك دوكر على السيرفر.
          الأرقام اللي فوق حقيقية وبتتقرا من الجهاز نفسه، واللي مش متاح بيقول «مش متاح».</div>
        <button class="btn alt sm mt10" id="sretry">جرّب تاني</button>
      </section>`;
      ctlBox.querySelector('#sretry').onclick = () => act(async () => {
        ctlBox.innerHTML = `<section class="card"><h2>التحكم</h2><div class="sub">بجرّب أوصل تاني…</div></section>`;
        await load();
      });
      return;
    }
    const rest = d.rest;
    const until = rest && rest.until ? new Date(rest.until).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : '';
    ctlBox.innerHTML = `<section class="card"><h2>التحكم</h2>
      <div class="row flat6">
        <button class="btn alt sm" id="srest" ${rest ? 'disabled' : ''}>ريّح ساعة</button>
        <button class="btn alt sm" id="swake" ${rest ? '' : 'disabled'}>صحّي الخدمات</button>
        <button class="btn alt sm" id="scheck">فحص كامل</button>
      </div>
      ${rest
    ? `<div class="sub mt8">الخدمات واقفة لحد ${esc(until)}${(rest.stopped || []).length ? ` — اللي وقف: ${rest.stopped.map(esc).join('، ')}` : ''}.</div>`
    : '<div class="sub mt8">«ريّح ساعة» بيوقف الخدمات التقيلة ساعة ويرجّعها لوحده. البرنامج وقاعدته والمحاويات المحمية مابيتلمسوش.</div>'}
      <div id="scheckout" class="sub mt8"></div>
      <div class="mt10">${(d.containers || []).map(boxRow).join('') || '<div class="sub">مفيش حاويات.</div>'}</div>
    </section>`;

    // الباسورد بيتطلب مرة واحدة وبيتصرف له تصريح ٥ دقايق؛ كل أمر تحكم بيمشي بالتصريح ده.
    const askPassword = () => new Promise((resolve) => {
      const s = sheet(`<form class="f" id="pwform"><h2>الباسورد</h2>
        <input class="span2" type="password" name="password" placeholder="باسوردك" autocomplete="current-password">
        <div class="f two"><button class="btn" type="submit">تمام</button><button class="btn ghost" type="button" id="pwcancel">إلغاء</button></div></form>`);
      const done = (v) => { closeSheet(); resolve(v); };
      s.querySelector('#pwcancel').onclick = () => done('');
      s.querySelector('#pwform').onsubmit = (e) => { e.preventDefault(); done(String(new FormData(s.querySelector('#pwform')).get('password') || '')); };
    });
    const guarded = async (fn) => {
      try { return await fn(); } catch (e) {
        if (!/الباسورد/.test(e.message || '')) throw new Error(calmError(e));
        const pw = await askPassword();
        if (!pw) return null;
        const g = await api('POST', '/api/control/unlock', { password: pw });
        state.srvGrant = g.grant;
        return fn();
      }
    };
    const hdr = () => ({ 'x-mh-grant': state.srvGrant || '' });

    ctlBox.querySelector('#srest').onclick = () => act(async () => {
      const r = await guarded(() => api('POST', '/api/server/rest', { minutes: 60 }, hdr()));
      if (!r) return;
      toast(r.stopped.length ? `وقفت ${arCount(r.stopped.length, 'حاوية', 'حاويتين', 'حاويات', 'حاوية')} ساعة` : 'مفيش حاجة تقيلة توقف');
      await load();
    });
    ctlBox.querySelector('#swake').onclick = () => act(async () => {
      const r = await guarded(() => api('POST', '/api/server/wake', {}, hdr()));
      if (!r) return;
      toast(r.back.length ? `رجعت ${arCount(r.back.length, 'حاوية', 'حاويتين', 'حاويات', 'حاوية')}` : 'مفيش حاجة واقفة');
      await load();
    });
    ctlBox.querySelector('#scheck').onclick = () => act(async () => {
      const r = await api('POST', '/api/server/check', {});
      const out = ctlBox.querySelector('#scheckout');
      if (!out) return;
      if (r.reason) { out.textContent = 'الفحص مش متاح دلوقتي — التحكم في الحاويات مش شغال.'; return; }
      out.innerHTML = r.ok
        ? 'كل حاجة تمام.'
        : `فيه مشكلة: ${esc((r.down || []).join('، ') || 'مفيش حاويات واقفة')}${r.disk_pct != null ? ` · الديسك ${nf.format(r.disk_pct)}%` : ''}${r.portfolio && r.portfolio.ok === false ? ' · البورتفوليو مش رادّ' : ''}`;
    });
    // حاوية واقفة: الزرار بيشغّلها، وبيقول إن ده اللي بيحصل
    ctlBox.querySelectorAll('[data-start]').forEach((b) => {
      b.onclick = () => act(async () => {
        toast(`بشغّل ${b.dataset.start}…`);
        const r = await guarded(() => api('POST', `/api/server/container/${encodeURIComponent(b.dataset.start)}/start`, {}, hdr()));
        if (!r) return;
        toast(`اشتغلت ${b.dataset.start}`);
        await load();
      });
    });
    // وقّف: بيقوله بالظبط الحاوية اللي هتقف قبل ما ينفّذ — مش أمر على العميان
    ctlBox.querySelectorAll('[data-stop]').forEach((b) => {
      b.onclick = () => act(async () => {
        const name = b.dataset.stop;
        const s2 = sheet(`<div class="f"><h2>توقيف ${esc(name)}</h2>
          <div class="sub">الحاوية «${esc(name)}» هتقف، وأي حاجة شغالة عليها هتقطع لحد ما ترجّعها. الحاويات المحمية مابتتقفلش من هنا.</div>
          <div class="f two mt12"><button class="btn danger" id="dyes" type="button">أيوه، وقّفها</button><button class="btn ghost" id="dno" type="button">لأ، رجوع</button></div></div>`);
        s2.querySelector('#dno').onclick = closeSheet;
        s2.querySelector('#dyes').onclick = () => act(async () => {
          closeSheet();
          toast(`بوقّف ${name}…`);
          const r = await guarded(() => api('POST', `/api/server/container/${encodeURIComponent(name)}/stop`, {}, hdr()));
          if (!r) return;
          toast(`وقفت ${name}`);
          await load();
        });
      });
    });
    ctlBox.querySelectorAll('[data-restart]').forEach((b) => {
      b.onclick = () => act(async () => {
        toast(`بعمل ريستارت لـ${b.dataset.restart}…`);
        const r = await guarded(() => api('POST', `/api/server/container/${encodeURIComponent(b.dataset.restart)}/restart`, {}, hdr()));
        if (!r) return;
        toast(`خلص الريستارت: ${b.dataset.restart}`);
        await load();
      });
    });
    ctlBox.querySelectorAll('[data-logs]').forEach((b) => {
      b.onclick = () => act(async () => {
        const r = await guarded(() => api('GET', `/api/server/container/${encodeURIComponent(b.dataset.logs)}/logs`, null, hdr()));
        if (!r) return;
        const s = sheet(`<div class="f"><h2>لوجز ${esc(b.dataset.logs)}</h2>
          <pre class="logbox" dir="ltr">${esc((r.text || '').slice(-4000) || 'مفيش لوجز')}</pre>
          <button class="btn ghost" type="button" id="lclose">اقفل</button></div>`);
        s.querySelector('#lclose').onclick = closeSheet;
      });
    });
  };

  const drawMonitor = (d) => {
    const dk = d.disk && d.disk.docker;
    monBox.innerHTML = `<section class="card"><h2>المراقبة</h2>
      <div class="row flat"><div><div class="t">البورتفوليو</div><div class="m">${d.portfolio && d.portfolio.ok != null
    ? (d.portfolio.ok ? `شغال · رد في ${nf.format(d.portfolio.ms)} مللي ثانية` : `مش رادّ${d.portfolio.status ? ` (${nf.format(d.portfolio.status)})` : ''}`)
    : 'مش متاح'}</div></div></div>
      <div class="row flat"><div><div class="t">مساحة دوكر</div><div class="m">${dk
    ? `${srvGB(dk.total)} جيجا كلها · منها ${srvGB(d.reclaimable || 0)} جيجا ممكن تتشال`
    : 'مش متاحة'}</div></div></div>
      <div class="row flat"><div><div class="t">القراءة منين</div><div class="m">${d.available ? 'من السيرفر نفسه' : 'مش متاح دلوقتي'}</div></div></div>
      <div class="sub mt8">التحكم بيمشي على السيرفر نفسه: قراءة الحاويات، وريستارت وتشغيل. مفيش توكنات ولا وسيط في الطريق.</div>
    </section>`;
  };

  const wireAlerts = (root) => {
    const save = root.querySelector('#asave');
    if (save) save.onclick = () => act(async () => { await api('PUT', '/api/alerts', { settings: alertsSettingsFrom(root) }); await loadAlerts(); toast('اتحفظ'); });
    const check = root.querySelector('#acheck');
    if (check) check.onclick = () => act(async () => {
      const r = await api('POST', '/api/alerts/check', {});
      const out = root.querySelector('#acheckout');
      if (out) out.innerHTML = (r.problems || []).length ? r.problems.map((p) => `<div>${esc(p.title)}: ${esc(p.body)}</div>`).join('') : 'كل حاجة تمام دلوقتي.';
    });
  };
  const loadAlerts = async () => {
    if (!abox) return;
    try { const a = await api('GET', '/api/alerts'); abox.innerHTML = alertsHtml(a); wireAlerts(abox); }
    catch (e) { abox.innerHTML = `<section class="card"><h2>تنبيهات السيرفر</h2><div class="sub">${esc(calmError(e))}</div><button class="btn alt sm mt10" id="aretry">جرّب تاني</button></section>`; const rb = abox.querySelector('#aretry'); if (rb) rb.onclick = () => act(loadAlerts); }
  };

  const load = async () => {
    let d;
    try { d = await api('GET', '/api/server/direct'); }
    catch (e) {
      const msg = calmError(e);
      statBox.innerHTML = `<section class="card"><h2>الحالة</h2><div class="sub">${esc(msg)}</div>
        <button class="btn alt sm mt10" id="slretry">جرّب تاني</button></section>`;
      ctlBox.innerHTML = ''; monBox.innerHTML = '';
      const rb = statBox.querySelector('#slretry');
      if (rb) rb.onclick = () => act(load);
      return;
    }
    drawStatus(d);
    drawControl(d);
    drawMonitor(d);
  };
  document.getElementById('srvrefresh').onclick = () => act(async () => { await load(); await loadAlerts(); });
  await load();
  await loadAlerts();
  clearInterval(state.poll);
  state.poll = setInterval(() => {
    if (!location.hash.startsWith('#/server')) { clearInterval(state.poll); return; }
    load();
  }, 30000);
}
