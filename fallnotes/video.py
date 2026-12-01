"""Video access via an ffmpeg pipe.

OpenCV's bundled FFmpeg often cannot decode AV1 (YouTube's 1080p default),
so all decoding goes through the ffmpeg CLI, which handles every codec the
system ffmpeg supports.
"""
from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass

import numpy as np


@dataclass
class VideoInfo:
    width: int
    height: int
    fps: float
    duration: float


def probe(path: str) -> VideoInfo:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=width,height,r_frame_rate:format=duration",
         "-of", "json", path],
        check=True, capture_output=True, text=True).stdout
    d = json.loads(out)
    s = d["streams"][0]
    num, den = s["r_frame_rate"].split("/")
    return VideoInfo(int(s["width"]), int(s["height"]),
                     float(num) / float(den), float(d["format"]["duration"]))


def grab(path: str, t: float) -> np.ndarray:
    """One full BGR frame at time t (seconds)."""
    info = probe(path)
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", f"{t:.3f}", "-i", path,
         "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"],
        check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(info.height, info.width, 3)


def background(path: str, n: int = 30, t0: float | None = None,
               t1: float | None = None) -> np.ndarray:
    """Per-pixel median over n frames spread across the video.

    Any single key is pressed only a small fraction of the time, so the
    median shows the keyboard with no key lit - the reference for detecting
    key positions and their rest colour.
    """
    info = probe(path)
    t0 = info.duration * 0.05 if t0 is None else t0
    t1 = info.duration * 0.95 if t1 is None else t1
    frames = [grab(path, t) for t in np.linspace(t0, t1, n)]
    return np.median(np.stack(frames), axis=0).astype(np.uint8)


def iter_frames(path: str, y0: int, y1: int, t0: float = 0.0,
                t1: float | None = None):
    """Yield (time, BGR strip rows y0..y1) for every frame in [t0, t1]."""
    info = probe(path)
    h = y1 - y0
    cmd = ["ffmpeg", "-v", "error"]
    if t0 > 0:
        cmd += ["-ss", f"{t0:.3f}"]
    cmd += ["-i", path]
    if t1 is not None:
        cmd += ["-t", f"{t1 - t0:.3f}"]
    cmd += ["-vf", f"crop={info.width}:{h}:0:{y0}",
            "-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    size = info.width * h * 3
    i = 0
    try:
        while True:
            buf = proc.stdout.read(size)
            if len(buf) < size:
                break
            yield t0 + i / info.fps, np.frombuffer(buf, np.uint8).reshape(h, info.width, 3)
            i += 1
    finally:
        proc.stdout.close()
        proc.kill()
        proc.wait()
