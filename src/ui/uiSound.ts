/**
 * One sound for every kind of thing a menu does, given out in one place: what is pressed says what it
 * is by how it is marked up, so every button on every screen has its sound, and only one of them.
 * `data-sfx` on an element overrides it ('none' for one whose change makes its own sound).
 */
import { audio } from '../engine/audio.ts';

type UiName = Parameters<typeof audio.ui>[0];

const PRESSABLE = 'button, a[href], [role="button"], select, input';
/** Controls of the game itself, and the ones whose own change is heard instead (see teamPop). */
const SILENT = '.pass-icon, .touch-controls, .mu-arrow, .mu-crest';

export function soundOf(el: { matches(s: string): boolean; closest(s: string): unknown; getAttribute(n: string): string | null }): UiName | null {
  const own = el.getAttribute('data-sfx');
  if (own) return own === 'none' ? null : (own as UiName);
  if (el.closest(SILENT)) return null;
  if (el.matches('[data-nav-back]')) return 'back';
  if (el.matches('.mode, .primary')) return 'confirm';
  if (el.matches('input, select') || el.closest('.toggle, .tabs, .bet-amounts, .row')) return 'toggle';
  return 'select';
}

export function installUiSound(doc: Document = document) {
  // (Heard first, before the press replaces the screen the button is on.)
  doc.addEventListener(
    'click',
    (e) => {
      const el = (e.target as Element | null)?.closest?.(PRESSABLE);
      if (!el || (el as HTMLButtonElement).disabled) return;
      const s = soundOf(el);
      if (s) audio.ui(s);
    },
    true,
  );
  // A mouse moving onto something it can press: the same tick as moving to it with a controller.
  // (Not when a screen or a button changes under a mouse that has not moved.)
  let over: Element | null = null;
  let at = '';
  const moved = (e: MouseEvent) => {
    const was = at;
    at = `${e.clientX},${e.clientY}`;
    return at !== was;
  };
  doc.addEventListener('pointerdown', moved, { passive: true, capture: true });
  doc.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = (e.target as Element | null)?.closest?.(PRESSABLE) ?? null;
    const here = moved(e);
    if (el === over) return;
    over = el;
    if (here && el && !(el as HTMLButtonElement).disabled && !el.closest('.pass-icon, .touch-controls')) audio.ui('move', 0.7);
  });
}
