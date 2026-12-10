// Draws fan levels with the original game's art assets.
// Imported by both fan-level pages. No external art, no generated images.

import {
  BALLOON_COLORS, WORLD_WIDTH, WORLD_HEIGHT, BOUND, THORN_RADIUS,
} from "./fan-physics.js";

const PATHS = {
  bg: "images/tiledbackground-sheet0.webp",
  props: "images/shared-0-sheet2.webp",
  balloons: ["images/balloon-sheet0.webp", "images/balloon-sheet2.webp"],
  splashes: ["images/splash-sheet0.webp", "images/splash-sheet2.webp"],
};

export const THEMES = [
  { name: "Pastel", tint: null },
  { name: "Mint", tint: "rgba(90, 226, 194, 0.26)" },
  { name: "Peach", tint: "rgba(255, 168, 128, 0.28)" },
  { name: "Sky", tint: "rgba(110, 178, 255, 0.28)" },
  { name: "Lilac", tint: "rgba(190, 156, 255, 0.28)" },
];

let cached = null;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Cannot load ${src}`));
    img.src = src;
  });
}

/** Load every shared asset once per page. */
export function loadAssets() {
  if (!cached) {
    cached = Promise.all([
      loadImage(PATHS.bg),
      loadImage(PATHS.props),
      ...PATHS.balloons.map(loadImage),
      ...PATHS.splashes.map(loadImage),
    ]).then(([bg, props, ...rest]) => ({
      bg,
      props,
      balloons: rest.slice(0, 2),
      splashes: rest.slice(2),
    }));
  }
  return cached;
}

export function isAssetReady() {
  return Boolean(cached);
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawBalloon(ctx, assets, b, alpha = 1, spread = 1) {
  const [x, y, r, colorIndex] = b;
  const color = BALLOON_COLORS[colorIndex % BALLOON_COLORS.length];
  const sheetIndex = color.sheet === "balloon-sheet2" ? 1 : 0;
  const img = assets.balloons[sheetIndex];
  const frame = 240;
  const draw = r * 2.22 * spread;
  ctx.save();
  ctx.globalAlpha = alpha;
  // soft contact shadow under each balloon
  ctx.fillStyle = "rgba(54, 61, 120, 0.10)";
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.86, r * 0.74, r * 0.17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.drawImage(img, color.sx, color.sy, frame, frame, x - draw / 2, y - draw / 2, draw, draw);
  ctx.restore();
}

function drawSolid(ctx, s) {
  const [x, y, w, h] = s;
  ctx.save();
  ctx.fillStyle = "rgba(53, 87, 190, 0.16)";
  roundRect(ctx, x + 5, y + 8, w, h, 7);
  ctx.fill();
  const grad = ctx.createLinearGradient(x, y, x, y + Math.min(h, 120));
  grad.addColorStop(0, "#5b87f8");
  grad.addColorStop(1, "#3d6df0");
  ctx.fillStyle = grad;
  roundRect(ctx, x, y, w, h, 7);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#2d55c7";
  roundRect(ctx, x + 2.5, y + 2.5, w - 5, h - 5, 6);
  ctx.stroke();
  ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
  if (h > 18) {
    roundRect(ctx, x + 8, y + 6, w - 16, Math.min(7, h * 0.16), 4);
    ctx.fill();
  }
  ctx.restore();
}

function drawSpike(ctx, assets, s) {
  const [x, y, size] = s;
  const img = assets.props;
  const draw = size;
  ctx.save();
  ctx.fillStyle = "rgba(58, 64, 120, 0.10)";
  ctx.beginPath();
  ctx.ellipse(x, y + size * 0.34, size * 0.36, size * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.drawImage(img, 1, 1, 96, 96, x - draw / 2, y - draw / 2, draw, draw);
  ctx.restore();
}

function drawThorn(ctx, assets, x, y, rotation, scale = 1, alpha = 1) {
  const img = assets.props;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rotation);
  const size = 64 * scale;
  ctx.drawImage(img, 71, 385, 64, 64, -size / 2, -size / 2, size, size);
  ctx.restore();
}

function drawLauncher(ctx, level, assets, aiming, showThorn = true) {
  const [x, y] = level.launcher;
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.62)";
  ctx.strokeStyle = "rgba(47, 85, 199, 0.45)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, aiming ? 50 : 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  if (aiming) {
    ctx.strokeStyle = "rgba(47, 85, 199, 0.20)";
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(x, y, 58, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  if (showThorn) drawThorn(ctx, assets, x, y, aiming ? -0.35 : 0.2, 1, 1);
}

function drawAim(ctx, level, angle) {
  if (angle === null || angle === undefined) return;
  const [x, y] = level.launcher;
  const length = 460;
  const ex = x + Math.cos(angle) * length;
  const ey = y + Math.sin(angle) * length;
  const grad = ctx.createLinearGradient(x, y, ex, ey);
  grad.addColorStop(0, "rgba(47, 85, 199, 0.55)");
  grad.addColorStop(0.75, "rgba(47, 85, 199, 0.25)");
  grad.addColorStop(1, "rgba(47, 85, 199, 0)");
  ctx.save();
  ctx.strokeStyle = grad;
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.setLineDash([2, 17]);
  ctx.beginPath();
  ctx.moveTo(x + Math.cos(angle) * 56, y + Math.sin(angle) * 56);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.restore();
}

function drawTrail(ctx, trail) {
  if (!trail || trail.length < 2) return;
  ctx.save();
  for (let i = 1; i < trail.length; i++) {
    const alpha = (i / trail.length) * 0.22;
    ctx.strokeStyle = `rgba(50, 66, 140, ${alpha})`;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(trail[i - 1][0], trail[i - 1][1]);
    ctx.lineTo(trail[i][0], trail[i][1]);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPops(ctx, assets, pops) {
  for (const pop of pops) {
    const age = pop.age;
    if (age < 0 || age > 0.55) continue;
    const color = BALLOON_COLORS[pop.color % BALLOON_COLORS.length];
    const sheet = assets.splashes[color.sheet === "balloon-sheet2" ? 1 : 0];
    const frame = Math.floor(age * 26) % 4;
    const sx = (frame % 2) * 256 + 1;
    const sy = Math.floor(frame / 2) * 256 + 1;
    const size = pop.radius * (2.1 + age * 2.6);
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - age / 0.55);
    ctx.drawImage(sheet, sx, sy, 240, 240, pop.x - size / 2, pop.y - size / 2, size, size);
    // droplets in the balloon colour
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + pop.index;
      const d = pop.radius * (0.5 + age * 5);
      ctx.fillStyle = `rgba(255, 255, 255, ${0.6 - age})`;
      ctx.beginPath();
      ctx.arc(pop.x + Math.cos(a) * d, pop.y + Math.sin(a) * d, 5.5 - age * 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawConfetti(ctx, confetti) {
  if (!confetti || !confetti.length) return;
  for (const c of confetti) {
    const age = c.age;
    const x = c.x + c.vx * age;
    const y = c.y + c.vy * age + 420 * age * age;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - age / 2.4);
    ctx.translate(x, y);
    ctx.rotate(c.spin + age * c.spinSpeed);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2);
    ctx.restore();
  }
}

/**
 * Draw one full scene.
 *
 * view = {
 *   aimAngle, aiming, thorn: {x, y, rotation, trail}, popped: bool[],
 *   pops, confetti, grid, selection: {kind,index}, preview: {x,y,w,h},
 *   showLauncher, scale, thumb
 * }
 */
export function drawScene(ctx, assets, level, view = {}) {
  const canvas = ctx.canvas;
  const scale = view.scale || canvas.width / WORLD_WIDTH;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // Background art.
  ctx.drawImage(assets.bg, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  const theme = THEMES[(level.theme || 0) % THEMES.length];
  if (theme.tint) {
    ctx.save();
    ctx.globalCompositeOperation = "soft-light";
    ctx.fillStyle = theme.tint;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.restore();
  }
  if (view.thumb) {
    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.restore();
  }

  // Editor grid.
  if (view.grid) {
    ctx.save();
    ctx.strokeStyle = "rgba(47, 85, 199, 0.11)";
    ctx.lineWidth = 1.5;
    for (let x = 40; x < WORLD_WIDTH; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_HEIGHT);
      ctx.stroke();
    }
    for (let y = 40; y < WORLD_HEIGHT; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_WIDTH, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Field outline. The ball bounces at this line.
  ctx.save();
  ctx.strokeStyle = "rgba(65, 100, 200, 0.24)";
  ctx.lineWidth = 3;
  roundRect(ctx, BOUND, BOUND, WORLD_WIDTH - BOUND * 2, WORLD_HEIGHT - BOUND * 2, 18);
  ctx.stroke();
  ctx.restore();

  if (view.showLauncher !== false) {
    drawLauncher(ctx, level, assets, Boolean(view.aiming), !view.thorn);
    if (view.aiming) drawAim(ctx, level, view.aimAngle);
  }

  for (const s of level.solids) drawSolid(ctx, s);
  for (const s of level.spikes) drawSpike(ctx, assets, s);

  const popped = view.popped || [];
  level.balloons.forEach((b, i) => {
    if (popped[i]) return;
    drawBalloon(ctx, assets, b);
  });

  if (view.thorn) {
    drawTrail(ctx, view.thorn.trail);
    drawThorn(ctx, assets, view.thorn.x, view.thorn.y, view.thorn.rotation, 1, 1);
  }

  drawPops(ctx, assets, view.pops || []);
  drawConfetti(ctx, view.confetti || []);

  if (view.preview) {
    const p = view.preview;
    ctx.save();
    ctx.strokeStyle = "rgba(47, 85, 199, 0.85)";
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    roundRect(ctx, p.x, p.y, p.w, p.h, 8);
    ctx.stroke();
    ctx.fillStyle = "rgba(47, 85, 199, 0.12)";
    ctx.fill();
    ctx.restore();
  }

  if (view.selection) {
    const sel = view.selection;
    ctx.save();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.95)";
    ctx.lineWidth = 5;
    ctx.setLineDash([14, 10]);
    let x = 0, y = 0, w = 0, h = 0, r = 0;
    if (sel.kind === "balloon") {
      const b = level.balloons[sel.index];
      if (b) { x = b[0] - b[2] - 8; y = b[1] - b[2] - 8; w = r = b[2] * 2 + 16; h = b[2] * 2 + 16; }
    } else if (sel.kind === "solid") {
      const s = level.solids[sel.index];
      if (s) { x = s[0] - 6; y = s[1] - 6; w = s[2] + 12; h = s[3] + 12; }
    } else if (sel.kind === "spike") {
      const s = level.spikes[sel.index];
      if (s) { x = s[0] - s[2] / 2 - 6; y = s[1] - s[2] / 2 - 6; w = s[2] + 12; h = s[2] + 12; }
    } else if (sel.kind === "launcher") {
      const l = level.launcher;
      x = l[0] - 54; y = l[1] - 54; w = 108; h = 108;
    }
    if (w) {
      roundRect(ctx, x, y, w, h, 10);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

/** Draw a small preview into a thumbnail canvas. */
export function drawThumbnail(canvas, assets, level) {
  const ctx = canvas.getContext("2d");
  drawScene(ctx, assets, level, { thumb: true, showLauncher: true, scale: canvas.width / WORLD_WIDTH });
}
