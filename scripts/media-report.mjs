// What MiniDLNA is serving, folder by folder: how many files, how much space, and the newest file in
// it. Nothing is deleted and nothing is changed: this only reads the ContentDirectory and prints.
//
//   node --no-warnings scripts/media-report.mjs
//
// MINIDLNA_URL comes from the environment or from .env next to this repo.
import fs from 'node:fs';
import { browse } from '../lib/minidlna.js';

if (!process.env.MINIDLNA_URL) {
  try {
    const env = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8');
    const line = env.split('\n').find((l) => l.startsWith('MINIDLNA_URL='));
    if (line) process.env.MINIDLNA_URL = line.slice('MINIDLNA_URL='.length).trim();
  } catch { /* no .env: the variable has to be in the environment */ }
}

const size = (b) => (!b ? '—' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.round(b / 1e3) + ' KB');
const rows = [];

async function walk(id, path, depth) {
  if (depth > 4) return;
  let items;
  try { ({ items } = await browse(id)); } catch (e) { rows.push({ path, error: e.message }); return; }
  const files = items.filter((i) => !i.is_dir);
  if (files.length) {
    const bytes = files.reduce((n, f) => n + (f.size || 0), 0);
    const dates = files.map((f) => String(f.date || '')).filter(Boolean).sort();
    rows.push({ path, files: files.length, bytes, newest: dates.length ? dates[dates.length - 1].slice(0, 10) : '—' });
  }
  for (const d of items.filter((i) => i.is_dir)) await walk(d.id, path + ' / ' + d.title, depth + 1);
}

if (!process.env.MINIDLNA_URL) { console.error('MINIDLNA_URL مش موجود — حطه في .env أو البيئة.'); process.exit(1); }
await walk('0', 'الميديا', 0);
if (!rows.length) { console.log('مفيش حاجة، أو MiniDLNA مش بيرد.'); process.exit(0); }
console.log('الفولدر'.padEnd(46), 'ملفات'.padStart(7), 'الحجم'.padStart(10), '  أحدث ملف');
for (const r of rows) {
  if (r.error) { console.log(r.path.padEnd(46), '  خطأ: ' + r.error); continue; }
  console.log(r.path.padEnd(46), String(r.files).padStart(7), size(r.bytes).padStart(10), '  ' + r.newest);
}
console.log('\nالإجمالي:', rows.reduce((n, r) => n + (r.files || 0), 0), 'ملف —');

// where the media actually lives on this machine: MiniDLNA's own config, and the mounts of every
// container that exists (stopped ones too), so a stack that was removed still shows its old paths
import { execSync } from 'node:child_process';
const sh = (cmd) => { try { return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };
console.log('\n== مسارات الميديا في إعداد الميني دلنا ==');
const conf = sh('grep -h "^media_dir" /etc/minidlna.conf /etc/minidlna/minidlna.conf 2>/dev/null');
console.log(conf.trim() || '(مفيش ملف إعداد مقروء بـ media_dir)');
console.log('\n== كونتينرات موجودة (حتى الواقفة) ومساحاتها ==');
const ps = sh('docker ps -a --format "{{.Names}}|{{.Image}}|{{.Status}}"');
if (!ps.trim()) console.log('(مفيش دوكر أو مفيش كونتينرات)');
for (const line of ps.trim().split('\n').filter(Boolean)) {
  const [name, image, status] = line.split('|');
  console.log(`\n${name}  [${image}]  ${status}`);
  const mounts = sh(`docker inspect -f '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{"\\n"}}{{end}}' ${name}`);
  for (const m of mounts.trim().split('\n').filter(Boolean)) console.log('   ' + m);
}
