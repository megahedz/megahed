// أزرار التحكم في السيرفر: لما بروكسي دوكر يبقى قراءة بس، الشاشة لازم تقول السبب
// بدل ما الزرار يبان كأنه مابيعملش حاجة.
import assert from 'node:assert/strict';
import http from 'node:http';
import pg from 'pg';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);
let readonly = true;
const calls = [];
const proxy = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/version') return send({ ApiVersion: '1.45' });
  if (u.pathname === '/containers/json') return send([{ Id: 'h1', Names: ['/homepage'], Image: 'homepage', State: 'running', Status: 'Up 2 hours', Labels: {} }]);
  if (u.pathname === '/system/df') return send({ LayersSize: 0, Images: [], Containers: [], Volumes: [], BuildCache: [] });
  const m = u.pathname.match(/^\/containers\/([^/]+)\/(logs|restart|start)$/);
  if (m) {
    calls.push(`${req.method} ${m[2]}:${decodeURIComponent(m[1])}`);
    if (m[2] !== 'logs' && readonly) return send({ message: 'proxies are read-only' }, 403);
    return send({}, 204);
  }
  send({ message: 'not found' }, 404);
});
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;

const db = await scratchDb();
const port = 4700 + Math.floor(Math.random() * 60);
const { srv, base } = await startServer(db.url, port, {
  DOCKER_PROXY_URL: proxyUrl, PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0',
});
const him = client(base);
const pgc = new pg.Client({ connectionString: db.url, ssl: false }); await pgc.connect();
let grant = '';
const G = (method, url, body) => fetch(base + url, {
  method, headers: { 'Content-Type': 'application/json', cookie: him.cookie(), 'x-mh-grant': grant },
  body: body ? JSON.stringify(body) : undefined,
});

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  grant = (await him('POST', '/api/control/unlock', { password: 'passpass1' })).body.grant;
  assert.ok(grant, 'التصريح اتفك');

  // قراءة: شاشة السيرفر شغالة
  const stRes = await G('GET', '/api/server/direct');
  const st = await stRes.json();
  assert.equal(stRes.status, 200, 'القراءة شغالة عبر البروكسي');
  assert.ok((st.containers || []).some((c) => c.name === 'homepage'), 'والحاويات بانت');
  ok('القراءة عبر بروكسي دوكر شغالة');

  // كتابة والبروكسي قراءة بس: ٥٠٣ برسالة مفهومة
  const deniedRes = await G('POST', '/api/server/container/homepage/restart');
  const denied = await deniedRes.json();
  assert.equal(deniedRes.status, 503, 'الأمر مرفوض وبيقول ليه');
  assert.match(denied.error, /قراءة بس|POST=1/, 'والرسالة بتقول السبب: ' + denied.error);
  ok('لما البروكسي قراءة بس: رسالة بالسبب بدل زرار صامت');

  // بعد ما الصلاحية تتفتح: نفس الزرار بيشتغل فعلًا
  readonly = false;
  const doneRes = await G('POST', '/api/server/container/homepage/restart');
  assert.equal(doneRes.status, 200, 'الريستارت اتنفّذ');
  assert.ok(calls.includes('POST restart:homepage'), 'والطلب وصل لدوكر فعلًا');
  ok('بعد فتح الصلاحية: الريستارت بينفّذ فعليًا');

  // وكل محاولة اتكتبت في الـaudit
  const rows = (await pgc.query("SELECT action, result FROM audit_log WHERE action='server_restart' ORDER BY id")).rows;
  assert.equal(rows.length, 2, 'المحاولة الناجحة والفاشلة اتسجلوا');
  assert.match(String(rows[0].result), /فشل/, 'الفاشلة مكتوب فيها السبب');
  ok('كل محاولة تحكم في audit_log');
} finally {
  srv.kill(); await pgc.end(); await db.drop(); proxy.close();
}
console.log(`\nall ${n} checks passed`);
