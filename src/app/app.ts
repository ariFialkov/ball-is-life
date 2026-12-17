import * as THREE from 'three';
import { Renderer } from '../engine/renderer.ts';
import { Input, TouchControls } from '../engine/input.ts';
import { CameraRig } from '../engine/camera.ts';
import { Match } from '../match/match.ts';
import { TEAMS, teamAccent, type Kit, type PlayerDef, type TeamDef } from '../data/teams.ts';
import { Arena } from '../engine/arena.ts';
import { Character } from '../engine/character.ts';
import { store } from './store.ts';
import { audio } from '../engine/audio.ts';
import { Rng } from '../core/rng.ts';
import { MenuNav } from '../ui/nav.ts';
import { fx } from '../ui/fx.ts';
import { headNameFor, modelsReady, preloadPlayerModels } from '../engine/models/playerModels.ts';
import { DRIBBLE_CLIPS, IDLE_CLIPS, getClip, preloadClips } from '../engine/anim/clips.ts';
import { Ball } from '../engine/ball.ts';

export interface Screen {
  el: HTMLElement;
  update?(dt: number, t: number): void;
  destroy?(): void;
  /** Whether the 3D reel keeps playing in the background. */
  keepReel?: boolean;
}

/** A dark stage with two coloured rim lights (red and blue, or two teams' colours), for players with no arena around them. */
class Studio {
  readonly group = new THREE.Group();
  private rings: THREE.Mesh[] = [];
  private rims: THREE.DirectionalLight[] = [];
  private key: THREE.DirectionalLight;

  constructor() {
    const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.MeshStandardMaterial({ color: 0x0a0c16, roughness: 0.35, metalness: 0.2 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.1, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.01;
      this.rings.push(ring);
      this.group.add(ring);
    }
    this.key = new THREE.DirectionalLight(0xffffff, 2.4);
    this.key.position.set(2, 6, 7);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    for (const [x, color] of [[-6, 0xff2a3d], [6, 0x2f7bff]] as const) {
      const rim = new THREE.DirectionalLight(color, 3.2);
      rim.position.set(x, 3, -4);
      this.rims.push(rim);
      this.group.add(rim, rim.target);
    }
    this.group.add(this.key, this.key.target, new THREE.HemisphereLight(0xcfd8ff, 0x10121c, 0.7));
  }

  /** One player: a ring under him in his colour, lit red and blue. */
  place(x: number, accent: string) {
    this.light(['#ff2a3d', '#2f7bff'], x);
    this.ringAt(0, x, accent);
    this.rings[1].visible = false;
  }

  /** Two players (or one of two places taken): each side is lit, and ringed, in its own colour. */
  duo(colors: (string | null)[]) {
    this.light([colors[0] ?? '#ff2a3d', colors[1] ?? '#2f7bff'], 0);
    colors.forEach((c, i) => (this.rings[i].visible = !!c));
  }

  ringAt(i: number, x: number, color: string) {
    this.rings[i].visible = true;
    this.rings[i].position.x = x;
    (this.rings[i].material as THREE.MeshBasicMaterial).color.set(color);
  }

  private light(colors: [string, string], x: number) {
    this.rims.forEach((l, i) => {
      l.color.set(colors[i]);
      l.target.position.set(x, 1.2, 0);
    });
    this.key.target.position.set(x, 1.2, 0);
  }
}

/** One of the two players of a matchup: who, and in which kit. */
export interface Captain {
  player: PlayerDef;
  team: TeamDef;
  kit: Kit;
  /** What he is, where the same player can be shown as one thing or another (a rookie's archetype): a new role comes on in a new animation. */
  role?: string;
}

interface ShowcaseScene {
  /** What is on show: the same key again changes nothing. */
  key: string;
  team: TeamDef;
  players: PlayerDef[];
  kit: Kit;
  /** The team's arena, or the dark studio. */
  arena: boolean;
  accent: string;
}

const _ballAt = new THREE.Vector3();

/** One player of a face-off: who he is, and the animation he was given when he came on. */
interface DuoSlot {
  /** Everything he is drawn from: a change here builds him again. */
  key: string;
  /** Who he is and what he plays as (not his name or number): a change here is a new player, and a new animation. */
  who: string;
  char: Character;
  accent: string;
  clip: string;
  /** Played as in a mirror (a dribble on the right, so the ball is in the outside hand there too). */
  mirror: boolean;
}

const isDribble = (name: string | undefined) => !!name && (DRIBBLE_CLIPS as readonly string[]).includes(name);
/**
 * The order each side goes through its animations, one step every time the player on that side
 * changes. The two sides are out of step, so they are seldom alike (and never two dribbles at once).
 */
const TURN_ORDER: readonly (readonly string[])[] = [
  ['idle', 'dribble2', 'ready', 'dribble', 'proud'],
  ['proud', 'idle', 'dribble', 'ready', 'dribble2'],
];

/** The idle 3D subject of the selection screens: a team's starting five in its arena, or one player. */
class Showcase {
  readonly group = new THREE.Group();
  private chars: Character[] = [];
  private arena: Arena | null = null;
  private arenaTeam: TeamDef | null = null;
  private studio: Studio | null = null;
  private key = '';
  solo = false;
  /** A matchup is on show (see showDuo). */
  isDuo = false;
  private duo: (DuoSlot | null)[] = [null, null, null, null];
  /** How many times each side (left, right) and the lone player have changed who is on show: picks the next animation. */
  private turns = [0, 0, 0];
  /** The animation each player of a line-up (or the lone player) stands in. */
  private standing: string[] = [];
  private balls = new Map<Character, Ball>();
  private rightCount = 0;
  private rightAccent = '#2f7bff';
  /** Landscape layouts keep the subject clear of the menu on the left (see the showcase camera). */
  get offsetX() {
    return 0;
  }

