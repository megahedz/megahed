import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import pg from 'pg';
import { scratchDb, startServer, client } from './test/lib.mjs';
const OUT = '/downloads/cards'; fs.mkdirSync(OUT, { recursive: true });
const db = await scratchDb();
const { srv, base } = await startServer(db.url, 4788, { LIVE_INTERVAL_MINUTES: '0', PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', MONITOR_INTERVAL_MINUTES: '0' });
const him = client(base);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const c = new pg.Client({ connectionString: db.url }); await c.connect();
const seed = (body) => c.query(`INSERT INTO live_cache (key, body, fetched_at, ok, error) VALUES ('weather',$1::jsonb, now(), true, NULL)
  ON CONFLICT (key) DO UPDATE SET body=excluded.body, fetched_at=now(), ok=true, error=NULL`, [JSON.stringify(body)]);
const WET = { value: 15, unit: '°', text: 'مطر متقطع خفيف', at: new Date().toISOString(),
  wash: { verdict: 'اوعي تنشر', reason: 'في مطر متوقع الساعة 6 الصبح (60%)', rain_pct: 60, rain_at: 6 } };
const DRY = { value: 22, unit: '°', text: 'صحو', at: new Date().toISOString(),
  wash: { verdict: 'انشري براحتك', reason: 'مفيش مطر لحد بالليل', rain_pct: 5, rain_at: null } };
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
try {
  await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'passpass1' });
  const ctx = browser.defaultBrowserContext();
  const [ck, cv] = him.cookie().split('=');
  await ctx.setCookie({ name: ck, value: cv, domain: '127.0.0.1', path: '/', httpOnly: true });
  const p = await ctx.newPage();
  await p.setViewport({ width: 360, height: 800, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await p.evaluateOnNewDocument(() => { try { localStorage.setItem('mh-theme', 'dark'); } catch {} });
  const go = async () => { await p.goto(base + '#/today', { waitUntil: 'networkidle0' }); await sleep(1400); };
  const el = async (sel) => { const h = await p.$(sel); const b = await h.boundingBox(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
  await seed(WET); await go();
  await (await p.$('#now-weather')).screenshot({ path: `${OUT}/weather-rain.png` });
  await (await p.$('#now-wash')).screenshot({ path: `${OUT}/laundry-wet.png` });
  const boxW = await el('#now-weather'), boxL = await el('#now-wash');
  const clip = { x: Math.min(boxW.x, boxL.x) - 6, y: Math.min(boxW.y, boxL.y) - 6,
    width: Math.max(boxW.x + boxW.width, boxL.x + boxL.width) - Math.min(boxW.x, boxL.x) + 12,
    height: Math.max(boxW.y + boxW.height, boxL.y + boxL.height) - Math.min(boxW.y, boxL.y) + 12 };
  // فيديو: ٣ ثواني مطر، وبعدها ٣ ثواني صافي — بنصوّر المنطقة نفسها كل شوية
  const frames = [];
  for (let i = 0; i < 40; i++) { frames.push(await p.screenshot({ clip, encoding: 'base64' })); await sleep(30); }
  await seed(DRY); await go();
  await (await p.$('#now-weather')).screenshot({ path: `${OUT}/weather-clear.png` });
  await (await p.$('#now-wash')).screenshot({ path: `${OUT}/laundry-dry.png` });
  for (let i = 0; i < 40; i++) { frames.push(await p.screenshot({ clip, encoding: 'base64' })); await sleep(30); }
  fs.mkdirSync('/tmp/frames', { recursive: true });
  frames.forEach((b, i) => fs.writeFileSync(`/tmp/frames/f${String(i).padStart(3, '0')}.png`, Buffer.from(b, 'base64')));
  console.log('frames', frames.length, 'clip', JSON.stringify(clip));
} catch (e) { console.error('FAILED', e); process.exitCode = 1; } finally { await c.end().catch(() => {}); await browser.close(); srv.kill(); await db.drop(); }
