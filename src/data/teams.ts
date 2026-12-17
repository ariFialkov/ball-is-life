import { Rng } from '../core/rng.ts';

export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C';

export interface Ratings {
  ovr: number;
  three: number;
  mid: number;
  inside: number;
  dunk: number;
  speed: number;
  handle: number;
  pass: number;
  def: number;
  reb: number;
  steal: number;
  block: number;
}

export interface PlayerDef {
  id: string;
  name: string;
  first: string;
  last: string;
  number: number;
  pos: Position;
  /** height in metres */
  height: number;
  /** 0..4 skin tone index */
  skin: number;
  /** 0..3 hair style */
  hair: number;
  /** Brothers share facial traits: the id whose look this player borrows. */
  look?: string;
  age: number;
  ratings: Ratings;
}

export interface Kit {
  /** Owning team id (drives logos and the themed jersey pattern). */
  teamId: string;
  jersey: string;
  trim: string;
  shorts: string;
  number: string;
}

export interface TeamDef {
  id: string;
  city: string;
  name: string;
  abbr: string;
  colors: { primary: string; secondary: string; accent: string };
  motif: LogoMotif;
  arena: { name: string; capacity: number; city: string };
  kits: { home: Kit; away: Kit };
  style: 'pace' | 'threes' | 'inside' | 'balanced' | 'defense';
  roster: PlayerDef[];
  ovr: number;
}

export type LogoMotif =
  | 'bolt'
  | 'wave'
  | 'scorpion'
  | 'snowflake'
  | 'crown'
  | 'gator'
  | 'anvil'
  | 'surf'
  | 'viper'
  | 'antlers'
  | 'flame'
  | 'anchor';

interface TeamSeed {
  id: string;
  city: string;
  name: string;
  abbr: string;
  primary: string;
  secondary: string;
  accent: string;
  motif: LogoMotif;
  arena: string;
  capacity: number;
  style: TeamDef['style'];
  ovr: number;
}

const TEAM_SEEDS: TeamSeed[] = [
  { id: 'ncv', city: 'Neon City', name: 'Voltage', abbr: 'NCV', primary: '#f4e04d', secondary: '#101010', accent: '#ffffff', motif: 'bolt', arena: 'Grid Dome', capacity: 19600, style: 'pace', ovr: 86 },
  { id: 'hpk', city: 'Harbor Point', name: 'Krakens', abbr: 'HPK', primary: '#0e7c7b', secondary: '#0b1d3a', accent: '#d9f1f1', motif: 'wave', arena: 'Tidewater Center', capacity: 18200, style: 'defense', ovr: 84 },
  { id: 'rms', city: 'Red Mesa', name: 'Scorpions', abbr: 'RMS', primary: '#b3131b', secondary: '#e8c89e', accent: '#1a0a0a', motif: 'scorpion', arena: 'Canyon Fieldhouse', capacity: 17400, style: 'inside', ovr: 82 },
  { id: 'ngf', city: 'Northgate', name: 'Frost', abbr: 'NGF', primary: '#7fd6ff', secondary: '#ffffff', accent: '#0f3b5c', motif: 'snowflake', arena: 'Glacier Arena', capacity: 18800, style: 'threes', ovr: 83 },
  { id: 'cap', city: 'Capital', name: 'Monarchs', abbr: 'CAP', primary: '#5b2a86', secondary: '#f2b134', accent: '#ffffff', motif: 'crown', arena: 'Crown Hall', capacity: 20100, style: 'balanced', ovr: 90 },
  { id: 'bay', city: 'Bayou', name: 'Gators', abbr: 'BAY', primary: '#1f6f3f', secondary: '#f2c14e', accent: '#ffffff', motif: 'gator', arena: 'Swamp Light Arena', capacity: 16900, style: 'inside', ovr: 79 },
  { id: 'stl', city: 'Steel City', name: 'Forge', abbr: 'STL', primary: '#1c1c1e', secondary: '#ff6a13', accent: '#c7c7cc', motif: 'anvil', arena: 'The Foundry', capacity: 19100, style: 'defense', ovr: 85 },
  { id: 'pac', city: 'Pacific', name: 'Surf', abbr: 'PAC', primary: '#19c3d6', secondary: '#ff6f91', accent: '#ffffff', motif: 'surf', arena: 'Shoreline Pavilion', capacity: 17600, style: 'pace', ovr: 81 },
  { id: 'mtv', city: 'Motor Town', name: 'Vipers', abbr: 'MTV', primary: '#9df22a', secondary: '#0d0d0d', accent: '#ffffff', motif: 'viper', arena: 'Octane Center', capacity: 18300, style: 'threes', ovr: 80 },
  { id: 'hls', city: 'Highland', name: 'Stags', abbr: 'HLS', primary: '#1f4d2b', secondary: '#f5efd6', accent: '#b08d4b', motif: 'antlers', arena: 'Summit Arena', capacity: 16400, style: 'balanced', ovr: 77 },
  { id: 'svp', city: 'Sun Valley', name: 'Phoenix', abbr: 'SVP', primary: '#ff7a00', secondary: '#c8102e', accent: '#ffd166', motif: 'flame', arena: 'Ember Dome', capacity: 19900, style: 'pace', ovr: 88 },
  { id: 'atl', city: 'Atlantic', name: 'Admirals', abbr: 'ATL', primary: '#0b2545', secondary: '#ffffff', accent: '#d62839', motif: 'anchor', arena: 'Harborfront Coliseum', capacity: 20400, style: 'balanced', ovr: 84 },
];

