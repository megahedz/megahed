// المواعيد والتذكيرات: الحفظ على الفون الأول.
// البرنامج شغال أو مقفول، فيه نت أو مفيش: الحفظ بيتم على الجهاز والمنبّه بيتحجز في نفس اللحظة،
// والسيرفر بيلحق بعد كده (طابور بيترفع في أول لفة تنجح). السيرفر مصدر مزامنة، مش شرط للتنبيه.

const alarmsBridge = () => {
  try { return window.MHAlarms && window.MHAlarms.supported() ? window.MHAlarms : null; } catch { return null; }
};
export const alarmsShell = alarmsBridge;

// نفس المسارات اللي الشاشات بتستخدمها، واللي بيتحوّل لمين في الشل
const ROUTES = [
  [/^\/api\/schedules$/, 'POST', () => ({ kind: 'schedule', action: 'create' })],
  [/^\/api\/schedules\/(\d+)$/, 'PATCH', (m) => ({ kind: 'schedule', action: 'update', id: m[1] })],
  [/^\/api\/schedules\/(\d+)$/, 'DELETE', (m) => ({ kind: 'schedule', action: 'delete', id: m[1] })],
  [/^\/api\/routines$/, 'POST', () => ({ kind: 'routine', action: 'create' })],
  [/^\/api\/routines\/(\d+)$/, 'PATCH', (m) => ({ kind: 'routine', action: 'update', id: m[1] })],
  [/^\/api\/routines\/(\d+)$/, 'DELETE', (m) => ({ kind: 'routine', action: 'delete', id: m[1] })],
];

export function reminderRoute(method, url) {
  const path = String(url || '').split('?')[0];
  for (const [re, verb, make] of ROUTES) {
    if (verb !== method) continue;
    const m = re.exec(path);
    if (m) return make(m);
  }
  return null;
}

// الحفظ اللي السيرفر ماوصلوش: بيتحفظ على الفون في الطابور، والمنبّه بيتحجز على طول
export function offlineWrite(method, url, body) {
  const sn = alarmsBridge();
  const r = reminderRoute(method, url);
  if (!sn || !r) return null;
  if (r.action === 'delete') { sn.remove(r.kind, r.id, true); return { ok: true, pending: true, id: Number(r.id) }; }
  const id = sn.save(r.kind, JSON.stringify({ ...(body || {}), id: r.id || '' }), true);
  return { ok: true, pending: true, id: id && String(id).startsWith('local-') ? id : Number(id || r.id) };
}

// السيرفر حفظ خلاص: بنعمل نسخة محلية للمنبّه بس (من غير طابور، عشان مايترفعش مرتين)
export function mirrorWrite(method, url, body, res) {
  const sn = alarmsBridge();
  const r = reminderRoute(method, url);
  if (!sn || !r) return;
  if (r.action === 'delete') sn.remove(r.kind, r.id, false);
  else sn.save(r.kind, JSON.stringify({ ...(body || {}), id: (res && res.id) || r.id || '' }), false);
  if (sn.syncNow) { try { sn.syncNow(); } catch { /* شل قديم */ } }
}

export const pendingCount = () => { const sn = shell(); try { return sn ? Number(sn.pending()) || 0 : 0; } catch { return 0; } };

// كاش القراءة: الشاشة تفضل تبان لما النت يقطع بدل ما تفضل فاضية
const CACHE = ['/api/habits', '/api/today', '/api/me', '/api/prayer'];
const cacheKey = (url) => 'mh.cache:' + String(url || '').split('?')[0];
export const cacheable = (url) => CACHE.includes(String(url || '').split('?')[0]);

export function writeCache(url, json) {
  if (!cacheable(url)) return;
  try { localStorage.setItem(cacheKey(url), JSON.stringify({ at: Date.now(), json })); } catch { /* المساحة مليانة */ }
}
export function readCache(url) {
  if (!cacheable(url)) return null;
  try {
    const raw = localStorage.getItem(cacheKey(url));
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || !o.json) return null;
    // الشكل بتاع المواعيد/التذكيرات بيتدمج مع اللي اتحفظ على الفون بعد آخر رد من السيرفر
    const body = String(url || '').split('?')[0] === '/api/habits' ? mergeLocal(o.json) : o.json;
    return { ...body, offline: true, cached_at: o.at };
  } catch { return null; }
}

