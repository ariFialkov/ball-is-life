"""
The crowd's chants: hundreds of people shouting together, somewhere in a big arena.

No recording of the right words exists that a game may use, so the people are synthetic: every one
of Kokoro's 54 stock voices (Apache licence; men and women, from nine languages) says each
syllable, and each of them stands in for several people. For every person and every beat the
syllable is taken apart with the WORLD vocoder and put back together the way it is shouted: its
vowel stretched to the length the chant gives it, the pitch raised to that person's shouting pitch
and bent the way a crowd bends it, the mouth more open and the voice brighter. Then everybody is
placed in the arena (near or far, left or right, a little early or late; the far ones arrive later
and duller), and the arena's echo goes over the lot.

The beat is a real one: DE-FENSE at the Boston Garden runs at 2.04 seconds a round.
"""
import os
import sys

import numpy as np
import pyworld as pw
from scipy.signal import butter, fftconvolve, resample_poly, sosfiltfilt

SR = 24000
CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.cache')

# syllable -> how Kokoro is told to say it
IPA = {
    'dee': 'dˈiː!', 'fense': 'fˈɛns!', 'em': 'ˈɛm!', 'vee': 'vˈiː!', 'pee': 'pˈiː!', 'lets': 'lˈɛts!', 'go': 'ɡˈoʊ!', 'air': 'ˈɛɹ!', 'ball': 'bˈɔːl!',
    'vol': 'vˈoʊl!', 'tage': 'tˈɪdʒ!', 'kra': 'kɹˈæ!', 'kens': 'kˈənz!', 'scor': 'skˈɔːɹ!', 'pi': 'pˈiː!', 'ons': 'ˈənz!', 'frost': 'fɹˈɔst!',
    'mon': 'mˈɑː!', 'archs': 'nˈɑːɹks!', 'gay': 'ɡˈeɪ!', 'tors': 'tˈɚz!', 'forge': 'fˈɔːɹdʒ!', 'surf': 'sˈɜːf!', 'vi': 'vˈaɪ!', 'pers': 'pˈɚz!',
    'stags': 'stˈæɡz!', 'phoe': 'fˈiː!', 'nix': 'nˈɪks!', 'ad': 'ˈæd!', 'mir': 'mˈɚ!', 'als': 'ˈəlz!',
}
B = 0.51  # the Garden's beat
Q = 0.5


def lets_go(*name):
    """LET'S - GO - NAME, then the claps everybody knows: clap, clap, clap-clap-clap."""
    at = {1: [(2 * Q, 1.5 * Q)], 2: [(2 * Q, 0.95 * Q), (3 * Q, 0.8 * Q)], 3: [(2 * Q, 0.55 * Q), (2.6 * Q, 0.4 * Q), (3.1 * Q, 0.75 * Q)]}[len(name)]
    st = {1: [2], 2: [2.5, 0], 3: [2.5, 1, 0]}[len(name)]
    return dict(period=8 * Q, say=[(0, 'lets', 0.5 * Q, 0), (Q, 'go', 0.8 * Q, 0)] + [(t, n, d, s) for (t, d), n, s in zip(at, name, st)],
                claps=[4 * Q, 5 * Q, 6 * Q, 6.5 * Q, 7 * Q])


# (when, syllable, how long its vowel is held, how many semitones above the person's own shouting pitch)
CHANTS = {
    'defense': dict(period=4 * B, say=[(0, 'dee', 0.36, 1.5), (B, 'fense', 0.3, 0)], stomps=[2 * B, 3 * B]),
    # (`clear`: words that are easily lost in a crowd: everybody closer together, and the voices themselves further forward.)
    'mvp': dict(period=2.2, say=[(0, 'em', 0.37, 0), (0.56, 'vee', 0.25, 0), (1.12, 'pee', 0.34, 1)], clear=True),
    'airball': dict(period=2.4, say=[(0, 'air', 0.66, 3), (1.05, 'ball', 0.8, 0)], sung=True, clear=True),
    'go-ncv': lets_go('vol', 'tage'), 'go-hpk': lets_go('kra', 'kens'), 'go-rms': lets_go('scor', 'pi', 'ons'), 'go-ngf': lets_go('frost'),
    'go-cap': lets_go('mon', 'archs'), 'go-bay': lets_go('gay', 'tors'), 'go-stl': lets_go('forge'), 'go-pac': lets_go('surf'),
    'go-mtv': lets_go('vi', 'pers'), 'go-hls': lets_go('stags'), 'go-svp': lets_go('phoe', 'nix'), 'go-atl': lets_go('ad', 'mir', 'als'),
}


