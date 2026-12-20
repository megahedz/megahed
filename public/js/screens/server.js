// السيرفر: أرقام الجهاز اللي البرنامج شغال عليه.

import { act, api, esc, formSheet, nf, shell, state, toast } from '../core.js';
import { controlPanel } from './control.js';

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

export const srvBoxText = (c) => {
  const s = String(c.status || '');
  if (c.state === 'running') { const m = /^Up (.+)$/.exec(s); return m ? `شغال من ${srvSpan(m[1])}` : 'شغال'; }
  const ex = /^Exited \((\d+)\)(?: (.+) ago)?$/.exec(s);
  if (ex) return `وقف بكود ${ex[1]}${ex[2] ? ` من ${srvSpan(ex[2])}` : ''}`;
  const rs = /^Restarting \((\d+)\)(?: (.+) ago)?$/.exec(s);
  if (rs) return `بيعيد التشغيل${rs[2] ? ` من ${srvSpan(rs[2])}` : ''}`;
  return `${SRV_STATE[c.state] || c.state}${s ? ' · ' + s : ''}`;
};

export const srvBar = (pct, lvl) => `<div class="bar ${lvl}"><i style="width:${Math.max(0, Math.min(100, Number(pct) || 0))}%"></i></div>`;

export function srvHtml(d) {
  if (!d.ok) {
    return `<div class="warnbox">${esc(d.why)}</div>
      <section class="card"><h2>إزاي تظبطها</h2>
        <div class="sub">الأرقام بتيجي من الـ webhook بتاع بوت n8n على السيرفر. خطوتين مرة واحدة، ومفيش ملف إعدادات ولا أوامر:</div>
        ${(d.steps || []).map((step, i) => `<div class="srvrow"><span class="step">${nf.format(i + 1)}</span><span class="n srvstep">${esc(step.text)}
          ${step.cmd ? `<pre class="cmd mt8" dir="ltr">${esc(step.cmd)}</pre>` : ''}</span></div>`).join('')}
        <button class="btn mt10" id="monsetup">ظبط المراقبة</button>
        <div class="sub mt8">العنوان والتوكن بيتحفظوا في قاعدة البيانات ومابيتعرضوش تاني، وكل واحد فيهم منفصل عن بتاع التحكم.</div>
        ${d.detail ? `<pre class="cmd" dir="ltr">${esc(d.detail)}</pre>` : ''}
      </section>`;
  }
  const h = d.host || {}, cpu = d.cpu || {}, mem = d.mem || null;
  const cores = Array.isArray(cpu.per_core) ? cpu.per_core : [];
  const load = Array.isArray(h.load) ? h.load : [0, 0, 0];
  const down = Number(d.containers_down) || 0;
  const boxes = (d.containers || []).slice().sort((a, b) => (a.state === 'running') - (b.state === 'running') || String(a.name).localeCompare(String(b.name)));
  const memPct = mem && mem.total ? (mem.used / mem.total) * 100 : 0;
  const temp = d.temp_max;
  const hot = temp == null ? '' : temp >= 80 ? 'bad' : temp >= 70 ? 'warn' : '';
  const others = (d.temps || []).filter((t) => t.c !== temp).slice(0, 4);
  return `
  ${d.stale ? `<div class="warnbox">القراءة وقفت: آخر قراءة ${srvAge(d.age_s)}. اللي بيقرا على السيرفر ممكن يكون واقف، وجرّب الأمر ده على السيرفر:</div>
    <pre class="cmd mb12" dir="ltr">sudo systemctl restart megaheds-monitor</pre>` : ''}
  <section class="card">
    <div class="srvhero"><span class="dot ${down ? 'bad' : d.docker_error ? 'warn' : ''}"></span>
      <div><div class="srvstate ${down ? 'bad' : ''}">${down ? (down === 1 ? 'فيه كونتينر واقف' : down === 2 ? 'فيه كونتينرين واقفين' : `فيه ${nf.format(down)} كونتينرات واقفة`) : d.docker_error ? 'حالة الكونتينرات مش معروفة' : 'كل حاجة شغالة'}</div>
      <div class="sub">${esc(h.name || 'السيرفر')} · ${srvUptime(Number(h.uptime_s) || 0)}</div></div>
    </div>
    <div class="srvmeta"><div><b class="iso" dir="ltr">${esc(h.kernel || '—')}</b>النواة</div><div><b>${nf.format(Number(h.cores) || 0)}</b>أنوية</div><div><b>${srvAge(d.age_s)}</b>آخر قراءة</div></div>
  </section>
  <section class="card"><h2>التحديث الأوتوماتيكي</h2>
    ${(() => {
      const u = d.deploy || {};
      // مفيش ملف حالة ≠ التايمر مش متثبت: الملف بيتكتب في أول دورة بعد ما التحديث ده ينزل.
      // فبنقول اللي إحنا عارفينه بس، ومابنطلبش تثبيت على أساس غياب الملف.
      if (!u.known) return `<div class="sub">لسه مافيش تقرير من التحديث الأوتوماتيكي على الجهاز ده. لو التايمر متثبت، أول دورة بتكتب التقرير في خلال دقيقتين. تتأكد بالأمر: <span class="iso" dir="ltr">bash deploy/autodeploy.sh status</span></div>`;
      const when = u.at ? srvAge(Math.max(0, Math.round((Date.now() - Date.parse(u.at)) / 1000))) : '—';
      return `<div class="srvstate ${u.ok ? '' : 'bad'}">${u.ok ? 'شغال أوتوماتيك' : 'آخر محاولة فشلت'}</div>
        <div class="srvmeta"><div><b class="iso" dir="ltr">${esc(u.sha || '—')}</b>الشغال</div><div><b class="iso" dir="ltr">${esc(u.remote || '—')}</b>على GitHub</div><div><b>${when}</b>آخر فحص</div></div>
        ${u.ok ? `<div class="sub mt8">مش محتاج تعمل حاجة: أول ما يوصل كوميت جديد على ${esc(u.branch || 'main')}، السيرفر بينزّله ويعيد البناء لوحده.</div>` : `<div class="sub mt8 goldmt4">${esc(u.note || 'المحاولة الأخيرة مافحلتش.')}${String(u.note || '').includes('autodeploy.sh log') ? '' : ' وده بيبان كمان في اللوج: <span class="iso" dir="ltr">bash deploy/autodeploy.sh log 40</span>'}</div>`}`;
    })()}
  </section>
  <section class="card"><h2>تطبيق الموبايل (APK)</h2>
    ${(() => {
      const a = d.apk || {};
      if (!a.known) return `<div class="sub">مفيش نسخة مبنية على السيرفر${a.error ? ` — آخر بناء فشل: ${esc(a.error)}` : ''}. البناء بيشتغل لوحده لما حاجة في android/ تتغير.</div>`;
      const when = a.built_at ? srvAge(Math.max(0, Math.round((Date.now() - Date.parse(a.built_at)) / 1000))) : '—';
      return `<div class="srvmeta"><div><b class="iso" dir="ltr">${esc(a.sha || '—')}</b>الكوميت</div><div><b>${nf.format(Number(a.code) || 0)}</b>رقم البناء</div><div><b>${when}</b>اتبنى</div></div>
        <div class="sub mt8 iso" dir="ltr">${esc(a.file || '')}</div>
        ${a.error ? `<div class="sub mt8 goldmt4">آخر محاولة فشلت: ${esc(a.error)}</div>` : ''}`;
    })()}
  </section>
  <section class="card"><h2>المعالج</h2>
    <div class="srvbig">${nf.format(Math.round(Number(cpu.pct || 0) * 10) / 10)}<small>%</small></div>
    ${srvBar(cpu.pct, srvLevel(cpu.pct, 80, 95))}
    <div class="srvmeta"><div><b>${nf.format(load[0])}</b>حمل دقيقة</div><div><b>${nf.format(load[1])}</b>٥ دقايق</div><div><b>${nf.format(load[2])}</b>١٥ دقيقة</div></div>
    ${cores.length ? `<div class="srvcores" aria-hidden="true">${cores.map((c) => `<i style="--h:${Math.max(2, Math.min(100, Number(c) || 0))}%"></i>`).join('')}</div>` : ''}
    ${cores.length ? `<div class="sub mt6">كل عمود نواة، وارتفاعه قد إيه هي مشغولة.</div>` : ''}
  </section>
  <section class="card"><h2>الرام</h2>
    ${mem ? `<div class="srvbig">${srvGB(mem.used)}<small>من ${srvGB(mem.total)} جيجا</small></div>
      ${srvBar(memPct, srvLevel(memPct, 85, 95))}
      <div class="sub mt8">فاضي ${srvGB(mem.avail)} جيجا${mem.swap_total ? ` · سواب ${srvGB(mem.swap_used)} من ${srvGB(mem.swap_total)}` : ' · مفيش سواب'}</div>`
      : '<div class="empty">الرام ما اتقريتش</div>'}
  </section>
  <section class="card"><h2>الديسك</h2>
    ${(d.disks || []).length ? d.disks.map((k) => `<div class="disk">
      <div class="dtop"><span>${esc(SRV_DISK[k.mount] || k.mount)} <span class="sub" dir="ltr">${esc(k.mount)}</span></span><b>${nf.format(Math.round(k.pct))}%</b></div>
      ${srvBar(k.pct, srvLevel(k.pct, 85, 93))}
      <div class="sub">${srvGB(k.used)} من ${srvGB(k.total)} جيجا · فاضل ${srvGB(k.avail)} جيجا</div>
    </div>`).join('') : '<div class="empty">مفيش ديسك اتقرا</div>'}
    ${(d.missing || []).includes('/mnt/hdd') ? `<div class="sub mt10gold">الهارد الخارجي (/mnt/hdd) مش مربوط في n8n، فمساحته مش ظاهرة. ضيف السطر ده لخدمة n8n في <span class="iso" dir="ltr">docker-compose</span>:</div>
      <pre class="cmd mt8" dir="ltr">- /mnt/hdd:/host/mnt/hdd:ro</pre>` : ''}
  </section>
  <section class="card"><h2>الحرارة</h2>
    ${temp == null ? '<div class="empty">مفيش حساس حرارة بيرد على السيرفر</div>' : `
      <div class="srvbig ${hot}">${nf.format(Math.round(temp * 10) / 10)}<small>°C</small></div>
      <div class="sub">${esc(d.temp_label || 'أعلى حساس')}${temp >= 80 ? ' · سخن، شوف الهوا' : temp >= 70 ? ' · بقى دافي' : ''}</div>
      ${others.length ? `<div class="srvmeta">${others.map((t) => `<div><b>${nf.format(Math.round(t.c))}°</b>${esc(t.label)}</div>`).join('')}</div>` : ''}`}
  </section>
  <section class="card"><h2>الكونتينرات</h2>
    ${d.docker_error ? `<div class="warnbox" dir="auto">${esc(d.docker_error)}</div>` : ''}
    ${boxes.length ? `<div class="sub mb2">${nf.format(boxes.length - down)} شغال من ${nf.format(boxes.length)}</div>
      ${boxes.map((c) => `<div class="srvrow ${c.state === 'running' ? '' : 'off'}"><span class="dot ${c.state === 'running' ? '' : c.state === 'restarting' ? 'warn' : 'bad'}"></span>
        <span class="n">${esc(c.name)}</span>
        <span class="s">${esc(srvBoxText(c))}</span></div>`).join('')}`
      : (d.docker_error ? '' : '<div class="empty">مفيش كونتينرات</div>')}
  </section>
  <div class="sub note2">بيتقرأ من السيرفر عبر بوت n8n، والشاشة بتسأل كل ٢٠ ثانية وهي مفتوحة.</div>`;
}


