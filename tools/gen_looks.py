#!/usr/bin/env python3
"""Bakes the Film Sims 3D recipes (mods/film_sims/film_recipes_3d.py) into 33^3
sRGB lookup tables for the PWA: little-endian uint16 RGB, red fastest, then
green, then blue (the layout of a WebGL 3D texture), plus looks.json.

Same recipes and grid as apps/ios-a6400sync/tools/gen_looks.py, so the web app
and the iOS app render a Film Sim identically (up to 16-bit quantisation).

usage: python3 tools/gen_looks.py <path to bionz-x-research checkout>
"""
import json
import sys
from pathlib import Path

import numpy as np

repo = Path(sys.argv[1]).resolve()
out = Path(__file__).resolve().parents[1] / "looks"
sys.path[:0] = [str(repo / "mods/film_sims"), str(repo / "apps/lut-converter")]
import film_recipes_3d as f  # noqa: E402

N = 33
ax = np.linspace(0.0, 1.0, N)
b, g, r = np.meshgrid(ax, ax, ax, indexing="ij")          # r varies fastest
grid = np.stack([r, g, b], axis=-1)
looks = []
for name in f.list_recipes_3d():
    if name.startswith("Stock"):
        continue
    rgb = np.clip(f.evaluate_recipe_3d(grid, f.RECIPES_3D[name]), 0.0, 1.0)
    q = np.round(rgb * 65535.0).astype("<u2")
    lid = name.lower().replace(" ", "-")
    (out / f"{lid}.lut").write_bytes(q.tobytes())
    looks.append({"id": lid, "name": name, "size": N, "mono": bool(f.RECIPES_3D[name].monochrome)})
(out / "looks.json").write_text(json.dumps(looks, indent=1, ensure_ascii=False) + "\n")
print(len(looks), "looks ->", out)
