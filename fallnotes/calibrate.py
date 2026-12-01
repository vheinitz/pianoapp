"""Interactive calibration window (OpenCV highgui).

  left drag   draw the hit line (top edge of the keys). Its height sets the
              hit line; if it spans more than 20 % of the width, its ends
              also limit the keyboard's horizontal extent.
  right click on a key, then type its name (C4, F#3, Bb2) + Enter:
              reference key that fixes the octave
  a           back to fully automatic detection
  Enter / s   accept      Esc / q   cancel
"""
from __future__ import annotations

import cv2
import numpy as np

from . import keyboard as kb

WIN = "fallnotes calibration"


def run(bg: np.ndarray, init: dict | None = None) -> dict | None:
    """Return the calibration dict (hit_y, x0, x1, ref) or None if cancelled."""
    H, W = bg.shape[:2]
    scale = min(1.0, 1600 / W, 900 / H)
    st = dict(hit_y=None, x0=0, x1=None, ref=None)
    if init:
        st.update({k: init.get(k) for k in st if k in init})
        st["x0"] = st["x0"] or 0
    ui = dict(drag=None, cur=None, typing=None, msg="", lay=None)

    def redetect():
        try:
            ui["lay"] = kb.detect(bg, hit_y=st["hit_y"], x0=st["x0"], x1=st["x1"],
                                  ref=tuple(st["ref"]) if st["ref"] else None)
            ui["msg"] = (f"{len(ui['lay'].keys)} keys, "
                         f"{kb.midi_name(ui['lay'].keys[0].midi)}..{kb.midi_name(ui['lay'].keys[-1].midi)}")
        except Exception as e:  # show, keep the window usable
            ui["lay"] = None
            ui["msg"] = f"detection failed: {e}"

    def on_mouse(ev, x, y, flags, _):
        X, Y = int(x / scale), int(y / scale)
        if ev == cv2.EVENT_LBUTTONDOWN:
            ui["drag"] = (X, Y)
            ui["cur"] = (X, Y)
        elif ev == cv2.EVENT_MOUSEMOVE and ui["drag"]:
            ui["cur"] = (X, Y)
        elif ev == cv2.EVENT_LBUTTONUP and ui["drag"]:
            (xa, ya), (xb, yb) = ui["drag"], (X, Y)
            st["hit_y"] = int(round((ya + yb) / 2))
            if abs(xb - xa) > 0.2 * W:
                st["x0"], st["x1"] = sorted((max(0, xa), min(W, xb)))
            ui["drag"] = None
            redetect()
        elif ev == cv2.EVENT_RBUTTONDOWN:
            ui["typing"] = dict(x=X, text="")

    redetect()
    cv2.namedWindow(WIN, cv2.WINDOW_AUTOSIZE)
    cv2.setMouseCallback(WIN, on_mouse)
    try:
        while True:
            img = kb.draw(bg, ui["lay"]) if ui["lay"] else bg.copy()
            if ui["drag"] and ui["cur"]:
                cv2.line(img, ui["drag"], ui["cur"], (255, 0, 255), 3)
            if st["ref"]:
                cv2.circle(img, (int(st["ref"][0]), H - 30), 12, (255, 0, 255), 3)
            img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
            lines = ["left drag: hit line / key range   right click: reference key   "
                     "a: auto   Enter: accept   Esc: cancel", ui["msg"]]
            if ui["typing"] is not None:
                lines.append(f"reference key name: {ui['typing']['text']}_")
            for i, s in enumerate(lines):
                cv2.putText(img, s, (10, 28 + 26 * i), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 0, 0), 4)
                cv2.putText(img, s, (10, 28 + 26 * i), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 1)
            cv2.imshow(WIN, img)
            k = cv2.waitKey(30)
            if cv2.getWindowProperty(WIN, cv2.WND_PROP_VISIBLE) < 1:
                return None
            if k < 0:
                continue
            k &= 0xFF
            if ui["typing"] is not None:
                if k in (13, 10):
                    name = ui["typing"]["text"]
                    try:
                        kb.parse_name(name)
                        st["ref"] = [ui["typing"]["x"], name]
                        redetect()
                    except Exception:
                        ui["msg"] = f"not a note name: {name!r}"
                    ui["typing"] = None
                elif k == 27:
                    ui["typing"] = None
                elif k == 8:
                    ui["typing"]["text"] = ui["typing"]["text"][:-1]
                elif 32 < k < 127:
                    ui["typing"]["text"] += chr(k)
                continue
            if k in (13, 10, ord("s")):
                if ui["lay"] is None:
                    continue
                return dict(st)
            if k in (27, ord("q")):
                return None
            if k == ord("a"):
                st.update(hit_y=None, x0=0, x1=None, ref=None)
                redetect()
    finally:
        cv2.destroyWindow(WIN)
        cv2.waitKey(1)
