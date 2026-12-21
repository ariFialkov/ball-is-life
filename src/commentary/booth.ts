/**
 * The broadcast booth: two commentators calling the game from recorded clips.
 *
 * Walt (play-by-play) follows the ball: who brings it up, where each pass goes, who is sizing up
 * his man or driving, the shot as it leaves the hands and what became of it. Juice (colour) jumps
 * in on the big plays the moment Walt's call ends, and riffs in dead time. Walt rarely answers him.
 *
 * They take turns: neither ever starts while the other is talking, and neither cuts the other
 * off. Each waits for the other to finish and leaves a short beat (TURN_GAP); a call that has gone
 * stale by then is let go rather than said over him. The only line that gives way is Walt's own
 * small talk, which he trails off when the play needs calling. Calls only use what has already happened on
 * the floor: a shot is called as it leaves the hands ("for three...") and its result only when it
 * lands, so the booth never gives away how a play will turn out.
 *
 * Clips come from public/commentary (see tools/commentary). If they are missing or fail to load,
 * the booth stays silent and the game is unaffected.
 */
import type { Athlete, Match, MatchEvent } from '../match/match.ts';
import { audio } from '../engine/audio.ts';
import { RIM_X, THREE_CORNER_Z, THREE_R } from '../engine/constants.ts';
import { EXCHANGES, INTERRUPTS, LINES, MAX_BY, MAX_PTS, MIN_PTS, type Exchange, type Speaker } from './lines.ts';
import { byKey, chunkKey, leadKey, nameKey, parseLine, ptsKey, textKey } from './parse.ts';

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

/** The beat between one man finishing and the other starting (s). */
const TURN_GAP = 0.12;

interface Utter {
  speaker: Speaker;
  keys: string[];
  text: string;
  /** 0 small talk, 1 following the ball, 2 shots and their results, 3 the big plays. */
  prio: number;
  /** Booth time it was queued and how long it stays worth starting. */
  at: number;
  ttl: number;
  /** Negative: leave this much more than the usual beat after the other voice finishes. (Never starts before it does: see TURN_GAP.) */
  overlap: number;
  /** Small talk, which gives way to the action. */
  chat?: boolean;
  /** Not before this line has started (a reaction to it, the next line of an exchange)... */
  after?: Utter;
  /** ...and this long into it. */
  afterDelay?: number;
  buffers?: (AudioBuffer | null)[];
  holdUntil?: number;
  started?: boolean;
  startedAt?: number;
  endAt?: number;
  dropped?: boolean;
  /** Trailed off before the end: whatever was to follow it is dropped. */
  cutShort?: boolean;
}

interface Opt {
  prio: number;
  ttl: number;
  overlap?: number;
  chat?: boolean;
  after?: Utter | null;
  afterDelay?: number;
  /** A second category said straight on after a line that ends on the name ("To Okafor. In the corner."). */
  then?: string | null;
}

interface Playing {
  u: Utter;
  gain: GainNode;
  srcs: AudioBufferSourceNode[];
  end: number;
  fading?: boolean;
}

const PAN: Record<Speaker, number> = { pbp: -0.12, hype: 0.14 };
const GAIN: Record<Speaker, number> = { pbp: 1, hype: 1.08 };
const MOVES: Record<string, string> = { cross: 'moveCross', legs: 'moveLegs', behind: 'moveBehind', spin: 'moveSpin', hesi: 'moveHesi' };

