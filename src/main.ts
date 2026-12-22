import './styles.css';
import './ui/screens.css';
import './ui/broadcast.css';

// Web fonts are added once the page has loaded, so nothing waits on them (text shows in the
// fallback condensed face until they arrive; the stylesheet uses font-display: swap).
const FONTS = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,500;0,700;0,800;0,900;1,700;1,800;1,900&family=Barlow:wght@400;600;700&family=Russo+One&display=swap';
const addFonts = () => {
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = FONTS;
  document.head.append(l);
};
if (document.readyState === 'complete') addFonts();
else window.addEventListener('load', addFonts, { once: true });
import { App, h } from './app/app.ts';
import { menuScreen } from './ui/screens/menu.ts';
import { platform } from './platform/rollerz.ts';
import { notify, refreshBalances } from './ui/common.ts';
import { store } from './app/store.ts';
import { audio } from './engine/audio.ts';

const app = new App();
app.show(menuScreen(app));
(window as any).__app = app;
(window as any).__platform = platform;

// The platform: every bet goes through it. The gate covers the game while it cannot take bets
// (the session ended, or a play must be confirmed by a reload) and offers the way on.
let gate: HTMLElement | null = null;
let gateKey = '';
const renderGate = () => {
  const key = `${platform.state}|${platform.notice}`;
  if (key === gateKey) return;
  gateKey = key;
  gate?.remove();
  gate = null;
  const st = platform.state;
  if (st !== 'error' && st !== 'ended' && st !== 'reload') return;
  const panel = h('div', { class: 'panel gold' }, h('h3', {}, st === 'ended' ? 'SESSION ENDED' : st === 'reload' ? 'RELOAD TO CONTINUE' : 'NOT CONNECTED'), h('p', {}, platform.notice));
  if (st === 'error') {
    const retry = h('button', { class: 'btn primary', 'data-nav-default': '' }, 'TRY AGAIN');
    retry.onclick = () => void platform.connect();
    const later = h('button', { class: 'btn' }, 'PLAY WITHOUT BETTING');
    later.onclick = () => {
      gate?.remove();
      gate = null;
    };
    panel.append(retry, later);
  } else if (st === 'reload') {
    const reload = h('button', { class: 'btn primary', 'data-nav-default': '' }, 'RELOAD');
    reload.onclick = () => location.reload();
    panel.append(reload);
  } else if (platform.lobby) {
    const lobby = h('button', { class: 'btn primary', 'data-nav-default': '' }, 'BACK TO THE LOBBY');
    const { url, target } = platform.lobby;
    lobby.onclick = () => window.open(url, target);
    panel.append(lobby);
  }
  gate = h('div', { class: 'platform-gate' }, panel);
  document.body.append(gate);
};
const applySound = () => audio.setEnabled(store.data.settings.sound && !platform.platformMuted);
platform.onChange(() => {
  refreshBalances();
  renderGate();
  applySound();
  while (platform.recovered.length) notify(platform.recovered.shift()!, 6500);
});
void platform.connect();
// The platform ends an idle session after 15 minutes: check again when the player comes back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && platform.state === 'error') void platform.connect();
});
// Leaving mid-round is safe (the next launch settles it), but say so.
window.addEventListener('beforeunload', (e) => {
  if (platform.inRound && platform.state === 'ready') e.preventDefault();
});
if (new URLSearchParams(location.search).has('uitest')) void import('./ui/uitest.ts').then((m) => m.installUiTest(app));

if ('serviceWorker' in navigator && !location.hostname.includes('localhost') && location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
