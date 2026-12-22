"""Adds a song to the menu radio: python3 tools/music/add.py <song file> "<title>" "<artist>"

Every song is brought to the same loudness, as it is heard rather than as a meter peaks: its
integrated loudness (EBU R128, the measure broadcasters and streaming services level by) is moved to
LUFS below. Before that, a long quiet stretch (an intro, a breakdown) is lifted part of the way,
slowly and by LIFT at most, so that a song opening on one doesn't have anybody reaching for the volume;
the loud parts are never touched, let alone squashed. Dead air at either end is trimmed. The result goes to public/music, with its entry in index.json
(adding a title again replaces it). Needs ffmpeg and numpy.
"""
import json, os, re, subprocess, sys, tempfile

import numpy as np

LUFS = -16.0
QUIET = 3.0  # LU under the song's own level before a stretch counts as quiet
LIFT = 7.0  # dB
PEAK = -0.5  # dBTP: nothing may be turned up past this
OUT = os.path.join(os.path.dirname(__file__), '../../public/music')


def ffmpeg(*args):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-y', *args], capture_output=True, text=True)
    if r.returncode:
        sys.exit(r.stderr[-1500:])
    return r.stderr


def measure(path, trim=''):
    log = ffmpeg('-i', path, '-map', '0:a:0', '-af', trim + 'ebur128=peak=true', '-f', 'null', '-')
    return float(re.findall(r'I:\s+(-?[\d.]+) LUFS', log)[-1]), float(re.findall(r'Peak:\s+(-?[\d.]+) dBFS', log)[-1])


def even(path, trim, out):
    """Writes the trimmed song to `out` (wav) with its long quiet stretches lifted."""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-map', '0:a:0', '-af', trim.rstrip(','), '-ac', '2', '-ar', '44100', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).reshape(-1, 2)
    log = ffmpeg('-v', 'info', '-f', 'f32le', '-ac', '2', '-ar', '44100', '-i', raw_file(raw), '-af', 'ebur128', '-f', 'null', '-')
    level = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', log)[-1])
    s = np.array([max(-70.0, float(v)) for v in re.findall(r' S:\s*(-?[\d.]+|-inf)', log)])
    # Each reading (ten a second) covers the three seconds before it: centre it, and hold the first and last.
    s = np.concatenate([s[30:], np.full(15, s[-1])])
    s = np.concatenate([np.full(15, s[0]), s])
    lift = np.clip((level - QUIET - s) * 0.85, 0, LIFT)
    # Down before the loud part arrives, and never quicker than a hand on a fader.
    pad = np.pad(lift, 20, mode='edge')
    low = np.array([pad[i:i + 41].min() for i in range(len(lift))])
    win = np.hanning(33)[1:-1]
    smooth = np.convolve(np.pad(low, 15, mode='edge'), win / win.sum(), 'valid')
    at = np.arange(len(smooth)) * 0.1
    db = np.interp(np.arange(len(x)) / 44100, at, smooth).astype(np.float32)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', '44100', '-i', '-', '-c:a', 'pcm_f32le', out], input=(x * (10 ** (db / 20))[:, None]).astype(np.float32).tobytes(), check=True)
    return float(smooth.max())


def raw_file(raw):
    f = os.path.join(tempfile.gettempdir(), f'bil-song-{os.getpid()}.f32')
    with open(f, 'wb') as h:
        h.write(raw)
    return f


def main(src, title, artist):
    os.makedirs(OUT, exist_ok=True)
    name = re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-') + '.mp3'
    out = os.path.join(OUT, name)
    edge = 'silenceremove=start_periods=1:start_threshold=-55dB'
    trim = f'{edge},areverse,{edge}:start_silence=0.3,areverse,'
    was, _ = measure(src)
    wav = os.path.join(tempfile.gettempdir(), f'bil-song-{os.getpid()}.wav')
    lifted = even(src, trim, wav)
    lufs, peak = measure(wav)
    gain = min(LUFS - lufs, PEAK - peak)
    # Encoding can shift the loudness a hair, so the finished file is measured and corrected once.
    for _ in range(2):
        ffmpeg('-i', wav, '-af', f'volume={gain:.2f}dB', '-ar', '44100', '-b:a', '160k', '-map_metadata', '-1', '-metadata', f'title={title}', '-metadata', f'artist={artist}', out)
        now, top = measure(out)
        if abs(now - LUFS) <= 0.1:
            break
        gain += LUFS - now
    if abs(now - LUFS) > 0.3 or top > 0:
        print(f'WARNING {title}: {now} LUFS, peak {top}: too little headroom to level it cleanly', file=sys.stderr)
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], capture_output=True, text=True).stdout)
    index = os.path.join(OUT, 'index.json')
    songs = json.load(open(index))['songs'] if os.path.exists(index) else []
    songs = [s for s in songs if s['file'] != name] + [{'file': name, 'title': title, 'artist': artist, 'seconds': round(dur, 1), 'lufs': now, 'peak': top}]
    songs.sort(key=lambda s: s['file'])
    with open(index, 'w') as f:
        json.dump({'lufs': LUFS, 'songs': songs}, f, indent=1, ensure_ascii=False)
        f.write('\n')
    for f in (wav, raw_file(b'')):
        os.remove(f)
    print(f'{title} · {artist}: {was:.1f} -> {now:.1f} LUFS, peak {top:.1f} dBTP, quiet parts lifted up to {lifted:.1f} dB, {dur:.0f} s, {os.path.getsize(out) // 1024} KB')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
