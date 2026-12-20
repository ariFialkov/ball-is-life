import * as THREE from 'three';
import { BALL_R } from './constants.ts';

/**
 * The ball of a player on a streak: on fire (flames licking up off it, an orange glow, the leather
 * lit from inside) or ice cold (a frosted white-blue ball shedding sparkling ice crystals and cold
 * mist). It fades in when he gets the ball and out when it leaves him, never snapping on or off, and
 * goes out completely before changing from one to the other.
 *
 * The flames and the frost are one small particle system (additive points in a shader): each
 * particle is born on the ball's surface, flies off it (flames up and trailing behind the ball's
 * motion, frost drifting and falling) and fades through its colours over its short life.
 */
export type AuraKind = 'fire' | 'frost';

const N = 260;
/** How fast it fades in or out (per second: a little under half a second either way). */
const FADE = 2.6;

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
  // Flames swell then shrink; ice crystals stay small, the cold mist round them is soft and wide.
  float size = uKind < 0.5 ? (0.13 + 0.16 * sin(min(aAge, 1.0) * 3.14159)) * (0.7 + 0.6 * aSeed) : aSeed > 0.72 ? 0.16 + 0.12 * aAge : 0.05 + 0.05 * aSeed;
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
    // Fire: a soft blob, white-yellow at birth, orange, then deep red as it dies.
    float soft = pow(1.0 - r, 1.6);
    col = mix(vec3(1.0, 0.95, 0.7), vec3(1.0, 0.5, 0.08), smoothstep(0.0, 0.4, vAge));
    col = mix(col, vec3(0.85, 0.12, 0.02), smoothstep(0.4, 1.0, vAge));
    a = soft * pow(1.0 - vAge, 1.1);
  } else if (vSeed > 0.72) {
    // Cold mist: a faint wide puff.
    col = vec3(0.82, 0.93, 1.0);
    a = pow(1.0 - r, 2.0) * 0.32 * sin(min(vAge, 1.0) * 3.14159);
  } else {
    // Frost: a hard bright crystal (a four-point star) that twinkles, white to pale blue.
    float star = max(1.0 - abs(c.x) * 9.0 - abs(c.y) * 1.6, 1.0 - abs(c.y) * 9.0 - abs(c.x) * 1.6);
    float core = pow(max(0.0, 1.0 - r), 3.0);
    float tw = 0.65 + 0.35 * sin(uTime * 14.0 + vSeed * 40.0);
    col = mix(vec3(1.0), vec3(0.55, 0.85, 1.0), smoothstep(0.0, 0.8, vAge));
    a = clamp(max(star, 0.0) * 0.9 + core, 0.0, 1.0) * tw * (1.0 - vAge) * 0.9;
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

  update(dt: number, ballVel: THREE.Vector3) {
    this.time += dt;
    // Fade toward what is wanted; a change of kind goes out first, then comes back as the other.
    const target = this.want && this.want === this.kind ? 1 : 0;
    if (this.kind === null && this.want) this.kind = this.want;
    this.level += Math.max(-FADE * dt, Math.min(FADE * dt, target - this.level));
    if (this.level <= 0.001 && this.kind !== this.want) this.kind = this.want;
    const lv = this.level;
    const fire = this.kind !== 'frost';
    const p = this.ball.position;
    // New particles, from the ball's surface.
    if (lv > 0.01 && this.kind) {
      this.owed += dt * lv * (fire ? 300 : 120);
      while (this.owed >= 1) {
        this.owed -= 1;
        const i = this.next;
        this.next = (this.next + 1) % N;
        _v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
        this.pos[i * 3] = p.x + _v.x * BALL_R * 0.85;
        this.pos[i * 3 + 1] = p.y + _v.y * BALL_R * 0.85;
        this.pos[i * 3 + 2] = p.z + _v.z * BALL_R * 0.85;
        if (fire) {
          // Up off it, and streaming back behind it as it moves.
          this.vel[i * 3] = _v.x * 0.35 - ballVel.x * 0.35;
          this.vel[i * 3 + 1] = 1.0 + Math.random() * 1.1 - ballVel.y * 0.2;
          this.vel[i * 3 + 2] = _v.z * 0.35 - ballVel.z * 0.35;
          this.life[i] = 0.25 + Math.random() * 0.35;
        } else {
          // Shed off it, drifting, settling slowly.
          this.vel[i * 3] = _v.x * 0.3 - ballVel.x * 0.12;
          this.vel[i * 3 + 1] = _v.y * 0.15 - 0.18;
          this.vel[i * 3 + 2] = _v.z * 0.3 - ballVel.z * 0.12;
          this.life[i] = 0.45 + Math.random() * 0.5;
        }
        this.age[i] = 0;
      }
    }
    // Move and age every live particle.
    for (let i = 0; i < N; i++) {
      if (this.age[i] >= 1) continue;
      this.age[i] = Math.min(1, this.age[i] + dt / this.life[i]);
      if (fire) this.vel[i * 3 + 1] += 1.2 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('aAge') as THREE.BufferAttribute).needsUpdate = true;
    this.mat.uniforms.uKind.value = fire ? 0 : 1;
    this.mat.uniforms.uLevel.value = lv;
    this.mat.uniforms.uTime.value = this.time;
    this.mat.blending = fire ? THREE.AdditiveBlending : THREE.NormalBlending;
    // The glow round it.
    const flick = fire ? 0.85 + 0.15 * Math.sin(this.time * 23) * Math.sin(this.time * 9.7) : 1;
    this.glow.position.copy(p);
    this.glow.scale.setScalar((fire ? 1.3 : 1.1) * (0.85 + 0.15 * flick));
    const gm = this.glow.material as THREE.SpriteMaterial;
    gm.color.set(fire ? 0xff6a1a : 0x8fd8ff);
    gm.opacity = lv * (fire ? 0.85 : 0.7) * flick;
    this.glow.visible = lv > 0.001;
    // The ball itself: lit orange from inside, or frosted over.
    const m = this.ball.material as THREE.MeshStandardMaterial;
    if (!this.base) this.base = { color: m.color.clone(), emissive: m.emissive.clone(), emissiveIntensity: m.emissiveIntensity };
    const b = this.base;
    if (fire) {
      m.color.copy(b.color);
      m.emissive.copy(b.emissive).lerp(_fireGlow, lv);
      m.emissiveIntensity = b.emissiveIntensity + lv * 0.55 * flick;
    } else {
      m.color.copy(b.color).lerp(_frost, lv * 0.62);
      m.emissive.copy(b.emissive).lerp(_frostGlow, lv);
      m.emissiveIntensity = b.emissiveIntensity + lv * 0.18;
    }
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    (this.glow.material as THREE.SpriteMaterial).dispose();
  }
}

const _fireGlow = new THREE.Color(0xff5a14);
const _frost = new THREE.Color(0xd6f1ff);
const _frostGlow = new THREE.Color(0x5fb8ff);
