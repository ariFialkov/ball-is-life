import { App, h, type Screen } from '../../app/app.ts';
import { store, type CareerGameLog, type CareerSave, type RoundRecord } from '../../app/store.ts';
import { ARCHETYPES, DRAFT_TEAM, TEAMS, teamAccent, teamById, makeCareerPlayer, type ArchetypeId, type PlayerDef, type Position, type TeamDef } from '../../data/teams.ts';
import { teamLogoDataUrl } from '../../data/logos.ts';
import { ART, arrow, frame, logoImg, ratingCell, stakePanel, teamTheme, teamVars } from '../common.ts';
import { fx, stopwatch } from '../fx.ts';
import { nameSize, shoulderSteps, sideFrame } from '../matchup.ts';
import { ordinal, prospectOvr, rookieMinutes, runDraft, type Draft } from '../../career/draft.ts';
import { gameScreen } from './game.ts';
import { resultsScreen } from './results.ts';
import { menuScreen } from './menu.ts';
import { audio } from '../../engine/audio.ts';
import { crowdCheer, preloadCrowdNoise } from '../../engine/crowdNoise.ts';
import { Rng } from '../../core/rng.ts';
import { scriptForResult } from '../../core/script.ts';
import { GRADES, gradeGame, nextMinutes } from '../../career/progress.ts';
import { platform, type Round } from '../../platform/rollerz.ts';
import { formatOdds, matchupChance } from '../../platform/lines.ts';
import { liveWin, placeRound, roundStrip, settleRound } from '../roundflow.ts';

const GRADE_COLORS = ['#ff5c5c', '#ff9a3d', '#ffd166', '#9df22a', '#38ff7a', '#7dffff'];

export function careerScreen(app: App): Screen {
  const save = store.data.career;
  if (save) return hubScreen(app, migrate(save));
  return createScreen(app);
}

/**
 * MyCareer: sign with a team for free, then every game is its own Pick One round staked from the
 * locker room. A hit is a team win; your own play earns grades and minutes, never money.
 */
platform.onRecovered('career', (rec: RoundRecord, paid: number) => {
  const save = store.data.career;
  const c = rec.context as { career?: string; game?: number; opp?: string } | undefined;
  if (!save || !c || c.career !== save.id || c.game !== save.gamesPlayed) return;
  // The game was cut off: it goes in the log as a team result with no box score.
  save.log.push({ pts: 0, ast: 0, reb: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, to: 0, min: 0, grade: 2, win: rec.hit, score: [0, 0], opp: c.opp ?? '', notes: ['Settled after a reload'], roundId: rec.roundId, stake: rec.stake, paid });
  save.gamesPlayed++;
  store.save();
});

/** Older saves predate the split name, minutes and the full stat line. */
function migrate(save: CareerSave): CareerSave {
  if (!save.first || !save.last) {
    const parts = (save.playerName || 'Rookie Player').trim().split(/\s+/);
    save.first = save.first || parts[0];
    save.last = save.last || parts.slice(1).join(' ') || 'Player';
  }
  save.minutes ??= 0.4;
  save.id ??= `${save.first}-${save.last}-${save.teamId}`;
  for (const g of save.log) {
    g.stl ??= 0;
    g.blk ??= 0;
    g.fgm ??= 0;
    g.fga ??= 0;
    g.tpm ??= 0;
    g.tpa ??= 0;
    g.to ??= 0;
    g.min ??= 0;
    g.opp ??= '';
    g.notes ??= [];
  }
  return save;
}

function fullName(save: CareerSave) {
  return `${save.first} ${save.last}`;
}

function pct(m: number, a: number) {
  return a ? `${Math.round((m / a) * 100)}%` : '—';
}

/** The player a save describes (older saves have no build: they keep the ratings they always had). */
function careerPlayer(save: CareerSave): PlayerDef {
  return makeCareerPlayer(save.first, save.last, save.pos, { archetype: save.archetype, number: save.number, ovr: save.ovr });
}

