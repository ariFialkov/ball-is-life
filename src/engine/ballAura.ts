import * as THREE from 'three';
import { BALL_R } from './constants.ts';

/**
 * The ball of a player on a streak: on fire (flames roaring up off it, embers spitting from it, a
 * hot orange glow, the leather lit from inside) or ice cold (a frosted blue ball radiating ice
 * crystals and snow, more the faster it moves, with cold steam rising off it). Thrown, either one
 * keeps a short tail close behind the ball, not a long streak. It fades in when he gets the ball and out when it leaves him, never
 * snapping on or off, and goes out completely before changing from one to the other.
 *
 * The effects are one small particle system (points in a shader). Each particle is born on the
 * ball's surface and its seed says what it is: fire is flame (most) or ember (a few, small, bright,
 * flying higher); frost is crystal, snowflake or steam. They fly off the ball, trail behind its
 * motion and fade through their colours over their short lives.
 */
export type AuraKind = 'fire' | 'frost';

const N = 520;
/** How fast it fades in or out (per second: a little under half a second either way). */
const FADE = 2.6;
/** How much of the ball's own velocity a new particle starts with: the rest is how fast it is left behind. */
const CARRY = 0.78;
/** Seeds above these are embers (fire), and steam / snowflakes (frost). */
const EMBER = 0.86;
const STEAM = 0.74;
const FLAKE = 0.46;

const VERT = /* glsl */ `
attribute float aAge;
attribute float aSeed;
uniform float uViewH;
uniform float uKind;
varying float vAge;
varying float vSeed;
void main() {
  vAge = aAge;
  vSeed = aSeed;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float size;
  if (uKind < 0.5) {
    // Flames swell then shrink; embers are sparks.
    size = aSeed > ${EMBER} ? 0.035 + 0.02 * (1.0 - aAge) : (0.16 + 0.22 * sin(min(aAge, 1.0) * 3.14159)) * (0.7 + 0.6 * aSeed);
  } else {
    // Steam puffs grow as they rise; snowflakes are soft and small; crystals are tiny.
    size = aSeed > ${STEAM} ? 0.2 + 0.3 * aAge : aSeed > ${FLAKE} ? 0.085 + 0.05 * aSeed : 0.07 + 0.05 * aSeed;
  }
  // (Metres to pixels at this distance: the drawing buffer's height and the camera's field of view.)
  gl_PointSize = aAge >= 1.0 ? 0.0 : size * 0.5 * uViewH * projectionMatrix[1][1] / -mv.z;
}
`;

const FRAG = /* glsl */ `
uniform float uKind;
uniform float uLevel;
uniform float uTime;
varying float vAge;
varying float vSeed;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float a;
  vec3 col;
  if (uKind < 0.5) {
    if (vSeed > ${EMBER}) {
      // An ember: a hot point, yellow-white cooling to orange.
      col = mix(vec3(1.0, 0.97, 0.75), vec3(1.0, 0.45, 0.05), vAge);
      a = pow(1.0 - r, 2.0) * 1.6 * (1.0 - vAge * 0.7);
    } else {
      // Flame: a soft blob, white-yellow at birth, orange, then deep red as it dies.
      float soft = pow(1.0 - r, 1.4);
      col = mix(vec3(1.0, 0.96, 0.72), vec3(1.0, 0.48, 0.06), smoothstep(0.0, 0.35, vAge));
      col = mix(col, vec3(0.9, 0.1, 0.02), smoothstep(0.35, 1.0, vAge));
      a = soft * pow(1.0 - vAge, 1.0) * 1.15;
    }
  } else if (vSeed > ${STEAM}) {
    // Cold steam: a soft pale-blue puff, thinning as it rises.
    col = vec3(0.62, 0.84, 1.0);
    a = pow(1.0 - r, 2.2) * 0.42 * sin(min(vAge, 1.0) * 3.14159);
  } else if (vSeed > ${FLAKE}) {
    // A snowflake: a soft six-armed flake, white with a blue edge.
    float ang = atan(c.y, c.x);
    float arms = pow(abs(cos(ang * 3.0)), 6.0);
    float flake = clamp((1.0 - r) * (0.55 + 0.9 * arms), 0.0, 1.0);
    col = mix(vec3(0.95, 0.98, 1.0), vec3(0.5, 0.78, 1.0), r);
    a = pow(flake, 1.3) * (1.0 - vAge * vAge);
  } else {
    // Frost: a hard bright crystal (a four-point star) that twinkles, ice blue.
    float star = max(1.0 - abs(c.x) * 9.0 - abs(c.y) * 1.6, 1.0 - abs(c.y) * 9.0 - abs(c.x) * 1.6);
    float core = pow(max(0.0, 1.0 - r), 3.0);
    float tw = 0.65 + 0.35 * sin(uTime * 14.0 + vSeed * 40.0);
    col = mix(vec3(0.85, 0.95, 1.0), vec3(0.3, 0.62, 1.0), smoothstep(0.0, 0.7, vAge));
    a = clamp(max(star, 0.0) * 0.9 + core, 0.0, 1.0) * tw * (1.0 - vAge);
  }
  gl_FragColor = vec4(col, a * uLevel);
}
`;

