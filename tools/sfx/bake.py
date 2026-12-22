"""
Makes the game's small sounds (public/sfx): the ball, the rim, the net, shoes on the floor, hands and
bodies, the whistle, the buzzer, and the menus.

Every one is cut from real recordings (SOUNDS below says which, and from when to when): a ball on a gym
floor, a pro hoop, a real net, sport shoes running on wood, a referee in a gym, and for the menus a
marimba, a vibraphone and a wood block. Each has several takes, so nothing repeats itself. They are only
trimmed, filtered, levelled and given a little of the building's echo. The one thing generated is the
countdown beep, which in an arena is an electronic beep too.

Every take comes out equally loud; how loud each one plays is up to the game (src/engine/sfx.ts).

Usage: python tools/crowdnoise/fetch.py tools/sfx, then python tools/sfx/bake.py
(Python with numpy, scipy; ffmpeg)
"""
import glob
import json
import os
import subprocess
import sys

import numpy as np
from scipy.signal import butter, fftconvolve, resample, sosfiltfilt

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '../crowdnoise'))
from chant import arena  # noqa: E402

SRC = os.path.join(HERE, '.cache/src')
OUT = os.path.join(HERE, '../../public/sfx')
SR = 44100
_loaded = {}


def load(i):
    if i not in _loaded:
        f = glob.glob(f'{SRC}/{i}.*')[0]
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
        _loaded[i] = np.frombuffer(raw, np.float32).astype(float)
    return _loaded[i]


def band(x, lo=None, hi=None, order=2):
    if lo:
        x = sosfiltfilt(butter(order, lo, 'high', fs=SR, output='sos'), x)
    if hi:
        x = sosfiltfilt(butter(order, min(hi, SR * 0.45), 'low', fs=SR, output='sos'), x)
    return x


