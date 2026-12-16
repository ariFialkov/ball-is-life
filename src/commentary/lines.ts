/**
 * The broadcast booth's script: every line the two commentators can say, by situation.
 *
 * Walt Hammond (play-by-play) is the old-school voice: decades on the call, gruff, measured,
 * fundamentals-minded and dry, but he rises with the big moments. Tre "Juice" Jarvis (colour) is
 * new generation: loves the game, knows very little about it (he does not even know the players'
 * names), and hollers when something wild happens.
 *
 * Lines are audio clips made ahead of time (tools/commentary). Tokens in braces:
 *   {P} the player the call is about, {A} the passer, {D} the defender on the wrong end of it.
 *       Names are their own clips, said as their own beat, so write them as one: "{P}. Brings it
 *       up." or "What a move! {P}!" ("!" = shouted). Never mid-phrase ("pass from {A} to...").
 *   {T} that player's team, {O} the other team, {W} the team in front, {AR} the arena. These are
 *       recorded inside the whole phrase, once per team ("The Krakens with it."), so they can sit
 *       anywhere, but only one of them per phrase.
 *   {BY} "by six." and {PTS} "twenty-two points.": their own clips, at the end of a phrase.
 * Every category keeps lines with no player name, so a call still works for a name with no clip
 * (a career rookie's custom name). Only Walt says names.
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
  /** Delivery for this situation (default: Walt calm, Juice big). */
  level?: Partial<Record<Speaker, Level>>;
}