  constructor(private scene: THREE.Scene, private mobile: boolean) {}

  /**
   * A face-off: one player on the left, and on the right nobody, one opponent or a small group of
   * them (an All-Star field). `rightColor` lights the right side when it is not one team's.
   */
  showDuo(left: Captain, right: Captain[], rightColor?: string) {
    if (!this.isDuo) {
      this.clearChars();
      if (this.arena) this.group.remove(this.arena.group);
      this.studio ??= new Studio();
      this.group.add(this.studio.group);
      this.isDuo = true;
      this.key = 'duo';
      this.scene.add(this.group);
    }
    const cast = [left, ...right.slice(0, 3)];
    this.rightCount = cast.length - 1;
    this.rightAccent = rightColor ?? (right[0] ? teamAccent(right[0].team) : '#2f7bff');
    this.studio!.duo([teamAccent(left.team), right.length ? this.rightAccent : null]);
    // No two of them wear the same face: the later one takes another head.
    const faces: string[] = [];
    for (let i = 0; i < this.duo.length; i++) {
      const c = cast[i] ?? null;
      const face = c && modelsReady() ? headNameFor(c.player, faces) : null;
      if (face) faces.push(face);
      const key = c ? `${c.team.id}:${c.player.id}:${c.player.name}:${c.player.number}:${c.player.pos}:${c.kit.jersey}:${face}` : '';
      const who = c ? `${c.team.id}:${c.player.id}:${c.player.pos}:${c.role ?? ''}` : '';
      const had = this.duo[i];
      if (had && c && had.key === key) {
        // He looks the same but plays as something else (a rookie's archetype): he goes over to his next animation as he stands.
        if (had.who !== who) {
          had.who = who;
          had.clip = this.nextClip(i, c.player);
          had.mirror = i > 0 && isDribble(had.clip);
        }
        continue;
      }
      if (had && had.key === key) continue;
      // The same man in a new shirt (a name or a number typed in) carries on as he was; anyone
      // else comes on in the next animation of his side.
      const same = had && had.who === who;
      const carry = same ? { clip: had.clip, mirror: had.mirror, at: had.char.clipTime } : null;
      if (had) {
        this.dropBall(had.char);
        this.group.remove(had.char.root);
        had.char.dispose();
        this.duo[i] = null;
      }
      if (!c) continue;
      const char = new Character(c.player, c.kit, { lowDetail: this.mobile, head: face ?? undefined });
      char.setState('idle');
      char.stateTime = i * 1.3;
      const clip = carry?.clip ?? this.nextClip(i, c.player);
      const mirror = carry?.mirror ?? (i > 0 && isDribble(clip));
      char.playClip(clip, carry?.at ?? i * 1.7, mirror);
      this.duo[i] = { key, who, char, accent: teamAccent(c.team), clip, mirror };
      this.group.add(char.root);
    }
    this.layoutDuo();
  }

