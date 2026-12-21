#!/usr/bin/env python3
"""Records the broadcast booth: every clip export.ts lists, in the two commentators' voices.

The voice model is Chatterbox (Resemble AI, MIT licence), run locally on the CPU. It takes an
emotion setting per line, which is what lets Walt rise with a big play and Juice holler. Each
commentator's voice comes from a short reference recording in tools/commentary/voices; both
references are synthetic voices (blends of Kokoro's stock voices, slowed; Juice's roughened,
Walt's read again by this voice model so it carries a natural delivery: see voices/make.py and
voices/second.py), not recordings of a person. Changing a reference re-records that voice.

Walt's calls are put together from pieces (a name, the rest of the sentence, a number). Each
piece is recorded in the context it is heard in (a head or a tail read with it and cut off: see
export.ts), and has to sit in a pitch band for its delivery (PITCH_BAND), so the pieces of one
call sound like one man in one breath.

Every clip is checked: it is transcribed back with a speech recogniser (Whisper base, through
sherpa-onnx) and re-recorded with another seed if the words or the length are off; the best take
is kept. Takes are cached by text and settings, so only new or changed lines are recorded.

Output, in public/commentary/:
  <group>.<hash>.mp3  each clip is a complete MP3 file, packed back to back (a clip can be cut out
                      by its byte range and decoded on its own)
  index.json          clip key -> [group, byte offset, byte length, seconds]

Usage (from the repo root; `npm run commentary` does all of it):
  node --experimental-strip-types tools/commentary/export.ts > tools/commentary/.cache/clips.json
  python tools/commentary/generate.py tools/commentary/.cache/clips.json [--shard i/n] [--limit k] [--no-pack]
  python tools/commentary/generate.py tools/commentary/.cache/clips.json --pack-only
Needs Python 3.11 with: pip install chatterbox-tts "setuptools<81" sherpa-onnx soundfile praat-parselmouth; ffmpeg on
the PATH (set COMMENTARY_PYTHON to that interpreter for `npm run commentary`). Models are fetched once (Chatterbox from Hugging Face, set HF_HUB_DISABLE_XET=1 behind a
strict proxy; the recogniser from the sherpa-onnx GitHub release). A full recording takes a few
hours on four CPU cores; run two shards side by side (--shard 0/2 and 1/2) to use them well. The
process grows by a few GB an hour, so record in short runs: tools/commentary/record.sh does that
(it reruns `--limit 120` until nothing is left, for each shard, then packs).
"""
import difflib, hashlib, json, os, re, subprocess, sys, tarfile, time, urllib.request
import numpy as np
import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HERE = os.path.join(ROOT, 'tools', 'commentary')
CACHE = os.path.join(HERE, '.cache')
TAKES = os.path.join(CACHE, 'takes')
OUT = os.path.join(ROOT, 'public', 'commentary')
ASR_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-base.en.tar.bz2'
ASR_DIR = os.path.join(CACHE, 'sherpa-onnx-whisper-base.en')

VERSION = 'v2'  # bump to re-record everything
SR = 24000
KBPS = 48
# (emotion exaggeration, guidance weight) by speaker and delivery level. More exaggeration with less
# guidance is louder, higher and faster.
DELIVERY = {
    # Walt: into it as soon as the ball is live. Pushed this far the model sometimes sends the
    # voice up out of its low register, so those takes are thrown out (PITCH_CEILING).
    # (His small talk is read with some life in it too: read flat, it is the flattest thing in the
    # booth, and sounds like a machine.)
    'pbp': {'calm': (0.72, 0.42), 'up': (1.1, 0.33), 'big': (1.25, 0.3), 'max': (1.35, 0.3)},
    # Juice: hollering, and at the top of it close to losing control of his voice.
    'hype': {'calm': (0.7, 0.45), 'up': (1.1, 0.35), 'big': (1.5, 0.28), 'max': (1.8, 0.24)},
}
# A word or two pushed that hard comes out strained and high, so Walt's names, numbers, lead-ins
# and shortest calls get a livelier reading than the small talk, no more.
SHORT_DELIVERY = {'pbp': {'up': (0.85, 0.4), 'big': (0.95, 0.37), 'max': (1.0, 0.35)}}
# Walt stays the deep voice however worked up he gets, and Juice hollers like a grown man: a take
# whose pitch (median, Hz) is above this has gone up into a shriek or a squeak, and is recorded
# again (the later tries with less pushed into it).
PITCH_CEILING = {'pbp': {'up': 200, 'big': 220, 'max': 250}, 'hype': {'up': 260, 'big': 300, 'max': 340}}
# Walt's lines are put together from pieces (a name, the rest of the sentence, a number), each from
# its own recording. Left alone, one piece comes out at 100 Hz and the next at 180: joined, his
# voice jumps half an octave mid-sentence, which is what makes a stitched call sound like a machine.
# So every piece of his has to sit in a band (median pitch, Hz) for its delivery; a take outside it
# is recorded again. The pieces are also recorded in the context they are heard in (see `head` and
# `tail` in export.ts), so a continuation starts where a sentence carries on, not where one starts.
PITCH_BAND = {'pbp': {'calm': (92, 136), 'up': (100, 150), 'big': (112, 172), 'max': (122, 195)}}


