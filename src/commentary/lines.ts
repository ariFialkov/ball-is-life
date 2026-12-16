/**
 * The broadcast booth's script: every line the two commentators can say, by situation.
 *
 * Walt Hammond (play-by-play) is the old-school voice: forty-plus years on the call, precise,
 * fundamentals-minded, dry. Tre "Juice" Jarvis (colour) is new generation: loves the game, knows
 * very little about it, and cannot keep it in when something wild happens.
 *
 * Lines are audio clips made ahead of time (tools/commentary/generate.py). Tokens in braces are
 * filled at runtime with separately recorded name clips:
 *   {P} the player the call is about, {A} the passer, {D} the defender on the wrong end of it,
 *   {T} that player's team (read with "the": "the Krakens"), {O} the other team, {W} the team in front,
 *   {LEAD} "lead by six", {TRAIL} "trail by six", {PTS} "twenty-two points", {AR} the arena.
 * A piece of text between two tokens is recorded on its own, so it should be a phrase, never a lone
 * little word ("the", "to", "lead" read on their own come out wrong).
 * The punctuation right after a token picks how the name is read: "!" shouted, "." or "?" the end of
 * a sentence, anything else mid-sentence. Every category keeps a few lines with no tokens, so a call
 * still works when a name has no clip (a career rookie's custom name).
 *
 * Changing a line changes its clip: run `npm run commentary` to record the new lines.
 */

export type Speaker = 'pbp' | 'hype';

export const BOOTH = {
  pbp: { name: 'Walt Hammond', role: 'Play-by-play' },
  hype: { name: 'Tre "Juice" Jarvis', role: 'Colour' },
} as const;