  /** Where they stand: about two thirds of the way from the middle to each edge of the picture. */
  private layoutDuo() {
    const aspect = window.innerWidth / window.innerHeight;
    const portrait = aspect < 1;
    const dist = portrait ? 5.0 : 4.9;
    const half = dist * Math.tan(((portrait ? 68 : 50) / 2) * (Math.PI / 180)) * aspect;
    const spread = Math.min(3.4, half * (portrait ? 0.52 : 0.7));
    const n = this.rightCount;
    const alone = n === 0 && portrait;
    const gap = portrait ? 0.4 : 0.6;
    // A group stands a little further out, so the one nearest the middle clears the menu.
    const out = n > 1 && !portrait ? 0.2 : 0;
    this.duo.forEach((d, i) => {
      if (!d) return;
      if (i === 0) {
        d.char.root.position.set(alone ? 0 : -spread, 0, 0);
        d.char.root.rotation.y = alone ? 0 : 0.32;
        this.studio!.ringAt(0, d.char.root.position.x, d.accent);
        return;
      }
      // A group stands shoulder to shoulder, the middle one a step forward.
      const k = i - 1 - (n - 1) / 2;
      d.char.root.position.set(spread + out + k * gap, 0, n > 1 ? -Math.abs(k) * 0.55 : 0);
      d.char.root.rotation.y = -0.32;
    });
    if (n > 0) this.studio!.ringAt(1, spread + out, this.rightAccent);
    return dist;
  }

