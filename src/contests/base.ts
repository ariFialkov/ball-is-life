import * as THREE from 'three';
import type { App } from '../app/app.ts';
import { h } from '../app/app.ts';
import type { PlayerDef, TeamDef } from '../data/teams.ts';
import { Arena } from '../engine/arena.ts';
import { Ball, type BallStyle } from '../engine/ball.ts';
import { Character } from '../engine/character.ts';
import { RIM_H } from '../engine/constants.ts';
import { audio } from '../engine/audio.ts';
import { ballSound, Feet } from '../match/courtSounds.ts';
import { CrowdNoise } from '../engine/crowdNoise.ts';
import { Rng, clamp } from '../core/rng.ts';
import { store } from '../app/store.ts';
import type { Id } from './plan.ts';

export interface ContestBot {
  def: PlayerDef;
  team: TeamDef;
}

export interface ContestOptions {
  team: TeamDef;
  player: PlayerDef;
  userName: string;
  bots: ContestBot[];
  /** From the platform round: the user's final place and which bots finish above them. */
  place: number;
  botsAbove: boolean[];
  strip: string;
  seed: string;
  onFinish: (r: ContestResult) => void;
}

export interface StandingRow {
  id: Id;
  name: string;
  team: TeamDef;
  r1: number;
  final: number | null;
}

export interface ContestResult {
  /** Final standings, best first. */
  rows: StandingRow[];
  place: number;
  unit: string;
  higherBetter: boolean;
  tiebreak: boolean;
}

/** Hold-and-release timing meter shared by the shooting contests. Returns quality 0..1 on release. */
export class ReleaseMeter {
  active = false;
  t = 0;
  constructor(private duration = 0.8, private sweet = 0.58, private window = 0.34) {}
  start() {
    this.active = true;
    this.t = 0;
  }
  update(dt: number) {
    if (this.active) this.t += dt;
  }
  get t01() {
    return this.t / this.duration;
  }
  release(): number {
    this.active = false;
    return clamp(1 - Math.abs(this.t01 - this.sweet) / this.window, 0, 1);
  }
  /** The last release came before the sweet spot. */
  get early(): boolean {
    return this.t01 < this.sweet;
  }
  /** Fraction of the bar that is the green window (for the HUD). */
  get greenBand(): [number, number] {
    const g = this.window * 0.1;
    return [this.sweet - g, this.sweet + g];
  }
}

interface TrackedBall {
  ball: Ball;
  /** Called once when a shot resolves (made or missed). */
  onResolve: ((made: boolean) => void) | null;
  releasedAt: number;
  /** Remove after this game time (once the ball has rolled away). */
  expire: number;
}

/**
 * Shared staging for the All-Star contests: arena, characters, any number of
 * physics balls, a manually driven camera and the HUD (score, prompts,
 * timing meter, choice pickers, round standings cards and a skip control).
 */
export class ContestScene {
  readonly group = new THREE.Group();
  readonly arena: Arena;
  /** The crowd: everybody's, tonight. */
  readonly noise = new CrowdNoise(store.data.settings.crowd);
  private heat = 0.22;
  private lastGroan = -9;
  readonly hud: HTMLElement;
  readonly big: HTMLElement;
  readonly prompt: HTMLElement;
  readonly sub: HTMLElement;
  readonly strip: HTMLElement;
  readonly board: HTMLElement;
  readonly meter: HTMLElement;
  private meterLabel: HTMLElement;
  /** A graded release stays on screen until this time (performance.now ms). */
  private meterResultUntil = 0;
  private meterHideTimer = 0;
  readonly skipBtn: HTMLButtonElement;
  readonly rng: Rng;
  time = 0;
  chars: Character[] = [];
  private balls: TrackedBall[] = [];
  private skipFlag = false;
  private picker: HTMLElement | null = null;

