import { describe, expect, it } from 'vitest';
import { LIMITS, RIM_X, checkMeta, clipFeatures, packClip, pickTop, scoreClip, unpackClip, type ClipMeta } from '../highlights/core.mjs';
import { frames, meta } from './highlights.fixtures.ts';
import { KEEP, prune } from '../src/highlights/store.ts';
import { RIM_X as ENGINE_RIM_X } from '../src/engine/constants.ts';

describe('a highlight clip', () => {
  it('packs and unpacks to the same motion', () => {
    const m = meta();
    const f = frames(m, { jump: 1 });
    const bytes = packClip(m, f);
    const back = unpackClip(bytes);
    expect(back.meta).toEqual(m);
    expect(Array.from(back.frames)).toEqual(Array.from(f));
  });
  it('holds nothing a person typed: unknown fields are dropped, and anything out of range is refused', () => {
    expect(checkMeta({ ...meta(), name: '<b>hello</b>', note: 'x' })).toEqual(meta());
    for (const bad of [{ kind: 'insult' }, { teams: ['cap', 'CAP!'] }, { teams: ['cap', 'cap'] }, { who: 9 }, { scores: [1, -1] }, { frames: 100000 }, { at: 60 }, { game: 'a b' }, { players: [{ t: 0, i: 0 }, { t: 0, i: 0 }] }, { period: 0 }, { v: 2 }])
      expect(() => checkMeta({ ...meta(), ...bad }), JSON.stringify(bad)).toThrow();
  });
  it('refuses a file that is not a clip, is cut short, or does not match its header', () => {
    const bytes = packClip(meta(), frames(meta()));
    expect(() => unpackClip(new Uint8Array(40))).toThrow();
    expect(() => unpackClip(bytes.subarray(0, bytes.length - 2))).toThrow();
    const wrong = bytes.slice();
    wrong[0] = 0x58;
    expect(() => unpackClip(wrong)).toThrow();
    expect(() => unpackClip(new Uint8Array(LIMITS.maxRawBytes + 1))).toThrow();
  });
  it('knows where the rims are', () => {
    expect(RIM_X).toBeCloseTo(ENGINE_RIM_X, 5);
  });
});

describe('the picker', () => {
  it('sees the play in the motion: how high he got, who was on him, where he was', () => {
    const m = meta();
    const f = clipFeatures(m, frames(m, { jump: 1.1, near: 2 }));
    expect(f.air).toBeGreaterThan(0.9);
    expect(f.air).toBeLessThan(1.3);
    expect(f.traffic).toBe(2);
    expect(f.still).toBeLessThan(0.5);
    expect(clipFeatures(m, frames(m, { still: true })).still).toBe(1);
  });
  it('scores a bigger play higher: more air, more traffic, a later and closer game, the go-ahead basket', () => {
    const s = (m: ClipMeta, o = {}) => scoreClip(m, clipFeatures(m, frames(m, o)));
    const plain = s(meta({ scores: [30, 18] }), { jump: 0.6 });
    expect(s(meta({ scores: [30, 18] }), { jump: 1.2 })).toBeGreaterThan(plain);
    expect(s(meta({ scores: [30, 18] }), { jump: 0.6, near: 2 })).toBeGreaterThan(plain);
    expect(s(meta({ scores: [30, 18], kind: 'poster' }), { jump: 0.6 })).toBeGreaterThan(plain);
    expect(s(meta({ scores: [30, 29], period: 4, clock: 12 }), { jump: 0.6 })).toBeGreaterThan(s(meta({ scores: [30, 29] }), { jump: 0.6 }));
    // (For the lead, late.)
    expect(s(meta({ scores: [31, 30], period: 4, clock: 12 }), { jump: 0.6 })).toBeGreaterThan(s(meta({ scores: [33, 30], period: 4, clock: 12 }), { jump: 0.6 }));
    // A deeper three is worth more; a clip in which nothing moves is worth little.
    expect(s(meta({ kind: 'three', pts: 3 }), { from: 2.5 })).toBeGreaterThan(s(meta({ kind: 'three', pts: 3 }), { from: 5.2 }));
    expect(s(meta(), { still: true })).toBeLessThan(plain / 2);
  });
  it('picks the top three by score, one a person and one a play, unless there are not enough others', () => {
    const e = (id: string, score: number, device: string, clock = 10 + score) => ({ id, at: score, device, score, meta: meta({ clock }) });
    const day = [e('a', 50, 'p1'), e('b', 60, 'p1'), e('c', 40, 'p2'), e('d', 30, 'p3'), e('e', 20, 'p4')];
    expect(pickTop(day).top.map((x) => x.id)).toEqual(['b', 'c', 'd']);
    expect(pickTop(day).mode).toBe('auto');
    // Two people only: the third place goes to the best of what is left.
    expect(pickTop([e('a', 50, 'p1'), e('b', 60, 'p1'), e('c', 40, 'p2')]).top.map((x) => x.id)).toEqual(['b', 'c', 'a']);
    // The same play from two people takes one place.
    expect(pickTop([e('a', 50, 'p1', 33), e('b', 49, 'p2', 33), e('c', 10, 'p3')]).top.map((x) => x.id)).toEqual(['a', 'c']);
    expect(pickTop([]).top).toEqual([]);
  });
  it('manual mode: the chosen ones come first, in the order chosen; places left are filled by score', () => {
    const e = (id: string, score: number) => ({ id, at: score, device: id, score, meta: meta({ clock: score }) });
    const day = [e('a', 50), e('b', 60), e('c', 40), e('d', 30)];
    const hand = pickTop(day, ['d', 'a', 'c']);
    expect(hand.mode).toBe('manual');
    expect(hand.top.map((x) => x.id)).toEqual(['d', 'a', 'c']);
    expect(pickTop(day, ['d']).top.map((x) => x.id)).toEqual(['d', 'b', 'a']);
    // A pick that is gone is passed over.
    expect(pickTop(day, ['zzz']).mode).toBe('auto');
  });
});

describe('what the browser keeps', () => {
  const e = (id: string, day: string, score: number) => ({ id, day, score, at: score });
  it('is the top three of one day: the newest day only, and of it the three best', () => {
    expect(KEEP).toBe(3);
    const all = [e('old1', '2026-12-21', 90), e('old2', '2026-12-21', 80), e('a', '2026-12-22', 40), e('b', '2026-12-22', 70), e('c', '2026-12-22', 10), e('d', '2026-12-22', 55)];
    const p = prune(all);
    expect(p.keep.map((x) => x.id)).toEqual(['b', 'd', 'a']);
    expect(p.drop.map((x) => x.id).sort()).toEqual(['c', 'old1', 'old2']);
  });
  it('keeps yesterday\'s until today has one, and never more than three whatever comes in', () => {
    const y = [e('y1', '2026-12-21', 30), e('y2', '2026-12-21', 20)];
    expect(prune(y).keep.map((x) => x.id)).toEqual(['y1', 'y2']);
    expect(prune(y).drop).toEqual([]);
    expect(prune([...y, e('t', '2026-12-22', 1)]).keep.map((x) => x.id)).toEqual(['t']);
    const many = Array.from({ length: 40 }, (_, i) => e(`m${i}`, '2026-12-22', i));
    expect(prune(many).keep).toHaveLength(3);
    expect(prune(many).keep[0].id).toBe('m39');
    expect(prune([]).keep).toEqual([]);
  });
  it('a player may submit three a day', () => {
    expect(LIMITS.perDay).toBe(3);
  });
});
