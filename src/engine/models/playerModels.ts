import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Kit, PlayerDef, TeamDef } from '../../data/teams.ts';
import { HEAD_CENTRE, RIG_BONES, type RigBone, type RigRest } from '../body.ts';
import { J } from '../bodyShape.ts';
import { DECAL_BOX, paintKitDecal } from '../jersey.ts';
import data from './data.json';

/**
 * The modelled players: a sculpted body per build (five of them, picked by position and height)
 * and a sculpted head (five, picked by hair style), in place of the bodies the game used to draw
 * from maths.
 *
 * Every body is one mesh with one painted texture: a white kit on a dark-skinned athlete. The
 * shader repaints it for each player: the white of the kit becomes the team's jersey and shorts
 * colours, the grey trim its trim, the skin the player's own tone, and the team name, the number
 * and the surname are projected onto the chest and back. The mesh is skinned to the game's own
 * skeleton plus a few helper bones (see HELPER_BONES in body.ts), so every animation drives it.
 *
 * The files are in public/models (bodies at two levels of detail, heads) and the numbers that go
 * with them in data.json: each body's rest pose, its bind matrices and where its kit sits.
 */

interface BodyType {
  /** Rest position of every bone, in units of height. */
  rest: RigRest;
  /** World matrix of every bone in the mesh's own (arms out) pose, in units of height. */
  bind: number[][];
  /** Where the chest lettering goes: hip and shoulder heights, half the chest's width. */
  decal: { hipsY: number; shY: number; halfW: number; jersey: string };
  /** How the texture reads: the brightness of its white kit, grey trim and skin, and the waist and ankle heights. */
  tint: { white: number; grey: number; skin: number; waist: number; ankle: number };
}

interface EyeDef {
  c: number[];
  a: number;
  turn: number;
  iris: string;
}

interface HeadDef {
  name: string;
  /** The skin tone the head was painted in. */
  skinRef: string;
  /** The hair styles (PlayerDef.hair) this head stands for. */
  styles: number[];
  eyes: EyeDef[];
}

const TYPES = data.types as unknown as Record<string, BodyType>;
const HEADS = data.heads as unknown as HeadDef[];

interface LoadedBody {
  geometry: THREE.BufferGeometry;
  map: THREE.Texture;
  /** The trunk's cross-sections from TORSO_Y0 up, one every TORSO_STEP: half width, half depth, centre depth. */
  torso: Float32Array;
}

const TORSO_Y0 = 0.42;
const TORSO_STEP = 0.02;
const TORSO_RINGS = 23;

interface Eye {
  c: THREE.Vector3;
  a: number;
  turn: number;
  ball: THREE.Vector3;
  r: number;
  iris: THREE.Color;
}

interface LoadedHead {
  def: HeadDef;
  geometry: THREE.BufferGeometry;
  map: THREE.Texture;
  eyes: Eye[];
}

const bodies = new Map<string, LoadedBody>();
const heads: LoadedHead[] = [];
let ready = false;
let loading: Promise<boolean> | null = null;

/** Whether the models are in memory: until they are (or if they cannot be fetched) players are drawn the old way. */
export function modelsReady(): boolean {
  return ready;
}

const BASE = `${import.meta.env.BASE_URL}models/`;

/**
 * Reads a model file: glTF in its text form (the platform's uploader takes no .glb), its geometry in
 * base64 and its texture a .jpg beside it (tools/models/convert.mjs writes both). It is put
 * together as a .glb in memory, so the loader never has to fetch a data: address.
 */
async function readModel(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const gltf = await res.json();
  const text = atob(gltf.buffers[0].uri.split(',')[1]);
  delete gltf.buffers[0].uri;
  const head = new TextEncoder().encode(JSON.stringify(gltf));
  const pad = (n: number) => (4 - (n % 4)) % 4;
  const jsonLen = head.length + pad(head.length);
  const binLen = text.length + pad(text.length);
  const out = new Uint8Array(28 + jsonLen + binLen);
  const view = new DataView(out.buffer);
  // The file's magic, version and length; then each chunk's length and kind ("JSON", "BIN").
  [0x46546c67, 2, out.length, jsonLen, 0x4e4f534a].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.fill(0x20, 20, 20 + jsonLen);
  out.set(head, 20);
  view.setUint32(20 + jsonLen, binLen, true);
  view.setUint32(24 + jsonLen, 0x004e4942, true);
  for (let i = 0; i < text.length; i++) out[28 + jsonLen + i] = text.charCodeAt(i);
  return out.buffer;
}

/**
 * Fetches every body and head once. `low` takes the lighter bodies (phones). Resolves to whether
 * the models can be used.
 */