/** A soft round glow (canvas gradient), white in the middle: tinted by the sprite's colour. */
let glowTex: THREE.CanvasTexture | null = null;
function glowTexture(): THREE.CanvasTexture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

const _v = new THREE.Vector3();
const _m = new THREE.Vector3();
const _size = new THREE.Vector2();

export class BallAura {
  readonly group = new THREE.Group();
  /** What it is showing (fading in or out), what it is asked to show, and how far in it is (0..1). */
  kind: AuraKind | null = null;
  private want: AuraKind | null = null;
  level = 0;
  private readonly pos = new Float32Array(N * 3);
  private readonly vel = new Float32Array(N * 3);
  private readonly age = new Float32Array(N).fill(1);
  private readonly life = new Float32Array(N).fill(1);
  private readonly seed = new Float32Array(N);
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private readonly glow: THREE.Sprite;
  private next = 0;
  private owed = 0;
  private time = 0;
  /** The ball's own look, to put back. */
  private base: { color: THREE.Color; emissive: THREE.Color; emissiveIntensity: number } | null = null;

  constructor(private readonly ball: THREE.Mesh) {
    for (let i = 0; i < N; i++) this.seed[i] = Math.random();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aAge', new THREE.BufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uKind: { value: 0 }, uLevel: { value: 0 }, uTime: { value: 0 }, uViewH: { value: 720 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(this.geo, this.mat);
    points.name = 'ballAuraParticles';
    points.frustumCulled = false;
    points.onBeforeRender = (renderer) => {
      this.mat.uniforms.uViewH.value = renderer.getDrawingBufferSize(_size).y;
    };
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff7a22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
    this.glow.name = 'ballAuraGlow';
    this.group.name = 'ballAura';
    this.group.add(points, this.glow);
  }

  /** Light it (fire or frost) or put it out (null). It fades either way. */
  set(kind: AuraKind | null) {
    this.want = kind;
  }

  /** Where the ball was last frame, and how it has been moving (measured: carried, dribbled or flying). */
  private readonly last = new THREE.Vector3();
  private hasLast = false;
  private readonly moving = new THREE.Vector3();