def analyse(wav):
    """A syllable as the vocoder has it, and where its vowel is (frames of 5 ms)."""
    x = wav.astype(np.float64)
    x = x / (np.abs(x).max() + 1e-9)
    f0, t = pw.harvest(x, SR, f0_floor=70, f0_ceil=600)
    sp = pw.cheaptrick(x, f0, t, SR)
    ap = pw.d4c(x, f0, t, SR)
    e = np.array([np.sqrt((x[max(0, int(s * SR) - 60):int(s * SR) + 60] ** 2).mean() + 1e-12) for s in t])
    loud = e > e.max() * 0.22
    v = np.where(loud & (f0 > 0))[0]
    if len(v) < 6:
        return None
    # The longest voiced, loud stretch is the vowel.
    runs = np.split(v, np.where(np.diff(v) > 3)[0] + 1)
    r = max(runs, key=len)
    on = np.where(e > e.max() * 0.03)[0]
    return dict(f0=f0, sp=sp, ap=ap, v0=int(r[0]), v1=int(r[-1]) + 1, a=int(on[0]), b=int(on[-1]) + 1)


# Syllables that end on an open mouth: they stop when their vowel does, which leaves a gap for the next one to start in.
OPEN = {'dee', 'vee', 'pee', 'go', 'pi', 'vi', 'phoe', 'gay', 'kra', 'mon'}


def shout(s, hold, pitch, rng, sung, open_end=False):
    """One person's syllable: its samples, and how far into them the vowel starts (seconds)."""
    v0, v1 = s['v0'], s['v1']
    n = max(8, int(hold / 0.005))
    # Frames: the consonants as they are, the vowel stretched (its middle more than its ends).
    head = np.arange(max(s['a'], v0 - 34), v0)
    tail = np.arange(v1, min(s['b'], v1 + (10 if open_end else 44)))
    k = np.linspace(0, 1, n)
    body = v0 + (v1 - v0 - 1) * (0.55 * k + 0.45 * (0.5 - 0.5 * np.cos(np.pi * k)))
    idx = np.clip(np.concatenate([head, body, tail]), 0, len(s['f0']) - 1)
    lo = idx.astype(int)
    fr = (idx - lo)[:, None]
    hi = np.minimum(lo + 1, len(s['f0']) - 1)
    sp = np.exp(np.log(s['sp'][lo] + 1e-16) * (1 - fr) + np.log(s['sp'][hi] + 1e-16) * fr)
    ap = s['ap'][lo] * (1 - fr) + s['ap'][hi] * fr
    voiced = s['f0'][lo] > 0
    voiced[len(head):len(head) + n] = True
    # The pitch: up to it, held, and falling away at the end (a sung one stays put).
    u = np.clip((np.arange(len(idx)) - len(head)) / n, 0, 1.25)
    bend = -2.0 * np.exp(-u * 9) - (0.6 if sung else 3.2) * np.clip(u - 0.6, 0, 1) ** 1.3
    wob = np.cumsum(rng.standard_normal(len(idx))) * 0.045
    f0 = np.where(voiced, pitch * 2 ** ((bend + wob - wob.mean()) / 12), 0.0)
    # The mouth: open (the formants, the first one most, move up) and pushed (the top of the voice comes up).
    f = np.linspace(0, SR / 2, sp.shape[1])
    up = 1.0 + rng.uniform(0.03, 0.10)
    low = rng.uniform(0.08, 0.2) * np.exp(-((f - 500) / 420) ** 2)
    src = np.clip(f / (up + low), 0, SR / 2)
    j = src / (SR / 2) * (sp.shape[1] - 1)
    j0 = j.astype(int)
    jf = j - j0
    j1 = np.minimum(j0 + 1, sp.shape[1] - 1)
    L = np.log(sp + 1e-16)
    L = L[:, j0] * (1 - jf) + L[:, j1] * jf
    push = np.interp(f, [0, 250, 700, 1500, 3200, 5500, 12000], [-9, -5, 2, 8, 10, 5, 0]) * rng.uniform(0.7, 1.15)
    sp = np.exp(L + push * np.log(10) / 10)
    ap = np.clip(ap + rng.uniform(0.0, 0.12), 1e-3, 0.999)
    y = pw.synthesize(f0, np.ascontiguousarray(sp), np.ascontiguousarray(ap), SR)
    y /= np.sqrt((y ** 2).mean()) + 1e-9
    # A voice at its limit distorts a little.
    y = np.tanh(y * rng.uniform(0.5, 1.0)) * 1.2
    return y, len(head) * 0.005


