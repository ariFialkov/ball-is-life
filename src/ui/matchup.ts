import { h, captainOf } from '../app/app.ts';
import type { Input } from '../engine/input.ts';
import { TEAMS, teamAccent, type PlayerDef, type TeamDef } from '../data/teams.ts';
import { teamLogoDataUrl } from '../data/logos.ts';
import { audio } from '../engine/audio.ts';
import { arrow, teamRatings, teamVars } from './common.ts';
import { fx } from './fx.ts';

/**
 * The pieces of a matchup screen: a team picker for each side of the screen (arrows, a swipe, the
 * row of crests, or a controller), with the team's captain standing in 3D behind it, and the two
 * line-ups compared in the middle.
 */

/** One side of a matchup screen: a tag, a plate between two arrows, room for the 3D player, a caption and a row of chips. */
export interface SideFrame {
  el: HTMLElement;
  plate: HTMLElement;
  cap: HTMLElement;
  chips: HTMLElement;
  /** Fills the plate; `dir` slides it in from the right (1) or the left (-1). */
  fill(dir: number, ...children: (string | Node)[]): void;
  /** Marks the side the keyboard or the controller is on. */
  focus(on: boolean): void;
}

/**
 * The frame of one side. With `onStep` it is a carousel: the arrows, a swipe across the side, and
 * (where the menus' own focus is in use) left and right on the plate all ask for the next (1) or
 * the previous (-1) entry. Without it the side only shows something.
 */
export function sideFrame(o: { side: 'a' | 'b'; tag: string; onStep?: (d: number) => void; first?: boolean }): SideFrame {
  const plate = h('div', { class: 'mu-plate', ...(o.onStep ? { 'data-nav': '', 'data-nav-step': '', ...(o.first ? { 'data-nav-default': '' } : {}) } : {}) });
  const cap = h('div', { class: 'mu-cap' });
  const chips = h('div', { class: 'mu-crests', 'data-nav-skip': '' });
  const step = o.onStep;
  const btn = (d: number) => {
    const b = h('button', { class: `mu-arrow ${d < 0 ? 'prev' : 'next'}`, 'aria-label': d < 0 ? 'Previous' : 'Next', 'data-nav-skip': '' }, arrow(d < 0 ? 'left' : 'right'));
    b.onclick = () => step?.(d);
    return b;
  };
  const el = h('div', { class: `mu-side ${o.side}${step ? '' : ' still'}` }, h('div', { class: 'mu-tag' }, o.tag), h('div', { class: 'mu-pick' }, ...(step ? [btn(-1), plate, btn(1)] : [plate])), h('div', { class: 'mu-gap' }), cap, chips);
  if (step) {
    plate.addEventListener('navstep', (e) => step((e as CustomEvent<number>).detail));
    // A swipe across the side turns the carousel, the way the arrows do.
    let downX: number | null = null;
    el.addEventListener('pointerdown', (e) => {
      downX = (e.target as HTMLElement).closest('button, input, .mu-crest') ? null : e.clientX;
    });
    el.addEventListener('pointerup', (e) => {
      if (downX === null) return;
      const dx = e.clientX - downX;
      downX = null;
      if (Math.abs(dx) > 36) step(dx < 0 ? 1 : -1);
    });
    el.addEventListener('pointercancel', () => (downX = null));
  }
  return {
    el,
    plate,
    cap,
    chips,
    fill(dir, ...children) {
      plate.classList.remove('from-r', 'from-l');
      plate.innerHTML = '';
      plate.append(...children);
      // Restart the slide.
      void plate.offsetWidth;
      if (dir) plate.classList.add(dir > 0 ? 'from-r' : 'from-l');
    },
    focus(on) {
      el.classList.toggle('kb', on);
    },
  };
}

export interface SidePicker {
  el: HTMLElement;
  /** Shows a team; `dir` is the way it came in (-1 from the left, 1 from the right, 0 for no slide). */
  set(team: TeamDef, dir?: number): void;
  focus(on: boolean): void;
}

/**
 * One side's team picker. `onStep` asks for the next (1) or previous (-1) team; `onPick` for one
 * team outright (the crest row).
 */
export function sidePicker(o: { side: 'a' | 'b'; tag: string; onStep: (d: number) => void; onPick: (t: TeamDef) => void; disabled?: () => TeamDef | null }): SidePicker {
  const f = sideFrame(o);
  return {
    el: f.el,
    set(team, dir = 0) {
      f.el.setAttribute('style', teamVars(team));
      const c = captainOf(team);
      f.fill(
        dir,
        h('img', { src: teamLogoDataUrl(team, 192), alt: '' }),
        h('div', { class: 'mu-id' }, h('div', { class: 'mu-city' }, team.city), h('div', { class: `mu-name${team.name.length > 8 ? ' xl' : team.name.length > 6 ? ' long' : ''}` }, team.name), h('div', { class: 'mu-sub' }, `${team.ovr} OVR`)),
        h('div', { class: 'mu-ovr' }, h('b', {}, String(team.ovr)), h('span', {}, 'OVR')),
      );
      f.cap.innerHTML = '';
      f.cap.append(h('b', {}, String(c.number)), h('div', {}, h('span', {}, c.name), h('i', {}, `CAPTAIN · ${c.pos} · ${c.ratings.ovr} OVR`)));
      f.chips.innerHTML = '';
      const off = o.disabled?.() ?? null;
      for (const t of TEAMS) {
        const b = h('button', { class: `mu-crest${t === team ? ' on' : ''}`, title: `${t.city} ${t.name}`, style: `--ca:${teamAccent(t)}`, ...(t === off ? { disabled: '' } : {}) }, h('img', { src: teamLogoDataUrl(t, 64), alt: t.name }));
        b.onclick = () => o.onPick(t);
        f.chips.append(b);
      }
    },
    focus: f.focus,
  };
}

