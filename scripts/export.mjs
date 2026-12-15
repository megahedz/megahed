// Write the household to a backup file without going through the browser.
// usage: DATABASE_URL=postgres://... node scripts/export.mjs backup.json [household-id]
import fs from 'node:fs';
import { pool, one, exportHousehold, DB } from '../lib/db.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) { console.error('usage: node scripts/export.mjs <file.json> [household-id]'); process.exit(1); }
const idArg = args.filter((a) => !a.startsWith('--'))[1];
const h = idArg ? { id: Number(idArg) } : await one('SELECT id FROM households ORDER BY id LIMIT 1');
if (!h) { console.error('no household in this database'); process.exit(1); }
const data = await exportHousehold(h.id);
const json = JSON.stringify(data, null, 2);
const counts = Object.entries(data).filter(([, v]) => Array.isArray(v)).map(([k, v]) => `${k} ${v.length}`).join(', ');
if (file === '-') {
  process.stdout.write(json);            // stream it: docker compose exec -T app node scripts/export.mjs - > backup.json
  console.error(`wrote to stdout from ${DB.host}/${DB.database} (household ${h.id}): ${counts}`);
} else {
  fs.writeFileSync(file, json, { mode: 0o600 });
  console.log(`wrote ${file} from ${DB.host}/${DB.database} (household ${h.id}): ${counts}`);
}
await pool.end();
