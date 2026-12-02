"""Quantise notes and write MusicXML (partwise, one piano part, 2 staves) and MIDI.

Self-contained writers (no music21) so the tool needs only numpy, OpenCV and
ffmpeg.
"""
from __future__ import annotations

import struct
from dataclasses import dataclass
from fractions import Fraction
from xml.sax.saxutils import escape

import numpy as np

from .notes import Note
from .timing import Meter, TimeMap

SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

# Krumhansl-Kessler key profiles
KK_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
KK_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
FIFTHS_OF_MAJOR = {0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 5: -1, 10: -2, 3: -3, 8: -4, 1: -5}


@dataclass
class QNote:
    start: int      # divisions
    end: int
    midi: int
    staff: int      # 1 = upper (right hand), 2 = lower (left hand)


@dataclass
class Measure:
    start: int      # divisions
    length: int
    meter: Meter
    bpm: float      # quarter-note tempo


def estimate_key(notes: list[Note]) -> tuple[int, str]:
    """(fifths, mode) by Krumhansl-Schmuckler on duration-weighted pitch classes."""
    h = np.zeros(12)
    for n in notes:
        h[n.midi % 12] += n.end - n.start
    best = (-2.0, 0, "major")
    for tonic in range(12):
        for prof, mode in ((KK_MAJ, "major"), (KK_MIN, "minor")):
            r = np.corrcoef(h, np.roll(prof, tonic))[0, 1]
            if r > best[0]:
                best = (r, tonic, mode)
    _, tonic, mode = best
    rel_major = tonic if mode == "major" else (tonic + 3) % 12
    return FIFTHS_OF_MAJOR[rel_major], mode


def parse_key(s: str) -> tuple[int, str]:
    """'C', 'Eb', 'f#m' / 'F#minor' -> (fifths, mode)."""
    s = s.strip()
    minor = s.endswith("m") or s.lower().endswith("minor")
    root = s.rstrip("m").replace("minor", "").replace("major", "").strip()
    pc = SHARP.index(root[0].upper())
    for c in root[1:]:
        pc += 1 if c == "#" else -1 if c == "b" else 0
    pc %= 12
    rel = (pc + 3) % 12 if minor else pc
    return FIFTHS_OF_MAJOR[rel], "minor" if minor else "major"


def quantise(notes: list[Note], tmap: TimeMap, divisions: int, grid_div: int,
             split_midi: int | None = None) -> tuple[list[QNote], list[Measure]]:
    """Snap onsets and ends to the grid (grid_div divisions per step)."""
    q: list[QNote] = []
    for n in notes:
        s = int(round(float(tmap.quarters(n.start)) * divisions / grid_div)) * grid_div
        e = int(round(float(tmap.quarters(n.end)) * divisions / grid_div)) * grid_div
        e = max(e, s + grid_div)
        staff = 2 if n.hand == 1 else 1
        if split_midi is not None:
            staff = 2 if n.midi < split_midi else 1
        q.append(QNote(s, e, n.midi, staff))
    # the same key cannot sound twice at once: trim overlaps from rounding
    q.sort(key=lambda x: (x.midi, x.start))
    for a, b in zip(q, q[1:]):
        if a.midi == b.midi and a.end > b.start:
            a.end = max(b.start, a.start + 1)
    q = [x for x in q if x.end > x.start]
    q.sort(key=lambda x: (x.start, -x.midi))

    # measures from the time map, extended to cover all notes
    meas: list[Measure] = []
    for i, m in enumerate(tmap.meters):
        meas.append(Measure(int(round(tmap.kq[i] * divisions)),
                            int(round(m.quarters * divisions)), m, tmap.quarter_bpm(i)))
    first, last = meas[0], meas[-1]
    lo = min(x.start for x in q)
    while lo < meas[0].start:
        L = int(round(first.meter.quarters * divisions))
        meas.insert(0, Measure(meas[0].start - L, L, first.meter, first.bpm))
    hi = max(x.end for x in q)
    while hi > meas[-1].start + meas[-1].length:
        L = int(round(last.meter.quarters * divisions))
        meas.append(Measure(meas[-1].start + meas[-1].length, L, last.meter, last.bpm))
    # drop empty measures at both ends
    while len(meas) > 1 and not any(x.start < meas[0].start + meas[0].length for x in q):
        meas.pop(0)
    while len(meas) > 1 and not any(x.end > meas[-1].start for x in q):
        meas.pop()
    return q, meas


# ---------------------------------------------------------------- MusicXML

_TYPES = [(Fraction(4), "whole"), (Fraction(2), "half"), (Fraction(1), "quarter"),
          (Fraction(1, 2), "eighth"), (Fraction(1, 4), "16th"),
          (Fraction(1, 8), "32nd"), (Fraction(1, 16), "64th")]


