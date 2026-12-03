#!/usr/bin/env python3
"""Bakes the Film Sims 3D recipes (mods/film_sims/film_recipes_3d.py) into 33^3
sRGB lookup tables for the PWA: little-endian uint16 RGB, red fastest, then
green, then blue (the layout of a WebGL 3D texture), plus looks.json.

Same recipes and grid as apps/ios-a6400sync/tools/gen_looks.py, so the web app
and the iOS app render a Film Sim identically (up to 16-bit quantisation).

Our own extra films and Polaroid instant film (tools/extra_looks.py) are baked
the same way, in their own groups; see that file for how they were made.
Looks inspired by games, films and series (tools/screen_looks.py) follow them.

Third-party .cube LUTs with a redistributable licence (tools/cube_looks.py) are
downloaded and stored the same way; set CUBE_CACHE=<dir> to keep the downloads.

usage: python3 tools/gen_looks.py <path to bionz-x-research checkout>
"""
import json
import os
import sys
import urllib.request
from pathlib import Path

import numpy as np

repo = Path(sys.argv[1]).resolve()
out = Path(__file__).resolve().parents[1] / "public" / "looks"
sys.path[:0] = [str(repo / "mods/film_sims"), str(repo / "apps/lut-converter"), str(Path(__file__).resolve().parent)]
import film_recipes_3d as f  # noqa: E402
from extra_looks import EXTRA, IDS  # noqa: E402
from screen_looks import SCREEN_LOOKS, IDS as SCREEN_IDS  # noqa: E402
from cube_looks import CUBE_LOOKS, TWEAKS  # noqa: E402

IDS = {**IDS, **SCREEN_IDS}

N = 33
ax = np.linspace(0.0, 1.0, N)
b, g, r = np.meshgrid(ax, ax, ax, indexing="ij")          # r varies fastest
grid = np.stack([r, g, b], axis=-1)
recipes = [("Film Sims", f.RECIPES_3D[n], (0.0, 0.0, 0.0), (1.0, 1.0, 1.0))
           for n in f.list_recipes_3d() if not n.startswith("Stock")] + list(EXTRA) + list(SCREEN_LOOKS)
cube_groups = {c[2] for c in CUBE_LOOKS}
# A group's looks must be contiguous in the picker: downloaded films go first in
# their group, then our own recipes of that group.
entries = [("recipe", e) for e in recipes if e[0] not in cube_groups]
for grp in dict.fromkeys(c[2] for c in CUBE_LOOKS):
    entries += [("cube", c) for c in CUBE_LOOKS if c[2] == grp]
    entries += [("recipe", e) for e in recipes if e[0] == grp]


def fetch_cube(lid: str, src: dict) -> np.ndarray:
    """Downloads a .cube (cached in CUBE_CACHE if set) and returns it as N^3 x 3, red fastest."""
    cache = Path(os.environ["CUBE_CACHE"]) / f"{lid}.cube" if os.environ.get("CUBE_CACHE") else None
    if cache and cache.exists():
        text = cache.read_text()
    else:
        with urllib.request.urlopen(src["base"] + lid + ".cube", timeout=60) as resp:
            text = resp.read().decode()
        if cache:
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_text(text)
    size, rows = 0, []
    for line in text.splitlines():
        t = line.split()
        if not t or t[0].startswith("#") or t[0] == "TITLE":
            continue
        if t[0] == "LUT_3D_SIZE":
            size = int(t[1])
        elif t[0].startswith("DOMAIN_"):
            assert [float(v) for v in t[1:]] == ([0.0] * 3 if t[0] == "DOMAIN_MIN" else [1.0] * 3), line
        else:
            rows.append([float(v) for v in t])
    assert size == N and len(rows) == N ** 3, (lid, size, len(rows))
    return np.array(rows)


looks = []
for kind, e in entries:
    if kind == "cube":
        lid, name, group, src = e
        rgb = np.clip(fetch_cube(lid, src), 0.0, 1.0)
        if lid in TWEAKS:                      # our grade on top of theirs
            recipe, lift, gain = TWEAKS[lid]
            rgb = np.clip(f.evaluate_recipe_3d(rgb, recipe), 0.0, 1.0)
            rgb = np.clip(np.array(lift) + (np.array(gain) - np.array(lift)) * rgb, 0.0, 1.0)
        meta = {"id": lid, "name": name, "group": group, "size": N, "mono": False,
                "credit": f"{src['author']} · {src['license']}" + (" · доработан" if lid in TWEAKS else ""), "source": src["page"]}
    else:
        group, recipe, lift, gain = e
        rgb = np.clip(f.evaluate_recipe_3d(grid, recipe), 0.0, 1.0)
        lift, gain = np.array(lift), np.array(gain)
        rgb = np.clip(lift + (gain - lift) * rgb, 0.0, 1.0)
        lid = IDS.get(recipe.name) or recipe.name.lower().replace("&", "").replace(" ", "-")
        meta = {"id": lid, "name": recipe.name, "group": group, "size": N, "mono": bool(recipe.monochrome)}
    q = np.round(rgb * 65535.0).astype("<u2")
    (out / f"{lid}.lut").write_bytes(q.tobytes())
    looks.append(meta)
(out / "looks.json").write_text(json.dumps(looks, indent=1, ensure_ascii=False) + "\n")
print(len(looks), "looks ->", out)
