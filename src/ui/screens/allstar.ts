import { App, h, type Screen } from '../../app/app.ts';
import { store } from '../../app/store.ts';
import { TEAMS, teamAccent, type PlayerDef, type TeamDef } from '../../data/teams.ts';
import { teamLogoDataUrl } from '../../data/logos.ts';
import { arrow, fineRound, frame, logoImg, ratingCell, stakePanel, teamTheme, teamVars } from '../common.ts';
import { fx } from '../fx.ts';
import { threePointContest } from '../../contests/three.ts';
import { dunkContest } from '../../contests/dunk.ts';
import { skillsChallenge } from '../../contests/skills.ts';
import type { ContestOptions, ContestResult } from '../../contests/base.ts';
import { fmt } from '../../contests/base.ts';
import { menuMedia, menuScreen } from './menu.ts';
import { audio } from '../../engine/audio.ts';
import { Rng } from '../../core/rng.ts';
import { contestPlacement } from '../../core/script.ts';
import { platform, type Round } from '../../platform/rollerz.ts';
import { contestChance, formatOdds } from '../../platform/lines.ts';
import { placeRound, settleRound } from '../roundflow.ts';
import type { ResultRound } from './results.ts';

type ContestId = 'three' | 'dunk' | 'skills';
type RatingKey = keyof PlayerDef['ratings'];

const CONTESTS: { id: ContestId; name: string; short: string; blurb: string; rules: string; rating: RatingKey; label: string; art: string; also: [RatingKey, string][] }[] = [
  { id: 'three', name: '3-Point Contest', short: '3-POINT', blurb: 'Five racks, a money rack and two deep balls in 70 seconds.', rules: 'TOP 3 TO THE FINAL', rating: 'three', label: '3PT', art: 'three', also: [['mid', 'MID'], ['handle', 'HANDLE'], ['speed', 'SPEED']] },
  { id: 'dunk', name: 'Slam Dunk Contest', short: 'DUNK', blurb: 'Two dunks a round, three tries at each. The top two go to the final.', rules: 'FIVE JUDGES', rating: 'dunk', label: 'DUNK', art: 'allstar', also: [['inside', 'INSIDE'], ['speed', 'SPEED'], ['handle', 'HANDLE']] },
  { id: 'skills', name: 'Skills Challenge', short: 'SKILLS', blurb: 'Dribble the course, hit the passes, finish and knock down the three. The fastest two go to the final.', rules: 'AGAINST THE CLOCK', rating: 'handle', label: 'HANDLE', art: 'skills', also: [['pass', 'PASS'], ['speed', 'SPEED'], ['three', '3PT']] },
];

interface Entrant {
  def: PlayerDef;
  team: TeamDef;
}

/** Who can be taken into a contest: every team's best at it, best first. */
function entrants(key: RatingKey): Entrant[] {
  return TEAMS.map((team) => ({ team, def: team.roster.slice().sort((a, b) => b.ratings[key] - a.ratings[key])[0] })).sort((a, b) => b.def.ratings[key] - a.def.ratings[key]);
}

/**
 * All-Star Saturday: pick a contest, then the league star you take into it. Each entry is one Pick
 * One round and a hit is the title. The field is drawn before the bet and shown, and the line
 * follows how your player's rating stacks up against it.
 */
export function allStarScreen(app: App, start?: ContestId): Screen {
  return start ? playerStep(app, start) : contestStep(app);
}

