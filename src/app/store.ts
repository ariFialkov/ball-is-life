import type { ArchetypeId, Position } from '../data/teams.ts';

/** The game modes a Pick One round can be played in. */
export type ModeId = 'quick' | 'playoffs' | 'allstar' | 'career';

/**
 * One Pick One round as the game keeps it: written the moment the platform answers the play (so a
 * reload can settle it), and kept in the history once collected. Amounts are in minor units of the
 * session currency. The platform's own records are the source of truth; this is the player's view.
 */
export interface RoundRecord {
  roundId: string;
  mode: ModeId;
  /** What the round was on, e.g. "Quick Game · LAK vs CAP". */
  label: string;
  stake: number;
  preset: string;
  choice: string;
  /** The multiple a hit pays, as the round reported it. */
  odds: number;
  /** Whether the round hit: the game plays it out as a win. */
  hit: boolean;
  /** What the round pays, as the platform reported it at play. */
  win: number;
  currency: string;
  startedAt: number;
  /** Set once collected. */
  settledAt?: number;
  /** What the platform paid at collect (minor units). */
  paid?: number;
  /** Ragency's check of what the game showed: true, false, or absent when not reported. */
  checked?: boolean;
  /** Mode details needed to apply a round settled after a reload (the playoff round, the career game). */
  context?: Record<string, unknown>;
}

export interface Settings {
  quarterLength: number;
  camera: '2k' | 'broadcast';
  sound: boolean;
  touch: 'auto' | 'on' | 'off';
  quality: 'auto' | 'low' | 'high';
  /** Quick Game: two people on the same team (desktop, at least one controller). */
  coop: boolean;
  /** Co-op with one controller: false = P1 on the controller and P2 on the keyboard; true = the other way round. */
  coopSwap: boolean;
  /** The broadcast booth (two commentators) during games. */
  commentary: boolean;
  /** The crowd's noise: its murmur, its reactions, its chants. */
  crowd: boolean;
  /** The radio in the menus. */
  music: boolean;
  /** Side bets offered during a Quick Game. */
  sideBets: boolean;
}

export interface CareerGameLog {
  pts: number;
  ast: number;
  reb: number;
  stl: number;
  blk: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  to: number;
  /** Share of regulation on the floor. */
  min: number;
  grade: number;
  win: boolean;
  score: [number, number];
  opp: string;
  notes: string[];
  injured?: boolean;
  /** The round the game was played on (absent for a game settled after a reload with no box score). */
  roundId?: string;
  stake?: number;
  paid?: number;
}

export interface CareerSave {
  /** Seeds the schedule and the player's story. */
  id: string;
  playerName: string;
  first: string;
  last: string;
  pos: Position;
  teamId: string;
  gamesPlayed: number;
  log: CareerGameLog[];
  /** Next game's share of the minutes (follows performance). */
  minutes: number;
  /** The build chosen at creation (absent in saves made before the draft). */
  archetype?: ArchetypeId;
  number?: number;
  /** Where the player went in the draft, and the overall he was built around. */
  pick?: number;
  ovr?: number;
}

export interface PlayoffSave {
  /** Seeds the bracket's other games. */
  id: string;
  teamId: string;
  bracket: string[]; // 8 team ids seeded
  results: { round: number; home: string; away: string; winner: string; score: [number, number] }[];
  roundsWon: number;
  finished: boolean;
  /** Staked and paid over the run (minor units). */
  staked: number;
  paid: number;
}

export interface SaveData {
  version: number;
  settings: Settings;
  career: CareerSave | null;
  playoffs: PlayoffSave | null;
  /** Rounds played on this device, newest first (capped). */
  rounds: RoundRecord[];
  /** A round the platform has answered but the game has not collected yet. */
  pendingRound: RoundRecord | null;
  /** A game settled with the platform at tip-off whose result the game has not shown yet (see platform/rollerz.ts). */
  heldRound: RoundRecord | null;
  /** The stake last chosen (minor units), offered again next time when the session allows it. */
  lastStake: number | null;
  favTeam: string;
  /** The opponent last picked in Quick Game. */
  lastOpp?: string;
  playerName: string;
  playerFirst: string;
  playerLast: string;
}

const KEY = 'ball-is-life:v1';
const VERSION = 2;

function defaults(): SaveData {
  return {
    version: VERSION,
    settings: { quarterLength: 120, camera: '2k', sound: true, touch: 'auto', quality: 'auto', coop: false, coopSwap: false, commentary: true, crowd: true, music: true, sideBets: true },
    career: null,
    playoffs: null,
    rounds: [],
    pendingRound: null,
    heldRound: null,
    lastStake: null,
    favTeam: 'cap',
    playerName: '',
    playerFirst: '',
    playerLast: '',
  };
}

export class Store {
  data: SaveData;

  constructor() {
    this.data = defaults();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SaveData> & Record<string, unknown>;
        if ((parsed.version ?? 1) < VERSION) {
          // Version 1 ran its own outcome engine with play credits: those balances, tickets and the
          // runs built on them mean nothing to the platform. Keep the player's settings and names.
          this.data = { ...defaults(), settings: { ...defaults().settings, ...(parsed.settings ?? {}) }, favTeam: parsed.favTeam ?? 'cap', playerName: parsed.playerName ?? '', playerFirst: parsed.playerFirst ?? '', playerLast: parsed.playerLast ?? '' };
          this.save();
        } else {
          this.data = { ...defaults(), ...parsed, settings: { ...defaults().settings, ...(parsed.settings ?? {}) } };
        }
      }
    } catch {
      /* ignore corrupt saves */
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage may be unavailable */
    }
  }

  /** Clears the player's progress and settings. A round the platform has not settled is kept, so it still settles. */
  reset() {
    const pending = this.data.pendingRound;
    this.data = defaults();
    this.data.pendingRound = pending;
    this.save();
  }
}

export const store = new Store();