def _note_values(dur_q: Fraction):
    """Split a duration (quarters) into notatable values: [(quarters, type, dots, tuplet)]."""
    out = []
    rest = dur_q
    while rest > 0:
        for base, name in _TYPES:
            if base * Fraction(3, 2) <= rest:
                out.append((base * Fraction(3, 2), name, 1, False))
                rest -= base * Fraction(3, 2)
                break
            if base <= rest:
                out.append((base, name, 0, False))
                rest -= base
                break
        else:
            # not binary: triplet value (3 in the time of 2)
            for base, name in _TYPES:
                v = base * Fraction(2, 3)
                if v <= rest:
                    out.append((v, name, 0, True))
                    rest -= v
                    break
            else:
                break   # below a 64th triplet: drop the remainder
    return out


def _pitch_xml(midi: int, flats: bool) -> str:
    name = (FLAT if flats else SHARP)[midi % 12]
    step, alter = name[0], {"#": 1, "b": -1}.get(name[1:2], 0)
    octave = midi // 12 - 1
    a = f"<alter>{alter}</alter>" if alter else ""
    return f"<pitch><step>{step}</step>{a}<octave>{octave}</octave></pitch>"


def _voices(segs):
    """Greedy voice assignment. segs: (start, end, midi, tie_in, tie_out).
    Notes with identical start and end form a chord."""
    chords = {}
    for s in segs:
        chords.setdefault((s[0], s[1]), []).append(s)
    order = sorted(chords.items(), key=lambda kv: (kv[0][0], -max(x[2] for x in kv[1])))
    voices: list[list] = []
    for (st, en), notes in order:
        for v in voices:
            if v[-1][1] <= st:
                v.append((st, en, sorted(notes, key=lambda x: x[2])))
                break
        else:
            voices.append([(st, en, sorted(notes, key=lambda x: x[2]))])
    return voices


def write_musicxml(path: str, q: list[QNote], meas: list[Measure], divisions: int,
                   key: tuple[int, str], title: str = "") -> None:
    flats = key[0] < 0
    L = []
    w = L.append
    w('<?xml version="1.0" encoding="UTF-8" standalone="no"?>')
    w('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" '
      '"http://www.musicxml.org/dtds/partwise.dtd">')
    w('<score-partwise version="4.0">')
    if title:
        w(f"<work><work-title>{escape(title)}</work-title></work>")
    w("<identification><encoding><software>fallnotes</software></encoding></identification>")
    w('<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>')
    w('<part id="P1">')
    prev_meter, prev_bpm, shown_bpm = None, None, None
    for mi, m in enumerate(meas):
        m0, m1 = m.start, m.start + m.length
        w(f'<measure number="{mi + 1}">')
        attrs = []
        if mi == 0:
            attrs.append(f"<divisions>{divisions}</divisions>")
            attrs.append(f"<key><fifths>{key[0]}</fifths><mode>{key[1]}</mode></key>")
        if prev_meter is None or (m.meter.num, m.meter.den) != (prev_meter.num, prev_meter.den):
            attrs.append(f"<time><beats>{m.meter.num}</beats><beat-type>{m.meter.den}</beat-type></time>")
        if mi == 0:
            attrs.append("<staves>2</staves>")
            attrs.append('<clef number="1"><sign>G</sign><line>2</line></clef>')
            attrs.append('<clef number="2"><sign>F</sign><line>4</line></clef>')
        if attrs:
            w("<attributes>" + "".join(attrs) + "</attributes>")
        # The player reads only MusicXML since 2026-12-02 ("MIDI als Laden aus Datei - das weg,
        # nur MusicXML bleibt"), so every measured tempo goes into <sound tempo> (playback
        # follows the video like the MIDI file); the printed metronome mark only on >4 % change.
        if prev_bpm is None or abs(m.bpm - prev_bpm) > 1e-3:
            mark = shown_bpm is None or abs(m.bpm - shown_bpm) / shown_bpm > 0.04
            if mark:
                shown_bpm = m.bpm
            w('<direction placement="above">'
              + (f'<direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>{round(m.bpm)}</per-minute>'
                 '</metronome></direction-type>' if mark else '<direction-type><words/></direction-type>')
              + f'<sound tempo="{m.bpm:.3f}"/></direction>')
            prev_bpm = m.bpm
        prev_meter = m.meter

        first_voice = True
        for staff in (1, 2):
            segs = []
            for n in q:
                if n.staff != staff or n.end <= m0 or n.start >= m1:
                    continue
                segs.append((max(n.start, m0), min(n.end, m1), n.midi,
                             n.start < m0, n.end > m1))
            voices = _voices(segs) or [[]]
            for vi, voice in enumerate(voices):
                vnum = vi + 1 + (staff - 1) * 4
                if not first_voice:
                    w(f"<backup><duration>{m.length}</duration></backup>")
                first_voice = False
                cur = m0
                events = list(voice)
                for st, en, notes in events + [(m1, m1, None)]:
                    if st > cur and (vi == 0 or notes is not None):
                        _emit_rest(w, st - cur, divisions, vnum, staff)
                    if notes is None:
                        break
                    _emit_chord(w, st, en, notes, divisions, vnum, staff, flats)
                    cur = en
                if vi > 0 and cur < m1:
                    w(f"<forward><duration>{m1 - cur}</duration></forward>")
        w("</measure>")
    w("</part>")
    w("</score-partwise>")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(L) + "\n")


