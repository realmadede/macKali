#!/usr/bin/env python3
"""Generate macKali's original, open-licensed (CC0 / GPL-3.0) subtle desktop UI sound theme.

Produces crisp, warm, acoustic-inspired short WAV sounds in themes/sounds/macKali/stereo/
using pure stdlib math + wave (no external audio tools or proprietary files).
Run: python3 scripts/dev/gen-sounds.py
"""
import math
import random
import struct
import wave
from pathlib import Path

RATE = 22050
OUT_DIR = Path(__file__).resolve().parents[2] / "themes" / "sounds" / "macKali"
STEREO_DIR = OUT_DIR / "stereo"


def write_wav(name: str, samples):
    STEREO_DIR.mkdir(parents=True, exist_ok=True)
    path = STEREO_DIR / f"{name}.wav"
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(RATE)
        data = bytearray()
        for s in samples:
            v = max(-1.0, min(1.0, s))
            data += struct.pack("<h", int(v * 32767))
        wf.writeframes(bytes(data))


def env(t: float, attack: float, decay: float) -> float:
    if t < 0:
        return 0.0
    a = min(1.0, t / attack) if attack > 0 else 1.0
    return a * math.exp(-t / decay)


def synth_note(dur: float, partials, attack=0.004, decay=0.09, gain=0.42):
    n = int(RATE * dur)
    out = []
    for i in range(n):
        t = i / RATE
        e = env(t, attack, decay)
        val = sum(amp * math.sin(2 * math.pi * freq * t) for freq, amp in partials)
        out.append(val * e * gain)
    return out


def mix(tracks, dur: float):
    n = int(RATE * dur)
    buf = [0.0] * n
    for offset_s, samples in tracks:
        start = int(offset_s * RATE)
        for idx, s in enumerate(samples):
            pos = start + idx
            if 0 <= pos < n:
                buf[pos] += s
    return buf


def synth_shutter():
    # Crisp, brief mechanical two-click camera shutter
    rng = random.Random(42)
    n = int(RATE * 0.14)
    buf = []
    for i in range(n):
        t = i / RATE
        click1 = env(t, 0.001, 0.011) * (0.55 * rng.uniform(-1, 1) + 0.45 * math.sin(2 * math.pi * 1650 * t))
        click2 = env(t - 0.055, 0.001, 0.014) * (0.5 * rng.uniform(-1, 1) + 0.35 * math.sin(2 * math.pi * 1180 * t))
        buf.append((click1 + click2) * 0.42)
    return buf


def synth_trash():
    # Soft filtered paper/rustle sweep
    rng = random.Random(99)
    n = int(RATE * 0.28)
    buf = []
    prev = 0.0
    for i in range(n):
        t = i / RATE
        white = rng.uniform(-1.0, 1.0)
        # Simple low-pass smoothing + dual burst envelope
        prev = 0.68 * prev + 0.32 * white
        e = env(t, 0.015, 0.065) + 0.7 * env(t - 0.09, 0.012, 0.055)
        buf.append(prev * e * 0.35)
    return buf


def main():
    # Soft glassy tap/bell (alert, bell, dialog-information)
    tink = synth_note(0.24, [(1046.5, 0.65), (2093.0, 0.25), (3136.0, 0.1)], attack=0.003, decay=0.065, gain=0.38)
    for name in ("bell", "bell-window-system", "dialog-information", "dialog-question"):
        write_wav(name, tink)

    # Warm muted marimba thud (warning / error)
    warn = synth_note(0.22, [(330.0, 0.7), (660.0, 0.22), (990.0, 0.08)], attack=0.004, decay=0.055, gain=0.45)
    err = mix([
        (0.0, synth_note(0.16, [(220.0, 0.75), (330.0, 0.25)], attack=0.004, decay=0.045, gain=0.45)),
        (0.08, synth_note(0.18, [(185.0, 0.75), (277.5, 0.25)], attack=0.004, decay=0.055, gain=0.42)),
    ], 0.28)
    write_wav("dialog-warning", warn)
    write_wav("dialog-error", err)

    # Soft harmonic glass chime (timer / task complete)
    complete = mix([
        (0.0, synth_note(0.38, [(880.0, 0.55), (1760.0, 0.22), (2640.0, 0.08)], attack=0.005, decay=0.14, gain=0.36)),
        (0.075, synth_note(0.42, [(1318.5, 0.55), (2637.0, 0.2)], attack=0.005, decay=0.16, gain=0.34)),
    ], 0.52)
    write_wav("complete", complete)

    # Crisp two-note notification chime
    msg = mix([
        (0.0, synth_note(0.20, [(784.0, 0.65), (1568.0, 0.2)], attack=0.004, decay=0.065, gain=0.36)),
        (0.085, synth_note(0.28, [(1174.7, 0.65), (2349.3, 0.18)], attack=0.004, decay=0.095, gain=0.36)),
    ], 0.38)
    for name in ("message-new-instant", "message-new-email"):
        write_wav(name, msg)

    # Sent chime (gentle rising fifth)
    sent = mix([
        (0.0, synth_note(0.16, [(659.25, 0.6), (1318.5, 0.2)], attack=0.003, decay=0.05, gain=0.32)),
        (0.06, synth_note(0.22, [(987.77, 0.6), (1975.5, 0.18)], attack=0.003, decay=0.075, gain=0.32)),
    ], 0.30)
    write_wav("message-sent-email", sent)

    # Subtle volume pop
    vol = synth_note(0.08, [(587.33, 0.72), (1174.66, 0.18)], attack=0.002, decay=0.022, gain=0.34)
    write_wav("audio-volume-change", vol)

    # Device connected (ascending) / disconnected (descending)
    dev_in = mix([
        (0.0, synth_note(0.16, [(523.25, 0.65), (1046.5, 0.2)], attack=0.004, decay=0.055, gain=0.34)),
        (0.07, synth_note(0.22, [(783.99, 0.65), (1568.0, 0.2)], attack=0.004, decay=0.08, gain=0.34)),
    ], 0.30)
    dev_out = mix([
        (0.0, synth_note(0.16, [(783.99, 0.65), (1568.0, 0.2)], attack=0.004, decay=0.055, gain=0.32)),
        (0.07, synth_note(0.22, [(523.25, 0.65), (1046.5, 0.2)], attack=0.004, decay=0.08, gain=0.32)),
    ], 0.30)
    write_wav("device-added", dev_in)
    write_wav("device-removed", dev_out)

    # Screenshot shutter & trash empty
    shutter = synth_shutter()
    write_wav("screen-capture", shutter)
    write_wav("camera-shutter", shutter)
    write_wav("trash-empty", synth_trash())

    (OUT_DIR / "index.theme").write_text(
        "[Sound Theme]\n"
        "Name=macKali\n"
        "Comment=Original open-licensed subtle desktop UI sounds for macKali\n"
        "Inherits=freedesktop\n"
        "Directories=stereo\n\n"
        "[stereo]\n"
        "OutputProfile=stereo\n",
        encoding="utf-8",
    )
    print(f"Generated macKali open sound theme in {OUT_DIR}")


if __name__ == "__main__":
    main()