export function preloadPlayerModels(low: boolean): Promise<boolean> {
  loading ??= (async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const mesh = async (url: string) => {
      const gltf = await loader.parseAsync(await readModel(url), url.slice(0, url.lastIndexOf('/') + 1));
      gltf.scene.updateMatrixWorld(true);
      let found: THREE.Mesh | null = null;
      gltf.scene.traverse((o) => {
        if (!found && (o as THREE.Mesh).isMesh) found = o as THREE.Mesh;
      });
      if (!found) throw new Error(`no mesh in ${url}`);
      return found as THREE.Mesh;
    };
    const texture = (m: THREE.Mesh) => {
      const map = (m.material as THREE.MeshStandardMaterial).map;
      if (!map) throw new Error('model has no texture');
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      return map;
    };
    await Promise.all([
      ...Object.keys(TYPES).map(async (type) => {
        const m = await mesh(`${BASE}bodies/${type}${low ? '-lo' : ''}.json`);
        // The file stores small integers and a transform: bake them into plain numbers, in units of height.
        const g = m.geometry.clone();
        g.applyMatrix4(m.matrixWorld);
        for (const name of Object.keys(g.attributes)) {
          const a = g.getAttribute(name) as THREE.BufferAttribute;
          if (name === 'skinIndex' || (!a.normalized && a.array instanceof Float32Array)) continue;
          const f = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = a.getComponent(i, k);
          g.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
        }
        const torso = measureTorso(g, TYPES[type]);
        easeShoulders(g, TYPES[type]);
        g.computeBoundingSphere();
        bodies.set(type, { geometry: g, map: texture(m), torso });
      }),
      ...HEADS.map(async (def, i) => {
        const m = await mesh(`${BASE}heads/${def.name}.json`);
        const eyes = def.eyes.map((e): Eye => ({ c: new THREE.Vector3(...e.c).add(new THREE.Vector3(0, 4e-4, 0)), a: e.a * 0.95, turn: e.turn, ball: new THREE.Vector3(), r: e.a * 0.95 * 1.3, iris: new THREE.Color(e.iris) }));
        heads[i] = { def, geometry: withEyeballs(m.geometry, eyes), map: texture(m), eyes };
      }),
    ]);
    ready = true;
    return true;
  })().catch((e) => {
    console.warn('Player models could not be loaded; drawing the built-in players.', e);
    return false;
  });
  return loading;
}

// ---------------------------------------------------------------------------
// The trunk's shape

/**
 * Measures the trunk of a body (the mesh that follows the hips, spine and chest) as a stack of
 * cross-sections, so the game knows where the body is when it keeps arms and the ball out of it.
 */
function measureTorso(g: THREE.BufferGeometry, type: BodyType): Float32Array {
  const pos = g.getAttribute('position');
  const idx = g.getAttribute('skinIndex');
  const wgt = g.getAttribute('skinWeight');
  // Everything that is not arm: at these heights that leaves the trunk and the seat of the shorts.
  const arm = new Set(RIG_BONES.map((b, i) => (/Shoulder|Elbow|Wrist|Forearm/.test(b) ? i : -1)));
  const out = new Float32Array(TORSO_RINGS * 3);
  const zf = new Float32Array(TORSO_RINGS).fill(-1);
  const zb = new Float32Array(TORSO_RINGS).fill(1);
  for (let i = 0; i < pos.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (arm.has(idx.getComponent(i, k))) w += wgt.getComponent(i, k);
    if (w > 0.3) continue;
    const f = (pos.getY(i) - TORSO_Y0) / TORSO_STEP;
    for (const n of [Math.floor(f), Math.ceil(f)]) {
      if (n < 0 || n >= TORSO_RINGS) continue;
      out[n * 3] = Math.max(out[n * 3], Math.abs(pos.getX(i)));
      zf[n] = Math.max(zf[n], pos.getZ(i));
      zb[n] = Math.min(zb[n], pos.getZ(i));
    }
  }
  // From the armpit up the trunk stops short of the shoulder joint: the arm grows out of it there.
  const [shX, shY] = type.rest.rShoulder;
  for (let n = 0; n < TORSO_RINGS; n++) {
    if (TORSO_Y0 + n * TORSO_STEP > shY - 0.08) out[n * 3] = Math.min(out[n * 3], shX - 0.02);
    out[n * 3 + 1] = zf[n] > zb[n] ? (zf[n] - zb[n]) / 2 : 0;
    out[n * 3 + 2] = zf[n] > zb[n] ? (zf[n] + zb[n]) / 2 : 0;
  }
  return out;
}

/** A body's trunk at height `y` (units of height): half width, half depth and how far forward its centre sits. */
export function bodyTorso(type: string, y: number): { rx: number; rz: number; cz: number } {
  const t = bodies.get(type)!.torso;
  const f = Math.min(TORSO_RINGS - 1, Math.max(0, (y - TORSO_Y0) / TORSO_STEP));
  const i = Math.min(TORSO_RINGS - 2, Math.floor(f));
  const a = f - i;
  return {
    rx: t[i * 3] + (t[i * 3 + 3] - t[i * 3]) * a,
    rz: t[i * 3 + 1] + (t[i * 3 + 4] - t[i * 3 + 1]) * a,
    cz: t[i * 3 + 2] + (t[i * 3 + 5] - t[i * 3 + 2]) * a,
  };
}

