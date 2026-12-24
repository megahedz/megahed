// كوفر الفولدر: لازم يبان صورة من جوّه الفولدر، مش أيقونة فولدر.
// الفولدر «صور الرحلات» فيه صورة، فالكوفر بتاعه لازم يكون الصورة نفسها.
import assert from 'node:assert/strict';
import { scratchDb, startServer, client } from './lib.mjs';
import { fakeMinidlna } from './fake-minidlna.mjs';

const dlna = await fakeMinidlna();
const db = await scratchDb();
const { srv, base } = await startServer(db.url, 8151, { MINIDLNA_URL: dlna.url });
const him = client(base);
await him('POST', '/api/setup', { code: 'setup-secret-1', name: 'محمد', email: 'him@example.com', password: 'password-123' });
const r = await him('GET', '/api/media?parent=0');
const dirs = r.body.items.filter((i) => i.is_dir);
const photos = dirs.find((d) => d.title === 'صور الرحلات');
const films = dirs.find((d) => d.title === 'أفلام');
assert.ok(photos, 'الفولدر ظاهر');
assert.ok(photos.cover && photos.cover.url, 'فولدر فيه صورة لازم ياخد كوفر');
const img = await fetch(base + photos.cover.url, { headers: { cookie: him.cookie() } });
assert.equal(img.status, 200, 'لينك الكوفر بيرجّع صورة');
assert.ok((await img.arrayBuffer()).byteLength > 0);
// فولدر فيه صوت بس: مفيش صورة جوّاه، فمفيش كوفر — وبيفضل أيقونة
assert.equal(films.cover, null, 'فولدر صوت بس مالوش كوفر');
console.log('ok 1 - كوفر الفولدر بيجي من صورة جوّاه');
srv.kill(); await db.drop();
process.exit(0);
