/**
 * The game's only route to money: the Rollerz SDK (the Pick One math engine) and Ragency.
 *
 * Every game the player bets on is one Pick One round. The platform decides it: `play` debits the
 * stake and returns whether the round hits and what it pays; the game then plays the match out to
 * that result (a hit is a win) and settles the round with `collect`, which pays. Nothing on this
 * page can change an outcome or an amount: the page only picks the stake (one of the session's play
 * amounts) and the line (a preset and option), and shows what the platform answered.
 *
 * Side bets (Quick Game). The platform keeps one round open at a time, and refuses a new play until
 * it is collected. So that side bets can be taken during a game, each as a round of its own, a
 * Quick Game's bet is settled with the platform at tip-off (`early`): played, reported to Ragency
 * and collected before the game is shown. The game still plays the result out; its winnings are
 * held back from the balance this client shows until the final (`held`). A side bet is then played
 * when it is taken, played out on the court, and reported and collected when its duel is decided.
 * The rounds are separate plays: none knows of another, and none can change another.
 *
 * Safety rules this client keeps:
 * - One round at a time. A round is written to storage the moment the platform answers the play, so
 *   a reload, a crash or a closed tab never loses it: the next launch collects it (and tells the
 *   player how a game that was settled at tip-off came out).
 * - A play is never sent again blindly. When the platform cannot confirm a play (RECOVER_REQUIRED,
 *   CLIENT_TIMEOUT), the player is asked to reload, and the platform resumes the round on open.
 *   Collect is safe to retry and is retried.
 * - Test outcomes (cheats) only where the server lists them, never on the production URL, and only
 *   when a test build asks for the dev panel.
 * - What the game shows of the payout goes to Ragency as it changes, and is reported once the match
 *   is over, before collect: Ragency checks it against the platform's result.
 */
import { createDevPanel, formatAmount, type DevPanelHandle } from '@rollerz/framework';
import type { Currency, GameSession, PickOneRound } from '@rollerz/types';
import { store, type ModeId, type RoundRecord } from '../app/store.ts';
import { lineFor, lineForPick, linesFromPresets, prizeFor, type Line } from './lines.ts';

/** The platform the build points at (set in .env / .env.production, checked by vite.config). */
export const ROLLERZ_URL: string = import.meta.env.VITE_ROLLERZ_URL ?? 'https://test.rollerz.dev';
export const IS_PROD_URL = /^https:\/\/prod\.rollerz\.dev\/?$/.test(ROLLERZ_URL);

export type PlatformState =
  /** Not started yet. */
  | 'idle'
  | 'connecting'
  | 'ready'
  /** Could not connect; the player can try again. */
  | 'error'
  /** The session is over (expired, signed out, blocked, opened elsewhere): back to the lobby. */
  | 'ended'
  /** The platform could not confirm a play: reloading resumes the round. */
  | 'reload';

/** A round in play: what the platform answered, in the form the screens use. */
export interface Round {
  id: string;
  mode: ModeId;
  stake: number;
  line: Line;
  /** The multiple a hit pays (the round's own). */
  odds: number;
  /** Whether the round hits: the game plays it out as a win. */
  hit: boolean;
  /** What a hit pays (minor units). */
  prize: number;
  /** What this round pays: prize on a hit, 0 otherwise. */
  win: number;
  /** Settled with the platform at tip-off: what it pays is held back until the game has shown it. */
  early?: boolean;
  /** A side bet. */
  side?: boolean;
}

export interface Settled {
  /** What the platform paid at collect (minor units). */
  paid: number;
  balance: number;
  /** Ragency's check of what the game showed. */
  checked: boolean | null;
}

/** A failure the screens show: a message, and whether the player can simply try again. */
export class PlatformError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
    readonly retry: boolean,
  ) {
    super(message);
  }
}

type RecoveryHandler = (record: RoundRecord, paid: number) => void;