/**
 * Signed distance (units of height, approximate) from a point on a body's trunk to the edge of its
 * armhole, negative inside it: the same shape the built-in bodies use (see armholeDistance), round
 * this body's own shoulder joint.
 */
export function bodyArmhole(type: string, x: number, y: number): number {
  const [shX, shY] = TYPES[type].rest.rShoulder;
  const ax = Math.abs(x);
  const cy = shY - 0.02;
  const arm = (Math.hypot((ax - shX) / 0.052, (y - cy) / 0.06) - 1) * 0.052;
  return y > cy ? Math.min(arm, shX - 0.058 - ax) : arm;
}

// ---------------------------------------------------------------------------
// Which model

function hashId(id: string): number {
  let t = 0;
  for (let i = 0; i < id.length; i++) t = (t * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(t);
}

/** The body a player gets: by position and height, slight guards to big centres. */
export function bodyTypeFor(def: PlayerDef): string {
  const build = (() => {
    switch (def.pos) {
      case 'PG':
        return def.height < 1.9 ? 0 : 1;
      case 'SG':
        return def.height < 1.88 ? 0 : def.height > 1.98 ? 2 : 1;
      case 'SF':
        return def.height > 2.05 ? 3 : 2;
      case 'PF':
        return hashId(def.id) % 2 ? 3 : 4;
      default:
        return def.height > 2.08 || hashId(def.id) % 3 ? 5 : 4;
    }
  })();
  const type = build <= 1 ? 'p0' : `p${build}`;
  return TYPES[type] ? type : 'p0';
}

/** The rest pose a body brings: the skeleton is built to it, so the mesh and the bones agree. */
export function bodyRig(type: string): RigRest {
  return TYPES[type].rest;
}

function headFor(def: PlayerDef, avoid: readonly string[] = []): LoadedHead | null {
  const style = def.hair % 4;
  const all = heads.filter(Boolean);
  const fit = all.filter((h) => h.def.styles.includes(style));
  // Brothers share a look: they get the same head.
  const id = def.look ?? def.id;
  let a = 2166136261;
  for (let i = 0; i < id.length; i++) a = Math.imul(a ^ id.charCodeAt(i), 16777619);
  const pick = (from: LoadedHead[]) => (from.length ? from[(a >>> 0) % from.length] : null);
  const own = pick(fit.length ? fit : all);
  if (!own || !own.def.styles.some((st) => all.some((h) => avoid.includes(h.def.name) && h.def.styles.includes(st)))) return own;
  // Heads that stand for the same hair styles look alike: best is one that shares none with those taken.
  const taken = all.filter((h) => avoid.includes(h.def.name)).flatMap((h) => h.def.styles);
  const unlike = all.filter((h) => !h.def.styles.some((st) => taken.includes(st)));
  const free = (from: LoadedHead[]) => from.filter((h) => !avoid.includes(h.def.name));
  return pick(free(unlike)) ?? pick(free(fit)) ?? pick(free(all)) ?? own;
}

/**
 * Which head a player gets. With `avoid` (heads already on show next to him) he is given another
 * one if his own is among them: two players stood face to face in a menu never share a face.
 */
export function headNameFor(def: PlayerDef, avoid: readonly string[] = []): string | null {
  return headFor(def, avoid)?.def.name ?? null;
}

// ---------------------------------------------------------------------------
// Body

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

const bi = (name: RigBone) => RIG_BONES.indexOf(name);

/**
 * Hands some of the torso's weight round the armpit and the top of the shoulder to the bone that
 * turns half as far as the arm, so a raised arm stretches the side of the chest and does not
 * crease it.
 */
function easeShoulders(g: THREE.BufferGeometry, type: BodyType) {
  const pos = g.getAttribute('position');
  const idx = g.getAttribute('skinIndex');
  const wgt = g.getAttribute('skinWeight');
  if (!pos || !idx || !wgt) return;
  const trunk = new Set([bi('hips'), bi('spine'), bi('chest')]);
  const sides = [
    { half: bi('lShoulderHalf'), cl: bi('lClavicle'), sh: type.bind[bi('lShoulder')] },
    { half: bi('rShoulderHalf'), cl: bi('rClavicle'), sh: type.bind[bi('rShoulder')] },
  ];
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v);
    const y = pos.getY(v);
    const z = pos.getZ(v);
    const d = sides[x < 0 ? 0 : 1];
    const out = Math.abs(x) / Math.abs(d.sh[12]);
    const below = d.sh[13] - y;
    let g0 = smooth(0.4, 0.85, out) * smooth(-0.04, 0, below) * (1 - smooth(0.05, 0.24, below));
    if (g0 <= 0) continue;
    if (z > 0) g0 *= 0.55;
    const w = new Map<number, number>();
    let held = 0;
    for (let k = 0; k < 4; k++) {
      const b = idx.getComponent(v, k);
      const s = wgt.getComponent(v, k);
      if (s <= 0) continue;
      w.set(b, (w.get(b) ?? 0) + s);
      if (trunk.has(b) || b === d.cl) held += s;
    }
    const move = 0.75 * g0 * held;
    if (move < 0.001) continue;
    for (const [b, s] of w) if (trunk.has(b) || b === d.cl) w.set(b, s * (1 - move / held));
    w.set(d.half, (w.get(d.half) ?? 0) + move);
    const top = [...w.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4);
    const sum = top.reduce((a, e) => a + e[1], 0) || 1;
    for (let k = 0; k < 4; k++) {
      idx.setComponent(v, k, top[k]?.[0] ?? 0);
      wgt.setComponent(v, k, (top[k]?.[1] ?? 0) / sum);
    }
  }
  idx.needsUpdate = wgt.needsUpdate = true;
}

