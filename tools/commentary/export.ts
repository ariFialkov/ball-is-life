// Lists every clip the booth needs (JSON on stdout) for generate.py.
// Run with: node --experimental-strip-types tools/commentary/export.ts
import { LINES, INTERRUPTS, EXCHANGES, SAY, numberWords, MAX_BY, MIN_PTS, MAX_PTS, type Speaker, type Level } from '../../src/commentary/lines.ts';
import { parseLine, fillChunk, nameText, textKey, leadKey, chunkKey, nameKey, byKey, ptsKey, type Var } from '../../src/commentary/parse.ts';
import { TEAMS } from '../../src/data/teams.ts';

interface Clip {
  key: string;
  speaker: Speaker;
  /** What the voice reads. */
  text: string;
  /** What it should be heard as (for the speech-recognition check); empty = not checked (names). */
  expect: string;
  /** Read on after the text, then cut off: a lead-in is recorded running into "to Jackson." */
  tail?: string;
  group: string;
  level: Level;
}
const ORDER: Level[] = ['calm', 'up', 'big', 'max'];
const bump = (l: Level, text: string): Level => (text.trim().endsWith('!') || text.trim().endsWith('?!') ? ORDER[Math.min(3, ORDER.indexOf(l) + 1)] : l);
const clips = new Map<string, Clip>();
const add = (c: Clip) => {
  const had = clips.get(c.key);
  if (!had || ORDER.indexOf(c.level) > ORDER.indexOf(had.level)) clips.set(c.key, c);
};
const names = new Set<string>(); // speaker|var
const nums = new Set<string>(); // speaker|BY or PTS
const take = (s: Speaker, line: string, level: Level) => {
  for (const p of parseLine(line)) {
    if ('text' in p && p.lead) add({ key: leadKey(s, p.text, p.lead), speaker: s, text: p.text, expect: p.text, tail: `${p.lead} Jackson.`, group: s, level: bump(level, line) });
    else if ('text' in p) add({ key: textKey(s, p.text), speaker: s, text: p.text, expect: p.text, group: s, level: bump(level, p.text) });
    else if ('chunk' in p) {
      for (const t of TEAMS) {
        const text = fillChunk(p.chunk, t.name, t.arena.name);
        add({ key: chunkKey(s, p.chunk, t.id), speaker: s, text, expect: text, group: `team-${t.id}`, level: bump(level, text) });
      }
    } else if ('name' in p) names.add(`${s}|${p.v}`);
    else nums.add(`${s}|${p.num}`);
  }
};
for (const cat of Object.values(LINES)) {
  for (const s of ['pbp', 'hype'] as Speaker[]) for (const l of cat[s] ?? []) take(s, l, cat.level?.[s] ?? (s === 'pbp' ? 'calm' : 'big'));
}
for (const l of INTERRUPTS) take('hype', l, 'big');
for (const ex of EXCHANGES) for (const [s, l] of [...ex.lines, ...(ex.tail ?? [])]) take(s, l, s === 'pbp' ? 'calm' : 'up');

for (const u of names) {
  const [s, v] = u.split('|') as [Speaker, Var];
  for (const t of TEAMS) {
    for (const p of t.roster) {
      const say = SAY[p.last] ?? p.last;
      add({ key: nameKey(s, p.last, v), speaker: s, text: nameText(say, v), expect: '', group: `team-${t.id}`, level: v === 'x' ? 'big' : 'calm' });
    }
  }
}
for (const u of nums) {
  const [s, k] = u.split('|') as [Speaker, 'BY' | 'PTS'];
  if (k === 'BY') for (let n = 1; n <= MAX_BY; n++) add({ key: byKey(s, n), speaker: s, text: `by ${numberWords(n)}.`, expect: `by ${numberWords(n)}`, group: s, level: 'calm' });
  else for (let n = MIN_PTS; n <= MAX_PTS; n++) add({ key: ptsKey(s, n), speaker: s, text: `${numberWords(n)} points.`, expect: `${numberWords(n)} points`, group: s, level: 'calm' });
}
process.stdout.write(JSON.stringify([...clips.values()]));
