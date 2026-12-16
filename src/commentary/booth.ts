/**
 * The broadcast booth: two commentators calling the game from recorded clips.
 *
 * Walt (play-by-play) calls the action as it happens; Juice (colour) jumps in on the big plays,
 * talking over Walt when something wild happens mid-sentence, and the two trade lines in dead
 * time. Calls only use what has already happened on the floor: a shot is called as it leaves
 * the hands ("for three...") and its result only when it lands, so the booth never gives away
 * how a play will turn out.
 *
 * Clips come from public/commentary (see tools/commentary). If they are missing or fail to load,
 * the booth stays silent and the game is unaffected.
 */
import type { Athlete, Match, MatchEvent } from '../match/match.ts';
import { audio } from '../engine/audio.ts';
import { EXCHANGES, INTERRUPTS, LINES, MAX_BY, MAX_PTS, MIN_PTS, RESUMES, type Exchange, type Speaker } from './lines.ts';
import { arenaKey, marginKey, nameKey, parseLine, ptsKey, teamKey, textKey } from './parse.ts';

interface Index {
  version: string;
  files: Record<string, string>;
  clips: Record<string, [string, number, number, number]>;
}

// ---- Clip store (kept across games: the packs are small and the browser caches them) ----

const BASE = `${import.meta.env.BASE_URL}commentary/`;
let indexP: Promise<Index | null> | null = null;
const packs = new Map<string, Promise<ArrayBuffer | null>>();
const decoded = new Map<string, Promise<AudioBuffer | null>>();
let decoder: BaseAudioContext | null = null;

function loadIndex(): Promise<Index | null> {
  indexP ??= fetch(`${BASE}index.json`)
    .then((r) => (r.ok ? (r.json() as Promise<Index>) : null))
    .catch(() => null);
  return indexP;
}

function loadPack(idx: Index, group: string): Promise<ArrayBuffer | null> {
  let p = packs.get(group);
  if (!p) {
    const file = idx.files[group];
    p = file
      ? fetch(BASE + file)
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .catch(() => null)
      : Promise.resolve(null);
    packs.set(group, p);
  }
  return p;
}

/** Decode one clip (its own MP3 inside the pack) at the clips' rate, which keeps memory low. */
function decodeClip(idx: Index, key: string): Promise<AudioBuffer | null> {
  let p = decoded.get(key);
  if (p) return p;
  const c = idx.clips[key];
  if (!c) return Promise.resolve(null);
  p = loadPack(idx, c[0]).then((buf) => {
    if (!buf) return null;
    try {
      decoder ??= new OfflineAudioContext(1, 1, 24000);
    } catch {
      return null;
    }
    const bytes = buf.slice(c[1], c[1] + c[2]);
    return new Promise<AudioBuffer | null>((resolve) => {
      try {
        const r = decoder!.decodeAudioData(bytes, resolve, () => resolve(null));
        if (r && typeof r.catch === 'function') r.catch(() => resolve(null));
      } catch {
        resolve(null);
      }
    });
  });
  decoded.set(key, p);
  // Keep the cache bounded (oldest first).
  if (decoded.size > 80) decoded.delete(decoded.keys().next().value!);
  return p;
}

// ---- The booth ----

interface Who {
  P?: Athlete;
  A?: Athlete;
  D?: Athlete;
  T?: 0 | 1;
  O?: 0 | 1;
  W?: 0 | 1;
  BY?: number;
  PTS?: number;
}

interface Utter {
  speaker: Speaker;
  keys: string[];
  prio: number;
  /** Booth time it was queued and how long it stays worth saying. */
  at: number;
  ttl: number;
  /** May start this long before whatever is playing ends (talking over the tail). */
  overlap: number;
  /** Lines of one exchange share a group (an interruption drops the rest). */
  group: number;
  text: string;
  buffers?: (AudioBuffer | null)[];
  /** Talks over this line, cutting it off at `startAt` (audio clock). */
  cuts?: Playing;
  startAt?: number;
}

interface Playing {
  u: Utter;
  gain: GainNode;
  srcs: AudioBufferSourceNode[];
  start: number;
  end: number;
}

