// تقرير المتتبع (GPS) بصيغة PDF: بنقراه من غير أي مكتبة.
//
// الشكل اللي بنعتمد عليه (اتأكدنا منه على ملف حقيقي):
//   سطر عنوان "Trip Report"، بعده "Device:..."، وبعده "Date: 2026-11-26 00:00:00~2026-12-20 00:00:00 (GMT+2)"
//   جدول: # | Vehicle Plate Number | Trip State | Start Time | End Time | Mileage (km) | Duration | Start | End
//   وفي الآخر: "Odometer : 212.903km" وتجميعة "Drive count" و"Parking count".
//
// قاعدة صارمة: مفيش تخمين. لو الشكل مش هو ده، بنرفض الملف برسالة بتقول المتوقع بالظبط.
// الملف بيدي مسافة الفترة (مش عداد مطلق)، فالتطبيق بيتعامل معاها كده.
import zlib from 'node:zlib';

export class GpsParseError extends Error {}

const WIN_ANSI = { '\\n': '\n', '\\r': '\r', '\\t': '\t', '\\b': '\b', '\\f': '\f', '\\(': '(', '\\)': ')', '\\\\': '\\' };

// نص PDF بين قوسين: بنفكّ الهروب ونفكّ الأوكتافال
function unescape(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch !== '\\') { out += ch; continue; }
    const n = s[i + 1];
    if (n === undefined) break;
    if (WIN_ANSI['\\' + n]) { out += WIN_ANSI['\\' + n]; i++; continue; }
    const oct = /^[0-7]{1,3}/.exec(s.slice(i + 1));
    if (oct) { out += String.fromCharCode(parseInt(oct[0], 8)); i += oct[0].length; continue; }
    out += n; i++;
  }
  return out;
}

// كل ستريم فيه نص: بنفكّ ضغطه لو مضغوط
function textStreams(buf) {
  const out = [];
  const s = buf.toString('latin1');
  let i = 0;
  while ((i = s.indexOf('stream', i)) !== -1) {
    let start = i + 6;
    if (s[start] === '\r') start++;
    if (s[start] === '\n') start++;
    const end = s.indexOf('endstream', start);
    if (end === -1) break;
    let raw = buf.subarray(start, end);
    try { raw = zlib.inflateSync(raw); } catch { /* مش مضغوط */ }
    const txt = raw.toString('latin1');
    if (txt.includes('Tj') || txt.includes('TJ')) out.push(txt);
    i = end + 9;
  }
  return out;
}

/** كل قطعة نص في الملف: {x, y, text} — الإحداثيات زي ما هي في الملف (y بيزيد لفوق) */
export function textItems(buf) {
  const items = [];
  for (const stream of textStreams(buf)) {
    // بنمشي على الستريم بالترتيب: Td بيحدد الموضع، وTj/ TJ بيكتبوا
    const re = /([-\d.]+)\s+([-\d.]+)\s+Td|\(((?:\\.|[^\\()])*)\)\s*Tj|\[((?:[^\][]|\\.)*)\]\s*TJ/g;
    let m, x = 0, y = 0;
    while ((m = re.exec(stream))) {
      if (m[1] !== undefined) { x = Number(m[1]); y = Number(m[2]); }
      else if (m[3] !== undefined) items.push({ x, y, text: unescape(m[3]) });
      else if (m[4] !== undefined) {
        // TJ: نص متقطّع جوه مصفوفة، بنجمعه
        let t = '';
        const parts = m[4].matchAll(/\(((?:\\.|[^\\()])*)\)/g);
        for (const p of parts) t += unescape(p[1]);
        if (t) items.push({ x, y, text: t });
      }
    }
  }
  return items;
}

const near = (a, b, tol) => Math.abs(a - b) <= tol;

/** تقرير المتتبع: الفترة، المسافة، النمرة، وعدد المشاوير — أو GpsParseError برسالة مفهومة */
export function parseTripReport(buf) {
  const items = textItems(buf);
  if (!items.length) {
    throw new GpsParseError('الملف ده مفيهوش نص مقروء. المتوقع تقرير المتتبع بصيغة PDF فيها جدول المشاوير وسطر «Odometer».');
  }
  const all = items.map((i) => i.text).join(' ').replace(/\s+/g, ' ');

  if (!/Trip Report/i.test(all)) {
    throw new GpsParseError('الملف مش تقرير متتبع. المتوقع عنوان «Trip Report» وسطر «Date: … ~ …» وسطر «Odometer : … km».');
  }
  const period = /Date:\s*(\d{4}-\d{2}-\d{2})[^~]*~\s*(\d{4}-\d{2}-\d{2})/.exec(all);
  if (!period) {
    throw new GpsParseError('مالقيتش الفترة في الملف. المتوقع سطر زي «Date: 2026-11-26 00:00:00~2026-12-20 00:00:00 (GMT+2)».');
  }
  const odo = /Odometer\s*:\s*([\d]+(?:\.\d+)?)\s*km/i.exec(all);
  if (!odo) {
    throw new GpsParseError('مالقيتش سطر المسافة الكلية. المتوقع سطر زي «Odometer : 212.903km» في آخر الجدول.');
  }
  const km = Number(odo[1]);
  if (!Number.isFinite(km) || km < 0) {
    throw new GpsParseError('سطر المسافة الكلية مش رقم مفهوم.');
  }
  const drives = /Drive count\s*:\s*(\d+)/i.exec(all);
  const parks = /Parking count\s*:\s*(\d+)/i.exec(all);

  // النمرة: من صف فيه «Driving» أو «Parking»، بناخد أقرب قطعة نص على شماله في نفس السطر
  // (عمود النمرة قبل عمود الحالة في الجدول)
  let plate = '';
  for (const it of items) {
    if (!/^(Driving|Parking)$/i.test(it.text.trim())) continue;
    const sameRow = items
      .filter((o) => o !== it && near(o.y, it.y, 8) && o.x < it.x && /^[A-Za-z0-9\u0621-\u064A-]{2,10}$/.test(o.text.trim()))
      .sort((a, b) => b.x - a.x);
    if (sameRow.length) { plate = sameRow[0].text.trim(); break; }
  }

  return {
    from: period[1],
    to: period[2],
    km: Math.round(km * 1000) / 1000,
    plate,
    drive_count: drives ? Number(drives[1]) : null,
    parking_count: parks ? Number(parks[1]) : null,
    source: 'pdf',
  };
}
