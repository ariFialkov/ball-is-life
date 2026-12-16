// Lists every clip the booth needs (JSON on stdout) for generate.py.
// Run with: node --experimental-strip-types tools/commentary/export.ts
import { LINES, INTERRUPTS, RESUMES, EXCHANGES, numberWords, MAX_BY, MIN_PTS, MAX_PTS, type Speaker } from '../../src/commentary/lines.ts';
import { parseLine, textKey, nameKey, teamKey, arenaKey, marginKey, ptsKey, spoken, type Var, type Tok } from '../../src/commentary/parse.ts';
import { TEAMS } from '../../src/data/teams.ts';

const clips = new Map<string, { key: string; speaker: Speaker; text: string; group: string }>();
const add = (key: string, speaker: Speaker, text: string, group: string) => {
  if (!clips.has(key)) clips.set(key, { key, speaker, text, group });
};
const used = new Set<string>(); // speaker|tok|var
const take = (s: Speaker, line: string) => {
  for (const p of parseLine(line)) {
    if ('text' in p) add(textKey(s, p.text), s, p.text, s);
    else used.add(`${s}|${p.tok}|${p.v}`);
  }
};
for (const cat of Object.values(LINES)) for (const [s, ls] of Object.entries(cat) as [Speaker, string[]][]) for (const l of ls) take(s, l);
for (const l of INTERRUPTS) take('hype', l);
for (const l of RESUMES) take('pbp', l);
for (const ex of EXCHANGES) for (const [s, l] of ex.lines) take(s, l);

for (const u of used) {
  const [s, tok, v] = u.split('|') as [Speaker, Tok, Var];
  if (tok === 'P' || tok === 'A' || tok === 'D') {
    for (const t of TEAMS) for (const p of t.roster) add(nameKey(s, p.last, v), s, spoken(p.last, v), `team-${t.id}`);
  } else if (tok === 'T' || tok === 'O' || tok === 'W') {
    for (const t of TEAMS) add(teamKey(s, t.id, v), s, spoken(`the ${t.name}`, v), `team-${t.id}`);
  } else if (tok === 'AR') {
    for (const t of TEAMS) add(arenaKey(s, t.id, v), s, spoken(t.arena.name, v), `team-${t.id}`);
  } else if (tok === 'LEAD' || tok === 'TRAIL') {
    const kind = tok === 'LEAD' ? 'lead' : 'trail';
    for (let n = 1; n <= MAX_BY; n++) add(marginKey(s, kind, n, v), s, spoken(`${kind} by ${numberWords(n)}`, v), s);
  } else if (tok === 'PTS') {
    for (let n = MIN_PTS; n <= MAX_PTS; n++) add(ptsKey(s, n, v), s, spoken(`${numberWords(n)} points`, v), s);
  }
}
process.stdout.write(JSON.stringify([...clips.values()], null, 0));