/** Single lines by situation and speaker. */
export const LINES: Record<string, Partial<Record<Speaker, string[]>>> = {
  // ---- Possession flow (Walt, low key) ----
  bringUp: {
    pbp: [
      '{P} brings it across half court.',
      '{P} walks it up.',
      '{P} with the ball, surveying the floor.',
      '{P} into the frontcourt.',
      '{T} in the half court now.',
      'Here come {T}.',
      '{T} with it.',
      '{P} up top, calling for the set.',
      'Brought up the floor by {P}.',
      '{T} set up their offense.',
      'Bringing it up.',
      'They will set it up out front.',
    ],
  },
  bringUpTrailing: {
    pbp: [
      '{T} {TRAIL}, looking for a bucket.',
      '{T} {TRAIL}. They need a score here.',
      '{T} {TRAIL}. {P} brings it up.',
    ],
  },
  fastBreak: {
    pbp: ['{P} out in transition!', 'Here they come, on the break!', 'Numbers going the other way!', '{P}, pushing it ahead!', 'And they are off and running!'],
    hype: ['Go go go go!', 'Run, baby, run!', 'Track meet! It is a track meet!', 'Fast break! I love a fast break!'],
  },
  shotClockLow: {
    pbp: ['Shot clock winding down.', 'Five on the shot clock.', 'They have to get a shot up.', 'Clock is going to be a problem.', 'Running out of time on this possession.'],
    hype: ['Shoot it! Somebody shoot it!', 'The little clock! Watch the little clock!'],
  },
  screen: {
    pbp: ['They will run the pick and roll.', 'High ball screen.', 'Here comes the screen.', 'Pick and roll up top.'],
  },

  // ---- Shot release (never says whether it goes in) ----
  shotThree: {
    pbp: ['{P} for three...', '{P} from deep...', '{P}, three-point try...', 'Fires from long range...', '{P} lets it fly...', 'Steps back, for three...', 'From the corner...', '{P}, catch and shoot...', 'Pulls from way downtown...'],
  },
  shotDeep: {
    pbp: ['{P}, from way out there...', 'From the parking lot...', '{P}, way beyond the arc...'],
    hype: ['From where?!', 'That is too far! Unless...'],
  },
  shotMid: {
    pbp: ['{P} pulls up...', '{P}, the jumper...', 'Elbow jumper...', '{P}, rises and fires...', 'Short jumper...', '{P} from the baseline...', 'Pull up jumper...', 'Turnaround...', '{P}, fading away...'],
  },
  shotDrive: {
    pbp: ['{P} drives...', '{P} into the paint...', '{P}, attacking the rim...', 'Goes to the basket...', '{P} gets to the rack...', 'Takes it inside...'],
  },
  shotDunk: {
    pbp: ['{P} rises up!', '{P}, going up strong!', 'He takes off!', '{P}, gets a head of steam!'],
    hype: ['Oh he is going up!', 'Takeoff! Takeoff!', 'Oh no! Here it comes!'],
  },
  shotOop: {
    pbp: ['Up top, for {P}!', 'Up top!', '{A}, throws it up!'],
    hype: ['Lob express! Next stop, the rim!', 'Up he goes!'],
  },
  shotClutch: {
    pbp: ['{P}, for the lead...', '{P}, to tie it...', 'Here is the shot...', 'For the game...'],
    hype: ['Oh I cannot watch! I cannot watch!'],
  },

  // ---- Results ----
  make2: {
    pbp: ['Good.', 'Got it.', 'And it is good.', 'Bottom of the net.', 'Count it.', 'There it is.', 'Knocks it down.', 'Drops in.', 'Money.', 'Easy two.', '{P} with the bucket.', 'Two more for {P}.', 'Nothing but net.', 'Right on the money.'],
  },
  make2Roll: {
    pbp: ['Rolls around, and in.', 'Friendly bounce.', 'Got the shooter\'s roll.', 'Kisses the rim and drops.'],
    hype: ['It was thinking about it! It was THINKING about it!', 'The rim said come on in!'],
  },
  make3: {
    pbp: ['Bang!', 'Got it!', 'From downtown!', 'Splash!', 'Three!', 'Yes!', 'Knocks down the three!', 'Count it! Three!', 'Bottom of the net, from deep!', '{P} from downtown!', '{P}, with the triple!', 'And he buries it!'],
    hype: ['Splash! Splash! Splash!', 'Cash money! Cash money!', 'So wet! So wet!', 'Bucket! Bucket! Bucket!', 'Ring the bell! Ring the bell!', 'Somebody get a mop!', 'Pass the hot sauce!', 'Grandma, turn on the TV!', 'Bing bang boom!', 'Oh that is wet!'],
  },
  make3Deep: {
    pbp: ['From the logo!', 'From well beyond the arc! Got it!', 'Unbelievable range!'],
    hype: ['From the parking lot! From the PARKING LOT!', 'He shot that from his car!', 'That was from another zip code!', 'Wi-fi range! Unlimited data!'],
  },
  makeDrive: {
    pbp: ['Lays it in.', 'Up and in.', 'Finishes at the rim.', 'Off the glass, good.', 'Kisses it off the glass.', 'In traffic, and he scores.', '{P} with the layup.', 'Scoops it in.', 'Strong finish.', 'Goes up and lays it in.'],
    hype: ['Too easy! Too easy!', 'Easy money! Easy money!'],
  },
  makeDunk: {
    pbp: ['Slam!', 'Throws it down!', 'Jams it home!', 'Dunks it!', '{P} with the hammer!', 'Thunderous!', 'Hammers it down!', 'Oh my!', 'Power slam!', 'And down it goes!'],
    hype: ['Boom! Boom! Boom!', 'Kaboom! Kaboom!', 'Put him on a poster!', 'Get the paint, get the brushes, he is on a poster!', 'Call the fire department!', 'Oh no he did not! Oh yes he did!', 'Somebody check the rim! Check the rim!', 'He dunked his whole family tree!', 'That rim needs therapy!', 'I just fell out of my chair!', 'Good gracious! Good GRACIOUS!', 'Disrespectful! Disrespectful!', 'Jumpin\' jambalaya!'],
  },
  makeOop: {
    pbp: ['Alley-oop!', 'Lob, and the slam!', '{A} throws it up for {P}! Alley-oop!', 'What a connection!', 'Up top, and he throws it down!'],
    hype: ['Alley-oop! Alley-oop!', 'Air mail! Special delivery!', 'Lob express! Population, them!', 'That was a bird! That was a plane! That was a dunk!', 'Send it up! Bring it down!'],
  },
  makeTough: {
    pbp: ['Tough shot, he hits it.', 'Contested, and it goes!', 'With a hand in his face!', 'Degree of difficulty, high.', 'How about that.'],
    hype: ['Are you kidding me?!', 'With a hand in his face!', 'That is just disrespectful!', 'He did NOT just do that!'],
  },
  makeClutch: {
    pbp: ['Got it! {W} in front!', 'He hits it! What a shot!', 'Yes! Clutch!', 'Bang! Huge basket!', 'Puts them ahead!'],
    hype: ['Ice in his veins! Ice! Ice!', 'Cold blooded! Cold blooded!', 'Nobody breathe! Nobody breathe!', 'Clutch gene! Certified!', 'He is HIM! He is HIM!'],
  },
  makeTie: {
    pbp: ['And we are all tied up.', 'That ties it.', 'Even ball game.', 'Knotted up.'],
  },
  makeLeadChange: {
    pbp: ['And that puts {T} in front.', 'That gives {T} the lead.', '{T} on top now.', 'Lead changes hands.'],
  },
  miss: {
    pbp: ['No good.', 'Off the mark.', 'Misses.', 'Rims out.', 'Won\'t fall.', 'In and out.', 'Off the iron.', 'Front rim.', 'Long.', 'Short.', 'Can\'t connect.', 'Not this time.'],
  },
  missBad: {
    pbp: ['Air ball.', 'Nothing but air.', 'Way off.'],
    hype: ['Brick! Brick! Brick! Okay, my bad.', 'That one is still in the air.', 'He was aiming for my seat!', 'Construction site! We building houses!'],
  },
  missDunk: {
    pbp: ['Off the back iron!', 'Rim rejects it!', 'Can\'t throw it down!', 'He missed the dunk!'],
    hype: ['The rim said no! The rim said NO!', 'Oh no! Oh no no no!', 'That rim is undefeated!', 'Ooh, that is going on the blooper reel.'],
  },
  missFt: {
    pbp: ['Misses the free throw.', 'Off the rim.', 'Doesn\'t go.', 'No good.'],
  },
  makeFt: {
    pbp: ['Good.', 'Knocks it down.', 'Makes it.', 'Got it.', 'Swish.', 'One more.'],
  },
  ftSetup: {
    pbp: ['{P} to the line.', '{P}, at the stripe.', 'Free throws coming up.', '{P} goes to the line for two.'],
  },
  ftLast: {
    pbp: ['Here is the second.', 'For the second.', 'Second attempt coming.'],
  },
  rebound: {
    pbp: ['{P} with the rebound.', 'Board by {P}.', 'Rebounded by {P}.', '{P} cleans it up.', '{P} pulls it down.', 'Rebound.', 'Taken by {T}.'],
  },
  offRebound: {
    pbp: ['Offensive rebound, {P}!', 'Second chance for {T}!', 'Kept alive!', 'Back out it goes, for {T}!'],
    hype: ['Mine! Mine! Mine!', 'He wanted that more than me wanting tacos!'],
  },
  assist: {
    pbp: ['Great feed from {A}.', 'Nice dish by {A}.', 'Set up by {A}.', 'Beautiful pass from {A}.', 'The assist to {A}.', 'Unselfish basketball.', 'That is how you move the ball.'],
  },

  // ---- Defense and mistakes ----
  block: {
    pbp: ['Blocked!', 'Rejected!', 'Stuffed!', 'Swatted away!', '{P} with the block!', 'Denied!', 'Got a piece of it!', '{P}! Sends it back!'],
    hype: ['Get that weak stuff out of here!', 'Not in my house! Not in his house! Not in ANY house!', 'Return to sender!', 'Blocked! Rejected!', 'He swatted it like a fly at a barbecue!', 'Get that outta here!', 'Denied! Access denied!'],
  },
  steal: {
    pbp: ['Stolen!', 'Picked off!', '{P} with the steal!', 'Taken away!', 'Poked loose, {P} has it!', 'Intercepted!', '{P}, jumps the passing lane!'],
    hype: ['Pickpocket! Pickpocket!', 'Robbery! Call the cops!', 'That is theft! Grand theft!', 'Yoink!', 'He took his lunch money!', 'Cookie jar! Hand in the cookie jar!'],
  },
  turnover: {
    pbp: ['Turnover.', 'Gives it away.', 'Coughed it up.', 'Sloppy with it.', 'A wasted possession.', 'They will have to clean that up.', 'Turns it over.'],
    hype: ['Oops! Butterfingers!', 'Who was that pass for? My cousin?'],
  },
  oob: {
    pbp: ['Out of bounds.', 'Stepped out.', 'On the line, out of bounds.', 'That is out.'],
  },
  shotClockViolation: {
    pbp: ['Shot clock violation.', 'And they could not get a shot off.', 'Time expires on the possession.'],
    hype: ['Wait, there is a TIME LIMIT?'],
  },
  violation: {
    pbp: ['Violation.', 'And that is a violation.', 'The whistle, a violation.'],
  },
  foul: {
    pbp: ['Foul called.', 'Whistle, on {P}.', 'Reach in, on {P}.', 'Foul on {P}.', 'They call the foul.', 'Hand check.'],
    hype: ['What?! He barely touched him! Wait, he touched him.', 'Boo! Boo! Wait, which team are we?'],
  },
  ankles: {
    pbp: ['Oh, the crossover!', 'He shook him!', 'Down goes {D}!', 'Leaves him in the dust!', '{D} is on the floor!', 'What a move by {P}!'],
    hype: ['Ankles! Ankles! Somebody call a doctor!', 'He broke his ankles! He BROKE his ankles!', 'Put him in the blender! Puree!', 'He is still looking for his shoes!', 'Cooked! Cooked! Somebody turn the oven off!', 'Wrap him up! Wrap him up! He is cooked!', 'Skrrt! Skrrt!', 'Ooh! Ooh! Ooh! I felt that in my knees!'],
  },
  pumpFake: {
    pbp: ['Pump fake, he bites.', 'Got him in the air.', 'Sold the fake.'],
    hype: ['He bit! He bit like a fish!', 'He went up for nothing! For NOTHING!'],
  },

  // ---- Situations ----
  heatingUp: {
    pbp: ['{P} is heating up.', '{P} now has {PTS}.', '{P} has it going tonight.', 'Another one for {P}.', '{P} feeling it.', 'The hot hand belongs to {P}.', 'He cannot miss right now.', 'He is in a rhythm.'],
    hype: ['He is on fire! Somebody call the fire department!', 'He is cooking! He is COOKING!', 'Somebody guard him! Anybody! My mom!', 'He is in a video game right now! Wait.', 'He is the main character!'],
  },
  pointsUpdate: {
    pbp: ['{P} is up to {PTS}.', 'That gives {P} {PTS}.', 'That makes {PTS} on the night for {P}.'],
  },
  run: {
    pbp: ['{T} on a run here.', 'Big run for {T}.', '{T} have the momentum.', 'They have been scoring in bunches.'],
    hype: ['Momentum! I can feel the momentum!', 'Timeout! Somebody call timeout! Can I call timeout?'],
  },
  blowout: {
    pbp: ['{W} have this one well in hand.', 'This one is getting away from them.', '{W} {LEAD}.'],
    hype: ['Somebody stop the fight!', 'This is a crime scene!'],
  },
  clutch: {
    pbp: ['Under a minute to play, and it is close.', 'Crunch time.', 'Every possession matters now.', 'This is what you play for.'],
    hype: ['I am sweating! Walt, are you sweating?', 'My heart! My heart!'],
  },
  scoreCheck: {
    pbp: ['{W} {LEAD}.', 'Right now, {W} {LEAD}.'],
  },
  tied: {
    pbp: ['We are all square.', 'Tied ball game.', 'Dead even.'],
  },

  // ---- Breaks ----
  endQuarter: {
    pbp: ['And that will do it for the quarter.', 'There is the horn.', 'End of the period.'],
    hype: ['Snack break! Snack break!', 'I need to sit down. I am sitting down. I need to sit down more.'],
  },
  halftime: {
    pbp: ['And that is halftime.', 'The horn sounds, and we go to the half.', 'Halftime here.', 'At the half, {W} {LEAD}.'],
    hype: ['Halftime! I am getting nachos! Walt, you want nachos?', 'What a half! What a half!'],
  },
  halftimeTied: {
    pbp: ['All tied at the half.', 'Even at the break.'],
  },
  overtime: {
    pbp: ['We are going to overtime!', 'Free basketball!', 'Extra session coming up!'],
    hype: ['Bonus basketball! Bonus basketball!', 'More?! There is MORE?!', 'Overtime! I did not plan for this! I love it!'],
  },
  final: {
    pbp: ['And that is the ball game!', 'That will do it, {W} win it!', 'Final horn, and {W} take it!', 'Ball game. {W} win it.', '{W} close it out.'],
    hype: ['Good night! Good night! Drive home safe!', 'Game over! Game OVER!', 'That is a wrap! Somebody wrap it!', 'I am going to need a nap!'],
  },
  finalBlowout: {
    pbp: ['A dominant performance by {W}.', 'Start to finish, it was {W}.', 'This one was never in doubt.'],
  },
  finalClose: {
    pbp: ['What a game!', 'They will be talking about that one.', 'A classic, right down to the wire.'],
  },
};

