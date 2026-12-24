"""Records the game's spoken lines with Kokoro, a free text-to-speech model that runs on your own computer.

  pip install kokoro-onnx "misaki[en]" scipy soundfile        (and ffmpeg)
  Model files, next to each other in a folder outside the repository:
    https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.onnx      (v1.1 or later: it tells where each sound falls)
    https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin

  python tools/voice/render.py MODEL_FOLDER               records the lines that have no recording yet, and drops the ones nobody speaks
  python tools/voice/render.py MODEL_FOLDER --redo pike   records all of Pike's lines again (or "all"), for example after a change to CAST

Writes sound/voice/<who>/<line>.mp3 and the list the game looks them up in, sound/voice/lines.js.
"""
import json, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.signal import butter, resample_poly, sosfilt

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'sound' / 'voice'
RATE = 24000
WORKERS = 4

# voice: one of Kokoro's voices. speed: 1 is normal. pitch: below 1 is a bigger, deeper person (the pace stays the same).
# pause: how long this person waits between sentences and clauses, 1 is normal (see PAUSE).
# grit: how hard the radio distorts, 0 to 1. The clan is several people, so its lines are shared out over a few voices.
CAST = {
    'rosie': dict(voice=['af_heart'], speed=1.03, pitch=1.0, pause=1, grit=0.15),
    'pike': dict(voice=['am_michael'], speed=1.05, pitch=0.97, pause=1, grit=0.2),
    'fuse': dict(voice=['am_puck'], speed=1.14, pitch=1.07, pause=0.75, grit=0.25),
    'sable': dict(voice=['bf_emma'], speed=0.92, pitch=0.94, pause=1.25, grit=0.2),
    'lynx': dict(voice=['bm_lewis'], speed=0.92, pitch=0.9, pause=1.35, grit=0.3),
    'commander': dict(voice=['am_fenrir'], speed=1.05, pitch=0.86, pause=0.9, grit=0.5),
    'clan': dict(voice=['am_fenrir', 'am_eric', 'am_echo'], speed=1.08, pitch=0.95, pause=0.8, grit=0.6),
    'dell': dict(voice=['am_onyx'], speed=0.98, pitch=0.93, pause=1.15, grit=0.2),
    'mayor': dict(voice=['bm_george'], speed=1.0, pitch=1.04, pause=1, grit=0.15),
}
# What the captions spell their own way, as it should be said
SAY = [(r'\bDawgz\b', 'Dogs'), (r'\bP-80\b', 'P eighty'), (r'^\.\.\. ', ''), (r'\bAgh\.', 'Argh!'), (r"in'(?!\w)", 'in'), (r'\bGet em\b', "Get 'em"), (r'!!', '!')]
# Where a speaker would take a breath but the caption has no comma
SAY += [(re.escape(a.replace(',', '')), a) for a in [
    'everybody, in front of', 'Go get it, before', 'a lot of light, for a hole', 'forty dollars, and about', 'these roads, when nobody', 'more of these, than you\'ve',
    'riders than you, before lunch', 'and a dime, for the pie', 'third person, with your', 'Come up here, and lose']]
# Seconds of silence after each mark. Kokoro alone leaves 0.0 to 0.2, which sounds like reading a list.
PAUSE = {',': 0.17, '.': 0.42, '?': 0.5, '!': 0.5, '…': 0.85}


def words(line):
    s = line['say']
    for a, b in SAY:
        s = re.sub(a, b, s)
    s = re.sub(r"\b[A-Z]{2,}(?:'[A-Z]+)?\b", lambda m: m[0].lower(), s)      # MY, DON'T, HERE: capitals would be spelled out
    return s if re.search(r'[.!?]$', s) else s + '.'


def cast_of(line):
    c = CAST[line['who']]
    return c, c['voice'][sum(map(ord, line['text'])) % len(c['voice'])]


_tts = None


def sentences(text):
    """[(sentence, the mark that sets the pause after it)]. Three dots belong to the sentence before them: "Good. ... Hello" is one long pause."""
    out = []
    for part in re.split(r'(?<=[.!?])\s+', text):
        if part == '...':
            out[-1][1] = '…'
        else:
            out.append([part, part[-1]])
    return out


def trimmed(a):
    """Only the speech, with its ends faded."""
    level = np.sqrt(np.convolve(a * a, np.ones(480) / 480, 'same'))
    on = np.nonzero(level > level.max() * 0.03)[0]
    a = a[max(0, on[0] - 480):on[-1] + 1200].copy()
    a[:240] *= np.linspace(0, 1, 240)
    a[-960:] *= np.linspace(1, 0, 960)
    return a


def with_breaths(a, timings, pause):
    """Opens up each comma to `pause` seconds, at the quietest point near it."""
    level = np.sqrt(np.convolve(a * a, np.ones(240) / 240, 'same'))
    quiet = level < level.max() * 0.04
    out, last = [], 0
    for t, after in zip(timings, timings[1:]):
        if t.phoneme != ',':
            continue
        lo, hi = int(t.start * RATE) - 960, int(after.end * RATE) + 720
        cut = lo + int(np.argmin(level[lo:hi]))
        missing = int(pause * RATE) - int(quiet[max(0, cut - 2400):cut + 2400].sum())
        if missing <= 0:
            continue
        before, a = a[last:cut].copy(), a.copy()
        before[-480:] *= np.linspace(1, 0, 480)
        a[cut:cut + 240] *= np.linspace(0, 1, 240)
        out += [before, np.zeros(missing)]
        last = cut
    return np.concatenate(out + [a[last:]])


