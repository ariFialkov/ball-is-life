/**
 * The broadcast booth's script: every line the two commentators can say, by situation.
 *
 * Walt Hammond (play-by-play) is the old-timer: decades on the call, gruff, gravelly, fundamentals
 * first, with an old announcer's turns of phrase, and he rises with the big moments. He calls the
 * game as it moves: who has it, where it goes next, who is looking for what. Tre "Juice" Jarvis
 * (colour) is a loudmouth with a voice like a gravel road: he knows very little basketball and
 * hollers the moment something happens, crude, full of innuendo, whatever comes into his head,
 * now and then the shooter's name ("{P}! Hits it!", always shouted). Walt mostly lets him be.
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
    pbp: [
      '{P}, pushing it up the floor in a hurry!',
      '{P}, out on the break!',
      'Here they come the other way!',
      '{T} are off and running!',
      'They push the pace.',
      'Quickly up the floor.',
      'And away they go!',
    ],
  },
  bringUpTrailing: {
    pbp: ['{T} need a bucket here. They trail {BY}', 'Down {BY}', '{T}, looking to cut into it. They are down {BY}'],
  },
  shotClockLow: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['Shot clock winding down!', 'Five on the shot clock.', 'They have got to get one up.', 'Clock is a problem here.', 'Running out of time on this trip.'],
    hype: ['Shoot it! Somebody shoot the damn thing!', 'The clock is dying, fellas! Get it up!'],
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
    hype: ['Nobody on him! He is standing out there naked!', 'Wide open! You could park a truck out there!'],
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
      'Bombs away!',
      'Fire in the hole!',
      'He pulls it out and lets it go!',
    ],
  },
  shotCorner: {
    level: { pbp: 'big' },
    pbp: ['{P}, from the corner...', '{P}, corner three...', 'From the corner...'],
  },
  shotDeep: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['{P}, from way downtown...', 'From thirty feet...', 'Oh, that is a long one...'],
    hype: ['From where?!', 'That is too deep! He cannot be serious!'],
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
    hype: ['Oh, he is taking off!', 'Look out below!', 'Here comes the pain!', 'Get out of his way!'],
  },
  shotOop: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['The lob!', 'Throws it up top!', '{A}! Tosses it up!'],
    hype: ['He threw it up there! Go get it!', 'Up top! Go get it, big fella!'],
  },
  shotClutch: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['{P}! For the lead...', '{P}! For the tie...', 'Here is the shot...', 'For the win...'],
    hype: ['Oh, my chest! I cannot watch!', 'Big stones or go home! Here it comes!'],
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
    hype: [
      'It teased that rim all the way around and still went in!',
      'Rolled around in there like it paid for the room!',
    ],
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
      'By golly, he drills it!',
    ],
    hype: [
      'Bang!',
      'Bang bang!',
      'Baaang!',
      'Cash! Straight cash!',
      'Wet! That is soaking wet!',
      'Splash! Somebody get that man a towel!',
      'Dagger! Twist it!',
      'Right in their eye!',
      'He just pulled their pants down from thirty feet!',
      'Pure filth! I need a shower!',
      'Bottoms! Nothing but the bottom of the net!',
      'Money! All day long!',
      'Stroked it! Oh, he stroked that one!',
      'That is nasty! Somebody call his mother!',
      'Kaboom from downtown!',
      'Right in your face from way out!',
      'Bing, bang, boom!',
      'That net is filthy now!',
      'He is not shy! He will pull it out anywhere!',
      'Got them! Right between the eyes!',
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
      'He shot that from the men\'s room!',
      'From another zip code! Are you kidding me?!',
      'From out there?! Nobody goes that deep!',
      'He launched that from the beer line!',
      'Who shoots from there?! He does!',
      'He is unconscious from out there!',
    ],
  },
  makeDrive: {
    level: { pbp: 'big', hype: 'big' },
    pbp: [
      'Lays it up and in.',
      'Off the glass, good.',
      'Kisses it off the window.',
      'Finishes at the rim.',
      'Scoops it up and in.',
      'Tough finish in traffic!',
      'With the left hand, good.',
      'Gets it to go.',
      'Floater, good.',
      'Drops it in.',
      'Goes up strong, and scores!',
      'The old fashioned way, off the glass.',
    ],
    hype: [
      'Too easy! Right down main street!',
      'Went right through him! Did not even buy him dinner!',
      'All the way in, and nobody stopped him!',
      'He took him to the rack and left him there!',
      'Bumped, grabbed, and he still finished!',
      'Walked right in like he owns the joint!',
    ],
  },
  makeDriveNamed: {
    level: { pbp: 'big' },
    pbp: ['{P}, lays it in.', '{P}, finishes at the rim.', '{P}, scores inside.', '{P}, gets to the rim and scores.'],
  },
  makeDunk: {
    level: { pbp: 'max', hype: 'max' },
    pbp: [
      'Throws it down!',
      'Slams it home!',
      'With authority!',
      'Oh, what a jam!',
      'Flushes it!',
      'Hammers it home!',
      'A thunderous dunk!',
      'Oh my goodness! What a slam!',
      'Rocks the rim!',
      '{P}! With the hammer!',
      '{P}! Throws it down!',
      'Goodness gracious, what a slam!',
    ],
    hype: [
      'Thunders it down!',
      'He just balls on faced him!',
      'Oh! He put that man on a poster!',
      'Good lord, he hammered that one!',
      'Rammed it home! No mercy!',
      'He came down on him like a piano off a roof!',
      'That one is going to leave a mark!',
      'Somebody get that man a body bag!',
      'He put his whole groin in that man\'s grill!',
      'Filthy! Absolutely filthy!',
      'He tried to tear the whole rim off!',
      'That is disrespectful! I love it!',
      'Somebody check that man\'s pulse! He just got buried!',
      'He climbed him like a ladder and slammed it!',
      'Bang! Right on top of his head!',
      'He mounted him and threw it down!',
      'That rim is going to need a cigarette!',
      'Nasty! That is just plain nasty!',
      'He dunked that so hard I spilled my beer!',
      'Good night, nurse! He crushed it!',
      'He sat on his shoulders and slammed it!',
      'He just ended that man\'s whole career!',
    ],
  },
  makeOop: {
    level: { pbp: 'max', hype: 'max' },
    pbp: ['Alley-oop! Slams it down!', 'The lob, and the jam!', 'What a connection!', 'Up top, and he throws it down!', '{P}! Finishes the lob!'],
    hype: [
      'Up top, and he hammers it!',
      'Caught it and crushed it!',
      'He plucked that out of the rafters and slammed it!',
      'Air mail! Signed, sealed, and slammed!',
      'Throw it anywhere near him, he will put it in!',
      'What a lob! What a finish! I need to sit down!',
    ],
  },
  makeTough: {
    level: { pbp: 'max', hype: 'max' },
    pbp: [
      'Tough shot... and he hits it!',
      'With a hand in his face! Good!',
      'Oh, what a shot!',
      'How did that go in?',
      'Contested... and it falls!',
      'Well, I will be! It went in!',
    ],
    hype: [
      'Are you kidding me?!',
      'Right in his mug! Did not matter!',
      'A hand in his face, a body on his hip, and he still got it off!',
      'That is just rude!',
      'How?! He was wearing that man like a jacket!',
      'Stop it! He did not just make that!',
      'That man has got some stones on him!',
    ],
  },
  makeClutch: {
    level: { pbp: 'max', hype: 'max' },
    pbp: [
      'He got it! Oh, he got it!',
      'Yes! What a shot!',
      'Oh, what a moment!',
      'Good! How about that!',
      'Bedlam in this building!',
      '{P}! Delivers!',
      'Katie, bar the door!',
    ],
    hype: [
      'Ice cold! That man has ice water in his veins!',
      'Stones! Great big brass ones!',
      'Cold blooded! He is a stone cold killer!',
      'He wanted every last bit of that one!',
      'Dagger! Right through the heart!',
      'I am about to pass out, Walt!',
    ],
  },
  /** Juice beating Walt to the result, shooter's name and all. Walt finishes the thought. */
  makeCall: {
    level: { hype: 'max' },
    hype: [
      '{P}! Hits it!',
      '{P}! Bang!',
      '{P}! Got it!',
      '{P}! Oh my!',
      '{P}! Are you kidding me?!',
      'Bang!',
      'Money!',
      'Cash!',
      'Wet!',
      'Ohhh my!',
      'Got it! Ha ha!',
      'Buries it!',
      'Right in the hole!',
    ],
  },
  /** Whatever comes into his head on a big play: said in place of the usual reaction now and then. */
  wild: {
    level: { hype: 'max' },
    hype: [
      'I felt that one in my fillings!',
      'I think I just swallowed my gum!',
      'I spilled my beer, and I do not even care!',
      'I need a cold shower after that one!',
      'I just pulled something, Walt, and I am not telling you what!',
      'I blacked out for a second! What happened?!',
      'Ha ha! Do that again, you animal!',
      'My wife is going to ask why I am sweating!',
      'Somebody get me a cigarette! I do not even smoke!',
      'I am too old to get this worked up!',
      'That did things to me, Walt! Things!',
      'I got goosebumps in places I did not know I had!',
      'Hoo! Is it hot in here, or is that just him?',
      'I am going to need a minute and a stiff drink!',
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
      'Could not get it in! It happens to every man!',
      'Ha! Right off the iron! That is embarrassing!',
      'All that windup and nothing to show for it!',
      'That rim is undefeated, baby!',
      'Ooh! That is going on the blooper reel!',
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
    hype: [
      'Mine! Get off of it!',
      'He went up there and ripped it away from them!',
      'That is big boy stuff on the glass!',
    ],
  },
  assist: {
    level: { hype: 'up' },
    pbp: ['{A}, with the dime.', '{A}, great feed.', '{A}, found him.', 'Set up by {A}.', 'A nice find by {A}.', 'Beautiful pass.', 'Unselfish basketball.', 'That is how you share the ball.', 'What a look.'],
    hype: [
      'What a dish! Served it up on a plate!',
      'He put it right in his hands! Gift wrapped!',
      'Threaded it! Right through the eye of the needle!',
    ],
  },

  // ---- Defense and mistakes ----
  block: {
    level: { pbp: 'max', hype: 'max' },
    pbp: [
      'Blocked!',
      'Rejected!',
      'Swatted away!',
      'Denied at the rim!',
      'Sends it back!',
      'Gets a piece of it!',
      'Not today!',
      '{P}! With the rejection!',
      '{P}! Says no!',
      'Blocked by {P}!',
      'Sent back by {P}!',
      'Not in this lifetime!',
    ],
    hype: [
      'Get that weak stuff out of here!',
      'Not in his house!',
      'Get that trash out of here!',
      'Return to sender!',
      'He smacked that into the cheap seats!',
      'Denied! Go home and cry about it!',
      'No! Absolutely not! Sit down!',
      'He spanked that right out of there!',
      'Rejected! Like me at the prom!',
      'Not today, not tomorrow, not ever!',
      'Stuffed him like a turkey!',
      'He said, not tonight, sweetheart!',
    ],
  },
  steal: {
    level: { pbp: 'max', hype: 'max' },
    pbp: [
      'Stolen!',
      'Picked off!',
      'Taken away!',
      'Intercepted!',
      'Poked away, and they have it!',
      'Jumps the passing lane!',
      '{P}! With the steal!',
      '{P}! Picks his pocket!',
      'Picked off by {P}!',
      'Stolen by {P}!',
      'Highway robbery!',
    ],
    hype: [
      'Pickpocket! Check your wallets!',
      'Robbery! In broad daylight!',
      'Ripped him! Took it right off his hip!',
      'Yoink! Thank you very much!',
      'He took his lunch money and his dignity!',
      'Caught him with his pants down!',
      'Stripped him clean!',
      'Gone! Like my paycheck on a Friday!',
    ],
  },
  turnover: {
    level: { hype: 'up' },
    pbp: ['Turnover.', 'Gives it away.', 'Throws it away.', 'Careless with the basketball.', 'A wasted possession.', 'Coughs it up.', 'That will not please the coach.'],
    hype: [
      'Who was that to?! The hot dog guy?!',
      'Oh, that is ugly! Take that back!',
      'Slipped right out! Wash your hands, fella!',
    ],
  },
  oob: {
    pbp: ['Out of bounds.', 'Stepped out.', 'On the line. Out.', 'Off his foot and out.'],
  },
  shotClockViolation: {
    level: { hype: 'up' },
    pbp: ['Shot clock violation.', 'They could not get a shot off.', 'The horn sounds. Twenty-four second violation.'],
    hype: ['Twenty-four seconds, and they could not get it off!'],
  },
  violation: {
    pbp: ['Violation.', 'And that is a violation.', 'Whistle. Violation.'],
  },
  foul: {
    level: { hype: 'up' },
    pbp: ['Whistle. Foul.', 'And there is a foul.', 'They got him on the arm.', '{P}, called for the foul.', '{P}, reaches in, and gets caught.', 'Foul on the floor.', 'The foul is committed by {P}.'],
    hype: [
      'Oh, come on! He barely touched him!',
      'He got all of him on that one! Buy the man dinner first!',
      'That is a mugging! Somebody call a cop!',
    ],
  },
  ankles: {
    level: { pbp: 'max', hype: 'max' },
    pbp: [
      'Oh, the crossover!',
      'He shook him!',
      'Leaves him in the dust!',
      'Oh, what a move!',
      'Puts him on skates!',
      '{D}! Is on the floor!',
      '{P}! What a move!',
      'Oh, brother, what a move!',
    ],
    hype: [
      'Drops him!',
      'Sat him down! Pull up a chair!',
      'Ankles! Somebody call a doctor!',
      'Broke him! Snapped him right in half!',
      'He put that man in a blender!',
      'Left him flat on his backside!',
      'He is cooked! Stick a fork in him!',
      'Ooh! I felt that one in my knees!',
      'He undressed him! Right there in front of everybody!',
      'Down goes the defender! Timber!',
      'He left his jock strap at the three point line!',
      'Shook him right out of his shorts!',
    ],
  },
  pumpFake: {
    level: { hype: 'big' },
    pbp: ['Pump fake. Gets him in the air.', 'He bit on the fake.', 'Sells the fake.'],
    hype: [
      'He bit! Hook, line, and sinker!',
      'He jumped at nothing! Get down from there, you fool!',
      'Got him up and left him hanging!',
    ],
  },

  // ---- Situations ----
  heatingUp: {
    level: { pbp: 'big', hype: 'max' },
    pbp: [
      '{P}, is heating up.',
      '{P}, has it going tonight.',
      '{P}, feeling it.',
      '{P}! Again!',
      'He cannot miss right now.',
      'He is in a rhythm.',
      'They have got to find him on defense.',
      'He is hotter than a two dollar pistol.',
    ],
    hype: [
      'He is on fire! Somebody hose him down!',
      'He is cooking! Get out of his kitchen!',
      'Guard him! Somebody put a body on that man!',
      'They cannot stop him! They cannot even slow him down!',
      'He cannot miss! He is feeling himself tonight!',
      'Hot hand! Do not touch him, you will get burned!',
    ],
  },
  pointsUpdate: {
    pbp: ['{P}, now with {PTS}', '{P}, that gives him {PTS}', 'He is up to {PTS}'],
  },
  run: {
    level: { pbp: 'big', hype: 'big' },
    pbp: [
      '{T} on a run.',
      '{T} have all the momentum.',
      'A big run here for {T}.',
      'They are scoring in bunches.',
      'They are pouring it on.',
    ],
    hype: ['They are getting run out of their own building!', 'Somebody call a timeout before this gets ugly!'],
  },
  clutch: {
    level: { pbp: 'big', hype: 'big' },
    pbp: ['Under a minute to play. And it is tight.', 'Crunch time.', 'Every possession is precious now.', 'This is what you play for.'],
    hype: ['I am sweating right through my shirt, Walt!', 'This is it! Tighten up your shorts, fellas!'],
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
    hype: ['That is the quarter! Somebody get me a beer!', 'I need to sit down. I am sitting down. I need a drink.'],
  },
  halftime: {
    level: { hype: 'up' },
    pbp: ['And that is halftime.', 'The horn sounds, and we go to the half.', 'We have reached the half.', 'At the half, {W} lead it {BY}'],
    hype: ['Halftime! I need a drink and a cold towel!', 'What a half! Somebody wring me out!'],
  },
  halftimeTied: {
    pbp: ['All tied up at the half.', 'Even at the break.'],
  },
  overtime: {
    level: { pbp: 'max', hype: 'max' },
    pbp: [
      'We are going to overtime!',
      'Free basketball, folks!',
      'We need an extra session!',
      'Hold on to your hats, folks! Overtime!',
    ],
    hype: ['More?! Oh, yes! Give it to me!', 'Free basketball! I am not going anywhere!'],
  },
  final: {
    level: { pbp: 'max', hype: 'max' },
    pbp: [
      'And that is the ball game!',
      'That will do it! {W} win it!',
      'The final horn sounds! {W} take it!',
      'Ball game! {W} get it done!',
      '{W} close it out!',
      'That is all she wrote, folks!',
    ],
    hype: [
      'Good night! Get home safe, you animals!',
      'Game over! Turn out the lights!',
      'That is it! Stick a fork in it!',
      'Whoo! I need a drink after that one!',
    ],
  },
  finalBlowout: {
    pbp: ['A dominant performance by {W}.', 'Start to finish, it was {W}.', 'This one was never in doubt.'],
  },
  finalClose: {
    level: { pbp: 'big' },
    pbp: [
      'What a game!',
      'They will be talking about that one for a while.',
      'A classic, right down to the wire.',
      'A real barn burner, folks.',
    ],
  },
};

