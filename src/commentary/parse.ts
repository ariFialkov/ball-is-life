/** Splitting booth lines into recorded pieces. Shared by the clip exporter and the runtime so both agree on clip keys. */
import type { Speaker } from './lines.ts';

export type Tok = 'P' | 'A' | 'D' | 'T' | 'O' | 'W' | 'LEAD' | 'TRAIL' | 'PTS' | 'AR';
/** How a name is read: mid-sentence, shouted, or ending a sentence. */
export type Var = 'n' | 'x' | 'e';
export type Part = { text: string } | { tok: Tok; v: Var };

const TOKEN = /\{(P|A|D|T|O|W|LEAD|TRAIL|PTS|AR)\}([,!.?]?)/g;

export function parseLine(line: string): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const m of line.matchAll(TOKEN)) {
    const before = clean(line.slice(at, m.index));
    if (before) parts.push({ text: before });
    const p = m[2];
    parts.push({ tok: m[1] as Tok, v: p === '!' ? 'x' : p === '.' || p === '?' ? 'e' : 'n' });
    at = m.index! + m[0].length;
  }
  const rest = clean(line.slice(at));
  if (rest) parts.push({ text: rest });
  return parts;
}

/** Leading punctuation belongs to the token before it; drop it with the spaces. */
function clean(s: string): string {
  return s.replace(/^[\s,]+/, '').trim();
}

export function tokensOf(line: string): Tok[] {
  return parseLine(line).flatMap((p) => ('tok' in p ? [p.tok] : []));
}

/** Clip keys. Text clips are keyed by what is said; name clips by what they stand for. */
export const textKey = (s: Speaker, text: string) => `${s}|${text}`;
export const nameKey = (s: Speaker, last: string, v: Var) => `${s}|name|${last}|${v}`;
export const teamKey = (s: Speaker, teamId: string, v: Var) => `${s}|team|${teamId}|${v}`;
export const arenaKey = (s: Speaker, teamId: string, v: Var) => `${s}|arena|${teamId}|${v}`;
export const marginKey = (s: Speaker, kind: 'lead' | 'trail', n: number, v: Var) => `${s}|${kind}|${n}|${v}`;
export const ptsKey = (s: Speaker, n: number, v: Var) => `${s}|pts|${n}|${v}`;

/** What a token piece is read as (the text the recording says). */
export function spoken(word: string, v: Var): string {
  return word + (v === 'x' ? '!' : v === 'e' ? '.' : ',');
}
