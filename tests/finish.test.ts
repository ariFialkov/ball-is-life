import { describe, expect, it } from 'vitest';
import { FLOATER_MAX, finishRange, floaterAmount } from '../src/match/match.ts';

describe('take-off range for layups and dunks', () => {
  const wing = { height: 2.01, dunk: 85 };
  it('reaches further the faster he comes at the rim', () => {
    const walk = finishRange({ ...wing, toward: 1.2 });
    const sprint = finishRange({ ...wing, toward: 6.6 });
    expect(sprint.layup).toBeGreaterThan(walk.layup + 1.2);
    expect(sprint.dunk).toBeGreaterThan(walk.dunk + 1.2);
    // Sprinting in, a big athletic wing goes up from well past the old fixed 2.4-2.6 m, but not from the arc.
    expect(sprint.layup).toBeGreaterThan(3.5);
    expect(sprint.layup).toBeLessThanOrEqual(4.0);
    expect(sprint.dunk).toBeGreaterThan(3.0);
    // Walking in he has to be close.
    expect(walk.layup).toBeLessThan(2.5);
    expect(walk.dunk).toBeLessThan(2.0);
  });
  it('reaches further for a taller player and a better leaper', () => {
    const base = finishRange({ toward: 5, height: 1.9, dunk: 72 });
    expect(finishRange({ toward: 5, height: 2.1, dunk: 72 }).dunk).toBeGreaterThan(base.dunk);
    expect(finishRange({ toward: 5, height: 1.9, dunk: 92 }).dunk).toBeGreaterThan(base.dunk);
  });
  it('gives no dunk to a player who cannot dunk', () => {
    expect(finishRange({ toward: 6.6, height: 1.85, dunk: 55 }).dunk).toBe(0);
  });
});

describe('floater', () => {
  it('is a drive pulled up just outside layup range', () => {
    expect(floaterAmount({ toward: 4.5, dist: 4.2, layupRange: 3.4 })).toBeGreaterThan(0.5);
  });
  it('is not a standing or drifting jumper, nor one from out past the floater range', () => {
    expect(floaterAmount({ toward: 0.5, dist: 4.2, layupRange: 2.2 })).toBe(0);
    expect(floaterAmount({ toward: -2, dist: 4.2, layupRange: 2.2 })).toBe(0);
    expect(floaterAmount({ toward: 5, dist: FLOATER_MAX + 0.5, layupRange: 3.5 })).toBe(0);
  });
});

import { dunkMeeting, WALL_MIN } from '../src/match/match.ts';

describe('contested dunks', () => {
  const base = { along: 1.2, across: 0.15, dist: 2.6, facing: 1, clearing: 0, airborne: 0 };
  it('nobody in the path is an open dunk', () => {
    expect(dunkMeeting({ ...base, along: -0.5, defH: 2.13, defBlock: 85, h: 1.88, dunk: 75, timing: 0.7 })).toBe(null);
    expect(dunkMeeting({ ...base, across: 1.2, defH: 2.13, defBlock: 85, h: 1.88, dunk: 75, timing: 0.7 })).toBe(null);
    // Clearing out of the way, or turned away from him: no wall either.
    expect(dunkMeeting({ ...base, clearing: 3, defH: 2.13, defBlock: 85, h: 1.88, dunk: 75, timing: 0.7 })).toBe(null);
  });
  it('a guard into a set centre is walled off; a big into a wing goes up', () => {
    const guard = dunkMeeting({ ...base, defH: 2.13, defBlock: 85, h: 1.88, dunk: 75, timing: 0.6 })!;
    expect(guard.wall).toBeGreaterThan(WALL_MIN);
    const big = dunkMeeting({ ...base, defH: 1.98, defBlock: 62, h: 2.06, dunk: 88, timing: 0.6 })!;
    expect(big.wall).toBeLessThan(WALL_MIN);
  });
  it('posterizing takes timing, and is rarer over a bigger wall', () => {
    const late = dunkMeeting({ ...base, defH: 2.13, defBlock: 85, h: 1.88, dunk: 75, timing: 0.3 })!;
    const great = dunkMeeting({ ...base, defH: 2.13, defBlock: 85, h: 1.88, dunk: 75, timing: 1 })!;
    expect(late.poster).toBe(0);
    expect(great.poster).toBeGreaterThan(0.2);
    const overWing = dunkMeeting({ ...base, defH: 1.98, defBlock: 62, h: 1.88, dunk: 75, timing: 1 })!;
    expect(overWing.poster).toBeGreaterThan(great.poster);
  });
});
