/**
 * The spectators' poses. A pose turns the bones of the game's skeleton (degrees about the bone's
 * sideways, up and forward axes: [x, y, z], the turn about y made first, then x, then z) and says
 * where the pelvis and the feet are; the legs are bent to reach the feet (see fan.ts).
 *
 * The fan faces +z. The bones are named for the side of the picture they are on when it faces
 * you: l is at -x. An arm hangs straight down at rest; x < 0 lifts a limb forward, and z lifts
 * the r arm out to the side (the l arm with -z).
 */
import type { SkeletonBone } from '../../src/engine/body.ts';

export interface HandGoal {
  /** Where the wrist goes, in units of the fan's height from `from` (across, up, forward). */
  at: [number, number, number];
  /** Measured from the chest (the default), the pelvis or the head. */
  from?: 'chest' | 'hips' | 'head';
  /** Which way the elbow points (the default: out, down and back). */
  pole?: [number, number, number];
  /** The hand rolled about the forearm, bent up at the wrist, tilted to the side (degrees). */
  roll?: number;
  bend?: number;
  tilt?: number;
}

export interface Pose {
  /** Seated: the pelvis's shift from the middle of the seat (metres: across, up, forward). */
  sit?: [number, number, number];
  /** Standing in front of the seat: the pelvis's shift (metres). */
  stand?: [number, number, number];
  /** Each foot: out from the hip, forward of it, off the floor (metres), and turned out (degrees). */
  feet?: { l?: [number, number, number?, number?]; r?: [number, number, number?, number?] };
  /**
   * One moment of a ready-made clip (tools/crowd/clips.json: Mixamo animations baked onto the game's
   * skeleton by tools/anim/bake.mjs), `t` seconds in. It turns every bone; `rot`, `feet` and `hands`
   * then change what they name. A standing fan also takes the clip's rise and fall (a jump); a
   * seated one stays on its seat.
   */
  clip?: { name: string; t: number };
  /** With a clip: its hands moved from where it has them (units of the fan's height: across, up, forward); the arms are bent again to reach. */
  clipHands?: [number, number, number];
  /** Each hand's goal: the arm is bent to reach it. Without one the arm is turned by `rot`. */
  hands?: { l?: HandGoal; r?: HandGoal };
  rot: Partial<Record<SkeletonBone, [number, number, number]>>;
}

type Rot = Pose['rot'];
const FEET_SIT: Pose['feet'] = { l: [0.05, 0.37, 0, 8], r: [0.05, 0.37, 0, 8] };
const FEET_STAND: Pose['feet'] = { l: [0.07, 0.0, 0, 10], r: [0.07, 0.0, 0, 10] };

const sit = (rot: Rot, hands: Pose['hands'], more: Partial<Pose> = {}): Pose => ({ sit: [0, 0, 0], feet: FEET_SIT, rot, hands, ...more });
const stand = (rot: Rot, hands: Pose['hands'], more: Partial<Pose> = {}): Pose => ({ stand: [0, 0, 0], feet: FEET_STAND, rot, hands, ...more });
/** Both hands the same, mirrored. */
const both = (g: HandGoal): Pose['hands'] => ({ r: g, l: { ...g, at: [-g.at[0], g.at[1], g.at[2]], pole: g.pole && [-g.pole[0], g.pole[1], g.pole[2]] } });

const UPRIGHT: Rot = { hips: [-3, 0, 0], spine: [4, 0, 0], chest: [4, 0, 0], head: [2, 0, 0] };
const KEEN: Rot = { hips: [2, 0, 0], spine: [5, 0, 0], chest: [5, 0, 0], head: [-4, 0, 0] };
const THIGHS: HandGoal = { at: [0.075, 0.03, 0.13], from: 'hips', roll: -70, bend: -12 };

