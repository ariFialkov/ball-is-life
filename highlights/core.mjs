/**
 * Highlights: the clip file, its checks, and the picker of the day's top three.
 *
 * Plain JavaScript with no dependencies, because three things run it as it is: the game in the
 * browser (it packs a clip to submit, and ranks its own when no server is set up), the highlights
 * server (server.mjs) and the tests. Types are in core.d.mts.
 *
 * A clip is the motion of one replay: where every player on the floor and the ball were, 30 times a
 * second, as whole numbers. It holds no picture, no sound and no free text: only team ids, roster
 * numbers, the score and the clock, so nothing a person typed can reach another person's screen.
 *
 *   bytes 0..3   'BILH'
 *   bytes 4..7   length M of the header (little endian)
 *   M bytes      the header: JSON (see checkMeta)
 *   (one zero byte if needed to reach an even offset)
 *   the frames   16-bit integers, little endian: frame 0 as it is, every later frame as the
 *                difference from the one before (so the file compresses well)
 *
 * A frame is, for each player in the header's order: root x, y, z, facing, visible (0 or 1), hips
 * x, y, z, then three angles for each of his bones; then the ball: x, y, z and two spin angles.
 */

export const MAGIC = 'BILH';
export const VERSION = 1;
/** Frames a second in a clip. */
export const FPS = 30;
/** Whole numbers: metres times POS_Q (hips: HIP_Q), radians times ANG_Q (wrapped to half a turn either way). */
export const POS_Q = 400;
export const HIP_Q = 2000;
export const ANG_Q = 10000;
/** Where the rims are along the floor, metres from the centre line (engine/constants.ts: RIM_X). */
export const RIM_X = 12.75;

export const KINDS = ['dunk', 'poster', 'oop', 'three', 'block'];

/** The limits. A person may submit LIMITS.perDevice clips a day (days are UTC). */
export const LIMITS = {
  perDevice: 3,
  /** One address (a household, an office) a day. */
  perAddress: 12,
  /** The whole folder for one day. */
  perDay: 400,
  /** Days kept before a day's folder is deleted. */
  keepDays: 14,
  /** A clip as sent (compressed), and unpacked. */
  maxBytes: 700_000,
  maxRawBytes: 4_000_000,
  minFrames: 20,
  maxFrames: 240,
  maxPlayers: 12,
  maxBones: 80,
};

/** The values in one frame. */
export function stride(players, bones) {
  return players * (8 + bones * 3) + 5;
}

/** The UTC day a moment falls in, as YYYY-MM-DD. */
export function dayKey(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 10);
}

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/**
 * Checks a clip's header and returns a clean copy with only the fields that are known (throws an
 * Error saying what is wrong). Everything in it is a number, a choice from a fixed list, or a short
 * id of lower-case letters and digits.
 */
export function checkMeta(m) {
  const bad = (what) => {
    throw new Error(`clip header: ${what}`);
  };
  if (!m || typeof m !== 'object') bad('not an object');
  if (m.v !== VERSION) bad('unknown version');
  if (!KINDS.includes(m.kind)) bad('unknown kind of play');
  if (!Array.isArray(m.teams) || m.teams.length !== 2 || !m.teams.every((t) => typeof t === 'string' && /^[a-z]{2,5}$/.test(t)) || m.teams[0] === m.teams[1]) bad('teams');
  if (m.home !== 0 && m.home !== 1) bad('home');
  if (!Array.isArray(m.players) || m.players.length < 2 || m.players.length > LIMITS.maxPlayers) bad('players');
  const players = m.players.map((p) => {
    if (!p || (p.t !== 0 && p.t !== 1) || !isInt(p.i, 0, 15)) bad('a player');
    return { t: p.t, i: p.i };
  });
  if (new Set(players.map((p) => `${p.t}:${p.i}`)).size !== players.length) bad('a player twice');
  if (!isInt(m.who, 0, players.length - 1)) bad('who');
  if (!Array.isArray(m.scores) || m.scores.length !== 2 || !m.scores.every((s) => isInt(s, 0, 400))) bad('scores');
  if (!isInt(m.pts, 0, 3)) bad('points');
  if (!isInt(m.period, 1, 12)) bad('period');
  if (!isNum(m.clock, 0, 720)) bad('clock');
  if (!isInt(m.q, 30, 720)) bad('quarter length');
  if (m.fps !== FPS) bad('frames a second');
  if (!isInt(m.frames, LIMITS.minFrames, LIMITS.maxFrames)) bad('frames');
  if (!isInt(m.bones, 1, LIMITS.maxBones)) bad('bones');
  if (!isInt(m.at, 0, m.frames - 1)) bad('the moment');
  if (typeof m.game !== 'string' || !/^[a-z0-9]{6,16}$/.test(m.game)) bad('game');
  return {
    v: VERSION,
    kind: m.kind,
    teams: [m.teams[0], m.teams[1]],
    home: m.home,
    players,
    who: m.who,
    scores: [m.scores[0], m.scores[1]],
    pts: m.pts,
    period: m.period,
    clock: Math.round(m.clock * 10) / 10,
    q: m.q,
    fps: FPS,
    frames: m.frames,
    bones: m.bones,
    at: m.at,
    game: m.game,
  };
}

