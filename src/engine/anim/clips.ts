/**
 * Ready-made animation clips for the menus (the idles a player stands in while you pick a team, and
 * a dribble on the spot): Mixamo animations baked onto the game's skeleton by tools/anim/bake.mjs. On the court every
 * movement is still made by the game's own code (see character.ts); a clip only plays where a
 * player has nothing to do but stand there.
 */
export interface Clip {
  fps: number;
  frames: number;
  duration: number;
  /** The hips' offset from standing, three numbers a frame, in units of body height. */
  hips: number[];
  /** A quaternion per bone per frame, in SKELETON_BONES order. */
  rot: number[];
}

/** The standing idles, plainest first. */
export const IDLE_CLIPS = ['idle', 'ready', 'proud'] as const;
/** Dribbling on the spot: the upright one, then the low one. The ball is worked out from the hand (Character.clipBall). */
export const DRIBBLE_CLIPS = ['dribble2', 'dribble'] as const;

let clips: Record<string, Clip> = {};
let loading: Promise<void> | null = null;

/** Fetches the clips once. Without them a menu player falls back to the coded idle. */
export function preloadClips(): Promise<void> {
  loading ??= fetch(`${import.meta.env.BASE_URL}anim/clips.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .then((c) => {
      clips = c;
    })
    .catch(() => undefined);
  return loading;
}

export function getClip(name: string): Clip | null {
  return clips[name] ?? null;
}
