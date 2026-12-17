/**
 * The broadcast booth's script: every line the two commentators can say, by situation.
 *
 * Walt Hammond (play-by-play) is the old-school voice: decades on the call, gruff, measured,
 * fundamentals-minded and dry, but he rises with the big moments. He calls the game as it moves:
 * who has it, where it goes next, who is looking for what. Tre "Juice" Jarvis (colour) is new
 * generation: loves the game, knows very little about it, and hollers the moment something
 * happens: nonsense, whatever comes into his head, now and then the shooter's name ("{P}! Hits
 * it!", always shouted). Walt mostly lets him be.
 *
 * Lines are audio clips made ahead of time (tools/commentary). Tokens in braces:
 *   {P} the player the call is about, {A} the passer, {D} the defender on the wrong end of it.
 *       Names are their own clips, and how one is written picks how it is said:
 *         "{P}, brings it up."     carrying on into the sentence
 *         "{P}. For three..."      a statement on its own
 *         "{P}! With the hammer!"  shouted
 *         "Swings it to {P}."      "to Okafor." (the words before it run straight into the name)
 *         "Pulled down by {P}."    "by Okafor." (likewise)
 *       Nothing else comes between a phrase and a name ("pass from {A}" has no recording).
 *   {T} that player's team, {O} the other team, {W} the team in front, {AR} the arena. These are
 *       recorded inside the whole phrase, once per team ("The Krakens with it."), so they can sit
 *       anywhere, but only one of them per phrase and not right before "to/by {P}".
 *   {BY} "by six." and {PTS} "twenty-two points.": their own clips, at the end of a phrase.
 * Every category keeps lines with no player name, so a call still works for a name with no clip
 * (a career rookie's custom name). Juice only ever shouts a name ("{P}!"); teams and numbers are Walt's.
 *
 * Changing a line changes its clip: run `npm run commentary` to record the new lines.
 */

export type Speaker = 'pbp' | 'hype';
/** How hard a line is delivered. A line ending in "!" is read one step up from its category. */
export type Level = 'calm' | 'up' | 'big' | 'max';

export const BOOTH = {
  pbp: { name: 'Walt Hammond', role: 'Play-by-play' },
  hype: { name: 'Tre "Juice" Jarvis', role: 'Colour' },
} as const;

interface Cat {
  pbp?: string[];
  hype?: string[];
  /** Delivery for this situation (default: Walt up, Juice big). Calm is kept for the small talk. */
  level?: Partial<Record<Speaker, Level>>;
}

