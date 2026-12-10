#!/usr/bin/env node
// Build the 50 AI-made fan levels for Thorn and Balloons.
//
// Every level is drawn with the original game's art by the shared renderer.
// A level is only kept when the shared physics engine can clear it in one shot,
// with a small aim window, so every published level is solvable.
//
// Usage: node tools/make-ai-levels.mjs [--check]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  WORLD_WIDTH, WORLD_HEIGHT, THORN_RADIUS,
  simulateShot, samplePath, rateDifficulty,
} from "../scripts/fan-physics.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "levels", "ai-levels.json");
const COUNT = 50;
const DEBUG = process.argv.includes("--debug");

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = (rng, lo, hi) => lo + rng() * (hi - lo);
const randInt = (rng, lo, hi) => Math.floor(rand(rng, lo, hi + 1));
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

const STYLES = [
  "pillars", "blocks", "room", "stairs", "pinball",
  "tunnel", "ring", "slalom", "islands", "claw",
];

const NAME_A = [
  "Pastel", "Bouncy", "Lucky", "Soft", "Hidden", "Thorny", "Bubble", "Candy",
  "Pinball", "Velvet", "Sunny", "Mint", "Peach", "Berry", "Fizzy", "Cozy",
  "Wild", "Gentle", "Tricky", "Silky", "Marble", "Pop", "Dreamy", "Fresh",
  "Ghost", "Golden", "Rocket", "Wobbly", "Chirpy", "Snowy",
];
const NAME_B = [
  "Warm-Up", "Garden", "Alley", "Chamber", "Steps", "Corridor", "Ring", "Slalom",
  "Islands", "Claw", "Bounce", "Tunnel", "Pocket", "Window", "Tower", "Bridge",
  "Nest", "Loop", "Detour", "Gap", "Parade", "Party", "Puzzle", "Weave",
  "Cascade", "Hideout", "Trail", "Zigzag", "Hug", "Spark",
];

const LAUNCHERS = [
  [150, 540], [170, 760], [140, 330], [210, 860], [260, 500],
];

function makeRoom(rng, x, y, w, h) {
  const t = 48;
  const gap = randInt(rng, 1, 4); // 1 top, 2 right, 3 bottom, 4 left
  const solids = [];
  if (gap !== 1) solids.push([x, y, w, t]);
  if (gap !== 2) solids.push([x + w - t, y, t, h]);
  if (gap !== 3) solids.push([x, y + h - t, w, t]);
  if (gap !== 4) solids.push([x, y, t, h]);
  // a short lip beside the opening stops cheap straight shots
  if (gap === 4) solids.push([x + w * 0.55, y, t, h * 0.35]);
  return solids;
}

