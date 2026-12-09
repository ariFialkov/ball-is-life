import { App, h, type Screen } from '../../app/app.ts';
import { store } from '../../app/store.ts';
import { TEAMS, teamById, makeCareerPlayer, type PlayerDef, type TeamDef } from '../../data/teams.ts';
import { ART, fineRound, frame, logoImg, stakePanel } from '../common.ts';
import { threePointContest } from '../../contests/three.ts';
import { dunkContest } from '../../contests/dunk.ts';
import { skillsChallenge } from '../../contests/skills.ts';
import type { ContestOptions, ContestResult } from '../../contests/base.ts';
import { fmt } from '../../contests/base.ts';
import { menuScreen } from './menu.ts';
import { audio } from '../../engine/audio.ts';
import { Rng } from '../../core/rng.ts';
import { contestPlacement } from '../../core/script.ts';
import { platform, type Round } from '../../platform/rollerz.ts';
import { contestChance, formatOdds } from '../../platform/lines.ts';
import { placeRound, settleRound } from '../roundflow.ts';
import type { ResultRound } from './results.ts';

type ContestId = 'three' | 'dunk' | 'skills';

const CONTESTS: { id: ContestId; name: string; blurb: string; rating: keyof PlayerDef['ratings'] }[] = [
  { id: 'three', name: '3-POINT CONTEST', blurb: '70 seconds · 5 racks + your money rack · 2 deep balls · 40 max · top 3 to the final', rating: 'three' },
  { id: 'dunk', name: 'SLAM DUNK CONTEST', blurb: '2 dunks a round · 3 attempts each · 5 judges, 6-10 · top 2 to the final', rating: 'dunk' },
  { id: 'skills', name: 'SKILLS CHALLENGE', blurb: '2 halves: chairs · chest pass · layup · three, then cones · bounce pass · dunk · logo 3 · fastest 2 to the final', rating: 'handle' },
];

/** The player as they enter a contest: their MyCareer name if they have one, otherwise YOU. */
function contestant(contest: ContestId) {
  const first = store.data.playerFirst || (store.data.playerName ? store.data.playerName.split(' ')[0] : '');
  const last = store.data.playerLast || (store.data.playerName ? store.data.playerName.split(' ').slice(1).join(' ') : '') || 'You';
  const player = makeCareerPlayer(first, last, contest === 'dunk' ? 'SF' : contest === 'three' ? 'SG' : 'PG');
  player.number = 7;
  return { player, name: `${first} ${last}`.trim() };
}

/**
 * Each contest entry is one Pick One round: a hit is the title. The field is drawn before the bet
 * and shown, and the line follows how the player's rating stacks up against it.
 */
export function allStarScreen(app: App): Screen {
  app.startReel();
  const f = frame({ title: 'ALL-STAR SATURDAY', kicker: `REPRESENTING THE ${teamById(store.data.favTeam).name.toUpperCase()} · CHANGE TEAM IN QUICK GAME`, onBack: () => app.show(menuScreen(app)), split: true });
  let contest: ContestId = 'three';
  const team = teamById(store.data.favTeam);
  const fieldSeed = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const fieldFor = (c: ContestId) => pickBots(c, team, `bots:${c}:${fieldSeed}`);
  const lineFor = () => {
    const key = CONTESTS.find((c) => c.id === contest)!.rating;
    return platform.lineFor(contestChance(contestant(contest).player.ratings[key], fieldFor(contest).map((b) => b.def.ratings[key])));
  };
  const stake = stakePanel({ label: 'ENTRY STAKE', line: lineFor(), onChange: () => refresh() });
  const cards = h('div', { class: 'contest-cards' });
  const field = h('div', { class: 'row' });
  const enter = h('button', { class: 'btn primary', 'data-nav-advance': '' }, 'ENTER CONTEST');
  let priced = '';
  const refresh = () => {
    const key = `${contest}:${platform.state}:${platform.balance}`;
    if (key !== priced) {
      priced = key;
      stake.setLine(lineFor());
    }
    (enter as HTMLButtonElement).disabled = !platform.canPlay(stake.stake, lineFor());
  };
  const render = () => {
    cards.innerHTML = '';
    for (const c of CONTESTS) {
      const art = h('div', { class: 'cc-art' });
      art.innerHTML = c.id === 'dunk' ? ART.star : c.id === 'three' ? `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#ff7a1a" stroke="#fff" stroke-width="4"/><path d="M10 50h80M50 10v80M22 22c16 14 16 42 0 56M78 22c-16 14-16 42 0 56" stroke="#2a1000" stroke-width="4" fill="none"/></svg>` : ART.trophy;
      const card = h('div', { class: `team-card wide${c.id === contest ? ' selected' : ''}`, style: `--c:${c.id === 'three' ? '#ff7a1a' : c.id === 'dunk' ? '#1446ff' : '#00a86b'}` }, art, h('div', { class: 'name' }, c.name), h('div', { class: 'city' }, c.blurb));
      card.onclick = () => {
        audio.click();
        contest = c.id;
        render();
      };
      cards.append(card);
    }
    const key = CONTESTS.find((c) => c.id === contest)!.rating;
    field.innerHTML = '';
    field.append(h('div', { class: 'chip gold' }, `YOU ${contestant(contest).player.ratings[key]}`));
    for (const b of fieldFor(contest)) field.append(h('div', { class: 'chip' }, `${b.def.name.split(' ').slice(-1)[0]} (${b.team.abbr}) ${b.def.ratings[key]}`));
    refresh();
  };
  enter.onclick = async () => {
    const c = contest;
    const info = CONTESTS.find((x) => x.id === c)!;
    const round = await placeRound(enter, { mode: 'allstar', label: `All-Star · ${info.name}`, stake: stake.stake, line: lineFor(), context: { contest: c } });
    if (round) runContest(app, round, c, team, fieldFor(c));
  };
  f.body.append(
    cards,
    h('div', { class: 'panel gold' }, h('h3', {}, 'THE FIELD · WIN THE TITLE TO CASH'), field, h('div', { class: 'muted', style: 'font-size:var(--fs-s);margin:6px 0' }, 'You go first in every round, then three league stars. The title pays your stake at the odds below; any other finish pays nothing.'), stake.el),
  );
  f.foot.append(enter);
  render();
  return { el: f.el, keepReel: true, update: refresh };
}

