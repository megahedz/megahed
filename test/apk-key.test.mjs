// مفتاح التوقيع: البناء مابيعملش مفتاح من نفسه، وبصمته بتتقارن، ورقم البناء بيمشي لفور بس.
// ده اللي بيخلي التحديث يتسطّب فوق التطبيق اللي على الموبايل من غير تثبيت يدوي كل مرة.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const repo = new URL('..', import.meta.url).pathname;
const build = fs.readFileSync(path.join(repo, 'android/build.sh'), 'utf8');
const auto = fs.readFileSync(path.join(repo, 'deploy/apk-autobuild.sh'), 'utf8');

// 1. السكربت نفسه مابيعملش مفتاح: مفيش genkeypair في البناء، وفيه مكان واحد بيعمل مفتاح
//    (أول تنصيب، وبأمر صريح MH_INIT_KEY=1)
assert.ok(!/genkeypair/.test(build), 'البناء مابيعملش مفتاح توقيع');
assert.match(build, /مفيش مفتاح توقيع/, 'ولو المفتاح مش موجود بيوقف ويقول');
assert.ok(build.includes('MH_CERT_SHA256'), 'وبيقارن بصمة الشهادة');
assert.ok(build.includes('MH_KEY_PASS'), 'وبياخد الباسورد من بره، مش مكتوب في السكربت');
assert.ok(!/megahome/.test(build), 'ومفيش باسورد مكتوب جوّه السكربت');
assert.ok(auto.includes('apk-key.sh'), 'واللي بينادي البناء بيقرا المفتاح من مكان واحد');

// المفتاح في git ممنوع: البصمة والباسورد والأرقام كلها على الديسك
const ignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
assert.match(ignore, /android\/keys\//, 'مجلد المفاتيح مش في git');

// 2. التجربة الحقيقية: مفتاح مؤقت، والباقي على السكربت نفسه
const keytool = spawnSync('sh', ['-c', 'command -v keytool'], { encoding: 'utf8' });
if (keytool.status !== 0) {
  console.log('ok مفتاح التوقيع: الفحوص على السكربت (اتخطّى توليد مفتاح: مفيش keytool في البيئة دي)');
  process.exit(0);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-keys-'));
const run = (extra = {}) => spawnSync('bash', [path.join(repo, 'deploy/apk-key.sh')], {
  encoding: 'utf8',
  env: { ...process.env, MH_APP_DIR: repo, MH_KEYS_DIR: dir, ...extra },
});
const values = (out) => Object.fromEntries(out.trim().split('\n').map((l) => {
  const i = l.indexOf('=');
  return [l.slice(0, i), l.slice(i + 1)];
}));

try {
  // 2أ. من غير مفتاح ومن غير MH_INIT_KEY: بيوقف ومابيعملش حاجة
  const none = run();
  assert.notEqual(none.status, 0, 'من غير مفتاح البناء بيوقف');
  assert.ok(!fs.existsSync(path.join(dir, 'mh.jks')), 'وماتعملش مفتاح من نفسه');

  // 2ب. أول تنصيب بأمر صريح: مفتاح جديد، باسورد في ملف ٦٠٠، وبصمة متسجّلة
  const first = run({ MH_INIT_KEY: '1' });
  assert.equal(first.status, 0, 'أول تنصيب بأمر صريح بيعمل مفتاح');
  assert.ok(fs.existsSync(path.join(dir, 'mh.jks')), 'المفتاح اتعمل');
  assert.equal(fs.statSync(path.join(dir, 'mh.pass')).mode & 0o777, 0o600, 'الباسورد في ملف ٦٠٠');
  const v1 = values(first.stdout);
  assert.match(v1.MH_CERT_SHA256, /^[0-9a-f]{64}$/, 'بصمة الشهادة متسجّلة');
  assert.equal(fs.readFileSync(path.join(dir, 'mh-cert.sha256'), 'utf8'), v1.MH_CERT_SHA256, 'والبصمة محفوظة على الديسك');

  // 2ج. الدورة اللي بعدها: نفس البصمة، ورقم البناء بيمشي لفوق
  const second = run();
  assert.equal(second.status, 0);
  const v2 = values(second.stdout);
  assert.equal(v2.MH_CERT_SHA256, v1.MH_CERT_SHA256, 'البصمة مابتتغيّرش بين الدورات');
  assert.ok(Number(v2.BUILD_CODE) > Number(v1.BUILD_CODE), 'رقم البناء بيمشي لفوق');

  // 2د. بصمة اتغيّرت (مفتاح مختلف): بيوقف ومابيبنيش
  fs.writeFileSync(path.join(dir, 'mh-cert.sha256'), 'deadbeef');
  const bad = run();
  assert.notEqual(bad.status, 0, 'بصمة مختلفة = وقف');
  assert.match(bad.stderr, /اتغيّرت/, 'وبيقول إن البصمة اتغيّرت');

  console.log('ok مفتاح التوقيع: مفيش مفتاح بيتعمل لوحده، البصمة متسجّلة ومقارنة، ورقم البناء بيمشي لفوق');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
