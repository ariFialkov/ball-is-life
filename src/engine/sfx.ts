/**
 * The game's small sounds: the ball, the rim, the net, shoes, hands, the whistle and the menus.
 * All are cut from real recordings by tools/sfx/bake.py into one file (public/sfx), several takes of
 * each. This part plays them: never the same take twice running, each a hair different in pitch and
 * level, quieter and duller from further away, and to the side they happen on.
 *
 * The takes are all equally loud in the file, so LEVEL is the mix. It is meant to sit under the
 * commentary and in among the crowd: heard, not noticed.
 */
import type { AudioEngine } from './audio.ts';

export type Sound =
  | 'bounce' | 'catch' | 'pass' | 'shoot' | 'slap' | 'block' | 'swish' | 'rim' | 'board' | 'dunk'
  | 'step' | 'land' | 'squeak' | 'bump' | 'whistle' | 'shotclock' | 'horn' | 'beep'
  | 'ui-move' | 'ui-select' | 'ui-back' | 'ui-toggle' | 'ui-confirm' | 'ui-pick' | 'ui-wipe' | 'ui-slide' | 'ui-win' | 'ui-lose';

/** How loud each one plays, how soon after itself it may play again (seconds), and how much its pitch wanders. */
export const LEVEL: Record<Sound, { gain: number; gap: number; vary: number }> = {
  bounce: { gain: 0.6, gap: 0.05, vary: 0.025 },
  catch: { gain: 0.36, gap: 0.08, vary: 0.04 },
  pass: { gain: 0.26, gap: 0.08, vary: 0.04 },
  shoot: { gain: 0.2, gap: 0.1, vary: 0.04 },
  slap: { gain: 0.32, gap: 0.08, vary: 0.05 },
  block: { gain: 0.6, gap: 0.2, vary: 0.04 },
  swish: { gain: 0.46, gap: 0.2, vary: 0.03 },
  rim: { gain: 0.5, gap: 0.05, vary: 0.02 },
  board: { gain: 0.45, gap: 0.08, vary: 0.02 },
  dunk: { gain: 0.68, gap: 0.3, vary: 0.02 },
  step: { gain: 0.13, gap: 0.03, vary: 0.06 },
  land: { gain: 0.24, gap: 0.06, vary: 0.05 },
  squeak: { gain: 0.31, gap: 0.035, vary: 0.035 },
  bump: { gain: 0.25, gap: 0.8, vary: 0.05 },
  whistle: { gain: 0.42, gap: 0.5, vary: 0.012 },
  shotclock: { gain: 0.45, gap: 1, vary: 0 },
  horn: { gain: 0.6, gap: 1, vary: 0 },
  beep: { gain: 0.46, gap: 0.2, vary: 0 },
  'ui-move': { gain: 0.13, gap: 0.04, vary: 0.02 },
  'ui-select': { gain: 0.26, gap: 0.05, vary: 0 },
  'ui-back': { gain: 0.26, gap: 0.05, vary: 0 },
  'ui-toggle': { gain: 0.22, gap: 0.05, vary: 0 },
  'ui-confirm': { gain: 0.32, gap: 0.1, vary: 0 },
  'ui-pick': { gain: 0.36, gap: 0.1, vary: 0 },
  'ui-wipe': { gain: 0.12, gap: 0.2, vary: 0.05 },
  'ui-slide': { gain: 0.09, gap: 0.15, vary: 0.05 },
  'ui-win': { gain: 0.42, gap: 1, vary: 0 },
  'ui-lose': { gain: 0.3, gap: 1, vary: 0 },
};

/** How many of one sound may ring at once (ten men's shoes would otherwise pile up). */
const VOICES: Partial<Record<Sound, number>> = { step: 7, squeak: 7, bounce: 4, land: 3, bump: 2, 'ui-move': 3 };

/** Pairs of shoes in the squeaks: the takes come in this many equal sets, one pair each. */
export const SHOES = 8;

export interface PlayOptions {
  /** 0..1: how hard it was hit. */
  force?: number;
  /** Where on the court it happened (none: everywhere, like a buzzer). */
  at?: { x: number; z: number };
  /** Seconds from now. */
  delay?: number;
  /** Pitch, 1 as recorded. */
  rate?: number;
  /** Only the takes of this pair of shoes. */
  shoe?: number;
  /** How far to the sides it is spread (1 as heard from the camera). */
  wide?: number;
}

