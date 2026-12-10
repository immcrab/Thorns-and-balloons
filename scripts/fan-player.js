// Play mode shared by the AI level pack and the level maker.
// Physics comes from fan-physics.js, drawing from fan-render.js.

import {
  normalizeLevel, simulateShot, SUBSTEP, WORLD_WIDTH, WORLD_HEIGHT,
} from "./fan-physics.js";
import { loadAssets, drawScene } from "./fan-render.js";

const POP_SOUNDS = ["media/balloon_1.webm", "media/balloon_2.webm", "media/balloon_3.webm", "media/balloon_4.webm"];
const CONFETTI = ["#b18aff", "#ff9ecb", "#8a4dff", "#3550f5", "#17c9b2", "#ff9b3d", "#86df2f", "#f0413f"];

let muted = false;
try {
  muted = localStorage.getItem("thorny-sound-v1") === "off";
} catch { /* storage may be blocked */ }

function playSound(src, volume = 0.35) {
  if (muted) return;
  try {
    const audio = new Audio(src);
    audio.volume = volume;
    const p = audio.play();
    if (p && p.catch) p.catch(() => {});
  } catch { /* ignore */ }
}

function angleTo(level, point) {
  return Math.atan2(point[1] - level.launcher[1], point[0] - level.launcher[0]);
}

function defaultAim(level) {
  if (!level.balloons.length) return 0;
  let sx = 0;
  let sy = 0;
  for (const b of level.balloons) {
    sx += b[0];
    sy += b[1];
  }
  return Math.atan2(sy / level.balloons.length - level.launcher[1], sx / level.balloons.length - level.launcher[0]);
}

/**
 * Create a playable scene on a canvas.
 * options: { onChange, onEnd, autoStart, muted }
 */
