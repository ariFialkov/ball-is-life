"""
Records the people who shout the chants: 24 men, each shouting every chant three times.

They are the voice model of the commentary (Chatterbox, open weights, MIT licence: see
tools/commentary), pushed until they really shout. Each one's voice comes from a few seconds of one
of Kokoro's stock voices (Apache licence) reading a line; none of them is a recording or a copy
of a person. The takes, and where every word in them is, go to .cache/shouts;
chant.py cuts the words out and puts them on the beat.

Usage: python tools/crowdnoise/shout.py refs <dir with the two Kokoro files>      (in Python with kokoro-onnx)
       python tools/crowdnoise/shout.py takes [shard/of]     (in the recorder's Python: see tools/commentary/generate.py)
About 35 minutes on four cores (two shards at once).
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SHOUTS = os.path.join(HERE, '.cache/shouts')
MEN = 'am_michael am_puck am_fenrir am_eric am_liam am_echo bm_daniel bm_lewis am_adam im_nicola em_alex am_onyx'.split()
# Big men: the stock voice is played back a little slow, which makes the whole man bigger, before he is copied.
BIG = 'am_santa bm_fable bm_george hm_omega hm_psi pm_alex pm_santa em_santa jm_kumo zm_yunjian zm_yunxi zm_yunyang'.split()
SLOW = 0.92
PASSAGE = "Come on, let's go! That is what I am talking about! Oh, what a play! Get up, everybody, get up! We are going to win this game tonight!"
TEXTS = {
    'defense': 'Dee! Fence! Dee! Fence! Dee! Fence!',
    'mvp': 'M, V, P! M, V, P! M, V, P!',
    # (Spaced out like this, they hold the words, the way it is chanted.)
    'air': 'Air... ball... air... ball... air... ball...',
    'g1': "Let's go, Krakens! Let's go, Vipers! Let's go, Stags!",
    'g2': "Let's go, Voltage! Let's go, Frost! Let's go, Monarchs!",
    'g3': "Let's go, Scorpions! Let's go, Forge! Let's go, Gators!",
    'g4': "Let's go, Phoenix! Let's go, Surf! Let's go, Admirals!",
}
# How far they are pushed (emotion, guidance): at 1.0 they say it; at 1.5 they shout it.
PUSH = (1.5, 0.3)


def refs(kokoro_dir):
    import soundfile as sf
    from kokoro_onnx import Kokoro
    k = Kokoro(os.path.join(kokoro_dir, 'kokoro-v1.0.onnx'), os.path.join(kokoro_dir, 'voices-v1.0.bin'))
    for v in MEN + BIG:
        a, sr = k.create(PASSAGE, voice=v, speed=1.2 if v in BIG else 1.08)
        sf.write(f'{SHOUTS}/ref-{v}.wav', a, int(sr * SLOW) if v in BIG else sr)


def takes(shard, of):
    import numpy as np
    import soundfile as sf
    import torch
    torch.set_num_threads(max(1, (os.cpu_count() or 4) // of))
    from chatterbox.tts import ChatterboxTTS
    sys.path.insert(0, os.path.join(HERE, '../commentary'))
    from align import Aligner
    model, al = ChatterboxTTS.from_pretrained(device='cpu'), Aligner()
    for v in (BIG + MEN)[shard::of]:
        ready = False
        for name, text in TEXTS.items():
            out = f'{SHOUTS}/{name}-{v}'
            if os.path.exists(out + '.json'):
                continue
            if not ready:
                model.prepare_conditionals(f'{SHOUTS}/ref-{v}.wav', exaggeration=0.5)
                ready = True
            torch.manual_seed(int(hashlib.sha1(f'{name}-{v}'.encode()).hexdigest()[:8], 16))
            a = model.generate(text, exaggeration=PUSH[0], cfg_weight=PUSH[1], temperature=0.8).squeeze(0).numpy().astype(np.float32)
            spans = al.align(a, 24000, text) or []
            sf.write(out + '.wav', a, 24000)
            json.dump([[w, round(float(s), 3), round(float(e), 3), round(float(c), 3)] for w, s, e, c in spans], open(out + '.json', 'w'))
            print(out, f'{len(a) / 24000:.1f} s', flush=True)


if __name__ == '__main__':
    os.makedirs(SHOUTS, exist_ok=True)
    if sys.argv[1] == 'refs':
        refs(sys.argv[2])
    else:
        i, n = (int(x) for x in (sys.argv[2] if len(sys.argv) > 2 else '0/1').split('/'))
        takes(i, n)
