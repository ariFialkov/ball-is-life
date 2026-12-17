/**
 * Ball Is Life 27 · Asset Catalog. Builds every 3D asset with the game's own code, renders a
 * thumbnail, measures it and lists it with search and filters. Click an asset for a live 3D view,
 * its parts, materials, textures (downloadable), bones and the code that makes it.
 */
import { preloadPlayerModels } from '../engine/models/playerModels.ts';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TEAMS, teamById, type TeamDef } from '../data/teams.ts';
import { teamLogoDataUrl } from '../data/logos.ts';
import { ASSETS, CATEGORIES, REPO, sourceExcerpt, sourceLine, type AssetDef, type BuildCtx, type Category } from './registry.ts';
import { boundsOf, disposeObject, inspect, type Stats } from './inspect.ts';
import './catalog.css';

type Flag = 'team' | 'textured' | 'skinned' | 'instanced';
interface State {
  q: string;
  cat: Category | 'All';
  team: string;
  flags: Set<Flag>;
  sort: 'category' | 'name' | 'tris' | 'size';
  open: string | null;
}

const params = new URLSearchParams(location.search);
const state: State = {
  q: params.get('q') ?? '',
  cat: (CATEGORIES as string[]).includes(params.get('cat') ?? '') ? (params.get('cat') as Category) : 'All',
  team: TEAMS.some((t) => t.id === params.get('team')) ? params.get('team')! : TEAMS[0].id,
  flags: new Set((params.get('f') ?? '').split(',').filter(Boolean) as Flag[]),
  sort: (['category', 'name', 'tris', 'size'] as const).find((s) => s === params.get('sort')) ?? 'category',
  open: params.get('asset'),
};

const ctxFor = (): BuildCtx => {
  const team = teamById(state.team);
  return { team, away: TEAMS.find((t) => t.id !== team.id && t.colors.primary !== team.colors.primary) ?? TEAMS[1] };
};
/** Cache key: team-coloured assets are per team. */
const keyOf = (a: AssetDef) => (a.teamColored ? `${a.id}|${state.team}` : a.id);
const thumbs = new Map<string, string>();
const stats = new Map<string, Stats>();

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string | null)[]) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) if (k !== null) e.append(k);
  return e;
};
const fmt = (n: number) => n.toLocaleString('en-US');
const fmtSize = (s: Stats['size']) => `${s.x} × ${s.y} × ${s.z} m`;

// --- Offscreen thumbnail renderer --------------------------------------------------------------

const TW = 480;
const TH = 360;
const thumbRenderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
thumbRenderer.setSize(TW, TH, false);
thumbRenderer.setPixelRatio(1);
thumbRenderer.outputColorSpace = THREE.SRGBColorSpace;
thumbRenderer.toneMapping = THREE.ACESFilmicToneMapping;
thumbRenderer.shadowMap.enabled = false;

function studio(own: boolean): THREE.Scene {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0x10131d);
  s.add(new THREE.HemisphereLight(0xe8eeff, 0x2a2018, own ? 0.5 : 1.1));
  const key = new THREE.DirectionalLight(0xfff4e6, own ? 0.6 : 2.0);
  key.position.set(4, 8, 6);
  s.add(key);
  const rim = new THREE.DirectionalLight(0x9fc0ff, own ? 0.2 : 0.8);
  rim.position.set(-6, 4, -5);
  s.add(rim);
  return s;
}

/** Camera looking at an object's bounds from `view`, filling the frame. */
function frameCamera(cam: THREE.PerspectiveCamera, box: THREE.Box3, view: [number, number, number], fill = 0.82) {
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(0.05, size.length() / 2);
  const dir = new THREE.Vector3(...view).normalize();
  const fov = (cam.fov * Math.PI) / 180;
  const dist = (radius / Math.sin(Math.min(fov, fov * cam.aspect) / 2)) * fill;
  cam.position.copy(center).addScaledVector(dir, dist);
  cam.near = Math.max(0.005, dist / 200);
  cam.far = dist * 20 + radius * 4;
  cam.lookAt(center);
  cam.updateProjectionMatrix();
  return center;
}

