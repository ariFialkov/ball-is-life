/**
 * TOP PLAYS: the day's top three highlights, counted down the way a sports show does it. Each play
 * gets a number card, runs once at full speed from the broadcast side, then again slowed down from
 * a low camera round the ball, under a lower third with who did what, the score and the clock.
 *
 * With ?review in the address (and the server's key: ?review=KEY) it is the review screen instead:
 * every clip of a day, best first with the picker's scores, to watch, and to choose the top three
 * by hand (manual mode), go back to the picker's own, or remove one.
 */
import * as THREE from 'three';
import { App, h, type Screen } from '../../app/app.ts';
import { highlights, HighlightError, type Reel, type ReelClip, type Review } from '../../highlights/store.ts';
import { ClipStage, clipPlayable, clockText, playCaption, type ClipMeta } from '../../highlights/clip.ts';
import { TEAMS } from '../../data/teams.ts';
import { teamStyle, periodName } from '../../match/hud.ts';
import { teamLogoDataUrl } from '../../data/logos.ts';
import { audio } from '../../engine/audio.ts';
import { fx } from '../fx.ts';
import { menuScreen } from './menu.ts';

const WORDS = ['ONE', 'TWO', 'THREE'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const dayText = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1] ?? ''} ${Number(day.slice(8, 10))}`;
const teamOf = (m: ClipMeta, t: 0 | 1) => TEAMS.find((x) => x.id === m.teams[t])!;
const gameLine = (m: ClipMeta) => `${teamOf(m, 0).abbr} ${m.scores[0]} · ${teamOf(m, 1).abbr} ${m.scores[1]} · ${periodName(m.period)} ${clockText(m.clock)}`;

export function topPlaysScreen(app: App): Screen {
  app.takeScene();
  const reviewKey = new URLSearchParams(location.search).get('review');
  const el = h('div', { class: 'screen topplays' });
  const bug = h('div', { class: 'tp-bug' });
  const third = h('div', { class: 'tp-third hud-chyron' });
  const bumper = h('div', { class: 'tp-bumper' });
  const msg = h('div', { class: 'tp-msg' });
  const endCard = h('div', { class: 'tp-end' });
  const tag = h('div', { class: 'tp-tag' });
  const skip = h('button', { class: 'btn small', 'data-nav-default': '' }, 'NEXT PLAY ›');
  const back = h('button', { class: 'btn small ghost', 'data-nav-back': '' }, 'BACK');
  const foot = h('div', { class: 'tp-foot' }, skip, back);
  const panel = h('div', { class: 'tp-review' });
  const hud = h('div', { class: 'hud tp' }, bug, tag, third, bumper, msg, endCard);
  el.append(hud, foot, panel);
  back.onclick = () => app.show(menuScreen(app));

  type Phase = 'load' | 'bumper' | 'live' | 'slow' | 'end' | 'idle';
  let phase: Phase = 'load';
  let gone = false;
  let stage: ClipStage | null = null;
  /** The plays in the order shown: number three first. */
  let order: ReelClip[] = [];
  let at = 0;
  let t = 0;
  let wait = 0;
  let building = false;
  /** The review screen loops its clip. */
  let loop = false;
  const cam = app.camera;
  const look = new THREE.Vector3();
  const ball = new THREE.Vector3();
  let angle = 0;

  const say = (text: string) => {
    msg.textContent = text;
    msg.classList.toggle('show', !!text);
  };
  const setStage = (s: ClipStage | null) => {
    stage?.dispose();
    stage = s;
    if (s) app.renderer.scene.add(s.group);
  };
  const lowerThird = (c: { meta: ClipMeta; rank?: number } | null) => {
    third.classList.toggle('show', !!c);
    if (!c) return;
    const m = c.meta;
    const team = teamOf(m, m.players[m.who].t);
    third.innerHTML = `<div class="ch" style="${teamStyle(team)}"><div class="ch-team"><img src="${teamLogoDataUrl(team, 192)}" alt=""><i class="sb-tex"></i>${c.rank ? `<b>${c.rank}</b>` : ''}</div><div class="ch-txt"><div class="ch-title"></div><div class="ch-line"><span></span></div></div></div>`;
    (third.querySelector('.ch-title') as HTMLElement).textContent = playCaption(m);
    (third.querySelector('.ch-line span') as HTMLElement).textContent = gameLine(m);
  };

  /** Loads a clip and puts it on the floor. */
  const build = async (c: { id: string; day: string }): Promise<ClipStage> => {
    const bytes = await highlights.clip(c);
    // (A frame for the card to be drawn before the arena is built: that takes a moment.)
    await new Promise((r) => setTimeout(r, 60));
    return new ClipStage(bytes, app.mobile);
  };

  const startLive = () => {
    if (!stage) return;
    phase = 'live';
    t = 0;
    bumper.classList.remove('show');
    lowerThird(loop ? { meta: stage.meta } : order[at]);
    cam.mode = 'manual';
    cam.manualRate = 3;
    wide();
    cam.prime(cam.manualLook);
  };
  /** The broadcast side: high on the sideline, following the ball. */
  const wide = () => {
    stage!.ballAt(t, ball);
    look.lerp(ball, phase === 'live' && t > 0 ? 0.08 : 1);
    cam.manualPos.set(THREE.MathUtils.clamp(look.x * 0.72, -9.5, 9.5), 5.4, 14.6);
    cam.manualLook.set(look.x, Math.max(1.2, look.y * 0.6), look.z * 0.5);
  };
  const startSlow = () => {
    if (!stage) return;
    phase = 'slow';
    t = Math.max(0, stage.moment - 1.35);
    stage.ballAt(stage.moment, look);
    angle = Math.atan2(look.z || 0.01, -Math.sign(look.x || 1) * 3);
    cam.manualRate = 6;
    low(0);
    cam.prime(cam.manualLook);
    audio.ui('wipe');
  };
  /** Low and close, circling the play. */
  const low = (dt: number) => {
    stage!.ballAt(t, ball);
    look.lerp(ball, Math.min(1, dt * 2.5));
    angle += dt * 0.5;
    cam.manualPos.set(look.x + Math.cos(angle) * 5.6, 1.5 + Math.max(0, ball.y - 2) * 0.4, look.z + Math.sin(angle) * 5.6);
    cam.manualLook.set(look.x, THREE.MathUtils.clamp(look.y, 1.1, 3.2), look.z);
  };

  /** The number card for a play, while it is being put on the floor. */
  const showPlay = (i: number) => {
    at = i;
    const c = order[i];
    phase = 'bumper';
    wait = 1.9;
    building = true;
    lowerThird(null);
    endCard.classList.remove('show');
    foot.classList.remove('end');
    skip.textContent = i < order.length - 1 ? 'NEXT PLAY ›' : 'FINISH ›';
    const team = teamOf(c.meta, c.meta.players[c.meta.who].t);
    bumper.setAttribute('style', teamStyle(team));
    bumper.innerHTML = `<div class="tp-card"><img src="${teamLogoDataUrl(team, 256)}" alt=""><i class="sb-tex"></i><div class="tp-num">${c.rank}</div><div class="tp-txt"><div class="tp-of">NUMBER ${WORDS[c.rank - 1] ?? c.rank}</div><div class="tp-cap"></div><div class="tp-game"></div></div></div>`;
    (bumper.querySelector('.tp-cap') as HTMLElement).textContent = playCaption(c.meta);
    (bumper.querySelector('.tp-game') as HTMLElement).textContent = gameLine(c.meta);
    bumper.classList.remove('show');
    void bumper.offsetWidth;
    bumper.classList.add('show');
    audio.ui('wipe');
    build(c).then(
      (s) => {
        if (gone || order[at] !== c) return s.dispose();
        setStage(s);
        building = false;
      },
      () => {
        // A clip that cannot be played is passed over.
        if (gone || order[at] !== c) return;
        building = false;
        setStage(null);
      },
    );
  };
  const next = () => {
    if (at < order.length - 1) showPlay(at + 1);
    else showEnd();
  };
  const showEnd = () => {
    phase = 'end';
    lowerThird(null);
    bumper.classList.remove('show');
    endCard.innerHTML = `<div class="tp-end-head">TODAY'S TOP ${order.length}</div>`;
    for (const c of [...order].reverse()) {
      const team = teamOf(c.meta, c.meta.players[c.meta.who].t);
      const row = h('div', { class: 'tp-row', style: teamStyle(team) }, h('b', {}, String(c.rank)), h('div', {}, h('div', { class: 'tp-row-cap' }, playCaption(c.meta)), h('div', { class: 'tp-row-game' }, gameLine(c.meta))));
      endCard.append(row);
    }
    endCard.classList.add('show');
    foot.classList.add('end');
    skip.textContent = 'WATCH AGAIN';
    audio.ui('slide');
  };
  skip.onclick = () => {
    audio.ui('move');
    if (phase === 'end') showPlay(0);
    else if (phase === 'bumper' || phase === 'live' || phase === 'slow') next();
  };

  const showReel = (reel: Reel) => {
    const clips = reel.clips.filter((c) => clipPlayable(c.meta));
    bug.innerHTML = `<b>TOP 3</b><span>PLAYS OF THE DAY</span><i>${dayText(reel.day)}</i>`;
    tag.textContent = highlights.shared ? '' : 'YOUR OWN SUBMISSIONS · THIS DEVICE';
    if (!clips.length) {
      phase = 'idle';
      foot.classList.add('end');
      skip.style.display = 'none';
      say('No highlights yet today. Submit one from a replay during a game, then come back.');
      return;
    }
    say('');
    order = [...clips].sort((a, b) => b.rank - a.rank);
    showPlay(0);
  };

  // ---------------------------------------------------------------------------
  // The review screen

  let rev: Review | null = null;
  let picks: string[] = [];
  let chosen = '';
  const watch = (c: Review['clips'][number]) => {
    chosen = c.id;
    renderReview();
    phase = 'bumper';
    building = true;
    wait = 0;
    build(c).then(
      (s) => {
        if (gone || chosen !== c.id) return s.dispose();
        setStage(s);
        building = false;
      },
      (e) => {
        building = false;
        say(e instanceof Error ? e.message : 'That clip cannot be played.');
      },
    );
  };
  const renderReview = () => {
    if (!rev) return;
    const r = rev;
    panel.innerHTML = '';
    const days = h('div', { class: 'tp-days' });
    for (const d of r.days.slice(-7)) {
      const b = h('button', { class: `btn small${d === r.day ? ' primary' : ' ghost'}` }, dayText(d));
      b.onclick = () => loadReview(d);
      days.append(b);
    }
    const manual = !!r.picks?.length;
    panel.append(h('h3', {}, `REVIEW · ${dayText(r.day)}`), days, h('div', { class: 'tp-note' }, `${r.clips.length} clip${r.clips.length === 1 ? '' : 's'}. The top three are ${manual ? 'chosen by hand' : 'the picker\'s'}. Tick up to three, best first, and save.`));
    const list = h('div', { class: 'tp-list scroll-y' });
    for (const c of r.clips) {
      const n = picks.indexOf(c.id);
      const row = h('div', { class: `tp-item${c.id === chosen ? ' on' : ''}` });
      const play = h('button', { class: 'tp-item-main' }, h('b', {}, String(c.score)), h('span', {}, playCaption(c.meta)), h('i', {}, `${gameLine(c.meta)} · air ${c.features.air} · traffic ${c.features.traffic} · ${c.id}`));
      play.onclick = () => watch(c);
      const pick = h('button', { class: `btn small${n >= 0 ? ' primary' : ''}` }, n >= 0 ? `#${n + 1}` : 'PICK');
      pick.onclick = () => {
        picks = n >= 0 ? picks.filter((x) => x !== c.id) : picks.length < 3 ? [...picks, c.id] : picks;
        renderReview();
      };
      const del = h('button', { class: 'btn small ghost' }, 'REMOVE');
      del.onclick = () => {
        if (!confirm(`Remove this clip for good?\n${playCaption(c.meta)}`)) return;
        void highlights.remove(reviewKey ?? '', c).then(() => loadReview(r.day), (e) => say(e.message));
      };
      row.append(play, pick, del);
      list.append(row);
    }
    const save = h('button', { class: 'btn small primary' }, 'SAVE PICKS');
    save.onclick = () => void highlights.setPicks(reviewKey ?? '', r.day, picks).then(() => loadReview(r.day), (e) => say(e.message));
    const auto = h('button', { class: 'btn small' }, "USE THE PICKER'S");
    auto.onclick = () => void highlights.setPicks(reviewKey ?? '', r.day, null).then(() => loadReview(r.day), (e) => say(e.message));
    panel.append(list, h('div', { class: 'tp-actions' }, save, auto));
  };
  const loadReview = (day?: string) => {
    highlights.review(reviewKey ?? '', day).then(
      (r) => {
        if (gone) return;
        rev = r;
        picks = [...(r.picks ?? [])];
        say(r.clips.length ? '' : 'Nothing was submitted on this day.');
        renderReview();
        if (r.clips.length && !r.clips.some((c) => c.id === chosen)) watch(r.clips[0]);
      },
      (e) => say(e instanceof HighlightError ? e.message : 'The clips could not be loaded.'),
    );
  };

  // ---------------------------------------------------------------------------

  say('LOADING THE TOP PLAYS…');
  if (reviewKey !== null) {
    loop = true;
    el.classList.add('reviewing');
    skip.style.display = 'none';
    bug.innerHTML = '<b>REVIEW</b><span>EVERY CLIP OF THE DAY</span>';
    loadReview();
  } else
    highlights.reel().then(
      (r) => !gone && showReel(r),
      (e) => {
        phase = 'idle';
        skip.style.display = 'none';
        say(e instanceof HighlightError ? e.message : 'The top plays could not be loaded.');
      },
    );

  let ambientOff = false;
  return {
    el,
    update(dt, time) {
      // (No drifting sparks over the picture.)
      if (!ambientOff) {
        ambientOff = true;
        fx.setAmbient(false);
      }
      if (el.dataset.phase !== phase) el.dataset.phase = phase;
      stage?.update(time);
      if (phase === 'bumper') {
        wait -= dt;
        if (wait <= 0 && !building) {
          if (stage) startLive();
          else if (!loop) next();
        }
      } else if (phase === 'live' && stage) {
        t += dt * 0.92;
        stage.pose(t);
        wide();
        if (t >= stage.duration) {
          if (loop) startLive();
          else startSlow();
        }
      } else if (phase === 'slow' && stage) {
        t += dt * 0.42;
        stage.pose(t);
        low(dt);
        if (t >= Math.min(stage.duration, stage.moment + 0.8)) next();
      }
      if (stage) cam.update(dt, cam.manualLook, time);
    },
    destroy() {
      gone = true;
      setStage(null);
    },
  };
}
