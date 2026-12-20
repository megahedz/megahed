// استعلام فواتير البيت من بوابات الشركات — من غير أي متصفح.
//
// كل حاجة هنا HTTP عادي من السيرفر: مفيش chromium ولا عملية دايمة. بعض البوابات بتحمي
// صفحاتها بحماية Cloudflare أو بترفض عناوين مش بتاعة بيوت، وده بيترجم لخطأ مفهوم
// (blocked) بدل ما يتحوّل لرقم غلط. القاعدة اللي ماشية على التلات بوابات:
// اللي مابنلاقيهوش في الصفحة مابنخترعوش، و«الصفحة ساكتة» مش معناها «مفيش مبلغ».

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TIMEOUT = Math.max(5000, Number(process.env.BILL_FETCH_TIMEOUT_MS || 20000));

export class BillError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}
const blocked = (m) => new BillError('blocked', m);
const unreadable = (m) => new BillError('unreadable', m);

// كوكيز بسيطة: البوابات بتحط توكن في الكوكي وبتتأكد منه في الطلب اللي بعده
function jarFrom(res, jar = {}) {
  const raw = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const line of raw) {
    const [pair] = String(line).split(';');
    const i = pair.indexOf('=');
    if (i > 0) jar[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
  }
  return jar;
}
const cookieHeader = (jar) => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');

async function http(url, { method = 'GET', body, jar, referer, ajax } = {}) {
  const headers = {
    'user-agent': UA,
    'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'ar-EG,ar;q=0.9,en;q=0.8',
  };
  if (jar && Object.keys(jar).length) headers.cookie = cookieHeader(jar);
  if (referer) headers.referer = referer;
  if (ajax) { headers['x-requested-with'] = 'XMLHttpRequest'; }
  if (body) headers['content-type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
  let res;
  try {
    res = await fetch(url, { method, headers, body, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT), cache: 'no-store' });
  } catch (e) {
    const why = e && e.name === 'TimeoutError' ? 'البوابة ماردتش في الوقت' : 'مش قادر أوصل للبوابة من السيرفر';
    throw blocked(why);
  }
  const text = await res.text().catch(() => '');
  if (res.status === 403 || /Just a moment|cf-chl|Performing security verification/i.test(text)) {
    throw blocked('البوابة رفضت الطلب (حماية ضد البوتات)');
  }
  if (!res.ok) throw blocked(`البوابة ردت بكود ${res.status}`);
  return { res, text };
}

// نص الصفحة زي ما هو مكتوب، من غير وسوم: بنقرا منه باللابل بتاع كل خانة
export function pageText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(tr|div|p|li|h\d)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .split('\n').map((l) => l.replace(/[ \t\u200b]+/g, ' ').trim()).filter(Boolean);
}

// اللابل والقيمة جنب بعض في سطر واحد («رقم الفاتورة 33960») أو اللابل في سطر والقيمة في اللي بعده
export function valueOf(lines, label) {
  const L = String(label);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const at = line.indexOf(L);
    if (at < 0) continue;
    const after = line.slice(at + L.length).replace(/^[:\s]+/, '').trim();
    if (after) return after;
    const next = lines[i + 1];
    if (next && !/[:：]$/.test(next)) return next;
  }
  return '';
}

