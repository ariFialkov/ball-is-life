/**
 * Bakes the crowd: draws every fan (tools/crowd/looks.ts: the game's player models dressed as
 * spectators) in every pose from every side, and writes the sprite sheets the arena's crowd is
 * drawn from to public/crowd/:
 *   fans.webp       the fans, lit; fans-mask.webp: where each one's top (red) and its lettering
 *                   (green) are, with the fan's outline in alpha
 *   fans-lo.webp, fans-mask-lo.webp: the same at half size, for phones
 * How the sheets are laid out is in src/engine/crowdLayout.ts, which the game reads too.
 *
 * Usage (the dev server must be running: npx vite --port 5173):
 *   node tools/crowd/bake.mjs [--only=0,3] [--keep]
 * --only bakes just those looks into the sheets already in the cache; --keep leaves the raw
 * sheets in tools/crowd/.cache. Needs Playwright (set PLAYWRIGHT to its module path when it is
 * not installed in the project) and Python 3 with numpy and Pillow (pack.py).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const cache = path.join(here, '.cache');
const args = process.argv.slice(2);
const onlyArg = args.find((a) => a.startsWith('--only='));
const only = onlyArg ? onlyArg.slice(7).split(',').map(Number) : null;
fs.mkdirSync(cache, { recursive: true });

const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
page.on('console', (m) => {
  if (m.text().startsWith('crowd:')) console.log(m.text());
});
await page.goto((process.env.URL ?? 'http://localhost:5173') + '/?noreel&lowgl', { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__app, null, { timeout: 120000 });
await page.evaluate(() => window.__app.renderer.stop());

const t0 = Date.now();
const info = await page.evaluate(async (only) => {
  const { bakeSheets } = await import('/tools/crowd/sheet.ts');
  let last = 0;
  const s = await bakeSheets((done, of) => {
    if (done - last >= 80 || done === of) {
      last = done;
      console.log(`crowd: ${done} / ${of} cells`);
    }
  }, only ?? undefined);
  window.__sheets = s;
  return { w: s.w, h: s.h, clipped: s.clipped };
}, only);
console.log(`drawn in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
if (info.clipped.length) {
  // Which fans do not fit their cell, by look and pose.
  const by = {};
  for (const c of info.clipped) {
    const k = c.replace(/ side \d+$/, '');
    by[k] = (by[k] ?? 0) + 1;
  }
  console.log(`WARNING: ${info.clipped.length} cells touch their edge:\n  ${Object.entries(by).map(([k, n]) => `${k} (${n} sides)`).join('\n  ')}`);
}

// The raw sheets come over in bands (a whole sheet is too big for one message).
for (const name of ['colour', 'mask']) {
  const file = path.join(cache, `${name}.raw`);
  const had = only && fs.existsSync(file) ? fs.readFileSync(file) : null;
  const out = Buffer.alloc(info.w * info.h * 4);
  const BAND = 128;
  for (let y = 0; y < info.h; y += BAND) {
    const b64 = await page.evaluate(
      ([name, y0, y1, w]) => {
        const a = window.__sheets[name].subarray(y0 * w * 4, y1 * w * 4);
        let s = '';
        for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
        return btoa(s);
      },
      [name, y, Math.min(info.h, y + BAND), info.w],
    );
    Buffer.from(b64, 'base64').copy(out, y * info.w * 4);
  }
  if (had && had.length === out.length) {
    // --only: keep every cell that was not drawn this time.
    for (let i = 0; i < out.length; i += 4) if (out[i + 3] === 0 && had[i + 3] !== 0) had.copy(out, i, i, i + 4);
  }
  fs.writeFileSync(file, out);
}
await browser.close();

fs.mkdirSync(path.join(root, 'public/crowd'), { recursive: true });
execFileSync(process.env.PYTHON ?? 'python3', [path.join(here, 'pack.py'), cache, path.join(root, 'public/crowd'), String(info.w), String(info.h)], { stdio: 'inherit' });
if (!args.includes('--keep')) for (const n of ['colour.raw', 'mask.raw']) fs.rmSync(path.join(cache, n), { force: true });