const PAN: Record<Speaker, number> = { pbp: -0.12, hype: 0.14 };
const GAIN: Record<Speaker, number> = { pbp: 1, hype: 1.08 };

export class Booth {
  private idx: Index | null = null;
  private ready = false;
  private dead = false;
  private t = 0;
  private queue: Utter[] = [];
  private playing: Playing[] = [];
  private used = new Map<string, number>();
  private group = 0;
  private lastTalk = -99;
  private lastChat = -99;
  private lastHype = -99;
  private lastScoreCheck = 0;
  private calledShot = false;
  private clutchSaid = false;
  private wasFront = false;
  private lowClockSaid = false;
  private run: { team: 0 | 1; pts: number; said: boolean } | null = null;
  private streak = new Map<Athlete, number>();
  private lastLeader: 0 | 1 | -1 = -1;
  private wantIntro = false;
  private lastAnkles = -99;
  /** What has been said (newest last), for checks. */
  readonly transcript: { t: number; clock: number; s: Speaker; text: string; over: boolean; dur: number }[] = [];

  constructor(private match: Match, private enabled: boolean) {
    if (!enabled) return;
    const teams = match.opts.teams;
    void loadIndex().then(async (idx) => {
      if (!idx || this.dead) return;
      this.idx = idx;
      const groups = ['pbp', 'hype', `team-${teams[0].id}`, `team-${teams[1].id}`];
      const bufs = await Promise.all(groups.map((g) => loadPack(idx, g)));
      if (bufs[0] && bufs[1]) {
        this.ready = true;
        if (this.wantIntro && this.match.phase === 'intro') this.intro();
      }
    });
  }

  /** The open, over the matchup card: Walt and Juice say hello. */
  intro() {
    this.wantIntro = !this.ready;
    if (!this.ready) return;
    const home = this.match.opts.homeIndex;
    this.chat('intro', { T: home, O: (1 - home) as 0 | 1 }, 14);
  }

  /** Stop talking (pause menu, simulated stretches). */
  silence() {
    for (const p of this.playing) this.cut(p);
    this.playing = [];
    this.queue = [];
  }

  destroy() {
    this.dead = true;
    this.silence();
  }

  update(dt: number, events: MatchEvent[]) {
    if (!this.enabled || this.dead) return;
    this.t += dt;
    const m = this.match;
    if (m.fastForwarding) {
      if (this.playing.length || this.queue.length) this.silence();
      return;
    }
    if (this.ready) {
      // A simulated stretch hands over a pile of events at once: too late to call any of them.
      if (events.length > 12) {
        this.silence();
        this.lastLeader = -1;
        this.run = null;
        this.streak.clear();
        events = [];
      }
      this.react(events);
      this.watch();
    }
    this.pump();
  }

  // ---- What happened ----

