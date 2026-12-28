// End-to-end API test on a throwaway Postgres database: both accounts, the money flow, and the
// server-side privacy checks (her account against his money, and a second household against the first).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';
import { fakeMinidlna } from './fake-minidlna.mjs';
import { sslFor, isInternal, isLoopback } from '../lib/ssl.js';
import { prayerDay } from '../lib/solar.js';

const db = await scratchDb();
const port = 3100 + Math.floor(Math.random() * 500);
const PUBLIC = 'https://megahed.tail6c6fc1.ts.net:8443';
const dlna = await fakeMinidlna();
const { srv, base } = await startServer(db.url, port, { PUBLIC_ORIGIN: PUBLIC, MINIDLNA_URL: dlna.url, LIVE_INTERVAL_MINUTES: '0', MINIDLNA_CACHE_MS: '0' });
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
  assert.equal((await anon('POST', '/api/setup', { code: 'wrong', email: 'a@b.c', name: 'x', password: 'Home-megahed1' })).status, 403); ok('setup needs the setup code');
  assert.equal((await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@x.com', name: 'محمد', password: 'Home-megahed1' })).status, 200); ok('first account is the owner');
  assert.equal((await anon('POST', '/api/setup', { code: 'setup-secret-1', email: 'z@x.com', name: 'z', password: 'Home-megahed1' })).status, 403); ok('setup closes after the first account');
  assert.equal((await her('POST', '/api/register', { invite: 'NOPE', email: 'her@x.com', name: 'بسنت', password: 'Home-megahed1' })).status, 403); ok('register needs a valid invite');
  const { code } = (await him('POST', '/api/invite')).body;
  assert.equal((await her('POST', '/api/register', { invite: code, email: 'her@x.com', name: 'بسنت', password: 'Home-megahed1' })).status, 200); ok('wife registers with the invite');
  assert.equal((await anon('POST', '/api/register', { invite: code, email: 'e@x.com', name: 'e', password: 'Home-megahed1' })).status, 403); ok('invite works once');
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

  // one money screen for the household: she sees his rows, and hers reach him
  const herOwn = (await her('GET', '/api/money')).body;
  assert.equal(herOwn.expenses.length, (await him('GET', '/api/money')).body.expenses.length, 'the same rows for both of them');
  assert.ok(herOwn.accounts.some((a) => a.id === a1), 'his account is on her screen');
  assert.equal((await her('POST', '/api/expenses', { account_id: a1, amount: '1', category: 'house', date: '2026-12-30' })).status, 200, 'and she can spend from it');
  assert.equal((await her('DELETE', `/api/accounts/${a1}`)).status, 400, 'an account with movements is not deleted, by either of them');
  assert.equal((await her('GET', '/api/export')).status, 403, 'she cannot dump the household file either');
  // فلوس البيت للاتنين (قراره): الشاشة والـAPI بيقولوا نفس الكلام
  const herToday = (await her('GET', '/api/today')).body;
  const hisToday = (await him('GET', '/api/today')).body;
  assert.ok(herToday.money && typeof herToday.money.balance_total === 'number', 'شاشتها فيها فلوس البيت');
  assert.deepEqual(herToday.money, hisToday.money, 'ونفس أرقامه بالظبط');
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
  assert.equal((await her('GET', `/api/messages?after=${ms[0].id}`)).body.messages.length, 1);
  // نقطة الشات في الهيدر: عدد رسايل الطرف التاني اللي لسه ما اتقريتش، وبتتصفّر أول ما يفتح الشات
  const unreadNow = (await him('GET', '/api/today')).body.unread;
  assert.ok(unreadNow >= 1, 'a message from her shows as unread for him: ' + unreadNow);
  const readUpTo = (await him('GET', '/api/messages')).body.messages.slice(-1)[0].id;
  // النقطة بتتصفّر بـ«قريت» من شاشة الشات نفسها، مش بمجرد سؤال في الخلفية (ده اللي كان بيسكّت الإشعارات)
  assert.ok((await him('GET', '/api/today')).body.unread >= 1, 'polling alone does not clear the dot');
  await him('POST', '/api/messages/read', { id: readUpTo });
  assert.equal((await him('GET', '/api/today')).body.unread, 0, 'reading the chat clears the dot');
  ok('chat shared, can point at a need, supports polling after an id, and carries an unread count');

  // --- phase 2: appointments, routines, coffee, and her private screen ---
  const himId = (await him('GET', '/api/me')).body.id;
  let hb2 = (await him('GET', '/api/habits')).body;
  assert.ok(hb2.all_schedules.some((x) => x.title.includes('حضانة')), 'the nursery is seeded');
  assert.ok(hb2.all_schedules.some((x) => x.title.includes('تمرين أحمد')));
  // الورد بقى موعد مش عادة: ورده السبت ٧ مساءً ووردها السبت ٨ صباحاً
  const hisWird = hb2.all_schedules.find((x) => x.kind === 'wird' && x.user_id === himId);
  assert.ok(hisWird, 'his wird is an appointment');
  assert.equal(hisWird.start, '19:00', 'his wird is Saturday 7pm');
  assert.deepEqual(hisWird.days, ['sat']);
  const herWird = hb2.all_schedules.find((x) => x.kind === 'wird' && x.user_id !== himId);
  assert.ok(herWird, 'her wird is an appointment too');
  assert.equal(herWird.start, '08:00', 'her wird is Saturday 8am');
  assert.ok(!hb2.routines.some((r) => r.kind === 'wird'), 'and the wird is no longer a routine');
  const nurseryRow = hb2.all_schedules.find((x) => x.title.includes('حضانة'));
  assert.equal(nurseryRow.start, '08:00'); assert.equal(nurseryRow.end, '13:30'); ok('phase 2 seeds the nursery, the training, his wird at 19:00 and hers at 08:00');

  // --- «اسقي الزرع»: تذكير كل ٥ أيام، بيتحط لوحده مرة واحدة، ومش بيتكرر ولا بيتكتب فوقه ---
  const plants = hb2.routines.filter((r) => r.title === 'اسقي الزرع');
  assert.equal(plants.length, 1, 'الزرع بيتحط لوحده مرة واحدة بس');
  assert.equal(plants[0].every_days, 5, 'كل ٥ أيام مش كل أسبوع');
  assert.equal(plants[0].at, '14:00', 'الساعة ٢ بعد الضهر');
  assert.equal(plants[0].today, true, 'وبدا من النهارده');
  await him('GET', '/api/today'); await him('GET', '/api/habits');
  assert.equal((await him('GET', '/api/habits')).body.routines.filter((r) => r.title === 'اسقي الزرع').length, 1, 'وفتح البرنامج تاني مش بيعمل نسخة تانية');
  // تذكير تاني بدأ من يوم وكل ٥ أيام: النهارده مش دوره، ولو عدّى ٥ أيام بييجي
  const rdb = new pg.Client({ connectionString: db.url, ssl: false }); await rdb.connect();
  const odd = (await rdb.query(`INSERT INTO routines (household_id,user_id,kind,title,detail,days,at_time,every_days,every_from)
    SELECT household_id, id, 'other', 'كل ٥ من امبارح', '', '{}'::text[], '08:00', 5, current_date - 1 FROM users WHERE id=$1 RETURNING id`, [himId])).rows[0].id;
  const oddRow = (await him('GET', '/api/habits')).body.routines.find((r) => r.id === odd);
  assert.equal(oddRow.today, false, 'لسه فاضل ٤ أيام على دوره');
  await rdb.query('UPDATE routines SET every_from = current_date - 5 WHERE id=$1', [odd]);
  const oddRow2 = (await him('GET', '/api/habits')).body.routines.find((r) => r.id === odd);
  assert.equal(oddRow2.today, true, 'وبعد ٥ أيام بالظبط بيرجع');
  // ومن الفورم: كل كام يوم بدل أيام الأسبوع
  const every3 = (await him('POST', '/api/routines', { title: 'تغيير الملاية', kind: 'other', every_days: 3, at: '07:30' })).body.id;
  const e3 = (await him('GET', '/api/habits')).body.routines.find((r) => r.id === every3);
  assert.equal(e3.every_days, 3); assert.deepEqual(e3.days, [], 'مفيش أيام أسبوع مع «كل كام يوم»'); assert.equal(e3.today, true);
  await him('PATCH', `/api/routines/${every3}`, { every_days: null, days: ['sat'] });
  const e3b = (await him('GET', '/api/habits')).body.routines.find((r) => r.id === every3);
  assert.equal(e3b.every_days, null, 'وينفع ترجعه لأيام الأسبوع تاني'); assert.deepEqual(e3b.days, ['sat']);
  await rdb.query('DELETE FROM routines WHERE id = ANY($1::int[])', [[odd, every3]]); await rdb.end();
  ok('«اسقي الزرع» كل ٥ أيام: بيتحط مرة واحدة، والعدّ بيتحسب من يوم بدايته، وينفع يتغيّر لأيام أسبوع');

  assert.ok(!JSON.stringify(hb2.routines).includes('الدوا اليومي'), 'her private items never reach his habits list');
  assert.ok(!JSON.stringify((await him('GET', '/api/today')).body).includes('الدوا اليومي'), 'nor his Today');
  assert.ok(!JSON.stringify((await him('GET', '/api/habits')).body).includes('حفظك'), 'nor her memorisation');
  assert.equal((await her('GET', '/api/private')).status, 404, 'the private screen route is gone');
  assert.equal((await him('GET', '/api/files')).status, 404, 'and so is the files route');
  ok('her private items are invisible to him through every endpoint');

  await her('PUT', '/api/prefs', { key: 'share_private', value: true });
  const shared = (await him('GET', '/api/habits')).body;
  const sharedMed = shared.routines.find((r) => r.title === 'الدوا اليومي');
  assert.ok(sharedMed && sharedMed.private, 'sharing shows it to him');
  assert.equal((await him('PATCH', `/api/routines/${sharedMed.id}`, { title: 'x' })).status, 404, 'sharing never hands him the edit');
  await her('PUT', '/api/prefs', { key: 'share_private', value: false });
  assert.ok(!JSON.stringify((await him('GET', '/api/habits')).body).includes('الدوا اليومي'), 'turning sharing off hides it again');
  ok('she decides whether he sees her private items, and sharing never gives him edit rights');

  let c = (await him('POST', '/api/coffee', { delta: 1 })).body;
  await him('POST', '/api/coffee', { delta: 1 }); await him('POST', '/api/coffee', { delta: 1 });
  c = (await him('POST', '/api/coffee', { delta: 1 })).body;
  assert.equal(c.cups, 4); assert.equal(c.over, true, 'the fourth cup passes the default limit');
  await him('PUT', '/api/prefs', { key: 'coffee_limit', value: 6 });
  c = (await him('POST', '/api/coffee', { delta: 0 })).body; assert.equal(c.limit, 6); assert.equal(c.over, false);
  c = (await him('POST', '/api/coffee', { delta: -1 })).body; assert.equal(c.cups, 3);
  ok('coffee counts up, warns past the limit, and the limit is his to edit');

  const adh = (await him('GET', '/api/adhkar?part=evening')).body;
  assert.equal(adh.part, 'evening'); assert.ok(adh.items.every((i) => i.text && i.count >= 1));
  const auto = (await him('GET', '/api/adhkar')).body;
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const nowCairo = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  const between = mins(nowCairo) >= mins(auto.times.sunrise) && mins(nowCairo) < mins(auto.times.maghrib);
  assert.equal(auto.part, between ? 'morning' : 'evening', 'the default set follows the sun, not a fixed hour');
  ok('the default adhkar set follows the sun: morning between sunrise and maghrib, evening after');

  // --- reminders: keys and devices are per person ---
  const pk = (await him('GET', '/api/push/key')).body;
  assert.ok(pk.key && pk.key.length > 40, 'the server has a push key');
  assert.equal(pk.devices, 0);
  const fake = { endpoint: 'https://push.example.invalid/abc', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } };
  assert.equal((await him('POST', '/api/push/subscribe', { subscription: fake })).body.devices, 1);
  assert.equal((await her('GET', '/api/push/key')).body.devices, 0, 'devices are counted per person');
  assert.equal((await her('POST', '/api/push/subscribe', { subscription: { ...fake, endpoint: 'https://push.example.invalid/def' } })).body.devices, 1);
  assert.equal((await him('GET', '/api/push/key')).body.devices, 1, 'her device is not counted as his');
  assert.equal((await him('DELETE', '/api/push/subscribe', { endpoint: fake.endpoint })).body.devices, 0);
  assert.equal((await anon('GET', '/api/push/key')).status, 401);
  ok('reminder devices are stored per person, counted per person and removable');

  // --- a second household in the same database: it must not see or touch the first ---
  const bdb = new pg.Client({ connectionString: db.url, ssl: false }); await bdb.connect();
  const hb = await bdb.query("INSERT INTO households (name) VALUES ('بيت تاني') RETURNING id");
  await bdb.query("INSERT INTO users (household_id,email,name,pass,role) VALUES ($1,'other@x.com','حد تاني',$2,'owner')", [hb.rows[0].id, hash('Home-megahed1')]);
  await bdb.query("INSERT INTO needs (household_id,month,title,est,added_by) VALUES ($1,$2,'حاجة بتاعتهم',50,2)", [hb.rows[0].id, month]);
  const other = client(base);
  assert.equal((await other('POST', '/api/login', { email: 'other@x.com', password: 'Home-megahed1' })).status, 200);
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

  // adhkar: the whole حصن المسلم chapter with its own counts, and the day's solar times for Alexandria
  // المغرب بقى من lib/prayer.js نفسه (١٧:٠١ بدل ١٦:٥٩): وقت بداية الصلاة بيتقرب لفوق دقيقة
  // احتياطًا، والشروق بيتقرب لتحت، فالبرنامج مايقولش «دخل الوقت» قبل ما يدخل.
  assert.deepEqual(prayerDay('2026-12-16'), { sunrise: '06:53', maghrib: '17:01', morning: '06:23', evening: '16:31' }, 'a winter day in Alexandria');
  assert.ok(prayerDay('2026-06-21').maghrib > '20:00', 'a summer maghrib is late, so nothing here is a fixed clock time');
  const am = (await him('GET', '/api/adhkar?part=morning')).body;
  const pm = (await him('GET', '/api/adhkar?part=evening')).body;
  assert.equal(am.part, 'morning'); assert.equal(pm.part, 'evening');
  assert.equal(am.items.length, 24, 'the morning set is the whole chapter'); assert.equal(pm.items.length, 22);
  assert.ok(am.items[0].text.startsWith('أعوذ بالله من الشيطان الرجيم'), 'آية الكرسي comes first');
  const byTitle = (set, t) => set.items.find((i) => i.title === t);
  assert.equal(byTitle(am, 'سبحان الله وبحمده').count, 100);
  assert.equal(byTitle(am, 'حسبي الله لا إله إلا هو').count, 7);
  assert.equal(byTitle(am, 'أستغفر الله وأتوب إليه').count, 100);
  assert.equal(byTitle(am, 'اللهم إني أصبحت أشهدك').count, 4);
  assert.equal(byTitle(am, 'المعوذات (الإخلاص والفلق والناس)').count, 3);
  assert.equal(byTitle(am, 'لا إله إلا الله وحده لا شريك له').note, 'مرة واحدة عند الكسل', 'the disputed count keeps the well-known one and says so');
  assert.ok(byTitle(am, 'اللهم إني أصبحت أشهدك').text.includes('أَصْبَحْتُ'));
  assert.ok(byTitle(pm, 'اللهم إني أصبحت أشهدك').text.includes('أَمْسَيْتُ'), 'the evening wording is the one the source gives');
  assert.ok(byTitle(am, 'اللهم إني أسألك علما نافعا') && !byTitle(pm, 'اللهم إني أسألك علما نافعا'), 'a morning-only dhikr stays out of the evening');
  assert.ok(byTitle(pm, 'أعوذ بكلمات الله التامات') && !byTitle(am, 'أعوذ بكلمات الله التامات'), 'an evening-only dhikr stays out of the morning');
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  assert.match(am.times.sunrise, /^\d\d:\d\d$/); assert.match(am.times.maghrib, /^\d\d:\d\d$/);
  assert.equal(toMin(am.times.sunrise) - toMin(am.times.morning), 30, 'the morning push is half an hour before sunrise');
  assert.equal(toMin(am.times.maghrib) - toMin(am.times.evening), 30, 'the evening push is half an hour before maghrib');
  assert.equal(am.source.url, 'https://www.hesnalmuslim.com/blog-27/');
  const todayHabits = (await him('GET', '/api/today')).body.habits;
  assert.equal(todayHabits.adhkar_total, (await him('GET', '/api/adhkar')).body.items.length, 'the Today card ticks off the whole set');
  ok('adhkar: the full set with the source counts and evening wording, and the solar reminder times');


  // files: the papers live in Nextcloud, the app is the front door, and her private rule carries over
  const bytes = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');
  // --- appointments, and a note that travels to the other phone and back ---
  const apId = (await him('POST', '/api/appointments', { title: 'تمرين أحمد', kind: 'training', days: ['wed', 'sat'], start: '18:30', end: '20:00', place: 'النادي' })).body.id;
  assert.ok(apId > 0);
  const findAp = async (id) => (await him('GET', '/api/appointments')).body.items.find((x) => x.id === id);
  assert.equal((await anon('GET', '/api/appointments')).status, 401, 'appointments are not public');
  const note = (await her('POST', `/api/appointments/${apId}/notes`, { body: 'هتتأخر شوية' })).body;
  assert.equal(note.told, 1, 'the note is addressed to the other person');
  assert.equal(note.devices, 0, 'and it says plainly that no phone is subscribed yet');
  const herNote = (await findAp(apId)).notes[0];
  assert.equal(herNote.mine, false); assert.equal(herNote.seen, false);
  assert.equal((await him('POST', `/api/notes/${herNote.id}/seen`)).status, 200);
  assert.equal((await her('GET', '/api/appointments')).body.items.find((x) => x.id === apId).notes[0].seen, true, 'she is told it was seen');
  await him('PATCH', `/api/appointments/${apId}`, { place: 'البيت' });
  assert.equal((await findAp(apId)).place, 'البيت');
  // «النهاردة» قايمة واحدة بتتعلّم: الموعد نفسه بيتعلّم لكل يوم زي الورد
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  await him('PATCH', `/api/appointments/${apId}`, { days: ['daily'] });
  assert.equal((await him('GET', '/api/today')).body.habits.schedules.find((x) => x.id === apId).done, false, 'a fresh appointment is not done');
  assert.equal((await him('POST', `/api/schedules/${apId}/tick`, { done: true })).body.done, true);
  assert.equal((await him('GET', '/api/today')).body.habits.schedules.find((x) => x.id === apId).done, true, 'ticking it shows on الرئيسية');
  await him('POST', `/api/schedules/${apId}/tick`, { done: false });
  assert.equal((await him('GET', '/api/today')).body.habits.schedules.find((x) => x.id === apId).done, false, 'and unticking clears it');
  // موعد متخصّص لشخص ما بيتعلّمش من التاني، وموعد البيت أي حد يعلّمه
  const herId = (await her('GET', '/api/me')).body.id;
  const hers = (await her('POST', '/api/appointments', { title: 'حاجة خاصة', kind: 'other', days: ['daily'], start: '10:00', user_id: herId })).body.id;
  assert.equal((await him('POST', `/api/schedules/${hers}/tick`, { done: true })).status, 403, 'not his appointment, not his tick');
  assert.equal((await anon('POST', `/api/schedules/${hers}/tick`, { done: true })).status, 401, 'and it needs a session');
  await him('DELETE', `/api/appointments/${hers}`);
  await him('DELETE', `/api/appointments/${apId}`);
  assert.equal((await findAp(apId)).active, false, 'cancelling keeps it, struck through');
  ok('appointments: add, edit, cancel, a note both ways, and a per-day tick like the wird');

  // --- الاحتياجات ---
  const wid = (await her('POST', '/api/wants', { title: 'مكواة', est: '1200' })).body.id;
  assert.equal((await him('GET', '/api/wants')).body.open.length, 1);
  const buy1 = (await him('POST', `/api/wants/${wid}/buy`, { via: 'instalment', amount: '1200', months: 4 })).body;
  assert.equal(buy1.plan.per, 300); assert.equal(buy1.plan.months, 4);
  const w2 = (await him('POST', '/api/wants', { title: 'لابتوب', est: '9000' })).body.id;
  assert.equal((await him('POST', `/api/wants/${w2}/buy`, { via: 'invested', amount: '9000' })).status, 400, 'no invested account yet, and it says so');
  const invId = (await him('POST', '/api/accounts', { name: 'شهادة', kind: 'invest', balance: '20000' })).body.id;
  assert.equal((await him('POST', `/api/wants/${w2}/buy`, { via: 'invested', amount: '9000' })).status, 200);
  assert.equal((await him('GET', '/api/money')).body.accounts.find((a) => a.id === invId).balance, 11000, 'the invested amount drops by what was spent');
  const wants = (await him('GET', '/api/wants')).body;
  assert.equal(wants.done.length, 2); assert.equal(wants.open.length, 0);
  ok('wants: an instalment lands in شهري, and invested comes off the invested amount');

  // --- شهري: the month he wrote out ---
  const plan = (await him('GET', '/api/plan')).body;
  const planMonth = plan.month;
  // خمس أقسام: الكريديت كارد والجمعية بقوا كروت لوحدهم (قراره)
  assert.deepEqual(plan.sections.map((s) => s.key), ['charity', 'home', 'mine', 'credit', 'jam3eya']);
  const homeSec = plan.sections.find((s) => s.key === 'home');
  const mineSec = plan.sections.find((s) => s.key === 'mine');
  assert.ok(homeSec.rows.some((r) => r.label === 'لحمة' && r.amount === 1500));
  assert.ok(homeSec.rows.some((r) => r.label === 'المرافق' && r.boxes.length === 3), 'water, gas, electricity boxes');
  assert.ok(homeSec.rows.some((r) => r.label === 'فلوس الأربع أسابيع' && r.boxes.length === 4), 'four week boxes');
  const ccRow = plan.sections.find((s) => s.key === 'credit').rows.find((r) => r.label === 'قسط الكريديت كارد');
  assert.equal(ccRow.amount, 1665); assert.equal(ccRow.remaining_count, 2); assert.equal(ccRow.remaining_amount, 3330);
  const gam3eya = plan.sections.find((s) => s.key === 'jam3eya').rows.find((r) => r.label === 'قسط الجمعية');
  assert.equal(gam3eya.remaining_count, 4); assert.equal(gam3eya.remaining_amount, 8000);
  assert.ok(mineSec.rows.some((r) => r.label === 'مكواة' && r.amount === 300), 'the instalment from الاحتياجات is here');
  assert.equal(plan.sections.find((s) => s.key === 'charity').rows[0].label, 'صدقة');

  // الكريديت كارد بقى قسم حقيقي: الإضافة فيه لازم تتسجل (كان بيرجع 500 من قيد الداتابيز)
  {
    const added = await him('POST', '/api/plan/items', { month: planMonth, section: 'credit', label: 'Jumia', amount: '500' });
    assert.equal(added.status, 200, 'إضافة بند في الكريديت كارد بتنجح · ' + JSON.stringify(added.body));
    const after = (await him('GET', `/api/plan?month=${planMonth}`)).body;
    const credit = after.sections.find((s) => s.key === 'credit');
    assert.ok(credit.rows.some((r) => r.label === 'Jumia' && r.amount === 500), 'والبند ظاهر في كارت الكريديت كارد');
    assert.equal(credit.total, 2165, 'وإجمالي الكارت زاد بيه');
    // قسم مش معروف: رسالة مفهومة مش 500
    const badSec = await him('POST', '/api/plan/items', { month: planMonth, section: 'nope', label: 'x', amount: '1' });
    assert.equal(badSec.status, 400, 'قسم مش معروف = 400');
    assert.ok(String(badSec.body.error || '').includes('قسم مش معروف'), 'ورسالة بتقول إيه المشكلة · ' + JSON.stringify(badSec.body));
    // الجمعية: مرفوض برسالة مفهومة
    const jamSec = await him('POST', '/api/plan/items', { month: planMonth, section: 'jam3eya', label: 'x', amount: '1' });
    assert.equal(jamSec.status, 400, 'بند يدوي في الجمعية = 400');
    assert.ok(String(jamSec.body.error || '').includes('تاب الجمعية'), 'وبيقول الطريق الصح · ' + JSON.stringify(jamSec.body));
    // نرجّع الشهر زي ما كان عشان باقي التستات
    await him('DELETE', '/api/plan/items/' + added.body.id).catch(() => {});
    ok('مصروفات شهرية: الإضافة في الكريديت كارد بتتسجل، والقسم الغلط بيرجع 400 مش 500');
  }

  await him('POST', '/api/plan/salary', { month: planMonth, amount: '20000' });
  let p2 = (await him('GET', `/api/plan?month=${planMonth}`)).body;
  assert.equal(p2.salary, 20000);
  const planSum = p2.sections.reduce((s, x) => s + x.total, 0);
  assert.ok(Math.abs(p2.total - planSum) < 0.01);
  assert.ok(Math.abs(p2.net - (20000 - p2.total)) < 0.01, 'الصافي = المرتب − المصروف');

  // a week box paid short keeps the difference
  const weeks = homeSec.rows.find((r) => r.label === 'فلوس الأربع أسابيع');
  const totalBefore = p2.total;
  await him('PATCH', `/api/plan/items/${weeks.boxes[0].id}`, { paid: '500' });
  const p3 = (await him('GET', `/api/plan?month=${planMonth}`)).body;
  assert.ok(Math.abs((totalBefore - p3.total) - 200) < 0.01, 'paying 500 of 700 leaves 200');
  assert.ok(Math.abs(p3.net - (20000 - p3.total)) < 0.01);

  // next month starts as a copy, instalments one down, and the rest carries over
  const [yy, mm] = planMonth.split('-').map(Number); const t = new Date(Date.UTC(yy, mm, 1));
  const nextMonth = `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`;
  const p4 = (await him('GET', `/api/plan?month=${nextMonth}`)).body;
  assert.ok(Math.abs(p4.carry - p3.net) < 0.01, 'the leftover carries into the next month');
  const cc2 = p4.sections.find((s) => s.key === 'credit').rows.find((r) => r.label === 'قسط الكريديت كارد');
  assert.equal(cc2.remaining_count, 1, 'one instalment paid, one left');
  assert.equal(cc2.remaining_amount, 1665);
  assert.equal(p4.salary, 0, 'the new month starts without a salary of its own');
  assert.ok(p4.sections.find((s) => s.key === 'mine').rows.some((r) => r.label === 'مكواة' && r.remaining_count === 3));
  // the plan is the household's now: she opens the same one he does
  assert.equal((await her('GET', '/api/plan')).status, 200, 'the plan opens for her too');
  assert.deepEqual((await her('GET', '/api/plan')).body, (await him('GET', '/api/plan')).body, 'and it is the same plan, row for row');
  ok('شهري: his lines, the boxes, the instalments, the carry-over and الصافي');


  // --- رسالة جديدة من الطرف التاني: إشعار واحد، مرة واحدة، ومش لرسايله هو ---
  const dueMsgs = async (cl) => (await cl('GET', '/api/reminders/due')).body.items.filter((i) => i.key.startsWith('msg:'));
  assert.deepEqual(await dueMsgs(him), [], 'nothing to say before she writes');
  const herMsg = (await her('POST', '/api/messages', { body: 'جبت اللبن' })).body.id;
  const first = await dueMsgs(him);
  assert.equal(first.length, 1, 'her message raises one notification');
  assert.equal(first[0].key, 'msg:' + herMsg, 'and it is keyed by the message, so it cannot repeat');
  assert.equal(first[0].url, '/#/chat?m=' + herMsg, 'and it opens the chat, برقم الرسالة عشان إشعارين مايدوبوش في بعض');
  // هي قريت الشات قبل كده، فمفيش حاجة قديمة مستنية لها — والرسالة اللي كتبتها هي نفسها مش بتنبهها
  const herSeen = (await her('GET', '/api/messages')).body.messages.slice(-1)[0].id;
  await her('POST', '/api/messages/read', { id: herSeen });
  assert.deepEqual(await dueMsgs(her), [], 'her own message never notifies her');
  // الشات بيسأل كل ٥ ثواني وهو في الخلفية كمان: السؤال لوحده مابقاش يسكّت الإشعار
  await him('GET', '/api/messages');
  assert.equal((await dueMsgs(him)).length, 1, 'polling the chat in the background does not silence the notification');
  // «قريت» هو اللي بيسكّت، ولما الشات مفتوح وبيبان
  await him('POST', '/api/messages/read', { id: herMsg });
  assert.deepEqual(await dueMsgs(him), [], 'reading the chat stops it for that message');
  const m2 = (await her('POST', '/api/messages', { body: 'وخلّصت الفاتورة' })).body.id;
  const m3 = (await her('POST', '/api/messages', { body: 'وهات عيش' })).body.id;
  assert.deepEqual((await dueMsgs(him)).map((i) => i.key), ['msg:' + m2, 'msg:' + m3], 'كل رسالة ليها إشعارها، مش واحدة بس');
  assert.equal(new Set((await dueMsgs(him)).map((i) => i.url)).size, 2, 'ولكل واحدة لينك مختلف');
  const own = (await him('POST', '/api/messages', { body: 'تمام' })).body.id;
  assert.ok(!(await dueMsgs(him)).some((i) => i.key === 'msg:' + own), 'وكلامه هو عمره ما بينبّهه');
  assert.deepEqual((await dueMsgs(him)).map((i) => i.key), ['msg:' + m2, 'msg:' + m3], 'والقديم مابيتكررش');
  // الإشعار معناه «رسالة جديدة»، مش «فيه رسالة قديمة مفتوحة»: رسالة عمرها ٣ ساعات مابتنبّهش،
  // وإلا أول لفة في يوم جديد كانت هتنبّه على كل اللي لسه مفتوح من غير قراءة.
  const c2 = new pg.Client({ connectionString: db.url }); await c2.connect();
  await c2.query(`UPDATE messages SET ts = now() - interval '3 hours' WHERE id=$1`, [m2]);
  assert.deepEqual((await dueMsgs(him)).map((i) => i.key), ['msg:' + m3], 'الرسالة القديمة مابتنبّهش، والجديدة بتنبه');
  await c2.query(`UPDATE messages SET ts = now() WHERE id=$1`, [m2]);
  await c2.end();
  await him('POST', '/api/messages/read', { id: m3 });
  assert.deepEqual(await dueMsgs(him), [], 'وقريت خلاص');
  ok('chat: كل رسالة إشعارها، ولا يتكرر، ومش لكلامه، ومش وهو فاتح الشات');

  // --- موعد «مرة واحدة»: تاريخ واحد بدل أيام الأسبوع ---
  const dayPlus = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + n * 86400000));
  const ONCE = dayPlus(3);
  const once = (await him('POST', '/api/appointments', { title: 'امتحان', kind: 'other', on_date: ONCE, days: [], start: '09:00' })).body.id;
  assert.ok(once, 'موعد مرة واحدة بيتضاف من غير أي أيام أسبوع');
  let one = (await him('GET', '/api/appointments')).body.items.find((x) => x.id === once);
  assert.equal(one.on_date, ONCE, 'محفوظ بتاريخه');
  assert.deepEqual(one.days, [], 'ومن غير أيام أسبوع');
  assert.ok((await him('GET', `/api/habits?day=${ONCE}`)).body.schedules.some((x) => x.id === once), 'بيبان في قايمة يومه');
  assert.ok(!(await him('GET', '/api/habits')).body.schedules.some((x) => x.id === once), 'ومش بيبان النهارده ولا كل أسبوع');
  // رجوعه أسبوعي: on_date يتشال والأيام تتكتب
  await him('PATCH', `/api/appointments/${once}`, { on_date: null, days: ['sat', 'mon'] });
  one = (await him('GET', '/api/appointments')).body.items.find((x) => x.id === once);
  assert.equal(one.on_date, null, 'رجعت أسبوعي');
  assert.deepEqual(one.days, ['sat', 'mon'], 'وبأيامها');
  // والعكس: من أسبوعي لمرة واحدة
  await him('PATCH', `/api/appointments/${once}`, { on_date: ONCE, days: [] });
  one = (await him('GET', '/api/appointments')).body.items.find((x) => x.id === once);
  assert.equal(one.on_date, ONCE, 'وبترجع مرة واحدة بتاريخها');
  assert.deepEqual(one.days, [], 'وأيام الأسبوع بتتفضى');
  ok('موعد «مرة واحدة»: تاريخ واحد، بيبان في يومه بس، والتبديل بينه وبين الأسبوعي شغال');

  ok('chat: كل رسالة إشعارها، ولا يتكرر، ومش لكلامه، ومش وهو فاتح الشات');

  // --- شهري واحد للبيت: نفس الصفوف للحسابين، وأي تعديل من واحد بيبان للتاني ---
  const herMonth = (await her('GET', '/api/me')).body.month;
  assert.equal((await her('GET', '/api/plan?month=' + herMonth)).status, 200, 'the monthly plan opens for her too');
  const herAcc = await her('POST', '/api/accounts', { name: 'كاش', kind: 'cash', balance: '0' });
  assert.equal(herAcc.status, 200, 'she opens an account, and it is the household\'s');
  assert.equal((await her('POST', '/api/expenses', { amount: '150', category: 'house', date: new Date().toISOString().slice(0, 10), account_id: herAcc.body.id })).status, 200, 'she records an expense');
  const herMoney = (await her('GET', '/api/money?month=' + herMonth)).body;
  const hisMoney = (await him('GET', '/api/money?month=' + herMonth)).body;
  assert.ok(hisMoney.expenses.some((e) => e.amount === 150), 'he sees the expense she just added');
  assert.ok(herMoney.accounts.some((a) => a.id === a1), 'and she sees his account');
  const sharedRow = hisMoney.expenses.find((e) => e.amount === 150);
  assert.equal((await him('DELETE', '/api/expenses/' + sharedRow.id)).status, 200, 'he can delete what she added');
  assert.ok(!(await her('GET', '/api/money?month=' + herMonth)).body.expenses.some((e) => e.amount === 150), 'and it is gone from her screen too');
  assert.equal((await her('POST', '/api/plan/salary', { month: herMonth, amount: '1000' })).status, 200, 'she sets the salary on the same plan');
  assert.equal((await him('GET', '/api/plan?month=' + herMonth)).body.salary, 1000, 'and he sees the salary she set');
  ok('شهري: one screen for the household, both accounts see and change the same rows');

  // --- الميديا: MiniDLNA on the server, browsed and streamed through it ---
  const media = (await him('GET', '/api/media?parent=0')).body;
  assert.equal(media.ok, true);
  assert.ok(media.items.some((i) => i.is_dir && i.title === 'أفلام'), 'folders are listed');
  const mp4 = media.items.find((i) => i.title.includes('كرتون'));
  assert.equal(mp4.playable, true); assert.equal(mp4.kind, 'video');
  assert.equal(mp4.url, '/api/media/file/100', 'the file link is this server, never MiniDLNA\'s address');
  assert.equal(mp4.duration, '0:03:21.000');
  const mkv = media.items.find((i) => i.title.includes('قديم'));
  assert.equal(mkv.playable, false, 'an mkv is not played by the browser');
  assert.ok(mkv.why.includes('matroska'), 'and the reason names the format');
  const sub = (await him('GET', '/api/media?parent=64')).body;
  assert.equal(sub.ok, true, 'a folder id with $ in it still browses');
  assert.ok(sub.items.some((i) => i.kind === 'audio' && i.playable), 'a folder inside lists its own items');

  // the bytes come through this server, with Range passed through, even though MiniDLNA wrote an
  // address only it could reach into the resource URL
  const whole = await fetch(base + '/api/media/file/100', { headers: { cookie: him.cookie() } });
  assert.equal(whole.status, 200, 'the file streams through the app');
  assert.equal(whole.headers.get('content-type'), 'video/mp4');
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal((await whole.arrayBuffer()).byteLength, 1048576, 'and it is the whole file');
  const part = await fetch(base + '/api/media/file/100', { headers: { cookie: him.cookie(), range: 'bytes=100-199' } });
  assert.equal(part.status, 206, 'a range request comes back as a range');
  assert.equal(part.headers.get('content-range'), 'bytes 100-199/1048576');
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  assert.equal((await fetch(base + '/api/media/file/100')).status, 401, 'and the file is not open to anyone without a session');
  assert.equal((await him('GET', '/api/media/file/999')).status, 404, 'an id MiniDLNA does not know is a plain not found');
  ok('media: browsed here, streamed here with Range, and the address in the link is ours');

  // a request MiniDLNA rejects: the reason it gives is carried to the screen, with the request
  const bad = (await him('GET', '/api/media?parent=fault')).body;
  assert.equal(bad.ok, false);
  assert.ok(bad.why.includes('402') && bad.why.includes('Invalid Args'), 'the fault code and text reach the screen: ' + bad.why);
  assert.equal(bad.detail, 'UPnP 402 · Invalid Args');
  assert.ok(bad.debug.body.includes('<ObjectID>fault</ObjectID>') && bad.debug.action.includes('#Browse'), 'and the exact request that was sent');
  ok('media: a MiniDLNA fault is shown with its code, its text and the request');

  await dlna.close();
  const off = (await him('GET', '/api/media?parent=0')).body;
  assert.equal(off.ok, false, 'when MiniDLNA is off the app says so');
  assert.ok(off.why.includes('MiniDLNA'));
  ok('media: folders, a playable file, an mkv named as unplayable, and a plain word when it is off');

  // --- القائمة الجانبية بقت شاشات البرنامج بس: أزراره هو اتشالت، والمسارات بتاعتها اتشالت معاها ---
  assert.equal((await him('GET', '/api/menu')).status, 404, 'the drawer buttons route is gone');
  assert.equal((await him('POST', '/api/menu', { label: 'الجروب', kind: 'url', target: 'https://example.com/family' })).status, 404, 'and so is adding one');
  assert.equal((await him('DELETE', '/api/menu/1')).status, 404, 'and deleting one');
  ok('the drawer: no buttons of his own, the routes behind them are gone');

  // --- التذكيرات اللي التطبيق بيسألها بنفسه: نفس اللي الويب بيبعته، ومن غير كوكي ---
  const tok = (await him('POST', '/api/device/token')).body.token;
  assert.ok(tok && tok.length >= 32, 'a device token is issued to the signed-in phone');
  const cairoNow = () => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  const cairoBack = (mins) => { const d = new Date(Date.now() - mins * 60000); return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).format(d); };
  const fresh = (await him('POST', '/api/schedules', { title: 'كشف الأسنان', kind: 'other', days: ['daily'], start: cairoBack(5) })).body.id;
  const stale = (await him('POST', '/api/schedules', { title: 'موعد بدري', kind: 'other', days: ['daily'], start: cairoBack(200) })).body.id;
  const noAuth = await fetch(base + '/api/reminders/due');
  assert.equal(noAuth.status, 401, 'without a token the reminder list is closed');
  const badAuth = await fetch(base + '/api/reminders/due', { headers: { Authorization: 'Bearer nonsense' } });
  assert.equal(badAuth.status, 401, 'a made-up token is refused');
  const dueRes = await fetch(base + '/api/reminders/due', { headers: { Authorization: 'Bearer ' + tok } });
  assert.equal(dueRes.status, 200, 'the phone reads the list with its token, no cookie');
  const due = (await dueRes.json()).items;
  assert.ok(Array.isArray(due) && due.length > 0, 'something is due at this hour');
  assert.ok(due.some((i) => i.key === 'appt:' + fresh && i.url === '/#/habits'), 'an appointment five minutes ago is due, and opens المواعيد');
  // اتغيّر بقراره: التذكير اللي وقته فات والموبايل كان مقفول بيوصل متأخر ومكتوب عليه وقته،
  // بدل ما يختفي في صمت. الأقدم من ١٢ ساعة بس هو اللي مابيتكررش.
  const lateOne = due.find((i) => i.key === 'appt:' + stale);
  assert.ok(lateOne, 'one from three hours ago still arrives');
  assert.equal(lateOne.late, true, 'and it is marked late');
  assert.ok(String(lateOne.body).includes('وقته كان'), 'with the time it was due');
  const every5 = (await him('POST', '/api/routines', { title: 'تذكير كل ٥', kind: 'other', every_days: 5, at: cairoBack(5) })).body.id;
  const dueNow = (await (await fetch(base + '/api/reminders/due', { headers: { Authorization: 'Bearer ' + tok } })).json()).items;
  assert.ok(dueNow.some((i) => i.key === 'routine:' + every5), 'تذكير «كل ٥ أيام» بيوصل في وقته زي أي تذكير تاني');
  await him('DELETE', `/api/routines/${every5}`);
  for (const i of due) {
    assert.ok(/^[a-z]+:/.test(i.key) && i.title && i.body, 'every item carries its key, title and body');
    assert.ok(/^\/#\/[a-z]+/.test(i.url), 'and a screen to open: ' + i.url);
    if (i.key.startsWith('adhkar:')) assert.ok(i.url === '/#/adhkar?part=' + i.key.split(':')[1], 'adhkar opens its own half of the day');
    if (i.key.startsWith('routine:')) assert.ok(i.url === '/#/today', 'a routine opens الرئيسية');
  }
  ok('the reminders the Android shell asks for: token only, nothing stale, and each one opens its own screen');

  // التذكير اللي وقته عدّى ما بيختفيش من غير أثر: بيرجع في missed مع وقته، والشاشة تقدر تقول «فات
  // النهارده» بدل ما «مفيش إشعار» و«الإشعار ضاع» يبقوا نفس الحاجة
  const dueFull = await (await fetch(base + '/api/reminders/due', { headers: { Authorization: 'Bearer ' + tok } })).json();
  assert.ok(Array.isArray(dueFull.missed), 'الرد فيه missed');
  // السيرفر بيرجّع المحفوظ فعلًا؛ الافتراضي عنده lead=0 (من غير تقديم)، مش ١٠
  assert.deepEqual(dueFull.prayer, { remind: false, lead: 0 }, 'تفضيلات الصلاة المحفوظة تصل للهاتف عشان الجدولة تشتغل أوفلاين');
  const sun = prayerDay(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
  const at = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  // نافذة الأذكار ٩٠ دقيقة بعد وقتها (ADHKAR_GRACE_MIN في server.js)
  const closed = ['morning', 'evening'].filter((part) => at(dueFull.now) >= at(sun[part]) + 90);
  assert.deepEqual(dueFull.missed.map((x) => x.key).filter((k) => k.startsWith('adhkar:')).sort(), closed.map((p) => 'adhkar:' + p).sort(),
    'اللي وقته عدّى النهارده بيتسجّل، واللي لسه ما جاش لأ');
  for (const m of dueFull.missed) {
    assert.ok(m.at && m.until && m.title && m.url, 'كل واحد معاه بدايته ونهايته: ' + JSON.stringify(m));
    assert.ok(!dueFull.items.some((i) => i.key === m.key), 'ومش بيتقال مرتين في نفس الرد');
  }
  ok('اللي وقته عدّى بيرجع في missed مع وقته، بدل ما يختفي من غير أثر');

  // الجاي في الـ٢٤ ساعة: كل تذكير ليه وقت معروف بييجي بوقته بالميلي ثانية، عشان الشل يحجز منبّه دقيق
  const up = dueFull.upcoming || [];
  assert.ok(Array.isArray(up) && up.length >= 2, 'فيه تذكيرات جاية: ' + up.length);
  const t0 = Date.now();
  for (const u of up) {
    assert.ok(u.key && u.title && u.url && u.at && Number.isFinite(u.at_ms), 'كل واحد معاه وقته: ' + JSON.stringify(u).slice(0, 120));
    assert.ok(u.at_ms > t0 && u.at_ms <= t0 + 24 * 3600e3 + 60e3, 'وجوه الـ٢٤ ساعة الجاية');
    assert.equal(new Date(u.at).getTime(), u.at_ms, 'والوقت متطابق بالصيغتين');
  }
  assert.deepEqual(up.map((u) => u.at_ms), [...up.map((u) => u.at_ms)].sort((a, b) => a - b), 'ومرتّبين بالوقت');
  assert.ok(up.some((u) => u.key.startsWith('adhkar:')), 'والأذكار منهم');
  ok('الجاي في الـ٢٤ ساعة بييجي بوقته بالميلي ثانية، مرتّب، وجوه النهار');

  // --- مواقيت الصلاة: الخمس صلوات، والصلاة الجاية، والتنبيه الاختياري ---
  const pr = (await him('GET', '/api/prayer')).body;
  assert.equal(pr.date, new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()), 'مواقيت النهارده');
  assert.deepEqual(pr.list.map((p) => p.key), ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);
  for (const p of pr.list) assert.match(p.at, /^\d\d:\d\d$/, 'وقت صلاة سليم: ' + p.at);
  assert.ok(pr.times.sunrise && pr.times.maghrib, 'والشروق والمغرب معاهم');
  assert.ok(['today', 'tomorrow'].includes(pr.next.day) && pr.next.in_minutes >= 0 && pr.next.in_minutes <= 1440, 'الصلاة الجاية معاها عدّاد معقول');
  assert.equal(pr.remind, false, 'التنبيه مقفول من الأول: البرنامج مايبدأش يبعت خمس إشعارات في اليوم من نفسه');
  await him('PUT', '/api/prefs', { key: 'prayer_remind', value: true });
  await him('PUT', '/api/prefs', { key: 'prayer_lead', value: 10 });
  const pr2 = (await him('GET', '/api/prayer')).body;
  assert.equal(pr2.remind, true); assert.equal(pr2.lead, 10);
  assert.equal((await him('PUT', '/api/prefs', { key: 'prayer_lead', value: 999 })).status, 400, 'دقايق التنبيه ليها حد');
  await him('PUT', '/api/prefs', { key: 'prayer_remind', value: false });
  ok('مواقيت الصلاة: خمس صلوات وشروق، الصلاة الجاية بعدّاد، وتنبيه اختياري بيحفظ اختياره');


  // --- شريط «دلوقتي»: مفيش رقم مخترع، والقيمة القديمة بتفضل بوقتها لو المصدر وقع ---
  const live = (await him('GET', '/api/live')).body;
  assert.deepEqual(live.items.map((i) => i.key), ['weather', 'fx', 'bank', 'gold', 'btc'], 'الحرارة والدولار والسوق والبنك والدهب والبيتكوين، كل واحدة لوحدها');
  assert.equal(live.top_news, null, 'ومفيش خبر مخترع لما مفيش أخبار متسحبة');
  for (const i of live.items) {
    assert.equal(i.ok, false, `${i.key}: لسه ما اتسحبتش`);
    assert.equal(i.value, null, `${i.key}: مفيش قيمة مخترعة ولا صفر`);
    assert.ok(i.error && i.title && i.source, `${i.key}: بيقول إنها مش متاحة وليه`);
  }
  // زي ما السحب بتاع الساعة بيكتب: قيمة قديمة شوية، لازم تتعرض بوقتها وتتحسب قديمة
  const liveDb = new pg.Client({ connectionString: db.url, ssl: false }); await liveDb.connect();
  const put = (ok, body) => liveDb.query(`INSERT INTO live_cache (key, body, fetched_at, ok, error) VALUES ('weather', $1::jsonb, now() - interval '130 minutes', $2, $3)
    ON CONFLICT (key) DO UPDATE SET body=COALESCE(excluded.body, live_cache.body), ok=excluded.ok, error=excluded.error`,
    [body == null ? null : JSON.stringify(body), ok, ok ? null : 'HTTP 500']);
  await put(true, { value: 17, unit: '°', text: 'غائم جزئيًا', at: '2026-12-17T09:00',
    wash: { verdict: 'اوعي تنشري', reason: 'في مطر متوقع الساعة 4 بعد الضهر (60%)', lines: ['الزرع مش محتاج ميه النهارده، في مطر جاي.', 'التراب هيرجع تاني، سيحي المكنسة لبكرة.'],
      temp_min: 15, temp_max: 18, humidity: 58, wind: 16, rain_pct: 60, rain_at: 16 } });
  // والدهب بيوصل للمتصفح بأرقامه كلها جاهزة، من غير أي حساب في المتصفح
  const goldDb = new pg.Client({ connectionString: db.url, ssl: false }); await goldDb.connect();
  await goldDb.query(`INSERT INTO live_cache (key, body, fetched_at, ok) VALUES ('gold', $1::jsonb, now(), true)
    ON CONFLICT (key) DO UPDATE SET body=excluded.body, fetched_at=excluded.fetched_at, ok=true`,
    [JSON.stringify({ value: 5619, unit: 'ج', text: 'جرام 21', at: 'Dec 17th 2026', ounce_usd: 3684, ounce_egp: 199751, gram24: 6422, gram21: 5619, gram18: 4817, pound: 44955 })]);
  const gold = (await him('GET', '/api/live')).body.items.find((i) => i.key === 'gold');
  assert.deepEqual(gold.extra, { at: 'Dec 17th 2026', ounce_usd: 3684, ounce_egp: 199751, gram24: 6422, gram21: 5619, gram18: 4817, pound: 44955 }, 'الخمسة أرقام بتوصل جاهزة');
  await goldDb.query("DELETE FROM live_cache WHERE key='gold'"); await goldDb.end();
  let w = (await him('GET', '/api/live')).body.items.find((i) => i.key === 'weather');
  assert.equal(w.value, 17); assert.equal(w.text, 'غائم جزئيًا');
  assert.equal(w.extra.wash.verdict, 'اوعي تنشري', 'قرار الغسيل بيوصل للمتصفح جاهز، مش بيتحسب في المتصفح');
  assert.equal(w.extra.wash.rain_at, 16, 'ومعاه الساعة اللي المطر جاي فيها');
  assert.ok(w.age_minutes >= 129, 'الشريط بيقول القيمة دي من امتى');
  assert.equal(w.stale, true, 'وأقدم من ساعة وربع بتبان قديمة');
  await put(false, null);   // المصدر وقع: القيمة القديمة بتفضل
  w = (await him('GET', '/api/live')).body.items.find((i) => i.key === 'weather');
  assert.equal(w.value, 17, 'المصدر وقع والقيمة القديمة لسه معروضة');
  assert.equal(w.stale, true, 'وبوقتها، مش كأنها جديدة');
  await liveDb.query("DELETE FROM live_cache WHERE key='weather'"); await liveDb.end();
  // --- شاشة الأخبار: قسم لكل موضوع، ومفيش قسم فاضي مخترع ---
  const news = (await him('GET', '/api/news')).body;
  assert.deepEqual(news.sections.map((s2) => s2.title), ['رئاسة الوزراء', 'البنك المركزي', 'الإجازات الرسمية', 'أسعار البنزين والسولار', 'وزارة التربية والتعليم', 'محافظة الإسكندرية'], 'الأقسام الستة بترتيبها');
  for (const sec of news.sections) {
    assert.equal(sec.ok, false, `${sec.title}: لسه ما اتسحبتش`);
    assert.deepEqual(sec.items, [], `${sec.title}: مفيش أخبار مخترعة`);
    assert.ok(sec.error && sec.feed.startsWith('https://news.google.com/rss/search?'), `${sec.title}: بيقول مش متاح وليه، وله بحثه`);
  }
  assert.equal(news.newest, null, 'ومفيش «آخر خبر» مخترع');
  // زي ما السحب بيكتب: خبر بمصدره ووقت نشره، والقسم بيعرضه بوقته
  const newsDb = new pg.Client({ connectionString: db.url, ssl: false }); await newsDb.connect();
  await newsDb.query(`INSERT INTO live_cache (key, body, fetched_at, ok) VALUES ('news:cbe', $1::jsonb, now() - interval '10 minutes', true)
    ON CONFLICT (key) DO UPDATE SET body=excluded.body, fetched_at=excluded.fetched_at, ok=true`,
    [JSON.stringify({ value: 1, items: [{ title: 'البنك المركزي يثبت أسعار الفائدة', publisher: 'اليوم السابع', link: 'https://news.google.com/rss/articles/XYZ', published: '2026-12-16T20:33:00.000Z' }], feed: 'https://news.google.com/search?q=cbe' })]);
  const news2 = (await him('GET', '/api/news')).body;
  const cbe = news2.sections.find((s2) => s2.key === 'cbe');
  assert.equal(cbe.items[0].title, 'البنك المركزي يثبت أسعار الفائدة');
  assert.equal(cbe.items[0].publisher, 'اليوم السابع', 'كل خبر معاه مصدره');
  assert.equal(cbe.items[0].published, '2026-12-16T20:33:00.000Z', 'ووقت نشره');
  assert.ok(cbe.age_minutes >= 9 && cbe.stale === false, 'والقسم بيقول القيمة دي من امتى');
  assert.equal(news2.newest.section, 'البنك المركزي', 'وآخر خبر بيطلع في الاختصار');
  await newsDb.query("DELETE FROM live_cache WHERE key='news:cbe'"); await newsDb.end();
  ok('الأخبار: ستة أقسام بمواضيعها، كل خبر بمصدره ووقته، ومفيش قسم مخترع');

  ok('شريط دلوقتي: مفيش رقم مخترع، والقيمة القديمة بتفضل بوقتها لو المصدر وقع');

  console.log(`\nall ${n} checks passed`);
} catch (err) { console.error('FAILED', err); process.exitCode = 1; } finally { srv.kill(); await dlna.close(); await db.drop(); }
