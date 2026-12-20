#!/usr/bin/env node
// إضافة عضو للبيت (المدام): بالرقم والاسم، والباسورد بيتكتب مخفي ومابيتطبعش ولا بيتسجّل في
// تاريخ الشل ولا في الريبو. الباسورد القصير (سنة الميلاد مثلًا) بيتقبل، بس الحساب بيتعلّم
// إنه «باسورد ضعيف»، وده بيمنعه يدخل من الفانل العام (server.js بيرفضه) وبيسمح له من البيت وتيلسكيل.
//
//   node scripts/add-member.mjs --phone 01202009889 --name المدام
//
// مفيش أي حاجة سرية بتتكتب في الملف ده أو في .env: الباسورد بيتقرا من الكيبورد بس.
import readline from 'node:readline';
import { pool, q, one, migrate } from '../lib/db.js';
import { normalisePhone, displayPhone } from '../lib/phone.js';
import { hashPass } from '../lib/pass.js';

const args = process.argv.slice(2);
const arg = (k, d = null) => { const i = args.indexOf('--' + k); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const die = (m) => { console.error('وقفت: ' + m); process.exit(1); };

const rawPhone = arg('phone');
const name = String(arg('name', '') || '').trim();
if (!rawPhone) die('محتاج --phone 01202009889');
if (!name) die('محتاج --name (اسمها زي ما هيظهر في البرنامج)');
const phone = normalisePhone(rawPhone);
if (!phone) die(`الرقم ده مش رقم مصري مفهوم: ${rawPhone}`);

/** الباسورد من الكيبورد من غير ما يبان على الشاشة (وعلى الشاشة اللي مش تيرمنال، من السطر) */
function askPassword(prompt) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      const rl = readline.createInterface({ input: stdin });
      // resolve الأول وبعدها close: close بينده على طول جوه السطر، ولو اتعمل قبل resolve
      // بيرجّع فاضي والسكربت يقول «مفيش باسورد» وهو واخده
      rl.once('line', (line) => { resolve(line.trim()); rl.close(); });
      rl.once('close', () => resolve(''));
      return;
    }
    process.stdout.write(prompt);
    let buf = '';
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    const onData = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', onData);
        process.stdout.write('\n'); resolve(buf); return;
      }
      if (ch === '\u0003') { stdin.setRawMode(false); process.stdout.write('\n'); reject(new Error('اتلغى')); return; }
      if (ch === '\u007f' || ch === '\b') { buf = buf.slice(0, -1); return; }
      buf += ch;
    };
    stdin.on('data', onData);
  });
}

const pass = (await askPassword(`باسورد ${name} (مش هيبان وانت بتكتبه): `)).trim();
if (!pass) die('مفيش باسورد');
if (pass.length > 64) die('الباسورد طويل أوي');
const weak = pass.length < 8;

await migrate();
const owner = await one("SELECT * FROM users WHERE role='owner' ORDER BY id LIMIT 1");
if (!owner) die('مفيش صاحب بيت في الداتابيز — اعمل الإعداد الأول من البرنامج وبعدين شغّل ده');
const household = arg('household') ? Number(arg('household')) : owner.household_id;

const exists = await one('SELECT * FROM users WHERE phone=$1', phone);
if (exists) {
  await q('UPDATE users SET name=$1, pass=$2, weak_password_ok=$3, household_id=$4 WHERE id=$5',
    name, hashPass(pass), weak, household, exists.id);
  await q('DELETE FROM login_locks WHERE user_id=$1', exists.id);
  console.log(`حدّثت حساب ${name} — ${displayPhone(phone)} (${weak ? 'باسورد ضعيف: من البيت وتيلسكيل بس' : 'باسورد عادي'}).`);
} else {
  const u = await one(`INSERT INTO users (household_id, email, name, pass, role, phone, weak_password_ok)
                       VALUES ($1,$2,$3,$4,'member',$5,$6) RETURNING id`,
    household, `${phone.replace('+', '')}@phone.local`, name, hashPass(pass), phone, weak);
  console.log(`عملت حساب ${name} — ${displayPhone(phone)} (رقمه ${u.id}، ${weak ? 'باسورد ضعيف: من البيت وتيلسكيل بس' : 'باسورد عادي'}).`);
}
console.log('بتدخل من خانة واحدة في شاشة الدخول: الرقم أو الإيميل. وممكن تغيّر الباسورد بعدين من «حسابك ← غيّر الباسورد».');
await pool.end();
