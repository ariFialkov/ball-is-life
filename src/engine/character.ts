import * as THREE from 'three';
import { teamById, type Kit, type PlayerDef } from '../data/teams.ts';
import { buildBody, SKELETON_BONES, type BuiltBody, type SkeletonBone } from './body.ts';
import { getClip, type Clip } from './anim/clips.ts';
import { FIST, bodyArmhole, bodyRig, bodyTorso, bodyTypeFor, buildModelBody, buildModelHead, modelsReady, type ModelBody, type ModelHead } from './models/playerModels.ts';
import { J, TORSO_N, armholeDistance, bulkFor, jerseyProfile } from './bodyShape.ts';
import { BALL_R } from './constants.ts';
import { dribbleAt, dribbleTiming, type DribbleParams, type DribbleTiming } from './dribble.ts';
import { kitFontPromise } from './jersey.ts';

export type AnimState =
  | 'idle'
  | 'idleBall'
  | 'run'
  | 'dribble'
  | 'defense'
  | 'shoot'
  | 'fake'
  | 'layup'
  | 'dunk'
  | 'pass'
  | 'block'
  | 'steal'
  | 'celebrate'
  | 'dejected'
  | 'catch'
  | 'screen'
  | 'freestyle'
  | 'brace';

/**
 * Pose channels. `spine` and `head` are the authored bends; at apply time they
 * are distributed over the two-piece spine (spine + chest) and the neck so the
 * body curves instead of hinging. `chest`, `neck`, wrists and ankles add on top.
 */
type BoneName =
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'lShoulder'
  | 'lElbow'
  | 'lWrist'
  | 'rShoulder'
  | 'rElbow'
  | 'rWrist'
  | 'lHip'
  | 'lKnee'
  | 'lAnkle'
  | 'rHip'
  | 'rKnee'
  | 'rAnkle';
const LEG_BONES: BoneName[] = ['lHip', 'lKnee', 'lAnkle', 'rHip', 'rKnee', 'rAnkle'];
const BONES: BoneName[] = ['spine', 'chest', 'neck', 'head', 'lShoulder', 'lElbow', 'lWrist', 'rShoulder', 'rElbow', 'rWrist', 'lHip', 'lKnee', 'lAnkle', 'rHip', 'rKnee', 'rAnkle'];

interface Pose {
  bones: Record<BoneName, [number, number, number]>;
  /** vertical offset of the hips relative to standing height (negative = crouch) */
  hipsY: number;
  /** jump height added to the whole body */
  jump: number;
  /** pelvis yaw (rotates with the stride, the chest counter-rotates) */
  hipsYaw: number;
}

const emptyPose = (): Pose => ({
  bones: Object.fromEntries(BONES.map((b) => [b, [0, 0, 0]])) as unknown as Record<BoneName, [number, number, number]>,
  hipsY: 0,
  jump: 0,
  hipsYaw: 0,
});

/** In-air dunk moves for the 'freestyle' state. */
export type AirMove = 'none' | 'windmill' | 'legs' | 'behind' | 'spin' | 'reverse';

/**
 * Freestyle dunk state, set by the dunk contest every frame: the body's height, where the ball
 * is, which move is running and how far through it, and the gather/catch/slam phases.
 */
export interface FreestylePose {
  /** Jump height (m). */
  air: number;
  /** 0..1 gather step before the takeoff (sink and bring the ball up). */
  gather: number;
  /** 0..1 knees up (a dunker's lead knee). */
  tuck: number;
  /** 0..1 straddle for clearing a teammate. */
  hurdle: number;
  /** Which hand has the ball: +1 r side, -1 l side, 0 both hands; null = no ball (waiting on a lob). */
  hold: 1 | -1 | 0 | null;
  /** 0..1 arms up toward the rim. */
  reach: number;
  /** 0..1 both arms up for an incoming lob. */
  catchReach: number;
  move: AirMove;
  /** 0..1 progress through `move`. */
  mu: number;
  /** 0..1 the slam (arm hammers down, wrist snaps). */
  slam: number;
  /** IK target for the ball hand (world): the rim for the slam, the ball for a catch. */
  ikTarget: THREE.Vector3 | null;
  ikWeight: number;
}

/** In-game dunk body channels, set every frame by the match's dunk planner (see match/dunk.ts). */
export interface DunkBody {
  /** Jump height (m). */
  air: number;
  /** 0..1 the gather step (sink, ball to the chest). */
  gather: number;
  oneFoot: boolean;
  /** The lead side: the dunking hand, and on a one-foot takeoff the knee that drives up. */
  lead: 1 | -1;
  /** 0..1 lead knee drive (one foot). */
  knee: number;
  /** 0..1 both knees tucked (two feet). */
  tuck: number;
  /** 0..1 heels kicked back (power slams, the hang). */
  kick: number;
  /** 0..1 legs split, lead knee up and out (posterizer). */
  split: number;
  /** 0..1 back arched (cocking a tomahawk / hammer, reaching back on a reverse). */
  arch: number;
  /** 0..1 chest folding over the rim at the slam. */
  fold: number;
  /** 0..1 hanging on the rim (legs dangling), and the swing (-1..1). */
  hang: number;
  swing: number;
  /** 0..1 knees absorbing the landing. */
  land: number;
  /** Chest twist (hanging off one arm). */
  twist: number;
  /** The arm without a hand goal: its side (0 = none) and how high it is up for balance (0..1). */
  free: 1 | -1 | 0;
  freeUp: number;
  /** Head pitch: -1 eyes up at the rim, +1 down through the slam. */
  look: number;
  /** 0..1 how far up the arms without a hand goal are (up for the ball, relaxing after the release). */
  armsUp: number;
}

/** Where a hand goes (palm anchor, world), which way the palm faces, the wrist flex, and the IK weight. */
export interface HandGoal {
  target: THREE.Vector3;
  normal: THREE.Vector3;
  flex: number;
  w: number;
}

/** States in which the body is on its feet and moving, so it reacts to the forces on it. */
const GROUNDED_STATES = new Set<AnimState>(['idle', 'idleBall', 'run', 'dribble', 'defense', 'catch', 'screen', 'fake']);
/** States where the head keeps the eyes level and on the play, whatever the torso is doing. */
const GAZE_STATES = new Set<AnimState>(['idle', 'idleBall', 'run', 'dribble', 'defense', 'catch', 'screen']);
/**
 * How much of the whole-body lean into an acceleration tips the body from the ankles as one piece;
 * the rest bends the spine, so a hard start curves the back instead of tilting a plank.
 */
const PLANK = 0.55;
const _tq = new THREE.Quaternion();
// Feet: sole contact points in the ankle's frame (height-normalised: heel, the ball of the foot
// either side, the toe), and scratch for the grounding pass.
const SOLE: [number, number, number][] = [
  [0, -0.055, -0.045],
  [-0.028, -0.055, 0.07],
  [0.028, -0.055, 0.07],
  [0, -0.05, 0.115],
];
const _UP = new THREE.Vector3(0, 1, 0);
const _fH = new THREE.Vector3();
const _fA = new THREE.Vector3();
const _fT = new THREE.Vector3();
const _fU = new THREE.Vector3();
const _fP = new THREE.Vector3();
const _fq = new THREE.Quaternion();
const _fq2 = new THREE.Quaternion();
const _fqA = new THREE.Quaternion();
const _fqP = new THREE.Quaternion();
const _tq2 = new THREE.Quaternion();
const _tf = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _w2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _g1 = new THREE.Vector3();
const _gz = new THREE.Vector3();
const _gk = new THREE.Vector3();
const _gx = new THREE.Vector3();
const _gw = new THREE.Vector3();
const _gq = new THREE.Quaternion();
const _gq2 = new THREE.Quaternion();
const _gm = new THREE.Matrix4();
const _ik1 = new THREE.Vector3();
const _ik2 = new THREE.Vector3();
const _ik3 = new THREE.Vector3();
const _ik4 = new THREE.Vector3();
const _ik5 = new THREE.Vector3();
const _ik6 = new THREE.Vector3();
const _ik7 = new THREE.Vector3();
const _ik8 = new THREE.Vector3();
const _ik9 = new THREE.Vector3();
const _ikq = new THREE.Quaternion();
const _ikq2 = new THREE.Quaternion();
const _ikq3 = new THREE.Quaternion();
const _g2 = new THREE.Vector3();
const _g3 = new THREE.Vector3();
const _g4 = new THREE.Vector3();
const _g5 = new THREE.Vector3();
// Arm/torso clearance scratch.
const _qS = new THREE.Quaternion();
const _qE = new THREE.Quaternion();
const _qW = new THREE.Quaternion();
const _qT = new THREE.Quaternion();
const _eu = new THREE.Euler();
const _dn = new THREE.Vector3();
const _lh0 = new THREE.Vector3();
const _rh0 = new THREE.Vector3();
const _lh1 = new THREE.Vector3();
const _rh1 = new THREE.Vector3();
type ArmBone = 'lShoulder' | 'lElbow' | 'lWrist' | 'rShoulder' | 'rElbow' | 'rWrist';
/**
 * Fastest each arm joint turns (rad/s) in ordinary play, and how quickly it can change speed
 * (rad/s²): quick, but never a snap or a shake. (A stride's arm swing or a dribble's pump needs
 * about a fifth of that.)
 */
const ARM_RATE: [ArmBone, number, number][] = [
  ['lShoulder', 11, 260],
  ['rShoulder', 11, 260],
  ['lElbow', 14, 320],
  ['rElbow', 14, 320],
  ['lWrist', 14, 320],
  ['rWrist', 14, 320],
];
const _tv1 = new THREE.Vector3();
const _tv2 = new THREE.Vector3();
const _tv3 = new THREE.Vector3();
const _t3 = new THREE.Vector3();
/**
 * Move `p` (with velocity `v`) toward `target`: no faster than `V`, changing speed no faster than
 * `A`, braking so as to arrive rather than overshoot.
 */
function track3(p: THREE.Vector3, v: THREE.Vector3, target: THREE.Vector3, V: number, A: number, dt: number) {
  _t3.subVectors(target, p);
  const e = _t3.length();
  const sp = Math.min(V, Math.sqrt(2 * A * e), e / Math.max(1e-4, dt));
  _t3.multiplyScalar(e > 1e-9 ? sp / e : 0).sub(v);
  if (_t3.length() > A * dt) _t3.setLength(A * dt);
  v.add(_t3);
  p.addScaledVector(v, dt);
}
/** A rotation as a rotation vector (axis × angle, the short way round). */
function rotVec(out: THREE.Vector3, q: THREE.Quaternion): THREE.Vector3 {
  const w = Math.max(-1, Math.min(1, q.w));
  const sgn = w < 0 ? -1 : 1;
  const s = Math.sqrt(Math.max(0, 1 - w * w));
  if (s < 1e-8) return out.set(0, 0, 0);
  const ang = 2 * Math.acos(Math.abs(w));
  return out.set((q.x * sgn) / s, (q.y * sgn) / s, (q.z * sgn) / s).multiplyScalar(ang);
}
const _pH = new THREE.Vector3();
const _pP = new THREE.Vector3();
const _pO = new THREE.Vector3();
const _pX = new THREE.Vector3();
const _ax = new THREE.Vector3();
const _pE = new THREE.Vector3();
const _pW = new THREE.Vector3();
const _pA = new THREE.Vector3();
const _pT = new THREE.Vector3();
const _tv = new THREE.Vector3();
const _q2 = new THREE.Quaternion();
const _qO = new THREE.Quaternion();
/**
 * The same (XYZ) rotation written as the Euler triple nearest `ref`: (x, y, z) and (x+π, π−y, z+π)
 * are one rotation, and each angle can move by whole turns. Blending angle by angle from `ref` then
 * takes the short way round instead of whirling the arm through a flip.
 */
function nearEuler(x: number, y: number, z: number, ref: [number, number, number]): [number, number, number] {
  const near = (a: number, r: number) => r + wrapPi(a - r);
  const a: [number, number, number] = [near(x, ref[0]), near(y, ref[1]), near(z, ref[2])];
  const b: [number, number, number] = [near(x + Math.PI, ref[0]), near(Math.PI - y, ref[1]), near(z + Math.PI, ref[2])];
  const d = (v: [number, number, number]) => Math.abs(v[0] - ref[0]) + Math.abs(v[1] - ref[1]) + Math.abs(v[2] - ref[2]);
  return d(a) <= d(b) ? a : b;
}

const _qB = new THREE.Quaternion();
const _qB1 = new THREE.Quaternion();
const _euB = new THREE.Euler();
/**
 * Turn a shoulder's angles `c` part of the way (`w`) toward the rotation `q`, the short way round,
 * and write them back as the angles nearest the old ones. (Blending the three angles one by one
 * can swing the arm through somewhere else entirely: one way of a pose in angles can lie far from
 * another way of the same pose, and halfway between them is a third.)
 */
function slerpEuler(c: [number, number, number], q: THREE.Quaternion, w: number, order: THREE.EulerOrder) {
  _qB.setFromEuler(_euB.set(c[0], c[1], c[2], order)).slerp(q, Math.min(1, Math.max(0, w)));
  _euB.setFromQuaternion(_qB, order);
  const r = nearEuler(_euB.x, _euB.y, _euB.z, c);
  c[0] = r[0];
  c[1] = r[1];
  c[2] = r[2];
}

/** Arm-mesh thickness (height-normalised, before limb bulk) along the upper arm and the forearm. */
const UPPER_ARM: [number, number][] = [[0.15, 0.037], [0.3, 0.038], [0.5, 0.035], [0.65, 0.033], [0.8, 0.03], [1, 0.028]];
const FOREARM: [number, number][] = [[0.2, 0.031], [0.4, 0.029], [0.6, 0.026], [0.8, 0.023], [1, 0.021]];
const _bp = new THREE.Vector3();
const _dv = new THREE.Vector3();
const _fa = new THREE.Vector3();
const _fp = new THREE.Vector3();
const _bp0 = new THREE.Vector3();
const _bA = new THREE.Vector3();
const _bB = new THREE.Vector3();
const _bC = new THREE.Vector3();
const _bS = new THREE.Vector3();
const _bD = new THREE.Vector3();
const _X = new THREE.Vector3(1, 0, 0);
const _Y = new THREE.Vector3(0, 1, 0);
const _Z = new THREE.Vector3(0, 0, 1);
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// Rotation conventions (model faces +Z): a limb hanging down (-Y) swings
// forward with a NEGATIVE rotation.x; the spine leans forward with a
// POSITIVE rotation.x; rotation.z spreads the arms/legs outward (sign per side).
// Ankles/wrists: POSITIVE rotation.x points the toes down / flexes the hand
// towards the front of the limb.

/**
 * A procedurally modelled, skinned basketball player. The body, jersey and
 * shorts are smooth skinned meshes driven by a 17-bone skeleton (hips, spine,
 * chest, neck, head, shoulders, elbows, wrists, hips, knees, ankles). All
 * animation is generated analytically and blended, so no asset files are
 * needed and every player on the floor can run a different cycle.
 */
export class Character {
  readonly root = new THREE.Group();
  readonly hips: THREE.Bone;
  readonly bones: Record<SkeletonBone, THREE.Bone>;
  readonly rHand = new THREE.Object3D();
  readonly lHand = new THREE.Object3D();
  readonly def: PlayerDef;
  readonly h: number;
  /** Torso and limb thickness (see buildBody): what the arms have to stay clear of. */
  private readonly bulk: number;
  /** The modelled body this player wears (null: the built-in one). */
  private readonly modelType: string | null;
  private readonly limbBulk: number;
  private standHipY: number;
  state: AnimState = 'idle';
  stateTime = 0;
  /** 0..1 locomotion intensity used while running/dribbling */
  moveBlend = 0;
  phase = 0;
  dribblePhase = 0;
  private current: Pose = emptyPose();
  private built: BuiltBody;
  private disposed = false;
  /** The modelled body and head (absent while the models are not in memory: the built-in body is drawn). */
  private clip: { c: Clip; t: number; fade: number; from: THREE.Quaternion[]; fromHips: THREE.Vector3; mirror: boolean } | null = null;
  /** The clip playing started over on the last update (the moment to change to another without a jump). */
  clipLooped = false;
  private modelBody: ModelBody | null = null;
  private modelHead: ModelHead | null = null;
  /** Where the shoulder and the collarbone sit at rest (the collarbone turns as the arm goes up and carries the shoulder with it). */
  private girdleRest = { l: { sh: new THREE.Vector3(), cl: new THREE.Vector3() }, r: { sh: new THREE.Vector3(), cl: new THREE.Vector3() } };
  readonly meshes: THREE.Mesh[] = [];
  highlight: THREE.Mesh;
  private ringOutline: THREE.Mesh;
  private ringGlow: THREE.Mesh;
  shadowBlob: THREE.Mesh;
  handedness: 1 | -1 = 1;
  /**
   * Dribble hand switch: while non-null the dribble arms blend from the pose
   * for hand `switchFrom` to the mirrored pose for the other hand by `switchMix` (0..1).
   */
  switchFrom: 1 | -1 | null = null;
  switchMix = 0;
  /** Additive body shaping for dribble moves. `lean` > 0 tilts the torso toward the +1 (r-bone) side. */
  lean = 0;
  /** Chest twist (radians about the vertical axis). */
  twist = 0;
  /** Extra hip drop in metres (negative = lower). */
  crouch = 0;
  /**
   * 0..1 bending down for a low ball (set by the match each frame): knees and waist bend so the hands
   * get to a ball at the knees or on the floor. Eased in and out here.
   */
  stoop = 0;
  private stoopCur = 0;
  /** How far down the body is bent right now (see `stoop`). */
  get stoopNow() {
    return this.stoopCur;
  }
  /** -1 runs the stride cycle backwards, for backpedalling. */
  strideDir: 1 | -1 = 1;
  /** In-game dunk pose channels and hand goals (the match sets these each frame while dunking). */
  readonly dk: DunkBody = { air: 0, gather: 0, oneFoot: true, lead: 1, knee: 0, tuck: 0, kick: 0, split: 0, arch: 0, fold: 0, hang: 0, swing: 0, land: 0, twist: 0, free: 0, freeUp: 0, look: 0, armsUp: 1 };
  dkHands: { l: HandGoal | null; r: HandGoal | null } = { l: null, r: null };
  /**
   * Holding the ball in both hands (triple threat, throw-in, pump fake, jumper set point, pass): the
   * match puts the ball at `ball` (world) and both palms go onto it. `shoot` (0..1) turns the ball
   * hand's grip from the side of the ball to under and behind it; at 1 (a jumper) the shooting arm
   * keeps its own motion, `ball` is moved onto that palm, and only the guide hand goes to it.
   * `reach`: not his ball yet (hands out to one coming to him), so it stays where it is.
   */
  hold: { ball: THREE.Vector3; shoot: number; reach?: boolean } | null = null;
  readonly holdBall = new THREE.Vector3();
  private holdW = 0;
  /** How far a jumper's ball has gone over onto the authored shooting palm (eased, so it never pops). */
  private pocketW = 0;
  private pocketFrom = new THREE.Vector3();
  private pocketRate = 7;
  /** Which part the last ballDepth found the ball deepest in (for checks). */
  ballPart = '';
  private readonly holdGoal: HandGoal = { target: new THREE.Vector3(), normal: new THREE.Vector3(), flex: 0, w: 0 };
  /** Forearm roll per hand (radians about the hand's long axis), carried between frames. */
  private roll = { l: 0, r: 0 };
  /** This frame's time step (for rate limits inside the solvers). */
  private dtNow = 1 / 60;
  /** Frames advanced (for state that lapses when not used every frame). */
  private tick = 0;
  /** The IK's swing of each elbow out round the shoulder→hand line, and the frame it was last used. */
  private readonly swiv = { l: 0, r: 0 };
  private readonly swivAt = { l: -9, r: -9 };
  /** Each hand's way out to a ball coming to him (body frame) and its speed (see gripBall). */
  private reachOn = false;
  private reachP = { l: new THREE.Vector3(), r: new THREE.Vector3() };
  private reachV = { l: new THREE.Vector3(), r: new THREE.Vector3() };
  /** How far the palms were from a ball held in both hands, last frame (m; 1 when not holding one). */
  private gripGap = 1;
  /** The arm joints as drawn last frame (see limitArms). */
  private armOut: Record<ArmBone, THREE.Quaternion> | null = null;
  private armOutE = {} as Record<ArmBone, [number, number, number]>;
  /** Where the pose and solvers wanted each joint last frame, and how fast each is turning (see limitArms). */
  private armTgt = {} as Record<ArmBone, THREE.Quaternion>;
  private armTgtE = {} as Record<ArmBone, [number, number, number]>;
  private armVel = {} as Record<ArmBone, [number, number, number]>;
  /** Fadeaway amount for the 'shoot' state (0 = squared-up jumper). */
  fade = 0;
  /** Off-balance jumper (-1..1, sign = drifting toward the r-bone side) for the 'shoot' state. */
  offBalance = 0;
  /** Turnaround jumper (0..1) for the 'shoot' state: the legs tuck through the spin. */
  turn = 0;
  /** Floater (0..1): a one-handed push off one foot, carrying on toward the rim. */
  floater = 0;
  /**
   * A layup that started as a dunk and met a defender (0 or 1): he goes up with the ball high for
   * the slam, pulls it back down to his chest in the air (a double clutch), then reloads and lays it
   * up one-handed. Timed over LAYUP_CLUTCH_DUR.
   */
  clutch = 0;
  /** A free throw for the 'shoot' state: up on the toes, no jump. */
  ft = false;
  /** Freestyle dunk pose (dunk contest). */
  readonly fs: FreestylePose = { air: 0, gather: 0, tuck: 0, hurdle: 0, hold: 0, reach: 0, catchReach: 0, move: 'none', mu: 0, slam: 0, ikTarget: null, ikWeight: 0 };
  /** Full turns added to each arm's shoulder pitch by windmills, so the circle keeps going forward. */
  private armWrap = { l: 0, r: 0 };

