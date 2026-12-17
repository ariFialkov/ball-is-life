/**
 * Bakes Mixamo animations (FBX) onto the game's skeleton.
 *
 * The game's players are animated by code; the menus use a few ready-made idles as well. An FBX
 * from Mixamo moves Mixamo's skeleton, which has more bones and a different rest pose (arms out).
 * This plays each file, and for every frame works out the rotation of each of the game's bones
 * that puts it where Mixamo's is: the bone's turn away from its T-pose, applied to the game's own
 * bone as it would sit in a T-pose. The result is public/anim/clips.json: per clip, at 20 frames a
 * second, the hips' position (in units of body height) and a quaternion per bone.
 *
 * Mixamo's "Left" is the player's own left; the game's bones are named for the side of the screen
 * they are on when he faces the camera, so Mixamo's Left drives the game's r bones.
 *
 * Usage (the dev server must be running: npx vite --port 5173):
 *   node tools/anim/bake.mjs [--out=file.json] name=path/to/file.fbx [name=file.fbx ...]
 * Clips are added to the file that is there (public/anim/clips.json unless --out names another).
 * Needs Playwright (set PLAYWRIGHT to its module path when it is not installed in the project).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
// --out=<file> writes somewhere else (the menu-video tool keeps its own clips, which the game does not load).
const outArg = args.find((a) => a.startsWith('--out='));
const out = outArg ? path.resolve(outArg.slice(6)) : path.join(root, 'public/anim/clips.json');
const jobs = args.filter((a) => !a.startsWith('--')).map((a) => a.split('='));
const FPS = 20;

const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto((process.env.URL ?? 'http://localhost:5173') + '/?noreel', { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__app, null, { timeout: 120000 });

const clips = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {};
for (const [name, file] of jobs) {
  const bytes = fs.readFileSync(file).toString('base64');
  const clip = await page.evaluate(
    async ({ bytes, FPS }) => {
      const THREE = await import('/node_modules/.vite/deps/three.js').catch(() => import('three'));
      const { FBXLoader } = await import('/node_modules/three/examples/jsm/loaders/FBXLoader.js');
      const { SKELETON_BONES } = await import('/src/engine/body.ts');
      const { J } = await import('/src/engine/bodyShape.ts');
      const buf = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)).buffer;
      const obj = new FBXLoader().parse(buf, '');
      const anim = obj.animations[0];
      const bones = {};
      obj.traverse((o) => {
        if (o.isBone || o.type === 'Bone' || /^mixamorig/.test(o.name)) bones[o.name.replace(/^mixamorig\d*:?/, '')] = o;
      });
      // Game bone -> Mixamo bone. The game's l/r are screen sides (see the header).
      const MAP = { hips: 'Hips', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head', rShoulder: 'LeftArm', rElbow: 'LeftForeArm', rWrist: 'LeftHand', lShoulder: 'RightArm', lElbow: 'RightForeArm', lWrist: 'RightHand', rHip: 'LeftUpLeg', rKnee: 'LeftLeg', rAnkle: 'LeftFoot', lHip: 'RightUpLeg', lKnee: 'RightLeg', lAnkle: 'RightFoot' };
      const PARENT = { hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', lShoulder: 'chest', lElbow: 'lShoulder', lWrist: 'lElbow', rShoulder: 'chest', rElbow: 'rShoulder', rWrist: 'rElbow', lHip: 'hips', lKnee: 'lHip', lAnkle: 'lKnee', rHip: 'hips', rKnee: 'rHip', rAnkle: 'rKnee' };
      for (const b of SKELETON_BONES) if (!bones[MAP[b]]) throw new Error(`no Mixamo bone ${MAP[b]}`);
      // The game's rest pose has the arms down; in a T-pose its arm bones are turned out to the side.
      const Z = new THREE.Vector3(0, 0, 1);
      const tpose = (b) => new THREE.Quaternion().setFromAxisAngle(Z, /^r(Shoulder|Elbow|Wrist)$/.test(b) ? Math.PI / 2 : /^l(Shoulder|Elbow|Wrist)$/.test(b) ? -Math.PI / 2 : 0);
      // Mixamo's own rest pose is the T-pose: the pose the file holds before the animation plays.
      obj.updateMatrixWorld(true);
      const q0 = {};
      const q = new THREE.Quaternion();
      for (const b of SKELETON_BONES) q0[b] = bones[MAP[b]].getWorldQuaternion(new THREE.Quaternion()).invert();
      const p0 = bones.Hips.getWorldPosition(new THREE.Vector3());
      const foot0 = Math.min(bones.LeftFoot.getWorldPosition(new THREE.Vector3()).y, bones.RightFoot.getWorldPosition(new THREE.Vector3()).y);
      // Hips height above the ankles, there and here: how far Mixamo's hips move in units of ours.
      const k = (J.hips - J.ankleY) / (p0.y - foot0);
      const mixer = new THREE.AnimationMixer(obj);
      mixer.clipAction(anim).play();
      const n = Math.max(2, Math.round(anim.duration * FPS));
      const hips = [];
      const rot = [];
      const world = {};
      const p = new THREE.Vector3();
      let start = null;
      for (let f = 0; f < n; f++) {
        mixer.setTime((f / n) * anim.duration);
        obj.updateMatrixWorld(true);
        bones.Hips.getWorldPosition(p);
        // Sideways and forward from where the clip starts (so a clip never begins off its mark), up from standing.
        start ??= p.clone();
        hips.push((p.x - start.x) * k, (p.y - p0.y) * k, (p.z - start.z) * k);
        for (const b of SKELETON_BONES) {
          bones[MAP[b]].getWorldQuaternion(q);
          world[b] = q.clone().multiply(q0[b]).multiply(tpose(b));
          const local = PARENT[b] ? world[PARENT[b]].clone().invert().multiply(world[b]) : world[b].clone();
          rot.push(local.x, local.y, local.z, local.w);
        }
      }
      const r4 = (v) => Math.round(v * 1e4) / 1e4;
      return { fps: FPS, frames: n, duration: anim.duration, hips: hips.map(r4), rot: rot.map(r4) };
    },
    { bytes, FPS },
  );
  clips[name] = clip;
  console.log(name, clip.frames, 'frames,', clip.duration.toFixed(2), 's');
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(clips));
console.log('wrote', out, Math.round(fs.statSync(out).size / 1024), 'KB');
await browser.close();
