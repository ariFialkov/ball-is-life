/**
 * Turns the player models from .glb (which the platform's uploader refuses) into the files the game
 * ships: <name>.json, the same glTF in its text form with its geometry in base64, and <name>.jpg,
 * its texture. Nothing is resampled or re-encoded: the geometry's and the picture's bytes are
 * copied as they are.
 *
 *   node tools/models/convert.mjs      reads tools/models/glb/, writes public/models/
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const from = path.join(here, 'glb');
const to = path.resolve(here, '../../public/models');

for (const dir of fs.readdirSync(from)) {
  fs.mkdirSync(path.join(to, dir), { recursive: true });
  for (const file of fs.readdirSync(path.join(from, dir)).filter((f) => f.endsWith('.glb'))) {
    const name = file.slice(0, -4);
    const b = fs.readFileSync(path.join(from, dir, file));
    if (b.toString('latin1', 0, 4) !== 'glTF') throw new Error(`${file}: not a .glb`);
    const jsonLen = b.readUInt32LE(12);
    const gltf = JSON.parse(b.toString('utf8', 20, 20 + jsonLen));
    const bin = b.subarray(28 + jsonLen, 28 + jsonLen + b.readUInt32LE(20 + jsonLen));

    if (gltf.images?.length !== 1 || gltf.images[0].mimeType !== 'image/jpeg') throw new Error(`${file}: expected one JPEG texture`);
    const image = gltf.images[0].bufferView;
    const iv = gltf.bufferViews[image];
    fs.writeFileSync(path.join(to, dir, `${name}.jpg`), bin.subarray(iv.byteOffset ?? 0, (iv.byteOffset ?? 0) + iv.byteLength));
    gltf.images[0] = { uri: `${name}.jpg` };

    // The geometry without the picture: every other piece copied across, eight-byte aligned.
    const parts = [];
    let at = 0;
    const move = (v) => {
      const o = v.byteOffset ?? 0;
      const pad = (8 - (at % 8)) % 8;
      parts.push(Buffer.alloc(pad), bin.subarray(o, o + v.byteLength));
      at += pad;
      v.byteOffset = at;
      at += v.byteLength;
    };
    gltf.bufferViews.forEach((v, i) => {
      if (i === image) return;
      // (A compressed piece: its bytes are where the extension says; its own place is in an empty stand-in buffer.)
      const packed = v.extensions?.EXT_meshopt_compression;
      if (packed) move(packed);
      else move(v);
    });
    gltf.bufferViews.splice(image, 1);
    for (const a of gltf.accessors) {
      if (a.sparse) throw new Error(`${file}: sparse accessors are not handled`);
      if (a.bufferView > image) a.bufferView--;
    }
    gltf.buffers[0].byteLength = at;
    gltf.buffers[0].uri = `data:application/octet-stream;base64,${Buffer.concat(parts).toString('base64')}`;
    fs.writeFileSync(path.join(to, dir, `${name}.json`), JSON.stringify(gltf));
    console.log(`${dir}/${name}: ${b.length} -> ${fs.statSync(path.join(to, dir, `${name}.json`)).size} + ${iv.byteLength}`);
  }
}
