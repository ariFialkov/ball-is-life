// Match scripts: how a game should unfold so it lands on a result that is already decided.
// The result itself (win or loss) always comes from the Rollerz platform round; nothing here
// decides money. Pure, no DOM: unit tested.

import { Rng, clamp } from './rng.ts';

/**
 * A match script: the predetermined result for one game plus a target margin
 * trajectory the on-court director steers towards. Margins are (userTeam - opponent).
 */
export interface MatchScript {
  userWins: boolean;
  /** Final margin in points, positive when the user's team wins. */
  margin: number;
  /** Target margins sampled at evenly spaced fractions of game time (index 0 = tip-off, last = final). */
  checkpoints: number[];
  /** Number of lead changes the script intends (cosmetic / telemetry). */
  leadChanges: number;
}

/**
 * Draw a realistic final margin. Most games are decided by single digits;
 * blowouts are rare. Always >= 1.
 */
export function drawMargin(rng: Rng, gap = 0): number {
  const base = Math.abs(rng.gauss()) * 6 + 1 + Math.max(0, gap) * 0.25;
  return clamp(Math.round(base), 1, 24);
}

/**
 * Build a margin trajectory (Brownian bridge) that starts at 0 and lands on
 * the final margin, with enough variance that leads change hands.
 */
export function makeMatchScript(rng: Rng, userWins: boolean, margin: number, steps = 16): MatchScript {
  const target = userWins ? margin : -margin;
  const walk: number[] = [0];
  const sigma = 4.5;
  for (let i = 1; i <= steps; i++) walk.push(walk[i - 1] + rng.gauss() * sigma);
  const drift = walk[steps] - target;
  const checkpoints = walk.map((v, i) => Math.round(v - drift * (i / steps)));
  checkpoints[0] = 0;
  checkpoints[steps] = target;
  // Guarantee the result is unambiguous near the end so the director does not
  // need to force a late swing: the last two checkpoints share the final sign.
  const sign = Math.sign(target);
  const penultimate = checkpoints[steps - 1];
  checkpoints[steps - 1] = penultimate * sign > 0 ? penultimate : sign * Math.max(1, Math.ceil(margin / 2));
  let leadChanges = 0;
  let last = 0;
  for (const c of checkpoints) {
    const s = Math.sign(c);
    if (s !== 0 && last !== 0 && s !== last) leadChanges++;
    if (s !== 0) last = s;
  }
  return { userWins, margin, checkpoints, leadChanges };
}

/**
 * The script for a game whose result came from a platform round: the user's team wins when the
 * round hit. `gap` is the rating edge of the winning side (it widens the likely margin); `seed`
 * makes the same round always unfold the same way.
 */
export function scriptForResult(userWins: boolean, gap: number, seed: string): MatchScript {
  const rng = new Rng(`script:${seed}`);
  return makeMatchScript(rng, userWins, drawMargin(rng, userWins ? gap : -gap));
}

/**
 * All-Star contest standings for a platform round: first place when the round hit, otherwise
 * second to fourth; which bots finish above the user follows from the place.
 */
export function contestPlacement(won: boolean, seed: string, bots = 3): { place: number; botsAbove: boolean[] } {
  const rng = new Rng(`placement:${seed}`);
  const place = won ? 1 : rng.int(2, bots + 1);
  const botsAbove = new Array(bots).fill(false);
  const order = rng.shuffle([...Array(bots).keys()]);
  for (let i = 0; i < place - 1; i++) botsAbove[order[i]] = true;
  return { place, botsAbove };
}