  private react(events: MatchEvent[]) {
    const m = this.match;
    const assist = events.find((e) => e.type === 'assist')?.athlete;
    for (const e of events) {
      const a = e.athlete;
      const other = (1 - e.team) as 0 | 1;
      switch (e.type) {
        case 'call':
          if (e.kind === 'shot' && a && e.shot) this.shotUp(a, e.shot, e.team);
          else if (e.kind === 'ankles' && a) {
            // The first one in a while is the kind of thing Juice cannot sit on.
            this.bigPlay('ankles', { P: a, D: e.victim, T: e.team }, this.t - this.lastAnkles > 30 ? 3 : 2, 'afterAnkles');
            this.lastAnkles = this.t;
          }
          else if (e.kind === 'pumpfake' && a && Math.random() < 0.4) {
            this.line('pbp', 'pumpFake', { P: a }, { prio: 1, ttl: 1 });
            if (Math.random() < 0.35) this.line('hype', 'pumpFake', {}, { prio: 1, ttl: 1.6, overlap: 0.2 });
          }
          break;
        case 'score':
          if (e.text.includes('FREE THROW')) {
            if (Math.random() < 0.7) this.line('pbp', 'makeFt', { P: a }, { prio: 1, ttl: 1.5 });
          } else this.scored(e, assist);
          break;
        case 'miss':
          if (m.ft || m.phase === 'freethrow') {
            if (Math.random() < 0.7) this.line('pbp', 'missFt', {}, { prio: 1, ttl: 1.5 });
          } else this.missed();
          break;
        case 'dunk':
          // The rim spitting out a dunk is known on the release here: it is called when the ball comes off.
          break;
        case 'block':
          this.bigPlay('block', { P: a, T: e.team }, 3, 'afterBlock');
          this.calledShot = false;
          break;
        case 'steal':
          this.bigPlay('steal', { P: a, T: e.team }, 2, null);
          this.breakStreaks(other);
          break;
        case 'rebound': {
          if (!a) break;
          const offensive = this.lastShotTeam === a.team;
          if (offensive && Math.random() < 0.5) {
            this.line('pbp', 'offRebound', { P: a, T: a.team }, { prio: 1, ttl: 1.5 });
            if (Math.random() < 0.15) this.line('hype', 'offRebound', {}, { prio: 1, ttl: 2, overlap: 0.15 });
          } else if (!offensive && Math.random() < 0.3) this.line('pbp', 'rebound', { P: a, T: a.team }, { prio: 1, ttl: 1.2 });
          this.lastShotTeam = -1;
          break;
        }
        case 'turnover':
          this.line('pbp', /VIOLATION/.test(e.text) ? 'violation' : 'turnover', {}, { prio: 1, ttl: 1.5 });
          if (Math.random() < 0.2) this.line('hype', 'turnover', {}, { prio: 1, ttl: 2.5 });
          this.breakStreaks(e.team);
          break;
        case 'shotclock':
          this.line('pbp', 'shotClockViolation', {}, { prio: 1, ttl: 1.5 });
          if (Math.random() < 0.3) this.line('hype', 'shotClockViolation', {}, { prio: 1, ttl: 2.5 });
          break;
        case 'oob':
          if (Math.random() < 0.5) this.line('pbp', 'oob', {}, { prio: 1, ttl: 1.2 });
          break;
        case 'foul':
          this.line('pbp', 'foul', { P: a }, { prio: 1, ttl: 1.5 });
          if (Math.random() < 0.2) this.line('hype', 'foul', {}, { prio: 1, ttl: 3 });
          break;
        case 'ft':
          this.line('pbp', 'ftSetup', { P: m.ft?.shooter }, { prio: 1, ttl: 3 });
          if (Math.random() < 0.45) this.deadChat(1.5);
          break;
        case 'period':
          this.periodEnd(e.text);
          break;
        case 'end':
          this.final();
          break;
      }
    }
  }

  private lastShotTeam: 0 | 1 | -1 = -1;
  private lastShot: { a: Athlete; dist: number; value: number; dunk: boolean; oop: boolean; contest: number; layup: boolean; clutch: boolean } | null = null;

  private shotUp(a: Athlete, s: NonNullable<MatchEvent['shot']>, team: 0 | 1) {
    const m = this.match;
    const margin = m.scores[team] - m.scores[1 - team];
    const clutch = m.period >= 4 && m.clock < 24 && margin <= 0 && margin >= -s.value;
    this.lastShot = { a, dist: s.dist, value: s.value, dunk: s.dunk, oop: s.oop, contest: s.contest, layup: s.layup, clutch };
    this.lastShotTeam = team;
    // Walt drops whatever small talk he was on to call the shot.
    if (this.playing.some((p) => p.u.prio >= 2)) {
      this.calledShot = false;
      return;
    }
    const left = this.dropChat();
    const cat = s.dunk ? (s.oop ? 'shotOop' : 'shotDunk') : clutch && Math.random() < 0.6 ? 'shotClutch' : s.value === 3 ? (s.dist > 8.6 ? 'shotDeep' : 'shotThree') : s.layup || s.dist < 3 ? 'shotDrive' : 'shotMid';
    const u = this.line('pbp', cat, { P: a, A: s.oop ? this.match.lastPasser ?? undefined : undefined }, { prio: 2, ttl: 0.35 + left });
    this.calledShot = !!u;
    if (s.value === 3 && s.dist > 8.6 && Math.random() < 0.3) this.line('hype', 'shotDeep', {}, { prio: 2, ttl: 0.8, overlap: 0.3 });
  }

