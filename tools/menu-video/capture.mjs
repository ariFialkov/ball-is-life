/**
 * Records the main-menu tile loops and the contest stills from the game itself.
 *
 * Each scene is stepped at a fixed frame time and drawn frame by frame (so the result does not
 * depend on how fast this machine renders), then encoded with ffmpeg to public/menu/:
 *   <scene>.mp4  a short loop (H.264, no sound), the end cross-faded into the start
 *   <scene>.jpg  its poster
 *
 * Usage (the dev server must be running, started fresh so no file is served twice over: npx vite --port 5173):
 *   node tools/menu-video/capture.mjs [scene ...] [--still]
 * Scenes: quick career playoffs allstar three skills. --still writes one test frame per scene.
 * Needs Playwright (set PLAYWRIGHT to its module path when it is not installed in the project)
 * and ffmpeg.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'public/menu');
const tmp = path.join(root, 'tools/menu-video/.cache');
const args = process.argv.slice(2);
const still = args.includes('--still');
const want = args.filter((a) => !a.startsWith('--'));
const FPS = 30;
// Taller than wide: the tiles are, and the lower part of each sits under the tile's text, so
// every scene keeps its subject in the upper two thirds of the frame.
const W = 600;
const H = 720;
/** Loop length and the cross-fade back into the start, in frames. */
// (career: three dribbles of its clip, 3 x 1.30 s, so the dribble meets itself where the loop closes.)
const LEN = { quick: 132, career: 117, playoffs: 168, allstar: 102 };
const FADE = 12;

fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(tmp, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
/** A page with the game loaded and the scenes ready to play. */
const openPage = async () => {
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  // A seeded Math.random, so a scene plays out the same on every pass.
  await page.addInitScript(() => {
    // No live reload: a take must not restart when a source file is saved.
    window.WebSocket = class {
      addEventListener() {}
      removeEventListener() {}
      send() {}
      close() {}
    };
    let s = 0x2f6e2b1;
    window.__seed = (v) => (s = v >>> 0 || 1);
    /** Where the sequence has got to (read with no argument, put back with one). */
    window.__rng = (v) => (v === undefined ? s : (s = v));
    Math.random = () => {
      s ^= s << 13;
      s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5;
      s >>>= 0;
      return s / 4294967296;
    };
  });
  await page.exposeFunction('__save', (scene, i, url) => {
    const dir = path.join(tmp, scene);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
  });
  await page.exposeFunction('__log', (...a) => console.log(...a));
  await page.goto((process.env.URL ?? 'http://localhost:5173') + '/?noreel', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__app, null, { timeout: 120000 });
  await page.waitForTimeout(1500);

  // Everything below runs in the page.
  // The ready-made clips: the game's own (menu idles and dribbles) and the ones only these shots use.
  const CLIPS = {
    ...JSON.parse(fs.readFileSync(path.join(root, 'public/anim/clips.json'), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.join(root, 'tools/menu-video/clips.json'), 'utf8')),
  };

  await page.evaluate(async ({ FPS, CL, FADE_FRAMES }) => {
    const THREE = await import('/node_modules/.vite/deps/three.js').catch(() => import('three'));
    const { Match } = await import('/src/match/match.ts');
    const { TEAMS, teamById } = await import('/src/data/teams.ts');
    const { Arena } = await import('/src/engine/arena.ts');
    const { Character } = await import('/src/engine/character.ts');
    const { RIM_X, RIM_H, SPRINT_SPEED } = await import('/src/engine/constants.ts');
    // The players are modelled: have the models in memory before any scene builds one.
    await (await import('/src/engine/models/playerModels.ts')).preloadPlayerModels(false);
    // No sound: when one plays depends on the real clock, and each draws on Math.random, which the
    // players' movement shares, so with sound on no two games would go the same way.
    (await import('/src/engine/audio.ts')).audio.sfx.play = () => undefined;
    // So are the fans: their seats are empty until their pictures have arrived.
    await (await import('/src/engine/crowd.ts')).crowdReady(false);
    const { makeTrophy, makeTrophyStand, TROPHY_GRIP_Y, TROPHY_GRIP_R } = await import('/src/engine/props.ts');
    const { Ball } = await import('/src/engine/ball.ts');
    const { dunkContest } = await import('/src/contests/dunk.ts');
    const { threePointContest } = await import('/src/contests/three.ts');
    const { skillsChallenge } = await import('/src/contests/skills.ts');
    const app = window.__app;
    const R = app.renderer;
    R.stop();
    app.ui.style.display = 'none';
    const dt = 1 / FPS;
    const cam = R.camera;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const look = V(0, 1, 0);
    const shoot = (pos, at, fov = 36, ease = 1) => {
      look.lerp(at, ease);
      cam.position.copy(pos);
      cam.fov = fov;
      cam.updateProjectionMatrix();
      cam.lookAt(look);
    };
    // The renderer draws on Math.random when it first builds things (an id for every buffer and
    // texture), and the players' movement shares that sequence: so drawing a frame leaves the
    // sequence where it found it, and a game goes the same way drawn or not.
    const draw = () => {
      const at = window.__rng();
      R.renderer.render(R.scene, cam);
      window.__rng(at);
    };
    const grab = () => R.canvas.toDataURL('image/jpeg', 0.95);
    const empty = () => {
      app.show({ el: document.createElement('div') });
      app.takeScene();
    };

    /**
     * A clip from a real (bot) game. The game runs until `done` says the last `n` frames are the
     * clip. A frame takes most of a second to draw here and the play wanted can be minutes into the
     * game, so it is played twice, each time as the first game of a fresh page (see the end of
     * this file): once with no picture (`from` Infinity), which takes seconds and tells on which
     * frame the clip ends, then again drawn only from frame `from`, a little before the clip. Both
     * go the same way: the seeds are the same, there is no sound, and drawing leaves Math.random
     * alone. Should the drawn game go another way all the same, it is drawn on until its own clip
     * comes. `make()` returns the scene's `cam` (true when the camera jumped, which starts the clip
     * over) and `done`. Returns the frame the clip ended on.
     */
    const matchClip = async (name, base, make, n, from) => {
      const o = make();
      empty();
      window.__seed(base.rand);
      app.camera.mode = 'broadcast';
      const m = new Match({ teams: base.teams.map(teamById), script: null, quarterLength: 600, userControlled: false, homeIndex: 1, scene: R.scene, camera: app.camera, input: app.input, mobile: false, reel: true, seed: base.seed });
      base.setup?.(m);
      const scout = from === Infinity;
      const ring = [];
      // (Frames since the camera last jumped, drawn or not.)
      let have = 0;
      let poster = null;
      let i = 0;
      for (; i < FPS * 900 && poster === null; i++) {
        m.update(dt);
        const events = m.takeEvents();
        const cut = o.cam(m, i);
        have = cut ? 1 : Math.min(n, have + 1);
        if (i >= from) {
          if (cut) ring.length = 0;
          draw();
          ring.push(grab());
          if (ring.length > n) ring.shift();
        }
        poster = o.done(m, i, events, scout ? have === n : ring.length === n);
      }
      m.dispose();
      if (poster === null) throw new Error(`${name}: nothing found`);
      if (scout) return i;
      for (let k = 0; k < ring.length; k++) await window.__save(name, k, ring[k]);
      await window.__save(`${name}-poster`, 0, ring[Math.max(0, Math.min(n - 1, poster))]);
      return i;
    };

    /** QUICK GAME: a dunk in a game, from low on the sideline. */
    const quick = (n, emit, from = 0) => {
      const tail = Math.round(FPS * 1.6);
      return matchClip(
        'quick',
        {
          teams: ['rms', 'atl'],
          seed: 'menu-quick-3',
          rand: 77,
          // (The film wants a dunk soon: with a shot-blocker stepping into the lane on every drive the
          // bots dunk only a couple of times a game, so for this one recording nobody protects the rim.)
          setup: (m) => {
            m.rimProtector = () => null;
            m.rimGuard = () => null;
          },
        },
        () => {
          let side = 0;
          let after = -1;
          return {
            cam: (m) => {
              const b = m.ball.pos;
              const was = side;
              if (!side || Math.abs(b.x) > 2.5) side = Math.sign(b.x) || 1;
              const cut = side !== was;
              const h = m.holder;
              const at = (h ? V(h.pos.x, 0.5 + h.char.root.position.y * 0.7, h.pos.z) : V(b.x, Math.max(0.5, b.y - 0.8), b.z)).lerp(V(side * RIM_X, RIM_H - 1.7, 0), 0.5);
              shoot(V(side * (RIM_X - 5.5), 2.3, 7.4), at, 31, cut ? 1 : 0.16);
              return cut;
            },
            done: (m, i, events, full) => {
              for (const e of events) if (e.type === 'dunk' && e.text.startsWith('THROWS')) after = tail;
              if (after > 0 && --after === 0) {
                if (full) return n - tail - 3;
                after = -1;
              }
              return null;
            },
          };
        },
        n,
        from,
      );
    };

    /** A court with a few players on it, for the posed scene. */
    const stage = (team, defs, place) => {
      empty();
      const g = new THREE.Group();
      const arena = new Arena({ homeTeam: team, mobile: false });
      g.add(arena.group);
      const chars = defs.map((p, i) => {
        const c = new Character(p, team.kits.home, {});
        place(c, i);
        g.add(c.root);
        return c;
      });
      R.scene.add(g);
      return { arena, chars, done: () => (R.scene.remove(g), chars.forEach((c) => c.dispose()), arena.dispose()) };
    };

    const smooth = (a, b, x) => {
      const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return u * u * (3 - 2 * u);
    };

    /**
     * MY CAREER: one player alone in the arena, working on his handle: the upright dribble, the
     * camera drifting round him. Three dribbles of the clip are one loop of the film, so it closes
     * without a join (set LEN.career to match if the clip changes).
     */
    const career = async (n, emit) => {
      window.__seed(5);
      const team = teamById('atl');
      const s = stage(team, [team.roster[0]], (c) => {
        c.root.position.set(-3.2, 0, 0.4);
        c.root.rotation.y = 0.5;
      });
      const c = s.chars[0];
      const ball = new Ball();
      ball.addTo(R.scene);
      const at = V(0, 0, 0);
      c.playClip(CL.dribble2, 0);
      c.update(0, 0);
      // The picture is centred on his chest, not his feet (he leans out over the ball): a narrow tile shows only its middle.
      const mid = c.bones.chest.getWorldPosition(V(0, 0, 0));
      const loop = n - FADE_FRAMES;
      for (let i = 0; i < n; i++) {
        const u = (i % loop) / loop;
        c.update(dt, 0);
        if (c.clipBall(at)) ball.showAt(at.x, at.y, at.z, ball.mesh.rotation.x + (at.y - ball.mesh.position.y) * 2.5);
        s.arena.update(i * dt);
        const p = c.root.position;
        // Round him and back, low: one sway a loop.
        const a = 0.62 + Math.sin(u * Math.PI * 2) * 0.2;
        const d = 3.9 - Math.cos(u * Math.PI * 2) * 0.25;
        shoot(V(p.x + Math.sin(a) * d, 0.95 + Math.sin(u * Math.PI * 2) * 0.08, p.z + Math.cos(a) * d), V(mid.x, 0.7, mid.z), 36);
        draw();
        await emit(i, i === Math.round(n * 0.3));
      }
      ball.removeFrom(R.scene);
      s.done();
    };

    /**
     * PLAYOFFS: the trophy presentation. The captain takes the trophy off its stand and lifts it
     * over his head; the other four, behind him, clap until it goes up and then go wild.
     *
     * His clip (a Mixamo trophy lift) dips, then drives both hands up over the head. The trophy waits
     * exactly between his fists at the bottom of the dip, its handles' bars along the line between
     * them; his hands close round the bars as he goes down (gripBars: the fingers close, each bar runs
     * through the hollow of its fist), and from there the trophy goes where his fists go and they are
     * held on it, so it never slides in them.
     */
    const playoffs = async (n, emit) => {
      window.__seed(9);
      const team = teamById('cap');
      const five = team.roster.slice(0, 5);
      const hero = five.reduce((a, b) => (b.ratings.ovr > a.ratings.ovr ? b : a));
      const mates = five.filter((p) => p !== hero);
      // Where the four stand (x, z, facing) and what each does: clapping from `clap` seconds into the
      // clap (which ends with him sitting down again at about 4 s: the lift has to come before that), then, `late` seconds after the lift, a run of clips (name, from, for how long).
      const CAST = [
        { x: -1.62, z: -0.55, yaw: 0.36, clap: 1.0, late: 0.1, then: [['victory', 0.28, 1.5], ['victory', 0.1, 1.7], ['cheer', 0.4, 9]] },
        { x: -0.8, z: -1.25, yaw: 0.16, clap: 1.2, late: 0.3, then: [['cheer', 0, 9]] },
        { x: 0.8, z: -1.25, yaw: -0.16, clap: 1.1, late: 0.0, then: [['rally', 0.1, 1.7], ['cheer', 1.0, 9]] },
        { x: 1.62, z: -0.55, yaw: -0.36, clap: 1.05, late: 0.2, then: [['victory', 0.3, 1.5], ['rally', 0.0, 1.8], ['cheer', 0.2, 9]] },
      ];
      const HERO_Z = 0.55;
      const s = stage(team, [hero, ...mates], (c, i) => {
        if (i === 0) {
          c.root.position.set(0, 0, HERO_Z);
          return;
        }
        const m = CAST[i - 1];
        // (The clap is baked from a man getting up off a seat: standing, he is that far in front of where he began.)
        c.root.position.set(m.x - Math.sin(m.yaw) * 0.43 * c.h, 0, m.z - Math.cos(m.yaw) * 0.43 * c.h);
        c.root.rotation.y = m.yaw;
        c.playClip(CL.clap, m.clap);
      });
      const cap = s.chars[0];
      // Where his hands meet at the bottom of the dip: worked out on a stand-in, so his own clip starts clean.
      const GRAB = 0.38;
      const probe = new Character(hero, team.kits.home, {});
      probe.root.position.copy(cap.root.position);
      R.scene.add(probe.root);
      probe.playClip(CL.trophy, GRAB);
      probe.update(0, 0);
      const fl = probe.fistPoint('l', V(0, 0, 0)).clone();
      const fr = probe.fistPoint('r', V(0, 0, 0)).clone();
      const rest = fl.clone().add(fr).multiplyScalar(0.5);
      const restAxis = fr.clone().sub(fl).setY(0).normalize();
      R.scene.remove(probe.root);
      probe.dispose();
      const trophy = makeTrophy();
      const stand = makeTrophyStand(team, rest.y - TROPHY_GRIP_Y);
      stand.position.set(rest.x, 0, rest.z);
      R.scene.add(trophy, stand);
      cap.playClip(CL.trophy, 0);

      // Confetti: a light fall all through, and a burst from both sides when the trophy goes up.
      const N = 520;
      const cols = [team.colors.primary, team.colors.secondary, '#ffffff', team.colors.secondary].map((c) => new THREE.Color(c));
      const conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.05, 0.085), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), N);
      const bits = [];
      for (let k = 0; k < N; k++) {
        conf.setColorAt(k, cols[k % cols.length]);
        const burst = k >= 150;
        bits.push({ burst, p: V((Math.random() - 0.5) * 9, burst ? -5 : Math.random() * 6.5, -2.5 + Math.random() * 5.5), v: V(0, 0, 0), r: V(Math.random() * 6, Math.random() * 6, Math.random() * 6), w: V(3 + Math.random() * 6, 3 + Math.random() * 6, 2 + Math.random() * 5), live: !burst });
      }
      conf.frustumCulled = false;
      R.scene.add(conf);
      const M = new THREE.Object3D();
      const stepConfetti = (fire) => {
        bits.forEach((b, k) => {
          if (b.burst && fire) {
            const side = k % 2 ? 1 : -1;
            b.p.set(side * (3.4 + Math.random() * 0.6), 0.4 + Math.random() * 0.5, -0.6 + Math.random() * 1.2);
            b.v.set(-side * (1.5 + Math.random() * 3.5), 6.5 + Math.random() * 4.5, (Math.random() - 0.5) * 3);
            b.live = true;
          }
          if (b.live) {
            // Paper: it soon loses the speed it was fired with and flutters down.
            b.v.y -= 9.8 * dt;
            b.v.multiplyScalar(1 - 2.2 * dt);
            b.v.y = Math.max(b.v.y, -0.9 - (k % 7) * 0.07);
            b.p.addScaledVector(b.v, dt);
            b.p.x += Math.sin(b.r.x) * 0.3 * dt;
            b.r.addScaledVector(b.w, dt);
            if (b.p.y < 0.01 && !b.burst) b.p.y += 6.5;
          }
          M.position.copy(b.p);
          M.rotation.set(b.r.x, b.r.y, b.r.z);
          M.scale.setScalar(b.live && b.p.y > 0.01 ? 1 : 0);
          M.updateMatrix();
          conf.setMatrixAt(k, M.matrix);
        });
        conf.instanceMatrix.needsUpdate = true;
      };

      // His clip's clock: he stands a moment, takes it and lifts it at the clip's own speed, then holds it up, slowed.
      const T_GO = 1.9;
      const T_UP = T_GO + (0.9 - 0.12);
      const total = n * dt;
      const rate = (t) => (t < T_GO ? 0.12 / T_GO : t < T_UP ? 1 : (2.95 - 0.9) / (total - T_UP));
      const T_LIFT = T_GO + (0.62 - 0.12);
      const mid = V(0, 0, 0);
      const up = V(0, 1, 0);
      const axis = V(1, 0, 0);
      const lp = V(0, 0, 0);
      const gl = V(0, 0, 0);
      const gr = V(0, 0, 0);
      const fwd = V(0, 0, 1);
      const basis = new THREE.Matrix4();
      const state = CAST.map(() => ({ k: -1, until: 0 }));
      look.set(0, 1.22, 0.25);
      for (let i = 0; i < n; i++) {
        const t = i * dt;
        cap.update(dt * rate(t), 0);
        const tau = cap.clipTime;
        // The trophy: on its stand until his hands have closed on it, then between his fists, its
        // bars along the line between them, standing up.
        const held = tau >= GRAB;
        cap.fistPoint('l', lp);
        cap.fistPoint('r', mid);
        if (held) axis.subVectors(mid, lp).normalize();
        else axis.copy(restAxis);
        // (Up, a little further forward than the clip has his fists, so the trophy's foot is clear of his head.)
        const raise = smooth(0.5, 0.8, tau);
        const centre = held ? mid.clone().add(lp).multiplyScalar(0.5).add(fwd.set(0, 0.0, 0.1 * raise)) : rest.clone();
        // His fists on its bars, closing as they get there.
        cap.gripBars(gl.copy(centre).addScaledVector(axis, -TROPHY_GRIP_R), gr.copy(centre).addScaledVector(axis, TROPHY_GRIP_R), axis, smooth(0.16, GRAB, tau));
        // Held, it then goes exactly where his fists got to (at full stretch an arm can fall short of
        // where it was asked to go): the bars run through them whatever.
        if (held) {
          cap.fistPoint('l', lp);
          cap.fistPoint('r', mid);
          axis.subVectors(mid, lp).normalize();
          centre.copy(mid).add(lp).multiplyScalar(0.5);
        }
        up.set(0, 1, 0).addScaledVector(axis, -axis.y).normalize();
        trophy.quaternion.setFromRotationMatrix(basis.makeBasis(axis, up, fwd.crossVectors(axis, up)));
        trophy.position.copy(centre).addScaledVector(up, -TROPHY_GRIP_Y);

        s.chars.slice(1).forEach((c, k) => {
          const m = CAST[k];
          const st = state[k];
          if (t >= T_LIFT + m.late && st.k < m.then.length - 1 && t >= st.until) {
            st.k++;
            const [name, from, len] = m.then[st.k];
            c.playClip(CL[name], from);
            st.until = t + len;
          }
          c.update(dt, 0);
        });
        stepConfetti(i === Math.round((T_LIFT + 0.12) / dt));
        s.arena.update(t);
        // In front at head height, drifting across (the stands fill the picture behind them); it
        // comes in and looks up with the trophy as it rises.
        const u = i / n;
        const lift = smooth(T_LIFT - 0.15, T_LIFT + 0.9, t);
        const a = -0.22 + u * 0.44;
        const d = 5.2 - lift * 0.9 - u * 0.25;
        shoot(V(Math.sin(a) * d, 1.95 + lift * 0.1, HERO_Z + Math.cos(a) * d), V(0, 1.22 + lift * 0.42, 0.25), 42, 0.2);
        draw();
        await emit(i, i === Math.round((T_UP + 0.9) / dt));
      }
      R.scene.remove(trophy, stand, conf);
      conf.dispose();
      s.done();
    };

    const contestOpts = (seed) => {
      const team = teamById('svp');
      const bots = ['ncv', 'cap', 'pac'].map((id) => ({ def: teamById(id).roster[2], team: teamById(id) }));
      return { team, player: { ...team.roster[1] }, userName: team.roster[1].name, bots, place: 2, botsAbove: [true, false, false], strip: '', seed, onFinish: () => undefined };
    };
    const hideHud = () => document.querySelectorAll('.hud, .contest-hud, .touch-controls, .contest-picker').forEach((e) => (e.style.display = 'none'));

    /** ALL-STAR: a contest dunk by one of the field, from the baseline. */
    const allstar = async (n, emit) => {
      window.__seed(21);
      const screen = dunkContest(app, contestOpts('menu-dunk-2'));
      app.show(screen);
      const c = window.__contest;
      hideHud();
      // Straight to a bot's turn (the player normally goes first).
      c.scene.closePicker();
      if (c.turn) c.turn.char.root.visible = false;
      c.queue = [];
      c.turn = null;
      // A high score to beat, so the bot plans dunks it makes.
      c.r1.set(-1, 94);
      c.beginTurn(0);
      const ring = [];
      let after = -1;
      let rolling = false;
      look.set(c.rim.x - 4, 1.6, 0);
      for (let i = 0; i < FPS * 90; i++) {
        screen.update(dt, i * dt);
        c.scene.closePicker();
        hideHud();
        const t = c.turn;
        const ch = t?.char;
        const a = t?.attempt;
        if (!ch) break;
        const p = ch.root.position;
        const near = Math.min(0.45, Math.max(0, 1 - Math.hypot(c.rim.x - p.x, p.z) / 6) * 0.6);
        shoot(V(c.rim.x - 3.4, 0.75, 5.8), V(p.x, 0.6 + p.y * 0.75, p.z).lerp(V(c.rim.x, c.rim.y - 1.3, 0), near), 44, 0.35);
        // A take starts when he sets off and ends a little after the slam. (Nothing before the first one is drawn.)
        if (a && a.state === 'run' && a.t < dt * 1.5) {
          rolling = true;
          ring.length = 0;
          look.set(p.x, 0.6, p.z);
          continue;
        }
        if (!rolling) continue;
        draw();
        ring.push(grab());
        if (ring.length > n) ring.shift();
        if (after < 0 && a && a.made === true) after = Math.round(FPS * 1.3);
        if (after > 0 && --after === 0) {
          if (ring.length >= 90) break;
          after = -1;
        }
      }
      if (ring.length < 90) throw new Error(`allstar: only ${ring.length} frames`);
      for (let i = 0; i < ring.length; i++) await window.__save('allstar', i, ring[i]);
      await window.__save('allstar-poster', 0, ring[ring.length - Math.round(FPS * 1.3) - 8]);
      app.show({ el: document.createElement('div') });
    };

    /** Contest stills: the player at the start of each contest, seen from the basket side. */
    const contestStill = (make, name, wait) => async () => {
      window.__seed(3);
      const screen = make(app, contestOpts(`menu-${name}`));
      app.show(screen);
      const c = window.__contest;
      for (let i = 0, left = FPS * wait; i < FPS * 30 && left > 0; i++) {
        screen.update(dt, i * dt);
        document.querySelector('.contest-picker button')?.click();
        hideHud();
        if (c.scene.chars.length) left--;
      }
      const p = c.scene.chars[0].root.position;
      const to = V(RIM_X - p.x, 0, -p.z).normalize();
      look.set(p.x, 0.85, p.z);
      shoot(V(p.x + to.x * 3.4 - to.z * 1.6, 1.1, p.z + to.z * 3.4 + to.x * 1.6), look.clone(), 40);
      draw();
      await window.__save(`${name}-poster`, 0, grab());
      app.show({ el: document.createElement('div') });
    };

    window.__scenes = {
      quick,
      career,
      playoffs,
      allstar,
      three: contestStill(threePointContest, 'three', 1.2),
      skills: contestStill(skillsChallenge, 'skills', 1.2),
    };
    window.__run = async (name, n, still, from) => {
      const emit = async (i, poster) => {
        if (still && !poster) return;
        const url = grab();
        if (!still) await window.__save(name, i, url);
        if (poster) await window.__save(`${name}-poster`, 0, url);
      };
      return window.__scenes[name](n, emit, from);
    };
  }, { FPS, CL: CLIPS, FADE_FRAMES: FADE });
  return page;
};
const page = await openPage();

