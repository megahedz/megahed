// كاتب PDF بسيط من غير أي مكتبة: خط عربي مدمج (Noto Naskh، رخصة OFL)، وتشكيل عربي مبسّط
// (أشكال الحروف المتصلة)، وترتيب من اليمين لليسار مع الأرقام والكلام اللاتيني في مكانهم.
//
// ليه مش مكتبة: البرنامج مابياخدش dependencies. وليه مابنستخدمش خط النظام: الحاوية على سيرفره
// مافيهاش خطوط عربية، فلو مادمجناش الخط في الملف، الورقة هتطلع مربعات فاضية.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FONT_PATH = process.env.PDF_FONT || path.join(HERE, '..', 'assets', 'NotoNaskhArabic-Regular.ttf');

// ---------- قراءة ملف الخط (TTF) ----------
function readFont(buf) {
  const tables = {};
  const num = buf.readUInt16BE(4);
  for (let i = 0; i < num; i++) {
    const o = 12 + i * 16;
    tables[buf.toString('ascii', o, o + 4)] = { off: buf.readUInt32BE(o + 8), len: buf.readUInt32BE(o + 12) };
  }
  const head = tables.head.off, hhea = tables.hhea.off, maxp = tables.maxp.off, hmtx = tables.hmtx.off;
  const unitsPerEm = buf.readUInt16BE(head + 18);
  const numGlyphs = buf.readUInt16BE(maxp + 4);
  const numHMetrics = buf.readUInt16BE(hhea + 34);
  const widths = new Array(numGlyphs).fill(0);
  let last = 0;
  for (let g = 0; g < numGlyphs; g++) {
    if (g < numHMetrics) last = buf.readUInt16BE(hmtx + g * 4);
    widths[g] = last;
  }
  // cmap: أول جدول Unicode (format 4) كفاية للعربي واللاتيني والأرقام
  const cmapOff = tables.cmap.off;
  const n = buf.readUInt16BE(cmapOff + 2);
  let map = null;
  for (let i = 0; i < n; i++) {
    const p = cmapOff + 4 + i * 8;
    const pid = buf.readUInt16BE(p), eid = buf.readUInt16BE(p + 2), off = buf.readUInt32BE(p + 4);
    const so = cmapOff + off;
    if (buf.readUInt16BE(so) !== 4) continue;
    if (!(pid === 3 && (eid === 1 || eid === 10)) && !(pid === 0)) continue;
    map = { so, segX2: buf.readUInt16BE(so + 6) };
    map.ends = so + 14; map.starts = map.ends + map.segX2 + 2; map.deltas = map.starts + map.segX2; map.ranges = map.deltas + map.segX2;
    break;
  }
  const gid = (ch) => {
    if (!map) return 0;
    for (let s = 0; s < map.segX2 / 2; s++) {
      const e = buf.readUInt16BE(map.ends + s * 2), st = buf.readUInt16BE(map.starts + s * 2);
      if (ch >= st && ch <= e) {
        const ro = buf.readUInt16BE(map.ranges + s * 2);
        if (!ro) return (ch + buf.readInt16BE(map.deltas + s * 2)) & 0xffff;
        const g = buf.readUInt16BE(map.ranges + s * 2 + ro + (ch - st) * 2);
        return g ? (g + buf.readInt16BE(map.deltas + s * 2)) & 0xffff : 0;
      }
    }
    return 0;
  };
  return { buf, unitsPerEm, numGlyphs, widths, gid };
}

// ---------- تشكيل عربي ----------
// جدول مبسّط: لكل حرف عربي، عدد أشكاله (٤ أو ٢) وأول شكل في Arabic Presentation Forms-B.
// ٤ أشكال بالترتيب: منفصل، نهائي، ابتدائي، وسطي. ٢: منفصل، نهائي.
const FORMS = {
  0x0621: [1, 0xFE80],
  0x0622: [2, 0xFE81], 0x0623: [2, 0xFE83], 0x0624: [2, 0xFE85], 0x0625: [2, 0xFE87],
  0x0626: [4, 0xFE89], 0x0627: [2, 0xFE8D], 0x0628: [4, 0xFE8F], 0x0629: [2, 0xFE93],
  0x062A: [4, 0xFE95], 0x062B: [4, 0xFE99], 0x062C: [4, 0xFE9D], 0x062D: [4, 0xFEA1],
  0x062E: [4, 0xFEA5], 0x062F: [2, 0xFEA9], 0x0630: [2, 0xFEAB], 0x0631: [2, 0xFEAD],
  0x0632: [2, 0xFEAF], 0x0633: [4, 0xFEB1], 0x0634: [4, 0xFEB5], 0x0635: [4, 0xFEB9],
  0x0636: [4, 0xFEBD], 0x0637: [4, 0xFEC1], 0x0638: [4, 0xFEC5], 0x0639: [4, 0xFEC9],
  0x063A: [4, 0xFECD], 0x0640: [4, 0x0640], 0x0641: [4, 0xFED1], 0x0642: [4, 0xFED5],
  0x0643: [4, 0xFED9], 0x0644: [4, 0xFEDD], 0x0645: [4, 0xFEE1], 0x0646: [4, 0xFEE5],
  0x0647: [4, 0xFEE9], 0x0648: [2, 0xFEED], 0x0649: [2, 0xFEEF], 0x064A: [4, 0xFEF1],
};
const isArabic = (ch) => (ch >= 0x0600 && ch <= 0x06FF);
const joinsNext = (ch) => FORMS[ch] && FORMS[ch][0] === 4;   // ب ت ث… بتوصل باللي بعدها
const joinsPrev = (ch) => !!FORMS[ch];                        // كل الحروف العربية بتوصل باللي قبلها ما عدا ء

