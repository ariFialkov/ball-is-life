/**
 * Draws the crowd's sprite sheets in the page (bake.mjs drives it): every fan (looks.ts), in each
 * of its frames, from every side, into the cells crowdLayout.ts lays out.
 *
 * Each cell is drawn large (SS times its size, on top of the canvas's own antialiasing) and
 * averaged down, twice: once lit, once as the mask (red: the top the game tints, green: its
 * lettering and trim). What comes back is two sheets of raw pixels, colour times coverage with the
 * coverage in alpha; pack.py turns them into the files the game loads.
 */
import * as THREE from 'three';
import { CROWD, CROWD_M_PER_PX, CROWD_UP_FRAMES, crowdCell } from '../../src/engine/crowdLayout.ts';
import { preloadPlayerModels } from '../../src/engine/models/playerModels.ts';
import { buildFan, fanLights, setPass } from './fan.ts';
import { FAN_LOOKS } from './looks.ts';
import { CHEERS, EXCITED, RISE, type Pose } from './poses.ts';

const SS = 4;

export interface Sheets {
  w: number;
  h: number;
  colour: Uint8ClampedArray;
  mask: Uint8ClampedArray;
  /** Cells whose picture touches an edge (the fan does not fit). */
  clipped: string[];
}

export async function bakeSheets(progress?: (done: number, of: number) => void, only?: number[]): Promise<Sheets> {
  if (FAN_LOOKS.length !== CROWD.LOOKS) throw new Error(`crowd: ${FAN_LOOKS.length} looks, the layout has ${CROWD.LOOKS}`);
  if (!(await preloadPlayerModels(false))) throw new Error('crowd: the player models did not load');
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setClearColor(0x000000, 0);
  const gl = renderer.getContext();
  const scene = new THREE.Scene();
  scene.add(fanLights());

  const W = CROWD.SHEET_W;
  const H = CROWD.SHEET_H;
  const sheets: Sheets = { w: W, h: H, colour: new Uint8ClampedArray(W * H * 4), mask: new Uint8ClampedArray(W * H * 4), clipped: [] };
  const el = (CROWD.ELEVATION * Math.PI) / 180;
  const cam = new THREE.OrthographicCamera();
  const pivot = new THREE.Vector3();

  /** Draws the scene into one cell of a sheet. */
  const shoot = (into: Uint8ClampedArray, cell: { x: number; y: number; w: number; h: number }): boolean => {
    const cw = cell.w * SS;
    const ch = cell.h * SS;
    renderer.render(scene, cam);
    const px = new Uint8Array(cw * ch * 4);
    gl.readPixels(0, 0, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let edge = false;
    for (let y = 0; y < cell.h; y++) {
      for (let x = 0; x < cell.w; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let j = 0; j < SS; j++) {
          // (readPixels starts at the bottom row.)
          const row = (ch - 1 - (y * SS + j)) * cw;
          for (let i = 0; i < SS; i++) {
            const o = (row + x * SS + i) * 4;
            r += px[o];
            g += px[o + 1];
            b += px[o + 2];
            a += px[o + 3];
          }
        }
        const n = SS * SS;
        const o = ((cell.y + y) * W + cell.x + x) * 4;
        into[o] = r / n;
        into[o + 1] = g / n;
        into[o + 2] = b / n;
        into[o + 3] = a / n;
        if (a / n > 10 && (x === 0 || y === 0 || x === cell.w - 1 || y === cell.h - 1)) edge = true;
      }
    }
    return edge;
  };

  const looks = only ?? FAN_LOOKS.map((_, i) => i);
  if (RISE.length !== CROWD.RISE_FRAMES) throw new Error(`crowd: ${RISE.length} getting-up frames, the layout has ${CROWD.RISE_FRAMES}`);
  const total = looks.length * (CROWD.SIT_FRAMES * CROWD.SIT_YAWS + CROWD_UP_FRAMES * CROWD.STAND_YAWS);
  let done = 0;
  for (const li of looks) {
    const look = FAN_LOOKS[li];
    const fan = buildFan(look);
    scene.add(fan.root);
    const cheer = CHEERS[look.cheer];
    if (!cheer || cheer.length !== CROWD.STAND_FRAMES) throw new Error(`crowd: ${look.name} cheers "${look.cheer}", which is not a cheer of ${CROWD.STAND_FRAMES} frames`);
    const excited = EXCITED[look.seated];
    if (!excited || excited.length !== CROWD.SIT_FRAMES - 1) throw new Error(`crowd: ${look.name}: the seated frames are the resting pose and ${CROWD.SIT_FRAMES - 1} of "${look.seated}"`);
    if ((look.seated === 'pump') !== (CROWD.KEEN_LOOKS as readonly number[]).includes(li)) throw new Error(`crowd: ${look.name} (look ${li}) ${look.seated}s in its seat, but CROWD.KEEN_LOOKS says otherwise`);
    const frames: { pose: string | Pose; name: string; standing: boolean; frame: number }[] = [
      { pose: look.idle, name: look.idle, standing: false, frame: 0 },
      ...excited.map((c, i) => ({ pose: c, name: `${look.seated} ${i}`, standing: false, frame: 1 + i })),
      ...cheer.map((c, i) => ({ pose: c, name: `${look.cheer} ${i}`, standing: true, frame: i })),
      ...RISE.map((c, i) => ({ pose: c, name: `rise ${i}`, standing: true, frame: CROWD.STAND_FRAMES + i })),
    ];
    for (const f of frames) {
      fan.pose(f.pose);
      const yaws = f.standing ? CROWD.STAND_YAWS : CROWD.SIT_YAWS;
      pivot.set(0, 0, f.standing ? CROWD.STAND_PIVOT_Z : CROWD.PIVOT_Z);
      const hpx = f.standing ? CROWD.STAND_H : CROWD.SIT_H;
      const wpx = f.standing ? CROWD.STAND_W : CROWD.CELL_W;
      renderer.setSize(wpx * SS, hpx * SS, false);
      cam.left = (-wpx * CROWD_M_PER_PX) / 2;
      cam.right = (wpx * CROWD_M_PER_PX) / 2;
      cam.bottom = -CROWD.FLOOR;
      cam.top = hpx * CROWD_M_PER_PX - CROWD.FLOOR;
      cam.near = 0.1;
      cam.far = 30;
      cam.updateProjectionMatrix();
      for (let y = 0; y < yaws; y++) {
        // Side y: the camera stands that far round from straight in front of the fan, toward its +x.
        const a = (y / yaws) * Math.PI * 2;
        cam.position.set(pivot.x + Math.sin(a) * Math.cos(el) * 10, pivot.y + Math.sin(el) * 10, pivot.z + Math.cos(a) * Math.cos(el) * 10);
        cam.lookAt(pivot);
        const cell = crowdCell(li, f.standing, f.frame, y);
        setPass('colour');
        if (shoot(sheets.colour, cell)) sheets.clipped.push(`${look.name} ${f.name} side ${y}`);
        setPass('mask');
        shoot(sheets.mask, cell);
        done++;
      }
      progress?.(done, total);
      // Let the page breathe (and the driver read the progress).
      await new Promise((r) => setTimeout(r, 0));
    }
    scene.remove(fan.root);
    fan.dispose();
  }
  setPass('colour');
  renderer.dispose();
  return sheets;
}
