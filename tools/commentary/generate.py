#!/usr/bin/env python3
"""Records the broadcast booth: every clip export.ts lists, in the two commentators' voices.

Text to speech is Kokoro (open weights, Apache-2.0) run locally through kokoro-onnx; no service is
called. Each voice is a blend of Kokoro's stock voices (no real person's voice is cloned).

Output, in public/commentary/:
  <group>.<hash>.mp3  each clip is a complete MP3 file, packed back to back (a clip can be cut out
                      by its byte range and decoded on its own)
  index.json          clip key -> [group, byte offset, byte length, seconds]

Usage (from the repo root; `npm run commentary` does both steps):
  node --experimental-strip-types tools/commentary/export.ts > tools/commentary/.cache/clips.json
  python3 tools/commentary/generate.py tools/commentary/.cache/clips.json
Needs: pip install kokoro-onnx soundfile numpy; ffmpeg on the PATH. The model (~330 MB) is fetched
once from the kokoro-onnx GitHub release into tools/commentary/.cache.
"""
import hashlib, json, os, subprocess, sys, tempfile, urllib.request
import numpy as np
import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CACHE = os.path.join(ROOT, 'tools', 'commentary', '.cache')
OUT = os.path.join(ROOT, 'public', 'commentary')
REL = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/'
MODEL, VOICES = 'kokoro-v1.0.onnx', 'voices-v1.0.bin'

# The two voices. Walt: a deep, measured baritone. Juice: brighter, higher and quicker.
VOICE = {
    'pbp': {'blend': [('am_michael', 0.75), ('am_onyx', 0.25)], 'speed': 1.02, 'loud': -17.0},
    'hype': {'blend': [('am_liam', 0.5), ('am_eric', 0.5)], 'speed': 1.12, 'loud': -15.0},
}
VERSION = 'v1'  # bump to re-record everything
SR = 24000
KBPS = 40


def fetch(name):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        print('downloading', name, file=sys.stderr)
        urllib.request.urlretrieve(REL + name, path + '.part')
        os.replace(path + '.part', path)
    return path


def trim(a, floor=0.012, pad=0.03):
    """Cut leading/trailing silence (keep a few ms so consonants are not clipped)."""
    env = np.convolve(np.abs(a), np.ones(240) / 240, mode='same')
    idx = np.where(env > floor * max(1e-6, env.max()))[0]
    if len(idx) == 0:
        return a
    p = int(pad * SR)
    return a[max(0, idx[0] - p): min(len(a), idx[-1] + p)]


def level(a, target_db):
    """Loudness by RMS of the voiced part, then a soft limit on peaks."""
    voiced = a[np.abs(a) > 0.02 * np.abs(a).max()]
    rms = np.sqrt(np.mean(voiced ** 2)) if len(voiced) else 1e-3
    a = a * (10 ** (target_db / 20) / max(rms, 1e-4))
    return np.tanh(a * 1.2) / np.tanh(1.2)


def main():
    spec = json.load(open(sys.argv[1]))
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    from kokoro_onnx import Kokoro
    k = Kokoro(fetch(MODEL), fetch(VOICES))
    styles = {s: sum(w * k.get_voice_style(n) for n, w in v['blend']) for s, v in VOICE.items()}
    wav_dir = os.path.join(CACHE, 'wav')
    os.makedirs(wav_dir, exist_ok=True)

    packs = {}  # group -> list of (key, mp3 bytes, seconds)
    for i, c in enumerate(spec):
        v = VOICE[c['speaker']]
        h = hashlib.sha1(json.dumps([VERSION, v, c['speaker'], c['text']]).encode()).hexdigest()[:16]
        wav = os.path.join(wav_dir, h + '.wav')
        mp3 = os.path.join(wav_dir, h + '.mp3')
        if not os.path.exists(mp3):
            text = c['text']
            speed = v['speed'] * (1.06 if c['speaker'] == 'hype' and text.endswith('!') else 1.0)
            a, sr = k.create(text, voice=styles[c['speaker']], speed=speed, lang='en-us')
            assert sr == SR
            a = level(trim(a.astype(np.float32)), v['loud'])
            sf.write(wav, a, SR)
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-ac', '1', '-ar', str(SR), '-b:a', f'{KBPS}k',
                            '-id3v2_version', '0', mp3], check=True)
            if (i + 1) % 50 == 0:
                print(f'{i + 1}/{len(spec)}', file=sys.stderr)
        secs = sf.info(wav).duration
        packs.setdefault(c['group'], []).append((c['key'], open(mp3, 'rb').read(), secs))

    for f in os.listdir(OUT):
        if f.endswith('.mp3'):
            os.remove(os.path.join(OUT, f))
    index = {'version': VERSION, 'files': {}, 'clips': {}}
    for group, items in sorted(packs.items()):
        blob = b''.join(b for _, b, _ in items)
        name = f'{group}.{hashlib.sha1(blob).hexdigest()[:8]}.mp3'
        open(os.path.join(OUT, name), 'wb').write(blob)
        index['files'][group] = name
        off = 0
        for key, b, secs in items:
            index['clips'][key] = [group, off, len(b), round(secs, 3)]
            off += len(b)
        print(f'{name}: {len(items)} clips, {len(blob) / 1e6:.2f} MB', file=sys.stderr)
    json.dump(index, open(os.path.join(OUT, 'index.json'), 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main()