  /**
   * The animation a player coming on to one side of a face-off gets: the next in that side's
   * order, passing over any that will not do. A dribble needs a ball handler (handle 80 or better)
   * who stands alone on his side, with nobody dribbling opposite, on a screen wide enough to show it
   * (an upright phone's picture ends at the waist); and nobody stands as the man opposite does.
   */
  private nextClip(i: number, player: PlayerDef): string {
    const side = i === 0 ? 0 : 1;
    const order = TURN_ORDER[side];
    const others = this.duo.filter((d, k) => d && k !== i).map((d) => d!.clip);
    const ball = player.ratings.handle >= 80 && (i === 0 || this.rightCount === 1) && window.innerWidth >= window.innerHeight && !others.some(isDribble);
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < order.length; k++) {
        const name = order[this.turns[side]++ % order.length];
        if (!getClip(name) && getClip('idle')) continue;
        if (isDribble(name) ? !ball : pass === 0 && others.includes(name)) continue;
        return name;
      }
    }
    return 'idle';
  }

  /**
   * Keeps a player in the ready-made animation he was given (see nextClip, and `standing` for a
   * line-up). False when the clips are not there: he falls back on the coded poses.
   */
  private idle(c: Character, i: number): boolean {
    const d = this.isDuo ? this.duo[i] : null;
    if (!d) return c.playClip(this.standing[i] ?? IDLE_CLIPS[i % IDLE_CLIPS.length], i * 1.7);
    // (Turned upright while he dribbles, a phone shows him only to the waist: he stands instead.)
    if (isDribble(d.clip) && window.innerWidth < window.innerHeight) return c.playClip('idle', 0);
    return c.playClip(d.clip, i * 1.7, d.mirror);
  }

  /** Puts a ball with a player whose clip has a dribble in it, and takes it away again when it has not. */
  private ballFor(c: Character) {
    let b = this.balls.get(c);
    const playing = c.clipPlaying;
    if (!DRIBBLE_CLIPS.some((n) => getClip(n) === playing) || !c.clipBall(_ballAt)) {
      if (b) this.dropBall(c);
      return;
    }
    if (!b) {
      b = new Ball();
      b.addTo(this.group);
      this.balls.set(c, b);
    }
    // It turns as it travels, the way a pushed ball does.
    b.showAt(_ballAt.x, _ballAt.y, _ballAt.z, b.mesh.rotation.x + (_ballAt.y - b.mesh.position.y) * 2.5);
  }

  private dropBall(c: Character) {
    const b = this.balls.get(c);
    if (!b) return;
    b.removeFrom(this.group);
    b.mesh.geometry.dispose();
    (b.mesh.material as THREE.Material).dispose();
    this.balls.delete(c);
  }

  private clearChars() {
    for (const c of this.chars) {
      this.group.remove(c.root);
      c.dispose();
    }
    this.chars = [];
    for (const d of this.duo) {
      if (!d) continue;
      this.dropBall(d.char);
      this.group.remove(d.char.root);
      d.char.dispose();
    }
    this.duo = [null, null, null, null];
  }

  show(o: ShowcaseScene) {
    if (o.key === this.key) return;
    this.key = o.key;
    this.isDuo = false;
    this.clearChars();
    if (o.arena) {
      if (this.studio) this.group.remove(this.studio.group);
      if (this.arenaTeam !== o.team) {
        if (this.arena) this.group.remove(this.arena.group);
        this.arena = new Arena({ homeTeam: o.team, mobile: this.mobile });
        this.arenaTeam = o.team;
      }
      this.group.add(this.arena!.group);
    } else {
      if (this.arena) this.group.remove(this.arena.group);
      this.studio ??= new Studio();
      this.studio.place(this.offsetX, o.accent);
      this.group.add(this.studio.group);
    }
    this.solo = o.players.length === 1;
    const rng = new Rng(`showcase:${o.key}`);
    const mid = (o.players.length - 1) / 2;
    // Each time someone new is on show he stands in the next idle (a line-up: each in his own).
    const first = this.turns[2]++;
    this.standing = o.players.map((_, i) => IDLE_CLIPS[(first + i) % IDLE_CLIPS.length]);
    o.players.forEach((p, i) => {
      const c = new Character(p, o.kit, { lowDetail: this.mobile });
      c.root.position.set((i - mid) * 1.45 + this.offsetX, 0, Math.abs(i - mid) * -0.6);
      c.root.rotation.y = (i - mid) * -0.18;
      c.setState(this.solo ? 'idle' : i === Math.round(mid) ? 'idleBall' : rng.chance(0.5) ? 'idle' : 'defense');
      c.stateTime = rng.float(0, 3);
      this.chars.push(c);
      this.group.add(c.root);
    });
    this.scene.add(this.group);
  }

  /** Returns how far back the camera should stand for what is on show, when that follows the screen's shape. */
  update(dt: number, t: number): number | null {
    if (this.isDuo) {
      const dist = this.layoutDuo();
      this.duo.forEach((d, i) => {
        if (!d) return;
        if (!this.idle(d.char, i) && Math.floor(t / 5 + i * 0.5) !== Math.floor((t - dt) / 5 + i * 0.5)) {
          const states = ['idle', 'defense', 'idle', 'celebrate', 'idle', 'idle'] as const;
          d.char.setState(states[(Math.floor(t / 5 + i * 0.5) + i * 2) % states.length]);
        }
        d.char.update(dt, 0);
        this.ballFor(d.char);
      });
      return dist;
    }
    for (const [i, c] of this.chars.entries()) {
      // A ready-made idle where there is one; otherwise the coded poses, changed now and then.
      if (this.idle(c, i)) {
        c.update(dt, 0);
        continue;
      }
      if (Math.floor(t / 4 + i) !== Math.floor((t - dt) / 4 + i)) {
        const states = this.solo ? (['idle', 'defense', 'idle', 'celebrate', 'idle'] as const) : (['idle', 'idleBall', 'defense', 'celebrate', 'dribble'] as const);
        c.setState(states[(Math.floor(t / 4) + i) % states.length]);
      }
      c.update(dt, c.state === 'dribble' ? 0.15 : 0);
    }
    if (this.arena && this.arena.group.parent) this.arena.update(t);
    return null;
  }

  clear() {
    this.scene.remove(this.group);
    this.clearChars();
    this.group.clear();
    this.isDuo = false;
    this.arena = null;
    this.arenaTeam = null;
    this.studio = null;
    this.key = '';
  }
}

