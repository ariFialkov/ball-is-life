import { Sampler, type Sound } from './sfx.ts';

/** The sound engine: the game's small sounds (see sfx.ts), and the buses they, the commentary and the crowd play through. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  enabled = true;
  /** Called when the sound starts, stops or is switched on or off (the music follows it). */
  onState: () => void = () => undefined;

  private ensure() {
    if (!this.ctx) {
      try {
        this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.6;
        this.master.connect(this.ctx.destination);
        this.ctx.onstatechange = () => this.onState();
      } catch {
        this.enabled = false;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  private voiceIn: AudioNode | null = null;
  /**
   * The commentary bus: a broadcast voice chain (low cut, presence lift, a little compression)
   * into the master, so it mutes with the rest of the sound.
   */
  voiceBus(): { ctx: AudioContext; input: AudioNode } | null {
    const ctx = this.ensure();
    if (!ctx || !this.master) return null;
    if (!this.voiceIn) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 110;
      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 3000;
      presence.Q.value = 0.9;
      presence.gain.value = 3;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.ratio.value = 3;
      comp.attack.value = 0.005;
      comp.release.value = 0.15;
      const out = ctx.createGain();
      out.gain.value = 1.5;
      hp.connect(presence).connect(comp).connect(out).connect(this.master);
      this.voiceIn = hp;
    }
    return { ctx, input: this.voiceIn };
  }

  /** Must be called from a user gesture at least once. */
  unlock() {
    this.ensure();
  }

  setEnabled(v: boolean) {
    this.enabled = v;
    if (this.master) this.master.gain.value = v ? 0.6 : 0;
    this.onState();
  }

  /** Where the menu music (music.ts) goes in: straight through, since every song is already levelled. */
  musicBus(): { ctx: AudioContext; input: AudioNode } | null {
    const ctx = this.ensure();
    return ctx && this.master ? { ctx, input: this.master } : null;
  }

  private crowdIn: AudioNode | null = null;
  /** Where the crowd (crowdNoise.ts) goes in: a gentle limiter, so a roar over a chant never overloads. */
  crowdBus(): { ctx: AudioContext; input: AudioNode } | null {
    const ctx = this.ensure();
    if (!ctx || !this.master) return null;
    if (!this.crowdIn) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.01;
      comp.release.value = 0.3;
      comp.connect(this.master);
      this.crowdIn = comp;
    }
    return { ctx, input: this.crowdIn };
  }

  private sfxIn: AudioNode | null = null;
  /** Where the small sounds go in: a limiter that only catches several landing at once. */
  sfxBus(): { ctx: AudioContext; input: AudioNode } | null {
    const ctx = this.ensure();
    if (!ctx || !this.master) return null;
    if (!this.sfxIn) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -9;
      comp.knee.value = 6;
      comp.ratio.value = 6;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      comp.connect(this.master);
      this.sfxIn = comp;
    }
    return { ctx, input: this.sfxIn };
  }

  readonly sfx = new Sampler(this);
  /** Off while a highlight reel plays behind a menu: its game is seen, not heard. */
  courtOn = true;

  /** Something on the court, at a spot on it. */
  court(name: Sound, at?: { x: number; z: number }, force = 1, delay = 0, rate = 1) {
    if (this.courtOn && force > 0.02) this.sfx.play(name, { at, force, delay, rate });
  }

  /** A shoe biting the floor: each man's own pair, at his own pitch, spread wide across the court. */
  squeak(at: { x: number; z: number }, force: number, shoe: number) {
    if (!this.courtOn) return;
    // (A few percent up or down keeps two men in the same shoes apart.)
    const rate = 0.93 + (((shoe * 5) % 11) / 10) * 0.14;
    this.sfx.play('squeak', { at, force, shoe, rate, wide: 1.6 });
  }

  /** Something in the menus. */
  ui(name: 'move' | 'select' | 'back' | 'toggle' | 'confirm' | 'pick' | 'wipe' | 'slide' | 'win' | 'lose', force = 1) {
    this.sfx.play(`ui-${name}`, { force });
  }

  /** A made shot going through the net: louder clean than off the rim. */
  net(at: { x: number; z: number }, clean: boolean) {
    this.court('swish', at, clean ? 1 : 0.6);
  }

  /** The shot clock runs out: its buzzer, then the referee. */
  shotClock() {
    this.court('shotclock');
    this.court('whistle', undefined, 0.85, 0.55);
  }

  /** One of the last seconds of a clock (3, 2, 1). The shot clock's beep is the higher one. */
  countdown(clock: 'game' | 'shot', left: number) {
    this.court('beep', undefined, left === 1 ? 1 : 0.82, 0, clock === 'shot' ? 1.122 : 0.944);
  }
}

export const audio = new AudioEngine();