/** Single lines by situation and speaker. */
export const LINES: Record<string, Cat> = {
  // ---- Bringing it up ----
  bringUp: {
    pbp: [
      '{P}, brings it across the timeline.',
      '{P}, walks it up the floor.',
      '{P}, out top, looking it over.',
      '{P}, into the frontcourt.',
      '{P}, sets the table.',
      '{P}, dribbling out front, in no hurry.',
      '{P}, brings it up for them.',
      '{P}, gets them into their offense.',
      '{T} set it up in the half court.',
      'Here come {T}.',
      '{T} with the basketball.',
      '{T} bring it up.',
      'They work it around the perimeter.',
      'Patient with it out front.',
      'They get into their offense.',
      'Up the floor they come.',
    ],
  },
  pushBreak: {
    level: { pbp: 'big' },
    pbp: ['{P}, pushing it up the floor in a hurry!', '{P}, out on the break!', 'Here they come the other way!', '{T} are off and running!', 'They push the pace.', 'Quickly up the floor.'],
  },
  bringUpTrailing: {
    pbp: ['{T} need a bucket here. They trail {BY}', 'Down {BY}', '{T}, looking to cut into it. They are down {BY}'],
  },
  shotClockLow: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['Shot clock winding down!', 'Five on the shot clock.', 'They have got to get one up.', 'Clock is a problem here.', 'Running out of time on this trip.'],
    hype: ['Somebody, anybody, shoot the ball!', 'Walt, the little clock is almost out of numbers!'],
  },

  // ---- The ball moving: short notes between the fuller calls ----
  passShort: { pbp: ['To {P}.', '{P}.'] },
  passLead: {
    pbp: ['Over to {P}.', 'Swings it to {P}.', 'Back to {P}.', 'Across to {P}.', 'Now to {P}.', 'It goes to {P}.', 'Moves it along to {P}.', 'Reverses it to {P}.', 'On to {P}.', 'Quick pass to {P}.'],
  },
  /** After a few passes in a row: the whole picture rather than one more name. */
  passWhole: {
    pbp: ['They swing it around the perimeter.', 'Good ball movement here.', 'Side to side they go.', 'They keep it moving.', 'The ball is really moving now.', 'Everybody is touching it on this trip.'],
  },
  /** From inside the arc back out to a shooter. */
  passOut: {
    pbp: ['Kicks it out to {P}.', 'Back outside to {P}.', 'Out to {P}.', 'Kicked out to {P}, behind the arc.', 'He finds the open man outside.'],
  },
  /** Into the paint. */
  passIn: {
    pbp: ['Inside to {P}.', 'Down low to {P}.', 'Gets it in to {P}.', 'Dumps it down to {P}.', 'Feeds it inside to {P}.', 'They work it inside.'],
  },
  /** Where he caught it: said right after "to {P}." now and then. */
  whereCorner: { pbp: ['In the corner.', 'Deep in the corner.'] },
  whereWing: { pbp: ['On the wing.', 'Out on the wing.'] },
  whereTop: { pbp: ['At the top of the key.', 'Out top.'] },
  wherePost: { pbp: ['On the low block.', 'Down in the paint.'] },
  whereElbow: { pbp: ['At the elbow.', 'At the free throw line.'] },
  open: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['He is wide open!', 'Nobody near him!', 'They left him all alone!'],
    hype: ['Hello?! Is anybody going to guard that man?!'],
  },
  /** Holding the ball, reading the defense. */
  dwell: {
    pbp: [
      '{P}, sizes up his man.',
      '{P}, looking for an opening.',
      '{P}, surveys the floor.',
      '{P}, waits for the play to develop.',
      '{P}, with the dribble out top.',
      'He is looking for a lane to the basket.',
      'Nothing there yet.',
      'He probes the defense.',
      'Patient with the basketball.',
      'Looking for a cutter.',
      'The defense is holding its ground.',
      'He keeps his dribble alive.',
    ],
  },
  post: {
    pbp: ['{P}, backs his man down.', '{P}, goes to work in the post.', 'He has good position down low.', 'Working on the low block.'],
  },
  screen: {
    pbp: ['{P}, comes up to set the screen.', 'Screen set by {P}.', 'Here comes the screen.', 'A screen comes up top.', 'They run the pick and roll.', 'He calls for the pick.'],
  },
  moveCross: { pbp: ['Crosses over.', 'Quick crossover.', 'Changes hands with the dribble.'] },
  moveLegs: { pbp: ['Between the legs.', 'Goes through his legs with it.'] },
  moveBehind: { pbp: ['Behind the back.', 'Wraps it behind his back.'] },
  moveSpin: { pbp: ['Spins away from his man.', 'Spin move.'] },
  moveHesi: { pbp: ['A little hesitation.', 'Hesitation dribble.'] },
  /** A step-back that shook the defender. */
  stepback: {
    pbp: ['Steps back, and creates some room.', 'He creates space for himself.', 'Steps back, gets some daylight.', 'Shakes free with the step back.'],
  },
  drive: {
    level: { pbp: 'big' },
    pbp: [
      '{P}, drives the lane.',
      '{P}, puts it on the floor.',
      '{P}, attacks the basket.',
      '{P}, turns the corner.',
      '{P}, takes it hard to the rim.',
      'He gets a step on his man.',
      'Into the paint he goes.',
      'He knifes through the defense.',
      'Finds a lane, and takes it.',
    ],
  },

  // ---- Shot release (never says whether it goes in) ----
  shotThree: {
    level: { hype: 'max', pbp: 'big' },
    pbp: ['{P}, for three...', '{P}, from downtown...', '{P}, lets it fly...', '{P}, fires from deep...', '{P}, launches...', 'Three ball, on the way...', 'Pulls the trigger from deep...', 'Puts up the three...'],
    hype: [
      'For threeee!',
      'From downtown!',
      'Let it fly!',
      'Here it comes!',
      'Ohhh, he is pulling up!',
    ],
  },
  shotCorner: {
    level: { pbp: 'big' },
    pbp: ['{P}, from the corner...', '{P}, corner three...', 'From the corner...'],
  },
  shotDeep: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['{P}, from way downtown...', 'From thirty feet...', 'Oh, that is a long one...'],
    hype: ['From where?!', 'Whoa, whoa, that is way too far! Unless...'],
  },
  shotMid: {
    pbp: ['{P}, pulls up...', '{P}, jumper...', '{P}, rises and fires...', 'Fifteen footer...', 'Stops and pops...', 'Leaning in...', 'Pull up jumper...', 'From mid range...'],
  },
  shotFade: {
    pbp: ['{P}, fading away...', 'Turnaround jumper...', 'Falling away from the basket...'],
  },
  shotDrive: {
    level: { pbp: 'big' },
    pbp: ['{P}, drives...', '{P}, into the lane...', '{P}, attacks the basket...', '{P}, takes it right at him...', 'Goes hard to the rim...', 'Knifes into the paint...', 'Puts it up in traffic...', 'Floats one up...'],
  },
  /** The shot at the end of a drive Walt has already called. */
  shotFinish: {
    level: { pbp: 'big' },
    pbp: ['Puts it up in traffic...', 'Floats one up...', 'Goes up with it...', 'Lays it up...', 'Up and under...'],
  },
  shotDunk: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['{P}! Rises up!', '{P}! Going up with it!', 'He takes flight!', 'Look out below!', 'Cleared for takeoff!'],
    hype: ['Oh, he is taking off!', 'Look out below!', 'Uh oh! Here it comes!'],
  },
  shotOop: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['The lob!', 'Throws it up top!', '{A}! Tosses it up!'],
    hype: ['He threw it up there! Go get it!', 'Up, up, and away!'],
  },
  shotClutch: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['{P}! For the lead...', '{P}! For the tie...', 'Here is the shot...', 'For the win...'],
    hype: ['I cannot watch! Somebody tell me what happens!'],
  },

  // ---- Results ----
  make2: {
    level: { pbp: 'big' },
    pbp: [
      'Good.',
      'Knocks it down.',
      'Buries it.',
      'Bottom of the net.',
      'Count it.',
      'Drills it.',
      'Rattles it home.',
      'Right on target.',
      'Nothing but the bottom of the net.',
      'It is good!',
      'He hits!',
      'Puts it in!',
      'And he knocks it down.',
      'That one is good.',
      'He gets it to fall.',
      'Good shot by {P}.',
      'Another bucket by {P}.',
    ],
  },
  /** The make when nobody called the shot going up: the whole thing in one sentence. */
  make2Named: {
    level: { pbp: 'big' },
    pbp: ['{P}, knocks down the jumper.', '{P}, hits from mid range.', '{P}, gets it to fall.', '{P}, with the bucket.'],
  },
  make2Roll: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['Rolls around... and drops.', 'Gets the friendly roll.', 'The shooter\'s touch. It falls.', 'Hangs on the rim... and in!'],
    hype: ['That ball had to think it over first!', 'The rim said, come on in, friend!'],
  },
  make3: {
    level: { pbp: 'max', hype: 'max' },
    pbp: [
      'Got it!',
      'Good!',
      'Buries the three!',
      'Knocks it down from long range!',
      'Rips the net!',
      'Three pointer, good!',
      'Hits from downtown!',
      'Oh, he drills it!',
      'How about that! Three!',
      'And he connects from deep!',
      'A big three by {P}!',
      'That is three more by {P}!',
    ],
    hype: [
      'Bang!',
      'Bang bang!',
      'Splash! Get the lifeguard, somebody is drowning out there!',
      'Cash money! Put it in the bank!',
      'Ohh, that is wet!',
      'Butter! That was pure butter!',
      'Somebody get a mop, it is raining in here!',
      'Pass the hot sauce, because that man is cooking!',
      'Grandma, turn on the TV! You have got to see this!',
      'Bing, bang, boom, baby!',
      'Whoo! From way out yonder!',
      'Ding ding ding! We have a winner!',
      'Kaboom from downtown!',
      'That net did not even move! Did it go in? It went in!',
    ],
  },
  make3Named: {
    level: { pbp: 'max' },
    pbp: ['{P}, buries the three!', '{P}, knocks it down from deep!', '{P}, hits from downtown!', '{P}, connects from long range!'],
  },
  make3Deep: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['From the logo! Good!', 'From another area code! He hits!', 'Oh my, the range on that young man!'],
    hype: [
      'From the parking lot!',
      'He shot that from his car, Walt!',
      'That was from a whole other zip code!',
      'Wi-fi range! That man has unlimited data!',
      'He launched that from my mama\'s house!',
      'Who shoots from there?! He does!',
    ],
  },
  makeDrive: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['Lays it up and in.', 'Off the glass, good.', 'Kisses it off the window.', 'Finishes at the rim.', 'Scoops it up and in.', 'Tough finish in traffic!', 'With the left hand, good.', 'Gets it to go.', 'Floater, good.', 'Drops it in.', 'Goes up strong, and scores!'],
    hype: [
      'Too easy! He did not even break a sweat!',
      'Right through the front door! Did nobody lock it?',
      'Excuse me, pardon me, coming through!',
      'Like a hot knife through my aunt\'s cheesecake!',
    ],
  },
  makeDriveNamed: {
    level: { pbp: 'big' },
    pbp: ['{P}, lays it in.', '{P}, finishes at the rim.', '{P}, scores inside.', '{P}, gets to the rim and scores.'],
  },
  makeDunk: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Throws it down!', 'Slams it home!', 'With authority!', 'Oh, what a jam!', 'Flushes it!', 'Hammers it home!', 'A thunderous dunk!', 'Oh my goodness! What a slam!', 'Rocks the rim!', '{P}! With the hammer!', '{P}! Throws it down!'],
    hype: [
      'Oh! He just put that man on a poster!',
      'Kaboom! Somebody call the fire department!',
      'Great googly moogly! Did you see that?!',
      'He came down on him like a piano off a roof!',
      'That one is going to leave a mark!',
      'He threw that down with the fury of a thousand grandmas!',
      'Somebody check on that rim, it has a family!',
      'He just dunked on his whole family tree!',
      'That rim is going to need therapy!',
      'I just fell clean out of my chair!',
      'Good gracious alive! He tried to tear the whole thing down!',
      'That is disrespectful! I love it!',
      'Sweet potato pie! That man just flew!',
      'Well butter my biscuit! What was that?!',
      'He dunked that so hard my ears popped!',
      'Timber! Somebody yell timber!',
      'Ha ha ha! Oh, that is not even fair!',
      'That rim owed him money, and he came to collect!',
    ],
  },
  makeOop: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Alley-oop! Slams it down!', 'The lob, and the jam!', 'What a connection!', 'Up top, and he throws it down!', '{P}! Finishes the lob!'],
    hype: [
      'Air mail! Special delivery, baby!',
      'He caught that in the clouds!',
      'Was that a bird? Was that a plane? No! That was a dunk!',
      'Throw it up, bring it down! I love this game!',
      'He picked that out of the sky like an apple!',
      'Up there with the satellites, and he still caught it!',
    ],
  },
  makeTough: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Tough shot... and he hits it!', 'With a hand in his face! Good!', 'Oh, what a shot!', 'How did that go in?', 'Contested... and it falls!'],
    hype: [
      'Are you kidding me?!',
      'He had a whole grown man in his face! Did not matter!',
      'That is just rude! Who raised him?',
      'Stop it! He did not just make that!',
      'How?! Somebody explain that to me slowly!',
      'That is not fair! I am calling the police!',
    ],
  },
  makeClutch: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['He got it! Oh, he got it!', 'Yes! What a shot!', 'Oh, what a moment!', 'Good! How about that!', 'Bedlam in this building!', '{P}! Delivers!'],
    hype: ['Ice in his veins! That man is a walking freezer!', 'Cold blooded! Somebody get that man a sweater!', 'Nobody breathe! I am not breathing!', 'Clutch! Certified, stamped, and notarized!', 'I am going to pass out, Walt! Catch me!'],
  },
  /** Juice beating Walt to the result, shooter's name and all. Walt finishes the thought. */
  makeCall: {
    level: { hype: 'max' },
    hype: [
      '{P}! Hits it!',
      '{P}! Bang!',
      '{P}! Got it!',
      '{P}! Oh my goodness!',
      '{P}! Are you kidding me?!',
      'Bang!',
      'It is good! Ha ha!',
      'Money!',
      'Cash!',
      'Ohhh my!',
      'He hits it! He actually did that!',
    ],
  },
  /** Whatever comes into his head on a big play: said in place of the usual reaction now and then. */
  wild: {
    level: { hype: 'max' },
    hype: [
      'I felt that one in my teeth!',
      'I think I just swallowed my gum!',
      'I spilled my drink, and I do not even care!',
      'My hat flew off! I was not even wearing a hat!',
      'Somebody hold my nachos!',
      'I blacked out for a second! What happened?!',
      'Wait, hold on, what did I just see?!',
      'Whoo! Ha ha! Do that again!',
      'My mama is going to hear about this one!',
      'I need an adult! Somebody get me an adult!',
      'Oh, I am telling everybody I was here for that!',
      'That was so good it made me hungry!',
      'Ha ha ha! I love this game so much it hurts!',
      'Did that just happen? Somebody pinch me! Ow! Not that hard!',
    ],
  },
  makeTie: {
    level: { pbp: 'big' },
    pbp: ['And we are all tied up.', 'That ties the game.', 'A brand new ball game.', 'We are even again.'],
  },
  makeLeadChange: {
    level: { pbp: 'big' },
    pbp: ['And {T} take the lead.', 'That puts {T} in front.', '{T} back on top.', 'We have a lead change.'],
  },
  /** The scoring team is still behind. */
  trailBy: {
    pbp: ['{T} now trail {BY}', 'That brings {T} a little closer. They are down {BY}'],
  },
  miss: {
    pbp: [
      'No good.',
      'Off the mark.',
      'Rims out.',
      'Won\'t go.',
      'In and out.',
      'Off the back iron.',
      'Can\'t get it to fall.',
      'Not this time.',
      'Bounces away.',
      'He left it short.',
      'That one is long.',
      'It will not go.',
      'Front rim, no good.',
      'Too strong, off the back rim.',
      'That one rims out.',
    ],
  },
  missNamed: {
    pbp: ['{P}, cannot get it to go.', '{P}, off the mark.', '{P}, no good.', '{P}, misses.'],
  },
  missDunk: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Off the back iron! No good!', 'Oh, he missed the dunk!', 'The rim says no!', 'Can\'t get it down!'],
    hype: [
      'The rim said no, sir!',
      'Oh no! Oh, that is going on the blooper reel!',
      'That rim is undefeated, baby!',
      'Ooh! He is going to hear about that one at dinner!',
      'Ha ha ha! Oh no! I should not laugh! Ha!',
    ],
  },
  missFt: {
    pbp: ['Misses the free throw.', 'Off the rim.', 'Won\'t go.', 'No good.'],
  },
  makeFt: {
    pbp: ['Good.', 'Knocks it down.', 'Makes it.', 'Got it.', 'Nothing but net.', 'Hits it.'],
  },
  ftSetup: {
    pbp: ['{P}, to the line he goes.', '{P}, at the stripe.', 'Free throws coming.', 'To the line for two.'],
  },
  rebound: {
    pbp: ['{P}, with the rebound.', '{P}, cleans the glass.', '{P}, pulls it down.', 'Pulled down by {P}.', 'Rebound, grabbed by {P}.', 'Hauled in by {P}.', 'The rebound is taken by {P}.', 'Board, {T}.', 'They control the rebound.'],
  },
  offRebound: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['{P}! Offensive rebound!', 'Second chance, {T}!', 'They keep it alive!', 'Offensive board!', 'Kept alive by {P}!'],
    hype: ['He said, that one is mine!', 'He wanted that more than I want tacos!'],
  },
  assist: {
    level: { hype: 'up' },
    pbp: ['{A}, with the dime.', '{A}, great feed.', '{A}, found him.', 'Set up by {A}.', 'A nice find by {A}.', 'Beautiful pass.', 'Unselfish basketball.', 'That is how you share the ball.', 'What a look.'],
    hype: ['Sharing is caring, baby!', 'Now that is teamwork! Somebody frame that pass!'],
  },

  // ---- Defense and mistakes ----
  block: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Blocked!', 'Rejected!', 'Swatted away!', 'Denied at the rim!', 'Sends it back!', 'Gets a piece of it!', 'Not today!', '{P}! With the rejection!', '{P}! Says no!', 'Blocked by {P}!', 'Sent back by {P}!'],
    hype: [
      'Get that weak stuff out of here!',
      'Not in his house! Wipe your feet on the way out!',
      'Return to sender! Address unknown!',
      'He swatted that like a fly at a barbecue!',
      'Access denied! Wrong password!',
      'Get that garbage out of the kitchen!',
      'Nope! Take that home with you!',
      'Blocked into next Tuesday!',
      'He sent that thing to the concession stand!',
      'No sir! Not today, not tomorrow, not ever!',
    ],
  },
  steal: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Stolen!', 'Picked off!', 'Taken away!', 'Intercepted!', 'Poked away, and they have it!', 'Jumps the passing lane!', '{P}! With the steal!', '{P}! Picks his pocket!', 'Picked off by {P}!', 'Stolen by {P}!'],
    hype: [
      'Pickpocket! Check your wallets, everybody!',
      'Robbery! Somebody call the police!',
      'That is grand theft basketball!',
      'Yoink! Thank you very much!',
      'He took that man\'s lunch money!',
      'Caught him with his hand in the cookie jar!',
      'Gone! Like my paycheck on a Friday!',
    ],
  },
  turnover: {
    level: { hype: 'up' },
    pbp: ['Turnover.', 'Gives it away.', 'Throws it away.', 'Careless with the basketball.', 'A wasted possession.', 'Coughs it up.', 'That will not please the coach.'],
    hype: ['Oops! Butterfingers!', 'Who was that pass for? My cousin?'],
  },
  oob: {
    pbp: ['Out of bounds.', 'Stepped out.', 'On the line. Out.', 'Off his foot and out.'],
  },
  shotClockViolation: {
    level: { hype: 'up' },
    pbp: ['Shot clock violation.', 'They could not get a shot off.', 'The horn sounds. Twenty-four second violation.'],
    hype: ['Wait, there is a time limit?!'],
  },
  violation: {
    pbp: ['Violation.', 'And that is a violation.', 'Whistle. Violation.'],
  },
  foul: {
    level: { hype: 'up' },
    pbp: ['Whistle. Foul.', 'And there is a foul.', 'They got him on the arm.', '{P}, called for the foul.', '{P}, reaches in, and gets caught.', 'Foul on the floor.', 'The foul is committed by {P}.'],
    hype: ['What?! He barely touched him! Oh wait, no, he touched him.', 'Boo! Boo! Wait, which team do we like?'],
  },
  ankles: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Oh, the crossover!', 'He shook him!', 'Leaves him in the dust!', 'Oh, what a move!', 'Puts him on skates!', '{D}! Is on the floor!', '{P}! What a move!'],
    hype: [
      'Drops him!',
      'Sat him down! Somebody pull up a chair!',
      'Ankles! Somebody call a doctor! And a lawyer!',
      'He broke his ankles! He left them right there on the floor!',
      'He put that man in a blender and hit puree!',
      'That poor fella is still looking for his shoes!',
      'He is cooked! Somebody turn the oven off!',
      'Ooh! I felt that one in my knees!',
      'Skrrt! He hit the brakes and that man kept on driving!',
      'Down goes the defender! Timber!',
      'He left that man in a different time zone!',
    ],
  },
  pumpFake: {
    level: { hype: 'big' },
    pbp: ['Pump fake. Gets him in the air.', 'He bit on the fake.', 'Sells the fake.'],
    hype: ['He bit! Hook, line, and sinker!', 'He jumped at nothing! There was nobody home!'],
  },

  // ---- Situations ----
  heatingUp: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['{P}, is heating up.', '{P}, has it going tonight.', '{P}, feeling it.', '{P}! Again!', 'He cannot miss right now.', 'He is in a rhythm.', 'They have got to find him on defense.'],
    hype: [
      'He is on fire! Stop, drop, and roll!',
      'He is cooking! Somebody get that man an apron!',
      'Somebody guard him! My mom could do better than that!',
      'He is the main character tonight!',
      'They cannot stop him! And believe me, I could not either!',
      'He cannot miss! I am scared of him now!',
    ],
  },
  pointsUpdate: {
    pbp: ['{P}, now with {PTS}', '{P}, that gives him {PTS}', 'He is up to {PTS}'],
  },
  run: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['{T} on a run.', '{T} have all the momentum.', 'A big run here for {T}.', 'They are scoring in bunches.'],
    hype: ['Momentum! I can feel it in my bones!', 'Somebody call timeout! Can I call a timeout?'],
  },
  clutch: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['Under a minute to play. And it is tight.', 'Crunch time.', 'Every possession is precious now.', 'This is what you play for.'],
    hype: ['I am sweating through my good shirt, Walt!', 'Oh, my heart! My poor little heart!'],
  },
  scoreCheck: {
    pbp: ['{W} out in front {BY}', '{W} lead it {BY}', 'It is {W} on top {BY}'],
  },
  tied: {
    pbp: ['We are all square.', 'Tie ball game.', 'Dead even.'],
  },

  // ---- Breaks ----
  endQuarter: {
    level: { hype: 'up' },
    pbp: ['And that will do it for the quarter.', 'There is the horn.', 'That is the end of the period.'],
    hype: ['Snack break! Who wants nachos?', 'I need to sit down. Wait, I am sitting. I need a bigger chair.'],
  },
  halftime: {
    level: { hype: 'up' },
    pbp: ['And that is halftime.', 'The horn sounds, and we go to the half.', 'We have reached the half.', 'At the half, {W} lead it {BY}'],
    hype: ['Halftime! I am getting nachos! Walt, you want nachos?', 'What a half! I need a nap and a sandwich!'],
  },
  halftimeTied: {
    pbp: ['All tied up at the half.', 'Even at the break.'],
  },
  overtime: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['We are going to overtime!', 'Free basketball, folks!', 'We need an extra session!'],
    hype: ['Bonus basketball! It is like finding fries at the bottom of the bag!', 'There is more?! Nobody told me there could be more!'],
  },
  final: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['And that is the ball game!', 'That will do it! {W} win it!', 'The final horn sounds! {W} take it!', 'Ball game! {W} get it done!', '{W} close it out!'],
    hype: ['Good night! Drive home safe, everybody!', 'Game over! Turn out the lights!', 'That is a wrap! Somebody get the bow!', 'Whoo! I am going to need a nap after that one!'],
  },
  finalBlowout: {
    pbp: ['A dominant performance by {W}.', 'Start to finish, it was {W}.', 'This one was never in doubt.'],
  },
  finalClose: {
    level: { pbp: 'big' },
    pbp: ['What a game!', 'They will be talking about that one for a while.', 'A classic, right down to the wire.'],
  },
};

