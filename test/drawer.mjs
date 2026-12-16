// The side drawer on its own, in a real browser: it floats, it holds the app's screens, his own
// buttons can be added and removed, and they are still there after a reload because they live on the server.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, fakeNextcloud } from './lib.mjs';

const SHOTS = process.env.SHOTS || '/downloads/mh-shots'; fs.mkdirSync(SHOTS, { recursive: true });
const db = await scratchDb();
const port = 3600 + Math.floor(Math.random() * 300);
const nc = await fakeNextcloud();
const { srv, base } = await startServer(db.url, port, { NEXTCLOUD_URL: nc.url, NEXTCLOUD_USER: nc.user, NEXTCLOUD_APP_PASSWORD: nc.pass });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browsers = [];
async function phone(scheme = 'light') {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox', '--lang=ar'] });
  browsers.push(browser);
  const p = await (await browser.defaultBrowserContext()).newPage();
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  p.on('pageerror', (e) => { console.error('PAGE ERROR', e.message); process.exitCode = 1; });
  return p;
}
const stable = (p) => p.evaluate(() => new Promise((res) => {
  const app = document.getElementById('app');
  let t = 0; const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(done, 120); });
  function done() { mo.disconnect(); res(); }
  mo.observe(app, { childList: true, subtree: true }); t = setTimeout(done, 120);
}));
const shot = (p, name) => p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
const click = async (p, sel) => {
  await p.waitForSelector(sel, { timeout: 6000 }); await stable(p);
  await p.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel);
  await p.click(sel); await p.waitForNetworkIdle({ idleTime: 250, timeout: 6000 }).catch(() => {}); await stable(p); await sleep(200);
};
const fill = async (p, sel, v) => { await p.waitForSelector(sel, { timeout: 6000 }); await stable(p); await p.click(sel, { clickCount: 3 }); await p.type(sel, v); };

try {
  const him = await phone(); await him.goto(base, { waitUntil: 'networkidle0' });
  await fill(him, '[name=code]', 'setup-secret-1'); await fill(him, '[name=name]', 'محمد');
  await fill(him, '[name=email]', 'him@example.com'); await fill(him, '[name=password]', 'password-123');
  await click(him, 'button[type=submit]'); await sleep(600);

  // it opens, and it floats instead of sitting on the edges
  await click(him, '#menu'); await sleep(600);
  assert.ok(await him.evaluate(() => document.getElementById('drawer').classList.contains('open')), 'the drawer opens');
  const g = await him.evaluate(() => { const r = document.querySelector('.drawer-panel').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: innerWidth, h: innerHeight, rows: document.querySelectorAll('.drawer-panel .drow').length }; });
  assert.ok(g.top > 4 && g.bottom < g.h - 4, 'it floats clear of the top and bottom edges');
  assert.ok(g.left > 4 && g.right < g.w - 4, 'and clear of both sides');
  assert.ok(g.rows >= 9, 'it holds the app screens');
  assert.ok(await him.evaluate(() => getComputedStyle(document.querySelector('.drawer-panel')).backdropFilter.includes('blur')), 'the panel is glass, not a flat card');
  await shot(him, '41-drawer-light');
  console.log('ok the drawer floats, holds the app screens, and is glass');

  // add his own button, end to end
  await click(him, '#addlink'); await sleep(500);
  await fill(him, '#sheetform [name=label]', 'الجروب');
  await him.select('#sheetform [name=target]', '__url'); await sleep(150);
  await fill(him, '#sheetform [name=url]', 'https://example.com/family');
  await shot(him, '42-drawer-add');
  await click(him, '#sheetform button[type=submit]'); await sleep(1100);
  const mine = () => him.evaluate(() => (document.getElementById('mylinks') || {}).textContent || '');
  assert.ok((await mine()).includes('الجروب'), 'the button he added shows straight away');
  await shot(him, '43-drawer-mine');

  // it is on the server, so a reload (or his other phone) still has it
  await him.reload({ waitUntil: 'networkidle0' }); await sleep(800);
  await click(him, '#menu'); await sleep(700);
  assert.ok((await mine()).includes('الجروب'), 'after a reload it is still there');
  assert.ok(await him.evaluate(() => [...document.querySelectorAll('#mylinks a.dl')].some((a) => a.getAttribute('href') === 'https://example.com/family')), 'and it points where he said');
  await shot(him, '44-drawer-after-reload');

  // and he can take it away
  await click(him, '#mylinks [data-del]'); await sleep(900);
  assert.ok(!(await mine()).includes('الجروب'), 'and he can remove it again');
  await click(him, '#dclose'); await sleep(400);
  assert.ok(!(await him.evaluate(() => document.getElementById('drawer').classList.contains('open'))), 'the close button closes it');
  console.log('ok his own button is added, saved on the server, survives a reload, and can be removed');

  // dark
  await click(him, '#theme'); await sleep(450);
  await click(him, '#menu'); await sleep(600); await shot(him, '45-drawer-dark');
  assert.equal(await him.evaluate(() => document.documentElement.dataset.theme), 'dark');
  console.log('ok the drawer in dark');
} catch (e) { console.error('DRAWER FAILED', e); process.exitCode = 1; } finally {
  for (const b of browsers) await b.close(); srv.kill(); await nc.close(); await db.drop();
}
