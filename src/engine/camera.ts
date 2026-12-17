import * as THREE from 'three';
import { HALF_L, RIM_H, RIM_X } from './constants.ts';

export type CameraMode = '2k' | 'broadcast' | 'cinematic' | 'showcase' | 'contest' | 'manual';

/** Smooth camera controller with 2K-style and broadcast framing. */
export class CameraRig {
  mode: CameraMode = '2k';
  private pos = new THREE.Vector3(0, 8, 20);
  /** Targets for 'manual' mode (set every frame by the All-Star contests). */
  readonly manualPos = new THREE.Vector3(0, 4, 10);
  readonly manualLook = new THREE.Vector3(0, 1, 0);
  /** How far back the showcase camera stands (a roster needs more room than one player). */
  showcaseDist = 6.4;
  /** How the showcase is framed: its subject to one side of a menu, or two players either side of the middle. */
  showcaseFrame: 'side' | 'duo' = 'side';
  /** Smoothing rate for manual mode (higher = snappier). */
  manualRate = 3.5;
  private look = new THREE.Vector3(0, 1, 0);
  private targetPos = new THREE.Vector3();
  private targetLook = new THREE.Vector3();
  private cineShot = 0;
  private cineTime = 0;
  private cineSeed = 0;
  shake = 0;
  /** +1 when the offense attacks the +x basket. */
  attackDir: 1 | -1 = 1;
  private portrait = false;

  constructor(private camera: THREE.PerspectiveCamera) {}

  snap() {
    this.pos.copy(this.targetPos);
    this.look.copy(this.targetLook);
  }

