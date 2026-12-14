import { describe, expect, it } from 'vitest';
import { isStickDown } from '../src/engine/input.ts';
import { fakeBiteChance, FAKE_WINDOW, SHOT_IDEAL, ICON_BUTTONS, ICON_PASS_DELAY, jumperStyle, shotWindow, greenWindow, deepFactor, HALF_COURT_DIST, GREEN_MIN } from '../src/match/match.ts';

describe('skill-stick jumper gesture', () => {
  it('reads straight down (and close to it) as the jumper', () => {
    expect(isStickDown(0, -1)).toBe(true);
    expect(isStickDown(0.3, -0.95)).toBe(true);
  });
  it('leaves the back diagonals and other directions to dribble moves', () => {
    expect(isStickDown(-0.7, -0.7)).toBe(false);
    expect(isStickDown(0.7, -0.7)).toBe(false);
    expect(isStickDown(0, 1)).toBe(false);
    expect(isStickDown(1, 0)).toBe(false);
    expect(isStickDown(0, 0)).toBe(false);
  });
});

describe('pump fake', () => {
  it('is only a fake when let go well before the ideal release', () => {
    expect(FAKE_WINDOW).toBeLessThan(SHOT_IDEAL / 2);
  });
  it('bites less against good defenders and more against good shooters', () => {
    expect(fakeBiteChance(90, 78)).toBeLessThan(fakeBiteChance(55, 78));
    expect(fakeBiteChance(70, 92)).toBeGreaterThan(fakeBiteChance(70, 60));
  });
  it('stays a real chance either way', () => {
    for (const d of [30, 60, 99]) for (const s of [40, 78, 99]) {
      const p = fakeBiteChance(d, s);
      expect(p).toBeGreaterThanOrEqual(0.12);
      expect(p).toBeLessThanOrEqual(0.85);
    }
  });
});

describe('icon passing', () => {
  it('has a button for each of the four teammates, none of them the pass button', () => {
    expect(ICON_BUTTONS).toHaveLength(4);
    expect(new Set(ICON_BUTTONS).size).toBe(4);
    expect(ICON_BUTTONS).not.toContain('b' as never);
  });
  it('shows the icons only after a deliberate hold', () => {
    expect(ICON_PASS_DELAY).toBeGreaterThan(0.15);
    expect(ICON_PASS_DELAY).toBeLessThan(0.5);
  });
});

describe('jumpers on the move', () => {
  const base = { sprint: true, toward: 0, across: 0, facingDot: 1, dist: 7 };
  it('squares up when standing or walking toward the rim', () => {
    expect(jumperStyle({ ...base, sprint: false })).toEqual({ fade: 0, offBalance: 0, turn: 0 });
    expect(jumperStyle({ ...base, toward: 6 })).toEqual({ fade: 0, offBalance: 0, turn: 0 });
  });
  it('fades when drifting away while still facing the rim', () => {
    expect(jumperStyle({ ...base, sprint: false, toward: -3, facingDot: 0.9 }).fade).toBeGreaterThan(0);
  });
  it('is off balance when sprinting across the rim, signed by the drift', () => {
    expect(jumperStyle({ ...base, across: 6, facingDot: 0 }).offBalance).toBeGreaterThan(0);
    expect(jumperStyle({ ...base, across: -6, facingDot: 0 }).offBalance).toBeLessThan(0);
    expect(jumperStyle({ ...base, sprint: false, across: 4, facingDot: 0 }).offBalance).toBe(0);
  });
  it('turns around when sprinting with his back to the rim', () => {
    const s = jumperStyle({ ...base, toward: -6, facingDot: -0.9 });
    expect(s.turn).toBeGreaterThan(0);
    expect(s.fade).toBe(0);
  });
  it('gets harder: fadeaway, then off balance, then turnaround', () => {
    expect(shotWindow(1)).toBeGreaterThan(shotWindow(0, 1));
    expect(shotWindow(0, 1)).toBeGreaterThan(shotWindow(0, 0, 1));
    expect(shotWindow(0, 0, 1)).toBeGreaterThan(0.05);
  });
});

describe('jumpers on the move, edge cases', () => {
  it('a sideways sprint that has drifted past the rim is off balance, not a turnaround', () => {
    const s = jumperStyle({ sprint: true, toward: -2.8, across: 6.3, facingDot: -0.41, dist: 8 });
    expect(s.turn).toBe(0);
    expect(s.offBalance).toBeGreaterThan(0);
  });
});

describe('green windows and deep range', () => {
  const open = { fade: 0, offBalance: 0, turn: 0, dist: 6, rating: 80, contest: 0, director: 1 };
  const g = (o: Partial<typeof open>) => greenWindow({ ...open, ...o });
  it('gets harder to green in the order fadeaway, off balance, turnaround, half court and beyond', () => {
    const order = [g({}), g({ fade: 1 }), g({ offBalance: 1 }), g({ turn: 1 }), g({ dist: HALF_COURT_DIST }), g({ dist: HALF_COURT_DIST + 4 })];
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeLessThan(order[i - 1]);
  });
  it('is much tighter than the old window (±30ms) and never impossible', () => {
    expect(g({})).toBeLessThanOrEqual(0.02);
    expect(g({ turn: 1, dist: 20, contest: 1, director: 0.1, rating: 40 })).toBe(GREEN_MIN);
  });
  it('shrinks with contest and director pressure, grows a little for good shooters', () => {
    expect(g({ contest: 1 })).toBeLessThan(g({}));
    expect(g({ director: 0.3 })).toBeLessThan(g({}));
    expect(g({ rating: 95 })).toBeGreaterThan(g({}));
  });
  it('deep jumpers fall off steeply with distance', () => {
    expect(deepFactor(7)).toBe(1);
    expect(deepFactor(9)).toBeLessThan(0.7);
    expect(deepFactor(10.5)).toBeLessThan(0.2);
    expect(deepFactor(HALF_COURT_DIST)).toBeLessThan(0.02);
    expect(deepFactor(18)).toBeLessThan(deepFactor(HALF_COURT_DIST));
  });
});