function buildStructure(rng, style) {
  const solids = [];
  const rightStart = 520;
  const rightEnd = 1830;
  switch (style) {
    case "pillars": {
      const n = randInt(rng, 2, 4);
      for (let i = 0; i < n; i++) {
        const x = rightStart + ((i + 0.5) / n) * (rightEnd - rightStart);
        const fromTop = i % 2 === 0 ? rng() < 0.5 : rng() < 0.3;
        const w = rand(rng, 52, 108);
        const h = rand(rng, 300, 640);
        solids.push([x - w / 2, fromTop ? 40 : WORLD_HEIGHT - 40 - h, w, h]);
      }
      break;
    }
    case "slalom": {
      const n = randInt(rng, 2, 3);
      for (let i = 0; i < n; i++) {
        const x = rightStart + 60 + ((i + 0.5) / n) * (rightEnd - rightStart - 120);
        const w = rand(rng, 48, 72);
        const topH = rand(rng, 260, 460);
        const botH = rand(rng, 260, 460);
        solids.push([x, 40, w, topH]);
        solids.push([x, WORLD_HEIGHT - 40 - botH, w, botH]);
      }
      break;
    }
    case "blocks": {
      const n = randInt(rng, 3, 6);
      for (let i = 0; i < n; i++) {
        const w = rand(rng, 170, 380);
        const h = rand(rng, 50, 130);
        const x = rand(rng, rightStart, rightEnd - w);
        const y = rand(rng, 110, WORLD_HEIGHT - 140 - h);
        solids.push([x, y, w, h]);
      }
      break;
    }
    case "room": {
      const w = rand(rng, 560, 760);
      const h = rand(rng, 420, 580);
      solids.push(...makeRoom(rng, rand(rng, 900, rightEnd - w), rand(rng, 180, WORLD_HEIGHT - 140 - h), w, h));
      break;
    }
    case "stairs": {
      const n = randInt(rng, 4, 5);
      const stepH = rand(rng, 60, 90);
      const stepW = rand(rng, 220, 320);
      const up = rng() < 0.5;
      const baseY = up ? WORLD_HEIGHT - 240 : 150;
      for (let i = 0; i < n; i++) {
        const x = rightStart + 40 + i * (stepW - 40);
        solids.push([x, baseY + (up ? -i : i) * (stepH + 18), stepW, stepH]);
      }
      break;
    }
    case "pinball": {
      const n = randInt(rng, 6, 10);
      for (let i = 0; i < n; i++) {
        const s = rand(rng, 70, 150);
        const x = rand(rng, rightStart, rightEnd - s);
        const y = rand(rng, 110, WORLD_HEIGHT - 140 - s);
        solids.push([x, y, s, rand(rng, 50, 100)]);
      }
      break;
    }
    case "tunnel": {
      const yTop = rand(rng, 330, 430);
      const yBottom = yTop + rand(rng, 210, 300);
      const xStart = rand(rng, 620, 900);
      const xEnd = rand(rng, 1560, 1810);
      solids.push([xStart, yTop, xEnd - xStart, 54]);
      solids.push([xStart + 60, yBottom, xEnd - xStart - 60, 54]);
      // side lips make the tunnel a real room
      solids.push([xStart - 40, yTop - 160, 54, 160]);
      if (rng() < 0.7) solids.push([xEnd - 14, yBottom + 54, 54, rand(rng, 120, 240)]);
      break;
    }
    case "ring": {
      const cx = rand(rng, 1100, 1450);
      const cy = rand(rng, 440, 640);
      const size = rand(rng, 380, 520);
      const t = 54;
      solids.push([cx - size / 2, cy - size / 2, size, t]);            // top (full)
      if (rng() < 0.6) solids.push([cx - size / 2, cy + size / 2 - t, size, t]); // bottom
      solids.push([cx - size / 2, cy - size / 2, t, size]);            // left
      // right opening always
      solids.push([cx + size / 2 - t, cy - size / 2, t, size * 0.4]);
      break;
    }
    case "islands": {
      const n = randInt(rng, 5, 8);
      for (let i = 0; i < n; i++) {
        const w = rand(rng, 130, 260);
        const h = rand(rng, 60, 140);
        solids.push([rand(rng, rightStart, rightEnd - w), rand(rng, 120, WORLD_HEIGHT - 150 - h), w, h]);
      }
      break;
    }
    case "claw": {
      const x = rand(rng, 900, 1400);
      const y = rand(rng, 280, 700);
      const w = rand(rng, 360, 460);
      const h = rand(rng, 260, 340);
      const t = 54;
      solids.push([x, y, w, t]);                     // top bar
      solids.push([x + w - t, y, t, h]);             // right bar
      solids.push([x, y + h - t, w * 0.62, t]);      // bottom lip
      if (rng() < 0.7) solids.push([x, y + h * 0.4, t, h * 0.6]); // left lip
      break;
    }
    default:
      break;
  }
  return solids.filter(([x, y, w, h]) => x >= 0 && y >= 0 && x + w <= WORLD_WIDTH && y + h <= WORLD_HEIGHT);
}

function cleanSolids(solids) {
  const out = [];
  for (const s of solids) {
    if (s[2] < 40 || s[3] < 40) continue;
    const overlaps = out.some((o) =>
      s[0] < o[0] + o[2] + 16 && s[0] + s[2] + 16 > o[0] &&
      s[1] < o[1] + o[3] + 16 && s[1] + s[3] + 16 > o[1]);
    if (!overlaps) out.push(s);
  }
  return out;
}

