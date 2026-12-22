import { describe, expect, it } from 'vitest';
import { DUEL_SLACK, DUEL_SPARE, DUEL_TRIP_A, DUEL_TRIP_B, duelChance, duelCritical, duelFeasible, duelMayScore, duelShot, duelSwing, duelTime, duelUse, duelWarm, sideStake } from '../src/match/duel.ts';

describe('a duel: what the result still needs', () => {
  it('A must be strictly ahead for a hit; level is enough for B', () => {
    expect([-3, 0, 1, 4].map((l) => duelSwing(l, 'a'))).toEqual([4, 1, 0, 0]);
    expect([-3, 0, 1, 4].map((l) => duelSwing(l, 'b'))).toEqual([0, 0, 1, 4]);
  });
  it('takes a trip for every three points still to find', () => {
    expect(duelTime(0, 'a')).toBe(0);
    expect(duelTime(1, 'a')).toBe(duelTime(3, 'a'));
    expect(duelTime(3, 'a')).toBeLessThan(duelTime(4, 'a'));
    expect(duelTime(4, 'b')).toBe(duelTime(6, 'b'));
  });
  it('is forced only when time is short for what is needed', () => {
    expect(duelCritical(0, 'a', 100)).toBe(false);
    expect(duelCritical(0, 'a', duelTime(1, 'a'))).toBe(true);
    expect(duelCritical(1, 'a', 5)).toBe(false);
    expect(duelCritical(2, 'b', duelTime(2, 'b'))).toBe(true);
    expect(duelCritical(0, 'b', 5)).toBe(false);
  });
});

describe('a duel: which baskets count', () => {
  it('nothing between the two while the bet is being placed', () => {
    expect(duelMayScore('a', 2, 0, null, 100)).toBe(false);
    expect(duelMayScore('b', 2, 0, null, 100)).toBe(false);
  });
  it('the man who is needed always scores', () => {
    for (const left of [0, 20, 100]) {
      expect(duelMayScore('a', 3, -5, 'a', left)).toBe(true);
      expect(duelMayScore('b', 3, 5, 'b', left)).toBe(true);
    }
  });
  it('B never takes away a lead A has to keep', () => {
    expect(duelMayScore('b', 2, 3, 'a', 100)).toBe(true);
    expect(duelMayScore('b', 2, 2, 'a', 100)).toBe(false);
    expect(duelMayScore('b', 3, 3, 'a', 100)).toBe(false);
    expect(duelMayScore('b', 2, -1, 'a', 100)).toBe(false);
  });
  it('A goes ahead of a B who must end level only while B has time to answer', () => {
    expect(duelMayScore('a', 2, -2, 'b', 0)).toBe(true);
    expect(duelMayScore('a', 2, 0, 'b', 100)).toBe(true);
    expect(duelMayScore('a', 2, 0, 'b', 30)).toBe(false);
    expect(duelMayScore('a', 3, 0, 'b', 55)).toBe(false);
    expect(duelMayScore('a', 2, 2, 'b', 70)).toBe(false);
  });
  it('whatever counts, the result stays reachable: from any offer, the forcing always starts with time for it', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let forced = 0;
    for (let game = 0; game < 6000; game++) {
      const need = rnd() < 0.5 ? 'a' : 'b';
      let lead = Math.floor(rnd() * 10) - 6;
      let left = 55 + rnd() * 125;
      if (!duelFeasible(lead, left)) continue;
      // The clock runs a second at a time; now and then one of them shoots, and it counts only if it may.
      for (; left > 0; left -= 1) {
        if (duelCritical(lead, need, left)) {
          // Forced from here: a trip per basket, and the spare seconds still in hand.
          const trips = Math.ceil(duelSwing(lead, need) / 3);
          expect(left, `need ${need}, lead ${lead}`).toBeGreaterThanOrEqual(trips * (need === 'a' ? DUEL_TRIP_A : DUEL_TRIP_B) + DUEL_SPARE - 1);
          lead = need === 'a' ? 1 : 0;
          forced++;
          break;
        }
        if (rnd() < 0.12) {
          const who = rnd() < 0.5 ? 'a' : 'b';
          const pts = rnd() < 0.3 ? 3 : 2;
          if (duelMayScore(who, pts, lead, need, left)) lead += who === 'a' ? pts : -pts;
        }
      }
      expect(duelSwing(lead, need), `need ${need}`).toBe(0);
    }
    expect(forced).toBeGreaterThan(200);
  });
});

