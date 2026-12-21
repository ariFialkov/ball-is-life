/**
 * What every fan in the crowd is doing from one frame to the next.
 *
 * A fan is a picture, so it cannot be bent from one pose into another; what it can do is fade
 * from one picture into the next, and do it in its own time. Each fan is in one of three states
 * (resting in its seat, lively in its seat, on its feet) and this works out, every frame, which
 * two pictures it shows and how far it is from the first to the second:
 *   - in a lively or standing state it goes round that state's frames at its own pace, each frame
 *     held for a moment and then blended into the next;
 *   - when the crowd's mood crosses the fan's own threshold it waits a moment (everyone's wait is
 *     different, so a stand rises as a ripple, not as one), lets its loop reach a whole frame, and
 *     blends from that frame into the first of the new state's. Between its seat and its feet it
 *     goes by way of the getting-up frames, one blended into the next (backwards to sit down).
 * So a fan never shows more than two pictures at once, which is what the shader can draw.
 *
 * The result is three numbers a fan (`anim`): the first picture's frame code, the second's, and
 * the blend. Frame codes count the seated frames (0 resting, then the lively ones), then the
 * standing ones (cheering, then getting up).
 */
import { CROWD } from './crowdLayout.ts';

export const REST = 0;
export const LIVELY = 1;
export const STANDING = 2;
type State = typeof REST | typeof LIVELY | typeof STANDING;

