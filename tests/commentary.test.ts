import { describe, expect, it } from 'vitest';
import indexJson from '../public/commentary/index.json';
import { EXCHANGES, INTERRUPTS, LINES, MAX_BY, MAX_PTS, MIN_PTS, RESUMES, type Speaker } from '../src/commentary/lines.ts';
import { byKey, chunkKey, fillChunk, nameKey, parseLine, ptsKey, textKey } from '../src/commentary/parse.ts';
import { TEAMS } from '../src/data/teams.ts';

const index = indexJson as unknown as { clips: Record<string, unknown> };

const all: [Speaker, string][] = [
  ...Object.values(LINES).flatMap((c) => (['pbp', 'hype'] as Speaker[]).flatMap((s) => (c[s] ?? []).map((l) => [s, l] as [Speaker, string]))),
  ...INTERRUPTS.map((l) => ['hype', l] as [Speaker, string]),
  ...RESUMES.map((l) => ['pbp', l] as [Speaker, string]),
  ...EXCHANGES.flatMap((x) => x.lines),
];

describe('commentary', () => {
  it('splits lines into phrases, names and numbers', () => {
    expect(parseLine('{P}. For three...')).toEqual([{ name: 'P', v: 'n' }, { text: 'For three...' }]);
    expect(parseLine('{P}! With the hammer!')).toEqual([{ name: 'P', v: 'x' }, { text: 'With the hammer!' }]);
    expect(parseLine('{W} lead it {BY}')).toEqual([{ chunk: '{W} lead it', tok: 'W' }, { num: 'BY' }]);
    expect(parseLine('Board, {T}.')).toEqual([{ chunk: 'Board, {T}.', tok: 'T' }]);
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
        if ('text' in p) need(textKey(s, p.text));
        else if ('chunk' in p) for (const t of TEAMS) need(chunkKey(s, p.chunk, t.id));
        else if ('name' in p) for (const t of TEAMS) for (const pl of t.roster) need(nameKey(s, pl.last, p.v));
        else if (p.num === 'BY') for (let n = 1; n <= MAX_BY; n++) need(byKey(s, n));
        else for (let n = MIN_PTS; n <= MAX_PTS; n++) need(ptsKey(s, n));
      }
    }
    // Lines changed without re-recording: run `npm run commentary`.
    expect(missing.slice(0, 10)).toEqual([]);
  });

  it('keeps names as their own beat, numbers last, and one team per phrase', () => {
    for (const [s, l] of all) {
      // A name is followed by a full stop or an exclamation mark, never run into a phrase.
      expect(/\{(P|A|D)\}(?![.!])/.test(l), l).toBe(false);
      expect(/\{(BY|PTS)\}./.test(l), l).toBe(false);
      for (const p of parseLine(l)) if ('chunk' in p) expect(new Set(p.chunk.match(/\{(T|O|W|AR)\}/g)).size, l).toBe(1);
      // Only Walt knows the players and the score.
      if (s === 'hype') expect(/\{/.test(l), l).toBe(false);
    }
  });

  it('keeps a line with no player name in every category, so a call still works for a name with no recording', () => {
    for (const [cat, c] of Object.entries(LINES)) {
      if (cat === 'pointsUpdate') continue;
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
      const pairs = w.slice(1).map((x, i) => `${w[i]} ${x}`);
      return new Set(pairs).size < pairs.length;
    });
    expect(echoes.length).toBeLessThanOrEqual(4);
  });
});
