import { App, h, type Screen } from '../../app/app.ts';
import { store } from '../../app/store.ts';
import { TEAMS, teamById, type TeamDef } from '../../data/teams.ts';
import { frame, logoImg, stakePanel, teamCard } from '../common.ts';
import { gameScreen } from './game.ts';
import { resultsScreen } from './results.ts';
import { menuScreen } from './menu.ts';
import { audio } from '../../engine/audio.ts';
import { coopAvailable, coopDevices, devicesLabel } from '../coop.ts';
import { platform, type Round } from '../../platform/rollerz.ts';
import { formatOdds, matchupChance } from '../../platform/lines.ts';
import { scriptForResult } from '../../core/script.ts';
import { liveWin, placeRound, roundStrip, settleRound } from '../roundflow.ts';

export function quickGameScreen(app: App): Screen {
  const f = frame({ title: 'QUICK GAME', kicker: 'MONEYLINE · ONE GAME', onBack: () => app.show(menuScreen(app)), split: true });
  let mine: TeamDef = teamById(store.data.favTeam);
  let opp: TeamDef = TEAMS.find((t) => t.id !== mine.id)!;
  let step: 'mine' | 'opp' = 'mine';
  app.showTeam(mine);

  const grid = h('div', { class: 'grid' });
  const stepLabel = h('div', { class: 'title mid' }, 'CHOOSE YOUR TEAM');
  const oddsEl = h('div', { class: 'odds' }, '');
  const payoutEl = h('div', { class: 'muted' }, '');
  const line = () => platform.lineFor(matchupChance(mine.ovr, opp.ovr));
  const stake = stakePanel({ line: line(), onChange: () => refreshOdds() });
  const start = h('button', { class: 'btn primary', 'data-nav-advance': '' }, 'PLACE BET & TIP OFF');
  const next = h('button', { class: 'btn primary', 'data-nav-advance': '' }, 'NEXT: PICK OPPONENT ›');
  const info = h('div', { class: 'panel volt matchup' });
  // Local co-op (desktop with a controller): two people on your team against the bots.
  const coopBtn = h('button', { class: 'btn coop-toggle' });
  const swapBtn = h('button', { class: 'btn small' }, 'SWAP');
  const coopLine = h('div', { class: 'coop-line' });
  let coopShown: string | null = null;
  const renderCoop = () => {
    const avail = coopAvailable(app);
    const on = avail && store.data.settings.coop;
    const key = `${avail}|${on}|${store.data.settings.coopSwap}|${app.input.pads.join(',')}`;
    if (key === coopShown) return;
    coopShown = key;
    coopBtn.style.display = avail ? '' : 'none';
    coopBtn.classList.toggle('on', on);
    coopBtn.innerHTML = `<span>${on ? '2 PLAYERS · ON' : '2 PLAYERS · OFF'}</span>`;
    coopLine.style.display = on ? '' : 'none';
    coopLine.innerHTML = '';
    if (on) {
      const [p1, p2] = coopDevices(app.input, store.data.settings.coopSwap);
      coopLine.append(
        h('span', { class: 'ptag p1' }, 'P1'),
        h('span', {}, devicesLabel(app.input, p1)),
        h('span', { class: 'ptag p2' }, 'P2'),
        h('span', {}, devicesLabel(app.input, p2)),
        ...(app.input.pads.length >= 1 ? [swapBtn] : []),
      );
    }
  };
  coopBtn.onclick = () => {
    audio.click();
    store.data.settings.coop = !store.data.settings.coop;
    store.save();
    renderCoop();
  };
  swapBtn.onclick = () => {
    audio.click();
    store.data.settings.coopSwap = !store.data.settings.coopSwap;
    store.save();
    renderCoop();
  };

  let priced = '';
  const refreshOdds = () => {
    const l = line();
    const key = `${l?.preset}:${l?.choice}:${platform.state}:${platform.balance}`;
    if (key !== priced) {
      priced = key;
      stake.setLine(l);
    }
    oddsEl.textContent = l ? formatOdds(l.odds) : '—';
    payoutEl.textContent = l
      ? `Win pays ${platform.format(platform.prize(stake.stake, l))} on a ${platform.format(stake.stake)} stake · ${mine.abbr} (${mine.ovr}) vs ${opp.abbr} (${opp.ovr}) @ ${opp.arena.name}`
      : 'Connecting to the platform…';
    (start as HTMLButtonElement).disabled = !platform.canPlay(stake.stake, l);
  };
  const renderGrid = () => {
    grid.innerHTML = '';
    for (const t of TEAMS) {
      const sel = step === 'mine' ? t === mine : t === opp;
      const card = teamCard(t, sel);
      if (step === 'opp' && t === mine) card.classList.add('disabled');
      card.onclick = () => {
        audio.click();
        if (step === 'mine') {
          mine = t;
          store.data.favTeam = t.id;
          store.save();
          if (opp === mine) opp = TEAMS.find((x) => x !== mine)!;
        } else opp = t;
        app.showTeam(t);
        renderGrid();
        refreshOdds();
        renderInfo(t);
      };
      grid.append(card);
    }
  };
  const renderInfo = (t: TeamDef) => {
    info.innerHTML = '';
    const starters = t.roster.slice(0, 5);
    const table = h('table', { class: 'table' });
    table.append(h('tr', {}, h('th', {}, 'STARTING FIVE'), h('th', {}, 'POS'), h('th', {}, 'OVR'), h('th', {}, '3PT'), h('th', {}, 'DNK'), h('th', {}, 'DEF')));
    for (const p of starters) table.append(h('tr', {}, h('td', {}, `#${p.number} ${p.name}`), h('td', {}, p.pos), h('td', {}, String(p.ratings.ovr)), h('td', {}, String(p.ratings.three)), h('td', {}, String(p.ratings.dunk)), h('td', {}, String(p.ratings.def))));
    // Matchup header: the two logos, big.
    const vs = h('div', { class: 'vs-row' }, logoImg(mine, 54), h('div', { class: 'vs-names' }, h('div', { class: 'title mid' }, `${mine.abbr} vs ${opp.abbr}`), h('div', { class: 'kicker' }, `${opp.arena.name} · ${t.city} ${t.name} ${t.ovr} OVR`)), logoImg(opp, 54));
    info.append(vs, table, coopLine);
  };
  next.onclick = () => {
    audio.click();
    step = 'opp';
    stepLabel.textContent = 'CHOOSE YOUR OPPONENT';
    next.style.display = 'none';
    start.style.display = '';
    app.showTeam(opp);
    renderGrid();
    renderInfo(opp);
  };
  start.style.display = 'none';
  start.onclick = async () => {
    const [m, o] = [mine, opp];
    const round = await placeRound(start, { mode: 'quick', label: `Quick Game · ${m.abbr} vs ${o.abbr}`, stake: stake.stake, line: line(), context: { mine: m.id, opp: o.id } });
    if (round) launchQuickGame(app, round, m, o, store.data.settings.coop && coopAvailable(app));
  };
  const betBox = h('div', { class: 'panel gold' }, h('h3', {}, 'MONEYLINE'), h('div', { class: 'row nowrap' }, oddsEl, h('div', { class: 'grow muted', style: 'font-size:var(--fs-s)' }, payoutEl)), stake.el);
  f.body.append(stepLabel, grid, betBox);
  f.stage.append(h('div', { class: 'grow' }), info);
  f.foot.append(coopBtn, next, start);
  renderGrid();
  refreshOdds();
  renderInfo(mine);
  renderCoop();
  return {
    el: f.el,
    update() {
      renderCoop();
      refreshOdds();
    },
  };
}

export function launchQuickGame(app: App, round: Round, mine: TeamDef, opp: TeamDef, coop = false) {
  app.show(
    gameScreen(app, {
      matchOptions: { teams: [mine, opp], script: scriptForResult(round.hit, Math.abs(mine.ovr - opp.ovr), round.id), quarterLength: store.data.settings.quarterLength, homeIndex: 1, seed: `quick:${round.id}`, coop },
      strip: `${coop ? '2 PLAYERS · ' : ''}QUICK GAME · ${roundStrip(round)}`,
      onTick: liveWin(round),
      onFinish: async (r) => {
        // Settle on the on-court result (the director plays the platform's result out).
        const settled = await settleRound(round, r.userWon, r.scores[0]);
        app.show(
          resultsScreen(app, {
            title: r.userWon ? 'YOU WIN' : 'DEFEAT',
            teams: [mine, opp],
            scores: r.scores,
            match: r.match,
            round: settled,
            actions: [
              { label: 'RUN IT BACK', primary: true, onClick: () => app.show(quickGameScreen(app)) },
              { label: 'MAIN MENU', onClick: () => app.show(menuScreen(app)) },
            ],
          }),
        );
      },
    }),
  );
}
