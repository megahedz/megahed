// Megahed's Home - phase 1 server. Node 22 + Postgres (pg). No file store: everything lives in DATABASE_URL.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pool, one, all, q, tx, num, migrate, exportHousehold, DB } from './lib/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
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
const okMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => new HttpError(400, msg);

function hashPass(pw) { const salt = crypto.randomBytes(16); return `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`; }
function checkPass(pw, stored) {
  const [s, h] = stored.split(':'); const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64); const b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sign = (v) => crypto.createHmac('sha256', secret).update(v).digest('base64url');
const makeToken = (uid) => { const exp = Date.now() + 90 * 86400e3; const v = `${uid}.${exp}`; return `${v}.${sign(v)}`; };
function readToken(tok) {
  const p = (tok || '').split('.'); if (p.length !== 3) return null;
  const v = `${p[0]}.${p[1]}`; const good = sign(v);
  if (good.length !== p[2].length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(p[2]))) return null;
  if (Number(p[1]) < Date.now()) return null; return Number(p[0]);
}
function cookie(req, name) { const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '=')); return m ? decodeURIComponent(m.slice(name.length + 1)) : ''; }
const setSession = (res, uid) => res.setHeader('Set-Cookie', `mh=${makeToken(uid)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${90 * 86400}${SECURE ? '; Secure' : ''}`);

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

async function adjust(client, accountId, userId, delta) { await client.q('UPDATE accounts SET balance = balance + $1 WHERE id=$2 AND user_id=$3', delta, accountId, userId); }
const accDelta = (acc, amount) => (acc.kind === 'card' ? amount : -amount); // card balance = amount owed
const myAccount = async (uid, id) => { const a = await one('SELECT * FROM accounts WHERE id=$1 AND user_id=$2', Number(id), uid); if (!a) throw new HttpError(404, 'الحساب مش موجود'); return a; };

// ---------- routes ----------
const routes = [];
const route = (method, pattern, opts, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), opts, fn });

route('GET', '/api/status', { auth: false }, async () => ({ needs_setup: (await one('SELECT count(*)::int AS c FROM users')).c === 0 }));

route('POST', '/api/setup', { auth: false }, async ({ body, res, ip }) => {
  if ((await one('SELECT count(*)::int AS c FROM users')).c > 0) throw new HttpError(403, 'التسجيل الأول اتعمل خلاص');
  throttle('setup:' + ip);
  const given = Buffer.from(String(body.code || '')); const want = Buffer.from(SETUP_CODE);
  if (!SETUP_CODE || given.length !== want.length || !crypto.timingSafeEqual(given, want)) { noteFail('setup:' + ip); throw new HttpError(403, 'كود الإعداد غلط'); }
  const email = str(body.email).toLowerCase(); const name = str(body.name, 60); const pw = String(body.password || '');
  if (pw.length < 8) throw bad('الباسورد لازم يبقى ٨ حروف على الأقل');
  const uid = await tx(async (t) => {
    const h = await t.one('INSERT INTO households (name) VALUES ($1) RETURNING id', "Megahed's Home");
    const u = await t.one('INSERT INTO users (household_id,email,name,pass,role) VALUES ($1,$2,$3,$4,$5) RETURNING id', h.id, email, name, hashPass(pw), 'owner');
    return u.id;
  });
  setSession(res, uid); return { ok: true };
});

route('POST', '/api/register', { auth: false }, async ({ body, res, ip }) => {
  throttle('reg:' + ip);
  const inv = await one('SELECT * FROM invites WHERE code=$1 AND used_by IS NULL AND expires_at > now()', String(body.invite || '').trim().toUpperCase());
  if (!inv) { noteFail('reg:' + ip); throw new HttpError(403, 'كود الدعوة غلط أو اتستخدم أو انتهى'); }
  const email = str(body.email).toLowerCase(); const name = str(body.name, 60); const pw = String(body.password || '');
  if (pw.length < 8) throw bad('الباسورد لازم يبقى ٨ حروف على الأقل');
  if (await one('SELECT 1 x FROM users WHERE email=$1', email)) throw bad('الإيميل ده مسجل قبل كده');
  const uid = await tx(async (t) => {
    const u = await t.one('INSERT INTO users (household_id,email,name,pass,role) VALUES ($1,$2,$3,$4,$5) RETURNING id', inv.household_id, email, name, hashPass(pw), 'member');
    await t.q('UPDATE invites SET used_by=$1 WHERE code=$2', u.id, inv.code);
    return u.id;
  });
  setSession(res, uid); return { ok: true };
});

