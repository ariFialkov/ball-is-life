/**
 * Pick One pricing, read from the platform session. Pure: unit tested.
 *
 * Every game the player bets on is one Pick One round: the player "backs" one option of a preset
 * and the round hits when that option is drawn. A preset publishes how many options it has (or
 * their weights) and its RTP; an option drawn with chance p pays rtp / p times the stake. These
 * prices are the platform's: the game only chooses which preset and option fits a matchup (a
 * line), so the payout and its chance always come from the platform.
 */

export interface Line {
  /** Preset name, as session.presets lists it. */
  preset: string;
  /** The Pick One choice to back, 'option1' to 'option5'. */
  choice: string;
  /** Chance the backed option is drawn (0..1). */
  p: number;
  /** What a hit pays, as a multiple of the stake. */
  odds: number;
}

interface PresetInfo {
  n?: unknown;
  weights?: unknown;
  rtp?: unknown;
}

/** The distinct lines the session's presets offer, most likely first (lowest multiple first). */
export function linesFromPresets(presets: Record<string, unknown> | undefined): Line[] {
  const out: Line[] = [];
  for (const [preset, raw] of Object.entries(presets ?? {})) {
    const info = (raw ?? {}) as PresetInfo;
    const rtp = Number(info.rtp);
    if (!Number.isFinite(rtp) || rtp <= 0 || rtp > 1) continue;
    if (Array.isArray(info.weights) && info.weights.length >= 2 && info.weights.length <= 5) {
      const ws = info.weights.map(Number);
      const sum = ws.reduce((a, b) => a + b, 0);
      if (!(sum > 0) || ws.some((w) => !(w > 0))) continue;
      ws.forEach((w, i) => out.push({ preset, choice: `option${i + 1}`, p: w / sum, odds: rtp / (w / sum) }));
    } else {
      const n = Number(info.n);
      if (Number.isInteger(n) && n >= 2 && n <= 5) out.push({ preset, choice: 'option1', p: 1 / n, odds: rtp * n });
    }
  }
  // One line per chance (two presets can offer the same one), most likely first.
  const seen = new Set<string>();
  return out
    .sort((a, b) => b.p - a.p)
    .filter((l) => {
      const k = l.p.toFixed(6);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/** The line whose chance is closest to the matchup's (ties go to the more likely line). */
export function lineFor(lines: Line[], chance: number): Line | null {
  let best: Line | null = null;
  let bd = Infinity;
  for (const l of lines) {
    const d = Math.abs(l.p - chance);
    if (d < bd - 1e-9) {
      bd = d;
      best = l;
    }
  }
  return best;
}

/**
 * The line a MyCareer draft pick plays on for the whole career: the first pick gets the longest
 * odds the session offers, the last pick the shortest, and the picks between are spread evenly
 * over the lines in between. `lines` is most likely first, as linesFromPresets returns it.
 */
export function lineForPick(lines: Line[], pick: number, picks: number): Line | null {
  if (!lines.length || picks < 1) return null;
  const fromLast = Math.min(picks, Math.max(1, Math.round(pick)));
  const i = Math.floor(((picks - fromLast) / picks) * lines.length);
  return lines[Math.min(lines.length - 1, Math.max(0, i))];
}

/** What a hit pays, in minor units: the stake times the odds, rounded to the nearest unit as the platform does. */
export function prizeFor(stake: number, odds: number): number {
  return Math.round(stake * odds + 1e-9);
}

/**
 * A team's chance in a matchup, from the overall ratings: about even between equals, longer for an
 * underdog. A favourite still gets the shortest line the platform offers.
 */
export function matchupChance(userOvr: number, oppOvr: number): number {
  return Math.min(0.5, Math.max(0.15, 0.5 - (oppOvr - userOvr) * 0.022));
}

/** The player's chance of winning an All-Star contest against three bots, from the contest rating. */
export function contestChance(userRating: number, botRatings: number[]): number {
  const avg = botRatings.reduce((a, b) => a + b, 0) / Math.max(1, botRatings.length);
  return Math.min(0.45, Math.max(0.15, 0.25 + (userRating - avg) * 0.012));
}

export function formatOdds(odds: number): string {
  return `${odds.toFixed(2)}×`;
}