  // --- Kinetics: the body reacts to the forces on it (sensed from how the root actually moves).
  private kPrev = new THREE.Vector3();
  private kInit = false;
  /** Smoothed ground velocity and acceleration (world, m/s and m/s²). */
  readonly vel = new THREE.Vector3();
  readonly acc = new THREE.Vector3();
  /** Whole-body lean about the feet: forward (+) when accelerating, back when braking. */
  private pitch = 0;
  private pitchV = 0;
  /**
   * Sideways shift of the hips (metres, + toward the r/+X side) under a turning force. The pelvis
   * moves over the loaded leg and the legs angle to keep the feet planted; the torso and head stay
   * upright (athletes don't roll their whole frame into a turn, that reads as a waddle).
   */
  private shift = 0;
  private shiftV = 0;
  /** Hard cut: 1 at the plant, decaying; side +1 = cutting toward the r (+X) side. */
  private plant = 0;
  private plantSide = 0;
  /** Hop-stop / spot-up settle after arriving from a run: 1 at the stop, decaying. */
  private settle = 0;
  private recentSpeed = 0;
  /** 0..1: how hard the player is driving forward (arm pump, forward lean). */
  private drive = 0;
  // --- Torso dynamics (see torsoStep): the upper body has its own inertia and the head its own aim.
  /** How much the head is holding the eyes level (eased in and out with the state). */
  private gazeW = 0;
  private yawPrev = 0;
  /** Smoothed turn rate of the body (rad/s, + = turning toward +yaw). */
  private yawRate = 0;
  /** Sideways sway of the upper body lagging an acceleration (rad, + tips toward -X like spine z). */
  private sway = 0;
  private swayV = 0;
  /** Forward fold of the upper body carried on by its momentum (rad, + = forward). */
  private fold = 0;
  private foldV = 0;
  private idleClock = Math.random() * 20;
  /**
   * Where he is looking (world), set by the caller each frame: the ball, or up the floor with it in his
   * hands. `lookAlt` is what he glances at now and then (the basket). Null: the pose's own head.
   */
  lookAt: THREE.Vector3 | null = null;
  lookAlt: THREE.Vector3 | null = null;
  /** Storage the caller can point lookAt / lookAlt at. */
  readonly lookPt = new THREE.Vector3();
  readonly lookAltPt = new THREE.Vector3();
  private lookW = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookPitchV = 0;
  private glanceT = 1.5 + Math.random() * 3;
  private glanceOn = 0;
  /** Breathing: phase, and how winded he is (0 rested .. 1 after a long sprint). */
  private breathPh = Math.random() * 6;
  private exert = 0;
  /** Touchdown from a jump (1 at landing, decaying) and how hard it was; the give on a catch. */
  private landK = 0;
  private landHard = 0;
  private prevJump = 0;
  private catchK = 0;
  /** Locomotion legs this frame, and how far the legs follow the stride directly (eased in). */
  private locoNow = false;
  private locoW = 0;
  /** How much each foot is meant to be tipped this frame (a stride's toe-off and heel strike), eased. */
  private readonly tiltWant = { l: 0, r: 0 };
  private readonly tiltKeep = { l: 0, r: 0 };
  private lookChest = 1;
  /** How far the eyes lead the body into a turn (rad), eased (critically damped) so it never flickers. */
  /** Where the eyes point (world yaw), and how fast that is turning: held in the world, so a body turning under them does not carry them round. */
  private lookWorld = 0;
  private lookWorldV = 0;
  private lookInit = false;
  /**
   * Where the body is turning to (world yaw), when the caller knows (the match: the player's facing,
   * which the body then catches up with). The eyes get there first. Null: worked out from how fast
   * the body is turning, which can only follow.
   */
  headingGoal: number | null = null;
  /** How a block goes (see BlockKind in match.ts), and the arm that goes for the ball (+1 the r-bone side). */
  blockKind: 'up' | 'lunge' | 'turn' | 'side' = 'up';
  blockHand: 1 | -1 = 1;
  /** In a block, where the shooter is from the way the body faces (radians, + toward the r-bone side). */
  blockAim = 0;

  // --- Dribble: the hand pushes and receives the ball (see dribble.ts); the arm reaches it with IK.
  /** Set by the caller each frame: a live dribble with no hand switch in progress. */
  dribbling = false;
  /** 0..1 through the current dribble (0 = hand at rest on top of the ball). */
  dribbleU = 0;
  /** Ball centre (world) while dribbling. */
  readonly dribbleBall = new THREE.Vector3();
  /** True on the frame the dribble hits the floor. */
  dribbleBounce = false;
  /** True on the frame a foot comes down in stride. */
  footfall = false;
  /** How hard the shoes bit the floor this frame (a hard cut, a sudden stop), 0 when they did not. */
  skid = 0;
  /** What the floor is asked to hold (m/s²): how hard he is turning, braking or driving off. */
  grip = 0;
  /** 0..1 how fully the hand is driving the ball (ramps in when a dribble starts). */
  dribbleWeight = 0;
  private dribTop = 0;
  private dribRel = 0;
  private dribInit = false;
  private dribInFlight = false;
  /** Set by the caller each frame before update: where the ball is now (world). */
  readonly ballAt = new THREE.Vector3();
  ballAtValid = false;
  /** The dribble picked up from where the ball (and hand) actually were: body-frame offset easing out by the release. */
  private readonly entryOff = new THREE.Vector3();
  private entryT = 0;
  private entryDur = 0;
  private entryCarry = false;
  /** On a pickup, where the ball was against the hand that takes it (his own frame), eased out by entryW. */
  private readonly entryBall = new THREE.Vector3();
  private entryBallPending = false;
  private entryW = 0;
  /** Where the ball left the hand relative to where the dribble had it (body frame), easing out on the way to the floor. */
  private readonly flightOff = new THREE.Vector3();
  private readonly flightVel = new THREE.Vector3();
  private readonly bounceOff = new THREE.Vector3();
  private dribWasContact = false;
  private flightT = 0;
  private dribDown = 0.2;
  /** This frame's dribble: the planned ball and palm (world), and how far through the flight. */
  private readonly dribPlanBall = new THREE.Vector3();
  private readonly dribPlanPalm = new THREE.Vector3();
  private dribContact = true;
  private dribFlight = 0;
  private dribBounceFrac = 0.5;
  private dribOn = false;
  /** A hand switch was under way last frame (the dribble resumes with the new hand catching it). */
  private wasSwitch = false;

  /** Dribbling with the ball in the hand right now (not on its way to or from the floor). */
  get ballInHand(): boolean {
    return this.dribbling && this.dribbleWeight > 0.5 && !this.dribInFlight;
  }

  private dribParams: DribbleParams | null = null;
  private dribTiming: DribbleTiming | null = null;

  /** Whether the dribble will have the ball in the hand `ahead` seconds from now (a defender timing a reach reads this). */
  ballInHandIn(ahead: number): boolean {
    if (!this.dribbling || this.dribbleWeight <= 0.5 || !this.dribParams || !this.dribTiming) return this.ballInHand;
    const u = (this.dribbleU + ahead / this.dribTiming.period) % 1;
    return dribbleAt(this.dribParams, this.dribTiming, u).contact;
  }

