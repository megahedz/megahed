// الباسورد: scrypt بملح لكل واحد، ومقارنة بوقت ثابت. مكان واحد بيتشارك بين السيرفر وسكربت إضافة عضو.
import crypto from 'node:crypto';

export function hashPass(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(String(pw), salt, 64).toString('hex')}`;
}

export function checkPass(pw, stored) {
  const [s, h] = String(stored || '').split(':');
  if (!s || !h) return false;
  const a = crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 64);
  const b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
