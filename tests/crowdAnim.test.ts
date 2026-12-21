import { describe, expect, it } from 'vitest';
import { FanStates, LIVELY, REST, STANDING } from '../src/engine/crowdAnim.ts';
import { CROWD } from '../src/engine/crowdLayout.ts';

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

describe('crowd animation states', () => {
  it('rests when nothing is happening', () => {
    const { states } = crowd();
    run(states, 3, 0.15, 0.15);
    expect(states.census()).toEqual([states.count, 0, 0]);
    for (let i = 0; i < states.count; i++) expect([states.anim[i * 3], states.anim[i * 3 + 1], states.anim[i * 3 + 2]]).toEqual([0, 0, 0]);
  });

  it('gets everyone on a side to their feet for a dunk, and only that side', () => {
    const { states, side } = crowd();
    run(states, 3, 1, 0.15);
    const home = side.reduce((n, s) => n + (s ? 0 : 1), 0);
    expect(states.census()).toEqual([states.count - home, 0, home]);
    for (let i = 0; i < states.count; i++) {
      const code = states.anim[i * 3];
      if (side[i]) expect(code).toBe(0);
      else {
        // (On its feet and cheering: not still getting up.)
        expect(code).toBeGreaterThanOrEqual(CROWD.SIT_FRAMES);
        expect(code).toBeLessThan(CROWD.SIT_FRAMES + CROWD.STAND_FRAMES);
      }
    }
  });

  it('claps for a basket without standing, the keen ones last', () => {
    const { states } = crowd();
    run(states, 3, 0.6, 0.6);
    const [rest, lively, standing] = states.census();
    expect(standing).toBe(0);
    expect(lively).toBeGreaterThan(states.count * 0.4);
    expect(rest).toBeGreaterThan(0);
  });

  it('never jumps: a fan changes picture only by blending from the one it shows', () => {
    const { states } = crowd(200);
    const n = states.count;
    const prev = new Float32Array(n * 3);
    let moods: [number, number] = [0.15, 0.15];
    const check = () => {
      for (let i = 0; i < n; i++) {
        const [a, b, w] = [states.anim[i * 3], states.anim[i * 3 + 1], states.anim[i * 3 + 2]];
        expect(w).toBeGreaterThanOrEqual(0);
        expect(w).toBeLessThanOrEqual(1);
        expect(a).toBeLessThan(CROWD.SIT_FRAMES + CROWD.STAND_FRAMES + CROWD.RISE_FRAMES);
        expect(b).toBeLessThan(CROWD.SIT_FRAMES + CROWD.STAND_FRAMES + CROWD.RISE_FRAMES);
        const [pa, pb, pw] = [prev[i * 3], prev[i * 3 + 1], prev[i * 3 + 2]];
        // What is on show is somewhere along the way from the first picture to the second. From one
        // step to the next it moves a little further along that way, or on into the next stretch
        // (the old second picture is the new first), or sets off from the picture it was showing.
        if (a === pa && b === pb) expect(Math.abs(w - pw)).toBeLessThan(0.25);
        else if (a === pa && pw < 0.05) expect(w).toBeLessThan(0.25);
        else {
          expect(a).toBe(pb);
          expect(1 - pw + w).toBeLessThan(0.3);
        }
      }
      prev.set(states.anim);
    };
    run(states, 1, ...moods, check);
    moods = [1, 0.6];
    run(states, 3, ...moods, check);
    moods = [0.5, 0.15];
    run(states, 4, ...moods, check);
    moods = [0.15, 0.15];
    run(states, 5, ...moods, check);
    expect(states.census()).toEqual([n, 0, 0]);
  });

  it('rises as a ripple, not all at once', () => {
    const { states } = crowd(600);
    const starts: number[] = [];
    let t = 0;
    const seen = new Set<number>();
    run(states, 1.5, 1, 1, () => {
      t += 1 / 60;
      for (let i = 0; i < states.count; i++) {
        if (!seen.has(i) && states.anim[i * 3 + 1] >= CROWD.SIT_FRAMES) {
          seen.add(i);
          starts.push(t);
        }
      }
    });
    expect(seen.size).toBe(states.count);
    expect(Math.max(...starts) - Math.min(...starts)).toBeGreaterThan(0.3);
    expect(Math.max(...starts)).toBeLessThan(0.6);
  });

  it('exports the states the shader counts by', () => {
    expect([REST, LIVELY, STANDING]).toEqual([0, 1, 2]);
  });
});

describe('getting up and sitting down', () => {
  it('goes by way of the getting-up frames, forwards then backwards', () => {
    const rnd = new Float32Array([0.37]);
    const states = new FanStates({ rnd, keen: new Uint8Array(1), side: new Uint8Array(1) });
    const first = CROWD.SIT_FRAMES + CROWD.STAND_FRAMES;
    const seen: number[] = [];
    const note = () => {
      const b = states.anim[1];
      if (b >= first && seen[seen.length - 1] !== b) seen.push(b);
    };
    run(states, 2, 1, 1, note);
    expect(seen).toEqual(Array.from({ length: CROWD.RISE_FRAMES }, (_, i) => first + i));
    seen.length = 0;
    run(states, 6, 0.15, 0.15, note);
    expect(seen).toEqual(Array.from({ length: CROWD.RISE_FRAMES }, (_, i) => first + CROWD.RISE_FRAMES - 1 - i));
    expect(states.census()).toEqual([1, 0, 0]);
  });
});
