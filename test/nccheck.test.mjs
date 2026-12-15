// The connection check has to tell the truth in both directions: a good token passes, a wrong one fails.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { fakeNextcloud } from './fake-nextcloud.mjs';

const run = (env) => new Promise((resolve) => {
  const p = spawn('node', ['--no-warnings', 'scripts/nc-check.mjs'], { env: { ...process.env, ...env } });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => resolve({ code, out }));
});

const nc = await fakeNextcloud();
try {
  const good = await run({ NEXTCLOUD_URL: nc.url, NEXTCLOUD_USER: nc.user, NEXTCLOUD_APP_PASSWORD: nc.pass, NEXTCLOUD_DIR: 'MegahedsHome' });
  assert.equal(good.code, 0, good.out);
  assert.match(good.out, /نسخة 31\.0\.0/);
  assert.match(good.out, /التوكن مقبول/);
  assert.match(good.out, /الكتابة شغالة/);
  assert.match(good.out, /النتيجة: تمام/);
  assert.ok(!good.out.includes(nc.pass), 'the app password must never be printed');
  console.log('ok good token passes, password not printed');

  const bad = await run({ NEXTCLOUD_URL: nc.url, NEXTCLOUD_USER: nc.user, NEXTCLOUD_APP_PASSWORD: 'wrong-one', NEXTCLOUD_DIR: 'MegahedsHome' });
  assert.equal(bad.code, 1);
  assert.match(bad.out, /رفض المستخدم أو التوكن/);
  console.log('ok wrong token is reported');

  const empty = await run({ NEXTCLOUD_URL: '', NEXTCLOUD_USER: '', NEXTCLOUD_APP_PASSWORD: '', NEXTCLOUD_DIR: 'MegahedsHome' });
  assert.equal(empty.code, 1);
  assert.match(empty.out, /فاضي في \.env/);
  console.log('ok unconfigured is reported');

  const dead = await run({ NEXTCLOUD_URL: 'http://127.0.0.1:59999', NEXTCLOUD_USER: 'mohamed', NEXTCLOUD_APP_PASSWORD: 'x', NEXTCLOUD_DIR: 'MegahedsHome' });
  assert.equal(dead.code, 1);
  assert.match(dead.out, /مفيش حاجة بترد/);
  console.log('ok a dead server is reported');
} finally { await nc.close(); }