def arena(sr, seed=5, seconds=2.6):
    """The echo of a big, full arena: first reflections off the floor, the boards and the roof, then a long soft tail, duller as it dies."""
    rng = np.random.default_rng(seed)
    n = int(sr * seconds)
    t = np.arange(n) / sr
    out = np.zeros((n, 2))
    for lo, hi, rt, g in ((90, 400, 2.3, 1.0), (400, 1500, 2.0, 1.0), (1500, 4000, 1.4, 0.8), (4000, 9000, 0.8, 0.5)):
        band = butter(2, [lo, min(hi, sr / 2 * 0.95)], 'band', fs=sr, output='sos')
        for c in (0, 1):
            nz = sosfiltfilt(band, rng.standard_normal(n))
            out[:, c] += g * nz / nz.std() * 10 ** (-3 * t / rt) * np.clip(t / 0.045, 0, 1) ** 0.7
    out *= 0.02
    for d, g in ((0.017, 0.5), (0.029, 0.42), (0.041, 0.36), (0.058, 0.3), (0.077, 0.25), (0.096, 0.2)):
        for c in (0, 1):
            out[int((d + rng.uniform(-0.004, 0.004)) * sr), c] += g * rng.choice([-1, 1]) * rng.uniform(0.6, 1)
    return out


def sources(kokoro_dir, need):
    """Every voice's every syllable (made once, kept in the cache)."""
    os.makedirs(CACHE, exist_ok=True)
    k = None
    out = {}
    names = np.load(os.path.join(kokoro_dir, 'voices-v1.0.bin')).files
    for syl in need:
        p = os.path.join(CACHE, f'syl-{syl}.npz')
        if not os.path.exists(p):
            if k is None:
                from kokoro_onnx import Kokoro
                k = Kokoro(os.path.join(kokoro_dir, 'kokoro-v1.0.onnx'), os.path.join(kokoro_dir, 'voices-v1.0.bin'))
            d = {}
            for i, v in enumerate(names):
                a, sr = k.create(IPA[syl], voice=v, speed=0.8 + 0.1 * (i % 3), is_phonemes=True, trim=False)
                assert sr == SR
                d[v] = a.astype(np.float32)
            np.savez(p, **d)
        z = np.load(p)
        out[syl] = {v: s for v in names if (s := analyse(z[v])) is not None}
    return out


def chant(name, src, people=220, rounds=4, seed=1):
    """The voices of a chant, dry but placed (stereo, looping: what runs past the end comes round to the start)."""
    c = CHANTS[name]
    rng = np.random.default_rng(seed)
    n = int(c['period'] * rounds * SR)
    out = np.zeros((n, 2))
    voices = sorted({v for s in src.values() for v in s})
    for p in range(people):
        v = voices[p % len(voices)]
        woman = v[1] == 'f'
        own = (rng.normal(345, 38) if woman else rng.normal(212, 26))
        if c.get('sung'):
            own = 293.7 * (1 if woman else 0.5) * 2 ** (rng.normal(0, 0.35) / 12)
        far = rng.uniform(0, 1) ** 0.7
        pan = rng.uniform(0.08, 0.92)
        late = (rng.normal(0, 0.022) + 0.05 * far) * (0.55 if c.get('clear') else 1)
        cut = butter(1, 9000 - 6000 * far, 'low', fs=SR, output='sos')
        keen = rng.uniform(0.75, 1)
        for r in range(rounds):
            if rng.random() > keen:
                continue
            for t, syl, hold, st in c['say']:
                s = src[syl].get(v)
                if s is None:
                    continue
                y, lead = shout(s, hold * rng.uniform(0.85, 1.15), own * 2 ** ((st + rng.normal(0, 0.5)) / 12), rng, c.get('sung'), syl in OPEN and bool(c.get('clear')))
                y = sosfiltfilt(cut, y) * (1 - 0.65 * far) * rng.uniform(0.7, 1.1)
                at = (r * c['period'] + t - lead + late + rng.normal(0, 0.014))
                i = (int(at * SR) + np.arange(len(y))) % n
                np.add.at(out[:, 0], i, y * np.sqrt(1 - pan))
                np.add.at(out[:, 1], i, y * np.sqrt(pan))
    return out


def loop_convolve(x, ir):
    """Echo that wraps round, so a loop has no seam."""
    n = len(x)
    y = np.stack([fftconvolve(np.concatenate([x[:, c], x[:, c], x[:, c]]), ir[:, c])[n:2 * n] if len(ir) > n else fftconvolve(np.concatenate([x[:, c], x[:, c]]), ir[:, c])[n:2 * n] for c in (0, 1)], -1)
    return y


if __name__ == '__main__':
    import time
    import soundfile as sf
    t0 = time.time()
    names = sys.argv[3].split(',')
    need = sorted({s[1] for nm in names for s in CHANTS[nm]['say']})
    src = sources(sys.argv[1], need)
    print('sources', round(time.time() - t0), {k: len(v) for k, v in src.items()})
    for nm in names:
        d = chant(nm, src, people=int(sys.argv[4]) if len(sys.argv) > 4 else 220)
        w = loop_convolve(d, arena(SR))
        for tag, y in (('dry', d), ('wet', d * 0.35 / d.std() + w / w.std())):
            sf.write(f'{sys.argv[2]}/{nm}-{tag}.wav', (y / np.abs(y).max() * 0.8).astype(np.float32), SR)
        print(nm, round(time.time() - t0))
