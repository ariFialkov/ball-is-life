import { describe, expect, it, vi } from 'vitest';
import ix from '../public/sfx/index.json';
import { audio } from '../src/engine/audio.ts';
import { hearing, LEVEL, SHOES } from '../src/engine/sfx.ts';
import { Countdown, Feet, squeaks } from '../src/match/courtSounds.ts';
import { soundOf } from '../src/ui/uiSound.ts';
import sources from '../tools/sfx/sources.json';

/** Runs a clock down and collects what beeps, and when. */
function run(game: number, shot: number, o: { shotUpAt?: number; seconds?: number; fps?: number } = {}) {
  const c = new Countdown();
  const out: string[] = [];
  const dt = 1 / (o.fps ?? 60);
  for (let t = 0; t < (o.seconds ?? 8); t += dt) {
    game = Math.max(0, game - dt);
    shot -= dt;
    const b = c.tick(game, shot, game > 0, o.shotUpAt !== undefined && t >= o.shotUpAt);
    if (b) out.push(`${b.clock}${b.left}`);
  }
  return out;
}

describe('the last three seconds', () => {
  it('beeps once each at 3, 2 and 1 on the game clock', () => {
    expect(run(5, 20)).toEqual(['game3', 'game2', 'game1']);
    expect(run(5, 20, { fps: 30 })).toEqual(['game3', 'game2', 'game1']);
  });
  it('beeps on the shot clock when that is the one running out', () => {
    expect(run(60, 5, { seconds: 5 })).toEqual(['shot3', 'shot2', 'shot1']);
  });
  it('counts only the clock that ends first when both are low', () => {
    expect(run(5, 5.4)).toEqual(['game3', 'game2', 'game1']);
    expect(run(60, 4, { seconds: 4 })).toHaveLength(3);
  });
  it('stops for the shot clock once a shot is up, but not for the game clock', () => {
    expect(run(60, 5, { shotUpAt: 2.5, seconds: 5 })).toEqual(['shot3']);
    expect(run(5, 20, { shotUpAt: 2.5 })).toEqual(['game3', 'game2', 'game1']);
  });
  it('is silent when a clock is stopped or set to a low number', () => {
    const c = new Countdown();
    expect(c.tick(24, 24, true, false)).toBeNull();
    expect(c.tick(2.9, 24, true, false)).toBeNull();
    expect(c.tick(2.9, 24, false, false)).toBeNull();
  });
});

describe('shoes', () => {
  const man = (o: object) => ({ airHeight: 0, footfall: false, skid: 0, ...o }) as never;
  it('steps when a foot comes down, lands from a jump, and never touches the game', () => {
    const heard: string[] = [];
    vi.spyOn(audio, 'court').mockImplementation((n) => void heard.push(n));
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const f = new Feet();
    f.update(man({ footfall: true, grip: 0, state: 'run' }), { x: 0, z: 0 }, 5, 1 / 60);
    f.update(man({}), { x: 0, z: 0 }, 5, 1 / 60);
    f.update(man({ footfall: true }), { x: 0, z: 0 }, 0.3, 1 / 60);
    f.update(man({ airHeight: 0.6 }), { x: 0, z: 0 }, 1, 1 / 60);
    f.update(man({}), { x: 0, z: 0 }, 1, 1 / 60);
    expect(heard).toEqual(['step', 'land']);
    vi.restoreAllMocks();
  });
});

describe('squeaks', () => {
  const man = (o: object) => ({ skid: 0, footfall: true, grip: 0, state: 'run', ...o });
  const often = (o: object, speed = 4) => {
    let n = 0;
    for (let i = 0; i < 100; i++) if (squeaks(man(o), speed, () => i / 100)) n++;
    return n;
  };
  it('come from hard cuts most, then braking and turning, then slides, and rarely from running straight', () => {
    expect(often({ skid: 0.8 })).toBeGreaterThan(60);
    expect(often({ grip: 14 })).toBeGreaterThan(20);
    expect(often({ state: 'defense' }, 1.5)).toBeGreaterThan(often({}) + 4);
    expect(often({})).toBeLessThan(5);
    expect(often({ footfall: false, grip: 14 })).toBe(0);
    expect(often({ grip: 14 }, 0.2)).toBe(0);
  });
  it('have the same number of takes for every pair of shoes', () => {
    expect(ix.sounds.squeak.length % SHOES).toBe(0);
    expect(ix.sounds.squeak.length / SHOES).toBeGreaterThanOrEqual(4);
  });
});

describe('the sound file', () => {
  it('has every sound the game can ask for, none overlapping', () => {
    expect(Object.keys(ix.sounds).sort()).toEqual(Object.keys(LEVEL).sort());
    let end = ix.tick;
    for (const takes of Object.values(ix.sounds) as number[][][])
      for (const [at, dur] of takes) {
        expect(at).toBeGreaterThan(end + 0.04);
        end = at + dur;
      }
  });
  it('has several takes of everything that repeats', () => {
    for (const k of ['bounce', 'step', 'squeak', 'catch', 'rim', 'swish', 'pass', 'slap']) expect((ix.sounds as Record<string, unknown[]>)[k].length).toBeGreaterThanOrEqual(5);
  });
  it('is made of public-domain recordings only', () => {
    for (const s of Object.values(sources)) expect(s.licence).toBe('CC0-1.0');
  });
});

describe('where a sound is heard', () => {
  const ear = { x: 0, y: 4, z: 14, rx: 1, rz: 0 };
  it('is louder near the camera and to the side it happens on', () => {
    expect(hearing(ear, { x: 0, z: 6 }).gain).toBeGreaterThan(hearing(ear, { x: 0, z: -7 }).gain);
    expect(hearing(ear, { x: 8, z: 0 }).pan).toBeGreaterThan(0.2);
    expect(hearing(ear, { x: -8, z: 0 }).pan).toBeLessThan(-0.2);
    expect(hearing({ ...ear, z: 60 }, { x: 0, z: 0 }).gain).toBeGreaterThanOrEqual(0.4);
  });
});

describe('menu sounds', () => {
  const el = (cls: string, attrs: Record<string, string> = {}, inside = '') => ({
    matches: (s: string) => s.split(', ').some((x) => (x.startsWith('.') ? cls.split(' ').includes(x.slice(1)) : x === `[${Object.keys(attrs)[0]}]`)),
    closest: (s: string) => s.split(', ').some((x) => `${cls} ${inside}`.split(' ').includes(x.slice(1))),
    getAttribute: (n: string) => attrs[n] ?? null,
  });
  it('gives each kind of control its own', () => {
    expect(soundOf(el('btn'))).toBe('select');
    expect(soundOf(el('btn primary'))).toBe('confirm');
    expect(soundOf(el('mode'))).toBe('confirm');
    expect(soundOf(el('btn back', { 'data-nav-back': '' }))).toBe('back');
    expect(soundOf(el('btn small', {}, 'toggle'))).toBe('toggle');
    expect(soundOf(el('mu-crest'))).toBeNull();
    expect(soundOf(el('pass-icon'))).toBeNull();
    expect(soundOf(el('btn', { 'data-sfx': 'pick' }))).toBe('pick');
  });
});
