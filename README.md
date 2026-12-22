# Ball Is Life 27

A 3D basketball betting game in the style of the modern NBA 2K menus and gameplay, built as an installable PWA that runs on desktop and mobile. Every game is a bet on the [Rollerz](https://rollerz.dev) platform: each one is a single **Pick One** round that the platform decides and pays, and the game plays that result out on the court, with the bots steered to land on it.

**Play it:** https://arifialkov.github.io/ball-is-life/ (auto-deployed from `main` by `.github/workflows/deploy-pages.yml`)

## Presentation

Ball Is Life 27 is dressed like a sports network broadcast. The 27 nods to the yearly-release
series and to rosters that keep getting updated.

- **Menus**: red against blue on near-black, heavy italic type on hard-edged slanted slabs, and a
  team's own colours wherever a screen is about that team (its accents, its glow, the sparks
  drifting up the screen). Every screen is fitted to the viewport: a header, a body and an action
  bar, so nothing scrolls on desktop or on phones in either orientation.
  - **Main menu**: four big picture tiles (Quick Game, MyCareer, Playoffs, All-Star) over the
    highlight reel, which plays behind a red and blue filter. The tile under the pointer or the
    controller's focus opens up and plays its loop; the others close and hold still. Left alone,
    the menu shows the modes off in turn. The loops are recorded from the game itself (see
    `tools/menu-video`).
  - **Matchup** (Quick Game): both teams on one screen, yours on the left (away) and the opponent
    on the right (at home), each with its captain (its best starter) standing in 3D in the
    foreground, lit in his team's colour. Each side has its own picker: the arrows, a swipe across
    that side, the row of crests, the keyboard (left and right change the team, up and down switch
    side) or a controller (LB / RB for your team, LT / RT for the opponent). The two starting fives
    are compared position by position in the middle, with how the teams play and what a win pays,
    all of which follow the teams as you flip through them. The stake is the next step, on the same
    screen. **Playoffs** picks its one team the same way.
  - **Player pick** (All-Star): the same screen with a player on each side: yours in the
    foreground on the left, the three he has to beat standing together on the right. The picker
    goes through every team's best at that contest, the middle compares you with the best of the
    field and shows what the title pays, and the stake is on the same screen.
  - **The rookie** (MyCareer): he stands in the foreground while you name him, and his archetype
    is a carousel like the teams.
  - On these two screens the menus' own focus is in use (there are fields and stake buttons to
    reach): with the picker in focus, left and right turn it, and up and down leave it.
  - **The draw** (Playoffs) and **draft night** (MyCareer) are shows: see the modes below.
  - A red, white and blue wipe crosses the screen between menus. People who ask their system for
    less motion get no wipe, no sparks and no auto-play.
- **In game**, the overlays have a look of their own, apart from the menus (`src/ui/broadcast.css`,
  `src/match/hud.ts`): upright block lettering (Russo One) with a glow, plates with a corner cut, and
  each team's colour with its logo let into it: bigger than the plate, so the plate's edges crop it,
  and blended so it keeps its light and dark while the panel keeps the colour, under a fine print of dots.
  - **The score bug**: the two teams' panels lean away from a dark clock plate between them (period,
    game clock, shot clock in amber lamps; the game clock runs red in a period's last ten seconds and
    the shot clock flashes under five). Each panel has the team's name, its fouls this period and its
    score on a dark plate. The side with the ball is lit, with a light run along the foot of its panel;
    a gold BONUS tab drops from under a team that is shooting two on every foul. The bet hangs on a
    tab underneath.
  - **A basket moves it**: the new score rolls up into place, a light sweeps the panel, and the team's
    name rolls away for a moment for "+2" (a three is gold).
  - lower thirds with the scorer's number over his team's logo and his line in cells, scoring runs
    ("CAP ON A 9-0 RUN"), steals and blocks;
  - calls on a plate that opens from a bar of the team's colour;
  - period, halftime and final boards in the bug's own style, with a team stat comparison at the half
    (the better number of each pair is the bright one);
  - a pre-game open: a cinematic orbit of the arena under a TONIGHT matchup card;
  - the All-Star contests wear the same lettering and plates.
- **Instant replays**: made dunks, threes and blocks are replayed in the next dead ball, slowed
  down, with an orbiting low camera and a letterbox. The best one comes back as the
  **play of the game** before the final. Any button skips the open or a replay. Replays are drawn
  from a rolling recording of the scene; the match is paused while one plays, so they never touch
  the game.
