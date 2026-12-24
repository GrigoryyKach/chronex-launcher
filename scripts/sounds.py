"""The sounds of the card pack, the level window, the finished game, achievements and the year in review, synthesized from nothing: no recordings, no licences.

    python scripts/sounds.py [--wav DIR]

Writes public/sounds/*.ogg (stereo, 48 kHz, Ogg Vorbis). The same script gives the same files: every
random number comes from a seed. Needs numpy, and ffmpeg on the path for the encoding.

Times are the animation's own, in seconds from the moment the sound is started (see src/ui/randomizer.ts,
src/ui/levelup.ts and src/ui/ceremony.ts). Everything is in D major.
"""
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

SR = 48_000
OUT = Path(__file__).resolve().parent.parent / 'public' / 'sounds'

# D major, equal temperament
D2, G2, A2, D3, G3, A3, B3, D4, E4, Fs4, A4, D5, E5, Fs5, A5, D6, E6, Fs6, A6 = (
    73.42, 98.0, 110.0, 146.83, 196.0, 220.0, 246.94, 293.66, 329.63, 369.99, 440.0, 587.33, 659.26, 739.99, 880.0, 1174.66, 1318.51, 1479.98, 1760.0)


# --- building blocks -------------------------------------------------------------------------------

def n_of(seconds):
    return int(round(seconds * SR))


def clock(seconds):
    return np.arange(n_of(seconds)) / SR


def curve(seconds, *points):
    """A line through (time, value) points."""
    at, value = zip(*points)
    return np.interp(clock(seconds), at, value)


def noise(rng, seconds):
    return rng.uniform(-1, 1, n_of(seconds))


def svf(x, cutoff, q=0.7, mode='band'):
    """A state variable filter whose cutoff may move (an array) while it runs."""
    g = np.tan(np.pi * np.clip(np.broadcast_to(cutoff, x.shape), 20, SR * 0.45) / SR)
    k = 1 / q
    a1 = 1 / (1 + g * (g + k))
    a2 = g * a1
    a3 = g * a2
    low = np.empty_like(x)
    band = np.empty_like(x)
    s1 = s2 = 0.0
    for i, (v, b1, b2, b3) in enumerate(zip(x.tolist(), a1.tolist(), a2.tolist(), a3.tolist())):
        v3 = v - s2
        v1 = b1 * s1 + b2 * v3
        v2 = s2 + b2 * s1 + b3 * v3
        s1 = 2 * v1 - s1
        s2 = 2 * v2 - s2
        band[i], low[i] = v1, v2
    if mode == 'low':
        return low
    if mode == 'high':
        return x - k * band - low
    return band * k


def pan(x, where):
    """Mono to stereo at constant power; `where` is -1 (left) to 1 (right), a number or a curve."""
    angle = (np.asarray(where) + 1) * np.pi / 4
    return np.stack([x * np.cos(angle), x * np.sin(angle)])


class Scene:
    def __init__(self, seconds):
        self.mix = np.zeros((2, n_of(seconds)))

    def add(self, sound, at=0.0, gain=1.0, where=0.0):
        if sound.ndim == 1:
            sound = pan(sound, where)
        start = n_of(at)
        size = min(sound.shape[1], self.mix.shape[1] - start)
        if size > 0:
            self.mix[:, start:start + size] += gain * sound[:, :size]


def reverb(rng, stereo, seconds=0.7, wet=0.18, tone=5200):
    """A small bright-but-soft room: decaying noise, its highs dying first, different in each ear."""
    t = clock(seconds)
    tail = []
    for _ in range(2):
        ir = noise(rng, seconds) * np.exp(-t * 6.9 / seconds)
        ir = svf(ir, np.linspace(tone, tone * 0.25, len(ir)), 0.6, 'low')
        ir[:n_of(0.012)] = 0  # predelay keeps the hit itself dry
        tail.append(ir / np.sqrt(np.sum(ir ** 2)))
    size = stereo.shape[1] + len(t)
    fft = 1 << int(np.ceil(np.log2(size)))
    out = np.zeros((2, size))
    out[:, :stereo.shape[1]] = stereo
    for c in range(2):
        out[c] += wet * np.fft.irfft(np.fft.rfft(stereo[c], fft) * np.fft.rfft(tail[c], fft), fft)[:size]
    return out


# --- instruments -----------------------------------------------------------------------------------

def click(rng, freq, length=0.012, q=2.5):
    """One grain: a speck of noise rung at `freq`."""
    x = noise(rng, length) * np.exp(-clock(length) * 7 / length)
    return svf(x, freq, q)


