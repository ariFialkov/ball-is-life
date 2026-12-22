import { platform, PlatformError, type Round } from '../platform/rollerz.ts';
import type { ModeId } from '../app/store.ts';
import type { Line } from '../platform/lines.ts';
import type { Match } from '../match/match.ts';
import type { ResultRound } from './screens/results.ts';
import type { SideResult } from './sidebets.ts';
import { notify } from './common.ts';
import { audio } from '../engine/audio.ts';

/**
 * Places a round from a button: the button shows the wait, a refusal is shown to the player.
 * Resolves to the round, or null when the platform refused it.
 */
export async function placeRound(btn: HTMLElement, req: { mode: ModeId; label: string; stake: number; line: Line | null; context?: Record<string, unknown>; early?: boolean }): Promise<Round | null> {
  const b = btn as HTMLButtonElement;
  if (b.disabled) return null;
  if (!req.line) {
    notify('No line available for this game right now.');
    return null;
  }
  const label = b.textContent;
  b.disabled = true;
  b.textContent = 'PLACING…';
  try {
    const round = await platform.play({ ...req, line: req.line });
    audio.ui('pick');
    return round;
  } catch (e) {
    notify(e instanceof PlatformError ? e.message : 'The play did not go through. Try again.');
    return null;
  } finally {
    b.textContent = label;
    b.disabled = false;
  }
}

/** What the game shows of the payout as the match runs: the prize while the player's side leads. */
export function liveWin(round: Round) {
  return (m: Match) => platform.live(round, m.scores[0] > m.scores[1], m.scores[0]);
}

/** Reports and collects a played-out round. A round that cannot settle now is settled on the next launch. */
export async function settleRound(round: Round, won: boolean, score: number): Promise<ResultRound> {
  // The court should always land on the round's result; if it ever does not, Ragency flags the
  // round and the platform's logs say so too. The payout and every mode follow the platform.
  if (won !== round.hit) platform.logEvent('warn', 'court_result_mismatch', { roundId: round.id, hit: round.hit, shownWin: won, score });
  try {
    const s = await platform.settle(round, { won, score });
    return { id: round.id, stake: round.stake, odds: round.odds, paid: s.paid };
  } catch (e) {
    notify(e instanceof PlatformError ? e.message : 'The round could not be settled yet. It settles when you reload.');
    return { id: round.id, stake: round.stake, odds: round.odds, paid: null };
  }
}

/** The side bets of a game, a line each for the results screen. */
export function sideLines(sides: SideResult[]): string[] {
  if (!sides.length) return [];
  const net = sides.reduce((n, s) => n + (s.paid ?? 0) - s.stake, 0);
  return [
    ...sides.map((s) => `SIDE BET · ${s.label} · ${platform.format(s.stake)} @ ${s.odds.toFixed(2)}× · ${s.paid == null ? 'SETTLES ON RELOAD' : s.paid > 0 ? `WON ${platform.format(s.paid)}` : 'LOST'}`),
    `SIDE BETS ${net >= 0 ? '+' : '−'}${platform.format(Math.abs(net))} OVERALL`,
  ];
}

/** The strip line in the game: what the round is on. */
export function roundStrip(round: Round) {
  return `${platform.format(round.stake)} @ ${round.odds.toFixed(2)}× · WIN PAYS ${platform.format(round.prize)}`;
}