  private scored(e: MatchEvent, assist: Athlete | undefined) {
    const m = this.match;
    const a = e.athlete;
    const team = e.team;
    const s = this.lastShot && this.lastShot.a === a ? this.lastShot : null;
    this.lastShot = null;
    this.lastShotTeam = -1;
    const margin = m.scores[team] - m.scores[1 - team];
    const lateClose = m.period >= 4 && m.clock < 40;
    const clutch = !!s?.clutch || (lateClose && margin > 0 && margin <= (e.points ?? 2));
    const deep = (e.points ?? 0) === 3 && (s?.dist ?? 0) > 8.6;
    let cat: string;
    let ex: number;
    let after: Exchange['when'] | null = null;
    if (s?.oop) [cat, ex, after] = ['makeOop', 3, 'afterDunk'];
    else if (s?.dunk) [cat, ex, after] = ['makeDunk', 3, 'afterDunk'];
    else if (clutch) [cat, ex] = ['makeClutch', 3];
    else if (deep) [cat, ex, after] = ['make3Deep', 3, 'afterThree'];
    else if (e.points === 3) [cat, ex, after] = ['make3', 2, 'afterThree'];
    else if (s && s.contest > 0.55 && Math.random() < 0.6) [cat, ex] = ['makeTough', 2];
    else if (s && (s.layup || s.dist < 3)) [cat, ex] = ['makeDrive', 1];
    else [cat, ex] = [Math.random() < 0.25 ? 'make2Roll' : 'make2', 1];
    const who: Who = { P: a, A: assist, T: team, W: margin > 0 ? team : margin < 0 ? ((1 - team) as 0 | 1) : undefined };
    this.bigPlay(cat, who, ex, after);

    // Follow-ups, if there is room for them.
    if (assist && ex < 3 && Math.random() < 0.35) this.line('pbp', 'assist', { A: assist }, { prio: 1, ttl: 2.5 });
    const leader: 0 | 1 | -1 = margin > 0 ? team : margin < 0 ? ((1 - team) as 0 | 1) : -1;
    if (leader === -1 && Math.random() < 0.7) this.line('pbp', 'makeTie', {}, { prio: 1, ttl: 3 });
    else if (leader === team && this.lastLeader !== team && this.lastLeader !== -1 && Math.random() < 0.7) this.line('pbp', 'makeLeadChange', { T: team }, { prio: 1, ttl: 3 });
    this.lastLeader = leader;
    // Hot hands and runs.
    if (a) {
      const n = (this.streak.get(a) ?? 0) + 1;
      this.streak.set(a, n);
      const pts = a.stats.pts;
      const milestone = pts >= 10 && Math.floor(pts / 5) > Math.floor((pts - (e.points ?? 2)) / 5);
      if (n >= 3 && n % 2 === 1) {
        this.line('pbp', 'heatingUp', { P: a, PTS: pts }, { prio: 1, ttl: 4 });
        if (Math.random() < 0.6) this.line('hype', 'heatingUp', {}, { prio: 1, ttl: 5, overlap: 0.2 });
      } else if (milestone && Math.random() < 0.5) this.line('pbp', 'pointsUpdate', { P: a, PTS: pts }, { prio: 1, ttl: 4 });
    }
    this.breakStreaks((1 - team) as 0 | 1);
    if (this.run && this.run.team === team) this.run.pts += e.points ?? 2;
    else this.run = { team, pts: e.points ?? 2, said: false };
    if (this.run.pts >= 8 && !this.run.said) {
      this.run.said = true;
      this.line('pbp', 'run', { T: team }, { prio: 1, ttl: 5 });
      if (Math.random() < 0.4) this.line('hype', 'run', {}, { prio: 1, ttl: 6, overlap: 0.2 });
    }
  }

