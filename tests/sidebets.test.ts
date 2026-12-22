import { beforeEach, describe, expect, it } from 'vitest';
import { store } from '../src/app/store.ts';
import { Platform } from '../src/platform/rollerz.ts';
import type { Line } from '../src/platform/lines.ts';
import { pickPair } from '../src/ui/sidebets.ts';
import { duelChance, duelFeasible } from '../src/match/duel.ts';

/** A stand-in for the platform: one round open at a time, as the real one insists. */
function fakeSdk(o: { balance: number; hits: boolean[]; resume?: string }) {
  const calls: string[] = [];
  let balance = o.balance;
  let open: { id: string; win: number } | null = null;
  let n = 0;
  const wins = new Map<string, number>();
  const sdk = {
    Engines: { PICK_ONE: 'pick-one' },
    init: async () => undefined,
    openGame: async () => ({ balance, mode: 'demo', currency: { code: 'EUR', decimals: 2, prefix: '€' }, presets: { coin: { n: 2, rtp: 0.95 }, three: { n: 3, rtp: 0.95 } }, preset: 'coin', defaultChoice: 'option1', choices: [{ choice: 'option1', defaultPlayAmount: 200 }], resume: o.resume ? { roundId: o.resume } : undefined }),
    getSession: () => ({ preset: 'coin' }),
    setPreset: async () => {
      if (open) throw Object.assign(new Error('open'), { code: 'ROUND_OPEN' });
    },
    getCheats: async () => {
      throw new Error('no test outcomes');
    },
    getPlayAmounts: () => [100, 200, 500, 1000],
    getSessionContext: () => ({}),
    play: async (amount: number) => {
      if (open) throw Object.assign(new Error('A round is already in progress.'), { code: 'ROUND_OPEN' });
      const hit = o.hits[n] ?? false;
      const id = `r${++n}`;
      balance -= amount;
      const win = hit ? Math.round(amount * 1.9) : 0;
      open = { id, win };
      wins.set(id, win);
      calls.push(`play ${id}`);
      return { roundId: id, playAmount: amount, balance, totalWinAmount: win, data: { hit, odds: 1.9 } };
    },
    collect: async (id: string) => {
      const win = wins.get(id) ?? 190;
      if (open?.id === id || o.resume === id) {
        balance += win;
        open = null;
        o.resume = undefined;
      }
      calls.push(`collect ${id}`);
      return { balance, result: { totalWinAmount: win } };
    },
    log: Object.assign(() => undefined, { score: () => undefined }),
    close: async () => undefined,
  };
  const ragency = {
    setLogging: () => undefined,
    updateWin: () => undefined,
    reportResult: (w: { roundId: string; winAmount?: number }) => {
      calls.push(`report ${w.roundId} ${w.winAmount}`);
      return { ok: true, expected: null, reported: null };
    },
  };
  (globalThis as any).window = { RollerzSDK: sdk, ragency };
  (globalThis as any).location = { search: '' };
  return { calls, balance: () => balance };
}

const line: Line = { preset: 'coin', choice: 'option1', p: 0.5, odds: 1.9 };