// Large pools so names across the league are (almost) all distinct.
const FIRST = [
  'Marcus', 'Jalen', 'DeAndre', 'Tyrese', 'Kai', 'Luka', 'Nikola', 'Darius', 'Andre', 'Malik', 'Jaylen', 'Devin', 'Trey', 'Zion', 'Cade',
  'Evan', 'Isaiah', 'Jordan', 'Chris', 'Anthony', 'Donovan', 'Bam', 'Kyrie', 'Jamal', 'Victor', 'Scoot', 'Paolo', 'Franz', 'Dejounte', 'Keegan',
  'Tari', 'Bennedict', 'Jabari', 'Jaden', 'Ausar', 'Amen', 'Brandon', 'Cam', 'Desmond', 'Immanuel', 'Lonzo', 'Miles', 'Obi', 'Rui', 'Shai',
  'Terance', 'Walker', 'Xavier', 'Yves', 'Zach', 'Aaron', 'Bilal', 'Caleb', 'Dante', 'Elijah', 'Fred', 'Gabe', 'Hakeem', 'Ivan', 'Jarrett',
  'Kendrick', 'Lamar', 'Mateo', 'Nolan', 'Omari', 'Pascal', 'Quentin', 'Reggie', 'Santiago', 'Tobias', 'Ulysses', 'Vince', 'Wendell', 'Yusuf', 'Zaire',
  'Adrian', 'Bryce', 'Corey', 'Damian', 'Emeka', 'Felix', 'Grant', 'Hassan', 'Isaac', 'Jonah', 'Kobe', 'Lars', 'Mason', 'Nate', 'Oscar',
  'Percy', 'Rashad', 'Sekou', 'Tyler', 'Uche', 'Vlatko', 'Wade', 'Xander', 'Yannick', 'Zeke', 'Alonzo', 'Boris', 'Cedric', 'Dwayne', 'Elias',
  'Frankie', 'Gideon', 'Hunter', 'Ime', 'Javon', 'Keon', 'Leon', 'Moses', 'Nnamdi', 'Orlando', 'Pierce', 'Quincy', 'Ronan', 'Silas', 'Terrell',
  'Uriah', 'Vernon', 'Wesley', 'Yasir', 'Zoran', 'Ahmad', 'Bogdan', 'Cormac', 'Dariq', 'Ennis', 'Fabian', 'Garrison', 'Hollis', 'Isiah', 'Jett',
  'Khalil', 'Luis', 'Markell', 'Niko', 'Ochai', 'Pablo', 'Rasheed', 'Sasha', 'Thaddeus', 'Udoka', 'Vashon', 'Wilder', 'Yohan', 'Zavier', 'Amari',
  'Bol', 'Cason', 'Dyson', 'Eric', 'Finn', 'Goran', 'Harlan', 'Iggy', 'Jerome', 'Kawhi', 'Lindell', 'Mikal', 'Nassir', 'Onyeka', 'Patrice',
  'Royce', 'Stephon', 'Tremaine', 'Victor', 'Warrick', 'Yuki', 'Zeller',
];
const LAST = [
  'Carter', 'Brooks', 'Hayes', 'Rivers', 'Okafor', 'Banks', 'Mitchell', 'Reed', 'Dawson', 'Holloway', 'Pierce', 'Vance', 'Sutton', 'Graves', 'Lincoln',
  'Monroe', 'Delgado', 'Fontaine', 'Abara', 'Kovac', 'Larsson', 'Mbeki', 'Nakamura', 'Ortega', 'Petrov', 'Quinn', 'Rashad', 'Silva', 'Tanaka', 'Umoh',
  'Vega', 'Whitfield', 'Xu', 'Young', 'Zeller', 'Bridges', 'Cole', 'Dunn', 'Ellis', 'Foster', 'Grant', 'Hughes', 'Irving', 'Jones', 'King',
  'Lowe', 'Morgan', 'Nash', 'Owens', 'Price', 'Adebayo', 'Barnett', 'Castillo', 'Diallo', 'Eaton', 'Fairbanks', 'Gallagher', 'Haddad', 'Iwundu', 'Jovanovic',
  'Kessler', 'Lindqvist', 'Marchetti', 'Nwosu', 'Oyelaran', 'Pacheco', 'Ramsey', 'Sandoval', 'Thibodeaux', 'Underwood', 'Valdez', 'Wainwright', 'Yamamoto', 'Zubac', 'Ashford',
  'Bellamy', 'Crenshaw', 'Darby', 'Ekwueme', 'Faulkner', 'Gibbs', 'Hargrove', 'Ingram', 'Jeffries', 'Kincaid', 'Lockhart', 'Mayfield', 'Ndiaye', 'Osei', 'Prescott',
  'Redmond', 'Sinclair', 'Tolliver', 'Uzoma', 'Vickers', 'Whitaker', 'Yancey', 'Zimmerman', 'Alexander', 'Blackwell', 'Coleman', 'Drummond', 'Easley', 'Fleming', 'Garland',
  'Hollins', 'Iverson', 'Jackson', 'Kellerman', 'Langford', 'Merriweather', 'Northcutt', 'Oakes', 'Pennington', 'Rollins', 'Strickland', 'Thornton', 'Upshaw', 'Vasquez', 'Westbrook',
  'Yeboah', 'Zawadi', 'Arceneaux', 'Bertrand', 'Chukwu', 'Dorsey', 'Etienne', 'Ferreira', 'Goodwin', 'Holbrook', 'Ilunga', 'Jessup', 'Kamara', 'Lutz', 'Mensah',
  'Navarro', 'Okoro', 'Pruitt', 'Ridley', 'Sabonis', 'Toure', 'Udeh', 'Vukovic', 'Winslow', 'Yildiz', 'Zielinski', 'Abernathy', 'Bonner', 'Calloway', 'Dixon',
  'Embry', 'Fitzgerald', 'Gaines', 'Harrell', 'Imani', 'Jennings', 'Kirkland', 'Ledbetter', 'Mosley', 'Nunez', 'Odom', 'Pippen', 'Robb', 'Stokes', 'Tatum',
  'Uribe', 'Valentine', 'Wiggins', 'Yorke', 'Zander', 'Amadi', 'Bayless', 'Cunningham', 'Dellavedova', 'Edey', 'Forbes', 'Gobert', 'Hale', 'Ibaka', 'Jokubaitis',
  'Kuzma', 'Lofton', 'Mathurin', 'Nesmith', 'Oturu', 'Poole', 'Reaves', 'Sengun', 'Thybulle', 'Ujiri', 'Vucevic', 'Wembley', 'Yurtseven', 'Zamora', 'Asante',
  'Burke', 'Cissoko', 'Dosunmu', 'Eason', 'Flagler', 'Giddey', 'Hield', 'Isaacs', 'Jaquez', 'Kispert', 'Liddell', 'Murray', 'Nembhard', 'Onuaku', 'Pritchard',
];