  private missed() {
    const s = this.lastShot;
    this.lastShot = null;
    if (s?.dunk) {
      this.bigPlay('missDunk', { P: s.a }, 3, null);
      return;
    }
    if (this.calledShot || Math.random() < 0.5) this.line('pbp', 'miss', {}, { prio: 2, ttl: 1.2 });
    this.calledShot = false;
    if (s && s.value === 3 && Math.random() < 0.1) this.chatSoon('afterMiss');
    if (s) this.streak.set(s.a, 0);
  }

  /**
   * A play worth calling: Walt calls it, and the bigger it is the more likely Juice is to jump in.
   * On the biggest plays Juice talks straight over whatever Walt was in the middle of.
   */
  private bigPlay(cat: string, who: Who, ex: number, after: Exchange['when'] | null) {
    const walt = this.playing.find((p) => p.u.speaker === 'pbp');
    const hypeP = ex >= 3 ? 0.95 : ex === 2 ? 0.5 : 0.08;
    const hype = LINES[cat]?.hype && Math.random() < hypeP && this.t - this.lastHype > (ex >= 3 ? 0 : 6);
    const remaining = walt ? walt.end - audio.voiceBus()!.ctx.currentTime : 0;
    if (ex >= 3 && walt && remaining > 0.35 && hype) {
      // Cut in: Juice shouts over Walt (once Walt has got a few words out), then Walt makes the
      // call and (sometimes) finds his place again.
      this.dropAll();
      const yell = Math.random() < 0.5 ? this.pickLine('hype', INTERRUPTS, {}) : null;
      const first = yell ? this.enqueue('hype', yell, 3, 1.5, 0, -1) : this.line('hype', cat, who, { prio: 3, ttl: 1.5 });
      if (first) {
        first.cuts = walt;
        first.startAt = Math.max(audio.voiceBus()!.ctx.currentTime, walt.start + 0.6);
      }
      if (yell) this.line('hype', cat, who, { prio: 3, ttl: 2 });
      this.line('pbp', cat, who, { prio: 3, ttl: 2 });
      if (walt.u.prio <= 1 && Math.random() < 0.6) {
        const back = this.pickLine('pbp', RESUMES, {});
        if (back) this.enqueue('pbp', back, 1, 5, 0, -1);
      }
    } else {
      if (ex >= 3) this.dropChat();
      this.line('pbp', cat, who, { prio: ex >= 3 ? 3 : 2, ttl: ex >= 3 ? 2 : 1.4 });
      if (hype) this.line('hype', cat, who, { prio: ex >= 3 ? 3 : 2, ttl: 3, overlap: ex >= 3 ? 0.35 : 0.1 });
    }
    if (hype) this.lastHype = this.t;
    if (after && Math.random() < 0.3) this.chatSoon(after);
  }

  private periodEnd(text: string) {
    const m = this.match;
    this.dropAll();
    const margin = m.scores[0] - m.scores[1];
    const W = margin > 0 ? 0 : margin < 0 ? 1 : undefined;
    const BY = Math.abs(margin);
    if (text === 'HALFTIME') {
      this.line('pbp', W === undefined ? 'halftimeTied' : 'halftime', { W, BY }, { prio: 2, ttl: 4 });
      if (Math.random() < 0.6) this.line('hype', 'halftime', {}, { prio: 2, ttl: 6, overlap: 0.1 });
      if (Math.random() < 0.7) this.chat('halftime', {}, 12);
    } else if (text === 'OVERTIME') {
      this.line('pbp', 'overtime', {}, { prio: 2, ttl: 4 });
      this.line('hype', 'overtime', {}, { prio: 2, ttl: 6, overlap: 0.3 });
    } else {
      this.line('pbp', 'endQuarter', {}, { prio: 2, ttl: 4 });
      if (Math.random() < 0.5) this.line('hype', 'endQuarter', {}, { prio: 2, ttl: 6, overlap: 0.1 });
      if (W !== undefined && Math.random() < 0.6) this.line('pbp', 'scoreCheck', { W, BY }, { prio: 1, ttl: 8 });
    }
  }

