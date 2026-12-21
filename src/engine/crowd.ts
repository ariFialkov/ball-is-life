/**
 * The crowd: every seat in the stands, and a spectator in most of them.
 *
 * The seats are real geometry (one small mesh, drawn once per seat in a single call). The
 * spectators are pictures: the game's player models, dressed as fans, were drawn ahead of time
 * from every side in a few poses (tools/crowd; the sheets are in public/crowd, laid out by
 * crowdLayout.ts), and each fan here is one flat card that turns to face the camera and shows the
 * picture taken from where the camera is. Thousands of them cost one draw call and two texture
 * reads a pixel.
 *
 * A fan has a look (which of the sheet's people), a size, a shirt colour and a trim colour (the
 * sheet's tops are white, and a second sheet says where they are), a side it supports, and a
 * number of its own that sets when it claps, when it gets to its feet and whether it is mirrored.
 * `setMood` is how the game tells the crowd how good the last few seconds were for each team.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TeamDef } from '../data/teams.ts';
import { Rng } from '../core/rng.ts';
import { CROWD, CROWD_M_PER_PX, CROWD_SIT_ROWS, SEAT, STAND, standSeats } from './crowdLayout.ts';

export interface CrowdOptions {
  home: TeamDef;
  away: TeamDef;
  /** Phones: the half-size sheets and a plainer seat. */
  mobile: boolean;
}

interface Sheets {
  map: THREE.Texture;
  mask: THREE.Texture;
  /** How many of the two have arrived: nothing is drawn until both have. */
  loaded: number;
}
const sheets: { hi?: Sheets; lo?: Sheets } = {};

/** The fans' sheets (loaded once, shared by every arena). */
function loadSheets(mobile: boolean): Sheets {
  const key = mobile ? 'lo' : 'hi';
  if (sheets[key]) return sheets[key]!;
  const base = `${import.meta.env.BASE_URL}crowd/fans`;
  const loader = new THREE.TextureLoader();
  const out: Sheets = { map: null!, mask: null!, loaded: 0 };
  const tex = (url: string, colour: boolean) => {
    const t = loader.load(url, () => out.loaded++);
    t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.userData.shared = true;
    return t;
  };
  out.map = tex(`${base}${mobile ? '-lo' : ''}.webp`, true);
  out.mask = tex(`${base}-mask${mobile ? '-lo' : ''}.webp`, false);
  return (sheets[key] = out);
}

/** The crowd's mood with nothing happening, and how fast (per second) it settles back to it. */
const CALM = 0.15;
const SETTLE = 0.28;

/** Shirt colours nobody's team owns. */
const PLAIN = ['#e9e9ea', '#d7d9de', '#1c1d22', '#2a2c33', '#55585f', '#8b8f98', '#27375a', '#3d5a80', '#6b2d2d', '#2f4f3a', '#7fa3c7', '#4a3f5c', '#30343c'];

const seatGeo: { hi?: THREE.BufferGeometry; lo?: THREE.BufferGeometry } = {};

/** One seat: a moulded back and pan, and the standard that carries the armrest it shares with the next seat. */
function seatGeometry(mobile: boolean): THREE.BufferGeometry {
  return (seatGeo[mobile ? 'lo' : 'hi'] ??= makeSeat(mobile));
}