route('POST', '/api/login', { auth: false }, async ({ body, res, ip }) => {
  const email = String(body.email || '').trim().toLowerCase(); const key = `login:${ip}:${email}`; throttle(key);
  const u = await one('SELECT * FROM users WHERE email=$1', email);
  if (!u || !checkPass(String(body.password || ''), u.pass)) { noteFail(key); throw new HttpError(401, 'الإيميل أو الباسورد غلط'); }
  setSession(res, u.id); return { ok: true };
});
route('POST', '/api/logout', { auth: false }, ({ res }) => { res.setHeader('Set-Cookie', 'mh=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return { ok: true }; });
route('GET', '/api/me', {}, async ({ user }) => ({ id: user.id, name: user.name, role: user.role, members: await all('SELECT id,name,role FROM users WHERE household_id=$1', user.household_id), month: thisMonth() }));

route('POST', '/api/invite', { owner: true }, async ({ user }) => {
  const code = crypto.randomBytes(5).toString('hex').toUpperCase();
  await q('INSERT INTO invites (code,household_id,created_by,expires_at) VALUES ($1,$2,$3, now() + interval \'3 days\')', code, user.household_id, user.id);
  return { code, expires_in_days: 3 };
});

// --- his money (owner only, own rows only) ---
route('GET', '/api/money', { owner: true }, async ({ user, query }) => {
  const month = okMonth(query.month) ? query.month : thisMonth();
  const accounts = (await all('SELECT * FROM accounts WHERE user_id=$1 ORDER BY id', user.id)).map((a) => ({ id: a.id, name: a.name, kind: a.kind, balance: fromP(a.balance) }));
  const salaries = (await all('SELECT id, amount, to_char(date,\'YYYY-MM-DD\') AS date, account_id FROM salaries WHERE user_id=$1 AND month=$2 ORDER BY date DESC, id DESC', user.id, month)).map((s) => ({ id: s.id, amount: fromP(s.amount), date: s.date, account_id: s.account_id }));
  const expenses = (await all('SELECT id, amount, to_char(date,\'YYYY-MM-DD\') AS date, category, note, account_id FROM expenses WHERE user_id=$1 AND substr(date::text,1,7)=$2 ORDER BY date DESC, id DESC', user.id, month)).map((e) => ({ id: e.id, amount: fromP(e.amount), date: e.date, category: e.category, note: e.note, account_id: e.account_id }));
  const by = { house: 0, car: 0, card: 0, other: 0 };
  for (const e of expenses) by[e.category] += e.amount;
  const cash = accounts.filter((a) => a.kind !== 'card').reduce((s, a) => s + a.balance, 0);
  const owed = accounts.filter((a) => a.kind === 'card').reduce((s, a) => s + a.balance, 0);
  return { month, accounts, salaries, expenses, by_category: by, total_spent: expenses.reduce((s, e) => s + e.amount, 0), salary_total: salaries.reduce((s, x) => s + x.amount, 0), balance_total: cash, card_owed: owed };
});
route('POST', '/api/accounts', { owner: true }, async ({ user, body }) => {
  const kind = ['bank', 'cash', 'card'].includes(body.kind) ? body.kind : null; if (!kind) throw bad('نوع الحساب غلط');
  const bal = toP(body.balance ?? 0); if (bal == null || bal < 0) throw bad('الرصيد مش مظبوط');
  const r = await one('INSERT INTO accounts (user_id,name,kind,balance) VALUES ($1,$2,$3,$4) RETURNING id', user.id, str(body.name, 60), kind, bal);
  return { id: r.id };
});
route('PATCH', '/api/accounts/:id', { owner: true }, async ({ user, params, body }) => {
  const a = await myAccount(user.id, params.id); const bal = toP(body.balance); if (bal == null || bal < 0) throw bad('الرصيد مش مظبوط');
  await q('UPDATE accounts SET balance=$1 WHERE id=$2', bal, a.id); return { ok: true };
});
route('DELETE', '/api/accounts/:id', { owner: true }, async ({ user, params }) => {
  const a = await myAccount(user.id, params.id);
  if (await one('SELECT 1 x FROM expenses WHERE account_id=$1', a.id) || await one('SELECT 1 x FROM salaries WHERE account_id=$1', a.id)) throw bad('الحساب عليه حركات، مينفعش يتمسح');
  await q('DELETE FROM accounts WHERE id=$1', a.id); return { ok: true };
});
route('POST', '/api/salary', { owner: true }, async ({ user, body }) => {
  const a = await myAccount(user.id, body.account_id); if (a.kind === 'card') throw bad('المرتب مبيدخلش على كريديت كارد');
  const amount = money(body.amount); const date = okDate(body.date) ? body.date : cairo(); const month = okMonth(body.month) ? body.month : date.slice(0, 7);
  return tx(async (t) => {
    const r = await t.one('INSERT INTO salaries (user_id,account_id,month,amount,date) VALUES ($1,$2,$3,$4,$5) RETURNING id', user.id, a.id, month, amount, date);
    await adjust(t, a.id, user.id, amount); return { id: r.id };
  });
});
route('DELETE', '/api/salary/:id', { owner: true }, async ({ user, params }) => {
  const s = await one('SELECT * FROM salaries WHERE id=$1 AND user_id=$2', Number(params.id), user.id); if (!s) throw new HttpError(404, 'مش موجود');
  await tx(async (t) => { await t.q('DELETE FROM salaries WHERE id=$1', s.id); await adjust(t, s.account_id, user.id, -s.amount); }); return { ok: true };
});
route('POST', '/api/expenses', { owner: true }, async ({ user, body }) => {
  const a = await myAccount(user.id, body.account_id); const category = ['house', 'car', 'card', 'other'].includes(body.category) ? body.category : null; if (!category) throw bad('التصنيف غلط');
  const amount = money(body.amount); const date = okDate(body.date) ? body.date : cairo();
  return tx(async (t) => {
    const r = await t.one('INSERT INTO expenses (user_id,account_id,amount,date,category,note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', user.id, a.id, amount, date, category, String(body.note || '').slice(0, 200));
    await adjust(t, a.id, user.id, accDelta(a, amount)); return { id: r.id };
  });
});
route('DELETE', '/api/expenses/:id', { owner: true }, async ({ user, params }) => {
  const e = await one('SELECT * FROM expenses WHERE id=$1 AND user_id=$2', Number(params.id), user.id); if (!e) throw new HttpError(404, 'مش موجود');
  const a = await one('SELECT * FROM accounts WHERE id=$1', e.account_id);
  await tx(async (t) => { await t.q('DELETE FROM expenses WHERE id=$1', e.id); await adjust(t, a.id, user.id, -accDelta(a, e.amount)); }); return { ok: true };
});

// --- shared household (budget, needs, recurring, chat) ---
route('GET', '/api/needs', {}, async ({ user, query }) => {
  const month = okMonth(query.month) ? query.month : thisMonth();
  const hid = user.household_id; await ensureMonth(hid, month, user.id);
  const rows = (await all(NEED_COLS + ' WHERE household_id=$1 AND month=$2 ORDER BY bought, id DESC', hid, month)).map(needOut);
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
  return { messages: rows.map((m) => ({ id: m.id, user_id: m.user_id, body: m.body, ts: m.ts, need_id: m.need_id, need_title: m.need_title })), people: await userMap(hid) };
});
route('POST', '/api/messages', {}, async ({ user, body }) => {
  let needId = null; if (body.need_id) { const n = await one('SELECT id FROM needs WHERE id=$1 AND household_id=$2', Number(body.need_id), user.household_id); needId = n ? n.id : null; }
  const r = await one('INSERT INTO messages (household_id,user_id,need_id,body) VALUES ($1,$2,$3,$4) RETURNING id', user.household_id, user.id, needId, str(body.body, 1000));
  return { id: r.id };
});

route('GET', '/api/today', {}, async ({ user }) => {
  const hid = user.household_id; const month = thisMonth(); await ensureMonth(hid, month, user.id);
  const accs = user.role === 'owner' ? await all('SELECT * FROM accounts WHERE user_id=$1', user.id) : [];
  const last = await one('SELECT * FROM messages WHERE household_id=$1 ORDER BY id DESC LIMIT 1', hid);
  const out = { month, name: user.name, role: user.role, household: await needsSummary(hid, month),
    open_needs: (await one('SELECT count(*)::int c FROM needs WHERE household_id=$1 AND month=$2 AND NOT bought', hid, month)).c,
    recent: (await all(NEED_COLS + ' WHERE household_id=$1 AND bought ORDER BY bought_at DESC, id DESC LIMIT 5', hid)).map(needOut),
    people: await userMap(hid), last_message: last ? { user_id: last.user_id, body: last.body, ts: last.ts } : null };
  if (user.role === 'owner') {
    const sal = await one('SELECT COALESCE(SUM(amount),0)::bigint s FROM salaries WHERE user_id=$1 AND month=$2', user.id, month);
    const sp = await one('SELECT COALESCE(SUM(amount),0)::bigint s FROM expenses WHERE user_id=$1 AND substr(date::text,1,7)=$2', user.id, month);
    out.money = { balance_total: fromP(accs.filter((a) => a.kind !== 'card').reduce((s, a) => s + num(a.balance), 0)), card_owed: fromP(accs.filter((a) => a.kind === 'card').reduce((s, a) => s + num(a.balance), 0)),
      salary: fromP(num(sal.s)), spent: fromP(num(sp.s)), accounts: accs.length };
  }
  return out;
});

// --- private backup: the whole household in one file (owner only) ---
route('GET', '/api/export', { owner: true }, async ({ user, res }) => {
  const data = await exportHousehold(user.household_id);
  res.setHeader('Content-Disposition', `attachment; filename="megaheds-home-${cairo()}.json"`);
  return data;
});

// ---------- static + PWA ----------
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
function buildVersion() { const h = crypto.createHash('sha256'); for (const f of fs.readdirSync(PUB).sort()) if (f !== 'sw.js') h.update(f).update(fs.readFileSync(path.join(PUB, f))); return h.digest('hex').slice(0, 12); }
const VERSION = buildVersion();

function serveStatic(req, res, pathname) {
  let p = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return false;
  const ext = path.extname(file); let data = fs.readFileSync(file);
  if (p === '/sw.js') data = Buffer.from(data.toString().replaceAll('__VERSION__', VERSION));
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  res.end(data); return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('X-Frame-Options', 'DENY');
  try {
    if (url.pathname === '/healthz') {
      try { await q('SELECT 1'); } catch (e) { console.error('healthz db check failed:', e.message); res.writeHead(503); return res.end('db'); }
      res.writeHead(200); return res.end('ok');
    }
    if (!url.pathname.startsWith('/api/')) { if (req.method === 'GET' && serveStatic(req, res, url.pathname)) return; res.writeHead(404); return res.end('not found'); }
    const r = routes.map((x) => ({ x, m: x.method === req.method ? x.re.exec(url.pathname) : null })).find((y) => y.m);
    if (!r) throw new HttpError(404, 'مش موجود');
    if (req.method !== 'GET' && (req.headers['content-type'] || '').split(';')[0] !== 'application/json') throw bad('نوع الطلب غلط');
    if (req.method !== 'GET' && !originOk(req)) throw new HttpError(403, 'ممنوع');
    let body = {}; if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
      const chunks = []; let size = 0; for await (const c of req) { size += c.length; if (size > 50e3) throw bad('الطلب كبير'); chunks.push(c); }
      try { body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}; } catch { throw bad('JSON غلط'); } }
    let user = null;
    if (r.x.opts.auth !== false) { const uid = readToken(cookie(req, 'mh')); user = uid ? await one('SELECT * FROM users WHERE id=$1', uid) : null; if (!user) throw new HttpError(401, 'سجّل دخول'); }
    if (r.x.opts.owner && user.role !== 'owner') throw new HttpError(403, 'ده مش متاح لحسابك');
    const out = await r.x.fn({ req, res, body, user, query: Object.fromEntries(url.searchParams), params: r.m.groups || {}, ip });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(out));
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500; if (status === 500) console.error(e);
    if (res.headersSent) return res.end();
    res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: status === 500 ? 'حصلت مشكلة عندنا' : e.message }));
  }
});

migrate()
  .then(() => server.listen(PORT, () => console.log(`Megahed's Home on :${PORT} (assets ${VERSION}, postgres ${DB.host}/${DB.database}, ${DB.tls ? 'TLS' : 'no TLS'})`)))
  .catch((e) => { console.error('cannot start: database not ready:', e.message); process.exit(1); });

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { server.close(() => pool.end().then(() => process.exit(0))); setTimeout(() => process.exit(0), 5000).unref(); });