def crackle(rng, seconds, rate, low, high, loud=None, where=0.0, spread=0.5):
    """Foil: grains at uneven moments (`rate` per second, may move), each its own pitch, size and side."""
    scene = Scene(seconds + 0.03)
    n = n_of(seconds)
    rate = np.broadcast_to(rate, n)
    loud = np.ones(n) if loud is None else loud
    where = np.broadcast_to(where, n)
    at = 0.0
    while True:
        i = int(at * SR)
        if i >= n:
            return scene.mix
        size = rng.uniform(0.002, 0.014)
        freq = np.exp(rng.uniform(np.log(low), np.log(high)))
        level = loud[i] * rng.lognormal(0, 0.7)
        scene.add(click(rng, freq, size, rng.uniform(1.2, 5)), at, level, np.clip(where[i] + rng.uniform(-spread, spread), -1, 1))
        at += rng.exponential(1 / max(rate[i], 1))


def whoosh(rng, seconds, path, level, q=1.1, where=0.0, grain=0.25):
    """Air or a card sliding: noise through a moving band, with a little tooth in it."""
    x = noise(rng, seconds)
    # the tooth: slow random swells, so it is never a steady hiss
    swell = np.interp(clock(seconds), np.linspace(0, seconds, int(seconds * 90) + 2), rng.uniform(1 - grain * 2, 1 + grain, int(seconds * 90) + 2))
    cutoff = curve(seconds, *path)
    body = svf(x, cutoff, q) + 0.35 * svf(x, cutoff * 2.3, q * 1.5)
    return pan(body * swell * curve(seconds, *level), where)


def thud(rng, freq=D2, seconds=0.35, drop=1.8, weight=1.0):
    """A soft low landing: a falling sine under a muffled knock."""
    t = clock(seconds)
    f = freq * (1 + (drop - 1) * np.exp(-t * 38))
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 14) * np.minimum(1, t / 0.004)
    knock = svf(noise(rng, seconds), 320, 0.8, 'low') * np.exp(-t * 55)
    return body * weight + knock * 0.9


def snap(rng, bright=1.0):
    """A stiff card flicked over: a sharp edge, the board's own ring and a little weight under it."""
    seconds = 0.16
    t = clock(seconds)
    edge = svf(noise(rng, seconds), 4200 * bright, 0.9) * np.exp(-t * 260) * 2.2
    air = svf(noise(rng, seconds), 9000 * bright, 0.7, 'high') * np.exp(-t * 420) * 0.6
    board = sum(a * np.sin(2 * np.pi * f * bright * t + rng.uniform(0, 6.3)) * np.exp(-t * d)
                for f, a, d in ((410, 0.55, 55), (1130, 0.35, 75), (2350, 0.2, 110)))
    low = np.sin(2 * np.pi * 155 * t) * np.exp(-t * 42) * 0.7
    out = edge + air + (board + low) * np.minimum(1, t / 0.0012)
    return out * np.minimum(1, t / 0.0004)


def note(freq, seconds, attack=0.02, decay=2.5, harmonics=((1, 1.0), (2, 0.28), (3, 0.1), (4, 0.04)), detune=0.0035, start=0.0):
    """A warm voice in stereo: three slightly detuned copies, upper harmonics fading first."""
    t = clock(seconds)
    env = np.minimum(1, t / attack) ** 1.5 * np.exp(-t * decay)
    voices = []
    for side in (-1, 1):
        v = np.zeros_like(t)
        for k, (offset, weight) in enumerate(((0, 1.0), (side * detune, 0.55), (-side * detune * 0.5, 0.35))):
            for h, amp in harmonics:
                v += weight * amp * np.sin(2 * np.pi * freq * h * (1 + offset) * t + start + k * 2.1 * h) * np.exp(-t * decay * 0.55 * (h - 1))
        voices.append(v * env)
    return np.stack(voices) / 2


def bell(freq, seconds=0.9, decay=6.0):
    """A small clear tone with glassy partials, for sparks and gleams."""
    t = clock(seconds)
    out = sum(a * np.sin(2 * np.pi * freq * r * t) * np.exp(-t * decay * d)
              for r, a, d in ((1, 1.0, 1), (2.76, 0.28, 2.2), (5.4, 0.08, 3.5)))
    return out * np.minimum(1, t / 0.003)


def sparkle(rng, seconds, count, gain=1.0, notes=(D6, E6, Fs6, A6, D6 * 2)):
    scene = Scene(seconds)
    for i in range(count):
        at = seconds * 0.75 * ((i + rng.random()) / count) ** 1.6
        scene.add(bell(rng.choice(notes) * (1 + rng.uniform(-0.002, 0.002)), 0.5, 11), at,
                  gain * (1 - i / (count * 1.3)) * rng.uniform(0.5, 1), rng.uniform(-0.85, 0.85))
    return scene.mix


# --- the sounds ------------------------------------------------------------------------------------

