/**
 * Every 3D asset in the game, built with the game's own code. The catalog renders each one,
 * measures it (see inspect.ts) and links to where it is made, so the listing can never drift from
 * what the game actually draws.
 */
import * as THREE from 'three';
import { Arena } from '../engine/arena.ts';
import { Ball, type BallStyle } from '../engine/ball.ts';
import { Character } from '../engine/character.ts';
import * as P from '../engine/props.ts';
import { teamLogoCanvas } from '../data/logos.ts';
import { TEAMS, type TeamDef } from '../data/teams.ts';
import arenaSrc from '../engine/arena.ts?raw';
import crowdSrc from '../engine/crowd.ts?raw';
import crowdLayoutSrc from '../engine/crowdLayout.ts?raw';
import ballSrc from '../engine/ball.ts?raw';
import bodySrc from '../engine/body.ts?raw';
import characterSrc from '../engine/character.ts?raw';
import jerseySrc from '../engine/jersey.ts?raw';
import propsSrc from '../engine/props.ts?raw';
import logosSrc from '../data/logos.ts?raw';
import teamsSrc from '../data/teams.ts?raw';

export const REPO = 'https://github.com/ariFialkov/ball-is-life/blob/main/';

/** Source text by repo path, for line links and code excerpts. */
export const SOURCES: Record<string, string> = {
  'src/engine/arena.ts': arenaSrc,
  'src/engine/crowd.ts': crowdSrc,
  'src/engine/crowdLayout.ts': crowdLayoutSrc,
  'src/engine/ball.ts': ballSrc,
  'src/engine/body.ts': bodySrc,
  'src/engine/character.ts': characterSrc,
  'src/engine/jersey.ts': jerseySrc,
  'src/engine/props.ts': propsSrc,
  'src/data/logos.ts': logosSrc,
  'src/data/teams.ts': teamsSrc,
};

export type Category = 'Arena' | 'Players' | 'Kits' | 'Balls' | 'Contest props' | 'Textures';
export const CATEGORIES: Category[] = ['Arena', 'Players', 'Kits', 'Balls', 'Contest props', 'Textures'];

export interface BuildCtx {
  /** The preview team (team-coloured assets are built in its colours). */
  team: TeamDef;
  /** A second team (the away side of the crowd). */
  away: TeamDef;
}

export interface Built {
  object: THREE.Object3D;
  /** Players: the character, so the viewer can pose and animate it. */
  character?: Character;
  /** Shared resources the catalog must not dispose (cached textures). */
  shared?: boolean;
  /** Called every frame in the viewer. */
  tick?: (dt: number, t: number) => void;
}

export interface SourceRef {
  file: string;
  /** Text that starts the definition (its line is looked up in the source). */
  symbol: string;
  label: string;
}

export interface AssetDef {
  id: string;
  name: string;
  category: Category;
  tags: string[];
  /** Built in the preview team's colours (changes with the team picker). */
  teamColored: boolean;
  /** Bound to one team (kits). */
  team?: TeamDef;
  description: string;
  /** Where and how to reskin it. */
  reskin: string;
  sources: SourceRef[];
  /** Thumbnail camera direction (from the object toward the camera). */
  view?: [number, number, number];
  /** Named children left out of the framing (e.g. the roof plane). */
  frameIgnore?: string[];
  build?: (ctx: BuildCtx) => Built;
  /** 2D textures (crests): the canvas itself. */
  image?: (ctx: BuildCtx) => HTMLCanvasElement;
  /** In-game uses of a texture. */
  usedOn?: string;
}

// --- Helpers ----------------------------------------------------------------------------------

const detach = (o: THREE.Object3D) => {
  o.parent?.remove(o);
  return o;
};

/** Build an arena and keep only one named part (the rest is disposed by the caller's GC). */
function arenaPart(ctx: BuildCtx, name: string | null): Built {
  const a = new Arena({ homeTeam: ctx.team, awayTeam: ctx.away, mobile: false });
  a.drawJumbotron({ abbr: ctx.team.abbr, score: 88, color: ctx.team.colors.primary }, { abbr: ctx.away.abbr, score: 84, color: ctx.away.colors.primary }, '2:14', 'Q4  ·  SHOT 9');
  const obj = name ? detach(a.group.getObjectByName(name)!) : a.group;
  return { object: obj, tick: (_dt, t) => a.update(t) };
}

