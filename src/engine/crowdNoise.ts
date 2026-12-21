/**
 * The sound of the crowd: public/crowd-noise, made from recordings of real crowds by
 * tools/crowdnoise/bake.py. This part only plays it: three beds (a murmur, a buzz, a roar) it fades
 * between as the building heats up, single reactions over them, and the chants. What the crowd
 * makes of a match, and when, is decided in match/fans.ts.
 */
import { audio } from './audio.ts';

interface Piece {
  file: string;
  /** Where it is in its file and how long it is, seconds. */
  at: number;
  dur: number;
  loop?: boolean;
  /** Chants: how long one round of it is. */
  period?: number;
}

export type Reaction = 'cheer-small' | 'cheer' | 'cheer-big' | 'applause' | 'win' | 'aww' | 'ooh' | 'boo';
/** The takes of each reaction. */
const TAKES: Record<Reaction, string[]> = {
  'cheer-small': ['cheer-small'],
  cheer: ['cheer-1', 'cheer-2', 'cheer-3'],
  'cheer-big': ['cheer-big'],
  applause: ['applause'],
  win: ['win'],
  aww: ['aww-1', 'aww-2', 'aww-3'],
  ooh: ['ooh-1', 'ooh-2'],
  boo: ['boo-1', 'boo-2'],
};

const BASE = `${import.meta.env.BASE_URL}crowd-noise/`;
let index: Promise<Record<string, Piece> | null> | null = null;
const files = new Map<string, Promise<AudioBuffer | null>>();
let decoder: OfflineAudioContext | null = null;