function makeSeat(mobile: boolean): THREE.BufferGeometry {
  const paint = (g: THREE.BufferGeometry, v: number) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    flat.setAttribute('color', new THREE.BufferAttribute(new Float32Array(flat.getAttribute('position').count * 3).fill(v), 3));
    return flat;
  };
  // The back: a slab with its top corners rounded (a plain box on phones). It is drawn thousands of times, so every triangle counts.
  let back: THREE.BufferGeometry;
  if (mobile) back = new THREE.BoxGeometry(SEAT.w, 0.46, 0.04);
  else {
    const x = SEAT.w / 2;
    const r = 0.1;
    const s = new THREE.Shape();
    s.moveTo(-x, -0.23);
    s.lineTo(x, -0.23);
    s.lineTo(x, 0.23 - r);
    s.quadraticCurveTo(x, 0.23, x - r, 0.23);
    s.lineTo(-x + r, 0.23);
    s.quadraticCurveTo(-x, 0.23, -x, 0.23 - r);
    back = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false, curveSegments: 2 });
    back.translate(0, 0, -0.02);
  }
  back.rotateX(-0.16);
  back.translate(0, SEAT.top + 0.2, SEAT.backZ);
  const pan = new THREE.BoxGeometry(SEAT.w - 0.02, 0.055, 0.4);
  pan.rotateX(0.05);
  pan.translate(0, SEAT.top - 0.03, -0.035);
  const parts = [paint(back, 1), paint(pan, 1)];
  if (!mobile) {
    // The standard between this seat and the next, with the armrest they share on top.
    const post = new THREE.BoxGeometry(0.035, SEAT.top + 0.17, 0.09);
    post.translate(SEAT.pitch / 2, (SEAT.top + 0.17) / 2, -0.19);
    const arm = new THREE.BoxGeometry(0.05, 0.03, 0.3);
    arm.translate(SEAT.pitch / 2, SEAT.top + 0.185, -0.09);
    parts.push(paint(post, 0.12), paint(arm, 0.12));
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

const VERT = /* glsl */ `
attribute vec4 aSeat;   // the middle of the seat on its tread, and the way it faces
attribute vec4 aFan;    // which look, size, a number of its own (0..1), the side it is on (0 home, 1 away) plus 0.25 for a fan that pumps a fist in its seat
attribute vec3 aTop;
attribute vec3 aAccent;
attribute float aTone;
uniform float uTime;
uniform vec2 uMood;
varying vec2 vUv;
varying vec4 vCell;
varying vec3 vTop;
varying vec3 vAccent;
varying float vTone;
#include <common>
#include <fog_pars_vertex>

void main() {
	float rnd = aFan.z;
	float rnd2 = fract( rnd * 57.31 + 0.137 );
	float rnd3 = fract( rnd * 191.7 + 0.61 );
	float mood = aFan.w < 0.5 ? uMood.x : uMood.y;
	float keen = step( 0.125, fract( aFan.w ) );
	// The more a moment means to its side, the more of the crowd claps, then stands.
	float standing = step( 0.7 + 0.3 * rnd2, mood );
	// (A clap comes easily; a fist in the air takes a better play.)
	float clapping = step( mix( 0.28 + 0.4 * rnd, 0.5 + 0.28 * rnd, keen ), mood ) * ( 1.0 - standing );
	// Each fan goes round its frames at its own pace: the cheer on its feet, or the clap in its seat.
	float turn = fract( uTime * ( 1.3 + rnd3 * 0.65 ) + rnd * 7.0 );
	float frame = standing > 0.5
		? floor( turn * ${CROWD.STAND_FRAMES.toFixed(1)} )
		: clapping * ( 1.0 + floor( turn * ${(CROWD.SIT_FRAMES - 1).toFixed(1)} ) );

	vec3 fwd = vec3( sin( aSeat.w ), 0.0, cos( aSeat.w ) );
	vec3 base = ( modelMatrix * vec4( aSeat.xyz + fwd * ${CROWD.PIVOT_Z.toFixed(3)}, 1.0 ) ).xyz;
	vec3 toCam = cameraPosition - base;
	// Which side of the fan the camera is on: the fan is turned a little in its seat, and half of them are mirror images.
	float rel = atan( toCam.x, toCam.z ) - aSeat.w - ( rnd3 - 0.5 ) * 0.5;
	float mirror = step( 0.5, fract( rnd * 13.7 ) );
	rel = mix( rel, -rel, mirror );
	float yaws = standing > 0.5 ? ${CROWD.STAND_YAWS.toFixed(1)} : ${CROWD.SIT_YAWS.toFixed(1)};
	float yaw = mod( floor( rel / 6.2831853 * yaws + 0.5 + ( rnd2 - 0.5 ) * 0.35 ), yaws );
	float idx = standing > 0.5
		? ( aFan.x * ${CROWD.STAND_FRAMES.toFixed(1)} + frame ) * yaws + yaw
		: ( aFan.x * ${CROWD.SIT_FRAMES.toFixed(1)} + frame ) * yaws + yaw;
	float perRow = standing > 0.5 ? ${CROWD.STAND_PER_ROW.toFixed(1)} : ${CROWD.PER_ROW.toFixed(1)};
	float col = mod( idx, perRow );
	float row = floor( idx / perRow );
	vec2 cell = standing > 0.5 ? vec2( ${CROWD.STAND_W.toFixed(1)}, ${CROWD.STAND_H.toFixed(1)} ) : vec2( ${CROWD.CELL_W.toFixed(1)}, ${CROWD.SIT_H.toFixed(1)} );
	vec2 org = vec2( col * cell.x, standing * ${(CROWD_SIT_ROWS * CROWD.SIT_H).toFixed(1)} + row * cell.y );
	vec2 sheet = vec2( ${CROWD.SHEET_W.toFixed(1)}, ${CROWD.SHEET_H.toFixed(1)} );
	float u = mix( position.x + 0.5, 0.5 - position.x, mirror );
	vUv = vec2( ( org.x + u * cell.x ) / sheet.x, 1.0 - ( org.y + ( 1.0 - position.y ) * cell.y ) / sheet.y );
	// (Half a pixel in from the cell's edge, so a neighbour never shows.)
	vCell = vec4( ( org.x + 0.5 ) / sheet.x, 1.0 - ( org.y + cell.y - 0.5 ) / sheet.y, ( org.x + cell.x - 0.5 ) / sheet.x, 1.0 - ( org.y + 0.5 ) / sheet.y );

	// The card: upright, square to the camera.
	vec3 right = normalize( vec3( toCam.z, 0.0, -toCam.x ) );
	float size = aFan.y;
	float h = cell.y * ${(CROWD_M_PER_PX / Math.cos((CROWD.ELEVATION * Math.PI) / 180)).toFixed(6)} * size;
	float w = cell.x * ${CROWD_M_PER_PX.toFixed(6)} * size;
	float sway = sin( uTime * ( 0.5 + rnd2 * 0.5 ) + rnd * 40.0 ) * 0.012 * position.y;
	float hop = standing * abs( sin( uTime * ( 5.0 + rnd3 * 2.0 ) + rnd * 9.0 ) ) * 0.05;
	vec3 p = base + fwd * ( standing * ${(CROWD.STAND_PIVOT_Z - CROWD.PIVOT_Z).toFixed(3)} ) + right * ( position.x * w + sway ) + vec3( 0.0, position.y * h - ${CROWD.FLOOR.toFixed(3)} * size + hop, 0.0 );
	vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	// Depth: a seated fan's legs are nearer the camera than its back when seen from the front, so the
	// foot of the card is drawn as if it stood nearer (it then shows over its own seat and the step).
	float bias = mix( 0.12 + 0.42 * max( cos( rel ), 0.0 ), 0.04, position.y );
	vec4 near = mvPosition;
	near.xyz *= 1.0 - bias / max( length( mvPosition.xyz ), 1.0 );
	vec4 nearClip = projectionMatrix * near;
	gl_Position.z = nearClip.z / nearClip.w * gl_Position.w;

	vTop = aTop;
	vAccent = aAccent;
	vTone = aTone;
	#include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uMask;
uniform float uGain;
varying vec2 vUv;
varying vec4 vCell;
varying vec3 vTop;
varying vec3 vAccent;
varying float vTone;
#include <common>
#include <fog_pars_fragment>

void main() {
	vec2 uv = clamp( vUv, vCell.xy, vCell.zw );
	vec4 m = texture2D( uMask, uv );
	// The outline, kept crisp however small the fan is drawn.
	float a = ( m.a - 0.5 ) / max( fwidth( m.a ), 0.0001 ) + 0.5;
	#ifdef CROWD_COVERAGE
	if ( a <= 0.0 ) discard;
	#else
	if ( a < 0.5 ) discard;
	#endif
	vec3 c = texture2D( uMap, uv ).rgb;
	// The top takes the fan's shirt colour, its lettering the trim.
	c *= vec3( max( 1.0 - m.r - m.g, 0.0 ) ) + vTop * m.r + vAccent * m.g;
	gl_FragColor = vec4( c * vTone * uGain, clamp( a, 0.0, 1.0 ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`;

export class Crowd {
  readonly group = new THREE.Group();
  /** How many seats, and how many of them are taken. */
  readonly seats: number;
  readonly fans: number;
  private uniforms: { uTime: { value: number }; uMood: { value: THREE.Vector2 } };
  /** How much each side's fans have to shout about: home, away. */
  private mood = new THREE.Vector2(CALM, CALM);
  private last = 0;
  private sheets: Sheets;
  private fanMesh: THREE.Mesh;
  private seatMesh: THREE.InstancedMesh;

  constructor(opts: CrowdOptions) {
    const { home, away, mobile } = opts;
    this.group.name = 'crowd';
    const rng = new Rng(`crowd:${home.id}:${away.id}`);
    const places = standSeats();
    this.seats = places.length;

    // --- the seats, in the home team's colour
    const seatColour = new THREE.Color(home.colors.primary).lerp(new THREE.Color(0x0d0e13), 0.5);
    seatColour.offsetHSL(0, -0.05, 0.02);
    const seatMesh = new THREE.InstancedMesh(seatGeometry(mobile), new THREE.MeshLambertMaterial({ color: seatColour, vertexColors: true }), places.length);
    seatMesh.name = 'crowdSeats';
    const dummy = new THREE.Object3D();
    places.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.y = s.yaw;
      dummy.updateMatrix();
      seatMesh.setMatrixAt(i, dummy.matrix);
    });
    seatMesh.instanceMatrix.needsUpdate = true;
    seatMesh.frustumCulled = false;
    this.group.add(seatMesh);

    // --- the fans
    const taken = places.filter(() => !rng.chance(0.05));
    this.fans = taken.length;
    const n = taken.length;
    const aSeat = new Float32Array(n * 4);
    const aFan = new Float32Array(n * 4);
    const aTop = new Float32Array(n * 3);
    const aAccent = new Float32Array(n * 3);
    const aTone = new Float32Array(n);
    const col = new THREE.Color();
    const homeTops = [home.colors.primary, home.colors.primary, home.kits.home.jersey, home.colors.secondary];
    const awayTops = [away.colors.primary, away.kits.away.jersey];
    const put = (arr: Float32Array, i: number, hex: string, gain: number) => {
      col.set(hex);
      // (A shirt is never quite black or quite white once it is lit.)
      arr[i * 3] = Math.min(0.92, Math.max(0.02, col.r)) * gain;
      arr[i * 3 + 1] = Math.min(0.92, Math.max(0.02, col.g)) * gain;
      arr[i * 3 + 2] = Math.min(0.92, Math.max(0.02, col.b)) * gain;
    };
    taken.forEach((s, i) => {
      aSeat.set([s.x, s.y, s.z, s.yaw], i * 4);
      // One fan in eight came for the visitors; of the rest, over half wear the home colours.
      const visitor = home.id !== away.id && rng.chance(0.12);
      const colours = visitor ? rng.chance(0.75) : rng.chance(0.55);
      const top = colours ? rng.pick(visitor ? awayTops : homeTops) : rng.pick(PLAIN);
      const team = visitor ? away : home;
      const accent = colours ? (top === team.colors.primary ? rng.pick([team.colors.secondary, '#f4f4f4']) : team.colors.primary) : rng.pick(['#f4f4f4', '#d0d0d0', '#222226', top]);
      const fade = 0.9 + rng.next() * 0.2;
      put(aTop, i, top, fade);
      put(aAccent, i, accent, fade);
      const look = rng.int(0, CROWD.LOOKS - 1);
      aFan.set([look, 0.94 + rng.next() * 0.1, rng.next(), (visitor ? 1 : 0) + ((CROWD.KEEN_LOOKS as readonly number[]).includes(look) ? 0.25 : 0)], i * 4);
      // The arena's light falls off up the stands.
      aTone[i] = (0.84 + rng.next() * 0.16) * (1 - 0.3 * (s.row / (STAND.ROWS - 1)));
    });
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    geo.setAttribute('aSeat', new THREE.InstancedBufferAttribute(aSeat, 4));
    geo.setAttribute('aFan', new THREE.InstancedBufferAttribute(aFan, 4));
    geo.setAttribute('aTop', new THREE.InstancedBufferAttribute(aTop, 3));
    geo.setAttribute('aAccent', new THREE.InstancedBufferAttribute(aAccent, 3));
    geo.setAttribute('aTone', new THREE.InstancedBufferAttribute(aTone, 1));
    geo.instanceCount = n;
    const tex = loadSheets(mobile);
    this.sheets = tex;
    const uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uMap: { value: tex.map },
      uMask: { value: tex.mask },
      uTime: { value: 0 },
      uMood: { value: this.mood },
      uGain: { value: 0.8 },
    };
    this.uniforms = uniforms;
    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      fog: true,
      side: THREE.DoubleSide,
      // With the screen's own antialiasing the outline is blended by coverage; without it (phones) it is cut.
      alphaToCoverage: !mobile,
      defines: mobile ? {} : { CROWD_COVERAGE: '' },
    });
    const fans = new THREE.Mesh(geo, mat);
    fans.name = 'crowdFans';
    fans.frustumCulled = false;
    fans.visible = tex.loaded === 2;
    this.fanMesh = fans;
    this.seatMesh = seatMesh;
    this.group.add(fans);
  }

  /**
   * Something for one side's fans to shout about: 0.3 has a few of them clapping, 0.7 nearly all,
   * and from there up more and more get to their feet (1: everyone). It wears off by itself.
   */
  cheer(level: number, side: 'home' | 'away' | 'all' = 'home') {
    if (side !== 'away') this.mood.x = Math.max(this.mood.x, level);
    if (side !== 'home') this.mood.y = Math.max(this.mood.y, level);
  }

  update(t: number) {
    const dt = Math.min(0.1, Math.max(0, t - this.last));
    this.last = t;
    this.fanMesh.visible = this.sheets.loaded === 2;
    this.uniforms.uTime.value = t;
    const k = 1 - Math.exp(-dt * SETTLE);
    this.mood.x += (CALM - this.mood.x) * k;
    this.mood.y += (CALM - this.mood.y) * k;
  }

  /** Frees what this crowd alone holds (the sheets and the seat's shape are shared by every arena). */
  dispose() {
    this.fanMesh.geometry.dispose();
    (this.fanMesh.material as THREE.Material).dispose();
    this.seatMesh.dispose();
    (this.seatMesh.material as THREE.Material).dispose();
  }
}