  private final() {
    const m = this.match;
    this.dropAll();
    const margin = m.scores[0] - m.scores[1];
    const W = margin > 0 ? 0 : 1;
    this.line('pbp', 'final', { W }, { prio: 3, ttl: 4 });
    this.line('hype', 'final', {}, { prio: 3, ttl: 6, overlap: 0.4 });
    if (Math.abs(margin) <= 3) this.line('pbp', 'finalClose', {}, { prio: 2, ttl: 8 });
    else if (Math.abs(margin) >= 15) this.line('pbp', 'finalBlowout', { W }, { prio: 2, ttl: 8 });
    if (Math.random() < 0.6) this.chat('final', {}, 14);
  }

  /** Things to say that no event announces: the ball coming up, the shot clock, crunch time, dead time. */
  private watch() {
    const m = this.match;
    const idle = !this.playing.length && !this.queue.length;
    const h = m.holder;
    const live = m.phase === 'live';
    // The ball crossing half court.
    if (live && h && m.frontcourt && !this.wasFront && idle && this.t - this.lastTalk > 2.5 && Math.random() < 0.35) {
      const trail = m.scores[1 - h.team] - m.scores[h.team];
      if (trail >= 3 && Math.random() < 0.5) this.line('pbp', 'bringUpTrailing', { P: h, T: h.team, BY: trail }, { prio: 0, ttl: 1.5 });
      else this.line('pbp', 'bringUp', { P: h, T: h.team }, { prio: 0, ttl: 1.5 });
    }
    this.wasFront = live && !!h && m.frontcourt;
    // Shot clock running down.
    if (live && h && m.shotClock < 5 && m.shotClock > 3.5 && !this.lowClockSaid && m.clock > 6) {
      this.lowClockSaid = true;
      if (Math.random() < 0.45) this.line('pbp', 'shotClockLow', {}, { prio: 1, ttl: 1 });
      if (Math.random() < 0.15) this.line('hype', 'shotClockLow', {}, { prio: 1, ttl: 1.5, overlap: 0.2 });
    }
    if (m.shotClock > 6) this.lowClockSaid = false;
    // Crunch time, once.
    const margin = Math.abs(m.scores[0] - m.scores[1]);
    if (!this.clutchSaid && m.period >= 4 && m.clock < 60 && m.clock > 5 && margin <= 5 && !m.finished && m.phase !== 'end') {
      this.clutchSaid = true;
      this.line('pbp', 'clutch', {}, { prio: 1, ttl: 6 });
      if (Math.random() < 0.6) this.line('hype', 'clutch', {}, { prio: 1, ttl: 8, overlap: 0.2 });
    }
    // Dead time: a back-and-forth, or the score.
    const dead = m.phase === 'inbound' || m.phase === 'dead' || m.phase === 'freethrow';
    if (dead && idle && this.t - this.lastTalk > 4) {
      if (this.t - this.lastChat > 32 && Math.random() < 0.012) this.deadChat(4);
      else if (this.t - this.lastScoreCheck > 70 && Math.random() < 0.01) {
        this.lastScoreCheck = this.t;
        const d = m.scores[0] - m.scores[1];
        if (d === 0) this.line('pbp', 'tied', {}, { prio: 0, ttl: 3 });
        else this.line('pbp', 'scoreCheck', { W: d > 0 ? 0 : 1, BY: Math.abs(d) }, { prio: 0, ttl: 3 });
      }
    }
  }

  private breakStreaks(team: 0 | 1) {
    for (const a of this.streak.keys()) if (a.team === team) this.streak.set(a, 0);
  }

  // ---- Choosing lines ----

  private deadChat(ttl: number) {
    const m = this.match;
    const margin = Math.abs(m.scores[0] - m.scores[1]);
    const when: Exchange['when'] = margin >= 15 && Math.random() < 0.5 ? 'blowout' : m.period >= 3 && margin <= 4 && Math.random() < 0.4 ? 'close' : 'dead';
    this.chat(when, {}, ttl);
  }

  /** A back-and-forth soon, once the play is dead. */
  private chatSoon(when: Exchange['when']) {
    if (this.t - this.lastChat < 20) return;
    this.chat(when, {}, 7, 0);
  }