/** A clip as a file. `frames` holds the whole numbers of every frame, one frame after another. */
export function packClip(meta, frames) {
  const m = checkMeta(meta);
  const n = stride(m.players.length, m.bones);
  if (frames.length !== n * m.frames) throw new Error('clip: the frames do not match the header');
  const head = new TextEncoder().encode(JSON.stringify(m));
  const start = 8 + head.length + ((8 + head.length) % 2);
  const out = new Uint8Array(start + frames.length * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < 4; i++) out[i] = MAGIC.charCodeAt(i);
  view.setUint32(4, head.length, true);
  out.set(head, 8);
  for (let i = 0; i < frames.length; i++) view.setInt16(start + i * 2, i < n ? frames[i] : frames[i] - frames[i - n], true);
  return out;
}

/** Reads a clip file: its (checked) header and its frames as whole numbers. Throws on anything that is not one. */
export function unpackClip(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  if (bytes.length < 16 || bytes.length > LIMITS.maxRawBytes) throw new Error('clip: wrong size');
  for (let i = 0; i < 4; i++) if (bytes[i] !== MAGIC.charCodeAt(i)) throw new Error('clip: not a highlight');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = view.getUint32(4, true);
  if (len < 2 || len > 4000 || 8 + len > bytes.length) throw new Error('clip: bad header length');
  let raw;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + len)));
  } catch {
    throw new Error('clip: unreadable header');
  }
  const meta = checkMeta(raw);
  const n = stride(meta.players.length, meta.bones);
  const start = 8 + len + ((8 + len) % 2);
  if (bytes.length !== start + n * meta.frames * 2) throw new Error('clip: the frames do not match the header');
  const frames = new Int16Array(n * meta.frames);
  for (let i = 0; i < frames.length; i++) {
    const v = view.getInt16(start + i * 2, true);
    frames[i] = i < n ? v : frames[i - n] + v;
  }
  return { meta, frames };
}

/**
 * What the picker sees in a clip's motion (it does not take the sender's word for it):
 * - air: how high the man who made the play got off the floor, metres;
 * - traffic: how many opponents were within reach of him at the moment;
 * - dist: how far from the rim he was a second before the moment (where a shot was let go), metres;
 * - speed: how fast he was moving into it, metres a second;
 * - still: the share of frames in which nothing at all moved (a clip of nothing).
 */
