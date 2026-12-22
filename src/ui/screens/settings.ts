import { App, h, type Screen } from '../../app/app.ts';
import { store } from '../../app/store.ts';
import { audio } from '../../engine/audio.ts';
import { music } from '../../engine/music.ts';
import { frame } from '../common.ts';
import { platform, ROLLERZ_URL } from '../../platform/rollerz.ts';
import { formatOdds } from '../../platform/lines.ts';
import { menuScreen } from './menu.ts';

export function settingsScreen(app: App, tab = 0): Screen {
  const f = frame({ title: 'SETTINGS', kicker: 'GAMEPLAY · CONTROLS · ROUNDS', onBack: () => app.show(menuScreen(app)) });
  const s = store.data.settings;
  const toggle = <T extends string | number>(label: string, options: { v: T; l: string }[], get: () => T, set: (v: T) => void) => {
    const row = h('div', { class: 'toggle' });
    const render = () => {
      row.innerHTML = '';
      for (const o of options) {
        const b = h('button', { class: `btn small${get() === o.v ? ' active' : ''}` }, o.l);
        b.onclick = () => {
          set(o.v);
          store.save();
          render();
        };
        row.append(b);
      }
    };
    render();
    return h('div', { class: 'row between' }, h('div', {}, label), row);
  };
  const gameplay = h(
    'div',
    { class: 'panel fill scroll-y gameplay' },
    h('h3', {}, 'GAMEPLAY'),
    toggle('Quarter length', [{ v: 60, l: '1 MIN' }, { v: 120, l: '2 MIN' }, { v: 180, l: '3 MIN' }], () => s.quarterLength, (v) => (s.quarterLength = v)),
    toggle('Camera', [{ v: '2k', l: '2K CAM' }, { v: 'broadcast', l: 'BROADCAST' }], () => s.camera, (v) => (s.camera = v)),
    toggle('Sound', [{ v: 1, l: 'ON' }, { v: 0, l: 'OFF' }], () => (s.sound ? 1 : 0), (v) => { s.sound = v === 1; audio.setEnabled(s.sound && !platform.platformMuted); }),
    toggle('Menu music', [{ v: 1, l: 'ON' }, { v: 0, l: 'OFF' }], () => (s.music ? 1 : 0), (v) => { s.music = v === 1; music.setWanted(s.music); }),
    toggle('Commentary', [{ v: 1, l: 'ON' }, { v: 0, l: 'OFF' }], () => (s.commentary ? 1 : 0), (v) => (s.commentary = v === 1)),
    toggle('Side bets', [{ v: 1, l: 'ON' }, { v: 0, l: 'OFF' }], () => (s.sideBets ? 1 : 0), (v) => (s.sideBets = v === 1)),
    toggle('Crowd noise', [{ v: 1, l: 'ON' }, { v: 0, l: 'OFF' }], () => (s.crowd ? 1 : 0), (v) => (s.crowd = v === 1)),
    toggle('Touch controls', [{ v: 'auto', l: 'AUTO' }, { v: 'on', l: 'ON' }, { v: 'off', l: 'OFF' }], () => s.touch, (v) => (s.touch = v)),
  );

  const controls = h(
    'div',
    { class: 'panel volt fill scroll-y' },
    h('h3', {}, 'CONTROLS (2K LAYOUT)'),
    h(
      'div',
      { class: 'controls-help' },
      h('div', {}, h('h4', {}, 'Keyboard'), dl([['WASD', 'Move'], ['Shift', 'Sprint'], ['Space / J', 'Shoot (hold, release in the green) · Steal'], ['E / K', 'Pass · Switch · Call for the ball'], ['Q / L', 'Bounce pass'], ['R / I', 'Lob pass · Block · Rebound'], ['F', 'Call a screen (with the ball) · Set one (off it)'], ['B', 'Take the side bet on offer'], ['H', 'Submit the replay on screen as a highlight'], ['Arrow keys', 'Dribble moves (skill stick)'], ['Esc / P', 'Pause'], ['Arrows + Enter / Esc', 'Menus'], ['N', 'Next song (menus)']])),
      h('div', {}, h('h4', {}, 'PlayStation'), dl([['Left stick', 'Move'], ['R2', 'Sprint'], ['Square', 'Shoot · Steal'], ['Cross', 'Pass · Switch · Call for the ball'], ['Circle', 'Bounce pass'], ['Triangle', 'Lob pass · Block · Rebound'], ['L1', 'Call a screen (with the ball) · Set one (off it)'], ['R1', 'Take the side bet on offer'], ['Create', 'Submit the replay on screen as a highlight'], ['Right stick', 'Dribble moves'], ['Options', 'Pause'], ['D-pad + Cross / Circle', 'Menus'], ['R3', 'Next song (menus)']])),
      h('div', {}, h('h4', {}, 'Xbox'), dl([['Left stick', 'Move'], ['RT', 'Sprint'], ['X', 'Shoot · Steal'], ['A', 'Pass · Switch · Call for the ball'], ['B', 'Bounce pass'], ['Y', 'Lob pass · Block · Rebound'], ['LB', 'Call a screen (with the ball) · Set one (off it)'], ['RB', 'Take the side bet on offer'], ['View', 'Submit the replay on screen as a highlight'], ['Right stick', 'Dribble moves'], ['Menu', 'Pause'], ['D-pad + A / B', 'Menus'], ['RS', 'Next song (menus)']])),
      h('div', {}, h('h4', {}, 'Touch'), dl([['Left stick', 'Move'], ['SHOOT / STEAL', 'Hold & release to shoot'], ['PASS / SWITCH', 'Pass · Switch · Call'], ['LOB / BLOCK', 'Lob pass · Block'], ['SCREEN', 'Call or set a screen'], ['SPRINT', 'Hold to sprint'], ['Swipe right side', 'Dribble moves'], ['Tap the card', 'Take the side bet on offer'], ['Tap SUBMIT HIGHLIGHT', 'Submit the replay on screen']])),
      h('div', {}, h('h4', {}, 'Dribble moves'), dl([['Forward', 'Hesitation'], ['Away from the ball', 'Crossover'], ['Toward the ball', 'Spin'], ['Back-diagonal, away', 'Between the legs'], ['Back-diagonal, toward', 'Behind the back'], ['Straight back', 'Step-back']])),
    ),
    h('div', { class: 'muted', style: 'font-size:12px;margin-top:8px' }, 'Shooting: hold to start the jumper and release when the meter reaches the green band. A green release is the best shot you can take; contests, movement and distance still matter. Near the rim, shoot triggers a layup or dunk automatically. Dribble moves are read relative to the way your player faces; the ball switches hands on its own when you drive the other way, and chaining moves makes them harder to guard.'),
  );

  // The platform and the odds it offers.
  const resetBtn = h('button', { class: 'btn small ghost' }, 'RESET PROGRESS');
  resetBtn.onclick = () => {
    if (confirm('Reset settings, your career and your playoff run? Your balance lives on the platform and is not touched.')) {
      store.reset();
      location.reload();
    }
  };
  const lines = platform.lines();
  const session = platform.session;
  const about = h(
    'div',
    { class: 'panel gold fill scroll-y' },
    h('h3', {}, 'HOW BETS WORK'),
    h(
      'div',
      { class: 'muted', style: 'font-size:13px' },
      'Every game you bet on is one round on the Rollerz platform (the Pick One engine). The platform decides the round before tip-off and pays it; the game then plays it out on the court: a hit is a win for your side. Underdogs get longer odds. Nothing on this device can change a result or an amount.',
    ),
    h(
      'div',
      { class: 'kv' },
      h('b', {}, 'Platform'),
      h('span', {}, `${ROLLERZ_URL.replace('https://', '')} · ${platform.state.toUpperCase()}`),
      h('b', {}, 'Mode'),
      h('span', {}, session ? (session.mode === 'real' ? 'REAL' : 'DEMO') : '—'),
      h('b', {}, 'Currency'),
      h('span', {}, session?.currency.code.toUpperCase() ?? '—'),
      h('b', {}, 'Stakes'),
      h('span', {}, platform.stakes(lines[0] ?? null).map((v) => platform.format(v)).join(' · ') || '—'),
    ),
    h('h4', {}, 'LINES'),
    lines.length
      ? h('table', { class: 'table' }, h('tr', {}, h('th', {}, 'CHANCE'), h('th', {}, 'PAYS'), h('th', {}, 'RETURN')), ...lines.map((l) => h('tr', {}, h('td', {}, `${(l.p * 100).toFixed(1)}%`), h('td', {}, formatOdds(l.odds)), h('td', {}, `${(l.p * l.odds * 100).toFixed(1)}%`))))
      : h('div', { class: 'muted' }, 'Not connected.'),
    h('div', { class: 'row' }, resetBtn),
  );

  // The rounds played on this device.
  const history = h('div', { class: 'panel fill scroll-y' }, h('h3', {}, 'ROUND HISTORY'));
  const pending = store.data.pendingRound;
  if (pending) history.append(h('div', { class: 'ledger-entry' }, h('div', {}, `${pending.label} · IN PLAY`), h('div', { class: 'hash' }, `round ${pending.roundId}`)));
  if (!store.data.rounds.length && !pending) history.append(h('div', { class: 'muted' }, 'No rounds yet.'));
  for (const e of store.data.rounds.slice(0, 40)) {
    const paid = e.paid ?? 0;
    history.append(
      h(
        'div',
        { class: 'ledger-entry' },
        h('div', {}, `${e.label} · ${new Date(e.settledAt ?? e.startedAt).toLocaleString()}`),
        h('div', { class: paid > 0 ? 'win' : 'lose' }, `${paid > 0 ? `WON ${platform.format(paid)}` : 'LOST'} · ${platform.format(e.stake)} @ ${formatOdds(e.odds)}`),
        h('div', { class: 'hash' }, `round ${e.roundId}${e.checked === false ? ' · display check failed' : ''}`),
      ),
    );
  }
  // One section at a time, picked from the tabs, so the screen never needs to scroll.
  const panels = [gameplay, controls, about, history];
  const names = ['GAMEPLAY', 'CONTROLS', 'ODDS', 'HISTORY'];
  const tabs = h('div', { class: 'tabs' });
  const show = (i: number) => {
    tab = i;
    tabs.innerHTML = '';
    names.forEach((n, k) => {
      const b = h('button', { class: `btn small${k === i ? ' active' : ''}`, 'data-nav-pick': '' }, n);
      b.onclick = () => {
        show(k);
      };
      tabs.append(b);
    });
    panels.forEach((p, k) => (p.style.display = k === i ? '' : 'none'));
  };
  f.body.append(tabs, ...panels);
  show(tab);
  return { el: f.el, keepReel: true };
}

function dl(items: [string, string][]): HTMLElement {
  const d = h('dl');
  for (const [k, v] of items) d.append(h('dt', {}, k), h('dd', {}, v));
  return d;
}
