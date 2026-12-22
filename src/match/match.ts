import { choose, clockUrgency, dietLean, jumperChance, newShotBook, noteShot, playerLean, rimChance, zoneLean, zoneOf, type Lean, type Option, type ShotBook, type Zone } from './brain.ts';
import { newStreak, streakPlay, streakShot, streakTick, type Streak, type StreakPlay, type StreakState } from './streak.ts';
export type { Streak, StreakState } from './streak.ts';
import * as THREE from 'three';
import type { MatchScript } from '../core/script.ts';
import { Rng, clamp, lerp } from '../core/rng.ts';
import type { PlayerDef, TeamDef } from '../data/teams.ts';
import { Arena } from '../engine/arena.ts';
import { Ball } from '../engine/ball.ts';
import { CameraRig } from '../engine/camera.ts';
import { Character, LAYUP_CLUTCH_DUR, LAYUP_CLUTCH_REL } from '../engine/character.ts';
import { APRON, BALL_R, FT_LINE_DIST, GRAVITY, HALF_L, HALF_W, KEY_W, PLAYER_RADIUS, RIM_H, RIM_R, RIM_X, SPRINT_SPEED, THREE_CORNER_Z, THREE_R, WALK_SPEED } from '../engine/constants.ts';
import type { Input, InputState } from '../engine/input.ts';
import { audio } from '../engine/audio.ts';
import { ballSound, Countdown, Feet } from './courtSounds.ts';
import { Director } from './director.ts';
import { duelCritical, duelMayScore, duelShot, duelSwing, duelUse, duelWarm, type DuelSide } from './duel.ts';
import { cancelHang, dunkBallPos, evalDunk, newDunkFrame, planDunk, type DunkContext, type DunkFrame, type DunkPlan } from './dunk.ts';

export interface Stats {
  pts: number;
  ast: number;
  reb: number;
  stl: number;
  blk: number;
  fga: number;
  fgm: number;
  tpa: number;
  tpm: number;
  to: number;
  /** Free throws attempted / made, and personal fouls. */
  fta: number;
  ftm: number;
  pf: number;
}

/** On fire or ice cold: see streak.ts. How much a streak moves his shooting ratings: */
export const STREAK_BOOST = 0.08;

const emptyStats = (): Stats => ({ pts: 0, ast: 0, reb: 0, stl: 0, blk: 0, fga: 0, fgm: 0, tpa: 0, tpm: 0, to: 0, fta: 0, ftm: 0, pf: 0 });

type ActionType = 'none' | 'shoot' | 'fake' | 'layup' | 'dunk' | 'pass' | 'block' | 'steal' | 'catch';

/**
 * How a block goes, from how the defender is turned and moving relative to the shooter when he
 * goes up (see planBlock): straight up; a lunge out at him (running at him); a turnaround (his back
 * to him, coming toward him: he spins in the air, head first); a side reach (side-on to him, coming
 * toward him: the body stays side-on and the near arm goes up and out, the longest reach of all).
 */
export type BlockKind = 'up' | 'lunge' | 'turn' | 'side';
export interface BlockPlan {
  kind: BlockKind;
  /** The arm that goes for the ball: +1 the r-bone side (local +X), -1 the l. */
  hand: 1 | -1;
  /** Horizontal velocity carried into the jump (m/s), dying away through the flight. */
  carry: THREE.Vector3;
  /** How far out from his body the contesting hand gets (m). */
  reach: number;
  /** What he is blocking: the shooter (null: the ball, going up for a rebound). */
  target: Athlete | null;
}
/** How far out each kind of block reaches (m), and how much it adds to the chance of a block. */
const BLOCK_REACH: Record<BlockKind, number> = { up: 0.55, lunge: 0.65, turn: 0.5, side: 0.95 };
const BLOCK_EDGE: Record<BlockKind, number> = { up: 1, lunge: 1.1, turn: 0.85, side: 1 };
/** A block is in the air with the hand up from BLOCK_ON to BLOCK_OFF seconds in, best at BLOCK_PEAK (the hand up, near the top of the jump). */
const BLOCK_ON = 0.1;
const BLOCK_PEAK = 0.38;
const BLOCK_OFF = 0.72;
export type PassStyle = 'chest' | 'bounce' | 'lob';
export type MoveKind = 'cross' | 'legs' | 'behind' | 'spin' | 'hesi' | 'stepback';
type Mods = ReturnType<Director['mods']>;

interface Action {
  type: ActionType;
  t: number;
  dur: number;
  /** for shots: time the button was released (user), or scripted release */
  releaseAt: number;
  released: boolean;
  quality: number;
  target?: Athlete;
  dir?: THREE.Vector3;
  passStyle?: PassStyle;
  /** Jump shot fading away from the basket (0..1): drifts back, separates from the defender, harder to make. */
  fade?: number;
  /** A pump fake that got a defender off his feet. */
  bit?: boolean;
  /** Off-balance jumper, sprinting across the rim (-1..1, sign = drift toward the r-bone side). Harder than a fadeaway. */
  offBalance?: number;
  /** Turnaround jumper, sprinting with his back to the rim (0..1): spins in the air. The hardest jumper. */
  turn?: number;
  /** Floater, going at the rim and pulling up just short of a layup (0..1): one hand, high and soft. */
  floater?: number;
  /** A person's jumper: green window half-width (s), fixed when he rises up. */
  greenW?: number;
  /** Released inside the green window: it goes in (unless blocked). */
  greened?: boolean;
  /** A dunk's plan (variation, path, timing). */
  dunk?: DunkPlan;
  /** A free throw (a jumper with no jump, uncontested, worth one). */
  ft?: boolean;
  /** A block's plan (kind, arm, carry, reach). */
  block?: BlockPlan;
  /** An alley-oop dunk: he went up without the ball, to catch a lob on the way up. */
  oop?: boolean;
  /** The lob never got to his hands: he comes straight down. */
  oopMissed?: boolean;
  /** How well the alley-oop lob was timed and placed (0..1): sets how likely the slam goes down. */
  oopQ?: number;
  /** A dunk that met a defender at the rim and turned into a layup in the air (a harder finish). */
  adjusted?: boolean;
}

/** A lob thrown for an alley-oop: where and when the receiver leaves the floor, and where he catches it. */
interface OopPlan {
  plan: DunkPlan;
  /** Takeoff run ends here (ground), at `startAt`; the ball meets his hands at `catchPt` at `arriveAt`. */
  start: THREE.Vector3;
  startAt: number;
  catchPt: THREE.Vector3;
  arriveAt: number;
  flight: number;
  /** How good a lob this is (see gradeOop): its accuracy, the catch and the finish all follow it. */
  q: number;
  verdict: OopVerdict;
}

export type OopVerdict = 'perfect' | 'good' | 'early' | 'late' | 'contested' | 'flat';

/** Within this (s) of the ideal lead the lob is perfectly timed; by OOP_SPAN it is off altogether. */
export const OOP_SWEET = 0.06;
export const OOP_SPAN = 0.36;

/**
 * Grade an alley-oop lob as it leaves the passer's hand (0..1, the factors multiply):
 * - timing: `lead` is how long the run-up and the rise take him to get his hands to the catch,
 *   `ideal` the hang a lob from there wants. Much longer and it was thrown early (a long, floaty
 *   lob the defense recovers on); shorter and it was late (he gets there first and has to wait,
 *   killing his momentum);
 * - momentum: a man flying at the rim rises for it, one standing under it barely gets up;
 * - a defender near his takeoff or the catch;
 * - the passer's touch.
 */
export function gradeOop(g: { lead: number; ideal: number; toward: number; vTop: number; defDist: number; pass: number }): { q: number; verdict: OopVerdict } {
  const e = g.lead - g.ideal;
  const k = clamp((Math.abs(e) - OOP_SWEET) / (OOP_SPAN - OOP_SWEET), 0, 1);
  const tq = 1 - k * k * (3 - 2 * k);
  const mq = 0.45 + 0.55 * clamp(g.toward / (0.75 * g.vTop), 0, 1);
  const dq = 0.3 + 0.7 * clamp((g.defDist - 0.8) / 1.8, 0, 1);
  const pq = 0.82 + 0.18 * clamp((g.pass - 60) / 35, 0, 1);
  const q = tq * mq * dq * pq;
  let verdict: OopVerdict;
  if (q > 0.8) verdict = 'perfect';
  else if (q > 0.62) verdict = 'good';
  else {
    const worst = Math.min(tq, mq, dq);
    verdict = worst === tq ? (e > 0 ? 'early' : 'late') : worst === dq ? 'contested' : 'flat';
  }
  return { q, verdict };
}

/** How far (m) an alley-oop lob of grade `q` misses its mark, per axis (gaussian spread). */
export const oopSpread = (q: number) => 0.04 + 0.42 * (1 - q);

/** The chance a lob that reaches his hands `err` (m) off the ideal spot is knocked off them instead. */
export const oopFumble = (err: number) => clamp((err - 0.1) / 0.25, 0, 1) * 0.85;

/**
 * A dribble move in progress. Hands use the rig convention: +1 is the side of
 * the r-bones (the player's local +X), -1 the other side.
 */
interface DribbleMove {
  kind: MoveKind;
  t: number;
  dur: number;
  from: 1 | -1;
  to: 1 | -1;
  /** World-space direction of the move's burst. */
  dir: THREE.Vector3;
  /** Facing when the move started (held during the move). */
  facing: number;
  /** Spin moves: +1 / -1 full turn of the body. */
  spin: number;
  /** Automatic hand switch while driving: no burst, normal steering continues. */
  auto: boolean;
  /** Where the ball was as a hand switch began (his own frame). */
  ball0?: THREE.Vector3;
  /** How fast it was going then (his own frame): the move takes it on from that, no lurch. */
  vel0?: THREE.Vector3;
}

export type InboundReason = 'score' | 'oob' | 'violation' | 'period' | 'sub' | 'foul';

export interface InboundState {
  team: 0 | 1;
  /** Where the inbounder stands, just outside the line. */
  spot: THREE.Vector3;
  /** Unit vector pointing from the spot into the court. */
  inward: THREE.Vector3;
  reason: InboundReason;
  inbounder: Athlete;
  receiver: Athlete;
  /** Seconds since the inbounder took the ball. */
  t: number;
  /** The user picks the throw-in (their team, not after a made basket). */
  manual: boolean;
  /** When the AI (or the timeout for a user) throws it in. */
  passAt: number;
  /** Phase offset for the receiver's V-cut. */
  cut: number;
}

export interface Athlete {
  /** This frame's dunk evaluation (while dunking). */
  dunkFrame?: DunkFrame;
  /** Where his hands met the ball on the catch (offset from his feet, world axes), pulled in to the chest from there. */
  catchFrom?: { x: number; y: number; z: number };
  /** Running to take off for an alley-oop lob that is in the air. */
  oop?: OopPlan | null;
  team: 0 | 1;
  slot: number;
  def: PlayerDef;
  char: Character;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  facing: number;
  /** Smoothed body yaw (the facing the character actually shows). */
  yaw: number;
  target: THREE.Vector3;
  action: Action;
  cooldown: number;
  stunned: number;
  decisionTimer: number;
  cutTimer: number;
  cutting: boolean;
  /** Off the ball: posting up on the low block, asking for it. */
  posting: boolean;
  driving: boolean;
  stats: Stats;
  /** His shooting run this game: makes in a row, misses in a row (and the bad ones), and whether he is on fire or ice cold. */
  streak: Streak;
  /** What he leans toward on offence (see brain.ts). */
  lean: Lean;
  /** When he last read the help on a drive (he reads it once a drive). */
  driveReadAt: number;
  onCourt: boolean;
  isUser: boolean;
  lastCatch: number;
  sprint: boolean;
  /** Which hand the ball is in while dribbling (+1 = r-bone side). */
  ballHand: 1 | -1;
  move: DribbleMove | null;
  handSwitchCd: number;
  lastMoveEnd: number;
  /** Seconds the user has been pushing straight out of bounds. */
  oobPush: number;
  /** The soft boundary wall has given way (the player forced their way out). */
  breakout: boolean;
  /** Reaction delay after a change of possession, so players do not all move in lockstep. */
  reactAt: number;
  /** Ball screen: going to set it (spot), set until a time, or reading it afterwards. */
  screen: ScreenState | null;
  /** Bit on a pump fake: in the air (or landing) and out of the play until this time. */
  bitUntil?: number;
  /** Recent reach-ins (decays): hacking away gets sloppier and the refs start calling it. */
  reachHeat?: number;
}

/** A trip to the line after a foul in the bonus. */
export interface FreeThrowState {
  shooter: Athlete;
  team: 0 | 1;
  /** Free throws awarded, and which one is up (0-based). */
  total: number;
  index: number;
  made: number;
  /** walk: players going to their spots; ready: the shooter has the ball; flight: the shot is up. */
  stage: 'walk' | 'ready' | 'flight';
  /** Seconds in this stage. */
  t: number;
}

type ScreenRead = 'roll' | 'pop' | 'clear';

interface ScreenState {
  phase: 'going' | 'set' | 'read';
  /** Who the screen is for (the ball handler). */
  for: Athlete | null;
  spot: THREE.Vector3;
  until: number;
  used: boolean;
  read: ScreenRead | null;
  /** Set by the user (they control when it ends). */
  manual: boolean;
  /** Which of the screener's shoulders the ball handler goes around (fixed when he starts). */
  side?: 1 | -1;
}

/**
 * A side bet's duel (see duel.ts): one of the player's men against one of theirs, on points, decided
 * when the quarter it was taken in ends.
 */
export interface Duel {
  a: Athlete;
  b: Athlete;
  /** The period it is decided at the end of. */
  period: number;
  /**
   * Who the platform's result needs on top: 'a' (A strictly ahead: the bet hits) or 'b' (A level or
   * behind); null while the bet is being placed.
   */
  need: DuelSide | null;
  /** How it stood when it was decided. */
  result: { a: number; b: number; won: boolean } | null;
}

export interface MatchEvent {
  type: 'score' | 'miss' | 'block' | 'steal' | 'turnover' | 'rebound' | 'shotclock' | 'oob' | 'period' | 'end' | 'green' | 'dunk' | 'assist' | 'tip' | 'sub' | 'foul' | 'ft' | 'call' | 'streak' | 'duel';
  /** 'streak': a player going on fire ('hot'), ice cold ('cold'), or back to normal (null) from `was`. */
  streak?: StreakState;
  was?: StreakState;
  team: 0 | 1;
  text: string;
  points?: number;
  athlete?: Athlete;
  /** A miss that never touched the rim. */
  air?: boolean;
  /** 'call' events (for the commentary, never shown): what happened. */
  kind?: 'shot' | 'ankles' | 'pumpfake' | 'catch' | 'move' | 'stepback' | 'screen';
  /** The defender on the wrong end of it (ankles, pump fake, step-back). */
  victim?: Athlete;
  /** A pass caught: who threw it, and whether it was the throw-in. */
  from?: Athlete;
  inbound?: boolean;
  /** A dribble move starting. */
  move?: MoveKind;
  /** A shot leaving the hands. Says nothing about whether it will go in. */
  shot?: { value: 2 | 3; dist: number; dunk: boolean; layup: boolean; oop: boolean; contest: number; fade: number; floater?: boolean };
}

export interface CareerOptions {
  player: PlayerDef;
  minutesShare: number;
  /** A freak injury after this many seconds on the floor (the career ends mid-game). */
  injuryAfter?: number;
}

export interface MatchOptions {
  teams: [TeamDef, TeamDef];
  /** The predetermined script; null for free play (menu reel). */
  script: MatchScript | null;
  quarterLength: number;
  userControlled: boolean;
  homeIndex: 0 | 1;
  career?: CareerOptions;
  scene: THREE.Scene;
  camera: CameraRig;
  input: Input;
  mobile: boolean;
  seed?: string;
  /** Quick sims (menu reel) skip pauses. */
  reel?: boolean;
  /** Local co-op: two people on team 0, each on their own devices (input.players). */
  coop?: boolean;
}

/** One person playing: the athlete they control and their own button state. */
export interface UserSlot {
  id: 0 | 1;
  athlete: Athlete | null;
  /** The shoot button was pressed before this user's player had the ball: shoot on the catch while it is held. */
  shootArmed: boolean;
  /** A pass button pressed while a teammate's pass is in the air: pass on the catch (one-touch). */
  passArmed: { style: PassStyle; dir: THREE.Vector3 | null; at: number } | null;
  moveDir: THREE.Vector3;
  moveMag: number;
  /** The jumper being timed: seconds since the shot started, and the release time once let go. */
  meter: { active: boolean; t: number; fade: number; win: number; greenW: number; green: boolean; release: number | null; quality: number | null; endedAt: number };
  /** What started the current jumper: the shoot button (a quick tap is a pump fake) or the skill stick. */
  shotBy: 'button' | 'stick' | null;
  /** A pass button (chest or bounce) is held with the ball: a tap passes to the best target, a hold shows receiver icons. */
  passHold: { at: number; icons: PassIcon[]; style: PassStyle; button: IconButton } | null;
  /** Receiver icons over teammates' heads while the pass button is held (null when hidden). */
  passIcons: PassIcon[] | null;
  /** A receiver picked by tapping or clicking their icon (consumed on the next input step). */
  iconPick: Athlete | null;
  /** The screen button is held with the ball: a tap calls the best screener, a hold shows who can set it. */
  pickHold: { at: number; icons: PassIcon[] } | null;
  /** What the icons over teammates' heads pick: a receiver (chest or bounce pass held) or a screener (screen held). */
  iconKind: 'pass' | 'bounce' | 'pick';
  /** The button being held while the icons are up: letting go of it cancels. */
  iconHeld: IconButton;
}

/** A button that picks a receiver while the pass button is held (or a screener while the screen button is). */
export type IconButton = 'a' | 'b' | 'x' | 'y' | 'pick';
export interface PassIcon {
  athlete: Athlete;
  button: IconButton;
}
/** Buttons handed out to teammates, in lineup order, for icon passing (chest pass held). */
export const ICON_BUTTONS: IconButton[] = ['a', 'x', 'y', 'pick'];
/** Buttons handed out to teammates, in lineup order, for icon bounce passing (bounce pass held). */
export const BOUNCE_BUTTONS: IconButton[] = ['a', 'b', 'y', 'pick'];
/** Buttons handed out to teammates, in lineup order, for choosing who sets the screen (screen held). */
export const PICK_BUTTONS: IconButton[] = ['a', 'x', 'y', 'b'];
/** How long the pass button is held before the receiver icons show (a quicker tap is a normal pass). */
export const ICON_PASS_DELAY = 0.28;
/** Let go of the shoot button within this long (before leaving the floor) and the jumper is a pump fake. */
export const FAKE_WINDOW = 0.16;
/** How far into a pump fake the player can go into a shot, a pass or a move. */
const FAKE_RECOVER = 0.14;

/** Chance a defender leaves his feet on a pump fake, from his defense rating and the shooter's rating from there. */
export function fakeBiteChance(defRating: number, shooterRating: number): number {
  const base = clamp(0.72 - (defRating - 60) / 90, 0.2, 0.7);
  return clamp(base * clamp(shooterRating / 78, 0.7, 1.25), 0.12, 0.85);
}

/** The perfect jumper release (seconds after the shot starts). */
export const SHOT_IDEAL = 0.46;

/** Distance (m) where deep range starts, a step behind the arc: beyond it, jumpers fall off fast. */
export const DEEP_RANGE = 7.6;
/** Distance from the rim to the half-court line. */
export const HALF_COURT_DIST = RIM_X;

/**
 * Share of a normal three's make chance left at a distance (1 inside deep range): about 60% at 9m,
 * under 20% at 10.5m, ~3% at 12m and next to nothing from half court out.
 */
export function deepFactor(dist: number): number {
  return dist <= DEEP_RANGE ? 1 : Math.exp(-Math.pow((dist - DEEP_RANGE) / 2.1, 1.7));
}

/** Green window: half-width (s) around SHOT_IDEAL for an open, average jumper from normal range. */
export const GREEN_BASE = 0.02;
/** Narrowest a green window gets (about a frame either side): a green is never impossible. */
export const GREEN_MIN = 0.004;

/** How far the green window shrinks with distance: 1 in normal range, 0.3 at half court, smaller beyond. */
export function greenRange(dist: number): number {
  if (dist <= DEEP_RANGE) return 1;
  if (dist <= HALF_COURT_DIST) return 1 - (0.7 * (dist - DEEP_RANGE)) / (HALF_COURT_DIST - DEEP_RANGE);
  return Math.max(0.15, 0.3 - 0.04 * (dist - HALF_COURT_DIST));
}

/**
 * Green window half-width (s) for a person's jumper. A green always goes in (unless blocked), so it is
 * hard to hit: harder for a fadeaway, then off balance, then a turnaround, and hardest of all from half
 * court and beyond. Better shooters get a little more room; contests and the director's pressure less.
 */
export function greenWindow(o: { fade: number; offBalance: number; turn: number; floater?: number; dist: number; rating: number; contest: number; director: number }): number {
  const style = (1 - 0.3 * o.fade) * (1 - 0.45 * Math.abs(o.offBalance)) * (1 - 0.6 * o.turn) * (1 - 0.2 * (o.floater ?? 0));
  const w = GREEN_BASE * style * greenRange(o.dist) * clamp(o.rating / 80, 0.75, 1.15) * (1 - 0.45 * clamp(o.contest, 0, 1)) * clamp(o.director, 0.35, 1.25);
  return Math.max(GREEN_MIN, w);
}
/**
 * Release error that drops a jumper's timing quality to zero. Green is within 10% of it. Harder shots
 * have tighter windows: a fadeaway, then an off-balance jumper, then (tightest) a turnaround.
 */
export function shotWindow(fade: number, offBalance = 0, turn = 0, floater = 0): number {
  return 0.3 - 0.12 * fade - 0.15 * Math.abs(offBalance) - 0.18 * turn - 0.06 * floater;
}

/** The timing window of a jumper in progress. */
export function shotWindowOf(act: { fade?: number; offBalance?: number; turn?: number; floater?: number }): number {
  return shotWindow(act.fade ?? 0, act.offBalance ?? 0, act.turn ?? 0, act.floater ?? 0);
}

/**
 * How far from the rim a player takes off for a finish (m): a layup from within `layup`, a dunk from
 * within `dunk` (0: he cannot dunk). Further the faster he is coming at the rim (`toward`, m/s), the
 * taller he is and the higher he gets up (the dunk rating stands for his vertical): sprinting in,
 * a big athletic wing goes up from nearly 4 m; walking in, anyone has to be close.
 */
export function finishRange(o: { toward: number; height: number; dunk: number }): { layup: number; dunk: number } {
  const v = clamp(o.toward, 0, SPRINT_SPEED);
  const tall = o.height - 2.0;
  const hops = (o.dunk - 75) / 100;
  const layup = clamp(1.9 + 0.3 * v + 0.8 * tall + 0.5 * hops, 1.8, 4.0);
  const dunk = o.dunk < 68 ? 0 : clamp(1.5 + 0.27 * v + 1.2 * tall + 1.3 * hops, 1.3, 3.7);
  return { layup, dunk };
}

/**
 * A floater: going at the rim (`toward`, m/s, toward it) and pulling up from just past where he
 * would lay it in (`dist`, m, up to FLOATER_MAX): a one-handed push off one foot, high and soft over
 * the big man. Returns how much of one it is (0: not a floater).
 */
export const FLOATER_MAX = 5.8;
export function floaterAmount(m: { toward: number; dist: number; layupRange: number }): number {
  if (m.toward < 2.0 || m.dist < m.layupRange - 0.2 || m.dist > FLOATER_MAX) return 0;
  return clamp((m.toward - 1.6) / 2.5, 0.5, 1);
}

/**
 * A defender in a dunker's way as he takes off (2K's contested dunk). Positions are along the
 * dunker's line to the rim (`along`, m ahead of him) and off it (`across`); `dist` is the dunker's
 * distance to the rim. Returns null when nobody is really in the way (an open dunk). Otherwise
 * `wall` (0..~1.2) is how much of an obstacle he is: squared up and set (or in the air on time),
 * right on the line, and bigger and a better shot blocker than the dunker is a dunker; and `poster`
 * is the chance the dunker still goes up and over him. That takes a well-timed take-off
 * (`timing`, 0..1) and a smaller wall; when it fails, the dunker cannot get to the rim through him
 * and adjusts in the air into a layup.
 */
export function dunkMeeting(m: {
  along: number;
  across: number;
  dist: number;
  /** How squarely he faces the dunker (cos: 1 squared up, -1 his back to him). */
  facing: number;
  /** His speed off the dunker's line, m/s (positive: clearing out of the way). */
  clearing: number;
  /** 0..1: in the air on a block, timed to meet the dunker at the top. */
  airborne: number;
  defH: number;
  defBlock: number;
  h: number;
  dunk: number;
  timing: number;
}): { wall: number; poster: number } | null {
  if (m.along < 0.25 || m.along > m.dist + 0.3 || m.across > 0.75) return null;
  let ready = clamp(0.5 + 0.5 * m.facing, 0, 1) * clamp(1 - m.clearing / 2.5, 0, 1);
  ready = Math.max(ready, m.airborne);
  if (ready < 0.25) return null;
  const close = 1 - m.across / 0.75;
  const size = clamp(1.2 * (m.defH - m.h) + (0.6 * (m.defBlock - m.dunk)) / 50, -0.4, 0.65);
  const wall = ready * (0.4 + 0.6 * close) * clamp(0.45 + 1.1 * size, 0.1, 1.2);
  const poster = clamp(m.timing * 1.2 - 0.25 - 0.7 * wall, 0, 0.75);
  return { wall, poster };
}
/** The endgame takeover's clock: seconds for one trip down and back, and a margin on top. */
export const TAKEOVER_TRIP = 24;
export const TAKEOVER_SPARE = 6;
/** Below this a defender in the way is no wall: the dunk goes on (over him, or round him). */
export const WALL_MIN = 0.45;

/**
 * How a jumper taken on the move is classified (velocity and facing relative to the basket, m/s).
 * Sprinting with his back to the rim is a turnaround; sprinting across it is off balance; drifting
 * away from it is a fadeaway. Returns the amount of each (0 when it is not that kind of shot).
 */
export function jumperStyle(m: { sprint: boolean; toward: number; across: number; facingDot: number; dist: number }): { fade: number; offBalance: number; turn: number } {
  const none = { fade: 0, offBalance: 0, turn: 0 };
  if (m.dist <= 2.6) return none;
  const speed = Math.hypot(m.toward, m.across);
  if (m.sprint && speed > 0.55 * SPRINT_SPEED && m.facingDot < -0.7) {
    return { ...none, turn: clamp((speed - 0.5 * SPRINT_SPEED) / (0.35 * SPRINT_SPEED), 0.5, 1) };
  }
  const lat = Math.abs(m.across);
  if (m.sprint && lat > 0.5 * SPRINT_SPEED && lat > Math.abs(m.toward) * 1.2) {
    return { ...none, offBalance: Math.sign(m.across) * clamp((lat - 0.4 * SPRINT_SPEED) / (0.4 * SPRINT_SPEED), 0.4, 1) };
  }
  const away = -m.toward;
  if (away > 1.1) return { ...none, fade: clamp((away - 0.5) / 3, 0.35, 1) };
  return none;
}

/** Ball handler's torso radius for reach-ins: an arm that passes inside it on the way to the ball hits him. */
export const BODY_R = 0.3;

/** How far a defender's lunging reach goes (m, horizontally from his centre). */
export function reachLength(height: number): number {
  return 0.5 * height + 0.2;
}

type P3 = { x: number; y: number; z: number };

/** Closest horizontal distance from `c` to the path `from` → `to`. */
export function pathClearance(from: P3, to: P3, c: P3): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const l2 = dx * dx + dz * dz;
  const s = l2 < 1e-9 ? 0 : clamp(((c.x - from.x) * dx + (c.z - from.z) * dz) / l2, 0, 1);
  return Math.hypot(from.x + dx * s - c.x, from.z + dz * s - c.z);
}

/** How far along `from` → `to` (0..1, horizontally) the path first enters a circle of radius r around `c`; null if it never does. */
export function pathEnter(from: P3, to: P3, c: P3, r: number): number | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const fx = from.x - c.x;
  const fz = from.z - c.z;
  const a = dx * dx + dz * dz;
  const cc = fx * fx + fz * fz - r * r;
  if (a < 1e-9) return cc < 0 ? 0 : null;
  const b = 2 * (dx * fx + dz * fz);
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  const s1 = (-b - Math.sqrt(disc)) / (2 * a);
  const s2 = (-b + Math.sqrt(disc)) / (2 * a);
  if (s1 > 1 || s2 < 0) return null;
  return Math.max(0, s1);
}

export interface ReachInput {
  def: P3;
  defHeight: number;
  handler: P3;
  ball: P3;
  /** Defender's steal rating. */
  steal: number;
  /** Recent reach-ins (each one makes the next sloppier). */
  heat: number;
  handlerSpeed: number;
  /** Director's steal multiplier for the defender's team (1 = neutral). */
  disruption: number;
  /** Standard normal samples. */
  noise: () => number;
}

/**
 * Where a reach-in lands: the hand goes for the ball with an aim error (bigger against a quick
 * handler, for a poor thief and for repeated reaching), limited by the reach. If the arm's path goes
 * through the handler's body first it is body contact (a foul); otherwise it either gets to the ball
 * (`clean` when it is a solid hit) or finds nothing.
 */
export function reachContact(o: ReachInput): { kind: 'ball' | 'body' | 'miss'; clean: boolean; hand: P3 } {
  const sigma = ((0.05 + 0.11 * (1 - clamp(o.steal, 0, 100) / 100)) * (1 + 0.6 * Math.min(3, o.heat)) * (1 + o.handlerSpeed / 7)) / Math.sqrt(clamp(o.disruption, 0.3, 4));
  let x = o.ball.x + o.noise() * sigma;
  let z = o.ball.z + o.noise() * sigma;
  const y = clamp(o.ball.y + o.noise() * sigma * 0.7, 0.3, 1.75);
  const R = reachLength(o.defHeight);
  const dx = x - o.def.x;
  const dz = z - o.def.z;
  const dl = Math.hypot(dx, dz);
  if (dl > R) {
    x = o.def.x + (dx / dl) * R;
    z = o.def.z + (dz / dl) * R;
  }
  const hand = { x, y, z };
  const ballD = Math.hypot(x - o.ball.x, y - o.ball.y, z - o.ball.z);
  const ballHit = ballD < 0.27;
  const enter = pathEnter(o.def, hand, o.handler, BODY_R);
  if (enter !== null && (enter < 0.95 || !ballHit)) return { kind: 'body', clean: false, hand };
  if (ballHit) return { kind: 'ball', clean: ballD < 0.17, hand };
  return { kind: 'miss', clean: false, hand };
}

/** Co-op player colours (the ring under their player and their name tag). */
/**
 * Catch reach: a sphere about the shoulders that both hands can get to (lowered and pushed forward
 * when he bends down for a low ball). A pass or a loose ball is caught when it gets inside it, in
 * front of the body: the hands are on it there, so it never jumps across to them.
 */
export function catchCentre(pos: P3, yaw: number, h: number, air: number, stoop: number, out: THREE.Vector3): THREE.Vector3 {
  const f = (0.04 + 0.24 * stoop) * h;
  return out.set(pos.x + Math.sin(yaw) * f, (J_SHOULDER - 0.36 * stoop) * h + air, pos.z + Math.cos(yaw) * f);
}
const J_SHOULDER = 0.825;
/** Where (as a share of the catch radius) the hands meet a ball coming in. */
const MEET = 0.8;
const _mh = new THREE.Vector3();
export function catchRadius(h: number): number {
  return 0.38 * h * 0.95 + BALL_R * 0.8;
}
const wrapAngle = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));
const _bo = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _pd = new THREE.Vector3();
const _bn = new THREE.Vector3();
const _bs = new THREE.Vector3();
const _cc = new THREE.Vector3();
export function inCatchReach(pos: P3, yaw: number, h: number, air: number, stoop: number, ball: P3, slack = 0, vel?: P3): boolean {
  const c = catchCentre(pos, yaw, h, air, stoop, _cc);
  const dx = ball.x - c.x;
  const dy = ball.y - c.y;
  const dz = ball.z - c.z;
  const dist = Math.hypot(dx, dy, dz);
  const R = catchRadius(h) + slack;
  if (dist > R) return false;
  // A ball still coming in is taken a little inside full stretch (the hands meet it out front and
  // give with it); one that is only grazing the reach, or going away, is taken where it is.
  if (vel && dist > 0.74 * R && -(vel.x * dx + vel.y * dy + vel.z * dz) / Math.max(dist, 1e-3) > 0.4) return false;
  // Not behind his back.
  return (ball.x - pos.x) * Math.sin(yaw) + (ball.z - pos.z) * Math.cos(yaw) > -0.12;
}
/** How far to bend down (0..1) to get the hands to a ball at height `y`. */
export function stoopFor(h: number, y: number): number {
  return clamp((0.6 * h - y) / (0.48 * h), 0, 1);
}

export const USER_COLORS = [0x22d3ff, 0xff3dbb] as const;

export type Phase = 'live' | 'dead' | 'inbound' | 'period' | 'end' | 'intro' | 'freethrow';

const SPOTS: [number, number][] = [
  [7.6, 0], // PG top
  [5.8, 5.6], // SG right wing
  [5.8, -5.6], // SF left wing
  [1.4, -5.8], // PF left corner
  [1.6, 2.4], // C low post
];

/** Early-offense lanes (z, mirrored for the away team) and how far ahead of the ball each slot runs. */
const TRANSITION_LANE = [0, 5.4, -5.4, -2.4, 1.6];
const TRANSITION_LEAD = [1, 7.5, 6.5, -1.5, 4.5];
/** Soft boundary: the wall starts resisting this far from the line and stops players this far inside it. */
const BOUNDARY_BAND = 1.0;
const EDGE = 0.12;
const MOVE_DUR: Record<MoveKind, number> = { cross: 0.34, legs: 0.4, behind: 0.42, spin: 0.6, hesi: 0.5, stepback: 0.48 };