export function clipFeatures(meta, frames) {
  const P = meta.players.length;
  const per = 8 + meta.bones * 3;
  const n = stride(P, meta.bones);
  const who = meta.who;
  const at = (f, p, k) => frames[f * n + p * per + k];
  // How high his hips got above where they usually are in the clip (a jump lifts them; a jump may
  // be recorded on his root or on his hips, so both count).
  const heights = [];
  for (let f = 0; f < meta.frames; f++) heights.push(at(f, who, 1) / POS_Q + at(f, who, 6) / HIP_Q);
  const usual = [...heights].sort((a, b) => a - b)[Math.floor(heights.length * 0.25)];
  const air = Math.max(0, Math.max(...heights) - usual);
  const x = at(meta.at, who, 0) / POS_Q;
  const z = at(meta.at, who, 2) / POS_Q;
  let traffic = 0;
  for (let p = 0; p < P; p++) {
    if (meta.players[p].t === meta.players[who].t || !at(meta.at, p, 4)) continue;
    if (Math.hypot(at(meta.at, p, 0) / POS_Q - x, at(meta.at, p, 2) / POS_Q - z) < 1.8) traffic++;
  }
  const before = Math.max(0, meta.at - FPS);
  const bx = at(before, who, 0) / POS_Q;
  const bz = at(before, who, 2) / POS_Q;
  const dist = Math.hypot(Math.abs(bx) - RIM_X, bz);
  const speed = meta.at > before ? Math.hypot(x - bx, z - bz) / ((meta.at - before) / FPS) : 0;
  let still = 0;
  for (let f = 1; f < meta.frames; f++) {
    let moved = false;
    for (let p = 0; p < P && !moved; p++) moved = at(f, p, 0) !== at(f - 1, p, 0) || at(f, p, 2) !== at(f - 1, p, 2);
    if (!moved) still++;
  }
  const r = (v) => Math.round(v * 100) / 100;
  return { air: r(Math.min(air, 3)), traffic, dist: r(dist), speed: r(Math.min(speed, 12)), still: r(still / Math.max(1, meta.frames - 1)) };
}

/**
 * A clip's score, out of about 100: what kind of play it was, what the motion shows (see
 * clipFeatures), and what it meant in its game (late, close, for the lead).
 */
export function scoreClip(meta, f) {
  const base = { poster: 34, oop: 31, dunk: 27, block: 24, three: 20 }[meta.kind];
  let s = base;
  // The motion.
  if (meta.kind !== 'three') s += Math.min(12, f.air * 12) + Math.min(4, f.speed * 0.6);
  s += Math.min(9, f.traffic * 3);
  if (meta.kind === 'three') s += Math.max(0, Math.min(12, (f.dist - 7) * 4));
  // The game: a late one, a close one, one for the lead.
  const t = meta.players[meta.who].t;
  const lead = meta.scores[t] - meta.scores[1 - t];
  const was = lead - meta.pts;
  const late = meta.period >= 4;
  if (late) s += 6;
  if (late && meta.clock <= meta.q * 0.25) s += 6;
  if (Math.abs(lead) <= 3) s += 7;
  else if (Math.abs(lead) <= 6) s += 3;
  if (meta.pts && was <= 0 && lead > 0) s += late ? 12 : 6;
  else if (meta.pts && was < 0 && lead === 0) s += late ? 8 : 4;
  if (meta.kind === 'block' && lead >= 0 && lead <= 3 && late) s += 8;
  // A clip in which next to nothing moves is no highlight.
  if (f.still > 0.5) s *= 0.3;
  return Math.round(s * 10) / 10;
}

/**
 * The day's top three, best first. `entries` are the day's clips ({ id, at, device, meta, score });
 * `picks` are ids chosen by hand, best first: those that exist come first, in that order (manual
 * mode), and any places left are filled by score. By score, one person gets one place and one play
 * one place, unless there are not enough others.
 */
export function pickTop(entries, picks = null, count = 3) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const top = [];
  for (const id of picks ?? []) {
    const e = byId.get(id);
    if (e && !top.includes(e) && top.length < count) top.push(e);
  }
  const manual = top.length;
  const ranked = [...entries].sort((a, b) => b.score - a.score || a.at - b.at || (a.id < b.id ? -1 : 1));
  const play = (e) => `${e.meta.game}:${e.meta.period}:${e.meta.clock}:${e.meta.kind}`;
  for (const strict of [true, false]) {
    for (const e of ranked) {
      if (top.length >= count) break;
      if (top.includes(e) || top.some((x) => play(x) === play(e))) continue;
      if (strict && top.some((x) => x.device === e.device)) continue;
      top.push(e);
    }
  }
  return { mode: manual ? 'manual' : 'auto', top };
}
