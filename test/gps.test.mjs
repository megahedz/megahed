// استيراد تقرير المتتبع: بيقرا الشكل الحقيقي، بيرفض أي شكل تاني برسالة بتقول المتوقع،
// ومابيحسبش الكيلومترات مرتين لما العداد والمتتبع يغطوا نفس الفترة.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { parseTripReport, GpsParseError } from '../lib/gpsreport.js';
import { scratchDb, startServer, client } from './lib.mjs';

let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// ---------- PDF مزيّف بنفس شكل تقرير المتتبع (نص عادي بـHelvetica زي الملف الحقيقي) ----------
function makePdf(lines) {
  const content = lines.map(([x, y, t]) => `q\nBT\n/F1 10 Tf\n${x} ${y} Td\n(${t.replace(/[()\\]/g, (c) => '\\' + c)})Tj\nET\nQ`).join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const good = makePdf([
  [39, 791, 'Trip Report'],
  [39, 770, 'Device:Megahed'],
  [39, 751, 'Date: 2026-11-26 00:00:00~2026-12-20 00:00:00 (GMT+2)'],
  [53, 719, '#'],
  [85, 719, 'Vehicle Plate Number'],
  [150, 719, 'Trip State'],
  [53, 690, '1'],
  [85, 690, '6319'],
  [150, 690, 'Driving'],
  [230, 690, '5.906'],
  [39, 60, 'Odometer : 212.903km'],
  [39, 40, 'Drive count : 45'],
  [39, 25, 'Parking count : 46'],
]);

// 1. الشكل الصح بيتقرا صح
const r = parseTripReport(good);
assert.equal(r.from, '2026-11-26');
assert.equal(r.to, '2026-12-20');
assert.equal(r.km, 212.903, 'المسافة زي ما هي في الملف');
assert.equal(r.plate, '6319');
assert.equal(r.drive_count, 45);
assert.equal(r.parking_count, 46);
ok('التقرير: الفترة والمسافة والنمرة وعدد المشاوير من الملف');

// 2. ملف مش تقرير متتبع → رفض برسالة بتقول المتوقع
const other = makePdf([[39, 700, 'Invoice 2026-12-01'], [39, 680, 'Total 500']]);
assert.throws(() => parseTripReport(other), (e) => e instanceof GpsParseError && /Trip Report/.test(e.message));
ok('ملف تاني: مرفوض برسالة بتقول المتوقع (مش تخمين)');

// 3. تقرير ناقص سطر المسافة → رفض
const noOdo = makePdf([[39, 700, 'Trip Report'], [39, 680, 'Date: 2026-11-26 00:00:00~2026-12-20 00:00:00 (GMT+2)']]);
assert.throws(() => parseTripReport(noOdo), (e) => e instanceof GpsParseError && /Odometer/.test(e.message));
ok('تقرير ناقص المسافة الكلية: مرفوض ومش بيفترض صفر');

// ---------- السيرفر ----------
const db = await scratchDb();
const port = 4300 + Math.floor(Math.random() * 80);
const { srv, base } = await startServer(db.url, port, { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0' });
const him = client(base);
const cairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TODAY = cairo();
const shift = (d) => new Date(Date.parse(TODAY + 'T00:00:00Z') + d * 86400000).toISOString().slice(0, 10);
const up = (buf, qs = '') => fetch(base + '/api/car/gps' + qs, { method: 'POST', headers: { 'Content-Type': 'application/pdf', cookie: him.cookie() }, body: buf });

try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const v = (await him('POST', '/api/car/vehicles', { name: 'اللانسر', plate: '6319', km: 100000 })).body.id;

  // 4. الاستيراد
  const res = await up(good, `?vehicle_id=${v}&name=trip.pdf`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.km, 212.903);
  assert.equal(body.from, '2026-11-26');
  ok('الاستيراد: الملف اتقرا واتسجل للعربية');

  // 5. نفس الملف تاني → مرفوض كتكرار، ومش بيتحسب مرتين
  const again = await (await up(good, `?vehicle_id=${v}&name=trip.pdf`)).json();
  assert.equal(again.duplicate, true);
  const list = (await him('GET', '/api/car/gps')).body;
  assert.equal(list.imports.length, 1, 'استيراد واحد بس');
  ok('التكرار: نفس الملف مابيتحسبش تاني');

  // 6. ملف مش متتبع → 400 برسالة عربي واضحة
  const badRes = await up(other, `?vehicle_id=${v}`);
  assert.equal(badRes.status, 400);
  assert.match((await badRes.json()).error, /Trip Report/);
  ok('ملف غلط: مرفوض برسالة بتقول المتوقع');

  // 7. التقرير: كيلومترات من المتتبع لما مفيش قرايات عداد في الفترة
  const rep = (await him('GET', `/api/reports?from=2026-11-26&to=2026-12-20`)).body;
  const car = rep.car.find((c) => c.id === v);
  assert.equal(car.gps_km, 212.903);
  assert.equal(car.km_source, 'gps', 'المصدر متتبع');
  assert.equal(car.km_driven, 212.903, 'الكيلومترات جت من المتتبع');
  ok('التقرير: الكيلومترات من المتتبع لما مفيش عداد');

  // 8. لو العداد كمان بيغطي نفس الفترة: بنقول كده ومابنجمعش
  const k1 = await him('POST', `/api/car/vehicles/${v}/km`, { km: 100000, date: '2026-11-26' });
  const k2 = await him('POST', `/api/car/vehicles/${v}/km`, { km: 100150, date: '2026-12-18' });
  assert.equal(k1.status, 200, `قراية أول الفترة: ${JSON.stringify(k1.body)}`);
  assert.equal(k2.status, 200, `قراية آخر الفترة: ${JSON.stringify(k2.body)}`);
  const rep2 = (await him('GET', `/api/reports?from=2026-11-26&to=2026-12-20`)).body;
  const car2 = rep2.car.find((c) => c.id === v);
  assert.equal(car2.odometer_km, 150);
  assert.equal(car2.gps_km, 212.903);
  assert.equal(car2.km_source, 'both', 'الاتنين بيغطوا الفترة');
  assert.equal(car2.km_driven, 150, 'بنحسب من العداد وبس — مفيش جمع');
  ok('العدّ المزدوج: العداد والمتتبع مع بعض = مصدر واحد وكلام صريح');

  // 9. النسخة الاحتياطية فيها الاستيرادات
  const dump = JSON.parse((await him('GET', '/api/export')).text);
  assert.ok(Array.isArray(dump.gps_imports) && dump.gps_imports.length === 1, 'gps_imports في النسخة');
  ok('النسخة الاحتياطية: استيرادات المتتبع جوّاها');
} finally {
  srv.kill(); await db.drop();
}
console.log(`\nall ${n} checks passed`);
