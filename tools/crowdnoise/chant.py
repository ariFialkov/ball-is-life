"""
The crowd's chants: a building full of people shouting the same words together.

The people are in shout.py: 24 men, each of whom really shouts every word (three times over). A shout
that goes shrill is left out: enough of them, and a rowdy building sounds like a school.
Here their words are cut out and put on the beat, and that is all: a word is sped up or slowed down
a little to fit, and nudged a little toward the pitch the others are at, the way people in a crowd
do, but never taken apart and rebuilt, so every voice in it stays a voice. Each person's three takes
are three people, some of them bigger, each somewhere else in the building, a little early or
late, and they swap takes every round: no recording is ever heard twice at once (that is what makes
a small crowd sound like a machine).

The beat is a real one: DE-FENSE at the Boston Garden runs at 2.04 seconds a round.
"""
import glob
import json
import os
import subprocess

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfiltfilt

SR = 24000
SHOUTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.cache/shouts')
B = 0.51  # the Garden's beat
Q = 0.5


# The highest a man's shout may go, Hz.
SHRILL = 325
# And where they settle.
DEEP = 255


def lets_go(name):
    """LET'S - GO - NAME, then the claps everybody knows: clap, clap, clap-clap-clap."""
    return dict(period=8 * Q, say=[(0, "LET'S", 0.4, 0), (Q, 'GO', 0.42, 0), (2 * Q, name, 0.78, 0.5)], claps=[4 * Q, 5 * Q, 6 * Q, 6.5 * Q, 7 * Q])


# (when its vowel lands, word, how long it should last, semitones it leans up or down)
CHANTS = {
    'defense': dict(period=4 * B, say=[(0, 'DEE', 0.44, 1), (B, 'FENCE', 0.5, 0)], stomps=[2 * B, 3 * B]),
    'mvp': dict(period=4 * 0.52, say=[(0, 'M', 0.42, 0), (0.52, 'V', 0.4, 0), (1.04, 'P', 0.5, 0.5)]),
    'airball': dict(period=2.0, say=[(0, 'AIR', 0.46, 1.5), (0.68, 'BALL', 0.6, 0)], held=0.28),
    'go-ncv': lets_go('VOLTAGE'), 'go-hpk': lets_go('KRAKENS'), 'go-rms': lets_go('SCORPIONS'), 'go-ngf': lets_go('FROST'),
    'go-cap': lets_go('MONARCHS'), 'go-bay': lets_go('GATORS'), 'go-stl': lets_go('FORGE'), 'go-pac': lets_go('SURF'),
    'go-mtv': lets_go('VIPERS'), 'go-hls': lets_go('STAGS'), 'go-svp': lets_go('PHOENIX'), 'go-atl': lets_go('ADMIRALS'),
}


