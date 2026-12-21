/**
 * The crowd's cast: every different fan the sprite sheets hold (CROWD.LOOKS of them). The game
 * mirrors some, sizes each a little differently and colours every shirt, so a few go a long way;
 * what must differ here is what a tint cannot change: build, skin, hair, headwear, what kind of
 * top and trousers, and how they sit and cheer.
 */
import type { FanLook } from './fan.ts';

const JEANS = '#2f4468';
const DARK_JEANS = '#1e2a40';
const BLACK = '#1a1b1f';
const GREY = '#6c717c';
const KHAKI = '#b39c74';
const BROWN = '#43362b';
const OLIVE = '#4c5238';

export const FAN_LOOKS: FanLook[] = [
  { name: 'jersey', body: 'p2', height: 1.76, wide: 1.0, skin: 3, head: 'e', top: 'jersey', print: '23', legs: JEANS, seated: 'clap', idle: 'back', cheer: 'up' },
  { name: 'leaner', body: 'p0', height: 1.69, wide: 1.0, skin: 1, head: 'c', top: 'tee', legs: BLACK, seated: 'pump', idle: 'lean', cheer: 'fist' },
  { name: 'longhair', body: 'p0', height: 1.58, wide: 0.9, skin: 0, head: 'd', hair: '#6b3f1f', locks: 'long', top: 'long', legs: GREY, seated: 'pump', idle: 'lap', cheer: 'jump' },
  { name: 'big', body: 'p4', height: 1.79, wide: 1.08, skin: 4, head: 'g', hat: 'beanie', top: 'jerseyTee', under: '#e4e4e4', print: '7', legs: BROWN, seated: 'clap', idle: 'sit', cheer: 'fist' },
  { name: 'elder', body: 'p3', height: 1.69, wide: 1.1, skin: 2, head: 'f', hair: '#b9b4ac', top: 'tee', legs: KHAKI, seated: 'clap', idle: 'folded', cheer: 'ovation' },
  { name: 'kid', body: 'p0', height: 1.35, wide: 0.98, skin: 2, head: 'c', hat: 'cap', top: 'jersey', print: '1', legs: '#30323a', shorts: true, seated: 'pump', idle: 'sit', cheer: 'pump' },
  { name: 'bob', body: 'p0', height: 1.6, wide: 0.9, skin: 3, head: 'e', locks: 'bob', top: 'tee', legs: DARK_JEANS, seated: 'pump', idle: 'chin', cheer: 'jump' },
  { name: 'cap', body: 'p2', height: 1.74, wide: 1.02, skin: 0, head: 'c', hair: '#b08d4f', hat: 'cap', top: 'tee', legs: JEANS, seated: 'clap', idle: 'point', cheer: 'pump' },
  { name: 'tall', body: 'p5', height: 1.8, wide: 1.0, skin: 4, head: 'g', top: 'long', legs: BLACK, seated: 'clap', idle: 'lean', cheer: 'up' },
  { name: 'layers', body: 'p2', height: 1.72, wide: 1.0, skin: 1, head: 'f', top: 'jerseyTee', under: '#202124', print: '11', legs: JEANS, seated: 'clap', idle: 'back', cheer: 'ovation' },
  { name: 'blonde', body: 'p0', height: 1.62, wide: 0.88, skin: 0, head: 'd', hair: '#cfae6e', locks: 'long', top: 'jerseyTee', under: '#f0f0f0', print: '3', legs: DARK_JEANS, seated: 'pump', idle: 'lap', cheer: 'pump' },
  { name: 'ginger', body: 'p3', height: 1.78, wide: 1.1, skin: 1, head: 'e', hair: '#9a4f27', top: 'tee', legs: OLIVE, seated: 'clap', idle: 'chin', cheer: 'fist' },
  { name: 'phone', body: 'p0', height: 1.68, wide: 1.0, skin: 2, head: 'c', hat: 'beanie', top: 'long', legs: GREY, seated: 'clap', idle: 'phone', cheer: 'ovation' },
  { name: 'baller', body: 'p4', height: 1.81, wide: 1.02, skin: 3, head: 'f', top: 'jersey', print: '34', legs: '#2a2c33', shorts: true, seated: 'clap', idle: 'folded', cheer: 'fist' },
  { name: 'curls', body: 'p0', height: 1.54, wide: 0.95, skin: 4, head: 'g', locks: 'bob', top: 'tee', legs: JEANS, seated: 'pump', idle: 'sit', cheer: 'up' },
  { name: 'silver', body: 'p2', height: 1.64, wide: 1.1, skin: 0, head: 'e', hair: '#d8d4cc', top: 'long', legs: '#3a3d45', seated: 'clap', idle: 'lap', cheer: 'ovation' },
];