export class Match {
  readonly opts: MatchOptions;
  readonly arena: Arena;
  readonly ball = new Ball();
  readonly athletes: Athlete[] = [];
  readonly group = new THREE.Group();
  readonly director: Director | null;
  readonly rng: Rng;
  scores: [number, number] = [0, 0];
  period = 1;
  clock: number;
  shotClock = 24;
  phase: Phase = 'intro';
  phaseTimer = 0;
  possession: 0 | 1 = 0;
  holder: Athlete | null = null;
  /** The people playing (one, or two in co-op). users[0] is player one. */
  readonly users: UserSlot[];
  /** Co-op is on: two users on team 0. */
  readonly coop: boolean;
  /** Player one's athlete (the only user outside co-op). */
  get controlled(): Athlete | null {
    return this.users[0].athlete;
  }
  set controlled(a: Athlete | null) {
    this.users[0].athlete = a;
  }
  /** Co-op: the user who threw the pass in the air (they take over a bot who catches it). */
  private passUser: UserSlot | null = null;
  events: MatchEvent[] = [];
  elapsed = 0;
  time = 0;
  lastPasser: Athlete | null = null;
  private lastPassTime = -10;
  /** The current throw-in, from the whistle until the inbound pass is touched. */
  inbound: InboundState | null = null;
  /** Game and shot clocks stay stopped until the ball is touched inbounds. */
  clockHeld = true;
  private callForBall: { who: Athlete; at: number } | null = null;
  /** Who touched the ball last (decides out-of-bounds possession). */
  lastToucher: Athlete | null = null;
  /** The offense has had the ball in its frontcourt this possession (over-and-back applies). */
  frontcourt = false;
  /** Seconds the offense has spent getting the ball into the frontcourt (8-second rule). */
  backcourtTime = 0;
  private readonly tmpA = new THREE.Vector3();
  /** Where the ball was drawn last frame, and the carry offset easing out a jump (see smoothBall). */
  private readonly ballPrev = new THREE.Vector3();
  private readonly ballOff = new THREE.Vector3();
  private readonly ballOff0 = new THREE.Vector3();
  private ballOffT = 0;
  private ballOffDur = 0.15;
  private ballOffOf: Athlete | null = null;
  private ballOffAt = -1;
  /** The held ball's velocity in its holder's own frame, and where it was in that frame last frame. */
  private readonly ballVelL = new THREE.Vector3();
  private readonly ballLocPrev = new THREE.Vector3();
  private ballLocOf: Athlete | null = null;
  private readonly tmpB = new THREE.Vector3();
  private readonly tmpC = new THREE.Vector3();
  /** Scratch for planBlock only (it is called from the middle of other work that holds the shared ones). */
  private readonly tmpBlkTo = new THREE.Vector3();
  private readonly tmpBlkSide = new THREE.Vector3();
  /** The rim protector worked out this frame (see rimProtector). */
  private protectorAt = -1;
  private protectorTeam = -1;
  private protectorCache: Athlete | null = null;
  private readonly tmpR = new THREE.Vector3();
  private readonly tmpM = new THREE.Vector3();
  readonly tmp = new THREE.Vector3();
  readonly tmp2 = new THREE.Vector3();
  readonly tmp3 = new THREE.Vector3();
  /** Career: whether the user's player is on the floor. */
  userOnCourt = false;
  userAthlete: Athlete | null = null;
  /** Career: seconds of live play the user's player has been on the floor. */
  userOnCourtTime = 0;
  userInjured = false;
  private benchedStarter: Athlete | null = null;
  private momentPlan: { start: number; end: number }[] = [];
  fastForwarding = false;
  lastEventText = '';
  debug = false;
  /** Gives a team's fans in the stands something to cheer (see Crowd.cheer). */
  private fans(team: number, level: number) {
    this.arena.crowd.cheer(level, team === this.opts.homeIndex ? 'home' : 'away');
  }
  shotFeedback: { text: string; at: number; color: string } | null = null;
  paused = false;
  /** Test hook: 'ai' lets the bots drive the controlled player, 'stall' makes the controlled player hold the ball and run from defenders. */
  autopilot: 'ai' | 'stall' | null = null;
  /** Test hook: pin the next dunks' variation. */
  dunkForce: DunkContext['force'] = null;
  directorMisses = 0;
  /**
   * The endgame takeover: the team that must win by the platform's result (0 or 1), once it is not
   * ahead with only just enough time left to get there (see checkTakeover). From then on the bots
   * play the user's team as well, and the result is locked in: the favoured team's shots all go in,
   * nothing of the other team's does, and the other team can't steal, block or rebound from it.
   */
  takeover: 0 | 1 | null = null;
  /** The side bet being played out, if any (see duel.ts). */
  duel: Duel | null = null;
  /** The duel's forcing has the bots playing the player's team (until his man is in front), and what drove it before. */
  private duelDrive: { was: Match['autopilot'] } | null = null;
  /** The team a duel's forcing has locked out this moment (it can't steal, block or rebound). */
  private duelLock: 0 | 1 | null = null;
  /** How often the bots chose what (tuning and tests). */
  readonly aiTally: Record<string, number> = {};
  /** Each team's shots this game by zone: what is working for it, and what is being taken away (brain.ts). */
  readonly shotBooks: [ShotBook, ShotBook] = [newShotBook(), newShotBook()];
  /** The last contested take-off's wall and poster chance (tests and tuning). */
  lastMeeting: { wall: number; poster: number } | null = null;
  /**
   * The ball handler picked up his dribble (pump fake): he holds the ball on a pivot foot until he
   * shoots or passes it. Only meaningful while he is still the holder.
   */
  pickedUp: Athlete | null = null;
  /** Caught it and hasn't put it on the floor yet (triple threat): the first move starts the dribble. */
  gathered: Athlete | null = null;

  /** Whether the ball handler has used his dribble and must now shoot or pass. */
  dribbleDead(a: Athlete): boolean {
    return this.pickedUp === a && this.holder === a;
  }
  /** How the last reach-in went (telemetry and tests). */
  lastReach: { contact: 'ball' | 'body' | 'miss'; inHand: boolean; held: boolean; result: string } | null = null;
  /** Team fouls this period (in the bonus from `bonusAt`). */
  teamFouls: [number, number] = [0, 0];
  /** A trip to the free-throw line in progress. */
  ft: FreeThrowState | null = null;
  /** Telemetry counters (event type -> count) and time spent per phase. */
  readonly counts: Record<string, number> = {};
  readonly phaseTime: Record<string, number> = {};

  constructor(opts: MatchOptions) {
    this.opts = opts;
    this.coop = !!opts.coop && opts.userControlled && !opts.career;
    const slot = (id: 0 | 1): UserSlot => ({ id, athlete: null, shootArmed: false, passArmed: null, moveDir: new THREE.Vector3(), moveMag: 0, meter: { active: false, t: 0, fade: 0, win: shotWindow(0), greenW: GREEN_BASE, green: false, release: null, quality: null, endedAt: -10 }, shotBy: null, passHold: null, passIcons: null, iconPick: null, pickHold: null, iconKind: 'pass', iconHeld: 'b' });
    this.users = this.coop ? [slot(0), slot(1)] : [slot(0)];
    this.rng = new Rng(opts.seed ?? `match:${Date.now()}`);
    this.clock = opts.quarterLength;
    this.director = opts.script ? new Director(opts.script, null, opts.quarterLength) : null;
    const home = opts.teams[opts.homeIndex];
    const away = opts.teams[opts.homeIndex === 0 ? 1 : 0];
    this.arena = new Arena({ homeTeam: home, awayTeam: away, mobile: opts.mobile });
    this.group.add(this.arena.group);
    this.ball.addTo(this.group as unknown as THREE.Scene);
    for (const team of [0, 1] as const) {
      const t = opts.teams[team];
      const kit = team === opts.homeIndex ? t.kits.home : t.kits.away;
      for (let slot = 0; slot < 5; slot++) {
        const a = this.makeAthlete(team, slot, t.roster[slot], kit);
        this.athletes.push(a);
        this.group.add(a.char.root);
      }
      if (team === 0 && opts.career) {
        const u = this.makeAthlete(0, 5, opts.career.player, kit);
        u.isUser = true;
        u.onCourt = false;
        u.char.root.visible = false;
        this.userAthlete = u;
        this.athletes.push(u);
        this.group.add(u.char.root);
      }
    }
    opts.scene.add(this.group);
    if (opts.career) this.planMoments();
    this.setupPeriodStart();
    this.phase = 'intro';
    this.phaseTimer = opts.reel ? 0.2 : 1.2;
    this.events.push({ type: 'tip', team: 0, text: `${opts.teams[0].abbr} vs ${opts.teams[1].abbr}` });
  }

  private makeAthlete(team: 0 | 1, slot: number, def: PlayerDef, kit: TeamDef['kits']['home']): Athlete {
    const char = new Character(def, kit, { lowDetail: this.opts.mobile });
    return {
      team,
      slot,
      def,
      char,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      facing: 0,
      target: new THREE.Vector3(),
      action: { type: 'none', t: 0, dur: 0, releaseAt: 0, released: false, quality: 0 },
      streak: newStreak(),
      lean: playerLean(def.ratings, def.pos, def.height, this.opts.teams[team].style),
      driveReadAt: -10,
      cooldown: 0,
      stunned: 0,
      decisionTimer: 0,
      cutTimer: this.rng.float(2, 5),
      cutting: false,
      posting: false,
      driving: false,
      stats: emptyStats(),
      onCourt: true,
      isUser: false,
      lastCatch: 0,
      sprint: false,
      yaw: 0,
      ballHand: 1,
      move: null,
      handSwitchCd: 0,
      lastMoveEnd: -10,
      oobPush: 0,
      breakout: false,
      reactAt: 0,
      screen: null,
    };
  }

  dispose() {
    this.opts.scene.remove(this.group);
    for (const a of this.athletes) a.char.dispose();
    this.arena.dispose();
  }

  // ---------------------------------------------------------------------------
  // Geometry helpers

  attackDir(team: 0 | 1): 1 | -1 {
    const base = team === 0 ? 1 : -1;
    return (this.period >= 3 ? -base : base) as 1 | -1;
  }

  basket(team: 0 | 1, out: THREE.Vector3) {
    return out.set(this.attackDir(team) * RIM_X, RIM_H, 0);
  }

  spotWorld(team: 0 | 1, slot: number, out: THREE.Vector3) {
    const dir = this.attackDir(team);
    const [u, v] = SPOTS[slot % 5];
    return out.set(dir * (RIM_X - u), 0, v * (team === 0 ? 1 : -1));
  }

  onCourt(team: 0 | 1): Athlete[] {
    return this.athletes.filter((a) => a.team === team && a.onCourt);
  }

  opponents(a: Athlete): Athlete[] {
    return this.onCourt(a.team === 0 ? 1 : 0);
  }

  teammates(a: Athlete): Athlete[] {
    return this.onCourt(a.team).filter((x) => x !== a);
  }

  nearestOpponent(a: Athlete): { who: Athlete | null; dist: number } {
    let best: Athlete | null = null;
    let bd = Infinity;
    for (const o of this.opponents(a)) {
      const d = hdist(o.pos, a.pos);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return { who: best, dist: bd };
  }

  get regulation() {
    return this.opts.quarterLength * 4;
  }

  get t01() {
    return this.elapsed / this.regulation;
  }

  get otLength() {
    return Math.min(60, this.opts.quarterLength);
  }

  /** Game time from the period and the clock (never drifts when the clock sits at 0 during a buzzer shot). */
  get gameTime() {
    const left = Math.max(0, this.clock);
    if (this.period <= 4) return (this.period - 1) * this.opts.quarterLength + this.opts.quarterLength - left;
    return this.regulation + (this.period - 5) * this.otLength + this.otLength - left;
  }

  get margin() {
    return this.scores[0] - this.scores[1];
  }

  get userTeamStats(): Stats {
    const s = emptyStats();
    for (const a of this.athletes) if (a.team === 0) for (const k of Object.keys(s) as (keyof Stats)[]) s[k] += a.stats[k];
    return s;
  }

  isThree(team: 0 | 1, pos: THREE.Vector3): boolean {
    const bx = this.attackDir(team) * RIM_X;
    const d = Math.hypot(pos.x - bx, pos.z);
    return d >= THREE_R || Math.abs(pos.z) >= THREE_CORNER_Z;
  }

  // ---------------------------------------------------------------------------
  // Period / possession management

  private setupPeriodStart() {
    this.clock = this.period <= 4 ? this.opts.quarterLength : this.otLength;
    this.shotClock = 24;
    this.teamFouls = [0, 0];
    this.ft = null;
    const team: 0 | 1 = this.period % 2 === 1 ? 0 : 1;
    this.ball.shot = null;
    this.ball.pass = null;
    for (const a of this.athletes) this.resetAthlete(a);
    // Every period starts with a throw-in from the offense's own baseline, already in formation.
    this.prepareInbound(team, 0, this.rng.chance(0.5) ? 2 : -2, 'period', 0, true);
    this.opts.camera.attackDir = this.attackDir(team);
    this.opts.camera.prime(this.ball.pos);
  }

  private resetAthlete(a: Athlete) {
    a.action.type = 'none';
    a.driving = false;
    a.cutting = false;
    a.posting = false;
    a.move = null;
    a.breakout = false;
    a.oobPush = 0;
    a.vel.set(0, 0, 0);
  }

  /** Live-play default target: offense at its set spot, defense goal-side of its man. */
  private homeSpot(a: Athlete) {
    if (a.team === this.possession) this.spotWorld(a.team, a.slot, a.target);
    else this.defenseTarget(a, this.holder ? this.holder.pos : this.ball.pos, a.target);
  }

  /** Defender -> offensive player overrides (switches off screens), cleared on a change of possession. */
  private switches = new Map<Athlete, Athlete>();

  matchup(a: Athlete): Athlete | null {
    const sw = this.switches.get(a);
    if (sw && sw.onCourt) return sw;
    const opp = this.opponents(a);
    return opp.find((o) => o.slot % 5 === a.slot % 5) ?? opp[0] ?? null;
  }

  /** Who is guarding this offensive player right now. */
  private defenderOf(man: Athlete): Athlete | null {
    return this.opponents(man).find((d) => this.matchup(d) === man) ?? null;
  }

  /** Record a touch: whoever touches it last decides who gets an out-of-bounds ball. */
  private touch(a: Athlete) {
    this.ball.lastTouchTeam = a.team;
    this.lastToucher = a;
  }

  /** The defense got a hand on it: the offense loses team control (backcourt rules reset). */
  private defenseTouch(a: Athlete) {
    this.touch(a);
    if (a.team !== this.possession) {
      this.frontcourt = false;
      this.backcourtTime = 0;
    }
  }

  giveBall(a: Athlete) {
    if (this.possession !== a.team) {
      this.frontcourt = false;
      this.backcourtTime = 0;
      // Change of possession: everyone reacts with a small, individual delay.
      for (const x of this.athletes) {
        x.reactAt = this.time + this.rng.float(0.08, 0.4);
        x.screen = null;
      }
      this.switches.clear();
    }
    this.holder = a;
    this.possession = a.team;
    this.clockHeld = false;
    this.inbound = null;
    this.ball.mode = 'dribble';
    this.ball.shot = null;
    this.ball.pass = null;
    this.touch(a);
    a.lastCatch = this.time;
    a.driving = false;
    a.move = null;
    a.oop = null;
    a.handSwitchCd = 0.4;
    // In his hands where he got it: pulled in to the chest (see holdPoint), and held there until his
    // first move puts it on the floor. (An alley-oop catch goes straight into the dunk.)
    a.catchFrom = { x: this.ball.pos.x - a.pos.x, y: this.ball.pos.y, z: this.ball.pos.z - a.pos.z };
    this.gathered = a.action.type === 'dunk' ? null : a;
    this.pickedUp = null;
    // (Open on the catch, in range: he decides at once, before his man gets back to him.)
    const bk = this.basket(a.team, this.tmp3);
    const openCatch = this.nearestOpponent(a).dist > 1.7 && Math.hypot(bk.x - a.pos.x, bk.z - a.pos.z) < 9.2;
    a.decisionTimer = openCatch ? this.rng.float(0.08, 0.2) : this.rng.float(0.3, 0.8);
    this.opts.camera.attackDir = this.attackDir(a.team);
    if (this.opts.userControlled && a.team === 0) {
      if (this.coop) this.takeOver(a);
      else this.controlled = a;
      this.updateHighlights();
    }
    this.passUser = null;
  }

  /** The user slot driving this athlete, if any. */
  userOf(a: Athlete | null): UserSlot | null {
    if (!a) return null;
    for (const u of this.users) if (u.athlete === a) return u;
    return null;
  }

  /** A person (not the AI) controls this athlete. */
  private isCtl(a: Athlete | null): boolean {
    return this.opts.userControlled && !!this.userOf(a);
  }

  /** Co-op: this user's devices are connected (a user whose controller dropped is handed to the AI). */
  private userActive(u: UserSlot): boolean {
    return !this.coop || this.opts.input.playerConnected(u.id);
  }

  /** The input this user reads. */
  private userInput(u: UserSlot) {
    return this.coop ? this.opts.input.players[u.id] : this.opts.input.state;
  }

  /** Co-op: a user takes over this athlete (the passer if it was their pass, else whoever is nearest). */
  private takeOver(a: Athlete) {
    if (this.userOf(a)) return;
    const active = this.users.filter((u) => this.userActive(u));
    const pool = active.length ? active : this.users;
    let pick = this.passUser && pool.includes(this.passUser) ? this.passUser : null;
    if (!pick) {
      let bd = Infinity;
      for (const u of pool) {
        const d = u.athlete && u.athlete.onCourt && u.athlete.team === 0 ? hdist(u.athlete.pos, a.pos) : -1;
        if (d < bd) {
          bd = d;
          pick = u;
        }
      }
    }
    pick!.athlete = a;
    this.fixUsers(a.pos);
  }

  /** Co-op: every user has their own team-0 player on the floor (nearest to `ref` when one is needed). */
  private fixUsers(ref: THREE.Vector3) {
    const taken = new Set<Athlete>();
    for (const u of this.users) {
      const a = u.athlete;
      if (a && a.onCourt && a.team === 0 && !taken.has(a)) {
        taken.add(a);
        continue;
      }
      let best: Athlete | null = null;
      let bd = Infinity;
      for (const m of this.onCourt(0)) {
        if (taken.has(m) || this.users.some((o) => o !== u && o.athlete === m)) continue;
        const d = hdist(m.pos, ref);
        if (d < bd) {
          bd = d;
          best = m;
        }
      }
      u.athlete = best;
      if (best) taken.add(best);
    }
  }

  private pickControlled() {
    if (!this.opts.userControlled) {
      this.controlled = null;
      return;
    }
    if (this.opts.career) {
      this.controlled = this.userOnCourt ? this.userAthlete : null;
      this.updateHighlights();
      return;
    }
    const ft = this.ft;
    if (ft && ft.team === 0) {
      // Our free throws: whoever is shooting them is the user's player.
      if (this.coop) this.takeOver(ft.shooter);
      else this.controlled = ft.shooter;
      this.updateHighlights();
      return;
    }
    const ib = this.inbound && this.phase !== 'live' ? this.inbound : null;
    if (this.coop) {
      // Co-op: the ball (or the throw-in) goes to a user; on defense everyone keeps their own man.
      const focus = ib && ib.team === 0 ? (ib.manual ? ib.inbounder : ib.receiver) : !ib && this.possession === 0 && this.holder && this.holder.team === 0 ? this.holder : null;
      if (focus) this.takeOver(focus);
      else this.fixUsers(ib ? ib.receiver.pos : this.ball.pos);
      this.updateHighlights();
      return;
    }
    if (ib && ib.team === 0) this.controlled = ib.manual ? ib.inbounder : ib.receiver;
    else if (!ib && this.possession === 0 && this.holder && this.holder.team === 0) this.controlled = this.holder;
    else {
      // Defense: the teammate nearest the ball (or the player being inbounded to).
      const ref = ib ? ib.receiver.pos : this.ball.pos;
      let best: Athlete | null = null;
      let bd = Infinity;
      for (const a of this.onCourt(0)) {
        const d = hdist(a.pos, ref);
        if (d < bd) {
          bd = d;
          best = a;
        }
      }
      this.controlled = best;
    }
    this.updateHighlights();
  }

  private updateHighlights() {
    if (this.coop) {
      for (const a of this.athletes) {
        const u = this.userOf(a);
        a.char.setHighlight(!!u, u ? USER_COLORS[u.id] : 0xffffff);
      }
      return;
    }
    for (const a of this.athletes) a.char.setHighlight(a === this.controlled, this.possession === 0 ? 0x1fff5a : 0xff2238);
  }

  switchControlled(u: UserSlot = this.users[0]) {
    if (!this.opts.userControlled || this.opts.career) return;
    if (this.possession === 0) return;
    const mates = this.onCourt(0).filter((a) => !this.userOf(a));
    mates.sort((a, b) => hdist(a.pos, this.ball.pos) - hdist(b.pos, this.ball.pos));
    if (mates[0]) u.athlete = mates[0];
    this.updateHighlights();
  }

  /**
   * Whistle: set up a throw-in. After a made basket (and at period starts) it is
   * taken from the baseline under the basket the team defends by the player
   * nearest the ball; after a violation or the ball going out it is taken from
   * the nearest line by the small forward, to the point guard.
   */
  private prepareInbound(team: 0 | 1, x: number, z: number, reason: InboundReason, delay: number, instant = false) {
    const dir = this.attackDir(team);
    const spot = new THREE.Vector3();
    const inward = new THREE.Vector3();
    if (reason === 'score' || reason === 'period' || reason === 'sub') {
      const side = Math.abs(z) > 0.1 ? Math.sign(z) : this.rng.chance(0.5) ? 1 : -1;
      spot.set(-dir * (HALF_L + 0.55), 0, side * this.rng.float(1.5, 2.6));
      inward.set(dir, 0, 0);
    } else if (HALF_W - Math.abs(z) <= HALF_L - Math.abs(x) + 1) {
      const sz = z >= 0 ? 1 : -1;
      spot.set(clamp(x, -HALF_L + 1.2, HALF_L - 1.2), 0, sz * (HALF_W + 0.55));
      inward.set(0, 0, -sz);
    } else {
      const sx = x >= 0 ? 1 : -1;
      let zz = clamp(z, -HALF_W + 1.2, HALF_W - 1.2);
      if (Math.abs(zz) < 1.5) zz = zz >= 0 ? 1.5 : -1.5;
      spot.set(sx * (HALF_L + 0.55), 0, zz);
      inward.set(-sx, 0, 0);
    }
    const mates = this.onCourt(team);
    let inbounder: Athlete;
    if (reason === 'score') {
      const ref = this.ball.pos;
      inbounder = mates.filter((m) => m.slot !== 0).sort((p, q) => hdist(p.pos, ref) - hdist(q.pos, ref))[0] ?? mates[0];
    } else inbounder = mates.find((m) => m.slot === 2) ?? mates.find((m) => m.slot !== 0) ?? mates[0];
    const receiver = mates.find((m) => m.slot === 0 && m !== inbounder) ?? mates.find((m) => m !== inbounder)!;
    this.inbound = { team, spot, inward, reason, inbounder, receiver, t: 0, manual: false, passAt: 0, cut: this.rng.float(0, Math.PI * 2) };
    this.refreshInboundManual();
    this.ft = null;
    this.phase = 'dead';
    this.phaseTimer = this.opts.reel ? Math.min(delay, 0.5) : delay;
    this.holder = null;
    this.ball.shot = null;
    this.ball.pass = null;
    this.ball.mode = 'loose';
    this.possession = team;
    this.clockHeld = true;
    this.shotClock = 24;
    this.callForBall = null;
    this.frontcourt = false;
    this.backcourtTime = 0;
    for (const u of this.users) {
      u.shootArmed = false;
      u.passArmed = null;
    }
    this.passUser = null;
    this.switches.clear();
    for (const a of this.athletes) {
      a.screen = null;
      a.driving = false;
      a.cutting = false;
      a.posting = false;
      a.move = null;
      a.breakout = false;
      a.oobPush = 0;
      a.oop = null;
      // (A dunker finishes the dunk: the hang on the rim and the landing play out through the dead ball.)
      if (a.action.type !== 'none' && a.action.type !== 'catch' && a.action.type !== 'dunk') a.action.type = 'none';
      a.reactAt = this.time + this.rng.float(0.05, 0.45);
    }
    this.opts.camera.attackDir = dir;
    if (instant) {
      this.placeFormation();
      this.takeInboundBall();
    }
    this.pickControlled();
  }

  /** A user inbounds by hand on their own team's throw-ins, except after made baskets (auto, like 2K). */
  private refreshInboundManual() {
    const ib = this.inbound;
    if (!ib) return;
    ib.manual = this.opts.userControlled && ib.team === 0 && ib.reason !== 'score' && (!this.opts.career || ib.inbounder === this.userAthlete);
  }

  /** Snap every player straight to their dead-ball spot (period starts, career fast-forwards). */
  private placeFormation() {
    const ib = this.inbound!;
    for (const a of this.athletes) {
      if (!a.onCourt) continue;
      a.reactAt = 0;
      this.deadBallTarget(a, a.target);
      a.pos.copy(a.target);
      a.vel.set(0, 0, 0);
      const look = a === ib.inbounder ? this.tmp.copy(ib.spot).add(ib.inward) : a.team === ib.team ? this.tmp.copy(this.basket(a.team, this.tmp2)) : this.tmp.copy(ib.spot);
      a.facing = Math.atan2(look.x - a.pos.x, look.z - a.pos.z);
      a.yaw = a.facing;
      a.char.root.position.copy(a.pos);
      a.char.root.rotation.y = a.yaw;
    }
  }

  /** The inbounder takes the ball out of bounds. */
  private takeInboundBall() {
    const ib = this.inbound!;
    const inb = ib.inbounder;
    inb.pos.copy(ib.spot);
    inb.vel.set(0, 0, 0);
    inb.action.type = 'none';
    inb.move = null;
    inb.facing = Math.atan2(ib.inward.x, ib.inward.z);
    this.holder = inb;
    this.possession = ib.team;
    this.ball.mode = 'held';
    this.ball.shot = null;
    this.ball.pass = null;
    this.touch(inb);
    this.clockHeld = true;
  }

  /** Dead ball over: once the inbounder is on the spot, start the throw-in. */
  private beginInboundPhase() {
    const ib = this.inbound;
    if (!ib) {
      this.phase = 'live';
      this.pickControlled();
      return;
    }
    // Wait for the inbounder to reach the spot (bounded, so a stuck player cannot stall the game).
    const far = hdist(ib.inbounder.pos, ib.spot) > 0.8;
    if (this.holder !== ib.inbounder && far && this.phaseTimer > -2.5 && !this.opts.reel) return;
    this.takeInboundBall();
    this.phase = 'inbound';
    ib.t = 0;
    ib.passAt = ib.manual ? 4.5 : this.rng.float(0.6, 1.3);
    this.pickControlled();
  }

  /** Throw-in: the AI waits for the receiver to come open; a user inbounder has a few seconds to choose. */
  private updateInbound(dt: number, mods: Mods | null) {
    const ib = this.inbound!;
    ib.t += dt;
    const inb = ib.inbounder;
    if (this.holder !== inb || inb.action.type !== 'none' || ib.t < ib.passAt) return;
    const userPicks = ib.manual && this.isCtl(inb) && !this.autopilot;
    const open = this.nearestOpponent(ib.receiver).dist > 1.3;
    if (!userPicks && !open && ib.t < ib.passAt + 1.4) return;
    const target = open ? ib.receiver : this.pickPassTarget(inb, null, mods) ?? ib.receiver;
    this.startPass(inb, target, 'chest');
  }

  /** Where a player goes while the ball is dead or being inbounded. */
  private deadBallTarget(a: Athlete, out: THREE.Vector3): THREE.Vector3 {
    const ib = this.inbound!;
    if (a.team === ib.team) {
      if (a === ib.inbounder) return out.copy(ib.spot);
      if (a === ib.receiver) return this.receiverTarget(ib, out);
      return this.transitionTarget(a, ib.spot, out);
    }
    if (this.matchup(a) === ib.inbounder && ib.reason !== 'score' && ib.reason !== 'period' && ib.reason !== 'sub') {
      // Pressure a sideline / frontcourt throw-in from just inside the line.
      out.copy(ib.spot).addScaledVector(ib.inward, 1.3);
      out.y = 0;
      return out;
    }
    return this.defenseTarget(a, ib.spot, out);
  }

  /** The receiver works to get open a few metres inside the line, with a V-cut while waiting. */
  private receiverTarget(ib: InboundState, out: THREE.Vector3): THREE.Vector3 {
    const deep = ib.reason === 'score' || ib.reason === 'period' || ib.reason === 'sub';
    out.copy(ib.spot).addScaledVector(ib.inward, deep ? 4.4 : 3.2);
    if (deep) out.z = -ib.spot.z * 0.6;
    if (this.phase === 'inbound') {
      const lat = this.tmpB.set(-ib.inward.z, 0, ib.inward.x);
      out.addScaledVector(lat, Math.sin(ib.t * 1.8 + ib.cut) * 1.6);
    }
    out.x = clamp(out.x, -HALF_L + 0.8, HALF_L - 0.8);
    out.z = clamp(out.z, -HALF_W + 0.8, HALF_W - 0.8);
    out.y = 0;
    return out;
  }

  /**
   * Early offense: wings sprint the outside lanes ahead of the ball, the centre
   * runs the middle to the rim and the power forward trails, then each lane
   * bends onto its half-court spot as the ball advances.
   */
  private transitionTarget(a: Athlete, ballRef: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const dir = this.attackDir(a.team);
    const slot = a.slot % 5;
    const spot = this.spotWorld(a.team, slot, this.tmpA);
    const spotP = dir * spot.x;
    const ballP = dir * ballRef.x;
    let p = Math.min(spotP, ballP + TRANSITION_LEAD[slot]);
    p = Math.max(p, -HALF_L + 2.2);
    const prog = clamp((p + 3) / Math.max(1, spotP + 3), 0, 1);
    const k = prog * prog * (3 - 2 * prog);
    const z = lerp(TRANSITION_LANE[slot] * (a.team === 0 ? 1 : -1), spot.z, k);
    return out.set(dir * p, 0, z);
  }

  /**
   * Goal-side position on the matched-up man. In transition the defense gets
   * back first: off-ball defenders retreat to the top of their key and the ball
   * is picked up around half court.
   */
  private defenseTarget(a: Athlete, ballRef: THREE.Vector3, out: THREE.Vector3, offOverride: number | null = null): THREE.Vector3 {
    const man = this.matchup(a);
    if (!man) return out.copy(a.pos);
    const dirD = this.attackDir(man.team);
    const dx = dirD * RIM_X - man.pos.x;
    const dz = -man.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    // During a throw-in the player being inbounded to counts as the ball.
    const ib = this.phase !== 'live' ? this.inbound : null;
    const onBall = ib ? man === ib.receiver : this.holder === man;
    const off = offOverride ?? (onBall ? 1.1 : clamp(1.0 + hdist(man.pos, ballRef) * 0.25, 1.0, 3.2));
    out.set(man.pos.x + (dx / len) * off, 0, man.pos.z + (dz / len) * off);
    if (onBall) {
      // Pick the ball up around half court.
      if (dirD * out.x < -1.0) {
        out.x = -dirD;
        out.z = lerp(out.z, man.pos.z * 0.55, 0.6);
      }
    } else if (dirD * out.x < 3.0) {
      // Transition: get back to where this man will set up, goal-side of that spot,
      // shading toward him; the defense forms a staggered shell instead of a line.
      const spot = this.spotWorld(man.team, man.slot % 5, this.tmpC);
      const sdx = dirD * RIM_X - spot.x;
      const sdz = -spot.z;
      const sl = Math.hypot(sdx, sdz) || 1;
      out.set(spot.x + (sdx / sl) * 1.5, 0, spot.z + (sdz / sl) * 1.5);
      out.z = lerp(out.z, man.pos.z, 0.25);
    }
    out.x = clamp(out.x, -HALF_L + 0.4, HALF_L - 0.4);
    out.z = clamp(out.z, -HALF_W + 0.4, HALF_W - 0.4);
    return out;
  }

  /** The horn sounds as the clock hits zero, a shot in the air or not. */
  private soundHorn() {
    if (this.horned) return;
    this.horned = true;
    audio.court('horn');
  }

  private horned = false;
  private countdown = new Countdown();
  private feet = new Map<Athlete, Feet>();

  /** Shoes on the floor, and the last seconds of a clock. */
  private courtSounds(dt: number) {
    if (this.clock > 0) this.horned = false;
    const beep = this.countdown.tick(this.clock, this.shotClock, this.phase === 'live' && !this.clockHeld, !!this.ball.shot);
    if (beep) audio.countdown(beep.clock, beep.left);
    for (const a of this.athletes) {
      if (!a.onCourt) continue;
      let f = this.feet.get(a);
      if (!f) this.feet.set(a, (f = new Feet(this.feet.size)));
      f.update(a.char, a.pos, a.vel.length(), dt);
    }
  }

  private endPeriod() {
    this.soundHorn();
    this.closeDuel();
    this.inbound = null;
    this.ft = null;
    this.clockHeld = true;
    const tied = this.scores[0] === this.scores[1];
    if (this.period >= 4 && !tied) {
      if (this.opts.script && this.opts.script.userWins !== this.margin > 0) this.directorMisses++;
      this.phase = 'end';
      // The winners' fans are on their feet at the final buzzer.
      this.fans(this.scores[0] > this.scores[1] ? 0 : 1, 1);
      this.phaseTimer = 4;
      this.events.push({ type: 'end', team: this.margin > 0 ? 0 : 1, text: 'FINAL' });
      for (const a of this.athletes) {
        if (!a.onCourt) continue;
        const won = (a.team === 0) === this.margin > 0;
        a.char.setState(won ? 'celebrate' : 'dejected');
        a.action.type = 'none';
        a.move = null;
      }
      this.holder = null;
      this.ball.mode = 'loose';
      return;
    }
    if (this.period >= 4 && this.opts.career && this.userAthlete) {
      // Career overtime: the player plays all of it, or (injured) it is simulated.
      if (this.userInjured) {
        this.simToFinal();
        return;
      }
      const start = this.regulation + (this.period - 4) * this.otLength;
      this.momentPlan.push({ start, end: start + this.otLength + 1 });
    }
    this.phase = 'period';
    this.phaseTimer = this.opts.reel ? 0.5 : 3;
    this.events.push({ type: 'period', team: 0, text: this.period >= 4 ? 'OVERTIME' : this.period === 2 ? 'HALFTIME' : `END OF Q${this.period}` });
    this.holder = null;
    this.ball.mode = 'loose';
  }

  private nextPeriod() {
    this.period++;
    this.setupPeriodStart();
    this.elapsed = this.gameTime;
    this.phase = 'intro';
    this.phaseTimer = this.opts.reel ? 0.2 : 1.0;
    if (this.opts.career && this.period > 4 && this.userAthlete && !this.userInjured && !this.userOnCourt) {
      this.subUserIn();
      this.events.push({ type: 'tip', team: 0, text: `OVERTIME · ${this.userAthlete.def.last.toUpperCase()} IS IN` });
    }
  }

  // ---------------------------------------------------------------------------
  // Career moments

  private planMoments() {
    const c = this.opts.career!;
    const total = this.regulation;
    const share = clamp(c.minutesShare, 0.15, 0.9);
    const n = share > 0.55 ? 4 : 3;
    const each = (total * share) / n;
    const gap = (total - total * share) / (n + 1);
    this.momentPlan = [];
    for (let i = 0; i < n; i++) {
      const start = gap * (i + 1) + each * i;
      this.momentPlan.push({ start, end: start + each });
    }
  }

  get nextMoment() {
    return this.momentPlan.find((m) => m.end > this.elapsed + 0.5) ?? null;
  }

  /** Career: advance the sim until the next moment, scoring along the script. */
  fastForwardToNextMoment(): boolean {
    const m = this.nextMoment;
    if (!m) {
      this.fastForwardTo(this.regulation);
      return false;
    }
    if (this.elapsed < m.start) this.fastForwardTo(m.start);
    this.subUserIn();
    return true;
  }

  private fastForwardTo(targetElapsed: number) {
    this.elapsed = this.gameTime;
    // Reaching the end of regulation (or already past it) means finishing the game in the sim.
    if (targetElapsed >= this.regulation - 0.01 || this.period > 4) {
      this.simToFinal();
      return;
    }
    const delta = targetElapsed - this.elapsed;
    if (delta <= 0) return;
    this.subUserOut();
    const targetMargin = this.director ? Math.round(this.director.targetMargin(targetElapsed / this.regulation)) : this.margin + Math.round(this.rng.gauss() * 3);
    this.simPoints(delta, targetMargin);
    // Advance the clock across periods (never past the end of Q4: that is simToFinal's job).
    let remaining = delta;
    while (remaining > 0.0005) {
      const step = Math.min(remaining, this.clock);
      this.clock -= step;
      remaining -= step;
      if (this.clock <= 0.001 && remaining > 0.0005 && this.period < 4) {
        this.period++;
        this.clock = this.opts.quarterLength;
      } else if (this.clock <= 0.001) break;
    }
    this.clock = Math.max(0, this.clock);
    this.elapsed = this.gameTime;
    // Resume with a throw-in for whichever team, players already in formation.
    const team: 0 | 1 = this.rng.chance(0.5) ? 0 : 1;
    this.holder = null;
    for (const a of this.athletes) if (a.onCourt) this.resetAthlete(a);
    this.prepareInbound(team, 0, this.rng.chance(0.5) ? 2 : -2, 'sub', 0.8, true);
  }

  /** Score `seconds` of simulated play so the margin lands on `targetMargin`, spread over the bench-side stat lines. */
  private simPoints(seconds: number, targetMargin: number) {
    // Pace: the game's own so far (once there is enough of it), else about 2.4 points a minute a
    // team, an NBA rate; so a simulated stretch scores like the played ones around it.
    const played = this.gameTime;
    const pace = played > 90 ? clamp((this.scores[0] + this.scores[1]) / played / 2, 0.025, 0.08) : 0.04;
    const totalPts = Math.max(Math.abs(targetMargin - this.margin), Math.round(seconds * pace * 2));
    const deltaMargin = targetMargin - this.margin;
    let userPts = Math.round((totalPts + deltaMargin) / 2);
    let oppPts = totalPts - userPts;
    if (userPts < 0) { oppPts += -userPts; userPts = 0; }
    if (oppPts < 0) { userPts += -oppPts; oppPts = 0; }
    this.scores[0] += userPts;
    this.scores[1] += oppPts;
    const spread = (team: 0 | 1, pts: number) => {
      const guys = this.athletes.filter((a) => a.team === team && !a.isUser);
      while (pts > 0) {
        const g = this.rng.pick(guys);
        const v = pts >= 3 && this.rng.chance(0.3) ? 3 : Math.min(2, pts);
        g.stats.pts += v;
        g.stats.fgm++;
        g.stats.fga += this.rng.chance(0.5) ? 2 : 1;
        pts -= v;
      }
    };
    spread(0, userPts);
    spread(1, oppPts);
  }

  /** Simulate the rest of the game, overtime included, to its final score (career benches, or the player skips ahead). */
  simToFinal() {
    this.simDuel();
    this.subUserOut();
    this.ball.shot = null;
    this.ball.pass = null;
    const finalMargin = this.director ? this.director.finalMargin : this.margin + Math.round(this.rng.gauss() * 3);
    const left = this.period <= 4 ? this.regulation - this.gameTime : Math.max(0, this.clock);
    this.simPoints(left, finalMargin);
    this.clock = 0;
    if (this.period < 4) this.period = 4;
    // Still level (no script to follow): overtime, simulated.
    let guard = 0;
    while (this.margin === 0 && guard++ < 6) {
      this.period++;
      const userWins = this.opts.script ? this.opts.script.userWins : this.rng.chance(0.5);
      this.simPoints(this.otLength, (userWins ? 1 : -1) * (1 + this.rng.int(0, 4)));
    }
    if (this.margin === 0) this.scores[this.opts.script?.userWins === false ? 1 : 0] += 1;
    if (this.period > 4) this.events.push({ type: 'tip', team: 0, text: this.period === 5 ? 'OVERTIME' : `${this.period - 4} OVERTIMES` });
    this.elapsed = this.gameTime;
    this.inbound = null;
    this.phase = 'period';
    this.phaseTimer = 0;
    this.endPeriod();
  }

  /** Career: the user's player goes down and does not return. */
  injureUser() {
    if (!this.userAthlete) return;
    this.userInjured = true;
    this.momentPlan = [];
    this.events.push({ type: 'tip', team: 0, text: `INJURY · ${this.userAthlete.def.last.toUpperCase()} IS DOWN` });
    this.subUserOut();
  }

  subUserIn() {
    if (!this.userAthlete || this.userOnCourt) return;
    const u = this.userAthlete;
    const starter = this.onCourt(0).find((a) => a.def.pos === u.def.pos) ?? this.onCourt(0)[0];
    starter.onCourt = false;
    starter.char.root.visible = false;
    this.benchedStarter = starter;
    u.onCourt = true;
    u.slot = starter.slot;
    u.char.root.visible = true;
    u.pos.copy(starter.pos);
    u.vel.set(0, 0, 0);
    u.facing = u.yaw = starter.yaw;
    u.char.root.position.copy(u.pos);
    u.char.root.rotation.y = u.yaw;
    this.swapIn(starter, u);
    this.userOnCourt = true;
    this.controlled = u;
    this.updateHighlights();
    this.events.push({ type: 'sub', team: 0, text: `${u.def.last.toUpperCase()} CHECKS IN` });
  }

  subUserOut() {
    if (!this.userAthlete || !this.userOnCourt) return;
    const u = this.userAthlete;
    const starter = this.benchedStarter;
    if (starter) {
      starter.onCourt = true;
      starter.char.root.visible = true;
      starter.pos.copy(u.pos);
      starter.char.root.position.copy(starter.pos);
      this.swapIn(u, starter);
    }
    u.onCourt = false;
    u.char.root.visible = false;
    this.userOnCourt = false;
    this.controlled = null;
    this.updateHighlights();
  }

  /** Hand a substituted player's role (ball, throw-in duties) to their replacement without disturbing the play. */
  private swapIn(out: Athlete, inn: Athlete) {
    if (this.holder === out) {
      this.holder = inn;
      inn.ballHand = out.ballHand;
    }
    const ib = this.inbound;
    if (ib) {
      if (ib.inbounder === out) ib.inbounder = inn;
      if (ib.receiver === out) ib.receiver = inn;
      this.refreshInboundManual();
    }
  }

  /** Whether the current career moment has ended. */
  get momentOver(): boolean {
    if (!this.opts.career) return false;
    const m = this.momentPlan.find((m) => this.elapsed >= m.start && this.elapsed < m.end);
    return this.userOnCourt && !m;
  }

  // ---------------------------------------------------------------------------
  // Main update

  update(dt: number) {
    if (this.paused) return;
    this.time += dt;
    this.phaseTime[this.phase] = (this.phaseTime[this.phase] ?? 0) + dt;
    const mods = this.director
      ? this.director.mods(this.t01, this.margin, this.clock, this.userAthlete ? { pts: this.userAthlete.stats.pts, ast: this.userAthlete.stats.ast, reb: this.userAthlete.stats.reb } : undefined, this.userAthlete ? this.careerFraction() : this.t01)
      : null;

    // Phase machine.
    if (this.phase === 'intro' || this.phase === 'dead' || this.phase === 'period' || this.phase === 'end') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (this.phase === 'intro' || this.phase === 'dead') this.beginInboundPhase();
        else if (this.phase === 'period') this.nextPeriod();
      }
    }
    if (this.phase === 'inbound') this.updateInbound(dt, mods);
    if (this.phase === 'freethrow') this.updateFreeThrow(dt, mods);
    const live = this.phase === 'live';
    if (live && !this.clockHeld) {
      this.clock -= dt;
      this.elapsed = this.gameTime;
      this.shotClock -= dt;
      this.checkTakeover();
      this.checkDuel();
      // Streaks wear off with play unless fed (see streak.ts).
      for (const a of this.athletes) if (a.streak.state) this.streakNews(a, streakTick(a.streak, dt, a.onCourt));
      if (this.shotClock <= 0 && this.holder && !this.ball.shot) {
        this.shotClockViolation();
      }
    }
    if (this.phase === 'live' && this.clock <= 0) {
      this.clock = 0;
      this.soundHorn();
      // Let a shot in the air finish.
      if (!this.ball.shot) this.endPeriod();
    }

