/** Measure a built asset: size, triangle and vertex counts, draw calls, parts, materials, textures, bones, lights. */
import * as THREE from 'three';
import type { TeamDef } from '../data/teams.ts';

export interface MaterialInfo {
  id: string;
  name: string;
  type: string;
  color: string | null;
  emissive: string | null;
  roughness: number | null;
  metalness: number | null;
  opacity: number;
  transparent: boolean;
  vertexColors: boolean;
  doubleSided: boolean;
  wireframe: boolean;
  maps: string[];
  /** Which team colour this matches (it changes with the team), if any. */
  teamColor: string | null;
  usedBy: string[];
}

export interface TextureInfo {
  id: string;
  slot: string;
  width: number;
  height: number;
  source: string;
  colorSpace: string;
  wrap: string;
  usedBy: string[];
  /** The live canvas (for previews / PNG download). */
  canvas: HTMLCanvasElement | null;
}

export interface PartInfo {
  name: string;
  type: string;
  geometry: string;
  triangles: number;
  vertices: number;
  instances: number;
  material: string;
}

export interface LightInfo {
  name: string;
  type: string;
  color: string;
  intensity: number;
  position: string;
  castShadow: boolean;
  extra: string;
}

export interface Stats {
  size: { x: number; y: number; z: number };
  triangles: number;
  lines: number;
  vertices: number;
  drawCalls: number;
  instances: number;
  parts: PartInfo[];
  materials: MaterialInfo[];
  textures: TextureInfo[];
  bones: { name: string; parent: string | null }[];
  lights: LightInfo[];
  skinned: boolean;
  instanced: boolean;
}

const hex = (c: THREE.Color) => '#' + c.getHexString();
const r2 = (n: number) => Math.round(n * 100) / 100;

function geoCounts(g: THREE.BufferGeometry) {
  const pos = g.getAttribute('position');
  const verts = pos ? pos.count : 0;
  const idx = g.getIndex();
  return { verts, prims: idx ? idx.count : verts };
}

/** Bounding box of an object, leaving out named children. */
export function boundsOf(obj: THREE.Object3D, ignore: string[] = []): THREE.Box3 {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const skip = new Set<THREE.Object3D>();
  for (const n of ignore) obj.traverse((o) => o.name === n && o.traverse((c) => skip.add(c)));
  obj.traverse((o) => {
    if (skip.has(o)) return;
    if (o instanceof THREE.InstancedMesh) {
      o.computeBoundingBox();
      if (o.boundingBox) box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld));
    } else if (o instanceof THREE.SkinnedMesh) {
      o.computeBoundingBox();
      if (o.boundingBox) box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld));
    } else if (o instanceof THREE.Sprite) {
      const s = o.getWorldScale(new THREE.Vector3());
      const p = o.getWorldPosition(new THREE.Vector3());
      box.union(new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(s.x, s.y, 0.01)));
    } else if ((o as THREE.Mesh).geometry && !(o.type.endsWith('Helper') || o.parent?.type.endsWith('Helper'))) {
      const g = (o as THREE.Mesh).geometry;
      g.computeBoundingBox();
      if (g.boundingBox) box.union(g.boundingBox.clone().applyMatrix4(o.matrixWorld));
    }
  });
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(1, 1, 1));
  return box;
}

