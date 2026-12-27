import s from 'sharp';
const RES='/downloads/repo/android/app/src/main/res';
const others=(ICON)=>[
 Buffer.from(`<svg width="${ICON}" height="${ICON}"><rect width="${ICON}" height="${ICON}" rx="14" fill="#e8eef5"/><circle cx="30" cy="30" r="13" fill="#2f6fb5"/></svg>`),
 Buffer.from(`<svg width="${ICON}" height="${ICON}"><rect width="${ICON}" height="${ICON}" rx="14" fill="#f6f1e6"/><rect x="16" y="16" width="28" height="28" rx="7" fill="#c46a2a"/></svg>`),
 Buffer.from(`<svg width="${ICON}" height="${ICON}"><rect width="${ICON}" height="${ICON}" rx="14" fill="#1f2a44"/><path d="M18 40 L30 20 L42 40 Z" fill="#7fc4ff"/></svg>`),
 Buffer.from(`<svg width="${ICON}" height="${ICON}"><rect width="${ICON}" height="${ICON}" rx="14" fill="#0f7a5a"/><circle cx="30" cy="30" r="11" fill="#fff"/></svg>`),
];
const src = await s(RES+'/mipmap-mdpi/ic_launcher.png').toBuffer();
async function row(ICON, W, file, label){
  const o=[]; for(const b of others(ICON)) o.push(await s(b).resize(ICON,ICON,{kernel:'lanczos3'}).png().toBuffer());
  const ours=await s(src).resize(ICON,ICON,{kernel:'lanczos3'}).png().toBuffer();
  const comps=[]; let x=14;
  for(const b of o){ comps.push({input:b,left:x,top:44}); x+=ICON+16; }
  comps.push({input:ours,left:x,top:44});
  const ui=Buffer.from(`<svg width="${W}" height="150" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="150" fill="#101318"/><text x="16" y="26" font-family="DejaVu Sans" font-size="12" fill="#9fb0c4">${label}</text></svg>`);
  await s(ui).composite(comps).png().toFile('/downloads/icons-key/'+file);
}
await row(60, 400, 'row-real.png', 'home screen - real size');
await row(48, 330, 'row-48.png', '48px - real size');
console.log('rows ok');
