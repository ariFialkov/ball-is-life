/**
 * What every fan in the crowd is doing from one moment to the next.
 *
 * A fan is one of the pictures of it in crowdLayout.ts, and those are stops along two paths out of
 * its resting pose: ready and lively (in its seat), rise and cheer (up on its feet). So a fan moves
 * by going along a path, one stop after the next, and never leaves it: to clap it brings its hands
 * up and then claps to and fro; to stop, it goes back the way it came; to get to its feet from
 * clapping it puts its hands down first. It only ever shows one picture, and the next one is
 * always the one beside it.
 *
 * Each fan has its own thresholds (how good a moment has to be), pace, and delay before it reacts,
 * so a stand rises as a ripple, not as one. `frame` is the result: the picture each fan shows.
 */
import { CROWD, F_RISE } from './crowdLayout.ts';

export const REST = 0;
export const LIVELY = 1;
export const STANDING = 2;

/** By state: how far along its path the part it goes to and fro in starts, and ends. */
const FROM = [0, CROWD.READY + 1, CROWD.RISE + 1];
const TO = [0, CROWD.READY + CROWD.LIVELY, CROWD.RISE + CROWD.CHEER];
/** The frame a place along each path is, less that place (the first stop, 0, is the resting pose on both). */
const PATH = [0, 0, F_RISE - 1];

const fract = (x: number) => x - Math.floor(x);
const smooth = (t: number) => t * t * (3 - 2 * t);

export interface FanTraits {
  /** A number of the fan's own, 0..1: its thresholds and pace come from it. */
  rnd: Float32Array;
  /** 1 for a fan that pumps a fist in its seat (it takes a better play than a clap does). */
  keen: Uint8Array;
  /** 0: with the home team, 1: with the visitors. */
  side: Uint8Array;
}

export class FanStates {
  readonly count: number;
  /** The picture each fan shows (a frame number, see crowdLayout.ts). */
  readonly frame: Float32Array;
  /** The path it is on (REST only while it is resting). */
  private path: Uint8Array;
  /** Where it is along the path. */
  private at: Float32Array;
  /** On its way: from where, to where, how far through and how long it takes (0: not on its way). */
  private from: Float32Array;
  private to: Float32Array;
  private through: Float32Array;
  private span: Float32Array;
  /** What it will do once it is back at rest. */
  private goal: Uint8Array;
  /** What it has noticed it should be doing, and how long until it acts on it. */
  private pending: Uint8Array;
  private wait: Float32Array;
  /** Where it is in its to and fro, 0..1. */
  private phase: Float32Array;
  private thrLively: Float32Array;
  private thrStand: Float32Array;
  private pace: Float32Array;
  private seed = 0x9e3779b9;

  constructor(private traits: FanTraits) {
    const n = traits.rnd.length;
    this.count = n;
    this.frame = new Float32Array(n);
    this.path = new Uint8Array(n);
    this.at = new Float32Array(n);
    this.from = new Float32Array(n);
    this.to = new Float32Array(n);
    this.through = new Float32Array(n);
    this.span = new Float32Array(n);
    this.goal = new Uint8Array(n);
    this.pending = new Uint8Array(n);
    this.wait = new Float32Array(n);
    this.phase = new Float32Array(n);
    this.thrLively = new Float32Array(n);
    this.thrStand = new Float32Array(n);
    this.pace = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = traits.rnd[i];
      // The more a moment means, the more of the crowd claps, then stands: each fan has its own level for both.
      this.thrLively[i] = traits.keen[i] ? 0.5 + 0.28 * r : 0.28 + 0.4 * r;
      this.thrStand[i] = 0.7 + 0.3 * fract(r * 57.31 + 0.137);
      this.pace[i] = 0.85 + 0.3 * fract(r * 191.7 + 0.61);
    }
  }

  private random(): number {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  /** What a fan does at this mood (it holds on to a livelier state a little longer than it took to get there). */
  private wanted(i: number, mood: number): number {
    const s = this.goal[i];
    if (mood >= this.thrStand[i] - (s === STANDING ? 0.07 : 0)) return STANDING;
    if (mood >= this.thrLively[i] - (s !== REST ? 0.05 : 0)) return LIVELY;
    return REST;
  }

  /** How many fans are resting, lively and on their feet (one on its way counts as where it is going). */
  census(): [number, number, number] {
    const c: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < this.count; i++) c[this.goal[i]]++;
    return c;
  }

  /** Sets a fan off along its path. */
  private go(i: number, to: number, seconds: number) {
    this.from[i] = this.at[i];
    this.to[i] = to;
    this.through[i] = 0;
    this.span[i] = seconds;
  }

  /** From rest, out along the path to what it wants to do. */
  private setOff(i: number) {
    const s = this.goal[i];
    this.path[i] = s;
    if (s !== REST) this.go(i, FROM[s], s === STANDING ? 0.55 + this.random() * 0.2 : 0.26 + this.random() * 0.1);
  }

  /** Moves every fan on by `dt` seconds. Returns whether any of them shows another picture. */
  step(dt: number, moodHome: number, moodAway: number): boolean {
    let changed = false;
    for (let i = 0; i < this.count; i++) {
      if (this.span[i] > 0) {
        // On its way: it eases off and eases in.
        this.through[i] = Math.min(1, this.through[i] + dt / this.span[i]);
        this.at[i] = this.from[i] + (this.to[i] - this.from[i]) * smooth(this.through[i]);
        if (this.through[i] >= 1) {
          this.at[i] = this.to[i];
          this.span[i] = 0;
          this.phase[i] = 0;
          this.pending[i] = this.goal[i];
          if (this.at[i] === 0) this.setOff(i);
        }
      } else {
        const s = this.path[i];
        const want = this.wanted(i, this.traits.side[i] ? moodAway : moodHome);
        if (want !== s) {
          if (this.pending[i] !== want) {
            // It has just noticed: getting going is quick, settling back down takes its time.
            this.pending[i] = want;
            this.wait[i] = want > s ? this.random() * 0.5 : 0.25 + this.random() * 1.1;
          }
          this.wait[i] -= dt;
        } else this.pending[i] = s;
        if (want !== s && this.wait[i] <= 0) {
          this.goal[i] = want;
          if (s === REST) this.setOff(i);
          else {
            // Back the way it came: a clapper on its way up only drops its hands, a stander sits down.
            const all = this.at[i] / FROM[s];
            this.go(i, 0, s === STANDING ? (0.6 + this.random() * 0.25) * Math.sqrt(all) : (want === STANDING ? 0.2 : 0.32) * Math.sqrt(all));
          }
        } else if (s !== REST) {
          // To and fro, slowing at each end as arms do.
          this.phase[i] = fract(this.phase[i] + dt * this.pace[i] * (s === STANDING ? 1.25 : this.traits.keen[i] ? 1.15 : 1.75));
          this.at[i] = FROM[s] + (TO[s] - FROM[s]) * (0.5 - 0.5 * Math.cos(this.phase[i] * Math.PI * 2));
        }
      }
      const stop = Math.round(this.at[i]);
      const f = stop === 0 ? 0 : stop + PATH[this.path[i]];
      if (f !== this.frame[i]) {
        this.frame[i] = f;
        changed = true;
      }
    }
    return changed;
  }
}

/** The frames beside a frame on its path: what a fan showing it may show next. */
export function besideFrame(f: number): number[] {
  if (f === 0) return [1, F_RISE];
  const last = f < F_RISE ? F_RISE - 1 : F_RISE + CROWD.RISE + CROWD.CHEER - 1;
  return [f === F_RISE ? 0 : f - 1, ...(f < last ? [f + 1] : [])];
}
