// تنبيهات السيرفر: شاشة «السيرفر» بتقرا الأرقام، والملف ده بيقرر امتى الرقم يستاهل تنبيه على الموبايل.
//
// المبدأ زي باقي البرنامج: مش كل قراءة تنبيه. المشكلة بتتنبّه **مرة واحدة** لما تتأكد (بعد كام قراءة
// ورا بعض)، وبتفضل ساكتة لحد ما تتحل، وساعتها بيجي «رجع طبيعي» مرة واحدة. عشان كده كل نوع ليه
// عدّاد (streak) وعلامة (notified) محفوظين في الداتابيز، مش في الذاكرة: إعادة تشغيل البرنامج
// مابتخليش نفس المشكلة تتبعت من أول وجديد.
//
// الملف ده حسابات بس (من غير شبكة ولا داتابيز) عشان يتست بنفس الأرقام اللي بترجع من n8n.
import { ROUTES } from './notify.js';

export const KINDS = ['containers', 'disk', 'temp', 'swap', 'backup', 'monitor'];

export const LABELS = {
  containers: 'حاوية واقفة',
  disk: 'الديسك',
  temp: 'حرارة المعالج',
  swap: 'السواب',
  backup: 'الباكاب',
  monitor: 'المراقبة',
};

// الافتراضي: كله شغال، والحدود هي نفسها اللي شاشة السيرفر بتلوّن عندها
export const DEFAULTS = {
  on: true,
  quiet: false,
  quiet_from: '23:00',
  quiet_to: '07:00',
  containers: { on: true },
  disk: { on: true, warn: 85, urgent: 93 },
  temp: { on: true, c: 85 },
  swap: { on: true },
  backup: { on: true, hours: 30 },
  monitor: { on: true, minutes: 10 },
};

const int = (v, def, lo, hi) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def;
};
const hhmm = (v, def) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : def);
const flag = (v, def) => (v === true || v === '1' || v === 'true' ? true : v === false || v === '0' || v === 'false' ? false : def);

/** أي إعداد جاي من الشاشة (أو من الداتابيز) بيتحوّل لشكل كامل ومضمون — مفيش قيمة غريبة بتعدّي */
export function normalise(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = DEFAULTS;
  return {
    on: flag(r.on, d.on),
    quiet: flag(r.quiet, d.quiet),
    quiet_from: hhmm(r.quiet_from, d.quiet_from),
    quiet_to: hhmm(r.quiet_to, d.quiet_to),
    containers: { on: flag(r.containers && r.containers.on, d.containers.on) },
    disk: { on: flag(r.disk && r.disk.on, d.disk.on), warn: int(r.disk && r.disk.warn, d.disk.warn, 50, 99), urgent: int(r.disk && r.disk.urgent, d.disk.urgent, 51, 100) },
    temp: { on: flag(r.temp && r.temp.on, d.temp.on), c: int(r.temp && r.temp.c, d.temp.c, 50, 110) },
    swap: { on: flag(r.swap && r.swap.on, d.swap.on) },
    backup: { on: flag(r.backup && r.backup.on, d.backup.on), hours: int(r.backup && r.backup.hours, d.backup.hours, 6, 240) },
    monitor: { on: flag(r.monitor && r.monitor.on, d.monitor.on), minutes: int(r.monitor && r.monitor.minutes, d.monitor.minutes, 2, 240) },
  };
}

/** الدقايق من نص الليل بتوقيت القاهرة — عشان «الهدوء» يتحسب بالساعة اللي هو شايفها */
export function cairoMinutes(now = Date.now()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(now));
  const [h, m] = p.split(':').map(Number);
  return (h % 24) * 60 + m;
}

export function inQuiet(s, now = Date.now()) {
  if (!s.quiet) return false;
  const cur = cairoMinutes(now);
  const from = toMin(s.quiet_from), to = toMin(s.quiet_to);
  if (from === to) return false;
  return from < to ? cur >= from && cur < to : cur >= from || cur < to;
}
const toMin = (hhmmStr) => { const [h, m] = String(hhmmStr).split(':').map(Number); return h * 60 + m; };

const iso = (ms) => new Date(ms).toISOString();
const gb = (n) => `${Math.round((Number(n || 0) / 1e9) * 10) / 10} جيجا`;
const mins = (n) => (n < 60 ? `${Math.round(n)} دقيقة` : n < 1440 ? `${Math.round(n / 60)} ساعة` : `${Math.round(n / 1440)} يوم`);

