import { describe, expect, it } from 'vitest';
import { FanStates, besideFrame } from '../src/engine/crowdAnim.ts';
import { CROWD_FRAMES, F_CHEER, F_LIVELY, F_RISE } from '../src/engine/crowdLayout.ts';

function crowd(n = 400) {
  const rnd = new Float32Array(n);
  const keen = new Uint8Array(n);
  const side = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    rnd[i] = (i * 0.6180339887) % 1;
    keen[i] = i % 3 === 0 ? 1 : 0;
    side[i] = i % 8 === 0 ? 1 : 0;
  }
  return { states: new FanStates({ rnd, keen, side }), side };
}

const run = (s: FanStates, seconds: number, home: number, away: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    s.step(1 / 60, home, away);
    each?.();
  }
};

describe('crowd animation', () => {
  it('rests when nothing is happening', () => {
    const { states } = crowd();
    run(states, 3, 0.15, 0.15);
    expect(states.census()).toEqual([states.count, 0, 0]);
    expect(states.frame.every((f) => f === 0)).toBe(true);
  });

  it('gets everyone on a side to their feet for a dunk, and only that side', () => {
    const { states, side } = crowd();
    run(states, 3, 1, 0.15);
    const home = side.reduce((n, s) => n + (s ? 0 : 1), 0);
    expect(states.census()).toEqual([states.count - home, 0, home]);
    states.frame.forEach((f, i) => (side[i] ? expect(f).toBe(0) : expect(f).toBeGreaterThanOrEqual(F_CHEER)));
  });

  it('claps for a basket without standing, the keen ones last', () => {
    const { states } = crowd();
    run(states, 3, 0.6, 0.6);
    const [rest, lively, standing] = states.census();
    expect(standing).toBe(0);
    expect(lively).toBeGreaterThan(states.count * 0.4);
    expect(rest).toBeGreaterThan(0);
  });

  it('never skips: the next picture is always the one beside it', () => {
    const { states } = crowd(300);
    const prev = new Float32Array(states.count);
    const seen = new Set<number>();
    const check = () => {
      states.frame.forEach((f, i) => {
        seen.add(f);
        if (f !== prev[i]) expect(besideFrame(prev[i])).toContain(f);
      });
      prev.set(states.frame);
    };
    for (const [secs, home, away] of [[1, 0.15, 0.15], [2, 0.6, 0.6], [3, 1, 0.75], [2, 0.6, 1], [4, 0.5, 0.15], [1, 1, 1], [6, 0.15, 0.15]]) run(states, secs, home, away, check);
    expect(states.census()).toEqual([states.count, 0, 0]);
    // Every picture baked is one that is used.
    expect(seen.size).toBe(CROWD_FRAMES);
  });

  it('gets up through the rise and sits down through it backwards', () => {
    const states = new FanStates({ rnd: new Float32Array([0.37]), keen: new Uint8Array(1), side: new Uint8Array(1) });
    const rise = Array.from({ length: F_CHEER - F_RISE }, (_, i) => F_RISE + i);
    const seen: number[] = [];
    const note = () => {
      const f = states.frame[0];
      if (rise.includes(f) && seen[seen.length - 1] !== f) seen.push(f);
    };
    run(states, 2, 1, 1, note);
    expect(seen).toEqual(rise);
    seen.length = 0;
    run(states, 6, 0.15, 0.15, note);
    expect(seen).toEqual([...rise].reverse());
    expect(states.frame[0]).toBe(0);
  });

  it('rises as a ripple, not all at once', () => {
    const { states } = crowd(600);
    const starts = new Map<number, number>();
    let t = 0;
    run(states, 1.5, 1, 1, () => {
      t += 1 / 60;
      states.frame.forEach((f, i) => {
        if (f >= F_LIVELY && !starts.has(i)) starts.set(i, t);
      });
    });
    const times = [...starts.values()];
    expect(times.length).toBe(states.count);
    expect(Math.max(...times) - Math.min(...times)).toBeGreaterThan(0.3);
  });
});
