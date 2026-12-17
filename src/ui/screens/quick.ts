import { App, h, type Screen } from '../../app/app.ts';
import { store } from '../../app/store.ts';
import { TEAMS, teamAccent, teamById, type TeamDef } from '../../data/teams.ts';
import { arrow, frame, stakePanel, teamTheme } from '../common.ts';
import { lineup, onKeys, ratingDuel, shoulderSteps, sidePicker, stepTeam, teamPop, type SidePicker } from '../matchup.ts';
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

type Step = 'pick' | 'bet';

/**
 * Quick Game: the matchup, then the stake. Both teams are on the screen at once, each with its
 * captain standing in front: yours on the left (away), the opponent on the right (at home).
 */
export function quickGameScreen(app: App): Screen {
  let step: Step = 'pick';
  const back = () => {
    if (step === 'pick') app.show(menuScreen(app));
    else go('pick');
  };
  const f = frame({ title: 'QUICK GAME', kicker: 'ONE GAME · ONE BET', onBack: back, cls: 'matchup' });
  let mine: TeamDef = teamById(store.data.favTeam);
  let opp: TeamDef = TEAMS.find((t) => t.id === store.data.lastOpp && t !== mine) ?? TEAMS.find((t) => t !== mine)!;
  /** The side the keyboard or the controller is on. */
  let focus: 'a' | 'b' = 'a';
  const shoulders = shoulderSteps();
  /** The key that opened this screen or changed its step is still down in that frame: it is not for us. */
  let fresh = true;

  const oddsEl = h('div', { class: 'odds' }, '');
  const payoutEl = h('div', { class: 'muted' }, '');
  const preview = h('div', { class: 'mu-line' });
  const line = () => platform.lineFor(matchupChance(mine.ovr, opp.ovr));
  const stake = stakePanel({ line: line(), onChange: () => refreshOdds() });
  const start = h('button', { class: 'btn primary', 'data-nav-advance': '' }, h('span', {}, 'PLACE BET & TIP OFF'));
  const next = h('button', { class: 'btn primary' }, h('span', {}, 'TO THE TIP OFF'), arrow());
  const random = h('button', { class: 'btn' }, h('span', {}, 'RANDOM OPPONENT'));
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
      preview.innerHTML = '';
      if (l) preview.append(h('span', {}, `A ${mine.name} WIN PAYS`), h('b', {}, formatOdds(l.odds)), h('span', {}, `${Math.round(l.p * 100)}% CHANCE`));
      else preview.append(h('span', {}, 'Connecting to the platform…'));
    }
    oddsEl.textContent = l ? formatOdds(l.odds) : '—';
    payoutEl.textContent = l ? `A ${mine.name} win pays ${platform.format(platform.prize(stake.stake, l))} on a ${platform.format(stake.stake)} stake.` : 'Connecting to the platform…';
    (start as HTMLButtonElement).disabled = !platform.canPlay(stake.stake, l);
  };

  const mid = h('div', { class: 'mu-mid' });
  const sideA: SidePicker = sidePicker({ side: 'a', tag: 'AWAY · YOUR TEAM', onStep: (d) => change('a', stepTeam(mine, d, opp), d), onPick: (t) => change('a', t, 0), disabled: () => opp });
  const sideB: SidePicker = sidePicker({ side: 'b', tag: 'HOME · OPPONENT', onStep: (d) => change('b', stepTeam(opp, d, mine), d), onPick: (t) => change('b', t, 0), disabled: () => mine });
  const betBox = h('div', { class: 'panel gold bet-box' }, h('h3', {}, 'MONEYLINE'), h('div', { class: 'row nowrap' }, oddsEl, h('div', { class: 'grow muted', style: 'font-size:var(--fs-s)' }, payoutEl)), stake.el, coopLine);

  /** The middle of the screen: the two line-ups while picking, the bet once the matchup is set. */
  const renderMid = () => {
    mid.innerHTML = '';
    if (step === 'pick') mid.append(h('div', { class: 'mu-title' }, h('span', {}, 'TEAM MATCHUP')), lineup(mine, opp), ratingDuel(mine, opp), preview);
    else mid.append(h('div', { class: 'mu-title' }, h('span', {}, `${mine.abbr} AT ${opp.abbr}`)), betBox, h('div', { class: 'mu-venue' }, `${opp.arena.name} · ${opp.city}`));
  };
  /** Everything that follows from the two teams: the captains, the colours, the plates, the numbers. */
  const sync = (side: 'a' | 'b' | null, dir: number) => {
    app.showMatchup(mine, opp);
    teamTheme(f.el, mine);
    f.el.style.setProperty('--a1', mine.colors.primary);
    f.el.style.setProperty('--a2', teamAccent(mine));
    f.el.style.setProperty('--b1', opp.colors.primary);
    f.el.style.setProperty('--b2', teamAccent(opp));
    fx.setPalette([teamAccent(mine), teamAccent(opp)]);
    sideA.set(mine, side === 'a' ? dir : 0);
    sideB.set(opp, side === 'b' ? dir : 0);
    priced = '';
    renderMid();
    refreshOdds();
  };
  const change = (side: 'a' | 'b', t: TeamDef, dir: number) => {
    if (step !== 'pick' || t === (side === 'a' ? opp : mine) || t === (side === 'a' ? mine : opp)) return;
    if (side === 'a') {
      mine = t;
      store.data.favTeam = t.id;
    } else {
      opp = t;
      store.data.lastOpp = t.id;
    }
    store.save();
    focus = side;
    sync(side, dir);
    teamPop((side === 'a' ? sideA : sideB).el.querySelector('.mu-plate')!, t);
  };
  const go = (s: Step) => {
    step = s;
    fresh = true;
    fx.wipe();
    f.el.classList.toggle('bet', s === 'bet');
    f.setSteps(['MATCHUP', 'TIP OFF'], s === 'pick' ? 0 : 1);
    // While picking, the screen reads the keys itself (left and right change the team); the stake screen uses the menus' own focus.
    if (s === 'pick') f.el.setAttribute('data-nav-skip', '');
    else f.el.removeAttribute('data-nav-skip');
    next.style.display = random.style.display = s === 'pick' ? '' : 'none';
    start.style.display = s === 'bet' ? '' : 'none';
    renderMid();
    refreshOdds();
  };
  next.onclick = () => {
    audio.click();
    go('bet');
  };
  random.onclick = () => {
    const others = TEAMS.filter((t) => t !== mine && t !== opp);
    change('b', others[Math.floor(Math.random() * others.length)], 1);
  };
  start.onclick = async () => {
    const [m, o] = [mine, opp];
    const round = await placeRound(start, { mode: 'quick', label: `Quick Game · ${m.abbr} vs ${o.abbr}`, stake: stake.stake, line: line(), context: { mine: m.id, opp: o.id } });
    if (round) launchQuickGame(app, round, m, o, store.data.settings.coop && coopAvailable(app));
  };
  const hint = h('div', { class: 'mu-hint' });
  f.body.append(h('div', { class: 'mu-body' }, sideA.el, mid, sideB.el));
  f.foot.append(hint, coopBtn, random, next, start);
  sync(null, 0);
  go('pick');
  renderCoop();
  let hinted = '';
  return {
    el: f.el,
    update() {
      renderCoop();
      refreshOdds();
      const keys = onKeys(app.input);
      sideA.focus(keys && step === 'pick' && focus === 'a');
      sideB.focus(keys && step === 'pick' && focus === 'b');
      const pad = app.input.state.lastDevice === 'gamepad';
      const text = step !== 'pick' ? '' : pad ? 'LB RB YOUR TEAM · LT RT OPPONENT' : keys ? 'LEFT RIGHT CHANGE TEAM · UP DOWN SWITCH SIDE' : 'ARROWS OR SWIPE TO CHANGE TEAMS';
      if (text !== hinted) hint.textContent = hinted = text;
      const sh = shoulders();
      const stale = fresh;
      fresh = false;
      if (stale || step !== 'pick' || document.querySelector('.dialog, .platform-gate')) return;
      if (sh.a) change('a', stepTeam(mine, sh.a, opp), sh.a);
      if (sh.b) change('b', stepTeam(opp, sh.b, mine), sh.b);
      const n = app.input.state.nav;
      if (!(n.left || n.right || n.up || n.down || n.confirm || n.back) || !keys) return;
      app.input.consumeAll();
      const d = n.right ? 1 : n.left ? -1 : 0;
      if (d) change(focus, focus === 'a' ? stepTeam(mine, d, opp) : stepTeam(opp, d, mine), d);
      else if (n.up || n.down) {
        focus = focus === 'a' ? 'b' : 'a';
        audio.click();
      } else if (n.confirm) next.click();
      else if (n.back) back();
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