describe('a Quick Game bet settled at tip-off, and side bets beside it', () => {
  beforeEach(() => {
    store.data.pendingRound = null;
    store.data.heldRound = null;
    store.data.rounds = [];
  });

  it('is played, reported and collected before the game; its winnings are held back until the game has shown them', async () => {
    const f = fakeSdk({ balance: 10000, hits: [true] });
    const p = new Platform();
    await p.connect();
    const round = await p.play({ mode: 'quick', label: 'Quick Game', stake: 200, line, early: true });
    expect(f.calls).toEqual(['play r1', 'report r1 380', 'collect r1']);
    expect(round.hit).toBe(true);
    // The platform has paid; the game shows only the stake gone.
    expect(f.balance()).toBe(10180);
    expect(p.balance).toBe(9800);
    expect(p.inRound).toBe(true);
    await expect(p.play({ mode: 'quick', label: 'another', stake: 200, line })).rejects.toThrow();
    const s = await p.settle(round, { won: true, score: 20 });
    expect(s.paid).toBe(380);
    expect(p.balance).toBe(10180);
    expect(p.inRound).toBe(false);
    // Nothing more went to the platform at the final.
    expect(f.calls).toEqual(['play r1', 'report r1 380', 'collect r1']);
  });

  it('a side bet is a round of its own: played when taken, reported and collected when it is decided, paid at once', async () => {
    const f = fakeSdk({ balance: 10000, hits: [false, true, false] });
    const p = new Platform();
    await p.connect();
    const game = await p.play({ mode: 'quick', label: 'Quick Game', stake: 200, line, early: true });
    expect(p.canSide(100, line)).toBe(true);
    const side = await p.playSide({ label: 'Side bet', stake: 100, line });
    expect(side.hit).toBe(true);
    expect(p.balance).toBe(9700);
    // One at a time: the next waits for this one.
    expect(p.canSide(100, line)).toBe(false);
    await expect(p.playSide({ label: 'Side bet 2', stake: 100, line })).rejects.toThrow();
    const s = await p.settle(side, { won: true, score: 2 });
    expect(s.paid).toBe(190);
    expect(p.balance).toBe(9890);
    expect(f.calls.slice(3)).toEqual(['play r2', 'report r2 190', 'collect r2']);
    // The next one loses; the game's own result is what it was.
    const side2 = await p.playSide({ label: 'Side bet 3', stake: 200, line });
    await p.settle(side2, { won: false, score: -3 });
    expect(p.balance).toBe(9690);
    expect((await p.settle(game, { won: false, score: 18 })).paid).toBe(0);
    expect(p.balance).toBe(f.balance());
    expect(store.data.rounds.map((r) => r.paid)).toEqual([0, 190, 0]);
  });

  it('a side bet never costs more than the balance the game shows (held winnings are not spent)', async () => {
    fakeSdk({ balance: 300, hits: [true] });
    const p = new Platform();
    await p.connect();
    await p.play({ mode: 'quick', label: 'Quick Game', stake: 200, line, early: true });
    expect(p.balance).toBe(100);
    expect(p.canSide(100, line)).toBe(true);
    expect(p.canSide(200, line)).toBe(false);
  });

  it('after a reload: the unfinished game is reported to the player, and an open side bet is collected', async () => {
    const f = fakeSdk({ balance: 9980, hits: [], resume: 'side-1' });
    store.data.heldRound = { roundId: 'game-1', mode: 'quick', label: 'Quick Game · CAP vs NCV', stake: 200, preset: 'coin', choice: 'option1', odds: 1.9, hit: true, win: 380, currency: 'EUR', startedAt: 1, settledAt: 2, paid: 380 };
    store.data.pendingRound = { roundId: 'side-1', mode: 'quick', label: 'Side bet · Redmond over Nunez', stake: 100, preset: 'coin', choice: 'option1', odds: 1.9, hit: true, win: 190, currency: 'EUR', startedAt: 3, context: { side: true } };
    const p = new Platform();
    await p.connect();
    expect(f.calls).toEqual(['collect side-1']);
    expect(p.recovered).toHaveLength(2);
    expect(p.recovered[0]).toMatch(/unfinished game was a win/);
    expect(p.recovered[1]).toMatch(/side bet was settled as a win/);
    expect(store.data.heldRound).toBeNull();
    expect(store.data.pendingRound).toBeNull();
    expect(p.inRound).toBe(false);
    expect(p.balance).toBe(10170);
  });
});

describe('which two men a side bet is offered on', () => {
  const man = (name: string, pts: number, pos = 'SG') => ({ def: { name, pos, ratings: { ovr: 80 } }, stats: { pts } }) as any;
  const o = { recent: () => 0, guards: () => null, roll: () => 0.5 };
  it('only a pair with a price and time for either result', () => {
    expect(pickPair([man('a', 12)], [man('b', 2)], 100, o)).toBeNull();
    expect(pickPair([man('a', 4)], [man('b', 4)], 30, o)).toBeNull();
    const pair = pickPair([man('a', 4), man('c', 12)], [man('b', 4)], 100, o)!;
    expect(pair.a.def.name).toBe('a');
    expect(duelChance(pair.a.stats.pts - pair.b.stats.pts)).toBe(0.5);
    expect(duelFeasible(0, 100)).toBe(true);
  });
  it('goes to the men who are scoring, lately, and who guard each other', () => {
    const [a1, a2, b1, b2] = [man('quiet', 0), man('scorer', 8), man('their quiet', 0), man('their scorer', 8)];
    expect(pickPair([a1, a2], [b1, b2], 110, o)!.a).toBe(a2);
    expect(pickPair([a1, a2], [b1, b2], 110, o)!.b).toBe(b2);
    const hot = pickPair([man('x', 2), man('y', 2)], [man('z', 2)], 110, { ...o, recent: (m: any) => (m.def.name === 'y' ? 1.5 : 0) })!;
    expect(hot.a.def.name).toBe('y');
    const [x, y, z, w] = [man('x', 2), man('y', 2), man('z', 2), man('w', 2)];
    const guard = pickPair([x, y], [z, w], 110, { ...o, guards: (m: any) => (m === y ? w : null) })!;
    expect([guard.a, guard.b]).toEqual([y, w]);
  });
});