/** Juice hollering over the call: short and loud, the instant something wild happens. */
export const INTERRUPTS: string[] = [
  'Oh!',
  'Ohhh!',
  'Ohhh my!',
  'Bang!',
  'Baaang!',
  'Boom!',
  'Wham!',
  'Whoa!',
  'Walt!',
  'Whoo!',
  'Ha!',
  'Yes!',
  'Mercy!',
  'Damn!',
  'Hot damn!',
  'Good lord!',
  'Holy hell!',
  'Sweet mother!',
  'Oh, hell yes!',
  'Oh my goodness!',
  'Stop it!',
  'No way!',
  'Come on!',
  'Are you serious?!',
  'Oh, baby!',
  'Oh, daddy!',
  'Oh, mama!',
  'Get out of here!',
  'Wait, what?!',
  'Lord have mercy!',
  'Holy smokes!',
  'Son of a gun!',
  'Filthy!',
  'Nasty!',
  'Good night!',
  'Kablammo!',
  'Hoo doggy!',
  'Great googly moogly!',
  'Shut the front door!',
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
  /** Walt's answer here is part of the exchange (a friendly sign-off), so it is always said. */
  reply?: boolean;
}

export const EXCHANGES: Exchange[] = [
  // Openers.
  { when: 'intro', lines: [['pbp', 'Good evening, everybody, and welcome to {AR}. I\'m Walt Hammond, alongside Tre Jarvis.'], ['hype', 'It is Juice, Walt! Everybody calls me Juice!']], tail: [['pbp', 'Nobody calls you Juice.']] },
  { when: 'intro', lines: [['pbp', 'A packed house tonight at {AR}.'], ['hype', 'Packed in tight and getting loud! Just how I like it!']], tail: [['pbp', 'Keep that to yourself.']] },
  { when: 'intro', reply: true, lines: [['pbp', 'Welcome to {AR}, everybody. We have got a good one for you tonight.'], ['hype', 'I am fired up, Walt!'], ['pbp', 'As am I, Juice.']] },
  { when: 'intro', reply: true, lines: [['pbp', 'Hello again, everybody, from {AR}. Should be a dandy.'], ['hype', 'I am fired up, Walt!'], ['pbp', 'As am I, Juice.']] },
  { when: 'intro', lines: [['pbp', 'Here we go from {AR}. Walt Hammond, with Juice Jarvis.'], ['hype', 'Let us get it on, Walt! I came here to holler!']], tail: [['pbp', 'I am sure you did.']] },
  { when: 'intro', lines: [['pbp', 'Good evening from {AR}, where we are just about ready to tip it off.'], ['hype', 'I want blood, sweat, and dunks tonight! Mostly dunks!']] },

  // Dead time: Walt on the game, Juice on whatever that reminds him of.
  { when: 'dead', lines: [['pbp', 'Back in my day, we called that a set shot.'], ['hype', 'Back in your day, they shot at a peach basket!']] },
  { when: 'dead', lines: [['pbp', 'Fundamentals win basketball games.'], ['hype', 'So do dunks, Walt!']] },
  { when: 'dead', lines: [['pbp', 'They have got to take care of the basketball.'], ['hype', 'Squeeze it like it owes you money!']] },
  { when: 'dead', lines: [['pbp', 'I have called over four thousand games.'], ['hype', 'And you have not smiled at one of them!']], tail: [['pbp', 'I smiled once. Nineteen eighty-seven.']] },
  { when: 'dead', lines: [['pbp', 'Good ball movement on that last trip.'], ['hype', 'Everybody got a touch! That is my kind of party!']], tail: [['pbp', 'Please stop.']] },
  { when: 'dead', lines: [['pbp', 'They call it a free throw for a reason.'], ['hype', 'Nothing is free, Walt! Ask my ex-wife!']] },
  { when: 'dead', lines: [['pbp', 'You want to establish the post early.'], ['hype', 'Get it in deep and go to work! I like it!']], tail: [['pbp', 'That is not how I would put it.']] },
  { when: 'dead', lines: [['pbp', 'A lot of basketball left to be played.'], ['hype', 'Good! I am just getting warmed up!']] },
  { when: 'dead', lines: [['pbp', 'The bench is engaged tonight.'], ['hype', 'I was engaged once! Cost me a fortune!']], tail: [['pbp', 'Not that kind of engaged.']] },
  { when: 'dead', lines: [['pbp', 'Good defensive stance. Feet apart, hands active.'], ['hype', 'Feet apart, hands active! That got me thrown out of a wedding!']] },
  { when: 'dead', lines: [['pbp', 'Both teams are getting good looks tonight.'], ['hype', 'I am getting a good look too! Front row, baby!']] },
  { when: 'dead', lines: [['pbp', 'The pace has really picked up.'], ['hype', 'So has my heart rate! I ought to see a doctor!']] },
  { when: 'dead', lines: [['pbp', 'That is textbook spacing on the floor.'], ['hype', 'I never read the textbook, Walt! I only looked at the pictures!']] },
  { when: 'dead', lines: [['pbp', 'You have to box out on every possession.'], ['hype', 'Stick your backside in him and push! That is the whole game!']] },
  { when: 'dead', lines: [['pbp', 'Defense travels, as they say.'], ['hype', 'So do I! Mostly to the bar!']] },
  { when: 'dead', lines: [['pbp', 'They are moving well without the ball.'], ['hype', 'I do my best work without the ball! Ask anybody!']] },
  { when: 'dead', lines: [['pbp', 'Conditioning becomes a factor late in games like this.'], ['hype', 'I am sucking wind just watching them!']] },
  { when: 'dead', lines: [['pbp', 'Both coaches will want better shot selection.'], ['hype', 'Shoot them all! Let the rim sort them out!']] },
  // Juice on his own; Walt lets it go by.
  { when: 'dead', lines: [['hype', 'These seats are so close, I can smell them.']], tail: [['pbp', 'Please do not describe that.']] },
  { when: 'dead', lines: [['hype', 'If I was out there, I would dunk on every last one of them.']], tail: [['pbp', 'You are five foot nine.'], ['hype', 'I am six foot where it counts!']] },
  { when: 'dead', lines: [['hype', 'I bet you I could guard him.']], tail: [['pbp', 'You could not guard a vending machine.'], ['hype', 'That machine took my dollar, and I took it personal!']] },
  { when: 'dead', lines: [['hype', 'Are the balls bigger this year, Walt? They look bigger.']], tail: [['pbp', 'It is the same ball, Juice.']] },
  { when: 'dead', lines: [['hype', 'I would do this job for free! Do not tell the boss I said that!']] },
  { when: 'dead', lines: [['hype', 'Somebody tell my ex-wife I am on TV!']] },
  { when: 'dead', lines: [['hype', 'Look at the size of these fellas! What are they feeding them?']] },
  { when: 'dead', lines: [['hype', 'I still do not know what a zone defense is, and I am too proud to ask.']] },
  // Only when Walt is in the mood to answer him.
  { when: 'dead', rare: true, lines: [['hype', 'Hey Walt, how many points is a dunk worth?'], ['pbp', 'Two, Juice.'], ['hype', 'Two?! That is a crime!']] },
  { when: 'dead', rare: true, lines: [['hype', 'Walt, who is your favorite player?'], ['pbp', 'I appreciate anybody who boxes out.'], ['hype', 'That is the saddest thing I have ever heard.']] },
  { when: 'dead', rare: true, lines: [['hype', 'Walt, what is a pick and roll?'], ['pbp', 'One man sets a screen for the ball handler, then rolls to the basket.'], ['hype', 'Ha! That is how I met my second wife!'], ['pbp', 'No.']] },
  { when: 'dead', rare: true, lines: [['hype', 'My uncle says he played in this league.'], ['pbp', 'Did he?'], ['hype', 'No.']] },
  { when: 'dead', rare: true, lines: [['hype', 'Walt, do you ever get excited?'], ['pbp', 'I was excited once. Nineteen eighty-seven.'], ['hype', 'What happened?'], ['pbp', 'Heck of a box out.']] },
  { when: 'dead', rare: true, lines: [['hype', 'Walt, they put me up on the kiss cam!'], ['pbp', 'They did not.'], ['hype', 'Well, nobody kissed me, I will tell you that.']] },
  { when: 'dead', rare: true, lines: [['hype', 'Who is that guy? The tall one!'], ['pbp', 'They are all tall, Juice.'], ['hype', 'The really tall one!']] },

  // After big plays.
  { when: 'afterDunk', lines: [['hype', 'Walt, did you see that?!']], tail: [['pbp', 'I saw it, Juice. I have eyes.']] },
  { when: 'afterDunk', lines: [['hype', 'Walt, I am going to need a minute.']], tail: [['pbp', 'Take all the time you need.']] },
  { when: 'afterDunk', lines: [['pbp', 'A very athletic finish.'], ['hype', 'Athletic?! He violated that rim, Walt!']] },
  { when: 'afterDunk', lines: [['hype', 'Walt, I think we have to stop the game after that.']], tail: [['pbp', 'We are not stopping the game.']] },
  { when: 'afterThree', lines: [['pbp', 'Good shooting form on that one.'], ['hype', 'Good form?! That was filthy, Walt! I loved it!']] },
  { when: 'afterThree', lines: [['hype', 'That one ought to be worth five!']], tail: [['pbp', 'It is worth three.']] },
  { when: 'afterThree', lines: [['pbp', 'Feet set, elbow in, follow through.'], ['hype', 'You make it sound so dirty, Walt!']] },
  { when: 'afterBlock', lines: [['pbp', 'Good verticality on the contest.'], ['hype', 'Verticality! He got it up and he kept it up!']] },
  { when: 'afterBlock', lines: [['hype', 'He sent that ball into the third row!']], tail: [['pbp', 'It landed in the second.']] },
  { when: 'afterMiss', lines: [['hype', 'He will make the next one! I have got money on it!']], tail: [['pbp', 'Do not say that on the air.']] },
  { when: 'afterMiss', lines: [['pbp', 'Just a little strong with that one.'], ['hype', 'A little?! He nearly broke the backboard!']] },
  { when: 'afterAnkles', lines: [['hype', 'Is he okay down there? Somebody help that man up.']], tail: [['pbp', 'His ankles are fine.'], ['hype', 'Well, his pride is not!']] },
  { when: 'afterAnkles', lines: [['pbp', 'A quick change of direction there.'], ['hype', 'Change of direction?! He changed that man\'s whole life!']] },

  // Game states.
  { when: 'blowout', lines: [['hype', 'Walt, is it over? Somebody stop the fight!']], tail: [['pbp', 'There is still time, Juice.'], ['hype', 'Not for them, there is not!']] },
  { when: 'blowout', lines: [['pbp', 'This one has gotten away from them.'], ['hype', 'They are getting spanked, Walt! In front of their own mothers!']] },
  { when: 'close', lines: [['pbp', 'A tight one. Both sides trading baskets.'], ['hype', 'Tight! Like my pants after the holidays!']], tail: [['pbp', 'Thank you for that.']] },
  { when: 'close', lines: [['hype', 'I cannot take this, Walt! My heart!']], tail: [['pbp', 'Then breathe, Juice.']] },
  { when: 'halftime', lines: [['pbp', 'A well played first half.'], ['hype', 'Well played?! That was a bar fight with a scoreboard!']], tail: [['pbp', 'It was fine.']] },
  { when: 'halftime', lines: [['pbp', 'Both sides will want to clean up the defensive rotations.'], ['hype', 'Clean it up?! I like it dirty, Walt!']] },
  { when: 'halftime', rare: true, lines: [['hype', 'Walt, what do they need to fix at halftime?'], ['pbp', 'Defensive rotations, and shot selection.'], ['hype', 'Huh. I was going to say more dunks.']] },
  { when: 'final', lines: [['hype', 'Walt, that was the best game I have ever seen!']], tail: [['pbp', 'You say that every night.'], ['hype', 'And every night, I am right!']] },
  { when: 'final', lines: [['pbp', 'For Juice Jarvis, I\'m Walt Hammond. Good night, everybody.'], ['hype', 'Good night! Go home and kiss somebody! Not Walt, he bites!']] },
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
