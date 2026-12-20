// الوصول: السيرفر بيقول الطلب جه من فين (بيت/تيلسكيل/فانل)، والتحكم مرفوض من الفانل،
// والمستندات بتوصف نفس اللي البرنامج بيعمله.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 4400 + Math.floor(Math.random() * 60);
const { srv, base } = await startServer(db.url, port, {});
const him = client(base);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

const withIp = (ip, headers = {}) => fetch(base + '/api/me', { headers: { cookie: him.cookie(), 'x-forwarded-for': ip, ...headers } });

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });

  // 1. الطريق بيتقال من السيرفر: عنوان الشبكة المحلية، عنوان تيلسكيل، والفانل
  const lan = await (await withIp('192.168.100.8')).json();
  assert.equal(lan.via, 'lan', 'عنوان الشبكة المحلية = البيت');
  const ts = await (await withIp('100.126.253.34')).json();
  assert.equal(ts.via, 'tailnet', 'عنوان 100.x = تيلسكيل');
  const fun = await (await withIp('192.168.100.8', { 'Tailscale-Funnel-Request': '1' })).json();
  assert.equal(fun.via, 'funnel', 'والهيدر = فانل، حتى لو العنوان عنوان البيت');
  ok('«متصل من»: السيرفر بيحدد البيت وتيلسكيل والفانل من الطلب نفسه');

  // 2. التحكم والحسابات مرفوضين من الفانل، ومسموحين من البيت (بعد الباسورد)
  const ctl = (h) => fetch(base + '/api/control/state', { headers: { cookie: him.cookie(), ...h } });
  assert.equal((await ctl({ 'Tailscale-Funnel-Request': '1' })).status, 403, 'التحكم مرفوض من الفانل');
  assert.equal((await fetch(base + '/api/users', { headers: { cookie: him.cookie(), 'Tailscale-Funnel-Request': '1' } })).status, 403, 'والحسابات كمان');
  assert.equal((await ctl({})).status, 200, 'ومن البيت بيفتح (وبيقول إنه مش متظبط، لأن n8n مش مربوط في الاختبار)');
  ok('الفانل: التحكم والحسابات مرفوضين، والبيت بيفتح');

  // 3. المستندات بتقول نفس الحقيقة، والـ443 مالوش لازمة
  const doc = fs.readFileSync(new URL('../docs/ACCESS.md', import.meta.url), 'utf8');
  for (const s of ['شبكة البيت', 'تيلسكيل', 'فانل', 'tailscale serve', '--https=8443', '403']) {
    assert.ok(doc.includes(s), `docs/ACCESS.md بيغطي ${s}`);
  }
  assert.match(doc, /ماتلمسش 443/, 'وبيحذّر إن 443 للبورتفوليو والفانل');
  assert.ok(!/--https=443/.test(doc), 'ومابيقولش قدّم البرنامج على 443');
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.includes('tailscale serve') && readme.includes('docs/ACCESS.md'), 'والـREADME بيشاور على المستند');
  ok('المستندات: الجدول والتحذير من 443 واللينك من الـREADME');
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { srv.kill(); await db.drop(); }
console.log(`\nall ${n} checks passed`);
