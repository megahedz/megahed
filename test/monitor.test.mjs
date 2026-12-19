// شاشة «السيرفر»: نودز n8n اللي بتقرا الأرقام، والبرنامج اللي بيقرا منها.
// التست بيشغّل نفس كود النود (من الملف اللي هيتلصق في n8n) على أرقام الجهاز اللي بيشتغل عليه،
// وبيحط الرد قدام البرنامج زي ما n8n بيعمل بالظبط، ويتأكد من قواعد الصدق: مفيش رقم مخترع،
// والقراءة القديمة أو الرد الفاشل بيتقالوا بدل ما يعدّوا كأنهم قراءة دلوقتي.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { scratchDb, startServer, client } from './lib.mjs';

const require = createRequire(import.meta.url);
const here = (p) => new URL(p, import.meta.url);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

const nodes = JSON.parse(fs.readFileSync(here('../deploy/n8n/mh-server-status.nodes.json'), 'utf8'));
const codeNode = nodes.nodes.find((x) => x.type === 'n8n-nodes-base.code');
const webhookNode = nodes.nodes.find((x) => x.type === 'n8n-nodes-base.webhook');
const jsCode = codeNode.parameters.jsCode;
// n8n بيلف كود النود في دالة async وبيحط $json وhelpers، وبنعمل زيها بالظبط هنا
const runNode = new Function('$json', 'require', 'helpers', `return (async function(){ ${jsCode} }).call({ helpers });`);

const CONTAINERS = [
  { Names: ['/megaheds-home-app'], State: 'running', Status: 'Up 3 hours', Image: 'megaheds-home:latest' },
  { Names: ['/n8n'], State: 'running', Status: 'Up 2 days', Image: 'n8nio/n8n' },
  { Names: ['/vaultwarden'], State: 'exited', Status: 'Exited (1) 4 hours ago', Image: 'vaultwarden/server' },
];
const dockerUp = { httpRequest: async () => ({ statusCode: 200, body: CONTAINERS }) };
const dockerDown = { httpRequest: async () => { throw new Error('connect ECONNREFUSED 172.18.0.5:2375'); } };