// ---------------------------------------------------------------------------
// Create a player

interface Build {
  first: string;
  last: string;
  pos: Position;
  archetype: ArchetypeId;
  number: number;
}

const RATING_CELLS: [keyof PlayerDef['ratings'], string][] = [
  ['three', '3PT'], ['mid', 'MID'], ['inside', 'INSIDE'], ['dunk', 'DUNK'], ['speed', 'SPEED'],
  ['handle', 'HANDLE'], ['pass', 'PASS'], ['def', 'DEF'], ['reb', 'REB'], ['block', 'BLOCK'],
];

/**
 * The rookie: he stands in the foreground while you name him and choose his game. The archetype
 * is a carousel (arrows, a swipe, the row of chips, the keyboard, a controller).
 */
function createScreen(app: App): Screen {
  const f = frame({ title: 'MYCAREER', kicker: 'BUILD YOUR ROOKIE', onBack: () => app.show(menuScreen(app)), cls: 'matchup solo create' });
  f.setSteps(['YOUR ROOKIE', 'DRAFT NIGHT', 'LOCKER ROOM'], 0);
  teamTheme(f.el, DRAFT_TEAM);
  const b: Build = { first: store.data.playerFirst ?? '', last: store.data.playerLast ?? '', pos: 'PG', archetype: 'sharpshooter', number: 27 };
  const first = h('input', { type: 'text', placeholder: 'First name', maxlength: '14', value: b.first, autocomplete: 'off' }) as HTMLInputElement;
  const last = h('input', { type: 'text', placeholder: 'Last name', maxlength: '16', value: b.last, autocomplete: 'off' }) as HTMLInputElement;
  const posRow = h('div', { class: 'toggle' });
  const numEl = h('b', { class: 'num-val' }, String(b.number));
  const ratings = h('div', { class: 'tb-stats' });
  const go = h('button', { class: 'btn primary', 'data-nav-advance': '' }, h('span', {}, 'ENTER THE DRAFT'), arrow());
  const valid = () => first.value.trim().length >= 1 && last.value.trim().length >= 2;
  const player = () => makeCareerPlayer(cap(first.value.trim()) || 'Your', cap(last.value.trim()) || 'Rookie', b.pos, { archetype: b.archetype, number: b.number, ovr: prospectOvr(6) });
  const stepArch = (d: number) => setArch(ARCHETYPES[(ARCHETYPES.findIndex((a) => a.id === b.archetype) + d + ARCHETYPES.length) % ARCHETYPES.length].id, d);
  const side = sideFrame({ side: 'a', tag: 'YOUR GAME', onStep: stepArch, first: true });
  side.el.setAttribute('style', teamVars(DRAFT_TEAM));
  const shoulders = shoulderSteps();
  let modelTimer = 0;
  /** The 3D rookie follows the build, a moment after the typing stops. */
  const model = (now = false) => {
    clearTimeout(modelTimer);
    modelTimer = window.setTimeout(() => f.el.isConnected && app.showFaceoff({ player: player(), team: DRAFT_TEAM, kit: DRAFT_TEAM.kits.away, role: b.archetype }), now ? 0 : 450);
  };
  const best = (a: (typeof ARCHETYPES)[number]) => Object.entries(a.boost).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k]) => RATING_CELLS.find(([key]) => key === k)?.[1] ?? k.toUpperCase());
  /** Everything but the archetype plate (which slides only when the archetype changes). */
  const render = () => {
    const p = player();
    posRow.innerHTML = '';
    for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as Position[]) {
      const btn = h('button', { class: `btn small${pos === b.pos ? ' active' : ''}` }, pos);
      btn.onclick = () => {
        audio.click();
        b.pos = pos;
        render();
        model(true);
      };
      posRow.append(btn);
    }
    numEl.textContent = String(b.number);
    side.cap.innerHTML = '';
    side.cap.append(h('b', {}, String(b.number)), h('div', {}, h('span', {}, p.name), h('i', {}, `DRAFT PROSPECT · ${b.pos} · ${p.height.toFixed(2)} M · AGE 19`)));
    side.chips.innerHTML = '';
    for (const a of ARCHETYPES) {
      const chip = h('button', { class: `mu-crest word${a.id === b.archetype ? ' on' : ''}`, title: `${a.name}: ${a.line}`, style: '--ca:#ff2a3d' }, best(a)[0]);
      chip.onclick = () => setArch(a.id, 0);
      side.chips.append(chip);
    }
    const row = (cells: typeof RATING_CELLS) => h('div', { class: 'tb-row' }, ...cells.map(([k, label]) => ratingCell(label, p.ratings[k])));
    ratings.innerHTML = '';
    ratings.append(row(RATING_CELLS.slice(0, 5)), row(RATING_CELLS.slice(5)));
    (go as HTMLButtonElement).disabled = !valid();
  };
  const plate = (dir: number) => {
    const a = ARCHETYPES.find((x) => x.id === b.archetype)!;
    side.fill(dir, h('div', { class: 'mu-id' }, h('div', { class: 'mu-city' }, `ARCHETYPE · + ${best(a).join(' · ')}`), h('div', { class: `mu-name${nameSize(a.name)}` }, a.name), h('div', { class: 'mu-sub show' }, a.line)));
  };
  const setArch = (id: ArchetypeId, dir: number) => {
    if (id === b.archetype) return;
    b.archetype = id;
    audio.click();
    plate(dir);
    fx.burstAt(side.plate, ['#ff2a3d', '#2f7bff', '#ffffff'], 16);
    render();
    model(true);
  };
  const typed = () => {
    render();
    model();
  };
  first.oninput = typed;
  last.oninput = typed;
  const stepNum = (d: number) => {
    const btn = h('button', { class: 'btn small' }, d > 0 ? '+' : '−');
    btn.onclick = () => {
      audio.click();
      b.number = (b.number + d + 100) % 100;
      render();
      model();
    };
    return btn;
  };
  go.onclick = () => {
    if (!valid()) return;
    audio.click();
    b.first = cap(first.value.trim());
    b.last = cap(last.value.trim());
    store.data.playerFirst = b.first;
    store.data.playerLast = b.last;
    store.data.playerName = `${b.first} ${b.last}`;
    app.show(draftScreen(app, b));
  };
  const mid = h(
    'div',
    { class: 'mu-mid' },
    h('div', { class: 'mu-title' }, h('span', {}, 'YOUR ROOKIE')),
    h(
      'div',
      { class: 'panel create-id' },
      h('div', { class: 'row nowrap' }, h('div', { class: 'grow' }, first), h('div', { class: 'grow' }, last)),
      h('div', { class: 'row create-row' }, h('label', {}, 'POSITION'), posRow, h('label', {}, 'NUMBER'), h('div', { class: 'num-step' }, stepNum(-1), numEl, stepNum(1))),
    ),
    ratings,
    h('div', { class: 'fine-print mu-rules' }, 'Then it is draft night: one of the twelve teams calls your name, and your pick sets the bet for every game of the career. Your own play earns grades and minutes, never money.'),
  );
  f.body.append(h('div', { class: 'mu-body' }, side.el, mid));
  f.foot.append(h('div', { class: 'mu-hint' }, 'ARROWS OR SWIPE TO CHANGE YOUR GAME'), go);
  plate(0);
  render();
  model(true);
  return {
    el: f.el,
    update() {
      const sh = shoulders();
      if (sh.a || sh.b) stepArch(sh.a || sh.b);
    },
    destroy: () => clearTimeout(modelTimer),
  };
}

