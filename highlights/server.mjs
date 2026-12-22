#!/usr/bin/env node
/**
 * The highlights server: where players' submitted replays go, and where the day's top three come
 * from. One file, no dependencies (Node 18 or newer).
 *
 *   node highlights/server.mjs                 run it (port 8787, or PORT)
 *   node highlights/server.mjs list [day]      the day's clips, best first, with their scores
 *   node highlights/server.mjs pick <day> <id> [id] [id]   manual mode: these are the top three, best first
 *   node highlights/server.mjs auto <day>      back to the picker's own top three
 *   node highlights/server.mjs remove <day> <id>           delete a clip
 * (`day` is YYYY-MM-DD, UTC; `today` works too.)
 *
 * Settings (environment variables):
 *   PORT                    8787
 *   HIGHLIGHTS_DIR          where the clips are kept: highlights/data beside this file
 *   HIGHLIGHTS_ORIGINS      origins allowed to call it, comma separated: * (any)
 *   HIGHLIGHTS_ADMIN_KEY    turns on the review screen's calls (list all, set picks, remove); unset = off
 *   HIGHLIGHTS_PER_DEVICE   clips a person may submit a day: 3
 *
 * The folder: one folder a day (data/2026-12-22/) holding each clip (<id>.bilh.gz) and index.json
 * (what each clip is and its score), and data/picks.json for manual mode. It cannot grow without
 * end: a person, an address and a day each have a limit, a clip has a size limit, and days older
 * than two weeks are deleted.
 *
 * Privacy: a submission is motion data only (see core.mjs). The sender is known by a random id
 * their browser made up, and by their address; both are stored only as a one-way hash salted with
 * the day, enough to count their submissions that day and useless for anything else.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { LIMITS, clipFeatures, dayKey, pickTop, scoreClip, unpackClip } from './core.mjs';

const DIR = path.resolve(process.env.HIGHLIGHTS_DIR ?? path.join(path.dirname(fileURLToPath(import.meta.url)), 'data'));
const ORIGINS = (process.env.HIGHLIGHTS_ORIGINS ?? '*').split(',').map((s) => s.trim()).filter(Boolean);
const ADMIN_KEY = process.env.HIGHLIGHTS_ADMIN_KEY ?? '';
const PER_DEVICE = Math.max(1, Number(process.env.HIGHLIGHTS_PER_DEVICE) || LIMITS.perDevice);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z0-9]{10,16}$/;

// ---------------------------------------------------------------------------
// The folder

const dayDir = (day) => path.join(DIR, day);
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
/** Written beside the file and moved into place, so a reader never sees half a file. */
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
};
const readIndex = (day) => readJson(path.join(dayDir(day), 'index.json'), []);
const readPicks = () => readJson(path.join(DIR, 'picks.json'), {});
const days = () => (fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((d) => DAY.test(d)).sort() : []);

/** The day the reel shows: today once it has a clip, else the last day that had one. */
function reelDay() {
  const all = days().filter((d) => readIndex(d).length);
  const today = dayKey();
  return all.includes(today) ? today : (all[all.length - 1] ?? today);
}

function reel(day = reelDay()) {
  const { mode, top } = pickTop(readIndex(day), readPicks()[day] ?? null);
  return { day, mode, clips: top.map((e, i) => ({ id: e.id, day, rank: i + 1, score: e.score, meta: e.meta })) };
}

/** Deletes the days that are past keeping. */
function prune() {
  const cut = dayKey(Date.now() - LIMITS.keepDays * 86400000);
  const picks = readPicks();
  let changed = false;
  for (const d of days()) {
    if (d >= cut) continue;
    fs.rmSync(dayDir(d), { recursive: true, force: true });
    if (picks[d]) {
      delete picks[d];
      changed = true;
    }
  }
  if (changed) writeJson(path.join(DIR, 'picks.json'), picks);
}

function removeClip(day, id) {
  const index = readIndex(day);
  if (!index.some((e) => e.id === id)) return false;
  writeJson(path.join(dayDir(day), 'index.json'), index.filter((e) => e.id !== id));
  fs.rmSync(path.join(dayDir(day), `${id}.bilh.gz`), { force: true });
  return true;
}

function setPicks(day, ids) {
  const picks = readPicks();
  if (ids && ids.length) picks[day] = ids.slice(0, 3);
  else delete picks[day];
  writeJson(path.join(DIR, 'picks.json'), picks);
}

// ---------------------------------------------------------------------------
// The command line

