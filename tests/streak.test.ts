import { describe, expect, it } from 'vitest';
import { COLD_AFTER, COLD_IDLE, HOT_AFTER, HOT_IDLE, THAW_PLAYS, newStreak, streakPlay, streakShot, streakTick } from '../src/match/streak.ts';

describe('streaks', () => {
  it('goes on fire after makes in a row, and good plays help get there', () => {
    const st = newStreak();
    for (let i = 0; i < HOT_AFTER - 1; i++) streakShot(st, true, false);
    expect(st.state).toBe(null);
    streakPlay(st, 'steal');
    streakPlay(st, 'assist');
    expect(st.state).toBe('hot');
  });

  it('on fire wears off with time unless fed by makes or plays', () => {
    const st = newStreak();
    for (let i = 0; i < HOT_AFTER; i++) streakShot(st, true, false);
    streakTick(st, HOT_IDLE * 0.8, true);
    streakPlay(st, 'block');
    streakTick(st, HOT_IDLE * 0.8, true);
    expect(st.state).toBe('hot');
    streakTick(st, HOT_IDLE * 0.3, true);
    expect(st.state).toBe(null);
  });

  it('a turnover ends on fire', () => {
    const st = newStreak();
    for (let i = 0; i < HOT_AFTER; i++) streakShot(st, true, false);
    expect(streakPlay(st, 'turnover')).toBe('hot');
    expect(st.state).toBe(null);
  });

  it('goes ice cold on bad misses and turnovers; good plays or rest thaw it', () => {
    const st = newStreak();
    for (let i = 0; i < COLD_AFTER - 1; i++) streakShot(st, false, true);
    streakPlay(st, 'turnover');
    expect(st.state).toBe('cold');
    for (let i = 0; i < THAW_PLAYS; i++) streakPlay(st, 'rebound');
    expect(st.state).toBe(null);

    for (let i = 0; i < COLD_AFTER; i++) streakShot(st, false, true);
    expect(st.state).toBe('cold');
    // On the bench it goes twice as fast.
    streakTick(st, COLD_IDLE * 0.55, false);
    expect(st.state).toBe(null);
  });

  it('ice cold ends with a make', () => {
    const st = newStreak();
    for (let i = 0; i < COLD_AFTER; i++) streakShot(st, false, true);
    streakShot(st, true, false);
    expect(st.state).toBe(null);
  });
});
