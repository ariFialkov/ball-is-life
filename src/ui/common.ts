import { h } from '../app/app.ts';
import { platform } from '../platform/rollerz.ts';
import { formatOdds, type Line } from '../platform/lines.ts';
import { store } from '../app/store.ts';
import { isLight, teamAccent, type PlayerDef, type TeamDef } from '../data/teams.ts';
import { fx } from './fx.ts';
import { teamLogoDataUrl } from '../data/logos.ts';
import { audio } from '../engine/audio.ts';

/** The BALL IS LIFE 27 wordmark. */
export function brand(kind: 'hero' | 'mini' = 'mini'): HTMLElement {
  return h('div', { class: `brand ${kind}`, 'aria-label': 'Ball Is Life 27' }, h('div', { class: 'brand-word' }, h('span', {}, 'BALL IS'), h('span', {}, 'LIFE')), h('div', { class: 'brand-num' }, '27'));
}

/** The player's platform balance. Every one on the page follows the platform (see refreshBalances). */
export function balanceEl(): HTMLElement {
  const el = h('div', { class: 'balance', 'data-balance': '' }, h('small', {}, platform.demo ? 'DEMO BALANCE' : 'BALANCE'), h('span', {}, balanceText()));
  return el;
}

function balanceText() {
  return platform.session ? platform.format(platform.balance) : '—';
}

export function refreshBalances() {
  document.querySelectorAll<HTMLElement>('[data-balance]').forEach((el) => {
    const label = el.querySelector('small');
    if (label) label.textContent = platform.demo ? 'DEMO BALANCE' : 'BALANCE';
    const v = el.querySelector('span');
    if (v) v.textContent = balanceText();
  });
}

/** An arrow for buttons and slabs (the typeface's own chevron reads as a comma in italics). */
export function arrow(dir: 'right' | 'left' = 'right'): HTMLElement {
  const el = h('i', { class: `arrow ${dir}`, 'aria-hidden': 'true' });
  el.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 12h14M12 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="square" stroke-linejoin="miter"/></svg>';
  return el;
}

/** The header every screen shares: back, kicker + title, the steps of a flow, the brand, the balance. */
export function topbar(title: string, onBack: (() => void) | null, extra?: HTMLElement, kicker?: string): HTMLElement {
  const head = h('div', { class: 'frame-head' });
  if (onBack) {
    const b = h('button', { class: 'btn back', 'data-nav-back': '' }, arrow('left'), h('span', {}, 'BACK'));
    b.onclick = () => {
      audio.click();
      onBack();
    };
    head.append(b);
  }
  const titleBox = h('div', { class: 'head-title' });
  if (kicker) titleBox.append(h('div', { class: 'kicker' }, kicker));
  titleBox.append(h('h2', { class: 'title big' }, title));
  head.append(titleBox, h('div', { class: 'grow' }));
  if (extra) head.append(extra);
  head.append(brand('mini'), balanceEl());
  return head;
}

export interface Frame {
  el: HTMLElement;
  head: HTMLElement;
  body: HTMLElement;
  stage: HTMLElement;
  foot: HTMLElement;
  /** Shows where a flow is: the steps' names, and which one is current (from 0). */
  setSteps(names: string[], current: number): void;
  setTitle(title: string, kicker?: string): void;
}

/**
 * A screen laid out to fit the viewport: header, body (stacked, or split with an open stage on
 * the right for the 3D scene), and an action bar. Nothing scrolls at the page level.
 */
export function frame(o: { title: string; kicker?: string; onBack: (() => void) | null; split?: boolean; extra?: HTMLElement; cls?: string }): Frame {
  const el = h('div', { class: `screen${o.cls ? ` ${o.cls}` : ''}` });
  const steps = h('div', { class: 'steps' });
  const head = topbar(o.title, o.onBack, steps, o.kicker);
  const body = h('div', { class: `frame-body${o.split ? ' split' : ''}` });
  const left = h('div', { class: 'col' });
  const right = h('div', { class: 'col stage' });
  if (o.split) body.append(left, right);
  const foot = h('div', { class: 'frame-foot' });
  el.append(head, body, foot);
  return {
    el,
    head,
    body: o.split ? left : body,
    stage: right,
    foot,
    setSteps(names, current) {
      steps.innerHTML = '';
      names.forEach((n, i) => steps.append(h('div', { class: `step${i === current ? ' on' : i < current ? ' done' : ''}` }, h('b', {}, `0${i + 1}`), h('span', {}, n))));
    },
    setTitle(title, kicker) {
      head.querySelector('.title')!.textContent = title;
      const k = head.querySelector('.kicker');
      if (k && kicker != null) k.textContent = kicker;
    },
  };
}