def loudness(x):
    """The loudest 40 ms of it, as an ear hears it (little of the deep bass)."""
    y = band(np.concatenate([x, np.zeros(SR // 10)]), 150, 9000, 1)
    w = int(0.04 * SR)
    return np.sqrt(np.convolve(y ** 2, np.ones(w) / w, 'valid').max() + 1e-12)


def cut(i, t, dur, lo=None, hi=None, rate=1.0, snap=True, fade=None, attack=0.0015):
    """`dur` seconds of a recording from `t` (moved to the start of the hit there), filtered, faded, played at `rate`."""
    x = load(i)
    if snap:
        a = max(0, int((t - 0.05) * SR))
        w = band(x[a:int((t + min(dur, 0.25)) * SR)], 150)
        e = np.abs(w)
        k = np.argmax(e > 0.18 * e.max())
        s = max(0, a + k - int(0.003 * SR))
    else:
        s = int(t * SR)
    y = x[max(0, s - 4000):s + int(dur * SR)].copy()
    lead = min(4000, s)
    y = band(y, lo, hi)[lead:]
    n = max(2, int(attack * SR))
    y[:n] *= np.linspace(0, 1, n)
    m = int((fade or dur * 0.6) * SR)
    m = min(m, len(y) - n)
    y[-m:] *= np.cos(np.linspace(0, np.pi / 2, m)) ** 2
    if rate != 1:
        y = resample(y, int(len(y) / rate))
    return y / loudness(y)


def mix(*layers):
    """Layers of (sound, dB, seconds later)."""
    n = max(len(x) + int(at * SR) for x, _, at in layers)
    out = np.zeros(n)
    for x, db, at in layers:
        k = int(at * SR)
        out[k:k + len(x)] += x * 10 ** (db / 20)
    return out


_room = arena(SR)[:, 0]
_room = _room / np.sqrt((_room ** 2).sum())


def room(x, db=-14, decay=3.2, tail=0.7):
    """A little of the building round a sound recorded close up."""
    ir = _room * np.exp(-np.arange(len(_room)) / SR * decay)
    y = fftconvolve(np.concatenate([x, np.zeros(int(tail * SR))]), ir)[:len(x) + int(tail * SR)]
    y *= np.linspace(1, 0, len(y)) ** 0.5
    y[:len(x)] += x * 10 ** (-db / 20) * np.sqrt((y ** 2).sum() / (x ** 2).sum())
    return y


def beep(f=990, dur=0.11):
    t = np.arange(int(dur * SR)) / SR
    y = np.sin(2 * np.pi * f * t) + 0.22 * np.sin(4 * np.pi * f * t) + 0.08 * np.sin(6 * np.pi * f * t)
    return y * np.clip(t / 0.006, 0, 1) * np.clip((dur - t) / 0.03, 0, 1)


def note(i, semis=0, dur=0.6, hi=None):
    return cut(i, 0, dur, 90, hi, rate=2 ** (semis / 12), fade=dur * 0.85)


# The marimba's bars (Versilian Studios Chamber Orchestra; named as they sound) and the vibraphone's two Cs.
C3, F4, C5, G5, B5 = 373579, 373583, 373580, 373586, 373578
VIB_LO, VIB_HI = 593549, 593540
WOOD = [375741, 375742, 375743]


# Eight pairs of sneakers, five squeaks of each, so every player can wear his own (SHOES in src/engine/sfx.ts).
PAIRS = [
    [(68247, t, 0.32) for t in (14.23, 16.27, 40.79, 43.02, 44.46)],
    [(543574, t, 0.22) for t in (0.86, 1.75, 3.53, 4.38, 6.87)],
    [(88502, t, 0.26) for t in (1.71, 2.08, 3.4, 4.64, 6.96)],
    [(71224, 3.6, 0.16), (71224, 4.04, 0.15), (71224, 4.55, 0.2), (71224, 4.81, 0.13), (71224, 6.42, 0.16)],
    [(518658, 3.21, 0.15), (518658, 4.34, 0.2), (518658, 5.29, 0.19), (518658, 6.45, 0.13), (518658, 7.38, 0.17)],
    [(83471, 0.98, 0.18), (83471, 1.3, 0.1), (83471, 1.49, 0.08), (83471, 2.18, 0.16), (83471, 4.95, 0.21)],
    [(88502, 5.77, 0.22), (88502, 7.7, 0.2), (88502, 8.65, 0.24), (88502, 9.2, 0.17), (187343, 0.05, 0.3)],
    [(235713, 23.97, 0.22), (235713, 26.0, 0.12), (235713, 30.25, 0.21), (235713, 39.44, 0.17), (235713, 40.31, 0.17)],
]


def squeak(i, t, d):
    # (What is left of the footstep under it is taken out: the steps are their own sound.)
    return room(cut(i, t, d, 1000, 13000, snap=False, attack=0.004, fade=d * 0.5), -13, 4.5, 0.45)


def sounds():
    s = {}
    # A ball on a wooden gym floor: two gyms.
    s['bounce'] = [cut(175833, t, 0.34, 45, rate=r) for t, r in ((9.45, 1), (10.55, 0.98), (11.32, 1), (12.7, 1.02), (16.52, 1), (19.77, 0.99), (24.68, 1.01), (28.15, 1))] + [cut(262507, t, 0.3, 50) for t in (27.03, 27.45, 28.07, 28.62)]
    # Hands: a basketball caught, close up.
    s['catch'] = [room(cut(451641, t, 0.17, 60, 9000), -19) for t in (0.85, 1.75, 3.05, 4.35, 5.85, 7.4, 12.8, 15.1)]
    # Let go of: a palm coming off the leather and the ball going.
    s['pass'] = [room(mix((cut(94647, t, 0.1, 130, 7000), 0, 0), (cut(393811 + k % 2 * 2, 0.02, 0.16, 500, 5000, rate=1.05 + 0.05 * k, snap=False), -9, 0.01)), -20) for k, t in enumerate((13.05, 14.5, 15.4, 17.05, 19.15))]
    s['shoot'] = [room(mix((cut(94647, t, 0.09, 200, 6000), -3, 0.02), (cut(c, a, 0.22, 500, 7000, snap=False, attack=0.05), -5, 0)), -20) for t, c, a in ((10.0, 493320, 0.38), (11.35, 493301, 0.4), (16.45, 493320, 0.42), (18.25, 493301, 0.42))]
    # A hand on the ball, dry (a steal, a tip), and the flat of the hand through it (a block).
    s['slap'] = [room(cut(425254, t, 0.09, 180, 9000), -17) for t in (5.43, 6.68, 10.35, 13.76, 12.68)]
    s['block'] = [room(mix((cut(483250, a, 0.16, 90, 7500), 0, 0), (cut(451641, b, 0.2, 50, 5000), -1, 0.004)), -15) for a, b in ((2.65, 19.62), (4.87, 22.91), (5.96, 16.16), (7.11, 4.35))]
    # The net, the iron, the glass.
    s['swish'] = [room(cut(518048, t, d, 70, snap=False, fade=0.12, attack=0.004), -24, tail=0.4) for t, d in ((0.18, 0.5), (0.86, 0.5), (1.59, 0.46), (2.17, 0.46), (2.76, 0.5), (4.11, 0.6))]
    s['rim'] = [room(mix((cut(402662, t, 0.35, 60, fade=0.14), 0, 0), (cut(451641, b, 0.16, 60, 4000), -11, 0)), -25, tail=0.5) for t, b in ((0.3, 0.85), (0.66, 4.35), (1.41, 5.85), (2.07, 7.4), (2.44, 12.8), (2.84, 0.85), (4.2, 4.35))]
    s['board'] = [room(mix((cut(324247, 0.06, 0.48, 90, rate=r, snap=False, fade=0.3), 0, 0), (cut(451641, b, 0.16, 50, 1200), -5, 0.01)), -17) for r, b in ((0.95, 7.4), (1, 4.35), (1.05, 15.1))]
    s['dunk'] = [room(mix((cut(402662, t, 0.5, 100, 12000, rate=0.88), 0, 0), (cut(406488, 0, 0.55, 80, 7000, rate=0.9), -6, 0.005), (cut(324247, 0.06, 0.48, 90, 9000, rate=0.88, snap=False), -5, 0.03), (cut(451641, 22.91, 0.2, 45, 3000), -4, 0)), -16) for t in (1.41, 2.44, 4.2)]
    # Shoes: a man in sport shoes running on a wooden floor; the same shoes coming down from a jump; and the squeaks.
    s['step'] = [cut(273408, t, 0.24, 60, 14000, fade=0.1) for t in (2.58, 2.94, 3.32, 4.03, 5.92, 6.3, 7.05, 7.42, 7.78, 8.53, 8.92, 9.3)]
    s['land'] = [room(mix((cut(273408, a, 0.17, 60, 7000, rate=0.88), 0, 0), (cut(273408, b, 0.17, 60, 7000, rate=0.92), -2, 0.028), (cut(496187, 0.05, 0.22, 45, 900), -3, 0.005)), -18) for a, b in ((2.94, 7.05), (3.32, 8.92), (7.42, 5.92))]
    s['squeak'] = [squeak(i, t, d) for pair in PAIRS for i, t, d in pair]
    # Bodies: a bump through a jersey.
    s['bump'] = [room(mix((x, 0, 0), (cut(c, a, 0.25, 600, 8000, snap=False, attack=0.02), -11, 0)), -19) for x, c, a in ((cut(496187, 0.05, 0.24, 50, 3000), 493320, 0.4), (cut(584414, 2.6, 0.2, 60, 3000), 493301, 0.4), (cut(187136, 0.37, 0.2, 60, 2500), 493320, 0.42), (cut(584414, 0.69, 0.2, 60, 3000), 493301, 0.42))]
    # The officials and the scorer's table.
    s['whistle'] = [cut(218318, 0.07, 1.9, 700, snap=False, fade=1.2, attack=0.01), room(cut(538422, 0.02, 0.44, 700, 9000, snap=False, fade=0.06, attack=0.01), -10, 2.2, 1.2)]
    s['shotclock'] = [cut(510026, 0.72, 1.35, 200, 8000, fade=0.7, attack=0.006)]
    s['horn'] = [room(mix((cut(510026, 0.72, 2.0, 150, 7000, rate=0.75, fade=0.9, attack=0.01), 0, 0), (cut(510026, 0.72, 1.6, 100, 5000, rate=0.5, fade=0.7, attack=0.02), 1, 0)), -10, 1.6, 1.0)]
    s['beep'] = [room(beep(), -17)]
    # The menus: wood and mallets.
    s['ui-move'] = [cut(w, 0, 0.09, 300, 9000) for w in WOOD]
    s['ui-select'] = [mix((note(C5, dur=0.42, hi=5000), 0, 0), (cut(375734, 0, 0.08, 400, 8000), -11, 0))]
    s['ui-back'] = [mix((note(F4, dur=0.36, hi=3500), 0, 0), (cut(375741, 0, 0.08, 300, 6000), -12, 0))]
    s['ui-toggle'] = [mix((note(G5, -3, dur=0.24, hi=5000), -3, 0), (cut(375742, 0, 0.08, 400, 8000), -4, 0))]
    s['ui-confirm'] = [room(mix((note(C5, dur=0.5, hi=5000), 0, 0), (note(G5, 0, dur=0.7, hi=6000), 0, 0.085)), -16)]
    s['ui-pick'] = [room(mix((note(C3, dur=0.5, hi=3000), 0, 0), (note(C5, dur=0.5, hi=5000), -4, 0.01), (note(G5, dur=0.6), -7, 0.02)), -14)]
    s['ui-wipe'] = [cut(434872, t, 0.42, 200, 6000, snap=False, attack=0.12, fade=0.26) for t in (1.3, 2.2, 7.58)]
    s['ui-slide'] = [cut(582892, 0.02, 0.42, 300, 5000, rate=1.15, snap=False, attack=0.05, fade=0.3), cut(582896, 0.02, 0.3, 300, 5000, snap=False, attack=0.04, fade=0.2)]
    s['ui-win'] = [room(mix((note(C5, dur=0.9), 0, 0), (note(C5, 4, dur=0.9), 0, 0.1), (note(G5, dur=0.9), 0, 0.2), (note(B5, 1, dur=1.2), 0, 0.3), (note(VIB_HI, dur=1.6), -4, 0.3), (note(VIB_LO, dur=1.6), -5, 0.3)), -12, 2)]
    s['ui-lose'] = [room(mix((note(F4, 2, dur=0.8, hi=3000), 0, 0), (note(F4, -1, dur=1.0, hi=2500), 0, 0.2)), -14, 2)]
    return s


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    gap = np.zeros(int(0.06 * SR))
    # A tick at the head of the file that the game measures by (never played).
    tick = np.zeros(int(0.1 * SR))
    tick[int(0.05 * SR):int(0.05 * SR) + 40] = 0.95
    parts, index, at = [tick, gap], {}, len(tick) + len(gap)
    for name, takes in sounds().items():
        index[name] = []
        for x in takes:
            x = x / loudness(x) * 0.13
            # The sharpest peaks are rounded off rather than turning the whole take down.
            x = np.where(np.abs(x) > 0.6, np.sign(x) * (0.6 + 0.35 * np.tanh((np.abs(x) - 0.6) / 0.35)), x)
            index[name].append([round(at / SR, 4), round(len(x) / SR, 4)])
            parts += [x, gap]
            at += len(x) + len(gap)
    y = np.concatenate(parts).astype(np.float32)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '128k', f'{OUT}/sfx.mp3'], input=y.tobytes(), check=True)
    json.dump({'tick': 0.05, 'sounds': index}, open(f'{OUT}/index.json', 'w'), separators=(',', ':'))
    print(f'{len(index)} sounds, {sum(map(len, index.values()))} takes, {len(y) / SR:.1f} s, {os.path.getsize(OUT + "/sfx.mp3") // 1024} KB')
    if len(sys.argv) > 1:
        y.tofile(sys.argv[1])