  private chat(when: Exchange['when'], who: Who, ttl: number, prio = 0) {
    const options = EXCHANGES.filter((x) => x.when === when);
    const fresh = options.filter((x) => !this.used.has(x.lines[0][1]));
    const pool = fresh.length ? fresh : options;
    if (!pool.length) return;
    // Least recently used first among the stale ones.
    const ex = fresh.length ? pool[Math.floor(Math.random() * pool.length)] : pool.reduce((a, b) => ((this.used.get(a.lines[0][1]) ?? 0) <= (this.used.get(b.lines[0][1]) ?? 0) ? a : b));
    const resolved = ex.lines.map(([s, l]) => [s, this.resolve(s, l, who)] as const);
    if (resolved.some(([, k]) => !k)) return;
    const g = ++this.group;
    resolved.forEach(([s, keys], i) => this.queue.push({ speaker: s, keys: keys!, prio, at: this.t, ttl: ttl + i * 6, overlap: 0, group: g, text: ex.lines[i][1] }));
    this.used.set(ex.lines[0][1], this.t);
    this.lastChat = this.t;
    this.prefetch();
  }

  private line(s: Speaker, cat: string, who: Who, o: { prio: number; ttl: number; overlap?: number }): Utter | null {
    const lines = LINES[cat]?.[s];
    if (!lines) return null;
    const pick = this.pickLine(s, lines, who);
    if (!pick) return null;
    return this.enqueue(s, pick, o.prio, o.ttl, o.overlap ?? 0, -1);
  }

  /** A random line that can be said with these names, avoiding the ones said lately. */
  private pickLine(s: Speaker, lines: string[], who: Who): { text: string; keys: string[] } | null {
    const ok: { text: string; keys: string[]; last: number }[] = [];
    for (const text of lines) {
      const keys = this.resolve(s, text, who);
      if (keys) ok.push({ text, keys, last: this.used.get(text) ?? -1e9 });
    }
    if (!ok.length) return null;
    ok.sort((a, b) => a.last - b.last);
    // Only from the least recently used half.
    const pool = ok.slice(0, Math.max(1, Math.ceil(ok.length / 2)));
    const pick = pool[Math.floor(Math.random() * pool.length)];
    this.used.set(pick.text, this.t);
    return pick;
  }

  /** Clip keys for a line, or null if any piece has no recording. */
  private resolve(s: Speaker, text: string, who: Who): string[] | null {
    const idx = this.idx;
    if (!idx) return null;
    const teams = this.match.opts.teams;
    const keys: string[] = [];
    for (const p of parseLine(text)) {
      let k: string | null = null;
      if ('text' in p) k = textKey(s, p.text);
      else {
        const v = p.v;
        switch (p.tok) {
          case 'P':
          case 'A':
          case 'D': {
            const a = who[p.tok];
            k = a ? nameKey(s, a.def.last, v) : null;
            break;
          }
          case 'T':
          case 'O':
          case 'W': {
            const t = who[p.tok];
            k = t === undefined ? null : teamKey(s, teams[t].id, v);
            break;
          }
          case 'LEAD':
          case 'TRAIL':
            k = who.BY && who.BY >= 1 && who.BY <= MAX_BY ? marginKey(s, p.tok === 'LEAD' ? 'lead' : 'trail', who.BY, v) : null;
            break;
          case 'PTS':
            k = who.PTS && who.PTS >= MIN_PTS && who.PTS <= MAX_PTS ? ptsKey(s, who.PTS, v) : null;
            break;
          case 'AR':
            k = arenaKey(s, teams[this.match.opts.homeIndex].id, v);
            break;
        }
      }
      if (!k || !idx.clips[k]) return null;
      keys.push(k);
    }
    return keys;
  }

  private enqueue(s: Speaker, pick: { text: string; keys: string[] }, prio: number, ttl: number, overlap: number, group: number): Utter {
    const u: Utter = { speaker: s, keys: pick.keys, prio, at: this.t, ttl, overlap, group, text: pick.text };
    // Higher priority goes first; same priority keeps its order.
    let i = this.queue.findIndex((q) => q.prio < prio);
    if (i < 0) i = this.queue.length;
    this.queue.splice(i, 0, u);
    this.prefetch();
    return u;
  }

