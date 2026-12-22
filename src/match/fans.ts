/**
 * What the crowd makes of the match: how worked up the building is from moment to moment, what it
 * shouts when something happens, and when it takes up a chant. It is the home team's crowd (with a
 * few visitors in it). The sound itself is engine/crowdNoise.ts.
 *
 * The heat follows the ball: a murmur while it is walked up the floor, rising as it gets nearer the
 * basket, with room to shoot, on the break, as the shot clock runs down and in a close finish; it
 * climbs quickly and lets go slowly. A shot in the air is a held breath. Then, for the home crowd:
 * a roar or a groan, by what went in or did not and what it meant.
 */
import { CrowdNoise } from '../engine/crowdNoise.ts';
import { RIM_X } from '../engine/constants.ts';
import type { Athlete, Match, MatchEvent } from './match.ts';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export class Fans {
  readonly noise: CrowdNoise;
  /** How worked up the building is, 0..1. */
  heat = 0.15;
  /** On top of that, what the last big moment left behind (it wears off). */
  private buzz = 0;
  private t = 0;
  private home: 0 | 1;
  private lastPossession = -1;
  /** This time down the floor: how long it has gone on, whether they chant this time, and whether they have booed the wait. */
  private held = 0;
  private wantDefense = false;
  private booedWait = false;
  private lastChant = -99;
  private lastBlock = -99;
  /** Points in a row by the home team. */
  private run = 0;
  private wasLive = false;
  private ftSung: Athlete | null = null;
  /** What they have chanted (for tests), newest last. */
  readonly log: string[] = [];

  constructor(private match: Match, enabled: boolean, private rnd: () => number = Math.random) {
    this.home = match.opts.homeIndex;
    this.noise = new CrowdNoise(enabled, [this.ourChant]);
  }

  private get ourChant(): string {
    return `go-${this.match.opts.teams[this.home].id}`;
  }

  /** `speaking`: 0..1, how much of the air the commentary has right now. */
  update(dt: number, events: MatchEvent[], speaking = 0) {
    const m = this.match;
    if (m.fastForwarding) {
      this.noise.level(0.25);
      this.noise.hush(0.2);
      return;
    }
    this.noise.level(m.paused ? 0.3 : 1);
    if (!m.paused) {
      this.t += dt;
      // (A simulated stretch hands over a pile of events at once: too late to shout about them.)
      if (events.filter((e) => e.type !== 'call').length <= 12) for (const e of events) this.react(e);
      this.follow(dt);
      const target = Math.max(this.danger(), this.buzz);
      const k = target > this.heat ? 1.9 : 0.55;
      this.heat += (target - this.heat) * (1 - Math.exp(-dt * k));
      this.buzz = Math.max(0, this.buzz - dt * 0.16);
    }
    this.noise.update(dt, this.heat, speaking);
  }

  destroy() {
    this.noise.stop();
  }

  /** How tight it is at the end: 0 for most of a game, 1 in the last seconds of a close one. */
  private get drama(): number {
    const m = this.match;
    if (m.period < 4 || Math.abs(m.scores[0] - m.scores[1]) > 7) return 0;
    return clamp01(1 - m.clock / 75) * (1 - Math.abs(m.scores[0] - m.scores[1]) / 12);
  }

  /** How dangerous it looks right now, 0..1. */
  private danger(): number {
    const m = this.match;
    const late = this.drama * 0.25;
    if (m.phase === 'freethrow' && m.ft) {
      // Quiet for our shooter; everything they have got for the other one.
      return m.ft.team === this.home ? (m.ft.stage === 'walk' ? 0.25 : 0.08) : m.ft.stage === 'walk' ? 0.35 : 0.8;
    }
    if (m.phase !== 'live') return 0.14 + late;
    if (m.ball.shot) return 0.62 + late;
    const team = m.possession;
    const rim = m.attackDir(team) * RIM_X;
    const ball = m.ball.pos;
    const d = Math.hypot(ball.x - rim, ball.z);
    const near = clamp01(1 - (d - 1.5) / 9.5);
    let x = 0.2 + 0.42 * near ** 1.2;
    const h = m.holder;
    if (h && d < 9) {
      // Nobody near him: they can see it coming.
      let guard = 9;
      for (const o of m.athletes) if (o.onCourt && o.team !== team) guard = Math.min(guard, Math.hypot(o.pos.x - h.pos.x, o.pos.z - h.pos.z));
      x += 0.16 * clamp01((guard - 1.4) / 2);
    }
    if (h) {
      // On the break: going hard at the basket with few of them back.
      const pace = h.vel.x * m.attackDir(team);
      let back = 0;
      for (const o of m.athletes) if (o.onCourt && o.team !== team && (rim - o.pos.x) * m.attackDir(team) < (rim - h.pos.x) * m.attackDir(team)) back++;
      if (pace > 3.2 && back <= 2 && d < 20) x += 0.26 - 0.08 * back;
    }
    if (m.shotClock < 7) x += 0.2 * (1 - m.shotClock / 7);
    // The visitors' chances worry them more than they excite them.
    if (team !== this.home) x = x * 0.85 + 0.04;
    return clamp01(x + late);
  }

  /** The things that build up: the chants, and running out of patience. */
  private follow(dt: number) {
    const m = this.match;
    const n = this.noise;
    const live = m.phase === 'live';
    if (m.possession !== this.lastPossession || (live && !this.wasLive)) {
      if (m.possession !== this.lastPossession) {
        this.held = 0;
        this.booedWait = false;
      }
      this.lastPossession = m.possession;
      const close = Math.abs(m.scores[0] - m.scores[1]) <= 8;
      this.wantDefense = m.possession !== this.home && this.rnd() < 0.26 + (m.period >= 4 ? 0.2 : 0) + (close ? 0.12 : 0) + this.drama * 0.4;
    }
    if (live) this.held += dt;
    this.wasLive = live;

    // DE-FENSE: the visitors are set up in front of our basket.
    if (n.chanting === 'defense' && (m.possession === this.home || !live || m.ball.shot)) n.hush(0.7);
    if (this.wantDefense && live && m.possession !== this.home && !m.ball.shot && m.frontcourt && m.shotClock < 20 && m.shotClock > 6 && this.free(9)) {
      this.wantDefense = false;
      this.sing('defense', 6, 0.74 + 0.2 * this.drama);
    }
    // LET'S GO ...: it gives way once we are near enough to score.
    if (n.chanting === this.ourChant && (m.possession !== this.home ? live : live && Math.abs(m.ball.pos.x - m.attackDir(this.home) * RIM_X) < 6)) n.hush(1.2);

    // M-V-P: our best man is at the line.
    if (m.phase === 'freethrow' && m.ft && m.ft.team === this.home) {
      const s = m.ft.shooter;
      if (this.ftSung !== s && m.ft.stage !== 'flight' && this.isStar(s) && this.free(6)) {
        this.ftSung = s;
        this.sing('mvp', 5, 0.68);
      }
      if (n.chanting === 'mvp' && m.ft.stage === 'flight') n.hush(0.5);
    } else this.ftSung = null;

    // Waiting for something to happen: the visitors killing the clock, or the same from our own.
    if (live && !this.booedWait && !m.ball.shot && m.holder) {
      const theirs = m.possession !== this.home;
      const ahead = (m.scores[this.home === 0 ? 1 : 0] - m.scores[this.home]) > 0;
      const standing = Math.hypot(m.holder.vel.x, m.holder.vel.z) < 1.6;
      const far = Math.hypot(m.ball.pos.x - m.attackDir(m.possession) * RIM_X, m.ball.pos.z) > 7;
      if (far && standing && this.held > (theirs && ahead && this.drama > 0.2 ? 7 : 14) && m.shotClock > 2) {
        this.booedWait = true;
        n.react('boo', theirs ? 0.5 : 0.32);
      }
    }
    // While they sing or roar, the people you can see clap along.
    if (n.chanting) m.arena.crowd.cheer(0.62, 'home');
  }

  /** Whether they have had a rest from chanting. */
  private free(seconds: number): boolean {
    return !this.noise.chanting && this.t - this.lastChant > seconds;
  }

  private sing(name: string, rounds: number, gain: number, wait = 0) {
    if (!this.noise.has(name)) return;
    this.noise.chant(name, rounds, gain, wait);
    this.lastChant = this.t;
    this.log.push(name);
  }

  /** The one they chant M-V-P for: on fire, or carrying the team. */
  private isStar(a: Athlete): boolean {
    if (a.team !== this.home) return false;
    if (a.streak.state === 'hot') return true;
    const ours = this.match.athletes.filter((x) => x.team === this.home);
    return a.stats.pts >= 10 && ours.every((x) => x === a || x.stats.pts < a.stats.pts);
  }

  private react(e: MatchEvent) {
    const m = this.match;
    const n = this.noise;
    const ours = e.team === this.home;
    const big = this.drama;
    const lift = (x: number) => (this.buzz = Math.max(this.buzz, x));
    switch (e.type) {
      case 'score': {
        const ft = e.text.includes('FREE THROW');
        const slam = /SLAM/.test(e.text);
        if (ours) {
          this.run += e.points ?? 0;
          if (ft) {
            n.react('applause', 0.4 + 0.4 * big);
            lift(0.35);
            break;
          }
          n.hush(0.4);
          if (slam || big > 0.55) n.react('cheer-big', 0.95);
          else n.react('cheer', (e.points === 3 ? 0.85 : 0.66) + 0.2 * big);
          lift(slam ? 0.95 : e.points === 3 ? 0.8 : 0.62);
          // And then, some of the time, a song about it.
          const hot = e.athlete && this.isStar(e.athlete) && e.athlete.streak.state === 'hot';
          if (hot && this.free(20) && this.rnd() < 0.55) this.sing('mvp', 3, 0.62, 2.2);
          else if (this.run >= 6 && this.free(20) && this.rnd() < 0.5) this.sing(this.ourChant, 3, 0.68, 2.6);
        } else {
          this.run = 0;
          if (ft) {
            n.react('aww', 0.2);
            break;
          }
          if (slam) n.react('ooh', 0.6);
          else n.react('aww', (e.points === 3 ? 0.5 : 0.34) + 0.3 * big);
          // The visitors' corner.
          n.react('cheer-small', 0.16, 0.15);
          this.buzz = Math.min(this.buzz, 0.3);
        }
        break;
      }
      case 'miss': {
        if (this.t - this.lastBlock < 2.5) break;
        const ft = m.phase === 'freethrow' || !!m.ft;
        if (ours) n.react('aww', ft ? 0.5 : e.air ? 0.7 : 0.58 + 0.3 * big);
        else if (ft) n.react('cheer', 0.55);
        else if (e.air) {
          n.react('cheer-small', 0.5);
          if (this.free(4)) this.sing('airball', 3, 0.72, 0.9);
        } else n.react('cheer-small', 0.42 + 0.35 * big);
        break;
      }
      case 'block':
        this.lastBlock = this.t;
        n.react(ours ? 'cheer' : 'ooh', ours ? 0.85 : 0.6);
        if (ours) lift(0.75);
        break;
      case 'steal':
        n.react(ours ? 'cheer' : 'aww', ours ? 0.6 : 0.38);
        if (ours) lift(0.6);
        break;
      case 'foul':
        // Never a foul, not on one of ours.
        if (ours) n.react('boo', 0.55 + 0.35 * big, 0.15);
        else n.react('cheer-small', 0.35);
        break;
      case 'shotclock':
        if (ours) n.react('boo', 0.42, 0.2);
        else {
          n.react('cheer', 0.72);
          lift(0.6);
        }
        break;
      case 'turnover':
        n.react(ours ? 'aww' : 'cheer-small', ours ? 0.45 : 0.5);
        break;
      case 'oob':
        n.react(ours ? 'aww' : 'cheer-small', ours ? 0.22 : 0.26);
        break;
      case 'call':
        if (e.kind === 'ankles') n.react('ooh', 0.62);
        break;
      case 'dunk':
        if (/POSTER/.test(e.text)) lift(1);
        break;
      case 'streak':
        if (ours && e.streak === 'hot' && this.free(12) && this.rnd() < 0.5) this.sing('mvp', 3, 0.62, 1.8);
        break;
      case 'period':
        n.hush(0.3);
        n.react('applause', 0.5);
        if (/END OF/.test(e.text) && this.free(6) && this.rnd() < 0.6) this.sing(this.ourChant, 3, 0.62, 2.4);
        break;
      case 'end': {
        n.hush(0.2);
        const won = m.scores[this.home] > m.scores[this.home === 0 ? 1 : 0];
        n.react(won ? 'win' : 'aww', won ? 1 : 0.6);
        if (won) this.buzz = 1;
        break;
      }
    }
  }
}
