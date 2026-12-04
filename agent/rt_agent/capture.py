"""Screen capture and frame encoding.

Frames are encoded as JPEG. The first frame (and any frame where most of the
screen changed) is a keyframe: one JPEG of the whole screen. Otherwise only the
64x64 tiles that changed are sent, merged into horizontal strips.

Binary frame format (little-endian), relayed untouched to the browser:

  keyframe: u8 type=1 | u16 width | u16 height | jpeg bytes
  delta:    u8 type=2 | u16 width | u16 height | u16 count |
            count x ( u16 x | u16 y | u16 w | u16 h | u32 len | jpeg bytes )

width/height are the size of the encoded image (after scaling), x/y/w/h are in
that same scaled space.
"""

from __future__ import annotations

import io
import struct
import time
from dataclasses import dataclass

import numpy as np
from PIL import Image

FRAME_KEY = 1
FRAME_DELTA = 2
TILE = 64


@dataclass
class Monitor:
    index: int
    left: int
    top: int
    width: int
    height: int
    primary: bool = False

    def as_dict(self) -> dict:
        return {"index": self.index, "left": self.left, "top": self.top,
                "width": self.width, "height": self.height, "primary": self.primary}


class ScreenSource:
    """Real screen, via mss (Windows GDI/DXGI-free BitBlt, macOS CoreGraphics, Linux X11)."""

    def __init__(self) -> None:
        import mss  # imported here so the demo source works without a display

        self._sct = mss.mss()

    def monitors(self) -> list[Monitor]:
        mons = self._sct.monitors[1:]  # [0] is the union of all monitors
        return [Monitor(i, m["left"], m["top"], m["width"], m["height"], primary=(i == 0))
                for i, m in enumerate(mons)]

    def grab(self, mon: Monitor) -> np.ndarray:
        shot = self._sct.grab({"left": mon.left, "top": mon.top, "width": mon.width, "height": mon.height})
        # BGRA -> RGB
        arr = np.frombuffer(shot.bgra, dtype=np.uint8).reshape(shot.height, shot.width, 4)
        return arr[:, :, 2::-1]

    def close(self) -> None:
        self._sct.close()


class DemoSource:
    """Synthetic screen for testing without a display (--demo)."""

    def __init__(self, width: int = 1280, height: int = 720) -> None:
        self.w, self.h = width, height
        self.cursor = (width // 2, height // 2)
        self.typed = ""
        yy, xx = np.mgrid[0:height, 0:width]
        self.base = np.stack([(xx * 255 // width), (yy * 255 // height), np.full_like(xx, 140)], axis=-1).astype(np.uint8)

    def monitors(self) -> list[Monitor]:
        return [Monitor(0, 0, 0, self.w, self.h, primary=True)]

    def grab(self, mon: Monitor) -> np.ndarray:
        from PIL import ImageDraw

        img = Image.fromarray(self.base.copy())
        d = ImageDraw.Draw(img)
        d.rectangle([40, 40, 620, 150], fill=(20, 24, 40))
        d.text((60, 60), "RT demo screen", fill=(255, 255, 255))
        d.text((60, 85), time.strftime("%H:%M:%S"), fill=(120, 220, 160))
        d.text((60, 110), "typed: " + self.typed[-60:], fill=(255, 220, 120))
        x, y = self.cursor
        d.ellipse([x - 8, y - 8, x + 8, y + 8], outline=(255, 255, 255), width=3)
        return np.asarray(img)

    def close(self) -> None:
        pass


def _jpeg(arr: np.ndarray, quality: int) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="JPEG", quality=quality, optimize=False)
    return buf.getvalue()


class FrameEncoder:
    def __init__(self) -> None:
        self.prev: np.ndarray | None = None
        self.quality = 74  # sharper text; the console can still tune it down
        self.scale = 1.0

    def reset(self) -> None:
        self.prev = None

    def encode(self, frame: np.ndarray, force_key: bool = False) -> bytes | None:
        """Return the next binary message, or None if nothing changed."""
        if self.scale != 1.0:
            h, w = frame.shape[:2]
            img = Image.fromarray(np.ascontiguousarray(frame)).resize(
                (max(1, int(w * self.scale)), max(1, int(h * self.scale))), Image.BILINEAR)
            frame = np.asarray(img)
        frame = np.ascontiguousarray(frame)
        h, w = frame.shape[:2]

        if force_key or self.prev is None or self.prev.shape != frame.shape:
            self.prev = frame
            return struct.pack("<BHH", FRAME_KEY, w, h) + _jpeg(frame, self.quality)

        rows, cols = -(-h // TILE), -(-w // TILE)
        pad_h, pad_w = rows * TILE - h, cols * TILE - w
        diff = np.any(frame != self.prev, axis=2)
        if pad_h or pad_w:
            diff = np.pad(diff, ((0, pad_h), (0, pad_w)))
        dirty = diff.reshape(rows, TILE, cols, TILE).any(axis=(1, 3))
        n_dirty = int(dirty.sum())
        self.prev = frame
        if n_dirty == 0:
            return None
        if n_dirty > rows * cols * 0.5:
            return struct.pack("<BHH", FRAME_KEY, w, h) + _jpeg(frame, self.quality)

        parts: list[bytes] = []
        for r in range(rows):
            c = 0
            while c < cols:
                if not dirty[r, c]:
                    c += 1
                    continue
                start = c
                while c < cols and dirty[r, c]:
                    c += 1
                x, y = start * TILE, r * TILE
                tw, th = min(c * TILE, w) - x, min(y + TILE, h) - y
                data = _jpeg(frame[y:y + th, x:x + tw], self.quality)
                parts.append(struct.pack("<HHHHI", x, y, tw, th, len(data)) + data)
        return struct.pack("<BHHH", FRAME_DELTA, w, h, len(parts)) + b"".join(parts)