  private prefetch() {
    const idx = this.idx;
    if (!idx) return;
    for (const u of this.queue.slice(0, 4)) {
      if (u.buffers) continue;
      const ps = u.keys.map((k) => decodeClip(idx, k));
      void Promise.all(ps).then((b) => (u.buffers = b));
    }
  }

  /**
   * Small talk gives way to the action: the rest of the exchange is dropped and the line being said is
   * cut, unless it is nearly done (then it finishes). Returns how long it still has to go.
   */
  private dropChat(): number {
    const chat = this.playing.find((p) => p.u.prio === 0);
    let left = 0;
    if (chat) {
      if (chat.u.group >= 0) this.queue = this.queue.filter((q) => q.group !== chat.u.group);
      left = Math.max(0, chat.end - audio.voiceBus()!.ctx.currentTime);
      if (left > 0.7) {
        this.cut(chat);
        this.playing = this.playing.filter((p) => p !== chat);
        left = 0;
      }
    }
    this.queue = this.queue.filter((q) => q.prio > 0);
    return left;
  }

  private dropAll() {
    this.queue = [];
  }

  // ---- Playback ----

  private pump() {
    const bus = audio.voiceBus();
    if (!bus) return;
    const now = bus.ctx.currentTime;
    this.playing = this.playing.filter((p) => p.end > now - 0.05);
    if (this.playing.length) this.lastTalk = this.t;
    // Drop what has gone stale (and the rest of an exchange whose line was missed).
    const stale = new Set<number>();
    this.queue = this.queue.filter((u) => {
      if (this.t - u.at <= u.ttl && !stale.has(u.group)) return true;
      if (u.group >= 0) stale.add(u.group);
      return false;
    });
    this.queue = this.queue.filter((u) => !stale.has(u.group));
    const u = this.queue[0];
    if (!u) return;
    if (!u.buffers) {
      this.prefetch();
      return;
    }
    if (u.cuts) {
      if (now < u.startAt! - 0.01) return;
      if (this.playing.includes(u.cuts)) {
        this.cut(u.cuts);
        this.playing = this.playing.filter((p) => p !== u.cuts);
      }
    } else {
      const busyUntil = this.playing.reduce((e, p) => Math.max(e, p.end), 0);
      // Exchange lines leave a natural beat between speakers; calls follow closely.
      const beat = u.group >= 0 ? 0.25 : 0.08;
      if (busyUntil - u.overlap + beat > now) return;
    }
    this.queue.shift();
    if (u.buffers.some((b) => !b)) return;
    const ctx = bus.ctx;
    const gain = ctx.createGain();
    gain.gain.value = GAIN[u.speaker];
    let node: AudioNode = gain;
    if (typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner();
      pan.pan.value = PAN[u.speaker];
      gain.connect(pan);
      node = pan;
    }
    node.connect(bus.input);
    let at = now + 0.02;
    const srcs: AudioBufferSourceNode[] = [];
    for (const b of u.buffers as AudioBuffer[]) {
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(gain);
      src.start(at);
      srcs.push(src);
      at += b.duration + 0.03;
    }
    this.playing.push({ u, gain, srcs, start: now + 0.02, end: at });
    this.transcript.push({ t: +this.t.toFixed(2), clock: +this.match.clock.toFixed(1), s: u.speaker, text: u.text, over: this.playing.length > 1 || !!u.cuts, dur: +(at - now).toFixed(2) });
    if (this.transcript.length > 400) this.transcript.shift();
    this.lastTalk = this.t;
    this.prefetch();
  }

  private cut(p: Playing) {
    const bus = audio.voiceBus();
    if (!bus) return;
    const now = bus.ctx.currentTime;
    try {
      p.gain.gain.cancelScheduledValues(now);
      p.gain.gain.setValueAtTime(p.gain.gain.value, now);
      p.gain.gain.linearRampToValueAtTime(0, now + 0.07);
      for (const s of p.srcs) s.stop(now + 0.08);
    } catch {
      /* already stopped */
    }
  }
}
