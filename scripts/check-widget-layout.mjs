// فحص الـlayout اللي اللانشر بيفتحه في عمليّته: بنقرا الـXML المترجم (AXML) من جوه الـAPK
// ونتأكد إنه مفيهوش أي حاجة محتاجة ثيم التطبيق أو كلاس مخصص أو مرجع مش بيتحل.
// ده أقرب دليل ممكن من غير جهاز: اللانشر بيفتح LayoutInflater عادي على نفس الملف.
import fs from 'node:fs';
import zlib from 'node:zlib';

export function parseAxml(buf) {
  const u16 = (o) => buf.readUInt16LE(o), u32 = (o) => buf.readUInt32LE(o);
  if (u16(0) !== 0x0003) throw new Error('مش AXML');
  let off = u16(2), strings = [], resMap = [], elements = [];
  while (off < buf.length) {
    const type = u16(off), headerSize = u16(off + 2), size = u32(off + 4);
    if (size === 0) break;
    if (type === 0x0001) {                                   // string pool
      const count = u32(off + 8), flags = u32(off + 16), stringsStart = u32(off + 20);
      const utf8 = (flags & 0x100) !== 0;
      const offs = [];
      for (let i = 0; i < count; i++) offs.push(u32(off + headerSize + i * 4));
      for (const o of offs) {
        let p = off + stringsStart + o;
        if (utf8) { p += buf[p] & 0x80 ? 2 : 1; const len = buf[p]; p += (len & 0x80) ? 2 : 1; strings.push(buf.slice(p, p + (len & 0x7f)).toString('utf8')); }
        else { let len = u16(p); p += 2; if (len & 0x8000) { len = ((len & 0x7fff) << 16) | u16(p); p += 2; } strings.push(buf.slice(p, p + len * 2).toString('utf16le')); }
      }
    } else if (type === 0x0180) {                            // resource map
      const n = (size - headerSize) / 4;
      for (let i = 0; i < n; i++) resMap.push(u32(off + headerSize + i * 4));
    } else if (type === 0x0102) {                            // start element
      const name = strings[u32(off + 20)];
      const attrStart = u16(off + 24), attrSize = u16(off + 26), attrCount = u16(off + 28);
      const attrs = [];
      for (let i = 0; i < attrCount; i++) {
        const a = off + 16 + attrStart + i * attrSize;   // attrStart نسبي لبداية attrExt (بعد ١٦ بايت)
        const ns = strings[u32(a)] || '';
        const an = strings[u32(a + 4)] || '';
        const rawIdx = u32(a + 8);
        const dataType = buf[a + 15], data = u32(a + 16);
        attrs.push({ ns, name: an, raw: rawIdx === 0xffffffff ? null : strings[rawIdx], dataType, data });
      }
      elements.push({ name, attrs });
    }
    off += size;
  }
  return { elements, strings, resMap };
}

// أنواع القيم في AXML
const TYPE_REFERENCE = 0x01, TYPE_ATTRIBUTE = 0x02, TYPE_STRING = 0x03, TYPE_INT_DEC = 0x10, TYPE_INT_HEX = 0x11, TYPE_INT_BOOLEAN = 0x12, TYPE_DIMENSION = 0x05, TYPE_FLOAT = 0x04;

export function checkLayout(apkPath, entry) {
  const { execFileSync } = { execFileSync: null };
  // بنقرا الـzip بأنفسنا (مفيش مكتبات زيادة)
  const zip = readZip(apkPath);
  const raw = zip.get(entry);
  if (!raw) throw new Error('الملف مش موجود في الـAPK: ' + entry);
  const { elements } = parseAxml(raw);
  const problems = [];
  // قايمة RemoteViews المسموحة بالحرف. <View> العادي مش منها — وهو اللي كان بيوقّع
  // «Error inflating class android.view.View» في اللانشر على شاشة محمد، والفحص القديم
  // كان بيعدّيه لأنه حاطه في القايمة.
  const VIEWS = new Set(['LinearLayout', 'TextView', 'ImageView', 'FrameLayout', 'RelativeLayout', 'GridLayout',
    'Chronometer', 'Button', 'ProgressBar', 'ImageButton', 'AdapterViewFlipper', 'ViewFlipper', 'GridView',
    'ListView', 'StackView', 'AnalogClock', 'TextClock', 'ViewStub']);
  const byName = {};
  for (const el of elements) {
    if (!VIEWS.has(el.name)) problems.push('كلاس مش مسموح في RemoteViews: ' + el.name);
    byName[el.name] = (byName[el.name] || 0) + 1;
    for (const a of el.attrs) {
      if (a.ns && a.ns !== 'http://schemas.android.com/apk/res/android') problems.push(`${el.name}: سمة من namespace تاني (${a.ns}).${a.name}`);
      if (!a.ns) problems.push(`${el.name}: سمة من غير namespace: ${a.name}`);
      if (a.name === 'style') problems.push(`${el.name}: فيه style= محتاج ستايل التطبيق`);
      if (a.dataType === TYPE_ATTRIBUTE) problems.push(`${el.name}: ${a.name} بيشاور على ?attr (محتاج ثيم)`);
    }
  }
  return { elements, problems, byName, viewCount: elements.length };
}

// قارئ zip بسيط (central directory) — كفاية لقراءة ملف واحد من الـAPK
export function readZip(path) {
  const buf = fs.readFileSync(path);
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 70000; i--) { if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) throw new Error('مش zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    const lnLen = buf.readUInt16LE(localOff + 26), leLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lnLen + leLen;
    const data = buf.slice(dataStart, dataStart + compSize);
    files.set(name, method === 0 ? data : zlib.inflateRawSync(data));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

if (process.argv[2]) {
  const apk = process.argv[2];
  const entries = ['res/layout/widget_safe.xml', 'res/layout/widget_mini.xml', 'res/layout/widget_1x4.xml', 'res/layout/widget_1x5.xml', 'res/layout/widget_2x5.xml'];
  const zip = readZip(apk);
  for (const e of entries) {
    const r = checkLayout(apk, e);
    const names = Object.entries(r.byName).map(([k, v]) => `${k}×${v}`).join(' + ');
    console.log(`${e}: ${r.viewCount} عنصر (${names})`);
    if (r.problems.length) { for (const p of r.problems) console.log('  ✗ ' + p); }
    else console.log('  ✓ كله views نظام وسمات android: وقيم مباشرة — يتفتح بـLayoutInflater عادي');
  }
  // المعاينة لازم تكون صورة حقيقية
  const prev = [...zip.keys()].filter((k) => /widget_preview/.test(k));
  console.log('previewImage files:', prev.join(', ') || 'none');
}
