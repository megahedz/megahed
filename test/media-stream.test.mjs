// رابط الستريم الموقّع: المشغّل الأصلي (VLC) مالوش كوكيز، فالحق في الرابط نفسه — مربوط
// بالمستخدم وبالملف وبوقت. والملف بيطلع منه زي ما هو، مع Range عشان التقديم والتأخير.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';
import { fakeMinidlna } from './fake-minidlna.mjs';

const db = await scratchDb();
const port = 3990 + Math.floor(Math.random() * 60);
const dlna = await fakeMinidlna();
const { srv, base } = await startServer(db.url, port, { MINIDLNA_URL: dlna.url, LIVE_INTERVAL_MINUTES: '0' });
const him = client(base), anon = client(base);
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  // الملف اللي في الميديا: القايمة بقت بتدي رابط موقّع لكل ملف
  const list = (await him('GET', '/api/media?parent=0')).body;
  assert.equal(list.ok, true, 'الميديا بتفتح');
  const film = list.items.find((i) => !i.is_dir && /video\//.test(i.mime || ''));
  assert.ok(film && film.stream, 'كل ملف ليه رابط ستريم موقّع');
  assert.match(film.stream, /^\/api\/media\/stream\/.+[?]t=\d+\.\d+\.[A-Za-z0-9_-]{40,}$/, "الرابط فيه صاحبه وصلاحيته وتوقيعه");

  // 1. الرابط بيشتغل من غير كوكي (زي ما VLC بيطلب)
  const r = await fetch(base + film.stream);
  assert.equal(r.status, 200, 'الملف بيتقدّم بالتوكن بس');
  const body = await r.text();
  assert.equal(body.length, film.size, 'والرد بحجم الملف نفسه، مش صفحة خطأ');

  // 2. Range بيتعدّى زي ما هو: التقديم جوه الفيلم
  const part = await fetch(base + film.stream, { headers: { range: 'bytes=0-99' } });
  assert.equal(part.status, 206, 'طلب جزء بيرجع 206');
  assert.match(part.headers.get('content-range') || '', /^bytes 0-99\//, 'ومعاه مدى البايتات');

  // 3. من غير توكن، أو توكن معدّل، أو توكن لملف تاني: مرفوض
  assert.equal((await fetch(base + '/api/media/stream/' + encodeURIComponent(film.id))).status, 403, 'من غير توكن مرفوض');
  const tampered = film.stream.replace(/([A-Za-z0-9_-])$/, (c) => (c === 'A' ? 'B' : 'A'));
  assert.equal((await fetch(base + tampered)).status, 403, 'وتوكن معدّل مرفوض');
  const otherFile = film.stream.replace(encodeURIComponent(film.id), encodeURIComponent(film.id + 'x'));
  assert.equal((await fetch(base + otherFile)).status, 403, 'ونفس التوكن على ملف تاني مرفوض');

  // 4. التوكن المنتهي: بيتمسك قبل ما يوصل للملف
  const expired = film.stream.replace(/t=(\d+)\./, (m, exp) => `t=${Number(exp) - 7 * 3600}.`);
  assert.equal((await fetch(base + expired)).status, 403, 'وتوكن وقته خلص مرفوض');

  // 5. الرابط ده مش بديل عن الدخول لباقي الحاجات
  assert.equal((await anon('GET', '/api/media')).status, 401, 'قايمة الميديا نفسها لسه محتاجة حساب');
  ok('الستريم الموقّع: بيفتح بالتوكن، Range شغال، والتوكن المعدّل/المنتهي/الملف الغلط مرفوضين');

  console.log(`\nall ${n} checks passed`);
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { srv.kill(); await dlna.close(); await db.drop(); }
