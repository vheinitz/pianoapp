"""fallnotes - transcribe falling-notes piano videos (Synthesia style) to MusicXML + MIDI.

  python3 -m fallnotes QUELLE ZIEL [options]

QUELLE is a video URL (anything yt-dlp can load, e.g. YouTube) or a local video
file; ZIEL is the output directory (created if missing). ZIEL receives only
<name>.mid and <name>.musicxml, name = video title unless --name is given.

Pipeline: background frame -> keyboard layout (auto or calibrated) ->
per-frame key colours -> lit-key segments = notes, hand by highlight colour
-> measure lines in the note field -> time map -> quantise -> export.

All temporary data (download, background, samples cache, layout preview) goes
to a fresh directory under /tmp that is deleted at the end (--keep keeps it).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from fractions import Fraction

import cv2
import numpy as np

from . import keyboard as kb
from . import notes as nt
from . import sample as sp
from . import score as sc
from . import timing as tm
from .video import background, probe


def log(*a):
    print(*a, file=sys.stderr)


def download(url: str, work: str) -> tuple[str, str]:
    """Fetch the video stream only (no audio needed) into work; return (path, title)."""
    if not shutil.which("yt-dlp"):
        raise SystemExit("yt-dlp not found - install it (pip install --user yt-dlp)")
    log("downloading video ...")
    # 1080p is plenty for key colours; the playlist/radio part of a watch URL is ignored
    # -4: over IPv6 yt-dlp hung forever at "Downloading webpage" (2026-12-01);
    # a JS runtime lets yt-dlp solve YouTube's challenges (else formats go missing)
    extra = ["--js-runtimes", "node"] if shutil.which("node") else []
    r = subprocess.run(["yt-dlp", "--force-ipv4", "--socket-timeout", "30", *extra,
                        "--no-playlist", "-q", "--no-warnings", "--no-simulate",
                        "-f", "bv*[height<=1080]/b[height<=1080]/bv*/b",
                        "-o", os.path.join(work, "video.%(ext)s"),
                        "--print", "title", "--print", "after_move:filepath", url],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit("download failed: " + (r.stderr.strip() or r.stdout.strip()))
    lines = [l for l in r.stdout.splitlines() if l.strip()]
    return lines[-1], lines[0]


def safe_name(s: str) -> str:
    s = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", s).strip(" .")
    return re.sub(r"\s+", " ", s)[:120] or "fallnotes"


def main(argv=None):
    p = argparse.ArgumentParser(prog="fallnotes", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("quelle", help="video URL or local video file")
    p.add_argument("ziel", help="output directory (created if missing)")
    p.add_argument("-n", "--name", help="output file name without extension (default: video title / file name)")
    p.add_argument("--keep", action="store_true", help="keep the temporary directory (prints its path)")
    g = p.add_argument_group("keyboard calibration")
    g.add_argument("--calibrate", action="store_true", help="open the calibration window")
    g.add_argument("--hit-y", type=int, help="y of the hit line / top edge of the keys (px)")
    g.add_argument("--x-range", help="horizontal keyboard extent 'x0:x1' (px)")
    g.add_argument("--ref", help="reference key 'NAME@X', e.g. C4@960 (fixes the octave)")
    g = p.add_argument_group("detection")
    g.add_argument("--start", type=float, default=0.0, help="start time (s)")
    g.add_argument("--end", type=float, help="end time (s)")
    g.add_argument("--thr", type=float, default=40.0, help="colour distance for a lit key")
    g.add_argument("--hands", choices=["color", "pitch"], default="color")
    g.add_argument("--split", default="C4", help="split point for --hands pitch (default C4)")
    g = p.add_argument_group("timing")
    g.add_argument("--meter", help="base time signature, e.g. 6/8 (default: guessed)")
    g.add_argument("--grid", type=int, help="grid steps per (typical) measure, e.g. 12, 16")
    g.add_argument("--bpm", type=float, help="quarter-note tempo; ignores measure lines")
    g.add_argument("--no-lines", action="store_true", help="do not use measure lines")
    g = p.add_argument_group("output")
    g.add_argument("--key", help="key signature, e.g. C, Eb, F#m (default: estimated)")
    g.add_argument("--title", help="work title (default: file name)")
    a = p.parse_args(argv)

    work = tempfile.mkdtemp(prefix="fallnotes-", dir="/tmp")
    try:
        return run(a, work)
    finally:
        if a.keep:
            log(f"temporary files kept in {work}")
        else:
            shutil.rmtree(work, ignore_errors=True)


def run(a, work: str) -> int:
    if re.match(r"^[a-z][a-z0-9+.-]*://", a.quelle, re.I):
        a.video, title0 = download(a.quelle, work)
    else:
        if not os.path.isfile(a.quelle):
            raise SystemExit(f"no such file: {a.quelle}")
        a.video, title0 = a.quelle, os.path.splitext(os.path.basename(a.quelle))[0]
    name = safe_name(a.name or title0)
    os.makedirs(a.ziel, exist_ok=True)
    stem = os.path.join(a.ziel, name)
    info = probe(a.video)
    log(f"video: {info.width}x{info.height} @ {info.fps:g} fps, {info.duration:.1f} s")

    # --- background
    bg_path = os.path.join(work, "background.png")
    if os.path.exists(bg_path):
        bg = cv2.imread(bg_path)
    else:
        log("building background frame (median of 30 frames) ...")
        bg = background(a.video, t0=max(a.start, info.duration * 0.05),
                        t1=min(a.end or info.duration, info.duration * 0.95))
        cv2.imwrite(bg_path, bg)

    # --- calibration: command line < interactive
    cal = dict(hit_y=None, x0=0, x1=None, ref=None)
    if a.hit_y is not None:
        cal["hit_y"] = a.hit_y
    if a.x_range:
        x0, x1 = a.x_range.split(":")
        cal["x0"], cal["x1"] = int(x0), int(x1)
    if a.ref:
        name, x = a.ref.split("@")
        cal["ref"] = [float(x), name]
    if a.calibrate:
        from . import calibrate
        res = calibrate.run(bg, cal)
        if res is None:
            log("calibration cancelled")
            return 1
        cal = res
        log("calibration: " + " ".join(
            ([f"--hit-y {cal['hit_y']}"] if cal["hit_y"] is not None else []) +
            ([f"--x-range {cal['x0']}:{cal['x1']}"] if cal["x1"] else []) +
            ([f"--ref {cal['ref'][1]}@{int(cal['ref'][0])}"] if cal["ref"] else []))
            + "   (give these options next time to skip the window)")
    lay = kb.detect(bg, hit_y=cal["hit_y"], x0=cal["x0"] or 0, x1=cal["x1"],
                    ref=tuple(cal["ref"]) if cal["ref"] else None)
    cv2.imwrite(os.path.join(work, "layout.png"), kb.draw(bg, lay))
    log(f"keyboard: {len(lay.keys)} keys {kb.midi_name(lay.keys[0].midi)}..{kb.midi_name(lay.keys[-1].midi)}, "
        f"hit line y={lay.hit_y}" + (f"  (check {os.path.join(work, 'layout.png')})" if a.keep else ""))

    # --- sampling (cached per layout and time range)
    h = hashlib.sha1(json.dumps([lay.to_dict(), a.start, a.end, info.duration]).encode()).hexdigest()[:12]
    cache = os.path.join(work, f"samples_{h}.npz")
    if os.path.exists(cache):
        d = dict(np.load(cache))
    else:
        log("sampling frames ...")
        d = sp.sample(a.video, lay, a.start, a.end)
        np.savez_compressed(cache, **d)

    # --- notes
    split = kb.parse_name(a.split)
    notes = nt.detect(d, lay, thr=a.thr, split_midi=split, hands=a.hands)
    if not notes:
        log("no notes found - check layout.png / try --calibrate or --thr")
        return 1
    log(f"notes: {len(notes)} (right hand {sum(n.hand == 0 for n in notes)}, "
        f"left hand {sum(n.hand == 1 for n in notes)})")
    onsets = np.array([n.start for n in notes])

    # --- timing
    lines = np.array([])
    if not a.no_lines and a.bpm is None:
        lines = tm.measure_lines(d, lay.hit_y, nt.scene_mask(d, a.thr))
        lines = lines[(lines > onsets.min() - 10) & (lines < max(n.end for n in notes) + 10)]
    if len(lines) >= 3:
        med = float(np.median(np.diff(lines)))
        frac = tm.position_in_measure(onsets, lines)
        if a.grid:
            n_grid, lag, rs = a.grid, *tm.choose_grid(frac, (a.grid,), 0)[1:]
        else:
            n_grid, lag, rs = tm.choose_grid(frac)
        meter = tm.parse_meter(a.meter) if a.meter else tm.guess_meter(frac - lag, n_grid)
        tmap = tm.TimeMap.from_lines(lines, meter)
        tmap.offset = -lag * med
        log(f"measure lines: {len(lines)}, typical measure {med:.3f} s; grid fit {rs}")
        log(f"grid: {n_grid} steps per measure, highlight lag {lag * med * 1000:+.0f} ms, "
            f"meter {meter}{'' if a.meter else ' (guessed; override with --meter)'}")
        changes = [(i + 1, str(m)) for i, m in enumerate(tmap.meters) if str(m) != str(meter)]
        if changes:
            log(f"time-signature changes (measure: meter): {changes}")
    else:
        meter = tm.parse_meter(a.meter) if a.meter else tm.Meter(4, 4)
        if a.bpm:
            bpm, phase = a.bpm, onsets.min()
        else:
            bpm, phase = tm.estimate_tempo(onsets)
            phase = onsets.min() - ((onsets.min() - phase) % (60 / bpm))
            log("no measure lines found - tempo estimated from onsets (check, or give --bpm)")
        n_grid = a.grid or int(round(meter.quarters * 4))   # 16ths by default
        tmap = tm.TimeMap.from_tempo(bpm, phase, meter, max(n.end for n in notes))
        log(f"tempo: quarter = {bpm:.1f}, meter {meter}, grid {n_grid} per measure")

    step_q = Fraction(meter.quarters).limit_denominator(64) / n_grid
    divisions, grid_div = step_q.denominator, step_q.numerator   # per quarter / per step
    q, meas = sc.quantise(notes, tmap, divisions, grid_div)
    qs = np.array([tmap.quarters(n.start) for n in notes]) * divisions / grid_div
    resid = np.abs(qs - np.round(qs))
    log(f"quantisation residual (grid steps): median {np.median(resid):.2f}, "
        f"90% {np.percentile(resid, 90):.2f}, max {resid.max():.2f}")

    key = sc.parse_key(a.key) if a.key else sc.estimate_key(notes)
    title = a.title or a.name or title0
    sc.write_musicxml(stem + ".musicxml", q, meas, divisions, key, title)
    sc.write_midi(stem + ".mid", q, meas, divisions, key)
    log(f"key: {key[0]} fifths {key[1]}{'' if a.key else ' (estimated; override with --key)'}")
    log(f"measures: {len(meas)}")
    print(stem + ".musicxml")
    print(stem + ".mid")
    return 0


if __name__ == "__main__":
    sys.exit(main())