const POS_TEMPLATE: Position[] = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C', 'SG', 'SF', 'PF'];

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}

function makeRatings(rng: Rng, pos: Position, targetOvr: number, style: TeamDef['style']): Ratings {
  const n = () => rng.gauss() * 5;
  const base = targetOvr;
  const r: Ratings = {
    ovr: 0,
    three: base + n(),
    mid: base + n(),
    inside: base + n(),
    dunk: base + n(),
    speed: base + n(),
    handle: base + n(),
    pass: base + n(),
    def: base + n(),
    reb: base + n(),
    steal: base + n(),
    block: base + n(),
  };
  // Position archetypes.
  if (pos === 'PG') {
    r.handle += 10; r.pass += 10; r.speed += 7; r.three += 4; r.inside -= 8; r.reb -= 12; r.block -= 15; r.dunk -= 8;
  } else if (pos === 'SG') {
    r.three += 8; r.mid += 6; r.speed += 4; r.reb -= 8; r.block -= 10;
  } else if (pos === 'SF') {
    r.dunk += 4; r.mid += 3; r.def += 3;
  } else if (pos === 'PF') {
    r.inside += 7; r.reb += 8; r.dunk += 6; r.block += 5; r.three -= 8; r.handle -= 10; r.speed -= 4;
  } else {
    r.inside += 12; r.reb += 14; r.block += 14; r.dunk += 8; r.three -= 18; r.handle -= 16; r.pass -= 6; r.speed -= 9; r.steal -= 6;
  }
  if (style === 'threes') { r.three += 5; }
  if (style === 'pace') { r.speed += 5; r.handle += 2; }
  if (style === 'inside') { r.inside += 5; r.dunk += 3; r.reb += 3; }
  if (style === 'defense') { r.def += 6; r.steal += 3; r.block += 3; }
  return settle(r);
}

