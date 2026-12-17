import { Rng } from '../core/rng.ts';
import { TEAMS, prospectName, type Position, type TeamDef } from '../data/teams.ts';

/**
 * The MyCareer draft. Pure: unit tested.
 *
 * One round, one pick a team. The order is a lottery weighted to the weakest teams, and where the
 * player goes is drawn at random. No money is involved: the draft only decides which team the
 * career is played for (and so which matchups, at which odds, the player is offered), how good a
 * prospect the rookie is and how many minutes he starts with.
 */

export interface DraftPick {
  pick: number;
  teamId: string;
  first: string;
  last: string;
  pos: Position;
  ovr: number;
  you: boolean;
}

export interface Draft {
  picks: DraftPick[];
  /** The player's pick, from 1. */
  yours: number;
}

const POSITIONS: Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

/**
 * The base a prospect's ratings are built around: 76 at the top of the draft, 70 at the end (the
 * finished player's overall comes out a few points above his base).
 */
export function prospectOvr(pick: number, picks = TEAMS.length): number {
  return Math.round(76 - ((pick - 1) / Math.max(1, picks - 1)) * 6);
}

/** About where a prospect's overall lands for his base. */
const SHOWN = 4;

/** The share of the minutes a rookie starts with: a top pick plays more from day one. */
export function rookieMinutes(pick: number, picks = TEAMS.length): number {
  return Math.round((0.55 - ((pick - 1) / Math.max(1, picks - 1)) * 0.25) * 100) / 100;
}

/** The draft order: the weakest teams pick first, give or take a little lottery luck. */
export function draftOrder(seed: string, teams: readonly TeamDef[] = TEAMS): TeamDef[] {
  const rng = new Rng(`draft-order:${seed}`);
  return teams
    .map((t) => ({ t, key: t.ovr + rng.gauss() * 1.6 }))
    .sort((a, b) => a.key - b.key)
    .map((x) => x.t);
}

export function runDraft(seed: string, you: { first: string; last: string; pos: Position }, teams: readonly TeamDef[] = TEAMS): Draft {
  const order = draftOrder(seed, teams);
  const rng = new Rng(`draft:${seed}`);
  const yours = rng.int(1, order.length);
  const taken = new Set<string>([`${you.first} ${you.last}`.toLowerCase()]);
  for (const t of teams) for (const p of t.roster) taken.add(p.name.toLowerCase());
  const picks = order.map((team, i): DraftPick => {
    const pick = i + 1;
    if (pick === yours) return { pick, teamId: team.id, first: you.first, last: you.last, pos: you.pos, ovr: prospectOvr(pick, order.length) + SHOWN, you: true };
    let n = prospectName(rng);
    for (let k = 0; k < 20 && taken.has(`${n.first} ${n.last}`.toLowerCase()); k++) n = prospectName(rng);
    taken.add(`${n.first} ${n.last}`.toLowerCase());
    return { pick, teamId: team.id, first: n.first, last: n.last, pos: rng.pick(POSITIONS), ovr: prospectOvr(pick, order.length) + SHOWN + rng.int(-1, 1), you: false };
  });
  return { picks, yours };
}

export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}TH`;
  return `${n}${['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH'}`;
}
