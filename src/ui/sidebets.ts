/**
 * Side bets in a Quick Game: the offers, the card they come up on, and their settlement.
 *
 * Now and then in the first three quarters a bet comes up on two men, one of the player's and one of
 * theirs: his to have MORE points than theirs when the quarter ends. Which two, and at what price,
 * follows the game: men who have been scoring, close to each other in points; even money when the
 * player's man is level or just ahead, longer the further behind he is. The stake is set by the
 * game: between a fifth of the game's stake and twice it.
 *
 * One button takes it (B, R1 / RB, or a tap on the card); left alone it goes away, declined. Taken,
 * it is a Pick One round of its own on the platform: decided there at once, played out on the court
 * (match/duel.ts), then reported and collected when the quarter ends. No round knows of another.
 */
import type { Athlete, Match, MatchEvent } from '../match/match.ts';
import { DUEL_SLACK, duelChance, duelFeasible, duelSwing, duelTime, sideStake } from '../match/duel.ts';
import { periodName } from '../match/hud.ts';
import { platform, PlatformError, type Round } from '../platform/rollerz.ts';
import type { Line } from '../platform/lines.ts';
import { buttonNames, type Input } from '../engine/input.ts';
import { teamAccent, isLight, type TeamDef } from '../data/teams.ts';
import { audio } from '../engine/audio.ts';
import { Rng } from '../core/rng.ts';
import { notify } from './common.ts';

/** How long an offer stays up, seconds. */
const OFFER_SECONDS = 9;
/** How long a result stays up. */
const RESULT_SECONDS = 5;

export interface SideResult {
  label: string;
  stake: number;
  odds: number;
  /** What the platform paid; null when it could not be settled yet. */
  paid: number | null;
}

interface Offer {
  a: Athlete;
  b: Athlete;
  line: Line;
  stake: number;
  period: number;
}

type State =
  | { at: 'idle' }
  | { at: 'offer'; offer: Offer; left: number }
  | { at: 'placing'; offer: Offer }
  | { at: 'on'; offer: Offer; round: Round }
  | { at: 'result'; left: number };

/** The pair the game would offer a bet on now, best first by how much is going on between them; null when there is none. */
export function pickPair(
  mine: readonly Athlete[],
  theirs: readonly Athlete[],
  clock: number,
  o: { recent: (a: Athlete) => number; guards: (a: Athlete) => Athlete | null; roll: () => number },
): { a: Athlete; b: Athlete } | null {
  let best: { a: Athlete; b: Athlete } | null = null;
  let bs = -Infinity;
  for (const a of mine)
    for (const b of theirs) {
      const lead = a.stats.pts - b.stats.pts;
      if (duelChance(lead) === null || !duelFeasible(lead, clock)) continue;
      // Men who are scoring, and lately; close to each other; and the men who guard each other.
      let s = Math.min(a.stats.pts, 14) * 0.25 + Math.min(b.stats.pts, 14) * 0.25 + o.recent(a) + o.recent(b) - Math.abs(lead) * 0.35;
      if (o.guards(a) === b) s += 1.2;
      if (a.def.pos === b.def.pos) s += 0.6;
      s += (a.def.ratings.ovr + b.def.ratings.ovr) / 100 + o.roll() * 1.2;
      if (s > bs) {
        bs = s;
        best = { a, b };
      }
    }
  return best;
}

export class SideBets {
  /** Every side bet of the game, as it was settled. */
  readonly results: SideResult[] = [];
  private el: HTMLElement;
  private state: State = { at: 'idle' };
  private rng: Rng;
  /** When this quarter's offer may come up (seconds left on its clock), and whether it has been dealt with. */
  private plan = { period: 0, at: 0, done: true };
  private lastScore = new Map<Athlete, number>();
  private inFlight: Promise<unknown> = Promise.resolve();
  private sig = '';
  /** The player has pressed for the offer on screen. */
  private wanted = false;
  private gone = false;

  constructor(
    root: HTMLElement,
    private match: Match,
    private input: Input,
    private o: { gameStake: number; teams: [TeamDef, TeamDef]; auto?: boolean },
  ) {
    this.rng = new Rng(`side:${match.opts.seed ?? ''}`);
    this.el = document.createElement('div');
    this.el.className = 'sidebet';
    // (A tap or a click on the card takes the bet.)
    this.el.addEventListener('pointerdown', (e) => {
      if (this.state.at !== 'offer') return;
      e.preventDefault();
      e.stopPropagation();
      this.take();
    });
    root.appendChild(this.el);
  }