  /** `head` names the modelled head to wear in place of the player's own (see headNameFor). */
  constructor(def: PlayerDef, kit: Kit, opts: { lowDetail?: boolean; head?: string } = {}) {
    this.def = def;
    const h = def.height;
    this.h = h;
    this.bulk = bulkFor(def.pos);
    this.limbBulk = 1 + (this.bulk - 1) * 1.2;
    this.standHipY = J.hips * h;
    const team = teamById(kit.teamId);
    const type = modelsReady() ? bodyTypeFor(def) : null;
    this.modelType = type;
    this.built = buildBody(def, kit, team, !!opts.lowDetail, type ? { rig: bodyRig(type), skeletonOnly: true } : {});
    this.bones = this.built.bones;
    this.hips = this.bones.hips;
    for (const e of ['l', 'r'] as const) {
      this.girdleRest[e].sh.copy(this.bones[`${e}Shoulder`].position);
      this.girdleRest[e].cl.copy(this.built.helpers[`${e}Clavicle`].position);
    }
    // The spine undoes the pelvis's stride yaw about the vertical before it leans, so a forward-leaning
    // torso doesn't swing side to side with every step.
    this.bones.spine.rotation.order = 'YXZ';
    // The head turns, then nods about where it turned to (a look to the side never becomes a tilt).
    this.bones.neck.rotation.order = 'YXZ';
    this.bones.head.rotation.order = 'YXZ';
    this.root.add(this.hips);
    for (const m of this.built.meshes) {
      this.root.add(m);
      this.meshes.push(m);
    }
    if (type) {
      this.modelBody = buildModelBody(type, this.built.skeleton.bones, h, { team, kit, def }, this.built.skin);
      this.root.add(this.modelBody.mesh);
      this.meshes.push(this.modelBody.mesh);
      this.modelHead = buildModelHead(def, this.built.skin, h, opts.head);
      if (this.modelHead) this.bones.head.add(this.modelHead.group);
    }
    // Ball anchors sit in the palms and follow the wrists.
    this.rHand.position.set(0, -0.05 * h, 0.04 * h);
    this.lHand.position.set(0, -0.05 * h, 0.04 * h);
    this.bones.rWrist.add(this.rHand);
    this.bones.lWrist.add(this.lHand);
    // Kit lettering uses the web font; repaint once it has loaded.
    kitFontPromise()?.then(() => {
      if (this.disposed) return;
      this.built.repaint();
      this.modelBody?.repaint();
    });
    // Selection ring under the controlled player.
    // The selection ring: a bold band of colour in a dark outline (it reads on any floor, the red and
    // green ones included), with a soft glow of the same colour round it. Three flat meshes, drawn
    // only while he is the one being controlled.
    this.highlight = new THREE.Mesh(sharedRing('band'), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false }));
    this.highlight.name = 'selectionRing';
    this.highlight.rotation.x = -Math.PI / 2;
    this.highlight.position.y = 0.014;
    this.highlight.renderOrder = 3;
    this.highlight.visible = false;
    this.ringOutline = new THREE.Mesh(sharedRing('outline'), new THREE.MeshBasicMaterial({ color: 0x05060c, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }));
    this.ringOutline.position.z = -0.0015;
    this.ringOutline.renderOrder = 2;
    this.ringGlow = new THREE.Mesh(sharedRing('glow'), new THREE.MeshBasicMaterial({ color: 0xffffff, map: ringGlowTexture(), transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.ringGlow.position.z = -0.003;
    this.ringGlow.renderOrder = 1;
    this.highlight.add(this.ringOutline, this.ringGlow);
    this.root.add(this.highlight);
    this.shadowBlob = new THREE.Mesh(new THREE.CircleGeometry(0.4, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false }));
    this.shadowBlob.name = 'shadowBlob';
    this.shadowBlob.rotation.x = -Math.PI / 2;
    this.shadowBlob.position.y = 0.008;
    this.root.add(this.shadowBlob);
    this.applyPose(this.current);
  }

  setState(s: AnimState) {
    if (this.state === s) return;
    if (s === 'catch') this.catchK = 1;
    this.state = s;
    this.stateTime = 0;
  }

  setHighlight(on: boolean, color = 0xffffff) {
    const m = this.highlight.material as THREE.MeshBasicMaterial;
    m.opacity = on ? 1 : 0;
    m.color.set(color);
    (this.ringGlow.material as THREE.MeshBasicMaterial).color.set(color);
    (this.ringGlow.material as THREE.MeshBasicMaterial).opacity = on ? 0.9 : 0;
    this.highlight.visible = on;
  }

  /** Advance animation. moveSpeed01 is 0..1 (0 = stationary, 1 = full sprint). */
  update(dt: number, moveSpeed01: number) {
    this.dtNow = dt;
    this.tick++;
    this.stateTime += dt;
    this.footfall = false;
    this.skid = 0;
    this.grip = 0;
    if (this.clip) {
      this.stepClip(dt);
      return;
    }
    this.moveBlend += (moveSpeed01 - this.moveBlend) * Math.min(1, dt * 10);
    const stride = Math.floor(this.phase / Math.PI - 0.5);
    this.phase += dt * (6.5 + this.moveBlend * 6) * (this.moveBlend > 0.03 ? 1 : 0) * this.strideDir;
    this.footfall = Math.floor(this.phase / Math.PI - 0.5) !== stride;
    this.dribblePhase += dt * 10.5;
    this.sense(dt);
    this.locoNow = false;
    this.tiltWant.l = this.tiltWant.r = 0;
    let target: Pose;
    if (this.switchFrom !== null && this.state === 'dribble') {
      // Hand switch: blend the dribble pose for the old hand into the mirrored one.
      const saved = this.handedness;
      this.handedness = this.switchFrom;
      const from = this.generatePose();
      this.handedness = (this.switchFrom === 1 ? -1 : 1) as 1 | -1;
      const to = this.generatePose();
      this.handedness = saved;
      target = blendPose(from, to, smooth(clamp01(this.switchMix)));
    } else target = this.generatePose();
    // Positive spine z tips the torso toward local -X, the -1 hand side.
    // Dribble-move lean: mostly carried by the hips and legs (see sense); only a touch of shoulder dip.
    target.bones.spine[2] -= this.lean * 0.3;
    target.bones.chest[1] += this.twist;
    target.hipsY += this.crouch;
    this.stoopCur += (this.stoop - this.stoopCur) * Math.min(1, dt * 8);
    const st = this.stoopCur;
    if (st > 0.001) {
      // Get down to it: sit into the knees and fold at the waist, eyes on the ball.
      const tb = target.bones;
      tb.spine[0] += 1.15 * st;
      tb.head[0] -= 0.55 * st;
      tb.lHip[0] -= 1.2 * st;
      tb.rHip[0] -= 1.2 * st;
      tb.lKnee[0] += 1.9 * st;
      tb.rKnee[0] += 1.9 * st;
      target.hipsY -= 0.19 * this.h * st;
    }
    this.absorbPose(target, dt);
    this.kineticPose(target);
    // Quick blend for transitions, snappier when entering explosive actions.
    const rate = this.state === 'freestyle' ? 22 : this.state === 'shoot' || this.state === 'fake' || this.state === 'dunk' || this.state === 'layup' || this.state === 'pass' || this.state === 'block' ? 20 : 12;
    const k = Math.min(1, dt * rate);
    // A stride's legs follow it closely (the ordinary blend would round off and delay the quick knee
    // fold that lifts the foot clear), eased in as he gets moving and handed straight back to the
    // ordinary blend once the legs are doing anything else.
    this.locoW = this.locoNow ? Math.min(1, this.locoW + dt / 0.2) : 0;
    const kLeg = k + (Math.min(1, dt * 40) - k) * smooth(this.locoW);
    for (const b of BONES) {
      const c = this.current.bones[b];
      const t = target.bones[b];
      if (b === 'lShoulder' || b === 'rShoulder') {
        const o = this.bones[b].rotation.order;
        slerpEuler(c, _qB1.setFromEuler(_eu.set(t[0], t[1], t[2], o)), k, o);
        continue;
      }
      const kb = LEG_BONES.includes(b) ? kLeg : k;
      c[0] += (t[0] - c[0]) * kb;
      c[1] += (t[1] - c[1]) * kb;
      c[2] += (t[2] - c[2]) * kb;
    }
    this.current.hipsY += (target.hipsY - this.current.hipsY) * k;
    this.current.hipsYaw += (target.hipsYaw - this.current.hipsYaw) * k;
    this.current.jump = target.jump;
    this.applyPose(this.current);
    this.girdle();
    this.torsoStep(dt);
    this.groundFeet();
    this.dribbleStep(dt);
    // Dunk: each hand to its goal, the forearm rolled so the palm faces the ball (or the rim).
    if (this.state === 'dunk') {
      this.root.updateMatrixWorld(true);
      for (const side of ['l', 'r'] as const) {
        const g = this.dkHands[side];
        if (g && g.w > 0.001) this.solveHand(side, g);
        else this.roll[side] *= 0.8;
      }
    }
    this.gripBall(dt);
    // Freestyle: the ball hand reaches its target (the rim for the slam, the ball on a lob).
    const fs = this.fs;
    if (this.state === 'freestyle' && fs.ikTarget && fs.ikWeight > 0.001) {
      this.root.updateMatrixWorld(true);
      const side = (fs.hold ? fs.hold : this.handedness) > 0 ? 'r' : 'l';
      this.reachArm(side, fs.ikTarget, -0.35 + 1.3 * fs.slam, Math.min(1, fs.ikWeight));
    }
    // Whatever the pose, the arms never go through the body.
    this.clearArms();
    // ...and no joint moves faster than a real one can.
    this.limitArms(dt);
    this.recordArms();
    this.finishDribble(dt);
    this.wasSwitch = this.switchFrom !== null;
    // (A jumper's ball stays on the palm wherever that left it.)
    if (this.pocketW > 0 && this.hold) {
      const u = this.pocketW * this.pocketW * (3 - 2 * this.pocketW);
      this.palmBall(this.handedness > 0 ? 'r' : 'l', BALL_R * 0.97, this.hold.ball);
      if (u < 0.999) this.hold.ball.lerp(this.pocketFrom, 1 - u);
    }
    this.followHelpers();
  }

  /**
   * The collarbones: they swing up and back as the arm is raised and carry the shoulder joint with
   * them. Done before the hands are placed, so a reach starts from where the shoulder really is.
   */
  private girdle() {
    for (const e of ['l', 'r'] as const) {
      const cl = this.built.helpers[`${e}Clavicle`];
      const sh = this.bones[`${e}Shoulder`];
      const lift = Math.acos(Math.max(-1, Math.min(1, -_gd.set(0, -1, 0).applyQuaternion(sh.quaternion).y)));
      const s = e === 'l' ? -1 : 1;
      cl.rotation.set(0, s * CLAVICLE_BACK * smoothRange(110 * DEG, 160 * DEG, lift), s * CLAVICLE_UP * smoothRange(30 * DEG, 150 * DEG, lift));
      const rest = this.girdleRest[e];
      sh.position.copy(rest.sh).sub(rest.cl).applyQuaternion(cl.quaternion).add(cl.position);
    }
  }

  /**
   * Plays a ready-made clip in place of the coded animation (a menu idle), from `at` seconds in;
   * null goes back to the coded animation. The clip is named (one of the game's own, see
   * anim/clips.ts) or handed over as it is. Returns whether the clip exists.
   */
  playClip(name: string | Clip | null, at = 0, mirror = false): boolean {
    const c = typeof name === 'string' ? getClip(name) : name;
    if (!c) {
      this.clip = null;
      return false;
    }
    if (this.clip?.c === c && this.clip.mirror === mirror) return true;
    // Ease in from wherever the bones are now.
    const from = SKELETON_BONES.map((b) => this.bones[b].quaternion.clone());
    this.clip = { c, t: at % c.duration, fade: this.clip || this.tick > 1 ? 0 : 1, from, fromHips: this.hips.position.clone(), mirror };
    this.clipLooped = false;
    return true;
  }

  /** How far into the clip playing he is (seconds; 0 with none), so another player can pick up where this one was. */
  get clipTime(): number {
    return this.clip?.t ?? 0;
  }

  /** The point half way between the palms (world). */
  handsMid(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    this.lHand.getWorldPosition(_g4);
    return this.rHand.getWorldPosition(out).add(_g4).multiplyScalar(0.5);
  }

  /** Where a bar held in this hand's fist runs through it (world; see FIST), as the hand is now. */
  fistPoint(side: 'l' | 'r', out: THREE.Vector3): THREE.Vector3 {
    const wr = this.bones[`${side}Wrist`];
    wr.updateWorldMatrix(true, false);
    const [cx, cy, cz] = FIST.CHANNEL;
    return out.set(side === 'r' ? cx : -cx, cy, cz).multiplyScalar(this.h).applyMatrix4(wr.matrixWorld);
  }

  /**
   * Both hands closed round a bar each while a clip plays (a trophy's handles): `l` and `r` are
   * where on each bar the fist goes (world), `across` the way the bars run, from the left hand to the
   * right (each fist has its thumb toward the other). Each hand is turned so the bar runs through
   * the hollow of its fist and is put there by moving the arm (the elbow staying on the side the
   * clip has it); how far round the bar the hand is (knuckles up, forward, down) is the clip's own,
   * so the wrists stay as the clip has them as nearly as a grip allows. The fingers close round it.
   * `w` (0..1) eases the hands on from where the clip has them. Call after update().
   */
  gripBars(l: THREE.Vector3, r: THREE.Vector3, across: THREE.Vector3, w = 1) {
    this.modelBody?.fist(smoothRange(0.55, 1, w), smoothRange(0.55, 1, w));
    if (w <= 0) return;
    this.root.updateMatrixWorld(true);
    for (const side of ['l', 'r'] as const) {
      const wr = this.bones[`${side}Wrist`];
      // The bar through the fist runs along the wrist's z (thumb side +): toward the other hand.
      const z = _gz.copy(across).multiplyScalar(side === 'r' ? -1 : 1).normalize();
      // Knuckles (the wrist's -y) as the clip has them, turned round the bar to square with it.
      wr.getWorldQuaternion(_gq);
      const k = _gk.set(0, -1, 0).applyQuaternion(_gq);
      k.addScaledVector(z, -k.dot(z));
      if (k.lengthSq() < 1e-6) k.set(0, 1, 0).addScaledVector(z, -z.y);
      k.normalize();
      const y = _gk.negate();
      const x = _gx.crossVectors(y, z);
      _gq2.setFromRotationMatrix(_gm.makeBasis(x, y, z));
      // Where the wrist goes for the bar to be in the hollow of the fist.
      const [cx, cy, cz] = FIST.CHANNEL;
      _gw.set(side === 'r' ? cx : -cx, cy, cz).multiplyScalar(this.h).applyQuaternion(_gq2);
      _gw.negate().add(side === 'r' ? r : l);
      this.placeWrist(side, _gw, _gq2, w);
    }
    this.followHelpers();
  }

  /**
   * Puts one wrist at `pos` turned `q` (world), by the shoulder and the elbow (two-bone IK, the
   * elbow staying on the side it is), blended over the pose as it is by `w`.
   */
  private placeWrist(side: 'l' | 'r', pos: THREE.Vector3, q: THREE.Quaternion, w: number) {
    const sh = this.bones[`${side}Shoulder`];
    const el = this.bones[`${side}Elbow`];
    const wr = this.bones[`${side}Wrist`];
    const S = sh.getWorldPosition(_ik1);
    const E = el.getWorldPosition(_ik2);
    const W = wr.getWorldPosition(_ik3);
    const a = E.distanceTo(S);
    const b = W.distanceTo(E);
    const T = _ik4.copy(W).lerp(pos, w);
    const u = _ik5.subVectors(T, S);
    const d = Math.max(Math.abs(a - b) + 1e-4, Math.min(a + b - 1e-4, u.length()));
    u.normalize();
    // The elbow's side: where it is now, square to the shoulder-to-wrist line.
    const v = _ik6.subVectors(E, S);
    v.addScaledVector(u, -v.dot(u));
    if (v.lengthSq() < 1e-8) v.set(0, -1, 0).addScaledVector(u, u.y);
    v.normalize();
    const ca = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)));
    const E2 = _ik7.copy(S).addScaledVector(u, a * ca).addScaledVector(v, a * Math.sqrt(1 - ca * ca));
    // Shoulder: the upper arm onto its new line (the least turn that does it).
    const turnBone = (bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3) => {
      _ikq.setFromUnitVectors(from.normalize(), to.normalize());
      bone.getWorldQuaternion(_ikq2).premultiply(_ikq);
      bone.parent!.getWorldQuaternion(_ikq3).invert();
      bone.quaternion.copy(_ikq3.multiply(_ikq2));
      bone.updateWorldMatrix(false, true);
    };
    turnBone(sh, _ik8.subVectors(E, S), _ik9.subVectors(E2, S));
    // Elbow: the forearm onto the line to the wrist.
    const W1 = wr.getWorldPosition(_ik3);
    turnBone(el, _ik8.subVectors(W1, E2), _ik9.copy(S).addScaledVector(u, d).sub(E2));
    // Wrist: turned as asked.
    wr.getWorldQuaternion(_ikq2).slerp(q, w);
    el.getWorldQuaternion(_ikq3).invert();
    wr.quaternion.copy(_ikq3.multiply(_ikq2));
    wr.updateWorldMatrix(false, true);
  }

  /** The clip playing: null when the coded animation is running. */
  get clipPlaying(): Clip | null {
    return this.clip?.c ?? null;
  }

  /** Sets the bones and hips to one moment of a clip (`f` in frames, any fraction), as it is or seen in a mirror (left and right changed over). */
  private poseClip(c: Clip, f: number, mirror = false) {
    const i0 = Math.floor(f) % c.frames;
    const i1 = (i0 + 1) % c.frames;
    const a = f - Math.floor(f);
    const N = SKELETON_BONES.length;
    SKELETON_BONES.forEach((b, n) => {
      const src = mirror ? MIRROR_BONE[n] : n;
      _qc0.fromArray(c.rot, (i0 * N + src) * 4);
      _qc1.fromArray(c.rot, (i1 * N + src) * 4);
      _qc0.slerp(_qc1, a).normalize();
      // In a mirror stood on the body's centre line the turn about the sideways axis is kept and the other two reversed.
      if (mirror) _qc0.set(_qc0.x, -_qc0.y, -_qc0.z, _qc0.w);
      this.bones[b].quaternion.copy(_qc0);
    });
    const h = this.h;
    _gd.set(c.hips[i0 * 3] + (c.hips[i1 * 3] - c.hips[i0 * 3]) * a, c.hips[i0 * 3 + 1] + (c.hips[i1 * 3 + 1] - c.hips[i0 * 3 + 1]) * a, c.hips[i0 * 3 + 2] + (c.hips[i1 * 3 + 2] - c.hips[i0 * 3 + 2]) * a);
    this.hips.position.set((mirror ? -_gd.x : _gd.x) * h, this.standHipY + _gd.y * h, _gd.z * h);
  }

  private stepClip(dt: number) {
    const s = this.clip!;
    const c = s.c;
    const before = s.t;
    s.t = (s.t + dt) % c.duration;
    this.clipLooped = s.t < before;
    s.fade = Math.min(1, s.fade + dt / 0.35);
    const k = s.fade * s.fade * (3 - 2 * s.fade);
    this.poseClip(c, (s.t / c.duration) * c.frames, s.mirror);
    if (k < 1) {
      SKELETON_BONES.forEach((b, n) => this.bones[b].quaternion.copy(_qc1.copy(s.from[n]).slerp(this.bones[b].quaternion, k)));
      this.hips.position.lerpVectors(s.fromHips, _gd.copy(this.hips.position), k);
    }
    this.girdle();
    this.followHelpers();
  }

  /**
   * The ball of a dribbling clip. A clip only moves the body; where one hand pumps up and down the
   * way a dribbling hand does, this works out the ball that goes with it: on the palm while the
   * hand pushes it down, let go at the bottom of the push, off the floor and back up to meet the
   * hand at the top. Puts the ball's centre (world) in `out`; false when the clip playing has no
   * dribble in it (or none is playing).
   */
  clipBall(out: THREE.Vector3): boolean {
    const s = this.clip;
    if (!s) return false;
    let d = DRIBBLES.get(s.c);
    if (d === undefined) DRIBBLES.set(s.c, (d = this.findDribble(s.c)));
    if (!d) return false;
    this.root.updateMatrixWorld(true);
    // (In a mirror the other hand has it.)
    ((d.side === 'l') !== s.mirror ? this.lHand : this.rHand).getWorldPosition(out);
    const floor = this.root.position.y + BALL_R;
    const held = out.y - BALL_R * 0.9;
    let away = 0;
    for (const w of d.flights) {
      const u = ((s.t - w.t0 + s.c.duration) % s.c.duration) / w.len;
      if (u >= 1) continue;
      // Down to the floor at the speed it was pushed, then up losing speed, into the hand.
      away = u < w.floor ? u / w.floor : (1 - (u - w.floor) / (1 - w.floor)) ** 2;
      break;
    }
    out.y = Math.max(floor, held + (floor - held) * away);
    return true;
  }

  /** Looks through a clip for a dribbling hand (see clipBall): which hand, and when the ball is out of it. */
  private findDribble(c: Clip): Dribble | null {
    const keep = SKELETON_BONES.map((b) => this.bones[b].quaternion.clone());
    const hips = this.hips.position.clone();
    const y = { l: [] as number[], r: [] as number[] };
    for (let f = 0; f < c.frames; f++) {
      this.poseClip(c, f);
      this.root.updateMatrixWorld(true);
      y.l.push(this.lHand.getWorldPosition(_gd).y - this.root.position.y);
      y.r.push(this.rHand.getWorldPosition(_gd).y - this.root.position.y);
    }
    SKELETON_BONES.forEach((b, n) => this.bones[b].quaternion.copy(keep[n]));
    this.hips.position.copy(hips);
    const range = (v: number[]) => Math.max(...v) - Math.min(...v);
    const side = range(y.l) >= range(y.r) ? 'l' : 'r';
    const v = y[side];
    const amp = range(v);
    // A hand that only drifts is not dribbling.
    if (amp < 0.1 * this.h) return null;
    const n = c.frames;
    const at = (i: number) => v[((i % n) + n) % n];
    // The turning points of the hand, each placed between frames by the curve through its neighbours.
    const turns: { f: number; y: number; low: boolean }[] = [];
    for (let i = 0; i < n; i++) {
      const a = at(i - 1);
      const b = at(i);
      const d = at(i + 1);
      const low = b < a && b <= d;
      if (!low && !(b > a && b >= d)) continue;
      const bend = a - 2 * b + d;
      turns.push({ f: i + (Math.abs(bend) > 1e-9 ? (0.5 * (a - d)) / bend : 0), y: b, low });
    }
    const flights: Dribble['flights'] = [];
    turns.forEach((lo, i) => {
      const hi = turns[(i + 1) % turns.length];
      // (A wobble on the way is not a dribble: the hand has to come most of the way back up.)
      if (!lo.low || hi.low || hi.y - lo.y < amp * 0.45) return;
      const len = (((hi.f - lo.f + n) % n) / n) * c.duration;
      const down = Math.max(0.03, lo.y - BALL_R * 1.9);
      const up = Math.max(0.03, hi.y - BALL_R * 1.9);
      flights.push({ t0: (((lo.f % n) + n) % n / n) * c.duration, len, floor: down / (down + up * 1.2) });
    });
    return flights.length ? { side, flights } : null;
  }

  /** Puts the shoulders and the helper bones where the bones' current rotations say (a replay sets rotations only). */
  syncHelpers() {
    this.girdle();
    this.followHelpers();
  }

  /**
   * The helper bones of a modelled body, set from the pose's own: a bone at each shoulder, elbow
   * and knee that turns half as far as the joint (the mesh round the joint follows it and does not
   * pinch), and two along the forearm that share out the wrist's twist.
   */
  private followHelpers() {
    const hb = this.built.helpers;
    for (const e of ['l', 'r'] as const) {
      const sh = this.bones[`${e}Shoulder`];
      const half = hb[`${e}ShoulderHalf`];
      half.position.copy(sh.position);
      half.quaternion.identity().slerp(sh.quaternion, 0.5);
      hb[`${e}ElbowHalf`].quaternion.identity().slerp(this.bones[`${e}Elbow`].quaternion, 0.5);
      hb[`${e}KneeHalf`].quaternion.identity().slerp(this.bones[`${e}Knee`].quaternion, 0.5);
      const w = this.bones[`${e}Wrist`].quaternion;
      const twist = 2 * Math.atan2(w.y, w.w);
      hb[`${e}Forearm1`].quaternion.setFromAxisAngle(_up, twist / 3);
      hb[`${e}Forearm2`].quaternion.setFromAxisAngle(_up, (twist * 2) / 3);
    }
  }

  /** Both palms onto a ball held in two hands (see `hold`), eased in so a pick-up never snaps. */
  private gripBall(dt: number) {
    const hd = this.state === 'dunk' || this.state === 'freestyle' ? null : this.hold;
    this.holdW = hd ? Math.min(1, this.holdW + dt * 9) : 0;
    if (!hd || !hd.reach) this.reachOn = false;
    if (!hd || hd.shoot < 0.999) this.pocketW = 0;
    else {
      // (Longer from further: a jumper off a low dribble brings the ball up from the knee.)
      if (this.pocketW === 0) this.pocketRate = Math.min(7, Math.max(3.5, 2.1 / Math.max(0.01, this.palmBall(this.handedness > 0 ? 'r' : 'l', BALL_R * 0.97, _g3).distanceTo(hd.ball))));
      this.pocketW = Math.min(1, this.pocketW + dt * this.pocketRate);
    }
    if (!hd || this.holdW < 0.001) return;
    this.root.updateMatrixWorld(true);
    const yaw = this.root.rotation.y;
    const F = _g1.set(Math.sin(yaw), 0, Math.cos(yaw));
    const S = _g2.set(Math.cos(yaw), 0, -Math.sin(yaw)); // the r-bone side
    const ballSide = this.handedness > 0 ? 'r' : 'l';
    const g = this.holdGoal;
    // A jumper keeps its authored shooting arm: the ball sits on that palm and only the guide hand moves.
    const pocket = hd.shoot >= 0.999;
    if (pocket) {
      // Handed over from where the ball was (the dribble, the hold) to the authored shooting arm over a
      // few frames: the ball hand starts on the ball where the match put it and eases into the pose
      // (the ball never jumps onto the palm).
      const u = this.pocketW * this.pocketW * (3 - 2 * this.pocketW);
      this.pocketFrom.copy(hd.ball);
      if (u < 0.999) {
        // The palm turns from on top of it (as it comes up off the dribble) to under and behind it, as
        // the shooting grip below. (Right in front of the chest the elbow comes out rather than the hand
        // going off the ball; clearArms still keeps the arm out of the body.)
        g.normal.copy(F).multiplyScalar(0.5 * u).y = -1 + 1.86 * u;
        g.normal.normalize();
        g.target.copy(hd.ball).addScaledVector(g.normal, -BALL_R * 0.98);
        g.flex = -0.6;
        g.w = 1 - u;
        this.solveHand(ballSide, g, false);
      }
      // The ball comes on along its own way (up off a dribble the hand can't reach down to yet) and
      // settles onto the palm as the hand-off completes.
      this.palmBall(ballSide, BALL_R * 0.97, hd.ball);
      if (u < 0.999) hd.ball.lerp(this.pocketFrom, 1 - u);
    }
    for (const side of ['l', 'r'] as const) {
      if (pocket && side === ballSide) continue;
      const sx = side === 'r' ? 1 : -1;
      // Side grip: the palm faces the ball from its own side, a little behind its middle.
      g.normal.copy(S).multiplyScalar(-sx).addScaledVector(F, 0.4).normalize();
      let flex = 0.15;
      if (side === ballSide && hd.shoot > 0) {
        // Shooting pocket: palm under and behind the ball, wrist cocked back.
        _g3.copy(F).multiplyScalar(0.5).y = 0.86;
        g.normal.lerp(_g3.normalize(), hd.shoot).normalize();
        flex = 0.15 - 0.75 * hd.shoot;
      } else if (hd.shoot > 0) {
        // Guide hand on the side, a touch higher.
        g.normal.y -= 0.15 * hd.shoot;
        g.normal.normalize();
      }
      g.target.copy(hd.ball).addScaledVector(g.normal, -BALL_R * 0.98);
      g.flex = flex;
      g.w = this.holdW;
      if (hd.reach) {
        // Hands out for a ball coming to him: each hand goes there from where it is, along the way a
        // hand moves (quick, but easing off and on), rather than the arm being swung there joint by joint.
        const rp = this.reachP[side];
        const rv = this.reachV[side];
        if (!this.reachOn) {
          this.root.worldToLocal(this.handWorld(rp, side));
          rv.set(0, 0, 0);
        }
        this.root.worldToLocal(_g3.copy(g.target));
        track3(rp, rv, _g3, 4.5, 60, dt);
        // (Out in front on the way, not drawn in against the shoulder: the elbow stays about square
        // rather than folding up and then having to whip open.)
        const sh = this.bones[`${side}Shoulder`];
        this.root.worldToLocal(sh.getWorldPosition(_g4));
        const arm = this.armLen(side);
        const rMin = Math.min(0.7 * arm, _g3.distanceTo(_g4));
        _g5.subVectors(rp, _g4);
        const r = _g5.length();
        if (r < rMin && r > 1e-6) rp.copy(_g4).addScaledVector(_g5, rMin / r);
        g.target.copy(rp);
        this.root.localToWorld(g.target);
      }
      // (Only once it is within arm's length: a ball still on its way to his hands from further off,
      // a throw-in or a ball handed back, is waited for, not lunged after.)
      const sh = this.bones[`${side}Shoulder`].getWorldPosition(_g4);
      const arm = this.armLen(side);
      g.w *= Math.max(0, Math.min(1, (1.15 * arm - sh.distanceTo(g.target)) / (0.25 * arm)));
      // (Straight to it, wherever it is: an arm that would cross the body is swung clear by clearArms
      // afterwards, which leaves the hand where it is, rather than the hand being sent off elsewhere.)
      if (g.w > 0.001) this.solveHand(side, g, false);
    }
    if (hd.reach) this.reachOn = true;
  }

  /** Shoulder to palm with the arm straight (m). */
  private armLen(side: 'l' | 'r'): number {
    const B = this.bones;
    return B[`${side}Elbow`].position.length() + B[`${side}Wrist`].position.length() + (side === 'r' ? this.rHand : this.lHand).position.length();
  }

  /**
   * The last guard on smoothness. Each arm joint follows where the pose and the hand solvers put it
   * this frame the way a real joint would: with the target's own motion, but never faster than a
   * real shoulder / elbow / wrist turns, and never changing speed faster than one can (so it never
   * snaps, and never shakes back and forth from one frame to the next), easing into where it is
   * going rather than overshooting it. Ordinary motion (a stride, a dribble, a jumper's rise) is well
   * inside those limits and passes through as it was; only a snap (a hand goal that jumped, a reach
   * switching on, two solutions fighting) is smoothed. Quicker for a dunk, a block or a jumper.
   * A ball held in both hands goes with the hands, so they stay on it. True if anything changed.
   */
  private limitArms(dt: number): boolean {
    const B = this.bones;
    if (!this.armOut || dt <= 0 || dt > 0.1) return false;
    const k = this.state === 'dunk' || this.state === 'freestyle' ? 2 : this.state === 'block' || this.state === 'shoot' ? 1.4 : 1;
    const hd = this.hold && !this.hold.reach && this.hold.shoot < 0.999 ? this.hold : null;
    if (hd) {
      this.handWorld(_lh0, 'l');
      this.handWorld(_rh0, 'r');
    }
    let changed = false;
    for (const [name, rate, acc] of ARM_RATE) {
      const bone = B[name];
      const V = rate * k;
      const A = acc * k * k;
      const v = this.armVel[name];
      if (name.endsWith('Shoulder')) {
        // In rotation vectors (about the chest's axes): error to the target, and the target's own turn.
        const q = bone.quaternion;
        rotVec(_tv1, _qT.copy(q).multiply(_q.copy(this.armOut[name]).invert()));
        rotVec(_tv2, _qT.copy(q).multiply(_q.copy(this.armTgt[name]).invert())).divideScalar(dt);
        this.armTgt[name].copy(q);
        const e = _tv1.length();
        if (_tv2.length() > V) _tv2.setLength(V);
        if (e > 1e-6) _tv2.addScaledVector(_tv1, Math.min(V, Math.sqrt(2 * A * e), e / dt) / e);
        if (_tv2.length() > V * 1.2) _tv2.setLength(V * 1.2);
        _tv3.set(v[0], v[1], v[2]);
        _tv2.sub(_tv3);
        if (_tv2.length() > A * dt) _tv2.setLength(A * dt);
        _tv3.add(_tv2);
        v[0] = _tv3.x;
        v[1] = _tv3.y;
        v[2] = _tv3.z;
        const step = _tv3.length() * dt;
        _qT.copy(this.armOut[name]);
        if (step > 1e-9) _qT.premultiply(_q.setFromAxisAngle(_tv3.normalize(), step));
        if (_qT.angleTo(q) > 1e-4) changed = true;
        q.copy(_qT);
        continue;
      }
      // The elbow (a hinge) and the wrist (bend and forearm turn) each move along their own axes: a
      // wrist on its way from one grip to another never passes through a sideways bend it can't make.
      const r = bone.rotation;
      const o = this.armOutE[name];
      const t = this.armTgtE[name];
      const want = [r.x, r.y, r.z];
      for (let i = 0; i < 3; i++) {
        const e = want[i] - o[i];
        const vt = Math.max(-V, Math.min(V, (want[i] - t[i]) / dt));
        t[i] = want[i];
        let vd = vt + Math.sign(e) * Math.min(V, Math.sqrt(2 * A * Math.abs(e)), Math.abs(e) / dt);
        vd = Math.max(-V * 1.2, Math.min(V * 1.2, vd));
        v[i] += Math.max(-A * dt, Math.min(A * dt, vd - v[i]));
        want[i] = o[i] + v[i] * dt;
      }
      // (Within what the joint does: an elbow never bends backwards.)
      if (name.endsWith('Elbow')) want[0] = Math.max(-2.6, Math.min(0, want[0]));
      else want[1] = Math.max(-1.9, Math.min(1.9, want[1]));
      if (Math.abs(want[0] - r.x) + Math.abs(want[1] - r.y) + Math.abs(want[2] - r.z) > 1e-4) changed = true;
      r.set(want[0], want[1], want[2]);
    }
    // An arm held back inside the body (where it was going is clear of it: clearArms saw to that) goes
    // on along its way just far enough to be out.
    if (changed) {
      for (const side of ['l', 'r'] as const) {
        const sh = B[`${side}Shoulder`];
        const el = B[`${side}Elbow`];
        const wr = B[`${side}Wrist`];
        const depth = this.armDepth(side, sh.quaternion, el.quaternion, wr.quaternion);
        if (depth <= 0.002) continue;
        const qs0 = _q.copy(sh.quaternion);
        const e0 = [el.rotation.x, el.rotation.y, el.rotation.z];
        const w0 = [wr.rotation.x, wr.rotation.y, wr.rotation.z];
        const te = this.armTgtE[`${side}Elbow`];
        const tw = this.armTgtE[`${side}Wrist`];
        const ee = [0, 0, 0];
        const ww = [0, 0, 0];
        const at = (u: number) => {
          for (let i = 0; i < 3; i++) {
            ee[i] = e0[i] + (te[i] - e0[i]) * u;
            ww[i] = w0[i] + (tw[i] - w0[i]) * u;
          }
          _qS.copy(qs0).slerp(this.armTgt[`${side}Shoulder`], u);
          _qE.setFromEuler(_eu.set(ee[0], ee[1], ee[2], el.rotation.order));
          _qW.setFromEuler(_eu.set(ww[0], ww[1], ww[2], wr.rotation.order));
        };
        // (At most a little faster than the limit allows, a little more when deeper in: a far way to go
        // is taken over a few frames, never in one.)
        const far = Math.max(qs0.angleTo(this.armTgt[`${side}Shoulder`]), Math.abs(te[0] - e0[0]), Math.abs(tw[0] - w0[0]), Math.abs(tw[1] - w0[1]));
        const hi0 = far > 1e-6 ? Math.min(1, ((depth < 0.015 ? 0.3 : 0.6) * k) / far) : 1;
        at(hi0);
        const dHi = this.armDepth(side, _qS, _qE, _qW);
        if (dHi <= 0.002) {
          let lo = 0;
          let hi = hi0;
          for (let i = 0; i < 7; i++) {
            const mid = (lo + hi) / 2;
            at(mid);
            if (this.armDepth(side, _qS, _qE, _qW) > 0.002) lo = mid;
            else hi = mid;
          }
          at(hi);
        } else if (this.swingOut(side, qs0, el, wr, e0, w0, Math.min(depth, dHi))) {
          // (Its way on runs through the body: swung out a little from where it is instead.)
          _qS.copy(_qO);
          for (let i = 0; i < 3; i++) {
            ee[i] = e0[i];
            ww[i] = w0[i];
          }
        } else if (dHi > depth) {
          // (Nothing near gets it out: as far as it was going, the least it can do; never deeper.)
          _qS.copy(qs0);
          for (let i = 0; i < 3; i++) {
            ee[i] = e0[i];
            ww[i] = w0[i];
          }
        }
        sh.quaternion.copy(_qS);
        el.rotation.set(ee[0], ee[1], ee[2]);
        wr.rotation.set(ww[0], ww[1], ww[2]);
      }
    }
    if (hd && changed) {
      // The ball between the palms: moved as they were (by the mean of the two hands' moves), once
      // they have it. (Hands still coming onto a ball just caught come to it; it isn't pulled to them.)
      const carry = Math.max(0, Math.min(1, 1 - (this.gripGap - 0.02) / 0.06));
      this.handWorld(_lh1, 'l').sub(_lh0);
      this.handWorld(_rh1, 'r').sub(_rh0);
      if (carry > 0) hd.ball.addScaledVector(_lh1.add(_rh1), 0.5 * carry);
    }
    return changed;
  }

  /**
   * A small swing of the whole arm (round the shoulder→hand line, or out from the body) that gets it
   * out of the body, or at least shallower than `worst`: into _qO, true if found. The smallest wins.
   */
  private swingOut(side: 'l' | 'r', qS: THREE.Quaternion, el: THREE.Bone, wr: THREE.Bone, e: number[], w: number[], worst: number): boolean {
    _qE.setFromEuler(_eu.set(e[0], e[1], e[2], el.rotation.order));
    _qW.setFromEuler(_eu.set(w[0], w[1], w[2], wr.rotation.order));
    const anchor = side === 'r' ? this.rHand.position : this.lHand.position;
    const S = this.bones[`${side}Shoulder`].position;
    _pE.copy(el.position).applyQuaternion(qS).add(S);
    _q2.copy(qS).multiply(_qE);
    _pW.copy(wr.position).applyQuaternion(_q2).add(_pE);
    _q2.multiply(_qW);
    _ax.copy(anchor).applyQuaternion(_q2).add(_pW).sub(S);
    if (_ax.lengthSq() < 1e-8) return false;
    _ax.normalize();
    const out = side === 'r' ? 1 : -1;
    let best = worst;
    let found = false;
    for (let k = 1; k <= 7; k++) {
      for (const [axis, sgn, step] of [[_ax, 1, 0.09], [_ax, -1, 0.09], [_Z, out, 0.05], [_Y, out, 0.05], [_X, -1, 0.05], [_X, 1, 0.05]] as const) {
        _qT.setFromAxisAngle(axis, sgn * k * step).multiply(qS);
        const d = this.armDepth(side, _qT, _qE, _qW);
        if (d < best - 1e-4) {
          best = d;
          _qO.copy(_qT);
          found = true;
        }
        if (d <= 0.002) return true;
      }
    }
    return found;
  }

  /** The arms as drawn this frame: where limitArms starts from next frame. */
  private recordArms() {
    const B = this.bones;
    if (!this.armOut) {
      this.armOut = Object.fromEntries(ARM_RATE.map(([k]) => [k, B[k].quaternion.clone()])) as Record<ArmBone, THREE.Quaternion>;
      this.armTgt = Object.fromEntries(ARM_RATE.map(([k]) => [k, B[k].quaternion.clone()])) as Record<ArmBone, THREE.Quaternion>;
      for (const [k] of ARM_RATE) {
        const r = B[k].rotation;
        this.armTgtE[k] = [r.x, r.y, r.z];
        this.armVel[k] = [0, 0, 0];
      }
    }
    for (const [k] of ARM_RATE) {
      this.armOut[k].copy(B[k].quaternion);
      const r = B[k].rotation;
      this.armOutE[k] = [r.x, r.y, r.z];
    }    // How far the palms are from a ball held in both hands (see limitArms).
    const hd = this.hold;
    if (hd && !hd.reach && hd.shoot < 0.999 && this.holdW > 0.001) {
      const r = BALL_R * 0.98;
      this.gripGap = Math.max(this.handWorld(_lh1, 'l').distanceTo(hd.ball) - r, this.handWorld(_rh1, 'r').distanceTo(hd.ball) - r, 0);
    } else this.gripGap = 1;
  }

  /** A windmill leaves the arm a full turn ahead; this marks it so later poses continue from there. */
  windmillDone(hand: 1 | -1) {
    this.armWrap[hand > 0 ? 'r' : 'l'] += Math.PI * 2;
  }

  /** Back to plain angles after a freestyle dunk (call once the arms are down). */
  unwrapArms() {
    for (const side of ['l', 'r'] as const) {
      const w = this.armWrap[side];
      if (!w) continue;
      this.armWrap[side] = 0;
      const k = side === 'r' ? 'rShoulder' : 'lShoulder';
      this.current.bones[k][0] -= w;
      this.bones[k].rotation.x -= w;
    }
  }

  /** Read the forces on the body from how the root moved, and drive the lean and hip-shift springs and cut/stop reactions. */
  private sense(dt: number) {
    const p = this.root.position;
    if (!this.kInit || dt <= 0) {
      this.kPrev.copy(p);
      this.yawPrev = this.root.rotation.y;
      this.kInit = true;
      return;
    }
    const dx = p.x - this.kPrev.x;
    const dz = p.z - this.kPrev.z;
    this.kPrev.copy(p);
    if (dx * dx + dz * dz > 0.6) {
      // Teleported (reset for a throw-in, substitution): no forces.
      this.vel.set(0, 0, 0);
      this.acc.set(0, 0, 0);
      return;
    }
    const kv = Math.min(1, dt * 25);
    const nvx = this.vel.x + (dx / dt - this.vel.x) * kv;
    const nvz = this.vel.z + (dz / dt - this.vel.z) * kv;
    const ka = Math.min(1, dt * 12);
    const lim = (v: number) => Math.max(-32, Math.min(32, v));
    this.acc.x += (lim((nvx - this.vel.x) / dt) - this.acc.x) * ka;
    this.acc.z += (lim((nvz - this.vel.z) / dt) - this.acc.z) * ka;
    this.vel.set(nvx, 0, nvz);
    const speed = Math.hypot(nvx, nvz);
    this.recentSpeed = Math.max(speed, this.recentSpeed - dt * 3);
    // Body frame: forward is local +Z, the r side is local +X.
    const yaw = this.root.rotation.y;
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    const af = this.acc.x * sy + this.acc.z * cy;
    // Turning force: the part of the acceleration across the direction of travel (what bends a curl or
    // a cut), expressed on the body's sideways axis. Standing still, plain sideways acceleration counts.
    let ax = this.acc.x;
    let az = this.acc.z;
    if (speed > 0.8) {
      const ux = nvx / speed;
      const uz = nvz / speed;
      const along = ax * ux + az * uz;
      ax -= along * ux;
      az -= along * uz;
    }
    const al = ax * cy - az * sy;
    const turn = Math.hypot(ax, az);
    const grounded = this.current.jump < 0.03;
    const kin = grounded && GROUNDED_STATES.has(this.state) ? 1 : 0;
    this.grip = grounded ? Math.hypot(this.acc.x, this.acc.z) : 0;
    // Lean into the acceleration about the feet (forward to speed up, back to brake), and shift the
    // hips over the inside leg in a turn, through lightly underdamped springs so they settle cleanly.
    const pitchT = Math.max(-0.13, Math.min(0.17, af * 0.018)) * kin;
    // Standing around, the weight drifts slowly from one leg to the other.
    const still = kin * Math.max(0, 1 - speed / 0.6) * (this.state === 'idle' || this.state === 'idleBall' || this.state === 'defense' ? 1 : 0);
    this.idleClock += dt;
    const drift = still * (Math.sin(this.idleClock * 0.55) * 0.016 + Math.sin(this.idleClock * 1.37 + 1.1) * 0.006);
    const shiftT = Math.max(-0.1, Math.min(0.1, al * 0.0055 + this.lean * 0.28)) * kin + drift;
    const K = 150;
    const C = 2 * Math.sqrt(K) * 0.65;
    this.pitchV += ((pitchT - this.pitch) * K - this.pitchV * C) * dt;
    this.pitch += this.pitchV * dt;
    this.shiftV += ((shiftT - this.shift) * K - this.shiftV * C) * dt;
    this.shift += this.shiftV * dt;
    // A hard change of direction at speed: plant the outside foot and push off it.
    if (kin > 0.5 && speed > 2.2 && turn > 10 && Math.abs(al) > 3 && this.plant < 0.25) {
      this.plant = 1;
      this.skid = Math.min(1, 0.45 + speed * 0.08);
      this.plantSide = Math.sign(al);
      this.shiftV += this.plantSide * 0.45;
    }
    // Arriving from a run and stopping (spotting up, squaring to the ball): hop-stop and sink.
    if (kin > 0.5 && this.recentSpeed > 2.8 && speed < 0.8 && this.settle < 0.15) {
      this.settle = 1;
      this.skid = 0.6;
      this.recentSpeed = 0;
      this.pitchV -= 0.8;
    }
    this.plant = Math.max(0, this.plant - dt * 4.2);
    this.settle = Math.max(0, this.settle - dt * 3);
    this.drive += (Math.max(0, Math.min(1, af / 12)) * kin - this.drive) * Math.min(1, dt * 8);
    // The upper body is carried by its own momentum: it lags a sideways shove and rocks back, folds
    // forward over a stop, and settles through a soft (underdamped) spring rather than holding rigid.
    const axb = this.acc.x * cy - this.acc.z * sy;
    const swayT = Math.max(-0.13, Math.min(0.13, axb * 0.009)) * kin;
    const foldT = Math.max(-0.07, Math.min(0.13, -af * 0.0075)) * kin;
    const Ks = 85;
    const Cs = 2 * Math.sqrt(Ks) * 0.42;
    this.swayV += ((swayT - this.sway) * Ks - this.swayV * Cs) * dt;
    this.sway += this.swayV * dt;
    this.foldV += ((foldT - this.fold) * Ks - this.foldV * Cs) * dt;
    this.fold += this.foldV * dt;
    const yr = wrapPi(yaw - this.yawPrev) / dt;
    this.yawPrev = yaw;
    this.yawRate += (Math.max(-12, Math.min(12, yr)) - this.yawRate) * Math.min(1, dt * 10);
  }

  /**
   * The body giving under a load: knees, hips and chest sink into every landing (deeper off a bigger
   * jump) and into a catch as the ball's weight comes into the hands, then come back up. Also keeps
   * the breathing going, harder and quicker after he has been running.
   */
  private absorbPose(p: Pose, dt: number) {
    const run = Math.min(1, this.vel.length() / 6);
    this.exert += ((run > 0.45 ? 1 : 0) - this.exert) * dt * (run > 0.45 ? 0.12 : 0.07);
    this.breathPh += dt * (2.2 + 2.6 * this.exert);
    const j = p.jump;
    if (this.prevJump > 0.06 && j < 0.02 && this.state !== 'dunk' && this.state !== 'freestyle') {
      this.landK = 1;
      this.landHard = Math.min(1, this.prevJump / 0.4 + 0.35);
    }
    this.prevJump = Math.max(j, this.prevJump * 0.9);
    if (j < 0.02) this.prevJump = j;
    this.landK = Math.max(0, this.landK - dt / 0.38);
    this.catchK = Math.max(0, this.catchK - dt / 0.42);
    const b = p.bones;
    if (this.landK > 0 && j < 0.03) {
      // Fast down, slower up.
      const u = 1 - this.landK;
      const k = (u < 0.25 ? Math.sin((u / 0.25) * Math.PI * 0.5) : 1 - smooth((u - 0.25) / 0.75)) * this.landHard;
      b.lKnee[0] += 0.55 * k;
      b.rKnee[0] += 0.55 * k;
      b.lHip[0] -= 0.3 * k;
      b.rHip[0] -= 0.3 * k;
      b.spine[0] += 0.14 * k;
      b.head[0] -= 0.08 * k;
      p.hipsY -= 0.075 * k;
    }
    if (this.catchK > 0 && j < 0.03) {
      const u = 1 - this.catchK;
      const k = u < 0.3 ? Math.sin((u / 0.3) * Math.PI * 0.5) : 1 - smooth((u - 0.3) / 0.7);
      // (In the legs: a bend at the waist would fold the body onto the arms taking the ball.)
      b.lKnee[0] += 0.26 * k;
      b.rKnee[0] += 0.26 * k;
      b.lHip[0] -= 0.14 * k;
      b.rHip[0] -= 0.14 * k;
      p.hipsY -= 0.035 * k;
    }
  }

  /** Additive reactions on top of the authored pose: pumping arms, the plant on a cut, the hop-stop. */
  private kineticPose(p: Pose) {
    if (!GROUNDED_STATES.has(this.state)) return;
    const b = p.bones;
    // Braking: the legs brace out in front while the hips flex and keep the chest tall (the frame
    // doesn't tip back as a block). (The eyes are kept level by torsoStep.)
    const brace = this.pitch < 0 ? -this.pitch * 0.65 : 0;
    b.spine[0] += brace;
    if (!GAZE_STATES.has(this.state)) b.head[0] -= (this.pitch + brace) * 0.8;
    // A turning load goes into the legs: the inside knee sinks and takes it, the hips drop a little.
    const load = Math.max(-1, Math.min(1, this.shift / 0.08));
    if (Math.abs(load) > 0.01) {
      const inKnee = load > 0 ? 'rKnee' : 'lKnee';
      const outKnee = load > 0 ? 'lKnee' : 'rKnee';
      b[inKnee][0] += 0.32 * Math.abs(load);
      b[outKnee][0] += 0.12 * Math.abs(load);
      p.hipsY -= 0.04 * Math.abs(load);
    }
    // Driving forward: lower, longer, arms pumping harder.
    if (this.drive > 0.01) {
      const d = this.drive;
      b.spine[0] += 0.1 * d;
      const s = Math.sin(this.phase);
      if (this.state === 'run') {
        b.lShoulder[0] += 0.3 * s * d;
        b.rShoulder[0] -= 0.3 * s * d;
      }
      p.hipsY -= 0.03 * d;
    }
    if (this.plant > 0.01) {
      const k = Math.sin(Math.PI * this.plant) * 0.6 + this.plant * 0.4;
      const side = this.plantSide;
      // The outside leg (away from the new direction) reaches wide and takes the load; the inside knee sinks.
      const outHip = side > 0 ? 'lHip' : 'rHip';
      const outKnee = side > 0 ? 'lKnee' : 'rKnee';
      const inKnee = side > 0 ? 'rKnee' : 'lKnee';
      b[outHip][2] += (side > 0 ? -1 : 1) * 0.32 * k;
      b[outKnee][0] += 0.3 * k;
      b[inKnee][0] += 0.45 * k;
      // Shoulders and eyes turn into the cut ahead of the hips.
      b.chest[1] += side * 0.3 * k;
      b.head[1] += side * 0.3 * k;
      p.hipsYaw -= side * 0.12 * k;
      p.hipsY -= 0.08 * k;
    }
    if (this.settle > 0.01) {
      const u = 1 - this.settle;
      // A small hop into the stop, then the knees absorb it and the feet are set wide.
      const hop = u < 0.3 ? Math.sin((Math.PI * u) / 0.3) * 0.035 : 0;
      const sink = Math.sin(Math.PI * u);
      p.jump += hop;
      p.hipsY -= 0.09 * sink;
      b.lKnee[0] += 0.45 * sink;
      b.rKnee[0] += 0.45 * sink;
      b.lHip[0] -= 0.25 * sink;
      b.rHip[0] -= 0.25 * sink;
      b.lHip[2] -= 0.08 * this.settle;
      b.rHip[2] += 0.08 * this.settle;
      b.spine[0] += 0.12 * sink;
    }
  }

  /**
   * The torso as a chain, not a block, on top of the authored pose: the pelvis drops over the swinging
   * leg (the thighs stay where they are), the spine bends back against it and twists against the
   * stride, dips at each footstrike, takes the part of an acceleration lean the ankles don't and
   * carries the upper body's own momentum (sway, fold); the head and chest lead into a turn; and the
   * neck holds the eyes level and on the play however the trunk is bent.
   */
  private torsoStep(dt: number) {
    const B = this.bones;
    const grounded = GROUNDED_STATES.has(this.state) && this.current.jump < 0.03 ? 1 : 0;
    this.gazeW += ((GAZE_STATES.has(this.state) ? 1 : 0) - this.gazeW) * Math.min(1, dt * 6);
    const gw = this.gazeW;
    const g = grounded * this.moveBlend;
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    // Pelvis: drops on the side of the swinging leg (the left swings forward through phase 0).
    const list = 0.065 * g * c;
    if (Math.abs(list) > 1e-5) {
      _tq.copy(this.hips.quaternion);
      this.hips.rotation.z += list;
      // (Thighs held where they were: only the pelvis tips.)
      _tq2.copy(this.hips.quaternion).invert().multiply(_tq);
      B.lHip.quaternion.premultiply(_tq2);
      B.rHip.quaternion.premultiply(_tq2);
    }
    const lean = this.pitch * (1 - PLANK);
    // Lumbar takes most of the list back out, the thoracic the rest; sway and fold ride on both.
    B.spine.rotation.z += -0.7 * list + 0.4 * this.sway;
    B.spine.rotation.x += 0.5 * lean + 0.35 * this.fold;
    B.chest.rotation.z += -0.2 * list + 0.6 * this.sway;
    // A small dip of the chest as each foot lands, and the shoulders turning against the hips.
    B.chest.rotation.x += 0.5 * lean + 0.65 * this.fold + 0.035 * g * Math.max(0, -Math.cos(2 * this.phase));
    B.chest.rotation.y += -s * 0.06 * g;
    // Breathing lifts the chest (harder when winded).
    B.chest.rotation.x -= grounded * Math.sin(this.breathPh) * (0.012 + 0.02 * this.exert);
    if (gw > 0.001) {
      // Eyes level: undo the trunk's pitch and roll at the neck (a little forward pitch is let
      // through, more when down in a stance), split over the neck and the head.
      _tq.copy(this.hips.quaternion).multiply(B.spine.quaternion).multiply(B.chest.quaternion);
      _tf.set(0, 0, 1).applyQuaternion(_tq);
      const pt = Math.asin(Math.max(-1, Math.min(1, -_tf.y)));
      _tf.set(1, 0, 0).applyQuaternion(_tq);
      const rt = Math.asin(Math.max(-1, Math.min(1, _tf.y)));
      const allow = this.state === 'dribble' || this.state === 'defense' || this.state === 'idleBall' ? 0.14 : 0.05;
      const cp = gw * 0.85 * (pt - allow);
      const cr = gw * 0.85 * rt;
      B.neck.rotation.x -= 0.45 * cp;
      B.head.rotation.x -= 0.55 * cp;
      B.neck.rotation.z -= 0.45 * cr;
      B.head.rotation.z -= 0.55 * cr;
    }
    this.lookStep(dt, gw);
  }

  /**
   * Eyes on the play: the head (and a little of the chest) turns to what he is watching, with now and
   * then a quick glance at something else.
   *
   * The eyes are aimed in the world, not on the body: when the body turns under them they stay on
   * what they are looking at (the neck turns the other way), and are only carried round when the
   * neck can turn no further. Into a turn they lead: they go at once to where the body is turning
   * (headingGoal), faster than the body turns, and the shoulders and then the hips follow them
   * round, the way a player looks where he is going before he goes there. Beyond what the neck can
   * turn they hold at the limit on the side he is turning to.
   */
  private lookStep(dt: number, gw: number) {
    const B = this.bones;
    this.glanceT -= dt;
    if (this.glanceT <= 0) {
      if (this.glanceOn > 0) {
        this.glanceOn = 0;
        this.glanceT = 2 + Math.random() * 3.5;
      } else {
        this.glanceOn = 1;
        this.glanceT = 0.45 + Math.random() * 0.5;
      }
    }
    const tgt = this.glanceOn > 0 && this.lookAlt ? this.lookAlt : this.lookAt;
    this.lookW += ((tgt ? gw : 0) - this.lookW) * Math.min(1, dt * 5);
    const yaw = this.root.rotation.y;
    _tq.copy(this.hips.quaternion).multiply(B.spine.quaternion).multiply(B.chest.quaternion);
    _tf.set(0, 0, 1).applyQuaternion(_tq);
    const chestW = yaw + Math.atan2(_tf.x, _tf.z);
    // What is left of the turn the body is making: what the caller says, else a guess from how fast it is turning.
    const left = this.headingGoal !== null ? wrapPi(this.headingGoal - yaw) : Math.max(-0.6, Math.min(0.6, this.yawRate * 0.08));
    const turning = smoothRange(0.15, 0.6, Math.abs(left)) * gw;
    let want = chestW;
    let pT = 0;
    if (tgt) {
      const dx = tgt.x - this.root.position.x;
      const dz = tgt.z - this.root.position.z;
      want = Math.atan2(dx, dz);
      const eye = this.h * J.head + this.current.hipsY + this.current.jump;
      const dist = Math.max(0.4, Math.hypot(dx, dz));
      pT = Math.max(-0.4, Math.min(0.55, Math.atan2(eye - tgt.y, dist) - 0.06));
    }
    // Into a turn: to where he is going (the ball or the basket is usually there too).
    if (turning > 0) want += wrapPi(yaw + left - want) * turning;
    // Beyond what the neck can turn: the limit, on the side he is turning to; else the side it is
    // on, or, right behind him, the side he already looks to (rather than flipping sides).
    const LIM = 1.4;
    const rel = wrapPi(want - chestW);
    if (Math.abs(rel) > LIM) {
      const side = Math.abs(left) > 0.15 ? Math.sign(left) : Math.abs(rel) > 2.7 ? Math.sign(this.lookYaw || rel) : Math.sign(rel);
      want = chestW + side * LIM;
    }
    if (!this.lookInit) {
      this.lookInit = true;
      this.lookWorld = want;
      this.lookWorldV = 0;
    }
    // Quick into a turn (well ahead of the body, which turns at up to 16 rad/s), easy otherwise; a
    // moment to get going either way, so the head never jerks.
    const d = wrapPi(want - this.lookWorld);
    const rate = 7 + 15 * turning;
    const cap = 6 + 16 * turning;
    const v = Math.max(-cap, Math.min(cap, d * rate));
    this.lookWorldV += (v - this.lookWorldV) * Math.min(1, dt * 35);
    this.lookWorld = wrapPi(this.lookWorld + this.lookWorldV * dt);
    // (Held to what the neck can do: past it, the body carries the head round.)
    let ry = wrapPi(this.lookWorld - chestW);
    if (Math.abs(ry) > LIM + 0.05) {
      ry = Math.sign(ry) * (LIM + 0.05);
      this.lookWorld = wrapPi(chestW + ry);
    }
    this.lookYaw = ry;
    const K = 70;
    const C = 2 * Math.sqrt(K);
    this.lookPitchV += ((pT - this.lookPitch) * K - this.lookPitchV * C) * dt;
    this.lookPitch += this.lookPitchV * dt;
    if (gw < 0.001) return;
    // (With nothing to look at and nowhere to turn to, `want` is straight ahead and this settles to 0.)
    const ly = ry * gw;
    const lp = this.lookPitch * this.lookW;
    // With the ball in his hands the chest stays square to it (a twist would carry the torso into
    // the arms holding it): the neck and head take the whole turn. Into a turn the shoulders go
    // round ahead of the hips too.
    this.lookChest += ((this.hold || this.dribbling ? 0 : 1) - this.lookChest) * Math.min(1, dt * 8);
    const cs = (0.18 + 0.1 * turning) * this.lookChest;
    B.chest.rotation.y += cs * ly;
    B.neck.rotation.y += (0.42 - cs * 0.45) * ly;
    B.head.rotation.y += (0.58 - cs * 0.55) * ly;
    B.neck.rotation.x += 0.4 * lp;
    B.head.rotation.x += 0.6 * lp;
  }

  /** Advance the dribble and put the dribbling hand on the ball. */
  private dribbleStep(dt: number) {
    this.dribbleBounce = false;
    const on = this.dribbling && this.state === 'dribble' && this.switchFrom === null && this.current.jump < 0.05;
    this.dribOn = on;
    if (!on) {
      this.dribbleWeight = 0;
      this.dribInit = false;
      this.dribInFlight = false;
      return;
    }
    // (The hand goes straight to it: the arm limiter makes the move a real arm's.)
    this.dribbleWeight = 1;
    const h = this.h;
    const hand = this.handedness;
    const side = hand > 0 ? 'r' : 'l';
    const m = this.moveBlend;
    this.root.updateMatrixWorld(true);
    // Where the ball goes, in the body frame: outside the hip on the ball side, further out front when running.
    const lat = hand * 0.195 * h;
    const fwd = (0.115 + 0.09 * m) * h;
    const sh = this.root.worldToLocal(this.bones[`${side}Shoulder`].getWorldPosition(_v));
    const elbow = this.bones[`${side}Elbow`].position.length();
    const anchor = this.rHand.position;
    const reach = elbow + Math.hypot(this.bones[`${side}Wrist`].position.length() - anchor.y, anchor.z);
    const hd = Math.hypot(lat - sh.x, fwd - sh.z);
    const drop = Math.sqrt(Math.max(0.01, (0.95 * reach) ** 2 - hd * hd));
    // Heights follow the shoulders: a low, crouched dribble is a lower, quicker dribble.
    const topT = sh.y - 0.5 * drop;
    const relT = sh.y - 0.93 * drop;
    let starting = false;
    if (!this.dribInit) {
      // A dribble starts with the hand on top of the ball; after a hand switch, with the new hand
      // meeting it on its way up from the floor.
      this.dribbleU = 0;
      this.dribTop = topT;
      this.dribRel = relT;
      this.dribInit = true;
      starting = true;
    }
    const ks = Math.min(1, dt * 7);
    this.dribTop += (topT - this.dribTop) * ks;
    this.dribRel += (relT - this.dribRel) * ks;
    const params: DribbleParams = {
      palmTop: this.dribTop,
      palmRelease: Math.min(this.dribRel, this.dribTop - 0.12),
      palmCatch: this.dribTop - 0.45 * (this.dribTop - this.dribRel),
      push: 0.1 - 0.022 * m,
      cushion: 0.095 - 0.015 * m,
    };
    const tm = dribbleTiming(params);
    this.dribParams = params;
    this.dribTiming = tm;
    if (starting && this.wasSwitch) this.dribbleU = (params.push + tm.down + tm.up) / tm.period - dt / tm.period;
    const u0 = this.dribbleU;
    // (While a ball picked up from far off is carried to where the dribble starts, the dribble waits.)
    const carrying = !starting && this.entryCarry && this.entryT + dt < this.entryDur;
    let u1 = carrying ? u0 : u0 + dt / tm.period;
    if (u0 < tm.bounceAt && u1 >= tm.bounceAt) this.dribbleBounce = true;
    if (u1 >= 1) u1 -= 1;
    this.dribbleU = u1;
    const smp = dribbleAt(params, tm, u1);
    this.dribInFlight = !smp.contact;
    if (starting) {
      // Picked up from where the ball is (in his hands, or coming up into the new hand after a
      // switch): hand and ball ease from there onto the dribble by the time it is let go.
      this.entryOff.set(0, 0, 0);
      if (this.ballAtValid) {
        this.root.worldToLocal(this.entryOff.copy(this.ballAt)).sub(_v.set(lat, smp.ball, fwd));
        this.entryOff.clampLength(0, 0.8);
      }
      const tau = (((u1 % 1) + 1) % 1) * tm.period;
      // (Eased over the push and the way down: the ball lands where the dribble has it, not sooner.
      // From further off, overhead or behind him, it is first brought to where the push starts.)
      const far = this.entryOff.length();
      this.entryCarry = far > 0.25 && smp.contact && tau < params.push;
      this.entryDur = this.entryCarry
        ? Math.max(0.15, far / 2.5)
        : Math.max(0.2, (tau < params.push ? params.push - tau : tm.period - tau + params.push) + tm.down);
      this.entryT = 0;
    } else this.entryT += dt;
    const ew = this.entryT < this.entryDur ? 1 - smooth(this.entryT / this.entryDur) : 0;
    this.entryW = ew;
    if (starting) {
      this.entryBallPending = this.ballAtValid;
      this.entryBall.set(0, 0, 0);
    }
    this.dribContact = smp.contact;
    this.dribFlight = smp.flight;
    this.dribBounceFrac = tm.down / Math.max(1e-3, tm.down + tm.up);
    this.dribDown = tm.down;
    if (starting) {
      this.flightOff.set(0, 0, 0);
      this.flightVel.set(0, 0, 0);
      this.bounceOff.set(0, 0, 0);
      this.dribWasContact = false;
    }
    this.root.localToWorld(this.dribPlanBall.set(lat, smp.ball, fwd).addScaledVector(this.entryOff, ew));
    // A stride or a hard cut can bring a leg into its path: it goes round the leg, never through.
    _dv.copy(this.dribPlanBall);
    this.ballDepth(this.dribPlanBall, BALL_R, true);
    _dv.subVectors(this.dribPlanBall, _dv);
    // The palm sits on top of the ball while in contact; in flight it follows its own path above it.
    // (dribPlanPalm is where the palm would be on the ball, for the ball to be put under the palm as drawn.)
    this.root.localToWorld(this.dribPlanPalm.set(lat, smp.palm, fwd).addScaledVector(this.entryOff, ew)).add(_dv);
    if (!smp.contact) _w.subVectors(this.dribPlanPalm, _dv);
    else _w.copy(this.dribPlanPalm);
    this.reachArm(side, _w, smp.wrist, this.dribbleWeight);
  }

  /**
   * The dribbled ball, once the arms are final: in contact it is under the palm as drawn (so it is
   * never out of the hand while the hand has it, however the arm was slowed or held off the body);
   * in flight it goes on from wherever it left the hand, onto the dribble's own path by the floor.
   */
  private finishDribble(dt: number) {
    if (!this.dribOn) {
      this.dribWasContact = false;
      return;
    }
    const side = this.handedness > 0 ? 'r' : 'l';
    // Under the palm as drawn, and where the dribble has it, in his own frame.
    const att = this.root.worldToLocal(this.handWorld(_fa, side).add(_w.subVectors(this.dribPlanBall, this.dribPlanPalm)));
    const plan = this.root.worldToLocal(_fp.copy(this.dribPlanBall));
    const b = this.dribbleBall;
    if (this.entryBallPending) {
      // (The hand that takes it may not be on it yet: the ball goes from where it was into it.)
      this.root.worldToLocal(this.entryBall.copy(this.ballAt)).sub(att).clampLength(0, 1);
      this.entryBallPending = false;
    }
    if (this.entryW > 0) att.addScaledVector(this.entryBall, this.entryW);
    if (this.dribContact) {
      b.subVectors(att, plan);
      // (How fast it is leaving that path, for the ball to carry on with when it is let go.)
      if (this.dribWasContact && dt > 0) this.flightVel.subVectors(b, this.flightOff).divideScalar(dt).clampLength(0, 3);
      else this.flightVel.set(0, 0, 0);
      this.flightOff.copy(b);
      this.flightT = 0;
      b.copy(att);
    } else {
      const bf = Math.max(0.05, this.dribBounceFrac);
      if (this.dribFlight < bf) {
        // Down: it goes on from the hand as it was let go (where and how fast) to the floor, where
        // the push sends it: a hand pushed further out sends it further out.
        // (Timed from the last frame it was in the hand, so it goes on at the hand's speed.)
        this.flightT += dt;
        const T = this.flightT + (this.dribDown * (bf - this.dribFlight)) / bf;
        const t = this.flightT / Math.max(1e-3, T);
        const t2 = t * t;
        const t3 = t2 * t;
        const o1 = this.bounceOff.copy(this.flightVel).multiplyScalar(0.5 * T).add(this.flightOff);
        o1.y = 0;
        o1.clampLength(0, 0.35);
        b.copy(this.flightOff).multiplyScalar(2 * t3 - 3 * t2 + 1);
        b.addScaledVector(this.flightVel, T * (t3 - 2 * t2 + t));
        b.addScaledVector(o1, 3 * t2 - 2 * t3).add(plan);
      } else {
        // Up: off the floor into the hand, wherever the hand is.
        const k = smooth(Math.min(1, (this.dribFlight - bf) / Math.max(0.05, 1 - bf)));
        b.copy(plan).addScaledVector(this.bounceOff, 1 - k).addScaledVector(att.sub(plan), k);
      }
    }
    this.root.localToWorld(b);
    this.ballDepth(b, BALL_R, true);
    this.dribWasContact = this.dribContact;
  }

  /**
   * Two-bone IK: set the shoulder (pitch + spread), elbow and wrist of one arm so its palm anchor
   * reaches `target` (world), blended over the current pose by `w`.
   */
  private reachArm(side: 'l' | 'r', target: THREE.Vector3, wrist: number, w: number, roll = 0, guard = true) {
    const B = this.bones;
    const sh = B[`${side}Shoulder`];
    const el = B[`${side}Elbow`];
    const wr = B[`${side}Wrist`];
    const chest = sh.parent!;
    const d = chest.worldToLocal(_v.copy(target)).sub(sh.position);
    if (guard) this.clearReach(sh.position, d);
    const anchor = side === 'r' ? this.rHand.position : this.lHand.position;
    const cw = Math.cos(wrist);
    const sw = Math.sin(wrist);
    // The palm anchor in the forearm frame: rolled about the hand's long axis, then flexed.
    const azr = anchor.z * Math.cos(roll);
    const ex = wr.position.x + anchor.x + anchor.z * Math.sin(roll);
    const ey = wr.position.y + anchor.y * cw - azr * sw;
    const ez = wr.position.z + anchor.y * sw + azr * cw;
    const ax = el.position.x;
    const ay = el.position.y;
    const az = el.position.z;
    const dist = d.length();
    // Elbow: the distance shoulder→palm grows monotonically as the elbow straightens.
    let lo = -2.5;
    let hi = 0;
    let px = 0;
    let py = 0;
    let pz = 0;
    for (let i = 0; i < 18; i++) {
      const th = (lo + hi) / 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      px = ax + ex;
      py = ay + ey * c - ez * s;
      pz = az + ey * s + ez * c;
      if (Math.hypot(px, py, pz) < dist) lo = th;
      else hi = th;
    }
    const elbowX = (lo + hi) / 2;
    // Shoulder: swing the bent arm so the palm lies along the shoulder→target line, then turn it
    // about that line so the point of the elbow faces where a real one hangs (down, a little out and
    // back). That is one answer for every target, and it moves continuously with the target: the arm
    // never flips between mirror-image solutions from one frame to the next.
    const cur = this.current.bones;
    const dl = d.length();
    if (dl < 1e-6) return;
    _dn.copy(d).divideScalar(dl);
    _qS.setFromUnitVectors(_pH.set(px, py, pz).normalize(), _dn);
    const out = side === 'r' ? 1 : -1;
    // The point of the elbow and where it should face, both square to the line. (The way the elbow
    // sticks out from the shoulder→palm line: square to the line in the arm's own bending plane, so
    // it is there however far the elbow bends. The back of the upper arm would do for an open arm,
    // but folded up it comes round to lie along the line and the arm would flip over.)
    _pE.crossVectors(_X, _pH).applyQuaternion(_qS);
    _pE.addScaledVector(_dn, -_pE.dot(_dn));
    _pP.set(out * 0.8, -1, -0.3);
    _pP.addScaledVector(_dn, -_pP.dot(_dn));
    // (Reaching straight down that way it goes out to the side.)
    _pO.set(out, 0, 0);
    _pO.addScaledVector(_dn, -_pO.dot(_dn));
    _pP.addScaledVector(_pO, 0.25);
    if (_pE.lengthSq() > 1e-10 && _pP.lengthSq() > 1e-10) {
      const turn = Math.atan2(_dn.dot(_pX.crossVectors(_pE, _pP)), _pE.dot(_pP));
      _qS.premultiply(_qT.setFromAxisAngle(_dn, turn));
    }
    const blend = (k: 'lShoulder' | 'rShoulder' | 'lElbow' | 'rElbow' | 'lWrist' | 'rWrist', v: [number, number, number]) => {
      const c = cur[k];
      c[0] += (v[0] - c[0]) * w;
      c[1] += (v[1] - c[1]) * w;
      c[2] += (v[2] - c[2]) * w;
      B[k].rotation.set(c[0], c[1], c[2]);
    };
    // An elbow tucked into the side: swing it out round the shoulder→hand line (the hand stays put).
    _qE.setFromEuler(_eu.set(elbowX, 0, 0, el.rotation.order));
    _qW.setFromEuler(_eu.set(wrist, roll, 0, wr.rotation.order));
    _ax.copy(d);
    if (_ax.lengthSq() > 1e-8) this.swivelClear(side, _qS, _qE, _qW, _ax.normalize());
    const cs = cur[`${side}Shoulder`];
    slerpEuler(cs, _qS, w, sh.rotation.order);
    sh.rotation.set(cs[0], cs[1], cs[2]);
    blend(`${side}Elbow`, [elbowX, 0, 0]);
    blend(`${side}Wrist`, [wrist, roll, 0]);
  }

  /**
   * A hand target the arm could only reach through the chest (across the body, or tight against it):
   * bring it forward until the straight shoulder→hand line clears the torso. `d` is the target
   * relative to the shoulder `S` (chest-local) and is changed in place.
   */
  private clearReach(S: THREE.Vector3, d: THREE.Vector3) {
    const h = this.h;
    const r = 0.032 * this.limbBulk;
    for (let k = 0; k < 16; k++) {
      const len = d.length();
      if (len < 1e-6) return;
      let blocked = false;
      for (const s of [0.09, 0.13, 0.18, 0.24, 0.3, 0.36]) {
        const t = (s * h) / len;
        if (t > 1) break;
        if (this.torsoDepth(_pT.copy(d).multiplyScalar(t).add(S), r) > 0.002) {
          blocked = true;
          break;
        }
      }
      if (!blocked && this.torsoDepth(_pT.copy(d).add(S), 0.02) > 0.002) blocked = true;
      if (!blocked) return;
      d.z += 0.02 * h;
    }
  }

  /**
   * How deep (metres) one arm goes into the torso, for a shoulder / elbow / wrist rotation (local
   * quaternions): spheres the thickness of the arm mesh along the upper arm, the forearm and the hand,
   * against the jersey surface (the torso's rings, in whichever of the chest / spine / hips frames
   * they hang off, up through the base of the neck). Up by the shoulder the arm grows out of the
   * armhole and meets the side at the armpit, so there it only counts where it goes in anywhere else
   * (across the chest, into the neck).
   */
  private armDepth(side: 'l' | 'r', qS: THREE.Quaternion, qE: THREE.Quaternion, qW: THREE.Quaternion): number {
    const B = this.bones;
    const sh = B[`${side}Shoulder`];
    const el = B[`${side}Elbow`];
    const wr = B[`${side}Wrist`];
    const anchor = side === 'r' ? this.rHand.position : this.lHand.position;
    const S = sh.position;
    _pE.copy(el.position).applyQuaternion(qS).add(S);
    _q2.copy(qS).multiply(qE);
    _pW.copy(wr.position).applyQuaternion(_q2).add(_pE);
    _q2.multiply(qW);
    _pA.copy(anchor).applyQuaternion(_q2).add(_pW);
    const lb = this.limbBulk;
    let worst = 0;
    // (A modelled body's upper arm lies against its side, as a real one does: that much is not "in the body".)
    const soft = this.modelType ? 0.013 * this.h : 0;
    for (const [t, r] of UPPER_ARM) worst = Math.max(worst, this.torsoDepth(_pT.lerpVectors(S, _pE, t), r * lb, t < 0.55) - (t < 0.95 ? soft : 0));
    for (const [t, r] of FOREARM) worst = Math.max(worst, this.torsoDepth(_pT.lerpVectors(_pE, _pW, t), r * lb));
    worst = Math.max(worst, this.torsoDepth(_pA, 0.022));
    return worst;
  }

  /** The trunk's cross-section at height `y` (units of height): the model's own, or the built-in jersey's. */
  private torsoRing(y: number): { rx: number; rz: number; cz: number } {
    const yc = Math.min(0.86, Math.max(0.42, y));
    return this.modelType ? bodyTorso(this.modelType, yc) : jerseyProfile(yc, this.bulk);
  }

  /** Distance from a point on the trunk to the edge of the armhole (negative inside it). */
  private armhole(x: number, y: number): number {
    return this.modelType ? bodyArmhole(this.modelType, x, y) : armholeDistance(x, y, this.bulk);
  }

  /**
   * Depth (metres) of a limb sphere (centre chest-local, radius height-normalised) inside the torso.
   * With `armhole`, a sphere that meets the surface inside an armhole (or the armpit just under it)
   * doesn't count.
   */
  private torsoDepth(p: THREE.Vector3, r: number, armhole = false): number {
    const h = this.h;
    const B = this.bones;
    _tv.copy(p);
    let y = _tv.y / h + J.chest;
    if (y < J.chest) {
      _tv.applyQuaternion(B.chest.quaternion).add(B.chest.position);
      y = _tv.y / h + J.spine;
      if (y < J.spine) {
        _tv.applyQuaternion(B.spine.quaternion).add(B.spine.position);
        y = _tv.y / h + J.hips;
      }
    }
    // Down to the hips, and up past the jersey's top through the base of the neck.
    if (y > 0.9 || y < 0.4) return 0;
    const ring = this.torsoRing(y);
    const ax = ring.rx + r + 0.004;
    const az = ring.rz + r + 0.004;
    const x = _tv.x / h;
    const z = _tv.z / h - ring.cz;
    const f = Math.pow(Math.abs(x) / ax, TORSO_N) + Math.pow(Math.abs(z) / az, TORSO_N);
    if (f >= 1) return 0;
    const k = Math.pow(f, 1 / TORSO_N);
    // Where on the surface the sphere comes through (along the ray from the ring's centre).
    if (armhole && k > 1e-3 && this.armhole((x / k) * (ring.rx / ax), y) < (y < 0.77 ? 0.012 : 0)) return 0;
    return (1 - k) * Math.min(ax, az) * h;
  }

  /**
   * Move an arm out of the body: first swing the elbow round the shoulder→hand line (`axis`,
   * chest-local), which leaves the hand where it is; if that can't clear it and `open` is set, also
   * open the arm out from the side. Updates the shoulder rotation `qS`; true if it changed.
   */
  private clearArm(side: 'l' | 'r', qS: THREE.Quaternion, qE: THREE.Quaternion, qW: THREE.Quaternion, axis: THREE.Vector3, open: boolean): boolean {
    const d0 = this.armDepth(side, qS, qE, qW);
    let best = d0;
    if (best <= 0) return false;
    let bestPhi = 0;
    search: for (let k = 1; k <= 11; k++) {
      for (const sgn of [1, -1]) {
        const phi = sgn * k * 0.12;
        _qT.setFromAxisAngle(axis, phi).multiply(qS);
        const d = this.armDepth(side, _qT, qE, qW);
        if (d < best - 1e-5) {
          best = d;
          bestPhi = phi;
        }
        if (d <= 0) break search;
      }
    }
    // (Only a swing that gets it out, or most of the way: a near-straight arm turned about its own
    // line hardly moves, and would just be left twisted.)
    if (best > 0 && best > d0 * 0.5) {
      best = d0;
      bestPhi = 0;
    }
    if (bestPhi !== 0) qS.premultiply(_qT.setFromAxisAngle(axis, bestPhi));
    if (best > 0 && open) {
      // Swing the whole arm out: away from the side (about the chest's forward axis), round to the
      // front (about its up axis; brings an arm across the body forward of it), raised forward or
      // back. The smallest swing that clears it wins.
      const out = side === 'r' ? 1 : -1;
      _qO.copy(qS);
      let bestK = 99;
      for (const [axis, sgn] of [[_Z, out], [_Y, out], [_X, -1], [_X, 1], [_Y, -out]] as const) {
        for (let k = 1; k <= 30 && k < bestK; k++) {
          _qT.setFromAxisAngle(axis, sgn * k * 0.05).multiply(_qO);
          const d = this.armDepth(side, _qT, qE, qW);
          if (d < best - 1e-5 || (d <= 0 && k < bestK)) {
            best = d;
            qS.copy(_qT);
            if (d <= 0) bestK = k;
          }
          if (d <= 0) break;
        }
      }
    }
    return true;
  }

  /**
   * The IK's own guard: an elbow that would be in the body is swung out round the shoulder→hand
   * line (the hand stays put). It holds a swing it has made for as long as it is needed, letting it
   * go gradually, and only ever moves it as far as it has to: an arm grazing the body is not flicked
   * out and back from one frame to the next.
   */
  private swivelClear(side: 'l' | 'r', qS: THREE.Quaternion, qE: THREE.Quaternion, qW: THREE.Quaternion, axis: THREE.Vector3) {
    const prev = this.swivAt[side] >= this.tick - 1 ? this.swiv[side] : 0;
    this.swivAt[side] = this.tick;
    const step = 3 * this.dtNow;
    const relax = prev - Math.max(-step, Math.min(step, prev));
    const depthAt = (phi: number) => this.armDepth(side, _qT.setFromAxisAngle(axis, phi).multiply(qS), qE, qW);
    const dRelax = depthAt(relax);
    let phi = relax;
    if (dRelax > 0) {
      // Nearest to where it was that gets it out; failing that, the deepest-reaching gain, if it is
      // worth it (it gets out most of the way).
      let best = dRelax;
      let bestPhi = relax;
      let found = false;
      for (let k = 0; k <= 26 && !found; k++) {
        for (const sgn of k === 0 ? [1] : [1, -1]) {
          const p = prev + sgn * k * 0.12;
          if (Math.abs(p) > 2.6) continue;
          const d = depthAt(p);
          if (d <= 0) {
            bestPhi = p;
            best = 0;
            found = true;
            break;
          }
          if (d < best - 1e-5) {
            best = d;
            bestPhi = p;
          }
        }
      }
      phi = found || best <= dRelax * 0.5 ? bestPhi : relax;
    }
    this.swiv[side] = phi;
    if (phi !== 0) qS.premultiply(_qT.setFromAxisAngle(axis, phi));
  }

  /** After the whole pose: any arm still in the body is swung (and if need be opened) clear of it. */
  private clearArms() {
    const B = this.bones;
    for (const side of ['l', 'r'] as const) {
      const sh = B[`${side}Shoulder`];
      const el = B[`${side}Elbow`];
      const wr = B[`${side}Wrist`];
      _qS.copy(sh.quaternion);
      // Hand position (chest-local), for the swing axis.
      const anchor = side === 'r' ? this.rHand.position : this.lHand.position;
      _pE.copy(el.position).applyQuaternion(_qS).add(sh.position);
      _q2.copy(_qS).multiply(el.quaternion);
      _pW.copy(wr.position).applyQuaternion(_q2).add(_pE);
      _q2.multiply(wr.quaternion);
      _ax.copy(anchor).applyQuaternion(_q2).add(_pW).sub(sh.position);
      if (_ax.lengthSq() < 1e-8) continue;
      _ax.normalize();
      // Each pass swings from where the last left it, so a stubborn arm gets a combined swing.
      let moved = false;
      for (let pass = 0; pass < 3 && this.clearArm(side, _qS, el.quaternion, wr.quaternion, _ax, true); pass++) moved = true;
      if (!moved) continue;
      sh.quaternion.copy(_qS);
      const c = this.current.bones[`${side}Shoulder`];
      const [x, y, z] = nearEuler(sh.rotation.x, sh.rotation.y, sh.rotation.z, c);
      c[0] = x;
      c[1] = y;
      c[2] = z;
    }
  }

  /**
   * Keep a ball (centre `p`, world, radius `r` metres) out of the body: the torso, from the hips to
   * the base of the neck (the jersey's rings, in whichever of the chest / spine / hips frames they
   * hang off), and the legs (thigh and shin capsules). With `apply`, `p` is moved out to the surface
   * it went in through and `n` (if given) gets the outward normal (`legs` false: the torso only).
   * Returns how deep it was (m, 0 = clear); `ballPart` says where.
   */
  ballDepth(p: THREE.Vector3, r: number, apply = false, n?: THREE.Vector3, legs = true): number {
    const h = this.h;
    const B = this.bones;
    this.root.updateMatrixWorld(true);
    let worst = 0;
    _bp0.copy(p);
    // Torso.
    for (const [bone, base, lo] of [
      [B.chest, J.chest, J.chest],
      [B.spine, J.spine, J.spine],
      [B.hips, J.hips, 0.4],
    ] as const) {
      bone.worldToLocal(_bp.copy(p));
      const y = _bp.y / h + base;
      if (y > 0.9) break;
      if (y < lo) continue;
      const ring = this.torsoRing(y);
      const ax = ring.rx + r / h + 0.003;
      const az = ring.rz + r / h + 0.003;
      let x = _bp.x / h;
      let z = _bp.z / h - ring.cz;
      const f = Math.pow(Math.abs(x) / ax, TORSO_N) + Math.pow(Math.abs(z) / az, TORSO_N);
      if (f < 1) {
        const k = Math.pow(f, 1 / TORSO_N);
        worst = (1 - k) * Math.min(ax, az) * h;
        this.ballPart = 'torso';
        if (apply) {
          if (k < 1e-3) z = az;
          else {
            x /= k;
            z /= k;
          }
          _bp.x = x * h;
          _bp.z = (z + ring.cz) * h;
          p.copy(bone.localToWorld(_bp));
        }
      }
      break;
    }
    // Legs.
    const lb = this.limbBulk;
    for (const side of legs ? (['l', 'r'] as const) : []) {
      const hip = B[`${side}Hip`].getWorldPosition(_bA);
      const knee = B[`${side}Knee`].getWorldPosition(_bB);
      const ankle = B[`${side}Ankle`].getWorldPosition(_bC);
      for (const [a, b, ra, rb] of [
        [hip, knee, 0.058, 0.044],
        [knee, ankle, 0.045, 0.026],
      ] as const) {
        _bS.subVectors(b, a);
        const L2 = _bS.lengthSq();
        const t = L2 > 1e-8 ? Math.min(1, Math.max(0, _bp.subVectors(p, a).dot(_bS) / L2)) : 0;
        const c = _bp.copy(a).addScaledVector(_bS, t);
        const need = (ra + (rb - ra) * t) * lb * h + r + 0.004;
        const d = p.distanceTo(c);
        if (d >= need) continue;
        if (need - d > worst) this.ballPart = side + (a === hip ? 'Thigh' : 'Shin');
        worst = Math.max(worst, need - d);
        if (apply) {
          const dir = d > 1e-5 ? _bD.subVectors(p, c).divideScalar(d) : _bD.set(Math.sin(this.root.rotation.y), 0, Math.cos(this.root.rotation.y));
          p.copy(c).addScaledVector(dir, need);
        }
      }
    }
    if (n && apply && worst > 0) {
      n.subVectors(p, _bp0);
      if (n.lengthSq() > 1e-12) n.normalize();
    }
    return worst;
  }

  /** Deepest either arm goes into the torso right now (metres; 0 = clear). For checks and tests. */
  armOverlap(): number {
    const B = this.bones;
    let worst = 0;
    for (const side of ['l', 'r'] as const) worst = Math.max(worst, this.armDepth(side, B[`${side}Shoulder`].quaternion, B[`${side}Elbow`].quaternion, B[`${side}Wrist`].quaternion));
    return worst;
  }

  /**
   * Put a hand on a goal: IK to the palm target, then roll the forearm so the palm faces the goal's
   * normal (solved from this frame's arm, then the IK is re-run for the rolled hand).
   */
  private solveHand(side: 'l' | 'r', g: HandGoal, guard = true) {
    this.reachArm(side, g.target, g.flex, Math.min(1, g.w), this.roll[side], guard);
    const el = this.bones[`${side}Elbow`];
    el.updateWorldMatrix(true, false);
    // Desired palm normal in the forearm frame; the palm normal after roll ψ and flex f is
    // (sin ψ, -cos ψ sin f, cos ψ cos f), so the best ψ is atan2(n.x, -sin f n.y + cos f n.z).
    const q = el.getWorldQuaternion(_q).invert();
    const n = _v.copy(g.normal).applyQuaternion(q);
    const f = g.flex;
    // (The turn nearest where the forearm is now, within how far it can turn: a palm asked to face
    // just past the limit stays at that end rather than flipping round to the other.)
    const r0 = this.roll[side];
    const want = Math.max(-1.9, Math.min(1.9, r0 + wrapPi(Math.atan2(n.x, -Math.sin(f) * n.y + Math.cos(f) * n.z) - r0)));
    const step = 9 * this.dtNow;
    this.roll[side] += Math.max(-step, Math.min(step, (want - r0) * Math.min(1, g.w)));
    this.reachArm(side, g.target, g.flex, Math.min(1, g.w), this.roll[side], guard);
  }

  /** The palm's facing direction (world): the hand's local +Z, where the palm anchor sits. */
  palmNormal(side: 'l' | 'r', out: THREE.Vector3): THREE.Vector3 {
    const wr = this.bones[`${side}Wrist`];
    wr.updateWorldMatrix(true, false);
    return out.set(0, 0, 1).applyQuaternion(wr.getWorldQuaternion(_q)).normalize();
  }

  /** Where the centre of a ball held in this palm is (world): palm anchor + normal * radius * k. */
  palmBall(side: 'l' | 'r', radius: number, out: THREE.Vector3): THREE.Vector3 {
    this.handWorld(out, side);
    return out.addScaledVector(this.palmNormal(side, _w2), radius);
  }

  private applyPose(p: Pose) {
    const b = p.bones;
    const B = this.bones;
    const set = (bone: THREE.Bone, a: number[], ka: number, c?: number[], kc = 1) => {
      bone.rotation.set(a[0] * ka + (c ? c[0] * kc : 0), a[1] * ka + (c ? c[1] * kc : 0), a[2] * ka + (c ? c[2] * kc : 0));
    };
    // Spread the authored torso bend over spine + chest, and the head turn over neck + head.
    set(B.spine, b.spine, 0.55);
    B.spine.rotation.y -= p.hipsYaw;
    set(B.chest, b.spine, 0.45, b.chest);
    set(B.neck, b.head, 0.4, b.neck);
    set(B.head, b.head, 0.6);
    for (const k of ['lShoulder', 'lElbow', 'lWrist', 'rShoulder', 'rElbow', 'rWrist', 'lHip', 'lKnee', 'rHip', 'rKnee'] as const) set(B[k], b[k], 1);
    // The hips shift sideways over the loaded leg; both legs angle back so the feet stay where they are.
    const hh = this.standHipY + p.hipsY;
    const legComp = -Math.atan2(this.shift, hh);
    B.lHip.rotation.z += legComp;
    B.rHip.rotation.z += legComp;
    // Ankles keep the sole flat while grounded and point the toes in the air.
    const air = Math.min(1, Math.max(0, (p.jump - 0.03) / 0.15));
    for (const side of ['l', 'r'] as const) {
      const hip = b[`${side}Hip`];
      const knee = b[`${side}Knee`];
      const extra = b[`${side}Ankle`];
      const flat = -(hip[0] + knee[0]);
      const pitch = flat * (1 - air) + 0.55 * air + extra[0] - this.pitch * PLANK * (1 - air);
      B[`${side}Ankle`].rotation.set(Math.min(0.95, Math.max(-0.75, pitch)), extra[1], -(hip[2] + legComp) * (1 - air) + extra[2]);
    }
    // Forward/back lean is about the feet (tilt the hips forward and slide them so the feet stay put);
    // there is no sideways roll of the frame.
    const pl = this.pitch * PLANK;
    this.hips.rotation.set(pl, p.hipsYaw, 0);
    this.hips.position.set(this.shift, hh * Math.cos(pl) + p.jump, hh * Math.sin(pl));
    this.shadowBlob.scale.setScalar(1 - Math.min(0.6, p.jump * 0.6));
    (this.shadowBlob.material as THREE.MeshBasicMaterial).opacity = 0.25 - Math.min(0.15, p.jump * 0.2);
  }

  /** Lowest point of the sole (world y) for a foot at `A` turned `q`. */
  private soleLow(A: THREE.Vector3, q: THREE.Quaternion): number {
    let low = Infinity;
    for (const p of SOLE) {
      _fP.set(p[0] * this.h, p[1] * this.h, p[2] * this.h).applyQuaternion(q).add(A);
      if (_fP.y < low) low = _fP.y;
    }
    return low;
  }

  /**
   * Feet on the floor: whatever the pose above asks of the legs, no part of a sole goes below the
   * court. A foot on or just over the floor is set down on it, its sole laid flat unless it is
   * meant to be tipped well up (a push-off through the toes, a heel strike), and each leg reaches it
   * by bending or straightening the knee and swinging the thigh (two-bone IK), keeping the foot's own
   * turn. A foot clearly in the air is left alone, with a smooth hand-over between the two.
   */
  private groundFeet() {
    const B = this.bones;
    this.root.updateMatrixWorld(true);
    const floor = this.root.getWorldPosition(_fT).y;
    // (Only standing: mid-stride a foot just over the floor is on its way up or down.)
    const pull = (1 - smooth(Math.min(1, this.vel.length() / 1.2))) * (1 - this.locoW);
    for (const side of ['l', 'r'] as const) {
      this.tiltKeep[side] += (this.tiltWant[side] - this.tiltKeep[side]) * Math.min(1, this.dtNow * 20);
      const hip = B[`${side}Hip`];
      const knee = B[`${side}Knee`];
      const ank = B[`${side}Ankle`];
      const A = ank.getWorldPosition(_fA);
      const qA = ank.getWorldQuaternion(_fqA);
      // Lay a foot that's down flat (pitch and roll), keeping where it points.
      const low0 = this.soleLow(A, qA) - floor;
      const near = low0 <= 0 ? 1 : 1 - smooth(Math.min(1, low0 / 0.04));
      _fU.set(0, 1, 0).applyQuaternion(qA);
      const tilt = Math.acos(Math.max(-1, Math.min(1, _fU.y)));
      const fw = near * (1 - smooth(Math.min(1, Math.max(0, (tilt - 0.12) / 0.3)))) * (1 - this.tiltKeep[side]);
      if (fw > 0.001) {
        _fq.setFromUnitVectors(_fU, _UP).multiply(qA);
        qA.slerp(_fq, fw);
      }
      // Out of the floor on a soft floor (a foot coming down eases onto the court over the last
      // couple of centimetres instead of stopping dead, so the knee takes the landing smoothly);
      // standing, a foot hovering just over it is set down on it.
      const low = this.soleLow(A, qA) - floor;
      const S = 0.02;
      let to = low >= S ? low : S * Math.exp((low - S) / S);
      to *= 1 - pull * (1 - smooth(Math.min(1, to / 0.04)));
      const dy = to - low;
      if (Math.abs(dy) < 1e-5 && fw < 0.001) continue;
      _fT.copy(A);
      _fT.y += dy;
      const H = hip.getWorldPosition(_fH);
      const L1 = knee.position.length();
      const L2 = ank.position.length();
      if (Math.abs(dy) > 1e-5) {
        const d = Math.max(Math.abs(L1 - L2) + 1e-4, Math.min((L1 + L2) * 0.9995, _fT.distanceTo(H)));
        const c = (d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2);
        knee.rotation.x = Math.acos(Math.max(-1, Math.min(1, c)));
        hip.updateMatrixWorld(true);
        // Swing the thigh so the ankle lands on the target.
        _fU.copy(ank.getWorldPosition(_fP)).sub(H).normalize();
        _fP.copy(_fT).sub(H).normalize();
        _fq.setFromUnitVectors(_fU, _fP);
        hip.parent!.getWorldQuaternion(_fqP);
        hip.getWorldQuaternion(_fq2);
        _fq.multiply(_fq2).premultiply(_fqP.invert());
        hip.quaternion.copy(_fq);
        hip.updateMatrixWorld(true);
      }
      // The foot keeps the world turn chosen above.
      knee.getWorldQuaternion(_fq2);
      ank.quaternion.copy(_fq2.invert().multiply(qA));
    }
  }

  /** Height of the body above the floor (jump). */
  get airHeight() {
    return this.current.jump;
  }

  private generatePose(): Pose {
    const p = emptyPose();
    const b = p.bones;
    const t = this.stateTime;
    const m = this.moveBlend;
    const ph = this.phase;
    const hand = this.handedness;
    const R = hand > 0 ? 'rShoulder' : 'lShoulder';
    const RE = hand > 0 ? 'rElbow' : 'lElbow';
    const L = hand > 0 ? 'lShoulder' : 'rShoulder';
    const LE = hand > 0 ? 'lElbow' : 'rElbow';
    const RW = hand > 0 ? 'rWrist' : 'lWrist';
    const LW = hand > 0 ? 'lWrist' : 'rWrist';
    const breathe = Math.sin(this.breathPh) * (0.02 + 0.02 * this.exert);

    const locomotion = (amp: number) => {
      this.locoNow = this.moveBlend > 0.03;
      const s = Math.sin(ph);
      const c = Math.cos(ph);
      // Each leg's own stride (0 = heel strike with the thigh fully forward, stance to toe-off at
      // 0.5, then the swing). The step is not one motion run forwards and back: the heel peels up
      // and the toes push off, the knee folds quickly to lift the foot clear as it comes through,
      // then unfolds more slowly to reach out for the next heel strike, toes up; landing, the knee
      // gives a little as the weight comes on.
      for (const [side, off] of [['l', 0], ['r', Math.PI]] as const) {
        const u = (((ph + off - Math.PI / 2) / (2 * Math.PI)) % 1 + 1) % 1;
        // The thigh (forward +): from the heel strike it goes back steadily under the weight to the
        // toe-off, then drives up through the swing (the knee lifted, so the foot swings through
        // clear of the floor) and settles back a little into the next heel strike.
        // (The drive up keeps enough height at any pace for the foot to come through clear.)
        const lift = Math.min(1, amp / 0.35);
        const c0 = 0.55 * amp;
        const t0 = -0.6 * amp;
        const pk = (0.45 + 0.45 * amp) * lift;
        const th = u < 0.5 ? ease(c0, t0, u / 0.5) : u < 0.86 ? ease(t0, pk, (u - 0.5) / 0.36) : ease(pk, c0, (u - 0.86) / 0.14);
        b[`${side}Hip`] = [-th, 0, side === 'l' ? -0.03 : 0.03];
        // (Overlapping the end of the reach, so the knee turns from straightening to giving smoothly.)
        const load = bump(u, -0.1, 0.15, 0.4) + bump(u, 0.9, 1.15, 1.4);
        // The knee folds quickly at the toe-off, stays folded while the thigh comes through, and
        // unfolds to nearly straight just before the heel strike.
        const swing = u < 0.4 || u > 0.99 ? 0 : u < 0.62 ? bump(u, 0.4, 0.62, 0.84) : u < 0.8 ? 1 : bump(u, 0.61, 0.8, 0.99);
        b[`${side}Knee`] = [0.08 + (0.15 + 0.3 * load) * amp + (0.45 + 0.55 * amp) * lift * swing, 0, 0];
        // The heel peels up and the toes push off; reaching for the heel strike the toes come up.
        const push = bump(u, 0.3, 0.48, 0.6);
        const reach = bump(u, 0.8, 0.96, 1.06) + bump(u, -0.2, -0.04, 0.06);
        b[`${side}Ankle`] = [(0.4 * push - 0.2 * reach) * amp, 0, 0];
        // (Meant: the feet keep these tips rather than being laid flat on the floor.)
        this.tiltWant[side] = Math.max(this.tiltWant[side], Math.max(push, reach) * Math.min(1, amp / 0.25));
      }
      b.spine = [0.08 + 0.22 * amp, 0, 0];
      // The pelvis turns with the stride; the spine takes it out, the shoulders counter-rotate a
      // little against it (driven by the arm swing) and the neck keeps the head pointed straight on.
      p.hipsYaw = s * 0.1 * amp;
      b.chest = [0, -s * 0.07 * amp, 0];
      b.neck = [0, s * 0.07 * amp, 0];
      // Lowest at mid-stance, as the leg under him takes the weight.
      p.hipsY = -0.02 - Math.abs(c) * 0.026 * amp - 0.05 * amp;
    };
    // Arms hang just off the sides (in this rig +z swings the l arm toward the midline, -z the r
    // arm), elbows clear of the waist.
    const idleArms = () => {
      b.lShoulder = [0.05, 0, -0.13];
      b.rShoulder = [0.05, 0, 0.13];
      b.lElbow = [-0.25, 0, 0];
      b.rElbow = [-0.25, 0, 0];
      b.lWrist = [0.12, 0, 0];
      b.rWrist = [0.12, 0, 0];
    };
    const runArms = (amp: number) => {
      const s = Math.sin(ph);
      b.lShoulder = [0.55 * s * amp - 0.3 * amp, 0, -0.17];
      b.rShoulder = [-0.55 * s * amp - 0.3 * amp, 0, 0.17];
      // Loose arms: the elbow closes as the arm comes through and opens behind, the hand trails.
      const c = Math.cos(ph);
      b.lElbow = [-1.0 - 0.3 * amp - 0.22 * amp * Math.max(0, -s), 0, 0];
      b.rElbow = [-1.0 - 0.3 * amp - 0.22 * amp * Math.max(0, s), 0, 0];
      b.lWrist = [0.2 + 0.15 * s * amp + 0.1 * c * amp, 0, 0];
      b.rWrist = [0.2 - 0.15 * s * amp - 0.1 * c * amp, 0, 0];
    };

    switch (this.state) {
      case 'idle': {
        idleArms();
        b.spine = [0.03 + breathe, 0, 0];
        b.head = [0.05 - breathe, Math.sin(t * 0.7) * 0.15, 0];
        b.lKnee = [0.06, 0, 0];
        b.rKnee = [0.06, 0, 0];
        b.lHip = [-0.03, 0, -0.06];
        b.rHip = [-0.03, 0, 0.06];
        p.hipsY = -0.01 + breathe * 0.3;
        if (m > 0.03) {
          locomotion(m);
          runArms(m);
        }
        break;
      }
      case 'idleBall': {
        // Triple threat stance holding the ball at the hip.
        b.spine = [0.18 + breathe, 0, 0];
        b.head = [-0.05, 0, 0];
        b[R] = [-0.45, 0, -hand * 0.25];
        b[RE] = [-1.35, 0, 0];
        b[L] = [-0.4, 0, hand * 0.5];
        b[LE] = [-1.5, 0, 0];
        b[RW] = [-0.35, 0, 0];
        b[LW] = [-0.25, 0, 0];
        b.lHip = [-0.3, 0, -0.18];
        b.rHip = [-0.3, 0, 0.18];
        b.lKnee = [0.55, 0, 0];
        b.rKnee = [0.55, 0, 0];
        p.hipsY = -0.1;
        if (m > 0.03) locomotion(m);
        break;
      }
      case 'run': {
        locomotion(Math.max(0.35, m));
        runArms(Math.max(0.35, m));
        b.head = [-0.1, 0, 0];
        break;
      }
      case 'dribble': {
        const amp = Math.max(0.25, m);
        locomotion(amp);
        b.spine = [0.17 + 0.13 * amp, 0, 0];
        // Dribbling hand pumps with the ball; off hand guards.
        const pump = Math.sin(this.dribblePhase) * 0.5 + 0.5;
        b[R] = [-0.35 - pump * 0.25, 0, -hand * 0.3];
        b[RE] = [-0.55 - pump * 0.55, 0, 0];
        b[RW] = [-0.45 + pump * 0.75, 0, 0];
        // Off arm up and out in front as a bar (-hand·z opens it away from the body).
        b[L] = [-0.6 - 0.15 * amp, 0, -hand * 0.3];
        b[LE] = [-1.35, 0, 0];
        b[LW] = [-0.2, 0, 0];
        b.chest = [0.05, -hand * 0.12, 0];
        p.hipsY -= 0.04;
        break;
      }
      case 'defense': {
        const sway = Math.sin(t * 2.5) * 0.06;
        b.lHip = [-0.5, 0, -0.42];
        b.rHip = [-0.5, 0, 0.42];
        b.lKnee = [0.85, 0, 0];
        b.rKnee = [0.85, 0, 0];
        b.spine = [0.32, sway, 0];
        b.head = [-0.15, -sway, 0];
        // Active hands, arms out wide (in this rig +z swings the l arm toward the midline, -z the r arm):
        // one hand up to contest, the other low in the passing lane, gently trading as the defender sways.
        b.lShoulder = [-0.55 - sway * 2, 0, -0.95];
        b.rShoulder = [-0.3 + sway * 2, 0, 0.95];
        b.lElbow = [-0.75, 0, 0];
        b.rElbow = [-0.55, 0, 0];
        b.lWrist = [-0.3, 0, 0];
        b.rWrist = [-0.3, 0, 0];
        p.hipsY = -0.2;
        if (m > 0.1) {
          // shuffle: smaller leg swing while staying low
          const s = Math.sin(ph * 1.4);
          b.lHip = [-0.45 - s * 0.2 * m, 0, -0.42];
          b.rHip = [-0.45 + s * 0.2 * m, 0, 0.42];
          p.hipsY = -0.17;
        }
        break;
      }
      case 'shoot': {
        // 0.95s jump shot: load, rise, release at ~0.42, follow through.
        const dur = 0.95;
        const u = Math.min(1, t / dur);
        const load = smooth(clamp01(u / 0.22));
        const rise = smooth(clamp01((u - 0.18) / 0.3));
        const follow = smooth(clamp01((u - 0.42) / 0.25));
        const jumpT = clamp01((u - 0.2) / 0.7);
        p.jump = Math.sin(jumpT * Math.PI) * 0.4;
        p.hipsY = -0.16 * load * (1 - rise) - 0.02;
        const kneeBend = 0.9 * load * (1 - rise);
        b.lKnee = [kneeBend + 0.1, 0, 0];
        b.rKnee = [kneeBend + 0.1, 0, 0];
        b.lHip = [-kneeBend * 0.5 - 0.02, 0, -0.1];
        b.rHip = [-kneeBend * 0.5 - 0.02 - 0.3 * rise, 0, 0.1];
        b.spine = [0.25 * load * (1 - rise) - 0.08 * rise, 0, 0];
        b.head = [-0.3 * rise, 0, 0];
        // Shooting arm: from set point (chest) to full extension overhead.
        const shoulderX = -0.9 - 2.1 * rise;
        b[R] = [shoulderX, 0, -hand * (0.15 - 0.1 * rise)];
        b[RE] = [-1.75 * (1 - rise) - 0.1 - 0.25 * follow, 0, 0];
        // Wrist cocks back under the ball, then snaps through on release.
        b[RW] = [-0.55 * load - 0.6 * rise * (1 - follow) + 1.25 * follow, 0, 0];
        b[LW] = [-0.3 * (1 - follow), 0, 0];
        // Guide hand.
        b[L] = [-1.0 - 1.5 * rise + 0.9 * follow, 0, hand * (0.5 - 0.25 * rise)];
        b[LE] = [-1.6 * (1 - rise) - 0.2, 0, 0];
        if (this.fade > 0) {
          // Fadeaway: the torso falls back from the hips as he rises, the eyes stay on the rim, the
          // shooting arm reaches further over the top, and the leg on the ball side kicks out
          // in front for balance.
          const f = this.fade * rise;
          b.spine[0] -= 0.42 * f;
          b.head[0] += 0.3 * f;
          b[R][0] -= 0.25 * f;
          b[L][0] -= 0.15 * f;
          const kickHip = hand > 0 ? 'rHip' : 'lHip';
          const kickKnee = hand > 0 ? 'rKnee' : 'lKnee';
          const plantHip = hand > 0 ? 'lHip' : 'rHip';
          b[kickHip][0] -= 0.75 * f;
          b[kickKnee][0] += 0.55 * f;
          b[plantHip][0] += 0.18 * f;
          p.jump *= 1 - 0.12 * this.fade;
        }
        if (this.offBalance) {
          // Off balance: momentum carries the legs out with the drift (one leg kicks out that way, the
          // other tucks) while the torso counter-leans against it and the eyes stay level on the rim;
          // he doesn't get as high.
          const sg = Math.sign(this.offBalance);
          const f = Math.abs(this.offBalance) * rise;
          b.spine[2] -= 0.36 * f * sg;
          b.head[2] += 0.26 * f * sg;
          const kickHip = sg > 0 ? 'lHip' : 'rHip';
          const kickKnee = sg > 0 ? 'lKnee' : 'rKnee';
          const tuckHip = sg > 0 ? 'rHip' : 'lHip';
          const tuckKnee = sg > 0 ? 'rKnee' : 'lKnee';
          b[kickHip][2] -= 0.5 * f * sg;
          b[kickKnee][0] += 0.3 * f;
          b[tuckHip][0] -= 0.35 * f;
          b[tuckKnee][0] += 0.5 * f;
          p.jump *= 1 - 0.15 * Math.abs(this.offBalance);
        }
        if (this.ft) {
          // Free throw: the knees dip and he rises onto his toes; the feet barely leave the floor.
          p.jump *= 0.12;
          b.rHip[0] += 0.3 * rise;
        }
        if (this.floater) {
          // Floater: off one foot on the move (the knee on the ball side drives up, the other leg
          // trails), not as high; the ball goes up in one hand and is pushed off the fingertips from
          // up in front of the forehead, the guide hand coming away early; the chest stays over the
          // hips (he is still going forward).
          const f = this.floater;
          const driveHip = hand > 0 ? 'rHip' : 'lHip';
          const driveKnee = hand > 0 ? 'rKnee' : 'lKnee';
          const trailHip = hand > 0 ? 'lHip' : 'rHip';
          const trailKnee = hand > 0 ? 'lKnee' : 'rKnee';
          b[driveHip][0] -= 0.85 * rise * f;
          b[driveKnee][0] += 1.1 * rise * f;
          b[trailHip][0] += 0.25 * rise * f;
          b[trailKnee][0] += 0.35 * rise * f;
          b.spine[0] += 0.12 * rise * f;
          // The arm further out in front and not all the way up; a soft flick.
          b[R][0] += 0.45 * rise * f;
          b[RE][0] -= 0.25 * (1 - follow) * f;
          b[RW][0] += 0.35 * follow * f;
          b[L][0] += (0.9 * rise - 0.4 * follow) * f;
          b[L][2] += hand * 0.35 * rise * f;
          p.jump *= 1 - 0.3 * f;
        }
        if (this.turn) {
          // Turnaround: the knees tuck while he spins round to the rim, then open for the release.
          const tuck = Math.sin(clamp01((u - 0.12) / 0.4) * Math.PI) * this.turn;
          b.lKnee[0] += 0.5 * tuck;
          b.rKnee[0] += 0.5 * tuck;
          b.lHip[0] -= 0.32 * tuck;
          b.rHip[0] -= 0.32 * tuck;
          b.spine[0] += 0.08 * tuck;
        }
        break;
      }
      case 'fake': {
        // 0.5s pump fake: the ball snaps up toward the set point, the eyes and shoulders sell the shot,
        // the legs stay loaded (no jump), then the ball comes back down to the triple-threat.
        const u = Math.min(1, t / 0.5);
        const up = smooth(clamp01(u / 0.32)) * (1 - smooth(clamp01((u - 0.45) / 0.5)));
        p.jump = 0;
        p.hipsY = -0.1 - 0.05 * up;
        const kneeBend = 0.55 + 0.15 * up;
        b.lKnee = [kneeBend, 0, 0];
        b.rKnee = [kneeBend, 0, 0];
        b.lHip = [-kneeBend * 0.5, 0, -0.12];
        b.rHip = [-kneeBend * 0.5, 0, 0.12];
        b.spine = [0.22 - 0.2 * up, 0, 0];
        b.head = [-0.28 * up, 0, 0];
        b[R] = [-0.9 - 1.25 * up, 0, -hand * 0.15];
        b[RE] = [-1.75 + 0.35 * up, 0, 0];
        b[RW] = [-0.55 - 0.35 * up, 0, 0];
        b[L] = [-1.0 - 1.0 * up, 0, hand * 0.5];
        b[LE] = [-1.6 + 0.2 * up, 0, 0];
        b[LW] = [-0.3, 0, 0];
        break;
      }
      case 'layup': {
        if (this.clutch) {
          // Double clutch: up for the dunk with both hands, the ball pulled back to the chest as the
          // defender gets there, then reloaded and laid up off one hand (release at LAYUP_CLUTCH_REL).
          const u = Math.min(1, t / LAYUP_CLUTCH_DUR);
          const jumpT = clamp01((u - 0.04) / 0.9);
          p.jump = Math.sin(jumpT * Math.PI) * 0.68;
          const up = smooth(clamp01((u - 0.05) / 0.2));
          const pull = smooth(clamp01((u - 0.27) / 0.13));
          const reload = smooth(clamp01((u - 0.44) / 0.13));
          const mix = (a0: number, a1: number, a2: number, a3: number) => lerpN(lerpN(lerpN(a0, a1, up), a2, pull), a3, reload);
          b[R] = [mix(-0.6, -3.1, -1.05, -2.35), 0, -hand * mix(0.1, 0.05, 0.25, 0.1)];
          b[RE] = [mix(-1.4, -0.12, -1.95, -0.2), 0, 0];
          b[RW] = [-0.3 * up * (1 - pull) + 0.65 * smooth(clamp01((u - 0.53) / 0.12)), 0, 0];
          b[L] = [mix(-0.6, -2.9, -1.05, -0.85), 0, -hand * mix(0.25, 0.05, 0.3, 0.3)];
          b[LE] = [mix(-1.4, -0.15, -1.95, -1.3), 0, 0];
          const k = smooth(clamp01((u - 0.1) / 0.3));
          b.rHip = [-1.2 * k - 0.1, 0, 0.1];
          b.rKnee = [1.4 * k + 0.2, 0, 0];
          b.lHip = [0.35 * k - 0.1, 0, -0.1];
          b.lKnee = [0.35 + 0.3 * pull * (1 - reload), 0, 0];
          // He hunches round the ball as he pulls it in, then opens up to lay it in.
          b.spine = [0.15 + 0.28 * pull * (1 - reload), 0, -hand * 0.1 * k];
          b.head = [-0.35 * up * (1 - pull) - 0.25 * reload, 0, 0];
          break;
        }
        const dur = 1.0;
        const u = Math.min(1, t / dur);
        const jumpT = clamp01((u - 0.05) / 0.85);
        p.jump = Math.sin(jumpT * Math.PI) * 0.62;
        const reach = smooth(clamp01((u - 0.1) / 0.3));
        b[R] = [-0.6 - 2.5 * reach, 0, -hand * 0.1];
        b[RE] = [-1.4 * (1 - reach) - 0.05, 0, 0];
        b[RW] = [-0.5 * reach + 0.6 * smooth(clamp01((u - 0.45) / 0.2)), 0, 0];
        b[L] = [-0.6 - 0.9 * reach, 0, -hand * 0.25];
        b[LE] = [-1.4, 0, 0];
        b.rHip = [-1.2 * reach - 0.1, 0, 0.1];
        b.rKnee = [1.4 * reach + 0.2, 0, 0];
        b.lHip = [0.35 * reach - 0.1, 0, -0.1];
        b.lKnee = [0.35, 0, 0];
        b.spine = [0.15, 0, -hand * 0.1 * reach];
        b.head = [-0.35 * reach, 0, 0];
        break;
      }
      case 'dunk': {
        // Driven by the dunk planner (match/dunk.ts): the arms with goals are placed by IK after this.
        const d = this.dk;
        const ld = d.lead;
        const LH = ld > 0 ? 'rHip' : 'lHip';
        const LK = ld > 0 ? 'rKnee' : 'lKnee';
        const TH = ld > 0 ? 'lHip' : 'rHip';
        const TK = ld > 0 ? 'lKnee' : 'rKnee';
        const outZ = (side: number) => (side > 0 ? 1 : -1);
        p.jump = d.air;
        // Gather: sink into the last step.
        const g = d.gather;
        p.hipsY = -0.16 * g - 0.2 * d.land;
        b.lHip = [-0.45 * g, 0, -0.08];
        b.rHip = [-0.45 * g, 0, 0.08];
        b.lKnee = [0.12 + 0.9 * g, 0, 0];
        b.rKnee = [0.12 + 0.9 * g, 0, 0];
        // One foot: the lead knee drives up, the takeoff leg extends long behind. Two feet: both tuck.
        if (d.oneFoot) {
          b[LH] = [b[LH][0] - 1.3 * d.knee, 0, b[LH][2]];
          b[LK] = [b[LK][0] + 1.45 * d.knee, 0, 0];
          b[TH] = [b[TH][0] + 0.3 * d.knee, 0, b[TH][2]];
          b[TK] = [b[TK][0] + 0.25 + 0.35 * d.knee, 0, 0];
        } else {
          b.lHip[0] -= 0.75 * d.tuck;
          b.rHip[0] -= 0.75 * d.tuck;
          b.lKnee[0] += 1.15 * d.tuck;
          b.rKnee[0] += 1.15 * d.tuck;
        }
        // Posterizer: lead knee up and out, the other leg trailing.
        if (d.split > 0) {
          b[LH] = [b[LH][0] * (1 - d.split) - 1.45 * d.split, 0, b[LH][2] + outZ(ld) * 0.4 * d.split];
          b[LK] = [b[LK][0] * (1 - d.split) + 1.5 * d.split, 0, 0];
          b[TH] = [b[TH][0] * (1 - d.split) + 0.35 * d.split, 0, b[TH][2]];
          b[TK] = [b[TK][0] * (1 - d.split) + 0.7 * d.split, 0, 0];
        }
        // Heels kicked back (power slam, the hang), and the legs swinging under the rim.
        if (d.kick > 0) {
          for (const [H, K] of [['lHip', 'lKnee'], ['rHip', 'rKnee']] as const) {
            b[H][0] = b[H][0] * (1 - d.kick) + 0.15 * d.kick;
            b[K][0] = b[K][0] * (1 - d.kick) + 1.25 * d.kick;
          }
        }
        if (d.hang > 0) {
          const sw = d.swing;
          for (const [H, K, k] of [['lHip', 'lKnee', 1], ['rHip', 'rKnee', 0.85]] as const) {
            b[H][0] = b[H][0] * (1 - d.hang) + (-0.25 - 0.35 * sw * k) * d.hang;
            b[K][0] = b[K][0] * (1 - d.hang) + (0.5 + 0.3 * sw * k) * d.hang;
          }
        }
        // Landing: knees and hips take it.
        if (d.land > 0) {
          b.lKnee[0] += 1.0 * d.land;
          b.rKnee[0] += 1.0 * d.land;
          b.lHip[0] -= 0.6 * d.land;
          b.rHip[0] -= 0.6 * d.land;
          b.lHip[2] -= 0.08 * d.land;
          b.rHip[2] += 0.08 * d.land;
        }
        // Torso: lean into the gather, arch back to load, fold over the rim on the slam.
        b.spine = [0.06 + 0.3 * g - 0.38 * d.arch + 0.42 * d.fold + 0.08 * d.hang + 0.35 * d.land, 0, 0];
        b.chest = [0, d.twist, 0];
        b.head = [-0.32 * Math.max(0, -d.look) + 0.25 * Math.max(0, d.look) + 0.25 * d.arch, -d.twist * 0.5, 0];
        // Arms: up for the ball (the IK places the ones with goals); the free arm out for balance,
        // and on the way down both come forward to land.
        // Landing: arms come down to the sides, a little forward, hands soft.
        const up = d.armsUp * (1 - Math.min(1, d.land * 1.6));
        b.lShoulder = [-0.3 - 2.2 * up, 0, -0.18];
        b.rShoulder = [-0.3 - 2.2 * up, 0, 0.18];
        b.lElbow = [-0.35 - 0.25 * up, 0, 0];
        b.rElbow = [-0.35 - 0.25 * up, 0, 0];
        b.lWrist = [0.1, 0, 0];
        b.rWrist = [0.1, 0, 0];
        if (d.free) {
          // The free arm swings out to the side for balance (never reaching at the rim).
          const FA = d.free > 0 ? 'rShoulder' : 'lShoulder';
          const FE = d.free > 0 ? 'rElbow' : 'lElbow';
          b[FA] = [-0.35 - 0.45 * d.freeUp, 0, outZ(d.free) * (0.95 + 0.35 * d.freeUp)];
          b[FE] = [-0.4 - 0.25 * d.freeUp, 0, 0];
        }
        break;
      }
      case 'freestyle': {
        const fs = this.fs;
        const ballHand = fs.hold === null || fs.hold === 0 ? hand : fs.hold;
        const BA = ballHand > 0 ? 'rShoulder' : 'lShoulder';
        const BE = ballHand > 0 ? 'rElbow' : 'lElbow';
        const BW = ballHand > 0 ? 'rWrist' : 'lWrist';
        const OA = ballHand > 0 ? 'lShoulder' : 'rShoulder';
        const OE = ballHand > 0 ? 'lElbow' : 'rElbow';
        const OW = ballHand > 0 ? 'lWrist' : 'rWrist';
        // In this rig +z swings the l arm toward the midline and -z the r arm.
        const inward = (side: number) => (side > 0 ? -1 : 1);
        const wrapB = this.armWrap[ballHand > 0 ? 'r' : 'l'];
        const wrapO = this.armWrap[ballHand > 0 ? 'l' : 'r'];
        p.jump = fs.air;
        // Gather: sink into the last step with the ball brought up to the chest.
        const g = fs.gather;
        p.hipsY = -0.17 * g;
        b.lKnee = [0.15 + 0.85 * g, 0, 0];
        b.rKnee = [0.15 + 0.85 * g, 0, 0];
        b.lHip = [-0.45 * g, 0, -0.08];
        b.rHip = [-0.45 * g, 0, 0.08];
        b.spine = [0.15 + 0.25 * g, 0, 0];
        // Airborne legs: a lead knee drives up; a hurdle splits the legs wide and high.
        const tk = fs.tuck;
        const lead = ballHand > 0 ? 'l' : 'r';
        const trail = lead === 'l' ? 'r' : 'l';
        b[`${lead}Hip`] = [-0.45 * g - 1.15 * tk, 0, lead === 'l' ? -0.1 : 0.1];
        b[`${lead}Knee`] = [0.15 + 0.85 * g + 1.45 * tk, 0, 0];
        b[`${trail}Hip`] = [-0.45 * g - 0.45 * tk, 0, trail === 'l' ? -0.1 : 0.1];
        b[`${trail}Knee`] = [0.15 + 0.85 * g + 1.0 * tk, 0, 0];
        if (fs.hurdle > 0) {
          const hu = fs.hurdle;
          b.lHip = [b.lHip[0] * (1 - hu) - 1.25 * hu, 0, b.lHip[2] * (1 - hu) - 0.75 * hu];
          b.rHip = [b.rHip[0] * (1 - hu) - 1.25 * hu, 0, b.rHip[2] * (1 - hu) + 0.75 * hu];
          b.lKnee = [b.lKnee[0] * (1 - hu) + 1.2 * hu, 0, 0];
          b.rKnee = [b.rKnee[0] * (1 - hu) + 1.2 * hu, 0, 0];
        }
        // Arms: ball up from the chest toward the rim (two hands or one), the off arm out for balance.
        const r = fs.reach;
        const up = -0.9 - 2.35 * r;
        const two = fs.hold === 0;
        b[BA] = [up + wrapB, 0, inward(ballHand) * (two ? 0.35 - 0.2 * r : 0.12)];
        b[BE] = [-1.25 * (1 - r) - 0.12, 0, 0];
        b[BW] = [-0.35 * r, 0, 0];
        if (two) {
          b[OA] = [up + 0.15 + wrapO, 0, inward(-ballHand) * (0.35 - 0.2 * r)];
          b[OE] = [-1.25 * (1 - r) - 0.12, 0, 0];
          b[OW] = [-0.3 * r, 0, 0];
        } else {
          b[OA] = [-1.1 + wrapO, 0, -inward(-ballHand) * 0.75];
          b[OE] = [-0.55, 0, 0];
          b[OW] = [-0.2, 0, 0];
        }
        // Waiting on a lob: both arms up and out in front to take it.
        if (fs.catchReach > 0) {
          const c = fs.catchReach;
          for (const [A, E, side, w] of [[BA, BE, ballHand, wrapB], [OA, OE, -ballHand, wrapO]] as const) {
            b[A] = [b[A][0] * (1 - c) + (-2.5 + w) * c, 0, b[A][2] * (1 - c) + inward(side) * 0.15 * c];
            b[E] = [b[E][0] * (1 - c) - 0.25 * c, 0, 0];
          }
        }
        const mu = fs.mu;
        const sm = smooth(mu);
        const arc = Math.sin(Math.PI * mu);
        switch (fs.move) {
          case 'windmill': {
            // The ball arm sweeps a full circle: forward, down past the hip, back and over the top.
            b[BA] = [-1.5 + (2 * Math.PI - 1.7) * sm + wrapB, 0, inward(ballHand) * 0.18];
            b[BE] = [-0.1, 0, 0];
            b[BW] = [0.15, 0, 0];
            b.chest = [0, -ballHand * 0.35 * arc, 0];
            break;
          }
          case 'legs': {
            // Knees come up high and the ball passes under them from one hand to the other.
            b.lHip = [-1.55 * arc - 0.35, 0, -0.38 * arc];
            b.rHip = [-1.55 * arc - 0.35, 0, 0.38 * arc];
            b.lKnee = [1.8 * arc + 0.45, 0, 0];
            b.rKnee = [1.8 * arc + 0.45, 0, 0];
            b.spine = [0.2 + 0.6 * arc, 0, 0];
            const dn = arc;
            b[BA] = [b[BA][0] * (1 - dn) + (-0.25 + wrapB) * dn, 0, inward(ballHand) * 0.3 * dn];
            b[BE] = [b[BE][0] * (1 - dn) - 0.2 * dn, 0, 0];
            b[OA] = [b[OA][0] * (1 - dn) + (-0.3 + wrapO) * dn, 0, inward(-ballHand) * 0.3 * dn];
            b[OE] = [b[OE][0] * (1 - dn) - 0.2 * dn, 0, 0];
            break;
          }
          case 'behind': {
            // The ball goes round the back: the ball arm reaches behind the hips, the other takes it there.
            const back = arc;
            b[BA] = [b[BA][0] * (1 - back) + (0.55 + wrapB) * back, 0, inward(ballHand) * 0.65 * back];
            b[BE] = [b[BE][0] * (1 - back) - 1.1 * back, 0, 0];
            b[OA] = [b[OA][0] * (1 - back) + (0.5 + wrapO) * back, 0, inward(-ballHand) * 0.65 * back];
            b[OE] = [b[OE][0] * (1 - back) - 1.1 * back, 0, 0];
            b.chest = [0, ballHand * 0.3 * arc, 0];
            b.spine[0] += 0.15 * arc;
            break;
          }
          case 'spin':
          case 'reverse': {
            // The body turns (the caller rotates the root); ball tight overhead, knees tucked.
            b.lKnee[0] += 0.4 * arc;
            b.rKnee[0] += 0.4 * arc;
            b.spine[0] += 0.1 * arc;
            break;
          }
          default:
            break;
        }
        // The slam: arm(s) hammer down through the rim, wrists snap, chest folds over.
        if (fs.slam > 0) {
          const sl = fs.slam;
          b[BA][0] += 1.2 * sl;
          b[BW] = [b[BW][0] + 1.1 * sl, 0, 0];
          if (two) {
            b[OA][0] += 1.2 * sl;
            b[OW] = [b[OW][0] + 1.0 * sl, 0, 0];
          }
          b.spine[0] += 0.3 * sl;
        }
        b.head = [-0.35 * Math.max(r, fs.catchReach) + 0.3 * fs.slam, 0, 0];
        break;
      }
      case 'pass': {
        // Quick: the hands snap through by ~0.1s (the ball leaves at 0.08s), then recover.
        const dur = 0.32;
        const u = Math.min(1, t / dur);
        const push = smooth(clamp01(u / 0.32)) * (1 - smooth(clamp01((u - 0.6) / 0.4)) * 0.5);
        b.lShoulder = [-0.5 - 1.1 * push, 0, 0.35 - 0.25 * push];
        b.rShoulder = [-0.5 - 1.1 * push, 0, -0.35 + 0.25 * push];
        b.lElbow = [-1.5 * (1 - push) - 0.05, 0, 0];
        b.rElbow = [-1.5 * (1 - push) - 0.05, 0, 0];
        b.lWrist = [-0.4 + 0.9 * push, 0, 0];
        b.rWrist = [-0.4 + 0.9 * push, 0, 0];
        b.spine = [0.2 + 0.15 * push, 0, 0];
        b.lHip = [-0.25, 0, -0.14];
        b.rHip = [-0.25, 0, 0.14];
        b.lKnee = [0.45, 0, 0];
        b.rKnee = [0.45, 0, 0];
        p.hipsY = -0.08;
        if (m > 0.05) locomotion(m * 0.6);
        break;
      }
      case 'block': {
        // Four ways up (see BlockKind in match.ts). The contesting arm is the one on the shooter's
        // side; the eyes are on him all the way (blockAim). In this rig an arm swings out from the
        // side with +z on the r side and -z on the l (so `s * z` out for side s), a thigh likewise,
        // and the spine tips toward the -X side with +z.
        const dur = 0.9;
        const u = Math.min(1, t / dur);
        const k = this.blockKind;
        const s = this.blockHand;
        const CA = s > 0 ? 'rShoulder' : 'lShoulder';
        const CE = s > 0 ? 'rElbow' : 'lElbow';
        const CW = s > 0 ? 'rWrist' : 'lWrist';
        const OA = s > 0 ? 'lShoulder' : 'rShoulder';
        const OE = s > 0 ? 'lElbow' : 'rElbow';
        const NH = s > 0 ? 'rHip' : 'lHip';
        const NK = s > 0 ? 'rKnee' : 'lKnee';
        const FH = s > 0 ? 'lHip' : 'rHip';
        const FK = s > 0 ? 'lKnee' : 'rKnee';
        const jumpT = clamp01((u - 0.08) / 0.8);
        const air = Math.sin(jumpT * Math.PI);
        // (A turnaround gets the hand up as it comes round, a beat later.)
        const reach = smooth(clamp01((u - (k === 'turn' ? 0.12 : 0.02)) / 0.25));
        const aim = Math.max(-1.25, Math.min(1.25, this.blockAim));
        if (k === 'lunge') {
          // Out at him off one foot: the far knee drives up, the other leg trails, the body leans
          // into it and the contesting arm goes up and out in front; the other swings back.
          p.jump = air * 0.48;
          b.spine = [0.1 + 0.26 * reach, 0, 0];
          b[CA] = [-2.5 * reach, 0, -s * 0.06];
          b[CE] = [-0.15, 0, 0];
          b[CW] = [0.25 * reach, 0, 0];
          b[OA] = [0.5 * reach, 0, -s * 0.35];
          b[OE] = [-0.6, 0, 0];
          b[FH] = [-0.1 - 1.2 * air, 0, -s * 0.05];
          b[FK] = [0.2 + 1.45 * air, 0, 0];
          b[NH] = [0.45 * air, 0, s * 0.05];
          b[NK] = [0.35 + 0.5 * air, 0, 0];
          b.head = [-0.2 - 0.15 * reach, aim, 0];
        } else if (k === 'turn') {
          // Spinning round to him in the air (the body is turned by the match): the head and the
          // chest come round first, the arms go up as he comes round.
          p.jump = air * 0.55;
          b.chest = [0, aim * 0.35, 0];
          b[CA] = [-2.9 * reach, 0, s * 0.1];
          b[CE] = [-0.2, 0, 0];
          b[OA] = [-0.3 - 1.6 * reach, 0, -s * 0.5];
          b[OE] = [-0.6, 0, 0];
          b.lHip = [-0.35 * air, 0, -0.06];
          b.rHip = [-0.35 * air, 0, 0.06];
          b.lKnee = [0.2 + 0.6 * air, 0, 0];
          b.rKnee = [0.2 + 0.6 * air, 0, 0];
          b.spine = [-0.05, 0, 0];
          b.head = [-0.35 * reach, aim * 0.65, 0];
        } else if (k === 'side') {
          // Side-on to him: the body leans over toward him and the near arm goes up and out as far
          // as it reaches; the far leg pushes off, the near one swings out, the far arm out for balance.
          p.jump = air * 0.45;
          b.spine = [0.05, 0, -s * 0.38 * reach];
          b.chest = [0, 0, -s * 0.12 * reach];
          b[CA] = [-0.55 * reach, 0, s * 2.8 * reach];
          b[CE] = [-0.05, 0, 0];
          b[CW] = [0.2 * reach, 0, 0];
          b[OA] = [0.15, 0, -s * 0.3 * reach];
          b[OE] = [-0.55, 0, 0];
          b[NH] = [-0.45 * air, 0, s * (0.1 + 0.4 * air)];
          b[NK] = [0.15 + 0.6 * air, 0, 0];
          b[FH] = [0.1 * air, 0, -s * 0.05];
          b[FK] = [0.15 + 0.2 * air, 0, 0];
          b.head = [-0.3 * reach, aim, 0];
        } else {
          // Straight up: the contesting arm straight up, the other up and a little out.
          p.jump = air * 0.6;
          b[CA] = [-3.0 * reach, 0, s * 0.05];
          b[CE] = [-0.1, 0, 0];
          b[OA] = [-2.3 * reach, 0, -s * 0.35 * reach];
          b[OE] = [-0.35, 0, 0];
          b.lKnee = [0.4 * (1 - reach) + 0.2, 0, 0];
          b.rKnee = [0.4 * (1 - reach) + 0.2, 0, 0];
          b.spine = [-0.1, 0, 0];
          b.head = [-0.4, aim, 0];
        }
        break;
      }
      case 'steal': {
        const dur = 0.5;
        const u = Math.min(1, t / dur);
        const reach = Math.sin(u * Math.PI);
        // The reaching hand swipes forward and slightly across at the ball; the other arm stays out for balance.
        b[R] = [-1.6 * reach - 0.2, 0, -hand * 0.15];
        b[RE] = [-0.2, 0, 0];
        b[RW] = [0.5 * reach, 0, 0];
        b.chest = [0, hand * 0.2 * reach, 0];
        b[L] = [-0.45, 0, -hand * 0.6];
        b[LE] = [-0.6, 0, 0];
        b.spine = [0.4 + 0.3 * reach, 0, hand * 0.15 * reach];
        b.lHip = [-0.6, 0, -0.4];
        b.rHip = [-0.6, 0, 0.4];
        b.lKnee = [0.9, 0, 0];
        b.rKnee = [0.9, 0, 0];
        p.hipsY = -0.22;
        break;
      }
      case 'celebrate': {
        const bounce = Math.abs(Math.sin(t * 6));
        p.jump = bounce * 0.12;
        // Arms up in a V.
        b.lShoulder = [-2.8 + Math.sin(t * 8) * 0.2, 0, -0.4];
        b.rShoulder = [-2.8 - Math.sin(t * 8) * 0.2, 0, 0.4];
        b.lElbow = [-0.4, 0, 0];
        b.rElbow = [-0.4, 0, 0];
        b.spine = [-0.15, 0, 0];
        b.head = [-0.3, 0, 0];
        b.lKnee = [0.2, 0, 0];
        b.rKnee = [0.2, 0, 0];
        break;
      }
      case 'brace': {
        // Bent over with hands on the knees, back flat: a teammate to be jumped over.
        b.spine = [1.15, 0, 0];
        b.head = [-0.75, 0, 0];
        b.lHip = [-0.75, 0, -0.18];
        b.rHip = [-0.75, 0, 0.18];
        b.lKnee = [0.75, 0, 0];
        b.rKnee = [0.75, 0, 0];
        b.lShoulder = [-0.2, 0, -0.15];
        b.rShoulder = [-0.2, 0, 0.15];
        b.lElbow = [-0.15, 0, 0];
        b.rElbow = [-0.15, 0, 0];
        p.hipsY = -0.2;
        break;
      }
      case 'dejected': {
        b.spine = [0.45, 0, 0];
        b.head = [0.5, 0, 0];
        b.lWrist = [0.3, 0, 0];
        b.rWrist = [0.3, 0, 0];
        b.lShoulder = [0.2, 0, -0.08];
        b.rShoulder = [0.2, 0, 0.08];
        b.lElbow = [-0.2, 0, 0];
        b.rElbow = [-0.2, 0, 0];
        b.lHip = [-0.5, 0, -0.1];
        b.rHip = [-0.5, 0, 0.1];
        b.lKnee = [0.9, 0, 0];
        b.rKnee = [0.9, 0, 0];
        p.hipsY = -0.18;
        break;
      }
      case 'screen': {
        // Setting a pick: wide, low base, braced for contact.
        b.lHip = [-0.28, 0, -0.32];
        b.rHip = [-0.28, 0, 0.32];
        b.lKnee = [0.5, 0, 0];
        b.rKnee = [0.5, 0, 0];
        b.spine = [0.12, 0, 0];
        b.head = [0.05, 0, 0];
        // Forearms folded across the stomach, protecting the body for the contact (elbows a little
        // forward and out, so the arms sit on the body rather than in it).
        b.lShoulder = [-0.45, 0.7, -0.2];
        b.rShoulder = [-0.45, -0.7, 0.2];
        b.lElbow = [-1.5, 0, 0];
        b.rElbow = [-1.5, 0, 0];
        b.lWrist = [0.1, 0, 0];
        b.rWrist = [0.1, 0, 0];
        p.hipsY = -0.09;
        break;
      }
      case 'catch': {
        const u = Math.min(1, t / 0.3);
        const reach = 1 - u;
        b.lShoulder = [-1.4 * reach - 0.4, 0, 0.3];
        b.rShoulder = [-1.4 * reach - 0.4, 0, -0.3];
        b.lElbow = [-0.6 - 0.8 * u, 0, 0];
        b.rElbow = [-0.6 - 0.8 * u, 0, 0];
        b.lWrist = [-0.5 * reach, 0, 0];
        b.rWrist = [-0.5 * reach, 0, 0];
        b.spine = [0.15, 0, 0];
        if (m > 0.05) locomotion(m);
        break;
      }
    }
    return p;
  }

  /** World position of the ball-hand anchor. */
  handWorld(target: THREE.Vector3, hand: 'r' | 'l' = this.handedness > 0 ? 'r' : 'l'): THREE.Vector3 {
    return (hand === 'r' ? this.rHand : this.lHand).getWorldPosition(target);
  }

  dispose() {
    this.disposed = true;
    for (const m of this.built.meshes) m.geometry.dispose();
    for (const m of this.built.materials) m.dispose();
    for (const t of this.built.textures) t.dispose();
    this.built.skeleton.dispose();
    this.modelBody?.dispose();
    this.modelHead?.dispose();
    (this.highlight.material as THREE.Material).dispose();
    (this.ringOutline.material as THREE.Material).dispose();
    (this.ringGlow.material as THREE.Material).dispose();
    this.shadowBlob.geometry.dispose();
    (this.shadowBlob.material as THREE.Material).dispose();
  }
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const DEG = Math.PI / 180;
/** How far a collarbone swings up and back at the top of the arm's reach. */
const CLAVICLE_UP = 16 * DEG;
const CLAVICLE_BACK = 10 * DEG;
const _gd = new THREE.Vector3();
/** A dribble found in a clip: the hand, and each stretch the ball is out of it (start, length, and how far through it meets the floor). */
interface Dribble {
  side: 'l' | 'r';
  flights: { t0: number; len: number; floor: number }[];
}
const DRIBBLES = new WeakMap<Clip, Dribble | null>();
/** For each bone, the one on the other side of the body (itself, down the middle). */
const MIRROR_BONE = SKELETON_BONES.map((b) => SKELETON_BONES.indexOf((/^l[A-Z]/.test(b) ? `r${b.slice(1)}` : /^r[A-Z]/.test(b) ? `l${b.slice(1)}` : b) as (typeof SKELETON_BONES)[number]));
const _qc0 = new THREE.Quaternion();
const _qc1 = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const smoothRange = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function blendPose(a: Pose, b: Pose, t: number): Pose {
  const out = emptyPose();
  for (const k of BONES) {
    const x = a.bones[k];
    const y = b.bones[k];
    out.bones[k] = [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  }
  out.hipsY = a.hipsY + (b.hipsY - a.hipsY) * t;
  out.jump = a.jump + (b.jump - a.jump) * t;
  out.hipsYaw = a.hipsYaw + (b.hipsYaw - a.hipsYaw) * t;
  return out;
}
const smooth = (v: number) => v * v * (3 - 2 * v);
/** From a to b over t = 0..1, easing in and out (cosine). */
const ease = (a: number, b: number, t: number) => a + (b - a) * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t))));
/** Smooth 0→1→0 over [a, b], peaking at p (cosine flanks: no kink anywhere, including the ends). */
const bump = (u: number, a: number, p: number, b: number) =>
  u <= a || u >= b ? 0 : u < p ? 0.5 - 0.5 * Math.cos((Math.PI * (u - a)) / (p - a)) : 0.5 + 0.5 * Math.cos((Math.PI * (u - p)) / (b - p));