/** From the listener (the camera) to a spot on the court: how much of it is heard, and from which side. */
export function hearing(ear: { x: number; y: number; z: number; rx: number; rz: number }, at: { x: number; z: number }): { gain: number; pan: number; far: number } {
  const dx = at.x - ear.x;
  const dz = at.z - ear.z;
  const d = Math.max(1, Math.hypot(dx, ear.y - 1, dz));
  // (Broadcast microphones ride the play, so it falls off far more gently than in life.)
  return { gain: Math.min(1.1, Math.max(0.4, (11 / d) ** 0.7)), pan: Math.max(-0.7, Math.min(0.7, ((dx * ear.rx + dz * ear.rz) / d) * 0.8)), far: Math.min(1, Math.max(0, (d - 8) / 25)) };
}

const BASE = `${import.meta.env?.BASE_URL ?? '/'}sfx/`;

export class Sampler {
  private buf: AudioBuffer | null = null;
  private index: Record<string, [number, number][]> = {};
  private shift = 0;
  private loading: Promise<void> | null = null;
  private lastTake: Partial<Record<Sound, number>> = {};
  private lastAt: Partial<Record<Sound, number>> = {};
  private ringing: Partial<Record<Sound, number[]>> = {};
  private ear = { x: 0, y: 5, z: 14, rx: 1, rz: 0 };

  constructor(private engine: AudioEngine) {}

  /** Fetches and unpacks the sounds (needs no tap or click: they are ready by the time of the first one). */
  load(): Promise<void> {
    return (this.loading ??= (async () => {
      const [ix, bytes] = await Promise.all([fetch(`${BASE}index.json`).then((r) => r.json()), fetch(`${BASE}sfx.mp3`).then((r) => r.arrayBuffer())]);
      const dec = new OfflineAudioContext(1, 1, 32000);
      const buf = await new Promise<AudioBuffer>((ok, no) => {
        const p = dec.decodeAudioData(bytes, ok, no);
        p?.catch?.(no);
      });
      // Browsers differ in how much silence they leave at the head of an MP3: a tick that opens the
      // file, and that is never played, says exactly how much.
      const d = buf.getChannelData(0);
      let i = 0;
      while (i < 16000 && Math.abs(d[i]) < 0.3) i++;
      this.shift = i < 16000 ? i / buf.sampleRate - ix.tick : 0;
      this.index = ix.sounds;
      this.buf = buf;
    })().catch(() => {}));
  }

  /** Where the camera is and which way its right is. */
  hear(x: number, y: number, z: number, rx: number, rz: number) {
    this.ear = { x, y, z, rx, rz };
  }

  play(name: Sound, o: PlayOptions = {}) {
    const takes = this.index[name];
    if (!this.buf || !takes?.length || !this.engine.enabled) return;
    const bus = this.engine.sfxBus();
    if (!bus || bus.ctx.state !== 'running') return;
    const { ctx } = bus;
    const lv = LEVEL[name];
    const t = ctx.currentTime + (o.delay ?? 0);
    if (t - (this.lastAt[name] ?? -9) < lv.gap) return;
    const on = (this.ringing[name] ?? []).filter((end) => end > t);
    if (on.length >= (VOICES[name] ?? 4)) return;
    const n = o.shoe === undefined ? takes.length : takes.length / SHOES;
    const from = o.shoe === undefined ? 0 : (o.shoe % SHOES) * n;
    let k = from + Math.floor(Math.random() * n);
    if (n > 1 && k === this.lastTake[name]) k = from + ((k - from + 1 + Math.floor(Math.random() * (n - 1))) % n);
    this.lastTake[name] = k;
    this.lastAt[name] = t;
    const force = Math.min(1, Math.max(0, o.force ?? 1));
    const h = o.at ? hearing(this.ear, o.at) : null;
    const [at, dur] = takes[k];
    const rate = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * lv.vary);
    const src = ctx.createBufferSource();
    src.buffer = this.buf;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = lv.gain * force * (h?.gain ?? 1) * (lv.vary ? 0.88 + Math.random() * 0.24 : 1);
    let out: AudioNode = src;
    // Touched softly or far away, a sound loses its edge.
    const dull = o.at ? 0.55 * (1 - force) + 0.5 * h!.far : 0;
    if (dull > 0.08) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 14000 * 0.09 ** dull;
      lp.Q.value = 0.5;
      out = out.connect(lp);
    }
    if (h && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.9, Math.min(0.9, h.pan * (o.wide ?? 1)));
      out = out.connect(p);
    }
    out.connect(g).connect(bus.input);
    src.start(t, Math.max(0, at + this.shift), dur);
    on.push(t + dur / rate);
    this.ringing[name] = on;
  }
}
