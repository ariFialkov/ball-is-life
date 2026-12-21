"""
Turns the raw sheets bake.mjs drew (colour times coverage, coverage in alpha) into the crowd's files.

  fans.webp        colour only, no alpha. Each fan's colours are spread outward past its outline, so
                   the blur of a small or distant fan never mixes in the black of the empty sheet.
  fans-mask.webp   red: the top the game tints; green: its lettering and trim; alpha: the outline.
  *-lo.webp        the same at half size (phones).

Usage: pack.py <cache dir> <out dir> <width> <height>
"""
import sys
import numpy as np
from PIL import Image

cache, out, W, H = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])


def load(name):
    return np.fromfile(f"{cache}/{name}.raw", dtype=np.uint8).reshape(H, W, 4).astype(np.float32)


def half(a):
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4


def spread(rgb, known, passes):
    """Fills the unknown texels with the mean of their known neighbours, a ring at a time."""
    rgb = rgb.copy()
    known = known.copy()
    for _ in range(passes):
        acc = np.zeros_like(rgb)
        cnt = np.zeros(known.shape, dtype=np.float32)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx == 0 and dy == 0:
                    continue
                k = np.roll(np.roll(known, dy, 0), dx, 1)
                acc += np.roll(np.roll(rgb, dy, 0), dx, 1) * k[..., None]
                cnt += k
        new = (~known) & (cnt > 0)
        rgb[new] = acc[new] / cnt[new][..., None]
        known = known | new
    return rgb, known


def pack(colour, mask, suffix):
    a = colour[..., 3:4] / 255.0
    # Out of the coverage: the colour itself, and how much of each texel is top or lettering.
    rgb = np.where(a > 0.02, colour[..., :3] / np.maximum(a, 1e-4), 0)
    m = np.where(a > 0.02, mask[..., :3] / np.maximum(a, 1e-4), 0)
    known = a[..., 0] > 0.35
    rgb, filled = spread(np.where(known[..., None], rgb, 0), known, 10)
    # What is still empty takes a neutral dark tone (nothing ever shows of it).
    rgb[~filled] = (40, 38, 40)
    m, _ = spread(np.where(known[..., None], m, 0), known, 4)
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), "RGB").save(f"{out}/fans{suffix}.webp", quality=90, method=6)
    rgba = np.concatenate([np.clip(m, 0, 255), colour[..., 3:4]], axis=-1).astype(np.uint8)
    Image.fromarray(rgba, "RGBA").save(f"{out}/fans-mask{suffix}.webp", lossless=True, method=6)


colour, mask = load("colour"), load("mask")
pack(colour, mask, "")
pack(half(colour), half(mask), "-lo")
import os

for n in ("fans.webp", "fans-mask.webp", "fans-lo.webp", "fans-mask-lo.webp"):
    print(f"{n}: {os.path.getsize(f'{out}/{n}') / 1024:.0f} KB")