/** بيحوّل حرف عربي لشكله حسب اللي قبله واللي بعده (منفصل/نهائي/ابتدائي/وسطي) */
export function shapeArabic(text) {
  const chars = [...String(text)];
  const out = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i].codePointAt(0);
    const f = FORMS[ch];
    if (!f) { out.push(ch); continue; }
    const prev = i > 0 ? chars[i - 1].codePointAt(0) : 0;
    const next = i + 1 < chars.length ? chars[i + 1].codePointAt(0) : 0;
    const prevConnects = joinsNext(prev) || prev === 0x0640;
    const nextConnects = joinsPrev(next) || next === 0x0640;
    const [count, base] = f;
    let form = 0;
    if (count === 1) form = 0;
    else if (prevConnects && nextConnects && count === 4) form = 3;      // وسطي
    else if (prevConnects) form = 1;                                     // نهائي
    else if (nextConnects && count === 4) form = 2;                      // ابتدائي
    out.push(count === 1 ? base : base + form);
  }
  return out;
}

/** ترتيب بصري: العربي من اليمين لليسار، والأرقام/اللاتيني زي ما هو */
export function visualOrder(text) {
  const s = String(text);
  const tokens = s.match(/[\u0600-\u06FF\uFE70-\uFEFF\s]+|[A-Za-z0-9.,:;%+\-/()]+|\s+|./gu) || [];
  const parts = [];
  for (const t of tokens) {
    const arabic = /[\u0600-\u06FF\uFE70-\uFEFF]/.test(t);
    parts.push({ t, rtl: arabic });
  }
  const out = [];
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (p.rtl) out.push(...shapeArabic(p.t).reverse());
    else out.push(...[...p.t].map((c) => c.codePointAt(0)));
  }
  return out;
}

// ---------- كتابة PDF ----------
const escapePdf = (s) => String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const num = (n) => (Math.round(n * 100) / 100).toString();

