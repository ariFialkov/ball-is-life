import { describe, expect, it } from 'vitest';
import indexJson from '../public/commentary/index.json';
import { EXCHANGES, INTERRUPTS, LINES, MAX_BY, MAX_PTS, MIN_PTS, RESUMES, type Speaker } from '../src/commentary/lines.ts';
import { arenaKey, marginKey, nameKey, parseLine, ptsKey, teamKey, textKey } from '../src/commentary/parse.ts';
import { TEAMS } from '../src/data/teams.ts';

const index = indexJson as unknown as { clips: Record<string, unknown> };

const all: [Speaker, string][] = [
  ...Object.values(LINES).flatMap((c) => (Object.entries(c) as [Speaker, string[]][]).flatMap(([s, ls]) => ls.map((l) => [s, l] as [Speaker, string]))),
  ...INTERRUPTS.map((l) => ['hype', l] as [Speaker, string]),
  ...RESUMES.map((l) => ['pbp', l] as [Speaker, string]),
  ...EXCHANGES.flatMap((x) => x.lines),
];

describe('commentary', () => {
  it('splits lines into text and name pieces', () => {
    expect(parseLine('{P}, for three...')).toEqual([{ tok: 'P', v: 'n' }, { text: 'for three...' }]);
    expect(parseLine('Down goes {D}!')).toEqual([{ text: 'Down goes' }, { tok: 'D', v: 'x' }]);
    expect(parseLine('{W} {LEAD}.')).toEqual([{ tok: 'W', v: 'n' }, { tok: 'LEAD', v: 'e' }]);
  });

  it('has a recording for every piece of every line, for every team and player', () => {
    const missing: string[] = [];
    const need = (k: string) => {
      if (!index.clips[k]) missing.push(k);
    };
    for (const [s, line] of all) {
      for (const p of parseLine(line)) {
        if ('text' in p) need(textKey(s, p.text));
        else if (p.tok === 'P' || p.tok === 'A' || p.tok === 'D') for (const t of TEAMS) for (const pl of t.roster) need(nameKey(s, pl.last, p.v));
        else if (p.tok === 'T' || p.tok === 'O' || p.tok === 'W') for (const t of TEAMS) need(teamKey(s, t.id, p.v));
        else if (p.tok === 'AR') for (const t of TEAMS) need(arenaKey(s, t.id, p.v));
        else if (p.tok === 'LEAD' || p.tok === 'TRAIL') for (let n = 1; n <= MAX_BY; n++) need(marginKey(s, p.tok === 'LEAD' ? 'lead' : 'trail', n, p.v));
        else if (p.tok === 'PTS') for (let n = MIN_PTS; n <= MAX_PTS; n++) need(ptsKey(s, n, p.v));
      }
    }
    // Lines changed without re-recording: run `npm run commentary`.
    expect(missing.slice(0, 10)).toEqual([]);
  });

  it('never records a lone little word between two names', () => {
    const bad = all.filter(([, l]) => parseLine(l).some((p, i, ps) => 'text' in p && i > 0 && i < ps.length - 1 && !p.text.includes(' ') && /^(the|a|an|and|to|for|by|of|in|on|lead|led)$/i.test(p.text.replace(/[^a-z]/gi, ''))));
    expect(bad).toEqual([]);
  });

  it('keeps a line with no names in every category, so a call still works for a name with no recording', () => {
    for (const [cat, c] of Object.entries(LINES)) {
      if (['bringUpTrailing', 'scoreCheck', 'pointsUpdate'].includes(cat)) continue;
      for (const [s, ls] of Object.entries(c)) expect(ls!.some((l) => !l.includes('{')), `${cat}/${s}`).toBe(true);
    }
  });
});