function renderThumb(a: AssetDef): { url: string; stats: Stats | null } {
  const ctx = ctxFor();
  if (a.image) {
    const c = a.image(ctx);
    return { url: c.toDataURL('image/png'), stats: null };
  }
  const built = a.build!(ctx);
  const scene = studio(!!built.object.userData.ownLights);
  scene.add(built.object);
  const cam = new THREE.PerspectiveCamera(32, TW / TH, 0.01, 1000);
  frameCamera(cam, boundsOf(built.object, a.frameIgnore), a.view ?? [0.7, 0.5, 1]);
  // A sprite faces the camera on its own; everything else is rendered as built.
  thumbRenderer.render(scene, cam);
  const url = thumbRenderer.domElement.toDataURL('image/png');
  const st = inspect(built.object, a.teamColored || a.team ? (a.team ?? ctx.team) : null, a.frameIgnore);
  scene.remove(built.object);
  disposeObject(built.object, !!built.shared);
  built.character?.dispose();
  return { url, stats: st };
}

// --- Work queue: thumbnails and stats, visible cards first --------------------------------------

let queue: AssetDef[] = [];
let working = false;
function pump() {
  if (working) return;
  const next = queue.find((a) => !thumbs.has(keyOf(a)));
  if (!next) return;
  working = true;
  setTimeout(() => {
    try {
      const k = keyOf(next);
      const r = renderThumb(next);
      thumbs.set(k, r.url);
      if (r.stats) stats.set(k, r.stats);
      updateCard(next);
      updateCounts();
      if (state.flags.size) renderGrid();
    } catch (e) {
      console.error('asset failed', next.id, e);
      thumbs.set(keyOf(next), '');
    }
    working = false;
    pump();
  }, 0);
}

// --- Layout ------------------------------------------------------------------------------------

const app = document.getElementById('app')!;
const search = el('input', { type: 'search', placeholder: 'Search assets, tags, files, colours (e.g. "rim", "kit away", "#ff7a1a")…', 'aria-label': 'Search assets', value: state.q });
const teamSel = el('select', { 'aria-label': 'Preview team' });
for (const t of TEAMS) teamSel.append(el('option', { value: t.id }, `${t.city} ${t.name} (${t.abbr})`));
teamSel.value = state.team;
const sortSel = el('select', { 'aria-label': 'Sort' }, el('option', { value: 'category' }, 'Sort: category'), el('option', { value: 'name' }, 'Sort: name'), el('option', { value: 'tris' }, 'Sort: triangles'), el('option', { value: 'size' }, 'Sort: size'));
sortSel.value = state.sort;
const chips = el('div', { class: 'chips', role: 'tablist', 'aria-label': 'Category' });
const flagsEl = el('div', { class: 'flags' });
const countEl = el('div', { class: 'count' });
const grid = el('div', { class: 'grid' });
const empty = el('div', { class: 'empty' }, 'No assets match. Clear the search or filters.');
const exportBtn = el('button', { class: 'btn ghost', type: 'button' }, 'Export manifest (JSON)');
const teamLogo = el('img', { class: 'team-logo', alt: '' });

app.append(
  el(
    'header',
    { class: 'top' },
    el('div', { class: 'brand' }, el('span', { class: 'bil' }, 'BALL IS LIFE'), el('span', { class: 'num' }, '27')),
    el('div', { class: 'title' }, el('h1', {}, 'Asset Catalog'), el('p', {}, 'Every 3D asset in the game, built live from the game code. Thumbnails, sizes, materials, textures and bones are read from the real objects.')),
    el('div', { class: 'top-actions' }, exportBtn, el('a', { class: 'btn ghost', href: '../' }, 'Open the game ↗')),
  ),
  el(
    'section',
    { class: 'toolbar' },
    el('div', { class: 'row' }, search, el('label', { class: 'team' }, teamLogo, teamSel), sortSel),
    el('div', { class: 'row' }, chips, flagsEl),
    countEl,
  ),
  grid,
  empty,
);