/** Juice cutting in over Walt: short and loud, said the instant something wild happens. */
export const INTERRUPTS: string[] = [
  'Oh! Oh! Oh!',
  'Whoa whoa whoa!',
  'Walt! Walt! Walt!',
  'Oh my goodness!',
  'Stop it! Stop it!',
  'No! No! No way!',
  'Come on!',
  'Hold up! Hold up!',
  'Are you serious?!',
  'Oh, baby!',
  'Get up! Get up!',
  'Wait wait wait!',
  'Yo! Yo! Yo!',
  'Lord have mercy!',
  'Mama mia!',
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
  'Settle down.',
  'That is one way to put it.',
];

/** Back-and-forths for dead time (free throws, inbounds, breaks): alternating speakers. */
export interface Exchange {
  /** When it can be used. */
  when: 'dead' | 'intro' | 'halftime' | 'blowout' | 'close' | 'final' | 'afterDunk' | 'afterThree' | 'afterBlock' | 'afterMiss' | 'afterAnkles';
  lines: [Speaker, string][];
}

export const EXCHANGES: Exchange[] = [
  // Openers.
  { when: 'intro', lines: [['pbp', 'Good evening, everyone, and welcome to {AR}. I am Walt Hammond, alongside Tre Jarvis.'], ['hype', 'Juice! Call me Juice! Everybody calls me Juice!'], ['pbp', 'Nobody calls you Juice.']] },
  { when: 'intro', lines: [['pbp', 'A packed house tonight at {AR}.'], ['hype', 'It is so loud! Walt! It is SO loud!'], ['pbp', 'I am sitting right next to you.']] },
  { when: 'intro', lines: [['pbp', 'Welcome to {AR}, everybody. {O} in town to face {T}.'], ['hype', 'I have been waiting for this all day! I skipped breakfast!'], ['pbp', 'That is not healthy.']] },
  { when: 'intro', lines: [['pbp', 'Here we go. Walt Hammond with Juice Jarvis.'], ['hype', 'He said Juice! He finally said Juice!'], ['pbp', 'I regret it already.']] },
  { when: 'intro', lines: [['pbp', 'Tonight, it is {O} visiting {T}.'], ['hype', 'Which ones are we rooting for?'], ['pbp', 'We are impartial, Juice.'], ['hype', 'Then I am rooting for both!']] },

  // Dead time.
  { when: 'dead', lines: [['hype', 'Walt, how many points is a dunk worth?'], ['pbp', 'Two, Juice.'], ['hype', 'That is a crime.']] },
  { when: 'dead', lines: [['pbp', 'Back in my day, we called that a set shot.'], ['hype', 'Back in your day they had a basketball?']] },
  { when: 'dead', lines: [['hype', 'If I was out there I would be dunking every time.'], ['pbp', 'You are five foot nine.'], ['hype', 'In my heart I am seven feet!']] },
  { when: 'dead', lines: [['pbp', 'Fundamentals win basketball games.'], ['hype', 'So do dunks! So do dunks, Walt!']] },
  { when: 'dead', lines: [['hype', 'Walt, who is your favorite player?'], ['pbp', 'I appreciate anyone who boxes out.'], ['hype', 'That is the saddest thing I have ever heard.']] },
  { when: 'dead', lines: [['pbp', 'They need to take care of the basketball.'], ['hype', 'Like a baby! Hold it like a baby!'], ['pbp', 'That is a travel.']] },
  { when: 'dead', lines: [['hype', 'Is the ball bigger tonight? It looks bigger.'], ['pbp', 'It is the same ball, Juice.']] },
  { when: 'dead', lines: [['pbp', 'I have called over four thousand games.'], ['hype', 'And this is the best one, right? Right, Walt?'], ['pbp', 'It is a game.']] },
  { when: 'dead', lines: [['hype', 'I bet I could guard him.'], ['pbp', 'You could not guard a vending machine.'], ['hype', 'The vending machine and I have history!']] },
  { when: 'dead', lines: [['pbp', 'Good ball movement this possession.'], ['hype', 'The ball is moving! Everybody move! I am moving!'], ['pbp', 'Please stay seated.']] },
  { when: 'dead', lines: [['hype', 'Walt, what is a pick and roll?'], ['pbp', 'One player sets a screen for the ball handler, then rolls to the basket.'], ['hype', 'Like a sandwich!'], ['pbp', 'No.']] },
  { when: 'dead', lines: [['pbp', 'The free throw is called a free throw for a reason.'], ['hype', 'Because it costs nothing! Like my advice!']] },
  { when: 'dead', lines: [['hype', 'My uncle says he played in this league.'], ['pbp', 'Did he?'], ['hype', 'No.']] },
  { when: 'dead', lines: [['pbp', 'You want to establish the post early.'], ['hype', 'Post! Like on social media! Post it! Like it!'], ['pbp', 'A different post.']] },
  { when: 'dead', lines: [['hype', 'Walt, do you ever get excited?'], ['pbp', 'I was excited once. In nineteen eighty-seven.'], ['hype', 'What happened?'], ['pbp', 'Good box out.']] },
  { when: 'dead', lines: [['pbp', 'A lot of basketball left to play.'], ['hype', 'Good! I want all of it! Give me all the basketball!']] },
  { when: 'dead', lines: [['hype', 'These seats are so close I can smell the sneakers.'], ['pbp', 'Please do not describe that.']] },
  { when: 'dead', lines: [['pbp', 'The bench is engaged tonight.'], ['hype', 'Engaged? Congratulations to them!'], ['pbp', 'Not that kind.']] },
  { when: 'dead', lines: [['hype', 'Walt, you see that? The jumbotron put me on the kiss cam.'], ['pbp', 'It did not.'], ['hype', 'In my heart it did.']] },

  // Big plays: Juice reacts, Walt responds.
  { when: 'afterDunk', lines: [['hype', 'Walt! Did you see that?!'], ['pbp', 'I saw it, Juice. I have eyes.']] },
  { when: 'afterDunk', lines: [['hype', 'I need a minute. I need a minute, Walt.'], ['pbp', 'Take all the time you need.']] },
  { when: 'afterDunk', lines: [['pbp', 'Very athletic finish.'], ['hype', 'Very athletic?! That was a war crime against the rim!']] },
  { when: 'afterDunk', lines: [['hype', 'Should we stop the game? I think we should stop the game.'], ['pbp', 'We are not stopping the game.']] },
  { when: 'afterThree', lines: [['pbp', 'Good shooting form there.'], ['hype', 'Good form?! That was art! Put it in a museum!']] },
  { when: 'afterThree', lines: [['hype', 'I would like to formally request that be worth five points.'], ['pbp', 'Request denied.']] },
  { when: 'afterThree', lines: [['pbp', 'Feet set, elbow in, follow through.'], ['hype', 'Walt, you sound like a cooking show.']] },
  { when: 'afterBlock', lines: [['pbp', 'Good verticality on the contest.'], ['hype', 'Verticality! I do not know what that means but YES!']] },
  { when: 'afterBlock', lines: [['hype', 'He sent that to another dimension!'], ['pbp', 'He sent it out of bounds.']] },
  { when: 'afterMiss', lines: [['hype', 'He will make the next one! I believe!'], ['pbp', 'Statistically, perhaps.']] },
  { when: 'afterMiss', lines: [['pbp', 'Just a bit off with that one.'], ['hype', 'The rim moved! I saw it move!']] },
  { when: 'afterAnkles', lines: [['hype', 'Walt, are his ankles okay? Somebody check on his ankles.'], ['pbp', 'His ankles are fine.'], ['hype', 'His pride is not!']] },
  { when: 'afterAnkles', lines: [['pbp', 'Quick change of direction there.'], ['hype', 'Quick change of direction?! He changed his whole life!']] },

  // Game states.
  { when: 'blowout', lines: [['hype', 'Walt, is it over? Can it be over?'], ['pbp', 'There is still time, Juice.'], ['hype', 'Not for them!']] },
  { when: 'blowout', lines: [['pbp', 'This one has gotten away from them.'], ['hype', 'Far away! Like, different area code away!']] },
  { when: 'close', lines: [['pbp', 'Tight game, both sides trading baskets.'], ['hype', 'I have chewed off all my nails! I am starting on yours, Walt!'], ['pbp', 'Do not touch my hands.']] },
  { when: 'close', lines: [['hype', 'I cannot take this! I literally cannot take this!'], ['pbp', 'Then breathe, Juice.']] },
  { when: 'halftime', lines: [['pbp', 'A well-played first half.'], ['hype', 'Well played? That was the greatest half in human history!'], ['pbp', 'It was fine.']] },
  { when: 'halftime', lines: [['hype', 'Walt, what do they need to fix at halftime?'], ['pbp', 'Defensive rotations, and shot selection.'], ['hype', 'I was going to say vibes.']] },
  { when: 'final', lines: [['hype', 'Walt, that was the best game I have ever seen!'], ['pbp', 'You say that every night.'], ['hype', 'And every night I am right!']] },
  { when: 'final', lines: [['pbp', 'For Juice Jarvis, I am Walt Hammond. Good night.'], ['hype', 'Good night everybody! Hug somebody! Not Walt, he does not like it!']] },
];

/** Name/number pieces every token can resolve to. */
export const NUMBER_WORDS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
];
export function numberWords(n: number): string {
  if (n <= 20) return NUMBER_WORDS[n];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty'][Math.floor(n / 10)];
  return n % 10 ? `${tens}-${NUMBER_WORDS[n % 10]}` : tens;
}
/** {LEAD}/{TRAIL}: margins we have clips for (1..MAX_BY), {PTS}: points totals (MIN_PTS..MAX_PTS). */
export const MAX_BY = 30;
export const MIN_PTS = 8;
export const MAX_PTS = 50;
