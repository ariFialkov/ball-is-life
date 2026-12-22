import { describe, expect, it } from 'vitest';
import ix from '../public/music/index.json';
import { Shuffle } from '../src/engine/music.ts';

// (Only their names are needed: nothing is loaded.)
const files = Object.keys((import.meta as any).glob('../public/music/*.mp3')).map((f) => f.split('/').pop()!);

describe('the radio', () => {
  it('plays every song once before any comes round again, and never one twice running', () => {
    const songs = ['a', 'b', 'c', 'd', 'e'];
    const s = new Shuffle(songs);
    let last: string | null = null;
    for (let round = 0; round < 300; round++) {
      const seen = new Set<string>();
      for (const _ of songs) {
        const x = s.next()!;
        expect(x).not.toBe(last);
        seen.add((last = x));
      }
      expect(seen.size).toBe(songs.length);
    }
  });
  it('starts on any of them', () => {
    const first = new Set(Array.from({ length: 200 }, () => new Shuffle([1, 2, 3, 4, 5]).next()));
    expect(first.size).toBe(5);
  });
  it('copes with one song, or none', () => {
    const one = new Shuffle(['a']);
    expect([one.next(), one.next()]).toEqual(['a', 'a']);
    expect(new Shuffle([]).next()).toBeNull();
  });
  it('has every song at the same loudness, with nothing clipped, and names for all', () => {
    for (const s of ix.songs) {
      expect(Math.abs(s.lufs - ix.lufs), s.title).toBeLessThanOrEqual(0.3);
      expect(s.peak, s.title).toBeLessThanOrEqual(0);
      expect(s.title && s.artist).toBeTruthy();
    }
    expect(files.sort()).toEqual(ix.songs.map((s) => s.file).sort());
  });
});