- **Commentary**: a two-man booth calls every game (Settings → Commentary turns it off).
  - **Walt Hammond** (play-by-play) is the old-timer: a deep, older voice with decades on the
    call, all fundamentals, an old announcer's turns of phrase ("Katie, bar the door!"), the one
    with the substance. He is into the game from the tip and rises with the big moments, and
    saves the dry delivery for the small talk. He follows the ball in whole sentences: who brings
    it up ("Okafor, walks it up the floor."), where each pass goes ("Swings it to Redmond." "To
    Eaton, in the corner." or just the name), a man sizing up his defender, a screen, a drive, a
    step-back that makes room, the shot as it leaves the hands, the result, who pulled down the
    rebound, and what it did to the score.
  - **Tre "Juice" Jarvis** (colour) is the loudmouth beside him, with a voice like a gravel road:
    he knows almost nothing about basketball and hollers the moment something happens, crude and
    full of innuendo ("Thunders it down!" "He just balls on faced him!" "That rim is going to
    need a cigarette!"), or whatever comes into his head ("I spilled my beer, and I do not even
    care!"). On the big plays (dunks, alley-oops, deep threes, blocks, broken ankles, clutch
    shots) he hollers the moment Walt's call ends, or has his say about it. Now and then he
    beats Walt to it: "For threeee!" as a shot goes up, or the shooter's name and "Hits it!"
    before Walt can say it went in.
  - They take turns and never talk over each other: each waits for the other to finish and leaves
    a short beat, and neither cuts the other off. When both have something ready, the call of the
    play goes first; a line that has gone stale by the time it could be said is let go. The only
    line that gives way is Walt's own small talk, which he trails off when the play needs calling.
  - In dead time Walt talks basketball and Juice runs with it. Walt does not answer him back,
    except to sign off an opener ("I am fired up, Walt!" "As am I, Juice.") and on the odd night
    Juice gets a rise out of him (once a game at the very most).
  - Calls only use what has already happened on the floor: a shot is called on the release and its
    result when it lands, so the booth never gives away how a play turns out.
  - Every line is a recorded clip. A player's name is recorded five ways by Walt (said on its own,
    shouted, carrying on into a sentence, "to Okafor", "by Okafor") and shouted by Juice, and
    joined to the phrase around it; team names are recorded inside whole phrases, once per team;
    margins ("by six") and points totals are their own clips. The script is
    `src/commentary/lines.ts` (its header explains how to write a line); the booth logic (what
    gets called, who speaks, overlaps, no repeats) is `src/commentary/booth.ts`.
  - The voices are made with [Chatterbox](https://github.com/resemble-ai/chatterbox) (open
    weights, MIT licence, runs locally). It takes an emotion setting per line, which is what lets
    Walt rise with a big play and Juice holler. Walt's sentences are pushed hard, his names and
    shortest calls kept steadier, and Juice's is pushed to where his voice nearly cracks. The
    recorder measures the pitch of every take and records again any where Walt leaves his low
    register or Juice goes up into a squeak. Each commentator's timbre comes from a short
    reference in `tools/commentary/voices`: a blend of stock synthetic voices, slowed a little
    (an older, deeper man), built by `voices/make.py`. Juice's is then roughened. Walt's is made
    in two steps, because a calm, low voice copied straight from the stock voices reads evenly,
    like a machine: the blend is only a seed (`walt-first.flac`), and `voices/second.py` has the
    voice model itself read Walt's passage in that voice with some life in it; the liveliest
    good reading becomes his reference (`walt.flac`), so everything recorded from it carries a
    natural delivery. Both are synthetic voices, not recordings of a person, and no real
    person's voice is cloned.
  - Walt's calls are put together from pieces (a name, the rest of the sentence, a number), so
    each piece is recorded the way it is heard: the rest of a sentence after a name ("Jackson,
    brings it up the floor.", the name cut off), a name opening a sentence, "to Okafor." after
    a real lead-in, a number closing its sentence. Every piece of his also has to sit in a pitch
    band for its delivery, and his small talk is read with some life in it too.
  - Recording (`npm run commentary`, see `tools/commentary/generate.py` for the setup) records a
    few lines per generation and cuts them apart with a forced aligner, because the model is
    unreliable on one or two words said alone. Every clip is checked by transcribing it back with a
    speech recogniser, and re-recorded if the words or the length are off. A phrase that runs into
    a name ("Swings it" + "to Okafor") is recorded running into one and cut at the join. Only new or changed
    lines are recorded; a full recording takes a few hours on four CPU cores. The clips are packed
    per voice and per team into `public/commentary` and cached by the service worker.

- **Sound effects.** The small sounds are real ones, and sit under the commentary and in among the crowd:
  heard, not noticed.
  - Dribbles (soft or hard), passes and shots leaving the hands, catches and boards, the rim, the glass, the
    net, dunks, blocks, a hand on the ball for a steal or a tip, bodies on a screen or a foul, the whistle, the
    shot-clock buzzer and the horn (which sounds at zero, a shot in the air or not). Every man's shoes are on
    the floor in stride and land from a jump, and he wears his own pair of the eight recorded: they squeak where
    he is as he plants a foot under load, mostly on cuts and stops, then braking, turning and sliding on defence.
  - The last three seconds of a clock beep: the shot clock a little higher than the game clock. Only the clock
    that ends first is heard, and the shot clock goes quiet once a shot is up. The 3-point contest does it too.
  - Each has several takes, never the same one twice running, a hair different every time, quieter and duller
    from further away and to the side it happens on. `src/engine/sfx.ts` plays them and holds the mix;
    `src/match/courtSounds.ts` has the shoes and the countdown. None of it touches the game or its dice.
  - Menus: `src/ui/uiSound.ts` gives every control its sound by what it is (move, select, back, a switch, a
    confirm), and screens sliding in, draws, a win and a loss have their own. They are played on a marimba, a
    vibraphone and wood blocks.
  - `tools/sfx/bake.py` cuts it all from 43 public-domain (CC0) recordings on freesound.org, listed in
    `tools/sfx/sources.json`. Only the countdown beep is made, as an arena's is. To make them again:
    `python tools/crowdnoise/fetch.py tools/sfx`, then `python tools/sfx/bake.py`.
- **Menu radio.** Songs play in the menus, one after another in a shuffled order (all of them once before any
  comes round again), and fade out for a game (it can be turned off in Settings).
  - The panel in the bottom left corner has the title, the artist under it and a button for the next song
    (`src/ui/radio.ts`; also N on a keyboard and a click of the right stick on a controller).
    `src/engine/music.ts` plays them. A browser holds the sound back until the page is first touched.
  - All songs are equally loud to the ear: each is brought to -16 LUFS, a measure of average loudness, and
    long quiet stretches are lifted a little so an intro doesn't sound like a different volume.
  - To add a song: `python tools/music/add.py song.mp3 "Title" "Artist"` levels it and puts it in
    `public/music` and its `index.json`. To take one out, delete the file and its entry.
- **Crowd noise.** The building is the home team's, and it follows the game (it can be turned off in Settings).
  - What you hear (`src/match/fans.ts`): the noise rises as the ball gets nearer the basket, with room to
    shoot, on the break, as the shot clock runs down and at the end of a close game, and settles slowly.
    A home basket is a roar (bigger for a three, the roof comes off for a dunk or a late one), a home miss
    is an "awww", a crossover that drops somebody or a visitors' dunk an "oooh"; a foul on the home team is
    booed, and so is standing around with the ball. The crowd goes quiet for its own free throws and howls
    at the visitors'. It plays under the commentary, and makes room while somebody is talking.
  - The chants: **DE-FENSE** (stamp, stamp) when the visitors are set up, stopping dead when the shot goes
    up; **LET'S GO** and the team's name, with the claps, after a run or between quarters; **M-V-P** for the
    home team's own star (its top scorer, or a man on fire) at the free-throw line or after he scores;
    **AIR-BALL** for a visitor who misses everything. The people in the stands clap along.
  - The sounds (`tools/crowdnoise/bake.py`) are real crowds: 41 field recordings from freesound.org (a
    college basketball game, hockey arenas, football grounds, boxing halls), every one put in the public
    domain (CC0) by whoever recorded it. `tools/crowdnoise/sources.json` lists them with their authors and
    pages; none needs a credit or a licence. They are cut into three background loops and 14 reactions.
  - There is no recording of the right chants that a game may use, so people were made to shout them
    (`tools/crowdnoise/shout.py`): 24 men, each shouting every chant three times over, with the voice model
    behind the commentary (Chatterbox) pushed until it really shouts. `chant.py` cuts out their words and puts
    them on the beat (DE-FENSE at the pace of a real one, 2.04 seconds a round), each person somewhere else in
    the building. The words are nudged a little in length and pitch and otherwise left alone, and no recording
    is heard twice at once: an earlier version took the voices apart with a vocoder to fit them to the beat, and
    sounded like machines. Shouts that go shrill are left out. The claps, the stamps and the men yelling
    underneath are real recordings.
  - `public/crowd-noise` holds one file for every game (`crowd.mp3`), one small one per home team and an
    index; `src/engine/crowdNoise.ts` plays them. To make them again: `python tools/crowdnoise/fetch.py`
    (the recordings), `shout.py` (the people; about 35 minutes), then `bake.py` (each says what it needs).

## Asset catalog (for artists)

`asset-catalog/` is a second page, deployed with the game at **`<pages-url>/asset-catalog/`** (e.g. `https://arifialkov.github.io/ball-is-life/asset-catalog/`; locally `npm run dev` then `/asset-catalog/`). It lists every 3D asset in the game: the arena (court, hoops, stands, crowd, jumbotron, ad boards, lights), the player body and skeleton, all 24 team kits, the balls, the All-Star contest props and the team crests.

Everything is **built live with the game's own code** (no exported copies that can go stale): each card has a rendered thumbnail and the stats read from the real objects (size in metres, triangles, vertices, draw calls, instances, parts, materials with team-colour flags, textures, bones, lights). Search matches names, tags, files, parts and colours (e.g. `rim`, `kit away`, `#ff7a1a`); filter by category, team-coloured, has textures, rigged or instanced; pick a preview team to see team-coloured assets in its colours; sort by name, triangles or size. Clicking an asset opens a live 3D viewer (orbit, wireframe, turntable, animation picker for players, PNG snapshot), the texture canvases with PNG downloads, the parts / materials / bones tables, reskin notes, and the code that builds it (excerpt + GitHub line link). **Export manifest (JSON)** downloads all of it for tooling; `?asset=<id>` deep-links one asset.

Sources: arena parts are named children of `Arena` (`getObjectByName('rim')` etc.), contest props are factories in `src/engine/props.ts`, players come from `src/engine/models/playerModels.ts` (the modelled bodies and heads), `src/engine/body.ts` (the skeleton) and `src/engine/jersey.ts` (kit lettering), balls from `src/engine/ball.ts`, crests from `src/data/logos.ts`. The catalog's registry is `src/catalog/registry.ts`: add an entry there when a new 3D asset is added to the game.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run preview    # serve the production build
npm test           # unit tests (vitest)
```

The game needs the Rollerz platform to take bets. `.env` points every build at the testing environment (`VITE_ROLLERZ_URL=https://test.rollerz.dev`), which opens a demo session with a demo balance when the page is opened directly (local dev, GitHub Pages). Launched by the platform, the same build plays the player's real session. A production release sets `VITE_ROLLERZ_URL=https://prod.rollerz.dev` (for example in `.env.production.local`); `vite.config.ts` refuses any other URL.

In dev builds a **Test outcomes** panel (from `@rollerz/framework`) lets you force the next round per option (`WIN`, `LOSE`, ...): Quick Game, Playoffs and Career play `option1` of the chosen preset, so set the option the matchup line uses (Settings → Odds lists them). Any build shows it with `?devpanel`, but only where the server offers test outcomes, never against production and never in a real session. `?sdklog` turns on the SDK's console logging.

## Game modes

Every game you bet on is one Pick One round: pick a stake from the platform's play amounts, and a win pays `stake × odds`. The odds follow the matchup (see below); in MyCareer they follow your draft pick.

| Mode | Each round is | A hit means |
| --- | --- | --- |
| **Quick Game** | One game, your team against the opponent you pick. Side bets come up during it (see How the betting layer works). | Your team wins. |
| **MyCareer** | One career game, staked from the locker room. Build your rookie for free (name, position, number and one of five archetypes: Sharpshooter, Slasher, Playmaker, Lockdown, Glass Cleaner), then watch draft night: the board fills pick by pick until one of the twelve teams calls your name (see below). Start on the bench and get subbed in for your "moments" (the stretches you sit are simulated, so you never watch live play from the bench; if the game goes to overtime you play all of it). Every game is graded F to A+ from your real stat line, judged for your position and how far into your career you are; good grades earn you more minutes. Grades never touch money. | Your team wins. |
| **Playoffs** | One bracket game (QF, SF, Final) of an 8-team single-elimination run. Pick your team, then watch the draw: the eight seeds come out one at a time and take their lines in the bracket, ending on your quarter-final. Nothing is staked between games: stake each game from the bracket. | Your team wins and goes through. A loss ends the run. |
| **All-Star** | One contest entry: pick the 3-Point Contest, the Slam Dunk Contest or the Skills Challenge, then pick the league star you take into it (every team sends its best at that contest; a stronger player is likelier to win and pays less). You face three league stars, in the real formats (a first round, then a final). The field is drawn and shown before you stake. You go first in every round; the bots go after. | You win the title. Any other place pays nothing. |

**Draft night (MyCareer).** The draft is free, places no round and decides nothing about money by itself (a test keeps its code away from the platform and the save). One round, twelve picks: the order is a lottery weighted to the weakest teams, and where you go is drawn at random (`src/career/draft.ts`, unit tested). What follows from your pick is shown when your name is called, and it is all real:

- **Your bet.** The pick chooses the Pick One preset every game of that career is played on, once, at the draft (`lineForPick` in `src/platform/lines.ts`). The first picks play the longest odds the session offers and the last picks the shortest, spread evenly: on the current presets, picks 1 to 3 play `five` (a win pays 4.75×, a 20% chance), 4 to 6 `weighted` option 2 (3.17×, 30%), 7 to 9 `three` (2.85×, 33%) and 10 to 12 `coin` (1.90×, 50%). The opponent does not change it. So a higher pick is higher risk and higher potential, and the board shows what a win pays beside every pick. The draft decides none of a bet's result: every result and every payout still comes from the platform when the game is staked. A top pick also lands on a rebuilding team and a late pick on a contender, which is the story on the court.
- **Careers from before the draft** have no pick and keep the old rule: the line follows the matchup.
- **Your minutes.** A top pick starts with about 55% of the minutes, the last pick with 30%.
- **Your ratings.** A higher pick is a better prospect (a few points of overall).

The career is saved as the show starts, so a reload cannot draw again.

**2 Players (local co-op).** On a desktop with at least one controller connected, Quick Game shows a **2 PLAYERS** toggle: you and a friend play on the same team, on the same screen, against the bots (the opponents are always bots, so the result still lands on the platform's round exactly like a solo game). With two controllers each player gets one (the keyboard also drives P1); with one controller, one player uses it and the other the keyboard, and **SWAP** flips who gets which. Each player has their own coloured ring and P1 / P2 tag (cyan and magenta), their own shot meter and their own context hints. Passing to a bot hands that bot to the passer; passing to your friend keeps you on your man. On defense each player keeps their own man and Cross / A / E switches to the nearest free teammate (never the other player's man). A player whose controller disconnects is handed to the AI until it is back.

Twelve fictional teams with full 13-man rosters, procedural crests, home/away kits, arenas and play styles live in `src/data/teams.ts`.

## How the betting layer works

All the money runs through the Rollerz SDK (`src/platform/rollerz.ts`), loaded from the platform by the two script tags in `index.html`. There is no local outcome engine and nothing on the device decides or changes a result or an amount.

1. **Session.** On boot the game calls `init({ engineId: PICK_ONE })` and `openGame()`. The session carries the balance, currency, play amounts and the engine's presets (`coin` 2 options, `three`, `five`, `weighted` 5/3/2, each with its RTP).
2. **Pricing a matchup** (`src/platform/lines.ts`). Every preset option is a *line* with a chance `p` and odds `rtp / p` (1.90×, 2.85×, 3.17×, 4.75× on the testing environment). The game estimates the player's chance from the matchup (team overalls; for a contest, the player's rating against the field) and backs the line closest to it, so an underdog gets longer odds. The game only chooses the preset and the option; the price is the platform's.
3. **Play.** `setPreset(line.preset)`, then `play(stake, { choice })` debits the stake and returns `{ hit, odds }`. The round is written to local storage the moment it returns.
4. **Playing it out.** The round becomes a match script (`src/core/script.ts`): win or lose, a final margin and a 16-point Brownian-bridge margin trajectory with lead changes. The **Director** (`src/match/director.ts`) runs inside every live match, compares the live margin with the trajectory and tunes bot make-probabilities, steals and rebounding; late in the game, if the scripted winner is not safely in front, "force" mode makes the bots convert everything, and nothing of the other side's goes in at all (jumpers, green releases, free throws and dunks included) until the scripted winner is safely ahead. The last resort is the **endgame takeover**: if the team that must win is still not ahead when the time left is only just enough for it to score its way in front (24 s per score it needs, plus 6 s), say because the user holds the ball and won't score, or runs out the clock on a lead his team must lose, the bots take over the user's team for the rest of the game (an AUTOPILOT tip says so). They play their normal game, same movement and moves, nothing teleported; the team that must win attacks at once and everything it puts up goes in, and the other team can't score, steal, block or get a rebound. So the final always lands on the platform's result. SIM TO FINAL (pause menu) simulates the rest of the game straight to the platform's result, at the game's own scoring pace. Its endgame windows scale with the quarter length. Contests steer the bots' scores relative to what the player actually scored so the player takes the title on a hit and finishes 2nd to 4th otherwise (`src/contests/plan.ts`).
5. **Ragency.** While the match runs the game reports what it shows of the payout (`ragency.updateWin`: the prize while your side leads, nothing while it trails, with your score), and once it is over it reports the shown result (`reportResult`) before collecting. Ragency checks it against the platform's result.
6. **Settle.** `collect(roundId)` pays; it is retried when an answer is lost. Modes follow the platform's result (a playoff run ends on a losing round), and the round goes to Settings → History.