  constructor(readonly app: App, team: TeamDef, strip: string, seed: string) {
    app.takeScene();
    this.rng = new Rng(seed);
    this.arena = new Arena({ homeTeam: team, mobile: app.mobile });
    this.group.add(this.arena.group);
    app.renderer.scene.add(this.group);
    app.camera.mode = 'manual';
    this.hud = h('div', { class: 'hud contest-hud' });
    this.hud.innerHTML = `
      <div class="hud-strip"></div>
      <div class="contest-big"></div>
      <div class="contest-prompt"></div>
      <div class="contest-sub"></div>
      <div class="contest-board"></div>
      <div class="shot-meter"><i class="sm-tag"></i><div class="sm-bar"><div class="sm-good"></div><div class="sm-green"></div><div class="sm-fill"></div><div class="sm-tip"></div></div><div class="sm-label"></div></div>
      <button class="contest-skip">SKIP ›</button>`;
    app.overlay.appendChild(this.hud);
    const q = (s: string) => this.hud.querySelector(s) as HTMLElement;
    this.strip = q('.hud-strip');
    this.big = q('.contest-big');
    this.prompt = q('.contest-prompt');
    this.sub = q('.contest-sub');
    this.board = q('.contest-board');
    this.meter = q('.shot-meter');
    this.meterLabel = q('.sm-label');
    this.meter.style.left = '50%';
    this.meter.style.top = '56%';
    this.meter.style.transform = 'translate(80px, -45px)';
    this.skipBtn = q('.contest-skip') as HTMLButtonElement;
    this.skipBtn.style.display = 'none';
    this.skipBtn.onclick = () => (this.skipFlag = true);
    this.strip.textContent = strip;
    this.arena.drawJumbotron({ abbr: 'ALL', score: 0, color: team.colors.primary }, { abbr: 'STAR', score: 0, color: team.colors.secondary }, strip.split('·')[0].trim(), 'ALL-STAR SATURDAY');
    const touch = store.data.settings.touch;
    app.touch.setVisible(touch === 'on' || (touch === 'auto' && app.mobile));
    app.touch.setSwipe(false);
  }

  addCharacter(def: PlayerDef, team: TeamDef, pos: THREE.Vector3): Character {
    const c = new Character(def, team.kits.away, { lowDetail: this.app.mobile });
    c.root.position.copy(pos);
    this.group.add(c.root);
    this.chars.push(c);
    return c;
  }

  removeCharacter(c: Character) {
    this.group.remove(c.root);
    this.chars = this.chars.filter((x) => x !== c);
    c.dispose();
  }

  face(c: Character, target: THREE.Vector3) {
    c.root.rotation.y = Math.atan2(target.x - c.root.position.x, target.z - c.root.position.z);
  }

  /** A new ball in the scene (held until launched). */
  spawnBall(style: BallStyle = 'standard', at?: THREE.Vector3): Ball {
    const b = new Ball(style);
    b.mode = 'held';
    if (at) b.place(at.x, at.y, at.z);
    b.addTo(this.group);
    b.syncVisual();
    return b;
  }

  removeBall(b: Ball) {
    b.removeFrom(this.group);
    this.balls = this.balls.filter((t) => t.ball !== b);
  }

  /** Follow a launched shot and report the physics result once. */
  track(ball: Ball, onResolve: ((made: boolean) => void) | null) {
    this.balls.push({ ball, onResolve, releasedAt: this.time, expire: Infinity });
  }

  /** Put a held ball in a character's hand (or both hands, slightly in front). */
  holdIn(ball: Ball, c: Character, twoHands = false) {
    const p = c.handWorld(new THREE.Vector3());
    if (twoHands) {
      const yaw = c.root.rotation.y;
      p.x += Math.sin(yaw) * 0.08;
      p.z += Math.cos(yaw) * 0.08;
    }
    ball.mode = 'held';
    ball.place(p.x, p.y, p.z);
    ball.syncVisual();
  }

  get inFlight(): number {
    return this.balls.filter((t) => t.onResolve).length;
  }

  /** Step every free ball; resolve shots from what the physics did. */
  stepBalls(dt: number) {
    for (const t of [...this.balls]) {
      const b = t.ball;
      b.step(dt, this.time);
      for (const e of b.events) {
        ballSound(e, b);
      }
      b.events.length = 0;
      const s = b.shot;
      if (t.onResolve && s) {
        let made: boolean | null = null;
        if (s.scored && b.pos.y < RIM_H - 0.45) made = true;
        else if (!s.scored && ((b.pos.y < 1.25 && b.vel.y < 0) || this.time - t.releasedAt > 4)) made = false;
        if (made !== null) {
          if (!made) this.groan();
          const cb = t.onResolve;
          t.onResolve = null;
          b.shot = null;
          b.mode = 'loose';
          t.expire = this.time + 2.5;
          cb(made);
        }
      }
      if (!t.onResolve && this.time > t.expire) this.removeBall(b);
    }
  }

