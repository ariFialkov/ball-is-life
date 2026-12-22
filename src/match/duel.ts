/**
 * A side bet's duel, and the rules that steer it. Pure: unit tested.
 *
 * A side bet sets one of the player's men (A) against one of theirs (B): A to have MORE points than
 * B when the quarter ends (level is not more). It is its own Pick One round on the platform, which
 * decides it the moment it is taken; the court then plays it out, as it does the game itself:
 * - `need` is who the platform's result needs on top: 'a' (A strictly ahead) or 'b' (A level or behind).
 * - A basket that would put the result out of reach does not count (it is missed): B's when A has
 *   to stay ahead, A's when B could no longer answer in the time left.
 * - The man who has points to find is fed and shoots better; the other sees less of the ball.
 * - When there is only just time left for the points still needed (`duelCritical`), it is forced:
 *   he gets the ball, his shot goes in and nobody takes it off him. For B that is his own team's
 *   bots; for A the bots take over the player's team until he is in front (a person may be holding
 *   the ball on purpose).
 * An offer is only made when there is time for either result with room to spare (`duelFeasible`),
 * and only in the first three quarters, so a duel never meets the endgame that lands the game's own
 * result: neither can get in the other's way.
 */

export type DuelSide = 'a' | 'b';

/**
 * Worst-case seconds for one forced basket: by A (the bots have the player's team; the longest of
 * some hundreds measured in ordinary play was 32) and by B (after the player's team has used a whole shot clock).
 */
export const DUEL_TRIP_A = 36;
export const DUEL_TRIP_B = 36;
/** Seconds on top of the trips before forcing starts (one basket in the harshest tests took 48 seconds). */
export const DUEL_SPARE = 16;
/** Seconds in hand asked for before a basket that B (or A) would have to answer may count. */
export const DUEL_CUSHION = 8;
/** Seconds in hand asked for, on top of all that, before a duel is offered at all. */
export const DUEL_SLACK = 18;

/** The points that still have to swing for `need` to hold: none when it holds as things stand. */
export function duelSwing(lead: number, need: DuelSide): number {
  return need === 'a' ? Math.max(0, 1 - lead) : Math.max(0, lead);
}

/**
 * The game clock it takes, at worst, to force `points` for this side. A forced basket is a three
 * whenever three or more are still needed (he steps out behind the line for it), else a two.
 */
export function duelTime(points: number, who: DuelSide): number {
  if (points <= 0) return 0;
  return Math.ceil(points / 3) * (who === 'a' ? DUEL_TRIP_A : DUEL_TRIP_B) + DUEL_SPARE;
}

/** Only just time left for the points still needed: the forcing is on. */
export function duelCritical(lead: number, need: DuelSide, left: number): boolean {
  const s = duelSwing(lead, need);
  return s > 0 && left <= duelTime(s, need);
}

/**
 * Whether a basket by `who` worth `pts` may count, with `lead` (A's points less B's) before it and
 * `left` seconds of the quarter to go. One that helps the need always may. B's never may cost A a
 * lead he has to keep (A getting it back would be up to a person). A's may put him ahead of a B who
 * has to end level or better only while B's bots still have time to answer.
 */
export function duelMayScore(who: DuelSide, pts: number, lead: number, need: DuelSide | null, left: number): boolean {
  // (Being placed: the platform has not answered yet, and nothing moves between the two of them.)
  if (!need) return false;
  if (who === need) return true;
  const after = lead + (who === 'a' ? pts : -pts);
  if (need === 'a') return after >= 1;
  return after <= 0 || left > duelTime(after, 'b') + DUEL_CUSHION;
}

/**
 * How much of his team's offence a duel player should be when bots run it (1 as usual): nothing
 * while his basket could not count, a lot while he has points to find, a little less than usual
 * while the other man has to stay ahead of him.
 */
export function duelUse(who: DuelSide, lead: number, need: DuelSide | null, left: number): number {
  if (!need || !duelMayScore(who, 2, lead, need, left)) return 0;
  const swing = duelSwing(lead, need);
  if (who === need) return swing > 0 ? (left < duelTime(swing, need) + 20 ? 5 : 3) : 1.3;
  return 0.5;
}

/**
 * The last stretch before the forcing: the man with points to find does not miss what he takes (so
 * a person who is shooting with him gets there himself, and the bots rarely have to step in).
 */
export function duelWarm(lead: number, need: DuelSide, left: number): boolean {
  const s = duelSwing(lead, need);
  return s > 0 && left <= duelTime(s, need) + 25;
}

/**
 * How a duel player's shot is helped or hindered (a multiple of its chance): the man with points to
 * find shoots better, the man whose basket would have to be answered a little worse.
 */
export function duelShot(who: DuelSide, pts: number, lead: number, need: DuelSide | null): number {
  if (!need) return 1;
  if (who === need) return duelSwing(lead, need) > 0 ? 1.8 : 1.15;
  const after = lead + (who === 'a' ? pts : -pts);
  return duelSwing(after, need) > 0 ? 0.7 : 1;
}

/**
 * The chance the offer is priced at, from where the two stand: even when A is level or a little
 * ahead, longer the further behind he is; null when they are too far apart for a fair bet.
 */
export function duelChance(lead: number): number | null {
  if (lead > 3 || lead < -6) return null;
  return lead >= 0 ? 0.5 : lead >= -3 ? 1 / 3 : 0.2;
}

/** Whether there is time for either result from this standing, with room to spare: only then is a duel offered. */
export function duelFeasible(lead: number, left: number): boolean {
  return left >= Math.max(duelTime(duelSwing(lead, 'a'), 'a'), duelTime(duelSwing(lead, 'b'), 'b')) + DUEL_SLACK;
}

/**
 * A side bet's stake: between a fifth of the game's stake and twice it, on one of the amounts the
 * platform takes, and within the balance. `roll` (0..1) says where in that range; null when no
 * amount fits.
 */
export function sideStake(amounts: readonly number[], gameStake: number, balance: number, roll: number): number | null {
  const lo = gameStake * 0.2;
  const hi = gameStake * 2;
  const ok = amounts.filter((a) => a >= lo - 1e-9 && a <= hi + 1e-9 && a <= balance);
  if (!ok.length) return null;
  // (Evenly in the logarithm, so a small side bet is as likely as a big one.)
  const want = lo * Math.pow(hi / lo, Math.min(1, Math.max(0, roll)));
  return ok.reduce((best, a) => (Math.abs(Math.log(a / want)) < Math.abs(Math.log(best / want)) ? a : best));
}