**Side bets (Quick Game).** During the first three quarters a side bet comes up now and then: one of your men against one of theirs, yours to have MORE points than theirs when the quarter ends (level is not more). It is offered on a small card at the left edge with a timer; one button takes it (**B**, **R1 / RB**, or a tap on the card), and left alone it goes away, declined. Settings → Side bets turns them off.

- **What is offered** follows the game (`pickPair` in `src/ui/sidebets.ts`): men who are scoring, lately, close to each other in points, and the men who guard each other. The price follows where the two stand (`duelChance` in `src/match/duel.ts`): even money when your man is level or just ahead, the 33% line when he is a basket behind, the 20% line further back; no bet when they are too far apart. The stake is the game's choice: between a fifth of the game's stake and twice it, on one of the platform's play amounts, within your balance (`sideStake`).
- **Each one is its own Pick One round.** The platform keeps one round open at a time and refuses a play until the open round is collected (`ROUND_OPEN`). So a Quick Game's own bet is **settled with the platform at tip-off**: played, reported to Ragency and collected before the game is shown. The game still plays that result out exactly as before; its winnings are held back from the balance the game shows until the final buzzer (and a reload mid-game tells you how the game came out). A side bet is then played when you take it, played out on the court, and reported and collected when its quarter ends, paying at once. The rounds are separate plays: none knows of another and none can change another, so you can win a side bet in a game you are set to lose, and the other way round. **Known trade-off:** for the game's own bet, Ragency is told the result before the game has shown it, which is not the order the Rollerz docs describe (report once played out, then collect), and a balance shown outside the game would move at tip-off. The other modes keep the documented order.
- **Playing it out** (`src/match/duel.ts`, pure and unit tested; wired in `src/match/match.ts`). The court lands every side bet on the platform's result, the way it does the game's:
  - a basket that would put the result out of reach does not count: it is a missed shot (with no green to hit on the meter, so it is never a made shot taken away). Their man's never costs yours a lead he has to keep; yours may go ahead of a man who must end level only while that man's bots still have time to answer;
  - the man with points to find is looked for by his team's bots and shoots better; the other sees less of the ball;
  - when only just enough time is left for the points still needed (36 seconds a basket and 16 in hand; of some hundreds of forced baskets measured, the longest in ordinary play took 32 seconds and the longest in the harshest test 48), it is forced: he gets the ball, what he takes goes in (a three when three or more are still to find: he steps out behind the line for it), and nobody takes it off him. For their man that is his own bots. For yours, if you have not got him there yourself, the bots play your team until he is in front (**AUTOPILOT · GET IT TO …**), then hand it back;
  - an offer is only made with time for either result and room to spare (so with 1-minute quarters there are none: there is not the time to guarantee a result), only in quarters one to three, and not while the team that has to win the game is well behind, so a side bet stays clear of the endgame that lands the game's own result. Should that endgame start while a duel is open all the same, the duel's own forcing has the right of way for its two men.
- **Checked** by simulating several hundred duels with both results, most of them with the controlled player deliberately holding the ball (`tools/sidebets/sim.mjs`: whole bot games with no picture, a duel a quarter, every one compared with its result), by real rounds on the testing environment with Ragency's check on each, and by unit tests of the rules and of the money flow against a stand-in platform (`tests/duel.test.ts`, `tests/sidebets.test.ts`).

**Safety.** One round at a time. A play is never resent blindly: when the platform cannot confirm one (`RECOVER_REQUIRED`, a timed-out play), the game asks for a reload, and on the next launch the platform resumes the open round and the game collects it, applies it to its mode and tells the player. Leaving mid-game (closing the tab, or **SIM TO FINAL** in the pause menu) never loses a round. Session-ending errors (expired, signed out, blocked territory, opened elsewhere) show a gate with the lobby link the launch provided. Test outcomes are sent only when the server lists them, never against production, never in a real session. The docs token used to install the SDK skill lives in `~/.rollerz` and never in this repository.

