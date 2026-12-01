"""Locate the on-screen keyboard and assign a MIDI pitch to every key.

Pitch names are derived from the key pattern itself: the white key left of
the 2-black-key group is C. A reference key (user-supplied, or a heuristic)
only fixes the octave.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field

import cv2
import numpy as np

NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
WHITE_SEMI = [0, 2, 4, 5, 7, 9, 11]                 # C D E F G A B
BLACK_AFTER = [True, True, False, True, True, True, False]  # black key right of C..B?


def midi_name(m: int) -> str:
    return f"{NAMES[m % 12]}{m // 12 - 1}"


def parse_name(s: str) -> int:
    """'C4' -> 60, 'F#3' -> 54, 'Bb2' -> 46."""
    s = s.strip()
    letter = s[0].upper()
    rest = s[1:]
    acc = 0
    while rest and rest[0] in "#b":
        acc += 1 if rest[0] == "#" else -1
        rest = rest[1:]
    semi = WHITE_SEMI["CDEFGAB".index(letter)] + acc
    return (int(rest) + 1) * 12 + semi


@dataclass
class Key:
    midi: int
    black: bool
    x0: int
    x1: int
    sx0: int  # sampling patch
    sx1: int
    sy0: int
    sy1: int

    def __post_init__(self):  # numpy ints are not JSON-serialisable
        for f in ("midi", "x0", "x1", "sx0", "sx1", "sy0", "sy1"):
            setattr(self, f, int(getattr(self, f)))
        self.black = bool(self.black)

    @property
    def cx(self) -> float:
        return (self.x0 + self.x1) / 2


@dataclass
class Layout:
    hit_y: int          # where falling notes meet the keyboard (hit line)
    white_y: int        # row inside the white-only zone
    black_y: int        # row inside the black-key zone
    keys: list[Key] = field(default_factory=list)

    def to_dict(self):
        return asdict(self)

    @staticmethod
    def from_dict(d):
        lay = Layout(d["hit_y"], d["white_y"], d["black_y"])
        lay.keys = [Key(**k) for k in d["keys"]]
        return lay


def _runs(mask: np.ndarray):
    """(start, length) of True runs in a 1-D bool array."""
    m = np.concatenate([[False], mask, [False]]).astype(np.int8)
    d = np.diff(m)
    starts = np.where(d == 1)[0]
    ends = np.where(d == -1)[0]
    return list(zip(starts, ends - starts))


def find_zones(gray: np.ndarray, x0: int, x1: int):
    """Return (hit_y, white_zone_top, white_zone_bottom) from row statistics.

    White-only zone: rows that are bright almost everywhere. Above it the
    black-key zone, where rows are a bright/dark mix. The top of that mix is
    the hit line.
    """
    g = gray[:, x0:x1]
    bright = (g > 170).mean(axis=1)
    lower = gray.shape[0] // 3
    runs = [(s, n) for s, n in _runs(bright > 0.8) if s >= lower]
    if not runs:
        raise RuntimeError("no white-key zone found; calibrate manually")
    wz0, n = max(runs, key=lambda r: r[1])
    wz1 = wz0 + n
    y = wz0 - 1
    while y > 0 and 0.2 < bright[y] <= 0.8:
        y -= 1
    return y + 1, wz0, wz1


def detect(bg: np.ndarray, hit_y: int | None = None, white_y: int | None = None,
           black_y: int | None = None, x0: int = 0, x1: int | None = None,
           ref: tuple[float, str] | None = None) -> Layout:
    """Detect keys on a background frame (no key pressed).

    Manual values override the automatic ones: hit_y = hit line, white_y /
    black_y = scan rows, x0..x1 = horizontal keyboard extent, ref = (x, name)
    of one key to fix the octave.
    """
    gray = cv2.cvtColor(bg, cv2.COLOR_BGR2GRAY).astype(np.float32)
    x1 = gray.shape[1] if x1 is None else x1
    a_hit, wz0, wz1 = find_zones(gray, x0, x1)
    hit_y = a_hit if hit_y is None else hit_y
    if white_y is None:
        white_y = wz0 + (wz1 - wz0) // 3   # stay above key labels near the bottom
    if black_y is None:
        black_y = hit_y + (wz0 - hit_y) // 2

    # white keys: thin dark separators in the white-only row
    row = gray[max(white_y - 2, 0):white_y + 3, x0:x1].mean(axis=0)
    level = np.percentile(row, 90)
    seps = [s + n / 2 for s, n in _runs(row < 0.75 * level)]
    edges = [0.0] + seps + [float(x1 - x0)]
    segs = [(a, b) for a, b in zip(edges, edges[1:]) if b - a > 3]
    w = float(np.median([b - a for a, b in segs]))
    whites = [(a + x0, b + x0) for a, b in segs if b - a > 0.5 * w]

    # black keys: wide dark runs in the black-zone row
    brow = gray[black_y - 2:black_y + 3, x0:x1].mean(axis=0)
    blacks = [(s + x0, s + x0 + n) for s, n in _runs(brow < 0.4 * level)
              if 0.35 * w < n < 0.95 * w]

    # which white key has a black key on its right?
    after = [False] * len(whites)
    for b0, b1 in blacks:
        c = (b0 + b1) / 2
        i = int(np.argmin([abs(wb - c) for _, wb in whites]))
        if abs(whites[i][1] - c) < 0.35 * w:
            after[i] = True

    # fit the C-D-E-F-G-A-B pattern; the rightmost white key carries no info
    best = max(range(7), key=lambda o: sum(
        after[i] == BLACK_AFTER[(i + o) % 7] for i in range(len(whites) - 1)))
    letters = [(i + best) % 7 for i in range(len(whites))]

    # provisional octave: white 0 in octave 0, then shift via reference
    midis, octave = [], 0
    for i, li in enumerate(letters):
        if i > 0 and li == 0:
            octave += 1
        midis.append(12 * octave + WHITE_SEMI[li])

    keys: list[Key] = []
    ws0, ws1 = white_y - 3, white_y + 4
    bs0 = hit_y + int(0.45 * (wz0 - hit_y))
    bs1 = hit_y + int(0.75 * (wz0 - hit_y))
    for (a, b), m, li, has_black in zip(whites, midis, letters, after):
        q = (b - a) * 0.25
        keys.append(Key(int(m), False, int(a), int(b), int(a + q), int(b - q), ws0, ws1))
        if has_black:
            for b0, b1 in blacks:
                if abs(b - (b0 + b1) / 2) < 0.35 * w:
                    q = (b1 - b0) * 0.25
                    keys.append(Key(int(m) + 1, True, int(b0), int(b1),
                                    int(b0 + q), int(b1 - q), bs0, bs1))
                    break

    # octave: reference key, else 52 whites = 88-key piano starting at A0,
    # else the C closest to the middle is C4
    if ref is not None:
        rx, rname = ref
        k = min(keys, key=lambda k: (not (k.x0 <= rx < k.x1), k.black is False, abs(k.cx - rx)))
        shift = parse_name(rname) - k.midi
    elif len(whites) == 52:
        shift = 21 - keys[0].midi
    else:
        mid = (x0 + x1) / 2
        cs = [k for k in keys if k.midi % 12 == 0 and not k.black]
        c = min(cs, key=lambda k: abs(k.cx - mid))
        shift = 60 - c.midi
    if shift % 12 and ref is not None:
        raise ValueError(f"reference {ref[1]} conflicts with the detected key "
                         f"pattern (key there is a {NAMES[(k.midi) % 12]})")
    for k in keys:
        k.midi = int(k.midi + shift)
    keys.sort(key=lambda k: k.midi)
    return Layout(int(hit_y), int(white_y), int(black_y), keys)


def draw(img: np.ndarray, lay: Layout) -> np.ndarray:
    """Overlay of the detected layout, for checking the calibration."""
    out = img.copy()
    W = out.shape[1]
    cv2.line(out, (0, lay.hit_y), (W, lay.hit_y), (0, 0, 255), 2)
    cv2.line(out, (0, lay.white_y), (W, lay.white_y), (255, 0, 0), 1)
    cv2.line(out, (0, lay.black_y), (W, lay.black_y), (255, 0, 0), 1)
    for k in lay.keys:
        col = (0, 200, 255) if k.black else (0, 160, 0)
        cv2.rectangle(out, (k.sx0, k.sy0), (k.sx1, k.sy1), col, 2)
        if k.midi % 12 == 0 or k.black is False and k.midi % 12 == 5:
            cv2.putText(out, midi_name(k.midi), (k.x0 + 4, lay.hit_y - 8),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 255), 2)
    return out
