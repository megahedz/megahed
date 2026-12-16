// Reset one person's password from the server, without touching anything else in the household.
// usage: docker compose exec app node scripts/passwd.mjs <email> 'new-password'
import crypto from 'node:crypto';
import { pool, one, q } from '../lib/db.js';

const [email, pw] = process.argv.slice(2);
if (!email || !pw) { console.error("usage: node scripts/passwd.mjs <email> 'new-password'"); process.exit(1); }
if (pw.length < 8) { console.error('the new password must be at least 8 characters'); process.exit(1); }
const mail = email.trim().toLowerCase();
const u = await one('SELECT id, name, email FROM users WHERE email=$1', mail);
if (!u) { console.error(`no account with the email ${mail} - nothing was changed`); process.exit(1); }
const salt = crypto.randomBytes(16);
const hash = `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
await q('UPDATE users SET pass=$1 WHERE id=$2', hash, u.id);
// every device token of that person is dropped too: a password change should end old sessions of the app
const tokens = await q('DELETE FROM device_tokens WHERE user_id=$1', u.id);
console.log(`password changed for ${u.email} (${u.name}). Nothing else was touched; ${tokens.rowCount} device token(s) removed.`);
await pool.end();