def band_for(c):
    """The pitch band (Hz) the take of a piece of a stitched call has to sit in, or None. A piece that ends a sentence after
    its lead-in ("to Okafor.") or carries one on after a name sits lower than one that opens it: a
    voice comes down through a sentence."""
    b = PITCH_BAND.get(c['speaker'], {}).get(c['level'])
    head = c.get('head') or ''
    # (Only pieces that are joined to others: a whole sentence said on its own is free to move, up
    # to the ceiling.)
    if not b or not (head or kind(c) != 'long' and kind(c) != 'short'):
        return None
    k = (0.84, 0.88) if head and not head.endswith(',') else (0.92, 0.95) if head else (1, 1)
    return (b[0] * k[0], b[1] * k[1])
EASED = {'pbp': [(1.0, 0.35), (0.85, 0.4)], 'hype': [(1.5, 0.28), (1.25, 0.32)]}


def delivery(c):
    """(emotion, guidance) for a clip."""
    short = SHORT_DELIVERY.get(c['speaker'], {})
    if kind(c) != 'long' and c['level'] in short:
        return short[c['level']]
    return DELIVERY[c['speaker']][c['level']]
# How freely the model samples: Juice a little wilder, so no two hollers come out alike.
TEMPERATURE = {'pbp': 0.8, 'hype': 0.9}
VOICE = {'pbp': 'walt.flac', 'hype': 'juice.flac'}
# Loudness (dB RMS of the voiced part): big calls sit above the chatter.
LOUD = {'pbp': {'calm': -19.0, 'up': -17.5, 'big': -16.0, 'max': -15.0}, 'hype': {'calm': -18.0, 'up': -17.0, 'big': -15.0, 'max': -14.0}}


_voice_id = {}


def voice_id(s):
    """Which reference a take was made from: a new reference means new takes."""
    if s not in _voice_id:
        _voice_id[s] = hashlib.sha1(open(os.path.join(HERE, 'voices', VOICE[s]), 'rb').read()).hexdigest()[:8]
    return _voice_id[s]


def take_path(c):
    h = hashlib.sha1(json.dumps([VERSION, voice_id(c['speaker']), c['speaker'], c['level'], c['text'], delivery(c)] + ([c['tail']] if c.get('tail') else []) + (['head', c['head']] if c.get('head') else [])).encode()).hexdigest()[:16]
    return os.path.join(TAKES, h)


