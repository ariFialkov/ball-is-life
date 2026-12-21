import { App, h, type Screen } from '../../app/app.ts';
import { store, type PlayoffSave, type RoundRecord } from '../../app/store.ts';
import { TEAMS, teamAccent, teamById, type TeamDef } from '../../data/teams.ts';
import { Rng } from '../../core/rng.ts';
import { scriptForResult } from '../../core/script.ts';
import { arrow, frame, logoImg, stakePanel, teamTheme, teamVars, versus } from '../common.ts';
import { lineup, onKeys, ratingDuel, shoulderSteps, sidePicker, stepTeam, teamPop, type SidePicker } from '../matchup.ts';
import { fx, stopwatch } from '../fx.ts';
import { gameScreen } from './game.ts';
import { resultsScreen, type ResultRound } from './results.ts';
import { menuScreen } from './menu.ts';
import { audio } from '../../engine/audio.ts';
import { crowdCheer, preloadCrowdNoise } from '../../engine/crowdNoise.ts';
import { platform, type Round } from '../../platform/rollerz.ts';
import { matchupChance } from '../../platform/lines.ts';
import { liveWin, placeRound, roundStrip, settleRound } from '../roundflow.ts';

export const PLAYOFF_ROUND_NAMES = ['Quarter-Final', 'Semi-Final', 'Final'];

/** Standard 8-team seeding: 1v8, 4v5, 3v6, 2v7 so 1 and 2 can only meet in the final. */
const PAIRS = [
  [0, 7],
  [3, 4],
  [2, 5],
  [1, 6],
];

export function playoffsScreen(app: App): Screen {
  const save = store.data.playoffs;
  if (save && !save.finished) return bracketScreen(app, save);
  return setupScreen(app);
}

/**
 * Every playoff game is its own Pick One round: stake it, win it to go through. A loss ends the
 * run. A game settled after a reload is applied to the bracket here.
 */
platform.onRecovered('playoffs', (rec: RoundRecord) => {
  const save = store.data.playoffs;
  const c = rec.context as { run?: string; round?: number; mine?: string; opp?: string } | undefined;
  if (!save || !c || c.run !== save.id || save.finished || c.round !== save.roundsWon || !c.mine || !c.opp) return;
  const margin = scriptForResult(rec.hit, 0, rec.roundId).margin;
  const base = 20 + new Rng(`po-score:${rec.roundId}`).int(0, 10);
  applyResult(save, c.round, teamById(c.mine), teamById(c.opp), rec.hit, rec.hit ? [base + margin, base] : [base, base + margin], rec);
});

function applyResult(save: PlayoffSave, round: number, mine: TeamDef, opp: TeamDef, won: boolean, score: [number, number], rec: { stake: number; paid?: number | null }) {
  save.results.push({ round, home: mine.id, away: opp.id, winner: won ? mine.id : opp.id, score });
  save.staked += rec.stake;
  save.paid += rec.paid ?? 0;
  if (won) save.roundsWon = round + 1;
  if (!won || save.roundsWon >= 3) save.finished = true;
  store.save();
}