## Highlights: submit a replay, watch the day's top three

Every replay shown in a game (a dunk, a block or a three in the next dead ball, and the play of the game at the end) has a **SUBMIT HIGHLIGHT** button with what is left of your day's allowance: `SUBMIT HIGHLIGHT · 3 LEFT TODAY`. **H**, **Create / View** on a controller or a tap submits it; the replay keeps playing. The menu's **TOP PLAYS** button opens the reel: the day's top three counted down from three, each on a number card, once at full speed from the broadcast side, once slowed down from a low camera round the ball, under a lower third with who did what, the score and the clock; then the three again on one card.

- **What a highlight is** (`highlights/core.mjs`, `src/highlights/clip.ts`). Not a video: the motion of the replay, where every player on the floor and the ball were, 30 times a second, as whole numbers (about 80 KB compressed). It names players only by team and roster place and carries the score and the clock; it holds no free text, so nothing a person typed can reach another person's screen. The reel rebuilds the arena, the kits and the players and poses them from it. (MyCareer games are not offered: a made-up player has no roster place.)
- **The limit.** Three a person a day (days are UTC), the same play once. The server also limits one address to twelve and a day to 400 clips, refuses anything over 700 KB or that is not a well-formed clip, and deletes days older than two weeks: the folder cannot fill up.
- **The picker** (`clipFeatures`, `scoreClip`, `pickTop`). It scores each clip on what kind of play it was, on what the motion itself shows (how high he got, how many defenders were on him, how far out a three was; it does not take the sender's word for those) and on what it meant in its game (late, close, for the lead). The top three are the three best scores, one a person and one a play unless there are not enough others. It is one function: an AI judge could take its place later.
- **Manual mode.** The top three of a day can be chosen by hand, best first; places left open are filled by the picker:

  ```
  node highlights/server.mjs list today                 # the day's clips with scores and ids
  node highlights/server.mjs pick today <id> <id> <id>  # these are the top three
  node highlights/server.mjs auto today                 # back to the picker's own
  node highlights/server.mjs remove today <id>          # delete a clip
  ```

  Or on screen: open the game with `?review=KEY` in the address and press TOP PLAYS: every clip of the day, best first with its score, to watch, tick (up to three), save, go back to the picker's, or remove. `KEY` is the server's `HIGHLIGHTS_ADMIN_KEY`; without one set, the review calls are off.
- **Where clips go.** With `VITE_HIGHLIGHTS_URL` set at build time (see `.env`), to the highlights server, and the reel is everybody's top three:

  ```
  HIGHLIGHTS_ADMIN_KEY=choose-a-key node highlights/server.mjs     # or: npm run highlights
  ```

  One file, no dependencies, Node 18 or newer; port 8787 (or `PORT`); clips in `highlights/data/` (or `HIGHLIGHTS_DIR`), one folder a day. Put it behind https for a game served over https. Without `VITE_HIGHLIGHTS_URL` the game keeps your own clips in the browser and the reel is the top three of yours: everything works, for one device (the reel says so).
- **Privacy.** The sender is a random id the browser made up, and their address; the server stores both only as a one-way hash salted with the day, enough to count that day's submissions. The reel never says who sent a clip.

## Controls (2K layout)

| | Keyboard | PlayStation | Xbox | Touch |
| --- | --- | --- | --- | --- |
| Move | WASD | Left stick | Left stick | Left stick |
| Sprint | Shift | R2 | RT | SPRINT (hold) |
| Shoot (hold, release in the green; tap = pump fake) / Reach for a steal on D | Space / J | Square | X | SHOOT / STEAL |
| Pass (hold = choose the receiver) / Switch on D / Call for the ball off it | E / K | Cross | A | PASS / SWITCH / CALL |
| Bounce pass (hold = choose the receiver) | Q / L | Circle | B | |
| Lob pass / Block on D / Rebound off the ball | R / I | Triangle | Y | LOB / BLOCK / JUMP |
| Call a screen (with the ball; hold = choose the screener) / Set a screen (off it, standing still) | F | L1 | LB | SCREEN |
| Dribble moves (skill stick) | Arrow keys | Right stick | Right stick | Swipe on the right side |
| Skill-stick jumper (hold down, flick up to release) | Hold ↓, then ↑ (or let go) | Right stick | Right stick | Swipe down and hold, swipe up (or lift) |
| Skill-stick pump fake (quick pull down and release) | Tap ↓ | Right stick | Right stick | Quick swipe down |
| Take the side bet on offer | B | R1 | RB | Tap the card |
| Submit the replay on screen as a highlight | H | Create | View | Tap SUBMIT HIGHLIGHT |
| Pause | Esc / P | Options | Menu | II |
| Menus | Arrows, Enter, Esc | D-pad or left stick, Cross, Circle | D-pad or left stick, A, B | Tap |

With a controller or the keyboard, picking a team or a contest moves the cursor on to the screen's next step (NEXT, ENTER CONTEST, PLACE BET), or to the next team to pick, never back to Back.

Passes are quick (the ball is gone 0.08s after the press) and can be thrown straight out of a catch.

**Icon passing.** Hold Pass and a button appears over each teammate's head (Square, Circle, Triangle and L1 on PlayStation; X, B, Y and LB on Xbox; Space, Q, R and F on the keyboard). Press one while still holding Pass and the ball goes to that player, whoever the stick points at. On touch the free buttons are relabelled with the receivers' names, and the badges over their heads can be tapped (or clicked with a mouse). A quick tap of Pass is still a normal pass to the best target; letting go after the icons appear without choosing cancels. It works on inbounds too. Press a pass button while a teammate's pass is still in the air to you and it goes on the catch: a **one-touch pass** (aimed with the stick as you press, or at the catch).

Dribble moves are read relative to the way the ball handler faces:

| Skill stick | Move |
| --- | --- |
| Forward | Hesitation (stop, then explode) |
| Sideways, away from the ball | Crossover |
| Sideways, toward the ball | Spin |
| Back-diagonal, away from the ball | Between the legs |
| Back-diagonal, toward the ball | Behind the back |
| Straight back | Step-back |

The ball really changes hands: crossovers bounce in front, between-the-legs under the body and behind-the-back behind it, and the handler also switches hands on their own when driving to the other side. Chained moves are more likely to freeze a defender.

**Steals and reach-in fouls.** A steal is a reach: the defender's hand goes for where the ball is, and what it meets first decides it.
- **The ball**: a steal or a poke loose, if the handler doesn't keep it. Best when the ball is out on your side of him, on a crossover or hesitation in front, or on its way to or from the floor.
- **His body or arm** on the way (the ball on his far side, shielded behind him, reaching from behind, or slapping at it while it is still in his hand or held in both hands): a **reach-in foul**.
- **Nothing** (out of reach, or a quick handler moved it): you lunge at air and are a step behind for a beat.

The aim gets worse against a handler at full speed, for a poor thief, and with every reach in quick succession; a defender hacking away also starts drawing whistles even on the ones that get ball. So mashing steal mostly gives up fouls and blow-bys; a well-timed reach when the ball is exposed wins it about half the time. The AI reads the dribble and reaches when the ball is there to take.

**Blocks.** How a block goes depends on how you are turned and moving when you go up, against the shooter. Facing him and standing (or backing off): straight up. Running forward: a lunge out at him, off one foot, that carries you up to a couple of metres. Your back to him but coming toward him: a turnaround, spinning round to him in the air, head first. Side-on to him and coming toward him: the body stays side-on and the near arm goes up and out over him, the longest reach of all. Whether it gets the ball depends on how close your contesting hand gets to it when he lets it go (each kind reaches a different distance out from the body, and a lunge or a turnaround also carries you in), how well you timed it (best near the top of your jump), your block rating, and how much room he made: a fadeaway, an off-balance or a turnaround jumper, or simply a step of space, is much harder to get to. A tight contest blocks more often than before and a well-made shot from space rarely gets blocked, so on offense it pays to create space with movement or a move before shooting. The AI defends with the same blocks.

**Fouls and free throws.** A reach-in is the only foul in the game. Each one counts as a team foul for the period; until the bonus, the fouled team takes it out of bounds from the side (the shot clock goes back up to 14 if it was lower). From the bonus (the 3rd team foul in a period with 2- or 3-minute quarters, the 2nd with 1-minute quarters, the 5th in long ones) every foul is **two free throws**, and the scorebug shows BONUS by the team shooting them. At the line everyone lines up on the lane and behind the arc, the shooter gets the ball, and you shoot it like a jumper on the shot meter: hold Shoot (or pull the skill stick down) and let go at the top. A green always goes in; otherwise the make chance is the shooter's own number (around 70% for a 60 shooter, into the 90s for the best) scaled by your timing. After a made last free throw the other team inbounds; a miss is a live rebound. The AI shoots its own free throws.

**Shot meter.** Holding Shoot on a jumper brings up a slim meter beside the shooter that fills while you hold. The bright band is that shot's green window (the meter and the release use the same maths), the faint band around it is a good release; let go in the band. The meter freezes where you let go and grades the shot: a **green** release flashes the whole meter green, otherwise it reads GOOD, EARLY or LATE. The All-Star 3-Point Contest and the Skills Challenge use the same meter with their own rules.

**Greens always go in** (only a block can stop one), so they are hard to hit. An open jumper from normal range has a window of about ±20ms around the perfect release. It is fixed when you rise up and shrinks for, in order: a fadeaway, an off-balance jumper, a turnaround, and anything from half court or beyond, where it is about a frame either side. A heavy contest shrinks it too; better shooters get a little more room. Everything that isn't green is a roll on the shot's make chance, and a shot that misses always misses: it never rattles in.

**Range.** Past a deep three, jumpers fall off steeply: roughly 60% of a normal three's chance at 9m, under 20% at 10.5m, a few percent at 12m and next to nothing from half court out (unless you green it).

Near the rim, Shoot triggers a layup or dunk automatically. How near depends on how fast you are coming at the rim, your height and your vertical (the dunk rating): sprinting in, a big athletic wing takes off from nearly 4 m; walking in, anyone has to be within about 2 m. Driving at the rim from just outside that, Shoot is a **floater**: a one-handed push off one foot, high and soft, that goes up over the big man (much harder to block, a little harder to make than an open jumper, timed on the meter like any jumper).

**Rim protection.** When anyone drives at the rim (your player included), the defence's best-placed shot-blocker steps into the lane between him and the rim, a beaten on-ball defender cuts him off on his way there instead of chasing, and the help goes up at layups and dunks.

**Contested dunks.** A dunk is decided as the dunker leaves the floor, and one that gets off always goes down (only a block stops it; there are no rim-outs). (The hand takes the ball down through the hoop, so a slam let go inside it counts at once, even when the ball is already under the rim by then; and any shot decided as a make that catches the rim is drawn down into the hoop, never out.) With nobody in his path it is an open dunk. A defender squared up in his path, or in the air on time, is a wall: how big a wall depends on how squarely he is set, how close to the dunker's line he is, and how much bigger and better a shot blocker he is than the dunker. A small wall (a wing in front of a big man, a defender sliding out of the way) is gone round or dunked over. A real wall (a guard going at a set centre) makes him **adjust in the air into a layup** that stops short of the defender instead of going through him: a double clutch, plain to see (he goes up with the ball high for the slam, pulls it back down to his chest as the defender gets there, then reloads and lays it up off one hand, on an arc since it is no longer let go at the rim). It is about half as likely to go in as a normal layup, a miss is clearly off the front of the rim, and it can still be blocked (the tip reads WALLS UP · ADJUSTS). An alley-oop that isn't finished is hammered off the back of the rim and shoots up out of the basket. A dunker who times his take-off well can still go up and over the wall: a **posterizer**. Your timing is where you leave the floor (a stride inside your dunk range, at full speed, is best); a bot's is down to its dunk rating and a roll. Posterizers get rarer the bigger the wall.

**Bots driving.** A bot that has beaten his man keeps going at the rim: only a defender still in front of him makes him put a move on or kick it out, and a teammate's ball screen no longer pulls him back once he is driving or past it.

**How the bots think on offence** (`src/match/brain.ts`). A bot with the ball weighs every choice by what it is worth in expected points, using the game's own make chances: shoot from where he is, take his man off the dribble, pass to each teammate (what that teammate's look will be worth once his defender has closed out), back down for a hook or a fadeaway, pump fake, call a ball screen, or keep probing. Then it leans those numbers by:
- **The player.** His ratings and position set what he looks for: shooters hunt threes, slashers attack, big men post up and stay away from threes they can't make, mid-range scorers work to the elbow, good passers see more of the floor. The best shooters will shoot over a defender; the rest won't take a shot with a man within reach.
- **The team.** Each style has its own mix of shots (a three-point team takes about half its shots from deep, an inside team under a quarter), and a team that has gone to one thing too often goes back to the others, so the defence can't sit on it. The hot hand gets fed, the cold one looks to pass, and the team's best player gets more of the ball.
- **The game so far.** Each team keeps a book of its shots by zone (at the rim, floaters, mid-range, threes). What is falling gets gone back to; what keeps missing gets less, and a blocked shot counts for more than a miss.
- **The defence in front of him.** On a drive he reads the help once: take the big man on (when he has the size or the lift for it, and less against a good shot-blocker), float it over him, pull up in front of him, or kick it to the man the help left. Cut off, he kicks it out or rises into a fadeaway. A defender flying out at him gets driven past. Off the ball, a big man slides to the dunker's spot when a teammate drives, or goes down to the block and asks for it.
- **The clock.** Early he wants a good look; late he takes what is there.

