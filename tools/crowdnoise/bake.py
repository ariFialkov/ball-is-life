"""
Makes the arena's crowd noise: public/crowd-noise/.

Everything but the words of the chants is real people: recordings of real crowds (a college
basketball game, hockey arenas, football grounds, boxing halls), all in the public domain (CC0; see
sources.json and fetch.py). Each piece is cut from them, laid side by side so left and right are
different people, and put in the same big arena (the echo in chant.py), so they sit together as one
crowd however they are mixed:

  bed-*    loops the game fades between as the game heats up: a murmur, a buzz, a roar
  cheer-*  a basket ("RAHHH"), from applause to the roof coming off
  aww-*    a miss ("AWWW"); ooh-*: a gasp at a near thing
  boo-*    a call the crowd does not like
  defense, mvp, airball, go-<team>: the chants (chant.py). The synthetic voices only give the words:
           most of what is heard is the real crowd made to say them (`mouth` below).

The files: crowd.mp3 (everything every game needs, end to end), go-<team>.mp3 (that home team's
chant), index.json (where each piece is, and what may loop).

Usage (Python with numpy, scipy, soundfile, pyworld, kokoro-onnx; ffmpeg):
  python tools/crowdnoise/bake.py <dir with kokoro-v1.0.onnx and voices-v1.0.bin> [only,these,pieces]
"""
import json
import os
import subprocess
import sys

import numpy as np
from scipy.signal import butter, istft, resample_poly, sosfiltfilt, stft

import chant
from chant import CHANTS, SR, arena, loop_convolve

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '.cache/src')
WORK = os.path.join(HERE, '.cache/pieces')
OUT = os.path.join(HERE, '../../public/crowd-noise')
T = np.arange(int(SR * 2.6)) / SR
ECHO = arena(SR)
# A full arena swallows most of its echo: the tail dies faster than the empty building's.
FULL = ECHO * np.exp(-T * 1.4)[:, None]
CLOSE = ECHO * np.exp(-T * 2.6)[:, None]
_cache = {}


def load(i, at=0.0, secs=None):
    """A stretch of a recording: mono, its rumble taken off."""
    if i not in _cache:
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{SRC}/{i}.flac', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
        _cache[i] = sosfiltfilt(butter(3, 140, 'high', fs=SR, output='sos'), np.frombuffer(raw, np.float32).astype(float))
    a = int(at * SR)
    x = _cache[i][a:] if secs is None else _cache[i][a:a + int(secs * SR)]
    if secs is not None and len(x) < int(secs * SR):
        raise ValueError(f'{i}: {at}+{secs} s runs past its end ({len(_cache[i]) / SR:.1f} s)')
    return x.copy()


def rms(x):
    return np.sqrt((x ** 2).mean()) + 1e-9


def norm(x):
    return x / rms(x)


def fade(x, a, b):
    """Eased in over a seconds and out over b."""
    n = len(x)
    e = np.ones(n)
    i, o = min(n, int(a * SR)), min(n, int(b * SR))
    if i:
        e[:i] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, i))
    if o:
        e[n - o:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, o))) ** 1.3
    return x * (e[:, None] if x.ndim > 1 else e)


def wide(l, r, bleed=0.3):
    n = min(len(l), len(r))
    l, r = norm(l[:n]), norm(r[:n])
    return np.stack([l + bleed * r, r + bleed * l], -1)


def shift(x, semis):
    """Higher or lower (and shorter or longer with it), as a tape would."""
    r = 2 ** (semis / 12)
    n = int(len(x) / r)
    return np.interp(np.arange(n) * r, np.arange(len(x)), x)