function setupScreen(app: App): Screen {
  const f = frame({ title: 'PLAYOFFS', kicker: '8 TEAMS · SINGLE ELIMINATION', onBack: () => app.show(menuScreen(app)), cls: 'matchup solo' });
  // The screen reads the keys itself: left and right change the team.
  f.el.setAttribute('data-nav-skip', '');
  let mine: TeamDef = teamById(store.data.favTeam);
  const start = h('button', { class: 'btn primary' }, h('span', {}, 'DRAW THE BRACKET'), arrow());
  const mid = h('div', { class: 'mu-mid' });
  const side: SidePicker = sidePicker({ side: 'a', tag: 'YOUR TEAM', onStep: (d) => change(stepTeam(mine, d, null), d), onPick: (t) => change(t, 0) });
  const sync = (dir: number) => {
    app.showMatchup(mine, null);
    teamTheme(f.el, mine);
    for (const v of ['--a2', '--b2']) f.el.style.setProperty(v, teamAccent(mine));
    side.set(mine, dir);
    mid.innerHTML = '';
    mid.append(
      h('div', { class: 'mu-title' }, h('span', {}, 'YOUR STARTING FIVE')),
      lineup(mine, null),
      ratingDuel(mine, null),
      h('div', { class: 'mu-venue' }, `${mine.arena.name} · ${mine.city}`),
      h('div', { class: 'fine-print mu-rules' }, 'Three games to the title. Every game is its own bet, staked before tip-off: win and move on, lose and you are out.'),
    );
  };
  const change = (t: TeamDef, dir: number) => {
    if (t === mine) return;
    mine = t;
    store.data.favTeam = t.id;
    store.save();
    sync(dir);
    teamPop(side.el.querySelector('.mu-plate')!, t);
  };
  start.onclick = () => {
    audio.click();
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const rng = new Rng(`bracket:${id}`);
    const others = rng.shuffle(TEAMS.filter((t) => t !== mine)).slice(0, 7);
    const field = [mine, ...others].sort((a, b) => b.ovr - a.ovr);
    const save: PlayoffSave = { id, teamId: mine.id, bracket: field.map((t) => t.id), results: [], roundsWon: 0, finished: false, staked: 0, paid: 0 };
    store.data.playoffs = save;
    store.save();
    app.show(drawScreen(app, save));
  };
  f.setSteps(['YOUR TEAM', 'THE DRAW', 'THE BRACKET'], 0);
  const hint = h('div', { class: 'mu-hint' }, 'ARROWS OR SWIPE TO CHANGE TEAM');
  f.body.append(h('div', { class: 'mu-body' }, side.el, mid));
  f.foot.append(hint, start);
  sync(0);
  const shoulders = shoulderSteps();
  /** The key that opened this screen is still down in that frame: it is not for us. */
  let fresh = true;
  return {
    el: f.el,
    update() {
      const keys = onKeys(app.input);
      side.focus(keys);
      const sh = shoulders();
      const stale = fresh;
      fresh = false;
      if (stale || document.querySelector('.dialog, .platform-gate')) return;
      if (sh.a || sh.b) change(stepTeam(mine, sh.a || sh.b, null), sh.a || sh.b);
      const n = app.input.state.nav;
      if (!(n.left || n.right || n.up || n.down || n.confirm || n.back) || !keys) return;
      app.input.consumeAll();
      const d = n.right ? 1 : n.left ? -1 : 0;
      if (d) change(stepTeam(mine, d, null), d);
      else if (n.confirm) start.click();
      else if (n.back) app.show(menuScreen(app));
    },
  };
}

/** Simulated result between two bot teams. */
function simGame(rng: Rng, a: TeamDef, b: TeamDef): { winner: TeamDef; score: [number, number] } {
  const pA = 1 / (1 + Math.exp(-(a.ovr - b.ovr) / 6));
  const aWins = rng.chance(pA);
  const base = rng.int(88, 118);
  const margin = rng.int(2, 18);
  return aWins ? { winner: a, score: [base + margin, base] } : { winner: b, score: [base, base + margin] };
}

function roundTeams(save: PlayoffSave, round: number): [string, string][] {
  const ids = save.bracket;
  if (round === 0) return PAIRS.map(([i, j]) => [ids[i], ids[j]]);
  const prev = roundTeams(save, round - 1);
  const winners = prev.map(([a, b]) => save.results.find((r) => r.round === round - 1 && ((r.home === a && r.away === b) || (r.home === b && r.away === a)))?.winner ?? null);
  const out: [string, string][] = [];
  for (let i = 0; i < winners.length; i += 2) out.push([winners[i] ?? '?', winners[i + 1] ?? '?']);
  return out;
}

/** Ensure all bot-vs-bot games in a round are resolved. */
function resolveBotGames(save: PlayoffSave, round: number) {
  const rng = new Rng(`sim:${save.id}:${round}`);
  for (const [a, b] of roundTeams(save, round)) {
    if (a === '?' || b === '?') continue;
    if (a === save.teamId || b === save.teamId) continue;
    if (save.results.some((r) => r.round === round && r.home === a && r.away === b)) continue;
    const g = simGame(rng, teamById(a), teamById(b));
    save.results.push({ round, home: a, away: b, winner: g.winner.id, score: g.score });
  }
}

/**
 * The bracket as a picture: quarter-finals, semi-finals, the final and the champion, joined by
 * lines. `hidden` holds back quarter-final seeds that the draw has not shown yet.
 */