def pack(rng):
    """The pack drops in turning and lands at 0.33 s; a small bounce at 0.47 s."""
    s = Scene(1.0)
    s.add(whoosh(rng, 0.36, ((0, 240), (0.2, 900), (0.33, 1900), (0.36, 700)), ((0, 0), (0.16, 0.35), (0.31, 1), (0.36, 0)),
                 where=curve(0.36, (0, -0.35), (0.36, 0.05)), grain=0.2), 0, 0.75)
    s.add(thud(rng, D2 * 1.1, 0.4), 0.33, 0.85)
    s.add(click(rng, 1700, 0.03, 1.2), 0.33, 0.9)
    s.add(crackle(rng, 0.24, curve(0.24, (0, 420), (0.24, 60)), 1800, 8500, curve(0.24, (0, 1), (0.24, 0.15)), spread=0.6), 0.335, 0.16)
    s.add(thud(rng, D2 * 1.6, 0.18, 1.4, 0.6), 0.466, 0.28)
    s.add(crackle(rng, 0.12, 140, 2500, 7000), 0.47, 0.07)
    return reverb(rng, s.mix, 0.5, 0.14, 4200)


def opening(rng):
    """Shake until 0.42 s, the tear, air from the slit, six cards out (0.91-1.06 s), a rise into the turn at 1.705 s."""
    s = Scene(1.72)
    # tension: the foil creaks, faster and louder
    s.add(crackle(rng, 0.42, curve(0.42, (0, 25), (0.42, 230)), 900, 5200, curve(0.42, (0, 0.25), (0.42, 1)), spread=0.45), 0, 0.2)
    creak = whoosh(rng, 0.42, ((0, 160), (0.42, 430)), ((0, 0), (0.1, 0.4), (0.38, 1), (0.42, 0.2)), q=7, grain=0.45)
    s.add(creak, 0, 0.28)
    # the rip: uneven clicks in clumps, moving right with the torn strip
    clumps = np.interp(clock(0.24), np.linspace(0, 0.24, 17), rng.uniform(0.25, 1.0, 17))
    s.add(crackle(rng, 0.24, 850 * clumps, 1400, 9500, curve(0.24, (0, 1), (0.16, 0.9), (0.24, 0.2)) * (0.4 + clumps),
                  curve(0.24, (0, -0.3), (0.24, 0.65)), 0.3), 0.415, 0.33)
    s.add(whoosh(rng, 0.24, ((0, 1300), (0.24, 5200)), ((0, 0), (0.015, 1), (0.18, 0.55), (0.24, 0)), q=1.8,
                 where=curve(0.24, (0, -0.2), (0.24, 0.6)), grain=0.5), 0.418, 0.45)
    s.add(thud(rng, D3, 0.2, 1.6, 0.7), 0.42, 0.4)
    # air out of the slit
    s.add(whoosh(rng, 0.55, ((0, 500), (0.18, 2600), (0.55, 900)), ((0, 0), (0.08, 1), (0.55, 0)), q=0.8, grain=0.1), 0.43, 0.3)
    s.add(sparkle(rng, 0.55, 7, 0.5), 0.47, 0.09)
    # the cards rise, then flick apart one by one, left to right
    for i in range(6):
        side = (-1, -0.64, -0.3, 0.3, 0.64, 1)[i] * 0.85
        s.add(whoosh(rng, 0.2, ((0, 1500), (0.2, 3400)), ((0, 0), (0.12, 1), (0.2, 0)), q=1.4, where=side * 0.4), 0.56 + i * 0.03, 0.09)
        s.add(snap(rng, rng.uniform(1.05, 1.35))[:n_of(0.05)] * np.linspace(1, 0, n_of(0.05)), 0.91 + i * 0.03, 0.27, side)
    # the chosen card comes up and forward
    s.add(whoosh(rng, 0.52, ((0, 380), (0.4, 1500), (0.52, 900)), ((0, 0), (0.3, 1), (0.52, 0)), q=1.3), 0.64, 0.26)
    # the empty pack falls away
    s.add(crackle(rng, 0.42, curve(0.42, (0, 170), (0.42, 30)), 700, 4200, curve(0.42, (0, 1), (0.42, 0)), spread=0.5), 1.15, 0.11)
    s.add(whoosh(rng, 0.4, ((0, 900), (0.4, 220)), ((0, 0), (0.15, 1), (0.4, 0)), q=0.9), 1.17, 0.18)
    # the rise: air and two notes climbing into the turn, gone just before it
    lift = ((0, 0), (0.25, 0.3), (0.46, 1), (0.475, 0))
    s.add(whoosh(rng, 0.475, ((0, 600), (0.475, 6200)), lift, q=2.2, grain=0.15), 1.23, 0.3)
    t = clock(0.475)
    for f, side in ((D4, -0.4), (A4, 0.4)):
        glide = f * (1 + t / 0.475 * 0.12) / 1.12
        tone = np.sin(2 * np.pi * np.cumsum(glide) / SR) * (1 + 0.25 * np.sin(2 * np.pi * 14 * t))
        s.add(tone * curve(0.475, *lift), 1.23, 0.07, side)
    return reverb(rng, s.mix, 0.65, 0.16)


