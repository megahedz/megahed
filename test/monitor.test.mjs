// شاشة «السيرفر»: القراءة اللي mh-monitor.sh بيكتبها، والحالات اللي لازم تتقال بصراحة
// (مفيش ملف، ملف باظ، قراءة قديمة)، وإن المدام ما تشوفهاش.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scratchDb, startServer, client } from './lib.mjs';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mh-monitor-'));
const statusPath = path.join(dir, 'status.json');
const db = await scratchDb();
const port = 3700 + Math.floor(Math.random() * 300);
const { srv, base } = await startServer(db.url, port, { MONITOR_STATUS: statusPath, LIVE_INTERVAL_MINUTES: '0' });
const him = client(base), her = client(base);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

const reading = (over = {}) => ({
  v: 1, ok: true, ts: Date.now(),
  host: { name: 'megahed-laptop', kernel: '6.8.0-51-generic', uptime_s: 3 * 86400 + 5 * 3600, cores: 4, load: [0.42, 0.31, 0.28] },
  cpu: { pct: 12.4, per_core: [9.8, 20.1, 4.2, 15.5] },
  mem: { total: 8e9, avail: 3.6e9, used: 4.4e9, swap_total: 2e9, swap_used: 0.2e9 },
  disks: [
    { mount: '/', total: 500e9, used: 312e9, avail: 188e9, pct: 62.4 },
    { mount: '/mnt/hdd', total: 1000e9, used: 640e9, avail: 360e9, pct: 64 },
  ],
  temps: [{ label: 'Package id 0', c: 61 }, { label: 'Core 0', c: 58 }],
  temp_max: 61, temp_label: 'Package id 0',
  containers: [
    { name: 'megaheds-home-app', state: 'running', status: 'Up 3 hours', image: 'megaheds-home:latest' },
    { name: 'n8n', state: 'running', status: 'Up 2 days', image: 'n8nio/n8n:latest' },
    { name: 'vaultwarden', state: 'exited', status: 'Exited (1) 4 hours ago', image: 'vaultwarden/server:latest' },
  ],
  containers_down: 1, docker_error: '',
  ...over,
});

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@x.com', name: 'محمد', password: 'password1' });
  const { code } = (await him('POST', '/api/invite')).body;
  await her('POST', '/api/register', { invite: code, email: 'her@x.com', name: 'بسنت', password: 'password1' });

  // 1. المراقبة لسه مش متظبطة: مفيش ملف. لازم تقول كده ومعاها الأمر، ومفيش أي رقم
  const none = (await him('GET', '/api/server')).body;
  assert.equal(none.ok, false, 'من غير ملف: مش شغالة، مش صفر');
  assert.match(none.why, /مش متظبطة/, 'وبتقول ليه');
  assert.match(none.install, /deploy\/monitor\/install\.sh/, 'ومعاها الأمر اللي بيظبطها');
  assert.equal(none.cpu, undefined, 'ومفيش أرقام مخترعة');
  ok('من غير قراءة: الشاشة بتقول المراقبة مش متظبطة، ومعاها الأمر');

  // 2. قراءة حقيقية: كل حاجة بتوصل زي ما هي، والعمر بيتحسب من وقت القراءة
  await fs.writeFile(statusPath, JSON.stringify(reading()));
  const d = (await him('GET', '/api/server')).body;
  assert.equal(d.ok, true);
  assert.equal(d.host.name, 'megahed-laptop');
  assert.equal(d.cpu.pct, 12.4);
  assert.deepEqual(d.cpu.per_core, [9.8, 20.1, 4.2, 15.5]);
  assert.equal(d.mem.total, 8e9);
  assert.equal(d.disks.length, 2, 'الديسك الرئيسي والهارد الخارجي');
  assert.equal(d.disks[1].mount, '/mnt/hdd');
  assert.equal(d.temp_max, 61);
  assert.equal(d.containers_down, 1, 'اللي واقف بيتحسب');
  assert.equal(d.containers.find((c) => c.name === 'vaultwarden').state, 'exited');
  assert.ok(d.age_s <= 2, 'القراءة دلوقتي');
  assert.equal(d.stale, false);
  ok('قراءة حديثة: الأرقام بتوصل زي ما هي والعمر بيتحسب');

  // 3. قراءة قديمة: لازم تتقال قديمة بدل ما تبان قراءة دلوقتي
  await fs.writeFile(statusPath, JSON.stringify(reading({ ts: Date.now() - 9 * 60e3 })));
  const old = (await him('GET', '/api/server')).body;
  assert.equal(old.ok, true, 'القراءة بتفضل معروضة');
  assert.equal(old.stale, true, 'بس متعلمة إنها قديمة');
  assert.ok(old.age_s >= 8 * 60, 'ومعاها من امتى');
  ok('قراءة قديمة: بتفضل معروضة ومتعلمة إنها قديمة، مفيش رقم بيتباع كأنه دلوقتي');

  // 4. ملف باظ: نفس المعاملة، بصراحة
  await fs.writeFile(statusPath, '{"v":1,"ok":true,"ts":');
  const bad = (await him('GET', '/api/server')).body;
  assert.equal(bad.ok, false);
  assert.match(bad.why, /مش سليم/);
  ok('ملف باظ: بتقول مش سليم، ومش بتعرض أي رقم');

  // 5. المدام: الشاشة دي مش ليها
  const hers = await her('GET', '/api/server');
  assert.equal(hers.status, 403, 'المراقبة للمالك وحده');
  const anon = await client(base)('GET', '/api/server');
  assert.equal(anon.status, 401, 'ومن غير دخول مفيش حاجة');
  ok('حساب المدام والزائر: مرفوضين');

  console.log(`\nall ${n} checks passed`);
} catch (err) { console.error('FAILED', err); process.exitCode = 1; } finally { srv.kill(); await db.drop(); await fs.rm(dir, { recursive: true, force: true }); }