/** Juice hollering over the call: short and loud, the instant something wild happens. */
export const INTERRUPTS: string[] = [
  'Oh!',
  'Ohhh!',
  'Ohhh my!',
  'Bang!',
  'Boom!',
  'Wham!',
  'Whoa!',
  'Walt!',
  'Whoo!',
  'Mercy!',
  'Yowza!',
  'Kablammo!',
  'Hoo doggy!',
  'Hot diggity!',
  'Good golly!',
  'Oh my goodness!',
  'Stop it!',
  'No way!',
  'Come on!',
  'Are you serious?!',
  'Oh, baby!',
  'Get out of here!',
  'Wait, what?!',
  'Lord have mercy!',
  'Holy guacamole!',
  'Shut the front door!',
  'Great googly moogly!',
  'Hippity dippity doo!',
  'Ding dang doodle!',
  'Hoo wee, mama!',
  'Bippity bop bam!',
  'Jumping jehoshaphat!',
  'Flim flam kablam!',
  'Wowee wow wow!',
  'Ha ha! What?!',
];

/**
 * Back-and-forths for dead time (free throws, inbounds, breaks).
 *
 * Walt talks basketball and Juice runs with it; Walt does not answer back. `tail` is Walt finally
 * biting, and `rare` marks an exchange that only works with Walt answering him: both are saved
 * for the odd night when Juice gets to him (the booth allows one a game, at most).
 */
