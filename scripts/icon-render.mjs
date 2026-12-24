// Renders every launcher / PWA / notification icon from design/icons/src/*.svg with sharp.
// Run: node scripts/icon-render.mjs (reproducible; replaces design/icons/build.sh's magick step).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const S = new URL('../design/icons/src/', import.meta.url);
const PUB = new URL('../public/', import.meta.url);
const R = new URL('../android/app/src/main/res/', import.meta.url);
const render = async (src, px, out, { flatten = false, opaque = false } = {}) => {
  const target = fileURLToPath(new URL(out, PUB));
  fs.mkdirSync(new URL('.', 'file://' + target), { recursive: true });
  let img = sharp(fs.readFileSync(new URL(src, S)), { density: 600 }).resize(px, px, { fit: 'contain' });
  if (flatten || opaque) img = img.flatten({ background: '#14508f' });
  await img.png({ compressionLevel: 9 }).toFile(target);
};

// web / PWA
await render('icon.svg', 192, 'icon-192.png');
await render('icon.svg', 512, 'icon-512.png');
await render('icon-bleed.svg', 512, 'icon-maskable-512.png', { flatten: true });
await render('icon-bleed.svg', 180, 'apple-touch-icon.png', { flatten: true, opaque: true });
await render('badge.svg', 96, 'badge-96.png');
fs.copyFileSync(new URL('icon.svg', S), new URL('icon.svg', PUB));

// launcher legacy + adaptive layers + notification small icon
for (const [n, px] of [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  await render('icon.svg', px, `../android/app/src/main/res/mipmap-${n}/ic_launcher.png`);
  await render('round.svg', px, `../android/app/src/main/res/mipmap-${n}/ic_launcher_round.png`);
}
for (const [n, px] of [['mdpi', 108], ['hdpi', 162], ['xhdpi', 216], ['xxhdpi', 324], ['xxxhdpi', 432]]) {
  await render('foreground.svg', px, `../android/app/src/main/res/drawable-${n}/ic_launcher_foreground.png`);
  await render('monochrome.svg', px, `../android/app/src/main/res/drawable-${n}/ic_launcher_monochrome.png`);
}
for (const [n, px] of [['mdpi', 24], ['hdpi', 36], ['xhdpi', 48], ['xxhdpi', 72], ['xxxhdpi', 96]]) {
  await render('badge.svg', px, `../android/app/src/main/res/drawable-${n}/ic_stat_reminder.png`);
}
console.log('icons rendered from design/icons/src');
