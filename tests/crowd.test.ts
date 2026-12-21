import { describe, expect, it } from 'vitest';
import { CROWD, CROWD_SIT_ROWS, CROWD_STAND_ROWS, SEAT, STAND, crowdCell, standSeats } from '../src/engine/crowdLayout.ts';

describe('crowd sprite sheet layout', () => {
  it('fits every cell on the sheet, none over another', () => {
    const seen = new Set<string>();
    let count = 0;
    for (let look = 0; look < CROWD.LOOKS; look++) {
      for (const standing of [false, true]) {
        const frames = standing ? CROWD.STAND_FRAMES + CROWD.RISE_FRAMES : CROWD.SIT_FRAMES;
        const yaws = standing ? CROWD.STAND_YAWS : CROWD.SIT_YAWS;
        for (let f = 0; f < frames; f++) {
          for (let y = 0; y < yaws; y++) {
            const c = crowdCell(look, standing, f, y);
            expect(c.x).toBeGreaterThanOrEqual(0);
            expect(c.x + c.w).toBeLessThanOrEqual(CROWD.SHEET_W);
            expect(c.y + c.h).toBeLessThanOrEqual(CROWD.SHEET_H);
            // Seated cells stay above the standing ones.
            if (!standing) expect(c.y + c.h).toBeLessThanOrEqual(CROWD_SIT_ROWS * CROWD.SIT_H);
            else expect(c.y).toBeGreaterThanOrEqual(CROWD_SIT_ROWS * CROWD.SIT_H);
            const key = `${c.x},${c.y}`;
            expect(c.w).toBe(standing ? CROWD.STAND_W : CROWD.CELL_W);
            expect(seen.has(key)).toBe(false);
            seen.add(key);
            count++;
          }
        }
      }
    }
    expect(count).toBe(CROWD.LOOKS * (CROWD.SIT_FRAMES * CROWD.SIT_YAWS + (CROWD.STAND_FRAMES + CROWD.RISE_FRAMES) * CROWD.STAND_YAWS));
    expect(CROWD_SIT_ROWS * CROWD.SIT_H + CROWD_STAND_ROWS * CROWD.STAND_H).toBeLessThanOrEqual(CROWD.SHEET_H);
  });

  it('has a phone sheet of whole pixels at half size', () => {
    for (const n of [CROWD.SHEET_W, CROWD.SHEET_H, CROWD.CELL_W, CROWD.SIT_H, CROWD.STAND_W, CROWD.STAND_H]) expect(n % 2).toBe(0);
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