export interface Exchange {
  /** When it can be used. */
  when: 'dead' | 'intro' | 'halftime' | 'blowout' | 'close' | 'final' | 'afterDunk' | 'afterThree' | 'afterBlock' | 'afterMiss' | 'afterAnkles';
  lines: [Speaker, string][];
  tail?: [Speaker, string][];
  rare?: boolean;
}

export const EXCHANGES: Exchange[] = [
  // Openers.
  { when: 'intro', lines: [['pbp', 'Good evening, everybody, and welcome to {AR}. I\'m Walt Hammond, alongside Tre Jarvis.'], ['hype', 'It is Juice, Walt! Everybody calls me Juice!']], tail: [['pbp', 'Nobody calls you Juice.']] },
  { when: 'intro', lines: [['pbp', 'A packed house tonight at {AR}.'], ['hype', 'It is so loud in here, Walt! I love it!']], tail: [['pbp', 'I am sitting right next to you.']] },
  { when: 'intro', lines: [['pbp', 'Welcome to {AR}, everybody. We have got a good one for you tonight.'], ['hype', 'I have been waiting for this all day! I skipped breakfast!']], tail: [['pbp', 'That is not healthy.']] },
  { when: 'intro', lines: [['pbp', 'Here we go from {AR}. Walt Hammond, with Juice Jarvis.'], ['hype', 'He said it! Did everybody hear that? Juice!']], tail: [['pbp', 'I regret it already.']] },
  { when: 'intro', lines: [['pbp', 'Hello again, everybody, from {AR}. Should be a dandy.'], ['hype', 'I am rooting for everybody tonight! Every last one of them!']] },

  // Dead time: Walt on the game, Juice on whatever that reminds him of.
  { when: 'dead', lines: [['pbp', 'Back in my day, we called that a set shot.'], ['hype', 'Back in your day, they had a basketball?']] },
  { when: 'dead', lines: [['pbp', 'Fundamentals win basketball games.'], ['hype', 'So do dunks, Walt!']] },
  { when: 'dead', lines: [['pbp', 'They have got to take care of the basketball.'], ['hype', 'Hold it like a little baby!']], tail: [['pbp', 'That would be a travel.']] },
  { when: 'dead', lines: [['pbp', 'I have called over four thousand games.'], ['hype', 'And this is the best one, right? Right, Walt?']], tail: [['pbp', 'It is a game.']] },
  { when: 'dead', lines: [['pbp', 'Good ball movement on that last trip.'], ['hype', 'It got me moving too, Walt! Look at me go!']], tail: [['pbp', 'Please stay in your seat.']] },
  { when: 'dead', lines: [['pbp', 'They call it a free throw for a reason.'], ['hype', 'Because it is free! Just like my advice!']] },
  { when: 'dead', lines: [['pbp', 'You want to establish the post early.'], ['hype', 'Post! Like on my phone! Post it! Like it! Share it!']], tail: [['pbp', 'A different kind of post.']] },
  { when: 'dead', lines: [['pbp', 'A lot of basketball left to be played.'], ['hype', 'Good! I want all of it! Give me every last drop!']] },
  { when: 'dead', lines: [['pbp', 'The bench is engaged tonight.'], ['hype', 'Engaged? Congratulations to them!']], tail: [['pbp', 'Not that kind of engaged.']] },
  { when: 'dead', lines: [['pbp', 'Good defensive stance. Feet apart, hands active.'], ['hype', 'That is how I stand at the buffet!']] },
  { when: 'dead', lines: [['pbp', 'Both teams are getting good looks tonight.'], ['hype', 'I am getting a good look too! Front row, baby!']] },
  { when: 'dead', lines: [['pbp', 'The pace has really picked up.'], ['hype', 'So has my heart rate!']] },
  { when: 'dead', lines: [['pbp', 'That is textbook spacing on the floor.'], ['hype', 'I never read the textbook, but I love the pictures!']] },
  { when: 'dead', lines: [['pbp', 'You have to box out on every possession.'], ['hype', 'I box out at the grocery store! Nobody gets my parking spot!']] },
  { when: 'dead', lines: [['pbp', 'Defense travels, as they say.'], ['hype', 'I travel too! Mostly to the snack bar!']] },
  { when: 'dead', lines: [['pbp', 'They are moving well without the ball.'], ['hype', 'I move great without the ball! I have never once had it!']] },
  { when: 'dead', lines: [['pbp', 'Conditioning becomes a factor late in games like this.'], ['hype', 'I am worn out just watching them run!']] },
  { when: 'dead', lines: [['pbp', 'Both coaches will want better shot selection.'], ['hype', 'I select every shot! Shoot them all, I say!']] },
  // Juice on his own; Walt lets it go by.
  { when: 'dead', lines: [['hype', 'These seats are so close, I can smell the sneakers.']], tail: [['pbp', 'Please do not describe that.']] },
  { when: 'dead', lines: [['hype', 'If I was out there, I would dunk it every single time.']], tail: [['pbp', 'You are five foot nine.'], ['hype', 'In my heart, I am seven feet tall!']] },
  { when: 'dead', lines: [['hype', 'I bet you I could guard him.']], tail: [['pbp', 'You could not guard a vending machine.'], ['hype', 'Me and that vending machine have history!']] },
  { when: 'dead', lines: [['hype', 'Is the ball bigger tonight? It looks bigger.']], tail: [['pbp', 'It is the same ball, Juice.']] },
  { when: 'dead', lines: [['hype', 'I love this game so much, I would watch it for free! Wait, am I getting paid for this?']] },
  { when: 'dead', lines: [['hype', 'Somebody tell my mama I am on TV!']] },
  { when: 'dead', lines: [['hype', 'Look at all these tall people! Where do they even buy their pants?']] },
  { when: 'dead', lines: [['hype', 'I still do not know what a zone defense is, and now I am too scared to ask.']] },
  // Only when Walt is in the mood to answer him.
  { when: 'dead', rare: true, lines: [['hype', 'Hey Walt, how many points is a dunk worth?'], ['pbp', 'Two, Juice.'], ['hype', 'Two?! That is a crime!']] },
  { when: 'dead', rare: true, lines: [['hype', 'Walt, who is your favorite player?'], ['pbp', 'I appreciate anybody who boxes out.'], ['hype', 'That is the saddest thing I have ever heard.']] },
  { when: 'dead', rare: true, lines: [['hype', 'Walt, what is a pick and roll?'], ['pbp', 'One man sets a screen for the ball handler, then rolls to the basket.'], ['hype', 'Oh! Like a sandwich!'], ['pbp', 'No.']] },
  { when: 'dead', rare: true, lines: [['hype', 'My uncle says he played in this league.'], ['pbp', 'Did he?'], ['hype', 'No.']] },
  { when: 'dead', rare: true, lines: [['hype', 'Walt, do you ever get excited?'], ['pbp', 'I was excited once. Nineteen eighty-seven.'], ['hype', 'What happened?'], ['pbp', 'Heck of a box out.']] },
  { when: 'dead', rare: true, lines: [['hype', 'Walt, did you see? They put me on the kiss cam!'], ['pbp', 'They did not.'], ['hype', 'Well, in my heart they did.']] },
  { when: 'dead', rare: true, lines: [['hype', 'Who is that guy? The tall one!'], ['pbp', 'They are all tall, Juice.'], ['hype', 'The really tall one!']] },

  // After big plays.
  { when: 'afterDunk', lines: [['hype', 'Walt, did you see that?!']], tail: [['pbp', 'I saw it, Juice. I have eyes.']] },
  { when: 'afterDunk', lines: [['hype', 'Walt, I am going to need a minute.']], tail: [['pbp', 'Take all the time you need.']] },
  { when: 'afterDunk', lines: [['pbp', 'A very athletic finish.'], ['hype', 'Athletic?! That was a crime against that poor rim!']] },
  { when: 'afterDunk', lines: [['hype', 'Walt, I think we have to stop the game after that.']], tail: [['pbp', 'We are not stopping the game.']] },
  { when: 'afterThree', lines: [['pbp', 'Good shooting form on that one.'], ['hype', 'Good form?! That was art, Walt! Hang it in a museum!']] },
  { when: 'afterThree', lines: [['hype', 'I would like to formally request that one be worth five points.']], tail: [['pbp', 'Request denied.']] },
  { when: 'afterThree', lines: [['pbp', 'Feet set, elbow in, follow through.'], ['hype', 'Walt, you sound like a cooking show.']] },
  { when: 'afterBlock', lines: [['pbp', 'Good verticality on the contest.'], ['hype', 'Verticality! I do not know what that means, but yes!']] },
  { when: 'afterBlock', lines: [['hype', 'He sent that ball to another dimension!']], tail: [['pbp', 'He sent it out of bounds.']] },
  { when: 'afterMiss', lines: [['hype', 'He will make the next one! I believe in him!']], tail: [['pbp', 'Statistically, perhaps.']] },
  { when: 'afterMiss', lines: [['pbp', 'Just a little strong with that one.'], ['hype', 'The rim moved! I saw it move!']] },
  { when: 'afterAnkles', lines: [['hype', 'Is he okay down there? Somebody go check on his ankles.']], tail: [['pbp', 'His ankles are fine.'], ['hype', 'Well, his pride is not!']] },
  { when: 'afterAnkles', lines: [['pbp', 'A quick change of direction there.'], ['hype', 'Change of direction?! He changed that man\'s whole life!']] },

  // Game states.
  { when: 'blowout', lines: [['hype', 'Walt, is it over? Can it please be over?']], tail: [['pbp', 'There is still time, Juice.'], ['hype', 'Not for them, there is not!']] },
  { when: 'blowout', lines: [['pbp', 'This one has gotten away from them.'], ['hype', 'Far away! Like, different area code away!']] },
  { when: 'close', lines: [['pbp', 'A tight one. Both sides trading baskets.'], ['hype', 'I chewed off all my fingernails! I am starting on yours, Walt!']], tail: [['pbp', 'Do not touch my hands.']] },
  { when: 'close', lines: [['hype', 'I cannot take this, Walt! I am a fragile man!']], tail: [['pbp', 'Then breathe, Juice.']] },
  { when: 'halftime', lines: [['pbp', 'A well played first half.'], ['hype', 'Well played? That was the greatest half in human history!']], tail: [['pbp', 'It was fine.']] },
  { when: 'halftime', lines: [['pbp', 'Both sides will want to clean up the defensive rotations.'], ['hype', 'And the vibes, Walt! Do not forget those!']] },
  { when: 'halftime', rare: true, lines: [['hype', 'Walt, what do they need to fix at halftime?'], ['pbp', 'Defensive rotations, and shot selection.'], ['hype', 'Huh. I was going to say vibes.']] },
  { when: 'final', lines: [['hype', 'Walt, that was the best game I have ever seen!']], tail: [['pbp', 'You say that every night.'], ['hype', 'And every night, I am right!']] },
  { when: 'final', lines: [['pbp', 'For Juice Jarvis, I\'m Walt Hammond. Good night, everybody.'], ['hype', 'Good night! Go hug somebody! Not Walt though, he does not like it!']] },
];

