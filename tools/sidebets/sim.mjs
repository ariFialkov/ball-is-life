/**
 * Mass test of the side bets' duel steering (src/match/duel.ts, src/match/match.ts).
 *
 * Plays whole bot games in a headless browser with no picture, opens duels the way the game offers
 * them, gives each a result, and checks that the court landed on it (and that the game's own result
 * still came out as scripted). Prints the duels that came out wrong, the count, and how long each
 * forced basket took.
 *
 * Usage (the dev server must be running: npx vite --port 5173):
 *   node tools/sidebets/sim.mjs <games> <ai|stall|late|mix> <quarter seconds> <seed>
 *     ai     the bots play the player's team
 *     stall  the controlled player holds the ball and runs (the adversarial case)
 *     late   the bots play until a bet is on, then the controlled player holds the ball
 *     mix    ai and stall, game about
 *   STRESS=1  even results whatever the price, on the pairs furthest apart
 *   UNSAFE=1  offers even when the game says no (the team that must win is well behind)
 *   ALL=1     print every game
 * Needs Playwright (set PLAYWRIGHT to its module path when it is not installed in the project).
 */
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const [games = 6, pilot = 'mix', q = 120, base = 1] = process.argv.slice(2); const stress = !!process.env.STRESS; const unsafe = !!process.env.UNSAFE;
const b = await chromium.launch(); const page = await (await b.newContext({ viewport: { width: 200, height: 120 } })).newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.addInitScript(() => { window.WebSocket = class { addEventListener() {} removeEventListener() {} send() {} close() {} }; });
await page.goto((process.env.URL ?? 'http://localhost:5173') + '/?noreel', { waitUntil: 'load' }); await page.waitForFunction(() => !!window.__app, null, { timeout: 120000 }); await page.waitForTimeout(1200);
const out = await page.evaluate(async ([games, pilot, q, base, stress, unsafe]) => {
  const { Match } = await import('/src/match/match.ts'); const { TEAMS } = await import('/src/data/teams.ts'); const { scriptForResult } = await import('/src/core/script.ts');
  const D = await import('/src/match/duel.ts'); const { Rng } = await import('/src/core/rng.ts');
  await (await import('/src/engine/models/playerModels.ts')).preloadPlayerModels(false);
  (await import('/src/engine/audio.ts')).audio.sfx.play = () => undefined;
  const app = window.__app; const R = app.renderer; R.stop(); const dt = 1 / 30; const lines = []; let bad = 0, n = 0, drives = 0; const tally = {}; const trips = { a: [], b: [] };
  for (let g = 0; g < games; g++) {
    const rng = new Rng(`sim:${base}:${g}`); app.show({ el: document.createElement('div') }); app.takeScene(); app.camera.mode = 'broadcast';
    const t0 = TEAMS[rng.int(0, TEAMS.length - 1)]; let t1 = t0; while (t1 === t0) t1 = TEAMS[rng.int(0, TEAMS.length - 1)];
    const win = rng.chance(0.5); const mode = pilot === 'mix' ? (g % 2 ? 'stall' : 'ai') : pilot; const late = mode === 'late';
    const m = new Match({ teams: [t0, t1], script: scriptForResult(win, Math.abs(t0.ovr - t1.ovr), `s${base}-${g}`), quarterLength: q, userControlled: true, homeIndex: 1, scene: R.scene, camera: app.camera, input: app.input, mobile: false, seed: `sim:${base}:${g}` });
    m.autopilot = late ? 'ai' : mode; let offerAt = 0, tookAt = -1, hit = false, lastPeriod = 0, driveSeen = false; const duels = [];
    for (let i = 0; i < 30 * 60 * 30 && !m.finished; i++) {
      m.update(dt); for (const e of m.takeEvents()) { if (e.type === 'tip' && /AUTOPILOT · GET/.test(e.text)) driveSeen = true; }
      if (m.period !== lastPeriod) { lastPeriod = m.period; offerAt = q * rng.float(0.55, 1.0); }
      const d = m.duel;
      // 'late': the bots play until a bet is on, then the controlled player holds the ball (unless the duel's own autopilot has it).
      if (late && !m.duelDrive && m.takeover === null) m.autopilot = d && !d.result && d.need ? 'stall' : 'ai';
      if (d && !d.result && d.need) { const hot = m.duelHot(); const who = d.need === 'a' ? d.a : d.b; if (hot && d.hotAt === undefined) { d.hotAt = m.time; d.hotPts = who.stats.pts; } if (d.hotAt !== undefined && who.stats.pts > d.hotPts) { trips[d.need].push(+(m.time - d.hotAt).toFixed(1)); d.hotAt = hot ? m.time : undefined; d.hotPts = who.stats.pts; } }
      if (d?.result && !d.logged) { d.logged = true; n++; const ok = d.result.won === hit; if (!ok) bad++; if (driveSeen) drives++; const key = `${mode}:${hit ? 'hit' : 'miss'}`; tally[key] = (tally[key] ?? 0) + 1;
        duels.push(`${ok ? 'ok ' : 'BAD'} Q${d.period} ${hit ? 'hit ' : 'miss'} ${d.start}->${d.result.a}-${d.result.b}${driveSeen ? ' drive' : ''}`); driveSeen = false; }
      if (m.period <= 3 && (!d || d.result) && (m.phase === 'live' || m.phase === 'inbound') && m.clock <= offerAt && !(d && d.period === m.period) && (m.sideBetOk || unsafe)) {
        // As the game offers: a pair whose standing has a price and time for either result.
        const as = m.athletes.filter((x) => x.team === 0 && x.onCourt), bs = m.athletes.filter((x) => x.team === 1 && x.onCourt); const pairs = [];
        for (const a of as) for (const bb of bs) { const lead = a.stats.pts - bb.stats.pts; if (D.duelChance(lead) !== null && D.duelFeasible(lead, m.clock)) pairs.push([a, bb]); }
        if (stress) pairs.sort((x, y) => Math.abs(y[0].stats.pts - y[1].stats.pts) - Math.abs(x[0].stats.pts - x[1].stats.pts) + rng.float(-1.5, 1.5)); if (pairs.length) { const [a, bb] = stress ? pairs[0] : pairs[rng.int(0, pairs.length - 1)]; m.openDuel(a, bb); m.duel.start = `${a.stats.pts}-${bb.stats.pts}@${m.clock.toFixed(0)}s`; tookAt = i + rng.int(3, 40); hit = rng.chance(stress ? 0.5 : D.duelChance(a.stats.pts - bb.stats.pts)); }
        else if (!D.duelFeasible(0, m.clock)) offerAt = -1;
      }
      if (d && !d.result && !d.need && i >= tookAt) m.setDuelNeed(hit);
    }
    const wrongGame = (m.margin > 0) !== win;
    lines.push(`game ${g} ${mode} ${t0.abbr}-${t1.abbr} ${m.scores} script ${win ? 'W' : 'L'}${wrongGame ? ' GAME RESULT WRONG' : ''}${m.takeover !== null ? ' takeover' : ''} | ${duels.join(' | ')}`); if (wrongGame) bad += 100;
    m.dispose();
  }
  const st = (x) => x.length ? `n ${x.length} median ${[...x].sort((p, q) => p - q)[x.length >> 1]} max ${Math.max(...x)} over26 ${x.filter((v) => v > 26).length} over36 ${x.filter((v) => v > 36).length}` : 'none'; return lines.join('\n') + `\nduels ${n}, wrong ${bad}, with autopilot ${drives}, ${JSON.stringify(tally)}\nforced basket seconds: A ${st(trips.a)} | B ${st(trips.b)} | all A ${trips.a.join(',')} | all B ${trips.b.join(',')}`;
}, [+games, pilot, +q, +base, stress, unsafe]);
console.log(out.split('\n').filter((l) => process.env.ALL || /BAD|WRONG|duels |forced/.test(l)).join('\n')); await b.close();