def many(parts, copies, seconds, rng, spread=0.07, lo=-3.0, hi=2.0, fall=0.0):
    """A small group turned into a big crowd: copies of it all over the arena, each a little different and a little late.
    `fall`: how many semitones the voices sag over its length."""
    n = int(seconds * SR)
    out = np.zeros((n, 2))
    for k in range(copies):
        p = parts[k % len(parts)]
        far = rng.uniform(0, 1) ** 0.6
        s = rng.uniform(lo, hi)
        if fall:
            m = len(p)
            semis = s - fall * np.clip(np.linspace(-0.15, 1, m), 0, 1)
            pos = np.cumsum(2 ** (semis / 12))
            y = np.interp(np.arange(0, pos[-1]), pos, p)
        else:
            y = shift(p, s)
        y = sosfiltfilt(butter(1, 8500 - 5500 * far, 'low', fs=SR, output='sos'), norm(y)) * (1 - 0.6 * far) * rng.uniform(0.7, 1.1)
        at = int(max(0, rng.uniform(0, spread) + 0.05 * far) * SR)
        y = y[:n - at]
        pan = rng.uniform(0.05, 0.95)
        out[at:at + len(y), 0] += y * np.sqrt(1 - pan)
        out[at:at + len(y), 1] += y * np.sqrt(pan)
    return out


def put(x, secs):
    """In the arena: the echo rings on past the end."""
    y = np.concatenate([x, np.zeros((int(secs * SR), 2))])
    from scipy.signal import fftconvolve
    return np.stack([fftconvolve(y[:, c], CLOSE[:, c])[:len(y)] for c in (0, 1)], -1)


def in_arena(x, wet=0.5, tail=1.3, a=0.03, b=2.5):
    """Eased in and out, with a little echo that rings on past the end (the recordings bring their own arenas along; this only ties them together)."""
    x = fade(x, a, b)
    y = np.concatenate([x, np.zeros((int(tail * SR), 2))])
    return fade(norm(y) + wet * norm(put(x, tail)), 0.01, 0.5)


def layer(*xs):
    """(piece, level, when it starts) mixed together."""
    n = max(int(t * SR) + len(x) for x, g, t in xs)
    out = np.zeros((n, 2))
    for x, g, t in xs:
        i = int(t * SR)
        out[i:i + len(x)] += g * (x if x.ndim > 1 else np.stack([x, x], -1))
    return out


def loop(l, r, secs, cross=2.0):
    """Two stretches of crowd made into a loop: the end is folded into the start (equal power)."""
    n, c = int(secs * SR), int(cross * SR)
    x = wide(l, r)[:n + c]
    # Slow swells even out a little: a loop that surges in the same place every time gives itself away.
    e = np.sqrt(sosfiltfilt(butter(1, 0.5, 'low', fs=SR, output='sos'), (x ** 2).mean(1)).clip(1e-6))
    x = x / (e / e.mean())[:, None] ** 0.6
    k = np.linspace(0, np.pi / 2, c)[:, None]
    y = x[:n].copy()
    y[:c] = y[:c] * np.sin(k) + x[n:n + c] * np.cos(k)
    return norm(y) + 0.45 * norm(loop_convolve(y, CLOSE))


# ---------------------------------------------------------------------------
# The chants: the crowd made to say the words

N, HOP = 1024, 192


def _spec(x):
    return stft(np.concatenate([x[-N * 2:], x, x[:N * 2]]), SR, nperseg=N, noverlap=N - HOP)[2]


def _mouth(X, q=42):
    """How open and how loud, moment by moment: the smooth shape of the spectrum."""
    c = np.fft.irfft(np.log(np.abs(X) + 1e-7), axis=0)
    w = np.zeros(c.shape[0])
    w[:q] = np.concatenate([np.ones(q - 6), np.linspace(1, 0, 6)])
    w[-q + 1:] = w[1:q][::-1]
    return np.fft.rfft(c * w[:, None], axis=0).real


def mouth(words, crowd, floor=-34):
    """A real crowd given the mouths and the timing of the people who say the words."""
    n = len(words)
    M, C = _spec(words), _spec(crowd[:n])
    m, c = _mouth(M), _mouth(C)
    m = np.maximum(m - np.percentile(m.max(0), 95), floor / 8.686)
    c = c.mean(1, keepdims=True) * 0.7 + c * 0.3  # (it keeps some of its own movement)
    return istft(C * np.exp(m - c), SR, nperseg=N, noverlap=N - HOP)[1][N * 2:N * 2 + n]


