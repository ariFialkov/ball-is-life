/**
 * Hot and cold streaks (2K style). A player goes on fire with makes in a row (good plays count for
 * a little too), and goes ice cold with bad misses in a row (turnovers count too). Neither lasts on
 * its own: on fire has to be fed with makes and plays, or it wears off; ice cold wears off with a
 * make, a couple of good plays, or simply time away from it (rest him and it goes).
 */
export type StreakState = 'hot' | 'cold' | null;

export interface Streak {
  /** Makes in a row (good plays add a part). */
  made: number;
  /** Misses in a row. */
  missed: number;
  /** Bad misses (and turnovers) in a row. */
  bad: number;
  /** Good plays since he went ice cold. */
  thaw: number;
  /** Seconds of play since the streak was last fed. */
  idle: number;
  state: StreakState;
}

/** Makes in a row to go on fire; bad misses in a row to go ice cold. */
export const HOT_AFTER = 3;
export const COLD_AFTER = 3;
/** Seconds of live play without a make or a good play before on fire wears off. */
export const HOT_IDLE = 45;
/** Seconds of live play without a bad miss or turnover before ice cold wears off (twice as fast on the bench). */
export const COLD_IDLE = 40;
/** Good plays that thaw an ice-cold player. */
export const THAW_PLAYS = 2;

export type StreakPlay = 'assist' | 'steal' | 'block' | 'rebound' | 'turnover';

/** How much a good play counts toward going on fire (a make counts 1). */
const PLAY_HEAT: Record<Exclude<StreakPlay, 'turnover'>, number> = { assist: 0.5, steal: 0.5, block: 0.5, rebound: 0.3 };

export function newStreak(): Streak {
  return { made: 0, missed: 0, bad: 0, thaw: 0, idle: 0, state: null };
}

function settle(st: Streak, next: StreakState) {
  if (next === st.state) return;
  st.state = next;
  st.idle = 0;
  st.thaw = 0;
  if (next !== 'hot') {
    st.made = 0;
    st.missed = 0;
  }
  if (next !== 'cold') st.bad = 0;
}

/**
 * A field goal settled (or blocked: a miss, never a bad one). On fire ends with two misses in a
 * row or a bad one; ice cold ends with a make. Returns the state before.
 */
export function streakShot(st: Streak, made: boolean, bad: boolean): StreakState {
  const was = st.state;
  if (made) {
    st.made++;
    st.missed = 0;
    st.bad = 0;
    if (st.state === 'cold') settle(st, null);
    else if (st.state === 'hot') st.idle = 0;
    else if (st.made >= HOT_AFTER) settle(st, 'hot');
  } else {
    st.made = 0;
    st.missed++;
    if (bad) st.bad++;
    if (st.state === 'hot' && (st.missed >= 2 || bad)) settle(st, null);
    else if (st.state === 'cold' && bad) st.idle = 0;
    else if (st.state === null && st.bad >= COLD_AFTER) settle(st, 'cold');
  }
  return was;
}

/** A play other than a shot: good ones feed on fire and thaw ice cold; a turnover ends on fire and feeds ice cold. */
export function streakPlay(st: Streak, play: StreakPlay): StreakState {
  const was = st.state;
  if (play === 'turnover') {
    st.made = 0;
    if (st.state === 'hot') settle(st, null);
    else {
      st.bad++;
      if (st.state === 'cold') st.idle = 0;
      else if (st.bad >= COLD_AFTER) settle(st, 'cold');
    }
    return was;
  }
  if (st.state === 'hot') st.idle = 0;
  else if (st.state === 'cold') {
    if (++st.thaw >= THAW_PLAYS) settle(st, null);
  } else {
    st.made += PLAY_HEAT[play];
    if (st.made >= HOT_AFTER) settle(st, 'hot');
  }
  return was;
}

/** Time passing in live play: an unfed streak wears off (ice cold faster for a player on the bench). */
export function streakTick(st: Streak, dt: number, onCourt: boolean): StreakState {
  const was = st.state;
  if (!st.state) return was;
  st.idle += dt * (onCourt || st.state === 'hot' ? 1 : 2);
  if (st.idle >= (st.state === 'hot' ? HOT_IDLE : COLD_IDLE)) settle(st, null);
  return was;
}