/** Single lines by situation and speaker. */
export const LINES: Record<string, Cat> = {
  // ---- Possession flow (Walt, conversational) ----
  bringUp: {
    pbp: [
      '{P}. Brings it across the timeline.',
      '{P}. Walks it up the floor.',
      '{P}. Out top, looking it over.',
      '{P}. Into the frontcourt.',
      '{P}. Sets the table.',
      '{P}. Dribbling out front, in no hurry.',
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
  bringUpTrailing: {
    pbp: ['{T} need a bucket here. They trail {BY}', 'Down {BY}', '{T}, looking to cut into it. They are down {BY}'],
  },
  shotClockLow: {
    level: { pbp: 'up', hype: 'big' },
    pbp: ['Shot clock winding down!', 'Five on the shot clock.', 'They have got to get one up.', 'Clock is a problem here.', 'Running out of time on this trip.'],
    hype: ['Shoot it! Somebody, anybody, shoot the ball!', 'The little clock! Watch the little clock!'],
  },

  // ---- Shot release (never says whether it goes in) ----
  shotThree: {
    level: { pbp: 'up' },
    pbp: ['{P}. For three...', '{P}. From downtown...', '{P}. Lets it fly...', '{P}. Fires from the wing...', '{P}. Launches...', 'Three ball, on the way...', 'Steps back, puts up a three...', 'From the corner...', 'Catch and shoot...', 'Pulls the trigger from deep...'],
  },
  shotDeep: {
    level: { pbp: 'up', hype: 'big' },
    pbp: ['{P}. From way downtown...', 'From thirty feet...', 'Oh, that is a long one...'],
    hype: ['From WHERE?!', 'Whoa, whoa, that is way too far! Unless...'],
  },
  shotMid: {
    pbp: ['{P}. Pulls up...', '{P}. Jumper...', '{P}. Rises and fires...', '{P}. Fading away...', 'Elbow jumper...', 'Fifteen footer...', 'Stops and pops...', 'Turnaround jumper...', 'Leaning in...', 'Baseline jumper...'],
  },
  shotDrive: {
    level: { pbp: 'up' },
    pbp: ['{P}. Drives...', '{P}. Into the lane...', '{P}. Attacks the basket...', '{P}. Takes it right at him...', 'Goes hard to the rim...', 'Knifes into the paint...', 'Puts it up in traffic...', 'Floats one up...'],
  },
  shotDunk: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['{P}! Rises up!', '{P}! Going up with it!', 'He takes flight!', 'Look out below!', 'Cleared for takeoff!'],
    hype: ['Oh, he is going UP!', 'Look out, look out, look OUT!', 'Uh oh! Here it comes!'],
  },
  shotOop: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['The lob!', 'Throws it up top!', '{A}! Tosses it up!'],
    hype: ['He threw it up there! Go get it!', 'Up, up, and away!'],
  },
  shotClutch: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['{P}! For the lead...', '{P}! For the tie...', 'Here is the shot...', 'For the win...'],
    hype: ['I cannot watch! Somebody tell me what happens!'],
  },

  // ---- Results ----
  make2: {
    level: { pbp: 'up' },
    pbp: ['Good.', 'Got it.', 'Knocks it down.', 'Yes.', 'Buries it.', 'Bottom of the net.', 'Count it.', 'Drills it.', 'Rattles it home.', 'Right on target.', 'Nothing but the bottom of the net.', 'It is good!', 'He hits!', 'Puts it in!'],
  },
  make2Roll: {
    level: { pbp: 'up', hype: 'big' },
    pbp: ['Rolls around... and drops.', 'Gets the friendly roll.', 'The shooter\'s touch. It falls.', 'Hangs on the rim... and in!'],
    hype: ['It was thinking about it! That ball was THINKING about it!', 'The rim said, come on in, friend!'],
  },
  make3: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['Got it!', 'Good!', 'Yes!', 'Buries the three!', 'Knocks it down from long range!', 'Rips the net!', 'Three pointer, good!', 'Hits from downtown!', 'Oh, he drills it!', 'How about that! Three!', 'And he connects from deep!'],
    hype: ['Splash! Get the lifeguard, somebody is drowning out there!', 'Cash money! Put it in the bank!', 'Ohh, that is WET!', 'Ring the bell! School is in session!', 'Somebody get a mop, it is raining in here!', 'Pass the hot sauce, because that man is cooking!', 'Grandma, turn on the TV! You have got to see this!', 'Bing, bang, boom, baby!', 'Three! That is the big one! I know that one!', 'Whoo! From way out yonder!'],
  },
  make3Deep: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['From the logo! Good!', 'From another area code! He hits!', 'Oh my, the range on that young man!'],
    hype: ['From the PARKING LOT!', 'He shot that from his car, Walt! From his CAR!', 'That was from a whole other zip code!', 'Wi-fi range! That man has unlimited data!'],
  },
  makeDrive: {
    level: { pbp: 'up', hype: 'big' },
    pbp: ['Lays it up and in.', 'Off the glass, good.', 'Kisses it off the window.', 'Finishes at the rim.', 'Scoops it up and in.', 'Tough finish in traffic!', 'With the left hand, good.', 'Gets it to go.', 'Floater, good.', 'Drops it in.', 'Goes up strong, and scores!'],
    hype: ['Too easy! That is just too easy!', 'Right through the front door! Did nobody lock it?'],
  },
  makeDunk: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Throws it down!', 'Slams it home!', 'With authority!', 'Oh, what a jam!', 'Flushes it!', 'Hammers it home!', 'A thunderous dunk!', 'Oh my goodness! What a slam!', 'Rocks the rim!', '{P}! With the hammer!', '{P}! Throws it down!'],
    hype: [
      'OH! He just put that man on a POSTER!',
      'Kaboom! Somebody call the fire department!',
      'Great googly moogly! Did you SEE that?!',
      'Oh no he did NOT! Oh yes he DID!',
      'Somebody check on that rim, it has a family!',
      'He just dunked on his whole family tree!',
      'That rim is going to need therapy!',
      'I just fell clean out of my chair!',
      'Good gracious alive! He tried to tear the whole thing down!',
      'That is DISRESPECTFUL! I love it!',
      'Sweet potato pie! He flew! That man FLEW!',
      'Well butter my biscuit! What was THAT?!',
    ],
  },
  makeOop: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Alley-oop! Slams it down!', 'The lob, and the jam!', 'What a connection!', 'Up top, and he throws it down!', '{P}! Finishes the lob!'],
    hype: ['Air mail! Special delivery, baby!', 'He caught that in the CLOUDS!', 'Was that a bird? Was that a plane? No! That was a DUNK!', 'Throw it up, bring it down! I love this game!'],
  },
  makeTough: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['Tough shot... and he hits it!', 'With a hand in his face! Good!', 'Oh, what a shot!', 'How did that go in?', 'Contested... and it falls!'],
    hype: ['Are you KIDDING me?!', 'He had a whole grown man in his face! Did not matter!', 'That is just rude! Rude, I tell you!', 'Stop it! He did NOT just make that!'],
  },
  makeClutch: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['He got it! He GOT it!', 'Yes! What a shot!', 'Oh, what a moment!', 'Good! How about that!', 'Bedlam in this building!', '{P}! Delivers!'],
    hype: ['ICE in his veins! That man is a walking freezer!', 'Cold blooded! Somebody get that man a sweater!', 'Nobody breathe! I am not breathing!', 'Clutch! Certified, stamped, and notarized!', 'I am going to pass out, Walt! Catch me!'],
  },
  makeTie: {
    level: { pbp: 'up' },
    pbp: ['And we are all tied up.', 'That ties the game.', 'A brand new ball game.', 'Knotted up.'],
  },
  makeLeadChange: {
    level: { pbp: 'up' },
    pbp: ['And {T} take the lead.', 'That puts {T} in front.', '{T} back on top.', 'We have a lead change.'],
  },
  miss: {
    pbp: ['No good.', 'Off the mark.', 'Misses.', 'Rims out.', 'Won\'t go.', 'In and out.', 'Off the back iron.', 'Front rim.', 'Long.', 'Short.', 'Can\'t get it to fall.', 'Not this time.', 'Too strong.', 'Bounces away.'],
  },
  missDunk: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['Off the back iron! No good!', 'Oh, he missed the dunk!', 'The rim says no!', 'Can\'t get it down!'],
    hype: ['The rim said NO, sir!', 'Oh no! Oh, that is going on the blooper reel!', 'That rim is undefeated, baby!', 'Ooh! He is going to hear about that one at dinner!'],
  },
  missFt: {
    pbp: ['Misses the free throw.', 'Off the rim.', 'Won\'t go.', 'No good.'],
  },
  makeFt: {
    pbp: ['Good.', 'Knocks it down.', 'Makes it.', 'Got it.', 'Nothing but net.', 'Hits it.'],
  },
  ftSetup: {
    pbp: ['{P}. To the line he goes.', '{P}. At the stripe.', 'Free throws coming.', 'To the line for two.'],
  },
  rebound: {
    pbp: ['{P}. With the rebound.', '{P}. Cleans the glass.', '{P}. Pulls it down.', 'Rebound.', 'Board, {T}.', 'They control the rebound.'],
  },
  offRebound: {
    level: { pbp: 'up', hype: 'big' },
    pbp: ['{P}! Offensive rebound!', 'Second chance, {T}!', 'They keep it alive!', 'Offensive board!'],
    hype: ['Mine! He said, that is MINE!', 'He wanted that more than I want tacos!'],
  },
  assist: {
    pbp: ['{A}. With the dime.', '{A}. Great feed.', '{A}. Found him.', 'Beautiful pass.', 'Unselfish basketball.', 'That is how you share the ball.', 'What a look.'],
  },

  // ---- Defense and mistakes ----
  block: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['Blocked!', 'Rejected!', 'Swatted away!', 'Denied at the rim!', 'Sends it back!', 'Gets a piece of it!', 'Not today!', '{P}! With the rejection!', '{P}! Says no!'],
    hype: [
      'Get that weak stuff OUT of here!',
      'Not in his house! Not in anybody\'s house!',
      'Return to sender! Address unknown!',
      'He swatted that like a fly at a barbecue!',
      'Denied! Access denied! Wrong password!',
      'Get that garbage out of the kitchen!',
      'No, no, NO! Take that home with you!',
    ],
  },
  steal: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['Stolen!', 'Picked off!', 'Taken away!', 'Intercepted!', 'Poked away, and they have it!', 'Jumps the passing lane!', '{P}! With the steal!', '{P}! Picks his pocket!'],
    hype: ['Pickpocket! Check your wallets, everybody!', 'Robbery! Somebody call the police!', 'That is grand theft basketball!', 'Yoink! Thank you very much!', 'He took that man\'s lunch money!', 'Caught him with his hand in the cookie jar!'],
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
    hype: ['Wait, there is a TIME limit?!'],
  },
  violation: {
    pbp: ['Violation.', 'And that is a violation.', 'Whistle. Violation.'],
  },
  foul: {
    level: { hype: 'up' },
    pbp: ['Whistle. Foul.', 'And there is a foul.', 'They got him on the arm.', '{P}. Called for the foul.', '{P}. Reaches in, and gets caught.', 'Foul on the floor.'],
    hype: ['What?! He barely touched him! Oh wait, no, he touched him.', 'Boo! Boo! Wait, which team do we like?'],
  },
  ankles: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['Oh, the crossover!', 'He shook him!', 'Leaves him in the dust!', 'Oh, what a move!', 'Puts him on skates!', '{D}! Is on the floor!', '{P}! What a move!'],
    hype: [
      'Ankles! Somebody call a doctor! Call TWO doctors!',
      'He broke his ankles! He left them right there on the floor!',
      'He put that man in a blender and hit puree!',
      'That poor fella is still looking for his shoes!',
      'He is cooked! Somebody turn the oven off!',
      'Ooh! I felt that one in MY knees!',
      'Skrrt! He hit the brakes and that man kept on driving!',
    ],
  },
  pumpFake: {
    level: { hype: 'big' },
    pbp: ['Pump fake. Gets him in the air.', 'He bit on the fake.', 'Sells the fake.'],
    hype: ['He bit! Hook, line, and sinker!', 'He jumped at nothing! At NOTHING!'],
  },

  // ---- Situations ----
  heatingUp: {
    level: { pbp: 'up', hype: 'max' },
    pbp: ['{P}. Is heating up.', '{P}. Has it going tonight.', '{P}. Feeling it.', '{P}. Again!', 'He cannot miss right now.', 'He is in a rhythm.', 'They have got to find him on defense.'],
    hype: ['He is on FIRE! Stop, drop, and roll!', 'He is cooking! Somebody get that man an apron!', 'Guard him! Somebody! Anybody! My mom could guard him better!', 'He is the main character tonight!', 'They cannot stop him! I could not stop him! Nobody can stop him!'],
  },
  pointsUpdate: {
    pbp: ['{P}. Now with {PTS}', '{P}. That gives him {PTS}', 'He is up to {PTS}'],
  },
  run: {
    level: { pbp: 'up', hype: 'big' },
    pbp: ['{T} on a run.', '{T} have all the momentum.', 'A big run here for {T}.', 'They are scoring in bunches.'],
    hype: ['Momentum! I can feel it in my bones!', 'Timeout! Somebody call timeout! Can I call a timeout?'],
  },
  clutch: {
    level: { pbp: 'up', hype: 'big' },
    pbp: ['Under a minute to play. And it is tight.', 'Crunch time.', 'Every possession is precious now.', 'This is what you play for.'],
    hype: ['I am sweating! Walt, are you sweating? I am sweating!', 'Oh, my heart! My poor little heart!'],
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
    hype: ['Snack break! Who wants nachos?', 'I need to sit down. Wait, I am sitting down. I need to sit down MORE.'],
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
    level: { pbp: 'big', hype: 'max' },
    pbp: ['We are going to overtime!', 'Free basketball, folks!', 'We need an extra session!'],
    hype: ['Bonus basketball! It is like finding fries at the bottom of the bag!', 'There is MORE?! Nobody told me there could be more!'],
  },
  final: {
    level: { pbp: 'big', hype: 'max' },
    pbp: ['And that is the ball game!', 'That will do it! {W} win it!', 'The final horn sounds! {W} take it!', 'Ball game! {W} get it done!', '{W} close it out!'],
    hype: ['Good night! Drive home safe, everybody!', 'Game over! Turn out the lights!', 'That is a wrap! Somebody get the bow!', 'Whoo! I am going to need a nap after that one!'],
  },
  finalBlowout: {
    pbp: ['A dominant performance by {W}.', 'Start to finish, it was {W}.', 'This one was never in doubt.'],
  },
  finalClose: {
    level: { pbp: 'up' },
    pbp: ['What a game!', 'They will be talking about that one for a while.', 'A classic, right down to the wire.'],
  },
};

