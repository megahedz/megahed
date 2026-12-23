// الشاشات بقت موديولات: كل ملف ليه مكان، ومفيش حد بيتحمّل ومش مستخدم، ومفيش style="..." جوّه الكود.
// الستايل كله في style.css، واللي بيفضل inline هو بس اللي رقمه بيتحسب وقت العرض (عرض بار مثلًا).
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dir = new URL('../public/js/', import.meta.url);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(new URL(e.name + '/', d)) : [new URL(e.name, d)]));
const files = walk(dir);
const rel = (u) => u.pathname.replace(dir.pathname, '');
const src = Object.fromEntries(files.map((f) => [rel(f), fs.readFileSync(f, 'utf8')]));

// 1. فيه موديول لكل شاشة، مش ملف واحد
assert.ok(files.length >= 12, `فيه ${files.length} موديول`);
for (const s of ['today', 'money', 'media', 'appointments', 'wants', 'news', 'prayer', 'server', 'chat', 'adhkar', 'account']) {
  assert.ok(src[`screens/${s}.js`], `الشاشة ${s} في موديول لوحدها`);
}
assert.ok(src['core.js'] && src['router.js'], 'والأساس والراوتر برضه');

// 2. app.js بقى مدخل صغير: بيستورد الراوتر وبس
const entry = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
assert.ok(entry.length < 400, 'app.js مدخل صغير مش البرنامج كله');
assert.match(entry, /import '\.\/js\/router\.js'/);

// 3. مفيش موديول يتيم: كل ملف بيتستورد من حد
for (const [name, text] of Object.entries(src)) {
  if (name === 'router.js') continue;
  const imported = Object.values(src).some((other) => other.includes(`/${name}'`) || other.includes(`'./${name}'`) || other.includes(`'../${name}'`) || other.includes(`'./${name.replace(/^screens\//, '')}'`));
  assert.ok(imported, `${name} بيتستورد من موديول تاني`);
}

// 4. كل موديول بيستورد اللي بيستخدمه: مفيش اسم من بره بيتستخدم من غير import
const decl = /^(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z_$][\w$]*)/;
const exported = {};
for (const [name, text] of Object.entries(src)) {
  exported[name] = new Set(text.split('\n').map((l) => decl.exec(l)).filter(Boolean).map((m) => m[1]));
}
for (const [name, text] of Object.entries(src)) {
  const imported = new Set([...text.matchAll(/import \{ ([^}]+) \}/g)].flatMap((m) => m[1].split(',').map((x) => x.trim())));
  // نشيل النصوص المفردة والمزدوجة قبل الفحص: 'x-mh-grant' مثلًا مش استخدام لمتغير اسمه grant
  const body = text.replace(/^import .*$/gm, '').replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
  for (const [other, names] of Object.entries(exported)) {
    if (other === name) continue;
    for (const n of names) {
      if (imported.has(n)) continue;
      const used = new RegExp(`(?<![\\w$.])${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(body);
      assert.ok(!used, `${name} بيستخدم ${n} من ${other} من غير ما يستورده`);
    }
  }
}

// 5. مفيش style="..." ثابت في الشاشات: اللي فاضل هو اللي بيتحسب وقت العرض
let dynamic = 0;
for (const [name, text] of Object.entries(src)) {
  for (const m of text.matchAll(/style="([^"]*)"/g)) {
    assert.ok(m[1].includes('${'), `${name}: ستايل ثابت لسه في الكود: ${m[1]}`);
    dynamic++;
  }
}
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
assert.ok(css.length > 5000, 'والستايل كله في style.css');

console.log(`ok الموديولات: ${files.length} ملف، كل واحد في مكانه، ومفيش ستايل ثابت في الكود (${dynamic} ستايل ديناميكي بس)`);

// 6. الـservice worker: نسخة جديدة بتمسح كل كاش قديم — الـshell **والداتا** كمان.
// قبل كده mh-data كانت بتفضل، فالصفحة الجديدة تقرا ردود قديمة (كارت الدهب فضل «مش متاح» بعد ما رجعت).
const sw = fs.readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const act = sw.slice(sw.indexOf("addEventListener('activate'"), sw.indexOf("addEventListener('fetch'"));
assert.ok(act.includes('caches.keys()'), 'الـactivate بيدور على الكاشات');
assert.ok(!act.includes("k !== 'mh-data'"), 'ومابيسيبش كاش الداتا القديم وراه');
assert.ok(/filter\(\(k\) => k !== CACHE\)/.test(act), 'وبيمسح كل اللي مش كاش النسخة الحالية');