const [cmd, ...args] = process.argv.slice(2);
const dayArg = (d) => {
  const day = !d || d === 'today' ? dayKey() : d;
  if (!DAY.test(day)) {
    console.error(`Not a day: ${d} (use YYYY-MM-DD, or today)`);
    process.exit(1);
  }
  return day;
};
if (cmd === 'list') {
  const day = dayArg(args[0]);
  const index = readIndex(day);
  const r = reel(day);
  console.log(`${day}: ${index.length} clip${index.length === 1 ? '' : 's'}, top three chosen ${r.mode === 'manual' ? 'by hand' : 'by the picker'}`);
  for (const e of [...index].sort((a, b) => b.score - a.score)) {
    const place = r.clips.find((c) => c.id === e.id)?.rank;
    const m = e.meta;
    console.log(`${place ? `#${place}` : '  '}  ${e.id}  ${String(e.score).padStart(5)}  ${m.kind.padEnd(6)} ${m.teams[0]}-${m.teams[1]} ${m.scores[0]}-${m.scores[1]}  P${m.period} ${m.clock}s  air ${e.features.air} traffic ${e.features.traffic} dist ${e.features.dist}`);
  }
  process.exit(0);
}
if (cmd === 'pick' || cmd === 'auto') {
  const day = dayArg(args[0]);
  const ids = cmd === 'pick' ? args.slice(1) : [];
  const known = new Set(readIndex(day).map((e) => e.id));
  const missing = ids.filter((id) => !known.has(id));
  if (cmd === 'pick' && (!ids.length || missing.length)) {
    console.error(ids.length ? `No such clip on ${day}: ${missing.join(', ')}` : 'Name one to three clips, best first.');
    process.exit(1);
  }
  setPicks(day, ids);
  console.log(cmd === 'pick' ? `${day}: the top three are now ${reel(day).clips.map((c) => c.id).join(', ')}` : `${day}: back to the picker's own top three`);
  process.exit(0);
}
if (cmd === 'remove') {
  const day = dayArg(args[0]);
  console.log(removeClip(day, args[1] ?? '') ? `Removed ${args[1]}` : `No such clip on ${day}: ${args[1]}`);
  process.exit(0);
}
if (cmd && cmd !== 'serve') {
  console.error(`Unknown command: ${cmd}. See the top of highlights/server.mjs.`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// The server

const hash = (day, what) => crypto.createHash('sha256').update(`${day}:${what}`).digest('hex').slice(0, 16);
const addressOf = (req) => String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || '';
const deviceOf = (v) => (typeof v === 'string' && /^[A-Za-z0-9-]{16,64}$/.test(v) ? v : null);
const isAdmin = (url) => !!ADMIN_KEY && url.searchParams.get('key') === ADMIN_KEY;

function send(res, status, body, headers = {}) {
  const data = body instanceof Uint8Array ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': body instanceof Uint8Array ? 'application/octet-stream' : 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(data);
}

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        reject(Object.assign(new Error('too big'), { status: 413 }));
        req.destroy();
      } else parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

/** One submission at a time, so two cannot both take the last place of a limit. */
let queue = Promise.resolve();
const inTurn = (fn) => (queue = queue.then(fn, fn));

async function submit(req, res) {
  const device = deviceOf(req.headers['x-device']);
  if (!device) return send(res, 400, { error: 'device' });
  let body = await readBody(req, LIMITS.maxBytes);
  if (req.headers['content-encoding'] === 'gzip') {
    try {
      body = zlib.gunzipSync(body, { maxOutputLength: LIMITS.maxRawBytes });
    } catch {
      return send(res, 400, { error: 'unreadable' });
    }
  }
  let clip;
  try {
    clip = unpackClip(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
  } catch (e) {
    return send(res, 400, { error: 'invalid', detail: e.message });
  }
  return inTurn(() => {
    const day = dayKey();
    const index = readIndex(day);
    const dev = hash(day, device);
    const addr = hash(day, addressOf(req));
    const mine = index.filter((e) => e.device === dev).length;
    if (mine >= PER_DEVICE) return send(res, 429, { error: 'limit', left: 0, limit: PER_DEVICE });
    if (index.filter((e) => e.address === addr).length >= LIMITS.perAddress || index.length >= LIMITS.perDay) return send(res, 429, { error: 'full', left: PER_DEVICE - mine, limit: PER_DEVICE });
    // The same play sent twice by the same person takes no second place.
    const same = (e) => e.device === dev && e.meta.game === clip.meta.game && e.meta.period === clip.meta.period && e.meta.clock === clip.meta.clock && e.meta.kind === clip.meta.kind;
    if (index.some(same)) return send(res, 200, { id: index.find(same).id, left: PER_DEVICE - mine, limit: PER_DEVICE, again: true });
    const features = clipFeatures(clip.meta, clip.frames);
    const entry = { id: crypto.randomBytes(8).toString('hex').slice(0, 12), at: Date.now(), device: dev, address: addr, meta: clip.meta, features, score: scoreClip(clip.meta, features) };
    fs.mkdirSync(dayDir(day), { recursive: true });
    fs.writeFileSync(path.join(dayDir(day), `${entry.id}.bilh.gz`), zlib.gzipSync(body, { level: 9 }));
    writeJson(path.join(dayDir(day), 'index.json'), [...index, entry]);
    send(res, 201, { id: entry.id, left: PER_DEVICE - mine - 1, limit: PER_DEVICE });
  });
}

/** What the game is told about a clip: never who sent it. */
const open = (e, day) => ({ id: e.id, day, at: e.at, score: e.score, features: e.features, meta: e.meta });

async function route(req, res) {
  const url = new URL(req.url ?? '/', 'http://x');
  const origin = req.headers.origin;
  if (origin && (ORIGINS.includes('*') || ORIGINS.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', ORIGINS.includes('*') ? '*' : origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Content-Encoding, X-Device');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') return send(res, 204, new Uint8Array());
  const p = url.pathname.replace(/\/+$/, '');
  if (!p.startsWith('/api/highlights')) return send(res, 404, { error: 'not found' });
  const rest = p.slice('/api/highlights'.length);

  if (req.method === 'GET' && rest === '/quota') {
    const device = deviceOf(url.searchParams.get('device'));
    const day = dayKey();
    const used = device ? readIndex(day).filter((e) => e.device === hash(day, device)).length : 0;
    return send(res, 200, { day, limit: PER_DEVICE, left: Math.max(0, PER_DEVICE - used) });
  }
  if (req.method === 'POST' && rest === '') return submit(req, res);
  if (req.method === 'GET' && rest === '/reel') return send(res, 200, reel());
  const clip = /^\/clip\/(\d{4}-\d{2}-\d{2})\/([a-z0-9]+)$/.exec(rest);
  if (clip && ID.test(clip[2]) && req.method === 'GET') {
    const file = path.join(dayDir(clip[1]), `${clip[2]}.bilh.gz`);
    if (!fs.existsSync(file)) return send(res, 404, { error: 'not found' });
    // (Sent as it is stored, compressed: the browser unpacks it.)
    return send(res, 200, new Uint8Array(fs.readFileSync(file)), { 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=86400, immutable' });
  }
  // The review screen (manual mode), with the admin key.
  if (rest === '/all' || rest === '/picks' || (clip && req.method === 'DELETE')) {
    if (!isAdmin(url)) return send(res, 403, { error: 'key' });
    if (clip) return send(res, 200, { removed: removeClip(clip[1], clip[2]) });
    if (req.method === 'GET' && rest === '/all') {
      const day = url.searchParams.get('day');
      const d = day && DAY.test(day) ? day : reelDay();
      return send(res, 200, { day: d, days: days().filter((x) => readIndex(x).length), picks: readPicks()[d] ?? null, clips: readIndex(d).sort((a, b) => b.score - a.score).map((e) => open(e, d)) });
    }
    if (req.method === 'POST' && rest === '/picks') {
      const body = JSON.parse((await readBody(req, 2000)).toString('utf8') || '{}');
      if (!DAY.test(body.day ?? '') || (body.ids != null && !(Array.isArray(body.ids) && body.ids.every((i) => ID.test(i))))) return send(res, 400, { error: 'invalid' });
      setPicks(body.day, body.ids ?? null);
      return send(res, 200, reel(body.day));
    }
  }
  return send(res, 404, { error: 'not found' });
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => {
    if (!res.headersSent) send(res, e.status ?? 500, { error: e.status === 413 ? 'too big' : 'server' });
    if (!e.status) console.error(e);
  });
});
prune();
setInterval(prune, 6 * 3600 * 1000).unref();
const port = Number(process.env.PORT) || 8787;
server.listen(port, () => {
  console.log(`Highlights server on http://localhost:${port}/api/highlights`);
  console.log(`Clips in ${DIR}. ${PER_DEVICE} a person a day. Review screen ${ADMIN_KEY ? 'on' : 'off (set HIGHLIGHTS_ADMIN_KEY)'}.`);
});
