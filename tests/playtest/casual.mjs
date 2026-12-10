import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const args = [];
const dir = resolve('.');
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const shots = opt('--shots', null);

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


// Headed Chromium on a private Xvfb with Mesa llvmpipe WebGL (software WebGPU screenshots blank).
const { spawn } = await import('node:child_process');
const xvfb = spawn('Xvfb', [':99', '-screen', '0', '1280x800x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2000));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/chromium', headless: false,
  env: { ...process.env, DISPLAY: ':99', LIBGL_ALWAYS_SOFTWARE: '1' },
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl', '--disable-features=WebGPU', '--autoplay-policy=no-user-gesture-required',
    ...JSON.parse(process.env.CHROME_EXTRA_ARGS || '[]')] });
const close = async () => { await browser.close(); xvfb.kill(); };
const OUT = 'out/playtest/casual'; mkdirSync(OUT, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
page.on('pageerror', (e) => console.log('pageerror', e.message));
const t0 = Date.now(); let n = 0;
const log = (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}`);
const shot = async (label) => { const f = String(++n).padStart(2, '0'); await page.screenshot({ path: `${OUT}/${f}.png`, scale: 'css', timeout: 120000 }); log(`${f}.png ${label}`); };
const wait = (ms) => page.waitForTimeout(ms);
const tap = async (x, y, ms = 2000) => { await page.touchscreen.tap(x, y); await wait(ms); };
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 120000 });
log('running'); await wait(5000);
// ---- play: a whole Quick table
await shot('loading'); await wait(5000); await shot('menu');
await tap(415, 160, 8000); await shot('quick table');
// Is the big orange suggestion button showing? (what a player sees at a glance)
const orange = async () => {
  const b = (await page.screenshot({ clip: { x: 18, y: 300, width: 4, height: 4 }, scale: 'css', timeout: 120000 })).toString('base64');
  return page.evaluate(async (d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = new OffscreenCanvas(4, 4).getContext('2d'); c.drawImage(i, 0, 0); const [r, g, bl] = c.getImageData(1, 1, 1, 1).data; return r > 200 && g > 130 && g < 200 && bl < 120; }, b);
};
let stuck = 0;
for (let r = 1; r <= 6; r++) {
  await tap(55, 359, 6000);
  await tap(812, 139, 800); await tap(812, 188, 800);
  await tap(55, 359, 6000);
  await tap(55, 359, 6000);
  if (await orange()) { await shot(`r${r} suggestion`); await tap(80, 308, 3000); }
  else {
    stuck++; await shot(`r${r} NO suggestion`);
    await tap(41, 90, 3000); await shot(`r${r} card opened`);
    for (const y of [167, 191, 215, 239, 263, 287, 335, 359]) { await tap(160, y, 1500); if (stuck === 1 && y === 167) await shot('first row tap'); }
    await shot(`r${r} after rows`);
  }
  await wait(11000);
  if (r === 6 || r === 3) await shot(`r${r} after rival`);
  if (Date.now() - t0 > 500000) break;
}
await wait(5000); await shot('end'); await wait(8000); await shot('end later');
await close(); server.close(); process.exit(0);