const FLAG_LABEL: Record<Flag, string> = { team: 'Team-coloured', textured: 'Has textures', skinned: 'Rigged', instanced: 'Instanced' };
function renderChips() {
  chips.innerHTML = '';
  for (const c of ['All', ...CATEGORIES] as const) {
    const n = c === 'All' ? ASSETS.length : ASSETS.filter((a) => a.category === c).length;
    const b = el('button', { type: 'button', class: `chip${state.cat === c ? ' on' : ''}`, role: 'tab', 'aria-selected': String(state.cat === c) }, c, el('span', {}, String(n)));
    b.onclick = () => {
      state.cat = c;
      renderChips();
      renderGrid();
    };
    chips.append(b);
  }
  flagsEl.innerHTML = '';
  for (const f of Object.keys(FLAG_LABEL) as Flag[]) {
    const b = el('button', { type: 'button', class: `flag${state.flags.has(f) ? ' on' : ''}`, 'aria-pressed': String(state.flags.has(f)) }, FLAG_LABEL[f]);
    b.onclick = () => {
      if (state.flags.has(f)) state.flags.delete(f);
      else state.flags.add(f);
      renderChips();
      renderGrid();
    };
    flagsEl.append(b);
  }
}

function haystack(a: AssetDef): string {
  const st = stats.get(keyOf(a));
  const mats = st ? st.materials.flatMap((m) => [m.color, m.emissive, m.type, m.teamColor]).join(' ') : '';
  const parts = st ? st.parts.map((p) => p.name).join(' ') : '';
  return [a.id, a.name, a.category, ...a.tags, a.description, ...a.sources.map((s) => `${s.file} ${s.label}`), a.team ? `${a.team.city} ${a.team.name} ${a.team.abbr}` : '', mats, parts].join(' ').toLowerCase();
}

/** A search word matches the start of a word ("rim" finds the rim, not "primary" or "trim"). */
const wordRe = (w: string) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);