/** The first frame code of a state, and how many frames it goes round. */
const FIRST = [0, 1, CROWD.SIT_FRAMES];
const COUNT = [1, CROWD.SIT_FRAMES - 1, CROWD.STAND_FRAMES];
/** The first of the getting-up frames. */
const RISE = CROWD.SIT_FRAMES + CROWD.STAND_FRAMES;
const NONE = 255;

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
  /** Per fan: first frame code, second frame code, how far from the first to the second (0..1). */
  readonly anim: Float32Array;
  private state: Uint8Array;
  /** The state it is blending into (NONE when it is settled). */
  private next: Uint8Array;
  /** The state it has noticed it should be in, and how long until it acts on it. */
  private pending: Uint8Array;
  private wait: Float32Array;
  /** How far through the change it is, and how long the change takes. */
  private change: Float32Array;
  private span: Float32Array;
  /** The frame it is changing from. */
  private from: Uint8Array;
  /** Where it is in its loop, 0..1. */
  private phase: Float32Array;
  private thrLively: Float32Array;
  private thrStand: Float32Array;
  private pace: Float32Array;
  private seed = 0x9e3779b9;

  constructor(private traits: FanTraits) {
    const n = traits.rnd.length;
    this.count = n;
    this.anim = new Float32Array(n * 3);
    this.state = new Uint8Array(n);
    this.next = new Uint8Array(n).fill(NONE);
    this.pending = new Uint8Array(n);
    this.wait = new Float32Array(n);
    this.change = new Float32Array(n);
    this.span = new Float32Array(n);
    this.from = new Uint8Array(n);
    this.phase = new Float32Array(n);
    this.thrLively = new Float32Array(n);
    this.thrStand = new Float32Array(n);
    this.pace = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = traits.rnd[i];
      // The more a moment means, the more of the crowd claps, then stands: each fan has its own level for both.
      this.thrLively[i] = traits.keen[i] ? 0.5 + 0.28 * r : 0.28 + 0.4 * r;
      this.thrStand[i] = 0.7 + 0.3 * fract(r * 57.31 + 0.137);
      // Loops a second.
      this.pace[i] = 1.15 + 0.6 * fract(r * 191.7 + 0.61);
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

  /** The state a fan settles in at this mood (it holds on to a livelier state a little longer than it took to get there). */
  private wanted(i: number, mood: number): State {
    const s = this.state[i];
    if (mood >= this.thrStand[i] - (s === STANDING ? 0.07 : 0)) return STANDING;
    if (mood >= this.thrLively[i] - (s !== REST ? 0.05 : 0)) return LIVELY;
    return REST;
  }

  /** How many fans are in each state (a fan part way through a change counts as where it is going). */
  census(): [number, number, number] {
    const c: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < this.count; i++) c[this.next[i] === NONE ? this.state[i] : this.next[i]]++;
    return c;
  }

  /** Moves every fan on by `dt` seconds. Returns whether any picture changed. */
  step(dt: number, moodHome: number, moodAway: number): boolean {
    const a = this.anim;
    let changed = false;
    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      const a0 = a[o];
      const a1 = a[o + 1];
      const a2 = a[o + 2];
      const mood = this.traits.side[i] ? moodAway : moodHome;
      if (this.next[i] !== NONE) {
        // Part way from one state to another.
        this.change[i] += dt / this.span[i];
        if (this.change[i] >= 1) {
          this.state[i] = this.next[i];
          this.next[i] = NONE;
          this.pending[i] = this.state[i];
          this.phase[i] = 0;
          a[o] = a[o + 1] = FIRST[this.state[i]];
          a[o + 2] = 0;
        } else {
          const to = FIRST[this.next[i]];
          const up = this.next[i] === STANDING;
          if (!up && this.state[i] !== STANDING) {
            a[o] = this.from[i];
            a[o + 1] = to;
            a[o + 2] = smooth(this.change[i]);
          } else {
            // By way of the getting-up frames: eased over the whole change, even from one frame to the next.
            const steps = CROWD.RISE_FRAMES + 1;
            const g = Math.min(steps - 1e-4, smooth(this.change[i]) * steps);
            const k = Math.floor(g);
            const at = (n: number) => (n === 0 ? this.from[i] : n === steps ? to : up ? RISE + n - 1 : RISE + CROWD.RISE_FRAMES - n);
            a[o] = at(k);
            a[o + 1] = at(k + 1);
            a[o + 2] = g - k;
          }
        }
      } else {
        const s = this.state[i] as State;
        const want = this.wanted(i, mood);
        if (want !== s) {
          if (this.pending[i] !== want) {
            // It has just noticed: getting up is quick, settling back down takes its time.
            this.pending[i] = want;
            this.wait[i] = want > s ? this.random() * (want === STANDING ? 0.45 : 0.5) : 0.25 + this.random() * 1.1;
          }
          this.wait[i] -= dt;
        } else this.pending[i] = s;
        const go = this.pending[i] !== s && this.wait[i] <= 0;
        let frame = FIRST[s];
        let onFrame = true;
        if (s !== REST) {
          const n = COUNT[s];
          const before = Math.floor(this.phase[i] * n);
          this.phase[i] += dt * this.pace[i];
          const f = this.phase[i] * n;
          const k = Math.floor(f);
          this.phase[i] = fract(this.phase[i]);
          frame = FIRST[s] + (k % n);
          // (It leaves its loop only on a whole frame, so there are never three pictures to mix.)
          onFrame = k !== before;
          if (!(go && onFrame)) {
            a[o] = frame;
            a[o + 1] = FIRST[s] + ((k + 1) % n);
            // Each frame is held, then blended into the next.
            const t = (f - k - 0.3) / 0.7;
            a[o + 2] = t <= 0 ? 0 : smooth(t);
          }
        } else if (!go) {
          a[o] = a[o + 1] = REST;
          a[o + 2] = 0;
        }
        if (go && onFrame) {
          const to = this.wanted(i, mood);
          this.next[i] = to;
          this.from[i] = frame;
          this.change[i] = 0;
          const feet = s === STANDING || to === STANDING;
          this.span[i] = !feet ? 0.3 : to === STANDING ? 0.5 + this.random() * 0.2 : 0.7 + this.random() * 0.3;
          a[o] = a[o + 1] = frame;
          a[o + 2] = 0;
        }
      }
      if (a[o] !== a0 || a[o + 1] !== a1 || a[o + 2] !== a2) changed = true;
    }
    return changed;
  }
}
