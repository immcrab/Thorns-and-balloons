#!/usr/bin/env python3
"""Build the unofficial mirrored levels for Thorn and Balloons.

Levels 91-180: horizontal mirror of original levels 1-90.
Levels 181-190: horizontal mirror of original levels 1-10 with one balloon removed.

Each level is emitted as its own self-contained page:

    <prefix>unofficial/<n>/index.html   the level page (marked UNOFFICIAL)
    <prefix>unofficial/<n>/data.json    game data with that level as the start layout
    <prefix>unofficial.html             picker listing every unofficial level

Asset paths inside every data.json are rewritten to absolute <prefix> URLs so a
level can live in its own directory without a service worker or build step.

Usage: python3 tools/unofficial-levels.py . . 100 /
       python3 tools/unofficial-levels.py . _verify 1 /_verify/
"""
import copy
import json
import math
import random
import re
import subprocess
import sys
from pathlib import Path

PI = math.pi
ASSET_DIRS = ("images/", "media/", "icons/", "fonts/")


def load_original(repo: Path) -> dict:
    raw = subprocess.check_output(["git", "-C", str(repo), "show", "HEAD:data.json"])
    return json.loads(raw)


def mirror_layout(layout: dict, new_name: str) -> dict:
    lay = copy.deepcopy(layout)
    lay[0] = new_name
    lay[8] = random.randint(100000000000000, 999999999999999)
    for layer in lay[9]:
        if layer[0] != "game":
            continue
        for inst in layer[14]:
            v = inst[0]
            x, w, ang, hx = v[0], v[3], v[6], v[8]
            v[0] = 1920 - x + 2 * hx * w - w
            v[6] = PI - ang
    return lay


def drop_one_balloon(lay: dict) -> None:
    for layer in lay[9]:
        if layer[0] != "game":
            continue
        balloons = [i for i, inst in enumerate(layer[14]) if inst[1] == 2]
        if len(balloons) > 2:
            del layer[14][balloons[-1]]
            return


def build_levels(original: dict, count: int) -> list:
    by_name = {l[0]: l for l in original["project"][5]}
    levels = []
    for n in range(91, 91 + count):
        source = str(((n - 91) % 90) + 1)
        lay = mirror_layout(by_name[source], str(n))
        if n > 180:
            drop_one_balloon(lay)
        levels.append(lay)
    return levels


def absolutize_paths(text: str, prefix: str) -> str:
    for d in ASSET_DIRS:
        text = text.replace('"' + d, '"' + prefix + d)
    return text


def level_data(base: dict, name: str, prefix: str) -> str:
    data = copy.deepcopy(base)
    project = data["project"]
    layouts = project[5]
    project[1] = name
    idx = next(i for i, l in enumerate(layouts) if l[0] == name)
    if idx:
        layouts.insert(0, layouts.pop(idx))
    for i in (8, 28, 32):  # media/, icons/, fonts/ base directories
        if isinstance(project[i], str) and project[i].startswith(ASSET_DIRS):
            project[i] = prefix + project[i]
    return absolutize_paths(json.dumps(data, separators=(",", ":")), prefix)


