#!/usr/bin/env python3
"""Makes the two reference voices the recorder copies (walt.flac, juice.flac).

Each starts as a blend of Kokoro's stock voices (kokoro-onnx, Apache licence) reading a few lines,
played back a little slow, which lowers the pitch and the whole voice with it (an older, bigger
man). Neither is a recording, or a copy, of any person.

Juice's is then roughened: a low, irregular flutter and some overdrive, for a voice with gravel in
it (he hollers, and the roughness suits it).

Walt's is not roughened, and is made in two steps. The stock voices read evenly, like a machine
reading, and a calm, low voice copied straight from them keeps that. So the first-generation voice
(this script: walt-first.flac) is only a seed: second.py has the recorder's own voice model
(Chatterbox) read the same passage in that voice, with some life in it, and the best of those
readings (the right pitch, every word right, the widest range) becomes walt.flac. The reference
then carries the voice model's natural delivery, and everything recorded from it does too.

Usage: pip install kokoro-onnx soundfile librosa; fetch kokoro-v1.0.onnx and voices-v1.0.bin from
the kokoro-onnx release page; then
  python tools/commentary/voices/make.py <dir with the two Kokoro files> [walt|juice]
  python tools/commentary/voices/second.py        (in the recorder's Python: see generate.py)
The recorder re-records a commentator's every line when his reference changes.
"""
import os, sys
import numpy as np, soundfile as sf, librosa
from kokoro_onnx import Kokoro

HERE = os.path.dirname(os.path.abspath(__file__))
WALT_TEXT = 'Good evening, everybody, and welcome to the arena! I have been calling this game for forty years, and I will tell you, nights like this one never get old. He drives the lane, he scores! Oh, what a play that was!'
VOICES = {
    # Walt: old and deep, and American (the stock voices in his blend all are). The seed for
    # second.py: written to walt-first.flac, not walt.flac.
    'walt': dict(blend={'am_onyx': 0.5, 'am_santa': 0.25, 'am_adam': 0.25}, speed=0.97, slow=0.94, grit=0, out='walt-first',
                 text=WALT_TEXT),
    # Juice: a grown man with a rough voice, not a boy.
    'juice': dict(blend={'am_adam': 0.4, 'bm_lewis': 0.3, 'am_fenrir': 0.3}, speed=1.05, slow=0.93, grit=0.45,
                  text='Oh, he just threw that down! Get out of here with that! I am fired up tonight, and I do not care who knows it! Bang! Did you see that man? Somebody stop him!'),
}


def slow(a, sr, f):
    """Tape played at f times its speed: pitch and formants come down together."""
    return librosa.resample(a, orig_sr=sr, target_sr=int(sr / f))


def grit(a, sr, depth, seed=1):
    n = np.random.default_rng(seed).standard_normal(len(a))
    N = np.fft.rfft(n)
    fr = np.fft.rfftfreq(len(a), 1 / sr)
    N[(fr < 25) | (fr > 75)] = 0
    m = np.fft.irfft(N, len(a))
    m /= np.abs(m).max() + 1e-9
    y = a * (1 + depth * m)
    y = np.tanh(2.2 * y / (np.abs(y).max() + 1e-9)) / np.tanh(2.2) * np.abs(a).max()
    return y.astype(np.float32)


if __name__ == '__main__':
    d = sys.argv[1]
    k = Kokoro(os.path.join(d, 'kokoro-v1.0.onnx'), os.path.join(d, 'voices-v1.0.bin'))
    for name, v in VOICES.items():
        if len(sys.argv) > 2 and name not in sys.argv[2:]:
            continue
        style = sum(w * k.get_voice_style(n) for n, w in v['blend'].items())
        a, sr = k.create(v['text'], voice=style, speed=v['speed'], lang='en-us')
        a = slow(a.astype(np.float32), sr, v['slow'])
        if v['grit']:
            a = grit(a, sr, v['grit'])
        sf.write(os.path.join(HERE, v.get('out', name) + '.flac'), a, sr)
        print(name, round(len(a) / sr, 1), 's')
