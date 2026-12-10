// First-time phone player playtest: taps the real UI.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const dir = resolve('.');
const out = resolve('out/playtest/phone');
mkdirSync(out, { recursive: true });

function findPlaywright() {
  const roots = [dir, resolve(dir, '..'), ...readdirSync(resolve(dir, '..')).map((d) => resolve(dir, '..', d))];
  for (const r of roots) {
    const p = join(r, 'node_modules', 'playwright-core');
    if (existsSync(p)) return createRequire(join(r, 'package.json'))('playwright-core');
  }
  throw new Error('playwright-core not found');
}
const { chromium } = findPlaywright();

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.ts': 'text/plain',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  // The platform's clock (platform.serverTime / serverNow), as the game host answers it.
  if (path === 'api/v1/time') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ serverTime: Date.now(), serverTimeIso: new Date().toISOString() })); return; }
  const parts = path.split('/');
  if (parts.some((p) => p.startsWith('.') || p === '..') || ['tests', 'tools', 'node_modules'].includes(parts[0])) { res.writeHead(404).end(); return; }
  const file = join(dir, path);
  if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

// Software Chrome's WebGPU canvas is blank here, so hide WebGPU and draw WebGL 2 with Mesa on a private Xvfb.
const xvfb = spawn('Xvfb', [':91', '-screen', '0', '1200x1000x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2000));
const rules = JSON.parse(process.env.CHROME_EXTRA_ARGS || '[]');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: false, env: { ...process.env, DISPLAY: ':91', LIBGL_ALWAYS_SOFTWARE: '1' },
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=gl', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...rules] });
const close = async () => { await browser.close(); xvfb.kill(); };
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.addInitScript(() => {
  Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => {
    cb(t);
    const done = window.__grab; if (!done) return;
    const c = document.querySelector('canvas'); if (c) { window.__grab = null; done(c.toDataURL('image/png')); }
  });
});
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`console ${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => console.log(`pageerror: ${e.message}`));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 120000 }).catch(() => console.log('not started'));
const wait = (ms) => page.waitForTimeout(ms);
let n = 0;
const shot = async (label) => {
  const f = String(++n).padStart(2, '0');
  const url = await page.evaluate(() => new Promise((r) => { window.__grab = r; setTimeout(() => r(''), 60000); }));
  if (url) writeFileSync(join(out, `${f}.png`), Buffer.from(url.split(',')[1], 'base64'));
  console.log(`${f} ${label} t=${Math.round(process.uptime())}${url ? '' : ' (no frame)'}`);
};
const tap = async (x, y, ms = 1500) => { await page.touchscreen.tap(x, y); await wait(ms); };
await wait(8000);
console.log('state', await page.evaluate(() => document.documentElement.dataset.starhermit));
await shot('title');
// Plays two Quick tables (try to win, then try to lose) by tapping what is on screen.
const grab = () => page.evaluate(() => new Promise((r) => { window.__grab = r; setTimeout(() => r(''), 60000); }));
// Reads the on-screen dice tray (what the player sees) and whether Roll is lit.
const look = async (held) => page.evaluate(async ([url, held]) => {
  const img = new Image(); img.src = url; await img.decode();
  const c = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true }); c.drawImage(img, 0, 0);
  const px = (x, y) => c.getImageData(x, y, 1, 1).data;
  const dice = [0, 1, 2, 3, 4].map((i) => {
    const x = 150 + 120 * i, y = held[i] ? 1327 : 1343;
    const dark = (dx, dy) => { const p = px(x + dx, y + dy); return p[0] < 120 && p[1] < 110; };
    const mid = dark(0, 0), a = dark(-12, -12), b = dark(12, -12), m = dark(-12, 0);
    if (m) return 6; if (a && b) return mid ? 5 : 4; if (a || b) return mid ? 3 : 2; return mid ? 1 : 0;
  });
  const r = px(145, 1580);
  return { dice, myTurn: r[0] > 200 && r[1] > 140 && r[2] < 120 };
}, [await grab(), held]);
const ROWS = [196, 235, 301, 340, 379, 418];
async function match(mode, y = 184, turns = 6) {
  const open = new Set(ROWS.keys());
  await tap(195, y, 8000); await shot(mode + ' table');
  for (let turn = 1; turn <= turns; turn++) {
    const held = [false, false, false, false, false];
    let st; for (let k = 0; k < 20; k++) { st = await look(held); if (st.myTurn) break; await wait(1500); }
    await tap(106, 803, 3500); st = await look(held);
    if (mode === 'win') for (let r = 0; r < 2; r++) {
      const d = st.dice, c = [1, 2, 3, 4, 5, 6].map((v) => d.filter((x) => x === v).length);
      let face = 6; for (let v = 5; v >= 1; v--) if (c[v - 1] > c[face - 1]) face = v;
      for (let i = 0; i < 5; i++) if ((d[i] === face) !== held[i]) { await tap(75 + 60 * i, held[i] ? 669 : 677, 900); held[i] = d[i] === face; }
      if (turn < 3) await shot(`${mode} t${turn} holding ${d}`);
      if (held.every(Boolean)) break;
      await tap(106, 803, 3500); st = await look(held);
    }
    await shot(`${mode} t${turn} final dice ${st.dice}`);
    if (mode === 'win') {
      await tap(150, 558, 1500); await tap(150, 610, 2500); open.delete([...open][0]);
    }
    if (mode === 'lose') {
      // open the card and write into the first (lose: last) free box
      await tap(41, 99, 2500); await shot(`${mode} t${turn} card`);
      const pick = [3, 4, 2, 1, 0, 5].find((i) => open.has(i));
      await tap(100, ROWS[pick], 1500); open.delete(pick);
      await shot(`${mode} t${turn} after pick ${pick}`);
    }
    if (turn === 2 && mode === 'win') { await wait(1500); await shot(`${mode} opponent turn`); await tap(343, 99, 2500); await shot('table drawer'); await tap(343, 99, 1500); }
    await wait(4000);
  }
  if (turns === 6) { await wait(25000); await shot(mode + ' end'); await wait(30000); await shot(mode + ' results'); }
}
const reload = async () => { await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => document.documentElement.dataset.starhermit === 'running', null, { timeout: 120000 }); await wait(15000); };
await wait(8000);
await match('win');
await tap(195, 700, 3000); await shot('after results tap');
await tap(195, 600, 3000); await shot('title again');
await match('lose', 118, 2);
await close();
server.close();
process.exit(0);
