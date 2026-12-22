/**
 * The sounds of a game that come from how things move, not from a play: shoes on the floor, squeaks
 * and landings, and the beeps that count down the last three seconds of a clock. It only listens;
 * nothing here touches the game or its random numbers.
 */
import { audio } from '../engine/audio.ts';
import type { Character } from '../engine/character.ts';

/**
 * Counts down the clock that is about to run out: which one beeps on a frame, if any, and how many
 * seconds it says are left. With both running low only the one that ends first is heard; with a shot
 * in the air the shot clock no longer matters, and the game clock still does.
 */
export class Countdown {
  private prev = { game: Infinity, shot: Infinity };

  tick(game: number, shot: number, running: boolean, shotUp: boolean): { clock: 'game' | 'shot'; left: number } | null {
    const was = this.prev;
    this.prev = { game, shot };
    if (!running) return null;
    const clock = !shotUp && shot < game ? 'shot' : 'game';
    const now = clock === 'shot' ? shot : game;
    // (Only as it is passed in play: a clock that is set to a low number does not beep.)
    for (const left of [1, 2, 3]) if (was[clock] > left && now <= left && now > left - 0.5 && was[clock] < left + 0.5) return { clock, left };
    return null;
  }
}

/**
 * Whether his shoes squeak on this frame, and how loudly (0 for no). Rubber squeaks as a foot is put
 * down under load: nearly always on a hard cut or stop, often when braking, turning or driving off,
 * now and then in a defensive slide, hardly ever running straight. No two are equally loud.
 */
export function squeaks(c: { skid: number; footfall: boolean; grip: number; state: string }, speed: number, roll: () => number = Math.random): number {
  let p = 0;
  if (c.skid) p = 0.7;
  else if (c.footfall && speed > 0.7) p = 0.01 + 0.32 * Math.min(1, Math.max(0, (c.grip - 3) / 13)) + (c.state === 'defense' ? 0.06 : 0);
  if (!p || roll() >= p) return 0;
  return Math.min(1, Math.max(c.skid, 0.3 + c.grip * 0.03) * (0.6 + 0.6 * roll()));
}

/** One man's shoes: his steps, the squeak of a hard cut or stop, coming down from a jump. */
export class Feet {
  private top = 0;
  private quiet = 0;

  /** `shoe`: which pair he has on (they squeak differently). */
  constructor(readonly shoe = 0) {}

  update(c: Character, at: { x: number; z: number }, speed: number, dt: number) {
    this.quiet -= dt;
    const air = c.airHeight;
    if (air > 0.03) {
      this.top = Math.max(this.top, air);
      return;
    }
    if (this.top > 0.15) audio.court('land', at, Math.min(1, 0.35 + this.top * 0.9));
    this.top = 0;
    if (c.footfall && speed > 1.2) audio.court('step', at, Math.min(1, 0.12 + (speed / 7) ** 1.4 * 0.88));
    const force = squeaks(c, speed);
    if (force && this.quiet <= 0) {
      audio.squeak(at, force, this.shoe);
      // Often a second one straight after it, as the other foot catches; then a while without.
      this.quiet = Math.random() < 0.3 ? 0.12 + Math.random() * 0.12 : 0.6 + Math.random();
    }
  }
}

/** What the ball ran into, from its own physics (games and contests alike). */
export function ballSound(e: { type: string; strength: number }, ball: { pos: { x: number; z: number }; shot: { touchedRim: boolean } | null }) {
  const at = ball.pos;
  if (e.type === 'rim') audio.court('rim', at, 0.3 + 0.7 * e.strength);
  else if (e.type === 'backboard') audio.court('board', at, 0.4 + 0.6 * e.strength);
  else if (e.type === 'floor') audio.court('bounce', at, 0.2 + 0.8 * e.strength);
  // Down through the net, heard as it goes through.
  else if (e.type === 'score') audio.net(at, !ball.shot?.touchedRim);
}
