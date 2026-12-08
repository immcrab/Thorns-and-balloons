#!/usr/bin/env python3
"""Build the unofficial mirrored levels for Thorn and Balloons.

Levels 91-180: horizontal mirror of original levels 1-90.
Levels 181-190: horizontal mirror of original levels 1-10 with one balloon removed.

Usage: python3 tools/unofficial-levels.py . . 100
"""
import copy
import json
import math
import random
import subprocess
import sys
from pathlib import Path

PI = math.pi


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


PATCH_HEAD = r'''const SCOPE_PATH=new URL(self.registration.scope).pathname;const UNOFFICIAL_RE=/^unofficial\/(\d{1,3})\/(.+)$/;
async function HandleUnofficialResource(rest,level,request){if(rest==="data.json"){const res=await fetch(SCOPE_PATH+"data.json",{cache:"no-store"});if(!res.ok)return res;const data=await res.json();const name=String(level);data.project[1]=name;const lays=data.project[5];const idx=lays.findIndex(l=>l[0]===name);if(idx>0){const lay=lays.splice(idx,1)[0];lays.unshift(lay)}return new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}})}return fetch(SCOPE_PATH+rest)}
'''

PATCH_FETCH_OLD = 'const doUpdateCheck=event.request.mode==="navigate";'
PATCH_FETCH_NEW = ('const __u=new URL(event.request.url);'
                   'const __rel=__u.pathname.startsWith(SCOPE_PATH)?__u.pathname.slice(SCOPE_PATH.length):"";'
                   'const __m=UNOFFICIAL_RE.exec(__rel);'
                   'if(__m){event.respondWith(HandleUnofficialResource(__m[2],__m[1],event.request));return;}'
                   'const doUpdateCheck=event.request.mode==="navigate";')

PATCH_LISTENERS = ('self.addEventListener("install",()=>{self.skipWaiting()});'
                   'self.addEventListener("activate",event=>{event.waitUntil(self.clients.claim())});\n')


def patch_sw(text: str) -> str:
    assert PATCH_FETCH_OLD in text, "sw.js format changed"
    text = text.replace(PATCH_FETCH_OLD, PATCH_FETCH_NEW)
    marker = 'self.addEventListener("fetch",event=>{'
    idx = text.index(marker)
    text = text[:idx] + PATCH_HEAD + text[idx:]
    return text.rstrip("\n") + "\n" + PATCH_LISTENERS


LEVEL_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Unofficial level {n} - Thorn and Balloons</title>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no">
<meta name="robots" content="noindex">
<link rel="manifest" href="../../appmanifest.json">
<link rel="icon" type="image/png" href="../../icons/icon-512.png">
<link rel="stylesheet" href="../../style.css">
<style>
#unofficialBadge{{position:fixed;top:0;left:0;right:0;z-index:2147483647;display:flex;gap:.6em;align-items:center;justify-content:center;
padding:.45em .8em;font:600 13px/1.35 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;
background:rgba(120,20,150,.92);color:#fff;text-align:center}}
#unofficialBadge a{{color:#ffe066;text-decoration:underline;white-space:nowrap}}
</style>
</head>
<body>
<div id="unofficialBadge"><span>UNOFFICIAL LEVEL {n} &mdash; fan-added mirror level, not part of the original Thorn&nbsp;and&nbsp;Balloons game.</span><a href="../../unofficial.html">Level list</a></div>
<noscript><div id="notSupportedWrap"><h2 id="notSupportedTitle">This content requires JavaScript</h2>
<p class="notSupportedMessage">JavaScript appears to be disabled. Please enable it to view this content.</p></div></noscript>
<script type="module">
// The level's data.json is produced by ../../sw.js, so the game must not boot
// until this page is controlled by that service worker.
async function controlled() {{
  if (!("serviceWorker" in navigator)) return;
  try {{
    await navigator.serviceWorker.register("../../sw.js", {{ scope: "../../" }});
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise(function (resolve) {{
      var done = false, finish = function () {{ if (!done) {{ done = true; resolve(); }} }};
      navigator.serviceWorker.addEventListener("controllerchange", finish);
      setTimeout(finish, 4000);
    }});
  }} catch (e) {{ console.warn("service worker unavailable", e); }}
}}
function load(src, module) {{
  return new Promise(function (resolve) {{
    var s = document.createElement("script");
    s.src = src;
    if (module) s.type = "module";
    s.onload = resolve;
    s.onerror = resolve;
    document.body.appendChild(s);
  }});
}}
await controlled();
await load("../../scripts/modernjscheck.js");
await load("../../scripts/supportcheck.js");
await load("../../scripts/offlineclient.js", true);
await load("../../scripts/main.js", true);
</script>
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
<link rel="stylesheet" href="style.css">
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
<p class="note">Each one is a mirrored variant of an original level (91&ndash;180 mirror levels 1&ndash;90; 181&ndash;190 mirror levels 1&ndash;10 with one balloon removed). The original 90-level game is unchanged at <a href="./" style="color:#ffe066">the main page</a>.</p>
<div class="grid">
{links}
</div>
<a class="back" href="./">&larr; Back to the original game</a>
</main>
</body>
</html>
"""


def emit(base: Path, data: dict, numbers: list) -> None:
    (base / "data.json").write_text(json.dumps(data, separators=(",", ":")))
    (base / "sw.js").write_text(patch_sw((base / "sw.js").read_text()))
    offline_path = base / "offline.json"
    offline = json.loads(offline_path.read_text())
    offline["version"] = int(offline["version"]) + 1
    offline_path.write_text(json.dumps(offline))
    links = []
    for n in numbers:
        d = base / "unofficial" / str(n)
        d.mkdir(parents=True, exist_ok=True)
        (d / "index.html").write_text(LEVEL_PAGE.format(n=n))
        links.append(f'<a class="level" href="unofficial/{n}/">Level {n}<small>unofficial</small></a>')
    (base / "unofficial.html").write_text(PICKER_PAGE.format(links="\n".join(links)))


def main() -> None:
    repo = Path(sys.argv[1]).resolve()
    target = Path(sys.argv[2]).resolve()
    count = int(sys.argv[3])
    original = load_original(repo)
    data = copy.deepcopy(original)
    data["project"][5].extend(build_levels(original, count))
    emit(target, data, list(range(91, 91 + count)))
    print(f"wrote {count} levels into {target} (layouts now {len(data['project'][5])})")


if __name__ == "__main__":
    main()
