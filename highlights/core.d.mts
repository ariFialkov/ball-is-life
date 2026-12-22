/** Types for core.mjs (plain JavaScript shared by the game, the highlights server and the tests). */
export type PlayKind = 'dunk' | 'poster' | 'oop' | 'three' | 'block';

export interface ClipMeta {
  v: 1;
  kind: PlayKind;
  /** Team ids: the player's side first. */
  teams: [string, string];
  /** Which of the two is at home (its arena, its home kit). */
  home: 0 | 1;
  /** The players in the frames: team (0 or 1) and place in that team's roster. */
  players: { t: 0 | 1; i: number }[];
  /** The player (an index into `players`) who made the play. */
  who: number;
  /** The score after the play. */
  scores: [number, number];
  /** What the play was worth. */
  pts: number;
  period: number;
  /** Seconds left in the period. */
  clock: number;
  /** Seconds in a quarter of that game. */
  q: number;
  fps: number;
  frames: number;
  /** Bones recorded for each player. */
  bones: number;
  /** The frame of the moment itself. */
  at: number;
  /** A short id of the game it came from (not of the person). */
  game: string;
}

export interface ClipFeatures {
  air: number;
  traffic: number;
  dist: number;
  speed: number;
  still: number;
}

/** A submitted clip, as the day's index lists it. */
export interface Entry {
  id: string;
  /** When it was submitted (ms). */
  at: number;
  /** Who submitted it: a one-way hash, never the id itself. */
  device: string;
  meta: ClipMeta;
  features: ClipFeatures;
  score: number;
}

export const MAGIC: string;
export const VERSION: 1;
export const FPS: number;
export const POS_Q: number;
export const HIP_Q: number;
export const ANG_Q: number;
export const RIM_X: number;
export const KINDS: PlayKind[];
export const LIMITS: { perDevice: number; perAddress: number; perDay: number; keepDays: number; maxBytes: number; maxRawBytes: number; minFrames: number; maxFrames: number; maxPlayers: number; maxBones: number };
export function stride(players: number, bones: number): number;
export function dayKey(ms?: number): string;
export function checkMeta(m: unknown): ClipMeta;
export function packClip(meta: ClipMeta, frames: Int16Array): Uint8Array;
export function unpackClip(bytes: Uint8Array | ArrayBuffer): { meta: ClipMeta; frames: Int16Array };
export function clipFeatures(meta: ClipMeta, frames: Int16Array): ClipFeatures;
export function scoreClip(meta: ClipMeta, f: ClipFeatures): number;
export function pickTop<E extends { id: string; at: number; device: string; meta: ClipMeta; score: number }>(entries: E[], picks?: string[] | null, count?: number): { mode: 'auto' | 'manual'; top: E[] };
