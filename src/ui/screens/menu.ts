import { App, h, type Screen } from '../../app/app.ts';
import { platform } from '../../platform/rollerz.ts';
import { store } from '../../app/store.ts';
import { audio } from '../../engine/audio.ts';
import { quickGameScreen } from './quick.ts';
import { careerScreen } from './career.ts';
import { playoffsScreen } from './playoffs.ts';
import { allStarScreen } from './allstar.ts';
import { settingsScreen } from './settings.ts';
import { arrow, balanceEl, brand } from '../common.ts';
import { fx } from '../fx.ts';

interface Mode {
  id: 'quick' | 'career' | 'playoffs' | 'allstar';
  name: string;
  sub: string;
  desc: string;
  go: string;
  open: () => void;
}

/** Where the menu's own pictures live: loops and posters recorded from the game (tools/menu-video). */
export const menuMedia = (name: string, ext: 'mp4' | 'jpg') => `${import.meta.env.BASE_URL}menu/${name}.${ext}`;

/**
 * Main menu: pick a game mode. Four big picture tiles over the highlight reel; the one in focus
 * opens up and plays its loop, the others close and hold still.
 */
export function menuScreen(app: App): Screen {
  fx.setPalette();
  const el = h('div', { class: 'screen menu' });
  const career = store.data.career;
  const run = store.data.playoffs && !store.data.playoffs.finished;
  const modes: Mode[] = [
    { id: 'quick', name: 'Quick Game', sub: '1 game · 1 bet', desc: 'Pick your team, pick the opponent, back yourself and tip off.', go: 'PLAY NOW', open: () => app.show(quickGameScreen(app)) },
    {
      id: 'career',
      name: 'MyCareer',
      sub: career ? `Continue · ${career.last}` : 'Draft night',
      desc: career ? 'Back to the locker room: your next game is waiting.' : 'Build a rookie, hear your name called on draft night and earn your minutes.',
      go: career ? 'CONTINUE' : 'ENTER THE DRAFT',
      open: () => app.show(careerScreen(app)),
    },
    { id: 'playoffs', name: 'Playoffs', sub: run ? 'Run in progress' : '8-team bracket', desc: run ? 'Your bracket is waiting: win and move on.' : 'Draw the bracket and win three in a row. Lose once and you are out.', go: run ? 'CONTINUE' : 'DRAW THE BRACKET', open: () => app.show(playoffsScreen(app)) },
    { id: 'allstar', name: 'All-Star', sub: '3 contests', desc: 'Take a league star into the three-point contest, the dunk contest or the skills challenge.', go: 'PICK A CONTEST', open: () => app.show(allStarScreen(app)) },
  ];

  const tiles: HTMLElement[] = [];
  const videos: HTMLVideoElement[] = [];
  let active = -1;
  /** Time since the player last chose a tile themselves: the menu shows the modes off on its own after a while. */
  let idle = 0;
  let tour = 0;

  const setActive = (i: number, byPlayer: boolean) => {
    if (byPlayer) idle = 0;
    if (i === active) return;
    active = i;
    tiles.forEach((t, k) => t.classList.toggle('active', k === i));
    videos.forEach((v, k) => {
      if (k === i) void v.play().catch(() => undefined);
      else v.pause();
    });
  };

  modes.forEach((m, i) => {
    const video = h('video', { muted: '', loop: '', playsinline: '', preload: 'none', poster: menuMedia(m.id, 'jpg'), 'aria-hidden': 'true', tabindex: '-1' }) as HTMLVideoElement;
    video.muted = true;
    video.src = menuMedia(m.id, 'mp4');
    const tile = h(
      'button',
      { class: `mode m-${m.id}`, 'data-nav-row': '', ...(i === 0 ? { 'data-nav-default': '' } : {}) },
      h('div', { class: 'mode-media' }, video),
      h('div', { class: 'mode-grade' }),
      h('div', { class: 'mode-sheen' }),
      h('div', { class: 'mode-idx' }, `0${i + 1}`),
      h('div', { class: 'mode-body' }, h('div', { class: 'mode-sub' }, m.sub), h('div', { class: 'mode-name' }, m.name), h('div', { class: 'mode-desc' }, m.desc), h('div', { class: 'mode-go' }, h('span', {}, m.go), h('b', {}, arrow()))),
    );
    tile.addEventListener('pointerenter', (e) => {
      if ((e as PointerEvent).pointerType === 'touch') return;
      setActive(i, true);
    });
    tile.onclick = () => {
      audio.unlock();
      fx.burstAt(tile);
      m.open();
    };
    tiles.push(tile);
    videos.push(video);
  });

  const settings = h('button', { class: 'btn small menu-settings' }, h('span', {}, 'SETTINGS'));
  settings.onclick = () => {
    app.show(settingsScreen(app));
  };
  // The day's top three highlights (and the way to see your own submissions land).
  const plays = h('button', { class: 'btn small menu-plays', 'aria-label': 'Top plays of the day' }, h('i', {}), h('span', {}, 'TOP PLAYS'));
  plays.onclick = () => {
    void import('./topplays.ts').then((m) => app.show(m.topPlaysScreen(app)));
  };
  const top = h('div', { class: 'menu-top' }, brand('hero'), h('div', { class: 'menu-kicker' }, h('b', {}, 'SEASON 27'), h('span', {}, 'SELECT A GAME MODE')), h('div', { class: 'grow' }), plays, settings, balanceEl());
  const foot = h(
    'div',
    { class: 'menu-foot' },
    h('span', {}, `${app.input.state.gamepadConnected ? 'CONTROLLER CONNECTED' : 'KEYBOARD · TOUCH · CONTROLLER'}`),
    h('span', {}, platform.demo ? '18+ · DEMO PLAY' : '18+ · PLAY RESPONSIBLY'),
  );
  el.append(top, h('div', { class: 'modes' }, ...tiles), foot);
  setActive(0, false);

  return {
    el,
    keepReel: true,
    update(dt) {
      // A controller or the keyboard moves the focus ring: the tile under it opens.
      const focused = tiles.findIndex((t) => t.classList.contains('nav-focus'));
      if (focused >= 0) setActive(focused, true);
      idle += dt;
      if (idle > 7 && !fx.calm) {
        tour += dt;
        if (tour > 5) {
          tour = 0;
          setActive((active + 1) % tiles.length, false);
        }
      } else tour = 0;
    },
    destroy() {
      for (const v of videos) {
        v.pause();
        v.removeAttribute('src');
        v.load();
      }
    },
  };
}
