// شاشة السيرفر من غير n8n: البرنامج بيقرا دوكر من السوكيت مباشرة. الاختبار بمحرك دوكر مزيّف
// على سوكيت يونكس، عشان مايعتمدش على سيرفر حقيقي.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { spawn } from 'node:child_process';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
const sock = path.join(os.tmpdir(), `mh-docker-${process.pid}.sock`);
try { fs.unlinkSync(sock); } catch { /* مفيش */ }

const containers = [
  { Id: 'a1', Names: ['/megaheds-home-app'], Image: 'megaheds-home', State: 'running', Status: 'Up 2 hours (healthy)', Labels: { 'com.docker.compose.project': 'megaheds-home', 'com.docker.compose.service': 'app' } },
  { Id: 'a2', Names: ['/jellyfin'], Image: 'jellyfin', State: 'running', Status: 'Up 3 hours', Labels: {} },
  { Id: 'a3', Names: ['/qbittorrent'], Image: 'linuxserver/qbittorrent', State: 'running', Status: 'Up 3 hours', Labels: {} },
  { Id: 'a4', Names: ['/nextcloud'], Image: 'nextcloud', State: 'exited', Status: 'Exited (1) 4 minutes ago', Labels: {} },
];
const calls = [];
const frame = (text) => { const body = Buffer.from(text); const head = Buffer.alloc(8); head[0] = 1; head.writeUInt32BE(body.length, 4); return Buffer.concat([head, body]); };

const docker = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/version') return send({ ApiVersion: '1.45' });
  if (u.pathname === '/containers/json') return send(containers);
  if (u.pathname === '/system/df') return send({ LayersSize: 0, Images: [{ Size: 1000, Containers: 1 }, { Size: 500, Containers: 0 }], Containers: [{ SizeRw: 200 }], Volumes: [{ UsageData: { Size: 300 } }], BuildCache: [{ Size: 50 }] });
  const m = u.pathname.match(/^\/containers\/([^/]+)\/(logs|restart|stop|start)$/);
  if (m) {
    const name = decodeURIComponent(m[1]);
    calls.push(`${m[2]}:${name}`);
    if (!containers.some((c) => c.Names[0] === '/' + name)) return send({ message: 'No such container' }, 404);
    if (m[2] === 'logs') { res.writeHead(200, { 'Content-Type': 'application/vnd.docker.raw-stream' }); return res.end(Buffer.concat([frame('2026-12-20T14:00:00Z خطأ في الاتصال\n'), frame('2026-12-20T14:00:01Z حاجة تانية\n')])); }
    return send({}, 204);
  }
  send({ message: 'not found' }, 404);
});
await new Promise((r) => docker.listen(sock, r));

// البروكسي المقفول اللي بيشوف السوكيت؛ البرنامج بيتكلم معاه هو بس
const proxyPort = 4900 + Math.floor(Math.random() * 60);
const proxy = spawn('node', ['deploy/proxy/proxy.mjs'], { env: { ...process.env, SOCKET_PATH: sock, PORT: String(proxyPort) }, stdio: ['ignore', 'ignore', 'inherit'] });
const proxyBase = `http://127.0.0.1:${proxyPort}`;
for (let i = 0; i < 100; i++) {
  try { const r = await fetch(proxyBase + '/_ping'); if (r.ok) break; } catch { /* لسه */ }
  await new Promise((r) => setTimeout(r, 100));
}