export class App {
  readonly renderer: Renderer;
  readonly input = new Input();
  readonly camera: CameraRig;
  readonly touch: TouchControls;
  readonly ui: HTMLElement;
  readonly overlay: HTMLElement;
  readonly reelOverlay: HTMLElement;
  readonly nav: MenuNav;
  current: Screen | null = null;
  private reel: Match | null = null;
  private showcase: Showcase;
  private mode: 'reel' | 'showcase' | 'game' | 'none' = 'none';
  private modelsSettled = false;
  private reelWaiting = false;
  readonly debug = new URLSearchParams(location.search).has('debug');
  /** Test hooks: ?speed=N runs N sim steps per frame, ?autopilot=ai|stall drives the controlled player. */
  readonly timeScale = Math.max(1, Math.min(40, Number(new URLSearchParams(location.search).get('speed') ?? 1) || 1));
  readonly autopilot = (new URLSearchParams(location.search).get('autopilot') as 'ai' | 'stall' | null) ?? null;

  constructor() {
    const canvas = document.getElementById('gl') as HTMLCanvasElement;
    this.renderer = new Renderer(canvas);
    this.camera = new CameraRig(this.renderer.camera);
    this.ui = document.getElementById('ui')!;
    this.overlay = document.getElementById('overlay')!;
    this.reelOverlay = document.getElementById('reel-overlay')!;
    this.touch = new TouchControls(this.input, this.overlay);
    this.touch.setVisible(false);
    this.nav = new MenuNav(this.input);
    this.showcase = new Showcase(this.renderer.scene, this.renderer.mobile);
    audio.setEnabled(store.data.settings.sound);
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    // The player models load in the background; the highlight reel waits for them (or for word that
    // they are not coming) so its players are not drawn the old way.
    void preloadClips();
    void preloadPlayerModels(this.mobile).then(() => {
      this.modelsSettled = true;
      if (this.reelWaiting && this.current?.keepReel) this.startReel();
    });
    this.renderer.onFrame = (dt, t) => this.frame(dt, t);
    this.renderer.start();
  }

  get mobile() {
    return this.renderer.mobile;
  }

  show(screen: Screen) {
    if (this.current) {
      this.current.destroy?.();
      this.current.el.remove();
    }
    const first = !this.current;
    this.current = screen;
    this.ui.appendChild(screen.el);
    this.ui.scrollTop = 0;
    if (screen.keepReel) this.startReel();
    // Menus get the wipe and the drifting sparks; a game or a contest gets a clean picture.
    const menu = screen.el.classList.contains('screen');
    fx.setAmbient(menu);
    if (menu && !first) fx.wipe();
    this.syncBody();
  }

  /** Lets the stylesheet know what the 3D canvas is showing behind the menus. */
  private syncBody() {
    document.body.dataset.scene = this.mode;
  }

