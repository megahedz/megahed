// End-to-end API test on a throwaway Postgres database: both accounts, the money flow, and the
// server-side privacy checks (her account against his money, and a second household against the first).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';
import { sslFor, isInternal, isLoopback } from '../lib/ssl.js';

const db = await scratchDb();
const port = 3100 + Math.floor(Math.random() * 500);
const PUBLIC = 'https://megahed.tail6c6fc1.ts.net:8443';
const { srv, base } = await startServer(db.url, port, { PUBLIC_ORIGIN: PUBLIC });
const him = client(base), her = client(base), anon = client(base);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const hash = (pw) => { const s = crypto.randomBytes(16); return `${s.toString('hex')}:${crypto.scryptSync(pw, s, 64).toString('hex')}`; };

try {
  // --- TLS decision: the bug that crash-looped the home server, where Postgres lives at the compose name db ---
  assert.equal(sslFor('db', null), false, 'a compose service name must default to plain');
  assert.equal(sslFor('postgres', null), false);
  assert.equal(sslFor('localhost', null), false);
  assert.equal(sslFor('127.0.0.1', null), false);
  assert.equal(sslFor('ep-cool-1-1234.eu-central-1.aws.neon.tech', null).rejectUnauthorized, false, 'a dotted host is TLS');
  assert.equal(sslFor('db', 'disable'), false, 'sslmode=disable wins on a service name');
  assert.equal(sslFor('db', 'require').rejectUnauthorized, false, 'sslmode=require wins on a service name');
  assert.equal(sslFor('x.neon.tech', 'verify-full').rejectUnauthorized, true);
  assert.equal(isLoopback('db'), false, 'a service name is not loopback, so the production guard lets it through');
  assert.equal(isInternal('db'), true); assert.equal(isInternal('x.neon.tech'), false);
  ok('TLS follows an explicit sslmode, and a single-label host such as db defaults to plain');

  // a plain connection string with sslmode=disable really connects without TLS, even on a hostname that looks remote
  const u = new URL(db.url); u.hostname = 'localhost.'; // resolves to 127.0.0.1, but has a dot so it is not "internal"
  const dotted = u.toString();
  const plain = new pg.Client({ connectionString: dotted, ssl: sslFor(u.hostname, 'disable') });
  await plain.connect();
  const sess = (await plain.query('select ssl from pg_stat_ssl where pid = pg_backend_pid()')).rows[0];
  const serverSsl = (await plain.query('show ssl')).rows[0].ssl === 'on';
  await plain.end();
  assert.equal(sess.ssl, false, 'sslmode=disable gives a plain session');
  let tlsErr = null;
  const withTls = new pg.Client({ connectionString: dotted, ssl: sslFor(u.hostname, null) });
  try { await withTls.connect(); } catch (e) { tlsErr = e; } finally { try { await withTls.end(); } catch { /* never connected */ } }
  if (!serverSsl) assert.match(String(tlsErr && tlsErr.message), /does not support SSL/, 'the default for that hostname is TLS, which is the failure he saw');
  ok('sslmode=disable connects without TLS on a dotted hostname (pg_stat_ssl ssl=false)');

  assert.equal((await anon('GET', '/api/me')).status, 401); ok('anonymous is rejected');
  assert.equal((await anon('POST', '/api/setup', { code: 'wrong', email: 'a@b.c', name: 'x', password: 'password1' })).status, 403); ok('setup needs the setup code');
  assert.equal((await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@x.com', name: 'محمد', password: 'password1' })).status, 200); ok('first account is the owner');
  assert.equal((await anon('POST', '/api/setup', { code: 'setup-secret-1', email: 'z@x.com', name: 'z', password: 'password1' })).status, 403); ok('setup closes after the first account');
  assert.equal((await her('POST', '/api/register', { invite: 'NOPE', email: 'her@x.com', name: 'بسنت', password: 'password1' })).status, 403); ok('register needs a valid invite');
  const { code } = (await him('POST', '/api/invite')).body;
  assert.equal((await her('POST', '/api/register', { invite: code, email: 'her@x.com', name: 'بسنت', password: 'password1' })).status, 200); ok('wife registers with the invite');
  assert.equal((await anon('POST', '/api/register', { invite: code, email: 'e@x.com', name: 'e', password: 'password1' })).status, 403); ok('invite works once');
  assert.equal((await her('POST', '/api/invite')).status, 403); ok('wife cannot invite');
  assert.equal((await anon('POST', '/api/login', { email: 'him@x.com', password: 'bad' })).status, 401); ok('wrong password rejected');

  // his money
  const a1 = (await him('POST', '/api/accounts', { name: 'البنك الأهلي', kind: 'bank', balance: '1000' })).body.id;
  const a2 = (await him('POST', '/api/accounts', { name: 'كريديت', kind: 'card', balance: '0' })).body.id;
  assert.equal((await him('POST', '/api/salary', { account_id: a2, amount: '5' })).status, 400); ok('salary cannot go to a card');
  await him('POST', '/api/salary', { account_id: a1, amount: '20000', date: '2026-12-27' });
  await him('POST', '/api/expenses', { account_id: a1, amount: '1500.50', category: 'car', date: '2026-12-28', note: 'بنزين' });
  await him('POST', '/api/expenses', { account_id: a2, amount: '800', category: 'card', date: '2026-12-28' });
  let m = (await him('GET', '/api/money?month=2026-12')).body;
  assert.equal(m.accounts.find((a) => a.id === a1).balance, 19499.5); assert.equal(m.card_owed, 800); assert.equal(m.by_category.car, 1500.5); ok('salary and spending move balances (card counts as owed)');
  const e = m.expenses.find((x) => x.note === 'بنزين'); await him('DELETE', `/api/expenses/${e.id}`);
  m = (await him('GET', '/api/money?month=2026-12')).body; assert.equal(m.accounts.find((a) => a.id === a1).balance, 21000); ok('deleting an expense restores the balance');

  // privacy: she never sees or touches his money, through any endpoint
  for (const u of ['/api/money', '/api/accounts']) assert.equal((await her('GET', u)).status === 403 || (await her('POST', u, {})).status === 403, true);
  assert.equal((await her('POST', '/api/expenses', { account_id: a1, amount: '1', category: 'house' })).status, 403);
  assert.equal((await her('DELETE', `/api/accounts/${a1}`)).status, 403);
  assert.equal((await her('GET', '/api/export')).status, 403, 'she cannot dump the household file either');
  const herToday = (await her('GET', '/api/today')).body; assert.equal(herToday.money, undefined);
  assert.ok(!JSON.stringify(herToday).includes('20000') && !JSON.stringify(herToday).includes('البنك'));
  ok("wife cannot read or change his accounts, salary or spending (and Today carries none of it)");

  // household budget + needs flow
  const month = (await him('GET', '/api/me')).body.month;
  assert.equal((await her('PUT', '/api/budget', { month, amount: '9999' })).status, 403); ok('only he sets the monthly household amount');
  await him('PUT', '/api/budget', { month, amount: '6000' });
  const rec = (await him('POST', '/api/recurring', { title: 'حضانة عبدالله', amount: '700' })).body.id;
  let nd = (await her('GET', '/api/needs')).body; assert.equal(nd.summary.budget, 6000); assert.ok(nd.needs.find((x) => x.title === 'حضانة عبدالله' && x.est === 700)); ok('recurring item appears in the month for both of them');
  const milk = (await her('POST', '/api/needs', { title: 'لبن', est: '90' })).body.id;
  await her('PATCH', `/api/needs/${milk}`, { bought: true, actual: '95' });
  const nursery = nd.needs.find((x) => x.recurring).id; await him('PATCH', `/api/needs/${nursery}`, { bought: true, actual: '700' });
  await her('POST', '/api/small-spend', { amount: '10' });
  nd = (await him('GET', '/api/needs')).body; assert.equal(nd.summary.spent, 805); assert.equal(nd.summary.remaining, 5195); ok('remaining = amount minus actual prices of what was bought (805 spent, 5195 left)');
  await him('PATCH', `/api/recurring/${rec}`, { amount: '750' });
  const next = `${Number(month.slice(0, 4)) + (month.endsWith('12') ? 1 : 0)}-${String(month.endsWith('12') ? 1 : Number(month.slice(5)) + 1).padStart(2, '0')}`;
  const n2 = (await him('GET', `/api/needs?month=${next}`)).body; assert.equal(n2.needs.find((x) => x.recurring).est, 750);
  nd = (await him('GET', '/api/needs')).body; assert.equal(nd.needs.find((x) => x.id === nursery).actual, 700); ok('changing the nursery fee changes next months only; this month keeps what was paid');
  await her('PATCH', `/api/needs/${milk}`, { bought: false }); nd = (await him('GET', '/api/needs')).body; assert.equal(nd.summary.spent, 710); ok('un-ticking gives the money back');

  // chat
  await him('POST', '/api/messages', { body: 'جبتي اللبن؟', need_id: milk });
  await her('POST', '/api/messages', { body: 'لسه' });
  const ms = (await her('GET', '/api/messages')).body.messages; assert.equal(ms.length, 2); assert.equal(ms[0].need_title, 'لبن');
  assert.equal((await her('GET', `/api/messages?after=${ms[0].id}`)).body.messages.length, 1); ok('chat shared, can point at a need, and supports polling after an id');

  // --- a second household in the same database: it must not see or touch the first ---
  const bdb = new pg.Client({ connectionString: db.url, ssl: false }); await bdb.connect();
  const hb = await bdb.query("INSERT INTO households (name) VALUES ('بيت تاني') RETURNING id");
  await bdb.query("INSERT INTO users (household_id,email,name,pass,role) VALUES ($1,'other@x.com','حد تاني',$2,'owner')", [hb.rows[0].id, hash('password1')]);
  await bdb.query("INSERT INTO needs (household_id,month,title,est,added_by) VALUES ($1,$2,'حاجة بتاعتهم',50,2)", [hb.rows[0].id, month]);
  const other = client(base);
  assert.equal((await other('POST', '/api/login', { email: 'other@x.com', password: 'password1' })).status, 200);
  const otherMsgs = (await other('GET', '/api/messages')).body.messages;
  assert.equal(otherMsgs.length, 0, 'the other household chat is empty for them');
  assert.ok(!JSON.stringify(otherMsgs).includes('جبتي'), 'his chat never reaches the other household');
  const otherNeeds = (await other('GET', '/api/needs')).body.needs;
  assert.equal(otherNeeds.length, 1); assert.equal(otherNeeds[0].title, 'حاجة بتاعتهم');
  assert.equal((await other('PATCH', `/api/needs/${milk}`, { bought: true, actual: '1' })).status, 404);
  assert.equal((await other('DELETE', `/api/needs/${nursery}`)).status, 404);
  const crossed = await other('POST', '/api/messages', { body: 'محاولة', need_id: milk });
  assert.equal(crossed.status, 200);
  const back = (await other('GET', '/api/messages')).body.messages; assert.equal(back.at(-1).need_id, null, 'a need id from another household is dropped');
  assert.equal((await him('GET', '/api/messages')).body.messages.length, 2, 'their message never lands in his chat');
  const dump = (await other('GET', '/api/export')).body;
  assert.equal(dump.households.length, 1); assert.equal(dump.households[0].id, hb.rows[0].id);
  assert.ok(!JSON.stringify(dump).includes('جبتي') && !JSON.stringify(dump).includes('him@x.com'), 'a backup only ever holds its own household');
  ok('a second household cannot read the chat, needs or money of the first, and its backup holds only itself');
  await bdb.end();

  // a write from another site is refused; the public address behind the proxy is allowed
  const hisCookie = him.cookie();
  const post = (origin, extra = {}) => fetch(base + '/api/needs', { method: 'POST', headers: { 'Content-Type': 'application/json', origin, cookie: hisCookie, ...extra }, body: JSON.stringify({ title: 'اختبار أوريجين' }) });
  assert.equal((await post('https://evil.example')).status, 403, 'a foreign origin cannot write');
  assert.equal((await post(base)).status, 200, 'the same host is fine');
  assert.equal((await post(PUBLIC)).status, 200, 'the public address is fine even when the proxy rewrites Host');
  assert.equal((await post('https://other.ts.net', { 'x-forwarded-host': 'other.ts.net' })).status, 200, 'the proxy forwarded host is honoured');
  ok('cross-site writes are refused (403) and the public address behind the funnel is accepted');

  // static + pwa
  const sw = await (await fetch(base + '/sw.js')).text(); assert.ok(!sw.includes('__VERSION__')); ok('service worker gets a version stamp');
  assert.equal((await fetch(base + '/manifest.webmanifest')).status, 200);
  assert.equal((await fetch(base + '/../server.js')).status === 200 && (await (await fetch(base + '/..%2fserver.js')).text()).includes('createServer'), false); ok('files outside public/ are not served');
  console.log(`\nall ${n} checks passed`);
} catch (err) { console.error('FAILED', err); process.exitCode = 1; } finally { srv.kill(); await db.drop(); }
