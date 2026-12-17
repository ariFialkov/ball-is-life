import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { draftOrder, ordinal, prospectOvr, rookieMinutes, runDraft } from '../src/career/draft.ts';
import { ARCHETYPES, TEAMS, makeCareerPlayer, teamAccent } from '../src/data/teams.ts';

const you = { first: 'Test', last: 'Rookie', pos: 'SG' as const };

describe('the MyCareer draft', () => {
  it('gives every team exactly one pick', () => {
    const d = runDraft('a', you);
    expect(d.picks.map((p) => p.pick)).toEqual(TEAMS.map((_, i) => i + 1));
    expect(new Set(d.picks.map((p) => p.teamId)).size).toBe(TEAMS.length);
  });
  it('picks the player once, where it says', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const d = runDraft(seed, you);
      const mine = d.picks.filter((p) => p.you);
      expect(mine).toHaveLength(1);
      expect(mine[0].pick).toBe(d.yours);
      expect(mine[0].first).toBe('Test');
      expect(mine[0].pos).toBe('SG');
    }
  });
  it('is the same draft for the same seed', () => expect(runDraft('same', you)).toEqual(runDraft('same', you)));
  it('can land the player anywhere on the board', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 400; i++) seen.add(runDraft(`s${i}`, you).yours);
    expect(seen.size).toBe(TEAMS.length);
  });
  it('lets the weakest teams pick early', () => {
    const rank = new Map([...TEAMS].sort((a, b) => a.ovr - b.ovr).map((t, i) => [t.id, i]));
    let top = 0;
    let bottom = 0;
    const n = 200;
    for (let i = 0; i < n; i++) {
      const order = draftOrder(`o${i}`);
      top += rank.get(order[0].id)!;
      bottom += rank.get(order[order.length - 1].id)!;
    }
    expect(top / n).toBeLessThan(2);
    expect(bottom / n).toBeGreaterThan(TEAMS.length - 3);
  });
  it('names no prospect after a league player or twice', () => {
    const league = new Set(TEAMS.flatMap((t) => t.roster.map((p) => p.name)));
    for (const seed of ['a', 'b', 'c']) {
      const names = runDraft(seed, you).picks.map((p) => `${p.first} ${p.last}`);
      expect(new Set(names).size).toBe(names.length);
      for (const n of names) expect(league.has(n)).toBe(false);
    }
  });
  it('rates a higher pick as the better prospect with more minutes', () => {
    expect(prospectOvr(1)).toBeGreaterThan(prospectOvr(TEAMS.length));
    expect(rookieMinutes(1)).toBeGreaterThan(rookieMinutes(TEAMS.length));
    for (let p = 1; p <= TEAMS.length; p++) {
      expect(rookieMinutes(p)).toBeGreaterThanOrEqual(0.3);
      expect(rookieMinutes(p)).toBeLessThanOrEqual(0.55);
    }
  });
  it('writes ordinals', () => expect([1, 2, 3, 4, 11, 12].map(ordinal)).toEqual(['1ST', '2ND', '3RD', '4TH', '11TH', '12TH']));
});

describe('career builds', () => {
  it('an archetype moves the ratings it is about', () => {
    const plain = makeCareerPlayer('Test', 'Rookie', 'SF');
    for (const a of ARCHETYPES) {
      const built = makeCareerPlayer('Test', 'Rookie', 'SF', { archetype: a.id });
      const [best] = Object.entries(a.boost).sort((x, y) => y[1] - x[1]);
      const key = best[0] as keyof typeof plain.ratings;
      expect(built.ratings[key]).toBeGreaterThan(plain.ratings[key]);
      for (const v of Object.values(built.ratings)) {
        expect(v).toBeGreaterThanOrEqual(35);
        expect(v).toBeLessThanOrEqual(99);
      }
    }
  });
  it('keeps the old default build for saves made before the draft', () => {
    const p = makeCareerPlayer('Test', 'Rookie', 'PG');
    expect(p.number).toBe(1);
    expect(makeCareerPlayer('Test', 'Rookie', 'PG', {}).ratings).toEqual(p.ratings);
  });
  it('builds a better prospect around a higher overall', () => {
    expect(makeCareerPlayer('Test', 'Rookie', 'C', { ovr: 78 }).ratings.ovr).toBeGreaterThan(makeCareerPlayer('Test', 'Rookie', 'C', { ovr: 72 }).ratings.ovr);
  });
  it('finds a team colour that shows on a dark screen', () => {
    for (const t of TEAMS) {
      const c = teamAccent(t).replace('#', '');
      const max = Math.max(...[0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)));
      expect(max).toBeGreaterThan(120);
    }
  });
});

describe('the draft and money', () => {
  // The draft is a free show: it may only pick a team. Results and payouts belong to the platform.
  it('reaches no platform, round or save code', () => {
    const src = readFileSync(new URL('../src/career/draft.ts', import.meta.url), 'utf8');
    const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['../core/rng.ts', '../data/teams.ts']);
    expect(src).not.toMatch(/platform|sdk|stake|payout|Math\.random/i);
  });
  it('places no round from the draft screen', () => {
    const src = readFileSync(new URL('../src/ui/screens/career.ts', import.meta.url), 'utf8');
    const draft = src.slice(src.indexOf('function draftScreen('), src.indexOf('function cap('));
    expect(draft.length).toBeGreaterThan(500);
    expect(draft).not.toMatch(/placeRound|platform\.play|settleRound/);
  });
});
