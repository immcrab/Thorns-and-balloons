// Shared fan-level physics for "Thorn and Balloons".
// Used by the browser pages and by tools/make-ai-levels.mjs, so a level that
// validates here behaves the same in the game.
//
// A level:
//   {
//     name, author: "ai" | "you",
//     launcher: [x, y],
//     balloons: [[x, y, radius, colorIndex], ...],
//     solids:   [[x, y, width, height], ...],   // axis aligned, origin top-left
//     spikes:   [[x, y, size], ...],            // touching one ends the shot
//   }

export const WORLD_WIDTH = 1920;
export const WORLD_HEIGHT = 1080;
export const BOUND = 16;          // the ball bounces off this border
export const THORN_RADIUS = 22;
export const SPEED = 1500;        // world px per second
export const SUBSTEP = 1 / 240;   // physics substep
export const MAX_TIME = 4.5;      // seconds before a shot is called a miss
export const MAX_BOUNCES = 30;

export const BALLOON_COLORS = [
  { name: "Lilac", sheet: "balloon-sheet0", sx: 1, sy: 1 },
  { name: "Pink", sheet: "balloon-sheet0", sx: 257, sy: 1 },
  { name: "Purple", sheet: "balloon-sheet0", sx: 1, sy: 257 },
  { name: "Blue", sheet: "balloon-sheet0", sx: 257, sy: 257 },
  { name: "Teal", sheet: "balloon-sheet2", sx: 1, sy: 1 },
  { name: "Orange", sheet: "balloon-sheet2", sx: 257, sy: 1 },
  { name: "Lime", sheet: "balloon-sheet2", sx: 1, sy: 257 },
  { name: "Red", sheet: "balloon-sheet2", sx: 257, sy: 257 },
];

export const BALLOON_SIZES = [
  { name: "Small", radius: 48 },
  { name: "Medium", radius: 64 },
  { name: "Large", radius: 84 },
  { name: "Huge", radius: 104 },
];

export const START_LEVEL = Object.freeze({
  name: "My new level",
  author: "you",
  launcher: [180, 540],
  balloons: [
    [1000, 380, 64, 0],
    [1300, 640, 64, 4],
    [760, 760, 64, 7],
  ],
  solids: [],
  spikes: [],
});

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Copy untrusted data into the exact shape the engine expects. */
export function normalizeLevel(raw) {
  const lvl = raw || {};
  const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  const launcherRaw = Array.isArray(lvl.launcher) ? lvl.launcher : [180, 540];
  const launcher = [
    clamp(num(launcherRaw[0], 180), 60, WORLD_WIDTH - 60),
    clamp(num(launcherRaw[1], 540), 60, WORLD_HEIGHT - 60),
  ];
  const balloons = (Array.isArray(lvl.balloons) ? lvl.balloons : []).map((b, i) => {
    const x = clamp(num(b && b[0], 300), 40, WORLD_WIDTH - 40);
    const y = clamp(num(b && b[1], 300), 40, WORLD_HEIGHT - 40);
    const r = clamp(num(b && b[2], 64), 24, 180);
    const color = Math.abs(Math.floor(num(b && b[3], i % 8))) % 8;
    return [x, y, r, color];
  });
  const solids = (Array.isArray(lvl.solids) ? lvl.solids : [])
    .map((s) => {
      const x = clamp(num(s && s[0]), 0, WORLD_WIDTH);
      const y = clamp(num(s && s[1]), 0, WORLD_HEIGHT);
      const w = clamp(num(s && s[2]), 8, WORLD_WIDTH);
      const h = clamp(num(s && s[3]), 8, WORLD_HEIGHT);
      return [x, y, Math.min(w, WORLD_WIDTH - x), Math.min(h, WORLD_HEIGHT - y)];
    })
    .filter((s) => s[2] >= 8 && s[3] >= 8);
  const spikes = (Array.isArray(lvl.spikes) ? lvl.spikes : [])
    .map((s) => [
      clamp(num(s && s[0]), 20, WORLD_WIDTH - 20),
      clamp(num(s && s[1]), 20, WORLD_HEIGHT - 20),
      clamp(num(s && s[2], 96), 40, 160),
    ]);
  return {
    id: num(lvl.id, 0),
    name: typeof lvl.name === "string" && lvl.name.trim() ? lvl.name.slice(0, 60) : "Untitled level",
    author: lvl.author === "ai" ? "ai" : "you",
    theme: clamp(Math.floor(num(lvl.theme, 0)), 0, 3),
    difficulty: clamp(Math.floor(num(lvl.difficulty, 1)), 1, 5),
    launcher,
    balloons,
    solids,
    spikes,
  };
}