def trim(a, floor=0.015, pad=0.035, tail=0.008):
    """Cut leading/trailing silence (keep a few ms so consonants are not clipped)."""
    env = np.convolve(np.abs(a), np.ones(240) / 240, mode='same')
    idx = np.where(env > floor * max(1e-6, env.max()))[0]
    if len(idx) == 0:
        return a
    p = int(pad * SR)
    a = a[max(0, idx[0] - p): min(len(a), idx[-1] + p)].copy()
    n = min(len(a) // 2, int(0.008 * SR))
    if n > 0:
        a[:n] *= np.linspace(0, 1, n)
    n = min(len(a) // 2, int(tail * SR))
    if n > 0:
        a[-n:] *= np.linspace(1, 0, n)
    return a


def pitch(a):
    """Median pitch of a clip in Hz (0 if none is found)."""
    a = a.astype(np.float32)
    try:
        import parselmouth
        f = parselmouth.Sound(a.astype(np.float64), SR).to_pitch(time_step=0.01, pitch_floor=55, pitch_ceiling=500).selected_array['frequency']
        f = f[f > 0]
        if len(f) >= 5:
            return float(np.median(f))
    except ImportError:
        pass
    import librosa
    f0 = librosa.pyin(a, fmin=60, fmax=500, sr=SR)[0]
    v = f0[~np.isnan(f0)]
    if len(v) >= 5 and len(v) >= 0.3 * len(f0):
        return float(np.median(v))
    # A rough, shouted voice loses the tracker: fall back on the strongest period in each loud frame.
    n, hop, lo, hi = 1536, 384, SR // 600, SR // 60
    frames = [a[i:i + n] for i in range(0, len(a) - n, hop)]
    if not frames:
        return 0.0
    rms = np.array([np.sqrt(np.mean(x ** 2)) for x in frames])
    out = []
    for x, r in zip(frames, rms):
        if r < 0.3 * rms.max():
            continue
        x = (x - x.mean()) * np.hanning(n)
        ac = np.correlate(x, x, 'full')[n - 1:]
        j = lo + int(np.argmax(ac[lo:hi]))
        if ac[j] > 0.5 * (ac[0] + 1e-9):
            out.append(SR / j)
    return float(np.median(out)) if out else 0.0


def level(a, target_db):
    voiced = a[np.abs(a) > 0.05 * np.abs(a).max()]
    rms = np.sqrt(np.mean(voiced ** 2)) if len(voiced) else 1e-3
    a = a * (10 ** (target_db / 20) / max(rms, 1e-4))
    return np.tanh(a * 1.1) / np.tanh(1.1)


def words(t):
    t = t.lower().replace('-', ' ')
    return re.sub(r"[^a-z0-9' ]", ' ', t).split()


ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = ' ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')


def number(w):
    """Digits as the recogniser writes them -> words ("22" -> "twenty two", "1987" -> "nineteen eighty seven")."""
    if w == "5'9":
        return 'five foot nine'
    if not w.isdigit():
        return w
    n = int(w)
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + (' ' + ONES[n % 10] if n % 10 else '')
    if 1000 <= n < 10000:
        return number(str(n // 100)) + ' ' + (number(str(n % 100)) if n % 100 else 'hundred')
    return w


def similarity(ref, hyp):
    """0..1: how much of what should be said was heard (character level, so near-homophones score well)."""
    r = ' '.join(words(ref))
    h = ' '.join(number(w) for w in words(hyp))
    if not r:
        return 1.0
    return difflib.SequenceMatcher(None, r, h).ratio()


class Recogniser:
    def __init__(self, threads):
        import sherpa_onnx
        if not os.path.isdir(ASR_DIR):
            print('downloading the recogniser', file=sys.stderr)
            tmp = os.path.join(CACHE, 'asr.tar.bz2')
            urllib.request.urlretrieve(ASR_URL, tmp)
            with tarfile.open(tmp) as t:
                t.extractall(CACHE)
            os.remove(tmp)
        d = ASR_DIR + '/'
        self.rec = sherpa_onnx.OfflineRecognizer.from_whisper(encoder=d + 'base.en-encoder.int8.onnx', decoder=d + 'base.en-decoder.int8.onnx', tokens=d + 'base.en-tokens.txt', num_threads=threads)

    def hear(self, a):
        import librosa
        y = librosa.resample(a.astype(np.float32), orig_sr=SR, target_sr=16000)
        s = self.rec.create_stream()
        s.accept_waveform(16000, y)
        self.rec.decode_stream(s)
        return s.result.text.strip()


CARRIER = {
    'pbp': {'calm': 'He puts the shot up.', 'up': 'He lets it fly from the wing!', 'big': 'He goes up with it, look out!', 'max': 'He goes up with it, look out!'},
    'hype': {'calm': 'Oh my goodness, look at that!', 'up': 'Oh my goodness, look at that!', 'big': 'Oh my goodness, look at that!', 'max': 'Oh my goodness, look at that!'},
}
NAME_CARRIER = {'calm': 'Here they are.', 'up': 'Here they are.', 'big': 'Look at this!', 'max': 'Look at this!'}
# Names said other ways: mid-sentence ("Okafor," as one of a list, which keeps the voice up), at
# the end of a pass ("To Okafor.") and as who did it ("By Okafor.").
FORM_CARRIER = {'namec': 'Here they come.', 'namet': 'He swings it around.', 'nameb': 'Here it is.'}


def kind(c):
    k = c['key'].split('|')[1]
    if k == 'name':
        v = c['key'].rsplit('|', 1)[1]
        return 'name' + (v if v in 'ctb' else '')
    if k == 'lead':
        return 'lead'
    if k in ('by', 'pts'):
        return 'num'
    return 'short' if len(c['text']) < 16 or len(words(c['text'])) < 3 else 'long'


def batches(todo, rnd):
    """Clips recorded together (same voice and delivery), a few per generation: the model does far
    better with some run-up than on two words alone, and the fixed cost per generation is shared."""
    import random
    rng = random.Random(rnd)
    groups = {}
    for c in todo:
        groups.setdefault((c['speaker'], c['level'], kind(c), bool(c.get('head')), bool(c.get('tail'))), []).append(c)
    out = []
    for (s, lv, k, _h, _t), items in sorted(groups.items()):
        rng.shuffle(items)
        if rnd >= 2:  # last resort: one at a time
            size, budget = 1, 999
        else:
            size, budget = {'name': 5, 'namec': 5, 'namet': 5, 'nameb': 5, 'num': 5, 'lead': 3, 'short': 4, 'long': 3}[k], 130
        cur = []
        for c in items:
            if cur and (len(cur) >= size or sum(len(x['text']) for x in cur) + len(c['text']) > budget):
                out.append((s, lv, k, cur))
                cur = []
            cur.append(c)
            # (A piece read with its context is a whole sentence: fewer of those fit one generation.)
            if (c.get('head') or (c.get('tail') and k.startswith('name'))) and len(cur) >= 3 and rnd < 2:
                out.append((s, lv, k, cur))
                cur = []
        if cur:
            out.append((s, lv, k, cur))
    return out


def record(spec, shard, limit):
    """Records this shard's missing clips (at most `limit` of them: the process grows by a few GB an
    hour, so long recordings are done as a series of short runs). Returns how many are still to do."""
    import torch
    threads = max(1, (os.cpu_count() or 4) // shard[1])
    torch.set_num_threads(threads)
    from chatterbox.tts import ChatterboxTTS
    sys.path.insert(0, HERE)
    from align import Aligner
    os.makedirs(TAKES, exist_ok=True)
    own = lambda c: int(hashlib.sha1(c['key'].encode()).hexdigest()[:8], 16) % shard[1] == shard[0]
    todo = [c for c in spec if own(c) and not os.path.exists(take_path(c) + '.wav')]
    rest = max(0, len(todo) - limit)
    print(f'[{shard[0]}] {len(todo)} clips to record' + (f', {limit} of them in this run' if rest else ''), file=sys.stderr)
    if not todo:
        return 0
    # Whole groups at a time, so a short run still fills its generations.
    todo.sort(key=lambda c: (c['speaker'], c['level'], kind(c)))
    todo = todo[:limit]
    model = ChatterboxTTS.from_pretrained(device='cpu')
    ears = Recogniser(threads)
    al = Aligner()
    conds = {}
    for s, f in VOICE.items():
        model.prepare_conditionals(os.path.join(HERE, 'voices', f), exaggeration=0.5)
        conds[s] = model.conds
    best = {}  # key -> (score, ok, audio, info)
    t0 = time.time()
    for rnd in range(4):
        left = [c for c in todo if not best.get(c['key'], (0, False))[1]]
        if not left:
            break
        bs = batches(left, rnd)
        print(f'[{shard[0]}] round {rnd}: {sum(len(b[3]) for b in bs)} clips in {len(bs)} generations', file=sys.stderr, flush=True)
        for bi, (s, lv, k, items) in enumerate(bs):
            ex, cfg = delivery(items[0])
            if rnd >= 2 and s in EASED and lv != 'calm':
                ex, cfg = min((ex, cfg), EASED[s][rnd - 2])
            if s in EASED and os.environ.get('TAKE_EX'):
                # For re-taking the few lines that will not come out low: TAKE_EX=0.6 TAKE_SALT=again
                ex, cfg = min(ex, float(os.environ['TAKE_EX'])), max(cfg, 0.4)
            model.conds = conds[s]
            name = k.startswith('name')
            # (A piece with its own context needs no run-up: the context is the run-up.)
            ctx = bool(items[0].get('head')) or (name and bool(items[0].get('tail')))
            carrier = '' if ctx else NAME_CARRIER[lv] if k == 'name' else FORM_CARRIER[k] if name else NAME_CARRIER['calm'] if k == 'num' else CARRIER[s][lv] if k in ('short', 'lead') else ''
            # A held "for three..." reads best as a trailing comma; the last one keeps a full stop.
            # A lead-in is read with something to run into ("Swings it to Jackson."), which is cut off.
            # A piece with a head is read after it, as the rest of that sentence ("Jackson, brings it up.").
            low = lambda t: t[0].lower() + t[1:]
            said = [(c['head'] + ' ' + low(re.sub(r'\.\.\.$', ',', c['text'])) if c.get('head') else re.sub(r'\.\.\.$', ',', c['text'])) + (' ' + c['tail'] if c.get('tail') else '') for c in items]
            # Mid-sentence names read as a list (Juice's) have to end on something else.
            trail = 'and the others.' if k == 'namec' and not ctx else ''
            if not trail:
                said[-1] = re.sub(r',$', '.', said[-1])
            text = ' '.join(([carrier] if carrier else []) + said + ([trail] if trail else []))
            torch.manual_seed(int(hashlib.sha1(f"{items[0]['key']}|{rnd}|{os.environ.get('TAKE_SALT', '')}".encode()).hexdigest()[:8], 16))
            wav = model.generate(text, exaggeration=ex, cfg_weight=cfg, temperature=TEMPERATURE[s] if rnd < 2 else 0.7)
            a = wav.squeeze(0).numpy().astype(np.float32)
            spans = al.align(a, SR, text)
            if spans:
                pos = len(al.norm(carrier)) if carrier else 0
                for c, st in zip(items, said):
                    total = len(al.norm(st))
                    n = len(al.norm(c['text']))
                    head = c.get('head') or ''
                    at = pos + len(al.norm(head))
                    ws = spans[at:at + n]
                    prev_end = spans[at - 1][2] if at > 0 else 0.0
                    last = at + n >= len(spans)
                    nxt = len(a) / SR if last else spans[at + n][1]
                    pos += total
                    if not ws:
                        continue
                    lead = bool(c.get('tail'))
                    gap0, gap1 = ws[0][1] - prev_end, nxt - ws[-1][2]
                    # (After a head that runs straight into it ("Swings it to Okafor.") the cut is at the word.)
                    run_in = bool(head) and not head.endswith(',')
                    s0 = 0.0 if prev_end == 0 else max(prev_end + gap0 * 0.5, ws[0][1] - (0.04 if run_in else 0.15))
                    if lead:
                        # Cut right after its last word: the name follows at once.
                        s1 = ws[-1][2] + min(0.05, max(0.0, gap1 * 0.5))
                    else:
                        s1 = len(a) / SR if last else min(ws[-1][2] + gap1 * 0.6, ws[-1][2] + 0.35)
                    seg = trim(a[int(s0 * SR):int(s1 * SR)], tail=0.02 if lead else 0.008)
                    dur = len(seg) / SR
                    nchar = len(c['text'])
                    lo, hi = 0.035 * nchar + (0.05 if lead else 0.12), (0.1 * nchar + 0.55 if name else 0.13 * nchar + 0.9)
                    # A pause on both sides, so the cut is in silence (commas in a list are short ones).
                    need1 = 0.0 if lead else 0.05 if k == 'namec' else 0.1
                    need0 = 0.0 if run_in else 0.05 if head else 0.1
                    gap_ok = (prev_end == 0 or gap0 >= need0) and (last or gap1 >= need1)
                    # A clip that is already loud in its first or last few ms was cut inside a sound.
                    e = int(0.012 * SR)
                    rms = lambda x: float(np.sqrt(np.mean(x ** 2)))
                    gap_ok = gap_ok and len(seg) > 2 * e and max(rms(seg[:e]) * (0.6 if run_in else 1), 0.0 if lead else rms(seg[-e:])) <= 0.12 * float(np.abs(seg).max() + 1e-9)
                    ali = float(np.mean([w[3] for w in ws]))
                    heard = ears.hear(seg) if not name else ''
                    sim = similarity(c['expect'], heard) if c['expect'] else ali
                    if k == 'long':
                        score, ok = sim, sim >= 0.8
                    elif name:
                        score, ok = ali, ali >= 0.4
                    else:
                        score, ok = 0.5 * ali + 0.5 * sim, ali >= 0.45 and (sim >= 0.6 or ali >= 0.75)
                    ok = ok and gap_ok and lo <= dur <= hi
                    score -= 0 if (gap_ok and lo <= dur <= hi) else 0.5
                    ceiling = PITCH_CEILING.get(s, {}).get(lv)
                    band = band_for(c)
                    f0 = pitch(seg) if ceiling or band else 0.0
                    if ceiling and f0 > ceiling:
                        # Too high: try again, and if every take is, the one least over is kept.
                        ok = False
                        score -= min(0.45, 0.1 + (f0 / ceiling - 1))
                    elif band and f0 > 0 and not band[0] <= f0 <= band[1]:
                        # Out of his band for this delivery: likewise, and the nearest to it is kept.
                        ok = False
                        score -= min(0.4, 0.08 + abs(np.log2(f0 / (band[0] if f0 < band[0] else band[1]))))
                    if c['key'] not in best or score > best[c['key']][0]:
                        best[c['key']] = (score, ok, seg, {'key': c['key'], 'text': c['text'], 'heard': heard, 'sim': round(sim, 2), 'align': round(ali, 2), 'dur': round(dur, 2), 'f0': round(f0), 'round': rnd, 'ok': bool(ok)})
            # Save what is settled (good takes now, the best doubtful ones after the last round).
            for c in items:
                b = best.get(c['key'])
                if b and (b[1] or rnd == 3):
                    p = take_path(c)
                    sf.write(p + '.tmp.wav', level(b[2], LOUD[c['speaker']][c['level']]), SR)
                    os.replace(p + '.tmp.wav', p + '.wav')
                    json.dump(b[3], open(p + '.json', 'w'))
            if (bi + 1) % 5 == 0:
                el = time.time() - t0
                print(f'[{shard[0]}] round {rnd}: {bi + 1}/{len(bs)} generations, {el / 60:.0f} min', file=sys.stderr, flush=True)
    # Anything that never produced a take at all (alignment failed every time).
    missing = [c['key'] for c in todo if not os.path.exists(take_path(c) + '.wav')]
    if missing:
        print(f'[{shard[0]}] no take for: {missing}', file=sys.stderr)
        return -1
    return rest


def pack(spec):
    os.makedirs(OUT, exist_ok=True)
    packs, report = {}, []
    for c in spec:
        p = take_path(c)
        if not os.path.exists(p + '.wav'):
            raise SystemExit(f"not recorded yet: {c['key']}")
        if not os.path.exists(p + '.mp3'):
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', p + '.wav', '-ac', '1', '-ar', str(SR), '-b:a', f'{KBPS}k', '-id3v2_version', '0', p + '.mp3'], check=True)
        info = json.load(open(p + '.json'))
        if not info['ok']:
            report.append(info)
        packs.setdefault(c['group'], []).append((c['key'], open(p + '.mp3', 'rb').read(), info['dur']))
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
    json.dump(report, open(os.path.join(CACHE, 'doubtful.json'), 'w'), indent=1)
    print(f'{len(report)} doubtful takes listed in tools/commentary/.cache/doubtful.json', file=sys.stderr)


def main():
    args = sys.argv[1:]
    spec = json.load(open(args[0]))
    shard = (0, 1)
    if '--shard' in args:
        i, n = args[args.index('--shard') + 1].split('/')
        shard = (int(i), int(n))
    limit = int(args[args.index('--limit') + 1]) if '--limit' in args else 10 ** 9
    if '--pack-only' not in args:
        rest = record(spec, shard, limit)
        if rest:
            # 3: more to record (run again); 1: some clips could not be recorded at all.
            sys.exit(3 if rest > 0 else 1)
    if '--no-pack' not in args:
        pack(spec)


if __name__ == '__main__':
    main()
