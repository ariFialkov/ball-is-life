import { describe, expect, it } from 'vitest';
import indexJson from '../public/commentary/index.json';
import { EXCHANGES, INTERRUPTS, LINES, MAX_BY, MAX_PTS, MIN_PTS, type Speaker } from '../src/commentary/lines.ts';
import { byKey, chunkKey, fillChunk, leadKey, nameKey, parseLine, ptsKey, textKey } from '../src/commentary/parse.ts';
import { TEAMS } from '../src/data/teams.ts';

const index = indexJson as unknown as { clips: Record<string, unknown> };

const all: [Speaker, string][] = [
  ...Object.values(LINES).flatMap((c) => (['pbp', 'hype'] as Speaker[]).flatMap((s) => (c[s] ?? []).map((l) => [s, l] as [Speaker, string]))),
  ...INTERRUPTS.map((l) => ['hype', l] as [Speaker, string]),
  ...EXCHANGES.flatMap((x) => [...x.lines, ...(x.tail ?? [])]),
];

describe('commentary', () => {
  it('splits lines into phrases, names and numbers', () => {
    expect(parseLine('{P}. For three...')).toEqual([{ name: 'P', v: 'n' }, { text: 'For three...' }]);
    expect(parseLine('{P}! With the hammer!')).toEqual([{ name: 'P', v: 'x' }, { text: 'With the hammer!' }]);
    expect(parseLine('{W} lead it {BY}')).toEqual([{ chunk: '{W} lead it', tok: 'W' }, { num: 'BY' }]);
    expect(parseLine('Board, {T}.')).toEqual([{ chunk: 'Board, {T}.', tok: 'T' }]);
    // A name carrying on into the sentence; what follows is its own clip, read as a sentence.
    expect(parseLine('{P}, brings it up.')).toEqual([{ name: 'P', v: 'c' }, { text: 'Brings it up.' }]);
    // "to/by <name>" is one clip, and the words before it run straight into it.
    expect(parseLine('To {P}.')).toEqual([{ name: 'P', v: 't' }]);
    expect(parseLine('Swings it to {P}, in the corner.')).toEqual([{ text: 'Swings it', lead: 'to' }, { name: 'P', v: 't' }, { text: 'In the corner.' }]);
    expect(parseLine('Pulled down by {P}.')).toEqual([{ text: 'Pulled down', lead: 'by' }, { name: 'P', v: 'b' }]);
  });

  it('says team phrases as whole sentences', () => {
    expect(fillChunk('{T} with the basketball.', 'Krakens', 'Tidewater Center')).toBe('The Krakens with the basketball.');
    expect(fillChunk('That will do it! {W} win it!', 'Frost', 'Glacier Arena')).toBe('That will do it! The Frost win it!');
    expect(fillChunk('Welcome to {AR}, everybody.', 'Frost', 'Glacier Arena')).toBe('Welcome to Glacier Arena, everybody.');
  });

  it('has a recording for every piece of every line, for every team and player', () => {
    const missing: string[] = [];
    const need = (k: string) => {
      if (!index.clips[k]) missing.push(k);
    };
    for (const [s, line] of all) {
      for (const p of parseLine(line)) {
        if ('text' in p) need(p.lead ? leadKey(s, p.text, p.lead) : textKey(s, p.text));
        else if ('chunk' in p) for (const t of TEAMS) need(chunkKey(s, p.chunk, t.id));
        else if ('name' in p) for (const t of TEAMS) for (const pl of t.roster) need(nameKey(s, pl.last, p.v));
        else if (p.num === 'BY') for (let n = 1; n <= MAX_BY; n++) need(byKey(s, n));
        else for (let n = MIN_PTS; n <= MAX_PTS; n++) need(ptsKey(s, n));
      }
    }
    // Lines changed without re-recording: run `npm run commentary`.
    expect(missing.slice(0, 10)).toEqual([]);
  });

  it('writes names, numbers and teams the way they are recorded', () => {
    for (const [s, l] of all) {
      // A name is followed by punctuation (which picks how it is said), never run into a phrase.
      expect(/\{(P|A|D)\}(?![.!,])/.test(l), l).toBe(false);
      expect(/\{(BY|PTS)\}./.test(l), l).toBe(false);
      for (const p of parseLine(l)) {
        if ('chunk' in p) expect([...p.chunk.matchAll(/\{(T|O|W|AR)\}/g)].length, l).toBe(1);
        // A lead-in is plain words: no team name in it.
        if ('text' in p && p.lead) expect(/\{/.test(p.text), l).toBe(false);
      }
      expect(/\{(T|O|W|AR)\}[^{]*\b(to|by) \{(P|A|D)\}/.test(l), l).toBe(false);
      // Juice only ever shouts a player's name; teams and numbers are Walt's.
      if (s === 'hype') expect(/\{(?!(P|A|D)\}!)/.test(l), l).toBe(false);
    }
  });

  it('has Walt answer Juice back only in the lines kept for the rare occasion', () => {
    for (const x of EXCHANGES) {
      // (Or signs off an opener with him: "I am fired up, Walt!" "As am I, Juice.")
      if (x.rare || x.reply) continue;
      // Walt opens with the game or not at all; he never follows Juice.
      const firstJuice = x.lines.findIndex(([s]) => s === 'hype');
      expect(x.lines.slice(firstJuice + 1).some(([s]) => s === 'pbp'), x.lines[0][1]).toBe(false);
      for (const [s, l] of x.lines) if (s === 'pbp') expect(/Juice,|, Juice|, son\b/.test(l), l).toBe(false);
    }
  });

  it('keeps a line with no player name in every category, so a call still works for a name with no recording', () => {
    for (const [cat, c] of Object.entries(LINES)) {
      // (Lines that are all about one player are only picked when his name can be said.)
      if (cat === 'pointsUpdate' || cat.endsWith('Named') || cat === 'passShort' || cat === 'passLead') continue;
      expect((c.pbp ?? ['x']).some((l) => !/\{(P|A|D)\}/.test(l)), cat).toBe(true);
    }
  });

  it('does not have Juice saying everything twice', () => {
    const doubled = all.filter(([s, l]) => s === 'hype' && /^(.{3,}?)[!.,] \1[!.]?$/i.test(l.trim()));
    expect(doubled).toEqual([]);
    // Echoing his own phrase ("At nothing! At NOTHING!") is a tic when it turns up all the time:
    // a pair of words may come back within a line only in a handful of deliberate jokes.
    const echoes = all.filter(([s, l]) => {
      if (s !== 'hype') return false;
      const w = l.toLowerCase().match(/[a-z']+/g) ?? [];
      // (Laughing and nonsense do not count: "ha ha ha", "bang bang".)
      const pairs = w.slice(1).flatMap((x, i) => (w[i] === x ? [] : [`${w[i]} ${x}`]));
      return new Set(pairs).size < pairs.length;
    });
    expect(echoes.length).toBeLessThanOrEqual(4);
  });
});
