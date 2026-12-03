/**
 * All-Star contest props as standalone factories: the Skills Challenge course pieces and the
 * 3-Point Contest racks. The contests place these; the asset catalog (asset-catalog/) builds them
 * on their own. Each returns an object in its own local frame (feet on y = 0, facing +Z where it
 * has a front), named so it can be found in a scene inspector.
 */
import * as THREE from 'three';
import type { TeamDef } from '../data/teams.ts';

/** The lit route and the gate arrows: a bright cyan that stands out on a wood floor. */
export const ROUTE_ON = 0x22d3ee;
/** Radius of the pass / bounce-pass target rings. */
export const TARGET_R = 0.42;
/** Ring heights of the chest-pass and bounce-pass targets. */
export const PASS_TARGET_H = 1.5;
export const BOUNCE_TARGET_H = 0.85;

/** Slalom chair (team-coloured seat and back, dark legs). Faces +Z. */
export function makeChair(team: TeamDef): THREE.Group {
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x23232b, roughness: 0.6 });
  const seatMat = new THREE.MeshStandardMaterial({ color: team.colors.primary });
  const chair = new THREE.Group();
  chair.name = 'chair';
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.5), seatMat);
  seat.name = 'seat';
  seat.position.y = 0.48;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.05), seatMat);
  back.name = 'back';
  back.position.set(0, 0.75, -0.22);
  chair.add(seat, back);
  for (const [dx, dz] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.48, 0.04), chairMat);
    leg.name = 'leg';
    leg.position.set(dx, 0.24, dz);
    chair.add(leg);
  }
  return chair;
}

/** Small orange traffic cone beside each slalom chair. */
export function makeCone(): THREE.Mesh {
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 12), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0x552200 }));
  cone.name = 'cone';
  cone.position.y = 0.25;
  return cone;
}

/** Tall crossover pylon with a white band (second half of the Skills Challenge). */
export function makePylon(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'pylon';
  const pylon = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.85, 16), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0x552200 }));
  pylon.name = 'pylonBody';
  pylon.position.y = 0.425;
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.15, 0.1, 16), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  stripe.name = 'stripe';
  stripe.position.y = 0.5;
  g.add(pylon, stripe);
  return g;
}

/** A flat chevron (pointing +Y before it is laid on the floor). */
export function chevronGeometry(size: number): THREE.ShapeGeometry {
  const w = size;
  const sh = new THREE.Shape();
  sh.moveTo(0, w * 0.55);
  sh.lineTo(w * 0.55, -w * 0.1);
  sh.lineTo(w * 0.22, -w * 0.1);
  sh.lineTo(0, w * 0.16);
  sh.lineTo(-w * 0.22, -w * 0.1);
  sh.lineTo(-w * 0.55, -w * 0.1);
  sh.lineTo(0, w * 0.55);
  return new THREE.ShapeGeometry(sh);
}

/** Big cyan floor arrow on the side of a chair / pylon to go round (lies flat, points +X). */
export function makeGateArrow(): THREE.Mesh {
  const arrow = new THREE.Mesh(chevronGeometry(1.15), new THREE.MeshBasicMaterial({ color: ROUTE_ON, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }));
  arrow.name = 'gateArrow';
  arrow.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
  arrow.position.y = 0.022;
  return arrow;
}

/** Material for one leg of the painted route (dim until its stage is live). */
export function routeMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false });
}

/** One small route chevron painted on the floor (lies flat, points +X). */
export function makeRouteChevron(mat: THREE.Material = routeMaterial(), geo: THREE.BufferGeometry = chevronGeometry(0.7)): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.name = 'routeChevron';
  m.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
  m.position.y = 0.018;
  return m;
}