def flip(rng):
    """The card turns to us: the snap, then a bright chord with sparks."""
    s = Scene(1.9)
    s.add(snap(rng), 0.0, 1.0)
    s.add(thud(rng, D2 * 1.5, 0.3, 1.5), 0.0, 0.42)
    for i, (f, level, side) in enumerate(((D3, 0.5, 0), (A3, 0.42, -0.3), (D4, 0.5, 0.25), (Fs4, 0.42, -0.45), (A4, 0.36, 0.45), (E5, 0.24, 0))):
        s.add(note(f, 1.7, 0.012 + i * 0.006, 2.4, start=i) * np.array([[1 - side * 0.6], [1 + side * 0.6]]), 0.006 + i * 0.008, level * 0.2)
    for i, f in enumerate((D5, Fs5, A5, D6)):
        s.add(bell(f, 1.0, 5.5), 0.02 + i * 0.045, 0.085, -0.5 + i * 0.33)
    s.add(sparkle(rng, 1.1, 16), 0.09, 0.07)
    s.add(whoosh(rng, 0.7, ((0, 7000), (0.7, 2500)), ((0, 0), (0.02, 1), (0.7, 0)), q=0.7, grain=0.3), 0.0, 0.1)
    return reverb(rng, s.mix, 0.9, 0.22)


def reroll(rng, variant):
    """The old card slides off (0-0.35 s), the next comes across it and snaps over at 0.48 s; a faint gleam at 0.64 s."""
    s = Scene(1.0)
    side = -1 if variant % 2 else 1  # alternate variants start at slightly different places
    high = (3200, 2700, 3700, 2400)[variant]
    s.add(whoosh(rng, 0.3, ((0, 1100), (0.14, high), (0.3, 1400)), ((0, 0), (0.05, 0.9), (0.14, 1), (0.3, 0)), q=1.2,
                 where=curve(0.3, (0, 0.1), (0.3, -0.7)), grain=0.4), 0.01, 0.55)
    s.add(crackle(rng, 0.22, 190, 2600, 7500, curve(0.22, (0, 0.6), (0.22, 0.2)), curve(0.22, (0, 0), (0.22, -0.5)), 0.2), 0.02, 0.07)
    s.add(whoosh(rng, 0.34, ((0, high * 0.45), (0.3, high * 1.15), (0.34, high * 0.7)), ((0, 0), (0.12, 0.55), (0.31, 1), (0.34, 0)), q=1.5,
                 where=curve(0.34, (0, 0.7), (0.34, 0.05)), grain=0.4), 0.125, 0.46)
    s.add(snap(rng, (1.0, 1.08, 0.94, 1.15)[variant]), 0.478, 0.85, side * 0.06)
    for i, f in enumerate(((A5, E6), (Fs5, D6), (D6, A6), (E5, A5))[variant]):
        s.add(bell(f, 0.3, 14), 0.64 + i * 0.035, 0.035, side * (0.4 - i * 0.8))
    return reverb(rng, s.mix, 0.35, 0.1, 4500)


