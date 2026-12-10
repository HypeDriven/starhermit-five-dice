// Desktop playtest of Five Dice through the visible UI.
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

// Software WebGPU screenshots blank, so WebGL2 in headed Chromium under Xvfb with slowed frames.
const { spawn } = await import('node:child_process');
const xvfb = spawn('Xvfb', [':94', '-screen', '0', '1600x1000x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2000));
const extra = JSON.parse(process.env.CHROME_EXTRA_ARGS || '[]');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/chromium', headless: false, env: { ...process.env, DISPLAY: ':94', LIBGL_ALWAYS_SOFTWARE: '1', GALLIUM_DRIVER: 'llvmpipe' },
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist', '--disable-gpu-watchdog', '--disable-features=WebGPU', ...extra] });
const close = async () => { await browser.close(); xvfb.kill(); };
const out = join(dir, 'out/playtest/desktop'); mkdirSync(out, { recursive: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => ['running', 'error'].includes(document.documentElement.dataset.starhermit), null, { timeout: 90000 });
const wait = (ms) => page.waitForTimeout(ms);
let n = 0;
const shot = async (l) => { const f = String(++n).padStart(2, '0'); await page.screenshot({ path: join(out, `${f}.png`), timeout: 200000 }); console.log(f, l, Math.round((Date.now() - t0) / 1000) + 's'); };
const key = async (k, ms = 1500) => { await page.keyboard.down(k); await wait(350); await page.keyboard.up(k); await wait(ms); };
const click = async (x, y, ms = 1800) => { await page.mouse.move(x, y); await wait(350); await page.mouse.down(); await wait(350); await page.mouse.up(); await wait(ms); };
await wait(20000);
await page.evaluate(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => setTimeout(() => raf(cb), 120); });
const t0 = Date.now(); await page.mouse.click(4, 4); await wait(1500);
await shot('title');
const ui = () => page.evaluate(() => [...document.querySelectorAll('[role=button],[role=dialog],[role=heading],[role=status],[role=alert]')].map((e) => { const r = e.getBoundingClientRect(); return { role: e.getAttribute('role'), name: e.ariaLabel || e.textContent, off: e.getAttribute('aria-disabled') === 'true' || (e.getAttribute('aria-pressed') === 'true' && /roll first/.test(e.ariaLabel || '')), x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
const names = (u) => u.filter((e) => e.role !== 'status' || !/Loading|Starting/.test(e.name)).map((e) => e.name).join(' / ');
const btn = async (re, ms = 3000) => { const e = (await ui()).filter((b) => b.role === 'button' && re.test(b.name)).pop(); if (!e) { console.log('NO BUTTON', re.source); return false; } await click(e.x, e.y, ms); return true; };

// Strategy: exact expected value over every hold, scoring value = points minus the row's opportunity cost.
const CATS = [['Kindling', 1], ['Embers', 2], ['Flames', 3], ['Timbers', 4], ['Beams', 5], ['Peaks', 6], ['Triple Hearth'], ['Grand Hearth'], ['Full Lodge'], ['Ridge Path'], ['Summit Trail'], ['Avalanche'], ['Open Snow']];
const COST = { Kindling: 2, Embers: 5, Flames: 8, Timbers: 11, Beams: 14, Peaks: 17, 'Triple Hearth': 20, 'Grand Hearth': 14, 'Full Lodge': 22, 'Ridge Path': 27, 'Summit Trail': 28, Avalanche: 15, 'Open Snow': 22 };
function points(name, d) {
  const c = [0, 0, 0, 0, 0, 0, 0]; d.forEach((v) => c[v]++); const sum = d.reduce((a, v) => a + v, 0), max = Math.max(...c);
  let run = 0, best = 0; for (let f = 1; f <= 6; f++) { run = c[f] ? run + 1 : 0; best = Math.max(best, run); }
  const up = CATS.find((x) => x[0] === name)[1];
  if (up) return up * c[up];
  return { 'Triple Hearth': max >= 3 ? sum : 0, 'Grand Hearth': max >= 4 ? sum : 0, 'Full Lodge': c.includes(3) && c.includes(2) ? 25 : 0, 'Ridge Path': best >= 4 ? 30 : 0, 'Summit Trail': best >= 5 ? 40 : 0, Avalanche: max === 5 ? 50 : 0, 'Open Snow': sum }[name];
}
const value = (name, d) => { const p = points(name, d); const up = CATS.find((x) => x[0] === name)[1]; return p - COST[name] + (up ? (p - 3 * up) * 1.5 : 0); };
const memo = new Map();
function ev(d, rolls, open) {
  const bestNow = Math.max(...open.map((n) => value(n, d)));
  if (!rolls) return bestNow;
  const k = [...d].sort().join('') + rolls; if (memo.has(k)) return memo.get(k);
  const r = Math.max(bestNow, bestHold(d, rolls, open).v); memo.set(k, r); return r;
}
function bestHold(d, rolls, open) {
  let best = { v: -1e9, mask: 0 };
  const seen = new Set();
  for (let mask = 0; mask < 31; mask++) {
    const kept = d.filter((_, i) => mask & (1 << i)); const sk = [...kept].sort().join(''); if (seen.has(sk)) continue; seen.add(sk);
    const n = 5 - kept.length; let t = 0; const total = 6 ** n;
    for (let o = 0; o < total; o++) { let x = o; const nd = kept.slice(); for (let i = 0; i < n; i++) { nd.push(x % 6 + 1); x = Math.floor(x / 6); } t += ev(nd, rolls - 1, open); }
    if (t / total > best.v) best = { v: t / total, mask };
  }
  return best;
}
const dieInfo = (u) => u.filter((e) => /^Die \d/.test(e.name)).map((e) => ({ v: +(e.name.match(/showing (\d)/)?.[1] ?? 0), held: /, held/.test(e.name), name: e.name }));
const secs = () => Math.round((Date.now() - t0) / 1000);
const picksText = (u) => u.filter((e) => /\+\d+$/.test(e.name)).map((e) => e.name.replace(/\s+/g, ' '));
// Plays until results appear, maxTurns of my turns are done, or the time runs out.
async function play(label, { maxTurns = 99, budget = 400, extras = false } = {}) {
  let turn = 0, last = '', stuck = 0; const end = secs() + budget;
  while (secs() < end) {
    const u = await ui();
    if (u.some((e) => /^Play again$/.test(e.name))) { await wait(3000); await shot(label + '-results'); console.log(label, 'RESULTS', names(await ui())); return true; }
    const roll = u.find((e) => /^Roll \(/.test(e.name));
    if (!roll) { await wait(1500); continue; }
    const left = +roll.name.match(/\d+/)[0];
    const dice = dieInfo(u);
    const open = u.filter((e) => e.role === 'button' && /^Score /.test(e.name) && !e.off).map((e) => e.name.slice(6));
    const sig = JSON.stringify([left, dice.map((d) => d.name), roll.off, open.length]);
    stuck = sig === last ? stuck + 1 : 0; last = sig;
    if (stuck === 12) { console.log(label, 'STUCK', names(u)); await shot(label + '-stuck'); }
    if (stuck > 25) return false;
    if (!dice.every((d) => d.v)) { if (!roll.off) await key('KeyR', 900); else await wait(900); continue; }
    if (!open.length) { await wait(1200); continue; }
    if (turn >= maxTurns) return false;
    const d = dice.map((x) => x.v);
    const known = d.length === 5 && open.every((o) => CATS.some((c) => c[0] === o));
    memo.clear();
    if (extras && turn === 1 && left === 2) { await key('KeyH', 2000); await shot(label + '-hint'); console.log(label, 'HINT', names(await ui())); extras = 'undo'; }
    if (left > 0 && !roll.off) {
      let mask = null;
      if (known) { const h = bestHold(d, left, open); if (h.v > Math.max(...open.map((n) => value(n, d)))) mask = h.mask; }
      else { const f = [6, 5, 4, 3, 2, 1].sort((a, b) => d.filter((v) => v === b).length - d.filter((v) => v === a).length)[0]; mask = d.reduce((m, v, i) => m | (v === f ? 1 << i : 0), 0); if (d.every((v) => v === f)) mask = null; }
      if (mask !== null) {
        const now = dieInfo(await ui());
        for (let i = 0; i < d.length; i++) if (!!(mask & (1 << i)) !== now[i].held) await key('Digit' + (i + 1), 400);
        if (turn % 4 === 0) await shot(label + '-held' + turn);
        await key('KeyR', 900); continue;
      }
    }
    let pick;
    if (known) pick = open.slice().sort((a, b) => value(b, d) - value(a, d))[0];
    const picks = picksText(u);
    turn++;
    let row = pick && u.find((e) => e.name === 'Score ' + pick);
    if (!row) row = u.find((e) => /\+\d+$/.test(e.name)) || u.filter((e) => /^Score /.test(e.name) && !e.off)[0];
    console.log(label, 'turn', turn, 'dice', d.join(''), 'left', left, '->', pick || row.name, 'quickpicks', picks.join(' | '), secs() + 's');
    if (turn <= 2 || turn % 3 === 0) await shot(label + '-t' + turn);
    await click(row.x, row.y, 900);
    if (extras === 'undo' && turn === 3) { await key('KeyU', 2000); await shot(label + '-undo'); console.log(label, 'UNDO', names(await ui())); extras = false; turn--; continue; }
    if (turn === 1 || turn === 6) { await shot(label + '-ai' + turn); await wait(2500); await shot(label + '-ai' + turn + 'b'); console.log(label, 'AFTER', names(await ui())); }
  }
  console.log(label, 'time up'); await shot(label + '-timeup'); return false;
}
const look = async (l) => { await wait(1500); await shot(l); console.log(l, names(await ui())); };
const leave = async () => { await btn(/^Leave table$/); await look('leave'); await btn(/^Yes$/); await look('left'); if (!(await ui()).some((e) => /^Practice$/.test(e.name))) { await btn(/Back to title/); } };
console.log('TITLE', names(await ui()));
// The full Summit match (run 1) outlasts a software-rendered job, so finish the two short tables here.
await btn(/^Quick table$/); await wait(3000); await look('quick-start');
await play('quick', { budget: 600 });
await btn(/^Back to title$/); await look('title-after');
await btn(/^Challenges$/); await btn(/^Masters Blitz/); await wait(3000); await look('blitz-start');
await play('blitz', { budget: 360 });
await btn(/^Back to title$/); await btn(/^Profile/); await look('profile');
console.log('END', secs());
await close(); server.close(); process.exit(0);