function bracketView(save: PlayoffSave, hidden: Set<string> = new Set()): { el: HTMLElement; seedEl: (id: string) => HTMLElement | null } {
  const el = h('div', { class: 'bracket' });
  const bySeed = new Map<string, HTMLElement>();
  const row = (id: string, r: number, res: PlayoffSave['results'][number] | undefined) => {
    const t = id === '?' ? null : teamById(id);
    const seed = t ? save.bracket.indexOf(id) + 1 : 0;
    const cls = ['br-team'];
    if (!t) cls.push('tbd');
    if (res) cls.push(res.winner === id ? 'won' : 'lost');
    if (id === save.teamId) cls.push('you');
    if (r === 0 && hidden.has(id)) cls.push('wait');
    const line = h('div', { class: cls.join(' '), ...(t ? { style: teamVars(t) } : {}) });
    if (t) line.append(h('b', { class: 'br-seed' }, String(seed)), logoImg(t, 28), h('span', { class: 'br-name' }, h('em', {}, t.name), h('abbr', {}, t.abbr)), h('span', { class: 'br-score' }, res ? String(res.home === id ? res.score[0] : res.score[1]) : ''));
    else line.append(h('b', { class: 'br-seed' }, ''), h('span', { class: 'br-name' }, 'TO BE DECIDED'));
    if (t && r === 0) bySeed.set(id, line);
    return line;
  };
  for (let r = 0; r < 3; r++) {
    const col = h('div', { class: `br-col r${r}` }, h('h4', {}, `${PLAYOFF_ROUND_NAMES[r]}${r < 2 ? 's' : ''}`));
    const games = roundTeams(save, r).map(([a, b]) => {
      const res = save.results.find((x) => x.round === r && ((x.home === a && x.away === b) || (x.home === b && x.away === a)));
      return h('div', { class: `br-mu${a === save.teamId || b === save.teamId ? ' yours' : ''}` }, row(a, r, res), row(b, r, res));
    });
    const list = h('div', { class: 'br-games' });
    if (r < 2) for (let i = 0; i < games.length; i += 2) list.append(h('div', { class: 'br-pair' }, games[i], games[i + 1]));
    else list.append(...games);
    col.append(list);
    el.append(col);
  }
  const final = save.results.find((x) => x.round === 2);
  const champ = final ? teamById(final.winner) : null;
  const cup = h('div', { class: `br-cup${champ ? ' won' : ''}`, ...(champ ? { style: teamVars(champ) } : {}) });
  cup.innerHTML = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M18 8h28v14c0 9-6 16-14 16S18 31 18 22z" fill="currentColor"/><path d="M18 12H8c0 10 5 15 12 16M46 12h10c0 10-5 15-12 16" fill="none" stroke="currentColor" stroke-width="4"/><path d="M28 38h8v8h8l3 10H17l3-10h8z" fill="currentColor"/></svg>';
  cup.append(h('span', {}, champ ? champ.name : 'CHAMPION'));
  el.append(h('div', { class: 'br-col r3' }, h('h4', {}, 'Champion'), h('div', { class: 'br-games' }, cup)));
  return { el, seedEl: (id) => bySeed.get(id) ?? null };
}

/**
 * The draw: the eight teams come out one at a time, lowest seed first, and take their line in the
 * bracket. Nothing is decided here that the bracket screen would not show; it is the reveal.
 */
