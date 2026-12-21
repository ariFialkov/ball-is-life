/**
 * How the bots think on offence. A ball handler weighs his choices (shoot, drive, pass to each
 * teammate, post up, pump fake, call a screen, keep probing) by what each is worth in expected
 * points, then leans that by three things:
 *
 * - the player: what he is good at (his ratings and position: see playerLean);
 * - the team: its style (threes, inside, pace...), and the hot hand;
 * - the game so far: what has been working for his team from each part of the floor, and what the
 *   defence has been taking away (see ShotBook and zoneLean).
 *
 * Everything here is plain arithmetic on numbers the match hands in, so it can be tested on its own.
 */
import type { Ratings, TeamDef } from '../data/teams.ts';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where a shot is from: at the rim (layups, dunks), a floater, the mid-range (post moves too), a three. */
export type Zone = 'rim' | 'float' | 'mid' | 'three';
export const ZONES: readonly Zone[] = ['rim', 'float', 'mid', 'three'];

/** A team's shots from one zone this game: attempts (a blocked one counts for more) and points. */
export interface ZoneBook {
  att: number;
  pts: number;
}
export type ShotBook = Record<Zone, ZoneBook>;

/** What a shot from each zone usually yields (points per attempt): the yardstick a team's own results are read against. */
export const ZONE_PAR: Record<Zone, number> = { rim: 1.2, float: 0.92, mid: 0.86, three: 1.05 };
/** A team's book starts as if it had taken this many shots at par from every zone, so a make or two doesn't swing it. */
const PRIOR = 5;

export function newShotBook(): ShotBook {
  return { rim: { att: 0, pts: 0 }, float: { att: 0, pts: 0 }, mid: { att: 0, pts: 0 }, three: { att: 0, pts: 0 } };
}

export function zoneOf(s: { dunk?: boolean; layup?: boolean; floater?: boolean; three: boolean }): Zone {
  return s.dunk || s.layup ? 'rim' : s.floater ? 'float' : s.three ? 'three' : 'mid';
}

/** A shot settled: `pts` scored (0 for a miss). A blocked shot weighs as one and a half misses: the defence is sitting on it. */
export function noteShot(book: ShotBook, zone: Zone, pts: number, blocked = false) {
  book[zone].att += blocked ? 1.5 : 1;
  book[zone].pts += pts;
}

/**
 * How much a team leans on a zone right now (0.7 .. 1.35): its points per attempt there this game
 * against par. What is falling gets gone back to; what keeps missing or getting blocked gets less.
 */
export function zoneLean(book: ShotBook, zone: Zone): number {
  const b = book[zone];
  const par = ZONE_PAR[zone];
  const ppa = (b.pts + PRIOR * par) / (b.att + PRIOR);
  return clamp(ppa / par, 0.7, 1.35);
}

/**
 * The share of its shots a team of each style means to take from each zone. A team that has gone to
 * one zone more than its share leans back toward the others (see dietLean): it mixes it up, so the
 * defence cannot sit on one thing.
 */
export const STYLE_DIET: Record<TeamDef['style'], Record<Zone, number>> = {
  balanced: { rim: 0.33, float: 0.08, mid: 0.22, three: 0.37 },
  threes: { rim: 0.27, float: 0.07, mid: 0.16, three: 0.5 },
  inside: { rim: 0.43, float: 0.09, mid: 0.24, three: 0.24 },
  pace: { rim: 0.4, float: 0.08, mid: 0.15, three: 0.37 },
  defense: { rim: 0.31, float: 0.08, mid: 0.26, three: 0.35 },
};

/** How much a team leans toward a zone to keep to its diet (0.4 .. 1.8): above 1 for a zone it has gone to less than its share. */
export function dietLean(book: ShotBook, zone: Zone, style: TeamDef['style']): number {
  const diet = STYLE_DIET[style];
  let total = 0;
  for (const z of ZONES) total += book[z].att;
  // (As if it had already taken a few shots exactly to its diet: the first shots don't swing it.)
  const share = (book[zone].att + DIET_PRIOR * diet[zone]) / (total + DIET_PRIOR);
  return clamp(Math.pow(diet[zone] / share, 2.5), 0.4, 1.8);
}
const DIET_PRIOR = 6;