A bot only shoots a floater when it means to (a person's still comes from how he is moving); otherwise it gathers and pulls up. Jumpers are much harder to block the further out they are taken, and layups a little harder than before.

**On fire and ice cold.** Three made field goals in a row and a player is on fire: his shooting goes up 8% and the ball burns in his hands (flames roaring up, embers spitting off it, a hot glow), on his passes and shots too. Assists, steals, blocks and rebounds count for part of a make toward it. It has to be fed: it lasts while he keeps making shots or plays, and wears off after 45 s of live play without one, with two misses in a row or a bad one, or with a turnover. Three bad misses in a row (badly timed, heavily contested, or from far too deep), turnovers counting, and he is ice cold: his shooting goes down 8% and the ball frosts over blue, radiating ice and snow with cold steam rising off it. Thrown, either ball keeps a short tail of flame or snow close behind it (about a metre at full speed), never a long streak across the play. A make thaws him out, so do two good plays, and so does time: 40 s of live play without another bad miss or turnover, twice as fast on the bench, so resting him works. A player on a streak has a badge over his head: a red basketball with a flame (on fire) or a blue one with a snowflake (ice cold), both drawn as one matching set with the symbol on the ball's top-right shoulder and a glow of heat or frost round it. The badge always sits over the head (the ball handler's too). Whoever has the ball has a name tag under his ring (white, with a dark outline). Badges, tag and pass icons come down for replays. The rules are in `src/match/streak.ts`, the ball effect in `src/engine/ballAura.ts`, the badges in `src/match/streakIcon.ts`.

**Your player.** The player you control stands in a bold ring (green on offence, red on defence) with a dark outline and a soft glow of the same colour, so it reads on any floor.