function drawScreen(app: App, save: PlayoffSave): Screen {
  app.startReel();
  const f = frame({ title: 'THE DRAW', kicker: 'PLAYOFFS · 8 TEAMS · SINGLE ELIMINATION', onBack: null, cls: 'draw' });
  const mine = teamById(save.teamId);
  teamTheme(f.el, mine);
  f.setSteps(['YOUR TEAM', 'THE DRAW', 'THE BRACKET'], 1);
  const order = [...save.bracket].reverse();
  const hidden = new Set(save.bracket);
  const view = bracketView(save, hidden);
  const card = h('div', { class: 'draw-card' });
  const go = h('button', { class: 'btn primary', 'data-nav-default': '' }, h('span', {}, 'SKIP'));
  let shown = 0;
  let t = -0.7;
  const tick = stopwatch();
  let done = false;
  const reveal = (id: string) => {
    const team = teamById(id);
    const seed = save.bracket.indexOf(id) + 1;
    hidden.delete(id);
    const line = view.seedEl(id);
    line?.classList.remove('wait');
    line?.classList.add('pop');
    card.innerHTML = '';
    card.append(
      h('div', { class: `draw-team${id === save.teamId ? ' you' : ''}`, style: teamVars(team) }, h('div', { class: 'draw-seed' }, h('span', {}, 'SEED'), h('b', {}, String(seed))), logoImg(team, 160), h('div', { class: 'draw-id' }, h('div', { class: 'draw-city' }, team.city), h('div', { class: 'draw-name' }, team.name), h('div', { class: 'draw-ovr' }, `${team.ovr} OVR${id === save.teamId ? ' · YOUR TEAM' : ''}`))),
    );
    audio.click();
    if (line) fx.burstAt(line, [teamAccent(team), '#ffffff'], id === save.teamId ? 40 : 14);
  };
  if (store.data.settings.crowd) preloadCrowdNoise();
  const finish = () => {
    if (done) return;
    done = true;
    for (const id of order.slice(shown)) reveal(id);
    shown = order.length;
    const pair = roundTeams(save, 0).find(([a, b]) => a === save.teamId || b === save.teamId)!;
    const opp = teamById(pair[0] === save.teamId ? pair[1] : pair[0]);
    card.innerHTML = '';
    card.append(h('div', { class: 'draw-yours' }, h('div', { class: 'kicker' }, `YOUR QUARTER-FINAL · SEED ${save.bracket.indexOf(mine.id) + 1} v SEED ${save.bracket.indexOf(opp.id) + 1}`), versus(mine, opp)));
    f.el.classList.add('drawn');
    go.innerHTML = '';
    go.append(h('span', {}, 'TO THE BRACKET'), arrow());
    fx.confetti([teamAccent(mine), '#ffffff', mine.colors.secondary], 90);
    if (store.data.settings.crowd) crowdCheer(0.6);
  };
  go.onclick = () => {
    audio.click();
    if (!done) finish();
    else app.show(bracketScreen(app, save));
  };
  f.body.append(h('div', { class: 'draw-layout' }, view.el, card));
  f.foot.append(go);
  card.append(h('div', { class: 'draw-wait' }, h('b', {}, 'THE DRAW'), h('span', {}, 'Eight teams. Three rounds. One champion.')));
  return {
    el: f.el,
    keepReel: true,
    update() {
      if (done) return;
      t += tick();
      // Your own team gets a longer look.
      const gap = shown > 0 && order[shown - 1] === save.teamId ? 1.5 : 0.75;
      if (t >= gap) {
        t = 0;
        if (shown < order.length) reveal(order[shown++]);
        else finish();
      }
    },
  };
}