def level(rng):
    """The ring closes (0.15-1.15 s), four tones as the pieces of the mark come in, the burst at 1.15 s, a chord."""
    s = Scene(3.3)
    # the climb
    s.add(whoosh(rng, 1.0, ((0, 220), (0.6, 1100), (1.0, 5200)), ((0, 0), (0.45, 0.3), (0.96, 1), (1.0, 0)), q=1.6, grain=0.12), 0.15, 0.26)
    t = clock(1.0)
    rise = np.clip(t / 1.0, 0, 1) ** 1.6
    for f, side in ((D3, -0.3), (A3, 0.3)):
        phase = 2 * np.pi * np.cumsum(f * 2 ** (rise * 7 / 12)) / SR
        tone = (np.sin(phase) + 0.25 * np.sin(2 * phase)) * np.minimum(1, t / 0.2) * np.minimum(1, (1.0 - t) / 0.03) * (0.3 + 0.7 * rise)
        s.add(tone, 0.15, 0.085, side)
    for i, f in enumerate((A4, D5, E5, Fs5)):
        s.add(bell(f, 0.6, 9), 0.73 + i * 0.1, 0.2 + i * 0.025, (-0.6, 0.6, -0.3, 0.3)[i])
        s.add(snap(rng, 1.3), 0.73 + i * 0.1, 0.07, (-0.6, 0.6, -0.3, 0.3)[i])
    # the burst
    s.add(thud(rng, D2, 0.9, 2.4, 1.3), 1.15, 0.95)
    s.add(np.sin(2 * np.pi * D2 / 2 * clock(1.1)) * np.exp(-clock(1.1) * 3.5) * np.minimum(1, clock(1.1) / 0.02), 1.15, 0.22)
    s.add(snap(rng, 0.8), 1.15, 0.5)
    s.add(whoosh(rng, 0.9, ((0, 8000), (0.9, 900)), ((0, 0), (0.012, 1), (0.25, 0.4), (0.9, 0)), q=0.6, grain=0.25), 1.15, 0.3)
    # the chord, rolled upwards, with a long tail
    for i, (f, amp) in enumerate(((D3, 0.55), (A3, 0.45), (D4, 0.5), (Fs4, 0.46), (A4, 0.4), (D5, 0.32), (E5, 0.18), (Fs5, 0.2))):
        s.add(note(f, 2.1, 0.05 + i * 0.012, 1.25, start=i * 1.3), 1.155 + i * 0.035, amp * 0.17)
    for i, f in enumerate((D5, Fs5, A5, D6, Fs6)):
        s.add(bell(f, 1.3, 4), 1.2 + i * 0.075, 0.075, -0.6 + i * 0.3)
    s.add(sparkle(rng, 1.6, 22), 1.27, 0.06)
    return reverb(rng, s.mix, 1.3, 0.24)


def tick(rng):
    """One step of the count: a small wooden D, raised along the scale by the player."""
    t = clock(0.07)
    body = (np.sin(2 * np.pi * D5 * t) + 0.35 * np.sin(2 * np.pi * D5 * 2.02 * t) * np.exp(-t * 90)) * np.exp(-t * 75) * np.minimum(1, t / 0.001)
    return pan(body + 0.5 * svf(noise(rng, 0.07), 3600, 1.4) * np.exp(-t * 500), 0.0)


def card(rng):
    """The card's snap alone: a reroll without motion, and the volume slider let go."""
    s = Scene(0.2)
    s.add(snap(rng), 0.0, 1.0)
    return reverb(rng, s.mix, 0.25, 0.1)


def brass(freq, seconds, swell=0.05, decay=1.0, bright=3600):
    """A horn section in stereo: a full row of harmonics behind a filter that opens with the breath."""
    t = clock(seconds)
    env = np.minimum(1, t / swell) ** 1.3 * np.exp(-t * decay) * np.minimum(1, (seconds - t) / 0.25)
    vibrato = 1 + 0.0028 * np.sin(2 * np.pi * 5.2 * t) * np.minimum(1, t / 0.5)
    voices = []
    for side in (-1, 1):
        v = np.zeros_like(t)
        for k, detune in enumerate((0.0, side * 0.0045)):
            phase = 2 * np.pi * np.cumsum(freq * (1 + detune) * vibrato) / SR
            v += sum(np.sin(h * phase + h * k * 1.7) / h for h in range(1, 11) if freq * h < 9000)
        cutoff = curve(seconds, (0, 500), (swell * 2.2, bright), (min(seconds, 1.4), bright * 0.45), (seconds, 700))
        voices.append(svf(v * env, cutoff, 0.6, 'low'))
    return np.stack(voices) / 2.4