export const POSES: Record<string, Pose> = {
  /** Standing straight, arms down: the model as it is. */
  rest: stand({}, undefined),

  // --- seated, watching
  /** Sat up, hands on the thighs. */
  sit: sit(UPRIGHT, both(THIGHS)),
  /** Hands together in the lap. */
  lap: sit({ ...UPRIGHT, head: [4, 6, 0] }, both({ at: [0.018, 0.04, 0.1], from: 'hips', roll: -20, bend: -10 })),
  /** Leaning in, forearms on the thighs, hands between the knees. */
  lean: sit(
    { hips: [8, 0, 0], spine: [14, 0, 0], chest: [12, 0, 0], neck: [-8, 0, 0], head: [-16, 0, 0] },
    both({ at: [0.025, 0.035, 0.215], from: 'hips', roll: -10, pole: [1, -0.2, -0.4] }),
    { feet: { l: [0.07, 0.33, 0, 10], r: [0.07, 0.33, 0, 10] } },
  ),
  /** Sat back, arms on the armrests. */
  back: sit(
    { hips: [-7, 0, 0], spine: [1, 0, 0], chest: [3, 0, 0], head: [5, 0, 0] },
    both({ at: [0.122, 0.08, 0.06], from: 'hips', roll: -80, bend: -8, pole: [0.25, -0.4, -1] }),
    { sit: [0, 0, 0.05], feet: { l: [0.08, 0.31, 0, 14], r: [0.07, 0.27, 0, 10] } },
  ),
  /** Arms folded. */
  folded: sit(
    { ...UPRIGHT, head: [0, -8, 0] },
    {
      r: { at: [-0.05, -0.022, 0.092], pole: [1, -1, 0.2], roll: -60 },
      l: { at: [0.055, -0.04, 0.1], pole: [-1, -1, 0.2], roll: -60 },
    },
  ),
  /** Chin on a hand, elbow on the knee. */
  chin: sit(
    { hips: [6, 0, 0], spine: [12, 0, 0], chest: [10, 3, 0], neck: [-6, 0, 0], head: [-10, -4, 0] },
    {
      r: { at: [0.022, -0.052, 0.07], from: 'head', pole: [0.3, -1, 0.3], roll: 60, bend: 20 },
      l: { ...THIGHS, at: [-0.07, 0.035, 0.15] },
    },
  ),
  /** Looking down at a phone held in both hands. */
  phone: sit({ ...UPRIGHT, chest: [8, 0, 0], neck: [12, 0, 0], head: [16, 0, 0] }, both({ at: [0.022, -0.075, 0.13], roll: 30, bend: 10, pole: [1, -0.8, -0.2] })),
  /** Pointing at the court. */
  point: sit({ ...KEEN, chest: [5, 10, 0], head: [-4, -6, 0] }, { r: { at: [0.05, 0.03, 0.26], roll: -70, pole: [1, -1, 0] }, l: THIGHS && { ...THIGHS, at: [-0.075, 0.03, 0.13] } }),
};

/** A moment of a clip, on the feet in front of the seat. */
const moment = (name: string, t: number, more: Partial<Pose> = {}): Pose => ({ stand: [0, 0, 0], rot: {}, clip: { name, t }, ...more });

/** A moment of a clip, in the seat: the pelvis stays put and the feet on the floor. */
const seated = (name: string, t: number, more: Partial<Pose> = {}): Pose => ({ sit: [0, 0, 0], feet: FEET_SIT, rot: {}, clip: { name, t }, ...more });

/**
 * What a fan does in its seat when the game gets going: two moments of a Mixamo clip, turn about.
 *   clap  hands apart, hands together (the clip claps in front of the face on these big-headed
 *         figures, so the hands are brought down to the chest)
 *   pump  one fist pumped up: beside the head, then high over it
 */
export const EXCITED: Record<string, Pose[]> = {
  clap: [2.3, 2.47].map((t) => seated('sitclap', t, { clipHands: [0, -0.115, 0.02] })),
  pump: [0.5, 1.05].map((t) => seated('sitcheer', t)),
};

/**
 * Getting to the feet: two moments of the clip that gets up out of a chair, between sitting and
 * standing (the pelvis comes forward off the seat as it rises). Played backwards, sitting down.
 */
export const RISE: Pose[] = [moment('standcheer', 0.45, { stand: [0, 0, -0.16] }), moment('standcheer', 0.57, { stand: [0, 0, -0.06] })];

/**
 * The ways of cheering on the feet: three moments each from a Mixamo clip (clips.json), played
 * round and round.
 *   up       both arms up, waving
 *   jump     a crouch, then both arms thrown straight up
 *   ovation  clapping at the chest: apart, closing, together
 *   fist     one fist pumping by the head
 *   pump     a fist punched high over the head (the middle of a stand-up-and-cheer clip)
 */
export const CHEERS: Record<string, Pose[]> = {
  up: [0, 0.35, 1.0].map((t) => moment('cheer', t)),
  jump: [0.4, 0.52, 0.78].map((t) => moment('victory', t)),
  ovation: [2.07, 2.25, 2.35].map((t) => moment('clap', t)),
  fist: [0.05, 0.2, 0.4].map((t) => moment('rally', t)),
  pump: [0.85, 1.0, 1.35].map((t) => moment('standcheer', t)),
};
