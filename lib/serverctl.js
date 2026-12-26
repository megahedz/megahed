// السيرفر من جوه البرنامج: البرنامج قاعد على نفس الجهاز، فبيقراه من محرك دوكر مباشرة
// (سوكيت دوكر) — مفيش n8n، مفيش ويب هوك، مفيش توكن. كل اللي محتاجه سطر في docker-compose
// بيربط /var/run/docker.sock، والـautodeploy بينفّذ compose up فبيتطبق لوحده.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import * as control from './control.js';

// دوكر بيتكلم منين: في الإنتاج عن طريق بروكسي مقفول على شبكة داخلية (DOCKER_PROXY_URL)،
// والبرنامج نفسه ماعندهوش سوكيت دوكر خالص. DOCKER_SOCK بيفضل للاختبارات المحلية بس.
const SOCK = process.env.DOCKER_SOCK || '/var/run/docker.sock';
const PROXY = String(process.env.DOCKER_PROXY_URL || '').trim();
const TIMEOUT = Number(process.env.DOCKER_TIMEOUT_MS || 5000);

function target(path) {
  if (!PROXY) return { socketPath: SOCK, path };
  const u = new URL(PROXY);
  return { host: u.hostname, port: Number(u.port || (u.protocol === 'https:' ? 443 : 80)), path };
}

function raw(path, { method = 'GET', timeout = TIMEOUT } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ ...target(path), method, headers: { Host: 'docker' }, timeout }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode || 0, buf: Buffer.concat(chunks) }));
    });
    r.on('timeout', () => r.destroy(new Error('دوكر ماردّش في الوقت')));
    r.on('error', reject);
    r.end();
  });
}

async function json(path, opts) {
  const r = await raw(path, opts);
  const text = r.buf.toString('utf8');
  if (r.status >= 400) {
    let msg = text.slice(0, 200);
    try { msg = JSON.parse(text).message || msg; } catch { /* مش JSON: النص زي ما هو */ }
    throw new Error(msg || `دوكر رد ${r.status}`);
  }
  return text ? JSON.parse(text) : {};
}

export class ServerCtlError extends Error {}

/**
 * السوكيت موجود ومتاح؟ لو لأ، الشاشة بتقول كده بدل ما تبان فاضية.
 * وبنفرّق بين «السطر مش موجود أصلًا» و«السطر موجود بس الصلاحية مقفولة» (EACCES):
 * التاني مش بيتحل بسطر في compose، محتاج الحاوية تكون في مجموعة دوكر.
 */
export async function probe() {
  try { await json('/version'); return { ok: true, denied: false, code: '' }; }
  catch (e) {
    const code = String((e && e.code) || '');
    return { ok: false, denied: code === 'EACCES' || code === 'EPERM', code: code || 'ERR', message: String((e && e.message) || '') };
  }
}
export async function available() { return (await probe()).ok; }