/** Rounds every rating into range and works out the overall from them. */
function settle(r: Ratings): Ratings {
  for (const k of Object.keys(r) as (keyof Ratings)[]) r[k] = Math.round(clamp(r[k], 35, 99));
  r.ovr = Math.round(
    clamp(
      (r.three + r.mid + r.inside + r.dunk + r.speed + r.handle + r.pass + r.def + r.reb + r.steal + r.block) / 11 + 2,
      40,
      99,
    ),
  );
  return r;
}

function buildTeam(seed: TeamSeed): TeamDef {
  const rng = new Rng(`team:${seed.id}`);
  const usedNumbers = new Set<number>();
  const roster: PlayerDef[] = POS_TEMPLATE.map((pos, i) => {
    // Starters are the first five; bench drops off.
    const tier = i < 5 ? 1 : i < 10 ? 0.86 : 0.78;
    const starBoost = i === 0 || i === 2 ? 4 : 0;
    const target = seed.ovr * tier + starBoost;
    let number = rng.int(0, 55);
    while (usedNumbers.has(number)) number = rng.int(0, 55);
    usedNumbers.add(number);
    const first = rng.pick(FIRST);
    const last = rng.pick(LAST);
    const heightBase = { PG: 1.88, SG: 1.95, SF: 2.0, PF: 2.06, C: 2.11 }[pos];
    return {
      id: `${seed.id}-${i}`,
      first,
      last,
      name: `${first} ${last}`,
      number,
      pos,
      height: Math.round((heightBase + rng.gauss() * 0.03) * 100) / 100,
      skin: rng.int(0, 4),
      hair: rng.int(0, 3),
      age: rng.int(20, 34),
      ratings: makeRatings(rng, pos, target, seed.style),
    };
  });
  const starters = roster.slice(0, 5);
  const ovr = Math.round(starters.reduce((a, p) => a + p.ratings.ovr, 0) / 5);
  const light = isLight(seed.primary);
  return {
    id: seed.id,
    city: seed.city,
    name: seed.name,
    abbr: seed.abbr,
    colors: { primary: seed.primary, secondary: seed.secondary, accent: seed.accent },
    motif: seed.motif,
    arena: { name: seed.arena, capacity: seed.capacity, city: seed.city },
    kits: {
      home: { teamId: seed.id, jersey: '#f7f7f7', trim: seed.primary, shorts: '#f7f7f7', number: seed.primary },
      away: { teamId: seed.id, jersey: seed.primary, trim: seed.secondary, shorts: seed.primary, number: light ? seed.secondary : '#ffffff' },
    },
    style: seed.style,
    roster,
    ovr,
  };
}

export function isLight(hex: string): boolean {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150;
}

export const TEAMS: TeamDef[] = assignNames(TEAM_SEEDS.map(buildTeam));

/**
 * League-wide names: every player gets a distinct first and last name, then
 * a couple of first names repeat (rare) and two pairs of brothers share a
 * surname (rarer). Brothers look alike: same skin tone, hair, facial traits
 * and a similar build.
 */
function assignNames(teams: TeamDef[]): TeamDef[] {
  const rng = new Rng('league-names-v2');
  const firsts = rng.shuffle([...new Set(FIRST)]);
  const lasts = rng.shuffle([...new Set(LAST)]);
  const all = teams.flatMap((t) => t.roster);
  all.forEach((p, i) => {
    p.first = firsts[i % firsts.length];
    p.last = lasts[i % lasts.length];
  });
  // Two shared first names.
  for (let k = 0; k < 2; k++) {
    const a = all[rng.int(0, all.length - 1)];
    const b = all[rng.int(0, all.length - 1)];
    if (a !== b) b.first = a.first;
  }
  // Two pairs of brothers on different teams.
  for (let k = 0; k < 2; k++) {
    const t1 = teams[(k * 5 + 1) % teams.length];
    const t2 = teams[(k * 5 + 7) % teams.length];
    const a = t1.roster[2 + k * 3];
    const b = t2.roster[3 + k * 4];
    b.last = a.last;
    b.skin = a.skin;
    b.hair = a.hair;
    b.look = a.id;
    b.height = Math.round((a.height + (rng.next() - 0.5) * 0.06) * 100) / 100;
  }
  for (const p of all) p.name = `${p.first} ${p.last}`;
  return teams;
}