/** المشاكل اللي في القراءة الحالية، من غير أي قرار — القرار تحت في evaluate */
function detect(status, s, allowed) {
  const out = new Map();
  if (!status || status.ok !== true) return out;
  const add = (key, kind, severity, title, body) => out.set(key, { kind, severity, title, body, need: 1 });

  if (s.containers.on) {
    const boxes = Array.isArray(status.containers) ? status.containers : null;
    for (const name of allowed) {
      const c = boxes ? boxes.find((x) => String(x.name) === name) : null;
      if (boxes && !c) {
        out.set('c:' + name, { kind: 'containers', severity: 'warn', need: 2, title: 'حاوية مش موجودة', body: `«${name}» مش ظاهرة في دوكر خالص.` });
      } else if (c && String(c.state) !== 'running') {
        out.set('c:' + name, { kind: 'containers', severity: 'bad', need: 2, title: 'حاوية واقفة', body: `«${name}» ${c.state === 'restarting' ? 'بتعيد التشغيل على طول' : 'واقفة'} — من شاشة السيرفر تقدر تشوفها وتشغّلها.` });
      }
    }
  }
  if (s.disk.on) {
    for (const d of Array.isArray(status.disks) ? status.disks : []) {
      const pct = Number(d.pct);
      if (!Number.isFinite(pct)) continue;
      const label = d.mount === '/' ? 'الديسك الرئيسي' : d.mount === '/mnt/hdd' ? 'الهارد الخارجي' : d.mount;
      if (pct >= s.disk.urgent) add('d:' + d.mount, 'disk', 'bad', 'الديسك خلاص اتملى', `${label} وصل ${Math.round(pct)}% (الحد ٩٣%). فاضل ${gb(d.avail)} بس.`);
      else if (pct >= s.disk.warn) add('d:' + d.mount, 'disk', 'warn', 'الديسك بيتملى', `${label} وصل ${Math.round(pct)}% (التحذير عند ${Math.round(s.disk.warn)}%). فاضل ${gb(d.avail)}.`);
    }
  }
  if (s.temp.on && Number.isFinite(Number(status.temp_max)) && Number(status.temp_max) >= s.temp.c) {
    out.set('temp', { kind: 'temp', severity: 'bad', need: 3, title: 'السيرفر سخن', body: `حرارة المعالج ${Math.round(Number(status.temp_max))}° (الحد ${s.temp.c}°). شوف الهوا ومكان الجهاز.` });
  }
  if (s.swap.on) {
    const m = status.mem || {};
    const total = Number(m.swap_total) || 0, used = Number(m.swap_used) || 0;
    if (total > 0 && used / total >= 0.5) {
      out.set('swap', { kind: 'swap', severity: 'warn', need: 2, title: 'الرام مش كفاية', body: `السيرفر بيستخدم ${gb(used)} من ${gb(total)} سواب — يعني الرام خلصت.` });
    }
  }
  if (s.backup.on && status.backup && Number.isFinite(Number(status.backup.age_h))) {
    const ageH = Number(status.backup.age_h);
    if (ageH > s.backup.hours) out.set('backup', { kind: 'backup', severity: 'bad', need: 1, title: 'الباكاب مش بيشتغل', body: `آخر باكاب ناجح قبل ${mins(ageH * 60)} (المفروض كل يوم).` });
  }
  return out;
}

function notice(row) {
  return { key: row.key, kind: row.kind, severity: row.severity, title: row.title, body: row.body, url: ROUTES.server };
}
function recovery(row) {
  return { key: row.key, kind: row.kind, severity: 'good', title: 'رجع طبيعي', body: `${row.title ? row.title + ' — ' : ''}اتحلّت.`, url: ROUTES.server };
}

/**
 * القرار كله في مكان واحد: بتاخد القراءة الحالية + الحالة المحفوظة + الإعدادات، وبترجع
 *   problems: المشاكل الشغالة دلوقتي (للعرض)
 *   notices: التنبيهات اللي لازم تتبعت دلوقتي (جديدة أو «رجع طبيعي»)
 *   state: الحالة اللي تتخزن مكان القديمة
 */
export function evaluate({ status, state = {}, settings, allowed = [], now = Date.now() }) {
  const s = normalise(settings);
  const prev = state && typeof state === 'object' ? state : {};
  const next = {};
  const problems = [];
  const notices = [];
  if (!s.on) return { problems: [], notices: [], state: {}, on: false };

  // المراقبة نفسها: n8n مش بيرد، أو بيرد بقراءة أقدم من الحد
  const ageMin = status && status.ok === true ? (Number.isFinite(Number(status.ts)) ? (now - Number(status.ts)) / 60e3 : 0) : Infinity;
  const blind = !(status && status.ok === true) || ageMin > s.monitor.minutes;
  const detected = detect(status, s, allowed);

  if (s.monitor.on) {
    const p = prev.monitor || {};
    if (blind) {
      const streak = (p.streak || 0) + 1;
      const since = p.since || iso(now);
      const waited = (now - Date.parse(since)) / 60e3;
      const row = { key: 'monitor', kind: 'monitor', severity: 'bad', need: 1, active: waited >= s.monitor.minutes, since, streak, notified: !!p.notified,
        title: 'مش قادر أقرا السيرفر', body: status && status.ok === true ? `آخر قراءة بقالها ${mins(ageMin)}.` : `المراقبة مش بترد من ${mins(Math.max(waited, 1))}. يمكن n8n واقف، أو السيرفر نفسه فاصل.` };
      next.monitor = row;
      if (row.active) {
        problems.push(row);
        if (!row.notified && !inQuiet(s, now)) { notices.push(notice(row)); row.notified = true; }
      }
    } else if (prev.monitor && prev.monitor.active) {
      if (prev.monitor.notified) notices.push(recovery({ ...prev.monitor, key: 'monitor', title: 'المراقبة' }));
    }
  }

  // لو المراقبة عميا، باقي الأنواع مابتتحسبش خالص: مابنقولش «رجع طبيعي» لحاجة إحنا مش شايفينها
  if (blind) {
    for (const [key, row] of Object.entries(prev)) if (key !== 'monitor' && row && row.active) { next[key] = row; problems.push(row); }
    return { problems, notices, state: next, on: true, blind: true };
  }

  for (const [key, d] of detected) {
    const p = prev[key] || {};
    const streak = (p.streak || 0) + 1;
    const row = { key, kind: d.kind, severity: d.severity, title: d.title, body: d.body, active: streak >= (d.need || 1), since: p.since || iso(now), streak, notified: !!p.notified };
    next[key] = row;
    if (row.active) {
      problems.push(row);
      if (!row.notified && !inQuiet(s, now)) { notices.push(notice(row)); row.notified = true; }
    }
  }
  // اللي كان شغال وبقى تمام
  for (const [key, p] of Object.entries(prev)) {
    if (key === 'monitor' || detected.has(key) || !p || !p.active) continue;
    if (p.notified) notices.push(recovery(p));
  }
  return { problems, notices, state: next, on: true, blind: false };
}
