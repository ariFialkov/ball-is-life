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
 * `cheer` is how the game tells the crowd something good has happened for a team.
 *
 * A picture cannot be bent from one pose into another, so a fan changes pose by fading: it shows
 * two pictures at once, one going and one coming (crowdAnim.ts works out which two, in each fan's
 * own time), and between sitting and standing the seated one is drawn out upward while the
 * standing one starts short, so the two meet as they cross.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TeamDef } from '../data/teams.ts';
import { Rng } from '../core/rng.ts';
import { FanStates } from './crowdAnim.ts';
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

const N = (x: number, d = 1) => x.toFixed(d);
const RISE = CROWD.STAND_PIVOT_Z - CROWD.PIVOT_Z;
const M_UP = CROWD_M_PER_PX / Math.cos((CROWD.ELEVATION * Math.PI) / 180);

const VERT = /* glsl */ `
attribute vec4 aSeat;   // the middle of the seat on its tread, and the way it faces
attribute vec4 aFan;    // which look, size, a number of its own (0..1)
attribute vec3 aAnim;   // the two pictures it shows (frame codes, see crowdAnim.ts) and how far it is from the first to the second
attribute vec3 aTop;
attribute vec3 aAccent;
attribute float aTone;
uniform float uTime;
varying vec2 vUvA;
varying vec2 vUvB;
varying vec4 vCellA;
varying vec4 vCellB;
varying float vMix;
varying vec3 vTop;
varying vec3 vAccent;
varying float vTone;
#include <common>
#include <fog_pars_vertex>

const vec2 SHEET = vec2( ${N(CROWD.SHEET_W)}, ${N(CROWD.SHEET_H)} );

// The cell of the sheet that holds one frame of this fan seen from one side: where it starts and how big it is (pixels), and whether it is a standing one.
void cellOf( float code, float rel, float jitter, out vec2 org, out vec2 size, out float standing ) {
	standing = step( ${N(CROWD.SIT_FRAMES - 0.5)}, code );
	float frame = code - standing * ${N(CROWD.SIT_FRAMES)};
	float yaws = mix( ${N(CROWD.SIT_YAWS)}, ${N(CROWD.STAND_YAWS)}, standing );
	float yaw = mod( floor( rel / 6.2831853 * yaws + 0.5 + jitter ), yaws );
	float idx = ( aFan.x * mix( ${N(CROWD.SIT_FRAMES)}, ${N(CROWD.STAND_FRAMES)}, standing ) + frame ) * yaws + yaw;
	float perRow = mix( ${N(CROWD.PER_ROW)}, ${N(CROWD.STAND_PER_ROW)}, standing );
	size = mix( vec2( ${N(CROWD.CELL_W)}, ${N(CROWD.SIT_H)} ), vec2( ${N(CROWD.STAND_W)}, ${N(CROWD.STAND_H)} ), standing );
	org = vec2( mod( idx, perRow ) * size.x, standing * ${N(CROWD_SIT_ROWS * CROWD.SIT_H)} + floor( idx / perRow ) * size.y );
}

// Where a point of the card (metres: across from its middle, up from its foot) falls in a picture.
// The picture may be narrower or shorter than the card, stand to one side of its middle (a standing
// fan is in front of its seat) and be stretched upward from the floor.
vec2 uvOf( vec2 local, vec2 org, vec2 size, float aside, float stretch, float scale, float mirror, out vec4 cell ) {
	float fl = ${N(CROWD.FLOOR, 3)} * scale;
	float u = ( local.x - aside ) / ( size.x * ${N(CROWD_M_PER_PX, 6)} * scale ) + 0.5;
	float v = ( ( local.y - fl ) / stretch + fl ) / ( size.y * ${N(M_UP, 6)} * scale );
	u = mix( u, 1.0 - u, mirror );
	// (Half a pixel in from the cell's edge, so a neighbour never shows.)
	cell = vec4( ( org.x + 0.5 ) / SHEET.x, 1.0 - ( org.y + size.y - 0.5 ) / SHEET.y, ( org.x + size.x - 0.5 ) / SHEET.x, 1.0 - ( org.y + 0.5 ) / SHEET.y );
	return vec2( ( org.x + u * size.x ) / SHEET.x, 1.0 - ( org.y + ( 1.0 - v ) * size.y ) / SHEET.y );
}

void main() {
	float rnd = aFan.z;
	float rnd2 = fract( rnd * 57.31 + 0.137 );
	float rnd3 = fract( rnd * 191.7 + 0.61 );

	vec3 fwd = vec3( sin( aSeat.w ), 0.0, cos( aSeat.w ) );
	vec3 base = ( modelMatrix * vec4( aSeat.xyz + fwd * ${N(CROWD.PIVOT_Z, 3)}, 1.0 ) ).xyz;
	vec3 toCam = cameraPosition - base;
	// Which side of the fan the camera is on: the fan is turned a little in its seat, and half of them are mirror images.
	float rel = atan( toCam.x, toCam.z ) - aSeat.w - ( rnd3 - 0.5 ) * 0.5;
	float mirror = step( 0.5, fract( rnd * 13.7 ) );
	rel = mix( rel, -rel, mirror );
	float jitter = ( rnd2 - 0.5 ) * 0.35;

	vec2 orgA, sizeA, orgB, sizeB;
	float upA, upB;
	cellOf( aAnim.x, rel, jitter, orgA, sizeA, upA );
	cellOf( aAnim.y, rel, jitter, orgB, sizeB, upB );
	float mixAB = aAnim.z;
	// How far it is from sitting to standing. On the way the seated picture is drawn out upward and
	// the standing one starts short, so the two meet as they fade one into the other.
	float rise = mix( upA, upB, mixAB );
	float tall = max( upA, upB );
	float between = tall - min( upA, upB );
	float sitStretch = 1.0 + 0.24 * rise * between;
	float standStretch = 1.0 - 0.24 * ( 1.0 - rise ) * between;

	// The card: upright, square to the camera, as big as the bigger of its two pictures.
	vec3 right = normalize( vec3( toCam.z, 0.0, -toCam.x ) );
	float size = aFan.y;
	vec2 card = mix( vec2( ${N(CROWD.CELL_W)}, ${N(CROWD.SIT_H)} ), vec2( ${N(CROWD.STAND_W)}, ${N(CROWD.STAND_H)} ), tall ) * vec2( ${N(CROWD_M_PER_PX, 6)}, ${N(M_UP, 6)} ) * size;
	vec2 local = vec2( position.x * card.x, position.y * card.y );
	// (A seated picture on a standing card sits back from the card's middle, as seen from here.)
	float back = dot( fwd, right ) * ${N(RISE, 3)};
	vUvA = uvOf( local, orgA, sizeA, ( upA - tall ) * back, mix( sitStretch, standStretch, upA ), size, mirror, vCellA );
	vUvB = uvOf( local, orgB, sizeB, ( upB - tall ) * back, mix( sitStretch, standStretch, upB ), size, mirror, vCellB );
	vMix = mixAB;

	float sway = sin( uTime * ( 0.5 + rnd2 * 0.5 ) + rnd * 40.0 ) * 0.012 * position.y;
	float hop = upA * upB * abs( sin( uTime * ( 5.0 + rnd3 * 2.0 ) + rnd * 9.0 ) ) * 0.05;
	vec3 p = base + fwd * ( tall * ${N(RISE, 3)} ) + right * ( local.x + sway ) + vec3( 0.0, local.y - ${N(CROWD.FLOOR, 3)} * size + hop, 0.0 );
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
uniform float uTime;
varying vec2 vUvA;
varying vec2 vUvB;
varying vec4 vCellA;
varying vec4 vCellB;
varying float vMix;
varying vec3 vTop;
varying vec3 vAccent;
varying float vTone;
#include <common>
#include <fog_pars_fragment>

// One picture at this point of the card: its colour times how much of it is there, and how much of it is there.
vec4 picture( vec2 uv, vec4 cell ) {
	vec2 at = clamp( uv, cell.xy, cell.zw );
	vec4 m = texture2D( uMask, at );
	// The outline, kept crisp however small the fan is drawn; nothing outside the picture's own cell.
	float a = clamp( ( m.a - 0.5 ) / max( fwidth( m.a ), 0.0001 ) + 0.5, 0.0, 1.0 );
	a *= step( cell.x, uv.x ) * step( uv.x, cell.z ) * step( cell.y, uv.y ) * step( uv.y, cell.w );
	vec3 c = texture2D( uMap, at ).rgb;
	// The top takes the fan's shirt colour, its lettering the trim.
	c *= vec3( max( 1.0 - m.r - m.g, 0.0 ) ) + vTop * m.r + vAccent * m.g;
	return vec4( c * a, a );
}

void main() {
	vec4 p = picture( vUvA, vCellA );
	// Part way from one picture to the next, the two are mixed: where only one of them has the fan, it shows through by that much.
	if ( vMix > 0.004 ) p = mix( p, picture( vUvB, vCellB ), vMix );
	float a = p.a;
	// A fine grain breaks up the steps a part-shown edge would otherwise take; it moves every frame, so the eye averages it away.
	vec2 px = gl_FragCoord.xy + 5.588238 * floor( mod( uTime * 60.0, 64.0 ) );
	float grain = fract( 52.9829189 * fract( dot( px, vec2( 0.06711056, 0.00583715 ) ) ) );
	#ifdef CROWD_COVERAGE
	a = a < 0.995 ? a + ( grain - 0.5 ) * 0.2 : a;
	if ( a <= 0.02 ) discard;
	#else
	if ( a < 0.08 + grain * 0.84 ) discard;
	#endif
	gl_FragColor = vec4( p.rgb / max( p.a, 0.0001 ) * vTone * uGain, clamp( a, 0.0, 1.0 ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`;

