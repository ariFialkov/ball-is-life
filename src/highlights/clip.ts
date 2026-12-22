/**
 * A highlight in the game: turning a replay into a clip to submit, and a clip back into a scene.
 * The file itself, its checks and the ranking are in highlights/core.mjs (shared with the server).
 */
import * as THREE from 'three';
import { ANG_Q, FPS, HIP_Q, POS_Q, packClip, stride, unpackClip, type ClipMeta, type PlayKind } from '../../highlights/core.mjs';
import type { Clip, ReplayRecorder } from '../match/replay.ts';
import type { Athlete, Match } from '../match/match.ts';
import { TEAMS, type TeamDef } from '../data/teams.ts';
import { Character } from '../engine/character.ts';
import { Arena } from '../engine/arena.ts';
import { Ball } from '../engine/ball.ts';

export type { ClipMeta, PlayKind };

/** What a replay is of: enough to submit it. */
export interface PlayInfo {
  kind: PlayKind;
  who: Athlete;
  /** The recorder's clock at the moment itself. */
  t: number;
  period: number;
  clock: number;
  /** The score once the play had counted. */
  scores: [number, number];
}

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const q16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));
/** A short id of a game: of its seed, so two clips of one game can be told to be of the same game. */
function gameId(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x1b873593;
  for (let i = 0; i < seed.length; i++) {
    h1 = Math.imul(h1 ^ seed.charCodeAt(i), 0x01000193);
    h2 = Math.imul(h2 ^ seed.charCodeAt(i), 0x85ebca6b) ^ (h2 >>> 13);
  }
  return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).padEnd(8, '0').slice(0, 12);
}

/**
 * Packs a replay as a clip file, ready to submit: the players on the floor and the ball, 30 frames
 * a second. Null when it cannot be one (a made-up player in it, as in MyCareer: a clip names
 * players only by team and roster place).
 */
export function encodeClip(rec: ReplayRecorder, clip: Clip, match: Match, play: PlayInfo): { meta: ClipMeta; bytes: Uint8Array } | null {
  const lay = rec.layout();
  const teams = match.opts.teams;
  if (!TEAMS.includes(teams[0]) || !TEAMS.includes(teams[1])) return null;
  // The players seen in it.
  const seen: { a: Athlete; offset: number; bones: number; i: number }[] = [];
  match.athletes.forEach((a, k) => {
    const r = lay.rigs[k];
    if (!clip.frames.some((f) => f[r.offset + 4] > 0.5)) return;
    seen.push({ a, ...r, i: teams[a.team].roster.indexOf(a.def) });
  });
  const bones = seen[0]?.bones ?? 0;
  if (seen.length < 2 || seen.length > 12 || seen.some((s) => s.i < 0 || s.bones !== bones)) return null;
  const who = seen.findIndex((s) => s.a === play.who);
  if (who < 0) return null;
  // Thirty a second: for each moment, the recorded frame nearest to it.
  const t0 = clip.times[0];
  const n = Math.min(240, Math.floor((clip.times[clip.times.length - 1] - t0) * FPS) + 1);
  if (n < 20) return null;
  const per = 8 + bones * 3;
  const width = stride(seen.length, bones);
  const out = new Int16Array(width * n);
  let k = 0;
  for (let f = 0; f < n; f++) {
    const t = t0 + f / FPS;
    while (k < clip.times.length - 1 && Math.abs(clip.times[k + 1] - t) <= Math.abs(clip.times[k] - t)) k++;
    const src = clip.frames[k];
    let o = f * width;
    for (const s of seen) {
      const b = s.offset;
      out[o] = q16(src[b] * POS_Q);
      out[o + 1] = q16(src[b + 1] * POS_Q);
      out[o + 2] = q16(src[b + 2] * POS_Q);
      out[o + 3] = q16(wrap(src[b + 3]) * ANG_Q);
      out[o + 4] = src[b + 4] > 0.5 ? 1 : 0;
      out[o + 5] = q16(src[b + 5] * HIP_Q);
      out[o + 6] = q16(src[b + 6] * HIP_Q);
      out[o + 7] = q16(src[b + 7] * HIP_Q);
      for (let j = 8; j < per; j++) out[o + j] = q16(wrap(src[b + j]) * ANG_Q);
      o += per;
    }
    const b = lay.ball;
    out[o] = q16(src[b] * POS_Q);
    out[o + 1] = q16(src[b + 1] * POS_Q);
    out[o + 2] = q16(src[b + 2] * POS_Q);
    out[o + 3] = q16(wrap(src[b + 3]) * ANG_Q);
    out[o + 4] = q16(wrap(src[b + 4]) * ANG_Q);
  }
  const meta: ClipMeta = {
    v: 1,
    kind: play.kind,
    teams: [teams[0].id, teams[1].id],
    home: (match.opts.homeIndex ?? 0) as 0 | 1,
    players: seen.map((s) => ({ t: s.a.team, i: s.i })),
    who,
    scores: [play.scores[0], play.scores[1]],
    pts: play.kind === 'three' ? 3 : play.kind === 'block' ? 0 : 2,
    period: play.period,
    clock: Math.round(Math.max(0, play.clock) * 10) / 10,
    q: Math.round(match.opts.quarterLength),
    fps: FPS,
    frames: n,
    bones,
    at: Math.max(0, Math.min(n - 1, Math.round((play.t - t0) * FPS))),
    game: gameId(String(match.opts.seed ?? `${teams[0].id}${teams[1].id}`)),
  };
  try {
    return { meta, bytes: packClip(meta, out) };
  } catch {
    return null;
  }
}

