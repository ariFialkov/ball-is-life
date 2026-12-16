/** Splitting booth lines into recorded pieces. Shared by the clip exporter and the runtime so both agree on clip keys. */
import type { Speaker } from './lines.ts';

/** Player names are their own clips. */
export type NameTok = 'P' | 'A' | 'D';
/** Team and arena names are recorded inside the whole phrase, once per team. */
export type TeamTok = 'T' | 'O' | 'W' | 'AR';
export type NumTok = 'BY' | 'PTS';
/**
 * How a name is said:
 *   n "Okafor."     a statement on its own             ("{P}. For three...")
 *   x "Okafor!"     shouted                            ("{P}! With the hammer!")
 *   c "Okafor,"     carrying on into the sentence      ("{P}, brings it up the floor.")
 *   t "to Okafor."  the end of a pass                  ("Swings it to {P}.")
 *   b "by Okafor."  who did it                         ("Pulled down by {P}.")
 */
export type Var = 'n' | 'x' | 'c' | 't' | 'b';
/** `lead`: the words run straight into "to/by <name>", so the clip is cut with no pause after it. */
export type Part = { text: string; lead?: 'to' | 'by' } | { chunk: string; tok: TeamTok } | { name: NameTok; v: Var } | { num: NumTok };

const SPLIT = /(?:\b(to|by) )?\{(P|A|D|BY|PTS)\}([,!.?]?)/gi;
const TEAM = /\{(T|O|W|AR)\}/g;

export function parseLine(line: string): Part[] {
  const parts: Part[] = [];
  const text = (s: string, lead?: 'to' | 'by') => {
    const t = s.replace(/^[\s,]+/, '').trim();
    if (!t) return;
    const toks = [...t.matchAll(TEAM)].map((m) => m[1] as TeamTok);
    if (toks.length) parts.push({ chunk: t, tok: toks[0] });
    // A piece is its own clip, read as a sentence: "{P}, walks it up." is "Okafor," + "Walks it up."
    else if (lead) parts.push({ text: t, lead });
    else parts.push({ text: t[0].toUpperCase() + t.slice(1) });
  };
  let at = 0;
  for (const m of line.matchAll(SPLIT)) {
    const tok = m[2].toUpperCase();
    const pre = m[1]?.toLowerCase() as 'to' | 'by' | undefined;
    if (tok === 'BY' || tok === 'PTS') {
      text(line.slice(at, m.index) + (m[1] ? m[1] : ''));
      parts.push({ num: tok });
    } else {
      text(line.slice(at, m.index), pre);
      parts.push({ name: tok as NameTok, v: pre === 'to' ? 't' : pre === 'by' ? 'b' : m[3] === '!' ? 'x' : m[3] === ',' ? 'c' : 'n' });
    }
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

/** How each form of a name is read. */
export function nameText(say: string, v: Var): string {
  return v === 'x' ? `${say}!` : v === 'c' ? `${say},` : v === 't' ? `To ${say}.` : v === 'b' ? `By ${say}.` : `${say}.`;
}

/** Clip keys. */
export const textKey = (s: Speaker, text: string) => `${s}|${text}`;
export const leadKey = (s: Speaker, text: string, lead: 'to' | 'by') => `${s}|lead|${lead}|${text}`;
export const chunkKey = (s: Speaker, chunk: string, teamId: string) => `${s}|chunk|${teamId}|${chunk}`;
export const nameKey = (s: Speaker, last: string, v: Var) => `${s}|name|${last}|${v}`;
export const byKey = (s: Speaker, n: number) => `${s}|by|${n}`;
export const ptsKey = (s: Speaker, n: number) => `${s}|pts|${n}`;