export class Crowd {
  readonly group = new THREE.Group();
  /** How many seats, and how many of them are taken. */
  readonly seats: number;
  readonly fans: number;
  private uniforms: { uTime: { value: number } };
  /** What each fan is doing (which pictures it shows): worked out here every frame and handed to the shader. */
  readonly states: FanStates;
  private animAttr: THREE.InstancedBufferAttribute;
  /** How much each side's fans have to shout about: home, away. */
  private mood = new THREE.Vector2(CALM, CALM);
  /** How long each side's mood holds before it starts to settle, seconds. */
  private hold = new THREE.Vector2(0, 0);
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
    const traits = { rnd: new Float32Array(n), keen: new Uint8Array(n), side: new Uint8Array(n) };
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
      const own = rng.next();
      aFan.set([look, 0.94 + rng.next() * 0.1, own, 0], i * 4);
      traits.rnd[i] = own;
      traits.keen[i] = (CROWD.KEEN_LOOKS as readonly number[]).includes(look) ? 1 : 0;
      traits.side[i] = visitor ? 1 : 0;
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
    this.states = new FanStates(traits);
    this.animAttr = new THREE.InstancedBufferAttribute(this.states.anim, 3);
    this.animAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAnim', this.animAttr);
    geo.instanceCount = n;
    const tex = loadSheets(mobile);
    this.sheets = tex;
    const uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uMap: { value: tex.map },
      uMask: { value: tex.mask },
      uTime: { value: 0 },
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
   * and from there up more and more get to their feet (1: everyone). Each fan reacts in its own
   * time, and it wears off by itself.
   */
  cheer(level: number, side: 'home' | 'away' | 'all' = 'home') {
    // The bigger the moment, the longer it lasts before the crowd starts to settle.
    const hold = 0.6 + 1.8 * level;
    if (side !== 'away' && level >= this.mood.x) {
      this.mood.x = level;
      this.hold.x = Math.max(this.hold.x, hold);
    }
    if (side !== 'home' && level >= this.mood.y) {
      this.mood.y = level;
      this.hold.y = Math.max(this.hold.y, hold);
    }
  }

  update(t: number) {
    const dt = Math.min(0.1, Math.max(0, t - this.last));
    this.last = t;
    this.fanMesh.visible = this.sheets.loaded === 2;
    this.uniforms.uTime.value = t;
    const k = 1 - Math.exp(-dt * SETTLE);
    this.hold.x -= dt;
    this.hold.y -= dt;
    if (this.hold.x <= 0) this.mood.x += (CALM - this.mood.x) * k;
    if (this.hold.y <= 0) this.mood.y += (CALM - this.mood.y) * k;
    if (this.states.step(dt, this.mood.x, this.mood.y)) this.animAttr.needsUpdate = true;
  }

  /** Frees what this crowd alone holds (the sheets and the seat's shape are shared by every arena). */
  dispose() {
    this.fanMesh.geometry.dispose();
    (this.fanMesh.material as THREE.Material).dispose();
    this.seatMesh.dispose();
    (this.seatMesh.material as THREE.Material).dispose();
  }
}
