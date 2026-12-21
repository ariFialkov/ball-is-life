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
  /** Read on after the text, then cut off: a lead-in is recorded running into "to Jackson.", a name
   *  that opens a sentence into the rest of one ("Okafor, brings it up the floor."). */
  tail?: string;
  /** Read before the text, then cut off, so the piece is said the way it is heard in a game: the
   *  rest of a sentence after a name ("Jackson, brings it up the floor."), a name after its lead-in
   *  ("Swings it to Okafor."), a number at the end of its sentence ("They lead by six."). */
  head?: string;
  group: string;
  level: Level;
}
const ORDER: Level[] = ['calm', 'up', 'big', 'max'];
const bump = (l: Level, text: string): Level => (text.trim().endsWith('!') || text.trim().endsWith('?!') ? ORDER[Math.min(3, ORDER.indexOf(l) + 1)] : l);
const clips = new Map<string, Clip>();
const add = (c: Clip) => {
  const had = clips.get(c.key);
  // (A phrase used both after a name and on its own is recorded as the continuation: it is far
  // more often heard that way.)
  if (!had) clips.set(c.key, c);
  else if (ORDER.indexOf(c.level) > ORDER.indexOf(had.level)) clips.set(c.key, { ...c, head: c.head ?? had.head });
  else if (c.head && !had.head) had.head = c.head;
};
/** What a name that opens a sentence is read into (cut off after the name); a few, so the names do not all get one tune. */
const NAME_TAILS = ['brings it up the floor.', 'looks it over out top.', 'walks it into the frontcourt.'];
const names = new Set<string>(); // speaker|var
const nums = new Set<string>(); // speaker|BY or PTS
const take = (s: Speaker, line: string, level: Level) => {
  const parts = parseLine(line);
  for (const [i, p] of parts.entries()) {
    const prev = i > 0 ? parts[i - 1] : null;
    // The rest of a sentence a name opens ("{P}, brings it up."): Walt's is recorded after a name.
    const head = s === 'pbp' && prev && 'name' in prev && prev.v === 'c' ? 'Jackson,' : undefined;
    if ('text' in p && p.lead) add({ key: leadKey(s, p.text, p.lead), speaker: s, text: p.text, expect: p.text, tail: `${p.lead} Jackson.`, group: s, level: bump(level, line) });
    else if ('text' in p) add({ key: textKey(s, p.text), speaker: s, text: p.text, expect: p.text, group: s, level: bump(level, p.text), ...(head ? { head } : {}) });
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
  for (const s of ['pbp', 'hype'] as Speaker[]) for (const l of cat[s] ?? []) take(s, l, cat.level?.[s] ?? (s === 'pbp' ? 'up' : 'big'));
}
for (const l of INTERRUPTS) take('hype', l, 'big');
for (const ex of EXCHANGES) for (const [s, l] of [...ex.lines, ...(ex.tail ?? [])]) take(s, l, s === 'pbp' ? 'calm' : 'up');

for (const u of names) {
  const [s, v] = u.split('|') as [Speaker, Var];
  for (const t of TEAMS) {
    for (const p of t.roster) {
      const say = SAY[p.last] ?? p.last;
      // Walt's names are recorded where they are heard: opening a sentence, or closing one after its lead-in.
      const ctx = s !== 'pbp' ? {} : v === 'c' ? { tail: NAME_TAILS[say.length % NAME_TAILS.length] } : v === 't' ? { head: 'Swings it' } : v === 'b' ? { head: 'Pulled down' } : {};
      add({ key: nameKey(s, p.last, v), speaker: s, text: nameText(say, v), expect: '', group: `team-${t.id}`, level: v === 'x' ? 'max' : 'up', ...ctx });
    }
  }
}
for (const u of nums) {
  const [s, k] = u.split('|') as [Speaker, 'BY' | 'PTS'];
  if (k === 'BY') for (let n = 1; n <= MAX_BY; n++) add({ key: byKey(s, n), speaker: s, text: `by ${numberWords(n)}.`, expect: `by ${numberWords(n)}`, group: s, level: 'up', ...(s === 'pbp' ? { head: 'They lead' } : {}) });
  else for (let n = MIN_PTS; n <= MAX_PTS; n++) add({ key: ptsKey(s, n), speaker: s, text: `${numberWords(n)} points.`, expect: `${numberWords(n)} points`, group: s, level: 'up', ...(s === 'pbp' ? { head: 'For him,' } : {}) });
}
process.stdout.write(JSON.stringify([...clips.values()]));