def speak(models, line):
    """The bare voice. Each sentence is spoken on its own, so its last word comes to rest, and then joined with a pause that fits its mark."""
    global _tts
    if _tts is None:
        import onnxruntime as ort
        from kokoro_onnx import Kokoro
        from misaki import en, espeak
        o = ort.SessionOptions()
        o.intra_op_num_threads = 1
        k = Kokoro.from_session(ort.InferenceSession(str(Path(models) / 'kokoro-v1.0.onnx'), o, providers=['CPUExecutionProvider']), str(Path(models) / 'voices-v1.0.bin'))
        assert k.has_timings, 'this model file does not tell where each sound falls: use the one from model-files-v1.1'
        g = {b: en.G2P(trf=False, british=b, fallback=espeak.EspeakFallback(british=b)) for b in (False, True)}
        _tts = k, g
    k, g = _tts
    c, voice = cast_of(line)
    british = voice[0] == 'b'
    said = [(g[british](text)[0], mark) for text, mark in sentences(words(line))]
    out = []
    for i, (phonemes, mark) in enumerate(said):
        a, _, timings = k.create_timed(phonemes, voice=voice, speed=c['speed'] / c['pitch'], is_phonemes=True, trim=False, sentence_pause=0, clause_pause=0)
        # (radio() changes the pitch by playing slower or faster, and the pauses with it)
        out.append(trimmed(with_breaths(np.asarray(a, dtype=np.float64), timings, PAUSE[','] * c['pause'] * c['pitch'])))
        if i < len(said) - 1:
            out.append(np.zeros(int(PAUSE[mark] * c['pause'] * c['pitch'] * RATE)))
    return np.concatenate(out)


def radio(a, pitch, grit):
    """Trims the silence, sets the pitch and puts the voice through a CB radio, all at one loudness."""
    if pitch != 1:
        a = resample_poly(a, 100, round(100 * pitch))
    level = np.sqrt(np.convolve(a * a, np.ones(480) / 480, 'same'))
    on = np.nonzero(level > level.max() * 0.03)[0]
    a = a[max(0, on[0] - 480):on[-1] + 2400].copy()
    a[:240] *= np.linspace(0, 1, 240)
    a[-1200:] *= np.linspace(1, 0, 1200)
    a = sosfilt(butter(2, 190 + 160 * grit, 'highpass', fs=RATE, output='sos'), a)
    a = sosfilt(butter(2, 6500 - 2800 * grit, 'lowpass', fs=RATE, output='sos'), a)
    a = a + 0.5 * sosfilt(butter(1, [1500, 3400], 'bandpass', fs=RATE, output='sos'), a)      # presence: heard over engines
    env = sosfilt(butter(1, 12, 'lowpass', fs=RATE, output='sos'), np.abs(a))
    a = a / np.maximum(env, env.max() * 0.12) ** 0.5                                            # evens out loud and quiet words
    voiced = lambda x: np.sqrt(np.mean(x[np.abs(x) > np.abs(x).max() * 0.05] ** 2))
    drive = 0.6 + 1.6 * grit
    a = np.tanh(a / voiced(a) * drive) / drive
    a = np.tanh(a / voiced(a) * 0.2 * 1.2) / 1.2
    return np.concatenate([np.zeros(int(RATE * 0.07)), a])                                      # the click of the radio comes first


def slug(line):
    return re.sub(r'[^a-z0-9]+', '-', line['text'].lower().replace('*', 'any').replace("'", '')).strip('-')[:60].strip('-')


def record(job):
    models, line, file = job
    c, _ = cast_of(line)
    a = radio(speak(models, line), c['pitch'], c['grit'])
    file.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f64le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '56k', str(file)], input=a.tobytes(), check=True)
    return f"{line['who']}: {line['text']}"


def main():
    models, redo = sys.argv[1], sys.argv[3:] if sys.argv[2:3] == ['--redo'] else []
    lines = json.loads(subprocess.run(['node', str(ROOT / 'tools/voice/lines.js')], capture_output=True, check=True, text=True).stdout)
    names = {}
    for l in lines:
        name = f"{l['who']}/{slug(l)}"
        assert name not in names.values(), f'two lines would share the file {name}'
        names[l['who'] + '|' + l['text']] = name
    jobs = [(models, l, OUT / (names[l['who'] + '|' + l['text']] + '.mp3')) for l in lines]
    todo = [j for j in jobs if not j[2].exists() or 'all' in redo or j[1]['who'] in redo]
    with ProcessPoolExecutor(WORKERS) as pool:
        for i, done in enumerate(pool.map(record, todo), 1):
            print(f'{i}/{len(todo)}  {done}', flush=True)
    for f in OUT.glob('*/*.mp3'):
        if f not in {j[2] for j in jobs}:
            print('dropped', f.relative_to(OUT))
            f.unlink()
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'lines.js').write_text(
        "// The recorded radio lines: 'who|caption' and its file in this folder. Written by tools/voice/render.py, so don't edit it by hand.\n"
        '// A * stands for a key or button that has no recording by name (see CAMP.recordingOf in campaign/engine.js).\n'
        'window.VOICE_LINES = ' + json.dumps(names, indent=1, ensure_ascii=False) + ';\n')


if __name__ == '__main__':
    main()