  /** Something good: `how` 0 (a point) to 1 (the best thing anybody has seen all night). */
  cheer(how: number) {
    this.noise.react(how >= 0.88 ? 'cheer-big' : how >= 0.55 ? 'cheer' : 'cheer-small', 0.35 + 0.55 * how);
    this.heat = Math.max(this.heat, 0.25 + 0.65 * how);
  }

  /** Something missed (not every one of a rack of balls). */
  groan(how = 0.4) {
    if (this.time - this.lastGroan < 3.5) return;
    this.lastGroan = this.time;
    this.noise.react('aww', how);
  }

  /** Instantly finish every shot in the air with the real physics (for skipping). */
  settleAll() {
    for (const t of [...this.balls]) {
      if (!t.onResolve) continue;
      let guard = 0;
      // stepBalls clears onResolve when the shot resolves.
      while ((t.onResolve as ((m: boolean) => void) | null) !== null && guard++ < 600) {
        this.time += 1 / 120;
        this.stepBalls(1 / 120);
      }
    }
  }

  clearBalls() {
    for (const t of [...this.balls]) this.removeBall(t.ball);
  }

  cam(pos: THREE.Vector3, look: THREE.Vector3, rate = 3.5) {
    const c = this.app.camera;
    c.manualPos.copy(pos);
    c.manualLook.copy(look);
    c.manualRate = rate;
  }

  snapCamera() {
    this.app.camera.prime(this.app.camera.manualLook);
  }

  /** Show the filling meter (t01 = 0..1 of the bar), or hide it with null (a graded release stays up briefly). */
  setMeter(t01: number | null, band?: [number, number]) {
    const st = this.meter.style;
    if (t01 === null) {
      if (performance.now() < this.meterResultUntil) return;
      this.meter.classList.remove('on');
      return;
    }
    clearTimeout(this.meterHideTimer);
    this.meterResultUntil = 0;
    const pct = (x: number) => `${(Math.min(1, Math.max(0, x)) * 100).toFixed(2)}%`;
    st.setProperty('--f', pct(t01));
    if (band) {
      // The faint "good" band around the green window (quality > 0.65 is 3.5x the green half-width).
      const mid = (band[0] + band[1]) / 2;
      const half = (band[1] - band[0]) / 2;
      st.setProperty('--g0', pct(band[0]));
      st.setProperty('--g1', pct(band[1]));
      st.setProperty('--k0', pct(mid - half * 3.5));
      st.setProperty('--k1', pct(mid + half * 3.5));
    }
    const inGreen = !!band && t01 >= band[0] && t01 <= band[1];
    this.meter.classList.remove('done', 'g-green', 'g-good', 'g-off');
    this.meter.classList.add('on', 'live');
    this.meter.classList.toggle('in-green', inGreen);
    this.meterLabel.textContent = '';
  }

  /** Grade a release on the meter: a green flashes, otherwise GOOD / EARLY / LATE, then it fades out. */
  meterResult(quality: number, early: boolean) {
    const grade = quality > 0.9 ? 'g-green' : quality > 0.65 ? 'g-good' : 'g-off';
    this.meter.classList.remove('live', 'in-green');
    this.meter.classList.add('on', 'done', grade);
    this.meterLabel.textContent = quality > 0.9 ? 'GREEN' : quality > 0.65 ? 'GOOD' : early ? 'EARLY' : 'LATE';
    this.meterResultUntil = performance.now() + 1000;
    clearTimeout(this.meterHideTimer);
    this.meterHideTimer = window.setTimeout(() => {
      if (performance.now() >= this.meterResultUntil) this.meter.classList.remove('on');
    }, 1050);
  }

  /** Bot turns can be skipped (Cross / A / Enter or the SKIP button); the rest is simulated with the same physics. */
  showSkip(on: boolean) {
    this.skipBtn.style.display = on ? '' : 'none';
    if (!on) this.skipFlag = false;
  }

