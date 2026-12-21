import { describe, expect, it } from 'vitest';
import { CELL_NUMBERS, CROWD, CROWD_CELLS, CROWD_FRAMES, CROWD_VIEWS, SEAT, STAND, crowdCell, standSeats, type CrowdSheet } from '../src/engine/crowdLayout.ts';
import fans from '../public/crowd/fans.json';

describe('crowd sprite sheet', () => {
  const sheet: CrowdSheet = fans;
  const at = (i: number) => sheet.cells.slice(i * CELL_NUMBERS, (i + 1) * CELL_NUMBERS);

  it('was baked for this layout', () => {
    expect(sheet.w).toBe(CROWD.SHEET_W);
    expect(sheet.cells.length).toBe(CROWD_CELLS * CELL_NUMBERS);
  });

  it('numbers every picture once', () => {
    const seen = new Set<number>();
    for (let l = 0; l < CROWD.LOOKS; l++) for (let f = 0; f < CROWD_FRAMES; f++) for (let v = 0; v < CROWD_VIEWS; v++) seen.add(crowdCell(l, f, v));
    expect(seen.size).toBe(CROWD_CELLS);
    expect(Math.max(...seen)).toBe(CROWD_CELLS - 1);
  });

  it('has every picture on it, none over another, on even pixels for the half-size sheet', () => {
    const taken = new Uint8Array((sheet.w / 2) * (sheet.h / 2));
    let over = 0;
    for (let i = 0; i < CROWD_CELLS; i++) {
      const [x, y, w, h, ox, oy] = at(i);
      for (const n of [x, y, w, h, ox, oy]) expect(Math.abs(n % 2)).toBe(0);
      expect(w).toBeGreaterThan(20);
      expect(h).toBeGreaterThan(60);
      expect(x + w).toBeLessThanOrEqual(sheet.w);
      expect(y + h).toBeLessThanOrEqual(sheet.h);
      for (let r = y / 2; r < (y + h) / 2; r++) for (let c = x / 2; c < (x + w) / 2; c++) over += taken[r * (sheet.w / 2) + c]++;
    }
    expect(over).toBe(0);
  });
});

describe('stand seats', () => {
  const seats = standSeats();

  it('fills all four sides of every row', () => {
    expect(seats.length).toBeGreaterThan(3500);
    for (let r = 0; r < STAND.ROWS; r++) {
      const row = seats.filter((s) => s.row === r);
      for (const yaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) expect(row.some((s) => s.yaw === yaw)).toBe(true);
    }
  });

  it('leaves the aisles clear and faces every seat at the court', () => {
    for (const s of seats) {
      const side = s.yaw === 0 || s.yaw === Math.PI;
      const along = side ? s.x : s.z;
      for (const a of side ? STAND.AISLES_SIDE : STAND.AISLES_END) expect(Math.abs(along - a)).toBeGreaterThan(STAND.AISLE_W / 2);
      // The seat's front points back toward the middle of the court.
      const fx = Math.sin(s.yaw);
      const fz = Math.cos(s.yaw);
      expect(fx * s.x + fz * s.z).toBeLessThan(0);
      expect(s.y).toBeCloseTo(STAND.BASE + s.row * STAND.RISE, 6);
    }
  });

  it('never puts two seats in the same place', () => {
    const seen = new Set<string>();
    for (const s of seats) {
      const k = `${s.x.toFixed(2)},${s.z.toFixed(2)}`;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
    // Neighbours in a row are a seat's width apart, no closer.
    const row = seats.filter((s) => s.row === 3 && s.yaw === 0).map((s) => s.x).sort((a, b) => a - b);
    for (let i = 1; i < row.length; i++) expect(row[i] - row[i - 1]).toBeGreaterThan(SEAT.pitch - 1e-6);
  });
});