/** Chest-pass target: a red ring with bullseye rings on a weighted stand. The ring faces +Z. */
export function makePassTarget(height: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'passTarget';
  const ring = new THREE.Mesh(new THREE.TorusGeometry(TARGET_R, 0.05, 10, 32), new THREE.MeshStandardMaterial({ color: 0xff3b3b, emissive: 0x551010 }));
  ring.name = 'ring';
  ring.position.y = height;
  g.add(ring);
  for (const [rr, col] of [[TARGET_R * 0.66, 0xffffff], [TARGET_R * 0.33, 0xff3b3b]] as [number, number][]) {
    const inner = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.018, 8, 32), new THREE.MeshBasicMaterial({ color: col }));
    inner.name = 'bullseye';
    inner.position.y = height;
    g.add(inner);
  }
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, height - TARGET_R), new THREE.MeshStandardMaterial({ color: 0x333333 }));
  pole.name = 'pole';
  pole.position.y = (height - TARGET_R) / 2;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 20), new THREE.MeshStandardMaterial({ color: 0x222228 }));
  base.name = 'base';
  base.position.y = 0.03;
  g.add(pole, base);
  return g;
}

/** Bounce-pass target: a low cyan ring on two short legs (the pass comes up through it). Faces +Z. */
export function makeBounceTarget(height: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'bounceTarget';
  const low = new THREE.Mesh(new THREE.TorusGeometry(TARGET_R, 0.05, 10, 32), new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x0b3a44 }));
  low.name = 'ring';
  low.position.y = height;
  g.add(low);
  for (const dx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, height), new THREE.MeshStandardMaterial({ color: 0x333333 }));
    leg.name = 'leg';
    leg.position.set(TARGET_R * dx, height / 2 - TARGET_R * 0.3, 0);
    g.add(leg);
  }
  return g;
}

/** Painted logo-three circle (team colour, flat on the floor). */
export function makeLogoCircle(team: TeamDef): THREE.Mesh {
  const logo = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.25, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(team.colors.primary), transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
  logo.name = 'logoCircle';
  logo.rotation.x = -Math.PI / 2;
  logo.position.y = 0.019;
  return logo;
}

/** Green floor ring marking a shooting / passing spot. */
export function makeSpotMarker(): THREE.Mesh {
  const spot = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.85, 32), new THREE.MeshBasicMaterial({ color: 0x38ff7a, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
  spot.name = 'spotMarker';
  spot.rotation.x = -Math.PI / 2;
  spot.position.y = 0.02;
  return spot;
}

/** Pulsing column of light on the next objective. */
export function makeBeacon(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'beacon';
  const col = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 3.4, 28, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x38ff7a, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }),
  );
  col.name = 'column';
  col.position.y = 1.7;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 36), new THREE.MeshBasicMaterial({ color: 0x38ff7a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  ring.name = 'floorRing';
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.025;
  g.add(col, ring);
  return g;
}

/** Station sign: a number badge and a title, as a camera-facing sprite (canvas texture 512x128). */
export function makeSign(num: string, text: string, color: string): THREE.Sprite {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  g.fillStyle = 'rgba(8,10,16,0.82)';
  g.beginPath();
  g.roundRect(4, 14, 504, 100, 50);
  g.fill();
  g.fillStyle = '#ffd166';
  g.beginPath();
  g.arc(64, 64, 42, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#111';
  g.font = '900 54px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(num, 64, 67);
  g.fillStyle = '#fff';
  g.font = 'italic 900 46px system-ui, sans-serif';
  g.textAlign = 'left';
  g.fillText(text, 124, 67);
  g.strokeStyle = color;
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(4, 14, 504, 100, 50);
  g.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.name = 'stationSign';
  sp.scale.set(2.0, 0.5, 1);
  return sp;
}

/** 3-Point Contest ball rack (len 1.45 for a five-ball rack, 0.45 for the money-ball stand). Long axis on X. */
export function makeBallRack(team: TeamDef, len: number): THREE.Group {
  const mat = new THREE.MeshStandardMaterial({ color: 0x1c1c22, metalness: 0.5, roughness: 0.4 });
  const accent = new THREE.MeshStandardMaterial({ color: team.colors.primary, emissive: new THREE.Color(team.colors.primary).multiplyScalar(0.3) });
  const g = new THREE.Group();
  g.name = len > 1 ? 'ballRack' : 'moneyBallStand';
  const top = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.36), accent);
  top.name = 'top';
  top.position.y = 0.74;
  g.add(top);
  for (const dx of [-len / 2 + 0.06, len / 2 - 0.06]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.74, 0.3), mat);
    leg.name = 'leg';
    leg.position.set(dx, 0.37, 0);
    g.add(leg);
  }
  return g;
}
