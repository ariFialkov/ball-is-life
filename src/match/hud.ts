import * as THREE from 'three';
import type { Athlete, IconButton, Match, MatchEvent } from './match.ts';
import { audio } from '../engine/audio.ts';
import { formatClock, SHOT_IDEAL } from './match.ts';
import { buttonNames, type Input } from '../engine/input.ts';
import { teamLogoDataUrl } from '../data/logos.ts';
import { streakIconSvg } from './streakIcon.ts';
import { isLight, teamAccent, type TeamDef } from '../data/teams.ts';

export interface HudContext {
  /** Text shown in the top strip (odds, round, contract...). */
  strip: string;
  careerLine?: string;
}

/** DOM overlay for in-game information (score bug, clocks, meter, toasts, control hints). */
export class Hud {
  readonly el: HTMLElement;
  /** Each team's panel on the score bug, its rolling score and the points flash over its name. */
  private teams: { el: HTMLElement; num: HTMLElement; plus: HTMLElement; fouls: HTMLElement; shown: number; fl: number }[] = [];
  private clockEl: HTMLElement;
  private periodEl: HTMLElement;
  private shotEl: HTMLElement;
  private toastEl: HTMLElement;
  /** One shot meter per user. */
  private meters: { el: HTMLElement; label: HTMLElement; state: string }[] = [];
  /** Co-op: the P1 / P2 tags over each player's athlete. */
  private tags: HTMLElement[] = [];
  /** Icon passing: a badge over each teammate's head while the pass button is held (per user). */
  private icons: { el: HTMLElement; key: HTMLElement; name: HTMLElement; athlete: Athlete | null; sig: string }[][] = [];
  private iconsEl!: HTMLElement;
  /** Streak badges over the heads of players on fire or ice cold. */
  private streakEls = new Map<Athlete, HTMLElement>();
  /** The ball handler's name tag, under his ring (with his streak badge when he has one). */
  private holderTag: { el: HTMLElement; name: HTMLElement; sig: string } | null = null;
  private hintEl: HTMLElement;
  private stripEl: HTMLElement;
  private bannerEl: HTMLElement;
  private careerEl: HTMLElement;
  private debugEl: HTMLElement;
  private pauseBtn: HTMLButtonElement;
  private chyronEl: HTMLElement;
  private openEl: HTMLElement;
  private replayEl: HTMLElement;
  private toastTimer = 0;
  private bannerTimer = 0;
  private chyronTimer = 0;
  /** The lower third on screen, and one waiting for a replay to end. */
  private chyronLast: { team: TeamDef; title: string; line: string; seconds: number } | null = null;
  private chyronLater: { team: TeamDef; title: string; line: string; seconds: number } | null = null;
  /** Scoring run tracking for the "on a run" chyron. */
  private run = { team: -1, pts: 0, shown: 0 };
  private tmp = new THREE.Vector3();
  onPause: (() => void) | null = null;
  /** The replay's submit button was pressed. */
  onSubmitReplay: (() => void) | null = null;
  private submitSig = '';