function contestStep(app: App): Screen {
  app.startReel();
  fx.setPalette();
  const f = frame({ title: 'ALL-STAR SATURDAY', kicker: 'THREE CONTESTS · ONE TITLE EACH', onBack: () => app.show(menuScreen(app)), cls: 'contests' });
  f.setSteps(['CONTEST', 'PLAYER'], 0);
  const tiles = CONTESTS.map((c, i) => {
    const tile = h(
      'button',
      { class: `mode c-${c.id}`, 'data-nav-row': '', ...(i === 0 ? { 'data-nav-default': '' } : {}) },
      h('div', { class: 'mode-media' }, h('img', { src: menuMedia(c.art, 'jpg'), alt: '' })),
      h('div', { class: 'mode-grade' }),
      h('div', { class: 'mode-sheen' }),
      h('div', { class: 'mode-idx' }, `0${i + 1}`),
      h('div', { class: 'mode-body' }, h('div', { class: 'mode-sub' }, c.rules), h('div', { class: 'mode-name' }, c.name), h('div', { class: 'mode-desc' }, c.blurb), h('div', { class: 'mode-go' }, h('span', {}, 'PICK YOUR PLAYER'), h('b', {}, arrow()))),
    );
    tile.addEventListener('pointerenter', (e) => {
      if ((e as PointerEvent).pointerType !== 'touch') setActive(i);
    });
    tile.onclick = () => {
      audio.click();
      fx.burstAt(tile);
      app.show(playerStep(app, c.id));
    };
    return tile;
  });
  let active = -1;
  const setActive = (i: number) => {
    if (i === active) return;
    active = i;
    tiles.forEach((t, k) => t.classList.toggle('active', k === i));
  };
  setActive(0);
  f.body.append(h('div', { class: 'modes' }, ...tiles));
  f.foot.append(h('div', { class: 'fine-print' }, 'You go first in every round, then three league stars. Win the title and it pays your stake at the odds shown; any other finish pays nothing.'));
  return {
    el: f.el,
    keepReel: true,
    update() {
      const focused = tiles.findIndex((t) => t.classList.contains('nav-focus'));
      if (focused >= 0) setActive(focused);
    },
  };
}