/** A team's colours as CSS variables: its primary and secondary, the one that shows on dark, and the ink that reads on the primary. */
export function teamVars(team: TeamDef): string {
  return `--tc:${team.colors.primary};--tc2:${team.colors.secondary};--ta:${teamAccent(team)};--tt:${isLight(team.colors.primary) ? '#05070f' : '#ffffff'};--tat:${isLight(teamAccent(team)) ? '#05070f' : '#ffffff'}`;
}

/** Puts a screen in a team's colours (its accents, glows and the drifting sparks); null takes them off. */
export function teamTheme(el: HTMLElement, team: TeamDef | null) {
  el.classList.toggle('themed', !!team);
  if (!team) {
    fx.setPalette();
    return;
  }
  el.style.cssText += `;${teamVars(team)}`;
  fx.setPalette([teamAccent(team), isLight(team.colors.secondary) ? '#ffffff' : teamAccent(team)]);
}

/** A labelled 0-99 rating bar. */
export function ratingBar(label: string, value: number): HTMLElement {
  const v = Math.round(value);
  return h('div', { class: `rbar${v >= 90 ? ' elite' : ''}` }, h('span', {}, label), h('i', {}, h('u', { style: `width:${Math.max(4, Math.min(100, ((v - 40) / 59) * 100))}%` })), h('b', {}, String(v)));
}

/** A team's five headline numbers, from its starters. */
export function teamRatings(team: TeamDef): { label: string; value: number }[] {
  const five = team.roster.slice(0, 5);
  const avg = (f: (p: PlayerDef) => number) => five.reduce((a, p) => a + f(p), 0) / five.length;
  return [
    { label: 'OFFENSE', value: avg((p) => (p.ratings.three + p.ratings.mid + p.ratings.inside + p.ratings.pass) / 4) },
    { label: 'DEFENSE', value: avg((p) => (p.ratings.def * 2 + p.ratings.steal + p.ratings.block) / 4) },
    { label: '3-POINT', value: avg((p) => p.ratings.three) },
    { label: 'INSIDE', value: avg((p) => (p.ratings.inside + p.ratings.dunk + p.ratings.reb) / 3) },
    { label: 'PACE', value: avg((p) => (p.ratings.speed + p.ratings.handle) / 2) },
  ];
}

/** A rating as a small cell: label, number, a thin bar. */
export function ratingCell(label: string, value: number): HTMLElement {
  const v = Math.round(value);
  return h('div', { class: `rcell${v >= 90 ? ' elite' : ''}` }, h('span', {}, label), h('b', {}, String(v)), h('i', {}, h('u', { style: `width:${Math.max(4, Math.min(100, ((v - 40) / 59) * 100))}%` })));
}

/**
 * The team on the stage: its name plate at the top, how it plays and who starts along the bottom,
 * and the 3D roster showing in between.
 */
export function teamBanner(team: TeamDef, tag?: string): HTMLElement {
  const el = h('div', { class: 'team-banner', style: teamVars(team) });
  const stats = h('div', { class: 'tb-row' });
  for (const r of teamRatings(team)) stats.append(ratingCell(r.label, r.value));
  const five = h('div', { class: 'tb-row tb-five' });
  for (const p of team.roster.slice(0, 5)) five.append(h('div', {}, h('b', {}, String(p.number)), h('span', {}, p.last), h('i', {}, `${p.pos} · ${p.ratings.ovr}`)));
  el.append(
    h(
      'div',
      { class: 'tb-top' },
      h('img', { src: teamLogoDataUrl(team, 192), alt: '' }),
      h('div', { class: 'tb-id' }, h('div', { class: 'tb-city' }, tag ? `${tag} · ${team.city}` : team.city), h('div', { class: 'tb-name' }, team.name), h('div', { class: 'tb-meta' }, `${team.arena.name} · ${STYLE_NAMES[team.style]}`)),
      h('div', { class: 'tb-ovr' }, h('b', {}, String(team.ovr)), h('span', {}, 'OVR')),
    ),
    h('div', { class: 'tb-stats' }, stats, five),
  );
  return el;
}

/** The two teams of a game, side by side in their own colours. */
export function versus(a: TeamDef, b: TeamDef, mid = 'VS'): HTMLElement {
  const side = (t: TeamDef, r: boolean) =>
    h('div', { class: `vs-side${r ? ' r' : ''}`, style: teamVars(t) }, h('img', { src: teamLogoDataUrl(t, 192), alt: '' }), h('div', { class: 'vs-id' }, h('div', { class: 'vs-city' }, t.city), h('div', { class: 'vs-name' }, t.name), h('div', { class: 'vs-ovr' }, `${t.ovr} OVR`)));
  return h('div', { class: 'versus' }, side(a, false), h('div', { class: 'vs-mid' }, h('span', {}, mid)), side(b, true));
}

const STYLE_NAMES: Record<TeamDef['style'], string> = { pace: 'RUN AND GUN', threes: 'THREE-POINT SHOOTING', inside: 'INSIDE POWER', balanced: 'BALANCED', defense: 'DEFENCE FIRST' };