const loadIndex = () =>
  (index ??= fetch(`${BASE}index.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => j?.pieces ?? null)
    .catch(() => null));

function loadFile(file: string): Promise<AudioBuffer | null> {
  let p = files.get(file);
  if (!p) {
    p = (async () => {
      const r = await fetch(BASE + file);
      if (!r.ok) return null;
      // Decoded at the rate it was made (24 kHz), which takes half the memory the device's own would.
      decoder ??= new OfflineAudioContext(2, 1, 24000);
      const bytes = await r.arrayBuffer();
      return await new Promise<AudioBuffer | null>((resolve) => {
        const q = decoder!.decodeAudioData(bytes, resolve, () => resolve(null));
        q?.catch?.(() => resolve(null));
      });
    })().catch(() => null);
    files.set(file, p);
  }
  return p;
}

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  loud: number;
  end: number;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export class CrowdNoise {
  private pieces: Record<string, Piece> | null = null;
  private bufs = new Map<string, AudioBuffer>();
  private ctx: AudioContext | null = null;
  /** Everything, then: the beds and what goes over them. */
  private out: GainNode | null = null;
  private tone: BiquadFilterNode | null = null;
  private beds: GainNode[] = [];
  private bedSrc: AudioBufferSourceNode[] = [];
  private shots: Voice[] = [];
  private singing: (Voice & { name: string; period: number; start: number }) | null = null;
  private lastTake: Partial<Record<Reaction, string>> = {};
  private dead = false;
  private master = 1;

  /** `chants`: the extra files to fetch (the home team's own chant). */
  constructor(private enabled: boolean, chants: string[] = []) {
    if (!enabled) return;
    void loadIndex().then(async (pieces) => {
      if (!pieces || this.dead) return;
      const want = new Set(['crowd.mp3', ...chants.map((c) => pieces[c]?.file).filter(Boolean)]);
      await Promise.all(
        [...want].map(async (f) => {
          const b = await loadFile(f);
          if (b) this.bufs.set(f, b);
        }),
      );
      if (!this.dead) this.pieces = pieces;
    });
  }

  get ready(): boolean {
    return !!this.pieces && this.bufs.has('crowd.mp3');
  }

  /** The chant going on, if any. */
  get chanting(): string | null {
    const s = this.singing;
    return s && this.ctx && this.ctx.currentTime < s.end ? s.name : null;
  }

  has(chant: string): boolean {
    const p = this.pieces?.[chant];
    return !!p && this.bufs.has(p.file);
  }

  private start(): boolean {
    if (this.out) return true;
    if (!this.enabled || this.dead || !this.ready) return false;
    const bus = audio.crowdBus();
    if (!bus) return false;
    const ctx = (this.ctx = bus.ctx);
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(bus.input);
    // The beds sound further away while the building is quiet.
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.4;
    this.tone.frequency.value = 3500;
    this.tone.connect(this.out);
    for (const name of ['bed-murmur', 'bed-buzz', 'bed-roar']) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(this.tone);
      const src = this.source(name);
      src?.src.connect(g);
      // (Each from a place of its own, so no two games start on the same sound.)
      src?.src.start(ctx.currentTime, src.p.at + Math.random() * src.p.dur);
      if (src) this.bedSrc.push(src.src);
      this.beds.push(g);
    }
    return true;
  }

  private source(name: string): { src: AudioBufferSourceNode; p: Piece } | null {
    const p = this.pieces?.[name];
    const buf = p && this.bufs.get(p.file);
    if (!p || !buf || !this.ctx) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (p.loop) {
      src.loop = true;
      src.loopStart = p.at;
      src.loopEnd = p.at + p.dur;
    }
    return { src, p };
  }

  /**
   * Every frame. `heat`: how worked up the building is, 0 (people finding their seats) to 1 (the
   * roof coming off). `duck`: 0..1, how much it makes room for somebody talking.
   */
  update(dt: number, heat: number, duck = 0) {
    if (!this.start()) return;
    const now = this.ctx!.currentTime;
    const e = clamp01(heat);
    const set = (g: AudioParam, v: number, slow: number) => g.setTargetAtTime(v, now, slow);
    set(this.beds[0].gain, 0.2 * (1 - 0.55 * e), 0.3);
    set(this.beds[1].gain, 0.03 + 0.34 * e ** 1.25, 0.18);
    set(this.beds[2].gain, 0.42 * clamp01((e - 0.5) / 0.5) ** 1.4, 0.18);
    set(this.tone!.frequency, 3200 + 7000 * e, 0.25);
    set(this.out!.gain, this.master * (1 - 0.42 * clamp01(duck)), duck > 0.5 ? 0.12 : 0.35);
    this.shots = this.shots.filter((v) => v.end > now);
    if (this.singing && this.singing.end < now) this.singing = null;
    void dt;
  }

  /** The whole crowd up or down (the pause menu, a simulated stretch): 1 is as normal. */
  level(v: number) {
    this.master = v;
  }

  /** One reaction, `gain` 0..1, after `wait` seconds. */
  react(what: Reaction, gain: number, wait = 0) {
    if (!this.start() || gain <= 0.02) return;
    const takes = TAKES[what].filter((t) => t !== this.lastTake[what] || TAKES[what].length === 1);
    const name = takes[Math.floor(Math.random() * takes.length)];
    const s = this.source(name);
    if (!s) return;
    this.lastTake[what] = name;
    const ctx = this.ctx!;
    const t = ctx.currentTime + wait;
    // A new reaction takes over from the ones going on (a groan does not go on under a roar), unless it is only a corner of the crowd.
    for (const v of this.shots) if (v.end > t + 0.6 && gain > 0.55 * v.loud) this.fade(v, 0.7, t);
    const g = ctx.createGain();
    g.gain.value = gain;
    s.src.playbackRate.value = 0.96 + Math.random() * 0.08;
    s.src.connect(g).connect(this.out!);
    s.src.start(t, s.p.at, s.p.dur);
    this.shots.push({ src: s.src, gain: g, loud: gain, end: t + s.p.dur / s.src.playbackRate.value });
  }

  /** The crowd takes up a chant for so many rounds: a few people first, then everybody. */
  chant(name: string, rounds: number, gain = 0.6, wait = 0) {
    if (!this.start() || !this.has(name)) return;
    this.hush(0.4);
    const s = this.source(name)!;
    const ctx = this.ctx!;
    const period = s.p.period ?? s.p.dur;
    const t = ctx.currentTime + 0.02 + wait;
    const end = t + rounds * period;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain * 0.3, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(rounds - 0.5, 1.3) * period);
    g.gain.setValueAtTime(gain, Math.max(t + 1.3 * period, end - 0.8 * period));
    g.gain.linearRampToValueAtTime(gain * 0.45, end);
    g.gain.linearRampToValueAtTime(0, end + 0.5);
    s.src.connect(g).connect(this.out!);
    s.src.start(t, s.p.at);
    s.src.stop(end + 0.6);
    this.singing = { src: s.src, gain: g, loud: gain, end, name, period, start: t };
  }

  /** The chant breaks off (the shot is up). */
  hush(seconds = 0.6) {
    if (!this.singing || !this.ctx) return;
    this.fade(this.singing, seconds, this.ctx.currentTime);
    this.singing = null;
  }

  private fade(v: Voice, seconds: number, at: number) {
    const g = v.gain.gain;
    const now = this.ctx!.currentTime;
    if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(Math.max(now, at));
    else {
      const was = g.value;
      g.cancelScheduledValues(now);
      g.setValueAtTime(was, now);
    }
    g.setTargetAtTime(0, Math.max(now, at), seconds / 3);
    v.end = Math.max(now, at) + seconds;
    try {
      v.src.stop(Math.max(now, at) + seconds * 1.7);
    } catch {
      /* already stopped */
    }
  }

  /** The match is over: the noise dies away behind the next screen. */
  stop(seconds = 2.5) {
    if (this.dead) return;
    this.dead = true;
    if (!this.out || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(0, now, seconds / 3);
    for (const s of this.bedSrc) s.stop(now + seconds * 1.7);
    const out = this.out;
    setTimeout(() => out.disconnect(), seconds * 1900);
  }
}

/** Fetches the crowd ahead of a scene that will want it. */
export function preloadCrowdNoise() {
  void loadIndex().then((p) => p && loadFile('crowd.mp3'));
}

/** One big cheer by itself, for a scene with no match in it (the draft, the bracket draw). */
export function crowdCheer(gain = 0.8) {
  void (async () => {
    const p = (await loadIndex())?.['cheer-big'];
    const buffer = p && (await loadFile(p.file));
    const bus = audio.crowdBus();
    if (!p || !buffer || !bus) return;
    const src = bus.ctx.createBufferSource();
    src.buffer = buffer;
    const g = bus.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(bus.input);
    src.start(0, p.at, p.dur);
  })();
}
