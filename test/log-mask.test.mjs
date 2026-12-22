// لوجز الحاويات اللي بتتعرض في شاشة السيرفر: مفيش سر بيخرج للشاشة.
import assert from 'node:assert/strict';
import { maskSecrets } from '../lib/serverctl.js';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

const cases = [
  ['Authorization: Bearer abcdef1234567890xyz', /abcdef1234567890xyz/, 'هيدر التوكن'],
  ['Authorization: token ghp_1234567890abcdefghij', /ghp_1234567890abcdefghij/, 'توكن جيتب'],
  ['password=hunter2', /hunter2/, 'باسورد في سطر'],
  ['"api_key": "k-1234567890abcdef"', /k-1234567890abcdef/, 'مفتاح API'],
  ['Cookie: mh_session=abc123def456', /abc123def456/, 'كوكي'],
  ['connecting postgres://home:s3cret@db:5432/home', /s3cret/, 'سر قاعدة البيانات'],
  ['vapid_private_key=BNc9xYzAbCdEfGhIjKlMnOpQrStUvWxYz0123456789', /BNc9xYzAbCdEfGhIjKlMnOpQrStUvWxYz0123456789/, 'مفتاح VAPID'],
  ['hash a3f9c1d4e5b60718293a4b5c6d7e8f90a1b2c3d4', /a3f9c1d4e5b60718293a4b5c6d7e8f90a1b2c3d4/, 'هيكس طويل'],
];
for (const [line, secret, label] of cases) {
  const out = maskSecrets(line);
  assert.ok(!secret.test(out), `${label}: السر اتشال`);
  assert.ok(out.includes('•'), `${label}: وفيه علامة المسح`);
}
ok('الأسرار بتتشال: توكن، باسورد، مفتاح، كوكي، رابط قاعدة بيانات، هيكس');

// الحاجات العادية ماتتلمسش
const keep = ['push sent 3 devices', 'GET /api/today 200 in 12ms', 'container mh-app started', 'sales report 2026-12-22'];
for (const k of keep) assert.equal(maskSecrets(k), k, `سطر عادي زي ما هو: ${k}`);
ok('السطور العادية ماتتغيّرش');

// اللوج الكامل: كل سر بيتشال، والسطور العادية بتفضل
const full = ['2026-12-22T01:00:00Z GET /api/today 200',
  '2026-12-22T01:00:01Z Authorization: Bearer 9f8e7d6c5b4a3210',
  '2026-12-22T01:00:02Z DB postgres://home:p@ssw0rd@db:5432/home',
  '2026-12-22T01:00:03Z push sent ok'].join('\n');
const masked = maskSecrets(full);
assert.ok(!masked.includes('9f8e7d6c5b4a3210') && !masked.includes('p@ssw0rd'), 'مفيش سر في اللوج');
assert.ok(masked.includes('GET /api/today 200') && masked.includes('push sent ok'), 'والسطور المفيدة باقية');
ok('لوج كامل: اتشال منه السر وباقي السطور زي ما هي');
console.log(`\nall ${n} checks passed`);