export class Pdf {
  constructor({ font = FONT_PATH, size = 11, page = [595, 842], margin = 42 } = {}) {
    this.font = readFont(fs.readFileSync(font));
    this.size = size; this.page = page; this.margin = margin;
    this.pages = [];
    this.current = [];
    this.missing = new Set();
    this.y = page[1] - margin;
    // آخر سطر في الورقة بيقف قبل الحد السفلي بسطر كامل، لأن الحروف العربية بتنزل تحت السطر
    // ولو وقف عند الهامش بالظبط بيبان مقصوص على حد الورقة
    this.bottom = margin + size * 1.55;
    this.title = '';
  }
  /** ارتفاع السطر بوحدات PDF */
  get lineHeight() { return this.size * 1.55; }
  newPage() {
    if (this.current.length) this.pages.push(this.current);
    this.current = [];
    this.y = this.page[1] - this.margin;
  }
  /** عرض النص بوحدات PDF */
  width(text) {
    const glyphs = visualOrder(text);
    let w = 0;
    for (const cp of glyphs) w += this.font.widths[this.font.gid(cp)] || 0;
    return (w / this.font.unitsPerEm) * this.size;
  }
  /** نص في سطر، ولو المحاذاة right بيبدأ من الهامش اليمين */
  text(text, { x = this.margin, align = 'right', size = this.size, gap = 0 } = {}) {
    // الحروف اللي الخط مافيهوش (شرطة، سلاش، لاتيني) بتتسجّل وبتتشال، والتستات بتتأكد إن مفيش
    if (this.y < this.bottom) this.newPage();
    const glyphs = visualOrder(text).filter((cp) => {
      const gid = this.font.gid(cp);
      if (!gid) { this.missing.add(String.fromCodePoint(cp)); return false; }
      return true;
    });
    const w = glyphs.reduce((sum, cp) => sum + (this.font.widths[this.font.gid(cp)] || 0), 0) / this.font.unitsPerEm * size;
    const px = align === 'right' ? (this.page[0] - this.margin - w - gap) : x;
    const hex = glyphs.map((cp) => this.font.gid(cp).toString(16).padStart(4, '0')).join('');
    this.current.push(`BT /F1 ${num(size)} Tf 1 0 0 1 ${num(px)} ${num(this.y)} Tm <${hex}> Tj ET`);
    return w;
  }
  /** سطر جديد */
  next(step = 1) { this.y -= this.lineHeight * step; if (this.y < this.bottom) this.newPage(); }
  heading(text) {
    // عنوان قسم في آخر الورقة بيبقى قبيح لوحده، فبننقله لأول اللي بعدها
    if (this.y - this.lineHeight * 4 < this.bottom) this.newPage();
    this.next(0.4);
    this.text(text, { size: this.size + 3 });
    this.y -= 2;
    this.current.push(`${num(this.margin)} ${num(this.y)} m ${num(this.page[0] - this.margin)} ${num(this.y)} l S`);
    this.next(0.9);
  }
  /** سطر «اسم … قيمة»: الاسم على اليمين، والقيمة على الشمال */
  row(label, value) {
    this.text(String(label));
    if (value !== undefined && value !== null && value !== '') this.text(String(value), { align: 'left', x: this.margin });
    this.next();
  }
  /** جدول: عمود أول على اليمين، والباقي بأعراض نسبية من اليمين */
  table(headers, rows, weights) {
    const usable = this.page[0] - this.margin * 2;
    const total = weights.reduce((a, b) => a + b, 0);
    const cols = weights.map((w) => (w / total) * usable);
    const drawRow = (cells) => {
      let offset = 0;
      cells.forEach((cell, i) => {
        this.text(String(cell == null ? '' : cell), { gap: offset, size: this.size - 1 });
        offset += cols[i];
      });
      this.next();
    };
    const drawHead = () => {
      drawRow(headers);
      this.current.push(`${num(this.margin)} ${num(this.y + this.lineHeight * 0.35)} m ${num(this.page[0] - this.margin)} ${num(this.y + this.lineHeight * 0.35)} l S`);
    };
    // العنوان ماينفعش يفضل لوحده في آخر الورقة: لازم يبقى معاه سطر واحد على الأقل
    if (this.y - this.lineHeight * 2.5 < this.bottom) this.newPage();
    drawHead();
    for (const r of rows) {
      if (this.y - this.lineHeight < this.bottom) { this.newPage(); drawHead(); }
      drawRow(r);
    }
  }
  build() {
    if (this.current.length) this.pages.push(this.current);
    const f = this.font;
    const widthsArr = [];
    for (let g = 1; g < f.numGlyphs; g++) {
      const w = Math.round((f.widths[g] / f.unitsPerEm) * 1000);
      widthsArr.push(`${g} [${w}]`);
    }
    const objects = [];
    const add = (body) => { objects.push(body); return objects.length; };
    const pageIds = [];
    const pagesId = objects.length + 1; objects.push(null); // pages placeholder
    const fontFileId = add({ stream: f.buf, dict: `/Length1 ${f.buf.length}` });
    const descriptorId = add(`<< /Type /FontDescriptor /FontName /NotoNaskhArabic /Flags 4 /FontBBox [-500 -400 1200 1000] /ItalicAngle 0 /Ascent 900 /Descent -250 /CapHeight 700 /StemV 80 /FontFile2 ${fontFileId} 0 R >>`);
    const cidId = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /NotoNaskhArabic /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /DW 500 /W [${widthsArr.join(' ')}] /CIDToGIDMap /Identity >>`);
    const fontId = add(`<< /Type /Font /Subtype /Type0 /BaseFont /NotoNaskhArabic /Encoding /Identity-H /DescendantFonts [${cidId} 0 R] >>`);
    for (const lines of this.pages) {
      const content = lines.join('\n');
      const contentId = add({ stream: Buffer.from(content, 'latin1') });
      const pageId = add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${this.page[0]} ${this.page[1]}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
      pageIds.push(pageId);
    }
    objects[pagesId - 1] = `<< /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] >>`;
    const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

    const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
    const offsets = [0];
    let pos = chunks[0].length;
    objects.forEach((o, i) => {
      let body;
      if (o && typeof o === 'object' && o.stream) {
        const dict = `/Length ${o.stream.length}${o.dict ? ' ' + o.dict : ''}`;
        body = Buffer.concat([
          Buffer.from(`${i + 1} 0 obj\n<< ${dict} >>\nstream\n`, 'latin1'),
          o.stream,
          Buffer.from('\nendstream\nendobj\n', 'latin1'),
        ]);
      } else {
        body = Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1');
      }
      offsets[i + 1] = pos;
      chunks.push(body);
      pos += body.length;
    });
    const xref = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n'];
    for (let i = 1; i <= objects.length; i++) xref.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    chunks.push(Buffer.from(xref.join(''), 'latin1'));
    chunks.push(Buffer.from(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${pos}\n%%EOF\n`, 'latin1'));
    return Buffer.concat(chunks);
  }
}

/** تقرير جاهز: عنوان + أقسام (كل قسم عنوان وصفوف) */
export function reportPdf({ title, subtitle, sections }) {
  const doc = new Pdf();
  doc.text(title, { size: 17 });
  doc.next(1.2);
  if (subtitle) { doc.text(subtitle, { size: 10 }); doc.next(1); }
  for (const s of sections) {
    doc.heading(s.title);
    if (s.headers) doc.table(s.headers, s.rows, s.weights || s.headers.map(() => 1));
    else for (const r of s.rows) doc.row(r[0], r[1]);
  }
  return doc.build();
}