def cloud(parts, n, rng):
    """Real people yelling without stopping for breath: overlapped grains of them, each a little higher or lower."""
    out = np.zeros(n)
    g = int(1.2 * SR)
    for _ in range(int(26 * n / g)):
        p = parts[rng.integers(len(parts))]
        r = 2 ** (rng.uniform(-2.5, 3.5) / 12)
        m = int(g * r)
        if len(p) <= m:
            continue
        s = rng.integers(0, len(p) - m)
        x = np.interp(np.linspace(0, m - 1, g), np.arange(m), p[s:s + m]) * np.hanning(g)
        out[(rng.integers(0, n) + np.arange(g)) % n] += norm(x) * rng.uniform(0.5, 1)
    return out


def hits(times, sounds, period, rounds, rng, people, tight=0.016):
    """Everybody clapping (or stamping) on the beat, give or take."""
    n = int(period * rounds * SR)
    out = np.zeros((n, 2))
    for r in range(rounds):
        for t in times:
            for _ in range(people):
                s = shift(sounds[rng.integers(len(sounds))], rng.uniform(-3, 3))
                far = rng.uniform(0, 1)
                i = (int((r * period + t + rng.normal(0, tight) + 0.045 * far) * SR) + np.arange(len(s))) % n
                pan = rng.uniform(0.05, 0.95)
                out[i, 0] += s * np.sqrt(1 - pan) * (1 - 0.6 * far)
                out[i, 1] += s * np.sqrt(pan) * (1 - 0.6 * far)
    return out


def make_chant(name, kokoro, rounds=2, people=108):
    c = CHANTS[name]
    rng = np.random.default_rng(11)
    src = chant.sources(kokoro, sorted({s[1] for s in c['say']}))
    d = chant.chant(name, src, people=people, rounds=rounds)
    n = len(d)
    # A shout carries on the mouth, not the throat: everybody's hum is turned down.
    d = d - 0.8 * sosfiltfilt(butter(2, 380, 'low', fs=SR, output='sos'), d, axis=0)
    yell = [load(486180, 3, 30), load(486203, 2, 28), load(480755, 1, 9), load(486215, 2, 20)]
    aah = [load(324896, 1.2, 2.6), load(324896, 6.2, 3.0), load(264499, 2.3, 1.5), load(264499, 14.5, 1.4)]
    roar = [np.concatenate([load(480765, 1, 25)] * 2), np.concatenate([load(486218, 20, 60)])]
    parts = []
    for ch in (0, 1):
        x = (1.7 if c.get('clear') else 1.0) * norm(d[:, ch]) + 0.4 * norm(mouth(d[:, ch], cloud(aah, n, rng))) + 0.6 * norm(mouth(d[:, ch], cloud(yell, n, rng))) + 0.5 * norm(mouth(d[:, ch], roar[ch][:n]))
        parts.append(x)
    v = norm(np.stack(parts, -1))
    if c.get('claps'):
        claps = [load(i, 0, 0.35) for i in (377783, 377784, 377780, 377779)]
        v = v + 0.55 * norm(hits(c['claps'], [x / np.abs(x).max() for x in claps], c['period'], rounds, rng, 26))
    if c.get('stomps'):
        st = [fade(load(464125, 0.45 + 0.445 * k, 0.4), 0.002, 0.2) for k in range(1, 9)]
        cl = [load(i, 0, 0.35) for i in (377783, 377780)]
        v = v + 0.4 * norm(hits(c['stomps'], [x / np.abs(x).max() for x in st], c['period'], rounds, rng, 24)) + 0.28 * norm(hits(c['stomps'], [x / np.abs(x).max() for x in cl], c['period'], rounds, rng, 20))
    return norm(v) + (0.4 * norm(loop_convolve(v, CLOSE)) if c.get('clear') else 0.65 * norm(loop_convolve(v, FULL)))


# ---------------------------------------------------------------------------
# Every piece: how it is made, and whether it loops

def sag(x, semis):
    """The pitch of a stretch of crowd let down over its length: "awww"."""
    n = len(x)
    pos = np.cumsum(2 ** (-semis * np.clip(np.linspace(-0.2, 1, n), 0, 1) / 12))
    return np.interp(np.arange(0, pos[-1]), pos, x)