  /** Once a frame while the game is being played (not paused, not in a replay). */
  update(dt: number, events: MatchEvent[]) {
    const m = this.match;
    for (const e of events) {
      if (e.type === 'score' && e.athlete) this.lastScore.set(e.athlete, m.time);
    }
    const st = this.state;
    if (st.at === 'idle') this.maybeOffer();
    else if (st.at === 'offer') {
      st.left -= dt;
      const lead = st.offer.a.stats.pts - st.offer.b.stats.pts;
      // Left alone, or the moment has passed: it goes, declined.
      if (st.left <= 0 || !this.stillGood(st.offer, lead)) this.idle();
      else if (this.input.state.pressed.bet || this.o.auto || this.wanted) this.take();
    } else if (st.at === 'on') {
      // Decided when its quarter ends (or when the rest of the game is simulated).
      if (m.duel?.result) this.decided();
      else platform.live(st.round, m.duelLead > 0, m.duelLead);
    } else if (st.at === 'result') {
      st.left -= dt;
      if (st.left <= 0) this.idle();
    }
    this.draw();
  }

  /** Resolves when nothing of a side bet is on its way to or from the platform. */
  flush(): Promise<void> {
    return this.inFlight.then(
      () => undefined,
      () => undefined,
    );
  }

  /** Whether a side bet is being placed right now (the game must not be simulated ahead until it is). */
  get placing() {
    return this.state.at === 'placing';
  }

  destroy() {
    this.gone = true;
    this.el.remove();
  }

  // ---------------------------------------------------------------------------

  private idle() {
    this.state = { at: 'idle' };
    this.wanted = false;
  }

  private maybeOffer() {
    const m = this.match;
    if (m.period > 3 || m.finished) return;
    if (this.plan.period !== m.period) {
      // One a quarter, somewhere in its first part (not every quarter).
      this.plan = { period: m.period, at: m.opts.quarterLength * this.rng.float(0.72, 1), done: !this.rng.chance(0.9) };
    }
    if (this.plan.done || (m.phase !== 'live' && m.phase !== 'inbound') || m.clock > this.plan.at) return;
    if (m.duel && !m.duel.result) return;
    // Too late in the quarter for any bet: none this time.
    if (!duelFeasible(0, m.clock)) {
      this.plan.done = true;
      return;
    }
    if (!platform.ready || !m.sideBetOk) return;
    const pair = pickPair(m.onCourt(0), m.onCourt(1), m.clock, {
      recent: (a) => Math.max(0, 1.5 - (m.time - (this.lastScore.get(a) ?? -99)) / 20),
      guards: (a) => m.matchup(a),
      roll: () => this.rng.next(),
    });
    if (!pair) return;
    const line = platform.lineFor(duelChance(pair.a.stats.pts - pair.b.stats.pts)!);
    if (!line) return;
    const stake = sideStake(platform.stakes(line), this.o.gameStake, platform.balance, this.rng.next());
    if (stake === null || !platform.canSide(stake, line)) return;
    this.plan.done = true;
    this.state = { at: 'offer', offer: { ...pair, line, stake, period: m.period }, left: OFFER_SECONDS };
    audio.ui('slide');
  }

  /** The offer still stands: same quarter, its price still fits where the two are, and there is time for either result. */
  private stillGood(o: Offer, lead: number): boolean {
    const m = this.match;
    if (m.period !== o.period || m.finished || !m.sideBetOk) return false;
    const chance = duelChance(lead);
    if (chance === null || platform.lineFor(chance)?.choice !== o.line.choice || platform.lineFor(chance)?.preset !== o.line.preset) return false;
    // (A little less room than when it came up: it has been on screen a few seconds.)
    return m.clock >= Math.max(duelTime(duelSwing(lead, 'a'), 'a'), duelTime(duelSwing(lead, 'b'), 'b')) + DUEL_SLACK - 10;
  }

  private take() {
    const st = this.state;
    if (st.at !== 'offer') return;
    // (Remembered: if it cannot be taken this instant, it is as soon as it can.)
    this.wanted = true;
    const { offer } = st;
    const m = this.match;
    // (A shot of either man's already in the air comes down first: the press is good a moment later.)
    if (m.shotInAirBy(offer.a) || m.shotInAirBy(offer.b)) return;
    if (!this.stillGood(offer, offer.a.stats.pts - offer.b.stats.pts) || !platform.canSide(offer.stake, offer.line)) {
      this.idle();
      return;
    }
    audio.ui('confirm');
    this.wanted = false;
    this.state = { at: 'placing', offer };
    // From now until the platform answers, nothing counts between the two of them.
    m.openDuel(offer.a, offer.b);
    const label = `Side bet · ${offer.a.def.last} over ${offer.b.def.last}, ${periodName(offer.period)} quarter`;
    const job = platform.playSide({ label, stake: offer.stake, line: offer.line, context: { a: offer.a.def.name, b: offer.b.def.name, period: offer.period } }).then(
      (round) => {
        m.setDuelNeed(round.hit);
        this.state = { at: 'on', offer, round };
        // (The quarter ended before the answer came: it is decided on what was shown.)
        if (m.duel?.result) this.decided();
      },
      (e) => {
        m.cancelDuel();
        if (!this.gone) notify(e instanceof PlatformError ? e.message : 'The side bet did not go through.');
        this.idle();
      },
    );
    this.inFlight = this.inFlight.then(() => job);
  }