function bracketScreen(app: App, save: PlayoffSave): Screen {
  app.startReel();
  const f = frame({ title: 'THE BRACKET', kicker: 'PLAYOFFS', onBack: () => app.show(menuScreen(app)), cls: 'bracket-screen' });
  const mine = teamById(save.teamId);
  teamTheme(f.el, mine);
  const round = save.roundsWon;
  resolveBotGames(save, round);
  store.save();
  const myPair = roundTeams(save, round).find(([a, b]) => a === save.teamId || b === save.teamId);
  const oppId = myPair ? (myPair[0] === save.teamId ? myPair[1] : myPair[0]) : null;
  const opp = oppId && oppId !== '?' ? teamById(oppId) : null;
  const view = bracketView(save);

  const actions = f.foot;
  const lineFor = () => (opp ? platform.lineFor(matchupChance(mine.ovr, opp.ovr)) : null);
  const stake = stakePanel({ label: opp ? `${mine.name} TO WIN` : 'TO WIN', line: lineFor(), onChange: () => refresh() });
  const play = h('button', { class: 'btn primary' }, h('span', {}, opp ? `PLAY THE ${PLAYOFF_ROUND_NAMES[round].toUpperCase()}` : 'WAITING'));
  const leave = h('button', { class: 'btn' }, 'LEAVE THE RUN');
  leave.onclick = () => {
    if (!confirm('Leave this playoff run? Nothing is staked between games, so nothing is lost.')) return;
    audio.click();
    save.finished = true;
    store.save();
    app.show(playoffsScreen(app));
  };
  let priced = '';
  const refresh = () => {
    const key = `${platform.state}:${platform.balance}`;
    if (key !== priced) {
      priced = key;
      stake.setLine(lineFor());
    }
    (play as HTMLButtonElement).disabled = !opp || !platform.canPlay(stake.stake, lineFor());
  };
  play.onclick = async () => {
    if (!opp) return;
    const r = await placeRound(play, {
      mode: 'playoffs',
      label: `Playoffs ${PLAYOFF_ROUND_NAMES[round]} · ${mine.abbr} vs ${opp.abbr}`,
      stake: stake.stake,
      line: lineFor(),
      context: { run: save.id, round, mine: mine.id, opp: opp.id },
    });
    if (r) playRound(app, save, mine, opp, round, r);
  };
  actions.append(leave, play);
  const run = h(
    'div',
    { class: 'run-strip' },
    h('div', {}, h('span', {}, 'YOUR RUN'), h('b', {}, `${mine.name} · SEED ${save.bracket.indexOf(save.teamId) + 1}`)),
    h('div', {}, h('span', {}, 'WON'), h('b', {}, `${save.roundsWon} / 3`)),
    h('div', {}, h('span', {}, 'STAKED'), h('b', {}, platform.format(save.staked))),
    h('div', { class: save.paid > 0 ? 'win' : '' }, h('span', {}, 'PAID'), h('b', {}, platform.format(save.paid))),
  );
  const next = h('div', { class: 'panel gold next-game' });
  if (opp) next.append(h('h3', {}, `NEXT · ${PLAYOFF_ROUND_NAMES[round].toUpperCase()}`), versus(mine, opp), stake.el);
  else next.append(stake.el);
  f.body.append(run, h('div', { class: 'bracket-layout' }, view.el, next));
  refresh();
  return { el: f.el, keepReel: true, update: refresh };
}

function playRound(app: App, save: PlayoffSave, mine: TeamDef, opp: TeamDef, round: number, bet: Round) {
  const higherSeed = save.bracket.indexOf(mine.id) < save.bracket.indexOf(opp.id);
  app.show(
    gameScreen(app, {
      matchOptions: { teams: [mine, opp], script: scriptForResult(bet.hit, Math.abs(mine.ovr - opp.ovr), bet.id), quarterLength: store.data.settings.quarterLength, homeIndex: higherSeed ? 0 : 1, seed: `po:${bet.id}` },
      strip: `${PLAYOFF_ROUND_NAMES[round].toUpperCase()} · ${mine.abbr} vs ${opp.abbr} · ${roundStrip(bet)}`,
      onTick: liveWin(bet),
      onFinish: async (r) => {
        const settled: ResultRound = await settleRound(bet, r.userWon, r.scores[0]);
        // The bracket follows the platform's result (the court shows it; see settleRound).
        const won = bet.hit;
        applyResult(save, round, mine, opp, won, r.scores, settled);
        const champion = won && save.roundsWon >= 3;
        app.show(
          resultsScreen(app, {
            title: champion ? 'CHAMPIONS' : won ? `${PLAYOFF_ROUND_NAMES[round].toUpperCase()} WON` : 'ELIMINATED',
            teams: [mine, opp],
            scores: r.scores,
            match: r.match,
            round: settled,
            lines: champion
              ? [`Title run: staked ${platform.format(save.staked)}, won ${platform.format(save.paid)}.`]
              : won
                ? [`On to the ${PLAYOFF_ROUND_NAMES[round + 1]}. Stake the next game from the bracket.`]
                : [`Out in the ${PLAYOFF_ROUND_NAMES[round]}. Run total: staked ${platform.format(save.staked)}, won ${platform.format(save.paid)}.`],
            actions:
              won && !champion
                ? [{ label: 'TO THE BRACKET', primary: true, onClick: () => app.show(playoffsScreen(app)) }]
                : [
                    { label: 'NEW RUN', primary: true, onClick: () => app.show(playoffsScreen(app)) },
                    { label: 'MAIN MENU', onClick: () => app.show(menuScreen(app)) },
                  ],
          }),
        );
      },
    }),
  );
}
