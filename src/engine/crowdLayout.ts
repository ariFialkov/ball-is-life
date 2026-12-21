/**
 * How the spectators' sprite sheets are laid out (public/crowd, made by tools/crowd/bake.mjs and
 * drawn by engine/crowd.ts). Both sides read these numbers, so a sheet can only be drawn the way
 * it was baked.
 *
 * A fan is a picture of one of the 3D fans (the player models dressed as spectators) from one
 * side. Every look has, seated: its resting pose and two frames of clapping, from SIT_YAWS sides
 * all the way round; and on its feet: three frames of cheering and two of getting up, from
 * STAND_YAWS sides. A cell is
 * found by counting: seated cells first, look by look, frame by frame, side by side, PER_ROW to a
 * row; the standing cells follow in rows of their own (they are taller).
 */
export const CROWD = {
  /** How many different fans there are. */
  LOOKS: 16,
  /**
   * The looks that pump a fist in their seat where the others clap (frames 1 and 2 of the seated
   * ones): they only do it for a better play than a clap takes.
   */
  KEEN_LOOKS: [1, 2, 5, 6, 10, 14],
  SIT_FRAMES: 3,
  STAND_FRAMES: 3,
  /** Frames of getting to the feet (and, backwards, of sitting down), kept after the cheering ones. */
  RISE_FRAMES: 2,
  /** Sides a seated fan is drawn from (every 30 degrees) and a standing one (every 45). */
  SIT_YAWS: 12,
  STAND_YAWS: 8,
  /** The sheet and its cells, in pixels (the phone sheet is half of each). */
  SHEET_W: 4096,
  SHEET_H: 3432,
  CELL_W: 70,
  SIT_H: 122,
  PER_ROW: 58,
  /** A standing fan's cell is wider as well as taller (arms out, a lean), so fewer fit across. */
  STAND_W: 80,
  STAND_H: 170,
  STAND_PER_ROW: 51,
  /** A seated cell's width in metres; every other size follows from the pixels. */
  WORLD_W: 0.96,
  /** How far above a cell's bottom edge the floor under the fan is, metres. */
  FLOOR: 0.12,
  /** The pictures are taken from this far above level, degrees. */
  ELEVATION: 12,
  /** A cell's middle is this far in front of the middle of the seat, metres: seated, and on the feet (a fan stands in front of its seat and leans and reaches forward). */
  PIVOT_Z: 0.14,
  STAND_PIVOT_Z: 0.3,
} as const;

/** Metres a pixel of the sheet covers. */
export const CROWD_M_PER_PX = CROWD.WORLD_W / CROWD.CELL_W;
export const CROWD_SIT_ROWS = Math.ceil((CROWD.LOOKS * CROWD.SIT_FRAMES * CROWD.SIT_YAWS) / CROWD.PER_ROW);
/** Standing cells a look has: its cheering frames, then its getting-up ones. */
export const CROWD_UP_FRAMES = CROWD.STAND_FRAMES + CROWD.RISE_FRAMES;
export const CROWD_STAND_ROWS = Math.ceil((CROWD.LOOKS * CROWD_UP_FRAMES * CROWD.STAND_YAWS) / CROWD.STAND_PER_ROW);

/** The pixel rectangle of a cell: `frame` counts the seated frames (0 resting, then the lively ones) or the standing ones (cheering, then getting up). */
export function crowdCell(look: number, standing: boolean, frame: number, yaw: number): { x: number; y: number; w: number; h: number } {
  if (standing) {
    const i = (look * CROWD_UP_FRAMES + frame) * CROWD.STAND_YAWS + yaw;
    return { x: (i % CROWD.STAND_PER_ROW) * CROWD.STAND_W, y: CROWD_SIT_ROWS * CROWD.SIT_H + Math.floor(i / CROWD.STAND_PER_ROW) * CROWD.STAND_H, w: CROWD.STAND_W, h: CROWD.STAND_H };
  }
  const i = (look * CROWD.SIT_FRAMES + frame) * CROWD.SIT_YAWS + yaw;
  return { x: (i % CROWD.PER_ROW) * CROWD.CELL_W, y: Math.floor(i / CROWD.PER_ROW) * CROWD.SIT_H, w: CROWD.CELL_W, h: CROWD.SIT_H };
}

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
