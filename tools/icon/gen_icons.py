#!/usr/bin/env python3
"""Generates the app icons in public/icons/ from tools/icon/frame-glass.png.

The glass film frame is cut out of the source (without its own rounded-square
outline: iOS and Android apply that mask themselves), placed on a dark navy
background with a Pantone 279 C (#418FDE) glow, and a before/after picture
(warm film tone / cool original, split diagonally) is put in its window.

    python3 tools/icon/gen_icons.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "public" / "icons"
W = 1024
ACCENT = np.array([65, 143, 222])  # Pantone 279 C


def background() -> Image.Image:
    t = np.linspace(0, 1, W)[:, None, None]
    arr = np.array([27, 42, 68]) * (1 - t) + np.array([7, 9, 13]) * t
    arr = np.broadcast_to(arr, (W, W, 3)).copy()
    yy, xx = np.mgrid[0:W, 0:W]
    d = np.sqrt((xx - 512) ** 2 + (yy - 480) ** 2) / (W * 0.6)
    glow = (np.clip(1 - d, 0, 1) ** 1.6)[..., None] * 0.55
    arr = arr * (1 - glow) + ACCENT * glow
    return Image.fromarray(arr.astype("uint8")).convert("RGBA")


def gradient(h: int, w: int, top, bottom) -> np.ndarray:
    t = np.linspace(0, 1, h)[:, None, None]
    return np.broadcast_to(np.array(top) * (1 - t) + np.array(bottom) * t, (h, w, 3))


def frame() -> Image.Image:
    src = Image.open(HERE / "frame-glass.png").convert("RGBA")
    fr = np.array(src.crop((160, 290, 1095, 980)))  # the film frame, no outer outline
    fr[..., 3][fr[..., 3] < 70] = 0                 # drop the faint noisy glow
    return Image.fromarray(fr)


WINDOW = (150, 75, 782, 622)  # the frame's window, in frame() pixels


def icon(width_frac: float) -> Image.Image:
    fr = frame()
    s = width_frac * W / fr.width
    fr = fr.resize((round(fr.width * s), round(fr.height * s)), Image.LANCZOS)
    ox, oy = (W - fr.width) // 2, (W - fr.height) // 2
    x0, y0, x1, y1 = (round(v * s) for v in WINDOW)
    h, w = y1 - y0, x1 - x0
    warm = gradient(h, w, (249, 200, 138), (180, 88, 46))
    cool = gradient(h, w, (191, 224, 255), (23, 58, 102))
    yy, xx = np.mgrid[0:h, 0:w]
    rgb = np.where(((xx / w + yy / h) > 1)[..., None], cool, warm).astype("uint8")
    photo = Image.fromarray(rgb).convert("RGBA")
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=round(22 * s), fill=235)
    photo.putalpha(mask)
    im = background()
    im.alpha_composite(photo, (ox + x0, oy + y0))
    im.alpha_composite(fr, (ox, oy))
    return im.convert("RGB")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    full = icon(0.82)
    maskable = icon(0.66)  # fits the maskable safe zone (circle of 80% diameter)
    for name, im, size in [
        ("icon-192.png", full, 192),
        ("icon-512.png", full, 512),
        ("icon-maskable-192.png", maskable, 192),
        ("icon-maskable-512.png", maskable, 512),
        ("apple-touch-icon.png", full, 180),
        ("favicon-32.png", full, 32),
    ]:
        im.resize((size, size), Image.LANCZOS).save(OUT / name, optimize=True)
        print(OUT / name)


if __name__ == "__main__":
    main()