/** A line for a play: "KIRKLAND THROWS IT DOWN". */
export function playCaption(meta: ClipMeta): string {
  const p = meta.players[meta.who];
  const name = TEAMS.find((t) => t.id === meta.teams[p.t])?.roster[p.i]?.name.toUpperCase() ?? '';
  const what = { dunk: 'THROWS IT DOWN', poster: 'POSTERIZES HIM', oop: 'FINISHES THE ALLEY-OOP', three: 'FROM DOWNTOWN', block: 'SENDS IT BACK' }[meta.kind];
  return `${name} ${what}`.trim();
}

/** Whether this build knows everything a clip names: its teams and roster places. (A clip recorded on another skeleton is found out when it is put on the floor, and passed over.) */
export function clipPlayable(meta: ClipMeta): boolean {
  const ts = meta.teams.map((id) => TEAMS.find((t) => t.id === id));
  return !!ts[0] && !!ts[1] && meta.players.every((p) => !!ts[p.t]!.roster[p.i]);
}


/**
 * A clip on the floor: its arena, its players in their kits and the ball, posed frame by frame.
 * Nothing is simulated: the motion is the recording's.
 */
export class ClipStage {
  readonly group = new THREE.Group();
  readonly meta: ClipMeta;
  readonly teams: [TeamDef, TeamDef];
  /** Seconds of motion. */
  readonly duration: number;
  private frames: Int16Array;
  private chars: { c: Character; bones: THREE.Bone[] }[] = [];
  private arena: Arena;
  private ball = new Ball();
  private width: number;