def finish_scene(rng):
    """A game is finished: a low swell on G while the cover rises and the line is drawn round it (to 1.5 s),
    the hit, a D major fanfare climbing to the octave, the seal stamped on at 1.63 s, a long tail."""
    s = Scene(4.6)
    # the swell: a G chord breathing in, a drum roll under it and air above
    for i, (f, side) in enumerate(((G2, 0), (D3, -0.35), (G3, 0.35), (B3, 0.1))):
        v = brass(f, 1.5, 1.3, 0.0, 1500)
        v[:, -n_of(0.06):] *= np.linspace(1, 0, n_of(0.06))
        s.add(v * np.array([[1 - side], [1 + side]]), 0, 0.075)
    at, gap = 0.45, 0.11
    while at < 1.44:
        s.add(thud(rng, A2 * 0.75, 0.16, 1.2, 0.6), at, 0.05 + 0.2 * ((at - 0.45) / 1.0) ** 2, rng.uniform(-0.15, 0.15))
        at += gap
        gap = max(0.048, gap * 0.9)
    s.add(whoosh(rng, 0.9, ((0, 250), (0.7, 1500), (0.9, 900)), ((0, 0), (0.6, 1), (0.9, 0)), q=1.0), 0.1, 0.2)
    s.add(whoosh(rng, 0.8, ((0, 1800), (0.8, 8000)), ((0, 0), (0.75, 1), (0.8, 0)), q=2.4, where=curve(0.8, (0, -0.6), (0.8, 0.6)), grain=0.1), 0.7, 0.16)
    for i, f in enumerate((D5, E5, Fs5, A5, D6, E6)):  # the line, drawn in glass
        s.add(bell(f, 0.5, 8), 0.72 + i * 0.13, 0.028 + i * 0.008, -0.7 + i * 0.28)
    # the hit
    s.add(thud(rng, D2, 1.2, 2.6, 1.4), 1.5, 0.85)
    sub = clock(1.6)
    s.add(np.sin(2 * np.pi * D2 / 2 * sub) * np.exp(-sub * 2.4) * np.minimum(1, sub / 0.02), 1.5, 0.22)
    cymbal = svf(noise(rng, 2.4), curve(2.4, (0, 7500), (2.4, 4200)), 0.6, 'high') * np.exp(-clock(2.4) * 1.9) * np.minimum(1, clock(2.4) / 0.006)
    s.add(cymbal, 1.5, 0.13)
    for i, (f, amp) in enumerate(((D3, 0.6), (A3, 0.5), (D4, 0.55), (Fs4, 0.5), (A4, 0.4))):
        s.add(brass(f, 2.6, 0.045, 0.75), 1.5 + i * 0.006, amp * 0.13)
    # the fanfare: three steps up and the octave held
    for f, at, length, level_ in ((A4, 1.5, 0.24, 0.5), (D5, 1.72, 0.24, 0.55), (Fs5, 1.94, 0.24, 0.6), (A5, 2.16, 1.9, 0.7)):
        s.add(brass(f, length + 0.2, 0.025, 1.6 if length < 1 else 0.9, 5200), at, level_ * 0.16)
        s.add(bell(f * 2, 1.2, 4.5), at, level_ * 0.1, rng.uniform(-0.4, 0.4))
    # the seal
    s.add(thud(rng, A2, 0.3, 2.0, 1.0), 1.63, 0.6)
    s.add(snap(rng, 0.7), 1.63, 0.45)
    for f, a in ((1244, 0.1), (1866, 0.06), (2794, 0.035)):
        s.add(bell(f, 0.7, 7), 1.632, a, 0.2)
    s.add(sparkle(rng, 2.1, 26), 1.75, 0.05)
    return reverb(rng, s.mix, 2.0, 0.26, 6000)


def stat(rng):
    """One of the numbers arriving: a soft glass D, raised along the chord by the player."""
    t = clock(0.3)
    body = (np.sin(2 * np.pi * D5 * t) + 0.3 * np.sin(2 * np.pi * D5 * 2 * t) * np.exp(-t * 30) + 0.12 * np.sin(2 * np.pi * D5 * 3.98 * t) * np.exp(-t * 60))
    s = Scene(0.32)
    s.add(body * np.exp(-t * 17) * np.minimum(1, t / 0.004) * np.minimum(1, (0.3 - t) / 0.03), 0, 1.0)
    return reverb(rng, s.mix, 0.5, 0.2)


# --- the year in review ----------------------------------------------------------------------------

def recap(rng):
    """The year opens: a D major pad breathes in, glass notes climb as the digits fall into place (to 1.0 s)."""
    s = Scene(2.6)
    for f, side, a in ((D3, 0, 0.5), (A3, -0.3, 0.4), (Fs4, 0.3, 0.35), (A4, -0.15, 0.22)):
        s.add(note(f, 2.4, 0.5, 1.1, start=side * 4) * np.array([[1 - side], [1 + side]]), 0, a * 0.2)
    s.add(whoosh(rng, 1.1, ((0, 300), (0.9, 2600), (1.1, 1200)), ((0, 0), (0.8, 1), (1.1, 0)), q=1.0, grain=0.1), 0, 0.14)
    for i, f in enumerate((D5, E5, Fs5, A5)):  # one for each digit
        s.add(bell(f, 0.8, 6), 0.25 + i * 0.13, 0.11, -0.6 + i * 0.4)
    s.add(thud(rng, D2, 0.6, 2.0, 1.0), 0.92, 0.4)
    s.add(bell(D6, 1.2, 4), 0.92, 0.1)
    s.add(sparkle(rng, 1.3, 12), 0.95, 0.05)
    return reverb(rng, s.mix, 1.2, 0.24)


def turn(rng):
    """One page turns: a short breath of air, nothing that wears on the tenth time."""
    s = Scene(0.3)
    s.add(whoosh(rng, 0.26, ((0, 700), (0.13, 2100), (0.26, 900)), ((0, 0), (0.1, 1), (0.26, 0)), q=1.1,
                 where=curve(0.26, (0, 0.25), (0.26, -0.25)), grain=0.15), 0, 1.0)
    return reverb(rng, s.mix, 0.3, 0.1, 4200)