/** A soft warm rim on everything the models are made of. */
function rimMaterial(o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0, envMapIntensity: 0.7, ...o });
}

const RIM = `float rimF = pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 3.0 );
	outgoingLight += vec3( 1.0, 0.94, 0.89 ) * rimF * 0.22 * diffuseColor.rgb;
#include <opaque_fragment>`;

/**
 * The hands are sculpted relaxed: the palm, then the fingers bent forward at the knuckles and
 * straight on from there, a hook. To close one round a bar (a trophy's handle) the shader bends
 * the outer part of the fingers on round toward the palm before the mesh is skinned, in the wrist's
 * own frame (where, for the right hand, the fingers hang along -y, the palm faces -x and the thumb
 * is on the +z side; the left hand is its mirror in x).
 *
 * In that frame, in units of height: a bar gripped in the fist runs along z through CHANNEL (right
 * hand; the left's has x the other way). The fingers bend about an axis along z through PIVOT, the
 * more the further they are along it, up to TURN radians, all but the thumb.
 */
export const FIST = { CHANNEL: [-0.036, -0.062, -0.004] as const, PIVOT: [-0.03, -0.074] as const, TURN: 1.35 };

const r4 = (v: number) => v.toFixed(4);
/** The fist (see FIST): bends a point (or, with `dir`, a normal) of either hand. */
const FIST_GLSL = `
uniform vec2 uFist;
uniform mat4 uWristL; uniform mat4 uWristLInv; uniform mat4 uWristR; uniform mat4 uWristRInv;
float bilBoneW(float bone) {
  vec4 on = step(abs(skinIndex - vec4(bone)), vec4(0.5));
  return dot(on, skinWeight);
}
// One hand, in its wrist's frame, as the right hand (s = -1 mirrors the left onto it).
vec3 bilCurl(vec3 p, float s, float k, bool dir, vec3 at) {
  vec3 q = vec3(at.x * s, at.y, at.z);
  float w = (1.0 - smoothstep(-0.040, -0.026, q.x)) * (1.0 - smoothstep(-0.070, -0.058, q.y)) * (1.0 - smoothstep(0.016, 0.030, q.z));
  float a = -${r4(FIST.TURN)} * k * w;
  float c = cos(a), sn = sin(a);
  vec3 v = vec3(p.x * s, p.y, p.z);
  vec2 piv = dir ? vec2(0.0) : vec2(${r4(FIST.PIVOT[0])}, ${r4(FIST.PIVOT[1])});
  vec2 d = v.xy - piv;
  v.xy = vec2(d.x * c - d.y * sn, d.x * sn + d.y * c) + piv;
  return vec3(v.x * s, v.y, v.z);
}
vec3 bilFist(vec3 at, vec3 p, bool dir) {
  if (uFist.x + uFist.y < 0.001) return p;
  float hom = dir ? 0.0 : 1.0;
  float wr = bilBoneW(${RIG_BONES.indexOf('rWrist')}.0) * uFist.y;
  float wl = bilBoneW(${RIG_BONES.indexOf('lWrist')}.0) * uFist.x;
  if (wr > 0.001) {
    vec3 a = (uWristRInv * vec4(at, 1.0)).xyz;
    vec3 q = bilCurl((uWristRInv * vec4(p, hom)).xyz, 1.0, uFist.y, dir, a);
    p = mix(p, (uWristR * vec4(q, hom)).xyz, bilBoneW(${RIG_BONES.indexOf('rWrist')}.0));
  }
  if (wl > 0.001) {
    vec3 a = (uWristLInv * vec4(at, 1.0)).xyz;
    vec3 q = bilCurl((uWristLInv * vec4(p, hom)).xyz, -1.0, uFist.x, dir, a);
    p = mix(p, (uWristL * vec4(q, hom)).xyz, bilBoneW(${RIG_BONES.indexOf('lWrist')}.0));
  }
  return dir ? normalize(p) : p;
}
`;

