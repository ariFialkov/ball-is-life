/**
 * Where highlights are kept: in this browser, and nowhere else. There is no server.
 *
 * What is kept is small on purpose: the player's top three of one day (days are UTC). A submission
 * on a new day clears the day before; a day never holds more than three clips (were more ever let
 * in, the three best by the picker's score stay). So the most this ever stores is three clips,
 * about half a megabyte. Nothing is sent anywhere.
 *
 * The clip file, its checks, the scoring and the picking are in highlights/core.mjs, which knows
 * nothing of where clips are kept: a shared reel (everybody's top three, from a server) can take
 * this file's place later without touching the rest.
 */
import { LIMITS, clipFeatures, dayKey, pickTop, scoreClip, unpackClip, type ClipMeta, type Entry } from '../../highlights/core.mjs';

export interface ReelClip {
  id: string;
  day: string;
  rank: number;
  score: number;
  meta: ClipMeta;
}
export interface Reel {
  day: string;
  mode: 'auto' | 'manual';
  clips: ReelClip[];
}
export interface Quota {
  limit: number;
  left: number;
}
/** The day's clips, best first (the review screen). */
export interface Review {
  day: string;
  picks: string[] | null;
  clips: { id: string; day: string; at: number; score: number; features: Entry['features']; meta: ClipMeta }[];
}

export class HighlightError extends Error {
  constructor(
    message: string,
    readonly limit = false,
  ) {
    super(message);
  }
}

/** How many clips are kept: the top three. */
export const KEEP = 3;

interface Stored extends Entry {
  day: string;
  bytes: ArrayBuffer;
}

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('ball-is-life-highlights', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('clips', { keyPath: 'id' });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise<T>((resolve, reject) => {
    const req = run(d.transaction('clips', mode).objectStore('clips'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).finally(() => d.close());
}

const PICKS = 'ball-is-life:highlight-picks';
/** The order chosen by hand for a day, if any (only the kept day's is remembered). */
function readPicks(day: string): string[] | null {
  try {
    const p = JSON.parse(localStorage.getItem(PICKS) ?? 'null');
    return p && p.day === day && Array.isArray(p.ids) ? p.ids : null;
  } catch {
    return null;
  }
}
function writePicks(day: string, ids: string[] | null) {
  try {
    if (ids?.length) localStorage.setItem(PICKS, JSON.stringify({ day, ids: ids.slice(0, KEEP) }));
    else localStorage.removeItem(PICKS);
  } catch {
    /* no storage: the picker's order stands */
  }
}

/**
 * What to keep of a set of clips: those of the newest day only, and of those the best by score, up
 * to `keep`. Returns the ones to keep (best first) and the ones to delete. Pure: unit tested.
 */
export function prune<E extends { id: string; day: string; score: number; at: number }>(all: E[], keep = KEEP): { keep: E[]; drop: E[] } {
  const day = all.reduce((d, e) => (e.day > d ? e.day : d), '');
  const ranked = all.filter((e) => e.day === day).sort((a, b) => b.score - a.score || a.at - b.at);
  const kept = ranked.slice(0, keep);
  return { keep: kept, drop: all.filter((e) => !kept.includes(e)) };
}

/** The kept clips (anything past keeping is deleted on the way). */
async function kept(): Promise<Stored[]> {
  const p = prune(await tx<Stored[]>('readonly', (s) => s.getAll()));
  for (const e of p.drop) await tx('readwrite', (s) => s.delete(e.id));
  return p.keep;
}

export const highlights = {
  /** What is left of today's submissions. */
  async quota(): Promise<Quota> {
    const used = (await kept()).filter((e) => e.day === dayKey()).length;
    return { limit: LIMITS.perDay, left: Math.max(0, LIMITS.perDay - used) };
  },

  /** Keeps a clip as one of today's. Resolves to what is left of today's submissions; rejects with HighlightError (`limit` when they are used up). */
  async submit(bytes: Uint8Array): Promise<Quota> {
    const { meta, frames } = unpackClip(bytes);
    const today = dayKey();
    const mine = (await kept()).filter((e) => e.day === today);
    const q = { limit: LIMITS.perDay, left: Math.max(0, LIMITS.perDay - mine.length) };
    // (The same play twice takes one place.)
    if (mine.some((e) => e.meta.game === meta.game && e.meta.period === meta.period && e.meta.clock === meta.clock && e.meta.kind === meta.kind)) return q;
    if (q.left <= 0) throw new HighlightError('No submissions left today.', true);
    const features = clipFeatures(meta, frames);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
    const entry: Stored = { id, day: today, at: Date.now(), device: 'me', meta, features, score: scoreClip(meta, features), bytes: bytes.slice().buffer as ArrayBuffer };
    await tx('readwrite', (s) => s.put(entry));
    // A new day's first clip clears the day before (and an order chosen by hand for it).
    if (!mine.length) writePicks(today, null);
    await kept();
    return { limit: q.limit, left: q.left - 1 };
  },

  /** The top three: today's once there is one, else the last day's that had any. */
  async reel(): Promise<Reel> {
    const list = await kept();
    const day = list[0]?.day ?? dayKey();
    // (They are all this player's: the picker's one-a-person rule does not apply.)
    const { mode, top } = pickTop(list.map((e, i) => ({ ...e, device: `me${i}` })), readPicks(day), KEEP);
    return { day, mode, clips: top.map((e, i) => ({ id: e.id, day, rank: i + 1, score: e.score, meta: e.meta })) };
  },

  async clip(c: { id: string }): Promise<Uint8Array> {
    const e = await tx<Stored | undefined>('readonly', (s) => s.get(c.id));
    if (!e) throw new HighlightError('That highlight is gone.');
    return new Uint8Array(e.bytes);
  },

  // --- The review screen: the kept clips with their scores, their order set by hand, one removed.

  async review(): Promise<Review> {
    const list = await kept();
    const day = list[0]?.day ?? dayKey();
    return { day, picks: readPicks(day), clips: list.map((e) => ({ id: e.id, day: e.day, at: e.at, score: e.score, features: e.features, meta: e.meta })) };
  },

  /** Sets the order by hand, best first; null goes back to the picker's own. */
  async setPicks(day: string, ids: string[] | null): Promise<void> {
    writePicks(day, ids);
  },

  async remove(c: { id: string }): Promise<void> {
    await tx('readwrite', (s) => s.delete(c.id));
  },
};