def groan(real, group, seed, fall, level=0.42, secs=3.0):
    """A big real crowd's groan or gasp, and under it the same sound made plainer: a small group saying it, turned into a crowd's."""
    r = np.random.default_rng(seed)
    i, at, d = real
    l, rr = (sag(load(i, at + o, d), fall * 0.5) for o in (0, 0.07))
    x = wide(l, rr)
    g = many(group, 26, secs, r, fall=fall, lo=-4, hi=1)
    n = len(g)
    roar = [np.concatenate([load(480765, 1, 25)] * 2), load(486218, 20, 60)]
    yell = [load(486180, 3, 30), load(486203, 2, 28), load(486215, 2, 20)]
    m = np.stack([mouth(g[:, c], 0.6 * norm(cloud(yell, n, r)) + 0.7 * norm(roar[c][:n])) for c in (0, 1)], -1)
    under = fade(norm(m) + 0.35 * norm(g), 0.05, 1.4)
    return in_arena(layer((x, 1.0, 0.0), (under, level, 0.05)), 0.22, 1.3, 0.05, 1.8)


def pieces():
    small = [load(619007, 0.38, 1.7), load(480785, 0.32, 1.35), load(264499, 14.35, 1.9)]
    ahs = [load(324896, 1.05, 3.0), load(324896, 5.9, 3.6), load(264499, 1.85, 2.0)]
    oohs = [load(324890, 0.8, 3.2), load(324890, 6.25, 3.4), load(264499, 6.0, 1.6), load(264499, 11.35, 1.7)]

    def cheer(l, r, secs, over=None, b=3.2, wet=0.22):
        """Two real roars, one to a side, and something over them: (left, right, seconds, when, how loud)."""
        parts = [(wide(load(*l, secs), load(*r, secs)), 1.0, 0.0)]
        for ol, orr, d, t, g in over or []:
            parts.append((fade(wide(load(*ol, d), load(*orr, d)), 0.1, d * 0.6), g, t))
        return in_arena(layer(*parts), wet, 1.3, 0.03, b)

    return {
        # The three beds.
        'bed-murmur': ('loop', lambda: loop(load(480741, 1, 17), load(480719, 12, 17), 15)),
        'bed-buzz': ('loop', lambda: loop(load(486218, 6, 15), load(486218, 62, 15), 13)),
        'bed-roar': ('loop', lambda: loop(load(480725, 33, 13), load(438398, 5, 13), 11)),
        # Baskets. (The first is the real thing: a college crowd, a basket, the roar and the quiet after.)
        'cheer-1': ('shot', lambda: cheer((412162, 3.0), (412162, 3.09), 6.0, [((494352, 5.3), (494352, 5.42), 5.5, 0.1, 0.6)])),
        'cheer-2': ('shot', lambda: cheer((494352, 5.25), (480688, 0.45), 6.2, [((480771, 3), (480771, 10), 5, 0.15, 0.45)])),
        'cheer-3': ('shot', lambda: cheer((486208, 9.32), (480688, 0.4), 6.0, [((486202, 3), (486210, 0.75), 4.5, 0, 0.6)])),
        'cheer-big': ('shot', lambda: cheer((528799, 3.7), (486199, 26.4), 8.0, [((412162, 3.4), (494352, 5.6), 5, 0.05, 0.7), ((480725, 40), (480725, 60), 7, 0, 0.5)], b=4.0)),
        'cheer-small': ('shot', lambda: cheer((486207, 0.9), (486207, 16.6), 3.8, b=2.2)),
        'applause': ('shot', lambda: in_arena(wide(load(480692, 1.5, 5), load(480692, 7, 5)), 0.3, 1.0, 0.35, 3.2)),
        'win': ('shot', lambda: cheer((486199, 26.3), (528799, 3.6), 14.0, [((480725, 33), (480725, 58), 14, 0, 0.8)], b=6.0)),
        # Misses, near things, bad calls.
        'aww-1': ('shot', lambda: groan((577098, 1.7, 4.3), small, 1, 3.0)),
        'aww-2': ('shot', lambda: groan((612131, 31.3, 3.4), ahs, 2, 3.5)),
        'aww-3': ('shot', lambda: groan((189823, 21.8, 4.6), small[::-1] + ahs[2:], 3, 4.0)),
        'ooh-1': ('shot', lambda: groan((161996, 4.0, 4.4), oohs[2:] + oohs[:1], 4, 0.0, 0.35, 2.4)),
        'ooh-2': ('shot', lambda: groan((612131, 36.4, 3.2), oohs[1:3], 5, 0.5, 0.35, 2.6)),
        'boo-1': ('shot', lambda: in_arena(layer((wide(load(557189, 3.2, 6.5), load(480745, 0.5, 6.5)), 1, 0), (fade(wide(load(504621, 4, 5), load(504621, 26, 5)), 0.4, 2.5), 0.45, 0.1)), 0.22, 1.3, 0.3, 3.0)),
        'boo-2': ('shot', lambda: in_arena(layer((wide(load(577098, 16.6, 4.6), load(557189, 5.5, 4.6)), 1, 0), (fade(wide(load(480745, 2, 4.4), load(480744, 1, 4.4)), 0.3, 2.2), 0.5, 0)), 0.22, 1.3, 0.25, 2.4)),
    }


