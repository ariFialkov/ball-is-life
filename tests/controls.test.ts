import { describe, expect, it } from 'vitest';
import { isStickDown } from '../src/engine/input.ts';
import { fakeBiteChance, FAKE_WINDOW, SHOT_IDEAL, ICON_BUTTONS, ICON_PASS_DELAY } from '../src/match/match.ts';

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
