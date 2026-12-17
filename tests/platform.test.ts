import { describe, expect, it } from 'vitest';
import { contestChance, lineFor, lineForPick, linesFromPresets, matchupChance, prizeFor } from '../src/platform/lines.ts';
import { contestPlacement, scriptForResult } from '../src/core/script.ts';

// The presets the Pick One engine publishes on the testing environment.
const PRESETS = { coin: { n: 2, rtp: 0.95 }, three: { n: 3, rtp: 0.95 }, five: { n: 5, rtp: 0.95 }, weighted: { weights: [5, 3, 2], rtp: 0.95 } };

describe('Pick One lines', () => {
  const lines = linesFromPresets(PRESETS);
  it('one line per distinct chance, most likely first', () => {
    expect(lines.map((l) => [l.preset, l.choice, +l.p.toFixed(4)])).toEqual([
      ['coin', 'option1', 0.5],
      ['three', 'option1', 0.3333],
      ['weighted', 'option2', 0.3],
      ['five', 'option1', 0.2],
    ]);
  });
  it('odds are rtp / chance', () => {
    for (const l of lines) expect(l.p * l.odds).toBeCloseTo(0.95, 9);
  });
  it('a hit pays the stake times the odds, rounded like the platform', () => {
    expect(prizeFor(200, 0.95 / 0.3)).toBe(633);
    expect(prizeFor(100, 0.95 / 0.3)).toBe(317);
    expect(prizeFor(100, 4.75)).toBe(475);
    expect(prizeFor(200, 1.9)).toBe(380);
  });
  it('picks the closest line to the matchup', () => {
    expect(lineFor(lines, matchupChance(90, 90))?.odds).toBeCloseTo(1.9);
    expect(lineFor(lines, matchupChance(85, 90))?.odds).toBeCloseTo(2.85);
    expect(lineFor(lines, matchupChance(80, 90))?.odds).toBeCloseTo(0.95 / 0.3);
    expect(lineFor(lines, matchupChance(76, 90))?.odds).toBeCloseTo(4.75);
    // A favourite still gets the shortest line on offer.
    expect(lineFor(lines, matchupChance(95, 70))?.odds).toBeCloseTo(1.9);
  });
  it('contest lines follow the field', () => {
    expect(contestChance(80, [80, 80, 80])).toBeCloseTo(0.25);
    expect(contestChance(95, [80, 80, 80])).toBeGreaterThan(contestChance(70, [80, 80, 80]));
  });
  it('ignores presets it cannot price', () => {
    expect(linesFromPresets({ bad: { n: 9, rtp: 0.95 }, worse: { weights: [1, -1], rtp: 0.9 }, none: { n: 2 } })).toEqual([]);
    expect(linesFromPresets(undefined)).toEqual([]);
  });
});

describe('playing out a round', () => {
  it('the script lands on the round result, the same way every time', () => {
    for (let i = 0; i < 200; i++) {
      const hit = i % 2 === 0;
      const a = scriptForResult(hit, i % 15, `round-${i}`);
      expect(a.userWins).toBe(hit);
      expect(a.margin).toBeGreaterThanOrEqual(1);
      expect(Math.sign(a.checkpoints[a.checkpoints.length - 1])).toBe(hit ? 1 : -1);
      expect(scriptForResult(hit, i % 15, `round-${i}`)).toEqual(a);
    }
  });
  it('contest standings: the title on a hit, never on a miss', () => {
    for (let i = 0; i < 200; i++) {
      const won = contestPlacement(true, `c${i}`);
      expect(won.place).toBe(1);
      expect(won.botsAbove.filter(Boolean)).toHaveLength(0);
      const lost = contestPlacement(false, `c${i}`);
      expect(lost.place).toBeGreaterThanOrEqual(2);
      expect(lost.place).toBeLessThanOrEqual(4);
      expect(lost.botsAbove.filter(Boolean)).toHaveLength(lost.place - 1);
    }
  });
});

describe('the line a draft pick plays on', () => {
  const lines = linesFromPresets(PRESETS);
  const at = (pick: number) => lineForPick(lines, pick, 12)!;
  it('gives the first pick the longest odds and the last pick the shortest', () => {
    expect([at(1).preset, at(1).choice]).toEqual(['five', 'option1']);
    expect([at(12).preset, at(12).choice]).toEqual(['coin', 'option1']);
  });
  it('spreads twelve picks evenly over the four lines', () => {
    const odds = Array.from({ length: 12 }, (_, i) => +at(i + 1).odds.toFixed(2));
    expect(odds).toEqual([4.75, 4.75, 4.75, 3.17, 3.17, 3.17, 2.85, 2.85, 2.85, 1.9, 1.9, 1.9]);
  });
  it('never pays less for an earlier pick', () => {
    for (let p = 1; p < 12; p++) expect(at(p).odds).toBeGreaterThanOrEqual(at(p + 1).odds);
  });
  it('only ever returns a line the session offers', () => {
    for (let p = -3; p <= 20; p++) expect(lines).toContain(lineForPick(lines, p, 12));
    expect(lineForPick([], 1, 12)).toBeNull();
    expect(lineForPick(lines.slice(0, 1), 1, 12)).toBe(lines[0]);
  });
});