/** The selection ring's shapes, shared by every player: the colour band, its dark outline, the glow. */
const ringGeos: Partial<Record<'band' | 'outline' | 'glow', THREE.RingGeometry>> = {};
function sharedRing(kind: 'band' | 'outline' | 'glow'): THREE.RingGeometry {
  return (ringGeos[kind] ??= kind === 'band' ? new THREE.RingGeometry(0.4, 0.57, 48) : kind === 'outline' ? new THREE.RingGeometry(0.365, 0.61, 48) : new THREE.RingGeometry(0.3, 0.95, 48, 1));
}

/** The glow round the ring: bright at the band, fading out both ways (a ring-mapped radial gradient). */
let ringGlowTex: THREE.Texture | null = null;
function ringGlowTexture(): THREE.Texture {
  if (ringGlowTex) return ringGlowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  // RingGeometry's UVs are planar over the ring's outer square: draw the glow as concentric circles.
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  const r = (m: number) => m / 0.95;
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(r(0.3), 'rgba(255,255,255,0)');
  grad.addColorStop(r(0.48), 'rgba(255,255,255,0.55)');
  grad.addColorStop(r(0.62), 'rgba(255,255,255,0.4)');
  grad.addColorStop(r(0.78), 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  ringGlowTex = new THREE.CanvasTexture(c);
  ringGlowTex.colorSpace = THREE.SRGBColorSpace;
  return ringGlowTex;
}

/** The double-clutch layup (Character.clutch): how long it lasts, and when the ball leaves his hand. */
export const LAYUP_CLUTCH_DUR = 1.2;
export const LAYUP_CLUTCH_REL = 0.7;
const lerpN = (a: number, b: number, k: number) => a + (b - a) * k;
