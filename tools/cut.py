#!/usr/bin/env python3
"""Cut a piece for the site: from..to seconds, AAC at 128 kb/s unless told otherwise (macOS: uses afconvert).

  python3 tools/cut.py <in.m4a|wav> <audio/name.m4a> --from 5 --to 112

The page plays a piece round and round: "overlap" seconds (moods.json) before the end the next round comes in, and the two cross
at equal power. So the cut carries no fades of its own, only a hundredth of a second against clicks. Choose --from and --to so that
the music is about equally loud and equally coloured at both ends, best in a low tide. --gain is in dB: every piece is brought to about -21 LUFS, so that none jumps out.
"""
import argparse, array, math, os, subprocess, tempfile, wave

p = argparse.ArgumentParser()
p.add_argument('src'); p.add_argument('dst')
p.add_argument('--from', dest='a', type=float, default=0); p.add_argument('--to', dest='b', type=float, default=1e9)
p.add_argument('--fade-in', type=float, default=0.01); p.add_argument('--fade-out', type=float, default=0.01)
p.add_argument('--gain', type=float, default=0); p.add_argument('--kbps', type=int, default=128)
o = p.parse_args()
with tempfile.TemporaryDirectory() as d:
    raw, cut = os.path.join(d, 'raw.wav'), os.path.join(d, 'cut.wav')
    subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16@48000', o.src, raw], check=True)
    with wave.open(raw) as w:
        r, c, n = w.getframerate(), w.getnchannels(), w.getnframes()
        a, b = int(o.a * r), min(n, int(o.b * r))
        w.setpos(a)
        x = array.array('h', w.readframes(b - a))
    if o.gain:
        g = 10 ** (o.gain / 20)
        if max(map(abs, x)) * g > 32000: raise SystemExit('too loud: this gain would clip')
        for i in range(len(x)): x[i] = round(x[i] * g)
    m, fi, fo = b - a, int(o.fade_in * r), int(o.fade_out * r)
    for i in range(fi):
        g = math.sin(i / fi * math.pi / 2)
        for k in range(c): x[i * c + k] = round(x[i * c + k] * g)
    for i in range(fo):
        g = math.sin(i / fo * math.pi / 2)
        for k in range(c): x[(m - 1 - i) * c + k] = round(x[(m - 1 - i) * c + k] * g)
    with wave.open(cut, 'wb') as w:
        w.setnchannels(c); w.setsampwidth(2); w.setframerate(r); w.writeframes(x.tobytes())
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', str(o.kbps * 1000), '-q', '127', cut, o.dst], check=True)
print(f'{o.dst}: {m / r:.1f} s, {os.path.getsize(o.dst) / 1e6:.2f} MB')
