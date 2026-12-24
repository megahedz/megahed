// The shell paints the bands above the header and below the bottom bar, and the phone's status and
// navigation bars. Those were fixed light, so a dark page sat between two white stripes. This is the
// regression test: the page tells the shell its theme on every load and on every toggle, and the
// colour the shell paints is the page's own page colour in both themes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { scratchDb, startServer, client } from './lib.mjs';

const db = await scratchDb();
const port = 3460 + Math.floor(Math.random() * 40);
const shots = process.env.SHOTS || path.join(os.tmpdir(), 'mh-shots');
const a = await startServer(db.url, port, {});
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable', headless: 'new', args: ['--no-sandbox'] });
try {
  const phone = client(a.base);
  await phone('POST', '/api/setup', { code: 'setup-secret-1', name: 'محمد', email: 'him@example.com', password: 'password-123' });
  const page = await (await browser.defaultBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  // stand in for the phone app's bridge, which is what records what the shell was told
  await page.evaluateOnNewDocument(() => {
    window.__themeCalls = [];
    window.MHTheme = { set: (m) => { window.__themeCalls.push(m); window.__shell = m; }, get: () => window.__shell || 'light' };
  });
  const cookie = phone.cookie().split('=');
  await page.setCookie({ name: cookie[0], value: cookie.slice(1).join('='), domain: '127.0.0.1', path: '/' });

  const cssVar = (n) => page.evaluate((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim().toLowerCase(), n);
  const pageColor = () => cssVar('--page');
  const topColor = () => cssVar('--page-top');

  await page.goto(a.base, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#theme');
  // the shell is told on first load, before anything is tapped
  const first = await page.evaluate(() => window.__themeCalls[0] || '');
  assert.equal(first, 'light', 'the shell hears the theme on the first load');
  // الألوان اللي بيتأكد عليها هي اللي في style.css نفسه، مش نسخة قديمة مكتوبة هنا:
  // البالته اتغيّرت لأزرق (وأزرق غامق)، والتست كان لسه بيقارن بالبنفسجي القديم
  const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const rootBlock = css.slice(css.indexOf(':root{'), css.indexOf(':root[data-theme=dark]'));
  const darkBlock = css.slice(css.indexOf(':root[data-theme=dark]{'));
  const paletteVar = (block, name) => '#' + block.match(new RegExp('--' + name + ':(#[0-9a-fA-F]{6})'))[1].slice(1).toLowerCase();
  const LIGHT_PAGE = paletteVar(rootBlock, 'page'), LIGHT_TOP = paletteVar(rootBlock, 'page-top');
  const DARK_PAGE = paletteVar(darkBlock, 'page'), DARK_TOP = paletteVar(darkBlock, 'page-top');
  assert.equal(await pageColor(), LIGHT_PAGE, 'light page colour');
  fs.mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: shots + '/theme-light.png' });

  // the toggle reaches the shell too (it lives in the drawer now, not in the header)
  await page.click('#menu');
  await page.waitForFunction(() => { const d = document.getElementById('drawer'); return d && d.classList.contains('open'); });
  await new Promise((r) => setTimeout(r, 350));
  await page.click('#theme');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  const told = await page.evaluate(() => window.__themeCalls.at(-1));
  assert.equal(told, 'dark', 'the shell hears the toggle');
  assert.equal(await pageColor(), DARK_PAGE, 'dark page colour');
  await new Promise((r) => setTimeout(r, 350));
  await page.screenshot({ path: shots + '/theme-dark.png' });

  // a relaunch starts in the theme he left, so the shell can paint it before the page loads
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#theme');
  assert.equal(await page.evaluate(() => window.__themeCalls[0] || ''), 'dark', 'a relaunch tells the shell the saved theme straight away');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', 'and the page comes up dark, not white first');
  console.log('ok the shell is told the theme on load, on toggle and after a relaunch');

  // and the colours the shell paints are the page's own, so there is no seam at either edge
  const java = fs.readFileSync(new URL('../android/app/src/main/java/eg/megahed/home/MainActivity.java', import.meta.url), 'utf8');
  const hex = (name) => '#' + java.match(new RegExp(name + '\\s*=\\s*0xFF([0-9A-Fa-f]{6})'))[1].toLowerCase();
  assert.equal(hex('DARK_PAGE'), await pageColor(), 'the shell bottom band is the dark page colour');
  assert.equal(hex('DARK_TOP'), await topColor(), 'the shell top band is the dark page top colour');
  assert.equal(DARK_PAGE, await pageColor(), 'and that is the colour style.css declares');
  await page.evaluate(() => { localStorage.setItem('mh-theme', 'light'); });
  await page.reload({ waitUntil: 'networkidle0' });
  await page.waitForSelector('#theme');
  assert.equal(hex('LIGHT_PAGE'), await pageColor(), 'the shell bottom band is the light page colour');
  assert.equal(hex('LIGHT_TOP'), await topColor(), 'the shell top band is the light page top colour');
  assert.equal(LIGHT_PAGE, await pageColor(), 'and that is the colour style.css declares');
  assert.equal(await page.evaluate(() => window.__themeCalls.at(-1)), 'light', 'and is told so');
  console.log('ok the shell bands are the page colours in both themes (top ' + hex('LIGHT_TOP') + '/' + hex('DARK_TOP') + ', bottom ' + hex('LIGHT_PAGE') + '/' + hex('DARK_PAGE') + ')');
} finally {
  await browser.close(); a.srv.kill(); await db.drop();
}