describe('a duel: the bots and the shots', () => {
  it('a man whose basket cannot count gets none of the offence; the one with points to find gets most of it', () => {
    expect(duelUse('b', 1, 'a', 100)).toBe(0);
    expect(duelUse('b', 0, null, 100)).toBe(0);
    expect(duelUse('b', 4, 'a', 100)).toBeLessThan(1);
    expect(duelUse('b', 2, 'b', 100)).toBeGreaterThan(2);
    expect(duelUse('b', 2, 'b', 50)).toBeGreaterThan(duelUse('b', 2, 'b', 100));
    expect(duelUse('b', -2, 'b', 100)).toBeGreaterThan(1);
  });
  it('helps the shot of the man with points to find, and never the one who would have to be answered', () => {
    expect(duelShot('a', 2, -2, 'a')).toBeGreaterThan(1.5);
    expect(duelShot('a', 2, 0, 'b')).toBeLessThan(1);
    expect(duelShot('a', 2, -3, 'b')).toBe(1);
    expect(duelShot('b', 2, 0, null)).toBe(1);
  });
});

describe('a duel: before the forcing', () => {
  it('the man with points to find stops missing a little before the bots would have to step in', () => {
    expect(duelWarm(0, 'a', duelTime(1, 'a') + 20)).toBe(true);
    expect(duelWarm(0, 'a', duelTime(1, 'a') + 40)).toBe(false);
    expect(duelWarm(2, 'a', 10)).toBe(false);
    expect(duelWarm(2, 'b', duelTime(2, 'b') + 10)).toBe(true);
  });
});

describe('a side bet: the offer', () => {
  it('is even when the player\'s man is level or just ahead, longer the further behind, and not made when they are far apart', () => {
    expect([0, 2, 3].map(duelChance)).toEqual([0.5, 0.5, 0.5]);
    expect(duelChance(-2)).toBeCloseTo(1 / 3);
    expect(duelChance(-5)).toBe(0.2);
    expect(duelChance(4)).toBeNull();
    expect(duelChance(-7)).toBeNull();
  });
  it('needs time for either result, with room to spare', () => {
    expect(duelFeasible(0, 72)).toBe(true);
    expect(duelFeasible(0, 60)).toBe(false);
    expect(duelFeasible(-2, 72)).toBe(true);
    expect(duelFeasible(-3, 95)).toBe(false);
    expect(duelFeasible(-3, 110)).toBe(true);
    expect(duelFeasible(2, duelTime(2, 'b') + DUEL_SLACK)).toBe(true);
  });
  it('stakes between a fifth and twice the game stake, on an amount the platform takes, within the balance', () => {
    const amounts = [100, 200, 500, 1000, 2500, 5000, 10000];
    for (const stake of amounts)
      for (let i = 0; i <= 20; i++) {
        const s = sideStake(amounts, stake, 1e9, i / 20)!;
        expect(amounts).toContain(s);
        expect(s).toBeGreaterThanOrEqual(stake * 0.2);
        expect(s).toBeLessThanOrEqual(stake * 2);
      }
    // It varies: low and high stakes both come up.
    const seen = new Set(Array.from({ length: 21 }, (_, i) => sideStake(amounts, 1000, 1e9, i / 20)));
    expect(seen).toEqual(new Set([200, 500, 1000]));
    expect(sideStake(amounts, 1000, 300, 0.9)).toBe(200);
    expect(sideStake(amounts, 1000, 100, 0.5)).toBeNull();
  });
});