def figure(rng):
    """The screen's main number arrives: two glass notes a fifth apart on a soft low tap."""
    s = Scene(0.9)
    s.add(thud(rng, D3, 0.2, 1.4, 0.6), 0, 0.35)
    s.add(bell(D5, 0.8, 6), 0.0, 0.3, -0.25)
    s.add(bell(A5, 0.8, 7), 0.07, 0.2, 0.25)
    s.add(note(D4, 0.6, 0.006, 6, ((1, 1.0), (2, 0.2))), 0, 0.16)
    return reverb(rng, s.mix, 0.7, 0.2)


def rank(rng):
    """One step of a top five: a wooden mallet on D, raised along the chord by the player."""
    t = clock(0.4)
    body = (np.sin(2 * np.pi * D4 * t) * np.exp(-t * 13) + 0.45 * np.sin(2 * np.pi * D4 * 2 * t) * np.exp(-t * 28)
            + 0.18 * np.sin(2 * np.pi * D4 * 3.01 * t) * np.exp(-t * 55)) * np.minimum(1, t / 0.003) * np.minimum(1, (0.4 - t) / 0.04)
    s = Scene(0.42)
    s.add(body + 0.25 * svf(noise(rng, 0.4), 2400, 1.2) * np.exp(-t * 420), 0, 1.0)
    return reverb(rng, s.mix, 0.45, 0.16)


def wrap(rng):
    """The last screen: G, A and home to D, the chord left ringing."""
    s = Scene(3.4)
    for at, chord, length in ((0.0, (G3, B3, D4), 0.5), (0.3, (A3, E4, A4), 0.5), (0.62, (D3, A3, D4, Fs4, A4), 2.6)):
        for i, f in enumerate(chord):
            s.add(brass(f, length, 0.05, 0.9 if length > 1 else 2.0, 2600), at + i * 0.012, 0.075, -0.4 + i * 0.2)
    for i, f in enumerate((D5, Fs5, A5, D6)):
        s.add(bell(f, 1.6, 3.2), 0.66 + i * 0.1, 0.11, -0.5 + i * 0.33)
    s.add(thud(rng, D2, 0.7, 2.0, 1.1), 0.62, 0.45)
    s.add(sparkle(rng, 1.8, 20), 0.75, 0.05)
    return reverb(rng, s.mix, 1.5, 0.26, 6500)


# --- finishing -------------------------------------------------------------------------------------

def biquad(x, b, a):
    out = np.empty_like(x)
    z1 = z2 = 0.0
    b0, b1, b2 = b
    a1, a2 = a
    for i, v in enumerate(x.tolist()):
        y = b0 * v + z1
        z1 = b1 * v - a1 * y + z2
        z2 = b2 * v - a2 * y
        out[i] = y
    return out


def loudness(stereo):
    """The loudest 400 ms as ITU-R BS.1770 hears it (momentary maximum, LUFS)."""
    weighted = [biquad(biquad(c, (1.53512485958697, -2.69169618940638, 1.19839281085285), (-1.69065929318241, 0.73248077421585)),
                       (1.0, -2.0, 1.0), (-1.99004745483398, 0.99007225036621)) for c in stereo]
    power = sum(c ** 2 for c in weighted)
    window = n_of(0.4)
    if len(power) < window:
        power = np.pad(power, (0, window - len(power)))
    total = np.concatenate(([0.0], np.cumsum(power)))
    best = np.max(total[window:] - total[:-window]) / window
    return -0.691 + 10 * np.log10(best + 1e-12)


