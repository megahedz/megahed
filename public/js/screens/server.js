// السيرفر: أرقام الجهاز اللي البرنامج شغال عليه.

import { act, api, esc, nf, shell, state } from '../core.js';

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
        <div class="sub">الأرقام بتيجي من الـ webhook بتاع بوت n8n على السيرفر. الخطوات دي مرة واحدة:</div>
        ${(d.steps || []).map((step, i) => `<div class="srvrow"><span class="step">${nf.format(i + 1)}</span><span class="n srvstep">${esc(step.text)}
          ${step.cmd ? `<pre class="cmd mt8" dir="ltr">${esc(step.cmd)}</pre>` : ''}</span></div>`).join('')}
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

export async function serverView() {
  shell('server', `<div class="mnav"><a class="link fs14" href="#/today">‹ الرئيسية</a><b>السيرفر</b><button class="link fs13" id="srvrefresh">حدّث</button></div>
  <div id="srv"><div class="sub empty16">بيقرا…</div></div>`);
  const box = document.getElementById('srv');
  const load = async () => {
    let d;
    try { d = await api('GET', '/api/server'); }
    catch (e) { box.innerHTML = `<div class="warnbox">${esc(e.message)}</div>`; return; }
    box.innerHTML = srvHtml(d);
  };
  await load();
  document.getElementById('srvrefresh').onclick = () => act(load);
  clearInterval(state.poll);
  state.poll = setInterval(() => {
    if (!location.hash.startsWith('#/server')) return clearInterval(state.poll);
    load();
  }, 20000);
}

// ---------- chat ----------
