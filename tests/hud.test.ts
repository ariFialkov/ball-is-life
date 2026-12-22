import { describe, expect, it } from 'vitest';
import { periodName, statCells } from '../src/match/hud.ts';

describe('the score bug', () => {
  it('names the quarters, then overtime', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(periodName)).toEqual(['1ST', '2ND', '3RD', '4TH', 'OT', 'OT2', 'OT3']);
  });
});

describe('a lower third', () => {
  it('sets each figure apart from its label', () => {
    expect(statCells('21 PTS · 8/12 FG · 3/5 3PT · 4 AST')).toEqual([
      { value: '21', label: 'PTS' },
      { value: '8/12', label: 'FG' },
      { value: '3/5', label: '3PT' },
      { value: '4', label: 'AST' },
    ]);
  });
  it('leaves words alone, and a score that is all there is', () => {
    expect(statCells('8/9 FG · 5 STRAIGHT · SHOOTING UP')).toEqual([
      { value: '8/9', label: 'FG' },
      { value: '5', label: 'STRAIGHT' },
      { value: '', label: 'SHOOTING UP' },
    ]);
    expect(statCells('NEON CITY VOLTAGE · 81-89')).toEqual([
      { value: '', label: 'NEON CITY VOLTAGE' },
      { value: '', label: '81-89' },
    ]);
  });
});
