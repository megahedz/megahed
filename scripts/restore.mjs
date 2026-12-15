// Put a backup file back. One transaction: the whole household returns or nothing changes.
// usage: DATABASE_URL=postgres://... node scripts/restore.mjs backup.json [--force]
import fs from 'node:fs';
import { pool, migrate, restoreBackup, DB } from '../lib/db.js';

const args = process.argv.slice(2);
const force = args.includes('--force');
const file = args.find((a) => !a.startsWith('--'));
if (!file) { console.error('usage: node scripts/restore.mjs <backup.json|-> [--force]'); process.exit(1); }
let raw;
if (file === '-') raw = fs.readFileSync(0, 'utf8');   // docker compose exec -T app node scripts/restore.mjs - < backup.json
else {
  if (!fs.existsSync(file)) { console.error(`no such file: ${file}`); process.exit(1); }
  raw = fs.readFileSync(file, 'utf8');
}
let data;
try { data = JSON.parse(raw); } catch (e) { console.error(`cannot read the backup: ${e.message}`); process.exit(1); }

console.log(`restoring into ${DB.host}/${DB.database}${force ? ' (wiping what is there)' : ''}`);
await migrate();
try {
  const counts = await restoreBackup(data, { force });
  console.log('restored: ' + Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', '));
} catch (e) {
  console.error(`restore failed, nothing was changed: ${e.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