export async function createPlayer(canvas, rawLevel, options = {}) {
  const assets = await loadAssets();
  const ctx = canvas.getContext("2d");
  canvas.width = WORLD_WIDTH;
  canvas.height = WORLD_HEIGHT;
  canvas.tabIndex = 0;

  let level = normalizeLevel(rawLevel);
  let phase = "aim";              // aim | fly | won | lost
  let aimAngle = defaultAim(level);
  let aiming = false;
  let pointerId = null;
  let shot = null;
  let elapsed = 0;
  let lastTime = 0;
  let raf = 0;
  let indexHint = 0;
  let effects = [];
  let confetti = [];
  let poppedVisual = level.balloons.map(() => false);
  let endReported = false;
  let endTimer = 0;
  let destroyed = false;

  const notify = () => {
    if (options.onChange) {
      options.onChange({
        phase,
        level,
        aimAngle,
        muted,
        popped: poppedVisual.filter(Boolean).length,
        balloons: level.balloons.length,
      });
    }
  };

  function reset(nextLevel) {
    if (nextLevel) level = normalizeLevel(nextLevel);
    phase = "aim";
    aiming = false;
    pointerId = null;
    shot = null;
    elapsed = 0;
    indexHint = 0;
    effects = [];
    confetti = [];
    poppedVisual = level.balloons.map(() => false);
    endReported = false;
    endTimer = 0;
    aimAngle = defaultAim(level);
    notify();
  }

  function fire(theta) {
    if (phase !== "aim") return false;
    aimAngle = theta;
    aiming = false;
    phase = "fly";
    elapsed = 0;
    indexHint = 0;
    effects = [];
    confetti = [];
    poppedVisual = level.balloons.map(() => false);
    endReported = false;
    shot = simulateShot(level, theta, { recordPath: true, pathEvery: 1 });
    notify();
    return true;
  }

  function toWorld(ev) {
    const rect = canvas.getBoundingClientRect();
    return [
      (ev.clientX - rect.left) * (WORLD_WIDTH / rect.width),
      (ev.clientY - rect.top) * (WORLD_HEIGHT / rect.height),
    ];
  }

  function onDown(ev) {
    if (phase !== "aim" || ev.button !== 0) return;
    ev.preventDefault();
    canvas.focus({ preventScroll: true });
    aiming = true;
    pointerId = ev.pointerId;
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    aimAngle = angleTo(level, toWorld(ev));
    notify();
  }

  function onMove(ev) {
    if (!aiming || phase !== "aim") return;
    aimAngle = angleTo(level, toWorld(ev));
    notify();
  }

  function onUp(ev) {
    if (!aiming || phase !== "aim") return;
    const point = toWorld(ev);
    const dist = Math.hypot(point[0] - level.launcher[0], point[1] - level.launcher[1]);
    aiming = false;
    if (dist > 26) fire(angleTo(level, point));
    else notify();
  }

  function onKey(ev) {
    if (phase === "aim") {
      if (ev.key === "ArrowUp" || ev.key === "ArrowLeft") {
        ev.preventDefault();
        aimAngle -= 0.02;
        notify();
      } else if (ev.key === "ArrowDown" || ev.key === "ArrowRight") {
        ev.preventDefault();
        aimAngle += 0.02;
        notify();
      } else if (ev.key === " ") {
        ev.preventDefault();
        fire(aimAngle);
      }
    }
    if (ev.key === "r" || ev.key === "R") reset();
  }

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", () => { aiming = false; notify(); });
  canvas.addEventListener("keydown", onKey);

  function positionAt(time) {
    if (!shot) return [level.launcher[0], level.launcher[1]];
    const times = shot.pathTimes;
    let i = Math.min(indexHint, times.length - 1);
    while (i < times.length - 1 && times[i + 1] <= time) i++;
    while (i > 0 && times[i] > time) i--;
    indexHint = i;
    const p = shot.path[i] || shot.path[shot.path.length - 1];
    const n = shot.path[Math.min(i + 1, shot.path.length - 1)];
    const span = (times[i + 1] || times[i] + SUBSTEP) - times[i];
    const f = span > 0 ? Math.min(1, Math.max(0, (time - times[i]) / span)) : 0;
    return [p[0] + (n[0] - p[0]) * f, p[1] + (n[1] - p[1]) * f, i];
  }

  function spawnConfetti() {
    confetti = [];
    for (let i = 0; i < 110; i++) {
      confetti.push({
        x: 300 + Math.random() * 1320,
        y: 120 + Math.random() * 260,
        vx: (Math.random() - 0.5) * 260,
        vy: 120 + Math.random() * 300,
        size: 12 + Math.random() * 18,
        spin: Math.random() * 6.28,
        spinSpeed: (Math.random() - 0.5) * 12,
        color: CONFETTI[i % CONFETTI.length],
        age: 0,
      });
    }
  }

  function tick(dt) {
    if (phase !== "fly" || !shot) return;
    elapsed += Math.min(dt, 0.05);
    // Add pop effects and sounds in order of occurrence.
    while (effects.length < shot.pops.length && shot.pops[effects.length].t <= elapsed) {
      const pop = shot.pops[effects.length];
      effects.push({ ...pop, age: 0 });
      poppedVisual[pop.index] = true;
      playSound(POP_SOUNDS[pop.color % POP_SOUNDS.length], 0.3);
      notify();
    }
    for (const e of effects) e.age += dt;

    if (elapsed >= shot.endT) {
      if (shot.reason === "win") {
        phase = "won";
        spawnConfetti();
        playSound("media/firework.webm", 0.35);
      } else {
        phase = "lost";
        playSound("media/fail.webm", 0.35);
      }
      notify();
      endTimer = window.setTimeout(() => {
        if (endReported || destroyed) return;
        endReported = true;
        if (options.onEnd) options.onEnd({ win: shot.reason === "win", reason: shot.reason, level });
      }, shot.reason === "win" ? 650 : 550);
    }
  }

  function frame(now) {
    if (destroyed) return;
    if (!lastTime) lastTime = now;
    const dt = Math.min(0.07, (now - lastTime) / 1000);
    lastTime = now;
    if (phase === "fly") tick(dt);
    for (const c of confetti) c.age += dt;

    let thorn = null;
    if (shot && (phase === "fly" || phase === "won" || phase === "lost")) {
      const [x, y, i] = positionAt(Math.min(elapsed, shot.endT));
      const trail = shot.path.slice(Math.max(0, i - 24), i + 1);
      thorn = { x, y, rotation: elapsed * 14, trail };
    }

    drawScene(ctx, assets, level, {
      aimAngle,
      aiming: phase === "aim" && aiming,
      thorn,
      popped: poppedVisual,
      pops: effects,
      confetti,
    });
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  notify();

  return {
    canvas,
    reset,
    setLevel: (next) => reset(next),
    fire,
    getState: () => ({ phase, level, aimAngle, shot, effects, popped: poppedVisual, muted }),
    setMuted(value) {
      muted = Boolean(value);
      try { localStorage.setItem("thorny-sound-v1", muted ? "off" : "on"); } catch { /* ignore */ }
      notify();
    },
    getMuted: () => muted,
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      clearTimeout(endTimer);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("keydown", onKey);
    },
  };
}