const db = await scratchDb();
const port = 4910 + Math.floor(Math.random() * 20);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', DOCKER_PROXY_URL: proxyBase });
const him = client(base);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });

  const d = (await him('GET', '/api/server/direct')).body;
  assert.equal(d.available, true, 'السوكيت متاح');
  assert.equal(d.containers.length, 4, 'كل الحاويات');
  const jelly = d.containers.find((c) => c.name === 'jellyfin');
  assert.equal(jelly.protected, true, 'المحمية معلَّمة');
  assert.equal(d.containers.find((c) => c.name === 'nextcloud').up, false, 'الواقعة معروفة');
  assert.equal(d.disk.docker.total, 1500 + 200 + 300 + 50, 'الديسك محسوب');
  assert.ok(d.portfolio, 'البورتفوليو بيتفحص');
  assert.ok(Array.isArray(d.errors), 'آخر الأخطاء');
  ok('الشاشة بتقرا الحاويات والديسك والبورتفوليو من دوكر مباشرة');

  // من غير باسورد: مفيش أمر
  assert.equal((await him('POST', '/api/server/container/qbittorrent/restart')).status, 401, 'الأمر محتاج باسورد');
  const g = (await him('POST', '/api/control/unlock', { password: 'Home-megahed1' })).body.grant;
  const G = (method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie: him.cookie(), 'x-mh-grant': g }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
  const hdr = {};

  // المحمية بتترفض
  const p = await G('POST', '/api/server/container/jellyfin/restart');
  assert.equal(p.status, 400, 'المحمية بتترفض');
  assert.match(p.body.error, /محمية/);
  assert.ok(!calls.includes('restart:jellyfin'), 'ومابتوصلش لدوكر خالص');
  ok('الحاوية المحمية بتترفض قبل ما توصل لدوكر');

  // الريستارت العادي
  assert.equal((await G('POST', '/api/server/container/qbittorrent/restart')).status, 200);
  assert.ok(calls.includes('restart:qbittorrent'));
  ok('إعادة تشغيل حاوية عادية بتشتغل');

  // اللوجز
  const lg = (await G('GET', '/api/server/container/nextcloud/logs')).body;
  assert.match(lg.text, /خطأ في الاتصال/, 'اللوج بيتقرا صح من الإطارات');
  assert.ok(!lg.text.includes('\u0001'), 'ومفيش هيدرز في النص');
  ok('لوجز الحاوية بتوصل نص نضيف');

  // ريّح ساعة: بتوقف التقيلة بس
  const r = (await G('POST', '/api/server/rest', { minutes: 60 })).body;
  assert.deepEqual(r.stopped.sort(), ['qbittorrent'], 'وقفت qbittorrent بس (مش البرنامج ولا المحمي)');
  assert.ok(r.until > Date.now(), 'ومعاها وقت الرجوع');
  ok('«ريّح ساعة» بتوقف الخدمات التقيلة بس، والبرنامج والمحمي مابيتلمسوش');

  // صحّي: بترجع
  const w = (await G('POST', '/api/server/wake')).body;
  assert.deepEqual(w.back, ['qbittorrent'], 'اللي اتوقف رجع');
  ok('«صحّي» بترجّع اللي اتوقف');

  // لو الساعة خلصت وهي مفتوحة: بترجع لوحدها
  await G('POST', '/api/server/rest', { minutes: 60 });
  const c = new pg.Client({ connectionString: db.url, ssl: false });
  await c.connect();
  const row = await c.query("SELECT value FROM settings WHERE key='server_rest'");
  const st = JSON.parse(row.rows[0].value);
  st.until = Date.now() - 1000;
  await c.query("UPDATE settings SET value=$1 WHERE key='server_rest'", [JSON.stringify(st)]);
  await c.end();
  const after = (await him('GET', '/api/server/direct')).body;
  assert.equal(after.rest, null, 'خلص الوقت: مفيش ريست شغال');
  ok('لما الساعة تخلص الخدمات بترجع لوحدها من غير ما حد يفتح الشاشة');

  // السطر موجود بس الصلاحية مقفولة (EACCES): لازم يتقال كده، مش «السطر مش موجود»
  // بنقفل الوصول للسوكيت عن طريق مجلد من غير صلاحية تنفيذ (المستضيف هنا مابيسمحش بـchmod على سوكيت)
  const denyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-deny-'));
  const denySock = path.join(denyDir, 'docker.sock');
  const deny = http.createServer((req, res) => { res.writeHead(200); res.end('{}'); });
  await new Promise((r) => deny.listen(denySock, r));
  fs.chmodSync(denyDir, 0o000);
  const { spawnSync } = await import('node:child_process');
  const probe = spawnSync('node', ['-e', "import('./lib/serverctl.js').then(async m => console.log(JSON.stringify(await m.probe())))"], { env: { ...process.env, DOCKER_SOCK: denySock, DOCKER_PROXY_URL: '' }, encoding: 'utf8' });
  const pr = JSON.parse(probe.stdout.trim().split('\n').pop());
  assert.equal(pr.ok, false, 'مقفول');
  assert.equal(pr.denied, true, 'ومعروف إنه صلاحية مش سطر ناقص');
  deny.close(); fs.chmodSync(denyDir, 0o700); fs.rmSync(denyDir, { recursive: true, force: true });
  ok('سوكيت مقفول الصلاحية بيتقال عليه «صلاحية» مش «سطر ناقص»');

  // البروكسي: بيسمح باللي الشاشة محتاجه بس
  const ping = await fetch(proxyBase + '/version');
  assert.equal(ping.status, 200, '/version مسموح');
  const list = await fetch(proxyBase + '/containers/json?all=1');
  assert.equal(list.status, 200, 'قائمة الحاويات مسموحة');
  const logsOk = await fetch(proxyBase + '/containers/jellyfin/logs?stdout=1&stderr=1&tail=10');
  assert.equal(logsOk.status, 200, 'اللوجز مسموحة');
  const restOk = await fetch(proxyBase + '/containers/qbittorrent/restart?t=10', { method: 'POST' });
  assert.equal(restOk.status, 204, 'الريستارت مسموح');
  ok('البروكسي بيسيب الشاشة تعمل شغلها (قراءة + ريستارت)');

  // واللي مايخصهاش: مقفول بالمسار نفسه، مش بالفلاج
  for (const [m, p] of [
    ['POST', '/containers/create'],
    ['POST', '/containers/jellyfin/exec'],
    ['GET', '/containers/jellyfin/json'],
    ['GET', '/images/json'],
    ['POST', '/volumes/create'],
    ['POST', '/build'],
    ['GET', '/secrets'],
    ['GET', '/info'],
    ['POST', '/containers/jellyfin/kill'],
    ['GET', '/containers/..%2f..%2fsecrets'],
  ]) {
    const r = await fetch(proxyBase + p, { method: m });
    assert.equal(r.status, 403, `${m} ${p} مرفوض`);
  }
  ok('البروكسي بيرفض create/exec/images/volumes/secrets/kil وأي مسار مش في القائمة');

  // والبرنامج نفسه من غير سوكيت دوكر خالص
  const compose = fs.readFileSync(new URL('../docker-compose.yml', import.meta.url), 'utf8');
  const appBlock = compose.slice(compose.indexOf('  app:'), compose.indexOf('  dockerproxy:'));
  assert.ok(!appBlock.includes('/var/run/docker.sock'), 'البرنامج مالوش سوكيت');
  assert.ok(!compose.includes('group_add'), 'ومفيش group_add في أي مكان');
  assert.match(appBlock, /DOCKER_PROXY_URL: "http:\/\/dockerproxy:2375"/, 'وبيكلم البروكسي');
  const proxyBlock = compose.slice(compose.indexOf('  dockerproxy:'), compose.indexOf('  db:\n    image:'));
  assert.ok(!/\n\s+ports:/.test(proxyBlock), 'البروكسي مالوش منفذ على الهوست');
  assert.match(proxyBlock, /\/var\/run\/docker\.sock:\/var\/run\/docker\.sock:ro/, 'وهو الوحيد اللي شايف السوكيت');
  assert.match(compose, /dockerapi:\s*\n\s*internal: true/, 'والشبكة داخلية');
  ok('البرنامج من غير سوكيت ومن غير group_add، والبروكسي من غير منفذ وعلى شبكة داخلية');
} finally {
  srv.kill(); proxy.kill(); docker.close(); try { fs.unlinkSync(sock); } catch { /* اتمسح */ } await db.drop();
}
