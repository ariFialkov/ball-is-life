/**
 * Menu effects: one 2D canvas over the 3D picture and under the menus.
 *
 * - ambient: sparks drifting up in red and blue, and slow light streaks, on every menu;
 * - burst / confetti: for a pick, a draft call, a bracket slot;
 * - wipe: the red and blue slabs (a white edge between them) that cross the screen when the menu changes.
 *
 * Nothing here is drawn during a game, and people who ask their system for less motion get none.
 */

import { audio } from '../engine/audio.ts';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  kind: 'spark' | 'streak' | 'confetti' | 'ember';
  spin: number;
  rot: number;
}

const RED = '#ff2a3d';
const BLUE = '#2f7bff';

class Fx {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private parts: Particle[] = [];
  private ambient = false;
  private spawn = 0;
  private dirty = false;
  private w = 0;
  private h = 0;
  /** The ambient sparks' colours: red and blue, or a team's own on its screens. */
  private palette: string[] = [RED, BLUE];
  readonly calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  private ensure() {
    if (this.canvas || typeof document === 'undefined') return;
    const c = document.createElement('canvas');
    c.id = 'fx';
    c.setAttribute('aria-hidden', 'true');
    (document.getElementById('reel-overlay') ?? document.body).after(c);
    this.canvas = c;
    this.ctx = c.getContext('2d');
    const size = () => {
      this.w = c.width = window.innerWidth;
      this.h = c.height = window.innerHeight;
    };
    size();
    window.addEventListener('resize', size);
  }

  setAmbient(on: boolean) {
    this.ensure();
    this.ambient = on && !this.calm;
    if (!on) this.parts = this.parts.filter((p) => p.kind === 'confetti');
  }

  /** The colours the ambient sparks take (a team's on its own screens); none puts red and blue back. */
  setPalette(colors?: string[]) {
    this.palette = colors?.length ? colors : [RED, BLUE];
  }

  /** A pop of sparks at a point on the screen (CSS pixels). */
  burst(x: number, y: number, colors: string[] = [RED, BLUE, '#ffffff'], n = 26) {
    this.ensure();
    if (this.calm) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 140 + Math.random() * 420;
      this.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 0, max: 0.45 + Math.random() * 0.5, size: 1.5 + Math.random() * 2.5, color: colors[i % colors.length], kind: 'spark', spin: 0, rot: 0 });
    }
  }

  /** A pop of sparks from the middle of an element. */
  burstAt(el: Element, colors?: string[], n?: number) {
    const r = el.getBoundingClientRect();
    this.burst(r.left + r.width / 2, r.top + r.height / 2, colors, n);
  }

  /** Confetti from the top of the screen. */
  confetti(colors: string[] = [RED, BLUE, '#ffffff', '#ffd23f'], n = 140) {
    this.ensure();
    if (this.calm) return;
    for (let i = 0; i < n; i++) {
      this.parts.push({
        x: Math.random() * this.w,
        y: -20 - Math.random() * this.h * 0.5,
        vx: (Math.random() - 0.5) * 120,
        vy: 160 + Math.random() * 260,
        life: 0,
        max: 3.2 + Math.random() * 1.6,
        size: 5 + Math.random() * 6,
        color: colors[i % colors.length],
        kind: 'confetti',
        spin: (Math.random() - 0.5) * 12,
        rot: Math.random() * 6,
      });
    }
  }

  /** The slabs that cross the screen when the menu changes. */
  wipe() {
    if (typeof document === 'undefined') return;
    audio.ui('wipe');
    if (this.calm) return;
    const el = document.createElement('div');
    el.className = 'wipe';
    el.innerHTML = '<i></i><i></i>';
    document.body.append(el);
    // Gone when the last slab has left the screen (and in any case shortly after).
    (el.lastElementChild as HTMLElement).addEventListener('animationend', () => el.remove());
    setTimeout(() => el.remove(), 900);
  }

  update(dt: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.ambient) {
      this.spawn += dt;
      const every = this.w * this.h > 900000 ? 0.07 : 0.12;
      while (this.spawn > every) {
        this.spawn -= every;
        const streak = Math.random() < 0.06;
        const color = this.palette[Math.floor(Math.random() * this.palette.length)];
        if (streak) {
          this.parts.push({ x: -200, y: Math.random() * this.h, vx: 900 + Math.random() * 700, vy: -260 - Math.random() * 200, life: 0, max: 1.6, size: 80 + Math.random() * 160, color, kind: 'streak', spin: 0, rot: 0 });
        } else {
          this.parts.push({ x: Math.random() * this.w, y: this.h + 10, vx: (Math.random() - 0.5) * 30, vy: -(30 + Math.random() * 70), life: 0, max: 4 + Math.random() * 4, size: 1 + Math.random() * 2.2, color, kind: 'ember', spin: Math.random() * 6, rot: 0 });
        }
      }
    }
    if (!this.parts.length) {
      if (this.dirty) {
        ctx.clearRect(0, 0, this.w, this.h);
        this.dirty = false;
      }
      return;
    }
    this.dirty = true;
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.globalCompositeOperation = 'lighter';
    let keep = 0;
    for (const p of this.parts) {
      p.life += dt;
      if (p.life >= p.max || p.y > this.h + 40) continue;
      this.parts[keep++] = p;
      const k = p.life / p.max;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'spark') {
        p.vy += 900 * dt;
        p.vx *= 1 - 1.6 * dt;
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        ctx.stroke();
      } else if (p.kind === 'ember') {
        p.x += Math.sin(p.life * 1.3 + p.spin) * 12 * dt;
        ctx.globalAlpha = Math.sin(Math.min(1, k * 1.2) * Math.PI) * 0.75;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha *= 0.25;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'streak') {
        ctx.globalAlpha = Math.sin(k * Math.PI) * 0.35;
        const len = p.size;
        const n = Math.hypot(p.vx, p.vy);
        const g = ctx.createLinearGradient(p.x, p.y, p.x - (p.vx / n) * len, p.y - (p.vy / n) * len);
        g.addColorStop(0, p.color);
        g.addColorStop(1, 'transparent');
        ctx.strokeStyle = g;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - (p.vx / n) * len, p.y - (p.vy / n) * len);
        ctx.stroke();
      } else {
        p.rot += p.spin * dt;
        p.vx += Math.sin(p.life * 3 + p.spin) * 60 * dt;
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = Math.min(1, (1 - k) * 3);
        ctx.fillStyle = p.color;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, Math.cos(p.life * 6 + p.spin));
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
        ctx.globalCompositeOperation = 'lighter';
      }
    }
    this.parts.length = keep;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}

export const fx = new Fx();

/**
 * Real time between calls, for menu shows (the draw, the draft). The game's own frame time is
 * capped for the physics, which would make a show drag on a slow device.
 */
export function stopwatch(): () => number {
  let last = performance.now();
  return () => {
    const now = performance.now();
    const dt = Math.min(0.5, (now - last) / 1000);
    last = now;
    return dt;
  };
}
