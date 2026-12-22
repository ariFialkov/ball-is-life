/**
 * Where highlights go and come from.
 *
 * With a highlights server set up (VITE_HIGHLIGHTS_URL, see highlights/server.mjs) clips are
 * submitted to it, and the reel is the top three of everybody's that day. Without one the game
 * keeps your own clips in this browser and the reel is the top three of yours: the whole feature
 * works, for one device. The limit a day, the scoring and the picking are the same either way
 * (highlights/core.mjs).
 *
 * Nothing about the person is sent: a clip is motion data, and the sender is a random id made up by
 * this browser, used by the server only to count that day's submissions.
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
/** Everything submitted on a day, best first (the review screen). */
export interface Review {
  day: string;
  days: string[];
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

const URL_BASE = String(import.meta.env.VITE_HIGHLIGHTS_URL ?? '').replace(/\/+$/, '');
const API = URL_BASE ? `${URL_BASE}/api/highlights` : '';

/** This browser's id for counting its submissions: random, and about nothing. */
function deviceId(): string {
  const KEY = 'ball-is-life:device';
  try {
    let id = localStorage.getItem(KEY);
    if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
      id = crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return 'no-storage-0000000000';
  }
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// This browser's own folder (no server)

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
const localPicks = (): Record<string, string[]> => {
  try {
    return JSON.parse(localStorage.getItem(PICKS) ?? '{}');
  } catch {
    return {};
  }
};

const local = {
  async all(): Promise<Stored[]> {
    const list = await tx<Stored[]>('readonly', (s) => s.getAll());
    // Days past keeping go.
    const cut = dayKey(Date.now() - LIMITS.keepDays * 86400000);
    for (const e of list) if (e.day < cut) void tx('readwrite', (s) => s.delete(e.id));
    return list.filter((e) => e.day >= cut);
  },
  /** Today once it has a clip, else the last day that had one. */
  async day(want?: string): Promise<{ day: string; list: Stored[]; days: string[] }> {
    const all = await this.all();
    const days = [...new Set(all.map((e) => e.day))].sort();
    const today = dayKey();
    const day = want && days.includes(want) ? want : days.includes(today) ? today : (days[days.length - 1] ?? today);
    return { day, list: all.filter((e) => e.day === day), days };
  },
  async quota(): Promise<Quota> {
    const used = (await this.all()).filter((e) => e.day === dayKey()).length;
    return { limit: LIMITS.perDevice, left: Math.max(0, LIMITS.perDevice - used) };
  },
  async submit(bytes: Uint8Array): Promise<Quota> {
    const { meta, frames } = unpackClip(bytes);
    const q = await this.quota();
    if (q.left <= 0) throw new HighlightError('No submissions left today.', true);
    const today = (await this.all()).filter((e) => e.day === dayKey());
    if (today.some((e) => e.meta.game === meta.game && e.meta.period === meta.period && e.meta.clock === meta.clock && e.meta.kind === meta.kind)) return q;
    const features = clipFeatures(meta, frames);
    const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
    const entry: Stored = { id, day: dayKey(), at: Date.now(), device: 'me', meta, features, score: scoreClip(meta, features), bytes: bytes.slice().buffer as ArrayBuffer };
    await tx('readwrite', (s) => s.put(entry));
    return { limit: q.limit, left: q.left - 1 };
  },
  async reel(): Promise<Reel> {
    const { day, list } = await this.day();
    // (All of them are this device's: the one-a-person rule would leave two places empty.)
    const { mode, top } = pickTop(list.map((e, i) => ({ ...e, device: `me${i}` })), localPicks()[day] ?? null);
    return { day, mode, clips: top.map((e, i) => ({ id: e.id, day, rank: i + 1, score: e.score, meta: e.meta })) };
  },
  async clip(id: string): Promise<Uint8Array> {
    const e = await tx<Stored | undefined>('readonly', (s) => s.get(id));
    if (!e) throw new HighlightError('That highlight is gone.');
    return new Uint8Array(e.bytes);
  },
};

// ---------------------------------------------------------------------------

async function call(path: string, init?: RequestInit): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    return await fetch(`${API}${path}`, { ...init, signal: ctl.signal });
  } catch {
    throw new HighlightError('The highlights server is not answering.');
  } finally {
    clearTimeout(timer);
  }
}

export const highlights = {
  /** Whether clips go to a server (everybody's reel) or stay in this browser (your own). */
  shared: !!API,

  async quota(): Promise<Quota> {
    if (!API) return local.quota();
    const r = await call(`/quota?device=${encodeURIComponent(deviceId())}`);
    if (!r.ok) throw new HighlightError('The highlights server is not answering.');
    const j = await r.json();
    return { limit: j.limit, left: j.left };
  },

  /** Submits a clip. Resolves to what is left of today's limit; rejects with HighlightError (`limit` when it is used up). */
  async submit(bytes: Uint8Array): Promise<Quota> {
    if (!API) return local.submit(bytes);
    const packed = await gzip(bytes);
    const r = await call('', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Device': deviceId(), ...(packed ? { 'Content-Encoding': 'gzip' } : {}) },
      body: (packed ?? bytes) as BodyInit,
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 429) throw new HighlightError(j.error === 'full' ? 'Today\'s highlights are full. Try again tomorrow.' : 'No submissions left today.', true);
    if (!r.ok) throw new HighlightError('That highlight could not be submitted.');
    return { limit: j.limit, left: j.left };
  },

  async reel(): Promise<Reel> {
    if (!API) return local.reel();
    const r = await call('/reel');
    if (!r.ok) throw new HighlightError('The highlights server is not answering.');
    return r.json();
  },

  async clip(c: { id: string; day: string }): Promise<Uint8Array> {
    if (!API) return local.clip(c.id);
    const r = await call(`/clip/${c.day}/${c.id}`);
    if (!r.ok) throw new HighlightError('That highlight is gone.');
    return new Uint8Array(await r.arrayBuffer());
  },

  // --- The review screen: every clip of a day, and the top three chosen by hand.

  async review(key: string, day?: string): Promise<Review> {
    if (!API) {
      const d = await local.day(day);
      return { day: d.day, days: d.days, picks: localPicks()[d.day] ?? null, clips: d.list.sort((a, b) => b.score - a.score).map((e) => ({ id: e.id, day: e.day, at: e.at, score: e.score, features: e.features, meta: e.meta })) };
    }
    const r = await call(`/all?key=${encodeURIComponent(key)}${day ? `&day=${day}` : ''}`);
    if (r.status === 403) throw new HighlightError('The review key is wrong, or the server has none set (HIGHLIGHTS_ADMIN_KEY).');
    if (!r.ok) throw new HighlightError('The highlights server is not answering.');
    return r.json();
  },

  /** Sets a day's top three by hand, best first; null goes back to the picker's own. */
  async setPicks(key: string, day: string, ids: string[] | null): Promise<void> {
    if (!API) {
      const p = localPicks();
      if (ids?.length) p[day] = ids.slice(0, 3);
      else delete p[day];
      localStorage.setItem(PICKS, JSON.stringify(p));
      return;
    }
    const r = await call(`/picks?key=${encodeURIComponent(key)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ day, ids }) });
    if (!r.ok) throw new HighlightError('The picks could not be saved.');
  },

  async remove(key: string, c: { id: string; day: string }): Promise<void> {
    if (!API) {
      await tx('readwrite', (s) => s.delete(c.id));
      return;
    }
    const r = await call(`/clip/${c.day}/${c.id}?key=${encodeURIComponent(key)}`, { method: 'DELETE' });
    if (!r.ok) throw new HighlightError('That highlight could not be removed.');
  },
};
