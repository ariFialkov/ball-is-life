import { App, h, type Screen } from '../../app/app.ts';
import { store } from '../../app/store.ts';
import { TEAMS, teamAccent, teamById, type TeamDef } from '../../data/teams.ts';
import { arrow, frame, stakePanel, teamBanner, teamGrid, teamTheme, versus } from '../common.ts';
import { fx } from '../fx.ts';
import { gameScreen } from './game.ts';
import { resultsScreen } from './results.ts';
import { menuScreen } from './menu.ts';
import { audio } from '../../engine/audio.ts';
import { coopAvailable, coopDevices, devicesLabel } from '../coop.ts';
import { platform, type Round } from '../../platform/rollerz.ts';
import { formatOdds, matchupChance } from '../../platform/lines.ts';
import { scriptForResult } from '../../core/script.ts';
import { liveWin, placeRound, roundStrip, settleRound } from '../roundflow.ts';

type Step = 'mine' | 'opp' | 'bet';
const STEPS: Step[] = ['mine', 'opp', 'bet'];

/** Quick Game: your team, the opponent, then the matchup and the stake. */
export function quickGameScreen(app: App): Screen {
  let step: Step = 'mine';
  const back = () => {
    if (step === 'mine') app.show(menuScreen(app));
    else go(step === 'bet' ? 'opp' : 'mine');
  };
  const f = frame({ title: 'QUICK GAME', kicker: 'ONE GAME · ONE BET', onBack: back, split: true, cls: 'pick' });
  let mine: TeamDef = teamById(store.data.favTeam);
  let opp: TeamDef = TEAMS.find((t) => t.id !== mine.id)!;

  const oddsEl = h('div', { class: 'odds' }, '');
  const payoutEl = h('div', { class: 'muted' }, '');
  const line = () => platform.lineFor(matchupChance(mine.ovr, opp.ovr));
  const stake = stakePanel({ line: line(), onChange: () => refreshOdds() });
  const start = h('button', { class: 'btn primary', 'data-nav-advance': '' }, h('span', {}, 'PLACE BET & TIP OFF'));
  const next = h('button', { class: 'btn primary', 'data-nav-advance': '' });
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
    payoutEl.textContent = l ? `A ${mine.name} win pays ${platform.format(platform.prize(stake.stake, l))} on a ${platform.format(stake.stake)} stake.` : 'Connecting to the platform…';
    (start as HTMLButtonElement).disabled = !platform.canPlay(stake.stake, l);
  };

  const grid = teamGrid(TEAMS, {
    selected: () => (step === 'mine' ? mine : opp),
    disabled: (t) => step === 'opp' && t === mine,
    onPick: (t, card) => {
      if (step === 'mine') {
        mine = t;
        store.data.favTeam = t.id;
        store.save();
        if (opp === mine) opp = TEAMS.find((x) => x !== mine)!;
      } else opp = t;
      fx.burstAt(card, [teamAccent(t), '#ffffff']);
      render();
    },
  });
  const prompt = h('div', { class: 'pick-prompt' });
  const betBox = h('div', { class: 'panel gold bet-box' }, h('h3', {}, 'MONEYLINE'), h('div', { class: 'row nowrap' }, oddsEl, h('div', { class: 'grow muted', style: 'font-size:var(--fs-s)' }, payoutEl)), stake.el, coopLine);

  /** Rebuilds the screen for the current step. */
  const render = () => {
    const shown = step === 'opp' ? opp : mine;
    app.showTeam(shown);
    teamTheme(f.el, shown);
    f.setSteps(['YOUR TEAM', 'OPPONENT', 'TIP OFF'], STEPS.indexOf(step));
    f.body.innerHTML = '';
    f.stage.innerHTML = '';
    if (step === 'bet') {
      f.body.append(versus(mine, opp), betBox);
      f.stage.append(teamBanner(mine, 'YOUR TEAM'));
    } else {
      prompt.innerHTML = '';
      prompt.append(h('b', {}, step === 'mine' ? 'CHOOSE YOUR TEAM' : 'CHOOSE YOUR OPPONENT'), h('span', {}, step === 'mine' ? 'You play as them, and your bet is on them.' : `${mine.name} travel to their arena.`));
      grid.render();
      f.body.append(prompt, grid.el);
      f.stage.append(teamBanner(shown, step === 'opp' ? 'OPPONENT' : undefined));
    }
    next.innerHTML = '';
    next.append(h('span', {}, step === 'mine' ? 'PICK OPPONENT' : 'TO THE MATCHUP'), arrow());
    next.style.display = step === 'bet' ? 'none' : '';
    start.style.display = step === 'bet' ? '' : 'none';
    coopBtn.dataset.step = step;
    refreshOdds();
  };
  const go = (s: Step) => {
    step = s;
    fx.wipe();
    render();
  };
  next.onclick = () => {
    audio.click();
    go(step === 'mine' ? 'opp' : 'bet');
  };
  start.onclick = async () => {
    const [m, o] = [mine, opp];
    const round = await placeRound(start, { mode: 'quick', label: `Quick Game · ${m.abbr} vs ${o.abbr}`, stake: stake.stake, line: line(), context: { mine: m.id, opp: o.id } });
    if (round) launchQuickGame(app, round, m, o, store.data.settings.coop && coopAvailable(app));
  };
  f.foot.append(coopBtn, next, start);
  render();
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
