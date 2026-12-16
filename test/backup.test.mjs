// Real backup and real restore: fill a database, export through the API, restore into a fresh one,
// then log in on the restored database and check the numbers came back.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scratchDb, startServer, client, fakeNextcloud } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const a = await scratchDb(), b = await scratchDb();
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mhbak-')), 'backup.json');
const run = (args, url) => spawnSync('node', ['--no-warnings', ...args], { env: { ...process.env, DATABASE_URL: url }, encoding: 'utf8' });
let srvA, srvB, nc;

try {
  // 1. fill household A through the real API
  nc = await fakeNextcloud();
  ({ srv: srvA } = await startServer(a.url, 3800, { NEXTCLOUD_URL: nc.url, NEXTCLOUD_USER: nc.user, NEXTCLOUD_APP_PASSWORD: nc.pass }));
  const base = 'http://127.0.0.1:3800';
  const him = client(base), her = client(base);
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@x.com', name: 'محمد', password: 'password1' });
  const inv = (await him('POST', '/api/invite')).body.code;
  await her('POST', '/api/register', { invite: inv, email: 'her@x.com', name: 'بسنت', password: 'password2' });
  const acc = (await him('POST', '/api/accounts', { name: 'البنك الأهلي', kind: 'bank', balance: '1000' })).body.id;
  await him('POST', '/api/salary', { account_id: acc, amount: '21000', date: '2026-12-27' });
  await him('POST', '/api/expenses', { account_id: acc, amount: '1200.50', category: 'car', date: '2026-12-28', note: 'بنزين' });
  const month = (await him('GET', '/api/me')).body.month;
  await him('PUT', '/api/budget', { month, amount: '6000' });
  await him('POST', '/api/recurring', { title: 'حضانة عبدالله', amount: '700' });
  const milk = (await her('POST', '/api/needs', { title: 'لبن', est: '90' })).body.id;
  await her('PATCH', `/api/needs/${milk}`, { bought: true, actual: '95' });
  await him('POST', '/api/messages', { body: 'جبتي اللبن؟', need_id: milk });
  await him('POST', '/api/menu', { label: 'الجروب', kind: 'url', target: 'https://example.com/family' });
  await her('POST', '/api/messages', { body: 'لسه' });
  const upf = await fetch(base + '/api/files?' + new URLSearchParams({ title: 'فاتورة اللبن', category: 'receipt', need: String(milk) }),
    { method: 'POST', headers: { 'Content-Type': 'image/png', cookie: him.cookie() }, body: Buffer.from('89504e470d0a1a0a', 'hex') });
  assert.equal(upf.status, 200);
  const before = { money: (await him('GET', `/api/money?month=${month}`)).body, needs: (await her('GET', '/api/needs')).body, chat: (await her('GET', '/api/messages')).body.messages, habits: (await him('GET', '/api/habits')).body };

  // 2. export through the authenticated endpoint
  const exp = await him('GET', '/api/export');
  assert.equal(exp.status, 200);
  assert.match(exp.headers.get('content-disposition') || '', /attachment; filename="megaheds-home-\d{4}-\d{2}-\d{2}\.json"/);
  fs.writeFileSync(file, exp.text, { mode: 0o600 });
  const data = JSON.parse(exp.text);
  assert.equal(data.app, 'megaheds-home'); assert.equal(data.format, 1);
  assert.equal(data.users.length, 2); assert.equal(data.accounts.length, 1); assert.equal(data.salaries.length, 1);
  assert.equal(data.expenses.length, 1); assert.equal(data.menu_links.length, 1, 'his own drawer button is in the backup'); assert.equal(data.files.length, 1); assert.equal(data.files[0].title, 'فاتورة اللبن'); assert.equal(data.messages.length, 2); assert.equal(data.budgets.length, 1);
  ok(`export: ${fs.statSync(file).size} bytes, ${data.users.length} users, ${data.messages.length} messages, downloaded as an attachment`);

  // 3. restore into a fresh database, then prove it refuses to overwrite, then force
  const fresh = run(['scripts/restore.mjs', file], b.url);
  assert.equal(fresh.status, 0, fresh.stderr || fresh.stdout);
  assert.match(fresh.stdout, /restored: .*users 2/);
  ok('restore into an empty database: ' + fresh.stdout.trim().split('\n').pop());
  const again = run(['scripts/restore.mjs', file], b.url);
  assert.notEqual(again.status, 0); assert.match(again.stderr, /not empty/);
  ok('a second restore without --force refuses and changes nothing');
  const forced = run(['scripts/restore.mjs', file, '--force'], b.url);
  assert.equal(forced.status, 0, forced.stderr || forced.stdout);
  ok('restore --force wipes and puts the same household back');

  // 4. use the restored database: same logins, same money, same chat
  ({ srv: srvB } = await startServer(b.url, 3801, { NEXTCLOUD_URL: nc.url, NEXTCLOUD_USER: nc.user, NEXTCLOUD_APP_PASSWORD: nc.pass }));
  const b2 = 'http://127.0.0.1:3801';
  const him2 = client(b2), her2 = client(b2);
  assert.equal((await him2('POST', '/api/login', { email: 'him@x.com', password: 'password1' })).status, 200);
  assert.equal((await her2('POST', '/api/login', { email: 'her@x.com', password: 'password2' })).status, 200);
  const after = { money: (await him2('GET', `/api/money?month=${month}`)).body, needs: (await her2('GET', '/api/needs')).body, chat: (await her2('GET', '/api/messages')).body.messages, habits: (await him2('GET', '/api/habits')).body };
  assert.deepEqual(after.money, before.money);
  assert.deepEqual(after.needs, before.needs);
  assert.deepEqual(after.chat, before.chat);
  assert.deepEqual(after.habits, before.habits);
  const files2 = (await him2('GET', '/api/files')).body.items;
  assert.equal(files2.length, 1, 'the files index came back with the household');
  assert.equal(files2[0].title, 'فاتورة اللبن');
  const menu2 = (await him2('GET', '/api/menu')).body.links;
  assert.deepEqual(menu2.map((l) => l.label), ['الجروب'], 'and his drawer button came back with the household');
  assert.equal((await him2('GET', '/api/needs')).body.needs.find((x) => x.id === milk).files, 1, 'and it is still attached to its need');
  const opened = await fetch(b2 + `/api/files/${files2[0].id}/open`, { headers: { cookie: him2.cookie() } });
  assert.equal(opened.status, 200, 'the bytes are still in Nextcloud, so the restored row opens');
  assert.equal((await him2('POST', '/api/needs', { title: 'بعد الاسترجاع', est: '10' })).status, 200);
  assert.ok((await her2('GET', '/api/needs')).body.needs.some((x) => x.title === 'بعد الاسترجاع'));
  ok('restored database: both logins work, money, needs and chat are identical, and new rows still get fresh ids');
  console.log(`\nbackup and restore: ${n} checks passed`);
} catch (err) {
  console.error('FAILED', err); process.exitCode = 1;
} finally { srvA?.kill(); srvB?.kill(); await nc?.close(); await a.drop(); await b.drop(); }
