/**
 * The spectators, as 3D figures: the game's own player models (see src/engine/models/playerModels.ts)
 * dressed as fans, sat in a stadium seat and posed. Nothing here ships with the game: bake.mjs draws
 * every fan from every side into the sprite sheets the arena's crowd is made of
 * (public/crowd, src/engine/crowd.ts).
 *
 * A fan is a player's body and head with:
 *   - the kit painted over as street clothes. The body's own shader already repaints the white kit
 *     and the skin (team colours, skin tone); a fan's adds sleeves, a covered chest and trouser
 *     legs where the texture has skin, by where the point is on the body;
 *   - its top drawn white, with a second picture (the mask pass) that says where the top, its
 *     lettering and the seat are, so the game can colour each fan's shirt and every arena's seats;
 *   - hair of any colour, and a cap, a beanie or longer hair on some;
 *   - a build of its own (height, width).
 */
import * as THREE from 'three';
import { Character } from '../../src/engine/character.ts';
import { TEAMS, type PlayerDef } from '../../src/data/teams.ts';
import { SKELETON_BONES, type SkeletonBone } from '../../src/engine/body.ts';
import type { Clip } from '../../src/engine/anim/clips.ts';
import clipData from './clips.json';
import { bodyTypeFor } from '../../src/engine/models/playerModels.ts';
import { SEAT } from '../../src/engine/crowdLayout.ts';
import { POSES, type Pose } from './poses.ts';

export type Pass = 'colour' | 'mask';

/** The ready-made clips a pose can take a moment from. */
export const CLIPS = clipData as unknown as Record<string, Clip>;

export interface FanLook {
  name: string;
  /** The player build it is made from. */
  body: 'p0' | 'p2' | 'p3' | 'p4' | 'p5';
  /** Standing height, metres. */
  height: number;
  /** Width against the model's own (shoulders, waist). */
  wide: number;
  /** 0..4, light to dark. */
  skin: number;
  head: 'c' | 'd' | 'e' | 'f' | 'g';
  /** Hair colour (the heads are painted black-haired). */
  hair?: string;
  /**
   * What is worn on top: a replica jersey on bare arms, a jersey over a T-shirt, a T-shirt or
   * long sleeves. The top is tinted by the game; `under` is the T-shirt under a jersey.
   */
  top: 'jersey' | 'jerseyTee' | 'tee' | 'long';
  under?: string;
  /** Trousers (or shorts) colour. */
  legs: string;
  shorts?: boolean;
  hat?: 'cap' | 'beanie';
  /** Hair past the ears: to the jaw or to the shoulders. */
  locks?: 'bob' | 'long';
  /** What is printed on the chest and back: a number (jerseys) or nothing. */
  print?: string;
  /** The seated pose it rests in. */
  idle: string;
  /** What it does in its seat when the game gets going: claps, or pumps a fist (the keener ones). */
  seated: 'clap' | 'pump';
  /** How it celebrates on its feet. */
  cheer: string;
}

/** The stand's lighting on a fan: bright from above and in front (the court), soft from the sides. */
export function fanLights(): THREE.Object3D {
  const g = new THREE.Group();
  g.add(new THREE.HemisphereLight(0xe6ecff, 0x2a2018, 1.15));
  const key = new THREE.DirectionalLight(0xfff4e6, 1.9);
  key.position.set(1.5, 6, 5);
  g.add(key);
  const fill = new THREE.DirectionalLight(0xbcd0ff, 0.55);
  fill.position.set(-4, 3, -1);
  g.add(fill);
  const back = new THREE.DirectionalLight(0xffffff, 0.5);
  back.position.set(2, 5, -5);
  g.add(back);
  return g;
}

/** Every material of a fan reads this: 0 draws it lit, 1 draws its mask. */
const passUniform = { value: 0 };
export function setPass(p: Pass) {
  passUniform.value = p === 'mask' ? 1 : 0;
}