export function inspect(obj: THREE.Object3D, team: TeamDef | null, ignore: string[] = []): Stats {
  const mats = new Map<string, MaterialInfo>();
  const texs = new Map<string, TextureInfo>();
  const parts: PartInfo[] = [];
  const lights: LightInfo[] = [];
  let triangles = 0;
  let lines = 0;
  let vertices = 0;
  let drawCalls = 0;
  let instances = 0;
  let skinned = false;
  let instanced = false;
  let skeleton: THREE.Skeleton | null = null;
  const teamCols = team
    ? [
        ['primary', team.colors.primary],
        ['secondary', team.colors.secondary],
        ['kit jersey', team.kits.home.jersey],
        ['kit trim', team.kits.away.trim],
      ].map(([k, v]) => [k, new THREE.Color(v).getHexString()])
    : [];
  const partName = (o: THREE.Object3D) => {
    const names: string[] = [];
    let p: THREE.Object3D | null = o;
    while (p && p !== obj.parent && names.length < 3) {
      if (p.name) names.unshift(p.name);
      p = p.parent;
    }
    return names.join(' › ') || o.type;
  };
  const addTexture = (t: THREE.Texture, slot: string, owner: string) => {
    let ti = texs.get(t.uuid);
    if (!ti) {
      const img = t.image as HTMLCanvasElement | HTMLImageElement | null;
      const isCanvas = typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement;
      ti = {
        id: `T${texs.size + 1}`,
        slot,
        width: img ? (img as HTMLCanvasElement).width : 0,
        height: img ? (img as HTMLCanvasElement).height : 0,
        source: isCanvas ? 'canvas (painted at runtime)' : img ? 'image' : 'none',
        colorSpace: t.colorSpace || 'linear',
        wrap: t.wrapS === THREE.RepeatWrapping ? 'repeat' : t.wrapS === THREE.MirroredRepeatWrapping ? 'mirror' : 'clamp',
        usedBy: [],
        canvas: isCanvas ? (img as HTMLCanvasElement) : null,
      };
      texs.set(t.uuid, ti);
    }
    if (!ti.usedBy.includes(owner)) ti.usedBy.push(owner);
    return ti.id;
  };
  const addMaterial = (m: THREE.Material, owner: string) => {
    let mi = mats.get(m.uuid);
    if (!mi) {
      const anyM = m as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
      const color = anyM.color instanceof THREE.Color ? hex(anyM.color) : null;
      let teamColor: string | null = null;
      if (color) for (const [k, v] of teamCols) if (color.slice(1) === v) teamColor = k;
      const emissive = anyM.emissive instanceof THREE.Color && anyM.emissive.getHex() !== 0 ? hex(anyM.emissive) : null;
      if (!teamColor && emissive && team) {
        // Emissive glows are team colour x a factor: compare hue.
        const e = new THREE.Color(emissive);
        const p = new THREE.Color(team.colors.primary);
        const hsE = e.getHSL({ h: 0, s: 0, l: 0 });
        const hsP = p.getHSL({ h: 0, s: 0, l: 0 });
        if (Math.abs(hsE.h - hsP.h) < 0.01 && Math.abs(hsE.s - hsP.s) < 0.05) teamColor = 'primary (glow)';
      }
      mi = {
        id: `M${mats.size + 1}`,
        name: m.name || '',
        type: m.type,
        color,
        emissive,
        roughness: 'roughness' in anyM && typeof anyM.roughness === 'number' ? anyM.roughness : null,
        metalness: 'metalness' in anyM && typeof anyM.metalness === 'number' ? anyM.metalness : null,
        opacity: m.opacity,
        transparent: m.transparent,
        vertexColors: !!m.vertexColors,
        doubleSided: m.side === THREE.DoubleSide,
        wireframe: !!(anyM as { wireframe?: boolean }).wireframe,
        maps: [],
        teamColor,
        usedBy: [],
      };
      for (const slot of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'aoMap'] as const) {
        const t = (m as unknown as Record<string, THREE.Texture | null>)[slot];
        if (t && t.isTexture) mi.maps.push(`${slot}: ${addTexture(t, slot, mi.id)}`);
      }
      mats.set(m.uuid, mi);
    }
    if (!mi.usedBy.includes(owner) && mi.usedBy.length < 12) mi.usedBy.push(owner);
    return mi.id;
  };
  obj.updateMatrixWorld(true);
  obj.traverse((o) => {
    if (o.type.endsWith('Helper') || o.parent?.type.endsWith('Helper')) return;
    if (o instanceof THREE.Light) {
      const p = o.getWorldPosition(new THREE.Vector3());
      const extra =
        o instanceof THREE.SpotLight
          ? `angle ${r2((o.angle * 180) / Math.PI)}°, distance ${o.distance}, penumbra ${o.penumbra}`
          : o instanceof THREE.HemisphereLight
            ? `ground ${hex(o.groundColor)}`
            : o instanceof THREE.DirectionalLight && o.castShadow
              ? `shadow map ${o.shadow.mapSize.x}px`
              : '';
      lights.push({ name: o.name || o.type, type: o.type, color: hex(o.color), intensity: o.intensity, position: `${r2(p.x)}, ${r2(p.y)}, ${r2(p.z)}`, castShadow: o.castShadow, extra });
      return;
    }
    const mesh = o as THREE.Mesh;
    if (!mesh.geometry || !(mesh as unknown as { material?: unknown }).material) return;
    const g = mesh.geometry;
    const { verts, prims } = geoCounts(g);
    const isInst = o instanceof THREE.InstancedMesh;
    const count = isInst ? (o as THREE.InstancedMesh).count : 1;
    const isLine = o instanceof THREE.LineSegments || o instanceof THREE.Line;
    const isSprite = o instanceof THREE.Sprite;
    const tris = isLine ? 0 : isSprite ? 2 : Math.floor(prims / 3) * count;
    const segs = isLine ? Math.floor(prims / 2) * count : 0;
    triangles += tris;
    lines += segs;
    vertices += verts * count;
    drawCalls += Array.isArray(mesh.material) ? mesh.material.length : 1;
    if (isInst) {
      instanced = true;
      instances += count;
    }
    if (o instanceof THREE.SkinnedMesh) {
      skinned = true;
      skeleton = o.skeleton;
    }
    const name = partName(o);
    const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const matIds = matList.map((m) => addMaterial(m as THREE.Material, name));
    parts.push({ name, type: o.type, geometry: g.type, triangles: isLine ? segs : tris, vertices: verts * count, instances: count, material: matIds.join(', ') });
  });
  const box = boundsOf(obj, ignore);
  const size = box.getSize(new THREE.Vector3());
  const bones: Stats['bones'] = [];
  if (skeleton) for (const b of (skeleton as THREE.Skeleton).bones) bones.push({ name: b.name, parent: b.parent && (b.parent as THREE.Bone).isBone ? b.parent.name : null });
  // Merge identical parts (rows of stands, chair legs...) so the table stays readable.
  const merged = new Map<string, PartInfo & { n: number }>();
  for (const p of parts) {
    const k = `${p.name}|${p.type}|${p.geometry}|${p.material}`;
    const m = merged.get(k);
    if (m) {
      m.n++;
      m.triangles += p.triangles;
      m.vertices += p.vertices;
    } else merged.set(k, { ...p, n: 1 });
  }
  return {
    size: { x: r2(size.x), y: r2(size.y), z: r2(size.z) },
    triangles,
    lines,
    vertices,
    drawCalls,
    instances,
    parts: [...merged.values()].map((p) => ({ ...p, name: p.n > 1 ? `${p.name} ×${p.n}` : p.name })),
    materials: [...mats.values()],
    textures: [...texs.values()],
    bones,
    lights,
    skinned,
    instanced,
  };
}

/** Free GPU-side resources of a built asset (skips shared ones, e.g. the cached ball textures). */
export function disposeObject(obj: THREE.Object3D, keepTextures = false) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose?.();
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    for (const mat of mats as THREE.Material[]) {
      if (!keepTextures) for (const v of Object.values(mat)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
      mat.dispose?.();
    }
    (o as unknown as { dispose?: () => void }).dispose?.();
  });
}
