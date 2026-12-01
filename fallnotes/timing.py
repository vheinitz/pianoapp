"""Map seconds to musical time (quarter notes).

Preferred source: horizontal measure lines in the note field. Each line moves
down at constant scroll speed; extrapolating its track to the hit line gives
the time the barline is "played". Between two barlines time is mapped
linearly, so tempo changes and ritardandi are followed measure by measure.
A measure whose length differs from the typical one (e.g. 1/2 or 3/2 of it)
is taken as a time-signature change, not as a tempo change - videos made from
a score show such measures (seen: bar 55 at half length in a 6/8 piece).

Fallback: a constant tempo, given by the user or estimated from the onsets.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .keyboard import _runs


def measure_lines(d: dict, hit_y: int, valid: np.ndarray | None = None,
                  min_excess: float = 5.0, min_track: int = 5) -> np.ndarray:
    """Times (s) at which horizontal lines cross the hit line.

    valid: optional per-frame mask (keyboard scene); lines seen outside it
    (title cards) are ignored.
    """
    B, t = d["band"], d["t"]
    band_top = int(d["band_top"])
    D = B - np.median(B, axis=0)
    peak = D.max(axis=1)
    r = np.clip(D.argmax(axis=1), 1, D.shape[1] - 2)
    idx = np.arange(len(r))
    a, b, c = D[idx, r - 1], D[idx, r], D[idx, r + 1]
    den = a - 2 * b + c
    safe = np.where(np.abs(den) > 1e-6, den, 1.0)
    pos = r + np.where(np.abs(den) > 1e-6, 0.5 * (a - c) / safe, 0.0)  # sub-pixel

    have = peak > min_excess
    if valid is not None:
        have &= valid
    tracks = []
    for s, n in _runs(have):
        tt, yy = t[s:s + n], pos[s:s + n]
        cut = np.where(np.diff(yy) < -5)[0] + 1   # next line entered the band
        for seg_t, seg_y in zip(np.split(tt, cut), np.split(yy, cut)):
            if len(seg_t) >= min_track:
                tracks.append((seg_t, seg_y))
    if not tracks:
        return np.array([])
    v = float(np.median([np.polyfit(tt, yy, 1)[0] for tt, yy in tracks]))  # px/s
    if v <= 0:
        return np.array([])
    y_hit = hit_y - band_top
    hits = np.array(sorted(float(np.median(tt + (y_hit - yy) / v)) for tt, yy in tracks))
    # merge duplicates (a line split into two tracks)
    out = [hits[0]]
    for x in hits[1:]:
        if x - out[-1] > 0.1:
            out.append(x)
    return np.array(out)


@dataclass
class Meter:
    num: int
    den: int

    @property
    def quarters(self) -> float:
        return self.num * 4 / self.den

    def __str__(self):
        return f"{self.num}/{self.den}"


def parse_meter(s: str) -> Meter:
    a, b = s.split("/")
    return Meter(int(a), int(b))


class TimeMap:
    """Piecewise-linear seconds <-> quarter notes, plus the measure list.

    knots_t[i] is the time of barline i, knots_q[i] its position in quarters
    (barline 0 = quarter 0). Before the first / after the last barline the
    nearest measure's tempo is extrapolated.
    """

    def __init__(self, knots_t, knots_q, meters: list[Meter], offset: float = 0.0):
        self.kt = np.asarray(knots_t, float)
        self.kq = np.asarray(knots_q, float)
        self.meters = meters          # meter of measure i (between knot i and i+1)
        self.offset = offset          # seconds added to note times before mapping

    @staticmethod
    def from_lines(lines: np.ndarray, base: Meter) -> "TimeMap":
        """Measure lengths: typical interval = base meter; others rounded to
        whole denominator units (6/8 piece: 1/2 interval -> 3/8)."""
        lines = np.asarray(lines, float)
        dl = np.diff(lines)
        med = float(np.median(dl))
        kq, meters = [0.0], []
        for x in dl:
            units = max(1, int(round(x / med * base.num)))
            m = Meter(units, base.den)
            meters.append(m)
            kq.append(kq[-1] + m.quarters)
        return TimeMap(lines, kq, meters)

    @staticmethod
    def from_tempo(bpm: float, t0: float, base: Meter, t_end: float) -> "TimeMap":
        """Constant tempo (quarter = bpm), first barline at t0."""
        spm = 60.0 / bpm * base.quarters
        n = int(np.ceil((t_end - t0) / spm)) + 1
        kt = t0 + spm * np.arange(n + 1)
        return TimeMap(kt, base.quarters * np.arange(n + 1), [base] * n)

    def quarters(self, t) -> np.ndarray:
        t = np.asarray(t, float) + self.offset
        kt, kq = self.kt, self.kq
        q = np.interp(t, kt, kq)
        s0 = (kq[1] - kq[0]) / (kt[1] - kt[0])
        s1 = (kq[-1] - kq[-2]) / (kt[-1] - kt[-2])
        q = np.where(t < kt[0], kq[0] + (t - kt[0]) * s0, q)
        return np.where(t > kt[-1], kq[-1] + (t - kt[-1]) * s1, q)

    def seconds(self, q) -> np.ndarray:
        q = np.asarray(q, float)
        kt, kq = self.kt, self.kq
        t = np.interp(q, kq, kt)
        s0 = (kt[1] - kt[0]) / (kq[1] - kq[0])
        s1 = (kt[-1] - kt[-2]) / (kq[-1] - kq[-2])
        t = np.where(q < kq[0], kt[0] + (q - kq[0]) * s0, t)
        t = np.where(q > kq[-1], kt[-1] + (q - kq[-1]) * s1, t)
        return t - self.offset

    def quarter_bpm(self, i: int) -> float:
        i = min(max(i, 0), len(self.meters) - 1)
        return 60.0 * (self.kq[i + 1] - self.kq[i]) / (self.kt[i + 1] - self.kt[i])


def position_in_measure(onsets: np.ndarray, lines: np.ndarray) -> np.ndarray:
    """Onset position relative to the preceding barline, in units of the
    typical measure length (robust to the odd short/long measure)."""
    med = float(np.median(np.diff(lines)))
    i = np.clip(np.searchsorted(lines, onsets) - 1, 0, len(lines) - 1)
    return (onsets - lines[i]) / med


def choose_grid(frac: np.ndarray, candidates=(4, 6, 8, 12, 16, 24, 32),
                min_r: float = 0.8) -> tuple[int, float, dict]:
    """Coarsest subdivision n of the measure that the onsets fit, and the phase.

    For each n the onset phases 2*pi*frac*n are averaged on the unit circle;
    the resultant length R (1 = all onsets exactly on the grid) measures fit,
    its angle the constant lag between highlight and barline. Returns
    (n, lag_as_measure_fraction, {n: R}).
    """
    rs = {}
    for n in candidates:
        rs[n] = np.exp(2j * np.pi * frac * n).mean()
    for n in candidates:
        if abs(rs[n]) >= min_r:
            break
    else:
        n = max(candidates, key=lambda k: abs(rs[k]))
    lag = np.angle(rs[n]) / (2 * np.pi) / n
    return n, float(lag), {k: round(float(abs(v)), 3) for k, v in rs.items()}


def guess_meter(frac: np.ndarray, n: int) -> Meter:
    """Guess the base meter from where onsets concentrate within the measure."""
    slot = np.round(frac * n).astype(int) % n
    h = np.bincount(slot, minlength=n).astype(float)
    if n % 3 == 0 and n % 2 == 0:
        # compound duple (6/8: accents at 0 and n/2) vs simple triple (3/4: 0, n/3, 2n/3)
        six8 = h[n // 2]
        three4 = (h[n // 3] + h[2 * n // 3]) / 2
        return Meter(6, 8) if six8 >= three4 else Meter(3, 4)
    if n % 3 == 0:
        return Meter(3, 4)
    return Meter(4, 4)


def estimate_tempo(onsets: np.ndarray, lo: float = 50, hi: float = 180) -> tuple[float, float]:
    """(bpm, t of a beat) maximising how well onsets fit a quarter/eighth grid.

    Circular statistics per candidate tempo; the eighth grid is weighted less
    because a finer grid always fits at least as well.
    """
    on = np.unique(np.round(np.asarray(onsets), 3))
    best = (0.0, lo, 0.0)
    for bpm in np.arange(lo, hi, 0.05):
        q = 60.0 / bpm
        z8 = np.exp(2j * np.pi * on / (q / 2)).mean()
        z4 = np.exp(2j * np.pi * on / q).mean()
        score = abs(z8) * 0.5 + abs(z4)
        if score > best[0]:
            best = (score, bpm, (np.angle(z4) % (2 * np.pi)) / (2 * np.pi) * q)
    _, bpm, phase = best
    return float(bpm), float(phase)