def finish(stereo, lufs, ceiling=-1.6):
    """No rumble, no offset, silent edges, the wanted loudness, peaks rounded off under the ceiling."""
    out = np.stack([biquad(c, (0.9963044430, -1.9926088860, 0.9963044430), (-1.9925952, 0.9926225)) for c in stereo])  # 40 Hz high-pass
    # drop the silent tail
    loud = np.nonzero(np.max(np.abs(out), axis=0) > np.max(np.abs(out)) * 10 ** (-54 / 20))[0]
    out = out[:, :loud[-1] + n_of(0.03)]
    out *= 10 ** ((lufs - loudness(out)) / 20)
    top = 10 ** (ceiling / 20)
    knee = top * 0.6
    over = np.abs(out) > knee
    out[over] = np.sign(out[over]) * (knee + (top - knee) * np.tanh((np.abs(out[over]) - knee) / (top - knee)))
    out[:, :n_of(0.0015)] *= np.linspace(0, 1, n_of(0.0015))
    fade = min(n_of(0.06), out.shape[1] // 3)
    out[:, -fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
    return out


def trophy_scene(rng):
    """An achievement: a coin-bright pickup climbing D-F#-A to the octave, with a small tap under it."""
    s = Scene(1.15)
    for i, f in enumerate((D5, Fs5, A5, D6)):
        last = i == 3
        s.add(bell(f, 0.9 if last else 0.35, 4.2 if last else 12), 0.06 * i, 0.3 if last else 0.22, -0.45 + i * 0.3)
        s.add(note(f, 0.8 if last else 0.14, 0.004, 4 if last else 18, ((1, 1.0), (2, 0.2))), 0.06 * i, 0.16 if last else 0.1)
    s.add(click(rng, 2600, 0.03, 1.4), 0, 0.35)
    s.add(thud(rng, D3, 0.14, 1.4, 0.6), 0.18, 0.2)
    s.add(sparkle(rng, 0.7, 9), 0.2, 0.07)
    return reverb(rng, s.mix, 0.6, 0.18, 7000)


def trophy_grand(rng):
    """A rare one, or many at once: a harp run into a G - D cadence that rings on."""
    s = Scene(1.66)
    for i, f in enumerate((D4, Fs4, A4, D5, E5, Fs5, A5)):
        s.add(note(f, 0.7, 0.003, 6, ((1, 1.0), (2, 0.35), (3, 0.12))), 0.035 * i, 0.1, -0.7 + i * 0.23)
    for f, side in ((G3, -0.3), (B3, 0.3), (D4, 0)):
        s.add(note(f, 0.4, 0.03, 3, start=side), 0.04, 0.12)
    s.add(thud(rng, D2, 0.5, 2.0, 1.1), 0.28, 0.5)
    for f, a, side in ((D3, 0.5, 0), (A3, 0.4, -0.3), (D4, 0.45, 0.25), (Fs4, 0.4, -0.4), (A4, 0.36, 0.4)):
        s.add(note(f, 1.6, 0.015, 2.2, start=side * 3) * np.array([[1 - side], [1 + side]]), 0.28, a * 0.2)
    for i, f in enumerate((D6, Fs6, A6, D6 * 2)):
        s.add(bell(f, 1.3, 3.6), 0.28 + i * 0.07, 0.12 - i * 0.015, -0.5 + i * 0.33)
    s.add(sparkle(rng, 1.3, 20), 0.34, 0.07)
    return reverb(rng, s.mix, 0.95, 0.24, 7000)


SOUNDS = {
    # name: (make, momentary loudness in LUFS)
    'pack': (pack, -18.0),
    'open': (opening, -17.0),
    'flip': (flip, -15.5),
    **{f'reroll{i + 1}': (lambda rng, i=i: reroll(rng, i), -21.0) for i in range(4)},
    'level': (level, -15.0),
    'tick': (tick, -27.0),
    'card': (card, -21.0),
    'finish': (finish_scene, -14.0),
    'stat': (stat, -24.0),
    'trophy': (trophy_scene, -18.0),
    'trophy2': (trophy_grand, -16.0),
    # appended, so the seeds above stay as they were
    'recap': (recap, -19.0),
    'turn': (turn, -29.0),
    'figure': (figure, -23.0),
    'rank': (rank, -24.0),
    'wrap': (wrap, -18.0),
}


def write_wav(path, stereo):
    data = (np.clip(stereo, -1, 1) * 32767).round().astype('<i2').T.tobytes()
    with wave.open(str(path), 'wb') as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes(data)


def main():
    wav_dir = Path(sys.argv[sys.argv.index('--wav') + 1]) if '--wav' in sys.argv else None
    OUT.mkdir(parents=True, exist_ok=True)
    if wav_dir:
        wav_dir.mkdir(parents=True, exist_ok=True)
    total = 0
    for seed, (name, (make, lufs)) in enumerate(SOUNDS.items()):
        out = finish(make(np.random.default_rng(2026 + seed)), lufs)
        raw = (np.clip(out, -1, 1) * 32767).round().astype('<i2').T.tobytes()
        target = OUT / f'{name}.ogg'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', 'pipe:0',
                        '-c:a', 'libvorbis', '-q:a', '4', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact',
                        str(target)], input=raw, check=True)
        if wav_dir:
            write_wav(wav_dir / f'{name}.wav', out)
        total += target.stat().st_size
        print(f'{name:8} {out.shape[1] / SR:5.2f} s  {loudness(out):6.1f} LUFS  peak {20 * np.log10(np.max(np.abs(out))):5.1f} dBFS  {target.stat().st_size / 1024:6.1f} KB')
    print(f'total {total / 1024:.0f} KB')


if __name__ == '__main__':
    main()