const scenes = want.length ? want : ['quick', 'career', 'playoffs', 'allstar', 'three', 'skills'];
for (const name of scenes) {
  const n = LEN[name] ? LEN[name] + FADE : 0;
  fs.rmSync(path.join(tmp, name), { recursive: true, force: true });
  const t0 = Date.now();
  if (name === 'quick') {
    // A game: found in one fresh page, drawn in another (see matchClip).
    const scout = await openPage();
    const end = await scout.evaluate(([name, n]) => window.__run(name, n, false, Infinity), [name, n]);
    await scout.close();
    console.log(`${name}: the clip ends on frame ${end} (found in ${Math.round((Date.now() - t0) / 1000)} s)`);
    const drawn = await openPage();
    const got = await drawn.evaluate(([name, n, still, from]) => window.__run(name, n, still, from), [name, n, still, Math.max(0, end - n - FPS * 3)]);
    await drawn.close();
    if (got !== end) console.log(`${name}: the drawn game went another way (its clip ended on frame ${got})`);
  } else await page.evaluate(([name, n, still]) => window.__run(name, n, still), [name, n, still]);
  const poster = path.join(tmp, `${name}-poster`, '0000.jpg');
  if (fs.existsSync(poster)) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', poster, '-q:v', '4', path.join(out, `${name}.jpg`)]);
  if (LEN[name] && !still) {
    const dir = path.join(tmp, name);
    const len = Math.min(LEN[name], fs.readdirSync(dir).length - FADE);
    // Frames FADE.. play first; the last FADE frames of the take fade into frames 0..FADE, so the loop closes.
    execFileSync('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-framerate', String(FPS), '-start_number', String(FADE), '-i', path.join(dir, '%04d.jpg'),
      '-framerate', String(FPS), '-start_number', '0', '-i', path.join(dir, '%04d.jpg'),
      '-filter_complex', `[0:v]trim=end_frame=${len},setpts=PTS-STARTPTS[a];[1:v]trim=end_frame=${FADE},setpts=PTS-STARTPTS[b];[a][b]xfade=transition=fade:duration=${FADE / FPS}:offset=${(len - FADE) / FPS},format=yuv420p[v]`,
      '-map', '[v]', '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'slow', '-crf', '25', '-movflags', '+faststart', '-an',
      path.join(out, `${name}.mp4`),
    ]);
  }
  console.log(name, 'done in', Math.round((Date.now() - t0) / 1000), 's');
}
await browser.close();
