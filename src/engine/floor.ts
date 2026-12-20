import * as THREE from 'three';
import type { TeamDef } from '../data/teams.ts';

/**
 * The hardwood. A court is laid in strips of maple running the length of the floor (drawn wider than
 * the real 2 1/4 inch, so the boards still read from the game camera), each row made of boards of
 * random lengths whose end joints never line up with the next row's; every board is its own shade
 * with its own grain, and now and then a dark mineral streak.
 *
 * The wood is a texture of its own, a square WOOD_TILE metres on a side that tiles seamlessly (the
 * rows wrap top to bottom, the boards end to end), repeated over the court far finer than the court
 * markings could be painted. The lines, the paint and the logos are a separate transparent layer
 * laid on top of it (see Arena.buildFloor).
 *
 * Every arena has its own floor (FLOORS): the wood (natural maple, honey, blond, walnut, cherry,
 * smoked, driftwood) and how it is laid out: plain, a stained border, a two-tone court with the
 * three-point areas stained differently, or parquet blocks. The wood runs on past the lines, and
 * that strip out of bounds is always stained (the border stain, or the team's colour), so where the
 * court ends is plain to see.
 */
export const WOOD_TILE = 8;
/** Width of one strip of the wood (m): 8 m / 64 rows, 12.5 cm (wider than real, to be seen). */
export const BOARD_W = WOOD_TILE / 64;
/** How far the wood runs on past the boundary lines (m): the stained out-of-bounds strip. */
export const FLOOR_OUT = 1.8;

export type WoodKind = 'maple' | 'honey' | 'blond' | 'walnut' | 'cherry' | 'smoked' | 'driftwood';
export type FloorLayout = 'plain' | 'border' | 'twoTone' | 'parquet';

export interface FloorStyle {
  wood: WoodKind;
  layout: FloorLayout;
}

interface Wood {
  /** Hue (deg), saturation and lightness (0..1) of the average board. */
  h: number;
  s: number;
  l: number;
  /** How much boards differ from each other in lightness (±). */
  spread: number;
  /** The stain laid over the border or the three-point areas: an rgba colour. */
  stain: string;
}

const WOODS: Record<WoodKind, Wood> = {
  maple: { h: 33, s: 0.52, l: 0.62, spread: 0.06, stain: 'rgba(92,48,14,0.34)' },
  honey: { h: 31, s: 0.66, l: 0.52, spread: 0.06, stain: 'rgba(80,34,6,0.36)' },
  blond: { h: 39, s: 0.42, l: 0.72, spread: 0.05, stain: 'rgba(120,84,46,0.3)' },
  walnut: { h: 24, s: 0.44, l: 0.36, spread: 0.06, stain: 'rgba(250,214,160,0.16)' },
  cherry: { h: 15, s: 0.52, l: 0.45, spread: 0.06, stain: 'rgba(70,12,4,0.32)' },
  smoked: { h: 28, s: 0.16, l: 0.3, spread: 0.05, stain: 'rgba(235,225,205,0.12)' },
  driftwood: { h: 36, s: 0.2, l: 0.62, spread: 0.06, stain: 'rgba(60,72,84,0.28)' },
};

/** Each arena's floor, chosen to go with the team and its building. */
const FLOORS: Record<string, FloorStyle> = {
  ncv: { wood: 'smoked', layout: 'parquet' },
  hpk: { wood: 'blond', layout: 'border' },
  rms: { wood: 'cherry', layout: 'twoTone' },
  ngf: { wood: 'blond', layout: 'plain' },
  cap: { wood: 'maple', layout: 'border' },
  bay: { wood: 'honey', layout: 'twoTone' },
  stl: { wood: 'walnut', layout: 'plain' },
  pac: { wood: 'driftwood', layout: 'twoTone' },
  mtv: { wood: 'walnut', layout: 'border' },
  hls: { wood: 'honey', layout: 'parquet' },
  svp: { wood: 'cherry', layout: 'plain' },
  atl: { wood: 'maple', layout: 'parquet' },
};

export function floorStyleFor(team: TeamDef): FloorStyle {
  return FLOORS[team.id] ?? { wood: 'maple', layout: 'plain' };
}

/** The stain a layout lays over parts of the court (see Arena.buildFloor). */
export function floorStain(style: FloorStyle): string {
  return WOODS[style.wood].stain;
}