def pitch_of(x):
    """The median pitch of a word (0: none found), by autocorrelation."""
    w = int(0.04 * SR)
    got = []
    e = np.abs(x).max()
    for i in range(0, len(x) - w, w // 2):
        f = x[i:i + w] * np.hanning(w)
        if np.abs(f).max() < 0.3 * e:
            continue
        ac = np.fft.irfft(np.abs(np.fft.rfft(f, 2 * w)) ** 2)[:w]
        lo, hi = SR // 600, SR // 95
        k = lo + int(np.argmax(ac[lo:hi]))
        if ac[k] > 0.45 * ac[0]:
            got.append(SR / k)
    return float(np.median(got)) if len(got) > 1 else 0.0


def quietest(a, t0, t1):
    h = int(0.01 * SR)
    i0, i1 = int(t0 * SR), max(int(t1 * SR), int(t0 * SR) + 3 * h)
    x = a[i0:i1]
    e = np.convolve((x[:len(x) // h * h].reshape(-1, h) ** 2).mean(1), [0.25, 0.5, 0.25], 'same')
    e[0], e[-1] = e[0] * 2, e[-1] * 2  # ('same' halves the ends)
    return t0 + (int(np.argmin(e)) + 0.5) * h / SR


def words(want):
    """Every recording of every word wanted: {word: [(voice, samples, length of the word)]}."""
    out = {w: [] for w in want}
    for f in sorted(glob.glob(f'{SHOUTS}/*.json')):
        spans = json.load(open(f))
        a, _ = sf.read(f[:-5] + '.wav')
        a = sosfiltfilt(butter(2, 110, 'high', fs=SR, output='sos'), a)
        voice = os.path.basename(f)[:-5].split('-', 1)[1]
        for i, (w, s, e, sure) in enumerate(spans):
            if w not in out or sure < 0.3 or e - s > 1.4 or (len(w) > 1 and e - s < 0.05):
                continue
            before = spans[i - 1][2] if i else 0.0
            after = spans[i + 1][1] if i + 1 < len(spans) else len(a) / SR
            if len(w) == 1 or w in ('AIR', 'BALL'):
                # A spelled letter is only a point in time to the aligner, and a held word ends too soon for it: these run from the quietest moment before them to the quietest after.
                s, e = quietest(a, before, s), quietest(a, e, min(after, e + 0.9))
                before, after = s, e
            s0 = max(before + (s - before) * 0.5, s - 0.06)
            e0 = min(after - 0.01, e + 0.2) if after - e > 0.03 else after
            x = a[int(s0 * SR):int(e0 * SR)].copy()
            if len(x) < 0.08 * SR or np.abs(x).max() < 0.02:
                continue
            # The silence at either end is not part of the word.
            h = int(0.005 * SR)
            loud = np.where((x[:len(x) // h * h].reshape(-1, h) ** 2).mean(1) > (x ** 2).mean() * 0.004)[0]
            x = x[loud[0] * h:(loud[-1] + 1) * h]
            s0, e0 = 0.0, len(x) / SR
            n = int(0.006 * SR)
            x[:n] *= np.linspace(0, 1, n)
            m = min(len(x) // 3, int(0.04 * SR))
            x[-m:] *= np.linspace(1, 0, m)
            out[w].append((voice, x / (np.sqrt((x ** 2).mean()) + 1e-9), e0 - s0))
    # A cut much longer than everybody else's caught some of the next word; a much shorter one lost some of its own.
    for w, got in out.items():
        mid = np.median([d for _, _, d in got] or [0])
        out[w] = [g for g in got if 0.55 * mid < g[2] < 1.8 * mid]
    return out


def fit(x, tempo, pitch):
    """A word a little longer or shorter, higher or lower, with the size of the speaker's head left alone (Rubber Band)."""
    if abs(tempo - 1) < 0.03 and abs(pitch - 1) < 0.01:
        return x
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', f'rubberband=tempo={tempo:.3f}:pitch={pitch:.4f}:formant=preserved:pitchq=quality', '-f', 'f32le', '-'], input=x.astype(np.float32).tobytes(), capture_output=True, check=True).stdout
    return np.frombuffer(r, np.float32).astype(float)


def vowel_at(x):
    """When the vowel comes in (seconds): what people line up on the beat."""
    b = sosfiltfilt(butter(2, [200, 1200], 'band', fs=SR, output='sos'), x)
    h = 120
    e = np.sqrt((b[:len(b) // h * h].reshape(-1, h) ** 2).mean(1))
    return int(np.argmax(e > 0.45 * e.max())) * h / SR


def tape(x, semis):
    r = 2 ** (semis / 12)
    n = int(len(x) / r)
    return np.interp(np.arange(n) * r, np.arange(len(x)), x)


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


def chant(name, rounds=3, copies=3, seed=1):
    """The voices of a chant, placed in the building (stereo, looping: what runs past the end comes round to the start)."""
    c = CHANTS[name]
    rng = np.random.default_rng(seed)
    n = int(c['period'] * rounds * SR)
    out = np.zeros((n, 2))
    got = words({w for _, w, _, _ in c['say']})
    for t, word, length, lean in c['say']:
        takes = [g for g in got[word] if g[2] > c.get('held', 0) and pitch_of(g[1]) < SHRILL]
        if len({v for v, _, _ in takes}) < 8:
            raise SystemExit(f'{name}: only {len(takes)} takes of {word}')
        f0 = [pitch_of(x) for _, x, _ in takes]
        # Where a grown man shouts from: people drift toward the ones round them, and these settle low.
        mid = min(DEEP, np.median([f for f in f0 if f > 0] or [DEEP]))
        by = {}
        for (v, x, d), f in zip(takes, f0):
            up = np.clip(0.55 * 12 * np.log2(mid / f), -2.0, 1.5) if f > 0 else 0.0
            y = fit(x, float(np.clip(d / length, 0.84, 1.25)), 2 ** ((up + lean) / 12))
            by.setdefault(v, []).append(y / (np.sqrt((y ** 2).mean()) + 1e-9))
        # (Some words were shouted by more people than others: each is as loud as the rest all the same.)
        loud = 1 / np.sqrt(sum(min(copies, len(ys)) for ys in by.values()))
        for v, ys in by.items():
            for k in range(copies):
                # A person: always in the same seat, always a little early or a little late.
                me = np.random.default_rng([seed, k] + [ord(ch) for ch in v])
                far, pan, late, size = me.uniform(0, 1) ** 0.8, me.uniform(0.06, 0.94), me.normal(0, 0.026), me.uniform(-1.0, 0.3)
                apart = int(me.uniform(-0.0008, 0.0008) * SR)
                cut = butter(1, 10000 - 6000 * far, 'low', fs=SR, output='sos')
                for r in range(rounds):
                    if k >= len(ys) or me.random() > 0.95:
                        continue
                    y = tape(ys[(k + r) % len(ys)], size + rng.normal(0, 0.15))
                    at = r * c['period'] + t - vowel_at(y) + late + 0.035 * far + rng.normal(0, 0.012)
                    y = sosfiltfilt(cut, y) * (1 - 0.6 * far) * rng.uniform(0.8, 1.1) * loud
                    # (It gets to one ear a little before the other, by way of a different wall.)
                    i = (int(at * SR) + np.arange(len(y))) % n
                    np.add.at(out[:, 0], (i + max(0, apart)) % n, y * np.sqrt(1 - pan))
                    np.add.at(out[:, 1], (i + max(0, -apart)) % n, y * np.sqrt(pan))
    return out


def loop_convolve(x, ir):
    """Echo that wraps round, so a loop has no seam."""
    n = len(x)
    y = np.stack([fftconvolve(np.concatenate([x[:, c], x[:, c], x[:, c]]), ir[:, c])[n:2 * n] if len(ir) > n else fftconvolve(np.concatenate([x[:, c], x[:, c]]), ir[:, c])[n:2 * n] for c in (0, 1)], -1)
    return y