/** Angle from one point to another, in radians (canvas coords). */
export function angleBetween(from, to) {
  return Math.atan2(to[1] - from[1], to[0] - from[0]);
}

/**
 * Sweep a moving point against an expanded rectangle. Returns the entry time
 * (0..length) and the face that was hit, or null. This stops the ball from
 * sticking to walls or tunnelling through them.
 */
function sweepRect(x, y, dx, dy, length, rect, pad) {
  const x0 = rect[0] - pad;
  const x1 = rect[0] + rect[2] + pad;
  const y0 = rect[1] - pad;
  const y1 = rect[1] + rect[3] + pad;
  let txmin = -Infinity;
  let txmax = Infinity;
  let tymin = -Infinity;
  let tymax = Infinity;
  if (Math.abs(dx) < 1e-9) {
    if (x <= x0 || x >= x1) return null;
  } else {
    const a = (x0 - x) / dx;
    const b = (x1 - x) / dx;
    txmin = Math.min(a, b);
    txmax = Math.max(a, b);
  }
  if (Math.abs(dy) < 1e-9) {
    if (y <= y0 || y >= y1) return null;
  } else {
    const a = (y0 - y) / dy;
    const b = (y1 - y) / dy;
    tymin = Math.min(a, b);
    tymax = Math.max(a, b);
  }
  const enter = Math.max(txmin, tymin);
  const exit = Math.min(txmax, tymax);
  if (exit < 0 || enter > exit || enter > length || enter < 1e-7) return null;
  let axis = "x";
  if (Math.abs(tymin - txmin) < 1e-9) axis = "both";
  else if (tymin > txmin) axis = "y";
  return { t: enter, axis };
}

/**
 * Fly one thorn from the launcher at `angle` and report what it touched.
 * This is the single source of truth for both play and level validation.
 */
export function simulateShot(level, angle, options = {}) {
  const lvl = level;
  const maxSteps = Math.round((options.maxTime || MAX_TIME) / SUBSTEP);
  const recordPath = options.recordPath !== false;
  const pathEvery = options.pathEvery || 4;
  const balloons = lvl.balloons;
  const popped = new Array(balloons.length).fill(false);
  const pops = [];
  let poppedCount = 0;
  let x = lvl.launcher[0];
  let y = lvl.launcher[1];
  let dx = Math.cos(angle);
  let dy = Math.sin(angle);
  let bounces = 0;
  let hitSpike = false;
  let reason = "timeout";
  let endT = options.maxTime || MAX_TIME;
  const path = recordPath ? [[x, y]] : null;
  const pathTimes = recordPath ? [0] : null;
  const stepLength = SPEED * SUBSTEP;
  const minX = BOUND + THORN_RADIUS;
  const maxX = WORLD_WIDTH - BOUND - THORN_RADIUS;
  const minY = BOUND + THORN_RADIUS;
  const maxY = WORLD_HEIGHT - BOUND - THORN_RADIUS;

  const checkContacts = (time) => {
    for (let bi = 0; bi < balloons.length; bi++) {
      if (popped[bi]) continue;
      const b = balloons[bi];
      const reach = b[2] + THORN_RADIUS;
      const bx = b[0] - x;
      const by = b[1] - y;
      if (bx * bx + by * by <= reach * reach) {
        popped[bi] = true;
        poppedCount += 1;
        pops.push({ index: bi, x: b[0], y: b[1], color: b[3], radius: b[2], t: time });
      }
    }
    if (poppedCount === balloons.length && balloons.length > 0) return "win";
    for (const s of lvl.spikes) {
      const reach = s[2] * 0.36 + THORN_RADIUS;
      const sx = s[0] - x;
      const sy = s[1] - y;
      if (sx * sx + sy * sy <= reach * reach) {
        hitSpike = true;
        return "spike";
      }
    }
    return null;
  };

  outer:
  for (let step = 0; step < maxSteps; step++) {
    let remaining = stepLength;
    for (let iter = 0; iter < 8 && remaining > 1e-6; iter++) {
      let hit = null;
      for (const solid of lvl.solids) {
        const h = sweepRect(x, y, dx, dy, remaining, solid, THORN_RADIUS);
        if (h && (!hit || h.t < hit.t)) hit = h;
      }
      // World border acts as four walls just outside the field.
      if (dx < 0) {
        const t = (minX - x) / dx;
        if (t >= 1e-7 && t <= remaining && (!hit || t < hit.t)) hit = { t, axis: "x" };
      } else if (dx > 0) {
        const t = (maxX - x) / dx;
        if (t >= 1e-7 && t <= remaining && (!hit || t < hit.t)) hit = { t, axis: "x" };
      }
      if (dy < 0) {
        const t = (minY - y) / dy;
        if (t >= 1e-7 && t <= remaining && (!hit || t < hit.t)) hit = { t, axis: "y" };
      } else if (dy > 0) {
        const t = (maxY - y) / dy;
        if (t >= 1e-7 && t <= remaining && (!hit || t < hit.t)) hit = { t, axis: "y" };
      }

      const move = hit ? hit.t : remaining;
      x += dx * move;
      y += dy * move;
      remaining -= move;
      if (recordPath && step % pathEvery === 0) {
        path.push([x, y]);
        pathTimes.push((step + 1) * SUBSTEP);
      }
      const contact = checkContacts((step + 1) * SUBSTEP);
      if (contact) {
        reason = contact;
        endT = (step + 1) * SUBSTEP;
        break outer;
      }

      if (hit) {
        if (hit.axis !== "y") dx = -dx;
        if (hit.axis !== "x") dy = -dy;
        bounces += 1;
        // nudge off the wall so the next sweep starts in open space
        x += dx * 0.08;
        y += dy * 0.08;
        remaining -= 0.08;
        if (bounces > MAX_BOUNCES) {
          endT = (step + 1) * SUBSTEP;
          break outer;
        }
      }
    }
  }

  if (recordPath) {
    path.push([x, y]);
    pathTimes.push(Math.min(endT, (pathTimes[pathTimes.length - 1] || 0) + SUBSTEP));
  }
  return {
    popped,
    poppedCount,
    pops,
    bounces,
    hitSpike,
    reason,
    endT,
    path,
    pathTimes,
    end: [x, y],
  };
}