  takeSkip(): boolean {
    const s = this.app.input.state;
    if (this.skipBtn.style.display !== 'none' && !this.picker && (s.pressed.b || s.nav.confirm)) this.skipFlag = true;
    const v = this.skipFlag;
    this.skipFlag = false;
    return v;
  }

  /** A row of choices (navigable with a controller); resolves with the chosen index. */
  choose(title: string, options: string[], onPick: (i: number) => void, defaultIndex = 0) {
    this.closePicker();
    const box = h('div', { class: 'contest-picker' }, h('div', { class: 'contest-picker-title' }, title));
    options.forEach((label, i) => {
      const b = h('button', { class: `btn small${i === defaultIndex ? ' primary' : ''}`, ...(i === defaultIndex ? { 'data-nav-default': '' } : {}) }, label);
      b.onclick = () => {
        this.closePicker();
        onPick(i);
      };
      box.append(b);
    });
    this.hud.append(box);
    audio.ui('slide');
    this.picker = box;
  }

  closePicker() {
    this.picker?.remove();
    this.picker = null;
  }

  get picking() {
    return !!this.picker;
  }

  /** Standings card between rounds. */
  card(title: string, rows: { name: string; team: TeamDef; value: string; tag?: string; you?: boolean }[], onDone: () => void) {
    this.closePicker();
    const box = h('div', { class: 'contest-picker contest-card' }, h('div', { class: 'contest-picker-title' }, title));
    const table = h('table', { class: 'table' });
    rows.forEach((r, i) => table.append(h('tr', { class: r.you ? 'you' : '' }, h('td', {}, `${i + 1}`), h('td', { style: 'text-align:left' }, `${r.name} · ${r.team.abbr}`), h('td', {}, r.value), h('td', {}, r.tag ?? ''))));
    box.append(table);
    const go = h('button', { class: 'btn primary', 'data-nav-default': '' }, 'CONTINUE');
    go.onclick = () => {
      this.closePicker();
      onDone();
    };
    box.append(go);
    this.hud.append(box);
    audio.ui('slide');
    this.picker = box;
  }

  /** Everyone's shoes on the floor (each man's pace from how far he moved). */
  private shoes(dt: number) {
    for (const c of this.chars) {
      const p = c.root.position;
      let f = this.feet.get(c);
      if (!f) this.feet.set(c, (f = { feet: new Feet(this.chars.indexOf(c)), x: p.x, z: p.z }));
      // (A man put somewhere new has not run there.)
      const speed = dt > 0 ? Math.hypot(p.x - f.x, p.z - f.z) / dt : 0;
      f.feet.update(c, p, speed > 12 ? 0 : speed, dt);
      f.x = p.x;
      f.z = p.z;
    }
  }

  private feet = new WeakMap<Character, { feet: Feet; x: number; z: number }>();

  update(dt: number) {
    this.time += dt;
    this.shoes(dt);
    this.arena.update(this.time);
    this.heat += (0.22 - this.heat) * (1 - Math.exp(-dt * 0.45));
    this.noise.update(dt, this.heat);
    this.app.camera.update(dt, this.app.camera.manualLook, this.time);
  }

  destroy() {
    this.closePicker();
    this.noise.stop();
    this.hud.remove();
    this.app.touch.setVisible(false);
    this.clearBalls();
    this.app.renderer.scene.remove(this.group);
    for (const c of this.chars) c.dispose();
    this.arena.dispose();
  }
}

/** Judges' cards (5 judges, 6-10 each) that add up to a dunk score. */
export function judgeCards(total: number, rnd: () => number): number[] {
  const t = Math.round(clamp(total, 30, 50));
  const cards = [6, 6, 6, 6, 6];
  let left = t - 30;
  let guard = 0;
  while (left > 0 && guard++ < 200) {
    const i = Math.floor(rnd() * 5);
    if (cards[i] < 10) {
      cards[i]++;
      left--;
    }
  }
  return cards;
}

export function fmt(v: number, unit: string) {
  return unit === 's' ? `${v.toFixed(1)}s` : `${Math.round(v)}`;
}