const nameOf = (c) => String((c.Names && c.Names[0]) || c.name || '').replace(/^\//, '');
const LABEL = (c, k) => (c.Labels && c.Labels[k]) || '';

/** الحاويات: اسم، حالة، صحة، مشروع compose، وخدمته */
export async function containers() {
  const list = await json('/containers/json?all=1');
  return list.map((c) => {
    const state = String(c.State || '').toLowerCase();
    return {
      name: nameOf(c),
      image: c.Image || '',
      state,
      status: c.Status || '',
      up: state === 'running',
      health: (c.Status || '').includes('healthy') ? 'ok' : (c.Status || '').includes('unhealthy') ? 'bad' : '',
      project: LABEL(c, 'com.docker.compose.project'),
      service: LABEL(c, 'com.docker.compose.service'),
      protected: control.isProtected(nameOf(c)),
      id: c.Id || '',
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** الديسك: اللي دوكر بياخده (صور/حاويات/فوليومات/كاش) + ديسك السيرفر نفسه */
export async function disk() {
  const df = await json('/system/df');
  const sum = (arr, f) => (arr || []).reduce((s, x) => s + Number(f(x) || 0), 0);
  const images = sum(df.Images, (x) => x.Size);
  const writable = sum(df.Containers, (x) => x.SizeRw);
  const volumes = sum(df.Volumes, (x) => (x.UsageData && x.UsageData.Size) || 0);
  const cache = sum(df.BuildCache, (x) => x.Size);
  let host = null;
  try {
    const st = fs.statfsSync('/');
    host = { total: st.blocks * st.bsize, free: st.bavail * st.bsize };
  } catch { host = null; }
  return {
    docker: { images, containers: writable, volumes, build_cache: cache, total: images + writable + volumes + cache },
    host,
    reclaimable: (df.Images || []).filter((i) => !i.Containers || i.Containers < 1).reduce((s, x) => s + Number(x.Size || 0), 0),
  };
}

/**
 * الأسرار مابتوصلش للشاشة: اللوجز بقت بتتمسح قبل ما تخرج. التوكنات والباسوردات والكوكيز
 * وروابط قاعدة البيانات بأسرارها وأي هيكس/بيس٦٤ طويل جنب كلمة سر — كلهم بيتحوّلوا لـ«•••».
 * ده مش تجميل: الشاشة دي بتفتح من الموبايل، واللوج ممكن يبقى فيه مفتاح.
 */
const SECRET_PATTERNS = [
  [/\b(authorization|cookie|set-cookie)\b\s*[:=][^\n]*/gi, '$1: •••'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/-]{8,}=*/gi, '$1 •••'],
  [/\b(ghp|gho|ghs|ghu|github_pat|sk|xoxb|xoxp|glpat|AKIA)[_-][A-Za-z0-9_\-]{8,}/g, '•••'],
  [/\b(authorization|auth|token|access_token|refresh_token|api[_-]?key|apikey|secret|password|passwd|pwd)\b["']?\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;&"']+)/gi, '$1: •••'],
  [/\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s"'@/]+:[^\s"'@/]+@/gi, (m) => m.replace(/\/\/[^@]*@/, '//•••@')],
  [/\b(vapid[_-]?(?:private|public)?[_-]?key|docs_key|n8n_control_token)\b\s*[:=]\s*\S+/gi, '$1=•••'],
  [/\b[A-Fa-f0-9]{32,}\b/g, (m) => (/[0-9]/.test(m) && /[a-f]/i.test(m) ? '•••' : m)],
  [/\b[A-Za-z0-9+\/_-]{40,}={0,2}\b/g, '•••'],
];

export function maskSecrets(text) {
  let out = String(text == null ? '' : text);
  for (const [re, rep] of SECRET_PATTERNS) out = out.replace(re, rep);
  return out;
}

/** لوجز حاوية: آخر سطور، من غير أي حاجة على السيرفر، ومن غير أي سر */
export async function logs(name, tail = 120) {
  const r = await raw(`/containers/${encodeURIComponent(name)}/logs?stdout=1&stderr=1&tail=${Math.min(1000, Math.max(10, tail))}&timestamps=1`);
  if (r.status >= 400) throw new ServerCtlError(r.buf.toString('utf8').slice(0, 200) || `دوكر رد ${r.status}`);
  return maskSecrets(demux(r.buf));
}

// دوكر بيرجّع اللوجز في إطارات: ٨ بايت هيدر (نوع + طول) وبعدها النص. لو الحاوية TTY مفيش هيدر
function demux(buf) {
  if (!buf.length) return '';
  if (buf[0] > 2) return buf.toString('utf8');         // tty: نص خام
  const out = []; let i = 0;
  while (i + 8 <= buf.length) {
    const len = buf.readUInt32BE(i + 4);
    if (len > buf.length - i - 8) break;
    out.push(buf.slice(i + 8, i + 8 + len).toString('utf8'));
    i += 8 + len;
  }
  return out.length ? out.join('') : buf.toString('utf8');
}

/** إعادة تشغيل حاوية — المحمية بتترفض قبل أي أمر، والحاوية نفسها لازم تكون موجودة */
export async function restart(name) {
  const n = String(name || '').trim();
  if (!n) throw new ServerCtlError('اسم الحاوية فاضي');
  if (control.isProtected(n)) throw new ServerCtlError(`«${n}» محمية — مش هتتلمس من هنا`);
  const r = await raw(`/containers/${encodeURIComponent(n)}/restart?t=10`, { method: 'POST', timeout: 60000 });
  if (r.status === 401 || r.status === 403) {
    // بروكسي دوكر بيتظبط بـPOST=0 ساعتها القراءة شغالة والأوامر مرفوضة: السبب ده لازم يبان
    throw new ServerCtlError('بروكسي دوكر بيرفض الأوامر (قراءة بس). عايز POST=1 للحاويات في إعدادات البروكسي');
  }
  if (r.status >= 400) throw new ServerCtlError(r.buf.toString('utf8').slice(0, 200) || `دوكر رد ${r.status}`);
  return { ok: true, name: n };
}

/** إيقاف حاوية — الحماية زي الريستارت بالظبط، والزرار في الشاشة بيسأل قبل ما ينفّذ */
export async function stop(name) {
  const n = String(name || '').trim();
  if (!n) throw new ServerCtlError('اسم الحاوية فاضي');
  if (control.isProtected(n)) throw new ServerCtlError(`«${n}» محمية — مش هتتلمس من هنا`);
  const r = await raw(`/containers/${encodeURIComponent(n)}/stop?t=10`, { method: 'POST', timeout: 60000 });
  if (r.status === 401 || r.status === 403) throw new ServerCtlError('بروكسي دوكر بيرفض الأوامر (قراءة بس). عايز POST=1 للحاويات في إعدادات البروكسي');
  if (r.status >= 400) throw new ServerCtlError(r.buf.toString('utf8').slice(0, 200) || `دوكر رد ${r.status}`);
  return { ok: true, name: n };
}

/** تشغيل حاوية واقفة — زرار «شغّلها» بيستخدمه لما الحاوية تكون stopped */
export async function start(name) {
  const n = String(name || '').trim();
  if (!n) throw new ServerCtlError('اسم الحاوية فاضي');
  if (control.isProtected(n)) throw new ServerCtlError(`«${n}» محمية — مش هتتلمس من هنا`);
  const r = await raw(`/containers/${encodeURIComponent(n)}/start`, { method: 'POST', timeout: 60000 });
  if (r.status === 401 || r.status === 403) throw new ServerCtlError('بروكسي دوكر بيرفض الأوامر (قراءة بس). عايز POST=1 للحاويات في إعدادات البروكسي');
  if (r.status >= 400) throw new ServerCtlError(r.buf.toString('utf8').slice(0, 200) || `دوكر رد ${r.status}`);
  return { ok: true, name: n };
}

/** البورتفوليو: قراءة بس — طلب HTTPS للسايت من جوه البرنامج، مش بنلمس 443 ولا الفانل */
export async function portfolio(url) {
  const u = String(url || '').trim();
  if (!u) return { ok: null, note: 'مفيش عنوان للبورتفوليو' };
  const t0 = Date.now();
  try {
    const r = await fetch(u, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(8000) });
    return { ok: r.status < 400 || r.status === 301 || r.status === 302, status: r.status, ms: Date.now() - t0, url: u };
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - t0, url: u, error: e.message };
  }
}

/** آخر الأخطاء: من لوجز الحاويات اللي واقعة أو غير سليمة (آخر ٤٠ سطر لكل واحدة) */
export async function lastErrors(list, limit = 8) {
  const bad = (list || []).filter((c) => !c.up || c.health === 'bad');
  const out = [];
  for (const c of bad.slice(0, 4)) {
    try {
      const text = await logs(c.name, 40);   // logs() بتمسح الأسرار خلاص
      const lines = text.split('\n').filter((l) => l.trim()).slice(-3);
      for (const l of lines) out.push({ container: c.name, line: l.replace(/^(\S+)\s/, '').slice(0, 300) });
    } catch { out.push({ container: c.name, line: 'مش قادر أقرا اللوج' }); }
  }
  return out.slice(0, limit);
}

/** «ريّح السيرفر ساعة»: بيوقف الخدمات التقيلة (مش البرنامج وقاعدته، ومش المحمي) وبيرجّعها بعد ساعة */
const REST_EXCLUDE = new Set(['megaheds-home-app', 'megaheds-home-db']);
export async function restLight(list, minutes = 60) {
  const stop = (list || []).filter((c) => c.up && !c.protected && !REST_EXCLUDE.has(c.name));
  const stopped = [];
  for (const c of stop) {
    try { await raw(`/containers/${encodeURIComponent(c.name)}/stop?t=10`, { method: 'POST', timeout: 60000 }); stopped.push(c.name); }
    catch { /* حاوية ماطاعتش: بنكمل الباقي */ }
  }
  return { stopped, until: Date.now() + minutes * 60000, minutes };
}

export async function wake(list, names) {
  const back = [];
  for (const n of names || []) {
    try { await raw(`/containers/${encodeURIComponent(n)}/start`, { method: 'POST', timeout: 60000 }); back.push(n); }
    catch { /* اللي مش موجود أو ماطاعش: مش هنقول إنه رجع */ }
  }
  return { back };
}

/**
 * أرقام الجهاز نفسه: المعالج والذاكرة والحرارة والديسك.
 * دي بتتقرا من /proc و/sys وstatfs، فبتشتغل من غير سوكيت دوكر خالص.
 */
export function hostStats() {
  const cores = os.cpus().length || 1;
  const load = os.loadavg()[0] || 0;
  const total = os.totalmem();
  const free = os.freemem();
  let temp = null;
  // الحرارة: بنلف على كل حساسات الجهاز (thermal وhwmon) وبناخد أعلى قراءة معقولة
  const zones = [];
  try { for (const d of fs.readdirSync('/sys/class/thermal')) if (d.startsWith('thermal_zone')) zones.push(`/sys/class/thermal/${d}/temp`); } catch { /* مفيش */ }
  try { for (const d of fs.readdirSync('/sys/class/hwmon')) { try { for (const f of fs.readdirSync(`/sys/class/hwmon/${d}`)) if (/^temp\d+_input$/.test(f)) zones.push(`/sys/class/hwmon/${d}/${f}`); } catch { /* مفيش */ } } } catch { /* مفيش */ }
  for (const p of zones) {
    try {
      const raw = Number(String(fs.readFileSync(p, 'utf8')).trim());
      const c = Math.round(raw / 1000);
      if (Number.isFinite(c) && c > 15 && c < 120) temp = Math.max(temp || 0, c);
    } catch { /* مش مقروء: بنكمل */ }
  }
  let disk = null;
  try {
    const st = fs.statfsSync('/');
    const t = st.blocks * st.bsize; const f = st.bavail * st.bsize;
    disk = { total: t, free: f, used: t - f, pct: t ? Math.round((1 - f / t) * 100) : 0 };
  } catch { disk = null; }
  return {
    cpu: { pct: Math.min(100, Math.round((load / cores) * 100)), cores, load: Math.round(load * 100) / 100 },
    mem: { total, free, used: total - free, pct: total ? Math.round(((total - free) / total) * 100) : 0 },
    temp, disk, uptime: os.uptime(),
  };
}