    // Controlled player input.
    // Dead balls are reset by the AI (like 2K); the user takes over once the throw-in is ready.
    const canInput = this.phase === 'live' || this.phase === 'inbound' || this.phase === 'freethrow';
    if (canInput && this.controlled && this.opts.userControlled && this.autopilot === 'stall') {
      if (this.phase === 'live') this.applyStall(dt);
    } else if (canInput && this.opts.userControlled && !this.autopilot) {
      for (const u of this.users) if (u.athlete && this.userActive(u)) this.applyUserInput(u, dt, mods);
    }
    for (const u of this.users) {
      const m = u.meter;
      if (!m.active) continue;
      m.t += dt;
      // The shot never went up (stripped, blocked out of the hands, whistle): drop the meter.
      if (!u.athlete || u.athlete.action.type !== 'shoot' || this.holder !== u.athlete) {
        m.active = false;
        m.endedAt = -10;
      }
    }

    // AI.
    for (const a of this.athletes) {
      if (!a.onCourt) continue;
      a.cooldown = Math.max(0, a.cooldown - dt);
      a.stunned = Math.max(0, a.stunned - dt);
      if (a.reachHeat) a.reachHeat = Math.max(0, a.reachHeat - dt * 0.35);
      if (this.isUserDriven(a)) continue;
      this.aiThink(a, dt, mods, this.phase === 'live');
    }
    if (this.holder && this.phase === 'live') this.autoHand(this.holder, dt);

    // Movement & actions.
    for (const a of this.athletes) {
      if (!a.onCourt) continue;
      this.updateAction(a, dt, mods);
      this.moveAthlete(a, dt);
    }
    this.separate();
    for (const a of this.athletes) if (a.onCourt) this.clampInside(a);
    if (this.phase === 'live' && !this.clockHeld) this.backcourtRules(dt);
    // Career: playing time, and the freak injury when the career calls for one.
    if (this.userOnCourt && this.phase === 'live' && !this.clockHeld) {
      this.userOnCourtTime += dt;
      const at = this.opts.career?.injuryAfter;
      if (at !== undefined && !this.userInjured && this.userOnCourtTime >= at && this.holder !== this.userAthlete) this.injureUser();
    }
    // A ball handler who steps on or over the line turns it over.
    if (this.phase === 'live' && this.holder) {
      const h = this.holder;
      const airborne = h.action.type === 'layup' || h.action.type === 'dunk' || h.action.type === 'shoot';
      if (!airborne && (Math.abs(h.pos.x) > HALF_L - 0.03 || Math.abs(h.pos.z) > HALF_W - 0.03)) this.holderOutOfBounds(h);
    }

    // A caught ball goes on the floor with the first move (until then he holds it: triple threat).
    const g = this.gathered;
    if (g && g !== this.holder) this.gathered = null;
    else if (g && this.phase === 'live' && g.action.type === 'none' && this.wantsToMove(g)) this.gathered = null;

    // Characters.
    for (const a of this.athletes) {
      if (!a.onCourt) continue;
      this.animate(a, dt);
    }

    this.courtSounds(dt);

    // Ball. (A picked-up dribble ends the moment the ball leaves his hands.)
    if (this.pickedUp && this.pickedUp !== this.holder) this.pickedUp = null;
    this.updateBall(dt, mods, this.phase === 'live');
    this.processBallEvents(mods);
    // On fire or ice cold: his ball (in his hands, his pass or his shot on its way) burns or frosts over.
    const bs = this.ball.shot;
    const bp = this.ball.pass;
    const owner =
      this.holder ??
      (this.ball.mode === 'shot' && bs ? this.athletes[this.athleteIndex(bs.shooterTeam as 0 | 1, bs.shooterIndex)] : this.ball.mode === 'pass' && bp ? this.athletes[this.athleteIndex(bp.fromTeam as 0 | 1, bp.fromIndex)] : null);
    const st = owner?.streak.state;
    this.ball.setAura(st === 'hot' ? 'fire' : st === 'cold' ? 'frost' : null);
    // (Whatever happened to it this frame, it ends the frame outside every body.)
    if (this.clearBall(this.ball.pos, this.holder || this.ball.mode === 'pass' ? null : this.ball.vel, this.holder)) this.ball.syncVisual();
    this.ball.updateAura(dt);

    // Camera.
    const cam = this.opts.camera;
    if (cam.mode !== 'cinematic') cam.attackDir = this.attackDir(this.possession);
    cam.update(dt, this.ball.pos, this.time);