def one(job):
    name, kokoro = job
    os.makedirs(WORK, exist_ok=True)
    if name in CHANTS:
        kind, y = 'loop', make_chant(name, kokoro)
    else:
        kind, f = pieces()[name]
        y = f()
    # Level: every piece as loud as every other at its loudest second (the game sets the mix), its peaks rounded off.
    w = int(0.4 * SR)
    p = np.convolve((y ** 2).mean(1), np.ones(w) / w, 'same')
    y = y / np.sqrt(np.percentile(p, 90) + 1e-12) * 0.16
    y = np.tanh(y * 1.15) / 1.15
    np.save(os.path.join(WORK, f'{name}.npy'), y.astype(np.float32))
    return name, kind, len(y) / SR


if __name__ == '__main__':
    from concurrent.futures import ProcessPoolExecutor
    kokoro = sys.argv[1]
    every = list(pieces()) + list(CHANTS)
    names = sys.argv[2].split(',') if len(sys.argv) > 2 else every
    kinds = {n: k for n, (k, _) in pieces().items()} | {n: 'loop' for n in CHANTS}
    with ProcessPoolExecutor(int(os.environ.get('JOBS', 4))) as ex:
        for n, k, d in ex.map(one, [(n, kokoro) for n in names]):
            print(f'{n}: {k}, {d:.1f} s', flush=True)
    if any(not os.path.exists(f'{WORK}/{n}.npy') for n in every):
        sys.exit('(not every piece is there yet: nothing packed)')
    os.makedirs(OUT, exist_ok=True)
    index = {'pieces': {}}
    PAD = int(0.25 * SR)  # a loop's end and start, on again either side of it, so it can be cut anywhere near its edges

    def write(file, group):
        """Pieces end to end in one file, a breath apart."""
        out, at = [], 0
        for n in group:
            y = np.load(f'{WORK}/{n}.npy')
            if kinds[n] == 'loop':
                y = np.concatenate([y[-PAD:], y, y[:PAD]])
            index['pieces'][n] = {'file': file, 'at': round((at + (PAD if kinds[n] == 'loop' else 0)) / SR, 4), 'dur': round((len(y) - (2 * PAD if kinds[n] == 'loop' else 0)) / SR, 4), **({'loop': True, **({'period': CHANTS[n]['period']} if n in CHANTS else {})} if kinds[n] == 'loop' else {})}
            out += [y, np.zeros((int(0.12 * SR), 2), np.float32)]
            at += len(y) + int(0.12 * SR)
        raw = np.concatenate(out)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '96k', f'{OUT}/{file}'], input=raw.astype(np.float32).tobytes(), check=True)
        print(f'{file}: {len(raw) / SR:.0f} s, {os.path.getsize(f"{OUT}/{file}") / 1024:.0f} KB')

    write('crowd.mp3', [n for n in every if not n.startswith('go-')])
    for n in every:
        if n.startswith('go-'):
            write(f'{n}.mp3', [n])
    json.dump(index, open(f'{OUT}/index.json', 'w'), indent=1)