  /** Background highlight reel: two random teams, all bots, cinematic camera, CSS film filter. */
  startReel() {
    if (this.mode === 'reel') return;
    this.reelWaiting = !this.modelsSettled;
    if (this.reelWaiting) return;
    // Layout tests: no background match.
    if (new URLSearchParams(location.search).has('noreel')) return;
    this.stopScene();
    const rng = new Rng(`reel:${Date.now()}`);
    const a = rng.pick(TEAMS);
    let b = rng.pick(TEAMS);
    while (b === a) b = rng.pick(TEAMS);
    this.reel = new Match({
      teams: [a, b],
      script: null,
      quarterLength: 600,
      userControlled: false,
      homeIndex: 0,
      scene: this.renderer.scene,
      camera: this.camera,
      input: this.input,
      mobile: this.mobile,
      reel: true,
      seed: `reel:${Date.now()}`,
    });
    this.camera.mode = 'cinematic';
    this.camera.attackDir = 1;
    this.camera.snap();
    this.reelOverlay.classList.add('show');
    this.mode = 'reel';
    this.syncBody();
  }

  /** A team's starting five in its arena, behind a selection screen. */
  showTeam(team: TeamDef) {
    this.toShowcase(6.4);
    this.showcase.show({ key: `team:${team.id}`, team, players: team.roster.slice(0, 5), kit: team.kits.away, arena: true, accent: teamAccent(team) });
  }

  /** One player on the dark stage, in a team's colours (the draft class's own before he has a team). */
  showPlayer(player: PlayerDef, team: TeamDef, kit: Kit = team.kits.away) {
    this.toShowcase(4.3);
    this.showcase.show({ key: `player:${team.id}:${player.id}:${player.name}:${player.number}:${player.pos}:${kit.jersey}`, team, players: [player], kit, arena: false, accent: teamAccent(team) });
  }

  /**
   * A matchup: each team's best starter in the foreground, either side of the screen, each lit in
   * his team's colour. With no second team, one player stands on the left.
   */
  showMatchup(a: TeamDef, b: TeamDef | null) {
    this.showFaceoff({ player: captainOf(a), team: a, kit: a.kits.away }, b ? [{ player: captainOf(b), team: b, kit: b.kits.home }] : []);
  }

  /**
   * One player in the foreground on the left and, on the right, nobody or the players he is up
   * against (see Showcase.showDuo).
   */
  showFaceoff(left: Captain, right: Captain[] = [], rightColor?: string) {
    this.toShowcase(4.9, 'duo');
    this.showcase.showDuo(left, right, rightColor);
  }

  private toShowcase(dist: number, frame: 'side' | 'duo' = 'side') {
    if (this.mode !== 'showcase') {
      this.stopScene();
      this.mode = 'showcase';
      this.camera.mode = 'showcase';
    }
    this.camera.showcaseDist = dist;
    this.camera.showcaseFrame = frame;
    this.reelOverlay.classList.remove('show');
    this.syncBody();
  }

  /** Hand the scene over to a game screen (which manages its own Match). */
  takeScene() {
    this.stopScene();
    this.mode = 'game';
    this.reelOverlay.classList.remove('show');
    this.syncBody();
  }

  private stopScene() {
    if (this.reel) {
      this.reel.dispose();
      this.reel = null;
    }
    this.showcase.clear();
    this.reelOverlay.classList.remove('show');
    this.mode = 'none';
    this.syncBody();
  }

  private frame(dt: number, t: number) {
    this.input.poll(dt);
    this.nav.update();
    if (this.mode === 'reel' && this.reel) {
      this.reel.update(dt);
      this.reel.takeEvents();
      if (this.reel.finished || this.reel.period > 2) {
        this.stopScene();
        this.startReel();
      }
    } else if (this.mode === 'showcase') {
      const dist = this.showcase.update(dt, t);
      if (dist) this.camera.showcaseDist = dist;
      this.camera.update(dt, new THREE.Vector3(this.showcase.offsetX, 0, 0), t);
    }
    fx.update(dt);
    this.current?.update?.(dt, t);
  }
}

/** A team's captain: its best starter. */
export function captainOf(team: TeamDef): PlayerDef {
  return team.roster.slice(0, 5).reduce((best, p) => (p.ratings.ovr > best.ratings.ovr ? p : best));
}

export function h(tag: string, attrs: Record<string, string> = {}, ...children: (string | Node)[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) (el as any)[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of children) el.append(c);
  return el;
}