const SESSION_END = new Set(['SESSION_EXPIRED', 'PLAYER_UNAUTHORIZED', 'SERVER_UNAUTHORIZED', 'LAUNCH_CREDENTIAL_MISSING', 'LAUNCH_KEY_IN_USE', 'BLOCKED_TERRITORY']);
const RETRY_CONNECT = new Set(['BRIDGE_READY_TIMEOUT', 'BRIDGE_NOT_READY', 'OPEN_TIMEOUT', 'CLIENT_TIMEOUT']);
const HISTORY_CAP = 60;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const codeOf = (e: unknown): string | undefined => (e && typeof e === 'object' && 'code' in e && typeof (e as { code: unknown }).code === 'string' ? (e as { code: string }).code : undefined);
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class Platform {
  state: PlatformState = 'idle';
  /** What the player is told while the state is error / ended / reload. */
  notice = '';
  /** Where 'ended' sends the player. */
  lobby: { url: string; target: '_self' | '_parent' } | null = null;
  session: GameSession | null = null;
  /** The player's balance on the platform. */
  private wallet = 0;
  /** Winnings of a game settled at tip-off that the game has not shown yet. */
  private held = 0;
  /** Messages for the player about rounds settled after a reload. */
  readonly recovered: string[] = [];
  private devPanel: DevPanelHandle | null = null;
  private connecting: Promise<void> | null = null;
  private busy = false;
  private roundIndex = 0;
  private listeners = new Set<() => void>();
  private recoveryHandlers = new Map<ModeId, RecoveryHandler>();
  private lastLive = '';
  private sdk = () => window.RollerzSDK;
  private ragency = () => (typeof window.ragency === 'object' ? window.ragency : null);
  /** Mute from the platform (MUTE_CHANGED); the game's own sound setting still applies. */
  platformMuted = false;

  /** Called when the state, the balance or the session changes. */
  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  /** What a mode does with one of its rounds that was settled after a reload (a playoff loss ends the run). */
  onRecovered(mode: ModeId, fn: RecoveryHandler) {
    this.recoveryHandlers.set(mode, fn);
  }

  get ready() {
    return this.state === 'ready';
  }

  /** The balance the game shows: the platform's, less winnings of a game still being played out. */
  get balance(): number {
    return Math.max(0, this.wallet - this.held);
  }

  get demo() {
    return this.session?.mode !== 'real';
  }

  get currency(): Currency | null {
    return this.session?.currency ?? null;
  }

  /** Whether a round is being played or settled right now. */
  get inRound() {
    return this.busy || !!store.data.pendingRound || !!store.data.heldRound;
  }

  // -------------------------------------------------------------------------
  // Session

  /** Starts the SDK and opens the session. Safe to call again: it connects once. */
  connect(): Promise<void> {
    if (this.state === 'ready' || this.state === 'ended' || this.state === 'reload') return Promise.resolve();
    if (this.connecting) return this.connecting;
    this.connecting = this.doConnect().finally(() => (this.connecting = null));
    return this.connecting;
  }

  private async doConnect() {
    this.setState('connecting');
    const sdk = this.sdk();
    if (!sdk) {
      this.fail('error', 'Could not load the game platform. Check your connection and try again.');
      return;
    }
    try {
      if (!this.initDone) {
        await sdk.init({
          engineId: sdk.Engines.PICK_ONE,
          enableLogging: import.meta.env.DEV && new URLSearchParams(location.search).has('sdklog'),
          platformEvents: {
            MUTE_CHANGED: (msg) => {
              const payload = (msg as { payload?: { muted?: unknown } } | undefined)?.payload;
              this.platformMuted = payload?.muted === true;
              this.emit();
            },
            GAME_CLOSE_REQUESTED: () => {
              this.fail('ended', 'The game was closed.');
              void sdk.close();
            },
          },
        });
        this.initDone = true;
      }
      const session = await sdk.openGame();
      this.session = session;
      this.wallet = session.balance;
      if (import.meta.env.DEV) this.ragency()?.setLogging(true);
      await this.setupDevPanel();
      this.setState('ready');
      await this.recoverPending(session);
    } catch (e) {
      const code = codeOf(e);
      if (code === 'BRIDGE_READY_TIMEOUT' || code === 'BRIDGE_NOT_READY') this.initDone = false;
      if (SESSION_END.has(code ?? '')) this.endSession(e);
      else this.fail('error', RETRY_CONNECT.has(code ?? '') ? 'The game platform is not answering. Try again in a moment.' : messageOf(e));
    }
  }

  private initDone = false;

  private async setupDevPanel() {
    if (this.devPanel || IS_PROD_URL || this.session?.mode === 'real') return;
    const asked = import.meta.env.DEV || new URLSearchParams(location.search).has('devpanel');
    if (!asked) return;
    try {
      const { cheats } = await this.sdk().getCheats();
      this.devPanel = createDevPanel({ cheats, position: 'bottom-left' });
      document.body.classList.add('has-devpanel');
    } catch {
      // Test outcomes are off on this server: no panel.
    }
  }

  private cheatFor(choice: string): string | undefined {
    if (!this.devPanel || IS_PROD_URL || this.session?.mode === 'real') return undefined;
    return this.devPanel.getCheat(choice) ?? this.devPanel.getCheat('play');
  }

  private setState(s: PlatformState) {
    this.state = s;
    if (s === 'ready' || s === 'connecting') this.notice = '';
    this.emit();
  }

  private fail(s: 'error' | 'ended' | 'reload', notice: string) {
    this.state = s;
    this.notice = notice;
    this.emit();
  }

  private endSession(e: unknown) {
    const ctx = (() => {
      try {
        return this.sdk().getSessionContext();
      } catch {
        return null;
      }
    })();
    const err = e as { lobbyUrl?: string; exitTarget?: 'self' | 'parent' };
    const url = err.lobbyUrl ?? ctx?.lobbyUrl;
    const target = (err.exitTarget ?? ctx?.exitTarget) === 'parent' ? '_parent' : '_self';
    this.lobby = url && /^https:\/\//.test(url) ? { url, target } : null;
    const code = codeOf(e);
    const text =
      code === 'BLOCKED_TERRITORY'
        ? 'This game is not available where you are.'
        : code === 'LAUNCH_KEY_IN_USE'
          ? 'This game is open somewhere else. Close it there, then launch it again.'
          : 'Your session has ended. Launch the game again to keep playing.';
    this.fail('ended', text);
  }

  /** Turns an SDK failure into what the player is told, and moves the session state when it must. */
  private classify(e: unknown, during: 'play' | 'collect' | 'preset'): PlatformError {
    const code = codeOf(e);
    if (SESSION_END.has(code ?? '')) {
      this.endSession(e);
      return new PlatformError(this.notice, code, false);
    }
    if (code === 'RECOVER_REQUIRED' || (code === 'CLIENT_TIMEOUT' && during === 'play')) {
      this.fail('reload', 'The platform could not confirm your last play. Reload the game: it picks the round up where it left off.');
      return new PlatformError(this.notice, code, false);
    }
    if (code === 'ENGINE_NOT_AVAILABLE') {
      this.fail('error', 'The betting engine is not available right now.');
      return new PlatformError(this.notice, code, false);
    }
    const sdkBalance = (e as { balance?: unknown }).balance;
    if (typeof sdkBalance === 'number') {
      this.wallet = sdkBalance;
      this.emit();
    }
    if (code === 'PLAY_IN_PROGRESS') return new PlatformError('Your last play is still going through. Try again in a moment.', code, true);
    if (code === 'CLIENT_TIMEOUT') return new PlatformError('The platform is slow to answer. Try again.', code, true);
    return new PlatformError(messageOf(e) || 'Something went wrong. Try again.', code, true);
  }

  // -------------------------------------------------------------------------
  // Pricing

  format(minor: number): string {
    const c = this.currency;
    if (!c) return (minor / 100).toFixed(2);
    try {
      return formatAmount(minor, c);
    } catch {
      return String(minor);
    }
  }

  /** The lines the session's presets offer. */
  lines(): Line[] {
    return linesFromPresets(this.session?.presets as Record<string, unknown> | undefined);
  }

  /** The line for a matchup the player wins with about this chance. */
  lineFor(chance: number): Line | null {
    return lineFor(this.lines(), chance);
  }

  /** The line a MyCareer draft pick plays on (see lineForPick). */
  lineForPick(pick: number, picks: number): Line | null {
    return lineForPick(this.lines(), pick, picks);
  }

  /** The play amounts for a line (minor units, ascending). */
  stakes(line: Line | null): number[] {
    if (!this.session) return [];
    try {
      return this.sdk().getPlayAmounts({ choice: line?.choice ?? this.session.defaultChoice ?? undefined });
    } catch {
      return [];
    }
  }

  /** The stake to offer first: the last one chosen when still allowed, else the session's default. */
  defaultStake(line: Line | null): number {
    const amounts = this.stakes(line);
    const last = store.data.lastStake;
    if (last != null && amounts.includes(last)) return last;
    const info = this.session?.choices?.find((c) => c.choice === line?.choice);
    if (info && amounts.includes(info.defaultPlayAmount)) return info.defaultPlayAmount;
    return amounts[0] ?? 0;
  }

  prize(stake: number, line: Line): number {
    return prizeFor(stake, line.odds);
  }

  canPlay(stake: number, line: Line | null): boolean {
    return this.ready && !this.inRound && !!line && this.stakes(line).includes(stake) && stake <= this.balance;
  }

  // -------------------------------------------------------------------------
  // Rounds

  /**
   * Plays one Pick One round: debits the stake and returns the decided result. The round is in
   * storage before this returns, so it is settled even if the page goes away.
   */
  async play(opts: { mode: ModeId; label: string; stake: number; line: Line; context?: Record<string, unknown>; early?: boolean }): Promise<Round> {
    if (!this.ready) throw new PlatformError(this.notice || 'Not connected to the game platform.', undefined, this.state === 'error');
    if (this.inRound) throw new PlatformError('Finish the game in progress first.', undefined, false);
    return this.place(opts, opts.early ? 'early' : 'game');
  }

  /** Whether a side bet can be taken now: connected, nothing else in flight or open, and within the balance shown. */
  canSide(stake: number, line: Line | null): boolean {
    return this.ready && !this.busy && !store.data.pendingRound && !!line && this.stakes(line).includes(stake) && stake <= this.balance;
  }

  /**
   * Takes a side bet: a Pick One round of its own, played now. It stays open while the court plays
   * it out, and is settled with `settle` like any round.
   */
  async playSide(opts: { label: string; stake: number; line: Line; context?: Record<string, unknown> }): Promise<Round> {
    if (!this.ready) throw new PlatformError(this.notice || 'Not connected to the game platform.', undefined, false);
    if (this.busy || store.data.pendingRound) throw new PlatformError('Your last side bet is still being settled.', undefined, true);
    return this.place({ ...opts, mode: 'quick', context: { ...opts.context, side: true } }, 'side');
  }

  private async place(opts: { mode: ModeId; label: string; stake: number; line: Line; context?: Record<string, unknown> }, kind: 'game' | 'early' | 'side'): Promise<Round> {
    const { stake, line } = opts;
    if (!this.stakes(line).includes(stake)) throw new PlatformError('That stake is not available.', undefined, true);
    if (stake > this.balance) throw new PlatformError('Not enough balance for that stake.', undefined, true);
    const sdk = this.sdk();
    this.busy = true;
    try {
      if (sdk.getSession()?.preset !== line.preset) {
        try {
          await sdk.setPreset(line.preset);
        } catch (e) {
          throw this.classify(e, 'preset');
        }
      }
      if (kind !== 'side') this.ragency()?.updateWin({ winAmount: 0 });
      this.lastLive = '';
      let result;
      try {
        result = await sdk.play<PickOneRound>(stake, { choice: line.choice, cheat: this.cheatFor(line.choice) });
      } catch (e) {
        throw this.classify(e, 'play');
      }
      const d = result.data;
      const valid = d && typeof d.hit === 'boolean' && Number.isFinite(d.odds) && d.odds > 0 && typeof result.roundId === 'string';
      const record: RoundRecord = {
        roundId: result.roundId,
        mode: opts.mode,
        label: opts.label,
        stake: result.playAmount || stake,
        preset: line.preset,
        choice: line.choice,
        odds: valid ? d.odds : line.odds,
        hit: valid ? d.hit : result.totalWinAmount > 0,
        win: result.totalWinAmount,
        currency: this.currency?.code ?? '',
        startedAt: Date.now(),
        context: opts.context,
      };
      store.data.pendingRound = record;
      if (kind !== 'side') store.data.lastStake = stake;
      store.save();
      this.wallet = result.balance;
      this.emit();
      if (!valid) {
        // The platform answered something this game cannot play out: settle it straight away.
        await this.collect(record).catch(() => undefined);
        throw new PlatformError('The platform sent a round this game cannot show. It has been settled; check your balance.', 'BAD_ROUND', false);
      }
      const prize = d.hit ? result.totalWinAmount : prizeFor(record.stake, d.odds);
      const round: Round = { id: record.roundId, mode: opts.mode, stake: record.stake, line, odds: d.odds, hit: d.hit, prize, win: result.totalWinAmount, early: kind === 'early', side: kind === 'side' };
      if (kind === 'early') {
        // Settled now, shown later: Ragency is told what the game is about to play out, the round
        // is collected, and what it pays stays out of the balance shown until the final.
        const report = this.ragency()?.reportResult({ roundId: round.id, winAmount: d.hit ? prizeFor(record.stake, d.odds) : 0, multiplier: d.hit ? d.odds : 0 });
        record.checked = report ? report.ok : undefined;
        if (report && !report.ok) console.warn('[ragency] the result to be shown does not match the platform', report);
        this.held = result.totalWinAmount;
        try {
          this.held = await this.collect(record);
        } catch (e) {
          this.held = 0;
          throw e;
        }
        store.data.heldRound = record;
        store.save();
        this.emit();
      }
      return round;
    } finally {
      this.busy = false;
    }
  }

  /**
   * What the game shows of the payout while the match runs: the win it would pay if the game ended
   * now (the prize while the player's side is ahead, nothing otherwise), and the score margin.
   */
  live(round: Round, winning: boolean, score: number) {
    // (A round settled at tip-off is closed on the platform: there is nothing to report as it is shown.)
    if (round.early) return;
    const winAmount = winning ? round.prize : 0;
    const key = `${round.id}:${winAmount}:${score}`;
    if (key === this.lastLive) return;
    this.lastLive = key;
    this.ragency()?.updateWin({ roundId: round.id, winAmount, multiplier: winning ? round.odds : 0, score });
  }

  /**
   * Settles a played-out round: reports what the game showed (computed from the match: the prize
   * when the player's side won), then collects, retrying when the answer is lost.
   */
  async settle(round: Round, shown: { won: boolean; score: number }): Promise<Settled> {
    const shownNow = store.data.heldRound;
    if (round.early && shownNow && shownNow.roundId === round.id) {
      // Settled at tip-off: the game has now shown it, and its winnings join the balance.
      const paid = shownNow.paid ?? 0;
      this.held = 0;
      store.data.heldRound = null;
      store.save();
      this.emit();
      try {
        this.sdk().log.score({ score: shown.score, playAmount: shownNow.stake, winAmount: paid, roundId: shownNow.roundId, roundIndex: ++this.roundIndex });
      } catch {
        /* telemetry only */
      }
      return { paid, balance: this.balance, checked: shownNow.checked ?? null };
    }
    const record = store.data.pendingRound;
    if (!record || record.roundId !== round.id) throw new PlatformError('This round is already settled.', undefined, false);
    const winAmount = shown.won ? round.prize : 0;
    const report = this.ragency()?.reportResult({ roundId: round.id, winAmount, multiplier: shown.won ? round.odds : 0, score: shown.score });
    record.checked = report ? report.ok : undefined;
    if (report && !report.ok) console.warn('[ragency] shown result does not match the platform', report);
    this.busy = true;
    try {
      const paid = await this.collect(record);
      try {
        this.sdk().log.score({ score: shown.score, playAmount: record.stake, winAmount: paid, roundId: record.roundId, roundIndex: ++this.roundIndex });
      } catch {
        /* telemetry only */
      }
      return { paid, balance: this.balance, checked: record.checked ?? null };
    } finally {
      this.busy = false;
    }
  }

  /** Collects a round, retrying a lost answer; moves it from pending to the history. Returns what it paid. */
  private async collect(record: RoundRecord): Promise<number> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await this.sdk().collect<PickOneRound>(record.roundId);
        this.wallet = res.balance;
        const paid = res.result?.totalWinAmount ?? record.win;
        this.finish(record, paid);
        return paid;
      } catch (e) {
        lastErr = e;
        const code = codeOf(e);
        if (SESSION_END.has(code ?? '') || code === 'RECOVER_REQUIRED' || code === 'VALIDATION_FAILED') break;
        await sleep(600 * 2 ** attempt);
      }
    }
    const err = this.classify(lastErr, 'collect');
    if (this.state === 'ready') this.fail('reload', 'Your round has been played but not settled yet. Reload the game to settle it.');
    throw err;
  }

  private finish(record: RoundRecord, paid: number) {
    record.settledAt = Date.now();
    record.paid = paid;
    store.data.rounds = [record, ...store.data.rounds.filter((r) => r.roundId !== record.roundId)].slice(0, HISTORY_CAP);
    if (store.data.pendingRound?.roundId === record.roundId) store.data.pendingRound = null;
    store.save();
    this.emit();
  }

  /** A telemetry event to the platform's logs (never throws). */
  logEvent(level: 'info' | 'warn' | 'error', event: string, data?: Record<string, unknown>) {
    try {
      this.sdk().log(level, event, data);
    } catch {
      /* telemetry only */
    }
  }

  /**
   * After a reload: settles the round the last visit left open. The platform names it on open
   * (`resume`); the game's own record says what it was on, so its mode can apply it.
   */
  private async recoverPending(session: GameSession) {
    // A game settled at tip-off that was never played to its end: it is over, and the player is told how it came out.
    const unshown = store.data.heldRound;
    if (unshown) {
      store.data.heldRound = null;
      store.save();
      const paid = unshown.paid ?? 0;
      this.recoveryHandlers.get(unshown.mode)?.(unshown, paid);
      this.recovered.push(paid > 0 ? `${unshown.label}: your unfinished game was a win. ${this.format(paid)} was paid.` : `${unshown.label}: your unfinished game was a loss.`);
      this.emit();
    }
    const stored = store.data.pendingRound;
    const resumeId = session.resume?.roundId;
    if (!stored && !resumeId) return;
    const record: RoundRecord =
      stored && (!resumeId || stored.roundId === resumeId)
        ? stored
        : { roundId: resumeId!, mode: 'quick', label: 'Your last game', stake: 0, preset: '', choice: '', odds: 0, hit: false, win: 0, currency: this.currency?.code ?? '', startedAt: Date.now() };
    if (stored && resumeId && stored.roundId !== resumeId) {
      // Two different rounds: ours was settled elsewhere. Try it (a settled round answers the same result), then the platform's.
      await this.sdk()
        .collect(stored.roundId)
        .then((r) => this.finish(stored, r.result?.totalWinAmount ?? stored.win))
        .catch(() => {
          store.data.pendingRound = null;
          store.save();
        });
    }
    this.busy = true;
    try {
      // Ragency watches rounds played on this page only: a round from an earlier page is not reported here.
      const paid = await this.collect(record);
      const side = record.context?.side === true;
      if (!side) this.recoveryHandlers.get(record.mode)?.(record, paid);
      const what = side ? 'your open side bet' : 'your unfinished game';
      this.recovered.push(paid > 0 ? `${record.label}: ${what} was settled as a win. ${this.format(paid)} paid.` : `${record.label}: ${what} was settled as a loss.`);
      this.emit();
    } catch {
      /* collect() has set the state the player sees */
    } finally {
      this.busy = false;
    }
  }
}

export const platform = new Platform();