  /** The quarter is over: the bet is settled on what the court showed. */
  private decided() {
    const st = this.state;
    const d = this.match.duel;
    if (st.at !== 'on' || !d?.result) return;
    const { round, offer } = st;
    const won = d.result.won;
    // The court always lands on the round's result; if it ever did not, Ragency flags the round and the platform's logs say so too.
    if (won !== round.hit) platform.logEvent('warn', 'side_result_mismatch', { roundId: round.id, hit: round.hit, shownWin: won, a: d.result.a, b: d.result.b });
    const entry: SideResult = { label: `${offer.a.def.last.toUpperCase()} ${d.result.a} · ${offer.b.def.last.toUpperCase()} ${d.result.b}`, stake: round.stake, odds: round.odds, paid: null };
    this.results.push(entry);
    this.state = { at: 'result', left: RESULT_SECONDS };
    this.showResult(offer, won ? round.prize : 0, `${d.result.a} – ${d.result.b}`);
    audio.ui(won ? 'win' : 'lose', 0.8);
    const job = platform.settle(round, { won, score: d.result.a - d.result.b }).then(
      (s) => {
        entry.paid = s.paid;
      },
      (e) => {
        if (!this.gone) notify(e instanceof PlatformError ? e.message : 'The side bet could not be settled yet. It settles when you reload.');
      },
    );
    this.inFlight = this.inFlight.then(() => job);
  }

  // ---------------------------------------------------------------------------
  // The card

  private chip(t: TeamDef, a: Athlete, r: boolean) {
    const light = isLight(t.colors.primary);
    return `<div class="sx-man${r ? ' r' : ''}" style="--c:${t.colors.primary};--a:${teamAccent(t)};--tt:${light ? '#05070f' : '#ffffff'}"><i>${a.def.number}</i><b>${a.def.last.toUpperCase()}</b><em>${a.stats.pts}</em></div>`;
  }

  private draw() {
    const st = this.state;
    if (st.at === 'result') return;
    if (st.at === 'idle') {
      if (this.sig) {
        this.sig = '';
        this.el.className = 'sidebet';
      }
      return;
    }
    const { offer } = st;
    const names = buttonNames(this.input.state);
    const key = names ? names.bet : 'TAP';
    const sig = `${st.at}|${offer.a.def.name}|${offer.b.def.name}|${offer.a.stats.pts}|${offer.b.stats.pts}|${key}`;
    if (sig !== this.sig) {
      this.sig = sig;
      const [t0, t1] = this.o.teams;
      const lead = offer.a.stats.pts - offer.b.stats.pts;
      const prize = platform.format(platform.prize(offer.stake, offer.line));
      const duel = `<div class="sx-duel${st.at !== 'offer' ? (lead > 0 ? ' up' : ' down') : ''}">${this.chip(t0, offer.a, false)}<span>VS</span>${this.chip(t1, offer.b, true)}</div>`;
      if (st.at === 'offer')
        this.el.innerHTML = `<div class="sx-card"><div class="sx-head"><b>SIDE BET</b><span>${offer.line.odds.toFixed(2)}×</span></div>${duel}<div class="sx-what"><b>${offer.a.def.last.toUpperCase()}</b> TO HAVE MORE POINTS AT THE END OF THE ${periodName(offer.period)}</div><div class="sx-foot"><div class="sx-price">${platform.format(offer.stake)} <i>PAYS</i> <b>${prize}</b></div><div class="sx-take"><kbd>${key}</kbd> TAKE IT</div></div><i class="sx-timer"></i></div>`;
      else
        this.el.innerHTML = `<div class="sx-card sx-on"><div class="sx-head"><b>SIDE BET</b><span>${st.at === 'placing' ? 'PLACING…' : `${platform.format(offer.stake)} · PAYS ${prize}`}</span></div>${duel}<div class="sx-what">MORE POINTS AT THE END OF THE ${periodName(offer.period)}</div></div>`;
      this.el.className = `sidebet show ${st.at}`;
    }
    if (st.at === 'offer') (this.el.querySelector('.sx-timer') as HTMLElement).style.transform = `scaleX(${Math.max(0, st.left / OFFER_SECONDS).toFixed(3)})`;
  }

  private showResult(offer: Offer, paid: number, score: string) {
    const [t0, t1] = this.o.teams;
    const won = paid > 0;
    this.sig = 'result';
    this.el.innerHTML = `<div class="sx-card sx-on sx-${won ? 'won' : 'lost'}"><div class="sx-head"><b>SIDE BET</b><span>${score}</span></div><div class="sx-duel ${won ? 'up' : 'down'}">${this.chip(t0, offer.a, false)}<span>VS</span>${this.chip(t1, offer.b, true)}</div><div class="sx-out">${won ? `WON <b>+${platform.format(paid)}</b>` : 'LOST'}</div></div>`;
    this.el.className = 'sidebet show result';
  }
}
