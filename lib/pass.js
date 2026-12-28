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

// سياسة الباسورد: مش «٨ حروف وخلاص». بترفض المشهور والتتابع والتكرار، وبترفض إن الباسورد
// يبقى فيه الإيميل أو آخر أرقام الموبايل. البوابة العامة مفتوحة على النت، فالسياسة دي هي الخط
// الأول قبل أي حاجة تانية.
const COMMON = new Set([
  'password', 'password1', 'password12', 'password123', 'passw0rd', '12345678', '123456789',
  '1234567890', 'qwerty123', 'qwertyui', 'iloveyou', 'admin123', 'welcome1', 'welcome123',
  'megahed1', 'megahed123', 'letmein1', 'football', 'monkey123', 'abc12345', 'aaaa1111',
]);
const REPEAT = /(.)\1{3,}/;
const SEQUENCE = /(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|wert|asdf|sdfg)/i;

/** رسالة بالعربي لو الباسورد مش مقبول، أو '' لو مقبول */
export function policyError(pw, { email = '', name = '', phone = '' } = {}) {
  const p = String(pw || '');
  if (p.length < 8) return 'الباسورد لازم يبقى ٨ حروف على الأقل';
  if (p.length > 200) return 'الباسورد طويل أوي';
  if (!/[A-Za-z\u0600-\u06FF]/.test(p) || !/[0-9\W_]/.test(p)) return 'الباسورد لازم فيه حروف ورقم أو رمز';
  const low = p.toLowerCase();
  if (COMMON.has(low)) return 'الباسورد ده مشهور جدًا، اختاري واحد تاني';
  if (REPEAT.test(p) || SEQUENCE.test(low)) return 'الباسورد فيه تكرار أو تتابع واضح (زي 1111 أو 1234)، اختاري واحد تاني';
  const local = String(email || '').split('@')[0].toLowerCase();
  if (local.length >= 4 && low.includes(local)) return 'الباسورد فيه الإيميل بتاعك، اختاري واحد تاني';
  const tail = String(phone || '').replace(/\D/g, '').slice(-6);
  if (tail.length === 6 && low.includes(tail)) return 'الباسورد فيه رقم موبايلك، اختاري واحد تاني';
  if (name && low === String(name).toLowerCase()) return 'الباسورد مش ممكن يبقى اسمك';
  return '';
}
