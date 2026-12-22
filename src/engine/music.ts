/**
 * The menu radio: public/music, played one song after another in a shuffled order while a menu is up
 * and faded out for a game. Every song was brought to the same loudness when it was added
 * (tools/music/add.py), so nothing here touches a song's level.
 */
import { audio } from './audio.ts';

export interface Song {
  file: string;
  title: string;
  artist: string;
}

/** Deals the songs in a random order: all of them once before any comes round again, never the same one twice running. */
export class Shuffle<T> {
  private deck: T[] = [];
  private last: T | null = null;

  constructor(
    private readonly items: readonly T[],
    private readonly roll: () => number = Math.random,
  ) {}

  next(): T | null {
    if (!this.items.length) return null;
    if (!this.deck.length) {
      this.deck = [...this.items];
      for (let i = this.deck.length - 1; i > 0; i--) {
        const j = Math.floor(this.roll() * (i + 1));
        [this.deck[i], this.deck[j]] = [this.deck[j], this.deck[i]];
      }
      // (Dealt from the end.)
      if (this.deck.length > 1 && this.deck[this.deck.length - 1] === this.last) this.deck.unshift(this.deck.pop()!);
    }
    return (this.last = this.deck.pop()!);
  }
}

const BASE = `${import.meta.env?.BASE_URL ?? '/'}music/`;
const FADE_IN = 0.7;
const FADE_OUT = 0.9;
/** A skip dips this quickly before the next song. */
const DIP = 0.12;

export class Music {
  song: Song | null = null;
  /** Called when the song, or whether it is heard, changes. */
  onChange: () => void = () => undefined;

  private songs: Song[] = [];
  private shuffle: Shuffle<Song> | null = null;
  private el: HTMLAudioElement | null = null;
  private gain: GainNode | null = null;
  private wanted = true;
  private inMenu = false;
  private loaded: Song | null = null;
  private leaving = false;
  /** What to do once a fade is over, and when. */
  private after: { at: number; run: () => void } | null = null;
  /** Songs in a row that would not play: after a full round of them the radio goes off. */
  private failed = 0;

  /** Reads the list of songs. Browsers only let sound start once the page has been touched, so every touch tries until it has. */
  async load() {
    try {
      this.songs = (await (await fetch(`${BASE}index.json`)).json()).songs;
    } catch {
      return;
    }
    this.shuffle = new Shuffle(this.songs);
    this.song = this.shuffle.next();
    const start = () => {
      this.apply();
      if (this.heard) for (const e of ['pointerup', 'touchend', 'click', 'keydown']) window.removeEventListener(e, start);
    };
    for (const e of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(e, start, { passive: true });
    document.addEventListener('visibilitychange', () => this.apply());
    audio.onState = () => this.apply();
    this.apply();
  }

  /** Whether the radio is on: a menu is up, and neither the music nor the sound is switched off. */
  get on() {
    return !!this.song && this.wanted && this.inMenu && audio.enabled && this.failed < this.songs.length;
  }

  /** Whether a song is coming out of the speakers right now. */
  get heard() {
    return this.on && !!this.el && !this.el.paused;
  }

  /** The Settings switch. */
  setWanted(v: boolean) {
    this.wanted = v;
    this.apply();
  }

  /** A menu came up, or a game took over. Coming back from a game starts a new song. */
  setMenu(v: boolean) {
    if (v === this.inMenu) return;
    this.inMenu = v;
    this.failed = 0;
    if (v && this.loaded) this.song = this.shuffle?.next() ?? null;
    this.apply();
  }

  /** On to the next song. */
  skip() {
    if (!this.on) return;
    this.song = this.shuffle!.next();
    this.apply();
  }

  /** Brings what is playing in line with what should be. */
  private apply() {
    const play = this.on && document.visibilityState !== 'hidden';
    if (!play) this.fadeOut();
    else if (this.loaded !== this.song || !this.el || this.el.paused || this.after) this.start();
    this.onChange();
  }

  private start() {
    const bus = audio.musicBus();
    if (!bus) return;
    if (!this.el) {
      this.el = new Audio();
      this.el.addEventListener('ended', () => {
        this.song = this.shuffle!.next();
        this.apply();
      });
      this.el.addEventListener('error', () => {
        if (!this.loaded) return;
        this.failed++;
        this.song = this.shuffle!.next();
        this.apply();
      });
      this.el.addEventListener('playing', () => {
        this.failed = 0;
        this.onChange();
      });
      this.el.addEventListener('pause', () => this.onChange());
      this.gain = bus.ctx.createGain();
      this.gain.gain.value = 0;
      bus.ctx.createMediaElementSource(this.el).connect(this.gain).connect(bus.input);
    }
    this.after = null;
    this.leaving = false;
    if (this.loaded !== this.song && this.loaded && !this.el.paused && !this.el.ended) {
      // Something is still playing: dip out of it first.
      this.ramp(0, DIP);
      this.later(DIP, () => this.play());
    } else this.play();
  }

  private play() {
    const el = this.el!;
    const song = this.song!;
    if (this.loaded !== song) {
      this.loaded = song;
      el.src = BASE + song.file;
    }
    this.ramp(1, FADE_IN);
    el.play().catch(() => undefined);
    if ('mediaSession' in navigator && typeof MediaMetadata === 'function') navigator.mediaSession.metadata = new MediaMetadata({ title: song.title, artist: song.artist });
  }

  private fadeOut() {
    const el = this.el;
    if (!el || el.paused) return;
    if (document.visibilityState === 'hidden') {
      // (A page in the background gets no frames, and so no fade.)
      this.after = null;
      this.leaving = false;
      this.ramp(0, 0.02);
      el.pause();
    } else if (!this.leaving) {
      this.leaving = true;
      this.ramp(0, FADE_OUT);
      this.later(FADE_OUT, () => {
        this.leaving = false;
        el.pause();
      });
    }
  }

  private later(seconds: number, run: () => void) {
    this.after = { at: performance.now() + seconds * 1000, run };
  }

  /** Every frame: finishes a fade that is over (a timer would come late while the picture is busy). */
  update() {
    if (!this.after || performance.now() < this.after.at) return;
    const { run } = this.after;
    this.after = null;
    run();
  }

  private ramp(to: number, seconds: number) {
    const g = this.gain!.gain;
    const t = this.gain!.context.currentTime;
    const from = g.value;
    g.cancelScheduledValues(t);
    g.setValueAtTime(from, t);
    g.linearRampToValueAtTime(to, t + seconds);
  }
}

export const music = new Music();
