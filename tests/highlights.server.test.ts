// @ts-nocheck (this file runs the server as a program, with Node's own modules, which the game's type check does not know)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { LIMITS, dayKey, packClip, unpackClip } from '../highlights/core.mjs';
import { frames, meta } from './highlights.fixtures.ts';

describe('the highlights server', () => {
  let proc;
  let dir = '';
  const port = 18000 + Math.floor(Math.random() * 2000);
  const base = `http://127.0.0.1:${port}/api/highlights`;
  const cli = (...args: string[]) => execFileSync('node', ['highlights/server.mjs', ...args], { env: { ...process.env, HIGHLIGHTS_DIR: dir }, encoding: 'utf8' });
  const device = (n: number) => `device-${String(n).padStart(12, '0')}`;
  const post = (body: Uint8Array, dev: string, headers: Record<string, string> = {}) => fetch(base, { method: 'POST', headers: { 'X-Device': dev, 'Content-Type': 'application/octet-stream', ...headers }, body: body as BodyInit });
  const clip = (over: Partial<ClipMeta>, o = {}) => {
    const m = meta(over);
    return packClip(m, frames(m, o));
  };

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bil-highlights-'));
    // (A day long past, to see it deleted.)
    fs.mkdirSync(path.join(dir, '2020-01-01'));
    fs.writeFileSync(path.join(dir, '2020-01-01', 'index.json'), '[]');
    proc = spawn('node', ['highlights/server.mjs'], { env: { ...process.env, PORT: String(port), HIGHLIGHTS_DIR: dir, HIGHLIGHTS_ADMIN_KEY: 'k3y' }, stdio: 'ignore' });
    for (let i = 0; i < 60; i++) {
      if (await fetch(`${base}/reel`).then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('the highlights server did not start');
  });
  afterAll(() => {
    proc?.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('starts empty, and deletes days past keeping', async () => {
    expect(await (await fetch(`${base}/reel`)).json()).toEqual({ day: dayKey(), mode: 'auto', clips: [] });
    expect(fs.existsSync(path.join(dir, '2020-01-01'))).toBe(false);
  });

  it('takes a clip, counts it against that person\'s day, and stops at the limit', async () => {
    const dev = device(1);
    expect(await (await fetch(`${base}/quota?device=${dev}`)).json()).toMatchObject({ limit: 3, left: 3 });
    for (let i = 0; i < 3; i++) {
      const r = await post(clip({ clock: 100 - i }, { jump: 0.5 + i * 0.3 }), dev, i === 1 ? {} : {});
      expect(r.status).toBe(201);
      expect((await r.json()).left).toBe(2 - i);
    }
    const over = await post(clip({ clock: 5 }), dev);
    expect(over.status).toBe(429);
    expect(await over.json()).toMatchObject({ error: 'limit', left: 0 });
    expect(await (await fetch(`${base}/quota?device=${dev}`)).json()).toMatchObject({ left: 0 });
    // Somebody else still has all of theirs.
    expect(await (await fetch(`${base}/quota?device=${device(2)}`)).json()).toMatchObject({ left: 3 });
    expect(fs.readdirSync(path.join(dir, dayKey())).filter((f) => f.endsWith('.bilh.gz'))).toHaveLength(3);
  });

  it('takes a compressed clip (a clip compresses well), and the same play twice takes one place', async () => {
    const body = clip({ clock: 77, kind: 'poster' }, { jump: 1.2, near: 2 });
    expect(zlib.gzipSync(body).length).toBeLessThan(body.length / 4);
    const a = await post(new Uint8Array(zlib.gzipSync(body)), device(2), { 'Content-Encoding': 'gzip' });
    expect(a.status).toBe(201);
    const again = await post(body, device(2));
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ again: true, left: 2 });
  });

  it('refuses what is not a clip, what is too big, and a sender with no id', async () => {
    expect((await post(new Uint8Array(300), device(3))).status).toBe(400);
    expect((await post(clip({}), 'x')).status).toBe(400);
    const junk = clip({});
    junk[9] = 0x7b;
    junk[10] = 0x7b;
    expect((await post(junk, device(3))).status).toBe(400);
    expect((await post(new Uint8Array(LIMITS.maxBytes + 10), device(3)).catch(() => ({ status: 413 }))).status).toBe(413);
    // A small file that unpacks to a huge one.
    expect((await post(new Uint8Array(zlib.gzipSync(Buffer.alloc(LIMITS.maxRawBytes + 5000))), device(3), { 'Content-Encoding': 'gzip' })).status).toBe(400);
    expect(await (await fetch(`${base}/quota?device=${device(3)}`)).json()).toMatchObject({ left: 3 });
  });

  it('shows the top three by score, one a person, and never says who sent what', async () => {
    await post(clip({ clock: 30, kind: 'three', pts: 3 }, { from: 3 }), device(4));
    const reel = await (await fetch(`${base}/reel`)).json();
    expect(reel.mode).toBe('auto');
    expect(reel.clips).toHaveLength(3);
    expect(reel.clips.map((c: { rank: number }) => c.rank)).toEqual([1, 2, 3]);
    expect(reel.clips[0].score).toBeGreaterThanOrEqual(reel.clips[1].score);
    expect(reel.clips[0].meta.kind).toBe('poster');
    expect(JSON.stringify(reel)).not.toMatch(/device|address/);
    // The clip itself comes back as it was sent.
    const got = new Uint8Array(await (await fetch(`${base}/clip/${reel.day}/${reel.clips[0].id}`)).arrayBuffer());
    expect(unpackClip(got).meta.kind).toBe('poster');
    expect((await fetch(`${base}/clip/${reel.day}/aaaaaaaaaaaa`)).status).toBe(404);
  });

  it('manual mode from the command line and from the review screen; the review needs the key', async () => {
    const day = dayKey();
    expect((await fetch(`${base}/all`)).status).toBe(403);
    expect((await fetch(`${base}/all?key=wrong`)).status).toBe(403);
    const all = await (await fetch(`${base}/all?key=k3y`)).json();
    expect(all.clips).toHaveLength(5);
    const ids: string[] = all.clips.map((c: { id: string }) => c.id);
    // By hand, worst first.
    const hand = [ids[4], ids[3], ids[2]];
    expect(cli('pick', day, ...hand)).toMatch(/top three are now/);
    let reel = await (await fetch(`${base}/reel`)).json();
    expect(reel.mode).toBe('manual');
    expect(reel.clips.map((c: { id: string }) => c.id)).toEqual(hand);
    expect(cli('list', day)).toMatch(/chosen by hand/);
    expect(cli('auto', day)).toMatch(/back to the picker/);
    expect((await (await fetch(`${base}/reel`)).json()).mode).toBe('auto');
    // The review screen's way.
    const set = await fetch(`${base}/picks?key=k3y`, { method: 'POST', body: JSON.stringify({ day, ids: [ids[1]] }) });
    reel = await set.json();
    expect(reel.mode).toBe('manual');
    expect(reel.clips[0].id).toBe(ids[1]);
    expect(reel.clips).toHaveLength(3);
    expect((await fetch(`${base}/picks`, { method: 'POST', body: JSON.stringify({ day, ids: null }) })).status).toBe(403);
    // Removing a clip takes it out of the reel.
    expect((await fetch(`${base}/clip/${day}/${ids[1]}?key=k3y`, { method: 'DELETE' })).status).toBe(200);
    reel = await (await fetch(`${base}/reel`)).json();
    expect(reel.clips.map((c: { id: string }) => c.id)).not.toContain(ids[1]);
    expect(cli('list', day)).toMatch(/4 clips/);
  });
});
