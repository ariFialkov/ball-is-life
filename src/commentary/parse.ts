/** Splitting booth lines into recorded pieces. Shared by the clip exporter and the runtime so both agree on clip keys. */
import type { Speaker } from './lines.ts';

/** Player names are their own clips, said as their own beat ("Okafor. Brings it up."). */
export type NameTok = 'P' | 'A' | 'D';
/** Team and arena names are recorded inside the whole phrase, once per team. */
export type TeamTok = 'T' | 'O' | 'W' | 'AR';
export type NumTok = 'BY' | 'PTS';
/** How a name is said: as a statement, or shouted. */
export type Var = 'n' | 'x';
export type Part = { text: string } | { chunk: string; tok: TeamTok } | { name: NameTok; v: Var } | { num: NumTok };

const SPLIT = /\{(P|A|D|BY|PTS)\}([,!.?]?)/g;
const TEAM = /\{(T|O|W|AR)\}/g;

export function parseLine(line: string): Part[] {
  const parts: Part[] = [];
  const text = (s: string) => {
    const t = s.replace(/^[\s,]+/, '').trim();
    if (!t) return;
    const toks = [...t.matchAll(TEAM)].map((m) => m[1] as TeamTok);
    if (toks.length) parts.push({ chunk: t, tok: toks[0] });
    else parts.push({ text: t });
  };
  let at = 0;
  for (const m of line.matchAll(SPLIT)) {
    text(line.slice(at, m.index));
    if (m[1] === 'BY' || m[1] === 'PTS') parts.push({ num: m[1] });
    else parts.push({ name: m[1] as NameTok, v: m[2] === '!' ? 'x' : 'n' });
    at = m.index! + m[0].length;
  }
  text(line.slice(at));
  return parts;
}

/** A team phrase as it is said for one team: "{T} with it." -> "The Krakens with it." */
export function fillChunk(chunk: string, teamName: string, arena: string): string {
  const s = chunk.replace(TEAM, (_, t: TeamTok) => (t === 'AR' ? arena : `the ${teamName}`));
  // "the" opens a sentence at the start and after a full stop.
  return s.replace(/(^|[.!?]\s+)the /g, (_, pre: string) => `${pre}The `);
}

/** Clip keys. */
export const textKey = (s: Speaker, text: string) => `${s}|${text}`;
export const chunkKey = (s: Speaker, chunk: string, teamId: string) => `${s}|chunk|${teamId}|${chunk}`;
export const nameKey = (s: Speaker, last: string, v: Var) => `${s}|name|${last}|${v}`;
export const byKey = (s: Speaker, n: number) => `${s}|by|${n}`;
export const ptsKey = (s: Speaker, n: number) => `${s}|pts|${n}`;
