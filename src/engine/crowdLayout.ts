/**
 * What the spectators' sprite sheet holds (public/crowd, made by tools/crowd/bake.mjs and drawn by
 * engine/crowd.ts). Both sides read these numbers, so a sheet can only be drawn the way it was baked.
 *
 * A fan is a picture of one of the 3D fans (the player models dressed as spectators) in one pose
 * from one side. Every look has FRAMES poses, which are the stops along two paths out of its
 * resting pose, close enough together that going from one to the next is movement:
 *
 *   rest (0) - ready - lively          in the seat: the hands come up, then clap (or pump) to and fro
 *   rest (0) - rise - cheer            up out of the seat, then cheering to and fro
 *
 * Every picture is trimmed to the fan and packed; where each one is, is in public/crowd/fans.json.
 */
export const CROWD = {
  /** How many different fans there are. */
  LOOKS: 16,
  /** The looks that pump a fist in their seat where the others clap: they only do it for a better play than a clap takes. */
  KEEN_LOOKS: [1, 2, 5, 6, 10, 14],
  /** Poses on the way from resting to the first lively one, and the lively ones. */
  READY: 4,
  LIVELY: 6,
  /** Poses on the way from resting to the first cheering one, and the cheering ones. */
  RISE: 8,
  CHEER: 7,
  /**
   * The sides a fan is drawn from: FRONT_VIEWS of them VIEW_STEP degrees apart across its front
   * (from one profile to the other), then one from behind. The game's cameras are over the court,
   * so they hardly ever see a fan's back.
   */
  FRONT_VIEWS: 7,
  VIEW_STEP: 30,
  /** Pixels a metre is drawn at (the phone sheet is half that). */
  PX_PER_M: 73,
  SHEET_W: 4096,
  /** The pictures are taken from this far above level, degrees. */
  ELEVATION: 12,
} as const;

/** The first frame of each part (the resting pose is frame 0). */
export const F_READY = 1;
export const F_LIVELY = F_READY + CROWD.READY;
export const F_RISE = F_LIVELY + CROWD.LIVELY;
export const F_CHEER = F_RISE + CROWD.RISE;
export const CROWD_FRAMES = F_CHEER + CROWD.CHEER;
export const CROWD_VIEWS = CROWD.FRONT_VIEWS + 1;
export const CROWD_CELLS = CROWD.LOOKS * CROWD_FRAMES * CROWD_VIEWS;

/** The number of one picture. */
export const crowdCell = (look: number, frame: number, view: number) => (look * CROWD_FRAMES + frame) * CROWD_VIEWS + view;

/** The direction a view is taken from: degrees round from straight in front of the fan, toward its +x. */
export const viewAngle = (view: number) => (view === CROWD.FRONT_VIEWS ? 180 : (view - (CROWD.FRONT_VIEWS - 1) / 2) * CROWD.VIEW_STEP);

/** public/crowd/fans.json. */
export interface CrowdSheet {
  /** The sheet's size, pixels. */
  w: number;
  h: number;
  /**
   * CELL_NUMBERS for every picture, in crowdCell order: its place on the sheet (x, y from the top
   * left, width, height), where its bottom left corner is from the floor under the fan (pixels
   * right and up), and how far that spot is in front of the middle of the seat (millimetres).
   */
  cells: number[];
}
export const CELL_NUMBERS = 7;

/** A stadium seat, metres from the middle of the seat on the floor (the fan faces +z). */
export const SEAT = { top: 0.44, backZ: -0.25, w: 0.47, pitch: 0.56 } as const;

/**
 * The stands: a ring of stepped rows round the court. Row r's tread is STEP deep and RISE above
 * the one in front; rows on the long sides run the stand's whole length, those behind the baskets
 * stop short of the corners. Aisles (stairs) cut across every row at the same places.
 */
export const STAND = {
  ROWS: 14,
  STEP: 0.95,
  RISE: 0.42,
  /** Height of the front row's tread. */
  BASE: 0.45,
  /** How far the front of the stands is from the middle of the court, along it and across it (see arena.ts: HALF_L + 4.5, HALF_W + 4.5). */
  INNER_X: 18.825,
  INNER_Z: 12.12,
  /** How far back on its tread the middle of a seat is. */
  SEAT_BACK: 0.6,
  /** Where the aisles cross the rows: along the court on the long sides, across it behind the baskets. */
  AISLES_SIDE: [-13.2, -4.4, 4.4, 13.2],
  AISLES_END: [-4.2, 4.2],
  AISLE_W: 1.2,
} as const;

export interface SeatPlace {
  x: number;
  y: number;
  z: number;
  /** The way the seat faces: the angle of its front from +z, toward +x. */
  yaw: number;
  row: number;
}

/** Every seat in the stands, front row first. */
export function standSeats(): SeatPlace[] {
  const seats: SeatPlace[] = [];
  const along = (half: number, aisles: readonly number[], put: (p: number) => void) => {
    for (let i = 0; ; i++) {
      const p = (i + 0.5) * SEAT.pitch;
      if (p > half - SEAT.pitch / 2) break;
      for (const s of [-1, 1]) if (!aisles.some((a) => Math.abs(s * p - a) < STAND.AISLE_W / 2 + SEAT.pitch / 2 - 0.04)) put(s * p);
    }
  };
  for (let r = 0; r < STAND.ROWS; r++) {
    const d = r * STAND.STEP + STAND.SEAT_BACK;
    const y = STAND.BASE + r * STAND.RISE;
    along(STAND.INNER_X + r * STAND.STEP + 0.5, STAND.AISLES_SIDE, (p) => {
      seats.push({ x: p, y, z: STAND.INNER_Z + d, yaw: Math.PI, row: r });
      seats.push({ x: p, y, z: -(STAND.INNER_Z + d), yaw: 0, row: r });
    });
    along(STAND.INNER_Z + r * STAND.STEP - 0.05, STAND.AISLES_END, (p) => {
      seats.push({ x: STAND.INNER_X + d, y, z: p, yaw: -Math.PI / 2, row: r });
      seats.push({ x: -(STAND.INNER_X + d), y, z: p, yaw: Math.PI / 2, row: r });
    });
  }
  return seats;
}