function insideSolid(point, solids, margin = 0) {
  return solids.some((s) =>
    point[0] > s[0] - margin && point[0] < s[0] + s[2] + margin &&
    point[1] > s[1] - margin && point[1] < s[1] + s[3] + margin);
}

function nearSolid(point, solids, margin) {
  return solids.some((s) => {
    const cx = clamp(point[0], s[0], s[0] + s[2]);
    const cy = clamp(point[1], s[1], s[1] + s[3]);
    return Math.hypot(point[0] - cx, point[1] - cy) < margin;
  });
}

function pickLauncher(rng, solids) {
  const options = LAUNCHERS.slice().sort(() => rng() - 0.5);
  for (const p of options) {
    if (!nearSolid(p, solids, 150)) return [p[0], p[1]];
  }
  // try a random open left-side point
  for (let i = 0; i < 80; i++) {
    const p = [rand(rng, 130, 320), rand(rng, 260, 880)];
    if (!nearSolid(p, solids, 120)) return p.map(Math.round);
  }
  return [150, 540];
}

function pathStats(path) {
  let len = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < path.length; i++) {
    const p = path[i];
    if (i) len += Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]);
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  return { length: len, width: maxX - minX, height: maxY - minY };
}

function chooseShot(rng, level, targetBounces) {
  const base = rand(rng, -0.9, 0.9);
  const angleOrder = [];
  for (let i = 0; i < 170; i++) {
    const angle = base + (rng() < 0.5 ? -1 : 1) * (i / 170) * 1.9;
    if (angle > -1.35 && angle < 1.35) angleOrder.push(angle);
  }
  for (let i = 0; i < 120; i++) angleOrder.push(rand(rng, -1.3, 1.3));
  let fallback = null;
  for (const angle of angleOrder) {
    // Only the first ~2.6 seconds matter: balloons are placed along that part
    // of the flight, which keeps levels readable instead of seven-bounce chaos.
    const shot = simulateShot(level, angle, { recordPath: true, pathEvery: 3, maxTime: 2.6 });
    if (shot.reason !== "spike") {
      const stats = pathStats(shot.path);
      if (stats.length < 900 || stats.width < 380 || stats.height < 120) continue;
      if (shot.bounces > 6) continue;
      const bounceOk = Math.abs(shot.bounces - targetBounces) <= 1;
      const candidate = { angle, shot, stats, bounceOk };
      if (bounceOk) return candidate;
      if (!fallback || shot.bounces < fallback.shot.bounces) fallback = candidate;
    }
  }
  return fallback;
}

function balloonRadius(rng, difficulty) {
  const easy = difficulty <= 2;
  const options = easy ? [64, 76, 88, 100] : difficulty === 3 ? [54, 64, 76, 88] : [46, 54, 64, 76];
  return pick(rng, options) + randInt(rng, -4, 4);
}