  constructor(bytes: Uint8Array, mobile: boolean) {
    const { meta, frames } = unpackClip(bytes);
    const ts = meta.teams.map((id) => TEAMS.find((t) => t.id === id));
    if (!ts[0] || !ts[1]) throw new Error('This highlight is from a team this version does not have.');
    this.meta = meta;
    this.frames = frames;
    this.teams = [ts[0], ts[1]];
    this.width = stride(meta.players.length, meta.bones);
    this.duration = (meta.frames - 1) / FPS;
    this.arena = new Arena({ homeTeam: this.teams[meta.home], awayTeam: this.teams[1 - meta.home], mobile });
    this.group.add(this.arena.group);
    for (const p of meta.players) {
      const team = this.teams[p.t];
      const def = team.roster[p.i];
      if (!def) throw new Error('This highlight has a player this version does not have.');
      const c = new Character(def, p.t === meta.home ? team.kits.home : team.kits.away, { lowDetail: mobile });
      const bones = Object.values(c.bones) as THREE.Bone[];
      if (bones.length !== meta.bones) throw new Error('This highlight was recorded by another version of the game.');
      this.chars.push({ c, bones });
      this.group.add(c.root);
    }
    this.ball.addTo(this.group);
    const [a, b] = this.teams;
    const m = meta;
    this.arena.drawJumbotron({ abbr: a.abbr, score: m.scores[0], color: a.colors.primary }, { abbr: b.abbr, score: m.scores[1], color: b.colors.primary }, clockText(m.clock), m.period <= 4 ? `Q${m.period}` : 'OT');
    this.pose(0);
  }

  /** Poses everything as it was `t` seconds in (between two frames: part way from one to the next). */
  pose(t: number) {
    const m = this.meta;
    const x = Math.max(0, Math.min(m.frames - 1, t * FPS));
    const f0 = Math.floor(x);
    const f1 = Math.min(m.frames - 1, f0 + 1);
    const u = x - f0;
    const F = this.frames;
    const a = f0 * this.width;
    const b = f1 * this.width;
    const lin = (k: number, q: number) => (F[a + k] + (F[b + k] - F[a + k]) * u) / q;
    // (An angle goes the short way round.)
    const ang = (k: number) => {
      let d = (F[b + k] - F[a + k]) / ANG_Q;
      if (d > Math.PI) d -= Math.PI * 2;
      else if (d < -Math.PI) d += Math.PI * 2;
      return F[a + k] / ANG_Q + d * u;
    };
    let o = 0;
    for (const { c, bones } of this.chars) {
      // (A player who comes on or goes off between two frames does not slide across the floor.)
      const jump = F[a + o + 4] !== F[b + o + 4];
      c.root.visible = F[a + o + 4] > 0;
      if (jump) c.root.position.set(F[a + o] / POS_Q, F[a + o + 1] / POS_Q, F[a + o + 2] / POS_Q);
      else c.root.position.set(lin(o, POS_Q), lin(o + 1, POS_Q), lin(o + 2, POS_Q));
      c.root.rotation.y = ang(o + 3);
      c.hips.position.set(lin(o + 5, HIP_Q), lin(o + 6, HIP_Q), lin(o + 7, HIP_Q));
      let k = o + 8;
      for (const bone of bones) {
        bone.rotation.set(ang(k), ang(k + 1), ang(k + 2));
        k += 3;
      }
      c.syncHelpers();
      o = k;
    }
    this.ball.showAt(lin(o, POS_Q), lin(o + 1, POS_Q), lin(o + 2, POS_Q), ang(o + 3), ang(o + 4));
  }

  /** Where the ball is `t` seconds in. */
  ballAt(t: number, out: THREE.Vector3): THREE.Vector3 {
    const f = Math.max(0, Math.min(this.meta.frames - 1, Math.round(t * FPS)));
    const o = f * this.width + this.width - 5;
    return out.set(this.frames[o] / POS_Q, this.frames[o + 1] / POS_Q, this.frames[o + 2] / POS_Q);
  }

  /** The moment itself, seconds in. */
  get moment() {
    return this.meta.at / FPS;
  }

  /** The crowd and the boards keep living while it plays. */
  update(time: number) {
    this.arena.update(time);
  }

  dispose() {
    this.group.removeFromParent();
    this.ball.removeFrom(this.group);
    for (const { c } of this.chars) c.dispose();
    this.arena.dispose();
  }
}

export function clockText(s: number): string {
  return s < 60 ? s.toFixed(1) : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}
