#!/usr/bin/env python3
"""Bakes the Film Sims 3D recipes (mods/film_sims/film_recipes_3d.py) into 33^3
sRGB lookup tables for the PWA: little-endian uint16 RGB, red fastest, then
green, then blue (the layout of a WebGL 3D texture), plus looks.json.

Same recipes and grid as apps/ios-a6400sync/tools/gen_looks.py, so the web app
and the iOS app render a Film Sim identically (up to 16-bit quantisation).

Our own extra films and Polaroid instant film (tools/extra_looks.py) are baked
the same way, in their own groups; see that file for how they were made.
Looks inspired by games, films and series (tools/screen_looks.py) follow them.

usage: python3 tools/gen_looks.py <path to bionz-x-research checkout>
"""
import json
import sys
from pathlib import Path

import numpy as np

repo = Path(sys.argv[1]).resolve()
out = Path(__file__).resolve().parents[1] / "public" / "looks"
sys.path[:0] = [str(repo / "mods/film_sims"), str(repo / "apps/lut-converter"), str(Path(__file__).resolve().parent)]
import film_recipes_3d as f  # noqa: E402
from extra_looks import EXTRA, IDS  # noqa: E402
from screen_looks import SCREEN_LOOKS, IDS as SCREEN_IDS  # noqa: E402

IDS = {**IDS, **SCREEN_IDS}

N = 33
ax = np.linspace(0.0, 1.0, N)
b, g, r = np.meshgrid(ax, ax, ax, indexing="ij")          # r varies fastest
grid = np.stack([r, g, b], axis=-1)
entries = [("Film Sims", f.RECIPES_3D[n], (0.0, 0.0, 0.0), (1.0, 1.0, 1.0))
           for n in f.list_recipes_3d() if not n.startswith("Stock")] + list(EXTRA) + list(SCREEN_LOOKS)
looks = []
for group, recipe, lift, gain in entries:
    rgb = np.clip(f.evaluate_recipe_3d(grid, recipe), 0.0, 1.0)
    lift, gain = np.array(lift), np.array(gain)
    rgb = np.clip(lift + (gain - lift) * rgb, 0.0, 1.0)
    q = np.round(rgb * 65535.0).astype("<u2")
    lid = IDS.get(recipe.name) or recipe.name.lower().replace("&", "").replace(" ", "-")
    (out / f"{lid}.lut").write_bytes(q.tobytes())
    looks.append({"id": lid, "name": recipe.name, "group": group, "size": N, "mono": bool(recipe.monochrome)})
(out / "looks.json").write_text(json.dumps(looks, indent=1, ensure_ascii=False) + "\n")
print(len(looks), "looks ->", out)
