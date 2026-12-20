// التحقق بخطوتين (TOTP) — RFC 6238 قياسي: أي أبليكيشن مصادقة بيقراه (Google Authenticator،
// Authy، 1Password، Microsoft Authenticator). مفيش حاجة خاصة بجوجل: السر base32، والكود
// ٦ أرقام كل ٣٠ ثانية، ونافذة ±٣٠ ثانية عشان ساعة الموبايل لو مش مظبوطة بالثانية.
import crypto from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const newSecret = () => base32Encode(crypto.randomBytes(20)); // 160-bit، زي ما التوصية بتقول

export function hotp(secret, counter, digits = 6) {
  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(buf).digest();
  const off = h[h.length - 1] & 0x0f;
  const code = ((h[off] & 0x7f) << 24 | h[off + 1] << 16 | h[off + 2] << 8 | h[off + 3]) % 10 ** digits;
  return String(code).padStart(digits, '0');
}

export const step = (ms = Date.now()) => Math.floor(ms / 30000);
export const totp = (secret, ms = Date.now()) => hotp(secret, step(ms));

/** بيتحقق ويرجّع رقم الخطوة اللي اتقبلت (عشان مايتقبلش نفس الكود مرتين) أو null */
export function verify(secret, code, { window = 1, after = 0, now = Date.now() } = {}) {
  const clean = String(code || '').replace(/\D/g, '');
  if (clean.length !== 6) return null;
  const cur = step(now);
  for (let d = -window; d <= window; d++) {
    const s = cur + d;
    if (s <= after) continue; // الكود ده اتستخدم قبل كده
    if (crypto.timingSafeEqual(Buffer.from(hotp(secret, s)), Buffer.from(clean))) return s;
  }
  return null;
}

export function otpauth({ secret, account, issuer = "Megahed's Home" }) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const q = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: '6', period: '30' });
  return `otpauth://totp/${label}?${q.toString()}`;
}

// أكواد الاسترجاع: ١٠ أكواد، كل واحد ١٠ حروف من حروف مالهاش لبس (مفيش 0/O و1/I).
// بتتحفظ مشفّرة (sha256) وبتتستخدم مرة واحدة، وبتتعرض مرة واحدة وقت التفعيل.
const RC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function recoveryCodes(n = 10) {
  const out = [];
  for (let i = 0; i < n; i++) {
    let s = '';
    for (const b of crypto.randomBytes(10)) s += RC_ALPHABET[b % RC_ALPHABET.length];
    out.push(s.slice(0, 5) + '-' + s.slice(5));
  }
  return out;
}
export const codeHash = (c) => crypto.createHash('sha256').update(String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

/** SVG للـQR من غير أي خدمة برة: السر مابيخرجش من السيرفر */
export function qrSvg(text) {
  return import('qrcode-generator').then((m) => {
    const qr = m.default(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 5, margin: 4, scalable: true });
  });
}