/** What a player leans toward on offence (1 is neutral), from his ratings, position and his team's style. */
export interface Lean {
  rim: number;
  float: number;
  mid: number;
  three: number;
  /** Backing a defender down for a hook or a short fadeaway. */
  post: number;
  /** Seeing the open man. */
  pass: number;
}

export function playerLean(r: Ratings, pos: string, height: number, style: TeamDef['style']): Lean {
  const big = pos === 'C' || pos === 'PF' || height >= 2.04;
  const guard = pos === 'PG' || pos === 'SG';
  const lean: Lean = {
    three: r.three < 62 ? 0.3 : clamp(1 + (r.three - 76) / 50, 0.6, 1.3),
    mid: clamp(1 + (r.mid - 76) / 55, 0.7, 1.25),
    rim: clamp(1 + ((r.inside + r.dunk + r.speed) / 3 - 76) / 50, 0.72, 1.3),
    float: clamp(1 + ((r.inside + r.mid) / 2 - 76) / 50, 0.6, 1.2) * (guard ? 1 : big ? 0.55 : 0.8),
    post: big && r.inside >= 70 ? clamp(1 + (r.inside - 74) / 40, 0.85, 1.35) : r.mid >= 80 ? 0.9 : 0.55,
    pass: clamp(1 + (r.pass - 76) / 50, 0.75, 1.3),
  };
  if (style === 'threes') lean.three *= 1.15;
  if (style === 'inside') {
    lean.rim *= 1.15;
    lean.post *= 1.2;
    lean.three *= 0.92;
  }
  if (style === 'pace') lean.rim *= 1.08;
  return lean;
}

/**
 * What a bot expects of a jumper: the game's own make chance for it (base by spot, the shooter's
 * rating, the contest on him, the fall-off from deep), at an ordinary release, before the director.
 */
export function jumperChance(o: { three: boolean; dist: number; rating: number; contest: number; deep?: number }): number {
  const base = o.three ? 0.4 * (o.deep ?? 1) : o.dist < 4.5 ? 0.52 : 0.46;
  return clamp(base * Math.pow(o.rating / 78, 1.3) * (1 - 0.55 * Math.min(1, o.contest)) * 1.025, 0, 0.97);
}

/** What a bot expects of a finish at the rim: a layup, or a dunk when he can dunk and has room to. */
export function rimChance(o: { inside: number; contest: number; canDunk: boolean }): number {
  const c = Math.min(1, o.contest);
  const layup = 0.68 * Math.pow(o.inside / 78, 1.3) * (1 - 0.55 * c) * 1.025;
  return clamp(o.canDunk ? Math.max(layup, 0.95 * (1 - 0.6 * c)) : layup, 0, 0.97);
}

/** How patient a handler is with the shot clock (s): early he wants a good look, late he takes what is there. */
export function clockUrgency(shotClock: number): number {
  return shotClock > 18 ? 0.86 : shotClock > 10 ? 1 : shotClock > 6 ? 1.15 : 1.4;
}

export interface Option<T> {
  what: T;
  value: number;
}

/**
 * The choice: the best value, each first nudged by a little noise (`rnd` is 0..1) so the same look
 * is not always answered the same way. Options worth nothing are never taken.
 */
export function choose<T>(options: Option<T>[], rnd: () => number, noise = 0.14): Option<T> | null {
  let best: Option<T> | null = null;
  let bestV = 0;
  for (const o of options) {
    if (!(o.value > 0)) continue;
    const v = o.value * (1 + (rnd() * 2 - 1) * noise);
    if (v > bestV) {
      bestV = v;
      best = o;
    }
  }
  return best;
}