def _emit_rest(w, dur, divisions, vnum, staff):
    for val, typ, dots, tup in _note_values(Fraction(dur, divisions)):
        d = int(val * divisions)
        w(f"<note><rest/><duration>{d}</duration><voice>{vnum}</voice>"
          f"<type>{typ}</type>{'<dot/>' * dots}{_tm(tup)}<staff>{staff}</staff></note>")


def _tm(tup: bool) -> str:
    return ("<time-modification><actual-notes>3</actual-notes>"
            "<normal-notes>2</normal-notes></time-modification>") if tup else ""


def _emit_chord(w, st, en, notes, divisions, vnum, staff, flats):
    parts = _note_values(Fraction(en - st, divisions))
    for pi, (val, typ, dots, tup) in enumerate(parts):
        d = int(val * divisions)
        for ni, (_, _, midi, tie_in, tie_out) in enumerate(notes):
            t_stop = tie_in if pi == 0 else True
            t_start = tie_out if pi == len(parts) - 1 else True
            ties = ("<tie type=\"stop\"/>" if t_stop else "") + ("<tie type=\"start\"/>" if t_start else "")
            tied = ("<tied type=\"stop\"/>" if t_stop else "") + ("<tied type=\"start\"/>" if t_start else "")
            w("<note>" + ("<chord/>" if ni else "") + _pitch_xml(midi, flats) +
              f"<duration>{d}</duration>{ties}<voice>{vnum}</voice><type>{typ}</type>"
              f"{'<dot/>' * dots}{_tm(tup)}<staff>{staff}</staff>"
              + (f"<notations>{tied}</notations>" if tied else "") + "</note>")


# ---------------------------------------------------------------- MIDI

def _vlq(n: int) -> bytes:
    out = [n & 0x7F]
    n >>= 7
    while n:
        out.append(0x80 | (n & 0x7F))
        n >>= 7
    return bytes(reversed(out))


def _track(events: list[tuple[int, bytes]]) -> bytes:
    events.sort(key=lambda e: (e[0], e[1][0] & 0xF0 == 0x90))   # offs before ons
    data, last = b"", 0
    for tick, msg in events:
        data += _vlq(tick - last) + msg
        last = tick
    data += b"\x00\xff\x2f\x00"
    return b"MTrk" + struct.pack(">I", len(data)) + data


def write_midi(path: str, q: list[QNote], meas: list[Measure], divisions: int,
               key: tuple[int, str] | None = None, tpq: int = 480) -> None:
    """Format-1 MIDI: conductor track (tempo/meter per measure) + one track per hand.
    Quantised positions with the measured tempo per measure, so playback
    follows the video and the bars line up in a DAW / notation program."""
    def tick(div):
        return int(round((div - meas[0].start) * tpq / divisions))

    cond, prev = [], None
    if key is not None:   # key signature, so players can spell accidentals
        cond.append((0, b"\xff\x59\x02" + bytes([key[0] & 0xFF, 1 if key[1] == "minor" else 0])))
    for m in meas:
        t = tick(m.start)
        if prev is None or (m.meter.num, m.meter.den) != (prev.meter.num, prev.meter.den):
            dd = {1: 0, 2: 1, 4: 2, 8: 3, 16: 4}.get(m.meter.den, 2)
            cond.append((t, b"\xff\x58\x04" + bytes([m.meter.num, dd, 24, 8])))
        if prev is None or abs(m.bpm - prev.bpm) > 1e-3:
            us = int(round(60_000_000 / m.bpm))
            cond.append((t, b"\xff\x51\x03" + us.to_bytes(3, "big")))
        prev = m
    tracks = [_track(cond)]
    for staff, ch, name in ((1, 0, b"Rechte Hand"), (2, 1, b"Linke Hand")):
        ev = [(0, b"\xff\x03" + _vlq(len(name)) + name)]
        for n in q:
            if n.staff == staff:
                ev.append((tick(n.start), bytes([0x90 | ch, n.midi, 80])))
                ev.append((tick(n.end), bytes([0x80 | ch, n.midi, 0])))
        tracks.append(_track(ev))
    with open(path, "wb") as f:
        f.write(b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), tpq))
        for tr in tracks:
            f.write(tr)
