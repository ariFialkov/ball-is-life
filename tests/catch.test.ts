import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { OOP_SPAN, OOP_SWEET, catchCentre, catchRadius, gradeOop, inCatchReach, oopFumble, oopSpread, stoopFor } from '../src/match/match.ts';
import { OOP_CATCH_U, evalDunk, newDunkFrame, planDunk } from '../src/match/dunk.ts';
import { RIM_H } from '../src/engine/constants.ts';

// A 2 m player at the origin facing +z.
const at = { x: 0, y: 0, z: 0 };
const H = 2.0;
const reach = (x: number, y: number, z: number, stoop = 0, vel?: { x: number; y: number; z: number }) => inCatchReach(at, 0, H, 0, stoop, { x, y, z }, 0, vel);

describe('catch reach', () => {
  it('takes a chest-high ball out in front, not one past his fingertips or behind him', () => {
    expect(reach(0, 1.35, 0.5)).toBe(true);
    expect(reach(0, 1.35, 1.3)).toBe(false);
    expect(reach(0, 1.35, -0.4)).toBe(false);
    // Overhead, standing: a lob at about 2.3 m.
    expect(reach(0, 2.3, 0.2)).toBe(true);
    expect(reach(0, 2.9, 0.2)).toBe(false);
  });

  it('needs to bend down for a ball on the floor', () => {
    expect(reach(0, 0.12, 0.55)).toBe(false);
    expect(stoopFor(H, 0.12)).toBe(1);
    expect(stoopFor(H, 1.35)).toBe(0);
    expect(reach(0, 0.12, 0.55, 1)).toBe(true);
  });

  it('meets a ball still coming in a little inside full stretch', () => {
    const c = catchCentre(at, 0, H, 0, 0, new THREE.Vector3());
    const R = catchRadius(H);
    const edge = { x: 0, y: c.y, z: c.z + R * 0.9 };
    expect(reach(edge.x, edge.y, edge.z)).toBe(true);
    expect(reach(edge.x, edge.y, edge.z, 0, { x: 0, y: 0, z: -10 })).toBe(false);
    expect(reach(edge.x, edge.y, edge.z * 0.75, 0, { x: 0, y: 0, z: -10 })).toBe(true);
  });
});

describe('alley-oop plan', () => {
  const rim = new THREE.Vector3(12.8, RIM_H, 0);
  const plan = (oop: boolean, speed: number) =>
    planDunk({
      pos: new THREE.Vector3(10.8, 0, 0.6),
      vel: new THREE.Vector3(speed, 0, -0.2),
      yaw: Math.PI / 2,
      h: 2.0,
      ballHand: 1,
      rating: 85,
      rim,
      attack: 1,
      defender: new THREE.Vector3(11.6, 0, 0.3),
      ball: new THREE.Vector3(10.8, 1.1, 0.6),
      seed: 0.3,
      oop,
    });

  it('catches high on the way up, before the slam, and never a posterizer or a reverse', () => {
    for (const speed of [0.5, 3, 6]) {
      const p = plan(true, speed);
      expect(p.oopU).toBe(OOP_CATCH_U);
      expect(p.tCatch!).toBeGreaterThan(p.tTake);
      expect(p.tCatch!).toBeLessThan(p.tSlam);
      expect(['stuff', 'power']).toContain(p.style);
      const f = evalDunk(p, p.tCatch!, newDunkFrame());
      expect(f.ballPt.y).toBeGreaterThan(2.7);
      expect(f.ballPt.y).toBeLessThan(RIM_H + 0.6);
      // The catch point is in front of the rim (on the court side).
      expect(f.ballPt.x).toBeLessThan(rim.x);
    }
    expect(plan(false, 6).oopU).toBeUndefined();
  });

  it('the hands carry on smoothly from the catch into the slam', () => {
    const p = plan(true, 5);
    const f = newDunkFrame();
    let prev: THREE.Vector3 | null = null;
    for (let t = p.tCatch!; t < p.tRel; t += 1 / 60) {
      evalDunk(p, t, f);
      if (prev) expect(f.ballPt.distanceTo(prev)).toBeLessThan(0.25);
      prev = f.ballPt.clone();
    }
  });
});

describe('alley-oop lob grade', () => {
  const ideal = 0.95;
  const g = (o: Partial<Parameters<typeof gradeOop>[0]> = {}) => gradeOop({ lead: ideal, ideal, toward: 6.5, vTop: 8, defDist: 6, pass: 90, ...o });

  it('a lob right on time to a man flying at the rim is perfect', () => {
    expect(g().verdict).toBe('perfect');
    expect(g({ lead: ideal + OOP_SWEET * 0.9 }).q).toBeGreaterThan(0.95);
  });

  it('thrown early or late it falls away, and says which', () => {
    expect(g({ lead: ideal + 0.2 }).q).toBeLessThan(g({ lead: ideal + 0.1 }).q);
    expect(g({ lead: ideal + OOP_SPAN }).q).toBe(0);
    expect(g({ lead: ideal + 0.3 }).verdict).toBe('early');
    expect(g({ lead: ideal - 0.3 }).verdict).toBe('late');
  });

  it('standing under the rim, or a defender at the catch, spoils it', () => {
    expect(g({ toward: 0 }).verdict).toBe('flat');
    expect(g({ defDist: 1 }).verdict).toBe('contested');
    expect(g({ defDist: 1 }).q).toBeLessThan(0.4);
  });

  it('a worse lob strays further, and one off his hands is often knocked loose', () => {
    expect(oopSpread(1)).toBeLessThan(0.06);
    expect(oopSpread(0.3)).toBeGreaterThan(0.3);
    expect(oopFumble(0.05)).toBe(0);
    expect(oopFumble(0.3)).toBeGreaterThan(0.5);
  });
});