export interface ModelBody {
  mesh: THREE.SkinnedMesh;
  /** Draws the lettering again (the web font has arrived). */
  repaint(): void;
  /** Closes each hand (0: as sculpted, 1: a fist round a bar; see FIST below). */
  fist(l: number, r: number): void;
  dispose(): void;
}


/**
 * A player's body: the shared mesh of his build, bound to his own bones and sized to his height,
 * with a material that repaints the texture in his team's kit and his skin tone.
 */
export function buildModelBody(type: string, bones: THREE.Bone[], h: number, who: { team: TeamDef; kit: Kit; def: PlayerDef }, skin: THREE.Color): ModelBody {
  const t = TYPES[type];
  const body = bodies.get(type)!;
  const { team, kit, def } = who;
  const decal = new THREE.CanvasTexture(paintKitDecal(team, kit, def, kit.jersey));
  decal.colorSpace = THREE.SRGBColorSpace;
  decal.anisotropy = 4;
  // The lettering box, fitted to this build's chest (the box is drawn for a reference body).
  const tall = (t.decal.shY - t.decal.hipsY) / 0.29;
  const wide = t.decal.halfW / 0.113;
  const box = new THREE.Vector4(DECAL_BOX.x * wide, t.decal.hipsY + (DECAL_BOX.y0 - J.hips) * tall, t.decal.hipsY + (DECAL_BOX.y1 - J.hips) * tall, 1);
  const uniforms = {
    uKit: { value: decal },
    uKitBox: { value: box },
    uTJersey: { value: new THREE.Color(kit.jersey) },
    uTShorts: { value: new THREE.Color(kit.shorts) },
    uTTrim: { value: new THREE.Color(kit.trim === kit.jersey ? team.colors.secondary : kit.trim) },
    uTSkin: { value: skin.clone() },
    uTRef: { value: new THREE.Vector4(t.tint.white, t.tint.grey, t.tint.skin, 1) },
    uTCut: { value: new THREE.Vector2(t.tint.waist, t.tint.ankle) },
  };
  // The wrists at bind (units of height) and back, for the fists.
  const wristAt = (name: RigBone) => new THREE.Matrix4().fromArray(t.bind[RIG_BONES.indexOf(name)]);
  const fistUniforms = {
    uFist: { value: new THREE.Vector2(0, 0) },
    uWristL: { value: wristAt('lWrist') },
    uWristLInv: { value: wristAt('lWrist').invert() },
    uWristR: { value: wristAt('rWrist') },
    uWristRInv: { value: wristAt('rWrist').invert() },
  };
  const mat = rimMaterial({ map: body.map, roughness: 0.62 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, fistUniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBindP;\nvarying vec3 vBindN;\n${FIST_GLSL}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = bilFist(position, objectNormal, true);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBindP = position;\nvBindN = normal;\ntransformed = bilFist(position, position, false);');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uKit; uniform vec4 uKitBox;
uniform vec3 uTJersey; uniform vec3 uTShorts; uniform vec3 uTTrim; uniform vec3 uTSkin; uniform vec4 uTRef; uniform vec2 uTCut;
varying vec3 vBindP; varying vec3 vBindN;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
	float tSkinM = 0.0;
	{
		// The kit and the skin, repainted: the texture is a white kit with grey trim on dark skin.
		vec3 c = diffuseColor.rgb;
		float y = vBindP.y * uTRef.w;
		float lum = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
		float mx = max( c.r, max( c.g, c.b ) ), mn = min( c.r, min( c.g, c.b ) );
		float sat = ( mx - mn ) / max( mx, 1e-4 );
		float shoe = 1.0 - smoothstep( uTCut.y - 0.01, uTCut.y + 0.01, y );
		float neutral = 1.0 - smoothstep( 0.16, 0.28, sat );
		float white = neutral * smoothstep( uTRef.y * 1.35, uTRef.x * 0.55, lum );
		float grey = neutral * ( 1.0 - white ) * smoothstep( uTRef.y * 0.12, uTRef.y * 0.4, lum );
		float skin = smoothstep( 0.22, 0.34, sat ) * step( c.b, c.r ) * ( 1.0 - neutral );
		vec3 kitC = mix( uTShorts, uTJersey, smoothstep( uTCut.x - 0.01, uTCut.x + 0.01, y ) );
		vec3 o = c;
		o = mix( o, kitC * min( 1.25, lum / uTRef.x ), white );
		// The trim keeps only a little of the texel's shading.
		o = mix( o, uTTrim * clamp( pow( lum / uTRef.y, 0.35 ), 0.7, 1.25 ), grey );
		// The skin keeps only soft shading, so it matches the head.
		o = mix( o, uTSkin * clamp( pow( lum / uTRef.z, 0.45 ), 0.72, 1.25 ), skin );
		diffuseColor.rgb = mix( o, c, shoe );
		tSkinM = skin * ( 1.0 - shoe );
	}
	{
		// The lettering: the front half of the sheet on the chest, the back half on the back.
		vec3 bp = vBindP * uKitBox.w;
		vec3 bn = normalize( vBindN );
		float side = bn.z >= 0.0 ? 1.0 : -1.0;
		float u = clamp( bp.x * side / ( 2.0 * uKitBox.x ) + 0.5, 0.0, 1.0 );
		float v = ( uKitBox.z - bp.y ) / ( uKitBox.z - uKitBox.y );
		float inBox = step( abs( bp.x ), uKitBox.x ) * step( 0.0, v ) * step( v, 1.0 );
		vec4 k = texture2D( uKit, vec2( side > 0.0 ? u * 0.5 : 0.5 + u * 0.5, 1.0 - v ) );
		float a = k.a * inBox * smoothstep( 0.3, 0.6, abs( bn.z ) );
		diffuseColor.rgb = mix( diffuseColor.rgb, k.rgb, a );
	}
	{
		// A little more colour and contrast than the scan has (the skin is already set, so it is left alone).
		vec3 pre = diffuseColor.rgb;
		float lum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
		diffuseColor.rgb = max( mix( vec3( lum ), diffuseColor.rgb, 1.08 ), 0.0 );
		diffuseColor.rgb = pow( diffuseColor.rgb, vec3( 1.05 ) ) * 1.03;
		diffuseColor.rgb = mix( diffuseColor.rgb, pre, tSkinM );
	}`,
      )
      .replace('#include <opaque_fragment>', RIM);
  };
  mat.customProgramCacheKey = () => 'bil-model-body';

  const mesh = new THREE.SkinnedMesh(body.geometry, mat);
  mesh.name = 'playerBody';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // The mesh is in units of height and the bones in metres: the bind matrix sizes it to the player.
  const inverses = t.bind.map((m) => {
    const b = new THREE.Matrix4().fromArray(m);
    b.elements[12] *= h;
    b.elements[13] *= h;
    b.elements[14] *= h;
    return b.invert();
  });
  mesh.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4().makeScale(h, h, h));
  return {
    mesh,
    repaint() {
      paintKitDecal(team, kit, def, kit.jersey, 1024, decal.image as HTMLCanvasElement);
      decal.needsUpdate = true;
    },
    fist(l, r) {
      fistUniforms.uFist.value.set(l, r);
    },
    dispose() {
      mesh.skeleton.dispose();
      mat.dispose();
      decal.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Head

/** Whether a point (in eye widths from the eye's centre) is inside the opening between the lids. */
const betweenLids = (x: number, y: number, towardNose: number) => {
  const r = Math.max(0, 1 - x * x);
  return Math.abs(x) < 1 && y < 0.42 * r ** 0.75 * (1 - 0.18 * towardNose) && y > -0.3 * r ** 0.9 * (1 + 0.12 * towardNose);
};

/**
 * The heads are sculpted with closed, painted-over eyes. This seats an eyeball behind each one
 * (as far forward as it goes without showing through the lids) and adds the two caps to the mesh;
 * the shader opens the lids over them.
 */
function withEyeballs(src: THREE.BufferGeometry, eyes: Eye[]): THREE.BufferGeometry {
  const pos = src.getAttribute('position');
  const index = src.getIndex();
  if (!pos || !index) return src;
  const n = pos.count;
  const d = new THREE.Vector3();
  const f = new THREE.Vector3();
  for (const e of eyes) {
    const fwd = new THREE.Vector3(Math.sin(e.turn), 0, Math.cos(e.turn));
    const across = new THREE.Vector3(Math.cos(e.turn), 0, -Math.sin(e.turn));
    const nose = Math.sign(e.c.x);
    const gap = 5e-4;
    const l = e.c.clone().addScaledVector(fwd, -(e.r + gap));
    let back = 0;
    for (let v = 0; v < n; v++) {
      d.fromBufferAttribute(pos, v);
      const a = d.clone().sub(e.c);
      const p = a.dot(across);
      const m = a.y;
      const z = a.dot(fwd);
      if (z < -0.02 || p * p + m * m > e.r * e.r || betweenLids(p / e.a, m / e.a, (p / e.a) * nose)) continue;
      f.copy(d).sub(l);
      const g = Math.sqrt(Math.max(0, e.r * e.r - f.dot(across) ** 2 - f.y ** 2));
      back = Math.max(back, l.clone().sub(e.c).dot(fwd) + g + gap - z);
    }
    e.ball = l.addScaledVector(fwd, -Math.min(back, e.r * 0.6));
  }
  const cap = new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, 1.22).rotateX(Math.PI / 2);
  const cp = cap.getAttribute('position');
  const cn = cap.getAttribute('normal');
  const ci = cap.getIndex()!;
  const m = cp.count;
  const total = n + m * eyes.length;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const a = src.getAttribute(name) as THREE.BufferAttribute;
    const arr = new Float32Array(total * a.itemSize);
    for (let v = 0; v < n; v++) for (let k = 0; k < a.itemSize; k++) arr[v * a.itemSize + k] = a.getComponent(v, k);
    eyes.forEach((e, i) => {
      const turn = new THREE.Matrix4().makeRotationY(e.turn);
      for (let v = 0; v < m; v++) {
        const at = (n + i * m + v) * a.itemSize;
        if (name === 'position') {
          f.fromBufferAttribute(cp, v).applyMatrix4(turn).multiplyScalar(e.r).add(e.ball);
          arr.set([f.x, f.y, f.z], at);
        } else if (name === 'normal') {
          f.fromBufferAttribute(cn, v).applyMatrix4(turn);
          arr.set([f.x, f.y, f.z], at);
        }
      }
    });
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  const eye = new Float32Array(total);
  eye.fill(1, n);
  out.setAttribute('aEye', new THREE.BufferAttribute(eye, 1));
  const idx = new Uint32Array(index.count + ci.count * eyes.length);
  for (let i = 0; i < index.count; i++) idx[i] = index.getX(i);
  eyes.forEach((_, e) => {
    for (let i = 0; i < ci.count; i++) idx[index.count + e * ci.count + i] = n + e * m + ci.getX(i);
  });
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

/** How much bigger than life the heads are drawn (the game's players have slightly large heads, to read from the stands). */
const HEAD_SCALE = 1.06 * 1.12;

export interface ModelHead {
  group: THREE.Group;
  dispose(): void;
}

/** A player's head, tinted to his skin tone, to hang on the head bone. */
export function buildModelHead(def: PlayerDef, skin: THREE.Color, h: number, name?: string): ModelHead | null {
  const head = (name && heads.find((x) => x && x.def.name === name)) || headFor(def);
  if (!head) return null;
  const [l, r] = head.eyes[0].c.x < 0 ? head.eyes : [head.eyes[1], head.eyes[0]];
  const uniforms = {
    uPSkin: { value: skin.clone() },
    uPRef: { value: new THREE.Color(head.def.skinRef) },
    uMEyeL: { value: new THREE.Vector4(l.c.x, l.c.y, l.c.z, l.a) },
    uMEyeR: { value: new THREE.Vector4(r.c.x, r.c.y, r.c.z, r.a) },
    uMBallL: { value: new THREE.Vector4(l.ball.x, l.ball.y, l.ball.z, l.r) },
    uMBallR: { value: new THREE.Vector4(r.ball.x, r.ball.y, r.ball.z, r.r) },
    uMTurn: { value: Math.abs(l.turn) },
    uMIris: { value: l.iris.clone().lerp(r.iris, 0.5) },
  };
  const mat = rimMaterial({ map: head.map, roughness: 0.6 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aEye;\nvarying vec3 vHP;\nvarying float vEye;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHP = position;\nvEye = aEye;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uPSkin; uniform vec3 uPRef;
uniform vec4 uMEyeL; uniform vec4 uMEyeR; uniform vec4 uMBallL; uniform vec4 uMBallR; uniform float uMTurn; uniform vec3 uMIris;
varying vec3 vHP; varying float vEye;
vec3 eyeLocal( vec3 p, vec4 e ) {
	float s = e.x > 0.0 ? 1.0 : -1.0;
	float t = uMTurn * s;
	vec3 q = p - e.xyz;
	return vec3( dot( q, vec3( cos( t ), 0.0, -sin( t ) ) ) * s, q.y, dot( q, vec3( sin( t ), 0.0, cos( t ) ) ) ) / e.w;
}
float lidTop( float u ) { return 0.42 * pow( max( 1.0 - u * u, 0.0 ), 0.75 ) * ( 1.0 - 0.18 * u ); }
float lidBot( float u ) { return -0.3 * pow( max( 1.0 - u * u, 0.0 ), 0.9 ) * ( 1.0 + 0.12 * u ); }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
	if ( vEye > 0.5 ) {
		// An eyeball: iris, pupil, the white, the lid's shadow and a catchlight.
		vec4 b = vHP.x > 0.0 ? uMBallR : uMBallL;
		vec4 e = vHP.x > 0.0 ? uMEyeR : uMEyeL;
		vec3 d = normalize( vHP - b.xyz );
		vec3 gaze = normalize( vec3( 0.0, -0.06, 1.0 ) );
		float ang = acos( clamp( dot( d, gaze ), -1.0, 1.0 ) );
		float irisR = 0.5, pupilR = 0.19;
		float ra = ang / irisR;
		vec3 irisC = mix( uMIris * 2.2, uMIris * 0.6, smoothstep( 0.4, 1.0, ra ) );
		float spoke = atan( d.y, d.x * sign( vHP.x ) );
		irisC *= 0.88 + 0.12 * sin( spoke * 23.0 ) * sin( spoke * 7.0 + 1.3 );
		irisC *= 1.0 - 0.45 * smoothstep( 0.8, 0.98, ra );
		vec3 sclera = vec3( 0.66, 0.6, 0.56 );
		vec3 c = mix( irisC, sclera, smoothstep( 0.97, 1.04, ra ) );
		c = mix( vec3( 0.012, 0.01, 0.009 ), c, smoothstep( pupilR / irisR - 0.05, pupilR / irisR + 0.03, ra ) );
		vec3 el = eyeLocal( vHP, e );
		float top = lidTop( clamp( el.x, -1.0, 1.0 ) );
		float shade = 1.0 - 0.6 * smoothstep( top - 0.42, top + 0.02, el.y );
		shade *= 1.0 - 0.35 * smoothstep( 0.55, 1.0, abs( el.x ) );
		c = mix( c, vec3( 0.45, 0.2, 0.17 ), ( 1.0 - smoothstep( -0.98, -0.74, el.x ) ) * 0.7 );
		vec2 cl = vec2( el.x * sign( vHP.x ) + 0.16 * sign( vHP.x ), el.y - 0.07 );
		float catchL = 1.0 - smoothstep( 0.045, 0.075, length( cl ) );
		c = mix( c * shade, vec3( 1.0, 0.97, 0.92 ), catchL * 0.9 * step( ra, 1.0 ) );
		diffuseColor.rgb = c;
	} else {
		// The neck stops where the body's collar starts.
		if ( vHP.y < -0.095 + 0.01 * smoothstep( 0.01, -0.05, vHP.z ) ) discard;
		vec3 c = diffuseColor.rgb;
		float lum = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
		float refL = dot( uPRef, vec3( 0.2126, 0.7152, 0.0722 ) );
		// Everything but the near-black paint (hair, brows) takes the player's skin tone, as a plain
		// ratio to the tone the head was painted in.
		float skinM = smoothstep( 0.012, 0.05, lum );
		diffuseColor.rgb = mix( c, c * ( uPSkin / max( uPRef, vec3( 1e-3 ) ) ), skinM );
		// Below the jaw the painted shadow fades to the body's skin.
		float nk = smoothstep( -0.066, -0.088, vHP.y ) * smoothstep( refL * 0.12, refL * 0.3, lum ) * 0.85;
		diffuseColor.rgb = mix( diffuseColor.rgb, uPSkin, nk );
		// The lids open over the eyeballs, with lashes, a crease and a soft socket.
		for ( int k = 0; k < 2; k ++ ) {
			vec4 e = k == 0 ? uMEyeL : uMEyeR;
			vec3 el = eyeLocal( vHP, e );
			if ( el.z < -0.9 || abs( el.x ) > 1.6 || abs( el.y ) > 1.2 ) continue;
			float u = el.x, top = lidTop( u ), bot = lidBot( u );
			if ( abs( u ) < 1.0 && el.y < top && el.y > bot ) discard;
			float au = abs( u );
			float lashW = 0.08 + 0.05 * smoothstep( -0.2, 0.9, u );
			float above = el.y - top;
			float lash = ( 1.0 - smoothstep( lashW * 0.6, lashW, above ) ) * step( -0.02, above ) * ( 1.0 - smoothstep( 0.92, 1.06, au ) );
			float flick = smoothstep( 0.8, 1.0, u ) * ( 1.0 - smoothstep( 1.0, 1.2, u ) ) * ( 1.0 - smoothstep( 0.0, 0.08, abs( el.y - 0.05 - ( u - 0.9 ) * 0.35 ) ) );
			lash = max( lash, flick );
			diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.025, 0.018, 0.014 ), lash * 0.92 );
			float crease = ( 1.0 - smoothstep( 0.0, 0.08, abs( el.y - top - 0.26 * ( 1.0 - au * au ) - 0.12 ) ) ) * ( 1.0 - smoothstep( 0.7, 1.0, au ) );
			diffuseColor.rgb *= 1.0 - 0.25 * crease;
			float under = bot - el.y;
			float lower = ( 1.0 - smoothstep( 0.0, 0.08, under ) ) * step( -0.02, under ) * ( 1.0 - smoothstep( 0.85, 1.0, au ) );
			diffuseColor.rgb *= 1.0 - 0.22 * lower;
			vec2 so = vec2( el.x / 1.5, ( el.y - 0.05 ) / 0.8 );
			diffuseColor.rgb *= 1.0 - 0.08 * exp( - dot( so, so ) * 2.0 );
		}
	}`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\tif ( vEye > 0.5 ) roughnessFactor = 0.22;')
      .replace('#include <opaque_fragment>', RIM);
  };
  mat.customProgramCacheKey = () => 'bil-model-head';
  const mesh = new THREE.Mesh(head.geometry, mat);
  mesh.name = 'playerHead';
  mesh.castShadow = true;
  const group = new THREE.Group();
  group.name = 'playerHeadSeat';
  group.add(mesh);
  const k = h * HEAD_SCALE;
  group.position.set(HEAD_CENTRE[0] * k, (HEAD_CENTRE[1] - J.head) * k, (HEAD_CENTRE[2] - 0.004) * k);
  group.scale.setScalar(k);
  return { group, dispose: () => mat.dispose() };
}
