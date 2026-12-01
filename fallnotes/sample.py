"""Per-frame sampling of everything the note detector needs.

For each frame:
  keys   (T, K, 3) mean BGR of each key's sampling patch - lit keys change colour
  above  (T, K, 3) mean BGR just above the hit line over each key - the falling
         bar itself; shows the gap between two consecutive notes of the same
         pitch even when the key highlight does not switch off in between
  band   (T, B)    median grey of each row in a band above the hit line
         (row 0 = top). Horizontal measure lines in the note field show up
         as a bright row moving down through the band
"""
from __future__ import annotations

import sys

import numpy as np

from .keyboard import Layout
from .video import iter_frames, probe

ABOVE_GAP = 6          # px above the hit line for the bar-presence patch
BAND = (220, 20)   # band from hit_y-220 to hit_y-20 (clear of the hit-line glow)


def sample(path: str, lay: Layout, t0: float = 0.0, t1: float | None = None,
           progress: bool = True) -> dict:
    info = probe(path)
    top = max(lay.hit_y - BAND[0], 0)
    bottom = max(k.sy1 for k in lay.keys) + 1
    ay0, ay1 = lay.hit_y - ABOVE_GAP - 4 - top, lay.hit_y - ABOVE_GAP - top
    b0, b1 = lay.hit_y - BAND[0] - top, lay.hit_y - BAND[1] - top
    nframes = int(((t1 or info.duration) - t0) * info.fps)

    times, keys, above, band = [], [], [], []
    for i, (t, strip) in enumerate(iter_frames(path, top, bottom, t0, t1)):
        s = strip.astype(np.float32)
        keys.append([s[k.sy0 - top:k.sy1 - top, k.sx0:k.sx1].mean(axis=(0, 1))
                     for k in lay.keys])
        above.append([s[ay0:ay1, k.sx0:k.sx1].mean(axis=(0, 1)) for k in lay.keys])
        band.append(np.median(s[b0:b1].mean(axis=2), axis=1))
        times.append(t)
        if progress and i % 300 == 0:
            print(f"\r  frame {i}/{nframes}", end="", file=sys.stderr, flush=True)
    if progress:
        print(file=sys.stderr)
    return dict(t=np.array(times), keys=np.array(keys, np.float32),
                above=np.array(above, np.float32), band=np.array(band, np.float32),
                band_top=lay.hit_y - BAND[0], fps=info.fps)
