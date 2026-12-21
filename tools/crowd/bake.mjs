/**
 * Bakes the crowd: draws every fan (tools/crowd/looks.ts: the game's player models dressed as
 * spectators) in every pose from every side, trims and packs the pictures, and writes what the
 * arena's crowd is drawn from to public/crowd/:
 *   fans.webp       the fans, lit, their outline in alpha
 *   fans-mask.webp  where each one's top (red) and its lettering (green) are
 *   fans.json       where each picture is on the sheet (CrowdSheet in src/engine/crowdLayout.ts)
 *   fans-lo.webp, fans-mask-lo.webp: the same sheets at half size, for phones
 *
 * Usage (the dev server must be running: npx vite --port 5173):
 *   node tools/crowd/bake.mjs [--jobs=4]
 * --jobs: how many pages draw at once. Needs Playwright (set PLAYWRIGHT to its module path when it
 * is not installed in the project) and Python 3 with numpy and Pillow (pack.py).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const cache = path.join(here, '.cache');
const out = path.join(root, 'public/crowd');
const jobsArg = process.argv.find((a) => a.startsWith('--jobs='));
const JOBS = jobsArg ? Number(jobsArg.slice(7)) : 4;
/** Clear pixels round every picture, so a small or distant fan never blurs into its neighbour. */
const GAP = 4;
fs.mkdirSync(cache, { recursive: true });
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const t0 = Date.now();
const open = async () => {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  page.on('console', (m) => {
    if (m.text().startsWith('crowd:') || /shader|THREE.WebGLProgram/i.test(m.text())) console.log(m.text().slice(0, 600));
  });
  await page.goto((process.env.URL ?? 'http://localhost:5173') + '/?noreel&lowgl', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__app, null, { timeout: 120000 });
  await page.evaluate(() => window.__app.renderer.stop());
  return page;
};
const pages = [];
for (let i = 0; i < JOBS; i++) pages.push(await open());
const layout = await pages[0].evaluate(async () => {
  const L = await import('/src/engine/crowdLayout.ts');
  return { looks: L.CROWD.LOOKS, frames: L.CROWD_FRAMES, views: L.CROWD_VIEWS, w: L.CROWD.SHEET_W, numbers: L.CELL_NUMBERS };
});

// Each page takes the next look until there are none left.
const pictures = [];
const clipped = [];
let nextLook = 0;
await Promise.all(
  pages.map(async (page) => {
    while (nextLook < layout.looks) {
      const look = nextLook++;
      const r = await page.evaluate(async (look) => {
        const { bakeLooks } = await import('/tools/crowd/sheet.ts');
        const all = [];
        const clipped = await bakeLooks([look], (p) => all.push(p));
        const size = all.reduce((n, p) => n + p.colour.length, 0);
        const bytes = new Uint8Array(size * 2);
        let at = 0;
        for (const p of all) {
          bytes.set(p.colour, at);
          bytes.set(p.mask, at + p.colour.length);
          at += p.colour.length * 2;
        }
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return { clipped, bytes: btoa(s), cells: all.map(({ look, frame, view, w, h, ox, oy, z }) => ({ look, frame, view, w, h, ox, oy, z })) };
      }, look);
      clipped.push(...r.clipped);
      const bytes = Buffer.from(r.bytes, 'base64');
      let at = 0;
      for (const c of r.cells) {
        const n = c.w * c.h * 4;
        pictures.push({ ...c, colour: bytes.subarray(at, at + n), mask: bytes.subarray(at + n, at + 2 * n) });
        at += 2 * n;
      }
    }
  }),
);
await browser.close();
console.log(`${pictures.length} pictures drawn in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (clipped.length) console.log(`WARNING: ${clipped.length} pictures do not fit their frame:\n  ${clipped.slice(0, 20).join('\n  ')}`);

// Pack them on shelves, tallest first.
const W = layout.w;
const order = [...pictures].sort((a, b) => b.h - a.h || a.look - b.look || a.frame - b.frame || a.view - b.view);
let x = GAP;
let y = GAP;
let shelf = 0;
for (const p of order) {
  if (x + p.w + GAP > W) {
    x = GAP;
    y += shelf + GAP;
    shelf = 0;
  }
  p.x = x;
  p.y = y;
  x += p.w + GAP;
  shelf = Math.max(shelf, p.h);
}
const H = (y + shelf + GAP + 7) & ~7;
const sheets = { colour: Buffer.alloc(W * H * 4), mask: Buffer.alloc(W * H * 4) };
const cells = new Array(layout.looks * layout.frames * layout.views * layout.numbers).fill(0);
for (const p of pictures) {
  for (const name of ['colour', 'mask']) for (let r = 0; r < p.h; r++) p[name].copy(sheets[name], ((p.y + r) * W + p.x) * 4, r * p.w * 4, (r + 1) * p.w * 4);
  const i = ((p.look * layout.frames + p.frame) * layout.views + p.view) * layout.numbers;
  [p.x, p.y, p.w, p.h, p.ox, p.oy, p.z].forEach((v, k) => (cells[i + k] = v));
}
for (const name of ['colour', 'mask']) fs.writeFileSync(path.join(cache, `${name}.raw`), sheets[name]);
fs.writeFileSync(path.join(out, 'fans.json'), JSON.stringify({ w: W, h: H, cells }));
console.log(`sheet ${W} x ${H}`);
execFileSync(process.env.PYTHON ?? 'python3', [path.join(here, 'pack.py'), cache, out, String(W), String(H)], { stdio: 'inherit' });