function visible(): AssetDef[] {
  const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
  const res = words.map(wordRe);
  let list = ASSETS.filter((a) => {
    if (state.cat !== 'All' && a.category !== state.cat) return false;
    const st = stats.get(keyOf(a));
    if (state.flags.has('team') && !a.teamColored && !a.team) return false;
    if (state.flags.has('textured') && !(a.image || (st && st.textures.length))) return false;
    if (state.flags.has('skinned') && !(st && st.skinned)) return false;
    if (state.flags.has('instanced') && !(st && st.instanced)) return false;
    if (!words.length) return true;
    const h = haystack(a);
    return res.every((r) => r.test(h));
  });
  // With a search, the best matches first: words in the name, then in the tags.
  if (words.length && state.sort === 'category') {
    const score = (a: AssetDef) => res.reduce((n, r) => n + (r.test(a.name.toLowerCase()) ? 4 : 0) + (r.test(a.tags.join(' ').toLowerCase()) ? 2 : 0), 0);
    list = [...list].sort((a, b) => score(b) - score(a));
  }
  const vol = (a: AssetDef) => {
    const s = stats.get(keyOf(a))?.size;
    return s ? s.x * s.y + s.y * s.z + s.x * s.z : 0;
  };
  if (state.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
  else if (state.sort === 'tris') list = [...list].sort((a, b) => (stats.get(keyOf(b))?.triangles ?? -1) - (stats.get(keyOf(a))?.triangles ?? -1));
  else if (state.sort === 'size') list = [...list].sort((a, b) => vol(b) - vol(a));
  return list;
}

const cards = new Map<string, HTMLElement>();
function card(a: AssetDef): HTMLElement {
  let c = cards.get(a.id);
  if (!c) {
    c = el('button', { type: 'button', class: 'card', 'data-id': a.id });
    c.onclick = () => openDetail(a);
    cards.set(a.id, c);
  }
  return c;
}

function updateCard(a: AssetDef) {
  const c = card(a);
  const k = keyOf(a);
  const url = thumbs.get(k);
  const st = stats.get(k);
  const team = a.team ?? (a.teamColored ? teamById(state.team) : null);
  const meta = a.image
    ? `${512} × ${512} px · 2D texture`
    : st
      ? `${st.lights.length && a.id === 'lights' ? `${st.lights.length} lights · ` : ''}${fmt(st.triangles)} tris · ${st.materials.length} mat · ${st.textures.length} tex · ${fmtSize(st.size)}`
      : 'Building…';
  c.innerHTML = '';
  c.append(
    el('div', { class: `thumb${url === undefined ? ' loading' : ''}` }, url ? el('img', { src: url, alt: '', loading: 'lazy' }) : url === '' ? el('span', { class: 'err' }, 'Failed to build') : el('span', { class: 'spin' })),
    el(
      'div',
      { class: 'info' },
      el('div', { class: 'name' }, a.name),
      el(
        'div',
        { class: 'tags' },
        el('span', { class: `cat c-${a.category.replace(/\s/g, '-').toLowerCase()}` }, a.category),
        team ? el('span', { class: 'swatch', title: a.team ? `${team.city} ${team.name}` : `Team-coloured (shown: ${team.abbr})`, style: `--a:${team.colors.primary};--b:${team.colors.secondary}` }) : null,
        st?.skinned ? el('span', { class: 'pill' }, 'rigged') : null,
        st?.instanced ? el('span', { class: 'pill' }, 'instanced') : null,
      ),
      el('div', { class: 'meta' }, meta),
    ),
  );
}

function updateCounts() {
  const done = ASSETS.filter((a) => thumbs.has(keyOf(a))).length;
  const shown = visible().length;
  countEl.textContent = `${shown} of ${ASSETS.length} assets${done < ASSETS.length ? ` · building ${done}/${ASSETS.length}` : ''}`;
}

function renderGrid() {
  const list = visible();
  grid.innerHTML = '';
  for (const a of list) {
    updateCard(a);
    grid.append(card(a));
  }
  empty.style.display = list.length ? 'none' : '';
  // Visible ones first, then the rest (so filters and search on stats work for everything).
  queue = [...list, ...ASSETS.filter((a) => !list.includes(a))];
  pump();
  updateCounts();
  syncUrl();
}

function syncUrl() {
  const p = new URLSearchParams();
  if (state.q) p.set('q', state.q);
  if (state.cat !== 'All') p.set('cat', state.cat);
  if (state.team !== TEAMS[0].id) p.set('team', state.team);
  if (state.flags.size) p.set('f', [...state.flags].join(','));
  if (state.sort !== 'category') p.set('sort', state.sort);
  if (state.open) p.set('asset', state.open);
  const qs = p.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

let searchT = 0;
search.addEventListener('input', () => {
  clearTimeout(searchT);
  searchT = window.setTimeout(() => {
    state.q = search.value.trim();
    renderGrid();
  }, 120);
});
teamSel.addEventListener('change', () => {
  state.team = teamSel.value;
  teamLogo.src = teamLogoDataUrl(teamById(state.team), 64);
  renderGrid();
  if (current && current.teamColored) openDetail(current);
});
sortSel.addEventListener('change', () => {
  state.sort = sortSel.value as State['sort'];
  renderGrid();
});
teamLogo.src = teamLogoDataUrl(teamById(state.team), 64);

// --- Detail panel with a live viewer -----------------------------------------------------------

const overlay = el('div', { class: 'overlay', hidden: '' });
const panel = el('aside', { class: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Asset details' });
overlay.append(panel);
document.body.append(overlay);
overlay.addEventListener('click', (e) => {
  if (e.target === overlay) closeDetail();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !overlay.hidden) closeDetail();
});

let current: AssetDef | null = null;
let viewer: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; controls: OrbitControls; obj: THREE.Object3D; raf: number; dispose: () => void } | null = null;

function closeDetail() {
  overlay.hidden = true;
  document.body.classList.remove('locked');
  viewer?.dispose();
  viewer = null;
  current = null;
  state.open = null;
  syncUrl();
}

function section(title: string, ...kids: (Node | string | null)[]) {
  return el('section', { class: 'sec' }, el('h3', {}, title), ...kids);
}

function table(head: string[], rows: (string | Node)[][]) {
  const t = el('table', {});
  t.append(el('thead', {}, el('tr', {}, ...head.map((h) => el('th', {}, h)))));
  const tb = el('tbody', {});
  for (const r of rows) tb.append(el('tr', {}, ...r.map((c) => el('td', {}, c))));
  t.append(tb);
  return el('div', { class: 'table-wrap' }, t);
}

const swatch = (c: string | null) => (c ? el('span', { class: 'sw-wrap' }, el('i', { class: 'sw', style: `background:${c}` }), c) : '—');

function download(name: string, url: string) {
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

function assetJson(a: AssetDef, st: Stats | undefined) {
  return {
    id: a.id,
    name: a.name,
    category: a.category,
    tags: a.tags,
    teamColored: a.teamColored,
    team: a.team?.id ?? (a.teamColored ? state.team : null),
    description: a.description,
    reskin: a.reskin,
    sources: a.sources.map((s) => ({ file: s.file, symbol: s.label, line: sourceLine(s), url: `${REPO}${s.file}#L${sourceLine(s)}` })),
    stats: st ? { ...st, textures: st.textures.map(({ canvas, ...t }) => t) } : null,
  };
}

function openDetail(a: AssetDef) {
  viewer?.dispose();
  viewer = null;
  current = a;
  state.open = a.id;
  syncUrl();
  overlay.hidden = false;
  document.body.classList.add('locked');
  panel.innerHTML = '';
  const ctx = ctxFor();
  const st = stats.get(keyOf(a));
  const close = el('button', { class: 'close', type: 'button', 'aria-label': 'Close' }, '✕');
  close.onclick = closeDetail;
  const team = a.team ?? (a.teamColored ? ctx.team : null);
  panel.append(
    el(
      'div',
      { class: 'p-head' },
      el('div', {}, el('div', { class: `cat c-${a.category.replace(/\s/g, '-').toLowerCase()}` }, a.category), el('h2', {}, a.name), el('code', { class: 'id' }, a.id)),
      close,
    ),
  );
  // Viewer (3D) or image (2D textures).
  const stage = el('div', { class: 'stage' });
  panel.append(stage);
  const tools = el('div', { class: 'tools' });
  panel.append(tools);
  if (a.image) {
    const c = a.image(ctx);
    stage.append(el('img', { class: 'big-img', src: c.toDataURL('image/png'), alt: a.name }));
    const dl = el('button', { class: 'btn', type: 'button' }, `Download PNG (${c.width} × ${c.height})`);
    dl.onclick = () => download(`${a.id}.png`, c.toDataURL('image/png'));
    tools.append(dl);
  }
  const built = a.image ? null : startViewer(a, stage, tools);
  // Measured with the thumbnail, or right now from the viewer's copy.
  const live = a.image ? null : (st ?? inspect(built!, a.teamColored || a.team ? (a.team ?? ctx.team) : null, a.frameIgnore));
  // Overview.
  panel.append(
    section(
      'Overview',
      el('p', {}, a.description),
      el('dl', { class: 'kv' }, ...kv([
        ['Category', a.category],
        ['Tags', a.tags.join(', ')],
        ['Team', team ? `${team.city} ${team.name} (${team.abbr})${a.teamColored ? ' · follows the team picker' : ''}` : 'Not team-specific'],
        ...(a.usedOn ? ([['Used on', a.usedOn]] as [string, string][]) : []),
      ])),
    ),
    section('How to reskin', el('p', {}, a.reskin)),
  );
  if (live) {
    panel.append(
      section(
        'Geometry',
        el('dl', { class: 'kv' }, ...kv([
          ['Size (W × H × D)', fmtSize(live.size)],
          ['Triangles', fmt(live.triangles)],
          ...(live.lines ? ([['Line segments', fmt(live.lines)]] as [string, string][]) : []),
          ['Vertices', fmt(live.vertices)],
          ['Draw calls', String(live.drawCalls)],
          ...(live.instances ? ([['Instances', fmt(live.instances)]] as [string, string][]) : []),
          ['Rigged (skinned)', live.skinned ? `yes · ${live.bones.length} bones` : 'no'],
        ])),
      ),
      section('Parts', table(['Part', 'Type', 'Geometry', 'Tris / segs', 'Verts', 'Material'], live.parts.map((p) => [p.name, p.type, p.geometry, fmt(p.triangles), fmt(p.vertices), p.material]))),
      section(
        'Materials',
        table(
          ['ID', 'Type', 'Colour', 'Emissive', 'Rough / metal', 'Opacity', 'Maps', 'Team colour'],
          live.materials.map((m) => [
            m.id,
            m.type.replace('Material', ''),
            m.vertexColors ? 'vertex colours' : swatch(m.color),
            swatch(m.emissive),
            m.roughness === null ? '—' : `${m.roughness} / ${m.metalness}`,
            `${m.opacity}${m.transparent ? ' (transparent)' : ''}${m.doubleSided ? ' · 2-sided' : ''}${m.wireframe ? ' · wireframe' : ''}`,
            m.maps.join(', ') || '—',
            m.teamColor ? el('span', { class: 'pill team' }, m.teamColor) : '—',
          ]),
        ),
      ),
    );
    if (live.textures.length) {
      const wrap = el('div', { class: 'texs' });
      for (const t of live.textures) {
        const url = t.canvas ? t.canvas.toDataURL('image/png') : '';
        const dl = el('button', { class: 'btn small', type: 'button' }, 'Download PNG');
        dl.onclick = () => url && download(`${a.id}-${t.id}-${t.slot}.png`, url);
        wrap.append(
          el(
            'figure',
            {},
            url ? el('img', { src: url, alt: `${t.id} ${t.slot}` }) : el('div', { class: 'noimg' }, 'no image'),
            el('figcaption', {}, el('b', {}, `${t.id} · ${t.slot}`), ` ${t.width} × ${t.height} · ${t.source} · ${t.colorSpace} · wrap ${t.wrap} · on ${t.usedBy.join(', ')}`),
            dl,
          ),
        );
      }
      panel.append(section('Textures', wrap));
    }
    if (live.bones.length) panel.append(section('Skeleton', el('div', { class: 'bones' }, ...live.bones.map((b) => el('span', { class: 'bone', title: b.parent ? `parent: ${b.parent}` : 'root' }, b.parent ? `${b.parent} › ${b.name}` : `${b.name} (root)`)))));
    if (live.lights.length) panel.append(section('Lights', table(['Light', 'Colour', 'Intensity', 'Position', 'Shadows', 'Notes'], live.lights.map((l) => [l.type, swatch(l.color), String(l.intensity), l.position, l.castShadow ? 'yes' : 'no', l.extra || '—']))));
  }
  // Source.
  const srcSec = section('Source');
  for (const s of a.sources) {
    const line = sourceLine(s);
    const code = sourceExcerpt(s);
    const det = el('details', {}, el('summary', {}, el('code', {}, s.label), ` · ${s.file}${line ? `:${line}` : ''}`), el('pre', {}, el('code', {}, code || '(not found)')));
    srcSec.append(el('div', { class: 'src' }, det, el('a', { class: 'gh', href: `${REPO}${s.file}${line ? `#L${line}` : ''}`, target: '_blank', rel: 'noopener' }, 'GitHub ↗')));
  }
  panel.append(srcSec);
  const copy = el('button', { class: 'btn ghost', type: 'button' }, 'Copy asset JSON');
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(assetJson(a, stats.get(keyOf(a))), null, 2));
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Copy failed';
    }
    setTimeout(() => (copy.textContent = 'Copy asset JSON'), 1500);
  };
  panel.append(el('div', { class: 'p-foot' }, copy));
  panel.scrollTop = 0;
  close.focus();
}

function kv(rows: [string, string][]): Node[] {
  return rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]);
}

function startViewer(a: AssetDef, stage: HTMLElement, tools: HTMLElement): THREE.Object3D {
  const ctx = ctxFor();
  const built = a.build!(ctx);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  stage.append(renderer.domElement);
  const scene = studio(!!built.object.userData.ownLights);
  const grid = new THREE.GridHelper(4, 8, 0x3a4256, 0x232838);
  scene.add(grid, built.object);
  const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
  const box = boundsOf(built.object, a.frameIgnore);
  const sz = box.getSize(new THREE.Vector3());
  grid.scale.setScalar(Math.max(1, Math.max(sz.x, sz.z) / 3));
  grid.position.y = box.min.y - 0.001;
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.enableDamping = true;
  const reset = () => {
    const c = frameCamera(cam, box, a.view ?? [0.7, 0.5, 1], 0.95);
    controls.target.copy(c);
    controls.update();
  };
  const fit = () => {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    renderer.setSize(w, h, false);
    cam.aspect = w / Math.max(1, h);
    cam.updateProjectionMatrix();
  };
  fit();
  reset();
  const ro = new ResizeObserver(fit);
  ro.observe(stage);
  let wire = false;
  let spin = false;
  const clock = new THREE.Clock();
  let t = 0;
  const loop = () => {
    const dt = Math.min(clock.getDelta(), 1 / 20);
    t += dt;
    built.tick?.(dt, t);
    if (spin) {
      built.object.rotation.y += dt * 0.5;
    }
    controls.update();
    renderer.render(scene, cam);
    if (viewer) viewer.raf = requestAnimationFrame(loop);
  };
  viewer = {
    renderer,
    scene,
    cam,
    controls,
    obj: built.object,
    raf: 0,
    dispose: () => {
      cancelAnimationFrame(viewer?.raf ?? 0);
      ro.disconnect();
      controls.dispose();
      disposeObject(built.object, !!built.shared);
      built.character?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
  viewer.raf = requestAnimationFrame(loop);
  const btn = (label: string, fn: (b: HTMLButtonElement) => void, pressed?: boolean) => {
    const b = el('button', { class: 'btn small', type: 'button', ...(pressed === undefined ? {} : { 'aria-pressed': String(pressed) }) }, label) as HTMLButtonElement;
    b.onclick = () => fn(b);
    tools.append(b);
    return b;
  };
  btn('Reset view', () => reset());
  btn(
    'Wireframe',
    (b) => {
      wire = !wire;
      b.setAttribute('aria-pressed', String(wire));
      built.object.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        for (const mm of m ? (Array.isArray(m) ? m : [m]) : []) {
          if (!('wireframe' in mm)) continue;
          const w = mm as THREE.MeshStandardMaterial;
          if (w.userData.wire0 === undefined) w.userData.wire0 = w.wireframe;
          w.wireframe = wire || w.userData.wire0;
        }
      });
    },
    false,
  );
  btn(
    'Turntable',
    (b) => {
      spin = !spin;
      b.setAttribute('aria-pressed', String(spin));
    },
    false,
  );
  btn('Grid', (b) => {
    grid.visible = !grid.visible;
    b.setAttribute('aria-pressed', String(grid.visible));
  }, true);
  if (built.character) {
    const sel = el('select', { 'aria-label': 'Animation' });
    for (const s of ['idle', 'idleBall', 'dribble', 'run', 'defense', 'shoot', 'layup', 'pass', 'block', 'steal', 'celebrate', 'dejected', 'screen']) sel.append(el('option', { value: s }, `Anim: ${s}`));
    sel.value = built.character.state;
    sel.onchange = () => {
      const c = built.character!;
      c.setState(sel.value as Parameters<typeof c.setState>[0]);
    };
    tools.append(sel);
  }
  btn('Save PNG', () => {
    renderer.render(scene, cam);
    download(`${a.id}.png`, renderer.domElement.toDataURL('image/png'));
  });
  return built.object;
}

exportBtn.addEventListener('click', () => {
  const data = {
    game: 'Ball Is Life 27',
    generated: new Date().toISOString(),
    previewTeam: state.team,
    repo: REPO,
    assets: ASSETS.map((a) => assetJson(a, stats.get(keyOf(a)))),
  };
  download('ball-is-life-asset-manifest.json', URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })));
});

// Debug / test hook.
(window as unknown as { __catalog: unknown }).__catalog = { ASSETS, stats, thumbs, state, keyOf };

// The players are models fetched at run time: have them in memory before the first one is drawn.
void preloadPlayerModels(false).then(() => {
  renderChips();
  renderGrid();
  if (state.open) {
    const a = ASSETS.find((x) => x.id === state.open);
    if (a) openDetail(a);
  }
});
