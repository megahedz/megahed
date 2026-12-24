// أيقونات الواجهة كلها من Phosphor: مفيش رمز نصي ولا إيموجي بيتستعمل كأيقونة، ولا SVG مرسوم بالإيد في الشاشات.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../public/js/', import.meta.url);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(new URL(e.name + '/', d)) : [new URL(e.name, d)]));
const files = walk(root);
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|[^:'"`])\/\/.*$/, '$1')).join('\n');
// text glyphs that were used as icons, plus emoji / dingbats
const BAD = /[✕✓✔✖✗★☆⚙⚡☰☑☐➜➤⌂⌘]|[\u2600-\u27BF]|[\u{1F000}-\u{1FAFF}]/u;
for (const f of files) {
  if (f.pathname.endsWith('/core.js') && false) continue;
  const rel = f.pathname.slice(root.pathname.length);
  const text = strip(fs.readFileSync(f, 'utf8'));
  for (const m of text.matchAll(/[`'"]([^`'"]*)[`'"]/g)) {
    const hit = m[1].match(BAD);
    assert.ok(!hit, `${rel}: text glyph or emoji used as an icon: ${hit && hit[0]}`);
  }
  // screens must not carry ad-hoc inline SVG icons (charts in reports/bills are data, not icons)
  if (!/reports\.js|bills\.js/.test(rel)) {
    const inline = [...text.matchAll(/<svg\b/g)].length;
    assert.equal(inline, 0, `${rel}: inline <svg> instead of the ICON helper`);
  }
}
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
assert.ok(!BAD.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'index.html has no glyph icons');
// the generated icon file holds all three weights, and the screen map covers the required names
const icons = fs.readFileSync(new URL('../public/icons.js', import.meta.url), 'utf8');
for (const n of ['"regular"', '"fill"', '"duotone"']) assert.ok(icons.includes(n), `icons.js has ${n}`);
const core = fs.readFileSync(new URL('../public/js/core.js', import.meta.url), 'utf8');
for (const [k, n] of [['today', 'house'], ['habits', 'calendar-dots'], ['meals', 'cooking-pot'], ['wants', 'shopping-bag'], ['money', 'wallet'], ['bills', 'receipt'], ['chat', 'chat-circle-text'], ['server', 'hard-drives'], ['news', 'newspaper'], ['adhkar', 'mosque'], ['prayer', 'mosque'], ['car', 'car'], ['rotations', 'piggy-bank'], ['docs', 'folder-open'], ['menu', 'list']]) {
  assert.ok(new RegExp(`${k}: '${n}'`).test(core), `${k} uses ${n}`);
}
console.log(`ok icons: ${files.length} UI files use Phosphor only, no glyph or emoji icons`);