try {
  // ---------- 1. الوركفلو نفسه: نودز سليمة ومربوطة، والـ webhook محمي ----------
  assert.equal(nodes.nodes.length, 2, 'نودز قليلة ومقصودة: webhook وقراءة');
  for (const nd of nodes.nodes) {
    assert.ok(nd.id && nd.name && nd.type && nd.typeVersion && Array.isArray(nd.position), `${nd.name}: نود كامل`);
  }
  assert.equal(webhookNode.parameters.httpMethod, 'GET', 'قراءة بس');
  assert.equal(webhookNode.parameters.path, 'mh-server-status');
  assert.equal(webhookNode.parameters.authentication, 'headerAuth', 'الـ webhook مش مفتوح: Header Auth');
  assert.equal(webhookNode.parameters.responseMode, 'lastNode', 'الرد بيرجع من النود الأخيرة كـ JSON');
  assert.equal(nodes.connections[webhookNode.name].main[0][0].node, codeNode.name, 'مربوطين ببعض');
  assert.doesNotMatch(jsCode, /docker\(['"]POST|method:\s*['"]POST/i, 'كود القراءة مبيعملش POST على دوكر');
  assert.match(jsCode, /containers\/json\?all=true/, 'بيسأل دوكر عن الكونتينرات');
  ok('الوركفلو: webhook GET محمي بـ Header Auth بيرجع JSON من نود القراءة، ومفيش أي كتابة على دوكر');

  // ---------- 2. كود النود على أرقام حقيقية من الجهاز ----------
  const out = await runNode({ headers: { 'x-mh-token': 'secret' } }, require, dockerUp);
  const j = out[0].json;
  assert.equal(j.ok, true, 'قراءة ناجحة');
  assert.ok(Number.isFinite(j.cpu.pct) && j.cpu.pct >= 0 && j.cpu.pct <= 100, 'نسبة معالج معقولة');
  assert.ok(Array.isArray(j.cpu.per_core) && j.cpu.per_core.length >= 1, 'عمود لكل نواة');
  assert.ok(j.mem.total > 0 && j.mem.used >= 0 && j.mem.avail >= 0, 'رام بأرقام بايت');
  assert.ok(j.host.cores === j.cpu.per_core.length, 'عدد الأنوية زي عدد الأعمدة');
  assert.equal(j.disks[0].mount, '/', 'ديسك النظام دايمًا موجود');
  assert.ok(j.disks[0].total > 0 && j.disks[0].pct >= 0 && j.disks[0].pct <= 100, 'أرقام ديسك معقولة');
  assert.ok(j.disks.every((d) => d.mount !== '/home' || d.total !== j.disks[0].total), '/home مش متكرر لو نفس الديسك');
  assert.equal(j.containers.length, 3, 'الكونتينرات كلها');
  assert.equal(j.containers_down, 1, 'والواقف بيتحسب');
  assert.equal(j.containers[0].state, 'exited', 'الواقف بيطلع الأول');
  assert.ok(j.missing.includes('/mnt/hdd'), 'الهارد الخارجي اللي مش مربوط بيتقال، مش بيتشال في صمت');
  assert.ok(Number.isFinite(j.ts), 'الرد معاه وقته');
  ok('كود النود: معالج ورام وديسك وكونتينرات من نفس الجهاز، واللي مش مربوط بيتقال');

  // ---------- 3. من غير توكن، ومن غير دوكر: بيقول، مش بيخترع ----------
  const noTok = (await runNode({ headers: {} }, require, dockerUp))[0].json;
  assert.equal(noTok.ok, false, 'من غير توكن مفيش أرقام');
  assert.match(noTok.why, /التوكن/);
  const noDocker = (await runNode({ headers: { 'x-mh-token': 'secret' } }, require, dockerDown))[0].json;
  assert.equal(noDocker.ok, true, 'باقي القراءة بتكمل');
  assert.deepEqual(noDocker.containers, [], 'مفيش كونتينرات مخترعة');
  assert.equal(noDocker.containers_down, 0);
  assert.match(noDocker.docker_error, /ECONNREFUSED/, 'وبيقول إن دوكر مش راد');
  ok('من غير توكن أو من غير دوكر: الشاشة بتعرف، ومفيش صفر ولا كونتينر مخترع');

  // ---------- 4. البرنامج بيقرا من الـ webhook ----------
  // خادم صغير بيلعب دور n8n: بيشغّل نفس كود النود وبيرد زي ما بيعمل
  let mode = 'ok';
  const n8n = http.createServer(async (req, res) => {
    if (req.url.startsWith('/webhook/mh-server-status')) {
      if (mode === 'deny') { res.writeHead(403); return res.end('{}'); }
      if (req.headers['x-mh-token'] !== 'secret') { res.writeHead(403); return res.end('{}'); }
      if (mode === 'boom') { res.writeHead(500); return res.end('{"message":"workflow failed"}'); }
      if (mode === 'garbage') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('<html>nope'); }
      const body = (await runNode({ headers: req.headers }, require, mode === 'nodocker' ? dockerDown : dockerUp))[0].json;
      if (mode === 'old') body.ts = Date.now() - 10 * 60e3;
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(body));
    }
    res.writeHead(404); res.end('{}');
  });
  await new Promise((r) => n8n.listen(0, '127.0.0.1', r));
  const n8nUrl = `http://127.0.0.1:${n8n.address().port}/webhook/mh-server-status`;

  const db = await scratchDb();
  const port = 3900 + Math.floor(Math.random() * 200);
  const { srv, base } = await startServer(db.url, port, { N8N_MONITOR_URL: n8nUrl, N8N_MONITOR_TOKEN: 'secret', LIVE_INTERVAL_MINUTES: '0', MONITOR_CACHE_MS: '0' });
  const him = client(base), her = client(base);
  try {
    await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@x.com', name: 'محمد', password: 'password1' });
    const { code } = (await him('POST', '/api/invite')).body;
    await her('POST', '/api/register', { invite: code, email: 'her@x.com', name: 'بسنت', password: 'password1' });

    const live = (await him('GET', '/api/server')).body;
    assert.equal(live.ok, true);
    assert.ok(live.age_s <= 5, 'القراءة من ثواني');
    assert.equal(live.stale, false);
    assert.equal(live.containers_down, 1);
    assert.equal(live.disks[0].mount, '/');
    assert.ok(live.mem.total > 0);
    ok('البرنامج: بياخد الرد من n8n ويعرضه زي ما هو');

    mode = 'old';
    const old = (await him('GET', '/api/server')).body;
    assert.equal(old.ok, true, 'القراءة القديمة بتفضل معروضة');
    assert.equal(old.stale, true, 'بس متعلمة إنها قديمة');
    assert.ok(old.age_s >= 9 * 60);
    ok('رد قديم من n8n: بيتعرض ومتعلم إنه قديم، مش كأنه دلوقتي');

    mode = 'deny';
    const denied = (await him('GET', '/api/server')).body;
    assert.equal(denied.ok, false);
    assert.match(denied.why, /التوكن/);
    assert.ok(Array.isArray(denied.steps) && denied.steps.length >= 2, 'ومعاها خطوات التظبيط');

    mode = 'boom';
    const boom = (await him('GET', '/api/server')).body;
    assert.equal(boom.ok, false);
    assert.match(boom.why, /500/);

    mode = 'garbage';
    const garbage = (await him('GET', '/api/server')).body;
    assert.equal(garbage.ok, false);
    assert.match(garbage.why, /JSON/);
    ok('n8n بيرفض، بيقع، أو بيرد بكلام مش JSON: الشاشة بتقول، ومش بتعرض رقم');

    mode = 'nodocker';
    const nd = (await him('GET', '/api/server')).body;
    assert.equal(nd.ok, true, 'القراءة بتكمل');
    assert.deepEqual(nd.containers, []);
    assert.match(nd.docker_error, /ECONNREFUSED/);
    ok('دوكر مش راد: باقي الشاشة شغالة وبتقول إن الكونتينرات مش معروفة');

    // الكاش: مع الافتراضي (١٥ ثانية) طلبين ورا بعض = تنفيذ وركفلو واحد بس
    process.env.N8N_MONITOR_URL = n8nUrl;
    process.env.N8N_MONITOR_TOKEN = 'secret';
    delete process.env.MONITOR_CACHE_MS;
    const { serverStatus } = await import('../lib/monitor.js');
    mode = 'ok';
    const one = await serverStatus();
    const two = await serverStatus();
    assert.equal(one.ok, true);
    assert.equal(two.ts, one.ts, 'الطلب التاني في نفس الـ ١٥ ثانية بياخد نفس الرد من غير تنفيذ جديد');
    ok('الكاش قصير (١٥ ثانية) بيمنع تنفيذ وركفلو مع كل فتحة شاشة');

    assert.equal((await her('GET', '/api/server')).status, 403, 'المراقبة للمالك وحده');
    assert.equal((await client(base)('GET', '/api/server')).status, 401, 'ومن غير دخول مفيش حاجة');
    ok('حساب المدام والزائر: مرفوضين');
  } finally {
    srv.kill(); await db.drop();
  }
  n8n.close();

  console.log(`\nall ${n} checks passed`);
} catch (err) { console.error('FAILED', err); process.exitCode = 1; }