**Pump fake.** Tap Shoot (let go before the shooter leaves the floor, under 0.16s) and he sells the shot without jumping. The man guarding him may bite and leave his feet: disciplined defenders bite less, good shooters from that spot draw more bites. A defender who bit is out of the play for about a second, so rise up into the space (he barely contests) or pass. A pump fake after you have dribbled **picks up your dribble** (faked straight off the catch, before your first dribble, it doesn't: you can still put it on the floor): from then on he holds the ball in the triple threat on his pivot foot (the stick turns him, he can't walk or dribble, and contact doesn't slide him) until he shoots or passes. You can fake again from there. The AI pump-fakes too, and after a fake it shoots or passes.

**Skill-stick jumper.** Pulling the skill stick straight down is the shoot button: pull it down and hold to rise into a jumper, then flick it up (or let it go) to release, on the same shot meter. A quick pull down and release is a pump fake. That holds whatever you are doing, standing or sprinting; straight down never makes a dribble move (the other directions still do). A slow, deliberate pull counts as well as a snap. Near the rim the jumper becomes a layup or dunk, like Shoot.

**Jumpers on the move.** How he rises up depends on how he was moving when you shoot (Shoot or the skill stick):

| Moving | Jumper | Difficulty |
| --- | --- | --- |
| Standing, or toward the rim | Squared up | Normal |
| Drifting away from the rim | Fadeaway: drifts back, more space from the defender | Harder, narrower green window |
| Sprinting across the rim (sideways) | Off-balance: keeps drifting sideways, legs swing out, torso counter-leans | Harder than a fadeaway |
| Sprinting away from the rim with his back to it | Turnaround: plants and spins round in the air to face the rim | Hardest, narrowest window (rare by design) |

The shot meter's green band shrinks to match, and a green release is still not a sure thing on the harder ones.

**Dunks.** Every in-game dunk is planned from the moment it starts, so it varies with the play:
- **Approach:** straight down the lane, from the wing or along the baseline. From the side the dunker usually finishes with the outside hand (away from the help); down the middle, with the ball hand.
- **Takeoff:** running in fast is a one-foot takeoff (the lead knee drives up, the takeoff leg trails); slower or crowded is a two-foot gather.
- **Style:** one-hand stuff, two-hand power slam (heels kicked back), cocked one-hand tomahawk, two-hand hammer from behind the head, a baseline reverse (turning his back to the rim), or, with a defender in the way, a **posterizer** (knee up and over him; the defender is knocked back).
- **Finish:** straight down, or hanging on the rim with one or both hands for a varied time (big men hang longer), then dropping and absorbing the landing.

The whole body is driven kinematically (gather, a ballistic flight timed so the hand arrives over the rim, the slam, the hang, the landing), the arms by IK with the forearm rolled so the palm faces the ball, and the ball is held in the palm(s) the whole way and thrown down from the real hand position (no floating or teleporting). The geometry is built backwards from the release so the arm comes over the front of the rim, never through it; a probe measures every arm segment, the ball and the head against the rim tube on every frame. A missed dunk is hammered off the front iron and kicks out. The Skills Challenge dunk station uses the same dunks. Shooting while moving away from the basket is a **fadeaway**: the shooter leans back and drifts away, which buys separation from a close defender, but it is harder to make and the green window is narrower (skilled AI scorers use it when crowded in the mid-range). On offense the controlled player follows the ball; on defense it auto-switches to the man guarding the ball and can be switched manually.

**Pick and roll.** With the ball, tap L1 / LB / F to call the nearest big up to set a ball screen on your defender, or hold it and a button appears over each teammate's head (Square, Circle, Triangle and Cross on PlayStation; X, B, Y and A on Xbox; Space, Q, R and E on the keyboard; on touch the buttons are relabelled with their names and the badges can be tapped): press one to call that player for the screen. Letting go after the badges appear without choosing cancels, and choosing someone else calls off a screen that was already coming. Once the screen is set, come off their shoulder and they read it: roll to the rim, pop out for a jumper, or clear the lane (bigs who can finish roll more, shooters pop, a hedge or a switch opens the roll, a crowded paint says pop). Off the ball, standing still, the same button sets a screen yourself; an AI ball handler will use it. Screeners are planted: a defender who runs into one gets hung up, and defenses sometimes switch. AI teams run their own pick and rolls.

**Passing, catching and rebounding.** Passes lead the receiver: they are aimed where the receiver will be when they get there, and then fly a plain arc (nothing steers a ball in the air). The receiver goes to meet it, turns to it, gets his hands out in front and catches it where his hands reach it: out front, overhead on a lob, bent down for a bounce pass or a ball on the floor. Then he pulls it in to his chest and holds it in triple threat until he moves, and the dribble starts with his first step (he can still shoot, fake or pass straight from the hold). Loose balls and rebounds work the same way: whoever gets there has to get his hands on it, bending down for a rolling ball. Your player gets a little extra reach on passes thrown to them and on loose balls (2K-style catch assist), and steps to meet a pass on his own when you leave the stick alone; jumping (Triangle) raises your reach for a rebound, and a bot you have sealed behind you rarely beats you to the ball.

**Alley-oops.** Lob (Triangle / Y / R) to a teammate going hard at the rim (a cutter, the roll man after a screen, or a big already under it) and it is an alley-oop: the lob goes up high, he times his run to the takeoff, leaves the floor without the ball, catches it above the rim with both hands and throws it down. A lob picks the man it would be an alley-oop for. It is a timing pass, graded the moment it leaves your hands (a popup says how it was: PERFECT LOB, GOOD LOB, LOB TOO EARLY, LOB TOO LATE, LOB CONTESTED, NO RUN AT THE RIM). The sweet spot is narrow, about a tenth of a second either side of the moment his run and rise meet a lob's natural hang: early, it floats and drifts off target; late, he is there first and loses his momentum. A man standing under the rim instead of running at it barely gets up, and a defender near his takeoff or the catch spoils it. The grade (and the passer's touch) decides how far off his hands the lob comes, a lob that isn't right on his hands can be knocked off them, and it decides how likely the slam goes down: a perfect one is caught and finished nearly every time, a good one about two times in three, a mistimed or contested one rarely. Thrown far too early (he can't get there before it comes down) it is just a lob he has to come back for; an overthrown or short one, or one he gets knocked off his line for, he goes up for anyway and comes down empty-handed. Only players who can dunk (a dunk rating in the 60s or better) finish alley-oops. The AI throws one now and then when a cutter has a clear run, and good passers wait for the moment.

**Catch and shoot.** Hold Shoot while a pass is on its way and the jumper starts the moment you catch it; a press during the catch works too.

**Possession rules.** Out-of-bounds balls go against whoever touched the ball last, including deflections: a defender who pokes the ball loose, tips a pass or fumbles a loose ball gets the blame, and a block counts as the blocker's touch. Once the ball handler crosses half court the offense cannot take the ball back over it (backcourt violation), and it has 8 seconds to get it across. A shot or a defensive touch resets both.

**Boundaries and inbounds.** A soft wall along the lines holds the ball handler in bounds; only sprinting straight at the line for about a third of a second breaks through, and stepping on or over the line with the ball is a turnover. Every dead ball is restarted with a real throw-in from out of bounds. After a made basket the player nearest the ball inbounds from the baseline to the point guard (automatic, like 2K). After a violation, the ball going out, and at the start of each period, the small forward inbounds; on your own team's throw-ins you pick the pass yourself (Cross for a chest pass, Circle bounce, Triangle lob; aim with the stick). The clocks stay stopped until the throw-in is touched.

## Tech

