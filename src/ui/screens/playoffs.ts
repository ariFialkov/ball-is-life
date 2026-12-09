import { App, h, type Screen } from '../../app/app.ts';
import { store, type PlayoffSave, type RoundRecord } from '../../app/store.ts';
import { TEAMS, teamById, type TeamDef } from '../../data/teams.ts';
import { Rng } from '../../core/rng.ts';
import { scriptForResult } from '../../core/script.ts';
import { frame, logoImg, stakePanel, teamCard } from '../common.ts';
import { gameScreen } from './game.ts';
import { resultsScreen, type ResultRound } from './results.ts';
import { menuScreen } from './menu.ts';
import { audio } from '../../engine/audio.ts';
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
  const f = frame({ title: 'PLAYOFFS', kicker: '8-TEAM BRACKET · SINGLE ELIMINATION', onBack: () => app.show(menuScreen(app)), split: true });
  let mine: TeamDef = teamById(store.data.favTeam);
  app.showTeam(mine);
  const grid = h('div', { class: 'grid' });
  const start = h('button', { class: 'btn primary', 'data-nav-advance': '' }, 'ENTER THE PLAYOFFS');
  const render = () => {
    grid.innerHTML = '';
    for (const t of TEAMS) {
      const c = teamCard(t, t === mine);
      c.onclick = () => {
        audio.click();
        mine = t;
        store.data.favTeam = t.id;
        store.save();
        app.showTeam(t);
        render();
      };
      grid.append(c);
    }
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
    app.show(bracketScreen(app, save));
  };
  f.body.append(
    h('div', { class: 'title mid' }, 'CHOOSE YOUR TEAM'),
    grid,
    h(
      'div',
      { class: 'panel gold' },
      h('h3', {}, 'HOW IT PAYS'),
      h('div', { class: 'muted', style: 'font-size:var(--fs-s);margin:6px 0' }, 'Three games to the title. Every game is its own bet: pick your stake before tip-off, and a win pays at that matchup\'s odds. Lose and you are out.'),
    ),
  );
  f.foot.append(start);
  render();
  return { el: f.el };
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

function bracketScreen(app: App, save: PlayoffSave): Screen {
  app.startReel();
  const f = frame({ title: 'THE BRACKET', kicker: 'PLAYOFFS', onBack: () => app.show(menuScreen(app)) });
  const mine = teamById(save.teamId);
  const round = save.roundsWon;
  resolveBotGames(save, round);
  store.save();
  const myPair = roundTeams(save, round).find(([a, b]) => a === save.teamId || b === save.teamId);
  const oppId = myPair ? (myPair[0] === save.teamId ? myPair[1] : myPair[0]) : null;
  const opp = oppId && oppId !== '?' ? teamById(oppId) : null;

  const bracket = h('div', { class: 'bracket' });
  for (let r = 0; r < 3; r++) {
    const col = h('div', { class: 'round' }, h('h4', {}, PLAYOFF_ROUND_NAMES[r]));
    for (const [a, b] of roundTeams(save, r)) {
      const res = save.results.find((x) => x.round === r && ((x.home === a && x.away === b) || (x.home === b && x.away === a)));
      const line = (id: string) => {
        const t = id === '?' ? null : teamById(id);
        const w = res && res.winner === id;
        const score = res ? (res.home === id ? res.score[0] : res.score[1]) : '';
        const name = h('span', {});
        if (t) name.append(logoImg(t, 20), `${t.abbr} ${t.ovr}`);
        else name.append('TBD');
        return h('div', { class: `${w ? 'w' : ''} ${id === save.teamId ? 'you' : ''}` }, name, h('span', {}, String(score)));
      };
      col.append(h('div', { class: 'mu' }, line(a), line(b)));
    }
    bracket.append(col);
  }
  const runCol = h('div', { class: 'round ladder' }, h('h4', {}, 'YOUR RUN'));
  runCol.append(h('div', {}, h('span', {}, 'Games won'), h('span', {}, `${save.roundsWon} / 3`)), h('div', {}, h('span', {}, 'Staked'), h('span', {}, platform.format(save.staked))), h('div', { class: save.paid > 0 ? 'w' : '' }, h('span', {}, 'Won'), h('span', {}, platform.format(save.paid))));
  bracket.append(runCol);

  const actions = f.foot;
  const lineFor = () => (opp ? platform.lineFor(matchupChance(mine.ovr, opp.ovr)) : null);
  const stake = stakePanel({ label: opp ? `STAKE ON ${mine.abbr} vs ${opp.abbr}` : 'STAKE', line: lineFor(), onChange: () => refresh() });
  const play = h('button', { class: 'btn primary' }, opp ? `PLAY ${PLAYOFF_ROUND_NAMES[round].toUpperCase()} VS ${opp.abbr}` : 'WAITING');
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
  const strip = `${mine.city.toUpperCase()} ${mine.name.toUpperCase()} · SEED ${save.bracket.indexOf(save.teamId) + 1}`;
  f.body.append(h('div', { class: 'kicker' }, strip), h('div', { class: 'panel fill' }, bracket), h('div', { class: 'panel gold' }, stake.el));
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
