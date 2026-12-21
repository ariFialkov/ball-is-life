#!/usr/bin/env python3
"""Makes Walt's reference voice (walt.flac) from its seed (walt-first.flac: see make.py).

The recorder's voice model reads Walt's passage in the seed voice a few times, with some life in
it. The reading kept is one at his pitch, with every word right, and the widest pitch range of
those: a lively one. It replaces walt.flac, and the recorder then re-records his every line.

Usage (the recorder's Python, from the repo root): python tools/commentary/voices/second.py [takes=5]
"""
import os, sys
import numpy as np, soundfile as sf, torch

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import generate as G

# The passage (the same one the seed reads); kept here so this script needs no Kokoro.
TEXT = 'Good evening, everybody, and welcome to the arena! I have been calling this game for forty years, and I will tell you, nights like this one never get old. He drives the lane, he scores! Oh, what a play that was!'
# Walt's speaking pitch (median, Hz): a reading outside it is not him.
PITCH = (88, 128)


def pitch_range(a):
    """(median pitch in Hz, 5th-to-95th percentile range in semitones)."""
    import parselmouth
    f = parselmouth.Sound(a.astype(np.float64), G.SR).to_pitch(time_step=0.01, pitch_floor=55, pitch_ceiling=500).selected_array['frequency']
    v = f[f > 0]
    st = 12 * np.log2(v / np.median(v))
    return float(np.median(v)), float(np.percentile(st, 95) - np.percentile(st, 5))


if __name__ == '__main__':
    from chatterbox.tts import ChatterboxTTS
    takes = int(sys.argv[1]) if len(sys.argv) > 1 else 5
    model = ChatterboxTTS.from_pretrained(device='cpu')
    ears = G.Recogniser(os.cpu_count() or 4)
    model.prepare_conditionals(os.path.join(HERE, 'walt-first.flac'), exaggeration=0.5)
    best = None
    for seed in range(takes):
        torch.manual_seed(100 + seed)
        a = G.trim(model.generate(TEXT, exaggeration=0.75, cfg_weight=0.4, temperature=0.8).squeeze(0).numpy().astype(np.float32))
        said = G.similarity(TEXT, ears.hear(a))
        f0, rng = pitch_range(a)
        ok = PITCH[0] <= f0 <= PITCH[1] and said > 0.9
        print(f'take {seed}: heard {said:.2f}, pitch {f0:.0f} Hz, range {rng:.1f} semitones{"" if ok else " (not kept)"}')
        if ok and (best is None or rng > best[0]):
            best = (rng, a)
    if not best:
        raise SystemExit('no reading was good enough: run it again with more takes')
    sf.write(os.path.join(HERE, 'walt.flac'), best[1], G.SR)
    print('walt.flac written')