  constructor(root: HTMLElement, match: Match, private camera: THREE.PerspectiveCamera, private input: Input, ctx: HudContext) {
    const t0 = match.opts.teams[0];
    const t1 = match.opts.teams[1];
    this.el = document.createElement('div');
    this.el.className = 'hud';
    // A team's panel: its colour with its logo let into it (big, cropped by the panel, part of the
    // background), its name (which rolls away for a "+3" when it scores), its fouls, and the score.
    const panel = (t: TeamDef, side: 'l' | 'r') => {
      const id = `<div class="sb-id"><div class="sb-roll"><span class="sb-abbr">${t.abbr}</span><span class="sb-plus"></span></div><div class="sb-fouls"><span>FOULS <b>0</b></span><em>BONUS</em></div></div>`;
      const score = `<div class="sb-score"><span class="sb-num"><b>0</b></span></div>`;
      return `<div class="sb-team sb-${side}" style="${teamStyle(t)}"><div class="sb-face"><img class="sb-logo" src="${teamLogoDataUrl(t, 192)}" alt=""><i class="sb-tex"></i><i class="sb-sheen"></i><i class="sb-poss"></i></div>${side === 'l' ? id + score : score + id}</div>`;
    };
    this.el.innerHTML = `
      <div class="hud-bug">
        ${panel(t0, 'l')}
        <div class="sb-mid"><span class="sb-period">1ST</span><span class="sb-clock"></span><span class="sb-shot"></span></div>
        ${panel(t1, 'r')}
      </div>
      <div class="hud-strip"><b>BIL<i>27</i></b><span></span></div>
      <button class="hud-pause" aria-label="Pause">II</button>
      <div class="hud-career"></div>
      <div class="hud-toast"></div>
      <div class="hud-banner"></div>
      <div class="hud-chyron"></div>
      <div class="hud-open"></div>
      <div class="hud-replay"><div class="lb top"></div><div class="lb bot"></div><div class="replay-bug"><b>REPLAY</b><span></span></div><button class="replay-submit" type="button"><kbd></kbd><span></span></button></div>
      <div class="coop-tags"></div>
      <div class="shot-meters"></div>
      <div class="hud-hint"></div>
      <div class="hud-debug"></div>`;
    root.appendChild(this.el);
    const q = (s: string) => this.el.querySelector(s) as HTMLElement;
    this.el.querySelectorAll<HTMLElement>('.sb-team').forEach((el) => this.teams.push({ el, num: el.querySelector('.sb-num') as HTMLElement, plus: el.querySelector('.sb-plus') as HTMLElement, fouls: el.querySelector('.sb-fouls b') as HTMLElement, shown: -1, fl: -1 }));
    this.clockEl = q('.sb-clock');
    this.periodEl = q('.sb-period');
    this.shotEl = q('.sb-shot');
    this.toastEl = q('.hud-toast');
    // Its own layer above the touch controls, so the badges can be tapped over the swipe pad.
    this.iconsEl = document.createElement('div');
    this.iconsEl.className = 'pass-icons';
    root.appendChild(this.iconsEl);
    for (const u of match.users) {
      // Receiver badges: pressing one (mouse or touch) passes to that player while pass is held.
      const row: Hud['icons'][number] = [];
      for (let k = 0; k < 4; k++) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `pass-icon p${u.id + 1}`;
        el.innerHTML = `<span class="pi-key"></span><span class="pi-name"></span>`;
        const slot = { el, key: el.querySelector('.pi-key') as HTMLElement, name: el.querySelector('.pi-name') as HTMLElement, athlete: null as Athlete | null, sig: '' };
        el.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (slot.athlete) match.iconPass(u.id, slot.athlete);
        });
        this.iconsEl.append(el);
        row.push(slot);
      }
      this.icons.push(row);
      const m = document.createElement('div');
      m.className = `shot-meter p${u.id + 1}${match.coop ? ' coop' : ''}`;
      m.innerHTML = `<i class="sm-tag">P${u.id + 1}</i><div class="sm-bar"><div class="sm-good"></div><div class="sm-green"></div><div class="sm-fill"></div><div class="sm-tip"></div></div><div class="sm-label"></div>`;
      q('.shot-meters').append(m);
      this.meters.push({ el: m, label: m.querySelector('.sm-label') as HTMLElement, state: '' });
      if (match.coop) {
        const t = document.createElement('div');
        t.className = `coop-tag p${u.id + 1}`;
        t.innerHTML = `<b>P${u.id + 1}</b><i></i>`;
        q('.coop-tags').append(t);
        this.tags.push(t);
      }
    }
    this.hintEl = q('.hud-hint');
    this.stripEl = q('.hud-strip span');
    this.bannerEl = q('.hud-banner');
    this.careerEl = q('.hud-career');
    this.debugEl = q('.hud-debug');
    this.pauseBtn = q('.hud-pause') as HTMLButtonElement;
    this.chyronEl = q('.hud-chyron');
    this.openEl = q('.hud-open');
    this.replayEl = q('.hud-replay');
    this.pauseBtn.addEventListener('click', () => this.onPause?.());
    q('.replay-submit').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onSubmitReplay?.();
    });
    this.setStrip(ctx.strip);
    this.debugEl.style.display = match.debug ? '' : 'none';
    this.update(0, match, []);
  }

  setStrip(text: string) {
    this.stripEl.textContent = text;
    (this.stripEl.parentElement as HTMLElement).style.display = text ? '' : 'none';
  }

  banner(text: string, seconds = 2.5) {
    audio.ui('slide');
    this.bannerEl.innerHTML = '';
    this.bannerEl.append(slab(text));
    this.bannerEl.classList.add('show');
    this.bannerTimer = seconds;
  }

  /** A full-width broadcast graphic: label over the two teams' logos and the score (and halftime stats). */
  scoreGraphic(match: Match, label: string, seconds: number, stats = false) {
    const [t0, t1] = match.opts.teams;
    const side = (t: TeamDef, pts: number, r: boolean) => `<div class="g-side${r ? ' r' : ''}" style="${teamStyle(t)}"><img src="${teamLogoDataUrl(t, 256)}" alt=""><i class="sb-tex"></i><span class="g-ab">${t.abbr}</span><span class="g-pts">${pts}</span></div>`;
    let html = `<div class="g-label"><span>${label}</span></div><div class="g-score">${side(t0, match.scores[0], false)}${side(t1, match.scores[1], true)}</div>`;
    if (stats) {
      const st = teamStats(match);
      // (The better number of the two is the bright one.)
      const row = (k: string, a: string, b: string) => {
        const d = (parseFloat(a) || 0) - (parseFloat(b) || 0);
        return `<div class="g-row"><span${d > 0 ? ' class="lead"' : ''}>${a}</span><b>${k}</b><span${d < 0 ? ' class="lead"' : ''}>${b}</span></div>`;
      };
      html += `<div class="g-stats">${row('FG%', st[0].fg, st[1].fg)}${row('3PT%', st[0].tp, st[1].tp)}${row('REB', st[0].reb, st[1].reb)}${row('AST', st[0].ast, st[1].ast)}${row('STL', st[0].stl, st[1].stl)}</div>`;
    }
    audio.ui('slide');
    this.bannerEl.innerHTML = `<div class="g-card">${html}</div>`;
    this.bannerEl.classList.add('show');
    this.bannerTimer = seconds;
  }

  /** Lower third: team colour, logo, a name and a line. During a replay it waits for the replay to end (the letterbox would cover it). */
  chyron(team: TeamDef, title: string, line: string, seconds = 3.2) {
    if (this.el.classList.contains('replaying')) {
      this.chyronLater = { team, title, line, seconds };
      return;
    }
    audio.ui('slide', 0.8);
    // A player's number goes on the team plate, over its logo; each figure in the line stands out from its label.
    const no = /^#(\d+)\s+(.*)$/.exec(title);
    const cells = statCells(line)
      .map((c) => `<span>${c.value ? `<b>${c.value}</b> ${c.label}` : c.label}</span>`)
      .join('');
    this.chyronEl.innerHTML = `<div class="ch" style="${teamStyle(team)}"><div class="ch-team"><img src="${teamLogoDataUrl(team, 192)}" alt=""><i class="sb-tex"></i>${no ? `<b>${no[1]}</b>` : ''}</div><div class="ch-txt"><div class="ch-title">${no ? no[2] : title}</div><div class="ch-line">${cells}</div></div></div>`;
    this.chyronEl.classList.remove('show');
    void this.chyronEl.offsetWidth;
    this.chyronEl.classList.add('show');
    this.chyronTimer = seconds;
    this.chyronLast = { team, title, line, seconds };
  }

  /** The pre-game open: TONIGHT, the two teams, the arena. */
  /** A period / final graphic is on screen (replays wait for it). */
  get graphicShowing() {
    return this.bannerTimer > 0;
  }

  showOpen(match: Match, on: boolean) {
    this.el.classList.toggle('opening', on);
    if (!on) {
      this.openEl.classList.remove('show');
      return;
    }
    const [t0, t1] = match.opts.teams;
    const home = match.opts.teams[match.opts.homeIndex ?? 0];
    const team = (t: TeamDef, r: boolean) => `<div class="o-team${r ? ' r' : ''}" style="${teamStyle(t)}"><img src="${teamLogoDataUrl(t, 256)}" alt=""><i class="sb-tex"></i><div class="o-city">${t.city}</div><div class="o-name">${t.name}</div><div class="o-ovr"><b>${t.ovr}</b> OVR</div></div>`;
    this.openEl.innerHTML = `<div class="o-card"><div class="o-top"><span class="o-net">BALL IS LIFE <b>27</b></span><span class="o-kick">TONIGHT · LIVE</span></div><div class="o-teams">${team(t0, false)}<div class="o-vs">VS</div>${team(t1, true)}</div><div class="o-arena">${home.arena.name.toUpperCase()} · ${home.arena.city.toUpperCase()}</div><div class="o-skip">PRESS ANY BUTTON TO SKIP</div></div>`;
    this.openEl.classList.add('show');
    audio.ui('wipe');
  }

  /**
   * The button on a replay that submits it as a highlight: its text (null: no button), whether it
   * is asking, done or off, and the key that presses it (none on touch: it is tapped).
   */
  setReplaySubmit(text: string | null, state: 'ask' | 'done' | 'off' = 'ask', key = '') {
    const sig = `${text}|${state}|${key}`;
    if (sig === this.submitSig) return;
    this.submitSig = sig;
    const el = this.replayEl.querySelector('.replay-submit') as HTMLElement;
    el.className = `replay-submit${text ? ` on ${state}` : ''}`;
    (el.querySelector('kbd') as HTMLElement).textContent = state === 'ask' ? key : state === 'done' ? '✓' : '';
    (el.querySelector('span') as HTMLElement).textContent = text ?? '';
  }

  /** Replay presentation: letterbox and the REPLAY bug with a caption. */
  showReplay(on: boolean, caption = '') {
    const was = this.el.classList.contains('replaying');
    if (on !== was) audio.ui('wipe');
    if (on) {
      this.bannerEl.classList.remove('show');
      this.bannerTimer = 0;
      // A lower third still up goes away for the replay and comes back after it with the time it had left.
      if (!was && this.chyronTimer > 0 && this.chyronLast) {
        this.chyronLater = { ...this.chyronLast, seconds: Math.max(1.6, this.chyronTimer) };
        this.chyronTimer = 0;
        this.chyronEl.classList.remove('show');
      }
    }
    this.replayEl.classList.toggle('show', on);
    (this.replayEl.querySelector('.replay-bug span') as HTMLElement).textContent = caption;
    this.el.classList.toggle('replaying', on);
    // Everything pinned to players on screen (streak badges, the name tag, pass icons) goes with the
    // live picture: the HUD is not updated during a replay, so anything left up would sit frozen over it.
    this.iconsEl.classList.toggle('replaying', on);
    if (on) this.clearWorldTags();
    if (!on && was && this.chyronLater) {
      const c = this.chyronLater;
      this.chyronLater = null;
      this.chyron(c.team, c.title, c.line, c.seconds);
    }
  }

  toast(text: string, color = '#fff') {
    if (!text) return;
    this.toastEl.innerHTML = '';
    this.toastEl.append(slab(text));
    this.toastEl.style.setProperty('--tc', color);
    this.toastEl.classList.remove('show');
    void this.toastEl.offsetWidth;
    this.toastEl.classList.add('show');
    this.toastTimer = 2.2;
  }

  update(dt: number, match: Match, events: MatchEvent[]) {
    digits(this.clockEl, formatClock(match.clock));
    // (The last ten seconds of a period run red.)
    this.clockEl.classList.toggle('late', match.clock <= 10 && match.clock > 0 && match.phase === 'live');
    const period = periodName(match.period);
    if (this.periodEl.textContent !== period) this.periodEl.textContent = period;
    digits(this.shotEl, String(Math.max(0, Math.ceil(match.shotClock))));
    this.shotEl.classList.toggle('warn', match.shotClock < 5 && match.phase === 'live');
    const live = match.phase === 'live' || match.phase === 'inbound';
    this.teams.forEach((t, i) => {
      if (match.scores[i] !== t.shown) this.setScore(i, match.scores[i]);
      t.el.classList.toggle('has', live && match.possession === i);
      // In the bonus: the other team has used up its fouls this period (every foul is two shots now).
      t.el.classList.toggle('bonus', match.teamFouls[1 - i] >= match.bonusAt);
      if (match.teamFouls[i] !== t.fl) t.fouls.textContent = String((t.fl = match.teamFouls[i]));
    });
    for (const e of events) {
      const t0 = match.opts.teams[0];
      const t1 = match.opts.teams[1];
      const team = e.team === 0 ? t0 : t1;
      const color = team.colors.primary;
      if (e.type === 'score' || e.type === 'steal' || e.type === 'block' || e.type === 'dunk' || e.type === 'assist' || e.type === 'shotclock' || e.type === 'oob' || e.type === 'tip' || e.type === 'sub' || e.type === 'turnover' || e.type === 'foul' || e.type === 'ft') {
        if (e.text) this.toast(e.text, e.type === 'score' || e.type === 'dunk' || e.type === 'steal' || e.type === 'block' ? color : e.type === 'foul' ? '#ffd23f' : '#fff');
      }
      // Lower thirds: the scorer's line, scoring runs, defensive plays.
      if (e.type === 'score' && e.athlete) {
        const a = e.athlete;
        const st = a.stats;
        if (this.run.team === e.team) this.run.pts += e.points ?? 2;
        else this.run = { team: e.team, pts: e.points ?? 2, shown: 0 };
        if (this.run.pts >= 7 && this.run.pts - this.run.shown >= 4) {
          this.run.shown = this.run.pts;
          this.chyron(team, `${team.abbr} ON A ${this.run.pts}-0 RUN`, `${team.city.toUpperCase()} ${team.name.toUpperCase()} · ${match.scores[e.team]}-${match.scores[1 - e.team]}`);
        } else {
          this.chyron(team, `#${a.def.number} ${a.def.name.toUpperCase()}`, `${st.pts} PTS · ${st.fgm}/${st.fga} FG${st.tpa ? ` · ${st.tpm}/${st.tpa} 3PT` : ''}${st.fta ? ` · ${st.ftm}/${st.fta} FT` : ''}${st.ast ? ` · ${st.ast} AST` : ''}`);
        }
      }
      if ((e.type === 'steal' || e.type === 'block') && e.athlete) {
        const a = e.athlete;
        this.chyron(team, `#${a.def.number} ${a.def.name.toUpperCase()}`, `${a.stats.stl} STL · ${a.stats.blk} BLK · ${a.stats.reb} REB`, 2.6);
      }
      if (e.type === 'streak' && e.athlete) {
        // On fire / ice cold: a toast in the streak's own colour, and his line.
        const a = e.athlete;
        const hot = e.streak === 'hot';
        const cold = e.streak === 'cold';
        this.toast(e.text, hot ? '#ff7a1a' : cold ? '#7fd3ff' : '#ffffff');
        if (hot || cold) {
          const st = a.stats;
          this.chyron(team, `#${a.def.number} ${a.def.name.toUpperCase()} · ${hot ? 'ON FIRE' : 'ICE COLD'}`, `${st.fgm}/${st.fga} FG · ${hot ? `${a.streak.made} STRAIGHT` : 'SHOOTING SLUMP'} · ${hot ? 'SHOOTING UP' : 'SHOOTING DOWN'}`, 3);
        }
      }
      if (e.type === 'period') this.scoreGraphic(match, e.text, e.text === 'HALFTIME' ? 4.5 : 3, e.text === 'HALFTIME');
      if (e.type === 'end') this.scoreGraphic(match, 'FINAL', 3.5, true);
    }
    if (this.chyronTimer > 0) {
      this.chyronTimer -= dt;
      if (this.chyronTimer <= 0) this.chyronEl.classList.remove('show');
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.remove('show');
    }
    this.updateMeters(match);
    // Control hints.
    const s = this.input.state;
    const ib = match.inbound;
    const inbounding = !!ib && match.phase !== 'live' && ib.manual && match.controlled === ib.inbounder;
    const withBall = match.phase === 'live' && !!match.holder && match.holder === match.controlled;
    const offense = match.possession === 0;
    const names = buttonNames(s);
    const ft = match.ft;
    const atLine = !!ft && ft.shooter === match.controlled;
    let hint = '';
    if (match.coop) hint = this.coopHints(match);
    else if (names && match.opts.userControlled && match.controlled) {
      const choosing = !!match.users[0].passIcons;
      const kind = match.users[0].iconKind;
      const held = names[match.users[0].iconHeld];
      if (atLine && ft) hint = `Free throw ${ft.index + 1} of ${ft.total} · hold <b>${names.a}</b> (or pull <b>${names.skill}</b> ${names.skill === 'ARROWS' ? '↓' : 'down'}) and let go at the top`;
      else if (ft) hint = `Free throws · ${ft.shooter.def.last.toUpperCase()} ${ft.index + 1} of ${ft.total}`;
      else if (choosing && kind === 'pick') hint = `Press a teammate's button to call him for the screen · let go of <b>${held}</b> to cancel`;
      else if (choosing) hint = `Press a teammate's button to ${kind === 'bounce' ? 'bounce it' : 'pass'} to him · let go of <b>${held}</b> to cancel`;
      else if (inbounding) hint = `<b>${names.b}</b> Inbound pass · <b>${names.x}</b> Bounce (hold either: choose who) · <b>${names.y}</b> Lob · aim with the stick`;
      else if (withBall) hint = `<b>${names.a}</b> Shoot (tap: pump fake) · <b>${names.b}</b> Pass · <b>${names.x}</b> Bounce (hold either: choose who) · <b>${names.y}</b> Lob · <b>${names.skill}</b> Moves (pull ${names.skill === 'ARROWS' ? '↓' : 'down'}: jumper, tap: fake) · <b>${names.pick}</b> Call screen (hold: choose who) · <b>${names.sprint}</b> Sprint`;
      else if (offense) hint = `<b>${names.b}</b> Call for the ball · <b>${names.pick}</b> Set screen (stand still) · <b>${names.y}</b> Rebound · <b>${names.sprint}</b> Sprint`;
      else hint = `<b>${names.a}</b> Steal · <b>${names.y}</b> Block · <b>${names.b}</b> Switch · <b>${names.sprint}</b> Sprint`;
    }
    if (this.hintEl.innerHTML !== hint) this.hintEl.innerHTML = hint;
    // Career panel.
    if (match.opts.career && match.userAthlete) {
      const u = match.userAthlete;
      const st = u.stats;
      const mom = match.nextMoment;
      this.careerEl.style.display = '';
      this.careerEl.innerHTML = `<b>${u.def.first.toUpperCase()} ${u.def.last.toUpperCase()}</b> ${st.pts} PTS · ${st.reb} REB · ${st.ast} AST · ${st.stl} STL · ${st.blk} BLK · ${st.fgm}/${st.fga} FG${match.userOnCourt ? '' : mom ? ' · <i>on the bench</i>' : ''}`;
    } else this.careerEl.style.display = 'none';
    if (match.debug && match.director?.lastMods) {
      const d = match.director.lastMods;
      this.debugEl.textContent = `t=${match.t01.toFixed(2)} margin=${match.margin} target=${d.targetMargin.toFixed(1)} err=${d.error.toFixed(1)} user×${d.userShot.toFixed(2)} opp×${d.oppShot.toFixed(2)} force=${d.force.toFixed(2)}${d.forceDir} feed=${d.feedUser.toFixed(2)} ${match.phase}`;
    }
  }

  /**
   * A team's score changes. A basket (one to four points) rolls the new number in from below, runs a
   * light across the panel and puts "+3" where the team's name was for a moment; anything else (the
   * start, a simulated stretch) is just written.
   */
  private setScore(i: number, value: number) {
    const t = this.teams[i];
    const by = t.shown < 0 ? 0 : value - t.shown;
    t.shown = value;
    const old = t.num.lastElementChild as HTMLElement;
    if (by < 1 || by > 4 || this.el.classList.contains('replaying')) {
      old.textContent = String(value);
      return;
    }
    for (const stale of Array.from(t.num.children)) if (stale !== old) stale.remove();
    const now = document.createElement('b');
    now.textContent = String(value);
    now.className = 'in';
    old.className = 'out';
    now.addEventListener('animationend', () => {
      old.remove();
      now.className = '';
    });
    t.num.append(now);
    t.plus.textContent = `+${by}`;
    t.el.classList.remove('pop', 'p1', 'p2', 'p3', 'p4');
    void t.el.offsetWidth;
    t.el.classList.add('pop', `p${by}`);
  }

  destroy() {
    this.el.remove();
    this.iconsEl.remove();
    this.streakEls.clear();
  }

  /** Screen position of a world point (null when it is behind the camera). */
  /** Like `screen`, but a point behind the camera lands on the bottom edge, on its side of the screen. */
  private screenOrBehind(x: number, y: number, z: number): [number, number] {
    const p = this.tmp.set(x, y, z).project(this.camera);
    if (p.z <= 1) return [(p.x * 0.5 + 0.5) * window.innerWidth, (-p.y * 0.5 + 0.5) * window.innerHeight];
    // Behind: the projection comes out mirrored through the centre.
    return [(-p.x * 0.5 + 0.5) * window.innerWidth, window.innerHeight * 2];
  }

  private screen(x: number, y: number, z: number): [number, number] | null {
    const p = this.tmp.set(x, y, z).project(this.camera);
    if (p.z > 1) return null;
    return [(p.x * 0.5 + 0.5) * window.innerWidth, (-p.y * 0.5 + 0.5) * window.innerHeight];
  }

  /**
   * The shot meter: a slim skewed bar beside the shooter that fills while the button is held. The
   * bright band is the green window (the same maths as the release), the faint band around it is a
   * good release. It freezes where the button was let go, then grades the shot: a green release
   * flashes the whole meter green, otherwise it reads GOOD, EARLY or LATE.
   */
  private updateMeters(match: Match) {
    const FULL = 0.6;
    const replaying = this.el.classList.contains('replaying') || this.el.classList.contains('opening');
    match.users.forEach((u, i) => {
      const mt = this.meters[i];
      const m = u.meter;
      const a = u.athlete;
      const show = !!a && !replaying && (m.active || (m.quality !== null && match.time - m.endedAt < 1.1));
      mt.el.classList.toggle('on', show);
      if (!show || !a) return;
      const at = this.screen(a.pos.x, 2.0, a.pos.z);
      if (at) mt.el.style.transform = `translate3d(${(at[0] + 34).toFixed(1)}px, ${(at[1] - 52).toFixed(1)}px, 0)`;
      const w = m.win;
      const pct = (t: number) => `${(Math.min(1, Math.max(0, t / FULL)) * 100).toFixed(2)}%`;
      const st = mt.el.style;
      // The green band is the shot's own green window (narrow, and narrower for harder shots).
      st.setProperty('--g0', pct(SHOT_IDEAL - m.greenW));
      st.setProperty('--g1', pct(SHOT_IDEAL + m.greenW));
      st.setProperty('--k0', pct(SHOT_IDEAL - 0.35 * w));
      st.setProperty('--k1', pct(SHOT_IDEAL + 0.35 * w));
      const r = m.release ?? (m.active ? m.t : 0.9);
      st.setProperty('--f', pct(r));
      let state: string;
      if (m.active) state = Math.abs(r - SHOT_IDEAL) <= m.greenW ? 'live in-green' : 'live';
      else {
        const q = m.quality ?? 0;
        state = m.green ? 'done g-green' : q > 0.65 ? 'done g-good' : 'done g-off';
        mt.label.textContent = m.green ? 'GREEN' : q > 0.65 ? 'GOOD' : r < SHOT_IDEAL ? 'EARLY' : 'LATE';
      }
      if (state !== mt.state) {
        mt.el.classList.remove('live', 'in-green', 'done', 'g-green', 'g-good', 'g-off');
        mt.el.classList.add(...state.split(' '));
        if (state === 'live') mt.label.textContent = '';
        mt.state = state;
      }
    });
    // Co-op name tags over each person's player.
    match.users.forEach((u, i) => {
      const tag = this.tags[i];
      if (!tag) return;
      const a = u.athlete;
      const at = a && a.onCourt && !replaying ? this.screen(a.pos.x, a.def.height + 0.42, a.pos.z) : null;
      tag.style.opacity = at ? '1' : '0';
      if (at) tag.style.transform = `translate3d(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px, 0) translate(-50%, -100%)`;
    });
    this.updatePassIcons(match, replaying);
    this.updateStreakTags(match, replaying);
  }

  /** Takes down the streak badges and the name tag (they are put back by the next update that wants them). */
  clearWorldTags() {
    for (const el of this.streakEls.values()) el.remove();
    this.streakEls.clear();
    this.holderTag?.el.classList.remove('on');
  }

  /**
   * The ball handler's name tag sits under his ring (number and name); anyone on a streak, the ball
   * handler included, has his on-fire or ice-cold badge floating over his head.
   */
  private updateStreakTags(match: Match, replaying: boolean) {
    const cam = this.camera.position;
    const holder = !replaying && (match.phase === 'live' || match.phase === 'inbound') ? match.holder : null;
    // The tag: just under the ring on screen (the ring's edge nearest the camera).
    if (!this.holderTag) {
      const el = document.createElement('div');
      el.className = 'holder-tag';
      const name = document.createElement('span');
      name.className = 'ht-name';
      el.append(name);
      this.iconsEl.append(el);
      this.holderTag = { el, name, sig: '' };
    }
    const tag = this.holderTag;
    const at = holder && holder.onCourt ? this.underRing(holder, cam) : null;
    tag.el.classList.toggle('on', !!at);
    if (holder && at) {
      const sig = `${holder.def.number}|${holder.def.last}`;
      if (sig !== tag.sig) {
        tag.sig = sig;
        tag.name.textContent = `${holder.def.number} ${holder.def.last.toUpperCase()}`;
      }
      tag.el.style.transform = `translate3d(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px, 0) translate(-50%, 0)`;
    }
    // Badges over heads.
    const want = new Set<Athlete>();
    if (!replaying && match.phase !== 'end') {
      for (const a of match.athletes) {
        if (!a.onCourt || !a.streak.state) continue;
        // (A pass badge over him has the spot: it is only up for a moment.)
        if (match.users.some((u) => u.passIcons?.some((i) => i.athlete === a))) continue;
        want.add(a);
      }
    }
    for (const [a, el] of this.streakEls) {
      if (!want.has(a)) {
        el.remove();
        this.streakEls.delete(a);
      }
    }
    for (const a of want) {
      const st = a.streak.state!;
      let el = this.streakEls.get(a);
      if (!el || !el.classList.contains(st)) {
        el?.remove();
        el = document.createElement('div');
        el.className = `streak-ico head ${st}`;
        el.innerHTML = streakIconSvg(st);
        this.iconsEl.append(el);
        this.streakEls.set(a, el);
      }
      const p = this.screen(a.pos.x, a.def.height + 0.32 + a.char.airHeight, a.pos.z);
      el.style.opacity = p ? '1' : '0';
      if (p) el.style.transform = `translate3d(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  /** The screen point just below a player's ring: its edge nearest the camera. */
  private underRing(a: Athlete, cam: THREE.Vector3): [number, number] | null {
    const dx = cam.x - a.pos.x;
    const dz = cam.z - a.pos.z;
    const l = Math.hypot(dx, dz) || 1;
    const p = this.screen(a.pos.x + (dx / l) * 0.62, 0, a.pos.z + (dz / l) * 0.62);
    return p ? [p[0], p[1] + 4] : null;
  }

  /** Icon passing: the receiver buttons over each teammate's head, in the device's own button names. */
  private updatePassIcons(match: Match, replaying: boolean) {
    match.users.forEach((u, i) => {
      const row = this.icons[i];
      const list = !replaying && u.passIcons ? u.passIcons : [];
      const st = match.coop ? this.input.players[u.id] : this.input.state;
      const names = buttonNames(st);
      const dev = st.lastDevice === 'gamepad' ? (st.gamepadType === 'ps' ? 'ps' : 'xbox') : names ? 'kb' : 'touch';
      // Where each badge goes. Off camera it is pinned to the nearest screen edge (it still shows who
      // is where); badges pinned to the same stretch of edge are spread out so none hides another.
      const raws = row.map((_, k) => {
        const a = list[k]?.athlete;
        return a && a.onCourt ? this.screenOrBehind(a.pos.x, a.def.height + 0.38, a.pos.z) : null;
      });
      const spots = raws.map((r) => (r ? ([clamp(r[0], 44, window.innerWidth - 44), clamp(r[1], 84, window.innerHeight - 70)] as [number, number]) : null));
      const pinned = spots.map((p, k) => ({ p, k })).filter((e) => e.p && (e.p[0] !== raws[e.k]![0] || e.p[1] !== raws[e.k]![1])) as { p: [number, number]; k: number }[];
      pinned.sort((x, y) => x.p[0] - y.p[0] || x.p[1] - y.p[1]);
      for (let j = 1; j < pinned.length; j++) {
        const prev = pinned[j - 1].p;
        const cur = pinned[j].p;
        if (Math.abs(cur[1] - prev[1]) < 44 && cur[0] - prev[0] < 70) cur[0] = prev[0] + 70;
      }
      // Pushed off the right side: slide that run back left.
      let maxX = window.innerWidth - 44;
      for (let j = pinned.length - 1; j >= 0; j--) {
        const cur = pinned[j].p;
        if (j < pinned.length - 1 && Math.abs(cur[1] - pinned[j + 1].p[1]) >= 44) maxX = window.innerWidth - 44;
        if (cur[0] > maxX) cur[0] = maxX;
        maxX = cur[0] - 70;
      }
      row.forEach((slot, k) => {
        const ic = list[k];
        const a = ic?.athlete;
        const raw = raws[k];
        const at = spots[k];
        if (!ic || !a || !at) {
          if (slot.athlete) {
            slot.el.classList.remove('on');
            slot.athlete = null;
            slot.sig = ''; // re-shown (and re-labelled) next time
          }
          return;
        }
        slot.athlete = a;
        const key = names ? names[ic.button as IconButton] : `#${a.def.number}`;
        const sig = `${key}|${dev}|${ic.button}|${a.def.last}|${u.iconKind}`;
        if (sig !== slot.sig) {
          slot.sig = sig;
          slot.key.textContent = key;
          slot.name.textContent = a.def.last.toUpperCase();
          slot.el.className = `pass-icon p${u.id + 1} b-${ic.button} d-${dev} k-${u.iconKind}`;
        }
        slot.el.classList.add('on');
        slot.el.classList.toggle('edge', !!raw && (raw[0] !== at[0] || raw[1] !== at[1]));
        slot.el.style.transform = `translate3d(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px, 0) translate(-50%, -100%)`;
      });
    });
  }

  /** Co-op: a short context line per player, in their own device's button names. */
  private coopHints(match: Match): string {
    return match.users
      .map((u) => {
        const n = buttonNames(this.input.players[u.id]);
        const a = u.athlete;
        if (!n || !a) return '';
        const ib = match.inbound;
        let line: string;
        if (match.ft && match.ft.shooter === a) line = `Free throw ${match.ft.index + 1} of ${match.ft.total} · hold <b>${n.a}</b>, let go at the top`;
        else if (ib && match.phase !== 'live' && ib.manual && a === ib.inbounder) line = `<b>${n.b}</b> Inbound · <b>${n.y}</b> Lob`;
        else if (u.passIcons) line = `Press a teammate's button · let go of <b>${n[u.iconHeld]}</b> to cancel`;
        else if (match.holder === a) line = `<b>${n.a}</b> Shoot (tap: fake) · <b>${n.b}</b> Pass (hold: choose) · <b>${n.y}</b> Lob · <b>${n.skill}</b> Moves`;
        else if (match.possession === 0) line = `<b>${n.b}</b> Call for it · <b>${n.pick}</b> Screen · <b>${n.sprint}</b> Sprint`;
        else line = `<b>${n.a}</b> Steal · <b>${n.y}</b> Block · <b>${n.b}</b> Switch`;
        return `<span class="ph"><i class="ptag p${u.id + 1}">P${u.id + 1}</i> ${line}</span>`;
      })
      .join('');
  }
}