/** Juice cutting in over Walt: short and loud, hollered the instant something wild happens. */
export const INTERRUPTS: string[] = [
  'OH!',
  'Whoa!',
  'WALT!',
  'Oh my goodness!',
  'Stop it!',
  'No WAY!',
  'Come ON!',
  'Hold up!',
  'Are you serious?!',
  'Oh, baby!',
  'Get out of here!',
  'Wait, WHAT?!',
  'Lord have mercy!',
  'Sweet sassafras!',
  'Holy guacamole!',
  'Shut the front door!',
];

/** Walt picking his thread back up after being talked over. */
export const RESUMES: string[] = [
  'As I was saying.',
  'Anyway.',
  'Thank you, Juice.',
  'Yes. That was something.',
  'If I may continue.',
  'Juice, please.',
  'My ears, Juice.',
  'Indeed.',
  'Settle down, son.',
  'That is one way to put it.',
  'You done?',
];

/** Back-and-forths for dead time (free throws, inbounds, breaks): alternating speakers. */
export interface Exchange {
  /** When it can be used. */
  when: 'dead' | 'intro' | 'halftime' | 'blowout' | 'close' | 'final' | 'afterDunk' | 'afterThree' | 'afterBlock' | 'afterMiss' | 'afterAnkles';
  lines: [Speaker, string][];
}

