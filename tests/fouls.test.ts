import { describe, expect, it } from 'vitest';
import { BODY_R, pathClearance, pathEnter, reachContact, reachLength, PICK_BUTTONS, ICON_BUTTONS } from '../src/match/match.ts';

// Handler at the origin facing +z (toward the defender, who is 1 m in front). His +x side is his right.
const handler = { x: 0, y: 0, z: 0 };
const def = { x: 0, y: 0, z: 1.0 };
const zero = () => 0;
const base = { def, defHeight: 2.0, handler, steal: 80, heat: 0, handlerSpeed: 0, disruption: 1, noise: zero };

describe('reach-in geometry', () => {
  it('path helpers', () => {
    expect(pathClearance({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }, { x: 0.2, y: 0, z: 0 })).toBeCloseTo(0.2);
    expect(pathEnter({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: 0 }, 0.3)).toBeCloseTo(0.35);
    expect(pathEnter({ x: 1, y: 0, z: 1 }, { x: 1, y: 0, z: -1 }, { x: 0, y: 0, z: 0 }, 0.3)).toBeNull();
    expect(reachLength(2)).toBeCloseTo(1.2);
  });

  it('a ball out in front on the near side is there to take', () => {
    const c = reachContact({ ...base, ball: { x: 0.3, y: 0.8, z: 0.35 } });
    expect(c.kind).toBe('ball');
    expect(c.clean).toBe(true);
  });

  it('reaching for a ball shielded behind the body goes through him: a foul', () => {
    expect(reachContact({ ...base, ball: { x: -0.15, y: 0.8, z: -0.3 } }).kind).toBe('body');
    expect(reachContact({ ...base, ball: { x: 0.05, y: 0.6, z: -0.2 } }).kind).toBe('body');
  });

  it('out of reach is a whiff', () => {
    const far = { x: 0, y: 0, z: 2.6 };
    expect(reachContact({ ...base, def: far, ball: { x: 0.3, y: 0.8, z: 0.35 } }).kind).toBe('miss');
  });

  it('aim error grows with reach heat, a quick handler and a poor thief', () => {
    const ball = { x: 0.3, y: 0.8, z: 0.35 };
    const off = (o: Partial<typeof base>) => {
      const c = reachContact({ ...base, ...o, ball, noise: () => 1 });
      return Math.hypot(c.hand.x - ball.x, c.hand.z - ball.z);
    };
    const calm = off({});
    expect(off({ heat: 2 })).toBeGreaterThan(calm * 1.8);
    expect(off({ handlerSpeed: 6 })).toBeGreaterThan(calm * 1.6);
    expect(off({ steal: 40 })).toBeGreaterThan(calm * 1.3);
    expect(off({ disruption: 3 })).toBeLessThan(calm);
  });

  it('spamming at random spots fouls far more than reaching when the ball is out front', () => {
    let s = 1;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
    const tally = (ballAt: () => { x: number; y: number; z: number }, heat: number) => {
      const t = { ball: 0, body: 0, miss: 0 };
      for (let i = 0; i < 2000; i++) t[reachContact({ ...base, heat, noise: gauss, ball: ballAt() }).kind]++;
      return t;
    };
    // Anywhere around him (dribbling either side, front or back), hacking repeatedly.
    const spam = tally(() => ({ x: (rand() < 0.5 ? -1 : 1) * 0.3, y: 0.3 + rand() * 0.6, z: rand() * 0.7 - 0.35 }), 1.5);
    // Picked moment: the ball out front on his near side.
    const timed = tally(() => ({ x: 0.3, y: 0.75, z: 0.3 }), 0);
    expect(timed.ball / 2000).toBeGreaterThan(0.6);
    expect(timed.body / 2000).toBeLessThan(0.1);
    expect(spam.body / 2000).toBeGreaterThan(0.35);
    expect(spam.ball / 2000).toBeLessThan(0.5);
  });
});

describe('screen selection', () => {
  it('uses the pass button in place of the screen button', () => {
    expect(PICK_BUTTONS).toEqual(['a', 'x', 'y', 'b']);
    expect(ICON_BUTTONS.length).toBe(PICK_BUTTONS.length);
  });
  it('body radius is inside the collision radius', () => {
    expect(BODY_R).toBeLessThan(0.42);
  });
});