  update(dt: number, flightVel: THREE.Vector3) {
    this.time += dt;
    // (Its motion as seen, which a held, dribbled or carried ball has too; a jump of more than a few
    // metres in a frame is the ball being placed, not moving.)
    const now = this.ball.position;
    if (this.hasLast && dt > 0) {
      _m.subVectors(now, this.last).divideScalar(dt);
      if (_m.lengthSq() > 30 * 30) _m.copy(flightVel);
      this.moving.lerp(_m, Math.min(1, dt * 12));
    }
    this.last.copy(now);
    this.hasLast = true;
    const ballVel = this.moving;
    // Fade toward what is wanted; a change of kind goes out first, then comes back as the other.
    const target = this.want && this.want === this.kind ? 1 : 0;
    if (this.kind === null && this.want) this.kind = this.want;
    this.level += Math.max(-FADE * dt, Math.min(FADE * dt, target - this.level));
    if (this.level <= 0.001 && this.kind !== this.want) this.kind = this.want;
    const lv = this.level;
    const fire = this.kind !== 'frost';
    const p = this.ball.position;
    // New particles, from the ball's surface. Each goes along with the ball at most of its speed
    // (CARRY) and drifts off it from there, so a pass or a shot leaves a short tail close behind
    // the ball (about a metre at full speed) instead of a long streak across the floor; lives are
    // short, so what comes off a held ball stays round the ball and clear of the play.
    const speed = ballVel.length();
    if (lv > 0.01 && this.kind) {
      this.owed += dt * lv * (fire ? 420 : 170 + Math.min(speed, 14) * 26);
      const cx = ballVel.x * CARRY;
      const cy = ballVel.y * CARRY;
      const cz = ballVel.z * CARRY;
      while (this.owed >= 1) {
        this.owed -= 1;
        const i = this.next;
        this.next = (this.next + 1) % N;
        const sd = this.seed[i];
        _v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
        this.pos[i * 3] = p.x + _v.x * BALL_R * 0.85;
        this.pos[i * 3 + 1] = p.y + _v.y * BALL_R * 0.85;
        this.pos[i * 3 + 2] = p.z + _v.z * BALL_R * 0.85;
        if (fire && sd > EMBER) {
          // Embers spit out of it, a little higher and further than the flames.
          this.vel[i * 3] = cx + _v.x * 0.8;
          this.vel[i * 3 + 1] = cy + 0.9 + Math.random() * 0.9;
          this.vel[i * 3 + 2] = cz + _v.z * 0.8;
          this.life[i] = 0.3 + Math.random() * 0.3;
        } else if (fire) {
          // Flames licking up off it.
          this.vel[i * 3] = cx + _v.x * 0.3;
          this.vel[i * 3 + 1] = cy + 0.7 + Math.random() * 0.8;
          this.vel[i * 3 + 2] = cz + _v.z * 0.3;
          this.life[i] = 0.22 + Math.random() * 0.24;
        } else if (sd > STEAM) {
          // Steam rising off the frost.
          this.vel[i * 3] = cx + _v.x * 0.1;
          this.vel[i * 3 + 1] = cy + 0.3 + Math.random() * 0.25;
          this.vel[i * 3 + 2] = cz + _v.z * 0.1;
          this.life[i] = 0.45 + Math.random() * 0.4;
        } else {
          // Ice and snow radiating off it, drifting down.
          const out = 0.3 + Math.random() * 0.35;
          this.vel[i * 3] = cx + _v.x * out;
          this.vel[i * 3 + 1] = cy + _v.y * out * 0.6 - 0.1;
          this.vel[i * 3 + 2] = cz + _v.z * out;
          this.life[i] = sd > FLAKE ? 0.45 + Math.random() * 0.4 : 0.3 + Math.random() * 0.3;
        }
        this.age[i] = 0;
      }
    }
    // Move and age every live particle (flames and steam rise; embers and snow fall).
    for (let i = 0; i < N; i++) {
      if (this.age[i] >= 1) continue;
      this.age[i] = Math.min(1, this.age[i] + dt / this.life[i]);
      if (fire) this.vel[i * 3 + 1] += (this.seed[i] > EMBER ? -1.5 : 1.2) * dt;
      else if (this.seed[i] <= STEAM) this.vel[i * 3 + 1] -= 0.5 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aAge') as THREE.BufferAttribute).needsUpdate = true;
    this.mat.uniforms.uKind.value = fire ? 0 : 1;
    this.mat.uniforms.uLevel.value = lv;
    this.mat.uniforms.uTime.value = this.time;
    // (Fire adds light; frost is laid over the floor, so its blue still reads on pale wood.)
    this.mat.blending = fire ? THREE.AdditiveBlending : THREE.NormalBlending;
    // The glow round it.
    const flick = fire ? 0.85 + 0.15 * Math.sin(this.time * 23) * Math.sin(this.time * 9.7) : 1;
    this.glow.position.copy(p);
    this.glow.scale.setScalar((fire ? 1.7 : 1.35) * (0.85 + 0.15 * flick));
    const gm = this.glow.material as THREE.SpriteMaterial;
    gm.color.set(fire ? 0xff5a10 : 0x3f9dff);
    gm.opacity = lv * (fire ? 1 : 0.85) * flick;
    this.glow.visible = lv > 0.001;
    // The ball itself: lit orange from inside, or frosted over.
    const m = this.ball.material as THREE.MeshStandardMaterial;
    if (!this.base) this.base = { color: m.color.clone(), emissive: m.emissive.clone(), emissiveIntensity: m.emissiveIntensity };
    const b = this.base;
    if (fire) {
      m.color.copy(b.color);
      m.emissive.copy(b.emissive).lerp(_fireGlow, lv);
      m.emissiveIntensity = b.emissiveIntensity + lv * 0.85 * flick;
    } else {
      m.color.copy(b.color).lerp(_frost, lv * 0.9);
      m.emissive.copy(b.emissive).lerp(_frostGlow, lv);
      m.emissiveIntensity = b.emissiveIntensity + lv * 0.45;
    }
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    (this.glow.material as THREE.SpriteMaterial).dispose();
  }
}

const _fireGlow = new THREE.Color(0xff5a14);
const _frost = new THREE.Color(0x6fb6ff);
const _frostGlow = new THREE.Color(0x2f8cff);
