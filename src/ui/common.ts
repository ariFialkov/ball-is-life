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

/** The two teams of a game, side by side in their own colours. */
export function versus(a: TeamDef, b: TeamDef, mid = 'VS'): HTMLElement {
  const side = (t: TeamDef, r: boolean) =>
    h('div', { class: `vs-side${r ? ' r' : ''}`, style: teamVars(t) }, h('img', { src: teamLogoDataUrl(t, 192), alt: '' }), h('div', { class: 'vs-id' }, h('div', { class: 'vs-city' }, t.city), h('div', { class: 'vs-name' }, t.name), h('div', { class: 'vs-ovr' }, `${t.ovr} OVR`)));
  return h('div', { class: 'versus' }, side(a, false), h('div', { class: 'vs-mid' }, h('span', {}, mid)), side(b, true));
}


/** A small round-id line for an action bar or a result. */
export function fineRound(roundId: string): HTMLElement {
  return h('div', { class: 'fine', title: roundId }, `ROUND ${roundId}`);
}

export interface StakePanelOptions {
  /** What the bet is on, in a few words (the tag at the top of the ticket). */
  label?: string;
  line: Line | null;
  onChange?: (stake: number) => void;
}

export interface StakePanel {
  el: HTMLElement;
  readonly stake: number;
  /** Prices a new line (another opponent, another contest). */
  setLine(line: Line | null): void;
  /** Changes what the ticket says the bet is on. */
  setLabel(text: string): void;
  setEnabled(v: boolean): void;
}

/**
 * The stake ticket: what a win pays (the headline, by a long way), the line's odds and chance, and
 * the session's play amounts to choose from. Amounts and odds are the platform's; the ticket only
 * chooses among them. The prize counts up or down to its new value when the stake or the line changes.
 */
export function stakePanel(opts: StakePanelOptions): StakePanel {
  let line = opts.line;
  let stake = platform.defaultStake(line);
  const tag = h('div', { class: 'bp-tag' }, h('span', {}, opts.label ?? 'TO WIN'));
  const amount = h('div', { class: 'bp-amt' }, '—');
  const prize = h('div', { class: 'bp-prize' }, h('div', { class: 'bp-k' }, 'WIN PAYS'), amount);
  const oddsN = h('div', { class: 'bp-odds-n' }, '—');
  const chanceN = h('b', {}, '');
  const chanceBar = h('i', {});
  const odds = h('div', { class: 'bp-odds' }, h('div', { class: 'bp-k' }, 'ODDS'), oddsN, h('div', { class: 'bp-chance' }, h('span', {}, chanceN, ' CHANCE'), h('div', { class: 'bp-bar' }, chanceBar)));
  const amounts = h('div', { class: 'bet-amounts' });
  const el = h('div', { class: 'bet-panel' }, tag, h('div', { class: 'bp-main' }, prize, odds), h('div', { class: 'bp-stake' }, h('div', { class: 'bp-k' }, 'STAKE'), amounts));

  // The prize on show, counting toward the real one.
  let shown: number | null = null;
  let goal: number | null = null;
  let raf = 0;
  const showPrize = (to: number | null, pop: boolean) => {
    if (to === goal) return;
    goal = to;
    cancelAnimationFrame(raf);
    if (to === null || shown === null || fx.calm) {
      shown = to;
      amount.textContent = to === null ? '—' : platform.format(to);
      return;
    }
    if (pop) {
      amount.classList.remove('pop');
      void amount.offsetWidth;
      amount.classList.add('pop');
    }
    const from = shown;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 320);
      const e = 1 - (1 - k) * (1 - k) * (1 - k);
      shown = Math.round(from + (to - from) * e);
      amount.textContent = platform.format(shown);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };

  const render = (pop = false) => {
    amounts.innerHTML = '';
    const list = platform.stakes(line);
    if (!list.includes(stake)) stake = platform.defaultStake(line);
    for (const v of list) {
      const b = h('button', { class: `btn small${v === stake ? ' active' : ''}` }, platform.format(v));
      b.onclick = () => {
        if (v === stake) return;
        audio.click();
        stake = v;
        render(true);
        // A few sparks off the prize as it changes.
        const r = amount.getBoundingClientRect();
        if (r.width) fx.burst(r.left + r.width / 2, r.top + r.height / 2, ['#ffd23f', '#fff3b0', '#ff9d1a'], 12);
        opts.onChange?.(stake);
      };
      if (v > platform.balance) (b as HTMLButtonElement).disabled = true;
      amounts.append(b);
    }
    if (!list.length) amounts.append(h('div', { class: 'muted' }, platform.ready ? 'No stakes available' : 'Connecting to the platform…'));
    const priced = !!line && list.length > 0;
    el.classList.toggle('unpriced', !priced);
    showPrize(priced ? platform.prize(stake, line!) : null, pop);
    oddsN.textContent = priced ? formatOdds(line!.odds) : '—';
    chanceN.textContent = priced ? `${Math.round(line!.p * 100)}%` : '';
    chanceBar.style.width = priced ? `${Math.round(line!.p * 100)}%` : '0%';
  };
  render();
  return {
    el,
    get stake() {
      return stake;
    },
    setLine(l) {
      line = l;
      render();
    },
    setLabel(text) {
      (tag.firstChild as HTMLElement).textContent = text;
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