/** A small round-id line for an action bar or a result. */
export function fineRound(roundId: string): HTMLElement {
  return h('div', { class: 'fine', title: roundId }, `ROUND ${roundId}`);
}

/** A team tile for the pick grid: its logo on its own colours. */
export function teamCard(team: TeamDef, selected = false): HTMLElement {
  const card = h('div', { class: `team-card${selected ? ' selected' : ''}`, style: `--c:${team.colors.primary};--c2:${team.colors.secondary};--ca:${teamAccent(team)}` });
  card.append(h('img', { src: teamLogoDataUrl(team, 128), alt: team.name }), h('div', { class: 'name' }, team.name), h('div', { class: 'ovr' }, String(team.ovr)));
  card.setAttribute('title', `${team.city} ${team.name} · ${team.ovr} OVR`);
  return card;
}

/** The team grid of the pick screens. `disabled` greys a team out (your own, when picking an opponent). */
export function teamGrid(teams: readonly TeamDef[], o: { selected: () => TeamDef; disabled?: (t: TeamDef) => boolean; onPick: (t: TeamDef, card: HTMLElement) => void }): { el: HTMLElement; render: () => void } {
  const el = h('div', { class: 'grid team-grid' });
  const render = () => {
    el.innerHTML = '';
    for (const t of teams) {
      const card = teamCard(t, t === o.selected());
      if (o.disabled?.(t)) card.classList.add('disabled');
      card.onclick = () => {
        audio.click();
        o.onPick(t, card);
      };
      el.append(card);
    }
  };
  render();
  return { el, render };
}

export interface StakePanelOptions {
  label?: string;
  line: Line | null;
  onChange?: (stake: number) => void;
}

export interface StakePanel {
  el: HTMLElement;
  readonly stake: number;
  /** Prices a new line (another opponent, another contest). */
  setLine(line: Line | null): void;
  setEnabled(v: boolean): void;
}

/**
 * The stake picker: the session's play amounts for the line, and what a win pays at the line's
 * odds. Amounts and odds are the platform's; the panel only chooses among them.
 */
export function stakePanel(opts: StakePanelOptions): StakePanel {
  let line = opts.line;
  let stake = platform.defaultStake(line);
  const amounts = h('div', { class: 'bet-amounts' });
  const label = h('div', { class: 'muted' }, opts.label ?? 'STAKE');
  const pays = h('div', { class: 'bet-pays' });
  const render = () => {
    amounts.innerHTML = '';
    const list = platform.stakes(line);
    if (!list.includes(stake)) stake = platform.defaultStake(line);
    for (const v of list) {
      const b = h('button', { class: `btn small${v === stake ? ' active' : ''}` }, platform.format(v));
      b.onclick = () => {
        audio.click();
        stake = v;
        render();
        opts.onChange?.(stake);
      };
      if (v > platform.balance) (b as HTMLButtonElement).disabled = true;
      amounts.append(b);
    }
    if (!list.length) amounts.append(h('div', { class: 'muted' }, platform.ready ? 'No stakes available' : 'Connecting to the platform…'));
    pays.innerHTML = '';
    if (line && list.length) pays.append(h('span', {}, 'WIN PAYS '), h('b', {}, platform.format(platform.prize(stake, line))), h('span', { class: 'muted' }, ` · ${formatOdds(line.odds)} · ${Math.round(line.p * 100)}% CHANCE`));
  };
  render();
  const el = h('div', { class: 'bet-panel' }, label, amounts, pays);
  return {
    el,
    get stake() {
      return stake;
    },
    setLine(l) {
      line = l;
      render();
    },
    setEnabled(v: boolean) {
      el.style.opacity = v ? '1' : '0.5';
      el.style.pointerEvents = v ? '' : 'none';
    },
  };
}

export function logoImg(team: TeamDef, size = 64): HTMLElement {
  return h('img', { src: teamLogoDataUrl(team, 128), width: String(size), height: String(size), alt: team.name });
}

export function settingsSummary(): string {
  const s = store.data.settings;
  return `${s.quarterLength / 60} MIN QUARTERS · ${s.camera.toUpperCase()} CAM`;
}

/** A jersey with a number on it, in a team's colour. */
export const ART = {
  jersey: (num: string, color: string) =>
    `<svg viewBox="0 0 100 100"><path d="M30 8l-22 12 8 22 10-4v54h48V38l10 4 8-22-22-12c-2 8-9 12-20 12S32 16 30 8z" fill="${color}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><text x="50" y="74" text-anchor="middle" font-family="Barlow Condensed, Impact, sans-serif" font-weight="900" font-size="38" fill="#fff">${num}</text></svg>`,
};

/** A short message over everything (a refused play, a round settled after a reload). */
export function notify(text: string, ms = 4200) {
  const el = h('div', { class: 'notify', role: 'status' }, text);
  document.body.append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 600);
}