/** A team's colours for a panel: its colour, its brighter one for glows, the ink that reads on it. */
export function teamStyle(t: TeamDef): string {
  const light = isLight(t.colors.primary);
  // (--wm: how strongly the logo shows in the colour: less on a light one, where it would go dark under the lettering.)
  return `--c:${t.colors.primary};--c2:${t.colors.secondary};--a:${teamAccent(t)};--tt:${light ? '#05070f' : '#ffffff'};--wm:${light ? 0.36 : 0.66}`;
}

/**
 * Writes a clock: every figure in a cell of its own width, so the numbers do not shuffle sideways
 * as they change.
 */
function digits(el: HTMLElement, text: string) {
  if (el.dataset.t === text) return;
  el.dataset.t = text;
  el.innerHTML = Array.from(text, (ch) => (ch >= '0' && ch <= '9' ? `<i>${ch}</i>` : `<s>${ch}</s>`)).join('');
}

/** What the score bug calls a period: 1ST to 4TH, then OT, OT2... */
export function periodName(period: number): string {
  return period <= 4 ? ['1ST', '2ND', '3RD', '4TH'][Math.max(1, period) - 1] : period === 5 ? 'OT' : `OT${period - 4}`;
}

/** A lower third's line ("21 PTS · 8/12 FG · ON FIRE") as cells: the figure each one opens with, and its label. */
export function statCells(line: string): { value: string; label: string }[] {
  return line.split(' · ').map((c) => {
    const v = /^([\d/.+-]*\d[\d/.+-]*)\s+(.*)$/.exec(c);
    return v ? { value: v[1], label: v[2] } : { value: '', label: c };
  });
}

/** A broadcast plate around a line of text. */
function slab(text: string): HTMLElement {
  const d = document.createElement('div');
  d.className = 'slab';
  const sp = document.createElement('span');
  sp.textContent = text;
  d.append(sp);
  return d;
}

function teamStats(match: Match) {
  return [0, 1].map((t) => {
    const s = match.athletes.filter((a) => a.team === t).reduce((x, a) => ({ fgm: x.fgm + a.stats.fgm, fga: x.fga + a.stats.fga, tpm: x.tpm + a.stats.tpm, tpa: x.tpa + a.stats.tpa, reb: x.reb + a.stats.reb, ast: x.ast + a.stats.ast, stl: x.stl + a.stats.stl }), { fgm: 0, fga: 0, tpm: 0, tpa: 0, reb: 0, ast: 0, stl: 0 });
    const pct = (m: number, a: number) => (a ? `${Math.round((m / a) * 100)}%` : '—');
    return { fg: pct(s.fgm, s.fga), tp: pct(s.tpm, s.tpa), reb: String(s.reb), ast: String(s.ast), stl: String(s.stl) };
  });
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}