  /** Compute the targets for the current mode and jump straight to them. */
  prime(focus: THREE.Vector3) {
    this.update(0.0001, focus, 0);
    this.snap();
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  /**
   * @param focus the ball position
   * @param dt frame time
   */
  update(dt: number, focus: THREE.Vector3, t: number) {
    this.portrait = window.innerWidth < window.innerHeight;
    switch (this.mode) {
      case '2k':
        this.update2k(focus);
        break;
      case 'broadcast':
        this.updateBroadcast(focus);
        break;
      case 'cinematic':
        this.updateCinematic(focus, dt, t);
        break;
      case 'showcase': {
        const d = this.showcaseDist;
        if (this.showcaseFrame === 'duo') {
          // Two players either side of the middle, seen square on. On a portrait screen they stand in
          // the top half of the picture (the menu is under them), so the camera looks down at their feet.
          // In landscape the name plates are across the top, so the players stand a little below the middle.
          this.targetPos.set(focus.x + Math.sin(t * 0.14) * 0.12, 1.02, d + Math.cos(t * 0.1) * 0.15);
          this.targetLook.set(focus.x, this.portrait ? 2 - 0.378 * d : 1.02, 0);
          break;
        }
        // The subject sits to the right of a landscape screen, clear of the menu on the left.
        const shift = this.portrait ? 0 : d * 0.3;
        this.targetPos.set(focus.x - shift + Math.sin(t * 0.12) * d * 0.1, 1.1 + d * 0.1, d + Math.cos(t * 0.1) * 0.4);
        // On a portrait screen the menu has the top half: look above the subject so it sits in the lower one.
        this.targetLook.set(focus.x - shift, this.portrait ? 1.25 + d * 0.26 : 1.25, 0);
        break;
      }
      case 'manual':
        this.targetPos.copy(this.manualPos);
        this.targetLook.copy(this.manualLook);
        break;
      case 'contest': {
        // Behind the shooter, framing both the player and the hoop.
        const rx = this.attackDir * RIM_X;
        const dx = rx - focus.x;
        const dz = -focus.z;
        const len = Math.hypot(dx, dz) || 1;
        const back = this.portrait ? 7 : 5.5;
        this.targetPos.set(focus.x - (dx / len) * back + (dz / len) * 1.6, this.portrait ? 4.2 : 3.0, focus.z - (dz / len) * back - (dx / len) * 1.6);
        this.targetLook.set(focus.x + dx * 0.55, 1.9, focus.z + dz * 0.55);
        break;
      }
    }
    const k = this.mode === 'cinematic' ? Math.min(1, dt * 1.6) : this.mode === 'manual' ? Math.min(1, dt * this.manualRate) : Math.min(1, dt * 4.5);
    this.pos.lerp(this.targetPos, k);
    this.look.lerp(this.targetLook, Math.min(1, dt * 6));
    this.camera.position.copy(this.pos);
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 0.6);
    }
    this.camera.lookAt(this.look);
  }

  private update2k(focus: THREE.Vector3) {
    const dir = this.attackDir;
    // Camera sits behind the offense, looking down court at the attacking basket.
    const behind = this.portrait ? 13.5 : 11.5;
    const height = this.portrait ? 8.5 : 6.6;
    const bx = THREE.MathUtils.clamp(focus.x, -HALF_L, HALF_L);
    // Camera x trails the ball but stops moving forward near the basket so the hoop stays framed.
    const camX = THREE.MathUtils.clamp(bx - dir * behind, -HALF_L - 6, HALF_L + 6);
    const limitedX = dir > 0 ? Math.min(camX, RIM_X - behind - 1.5) : Math.max(camX, -RIM_X + behind + 1.5);
    this.targetPos.set(limitedX, height, focus.z * 0.35);
    this.targetLook.set(bx + dir * 4.0, 1.6, focus.z * 0.55);
  }

  private updateBroadcast(focus: THREE.Vector3) {
    const bx = THREE.MathUtils.clamp(focus.x, -HALF_L, HALF_L);
    this.targetPos.set(bx * 0.55, this.portrait ? 11 : 8.5, this.portrait ? 24 : 19.5);
    this.targetLook.set(bx * 0.8, 1.2, focus.z * 0.3);
  }

  private updateCinematic(focus: THREE.Vector3, dt: number, t: number) {
    this.cineTime += dt;
    if (this.cineTime > 5.5) {
      this.cineTime = 0;
      this.cineShot = (this.cineShot + 1) % 5;
      this.cineSeed = Math.random();
      this.snapCine(focus);
    }
    const u = this.cineTime;
    switch (this.cineShot) {
      case 0: // Low baseline dolly.
        this.targetPos.set(this.attackDir * (HALF_L + 2.5), 0.9, -6 + u * 2.2);
        this.targetLook.set(focus.x, 1.4, focus.z);
        break;
      case 1: // High crane.
        this.targetPos.set(focus.x * 0.5 - 4 + u, 11 - u * 0.5, 16 - u * 1.4);
        this.targetLook.set(focus.x, 1.0, focus.z);
        break;
      case 2: // Close trailing cam.
        this.targetPos.set(focus.x - this.attackDir * 4.5, 2.2, focus.z + 3.5 - u * 0.4);
        this.targetLook.set(focus.x, 1.5, focus.z);
        break;
      case 3: // Hoop cam.
        this.targetPos.set(this.attackDir * (RIM_X + 1.2), RIM_H + 1.4, 2.4 - u * 0.6);
        this.targetLook.set(focus.x, 1.2, focus.z);
        break;
      default: // Sideline slow push.
        this.targetPos.set(focus.x * 0.6 + (this.cineSeed - 0.5) * 6, 3.6, 12.5 - u * 0.8);
        this.targetLook.set(focus.x, 1.3, focus.z);
    }
    void t;
  }

  private snapCine(focus: THREE.Vector3) {
    this.updateCinematic(focus, 0, 0);
    this.pos.copy(this.targetPos);
    this.look.copy(this.targetLook);
  }

  /** Converts a screen-space movement vector into a world-space xz direction. */
  moveToWorld(mx: number, my: number, out: THREE.Vector3) {
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    out.set(0, 0, 0).addScaledVector(right, mx).addScaledVector(fwd, my);
    return out;
  }
}