    this.arena.update(this.time);
    if (Math.floor(this.time * 4) !== Math.floor((this.time - dt) * 4)) this.drawBoard();
  }

  /** A player holding a caught ball who is setting off (stick pushed, or the AI heading somewhere). */
  private wantsToMove(a: Athlete): boolean {
    if (a.move) return true;
    if (this.isUserDriven(a)) return (this.userOf(a)?.moveMag ?? 0) > 0.3;
    return a.vel.length() > 1.1 || hdist(a.pos, a.target) > 0.9;
  }

  /** Whether the user's input (rather than the AI) moves this player this frame. */
  private isUserDriven(a: Athlete): boolean {
    const u = this.userOf(a);
    if (!u || !this.opts.userControlled || this.autopilot === 'ai' || !this.userActive(u)) return false;
    if (this.autopilot === 'stall' && u.id !== 0) return false;
    if (this.autopilot === 'stall') return this.phase === 'live';
    if (this.phase === 'live') return true;
    // During a throw-in the user moves their player (to get open or deny), unless they are the inbounder.
    return this.phase === 'inbound' && !(this.inbound && a === this.inbound.inbounder);
  }

  private careerFraction() {
    // Fraction of the user's planned floor time that has been consumed.
    const c = this.opts.career!;
    const total = this.regulation * clamp(c.minutesShare, 0.15, 0.9);
    let played = 0;
    for (const m of this.momentPlan) played += clamp(this.elapsed - m.start, 0, m.end - m.start);
    return clamp(played / total, 0.02, 1);
  }

  private drawBoard() {
    const t0 = this.opts.teams[0];
    const t1 = this.opts.teams[1];
    const periodLabel = this.period <= 4 ? `Q${this.period}` : `OT${this.period - 4}`;
    this.arena.drawJumbotron(
      { abbr: t0.abbr, score: this.scores[0], color: t0.colors.primary },
      { abbr: t1.abbr, score: this.scores[1], color: t1.colors.primary },
      formatClock(this.clock),
      `${periodLabel}  ·  SHOT ${Math.max(0, Math.ceil(this.shotClock))}`,
    );
  }

  // ---------------------------------------------------------------------------
  // User input

  /**
   * 2K default controls. Offense with the ball: Square shoot, Cross pass,
   * Circle bounce pass, Triangle lob, right stick dribble moves. Off the ball:
   * Cross calls for the ball. Defense: Square steal, Triangle block, Cross switch.
   */
  private applyUserInput(u: UserSlot, dt: number, mods: Mods | null) {
    const a = u.athlete!;
    const s = this.userInput(u);
    const cam = this.opts.camera;
    const dir = cam.moveToWorld(s.move.x, s.move.y, this.tmp);
    const mag = Math.hypot(s.move.x, s.move.y);
    u.moveDir.copy(dir);
    u.moveMag = mag;
    if (this.phase === 'freethrow') {
      // At the line: the shooter times the free throw; everyone else lines up (the AI walks them there).
      this.freeThrowInput(u, a, s, mods);
      return;
    }
    a.sprint = s.sprint;
    const ib = this.inbound;
    // Throw-in: aim with the stick, pick the pass with the pass buttons (hold pass to pick the receiver).
    if (this.phase === 'inbound' && ib && a === ib.inbounder && this.holder === a) {
      if (mag > 0.2) a.facing = Math.atan2(dir.x, dir.z);
      const ready = a.action.type === 'none';
      if (!this.handlePassInput(u, a, s, mag > 0.2 ? dir : null, ready, mods)) {
        const style: PassStyle | null = s.pressed.y ? 'lob' : null;
        if (style && ready) {
          const t = this.pickPassTarget(a, mag > 0.2 ? dir : null, mods, style === 'lob');
          if (t) this.startPass(a, t, style);
        }
      }
      return;
    }
    if (this.holder !== a) {
      u.passHold = null;
      u.pickHold = null;
      u.passIcons = null;
      u.iconPick = null;
    }
    const busy = a.action.type !== 'none' && a.action.type !== 'catch';
    const planted = a.screen?.phase === 'set';
    if (this.dribbleDead(a)) {
      // Dribble picked up: plant the pivot foot. The stick turns him on it; he cannot travel.
      a.vel.multiplyScalar(1 - Math.min(1, dt * 14));
      a.target.copy(a.pos);
      if (!busy && mag > 0.3) {
        const want = Math.atan2(dir.x, dir.z);
        let d = want - a.facing;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        a.facing += clamp(d, -dt * 7, dt * 7);
      }
    } else if (!busy && !planted && mag < 0.3 && this.holder !== a && this.ball.mode === 'pass' && this.ball.pass?.fromTeam === a.team && this.athleteIndex(a.team, this.ball.pass.toIndex) === this.athletes.indexOf(a) && !a.oop) {
      // Catch assist: a pass coming to him and the stick left alone: he steps to meet it.
      const meet = this.passMeet(a, this.tmpM);
      const dx = meet.x - a.pos.x;
      const dz = meet.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      const v = d > 0.05 ? Math.min(this.maxSpeed(a), d * 4) : 0;
      a.vel.lerp(this.tmp2.set(d > 0.05 ? (dx / d) * v : 0, 0, d > 0.05 ? (dz / d) * v : 0), Math.min(1, dt * 11));
      a.target.copy(meet);
    } else if (!busy && !planted && !(a.move && !a.move.auto)) {
      const speed = this.maxSpeed(a) * mag;
      a.target.copy(a.pos).addScaledVector(dir, 2);
      const desired = this.tmp2.copy(dir).multiplyScalar(speed);
      a.vel.lerp(desired, Math.min(1, dt * 11));
      if (mag > 0.05) a.facing = Math.atan2(dir.x, dir.z);
      else if (this.holder === a) {
        const b = this.basket(a.team, this.tmp3);
        a.facing = Math.atan2(b.x - a.pos.x, b.z - a.pos.z);
      }
    }
    if (this.phase !== 'live') return;
    const hasBall = this.holder === a;
    // An armed one-touch pass only carries to a catch by the player we control.
    if (u.passArmed && this.ball.mode !== 'pass' && !hasBall) u.passArmed = null;
    if (hasBall) {
      const fakeReady = a.action.type === 'fake' && a.action.t > FAKE_RECOVER;
      const ready = a.action.type === 'none' || a.action.type === 'catch' || fakeReady;
      // Pass (chest or bounce): tap for the best target, hold to pick a receiver (the other buttons pick while it is held).
      const passing = this.handlePassInput(u, a, s, mag > 0.2 ? dir : null, ready, mods);
      // Screen: tap to call the best screener, hold to pick who sets it (the other buttons pick while it is held).
      // (Not in a frame the pass buttons used: the button that picked a receiver is not also a call for a screen.)
      const choosing = passing || this.handlePickInput(u, a, s);
      // Shoot: hold & release the shoot button, or pull the skill stick down and hold, then flick it up
      // (or let go) to release; with either, a quick tap is a pump fake. Holding shoot from before the
      // catch shoots on the catch.
      const catchAndShoot = s.held.a && u.shootArmed;
      const by: UserSlot['shotBy'] = s.pressed.a || catchAndShoot ? 'button' : s.pressed.stick ? 'stick' : null;
      if (!choosing && by && ready && a.action.type !== 'shoot') {
        u.shootArmed = false;
        if (catchAndShoot) this.events.push({ type: 'tip', team: a.team, text: 'CATCH & SHOOT' });
        const b = this.basket(a.team, this.tmp3);
        const d = Math.hypot(b.x - a.pos.x, b.z - a.pos.z);
        const toward = (b.x - a.pos.x) * Math.sin(a.facing) + (b.z - a.pos.z) * Math.cos(a.facing) > 0;
        // How far out he can take off from depends on how fast he is coming at the rim, his height and his vertical.
        const range = finishRange({ toward: d > 0.01 ? (a.vel.x * (b.x - a.pos.x) + a.vel.z * (b.z - a.pos.z)) / d : 0, height: a.def.height, dunk: a.def.ratings.dunk });
        if (d < Math.max(range.layup, range.dunk) && toward) {
          this.startAction(a, d < range.dunk ? 'dunk' : 'layup');
        } else if (!catchAndShoot && !(by === 'stick' ? s.held.stick : s.held.a)) {
          // Tapped and let go between two frames: straight into the pump fake.
          this.startAction(a, 'fake');
        } else {
          this.startAction(a, 'shoot');
          u.shotBy = catchAndShoot ? null : by;
          a.action.greenW = this.greenWindowFor(a, mods);
          u.meter = { active: true, t: 0, fade: a.action.fade ?? 0, win: shotWindowOf(a.action), greenW: a.action.greenW, green: false, release: null, quality: null, endedAt: -10 };
        }
      }
      if (a.action.type === 'shoot' && !a.action.released) {
        const letGo = u.shotBy === 'stick' ? !s.held.stick : !s.held.a;
        if (letGo && u.shotBy !== null && a.action.t < FAKE_WINDOW) {
          // Let go before leaving the floor: it was a pump fake.
          u.meter = { active: false, t: 0, fade: 0, win: shotWindow(0), greenW: GREEN_BASE, green: false, release: null, quality: null, endedAt: -10 };
          u.shotBy = null;
          this.startAction(a, 'fake');
        } else if (letGo) {
          a.action.released = true;
          a.action.releaseAt = a.action.t;
          u.meter.release = a.action.t;
        }
      }
      // Lob passes (and a one-touch pass armed while the ball was on its way here) go straight away.
      const armed = u.passArmed && this.time - u.passArmed.at < 1.4 ? u.passArmed : null;
      const style: PassStyle | null = choosing ? null : s.pressed.y ? 'lob' : armed ? armed.style : null;
      if (style && ready && a.action.type !== 'shoot') {
        const aim = mag > 0.2 ? dir : armed?.dir ?? null;
        const target = this.pickPassTarget(a, aim, mods, style === 'lob');
        if (target) {
          if (armed && !s.pressed.x && !s.pressed.y) this.events.push({ type: 'tip', team: a.team, text: 'ONE-TOUCH PASS' });
          this.startPass(a, target, style);
        }
        u.passArmed = null;
      }
      // Skill stick: dribble moves read relative to the way the player faces.
      if (s.flick && !this.dribbleDead(a) && a.action.type === 'none' && (!a.move || a.move.auto) && a.cooldown <= 0) {
        const w = cam.moveToWorld(s.flick.x, s.flick.y, this.tmpA);
        if (a.move) this.endMove(a);
        this.startDribbleMove(a, this.moveFromFlick(a, w), mods);
      }
    } else if (a.team === this.possession) {
      // L1 / LB / F off the ball, standing still: set a screen right here (held while the button is held).
      if (s.pressed.pick && a.vel.length() < 1.6 && a.action.type === 'none') this.setScreen(a, null, true);
      if (a.screen?.manual && a.screen.phase === 'set') {
        a.vel.set(0, 0, 0);
        if (!s.held.pick || this.time > a.screen.until) this.releaseScreen(a);
      }
      // Triangle off the ball: go up for a rebound / tip.
      if (s.pressed.y && a.action.type === 'none' && a.cooldown <= 0 && this.ball.mode === 'loose') this.startAction(a, 'block');
      // Shoot pressed before the ball arrives: arm a catch-and-shoot.
      if (s.pressed.a) u.shootArmed = true;
      // A pass button while our pass is in the air arms a one-touch pass for whoever we control on the catch.
      const ourPassInAir = this.ball.mode === 'pass' && this.ball.pass?.fromTeam === a.team;
      const armStyle: PassStyle | null = s.pressed.b ? 'chest' : s.pressed.x ? 'bounce' : s.pressed.y && ourPassInAir ? 'lob' : null;
      if (armStyle && ourPassInAir) {
        u.passArmed = { style: armStyle, dir: mag > 0.2 ? dir.clone() : null, at: this.time };
      } else if (s.pressed.b) {
        this.callForBall = { who: a, at: this.time };
        this.events.push({ type: 'tip', team: a.team, text: 'CALLING FOR IT' });
      }
    } else {
      // (Not while still off balance from a reach that found nothing.)
      if (s.pressed.a && a.action.type === 'none' && a.cooldown <= 0 && a.stunned <= 0) this.startAction(a, 'steal');
      if (s.pressed.y && a.action.type === 'none' && a.cooldown <= 0) this.startAction(a, 'block');
      if (s.pressed.b) this.switchControlled(u);
    }
    if (!s.held.a) u.shootArmed = false;
  }

  /**
   * The pass buttons with the ball: chest pass and bounce pass work the same way. A tap passes to the
   * best target (aimed with the stick); holding it shows a button over each teammate's head (the
   * other buttons: see ICON_BUTTONS, BOUNCE_BUTTONS), and pressing one (or tapping the icon) passes
   * to him that way. Letting go once the icons are up without choosing cancels. Returns true while a
   * pass button is being held, when the other buttons belong to the receivers.
   */
  private handlePassInput(u: UserSlot, a: Athlete, s: InputState, aim: THREE.Vector3 | null, ready: boolean, mods: Mods | null): boolean {
    for (const [button, style, buttons] of [['b', 'chest', ICON_BUTTONS], ['x', 'bounce', BOUNCE_BUTTONS]] as const) {
      if (!s.pressed[button] || u.passHold || u.pickHold || !ready) continue;
      if (!s.held[button]) {
        // Tapped and let go between two frames.
        const t = this.pickPassTarget(a, aim, mods);
        if (t) this.startPass(a, t, style);
        return false;
      }
      const mates = this.teammates(a).sort((p, q) => p.slot - q.slot).slice(0, buttons.length);
      u.passHold = { at: this.time, icons: mates.map((m, i) => ({ athlete: m, button: buttons[i] })), style, button };
      u.iconPick = null;
      break;
    }
    const h = u.passHold;
    if (!h) {
      if (!u.pickHold) {
        u.passIcons = null;
        u.iconPick = null;
      }
      return false;
    }
    const shown = this.time - h.at >= ICON_PASS_DELAY;
    u.passIcons = shown ? h.icons : null;
    u.iconKind = h.style === 'bounce' ? 'bounce' : 'pass';
    u.iconHeld = h.button;
    let pick: Athlete | null = u.iconPick && h.icons.some((i) => i.athlete === u.iconPick) ? u.iconPick : null;
    u.iconPick = null;
    for (const ic of h.icons) if (s.pressed[ic.button]) pick = ic.athlete;
    if (pick && pick.onCourt) {
      if (ready) this.startPass(a, pick, h.style);
      u.passHold = null;
      u.passIcons = null;
      return true;
    }
    if (!s.held[h.button]) {
      // Let go: a quick tap is a normal pass; after the icons came up it is a change of mind.
      if (!shown && ready) {
        const t = this.pickPassTarget(a, aim, mods);
        if (t) this.startPass(a, t, h.style);
      }
      u.passHold = null;
      u.passIcons = null;
    }
    return true;
  }

  /**
   * The screen button with the ball. A tap calls the best screener over; holding it shows a button
   * over each teammate's head, and pressing one (or tapping the icon) calls that player to set it.
   * Letting go once the icons are up without choosing cancels. Returns true while it is held, when
   * the other buttons belong to the screeners.
   */
  private handlePickInput(u: UserSlot, a: Athlete, s: InputState): boolean {
    if (s.pressed.pick && !u.pickHold && !u.passHold) {
      if (!s.held.pick) {
        // Tapped and let go between two frames.
        this.callScreen(a);
        return false;
      }
      const mates = this.teammates(a)
        .filter((m) => !this.userOf(m) || this.autopilot === 'ai')
        .sort((p, q) => p.slot - q.slot)
        .slice(0, PICK_BUTTONS.length);
      u.pickHold = { at: this.time, icons: mates.map((m, i) => ({ athlete: m, button: PICK_BUTTONS[i] })) };
      u.iconPick = null;
    }
    const h = u.pickHold;
    if (!h) return false;
    const shown = this.time - h.at >= ICON_PASS_DELAY;
    u.passIcons = shown ? h.icons : null;
    u.iconKind = 'pick';
    u.iconHeld = 'pick';
    let pick: Athlete | null = u.iconPick && h.icons.some((i) => i.athlete === u.iconPick) ? u.iconPick : null;
    u.iconPick = null;
    for (const ic of h.icons) if (s.pressed[ic.button]) pick = ic.athlete;
    if (pick && pick.onCourt) {
      this.callScreen(a, pick);
      u.pickHold = null;
      u.passIcons = null;
      return true;
    }
    if (!s.held.pick) {
      // Let go: a quick tap calls the best screener; after the icons came up it is a change of mind.
      if (!shown) this.callScreen(a);
      u.pickHold = null;
      u.passIcons = null;
    }
    return true;
  }

  /** A teammate's icon was tapped or clicked: pass to him (a pass button held) or call him to screen (screen held). */
  iconPass(userId: 0 | 1, target: Athlete) {
    const u = this.users[userId];
    if (u?.passHold || u?.pickHold) u.iconPick = target;
  }

  get meter() {
    return this.users[0].meter;
  }

  /** Adversarial test behaviour: never shoot, keep the ball away from defenders. */
  private applyStall(dt: number) {
    const a = this.controlled!;
    a.sprint = true;
    if (this.holder === a) {
      const { who } = this.nearestOpponent(a);
      const away = this.tmp.set(0, 0, 0);
      if (who) away.copy(a.pos).sub(who.pos).setY(0).normalize();
      // Stay in bounds: steer toward the centre when near the edge.
      if (Math.abs(a.pos.x) > HALF_L - 1.5) away.x = -Math.sign(a.pos.x);
      if (Math.abs(a.pos.z) > HALF_W - 1.5) away.z = -Math.sign(a.pos.z);
      a.vel.lerp(this.tmp2.copy(away).multiplyScalar(this.maxSpeed(a)), Math.min(1, dt * 11));
      if (away.lengthSq() > 0.01) a.facing = Math.atan2(away.x, away.z);
    } else {
      a.vel.multiplyScalar(0.9);
    }
  }

  // ---------------------------------------------------------------------------
  // AI

  private maxSpeed(a: Athlete) {
    const r = a.def.ratings.speed / 100;
    let s = WALK_SPEED * (0.8 + r * 0.35);
    if (a.sprint) s = SPRINT_SPEED * (0.8 + r * 0.35);
    if (this.holder === a) s *= 0.93;
    if (a.stunned > 0) s *= 0.15;
    return s;
  }

  private aiThink(a: Athlete, dt: number, mods: Mods | null, live: boolean) {
    const offense = a.team === this.possession;
    const myForce = mods && mods.force > 0 ? (mods.forceDir > 0 ? a.team === 0 : a.team === 1) : false; // force pushes in my favour
    const theirForce = mods && mods.force > 0 ? !myForce : false;
    a.sprint = false;
    if (this.phase === 'end' || this.phase === 'period') {
      a.target.copy(a.pos);
      return;
    }
    if (!live) {
      if (this.ft) {
        // Free throws: walk to the lane spots, face the rim.
        this.ftTarget(a, a.target);
        a.sprint = hdist(a.pos, a.target) > 4;
        if (hdist(a.pos, a.target) < 0.35) {
          const b = this.basket(this.ft.team, this.tmpA);
          a.facing = Math.atan2(b.x - a.pos.x, b.z - a.pos.z);
        }
        return;
      }
      const ib = this.inbound;
      if (ib) {
        if (this.time >= a.reactAt || a === ib.inbounder) this.deadBallTarget(a, a.target);
        const far = hdist(a.pos, a.target);
        a.sprint = a === ib.inbounder ? far > 2.5 : far > 7;
      }
      return;
    }
    // Individual reaction delay after a change of possession.
    if (this.time < a.reactAt && this.holder !== a) return;
    // Loose ball: chase it if you are among the closest.
    if (this.ball.mode === 'loose') {
      const d = hdist(a.pos, this.ball.pos);
      const landing = this.tmp.copy(this.ball.pos).addScaledVector(this.ball.vel, 0.35);
      const chasers = this.athletes.filter((x) => x.onCourt && x.team === a.team).sort((x, y) => hdist(x.pos, landing) - hdist(y.pos, landing));
      const rank = chasers.indexOf(a);
      if (rank < (d < 6 ? 3 : 2)) {
        // Run to it, not onto it: stop a step short so it is in front of him to pick up.
        const lx = landing.x - a.pos.x;
        const lz = landing.z - a.pos.z;
        const ll = Math.hypot(lx, lz);
        if (ll > 0.4) {
          const short = ll > 0.5 ? 0.5 / ll : 1;
          a.target.set(landing.x - lx * short, 0, landing.z - lz * short);
        } else {
          // Standing on it: a step back so it is in front of him.
          a.target.set(landing.x - Math.sin(a.yaw) * 0.5, 0, landing.z - Math.cos(a.yaw) * 0.5);
        }
        a.sprint = ll > 2;
      } else {
        this.homeSpot(a);
      }
      return;
    }
    if (this.ball.mode === 'pass' && this.ball.pass) {
      const p = this.ball.pass;
      const receiver = this.athletes[this.athleteIndex(p.fromTeam as 0 | 1, p.toIndex)];
      if (a === receiver) {
        // Meet the ball (an alley-oop's takeoff run is planned: see oopRun).
        if (!a.oop) this.passMeet(a, a.target);
        a.sprint = hdist(a.pos, a.target) > 2.5;
        return;
      }
      if (!offense && theirForce) {
        // Jump the passing lane.
        a.target.set(this.ball.pos.x + this.ball.vel.x * 0.25, 0, this.ball.pos.z + this.ball.vel.z * 0.25);
        a.sprint = true;
        return;
      }
    }
    if (offense) this.aiOffense(a, dt, mods, myForce, theirForce);
    else this.aiDefense(a, dt, mods, myForce, theirForce);
  }

  /**
   * Where the receiver goes to meet a pass in the air: the spot it was thrown to, a step short of it
   * so it comes into his hands in front of him (or, if it is already past there, where it is going).
   */
  private passMeet(a: Athlete, out: THREE.Vector3): THREE.Vector3 {
    const b = this.ball;
    const p = b.pass;
    if (p?.to && p.arrive !== undefined && this.time < p.arrive + 0.05) {
      const bx = b.pos.x - p.to.x;
      const bz = b.pos.z - p.to.z;
      const l = Math.hypot(bx, bz) || 1;
      out.set(p.to.x + (bx / l) * 0.35, 0, p.to.z + (bz / l) * 0.35);
    } else out.set(b.pos.x + b.vel.x * 0.3, 0, b.pos.z + b.vel.z * 0.3);
    out.x = clamp(out.x, -HALF_L + 0.3, HALF_L - 0.3);
    out.z = clamp(out.z, -HALF_W + 0.3, HALF_W - 0.3);
    return out;
  }

  private athleteIndex(team: 0 | 1, slot: number) {
    return this.athletes.findIndex((x) => x.team === team && x.slot === slot && x.onCourt);
  }

  private aiOffense(a: Athlete, dt: number, mods: ReturnType<Director['mods']> | null, myForce: boolean, theirForce: boolean) {
    const basket = this.basket(a.team, this.tmp3);
    const isHandler = this.holder === a;
    if (!isHandler && a.screen) {
      this.aiScreener(a, dt);
      return;
    }
    if (!isHandler) {
      const ref = this.holder ? this.holder.pos : this.ball.pos;
      const dirA = this.attackDir(a.team);
      if (dirA * ref.x < 1.5) {
        // Ball still in the backcourt: run the floor in lanes.
        a.cutting = false;
        a.posting = false;
        this.transitionTarget(a, ref, a.target);
        a.sprint = dirA * (a.target.x - a.pos.x) > 3 && hdist(a.pos, a.target) > 5;
        return;
      }
      // Spot up, with occasional cuts. Career: when the director wants to feed the user, get open.
      a.cutTimer -= dt;
      if (a.cutTimer <= 0) {
        a.cutTimer = this.rng.float(2.5, 5.5);
        // A big man with a post game goes down to the block and asks for it; anyone may cut.
        const post = !a.posting && !a.cutting && !a.isUser && a.lean.post >= 1 && this.rng.chance(0.3 + 0.5 * (a.lean.post - 1));
        a.posting = post;
        a.cutting = !post && !a.cutting && this.rng.chance(a.isUser ? 0.6 : 0.3);
      }
      this.spotWorld(a.team, a.slot, a.target);
      if (a.posting) {
        // The low block on the ball's side, sealing his man behind him.
        const side = (this.holder ? this.holder.pos.z : a.pos.z) >= 0 ? 1 : -1;
        a.target.set(basket.x - dirA * 2.7, 0, side * 2.5);
        a.sprint = hdist(a.pos, a.target) > 3;
        return;
      }
      // A teammate driving: a big man off the ball slides to the dunker's spot (low on the weak
      // side of the rim) for the dump-off when the help steps up.
      const drv = this.holder;
      if (drv && drv !== a && drv.driving && (a.def.pos === 'C' || a.def.pos === 'PF') && !a.isUser && Math.hypot(basket.x - drv.pos.x, basket.z - drv.pos.z) < 7.5) {
        a.target.set(basket.x - dirA * 0.4, 0, drv.pos.z > 0 ? -1.9 : 1.9);
        a.sprint = hdist(a.pos, a.target) > 1.5;
        return;
      }
      if (a.cutting) {
        a.target.x = basket.x - dirA * this.rng.float(1.5, 2.5);
        a.target.z = a.target.z * 0.3;
        a.sprint = true;
      } else if (this.holder && hdist(this.holder.pos, a.target) < 2.2) {
        // Stay spaced from the ball handler.
        a.target.z += a.target.z > 0 ? 1.5 : -1.5;
      }
      return;
    }
    // Ball handler.
    if (a.action.type !== 'none' && a.action.type !== 'catch') return;
    if (a.move && !a.move.auto) return;
    if (this.dribbleDead(a)) {
      // Dribble picked up (a fake that didn't get a bite): shoot it if it is a decent look, else move it.
      a.target.copy(a.pos);
      a.decisionTimer -= dt;
      if (a.decisionTimer > 0) return;
      a.decisionTimer = this.rng.float(0.15, 0.35);
      const dd = Math.hypot(basket.x - a.pos.x, basket.z - a.pos.z);
      const open = this.nearestOpponent(a).dist;
      // A side bet's duel being forced: the ball goes to its man, and a man whose shot could not
      // count (or would not be enough from here) moves it on, unless the shot clock says otherwise.
      const hm = this.duelHot();
      const his = !!hm && hm !== a && hm.team === a.team;
      const hold = this.shotClock >= 4 && (his || this.duelUse(a) === 0 || (hm === a && duelSwing(this.duelLead, this.duel!.need!) >= 3 && !this.isThree(a.team, a.pos)));
      if (his && this.shotClock >= 4 && hdist(a.pos, hm!.pos) > 1) this.startPass(a, hm!, 'chest');
      else if (!hold && dd < 8.5 && (open > 1.3 || this.shotClock < 4 || this.rng.chance(0.35))) {
        this.aiTally['dead:shoot'] = (this.aiTally['dead:shoot'] ?? 0) + 1;
        this.startAction(a, 'shoot');
      }
      else {
        const t = this.pickPassTarget(a, null, mods);
        if (t) this.startPass(a, t, 'chest');
        else this.startAction(a, 'shoot');
      }
      return;
    }
    // Come off a teammate's ball screen (theirs or the user's).
    // (Not once he is driving, and not a screen he is already past: he goes on at the rim.)
    const dirS = this.attackDir(a.team);
    const scr = a.driving ? null : this.teammates(a).find((m) => m.screen?.phase === 'set' && !m.screen.used && hdist(m.pos, a.pos) < 4.2 && dirS * (m.pos.x - a.pos.x) > -0.4);
    if (scr) {
      this.useScreen(a, scr);
      return;
    }
    // A teammate (the user, in career mode) calling for the ball.
    const call = this.callForBall;
    if (call && call.who.onCourt && call.who.team === a.team && call.who !== a && this.time - call.at < 1.3 && a.action.type === 'none') {
      this.callForBall = null;
      this.startPass(a, call.who, 'chest');
      return;
    }
    const d = Math.hypot(basket.x - a.pos.x, basket.z - a.pos.z);
    const { who: defender, dist: openness } = this.nearestOpponent(a);
    const inFrontcourt = (basket.x - a.pos.x) * this.attackDir(a.team) < HALF_L + 2 && Math.abs(a.pos.x - basket.x) < HALF_L;
    const needScore = myForce; // our team must score now
    const mustStall = theirForce; // our team should not score (but can't just hold: shot clock + steals handle it)
    void mustStall;
    a.decisionTimer -= dt;
    // Alley-oop: a teammate going hard at the rim (a cutter, the roll man) with nobody sitting on the catch.
    if (a.cooldown <= 0 && this.time - a.lastCatch > 0.25 && this.rng.chance(dt * 0.13 * (a.def.ratings.pass / 80) * (needScore ? 1.8 : theirForce ? 0.3 : 1))) {
      const m = this.oopTarget(a);
      if (m) {
        this.startPass(a, m, 'lob');
        a.driving = false;
        return;
      }
    }
    // (A man whose basket a side bet's duel could not let count pulls out of his drive and moves it on.)
    // (Nor does a teammate of the man a duel is being forced for: the ball is his.)
    const hotMan = this.duelHot();
    const forHim = !!hotMan && hotMan !== a && hotMan.team === a.team;
    // (And the man himself, with three or more to find, takes nothing at the rim: it has to be a three.)
    const mustBe3 = hotMan === a && duelSwing(this.duelLead, this.duel!.need!) >= 3;
    if (a.driving && this.shotClock > 5 && (this.duelUse(a) === 0 || forHim || mustBe3)) a.driving = false;
    if (a.driving) {
      a.target.set(basket.x - this.attackDir(a.team) * 0.6, 0, basket.z + (a.pos.z > 0 ? 0.5 : -0.5));
      a.sprint = true;
      // Takes off from as far as his speed, height and vertical allow; a big man waiting under the
      // rim gets a floater from just outside layup range instead.
      const toRim = d > 0.01 ? (a.vel.x * (basket.x - a.pos.x) + a.vel.z * (basket.z - a.pos.z)) / d : 0;
      const range = finishRange({ toward: toRim, height: a.def.height, dunk: a.def.ratings.dunk });
      const guard = this.rimGuard(a);
      // (With a big man waiting he goes up closer, or floats it over him from outside.)
      if (d < Math.max(range.layup, range.dunk) * (guard ? 0.75 : 0.88)) {
        const dunk = d < range.dunk && a.def.ratings.dunk >= 70 && this.rng.chance(0.65 + (needScore ? 0.3 : 0));
        this.startAction(a, dunk ? 'dunk' : 'layup');
        a.driving = false;
      } else if (d < FLOATER_MAX - 0.4 && d > Math.max(range.layup, range.dunk) && this.time - a.driveReadAt > 1.5 && (guard || (this.defenderAhead(a, basket)?.dist ?? 9) < 1.7)) {
        // Help is waiting: he reads it once. Take the big man on (when he has the size or the lift
        // for it), float it over him, pull up in front of him, or find the man the help left.
        a.driveReadAt = this.time;
        const r = a.def.ratings;
        const hot = a.streak.state === 'hot' ? 1.15 : a.streak.state === 'cold' ? 0.82 : 1;
        const front = this.defenderAhead(a, basket);
        const big = guard ?? front?.who ?? null;
        const edge = big ? clamp(1 + 1.5 * (a.def.height - big.def.height) + (r.dunk - big.def.ratings.block) / 110, 0.6, 1.3) : 1;
        const touch = ((r.inside + r.mid) / 2) * this.streakK(a);
        const pullContest = front ? clamp(1 - front.dist / 2.2, 0, 1) * 0.8 : 0.2;
        const kick = this.bestLook(a, basket, mods);
        const read = choose<'rim' | 'float' | 'pullup' | 'kick'>(
          [
            // (Going at a shot-blocker risks getting it sent back: the better he is at it, the more.)
            { what: 'rim', value: 2 * rimChance({ inside: r.inside * this.streakK(a), contest: guard ? 0.85 : 0.6, canDunk: r.dunk >= 70 }) * edge * (1 - (guard ? 0.38 : 0.15) * ((big?.def.ratings.block ?? 60) / 80)) * a.lean.rim * this.zoneK(a.team, 'rim') * hot },
            { what: 'float', value: toRim > 2.2 ? 2 * 0.5 * Math.pow(touch / 78, 1.3) * 0.72 * a.lean.float * this.zoneK(a.team, 'float') * hot : 0 },
            { what: 'pullup', value: d > 3.2 ? 2 * jumperChance({ three: false, dist: d, rating: (d < 4.5 ? r.inside : r.mid) * this.streakK(a), contest: pullContest }) * 0.9 * a.lean.mid * this.zoneK(a.team, 'mid') * hot : 0 },
            { what: 'kick', value: kick ? kick.value * a.lean.pass * 0.85 * (needScore ? 0.8 : 1) : 0 },
          ],
          () => this.rng.next(),
        );
        if (read) this.aiTally[`read:${read.what}`] = (this.aiTally[`read:${read.what}`] ?? 0) + 1;
        if (read?.what === 'float') {
          this.startAction(a, 'shoot', undefined, { floater: true });
          a.driving = false;
        } else if (read?.what === 'pullup') {
          this.startAction(a, 'shoot');
          a.driving = false;
        } else if (read?.what === 'kick' && kick) {
          this.startPass(a, kick.to);
          a.driving = false;
        }
      } else {
        // Only a defender still in front of him counts: one he has blown by (beside or behind him)
        // is no reason to stop and dance or to kick it out; he keeps going at the rim.
        const front = this.defenderAhead(a, basket);
        if (front && front.dist < 1.5 && front.dist > 0.9 && a.cooldown <= 0 && this.rng.chance(dt * 1.1)) {
          this.startDribbleMove(a, this.rng.pick(['cross', 'spin', 'behind'] as MoveKind[]), mods);
        } else if (front && front.dist < 0.9 && this.rng.chance(dt * 1.5)) {
          // Blocked off: kick it out to the best look, or (a scorer with the touch for it) rise up
          // over him with a fadeaway.
          const r = a.def.ratings;
          const kick = this.bestLook(a, basket, mods);
          const rating = (d < 4.5 ? r.inside : r.mid) * this.streakK(a);
          const fadeV = d > 2.6 && d < 7 ? 2 * jumperChance({ three: false, dist: d, rating, contest: 0.45 }) * 0.8 * Math.max(a.lean.mid, a.lean.post) * this.zoneK(a.team, 'mid') : 0;
          const out = choose<'kick' | 'fade'>([{ what: 'kick', value: kick ? kick.value * a.lean.pass : 0.01 }, { what: 'fade', value: fadeV }], () => this.rng.next());
          if (out?.what === 'fade') {
            this.aiTally['blocked:fade'] = (this.aiTally['blocked:fade'] ?? 0) + 1;
            this.startAction(a, 'shoot', undefined, { fade: this.rng.float(0.5, 0.9) });
            a.driving = false;
          } else {
            const t = kick?.to ?? this.pickPassTarget(a, null, mods);
            if (t) {
              this.startPass(a, t);
              a.driving = false;
            }
          }
        }
      }
      return;
    }
    if (a.decisionTimer > 0) {
      // Keep moving to the current target while deciding; face the basket.
      if (hdist(a.pos, a.target) < 0.5) a.target.copy(a.pos);
      return;
    }
    a.decisionTimer = this.rng.float(0.3, 0.6);
    const r = a.def.ratings;
    const three = this.isThree(a.team, a.pos);
    const shotClockPressure = this.shotClock < 4.5;
    // 1. Easy finish.
    const easy = finishRange({ toward: d > 0.01 ? (a.vel.x * (basket.x - a.pos.x) + a.vel.z * (basket.z - a.pos.z)) / d : 0, height: a.def.height, dunk: r.dunk });
    const noShot = this.duelUse(a) === 0 || forHim || mustBe3;
    if (d < Math.max(2.4, easy.layup * 0.9) && (openness > 0.9 || shotClockPressure || needScore) && (!noShot || shotClockPressure)) {
      const dunk = d < Math.max(2.2, easy.dunk) && r.dunk >= 70 && this.rng.chance(0.6);
      this.startAction(a, dunk ? 'dunk' : 'layup');
      return;
    }
    // 2. Shot clock.
    if (shotClockPressure && inFrontcourt) {
      this.aiTally[`clock:${three ? 'three' : 'two'}`] = (this.aiTally[`clock:${three ? 'three' : 'two'}`] ?? 0) + 1;
      this.startAction(a, 'shoot');
      return;
    }
    if (!inFrontcourt || Math.abs(a.pos.x - basket.x) > 11) {
      // Bring the ball up.
      a.target.set(basket.x - this.attackDir(a.team) * 7.5, 0, a.pos.z * 0.5);
      a.sprint = Math.abs(a.pos.x - basket.x) > 15;
      return;
    }
    const timeHeld = this.time - a.lastCatch;
    // A side bet's duel being forced (see duel.ts): the man who has points to find gets the ball and
    // takes his shot at once (from three when it is three or more and he is out there), and the
    // other team's bots get theirs up quickly so the ball comes back.
    if (hotMan && timeHeld > 0.4) {
      if (a === hotMan) {
        const want3 = duelSwing(this.duelLead, this.duel!.need!) >= 3;
        if (want3) {
          // Three or more to find: it has to be a three, so he steps out behind the line for it
          // (straight out from the rim through where he is; from the top if that is the corner).
          if (three || shotClockPressure) this.startAction(a, 'shoot');
          else {
            const ox = a.pos.x - basket.x;
            const oz = a.pos.z - basket.z;
            const ol = Math.hypot(ox, oz) || 1;
            const out = THREE_R + 0.45;
            a.target.set(basket.x + (ox / ol) * out, 0, basket.z + (oz / ol) * out);
            if (Math.abs(a.target.z) > HALF_W - 1.2 || Math.abs(a.target.x) > HALF_L - 1.2) a.target.set(basket.x - this.attackDir(a.team) * out, 0, 0);
            a.driving = false;
          }
          return;
        }
        if (d < 6.5) this.startAction(a, 'shoot');
        else if (timeHeld > 1.6 && d < 8.5) this.startAction(a, 'shoot');
        else a.driving = true;
        return;
      }
      if (hotMan.team === a.team) {
        // Get it to him (once he is up the floor, and not through a defender's hands: they can't take it anyway).
        const dm = hdist(a.pos, hotMan.pos);
        const up = this.attackDir(a.team) * hotMan.pos.x > 0.4 && Math.abs(hotMan.pos.x) < HALF_L - 0.3 && Math.abs(hotMan.pos.z) < HALF_W - 0.3;
        if (up && dm > 1 && dm < 20 && a.action.type === 'none') {
          this.startPass(a, hotMan);
          return;
        }
        // He is not there yet: hold it for him (the shot clock aside).
        if (!shotClockPressure) {
          this.spotWorld(a.team, a.slot, a.target);
          return;
        }
      } else if (timeHeld > 1.2) {
        this.startAction(a, 'shoot');
        return;
      }
    }
    // The endgame takeover: no clock-killing. The side that must win attacks at once (from three
    // when it needs three or more, else going to the rim or a jumper in range); the other side
    // gets its shot up quickly.
    if (this.takeover !== null && timeHeld > 0.6) {
      if (this.takeover === a.team) {
        const need = this.scores[a.team] - this.scores[a.team === 0 ? 1 : 0] <= -2;
        if (need && three) this.startAction(a, 'shoot');
        else if (!need && d < 6.5) this.startAction(a, 'shoot');
        else if (timeHeld > 1.6 && d < 8.5) this.startAction(a, 'shoot');
        else a.driving = true;
        return;
      }
      if (timeHeld > 1.2) {
        this.startAction(a, 'shoot');
        return;
      }
    }
    // 3. Read the floor. Every choice is weighed by what it is worth in points, leaned by what he is
    // good at, his team's style, the hot hand, and what has been working this game (see brain.ts);
    // then the best is taken (with a little noise, so the same look is not always answered alike).
    const lean = a.lean;
    const hot = a.streak.state === 'hot' ? 1.15 : a.streak.state === 'cold' ? 0.82 : 1;
    const urgency = clockUrgency(this.shotClock) * (needScore ? 1.25 : 1);
    const contest = this.contestOn(a);
    const shotRating = (three ? r.three : d < 4.5 ? r.inside : r.mid) * this.streakK(a);
    const options: Option<'shoot' | 'post' | 'drive' | 'pass' | 'fake' | 'screen' | 'probe'>[] = [];
    // Shoot it from here: an open look in rhythm is worth most; a hand in his face, or a defender
    // close enough to get to it, much less.
    let openLook = 0;
    if (timeHeld > 0.12 && d < 9.5) {
      const z: Zone = three ? 'three' : 'mid';
      const k = (three ? 3 : 2) * (three ? lean.three : lean.mid) * this.zoneK(a.team, z) * hot * urgency;
      const rhythm = timeHeld < 1.0 && contest < 0.3 ? 1.15 : 1;
      // (With his man within reach it is a bad shot whatever the numbers say: he works for a better one.)
      // (The best shooters can make it over a defender, and know it.)
      const g = clamp((openness - 0.75) / 0.95, 0.45 + clamp((shotRating - 78) / 40, 0, 0.3), 1);
      const guarded = three ? g * g : g;
      options.push({ what: 'shoot', value: jumperChance({ three, dist: d, rating: shotRating, contest, deep: deepFactor(d) }) * k * rhythm * guarded });
      openLook = jumperChance({ three, dist: d, rating: shotRating, contest: 0.1, deep: deepFactor(d) }) * k;
      // Crowded in the mid-range or the post: back him down or fade away from him (a big man with
      // the touch for it, a scorer with a size edge).
      if (timeHeld > 0.5 && d > 2.6 && d < 6.6 && openness < 1.3) {
        const fade = 0.7;
        const edge = defender ? clamp(1 + 1.6 * (a.def.height - defender.def.height), 0.85, 1.25) : 1;
        const p = jumperChance({ three: false, dist: d, rating: shotRating, contest: contest * (1 - 0.5 * fade) }) * (1 - 0.3 * fade);
        options.push({ what: 'post', value: p * 2 * lean.post * edge * this.zoneK(a.team, 'mid') * hot * urgency });
      }
      // A defender right up on a shooter: get him in the air first.
      if (timeHeld > 0.5 && d > 3 && d < 8.5 && openness < 1.15 && shotRating >= 66) options.push({ what: 'fake', value: 0.5 * openLook });
    }
    // Take him off the dribble: worth it with a lane, a step on his man (handle and speed against
    // the defender's), and somebody who can finish; less with a big man waiting at the rim.
    const lane = this.laneOpen(a, basket);
    if (timeHeld > 0.1 && d > 2.4 && d < 10.5) {
      const front = this.defenderAhead(a, basket);
      let beat = 1;
      if (front && front.dist < 2.2) {
        const o = front.who.def.ratings;
        beat = clamp(0.66 + (r.handle + r.speed - o.def - o.speed) / 90, 0.35, 1);
      }
      const waiting = this.rimGuard(a) ? 0.7 : lane ? 0.15 : 0.4;
      // (A defender flying out at him is a defender to go by: attack the closeout.)
      if (defender && openness < 2.6 && timeHeld < 1.2) {
        const cx = (a.pos.x - defender.pos.x) / Math.max(0.01, openness);
        const cz = (a.pos.z - defender.pos.z) / Math.max(0.01, openness);
        if (defender.vel.x * cx + defender.vel.z * cz > 2.6) beat = Math.max(beat, 1.25);
      }
      const p = rimChance({ inside: r.inside * this.streakK(a), contest: waiting, canDunk: r.dunk >= 70 });
      // (A drive is worth more than its finish: it bends the defence, and ends in a floater, a
      // pull-up or a kick-out as often as at the rim.)
      options.push({ what: 'drive', value: (2 * p * beat + 0.32) * lean.rim * this.zoneK(a.team, 'rim') * hot * urgency * (r.handle < 62 ? 0.6 : 1) });
    }
    // Move it to the man with the best look (see lookValue): good passers see more of it.
    const pass = this.bestLook(a, basket, mods);
    if (pass) options.push({ what: 'pass', value: pass.value * lean.pass });
    // Start a set: call a big up for a ball screen.
    const screenOn = this.teammates(a).some((m) => m.screen);
    if (!screenOn && this.shotClock > 8 && timeHeld > 0.6 && d > 5.5 && (openness < 1.7 || this.shotClock > 18)) options.push({ what: 'screen', value: 0.9 + (r.handle - 75) / 120 });
    // Or keep it moving and look again (less and less as the clock runs down).
    options.push({ what: 'probe', value: this.shotClock > 14 ? 0.84 : this.shotClock > 8 ? 0.7 : 0.4 });
    // A side bet's duel: its man with points to find takes more of the shots, the one whose basket
    // could not count none (he moves it on).
    const use = this.duelUse(a);
    if (use !== 1) for (const o of options) if (o.what === 'shoot' || o.what === 'post' || o.what === 'drive' || o.what === 'fake') o.value *= use;
    const pick = choose(options, () => this.rng.next());
    if (pick) {
      const key = pick.what === 'shoot' ? `shoot:${three ? 'three' : 'two'}` : pick.what;
      this.aiTally[key] = (this.aiTally[key] ?? 0) + 1;
    }
    switch (pick?.what) {
      case 'shoot':
        this.startAction(a, 'shoot');
        return;
      case 'post':
        this.startAction(a, 'shoot', undefined, { fade: this.rng.float(0.5, 0.95) });
        return;
      case 'fake':
        this.startAction(a, 'fake');
        return;
      case 'drive':
        a.driving = true;
        return;
      case 'pass':
        this.startPass(a, pass!.to);
        return;
      case 'screen':
        this.callScreen(a);
        return;
    }
    // Probe: dribble to a new spot.
    const dir = this.attackDir(a.team);
    const spot = this.spotWorld(a.team, a.slot, this.tmp);
    a.target.set(spot.x + dir * this.rng.float(-1.5, 2.5), 0, spot.z + this.rng.float(-2.5, 2.5));
    // (A mid-range scorer works his way to the elbow, where his shot is.)
    if (this.rng.chance(clamp(0.25 + 1.2 * (lean.mid - 1) + 0.5 * (this.zoneK(a.team, 'mid') - 1), 0.05, 0.7))) a.target.set(basket.x - dir * this.rng.float(4.2, 5.4), 0, (a.pos.z >= 0 ? 1 : -1) * this.rng.float(1.6, 3.0));
    if (openness < 1.0 && defender) {
      // Get away from the defender.
      const away = this.tmp2.copy(a.pos).sub(defender.pos).setY(0).normalize();
      a.target.copy(a.pos).addScaledVector(away, 2.5);
      if (a.cooldown <= 0 && this.rng.chance(0.45)) this.startDribbleMove(a, this.aiMoveKind(), mods);
    }
  }

  /**
   * What a teammate's look is worth if he gets the ball now: his shot from where he is (a finish
   * for a man at the rim or cutting to it), by his rating and how open he is, leaned by what he is
   * good at, what has been working for the team, the hot hand and how much of the offence he is;
   * less for a pass a defender is sitting on.
   */
  private lookValue(a: Athlete, m: Athlete, basket: THREE.Vector3, mods: Mods | null): number {
    const d = hdist(a.pos, m.pos);
    if (d < 1.0 || d > 20) return 0;
    // Never to a teammate standing out of bounds, or back over half court once across it.
    if (this.frontcourt && this.phase === 'live' && this.attackDir(a.team) * m.pos.x < 0.4) return 0;
    if (Math.abs(m.pos.x) > HALF_L - 0.3 || Math.abs(m.pos.z) > HALF_W - 0.3) return 0;
    const r = m.def.ratings;
    // (How open he will be when it gets there: his man closes out while the pass is in the air.)
    const open = Math.max(0.5, this.nearestOpponent(m).dist - 0.3 - d * 0.07);
    const contest = clamp(1 - open / 2.2, 0, 1) * 0.8;
    const dm = Math.hypot(basket.x - m.pos.x, basket.z - m.pos.z);
    const k = this.streakK(m);
    let v: number;
    const rolling = m.screen?.phase === 'read' && m.screen.read === 'roll';
    if (dm < 2.8 || ((m.cutting || rolling) && dm < 6)) v = 2 * rimChance({ inside: r.inside * k, contest, canDunk: r.dunk >= 70 }) * m.lean.rim * this.zoneK(a.team, 'rim') * (dm < 2.8 ? 1 : 0.8);
    else if (dm > 9.6) v = 0.55;
    else if (m.posting && dm < 5) {
      // On the block with his man on his back: a hook or a short fade, whatever the defender does.
      const def = this.nearestOpponent(m).who;
      const edge = def ? clamp(1 + 1.6 * (m.def.height - def.def.height), 0.85, 1.25) : 1;
      v = 2 * jumperChance({ three: false, dist: dm, rating: r.inside * k, contest: 0.4 }) * 0.82 * m.lean.post * edge * this.zoneK(a.team, 'mid');
    } else {
      const three = this.isThree(m.team, m.pos);
      v = jumperChance({ three, dist: dm, rating: (three ? r.three : dm < 4.5 ? r.inside : r.mid) * k, contest, deep: deepFactor(dm) }) * (three ? 3 * m.lean.three * this.zoneK(a.team, 'three') : 2 * m.lean.mid * this.zoneK(a.team, 'mid'));
      if (m.screen?.phase === 'read' && m.screen.read === 'pop') v *= 1.1;
    }
    // The hot hand gets fed; so does the team's best player.
    v *= m.streak.state === 'hot' ? 1.25 : m.streak.state === 'cold' ? 0.8 : 1;
    v *= clamp(1 + (r.ovr - a.def.ratings.ovr) / 60, 0.85, 1.2);
    if (m.isUser && mods) v += (mods.feedUser - 0.5) * 1.6;
    // A side bet's duel: its man with points to find is looked for, the one whose basket could not count is not.
    v *= this.duelUse(m);
    // A defender in the passing lane.
    for (const o of this.opponents(a)) {
      const t = ((o.pos.x - a.pos.x) * (m.pos.x - a.pos.x) + (o.pos.z - a.pos.z) * (m.pos.z - a.pos.z)) / (d * d);
      if (t > 0.1 && t < 0.9) {
        const cx = a.pos.x + (m.pos.x - a.pos.x) * t;
        const cz = a.pos.z + (m.pos.z - a.pos.z) * t;
        if (Math.hypot(o.pos.x - cx, o.pos.z - cz) < 0.9) v *= 0.4;
      }
    }
    // Not straight back to the man who just gave it up.
    if (this.lastPasser === m && this.time - this.lastPassTime < 2.2) v *= 0.7;
    // (The pass itself costs something: time, and the chance of losing it; more as the clock runs down.)
    return v * (d > 12 ? 0.75 : 0.88) * (this.shotClock > 16 ? 1 : this.shotClock > 9 ? 0.92 : 0.8);
  }

  /**
   * How much a team leans on a zone right now: what has been working there this game (zoneLean),
   * and keeping to its style's mix of shots (dietLean).
   */
  private zoneK(team: 0 | 1, zone: Zone): number {
    return clamp(zoneLean(this.shotBooks[team], zone) * dietLean(this.shotBooks[team], zone, this.opts.teams[team].style), 0.55, 1.7);
  }

  /** The teammate with the best look right now (see lookValue), or null. */
  private bestLook(a: Athlete, basket: THREE.Vector3, mods: Mods | null): { to: Athlete; value: number } | null {
    let best: { to: Athlete; value: number } | null = null;
    for (const m of this.teammates(a)) {
      const value = this.lookValue(a, m, basket, mods);
      if (value > 0 && (!best || value > best.value)) best = { to: m, value };
    }
    return best;
  }

  /** The nearest defender between a player and the rim he is going at (ahead of him, near his line), or null. */
  private defenderAhead(a: Athlete, basket: THREE.Vector3): { who: Athlete; dist: number } | null {
    const dx = basket.x - a.pos.x;
    const dz = basket.z - a.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    let best: { who: Athlete; dist: number } | null = null;
    for (const o of this.opponents(a)) {
      const ox = o.pos.x - a.pos.x;
      const oz = o.pos.z - a.pos.z;
      const along = (ox * dx + oz * dz) / len;
      const across = Math.abs(ox * dz - oz * dx) / len;
      if (along < 0.2 || across > 1.0 + 0.3 * along) continue;
      const d = Math.hypot(ox, oz);
      if (!best || d < best.dist) best = { who: o, dist: d };
    }
    return best;
  }

  /** A teammate a lob would be an alley-oop for, with no defender at the catch or the takeoff. */
  private oopTarget(a: Athlete): Athlete | null {
    const hand = this.tmpR.set(a.pos.x, 1.6, a.pos.z);
    for (const m of this.teammates(a)) {
      const o = this.planOop(a, m, hand, true);
      // (A good passer waits for the moment; anyone can mistime it.)
      if (o && o.q < 0.35 + 0.3 * (a.def.ratings.pass / 100) * this.rng.float(0.5, 1)) continue;
      if (!o) continue;
      if (this.opponents(a).some((x) => hdist(x.pos, o.catchPt) < 1.0 || hdist(x.pos, o.start) < 0.7)) continue;
      return m;
    }
    return null;
  }

  private laneOpen(a: Athlete, basket: THREE.Vector3): boolean {
    const dx = basket.x - a.pos.x;
    const dz = basket.z - a.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    for (const o of this.opponents(a)) {
      const px = o.pos.x - a.pos.x;
      const pz = o.pos.z - a.pos.z;
      const t = (px * dx + pz * dz) / (len * len);
      if (t < 0.05 || t > 1) continue;
      const cx = a.pos.x + dx * t;
      const cz = a.pos.z + dz * t;
      if (Math.hypot(o.pos.x - cx, o.pos.z - cz) < 1.3) return false;
    }
    return true;
  }

  private aiDefense(a: Athlete, dt: number, mods: Mods | null, myForce: boolean, theirForce: boolean) {
    const man = this.matchup(a);
    if (!man) return;
    const basket = this.basket(man.team, this.tmp3);
    const ballHandler = this.holder;
    const guardingBall = ballHandler === man;
    const ballRef = ballHandler ? ballHandler.pos : this.ball.pos;
    // Distance to play off the man: tight on the ball, sag when far from it.
    const ballDist = hdist(man.pos, ballRef);
    let off = guardingBall ? 1.05 : clamp(1.0 + ballDist * 0.25, 1.0, 3.2);
    if (myForce) off = guardingBall ? 0.8 : 0.9; // lock down
    if (theirForce) off = guardingBall ? 1.6 : 3.5; // give space
    if (man.isUser && mods && this.opts.career) off *= clamp(1.4 - mods.feedUser, 0.6, 1.6);
    // Going at the rim (anyone, a person's player too): how hard (0..1).
    const attack = ballHandler && ballHandler.team !== a.team && !theirForce ? this.rimAttack(ballHandler) : 0;
    const protector = attack > 0.3 && !guardingBall && this.rimProtector(a.team, ballHandler!) === a;
    let rush = false;
    if (protector) {
      // The rim protector: steps into the lane between the driver and the rim.
      const hb = hdist(ballHandler!.pos, basket);
      const k = clamp(hb * 0.45, 0.8, 1.7) / Math.max(hb, 0.01);
      a.target.set(basket.x + (ballHandler!.pos.x - basket.x) * k, 0, basket.z + (ballHandler!.pos.z - basket.z) * k);
      rush = true;
    } else if (guardingBall && attack > 0.4 && hdist(a.pos, basket) > hdist(ballHandler!.pos, basket) - 0.2) {
      // Beaten off the dribble: cut him off on his way to the rim rather than chase him.
      a.target.set(lerp(ballHandler!.pos.x, basket.x, 0.45), 0, lerp(ballHandler!.pos.z, basket.z, 0.45));
      rush = true;
    } else if (!guardingBall && ballHandler && (ballHandler.driving || attack > 0.5) && hdist(a.pos, ballHandler.pos) < 3.5 && !theirForce) {
      // Help defense: collapse on the drive.
      a.target.set(lerp(ballHandler.pos.x, basket.x, 0.5), 0, lerp(ballHandler.pos.z, basket.z, 0.5));
    } else {
      this.defenseTarget(a, ballRef, a.target, off);
    }
    a.sprint = rush || hdist(a.pos, a.target) > 4 || (guardingBall && (ballHandler!.sprint || myForce));
    // Contest shots and attempt steals.
    if (guardingBall && ballHandler) {
      const d = hdist(a.pos, ballHandler.pos);
      // (Not in the first instant of a jumper: that could still be a pump fake, read separately.)
      const rising = ballHandler.action.type === 'layup' || ballHandler.action.type === 'dunk' || (ballHandler.action.type === 'shoot' && ballHandler.action.t > FAKE_WINDOW);
      if (rising && ballHandler.action.t < 0.32 && d < this.blockRange(a, ballHandler) && a.action.type === 'none' && a.cooldown <= 0) {
        if (this.rng.chance(theirForce ? 0.15 : myForce ? 0.95 : 0.6)) this.startAction(a, 'block');
      } else if (d < (myForce ? 1.6 : 1.3) && a.action.type === 'none' && a.cooldown <= 0 && a.stunned <= 0 && (ballHandler.action.type === 'none' || ballHandler.action.type === 'catch')) {
        // Reach when the ball is out there to take; rarely gamble through the body.
        const read = this.reachRead(a, ballHandler);
        const base = myForce ? 2.2 : theirForce ? 0.04 : 0.08 + a.def.ratings.steal / 900;
        const rate = base * (read > 0.6 ? 1.6 : read > 0.25 ? 0.5 : myForce ? 0.15 : 0.035);
        if (this.rng.chance(dt * rate)) this.startAction(a, 'steal');
      }
    } else if (ballHandler && (ballHandler.action.type === 'layup' || ballHandler.action.type === 'dunk' || (ballHandler.action.type === 'shoot' && ballHandler.action.t > FAKE_WINDOW)) && hdist(a.pos, ballHandler.pos) < this.blockRange(a, ballHandler) - 0.1 && a.action.type === 'none' && ballHandler.action.t < 0.3 && a.cooldown <= 0) {
      // (Going up at the rim draws the help much more than a jumper does.)
      const atRim = ballHandler.action.type === 'layup' || ballHandler.action.type === 'dunk';
      if (this.rng.chance(myForce ? 0.95 : atRim ? (theirForce ? 0.2 : 0.55) : 0.4)) this.startAction(a, 'block');
    }
  }

  /** How hard a ball handler is going at the rim (0..1): close to it and coming at it. */
  private rimAttack(h: Athlete): number {
    const rim = this.basket(h.team, this.tmpBlkSide);
    const d = hdist(h.pos, rim);
    const v = d > 0.01 ? (h.vel.x * (rim.x - h.pos.x) + h.vel.z * (rim.z - h.pos.z)) / d : 0;
    const going = h.action.type === 'layup' || h.action.type === 'dunk' ? 1 : clamp((v + (d < 3.5 ? 2 : 0)) / 3, 0, 1);
    return clamp((7 - d) / 3.5, 0, 1) * going;
  }

  /**
   * Who protects the rim against a drive: the defender (not the one on the ball) best placed for it,
   * the shot-blockers first.
   */
  private rimProtector(team: number, h: Athlete): Athlete | null {
    if (this.protectorAt === this.time && this.protectorTeam === team) return this.protectorCache;
    const rim = this.basket(h.team, this.tmpBlkSide);
    let best: Athlete | null = null;
    let bestScore = -Infinity;
    for (const o of this.athletes) {
      if (o.team !== team || !o.onCourt || this.matchup(o) === h || o.stunned > 0) continue;
      const score = o.def.ratings.block / 100 - 0.3 * hdist(o.pos, rim) - 0.12 * hdist(o.pos, h.pos);
      if (score > bestScore) {
        bestScore = score;
        best = o;
      }
    }
    this.protectorAt = this.time;
    this.protectorTeam = team;
    this.protectorCache = best;
    return best;
  }

  private pickPassTarget(a: Athlete, stickDir: THREE.Vector3 | null, mods: ReturnType<Director['mods']> | null, lob = false): Athlete | null {
    const basket = this.basket(a.team, this.tmp3);
    const hand = this.tmpR.set(a.pos.x, 1.6, a.pos.z);
    let best: Athlete | null = null;
    let bestScore = -Infinity;
    for (const m of this.teammates(a)) {
      const d = hdist(a.pos, m.pos);
      if (d < 1.0 || d > 20) continue;
      // Never pass to a teammate standing out of bounds, or back over half court once across it.
      if (this.frontcourt && this.phase === 'live' && this.attackDir(a.team) * m.pos.x < 0.4) continue;
      if (Math.abs(m.pos.x) > HALF_L - 0.3 || Math.abs(m.pos.z) > HALF_W - 0.3) continue;
      const { dist: open } = this.nearestOpponent(m);
      const toBasket = Math.hypot(basket.x - m.pos.x, basket.z - m.pos.z);
      let score = open * 0.6 - toBasket * 0.08 - d * 0.05 + this.rng.next() * 0.6;
      if (m.cutting) score += 0.8;
      if (m.screen?.phase === 'read' && m.screen.read !== 'clear') score += 1.3;
      // A lob goes to the man it can be an alley-oop for.
      if (lob && this.planOop(a, m, hand)) score += 3.5;
      if (stickDir) {
        const vx = (m.pos.x - a.pos.x) / d;
        const vz = (m.pos.z - a.pos.z) / d;
        const dot = vx * stickDir.x + vz * stickDir.z;
        score += dot * 4 - 1.5;
      }
      if (m.isUser && mods) score += (mods.feedUser - 0.5) * 8;
      // Avoid passing through a defender.
      for (const o of this.opponents(a)) {
        const t = ((o.pos.x - a.pos.x) * (m.pos.x - a.pos.x) + (o.pos.z - a.pos.z) * (m.pos.z - a.pos.z)) / (d * d);
        if (t > 0.1 && t < 0.9) {
          const cx = a.pos.x + (m.pos.x - a.pos.x) * t;
          const cz = a.pos.z + (m.pos.z - a.pos.z) * t;
          if (Math.hypot(o.pos.x - cx, o.pos.z - cz) < 0.9) score -= 2;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Actions

  startAction(a: Athlete, type: ActionType, target?: Athlete, opts: { fade?: number; floater?: boolean } = {}) {
    // A dunk is decided as he takes off: with a defender in the way he goes over him (a posterizer)
    // or has to adjust into a layup; and whatever gets off goes down (only a block stops it).
    let meeting: { who: Athlete; poster: boolean } | null = null;
    let adjusted = false;
    if (type === 'dunk') {
      const t = this.dunkTakeoff(a);
      if (t.layup) {
        type = 'layup';
        adjusted = !!t.who;
      } else if (t.who) meeting = { who: t.who, poster: true };
    }
    const durations: Record<ActionType, number> = { none: 0, shoot: 0.95, fake: 0.5, layup: 1.0, dunk: 1.1, pass: 0.32, block: 0.9, steal: 0.5, catch: 0.3 };
    if (a.move) this.endMove(a);
    a.action = { type, t: 0, dur: durations[type], releaseAt: type === 'shoot' ? 0.46 : type === 'layup' ? 0.45 : type === 'dunk' ? 0.5 : 0.08, released: !(type === 'shoot' && this.isCtl(a) && !this.autopilot), quality: 0.7, target };
    if (type === 'shoot' || type === 'layup' || type === 'dunk') {
      const b = this.basket(a.team, this.tmp3);
      const prevFacing = a.facing;
      a.facing = Math.atan2(b.x - a.pos.x, b.z - a.pos.z);
      if (type === 'shoot') {
        // How he rises up depends on how he was moving: drifting away is a fadeaway (or the AI chooses
        // one when crowded); a person sprinting across the rim is off balance; sprinting with his back
        // to it is a turnaround.
        const dx = b.x - a.pos.x;
        const dz = b.z - a.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        const ux = dx / len;
        const uz = dz / len;
        const toward = a.vel.x * ux + a.vel.z * uz;
        const side = this.handSide(a.facing, this.tmpA); // r-bone side once squared up
        const across = a.vel.x * side.x + a.vel.z * side.z;
        const facingDot = Math.sin(prevFacing) * ux + Math.cos(prevFacing) * uz;
        const person = this.isCtl(a) && !this.autopilot;
        const style = opts.fade ? { fade: opts.fade, offBalance: 0, turn: 0 } : jumperStyle({ sprint: person && a.sprint, toward, across, facingDot, dist: len });
        // Only a person's jumpers come off balance or turn around (the AI squares up or fades).
        const { fade, offBalance, turn } = person || opts.fade ? style : { ...style, offBalance: 0, turn: 0 };
        // Going at the rim, just short of a layup: a floater (anyone's).
        const range = finishRange({ toward, height: a.def.height, dunk: a.def.ratings.dunk });
        // (A person's floater comes from how he is moving. A bot floats only when it means to:
        // otherwise it gathers and pulls up for a jumper.)
        const floater = opts.fade || turn || offBalance || facingDot < 0.3 ? 0 : person ? floaterAmount({ toward, dist: len, layupRange: range.layup }) : opts.floater ? Math.max(0.6, floaterAmount({ toward, dist: len, layupRange: range.layup })) : 0;
        a.action.floater = floater;
        a.char.floater = floater;
        if (floater > 0) {
          // Off one foot, carrying on toward the rim a little through the shot.
          const carry = Math.min(1.7, toward * 0.35);
          a.vel.set(ux * carry, 0, uz * carry);
          this.events.push({ type: 'tip', team: a.team, text: 'FLOATER' });
        } else if (turn > 0) {
          a.action.turn = turn;
          a.action.releaseAt = 0.52;
          // Plant and spin: a little drift away from the rim carries through the shot.
          a.vel.set(-ux * 1.1 * turn, 0, -uz * 1.1 * turn);
          a.yaw = prevFacing;
          this.events.push({ type: 'tip', team: a.team, text: 'TURNAROUND' });
        } else if (offBalance) {
          a.action.offBalance = offBalance;
          a.action.releaseAt = 0.48;
          // Keep a good part of the sideways momentum: he drifts across through the shot.
          a.vel.set(side.x * across * 0.45, 0, side.z * across * 0.45);
          this.events.push({ type: 'tip', team: a.team, text: 'OFF-BALANCE' });
        } else if (fade > 0) {
          a.action.fade = fade;
          a.action.releaseAt = 0.5;
          // Push off backwards; the drift decays through the shot.
          a.vel.set(-ux * (1.3 + 1.1 * fade), 0, -uz * (1.3 + 1.1 * fade));
          if (this.isCtl(a)) this.events.push({ type: 'tip', team: a.team, text: 'FADEAWAY' });
        } else a.vel.multiplyScalar(0.2);
        a.char.fade = fade;
        a.char.offBalance = offBalance;
        a.char.turn = turn;
        a.char.ft = false;
      } else if (type === 'dunk') {
        // Plan the whole dunk from the approach: side and angle, speed, ball hand, and the defender
        // he goes over (decided above).
        const who = meeting?.who ?? null;
        const plan = planDunk({
          pos: a.pos,
          vel: a.vel,
          yaw: a.yaw,
          h: a.def.height,
          ballHand: a.ballHand,
          rating: a.def.ratings.dunk,
          rim: new THREE.Vector3(b.x, RIM_H, b.z),
          attack: this.attackDir(a.team),
          defender: who ? who.pos : null,
          ball: this.ball.pos,
          seed: (Math.sin(this.time * 91.73 + a.slot * 12.31 + a.team * 5.17) * 43758.5453) % 1,
          force: who ? { ...this.dunkForce, style: 'poster' } : this.dunkForce,
        });
        a.action.dunk = plan;
        a.action.dur = plan.tEnd;
        a.action.releaseAt = plan.tRel;
        a.dunkFrame = a.dunkFrame ?? newDunkFrame();
        a.facing = a.yaw;
      } else {
        // Leap toward the rim. (Adjusting around a defender in the way, he goes up short of him
        // instead of through him.)
        const dx = b.x - a.pos.x;
        const dz = b.z - a.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        let reach = Math.max(0.2, len - 0.9);
        a.action.adjusted = adjusted;
        // (Adjusting in the air is a double clutch: it takes longer, and the ball goes up later.)
        a.char.clutch = adjusted ? 1 : 0;
        if (adjusted) {
          a.action.dur = LAYUP_CLUTCH_DUR;
          a.action.releaseAt = LAYUP_CLUTCH_REL;
          for (const o of this.opponents(a)) {
            const ox = o.pos.x - a.pos.x;
            const oz = o.pos.z - a.pos.z;
            const along = (ox * dx + oz * dz) / len;
            if (along > 0 && Math.abs((ox * dz - oz * dx) / len) < 0.8) reach = Math.min(reach, Math.max(0.1, along - 0.75));
          }
        }
        a.vel.set((dx / len) * reach / 0.55, 0, (dz / len) * reach / 0.55);
      }
      if (!this.isCtl(a) || this.autopilot) {
        // Bot timing quality: mostly good, sometimes slightly off.
        a.action.quality = clamp(0.7 + this.rng.gauss() * 0.15, 0.2, 1);
      }
    }
    if (type === 'pass' && target) {
      a.facing = Math.atan2(target.pos.x - a.pos.x, target.pos.z - a.pos.z);
      a.vel.multiplyScalar(0.3);
    }
    if (type === 'fake') {
      // Square up and sell it: the defense reads it at releaseAt.
      const b = this.basket(a.team, this.tmp3);
      a.facing = Math.atan2(b.x - a.pos.x, b.z - a.pos.z);
      a.vel.multiplyScalar(0.2);
      a.action.releaseAt = 0.08;
      a.char.fade = 0;
      a.char.offBalance = 0;
      a.char.turn = 0;
      a.char.floater = 0;
      // Faking the shot after he has dribbled ends his dribble: from here it is pivot, shoot or pass.
      // Faking it straight off the catch (still holding it, triple threat) keeps the dribble: he
      // can still put it on the floor.
      if (this.holder === a && this.gathered !== a) this.pickedUp = a;
    }
    if (type === 'steal') {
      a.cooldown = 1.1;
      const h = this.holder;
      if (h) a.facing = Math.atan2(h.pos.x - a.pos.x, h.pos.z - a.pos.z);
    }
    if (type === 'block') {
      a.cooldown = 1.2;
      const plan = this.planBlock(a);
      a.action.block = plan;
      a.vel.copy(plan.carry);
      // (A side reach keeps the body side-on; every other block squares up to the shooter.)
      if (plan.kind !== 'side') a.facing = this.blockFacing(a, plan);
      a.char.blockKind = plan.kind;
      a.char.blockHand = plan.hand;
    }
    a.char.setState(type === 'none' ? 'idle' : type);
  }

  /**
   * A dunker leaving the floor: is someone in his way (see dunkMeeting), and does the director let
   * this one go down? Returns the defender he meets (if any) and whether it has to be a layup:
   * walled off, or (rarely, when the game must swing the other way) not finishing the dunk.
   */
  private dunkTakeoff(a: Athlete): { who: Athlete | null; layup: boolean } {
    const rim = this.basket(a.team, this.tmpBlkSide);
    const dx = rim.x - a.pos.x;
    const dz = rim.z - a.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const ux = dx / dist;
    const uz = dz / dist;
    const toward = a.vel.x * ux + a.vel.z * uz;
    // His take-off: a person's is timed by where he leaves the floor (a stride inside his range is
    // best, at full speed); the AI's by his dunk rating and a roll.
    let timing: number;
    if (this.isCtl(a) && !this.autopilot) {
      const range = finishRange({ toward, height: a.def.height, dunk: a.def.ratings.dunk });
      const ideal = range.dunk * 0.78;
      timing = clamp(1 - Math.abs(dist - ideal) / (0.5 * range.dunk), 0, 1) * clamp(0.4 + toward / 6, 0.4, 1);
    } else timing = this.rng.float(0.25, 1) * (0.75 + 0.25 * clamp((a.def.ratings.dunk - 70) / 25, 0, 1));
    // The defender most in the way.
    let best: { who: Athlete; wall: number; poster: number } | null = null;
    for (const o of this.opponents(a)) {
      if (o.stunned > 0) continue;
      const ox = o.pos.x - a.pos.x;
      const oz = o.pos.z - a.pos.z;
      const along = ox * ux + oz * uz;
      const across = Math.abs(ox * uz - oz * ux);
      const facing = -(Math.sin(o.facing) * ux + Math.cos(o.facing) * uz);
      const side = Math.sign(ox * uz - oz * ux) || 1;
      const clearing = (o.vel.x * uz - o.vel.z * ux) * side;
      let airborne = 0;
      if (o.action.type === 'block') {
        const u = o.action.t;
        airborne = u < BLOCK_OFF ? (u < BLOCK_ON ? 0.8 : 1) : 0.3;
      }
      const m = dunkMeeting({ along, across, dist, facing, clearing, airborne, defH: o.def.height, defBlock: o.def.ratings.block, h: a.def.height, dunk: a.def.ratings.dunk, timing });
      if (m && (!best || m.wall > best.wall)) best = { who: o, ...m };
    }
    // The director: an open dunk always goes down, so a game that has to swing the other way gets
    // its miss from a layup instead (very rarely, outside the endgame).
    const mods = this.director?.lastMods ?? null;
    let allow = 1;
    if (mods) {
      const mult = a.team === 0 ? mods.userShot * (a.isUser ? mods.userPlayerShot : 1) : mods.oppShot;
      allow = clamp(0.3 + 0.75 * mult, 0, 1);
      if (this.forcedAgainst(a.team, mods)) allow = 0;
    }
    // (A dunk that gets off goes down, so one the duel could not let count becomes a layup, which can miss.)
    if (this.duelVeto(a, 2)) allow = 0;
    this.lastMeeting = best ? { wall: best.wall, poster: best.poster } : null;
    if (!this.rng.chance(allow)) return { who: best?.who ?? null, layup: true };
    if (!best) return { who: null, layup: false };
    // Only a real wall stops a dunk: a defender barely in the way is gone around, or gone over by a
    // dunker who timed it. A real one makes him adjust, unless he times it to go over the top.
    if (best.wall < WALL_MIN) return { who: this.rng.chance(best.poster) ? best.who : null, layup: false };
    if (this.rng.chance(best.poster)) return { who: best.who, layup: false };
    this.events.push({ type: 'tip', team: best.who.team, text: `${best.who.def.last.toUpperCase()} WALLS UP · ADJUSTS` });
    return { who: best.who, layup: true };
  }

  /**
   * The director's endgame force is on (the platform's result is in danger late in the game) and it
   * is against this team: then nothing of theirs goes in until the right side is safely in front.
   * This is what makes the on-court final always land on the platform's result.
   */
  private forcedAgainst(team: 0 | 1, mods: Mods | null): boolean {
    if (this.takeover !== null) return team !== this.takeover;
    return !!mods && mods.force > 0 && (mods.forceDir > 0 ? team === 1 : team === 0);
  }

  /** Under the endgame takeover, the team that is not to win (it can't steal, block or rebound). */
  private lockedOut(team: 0 | 1): boolean {
    // (While a side bet's duel is being forced its lock is the one that holds: with the endgame
    // takeover's on top, both teams could be locked out at once and nobody could pick up a loose ball.)
    if (this.duelLock !== null) return this.duelLock === team;
    return this.takeover !== null && team !== this.takeover;
  }

  /**
   * The last resort that makes the final land on the platform's result whatever the user does (say
   * he holds the ball and won't score when his team must win, or runs out the clock on a lead it
   * must lose): when the team that must win is not ahead and the time left is only just enough for
   * it to score its way in front, the bots take over the user's team for the rest of the game. They
   * run their normal play (no shortcuts: the same movement, passes and shots), and the result is
   * locked in (see takeover).
   */
  private checkTakeover() {
    const sc = this.opts.script;
    if (!sc || this.takeover !== null || !this.opts.userControlled) return;
    const fav: 0 | 1 = sc.userWins ? 0 : 1;
    const lead = this.scores[fav] - this.scores[fav === 0 ? 1 : 0];
    if (lead > 0) return;
    const left = this.period <= 4 ? this.regulation - this.gameTime : Math.max(0, this.clock);
    // Each score is at least two points; a trip down and back takes about TAKEOVER_TRIP seconds.
    const scores = Math.ceil((1 - lead) / 2);
    if (left > TAKEOVER_TRIP * scores + TAKEOVER_SPARE) return;
    this.takeover = fav;
    this.autopilot = 'ai';
    for (const u of this.users) {
      u.passIcons = null;
      u.passHold = null;
      u.pickHold = null;
    }
    this.events.push({ type: 'tip', team: 0, text: 'AUTOPILOT' });
  }

  // ---------------------------------------------------------------------------
  // The side bet's duel (the rules are in duel.ts)

  /** A side bet is offered on these two: from now until it is decided nothing counts between them until `setDuelNeed`. */
  openDuel(a: Athlete, b: Athlete) {
    this.duel = { a, b, period: this.period, need: null, result: null };
  }

  /** The platform has answered: the bet hits (A must end the quarter ahead) or not (level or behind). */
  setDuelNeed(hit: boolean) {
    if (this.duel && !this.duel.result) this.duel.need = hit ? 'a' : 'b';
  }

  /** The bet was not placed after all. */
  cancelDuel() {
    this.endDuelDrive();
    this.duel = null;
    this.duelLock = null;
  }

  /**
   * Whether a side bet may be offered now: not once the game's own endgame takeover is on, and not
   * while the team that has to win the game is well behind (the takeover could then come while the
   * duel is still open, and the two would be pulling on the same baskets).
   */
  get sideBetOk(): boolean {
    if (this.takeover !== null || this.period > 3) return false;
    const sc = this.opts.script;
    if (!sc) return true;
    return (sc.userWins ? this.margin : -this.margin) > -6;
  }

  /** A shot of his is in the air (a bet on him is not taken until it has come down: it was let go before the bet). */
  shotInAirBy(x: Athlete): boolean {
    const s = this.ball.shot;
    return !!s && this.ball.mode === 'shot' && s.shooterTeam === x.team && s.shooterIndex === x.slot;
  }

  /** A's points less B's. */
  get duelLead(): number {
    const d = this.duel;
    return d ? d.a.stats.pts - d.b.stats.pts : 0;
  }

  private duelSide(x: Athlete): DuelSide | null {
    const d = this.duel;
    return !d || d.result ? null : x === d.a ? 'a' : x === d.b ? 'b' : null;
  }

  /** This basket of his must not count (see duelMayScore). */
  private duelVeto(x: Athlete, pts: number): boolean {
    const who = this.duelSide(x);
    return !!who && !duelMayScore(who, pts, this.duelLead, this.duel!.need, this.clock);
  }

  /** The man the duel needs points from, once it is being forced: he gets the ball, and his shot goes in. */
  private duelHot(): Athlete | null {
    const d = this.duel;
    if (!d || d.result || !d.need || !duelCritical(this.duelLead, d.need, this.clock)) return null;
    return d.need === 'a' ? d.a : d.b;
  }

  /** He is the man with points to find and the forcing is near: what he takes goes in (only a block stops it). */
  private duelWarmFor(x: Athlete): boolean {
    const d = this.duel;
    const who = this.duelSide(x);
    return !!d && !!who && who === d.need && duelWarm(this.duelLead, d.need, this.clock);
  }

  /** How much of the offence a duel player is when bots run it (1 for anybody else). */
  private duelUse(x: Athlete): number {
    const who = this.duelSide(x);
    return who ? duelUse(who, this.duelLead, this.duel!.need, this.clock) : 1;
  }

  /** How the duel leans on his shot (1 for anybody else). */
  private duelShot(x: Athlete, pts: number): number {
    const who = this.duelSide(x);
    return who ? duelShot(who, pts, this.duelLead, this.duel!.need) : 1;
  }

  /**
   * Every live tick: when the duel has to be forced, who is locked out, and (when it is the
   * player's own man who has points to find and time is nearly up) the bots take the player's team
   * until he is in front. They run their normal play; control comes straight back.
   */
  private checkDuel() {
    this.duelLock = null;
    const d = this.duel;
    if (!d || d.result || !d.need) {
      this.endDuelDrive();
      return;
    }
    const hot = this.duelHot();
    if (d.need === 'a') {
      if (hot && !this.duelDrive && this.opts.userControlled && this.autopilot !== 'ai' && this.takeover === null) {
        this.duelDrive = { was: this.autopilot };
        this.autopilot = 'ai';
        for (const u of this.users) {
          u.passIcons = null;
          u.passHold = null;
          u.pickHold = null;
        }
        this.events.push({ type: 'tip', team: 0, text: `AUTOPILOT · GET IT TO ${d.a.def.last.toUpperCase()}` });
      }
      if (this.duelDrive && duelSwing(this.duelLead, 'a') === 0) this.endDuelDrive();
    }
    // While a man has to score, the other team can't take the ball away from his, and the rebounds are his team's.
    if (hot) this.duelLock = hot.team === 0 ? 1 : 0;
  }

  private endDuelDrive() {
    if (!this.duelDrive) return;
    // (The game's own endgame takeover may have come on meanwhile: that one keeps the bots.)
    if (this.takeover === null) this.autopilot = this.duelDrive.was;
    this.duelDrive = null;
  }

  /** The quarter is over: the duel is decided on what the two of them have. */
  private closeDuel() {
    const d = this.duel;
    if (!d || d.result || d.period > this.period) return;
    this.endDuelDrive();
    this.duelLock = null;
    d.result = { a: d.a.stats.pts, b: d.b.stats.pts, won: d.a.stats.pts > d.b.stats.pts };
    this.events.push({ type: 'duel', team: 0, text: '' });
  }

  /** The rest of the game is being simulated with a duel open: its quarter is simulated to the platform's result first. */
  private simDuel() {
    const d = this.duel;
    if (!d || d.result) return;
    if (d.need) {
      const who = d.need === 'a' ? d.a : d.b;
      while (duelSwing(this.duelLead, d.need) > 0) {
        who.stats.pts += 2;
        who.stats.fgm++;
        who.stats.fga++;
        this.scores[who.team] += 2;
      }
    }
    this.closeDuel();
  }

  /** How a player's streak moves his shooting ratings: up on fire, down ice cold. */
  private streakK(a: Athlete): number {
    return a.streak.state === 'hot' ? 1 + STREAK_BOOST : a.streak.state === 'cold' ? 1 - STREAK_BOOST : 1;
  }

  /** A field goal settled (or blocked: a miss, not a bad one). See streak.ts. */
  private streakShot(a: Athlete, made: boolean, bad: boolean) {
    this.streakNews(a, streakShot(a.streak, made, bad));
  }

  /** An assist, steal, block, rebound or turnover: it moves his streak too. */
  private streakPlay(a: Athlete | null | undefined, play: StreakPlay) {
    if (a) this.streakNews(a, streakPlay(a.streak, play));
  }

  /** Tell the HUD and the booth when a player's streak changed from `was`. */
  private streakNews(a: Athlete, was: StreakState) {
    const st = a.streak;
    if (st.state === was) return;
    const name = a.def.last.toUpperCase();
    const text = st.state === 'hot' ? `${name} IS ON FIRE` : st.state === 'cold' ? `${name} IS ICE COLD` : was === 'hot' ? `${name} COOLS OFF` : `${name} THAWS OUT`;
    this.events.push({ type: 'streak', team: a.team, text, athlete: a, streak: st.state, was });
  }

  /** A defender between a player and the rim he is going at, within a couple of metres of the rim (a big man waiting for him), or null. */
  private rimGuard(a: Athlete): Athlete | null {
    const rim = this.basket(a.team, this.tmpBlkSide);
    const dx = rim.x - a.pos.x;
    const dz = rim.z - a.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    for (const o of this.opponents(a)) {
      const ox = o.pos.x - a.pos.x;
      const oz = o.pos.z - a.pos.z;
      const along = (ox * dx + oz * dz) / d;
      const across = Math.abs(ox * dz - oz * dx) / d;
      if (along > 0.4 && along < d + 0.3 && across < 1.1 && hdist(o.pos, rim) < 2.6) return o;
    }
    return null;
  }

  /**
   * How a block goes (see BlockKind), from how the defender's body is turned and how he is moving
   * relative to the shooter as he goes up: with his back to him and coming toward him, a turnaround;
   * side-on and coming toward him, a side reach; running forward, a lunge out at him; else straight
   * up. Going up for a rebound (no shooter) is always straight up.
   */
  private planBlock(a: Athlete): BlockPlan {
    const h = this.holder;
    const target = h && h.team !== a.team ? h : null;
    const to = this.tmpBlkTo.set(0, 0, 0);
    if (target) to.set(target.pos.x - a.pos.x, 0, target.pos.z - a.pos.z);
    const d = to.length();
    const yaw = a.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    if (d > 1e-3) to.multiplyScalar(1 / d);
    else to.set(fx, 0, fz);
    const side = this.handSide(yaw, this.tmpBlkSide);
    const lat = to.x * side.x + to.z * side.z;
    const hand: 1 | -1 = lat >= 0 ? 1 : -1;
    const facingDot = fx * to.x + fz * to.z;
    const toward = a.vel.x * to.x + a.vel.z * to.z;
    const forward = a.vel.x * fx + a.vel.z * fz;
    const speed = Math.hypot(a.vel.x, a.vel.z);
    let kind: BlockKind = 'up';
    if (target) {
      if (facingDot < -0.3 && toward > 0.6) kind = 'turn';
      else if (facingDot < 0.5 && toward > 0.6) kind = 'side';
      else if (forward > 2.2) kind = 'lunge';
    }
    const carry = new THREE.Vector3();
    if (kind === 'up') carry.copy(a.vel).setY(0).multiplyScalar(0.3);
    else if (kind === 'lunge') {
      // Out the way he was running, bent toward the shooter.
      carry.set(a.vel.x / Math.max(speed, 1e-3), 0, a.vel.z / Math.max(speed, 1e-3)).add(to).normalize();
      carry.multiplyScalar(clamp(speed * 0.9, 2.4, 4.6));
    } else carry.copy(to).multiplyScalar(clamp(toward * 0.9, kind === 'turn' ? 1.4 : 1.2, kind === 'turn' ? 3.4 : 3.0));
    return { kind, hand, carry, reach: BLOCK_REACH[kind], target };
  }

  /** Which way a block faces: square to the shooter (or as he was, going up for a rebound). */
  private blockFacing(a: Athlete, bp: BlockPlan): number {
    const t = bp.target;
    return t ? Math.atan2(t.pos.x - a.pos.x, t.pos.z - a.pos.z) : a.facing;
  }

  /**
   * How far from a shooter a defender can go up to block and still get to him: what his hand
   * reaches, what the jump carries him by the time the shot goes (a lunge at him from a run covers
   * ground), and the gap a block can still win from (see blockChance).
   */
  private blockRange(a: Athlete, shooter: Athlete): number {
    const h = this.holder;
    this.holder = shooter;
    const bp = this.planBlock(a);
    this.holder = h;
    return bp.reach + 0.85 + 0.3 * bp.carry.length();
  }

  /**
   * The chance a defender's block gets a shot as it is released (0: he is not in it): from how near
   * his contesting hand gets to the ball (his reach out from his body, see BLOCK_REACH), how well he
   * timed it (best at the top of his jump), his block rating, the kind of block, and how much space
   * the shooter made (a fadeaway, an off-balance or a turnaround jumper is harder to get to).
   */
  private blockChance(o: Athlete, a: Athlete, type: ActionType): number {
    const bp = o.action.block;
    const t = o.action.t;
    if (o.action.type !== 'block' || !bp || bp.target !== a || t < BLOCK_ON || t > BLOCK_OFF || this.time < (o.bitUntil ?? 0)) return 0;
    const gap = Math.max(0, hdist(o.pos, a.pos) - bp.reach);
    if (gap > 1.0) return 0;
    const close = Math.pow(1 - gap, 0.8);
    const timing = 1 - 0.5 * clamp(Math.abs(t - BLOCK_PEAK) / (BLOCK_OFF - BLOCK_PEAK), 0, 1);
    const act = a.action;
    // (A floater goes up over him: that is what it is for.)
    const space = (1 - 0.55 * (act.fade ?? 0)) * (1 - 0.35 * Math.abs(act.offBalance ?? 0)) * (1 - 0.3 * (act.turn ?? 0)) * (act.floater ? 0.3 : 1);
    // (A jumper is let go high and going away from him: the further out, the harder it is to get to.)
    const out = type === 'shoot' && !act.floater ? Math.hypot(this.attackDir(a.team) * RIM_X - a.pos.x, a.pos.z) : 0;
    const jumper = out > 6.4 ? 0.3 : out > 4.5 ? 0.4 : out > 0 ? 0.65 : 1;
    return 0.6 * (o.def.ratings.block / 80) * close * timing * space * jumper * BLOCK_EDGE[bp.kind] * (type === 'dunk' ? 0.45 : type === 'layup' ? 0.52 : 1);
  }

  private startPass(a: Athlete, target: Athlete, style: PassStyle = 'chest') {
    this.startAction(a, 'pass', target);
    a.action.passStyle = style;
    if (this.coop && this.isCtl(a)) this.passUser = this.userOf(a);
  }

  /** Unit vector toward a player's +1 hand side (the r-bones, local +X) for a given yaw. */
  private handSide(yaw: number, out: THREE.Vector3) {
    return out.set(Math.cos(yaw), 0, -Math.sin(yaw));
  }

  /**
   * Skill-stick mapping, relative to the way the ball handler faces:
   *   forward                      hesitation (stop, then explode)
   *   sideways, away from the ball crossover (to the other hand)
   *   sideways, toward the ball    spin (toward the ball side, finishing in the other hand)
   *   back-diagonal, away          between the legs
   *   back-diagonal, toward        behind the back
   *   straight back                step-back
   */
  private moveFromFlick(a: Athlete, w: THREE.Vector3): MoveKind {
    const side = this.handSide(a.facing, this.tmp3);
    const lat = w.x * side.x + w.z * side.z;
    const fwd = w.x * Math.sin(a.facing) + w.z * Math.cos(a.facing);
    const ang = (Math.atan2(Math.abs(lat), fwd) * 180) / Math.PI;
    const toBallSide = (lat >= 0 ? 1 : -1) === a.ballHand;
    if (ang < 35) return 'hesi';
    if (ang > 150) return 'stepback';
    if (ang <= 100) return toBallSide ? 'spin' : 'cross';
    return toBallSide ? 'behind' : 'legs';
  }

  private aiMoveKind(): MoveKind {
    return this.rng.pick(['cross', 'cross', 'legs', 'legs', 'behind', 'hesi', 'hesi', 'spin', 'stepback'] as MoveKind[]);
  }

  /** Start a dribble move: the ball really changes hands and the body bursts, spins or steps back. */
  startDribbleMove(a: Athlete, kind: MoveKind, mods: Mods | null) {
    const from = a.ballHand;
    const switches = kind !== 'hesi' && kind !== 'stepback';
    const to = (switches ? -from : from) as 1 | -1;
    const f = new THREE.Vector3(Math.sin(a.facing), 0, Math.cos(a.facing));
    const side = this.handSide(a.facing, new THREE.Vector3());
    const dir = new THREE.Vector3();
    if (kind === 'cross') dir.copy(side).multiplyScalar(to).addScaledVector(f, 0.5);
    else if (kind === 'behind') dir.copy(side).multiplyScalar(to).addScaledVector(f, 0.35);
    else if (kind === 'legs') dir.copy(side).multiplyScalar(to * 0.8).addScaledVector(f, -0.25);
    else if (kind === 'spin') dir.copy(side).multiplyScalar(from * 0.75).addScaledVector(f, 0.75);
    else if (kind === 'hesi') dir.copy(f);
    else dir.copy(f).multiplyScalar(-1);
    dir.normalize();
    const dur = MOVE_DUR[kind];
    const chained = this.time - a.lastMoveEnd < 0.45;
    a.move = { kind, t: 0, dur, from, to, dir, facing: a.facing, spin: kind === 'spin' ? from : 0, auto: false };
    a.cooldown = dur * 0.8;
    a.handSwitchCd = dur + 0.8;
    a.char.setState('dribble');
    if (kind !== 'hesi' || Math.random() < 0.3) audio.squeak(a.pos, kind === 'stepback' || kind === 'spin' ? 1 : 0.7, this.feet.get(a)?.shoe ?? 0);
    // The move can freeze the defender (better with good handles and when chained).
    const { who, dist } = this.nearestOpponent(a);
    if (who && dist < 2.0 && who.stunned <= 0) {
      const disruption = mods ? (a.team === 0 ? 1 / mods.oppSteal : 1 / mods.userSteal) : 1;
      const base: Record<MoveKind, number> = { cross: 0.3, legs: 0.2, behind: 0.24, spin: 0.34, hesi: 0.26, stepback: 0.22 };
      const p = base[kind] * (a.def.ratings.handle / 80) * disruption * (chained ? 1.35 : 1);
      if (this.rng.chance(clamp(p, 0.03, 0.85))) {
        who.stunned = kind === 'stepback' ? 0.45 : kind === 'spin' || kind === 'cross' ? 0.8 : 0.6;
        if (this.userOf(a)) this.events.push({ type: 'tip', team: a.team, text: kind === 'stepback' ? 'CREATED SPACE' : 'ANKLES!' });
        this.events.push({ type: 'call', kind: kind === 'stepback' ? 'stepback' : 'ankles', team: a.team, text: '', athlete: a, victim: who });
        return;
      }
    }
    this.events.push({ type: 'call', kind: 'move', team: a.team, text: '', athlete: a, move: kind });
  }

  /** While driving, switch to the hand on the side the player is attacking. */
  private autoHand(a: Athlete, dt: number) {
    a.handSwitchCd -= dt;
    if (a.move || a.action.type !== 'none' || a.handSwitchCd > 0) return;
    const basket = this.basket(a.team, this.tmp3);
    const side = this.handSide(Math.atan2(basket.x - a.pos.x, basket.z - a.pos.z), this.tmp2);
    const lat = a.vel.x * side.x + a.vel.z * side.z;
    if (Math.abs(lat) < 1.8) return;
    const want = (lat > 0 ? 1 : -1) as 1 | -1;
    if (want === a.ballHand) return;
    a.move = { kind: 'cross', t: 0, dur: 0.3, from: a.ballHand, to: want, dir: new THREE.Vector3(), facing: a.facing, spin: 0, auto: true };
    a.handSwitchCd = 0.9;
  }

  private endMove(a: Athlete) {
    const m = a.move;
    if (!m) return;
    a.ballHand = m.to;
    a.move = null;
    a.lastMoveEnd = this.time;
    a.char.dribblePhase = 0;
  }

  /** Advance a dribble move. Returns true while the move's canned motion drives the player. */
  private stepMove(a: Athlete, dt: number): boolean {
    const m = a.move;
    if (!m) return false;
    if (this.holder !== a) {
      a.move = null;
      return false;
    }
    m.t += dt;
    if (m.t >= m.dur) {
      this.endMove(a);
      return false;
    }
    if (m.auto) return false;
    const u = m.t / m.dur;
    const desired = this.tmp;
    if (m.kind === 'hesi') desired.copy(m.dir).multiplyScalar(u < 0.42 ? 0.6 : 6.4 * Math.sin((Math.PI / 2) * Math.min(1, (u - 0.42) / 0.45)));
    else if (m.kind === 'stepback') desired.copy(m.dir).multiplyScalar(u < 0.5 ? 4.8 * (1 - u / 0.5) + 0.6 : 0);
    else {
      const peak = m.kind === 'spin' ? 5.0 : m.kind === 'cross' ? 4.8 : m.kind === 'behind' ? 4.3 : 3.0;
      desired.copy(m.dir).multiplyScalar(Math.max(1.2, peak * Math.sin(Math.PI * Math.min(1, u * 1.15))));
    }
    if (a.stunned <= 0) a.vel.lerp(desired, Math.min(1, dt * 14));
    a.facing = m.facing;
    return true;
  }

  private updateAction(a: Athlete, dt: number, mods: ReturnType<Director['mods']> | null) {
    const act = a.action;
    if (act.type === 'none') return;
    act.t += dt;
    const isShot = act.type === 'shoot' || act.type === 'layup' || act.type === 'dunk';
    if (isShot && this.holder === a) {
      // User shots release when the button is let go (never earlier than the animation release point).
      const releaseTime = act.type === 'shoot' ? (act.released ? Math.max(0.42, act.releaseAt) : 0.9) : act.releaseAt;
      if (act.t >= releaseTime) {
        if (act.type === 'shoot' && this.isCtl(a)) {
          const r = act.released ? act.releaseAt : 0.9;
          // A fadeaway's release window is tighter.
          act.quality = clamp(1 - Math.abs(r - SHOT_IDEAL) / shotWindowOf(act), 0, 1);
          act.greened = act.released && act.greenW !== undefined && Math.abs(r - SHOT_IDEAL) <= act.greenW;
          const m = this.userOf(a)!.meter;
          if (m.active) {
            m.active = false;
            m.release = r;
            m.quality = act.quality;
            m.green = act.greened;
            m.endedAt = this.time;
          }
        }
        this.releaseShot(a, act.type, act.quality, mods);
      }
    }
    if (act.type === 'pass' && this.holder === a && act.t >= act.releaseAt && act.target) {
      this.releasePass(a, act.target, mods, act.passStyle ?? 'chest');
    }
    if (act.type === 'steal' && act.t >= 0.15 && act.t - dt < 0.15) this.resolveSteal(a, mods);
    if (act.type === 'fake' && this.holder === a && act.t >= act.releaseAt && act.t - dt < act.releaseAt) this.resolveFake(a, mods);
    if (act.type === 'dunk' && act.oop && !act.oopMissed && act.dunk && this.holder !== a && act.t > (act.dunk.tCatch ?? 0) + 0.12) {
      // The lob never got to him: no slam, no hang, straight back down.
      act.oopMissed = true;
      cancelHang(act.dunk);
      act.dur = act.dunk.tEnd;
    }
    if (act.t >= act.dur) {
      const followUp = act.type === 'fake' && act.bit && this.holder === a && (!this.isCtl(a) || this.autopilot);
      act.type = 'none';
      if (isShot) a.vel.multiplyScalar(0.3);
      // The AI makes the defender pay for biting: rise up into the space.
      if (followUp) {
        const b = this.basket(a.team, this.tmp3);
        if (Math.hypot(b.x - a.pos.x, b.z - a.pos.z) < 9) this.startAction(a, 'shoot');
      }
    }
  }

  private shotProbability(a: Athlete, type: ActionType, quality: number, mods: ReturnType<Director['mods']> | null): { p: number; three: boolean; dist: number; contest: number } {
    const basket = this.basket(a.team, this.tmp3);
    const dist = Math.hypot(basket.x - a.pos.x, basket.z - a.pos.z);
    const three = type === 'shoot' && this.isThree(a.team, a.pos);
    const r = a.def.ratings;
    let base: number;
    let rating: number;
    if (type === 'dunk') {
      base = 0.88;
      rating = r.dunk;
    } else if (type === 'layup') {
      base = 0.68;
      rating = r.inside;
    } else if (three) {
      // Deep range falls off steeply: past a deep three it rarely goes in, from half court almost never.
      base = 0.4 * deepFactor(dist);
      rating = r.three;
    } else if (type === 'shoot' && a.action.floater) {
      // A floater: touch around the rim and off the dribble.
      base = 0.5;
      rating = (r.inside + r.mid) / 2;
    } else if (dist < 4.5) {
      base = 0.52;
      rating = r.inside;
    } else {
      base = 0.46;
      rating = r.mid;
    }
    // On fire or ice cold.
    rating *= this.streakK(a);
    let p = base * Math.pow(rating / 78, 1.3);
    let contest = this.contestOn(a);
    const fade = type === 'shoot' ? (a.action.fade ?? 0) : 0;
    const ob = type === 'shoot' ? Math.abs(a.action.offBalance ?? 0) : 0;
    const turn = type === 'shoot' ? (a.action.turn ?? 0) : 0;
    const floater = type === 'shoot' ? (a.action.floater ?? 0) : 0;
    // A fadeaway buys separation from the closest defender (drifting across or spinning off him, a
    // little), and a floater goes up over the big man before he gets there...
    contest *= 1 - 0.5 * fade - 0.2 * ob - 0.15 * turn - 0.45 * floater;
    // The director's endgame force against this team: nothing of theirs goes in.
    const against = this.forcedAgainst(a.team, mods);
    if (type === 'dunk') {
      // A dunk that gets off goes down: it was decided as he took off (see dunkTakeoff), and only a
      // block stops it now. An alley-oop is finished on the way up off someone else's pass: a lob
      // that isn't right on him can't be handled.
      if (!a.action.oop) return { p: 1, three: false, dist, contest };
      let pd = clamp(0.9 + (r.dunk * this.streakK(a) - 70) / 250, 0.86, 0.99) * (0.3 + 0.7 * (a.action.oopQ ?? quality));
      if (mods) pd *= 1 + 0.15 * (clamp(a.team === 0 ? mods.userShot * (a.isUser ? mods.userPlayerShot : 1) : mods.oppShot, 0.3, 1.5) - 1);
      if (against) pd = 0;
      return { p: clamp(pd, against ? 0 : 0.05, 0.99), three: false, dist, contest };
    }
    // A dunk turned into a layup in the air, around a defender: a lot harder than a layup.
    if (type === 'layup' && a.action.adjusted) {
      p *= 0.55;
      contest = Math.max(contest, 0.5);
    }
    p *= 1 - 0.55 * Math.min(1, contest);
    // Timing.
    p *= 0.5 + 0.75 * quality;
    // ...but shooting while falling away is harder than squaring up, off balance harder still, and a
    // turnaround hardest; other moving shots are penalised by speed.
    if (turn) p *= 1 - 0.52 * turn;
    else if (ob) p *= 1 - 0.42 * ob;
    else if (fade) p *= 1 - 0.3 * fade;
    else if (floater) p *= 1 - 0.12 * floater;
    else if (type === 'shoot') p *= 1 - 0.25 * clamp(a.vel.length() / SPRINT_SPEED, 0, 1);
    // Director.
    if (mods) {
      p *= a.team === 0 ? mods.userShot : mods.oppShot;
      if (a.isUser) p *= mods.userPlayerShot;
    }
    // A side bet's duel leans on its two men's shots.
    p *= this.duelShot(a, three ? 3 : 2);
    // Deep shots stay rare whatever the director wants (it has other ways to steer the game).
    const deep = type === 'shoot' ? deepFactor(dist) : 1;
    if (deep < 1) p = Math.min(p, 0.6 * deep);
    if (against) return { p: 0, three, dist, contest };
    return { p: clamp(p, deep < 1 ? 0.002 : 0.02, 0.97), three, dist, contest };
  }

  /** How closely a shooter is contested right now (0 open .. ~1.4 a defender in the air on him). */
  private contestOn(a: Athlete): number {
    let contest = 0;
    for (const o of this.opponents(a)) {
      const d = hdist(o.pos, a.pos);
      // A defender who bit on a pump fake is still coming down: barely a contest.
      const bit = this.time < (o.bitUntil ?? 0);
      // (A block contests from where the hand gets to, further out than the body.)
      const reach = o.action.type === 'block' && o.action.block ? o.action.block.reach : 0;
      const c = clamp(1 - Math.max(0, d - reach) / 2.2, 0, 1) * (bit ? 0.2 : o.action.type === 'block' ? 1.4 : 0.8);
      contest = Math.max(contest, c);
    }
    return contest;
  }

  /** The green window for a person's jumper as he rises up (shown on the meter). */
  private greenWindowFor(a: Athlete, mods: Mods | null): number {
    const basket = this.basket(a.team, this.tmp3);
    const dist = Math.hypot(basket.x - a.pos.x, basket.z - a.pos.z);
    const r = a.def.ratings;
    const rating = (this.isThree(a.team, a.pos) ? r.three : dist < 4.5 ? r.inside : r.mid) * this.streakK(a);
    const act = a.action;
    const separation = 1 - 0.5 * (act.fade ?? 0) - 0.2 * Math.abs(act.offBalance ?? 0) - 0.15 * (act.turn ?? 0) - 0.45 * (act.floater ?? 0);
    const three = this.isThree(a.team, a.pos);
    // (A basket the duel could not let count has no green to hit: it is a missed shot, not a robbed one.)
    if (this.duelVeto(a, three ? 3 : 2)) return 0;
    const director = (mods ? (a.team === 0 ? mods.userShot : mods.oppShot) * (a.isUser ? mods.userPlayerShot : 1) : 1) * this.duelShot(a, three ? 3 : 2);
    return greenWindow({ fade: act.fade ?? 0, offBalance: act.offBalance ?? 0, turn: act.turn ?? 0, floater: act.floater ?? 0, dist, rating, contest: this.contestOn(a) * separation, director });
  }

  private releaseShot(a: Athlete, type: ActionType, quality: number, mods: ReturnType<Director['mods']> | null) {
    if (a.action.ft) {
      this.releaseFreeThrow(a, quality, mods);
      return;
    }
    const { p, three, dist, contest } = this.shotProbability(a, type, quality, mods);
    // A green release always goes in (only a block stops it).
    // (Except when the director's endgame force is on the other side: then nothing of theirs drops.)
    const against = this.forcedAgainst(a.team, mods);
    // A side bet's duel: a basket of his that must not count is missed, and the man it is being
    // forced for does not miss (see duel.ts).
    const veto = this.duelVeto(a, three ? 3 : 2);
    const hot = !veto && this.duelHot() === a;
    const green = type === 'shoot' && !!a.action.greened && !against && !veto;
    let willMake = !veto && (green || this.rng.chance(p) || this.takeover === a.team || hot || this.duelWarmFor(a));
    // Blocks: a defender in the air with his hand up can swat it (see blockChance).
    let blocked = false;
    let blocker: Athlete | null = null;
    for (const o of this.opponents(a)) {
      if (this.lockedOut(o.team) || hot) continue;
      let pb = this.blockChance(o, a, type);
      if (pb > 0) {
        const disruption = mods ? (o.team === 1 ? mods.oppSteal : mods.userSteal) : 1;
        pb *= disruption;
        if (green) pb *= 0.35;
        if (this.rng.chance(clamp(pb, 0.02, 0.92))) {
          blocked = true;
          blocker = o;
          willMake = false;
          o.stats.blk++;
          this.streakPlay(o, 'block');
          this.events.push({ type: 'block', team: o.team, text: `${o.def.last.toUpperCase()} WITH THE BLOCK!`, athlete: o });
          this.fans(o.team, 0.82);
          break;
        }
      }
    }
    const basket = this.basket(a.team, this.tmp3);
    const side = this.attackDir(a.team);
    a.stats.fga++;
    if (three) a.stats.tpa++;
    // Ball leaves the hands (a dunk lets go of it exactly where the palm has it).
    this.holder = null;
    if (type !== 'dunk' || !a.action.dunk) {
      const hand = a.char.handWorld(this.tmp);
      this.ball.pos.set(hand.x, Math.max(hand.y, 1.6 + a.char.airHeight), hand.z);
    }
    this.touch(a);
    // A shot ends team control: an offensive rebound may come back across half court.
    this.frontcourt = false;
    this.backcourtTime = 0;
    if (blocked && blocker) this.defenseTouch(blocker);
    const zone: Zone = zoneOf({ dunk: type === 'dunk', layup: type === 'layup', floater: !!a.action.floater, three });
    if (blocked) audio.court('block', a.pos);
    else audio.court(type === 'dunk' && willMake ? 'dunk' : 'shoot', a.pos, type === 'layup' ? 0.7 : 1);
    if (blocked) {
      noteShot(this.shotBooks[a.team], zone, 0, true);
      // (Blocked: a miss, but not one that says he has lost his touch.)
      this.streakShot(a, false, false);
      if (a.action.dunk) {
        cancelHang(a.action.dunk);
        a.action.dur = a.action.dunk.tEnd;
      }
      this.ball.mode = 'loose';
      this.ball.shot = null;
      const away = this.tmp2.set(-side * this.rng.float(1, 3), 2.5, this.rng.float(-3, 3));
      this.ball.vel.copy(away);
      return;
    }
    this.ball.mode = 'shot';
    this.events.push({ type: 'call', kind: 'shot', team: a.team, text: '', athlete: a, shot: { value: three ? 3 : 2, dist, dunk: type === 'dunk', layup: type === 'layup', oop: !!a.action.oop, contest, fade: a.action.fade ?? 0, floater: !!a.action.floater } });
    // (A bad shot: badly timed, heavily contested, or from far too deep.)
    const bad = quality < 0.45 || contest > 0.75 || (type === 'shoot' && deepFactor(dist) < 0.6);
    this.ball.shot = { side, willMake, mustMiss: !willMake, shooterTeam: a.team, shooterIndex: a.slot, value: three ? 3 : 2, releasedAt: this.time, scored: false, touchedRim: false, bad, zone };
    const target = this.tmp2.set(basket.x, RIM_H + 0.02, 0);
    if (type === 'dunk') {
      const plan = a.action.dunk;
      this.ball.shot.dunk = true;
      this.ball.shot.oop = !!a.action.oop;
      if (plan) {
        // Slam: thrown straight down from the hand, through the middle of the rim. (Only a lob he
        // could not handle misses: it pops off his hand.)
        const bp = this.ball.pos;
        if (willMake) {
          this.ball.vel.set(clamp((basket.x - bp.x) / 0.09, -3, 3), -5.5, clamp((basket.z - bp.z) / 0.09, -3, 3));
          // His hand takes it down through the hoop: by the time he lets go it can already be under
          // the rim, where the ball's own check (coming down through the rim plane) would never
          // see it. A slam let go in the hoop has gone in.
          if (Math.hypot(bp.x - basket.x, bp.z - basket.z) < RIM_R + 0.1 && bp.y < RIM_H + 0.12) {
            this.ball.shot.scored = true;
            this.ball.events.push({ type: 'score', side, strength: 1 });
          }
        } else {
          // A lob he couldn't finish: slammed hard onto the back of the rim, it shoots up and out.
          const fx = basket.x + plan.dir.x * (RIM_R - 0.02);
          const fz = basket.z + plan.dir.z * (RIM_R - 0.02);
          this.ball.vel.set((fx - bp.x) / 0.07, -4, (fz - bp.z) / 0.07);
          this.ball.shot.reject = true;
        }
        // Dunked on: the defender under it is knocked back and stays down a beat.
        if (plan.contact) {
          audio.court('bump', a.pos, 1);
          const { who } = this.nearestOpponent(a);
          if (who && hdist(who.pos, a.pos) < 1.6) {
            who.stunned = Math.max(who.stunned, 0.8);
            who.vel.addScaledVector(plan.dir, 1.8);
          }
        }
      } else {
        this.ball.pos.set(basket.x - side * 0.1, RIM_H + 0.35, 0);
        this.ball.vel.set(0, willMake ? -4 : -1.5, 0);
        if (!willMake) this.ball.vel.set(-side * 2.5, 1.5, this.rng.float(-2, 2));
      }
      if (willMake) this.events.push({ type: 'dunk', team: a.team, text: plan?.contact ? 'POSTERIZED!' : 'THROWS IT DOWN!', athlete: a });
      else this.events.push({ type: 'tip', team: a.team, text: 'OFF THE BACK IRON' });
      if (willMake) {
        this.opts.camera.shake = 0.25;
        this.fans(a.team, 1);
      }
      return;
    }
    if (willMake) {
      target.x += this.rng.float(-0.04, 0.04);
      target.z += this.rng.float(-0.04, 0.04);
      if (type === 'layup' && this.rng.chance(0.5)) {
        // Off the glass.
        target.x = side * (RIM_X + 0.3);
        target.y = RIM_H + 0.45;
        target.z = (a.pos.z > 0 ? 0.25 : -0.25);
      }
    } else if (type === 'layup' && a.action.adjusted) {
      // A double-clutched layup that misses: off the front of the rim and away, plainly no good.
      const toward = Math.atan2(a.pos.z - basket.z, a.pos.x - basket.x);
      const angle = toward + this.rng.float(-0.7, 0.7);
      target.x += Math.cos(angle) * 0.34;
      target.z += Math.sin(angle) * 0.34;
      target.y = RIM_H + 0.06;
    } else {
      // Misses: front rim, back rim, side rim, occasionally the glass or short.
      const kind = this.rng.next();
      const miss = kind < 0.35 ? 0.24 : kind < 0.7 ? 0.3 : kind < 0.9 ? 0.4 : 0.6;
      const angle = this.rng.float(0, Math.PI * 2);
      target.x += Math.cos(angle) * miss;
      target.z += Math.sin(angle) * miss;
      if (type === 'layup' && kind > 0.5) {
        target.x = side * (RIM_X + 0.3);
        target.y = RIM_H + 0.55;
        target.z = this.rng.float(-0.5, 0.5);
      }
    }
    // (A floater goes up high and drops in soft.)
    // (A double-clutched layup goes up from further out, short of the defender: it has an arc.)
    const flight = type === 'shoot' ? (a.action.floater ? 1.05 + dist * 0.05 : clamp(0.8 + dist * 0.055, 0.85, 1.55)) : a.action.adjusted ? 0.8 + dist * 0.06 : 0.55;
    this.ball.launchTo(target, flight);
    this.ball.spin.set(0, 0, 0);
    if (this.isCtl(a) && type === 'shoot') {
      const label = green ? 'GREEN' : quality > 0.65 ? 'GOOD' : quality > 0.4 ? 'SLIGHTLY OFF' : 'WAY OFF';
      this.shotFeedback = { text: label, at: this.time, color: green ? '#38ff7a' : quality > 0.65 ? '#ffe066' : '#ff6b6b' };
      if (green) this.events.push({ type: 'green', team: 0, text: 'GREEN RELEASE' });
    }
    void contest;
  }

  private releasePass(a: Athlete, target: Athlete, mods: Mods | null, style: PassStyle = 'chest') {
    this.holder = null;
    const hand = a.char.handWorld(this.tmp);
    this.ball.pos.set(hand.x, Math.max(1.2, hand.y), hand.z);
    // Bad pass chance.
    const disruption = mods ? (a.team === 0 ? mods.oppSteal : mods.userSteal) : 1;
    const pBad = this.takeover === a.team || this.lockedOut(a.team === 0 ? 1 : 0) ? 0 : clamp(0.025 * (80 / a.def.ratings.pass) * disruption, 0.005, 0.6);
    // A lob to a man going to the rim: an alley-oop, thrown up to where he will catch it above the iron.
    const oop = style === 'lob' ? this.planOop(a, target, this.ball.pos) : null;
    let to: THREE.Vector3;
    let flight: number;
    let oopErr = 0;
    if (oop) {
      to = oop.catchPt.clone();
      flight = oop.flight;
      // Only a perfect lob is put right on his hands; the worse it is, the further it strays.
      const sp = oopSpread(oop.q);
      const off = this.tmp3.set(this.rng.gauss() * sp, this.rng.gauss() * sp * 0.6, this.rng.gauss() * sp);
      to.add(off);
      oopErr = off.length();
      if (this.isCtl(a) && !this.autopilot) {
        const text = { perfect: 'PERFECT LOB', good: 'GOOD LOB', early: 'LOB TOO EARLY', late: 'LOB TOO LATE', contested: 'LOB CONTESTED', flat: 'NO RUN AT THE RIM' }[oop.verdict];
        this.events.push({ type: 'tip', team: a.team, text });
      }
      if (this.rng.chance(pBad * 1.8)) {
        // Overthrown or short: he goes up for it all the same.
        to.x += this.rng.float(-1.2, 1.2);
        to.z += this.rng.float(-1.2, 1.2);
        to.y += this.rng.float(-0.2, 0.7);
      }
      oopErr = Math.max(oopErr, to.distanceTo(oop.catchPt));
      target.oop = oop;
      this.ball.launchTo(to, flight);
    } else {
      // Lead the receiver: solve where he will be when a pass thrown at this speed gets there.
      const speed = style === 'lob' ? 9 : style === 'bounce' ? 10.5 : 13;
      const meet = interceptTime(this.ball.pos, target.pos, target.vel, speed);
      flight = style === 'lob' ? clamp(0.6 + (meet * speed) / 15, 0.75, 1.5) : clamp(meet, 0.25, 1.3);
      to = target.pos.clone().addScaledVector(target.vel, flight);
      to.x = clamp(to.x, -HALF_L + 0.3, HALF_L - 0.3);
      to.z = clamp(to.z, -HALF_W + 0.3, HALF_W - 0.3);
      // Chest high; a lob comes down to his raised hands.
      to.y = style === 'lob' ? Math.min(2.1, J_SHOULDER * target.def.height + 0.45) : 1.35;
      if (this.rng.chance(pBad)) {
        to.x += this.rng.float(-2.5, 2.5);
        to.z += this.rng.float(-2.5, 2.5);
      }
      if (style === 'bounce') {
        // Aim at the floor a little past halfway; the bounce carries it up into the receiver's hands.
        const fp = this.tmp3.copy(this.ball.pos).lerp(to, 0.58);
        fp.y = BALL_R;
        this.ball.launchTo(fp, flight * 0.56);
      } else this.ball.launchTo(to, flight);
    }
    this.ball.mode = 'pass';
    audio.court('pass', a.pos, style === 'chest' ? 1 : style === 'bounce' ? 0.9 : 0.7);
    this.touch(a);
    this.ball.pass = { fromTeam: a.team, fromIndex: a.slot, toIndex: target.slot, launchedAt: this.time, style, flight, to, arrive: this.time + flight, oop: !!oop, oopQ: oop?.q, oopErr };
    this.lastPasser = a;
    this.lastPassTime = this.time;
    this.possession = a.team;
    // The throw-in is away: play is live, the clocks start when it is touched.
    if (this.phase === 'inbound') this.phase = 'live';
  }

  /**
   * Can a lob to `m` be an alley-oop? He has to be going to the rim (cutting, rolling, or already
   * under it), able to dunk, and able to get to a takeoff spot in time for a lob that still looks
   * like one. Then: plan the dunk from that spot, find where his hands will be on the way up, and
   * time the lob to get there exactly then. Null when it can't be done (thrown too early, he is
   * standing out on the floor, he can't dunk): a plain lob.
   */
  private planOop(passer: Athlete, m: Athlete, from: THREE.Vector3, strict = false): OopPlan | null {
    if (this.phase !== 'live' && this.phase !== 'inbound') return null;
    if (!m.onCourt || m.team !== passer.team || m.def.ratings.dunk < 62 || m.screen?.phase === 'set') return null;
    if (m.action.type !== 'none' && m.action.type !== 'catch') return null;
    const rim = this.basket(m.team, this.tmpM);
    const dx = rim.x - m.pos.x;
    const dz = rim.z - m.pos.z;
    const dR = Math.hypot(dx, dz);
    // In front of the rim (not under or behind the board), and within a few strides of it.
    if (dR < 1.1 || dR > 9 || this.attackDir(m.team) * dx < 0.5) return null;
    const ux = dx / dR;
    const uz = dz / dR;
    const toward = m.vel.x * ux + m.vel.z * uz;
    const near = dR < 3.3;
    if (!near && toward < 1.8 && !m.cutting) return null;
    // (The AI only throws it to a man actually running at the rim.)
    if (strict && (toward < 2.6 || dR < 2.6)) return null;
    const vTop = SPRINT_SPEED * (0.8 + (m.def.ratings.speed / 100) * 0.35);
    const vRun = clamp(Math.max(toward, 0.85 * vTop), 3.5, vTop);
    const d0 = clamp(1.55 + 0.1 * vRun, 1.7, 2.3);
    const run = Math.max(0, dR - d0);
    const start = new THREE.Vector3(m.pos.x + ux * run, 0, m.pos.z + uz * run);
    const seed = (Math.sin(this.time * 77.31 + m.slot * 9.7 + m.team * 3.1) * 43758.5453) % 1;
    const plan = (v: number) =>
      planDunk({
        pos: start,
        vel: new THREE.Vector3(ux * v, 0, uz * v),
        yaw: Math.atan2(ux, uz),
        h: m.def.height,
        ballHand: m.ballHand,
        rating: m.def.ratings.dunk,
        rim: new THREE.Vector3(rim.x, RIM_H, rim.z),
        attack: this.attackDir(m.team),
        defender: null,
        ball: start,
        seed: Math.abs(seed),
        force: this.dunkForce,
        oop: true,
      });
    let p = plan(run > 0.3 ? vRun : 0.5);
    const tRun = run / vRun;
    const L = Math.hypot(p.bPre.x - from.x, p.bPre.z - from.z);
    // A lob has to hang a little; much over 1.45 s and he has to wait for it (the passer threw it early).
    const fMin = clamp(0.55 + L * 0.05, 0.7, 1.05);
    const fMax = 1.45;
    let flight = tRun + p.tCatch!;
    if (flight > fMax) return null;
    let defDist = 9;
    for (const o of this.opponents(m)) defDist = Math.min(defDist, hdist(o.pos, start), Math.hypot(o.pos.x - p.bPre.x, o.pos.z - p.bPre.z));
    const grade = gradeOop({ lead: flight, ideal: fMin + 0.12, toward, vTop, defDist, pass: passer.def.ratings.pass });
    if (flight < fMin) {
      // He is there early: he eases up on the run (or waits under it) and goes when it's time.
      flight = fMin;
      const v = run > 0.3 ? run / Math.max(0.15, flight - p.tCatch!) : 0.5;
      p = plan(clamp(v, 0.5, vRun));
    }
    const f = evalDunk(p, p.tCatch!, newDunkFrame());
    return { plan: p, start, startAt: this.time + flight - p.tCatch!, catchPt: f.ballPt.clone(), arriveAt: this.time + flight, flight, q: grade.q, verdict: grade.verdict };
  }

  /**
   * The alley-oop run: get to the takeoff spot right on time (easing up if early), then go up. False
   * once he has left the floor (the dunk drives him from there) or the lob is gone.
   */
  private oopRun(a: Athlete, dt: number): boolean {
    const o = a.oop!;
    const b = this.ball;
    if (!(b.mode === 'pass' && b.pass?.oop && b.pass.fromTeam === a.team && b.pass.toIndex === a.slot) || (this.phase !== 'live' && this.phase !== 'inbound')) {
      a.oop = null;
      return false;
    }
    if (this.time >= o.startAt) {
      this.startOop(a, o);
      return false;
    }
    const rem = o.startAt - this.time;
    const dx = o.start.x - a.pos.x;
    const dz = o.start.z - a.pos.z;
    const d = Math.hypot(dx, dz);
    const v = d > 0.03 ? Math.min(d / Math.max(rem, dt), SPRINT_SPEED * 1.1) : 0;
    const want = this.tmpM.set(d > 0.03 ? (dx / d) * v : 0, 0, d > 0.03 ? (dz / d) * v : 0);
    a.vel.lerp(want, Math.min(1, dt * 12));
    const rim = this.basket(a.team, this.tmpR);
    a.facing = d > 0.25 && v > 0.8 ? Math.atan2(a.vel.x, a.vel.z) : Math.atan2(rim.x - a.pos.x, rim.z - a.pos.z);
    a.sprint = true;
    a.target.copy(o.start);
    return true;
  }

  /** Off the floor for the lob (no ball yet: it is caught on the way up, see updateBall). */
  private startOop(a: Athlete, o: OopPlan) {
    let plan = o.plan;
    if (hdist(a.pos, plan.start) > 0.6) {
      // Knocked off his line on the way: go up from where he is (the lob may well sail past).
      const b = this.basket(a.team, this.tmpM);
      plan = planDunk({
        pos: a.pos,
        vel: a.vel,
        yaw: a.yaw,
        h: a.def.height,
        ballHand: a.ballHand,
        rating: a.def.ratings.dunk,
        rim: new THREE.Vector3(b.x, RIM_H, b.z),
        attack: this.attackDir(a.team),
        defender: null,
        ball: a.pos,
        seed: 0.37,
        force: this.dunkForce,
        oop: true,
      });
    } else {
      plan.start.set(a.pos.x, 0, a.pos.z);
      plan.yaw0 = a.yaw;
    }
    if (a.move) this.endMove(a);
    a.oop = null;
    a.screen = null;
    a.action = { type: 'dunk', t: Math.max(0, this.time - o.startAt), dur: plan.tEnd, releaseAt: plan.tRel, released: true, quality: this.isCtl(a) && !this.autopilot ? 0.7 : clamp(0.7 + this.rng.gauss() * 0.15, 0.2, 1), dunk: plan, oop: true };
    a.dunkFrame = a.dunkFrame ?? newDunkFrame();
    a.char.setState('dunk');
    a.facing = a.yaw;
  }

  /**
   * The lob gets to his hands in the air. Right on them he takes it and the dunk carries on with the
   * ball (how likely it goes down follows the lob's grade and how far off his hands it came); off to
   * one side it may be knocked away instead, and he comes down empty-handed.
   */
  private catchOop(a: Athlete, q: number, err: number) {
    const act = a.action;
    if (this.rng.chance(oopFumble(err))) {
      const b = this.ball;
      audio.court('slap', a.pos, 0.8);
      b.vel.set(b.vel.x * 0.35 + this.rng.float(-1.8, 1.8), Math.abs(b.vel.y) * 0.3 + 1.4, b.vel.z * 0.35 + this.rng.float(-1.8, 1.8));
      b.mode = 'loose';
      b.pass = null;
      if (act.dunk) {
        act.oopMissed = true;
        cancelHang(act.dunk);
        act.dur = act.dunk.tEnd;
      }
      this.touch(a);
      this.events.push({ type: 'tip', team: a.team, text: 'OFF HIS HANDS' });
      return;
    }
    audio.court('catch', a.pos, 0.9);
    act.oopQ = clamp(q * (1 - 1.6 * Math.max(0, err - 0.1)), 0.05, 1);
    act.quality = act.oopQ;
    this.giveBall(a);
    this.lastPassTime = this.time;
    this.events.push({ type: 'tip', team: a.team, text: 'ALLEY-OOP!' });
    this.fans(a.team, 0.6);
    this.pickControlled();
  }

  /**
   * The defense reads a pump fake: the man guarding the ball (and, less often, a help defender right
   * there) may leave his feet. Disciplined defenders bite less, good shooters draw more bites, and the
   * director's force decides close calls the way it decides everything else.
   */
  private resolveFake(a: Athlete, mods: Mods | null) {
    const basket = this.basket(a.team, this.tmp3);
    const dist = Math.hypot(basket.x - a.pos.x, basket.z - a.pos.z);
    const r = a.def.ratings;
    const shooter = this.isThree(a.team, a.pos) ? r.three : dist < 4.5 ? r.inside : r.mid;
    const { who } = this.nearestOpponent(a);
    for (const o of this.opponents(a)) {
      if (this.isUserDriven(o)) continue; // a person on defense decides for themselves
      const d = hdist(o.pos, a.pos);
      const primary = o === who;
      if (d > (primary ? 2.0 : 1.6) || o.action.type !== 'none' || o.cooldown > 0) continue;
      let p = fakeBiteChance(o.def.ratings.def, shooter) * (primary ? 1 : 0.4);
      const force = mods && mods.force > 0 ? (mods.forceDir > 0 ? 0 : 1) : null; // the team the force favours
      if (force !== null) p = force === o.team ? p * 0.35 : Math.min(0.9, p * 1.5);
      if (!this.rng.chance(p)) continue;
      this.startAction(o, 'block');
      o.bitUntil = this.time + 1.0;
      a.action.bit = true;
      this.events.push({ type: 'tip', team: a.team, text: `${o.def.last.toUpperCase()} BIT ON THE FAKE` });
      if (primary) this.events.push({ type: 'call', kind: 'pumpfake', team: a.team, text: '', athlete: a, victim: o });
    }
  }

  /**
   * A reach for the ball lands. The defender's hand goes for where the ball is, with an error that
   * grows with a quick handler, a poor steal rating and hacking away (reach heat). What it meets
   * first decides it: the ball (a steal or a poke, if the handler doesn't protect it), the handler's
   * body or arm on the way (a reach-in foul), or nothing (he lunges at air and is a step behind).
   */
  private resolveSteal(a: Athlete, mods: Mods | null) {
    const h = this.holder;
    if (!h || h.team === a.team || this.lockedOut(a.team)) return;
    if (h.action.type === 'shoot' || h.action.type === 'layup' || h.action.type === 'dunk') return;
    // Nowhere near the ball (playing the passing lane): no reach on the handler at all.
    if (hdist(a.pos, this.ball.pos) > reachLength(a.def.height) + 0.6) return;
    const favoured = !!mods && mods.force > 0 && (mods.forceDir > 0 ? a.team === 0 : a.team === 1);
    const disruption = mods ? (a.team === 1 ? mods.oppSteal : mods.userSteal) : 1;
    const heat = a.reachHeat ?? 0;
    a.reachHeat = heat + 1;
    const c = reachContact({
      def: a.pos,
      defHeight: a.def.height,
      handler: h.pos,
      ball: this.ball.pos,
      steal: a.def.ratings.steal,
      heat,
      handlerSpeed: h.vel.length(),
      disruption,
      noise: () => this.rng.gauss(),
    });
    const held = this.dribbleDead(h) || this.gathered === h || h.action.type === 'catch' || h.action.type === 'fake';
    const inHand = held || h.char.ballInHand;
    let result: 'steal' | 'poke' | 'foul' | 'miss' | 'nothing' = 'miss';
    if (c.kind === 'body') {
      // Through the body (or the arm) on the way to the ball. The refs see most of it, all of it from a hacker.
      result = this.rng.chance(clamp(0.82 + 0.08 * heat, 0, 0.97) * (favoured ? 0.25 : 1)) ? 'foul' : 'nothing';
    } else if (c.kind === 'ball') {
      // Mid-move the ball is exposed on a crossover or a hesitation in front; tucked away otherwise.
      const mk = h.move ? (h.move.kind === 'cross' ? 1.2 : h.move.kind === 'hesi' ? 1.1 : 0.7) : 1;
      const p = clamp(0.62 * (a.def.ratings.steal / 80) * Math.sqrt(80 / h.def.ratings.handle) * mk * disruption, 0.08, 0.95);
      // Hacking away: even the ones that get ball start drawing whistles.
      const hack = favoured ? 0 : clamp(0.13 * heat, 0, 0.4);
      if (this.rng.chance(hack)) result = 'foul';
      else if (held) {
        // Both hands on it: hard to strip, easy to foul.
        result = this.rng.chance(p * 0.4) ? 'poke' : this.rng.chance(favoured ? 0.1 : 0.4) ? 'foul' : 'nothing';
      } else if (inHand && this.rng.chance(favoured ? 0.1 : 0.5)) {
        // The ball was still in his hand: got the hand, not the ball. A slap on the wrist.
        result = 'foul';
      } else if (this.rng.chance(inHand ? p * 0.4 : p)) {
        result = c.clean && this.rng.chance(0.55) ? 'steal' : 'poke';
      } else result = 'nothing';
    }
    this.lastReach = { contact: c.kind, inHand, held, result };
    if (result === 'foul') {
      this.callFoul(a, h);
      return;
    }
    if (result === 'steal') {
      audio.court('slap', h.pos, 0.9);
      audio.court('catch', a.pos, 0.6, 0.12);
      a.stats.stl++;
      h.stats.to++;
      this.streakPlay(a, 'steal');
      this.streakPlay(h, 'turnover');
      this.events.push({ type: 'steal', team: a.team, text: `${a.def.last.toUpperCase()} PICKS THE POCKET!`, athlete: a });
      h.char.setState('idle');
      this.giveBall(a);
      a.action = { type: 'catch', t: 0, dur: 0.3, releaseAt: 0, released: true, quality: 0 };
      a.char.setState('catch');
      this.shotClock = 24;
      this.defenseTouch(a);
      this.fans(a.team, 0.72);
      this.pickControlled();
      a.reachHeat = 0;
      return;
    }
    if (result === 'poke') {
      this.pokeLoose(a, h);
      a.reachHeat = 0;
      return;
    }
    if (result === 'miss') {
      // Lunged at air: off balance for a beat, and the handler is by him.
      a.stunned = Math.max(a.stunned, 0.32 + 0.1 * Math.min(2, heat));
      a.vel.multiplyScalar(0.25);
    }
  }

  /** How good a reach at the ball looks right now (0: through the body or out of reach .. 1: wide open). The AI reads this. */
  private reachRead(d: Athlete, h: Athlete): number {
    const b = this.ball.pos;
    const R = reachLength(d.def.height);
    const dist = hdist(d.pos, b);
    if (dist > R + 0.1 || b.y < 0.3 || b.y > 1.6) return 0;
    const clear = pathClearance(d.pos, b, h.pos);
    if (clear < BODY_R + 0.06) return 0;
    let r = clamp((clear - BODY_R) / 0.25, 0, 1);
    if (h.move) r *= h.move.kind === 'cross' || h.move.kind === 'hesi' ? 1.3 : 0.4;
    // Time it for when the hand gets there: not while it is in his hand.
    if (h.char.ballInHandIn(0.15)) r *= 0.2;
    return clamp(r, 0, 1);
  }

  // ---------------------------------------------------------------------------
  // Free throws

  /** Fouled in the bonus: the clock stops and everyone lines up for `n` free throws. */
  private startFreeThrows(h: Athlete, n: number) {
    const team = h.team;
    this.inbound = null;
    this.ft = { shooter: h, team, total: n, index: 0, made: 0, stage: 'walk', t: 0 };
    this.phase = 'freethrow';
    this.holder = null;
    this.pickedUp = null;
    this.ball.shot = null;
    this.ball.pass = null;
    this.ball.mode = 'loose';
    this.possession = team;
    this.clockHeld = true;
    this.callForBall = null;
    this.frontcourt = false;
    this.backcourtTime = 0;
    for (const u of this.users) {
      u.shootArmed = false;
      u.passArmed = null;
      u.passHold = null;
      u.pickHold = null;
      u.passIcons = null;
    }
    this.passUser = null;
    this.switches.clear();
    for (const a of this.athletes) {
      a.screen = null;
      a.driving = false;
      a.cutting = false;
      a.posting = false;
      a.move = null;
      a.breakout = false;
      a.oobPush = 0;
      a.oop = null;
      if (a.action.type !== 'none' && a.action.type !== 'dunk') a.action.type = 'none';
      a.reactAt = this.time + this.rng.float(0.1, 0.5);
    }
    this.opts.camera.attackDir = this.attackDir(team);
    this.events.push({ type: 'ft', team, text: `${h.def.last.toUpperCase()} TO THE LINE · ${n} SHOTS` });
    if (this.opts.reel) {
      for (const a of this.athletes) {
        if (!a.onCourt) continue;
        this.ftTarget(a, a.pos);
        a.vel.set(0, 0, 0);
      }
    }
    this.pickControlled();
  }

  /**
   * Where everyone stands for free throws: the shooter at the line; the defense on the low blocks and
   * one more space up the lane, the offense in the spaces between, everyone else behind the arc.
   */
  private ftTarget(a: Athlete, out: THREE.Vector3): THREE.Vector3 {
    const ft = this.ft!;
    const dir = this.attackDir(ft.team);
    const at = (fromBaseline: number, z: number) => out.set(dir * (HALF_L - fromBaseline), 0, z);
    if (a === ft.shooter) return at(FT_LINE_DIST + 0.3, 0);
    const lane = KEY_W / 2 + 0.5;
    const offense = a.team === ft.team;
    const group = this.onCourt(a.team)
      .filter((m) => m !== ft.shooter)
      .sort((p, q) => p.slot - q.slot);
    const i = Math.max(0, group.indexOf(a));
    const spots: [number, number][] = offense
      ? [[3.4, lane], [3.4, -lane], [FT_LINE_DIST + 3.2, -4.6], [7.6, 5.6]]
      : [[2.3, lane], [2.3, -lane], [4.4, -lane], [FT_LINE_DIST + 2.6, 3.2], [FT_LINE_DIST + 2.6, -3.0]];
    const [d, z] = spots[i % spots.length];
    return at(d, z);
  }

  /** A player's free-throw shooting, from his mid-range and three-point touch. */
  private ftRating(a: Athlete): number {
    return 0.6 * a.def.ratings.mid + 0.4 * a.def.ratings.three;
  }

  /**
   * Free-throw make chance: about 70% for a 60 shooter up to the low 90s for the best. A person's
   * release timing scales it (perfect timing is his number, way off is under half of it). Greens
   * always go in. The director leans on it like any other shot.
   */
  private ftProbability(a: Athlete, quality: number, mods: Mods | null): number {
    let p = clamp(0.25 + this.ftRating(a) * 0.0075, 0.5, 0.94);
    if (this.isCtl(a) && !this.autopilot) p *= 0.45 + 0.55 * quality;
    if (mods) p *= (a.team === 0 ? mods.userShot : mods.oppShot) * (a.isUser ? mods.userPlayerShot : 1);
    return clamp(p, 0.03, 0.97);
  }

  private updateFreeThrow(dt: number, mods: Mods | null) {
    const ft = this.ft!;
    ft.t += dt;
    const sh = ft.shooter;
    const spot = this.ftTarget(sh, this.tmpA);
    const b = this.basket(ft.team, this.tmp3);
    if (ft.stage === 'walk') {
      // Once everyone is lined up (or after a few seconds anyway), the official hands the shooter the ball.
      const set = this.athletes.every((a) => !a.onCourt || hdist(a.pos, this.ftTarget(a, this.tmpB)) < (a === sh ? 0.5 : 1.0));
      if (ft.t > (this.opts.reel ? 0.3 : 1.0) && (set || ft.t > 4)) {
        // Stragglers (still miles away) are simply there.
        for (const a of this.athletes) {
          if (!a.onCourt || a === sh) continue;
          const t = this.ftTarget(a, this.tmpB);
          if (hdist(a.pos, t) > 2) a.pos.copy(t);
        }
        sh.pos.copy(spot);
        sh.vel.set(0, 0, 0);
        sh.action.type = 'none';
        sh.facing = Math.atan2(b.x - sh.pos.x, b.z - sh.pos.z);
        this.holder = sh;
        this.ball.mode = 'held';
        this.ball.shot = null;
        this.touch(sh);
        ft.stage = 'ready';
        ft.t = 0;
      }
      return;
    }
    if (ft.stage === 'ready') {
      // Feet set on the line, squared to the rim.
      sh.vel.set(0, 0, 0);
      sh.pos.x = spot.x;
      sh.pos.z = spot.z;
      sh.facing = Math.atan2(b.x - sh.pos.x, b.z - sh.pos.z);
      const u = this.userOf(sh);
      const person = !!u && this.isCtl(sh) && !this.autopilot && this.userActive(u);
      // A person shoots when they're ready (the AI steps in if they leave it for too long).
      const wait = person ? 12 : this.opts.reel ? 0.3 : this.rng.float(0.9, 1.4);
      if (sh.action.type === 'none' && this.holder === sh && ft.t > wait) this.startFreeThrow(sh, mods, false);
    }
  }

  /** The shooter starts his free-throw motion (a person times the release like a jumper). */
  private startFreeThrow(a: Athlete, mods: Mods | null, person: boolean) {
    this.startAction(a, 'shoot');
    a.action.ft = true;
    a.char.ft = true;
    a.vel.set(0, 0, 0);
    if (!person) {
      // Not timed by a person (the AI, or a person who left it): a clean release.
      a.action.released = true;
      a.action.releaseAt = SHOT_IDEAL;
      a.action.quality = 1;
      return;
    }
    const u = this.userOf(a)!;
    const director = mods ? (a.team === 0 ? mods.userShot : mods.oppShot) * (a.isUser ? mods.userPlayerShot : 1) : 1;
    a.action.greenW = this.duelVeto(a, 1) ? 0 : greenWindow({ fade: 0, offBalance: 0, turn: 0, dist: 4.2, rating: this.ftRating(a), contest: 0, director });
    u.meter = { active: true, t: 0, fade: 0, win: shotWindowOf(a.action), greenW: a.action.greenW, green: false, release: null, quality: null, endedAt: -10 };
  }

  /** A person at the line: press shoot (or pull the stick down) and let go at the top. */
  private freeThrowInput(u: UserSlot, a: Athlete, s: InputState, mods: Mods | null) {
    const ft = this.ft;
    if (!ft || ft.shooter !== a || ft.stage !== 'ready' || this.holder !== a) return;
    if (a.action.type === 'none') {
      const by: UserSlot['shotBy'] = s.pressed.a ? 'button' : s.pressed.stick ? 'stick' : null;
      if (!by) return;
      this.startFreeThrow(a, mods, true);
      u.shotBy = by;
      // Tapped and let go between two frames: let it go straight away (well short of the top).
      if (!(by === 'stick' ? s.held.stick : s.held.a)) {
        a.action.released = true;
        a.action.releaseAt = 0;
        u.meter.release = 0;
      }
      return;
    }
    if (a.action.type === 'shoot' && !a.action.released) {
      const letGo = u.shotBy === 'stick' ? !s.held.stick : !s.held.a;
      if (letGo) {
        a.action.released = true;
        a.action.releaseAt = a.action.t;
        u.meter.release = a.action.t;
      }
    }
  }

  private releaseFreeThrow(a: Athlete, quality: number, mods: Mods | null) {
    const ft = this.ft;
    // (Under the director's endgame force against his team nothing goes in, a green release included.)
    const against = this.forcedAgainst(a.team, mods);
    const veto = this.duelVeto(a, 1);
    const green = !!a.action.greened && !against && !veto;
    const willMake = !veto && (this.takeover === a.team || this.duelHot() === a || this.duelWarmFor(a) || (!against && (green || this.rng.chance(this.ftProbability(a, quality, mods)))));
    const side = this.attackDir(a.team);
    const basket = this.basket(a.team, this.tmp3);
    a.stats.fta++;
    this.holder = null;
    audio.court('shoot', a.pos);
    this.touch(a);
    this.ball.mode = 'shot';
    this.ball.shot = { side, willMake, mustMiss: !willMake, shooterTeam: a.team, shooterIndex: a.slot, value: 1, releasedAt: this.time, scored: false, touchedRim: false, ft: true };
    const target = this.tmp2.set(basket.x, RIM_H + 0.02, 0);
    if (willMake) {
      target.x += this.rng.float(-0.04, 0.04);
      target.z += this.rng.float(-0.04, 0.04);
    } else {
      // Short or long off the iron, now and then off the side.
      const kind = this.rng.next();
      const miss = kind < 0.75 ? 0.24 : 0.32;
      const angle = kind < 0.4 ? Math.PI : kind < 0.75 ? 0 : this.rng.chance(0.5) ? Math.PI / 2 : -Math.PI / 2;
      target.x += Math.cos(angle) * miss * -side;
      target.z += Math.sin(angle) * miss;
    }
    this.ball.launchTo(target, 1.0);
    this.ball.spin.set(0, 0, 0);
    if (this.isCtl(a) && !this.autopilot) {
      const label = green ? 'GREEN' : quality > 0.65 ? 'GOOD' : quality > 0.4 ? 'SLIGHTLY OFF' : 'WAY OFF';
      this.shotFeedback = { text: label, at: this.time, color: green ? '#38ff7a' : quality > 0.65 ? '#ffe066' : '#ff6b6b' };
      if (green) this.events.push({ type: 'green', team: 0, text: 'GREEN RELEASE' });
    }
    if (!ft) return;
    if (ft.index >= ft.total - 1) {
      // The last one: the lane opens as it leaves his hand and a miss is a live rebound (the clock
      // starts when someone touches it).
      this.ft = null;
      this.phase = 'live';
      this.clockHeld = true;
      this.pickControlled();
    } else {
      ft.stage = 'flight';
      ft.t = 0;
    }
  }

  /** A free throw that isn't the last one has dropped (or not): the ball comes back to the shooter. */
  private freeThrowResult(made: boolean) {
    const ft = this.ft!;
    if (made) ft.made++;
    else this.events.push({ type: 'miss', team: ft.team, text: '' });
    ft.index++;
    ft.stage = 'walk';
    ft.t = 0;
    // The official gets it back out to the shooter.
    const sh = ft.shooter;
    this.ball.launchTo(this.tmp2.set(sh.pos.x, 1.15, sh.pos.z), 0.95);
  }

  /** Bonus: from this many team fouls in a period, every foul is two free throws. */
  get bonusAt(): number {
    const q = this.opts.quarterLength;
    return q <= 60 ? 2 : q <= 180 ? 3 : 5;
  }

  /** Whistle: a reach-in on the ball handler. In the bonus he goes to the line; otherwise side out. */
  private callFoul(d: Athlete, h: Athlete) {
    audio.court('slap', h.pos, 1);
    audio.court('bump', h.pos, 0.7);
    audio.court('whistle', undefined, 1, 0.24);
    d.stats.pf++;
    this.teamFouls[d.team]++;
    const bonus = this.teamFouls[d.team] >= this.bonusAt;
    this.events.push({ type: 'foul', team: d.team, text: `REACH-IN · ${d.def.last.toUpperCase()} · ${bonus ? '2 SHOTS' : `TEAM FOUL ${this.teamFouls[d.team]}`}`, athlete: d });
    d.reachHeat = 0;
    h.move = null;
    h.char.setState('idle');
    if (bonus) {
      this.startFreeThrows(h, 2);
      return;
    }
    // Side out to the team that was fouled; the shot clock goes back up to 14 if it was lower.
    const sc = this.shotClock;
    this.prepareInbound(h.team, h.pos.x, h.pos.z, 'foul', 1.3);
    this.shotClock = Math.max(14, Math.ceil(sc));
  }

  /** A defender knocks the ball away from the handler: loose ball, last touched by the defense. */
  private pokeLoose(d: Athlete, h: Athlete) {
    audio.court('slap', h.pos, 1);
    this.holder = null;
    h.move = null;
    h.char.setState('idle');
    const away = this.tmp.set(h.pos.x - d.pos.x, 0, h.pos.z - d.pos.z).normalize();
    const lateral = this.rng.float(-1, 1);
    this.ball.pos.set(h.pos.x + away.x * 0.4, 0.9, h.pos.z + away.z * 0.4);
    this.ball.vel.set(away.x * 3.2 - away.z * lateral * 2, 1.6, away.z * 3.2 + away.x * lateral * 2);
    this.ball.mode = 'loose';
    this.ball.shot = null;
    this.ball.pass = null;
    this.defenseTouch(d);
    this.events.push({ type: 'tip', team: d.team, text: `${d.def.last.toUpperCase()} POKES IT LOOSE` });
    this.fans(d.team, 0.5);
  }

  private shotClockViolation() {
    const h = this.holder!;
    h.stats.to++;
    this.streakPlay(h, 'turnover');
    audio.shotClock();
    this.events.push({ type: 'shotclock', team: h.team, text: 'SHOT CLOCK VIOLATION' });
    const other: 0 | 1 = h.team === 0 ? 1 : 0;
    this.prepareInbound(other, h.pos.x, h.pos.z, 'violation', 1.2);
  }

  // ---------------------------------------------------------------------------
  // Movement & animation

  private moveAthlete(a: Athlete, dt: number) {
    const act = a.action.type;
    if (act === 'dunk' && a.action.dunk && a.dunkFrame) {
      // The dunk drives the body exactly (path, height, facing).
      const f = evalDunk(a.action.dunk, a.action.t, a.dunkFrame);
      a.vel.set((f.root.x - a.pos.x) / Math.max(dt, 1e-4), 0, (f.root.z - a.pos.z) / Math.max(dt, 1e-4));
      a.pos.set(f.root.x, 0, f.root.z);
      a.facing = a.yaw = f.yaw;
      return;
    }
    if (a.oop) {
      // Alley-oop run-up: on rails to the takeoff spot, on time.
      if (this.oopRun(a, dt)) {
        a.pos.addScaledVector(a.vel, dt);
        this.clampInside(a);
        a.pos.y = 0;
        return;
      }
      if (a.action.type === 'dunk') {
        this.moveAthlete(a, dt);
        return;
      }
    }
    if (act === 'block' && a.action.block) {
      // A block carries him on through the air the way he went up, dying away to the landing.
      const bp = a.action.block;
      a.vel.copy(bp.carry);
      a.pos.addScaledVector(bp.carry, dt);
      bp.carry.multiplyScalar(Math.exp(-(bp.kind === 'lunge' ? 1.7 : 2.4) * dt));
      this.clampInside(a);
      a.pos.y = 0;
      if (bp.kind !== 'side') a.facing = this.blockFacing(a, bp);
      return;
    }
    const userDriven = this.isUserDriven(a);
    const frozen = act === 'shoot' || act === 'fake' || act === 'block' || act === 'steal' || act === 'pass' || this.dribbleDead(a);
    const ib = this.inbound;
    if (ib && this.phase !== 'live' && a === ib.inbounder && this.holder === a) {
      // Throw-in: planted on the spot, facing the floor (or wherever the user aims).
      a.vel.set(0, 0, 0);
      a.pos.copy(ib.spot);
      if (!((this.userOf(a)?.moveMag ?? 0) > 0.2) && act !== 'pass') {
        a.facing = Math.atan2(ib.receiver.pos.x - a.pos.x, ib.receiver.pos.z - a.pos.z);
      }
      return;
    }
    const inMove = this.stepMove(a, dt);
    if (a.screen?.phase === 'set') {
      a.vel.set(0, 0, 0);
    } else if (!inMove && !userDriven && !frozen && act !== 'layup' && act !== 'dunk') {
      // An AI ball handler with frontcourt status never heads back over half court.
      if (this.holder === a && this.frontcourt && this.phase === 'live') {
        const dirA = this.attackDir(a.team);
        if (dirA * a.target.x < 1.0) a.target.x = dirA * 1.0;
      }
      // Steer toward target.
      const dx = a.target.x - a.pos.x;
      const dz = a.target.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      const speed = this.maxSpeed(a) * (this.phase === 'live' ? 1 : 0.85);
      const arrive = clamp(d / 1.2, 0, 1);
      const desired = this.tmp.set(d > 0.05 ? (dx / d) * speed * arrive : 0, 0, d > 0.05 ? (dz / d) * speed * arrive : 0);
      a.vel.lerp(desired, Math.min(1, dt * 9));
      const vel2 = a.vel.lengthSq();
      const defending = a.team !== this.possession;
      const ballRef = this.holder ? this.holder.pos : ib && this.phase !== 'live' ? ib.spot : this.ball.pos;
      if (defending && d < 5 && vel2 < 27) {
        // Defenders backpedal and shuffle facing the ball rather than turning their backs.
        a.facing = Math.atan2(ballRef.x - a.pos.x, ballRef.z - a.pos.z);
      } else if (d > 0.3 && vel2 > 0.2) a.facing = Math.atan2(a.vel.x, a.vel.z);
      else if (this.holder === a) {
        const b = this.basket(a.team, this.tmp2);
        a.facing = Math.atan2(b.x - a.pos.x, b.z - a.pos.z);
      } else a.facing = Math.atan2(ballRef.x - a.pos.x, ballRef.z - a.pos.z);
    } else if (frozen) {
      // A fadeaway keeps drifting back through the shot; everything else stops dead.
      if (act === 'shoot' && (a.action.fade || a.action.offBalance || a.action.turn || a.action.floater)) a.vel.multiplyScalar(1 - Math.min(1, dt * 1.8));
      else a.vel.multiplyScalar(1 - Math.min(1, dt * 12));
    } else if (act === 'layup' || act === 'dunk') {
      if (a.action.t > 0.55) a.vel.multiplyScalar(1 - Math.min(1, dt * 6));
    }
    if (this.holder === a || userDriven) this.applyBoundary(a, dt, userDriven);
    a.pos.addScaledVector(a.vel, dt);
    this.clampInside(a);
    a.pos.x = clamp(a.pos.x, -HALF_L - APRON, HALF_L + APRON);
    a.pos.z = clamp(a.pos.z, -HALF_W - APRON, HALF_W + APRON);
    a.pos.y = 0;
  }

  /**
   * 2K-style soft boundary for the ball handler and the user's player: the
   * outward part of their velocity fades as they near the line and stops just
   * inside it. Only a sustained, hard push straight at the line breaks through.
   */
  private applyBoundary(a: Athlete, dt: number, user: boolean) {
    if (!user && this.holder === a && this.frontcourt && this.phase === 'live') {
      const dirA = this.attackDir(a.team);
      const p = dirA * a.pos.x;
      const vBack = -dirA * a.vel.x;
      if (p < 1.2 && vBack > 0) a.vel.x = -dirA * vBack * clamp((p - 0.2) / 1.0, 0, 1);
    }
    const edgeX = HALF_L - Math.abs(a.pos.x);
    const edgeZ = HALF_W - Math.abs(a.pos.z);
    const minEdge = Math.min(edgeX, edgeZ);
    // A player already outside (an inbounder stepping back in) is not trapped by the wall.
    if (minEdge < 0 && this.holder !== a) a.breakout = true;
    // Only sprinting hard, straight at the line, wears the wall down.
    let pushing = false;
    const us = user ? this.userOf(a) : null;
    if (us && a.sprint && us.moveMag > 0.85) {
      const d = us.moveDir;
      if (edgeX < 0.5 && d.x * Math.sign(a.pos.x) > 0.75) pushing = true;
      if (edgeZ < 0.5 && d.z * Math.sign(a.pos.z) > 0.75) pushing = true;
    }
    a.oobPush = pushing ? a.oobPush + dt : Math.max(0, a.oobPush - dt * 3);
    if (a.oobPush > 0.35) a.breakout = true;
    if (a.breakout && !pushing && minEdge > 0.6) a.breakout = false;
    if (a.breakout) return;
    for (const axis of ['x', 'z'] as const) {
      const limit = axis === 'x' ? HALF_L : HALF_W;
      const p = a.pos[axis];
      const n = p >= 0 ? 1 : -1;
      const edge = limit - Math.abs(p);
      const vOut = a.vel[axis] * n;
      if (edge < BOUNDARY_BAND && vOut > 0) a.vel[axis] = n * vOut * clamp((edge - EDGE) / (BOUNDARY_BAND - EDGE), 0, 1);
    }
  }

  /** Hard stop just inside the lines for walled players (also undoes collision pushes). */
  private clampInside(a: Athlete) {
    const walled = (this.holder === a && this.phase === 'live') || (this.isUserDriven(a) && this.phase === 'live');
    if (!walled || a.breakout) return;
    a.pos.x = clamp(a.pos.x, -(HALF_L - EDGE), HALF_L - EDGE);
    a.pos.z = clamp(a.pos.z, -(HALF_W - EDGE), HALF_W - EDGE);
  }

  /**
   * Over-and-back and the 8-second rule. The offense gets frontcourt status
   * once the ball handler is past the half-court line; after that, the ball
   * going back to its backcourt under its own control is a violation. A shot
   * or a defensive touch ends team control and resets both rules.
   */
  private backcourtRules(dt: number) {
    const team = this.possession;
    const dir = this.attackDir(team);
    const h = this.holder;
    const controlled = (h && h.team === team) || (this.ball.mode === 'pass' && this.ball.pass?.fromTeam === team);
    if (!controlled) return;
    if (h && h.team === team) {
      const p = dir * h.pos.x;
      if (!this.frontcourt && p > 0.05) this.frontcourt = true;
      else if (this.frontcourt && p < -0.05) {
        this.violation(h, 'BACKCOURT VIOLATION');
        return;
      }
    }
    if (!this.frontcourt) {
      this.backcourtTime += dt;
      if (this.backcourtTime > 8 && h && h.team === team) this.violation(h, '8-SECOND VIOLATION');
    }
  }

  private violation(h: Athlete, text: string) {
    audio.court('whistle');
    h.stats.to++;
    this.streakPlay(h, 'turnover');
    this.events.push({ type: 'turnover', team: h.team, text });
    const other: 0 | 1 = h.team === 0 ? 1 : 0;
    this.prepareInbound(other, h.pos.x, h.pos.z, 'violation', 1.3);
  }

  // ---------------------------------------------------------------------------
  // Pick and roll

  /**
   * The ball handler calls for a ball screen on their defender: from `who` when the handler picked
   * the screener, otherwise from the best nearby big.
   */
  callScreen(handler: Athlete, who: Athlete | null = null) {
    if (this.phase !== 'live' || this.holder !== handler) return;
    const pending = this.teammates(handler).filter((m) => m.screen && m.screen.phase !== 'read' && !m.screen.manual);
    // Picking someone else calls off a screen that is already coming; otherwise one at a time.
    if (pending.length && (!who || pending.includes(who))) return;
    const def = this.defenderOf(handler);
    if (!def) return;
    const cands = this.teammates(handler).filter((m) => !this.userOf(m) || this.autopilot === 'ai');
    if (!cands.length) return;
    const bigness = (m: Athlete) => (m.def.pos === 'C' ? 3 : m.def.pos === 'PF' ? 2 : 0) - hdist(m.pos, handler.pos) * 0.3;
    const screener = who && cands.includes(who) ? who : cands.sort((x, y) => bigness(y) - bigness(x))[0];
    for (const m of pending) if (m !== screener) this.releaseScreen(m);
    // Set it on the defender's hip, on the side toward the middle of the floor.
    const toMid = handler.pos.z > 0 ? -1 : 1;
    const spot = new THREE.Vector3(def.pos.x, 0, def.pos.z + toMid * 0.75);
    spot.x = clamp(spot.x, -HALF_L + 1, HALF_L - 1);
    spot.z = clamp(spot.z, -HALF_W + 1, HALF_W - 1);
    screener.screen = { phase: 'going', for: handler, spot, until: this.time + 3.5, used: false, read: null, manual: false };
    screener.cutting = false;
    if (this.userOf(handler)) this.events.push({ type: 'tip', team: handler.team, text: `${screener.def.last.toUpperCase()} COMING TO SET THE PICK` });
  }

  /** Plant a screen where the player stands. */
  setScreen(a: Athlete, forWho: Athlete | null, manual: boolean) {
    a.screen = { phase: 'set', for: forWho, spot: a.pos.clone(), until: this.time + (manual ? 4 : 2.2), used: false, read: null, manual };
    this.events.push({ type: 'call', kind: 'screen', team: a.team, text: '', athlete: a });
    a.vel.set(0, 0, 0);
    a.char.setState('screen');
  }

  private releaseScreen(a: Athlete) {
    a.screen = null;
    if (a.char.state === 'screen') a.char.setState('idle');
  }

  /** Someone ran into a set screen. */
  private screenContact(screener: Athlete, other: Athlete) {
    const sc = screener.screen!;
    if (other.team === screener.team || other.stunned > 0) return;
    // A defender chasing through it gets hung up on the screen.
    if (other.vel.length() > 0.8) {
      audio.court('bump', other.pos, Math.min(1, 0.35 + other.vel.length() * 0.13));
      other.stunned = 0.55;
      other.vel.multiplyScalar(0.2);
      sc.used = true;
    }
  }

  /** AI ball handler coming off a set screen: go around the screener's shoulder toward the rim. */
  private useScreen(h: Athlete, screener: Athlete) {
    const sc = screener.screen!;
    const dir = this.attackDir(h.team);
    // Around the far shoulder (chosen once: it must not flip as he goes by), then downhill.
    const side = (sc.side ??= (Math.sign(screener.pos.z - h.pos.z) || 1) as 1 | -1);
    h.target.set(screener.pos.x + dir * 1.4, 0, screener.pos.z + side * 1.1);
    h.sprint = true;
    h.decisionTimer = 0.3;
    // Past it (level with the screener and beyond): it has done its job.
    if (dir * (h.pos.x - screener.pos.x) > 0.3) sc.used = true;
    if (hdist(h.pos, screener.pos) < 1.7 && h.vel.length() > 1.5) {
      sc.used = true;
      // Off the screen: sometimes keep driving.
      if (!h.driving && this.rng.chance(0.45)) h.driving = true;
    }
  }

  /**
   * AI screener: get to the spot, hold the screen, then read it. Bigs who can
   * finish usually roll to the rim; shooters pop out for a jumper; otherwise
   * (or when the lane is already crowded) clear out to a spot.
   */
  private aiScreener(a: Athlete, dt: number) {
    const sc = a.screen!;
    const h = this.holder;
    if (!h || h.team !== a.team || sc.until < this.time - 6) {
      this.releaseScreen(a);
      return;
    }
    const dirA = this.attackDir(a.team);
    if (sc.phase === 'going') {
      const def = sc.for ? this.defenderOf(sc.for) : null;
      if (def && sc.for) {
        const toMid = sc.for.pos.z > 0 ? -1 : 1;
        sc.spot.set(def.pos.x - dirA * 0.15, 0, def.pos.z + toMid * 0.75);
      }
      a.target.copy(sc.spot);
      a.sprint = hdist(a.pos, sc.spot) > 3;
      if (hdist(a.pos, sc.spot) < 0.45 || this.time > sc.until) this.setScreen(a, sc.for, false);
      return;
    }
    if (sc.phase === 'set') {
      a.target.copy(a.pos);
      const passed = sc.for && hdist(sc.for.pos, a.pos) < 1.6 && sc.for.vel.length() > 1.5;
      if (passed) sc.used = true;
      if ((sc.used && (!sc.for || hdist(sc.for.pos, a.pos) > 1.8)) || this.time > sc.until) this.readScreen(a);
      return;
    }
    // Reading it: roll, pop or clear.
    const basket = this.basket(a.team, this.tmp3);
    if (sc.read === 'roll') {
      a.target.set(basket.x - dirA * 1.7, 0, clamp(a.pos.z * 0.3, -1.2, 1.2));
      a.sprint = true;
      a.cutting = true;
    } else if (sc.read === 'pop') {
      a.target.set(basket.x - dirA * 7.6, 0, clamp(a.pos.z, -4, 4));
      a.sprint = true;
    } else {
      this.spotWorld(a.team, a.slot, a.target);
      a.target.z = a.target.z > 0 ? Math.max(a.target.z, 4.5) : Math.min(a.target.z, -4.5);
    }
    if (hdist(a.pos, a.target) < 0.6 && this.time > sc.until) {
      a.cutting = false;
      a.posting = false;
      a.screen = null;
    }
    void dt;
  }

  private readScreen(a: Athlete) {
    const sc = a.screen!;
    a.char.setState('idle');
    const r = a.def.ratings;
    // Situational read: a hedge or a switch opens the roll; a crowded lane or a good shooter says pop.
    const def = this.defenderOf(a);
    const handler = sc.for;
    const hedged = !!def && !!handler && hdist(def.pos, handler.pos) < hdist(def.pos, a.pos);
    const basket = this.basket(a.team, this.tmp3);
    const crowded = this.opponents(a).filter((o) => Math.hypot(o.pos.x - basket.x, o.pos.z) < 3.2).length >= 2;
    let roll = (a.def.pos === 'C' || a.def.pos === 'PF' ? 0.55 : 0.25) + (r.inside - 70) / 200 + (hedged ? 0.25 : 0) - (crowded ? 0.3 : 0);
    let pop = (r.three >= 72 ? 0.45 : 0.12) + (crowded ? 0.2 : 0);
    roll = Math.max(0.05, roll);
    pop = Math.max(0.05, pop);
    const x = this.rng.next() * (roll + pop + 0.25);
    sc.read = x < roll ? 'roll' : x < roll + pop ? 'pop' : 'clear';
    sc.phase = 'read';
    sc.until = this.time + 2.8;
    // The defense sometimes switches the screen.
    if (sc.used && def && handler) {
      const hDef = this.defenderOf(handler);
      if (hDef && hDef !== def && this.rng.chance(0.35)) {
        this.switches.set(hDef, a);
        this.switches.set(def, handler);
      }
    }
    if (this.userOf(handler)) this.events.push({ type: 'tip', team: a.team, text: `${a.def.last.toUpperCase()} ${sc.read === 'roll' ? 'ROLLS TO THE RIM' : sc.read === 'pop' ? 'POPS OUT' : 'CLEARS OUT'}` });
  }

  private holderOutOfBounds(h: Athlete) {
    audio.court('whistle');
    h.stats.to++;
    this.streakPlay(h, 'turnover');
    this.events.push({ type: 'oob', team: h.team, text: `${h.def.last.toUpperCase()} STEPS OUT` });
    const other: 0 | 1 = h.team === 0 ? 1 : 0;
    this.prepareInbound(other, h.pos.x, h.pos.z, 'oob', 1.3);
  }

  private separate() {
    const list = this.athletes.filter((a) => a.onCourt);
    const minD = PLAYER_RADIUS * 1.7;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < minD && d > 1e-4) {
          const nx = dx / d;
          const nz = dz / d;
          // A planted screener, a player in the air on a dunk, or a ball handler on his pivot foot (dribble
          // picked up) does not move; whoever runs into them takes all of it.
          // (Nor a shooter in the air whom a blocker flies into: the blocker gives way.)
          const shotAt = (x: Athlete, y: Athlete) => (x.action.type === 'shoot' || x.action.type === 'layup') && y.action.type === 'block';
          const aSet = a.screen?.phase === 'set' || a.action.type === 'dunk' || this.dribbleDead(a) || shotAt(a, b);
          const bSet = b.screen?.phase === 'set' || b.action.type === 'dunk' || this.dribbleDead(b) || shotAt(b, a);
          const wa = aSet && !bSet ? 0 : bSet && !aSet ? 1 : 0.5;
          const push = minD - d;
          // Bodies meeting with some speed between them.
          const closing = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
          if (closing > 4.8) audio.court('bump', a.pos, Math.min(0.8, closing * 0.11));
          a.pos.x -= nx * push * wa;
          a.pos.z -= nz * push * wa;
          b.pos.x += nx * push * (1 - wa);
          b.pos.z += nz * push * (1 - wa);
          if (aSet !== bSet && (a.screen?.phase === 'set' || b.screen?.phase === 'set')) this.screenContact(aSet ? a : b, aSet ? b : a);
        }
      }
    }
  }

  private animate(a: Athlete, dt: number) {
    const c = a.char;
    const speed = a.vel.length();
    const speed01 = clamp(speed / SPRINT_SPEED, 0, 1);
    const act = a.action.type;
    const live = this.phase === 'live';
    if (act === 'none') {
      if (this.phase === 'end') {
        // keep celebrate/dejected
      } else if (a.screen?.phase === 'set') c.setState('screen');
      else if (this.holder === a) c.setState(live && this.pickedUp !== a && this.gathered !== a ? 'dribble' : 'idleBall');
      else if (a.team !== this.possession && (live || this.phase === 'inbound') && speed < 2.6 && hdist(a.pos, this.holder ? this.holder.pos : this.ball.pos) < 4) c.setState('defense');
      else if (speed > 0.6) c.setState('run');
      else c.setState('idle');
    }
    // Ball hand and dribble-move body shaping.
    const m = this.holder === a ? a.move : null;
    c.handedness = a.ballHand;
    c.switchFrom = null;
    c.lean = 0;
    c.twist = 0;
    c.crouch = 0;
    let spinOffset = 0;
    if (m) {
      const u = clamp(m.t / m.dur, 0, 1);
      const arc = Math.sin(Math.PI * u);
      if (m.from !== m.to) {
        c.switchFrom = m.from;
        c.handedness = m.from;
        c.switchMix = u;
      }
      if (m.kind === 'cross') {
        c.lean = (m.auto ? 0.06 : 0.24) * m.to * arc;
        c.crouch = -0.05 * arc;
      } else if (m.kind === 'legs') {
        c.crouch = -0.11 * arc;
        c.lean = 0.1 * m.to * arc;
      } else if (m.kind === 'behind') {
        c.twist = 0.45 * m.from * arc;
        c.lean = 0.12 * m.to * arc;
      } else if (m.kind === 'spin') {
        spinOffset = m.spin * Math.PI * 2 * u * u * (3 - 2 * u);
        c.crouch = -0.06 * arc;
      } else if (m.kind === 'hesi') {
        c.crouch = u < 0.42 ? 0.04 : -0.08 * Math.sin((Math.PI * (u - 0.42)) / 0.58);
      } else {
        c.crouch = -0.08 * arc;
      }
    }
    // Backpedal: run the stride cycle in reverse when moving against the facing.
    const fwd = a.vel.x * Math.sin(a.yaw) + a.vel.z * Math.cos(a.yaw);
    c.strideDir = speed > 0.6 && fwd < -0.35 * speed ? -1 : 1;
    c.root.position.set(a.pos.x, 0, a.pos.z);
    // (Where the ball is now, for a dribble to pick up from.)
    // Eyes on the play: the ball (or, with it in his hands, up the floor at eye level), and now and
    // then a glance at the basket in play.
    if (this.phase === 'live' || this.phase === 'inbound') {
      const bk = this.basket(this.possession, c.lookAltPt);
      bk.y = 1.7;
      if (this.holder === a) {
        c.lookAt = c.lookPt.copy(bk);
        c.lookAlt = null;
      } else {
        c.lookAt = c.lookPt.copy(this.ball.pos);
        c.lookAlt = c.lookAltPt;
      }
    } else c.lookAt = c.lookAlt = null;
    c.ballAtValid = this.holder === a;
    if (c.ballAtValid) c.ballAt.copy(this.ball.pos);
    if (act === 'dunk' && a.action.dunk && a.dunkFrame) {
      const f = a.dunkFrame;
      Object.assign(c.dk, f.body);
      c.dkHands = f.hands;
      c.hold = null;
      c.root.rotation.y = f.yaw;
      c.dribbling = false;
      c.update(dt, 0);
      return;
    }
    // A ball coming to him: turn to it, bend down for a low one, and get the hands out to it.
    c.stoop = 0;
    const recv = this.holder !== a && this.receiveTarget(a, c.holdBall);
    let diff = a.facing - a.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    // A turnaround spins round to the rim through the rise (slower than a normal turn), then squares up.
    const turning = (act === 'shoot' && a.action.turn && a.action.t < 0.45) || (act === 'block' && a.action.block?.kind === 'turn');
    // (No faster than a body pivots, and with the ball in his hands no faster than it can be carried
    // round: nobody snaps round in a frame, and the ball never whips across.)
    const turnCap = dt * (this.holder === a ? 10 : 16);
    a.yaw += turning ? clamp(diff, -dt * 9.5, dt * 9.5) : clamp(diff * Math.min(1, dt * 12), -turnCap, turnCap);
    c.root.rotation.y = a.yaw + spinOffset;
    // Where he is turning to: his eyes get there before his body does.
    c.headingGoal = a.facing + spinOffset;
    // In a block, where the shooter is from the way his body faces: his eyes stay on him.
    const blk = act === 'block' ? a.action.block : null;
    c.blockAim = blk?.target ? Math.atan2(Math.sin(Math.atan2(blk.target.pos.x - a.pos.x, blk.target.pos.z - a.pos.z) - c.root.rotation.y), Math.cos(Math.atan2(blk.target.pos.x - a.pos.x, blk.target.pos.z - a.pos.z) - c.root.rotation.y)) : 0;
    // A live dribble with no hand switch in progress: the hand drives the ball physically.
    c.dribbling = this.holder === a && live && act === 'none' && this.gathered !== a && !(m && m.from !== m.to);
    // Ball held in both hands: put it where it belongs for the pose; the palms go onto it.
    const grip = this.holder === a ? this.holdPoint(a, c.holdBall) : null;
    if (grip !== null) {
      // The palms go where the ball will be: eased in from where it was, and clear of every body.
      this.smoothBall(a, c.holdBall, dt);
      this.clearBall(c.holdBall, null, a);
    }
    c.hold = grip !== null ? { ball: c.holdBall, shoot: grip } : recv ? { ball: c.holdBall, shoot: 0, reach: true } : null;
    c.update(dt, speed01);
  }

  /**
   * Hands out for a ball on its way to him (a pass, or a loose ball he is on): turns him to it, bends
   * him down for a low one, and puts in `out` where the hands go: on the ball once it is in reach,
   * else as far toward it as they get. False when he isn't about to receive it.
   */
  private receiveTarget(a: Athlete, out: THREE.Vector3): boolean {
    const b = this.ball;
    if (this.holder || !a.onCourt) return false;
    const act = a.action.type;
    if (act !== 'none' && act !== 'catch' && act !== 'block' && act !== 'steal') return false;
    if (b.mode === 'pass' && b.pass) {
      const receiver = this.athletes[this.athleteIndex(b.pass.fromTeam as 0 | 1, b.pass.toIndex)];
      if (a.oop) return false;
      if (receiver !== a && hdist(a.pos, b.pos) > 1.4) return false;
    } else if (b.mode === 'loose' && this.phase === 'live') {
      if (hdist(a.pos, b.pos) > 1.9) return false;
    } else return false;
    const h = a.def.height;
    // Close to a low ball he bends for it before it is in reach of his standing hands (else one
    // lying still at his feet would never be within reach to start bending for).
    const near = hdist(a.pos, b.pos) < 1.7;
    const c = catchCentre(a.pos, a.yaw, h, a.char.airHeight, near ? Math.max(a.char.stoopNow, stoopFor(h, b.pos.y)) : a.char.stoopNow, this.tmpR);
    const R = catchRadius(h);
    const dx = b.pos.x - c.x;
    const dy = b.pos.y - c.y;
    const dz = b.pos.z - c.z;
    const dist = Math.max(1e-3, Math.hypot(dx, dy, dz));
    const closing = -(b.vel.x * dx + b.vel.y * dy + b.vel.z * dz) / dist;
    const tIn = closing > 0.5 ? (dist - R) / closing : dist < R + 0.6 ? 0 : 9;
    if (tIn > 0.32) return false;
    // Square up to it.
    a.facing = Math.atan2(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
    if (near) a.char.stoop = stoopFor(h, b.pos.y);
    // Not until it is in front of him (he is still turning).
    if (dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw) < 0) return false;
    // Hands ready out in front toward it first, reaching out to it in the last instant: toward where
    // it will be when it gets there (the hands go to meet it, not chase it round as it comes in).
    // (Out to where they take it: see meetHands.)
    const ext = clamp(1 - (tIn - 0.06) / 0.22, 0, 1);
    const t = Math.min(tIn, 0.32);
    const ex = b.pos.x + b.vel.x * t - c.x;
    const ey = b.pos.y + b.vel.y * t + 0.5 * GRAVITY * t * t - c.y;
    const ez = b.pos.z + b.vel.z * t - c.z;
    const k = Math.min(1, (R * (0.6 + (MEET - 0.6) * ext)) / Math.max(1e-3, Math.hypot(ex, ey, ez)));
    out.set(c.x + ex * k, c.y + ey * k, c.z + ez * k);
    return true;
  }

  /** The ball is in his hands' reach (see inCatchReach), and he is free to take it. */
  private canCatch(a: Athlete, slack: number): boolean {
    const act = a.action.type;
    if (act !== 'none' && act !== 'catch' && act !== 'block' && act !== 'steal') return false;
    if (a.oop) return false;
    return inCatchReach(a.pos, a.yaw, a.def.height, a.char.airHeight, a.char.stoopNow, this.ball.pos, slack, this.ball.vel);
  }

  /**
   * Where the ball is when the holder has it in both hands (world, into `out`), scaled to his size,
   * and how much of a shooting grip it is (0 = palms on the sides, 1 = the ball hand under it).
   * Null when it is not a two-hand hold (dribbling, layups, dunks).
   */
  private holdPoint(a: Athlete, out: THREE.Vector3): number | null {
    const act = a.action.type;
    const H = a.def.height;
    const yaw = a.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const side = this.handSide(yaw, this.tmpC);
    const put = (fwd: number, lat: number, y: number) => out.set(a.pos.x + fx * fwd + side.x * lat, y, a.pos.z + fz * fwd + side.z * lat);
    if (act === 'fake') {
      // Pump fake: the ball snaps up toward the set point and comes back down.
      const u = clamp(a.action.t / 0.5, 0, 1);
      const up = Math.min(1, u / 0.32) * (1 - clamp((u - 0.45) / 0.5, 0, 1));
      put(0.4 - up * 0.16, a.ballHand * 0.05 * (1 - up), (0.56 + 0.38 * up) * H);
      return up;
    }
    if (act === 'shoot') {
      // Set point in front of the chest, rising to just over the forehead at the release. A fadeaway's
      // goes back over the head with the lean; off balance it goes with the torso's counter-lean.
      const u = a.action.t / Math.max(0.01, a.action.released ? a.action.releaseAt : SHOT_IDEAL);
      const rise = clamp((u - 0.25) / 0.75, 0, 1);
      const back = (a.action.fade ?? 0) * rise * 0.3;
      const lean = -(a.action.offBalance ?? 0) * rise * 0.2;
      put(0.38 - rise * 0.16 - back, a.ballHand * 0.08 + lean, (0.6 + 0.5 * rise) * H + a.char.airHeight - back * 0.25 - Math.abs(lean) * 0.2);
      return 1;
    }
    if (act === 'pass') {
      // Chest pass: from the chest, pushed out toward the target.
      const push = clamp(a.action.t / Math.max(0.01, a.action.releaseAt), 0, 1);
      put(0.4 + 0.2 * push, 0, 0.64 * H);
      return 0;
    }
    if (act === 'catch' && a.catchFrom) {
      // Just caught: from where the hands met it, pulled in to the chest.
      const u = clamp(a.action.t / Math.max(0.01, a.action.dur), 0, 1);
      const k = u * u * (3 - 2 * u);
      const cf = a.catchFrom;
      put(0.4, a.ballHand * 0.07, 0.56 * H);
      // Round the body, not through it: swing it round him (bearing) while easing it in, never
      // closer than his torso is wide while it is still off to the side or behind.
      const px = out.x - a.pos.x;
      const pz = out.z - a.pos.z;
      const a0 = Math.atan2(cf.x, cf.z);
      const a1 = Math.atan2(px, pz);
      const ang = a0 + wrapAngle(a1 - a0) * k;
      const r1 = Math.hypot(px, pz);
      const rClear = 0.11 * H + BALL_R + 0.04;
      const r = Math.max(lerp(Math.hypot(cf.x, cf.z), r1, k), Math.min(rClear, r1));
      out.set(a.pos.x + Math.sin(ang) * r, lerp(cf.y, out.y, k), a.pos.z + Math.cos(ang) * r);
      return 0;
    }
    if ((act === 'none' || act === 'catch') && (this.phase !== 'live' || this.pickedUp === a || this.gathered === a)) {
      // Holding it (throw-in, free throw, a picked-up dribble): triple threat, at the stomach on the ball side.
      put(0.4, a.ballHand * 0.07, 0.56 * H);
      return 0;
    }
    return null;
  }

  /**
   * No pops: when where the ball belongs jumps (the dribble picked up into both hands, the hold
   * going to a pass or a jumper's set point, a loose ball picked up), it is carried there from where
   * it was over a few frames instead. `p` (the ball's new place) is moved in place.
   */
  private smoothBall(a: Athlete, p: THREE.Vector3, dt: number, detect = true) {
    const off = this.ballOff;
    if (this.ballOffOf !== a) {
      this.ballOff0.set(0, 0, 0);
      this.ballOffOf = a;
    }
    if (!detect) {
      // (A dribble picks the ball up from where it was drawn, so there is nothing to ease out.)
      this.ballOff0.set(0, 0, 0);
      this.ballOff.set(0, 0, 0);
      return;
    }
    if (this.ballOffAt !== this.time) {
      this.ballOffT += dt;
      this.ballOffAt = this.time;
    }
    // The carry eases in and out (no lurch at the start, no snap at the end). It is kept in his own
    // frame, so it turns with him: a ball easing back into his hand never swings off him as he spins.
    const yaw = a.char.root.rotation.y;
    const u = Math.min(1, this.ballOffT / this.ballOffDur);
    off.copy(this.ballOff0).multiplyScalar(1 - u * u * (3 - 2 * u)).applyAxisAngle(_up, yaw);
    _bo.copy(p).add(off);
    const jump = _bo.distanceTo(this.ballPrev);
    // (Faster than a ball moves in anyone's hands; a far one is a reset, not a pop.)
    if (jump > Math.max(0.2, 13 * dt) && jump < 2.5) {
      off.subVectors(this.ballPrev, p);
      this.ballOff0.copy(off).applyAxisAngle(_up, -yaw);
      this.ballOffT = 0;
      this.ballOffDur = clamp(off.length() / 4, 0.1, 0.28);
    }
    p.add(off);
  }

  /**
   * Keep the ball out of every body near it (torso and legs, see Character.ballDepth). With `vel`
   * (a free ball) it comes off the body it ran into, losing most of its speed into him; without (a
   * pass, which goes round a defender pressed up on the passer rather than back off him) it just
   * slides round the body. With a `holder` (the ball is in his hands) it is anyone else pressed into
   * it who gives way. True if it had to be moved.
   */
  private clearBall(p: THREE.Vector3, vel: THREE.Vector3 | null, holder: Athlete | null = null): boolean {
    let moved = false;
    for (let pass = 0; pass < 2; pass++) {
      let any = false;
      for (const o of this.athletes) {
        if (!o.onCourt || Math.abs(o.pos.x - p.x) > 1.2 || Math.abs(o.pos.z - p.z) > 1.2) continue;
        if (holder && o !== holder) {
          // Someone pressed up on the man with the ball: the ball is in his hands, so it is the other
          // body that gives way (he can't stand where the ball is).
          if (o.char.ballDepth(_bs.copy(p), BALL_R, true, _bn, true) <= 0) continue;
          _bs.sub(p);
          o.pos.x -= _bs.x;
          o.pos.z -= _bs.z;
          o.char.root.position.set(o.pos.x, o.char.root.position.y, o.pos.z);
          continue;
        }
        if (o.char.ballDepth(p, BALL_R, true, _bn) <= 0) continue;
        any = moved = true;
        if (vel) {
          const vn = vel.dot(_bn);
          if (vn < 0) vel.addScaledVector(_bn, -1.35 * vn).multiplyScalar(0.85);
        }
      }
      if (!any) break;
    }
    return moved;
  }

  /**
   * Ball position while dribbling, including the path across the body during a hand switch. True if
   * the ball is in (or going on from) the dribbling hand, continuous with where it was.
   */
  private dribbleBall(a: Athlete, out: THREE.Vector3, dt: number, live: boolean): boolean {
    const c = a.char;
    const yaw = c.root.rotation.y;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const m = a.move;
    if (m && m.from !== m.to) {
      const u = clamp(m.t / m.dur, 0, 1);
      // From wherever the ball was as the move began (in his own frame, so it comes with him), down
      // to the floor and up into the other hand, under its palm.
      if (!m.ball0) {
        m.ball0 = c.root.worldToLocal(out.clone());
        m.vel0 = (this.ballLocOf === a ? this.ballVelL.clone() : new THREE.Vector3()).clampLength(0, 6);
      }
      // All in his own frame (x out to his right, z ahead), so the ball comes round with him.
      const S = this.tmpA.copy(m.ball0);
      const E = c.root.worldToLocal(c.handWorld(this.tmpB, m.to > 0 ? 'r' : 'l'));
      E.y -= BALL_R;
      // Where the ball hits the floor: in front (crossover), between the feet, or behind the body.
      const fo = m.kind === 'cross' ? 0.42 : m.kind === 'legs' ? 0.02 : m.kind === 'behind' ? -0.34 : -0.15;
      const path = (u: number, o: THREE.Vector3) => {
        const half = u < 0.5;
        const v = half ? u / 0.5 : (u - 0.5) / 0.5;
        const P = half ? S : E;
        const y = BALL_R + (P.y - BALL_R) * (half ? 1 - v * v : 1 - (1 - v) * (1 - v));
        if (m.kind === 'behind' || m.kind === 'spin') {
          // Round the body, never through it: out on the side of the hand it leaves, round the back,
          // and in on the side of the hand that takes it.
          const dir = m.from > 0 ? 1 : -1;
          const aF = Math.PI * dir;
          let aE = Math.atan2(E.x, E.z);
          if ((aE - aF) * dir < 0) aE += 2 * Math.PI * dir;
          const ang = half ? lerp(Math.atan2(S.x, S.z), aF, v) : lerp(aF, aE, v);
          const r0 = half ? Math.hypot(S.x, S.z) : Math.abs(fo);
          const r1 = half ? Math.abs(fo) : Math.hypot(E.x, E.z);
          // (Wider down by the floor, clear of the feet, which are spread through the move.)
          const r = Math.max(lerp(r0, r1, v), 0.38 + 0.14 * clamp(1 - (y - BALL_R) / 0.4, 0, 1));
          o.set(Math.sin(ang) * r, 0, Math.cos(ang) * r);
        } else if (half) o.set(lerp(S.x, 0, v), 0, lerp(S.z, fo, v));
        else o.set(lerp(0, E.x, v), 0, lerp(fo, E.z, v));
        o.y = y;
        return o;
      };
      path(u, out);
      if (u < 0.5 && m.vel0) {
        // On down to the floor from how it was moving as the move began (eased onto the move's own
        // path by the bounce).
        const T = m.dur * 0.5;
        const d = path(0.005, this.tmpC).sub(path(0, _pd)).divideScalar(0.01 * T);
        const v = u / 0.5;
        out.addScaledVector(d.subVectors(m.vel0, d).clampLength(0, 4), T * (v * v * v - 2 * v * v + v));
        out.y = Math.max(BALL_R, out.y);
      }
      c.root.localToWorld(out);
      if (live && m.t - dt < m.dur * 0.5 && m.t >= m.dur * 0.5) audio.court('bounce', a.pos, 0.85);
      return true;
    }
    if (c.dribbleWeight > 0) {
      // The hand pushes and receives the ball (character dribble physics, picked up from wherever the ball was).
      out.copy(c.dribbleBall);
      if (c.dribbleBounce && live) audio.court('bounce', a.pos, 0.75);
      return true;
    }
    const hp = c.handWorld(this.tmpA, a.ballHand > 0 ? 'r' : 'l');
    const ph = (c.dribblePhase / (Math.PI * 2)) % 1;
    const bounce = Math.sin(ph * Math.PI);
    const top = Math.max(0.7, hp.y - 0.05);
    const ahead = a.vel.length() > 0.5 ? 0.22 : 0.1;
    const px = hp.x + fx * ahead;
    const pz = hp.z + fz * ahead;
    // Keep the ball outside the hip on the dribbling side.
    const side = this.handSide(yaw, this.tmpB);
    const lat = (px - a.pos.x) * side.x + (pz - a.pos.z) * side.z;
    const need = a.ballHand * 0.24 - lat;
    const adj = a.ballHand > 0 ? Math.max(0, need) : Math.min(0, need);
    out.set(px + side.x * adj, top - (top - BALL_R) * bounce, pz + side.z * adj);
    if (ph < 0.52 && ph + (dt * 10.5) / (Math.PI * 2) >= 0.5 && live) audio.court('bounce', a.pos, 0.75);
    return false;
  }

  // ---------------------------------------------------------------------------
  // Ball

  private updateBall(dt: number, mods: ReturnType<Director['mods']> | null, live: boolean) {
    const b = this.ball;
    if (this.holder) {
      const a = this.holder;
      const act = a.action.type;
      if (act === 'dunk' && a.action.dunk && a.dunkFrame) {
        // (An alley-oop: from where it met his hands, settled into them over a few frames.)
        const from = this.tmpM.copy(b.pos);
        dunkBallPos(a.char, a.dunkFrame, a.action.dunk, b.pos, dt);
        const k = (this.time - a.lastCatch) / 0.1;
        if (a.action.oop && k < 1) b.pos.lerp(from, 1 - Math.max(0, k));
      } else if (a.char.hold) {
        // In both hands (pump fake, jumper, pass, triple threat, throw-in): the palms are on it.
        b.pos.copy(a.char.hold.ball);
      } else {
        if (act === 'shoot' || act === 'layup' || act === 'pass') {
          // In the hand (a layup's gather): sitting on the palm.
          a.char.palmBall(a.ballHand > 0 ? 'r' : 'l', BALL_R * 0.97, b.pos);
          this.smoothBall(a, b.pos, dt);
        } else this.smoothBall(a, b.pos, dt, !this.dribbleBall(a, b.pos, dt, live));
      }
      // Never through anyone: his own body or one pressed up against him.
      this.clearBall(b.pos, null, a);
      this.ballPrev.copy(b.pos);
      const loc = a.char.root.worldToLocal(this.tmpM.copy(b.pos));
      if (this.ballLocOf === a && dt > 0) this.ballVelL.subVectors(loc, this.ballLocPrev).divideScalar(dt);
      else this.ballVelL.set(0, 0, 0);
      this.ballLocPrev.copy(loc);
      this.ballLocOf = a;
      b.mode = this.phase === 'live' ? 'dribble' : 'held';
      b.vel.set(0, 0, 0);
      b.syncVisual();
      return;
    }
    b.step(dt, this.time);
    // A free ball (pass, shot, loose) that runs into someone comes off him.
    if (this.clearBall(b.pos, b.mode === 'pass' ? null : b.vel)) b.syncVisual();
    this.ballPrev.copy(b.pos);
    this.ballOffOf = null;
    this.ballLocOf = null;
    if (!live && this.phase !== 'end' && this.phase !== 'freethrow') return;
    // Catch / intercept / rebound.
    if (b.mode === 'pass' && b.pass) {
      const pass = b.pass;
      const receiver = this.athletes[this.athleteIndex(pass.fromTeam as 0 | 1, pass.toIndex)];
      const since = this.time - pass.launchedAt;
      // Alley-oop: it meets his hands in the air on the way up.
      const ra = receiver?.action;
      if (receiver && ra?.type === 'dunk' && ra.oop && ra.dunk && receiver.dunkFrame && ra.t < ra.dunk.tRel - 0.03 && b.pos.distanceTo(receiver.dunkFrame.ballPt) < 0.42) {
        this.catchOop(receiver, pass.oopQ ?? 0.7, pass.oopErr ?? 0);
        return;
      }
      for (const o of this.athletes) {
        if (!o.onCourt || o.team === pass.fromTeam || since < 0.08 || this.lockedOut(o.team)) continue;
        // Only a pass that comes through his hands' reach (a defender in the air for it has more).
        if (!this.canCatch(o, o.action.type === 'block' ? 0.15 : 0.05)) continue;
        const disruption = mods ? (o.team === 1 ? mods.oppSteal : mods.userSteal) : 1;
        const styleK = pass.style === 'bounce' ? 0.55 : pass.style === 'lob' ? 0.6 : 1;
        const rate = 0.55 * (o.def.ratings.steal / 80) * disruption * styleK * (o.action.type === 'steal' || o.action.type === 'block' ? 3 : 1);
        if (this.rng.chance(1 - Math.exp(-rate * 1.4 * dt))) {
          audio.court('slap', o.pos, 0.8);
          // Tipped, not caught: the pass is deflected and now belongs to nobody.
          b.vel.set(b.vel.x * -0.25 + this.rng.float(-2.5, 2.5), Math.abs(b.vel.y) * 0.4 + 1.2, b.vel.z * -0.25 + this.rng.float(-2.5, 2.5));
          b.mode = 'loose';
          b.pass = null;
          this.defenseTouch(o);
          this.events.push({ type: 'tip', team: o.team, text: `DEFLECTED BY ${o.def.last.toUpperCase()}` });
          return;
        }
        if (this.rng.chance(1 - Math.exp(-rate * dt))) {
          o.stats.stl++;
          if (this.lastPasser) this.lastPasser.stats.to++;
          this.streakPlay(o, 'steal');
          this.streakPlay(this.lastPasser, 'turnover');
          this.events.push({ type: 'steal', team: o.team, text: `${o.def.last.toUpperCase()} JUMPS THE LANE!`, athlete: o });
          this.catchBall(o);
          this.shotClock = 24;
          this.fans(o.team, 0.74);
          return;
        }
      }
      // (No steering: a pass flies its arc. The receiver moves to meet it and catches it where his
      // hands can get to it; the user's player gets a little extra reach.)
      if (receiver && since > 0.1 && this.canCatch(receiver, this.userOf(receiver) ? 0.2 : 0.06)) {
        this.catchBall(receiver);
        return;
      }
      // Any teammate can also catch a stray pass.
      for (const m of this.onCourt(pass.fromTeam as 0 | 1)) {
        if (m !== receiver && m.slot !== pass.fromIndex && since > 0.25 && this.canCatch(m, 0)) {
          this.catchBall(m);
          return;
        }
      }
      if (b.pos.y <= BALL_R + 0.02 && since > 1.2) {
        b.mode = 'loose';
        b.pass = null;
      }
    }
    if (b.mode === 'shot' && b.shot) {
      // Becomes loose once it has hit the rim/board and is falling outside the cylinder, or lands.
      const rx = b.shot.side * RIM_X;
      const d = Math.hypot(b.pos.x - rx, b.pos.z);
      const falling = b.vel.y < 0;
      if (!b.shot.scored && ((b.shot.touchedRim && falling && (d > RIM_R + 0.1 || b.pos.y < RIM_H - 0.2)) || b.pos.y < 1.2 || this.time - b.shot.releasedAt > 3.2)) {
        this.registerMiss();
        return;
      }
      if (b.shot.scored && b.pos.y < RIM_H - 0.55) {
        this.registerScore();
        return;
      }
    }
    // Between free throws the ball is dead: nobody goes after it.
    if (this.phase === 'freethrow') return;
    if (b.mode === 'loose') {
      // Out of bounds?
      if ((Math.abs(b.pos.x) > HALF_L + 0.2 || Math.abs(b.pos.z) > HALF_W + 0.2) && b.pos.y < 2.5 && this.phase === 'live') {
        this.outOfBounds();
        return;
      }
      // Grab: the ball has to come into his hands' reach (bent down for a low one, up in the air for a
      // high one); the user's player gets a little catch assist.
      const userList = this.opts.userControlled && !this.autopilot ? this.users.map((u) => u.athlete).filter((x): x is Athlete => !!x) : [];
      const isU = (x: Athlete) => userList.includes(x);
      // (A player still in the air or hanging on the rim after a dunk can't take it.)
      const list = this.athletes.filter((x) => x.onCourt && x.action.type !== 'dunk' && !this.lockedOut(x.team) && this.canCatch(x, isU(x) ? 0.22 : 0.05));
      // The user's player gets first claim when the ball is in reach; then nearest first.
      list.sort((x, y) => (isU(x) !== isU(y) ? (isU(x) ? -1 : 1) : hdist(x.pos, b.pos) - hdist(y.pos, b.pos)));
      for (const x of list) {
        let p = 0.55 * (x.def.ratings.reb / 80);
        if (isU(x)) p = Math.max(0.82, p);
        else {
          // The director's thumb is only on the bots; and a bot the user has sealed behind them rarely gets it.
          if (mods) p *= x.team === 1 ? mods.oppReb : 1 / mods.oppReb;
          if (userList.some((user) => user.team !== x.team && hdist(user.pos, b.pos) < hdist(x.pos, b.pos) && hdist(user.pos, x.pos) < 1.3)) p *= 0.45;
        }
        if (!(this.rng.chance(clamp(p, 0.05, 0.98)) || list.length === 1)) {
          if (hdist(x.pos, b.pos) < 0.55 && b.vel.length() > 1.5 && this.rng.chance(0.3)) {
            // Fumbled: it goes off their hands.
            audio.court('slap', x.pos, 0.6);
            b.vel.set(b.vel.x * 0.4 + this.rng.float(-2, 2), Math.max(0.8, b.vel.y), b.vel.z * 0.4 + this.rng.float(-2, 2));
            if (x.team !== this.possession) this.defenseTouch(x);
            else this.touch(x);
            break;
          }
          continue;
        }
        {
          const wasShot = this.lastShotMissedAt > this.time - 4;
          if (wasShot) {
            x.stats.reb++;
            this.streakPlay(x, 'rebound');
            this.events.push({ type: 'rebound', team: x.team, text: `${x.def.last.toUpperCase()} REBOUND`, athlete: x });
          }
          const offensive = x.team === this.possession;
          audio.court('catch', x.pos, Math.min(1, 0.55 + b.vel.length() * 0.05));
          this.meetHands(x);
          this.giveBall(x);
          this.shotClock = wasShot && offensive ? 14 : 24;
          x.char.setState('catch');
          x.action = { type: 'catch', t: 0, dur: 0.3, releaseAt: 0, released: true, quality: 0 };
          this.pickControlled();
          return;
        }
      }
    }
  }

  private lastShotMissedAt = -10;

  /**
   * A ball caught on its way in is taken where his hands met it, out in front: one that has come on
   * past that point within the frame is put back there (it never shows up in his hands short of
   * where they were, or flies through them first).
   */
  private meetHands(a: Athlete) {
    const b = this.ball;
    const c = catchCentre(a.pos, a.yaw, a.def.height, a.char.airHeight, a.char.stoopNow, _mh);
    const Rm = MEET * catchRadius(a.def.height);
    const ox = b.pos.x - c.x;
    const oy = b.pos.y - c.y;
    const oz = b.pos.z - c.z;
    const o2 = ox * ox + oy * oy + oz * oz;
    const v2 = b.vel.lengthSq();
    if (o2 >= Rm * Rm || v2 < 1) return;
    const ov = ox * b.vel.x + oy * b.vel.y + oz * b.vel.z;
    const s = Math.min(1.25 / 60, (ov + Math.sqrt(ov * ov - v2 * (o2 - Rm * Rm))) / v2);
    if (s <= 0) return;
    b.pos.addScaledVector(b.vel, -s);
    this.ballPrev.copy(b.pos);
    b.syncVisual();
  }

  private catchBall(m: Athlete) {
    const pass = this.ball.pass;
    if (pass && pass.fromTeam === m.team && !pass.oop) this.events.push({ type: 'call', kind: 'catch', team: m.team, text: '', athlete: m, from: this.lastPasser ?? undefined, inbound: !!this.inbound });
    audio.court('catch', m.pos, Math.min(1, 0.5 + this.ball.vel.length() * 0.04));
    this.meetHands(m);
    this.giveBall(m);
    m.action = { type: 'catch', t: 0, dur: 0.3, releaseAt: 0, released: true, quality: 0 };
    m.char.setState('catch');
    this.lastPassTime = this.time;
    this.pickControlled();
  }

  private registerMiss() {
    const s = this.ball.shot!;
    this.ball.mode = 'loose';
    this.ball.shot = null;
    if (s.ft && this.ft && this.phase === 'freethrow') {
      this.freeThrowResult(false);
      return;
    }
    this.lastShotMissedAt = this.time;
    this.events.push({ type: 'miss', team: s.shooterTeam as 0 | 1, text: '', air: !s.touchedRim && !s.dunk });
    const shooter = this.athletes[this.athleteIndex(s.shooterTeam as 0 | 1, s.shooterIndex)];
    if (shooter) this.streakShot(shooter, false, !!s.bad);
    if (s.zone) noteShot(this.shotBooks[s.shooterTeam as 0 | 1], s.zone, 0);
    if (this.clock <= 0) this.endPeriod();
  }

  private registerScore() {
    const s = this.ball.shot!;
    const team = s.shooterTeam as 0 | 1;
    const shooter = this.athletes[this.athleteIndex(team, s.shooterIndex)];
    this.scores[team] += s.value;
    if (s.ft) {
      if (shooter) {
        shooter.stats.pts += 1;
        shooter.stats.ftm++;
      }
      this.events.push({ type: 'score', team, text: `${shooter ? shooter.def.last.toUpperCase() : ''} HITS THE FREE THROW`, points: 1, athlete: shooter });
      this.fans(team, 0.45);
      this.ball.shot = null;
      this.ball.mode = 'loose';
      if (this.ft && this.phase === 'freethrow') {
        this.freeThrowResult(true);
        return;
      }
      // The last one: the other team takes it out.
      const other: 0 | 1 = team === 0 ? 1 : 0;
      this.prepareInbound(other, 0, this.rng.float(-1, 1), 'score', 1.0);
      return;
    }
    if (shooter) {
      shooter.stats.pts += s.value;
      shooter.stats.fgm++;
      if (s.value === 3) shooter.stats.tpm++;
      this.streakShot(shooter, true, false);
    }
    if (s.zone) noteShot(this.shotBooks[team], s.zone, s.value);
    // Assist if a pass led directly to the bucket.
    if (this.lastPasser && this.lastPasser.team === team && this.lastPasser !== shooter && s.releasedAt - this.lastPassTime < 2.5) {
      this.lastPasser.stats.ast++;
      this.streakPlay(this.lastPasser, 'assist');
      this.events.push({ type: 'assist', team, text: `${this.lastPasser.def.last.toUpperCase()} WITH THE DIME`, athlete: this.lastPasser });
    }
    const tag = s.oop ? 'ALLEY-OOP SLAM!' : s.dunk ? 'SLAMS IT HOME' : s.value === 3 ? 'FROM DOWNTOWN!' : s.touchedRim ? 'GETS THE ROLL' : 'SWISH';
    this.events.push({ type: 'score', team, text: `${shooter ? shooter.def.last.toUpperCase() : ''} ${tag}`, points: s.value, athlete: shooter });
    // A dunk or an alley-oop lifts the whole section, a three most of it; a plain basket is applause.
    this.fans(team, s.oop || s.dunk ? 1 : s.value === 3 ? 0.9 : 0.72);
    this.ball.shot = null;
    this.ball.mode = 'loose';
    if (this.clock <= 0) {
      this.endPeriod();
      return;
    }
    const other: 0 | 1 = team === 0 ? 1 : 0;
    this.prepareInbound(other, 0, this.ball.pos.z || this.rng.float(-1, 1), 'score', 1.0);
  }

  private outOfBounds() {
    audio.court('whistle');
    const last = this.ball.lastTouchTeam;
    const team: 0 | 1 = last === 0 ? 1 : 0;
    const off = this.lastToucher && this.lastToucher.team === last ? ` OFF ${this.lastToucher.def.last.toUpperCase()}` : '';
    this.events.push({ type: 'oob', team, text: `OUT${off} · ${this.opts.teams[team].abbr} BALL` });
    this.prepareInbound(team, this.ball.pos.x, this.ball.pos.z, 'oob', 1.2);
  }

  private processBallEvents(mods: ReturnType<Director['mods']> | null) {
    void mods;
    for (const e of this.ball.events) {
      ballSound(e, this.ball);
    }
    this.ball.events.length = 0;
  }

  /** Drain events for the HUD. */
  takeEvents(): MatchEvent[] {
    const e = this.events;
    for (const ev of e) this.counts[ev.type] = (this.counts[ev.type] ?? 0) + 1;
    this.events = [];
    return e;
  }

  get finished() {
    return this.phase === 'end' && this.phaseTimer <= 0;
  }
}

/** Time for a projectile at `speed` from `from` to meet a target at `pos` moving with `vel` (on the floor plane). */
export function interceptTime(from: THREE.Vector3, pos: THREE.Vector3, vel: THREE.Vector3, speed: number): number {
  const px = pos.x - from.x;
  const pz = pos.z - from.z;
  const a = vel.x * vel.x + vel.z * vel.z - speed * speed;
  const b = 2 * (vel.x * px + vel.z * pz);
  const c = px * px + pz * pz;
  const direct = Math.sqrt(c) / speed;
  if (Math.abs(a) < 1e-6) return b < 0 ? -c / b : direct;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return direct;
  const r1 = (-b - Math.sqrt(disc)) / (2 * a);
  const r2 = (-b + Math.sqrt(disc)) / (2 * a);
  const t = Math.min(...[r1, r2].filter((x) => x > 0));
  return Number.isFinite(t) ? t : direct;
}

export function hdist(a: THREE.Vector3, b: THREE.Vector3) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function formatClock(s: number) {
  const sec = Math.max(0, s);
  if (sec < 60) return sec.toFixed(1);
  const m = Math.floor(sec / 60);
  const r = Math.floor(sec % 60);
  return `${m}:${r.toString().padStart(2, '0')}`;
}
