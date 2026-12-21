/**
 * Draws the crowd's pictures in the page (bake.mjs drives it, a few looks to a page): a fan
 * (looks.ts) in every one of its poses, from every side, each trimmed to the fan.
 *
 * Each picture is drawn large (SS times its size, on top of the canvas's own antialiasing) and
 * averaged down, twice: once lit, once as the mask (red: the top the game tints, green: its
 * lettering and trim). What comes back is raw pixels, colour times coverage with the coverage in
 * alpha; bake.mjs packs them on a sheet and pack.py turns that into the files the game loads.
 */
import * as THREE from 'three';
import { CROWD, CROWD_FRAMES, CROWD_VIEWS, F_CHEER, F_LIVELY, F_READY, F_RISE, viewAngle } from '../../src/engine/crowdLayout.ts';
import { preloadPlayerModels } from '../../src/engine/models/playerModels.ts';
import { buildFan, fanLights, setPass, type Fan } from './fan.ts';
import { FAN_LOOKS } from './looks.ts';
import { CHEERS, EXCITED, RISE } from './poses.ts';

const SS = 2;
/** The picture before it is trimmed, pixels, and where the floor under the fan is in it. */
const BW = 176;
const BH = 200;
const FLOOR = 28;

export interface Picture {
  look: number;
  frame: number;
  view: number;
  w: number;
  h: number;
  /** Its bottom left corner, pixels from the floor under the fan. */
  ox: number;
  oy: number;
  /** How far that spot is in front of the middle of the seat, millimetres. */
  z: number;
  colour: Uint8ClampedArray;
  mask: Uint8ClampedArray;
}

/** Puts a fan in one of its frames. */
export function poseFrame(fan: Fan, frame: number) {
  const { look } = fan;
  const lively = EXCITED[look.seated];
  const cheer = CHEERS[look.cheer];
  if (!lively || !cheer) throw new Error(`crowd: ${look.name}: no "${look.seated}" or no "${look.cheer}"`);
  if (frame < F_READY) fan.pose(look.idle);
  else if (frame < F_LIVELY) fan.between([{ at: 0, pose: look.idle }, { at: 1, pose: firstOf(lively) }], (frame - F_READY + 1) / (CROWD.READY + 1));
  else if (frame < F_RISE) fan.pose(lively((frame - F_LIVELY) / (CROWD.LIVELY - 1)));
  else if (frame < F_CHEER) fan.between([{ at: 0, pose: look.idle }, ...RISE, { at: 1, pose: firstOf(cheer) }], (frame - F_RISE + 1) / (CROWD.RISE + 1));
  else fan.pose(cheer((frame - F_CHEER) / (CROWD.CHEER - 1)));
}
/** (The same object every time, so a fan works the pose out once.) */
const firsts = new Map<unknown, ReturnType<(typeof CHEERS)[string]>>();
function firstOf(s: (typeof CHEERS)[string]) {
  if (!firsts.has(s)) firsts.set(s, s(0));
  return firsts.get(s)!;
}

export async function bakeLooks(looks: number[], put: (p: Picture) => void): Promise<string[]> {
  if (FAN_LOOKS.length !== CROWD.LOOKS) throw new Error(`crowd: ${FAN_LOOKS.length} looks, the layout has ${CROWD.LOOKS}`);
  if (!(await preloadPlayerModels(false))) throw new Error('crowd: the player models did not load');
  const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  renderer.setSize(BW * SS, BH * SS, false);
  const gl = renderer.getContext();
  const scene = new THREE.Scene();
  scene.add(fanLights());
  const el = (CROWD.ELEVATION * Math.PI) / 180;
  const m = 1 / CROWD.PX_PER_M;
  const cam = new THREE.OrthographicCamera((-BW / 2) * m, (BW / 2) * m, (BH - FLOOR) * m, -FLOOR * m, 0.1, 30);
  const px = new Uint8Array(BW * SS * BH * SS * 4);
  const clipped: string[] = [];

  /** Draws the scene and averages it down, top row first. */
  const shoot = (): Uint8ClampedArray => {
    renderer.render(scene, cam);
    gl.readPixels(0, 0, BW * SS, BH * SS, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const sum = new Uint32Array(BW * BH * 4);
    for (let y = 0; y < BH * SS; y++) {
      const to = (BH - 1 - Math.floor(y / SS)) * BW;
      for (let x = 0; x < BW * SS; x++) {
        const o = (y * BW * SS + x) * 4;
        if (!px[o + 3]) continue;
        const d = (to + ((x / SS) | 0)) * 4;
        sum[d] += px[o];
        sum[d + 1] += px[o + 1];
        sum[d + 2] += px[o + 2];
        sum[d + 3] += px[o + 3];
      }
    }
    const out = new Uint8ClampedArray(BW * BH * 4);
    for (let i = 0; i < out.length; i++) out[i] = sum[i] / (SS * SS);
    return out;
  };

  for (const li of looks) {
    const look = FAN_LOOKS[li];
    if ((look.seated === 'pump') !== (CROWD.KEEN_LOOKS as readonly number[]).includes(li)) throw new Error(`crowd: ${look.name} (look ${li}) ${look.seated}s in its seat, but CROWD.KEEN_LOOKS says otherwise`);
    const fan = buildFan(look);
    scene.add(fan.root);
    for (let frame = 0; frame < CROWD_FRAMES; frame++) {
      poseFrame(fan, frame);
      const z = Math.round(fan.forward() * 1000);
      const pivot = new THREE.Vector3(0, 0, z / 1000);
      for (let view = 0; view < CROWD_VIEWS; view++) {
        const a = (viewAngle(view) * Math.PI) / 180;
        cam.position.set(Math.sin(a) * Math.cos(el) * 10, Math.sin(el) * 10, pivot.z + Math.cos(a) * Math.cos(el) * 10);
        cam.lookAt(pivot);
        setPass('colour');
        const colour = shoot();
        setPass('mask');
        const mask = shoot();
        // Trim it to the fan, a pixel to spare, on even pixels (so the half-size sheet lines up).
        let [x0, x1, y0, y1] = [BW, -1, BH, -1];
        for (let y = 0; y < BH; y++) {
          for (let x = 0; x < BW; x++) {
            if (colour[(y * BW + x) * 4 + 3] < 6) continue;
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
          }
        }
        if (x0 === 0 || y0 === 0 || x1 === BW - 1 || y1 === BH - 1) clipped.push(`${look.name} frame ${frame} view ${view}`);
        x0 = Math.max(0, x0 - 1) & ~1;
        y0 = Math.max(0, y0 - 1) & ~1;
        x1 = Math.min(BW, (x1 + 3) & ~1);
        y1 = Math.min(BH, (y1 + 3) & ~1);
        const [w, h] = [x1 - x0, y1 - y0];
        const cut = (from: Uint8ClampedArray) => {
          const out = new Uint8ClampedArray(w * h * 4);
          for (let y = 0; y < h; y++) out.set(from.subarray(((y0 + y) * BW + x0) * 4, ((y0 + y) * BW + x1) * 4), y * w * 4);
          return out;
        };
        put({ look: li, frame, view, w, h, ox: x0 - BW / 2, oy: BH - FLOOR - y1, z, colour: cut(colour), mask: cut(mask) });
      }
    }
    scene.remove(fan.root);
    fan.dispose();
    // Let the page breathe (and the driver read the progress).
    console.log(`crowd: ${look.name} done`);
    await new Promise((r) => setTimeout(r, 0));
  }
  setPass('colour');
  renderer.dispose();
  return clipped;
}