/** A small seeded random number generator (the same floor every time for the same arena). */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h.toFixed(1)},${(s * 100).toFixed(1)}%,${(Math.max(0, Math.min(1, l)) * 100).toFixed(1)}%,${a})`;

const cache = new Map<string, THREE.CanvasTexture>();

/**
 * The wood of a floor as a seamlessly tiling texture WOOD_TILE metres square (`px` on a side; half
 * on phones). Made once per kind of floor and shared.
 */
export function woodTexture(style: FloorStyle, px: number): THREE.CanvasTexture {
  const key = `${style.wood}:${style.layout === 'parquet'}:${px}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const w = WOODS[style.wood];
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d')!;
  const rand = rng(key.length * 7919 + px + style.wood.charCodeAt(0) * 131 + style.wood.charCodeAt(1));
  const pm = px / WOOD_TILE;
  g.fillStyle = hsl(w.h, w.s, w.l);
  g.fillRect(0, 0, px, px);

  /** One board, from (x, y) `len` long and `wid` wide, along x (or along y when `upright`). Wraps round the tile. */
  const board = (x: number, y: number, len: number, wid: number, upright: boolean) => {
    const l = w.l + (rand() * 2 - 1) * w.spread * 1.35;
    const h = w.h + (rand() * 2 - 1) * 3;
    const s = w.s * (0.9 + rand() * 0.2);
    const marks: (() => void)[] = [];
    // The board, a little lighter at one end than the other.
    const d = (rand() * 2 - 1) * 0.03;
    marks.push(() => {
      const grad = upright ? g.createLinearGradient(0, 0, 0, len) : g.createLinearGradient(0, 0, len, 0);
      grad.addColorStop(0, hsl(h, s, l + d));
      grad.addColorStop(1, hsl(h, s, l - d));
      g.fillStyle = grad;
      g.fillRect(0, 0, upright ? wid : len, upright ? len : wid);
    });
    // Grain: fine darker lines along the board, wandering a little; a lighter one or two.
    const lines = 3 + Math.floor(rand() * 4);
    for (let k = 0; k < lines; k++) {
      const off = (0.12 + 0.76 * rand()) * wid;
      const amp = (0.06 + rand() * 0.18) * wid;
      const waves = 1 + Math.floor(rand() * 3);
      const light = rand() < 0.25;
      const alpha = light ? 0.08 + rand() * 0.07 : 0.07 + rand() * 0.12;
      const lw = Math.max(0.6, wid * (0.04 + rand() * 0.06));
      marks.push(() => {
        g.strokeStyle = light ? hsl(h, s * 0.8, l + 0.12, alpha) : hsl(h - 4, s * 1.1, l - 0.2, alpha);
        g.lineWidth = lw;
        g.beginPath();
        const steps = 12;
        for (let i = 0; i <= steps; i++) {
          const u = (i / steps) * len;
          const v = off + Math.sin((i / steps) * Math.PI * waves + k) * amp;
          if (upright) (i ? g.lineTo(v, u) : g.moveTo(v, u));
          else i ? g.lineTo(u, v) : g.moveTo(u, v);
        }
        g.stroke();
      });
    }
    // Now and then a dark mineral streak (maple has them).
    if (rand() < 0.14) {
      const at = rand() * len * 0.8;
      const sl = len * (0.08 + rand() * 0.2);
      const ofs = (0.2 + rand() * 0.6) * wid;
      const alpha = 0.18 + rand() * 0.16;
      marks.push(() => {
        g.fillStyle = `rgba(${style.wood === 'smoked' ? '20,16,14' : '74,52,40'},${alpha})`;
        g.beginPath();
        if (upright) g.ellipse(ofs, at + sl / 2, wid * 0.12, sl / 2, 0, 0, Math.PI * 2);
        else g.ellipse(at + sl / 2, ofs, sl / 2, wid * 0.12, 0, 0, Math.PI * 2);
        g.fill();
      });
    }
    // The joint at its end and the seam along its side (a couple of pixels, so they survive the
    // texture being shrunk at a distance).
    const sw = Math.max(1, Math.round(px / 1024));
    marks.push(() => {
      g.fillStyle = 'rgba(30,16,6,0.62)';
      if (upright) g.fillRect(0, len - sw, wid, sw);
      else g.fillRect(len - sw, 0, sw, wid);
      g.fillStyle = 'rgba(30,16,6,0.42)';
      if (upright) g.fillRect(wid - sw, 0, sw, len);
      else g.fillRect(0, wid - sw, len, sw);
    });
    // Drawn where it is, and again one tile over wherever it runs off an edge (so the tile wraps).
    const spanX = upright ? wid : len;
    const spanY = upright ? len : wid;
    for (const ox of [0, -px]) {
      for (const oy of [0, -px]) {
        const X = x + ox;
        const Y = y + oy;
        if (X + spanX <= 0 || Y + spanY <= 0 || X >= px || Y >= px) continue;
        g.save();
        g.translate(X, Y);
        g.beginPath();
        g.rect(0, 0, spanX, spanY);
        g.clip();
        for (const m of marks) m();
        g.restore();
      }
    }
  };

  if (style.layout === 'parquet') {
    // Parquet: square blocks of short boards, each block turned against its neighbours.
    const blocks = 6;
    const block = WOOD_TILE / blocks;
    const per = 6;
    for (let by = 0; by < blocks; by++) {
      for (let bx = 0; bx < blocks; bx++) {
        const upright = (bx + by) % 2 === 1;
        const bw = (block / per) * pm;
        for (let i = 0; i < per; i++) {
          if (upright) board(bx * block * pm + i * bw, by * block * pm, block * pm, bw, true);
          else board(bx * block * pm, by * block * pm + i * bw, block * pm, bw, false);
        }
      }
    }
  } else {
    // Strips the length of the court, the joints staggered from row to row.
    const rows = Math.round(WOOD_TILE / BOARD_W);
    const bw = px / rows;
    for (let r = 0; r < rows; r++) {
      let x = rand() * px;
      const end = x + px;
      while (x < end - 1) {
        const len = Math.min(end - x, (1.2 + rand() * 2.6) * pm);
        board(x % px, r * bw, len, bw, false);
        x += len;
      }
    }
  }
  // A fine noise over it all (the wood's texture under the finish).
  const img = g.getImageData(0, 0, px, px);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 10;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}