// ---------------------------------------------------------------------------
// Draft night

/**
 * The line a career is bet on. The draft pick chooses it, once, for every game of the career: the
 * first pick plays the longest odds among the platform's presets and the last pick the shortest.
 * A career saved before the draft existed has no pick and keeps the matchup's line.
 */
function careerLine(save: CareerSave, team: TeamDef, opp: TeamDef) {
  return save.pick ? platform.lineForPick(save.pick, TEAMS.length) : platform.lineFor(matchupChance(team.ovr, opp.ovr));
}

/**
 * Draft night: the board fills pick by pick until a team calls the player's name. The save is
 * written as the show starts, so a reload cannot draw again.
 */
function draftScreen(app: App, b: Build): Screen {
  app.startReel();
  fx.setPalette();
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const draft: Draft = runDraft(id, b);
  const mine = draft.picks[draft.yours - 1];
  const team = teamById(mine.teamId);
  const save: CareerSave = { id, playerName: `${b.first} ${b.last}`, first: b.first, last: b.last, pos: b.pos, teamId: team.id, gamesPlayed: 0, log: [], minutes: rookieMinutes(draft.yours), archetype: b.archetype, number: b.number, pick: draft.yours, ovr: prospectOvr(draft.yours) };
  store.data.career = save;
  store.save();
  const player = careerPlayer(save);

  const f = frame({ title: 'DRAFT NIGHT', kicker: 'BALL IS LIFE LEAGUE · 2027 DRAFT · ROUND 1', onBack: null, split: true, cls: 'pick draft' });
  f.setSteps(['YOUR ROOKIE', 'DRAFT NIGHT', 'LOCKER ROOM'], 1);
  /** What a win pays for a pick: the platform's own number for the line that pick plays on. */
  const oddsOf = (pick: number) => {
    const l = platform.lineForPick(pick, draft.picks.length);
    return l ? formatOdds(l.odds) : '';
  };
  const rows = draft.picks.map((p) => {
    const t = teamById(p.teamId);
    return h('div', { class: `dr-row${p.you ? ' you' : ''}`, style: teamVars(t) }, h('b', { class: 'dr-pick' }, String(p.pick)), logoImg(t, 28), h('span', { class: 'dr-team' }, t.abbr), h('span', { class: 'dr-name' }, ''), h('em', { class: 'dr-odds' }, oddsOf(p.pick)), h('i', { class: 'dr-pos' }, ''));
  });
  const board = h('div', { class: 'draft-board' }, h('div', { class: 'dr-head' }, h('span', {}, 'PICK'), h('span', {}, 'TEAM'), h('span', {}, 'SELECTION'), h('span', {}, 'A WIN PAYS')), ...rows);
  const podium = h('div', { class: 'team-banner podium' });
  const sign = h('button', { class: 'btn primary', 'data-nav-default': '' }, h('span', {}, 'SKIP'));

  const fill = (i: number) => {
    const p = draft.picks[i];
    rows[i].classList.remove('clock');
    rows[i].classList.add('in');
    rows[i].querySelector('.dr-name')!.textContent = `${p.first} ${p.last}`;
    rows[i].querySelector('.dr-pos')!.textContent = `${p.pos} · ${p.you ? player.ratings.ovr : p.ovr}`;
  };
  const plate = (i: number, called: boolean) => {
    const p = draft.picks[i];
    const t = teamById(p.teamId);
    podium.setAttribute('style', teamVars(t));
    podium.innerHTML = '';
    podium.append(
      h(
        'div',
        { class: `tb-top call${called ? ' called' : ''}${p.you && called ? ' you' : ''}` },
        h('div', { class: 'tb-num' }, h('small', {}, 'PICK'), String(p.pick)),
        h('div', { class: 'tb-id' }, h('div', { class: 'tb-city' }, called ? `WITH THE ${ordinal(p.pick)} PICK, THE ${t.name} SELECT` : `THE ${t.city} ${t.name}`), h('div', { class: 'tb-name' }, called ? `${p.first} ${p.last}` : 'ON THE CLOCK'), h('div', { class: 'tb-meta' }, called ? `${p.pos} · ${p.you ? player.ratings.ovr : p.ovr} OVR · ${t.city} ${t.name}` : `${t.ovr} OVR · ${t.arena.name}`)),
        h('img', { src: teamLogoDataUrl(t, 192), alt: '' }),
      ),
    );
  };
  /** The player's own pick: the stage goes to his new colours and the numbers that follow from it. */
  const called = () => {
    plate(draft.yours - 1, true);
    teamTheme(f.el, team);
    app.showPlayer(player, team);
    const o = platform.lineForPick(draft.yours, draft.picks.length);
    const cell = (label: string, value: string, cls = '') => h('div', { class: `rcell ${cls}` }, h('span', {}, label), h('b', {}, value));
    podium.append(
      h(
        'div',
        { class: 'tb-stats' },
        h('div', { class: 'tb-row' }, cell('DRAFTED', `#${draft.yours}`), cell('ROOKIE OVR', String(player.ratings.ovr)), cell('MINUTES', `${Math.round(save.minutes * 100)}%`), cell('A WIN PAYS', o ? formatOdds(o.odds) : '—', 'elite'), cell('WIN CHANCE', o ? `${Math.round(o.p * 100)}%` : '—')),
        h('div', { class: 'outlook' }, `Your pick sets the bet for every game of this career. ${draft.yours <= 4 ? 'A top pick plays the longest odds on the board: wins come least often and pay the most, and you start with the most minutes.' : draft.yours <= 8 ? 'A mid-round pick plays the middle of the board: fewer wins than a late pick, each worth more.' : 'A late pick plays the shortest odds on the board: wins come most often and pay the least, and the minutes have to be earned.'}`),
      ),
    );
    f.el.classList.add('called');
    fx.confetti([teamAccent(team), '#ffffff', team.colors.secondary]);
    if (store.data.settings.crowd) crowdCheer(0.9);
  };

  // The show: each pick is put on the clock, then called. The player's own pick takes its time.
  let i = -1;
  let phase: 'intro' | 'clock' | 'call' | 'rest' | 'done' = 'intro';
  let t = 0;
  const tick = stopwatch();
  if (store.data.settings.crowd) preloadCrowdNoise();
  const finish = () => {
    if (phase === 'done') return;
    const wasCalled = phase === 'rest';
    phase = 'done';
    draft.picks.forEach((_, k) => fill(k));
    if (!wasCalled) called();
    sign.innerHTML = '';
    sign.append(h('span', {}, 'SIGN YOUR ROOKIE CONTRACT'), arrow());
  };
  sign.onclick = () => {
    audio.click();
    if (phase !== 'done') finish();
    else app.show(hubScreen(app, save));
  };
  podium.append(h('div', { class: 'draw-wait' }, h('b', {}, 'DRAFT NIGHT'), h('span', {}, 'Twelve teams. Twelve picks. One of them is yours.')));
  f.body.append(board);
  f.stage.append(podium);
  f.foot.append(sign);
  return {
    el: f.el,
    keepReel: true,
    update() {
      if (phase === 'done') return;
      t += tick();
      const you = i === draft.yours - 1;
      if (phase === 'intro' && t > 1.4) {
        phase = 'clock';
        t = 0;
        i = 0;
        rows[0].classList.add('clock');
        plate(0, false);
        audio.click();
      } else if (phase === 'clock' && t > (you ? 2.6 : 0.8)) {
        phase = 'call';
        t = 0;
        fill(i);
        if (you) called();
        else {
          plate(i, true);
          fx.burstAt(rows[i], [teamAccent(teamById(draft.picks[i].teamId)), '#ffffff'], 12);
          audio.click();
        }
      } else if (phase === 'call' && t > (you ? 1.6 : 0.9)) {
        t = 0;
        if (you) phase = 'rest';
        else if (++i < draft.picks.length) {
          phase = 'clock';
          rows[i].classList.add('clock');
          plate(i, false);
        } else finish();
      } else if (phase === 'rest' && t > 0.3) {
        // After the player's name, the rest of the board fills in without stopping the show.
        t = 0;
        if (++i < draft.picks.length) fill(i);
        else finish();
      }
    },
  };
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function opponentFor(save: CareerSave, gameIndex: number): TeamDef {
  const rng = new Rng(`career-opp:${save.id}:${gameIndex}`);
  const others = TEAMS.filter((t) => t.id !== save.teamId);
  return others[(gameIndex * 5 + rng.int(0, 2)) % others.length];
}

// ---------------------------------------------------------------------------
// Locker room (hub)

function hubScreen(app: App, save: CareerSave): Screen {
  app.startReel();
  const f = frame({ title: 'THE LOCKER ROOM', kicker: 'MYCAREER', onBack: () => app.show(menuScreen(app)), cls: 'hub' });
  const team = teamById(save.teamId);
  teamTheme(f.el, team);
  const player = careerPlayer(save);
  const played = save.log.filter((g) => !g.notes.includes('Settled after a reload'));
  const tot = played.reduce(
    (a, g) => ({ pts: a.pts + g.pts, ast: a.ast + g.ast, reb: a.reb + g.reb, stl: a.stl + g.stl, blk: a.blk + g.blk, fgm: a.fgm + g.fgm, fga: a.fga + g.fga, tpm: a.tpm + g.tpm, tpa: a.tpa + g.tpa }),
    { pts: 0, ast: 0, reb: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0 },
  );
  const n = Math.max(1, played.length);
  const staked = save.log.reduce((a, g) => a + (g.stake ?? 0), 0);
  const won = save.log.reduce((a, g) => a + (g.paid ?? 0), 0);
  const jersey = h('div', { class: 'hub-jersey' });
  jersey.innerHTML = ART.jersey(String(player.number), teamAccent(team));
  const card = h(
    'div',
    { class: 'panel hub-card', style: `--c:${team.colors.primary}` },
    h(
      'div',
      { class: 'row between nowrap' },
      h('div', { class: 'row nowrap' }, logoImg(team, 64), jersey, h('div', {}, h('div', { class: 'kicker' }, `${team.city} ${team.name}${save.pick ? ` · ${ordinal(save.pick)} PICK, 2027 DRAFT` : ''}`), h('div', { class: 'title big' }, fullName(save)), h('div', { class: 'muted', style: 'font-size:var(--fs-s)' }, `${save.pos} · ${player.height.toFixed(2)}m · ${player.ratings.ovr} OVR · AGE ${player.age + save.gamesPlayed} · GAME ${save.gamesPlayed + 1}`))),
      h(
        'div',
        { style: 'text-align:right' },
        h('div', { class: 'subtitle' }, 'CAREER AVERAGES'),
        h('div', { class: 'balance' }, `${(tot.pts / n).toFixed(1)} PPG`),
        h('div', { class: 'muted' }, `${(tot.reb / n).toFixed(1)} RPG · ${(tot.ast / n).toFixed(1)} APG · ${(tot.stl / n).toFixed(1)} SPG · ${(tot.blk / n).toFixed(1)} BPG`),
        h('div', { class: 'muted' }, `FG ${pct(tot.fgm, tot.fga)} · 3PT ${pct(tot.tpm, tot.tpa)} · ${save.gamesPlayed} GP`),
      ),
    ),
  );
  const log = h('table', { class: 'table' }, h('tr', {}, ...['GAME', 'RESULT', 'MIN', 'PTS', 'REB', 'AST', 'STL', 'BLK', 'FG', '3PT', 'GRADE', 'STAKE', 'WON'].map((x) => h('th', {}, x))));
  save.log.forEach((g, i) => {
    const cut = g.notes.includes('Settled after a reload');
    log.append(
      h(
        'tr',
        {},
        h('td', {}, `#${i + 1} vs ${g.opp || opponentFor(save, i).abbr}`),
        h('td', {}, cut ? (g.win ? 'W' : 'L') : `${g.win ? 'W' : 'L'} ${g.score[0]}-${g.score[1]}`),
        h('td', {}, cut ? '—' : `${Math.round(g.min * 100)}%`),
        h('td', {}, String(g.pts)),
        h('td', {}, String(g.reb)),
        h('td', {}, String(g.ast)),
        h('td', {}, String(g.stl)),
        h('td', {}, String(g.blk)),
        h('td', {}, `${g.fgm}/${g.fga}`),
        h('td', {}, `${g.tpm}/${g.tpa}`),
        h('td', { style: `color:${GRADE_COLORS[g.grade]};font-weight:900` }, cut ? '—' : GRADES[g.grade] + (g.injured ? ' (INJ)' : '')),
        h('td', {}, g.stake != null ? platform.format(g.stake) : '—'),
        h('td', {}, g.paid != null ? platform.format(g.paid) : '—'),
      ),
    );
  });
  const opp = opponentFor(save, save.gamesPlayed);
  const lineFor = () => careerLine(save, team, opp);
  const stake = stakePanel({ label: `GAME ${save.gamesPlayed + 1} · ${team.abbr} TO BEAT ${opp.abbr}`, line: lineFor(), onChange: () => refresh() });
  const play = h('button', { class: 'btn primary' }, h('span', {}, `PLAY GAME ${save.gamesPlayed + 1} VS ${opp.abbr}`));
  let priced = '';
  const refresh = () => {
    const key = `${platform.state}:${platform.balance}`;
    if (key !== priced) {
      priced = key;
      stake.setLine(lineFor());
    }
    (play as HTMLButtonElement).disabled = !platform.canPlay(stake.stake, lineFor());
  };
  play.onclick = async () => {
    const index = save.gamesPlayed;
    const round = await placeRound(play, { mode: 'career', label: `MyCareer game ${index + 1} · ${team.abbr} vs ${opp.abbr}`, stake: stake.stake, line: lineFor(), context: { career: save.id, game: index, opp: opp.abbr } });
    if (round) playCareerGame(app, save, team, opp, index, round);
  };
  const retire = h('button', { class: 'btn' }, 'RETIRE');
  retire.onclick = () => {
    if (!confirm('Retire now? Your career ends here.')) return;
    audio.click();
    retireScreen(app, save);
  };
  f.foot.append(retire, play);
  f.body.append(
    card,
    h(
      'div',
      { class: 'panel volt fill scroll-y' },
      h('h3', {}, 'GAME LOG'),
      h('div', { class: 'kicker', style: 'margin:2px 0 6px' }, `Staked ${platform.format(staked)} · Won ${platform.format(won)} · Next game ~${Math.round(save.minutes * 100)}% of the minutes`),
      save.log.length ? log : h('div', { class: 'muted' }, 'No games yet. The coach has you pencilled in for limited minutes.'),
    ),
    stake.el,
  );
  refresh();
  return { el: f.el, keepReel: true, update: refresh };
}

// ---------------------------------------------------------------------------
// A game

function playCareerGame(app: App, save: CareerSave, team: TeamDef, opp: TeamDef, index: number, round: Round) {
  const player = careerPlayer(save);
  const qlen = store.data.settings.quarterLength;
  app.show(
    gameScreen(app, {
      matchOptions: {
        teams: [team, opp],
        script: scriptForResult(round.hit, Math.abs(team.ovr - opp.ovr), round.id),
        quarterLength: qlen,
        homeIndex: index % 2 === 0 ? 0 : 1,
        seed: `career:${round.id}`,
        career: { player, minutesShare: save.minutes },
      },
      strip: `CAREER GAME ${index + 1} · ${team.abbr} vs ${opp.abbr} · ${roundStrip(round)}`,
      onTick: liveWin(round),
      onFinish: async (r) => {
        const settled = await settleRound(round, r.userWon, r.scores[0]);
        const u = r.match.userAthlete!;
        const s = u.stats;
        const minutesFrac = Math.min(1, r.match.userOnCourtTime / r.match.regulation);
        const graded = gradeGame({ line: s, pos: save.pos, gameIndex: index, minutesFrac, quarterLength: qlen, teamWon: r.userWon });
        const entry: CareerGameLog = { pts: s.pts, ast: s.ast, reb: s.reb, stl: s.stl, blk: s.blk, fgm: s.fgm, fga: s.fga, tpm: s.tpm, tpa: s.tpa, to: s.to, min: minutesFrac, grade: graded.grade, win: round.hit, score: r.scores, opp: opp.abbr, notes: graded.notes, roundId: round.id, stake: round.stake, paid: settled.paid ?? undefined };
        save.log.push(entry);
        save.gamesPlayed = index + 1;
        const prevMinutes = save.minutes;
        save.minutes = nextMinutes(save.minutes, graded.grade);
        store.save();
        const lines = [
          `${s.pts} PTS · ${s.reb} REB · ${s.ast} AST · ${s.stl} STL · ${s.blk} BLK · FG ${s.fgm}/${s.fga} (${pct(s.fgm, s.fga)}) · 3PT ${s.tpm}/${s.tpa} (${pct(s.tpm, s.tpa)}) · ${Math.round(minutesFrac * 100)}% of the minutes`,
          ...graded.notes,
          save.minutes > prevMinutes
            ? `Coach: "You earned more minutes." Next game about ${Math.round(save.minutes * 100)}% of the floor time.`
            : save.minutes < prevMinutes
              ? `Coach: "That's not good enough." Next game about ${Math.round(save.minutes * 100)}% of the floor time.`
              : `Coach: "Keep working." Next game about ${Math.round(save.minutes * 100)}% of the floor time.`,
        ];
        const screen = resultsScreen(app, {
          title: r.userWon ? 'TEAM WIN' : 'TEAM LOSS',
          teams: [team, opp],
          scores: r.scores,
          match: r.match,
          round: settled,
          lines,
          actions: [{ label: 'BACK TO THE LOCKER ROOM', primary: true, onClick: () => app.show(careerScreen(app)) }],
        });
        screen.el.querySelector('.final-strip .title')?.after(h('div', { class: 'grade', style: `color:${GRADE_COLORS[graded.grade]}` }, `GRADE ${GRADES[graded.grade]}`));
        app.show(screen);
      },
    }),
  );
}

/** The end of a career: a send-off and the numbers. Nothing settles here; every game already did. */
function retireScreen(app: App, save: CareerSave) {
  store.data.career = null;
  store.save();
  const team = teamById(save.teamId);
  const wins = save.log.filter((g) => g.win).length;
  const tot = save.log.reduce((a, g) => ({ pts: a.pts + g.pts, reb: a.reb + g.reb, ast: a.ast + g.ast }), { pts: 0, reb: 0, ast: 0 });
  const staked = save.log.reduce((a, g) => a + (g.stake ?? 0), 0);
  const won = save.log.reduce((a, g) => a + (g.paid ?? 0), 0);
  const best = save.log.reduce((a, g) => Math.max(a, g.grade), 0);
  app.show(
    resultsScreen(app, {
      title: 'RETIREMENT',
      teams: [team, team],
      scores: [wins, save.log.length - wins],
      lines: [
        `${fullName(save)} calls it a career after ${save.gamesPlayed} game${save.gamesPlayed === 1 ? '' : 's'}.`,
        `${tot.pts} points · ${tot.reb} rebounds · ${tot.ast} assists · best grade ${save.log.length ? GRADES[best] : '—'}`,
        `Staked ${platform.format(staked)} · Won ${platform.format(won)} across the career.`,
      ],
      actions: [
        { label: 'NEW CAREER', primary: true, onClick: () => app.show(careerScreen(app)) },
        { label: 'MAIN MENU', onClick: () => app.show(menuScreen(app)) },
      ],
    }),
  );
}
