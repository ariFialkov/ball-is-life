import { App, h, type Screen } from '../../app/app.ts';
import { store, type CareerGameLog, type CareerSave, type RoundRecord } from '../../app/store.ts';
import { TEAMS, teamById, makeCareerPlayer, type Position, type TeamDef } from '../../data/teams.ts';
import { ART, frame, logoImg, stakePanel, teamCard } from '../common.ts';
import { gameScreen } from './game.ts';
import { resultsScreen } from './results.ts';
import { menuScreen } from './menu.ts';
import { audio } from '../../engine/audio.ts';
import { Rng } from '../../core/rng.ts';
import { scriptForResult } from '../../core/script.ts';
import { GRADES, gradeGame, nextMinutes } from '../../career/progress.ts';
import { platform, type Round } from '../../platform/rollerz.ts';
import { matchupChance } from '../../platform/lines.ts';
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

// ---------------------------------------------------------------------------
// Create a player

function createScreen(app: App): Screen {
  const f = frame({ title: 'MY CAREER', kicker: 'CREATE YOUR PLAYER', onBack: () => app.show(menuScreen(app)), split: true });
  let team: TeamDef = teamById(store.data.favTeam);
  let pos: Position = 'PG';
  app.showTeam(team);
  const first = h('input', { type: 'text', placeholder: 'First name', maxlength: '14', value: store.data.playerFirst ?? '', autocomplete: 'off' }) as HTMLInputElement;
  const last = h('input', { type: 'text', placeholder: 'Last name', maxlength: '16', value: store.data.playerLast ?? '', autocomplete: 'off' }) as HTMLInputElement;
  const hint = h('div', { class: 'muted desc', style: 'font-size:12px' }, 'Both names are required: they go on your jersey, the box score and every call.');
  const posRow = h('div', { class: 'toggle' });
  const renderPos = () => {
    posRow.innerHTML = '';
    for (const p of ['PG', 'SG', 'SF', 'PF', 'C'] as Position[]) {
      const b = h('button', { class: `btn small${p === pos ? ' active' : ''}` }, p);
      b.onclick = () => {
        audio.click();
        pos = p;
        renderPos();
      };
      posRow.append(b);
    }
  };
  renderPos();
  const grid = h('div', { class: 'grid' });
  const sign = h('button', { class: 'btn primary', 'data-nav-advance': '' }, 'SIGN ROOKIE CONTRACT');
  const valid = () => first.value.trim().length >= 1 && last.value.trim().length >= 2;
  const refresh = () => {
    (sign as HTMLButtonElement).disabled = !valid();
    hint.style.color = valid() ? '' : '#ffd166';
  };
  first.oninput = refresh;
  last.oninput = refresh;
  const render = () => {
    grid.innerHTML = '';
    for (const t of TEAMS) {
      const c = teamCard(t, t === team);
      c.onclick = () => {
        audio.click();
        team = t;
        store.data.favTeam = t.id;
        store.save();
        app.showTeam(t);
        render();
      };
      grid.append(c);
    }
    refresh();
  };
  sign.onclick = () => {
    if (!valid()) return;
    audio.click();
    const f = cap(first.value.trim());
    const l = cap(last.value.trim());
    store.data.playerFirst = f;
    store.data.playerLast = l;
    store.data.playerName = `${f} ${l}`;
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const save: CareerSave = { id, playerName: `${f} ${l}`, first: f, last: l, pos, teamId: team.id, gamesPlayed: 0, log: [], minutes: 0.4 };
    store.data.career = save;
    store.save();
    app.show(hubScreen(app, save));
  };
  f.body.append(
    h('div', { class: 'panel' }, h('h3', {}, 'YOUR PLAYER'), h('div', { class: 'row nowrap' }, h('div', { class: 'grow' }, first), h('div', { class: 'grow' }, last)), h('div', { class: 'row', style: 'margin-top:6px' }, posRow, hint)),
    h('div', { class: 'title mid' }, 'CHOOSE YOUR TEAM'),
    grid,
    h(
      'div',
      { class: 'panel gold' },
      h('h3', { class: 'opt' }, 'THE CAREER'),
      h('div', { class: 'muted desc', style: 'font-size:var(--fs-s);margin-bottom:6px' }, 'Start on the bench, get subbed in for your moments. Stake each game from the locker room: a team win pays at that matchup\'s odds. Every game is graded on what you do, and good grades earn you minutes.'),
    ),
  );
  f.foot.append(sign);
  render();
  return { el: f.el };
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
  const f = frame({ title: 'THE LOCKER ROOM', kicker: 'MY CAREER', onBack: () => app.show(menuScreen(app)) });
  const team = teamById(save.teamId);
  const player = makeCareerPlayer(save.first, save.last, save.pos);
  const played = save.log.filter((g) => !g.notes.includes('Settled after a reload'));
  const tot = played.reduce(
    (a, g) => ({ pts: a.pts + g.pts, ast: a.ast + g.ast, reb: a.reb + g.reb, stl: a.stl + g.stl, blk: a.blk + g.blk, fgm: a.fgm + g.fgm, fga: a.fga + g.fga, tpm: a.tpm + g.tpm, tpa: a.tpa + g.tpa }),
    { pts: 0, ast: 0, reb: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0 },
  );
  const n = Math.max(1, played.length);
  const staked = save.log.reduce((a, g) => a + (g.stake ?? 0), 0);
  const won = save.log.reduce((a, g) => a + (g.paid ?? 0), 0);
  const jersey = h('div', { class: 'hub-jersey' });
  jersey.innerHTML = ART.jersey(String(player.number), team.colors.primary);
  const card = h(
    'div',
    { class: 'panel hub-card', style: `--c:${team.colors.primary}` },
    h(
      'div',
      { class: 'row between nowrap' },
      h('div', { class: 'row nowrap' }, logoImg(team, 64), jersey, h('div', {}, h('div', { class: 'kicker' }, `${team.city} ${team.name}`), h('div', { class: 'title big' }, fullName(save)), h('div', { class: 'muted', style: 'font-size:var(--fs-s)' }, `${save.pos} · ${player.height.toFixed(2)}m · ${player.ratings.ovr} OVR · AGE ${player.age + save.gamesPlayed} · GAME ${save.gamesPlayed + 1}`))),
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
  const lineFor = () => platform.lineFor(matchupChance(team.ovr, opp.ovr));
  const stake = stakePanel({ label: `STAKE ON GAME ${save.gamesPlayed + 1} · ${team.abbr} vs ${opp.abbr}`, line: lineFor(), onChange: () => refresh() });
  const play = h('button', { class: 'btn primary' }, `PLAY GAME ${save.gamesPlayed + 1} VS ${opp.abbr}`);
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
    h('div', { class: 'panel gold' }, stake.el),
  );
  refresh();
  return { el: f.el, keepReel: true, update: refresh };
}

// ---------------------------------------------------------------------------
// A game

function playCareerGame(app: App, save: CareerSave, team: TeamDef, opp: TeamDef, index: number, round: Round) {
  const player = makeCareerPlayer(save.first, save.last, save.pos);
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