function placeBalloons(rng, level, shot, targetDifficulty, count) {
  const step = 6.7;
  const points = samplePath(shot.path, 24);
  const balloons = [];
  const colors = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => rng() - 0.5);
  let colorIdx = 0;

  // Find good points spread along the entire path.
  const minArc = 300;
  let acc = 0;
  const usable = [];
  for (let i = 1; i < points.length; i++) {
    acc += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    if (acc < minArc) continue;
    usable.push({ p: points[i], arc: acc, dir: Math.atan2(points[i][1] - points[i - 1][1], points[i][0] - points[i - 1][0]) });
  }
  if (usable.length < 4) return null;

  const slots = [];
  const slotCount = Math.min(count, Math.floor(usable.length / 3));
  for (let i = 0; i < slotCount; i++) {
    const t = (i + 0.7) / slotCount;
    slots.push(usable[Math.min(usable.length - 1, Math.floor(t * usable.length))]);
  }

  for (const slot of slots) {
    let placed = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      const r = balloonRadius(rng, targetDifficulty);
      const jitter = rand(rng, -0.42, 0.42) * r;
      const nx = Math.cos(slot.dir + Math.PI / 2);
      const ny = Math.sin(slot.dir + Math.PI / 2);
      const x = slot.p[0] + nx * jitter;
      const y = slot.p[1] + ny * jitter;
      if (x < 24 + r || x > WORLD_WIDTH - 24 - r || y < 24 + r || y > WORLD_HEIGHT - 24 - r) continue;
      if (nearSolid([x, y], level.solids, r * 0.72 + 6)) continue;
      if (Math.hypot(x - level.launcher[0], y - level.launcher[1]) < 330) continue;
      if (balloons.some((b) => Math.hypot(b[0] - x, b[1] - y) < b[2] + r + 12)) continue;
      // stay inside the hit window of the solution line
      if (Math.abs(jitter) > r * 0.5) continue;
      placed = [Math.round(x), Math.round(y), Math.round(r), colors[colorIdx++ % colors.length]];
      break;
    }
    if (placed) balloons.push(placed);
  }
  if (balloons.length < Math.max(3, count - 1)) return null;
  return balloons;
}

function addSpikes(rng, level, shot, desired) {
  if (desired <= 0) return [];
  const spikes = [];
  const coarse = samplePath(shot.path, 40);
  for (let attempt = 0; attempt < 160 && spikes.length < desired; attempt++) {
    const size = pick(rng, [88, 96, 112]);
    const x = rand(rng, 560, WORLD_WIDTH - 120);
    const y = rand(rng, 120, WORLD_HEIGHT - 120);
    if (nearSolid([x, y], level.solids, size * 0.6 + 20)) continue;
    if (spikes.some((s) => Math.hypot(s[0] - x, s[1] - y) < 220)) continue;
    if (nearSolid([x, y], level.balloons.map((b) => [b[0] - b[2], b[1] - b[2], b[2] * 2, b[2] * 2]), 70)) continue;
    if (coarse.some((p) => Math.hypot(p[0] - x, p[1] - y) < 110)) continue;
    if (Math.hypot(x - level.launcher[0], y - level.launcher[1]) < 300) continue;
    spikes.push([Math.round(x), Math.round(y), size]);
  }
  return spikes;
}

function triesForTarget(target) {
  return target;
}

const FAILS = {};
const fail = (why) => { FAILS[why] = (FAILS[why] || 0) + 1; return null; };

function buildLevel(rng, index, targetDifficulty, usedNames) {
  // Planned difficulty ramps 1..5 across the pack.
  const target = targetDifficulty;
  const style = STYLES[(index + randInt(rng, 0, STYLES.length - 1)) % STYLES.length];
  const solids = cleanSolids(buildStructure(rng, style));
  if (solids.length < 2) return fail("few-solids");
  const launcher = pickLauncher(rng, solids);
  const base = { launcher, balloons: [], solids, spikes: [], author: "ai", theme: 0 };
  const targetBounces = clamp(Math.floor((target - 1) * 0.8) + randInt(rng, 0, 2), 0, 5);
  const chosen = chooseShot(rng, base, targetBounces);
  if (!chosen) return fail("no-shot");

  const count = clamp(4 + Math.floor(target * 0.8) + randInt(rng, 0, 1), 4, 9);
  const balloons = placeBalloons(rng, base, chosen.shot, target, count);
  if (!balloons) return fail("no-balloons");

  base.balloons = balloons;
  const spikes = addSpikes(rng, base, chosen.shot, target >= 4 ? 2 : target === 3 ? 1 : 0);
  base.spikes = spikes;

  // The chosen aim must still clear the finished level.
  const check = simulateShot(base, chosen.angle, { recordPath: false });
  if (check.poppedCount !== balloons.length) return fail("self-check");

  // Aim tolerance: a narrow but fair window.
  let window = 0;
  for (let d = -0.02; d <= 0.0201; d += 0.002) {
    const s = simulateShot(base, chosen.angle + d, { recordPath: false });
    if (s.poppedCount === balloons.length) window += 1;
  }
  if (window < 3) return fail("narrow-window");

  let name = "";
  for (let i = 0; i < 40; i++) {
    const candidate = `${pick(rng, NAME_A)} ${pick(rng, NAME_B)}`;
    if (!usedNames.has(candidate)) {
      name = candidate;
      break;
    }
  }
  if (!name) name = `AI Level ${index + 1}`;
  usedNames.add(name);

  const level = {
    id: index + 1,
    name,
    author: "ai",
    theme: 0,
    difficulty: rateDifficulty(base),
    launcher,
    balloons,
    solids,
    spikes,
    solution: Number(chosen.angle.toFixed(4)),
    solutionWindow: window,
    stats: {
      bounces: check.bounces,
      style,
    },
  };
  return level;
}