function playerStep(app: App, contest: ContestId): Screen {
  const info = CONTESTS.find((c) => c.id === contest)!;
  const key = info.rating;
  const f = frame({ title: info.name.toUpperCase(), kicker: 'ALL-STAR SATURDAY', onBack: () => app.show(contestStep(app)), split: true, cls: 'pick players' });
  f.setSteps(['CONTEST', 'PLAYER'], 1);
  const list = entrants(key);
  let me: Entrant = list.find((e) => e.team.id === store.data.favTeam) ?? list[0];
  const fieldSeed = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const fieldFor = (e: Entrant) => pickBots(contest, e.team, `bots:${contest}:${fieldSeed}`);
  const lineOf = (e: Entrant) => platform.lineFor(contestChance(e.def.ratings[key], fieldFor(e).map((b) => b.def.ratings[key])));
  const stake = stakePanel({ label: 'ENTRY STAKE', line: lineOf(me), onChange: () => refresh() });
  const enter = h('button', { class: 'btn primary', 'data-nav-advance': '' }, h('span', {}, 'ENTER THE CONTEST'));
  const grid = h('div', { class: 'grid player-grid' });
  const stage = h('div', { class: 'team-banner' });
  let priced = '';
  const refresh = () => {
    const k = `${me.def.id}:${platform.state}:${platform.balance}`;
    if (k !== priced) {
      priced = k;
      stake.setLine(lineOf(me));
      renderCards();
    }
    (enter as HTMLButtonElement).disabled = !platform.canPlay(stake.stake, lineOf(me));
  };
  const renderCards = () => {
    grid.innerHTML = '';
    for (const e of list) {
      const l = lineOf(e);
      const card = h(
        'div',
        { class: `player-card${e === me ? ' selected' : ''}`, style: teamVars(e.team), 'data-nav': '', 'data-nav-pick': '', title: `${e.def.name} · ${e.team.city} ${e.team.name}` },
        h('div', { class: 'pc-num' }, String(e.def.number)),
        logoImg(e.team, 40),
        h('div', { class: 'pc-rate' }, h('b', {}, String(e.def.ratings[key])), h('span', {}, info.label)),
        h('div', { class: 'pc-name' }, h('span', {}, e.def.first), h('b', {}, e.def.last)),
        h('div', { class: 'pc-odds' }, l ? formatOdds(l.odds) : e.team.abbr),
      );
      card.onclick = () => {
        audio.click();
        me = e;
        fx.burstAt(card, [teamAccent(e.team), '#ffffff']);
        show();
        priced = '';
        refresh();
      };
      grid.append(card);
    }
  };
  const show = () => {
    app.showPlayer(me.def, me.team);
    teamTheme(f.el, me.team);
    stage.setAttribute('style', teamVars(me.team));
    stage.innerHTML = '';
    const stats = h('div', { class: 'tb-row' }, ratingCell(info.label, me.def.ratings[key]), ...info.also.map(([k, label]) => ratingCell(label, me.def.ratings[k])), ratingCell('OVR', me.def.ratings.ovr));
    const field = h('div', { class: 'field' }, h('div', { class: 'field-h' }, 'THE FIELD'));
    for (const b of fieldFor(me)) field.append(h('div', { class: 'field-row', style: teamVars(b.team) }, logoImg(b.team, 24), h('span', {}, b.def.name), h('i', {}, b.team.abbr), h('b', {}, String(b.def.ratings[key]))));
    stage.append(
      h(
        'div',
        { class: 'tb-top' },
        h('div', { class: 'tb-num' }, String(me.def.number)),
        h('div', { class: 'tb-id' }, h('div', { class: 'tb-city' }, me.def.first), h('div', { class: 'tb-name' }, me.def.last), h('div', { class: 'tb-meta' }, `${me.team.city} ${me.team.name} · ${me.def.pos} · ${me.def.height.toFixed(2)} M`)),
        h('img', { src: teamLogoDataUrl(me.team, 192), alt: '' }),
      ),
      h('div', { class: 'tb-stats' }, stats, field),
    );
  };
  enter.onclick = async () => {
    const e = me;
    const bots = fieldFor(e);
    const round = await placeRound(enter, { mode: 'allstar', label: `All-Star · ${info.name} · ${e.def.name}`, stake: stake.stake, line: lineOf(e), context: { contest, player: e.def.id } });
    if (round) runContest(app, round, contest, e, bots);
  };
  f.body.append(h('div', { class: 'pick-prompt' }, h('b', {}, 'CHOOSE YOUR PLAYER'), h('span', {}, `Every team sends its best. A stronger ${info.label.toLowerCase()} rating is likelier to win and pays less; the field is on the right.`)), grid, h('div', { class: 'panel gold bet-box' }, stake.el));
  f.stage.append(stage);
  f.foot.append(enter);
  show();
  renderCards();
  refresh();
  return { el: f.el, update: refresh };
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

function runContest(app: App, round: Round, contest: ContestId, me: Entrant, bots: Entrant[]) {
  const info = CONTESTS.find((c) => c.id === contest)!;
  const strip = `${info.name.toUpperCase()} · STAKE ${platform.format(round.stake)} @ ${formatOdds(round.odds)} · TITLE PAYS ${platform.format(round.prize)}`;
  // The standings are steered to the platform's result: the title on a hit.
  const placement = contestPlacement(round.hit, round.id, bots.length);
  const onFinish = async (r: ContestResult) => {
    const mine = r.rows.find((x) => x.id === -1);
    const score = mine ? (mine.final ?? mine.r1) : 0;
    const settled = await settleRound(round, r.place === 1, Number.isFinite(score) ? score : 0);
    app.show(contestResults(app, { r, info: info.name.toUpperCase(), round: settled, contest }));
  };
  const opts: ContestOptions = {
    team: me.team,
    player: { ...me.def },
    userName: me.def.name,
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

export function contestResults(app: App, o: { r: ContestResult; info: string; round: ResultRound; contest?: 'three' | 'dunk' | 'skills' }): Screen {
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
  const back = h('button', { class: 'btn primary', 'data-nav-default': '' }, h('span', {}, 'GO AGAIN'));
  back.onclick = () => app.show(allStarScreen(app, o.contest));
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