/** Sample points along a simulated path at least `spacing` apart. */
export function samplePath(path, spacing) {
  if (!path || path.length < 2) return [];
  const out = [path[0]];
  let carry = 0;
  for (let i = 1; i < path.length; i++) {
    const ax = path[i - 1][0];
    const ay = path[i - 1][1];
    const bx = path[i][0];
    const by = path[i][1];
    const len = Math.hypot(bx - ax, by - ay);
    let t = (spacing - carry) / (len || 1);
    while (t <= 1) {
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
      t += spacing / (len || 1);
    }
    carry = (carry + len) % spacing;
  }
  return out;
}

/** Brute-force the aim angles that clear a level. Used for validation. */
export function findSolutions(level, options = {}) {
  const step = options.step || 0.0045; // ~0.26 degrees
  const solutions = [];
  for (let a = -1.5; a <= 1.5; a += step) {
    const shot = simulateShot(level, a, { recordPath: false, maxTime: options.maxTime || MAX_TIME });
    if (shot.poppedCount === level.balloons.length) solutions.push(a);
  }
  return solutions;
}

/** Circle tests shared by the editor. */
export function hitTest(level, point, tolerance = 0) {
  const [x, y] = point;
  for (let i = level.balloons.length - 1; i >= 0; i--) {
    const b = level.balloons[i];
    if (Math.hypot(x - b[0], y - b[1]) <= b[2] + tolerance) {
      return { kind: "balloon", index: i };
    }
  }
  for (let i = level.spikes.length - 1; i >= 0; i--) {
    const s = level.spikes[i];
    if (Math.hypot(x - s[0], y - s[1]) <= s[2] * 0.5 + tolerance) {
      return { kind: "spike", index: i };
    }
  }
  for (let i = level.solids.length - 1; i >= 0; i--) {
    const s = level.solids[i];
    if (x >= s[0] - tolerance && x <= s[0] + s[2] + tolerance &&
        y >= s[1] - tolerance && y <= s[1] + s[3] + tolerance) {
      return { kind: "solid", index: i };
    }
  }
  if (Math.hypot(x - level.launcher[0], y - level.launcher[1]) <= 46 + tolerance) {
    return { kind: "launcher", index: 0 };
  }
  return null;
}

/** Star rating from what the level asks of the player. */
export function rateDifficulty(level) {
  const balloons = level.balloons.length;
  const avgR = balloons ? level.balloons.reduce((sum, b) => sum + b[2], 0) / balloons : 64;
  const spikes = level.spikes.length;
  const score = balloons * 0.9 + spikes * 1.4 + Math.max(0, (80 - avgR) / 10) + level.solids.length * 0.18;
  if (score < 5.4) return 1;
  if (score < 7.2) return 2;
  if (score < 9) return 3;
  if (score < 11) return 4;
  return 5;
}