// ---------- الشاشة لما النت يقطع ----------
// الكاش فيه آخر رد من السيرفر، واللي اتحفظ على الفون بعده لسه مش فيه. بنحطه في مكانه
// عشان اللي عمله في الشاشة يبان على طول بدل ما يختفي كأنه ماحصلش.
const asSchedule = (r) => ({ id: r.id, user_id: r.owner_id || null, kind: r.kind || 'other', title: r.title || '',
  days: r.days || [], start: r.at || '', end: null, place: r.place || '', who: null, done: false,
  on_date: r.on_date || null, pending: !!r.pending });
const asRoutine = (r, dayKey) => ({ id: r.id, user_id: r.owner_id || null, who: null, kind: r.kind || 'other',
  title: r.title || '', detail: r.detail || '', days: r.days || [], at: r.at || '', private: false, done: false,
  every_days: r.every_days || null, every_from: r.every_from || null,
  today: !r.every_days && ((r.days || []).includes('daily') || (r.days || []).includes(dayKey)),
  pending: !!r.pending });

export function mergeLocal(payload) {
  const sn = alarmsBridge();
  if (!sn || !payload) return payload;
  let sched = [], rout = [];
  try { sched = JSON.parse(String(sn.list('schedule') || '[]')); } catch { sched = []; }
  try { rout = JSON.parse(String(sn.list('routine') || '[]')); } catch { rout = []; }
  const out = { ...payload };
  const allS = Array.isArray(payload.all_schedules) ? payload.all_schedules.slice() : [];
  const ids = new Set(allS.map((x) => String(x.id)));
  for (const r of sched) {
    if (r.active === false || ids.has(String(r.id))) continue;
    allS.push(asSchedule(r));
  }
  out.all_schedules = allS;
  const today = Array.isArray(payload.schedules) ? payload.schedules.slice() : [];
  const todayIds = new Set(today.map((x) => String(x.id)));
  for (const r of sched) {
    if (r.active === false || todayIds.has(String(r.id))) continue;
    const s = asSchedule(r);
    const onToday = s.on_date ? s.on_date === payload.day : (s.days.includes('daily') || s.days.includes(payload.day_key));
    if (onToday) today.push(s);
  }
  out.schedules = today;
  const rs = Array.isArray(payload.routines) ? payload.routines.slice() : [];
  const rIds = new Set(rs.map((x) => String(x.id)));
  for (const r of rout) {
    if (r.active === false || rIds.has(String(r.id))) continue;
    rs.push(asRoutine(r, payload.day_key));
  }
  out.routines = rs;
  return out;
}

// كل ما الشاشة تجيب قايمة السيرفر، بناخد نسخة على الفون: بعدها أي تعديل بيحصل بدون نت
// بيلاقي الصف موجود فيعدّله بدل ما يبقى ناقص، والمنبّه بيتحجز من بيانات كاملة.
export function mirrorHabits(payload) {
  const sn = alarmsBridge();
  if (!sn || !payload) return;
  const put = (kind, rows, map) => {
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r || r.id == null) continue;
      try { sn.save(kind, JSON.stringify(map(r)), false); } catch { /* صف مش مظبوط */ }
    }
  };
  put('schedule', payload.all_schedules, (r) => ({ id: String(r.id), title: r.title || '', at: r.start || '',
    days: r.days || [], on_date: r.on_date || '', place: r.place || '', kind: r.kind || 'other',
    owner_id: r.user_id || 0, active: true }));
  put('routine', payload.routines, (r) => ({ id: String(r.id), title: r.title || '', at: r.at || '',
    days: r.days || [], detail: r.detail || '', kind: r.kind || 'other', owner_id: r.user_id || 0,
    every_days: r.every_days || 0, every_from: r.every_from || '', active: true }));
}
