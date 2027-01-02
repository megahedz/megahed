// Megahed's Home - phase 1 server. Node 22 + Postgres (pg). No file store: everything lives in DATABASE_URL.
import http from 'node:http';
import fs from 'node:fs'
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns';
// الدهب (api.gramaty.app) هو المصدر الوحيد اللي ورا Cloudflare وليه AAAA. على شبكة البيت
// محاولة IPv6 كانت بتفشل بـ«fetch failed» فالسعر يفضل «مش متاح» والباقي شغال. جرّب IPv4 الأول.
dns.setDefaultResultOrder('ipv4first');
import { Readable } from 'node:stream';
import { pipeline as pipelinePromise } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import * as webpush from 'web-push';
import { pool, one, all, q, tx, num, migrate, exportHousehold, DB } from './lib/db.js';
import { prayerDay } from './lib/solar.js';
import { prayerTimes, prayerDay as prayerOfDay, PRAYERS } from './lib/prayer.js';
import { cairoMs } from './lib/cairo.js';
import { SOURCES as LIVE_SOURCES, LIVE_KEYS, fetchAll as fetchLive, NEWS_TOPICS, newsUrl } from './lib/live.js';
import { ADHKAR, SOURCE as ADHKAR_SOURCE, adhkarLine } from './lib/adhkar.js';
import { browse as dlnaBrowse, item as dlnaItem, stream as dlnaStream, dlnaConfigured } from './lib/minidlna.js';
import { adhkarPayload, routinePayload, appointmentPayload, notePayload, seenPayload, testPayload, prayerPayload, messagePayload, billPayload, docPayload, rotationPayload, carPayload, mealPayload, coffeePayload } from './lib/notify.js';
import * as monitor from './lib/monitor.js';
import * as alerts from './lib/alerts.js';
import * as docs from './lib/docs.js';
import * as xlsx from './lib/xlsx.js'
import * as pdf from './lib/pdf.js'
import * as net from './lib/adguard.js'
import * as gps from './lib/gpsreport.js'
import * as rec from './lib/recipes.js';
import { normalisePhone, looksLikePhone } from './lib/phone.js';
import * as control from './lib/control.js';
import * as serverctl from './lib/serverctl.js';
import { CATEGORIES, VEG_COOK, VEG_SALAD, CARBS, LEGUMES, PROTEINS, VEGETABLES, UNITS, planUse } from './lib/fridge.js';
import * as billfetch from './lib/billfetch.js';
import { policyError } from './lib/pass.js';
import * as totp from './lib/totp.js';
import { hashPass, checkPass } from './lib/pass.js';
import { appRoutes } from './lib/routes/app.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
// رقم الكوميت اللي الصورة دي اتبنت منه، بييجي من docker compose وقت الإنشاء
const BUILD_SHA = String(process.env.MH_BUILD_SHA || '').trim().slice(0, 40);
const SECRET = process.env.SESSION_SECRET || '';
const SETUP_CODE = process.env.SETUP_CODE || '';
const IS_PROD = process.env.NODE_ENV === 'production' || !!process.env.RENDER;
const SECURE = process.env.NODE_ENV === 'production';
// the public address this app is reached at, e.g. https://megahed.tail6c6fc1.ts.net:8443
// a reverse proxy (Tailscale Funnel) may rewrite the Host header, so the CSRF origin check accepts this too
const PUBLIC_ORIGIN = (process.env.PUBLIC_ORIGIN || '').trim().replace(/\/+$/, '');

// ---------- boot guards: a deployed instance must never run on a local, throwaway database ----------
if (IS_PROD && SECRET.length < 32) { console.error('SESSION_SECRET (32+ random characters) is required in production'); process.exit(1); }
if (IS_PROD && DB.loopback && process.env.ALLOW_LOCAL_DB !== '1') {
  console.error(`Refusing to start: NODE_ENV=production but DATABASE_URL points at ${DB.host}, which is inside this instance and loses everything on restart. Point DATABASE_URL at a real Postgres: a compose service such as db, or a hosted one (Neon, ...).`);
  process.exit(1);
}
const secret = SECRET || crypto.randomBytes(32).toString('hex'); // dev only: sessions reset on restart

// ---------- helpers ----------
const toP = (v) => { const n = Number(v); if (!Number.isFinite(n)) return null; return Math.round(n * 100); };
const fromP = (p) => (p == null ? null : num(p) / 100);
const cairo = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const thisMonth = () => cairo().slice(0, 7);
// تاريخ بإزاحة أيام، على أساس يوم ميلادي (من غير ساعات، فمفيش مشاكل توقيت صيفي)
const shiftDate = (iso, days) => new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
const okMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
class HttpError extends Error { constructor(status, msg, reason) { super(msg); this.status = status; this.reason = reason || ''; } }
const bad = (msg) => new HttpError(400, msg);
const sha256 = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

const sign = (v) => crypto.createHmac('sha256', secret).update(v).digest('base64url');
const makeToken = (uid) => { const exp = Date.now() + 90 * 86400e3; const v = `${uid}.${exp}`; return `${v}.${sign(v)}`; };
function readToken(tok) {
  const p = (tok || '').split('.'); if (p.length !== 3) return null;
  const v = `${p[0]}.${p[1]}`; const good = sign(v);
  if (good.length !== p[2].length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(p[2]))) return null;
  if (Number(p[1]) < Date.now()) return null; return Number(p[0]);
}
function cookie(req, name) { const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '=')); return m ? decodeURIComponent(m.slice(name.length + 1)) : ''; }
// The session cookie has to be usable on the address the app is really served from. At home that
// address is plain http on the LAN, and a cookie marked Secure there is thrown away by the browser:
// the login succeeds on the server, then every request after it is anonymous and the form says
// "سجّل دخول" as if the password were wrong. Secure only when the request truly came over https.
const overHttps = (req) => Boolean(req.socket && req.socket.encrypted)
  || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https';
const setSession = (req, res, uid) => res.setHeader('Set-Cookie',
  `mh=${makeToken(uid)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${90 * 86400}${overHttps(req) ? '; Secure' : ''}`);

// same-origin check for writes: the Origin header must be this host, the configured public origin,
// or the host a trusted proxy forwarded (a proxy that rewrites Host still sends X-Forwarded-Host)
function originOk(req) {
  const origin = req.headers.origin; if (!origin) return true;
  let host; try { host = new URL(origin).host; } catch { return false; }
  if (host === req.headers.host) return true;
  if (PUBLIC_ORIGIN) { try { if (new URL(PUBLIC_ORIGIN).host === host) return true; } catch { /* ignore a bad PUBLIC_ORIGIN */ } }
  const fwd = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  return !!fwd && fwd === host;
}

const fails = new Map(); // simple login throttle per ip+email
function throttle(key) { const now = Date.now(); const e = (fails.get(key) || []).filter((t) => now - t < 15 * 60e3); fails.set(key, e); if (e.length >= 8) throw new HttpError(429, 'محاولات كتير. استنى شوية وجرب تاني.'); }
const noteFail = (key) => fails.set(key, [...(fails.get(key) || []), Date.now()]);

const str = (v, max = 200) => { const s = String(v ?? '').trim(); if (!s) throw bad('مطلوب حقل فاضي'); return s.slice(0, max); };
const money = (v, { allowZero = false } = {}) => { const p = toP(v); if (p == null || p < 0 || (!allowZero && p === 0) || p > 1e11) throw bad('المبلغ مش مظبوط'); return p; };

// ---------- domain ----------
async function ensureMonth(hid, month, uid) {
  // recurring items appear in every month's list with their current amount; past months keep what they had
  await q(`INSERT INTO needs (household_id, month, title, est, added_by, recurring_id)
           SELECT household_id, $2, title, amount, $3, id FROM recurring WHERE household_id = $1 AND active
           ON CONFLICT (household_id, month, recurring_id) DO NOTHING`, [hid, month, uid]);
}
async function needsSummary(hid, month) {
  const b = await one(`SELECT amount, to_char(date,'YYYY-MM-DD') AS date FROM budgets WHERE household_id=$1 AND month=$2`, hid, month);
  const s = await one(`SELECT COALESCE(SUM(actual) FILTER (WHERE bought), 0)::bigint AS spent,
                              COALESCE(SUM(est) FILTER (WHERE NOT bought), 0)::bigint AS planned
                       FROM needs WHERE household_id=$1 AND month=$2`, hid, month);
  const budget = b ? num(b.amount) : null; const spent = num(s.spent); const planned = num(s.planned);
  return { month, budget: fromP(budget), budget_date: b?.date ?? null, spent: fromP(spent), planned: fromP(planned), remaining: budget == null ? null : fromP(budget - spent) };
}
const NEED_COLS = `SELECT id, household_id, month, title, est, actual, added_by, bought, bought_by, to_char(bought_at,'YYYY-MM-DD') AS bought_at, recurring_id, small FROM needs`;
const needOut = (n) => ({ id: n.id, title: n.title, est: fromP(n.est), actual: fromP(n.actual), bought: !!n.bought, small: !!n.small, recurring: n.recurring_id != null,
  added_by: n.added_by, bought_by: n.bought_by, bought_at: n.bought_at, month: n.month });
const userMap = async (hid) => Object.fromEntries((await all('SELECT id,name FROM users WHERE household_id=$1', hid)).map((u) => [u.id, u.name]));

async function adjust(client, accountId, delta) { await client.q('UPDATE accounts SET balance = balance + $1 WHERE id=$2', delta, accountId); }
// the money screen is the household's, not one person's: his rows and hers are the same rows
const hhIds = async (user) => (await all('SELECT id FROM users WHERE household_id=$1', user.household_id)).map((r) => r.id);
const accDelta = (acc, amount) => (acc.kind === 'card' ? amount : -amount); // card balance = amount owed
const myAccount = async (ids, id) => { const a = await one('SELECT * FROM accounts WHERE id=$1 AND user_id = ANY($2::int[])', Number(id), ids); if (!a) throw new HttpError(404, 'الحساب مش موجود'); return a; };

// ---------- routes ----------
const routes = [];
const route = (method, pattern, opts, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), opts, fn });

route('GET', '/api/status', { auth: false }, async () => ({ needs_setup: (await one('SELECT count(*)::int AS c FROM users')).c === 0 }));

route('POST', '/api/setup', { auth: false }, async ({ req, body, res, ip }) => {
  if ((await one('SELECT count(*)::int AS c FROM users')).c > 0) throw new HttpError(403, 'التسجيل الأول اتعمل خلاص');
  throttle('setup:' + ip);
  const given = Buffer.from(String(body.code || '')); const want = Buffer.from(SETUP_CODE);
  if (!SETUP_CODE || given.length !== want.length || !crypto.timingSafeEqual(given, want)) { noteFail('setup:' + ip); throw new HttpError(403, 'كود الإعداد غلط'); }
  const email = str(body.email).toLowerCase(); const name = str(body.name, 60); const pw = String(body.password || '');
  { const perr = policyError(pw, { email, name }); if (perr) throw bad(perr); }
  const uid = await tx(async (t) => {
    const h = await t.one('INSERT INTO households (name) VALUES ($1) RETURNING id', "Megahed's Home");
    const u = await t.one('INSERT INTO users (household_id,email,name,pass,role) VALUES ($1,$2,$3,$4,$5) RETURNING id', h.id, email, name, hashPass(pw), 'owner');
    return u.id;
  });
  setSession(req, res, uid); return { ok: true };
});

route('POST', '/api/register', { auth: false }, async ({ req, body, res, ip }) => {
  throttle('reg:' + ip);
  const inv = await one('SELECT * FROM invites WHERE code=$1 AND used_by IS NULL AND expires_at > now()', String(body.invite || '').trim().toUpperCase());
  if (!inv) { noteFail('reg:' + ip); throw new HttpError(403, 'كود الدعوة غلط أو اتستخدم أو انتهى'); }
  const email = str(body.email).toLowerCase(); const name = str(body.name, 60); const pw = String(body.password || '');
  { const perr = policyError(pw, { email, name }); if (perr) throw bad(perr); }
  if (await one('SELECT 1 x FROM users WHERE email=$1', email)) throw bad('الإيميل ده مسجل قبل كده');
  const uid = await tx(async (t) => {
    const u = await t.one('INSERT INTO users (household_id,email,name,pass,role) VALUES ($1,$2,$3,$4,$5) RETURNING id', inv.household_id, email, name, hashPass(pw), 'member');
    await t.q('UPDATE invites SET used_by=$1 WHERE code=$2', u.id, inv.code);
    return u.id;
  });
  setSession(req, res, uid); return { ok: true };
});

// الدخول: إيميل أو رقم تليفون في نفس الخانة. والمدام باسوردها سنة ميلادها (٤ أرقام)،
// فالقواعد بتحكمها: ممنوعة من الفانل العام، وبتتقفل بعد ٥ غلطات.
const LOCK_BASE_MIN = 15, LOCK_MAX_MIN = 24 * 60, LOCK_AFTER = 5;
const funnel = (req) => !!(req.headers['tailscale-funnel-request'] || req.headers['Tailscale-Funnel-Request']);

/** اللي داخل: إيميل أو رقم. بيرجع الحساب اللي بيخصه، أو null */
async function accountFor(who) {
  const v = String(who || '').trim();
  if (!v) return null;
  if (looksLikePhone(v)) {
    const phone = normalisePhone(v);
    return phone ? await one('SELECT * FROM users WHERE phone=$1', phone) : null;
  }
  return one('SELECT * FROM users WHERE email=$1', v.toLowerCase());
}

/** القفل: ٥ غلطات = ١٥ دقيقة، وبعدها كل ٥ غلطات بتضاعف المدة لحد ٢٤ ساعة */
async function lockState(userId) {
  const l = await one('SELECT * FROM login_locks WHERE user_id=$1', userId);
  if (!l) return { fails: 0, level: 0, until: null, locked: false, minutes: 0 };
  const until = l.until ? new Date(l.until).getTime() : 0;
  const locked = until > Date.now();
  return { fails: l.fails, level: l.level, until: l.until, locked, minutes: locked ? Math.ceil((until - Date.now()) / 60000) : 0 };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** قفل الجهاز: نفس الحساب من نفس الـIP. ٥ غلطات = ١٥ دقيقة، وكل ٥ بعدهم بيضاعفوا */
async function pairState(userId, ip) {
  const l = await one('SELECT * FROM login_pair_locks WHERE user_id=$1 AND ip=$2', userId, String(ip || ''));
  if (!l) return { fails: 0, level: 0, until: null, locked: false, minutes: 0 };
  const until = l.until ? new Date(l.until).getTime() : 0;
  const locked = until > Date.now();
  return { fails: l.fails, level: l.level, until: l.until, locked, minutes: locked ? Math.ceil((until - Date.now()) / 60000) : 0 };
}

async function notePairFail(userId, ip) {
  const key = String(ip || '');
  const l = await one('SELECT * FROM login_pair_locks WHERE user_id=$1 AND ip=$2', userId, key);
  const fails = (l ? l.fails : 0) + 1;
  let level = l ? l.level : 0;
  let until = l ? l.until : null;
  if (fails % LOCK_AFTER === 0) {
    level += 1;
    const mins = Math.min(LOCK_BASE_MIN * Math.pow(2, level - 1), LOCK_MAX_MIN);
    until = new Date(Date.now() + mins * 60e3);
  }
  await q(`INSERT INTO login_pair_locks (user_id, ip, fails, level, until) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (user_id, ip) DO UPDATE SET fails=$3, level=$4, until=$5`, userId, key, fails, level, until);
  return pairState(userId, ip);
}

async function noteLoginFail(userId, who, ip) {
  await q('INSERT INTO login_fails (user_id, who, ip) VALUES ($1,$2,$3)', userId, String(who).slice(0, 80), String(ip || '').slice(0, 60));
  const l = await one('SELECT * FROM login_locks WHERE user_id=$1', userId);
  const fails = (l ? l.fails : 0) + 1;
  let level = l ? l.level : 0;
  let until = l ? l.until : null;
  if (fails % LOCK_AFTER === 0) {
    level += 1;
    const mins = Math.min(LOCK_BASE_MIN * Math.pow(2, level - 1), LOCK_MAX_MIN);
    until = new Date(Date.now() + mins * 60e3);
  }
  await q(`INSERT INTO login_locks (user_id, fails, level, until) VALUES ($1,$2,$3,$4)
           ON CONFLICT (user_id) DO UPDATE SET fails=$2, level=$3, until=$4`, userId, fails, level, until);
  return { fails, level, until };
}

route('POST', '/api/login', { auth: false }, async ({ req, body, res, ip }) => {
  // a plain browser form post from someone who is already signed in goes straight to the app,
  // instead of showing them a login form they do not need
  const isForm = String(req.headers['content-type'] || '').includes('application/x-www-form-urlencoded');
  if (isForm) {
    const uid = readToken(cookie(req, 'mh'));
    const already = uid ? await one('SELECT id FROM users WHERE id=$1', uid) : null;
    if (already) { res.writeHead(302, { Location: '/' }); res.end(); return; }
  }
  // خانة واحدة: إيميل أو رقم تليفون (الإيميل لسه اسم الحقل عشان الشل القديم مايتكسرش)
  const who = String(body.email || body.phone || '').trim();
  const acctKey = who.toLowerCase();
  const key = `login:${ip}:${acctKey}`;
  throttle(key); throttle(`acct:${acctKey}`);
  const u = await accountFor(who);
  if (!u) { noteFail(key); noteFail(`acct:${acctKey}`); throw new HttpError(401, 'الإيميل/الرقم أو الباسورد غلط'); }
  // حساب مقفول من شاشة «الحسابات»: الباسورد الصح نفسه مابيدخلش، وبيقوله ليه
  if (u.locked) throw new HttpError(403, 'الحساب ده مقفول من صاحب البيت. كلّمه يفتحه من شاشة الحسابات.');

  // قفل الجهاز: الغلطات من نفس الـIP بتقفل الجهاز ده بس. حد تاني على شبكة تانية بيدخل عادي.
  const pair = await pairState(u.id, ip);
  if (pair.locked) {
    throw new HttpError(429, `محاولات غلط كتير من الجهاز ده. اتقفل ${pair.minutes} دقيقة.`);
  }
  // القفل العام (غلطات من أجهزة كتير) مش بيرفض الدخول: بيبطّأ الرد شوية وبيطول مع المستوى.
  // الرفض الحقيقي هو قفل الجهاز فوق، فصاحب الحساب مش بيتقفل بره حسابه بسبب حد تاني.
  const lock = await lockState(u.id);
  if (lock.level) await sleep(Math.min(lock.level, 4) * 400);
  // باسورد ضعيف (سنة الميلاد): مقبول من الشبكة وتيلسكيل بس، مش من الفانل العام.
  // الفحص ده بعد التأكد من الباسورد مش قبله: لو قبلها، أي حد على الفانل يعرف الحساب موجود
  // ولا لأ من شكل الرد (403 للحساب الموجود و401 للمش موجود).
  const weakOnFunnel = u.weak_password_ok && funnel(req);
  if (!checkPass(String(body.password || ''), u.pass)) {
    noteFail(key); noteFail(`acct:${acctKey}`);
    const pairAfter = await notePairFail(u.id, ip);
    await noteLoginFail(u.id, who, ip);
    if (pairAfter.locked) {
      throw new HttpError(429, `باسورد غلط. الجهاز ده اتقفل ${pairAfter.minutes} دقيقة.`);
    }
    throw new HttpError(401, 'الإيميل/الرقم أو الباسورد غلط');
  }
  if (weakOnFunnel) {
    throw new HttpError(403, 'الحساب ده بيدخل من شبكة البيت أو تيلسكيل بس. افتح التطبيق على تيلسكيل وجرب تاني.');
  }
  // التحقق بخطوتين للمالك: الباسورد لوحده مش كفاية، ومفيش جلسة قبل الكود.
  if (u.role === 'owner' && u.totp_on) {
    return { ok: false, need_totp: true, ticket: totpTicket(u.id) };
  }
  await q('DELETE FROM login_locks WHERE user_id=$1', u.id);
  await q('DELETE FROM login_pair_locks WHERE user_id=$1', u.id);
  await q('DELETE FROM login_pair_locks WHERE user_id=$1 AND ip=$2', u.id, String(ip || ''));
  setSession(req, res, u.id);
  return { ok: true, weak: !!u.weak_password_ok };
});

// تكت بين الباسورد والكود: موقّع، عمره ٥ دقايق، ومربوط بالمستخدم. مش جلسة ومابيدخلش البرنامج.
const totpTicket = (uid) => {
  const body = Buffer.from(JSON.stringify({ u: uid, e: Date.now() + 5 * 60e3 })).toString('base64url');
  return body + '.' + sign('totp:' + body);
};
const readTotpTicket = (t) => {
  const [body, sig] = String(t || '').split('.');
  if (!body || !sig) return null;
  const want = sign('totp:' + body);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const j = JSON.parse(Buffer.from(body, 'base64url').toString());
    return j.e > Date.now() ? j.u : null;
  } catch { return null; }
};

route('POST', '/api/login/totp', { auth: false }, async ({ req, res, body, ip }) => {
  const key = `totp:${ip}`;
  throttle(key);
  const uid = readTotpTicket(body.ticket);
  if (!uid) throw new HttpError(400, 'خلص الوقت، ارجع اكتب الباسورد تاني');
  const u = await one('SELECT * FROM users WHERE id=$1', uid);
  if (!u || !u.totp_on || !u.totp_secret) throw new HttpError(400, 'الحساب مش مفعّل عليه التحقق بخطوتين');
  const code = String(body.code || '').replace(/\s/g, '');
  let okStep = null;
  if (code.includes('-') || code.replace(/[^A-Za-z0-9]/g, '').length > 6) {
    // كود استرجاع: بيتستخدم مرة واحدة وبيتعلّم مستعمل
    const h = totp.codeHash(code);
    const row = await one('SELECT id FROM recovery_codes WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL', u.id, h);
    if (row) { await q('UPDATE recovery_codes SET used_at=now() WHERE id=$1', row.id); okStep = -1; }
  } else {
    okStep = totp.verify(u.totp_secret, code, { after: Number(u.totp_step) || 0 });
  }
  if (okStep === null) { noteFail(key); throw new HttpError(401, 'الكود غلط أو خلص وقته. جرّب الكود اللي بعده.'); }
  if (okStep > 0) await q('UPDATE users SET totp_step=$2 WHERE id=$1', u.id, okStep);
  await q('DELETE FROM login_locks WHERE user_id=$1', u.id);
  await q('DELETE FROM login_pair_locks WHERE user_id=$1', u.id);
  setSession(req, res, u.id);
  return { ok: true, used_recovery: okStep === -1, left: await one('SELECT count(*)::int AS n FROM recovery_codes WHERE user_id=$1 AND used_at IS NULL', u.id).then((r) => r.n) };
});

// تفعيل/إلغاء التحقق بخطوتين — للمالك بس، وبالباسورد. السر مابيخرجش لأي حد غير صاحب الحساب،
// والـQR بيتولد على السيرفر (مفيش خدمة برة بتشوف السر).
route('GET', '/api/totp', {}, async ({ user }) => ({ on: !!user.totp_on, owner: user.role === 'owner' }));

route('POST', '/api/totp/start', { owner: true }, async ({ user, body }) => {
  if (!checkPass(String(body.password || ''), user.pass)) throw bad('الباسورد غلط');
  const secret = totp.newSecret();
  await q('UPDATE users SET totp_secret=$2, totp_on=false WHERE id=$1', user.id, secret);
  const uri = totp.otpauth({ secret, account: user.email || user.name });
  return { secret, otpauth: uri, qr: await totp.qrSvg(uri) };
});

route('POST', '/api/totp/enable', { owner: true }, async ({ user, body, ip }) => {
  if (!user.totp_secret) throw bad('ابدأ التفعيل من الأول');
  const s = totp.verify(user.totp_secret, String(body.code || ''), { window: 1, after: Number(user.totp_step) || 0 });
  if (!s) throw bad('الكود مش مظبوط. اتأكد إن ساعة الموبايل مظبوطة وجرب الكود اللي بعده.');
  const codes = totp.recoveryCodes(10);
  await tx(async (t) => {
    await t.q('UPDATE users SET totp_on=true, totp_step=0 WHERE id=$1', user.id);
    await t.q('DELETE FROM recovery_codes WHERE user_id=$1', user.id);
    for (const c of codes) await t.q('INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1,$2)', user.id, totp.codeHash(c));
  });
  await audit(user, 'totp_on', 'التحقق بخطوتين', 'اتفعّل', ip);
  return { ok: true, recovery: codes };
});

route('POST', '/api/totp/disable', { owner: true }, async ({ user, body, ip }) => {
  if (!checkPass(String(body.password || ''), user.pass)) throw bad('الباسورد غلط');
  if (user.totp_on && !totp.verify(user.totp_secret, String(body.code || ''), { window: 1 })) throw bad('اكتب الكود الحالي عشان تلغي');
  await q('UPDATE users SET totp_on=false, totp_secret=NULL, totp_step=0 WHERE id=$1', user.id);
  await q('DELETE FROM recovery_codes WHERE user_id=$1', user.id);
  await audit(user, 'totp_off', 'التحقق بخطوتين', 'اتلغى', ip);
  return { ok: true };
});

// تغيير الباسورد: من الحساب نفسه، وبالباسورد القديم. الباسورد الجديد ٨ حروف على الأقل،
// وبعد التغيير الحساب مابقاش «باسورد ضعيف»، فبقى يدخل من أي مكان.
route('POST', '/api/password', {}, async ({ user, body }) => {
  const old = String(body.old || body.current || '');
  const next = String(body.new || body.password || '');
  if (!checkPass(old, user.pass)) throw bad('الباسورد القديم غلط');
  { const perr = policyError(next, { email: user.email, name: user.name, phone: user.phone }); if (perr) throw bad(perr); }
  if (next === old) throw bad('الباسورد الجديد هو نفسه القديم');
  await q('UPDATE users SET pass=$1, weak_password_ok=false WHERE id=$2', hashPass(next), user.id);
  // الأجهزة التانية بتخرج: باسورد اتغيّر معناه إن أي توكن قديم مابقاش موثوق.
  // البصمات بتتسجّل بسببها قبل المسح، عشان الجهاز يعرف إن ده «باسورد اتغيّر» فيصك توكن جديد
  // بدل ما يقف ساكت زي ما كان بيحصل.
  await q(`INSERT INTO revoked_tokens (token, reason) SELECT token, 'password_changed' FROM device_tokens WHERE user_id=$1
           ON CONFLICT (token) DO UPDATE SET reason=excluded.reason, at=now()`, user.id);
  await q('DELETE FROM device_tokens WHERE user_id=$1', user.id);
  return { ok: true };
});

// الخروج بيلغي توكن الجهاز كمان، وإلا الشل يرجع يدخّل نفس المستخدم بالتوكن المتخزّن بعد الخروج
route('POST', '/api/logout', { auth: false }, async ({ res, body }) => {
  const tok = String((body && body.device_token) || '');
  if (tok) {
    await q(`INSERT INTO revoked_tokens (token, reason) VALUES ($1, 'logout') ON CONFLICT (token) DO UPDATE SET reason='logout', at=now()`, sha256(tok));
    await q('DELETE FROM device_tokens WHERE token=$1', sha256(tok));
  }
  res.setHeader('Set-Cookie', 'mh=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  return { ok: true };
});
// الطريق اللي الطلب جه منه: الفانل العام، تيلسكيل، ولا شبكة البيت. ده اللي بيتعرض في
// «متصل من» — من السيرفر نفسه، مش تخمين من عنوان الصفحة.
const viaOf = (req, ip) => {
  if (fromFunnel(req)) return 'funnel';
  const a = String(ip || '');
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a)) return 'tailnet';   // 100.64.0.0/10
  if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a) || a === '127.0.0.1' || a === '::1') return 'lan';
  return 'other';
};
route('GET', '/api/me', {}, async ({ user, req, ip }) => ({ id: user.id, name: user.name, role: user.role, phone: user.phone || null, weak: !!user.weak_password_ok, via: viaOf(req, ip), members: await all('SELECT id,name,role FROM users WHERE household_id=$1', user.household_id), month: thisMonth() }));

route('POST', '/api/invite', { owner: true }, async ({ user }) => {
  const code = crypto.randomBytes(5).toString('hex').toUpperCase();
  await q('INSERT INTO invites (code,household_id,created_by,expires_at) VALUES ($1,$2,$3, now() + interval \'3 days\')', code, user.household_id, user.id);
  return { code, expires_in_days: 3 };
});

// --- his money (owner only, own rows only) ---
route('GET', '/api/money', {}, async ({ user, query }) => {
  const month = okMonth(query.month) ? query.month : thisMonth();
  const ids = await hhIds(user);
  const accounts = (await all('SELECT * FROM accounts WHERE user_id = ANY($1::int[]) ORDER BY id', ids)).map((a) => ({ id: a.id, name: a.name, kind: a.kind, balance: fromP(a.balance) }));
  const salaries = (await all('SELECT id, amount, to_char(date,\'YYYY-MM-DD\') AS date, account_id FROM salaries WHERE user_id = ANY($1::int[]) AND month=$2 ORDER BY date DESC, id DESC', ids, month)).map((s) => ({ id: s.id, amount: fromP(s.amount), date: s.date, account_id: s.account_id }));
  const expenses = (await all('SELECT id, amount, to_char(date,\'YYYY-MM-DD\') AS date, category, note, account_id FROM expenses WHERE user_id = ANY($1::int[]) AND substr(date::text,1,7)=$2 ORDER BY date DESC, id DESC', ids, month)).map((e) => ({ id: e.id, amount: fromP(e.amount), date: e.date, category: e.category, note: e.note, account_id: e.account_id }));
  const by = { house: 0, car: 0, card: 0, other: 0 };
  for (const e of expenses) by[e.category] += e.amount;
  const cash = accounts.filter((a) => a.kind !== 'card').reduce((s, a) => s + a.balance, 0);
  const owed = accounts.filter((a) => a.kind === 'card').reduce((s, a) => s + a.balance, 0);
  const cleanupRow = await one('SELECT value FROM settings WHERE household_id=$1 AND key=$2', user.household_id, 'money_cleanup_' + MONEY_CUTOFF.replace('-', '_'));
  let cleanup = null; try { cleanup = cleanupRow ? JSON.parse(cleanupRow.value) : null; } catch { cleanup = null; }
  return { month, accounts, salaries, expenses, by_category: by, total_spent: expenses.reduce((s, e) => s + e.amount, 0), salary_total: salaries.reduce((s, x) => s + x.amount, 0), balance_total: cash, card_owed: owed, cleanup };
});
route('POST', '/api/money/cleanup', { owner: true }, async ({ user }) => ({ done: await moneyCleanup(user.household_id) }));
route('POST', '/api/accounts', {}, async ({ user, body }) => {
  const kind = ['bank', 'cash', 'card', 'invest'].includes(body.kind) ? body.kind : null; if (!kind) throw bad('نوع الحساب غلط');
  const bal = toP(body.balance ?? 0); if (bal == null || bal < 0) throw bad('الرصيد مش مظبوط');
  const r = await one('INSERT INTO accounts (user_id,name,kind,balance) VALUES ($1,$2,$3,$4) RETURNING id', user.id, str(body.name, 60), kind, bal);
  return { id: r.id };
});
route('PATCH', '/api/accounts/:id', {}, async ({ user, params, body }) => {
  const a = await myAccount(await hhIds(user), params.id); const bal = toP(body.balance); if (bal == null || bal < 0) throw bad('الرصيد مش مظبوط');
  await q('UPDATE accounts SET balance=$1 WHERE id=$2', bal, a.id); return { ok: true };
});
route('DELETE', '/api/accounts/:id', {}, async ({ user, params }) => {
  const a = await myAccount(await hhIds(user), params.id);
  if (await one('SELECT 1 x FROM expenses WHERE account_id=$1', a.id) || await one('SELECT 1 x FROM salaries WHERE account_id=$1', a.id)) throw bad('الحساب عليه حركات، مينفعش يتمسح');
  await q('DELETE FROM accounts WHERE id=$1', a.id); return { ok: true };
});
route('POST', '/api/salary', { owner: true }, async ({ user, body }) => {
  const a = await myAccount(await hhIds(user), body.account_id); if (a.kind === 'card') throw bad('المرتب مبيدخلش على كريديت كارد');
  const amount = money(body.amount); const date = okDate(body.date) ? body.date : cairo(); const month = okMonth(body.month) ? body.month : date.slice(0, 7);
  return tx(async (t) => {
    const r = await t.one('INSERT INTO salaries (user_id,account_id,month,amount,date) VALUES ($1,$2,$3,$4,$5) RETURNING id', user.id, a.id, month, amount, date);
    await adjust(t, a.id, amount); return { id: r.id };
  });
});
route('DELETE', '/api/salary/:id', { owner: true }, async ({ user, params }) => {
  const s = await one('SELECT * FROM salaries WHERE id=$1 AND user_id=$2', Number(params.id), user.id); if (!s) throw new HttpError(404, 'مش موجود');
  await tx(async (t) => { await t.q('DELETE FROM salaries WHERE id=$1', s.id); await adjust(t, s.account_id, -s.amount); }); return { ok: true };
});
route('POST', '/api/expenses', {}, async ({ user, body }) => {
  const a = await myAccount(await hhIds(user), body.account_id); const category = ['house', 'car', 'card', 'other'].includes(body.category) ? body.category : null; if (!category) throw bad('التصنيف غلط');
  const categoryText = body.category_text ? String(body.category_text).trim().slice(0, 40) : null;
  const amount = money(body.amount); const date = okDate(body.date) ? body.date : cairo();
  return tx(async (t) => {
    const r = await t.one('INSERT INTO expenses (user_id,account_id,amount,date,category,note,category_text) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', user.id, a.id, amount, date, category, String(body.note || '').slice(0, 200), categoryText);
    await adjust(t, a.id, accDelta(a, amount)); return { id: r.id };
  });
});
route('DELETE', '/api/expenses/:id', {}, async ({ user, params }) => {
  const e = await one('SELECT * FROM expenses WHERE id=$1 AND user_id = ANY($2::int[])', Number(params.id), await hhIds(user)); if (!e) throw new HttpError(404, 'مش موجود');
  const a = await one('SELECT * FROM accounts WHERE id=$1', e.account_id);
  await tx(async (t) => { await t.q('DELETE FROM expenses WHERE id=$1', e.id); await adjust(t, a.id, -accDelta(a, e.amount)); }); return { ok: true };
});

// --- shared household (budget, needs, recurring, chat) ---
route('GET', '/api/needs', {}, async ({ user, query }) => {
  const month = okMonth(query.month) ? query.month : thisMonth();
  const hid = user.household_id; await ensureMonth(hid, month, user.id);
  const rows = (await all(NEED_COLS + ' WHERE household_id=$1 AND month=$2 ORDER BY bought, id DESC', hid, month)).map(needOut);
  const byNeed = {};
  for (const f of await visibleFiles(user)) if (f.need_id) byNeed[f.need_id] = (byNeed[f.need_id] || 0) + 1;
  for (const n of rows) n.files = byNeed[n.id] || 0;
  return { summary: await needsSummary(hid, month), needs: rows, people: await userMap(hid),
    recurring: (await all('SELECT id, title, amount, to_char(changed_at,\'YYYY-MM-DD\') AS changed_at FROM recurring WHERE household_id=$1 AND active ORDER BY id', hid)).map((r) => ({ id: r.id, title: r.title, amount: fromP(r.amount), changed_at: r.changed_at })) };
});
route('PUT', '/api/budget', { owner: true }, async ({ user, body }) => {
  const month = okMonth(body.month) ? body.month : thisMonth(); const amount = money(body.amount, { allowZero: true });
  await q('INSERT INTO budgets (household_id,month,amount,date) VALUES ($1,$2,$3,$4) ON CONFLICT (household_id,month) DO UPDATE SET amount=excluded.amount, date=excluded.date',
    user.household_id, month, amount, okDate(body.date) ? body.date : cairo());
  return needsSummary(user.household_id, month);
});
route('POST', '/api/needs', {}, async ({ user, body }) => {
  const month = okMonth(body.month) ? body.month : thisMonth(); const est = body.est === '' || body.est == null ? null : money(body.est);
  const r = await one('INSERT INTO needs (household_id,month,title,est,added_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', user.household_id, month, str(body.title, 120), est, user.id);
  return { id: r.id };
});
route('POST', '/api/small-spend', {}, async ({ user, body }) => {
  const month = thisMonth(); const amount = money(body.amount ?? 10);
  const r = await one('INSERT INTO needs (household_id,month,title,actual,added_by,bought,bought_by,bought_at,small) VALUES ($1,$2,$3,$4,$5,true,$5,$6,true) RETURNING id',
    user.household_id, month, String(body.title || 'مصروف صغير').slice(0, 60), amount, user.id, cairo());
  return { id: r.id };
});
route('PATCH', '/api/needs/:id', {}, async ({ user, params, body }) => {
  const n = await one('SELECT * FROM needs WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id); if (!n) throw new HttpError(404, 'مش موجود');
  if (body.bought === true) { const actual = body.actual != null && body.actual !== '' ? money(body.actual, { allowZero: true }) : n.est; if (actual == null) throw bad('اكتب الثمن الفعلي');
    await q('UPDATE needs SET bought=true, actual=$1, bought_by=$2, bought_at=$3 WHERE id=$4', actual, user.id, cairo(), n.id); }
  else if (body.bought === false) await q('UPDATE needs SET bought=false, actual=NULL, bought_by=NULL, bought_at=NULL WHERE id=$1', n.id);
  else if (body.actual != null && n.bought) await q('UPDATE needs SET actual=$1 WHERE id=$2', money(body.actual, { allowZero: true }), n.id);
  if (body.title) await q('UPDATE needs SET title=$1 WHERE id=$2', str(body.title, 120), n.id);
  if ('est' in body && !n.bought) await q('UPDATE needs SET est=$1 WHERE id=$2', body.est === '' || body.est == null ? null : money(body.est), n.id);
  return { ok: true };
});
route('DELETE', '/api/needs/:id', {}, async ({ user, params }) => {
  const n = await one('SELECT * FROM needs WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id); if (!n) throw new HttpError(404, 'مش موجود');
  await tx(async (t) => { await t.q('UPDATE messages SET need_id=NULL WHERE need_id=$1', n.id); await t.q('DELETE FROM needs WHERE id=$1', n.id); }); return { ok: true };
});
route('POST', '/api/recurring', {}, async ({ user, body }) => {
  const r = await one('INSERT INTO recurring (household_id,title,amount,changed_at) VALUES ($1,$2,$3,$4) RETURNING id', user.household_id, str(body.title, 120), money(body.amount), cairo());
  await ensureMonth(user.household_id, thisMonth(), user.id); return { id: r.id };
});
route('PATCH', '/api/recurring/:id', {}, async ({ user, params, body }) => {
  const r = await one('SELECT * FROM recurring WHERE id=$1 AND household_id=$2 AND active', Number(params.id), user.household_id); if (!r) throw new HttpError(404, 'مش موجود');
  const amount = money(body.amount);
  await tx(async (t) => {
    await t.q('UPDATE recurring SET amount=$1, changed_at=$2 WHERE id=$3', amount, cairo(), r.id);
    // only the current and future months that are not yet bought pick up the new amount; past months keep theirs
    await t.q('UPDATE needs SET est=$1 WHERE recurring_id=$2 AND NOT bought AND month >= $3', amount, r.id, thisMonth());
  });
  return { ok: true };
});
route('DELETE', '/api/recurring/:id', {}, async ({ user, params }) => {
  const r = await one('SELECT * FROM recurring WHERE id=$1 AND household_id=$2 AND active', Number(params.id), user.household_id); if (!r) throw new HttpError(404, 'مش موجود');
  await tx(async (t) => { await t.q('UPDATE recurring SET active=false WHERE id=$1', r.id); await t.q('DELETE FROM needs WHERE recurring_id=$1 AND NOT bought AND month >= $2', r.id, thisMonth()); }); return { ok: true };
});

route('GET', '/api/messages', {}, async ({ user, query }) => {
  const after = Number(query.after || 0); const hid = user.household_id;
  const rows = after
    ? await all('SELECT m.*, n.title need_title FROM messages m LEFT JOIN needs n ON n.id=m.need_id WHERE m.household_id=$1 AND m.id>$2 ORDER BY m.id', hid, after)
    : await all('SELECT * FROM (SELECT m.*, n.title need_title FROM messages m LEFT JOIN needs n ON n.id=m.need_id WHERE m.household_id=$1 ORDER BY m.id DESC LIMIT 100) s ORDER BY id', hid);
  // قراءة الشات مش بتتسجّل هنا: الشات بيسأل كل ٥ ثواني حتى وهو في الخلفية، ولو ده اللي بيسكّت
  // الإشعار يبقى أي رسالة بتوصل وبرنامج البيت في الخلفية مش هتنبّه أبدًا. الشات نفسه بيقول
  // «قريت» لما يكون مفتوح وبيبان (POST /api/messages/read).
  return { messages: rows.map((m) => ({ id: m.id, user_id: m.user_id, body: m.body, kind: m.kind || 'text', ts: m.ts, need_id: m.need_id, need_title: m.need_title })), people: await userMap(hid) };
});
// «قريت لحد هنا»: بينادى من شاشة الشات لما تكون مفتوحة وبيبان — مش من أي سؤال في الخلفية
route('POST', '/api/messages/read', {}, async ({ user, body }) => {
  const id = Number(body.id) || 0;
  if (id > 0) {
    const cur = Number(await pref(user.id, 'chat_seen', 0)) || 0;
    if (id > cur) await setPref(user.id, 'chat_seen', id);
  }
  return { ok: true, seen: Number(await pref(user.id, 'chat_seen', 0)) || 0 };
});
route('POST', '/api/messages', {}, async ({ user, body }) => {
  let needId = null; if (body.need_id) { const n = await one('SELECT id FROM needs WHERE id=$1 AND household_id=$2', Number(body.need_id), user.household_id); needId = n ? n.id : null; }
  const r = await one('INSERT INTO messages (household_id,user_id,need_id,body) VALUES ($1,$2,$3,$4) RETURNING id', user.household_id, user.id, needId, str(body.body, 1000));
  return { id: r.id };
});

// --- الرنة (buzz): «دوسي على الزرار يرن تليفون التاني» ---
// الرنة مش إشعار عادي: الموبايل التاني بيسأل عن رنة مفتوحة، ولما يلاقيها بيرن على قناة صوت
// عالية (الموبايل بيشرح ده في Buzz.java). الصف هنا بيفضل مفتوح لحد ما يتقفل، فلو التليفون
// كان مقفول أو مقطوع، الرنة توصله أول ما يرجع يسأل.
const BUZZ_DEDUPE_SEC = 60;   // كذا دوسة ورا بعض = رنة واحدة، مش إزعاج متواصل
const BUZZ_WAIT_MAX = 45;     // أطول مدة السيرفر بيستنى فيها رنة جديدة في الطلب الواحد
const buzzWaiters = new Set();
function buzzPoke() { for (const w of [...buzzWaiters]) { try { w(); } catch (e) { /* waiter مات */ } } }

/** الرنة المفتوحة اللي مستنية تتقفل عند صاحب الحساب ده (من الطرف التاني) */
async function openBuzz(user) {
  return one(`SELECT b.id, b.created_at, b.message_id, u.name AS who FROM buzzes b JOIN users u ON u.id=b.user_id
    WHERE b.household_id=$1 AND b.user_id<>$2 AND b.acked_at IS NULL ORDER BY b.id DESC LIMIT 1`,
  user.household_id, user.id);
}
// age_seconds بيخلي الموبايل يقرر: رنة جديدة ترن، ورنة قديمة بقت إشعار من غير صوت
const buzzOut = (b) => ({ id: b.id, at: b.created_at, from: b.who || '', message_id: b.message_id,
  age_seconds: Math.max(0, Math.round((Date.now() - new Date(b.created_at).getTime()) / 1000)) });

route('POST', '/api/buzz', {}, async ({ user }) => {
  const hid = user.household_id;
  // منع التكرار: رنة لسه مفتوحة من نفس الشخص في آخر دقيقة = نفس الرنة، مش رنة جديدة
  const dup = await one(`SELECT id FROM buzzes WHERE household_id=$1 AND user_id=$2 AND acked_at IS NULL
    AND created_at > now() - ($3 || ' seconds')::interval ORDER BY id DESC LIMIT 1`, hid, user.id, String(BUZZ_DEDUPE_SEC));
  if (dup) return { id: dup.id, repeat: true };
  // سطر صغير في الشات: مين رن وامتى — الرسالة نفسها مالهاش كلام
  const m = await one(`INSERT INTO messages (household_id,user_id,body,kind) VALUES ($1,$2,$3,'buzz') RETURNING id`, hid, user.id, 'رنة');
  const b = await one('INSERT INTO buzzes (household_id,user_id,message_id) VALUES ($1,$2,$3) RETURNING id, created_at', hid, user.id, m.id);
  buzzPoke();   // اللي مستني على طول (long-poll) يقوم في اللحظة
  return { id: b.id, message_id: m.id, at: b.created_at, repeat: false };
});

// الموبايل بيسأل: فيه رنة مستنية؟ ?wait=30 يخلي السيرفر يستنى بدل ما الموبايل يسأل كل ثانية
route('GET', '/api/buzz/pending', {}, async ({ user, query }) => {
  const after = Number(query.after || 0) || 0;
  const wait = Math.min(BUZZ_WAIT_MAX, Math.max(0, Number(query.wait || 0) || 0));
  const look = async () => { const b = await openBuzz(user); return b && b.id > after ? b : null; };
  let b = await look();
  if (b) return { buzz: buzzOut(b) };
  const until = Date.now() + wait * 1000;
  while (Date.now() < until) {
    await new Promise((done) => {
      let fired = false;
      const fn = () => { if (fired) return; fired = true; buzzWaiters.delete(fn); clearTimeout(t); done(); };
      const t = setTimeout(fn, 2000);
      if (t.unref) t.unref();
      buzzWaiters.add(fn);
    });
    b = await look();
    if (b) return { buzz: buzzOut(b) };
  }
  return { buzz: null };
});

// قفل الرنة: بيتنادى لما الطرف التاني يفتح الشات أو يدوس «إيقاف» في الإشعار
route('POST', '/api/buzz/ack', {}, async ({ user, body }) => {
  const id = Number(body.id || 0) || 0;
  if (id > 0) await q('UPDATE buzzes SET acked_at=now(), acked_by=$3 WHERE id=$1 AND household_id=$2 AND user_id<>$3 AND acked_at IS NULL', id, user.household_id, user.id);
  else await q('UPDATE buzzes SET acked_at=now(), acked_by=$2 WHERE household_id=$1 AND user_id<>$2 AND acked_at IS NULL', user.household_id, user.id);
  buzzPoke();
  return { ok: true };
});


// كروت الرئيسية الزيادة: مواعيد قريبة، الورد، واقتراحات قصيرة كلها من بيانات حقيقية.
async function todayExtras(user) {
  const today = cairo();
  const rows = await all(`SELECT id, kind, title, days, to_char(start_time,'HH24:MI') AS at, place,
      to_char(on_date,'YYYY-MM-DD') AS on_date FROM schedules WHERE household_id=$1 AND active`, user.household_id);
  const weekdays = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];
  const todayKey = weekdays[(new Date(`${today}T12:00:00Z`).getUTCDay() + 1) % 7];
  const nextWeekly = (days) => {
    // أقرب مرة جاية للموعد الأسبوعي: النهارده لو من ضمن أيامه، وإلا أقرب يوم بعده
    const list = Array.isArray(days) ? days : [];
    if (list.includes('daily')) return 0;
    for (let i = 0; i <= 7; i++) {
      const k = weekdays[(weekdays.indexOf(todayKey) + i) % 7];
      if (list.includes(k)) return i;
    }
    return null;
  };
  const upcoming = rows
    .map((r) => {
      const days = r.on_date ? dayDiff(r.on_date, today) : nextWeekly(r.days);
      return { id: r.id, kind: r.kind, title: r.title, at: r.at, place: r.place || '', on_date: r.on_date, days };
    })
    .filter((r) => r.days != null && r.days >= 0 && r.days <= 7 && r.kind !== 'wird')
    .sort((a, b) => a.days - b.days || String(a.at).localeCompare(String(b.at)))
    .slice(0, 3);
  const wirdRow = rows.find((r) => r.kind === 'wird');
  let wird = null;
  if (wirdRow) {
    const tick = await one('SELECT 1 x FROM schedule_logs WHERE schedule_id=$1 AND day=$2::date AND done', wirdRow.id, today);
    wird = { id: wirdRow.id, title: wirdRow.title || 'الورد', at: wirdRow.at, done: !!tick };
  }
  return { upcoming, wird };
}

route('GET', '/api/today', {}, async ({ user }) => {
  const hid = user.household_id; const month = thisMonth(); await ensureMonth(hid, month, user.id);
  // فلوس البيت واحدة للاتنين (ده اللي هو اختاره): الشاشة بتعرض اللي الـAPI بيسلّمه، مش العكس
  const accs = await all('SELECT * FROM accounts WHERE user_id = ANY($1::int[])', await hhIds(user));
  const last = await one('SELECT * FROM messages WHERE household_id=$1 ORDER BY id DESC LIMIT 1', hid);
  // نقطة الشات في الهيدر: اللي وصل من الطرف التاني بعد آخر مرة فتح الشات
  const seenMsg = Number(await pref(user.id, 'chat_seen', 0)) || 0;
  const unread = (await one('SELECT count(*)::int c FROM messages WHERE household_id=$1 AND user_id<>$2 AND id>$3', hid, user.id, seenMsg)).c;
  await ensureSeed(user);
  const habits = await habitData(user, cairo());
  const now = hhmm();
  const prayer = prayerOfDay(now, cairo());
  const pprefs = await prayerPrefs(user.id);
  const out = { month, name: user.name, role: user.role, habits, household: await needsSummary(hid, month),
    prayer: { ...prayer, remind: pprefs.remind, lead: pprefs.lead },
    open_needs: (await one('SELECT count(*)::int c FROM needs WHERE household_id=$1 AND month=$2 AND NOT bought', hid, month)).c,
    bills: await billsSoon(user),
    car: await carSoon(user),
    meals: await mealToday(user),
    recent: (await all(NEED_COLS + ' WHERE household_id=$1 AND bought ORDER BY bought_at DESC, id DESC LIMIT 5', hid)).map(needOut),
    people: await userMap(hid), last_message: last ? { user_id: last.user_id, body: last.body, ts: last.ts } : null, unread,
    ...(await todayExtras(user)) };
  {
    // أرقام البيت للاتنين: نفس اللي شاشة «شهري» بتعرضه ونفس اللي /api/money بيرجّعه
    const ids = await hhIds(user);
    const sal = await one('SELECT COALESCE(SUM(amount),0)::bigint s FROM salaries WHERE user_id = ANY($1::int[]) AND month=$2', ids, month);
    const sp = await one('SELECT COALESCE(SUM(amount),0)::bigint s FROM expenses WHERE user_id = ANY($1::int[]) AND substr(date::text,1,7)=$2', ids, month);
    out.money = { balance_total: fromP(accs.filter((a) => a.kind !== 'card').reduce((s, a) => s + num(a.balance), 0)), card_owed: fromP(accs.filter((a) => a.kind === 'card').reduce((s, a) => s + num(a.balance), 0)),
      salary: fromP(num(sal.s)), spent: fromP(num(sp.s)), accounts: accs.length };
  }
  // اقتراحات قصيرة بالمصري: كل واحدة مبنية على حاجة حقيقية، والأهم الأول، ومفيش اقتراح فاضي
  const sug = [];
  for (const b of out.bills || []) {
    if (b.late) sug.push({ key: `bill:${b.id}`, text: `فاتورة «${b.title}» فات معادها — الحق ادفعها`, href: '#/bills', weight: 100 });
    else if (b.days === 0) sug.push({ key: `bill:${b.id}`, text: `فاتورة «${b.title}» معادها النهارده`, href: '#/bills', weight: 90 });
    else if (b.days === 1) sug.push({ key: `bill:${b.id}`, text: `فاتورة «${b.title}» بكرة`, href: '#/bills', weight: 80 });
  }
  // الاقتراح بيمشي على حاجة مش باينة في «النهارده»: موعد النهارده موجود في القايمة تحت،
  // فمابيتكررش فوق كسطر اقتراح (طلبه ٢٧ ديسمبر). اللي بكرة أو بعده لسه مالوش مكان في القايمة،
  // فبيفضل اقتراح.
  const todayIds = new Set((habits.schedules || []).map((s) => s.id));
  for (const a of out.upcoming || []) {
    if (todayIds.has(a.id)) continue;
    if (a.days === 0) sug.push({ key: `appt:${a.id}`, text: `«${a.title}» النهارده الساعة ${a.at}`, href: '#/appointments', weight: 85 });
    else if (a.days === 1) sug.push({ key: `appt:${a.id}`, text: `«${a.title}» بكرة الساعة ${a.at}`, href: '#/appointments', weight: 75 });
  }
  // الورد ليه كارت لوحده، فمابيتكررش في الاقتراحات
  const cups = Number((habits.coffee && habits.coffee.cups) || 0);
  const limit = Number((habits.coffee && habits.coffee.old_limit) || 0);
  if (limit > 0 && cups > limit) sug.push({ key: 'coffee', text: `عدّيت حد القهوة النهارده (${cups} من ${limit}) — بطّل بقى`, href: '#/habits', weight: 70 });
  if (out.money && out.money.salary > 0) {
    const left = out.money.salary - out.money.spent;
    if (left < out.money.salary * 0.2) sug.push({ key: 'money', text: `فاضل ${Math.round(left).toLocaleString('ar-EG')} جنيه من مرتب الشهر — خد بالك`, href: '#/money', weight: 65 });
  }
  out.upcoming = (out.upcoming || []).map(({ id, title, at, place, on_date, days }) => ({ id, title, at, place, on_date, days }));
  out.suggestions = sug.sort((a, b) => b.weight - a.weight).slice(0, 3).map(({ key, text, href }) => ({ key, text, href }));
  return out;
});

// ---------- phase 2: appointments, wird and memorisation, adhkar, coffee, her private screen ----------
const PLANT_TITLE = 'اسقي الزرع';
const DAY_KEYS = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];
const DAY_AR = { sat: 'السبت', sun: 'الأحد', mon: 'الاتنين', tue: 'الثلاثاء', wed: 'الأربعاء', thu: 'الخميس', fri: 'الجمعة', daily: 'كل يوم' };
const dayKey = (d = new Date()) => new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short' }).format(d).slice(0, 3).toLowerCase();
const clock = (v) => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v || '')); if (!m) throw bad('الوقت لازم يكون زي 08:00'); return `${m[1]}:${m[2]}`; };
const dayList = (v) => {
  const arr = (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  if (arr.includes('daily') || arr.length === 7) return ['daily'];
  const ok = arr.filter((d) => DAY_KEYS.includes(d));
  if (!ok.length) throw bad('اختار يوم واحد على الأقل');
  return [...new Set(ok)];
};
const onDay = (days, day) => days.includes('daily') || days.includes(day);
// موعد بيوم واحد: on_date هي اللي بتحدده، مش أيام الأسبوع
const weekdayKey = (d) => new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short' }).format(new Date(Date.parse(d + 'T12:00:00Z'))).slice(0, 3).toLowerCase();
const scheduleOn = (s, date, dk) => (s.on_date ? String(s.on_date).slice(0, 10) === date : onDay(s.days || [], dk));
// «كل كام يوم»: بيبدأ من اليوم اللي اتعمل فيه وبيرجع كل N يوم بالظبط، مش أيام أسبوع.
const dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
const everyNDue = (r, day) => !!(r.every_days && r.every_from && day && dayDiff(day, r.every_from) >= 0 && dayDiff(day, r.every_from) % r.every_days === 0);
const routineOn = (r, day, dk) => (r.every_days ? everyNDue(r, day) : onDay(r.days, dk));
// كل كام يوم: رقم صحيح من ١ لـ ٣٦٥، وأي حاجة تانية بترجع null (يعني النظام القديم بأيام الأسبوع)
const everyDays = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 365 ? n : null; };
const pref = async (uid, key, def = null) => { const r = await one('SELECT value FROM prefs WHERE user_id=$1 AND key=$2', uid, key); return r ? r.value : def; };
const setPref = (uid, key, value) => q('INSERT INTO prefs (user_id,key,value) VALUES ($1,$2,$3) ON CONFLICT (user_id,key) DO UPDATE SET value=excluded.value', uid, key, String(value));

// the full set lives in lib/adhkar.js; which half of the day it is comes from the sun, not the clock
const solarToday = () => prayerDay(cairo()) || { sunrise: '06:00', maghrib: '18:00', morning: '05:30', evening: '17:30' };
// نصيب اليوم من الذكر بيتبع الوقت: من نص الليل لحد المغرب هو الصباح (لأن الليل اللي فات خلص،
// والمساء لسه بعيد)، وبعد المغرب هو المساء. قبل كده كان الصباح بيبدأ من الشروق، فالساعة 4 الفجر
// كان بيميّن «أذكار المساء» وده مش وقته.
const adhkarPart = () => { const t = solarToday(); const now = hhmm(); return now < t.maghrib ? 'morning' : 'evening'; };

// the household starts with what he told us; every row can be edited or deleted afterwards.
// Household items are seeded once; personal items once per person, so a wife who joins later still gets hers.
async function ensureSeed(user) {
  await q("INSERT INTO prefs (user_id,key,value) VALUES ($1,'coffee_limit','4') ON CONFLICT DO NOTHING", user.id);
  // «اسقي الزرع» كل ٥ أيام، الساعة ٢ بعد الضهر. بيتحط مرة واحدة وخلاص: لو موجود — حتى لو هو قافله
  // أو غيّر وقته — مش بنلمسه ومش بنعمل نسخة تانية منه.
  if (user.role === 'owner' && !(await one('SELECT 1 x FROM routines WHERE user_id=$1 AND title=$2', user.id, PLANT_TITLE))) {
    await q(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time,every_days,every_from)
      VALUES ($1,$2,'other',$3,'كل ٥ أيام','{}'::text[],'14:00',5,$4::date)`, user.household_id, user.id, PLANT_TITLE, cairo());
  }
  if (await pref(user.id, 'seeded_phase2')) return;
  await tx(async (t) => {
    await t.q('SELECT pg_advisory_xact_lock(hashtext($1))', 'seed:' + user.household_id);
    const hid = user.household_id;
    const all7 = '{sat,sun,mon,tue,wed,thu,fri}';
    const hasHouse = await t.one('SELECT 1 x FROM schedules WHERE household_id=$1 LIMIT 1', hid);
    if (!hasHouse) {
      await t.q(`INSERT INTO schedules (household_id,user_id,kind,title,days,start_time,end_time,place) VALUES ($1,NULL,'nursery','حضانة عبدالله',$2::text[],'08:00','13:30','الحضانة')`, hid, all7);
      await t.q(`INSERT INTO schedules (household_id,user_id,kind,title,days,start_time,end_time,place) VALUES ($1,NULL,'training','تمرين أحمد','{wed,sat}'::text[],'18:30','20:00','النادي')`, hid);
    }
    const hasMine = await t.one('SELECT 1 x FROM routines WHERE user_id=$1 LIMIT 1', user.id);
    if (!hasMine && user.role === 'owner') {
      await t.q(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time) VALUES ($1,$2,'wird','الورد','','{sat}'::text[],'19:00')`, hid, user.id);
      await t.q(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time) VALUES ($1,$2,'quran','متابعة حفظ الولاد','','{sat}'::text[],'19:30')`, hid, user.id);
    }
    if (!hasMine && user.role !== 'owner') {
      await t.q(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time) VALUES ($1,$2,'wird','الورد','','{sat}'::text[],'08:00')`, hid, user.id);
      await t.q(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time,private) VALUES ($1,$2,'quran','حفظك','','{sat}'::text[],'09:00',true)`, hid, user.id);
      await t.q(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time,private) VALUES ($1,$2,'medication','الدوا اليومي','','{daily}'::text[],'21:00',true)`, hid, user.id);
    }
    await t.q("INSERT INTO prefs (user_id,key,value) VALUES ($1,'seeded_phase2','1') ON CONFLICT DO NOTHING", user.id);
  });
  // الورد بقى موعد: ورده السبت ٧ مساءً ووردها السبت ٨ صباحاً، وصف الورد القديم بيتقفل عشان مايبنّهش مرتين
  const hasWird = await one("SELECT 1 x FROM schedules WHERE household_id=$1 AND user_id=$2 AND kind='wird' AND active", user.household_id, user.id);
  if (!hasWird) {
    await q("INSERT INTO schedules (household_id,user_id,kind,title,days,start_time) VALUES ($1,$2,'wird',$3,'{sat}'::text[],$4)",
      user.household_id, user.id, user.role === 'owner' ? 'وردي' : 'ورد', user.role === 'owner' ? '19:00' : '08:00');
  }
  await q("UPDATE routines SET active=false WHERE household_id=$1 AND user_id=$2 AND kind='wird' AND active", user.household_id, user.id);
}

const scheduleOut = (r) => ({ id: r.id, user_id: r.user_id, kind: r.kind, title: r.title, days: r.days, start: r.start_time, end: r.end_time, place: r.place, who: r.user_id ? r.who : null, done: !!r.done, on_date: r.on_date || null });
const routineOut = (r, day, dk) => ({ id: r.id, user_id: r.user_id, who: r.who, kind: r.kind, title: r.title, detail: r.detail, days: r.days, at: r.at, private: !!r.private, done: !!r.done, every_days: r.every_days || null, every_from: r.every_from || null, today: routineOn(r, day, dk) });

async function habitData(user, day) {
  const hid = user.household_id; const dk = dayKey();
  const schedules = await all(`SELECT s.*, to_char(s.on_date,'YYYY-MM-DD') AS on_date, to_char(s.start_time,'HH24:MI') AS start_time, to_char(s.end_time,'HH24:MI') AS end_time, u.name AS who,
      (SELECT l.done FROM schedule_logs l WHERE l.schedule_id=s.id AND l.day=$2) AS done
    FROM schedules s LEFT JOIN users u ON u.id=s.user_id WHERE s.household_id=$1 AND s.active ORDER BY s.start_time, s.id`, hid, day);
  const rows = await all(`SELECT r.*, to_char(r.every_from,'YYYY-MM-DD') AS every_from, u.name AS who, to_char(r.at_time,'HH24:MI') AS at,
      (SELECT l.done FROM routine_logs l WHERE l.routine_id=r.id AND l.day=$2) AS done
    FROM routines r JOIN users u ON u.id=r.user_id WHERE r.household_id=$1 AND r.active ORDER BY r.user_id, r.at_time NULLS LAST, r.id`, hid, day);
  const sharing = {};
  const routines = [];
  for (const r of rows) {
    if (r.private && r.user_id !== user.id) {
      if (sharing[r.user_id] === undefined) sharing[r.user_id] = (await pref(r.user_id, 'share_private')) === '1';
      if (!sharing[r.user_id]) continue;
    }
    routines.push(routineOut(r, day, dk));
  }
  const coffee = await one('SELECT cups, drinks, request_cups FROM coffee WHERE user_id=$1 AND day=$2', user.id, day);
  const limit = Number(await pref(user.id, 'coffee_limit', '4'));
  const coffeeData = coffeeOut(coffee);
  return {
    day, day_key: dk, day_name: DAY_AR[dk] || dk,
    schedules: schedules.filter((x) => scheduleOn(x, day, weekdayKey(day))).map(scheduleOut),
    all_schedules: schedules.map(scheduleOut),
    routines, coffee: { ...coffeeData, old_limit: limit },
    adhkar: adhkarPart(), adhkar_total: ADHKAR[adhkarPart()].length, share_private: (await pref(user.id, 'share_private')) === '1',
    people: await userMap(hid), days: DAY_AR,
  };
}

route('GET', '/api/habits', {}, async ({ user, query }) => {
  await ensureSeed(user);
  return habitData(user, okDate(query.day) ? query.day : cairo());
});

route('POST', '/api/schedules', {}, async ({ user, body }) => {
  const kind = ['training', 'nursery', 'other'].includes(body.kind) ? body.kind : 'other';
  // موعد بيوم واحد (امتحان): on_date بدل أيام الأسبوع، وdays بتفضل فاضية
  const onDate = body.on_date ? (okDate(String(body.on_date)) ? String(body.on_date) : bad('التاريخ مش مظبوط')) : null;
  const r = await one(`INSERT INTO schedules (household_id,user_id,kind,title,days,start_time,end_time,place,on_date) VALUES ($1,$2,$3,$4,$5::text[],$6,$7,$8,$9) RETURNING id`,
    user.household_id, body.user_id ? Number(body.user_id) : null, kind, str(body.title, 120), onDate ? [] : dayList(body.days), clock(body.start), body.end ? clock(body.end) : null, String(body.place || '').slice(0, 80), onDate);
  return { id: r.id };
});
route('PATCH', '/api/schedules/:id', {}, async ({ user, params, body }) => {
  const s = await one('SELECT * FROM schedules WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id); if (!s) throw new HttpError(404, 'مش موجود');
  if (body.title) await q('UPDATE schedules SET title=$1 WHERE id=$2', str(body.title, 120), s.id);
  if (body.start) await q('UPDATE schedules SET start_time=$1 WHERE id=$2', clock(body.start), s.id);
  if ('end' in body) await q('UPDATE schedules SET end_time=$1 WHERE id=$2', body.end ? clock(body.end) : null, s.id);
  // أيام فاضية مع on_date = موعد «مرة واحدة»، مش خطأ: بنحفظ الأيام بس لما يكون فيه أيام فعلًا
  if (Array.isArray(body.days) ? body.days.length > 0 : !!body.days) await q('UPDATE schedules SET days=$1::text[] WHERE id=$2', [dayList(body.days), s.id]);
  if ('place' in body) await q('UPDATE schedules SET place=$1 WHERE id=$2', String(body.place || '').slice(0, 80), s.id);
  return { ok: true };
});
route('DELETE', '/api/schedules/:id', {}, async ({ user, params }) => {
  const s = await one('SELECT id FROM schedules WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id); if (!s) throw new HttpError(404, 'مش موجود');
  await q('UPDATE schedules SET active=false WHERE id=$1', s.id); return { ok: true };
});

route('POST', '/api/routines', {}, async ({ user, body }) => {
  const kind = ['wird', 'quran', 'medication', 'other'].includes(body.kind) ? body.kind : 'other';
  // «كل كام يوم» بديل عن أيام الأسبوع: اليوم اللي اتعمل فيه هو البداية، ومنه بيتحسب كل N يوم
  const every = everyDays(body.every_days);
  const r = await one(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time,private,every_days,every_from) VALUES ($1,$2,$3,$4,$5,$6::text[],$7,$8,$9,$10) RETURNING id`,
    user.household_id, user.id, kind, str(body.title, 120), String(body.detail || '').slice(0, 200), every ? [] : dayList(body.days), body.at ? clock(body.at) : null, body.private === true,
    every, every ? cairo() : null);
  return { id: r.id };
});
route('PATCH', '/api/routines/:id', {}, async ({ user, params, body }) => {
  const r = await one(`SELECT *, to_char(every_from,'YYYY-MM-DD') AS every_from FROM routines WHERE id=$1 AND household_id=$2 AND user_id=$3`, Number(params.id), user.household_id, user.id);
  if (!r) throw new HttpError(404, 'مش موجود'); // only the owner may change a routine, shared or not
  if (body.title) await q('UPDATE routines SET title=$1 WHERE id=$2', str(body.title, 120), r.id);
  if ('detail' in body) await q('UPDATE routines SET detail=$1 WHERE id=$2', String(body.detail || '').slice(0, 200), r.id);
  if ('every_days' in body) {
    const every = everyDays(body.every_days);
    await q('UPDATE routines SET every_days=$1, every_from=$2 WHERE id=$3', every, every ? (r.every_from || cairo()) : null, r.id);
  }
  if (body.days && !everyDays(body.every_days)) await q('UPDATE routines SET days=$1::text[] WHERE id=$2', [dayList(body.days), r.id]);
  if ('at' in body) await q('UPDATE routines SET at_time=$1 WHERE id=$2', body.at ? clock(body.at) : null, r.id);
  if ('private' in body) await q('UPDATE routines SET private=$1 WHERE id=$2', body.private === true, r.id);
  return { ok: true };
});
route('DELETE', '/api/routines/:id', {}, async ({ user, params }) => {
  const r = await one('SELECT id FROM routines WHERE id=$1 AND household_id=$2 AND user_id=$3', Number(params.id), user.household_id, user.id); if (!r) throw new HttpError(404, 'مش موجود');
  await q('UPDATE routines SET active=false WHERE id=$1', r.id); return { ok: true };
});
route('POST', '/api/routines/:id/tick', {}, async ({ user, params, body }) => {
  const r = await one('SELECT id FROM routines WHERE id=$1 AND household_id=$2 AND user_id=$3', Number(params.id), user.household_id, user.id); if (!r) throw new HttpError(404, 'مش موجود');
  const day = okDate(body.day) ? body.day : cairo(); const done = body.done !== false;
  if (done) await q('INSERT INTO routine_logs (routine_id,day,done) VALUES ($1,$2,true) ON CONFLICT (routine_id,day) DO UPDATE SET done=true, at=now()', r.id, day);
  else await q('DELETE FROM routine_logs WHERE routine_id=$1 AND day=$2', r.id, day);
  return { ok: true, done };
});

// موعد النهارده زي الورد: علامة إنه اتعمل النهارده. الموعد بتاع البيت (من غير صاحبه) أي حد في البيت يعلّمه،
// والموعد اللي لصاحبه هو اللي يعلّمه
route('POST', '/api/schedules/:id/tick', {}, async ({ user, params, body }) => {
  const sc = await one('SELECT id, user_id FROM schedules WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!sc) throw new HttpError(404, 'مش موجود');
  if (sc.user_id != null && sc.user_id !== user.id) throw new HttpError(403, 'الموعد ده مش بتاعك');
  const day = okDate(body.day) ? body.day : cairo(); const done = body.done !== false;
  if (done) await q('INSERT INTO schedule_logs (schedule_id,day,done) VALUES ($1,$2,true) ON CONFLICT (schedule_id,day) DO UPDATE SET done=true, at=now()', sc.id, day);
  else await q('DELETE FROM schedule_logs WHERE schedule_id=$1 AND day=$2', sc.id, day);
  return { ok: true, done };
});

// ---------- المزامنة: الشل بيحفظ محليًا ويرفع لما النت يرجع ----------
// الصفوف بترجع بشكل واحد للطرفين (مواعيد وتذكيرات)، ووقت آخر تعديل بالمللي ثانية عشان
// المقارنة تبقى حاسمة. المتمسوح بيرجع active=false (علامة، مش اختفاء) عشان الفون يمسحه
// عنده بدل ما يفضل معلّق في قايمته.
const SYNC_STAMP = `to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const syncScheduleRow = (r) => ({ id: r.id, kind: r.kind, title: r.title, detail: '', days: r.days || [],
  at: r.at, on_date: r.on_date || null, every_days: null, every_from: null, place: r.place || '',
  active: r.active, owner_id: r.user_id, updated_at: r.updated_at });
const syncRoutineRow = (r) => ({ id: r.id, kind: r.kind, title: r.title, detail: r.detail || '', days: r.days || [],
  at: r.at, on_date: null, every_days: r.every_days == null ? null : Number(r.every_days), every_from: r.every_from || null,
  place: '', active: r.active, owner_id: r.user_id, updated_at: r.updated_at });
const syncStampOk = (v) => !!v && !Number.isNaN(Date.parse(String(v)));

async function syncPull(user, since) {
  const sinceArg = since ? [since] : [];
  const schedules = await all(`SELECT id, kind, title, days, to_char(start_time,'HH24:MI') AS at,
      to_char(on_date,'YYYY-MM-DD') AS on_date, place, active, user_id, ${SYNC_STAMP} AS updated_at
    FROM schedules WHERE household_id=$1 ${since ? 'AND updated_at > $2::timestamptz' : ''} ORDER BY id`,
    user.household_id, ...sinceArg);
  const routines = await all(`SELECT id, kind, title, detail, days, to_char(at_time,'HH24:MI') AS at,
      every_days, to_char(every_from,'YYYY-MM-DD') AS every_from, active, user_id, ${SYNC_STAMP} AS updated_at
    FROM routines WHERE user_id=$1 ${since ? 'AND updated_at > $2::timestamptz' : ''} ORDER BY id`,
    user.id, ...sinceArg);
  return { now: new Date().toISOString(), schedules: schedules.map(syncScheduleRow), routines: routines.map(syncRoutineRow) };
}

route('GET', '/api/sync', {}, async ({ user, query }) => {
  const since = syncStampOk(query.since) ? new Date(String(query.since)).toISOString() : null;
  return syncPull(user, since);
});

// رفع العمليات اللي اتعملت على الفون. كل عملية ببصمة (op_id) عشان التكرار مايعملش حاجة مرتين،
// وكل واحدة بتقول هي مبنية على أنهي نسخة (base_updated_at): لو السيرفر أحدث، السيرفر يكسب
// والعملية تترجع في conflicts — والفون بيقول لصاحبه إن تعديله اترجع بدل ما يضيع في السكات.
route('POST', '/api/sync', {}, async ({ user, body }) => {
  const ops = Array.isArray(body.ops) ? body.ops.slice(0, 200) : [];
  const applied = [], conflicts = [], mapped = [];
  const conflict = (opId, kind, id, reason) => conflicts.push({ op_id: opId, kind, id: id == null ? null : Number(id), reason });
  for (const op of ops) {
    const opId = String(op.op_id || '').slice(0, 80);
    const kind = op.kind === 'routine' ? 'routine' : op.kind === 'schedule' ? 'schedule' : '';
    const action = ['create', 'update', 'delete'].includes(op.action) ? op.action : '';
    if (!opId || !kind || !action) continue;
    if (await one('SELECT 1 x FROM sync_ops WHERE op_id=$1', opId)) { applied.push(opId); continue; }
    const f = op.fields || {};
    const base = syncStampOk(op.base_updated_at) ? new Date(String(op.base_updated_at)).toISOString() : null;
    let blocked = false;   // اترجعت كتعارض: بتتسجّل عشان ماتتكررش، ومابتتحسبش مطبقة
    try {
      if (kind === 'schedule') {
        if (action === 'create') {
          const onDate = f.on_date && okDate(String(f.on_date)) ? String(f.on_date) : null;
          const r = await one(`INSERT INTO schedules (household_id,user_id,kind,title,days,start_time,end_time,place,on_date)
              VALUES ($1,$2,$3,$4,$5::text[],$6,$7,$8,$9) RETURNING id`,
            user.household_id, f.owner_id ? Number(f.owner_id) : null,
            ['training','nursery','other'].includes(f.kind) ? f.kind : 'other', str(f.title, 120),
            onDate ? [] : dayList(f.days), clock(f.at), f.end ? clock(f.end) : null,
            String(f.place || '').slice(0, 80), onDate);
          if (op.local_id) mapped.push({ local_id: String(op.local_id).slice(0, 80), kind, id: r.id });
        } else {
          const row = await one(`SELECT id, active, ${SYNC_STAMP} AS updated_at FROM schedules WHERE id=$1 AND household_id=$2`, Number(op.id), user.household_id);
          if (!row) { conflict(opId, kind, op.id, 'gone'); blocked = true; }
          else if (!base || Date.parse(row.updated_at) > Date.parse(base)) { conflict(opId, kind, row.id, 'newer'); blocked = true; }
          else if (action === 'delete') await q('UPDATE schedules SET active=false WHERE id=$1', row.id);
          else {
            if (f.title) await q('UPDATE schedules SET title=$1 WHERE id=$2', str(f.title, 120), row.id);
            if (f.at) await q('UPDATE schedules SET start_time=$1 WHERE id=$2', clock(f.at), row.id);
            if ('end' in f) await q('UPDATE schedules SET end_time=$1 WHERE id=$2', f.end ? clock(f.end) : null, row.id);
            if (f.days) await q('UPDATE schedules SET days=$1::text[], on_date=NULL WHERE id=$2', dayList(f.days), row.id);
            if ('place' in f) await q('UPDATE schedules SET place=$1 WHERE id=$2', String(f.place || '').slice(0, 80), row.id);
            if (!row.active) await q('UPDATE schedules SET active=true WHERE id=$1', row.id);
          }
        }
      } else {
        if (action === 'create') {
          const every = everyDays(f.every_days);
          const r = await one(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time,private,every_days,every_from)
              VALUES ($1,$2,$3,$4,$5,$6::text[],$7,$8,$9,$10) RETURNING id`,
            user.household_id, user.id, ['wird','quran','medication','other'].includes(f.kind) ? f.kind : 'other',
            str(f.title, 120), String(f.detail || '').slice(0, 200), every ? [] : dayList(f.days),
            f.at ? clock(f.at) : null, f.private === true, every, every ? cairo() : null);
          if (op.local_id) mapped.push({ local_id: String(op.local_id).slice(0, 80), kind, id: r.id });
        } else {
          const row = await one(`SELECT id, active, ${SYNC_STAMP} AS updated_at FROM routines WHERE id=$1 AND household_id=$2 AND user_id=$3`, Number(op.id), user.household_id, user.id);
          if (!row) { conflict(opId, kind, op.id, 'gone'); blocked = true; }
          else if (!base || Date.parse(row.updated_at) > Date.parse(base)) { conflict(opId, kind, row.id, 'newer'); blocked = true; }
          else if (action === 'delete') await q('UPDATE routines SET active=false WHERE id=$1', row.id);
          else {
            if (f.title) await q('UPDATE routines SET title=$1 WHERE id=$2', str(f.title, 120), row.id);
            if ('detail' in f) await q('UPDATE routines SET detail=$1 WHERE id=$2', String(f.detail || '').slice(0, 200), row.id);
            if (f.at !== undefined) await q('UPDATE routines SET at_time=$1 WHERE id=$2', f.at ? clock(f.at) : null, row.id);
            if ('private' in f) await q('UPDATE routines SET private=$1 WHERE id=$2', f.private === true, row.id);
            if ('every_days' in f) { const every = everyDays(f.every_days); await q('UPDATE routines SET every_days=$1, every_from=$2 WHERE id=$3', every, every ? cairo() : null, row.id); }
            if (f.days && !everyDays(f.every_days)) await q('UPDATE routines SET days=$1::text[] WHERE id=$2', dayList(f.days), row.id);
            if (!row.active) await q('UPDATE routines SET active=true WHERE id=$1', row.id);
          }
        }
      }
      await q('INSERT INTO sync_ops (op_id, household_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', opId, user.household_id);
      if (!blocked) applied.push(opId);
    } catch (e) {
      conflict(opId, kind, op.id, 'error');
      conflicts[conflicts.length - 1].message = String(e && e.message || e).slice(0, 120);
      blocked = true;
    }
  }
  return { applied, conflicts, mapped, ...(await syncPull(user, null)) };
});

// كافايين تقديري لكل كوب — في مكان واحد، وبيتبعت للواجهة من هنا عشان الرقم مايتكررش.
const COFFEE_DRINKS = [
  { key: 'coffee', name: 'قهوة', mg: 60 },
  { key: 'espresso', name: 'اسبريسو', mg: 63 },
  { key: 'macchiato', name: 'ماكياتو', mg: 75 },
  { key: 'nescafe', name: 'نسكافيه بالحليب', mg: 50 },
  { key: 'tea', name: 'شاي', mg: 40 },
];
const CAFFEINE_LIMIT = 400;
const coffeeOut = (row) => {
  const drinks = {};
  for (const d of COFFEE_DRINKS) drinks[d.key] = Math.max(0, Math.min(12, Number((row && row.drinks && row.drinks[d.key]) || 0)));
  // العداد القديم كان بيعدّ «أكواب قهوة» وبس: لو مفيش تفصيل مسجّل، عدّاد الأمس بيتحسب قهوة
  const saved = COFFEE_DRINKS.reduce((t, d) => t + drinks[d.key], 0);
  if (!saved && row && Number(row.cups) > 0) drinks.coffee = Math.min(12, Number(row.cups));
  const cups = COFFEE_DRINKS.reduce((t, d) => t + drinks[d.key], 0);
  const mg = COFFEE_DRINKS.reduce((t, d) => t + drinks[d.key] * d.mg, 0);
  const requestCups = {};
  for (const d of COFFEE_DRINKS) {
    const list = Array.isArray(row && row.request_cups && row.request_cups[d.key]) ? row.request_cups[d.key] : [];
    requestCups[d.key] = list.map(Number).filter((x) => x >= 1 && x <= 4);
  }
  return { drinks, cups, mg, limit: CAFFEINE_LIMIT, left: Math.max(0, CAFFEINE_LIMIT - mg), over: mg > CAFFEINE_LIMIT, menu: COFFEE_DRINKS, request_cups: requestCups };
};

route('POST', '/api/coffee', {}, async ({ user, body }) => {
  const day = okDate(body.day) ? body.day : cairo();
  const delta = body.delta === undefined ? null : Math.trunc(Number(body.delta));
  const cur = await one('SELECT cups FROM coffee WHERE user_id=$1 AND day=$2', user.id, day);
  const before = cur ? cur.cups : 0;
  const cups = Math.max(0, Math.min(30, delta === null ? Number(body.cups || 0) : before + delta));
  await q('INSERT INTO coffee (user_id,day,cups) VALUES ($1,$2,$3) ON CONFLICT (user_id,day) DO UPDATE SET cups=excluded.cups', user.id, day, cups);
  const limit = Number(await pref(user.id, 'coffee_limit', '4'));
  return { day, cups, limit, over: cups >= limit };
});

// «ممكن تعمليلي كوباية»: رسالة في شات البيت بكلامه هو، وبتوصل موبايلها كإشعار،
// وواحدة كل ١٠ دقايق لكل مشروب. الإشعار بيقول نفس نص الرسالة بالظبط.
const COFFEE_ASKS = { coffee: 'ممكن تعمليلي كوباية قهوة؟', tea: 'ممكن تعمليلي كوباية شاي؟' };

route('POST', '/api/coffee/request', {}, async ({ user, body }) => {
  const drink = String(body.drink || '');
  const words = COFFEE_ASKS[drink];
  if (!words) throw bad('الطلب ده مش موجود');
  const last = await one('SELECT at FROM coffee_requests WHERE user_id=$1 AND drink=$2 ORDER BY at DESC LIMIT 1', user.id, drink);
  if (last) {
    const left = 10 * 60e3 - (Date.now() - new Date(last.at).getTime());
    if (left > 0) throw new HttpError(429, `الطلب ده اتبعت خلاص قبل شوية — استنى ${Math.max(1, Math.ceil(left / 60e3))} دقيقة`);
  }
  const r = await one('INSERT INTO coffee_requests (household_id,user_id,drink) VALUES ($1,$2,$3) RETURNING id', user.household_id, user.id, drink);
  const msg = await one('INSERT INTO messages (household_id,user_id,body) VALUES ($1,$2,$3) RETURNING id', user.household_id, user.id, words);
  await q('UPDATE coffee_requests SET message_id=$1 WHERE id=$2', msg.id, r.id);
  const others = await all('SELECT id FROM users WHERE household_id=$1 AND id<>$2', user.household_id, user.id);
  let devices = 0;
  for (const o of others) devices += await pushTo(o.id, messagePayload(user.name, words));
  return { ok: true, id: r.id, told: others.length, devices };
});

// كوباية من نوع معين: بتولّع، وبتدوس تاني بتطفي. cups بيتحسب مجموع الأنواع.
route('POST', '/api/coffee/drink', {}, async ({ user, body }) => {
  const day = okDate(body.day) ? body.day : cairo();
  const key = String(body.drink || '');
  if (!COFFEE_DRINKS.some((d) => d.key === key)) throw bad('المشروب مش معروف');
  const row = await one('SELECT cups, drinks, request_cups FROM coffee WHERE user_id=$1 AND day=$2', user.id, day);
  const cur = coffeeOut(row);
  const next = Math.max(0, Math.min(12, cur.drinks[key] + (body.set != null ? Number(body.set) - cur.drinks[key] : (body.delta === -1 ? -1 : 1))));
  const drinks = { ...cur.drinks, [key]: next };
  const requestCups = { ...cur.request_cups };
  // أول كوباية بتولّع بعد طلب = هي اللي عملتها. الطلب الواحد بيتحسب مرة واحدة، والكوباية بتتعلم.
  if (next > cur.drinks[key]) {
    const pending = await one(`SELECT id FROM coffee_requests WHERE user_id=$1 AND drink=$2 AND made_at IS NULL
        AND at > now() - interval '3 hours' ORDER BY at DESC LIMIT 1`, user.id, key);
    if (pending) {
      await q('UPDATE coffee_requests SET made_at=now() WHERE id=$1', pending.id);
      requestCups[key] = [...new Set([...(requestCups[key] || []), next])].filter((x) => x <= 4).sort();
    }
  }
  const cups = COFFEE_DRINKS.reduce((t, d) => t + drinks[d.key], 0);
  await q(`INSERT INTO coffee (user_id,day,cups,drinks,request_cups) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb)
           ON CONFLICT (user_id,day) DO UPDATE SET cups=excluded.cups, drinks=excluded.drinks, request_cups=excluded.request_cups`,
    user.id, day, cups, JSON.stringify(drinks), JSON.stringify(requestCups));
  return { day, ...coffeeOut({ drinks, request_cups: requestCups }) };
});
route('PUT', '/api/prefs', {}, async ({ user, body }) => {
  const key = String(body.key || '');
  if (key === 'coffee_limit') { const n = Number(body.value); if (!Number.isInteger(n) || n < 1 || n > 20) throw bad('الحد لازم يكون من ١ لـ ٢٠'); await setPref(user.id, key, n); return { key, value: n }; }
  if (key === 'share_private') { const v = body.value === true || body.value === '1' || body.value === 'true'; await setPref(user.id, key, v ? '1' : '0'); return { key, value: v }; }
  if (key === 'prayer_remind') { const v = body.value === true || body.value === '1' || body.value === 'true'; await setPref(user.id, key, v ? '1' : '0'); return { key, value: v }; }
  if (key === 'meal_remind') {
    const v = String(body.value || '').trim();
    if (v === '') { await setPref(user.id, key, ''); return { key, value: '' }; }
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v);
    if (!m) throw bad('وقت تنبيه الأكل لازم يكون زي 13:00، أو فاضي عشان تقفله');
    await setPref(user.id, key, v);
    return { key, value: v };
  }
  if (key === 'prayer_lead') { const n = Math.trunc(Number(body.value)); if (!Number.isFinite(n) || n < 0 || n > 30) throw bad('التنبيه قبل الصلاة بدقايق؟ من ٠ لـ ٣٠'); await setPref(user.id, key, n); return { key, value: n }; }
  throw bad('مفتاح مش معروف');
});

// ---------- مواقيت الصلاة: محسوبة هنا لإسكندرية، والتنبيه على كل صلاة اختياري ----------
// المحساب من lib/prayer.js (طريقة الهيئة المصرية)، فمافيش أي طلب لموقع بره ولا حاجة لإنترنت.
const prayerPrefs = async (uid) => ({ remind: (await pref(uid, 'prayer_remind', '0')) === '1', lead: Number(await pref(uid, 'prayer_lead', '0')) || 0 });

// الوقت من مصدر واحد: التطبيق بياخده من هنا ويحسب عليه الساعة، عشان ساعة الموبايل
// لو غلط أو منطقتها غلط، المعروض يفضل توقيت القاهرة الصح.
route('GET', '/api/time', { auth: false }, () => {
  const now = new Date();
  return {
    utc: now.toISOString(),
    zone: 'Africa/Cairo',
    local: hhmm(now),
    date: cairo(now),
    offset_min: (() => { const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).reduce((a, p) => ({ ...a, [p.type]: p.value }), {}); return Math.round((Date.UTC(+f.year, +f.month - 1, +f.day, +f.hour, +f.minute) - now.getTime()) / 60000); })(),
  };
});

route('GET', '/api/prayer', {}, async ({ user, query }) => {
  const now = hhmm();
  const day = prayerOfDay(now, okDate(query.day) ? query.day : cairo());
  const p = await prayerPrefs(user.id);
  return { ...day, remind: p.remind, lead: p.lead, method: 'الهيئة المصرية العامة للمساحة', city: 'إسكندرية' };
});

// ---------- شريط «دلوقتي»: حرارة وأخبار ودولار ودهب، بتتسحب على السيرفر كل ساعة ----------
// الموبايل بيقرا من هنا بس. القيمة اللي مصدرها وقع بتفضل معروضة بوقتها، واللي ما اتسحبتش
// ولا مرة بتطلع «مش متاح» من غير رقم. مفيش مفتاح ولا حساب في أي مصدر من دول.
const LIVE_EVERY_MS = 60 * 60e3;      // كل ساعة
const LIVE_OFF = process.env.LIVE_INTERVAL_MINUTES === '0';   // الاختبارات: من غير أي طلب لبره
const LIVE_STALE_MIN = 75;            // أقدم من كده معناها إن آخر سحب فشل

// المصدر اللي فشل بيتجرّب تاني بعد ٢ و٥ و١٠ دقايق بدل ما يستنى الساعة الجاية،
// والمصادر الناجحة مابتتلمسش. اللي بينجح بيرجّع عدّاده صفر.
const LIVE_RETRY_MIN = [2, 5, 10];
// الدهب بيفصل كتير وبيتغيّر كل دقيقة عند المصدر، فبنجرّبه تاني أسرع (كل دقيقة أول دقيقتين)
// بدل ما الكارت يفضل محسوب نص ساعة. العدد محدود فمفيش حمل زيادة على السيرفر أو على المصدر.
const LIVE_RETRY_FAST = { gold: [1, 1, 2, 2, 5, 10] };
const retryPlan = (key) => LIVE_RETRY_FAST[key] || LIVE_RETRY_MIN;
const liveRetry = new Map();   // key -> { n, timer }

async function liveRefresh(only) {
  const got = await fetchLive(only);
  for (const key of LIVE_KEYS) {
    const r = got[key];
    if (r.ok) {
      // الدهب المحسوب من الأونصة (الفيد المحلي واقع): بنحفظ معاه آخر سعر محل معروف،
      // عشان «دولار الصاغة» يفضل يتحسب من سعر المحل بتاريخه بدل ما يبقى «غير متاح».
      if (key === 'gold' && r.body && r.body.computed) {
        const prev = (await all(`SELECT body FROM live_cache WHERE key = 'gold'`))[0];
        const b = prev && prev.body;
        if (b && !b.computed && (b.source === 'shop' || b.sagha_usd != null)) {
          r.body.shop_last = {
            sagha_usd: b.sagha_usd ?? null,
            gram21_ask: b.gram21_ask ?? null, gram21_bid: b.gram21_bid ?? null,
            gram24_ask: b.gram24_ask ?? null, gram24_bid: b.gram24_bid ?? null,
            pound_ask: b.pound_ask ?? null, pound_bid: b.pound_bid ?? null,
            checked_at: b.checked_at || b.at || '',
            shop_factor: b.shop_factor ?? null,
          };
        }
      }
      await q(`INSERT INTO live_cache (key, body, fetched_at, ok, error) VALUES ($1,$2::jsonb, now(), true, NULL)
      ON CONFLICT (key) DO UPDATE SET body=excluded.body, fetched_at=now(), ok=true, error=NULL`, key, JSON.stringify(r.body));
    }
    // فشل: بنسجّل الخطأ بس، والقيمة القديمة ووقتها بيفضلوا زي ما هما
    else await q(`INSERT INTO live_cache (key, body, fetched_at, ok, error) VALUES ($1, NULL, NULL, false, $2)
      ON CONFLICT (key) DO UPDATE SET ok=false, error=excluded.error`, key, r.error);
    // جدولة المحاولة الجاية: نجاح = تصفير، فشل = ٢ ثم ٥ ثم ١٠ دقايق وبعدها استسلام للساعة الجاية
    const st = liveRetry.get(key) || { n: 0, timer: null };
    if (r.ok) { if (st.timer) clearTimeout(st.timer); liveRetry.delete(key); continue; }
    const plan = retryPlan(key);
    if (st.n >= plan.length) continue;
    const wait = plan[st.n] * 60e3;
    if (st.timer) clearTimeout(st.timer);
    st.n += 1;
    st.timer = setTimeout(() => { liveRefresh([key]).catch((e) => console.error('live retry failed:', e.message)); }, wait);
    if (st.timer.unref) st.timer.unref();
    liveRetry.set(key, st);
  }
  return got;
}

const LIVE_NUMBERS = ['weather', 'fx', 'bank', 'gold'];
const NEWS_KEYS = NEWS_TOPICS.map((t) => 'news:' + t.key);

async function liveRows() {
  return all(`SELECT key, body, ok, error, to_char(fetched_at, 'YYYY-MM-DD"T"HH24:MI:SSOF') AS at,
    EXTRACT(EPOCH FROM (now() - fetched_at))/60 AS age FROM live_cache`);
}
const ageOf = (row) => (row && row.age != null ? Math.max(0, Math.round(Number(row.age))) : null);

// الأخبار: قسم لكل موضوع، وكل قسم بيقول مصدره ووقت النشرة. القسم اللي مصدره وقع
// بيفضل يعرض آخر أخبار عنده بوقتها، واللي ما اتسحبش ولا مرة بيقول إنه مش متاح.
async function newsData() {
  const byKey = new Map((await liveRows()).map((r) => [r.key, r]));
  const sections = NEWS_TOPICS.map((t) => {
    const row = byKey.get('news:' + t.key);
    const body = row && row.body ? row.body : null;
    const age = ageOf(row);
    return {
      key: t.key, title: t.title, feed: newsUrl(t.q),
      items: body && body.items ? body.items : [],
      ok: !!body, age_minutes: age, stale: age == null || age > LIVE_STALE_MIN,
      error: body ? null : (row ? row.error : 'لسه ما اتسحبتش'),
    };
  });
  const all = sections.flatMap((sec) => sec.items.map((i) => ({ ...i, section: sec.title })));
  all.sort((a, b) => String(b.published).localeCompare(String(a.published)));
  return { sections, newest: all[0] || null, every_minutes: Math.round(LIVE_EVERY_MS / 60000), stale_after_minutes: LIVE_STALE_MIN };
}
route('GET', '/api/news', {}, async () => {
  const data = await newsData();
  if (!LIVE_OFF && data.sections.some((s) => s.stale)) liveRefresh().catch((e) => console.error('live refresh failed:', e.message));
  return data;
});

async function liveData() {
  const rows = await liveRows();
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const items = LIVE_NUMBERS.map((key) => {
    const src = LIVE_SOURCES[key];
    const row = byKey.get(key);
    const hasValue = !!(row && row.body);
    const age = row && row.age != null ? Math.max(0, Math.round(Number(row.age))) : null;
    return {
      key, title: src.title, source: src.source, note: src.note || '',
      value: hasValue ? row.body.value : null,
      unit: hasValue ? row.body.unit || '' : '',
      text: hasValue ? row.body.text || '' : '',
      items: hasValue ? row.body.items || null : null,
      feed: hasValue ? row.body.feed || null : null,
      // أرقام إضافية زي جرامات الدهب: بتتبعت زي ما اتسحبت، من غير أي حساب في المتصفح
      extra: hasValue ? Object.fromEntries(Object.entries(row.body).filter(([k]) => !['items', 'feed', 'text', 'unit', 'value'].includes(k))) : null,
      at: hasValue ? row.at : null,
      age_minutes: age,
      stale: age == null || age > LIVE_STALE_MIN,
      ok: hasValue,
      error: hasValue ? null : (row ? row.error : 'لسه ما اتسحبتش'),
    };
  });
  // آخر خبر من أي موضوع، لاختصار الأخبار اللي في الرئيسية
  const news = await newsData();
  const top = news.newest;
  return { items, top_news: top ? { title: top.title, publisher: top.publisher, published: top.published, section: top.section, age_minutes: news.sections.find((s) => s.title === top.section)?.age_minutes ?? null } : null,
    sections: news.sections.length,
    every_minutes: Math.round(LIVE_EVERY_MS / 60000), stale_after_minutes: LIVE_STALE_MIN };
}
route('GET', '/api/live', {}, async ({ user }) => {
  const data = await liveData();
  // أول ما البرنامج يقوم أو لو الشريط فاضي: سحب في الخلفية، والرد باللي موجود دلوقتي
  if (!LIVE_OFF && data.items.some((i) => i.stale)) liveRefresh().catch((e) => console.error('live refresh failed:', e.message));
  return data;
});

// السيرفر اللي البرنامج شغال عليه: الأرقام بتيجي من الـ webhook بتاع بوت n8n (deploy/n8n)،
// والبرنامج بيقرا الرد بس — مفيش صلاحيات على الهوست ولا docker socket. للمالك وحده.
// حالة التحديث الأوتوماتيكي: ملف صغير بيكتبه deploy/autodeploy.sh على الهوست، ومتوصّل بالحاوية
// قراءة بس (./deploy-state:/data/deploy:ro). مفيش ملف = التايمر مش متثبت، والشاشة بتقول كده.
const DEPLOY_STATUS = process.env.MH_DEPLOY_STATUS || '/data/deploy/status.json';
async function deployState() {
  try {
    const raw = await fsp.readFile(DEPLOY_STATUS, 'utf8');
    const d = JSON.parse(raw);
    return {
      known: true,
      ok: !!d.ok,
      at: d.at || '',
      sha: d.sha || BUILD_SHA,
      remote: d.remote || '',
      note: d.note || '',
      branch: d.branch || 'main',
    };
  } catch {
    return { known: false, sha: BUILD_SHA };
  }
}

// مسارات تطبيق الموبايل اتشالت لـ lib/routes/app.js (الرابط والسلوك زي ما هما)
const { apkState } = appRoutes({ route, HttpError, BUILD_SHA, rootDir: __dirname });

route('GET', '/api/server', { owner: true }, async () => ({ ...(await monitor.serverStatus()), deploy: await deployState(), apk: await apkState(), build_sha: BUILD_SHA }));

// ---------- التقارير: شهر أو مدى، إجماليات وتصنيفات ومقارنة، وتصدير xlsx/csv ----------
// الخصوصية زي شاشة «شهري» بالظبط: المالك بيشوف مصروفات البيت كله، والعضو بيشوف مصروفاته هو،
// والمرتبات لصاحبها بس. والاحتياجات والفواتير بتاعة البيت للكل.
const CAT_DEFAULTS = ['البيت', 'العربية', 'الكريديت كارد', 'فواتير', 'أكل', 'مدرسة', 'تاني'];
const LEGACY_CAT = { house: 'البيت', car: 'العربية', card: 'الكريديت كارد', other: 'تاني' };
const catLabel = (e) => (e.category_text || LEGACY_CAT[e.category] || e.category || 'تاني');

async function ensureCategories(hid) {
  const c = await one('SELECT count(*)::int n FROM expense_categories WHERE household_id=$1', hid);
  if (!c.n) {
    let i = 0;
    for (const name of CAT_DEFAULTS) {
      await q('INSERT INTO expense_categories (household_id,name,position) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', hid, name, i);
      i += 1;
    }
  }
  return all('SELECT id, name, position, active FROM expense_categories WHERE household_id=$1 AND active ORDER BY position, id', hid);
}

route('GET', '/api/report-categories', {}, async ({ user }) => ({ categories: await ensureCategories(user.household_id) }));
route('POST', '/api/report-categories', {}, async ({ user, body }) => {
  const name = String(body.name || '').trim().slice(0, 40);
  if (!name) throw bad('اسم التصنيف لازم يكون مكتوب');
  const max = await one('SELECT COALESCE(max(position),0)+1 AS p FROM expense_categories WHERE household_id=$1', user.household_id);
  const r = await one('INSERT INTO expense_categories (household_id,name,position) VALUES ($1,$2,$3) ON CONFLICT (household_id,name) DO UPDATE SET active=true RETURNING id', user.household_id, name, num(max.p));
  return { id: r.id };
});
route('DELETE', '/api/report-categories/:id', {}, async ({ user, params }) => {
  await q('UPDATE expense_categories SET active=false WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  return { ok: true };
});

// المدى: من شهر لشهر، أو تواريخ. الافتراضي الشهر الحالي.
function reportRange(query) {
  const month = okMonth(query.month) ? query.month : null;
  if (month) {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}`, month };
  }
  const from = okDate(query.from) ? query.from : `${thisMonth()}-01`;
  const to = okDate(query.to) ? query.to : cairo();
  if (from > to) throw bad('تاريخ البداية بعد النهاية');
  return { from, to, month: null };
}

// تقرير العربية للفترة: قرايات العداد، الكيلومترات، البنزين والفلوس، الاستهلاك، التكلفة لكل كيلو،
// والصيانة اللي اتعملت في الفترة بفلوسها. كل حاجة من سجلاته هو، مفيش أرقام مخترعة: لو مفيش
// قراية في الأول أو الآخر، الكيلومترات بتطلع null بدل صفر.
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const nfMoney = (n) => (n == null ? 'مفيش' : nf.format(n));
const arDate = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${AR_MONTHS[m - 1]} ${y}`;
};
async function carReport(user, range) {
  const cars = [];
  for (const v of await vehiclesFor(user)) {
    const rows = await all(`SELECT to_char(day,'YYYY-MM-DD') AS day, km FROM odometer_log
      WHERE vehicle_id=$1 AND day BETWEEN $2::date AND $3::date ORDER BY day, id`, v.id, range.from, range.to);
    const before = await one(`SELECT km FROM odometer_log WHERE vehicle_id=$1 AND day < $2::date ORDER BY day DESC, id DESC LIMIT 1`, v.id, range.from);
    const startKm = before ? Number(before.km) : (rows.length ? Number(rows[0].km) : null);
    // آخر قراية = أعلى قراية في الفترة، مش «آخر صف بالتاريخ»: صف اليوم اللي بيتكتب مع إنشاء العربية
    // ممكن يفضل بقيمته القديمة لو القرايات اللي بعده مسجّلة بتاريخ فات. العداد مابيرجعش لورا أصلًا.
    const endKm = rows.length ? Math.max(...rows.map((r) => Number(r.km))) : (before ? Number(before.km) : null);
    const odoDriven = startKm != null && endKm != null && endKm >= startKm ? endKm - startKm : null;
    // المتتبع: استيرادات فترةها جوه المدى المطلوب بالكامل (عشان ما ناخدش جزء من مسافة فترة)
    const imports = await all(`SELECT to_char(from_day,'YYYY-MM-DD') AS from_day, to_char(to_day,'YYYY-MM-DD') AS to_day, km::float8 AS km, file_name
      FROM gps_imports WHERE vehicle_id=$1 AND from_day >= $2::date AND to_day <= $3::date ORDER BY from_day`, v.id, range.from, range.to);
    const gpsKm = Math.round(imports.reduce((a, x) => a + Number(x.km), 0) * 1000) / 1000;
    // مصدر واحد لكل يوم: العداد لو عنده قرايات، وإلا المتتبع. لو الاتنين موجودين بنقول كده ومابنجمعش
    const driven = odoDriven != null && odoDriven > 0 ? odoDriven : (gpsKm > 0 ? gpsKm : odoDriven);
    const kmSource = odoDriven != null && odoDriven > 0 && gpsKm > 0 ? 'both' : (odoDriven != null && odoDriven > 0 ? 'odometer' : (gpsKm > 0 ? 'gps' : null));

    const fuel = await all(`SELECT to_char(day,'YYYY-MM-DD') AS day, litres, cost, km, is_full AS full
      FROM fuel_log WHERE vehicle_id=$1 AND day BETWEEN $2::date AND $3::date ORDER BY day, id`, v.id, range.from, range.to);
    const litres = Math.round(fuel.reduce((a, f) => a + Number(f.litres), 0) * 100) / 100;
    const fuelCost = Math.round(fuel.reduce((a, f) => a + num(f.cost), 0) / 100 * 100) / 100;

    const services = await all(`SELECT to_char(l.day,'YYYY-MM-DD') AS day, l.title, l.km, l.cost
      FROM vehicle_service_log l JOIN vehicles vv ON vv.id = l.vehicle_id
      WHERE l.vehicle_id=$1 AND l.day BETWEEN $2::date AND $3::date ORDER BY l.day, l.id`, v.id, range.from, range.to);
    const logged = new Set(services.map((x) => x.title));
    for (const it of await all(`SELECT title, kind, to_char(last_date,'YYYY-MM-DD') AS day, last_km AS km FROM vehicle_items
      WHERE vehicle_id=$1 AND last_date BETWEEN $2::date AND $3::date ORDER BY last_date`, v.id, range.from, range.to)) {
      const title = it.title || it.kind;
      if (logged.has(title)) continue;
      services.push({ day: it.day, title, km: it.km, cost: 0 });
    }
    const serviceCost = Math.round(services.reduce((a, x) => a + num(x.cost), 0) / 100 * 100) / 100;

    // الاستهلاك بطريقة التعبئة الفل: أول تعبئة فل لآخر تعبئة فل جوه الفترة، واللترات اللي بينهم
    let perLitre = null;
    const fulls = fuel.map((f, i) => (f.full ? i : -1)).filter((i) => i >= 0);
    if (fulls.length >= 2) {
      const a = fuel[fulls[0]], b = fuel[fulls[fulls.length - 1]];
      const dist = Number(b.km) - Number(a.km);
      const mid = fuel.slice(fulls[0] + 1, fulls[fulls.length - 1] + 1).reduce((x, f) => x + Number(f.litres), 0);
      if (dist > 0 && mid > 0) perLitre = Math.round((dist / mid) * 100) / 100;
    }
    if (perLitre == null && driven > 0 && litres > 0) perLitre = Math.round((driven / litres) * 100) / 100;
    const costPerKm = driven > 0 ? Math.round(((fuelCost + serviceCost) / driven) * 100) / 100 : null;

    cars.push({
      id: v.id, name: v.name, plate: v.plate,
      readings: rows.map((r) => ({ day: r.day, km: Number(r.km) })),
      start_km: startKm, end_km: endKm, km_driven: driven,
      odometer_km: odoDriven, gps_km: gpsKm, km_source: kmSource,
      gps_imports: imports.map((x) => ({ from_day: x.from_day, to_day: x.to_day, km: Number(x.km), file_name: x.file_name })),
      litres, fuel_cost: fuelCost, fills: fuel.length,
      km_per_litre: perLitre, cost_per_km: costPerKm,
      services: services.map((x) => ({ day: x.day, title: x.title, km: x.km == null ? null : Number(x.km), cost: fromP(num(x.cost)) })),
      service_cost: serviceCost,
    });
  }
  return cars;
}

async function reportData(user, range) {
  const ids = await hhIds(user);
  const cats = await ensureCategories(user.household_id);
  const expenses = await all(`SELECT e.id, e.user_id, e.amount, to_char(e.date,'YYYY-MM-DD') AS date, e.category, e.category_text, e.note, u.name AS who
    FROM expenses e JOIN users u ON u.id = e.user_id
    WHERE e.user_id = ANY($1::int[]) AND e.date BETWEEN $2::date AND $3::date ORDER BY e.date DESC, e.id DESC`, ids, range.from, range.to);
  const byCat = {};
  const byPerson = {};
  const byMonth = {};
  for (const e of expenses) {
    const label = catLabel(e);
    const amount = fromP(e.amount);
    byCat[label] = Math.round(((byCat[label] || 0) + amount) * 100) / 100;
    byPerson[e.who] = Math.round(((byPerson[e.who] || 0) + amount) * 100) / 100;
    const m = e.date.slice(0, 7);
    byMonth[m] = Math.round(((byMonth[m] || 0) + amount) * 100) / 100;
  }
  const total = Math.round(expenses.reduce((s2, e) => s2 + fromP(e.amount), 0) * 100) / 100;
  // الفواتير في المدى: المتوقع والمدفوع (اللي هو شايفه بس)
  const bills = [];
  let expected = 0, paid = 0;
  const months = [];
  for (let m = range.from.slice(0, 7); m <= range.to.slice(0, 7); m = shiftMonth(m, 1)) months.push(m);
  for (const b of await billsFor(user)) {
    for (const period of months) {
      if (!billApplies(b, period)) continue;
      const p = await one('SELECT amount FROM bill_payments WHERE bill_id=$1 AND period=$2', b.id, period);
      const exp = b.expected == null ? 0 : fromP(b.expected);
      expected += exp;
      if (p) paid += fromP(p.amount);
      bills.push({ title: b.title, period, expected: exp, paid: p ? fromP(p.amount) : null });
    }
  }
  // الاحتياجات اللي اتشترت في المدى (حاجات البيت المشتركة)
  const needs = await all(`SELECT n.title, n.actual, to_char(n.bought_at,'YYYY-MM-DD') AS day, u.name AS who
    FROM needs n LEFT JOIN users u ON u.id = n.bought_by
    WHERE n.household_id=$1 AND n.bought AND n.bought_at::date BETWEEN $2::date AND $3::date ORDER BY n.bought_at DESC`, user.household_id, range.from, range.to);
  // المرتبات: بتاعته هو بس
  const salaries = await all(`SELECT to_char(date,'YYYY-MM-DD') AS date, amount FROM salaries WHERE user_id=$1 AND date BETWEEN $2::date AND $3::date ORDER BY date`, user.id, range.from, range.to);
  return {
    range, categories: cats.map((c) => c.name),
    total, count: expenses.length,
    by_category: Object.entries(byCat).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount),
    by_person: Object.entries(byPerson).map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount),
    by_month: Object.entries(byMonth).map(([month, amount]) => ({ month, amount })).sort((a, b) => a.month.localeCompare(b.month)),
    top: expenses.slice(0, 10).map((e) => ({ date: e.date, who: e.who, amount: fromP(e.amount), category: catLabel(e), note: e.note })),
    bills: { expected: Math.round(expected * 100) / 100, paid: Math.round(paid * 100) / 100, items: bills },
    needs: needs.map((n) => ({ title: n.title, amount: n.actual == null ? null : fromP(n.actual), who: n.who, day: n.day })),
    salary_total: Math.round(salaries.reduce((s2, x) => s2 + fromP(x.amount), 0) * 100) / 100,
    expenses: expenses.map((e) => ({ date: e.date, who: e.who, amount: fromP(e.amount), category: catLabel(e), note: e.note })),
    car: await carReport(user, range),
  };
}

route('GET', '/api/reports', {}, async ({ user, query }) => {
  const range = reportRange(query);
  const d = await reportData(user, range);
  // مقارنة بالشهر اللي قبله (لو المدى شهر واحد): نفس المدة اللي قبله
  let previous = null;
  if (range.month) {
    const prevMonth = shiftMonth(range.month, -1);
    const prev = await reportData(user, reportRange({ month: prevMonth }));
    previous = { month: prevMonth, total: prev.total, by_category: prev.by_category };
  }
  return { ...d, previous };
});

// التصدير: نفس الأرقام اللي في الشاشة، في شيتس. الترتيب: ملخص، بالتصنيف، أعلى المصروفات، الفواتير، لكل واحد.
// ورقة العربية في الإكسل: نفس أرقام الشاشة والـPDF
function carSheetRows(c, H, N) {
  const rows = [
    [H('العربية'), c.name], [H('النمرة'), c.plate || ''],
    [H('من'), c.readings.length ? c.readings[0].day : ''], [H('لـ'), c.readings.length ? c.readings[c.readings.length - 1].day : ''],
    [H('عداد أول الفترة'), c.start_km == null ? '' : N(c.start_km)],
    [H('عداد آخر الفترة'), c.end_km == null ? '' : N(c.end_km)],
    [H('الكيلومترات'), c.km_driven == null ? '' : N(c.km_driven)],
    [H('بنزين (لتر)'), N(c.litres)], [H('تكلفة البنزين'), N(c.fuel_cost)],
    [H('كم لكل لتر'), c.km_per_litre == null ? '' : N(c.km_per_litre)],
    [H('تكلفة الكيلو'), c.cost_per_km == null ? '' : N(c.cost_per_km)],
    [H('تكلفة الصيانة'), N(c.service_cost)], [],
    [H('قرايات العداد'), H('كم')], ...c.readings.map((r) => [r.day, N(r.km)]), [],
    [H('الصيانة'), H('التاريخ'), H('كم'), H('التكلفة')],
    ...c.services.map((x) => [x.title, x.day, x.km == null ? '' : N(x.km), N(x.cost)]),
  ];
  return rows;
}

// PDF: نفس التقرير على ورقة واحدة، لكل عربية قسم لوحدها
route('GET', '/api/reports/export.pdf', {}, async ({ user, query, res }) => {
  const range = reportRange(query);
  const d = await reportData(user, range);
  const sections = [
    { title: 'المصروف', rows: [
      ['إجمالي المصروف', `${nfMoney(d.total)} ج`],
      ['عدد المصروفات', String(d.count)],
      ['المرتب', `${nfMoney(d.salary_total)} ج`],
      ['فواتير متوقعة', `${nfMoney(d.bills.expected)} ج`],
      ['فواتير مدفوعة', `${nfMoney(d.bills.paid)} ج`],
    ] },
  ];
  if (d.by_category.length) sections.push({ title: 'بالتصنيف', headers: ['التصنيف', 'المبلغ'], rows: d.by_category.map((c) => [c.name, `${nfMoney(c.amount)} ج`]) });
  if (d.by_person.length) sections.push({ title: 'لكل واحد', headers: ['مين', 'المبلغ'], rows: d.by_person.map((p) => [p.name, `${nfMoney(p.amount)} ج`]) });
  if (d.top.length) sections.push({ title: 'أعلى المصروفات', headers: ['على إيه', 'التاريخ', 'المبلغ'], rows: d.top.map((t) => [t.note || t.category, arDate(t.date), `${nfMoney(t.amount)} ج`]) });
  for (const c of d.car) {
    sections.push({ title: `العربية: ${c.name}`, rows: [
      ['عداد أول الفترة', c.start_km == null ? 'مفيش قراية' : `${nfMoney(c.start_km)} كم`],
      ['عداد آخر الفترة', c.end_km == null ? 'مفيش قراية' : `${nfMoney(c.end_km)} كم`],
      ['الكيلومترات', c.km_driven == null ? 'مش معروف' : `${nfMoney(c.km_driven)} كم`],
      ['بنزين', `${nfMoney(c.litres)} لتر بـ ${nfMoney(c.fuel_cost)} ج`],
      ['كم لكل لتر', c.km_per_litre == null ? 'مش معروف' : nfMoney(c.km_per_litre)],
      ['تكلفة الكيلو', c.cost_per_km == null ? 'مش معروف' : `${nfMoney(c.cost_per_km)} ج`],
      ['تكلفة الصيانة', `${nfMoney(c.service_cost)} ج`],
    ] });
    if (c.services.length) sections.push({ title: `صيانة ${c.name}`, headers: ['اتعمل إيه', 'التاريخ', 'التكلفة'], rows: c.services.map((x) => [x.title, arDate(x.day), `${nfMoney(x.cost)} ج`]) });
  }
  const buf = pdf.reportPdf({ title: 'تقرير البيت', subtitle: `${arDate(range.from)} إلى ${arDate(range.to)}`, sections });
  const name = `megaheds-home-report-${range.from}-${range.to}.pdf`;
  res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  res.end(buf);
  return null;
});

route('GET', '/api/reports/export.xlsx', {}, async ({ user, query, res }) => {
  const range = reportRange(query);
  const d = await reportData(user, range);
  const H = (v) => ({ v, t: 'h' });
  const N = (v) => ({ v, t: 'n' });
  const sheets = [
    { name: 'ملخص', rows: [
      [H('البند'), H('القيمة')],
      ['من', range.from], ['لـ', range.to],
      ['إجمالي المصروف', N(d.total)], ['عدد المصروفات', N(d.count)],
      ['المرتب', N(d.salary_total)],
      ['فواتير متوقعة', N(d.bills.expected)], ['فواتير مدفوعة', N(d.bills.paid)],
    ] },
    { name: 'بالتصنيف', rows: [[H('التصنيف'), H('المبلغ')], ...d.by_category.map((c) => [c.name, N(c.amount)])] },
    { name: 'أعلى المصروفات', rows: [[H('التاريخ'), H('على إيه'), H('التصنيف'), H('مين'), H('المبلغ')], ...d.top.map((t) => [t.date, t.note || '', t.category, t.who, N(t.amount)])] },
    { name: 'الفواتير', rows: [[H('الفاتورة'), H('الشهر'), H('المتوقع'), H('المدفوع')], ...d.bills.items.map((b) => [b.title, b.period, N(b.expected), b.paid == null ? '' : N(b.paid)])] },
    { name: 'لكل واحد', rows: [[H('مين'), H('المبلغ')], ...d.by_person.map((p) => [p.name, N(p.amount)])] },
    ...d.car.map((c) => ({ name: `العربية ${c.name}`.slice(0, 31), rows: carSheetRows(c, H, N) })),
  ];
  const buf = xlsx.buildXlsx(sheets);
  const name = `megaheds-home-report-${range.from}-${range.to}.xlsx`;
  res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  res.end(buf);
  return null;
});

route('GET', '/api/reports/export.csv', {}, async ({ user, query, res }) => {
  const range = reportRange(query);
  const d = await reportData(user, range);
  const rows = [['التاريخ', 'على إيه', 'التصنيف', 'مين', 'المبلغ']];
  for (const e of d.expenses) rows.push([e.date, e.note || '', e.category, e.who, e.amount]);
  rows.push([]);
  rows.push(['التصنيف', 'الإجمالي']);
  for (const c of d.by_category) rows.push([c.name, c.amount]);
  const buf = xlsx.buildCsv(rows);
  const name = `megaheds-home-report-${range.from}-${range.to}.csv`;
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  res.end(buf);
  return null;
});

// ---------- الوصفات: من مصدر خارجي، والمصدر ورا lib/recipes.js ----------
route('GET', '/api/recipes/categories', {}, async () => ({ categories: rec.CATEGORIES }));

route('GET', '/api/recipes', {}, async ({ query }) => {
  const ing = String(query.ingredients || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (ing.length) {
    const r = await rec.byIngredients(ing);
    return { ...r, ingredients: ing, mode: 'ingredients' };
  }
  const cat = String(query.category || 'beef');
  const r = await rec.byCategory(cat);
  return { ...r, category: cat, mode: 'category' };
});

// «اقترح عليا»: وجبات من مكتبة البيت + وصفات من المصدر، على المكونات اللي كتبها بالظبط.
// لازم قبل /api/recipes/:id عشان «suggest» ماتتقراش كأنها id وصفة.
route('GET', '/api/recipes/suggest', {}, async ({ user, query }) => {
  const ing = String(query.ingredients || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12);
  if (!ing.length) return { ingredients: [], dishes: [], recipes: { items: [], unavailable: false, stale: false, at: null } };
  const want = ing.filter((x) => String(x || '').trim());
  const dishes = await all('SELECT id, name, ingredients FROM dishes WHERE household_id=$1 ORDER BY favourite DESC, id', user.household_id);
  const matches = dishes.map((d) => {
    const list = (Array.isArray(d.ingredients) ? d.ingredients : []).filter(Boolean);
    const got = list.filter((x) => want.some((w) => rec.sameName(x, w)));
    return { id: Number(d.id), name: d.name, have: got.length, total: list.length, got, missing: list.filter((x) => !got.includes(x)) };
  }).filter((d) => d.total && d.have > 0)
    .sort((a, b) => (b.have / b.total) - (a.have / a.total) || b.have - a.have);
  const r = await rec.byIngredients(ing);
  return { ingredients: ing, dishes: matches.slice(0, 8), recipes: r };
});

route('GET', '/api/recipes/:id', {}, async ({ params }) => {
  const r = await rec.one(decodeURIComponent(params.id));
  return r;
});

// «ضيف الناقص للمشتريات»: بس اللي ناقص فعلًا، وبالأسماء العربية، ومابيتكررش لو موجود
route('POST', '/api/recipes/:id/missing-to-needs', {}, async ({ user, params, body }) => {
  const r = await rec.one(decodeURIComponent(params.id));
  const have = Array.isArray(body.have) ? body.have : [];
  const m = rec.match(r.ingredients, have);
  const month = thisMonth();
  const added = [];
  for (const name of m.missing) {
    const ar = String(name || '').trim();
    // مفيش إنجليزي في قايمة مشترياته: اللي مش مترجَم بيتخطى وبينقال
    if (!/[\u0600-\u06FF]/.test(ar)) continue;
    const exists = await one('SELECT id FROM needs WHERE household_id=$1 AND month=$2 AND title=$3', user.household_id, month, ar);
    if (exists) continue;
    await q('INSERT INTO needs (household_id, month, title, est, added_by, small) VALUES ($1,$2,$3,NULL,$4,true)', user.household_id, month, ar, user.id);
    added.push(ar);
  }
  const skipped = m.missing.filter((x) => !/[\u0600-\u06FF]/.test(String(x || '').trim()));
  return { ok: true, added, skipped, month, have: m.have, total: m.total };
});

// ---------- الشبكة (AdGuard Home، للمالك بس) ----------
// بنكلّم AdGuard على الـAPI بتاعه. أي تغيير: مالك + باسورد تاني + مش من الفانل + يتكتب في السجل.
// ومابنلمسش إعدادات الـDNS بتاعه ولا باسورد الأدمن بتاعه من هنا.

// بيرجّع الـIP اللي اتوقف من قايمة المنع، ولو مش موجود بيضيفه
async function disallowIp(ip, add) {
  const a = await net.access();
  const list = a.disallowed_clients || [];
  const has = list.includes(ip);
  if (add && !has) await net.setAccess({ ...a, disallowed_clients: [...list, ip] });
  if (!add && has) await net.setAccess({ ...a, disallowed_clients: list.filter((x) => x !== ip) });
  return add ? !has : has;
}

route('GET', '/api/net/state', { owner: true }, async ({ req, user }) => {
  if (fromFunnel(req)) throw new HttpError(403, 'الشبكة مابتتظبطش من بره البيت (فانل).');
  const out = { configured: net.configured(), grant_ok: grantOk(user.id, req.headers['x-mh-grant']) };
  if (!out.configured) return out;
  try {
    const st = await net.status();
    out.status = st;
    out.stats = await net.stats();
    out.services = await net.services(st.version);
    const c = await net.clients();
    out.clients = c.clients; out.auto_clients = c.auto;
    out.access = await net.access();
  } catch (e) {
    // الصدق: لو AdGuard مش راد، الشاشة بتقول كده بدل ما تعرض أرقام قديمة
    out.error = e.message;
  }
  // فتح الشاشة كمان بيمرّ على الوقفات اللي خلص وقتها (لو الدورة التلقائية واقفة أو لسه ماعدتش)
  try { await restorePauses(); } catch (e) { out.error = out.error || e.message; }
  out.pauses = await all(`SELECT id, device, ip, to_char(until,'YYYY-MM-DD HH24:MI') AS until_ar, restored FROM net_pauses WHERE household_id=$1 AND restored=false ORDER BY until`, user.household_id);
  return out;
});

route('POST', '/api/net/service', { owner: true }, async ({ req, user, body, ip }) => {
  controlGate(req, user);
  const id = String(body.id || '').slice(0, 60);
  if (!id) throw bad('الخدمة ناقصة');
  const blocked = !!body.blocked;
  await net.setService(id, blocked);
  await audit(user, blocked ? 'net-block' : 'net-unblock', id, 'تم', ip);
  return { ok: true, id, blocked };
});

// «وقّف النت» لجهاز: بنمنعه من الـDNS بتاع السيرفر لحد وقت معيّن، وبعدها البرنامج بيرجّعه لوحده
const PAUSE_MINUTES = { '30': 30, '60': 60, 'tomorrow': 0 };
route('POST', '/api/net/pause', { owner: true }, async ({ req, user, body, ip }) => {
  controlGate(req, user);
  const device = String(body.device || '').slice(0, 60);
  const addr = String(body.ip || '').trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(addr)) throw bad('الجهاز ملوش IP معروف عند AdGuard، فمش ممكن نوقفه');
  const key = String(body.for || '30');
  if (!(key in PAUSE_MINUTES)) throw bad('مدة الوقفة غلط');
  let until;
  if (key === 'tomorrow') {
    const now = new Date();
    const cairoNow = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    until = new Date(cairoMs(shiftDate(cairoNow, 1), '07:00'));
  } else {
    until = new Date(Date.now() + PAUSE_MINUTES[key] * 60000);
  }
  await disallowIp(addr, true);
  const r = await one(`INSERT INTO net_pauses (household_id,device,ip,until,by_user) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    user.household_id, device || addr, addr, until.toISOString(), user.id);
  await audit(user, 'net-pause', device || addr, `لحد ${until.toISOString()}`, ip);
  return { ok: true, id: r.id, until: until.toISOString() };
});

route('POST', '/api/net/resume', { owner: true }, async ({ req, user, body, ip }) => {
  controlGate(req, user);
  const p = await one('SELECT * FROM net_pauses WHERE id=$1 AND household_id=$2', Number(body.id), user.household_id);
  if (!p) throw new HttpError(404, 'مفيش وقفة بالرقم ده');
  await disallowIp(p.ip, false);
  await q('UPDATE net_pauses SET restored=true WHERE id=$1', p.id);
  await audit(user, 'net-resume', p.device, 'اتشال', ip);
  return { ok: true };
});

// جدول جهاز: خدمات ممنوعة في أوقات معيّنة (بميزة الجدول بتاعة AdGuard نفسها)
route('POST', '/api/net/client', { owner: true }, async ({ req, user, body, ip }) => {
  controlGate(req, user);
  const name = String(body.name || '').slice(0, 60);
  if (!name) throw bad('اسم الجهاز ناقص');
  const services = Array.isArray(body.services) ? body.services.map((x) => String(x).slice(0, 40)).slice(0, 40) : [];
  const data = { blocked_services: services };
  if (body.schedule && typeof body.schedule === 'object') data.blocked_services_schedule = body.schedule;
  await net.setClient(name, data);
  await audit(user, 'net-client', name, services.join(',') || 'مسح', ip);
  return { ok: true, name, services };
});

// اللي بيرجّع الأجهزة لوحدها لما الوقفة تخلص (كل دقيقة)
async function restorePauses() {
  if (!net.configured()) return 0;
  const due = await all(`SELECT * FROM net_pauses WHERE restored=false AND until <= now()`);
  let n = 0;
  for (const p of due) {
    try {
      await disallowIp(p.ip, false);
      await q('UPDATE net_pauses SET restored=true WHERE id=$1', p.id);
      n++;
    } catch (e) { console.error('net restore', e.message); }
  }
  return n;
}

// ---------- السيرفر من جوه البرنامج (من غير n8n ولا ويب هوك ولا توكن) ----------
// البرنامج قاعد على نفس الجهاز، فبيقرا محرك دوكر من السوكيت مباشرة. كل اللي محتاجه سطر في
// docker-compose بيربط /var/run/docker.sock، والـautodeploy بينفّذ compose up فبيتطبق لوحده.
// البورتفوليو بيتفحص بطلب HTTPS للسايت (قراءة بس)، و«ريّح السيرفر ساعة» بيوقف الخدمات التقيلة
// وبيرجّعها لوحده لما الوقت يخلص أو لما يدوس «صحّي».
const PORTFOLIO_URL = () => process.env.PORTFOLIO_URL || 'https://megahed.tail6c6fc1.ts.net/';
async function restState(user) {
  const row = await one('SELECT value FROM settings WHERE household_id=$1 AND key=$2', user.household_id, 'server_rest');
  try { return row ? JSON.parse(row.value) : null; } catch { return null; }
}
const saveRest = (user, st) => q(`INSERT INTO settings (household_id,key,value) VALUES ($1,$2,$3)
  ON CONFLICT (household_id,key) DO UPDATE SET value=excluded.value, updated_at=now()`, user.household_id, 'server_rest', JSON.stringify(st));
// لو الساعة خلصت، الخدمات بترجع لوحدها — من غير ما حد يفتح الشاشة
async function restoreIfDue(user) {
  const st = await restState(user);
  if (!st || !st.until || Date.now() < st.until) return st;
  if (!(await serverctl.available())) return st;
  const list = await serverctl.containers();
  const r = await serverctl.wake(list, st.stopped || []);
  await saveRest(user, { until: 0, stopped: [], back: r.back, woken_at: new Date().toISOString() });
  return { until: 0, stopped: [], back: r.back };
}
route('GET', '/api/server/direct', { owner: true }, async ({ user }) => {
  // أرقام الجهاز بتتقرا من غير سوكيت دوكر، فبتتعرض في الحالتين
  const host = serverctl.hostStats();
  const probe = await serverctl.probe();
  if (!probe.ok) {
    return { available: false, host, containers: [], disk: null, portfolio: null, rest: null, errors: [],
      reason_kind: probe.denied ? 'denied' : 'missing',
      reason: probe.denied
        ? 'البروكسي وصل لمحرك دوكر بس صلاحية السوكيت مقفولة جواه — محتاج يتشغل بصلاحية تقرا /var/run/docker.sock.'
        : 'البرنامج مابيوصلش لبروكسي دوكر (dockerproxy) — يا إما لسه مابنيش في النشر، يا إما الحاويتين مش على نفس الشبكة الداخلية.' };
  }
  await restoreIfDue(user);
  const list = await serverctl.containers();
  const [d, port] = await Promise.all([serverctl.disk().catch(() => null), serverctl.portfolio(PORTFOLIO_URL())]);
  const rest = await restState(user);
  return { available: true, host, containers: list, disk: d, portfolio: port, rest: rest && rest.until ? rest : null, errors: await serverctl.lastErrors(list) };
});
route('GET', '/api/server/container/:name/logs', { owner: true }, async ({ req, user, params }) => {
  controlGate(req, user);
  return { name: params.name, text: await serverctl.logs(decodeURIComponent(params.name), 120) };
});

// فشل التحكم: الحاوية المحمية أو الاسم الغلط = غلطة المستخدم (٤٠٠)،
// والبروكسي/دوكر = ٥٠٣ برسالة السبب. قبل كده كله كان بيطلع ٥٠٠ «حصلت مشكلة عندنا».
const ctlFail = (e, fallback) => {
  const msg = String((e && e.message) || fallback || 'الطلب فشل');
  const client = /محمية|اسم الحاوية فاضي/.test(msg);
  return new HttpError(client ? 400 : 503, msg);
};

route('POST', '/api/server/container/:name/restart', { owner: true }, async ({ req, user, params, ip }) => {
  controlGate(req, user);
  if (!(await serverctl.available())) throw new HttpError(503, 'البرنامج مش شايف دوكر — بروكسي دوكر مش متاح');
  const name = decodeURIComponent(params.name);
  try {
    const r = await serverctl.restart(name);
    await audit(user, 'server_restart', name, 'اتعمل ريستارت', ip);
    return r;
  } catch (e) {
    // أي فشل لازم يوصل للشاشة بسبب مفهوم، مش «حصلت مشكلة عندنا»
    await audit(user, 'server_restart', name, `فشل: ${e.message}`, ip);
    throw ctlFail(e, 'الريستارت فشل');
  }
});
// إيقاف حاوية: نفس بوابة التحكم ونفس الحمايات، والفرق إن دي بتسيبها واقفة
route('POST', '/api/server/container/:name/stop', { owner: true }, async ({ req, user, params, ip }) => {
  controlGate(req, user);
  if (!(await serverctl.available())) throw new HttpError(503, 'البرنامج مش شايف دوكر — بروكسي دوكر مش متاح');
  const name = decodeURIComponent(params.name);
  try {
    const r = await serverctl.stop(name);
    await audit(user, 'server_stop', name, 'اتوقفت', ip);
    return r;
  } catch (e) {
    await audit(user, 'server_stop', name, `فشل: ${e.message}`, ip);
    throw ctlFail(e, 'التوقيف فشل');
  }
});

// تشغيل حاوية واقفة
route('POST', '/api/server/container/:name/start', { owner: true }, async ({ req, user, params, ip }) => {
  controlGate(req, user);
  if (!(await serverctl.available())) throw new HttpError(503, 'البرنامج مش شايف دوكر — بروكسي دوكر مش متاح');
  const name = decodeURIComponent(params.name);
  try {
    const r = await serverctl.start(name);
    await audit(user, 'server_start', name, 'اتشغّلت', ip);
    return r;
  } catch (e) {
    await audit(user, 'server_start', name, `فشل: ${e.message}`, ip);
    throw ctlFail(e, 'التشغيل فشل');
  }
});
route('POST', '/api/server/rest', { owner: true }, async ({ req, user, body, ip }) => {
  controlGate(req, user);
  if (!(await serverctl.available())) throw new HttpError(503, 'سوكيت دوكر مش متاح للحاوية');
  const minutes = Math.min(240, Math.max(5, Number(body.minutes) || 60));
  const list = await serverctl.containers();
  const r = await serverctl.restLight(list, minutes);
  await saveRest(user, { until: r.until, stopped: r.stopped, at: new Date().toISOString() });
  await audit(user, 'server_rest', r.stopped.join(', '), `اتوقفت ${r.stopped.length} حاوية ${minutes} دقيقة`, ip);
  return { ok: true, stopped: r.stopped, until: r.until, minutes };
});
route('POST', '/api/server/wake', { owner: true }, async ({ req, user, ip }) => {
  controlGate(req, user);
  const st = await restState(user);
  const names = (st && st.stopped) || [];
  if (!names.length) return { ok: true, back: [] };
  const r = await serverctl.wake(await serverctl.containers(), names);
  await saveRest(user, { until: 0, stopped: [], back: r.back, woken_at: new Date().toISOString() });
  await audit(user, 'server_wake', r.back.join(', '), `رجعت ${r.back.length} حاوية`, ip);
  return { ok: true, back: r.back };
});
route('POST', '/api/server/check', { owner: true }, async ({ user }) => {
  if (!(await serverctl.available())) return { ok: false, reason: 'سوكيت دوكر مش متاح للحاوية' };
  const list = await serverctl.containers();
  const down = list.filter((c) => !c.up);
  const port = await serverctl.portfolio(PORTFOLIO_URL());
  const d = await serverctl.disk().catch(() => null);
  const hostPct = d && d.host && d.host.total ? Math.round((1 - d.host.free / d.host.total) * 100) : null;
  return { ok: down.length === 0 && port.ok !== false && (hostPct == null || hostPct < 90),
    down: down.map((c) => c.name), total: list.length, portfolio: port, disk_pct: hostPct,
    errors: await serverctl.lastErrors(list) };
});

// ---------- تنضيف «شهري» قبل ديسمبر ٢٠٢٦ ----------
// محمد طلب (٢٠ ديسمبر): كل مصروف قبل ديسمبر يتشال، ونسخ الشهر مابينقلش حاجة من قبل ديسمبر.
// بناخد نسخة كاملة من اللي هيتشال الأول — ملف في /data/docs وصف في settings — وبعدين بنمسح،
// عشان لو المعنى كان أضيق من كده يرجع زي ما كان. الأرصدة مابنلمسهاش: الرصيد صورة للحاضر،
// والمصروف القديم حصل فعلًا؛ اللي بيتشال هو الصف من الشهر مش الحركة من الواقع.
const MONEY_CUTOFF = '2026-12';
async function moneyCleanup(only = null) {
  const hids = only ? [only] : (await all('SELECT id FROM households ORDER BY id')).map((r) => r.id);
  const out = [];
  for (const hid of hids) {
    const key = 'money_cleanup_' + MONEY_CUTOFF.replace('-', '_');
    if (await one('SELECT 1 x FROM settings WHERE household_id=$1 AND key=$2', hid, key)) { out.push({ household_id: hid, already: true }); continue; }
    const exp = await all(`SELECT e.id, e.user_id, e.account_id, e.amount, to_char(e.date,'YYYY-MM-DD') AS date, e.category, e.note
      FROM expenses e JOIN users u ON u.id=e.user_id WHERE u.household_id=$1 AND e.date < ($2 || '-01')::date ORDER BY e.id`, hid, MONEY_CUTOFF);
    const months = await all('SELECT * FROM plan_months WHERE household_id=$1 AND month < $2 ORDER BY month', hid, MONEY_CUTOFF);
    const items = months.length ? await all('SELECT * FROM plan_items WHERE plan_id = ANY($1::int[]) ORDER BY id', months.map((m) => m.id)) : [];
    // مفيش حاجة قبل ديسمبر: مفيش تنضيف ومفيش صف في settings، عشان لو دخلت حاجة قديمة بعدين يتنضّف برضه
    if (!exp.length && !months.length) { out.push({ household_id: hid, nothing: true }); continue; }
    const dump = { at: new Date().toISOString(), cutoff: MONEY_CUTOFF, household_id: hid, expenses: exp, plan_months: months, plan_items: items };
    let file = '';
    try {
      const dir = process.env.MONEY_BACKUP_DIR || '/data/docs';
      await fsp.mkdir(dir, { recursive: true });
      file = path.join(dir, `backup-money-before-${MONEY_CUTOFF}-${Date.now()}.json`);
      await fsp.writeFile(file, JSON.stringify(dump, null, 1));
    } catch (e) { file = ''; }
    // لو الملف مش متاح (مفيش فوليوم)، النسخة الكاملة بتتحفظ في settings — ترجع بأي حال
    if (!file) {
      await q(`INSERT INTO settings (household_id,key,value) VALUES ($1,$2,$3)
        ON CONFLICT (household_id,key) DO UPDATE SET value=excluded.value, updated_at=now()`, hid, key + '_dump', JSON.stringify(dump));
    }
    const note = { at: dump.at, cutoff: MONEY_CUTOFF, expenses: exp.length, plan_months: months.length, plan_items: items.length, file };
    // العلامة والمسح في ترانزاكشن واحد: لو المسح وقع، مابيتعلّمش إنه خلص (وإلا يفضل مأجّل للأبد)
    await tx(async (t) => {
      if (items.length) await t.q('DELETE FROM plan_items WHERE id = ANY($1::int[])', [items.map((i) => i.id)]);
      if (months.length) await t.q('DELETE FROM plan_months WHERE id = ANY($1::int[])', [months.map((m) => m.id)]);
      if (exp.length) await t.q('DELETE FROM expenses WHERE id = ANY($1::int[])', [exp.map((e) => e.id)]);
      await t.q(`INSERT INTO settings (household_id,key,value) VALUES ($1,$2,$3)
        ON CONFLICT (household_id,key) DO UPDATE SET value=excluded.value, updated_at=now()`, hid, key, JSON.stringify(note));
    });
    console.log(`money cleanup قبل ${MONEY_CUTOFF}: ${exp.length} مصروف، ${months.length} شهر خطة، ${items.length} بند${file ? ' — نسخة في ' + file : ' — نسخة في settings'}`);
    out.push({ household_id: hid, ...note });
  }
  return out;
}

// ---------- نطبخ إيه: مكتبة أطباق البيت وخطة الأسبوع ----------
// المكتبة هي اللي البيت بيكتبه، مفيش أي سحب من مواقع وصفات. والخطة أسبوع بيتنقّل، والنهارده
// بيتعرض في الرئيسية. «ضيف المكونات للمشتريات» بيدمج بالاسم مع اللي موجود، ومابيكررش حاجة.
const MEAL_SLOTS = { breakfast: 'فطار', lunch: 'غدا', dinner: 'عشا' };
const mealDay = (v) => (okDate(v) ? v : cairo());
const weekStart = (iso) => shiftDate(iso, -((new Date(Date.parse(iso + 'T00:00:00Z')).getUTCDay() + 1) % 7)); // السبت أول الأسبوع
const mealOut = (r) => ({
  id: r.id, day: r.day, slot: r.slot, dish_id: r.dish_id,
  title: r.title, ingredients: r.ingredients || [],
  minutes: r.minutes ?? null, source: r.source || '', url: r.url || '', video: !!r.video,
});

async function mealsWeek(user, start) {
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(start, i));
  const rows = await all(`SELECT to_char(m.day,'YYYY-MM-DD') AS day, m.slot, m.dish_id, m.title,
      d.ingredients, d.source, d.url, d.video
    FROM meal_plan m LEFT JOIN dishes d ON d.id = m.dish_id
    WHERE m.household_id=$1 AND m.day BETWEEN $2::date AND $3::date`, user.household_id, days[0], days[6]);
  const byDay = {};
  for (const d of days) byDay[d] = { breakfast: null, lunch: null, dinner: null };
  for (const r of rows) byDay[r.day][r.slot] = mealOut(r);
  return days.map((d) => ({ day: d, meals: byDay[d] }));
}

route('GET', '/api/meals', {}, async ({ user, query }) => {
  const start = weekStart(mealDay(query.week));
  const dishes = await all(`SELECT id, name, ingredients, notes, favourite FROM dishes WHERE household_id=$1 ORDER BY favourite DESC, name`, user.household_id);
  const today = cairo();
  return { today, start, days: await mealsWeek(user, start), dishes: dishes.map((d) => ({ ...d, ingredients: d.ingredients || [] })), slots: MEAL_SLOTS };
});

route('POST', '/api/meals', {}, async ({ user, body }) => {
  const day = mealDay(body.day);
  const slot = MEAL_SLOTS[String(body.slot)] ? String(body.slot) : null;
  if (!slot) throw bad('الوقت لازم يكون فطار أو غدا أو عشا');
  const dishId = body.dish_id ? Number(body.dish_id) : null;
  let title = String(body.title || '').trim().slice(0, 80);
  if (dishId) {
    const d = await one('SELECT name FROM dishes WHERE id=$1 AND household_id=$2', dishId, user.household_id);
    if (!d) throw new HttpError(404, 'الطبق مش موجود');
    title = d.name;
  }
  if (!dishId && !title) throw bad('اختار طبق أو اكتب اسم الأكل');
  await q(`INSERT INTO meal_plan (household_id,day,slot,dish_id,title) VALUES ($1,$2::date,$3,$4,$5)
    ON CONFLICT (household_id,day,slot) DO UPDATE SET dish_id=excluded.dish_id, title=excluded.title`,
    user.household_id, day, slot, dishId, title);
  // اللي الطبق ده استهلكه من التلاجة (لو الحاجة موجودة عندنا بمقاديرها)
  let dish = null;
  if (dishId) dish = await one('SELECT name AS title, ingredients, \'{}\'::jsonb AS amounts FROM dishes WHERE id=$1', dishId);
  // لو الشاشة بعتت الكميات اللي هو قالها، بنخصمها هي؛ وإلا بنرجع لكميات الوصفة
  const stated = Array.isArray(body.used) ? body.used : null;
  const fridge = stated && stated.length ? await useStated(user, stated) : await useFromFridge(user, dish);
  // الطبق نفسه بيتسجّل في أطباق البيت بيومه — سواء جه من المكتبة أو من أطباقه
  const dishRecord = await recordDish(user, day, {
    title: dish ? dish.title : title,
    ingredients: dish ? dish.ingredients : [],
    url: '', video: false,
    source: dish ? 'أطباق البيت' : 'من عندي',
  });
  return { ok: true, fridge, dish_id: dishRecord };
});
route('DELETE', '/api/meals/:day/:slot', {}, async ({ user, params }) => {
  await q('DELETE FROM meal_plan WHERE household_id=$1 AND day=$2::date AND slot=$3', user.household_id, mealDay(params.day), String(params.slot));
  return { ok: true };
});

// ---------- التلاجة، وبناء الوجبة من اللي عنده ----------
// الشاشة الجديدة: «عندي إيه في التلاجة» فوق، ولما يدوس غدا/فطار/عشا يختار بروتين من التلاجة،
// وخضار من القايمة الكاملة، والطبق الآخر (ممكن اتنين). الاقتراح بيتحسب من التلاتة دول.
const fridgeOut = (r) => ({ id: r.id, name: r.name, kind: r.kind, qty: Number(r.qty), unit: r.unit });
route('GET', '/api/fridge', {}, async ({ user }) => {
  const month = cairo().slice(0, 7);
  const items = (await all('SELECT * FROM fridge_items WHERE household_id=$1 ORDER BY kind, id', user.household_id)).map(fridgeOut);
  const saved = await one('SELECT month, items FROM fridge_stock WHERE household_id=$1 AND month=$2', user.household_id, month);
  const prev = await one('SELECT month, items FROM fridge_stock WHERE household_id=$1 AND month<$2 ORDER BY month DESC LIMIT 1', user.household_id, month);
  // قايمة الأقسام: قسم أول، وتحت كل قسم قايمته. البروتين من التلاجة (+ الشايع).
  // «أرديحي» بقى اختيار واحد مباشر في شاشة الوجبة، مش قايمة أطباق من مكتبة.
  const proteinNames = [...new Set([...items.filter((x) => x.kind === 'protein').map((x) => x.name), ...PROTEINS])];
  const options = {
    protein: proteinNames, veg_cook: VEG_COOK, veg_salad: VEG_SALAD,
    carb: CARBS, legume: LEGUMES,
  };
  return {
    items, units: UNITS, categories: CATEGORIES.map((c) => ({ ...c, options: options[c.key] || [] })),
    vegetables: VEGETABLES, carbs: CARBS,
    // استوك الشهر: لو الشهر ده لسه مابدأش، بنعرض اللي فات بنفس كمياته عشان يعدّل ويحفظ
    restock: { month, done: !!saved, due: !saved, from: prev ? prev.month : null, items: (prev && Array.isArray(prev.items)) ? prev.items : (saved ? null : items) },
  };
});
// استوك الشهر: نفس الحاجات بأرقام جديدة. بيحدّث الكميات (وبيضيف الجديد)، وبيحفظ صورة الشهر.
route('POST', '/api/fridge/restock', {}, async ({ user, body }) => {
  const list = (Array.isArray(body.items) ? body.items : []).map((x) => ({
    name: str(x && x.name, 60), kind: ['protein', 'veg', 'other'].includes(x && x.kind) ? x.kind : 'protein',
    qty: Number(x && x.qty), unit: str(x && x.unit, 20) || 'كيلو',
  })).filter((x) => x.name && Number.isFinite(x.qty) && x.qty >= 0);
  if (!list.length) throw bad('مفيش حاجات في الاستوك');
  const month = cairo().slice(0, 7);
  for (const it of list) {
    const cur = await one('SELECT id FROM fridge_items WHERE household_id=$1 AND name=$2', user.household_id, it.name);
    if (cur) await q('UPDATE fridge_items SET qty=$1, unit=$2, kind=$3, updated_at=now() WHERE id=$4', it.qty, it.unit, it.kind, cur.id);
    else await q('INSERT INTO fridge_items (household_id,name,kind,qty,unit) VALUES ($1,$2,$3,$4,$5)', user.household_id, it.name, it.kind, it.qty, it.unit);
  }
  const after = (await all('SELECT * FROM fridge_items WHERE household_id=$1 ORDER BY kind, id', user.household_id)).map(fridgeOut);
  await q(`INSERT INTO fridge_stock (household_id,month,items) VALUES ($1,$2,$3::jsonb)
    ON CONFLICT (household_id,month) DO UPDATE SET items=excluded.items, saved_at=now()`,
    user.household_id, month, JSON.stringify(after));
  return { ok: true, month, items: after };
});
route('POST', '/api/fridge', {}, async ({ user, body }) => {
  const name = str(body.name, 60);
  if (!name) throw bad('اسم الحاجة فاضي');
  const kind = CATEGORIES.some((c) => c.key === body.kind) || body.kind === 'other' ? body.kind : 'protein';
  const qty = Number(body.qty);
  const unit = str(body.unit, 20) || 'كيلو';
  if (!Number.isFinite(qty) || qty <= 0) throw bad('الكمية لازم تكون رقم أكبر من صفر');
  const r = await one('INSERT INTO fridge_items (household_id,name,kind,qty,unit) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    user.household_id, name, kind, qty, unit);
  return fridgeOut(r);
});
route('PATCH', '/api/fridge/:id', {}, async ({ user, params, body }) => {
  const cur = await one('SELECT * FROM fridge_items WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!cur) throw new HttpError(404, 'مش موجود في التلاجة');
  const qty = body.qty == null ? Number(cur.qty) : Number(body.qty);
  if (!Number.isFinite(qty) || qty <= 0) throw bad('الكمية لازم تكون رقم أكبر من صفر');
  // الحقول اللي مابتبعتش بتفضل زي ما هي (تعديل الكمية لوحده مثلًا)
  const name = body.name == null ? cur.name : (str(body.name, 60) || cur.name);
  const unit = body.unit == null ? cur.unit : (str(body.unit, 20) || cur.unit);
  const kind = ['protein', 'veg', 'other'].includes(body.kind) ? body.kind : cur.kind;
  const r = await one('UPDATE fridge_items SET name=$1, kind=$2, qty=$3, unit=$4, updated_at=now() WHERE id=$5 RETURNING *',
    name, kind, qty, unit, cur.id);
  return fridgeOut(r);
});
route('DELETE', '/api/fridge/:id', {}, async ({ user, params }) => {
  const r = await q('DELETE FROM fridge_items WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!r.rowCount) throw new HttpError(404, 'مش موجود في التلاجة');
  return { ok: true };
});

// الخصم بالكمية اللي هو قالها بنفسه: «هعمل نص كيلو من اللحمة» معناها نص كيلو، مش الكيلو كله
async function useStated(user, used) {
  const takes = [];
  for (const u of used) {
    const name = String(u && u.name || '').trim();
    const qty = Number(u && u.qty);
    if (!name || !(qty > 0)) continue;
    const row = await one('SELECT * FROM fridge_items WHERE household_id=$1 AND name=$2', user.household_id, name);
    if (!row) continue;
    const have = Number(row.qty) || 0;
    const take = Math.min(qty, have);
    const left = Math.max(0, Math.round((have - take) * 100) / 100);
    await q('UPDATE fridge_items SET qty=$1, updated_at=now() WHERE id=$2', left, row.id);
    takes.push({ id: row.id, name: row.name, take: Math.round(take * 100) / 100, unit: row.unit, left });
  }
  return { takes, notes: takes.filter((t) => t.left === 0).map((t) => `«${t.name}» خلص من التلاجة`) };
}

// كل طبق بيتحفظ بيتسجّل في أطباق البيت: الاسم والمقادير واللينك، ويوم ما اتعمل، وعدد المرات.
// اللي جاي من النت بيتسجّل بعلامة «من النت» ولينكه، فالمرة الجاية البحث بيلاقيه مع أطباقه.
async function recordDish(user, day, { title, ingredients, url, video, source }) {
  const name = String(title || '').trim().slice(0, 120);
  if (!name) return null;
  const ings = (Array.isArray(ingredients) ? ingredients : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 40);
  const existing = await one('SELECT id, ingredients FROM dishes WHERE household_id=$1 AND name=$2', user.household_id, name);
  if (existing) {
    const merged = [...new Set([...(existing.ingredients || []), ...ings])];
    // merged مصفوفة: q بتقرا أول وسيط كـarray لوحده، فلازم تتلف في مصفوفة واحدة
    await q(`UPDATE dishes SET ingredients=$1, url=CASE WHEN $2 <> '' THEN $2 ELSE url END,
        video=CASE WHEN $2 <> '' THEN $3 ELSE video END, source=CASE WHEN $4 <> '' THEN $4 ELSE source END,
        last_cooked=$5::date, cook_count=cook_count+1 WHERE id=$6`,
      [merged, url || '', !!video, source || '', day, existing.id]);
    return existing.id;
  }
  const r = await one(`INSERT INTO dishes (household_id,name,ingredients,url,video,source,last_cooked,cook_count)
      VALUES ($1,$2,$3,$4,$5,$6,$7::date,1) RETURNING id`,
    user.household_id, name, ings, url || '', !!video, source || '', day);
  return r.id;
}

// اللي الوجبة استهلكته من التلاجة: بنخصم بنفس وحدة اللي هو كتبها، وبنقف عند صفر،
// وبنقول اللي مش واضح بدل ما نخمّن في السكوت.
async function useFromFridge(user, dish) {
  if (!dish || !(dish.ingredients || []).length) return { takes: [], notes: [] };
  const items = await all('SELECT * FROM fridge_items WHERE household_id=$1', user.household_id);
  const plan = planUse(items.map((r) => ({ ...r, qty: Number(r.qty) })), dish);
  for (const t of plan.takes) {
    if (t.take > 0) await q('UPDATE fridge_items SET qty=$1, updated_at=now() WHERE id=$2 AND household_id=$3', t.left, t.id, user.household_id);
  }
  return { takes: plan.takes.filter((t) => t.take > 0), notes: plan.notes };
}

// بناء الوجبة: البروتين + الخضار + النشويات اللي اختارها = كلمات البحث في مكتبته.
// الترتيب على التغطية زي البحث بالظبط، واللي مش موجود في المكتبة بيتجاب من النت.
// البروتين واحد، والخضار ممكن تبقى واحدة أو أكتر (مسقعة = باذنجان وطماطم وفلفل)، والنشويات أكتر من واحد.
// بنقبل الاتنين من الأول عشان لو قرر يعلّم على أكتر من خضار ماحتجش نغيّر الـAPI.
// «اقترح من النت»: هو بيختار من الاستوك، والكلمات دي بتتقسّم على واو العطف والفاصلة والمسافات.
const splitQuery = (raw) => String(raw || '').trim().split(/[,\n]|\s+و\s*|\s+|،/)
  .map((x) => x.trim().replace(/^و/, '')).filter((x) => x.length > 1).slice(0, 6);

// وصفات من النت: المصدر الوحيد للاقتراح بعد ما المكتبة المحلية اتشالت.
// بنرجّعها بنفس شكل الطبق (اسم، مقادير، وقت، لينك/فيديو)، والتغطية بتتحسب على المكونات الحقيقية،
// والنتيجة بتتخزن ١٥ دقيقة في الذاكرة بس — مفيش أي نسخة محلية احتياطية على القرص أو في الداتابيز.
const WEB_TTL_MS = 15 * 60 * 1000;
const webCache = new Map();
async function webFind(words) {
  const key = words.join('|');
  const hit = webCache.get(key);
  if (hit && Date.now() - hit.at < WEB_TTL_MS) return hit.val;
  const seen = new Map();
  let unreachable = true;
  for (const w of words.slice(0, 3)) {
    const r = await rec.searchText(w, 12).catch(() => ({ items: [], unavailable: true }));
    if (!r.unavailable) unreachable = false;
    for (const it of r.items || []) if (it.id && !seen.has(it.id)) seen.set(it.id, it);
  }
  if (unreachable) throw new HttpError(503, 'مش قادر أوصل لوصفات النت دلوقتي', 'offline');
  const cands = [...seen.values()].slice(0, 8);
  const full = [];
  for (let i = 0; i < cands.length; i += 2) {
    const part = await Promise.all(cands.slice(i, i + 2).map(async (it) => {
      try {
        const f = await rec.one(it.id);
        return { ...it, title: it.title || f.title, minutes: it.minutes || f.minutes, url: it.link || f.link,
          video: !!f.has_video, video_url: (f.videos || [])[0] || '',
          ingredients: (f.ingredients || []).map((x) => x.name).filter(Boolean) };
      } catch { return null; }
    }));
    for (const x of part) if (x) full.push(x);
  }
  const r = rec.rankCoverage(full, words);
  const val = { partial: r.partial, best: r.best, items: r.items.slice(0, 6).map((x) => ({
    web_id: x.id, title: x.title, minutes: x.minutes || null, url: x.url || '', video: !!x.video,
    video_url: x.video_url || '', have: x.have, total: x.total, covered: x.covered, cov: x.cov,
    ingredients: x.ingredients, origin: 'web',
  })) };
  webCache.set(key, { at: Date.now(), val });
  if (webCache.size > 60) webCache.delete(webCache.keys().next().value);
  return val;
}

route('GET', '/api/meals/web', {}, async ({ query }) => {
  const words = splitQuery(query.q);
  if (!words.length) return { ok: true, words, items: [], partial: false, best: 0 };
  let r;
  try { r = await webFind(words); }
  catch (e) { return { ok: false, words, items: [], reason: e.message || 'مش قادر أوصل لوصفات النت دلوقتي' }; }
  return { ok: true, words, ...r };
});

// طبق من النت اتختار: بيتحفظ في المكتبة معلَّم إنه من بره (source_id بـweb: وtier ٩)، وبعدها
// في مربع اليوم — عشان الوصفة واللينك يفضلوا معاه زي أي طبق تاني، ومايتوهوش لما المصدر يتغير.
route('POST', '/api/meals/from-web', {}, async ({ user, body }) => {
  const day = mealDay(body.day);
  const slot = MEAL_SLOTS[String(body.slot)] ? String(body.slot) : null;
  if (!slot) throw bad('الوقت لازم يكون فطار أو غدا أو عشا');
  const title = String(body.title || '').trim().slice(0, 120);
  const webId = String(body.web_id || '').trim().slice(0, 60);
  if (!title || !webId) throw bad('الطبق مش مكتمل');
  const ings = (Array.isArray(body.ingredients) ? body.ingredients : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 40);
  const url = String(body.url || '').trim().slice(0, 400);
  const stated = Array.isArray(body.used) ? body.used : null;
  const fridge = stated && stated.length ? await useStated(user, stated) : await useFromFridge(user, { title, ingredients: ings, amounts: [] });
  // الطبق بيتسجّل في أطباق البيت الأول، والوجبة بتشاور عليه — عشان اللينك والمقادير يفضلوا معاها
  const dishRecord = await recordDish(user, day, { title, ingredients: ings, url, video: !!body.video, source: 'من النت' });
  await q(`INSERT INTO meal_plan (household_id,day,slot,dish_id,title) VALUES ($1,$2::date,$3,$4,$5)
    ON CONFLICT (household_id,day,slot) DO UPDATE SET dish_id=excluded.dish_id, title=excluded.title`,
    user.household_id, day, slot, dishRecord, title);
  return { ok: true, fridge, dish_id: dishRecord };
});

// «اقترح لي»: طبق من المكتبة مش متخطّط في آخر ٧ أيام، ولو كله متخطّط بيرجع أقدم واحد اتخطّط
route('GET', '/api/meals/suggest', {}, async ({ user, query }) => {
  const day = mealDay(query.day);
  const dishes = await all('SELECT id, name, ingredients FROM dishes WHERE household_id=$1 ORDER BY favourite DESC, id', user.household_id);
  if (!dishes.length) return { dish: null, why: 'مكتبة الأطباق فاضية. ضيف أطباق البيت الأول.' };
  const recent = await all(`SELECT dish_id FROM meal_plan WHERE household_id=$1 AND day BETWEEN $2::date AND $3::date AND dish_id IS NOT NULL`,
    user.household_id, shiftDate(day, -7), day);
  const used = new Set(recent.map((r) => Number(r.dish_id)));
  const free = dishes.filter((d) => !used.has(Number(d.id)));
  const pick = (free.length ? free : dishes)[Math.floor(Math.random() * (free.length || dishes.length))];
  return { dish: { id: pick.id, name: pick.name, ingredients: pick.ingredients || [] }, why: free.length ? null : 'كل الأطباق اتخططت الأسبوع ده، ده أقدمهم.' };
});

route('POST', '/api/dishes', {}, async ({ user, body }) => {
  const name = String(body.name || '').trim().slice(0, 80);
  if (!name) throw bad('اسم الطبق لازم يكون مكتوب');
  const ing = (Array.isArray(body.ingredients) ? body.ingredients : String(body.ingredients || '').split(/[،,]/)).map((x) => String(x).trim()).filter(Boolean).slice(0, 30);
  const r = await one('INSERT INTO dishes (household_id,name,ingredients,notes,favourite) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    user.household_id, name, ing, String(body.notes || '').slice(0, 300), body.favourite === true || body.favourite === '1');
  return { id: r.id };
});
const dishOf = async (user, id) => {
  const d = await one('SELECT * FROM dishes WHERE id=$1 AND household_id=$2', Number(id), user.household_id);
  if (!d) throw new HttpError(404, 'الطبق مش موجود');
  return d;
};
route('PATCH', '/api/dishes/:id', {}, async ({ user, params, body }) => {
  const d = await dishOf(user, params.id);
  const name = body.name === undefined ? d.name : String(body.name).trim().slice(0, 80);
  if (!name) throw bad('اسم الطبق لازم يكون مكتوب');
  const ing = body.ingredients === undefined ? d.ingredients
    : (Array.isArray(body.ingredients) ? body.ingredients : String(body.ingredients).split(/[،,]/)).map((x) => String(x).trim()).filter(Boolean).slice(0, 30);
  await q('UPDATE dishes SET name=$2, ingredients=$3, notes=$4, favourite=$5 WHERE id=$1', d.id, name, ing,
    body.notes === undefined ? d.notes : String(body.notes).slice(0, 300),
    body.favourite === undefined ? d.favourite : (body.favourite === true || body.favourite === '1' || body.favourite === 'true'));
  return { ok: true };
});
route('DELETE', '/api/dishes/:id', {}, async ({ user, params }) => { const d = await dishOf(user, params.id); await q('DELETE FROM dishes WHERE id=$1', d.id); return { ok: true }; });

// «ضيف المكونات للمشتريات»: مكونات أطباق الأسبوع كلها على احتياجات الشهر الحالي،
// مدمجة بالاسم، ومش بتتكرر لو موجودة، وبتتسجل كحاجة صغيرة من غير تمن.

// تنبيه يومي اختياري: «النهارده هنطبخ …» في الساعة اللي هو يحددها
async function mealToday(user) {
  const rows = await all(`SELECT m.slot, m.title FROM meal_plan m WHERE m.household_id=$1 AND m.day=$2::date`, user.household_id, cairo());
  const out = {};
  for (const r of rows) out[r.slot] = r.title;
  return out;
}

// ---------- العربية: العداد، والحاجات اللي بتتغير، والبنزين ----------
// «الجاي» بيتحسب من آخر مرة اتعملت: بالكيلو (آخر كيلو + المدة) أو بالمدة (آخر تاريخ + الشهور).
// والاستهلاك من تعبئات الفل بس: المسافة بين أول وآخر تعبئة فل ÷ مجموع اللترات.
const CAR_KINDS = ['زيت', 'فلتر', 'كاوتش', 'بطارية', 'فحص', 'ترخيص', 'تأمين', 'أخرى'];
const addMonths = (iso, months) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + Number(months), 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};
const vehiclesFor = async (user) => all(`SELECT * FROM vehicles WHERE household_id=$1 ORDER BY active DESC, id`, user.household_id);
// متوسط الكيلومترات في اليوم من آخر ٦٠ يوم (من العداد): بيستخدم في تقدير تاريخ الحاجة بالكيلو
const kmPerDay = async (v) => {
  const rows = await all(`SELECT to_char(day,'YYYY-MM-DD') AS day, km FROM odometer_log WHERE vehicle_id=$1 AND day >= $2::date ORDER BY day`, v.id, shiftDate(cairo(), -60));
  if (rows.length < 2) return null;
  const first = rows[0], last = rows[rows.length - 1];
  const days = dayDiff(last.day, first.day);
  const km = Number(last.km) - Number(first.km);
  if (!(days > 0) || !(km > 0)) return null;
  return Math.round((km / days) * 10) / 10;
};
const carItemOut = (it, v, today, perDay) => {
  const km = Number(v.km) || 0;
  const lastKm = it.last_km == null ? null : Number(it.last_km);
  const lastDate = it.last_date ? String(it.last_date).slice(0, 10) : null;
  const dueKm = it.interval_km && lastKm != null ? lastKm + Number(it.interval_km) : null;
  const dueDate = it.interval_months && lastDate ? addMonths(lastDate, it.interval_months) : null;
  // تقدير تاريخ الحاجة بالكيلو: من متوسط الكيلومترات، ولو مفيش عداد كفاية مفيش تقدير مخترع
  const etaDate = dueKm != null && perDay ? shiftDate(today, Math.round((dueKm - km) / perDay)) : null;
  const leftKm = dueKm == null ? null : dueKm - km;
  const leftDays = dueDate ? dayDiff(dueDate, today) : (etaDate ? dayDiff(etaDate, today) : null);
  const overdue = (leftKm != null && leftKm <= 0) || (dueDate != null && dueDate < today);
  const soon = !overdue && ((leftKm != null && leftKm <= 500) || (leftDays != null && leftDays <= 14));
  return {
    id: it.id, kind: it.kind, title: it.title || it.kind, interval_km: it.interval_km, interval_months: it.interval_months,
    last_km: lastKm, last_date: lastDate, due_km: dueKm, due_date: dueDate, eta_date: etaDate,
    left_km: leftKm, left_days: leftDays, overdue, soon,
  };
};
const carOut = async (v, today) => {
  const perDay = await kmPerDay(v);
  const items = [];
  for (const it of await all(`SELECT *, to_char(last_date,'YYYY-MM-DD') AS last_day FROM vehicle_items WHERE vehicle_id=$1 ORDER BY kind`, v.id)) {
    items.push(carItemOut({ ...it, last_date: it.last_day }, v, today, perDay));
  }
  const fuel = await all(`SELECT to_char(day,'YYYY-MM-DD') AS day, litres, cost, km, is_full AS full FROM fuel_log WHERE vehicle_id=$1 ORDER BY day, id`, v.id);
  // الاستهلاك: من أول تعبئة فل لآخر تعبئة فل، واللترات هي كل اللي اتحط بينهم (حتى التعبئات النص)
  const firstIdx = fuel.findIndex((f) => f.full);
  let lastIdx = -1;
  for (let i = fuel.length - 1; i >= 0; i--) { if (fuel[i].full) { lastIdx = i; break; } }
  let perLitre = null, perKm = null;
  if (firstIdx >= 0 && lastIdx > firstIdx) {
    const first = fuel[firstIdx], last = fuel[lastIdx];
    const dist = Number(last.km) - Number(first.km);
    const between = fuel.slice(firstIdx + 1, lastIdx + 1);
    const litres = between.reduce((s2, f) => s2 + Number(f.litres), 0);
    const cost = between.reduce((s2, f) => s2 + num(f.cost), 0);
    if (dist > 0 && litres > 0) {
      perLitre = Math.round((dist / litres) * 100) / 100;
      perKm = Math.round((fromP(cost) / dist) * 100) / 100;
    }
  }
  return {
    id: v.id, name: v.name, plate: v.plate, km: Number(v.km), active: v.active, km_per_day: perDay,
    items, fuel: fuel.slice(-12).map((f) => ({ day: f.day, litres: Number(f.litres), cost: fromP(f.cost), km: f.km, full: f.full })),
    km_per_litre: perLitre, cost_per_km: perKm,
    due_soon: items.filter((i) => i.overdue || i.soon).length,
  };
};

route('GET', '/api/car', {}, async ({ user }) => {
  const today = cairo();
  const cars = [];
  for (const v of await vehiclesFor(user)) cars.push(await carOut(v, today));
  return { today, vehicles: cars, kinds: CAR_KINDS };
});
route('POST', '/api/car/vehicles', {}, async ({ user, body }) => {
  const name = String(body.name || '').trim().slice(0, 60);
  if (!name) throw bad('اسم العربية لازم يكون مكتوب');
  const km = Math.max(0, Math.trunc(Number(body.km) || 0));
  const r = await one('INSERT INTO vehicles (household_id,name,plate,km) VALUES ($1,$2,$3,$4) RETURNING id', user.household_id, name, String(body.plate || '').slice(0, 20), km);
  if (km > 0) await q('INSERT INTO odometer_log (vehicle_id,day,km) VALUES ($1,$2::date,$3) ON CONFLICT (vehicle_id,day) DO UPDATE SET km=excluded.km', r.id, cairo(), km);
  return { id: r.id };
});
const carOf = async (user, id) => {
  const v = await one('SELECT * FROM vehicles WHERE id=$1 AND household_id=$2', Number(id), user.household_id);
  if (!v) throw new HttpError(404, 'العربية مش موجودة');
  return v;
};
route('PATCH', '/api/car/vehicles/:id', {}, async ({ user, params, body }) => {
  const v = await carOf(user, params.id);
  const name = body.name === undefined ? v.name : String(body.name).trim().slice(0, 60);
  if (!name) throw bad('اسم العربية لازم يكون مكتوب');
  await q('UPDATE vehicles SET name=$2, plate=$3, active=$4 WHERE id=$1', v.id, name,
    body.plate === undefined ? v.plate : String(body.plate).slice(0, 20),
    body.active === undefined ? v.active : (body.active === true || body.active === '1' || body.active === 'true'));
  return { ok: true };
});
route('DELETE', '/api/car/vehicles/:id', {}, async ({ user, params }) => { const v = await carOf(user, params.id); await q('DELETE FROM vehicles WHERE id=$1', v.id); return { ok: true }; });

// تحديث العداد: بيتسجل في السجل بتاريخ اليوم، والعربية بتاخد أكبر رقم (العداد مابيرجعش لورا)
route('POST', '/api/car/vehicles/:id/km', {}, async ({ user, params, body }) => {
  const v = await carOf(user, params.id);
  const km = Math.trunc(Number(body.km));
  if (!Number.isFinite(km) || km < 0) throw bad('قراية العداد غلط');
  if (km < Number(v.km)) throw bad(`العداد مابيرجعش لورا: آخر قراية ${Number(v.km)} كم`);
  // ممكن تسجّل قراية بتاريخ فات (زي ما تقرا العداد النهارده وتكتبه بيومه)
  const day = okDate(body.date) ? body.date : cairo();
  if (day > cairo()) throw bad('مينفعش قراية في المستقبل');
  await q('INSERT INTO odometer_log (vehicle_id,day,km) VALUES ($1,$2::date,$3) ON CONFLICT (vehicle_id,day) DO UPDATE SET km=excluded.km', v.id, day, km);
  await q('UPDATE vehicles SET km=GREATEST(km,$2) WHERE id=$1', v.id, km);
  return { ok: true, km, date: day };
});

route('POST', '/api/car/vehicles/:id/items', {}, async ({ user, params, body }) => {
  const v = await carOf(user, params.id);
  const kind = CAR_KINDS.includes(String(body.kind)) ? String(body.kind) : 'أخرى';
  const intervalKm = body.interval_km === undefined || body.interval_km === '' ? null : Math.trunc(Number(body.interval_km));
  const intervalMonths = body.interval_months === undefined || body.interval_months === '' ? null : Math.trunc(Number(body.interval_months));
  if (intervalKm == null && intervalMonths == null) throw bad('حدد المدة بالكيلو أو بالشهور');
  const lastKm = body.last_km === undefined || body.last_km === '' ? Number(v.km) : Math.trunc(Number(body.last_km));
  const lastDate = okDate(body.last_date) ? body.last_date : cairo();
  const r = await one(`INSERT INTO vehicle_items (vehicle_id,kind,title,interval_km,interval_months,last_km,last_date)
    VALUES ($1,$2,$3,$4,$5,$6,$7::date) RETURNING id`, v.id, kind, String(body.title || '').slice(0, 60), intervalKm, intervalMonths, lastKm, lastDate);
  return { id: r.id };
});
const carItemOf = async (user, id) => {
  const it = await one(`SELECT i.*, v.household_id FROM vehicle_items i JOIN vehicles v ON v.id=i.vehicle_id WHERE i.id=$1`, Number(id));
  if (!it || it.household_id !== user.household_id) throw new HttpError(404, 'الحاجة مش موجودة');
  return it;
};
route('PATCH', '/api/car/items/:id', {}, async ({ user, params, body }) => {
  const it = await carItemOf(user, params.id);
  const num2 = (k, cur) => (body[k] === undefined ? cur : (body[k] === '' || body[k] === null ? null : Math.trunc(Number(body[k]))));
  await q(`UPDATE vehicle_items SET kind=$2, title=$3, interval_km=$4, interval_months=$5, last_km=$6, last_date=$7::date WHERE id=$1`,
    it.id, body.kind && CAR_KINDS.includes(String(body.kind)) ? String(body.kind) : it.kind,
    body.title === undefined ? it.title : String(body.title).slice(0, 60),
    num2('interval_km', it.interval_km), num2('interval_months', it.interval_months),
    num2('last_km', it.last_km), okDate(body.last_date) ? body.last_date : String(it.last_date).slice(0, 10));
  return { ok: true };
});
route('DELETE', '/api/car/items/:id', {}, async ({ user, params }) => { const it = await carItemOf(user, params.id); await q('DELETE FROM vehicle_items WHERE id=$1', it.id); return { ok: true }; });
// «اتعملت»: بتتسجل بالكيلو الحالي والنهارده، فالحاجة الجاية بتبدأ من هنا
route('POST', '/api/car/items/:id/done', {}, async ({ user, params, body }) => {
  const it = await carItemOf(user, params.id);
  const v = await one('SELECT * FROM vehicles WHERE id=$1', it.vehicle_id);
  const km = body.km === undefined || body.km === '' ? Number(v.km) : Math.trunc(Number(body.km));
  const day = okDate(body.date) ? body.date : cairo();
  const cost = toP(Number(body.cost) || 0) || 0;
  await q('UPDATE vehicle_items SET last_km=$2, last_date=$3::date WHERE id=$1', it.id, km, day);
  // وبنسجّلها في السجل عشان تقرير الفترة يقول اتعمل إيه وبكام، مش بس آخر مرة
  await q(`INSERT INTO vehicle_service_log (vehicle_id,item_id,kind,title,day,km,cost) VALUES ($1,$2,$3,$4,$5::date,$6,$7)`,
    it.vehicle_id, it.id, it.kind, it.title || it.kind, day, km, cost);
  return { ok: true, km, date: day, cost: fromP(cost) };
});

// ---------- استيراد تقرير المتتبع (GPS) ----------
// الملف بيدي مسافة فترة (مش عداد مطلق)، فبنسجّله بالفترة. الكيلومترات في التقرير بتيجي من
// مصدر واحد لكل يوم: العداد لو عنده قرايات، وإلا المتتبع. لو الاتنين مغطيين نفس الفترة،
// التقرير بيقول كده ومابيجمعش — عشان مايتحسبش مرتين.
route('GET', '/api/car/gps', {}, async ({ user }) => {
  const rows = await all(`SELECT g.id, g.vehicle_id, to_char(g.from_day,'YYYY-MM-DD') AS from_day, to_char(g.to_day,'YYYY-MM-DD') AS to_day,
      g.km::float8 AS km, g.plate, g.drive_count, g.parking_count, g.file_name, u.name AS by_name
    FROM gps_imports g LEFT JOIN users u ON u.id = g.by_user
    WHERE g.household_id=$1 ORDER BY g.from_day DESC, g.id DESC`, user.household_id);
  return { imports: rows };
});

route('POST', '/api/car/gps', { maxBytes: 8 * 1024 * 1024, raw: true }, async ({ user, body, query }) => {
  if (!Buffer.isBuffer(body) || !body.length) throw bad('مفيش ملف في الطلب');
  const name = String(query.name || 'trip-report.pdf').slice(0, 80);
  let parsed;
  try {
    parsed = gps.parseTripReport(body);
  } catch (e) {
    if (e instanceof gps.GpsParseError) throw bad(e.message);
    throw e;
  }
  // العربية: اللي اختارها، أو أول عربية شغالة
  const cars = await vehiclesFor(user);
  if (!cars.length) throw bad('مفيش عربية مسجّلة، ضيف العربية الأول');
  const vehicle = query.vehicle_id ? cars.find((c) => c.id === Number(query.vehicle_id)) : cars[0];
  if (!vehicle) throw new HttpError(404, 'العربية مش موجودة');
  if (parsed.plate && vehicle.plate && parsed.plate !== String(vehicle.plate).replace(/\s+/g, '')) {
    // مش بنرفض: ممكن النمرة مكتوبة بشكل مختلف. بس بنقول في الرد إن فيه اختلاف عشان مايفوتش عليه
    parsed.plate_note = `نمرة الملف (${parsed.plate}) مختلفة عن نمرة العربية (${vehicle.plate})`;
  }
  const sha = crypto.createHash('sha256').update(body).digest('hex');
  const dup = await one('SELECT id, to_char(from_day,\'YYYY-MM-DD\') AS from_day, to_char(to_day,\'YYYY-MM-DD\') AS to_day FROM gps_imports WHERE household_id=$1 AND sha256=$2', user.household_id, sha);
  if (dup) return { duplicate: true, id: dup.id, from_day: dup.from_day, to_day: dup.to_day, message: 'الملف ده اتستورد قبل كده، مش هيتحسب تاني.' };
  const r = await one(`INSERT INTO gps_imports (household_id,vehicle_id,from_day,to_day,km,plate,drive_count,parking_count,file_name,sha256,by_user)
    VALUES ($1,$2,$3::date,$4::date,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    user.household_id, vehicle.id, parsed.from, parsed.to, parsed.km, parsed.plate || '', parsed.drive_count, parsed.parking_count, name, sha, user.id);
  await audit(user, 'gps-import', `${parsed.from}..${parsed.to}`, `${parsed.km} كم`, '');
  return { ok: true, id: r.id, vehicle_id: vehicle.id, ...parsed, sha256: sha, duplicate: false };
});

route('POST', '/api/car/vehicles/:id/fuel', {}, async ({ user, params, body }) => {
  const v = await carOf(user, params.id);
  const litres = Number(body.litres);
  if (!(litres > 0)) throw bad('عدد اللترات غلط');
  const km = body.km === undefined || body.km === '' ? Number(v.km) : Math.trunc(Number(body.km));
  if (!Number.isFinite(km) || km < 0) throw bad('قراية العداد غلط');
  const cost = body.cost === undefined || body.cost === '' ? 0 : toP(body.cost);
  const full = !(body.full === false || body.full === '0' || body.full === 'false');
  await q('INSERT INTO fuel_log (vehicle_id,day,litres,cost,km,is_full) VALUES ($1,$2::date,$3,$4,$5,$6)', v.id, okDate(body.day) ? body.day : cairo(), litres, cost, km, full);
  if (km > Number(v.km)) await q('UPDATE vehicles SET km=$2 WHERE id=$1', v.id, km);
  return { ok: true };
});

// اللي داخل في «النهارده»: حاجات العربية المستحقة خلال أسبوع أو اللي فاتت
async function carSoon(user) {
  const today = cairo();
  const out = [];
  for (const v of await vehiclesFor(user)) {
    const c = await carOut(v, today);
    for (const it of c.items) {
      if (!(it.overdue || (it.left_days != null && it.left_days <= 7) || (it.left_km != null && it.left_km <= 500))) continue;
      out.push({ vehicle: c.name, title: it.title, left_km: it.left_km, left_days: it.left_days, overdue: it.overdue, due_date: it.due_date || it.eta_date });
    }
  }
  return out.slice(0, 5);
}

// ---------- الجمعية: شريك ثابت كل شهر، ودور بييجي مرة ----------
// الحساب كله من التاريخ: الدور رقم n معاده بعد n-1 شهر من البداية، في يوم الدفع (أو يوم البداية).
// اللي بدفع كل دور، وبستلم في أدواري أنا. الصافي = اللي استلمته ناقص اللي دفعته.
const rotationDates = (r) => {
  // التاريخ بييجي من الداتابيز كـDate، فبناخده نص جاهز (start_day) مش بنحوّله بنفسنا
  const start = r.start_day || String(r.start_date).slice(0, 10);
  const day = Number(r.payout_day || Number(start.slice(8, 10)));
  const out = [];
  for (let n = 1; n <= Number(r.participants); n++) {
    const [y, m] = start.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + (n - 1), 1));
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    const dd = Math.min(Math.max(1, day), last);
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`);
  }
  return out;
};
const rotationsFor = async (user) => all(`SELECT *, to_char(start_date,'YYYY-MM-DD') AS start_day FROM rotations WHERE household_id=$1 AND (NOT private OR owner_id=$2) ORDER BY active DESC, start_date DESC, id DESC`, user.household_id, user.id);
const rotationOut = async (r, today) => {
  const dates = rotationDates(r);
  const rows = await all(`SELECT cycle, kind, done FROM rotation_payments WHERE rotation_id=$1`, r.id);
  const doneSet = new Set(rows.filter((p) => p.kind === 'pay' && p.done).map((p) => Number(p.cycle)));
  const recvSet = new Set(rows.filter((p) => p.kind === 'receive' && p.done).map((p) => Number(p.cycle)));
  const slots = (r.slots || []).map(Number).filter((x) => x >= 1 && x <= Number(r.participants));
  const share = fromP(r.share);
  const cycles = dates.map((date, i) => ({
    cycle: i + 1, date,
    mine: slots.includes(i + 1),
    paid: doneSet.has(i + 1),
    received: recvSet.has(i + 1),
    late: !doneSet.has(i + 1) && !recvSet.has(i + 1) && date < today,
  }));
  const paidCount = cycles.filter((c) => c.paid).length;
  const paidTotal = paidCount * share;
  const remaining = (Number(r.participants) - paidCount) * share;
  const collectEach = Number(r.participants) * share;
  const collected = recvSet.size * collectEach;
  const next = cycles.find((c) => !c.paid) || null;
  return {
    id: r.id, name: r.name, share, participants: Number(r.participants), slots, payout_day: r.payout_day,
    start_date: r.start_day || String(r.start_date).slice(0, 10), private: r.private, note: r.note, active: r.active,
    cycles, paid_count: paidCount, paid_total: paidTotal, remaining, collect_each: collectEach,
    collect_total: slots.length * collectEach, collected, net: collected - paidTotal,
    next: next ? { cycle: next.cycle, date: next.date, mine: next.mine, late: next.late } : null,
    next_collect: cycles.find((c) => c.mine && !c.received) || null,
  };
};
const rotationBody = (body, cur = {}) => {
  const pick = (k, def) => (body[k] === undefined ? def : body[k]);
  const name = String(pick('name', cur.name || '')).trim().slice(0, 80);
  if (!name) throw bad('اسم الجمعية لازم يكون مكتوب');
  const share = toP(pick('share', cur.share == null ? null : fromP(cur.share)));
  if (!share || share <= 0) throw bad('الشريك لازم يكون أكبر من صفر');
  const participants = Math.trunc(Number(pick('participants', cur.participants ?? 10)));
  if (!Number.isFinite(participants) || participants < 2 || participants > 60) throw bad('عدد المشاركين من ٢ لـ٦٠');
  const curStart = cur.start_day || (cur.start_date ? String(cur.start_date).slice(0, 10) : '');
  const start_date = okDate(pick('start_date', curStart || cairo())) ? pick('start_date', curStart || cairo()) : cairo();
  const payout_day = pick('payout_day', cur.payout_day) === null || pick('payout_day', cur.payout_day) === '' ? null : Math.max(1, Math.min(31, Math.trunc(Number(pick('payout_day', cur.payout_day ?? Number(start_date.slice(8, 10))))) || Number(start_date.slice(8, 10))));
  const slotsRaw = pick('slots', cur.slots || []);
  const slots = (Array.isArray(slotsRaw) ? slotsRaw : String(slotsRaw).split(',')).map((x) => Math.trunc(Number(x))).filter((x) => x >= 1 && x <= participants);
  const flag = (k, def) => { const v = pick(k, def); return v === true || v === '1' || v === 'true'; };
  return { name, share, participants, start_date, payout_day, slots: [...new Set(slots)].sort((a, b) => a - b), private: flag('private', !!cur.private), note: String(pick('note', cur.note || '')).slice(0, 300), active: flag('active', cur.active !== false) };
};

route('GET', '/api/rotations', {}, async ({ user }) => {
  const today = cairo();
  const list = [];
  for (const r of await rotationsFor(user)) list.push(await rotationOut(r, today));
  return { today, rotations: list, totals: { count: list.length, net: list.reduce((s2, r) => s2 + r.net, 0), remaining: list.reduce((s2, r) => s2 + r.remaining, 0) } };
});

route('POST', '/api/rotations', {}, async ({ user, body }) => {
  const v = rotationBody(body);
  const r = await one(`INSERT INTO rotations (household_id,owner_id,name,share,start_date,participants,slots,payout_day,private,note,active)
    VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11) RETURNING id`,
    user.household_id, user.id, v.name, v.share, v.start_date, v.participants, v.slots, v.payout_day, v.private, v.note, v.active);
  return { id: r.id };
});

const rotationEdit = async (user, id) => {
  const r = await one(`SELECT *, to_char(start_date,'YYYY-MM-DD') AS start_day FROM rotations WHERE id=$1 AND household_id=$2`, Number(id), user.household_id);
  if (!r) throw new HttpError(404, 'الجمعية مش موجودة');
  if (r.private && r.owner_id !== user.id) throw new HttpError(404, 'الجمعية مش موجودة');
  return r;
};

route('PATCH', '/api/rotations/:id', {}, async ({ user, params, body }) => {
  const r = await rotationEdit(user, params.id);
  const v = rotationBody(body, r);
  await q(`UPDATE rotations SET name=$2, share=$3, participants=$4, start_date=$5::date, slots=$6, payout_day=$7, private=$8, note=$9, active=$10 WHERE id=$1`,
    r.id, v.name, v.share, v.participants, v.start_date, v.slots, v.payout_day, v.private, v.note, v.active);
  return { ok: true };
});

route('DELETE', '/api/rotations/:id', {}, async ({ user, params }) => {
  const r = await rotationEdit(user, params.id);
  await q('DELETE FROM rotations WHERE id=$1', r.id);
  return { ok: true };
});

// «اتدفعت» للدور، أو «استلمت» في دوري
route('POST', '/api/rotations/:id/pay', {}, async ({ user, params, body }) => {
  const r = await rotationEdit(user, params.id);
  const cycle = Math.trunc(Number(body.cycle));
  if (!Number.isFinite(cycle) || cycle < 1 || cycle > Number(r.participants)) throw bad('الدور غلط');
  const kind = body.kind === 'receive' ? 'receive' : 'pay';
  const done = body.done === undefined ? true : (body.done === true || body.done === '1' || body.done === 'true');
  const amount = kind === 'receive' ? num(r.share) * Number(r.participants) : num(r.share);
  await q(`INSERT INTO rotation_payments (rotation_id,cycle,kind,amount,done,done_at) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (rotation_id,cycle,kind) DO UPDATE SET done=excluded.done, amount=excluded.amount, done_at=excluded.done_at`,
    r.id, cycle, kind, amount, done, done ? new Date() : null);
  return { ok: true, cycle, kind, done };
});

// ---------- الويدجت: قراءة صغيرة وسريعة للشاشة الرئيسية ----------
// الشل بيسألها كل نص ساعة ويخزّنها، والعداد بيتحسب على الجهاز من وقت الصلاة نفسه، فالشاشة
// بتفضل صح بين السؤالين. أي حاجة مش معروفة بتتحط null، والشاشة بتقول «آخر تحديث» بدل رقم مخترع.
// التقويم الهجري: تقويم أم القرى (اللي جوجل والهيئة المصرية بيستخدموه فعليًا) محسوب بتوقيت
// القاهرة، وجدول لأربعين يوم جاي — عشان الودجت يقلب التاريخ لوحده عند منتصف الليل من غير ما
// يحتاج نت أو يفتح البرنامج. الشهر بالاسم العربي، والأرقام عربية-هندية زي باقي الشاشة.
const HIJRI_MONTHS = ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة',
  'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const arNum = (n) => String(n).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
function hijriOf(dayISO) {
  try {
    const d = new Date(`${dayISO}T12:00:00Z`);
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'numeric', year: 'numeric' });
    const parts = Object.fromEntries(fmt.formatToParts(d).filter((x) => x.type !== 'literal').map((x) => [x.type, x.value]));
    const mo = Number(parts.month), day = Number(parts.day), yr = Number(String(parts.year).replace(/\D/g, ''));
    if (!mo || !day || !yr) return null;
    return `${arNum(day)} ${HIJRI_MONTHS[mo - 1]} ${arNum(yr)}`;
  } catch { return null; }
}
function hijriTable(fromDay, days) {
  const out = {};
  const base = new Date(`${fromDay}T12:00:00Z`);
  for (let i = 0; i < days; i++) {
    const d = new Date(base.getTime() + i * 86400e3);
    const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    const h = hijriOf(iso);
    if (h) out[iso] = h;
  }
  return out;
}

route('GET', '/api/widget', {}, async ({ user }) => {
  const day = cairo();
  const now = Date.now();
  const p = prayerOfDay(hhmm(), day);
  // الشاشة الرئيسية بتعرض الخمس مواقيت بنفس ترتيب الكارت، فبتبعتها كلها مرة واحدة مع وقت كل واحدة
  // بالميلي ثانية — عشان الشل يحسب الصلاة الجاية والعداد على الجهاز من غير ما يسأل تاني.
  const prayers = PRAYERS.map(([key, name]) => ({
    key, name, at: p.times[key], label: time12(p.times[key]), at_ms: cairoMs(day, p.times[key]),
  }));
  const next = p.next ? { name: p.next.name, at: p.next.at, at_ms: p.next.day === 'tomorrow'
    ? cairoMs(day, p.next.at) + 86400e3 : cairoMs(day, p.next.at) } : null;
  return { v: 3, ts: now, day, prayer: next, prayers, hijri: hijriTable(day, 45) };
});

// ---------- ورق البيت: مستندات مشفّرة على السيرفر ----------
// الملفات على volume (/data/docs) مش في الداتابيز، ومشفّرة AES-256-GCM بمفتاح DOCS_KEY.
// من غير المفتاح الشاشة بتقول إزاي يتظبط، ومابتخترعش مفتاح ولا بتخزن ملف مشفّر بمفتاح عشوائي.
const docTypes = () => docs.TYPES;
const docVisible = (user, d) => !d.private || d.owner_id === user.id;

route('GET', '/api/docs', {}, async ({ user }) => {
  const rows = await all(`SELECT *, to_char(expiry,'YYYY-MM-DD') AS expiry_day FROM documents WHERE household_id=$1 AND (NOT private OR owner_id=$2) ORDER BY created_at DESC, id DESC`, user.household_id, user.id);
  const out = [];
  for (const d of rows) {
    const files = await all('SELECT id, position, mime, size, sha256 FROM document_files WHERE document_id=$1 ORDER BY position', d.id);
    out.push({
      id: d.id, title: d.title, type: d.type, private: d.private, owner: d.owner_id,
      expiry: d.expiry_day || null, remind_days: d.remind_days || [30, 7, 1],
      notes: d.notes, tags: d.tags || [], created_at: d.created_at,
      files: files.map((f) => ({ id: f.id, position: f.position, mime: f.mime, size: num(f.size), sha256: f.sha256 })),
      size: files.reduce((s2, f) => s2 + num(f.size), 0),
      links: await all('SELECT kind, ref_id FROM doc_links WHERE document_id=$1', d.id),
    });
  }
  // المجلد مش قابل للكتابة (صلاحيات الـvolume): بنقول السبب والأمر بدل ما الشاشة تقع بـ500
  if (!(await docs.writable())) {
    return {
      configured: false, blocked: docs.NOT_WRITABLE, types: docTypes(), setup: docs.SETUP,
      max_bytes: docs.MAX_BYTES, space: await docs.space(), documents: [], key_mode: null, key_warning: null,
    };
  }
  return {
    configured: docs.configured(), key_mode: await docs.keyMode(), types: docTypes(), setup: docs.SETUP,
    max_bytes: docs.MAX_BYTES, space: await docs.space(), documents: out,
    // تحذير الشاشة لما المفتاح على نفس الجهاز: أي حد ياخد السيرفر ياخد الاتنين
    key_warning: (await docs.keyMode()) === 'file'
      ? 'المفتاح ده متحفظ على نفس السيرفر جنب الملفات، يعني اللي ياخد الجهاز ياخد المفتاح والمستندات مع بعض. انسخه في مدير باسوردات دلوقتي. ولو حبيت يبقى بره السيرفر، حط DOCS_KEY في .env والبرنامج هيستخدمه هو.'
      : null,
  };
});

// الرفع: الجسم هو الملف نفسه (octet-stream) والبيانات في الـquery، عشان ١٥ ميجا ماتتحولش base64.
// صفحة أولى من غير id بتعمل مستند جديد، وصفحات بعده بتيجي بـid وposition.
route('POST', '/api/docs', { maxBytes: docs.MAX_BYTES + 1024, raw: true }, async ({ user, body, query }) => {
  if (!Buffer.isBuffer(body) || !body.length) throw bad('مفيش ملف في الطلب');
  const idRaw = String(query.id || '').trim();
  const title = String(query.title || '').trim().slice(0, 120);
  const type = docTypes().includes(String(query.type || '')) ? String(query.type) : 'أخرى';
  const privateDoc = query.private === '1' || query.private === 'true';
  const mime = String(query.mime || 'application/octet-stream').slice(0, 80);
  let doc;
  if (idRaw) {
    doc = await one('SELECT * FROM documents WHERE id=$1 AND household_id=$2', Number(idRaw), user.household_id);
    if (!doc) throw new HttpError(404, 'المستند مش موجود');
    if (!docVisible(user, doc)) throw new HttpError(404, 'المستند مش موجود');
    if (doc.owner_id !== user.id) throw new HttpError(403, 'الصفحات بتتضاف من اللي رفع المستند بس');
  } else {
    if (!title) throw bad('اسم المستند لازم يكون مكتوب');
    const expiry = okDate(query.expiry) ? query.expiry : null;
    doc = await one(`INSERT INTO documents (household_id,owner_id,title,type,private,expiry,notes,tags)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      user.household_id, user.id, title, type, privateDoc, expiry, String(query.notes || '').slice(0, 500),
      String(query.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 12));
  }
  const pos = Math.max(1, Math.min(50, Math.trunc(Number(query.position || 1)) || 1));
  const rel = `${user.household_id}/${doc.id}/${pos}.bin`;
  const saved = await docs.writeEncrypted(rel, Readable.from([body]));
  await q(`INSERT INTO document_files (document_id,position,path,mime,size,sha256) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (document_id,position) DO UPDATE SET path=excluded.path, mime=excluded.mime, size=excluded.size, sha256=excluded.sha256`,
    doc.id, pos, saved.path, mime, saved.size, saved.sha256);
  return { ok: true, id: doc.id, position: pos, size: saved.size, sha256: saved.sha256, space: await docs.space() };
});

// القراءة: من التطبيق بس (الجلسة)، ولو المستند خاص فصاحبه بس
route('GET', '/api/docs/:id/file/:pos', {}, async ({ user, params, res }) => {
  const d = await one('SELECT * FROM documents WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!d || !docVisible(user, d)) throw new HttpError(404, 'المستند مش موجود');
  const f = await one('SELECT * FROM document_files WHERE document_id=$1 AND position=$2', d.id, Number(params.pos));
  if (!f) throw new HttpError(404, 'الصفحة مش موجودة');
  const stream = await docs.readDecrypted(f.path);
  res.writeHead(200, { 'Content-Type': f.mime || 'application/octet-stream', 'Cache-Control': 'no-store', 'Content-Disposition': 'inline' });
  await pipelinePromise(stream, res);
  return null;
});

route('PATCH', '/api/docs/:id', {}, async ({ user, params, body }) => {
  const d = await one('SELECT * FROM documents WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!d || !docVisible(user, d)) throw new HttpError(404, 'المستند مش موجود');
  const title = body.title === undefined ? d.title : String(body.title).trim().slice(0, 120);
  if (!title) throw bad('اسم المستند لازم يكون مكتوب');
  const type = body.type === undefined ? d.type : (docTypes().includes(String(body.type)) ? String(body.type) : d.type);
  const expiry = body.expiry === undefined ? d.expiry : (okDate(body.expiry) ? body.expiry : null);
  const notes = body.notes === undefined ? d.notes : String(body.notes).slice(0, 500);
  const tags = body.tags === undefined ? d.tags : (Array.isArray(body.tags) ? body.tags : String(body.tags).split(',')).map((t) => String(t).trim()).filter(Boolean).slice(0, 12);
  const priv = body.private === undefined ? d.private : (body.private === true || body.private === '1');
  await q('UPDATE documents SET title=$2, type=$3, expiry=$4, notes=$5, tags=$6, private=$7 WHERE id=$1', d.id, title, type, expiry, notes, tags, priv);
  return { ok: true };
});

// المفتاح نفسه: بيتعرض للمالك عشان ينسخه في مدير باسوردات. في وضع .env مفيش مفتاح بيرجع من هنا.
route('GET', '/api/docs/key', { owner: true }, async () => {
  const mode = await docs.keyMode();
  const hex = await docs.fileKeyHex();
  return { mode, key: hex, warning: mode === 'file'
    ? 'المفتاح ده على نفس السيرفر جنب المستندات. انسخه في مدير باسوردات: لو ضاع، المستندات مش هتتقرا تاني.'
    : 'المفتاح في .env بره الملفات. النسخة اللي في مدير الباسوردات هي الأمان بتاعك.' };
});

// ربط المستند بحاجة في البيت: فاتورة أو احتياج. الربط مالوش ملف، بس صف في doc_links.
route('POST', '/api/docs/:id/link', {}, async ({ user, params, body }) => {
  const d = await one('SELECT * FROM documents WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!d || !docVisible(user, d)) throw new HttpError(404, 'المستند مش موجود');
  const kind = String(body.kind || '');
  if (!['need', 'bill'].includes(kind)) throw bad('الربط بيبقى بفاتورة أو احتياج');
  const ref = Math.trunc(Number(body.ref_id));
  if (!Number.isFinite(ref) || ref <= 0) throw bad('اختار الحاجة اللي تربطها');
  const exists = kind === 'bill'
    ? await one('SELECT 1 x FROM bills WHERE id=$1 AND household_id=$2', ref, user.household_id)
    : await one('SELECT 1 x FROM needs WHERE id=$1 AND household_id=$2', ref, user.household_id);
  if (!exists) throw new HttpError(404, 'الحاجة مش موجودة');
  await q('INSERT INTO doc_links (document_id,kind,ref_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', d.id, kind, ref);
  return { ok: true };
});
route('DELETE', '/api/docs/:id/link/:kind/:ref', {}, async ({ user, params }) => {
  const d = await one('SELECT * FROM documents WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!d || !docVisible(user, d)) throw new HttpError(404, 'المستند مش موجود');
  await q('DELETE FROM doc_links WHERE document_id=$1 AND kind=$2 AND ref_id=$3', d.id, String(params.kind), Number(params.ref));
  return { ok: true };
});

route('DELETE', '/api/docs/:id', {}, async ({ user, params }) => {
  const d = await one('SELECT * FROM documents WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!d || !docVisible(user, d)) throw new HttpError(404, 'المستند مش موجود');
  await docs.removeDocDir(`${user.household_id}/${d.id}`);
  await q('DELETE FROM documents WHERE id=$1', d.id);
  return { ok: true };
});

// ---------- الفواتير: اللي بيتدفع كل شهر في ميعاده ----------
// الفاتورة قالب بيتكرر، والدفعة بتتسجل لكل شهر لوحدها (period = YYYY-MM). فالفاتورة اللي مادفعتهاش
// الشهر اللي فات بتفضل «متأخرة» في سجلها، والشهر الجديد بيبدأ نضيف.
const BILL_PRESETS = ['كهرباء', 'غاز', 'مياه', 'إنترنت', 'موبايل', 'مصاريف المدرسة', 'إيجار', 'قسط', 'تأمين', 'اشتراك'];
const BILL_STATUS = { paid: 'اتدفعت', late: 'متأخرة', soon: 'قريبة', due: 'لسه' };
const billMonth = (v) => (okMonth(v) ? v : thisMonth());
const shiftMonth = (m, n) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
// آخر يوم في الشهر: الفاتورة يوم ٣١ في شهر ٣٠ يوم بتستحق آخره، مش أول الشهر اللي بعده
const billDueDate = (bill, period) => {
  const [y, m] = period.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = Math.max(1, Math.min(Number(bill.due_day) || 1, last));
  return `${period}-${String(day).padStart(2, '0')}`;
};
// هل الفاتورة دي ليها دفعة في الشهر ده؟
const billApplies = (bill, period) => {
  if (!bill.active) return false;
  if (bill.start_month && period < bill.start_month) return false;
  if (bill.recurrence === 'yearly') {
    const mm = Number(bill.due_month || (bill.start_month || period).slice(5, 7));
    return Number(period.slice(5, 7)) === mm;
  }
  if (bill.recurrence === 'months') {
    const n = Math.max(1, Number(bill.every_months) || 1);
    const start = bill.start_month || period;
    const idx = (Number(period.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + (Number(period.slice(5, 7)) - Number(start.slice(5, 7)));
    return idx >= 0 && idx % n === 0;
  }
  return true;
};
const billStatus = (bill, period, paid, today) => {
  if (paid) return 'paid';
  const due = billDueDate(bill, period);
  if (due < today) return 'late';
  if (dayDiff(due, today) <= 3) return 'soon';
  return 'due';
};
// اللي بيشوفه المستخدم: فواتير البيت + فواتيره الخاصة هو بس
const billsFor = async (user, { onlyActive = true } = {}) => all(
  `SELECT * FROM bills WHERE household_id=$1 AND (NOT private OR created_by=$2) ${onlyActive ? 'AND active' : ''} ORDER BY due_day, id`,
  user.household_id, user.id);
const billOut = async (b, period, today) => {
  const pay = await one('SELECT amount, note, paid_at, paid_by FROM bill_payments WHERE bill_id=$1 AND period=$2', b.id, period);
  const hist = await all(`SELECT period, amount FROM bill_payments WHERE bill_id=$1 ORDER BY period DESC LIMIT 12`, b.id);
  return {
    id: b.id, title: b.title, category: b.category, expected: fromP(b.expected),
    recurrence: b.recurrence, every_months: b.every_months, due_day: b.due_day, due_month: b.due_month,
    due_date: billDueDate(b, period), period, status: billStatus(b, period, pay, today),
    paid: pay ? { amount: fromP(pay.amount), note: pay.note, at: pay.paid_at, by: pay.paid_by } : null,
    private: b.private, remind_days: b.remind_days, to_expense: b.to_expense, active: b.active,
    history: hist.map((h) => ({ period: h.period, amount: fromP(h.amount) })).reverse(),
  };
};
const billBody = (body, current = {}) => {
  const pick = (k, def) => (body[k] === undefined ? def : body[k]);
  const title = String(pick('title', current.title || '')).trim().slice(0, 80);
  if (!title) throw bad('اسم الفاتورة لازم يكون مكتوب');
  const category = String(pick('category', current.category || 'تاني')).trim().slice(0, 40) || 'تاني';
  const due_day = Math.trunc(Number(pick('due_day', current.due_day ?? 1)));
  if (!Number.isFinite(due_day) || due_day < 1 || due_day > 31) throw bad('يوم الاستحقاق من ١ لـ٣١');
  const recurrence = ['monthly', 'yearly', 'months'].includes(pick('recurrence', current.recurrence)) ? pick('recurrence', current.recurrence) : 'monthly';
  const every_months = Math.max(1, Math.min(24, Math.trunc(Number(pick('every_months', current.every_months ?? 1))) || 1));
  const remind_days = Math.max(0, Math.min(30, Math.trunc(Number(pick('remind_days', current.remind_days ?? 2))) || 0));
  const rawExp = pick('expected', current.expected == null ? null : fromP(current.expected));
  const expected = rawExp === null || rawExp === '' || rawExp === undefined ? null : toP(rawExp);
  if (expected !== null && expected < 0) throw bad('المبلغ المتوقع مش سالب');
  const due_month = recurrence === 'yearly' ? Math.max(1, Math.min(12, Math.trunc(Number(pick('due_month', current.due_month ?? Number(thisMonth().slice(5, 7))))))) : null;
  const start_month = okMonth(pick('start_month', current.start_month)) ? pick('start_month', current.start_month) : thisMonth();
  const flagOf = (k, def) => { const v = pick(k, def); return v === true || v === '1' || v === 'true' || v === 'on'; };
  return { title, category, expected, recurrence, every_months, due_day, due_month, start_month, remind_days, active: flagOf('active', current.active !== false), private: flagOf('private', !!current.private), to_expense: flagOf('to_expense', !!current.to_expense) };
};

route('GET', '/api/bills', {}, async ({ user, query }) => {
  const month = billMonth(query.month);
  const today = cairo();
  const bills = [];
  for (const b of await billsFor(user)) if (billApplies(b, month)) bills.push(await billOut(b, month, today));
  bills.sort((a, b) => (a.status === 'paid') - (b.status === 'paid') || a.due_date.localeCompare(b.due_date));
  const expected = bills.reduce((s, b) => s + Number(b.expected || 0), 0);
  const paid = bills.reduce((s, b) => s + Number(b.paid ? b.paid.amount : 0), 0);
  return { month, today, bills, presets: BILL_PRESETS, status: BILL_STATUS,
    totals: { expected, paid, remaining: Math.max(0, expected - paid), count: bills.length, unpaid: bills.filter((b) => b.status !== 'paid').length } };
});

route('POST', '/api/bills', {}, async ({ user, body }) => {
  const v = billBody(body);
  const r = await one(`INSERT INTO bills (household_id,title,category,expected,recurrence,every_months,due_day,due_month,start_month,remind_days,active,private,to_expense,created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
    user.household_id, v.title, v.category, v.expected, v.recurrence, v.every_months, v.due_day, v.due_month, v.start_month, v.remind_days, v.active, v.private, v.to_expense, user.id);
  return { id: r.id };
});

const billForEdit = async (user, id) => {
  const b = await one('SELECT * FROM bills WHERE id=$1 AND household_id=$2', Number(id), user.household_id);
  if (!b) throw new HttpError(404, 'الفاتورة مش موجودة');
  // الفاتورة الخاصة بتاعت صاحبها بس، حتى في التعديل والمسح
  if (b.private && b.created_by !== user.id) throw new HttpError(404, 'الفاتورة مش موجودة');
  return b;
};

route('PATCH', '/api/bills/:id', {}, async ({ user, params, body }) => {
  const b = await billForEdit(user, params.id);
  const v = billBody(body, b);
  await q(`UPDATE bills SET title=$2, category=$3, expected=$4, recurrence=$5, every_months=$6, due_day=$7, due_month=$8,
    start_month=$9, remind_days=$10, active=$11, private=$12, to_expense=$13 WHERE id=$1`,
    b.id, v.title, v.category, v.expected, v.recurrence, v.every_months, v.due_day, v.due_month, v.start_month, v.remind_days, v.active, v.private, v.to_expense);
  return { ok: true };
});

route('DELETE', '/api/bills/:id', {}, async ({ user, params }) => {
  const b = await billForEdit(user, params.id);
  await q('DELETE FROM bills WHERE id=$1', b.id);
  return { ok: true };
});

// «اتدفعت»: بتسجّل المبلغ الحقيقي (مش المتوقع)، وبترجّعه كمان ٢٤ ساعة لو اتدفعت بالغلط
route('POST', '/api/bills/:id/pay', {}, async ({ user, params, body }) => {
  const b = await billForEdit(user, params.id);
  const period = okMonth(body.period) ? body.period : thisMonth();
  const amount = body.amount === undefined || body.amount === null || body.amount === '' ? (b.expected == null ? 0 : num(b.expected)) : toP(body.amount);
  if (amount === null || amount < 0) throw bad('المبلغ غلط');
  const note = String(body.note || '').slice(0, 200);
  // لو الفاتورة مربوطة بالمصروفات، الدفعة بتتحوّل مصروف في شهري على أول حساب لللي دفع
  let expenseId = null;
  if (b.to_expense) {
    const acc = await one('SELECT id FROM accounts WHERE user_id=$1 ORDER BY (kind=\'card\'), id LIMIT 1', user.id);
    if (acc) {
      const e = await one('INSERT INTO expenses (user_id,account_id,amount,date,category,note) VALUES ($1,$2,$3,$4,\'house\',$5) RETURNING id',
        user.id, acc.id, amount, cairo(), `فاتورة ${b.title}`.slice(0, 200));
      expenseId = e.id;
    }
  }
  const r = await one(`INSERT INTO bill_payments (bill_id,period,amount,note,paid_by,expense_id) VALUES ($1,$2,$3,$4,$5,$6)
    ON CONFLICT (bill_id,period) DO UPDATE SET amount=excluded.amount, note=excluded.note, paid_by=excluded.paid_by, paid_at=now()
    RETURNING id, paid_at`, b.id, period, amount, note, user.id, expenseId);
  return { ok: true, id: r.id, period, amount: fromP(amount), expense: !!expenseId, undo_until: new Date(Date.now() + 24 * 3600e3).toISOString() };
});

route('DELETE', '/api/bills/:id/pay/:period', {}, async ({ user, params }) => {
  const b = await billForEdit(user, params.id);
  const period = String(params.period || '');
  if (!okMonth(period)) throw bad('الشهر غلط');
  const p = await one('SELECT * FROM bill_payments WHERE bill_id=$1 AND period=$2', b.id, period);
  if (!p) throw new HttpError(404, 'مفيش دفعة للشهر ده');
  const age = Date.now() - new Date(p.paid_at).getTime();
  if (age > 24 * 3600e3) throw bad('الرجوع متاح ٢٤ ساعة بس. عدّل المبلغ بدفعة جديدة لو محتاج.');
  if (p.expense_id) await q('DELETE FROM expenses WHERE id=$1 AND user_id=$2', p.expense_id, p.paid_by || user.id);
  await q('DELETE FROM bill_payments WHERE id=$1', p.id);
  return { ok: true };
});

// اللي داخل في «النهارده»: متأخر، أو مستحق خلال ٣ أيام
// ── الفواتير أونلاين: حسابات البيت في بوابات الشركات ────────────────────────────
// الرقم بيتحفظ في الداتابيز وبس ومابيرجعش للواجهة. الاستعلام HTTP عادي من السيرفر (مفيش
// متصفح)؛ لو البوابة رفضت، الحالة بتقول كده ومفيش رقم بيتخترع ولا صفر بيتكتب مكان مجهول.
const BILL_ACCOUNTS = [
  { provider: 'elec', label: 'كهرباء البيت', note: '' },
  { provider: 'elec', label: 'كهرباء المخزن', note: '' },
  { provider: 'water', label: 'مياه العداد العمومي', note: 'البوابة بتطلب تحديث بياناتك مرة واحدة برقمك القومي وموبايلك. الخطوة دي عندك انت، ومابنحفظش رقمك القومي.' },
  { provider: 'water', label: 'مياه عداد محمد', note: '' },
  { provider: 'water', label: 'مياه عداد محمود', note: '' },
  { provider: 'gas', label: 'غاز البيت', note: '' },
];

async function billAccountsFor(user) {
  for (const a of BILL_ACCOUNTS) {
    await q(`INSERT INTO bill_accounts (household_id, provider, label, note) VALUES ($1,$2,$3,$4)
             ON CONFLICT (household_id, provider, label) DO NOTHING`, user.household_id, a.provider, a.label, a.note);
  }
  return all('SELECT * FROM bill_accounts WHERE household_id=$1 ORDER BY id', user.household_id);
}

// المبلغ اللي بيتسدد في الدورة دي: الكهرباء والغاز «المطلوب»، والمياه «قيمة الإيصال»
// (لأن المستحق فيها بيساوي صفر لما يبقى فيه رصيد داين، وده مش معناه إن مفيش فاتورة).
const amountOf = (provider, d) => {
  if (!d) return null;
  return d.due ?? d.total ?? null; // المستحق اللي البوابة بتقوله — مش قيمة الإيصال ولا الرصيد
};

const accountOut = (a) => {
  const data = a.data || null;
  const amount = amountOf(a.provider, data);
  const settled = !!a.settled_at;
  return {
    id: a.id, provider: a.provider, label: a.label, note: a.note || '',
    has_ref: !!a.ref, amount, due: amount, receipt: data ? (data.receipt ?? null) : null, data,
    state: !a.ref ? (a.note ? 'blocked' : 'need_ref') : (a.error ? 'error' : data ? 'ok' : 'ready'),
    settled_at: a.settled_at || null, mismatch: !!a.mismatch,
    settled: settled && !a.mismatch && amount != null && Number(a.settled_amount) === Number(amount),
    fetched_at: a.fetched_at || null, error: a.error || '',
  };
};

async function refreshAccount(user, a) {
  if (!a.ref) return accountOut(a);
  let data = null, error = '';
  try {
    data = await billfetch.PROVIDERS[a.provider](a.ref);
  } catch (e) {
    error = e instanceof billfetch.BillError ? e.message : 'مش قادر أقرا رد البوابة';
  }
  const row = await one(`UPDATE bill_accounts SET data=$2::jsonb, error=$3, fetched_at=CASE WHEN $2::jsonb IS NULL THEN fetched_at ELSE now() END,
      checked_at=now() WHERE id=$1 RETURNING *`, a.id, data ? JSON.stringify(data) : null, error);
  return accountOut(await settleCheck(row));
}

// بعد كل استعلام: فاتورة جديدة تفتح الحساب تاني، والباقي اللي اتسدد وبوابة لسه بتقول فيه
// مبلغ بيتعلّم «مختلف» — البرنامج مايكدبش عليه ويخليه يبص بنفسه.
async function settleCheck(a) {
  if (!a.settled_at || !a.data) return a;
  const amount = amountOf(a.provider, a.data);
  const month = a.data.month || '';
  const newBill = (month && a.settled_month && month !== a.settled_month)
    || (amount != null && Number(a.settled_amount) !== Number(amount));
  if (newBill) {
    await q('UPDATE bill_accounts SET settled_at=NULL, settled_amount=NULL, settled_month=NULL, mismatch=false WHERE id=$1', a.id);
    return one('SELECT * FROM bill_accounts WHERE id=$1', a.id);
  }
  const mismatch = amount != null && Number(amount) > 0;
  if (mismatch !== !!a.mismatch) await q('UPDATE bill_accounts SET mismatch=$2 WHERE id=$1', a.id, mismatch);
  return one('SELECT * FROM bill_accounts WHERE id=$1', a.id);
}

route('POST', '/api/bills/accounts/:id/settle', {}, async ({ user, params, body }) => {
  const a = await one('SELECT * FROM bill_accounts WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!a) throw bad('الحساب مش موجود');
  if (body.undo) {
    await q('UPDATE bill_accounts SET settled_at=NULL, settled_amount=NULL, settled_month=NULL, mismatch=false WHERE id=$1', a.id);
    return { account: accountOut(await one('SELECT * FROM bill_accounts WHERE id=$1', a.id)) };
  }
  const amount = amountOf(a.provider, a.data);
  const row = await one(`UPDATE bill_accounts SET settled_at=now(), settled_amount=$2, settled_month=$3, mismatch=false
      WHERE id=$1 RETURNING *`, a.id, amount == null ? null : Number(amount), (a.data && a.data.month) || '');
  return { account: accountOut(row) };
});

route('GET', '/api/bills/accounts', {}, async ({ user }) => ({ accounts: (await billAccountsFor(user)).map(accountOut) }));

route('POST', '/api/bills/accounts/:id/ref', {}, async ({ user, params, body }) => {
  const digits = String(body.ref || '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 20) throw bad('الرقم مش مظبوط');
  const a = await one('SELECT * FROM bill_accounts WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!a) throw bad('الحساب مش موجود');
  await q('UPDATE bill_accounts SET ref=$2, note=$3, error=$4 WHERE id=$1', a.id, digits, a.note && a.provider === 'water' && a.note.includes('القومي') ? a.note : '', '');
  const fresh = await one('SELECT * FROM bill_accounts WHERE id=$1', a.id);
  return refreshAccount(user, fresh);
});

route('DELETE', '/api/bills/accounts/:id/ref', {}, async ({ user, params }) => {
  await q('DELETE FROM bill_accounts WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  return { ok: true };
});

route('POST', '/api/bills/accounts/:id/refresh', {}, async ({ user, params }) => {
  const a = await one('SELECT * FROM bill_accounts WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!a) throw bad('الحساب مش موجود');
  return { account: await refreshAccount(user, a) };
});

route('POST', '/api/bills/accounts/refresh', {}, async ({ user }) => {
  const out = [];
  for (const a of await billAccountsFor(user)) out.push(await refreshAccount(user, a));
  return { accounts: out };
});

async function billsPass() {
  const houses = await all('SELECT DISTINCT household_id FROM bill_accounts WHERE ref IS NOT NULL');
  for (const h of houses) {
    const rows = await all('SELECT * FROM bill_accounts WHERE household_id=$1 AND ref IS NOT NULL', h.household_id);
    for (const a of rows) {
      try { await refreshAccount({ household_id: h.household_id }, a); } catch (e) { console.error('bill refresh failed:', e.message); }
    }
  }
}

async function billsSoon(user) {
  const today = cairo(); const month = thisMonth();
  const out = [];
  for (const b of await billsFor(user)) {
    for (const period of [shiftMonth(month, -1), month]) {
      if (!billApplies(b, period)) continue;
      const paid = await one('SELECT 1 x FROM bill_payments WHERE bill_id=$1 AND period=$2', b.id, period);
      if (paid) continue;
      const due = billDueDate(b, period);
      const diff = dayDiff(due, today);
      if (diff > 3) continue;
      out.push({ id: b.id, title: b.title, category: b.category, due_date: due, period, days: diff, amount: b.expected == null ? null : fromP(b.expected), late: diff < 0 });
    }
  }
  return out.sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 6);
}

// تذكيرات الفاتورة: قبل معادها بـN أيام، ويوم المعاد، وصباح اليوم اللي بعده لو لسه مادفعتهاش
const billReminders = (b, period) => {
  const due = billDueDate(b, period);
  const out = [];
  const rd = Math.max(0, Number(b.remind_days) || 0);
  if (rd > 0) out.push({ date: shiftDate(due, -rd), kind: 'pre', due });
  out.push({ date: due, kind: 'due', due });
  out.push({ date: shiftDate(due, 1), kind: 'late', due });
  return out;
};
const BILL_REMIND_AT = '09:00';
const BILL_GRACE_MIN = 180;

// ---------- تنبيهات السيرفر: نفس أرقام الشاشة، بس بقرار ----------
// التنبيه بييجي مرة واحدة لكل مشكلة، وبيفضل ساكت لحد ما تتحل، وساعتها «رجع طبيعي» مرة واحدة.
// الحالة محفوظة في الداتابيز (alert_state) عشان إعادة تشغيل البرنامج ماتبعتش نفس المشكلة تاني.
const jsonOr = (v, def) => { try { const x = JSON.parse(String(v)); return x && typeof x === 'object' ? x : def; } catch { return def; } };
const alertSettings = async (uid) => alerts.normalise(jsonOr(await pref(uid, 'alerts', '{}'), {}));

async function alertStateFor(householdId) {
  const rows = await all('SELECT key, kind, active, since, streak, notified, title, body, severity FROM alert_state WHERE household_id=$1', householdId);
  const out = {};
  for (const r of rows) out[r.key] = { ...r, since: r.since instanceof Date ? r.since.toISOString() : String(r.since) };
  return out;
}

// دورة واحدة: بتقرا السيرفر، بتقرر، بتحفظ الحالة، وبتبعت اللي لازم يتبعت
async function alertPassOne(u, { persist = true, send = true } = {}) {
  const settings = await alertSettings(u.id);
  if (!settings.on) {
    if (persist) await q('DELETE FROM alert_state WHERE household_id=$1', u.household_id);
    return { problems: [], sent: 0, off: true };
  }
  const status = await monitor.serverStatus();
  const prev = await alertStateFor(u.household_id);
  const res = alerts.evaluate({ status, state: prev, settings, allowed: control.ALLOWED, now: Date.now() });
  if (persist) {
    await q('DELETE FROM alert_state WHERE household_id=$1', u.household_id);
    for (const [key, row] of Object.entries(res.state)) {
      await q(`INSERT INTO alert_state (household_id,key,kind,active,since,streak,notified,title,body,severity,updated_at)
               VALUES ($1,$2,$3,$4,$5::timestamptz,$6,$7,$8,$9,$10,now())
               ON CONFLICT (household_id,key) DO UPDATE SET kind=excluded.kind, active=excluded.active, since=excluded.since,
                 streak=excluded.streak, notified=excluded.notified, title=excluded.title, body=excluded.body,
                 severity=excluded.severity, updated_at=now()`,
        u.household_id, key, row.kind || 'other', !!row.active, row.since || new Date().toISOString(), row.streak || 0, !!row.notified, row.title || '', row.body || '', row.severity || 'warn');
    }
    await setPref(u.id, 'alerts_meta', JSON.stringify({ at: new Date().toISOString(), ok: !!(status && status.ok === true), backup: !!(status && status.backup), ts: status && status.ts ? Number(status.ts) : null }));
  }
  let sent = 0;
  for (const n of res.notices) {
    if (!send) { console.log('alert (no push)', n.key, n.title); continue; }
    sent += await pushTo(u.id, { title: n.title, body: n.body, url: n.url });
    console.log('alert sent', n.key, n.title, new Date().toISOString());
  }
  return { problems: res.problems.map((p) => ({ key: p.key, kind: p.kind, title: p.title, body: p.body, severity: p.severity, since: p.since })), sent };
}

async function alertPass() {
  const owners = await all("SELECT * FROM users WHERE role='owner' AND NOT locked");
  let total = 0;
  for (const u of owners) total += (await alertPassOne(u)).sent;
  return total;
}

route('GET', '/api/alerts', { owner: true }, async ({ user }) => {
  const settings = await alertSettings(user.id);
  const rows = await all(`SELECT key, kind, title, body, severity, since, notified FROM alert_state WHERE household_id=$1 AND active ORDER BY since`, user.household_id);
  const meta = jsonOr(await pref(user.id, 'alerts_meta', '{}'), {});
  const status = await monitor.serverStatus();
  return {
    settings,
    problems: rows.map((r) => ({ ...r, since: r.since instanceof Date ? r.since.toISOString() : String(r.since) })),
    meta,
    allowed: control.ALLOWED,
    // الشاشة بتقول بصراحة: لو النود القديم لسه في n8n، عمر الباكاب مش بيوصل، فتنبيهه مش شغال
    backup_reported: !!(status && status.ok === true && status.backup),
  };
});

route('PUT', '/api/alerts', { owner: true }, async ({ user, body }) => {
  const settings = alerts.normalise(body && body.settings);
  await setPref(user.id, 'alerts', JSON.stringify(settings));
  // الإعدادات دي بتغيّر امتى الموبايل يصحى، فبتتكتب في سجل المراجعة زي أي إعداد تحكم
  await audit(user, 'alerts_settings', 'server', JSON.stringify(settings).slice(0, 280), '');
  return { settings };
});

// فحص فوري من الشاشة: بيقرا السيرفر دلوقتي وبيقول المشاكل، من غير ما يبعت تنبيهات مكررة
route('POST', '/api/alerts/check', { owner: true }, async ({ user }) => {
  // بيحفظ الحالة (عشان عدّاد القراءات يكمّل) بس مابيبعتش تنبيهات: اللي بيبعت هو الدورة كل دقيقتين
  const r = await alertPassOne(user, { persist: true, send: false });
  return r;
});


route('GET', '/api/adhkar', {}, ({ query }) => {
  const part = query.part === 'morning' || query.part === 'evening' ? query.part : adhkarPart();
  return { part, items: ADHKAR[part], times: solarToday(), source: ADHKAR_SOURCE };
});

// her private screen: only her own private routines, and only she can flip the sharing switch

// ---------- appointments: the week's appointments, and a note the other one gets told about ----------
// A note on an appointment is pushed to the other person in the household; when they open the
// appointments screen the app marks it seen, and that push goes back to whoever wrote it.
const SCHED_KINDS = ['training', 'nursery', 'other'];
// عنوان موعد الامتحان: «امتحان أحمد — ...». التذكير بتاعه عنوانه «تذكير: امتحان ...» فمابيتأثرش.
const EXAM_TITLE = /^امتحان\s/;
// on_date: الموعد اللي بيوم واحد (امتحان) مالوش أيام أسبوع، فالتاريخ هو اللي بيقول إمتى
const schedOut = (r) => ({ id: r.id, title: r.title, kind: r.kind, days: r.days, start: r.start_time, end: r.end_time, place: r.place, active: r.active, who: r.user_id ? r.who : null, on_date: r.on_date || null });

route('GET', '/api/appointments', {}, async ({ user }) => {
  const rows = await all(`SELECT s.*, to_char(s.start_time,'HH24:MI') AS start_time, to_char(s.end_time,'HH24:MI') AS end_time, to_char(s.on_date,'YYYY-MM-DD') AS on_date, u.name AS who
    FROM schedules s LEFT JOIN users u ON u.id=s.user_id
    WHERE s.household_id=$1 ORDER BY s.active DESC, s.start_time, s.id`, user.household_id);
  const notes = await all(`SELECT n.id, n.schedule_id, n.author_id, n.body, to_char(n.created_at,'YYYY-MM-DD"T"HH24:MI:SSOF') AS at,
      (n.seen_at IS NOT NULL) AS seen, u.name AS author
    FROM appointment_notes n JOIN users u ON u.id=n.author_id
    WHERE n.household_id=$1 ORDER BY n.created_at DESC LIMIT 200`, user.household_id);
  const people = await all('SELECT id, name FROM users WHERE household_id=$1 ORDER BY id', user.household_id);
  const others = people.filter((p) => p.id !== user.id).map((p) => p.id);
  const devices = others.length ? (await one('SELECT count(*)::int c FROM push_subs WHERE user_id = ANY($1::int[])', others)).c : 0;
  return {
    items: rows.map((r) => ({ ...schedOut(r), notes: notes.filter((n) => n.schedule_id === r.id).map((n) => ({ ...n, mine: n.author_id === user.id })) })),
    people, others: others.length, other_devices: devices, me: user.id,
  };
});
route('POST', '/api/appointments', {}, async ({ user, body }) => {
  const kind = SCHED_KINDS.includes(body.kind) ? body.kind : 'other';
  // on_date اختياري: موعد بيوم معيّن مش كل أسبوع
  const onDate = body.on_date ? mealDay(body.on_date) : null;
  // موعد «مرة واحدة» مالوش أيام أسبوع، فقايمة الأيام بتفضل فاضية بدل ما dayList يرفضها
  const r = await one(`INSERT INTO schedules (household_id,user_id,kind,title,days,start_time,end_time,place,on_date)
    VALUES ($1,$2,$3,$4,$5::text[],$6,$7,$8,$9) RETURNING id`,
    user.household_id, body.user_id ? Number(body.user_id) : null, kind, str(body.title, 120), onDate ? [] : dayList(body.days),
    clock(body.start), body.end ? clock(body.end) : null, String(body.place || '').slice(0, 80), onDate);
  return { id: r.id };
});
route('PATCH', '/api/appointments/:id', {}, async ({ user, params, body }) => {
  const s = await one('SELECT * FROM schedules WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!s) throw new HttpError(404, 'الموعد مش موجود');
  if (body.title) await q('UPDATE schedules SET title=$1 WHERE id=$2', str(body.title, 120), s.id);
  if (body.kind && SCHED_KINDS.includes(body.kind)) await q('UPDATE schedules SET kind=$1 WHERE id=$2', body.kind, s.id);
  if (body.start) await q('UPDATE schedules SET start_time=$1 WHERE id=$2', clock(body.start), s.id);
  if ('end' in body) await q('UPDATE schedules SET end_time=$1 WHERE id=$2', body.end ? clock(body.end) : null, s.id);
  // أيام فاضية مع on_date = موعد «مرة واحدة»، مش خطأ: بنحفظ الأيام بس لما يكون فيه أيام فعلًا
  if (Array.isArray(body.days) ? body.days.length > 0 : !!body.days) await q('UPDATE schedules SET days=$1::text[] WHERE id=$2', [dayList(body.days), s.id]);
  if ('place' in body) await q('UPDATE schedules SET place=$1 WHERE id=$2', String(body.place || '').slice(0, 80), s.id);
  if ('user_id' in body) await q('UPDATE schedules SET user_id=$1 WHERE id=$2', body.user_id ? Number(body.user_id) : null, s.id);
  // مرة واحدة ↔ كل أسبوع: on_date موجود = موعد بيوم واحد (وأيامه بتتفضى)، وnull = رجع أسبوعي
  if ('on_date' in body) {
    const d = body.on_date ? mealDay(String(body.on_date)) : null;
    await q('UPDATE schedules SET on_date=$1 WHERE id=$2', d, s.id);
    if (d) await q("UPDATE schedules SET days='{}'::text[] WHERE id=$1", s.id);
  }
  return { ok: true };
});
route('DELETE', '/api/appointments/:id', {}, async ({ user, params, query, ip }) => {
  const s = await one('SELECT id, title, active FROM schedules WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!s) throw new HttpError(404, 'الموعد مش موجود');
  // purge: مسح نهائي لموعد ملغي خلاص (مش لموعد شغال) — عشان قايمة «ملغية» ماتبقاش مقبرة
  if (String(query.purge || '') === '1') {
    if (s.active) throw new HttpError(400, 'الموعد لسه شغال — الغيه الأول وبعدين امسحه');
    await q('DELETE FROM schedules WHERE id=$1 AND household_id=$2 AND active=false', s.id, user.household_id);
    await audit(user, 'appointment_purge', s.title, 'اتمسح نهائي', ip);
    return { ok: true, purged: true };
  }
  await q('UPDATE schedules SET active=false WHERE id=$1', s.id);
  return { ok: true };
});
route('POST', '/api/appointments/:id/notes', {}, async ({ user, params, body }) => {
  const s = await one('SELECT id, title FROM schedules WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!s) throw new HttpError(404, 'الموعد مش موجود');
  const text = str(body.body, 300);
  const r = await one('INSERT INTO appointment_notes (household_id,schedule_id,author_id,body) VALUES ($1,$2,$3,$4) RETURNING id',
    user.household_id, s.id, user.id, text);
  const others = await all('SELECT id FROM users WHERE household_id=$1 AND id<>$2', user.household_id, user.id);
  let devices = 0;
  for (const o of others) devices += await pushTo(o.id, notePayload(s.title, text));
  // told: how many people the note was addressed to; devices: how many phones it actually reached
  return { id: r.id, told: others.length, devices };
});
route('POST', '/api/notes/:id/seen', {}, async ({ user, params }) => {
  const n = await one('SELECT * FROM appointment_notes WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!n) throw new HttpError(404, 'الملاحظة مش موجودة');
  if (n.author_id === user.id || n.seen_at) return { ok: true, devices: 0 };
  await q('UPDATE appointment_notes SET seen_at=now(), seen_by=$1 WHERE id=$2', user.id, n.id);
  const s = await one('SELECT title FROM schedules WHERE id=$1', n.schedule_id);
  const devices = await pushTo(n.author_id, seenPayload((s && s.title) || 'موعد', n.body));
  return { ok: true, devices };
});

// ---------- الاحتياجات: things to buy, apart from the monthly needs list ----------
const wantOut = (w) => ({ id: w.id, title: w.title, est: fromP(w.est), status: w.status, paid_via: w.paid_via,
  paid_amount: fromP(w.paid_amount), months: w.months, at: w.at, who: w.who });
route('GET', '/api/wants', {}, async ({ user }) => {
  const rows = await all(`SELECT w.*, to_char(w.created_at,'YYYY-MM-DD') AS at, u.name AS who FROM wants w
    LEFT JOIN users u ON u.id=w.done_by WHERE w.household_id=$1 ORDER BY w.created_at DESC, w.id DESC`, user.household_id);
  const items = rows.map(wantOut);
  return { open: items.filter((w) => w.status === 'open'), done: items.filter((w) => w.status === 'done'), cancelled: items.filter((w) => w.status === 'cancelled') };
});
route('POST', '/api/wants', {}, async ({ user, body }) => {
  const est = body.est === '' || body.est == null ? 0 : toP(body.est);
  if (est == null || est < 0) throw bad('التكلفة المتوقعة مش مظبوطة');
  const r = await one('INSERT INTO wants (household_id,title,est,created_by) VALUES ($1,$2,$3,$4) RETURNING id',
    user.household_id, str(body.title, 120), est, user.id);
  return { id: r.id };
});
route('PATCH', '/api/wants/:id', {}, async ({ user, params, body }) => {
  const w = await one('SELECT * FROM wants WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!w) throw new HttpError(404, 'الحاجة مش موجودة');
  if (body.title) await q('UPDATE wants SET title=$1 WHERE id=$2', str(body.title, 120), w.id);
  if ('est' in body) { const est = body.est === '' || body.est == null ? 0 : toP(body.est); if (est == null || est < 0) throw bad('التكلفة مش مظبوطة'); await q('UPDATE wants SET est=$1 WHERE id=$2', est, w.id); }
  if (body.status === 'open') await q("UPDATE wants SET status='open', done_at=NULL, done_by=NULL, paid_via=NULL, paid_amount=NULL, months=NULL WHERE id=$1", w.id);
  if (body.status === 'cancelled') await q("UPDATE wants SET status='cancelled' WHERE id=$1", w.id);
  return { ok: true };
});
route('DELETE', '/api/wants/:id', {}, async ({ user, params }) => {
  const w = await one('SELECT id FROM wants WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!w) throw new HttpError(404, 'الحاجة مش موجودة');
  await q('DELETE FROM wants WHERE id=$1', w.id);
  return { ok: true };
});
// bought: cash, an instalment on the credit card (a new line in شهري), or out of the invested amount
route('POST', '/api/wants/:id/buy', {}, async ({ user, params, body }) => {
  const w = await one('SELECT * FROM wants WHERE id=$1 AND household_id=$2', Number(params.id), user.household_id);
  if (!w) throw new HttpError(404, 'الحاجة مش موجودة');
  const via = ['cash', 'instalment', 'invested'].includes(body.via) ? body.via : 'cash';
  const total = body.amount === '' || body.amount == null ? w.est : toP(body.amount);
  if (total == null || total <= 0) throw bad('اكتب المبلغ اللي اتشريت بيه');
  let plan = null;
  if (via === 'instalment') {
    const months = Math.max(1, Math.min(60, Number(body.months) || 1));
    const month = thisMonth();
    const p = await ensurePlan(user.household_id, month);
    const per = Math.max(1, Math.round(total / months));
    const pos = (await one('SELECT coalesce(max(position),0)+10 AS p FROM plan_items WHERE plan_id=$1 AND parent_id IS NULL', p.id)).p;
    const item = await one(`INSERT INTO plan_items (plan_id,section,label,amount,kind,position,remaining_count,remaining_amount)
      VALUES ($1,'mine',$2,$3,'instalment',$4,$5,$6) RETURNING id`, p.id, str(w.title, 120), per, pos, months, total);
    plan = { month, item_id: item.id, per: fromP(per), months };
  } else if (via === 'invested') {
    const acc = await one("SELECT * FROM accounts WHERE user_id=$1 AND kind='invest' ORDER BY id LIMIT 1", user.id);
    if (!acc) throw bad('مفيش حساب استثمار. اعمل واحد من شهري الأول (حساب نوعه استثمار).');
    await q('UPDATE accounts SET balance=GREATEST(0, balance-$1) WHERE id=$2', total, acc.id);
  }
  await q(`UPDATE wants SET status='done', done_at=now(), done_by=$1, paid_via=$2, paid_amount=$3, months=$4 WHERE id=$5`,
    user.id, via, total, via === 'instalment' ? (Number(body.months) || 1) : null, w.id);
  return { ok: true, plan };
});

// ---------- شهري: one plan a month, the household's lines, and what is left ----------
// الأقسام اللي بتتعرض في «مصروفات شهرية»: الصدقة والبيت ومصروفات محمد،
// والكريديت كارد والجمعية كل واحد في كارت لوحده (طلبه).
const PLAN_SECTIONS = [['charity', 'الصدقة'], ['home', 'مصروف البيت'], ['mine', 'مصروفات محمد'],
  ['credit', 'الكريديت كارد'], ['jam3eya', 'الجمعية']];
// البند بيتحط في كارت الكريديت/الجمعية حسب اسمه، مش حسب القسم اللي اتخزن فيه:
// البنود القديمة متسجّلة في «مصروفات محمد»، ومش هنعيد كتابة صفوفه في الداتابيز عشان تتقسم.
const planBucket = (i) => {
  if (i.kind === 'instalment' && /كريديت/.test(i.label || '')) return 'credit';
  if (i.kind === 'instalment' && /جمعية/.test(i.label || '')) return 'jam3eya';
  return i.section;
};
// the month he wrote out, in piasters; kind, and the boxes under a line
const PLAN_TEMPLATE = [
  ['charity', 'صدقة', 250000, 'fixed', []],
  ['home', 'لحمة', 150000, 'fixed', []],
  ['home', 'فراخ', 100000, 'fixed', []],
  ['home', 'سمك', 100000, 'fixed', []],
  ['home', 'حضانة عبدالله', 70000, 'fixed', []],
  ['home', 'أبونيه أحمد', 65000, 'fixed', []],
  ['home', 'المرافق', 50000, 'group', [['مياه', 0], ['غاز', 0], ['كهرباء', 0]]],
  ['home', 'فلوس الأربع أسابيع', 280000, 'group', [['الأسبوع الأول', 70000], ['الأسبوع التاني', 70000], ['الأسبوع التالت', 70000], ['الأسبوع الرابع', 70000]]],
  ['home', 'دار', 30000, 'fixed', []],
  ['mine', 'بنزين عربية', 100000, 'fixed', []],
  ['mine', 'فاتورة WE', 80000, 'fixed', []],
  ['mine', 'قرآن محمد', 45000, 'fixed', []],
  ['mine', 'كافيتيريا محمد', 20000, 'fixed', []],
  ['mine', 'قسط الكريديت كارد', 166500, 'instalment', []],
  ['mine', 'قسط الجمعية', 200000, 'instalment', []],
];
const PLAN_INSTALMENTS = { 'قسط الكريديت كارد': [2, 333000], 'قسط الجمعية': [4, 800000] };

async function ensurePlan(hid, month) {
  let p = await one('SELECT * FROM plan_months WHERE household_id=$1 AND month=$2', hid, month);
  if (!p) {
    await q('INSERT INTO plan_months (household_id,month) VALUES ($1,$2) ON CONFLICT (household_id,month) DO NOTHING', hid, month);
    p = await one('SELECT * FROM plan_months WHERE household_id=$1 AND month=$2', hid, month);
  }
  if (!p) throw new Error('plan row missing');
  const count = (await one('SELECT count(*)::int c FROM plan_items WHERE plan_id=$1', p.id)).c;
  if (count) return p;
  // ممنوع نسخ شهر قبل ديسمبر ٢٠٢٦: الشهور دي اتشالت، ولو رجعت بأي شكل مش هتتنقل لشهر جديد
  const prev = await one('SELECT * FROM plan_months WHERE household_id=$1 AND month < $2 AND month >= $3 ORDER BY month DESC LIMIT 1', hid, month, MONEY_CUTOFF);
  if (prev) {
    // a new month starts as a copy of the last one: same lines, nothing paid yet, instalments one down
    // البنود اللي اتعلّمت «مرة واحدة» مابتتنقلش للشهر الجديد؛ الباقي بيتنسخ زي ما هو
    const rows = await all('SELECT * FROM plan_items WHERE plan_id=$1 AND cancelled=false AND once_only=false ORDER BY parent_id NULLS FIRST, position, id', prev.id);
    const map = new Map();
    for (const r of rows) {
      if (r.kind === 'instalment') {
        const left = (r.remaining_count ?? 1) - 1;
        if (left <= 0) continue;
        const ins = await one(`INSERT INTO plan_items (plan_id,section,label,amount,kind,position,remaining_count,remaining_amount)
          VALUES ($1,$2,$3,$4,'instalment',$5,$6,$7) RETURNING id`,
          p.id, r.section, r.label, r.amount, r.position, left, r.remaining_amount == null ? null : Math.max(0, Number(r.remaining_amount) - Number(r.amount)));
        map.set(r.id, ins.id);
        continue;
      }
      const parentId = r.parent_id ? map.get(r.parent_id) : null;
      if (r.parent_id && !parentId) continue;
      const ins = await one(`INSERT INTO plan_items (plan_id,section,label,amount,kind,parent_id,position) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        p.id, r.section, r.label, r.amount, r.kind, parentId, r.position);
      map.set(r.id, ins.id);
    }
  } else {
    let pos = 0;
    for (const [section, label, amount, kind, children] of PLAN_TEMPLATE) {
      pos += 10;
      const inst = PLAN_INSTALMENTS[label];
      const parent = await one(`INSERT INTO plan_items (plan_id,section,label,amount,kind,position,remaining_count,remaining_amount)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        p.id, section, label, amount, kind, pos, inst ? inst[0] : null, inst ? inst[1] : null);
      let cpos = 0;
      for (const [clabel, camount] of children) { cpos += 10; await q('INSERT INTO plan_items (plan_id,section,label,amount,kind,parent_id,position) VALUES ($1,$2,$3,$4,$5,$6,$7)', p.id, section, clabel, camount, 'child', parent.id, cpos); }
    }
  }
  return p;
}
// what a month actually consumes: a group counts the boxes he filled, everything else its amount
function planSpend(items) {
  const kids = items.filter((i) => i.parent_id);
  const n = (v) => Number(v || 0); // bigint columns come back from pg as strings
  let total = 0;
  for (const it of items) {
    if (it.parent_id || it.cancelled) continue;
    if (it.kind === 'group') {
      // the line costs its amount; a box that was paid short leaves the difference behind
      const box = kids.filter((k) => k.parent_id === it.id && !k.cancelled);
      const saved = box.reduce((s, k) => (k.paid == null ? s : s + Math.max(0, n(k.amount) - n(k.paid))), 0);
      total += Math.max(0, n(it.amount) - saved);
    } else total += it.paid != null ? n(it.paid) : n(it.amount);
  }
  return total;
}
async function planCarry(hid, month) {
  const months = await all('SELECT * FROM plan_months WHERE household_id=$1 AND month < $2 AND month >= $3 ORDER BY month', hid, month, MONEY_CUTOFF);
  let carry = 0;
  for (const m of months) {
    const items = await all('SELECT * FROM plan_items WHERE plan_id=$1', m.id);
    carry = Number(m.salary) + carry - planSpend(items);
  }
  return carry;
}
async function planOut(user, month) {
  const hid = user.household_id;
  const p = await ensurePlan(hid, month);
  const items = await all('SELECT * FROM plan_items WHERE plan_id=$1 ORDER BY position, id', p.id);
  const carry = await planCarry(hid, month);
  // الجمعية: نفس مصدر تاب الجمعية بالظبط (نفس الدالة اللي الشاشة بتستخدمها)،
  // فمفيش رقمين مختلفين لنفس الحاجة.
  const rots = [];
  for (const r of await rotationsFor(user)) rots.push(await rotationOut(r, cairo()));
  const activeRots = rots.filter((r) => r.active);
  const jamMonthly = activeRots.reduce((s2, r) => s2 + Number(r.share || 0), 0);   // بالجنيه (زي تاب الجمعية)
  const jamMonthlyP = activeRots.reduce((s2, r) => s2 + Math.round(Number(r.share || 0) * 100), 0);   // بالقروش
  const sections = PLAN_SECTIONS.map(([key, label]) => {
    // الجمعية: بند واحد لكل جمعية شغالة، بالمبلغ اللي جاي من تاب الجمعية
    const autoRows = key !== 'jam3eya' ? [] : activeRots.map((r) => ({
      id: null, auto: true, label: r.name, amount: Number(r.share || 0), kind: 'auto', paid: null, cancelled: false,
      once_only: false, remaining_count: null, remaining_amount: null, boxes: [],
      next: r.next ? r.next.date : null, mine: !!(r.next && r.next.mine), paid_count: r.paid_count, remaining: r.remaining,
    }));
    // بند «قسط الجمعية» اليدوي بيتشال وهو شغال على جمعية حقيقية — عشان مايتحسبش مرتين
    const manual = items.filter((i) => planBucket(i) === key && !i.parent_id)
      .filter((i) => !(key === 'jam3eya' && activeRots.length && i.kind === 'instalment'));
    const top = manual;
    const rows = top.map((i) => ({
      id: i.id, label: i.label, amount: fromP(i.amount), kind: i.kind, paid: fromP(i.paid), cancelled: i.cancelled,
      once_only: !!i.once_only,
      bought: !!i.bought,   // علامة «اتجابت» — مابتغيّرش أي مبلغ
      remaining_count: i.remaining_count, remaining_amount: fromP(i.remaining_amount),
      boxes: items.filter((k) => k.parent_id === i.id).map((k) => ({ id: k.id, label: k.label, amount: fromP(k.amount), paid: fromP(k.paid), cancelled: k.cancelled })),
    }));
    const num = (v) => Number(v || 0);
    const autoP = key === 'jam3eya' ? jamMonthlyP : 0;   // بالقروش، زي باقي الحساب
    const total = autoP + top.filter((i) => !i.cancelled).reduce((s, i) => {
      if (i.kind === 'group') { const box = items.filter((k) => k.parent_id === i.id && !k.cancelled); const saved = box.reduce((x, k) => (k.paid == null ? x : x + Math.max(0, num(k.amount) - num(k.paid))), 0); return s + Math.max(0, num(i.amount) - saved); }
      return s + (i.paid != null ? num(i.paid) : num(i.amount));
    }, 0);
    return { key, label, rows: [...autoRows, ...rows], auto_rows: autoRows.length, total: fromP(total) };
  });
  // الإجمالي: بنشيل بند «قسط الجمعية» اليدوي لما فيه جمعية حقيقية (متحسبش مرتين)،
  // وبنحط مكانه مجموع الجمعيات من تاب الجمعية
  const skipManualJam = activeRots.length > 0;
  const countedItems = skipManualJam ? items.filter((i) => !(planBucket(i) === 'jam3eya' && i.kind === 'instalment')) : items;
  const spend = planSpend(countedItems) + jamMonthlyP;
  const salary = fromP(p.salary);
  const carryN = Number(carry) || 0;
  return {
    month, salary, carry: fromP(carry), sections,
    // ملخص الجمعية زي ما تاب الجمعية بيحسبه — نفس الأرقام بالظبط
    // (شريك/فاضل/صافي من rotationOut أصلاً بالجنيه — مش قروش، فمفيش تحويل تاني)
    rotations: {
      count: activeRots.length, monthly: jamMonthly,
      remaining: activeRots.reduce((s2, r) => s2 + Number(r.remaining || 0), 0),
      net: activeRots.reduce((s2, r) => s2 + Number(r.net || 0), 0),
    },
    total: fromP(spend), net: fromP(Number(p.salary) + carryN - spend),
    has_prev: !!(await one('SELECT 1 x FROM plan_months WHERE household_id=$1 AND month < $2 AND month >= $3 LIMIT 1', hid, month, MONEY_CUTOFF)),
  };
}
route('GET', '/api/plan', {}, async ({ user, query }) => {
  const month = okMonth(query.month) ? query.month : thisMonth();
  return planOut(user, month);
});
route('POST', '/api/plan/salary', {}, async ({ user, body }) => {
  const month = okMonth(body.month) ? body.month : thisMonth();
  const p = await ensurePlan(user.household_id, month);
  const amount = body.amount === '' || body.amount == null ? 0 : toP(body.amount);
  if (amount == null || amount < 0) throw bad('المرتب مش مظبوط');
  await q('UPDATE plan_months SET salary=$1 WHERE id=$2', amount, p.id);
  return { ok: true, salary: fromP(amount) };
});
route('POST', '/api/plan/items', {}, async ({ user, body }) => {
  // الجمعية سجل واحد في جدول rotations (تاب الجمعية). بند يدوي في قسم الجمعية معناه
  // رقمين لنفس الحاجة، فبنرفضه ونقول الطريق الصح.
  if (body.section === 'jam3eya') throw bad('الجمعية بتتضاف من تاب الجمعية (أو من كارت الجمعية في مصروفات شهرية) — نفس السجل');
  // قسم مش معروف = رسالة مفهومة، مش 500 من قيد الداتابيز
  const knownSections = PLAN_SECTIONS.map(([k]) => k);
  if (body.section != null && body.section !== '' && !knownSections.includes(String(body.section))) {
    throw bad(`قسم مش معروف: ${String(body.section).slice(0, 30)} — الأقسام: ${knownSections.join('، ')}`);
  }
  const month = okMonth(body.month) ? body.month : thisMonth();
  const p = await ensurePlan(user.household_id, month);
  const section = knownSections.includes(String(body.section)) ? String(body.section) : 'home';
  const amount = body.amount === '' || body.amount == null ? 0 : toP(body.amount);
  if (amount == null || amount < 0) throw bad('المبلغ مش مظبوط');
  const kind = ['fixed', 'group', 'instalment'].includes(body.kind) ? body.kind : 'fixed';
  const pos = (await one('SELECT coalesce(max(position),0)+10 AS p FROM plan_items WHERE plan_id=$1 AND parent_id IS NULL', p.id)).p;
  const months = kind === 'instalment' ? Math.max(1, Math.min(120, Number(body.months) || 1)) : null;
  const r = await one(`INSERT INTO plan_items (plan_id,section,label,amount,kind,position,remaining_count,remaining_amount)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    p.id, section, str(body.label, 120), amount, kind, pos, months, months ? amount * months : null);
  return { id: r.id };
});
route('PATCH', '/api/plan/items/:id', {}, async ({ user, params, body }) => {
  const it = await one(`SELECT i.* FROM plan_items i JOIN plan_months m ON m.id=i.plan_id WHERE i.id=$1 AND m.household_id=$2`,
    Number(params.id), user.household_id);
  if (!it) throw new HttpError(404, 'البند مش موجود');
  if (body.label) await q('UPDATE plan_items SET label=$1 WHERE id=$2', str(body.label, 120), it.id);
  if ('amount' in body) { const a = body.amount === '' || body.amount == null ? 0 : toP(body.amount); if (a == null || a < 0) throw bad('المبلغ مش مظبوط'); await q('UPDATE plan_items SET amount=$1 WHERE id=$2', a, it.id); }
  if ('once_only' in body) await q('UPDATE plan_items SET once_only=$1 WHERE id=$2', body.once_only === true || body.once_only === 1 || body.once_only === '1', it.id);
  if ('paid' in body) {
    const paid = body.paid === '' || body.paid == null ? null : toP(body.paid);
    if (paid != null && (paid < 0 || paid > 1e11)) throw bad('المبلغ المدفوع مش مظبوط');
    await q('UPDATE plan_items SET paid=$1 WHERE id=$2', paid, it.id);
  }
  if ('remaining_count' in body) {
    const n = Math.max(0, Math.min(120, Number(body.remaining_count) || 0));
    await q('UPDATE plan_items SET remaining_count=$1, remaining_amount=$2 WHERE id=$3', n, it.amount * n, it.id);
  }
  if ('cancelled' in body) await q('UPDATE plan_items SET cancelled=$1 WHERE id=$2', !!body.cancelled, it.id);
  // علامة «اتجابت»: البند بيفضل بمبلغه، والعلامة بس اللي بتتغير
  if ('bought' in body) await q('UPDATE plan_items SET bought=$1 WHERE id=$2', body.bought === true || body.bought === 1 || body.bought === '1', it.id);
  return { ok: true };
});
route('DELETE', '/api/plan/items/:id', {}, async ({ user, params }) => {
  const it = await one(`SELECT i.id FROM plan_items i JOIN plan_months m ON m.id=i.plan_id WHERE i.id=$1 AND m.household_id=$2`,
    Number(params.id), user.household_id);
  if (!it) throw new HttpError(404, 'البند مش موجود');
  await q('DELETE FROM plan_items WHERE id=$1', it.id);
  return { ok: true };
});

// ---------- الميديا: MiniDLNA on the server, browsed from here, played by the browser itself ----------
// The server only asks MiniDLNA what is in a folder; the file itself is loaded by the phone from
// MiniDLNA's own address, so it plays at home and not from outside the house.
function errCode(e) {
  const seen = new Set(); const q = [e];
  while (q.length) {
    const x = q.shift();
    if (!x || typeof x !== 'object' || seen.has(x)) continue;
    seen.add(x);
    if (typeof x.code === 'string' && x.code) return x.code;
    for (const k of ['cause', 'errors']) { const v = x[k]; if (Array.isArray(v)) q.push(...v); else if (v) q.push(v); }
  }
  return '';
}
// the page never sees MiniDLNA's address: every file plays through this server, so it works over the
// Tailscale address from outside the house and MiniDLNA keeps its port on the LAN only
const mediaUrl = (id) => `/api/media/file/${encodeURIComponent(id)}`;
// اللي الشل بيشغّله في VLC: رابط موقّع مالوش علاقة بالكوكي
const streamUrl = (uid, id) => `/api/media/stream/${encodeURIComponent(id)}?t=${mediaToken(uid, id)}`;
const thumbUrl = (id) => `/api/media/thumb/${encodeURIComponent(id)}`;

// كوفر لكل فولدر: صورة واحدة من جوّه، مش كل حاجة. النداء الواحد بيدوّر على أول ٨ عناصر بس،
// والنتيجة بتتحفظ ١٠ دقايق، ففتح الصفحة تاني ما بيرجعش يزنّ على MiniDLNA ولا على اللابتوب.
const coverCache = new Map();
const COVER_TTL = 60 * 60e3;   // ساعة: الكوفر مش بيتغير، واللي بيتغير بيتحدّث في الخلفية
const COVER_MAX = 500;
// الكوفر بيدوّر جوه الفولدر لحد ما يلاقي حاجة تتفرج: صورة، وإلا فيديو ليه صورة مصغّرة،
// وإلا ينزل فولدر جوّه (مستويين بالكتير). المكتبة الحقيقية فولدرات جوه فولدرات، والنداء
// القديم كان بيبص على أول ٨ عناصر على المستوى الأول بس — فمعظم الفولدرات كانت بتطلع من
// غير صورة خالص، والكارت يبان كأنه فولدر فاضي.
const COVER_SUBDIRS = 3;                        // مانفترش الشجرة: ٣ فولدرات لكل مستوى
async function coverIn(id, depth, deadline) {
  if (Date.now() > deadline) return null;
  let items;
  try { ({ items } = await dlnaBrowse(id, { count: 12, timeout: 4000 })); } catch { return null; }
  const files = items.filter((i) => !i.is_dir);
  const isImg = (i) => i.kind === 'image' || String(i.mime || '').startsWith('image/');
  const img = files.find((i) => isImg(i) && i.thumb) || files.find(isImg);
  if (img) return { id: img.id, title: img.title, small: !!img.thumb };
  // فولدر أفلام: صورة الغلاف بتيجي من صورة الفيلم المصغّرة
  const vid = files.find((i) => i.thumb && (i.kind === 'video' || i.kind === 'audio'));
  if (vid) return { id: vid.id, title: vid.title, small: true };
  if (depth >= 2) return null;
  for (const d of items.filter((i) => i.is_dir).slice(0, COVER_SUBDIRS)) {
    if (Date.now() > deadline) break;
    const got = await coverIn(d.id, depth + 1, deadline);
    if (got) return got;
  }
  return null;
}
async function coverOf(id) {
  const hit = coverCache.get(id);
  if (hit && Date.now() - hit.at < COVER_TTL) return hit.cover;
  // كوفر قديم موجود؟ بنرجّعه فورًا وبنجدّده في الخلفية — الشاشة ما تستناش الشجرة تاني
  if (hit) {
    refreshCover(id);
    return hit.cover;
  }
  let cover = null;
  try { cover = await coverIn(id, 0, Date.now() + 4000); } catch { cover = null; }
  if (coverCache.size > COVER_MAX) coverCache.clear();
  coverCache.set(id, { cover, at: Date.now() });
  return cover;
}
const coverBusy = new Set();
function refreshCover(id) {
  if (coverBusy.has(id)) return;
  coverBusy.add(id);
  coverIn(id, 0, Date.now() + 4000)
    .then((cover) => { if (coverCache.size > COVER_MAX) coverCache.clear(); coverCache.set(id, { cover, at: Date.now() }); })
    .catch(() => {})
    .finally(() => coverBusy.delete(id));
}
// ٦ فولدرات في نفس الوقت: النداء الواحد لـMiniDLNA سريع، والحدّ القديم (٣) كان بيخلي ستة
// فولدرات يستنّوا بعض على التتابع
async function coversFor(ids) {
  const out = new Map(); let i = 0;
  await Promise.all(Array.from({ length: Math.min(6, ids.length) }, async () => {
    while (i < ids.length) { const k = i++; out.set(ids[k], await coverOf(ids[k])); }
  }));
  return out;
}
route('GET', '/api/media', {}, async ({ query, user }) => {
  if (!dlnaConfigured()) return { ok: false, why: 'الميديا مش متظبطة: MINIDLNA_URL فاضي في .env.', parent: '0', total: 0, items: [] };
  // MiniDLNA's own object ids are kept as they are: they can hold $ and spaces, and rewriting them
  // is how a folder ends up asking for an object that does not exist
  const parent = String(query.parent || '0').trim().slice(0, 200) || '0';
  try {
    const { items, total } = await dlnaBrowse(parent);
    // الفولدرات بتاخد كوفر من جوّاها، والملفات بتاخد لينكات السيرفر بتاعها
    const dirs = items.filter((i) => i.is_dir);
    const covers = dirs.length ? await coversFor(dirs.slice(0, 24).map((d) => d.id)) : new Map();
    return {
      ok: true, parent, total,
      items: items.map((i) => (i.is_dir
        ? { ...i, cover: covers.get(i.id) ? { ...covers.get(i.id), url: thumbUrl(covers.get(i.id).id) } : null }
        : { ...i, url: mediaUrl(i.id), stream: streamUrl(user.id, i.id), thumb: i.thumb ? thumbUrl(i.id) : null })),
    };
  } catch (e) {
    const c = errCode(e);
    const why = e.code === 'DLNA_OFF' ? 'الميديا مش متظبطة على السيرفر.'
      : c === 'ECONNREFUSED' || c === 'EHOSTUNREACH' || c === 'ENETUNREACH' ? 'MiniDLNA مش شغال، أو البورت ٨٢٠٠ مقفول على السيرفر.'
      : c === 'TimeoutError' || c === 'UND_ERR_CONNECT_TIMEOUT' ? 'MiniDLNA مش بيرد (اتأخر أكتر من ٨ ثواني).'
      : c === 'ENOTFOUND' ? 'عنوان MiniDLNA مش بيتحل.'
      : e.fault ? `MiniDLNA رفض الطلب: ${e.fault.code} ${e.fault.description}`
      : `مش قادر أقرا من MiniDLNA (${e.status || e.code || c || 'خطأ'}).`;
    return {
      ok: false, why, parent, total: 0, items: [],
      detail: e.fault ? `UPnP ${e.fault.code} · ${e.fault.description}` : '',
      debug: e.request ? { url: e.request.url, action: e.request.action, body: e.request.body } : null,
    };
  }
});

// the folder report, open from the phone so he never has to run a command for it: what each folder
// holds, how much space it takes and how new its newest file is. Read only, nothing is deleted.
route('GET', '/api/media/report', {}, async () => {
  if (!dlnaConfigured()) throw new HttpError(503, 'الميديا مش متظبطة على السيرفر');
  const rows = [];
  let budget = 120;                     // a folder tree can be huge: stop before it becomes a hang
  const walk = async (id, path, depth) => {
    if (depth > 4 || budget-- <= 0) return;
    let items;
    try { ({ items } = await dlnaBrowse(id, { count: 500, timeout: 6000 })); }
    catch (e) { rows.push({ path, error: e.fault ? `${e.fault.code} ${e.fault.description}` : e.message }); return; }
    const files = items.filter((i) => !i.is_dir);
    if (files.length) {
      const dates = files.map((f) => String(f.date || '')).filter(Boolean).sort();
      rows.push({ path, files: files.length, bytes: files.reduce((n, f) => n + (f.size || 0), 0),
        newest: dates.length ? dates[dates.length - 1].slice(0, 10) : '' });
    }
    for (const d of items.filter((i) => i.is_dir)) await walk(d.id, path + ' / ' + d.title, depth + 1);
  };
  await walk('0', 'الميديا', 0);
  return { ok: true, rows, files: rows.reduce((n, r) => n + (r.files || 0), 0), truncated: budget <= 0 };
});

// مصغّرات الشاشة: الصورة الواحدة بتتقرا من MiniDLNA مرة واحدة وبعدين تتحفظ في ذاكرة السيرفر.
// فولدر فيه ٣٠٠ صورة كان بيعمل ٦٠٠ رحلة (سؤال عن الملف + تنزيل الصورة) في كل مرة تفتحه؛
// دلوقتي أول مرة بس، وبعدها الصور بترجع من الذاكرة على طول.
const thumbCache = new Map();          // id → { buf, type, at }
const THUMB_TTL = 30 * 60e3, THUMB_MAX = 400, THUMB_BYTES_MAX = 96 * 1024 * 1024;
let thumbBytes = 0;
function thumbGet(id) {
  const hit = thumbCache.get(id);
  if (!hit) return null;
  if (Date.now() - hit.at > THUMB_TTL) { thumbBytes -= hit.buf.length; thumbCache.delete(id); return null; }
  return hit;
}
function thumbPut(id, buf, type) {
  if (!buf || !buf.length || buf.length > 6 * 1024 * 1024) return;
  while (thumbCache.size >= THUMB_MAX || thumbBytes + buf.length > THUMB_BYTES_MAX) {
    const [k, v] = thumbCache.entries().next().value || [];
    if (!k) break;
    thumbBytes -= v.buf.length; thumbCache.delete(k);
  }
  thumbBytes += buf.length;
  thumbCache.set(id, { buf, type, at: Date.now() });
}

// كوفر الفولدر: نفس مسار الملف بس بيطلب النسخة الصغيرة لو موجودة، وبيتخزن في الموبايل ساعة
route('GET', '/api/media/thumb/:id', {}, async ({ params, req, res }) => {
  const id = decodeURIComponent(params.id);
  const memo = thumbGet(id);
  if (memo) {
    res.writeHead(200, { 'Content-Type': memo.type, 'Content-Length': memo.buf.length, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    return res.end(memo.buf);
  }
  let got;
  try { got = await dlnaStream(id, { thumb: true, timeout: 15000 }); }
  catch (e) {
    if (e.code === 'DLNA_NOFILE') throw new HttpError(404, e.message);
    if (e.code === 'DLNA_OFF') throw new HttpError(503, 'الميديا مش متظبطة على السيرفر');
    throw new HttpError(502, e.message || 'مش قادر أجيب الصورة من MiniDLNA');
  }
  const up = got.res;
  const headers = {
    'Content-Type': up.headers.get('content-type') || got.item.mime || 'image/jpeg',
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  };
  const len = up.headers.get('content-length');
  // المصغّرات صغيرة: بنقراها مرة واحدة، بنحفظها، وبنبعتها كاملة — فإعادة فتح الفولدر مش بتنزّل حاجة
  if (!len || Number(len) <= 6 * 1024 * 1024) {
    try {
      const buf = Buffer.from(await up.arrayBuffer());
      thumbPut(id, buf, headers['Content-Type']);
      headers['Content-Length'] = buf.length;
      res.writeHead(200, headers);
      return res.end(buf);
    } catch { /* كمل بالبث العادي */ }
  }
  if (len) headers['Content-Length'] = len;
  res.writeHead(200, headers);
  if (!up.body) return res.end();
  Readable.fromWeb(up.body).pipe(res);
});

// ---------- رابط ستريم موقّع للمشغّل الأصلي ----------
// VLC جوه التطبيق مابيبعتش كوكيز، فالحق في الرابط نفسه: مربوط بالمستخدم وبالملف، وصلاحيته ٦ ساعات.
// التوكن مش بيتكتب في أي لوج (مفيش لوج للاستعلام أصلًا)، والرابط مابيتخزنش.
const MEDIA_TTL_S = 6 * 3600;
const mediaSig = (uid, id, exp) => crypto.createHmac('sha256', secret).update(`media:${uid}:${id}:${exp}`).digest('base64url');
const mediaToken = (uid, id, exp = Math.floor(Date.now() / 1000) + MEDIA_TTL_S) => `${uid}.${exp}.${mediaSig(uid, id, exp)}`;
/** صاحب التوكن لو سليم ولسه شغال، وإلا null */
function mediaTokenOwner(id, t) {
  const m = /^(\d{1,9})\.(\d{1,12})\.([A-Za-z0-9_-]{40,})$/.exec(String(t || ''));
  if (!m) return null;
  const uid = Number(m[1]), exp = Number(m[2]);
  if (!uid || !exp || exp * 1000 < Date.now()) return null;
  const want = Buffer.from(mediaSig(uid, id, exp));
  const got = Buffer.from(m[3]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  return uid;
}

// نفس البث، بالتوكن بدل الكوكي
async function streamItem(req, res, id) {
  let got;
  try { got = await dlnaStream(id, { range: req.headers.range || '' }); }
  catch (e) {
    if (e.code === 'DLNA_NOFILE') throw new HttpError(404, e.message);
    if (e.code === 'DLNA_OFF') throw new HttpError(503, 'الميديا مش متظبطة على السيرفر');
    throw new HttpError(502, e.message || 'مش قادر أجيب الملف من MiniDLNA');
  }
  const up = got.res;
  const headers = {
    'Content-Type': up.headers.get('content-type') || got.item.mime || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=0, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
  };
  for (const k of ['content-length', 'content-range', 'last-modified', 'etag']) {
    const v = up.headers.get(k);
    if (v) headers[k.replace(/(^|-)([a-z])/g, (_, d, ch) => d + ch.toUpperCase())] = v;
  }
  res.writeHead(up.status === 206 ? 206 : 200, headers);
  if (!up.body) return res.end();
  Readable.fromWeb(up.body).pipe(res);
}

route('GET', '/api/media/stream/:id', { auth: false }, async ({ params, req, res, query }) => {
  const id = decodeURIComponent(params.id);
  const uid = mediaTokenOwner(id, query.t);
  if (!uid) throw new HttpError(403, 'الرابط ده مش صالح أو انتهى. افتح الملف من البرنامج تاني.');
  if (!(await one('SELECT id FROM users WHERE id=$1', uid))) throw new HttpError(403, 'الرابط ده مش صالح');
  await streamItem(req, res, id);
});

// the bytes: streamed, with Range passed through so seeking inside a video works
route('GET', '/api/media/file/:id', {}, async ({ params, req, res }) => streamItem(req, res, decodeURIComponent(params.id)));

// ---------- files: the household's papers live on this server (encrypted at rest), this app is the front door ----------
// Same rule as her private screen: someone else's private file is invisible unless they turned sharing on,
// and nobody but the owner edits or deletes it.
const FILE_COLS = `SELECT f.id, f.household_id, f.owner_id, f.private, f.category, f.title, f.path, f.mime, f.size, f.need_id,
  u.name AS owner, to_char(f.created_at, 'YYYY-MM-DD') AS at FROM files f JOIN users u ON u.id = f.owner_id`;
const sharedWith = async (ownerId) => (await pref(ownerId, 'share_private')) === '1';
async function visibleFiles(user) {
  const rows = await all(FILE_COLS + ' WHERE f.household_id=$1 ORDER BY f.created_at DESC, f.id DESC', user.household_id);
  const sharing = {}; const out = [];
  for (const f of rows) {
    if (!f.private || f.owner_id === user.id) { out.push(f); continue; }
    if (sharing[f.owner_id] === undefined) sharing[f.owner_id] = await sharedWith(f.owner_id);
    if (sharing[f.owner_id]) out.push(f);
  }
  return out;
}





// ---------- reminders: Web Push, so a reminder lands with the app closed ----------
// Keys are generated once on this server and kept in app_settings, so nobody has to make them by hand.
let VAPID = null;
async function setupPush() {
  const pub = await one("SELECT value FROM app_settings WHERE key='vapid_public'");
  const priv = await one("SELECT value FROM app_settings WHERE key='vapid_private'");
  if (pub && priv) VAPID = { publicKey: pub.value, privateKey: priv.value };
  else {
    const keys = webpush.generateVAPIDKeys();
    await q("INSERT INTO app_settings (key,value) VALUES ('vapid_public',$1) ON CONFLICT (key) DO NOTHING", keys.publicKey);
    await q("INSERT INTO app_settings (key,value) VALUES ('vapid_private',$1) ON CONFLICT (key) DO NOTHING", keys.privateKey);
    const p2 = await one("SELECT value FROM app_settings WHERE key='vapid_public'");
    const k2 = await one("SELECT value FROM app_settings WHERE key='vapid_private'");
    VAPID = { publicKey: p2.value, privateKey: k2.value };
  }
  webpush.setVapidDetails('mailto:home@localhost', VAPID.publicKey, VAPID.privateKey);
}

const hhmm = (d = new Date()) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const hhmmMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
// ٩:٠٠ ص بدل 09:00 — نفس time12 اللي الشاشة بتستخدمه، عشان الويدجت والبرنامج يقولوا نفس الكلام
const time12 = (t) => {
  if (!t) return '';
  const [h0, m] = String(t).split(':').map(Number);
  const part = h0 < 12 ? 'ص' : 'م';
  const h = h0 % 12 === 0 ? 12 : h0 % 12;
  return `${h}:${String(m).padStart(2, '0')} ${part}`;
};
// وقت القاهرة → ميلي ثانية (lib/cairo.js): بيحسب الفرق من الساعة نفسها بدل افتراض +٢، عشان
// التوقيت الصيفي المصري ما يخليش أي وقت محسوب غلط بساعة في الصيف.

// A reminder is worth waking the phone for, and it is not worth delivering hours late.
// urgency high is what stops Android holding it until the next maintenance window (Doze), and a
// one hour TTL means the push service drops it instead of delivering a stale reminder tomorrow.
const PUSH_OPTS = { TTL: 3600, urgency: 'high' };

async function pushTo(userId, payload) {
  const subs = await all('SELECT endpoint, keys FROM push_subs WHERE user_id=$1', userId);
  let sent = 0;
  for (const s of subs) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), PUSH_OPTS); sent++; }
    catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await q('DELETE FROM push_subs WHERE endpoint=$1', s.endpoint);
      else console.error('push failed', e.statusCode || e.message);
    }
  }
  return sent;
}

// How late a reminder may still be sent. Past this it is skipped rather than replayed: the phone
// waking at noon must not get a "thirty minutes before sunrise" notification.
const ADHKAR_GRACE_MIN = 90;
const ROUTINE_GRACE_MIN = 120;
// لو الموبايل كان مقفول أو الشبكة واقعة، التذكير مابيضيعش: بيوصل متأخر لحد ١٢ ساعة ومكتوب عليه
// وقته الأصلي. اللي أقدم من كده بقى مش مفيد (ومكتوب في «فات النهارده» على الشاشة).
const CATCHUP_MIN = 12 * 60;
const APPT_GRACE_MIN = 90;
const PRAYER_GRACE_MIN = 30;   // تنبيه صلاة متأخر نص ساعة لسه ينفع؛ بعده بقى مش صلاة الوقت ده

// What is due for this user right now. One place, so Web Push and the Android shell can never
// disagree about it: same key, same day, same grace. Delivery is the caller's business.
// تذكيرات الاختبار بتتعمل بـsetTimeout يتشال بعد ١٠ دقايق، ولو السيرفر اتعمله restart قبل كده
// السطر بيفضل للأبد وبيبان في الشاشة بوقت قديم. بنشيله بالإقلاع: كل «اختبار إشعار» أقدم من
// ١٠ دقايق بيتشال، والجديد اللي لسه بيتجرب بيفضل.
async function staleTestReminders() {
  const m = (hhmmMin(hhmm()) - 10 + 1440) % 1440;
  const cutoff = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const r = await q("DELETE FROM routines WHERE title LIKE 'اختبار إشعار%' AND at_time < $1", cutoff);
  if (r.rowCount) console.log(`stale test reminders removed: ${r.rowCount}`);
  return r.rowCount;
}

async function dueFor(user, ctx = {}) {
  const day = ctx.day || cairo(); const dk = ctx.dk || dayKey();
  const now = ctx.now || hhmm(); const nowMin = ctx.nowMin ?? hhmmMin(now);
  const solar = ctx.solar || solarToday();
  const items = [];
  // B5: إشعار تجريبي حقيقي من غير أي تزييف محلي — السيرفر بيعمل تذكير وقته عدّى دقيقة،
// والفون لازم يسحبه بنفسه (نفس مسار dueFor) ويعرضه. لو ماجاش، سجل السحب على الكارت بيقول
// السؤال وصل ولا لأ، وبيرجع كام عنصر.
route('POST', '/api/notify/now-test', {}, async ({ user }) => {
  const m = (hhmmMin(hhmm()) - 1 + 1440) % 1440;
  const at = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const title = `اختبار إشعار · ${time12(at)}`;
  const r = await one(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time,private)
    VALUES ($1,$2,'other',$3,$4,$5::text[],$6,false) RETURNING id`,
    user.household_id, user.id, title, 'التذكير ده عمله السيرفر بنفسه. مفيش أي حاجة محلية بتعمله.', '{daily}', at);
  // يتشال بعد ١٠ دقايق عشان مايفضلش في يومه ولا في «فات النهارده»
  setTimeout(() => { q('DELETE FROM routines WHERE id=$1', r.id).catch(() => {}); }, 10 * 60e3);
  return { ok: true, id: r.id, at, key: 'routine:' + r.id };
});

// التذكيرات اللي وقتها عدّى قبل ما الموبايل يسأل: بتترجّع مع الطلب بدل ما تختفي في السكات،
  // عشان الشاشة تقول «فات النهارده» بدل ما يبقى «مفيش إشعار» و«الإشعار ضاع» شكلهم واحد
  const missed = [];
  items.missed = missed;
  const clock = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const routines = await all(`SELECT r.id, r.title, to_char(r.at_time,'HH24:MI') AS at FROM routines r
    WHERE r.user_id=$1 AND r.active AND r.at_time IS NOT NULL AND to_char(r.at_time,'HH24:MI') <= $2
      AND (CASE WHEN r.every_days IS NOT NULL AND r.every_from IS NOT NULL
                THEN ($4::date >= r.every_from AND (($4::date - r.every_from) % r.every_days) = 0)
                ELSE ('daily' = ANY(r.days) OR $3 = ANY(r.days)) END)
      AND NOT EXISTS (SELECT 1 FROM routine_logs l WHERE l.routine_id=r.id AND l.day=$4)`, user.id, now, dk, day);
  for (const r of routines) {
    const late = nowMin - hhmmMin(r.at);
    if (late > CATCHUP_MIN) continue;   // أقدم من ١٢ ساعة: مش مفيد، ومكانه «فات النهارده»
    items.push({ key: 'routine:' + r.id, day, ...routinePayload(r.title, r.at, late > 10), late: late > ROUTINE_GRACE_MIN, due: r.at });
  }
  // appointments on today: the wird and anything else on the list; hers stays hers
  const appts = await all(`SELECT s.id, s.title, s.user_id, to_char(s.start_time,'HH24:MI') AS at FROM schedules s
    WHERE s.household_id=$1 AND s.active
      AND (('daily' = ANY(s.days) OR $2 = ANY(s.days)) AND s.on_date IS NULL
           OR s.on_date = $3::date)`, user.household_id, dk, day);
  for (const a of appts) {
    if (a.user_id && a.user_id !== user.id) continue;
    // الامتحانات مابتنبّهش وقت بدايتها: التنبيه بييجي الليلة اللي قبلها (٧ م)، و٨ الصبح
    // والامتحان بيبدأ مش تنبيه مفيد — طلبه: إشعار واحد لكل امتحان. الموعد نفسه بيفضل ظاهر
    // في يومه وفي الشاشة، اللي بيتشال هو التنبيه بتاع لحظة البداية بس.
    if (EXAM_TITLE.test(a.title)) continue;
    const at = hhmmMin(a.at);
    if (nowMin < at) continue;                                  // لسه مجاش وقته
    if (nowMin - at > CATCHUP_MIN) continue;                    // أقدم من ١٢ ساعة
    items.push({ key: 'appt:' + a.id, day, ...appointmentPayload(a.title, a.at, nowMin - at > 10), late: nowMin - at > APPT_GRACE_MIN, due: a.at });
  }
  // adhkar: half an hour before sunrise and half an hour before maghrib, for Alexandria
  for (const part of ['morning', 'evening']) {
    const target = hhmmMin(part === 'morning' ? solar.morning : solar.evening);
    if (nowMin < target) continue;
    if (nowMin >= target + ADHKAR_GRACE_MIN) {
      // وقته خلص: مش هيتقال دلوقتي، بس بيتسجّل إنه كان فيه تذكير وضاع
      missed.push({ key: 'adhkar:' + part, day, at: clock(target), until: clock(target + ADHKAR_GRACE_MIN), ...adhkarPayload(part, `وقتها كان ${solar[part]}`) });
      continue;
    }
    items.push({ key: 'adhkar:' + part, day, ...adhkarPayload(part, adhkarLine(part, solar, nowMin)) });
  }
  // a message from the other side, one per message: the shell remembers what it already showed, and
  // opening the chat moves chat_seen past it, so nothing repeats and nothing arrives for an open chat
  const seen = Number(await pref(user.id, 'chat_seen', 0)) || 0;
  // كل رسالة ليها إشعارها: مش واحدة بس لأحدث رسالة. اللي هو كتبه عمره ما بينبّه (user_id <> $2)،
  // واللينك فيه رقم الرسالة عشان إشعارين مختلفين مايدوبوش في بعض.
  // نافذة زمنية: الإشعار معناه «رسالة جديدة»، مش «فيه رسايل قديمة مقروءة». من غيرها أول لفة في
  // يوم جديد كانت بتنبه على كل اللي لسه مفتوح من غير قراءة (لحد ٥ إشعارات مرة واحدة).
  const unread = await all(`SELECT m.id, m.body, u.name AS who FROM messages m JOIN users u ON u.id = m.user_id
    WHERE m.household_id=$1 AND m.user_id <> $2 AND m.id > $3 AND m.kind <> 'buzz'
      AND m.ts > now() - interval '2 hours' ORDER BY m.id LIMIT 5`, user.household_id, user.id, seen);
  for (const m of unread) {
    items.push({ key: 'msg:' + m.id, day, ...messagePayload(m.who, m.body), url: '/#/chat?m=' + m.id });
  }

  // سلسلة تنبيهات القهوة: بعد الطلب بـ٣ دقايق، وكل ٣ دقايق، لحد ٥ تنبيهات.
  // بتقف لو بسنت ردت في الشات بعد الطلب، أو لو أول كوباية اتعلّمت (made_at) — يعني عملتها.
  // كل طلب سلسلته لوحده: طلب الشاي مش بيورث تنبيهات القهوة.
  for (const ask of await all(`SELECT id, drink, at, message_id FROM coffee_requests
      WHERE user_id=$1 AND made_at IS NULL AND at > now() - interval '3 hours' ORDER BY at`, user.id)) {
    const mins = Math.floor((Date.now() - new Date(ask.at).getTime()) / 60000);
    const step = Math.floor(mins / 3);
    if (step < 1 || step > 5) continue;
    if (ask.message_id) {
      const replied = await one('SELECT 1 x FROM messages WHERE household_id=$1 AND user_id<>$2 AND id>$3 LIMIT 1',
        user.household_id, user.id, ask.message_id);
      if (replied) continue;
    }
    items.push({ key: `coffee:${ask.id}:${step}`, day, ...coffeePayload(ask.drink, mins) });
  }

  // الفواتير: الساعة ٩ بتوقيت القاهرة، قبل المعاد ويومه وصباح اللي بعده لو لسه مادفعتهاش
  const billDay = cairo();
  const billMonthNow = billDay.slice(0, 7);
  for (const b of await billsFor(user)) {
    for (const period of [shiftMonth(billMonthNow, -1), billMonthNow]) {
      if (!billApplies(b, period)) continue;
      const paid = await one('SELECT 1 x FROM bill_payments WHERE bill_id=$1 AND period=$2', b.id, period);
      for (const r of billReminders(b, period)) {
        if (r.date !== billDay) continue;
        if (r.kind === 'late' && paid) continue;
        const target = hhmmMin(BILL_REMIND_AT);
        if (nowMin < target || nowMin >= target + BILL_GRACE_MIN) continue;
        items.push({ key: `bill:${b.id}:${period}:${r.kind}`, day, ...billPayload(b.title, r.due, r.kind) });
      }
    }
  }

  // ورق البيت: قبل الانتهاء بـ٣٠ و٧ ويوم (أو اللي هو محدده)، الساعة ٩
  const docDay = cairo();
  for (const d of await all(`SELECT *, to_char(expiry,'YYYY-MM-DD') AS expiry_day FROM documents WHERE household_id=$1 AND expiry IS NOT NULL AND (NOT private OR owner_id=$2)`, user.household_id, user.id)) {
    const exp = d.expiry_day;
    const leads = Array.isArray(d.remind_days) && d.remind_days.length ? d.remind_days : [30, 7, 1];
    for (const lead of leads) {
      if (shiftDate(exp, -Number(lead)) !== docDay) continue;
      const target = hhmmMin(BILL_REMIND_AT);
      if (nowMin < target || nowMin >= target + BILL_GRACE_MIN) continue;
      items.push({ key: `doc:${d.id}:${lead}`, day, ...docPayload(d.title, exp, Number(lead)) });
    }
  }

  // الجمعية: يوم الشريك الساعة ٩، و«دورك تستلم» في دوري
  for (const r of await rotationsFor(user)) {
    const dates = rotationDates(r);
    for (let i = 0; i < dates.length; i++) {
      if (dates[i] !== billDay) continue;
      const done = await one(`SELECT 1 x FROM rotation_payments WHERE rotation_id=$1 AND cycle=$2 AND kind='pay' AND done`, r.id, i + 1);
      const target = hhmmMin(BILL_REMIND_AT);
      if (nowMin < target || nowMin >= target + BILL_GRACE_MIN) continue;
      const mine = (r.slots || []).map(Number).includes(i + 1);
      if (mine) items.push({ key: `rot:${r.id}:${i + 1}:recv`, day, ...rotationPayload(r.name, 'receive', fromP(num(r.share) * Number(r.participants))) });
      else if (!done) items.push({ key: `rot:${r.id}:${i + 1}:pay`, day, ...rotationPayload(r.name, 'pay', fromP(num(r.share))) });
    }
  }

  // العربية: قبل ميعاد الحاجة بـ٣٠ و٧ ويوم ويومها، أو لما المسافة تقرب (٥٠٠ كم)
  for (const v of await vehiclesFor(user)) {
    const c = await carOut(v, cairo());
    for (const it of c.items) {
      const target = hhmmMin(BILL_REMIND_AT);
      if (nowMin < target || nowMin >= target + BILL_GRACE_MIN) continue;
      if (it.due_date) {
        for (const lead of [30, 7, 1, 0]) {
          if (shiftDate(it.due_date, -lead) !== cairo()) continue;
          items.push({ key: `car:${it.id}:d${lead}:${it.due_date}`, day, ...carPayload(v.name, it.title, lead, it.due_date) });
        }
      } else if (it.left_km != null && it.left_km <= 500) {
        items.push({ key: `car:${it.id}:k${it.due_km}`, day, ...carPayload(v.name, it.title, null, null, it.left_km) });
      }
    }
  }

  // نطبخ إيه: تنبيه يومي اختياري في الساعة اللي هو حددها، وبيقوله أكل النهارده
  const mealAt = String(await pref(user.id, 'meal_remind', '') || '');
  if (mealAt) {
    const target = hhmmMin(mealAt);
    if (nowMin >= target && nowMin < target + 180) {
      const mt = await mealToday(user);
      const line = [mt.lunch ? `الغدا: ${mt.lunch}` : '', mt.dinner ? `العشا: ${mt.dinner}` : ''].filter(Boolean).join(' · ');
      if (line) items.push({ key: 'meal:' + day, day, ...mealPayload(line) });
    }
  }

  // prayer: at the time (or a few minutes before, if he set that), only when he turned it on
  const pr = await prayerPrefs(user.id);
  if (pr.remind) {
    const times = ctx.prayerTimes || prayerTimes(day);
    for (const [key, name] of PRAYERS) {
      const target = hhmmMin(times[key]) - pr.lead;
      if (nowMin < target || nowMin >= target + PRAYER_GRACE_MIN) continue;
      items.push({ key: 'prayer:' + key, day, ...prayerPayload(name, times[key]) });
    }
  }
  return items;
}

// one pass a minute: push whatever is due and not already pushed today
async function reminderPass() {
  if (!VAPID) return 0;
  const users = await all('SELECT DISTINCT u.* FROM users u JOIN push_subs p ON p.user_id=u.id');
  let sent = 0;
  for (const u of users) {
    for (const it of await dueFor(u)) {
      const told = await one('SELECT 1 x FROM push_log WHERE user_id=$1 AND key=$2 AND day=$3', u.id, it.key, it.day);
      if (told) continue;
      const n = await pushTo(u.id, { title: it.title, body: it.body, url: it.url });
      await q('INSERT INTO push_log (user_id,key,day) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', u.id, it.key, it.day);
      console.log('push sent', it.key, 'devices', n, new Date().toISOString());
      sent += n;
    }
  }
  return sent;
}

// the Android shell's own way in: a token once, then it asks for what is due while the app is closed
// The phone's own credential. Only its hash is kept, so a copy of the database cannot be replayed.
const TOKEN_DAYS = 180, TOKEN_MAX = 10;
route('POST', '/api/device/token', {}, async ({ user, body }) => {
  const token = crypto.randomBytes(24).toString('hex');
  const label = String(body.label || '').slice(0, 60);
  await q('INSERT INTO device_tokens (user_id, token, token_hash, label) VALUES ($1,$2,$2,$3)', user.id, sha256(token), label);
  // سقف للأجهزة: الأقدم بيسقط، فالصفوف مابتكبرش للأبد والتوكنات القديمة مابتفضلش شغالة
  await q(`DELETE FROM device_tokens WHERE user_id=$1 AND id NOT IN
    (SELECT id FROM device_tokens WHERE user_id=$1 ORDER BY created_at DESC, id DESC LIMIT $2)`, user.id, TOKEN_MAX);
  return { token };
});
// الأجهزة اللي داخلة بحسابه، وأي واحد منها يتشال من الشاشة نفسها
route('GET', '/api/devices', {}, async ({ user }) => ({
  devices: await all(`SELECT id, label, to_char(created_at,'YYYY-MM-DD') AS since,
      to_char(last_used,'YYYY-MM-DD HH24:MI') AS seen, (expires_at < now()) AS expired
    FROM device_tokens WHERE user_id=$1 ORDER BY created_at DESC, id DESC`, user.id),
}));
route('DELETE', '/api/devices/:id', {}, async ({ user, params }) => {
  const r = await one('DELETE FROM device_tokens WHERE id=$1 AND user_id=$2 RETURNING token', Number(params.id), user.id);
  if (!r) throw new HttpError(404, 'مش موجود');
  // الجهاز اللي اتشال بإيده مابيرجعش لوحده: السبب بيتسجّل، والشل بيعرف إنه يقف مش يصك توكن جديد
  await q(`INSERT INTO revoked_tokens (token, reason) VALUES ($1, 'revoked') ON CONFLICT (token) DO UPDATE SET reason='revoked', at=now()`, r.token);
  return { ok: true };
});

// The shell posts the token here at launch (form post, so the WebView can navigate to it): the
// server sets the session cookie and sends the phone to the app root.
route('POST', '/auth/device', { auth: false, raw: true }, async ({ req, res, body }) => {
  const form = new URLSearchParams(body.toString());
  const tok = String(form.get('token') || '');
  const u = tok ? await one('SELECT u.* FROM device_tokens d JOIN users u ON u.id=d.user_id WHERE d.token=$1 AND d.expires_at > now()', sha256(tok)) : null;
  if (u) { await q('UPDATE device_tokens SET last_used=now(), expires_at=now() + interval \'180 days\' WHERE token=$1', sha256(tok)); setSession(req, res, u.id); }
  // الشل بيقول الشاشة اللي الإشعار بيوصل عليها، والعنوان لازم يبقى مسار جوه البرنامج مش موقع تاني
  const want = String(form.get('next') || '/');
  const next = /^\/(?!\/)[A-Za-z0-9\/_.?=&%#-]*$/.test(want) ? want : '/';
  const shell = String(form.get('shell') || '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24);
  const target = shell ? next + (next.includes('?') ? '&' : '?') + 'shell=' + encodeURIComponent(shell) : next;
  res.writeHead(302, { Location: target });
  res.end();
});
// الجاي في الـ٢٤ ساعة الجاية: نفس التذكيرات اللي ليها وقت معروف، بس بوقتها بالميلي ثانية عشان
// الشل يحجز لها منبّه دقيق (exact alarm) بدل ما يستنى الخدمة تصحى. الوقت محسوب بتوقيت القاهرة.
async function upcomingFor(user, ctx = {}) {
  const out = [];
  const now = Date.now();
  const end = now + 24 * 3600e3;
  const at = (day, hhmm) => {
    const [h, m] = String(hhmm || '').split(':').map(Number);
    if (!day || Number.isNaN(h) || Number.isNaN(m)) return null;
    // وقت القاهرة الحقيقي (بيحسب التوقيت الصيفي)، مش +٢ ثابت
    return cairoMs(day, hhmm);
  };
  const push = (ms, key, title, body, url) => { if (ms && ms > now && ms <= end) out.push({ key, at: new Date(ms).toISOString(), at_ms: ms, title, body, url }); };
  const day = cairo(); const dk = dayKey();
  const tomorrow = shiftDate(day, 1);
  // المواعيد
  // on_date لازم يتقرا نص: لو رجع Date من الداتابيز، scheduleOn بيدوّر على «2027-01-02» ومش بيلاقيه،
  // فالموعد اللي بيوم واحد (امتحان مثلًا) مكانش بيتحجز له منبّه محلي خالص.
  const scheds = await all(`SELECT s.*, to_char(s.on_date,'YYYY-MM-DD') AS on_date, to_char(s.start_time,'HH24:MI') AS start
    FROM schedules s WHERE s.household_id=$1 AND s.active`, user.household_id);
  for (const sc of scheds) {
    if (sc.user_id != null && sc.user_id !== user.id) continue;
    // نفس القاعدة: الامتحان مابيتحجزش له منبّه على الفون وقت بدايته — التذكير اللي قبله بس
    if (EXAM_TITLE.test(sc.title)) continue;
    for (const d of [day, tomorrow]) {
      const dk3 = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short' }).format(new Date(Date.parse(d + 'T12:00:00Z'))).slice(0, 3).toLowerCase();
      if (!scheduleOn(sc, d, dk3)) continue;
      push(at(d, sc.start), 'appt:' + sc.id, ...Object.values(appointmentPayload(sc.title, sc.start)));
    }
  }
  // الورد والحفظ وحاجات البيت
  const rows = await all(`SELECT r.*, to_char(r.at_time,'HH24:MI') AS at FROM routines r WHERE r.household_id=$1 AND r.active AND r.at_time IS NOT NULL AND r.user_id=$2`, user.household_id, user.id);
  for (const r of rows) {
    for (const d of [day, tomorrow]) {
      const dk2 = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short' }).format(new Date(Date.parse(d + 'T12:00:00Z'))).slice(0, 3).toLowerCase();
      if (!routineOn(r, d, dk2)) continue;
      push(at(d, r.at), 'routine:' + r.id, ...Object.values(routinePayload(r.title, r.at)));
    }
  }
  // الأذكار: نص ساعة قبل الشروق وقبل المغرب، النهارده وبكرة
  for (const d of [day, tomorrow]) {
    const solar = prayerDay(d);
    if (!solar) continue;
    for (const part of ['morning', 'evening']) {
      push(at(d, solar[part]), 'adhkar:' + part + ':' + d, ...Object.values(adhkarPayload(part, `وقتها ${solar[part]}`)));
    }
  }
  // الفواتير النهارده وبكرة، الساعة ٩
  const billMonthU = day.slice(0, 7);
  for (const b of await billsFor(user)) {
    for (const period of [shiftMonth(billMonthU, -1), billMonthU]) {
      if (!billApplies(b, period)) continue;
      const paid = await one('SELECT 1 x FROM bill_payments WHERE bill_id=$1 AND period=$2', b.id, period);
      for (const r of billReminders(b, period)) {
        if (r.kind === 'late' && paid) continue;
        if (r.date !== day && r.date !== tomorrow) continue;
        push(at(r.date, BILL_REMIND_AT), `bill:${b.id}:${period}:${r.kind}`, ...Object.values(billPayload(b.title, r.due, r.kind)));
      }
    }
  }

  // ورق البيت بينتهي: النهارده وبكرة الساعة ٩
  for (const d of await all(`SELECT *, to_char(expiry,'YYYY-MM-DD') AS expiry_day FROM documents WHERE household_id=$1 AND expiry IS NOT NULL AND (NOT private OR owner_id=$2)`, user.household_id, user.id)) {
    const exp = d.expiry_day;
    const leads = Array.isArray(d.remind_days) && d.remind_days.length ? d.remind_days : [30, 7, 1];
    for (const lead of leads) {
      const when = shiftDate(exp, -Number(lead));
      if (when !== day && when !== tomorrow) continue;
      push(at(when, BILL_REMIND_AT), `doc:${d.id}:${lead}`, ...Object.values(docPayload(d.title, exp, Number(lead))));
    }
  }

  // الجمعية: النهارده وبكرة الساعة ٩
  for (const r of await rotationsFor(user)) {
    const dates = rotationDates(r);
    for (let i = 0; i < dates.length; i++) {
      if (dates[i] !== day && dates[i] !== tomorrow) continue;
      const mine = (r.slots || []).map(Number).includes(i + 1);
      const amount = mine ? fromP(num(r.share) * Number(r.participants)) : fromP(num(r.share));
      push(at(dates[i], BILL_REMIND_AT), `rot:${r.id}:${i + 1}:${mine ? 'recv' : 'pay'}`, ...Object.values(rotationPayload(r.name, mine ? 'receive' : 'pay', amount)));
    }
  }

  // العربية: النهارده وبكرة الساعة ٩
  for (const v of await vehiclesFor(user)) {
    const c = await carOut(v, cairo());
    for (const it of c.items) {
      const dates = [];
      if (it.due_date) for (const lead of [30, 7, 1, 0]) dates.push({ d: shiftDate(it.due_date, -lead), lead });
      for (const x of dates) {
        if (x.d !== day && x.d !== tomorrow) continue;
        push(at(x.d, BILL_REMIND_AT), `car:${it.id}:d${x.lead}:${it.due_date}`, ...Object.values(carPayload(v.name, it.title, x.lead, it.due_date)));
      }
      if (!it.due_date && it.eta_date && it.left_km != null && it.left_km <= 500) {
        if (it.eta_date === day || it.eta_date === tomorrow) push(at(it.eta_date, BILL_REMIND_AT), `car:${it.id}:k${it.due_km}`, ...Object.values(carPayload(v.name, it.title, null, null, it.left_km)));
      }
    }
  }

  // الصلوات لو التنبيه شغال
  const pr = await prayerPrefs(user.id);
  if (pr.remind) {
    for (const d of [day, tomorrow]) {
      const t = prayerTimes(d);
      for (const [key, name] of PRAYERS) push(at(d, t[key]) - pr.lead * 60e3, 'prayer:' + key + ':' + d, ...Object.values(prayerPayload(name, t[key])));
    }
  }
  return out.filter((x) => x.title && x.url).sort((a, b) => a.at_ms - b.at_ms);
}

// آخر أسئلة الموبايل: poll_log بيتكتب مع كل سؤال لـ/api/reminders/due، فمن هنا بنعرف
// إذا كانت الخدمة بتسأل أصلاً ولا واقفة — قبل كده كان الفرق بين «مفيش حاجة» و«مفيش سؤال» مستحيل يتشاف.
route('GET', '/api/reminders/log', {}, async ({ user }) => {
  const rows = await all('SELECT at, items, keys FROM poll_log WHERE user_id=$1 ORDER BY id DESC LIMIT 10', user.id);
  return { polls: rows.map((r) => ({ at: r.at, n: r.items, keys: r.keys })) };
});

route('GET', '/api/reminders/due', {}, async ({ user, req }) => {
  const items = await dueFor(user);
  // سجل السؤال: منه بنعرف بعدين هل الموبايل سأل وقت التذكير ولا الخدمة كانت واقفة
  const keys = (items || []).map((i) => i.key).slice(0, 20).join(',');
  q('INSERT INTO poll_log (user_id,items,keys,ip) VALUES ($1,$2,$3,$4)', user.id, (items || []).length, keys, clientIp(req)).catch(() => {});
  q(`DELETE FROM poll_log WHERE user_id=$1 AND id NOT IN (SELECT id FROM poll_log WHERE user_id=$1 ORDER BY id DESC LIMIT 300)`, user.id).catch(() => {});
  // missed: التذكيرات اللي وقتها عدّى النهارده (الأذكار دلوقتي) — عشان اللي بيقرا يعرف الفرق بين
  // «مفيش حاجة مستنية» و«كان فيه حاجة ووقتها فات»
  const prayer = await prayerPrefs(user.id);
  return { now: hhmm(), items, missed: items.missed || [], upcoming: await upcomingFor(user), prayer: { remind: prayer.remind, lead: prayer.lead } };
});
// سجل الأسئلة للمالك: «الموبايل سأل امتى، وكان فيه إيه» — تشخيص الإشعارات اللي مش بتوصل.
// summary بيجاوب على طول: آخر سؤال إمتى، وكام سؤال في آخر ساعة، ومن كام عنوان — من غير ما تعدّ بنفسك.
route('GET', '/api/reminders/polls', { owner: true }, async ({ user }) => {
  const polls = await all(`SELECT to_char(at AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD HH24:MI') AS at, items, keys, ip
    FROM poll_log WHERE user_id=$1 ORDER BY id DESC LIMIT 30`, user.id);
  const s = await one(`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE at > now() - interval '1 hour')::int AS last_hour,
      count(*) FILTER (WHERE at > now() - interval '24 hours')::int AS last_day,
      count(DISTINCT ip)::int AS ips,
      to_char(max(at) AT TIME ZONE 'Africa/Cairo','YYYY-MM-DD HH24:MI') AS last_local
    FROM poll_log WHERE user_id=$1`, user.id);
  return { polls, summary: { total: s.total, last_hour: s.last_hour, last_day: s.last_day, ips: s.ips, last_at: s.last_local || null } };
});

route('GET', '/api/push/key', {}, async ({ user }) => ({
  key: VAPID ? VAPID.publicKey : null,
  devices: (await one('SELECT count(*)::int c FROM push_subs WHERE user_id=$1', user.id)).c,
}));
route('POST', '/api/push/subscribe', {}, async ({ user, body }) => {
  const sub = body.subscription || {};
  if (!sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw bad('الاشتراك مش مكتمل');
  await q(`INSERT INTO push_subs (endpoint,user_id,keys) VALUES ($1,$2,$3::jsonb)
           ON CONFLICT (endpoint) DO UPDATE SET user_id=excluded.user_id, keys=excluded.keys`, String(sub.endpoint).slice(0, 500), user.id, JSON.stringify({ p256dh: sub.keys.p256dh, auth: sub.keys.auth }));
  return { ok: true, devices: (await one('SELECT count(*)::int c FROM push_subs WHERE user_id=$1', user.id)).c };
});
route('DELETE', '/api/push/subscribe', {}, async ({ user, body }) => {
  await q('DELETE FROM push_subs WHERE endpoint=$1 AND user_id=$2', String(body.endpoint || ''), user.id);
  return { ok: true, devices: (await one('SELECT count(*)::int c FROM push_subs WHERE user_id=$1', user.id)).c };
});
// a test hook and a manual nudge, owner only
route('POST', '/api/push/test', { owner: true }, async ({ user }) => ({ sent: await pushTo(user.id, testPayload()) }));

// --- private backup: the whole household in one file (owner only) ---
route('GET', '/api/export', { owner: true }, async ({ user, res }) => {
  const data = await exportHousehold(user.household_id);
  res.setHeader('Content-Disposition', `attachment; filename="megaheds-home-${cairo()}.json"`);
  return data;
});

// ---------- التحكم في السيرفر (المالك بس، من البيت أو تيلسكيل، وبالباسورد) ----------
// تصريح الباسورد: التوكن موقّع وبيشيل وقته، ومابيتخزنش في الداتابيز — ٥ دقايق وبعدها يتكتب تاني.
const GRANT_TTL_S = 300;
const grantSig = (uid, exp) => crypto.createHmac('sha256', secret).update(`grant:${uid}:${exp}`).digest('base64url');
const makeGrant = (uid) => { const exp = Math.floor(Date.now() / 1000) + GRANT_TTL_S; return `${uid}.${exp}.${grantSig(uid, exp)}`; };
function grantOk(uid, g) {
  const m = /^(\d{1,9})\.(\d{1,12})\.([A-Za-z0-9_-]{40,})$/.exec(String(g || ''));
  if (!m) return false;
  if (Number(m[1]) !== Number(uid)) return false;
  const exp = Number(m[2]);
  if (!exp || exp * 1000 < Date.now()) return false;
  const want = Buffer.from(grantSig(uid, exp)), got = Buffer.from(m[3]);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
const fromFunnel = (req) => !!req.headers['tailscale-funnel-request'];
/** البوابة اللي كل أمر تحكم بيعدي عليها: مالك، مش من الفانل، وبتصريح باسورد ساري */
function controlGate(req, user) {
  if (user.role !== 'owner') throw new HttpError(403, 'ده للمالك بس');
  if (fromFunnel(req)) throw new HttpError(403, 'التحكم مابيشتغلش من بره البيت (فانل). افتح التطبيق على تيلسكيل أو شبكة البيت.');
  if (!grantOk(user.id, req.headers['x-mh-grant'])) throw new HttpError(401, 'الباسورد مطلوب تاني (صالح ٥ دقايق). اكتبه من شاشة التحكم.');
}
async function audit(user, action, target, result, ip) {
  try {
    await q(`INSERT INTO audit_log (household_id,user_id,who,action,target,result,ip) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      user.household_id, user.id, user.name || '', action, String(target || '').slice(0, 80), String(result || '').slice(0, 300), String(ip || '').slice(0, 60));
  } catch (e) { console.error('audit', e.message); }
}

route('POST', '/api/control/unlock', { owner: true }, async ({ req, user, body, ip }) => {
  if (fromFunnel(req)) throw new HttpError(403, 'التحكم مابيشتغلش من بره البيت (فانل).');
  throttle('control:' + user.id);
  if (!checkPass(String(body.password || ''), user.pass)) {
    noteFail('control:' + user.id);
    await audit(user, 'unlock', '', 'باسورد غلط', ip);
    throw new HttpError(401, 'الباسورد غلط');
  }
  await audit(user, 'unlock', '', 'اتفتح', ip);
  return { grant: makeGrant(user.id), expires_in: GRANT_TTL_S };
});

// إعدادات التحكم من الشاشة: العنوان والتوكن وأسماء الحاويات. .env بيبقى الخطة البديلة.
const CONTROL_KEYS = ['control_url', 'control_token', 'control_containers', 'control_protected', 'control_header'];
const MONITOR_KEYS = ['monitor_url', 'monitor_token', 'monitor_header'];
const controlSettings = async (hid) => {
  const rows = await all('SELECT key, value FROM settings WHERE household_id=$1 AND key = ANY($2::text[])', hid, CONTROL_KEYS);
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
};
const controlOut = (st) => ({
  url: control.CONTROL_URL || '',
  source: control.SOURCE,
  token_set: !!st.control_token || !!process.env.N8N_CONTROL_TOKEN || !!process.env.N8N_MONITOR_TOKEN,
  containers: control.ALLOWED,
  defaults: control.DEFAULT_CONTAINERS,
  protected: control.PROTECTED,
  header: control.HEADER,
});

// إعدادات المراقبة: عنوانها وتوكنها المنفصلين عن التحكم، من الشاشة برضه.
const monitorSettings = async (hid) => Object.fromEntries(
  (await all('SELECT key, value FROM settings WHERE household_id=$1 AND key = ANY($2::text[])', hid, MONITOR_KEYS)).map((r) => [r.key, r.value]));

const monitorOut = (st) => ({
  url: monitor.MONITOR_URL || '',
  source: monitor.SOURCE,
  token_set: !!st.monitor_token || !!process.env.N8N_MONITOR_TOKEN,
  header: monitor.HEADER,
  example: monitor.EXAMPLE_URL,
});

route('GET', '/api/monitor/settings', { owner: true }, async ({ user }) => monitorOut(await monitorSettings(user.household_id)));

route('POST', '/api/monitor/settings', { owner: true }, async ({ user, body, ip }) => {
  const url = String(body.url || '').trim();
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw bad('العنوان لازم يبدأ بـ http:// أو https://');
  const token = body.token == null ? undefined : String(body.token).trim();
  const header = body.header == null ? undefined : String(body.header).trim().toLowerCase();
  if (header && !/^[a-z0-9-]{2,40}$/.test(header)) throw bad('اسم الهيدر مش مظبوط');
  await tx(async (t) => {
    const put = (k, v) => t.q(`INSERT INTO settings (household_id,key,value) VALUES ($1,$2,$3)
      ON CONFLICT (household_id,key) DO UPDATE SET value=excluded.value, updated_at=now()`, user.household_id, k, String(v ?? ''));
    if (body.url != null) await put('monitor_url', url);
    if (token) await put('monitor_token', token);
    if (header) await put('monitor_header', header);
  });
  const st = await monitorSettings(user.household_id);
  monitor.configure({ url: st.monitor_url || '', token: st.monitor_token || undefined, header: st.monitor_header || undefined });
  await audit(user, 'monitor_settings', 'إعدادات المراقبة', 'اتحفظت', ip);
  return monitorOut(st);
});

route('GET', '/api/control/settings', { owner: true }, async ({ user }) => controlOut(await controlSettings(user.household_id)));

route('POST', '/api/control/settings', { owner: true }, async ({ user, body, ip }) => {
  const url = String(body.url || '').trim();
  if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw bad('العنوان لازم يبدأ بـ http:// أو https://');
  const token = body.token == null ? undefined : String(body.token).trim();
  const containers = body.containers == null ? undefined
    : (Array.isArray(body.containers) ? body.containers : String(body.containers).split(/[,\n]/)).map((x) => String(x).trim()).filter(Boolean);
  await tx(async (t) => {
    const put = (k, v) => t.q(`INSERT INTO settings (household_id,key,value) VALUES ($1,$2,$3)
      ON CONFLICT (household_id,key) DO UPDATE SET value=excluded.value, updated_at=now()`, user.household_id, k, String(v ?? ''));
    if (body.url != null) await put('control_url', url);
    if (token) await put('control_token', token);
    if (containers) await put('control_containers', containers.join(','));
    if (body.header != null) {
      const h = String(body.header).trim().toLowerCase();
      if (h && !/^[a-z0-9-]{2,40}$/.test(h)) throw bad('اسم الهيدر مش مظبوط');
      await put('control_header', h || 'x-mh-token');
    }
    if (body.protected != null) {
      const prot = (Array.isArray(body.protected) ? body.protected : String(body.protected).split(/[,\n]/)).map((x) => String(x).trim()).filter(Boolean);
      await put('control_protected', prot.join(','));
    }
  });
  const st = await controlSettings(user.household_id);
  control.configure({
    url: st.control_url || '',
    token: token === undefined ? undefined : (st.control_token || ''),
    containers: st.control_containers ? st.control_containers.split(',') : undefined,
    protectedList: st.control_protected ? st.control_protected.split(',') : undefined,
    header: st.control_header || undefined,
  });
  await audit(user, 'control_settings', 'إعدادات التحكم', 'اتحفظت', ip);
  return controlOut(st);
});

route('GET', '/api/control/state', { owner: true }, async ({ req, user }) => {
  if (fromFunnel(req)) throw new HttpError(403, 'التحكم مابيشتغلش من بره البيت (فانل).');
  const c = await control.call('list');
  return { configured: control.configured(), allowed: control.ALLOWED, grant_ok: grantOk(user.id, req.headers['x-mh-grant']), ...c };
});

route('GET', '/api/control/containers', { owner: true }, async ({ req, user }) => {
  controlGate(req, user);
  return control.call('list');
});

route('POST', '/api/control/containers/:name/:action', { owner: true }, async ({ req, user, params, ip }) => {
  controlGate(req, user);
  const act = String(params.action);
  if (!['start', 'stop', 'restart'].includes(act)) throw bad('أمر مش معروف');
  const name = String(params.name);
  if (!control.allowed(name)) throw bad(`الحاوية «${name}» مش في قايمة المسموح`);
  if (control.isProtected(name)) throw bad(`الحاوية «${name}» محمية — الوركفلو بيرفض يوقفها أو يعملها ريستارت. لو عايزها تبقى متاحة، شيلها من «محمية» في إعدادات التحكم.`);
  throttle('control:' + user.id);
  const r = await control.call(act, { target: name });
  await audit(user, act, name, r.ok ? 'تم' : (r.why || 'فشل'), ip);
  return r;
});

route('GET', '/api/control/containers/:name/logs', { owner: true }, async ({ req, user, params }) => {
  controlGate(req, user);
  const name = String(params.name);
  if (!control.allowed(name)) throw bad(`الحاوية «${name}» مش في قايمة المسموح`);
  if (control.isProtected(name)) throw bad(`الحاوية «${name}» محمية — الوركفلو بيرفض يوقفها أو يعملها ريستارت. لو عايزها تبقى متاحة، شيلها من «محمية» في إعدادات التحكم.`);
  return control.call('logs', { target: name, lines: 200 });
});

route('GET', '/api/control/disk', { owner: true }, async ({ req, user }) => { controlGate(req, user); return control.call('disk'); });
route('GET', '/api/control/downloads', { owner: true }, async ({ req, user }) => { controlGate(req, user); return control.call('downloads'); });

// «نيّم السيرفر»: الوقت بالدقايق، وبحد أقصى ١٢ ساعة — ومن غير رقم، ساعة.
route('POST', '/api/control/suspend', { owner: true }, async ({ req, user, body, ip }) => {
  controlGate(req, user);
  // من غير رقم = ساعة. صفر أو سالب مرفوض (مش معناه «ساعة»)
  const raw = body.minutes;
  const minutes = raw === undefined || raw === null || raw === '' ? 60 : Math.round(Number(raw));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 12 * 60) throw bad('المدة لازم تكون من دقيقة لـ١٢ ساعة');
  throttle('control:' + user.id);
  const r = await control.call('suspend', { minutes });
  await audit(user, 'suspend', String(minutes) + ' دقيقة', r.ok ? 'تم' : (r.why || 'فشل'), ip);
  return r;
});

route('POST', '/api/control/restart', { owner: true }, async ({ req, user, ip }) => {
  controlGate(req, user);
  throttle('control:' + user.id);
  const r = await control.call('restart');
  await audit(user, 'restart', 'البرنامج', r.ok ? 'تم' : (r.why || 'فشل'), ip);
  return r;
});

// ---------- إدارة الحسابات (المالك بس، بنفس بوابة التحكم) ----------
// القفل بيلغي الجلسات والتوكنات، والحذف مابيخليش بيانات حد يتيمة: لو الحساب ليه أي صف في
// البيت (فلوس، احتياجات، شات، مواعيد، ورد، ملفات) الحذف بيترفض ويقول «اقفله بدل ما تحذفه».
// كل جدول فيه صفوف لصاحب الحساب: [الجدول، العمود، الاسم اللي بيظهر]
const USER_DATA_TABLES = [
  ['accounts', 'user_id', 'حسابات فلوس'], ['salaries', 'user_id', 'مرتبات'], ['expenses', 'user_id', 'مصروفات'],
  ['needs', 'added_by', 'احتياجات'], ['messages', 'user_id', 'رسايل شات'], ['schedules', 'user_id', 'مواعيد'],
  ['routines', 'user_id', 'ورد وعادات'], ['files', 'owner_id', 'ملفات'], ['coffee', 'user_id', 'عداد القهوة'],
  ['push_subs', 'user_id', 'أجهزة تنبيه'], ['device_tokens', 'user_id', 'أجهزة داخلة'],
];

route('GET', '/api/users', { owner: true }, async ({ req, user }) => {
  if (fromFunnel(req)) throw new HttpError(403, 'إدارة الحسابات مابيشتغلش من بره البيت (فانل).');
  const rows = await all(`SELECT u.id, u.name, u.email, u.phone, u.role, u.weak_password_ok, u.locked,
      to_char(u.locked_at,'YYYY-MM-DD HH24:MI') AS locked_at,
      to_char(u.created_at,'YYYY-MM-DD') AS since,
      (SELECT count(*)::int FROM device_tokens d WHERE d.user_id=u.id AND d.expires_at > now()) AS devices,
      (SELECT to_char(max(d.last_used),'YYYY-MM-DD HH24:MI') FROM device_tokens d WHERE d.user_id=u.id) AS seen,
      (SELECT count(*)::int FROM login_fails f WHERE f.user_id=u.id) AS fails
    FROM users u WHERE u.household_id=$1 ORDER BY u.id`, user.household_id);
  return { users: rows.map((r) => ({ ...r, weak_password_ok: !!r.weak_password_ok, locked: !!r.locked, self: r.id === user.id })) };
});

route('POST', '/api/users', { owner: true }, async ({ req, user, body, ip }) => {
  controlGate(req, user);
  const name = str(body.name, 60);
  const phone = normalisePhone(body.phone);
  if (!phone) throw bad('رقم التليفون مش مفهوم (اكتبه 01xxxxxxxxx)');
  const pass = String(body.password || '');
  if (pass.length < 4) throw bad('الباسورد قصير أوي');
  if (await one('SELECT 1 x FROM users WHERE phone=$1', phone)) throw bad('فيه حساب بالرقم ده خلاص');
  const weak = pass.length < 8;
  const r = await one(`INSERT INTO users (household_id,email,name,pass,role,phone,weak_password_ok)
                       VALUES ($1,$2,$3,$4,'member',$5,$6) RETURNING id`,
    user.household_id, `${phone.replace('+', '')}@phone.local`, name, hashPass(pass), phone, weak);
  await audit(user, 'user_add', name + ' ' + phone, weak ? 'اتضاف (باسورد ضعيف)' : 'اتضاف', ip);
  return { id: r.id, weak };
});

route('POST', '/api/users/:id/lock', { owner: true }, async ({ req, user, params, ip }) => {
  controlGate(req, user);
  const id = Number(params.id);
  if (id === user.id) throw bad('مش هتقفل حسابك انت');
  const target = await one('SELECT * FROM users WHERE id=$1 AND household_id=$2', id, user.household_id);
  if (!target) throw new HttpError(404, 'الحساب مش موجود');
  await q('UPDATE users SET locked=true, locked_at=now() WHERE id=$1', id);
  // القفل معناه إن كل جهاز داخل بحسابه يخرج: التوكنات بتتمسح، والجلسات بترفض من العمود
  await q('DELETE FROM device_tokens WHERE user_id=$1', id);
  await q('DELETE FROM login_locks WHERE user_id=$1', id);
  await q('DELETE FROM login_pair_locks WHERE user_id=$1', id);
  await audit(user, 'user_lock', target.name, 'اتقفل', ip);
  return { ok: true };
});

route('POST', '/api/users/:id/unlock', { owner: true }, async ({ req, user, params, ip }) => {
  controlGate(req, user);
  const id = Number(params.id);
  const target = await one('SELECT * FROM users WHERE id=$1 AND household_id=$2', id, user.household_id);
  if (!target) throw new HttpError(404, 'الحساب مش موجود');
  await q('UPDATE users SET locked=false, locked_at=NULL WHERE id=$1', id);
  await q('DELETE FROM login_locks WHERE user_id=$1', id);
  await q('DELETE FROM login_pair_locks WHERE user_id=$1', id);
  await audit(user, 'user_unlock', target.name, 'اتفتح', ip);
  return { ok: true };
});

route('DELETE', '/api/users/:id', { owner: true }, async ({ req, user, params, ip }) => {
  controlGate(req, user);
  const id = Number(params.id);
  if (id === user.id) throw bad('مش هتحذف حسابك انت');
  const target = await one('SELECT * FROM users WHERE id=$1 AND household_id=$2', id, user.household_id);
  if (!target) throw new HttpError(404, 'الحساب مش موجود');
  // بيانات البيت مش بتتمسح عشان حساب: لو فيه أي صف ليه، الحذف بيترفض
  const has = [];
  for (const [table, col, label] of USER_DATA_TABLES) {
    const c = await one(`SELECT count(*)::int c FROM ${table} WHERE ${col}=$1`, id);
    if (c.c > 0) has.push(`${label} (${c.c})`);
  }
  if (has.length) {
    await audit(user, 'user_delete', target.name, 'مرفوض: عنده بيانات', ip);
    throw new HttpError(409, `الحساب ده عنده بيانات في البيت: ${has.join('، ')}. اقفليه بدل ما تحذفه — القفل بيوقف الدخول ومابيضيّعش حاجة.`);
  }
  await q('DELETE FROM device_tokens WHERE user_id=$1', id);
  await q('DELETE FROM users WHERE id=$1', id);
  await audit(user, 'user_delete', target.name, 'اتحذف (مفيش له بيانات)', ip);
  return { ok: true };
});

// سجل المراجعة: قراءة بس، لآخر الأوامر
route('GET', '/api/audit', { owner: true }, async ({ req, user, query }) => {
  if (fromFunnel(req)) throw new HttpError(403, 'التحكم مابيشتغلش من بره البيت (فانل).');
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));
  return {
    entries: await all(`SELECT id, who, action, target, result, ip, to_char(at,'YYYY-MM-DD HH24:MI') AS at
      FROM audit_log WHERE household_id=$1 ORDER BY at DESC, id DESC LIMIT $2`, user.household_id, limit),
  };
});

// ---------- static + PWA ----------
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
// بصمة كل ملفات الواجهة، ومعاها الموديولات اللي تحت /js (الشاشات بقت موديولات مش ملف واحد).
// أي تغيير في أي موديول بيغيّر الرقم، فالخدمة (sw.js) بتعمل كاش جديد بدل ما تفضل على القديم.
function walkFiles(dir, out = []) {
  for (const f of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, f);
    const st = fs.statSync(full);
    if (st.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}
function buildVersion() {
  const h = crypto.createHash('sha256');
  for (const full of walkFiles(PUB)) {
    const rel = path.relative(PUB, full);
    if (rel === 'sw.js') continue;
    h.update(rel).update(fs.readFileSync(full));
  }
  return h.digest('hex').slice(0, 12);
}
const VERSION = buildVersion();

// A file's own hash, so the HTML can point at the exact version of it that is on disk right now.
const fileHash = (p) => crypto.createHash('sha256').update(fs.readFileSync(path.join(PUB, p))).digest('hex').slice(0, 10);
const HASHES = () => ({ '/app.js': fileHash('app.js'), '/style.css': fileHash('style.css') });

function serveStatic(req, res, pathname, search) {
  let p = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return false;
  const ext = path.extname(file); let data = fs.readFileSync(file);

  // the page and the worker always ask the server, so a deploy shows up on the next load
  // (the worker is the thing that used to keep an old copy alive)
  let cache = 'no-cache';
  if (p === '/index.html') {
    // assets carry their content hash: a new file is a new URL, so it can be cached forever
    const h = HASHES();
    data = Buffer.from(data.toString('utf8')
      .replace('href="/style.css"', `href="/style.css?v=${h['/style.css']}"`)
      .replace('src="/app.js"', `src="/app.js?v=${h['/app.js']}"`));
  } else if (search && /[?&]v=/.test(search)) {
    cache = 'public, max-age=31536000, immutable';   // a hashed URL never changes its content
  }
  if (p === '/sw.js') data = Buffer.from(data.toString().replaceAll('__VERSION__', VERSION));

  const etag = '"' + crypto.createHash('sha1').update(data).digest('hex').slice(0, 16) + '"';
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': cache }); res.end(); return true; }
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache, ETag: etag, 'X-Content-Type-Options': 'nosniff' });
  res.end(data); return true;
}

// آخر عنوان في X-Forwarded-For هو اللي ضافه البروكسي الموثوق (تيلسكيل فانل). اللي قبله العميل
// بيكتبه بنفسه، فلو اتقرا هو، أي حد على النت يغيّره كل محاولة ويفضل يجرّب الباسورد من غير ما يتقفل.
const clientIp = (req) => {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return (xff.length ? xff[xff.length - 1] : '') || req.socket.remoteAddress || '';
};
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const ip = clientIp(req);
  res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('X-Frame-Options', 'DENY');
  try {
    if (url.pathname === '/healthz') {
      try { await q('SELECT 1'); } catch (e) { console.error('healthz db check failed:', e.message); res.writeHead(503); return res.end('db'); }
      // اللي جوه الحاوية بس هو اللي يعرف هو مبني من أنهي كوميت: بيتحط وقت الإنشاء، مش بيتقري من الشجرة
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end(BUILD_SHA ? `ok ${BUILD_SHA}` : 'ok');
    }
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/auth/')) { if (req.method === 'GET' && serveStatic(req, res, url.pathname, url.search)) return; res.writeHead(404); return res.end('not found'); }
    const r = routes.map((x) => ({ x, m: x.method === req.method ? x.re.exec(url.pathname) : null })).find((y) => y.m);
    if (!r) throw new HttpError(404, 'مش موجود');
    const ctype = (req.headers['content-type'] || '').split(';')[0];
    if (req.method !== 'GET' && !r.x.opts.raw && ctype !== 'application/json' && ctype !== 'application/x-www-form-urlencoded') throw bad('نوع الطلب غلط');
    // /auth/device is a navigation POST from the phone shell, which carries no page origin (and the
    // device token itself is the credential), so the CSRF origin check does not apply to it
    if (req.method !== 'GET' && url.pathname !== '/auth/device' && !originOk(req)) throw new HttpError(403, 'ممنوع');
    let body = {}; if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const limit = r.x.opts.maxBytes || 50e3;
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > limit) throw new HttpError(413, 'الملف كبير أوي'); chunks.push(c); }
      const raw = Buffer.concat(chunks);
      if (r.x.opts.raw) body = raw;
      else if (String(req.headers['content-type'] || '').includes('application/x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(raw.toString()));
      else { try { body = raw.length ? JSON.parse(raw.toString()) : {}; } catch { throw bad('JSON غلط'); } } }
    let user = null, reason = '';
    if (r.x.opts.auth !== false) {
      const uid = readToken(cookie(req, 'mh')); user = uid ? await one('SELECT * FROM users WHERE id=$1', uid) : null;
      // الحساب المقفول: الجلسة القديمة والتوكن القديم مابيشتغلوش، من غير ما نمسح حاجة من بياناته
      if (user && user.locked) user = null;
      if (!user) {
        // the Android shell carries a device token of its own: as a header, or in the cookie the
        // shell plants from its own preferences at every launch, so a WebView that forgets its
        // cookie jar does not sign anyone out
        const h = String(req.headers.authorization || '');
        const tok = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
        if (tok) {
          const th = sha256(tok);
          user = await one('SELECT u.* FROM device_tokens d JOIN users u ON u.id=d.user_id WHERE d.token=$1 AND d.expires_at > now() AND NOT u.locked', th);
          if (user) await q('UPDATE device_tokens SET last_used=now(), expires_at=now() + interval \'180 days\' WHERE token=$1', th);
          // ليه التوكن مرفوض: الشل بيفرّق بين «الباسورد اتغيّر» (يصك واحد جديد بكوكي الجلسة)
          // و«الجهاز اتشال» أو «الحساب مقفول» (يقف ويقول السبب) — من غير كده كان بيقف ساكت.
          if (!user) {
            const row = await one('SELECT d.expires_at, u.locked FROM device_tokens d JOIN users u ON u.id=d.user_id WHERE d.token=$1', th);
            const rev = await one('SELECT reason FROM revoked_tokens WHERE token=$1', th);
            reason = row ? (row.locked ? 'locked' : 'expired') : (rev ? rev.reason : 'revoked');
          }
        }
      }
      if (!user) throw new HttpError(401, 'سجّل دخول', reason || 'no_session');
    }
    if (r.x.opts.owner && user.role !== 'owner') throw new HttpError(403, 'ده مش متاح لحسابك');
    const out = await r.x.fn({ req, res, body, user, query: Object.fromEntries(url.searchParams), params: r.m.groups || {}, ip });
    if (res.headersSent) return; // a route that streams a file has already answered
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(out));
  } catch (e) {
    const status = e instanceof HttpError ? e.status : (e instanceof serverctl.ServerCtlError ? 400 : 500); if (status === 500) console.error(e);
    if (res.headersSent) return res.end();
    res.writeHead(status, { 'Content-Type': 'application/json' });
    // reason بيقول ليه الـ401 حصل (باسورد اتغيّر / جهاز اتشال / مقفول)، عشان الشل يقرر يصك توكن ولا يقف
    res.end(JSON.stringify({ error: status === 500 ? 'حصلت مشكلة عندنا' : e.message, ...(e.reason ? { reason: e.reason } : {}) }));
  }
});

/**
 * محمد طلب (٢٨ ديسمبر): «تذكير قبل كل صلاة بربع ساعة». الإعداد ده بيتحفظ في prefs، والموبايل
 * بيحجز المنبّهات منه محليًا. بنفعّله مرة واحدة لحساب المالك بس (مش للمدام ولا لأي حد تاني)،
 * وبعد كده زرار شاشة الصلاة هو اللي بيتحكم — مش بنلمس أي إعداد هو ظبطه بنفسه بعد كده.
 */
async function enablePrayerLeadOnce() {
  const owner = await one("SELECT id FROM users WHERE role='owner' ORDER BY id LIMIT 1");
  if (!owner) return;
  const done = 'prayer_lead_setup_20261228';
  if (await one('SELECT 1 x FROM prefs WHERE user_id=$1 AND key=$2', owner.id, done)) return;
  await setPref(owner.id, 'prayer_remind', '1');
  await setPref(owner.id, 'prayer_lead', '15');
  await setPref(owner.id, done, '1');
}

migrate()
  .then(() => enablePrayerLeadOnce().catch((e) => console.error('prayer lead setup failed:', e.message)))
  .then(() => moneyCleanup().catch((e) => console.error('money cleanup failed:', e.message)))
  .then(() => setupPush())
  // تنضيف تذكيرات الاختبار اللي اتسابت: الـsetTimeout بيموت مع أي إعادة تشغيل (وأحنا بنعمل
  // deploy كتير)، فالسطر بيفضل في الشاشة بوقت قديم — وده اللي بيخلّي الوقت يبان غلط بفرق ساعات.
  .then(() => staleTestReminders().catch((e) => console.error('test reminder cleanup failed:', e.message)))
  .then(() => {
    server.listen(PORT, () => console.log(`Megahed's Home on :${PORT} (assets ${VERSION}, postgres ${DB.host}/${DB.database}, ${DB.tls ? 'TLS' : 'no TLS'})`));
    // الشريط: سحب بعد الإقلاع بقليل، وبعد كده كل ساعة. لو السحب فشل، المحاولة الجاية بعد ساعة
    if (!LIVE_OFF) {
      setTimeout(() => liveRefresh().catch((e) => console.error('live refresh failed:', e.message)), 5000).unref();
      setInterval(() => liveRefresh().catch((e) => console.error('live refresh failed:', e.message)), LIVE_EVERY_MS).unref();
    }
    // وقفات الشبكة اللي خلص وقتها بترجع لوحدها، كل دقيقة
    if (net.configured() && process.env.NET_RESTORE_INTERVAL_MINUTES !== '0') {
      const every = Math.max(1, Number(process.env.NET_RESTORE_INTERVAL_MINUTES || 1)) * 60e3;
      setInterval(() => restorePauses().catch((e) => console.error('net restore failed:', e.message)), every).unref();
    }
    if (process.env.ALERTS_INTERVAL_MINUTES !== '0') {
      const every = Math.max(1, Number(process.env.ALERTS_INTERVAL_MINUTES || 2)) * 60e3;
      setTimeout(() => alertPass().catch((e) => console.error('alert pass failed:', e.message)), 12000).unref();
      setInterval(() => alertPass().catch((e) => console.error('alert pass failed:', e.message)), every).unref();
    }
    // استعلام الفواتير بيشتغل لوحده مرتين في اليوم (كل ١٢ ساعة): بيحدّث الأرقام اللي بتتغير بس،
    // وبيسكت خالص لو كل حاجة زي ما هي — مفيش إشعار ومفيش متصفح دايم.
    if (process.env.BILLS_INTERVAL_MINUTES !== '0') {
      const every = Math.max(30, Number(process.env.BILLS_INTERVAL_MINUTES || 720)) * 60e3;
      setTimeout(() => billsPass().catch((e) => console.error('bills pass failed:', e.message)), 20000).unref();
      setInterval(() => billsPass().catch((e) => console.error('bills pass failed:', e.message)), every).unref();
    }
    if (process.env.PUSH_INTERVAL_MINUTES !== '0') {
      const every = Math.max(1, Number(process.env.PUSH_INTERVAL_MINUTES || 1)) * 60e3;
      setTimeout(() => reminderPass().catch((e) => console.error('reminder pass failed:', e.message)), 8000).unref();
      setInterval(() => reminderPass().catch((e) => console.error('reminder pass failed:', e.message)), every).unref();
    }
  })
  .then(async () => {
    // إعدادات التحكم من الداتابيز (لو اتظبطت من الشاشة) قبل أي استخدام
    try {
      const row = await one('SELECT id FROM households ORDER BY id LIMIT 1');
      if (row) {
        const st = await all('SELECT key, value FROM settings WHERE household_id=$1 AND key = ANY($2::text[])', row.id, CONTROL_KEYS);
        const map = Object.fromEntries(st.map((r) => [r.key, r.value]));
        const mst = await all('SELECT key, value FROM settings WHERE household_id=$1 AND key = ANY($2::text[])', row.id, MONITOR_KEYS);
        const mmap = Object.fromEntries(mst.map((r) => [r.key, r.value]));
        if (mmap.monitor_url) monitor.configure({ url: mmap.monitor_url, token: mmap.monitor_token || undefined, header: mmap.monitor_header || undefined });
        if (map.control_url) control.configure({ url: map.control_url, token: map.control_token || undefined, containers: map.control_containers ? map.control_containers.split(',') : undefined, protectedList: map.control_protected ? map.control_protected.split(',') : undefined, header: map.control_header || undefined });
      }
    } catch (e) { console.error('control settings not loaded:', e.message); }
  })
  .catch((e) => { console.error('cannot start: database not ready:', e.message); process.exit(1); });

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => pool.end().then(() => process.exit(0))); setTimeout(() => process.exit(0), 5000).unref(); });
