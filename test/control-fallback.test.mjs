// التحكم بيشتغل من إعدادات شاشة «السيرفر» اللي شغالة عنده خلاص: نفس الـn8n، نفس التوكن،
// والاسم بس بيتغيّر لـmh-control. ومفيش سطر .env جديد لازم يتكتب.
import assert from 'node:assert/strict';

const load = async (env) => {
  for (const k of ['N8N_CONTROL_URL', 'N8N_CONTROL_TOKEN', 'N8N_MONITOR_URL', 'N8N_MONITOR_TOKEN', 'CONTROL_CONTAINERS']) delete process.env[k];
  Object.assign(process.env, env);
  const m = await import('../lib/control.js?t=' + Math.random());
  return m;
};
let n = 0; const ok = (name) => console.log(`ok ${++n} - ${name}`);

// 1. من غير أي إعداد تحكم: العنوان بيتشتق من عنوان شاشة السيرفر، والتوكن هو نفسه
const a = await load({ N8N_MONITOR_URL: 'http://192.168.100.8:5678/webhook/mh-server-status', N8N_MONITOR_TOKEN: 'tok-1' });
assert.equal(a.CONTROL_URL, 'http://192.168.100.8:5678/webhook/mh-control', 'العنوان من نفس الـn8n باسم mh-control');
assert.equal(a.configured(), true, 'والتحكم بيتقال عليه «متظبط» من غير أي سطر جديد');
ok('العنوان والتوكن: بيتاخدوا من إعدادات شاشة «السيرفر» لو التحكم مش متظبط');

// 2. القايمة الافتراضية: الستة اللي على سيرفره فعلًا
assert.deepEqual(a.ALLOWED, ['megaheds-home-app', 'megaheds-home-db', 'n8n', 'jellyfin', 'vaultwarden', 'nextcloud'], 'الأسماء الستة');
assert.ok(a.allowed('jellyfin') && !a.allowed('qbittorrent'), 'والمسموح بيتحسب منها');
ok('الحاويات: من غير CONTROL_CONTAINERS القايمة هي الستة الحقيقية');

// 3. لو هو كتب السطر بنفسه، كلامه هو اللي يمشي
const b = await load({ N8N_MONITOR_URL: 'http://192.168.100.8:5678/webhook/mh-server-status', N8N_MONITOR_TOKEN: 'tok-1', CONTROL_CONTAINERS: 'jellyfin, n8n' });
assert.deepEqual(b.ALLOWED, ['jellyfin', 'n8n'], 'سطره هو اللي بيمشي');
ok('التخصيص: لو حدد حاويات بنفسه، قايمته هي اللي تتطبق');

// 4. من غير شاشة السيرفر ومن غير تحكم: بيقول مش متظبط بدل ما يبعت لمكان غلط
const c = await load({});
assert.equal(c.configured(), false, 'من غير أي إعداد = مش متظبط');
assert.equal(c.CONTROL_URL, '', 'ومفيش عنوان مخترع');
ok('من غير إعدادات خالص: «مش متظبط» واضحة، مش عنوان مخترع');

console.log(`\nall ${n} checks passed`);
