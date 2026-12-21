"""
Turns the raw sheets bake.mjs packed (colour times coverage, coverage in alpha) into the crowd's files.

  fans.webp        the fans' colours, their outline in alpha. The colours are spread a little way
                   past the outline first, so compressing them does not smear the empty sheet in.
  fans-mask.webp   red: the top the game tints; green: its lettering and trim.
  *-lo.webp        the same at half size (phones).

Usage: pack.py <cache dir> <out dir> <width> <height>
(bake.mjs runs it; it leaves the raw sheets in tools/crowd/.cache, so this alone can be run again.)
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

cache, out, W, H = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])


def load(name, lo):
    a = np.fromfile(f"{cache}/{name}.raw", dtype=np.uint8).reshape(H, W, 4).astype(np.float32)
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4 if lo else a


def spread(rgb, known, passes):
    """Fills the unknown texels with the mean of their known neighbours, a ring at a time."""
    for _ in range(passes):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(known.shape, dtype=np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            k = np.roll(known, (dy, dx), (0, 1))
            acc += np.roll(rgb, (dy, dx), (0, 1)) * k[..., None]
            cnt += k
        new = (~known) & (cnt > 0)
        rgb[new] = acc[new] / cnt[new][..., None]
        known = known | new
    return rgb


def pack(job):
    kind, lo = job
    raw = load("colour" if kind == "fans" else "mask", lo)
    cover = raw[..., 3:4]
    a = cover / 255.0
    known = a[..., 0] > 0.35
    rgb = np.where(known[..., None], raw[..., :3] / np.maximum(a, 1e-4), 0)
    rgb = np.clip(spread(rgb, known, 5), 0, 255)
    path = f"{out}/{kind}{'-lo' if lo else ''}.webp"
    if kind == "fans":
        Image.fromarray(np.concatenate([rgb, cover], -1).astype(np.uint8), "RGBA").save(path, quality=70, alpha_quality=40, method=5, exact=True)
    else:
        # (Steps of 17: the edges between shirt and skin need no more, and it packs far smaller.)
        rgb[..., 2] = 0
        Image.fromarray((np.round(rgb / 17) * 17).astype(np.uint8), "RGB").save(path, lossless=True, quality=60, method=4)
    return f"{os.path.basename(path)}: {os.path.getsize(path) / 1024:.0f} KB"


if __name__ == "__main__":
    with ProcessPoolExecutor(4) as pool:
        for line in pool.map(pack, [("fans", False), ("fans-mask", False), ("fans", True), ("fans-mask", True)]):
            print(line)