function buildPack() {
  const usedNames = new Set();
  const levels = [];
  let seed = 20261210;
  let attempts = 0;
  while (levels.length < COUNT && attempts < 4000) {
    const index = levels.length;
    const targetDifficulty = clamp(1 + Math.floor(index / 10), 1, 5);
    const rng = mulberry32(seed + attempts * 7919);
    attempts += 1;
    const level = buildLevel(rng, index, targetDifficulty, usedNames);
    if (!level) {
      if (DEBUG) console.log(`attempt ${attempts}: level ${index + 1} failed, retry`);
      continue;
    }
    levels.push(level);
    if (DEBUG) {
      console.log(
        `${String(index + 1).padStart(2)} ${level.name.padEnd(20)} ` +
        `${level.balloons.length} balloons  ${level.stats.bounces} bounces  ` +
        `${level.difficulty} stars  window ${level.solutionWindow}`,
      );
    }
  }
  // Easy first, then harder. Keep the generated order stable within a rating.
  levels.forEach((l, i) => { l.order = i; });
  levels.sort((a, b) => a.difficulty - b.difficulty || a.order - b.order);
  levels.forEach((l, i) => { l.id = i + 1; delete l.order; });
  return levels;
}

function validate(levels) {
  let failures = 0;
  const report = [];
  for (const lvl of levels) {
    const shot = simulateShot(lvl, lvl.solution, { recordPath: false });
    // A small band of nearby aim angles must also work, so the level is fair.
    let window = 0;
    for (let d = -0.06; d <= 0.0601; d += 0.002) {
      const s = simulateShot(lvl, lvl.solution + d, { recordPath: false });
      if (s.poppedCount === lvl.balloons.length) window += 1;
    }
    const ok = shot.poppedCount === lvl.balloons.length && window >= 4;
    if (!ok) failures += 1;
    report.push({ id: lvl.id, name: lvl.name, ok, solutions: window, popped: shot.poppedCount, of: lvl.balloons.length });
  }
  return { failures, report };
}

const pack = buildPack();
if (DEBUG) console.log("Failure reasons:", JSON.stringify(FAILS));
if (pack.length !== COUNT) {
  console.error(`Only built ${pack.length} of ${COUNT} levels`);
  process.exit(1);
}
const { failures, report } = validate(pack);
for (const r of report) {
  if (!r.ok) console.error(`FAIL level ${r.id} ${r.name}: popped ${r.popped}/${r.of}, ${r.solutions} aim angles`);
}
if (failures) {
  console.error(`${failures} levels are not solvable`);
  process.exit(1);
}

const data = {
  version: 1,
  label: "AI MADE",
  count: pack.length,
  note: "Fan-made levels for Thorn and Balloons. Built from the original game's art. Not official.",
  generated: "2026-12-10",
  levels: pack,
};

const ratingCounts = {};
for (const l of pack) ratingCounts[l.difficulty] = (ratingCounts[l.difficulty] || 0) + 1;
console.log(`Built ${pack.length} levels. Difficulty: ${JSON.stringify(ratingCounts)}`);

if (process.argv.includes("--check")) {
  console.log("Dry run: levels were not written.");
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data, null, 2) + "\n");
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(1)} KB)`);
}
