/**
 * The radio in the corner of the menus: the song, who it is by, and a button for the next one.
 * The bars beside it move while it plays. (engine/music.ts plays it.)
 */
import { audio } from '../engine/audio.ts';
import { music } from '../engine/music.ts';

export function installRadio(): { key(label: string | null): void } {
  const el = document.createElement('div');
  el.id = 'radio';
  el.innerHTML = `
    <div class="radio-bars" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="radio-text" role="status"><b><span></span></b><small><span></span></small></div>
    <button class="radio-skip" type="button" aria-label="Next song" title="Next song (N)" tabindex="-1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5l11 7-11 7zM16.5 5H20v14h-3.5z"/></svg><kbd></kbd></button>`;
  const lines = [...el.querySelectorAll<HTMLElement>('.radio-text span')];
  const kbd = el.querySelector('kbd')!;
  const button = el.querySelector('button')!;
  button.onclick = () => music.skip();
  // (It never takes the focus, or Enter in a menu would press it too.)
  button.addEventListener('mousedown', (e) => e.preventDefault());
  document.body.append(el);

  let shown = '';
  let sliding: Animation[] = [];
  /** A name too long for the panel slides across to its end and back, so all of it can be read. */
  const fit = () => {
    for (const a of sliding) a.cancel();
    sliding = [];
    for (const x of lines) {
      const over = x.offsetWidth - x.parentElement!.clientWidth;
      if (over < 2 || !x.animate) continue;
      const to = `translateX(${-over}px)`;
      sliding.push(x.animate([{ transform: 'none' }, { transform: 'none', offset: 0.25 }, { transform: to, offset: 0.5 }, { transform: to, offset: 0.75 }, { transform: 'none' }], { duration: 5000 + over * 70, iterations: Infinity, easing: 'ease-in-out' }));
    }
  };
  // (The panel's size, its label, or the font arriving can change what fits.)
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(fit);
    for (const x of [...lines, ...lines.map((l) => l.parentElement!)]) ro.observe(x);
  }
  const draw = () => {
    // (The menus make room for it: see #radio in screens.css.)
    document.body.classList.toggle('radio-on', music.on);
    el.classList.toggle('playing', music.heard);
    const s = music.song;
    if (!s || s.file === shown) return;
    lines.forEach((x, i) => {
      x.textContent = i ? s.artist : s.title;
      // The new song slides in.
      if (shown) x.parentElement!.animate?.([{ opacity: 0, transform: 'translateX(14px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
    });
    shown = s.file;
    fit();
  };
  music.onChange = draw;
  draw();
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyN' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !music.on) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    pressSkip();
  });
  return {
    /** Which key or button skips, for whoever is using the menus without a mouse. */
    key(label) {
      if (kbd.textContent !== (label ?? '')) kbd.textContent = label ?? '';
    },
  };
}

/** The next song, from a key or a controller. */
export function pressSkip() {
  if (!music.on) return;
  audio.ui('select');
  music.skip();
}