/**
 * The draft class's own colours: what a MyCareer prospect wears before a team picks him. Not a
 * league team (it has no roster and plays no games).
 */
export const DRAFT_TEAM: TeamDef = {
  id: 'bil',
  city: 'Ball Is Life',
  name: 'Prospect',
  abbr: 'BIL',
  colors: { primary: '#0b0d1a', secondary: '#ff2a3d', accent: '#2f7bff' },
  motif: 'bolt',
  arena: { name: 'Draft Hall', capacity: 0, city: 'Ball Is Life' },
  kits: {
    home: { teamId: 'bil', jersey: '#f7f7f7', trim: '#ff2a3d', shorts: '#f7f7f7', number: '#0b0d1a' },
    away: { teamId: 'bil', jersey: '#0b0d1a', trim: '#ff2a3d', shorts: '#0b0d1a', number: '#ffffff' },
  },
  style: 'balanced',
  roster: [],
  ovr: 0,
};

export function teamById(id: string): TeamDef {
  if (id === DRAFT_TEAM.id) return DRAFT_TEAM;
  const t = TEAMS.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown team ${id}`);
  return t;
}

/** A team's brighter colour: for glows and accents on a dark screen (some primaries are near black). */
export function teamAccent(team: TeamDef): string {
  const vivid = (hex: string) => {
    const c = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
    const max = Math.max(r, g, b);
    return max < 70 ? 0 : max - Math.min(r, g, b) + max * 0.35;
  };
  const { primary, secondary, accent } = team.colors;
  return [primary, secondary, accent].reduce((best, c) => (vivid(c) > vivid(best) + 20 ? c : best), primary);
}

/** A MyCareer build: where a rookie's ratings lean. */
export type ArchetypeId = 'sharpshooter' | 'slasher' | 'playmaker' | 'lockdown' | 'big';

export interface Archetype {
  id: ArchetypeId;
  name: string;
  line: string;
  /** Rating changes on top of the position's shape. */
  boost: Partial<Record<Exclude<keyof Ratings, 'ovr'>, number>>;
}

export const ARCHETYPES: Archetype[] = [
  { id: 'sharpshooter', name: 'Sharpshooter', line: 'Deep range and a quick release', boost: { three: 12, mid: 8, handle: 2, inside: -6, dunk: -8, reb: -4, block: -4 } },
  { id: 'slasher', name: 'Slasher', line: 'Lives at the rim, finishes over people', boost: { dunk: 12, inside: 8, speed: 6, three: -8, mid: -4, pass: -4, def: -2 } },
  { id: 'playmaker', name: 'Playmaker', line: 'Handles, vision, runs the show', boost: { handle: 10, pass: 12, speed: 4, dunk: -6, reb: -6, block: -6, inside: -4 } },
  { id: 'lockdown', name: 'Lockdown', line: 'Takes the other team\'s best player away', boost: { def: 12, steal: 10, block: 4, speed: 2, three: -6, mid: -6, handle: -4, pass: -4 } },
  { id: 'big', name: 'Glass Cleaner', line: 'Boards, blocks and second chances', boost: { reb: 12, block: 10, inside: 6, three: -8, handle: -8, speed: -4 } },
];

export interface CareerBuild {
  archetype?: ArchetypeId;
  number?: number;
  /** The overall the ratings are built around (a higher draft pick is a better prospect). */
  ovr?: number;
}

/** The rookie the player controls in career mode. */
export function makeCareerPlayer(first: string, last: string, pos: Position, build: CareerBuild = {}): PlayerDef {
  const name = `${first} ${last}`.trim();
  const rng = new Rng(`career:${name}`);
  const ratings = makeRatings(rng, pos, build.ovr ?? 74, 'balanced');
  const arch = ARCHETYPES.find((a) => a.id === build.archetype);
  if (arch) {
    for (const [k, v] of Object.entries(arch.boost)) ratings[k as keyof Ratings] += v;
    settle(ratings);
  }
  return {
    id: 'you',
    first,
    last,
    name,
    number: build.number ?? 1,
    pos,
    height: { PG: 1.9, SG: 1.96, SF: 2.01, PF: 2.06, C: 2.1 }[pos],
    skin: 2,
    hair: 1,
    age: 19,
    ratings,
  };
}

/** A name for someone outside the league (a draft prospect), from the league's name pools. */
export function prospectName(rng: Rng): { first: string; last: string } {
  return { first: rng.pick(FIRST), last: rng.pick(LAST) };
}
