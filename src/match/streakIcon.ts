/**
 * The streak badges: one basketball drawn the same way for both, red with a flame for on fire and
 * ice blue with a snowflake for ice cold, the symbol in a small disc on the ball's top-right
 * shoulder. Plain vector shapes (no emoji or font glyphs), so they look the same everywhere; the
 * glow round them (heat or frost) is CSS (.streak-ico.hot / .cold).
 */
export type StreakKind = 'hot' | 'cold';

const PAL = {
  hot: { light: '#ff7a3c', mid: '#e8261a', dark: '#8c0c06', seam: '#4a0703', disc: '#2a0603', ring: '#ffb35c' },
  cold: { light: '#bfe9ff', mid: '#3a9cff', dark: '#0f4fb8', seam: '#08306e', disc: '#04163a', ring: '#9fe0ff' },
};

/** The flame: a teardrop with a tongue licking up its side and a bright core (in a 16-unit box at 0,0). */
const FLAME =
  '<path d="M8 0.6C9.2 3.2 12.9 5.4 12.9 9.6C12.9 13 10.7 15.4 8 15.4C5.2 15.4 3.1 13.2 3.1 10.2C3.1 8.2 4.1 6.8 5.2 5.9C5.2 7.4 5.9 8.5 6.9 8.9C6.5 6.2 6.9 3.2 8 0.6Z" fill="url(#sk-flame)"/>' +
  '<path d="M8 8.2C8.8 9.6 10.4 10.6 10.4 12.3C10.4 13.8 9.3 14.8 8 14.8C6.6 14.8 5.6 13.8 5.6 12.5C5.6 11.4 6.4 10.6 7 10.2C7.1 11 7.4 11.5 7.9 11.7C7.6 10.6 7.6 9.4 8 8.2Z" fill="#fff4c2"/>';

/** The snowflake: six arms, each with a pair of short branches (in a 16-unit box at 0,0). */
function snowflake(): string {
  let d = '';
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 - Math.PI / 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const at = (r: number, off = 0) => {
      const b = a + off;
      return `${(8 + Math.cos(b) * r).toFixed(2)} ${(8 + Math.sin(b) * r).toFixed(2)}`;
    };
    d += `M8 8L${(8 + c * 6.6).toFixed(2)} ${(8 + s * 6.6).toFixed(2)}`;
    // Branches: from 60% of the way out, angled back toward the centre.
    const bx = 8 + c * 4;
    const by = 8 + s * 4;
    d += `M${bx.toFixed(2)} ${by.toFixed(2)}L${at(5.9, 0.42)}M${bx.toFixed(2)} ${by.toFixed(2)}L${at(5.9, -0.42)}`;
  }
  return `<path d="${d}" stroke="#eaf8ff" stroke-width="1.35" stroke-linecap="round" fill="none"/><circle cx="8" cy="8" r="1.3" fill="#eaf8ff"/>`;
}

let serial = 0;

/**
 * The badge's SVG markup (40 x 40 units; size it with CSS). Each copy has its own gradient ids: a
 * gradient referenced across copies stops drawing when the copy that holds it is hidden or removed.
 */
export function streakIconSvg(kind: StreakKind): string {
  const p = PAL[kind];
  const id = `sk${++serial}`;
  const glyph = (kind === 'hot' ? FLAME : snowflake()).replace('url(#sk-flame)', `url(#${id}-flame)`);
  return (
    `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
    `<defs>` +
    `<radialGradient id="${id}-ball" cx="0.36" cy="0.32" r="0.75"><stop offset="0" stop-color="${p.light}"/><stop offset="0.55" stop-color="${p.mid}"/><stop offset="1" stop-color="${p.dark}"/></radialGradient>` +
    `<linearGradient id="${id}-flame" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffd23f"/><stop offset="0.55" stop-color="#ff7a1a"/><stop offset="1" stop-color="#ff3b12"/></linearGradient>` +
    `</defs>` +
    // The ball, with the classic seams: one across, one down, and the two curved side seams.
    `<circle cx="18" cy="22" r="15" fill="url(#${id}-ball)"/>` +
    `<g fill="none" stroke="${p.seam}" stroke-width="1.6" stroke-linecap="round" opacity="0.9">` +
    `<path d="M3.2 22H32.8"/><path d="M18 7.2V36.8"/>` +
    `<path d="M8.2 10.8C12.6 15 12.6 29 8.2 33.2"/><path d="M27.8 10.8C23.4 15 23.4 29 27.8 33.2"/>` +
    `</g>` +
    // A soft shine on the top-left.
    `<ellipse cx="11.5" cy="14" rx="4.2" ry="2.6" transform="rotate(-35 11.5 14)" fill="#fff" opacity="0.28"/>` +
    // The symbol, in a disc on the top-right shoulder.
    `<circle cx="30" cy="10" r="9.2" fill="${p.disc}" stroke="${p.ring}" stroke-width="1.6"/>` +
    `<g transform="translate(22 2)">${glyph}</g>` +
    `</svg>`
  );
}
