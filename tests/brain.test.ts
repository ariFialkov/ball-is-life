import { describe, expect, it } from 'vitest';
import { choose, clockUrgency, dietLean, jumperChance, newShotBook, noteShot, playerLean, rimChance, zoneLean, zoneOf } from '../src/match/brain.ts';
import type { Ratings } from '../src/data/teams.ts';

const ratings = (o: Partial<Ratings>): Ratings => ({ ovr: 80, three: 76, mid: 76, inside: 76, dunk: 76, speed: 76, handle: 76, pass: 76, def: 76, reb: 76, steal: 76, block: 76, ...o });

describe('the bots\' offence', () => {
  it('leans on what has been working, and off what has not', () => {
    const book = newShotBook();
    expect(zoneLean(book, 'three')).toBeCloseTo(1, 5);
    for (let i = 0; i < 4; i++) noteShot(book, 'three', 3);
    expect(zoneLean(book, 'three')).toBeGreaterThan(1.25);
    for (let i = 0; i < 5; i++) noteShot(book, 'rim', 0, true);
    expect(zoneLean(book, 'rim')).toBe(0.7);
    // One make does not swing it.
    const one = newShotBook();
    noteShot(one, 'mid', 2);
    expect(zoneLean(one, 'mid')).toBeLessThan(1.25);
  });

  it('keeps to its style\'s mix of shots', () => {
    const book = newShotBook();
    for (let i = 0; i < 3; i++) noteShot(book, 'three', 0);
    expect(dietLean(book, 'three', 'balanced')).toBeLessThan(0.6);
    expect(dietLean(book, 'rim', 'balanced')).toBeGreaterThan(1.4);
    // A three-point team is happier with the same run of threes than an inside team.
    expect(dietLean(book, 'three', 'threes')).toBeGreaterThan(dietLean(book, 'three', 'inside'));
  });

  it('knows what each player is good at', () => {
    const shooter = playerLean(ratings({ three: 92, inside: 68, dunk: 60 }), 'SG', 1.93, 'balanced');
    const big = playerLean(ratings({ three: 55, inside: 88, dunk: 90 }), 'C', 2.13, 'inside');
    expect(shooter.three).toBeGreaterThan(1.2);
    expect(big.three).toBeLessThan(0.4);
    expect(big.post).toBeGreaterThan(shooter.post * 2);
    expect(big.rim).toBeGreaterThan(shooter.rim);
    expect(shooter.float).toBeGreaterThan(big.float);
  });

  it('values an open look over a guarded one, and a dunk over a contested layup', () => {
    const open = jumperChance({ three: true, dist: 7.5, rating: 85, contest: 0 });
    const guarded = jumperChance({ three: true, dist: 7.5, rating: 85, contest: 0.8 });
    expect(open).toBeGreaterThan(guarded * 1.5);
    expect(rimChance({ inside: 80, contest: 0.1, canDunk: true })).toBeGreaterThan(0.85);
    expect(rimChance({ inside: 80, contest: 0.85, canDunk: false })).toBeLessThan(0.45);
  });

  it('takes the best choice, never a worthless one, and gets more urgent late in the clock', () => {
    const pick = choose([{ what: 'a', value: 0.5 }, { what: 'b', value: 1.4 }, { what: 'c', value: 0 }], () => 0.5);
    expect(pick?.what).toBe('b');
    expect(choose([{ what: 'x', value: 0 }], () => 0.5)).toBe(null);
    expect(clockUrgency(3)).toBeGreaterThan(clockUrgency(20));
    expect(zoneOf({ three: false, floater: true })).toBe('float');
    expect(zoneOf({ three: false, layup: true })).toBe('rim');
  });
});