// ---------- تنبيهات السيرفر ----------
// نفس أرقام الشاشة، بس اللي بيصحّي الموبايل: مفتاح لكل نوع، وحدّ لكل نوع، ووقت هدوء.
// اللي مش بيتبعت بيتقال بصراحة (زي عمر الباكاب لو النود القديم لسه في n8n).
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
    ${a.backup_reported === false ? `<div class="sub mt8 goldmt4">عمر الباكاب مش واصل من n8n: النود اللي هناك لسه القديم. استورد <span class="iso" dir="ltr">deploy/n8n/mh-server-status.nodes.json</span> تاني، وتنبيه الباكاب يشتغل لوحده.</div>` : ''}
    <div class="sub mt8">لو السيرفر نفسه فاصل، مفيش حاجة عليه تقدر تنبّه. ده حد حقيقي. الحل الاختياري إنك تحط خدمة مراقبة من بره تضرب <span class="iso" dir="ltr">/healthz</span> على الفانل (الطريقة في README).</div>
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

export async function serverView() {
  shell('server', `<div class="mnav"><a class="link fs14" href="#/today">‹ الرئيسية</a><b>السيرفر</b><button class="link fs13" id="srvrefresh">حدّث</button></div>
  <div id="srv"><div class="sub empty16">بيقرا…</div></div>
  <div id="monsec"></div>
  <div id="ctlsec"></div>
  <div id="alerts"></div>`);
  const box = document.getElementById('srv');
  const abox = document.getElementById('alerts');
  const monsec = document.getElementById('monsec');
  const ctlsec = document.getElementById('ctlsec');
  const loadAlerts = async () => {
    if (!abox) return;
    try { const a = await api('GET', '/api/alerts'); abox.innerHTML = alertsHtml(a); wireAlerts(abox); }
    catch (e) { abox.innerHTML = `<section class="card"><h2>تنبيهات السيرفر</h2><div class="sub">${esc(e.message)}</div></section>`; }
  };
  const wireAlerts = (root) => {
    const save = root.querySelector('#asave');
    if (save) save.onclick = () => act(async () => {
      await api('PUT', '/api/alerts', { settings: alertsSettingsFrom(root) });
      await loadAlerts();
      toast('اتحفظ');
    });
    const check = root.querySelector('#acheck');
    if (check) check.onclick = () => act(async () => {
      const r = await api('POST', '/api/alerts/check', {});
      const out = root.querySelector('#acheckout');
      if (out) out.innerHTML = (r.problems || []).length
        ? r.problems.map((p) => `<div>${esc(p.title)}: ${esc(p.body)}</div>`).join('')
        : 'كل حاجة تمام دلوقتي.';
    });
  };
  const load = async () => {
    let d;
    try { d = await api('GET', '/api/server'); }
    catch (e) { box.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
    box.innerHTML = srvHtml(d);
    const ms = box.querySelector('#monsetup');
    if (ms) ms.onclick = () => monitorSetup();
  };
  // المراقبة والتحكم في نفس الشاشة، تحت الحالة. بيترسموا مرة واحدة (بيسألوا n8n).
  const loadMonitor = async () => {
    if (!monsec) return;
    const st = await api('GET', '/api/monitor/settings').catch(() => null);
    if (!st) { monsec.innerHTML = ''; return; }
    monsec.innerHTML = `<section class="card"><h2>المراقبة <button class="link fs13" id="monsetup2">تعديل</button></h2>
      <div class="row flat"><div><div class="t">العنوان</div><div class="m" dir="ltr">${esc(st.url || 'لسه ماتحطش')}</div></div></div>
      <div class="row flat"><div><div class="t">التوكن</div><div class="m">${st.token_set ? 'محفوظ' : 'لسه ماتحطش'}</div></div></div>
      <div class="sub mt8">الهيدر «${esc(st.header || 'x-mh-token')}». لو العنوان أو التوكن ناقص، الأرقام فوق مش هتيجي.</div></section>`;
    const b = monsec.querySelector('#monsetup2');
    if (b) b.onclick = () => monitorSetup().then(loadMonitor);
  };
  const loadControl = async () => {
    if (!ctlsec) return;
    const panel = await controlPanel();
    ctlsec.innerHTML = panel.html;
    panel.bind(ctlsec);
  };
  await load();
  await loadMonitor();
  await loadControl();
  await loadAlerts();
  document.getElementById('srvrefresh').onclick = () => act(async () => { await load(); await loadAlerts(); await loadMonitor(); await loadControl(); });
  clearInterval(state.poll);
  state.poll = setInterval(() => {
    if (!location.hash.startsWith('#/server')) return clearInterval(state.poll);
    load();
  }, 20000);
}

// ---------- chat ----------

// إعدادات المراقبة: عنوان الـwebhook وتوكنه، من الشاشة. منفصلة عن التحكم.
async function monitorSetup() {
  const cur = await api('GET', '/api/monitor/settings').catch(() => ({}));
  formSheet({
    title: 'ظبط المراقبة', submit: 'احفظ',
    fields: [
      { name: 'url', placeholder: 'http://100.126.253.34:5678/webhook/mh-server-status', wide: true, value: cur.url || cur.example || '',
        note: 'العنوان بآخره /webhook/mh-server-status (مش /webhook-test/).' },
      { name: 'token', placeholder: cur.token_set ? 'التوكن محفوظ — سيبها فاضية' : 'التوكن', wide: true },
      { name: 'header', placeholder: 'اسم الهيدر', wide: true, value: cur.header || 'x-mh-token',
        note: 'اسم الهيدر لازم يطابق اللي في Credential الـHeader Auth في n8n.' },
    ],
    onSubmit: (v) => api('POST', '/api/monitor/settings', {
      url: v.url, header: v.header,
      ...(String(v.token || '').trim() ? { token: String(v.token).trim() } : {}),
    }),
  });
}