export class Booth {
  private idx: Index | null = null;
  private ready = false;
  private dead = false;
  private t = 0;
  private queue: Utter[] = [];
  private playing: Playing[] = [];
  /** When each voice last finishes (audio clock) and was last heard (booth time). */
  private lastEnd: Record<Speaker, number> = { pbp: 0, hype: 0 };
  private lastSpoke: Record<Speaker, number> = { pbp: -99, hype: -99 };
  private used = new Map<string, number>();
  /** The man Walt last named, and when: he is not named again in the very next breath. */
  private namedWho: unknown = null;
  private namedAt = -1e9;
  private lastTalk = -99;
  private lastChat = -99;
  private lastHype = -99;
  private lastScoreCheck = 0;
  /** Walt biting back at Juice: once a game at the very most. */
  private bites = 0;
  private clutchSaid = false;
  private wasFront = false;
  private lowClockSaid = false;
  private run: { team: 0 | 1; pts: number; said: boolean } | null = null;
  private streak = new Map<Athlete, number>();
  private lastLeader: 0 | 1 | -1 = -1;
  private wantIntro = false;
  private lastAnkles = -99;
  // Following the ball.
  private heldBy: Athlete | null = null;
  private holdSince = 0;
  private dwells = 0;
  private postSaid = false;
  private driveSaid = false;
  private driveFor = 0;
  private droveAt = -99;
  private lastPoss: 0 | 1 | -1 = -1;
  private possSince = 0;
  private lastMove = -99;
  private passNotes: number[] = [];
  private lastZone: string | null = null;
  private lastShotTeam: 0 | 1 | -1 = -1;
  private lastShot: { a: Athlete; dist: number; value: number; dunk: boolean; oop: boolean; contest: number; layup: boolean; clutch: boolean } | null = null;
  private shotCall: Utter | null = null;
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
    const bus = audio.voiceBus();
    if (bus) for (const p of this.playing) this.fade(p, 0.07, bus.ctx.currentTime);
    this.playing = [];
    this.queue = [];
  }

  destroy() {
    this.dead = true;
    this.silence();
  }

  /** Whether anybody is talking right now (the crowd makes room): 0 or 1. */
  get speaking(): number {
    const now = this.playing.length ? (audio.voiceBus()?.ctx.currentTime ?? 0) : 0;
    return this.playing.some((p) => p.end > now) ? 1 : 0;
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
      if (events.filter((e) => e.type !== 'call').length > 12) {
        this.silence();
        this.lastLeader = -1;
        this.run = null;
        this.streak.clear();
        events = [];
      }
      this.react(events);
      this.watch(dt);
    }
    this.pump();
  }

  // ---- What happened ----

  private react(events: MatchEvent[]) {
    const m = this.match;
    const assist = events.find((e) => e.type === 'assist')?.athlete;
    const blocked = events.some((e) => e.type === 'block');
    for (const e of events) {
      const a = e.athlete;
      const other = (1 - e.team) as 0 | 1;
      switch (e.type) {
        case 'call':
          if (e.kind === 'shot' && a && e.shot) this.shotUp(a, e.shot, e.team);
          else if (e.kind === 'catch' && a) this.caught(a, e.from, !!e.inbound);
          else if (e.kind === 'ankles' && a) {
            // The first one in a while is the kind of thing Juice cannot sit on.
            this.bigPlay('ankles', { P: a, D: e.victim, T: e.team }, this.t - this.lastAnkles > 30 ? 3 : 2, 'afterAnkles');
            this.lastAnkles = this.t;
          } else if (e.kind === 'stepback' && a && Math.random() < 0.75) this.line('pbp', 'stepback', { P: a }, { prio: 1, ttl: 0.6 });
          else if (e.kind === 'move' && a && e.move && MOVES[e.move] && this.t - this.lastMove > 4 && this.waltFree() && Math.random() < 0.4) {
            this.lastMove = this.t;
            this.line('pbp', MOVES[e.move], { P: a }, { prio: 1, ttl: 0.4 });
          } else if (e.kind === 'screen' && a && m.holder && m.holder.team === a.team && this.waltFree() && Math.random() < 0.45) this.line('pbp', 'screen', { P: a }, { prio: 1, ttl: 0.7 });
          else if (e.kind === 'pumpfake' && a && Math.random() < 0.4) {
            const u = this.line('pbp', 'pumpFake', { P: a }, { prio: 1, ttl: 1 });
            if (Math.random() < 0.35) this.line('hype', 'pumpFake', {}, { prio: 1, ttl: 2.6, overlap: 0.2, after: u });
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
          } else if (!blocked) this.missed();
          break;
        case 'block':
          this.bigPlay('block', { P: a, T: e.team }, 3, 'afterBlock');
          this.shotCall = null;
          break;
        case 'steal':
          this.bigPlay('steal', { P: a, T: e.team }, 2, null);
          this.breakStreaks(other);
          break;
        case 'rebound': {
          if (!a) break;
          const offensive = this.lastShotTeam === a.team;
          if (offensive && Math.random() < 0.75) {
            const u = this.line('pbp', 'offRebound', { P: a, T: a.team }, { prio: 1, ttl: 1.5 });
            if (Math.random() < 0.15) this.line('hype', 'offRebound', {}, { prio: 1, ttl: 3, overlap: 0.15, after: u });
          } else if (!offensive && Math.random() < 0.65) this.line('pbp', 'rebound', { P: a, T: a.team }, { prio: 1, ttl: 1.3 });
          this.lastShotTeam = -1;
          break;
        }
        case 'turnover': {
          const u = this.line('pbp', /VIOLATION/.test(e.text) ? 'violation' : 'turnover', {}, { prio: 1, ttl: 1.5 });
          if (Math.random() < 0.2) this.line('hype', 'turnover', {}, { prio: 1, ttl: 2.5, after: u });
          this.breakStreaks(e.team);
          break;
        }
        case 'shotclock': {
          const u = this.line('pbp', 'shotClockViolation', {}, { prio: 1, ttl: 1.5 });
          if (Math.random() < 0.3) this.line('hype', 'shotClockViolation', {}, { prio: 1, ttl: 2.5, after: u });
          break;
        }
        case 'oob':
          if (Math.random() < 0.5) this.line('pbp', 'oob', {}, { prio: 1, ttl: 1.2 });
          break;
        case 'foul': {
          const u = this.line('pbp', 'foul', { P: a }, { prio: 1, ttl: 1.5 });
          if (Math.random() < 0.2) this.line('hype', 'foul', {}, { prio: 1, ttl: 3, after: u });
          break;
        }
        case 'ft':
          this.line('pbp', 'ftSetup', { P: m.ft?.shooter }, { prio: 1, ttl: 3 });
          if (Math.random() < 0.35) this.deadChat(1.5);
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

  /** Where a player is on his team's offensive end. */
  private spot(a: Athlete) {
    const out = (this.match.attackDir(a.team) * RIM_X - a.pos.x) * this.match.attackDir(a.team);
    const side = Math.abs(a.pos.z);
    const d = Math.hypot(out, side);
    const three = d > THREE_R - 0.15 || side > THREE_CORNER_Z - 0.15;
    const zone = d < 3.4 ? 'wherePost' : three && side > 5.6 && out < 3 ? 'whereCorner' : three && side < 2.4 ? 'whereTop' : three ? 'whereWing' : out > 3.4 && out < 5.2 && side > 1.4 && side < 3.2 ? 'whereElbow' : null;
    return { d, three, zone };
  }

  private nearestDefender(a: Athlete): number {
    let best = 99;
    for (const o of this.match.onCourt((1 - a.team) as 0 | 1)) best = Math.min(best, Math.hypot(o.pos.x - a.pos.x, o.pos.z - a.pos.z));
    return best;
  }

  /** A pass arrives: "to Redmond", "kicks it out to Eaton, in the corner", or just the name. */
  private caught(a: Athlete, from: Athlete | undefined, inbound: boolean) {
    const m = this.match;
    this.hold(a);
    if (inbound || m.phase !== 'live' || !m.frontcourt) return;
    // Most passes get a note; when the ball is flying around, not every one of them.
    this.passNotes = this.passNotes.filter((t) => this.t - t < 5);
    const recent = this.passNotes.length;
    if (Math.random() > (recent >= 3 ? 0.6 : 0.88)) return;
    const at = this.spot(a);
    const r = Math.random();
    const cat = at.d < 3.4 ? 'passIn' : at.three && from && this.spot(from).d < 5 ? 'passOut' : recent >= 2 && r < 0.2 ? 'passWhole' : r < 0.52 ? 'passShort' : 'passLead';
    const open = at.three && this.nearestDefender(a) > 3.2;
    // Where he caught it, now and then (and not the same spot twice running).
    const where = !open && at.zone && at.zone !== this.lastZone && Math.random() < 0.3 ? at.zone : null;
    const o: Opt = { prio: 1, ttl: 0.7, then: where };
    // (A name with no recording: now and then, the ball movement instead.)
    const u = this.line('pbp', cat, { P: a }, o) ?? (Math.random() < 0.3 ? this.line('pbp', 'passWhole', {}, o) : null);
    if (u) this.passNotes.push(this.t);
    if (u && where && u.keys.length > 1) this.lastZone = where;
    if (u && open && Math.random() < 0.5) {
      const w = this.line('pbp', 'open', {}, { prio: 1, ttl: 1.2 });
      if (w && Math.random() < 0.25) this.line('hype', 'open', {}, { prio: 1, ttl: 2.5, overlap: 0.15, after: w });
    }
  }

  /** The ball is in new hands. */
  private hold(a: Athlete | null) {
    this.heldBy = a;
    this.holdSince = this.t;
    this.dwells = 0;
    this.postSaid = false;
    this.driveSaid = false;
    this.driveFor = 0;
  }

  private shotUp(a: Athlete, s: NonNullable<MatchEvent['shot']>, team: 0 | 1) {
    const m = this.match;
    const margin = m.scores[team] - m.scores[1 - team];
    const clutch = m.period >= 4 && m.clock < 24 && margin <= 0 && margin >= -s.value;
    this.lastShot = { a, dist: s.dist, value: s.value, dunk: s.dunk, oop: s.oop, contest: s.contest, layup: s.layup, clutch };
    this.lastShotTeam = team;
    this.shotCall = null;
    // Small talk stops for the shot; a call already under way is left alone.
    this.dropChat();
    if (this.playing.some((p) => p.u.prio >= 2 && p.end - audio.voiceBus()!.ctx.currentTime > 0.5)) return;
    const near = s.layup || s.dist < 3;
    const cat = s.dunk
      ? s.oop
        ? 'shotOop'
        : 'shotDunk'
      : clutch && Math.random() < 0.6
        ? 'shotClutch'
        : s.value === 3
          ? s.dist > 8.6
            ? 'shotDeep'
            : this.spot(a).zone === 'whereCorner' && Math.random() < 0.6
              ? 'shotCorner'
              : 'shotThree'
          : near
            ? this.t - this.droveAt < 2.5
              ? 'shotFinish'
              : 'shotDrive'
            : s.fade > 0.3 && Math.random() < 0.7
              ? 'shotFade'
              : 'shotMid';
    // Now and then Juice gets there first ("For threeee!"), and Walt is left to say what became of it.
    if (cat === 'shotThree' && this.juiceFree() && Math.random() < 0.15) {
      this.shotCall = this.line('hype', 'shotThree', {}, { prio: 2, ttl: 0.45 });
      if (this.shotCall) {
        this.lastHype = this.t;
        return;
      }
    }
    this.shotCall = this.line('pbp', cat, { P: a, A: s.oop ? (this.match.lastPasser ?? undefined) : undefined }, { prio: 2, ttl: 0.45 });
    if (s.value === 3 && s.dist > 8.6 && Math.random() < 0.3) this.line('hype', 'shotDeep', {}, { prio: 2, ttl: 0.8, overlap: 0.3, after: this.shotCall });
  }

  /** Whether the shot going up was called, and with the shooter's name. */
  private shotCalled(): { called: boolean; named: boolean; byWalt: boolean } {
    const u = this.shotCall;
    this.shotCall = null;
    const called = !!u?.started;
    return { called, named: called && (u!.text.includes('{P}') || this.t - this.droveAt < 3), byWalt: called && u!.speaker === 'pbp' };
  }

  /** Juice has nothing on his lips, nothing waiting, and has been quiet for a moment. */
  private juiceFree(): boolean {
    return this.t - this.lastSpoke.hype > 0.3 && this.t - this.lastHype > 5 && !this.queue.some((u) => u.speaker === 'hype');
  }

  private scored(e: MatchEvent, assist: Athlete | undefined) {
    const m = this.match;
    const a = e.athlete;
    const team = e.team;
    const s = this.lastShot && this.lastShot.a === a ? this.lastShot : null;
    this.lastShot = null;
    this.lastShotTeam = -1;
    const { named, byWalt } = this.shotCalled();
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
    // Nobody has said who shot it: the make is called in one sentence, name and all.
    const whole = !named && a && LINES[`${cat}Named`] && Math.random() < 0.8 ? `${cat}Named` : cat;
    // Walt called it going up and Juice cannot wait for him to say it went in: "Eaton! Hits it!"
    const beat = byWalt && ex === 2 && this.juiceFree() && Math.random() < 0.3 ? this.line('hype', 'makeCall', who, { prio: 2, ttl: 0.8, overlap: 0.2 }) : null;
    if (beat) {
      this.line('pbp', cat, who, { prio: 2, ttl: 3, overlap: 0.15, after: beat });
      this.lastHype = this.t;
      if (after && Math.random() < 0.3) this.chatSoon(after);
    } else this.bigPlay(whole, who, ex, after, cat);

    // One thing more, if there is room for it: what it did to the score, or who is having a night.
    const leader: 0 | 1 | -1 = margin > 0 ? team : margin < 0 ? ((1 - team) as 0 | 1) : -1;
    const o: Opt = { prio: 1, ttl: 3.5 };
    const pts = a?.stats.pts ?? 0;
    const n = a ? (this.streak.get(a) ?? 0) + 1 : 0;
    if (a) this.streak.set(a, n);
    this.breakStreaks((1 - team) as 0 | 1);
    if (this.run && this.run.team === team) this.run.pts += e.points ?? 2;
    else this.run = { team, pts: e.points ?? 2, said: false };
    const milestone = pts >= 10 && Math.floor(pts / 5) > Math.floor((pts - (e.points ?? 2)) / 5);
    const by = Math.abs(margin);
    let u: Utter | null = null;
    if (leader === -1 && Math.random() < 0.7) u = this.line('pbp', 'makeTie', {}, o);
    else if (leader === team && this.lastLeader !== team && this.lastLeader !== -1 && Math.random() < 0.7) u = this.line('pbp', 'makeLeadChange', { T: team }, o);
    else if (this.run.pts >= 8 && !this.run.said) {
      this.run.said = true;
      u = this.line('pbp', 'run', { T: team }, o);
      if (Math.random() < 0.4) this.line('hype', 'run', {}, { prio: 1, ttl: 6, overlap: 0.2, after: u });
    } else if (a && n >= 3 && n % 2 === 1) {
      u = this.line('pbp', 'heatingUp', { P: a, PTS: pts }, o);
      if (Math.random() < 0.6) this.line('hype', 'heatingUp', {}, { prio: 1, ttl: 5, overlap: 0.2, after: u });
    } else if (assist && ex < 3 && Math.random() < 0.45) {
      u = this.line('pbp', 'assist', { A: assist }, o);
      if (ex < 2 && Math.random() < 0.2) this.line('hype', 'assist', {}, { prio: 1, ttl: 4, overlap: 0.15, after: u });
    } else if (a && milestone && Math.random() < 0.5) u = this.line('pbp', 'pointsUpdate', { P: a, PTS: pts }, o);
    else if (leader === team && Math.random() < 0.3) u = this.line('pbp', 'scoreCheck', { W: team, BY: by }, o);
    else if (leader !== -1 && leader !== team && Math.random() < 0.3) u = this.line('pbp', 'trailBy', { T: team, BY: by }, o);
    if (u && /\{BY\}|tied|lead|front|on top|ball game|Knotted/.test(u.text)) this.lastScoreCheck = this.t;
    this.lastLeader = leader;
  }

  private missed() {
    const s = this.lastShot;
    this.lastShot = null;
    const { named } = this.shotCalled();
    if (s?.dunk) {
      this.bigPlay('missDunk', { P: s.a }, 3, null);
      return;
    }
    if (Math.random() < 0.9) {
      const o: Opt = { prio: 2, ttl: 1.2 };
      if (!(s && !named && Math.random() < 0.7 && this.line('pbp', 'missNamed', { P: s.a }, o))) this.line('pbp', 'miss', {}, o);
    }
    if (s && s.value === 3 && Math.random() < 0.1) this.chatSoon('afterMiss');
    if (s) this.streak.set(s.a, 0);
  }

  /**
   * A play worth calling: Walt calls it, and the bigger it is the more likely Juice is to jump in.
   * On the biggest plays he hollers right over the call, then has his say as Walt finishes.
   */
  private bigPlay(cat: string, who: Who, ex: number, after: Exchange['when'] | null, hypeCat = cat) {
    const hypeP = ex >= 3 ? 0.95 : ex === 2 ? 0.5 : 0.08;
    const hype = !!LINES[hypeCat]?.hype && Math.random() < hypeP && this.t - this.lastHype > (ex >= 3 ? 0 : 6);
    if (ex >= 3) this.dropChat();
    const big = ex >= 3;
    // Mid-sentence already? Then Juice's holler does not wait for the call.
    const now = audio.voiceBus()?.ctx.currentTime ?? 0;
    const midLine = this.playing.some((p) => p.u.speaker === 'pbp' && p.end - now > 0.2);
    const o: Opt = { prio: big ? 3 : 2, ttl: big ? 2.5 : 1.4 };
    const call = this.line('pbp', cat, who, o) ?? (cat !== hypeCat ? this.line('pbp', hypeCat, who, o) : null);
    void midLine;
    if (hype) {
      // Mostly about the play; now and then, whatever comes into his head. (On the biggest plays
      // he sometimes just hollers: a short one, straight after the call.)
      if (big && Math.random() < 0.35) {
        const yell = this.pickLine('hype', INTERRUPTS, {});
        if (yell) {
          this.enqueue('hype', yell, { prio: 3, ttl: 4, after: call });
          this.lastHype = this.t;
          if (after && Math.random() < 0.3) this.chatSoon(after);
          return;
        }
      }
      this.line('hype', ex >= 2 && Math.random() < 0.25 ? 'wild' : hypeCat, who, { prio: big ? 3 : 2, ttl: 4, overlap: big ? 0.25 : 0.12, after: call });
      this.lastHype = this.t;
    }
    if (after && Math.random() < 0.3) this.chatSoon(after);
  }

  private periodEnd(text: string) {
    const m = this.match;
    this.queue = [];
    const margin = m.scores[0] - m.scores[1];
    const W = margin > 0 ? 0 : margin < 0 ? 1 : undefined;
    const BY = Math.abs(margin);
    if (text === 'HALFTIME') {
      const u = this.line('pbp', W === undefined ? 'halftimeTied' : 'halftime', { W, BY }, { prio: 2, ttl: 4 });
      if (Math.random() < 0.6) this.line('hype', 'halftime', {}, { prio: 2, ttl: 6, overlap: 0.1, after: u });
      if (Math.random() < 0.7) this.chat('halftime', {}, 12);
    } else if (text === 'OVERTIME') {
      const u = this.line('pbp', 'overtime', {}, { prio: 2, ttl: 4 });
      this.line('hype', 'overtime', {}, { prio: 2, ttl: 6, overlap: 0.3, after: u });
    } else {
      const u = this.line('pbp', 'endQuarter', {}, { prio: 2, ttl: 4 });
      if (Math.random() < 0.5) this.line('hype', 'endQuarter', {}, { prio: 2, ttl: 6, overlap: 0.1, after: u });
      if (W !== undefined && Math.random() < 0.6) this.line('pbp', 'scoreCheck', { W, BY }, { prio: 1, ttl: 8 });
    }
  }

  private final() {
    const m = this.match;
    this.queue = [];
    const margin = m.scores[0] - m.scores[1];
    const W = margin > 0 ? 0 : 1;
    const u = this.line('pbp', 'final', { W }, { prio: 3, ttl: 4 });
    this.line('hype', 'final', {}, { prio: 3, ttl: 6, overlap: 0.3, after: u });
    if (Math.abs(margin) <= 3) this.line('pbp', 'finalClose', {}, { prio: 2, ttl: 8 });
    else if (Math.abs(margin) >= 15) this.line('pbp', 'finalBlowout', { W }, { prio: 2, ttl: 8 });
    if (Math.random() < 0.6) this.chat('final', {}, 14);
  }

  /** Walt has nothing on his lips and nothing waiting. */
  private waltFree(): boolean {
    return this.t - this.lastSpoke.pbp > 0.05 && !this.queue.some((u) => u.speaker === 'pbp');
  }

  /** Things to say that no event announces: the ball coming up, a man working on his defender, the clocks, dead time. */
  private watch(dt: number) {
    const m = this.match;
    const h = m.holder;
    const live = m.phase === 'live';
    if (m.possession !== this.lastPoss) {
      this.lastPoss = m.possession;
      this.possSince = this.t;
    }
    if (h !== this.heldBy) this.hold(h);
    const quiet = this.t - this.lastSpoke.pbp;
    const free = this.waltFree();
    const speed = h ? Math.hypot(h.vel.x, h.vel.z) : 0;

    // The ball crossing half court: walked up, or pushed.
    if (live && h && m.frontcourt && !this.wasFront && free && quiet > 1 && m.clock > 6) {
      const trail = m.scores[1 - h.team] - m.scores[h.team];
      if (this.t - this.possSince < 5 && speed > 4.2 && Math.random() < 0.7) this.line('pbp', 'pushBreak', { P: h, T: h.team }, { prio: 1, ttl: 1 });
      else if (Math.random() < 0.65) {
        if (trail >= 3 && Math.random() < 0.3) this.line('pbp', 'bringUpTrailing', { P: h, T: h.team, BY: trail }, { prio: 1, ttl: 1.5 });
        else this.line('pbp', 'bringUp', { P: h, T: h.team }, { prio: 1, ttl: 1.5 });
      }
    }
    this.wasFront = live && !!h && m.frontcourt;

    // A man with the ball in the half court: driving, posting up, or looking it over.
    if (live && h && m.frontcourt && h.action.type === 'none') {
      const at = this.spot(h);
      const held = this.t - this.holdSince;
      const dir = m.attackDir(h.team);
      const toRim = at.d > 0.1 ? ((dir * RIM_X - h.pos.x) * h.vel.x + -h.pos.z * h.vel.z) / at.d : 0;
      this.driveFor = toRim > 3.3 && at.d < 7.6 && at.d > 2 ? this.driveFor + dt : 0;
      if (!this.driveSaid && this.driveFor > 0.22) {
        this.driveSaid = true;
        if (Math.random() < 0.85 && this.line('pbp', 'drive', { P: h }, { prio: 1, ttl: 0.5 })) this.droveAt = this.t;
      } else if (!this.postSaid && at.d < 4.3 && speed < 2 && held > 1.2) {
        this.postSaid = true;
        if (free && Math.random() < 0.6) this.line('pbp', 'post', { P: h }, { prio: 1, ttl: 0.8 });
      } else if (free && quiet > 1.4 && held > 2.6 + this.dwells * 4.5 && this.dwells < 2 && m.shotClock > 6 && m.clock > 6) {
        this.dwells++;
        if (Math.random() < 0.8) this.line('pbp', 'dwell', { P: h }, { prio: 1, ttl: 1 });
      }
    }

    // Shot clock running down.
    if (live && h && m.shotClock < 5 && m.shotClock > 3.5 && !this.lowClockSaid && m.clock > 6) {
      this.lowClockSaid = true;
      const u = Math.random() < 0.6 ? this.line('pbp', 'shotClockLow', {}, { prio: 1, ttl: 1 }) : null;
      if (Math.random() < 0.15) this.line('hype', 'shotClockLow', {}, { prio: 1, ttl: 2.5, overlap: 0.2, after: u });
    }
    if (m.shotClock > 6) this.lowClockSaid = false;
    // Crunch time, once.
    const margin = Math.abs(m.scores[0] - m.scores[1]);
    if (!this.clutchSaid && m.period >= 4 && m.clock < 60 && m.clock > 5 && margin <= 5 && !m.finished && m.phase !== 'end') {
      this.clutchSaid = true;
      const u = this.line('pbp', 'clutch', {}, { prio: 1, ttl: 6 });
      if (Math.random() < 0.6) this.line('hype', 'clutch', {}, { prio: 1, ttl: 8, overlap: 0.2, after: u });
    }
    // Dead time: the score, or the two of them passing the time.
    const dead = m.phase === 'inbound' || m.phase === 'dead' || m.phase === 'freethrow';
    const idle = !this.playing.length && !this.queue.length;
    if (dead && idle && this.t - this.lastTalk > 2.5) {
      if (this.t - this.lastChat > 30 && Math.random() < 0.02) this.deadChat(4);
      else if (this.t - this.lastScoreCheck > 45 && Math.random() < 0.02) {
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
    this.chat(when, {}, 3.5);
  }

  private chat(when: Exchange['when'], who: Who, ttl: number) {
    // Now and then (once a game at most) Juice gets a rise out of Walt.
    const bite = when !== 'intro' && this.bites < 1 && Math.random() < 0.1;
    const all = EXCHANGES.filter((x) => x.when === when);
    let options = all.filter((x) => (bite ? x.rare || x.tail : !x.rare));
    if (!options.length) options = all.filter((x) => !x.rare);
    const fresh = options.filter((x) => !this.used.has(x.lines[0][1]));
    const pool = fresh.length ? fresh : options;
    if (!pool.length) return;
    // Least recently used first among the stale ones.
    const ex = fresh.length ? pool[Math.floor(Math.random() * pool.length)] : pool.reduce((a, b) => ((this.used.get(a.lines[0][1]) ?? 0) <= (this.used.get(b.lines[0][1]) ?? 0) ? a : b));
    const bitten = bite && (ex.rare || !!ex.tail);
    const lines = bitten ? [...ex.lines, ...(ex.tail ?? [])] : ex.lines;
    const resolved = lines.map(([s, l]) => [s, this.resolve(s, l, who)] as const);
    if (resolved.some(([, k]) => !k)) return;
    if (bitten) this.bites++;
    let prev: Utter | null = null;
    resolved.forEach(([s, keys], i) => {
      // A beat between the two of them, as in conversation.
      prev = this.enqueue(s, { text: lines[i][1], keys: keys! }, { prio: 0, ttl: ttl + i * 6, overlap: -0.22, chat: true, after: prev });
    });
    this.used.set(ex.lines[0][1], this.t);
    this.lastChat = this.t;
  }

  private line(s: Speaker, cat: string, who: Who, o: Opt): Utter | null {
    const lines = LINES[cat]?.[s];
    if (!lines) return null;
    let pick = this.pickLine(s, lines, who);
    if (!pick) return null;
    if (o.then && /\{P\}\.$/.test(pick.text)) {
      const more = this.pickLine(s, LINES[o.then]?.[s] ?? [], who);
      if (more) pick = { text: `${pick.text} ${more.text}`, keys: [...pick.keys, ...more.keys] };
    }
    return this.enqueue(s, pick, o);
  }

  /** A random line that can be said with these names, avoiding the ones said lately. */
  private pickLine(s: Speaker, lines: string[], who: Who): { text: string; keys: string[] } | null {
    const ok: { text: string; keys: string[]; last: number }[] = [];
    for (const text of lines) {
      const keys = this.resolve(s, text, who);
      if (keys) ok.push({ text, keys, last: this.used.get(text) ?? -1e9 });
    }
    if (!ok.length) return null;
    // "Okafor. Okafor, puts it on the floor." reads like a stutter: just named, he is "he" for a moment.
    const again = s === 'pbp' && !!who.P && this.namedWho === who.P && this.t - this.namedAt < 2.5;
    const free = again ? ok.filter((o) => !o.text.includes('{P}')) : [];
    const from = free.length ? free : ok;
    from.sort((a, b) => a.last - b.last);
    // Only from the least recently used half.
    const pool = from.slice(0, Math.max(1, Math.ceil(from.length / 2)));
    const pick = pool[Math.floor(Math.random() * pool.length)];
    this.used.set(pick.text, this.t);
    if (s === 'pbp' && who.P && pick.text.includes('{P}')) {
      this.namedWho = who.P;
      this.namedAt = this.t;
    }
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
      if ('text' in p) k = p.lead ? leadKey(s, p.text, p.lead) : textKey(s, p.text);
      else if ('chunk' in p) {
        const t = p.tok === 'AR' ? this.match.opts.homeIndex : who[p.tok];
        k = t === undefined ? null : chunkKey(s, p.chunk, teams[t].id);
      } else if ('name' in p) {
        const a = who[p.name];
        k = a ? nameKey(s, a.def.last, p.v) : null;
      } else if (p.num === 'BY') k = who.BY && who.BY >= 1 && who.BY <= MAX_BY ? byKey(s, who.BY) : null;
      else k = who.PTS && who.PTS >= MIN_PTS && who.PTS <= MAX_PTS ? ptsKey(s, who.PTS) : null;
      if (!k || !idx.clips[k]) return null;
      keys.push(k);
    }
    return keys;
  }

  private enqueue(s: Speaker, pick: { text: string; keys: string[] }, o: Opt): Utter {
    const u: Utter = { speaker: s, keys: pick.keys, text: pick.text, prio: o.prio, at: this.t, ttl: o.ttl, overlap: o.overlap ?? 0, chat: o.chat, after: o.after ?? undefined, afterDelay: o.afterDelay };
    // Higher priority goes first; same priority keeps its order.
    let i = this.queue.findIndex((q) => q.prio < u.prio);
    if (i < 0) i = this.queue.length;
    this.queue.splice(i, 0, u);
    this.prefetch();
    return u;
  }

  private prefetch() {
    const idx = this.idx;
    if (!idx) return;
    for (const u of this.queue.slice(0, 5)) {
      if (u.buffers) continue;
      const ps = u.keys.map((k) => decodeClip(idx, k));
      void Promise.all(ps).then((b) => (u.buffers = b));
    }
  }

  /** Small talk gives way to the action: what was still to come is dropped (a line being said trails off when the call starts). */
  private dropChat() {
    this.queue = this.queue.filter((q) => !q.chat && q.prio > 0);
  }

  // ---- Playback ----

  private pump() {
    const bus = audio.voiceBus();
    if (!bus) return;
    const now = bus.ctx.currentTime;
    this.playing = this.playing.filter((p) => p.end > now - 0.02);
    for (const p of this.playing) this.lastSpoke[p.u.speaker] = this.t;
    if (this.playing.length) this.lastTalk = this.t;
    // Drop what has gone stale, and what was to follow a line that never came or was cut short.
    for (const u of this.queue) {
      if (this.t - u.at > u.ttl || (u.after && (u.after.dropped || u.after.cutShort))) u.dropped = true;
      // A reply that could not come straight back is no longer a reply.
      else if (u.chat && u.after?.endAt !== undefined && now > u.after.endAt + 1.6) u.dropped = true;
    }
    this.queue = this.queue.filter((u) => !u.dropped);
    // The first line that can start does (each voice keeps its own order); when both men have one
    // ready, the more important goes first (the call before the colour).
    const blocked = new Set<Speaker>();
    const order = [...this.queue].sort((x, y) => y.prio - x.prio);
    for (const u of order) {
      if (blocked.has(u.speaker)) continue;
      if (!u.buffers) this.prefetch();
      if (!u.buffers || !this.canStart(u, now)) {
        blocked.add(u.speaker);
        continue;
      }
      this.queue = this.queue.filter((q) => q !== u);
      this.start(u, bus, now);
      break;
    }
  }

  private canStart(u: Utter, now: number): boolean {
    if (u.after) {
      if (!u.after.started) return false;
      if (u.afterDelay && now < u.after.startedAt! + u.afterDelay) return false;
    }
    if (u.holdUntil && now < u.holdUntil) return false;
    const own = this.playing.find((p) => p.u.speaker === u.speaker);
    if (own && own.end - now > 0.03) {
      // His own small talk, with the play happening: he trails off, takes a breath, and makes the call.
      if (own.u.chat && u.prio >= 2 && own.end - now > 1.1 && !own.fading) {
        this.fade(own, 0.22, now);
        u.holdUntil = now + 0.34;
      }
      return false;
    }
    // A breath between his own lines.
    if (now < this.lastEnd[u.speaker] + (u.chat ? 0.2 : 0.09)) return false;
    // Never over the other man: he finishes, a beat, then this one starts.
    const o: Speaker = u.speaker === 'pbp' ? 'hype' : 'pbp';
    if (this.playing.some((p) => p.u.speaker === o && p.end > now)) return false;
    return now >= this.lastEnd[o] + TURN_GAP + Math.max(0, -u.overlap);
  }

  private start(u: Utter, bus: NonNullable<ReturnType<typeof audio.voiceBus>>, now: number) {
    u.started = true;
    u.startedAt = now + 0.02;
    if (u.buffers!.some((b) => !b)) {
      u.dropped = true;
      return;
    }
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
    let end = at;
    const srcs: AudioBufferSourceNode[] = [];
    (u.buffers as AudioBuffer[]).forEach((b, i) => {
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(gain);
      src.start(at);
      srcs.push(src);
      end = at + b.duration;
      // How closely the next piece follows: a lead-in runs straight into its name, a name carrying
      // on ("Okafor, brings it up") barely pauses, a name said as a statement is its own beat.
      const k = u.keys[i];
      at = end + (k.includes('|lead|') ? 0 : k.includes('|name|') ? (k.endsWith('|c') ? 0.02 : k.endsWith('|n') || k.endsWith('|x') ? 0.1 : 0.06) : 0.04);
    });
    const over = this.playing.some((p) => p.u.speaker !== u.speaker && p.end > now + 0.02);
    this.playing.push({ u, gain, srcs, end });
    u.endAt = end;
    this.lastEnd[u.speaker] = end;
    this.lastSpoke[u.speaker] = this.t;
    this.transcript.push({ t: +this.t.toFixed(2), clock: +this.match.clock.toFixed(1), s: u.speaker, text: u.text, over, dur: +(end - now).toFixed(2) });
    if (this.transcript.length > 600) this.transcript.shift();
    this.lastTalk = this.t;
    this.prefetch();
  }

  /** Trail a line off (rather than chop it) and drop whatever was to follow it. */
  private fade(p: Playing, dur: number, now: number) {
    p.fading = true;
    p.u.cutShort = true;
    try {
      p.gain.gain.cancelScheduledValues(now);
      p.gain.gain.setValueAtTime(p.gain.gain.value, now);
      p.gain.gain.linearRampToValueAtTime(0, now + dur);
      for (const s of p.srcs) s.stop(now + dur + 0.02);
    } catch {
      /* already stopped */
    }
    p.end = Math.min(p.end, now + dur);
    this.lastEnd[p.u.speaker] = Math.min(this.lastEnd[p.u.speaker], p.end);
  }
}