const money = (s) => {
  const m = String(s || '').replace(/[٬,\s]/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? Math.round(Number(m[0]) * 100) : null; // البوابة بتكتب بالجنيه، والبرنامج بيحتفظ بالقروش
};

const MONTHS = { يناير: '01', فبراير: '02', مارس: '03', أبريل: '04', ابريل: '04', مايو: '05', يونيو: '06', يوليو: '07', أغسطس: '08', سبتمبر: '09', أكتوبر: '10', اكتوبر: '10', نوفمبر: '11', ديسمبر: '12' };
export function monthFrom(text) {
  const t = String(text || '');
  const m = t.match(/(\d{1,2})\s*-\s*(\d{4})/);
  if (m) return `${m[2]}-${String(m[1]).padStart(2, '0')}`;
  for (const [name, num] of Object.entries(MONTHS)) {
    const i = t.indexOf(name);
    if (i >= 0) {
      const y = (t.slice(i + name.length).match(/\d{4}/) || [])[0];
      if (y) return `${y}-${num}`;
    }
  }
  return '';
}

// ١. كهرباء الإسكندرية: صفحة واحدة، خانة واحدة اسمها Reference
export async function electricity(ref) {
  const url = 'https://alex.ahram.org.eg/Home/InvoiceDetails';
  const jar = {};
  const first = await http(url, { jar });
  jarFrom(first.res, jar);
  const token = (first.text.match(/name="__RequestVerificationToken"[^>]*value="([^"]+)"/) || [])[1];
  if (!token) throw unreadable('صفحة الكهرباء مش زي ما هي (مفيش توكن)');
  const body = new URLSearchParams({ Reference: ref, __Invariant: 'Reference', __RequestVerificationToken: token }).toString();
  const second = await http(url, { method: 'POST', body, jar, referer: url });
  const lines = pageText(second.text);
  const out = {
    name: valueOf(lines, 'الاسم'),
    address: valueOf(lines, 'العنوان'),
    invoice: valueOf(lines, 'رقم الفاتورة'),
    meter: valueOf(lines, 'رقم العداد'),
    month: monthFrom(valueOf(lines, 'شهر الاصدار') || valueOf(lines, 'شهر الإصدار')),
    consumption: Number((valueOf(lines, 'استهلاك').match(/\d+/) || [])[0] || 0) || null,
    total: money(valueOf(lines, 'اجمالي الفاتورة')),
    due: money(valueOf(lines, 'المبلغ المطلوب')),
  };
  if (!out.invoice && !out.due) throw unreadable('الكهرباء مارجعتش فاتورة للرقم ده');
  return out;
}

// ٢. مياه الإسكندرية: الصفحة بتبعت رقم السداد لملف PHP وترجّع جزء HTML
export async function water(ref) {
  const page = 'https://alexwater.com.eg/2016/fatora/';
  const jar = {};
  const first = await http(page, { jar });
  jarFrom(first.res, jar);
  const csrf = (first.text.match(/name="csrf_token"[^>]*value="([^"]+)"/) || [])[1] || '';
  const body = new URLSearchParams({ ElecID: ref, csrf_token: csrf }).toString();
  const second = await http('https://alexwater.com.eg/2016/fatora/fatora_awco2.php', { method: 'POST', body, jar, referer: page, ajax: true });
  if (/csrf_error_msg|خطأ أمني/.test(second.text)) throw blocked('البوابة رفضت الطلب (توكن الأمان)');
  const lines = pageText(second.text);
  const out = {
    name: valueOf(lines, 'الاسم الكامل'),
    month: monthFrom(valueOf(lines, 'شهر الإصدار') || valueOf(lines, 'شهر الاصدار')),
    receipt: money(valueOf(lines, 'قيمة الإيصال')),
    previous: money(valueOf(lines, 'الرصيد السابق')),
    due: money(valueOf(lines, 'المستحق')),
    account: valueOf(lines, 'رقم الحساب'),
  };
  if (out.receipt == null && out.due == null) throw unreadable('بوابة المياه مارجعتش فاتورة للرقم ده');
  return out;
}

// ٣. بتروتريد (الغاز): الرقم ١٦ بيتقسم ٨ خانات. البوابة بترجّع المشترك وبس لما ميبقاش فيه فاتورة،
//    فغياب المبلغ بيتسجّل «مفيش مبلغ معروض» ومابيتحوّلش لصفر.
const GAS_FIELDS = ['txtSub', 'txtSha2', 'txtBuild', 'txtBlock', 'txtSector', 'txtDaily', 'txtArea', 'txtGov'];

export async function gas(ref) {
  const page = 'https://www.petrotrade.com.eg/billing/billq.aspx';
  const jar = {};
  const first = await http(page, { jar });
  jarFrom(first.res, jar);
  const hidden = {};
  for (const m of first.text.matchAll(/<input[^>]*type="hidden"[^>]*>/gi)) {
    const n = (m[0].match(/name="([^"]+)"/) || [])[1];
    const v = (m[0].match(/value="([^"]*)"/) || [])[1];
    if (n) hidden[n] = v || '';
  }
  const digits = String(ref).replace(/\D/g, '');
  if (digits.length !== 16) throw unreadable('رقم الغاز لازم يكون ١٦ رقم');
  const pairs = digits.match(/\d{2}/g).reverse(); // البوابة بتقرا من المحافظة (آخر خانة) للفرعي
  const body = new URLSearchParams({ ...hidden, ...Object.fromEntries(GAS_FIELDS.map((f, i) => [f, pairs[i]])) }).toString();
  const second = await http('https://www.petrotrade.com.eg/billing/Reading.aspx', { method: 'POST', body, jar, referer: page });
  const lines = pageText(second.text);
  const out = {
    name: valueOf(lines, 'اسم المشترك'),
    area: valueOf(lines, 'المنطقة'),
    month: monthFrom(valueOf(lines, 'اصدار شهر')),
    due: money(valueOf(lines, 'المبلغ')) ?? money(valueOf(lines, 'اجمالي')),
  };
  if (!out.name) throw unreadable('بوابة الغاز معرفتش الرقم');
  out.noAmount = out.due == null; // عرف المشترك بس مفيش مبلغ معروض — مش صفر
  return out;
}

export const PROVIDERS = { elec: electricity, water, gas };