LEVEL_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Unofficial level {n} - Thorn and Balloons</title>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no">
<meta name="robots" content="noindex">
<link rel="icon" type="image/png" href="{prefix}icons/icon-512.png">
<link rel="stylesheet" href="{prefix}style.css">
<style>
#unofficialBadge{{position:fixed;top:0;left:0;right:0;z-index:2147483647;display:flex;gap:.6em;align-items:center;justify-content:center;
padding:.45em .8em;font:600 13px/1.35 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;
background:rgba(120,20,150,.92);color:#fff;text-align:center}}
#unofficialBadge a{{color:#ffe066;text-decoration:underline;white-space:nowrap}}
</style>
</head>
<body>
<div id="unofficialBadge"><span>UNOFFICIAL LEVEL {n} &mdash; fan-added mirror level, not part of the original Thorn&nbsp;and&nbsp;Balloons game.</span><a href="{prefix}unofficial.html">Level list</a></div>
<noscript><div id="notSupportedWrap"><h2 id="notSupportedTitle">This content requires JavaScript</h2>
<p class="notSupportedMessage">JavaScript appears to be disabled. Please enable it to view this content.</p></div></noscript>
<script src="{prefix}scripts/modernjscheck.js"></script>
<script src="{prefix}scripts/supportcheck.js"></script>
<script src="{prefix}scripts/offlineclient.js" type="module"></script>
<script src="{prefix}scripts/main.js" type="module"></script>
</body>
</html>
"""

PICKER_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Unofficial levels 91-190 - Thorn and Balloons</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="stylesheet" href="{prefix}style.css">
<style>
html,body{{height:auto;overflow:auto;background:#101014;color:#f4f4f6}}
body{{padding:2.2rem 1.2rem 4rem;font:16px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif}}
main{{max-width:980px;margin:0 auto}}
h1{{font-size:1.55rem;margin:0 0 .35rem}}
.tag{{display:inline-block;background:#7a1496;color:#fff;font-weight:700;letter-spacing:.06em;
font-size:.72rem;padding:.25rem .55rem;border-radius:999px;vertical-align:middle;margin-left:.5rem}}
p.lead{{color:#b9b9c6;margin:.6rem 0 1.1rem}}
p.note{{color:#8f8f9e;font-size:.85rem;margin:0 0 1.6rem}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:.6rem}}
a.level{{display:flex;flex-direction:column;align-items:center;justify-content:center;
background:#1c1c24;border:1px solid #2c2c38;border-radius:.6rem;padding:.75rem .4rem;
color:#fff;text-decoration:none;font-weight:700}}
a.level small{{font-weight:400;color:#8f8f9e;font-size:.68rem;margin-top:.15rem}}
a.level:hover,a.level:focus{{background:#2a2a36;border-color:#8a5cc0}}
.back{{display:inline-block;margin-top:2rem;color:#ffe066}}
</style>
</head>
<body>
<main>
<h1>Unofficial levels<span class="tag">FAN-ADDED</span></h1>
<p class="lead">Levels 91&ndash;190. These levels were added for this copy of the site. They are not part of the original <em>Thorn and Balloons</em> game and are not made or endorsed by Hooda Math.</p>
<p class="note">Each one is a mirrored variant of an original level (91&ndash;180 mirror levels 1&ndash;90; 181&ndash;190 mirror levels 1&ndash;10 with one balloon removed). The original 90-level game is unchanged at <a href="{prefix}" style="color:#ffe066">the main page</a>.</p>
<div class="grid">
{links}
</div>
<a class="back" href="{prefix}">&larr; Back to the original game</a>
</main>
</body>
</html>
"""


def emit(base: Path, count: int, prefix: str) -> None:
    original = load_original(Path(sys.argv[1]).resolve())
    levels = build_levels(original, count)
    data = copy.deepcopy(original)
    data["project"][5].extend(levels)
    links = []
    for n in range(91, 91 + count):
        d = base / "unofficial" / str(n)
        d.mkdir(parents=True, exist_ok=True)
        (d / "data.json").write_text(level_data(data, str(n), prefix))
        (d / "index.html").write_text(LEVEL_PAGE.format(n=n, prefix=prefix))
        links.append(f'<a class="level" href="{prefix}unofficial/{n}/">Level {n}<small>unofficial</small></a>')
    (base / "unofficial.html").write_text(PICKER_PAGE.format(links="\n".join(links), prefix=prefix))
    print(f"wrote {count} unofficial levels into {base} (prefix {prefix})")


def main() -> None:
    emit(Path(sys.argv[2]).resolve(), int(sys.argv[3]), sys.argv[4])


if __name__ == "__main__":
    main()
