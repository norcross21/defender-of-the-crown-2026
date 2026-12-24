"""Render an original 1986 score to audio.

Reads one of the music modules from the original Amiga disks (dcintro, dctour, ...), which hold the score as
note data for the disk's own player, MUD_D.C. Nothing here is transcribed by ear: notes, lengths, volume
shapes and waveforms all come from the module.

  python tools/render_original_music.py path/to/dcsiege out_dir siege [--once]

A tune repeats unless --once is given. Its file then holds one pass and the first bars of the next, with the
echo of the first pass still sounding under them, and the program prints the two points to loop between.

Writes name-1986.wav (the sound chip as it was) and name-hd.wav (same score and waveforms, resynthesised
without 8-bit noise or aliasing, as a small stereo ensemble in a hall). Needs numpy and scipy.
"""
import os
import struct
import sys
import wave

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

SR = 44100
PAULA = 3546895  # PAL colour clock
PERIODS = [135, 143, 151, 160, 170, 180, 190, 202, 214, 226, 240, 254, 269, 285, 302, 320, 339, 360, 381, 404,
           428, 453, 480, 508, 538, 570, 604, 640, 678, 720, 762, 808, 856, 906, 960, 1016, 1076, 1140, 1208, 1280,
           1356, 1440, 1524, 1616, 1712, 1812, 1920, 2032, 2152, 2280, 2416, 2560, 2712, 2880, 3048, 3232, 3424,
           3624, 3840, 4064, 4304, 4560, 4832, 5120, 5424, 5760, 6096, 6464, 6848, 7248, 7680, 8128]
REST = 0xFE
LEAD = 3.0   # seconds of the second pass kept in the file; longer than the hall takes to fall silent
BREATH = 1.6  # pause before a tune that was written to be played once comes round again


def load_hunks(path):
    """AmigaDOS executable -> list of hunks, plus where each relocated pointer leads."""
    d, p = open(path, 'rb').read(), 0

    def long():
        nonlocal p
        p += 4
        return struct.unpack('>I', d[p - 4:p])[0]

    assert long() == 0x3F3, 'not an Amiga executable'
    while (n := long()):
        p += 4 * n
    count = long()
    long(), long()
    for _ in range(count):
        long()
    hunks = []
    for _ in range(count):
        data, rel = b'', {}
        while p < len(d):
            t = long() & 0x3FFFFFFF
            if t in (0x3E9, 0x3EA):
                k = (long() & 0x3FFFFFFF) * 4
                data = d[p:p + k]
                p += k
            elif t == 0x3EB:
                long()
            elif t == 0x3EC:
                while (c := long()):
                    target = long()
                    for _ in range(c):
                        rel[long()] = target
            elif t == 0x3F0:
                while (c := long()):
                    p += 4 * (c & 0xFFFFFF) + 4
            elif t == 0x3F2:
                break
            else:
                raise ValueError(f'unknown hunk {t:#x}')
        hunks.append((data, rel))
    return hunks