/** A posed player in a team kit. */
function player(def: TeamDef['roster'][number], kit: TeamDef['kits']['home'], state: 'idle' | 'idleBall' | 'run' | 'dribble' | 'defense' = 'idle'): Built {
  const c = new Character(def, kit);
  c.setState(state);
  for (let i = 0; i < 40; i++) c.update(1 / 60, state === 'run' ? 0.8 : 0);
  return { object: c.root, character: c, tick: (dt) => c.update(dt, c.state === 'run' || c.state === 'dribble' ? 0.7 : 0) };
}

const src = (file: string, symbol: string, label = symbol): SourceRef => ({ file, symbol, label });

// --- Registry ---------------------------------------------------------------------------------

const ARENA_RESKIN =
  'All arena geometry is generated in Arena (engine/arena.ts) from regulation court constants (engine/constants.ts). Team colours come from TeamDef.colors (data/teams.ts). Textures are painted on canvases at runtime: replace the canvas painting to restyle, or load an image into the same CanvasTexture slot.';

const assets: AssetDef[] = [
  {
    id: 'arena',
    name: 'Arena (complete)',
    category: 'Arena',
    tags: ['scene', 'composite', 'court', 'hoops', 'stands', 'crowd', 'lights', 'jumbotron'],
    teamColored: true,
    description: "The whole home arena as the game builds it for a match: court, both hoops, stands and upper-deck band, the instanced crowd, the jumbotron, ad boards and the lighting rig. Every part is a named child (getObjectByName).",
    reskin: ARENA_RESKIN,
    sources: [src('src/engine/arena.ts', 'export class Arena', 'Arena')],
    view: [0.9, 0.75, 1.0],
    frameIgnore: ['roof', 'lights'],
    build: (ctx) => arenaPart(ctx, null),
  },
  {
    id: 'court',
    name: 'Court floor',
    category: 'Arena',
    tags: ['floor', 'hardwood', 'lines', 'paint', 'logo', 'apron', 'canvas texture'],
    teamColored: true,
    description: 'Regulation 28.65 x 15.24 m hardwood in two layers, running FLOOR_OUT = 1.8 m past the lines all round. The wood: strips 12.5 cm wide (wider than real, so they read from the game camera) running the length of the court, boards of random lengths (1.2 to 3.8 m) with staggered joints, each its own shade with its own grain, on a seamless 8 m tile. Over it, a transparent layer with the stained out-of-bounds strip (the arena\'s border stain, or the team colour) so the boundary is plain to see, the court lines, team-coloured keys, the centre-court crest, the sideline wordmarks out on the strip, and any stain inside (two-tone three-point areas). Every arena has its own floor: the wood (maple, honey, blond, walnut, cherry, smoked, driftwood) and the layout (plain, a stained border, two-tone, or parquet blocks). Beyond the strip, the apron is a separate plane in the team secondary colour.',
    reskin: 'The wood: woodTexture in engine/floor.ts (a tiling texture WOOD_TILE = 8 m square, 2048 px, 1024 on phones; BOARD_W the strip width); which wood and layout each arena has: FLOORS in the same file. The markings: Arena.buildFloor (a 2048 px wide transparent canvas mapped 1:1 onto court + FLOOR_OUT all round, px per metre = 2048 / 32.25; keep the line positions, they match the physics). The apron colour is TeamDef.colors.secondary x 0.55.',
    sources: [src('src/engine/arena.ts', 'private buildFloor', 'Arena.buildFloor'), src('src/engine/floor.ts', 'export function woodTexture', 'woodTexture'), src('src/engine/floor.ts', 'const FLOORS', 'FLOORS')],
    view: [0.35, 1.0, 0.55],
    build: (ctx) => arenaPart(ctx, 'court'),
  },
  {
    id: 'hoop',
    name: 'Hoop assembly',
    category: 'Arena',
    tags: ['backboard', 'rim', 'net', 'stanchion', 'pad', 'basket'],
    teamColored: true,
    description: 'One basket: glass backboard (physical material) with frame and shooter square, the rim (torus) and bracket, a line-segment net (animated in play), and the stanchion post, arm and team-coloured padding. Two are built, mirrored (hoopEast / hoopWest).',
    reskin: 'Arena.buildHoop. Rim, backboard and net sizes are regulation and used by the ball physics (RIM_R, RIM_H, BACKBOARD_* in engine/constants.ts): restyle materials freely, but keep those dimensions. The pad uses TeamDef.colors.primary.',
    sources: [src('src/engine/arena.ts', 'private buildHoop', 'Arena.buildHoop'), src('src/engine/arena.ts', 'export class Arena', 'nets (animated)')],
    view: [-0.9, 0.35, 0.9],
    build: (ctx) => arenaPart(ctx, 'hoopEast'),
  },
  {
    id: 'stands',
    name: 'Stands, upper deck and scorer’s table',
    category: 'Arena',
    tags: ['seating', 'bleachers', 'facade', 'table', 'roof'],
    teamColored: true,
    description: '14 stepped rows on all four sides with aisles of stairs across them, the upper-deck facade band (team primary, slightly emissive), the scorer’s table and the dark roof plane.',
    reskin: 'Arena.buildStands. The rows and aisles are the STAND numbers in engine/crowdLayout.ts, which the crowd (separate asset) seats itself by.',
    sources: [src('src/engine/arena.ts', 'private buildStands', 'Arena.buildStands')],
    view: [0.8, 0.8, 1.0],
    frameIgnore: ['roof'],
    build: (ctx) => arenaPart(ctx, 'stands'),
  },
  {
    id: 'crowd',
    name: 'Crowd',
    category: 'Arena',
    tags: ['fans', 'seats', 'instanced', 'sprites', 'impostor', 'shader', 'animated'],
    teamColored: true,
    description:
      'Every seat in the stands (one instanced mesh, in the home colour) and a spectator in most of them. The spectators are the player models dressed as fans, drawn ahead of time from every side into sprite sheets (public/crowd); each fan is one card that faces the camera and shows the picture taken from where the camera is. Shirts are tinted per fan in home, away and plain colours; fans clap and get to their feet when the game calls Crowd.cheer.',
    reskin:
      'The fans themselves: tools/crowd (looks.ts is the cast, poses.ts how they sit and cheer, fan.ts how a player model is dressed); run node tools/crowd/bake.mjs to redraw the sheets. Sheet layout: engine/crowdLayout.ts. Seats, colours, how many fans and how they react: engine/crowd.ts.',
    sources: [src('src/engine/crowd.ts', 'export class Crowd', 'Crowd'), src('src/engine/crowdLayout.ts', 'export const CROWD', 'sheet layout'), src('src/engine/crowdLayout.ts', 'export function standSeats', 'standSeats')],
    view: [0.6, 0.9, 1.0],
    build: (ctx) => arenaPart(ctx, 'crowd'),
  },
  {
    id: 'jumbotron',
    name: 'Jumbotron',
    category: 'Arena',
    tags: ['scoreboard', 'screen', 'canvas texture', 'live'],
    teamColored: true,
    description: 'Four-sided centre-hung scoreboard 16 m up: a dark frame and four screens sharing one live canvas texture (redrawn with the score and clocks by Arena.drawJumbotron).',
    reskin: 'Frame/screens in Arena.buildJumbotron; the screen artwork is drawn every few frames by Arena.drawJumbotron (1024 x 384 canvas).',
    sources: [src('src/engine/arena.ts', 'private buildJumbotron', 'Arena.buildJumbotron'), src('src/engine/arena.ts', '  drawJumbotron(', 'Arena.drawJumbotron')],
    view: [0.9, 0.25, 1.0],
    build: (ctx) => arenaPart(ctx, 'jumbotron'),
  },
  {
    id: 'adboards',
    name: 'Courtside ad boards',
    category: 'Arena',
    tags: ['signage', 'led', 'canvas texture', 'emissive'],
    teamColored: true,
    description: 'LED-style boards around the court (two sides, two ends) sharing a 2048 x 128 canvas of repeating slogans in the team colours, emissive so they glow.',
    reskin: 'Arena.buildAdBoards: edit the words array or replace the canvas painting. The texture repeats horizontally (RepeatWrapping).',
    sources: [src('src/engine/arena.ts', 'private buildAdBoards', 'Arena.buildAdBoards')],
    view: [0.5, 0.6, 1.0],
    build: (ctx) => arenaPart(ctx, 'adBoards'),
  },
  {
    id: 'lights',
    name: 'Lighting rig',
    category: 'Arena',
    tags: ['lights', 'shadows', 'spotlights', 'hemisphere', 'directional'],
    teamColored: false,
    description: 'Hemisphere fill, a shadow-casting key light, a cool fill light and four decorative spotlights over the court. Shown over the court floor with light helpers.',
    reskin: 'Arena.buildLights. The key light’s shadow camera is fitted to the court; mobile uses a 1024 shadow map and dimmer spots.',
    sources: [src('src/engine/arena.ts', 'private buildLights', 'Arena.buildLights')],
    view: [0.7, 0.9, 1.0],
    build: (ctx) => {
      const a = new Arena({ homeTeam: ctx.team, mobile: false });
      const g = new THREE.Group();
      const lights = detach(a.group.getObjectByName('lights')!);
      g.add(detach(a.group.getObjectByName('court')!), lights);
      lights.traverse((o) => {
        if (o instanceof THREE.SpotLight) g.add(new THREE.SpotLightHelper(o, 0xffd166));
        if (o instanceof THREE.DirectionalLight) g.add(new THREE.DirectionalLightHelper(o, 2, 0x38ff7a));
      });
      g.userData.ownLights = true;
      return { object: g };
    },
  },
  {
    id: 'player-rig',
    name: 'Player body and skeleton',
    category: 'Players',
    tags: ['character', 'skinned', 'rig', 'bones', 'body', 'jersey', 'shorts'],
    teamColored: true,
    description: 'Every player is a sculpted body and a sculpted head on the game\'s skeleton: 17 posed bones plus 12 helper bones that follow them. The body is one mesh with one painted texture (a white kit on dark skin) which the shader repaints in the team\'s colours and the player\'s skin tone, with the team name, number and surname projected on. There are five bodies (by position and height) and five heads (by hair style). On the court all animation is made by code (engine/character.ts); the menus also play a few baked clips (standing idles and a dribble on the spot).',
    reskin: 'Models: public/models (bodies at two levels of detail, heads) with their rest poses, bind matrices and kit measurements in engine/models/data.json; loading, the kit and skin shader and the eyes are in engine/models/playerModels.ts. A new body must be skinned to the bone order in RIG_BONES (engine/body.ts). Skin tones: SKIN_TONES in body.ts. Menu idles: tools/anim/bake.mjs.',
    sources: [src('src/engine/models/playerModels.ts', 'export function buildModelBody', 'buildModelBody'), src('src/engine/body.ts', 'export function buildBody', 'buildBody'), src('src/engine/body.ts', 'export const SKELETON_BONES', 'SKELETON_BONES'), src('src/engine/character.ts', 'export class Character', 'Character')],
    view: [0.5, 0.25, 1.0],
    build: (ctx) => player(ctx.team.roster[0], ctx.team.kits.away, 'idleBall'),
  },
  ...(['PG', 'SF', 'C'] as const).map((pos, k): AssetDef => ({
    id: `build-${pos.toLowerCase()}`,
    name: `Body build: ${pos === 'PG' ? 'guard' : pos === 'SF' ? 'wing' : 'big man'} (${pos})`,
    category: 'Players',
    tags: ['character', 'skinned', 'build', 'proportions', pos],
    teamColored: true,
    description: `The body a ${pos === 'PG' ? 'point guard' : pos === 'SF' ? 'small forward' : 'centre'} gets, at his height. The build is picked by position and height (bodyTypeFor in playerModels.ts): slighter for guards, heavier for big men.`,
    reskin: 'Which body a player gets: bodyTypeFor in engine/models/playerModels.ts. Each body brings its own rest pose (data.json), which the skeleton is built to.',
    sources: [src('src/engine/models/playerModels.ts', 'export function bodyTypeFor', 'bodyTypeFor')],
    view: [0.5, 0.2, 1.0],
    build: (ctx) => player(ctx.team.roster.find((p) => p.pos === pos) ?? ctx.team.roster[k], ctx.team.kits.home, 'idle'),
  })),
  ...TEAMS.flatMap((t) =>
    (['home', 'away'] as const).map(
      (side): AssetDef => ({
        id: `kit-${t.id}-${side}`,
        name: `${t.city} ${t.name} · ${side} kit`,
        category: 'Kits',
        tags: ['uniform', 'jersey', 'shorts', side, t.abbr, t.city, t.name, 'canvas texture'],
        teamColored: false,
        team: t,
        description: `${t.city} ${t.name} ${side} uniform on a player: jersey ${t.kits[side].jersey}, trim ${t.kits[side].trim}, shorts ${t.kits[side].shorts}, numbers ${t.kits[side].number}. The body's white kit is repainted in these colours by the shader, and the team name, number and surname are painted on a canvas and projected onto the chest and back.`,
        reskin: `Kit colours: kits.${side} in data/teams.ts (buildTeam). Lettering: paintKitDecal in engine/jersey.ts (one canvas, the front on its left half and the back on its right). How the colours are laid onto the body's own texture: the body shader in engine/models/playerModels.ts. (paintJersey / paintShorts paint the kit of the built-in players, drawn only if the models cannot be loaded.)`,
        sources: [src('src/engine/jersey.ts', 'export function paintKitDecal', 'paintKitDecal'), src('src/engine/models/playerModels.ts', 'export function buildModelBody', 'buildModelBody'), src('src/data/teams.ts', 'kits: {', 'TeamDef.kits')],
        view: [0.35, 0.18, 1.0],
        build: () => player(t.roster[0], t.kits[side], 'idle'),
      }),
    ),
  ),
  ...(
    [
      ['standard', 'Game ball', 'The match ball: orange pebbled leather with black channels, painted on a 512 x 256 equirectangular canvas.'],
      ['money', 'Money ball', 'The 3-Point Contest money ball (worth 2): red, white and blue panels.'],
      ['starry', 'Starry ball', 'The 3-Point Contest “starry” ball (the last rack’s bonus ball).'],
    ] as [BallStyle, string, string][]
  ).map(
    ([style, name, description]): AssetDef => ({
      id: `ball-${style}`,
      name,
      category: 'Balls',
      tags: ['ball', 'sphere', 'canvas texture', style],
      teamColored: false,
      description: `${description} Radius 0.121 m (BALL_R), 24 x 18 segment sphere, with a separate soft shadow disc.`,
      reskin: 'makeBallTexture / paintContestBall in engine/ball.ts paint the 512 x 256 texture (equirectangular: u around, v pole to pole). Keep BALL_R: the physics uses it.',
      sources: [src('src/engine/ball.ts', 'export class Ball', 'Ball'), src('src/engine/ball.ts', style === 'standard' ? 'function makeBallTexture' : 'function paintContestBall', style === 'standard' ? 'makeBallTexture' : 'paintContestBall')],
      view: [0.6, 0.5, 1.0],
      build: () => {
        const b = new Ball(style);
        return { object: b.mesh, shared: true };
      },
    }),
  ),
  ...(
    [
      ['chair', 'Slalom chair', 'Skills Challenge chair to dribble around (team-coloured seat and back).', true, (ctx: BuildCtx) => P.makeChair(ctx.team), 'makeChair', ['seat', 'skills', 'obstacle'], [0.8, 0.6, 1]],
      ['cone', 'Slalom cone', 'Small orange cone beside each slalom chair.', false, () => P.makeCone(), 'makeCone', ['cone', 'skills', 'obstacle'], [0.7, 0.5, 1]],
      ['pylon', 'Crossover pylon', 'Tall banded pylon for the second-half crossover drill.', false, () => P.makePylon(), 'makePylon', ['cone', 'skills', 'obstacle'], [0.7, 0.5, 1]],
      ['pass-target', 'Chest-pass target', 'Red ring with two bullseye rings on a weighted stand; the chest pass has to go through it.', false, () => P.makePassTarget(P.PASS_TARGET_H), 'makePassTarget', ['target', 'ring', 'skills'], [0.5, 0.35, 1]],
      ['bounce-target', 'Bounce-pass target', 'Low cyan ring on two legs; the bounce pass comes up through it.', false, () => P.makeBounceTarget(P.BOUNCE_TARGET_H), 'makeBounceTarget', ['target', 'ring', 'skills'], [0.5, 0.4, 1]],
      ['gate-arrow', 'Gate arrow', 'Big cyan chevron on the floor showing which side of a chair or pylon to go round.', false, () => P.makeGateArrow(), 'makeGateArrow', ['decal', 'floor', 'guide', 'skills'], [0.2, 1, 0.5]],
      ['route-chevron', 'Route chevron', 'Small chevron of the painted route (one leg per stage, lit when it is that stage).', false, () => P.makeRouteChevron(), 'makeRouteChevron', ['decal', 'floor', 'guide', 'skills'], [0.2, 1, 0.5]],
      ['spot-marker', 'Spot marker', 'Green floor ring marking a passing or shooting spot.', false, () => P.makeSpotMarker(), 'makeSpotMarker', ['decal', 'floor', 'guide', 'skills'], [0.2, 1, 0.6]],
      ['logo-circle', 'Logo-three circle', 'Big painted circle on the logo-three spot (team colour).', true, (ctx: BuildCtx) => P.makeLogoCircle(ctx.team), 'makeLogoCircle', ['decal', 'floor', 'skills'], [0.2, 1, 0.6]],
      ['beacon', 'Objective beacon', 'Pulsing column of light on the next Skills Challenge objective.', false, () => P.makeBeacon(), 'makeBeacon', ['fx', 'guide', 'skills', 'transparent'], [0.7, 0.4, 1]],
      ['station-sign', 'Station sign', 'Camera-facing sprite sign for each station (number badge + title, 512 x 128 canvas).', true, (ctx: BuildCtx) => P.makeSign('1', 'CHAIRS', ctx.team.colors.primary), 'makeSign', ['sprite', 'sign', 'skills', 'canvas texture'], [0, 0, 1]],
      ['ball-rack', '3-point ball rack', 'Rack holding five balls at each 3-Point Contest station (team-coloured top).', true, (ctx: BuildCtx) => P.makeBallRack(ctx.team, 1.45), 'makeBallRack', ['rack', '3-point', 'stand'], [0.6, 0.6, 1]],
      ['money-stand', 'Money-ball stand', 'Short stand for the money ball between the racks.', true, (ctx: BuildCtx) => P.makeBallRack(ctx.team, 0.45), 'makeBallRack', ['rack', '3-point', 'stand'], [0.6, 0.6, 1]],
      ['trophy', 'Championship trophy', 'Gold cup with a handle either side and a gold basketball in it, held by the handles. Seen in the Playoffs film on the main menu (tools/menu-video), where the captain lifts it.', false, () => P.makeTrophy(), 'makeTrophy', ['trophy', 'cup', 'playoffs', 'menu film'], [0.5, 0.3, 1]],
      ['trophy-stand', 'Trophy stand', 'The slim column the trophy waits on before it is lifted (trimmed in the team\'s second colour).', true, (ctx: BuildCtx) => P.makeTrophyStand(ctx.team, 0.63), 'makeTrophyStand', ['stand', 'playoffs', 'menu film'], [0.6, 0.4, 1]],
    ] as [string, string, string, boolean, (ctx: BuildCtx) => THREE.Object3D, string, string[], [number, number, number]][]
  ).map(
    ([id, name, description, teamColored, make, fn, tags, view]): AssetDef => ({
      id: `prop-${id}`,
      name,
      category: 'Contest props',
      tags: [...tags, 'all-star', 'prop'],
      teamColored,
      description,
      reskin: `Factory ${fn} in engine/props.ts (used by the contests, which only place it). Built in its own local frame: feet on y = 0, facing +Z.`,
      sources: [src('src/engine/props.ts', `export function ${fn}`, fn)],
      view,
      build: (ctx) => ({ object: make(ctx) }),
    }),
  ),
  ...TEAMS.map(
    (t): AssetDef => ({
      id: `crest-${t.id}`,
      name: `${t.city} ${t.name} crest`,
      category: 'Textures',
      tags: ['logo', 'crest', 'badge', '2d', t.abbr, t.city, t.name],
      teamColored: false,
      team: t,
      description: `Procedural crest for the ${t.city} ${t.name} (${t.abbr}): shield, motif and abbreviation in ${t.colors.primary} / ${t.colors.secondary}.`,
      reskin: 'drawLogo / drawMotif in data/logos.ts draw the crest at any size. To use artwork instead, return an image from teamLogoCanvas (every use goes through it or drawLogo).',
      usedOn: 'Centre court (court texture), jersey chest, HUD score bug, menus and results screens.',
      sources: [src('src/data/logos.ts', 'export function drawLogo', 'drawLogo'), src('src/data/logos.ts', 'export function drawMotif', 'drawMotif')],
      image: () => teamLogoCanvas(t, 512),
    }),
  ),
];

export const ASSETS = assets;

/** 1-based line of a definition in its source file (0 if not found). */
export function sourceLine(ref: SourceRef): number {
  const text = SOURCES[ref.file];
  if (!text) return 0;
  const i = text.indexOf(ref.symbol);
  return i < 0 ? 0 : text.slice(0, i).split('\n').length;
}

/** The definition's code: from its line to the end of the block (by brace depth), capped. */
export function sourceExcerpt(ref: SourceRef, maxLines = 90): string {
  const text = SOURCES[ref.file];
  const line = sourceLine(ref);
  if (!text || !line) return '';
  const lines = text.split('\n');
  const out: string[] = [];
  let depth = 0;
  let opened = false;
  for (let i = line - 1; i < lines.length && out.length < maxLines; i++) {
    out.push(lines[i]);
    for (const ch of lines[i]) {
      if (ch === '{') {
        depth++;
        opened = true;
      } else if (ch === '}') depth--;
    }
    if (opened && depth <= 0) break;
  }
  return out.join('\n');
}