/** How long a name is, as the plate's type size: long names are set smaller. */
export function nameSize(name: string): string {
  return name.length > 8 ? ' xl' : name.length > 6 ? ' long' : '';
}

/** Two sets of numbers as bars growing out from the middle: `rows` are [label, left, right]. */
export function duel(rows: [string, number, number][], left: TeamDef, rightColor: string): HTMLElement {
  const el = h('div', { class: 'mu-duel' });
  const w = (v: number) => `${Math.max(6, Math.min(100, ((v - 50) / 49) * 100))}%`;
  for (const [label, a, b] of rows) {
    el.append(h('div', { class: 'mu-stat' }, h('b', { class: a >= b ? 'up' : '' }, String(a)), h('i', { class: 'l', style: teamVars(left) }, h('u', { style: `width:${w(a)}` })), h('span', {}, label), h('i', { class: 'r', style: `--ta:${rightColor}` }, h('u', { style: `width:${w(b)}` })), h('b', { class: b >= a ? 'up' : '' }, String(b))));
  }
  return el;
}

/** The next team round the league from `from`, skipping `skip` (the other side's team). */
export function stepTeam(from: TeamDef, d: number, skip: TeamDef | null): TeamDef {
  let i = TEAMS.indexOf(from);
  do i = (i + d + TEAMS.length) % TEAMS.length;
  while (TEAMS[i] === skip);
  return TEAMS[i];
}

const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

/** The two starting fives, position by position, the better rating of each pair lit. One team alone lists its five. */
export function lineup(a: TeamDef, b: TeamDef | null): HTMLElement {
  const el = h('div', { class: `mu-lineup${b ? '' : ' solo'}` });
  const cell = (p: PlayerDef, team: TeamDef, better: boolean, r: boolean) =>
    h('div', { class: `mu-man${r ? ' r' : ''}${better ? ' up' : ''}`, style: teamVars(team) }, h('em', {}, String(p.number)), h('span', {}, h('small', {}, p.first), p.last), h('b', {}, String(p.ratings.ovr)));
  POSITIONS.forEach((pos, i) => {
    const pa = a.roster[i];
    const pb = b?.roster[i] ?? null;
    const row = h('div', { class: 'mu-row', style: `animation-delay:${i * 0.04}s` }, cell(pa, a, !pb || pa.ratings.ovr >= pb.ratings.ovr, false), h('div', { class: 'mu-pos' }, pos));
    if (pb && b) row.append(cell(pb, b, pb.ratings.ovr >= pa.ratings.ovr, true));
    el.append(row);
  });
  return el;
}

/** How the two teams play, as bars growing out from the middle; one team alone gets plain bars. */
export function ratingDuel(a: TeamDef, b: TeamDef | null): HTMLElement {
  const el = h('div', { class: `mu-duel${b ? '' : ' solo'}` });
  const ra = teamRatings(a);
  const rb = b ? teamRatings(b) : null;
  const w = (v: number) => `${Math.max(6, Math.min(100, ((v - 60) / 39) * 100))}%`;
  ra.forEach((r, i) => {
    const va = Math.round(r.value);
    const vb = rb ? Math.round(rb[i].value) : null;
    const row = h('div', { class: 'mu-stat' }, h('b', { class: vb === null || va >= vb ? 'up' : '' }, String(va)), h('i', { class: 'l', style: teamVars(a) }, h('u', { style: `width:${w(va)}` })), h('span', {}, r.label));
    if (vb !== null && b) row.append(h('i', { class: 'r', style: teamVars(b) }, h('u', { style: `width:${w(vb)}` })), h('b', { class: vb >= va ? 'up' : '' }, String(vb)));
    el.append(row);
  });
  return el;
}

/** Sparks in a team's colour from the middle of an element, and the sound that goes with a change. */
export function teamPop(el: Element, team: TeamDef) {
  audio.ui('toggle');
  fx.burstAt(el, [teamAccent(team), '#ffffff'], 18);
}

/**
 * The shoulder buttons of any connected controller, as presses since the last call: LB / RB step
 * the left side's team, LT / RT the right side's.
 */
export function shoulderSteps(): () => { a: number; b: number } {
  let prev: boolean[] = [];
  return () => {
    const now = [4, 5, 6, 7].map((i) => {
      for (const pad of typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : []) {
        const btn = pad?.buttons[i];
        if (btn && (btn.pressed || btn.value > 0.5)) return true;
      }
      return false;
    });
    const hit = now.map((v, i) => v && !prev[i]);
    prev = now;
    return { a: (hit[1] ? 1 : 0) - (hit[0] ? 1 : 0), b: (hit[3] ? 1 : 0) - (hit[2] ? 1 : 0) };
  };
}

/** Whether the player is on the keyboard or a controller right now (so a focus mark should show). */
export function onKeys(input: Input): boolean {
  return input.state.lastDevice === 'keyboard' || input.state.lastDevice === 'gamepad';
}
