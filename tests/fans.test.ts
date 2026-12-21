import { describe, expect, it } from 'vitest';
import type { Match, MatchEvent } from '../src/match/match.ts';
import { Fans } from '../src/match/fans.ts';

/** Just enough of a match for the crowd to watch: team 0 at home, attacking +x. */
function setup(rnd = () => 0) {
  const ath = (team: 0 | 1, x: number, z = 0) => ({ team, onCourt: true, pos: { x, z }, vel: { x: 0, z: 0 }, stats: { pts: 0 }, streak: { state: null } });
  const m = {
    opts: { homeIndex: 0, teams: [{ id: 'cap' }, { id: 'bay' }] },
    phase: 'live', possession: 0 as 0 | 1, period: 1, clock: 90, shotClock: 20, scores: [0, 0], paused: false, fastForwarding: false, frontcourt: false,
    ft: null as unknown, holder: null as unknown, ball: { pos: { x: 0, z: 0 }, shot: null as unknown },
    athletes: [ath(0, 0), ath(1, 3)],
    attackDir: (t: 0 | 1) => (t === 0 ? 1 : -1),
    arena: { crowd: { cheer() {} } },
  };
  const f = new Fans(m as unknown as Match, false, rnd);
  const said: string[] = [];
  let chanting: string | null = null;
  Object.defineProperty(f.noise, 'chanting', { get: () => chanting });
  Object.assign(f.noise, {
    has: () => true,
    react: (w: string) => said.push(w),
    chant: (w: string) => { chanting = w; },
    hush: () => { chanting = null; },
  });
  const run = (secs: number, events: Partial<MatchEvent>[] = []) => {
    f.update(1 / 60, events as MatchEvent[]);
    for (let t = 0; t < secs; t += 1 / 60) f.update(1 / 60, []);
  };
  const at = (x: number, team: 0 | 1 = 0, guard = 4) => {
    m.possession = team;
    m.ball.pos.x = x;
    m.holder = m.athletes[team];
    m.athletes[team].pos.x = x;
    m.athletes[1 - team].pos.x = x + guard;
  };
  return { m, f, said, run, at, chant: () => chanting };
}
const score = (team: 0 | 1, points = 2, text = 'SWISH') => ({ type: 'score', team, points, text }) as Partial<MatchEvent>;

describe('the crowd', () => {
  it('heats up as the ball gets nearer the basket', () => {
    const { f, run, at } = setup(() => 1);
    const heat = [-6, 2, 6, 11].map((x) => (at(x), run(4), f.heat));
    for (let i = 1; i < heat.length; i++) expect(heat[i]).toBeGreaterThan(heat[i - 1] + (i === 1 ? 0 : 0.02));
    expect(heat[0]).toBeLessThan(0.3);
    expect(heat[3]).toBeGreaterThan(0.5);
  });

  it('roars for the home team and groans for the other one', () => {
    const { said, run } = setup(() => 1);
    run(1, [score(0)]);
    run(1, [score(0, 2, 'SLAMS IT HOME')]);
    run(1, [score(1)]);
    run(1, [{ type: 'miss', team: 0, text: '' }]);
    expect(said).toEqual(['cheer', 'cheer-big', 'aww', 'cheer-small', 'aww']);
  });

  it('boos a foul on its own team, and a long wait', () => {
    const { said, run, at, m } = setup(() => 1);
    run(1, [{ type: 'foul', team: 0, text: '' }]);
    expect(said).toEqual(['boo']);
    at(2, 1);
    m.shotClock = 5;
    run(16);
    expect(said).toEqual(['boo', 'boo']);
    run(10); // (once is enough)
    expect(said.length).toBe(2);
  });

  it('chants DE-FENSE when the visitors are set up, and stops for the shot', () => {
    const { run, at, m, chant } = setup();
    run(10);
    at(-6, 1);
    m.frontcourt = true;
    m.shotClock = 15;
    run(1);
    expect(chant()).toBe('defense');
    m.ball.shot = {};
    run(0.1);
    expect(chant()).toBe(null);
  });

  it('chants M-V-P for its own star at the line, and for nobody else', () => {
    const { run, m, chant } = setup(() => 1);
    run(10);
    m.phase = 'freethrow';
    const ft = (team: 0 | 1, pts: number) => {
      m.athletes[team].stats.pts = pts;
      m.ft = { team, shooter: m.athletes[team], stage: 'ready' };
    };
    ft(1, 30);
    run(1);
    expect(chant()).toBe(null);
    ft(0, 4);
    run(1);
    expect(chant()).toBe(null);
    m.athletes[0].stats.pts = 14;
    run(1);
    expect(chant()).toBe('mvp');
  });

  it('hushes for its own shooter and howls at the other one', () => {
    const { run, m, f } = setup(() => 1);
    m.phase = 'freethrow';
    m.ft = { team: 0, shooter: m.athletes[0], stage: 'ready' };
    run(6);
    expect(f.heat).toBeLessThan(0.12);
    m.ft = { team: 1, shooter: m.athletes[1], stage: 'ready' };
    run(4);
    expect(f.heat).toBeGreaterThan(0.7);
  });

  it('sings AIR-BALL at a visitor who misses everything', () => {
    const { run, chant } = setup();
    run(10);
    run(0.1, [{ type: 'miss', team: 1, text: '', air: true }]);
    expect(chant()).toBe('airball');
  });

  it("sings for its team after a run of points", () => {
    const { run, chant } = setup();
    run(22, [score(0, 3)]);
    expect(chant()).toBe(null);
    run(0.1, [score(0, 3)]);
    expect(chant()).toBe('go-cap');
  });
});