class Score:
    def __init__(self, path):
        self.h = load_hunks(path)
        # The score hunk is the one whose command list sets the tempo and then the pattern table.
        for i, (data, rel) in enumerate(self.h):
            for o in range(0, len(data) - 14, 2):
                if data[o:o + 2] == b'\0\2' and data[o + 6:o + 8] == b'\0\7' and o + 8 in rel:
                    self.i, start = i, o
        self.tick, self.tables, self.tracks = 0.12, {}, {}
        o = start
        while (cmd := self.u16(self.i, o)):
            op, ch = cmd & 0x3FFF, cmd >> 14
            if op == 2:
                self.tick = self.u32(self.i, o + 2) / 1e6
            elif op in (7, 8, 9, 10):
                self.tables[op] = self.ptr(self.i, o + 2)
            elif op == 11:
                self.tracks[ch] = self.ptr(self.i, o + 2)
            o += 6

    def u16(self, h, o): return struct.unpack('>H', self.h[h][0][o:o + 2])[0]
    def u32(self, h, o): return struct.unpack('>I', self.h[h][0][o:o + 4])[0]
    def ptr(self, h, o): return self.h[h][1][o], self.u32(h, o)

    def entry(self, table, index):
        h, o = self.tables[table]
        return self.ptr(h, o + 4 * index)

    def shape(self, table, index):  # volume shape or waveform sequence: length byte, pad, pointer
        h, o = self.entry(table, index)
        dh, do = self.ptr(h, o + 2)
        return list(self.h[dh][0][do:do + self.h[h][0][o]])

    def waveform(self, index):
        h, o = self.entry(10, index)
        dh, do = self.ptr(h, o + 2)
        return np.frombuffer(self.h[dh][0][do:do + (self.u16(h, o) // 2) * 2], dtype=np.int8) / 128

    def notes(self, ch):
        """[(start tick, length, period index, volume per tick, waveform per tick)]"""
        (h, o), t, out, wave_now = self.tracks[ch], 0, [], None
        d = self.h[h][0]
        while d[o] < 0xFE:
            ph, po = self.entry(7, d[o])
            vol, seq, pd = self.shape(8, d[o + 1]), self.shape(9, d[o + 2]), self.h[ph][0]
            while pd[po] != 0xFF:
                note, n = pd[po], pd[po + 1]
                if note == REST and out:
                    s, ln, pi, *_ , v0, s0 = out[-1]
                    out[-1] = (s, ln + n, pi, v0, s0)
                elif note != REST:
                    out.append((t, n, note, vol, seq))
                t += n
                po += 2
            o += 3
        self.loops = d[o] == 0xFE  # 0xFE: back to the top, 0xFF: stop
        done = []
        for s, ln, pi, vol, seq in out:
            v = [vol[min(k, len(vol) - 1)] if vol else 0 for k in range(ln)]
            w = []
            for k in range(ln):
                if k < len(seq) and seq[k] != 0xFF:
                    wave_now = seq[k]
                w.append(wave_now or 0)
            done.append((s, ln, pi, v, w))
        return done, t


def paula(score):
    """The four channels as the sound chip played them, hard left and right, with its output filter."""
    total = max(score.notes(c)[1] for c in score.tracks)
    out = np.zeros((int((total * score.tick + 1.0) * SR), 2))
    for ch in score.tracks:
        phase = 0.0
        for s, ln, pi, vol, wav in score.notes(ch)[0]:
            for k in range(ln):
                a, b = int((s + k) * score.tick * SR), int((s + k + 1) * score.tick * SR)
                w = score.waveform(wav[k])
                ph = phase + np.arange(b - a) * (PAULA / PERIODS[pi] / SR)
                out[a:b, 0 if ch in (0, 3) else 1] += w[ph.astype(int) % len(w)] * (vol[k] / 64)
                phase = (ph[-1] + PAULA / PERIODS[pi] / SR) % len(w)
    out = sosfilt(butter(2, 4900, fs=SR, output='sos'), out, axis=0)
    mid = out.mean(axis=1, keepdims=True)
    return mid + (out - mid) * 0.7  # hard panning is unpleasant on headphones


def ensemble(score):
    rng = np.random.default_rng(1986)
    total = max(score.notes(c)[1] for c in score.tracks)
    n_out = int((total * score.tick + 4.5) * SR)
    dry, send = np.zeros((n_out, 2)), np.zeros((n_out, 2))
    # Harmonic recipe of each original waveform.
    recipe = {}

    def harmonics(i):
        if i not in recipe:
            w = score.waveform(i)
            f = np.fft.rfft(w - w.mean()) / len(w) * 2
            f[-1] /= 2 if len(w) % 2 == 0 else 1
            f = f[1:21]
            recipe[i] = (np.abs(f) * np.exp(-np.arange(len(f)) * 0.045), len(w))
        return recipe[i]

    pans = {0: -0.34, 1: 0.30, 2: -0.12, 3: 0.14}
    for ch in score.tracks:
        for s, ln, pi, vol, wav in score.notes(ch)[0]:
            if not any(vol):
                continue
            # Some instruments change to a shorter waveform mid-note, which sounds that many times higher. Count every
            # waveform's harmonics from the pitch of the longest one, so the change is heard and nothing slides.
            size = max(harmonics(w)[1] for w, v in zip(wav, vol) if v)
            f0 = PAULA / PERIODS[pi] / size
            hold, release = ln * score.tick, 0.16
            n = int((hold + release) * SR)
            t = np.arange(n) / SR
            grid = (np.arange(ln) + 0.35) * score.tick
            env = np.interp(t, np.concatenate([[0], grid]), np.concatenate([[vol[0] * 0.55], vol])) / 64
            env *= np.clip(t / 0.014, 0, 1) * np.clip((hold + release - t) / release, 0, 1) ** 1.6
            amps = np.zeros((ln, 64))  # tick x harmonic
            for k, w in enumerate(wav):
                strengths, length = harmonics(w)
                if vol[k]:
                    assert size % length == 0, 'waveform lengths do not share a pitch'
                    at = (np.arange(len(strengths)) + 1) * (size // length) - 1
                    amps[k, at[at < 64]] = strengths[at < 64]
                elif k:
                    amps[k] = amps[k - 1]
            shaped = [np.interp(t, grid, amps[:, h]) if f0 * (h + 1) < 15000 and amps[:, h].any() else None for h in range(amps.shape[1])]
            # Three players to a part: tiny differences in tuning and timing are what make it sound played.
            for cents, delay, spread, gain in ((0, 0.0, 0.0, 0.62), (-5.5, 0.009, -0.34, 0.42), (6.0, 0.014, 0.34, 0.42)):
                rise = np.clip((t - 0.28) / 0.5, 0, 1)
                bend = 2 ** ((cents + rng.uniform(-1.2, 1.2)) / 1200) * (1 + 0.0028 * rise * np.sin(2 * np.pi * (5.1 + rng.uniform(-.3, .3)) * t + rng.uniform(0, 6.28)))
                ph = 2 * np.pi * f0 * np.cumsum(bend) / SR
                v = np.zeros(n)
                for h, a in enumerate(shaped):
                    if a is not None:
                        v += a * np.sin((h + 1) * ph + rng.uniform(0, 6.28))
                v *= env * gain
                pan = np.clip(pans[ch] + spread, -1, 1)
                a = int((s * score.tick + delay) * SR)
                pair = np.stack([v * np.cos((pan + 1) * np.pi / 4), v * np.sin((pan + 1) * np.pi / 4)], axis=1)
                dry[a:a + n] += pair
                send[a:a + n] += pair
    # A stone hall: noise that dies away, highs first.
    m = int(2.6 * SR)
    t = np.arange(m) / SR
    ir = rng.standard_normal((m, 2))
    low, high = (sosfilt(butter(2, 2200, k, fs=SR, output='sos'), ir, axis=0) for k in ('low', 'high'))
    ir = low * np.exp(-t / 0.42)[:, None] + high * 0.5 * np.exp(-t / 0.18)[:, None]
    ir *= np.clip((t - 0.018) / 0.012, 0, 1)[:, None]
    ir /= np.sqrt((ir ** 2).sum(axis=0))
    send = sosfilt(butter(1, 180, 'high', fs=SR, output='sos'), send, axis=0)
    wet = np.stack([fftconvolve(send[:, c], ir[:, c])[:n_out] for c in (0, 1)], axis=1)
    return sosfilt(butter(2, 32, 'high', fs=SR, output='sos'), dry + wet * 0.42, axis=0)


def comes_round(x, period):
    """One pass, then the opening again over the last echoes of the first."""
    n = period + int((LEAD + 0.1) * SR)
    out = np.zeros((n, 2))
    out[:min(n, len(x))] = x[:n]
    out[period:] += x[:n - period]
    return out


def save(path, x, peak, loudness):
    # Every tune at the same loudness, unless that would clip.
    x = x * min(peak / np.abs(x).max(), loudness / np.sqrt((x ** 2).mean()))
    with wave.open(path, 'wb') as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes((x * 32767 + np.random.default_rng(1).uniform(-.5, .5, x.shape)).round().astype('<i2').tobytes())


if __name__ == '__main__':
    src, out_dir, name = sys.argv[1:4]
    once = '--once' in sys.argv
    score = Score(src)
    for ch in sorted(score.tracks):
        notes, end = score.notes(ch)
        print(f'{name} channel {ch}: {len(notes)} notes, {end} ticks, {end * score.tick:.1f}s')
    amiga, hd = paula(score), ensemble(score)
    if not once:
        period = int((end * score.tick + (0 if score.loops else BREATH)) * SR)
        amiga, hd = comes_round(amiga, period), comes_round(hd, period)
        print(f'{name} loop: [{LEAD}, {LEAD + period / SR:.5f}]')
    save(os.path.join(out_dir, f'{name}-1986.wav'), amiga, 0.8, 0.115)
    save(os.path.join(out_dir, f'{name}-hd.wav'), hd, 0.89, 0.115)
