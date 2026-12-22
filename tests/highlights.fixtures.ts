import { ANG_Q, FPS, HIP_Q, POS_Q, RIM_X, stride, type ClipMeta } from '../highlights/core.mjs';

const BONES = 4;
export function meta(over: Partial<ClipMeta> = {}): ClipMeta {
  return { v: 1, kind: 'dunk', teams: ['cap', 'ncv'], home: 1, players: [{ t: 0, i: 0 }, { t: 0, i: 1 }, { t: 1, i: 0 }, { t: 1, i: 3 }], who: 0, scores: [20, 18], pts: 2, period: 2, clock: 44.5, q: 120, fps: FPS, frames: 60, bones: BONES, at: 40, game: 'abc123xyz', ...over };
}
/** A made-up clip: one in which player 0 runs at the rim and goes up `jump` metres at the moment, with `near` defenders beside him. */
export function frames(m: ClipMeta, o: { jump?: number; near?: number; still?: boolean; from?: number } = {}): Int16Array {
  const n = stride(m.players.length, m.bones);
  const per = 8 + m.bones * 3;
  const out = new Int16Array(n * m.frames);
  for (let f = 0; f < m.frames; f++) {
    const u = o.still ? 0 : Math.min(1, f / m.at);
    const x = (o.from ?? 6) + (RIM_X - 0.6 - (o.from ?? 6)) * u;
    const up = o.still ? 0 : (o.jump ?? 0) * Math.max(0, 1 - Math.abs(f - m.at) / 8);
    m.players.forEach((p, k) => {
      const b = f * n + k * per;
      const mine = k === m.who;
      const close = p.t !== m.players[m.who].t && k - 2 < (o.near ?? 0);
      out[b] = Math.round((mine ? x : close ? x + 0.8 : -3 - k) * POS_Q);
      out[b + 2] = Math.round((mine ? 0 : close ? 0.5 : 3) * POS_Q);
      out[b + 4] = 1;
      out[b + 6] = Math.round((1 + (mine ? up : 0)) * HIP_Q);
      out[b + 8] = Math.round(Math.sin(f / 5) * ANG_Q);
    });
    out[f * n + n - 5] = Math.round(x * POS_Q);
    out[f * n + n - 4] = Math.round((1.2 + up) * POS_Q);
  }
  return out;
}
