// صور شاشة «السيرفر»: مرة بمحرك دوكر مزيّف على سوكيت (يعني السوكيت متاح)،
// ومرة بسوكيت مش موجود (يعني الحالة اللي الحاوية فيها لسه مالهاش السطر).
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { scratchDb, startServer, client } from './test/lib.mjs';

const sock = path.join(os.tmpdir(), `mh-docker-shot-${process.pid}.sock`);
try { fs.unlinkSync(sock); } catch { /* مفيش */ }
const containers = [
  { Id: 'a1', Names: ['/megaheds-home-app'], State: 'running', Status: 'Up 2 hours (healthy)', Labels: { 'com.docker.compose.service': 'app' } },
  { Id: 'a2', Names: ['/jellyfin'], State: 'running', Status: 'Up 3 hours', Labels: {} },
  { Id: 'a3', Names: ['/qbittorrent'], State: 'running', Status: 'Up 3 hours', Labels: {} },
  { Id: 'a4', Names: ['/nextcloud'], State: 'exited', Status: 'Exited (1) 4 minutes ago', Labels: {} },
  { Id: 'a5', Names: ['/n8n'], State: 'running', Status: 'Up 3 hours', Labels: {} },
];
const frame = (t) => { const b = Buffer.from(t); const h = Buffer.alloc(8); h[0] = 1; h.writeUInt32BE(b.length, 4); return Buffer.concat([h, b]); };
const docker = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/version') return send({ ApiVersion: '1.45' });
  if (u.pathname === '/containers/json') return send(containers);
  if (u.pathname === '/system/df') return send({ Images: [{ Size: 4e9, Containers: 1 }, { Size: 1.5e9, Containers: 0 }], Containers: [{ SizeRw: 2e8 }], Volumes: [{ UsageData: { Size: 3e8 } }], BuildCache: [{ Size: 5e7 }] });
  const m = u.pathname.match(/^\/containers\/([^/]+)\/(logs|restart|stop|start)$/);
  if (m) {
    if (m[2] === 'logs') { res.writeHead(200, { 'Content-Type': 'application/vnd.docker.raw-stream' }); return res.end(Buffer.concat([frame('2026-12-20T14:00:00Z بدء التشغيل\n'), frame('2026-12-20T14:00:01Z خطأ في الاتصال بالسيرفر\n')])); }
    return send({}, 204);
  }
  send({ message: 'not found' }, 404);
});
await new Promise((r) => docker.listen(sock, r));

const db = await scratchDb();
const env = { PUSH_INTERVAL_MINUTES: '0', ALERTS_INTERVAL_MINUTES: '0', LIVE_INTERVAL_MINUTES: '0', BILLS_INTERVAL_MINUTES: '0', RECIPES_BASE: 'http://127.0.0.1:1' };
// البروكسي المقفول قدام محرك دوكر المزيّف: البرنامج بيتكلم معاه هو
const proxyPort = 4815;
const proxy = spawn('node', ['deploy/proxy/proxy.mjs'], { env: { ...process.env, SOCKET_PATH: sock, PORT: String(proxyPort) }, stdio: ['ignore', 'ignore', 'inherit'] });
for (let i = 0; i < 100; i++) { try { const r = await fetch(`http://127.0.0.1:${proxyPort}/_ping`); if (r.ok) break; } catch { /* لسه */ } await new Promise((r) => setTimeout(r, 100)); }
const on = await startServer(db.url, 4813, { ...env, DOCKER_PROXY_URL: `http://127.0.0.1:${proxyPort}` });
const off = await startServer(db.url, 4814, { ...env, DOCKER_PROXY_URL: 'http://127.0.0.1:4899' });
const him = client(on.base);
await him('POST', '/api/setup', { code: 'setup-secret-1', email: 'him@example.com', name: 'محمد', password: 'Home-megahed1' });

const ck = him.cookie().split(';')[0];
const [n, v] = [ck.slice(0, ck.indexOf('=')), ck.slice(ck.indexOf('=') + 1)];
const br = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const guard = setTimeout(() => { console.log('TIMEOUT'); process.exit(3); }, 200000);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const open = async (theme, base) => {
  const p = await br.newPage();
  await p.evaluateOnNewDocument((t) => { try { localStorage.setItem('mh-theme', t); } catch { /* */ } }, theme);
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await p.setCookie({ name: n, value: v, url: base });
  await p.goto(base + '/#/server', { waitUntil: 'networkidle2' });
  await wait(2600);
  return p;
};

for (const theme of ['light', 'dark']) {
  const p = await open(theme, on.base);
  await p.screenshot({ path: `/downloads/mh-shots/server-${theme}.png` });
  await p.evaluate(() => document.getElementById('srvctl').scrollIntoView({ block: 'start' }));
  await wait(500);
  await p.screenshot({ path: `/downloads/mh-shots/server-control-${theme}.png` });
  await p.evaluate(() => document.getElementById('srvmon').scrollIntoView({ block: 'center' }));
  await wait(400);
  await p.screenshot({ path: `/downloads/mh-shots/server-mon-${theme}.png` });
  await p.evaluate(() => window.scrollTo(0, 0));
  await wait(300);
  console.log(theme, await p.evaluate(() => document.getElementById('srvstat').textContent.replace(/\s+/g, ' ').slice(0, 150)));
  if (theme === 'light') {
    // لوجز: بيطلب الباسورد مرة واحدة وبعدها بيفتح اللوج
    await p.evaluate(() => document.querySelector('[data-logs="nextcloud"]').click());
    await wait(700);
    await p.evaluate(() => { const i = document.querySelector('#pwform input[name=password]'); if (i) { i.value = 'Home-megahed1'; i.form.requestSubmit(); } });
    await wait(1800);
    await p.screenshot({ path: '/downloads/mh-shots/server-logs-light.png' });
    console.log('logs', await p.evaluate(() => (document.querySelector('.logbox') || {}).textContent || 'MISSING'));
  }
  await p.close();
}
{
  const p = await open('light', off.base);
  await p.screenshot({ path: '/downloads/mh-shots/server-nosock-light.png' });
  console.log('nosock', await p.evaluate(() => document.getElementById('srvctl').textContent.replace(/\s+/g, ' ').slice(0, 200)));
  await p.close();
}
clearTimeout(guard);
await br.close(); on.srv.kill(); off.srv.kill(); proxy.kill(); await db.drop(); docker.close();
try { fs.unlinkSync(sock); } catch { /* مفيش */ }
console.log('done');