function pickBots(contest: ContestId, exclude: TeamDef, seed: string): { def: PlayerDef; team: TeamDef }[] {
  const rng = new Rng(seed);
  const key = CONTESTS.find((c) => c.id === contest)!.rating;
  const pool: { def: PlayerDef; team: TeamDef }[] = [];
  for (const t of TEAMS) {
    if (t === exclude) continue;
    const best = t.roster.slice().sort((a, b) => b.ratings[key] - a.ratings[key])[0];
    pool.push({ def: best, team: t });
  }
  return rng.shuffle(pool.sort((a, b) => b.def.ratings[key] - a.def.ratings[key]).slice(0, 6)).slice(0, 3);
}

function runContest(app: App, round: Round, contest: ContestId, team: TeamDef, bots: { def: PlayerDef; team: TeamDef }[]) {
  const { player, name } = contestant(contest);
  const info = CONTESTS.find((c) => c.id === contest)!;
  const strip = `${info.name} · STAKE ${platform.format(round.stake)} @ ${formatOdds(round.odds)} · TITLE PAYS ${platform.format(round.prize)}`;
  // The standings are steered to the platform's result: the title on a hit.
  const placement = contestPlacement(round.hit, round.id, bots.length);
  const onFinish = async (r: ContestResult) => {
    const me = r.rows.find((x) => x.id === -1);
    const score = me ? (me.final ?? me.r1) : 0;
    const settled = await settleRound(round, r.place === 1, Number.isFinite(score) ? score : 0);
    app.show(contestResults(app, { r, info: info.name, round: settled }));
  };
  const opts: ContestOptions = {
    team,
    player,
    userName: name,
    bots,
    place: placement.place,
    botsAbove: placement.botsAbove,
    strip,
    seed: `contest:${round.id}`,
    onFinish: (r) => void onFinish(r),
  };
  if (contest === 'three') app.show(threePointContest(app, opts));
  else if (contest === 'dunk') app.show(dunkContest(app, opts));
  else app.show(skillsChallenge(app, opts));
}

function ordinal(n: number) {
  return `${n}${['ST', 'ND', 'RD', 'TH'][Math.min(3, n - 1)]}`;
}

export function contestResults(app: App, o: { r: ContestResult; info: string; round: ResultRound }): Screen {
  app.startReel();
  const el = h('div', { class: 'screen center fade-in' });
  const r = o.r;
  const table = h('table', { class: 'table' }, h('tr', {}, h('th', {}, 'PLACE'), h('th', {}, 'COMPETITOR'), h('th', {}, 'ROUND 1'), h('th', {}, 'FINAL')));
  r.rows.forEach((row, i) => {
    const cell = h('td', { style: 'text-align:left' });
    cell.append(logoImg(row.team, 22), ` ${row.name} (${row.team.abbr})`);
    table.append(h('tr', { class: row.id === -1 ? 'you' : '' }, h('td', {}, `${i + 1}`), cell, h('td', {}, fmt(row.r1, r.unit)), h('td', {}, row.final === null ? '—' : fmt(row.final, r.unit))));
  });
  const won = (o.round.paid ?? 0) > 0;
  const back = h('button', { class: 'btn primary', 'data-nav-default': '' }, 'ALL-STAR SATURDAY');
  back.onclick = () => app.show(allStarScreen(app));
  const menu = h('button', { class: 'btn' }, 'MAIN MENU');
  menu.onclick = () => app.show(menuScreen(app));
  const card = h(
    'div',
    { class: 'final-card' },
    h('div', { class: 'final-banner' }, h('div', { class: 'kicker' }, o.info), h('div', { class: 'title huge' }, r.place === 1 ? 'CHAMPION' : `${ordinal(r.place)} PLACE`)),
    h('div', { class: 'final-strip' }, h('div', { class: `payout ${won ? 'win' : 'lose'}` }, o.round.paid == null ? 'SETTLING…' : won ? `+${platform.format(o.round.paid)}` : 'NO RETURN'), h('div', { class: 'chip' }, `STAKE ${platform.format(o.round.stake)} · ${formatOdds(o.round.odds)}${r.tiebreak ? ' · TIEBREAKER' : ''}`)),
    h('div', { class: 'panel volt fill' }, h('h3', {}, 'FINAL STANDINGS'), table),
    h('div', { class: 'frame-foot' }, fineRound(o.round.id), menu, back),
  );
  el.append(card);
  if (won) audio.cash();
  return { el, keepReel: true };
}