export const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
];
export function numberWords(n: number): string {
  if (n <= 20) return NUMBER_WORDS[n];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty'][Math.floor(n / 10)];
  return n % 10 ? `${tens}-${NUMBER_WORDS[n % 10]}` : tens;
}
/** {BY}: margins we have clips for (1..MAX_BY), {PTS}: points totals (MIN_PTS..MAX_PTS). */
export const MAX_BY = 30;
export const MIN_PTS = 8;
export const MAX_PTS = 50;

/**
 * How a surname is spelled for the voice when the plain spelling is read wrong. Only names that
 * need it; everything else is read as written.
 */
export const SAY: Record<string, string> = {
  Mbeki: 'Embecky',
  Xu: 'Shoo',
  Nwosu: 'Nuwosu',
  Ndiaye: 'Enjai',
  Thibodeaux: 'Tibbadoe',
  Arceneaux: 'Arsenoh',
  Gobert: 'Gobear',
  Etienne: 'Ettyen',
  Toure: 'Tooray',
  Osei: 'Osay',
  Jaquez: 'Hahkez',
  Udeh: 'Ooday',
  Ujiri: 'Oojeery',
  Uzoma: 'Oozoma',
  Umoh: 'Oomo',
  Yildiz: 'Yildeez',
  Vucevic: 'Voochevitch',
  Vukovic: 'Vookovitch',
  Jovanovic: 'Yovanovitch',
  Jokubaitis: 'Yokubytis',
  Sengun: 'Shengoon',
  Iwundu: 'Eewoondoo',
  Ekwueme: 'Eckwaymay',
  Chukwu: 'Chookwoo',
  Ilunga: 'Eeloonga',
  Yeboah: 'Yehboah',
  Oyelaran: 'Oyelahran',
  Dosunmu: 'Dosoomoo',
  Cissoko: 'Seesoko',
  Onuaku: 'Onooahkoo',
  Thybulle: 'Thighbull',
  Oturu: 'Otooroo',
  Nunez: 'Noonyez',
  Uribe: 'Ooreebay',
  Zubac: 'Zoobotch',
};