- Vite + TypeScript + three.js. The players are modelled (see Player models below) and animated by code: analytic animation (idle, run, dribble, defense, jump shot, layup, dunk, pass, block, steal, celebrate) blended in real time on the game's own skeleton. Everything else is made by the game: court, crests, lettering and ball are canvas textures; the crowd is the player models themselves, dressed as fans and drawn into sprite sheets (see The crowd below).
- Kinetic motion: bodies react to the forces on them, sensed from how each player actually moves. They lean forward into acceleration from the ankles. When braking they brace their legs out in front while the hips flex to keep the chest tall. In a curl the hips shift over the inside leg and that knee sinks to take the load, with the legs angled so the feet stay planted. On a hard cut they plant the outside foot and turn into the new direction head first: the eyes are aimed in the world rather than on the body (a body turning under them does not carry them round), and as soon as a player starts to turn they go to where he is turning, faster than the body turns, with the shoulders and then the hips following them round. When they arrive from a run to spot up they hop-stop and sink. The head and torso stay level side to side: no part of the frame rolls into a turn, and the spine takes out the pelvis's stride rotation so a leaning torso doesn't swing with each step. The forces go through springs that settle cleanly instead of snapping.
- The dribble is physics (`src/engine/dribble.ts`): the hand pushes the ball down from rest, lets go, the ball falls under gravity, bounces and rises, and the hand meets it on the way up and cushions it to a stop. The tempo comes out of the dribble height and the push (a low, hard dribble is quicker). The arm reaches the ball with two-bone IK so the palm stays on it through the push and the catch, and the ball is never out of the hand while the hand has it: in contact it sits under the palm as drawn (wherever the arm actually got to, held off the body or slowed by the joint limits), it leaves the hand at the hand's own speed and lands where the push sent it, and it comes up into the hand wherever the hand is, so it never trails behind or floats back to correct itself when a defender, a leg or a turn gets in the way. A dribble is picked up from wherever the ball is (out of a catch, a rebound held overhead, the end of a hand switch), carried to the push if it is far off, and the ball is eased from there into the hand rather than snapped to it. A hand switch (crossover, between the legs, behind the back, spin) takes the ball on from how it was moving, goes round the body rather than through it, and the dribble carries on from the new hand catching it, with no restart. All of this is worked out in the dribbler's own frame, so it turns with him.
- Arms never pass through the body. Each frame, every arm is tested against the torso (spheres the thickness of the upper arm, forearm and hand, against the jersey surface, from the hips up through the base of the neck; only the armhole, where the arm grows out of the shoulder, is exempt). The torso is each body model's own shape, measured from its mesh when it loads. An IK reach that would have to go through the chest has its hand target brought forward until the line from the shoulder clears; an elbow that still dips into the body is swung out round the shoulder→hand line, which leaves the hand where it is; and as a last resort the whole arm is opened out from the side, round to the front or up, by the smallest swing that clears it. The resting poses hold the upper arms just off the sides, so the elbows are never tucked into the waist.
- Arm joints move like real ones. The arm IK has a single answer for every hand target that changes continuously with it: the arm is swung so the palm lies on the shoulder→hand line, then turned about that line so the point of the elbow (taken in the arm's own bending plane, so it stays defined however far the elbow folds) faces down, a little out and back; shoulder angles are blended as rotations, never angle by angle, so an arm never swings through some third pose between two ways of writing the same one. The elbow swing that keeps an arm out of the body is held while it is needed and let go gradually instead of flicking on and off. On top of every pose and solver, each shoulder, elbow and wrist follows where it is meant to be with the target's own motion but never faster, or changing speed faster, than a real joint (quicker for a jumper, a block or a dunk), easing in rather than overshooting, with the elbow kept between straight and fully bent and the forearm's turn within its range; an arm whose way on would cut through the torso is swung out a little instead of jumping ahead. Hands going out for a pass move to where the ball will arrive (the hands meet it out in front and the catch is taken there), and a held ball still too far off to reach is waited for rather than lunged at.
- The torso moves as a chain, not a block. On top of the authored poses the pelvis drops over the swinging leg (the thighs stay put), the spine bends back against it and twists against the stride, the chest dips a little at each footstrike, and a lean into a hard start is split between the ankles and a bend of the spine instead of tipping the whole body over like a plank. The upper body carries its own momentum on soft springs (it sways off a sideways shove, folds forward over a stop and settles), the eyes and then the shoulders lead into a turn, and when standing the weight drifts from leg to leg. While running, dribbling, defending or holding the ball, the neck keeps the eyes level and on the play however the trunk is bent.
- Feet stay on the floor. After the pose is built, each foot is checked against the court (heel, both sides of the ball of the foot, toe): none of it ever goes below the floor. A foot that is down is laid flat (unless it is meant to be tipped well up, like a push-off through the toes or a heel strike), and the leg reaches it by bending or straightening the knee and swinging the thigh (two-bone IK) while the foot keeps its turn. A foot coming down eases onto a soft floor over the last couple of centimetres, so the knee takes the landing smoothly; when standing, a foot hovering just above the court is set down on it. The dribble bounces a little wider and further out front, outside the bent knee, as in the reference footage.
- The stride is a real gait cycle, not a swing back and forth. The foot comes down heel first, toes up, a little ahead of the body; the knee gives as the weight comes on and the hips are lowest over the planted foot. Behind the body the heel peels off first and the foot pushes off through the toes; then the knee folds quickly to lift the foot clear and drives forward, and the lower leg unfolds late to reach for the next step. Picking the foot up and putting it down are different motions, so players don't look like they shuffle or drag their feet. While running the legs follow the stride closely (barely smoothed), and the feet keep the tip the stride asks for.
- Players look at the game. Everyone off the ball follows the ball with the head, then the neck, with a little turn of the chest (and now and then glances at the basket and back); the player with the ball looks at the rim he's attacking. Breathing gets deeper and faster with effort, from sprints and long runs, and settles while standing. Running arms are loose: the elbow opens on the backswing and the wrists trail. A landing is soaked up through the knees, hips and spine, harder the higher the jump, and a catch gives a little at the knees and waist.
- The ball never passes through a body either. Each frame it is tested against the torso (the jersey surface, in whichever of the chest / spine / hips frames it hangs off) and the legs (thigh and shin capsules) of every player near it, and pushed back out to the surface it went in through. A dribble is kept off the handler's own thigh and hip (the palm follows it); a just-caught ball is swung round the body to the chest instead of being pulled straight through it; a free ball that runs into someone comes off him, losing most of its speed; a pass slides round a defender pressed up on the passer; and when someone is pressed into the man holding the ball, it is the other body that gives way. Where the ball belongs jumps (a hold going into a pass or a jumper), it is carried there over a few frames, in the holder's own frame so it turns with him. A jumper's ball is handed from the dribble to the shooting palm as the arm comes up (longer when it comes from down by the knee), and a player with the ball in his hands turns no faster than it can be carried round, so it never whips across in a frame.
- Ball physics: ballistic flight with rim (torus), backboard and floor collisions; scripted makes get a soft rim, scripted misses a realistic rattle-out.
- 2K-style camera behind the offense (flips with possession) plus a broadcast camera and a cinematic multi-shot reel that plays an all-bot game behind the main menu with a red-and-blue/film-grain/scanline overlay.
- PWA: `public/manifest.json` + `public/sw.js` (app-shell precache, stale-while-revalidate runtime cache, installable on iOS/Android/desktop). Fullscreen, safe-area aware, portrait and landscape.
- Sound effects, the commentary, the crowd and the menu songs are recordings (see Presentation).

### Debug / test hooks

`?debug=1` shows the director telemetry in the HUD. `?autopilot=ai` lets the bots drive the controlled player, `?autopilot=stall` makes the controlled player hold the ball and run (an adversarial test of the director), `?speed=N` runs N simulation steps per frame, `?sidebets=accept` takes every side bet offered (`off` offers none). `window.__match` exposes the live match, `window.__hud` its overlays, `window.__sides` its side bets and `window.__platform` the platform client.

### Player models

Every player is a sculpted body and a sculpted head on the game's skeleton, in `public/models` (about 8 MB; fetched in the background when the game starts and kept by the service worker):

- `bodies/p0 p2 p3 p4 p5 .glb`: five builds, from a slight guard to a heavy centre, each also as `-lo` (a third of the triangles, used on phones). `bodyTypeFor` in `src/engine/models/playerModels.ts` picks one by position and height.
- `heads/c d e f g .glb`: five heads, picked by the player's hair style (brothers share one).

Each body is one mesh with one painted texture, a white kit on a dark-skinned athlete. The shader repaints it per player: the white becomes the team's jersey and shorts colours, the grey trim its trim, the skin the player's own tone, and the team name, number and surname are painted on a canvas (`paintKitDecal` in `src/engine/jersey.ts`) and projected onto the chest and back. The head's skin is tinted the same way and gets eyes that look where the player looks. The mesh is skinned to the game's 17 bones plus 12 helper bones (collarbones, a half-turn bone at each shoulder, elbow and knee, two forearm twist bones) that follow the pose so joints do not pinch. Each body's rest pose, bind matrices and kit measurements are in `src/engine/models/data.json`.

The models come from the developer's reskin build and are used as delivered; only their default look was ported (no outline or poster shading). If they cannot be fetched, the game draws the built-in players it used before (`src/engine/body.ts`), so it still runs.

**Menu idles.** On the court every movement is the game's own animation. In the menus (matchup, player pick, rookie, locker room) the players play ready-made clips instead: three standing idles, Mixamo animations baked onto the game's bones in `public/anim/clips.json` (20 frames a second, about 270 KB). Each side of a selector goes through its idles in its own order, one step every time the player shown there changes (another team, another player, a rookie's position or archetype; typing his name or number leaves him as he is), so flicking through teams never shows the same stance twice running. The same file has two dribbles on the spot, used only by the MyCareer tile's film (not in the selection screens). A clip only moves the body, so the ball is worked out from it (`Character.clipBall`): the game finds the hand that pumps up and down, keeps the ball on the palm while the hand pushes it down, lets it go at the bottom, takes it to the floor and brings it back up to meet the hand at the top. `tools/anim/bake.mjs` makes that file from Mixamo FBX files (any clip on the standard Mixamo skeleton works):

```
npx vite --port 5173
node tools/anim/bake.mjs idle=Idle.fbx ready=Offensive_Idle.fbx proud=Warrior_Idle.fbx dribble=Dribble.fbx dribble2=Dribble_2.fbx
```

The recorded menu videos and in-game replays always use the game's own animation.

### The crowd

Every seat in the stands is real geometry (one small mesh drawn once per seat, in the home team's colour), and about 95% of them have a spectator in them: some 3,600 fans in a 3,800-seat arena. Thousands of animated 3D figures would be far too much to draw, so the spectators are pictures of 3D figures instead. The figures are the game's own player models, dressed as fans, so the crowd is in the same style as the players.

- **The cast** (`tools/crowd/looks.ts`): 16 different fans. What differs between them is what a tint cannot change: build and height (a kid, big men, slight ones), skin tone, hair colour, a cap, a beanie or longer hair, the kind of top (a replica jersey on bare arms, a jersey over a T-shirt, a T-shirt, long sleeves), trousers or shorts, and how each one sits and cheers.
- **Dressing a player** (`tools/crowd/fan.ts`): a fan is a player's body and head with the body's own shader extended. Where the kit leaves skin, sleeves, a covered chest and trouser legs are painted by where the point is on the body; the hair takes any colour; hats and longer hair are small meshes on the head.
- **Poses** (`tools/crowd/poses.ts`): the resting poses are built by hand (the spine and head are turned, and the legs and arms bent to reach where the feet and hands go, by two-bone IK): hands on the thighs, hands in the lap, leaning in, sat back, arms folded, chin on a hand, on the phone, pointing. Everything livelier is a stretch of a Mixamo clip (`tools/crowd/clips.json`, baked onto the game's skeleton by `tools/anim/bake.mjs`). In the seat most fans clap (Sitting Clap, with the hands brought down from the face to the chest, where these big-headed figures would otherwise clap) and six pump a fist (Cheering While Sitting). On the feet: arms up and waving, arms thrown up out of a crouch, an ovation, a fist pump by the head, a fist punched high.
- **Every pose in between** (`poseFrame` in `tools/crowd/sheet.ts`, `between` in `fan.ts`): a picture cannot be bent from one pose into another while the game runs, so the bending is done when the pictures are made. Each fan has 26 of them, the stops along two paths out of its resting pose: 4 bringing its hands up and 6 through the clap or the pump; 8 getting to its feet (by way of the start of Standing Cheering, which rises out of a chair) and 7 through its cheer. In between two poses every bone is turned part way and the feet are kept on the floor.
- **The bake** (`tools/crowd/bake.mjs`): every picture is drawn from 8 sides, a little above eye level: 7 across the fan's front, 30 degrees apart, and one from behind (the game's cameras are over the court: over 99% of the fans on screen are seen from the front half). Each is drawn larger and averaged down, twice: once lit, once as a mask that says where the top (red) and its lettering and trim (green) are; then it is trimmed to the fan and packed. `public/crowd` gets `fans.webp` (4096 x 5776, the outline in alpha), `fans-mask.webp` and `fans.json` (where each of the 3,328 pictures is), about 6 MB together, and both sheets again at half size for phones (2.5 MB). What the sheet holds is in `src/engine/crowdLayout.ts`, which the game reads too.
- **In the game** (`src/engine/crowd.ts`): each fan is one flat card that stands upright, turns to face the camera and is just as big as the picture on it. The shader works out which side of the fan the camera is on and shows the picture taken from there. All of them are one draw call. The tops are white on the sheet and tinted per fan: over half of the home fans wear the home colours, about one fan in eight came for the visitors, the rest wear plain colours. Every fan also has a size, a slight turn in its seat, a brightness (the light falls off up the stands) and a number of its own; half are mirror images.
- **Moving** (`src/engine/crowdAnim.ts`): a fan shows one picture at a time, never a mix of two, and the next is always the one beside it on its path, so all it does is movement: up into the clap, to and fro (slowing at each end, as arms do), and back down the way it came; from clapping to its feet by way of putting its hands down. Each fan notices in its own time, so a stand rises as a ripple across half a second and settles over a second or two. A big moment holds for a while before the crowd starts to settle (about two and a half seconds for a dunk).
- **Reactions**: the game calls `Crowd.cheer(level, side)` on a basket, a block, a steal, a dunk and the final buzzer. The level decides how many of that side's fans clap and how many get to their feet (a free throw is some applause, a plain basket has most of the section clapping, a three lifts most of it, a dunk all of it), each fan at its own threshold and rhythm, and it wears off over a few seconds. The fans who pump a fist in their seat wait for a better play than a clap takes.

To change the crowd, edit the cast or the poses and bake again (the dev server must be running):

```bash
node tools/crowd/bake.mjs
```

It needs Playwright (set `PLAYWRIGHT` to its module path when it is not installed in the project) and Python 3 with numpy and Pillow. It takes about four minutes (four pages draw at once: `--jobs`).

To use another Mixamo animation (download it as FBX; "Without Skin" is enough), bake it into the crowd's own clip file and name a stretch of it in `EXCITED` (in the seat) or `CHEERS` (on the feet) in `poses.ts`: from and to, in seconds into the clip, the end nearer to resting first; the fan goes through it to and fro:

```bash
node tools/anim/bake.mjs --out=tools/crowd/clips.json sitclap=Sitting_Clap.fbx
```

### Menu videos

The main-menu loops and the All-Star contest pictures in `public/menu/` are recorded from the game: `tools/menu-video/capture.mjs` plays each scene in a headless browser, steps it at a fixed frame time and draws it frame by frame (so the result does not depend on how fast the machine renders), then encodes it with ffmpeg (H.264, no sound, the end cross-faded into the start). Quick Game is a dunk from a real bot game and All-Star a dunk from the contest, both in the game's own animation. The bot game is played twice, each time as the first game of a fresh page: once with no picture, which takes seconds and finds the frame the dunk ends on, then again drawn only from a little before it (a frame takes most of a second to draw in a headless browser, and the dunk can be minutes in). The two go the same way because the recorder seeds `Math.random`, plays no sound (when a sound plays depends on the real clock, and each one draws on `Math.random`, which the players' movement shares) and puts `Math.random` back where it was after drawing a frame (the renderer draws on it for ids when it first builds things). The fans' pictures are waited for before anything is drawn (`crowdReady` in `src/engine/crowd.ts`). MyCareer is one player alone in the arena working on his dribble, and Playoffs is the trophy presentation: the captain takes the trophy off its stand and lifts it over his head while the other four clap, then go wild as it goes up. Those two play Mixamo clips: the menu's dribble, and five that only the film uses (`tools/menu-video/clips.json`: a trophy lift, a clap, a cheer, a rally, a victory jump), baked with `tools/anim/bake.mjs --out=tools/menu-video/clips.json name=file.fbx ...`. The trophy (`makeTrophy` in `src/engine/props.ts`) has a straight level bar at the foot of each handle and waits exactly between the captain's fists at the bottom of his dip. His hands close round the bars as he goes down (`Character.gripBars`): each hand is turned so its bar runs through the hollow of the fist and put there by the arm (two-bone IK), and the fingers close round it (the hand mesh has no finger bones; the body shader bends the fingers closed in the wrist's own frame, `FIST` in `src/engine/models/playerModels.ts`). How far round the bar each hand is follows the clip, so the wrists roll round the bars as he lifts. Held, the trophy goes wherever his fists actually get to, so the bars always run through them. Each arena has its own hardwood (see `src/engine/floor.ts`): real strips of wood with staggered joints, in its own wood and layout. To record them again, run the dev server and:

```
npx vite --port 5173
node tools/menu-video/capture.mjs            # every scene; or name some: quick career playoffs allstar three skills
```

It needs Playwright (set `PLAYWRIGHT` to its module path when it is not installed in the project) and ffmpeg. The service worker leaves video requests to the network, because a cache cannot answer byte ranges.

## All-Star Saturday

All three contests are physics-based: every shot, pass and dunk is a real ball flight through the same rim, backboard and net collisions as the games, with no assists. `tests/contest.physics.test.ts` checks that clean releases go in from every contest spot and that the bots' planned misses never do.

- **3-Point Contest** (current NBA format): 70 seconds; five racks around the arc, each with four 1-point balls and a 2-point money ball; one all-money rack of your choice; two 3-point deep balls between the wings and the top of the key; 40 points maximum. Hold Shoot and release in the green; several balls can be in the air at once. Top 3 go to the final round.
- **Slam Dunk Contest** (freestyle): two dunks a round, up to three attempts each, five judges scoring 6-10. Nothing is picked from a menu; you build each dunk:
  - **Approach**: left stick slides your start spot round the arc (straight on, the wings, the baseline); Shoot starts the run, Sprint for more speed (a free-throw-line takeoff needs it).
  - **Run-up**: Lob button tosses it off the glass, Bounce button bounces it up for yourself, Pass flips it to a teammate on the wing who throws the alley-oop, and Screen (L1/LB/F) calls a teammate into the lane to jump over. Shoot takes off.
  - **In the air**: right stick (arrows / swipe) ↑ windmill, ↓ between the legs, ← → behind the back; Lob does a 360, Pass a reverse; Shoot slams. Moves chain as long as the flight lasts.
  - One third-person camera behind the dunker the whole time, and **slow motion** whenever there's a decision to make (the end of the run-up, the gather, and the flight until the slam).
  - It is all physical: a lob has to be caught (time the takeoff to the toss; a **JUMP!** cue shows a good moment), every move takes real air time, and the ball only goes down if your hand is over the rim. It is built so a beginner dunks it most of the time: slam can be pressed early (the dunker throws it down as soon as the hand gets there), and he finishes it himself if you never press it; moves that wouldn't finish in time are refused rather than wrecking the dunk; lobs are caught generously; and a teammate you'd clip ducks out of the way (no hurdle credit, but the dunk is still on). Judges reward difficulty, chaining, a clean finish and variety (they mark down something they've already seen from you); retries cost. Bots freestyle too, with combos chosen to score what the platform's round needs (`src/contests/dunkScore.ts`, unit tested). Top 2 go to the final.
- **Skills Challenge**, two halves on one clock. **First half** (classic course): weave the chairs on the blue-arrow side, hit the chest-pass target, make a layup at the far basket, then dribble back to the 3-point line at the first end and make a three. **Second half** (the same idea, new drills): cross over through the cones on the other side of the floor, bounce-pass it off the floor and up through a low target, dunk at the far basket, and finish with a logo three from about 9.4m. Every pass and shot must go in before you move on. The route is painted on the floor (the current leg lit), a green beacon marks the next objective, numbered signs mark the stations, and a step tracker and a how-to line say what to do with which button. Fastest 2 go to the final.

Bot turns can be watched at speed or skipped (Cross / A / Enter, or the SKIP button).

### Not implemented (yet)

Fouls other than reach-ins (shooting fouls, blocking/charging, and-ones), fouling out, substitutions/fatigue outside career moments, and online multiplayer.