export const EXCHANGES: Exchange[] = [
  // Openers.
  { when: 'intro', lines: [['pbp', 'Good evening, everybody, and welcome to {AR}. I\'m Walt Hammond, alongside Tre Jarvis.'], ['hype', 'Juice! Call me Juice! Everybody calls me Juice!'], ['pbp', 'Nobody calls you Juice.']] },
  { when: 'intro', lines: [['pbp', 'A packed house tonight at {AR}.'], ['hype', 'It is so loud in here, Walt! I love it!'], ['pbp', 'I am sitting right next to you.']] },
  { when: 'intro', lines: [['pbp', 'Welcome to {AR}, everybody. We have got a good one for you tonight.'], ['hype', 'I have been waiting for this all day! I skipped breakfast!'], ['pbp', 'That is not healthy.']] },
  { when: 'intro', lines: [['pbp', 'Here we go from {AR}. Walt Hammond, with Juice Jarvis.'], ['hype', 'He said Juice! He finally said Juice!'], ['pbp', 'I regret it already.']] },
  { when: 'intro', lines: [['pbp', 'Hello again, everybody, from {AR}. Should be a dandy.'], ['hype', 'Which ones are we rooting for?'], ['pbp', 'We are impartial, Juice.'], ['hype', 'Then I am rooting for everybody!']] },

  // Dead time.
  { when: 'dead', lines: [['hype', 'Hey Walt, how many points is a dunk worth?'], ['pbp', 'Two, Juice.'], ['hype', 'Two?! That is a crime!']] },
  { when: 'dead', lines: [['pbp', 'Back in my day, we called that a set shot.'], ['hype', 'Back in your day, they had a basketball?']] },
  { when: 'dead', lines: [['hype', 'If I was out there, I would dunk it every single time.'], ['pbp', 'You are five foot nine.'], ['hype', 'In my heart, I am seven feet tall!']] },
  { when: 'dead', lines: [['pbp', 'Fundamentals win basketball games.'], ['hype', 'So do dunks, Walt! So do dunks!']] },
  { when: 'dead', lines: [['hype', 'Walt, who is your favorite player?'], ['pbp', 'I appreciate anybody who boxes out.'], ['hype', 'That is the saddest thing I have ever heard.']] },
  { when: 'dead', lines: [['pbp', 'They have got to take care of the basketball.'], ['hype', 'Like a baby! Hold it like a little baby!'], ['pbp', 'That would be a travel.']] },
  { when: 'dead', lines: [['hype', 'Is the ball bigger tonight? It looks bigger.'], ['pbp', 'It is the same ball, Juice.']] },
  { when: 'dead', lines: [['pbp', 'I have called over four thousand games.'], ['hype', 'And this is the best one, right? Right, Walt?'], ['pbp', 'It is a game.']] },
  { when: 'dead', lines: [['hype', 'I bet you I could guard him.'], ['pbp', 'You could not guard a vending machine.'], ['hype', 'Me and that vending machine have history!']] },
  { when: 'dead', lines: [['pbp', 'Good ball movement on that last trip.'], ['hype', 'The ball is moving! I am moving! Everybody is moving!'], ['pbp', 'Please stay in your seat.']] },
  { when: 'dead', lines: [['hype', 'Walt, what is a pick and roll?'], ['pbp', 'One man sets a screen for the ball handler, then rolls to the basket.'], ['hype', 'Oh! Like a sandwich!'], ['pbp', 'No.']] },
  { when: 'dead', lines: [['pbp', 'They call it a free throw for a reason.'], ['hype', 'Because it is free! Just like my advice!']] },
  { when: 'dead', lines: [['hype', 'My uncle says he played in this league.'], ['pbp', 'Did he?'], ['hype', 'No.']] },
  { when: 'dead', lines: [['pbp', 'You want to establish the post early.'], ['hype', 'Post! Like on my phone! Post it! Like it! Share it!'], ['pbp', 'A different kind of post.']] },
  { when: 'dead', lines: [['hype', 'Walt, do you ever get excited?'], ['pbp', 'I was excited once. Nineteen eighty-seven.'], ['hype', 'What happened?'], ['pbp', 'Heck of a box out.']] },
  { when: 'dead', lines: [['pbp', 'A lot of basketball left to be played.'], ['hype', 'Good! I want all of it! Give me every last drop!']] },
  { when: 'dead', lines: [['hype', 'These seats are so close, I can smell the sneakers.'], ['pbp', 'Please do not describe that.']] },
  { when: 'dead', lines: [['pbp', 'The bench is engaged tonight.'], ['hype', 'Engaged? Congratulations to them!'], ['pbp', 'Not that kind of engaged.']] },
  { when: 'dead', lines: [['hype', 'Walt, did you see? They put me on the kiss cam!'], ['pbp', 'They did not.'], ['hype', 'Well, in my heart they did.']] },
  { when: 'dead', lines: [['hype', 'Who is that guy? The tall one!'], ['pbp', 'They are all tall, Juice.'], ['hype', 'The REALLY tall one!']] },
  { when: 'dead', lines: [['pbp', 'Good defensive stance. Feet apart, hands active.'], ['hype', 'That is how I stand at the buffet!']] },

  // Big plays: Juice reacts, Walt responds.
  { when: 'afterDunk', lines: [['hype', 'Walt! Walt, did you see that?!'], ['pbp', 'I saw it, Juice. I have eyes.']] },
  { when: 'afterDunk', lines: [['hype', 'I need a minute. Walt, I need a minute.'], ['pbp', 'Take all the time you need.']] },
  { when: 'afterDunk', lines: [['pbp', 'A very athletic finish.'], ['hype', 'Athletic?! That was a crime against that poor rim!']] },
  { when: 'afterDunk', lines: [['hype', 'Should we stop the game? I think we should stop the game.'], ['pbp', 'We are not stopping the game.']] },
  { when: 'afterThree', lines: [['pbp', 'Good shooting form on that one.'], ['hype', 'Good form?! That was art, Walt! Hang it in a museum!']] },
  { when: 'afterThree', lines: [['hype', 'I would like to formally request that one be worth five points.'], ['pbp', 'Request denied.']] },
  { when: 'afterThree', lines: [['pbp', 'Feet set, elbow in, follow through.'], ['hype', 'Walt, you sound like a cooking show.']] },
  { when: 'afterBlock', lines: [['pbp', 'Good verticality on the contest.'], ['hype', 'Verticality! I do not know what that means, but YES!']] },
  { when: 'afterBlock', lines: [['hype', 'He sent that ball to another dimension!'], ['pbp', 'He sent it out of bounds.']] },
  { when: 'afterMiss', lines: [['hype', 'He will make the next one! I believe in him!'], ['pbp', 'Statistically, perhaps.']] },
  { when: 'afterMiss', lines: [['pbp', 'Just a little strong with that one.'], ['hype', 'The rim moved! I saw it move!']] },
  { when: 'afterAnkles', lines: [['hype', 'Are his ankles okay? Somebody go check on his ankles.'], ['pbp', 'His ankles are fine.'], ['hype', 'Well, his pride is not!']] },
  { when: 'afterAnkles', lines: [['pbp', 'A quick change of direction there.'], ['hype', 'Change of direction?! He changed that man\'s whole life!']] },

  // Game states.
  { when: 'blowout', lines: [['hype', 'Walt, is it over? Can it please be over?'], ['pbp', 'There is still time, Juice.'], ['hype', 'Not for them, there is not!']] },
  { when: 'blowout', lines: [['pbp', 'This one has gotten away from them.'], ['hype', 'Far away! Like, different area code away!']] },
  { when: 'close', lines: [['pbp', 'A tight one. Both sides trading baskets.'], ['hype', 'I chewed off all my fingernails! I am starting on yours, Walt!'], ['pbp', 'Do not touch my hands.']] },
  { when: 'close', lines: [['hype', 'I cannot take this! I literally cannot take it!'], ['pbp', 'Then breathe, Juice.']] },
  { when: 'halftime', lines: [['pbp', 'A well played first half.'], ['hype', 'Well played? That was the greatest half in human history!'], ['pbp', 'It was fine.']] },
  { when: 'halftime', lines: [['hype', 'Walt, what do they need to fix at halftime?'], ['pbp', 'Defensive rotations, and shot selection.'], ['hype', 'Huh. I was going to say vibes.']] },
  { when: 'final', lines: [['hype', 'Walt, that was the best game I have ever seen!'], ['pbp', 'You say that every night.'], ['hype', 'And every night, I am right!']] },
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
  Yildiz: 'Yilldiz',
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