/** Adds the mask pass to a material: `mask` is a GLSL vec3 (top, accent, seat). */
function withMask(mat: THREE.Material, mask: string, key: string, more?: (s: THREE.WebGLProgramParametersWithUniforms) => void) {
  const before = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    before.call(mat, s, r);
    s.uniforms.uFanPass = passUniform;
    more?.(s);
    s.fragmentShader = s.fragmentShader
      .replace('void main() {', 'uniform float uFanPass;\nvoid main() {')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n\tif ( uFanPass > 0.5 ) gl_FragColor = vec4( ${mask}, 1.0 );`);
  };
  mat.customProgramCacheKey = () => key;
}

const must = (src: string, find: string, put: string): string => {
  if (!src.includes(find)) throw new Error(`fan shader: the player shader no longer has "${find.slice(0, 50)}"`);
  return src.replace(find, put);
};

// ---------------------------------------------------------------------------
// Seat

let seatParts: { geo: THREE.BufferGeometry; mat: THREE.Material } | null = null;

function roundedSlab(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const x = w / 2;
  const y = h / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r);
  s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r);
  s.quadraticCurveTo(-x, -y, -x + r, -y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -d / 2);
  return g;
}

/** A stadium seat: a moulded back and pan between two arm frames. Drawn pale; the game tints it. */
export function buildSeat(): THREE.Object3D {
  const mat = new THREE.MeshStandardMaterial({ color: 0xc4c7ce, roughness: 0.5, metalness: 0 });
  withMask(mat, 'vec3( 0.0, 0.0, 1.0 )', 'fan-seat');
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.55, metalness: 0.3 });
  withMask(frameMat, 'vec3( 0.0 )', 'fan-seat-frame');
  const g = new THREE.Group();
  g.name = 'seat';
  const back = new THREE.Mesh(roundedSlab(SEAT.w, 0.46, 0.04, 0.09), mat);
  back.position.set(0, SEAT.top + 0.2, SEAT.backZ);
  back.rotation.x = -0.16;
  g.add(back);
  const pan = new THREE.Mesh(roundedSlab(SEAT.w - 0.02, 0.4, 0.055, 0.08), mat);
  pan.rotation.x = -Math.PI / 2 + 0.05;
  pan.position.set(0, SEAT.top - 0.03, -0.035);
  g.add(pan);
  for (const s of [-1, 1]) {
    const x = s * (SEAT.w / 2 + 0.03);
    const arm = new THREE.Mesh(roundedSlab(0.04, 0.3, 0.03, 0.014), frameMat);
    arm.rotation.x = -Math.PI / 2;
    arm.position.set(x, SEAT.top + 0.19, -0.09);
    g.add(arm);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.03, SEAT.top + 0.18, 0.07), frameMat);
    post.position.set(x, (SEAT.top + 0.18) / 2, -0.2);
    g.add(post);
  }
  return g;
}

// ---------------------------------------------------------------------------
// The fan

function hatMesh(kind: 'cap' | 'beanie'): THREE.Object3D {
  // In units of height, round the head's centre (the head group's own space).
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });
  withMask(mat, 'vec3( 1.0, 0.0, 0.0 )', 'fan-hat');
  if (kind === 'cap') {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), mat);
    dome.scale.set(0.0535, 0.05, 0.0655);
    dome.position.set(0, 0.021, 0.003);
    g.add(dome);
    const accent = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide });
    withMask(accent, 'vec3( 0.0, 1.0, 0.0 )', 'fan-hat-brim');
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.1, 24, 1, false, -Math.PI / 2, Math.PI), accent);
    brim.scale.set(0.047, 0.03, 0.058);
    brim.rotation.x = 0.12;
    brim.position.set(0, 0.0225, 0.056);
    g.add(brim);
  } else {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), mat);
    dome.scale.set(0.0575, 0.064, 0.066);
    dome.position.set(0, 0.012, 0.002);
    g.add(dome);
    const accent = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
    withMask(accent, 'vec3( 0.0, 1.0, 0.0 )', 'fan-hat-band');
    const band = new THREE.Mesh(new THREE.TorusGeometry(1, 0.13, 8, 28), accent);
    band.rotation.x = Math.PI / 2;
    band.scale.set(0.0555, 0.064, 0.085);
    band.position.set(0, 0.019, 0.002);
    g.add(band);
  }
  return g;
}

function locksMesh(kind: 'bob' | 'long', colour: string): THREE.Object3D {
  // A shell of hair round the back and sides of the head, open at the face.
  const mat = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.75 });
  withMask(mat, 'vec3( 0.0 )', 'fan-locks');
  const geo = new THREE.SphereGeometry(1, 28, 20);
  const p = geo.getAttribute('position');
  const drop = kind === 'long' ? 0.15 : 0.075;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);
    // Below the crown the hair hangs straight down; it is pulled back off the face.
    if (y < 0) {
      const t = -y;
      y = -t * drop / 0.05;
      const k = 1 - 0.18 * t;
      x *= k * (z > 0 ? 1 : 1.04);
      if (z > 0.15) z = 0.15 + (z - 0.15) * 0.25 - t * 0.1;
    }
    p.setXYZ(i, x * 0.0575, y > 0 ? y * 0.047 : y * 0.05, z * 0.061 - 0.004);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, 0.03, 0);
  return m;
}

/** The chest and back prints, white on clear (the game tints them): front on the left half. */
function printSheet(text: string | undefined): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const x = c.getContext('2d')!;
  if (text) {
    x.fillStyle = '#ffffff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = '900 96px Arial, sans-serif';
    x.fillText(text, 128, 150);
    x.font = '900 120px Arial, sans-serif';
    x.fillText(text, 384, 140);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface Fan {
  look: FanLook;
  /** The fan and its seat, the middle of the seat at the origin, facing +z. */
  root: THREE.Group;
  /** Puts it in a pose: one of POSES by name, or a pose itself. */
  pose(name: string | Pose): void;
  /**
   * Puts it part way along a path of poses (each at its own place along the way, in order): every
   * bone is turned part way from one to the next, and the feet are kept where they belong.
   */
  between(path: { at: number; pose: string | Pose }[], u: number): void;
  /** How far in front of the middle of the seat it is, metres: between its pelvis and its feet. */
  forward(): number;
  dispose(): void;
}

const BUILD: Record<FanLook['body'], Pick<PlayerDef, 'pos' | 'height' | 'id'>> = {
  p0: { pos: 'PG', height: 1.85, id: 'fan-p0' },
  p2: { pos: 'SF', height: 2.0, id: 'fan-p2' },
  p3: { pos: 'SF', height: 2.08, id: 'fan-p3' },
  p4: { pos: 'PF', height: 2.03, id: 'fan-b' },
  p5: { pos: 'C', height: 2.12, id: 'fan-p5' },
};

export function buildFan(look: FanLook, withSeat = false): Fan {
  const base = BUILD[look.body];
  const def: PlayerDef = { ...TEAMS[0].roster[0], ...base, look: undefined, skin: look.skin, hair: 0, number: 0, last: '' };
  // A white kit: the top is tinted by the game; the shorts are the fan's own trousers.
  const kit = { teamId: TEAMS[0].id, jersey: '#ffffff', trim: '#fefefe', shorts: look.legs, number: '#ffffff' };
  const c = new Character(def, kit, { head: look.head });
  if (bodyTypeFor(def) !== look.body) throw new Error(`fan: wanted body ${look.body}, the game gives ${bodyTypeFor(def)}`);
  for (const n of ['shadowBlob', 'selectionRing']) {
    const o = c.root.getObjectByName(n);
    o?.parent?.remove(o);
  }
  const k = look.height / def.height;
  c.root.scale.set(k * look.wide, k, k * (1 + (look.wide - 1) * 0.5));

  // --- the body: street clothes over the kit
  const body = c.root.getObjectByName('playerBody') as THREE.SkinnedMesh;
  const bm = body.material as THREE.MeshStandardMaterial;
  const jerseyOn = look.top === 'jersey' || look.top === 'jerseyTee';
  const sleeve = look.top === 'long' ? 0.262 : look.top === 'jersey' ? -1 : 0.075;
  const print = printSheet(look.print);
  const fanU = {
    // x: how far down the arm the sleeve comes (units of height from the shoulder; <0 none);
    // y: 1 when the sleeves and chest are the top itself (not a T-shirt under a jersey);
    // z: 1 for long trousers; w: 1 when the jersey's trim is the accent.
    uFan: { value: new THREE.Vector4(sleeve, jerseyOn ? 0 : 1, look.shorts ? 0 : 1, jerseyOn ? 1 : 0) },
    uFanUnder: { value: new THREE.Color(look.under ?? '#ffffff') },
    uFanLegs: { value: new THREE.Color(look.legs) },
  };
  withMask(bm, 'vec3( fanTop, fanAcc, 0.0 )', `fan-body`, (s) => {
    Object.assign(s.uniforms, fanU);
    s.uniforms.uKit = { value: print };
    let f = s.fragmentShader;
    f = must(f, 'uniform sampler2D uKit;', 'uniform vec4 uFan; uniform vec3 uFanUnder; uniform vec3 uFanLegs; uniform sampler2D uKit;');
    f = must(f, 'float tSkinM = 0.0;', 'float tSkinM = 0.0; float fWhite = 0.0; float fGrey = 0.0; float fLum = 0.0; float fShoe = 0.0; float fanTop = 0.0; float fanAcc = 0.0;');
    f = must(f, 'tSkinM = skin * ( 1.0 - shoe );', 'tSkinM = skin * ( 1.0 - shoe ); fWhite = white; fGrey = grey; fLum = lum; fShoe = shoe;');
    f = must(
      f,
      '\t{\n\t\t// The lettering:',
      `\t{
		// Street clothes: sleeves and a covered chest where the kit leaves skin, trouser legs.
		vec3 bp = vBindP;
		// The mesh is in an A-pose: the arms run out and down from the shoulders, so the hands are below the waist's height.
		float arm = smoothstep( 0.15, 0.18, abs( bp.x ) );
		float up = max( smoothstep( uTCut.x - 0.01, uTCut.x + 0.01, bp.y ), arm );
		float live = 1.0 - fShoe * ( 1.0 - arm );
		float along = dot( vec2( abs( bp.x ) - 0.101, bp.y - 0.774 ), vec2( 0.7071, -0.7071 ) );
		float neck = smoothstep( 0.8, 0.812, bp.y + 0.35 * abs( bp.x ) ) * ( 1.0 - smoothstep( 0.05, 0.062, abs( bp.x ) ) );
		// Whatever the kit leaves bare (skin, and the ragged texels at its edges).
		float bare = clamp( 1.0 - fWhite - fGrey, 0.0, 1.0 );
		float shadeS = mix( 0.92, clamp( pow( fLum / uTRef.z, 0.45 ), 0.72, 1.25 ), tSkinM );
		float sleeve = ( 1.0 - smoothstep( uFan.x - 0.005, uFan.x + 0.005, along ) ) * ( 1.0 - neck ) * step( 0.0, uFan.x );
		float cover = bare * up * live * sleeve;
		vec3 topC = mix( uFanUnder, vec3( 1.0 ), uFan.y );
		diffuseColor.rgb = mix( diffuseColor.rgb, topC * shadeS * 0.88, cover );
		tSkinM *= 1.0 - cover;
		float kitTop = fWhite * up * live;
		float trimTop = fGrey * up * live;
		fanTop = kitTop + cover * uFan.y + trimTop * ( 1.0 - uFan.w );
		fanAcc = trimTop * uFan.w;
		// Legs: the shorts' trim is the shorts'; long trousers cover the leg to the shoe.
		float low = ( 1.0 - up ) * ( 1.0 - fShoe );
		diffuseColor.rgb = mix( diffuseColor.rgb, uFanLegs * clamp( pow( fLum / uTRef.y, 0.35 ), 0.7, 1.25 ), fGrey * low );
		float leg = bare * low * uFan.z;
		diffuseColor.rgb = mix( diffuseColor.rgb, uFanLegs * shadeS * 0.9, leg );
		tSkinM *= 1.0 - leg;
	}
	{
		// The lettering:`,
    );
    f = must(f, 'diffuseColor.rgb = mix( diffuseColor.rgb, k.rgb, a );', 'diffuseColor.rgb = mix( diffuseColor.rgb, k.rgb, a ); fanAcc = max( fanAcc, a ); fanTop *= 1.0 - a;');
    s.fragmentShader = f;
  });

  // --- the head: hair colour
  const head = c.root.getObjectByName('playerHead') as THREE.Mesh;
  const hm = head.material as THREE.MeshStandardMaterial;
  const hair = { value: new THREE.Color(look.hair ?? '#0c0b0a') };
  withMask(hm, 'vec3( 0.0 )', 'fan-head', (s) => {
    s.uniforms.uFanHair = hair;
    let f = s.fragmentShader;
    f = must(f, 'uniform vec3 uPSkin;', 'uniform vec3 uFanHair; uniform vec3 uPSkin;');
    f = must(f, 'diffuseColor.rgb = mix( c, c * ( uPSkin / max( uPRef, vec3( 1e-3 ) ) ), skinM );', 'diffuseColor.rgb = mix( c + uFanHair * ( 0.75 + lum * 12.0 ), c * ( uPSkin / max( uPRef, vec3( 1e-3 ) ) ), skinM );');
    s.fragmentShader = f;
  });
  const seat = head.parent!;
  if (look.hat) seat.add(hatMesh(look.hat));
  if (look.locks) seat.add(locksMesh(look.locks, look.hair ?? '#0c0b0a'));

  const root = new THREE.Group();
  if (withSeat) root.add(buildSeat());
  root.add(c.root);

  const h = def.height;
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const D = Math.PI / 180;
  const BONES = Object.keys(c.bones) as SkeletonBone[];
  const X = new THREE.Vector3(1, 0, 0);
  const Y = new THREE.Vector3(0, 1, 0);
  /** Metres in the seat's space to the model's own (the figure is scaled to the fan's height and width). */
  const sc = new THREE.Vector3(k * look.wide, k, k * (1 + (look.wide - 1) * 0.5));
  /** A bone's place and turn in the model's own space (the figure's scale left out). */
  const at = (b: THREE.Object3D, out: THREE.Vector3) => c.root.worldToLocal(b.getWorldPosition(out));
  const turnOf = (b: THREE.Object3D, out: THREE.Quaternion) => {
    out.identity();
    for (let o: THREE.Object3D | null = b; o && o !== c.root; o = o.parent) out.premultiply(o.quaternion);
    return out;
  };
  const fan: Fan = {
    look,
    root,
    pose(name: string | Pose) {
      const p: Pose | undefined = typeof name === 'string' ? POSES[name] : name;
      if (!p) throw new Error(`fan: no pose ${name}`);
      for (const b of BONES) c.bones[b].quaternion.identity();
      let rise = 0;
      if (p.clip) {
        const cl = CLIPS[p.clip.name];
        if (!cl) throw new Error(`fan: no clip ${p.clip.name}`);
        const f = (((p.clip.t / cl.duration) % 1) + 1) % 1 * cl.frames;
        const i0 = Math.floor(f) % cl.frames;
        const i1 = (i0 + 1) % cl.frames;
        const N = SKELETON_BONES.length;
        SKELETON_BONES.forEach((b, n) => {
          c.bones[b].quaternion.fromArray(cl.rot, (i0 * N + n) * 4).slerp(q.fromArray(cl.rot, (i1 * N + n) * 4), f - Math.floor(f)).normalize();
        });
        // (The clip's drift across the floor is left out: the fan stays at its seat.)
        rise = (cl.hips[i0 * 3 + 1] + (cl.hips[i1 * 3 + 1] - cl.hips[i0 * 3 + 1]) * (f - Math.floor(f))) * h;
      }
      for (const [b, r] of Object.entries(p.rot) as [SkeletonBone, [number, number, number]][]) {
        if (!c.bones[b]) continue;
        c.bones[b].quaternion.copy(q.setFromEuler(e.set(r[0] * D, r[1] * D, r[2] * D, 'YXZ')));
      }
      // The pelvis: a seated fan's is set by the seat (metres, whatever its height), a standing one's by its legs.
      if (p.sit) {
        const lift = SEAT.top + (0.052 + 0.024) * look.height;
        c.hips.position.set(p.sit[0] / sc.x, (lift + p.sit[1]) / sc.y, (p.sit[2] - 0.1) / sc.z);
      } else {
        const s = p.stand ?? [0, 0, 0];
        c.hips.position.set(s[0] / sc.x, 0.535 * h + rise + s[1] / sc.y, (0.2 + s[2]) / sc.z);
      }
      legs(p);
      const moved = clipReach(p);
      // The arms reach for their hands twice: the shoulder moves a little as the arm lifts.
      for (let n = 0; n < 2; n++) {
        c.syncHelpers();
        arms(p, moved);
      }
      c.syncHelpers();
      root.updateMatrixWorld(true);
    },
    between(path, u) {
      let n = 0;
      while (n < path.length - 2 && u > path[n + 1].at) n++;
      const A = path[n];
      const B = path[n + 1];
      const t = Math.max(0, Math.min(1, (u - A.at) / (B.at - A.at)));
      const a = snapshot(A.pose);
      const b = snapshot(B.pose);
      BONES.forEach((name, i) => c.bones[name].quaternion.copy(a.rot[i]).slerp(b.rot[i], t));
      c.hips.position.lerpVectors(a.hips, b.hips, t);
      for (const side of ['l', 'r'] as const) keepFoot(side, a.feet[side].at.clone().lerp(b.feet[side].at, t), a.feet[side].turn.clone().slerp(b.feet[side].turn, t));
      c.syncHelpers();
      root.updateMatrixWorld(true);
    },
    forward() {
      const z = (b: THREE.Object3D) => root.worldToLocal(b.getWorldPosition(new THREE.Vector3())).z;
      return (z(c.hips) + (z(c.bones.lAnkle) + z(c.bones.rAnkle)) / 2) / 2;
    },
    dispose() {
      c.dispose();
      print.dispose();
    },
  };

  interface Snapshot {
    rot: THREE.Quaternion[];
    hips: THREE.Vector3;
    feet: Record<'l' | 'r', { at: THREE.Vector3; turn: THREE.Quaternion }>;
  }
  const snaps = new Map<string | Pose, Snapshot>();
  /** A pose as the bones have it (worked out once). */
  function snapshot(p: string | Pose): Snapshot {
    let s = snaps.get(p);
    if (!s) {
      fan.pose(p);
      const foot = (b: THREE.Object3D) => ({ at: at(b, new THREE.Vector3()), turn: turnOf(b, new THREE.Quaternion()) });
      s = { rot: BONES.map((b) => c.bones[b].quaternion.clone()), hips: c.hips.position.clone(), feet: { l: foot(c.bones.lAnkle), r: foot(c.bones.rAnkle) } };
      snaps.set(p, s);
    }
    return s;
  }

  /** Bends a leg a little more or less, in the plane it is already bent in, so its ankle is at `T` with the foot turned as `turn`. */
  function keepFoot(side: 'l' | 'r', T: THREE.Vector3, turn: THREE.Quaternion) {
    const hip = c.bones[`${side}Hip`];
    const knee = c.bones[`${side}Knee`];
    const ankle = c.bones[`${side}Ankle`];
    c.root.updateMatrixWorld(true);
    const H = at(hip, new THREE.Vector3());
    const K = at(knee, new THREE.Vector3());
    const A = at(ankle, new THREE.Vector3());
    const L1 = K.distanceTo(H);
    const L2 = A.distanceTo(K);
    const dist = Math.min(T.distanceTo(H), (L1 + L2) * 0.999);
    const bendOf = (d: number) => Math.PI - Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2))));
    const hipQ = turnOf(hip, new THREE.Quaternion());
    const kneeQ = turnOf(knee, new THREE.Quaternion());
    const axis = new THREE.Vector3().crossVectors(K.clone().sub(H), A.clone().sub(K));
    if (axis.lengthSq() < 1e-8) axis.copy(X).applyQuaternion(hipQ);
    axis.normalize();
    const more = new THREE.Quaternion().setFromAxisAngle(axis, bendOf(dist) - bendOf(A.distanceTo(H)));
    kneeQ.premultiply(more);
    const reachNow = A.clone().sub(K).applyQuaternion(more).add(K).sub(H).normalize();
    const swing = new THREE.Quaternion().setFromUnitVectors(reachNow, T.clone().sub(H).normalize());
    hipQ.premultiply(swing);
    kneeQ.premultiply(swing);
    hip.quaternion.copy(turnOf(c.hips, new THREE.Quaternion()).invert()).multiply(hipQ);
    knee.quaternion.copy(hipQ.clone().invert()).multiply(kneeQ);
    ankle.quaternion.copy(kneeQ.clone().invert()).multiply(turn);
  }

  /** Bends each leg so the foot is flat on the floor where the pose puts it. */
  function legs(p: Pose) {
    const hipsQ = turnOf(c.hips, new THREE.Quaternion());
    for (const side of ['l', 'r'] as const) {
      const hip = c.bones[`${side}Hip`];
      const knee = c.bones[`${side}Knee`];
      const ankle = c.bones[`${side}Ankle`];
      const foot = p.feet?.[side];
      if (!foot) continue;
      c.root.updateMatrixWorld(true);
      const hw = at(hip, new THREE.Vector3());
      const L1 = knee.position.length();
      const L2 = ankle.position.length();
      const sgn = side === 'l' ? -1 : 1;
      // The ankle: over the floor (the model's ankle stands 0.094 of its height above its sole).
      const target = new THREE.Vector3(hw.x + (sgn * foot[0]) / sc.x, 0.094 * h + (foot[2] ?? 0) / sc.y, hw.z + foot[1] / sc.z);
      const d = target.clone().sub(hw);
      const dist = Math.min(d.length(), (L1 + L2) * 0.999);
      const cosK = (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2);
      const kneeBend = Math.PI - Math.acos(Math.max(-1, Math.min(1, cosK)));
      const cosH = (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist);
      const hipIn = Math.acos(Math.max(-1, Math.min(1, cosH)));
      const aim = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), d.clone().normalize());
      // The knee bends forward: the thigh is lifted off the line to the foot about the axis across the body.
      const axis = X.clone().applyQuaternion(aim).normalize();
      const lift = new THREE.Quaternion().setFromAxisAngle(axis, -hipIn);
      hip.quaternion.copy(hipsQ).invert().multiply(lift).multiply(aim);
      knee.quaternion.setFromAxisAngle(X, kneeBend);
      // The foot stays flat, turned out a little.
      const shin = hipsQ.clone().multiply(hip.quaternion).multiply(knee.quaternion);
      ankle.quaternion.copy(shin.invert());
      if (foot[3]) ankle.quaternion.multiply(q.setFromAxisAngle(Y, sgn * foot[3] * D));
    }
  }

  /** Bends one arm so its wrist is at `T` (the model's own space), the elbow toward `pole`. */
  function reach(side: 'l' | 'r', T: THREE.Vector3, pole: THREE.Vector3) {
    const sh = c.bones[`${side}Shoulder`];
    const el = c.bones[`${side}Elbow`];
    const wr = c.bones[`${side}Wrist`];
    const S = at(sh, new THREE.Vector3());
    const L1 = el.position.length();
    const L2 = wr.position.length();
    const d = T.clone().sub(S);
    const dist = Math.max(Math.abs(L1 - L2) * 1.02, Math.min(d.length(), (L1 + L2) * 0.995));
    const dir = d.clone().normalize();
    const A = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist))));
    const axis = new THREE.Vector3().crossVectors(dir, pole).normalize();
    const u = dir.clone().applyAxisAngle(axis, A);
    const f = dir.clone().multiplyScalar(dist).addScaledVector(u, -L1).normalize();
    // The upper arm's own frame: -y along it, +z the way the forearm folds.
    const yL = u.clone().negate();
    let zL = f.clone().addScaledVector(u, -f.dot(u));
    if (zL.lengthSq() < 1e-6) zL = pole.clone().addScaledVector(u, -pole.dot(u)).negate();
    zL.normalize();
    const xL = new THREE.Vector3().crossVectors(yL, zL);
    const world = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xL, yL, zL));
    const parent = turnOf(sh.parent!, new THREE.Quaternion());
    sh.quaternion.copy(parent.invert()).multiply(world);
    el.quaternion.setFromAxisAngle(X, -Math.acos(Math.max(-1, Math.min(1, u.dot(f)))));
  }

  /** Where a clip has each wrist and which way its elbow points, before the hands are moved (see Pose.clipHands). */
  function clipReach(p: Pose): { l: [THREE.Vector3, THREE.Vector3]; r: [THREE.Vector3, THREE.Vector3] } | null {
    if (!p.clip || !p.clipHands) return null;
    c.syncHelpers();
    c.root.updateMatrixWorld(true);
    const one = (side: 'l' | 'r'): [THREE.Vector3, THREE.Vector3] => {
      const S = at(c.bones[`${side}Shoulder`], new THREE.Vector3());
      const E = at(c.bones[`${side}Elbow`], new THREE.Vector3());
      const W = at(c.bones[`${side}Wrist`], new THREE.Vector3());
      const pole = E.clone().sub(S.clone().add(W).multiplyScalar(0.5));
      if (pole.lengthSq() < 1e-6) pole.set(side === 'l' ? -1 : 1, -0.6, -0.5);
      const g = p.clipHands!;
      return [W.add(new THREE.Vector3((g[0] * look.height * (side === 'l' ? -1 : 1)) / sc.x, (g[1] * look.height) / sc.y, (g[2] * look.height) / sc.z)), pole.normalize()];
    };
    return { l: one('l'), r: one('r') };
  }

  /** Puts each hand where the pose wants it: the upper arm and forearm are turned to reach, the elbow toward `pole`. */
  function arms(p: Pose, moved: ReturnType<typeof clipReach>) {
    for (const side of ['l', 'r'] as const) {
      c.root.updateMatrixWorld(true);
      if (moved) reach(side, moved[side][0], moved[side][1]);
      const g = p.hands?.[side];
      if (!g) continue;
      const from = at(g.from === 'hips' ? c.bones.hips : g.from === 'head' ? c.bones.head : c.bones.chest, new THREE.Vector3());
      // The goal is in units of the fan's own height (in the seat's space), from that bone.
      const T = new THREE.Vector3((g.at[0] * look.height) / sc.x, (g.at[1] * look.height) / sc.y, (g.at[2] * look.height) / sc.z).add(from);
      reach(side, T, new THREE.Vector3(...(g.pole ?? [side === 'l' ? -1 : 1, -0.6, -0.5])));
      // The hand: rolled about the forearm, then bent at the wrist.
      c.bones[`${side}Wrist`].quaternion.setFromEuler(e.set((g.bend ?? 0) * D, (side === 'l' ? -1 : 1) * (g.roll ?? 0) * D, (side === 'l' ? -1 : 1) * (g.tilt ?? 0) * D, 'YXZ'));
    }
  }
  fan.pose(look.idle);
  return fan;
}
