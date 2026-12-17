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

export interface Screen {
  el: HTMLElement;
  update?(dt: number, t: number): void;
  destroy?(): void;
  /** Whether the 3D reel keeps playing in the background. */
  keepReel?: boolean;
}

/** A dark stage with red and blue rim lights, for one player with no arena around him. */
class Studio {
  readonly group = new THREE.Group();
  private ring: THREE.Mesh;

  constructor() {
    const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.MeshStandardMaterial({ color: 0x0a0c16, roughness: 0.35, metalness: 0.2 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.36, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.01;
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(2, 6, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const red = new THREE.DirectionalLight(0xff2a3d, 3.2);
    red.position.set(-6, 3, -4);
    const blue = new THREE.DirectionalLight(0x2f7bff, 3.2);
    blue.position.set(6, 3, -4);
    this.group.add(floor, this.ring, key, key.target, red, red.target, blue, blue.target, new THREE.HemisphereLight(0xcfd8ff, 0x10121c, 0.7));
  }

  place(x: number, accent: string) {
    this.ring.position.x = x;
    (this.ring.material as THREE.MeshBasicMaterial).color.set(accent);
    for (const c of this.group.children) {
      if (c instanceof THREE.DirectionalLight) c.target.position.set(x, 1.2, 0);
    }
  }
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

/** The idle 3D subject of the selection screens: a team's starting five in its arena, or one player. */
class Showcase {
  readonly group = new THREE.Group();
  private chars: Character[] = [];
  private arena: Arena | null = null;
  private arenaTeam: TeamDef | null = null;
  private studio: Studio | null = null;
  private key = '';
  solo = false;
  /** Landscape layouts keep the subject clear of the menu on the left (see the showcase camera). */
  get offsetX() {
    return 0;
  }

  constructor(private scene: THREE.Scene, private mobile: boolean) {}

  show(o: ShowcaseScene) {
    if (o.key === this.key) return;
    this.key = o.key;
    for (const c of this.chars) {
      this.group.remove(c.root);
      c.dispose();
    }
    this.chars = [];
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

  update(dt: number, t: number) {
    for (const [i, c] of this.chars.entries()) {
      // Rotate idle variations occasionally.
      if (Math.floor(t / 4 + i) !== Math.floor((t - dt) / 4 + i)) {
        const states = this.solo ? (['idle', 'defense', 'idle', 'celebrate', 'idle'] as const) : (['idle', 'idleBall', 'defense', 'celebrate', 'dribble'] as const);
        c.setState(states[(Math.floor(t / 4) + i) % states.length]);
      }
      c.update(dt, c.state === 'dribble' ? 0.15 : 0);
    }
    if (this.arena && this.arena.group.parent) this.arena.update(t);
  }

  clear() {
    this.scene.remove(this.group);
    this.group.clear();
    for (const c of this.chars) c.dispose();
    this.chars = [];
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

  private toShowcase(dist: number) {
    if (this.mode !== 'showcase') {
      this.stopScene();
      this.mode = 'showcase';
      this.camera.mode = 'showcase';
    }
    this.camera.showcaseDist = dist;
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
      this.showcase.update(dt, t);
      this.camera.update(dt, new THREE.Vector3(this.showcase.offsetX, 0, 0), t);
    }
    fx.update(dt);
    this.current?.update?.(dt, t);
  }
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
