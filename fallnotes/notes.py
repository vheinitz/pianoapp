"""Turn per-key colour time series into note events (onset, offset, pitch, hand)."""
from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from .keyboard import Layout, _runs


@dataclass
class Note:
    start: float     # seconds
    end: float
    midi: int
    hand: int        # 0 = right hand / upper staff, 1 = left hand / lower staff
    color: tuple     # BGR of the lit key, for diagnostics


def _hue_features(bgr: np.ndarray) -> np.ndarray:
    """Hue as a point on the unit circle (hue is circular), scaled by saturation."""
    hsv = cv2.cvtColor(bgr.reshape(-1, 1, 3).astype(np.uint8), cv2.COLOR_BGR2HSV).reshape(-1, 3)
    ang = hsv[:, 0].astype(np.float32) * (2 * np.pi / 180)
    sat = hsv[:, 1].astype(np.float32) / 255
    return np.stack([np.cos(ang) * sat, np.sin(ang) * sat], axis=1)


def scene_mask(d: dict, thr: float = 40.0, scene_frac: float = 0.3) -> np.ndarray:
    """Frames that show the keyboard scene.

    In title cards, intro and outro most keys look different from their rest
    colour at once; such frames (and a few around them, for cross-fades) are
    excluded.
    """
    K = d["keys"]
    dist = np.linalg.norm(K - np.median(K, axis=0), axis=2)
    bad = (dist > thr).mean(axis=1) >= scene_frac
    for s, n in _runs(bad.copy()):
        bad[max(s - 5, 0):s + n + 5] = True
    return ~bad


def detect(d: dict, lay: Layout, thr: float = 40.0, min_frames: int = 3,
           scene_frac: float = 0.3, split_midi: int = 60,
           hands: str = "color") -> list[Note]:
    """Detect lit keys.

    thr        colour distance (BGR, 0..441) from the key's rest colour that counts as lit
    min_frames shorter blips are discarded (fades, compression noise)
    scene_frac frames where more than this fraction of keys deviate are not
               part of the keyboard scene (intro, outro, title cards) and are ignored
    hands      'color' = split hands by highlight colour, 'pitch' = split at split_midi
    """
    K, t = d["keys"], d["t"]
    fps = float(d["fps"])
    dist = np.linalg.norm(K - np.median(K, axis=0), axis=2)
    lit = (dist > thr) & scene_mask(d, thr, scene_frac)[:, None]

    notes: list[Note] = []
    for i, k in enumerate(lay.keys):
        for s, n in _runs(lit[:, i]):
            if n < min_frames:
                continue
            col = np.median(K[s:s + n, i], axis=0)
            notes.append(Note(float(t[s]), float(t[s] + n / fps), k.midi, 0,
                              tuple(int(c) for c in col)))
    notes.sort(key=lambda n: (n.start, n.midi))
    if not notes:
        return notes

    if hands == "color" and len(notes) >= 4:
        f = _hue_features(np.array([n.color for n in notes]))
        crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 50, 1e-4)
        _, lab, cen = cv2.kmeans(f, 2, None, crit, 5, cv2.KMEANS_PP_CENTERS)
        lab = lab.ravel()
        # two genuinely different colours? otherwise fall back to pitch split
        if np.linalg.norm(cen[0] - cen[1]) > 0.3 and min(np.bincount(lab, minlength=2)) > 0:
            mean_pitch = [np.mean([n.midi for n, l in zip(notes, lab) if l == c]) for c in (0, 1)]
            left = int(np.argmin(mean_pitch))
            for n, l in zip(notes, lab):
                n.hand = 1 if l == left else 0
            return notes
    for n in notes:
        n.hand = 1 if n.midi < split_midi else 0
    return notes
