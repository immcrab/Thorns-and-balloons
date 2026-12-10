// Level maker for the fan level studio.
// Everything is local: drafts and saved levels live in this browser only.
import {
  normalizeLevel, START_LEVEL, BALLOON_COLORS, BALLOON_SIZES,
  WORLD_WIDTH, WORLD_HEIGHT, hitTest, THORN_RADIUS,
} from "./fan-physics.js";
import { loadAssets, drawScene, drawThumbnail, THEMES } from "./fan-render.js";
import { createPlayer } from "./fan-player.js";
import { applyUi, uiUrl } from "./fan-ui.js";

const DRAFT_KEY = "thorny-maker-draft-v1";
const LEVELS_KEY = "thorny-my-levels-v1";
const GRID = 40;

const $ = (id) => document.getElementById(id);
const editorCanvas = $("editor");
const playCanvas = $("playCanvas");
const nameInput = $("levelName");
const inspector = $("inspector");
const myLevelsEl = $("myLevels");
const toastEl = $("toast");
const ioModal = $("ioModal");
const ioText = $("ioText");

let assets = null;
let level = normalizeLevel({ ...START_LEVEL });
let currentId = null;
let saved = loadSaved();
let selection = null;
let settings = { tool: "balloon", color: 0, radius: 64, grid: true, snap: true };
let undoStack = [];
let redoStack = [];
let drag = null;
let preview = null;
let playing = false;
let player = null;
let playToken = 0;
let dirty = false;
let draftTimer = 0;
let renderQueued = false;
let toastTimer = 0;

/* ------------------------------- storage ------------------------------- */

function loadSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(LEVELS_KEY));
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && item.id && item.data && Array.isArray(item.data.balloons));
  } catch {
    return [];
  }
}

function persistSaved() {
  try {
    localStorage.setItem(LEVELS_KEY, JSON.stringify(saved));
  } catch {
    toast("The browser is full. Delete a saved level, then try again.");
  }
}

function restoreDraft() {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY));
    if (!raw || !raw.level) return false;
    level = normalizeLevel({ ...raw.level, author: "you" });
    nameInput.value = raw.level.name || level.name;
    level.name = nameInput.value;
    currentId = raw.id || null;
    if (raw.settings && typeof raw.settings === "object") {
      settings = { ...settings, ...raw.settings };
    }
    return true;
  } catch {
    return false;
  }
}

function saveDraftSoon() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(persistDraft, 350);
}

function persistDraft() {
  clearTimeout(draftTimer);
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      level: levelData(),
      id: currentId,
      settings,
      savedAt: Date.now(),
    }));
    $("draftState").textContent = "Draft kept in this browser";
  } catch {
    $("draftState").textContent = "Draft could not be kept (storage full)";
  }
}

/* ------------------------------- helpers ------------------------------- */

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function snapValue(value) {
  return settings.snap ? Math.round(value / GRID) * GRID : Math.round(value);
}

function storedLevel(data) {
  return {
    name: data.name,
    author: "you",
    theme: data.theme,
    launcher: [data.launcher[0], data.launcher[1]],
    balloons: data.balloons.map((b) => [b[0], b[1], b[2], b[3]]),
    solids: data.solids.map((s) => [s[0], s[1], s[2], s[3]]),
    spikes: data.spikes.map((s) => [s[0], s[1], s[2]]),
  };
}

function levelData() {
  return {
    name: nameInput.value.trim() || "Untitled level",
    author: "you",
    theme: level.theme,
    launcher: [level.launcher[0], level.launcher[1]],
    balloons: level.balloons.map((b) => [b[0], b[1], b[2], b[3]]),
    solids: level.solids.map((s) => [s[0], s[1], s[2], s[3]]),
    spikes: level.spikes.map((s) => [s[0], s[1], s[2]]),
  };
}

function snapshot() {
  return JSON.stringify({ ...levelData(), name: nameInput.value });
}

function restoreSnapshot(text) {
  try {
    const raw = JSON.parse(text);
    level = normalizeLevel({ ...raw, author: "you" });
    nameInput.value = raw.name || "My new level";
    level.name = nameInput.value;
    selection = null;
    dirty = true;
    renderInspector();
    buildPalette();
    afterMutation();
  } catch {
    toast("That undo step was not valid.");
  }
}

function pushUndo(snap = snapshot()) {
  undoStack.push(snap);
  if (undoStack.length > 80) undoStack.shift();
  redoStack = [];
  updateToolState();
}

function markDirty() {
  dirty = true;
  saveDraftSoon();
}

function afterMutation() {
  markDirty();
  requestRender();
  updateStats();
  updateToolState();
  refreshSaveState();
}

function pointInSolid(x, y, pad = 0) {
  return level.solids.some((s) => x > s[0] - pad && x < s[0] + s[2] + pad && y > s[1] - pad && y < s[1] + s[3] + pad);
}

function balloonTouchesWall(b) {
  return level.solids.some((s) => {
    const cx = clamp(b[0], s[0], s[0] + s[2]);
    const cy = clamp(b[1], s[1], s[1] + s[3]);
    return Math.hypot(b[0] - cx, b[1] - cy) < b[2] * 0.62;
  });
}

function balloonTouchesSpike(b) {
  return level.spikes.some((s) => Math.hypot(b[0] - s[0], b[1] - s[1]) < b[2] * 0.55 + s[2] * 0.3);
}

function launcherIsClear(x, y) {
  return !pointInSolid(x, y, THORN_RADIUS + 14);
}

/* ------------------------------- drawing ------------------------------- */

function requestRender() {
  if (renderQueued || playing) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (!playing) renderEditor();
  });
}

function renderEditor() {
  if (!assets) return;
  const ctx = editorCanvas.getContext("2d");
  drawScene(ctx, assets, level, {
    grid: settings.grid,
    selection: selection && selection.index < selectionList(selection.kind).length ? selection : null,
    preview,
    showLauncher: true,
    aimAngle: null,
  });
}

function selectionList(kind) {
  if (kind === "balloon") return level.balloons;
  if (kind === "solid") return level.solids;
  if (kind === "spike") return level.spikes;
  return [level.launcher];
}

function renderMyLevels() {
  myLevelsEl.innerHTML = "";
  if (!assets) return;
  if (!saved.length) {
    const note = document.createElement("div");
    note.className = "saved-empty";
    note.textContent = "No saved levels yet. Build one, then press Save.";
    myLevelsEl.append(note);
    return;
  }
  const sorted = saved.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  for (const item of sorted) {
    const card = document.createElement("div");
    card.className = "my-level";
    const thumb = document.createElement("canvas");
    thumb.width = 344;
    thumb.height = 194;
    card.append(thumb);
    drawThumbnail(thumb, assets, normalizeLevel({ ...item.data, author: "you" }));

    const info = document.createElement("div");
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = item.name || item.data.name || "Untitled level";
    const meta = document.createElement("div");
    meta.className = "meta";
    const count = document.createElement("span");
    count.textContent = `${(item.data.balloons || []).length} balloons`;
    const badge = document.createElement("span");
    badge.className = "badge badge-you";
    badge.style.fontSize = "8.5px";
    badge.style.padding = "3px 6px";
    badge.textContent = "Made by you";
    meta.append(count, badge);
    const actions = document.createElement("div");
    actions.className = "mini-actions";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "mini-btn";
    open.textContent = "Open";
    open.onclick = () => openSaved(item);
    const del = document.createElement("button");
    del.type = "button";
    del.className = "mini-btn danger";
    del.textContent = "Delete";
    del.onclick = () => deleteSaved(item);
    actions.append(open, del);
    info.append(name, meta, actions);
    card.append(info);
    myLevelsEl.append(card);
  }
}

function updateStats() {
  const b = level.balloons.length;
  const s = level.solids.length;
  const k = level.spikes.length;
  $("objectCount").textContent = `${b} balloon${b === 1 ? "" : "s"} · ${s} wall${s === 1 ? "" : "s"} · ${k} spike${k === 1 ? "" : "s"}`;
}

function refreshSaveState() {
  const el = $("saveState");
  if (!currentId) {
    el.textContent = "Not saved yet";
    return;
  }
  const item = saved.find((s) => s.id === currentId);
  if (!item) {
    el.textContent = "Not in My levels";
    return;
  }
  const same = JSON.stringify(levelData()) === JSON.stringify(item.data);
  if (same) dirty = false;
  el.textContent = same ? "Saved in My levels" : "Unsaved changes";
}

function updateToolState() {
  for (const btn of document.querySelectorAll("#tools [data-tool]")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.tool === settings.tool));
  }
  $("gridToggle").setAttribute("aria-pressed", String(settings.grid));
  $("snapToggle").setAttribute("aria-pressed", String(settings.snap));
  const hasSel = Boolean(selection);
  $("undoBtn").disabled = playing || !undoStack.length;
  $("redoBtn").disabled = playing || !redoStack.length;
  $("dupBtn").disabled = playing || !hasSel || selection.kind === "launcher";
  $("delBtn").disabled = playing || !hasSel || selection.kind === "launcher";
  const note = $("stageNote");
  const labels = {
    select: "<strong>MADE BY YOU</strong> · drag things to move them",
    balloon: "<strong>MADE BY YOU</strong> · click to place a balloon",
    wall: "<strong>MADE BY YOU</strong> · drag to draw a wall",
    spike: "<strong>MADE BY YOU</strong> · click to place a spike",
    launcher: "<strong>MADE BY YOU</strong> · click to move the launch spot",
    eraser: "<strong>MADE BY YOU</strong> · click something to remove it",
  };
  if (!playing) note.innerHTML = labels[settings.tool] || labels.balloon;
  editorCanvas.classList.toggle("select-mode", settings.tool === "select");
}

/* ------------------------------- palette ------------------------------- */

function balloonCanvas(colorIndex, size) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  if (!assets) return canvas;
  const ctx = canvas.getContext("2d");
  const color = BALLOON_COLORS[colorIndex];
  const img = assets.balloons[color.sheet === "balloon-sheet2" ? 1 : 0];
  const draw = size * 0.96;
  ctx.drawImage(img, color.sx, color.sy, 240, 240, (size - draw) / 2, (size - draw) / 2, draw, draw);
  return canvas;
}

function buildToolIcons() {
  if (!assets) return;
  const balloon = document.querySelector('[data-art="balloon"]');
  if (balloon) balloon.replaceChildren(balloonCanvas(1, 28));

  const wall = document.querySelector('[data-art="wall"]');
  if (wall) {
    const c = document.createElement("canvas");
    c.width = 28;
    c.height = 28;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "rgba(53, 87, 190, 0.16)";
    ctx.beginPath(); ctx.roundRect(4, 10, 22, 13, 4); ctx.fill();
    const grad = ctx.createLinearGradient(0, 7, 0, 21);
    grad.addColorStop(0, "#5b87f8");
    grad.addColorStop(1, "#3d6df0");
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.roundRect(2, 7, 24, 14, 4); ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#2d55c7";
    ctx.beginPath(); ctx.roundRect(3, 8, 22, 12, 3); ctx.stroke();
    wall.replaceChildren(c);
  }

  const spike = document.querySelector('[data-art="spike"]');
  if (spike) {
    const c = document.createElement("canvas");
    c.width = 28;
    c.height = 28;
    c.getContext("2d").drawImage(assets.props, 1, 1, 96, 96, 2, 2, 24, 24);
    spike.replaceChildren(c);
  }

  const launcher = document.querySelector('[data-art="launcher"]');
  if (launcher) {
    const c = document.createElement("canvas");
    c.width = 28;
    c.height = 28;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
    ctx.strokeStyle = "#3f63d8";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(14, 14, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.drawImage(assets.props, 71, 385, 64, 64, 7, 7, 14, 14);
    launcher.replaceChildren(c);
  }
}

function buildPalette() {
  const colors = $("balloonColors");
  colors.innerHTML = "";
  BALLOON_COLORS.forEach((color, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "swatch";
    btn.title = color.name;
    btn.setAttribute("aria-label", `${color.name} balloons`);
    btn.setAttribute("aria-pressed", String(settings.color === i));
    btn.append(balloonCanvas(i, 40));
    btn.addEventListener("click", () => {
      settings.color = i;
      if (selection && selection.kind === "balloon" && level.balloons[selection.index]) {
        pushUndo();
        level.balloons[selection.index][3] = i;
        afterMutation();
        renderInspector();
      }
      for (const other of colors.querySelectorAll(".swatch")) {
        other.setAttribute("aria-pressed", String(other === btn));
      }
    });
    colors.append(btn);
  });

  const sizes = $("balloonSizes");
  sizes.innerHTML = "";
  BALLOON_SIZES.forEach((size) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "size-chip";
    btn.textContent = size.name;
    btn.setAttribute("aria-pressed", String(settings.radius === size.radius));
    btn.addEventListener("click", () => {
      settings.radius = size.radius;
      if (selection && selection.kind === "balloon" && level.balloons[selection.index]) {
        pushUndo();
        level.balloons[selection.index][2] = size.radius;
        afterMutation();
        renderInspector();
      }
      for (const other of sizes.querySelectorAll(".size-chip")) {
        other.setAttribute("aria-pressed", String(other === btn));
      }
    });
    sizes.append(btn);
  });

  const themes = $("themes");
  themes.innerHTML = "";
  THEMES.forEach((theme, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "swatch";
    btn.title = `${theme.name} background`;
    btn.setAttribute("aria-label", `${theme.name} background`);
    btn.setAttribute("aria-pressed", String((level.theme || 0) === i));
    const c = document.createElement("canvas");
    c.width = 40;
    c.height = 40;
    const ctx = c.getContext("2d");
    if (assets) {
      ctx.drawImage(assets.bg, 0, 0, 40, 40);
      if (theme.tint) {
        ctx.fillStyle = theme.tint;
        ctx.fillRect(0, 0, 40, 40);
      }
    }
    btn.append(c);
    btn.addEventListener("click", () => {
      pushUndo();
      level.theme = i;
      for (const other of themes.querySelectorAll(".swatch")) {
        other.setAttribute("aria-pressed", String(other === btn));
      }
      afterMutation();
    });
    themes.append(btn);
  });
}

/* ------------------------------- inspector ------------------------------- */

function numberField(labelText, value, min, max, onChange) {
  const label = document.createElement("label");
  label.className = "field";
  label.append(document.createTextNode(labelText));
  const input = document.createElement("input");
  input.type = "number";
  input.value = String(Math.round(value));
  input.min = String(min);
  input.max = String(max);
  input.step = "1";
  input.addEventListener("change", () => {
    const num = Number(input.value);
    if (!Number.isFinite(num)) {
      renderInspector();
      return;
    }
    pushUndo();
    onChange(clamp(num, min, max));
    afterMutation();
    renderInspector();
  });
  label.append(input);
  return label;
}

function renderInspector() {
  inspector.innerHTML = "";
  if (!selection) {
    const note = document.createElement("p");
    note.className = "inspector-empty";
    note.textContent = "Use the Select tool, then click a balloon, wall or spike to change it here.";
    inspector.append(note);
    updateToolState();
    return;
  }
  const list = selectionList(selection.kind);
  if (selection.index >= list.length) {
    selection = null;
    renderInspector();
    return;
  }

  const title = document.createElement("div");
  title.style.cssText = "display:flex;align-items:center;gap:7px;margin-bottom:10px;font-weight:900;font-size:13px";
  const dot = document.createElement("span");
  dot.style.cssText = "width:9px;height:9px;border-radius:50%;background:linear-gradient(135deg,#a13bbd,#3d6df0)";
  title.append(dot, document.createTextNode(
    selection.kind === "balloon" ? "Balloon"
      : selection.kind === "solid" ? "Wall"
        : selection.kind === "spike" ? "Spike" : "Launch spot",
  ));
  inspector.append(title);

  const grid = document.createElement("div");
  grid.className = "field-grid";

  if (selection.kind === "balloon") {
    const b = level.balloons[selection.index];
    grid.append(
      numberField("X", b[0], 30, WORLD_WIDTH - 30, (v) => { b[0] = v; }),
      numberField("Y", b[1], 30, WORLD_HEIGHT - 30, (v) => { b[1] = v; }),
      numberField("Size", b[2], 24, 170, (v) => { b[2] = v; }),
    );
    inspector.append(grid);
    const label = document.createElement("div");
    label.style.cssText = "font-size:11px;font-weight:900;color:var(--ink-mute);margin:12px 0 6px;text-transform:uppercase;letter-spacing:.07em";
    label.textContent = "Colour";
    inspector.append(label);
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:6px;flex-wrap:wrap";
    BALLOON_COLORS.forEach((color, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "swatch";
      btn.style.cssText = "width:28px;height:28px";
      btn.title = color.name;
      btn.setAttribute("aria-label", color.name);
      btn.setAttribute("aria-pressed", String(b[3] === i));
      btn.append(balloonCanvas(i, 26));
      btn.addEventListener("click", () => {
        pushUndo();
        b[3] = i;
        afterMutation();
        renderInspector();
      });
      row.append(btn);
    });
    inspector.append(row);
  } else if (selection.kind === "solid") {
    const s = level.solids[selection.index];
    grid.append(
      numberField("X", s[0], 0, WORLD_WIDTH - 40, (v) => { s[0] = v; s[2] = Math.min(s[2], WORLD_WIDTH - s[0]); }),
      numberField("Y", s[1], 0, WORLD_HEIGHT - 40, (v) => { s[1] = v; s[3] = Math.min(s[3], WORLD_HEIGHT - s[1]); }),
      numberField("Width", s[2], 40, WORLD_WIDTH - s[0], (v) => { s[2] = v; }),
      numberField("Height", s[3], 40, WORLD_HEIGHT - s[1], (v) => { s[3] = v; }),
    );
    inspector.append(grid);
  } else if (selection.kind === "spike") {
    const s = level.spikes[selection.index];
    grid.append(
      numberField("X", s[0], 30, WORLD_WIDTH - 30, (v) => { s[0] = v; }),
      numberField("Y", s[1], 30, WORLD_HEIGHT - 30, (v) => { s[1] = v; }),
      numberField("Size", s[2], 40, 170, (v) => { s[2] = v; }),
    );
    inspector.append(grid);
    const hint = document.createElement("p");
    hint.className = "inspector-empty";
    hint.style.marginTop = "8px";
    hint.textContent = "The thorn loses the shot if it touches a spike.";
    inspector.append(hint);
  } else {
    const l = level.launcher;
    grid.append(
      numberField("X", l[0], 60, WORLD_WIDTH - 60, (v) => { if (launcherIsClear(v, l[1])) l[0] = v; else toast("Keep the launch spot out of the walls."); }),
      numberField("Y", l[1], 60, WORLD_HEIGHT - 60, (v) => { if (launcherIsClear(l[0], v)) l[1] = v; else toast("Keep the launch spot out of the walls."); }),
    );
    inspector.append(grid);
  }

  const actions = document.createElement("div");
  actions.className = "inspector-actions";
  if (selection.kind !== "launcher") {
    const del = document.createElement("button");
    del.type = "button";
    del.className = "btn";
    del.textContent = "Delete";
    del.addEventListener("click", deleteSelected);
    actions.append(del);
    const dup = document.createElement("button");
    dup.type = "button";
    dup.className = "btn";
    dup.textContent = "Duplicate";
    dup.addEventListener("click", duplicateSelected);
    actions.append(dup);
  } else {
    const note = document.createElement("p");
    note.className = "inspector-empty";
    note.textContent = "The thorn starts here. Move it with the Launch spot tool or these fields.";
    inspector.append(note);
  }
  inspector.append(actions);
  updateToolState();
}

/* ------------------------------- selection ------------------------------- */

function deleteSelected() {
  if (!selection || selection.kind === "launcher") {
    toast("The launch spot cannot be deleted. Move it instead.");
    return;
  }
  const list = selectionList(selection.kind);
  if (!list.length) return;
  pushUndo();
  list.splice(selection.index, 1);
  selection = null;
  afterMutation();
  renderInspector();
  toast("Deleted.");
}

function duplicateSelected() {
  if (!selection || selection.kind === "launcher") {
    toast("Select a balloon, wall or spike first.");
    return;
  }
  pushUndo();
  const list = selectionList(selection.kind);
  const original = list[selection.index];
  if (!original) return;
  let copy;
  if (selection.kind === "balloon") {
    copy = [original[0] + GRID * 2, original[1] + GRID * 2, original[2], original[3]];
    copy[0] = clamp(copy[0], 30, WORLD_WIDTH - 30);
    copy[1] = clamp(copy[1], 30, WORLD_HEIGHT - 30);
  } else if (selection.kind === "solid") {
    copy = [clamp(original[0] + GRID * 2, 0, WORLD_WIDTH - original[2]), clamp(original[1] + GRID * 2, 0, WORLD_HEIGHT - original[3]), original[2], original[3]];
  } else {
    copy = [clamp(original[0] + GRID * 2, 30, WORLD_WIDTH - 30), clamp(original[1] + GRID * 2, 30, WORLD_HEIGHT - 30), original[2]];
  }
  list.push(copy);
  selection = { kind: selection.kind, index: list.length - 1 };
  afterMutation();
  renderInspector();
  toast("Duplicated.");
}

/* ------------------------------- pointer ------------------------------- */

function toWorld(ev) {
  const rect = editorCanvas.getBoundingClientRect();
  return [
    (ev.clientX - rect.left) * (WORLD_WIDTH / rect.width),
    (ev.clientY - rect.top) * (WORLD_HEIGHT / rect.height),
  ];
}

function placeBalloon(x, y) {
  if (level.balloons.length >= 30) {
    toast("That is enough balloons for one level (30).");
    return;
  }
  const r = settings.radius;
  const bx = clamp(snapValue(x), 30 + r, WORLD_WIDTH - 30 - r);
  const by = clamp(snapValue(y), 30 + r, WORLD_HEIGHT - 30 - r);
  if (level.balloons.some((b) => Math.hypot(b[0] - bx, b[1] - by) < b[2] + r + 6)) {
    toast("That balloon is too close to another one.");
    return;
  }
  const candidate = [bx, by, r, settings.color];
  if (balloonTouchesWall(candidate)) {
    toast("Balloons cannot sit inside a wall.");
    return;
  }
  if (balloonTouchesSpike(candidate)) {
    toast("Move the balloon away from the spike.");
    return;
  }
  if (Math.hypot(bx - level.launcher[0], by - level.launcher[1]) < 80) {
    toast("Leave some space around the launch spot.");
    return;
  }
  pushUndo();
  level.balloons.push(candidate);
  selection = { kind: "balloon", index: level.balloons.length - 1 };
  afterMutation();
  renderInspector();
}

function placeSpike(x, y) {
  if (level.spikes.length >= 14) {
    toast("14 spikes is the limit for one level.");
    return;
  }
  const sx = clamp(snapValue(x), 30, WORLD_WIDTH - 30);
  const sy = clamp(snapValue(y), 30, WORLD_HEIGHT - 30);
  if (Math.hypot(sx - level.launcher[0], sy - level.launcher[1]) < 110) {
    toast("Keep the launch spot clear of spikes.");
    return;
  }
  pushUndo();
  level.spikes.push([sx, sy, 96]);
  selection = { kind: "spike", index: level.spikes.length - 1 };
  afterMutation();
  renderInspector();
}

function addWall(x0, y0, x1, y1) {
  if (level.solids.length >= 40) {
    toast("40 walls is the limit for one level.");
    return;
  }
  let x = Math.min(x0, x1);
  let y = Math.min(y0, y1);
  let w = Math.abs(x1 - x0);
  let h = Math.abs(y1 - y0);
  if (w < 40 || h < 40) {
    x = snapValue(x);
    y = snapValue(y);
    w = 240;
    h = 60;
  }
  w = clamp(w, 40, WORLD_WIDTH - Math.max(0, x));
  h = clamp(h, 40, WORLD_HEIGHT - Math.max(0, y));
  x = clamp(x, 0, WORLD_WIDTH - w);
  y = clamp(y, 0, WORLD_HEIGHT - h);
  const hitLauncher = level.launcher[0] > x - 30 && level.launcher[0] < x + w + 30 &&
    level.launcher[1] > y - 30 && level.launcher[1] < y + h + 30;
  if (hitLauncher) {
    toast("Do not build a wall over the launch spot.");
    return;
  }
  pushUndo();
  level.solids.push([x, y, w, h]);
  selection = { kind: "solid", index: level.solids.length - 1 };
  afterMutation();
  renderInspector();
}

function deleteAt(point) {
  const hit = hitTest(level, point, 10);
  if (!hit) return;
  if (hit.kind === "launcher") {
    toast("The launch spot cannot be deleted.");
    return;
  }
  pushUndo();
  selectionList(hit.kind).splice(hit.index, 1);
  selection = null;
  afterMutation();
  renderInspector();
}

function onPointerDown(ev) {
  if (playing || ev.button !== 0) return;
  ev.preventDefault();
  editorCanvas.focus({ preventScroll: true });
  const p = toWorld(ev);
  const snapped = [snapValue(p[0]), snapValue(p[1])];
  drag = null;
  preview = null;

  if (settings.tool === "select") {
    const hit = hitTest(level, p, 14);
    if (hit) {
      selection = hit;
      if (hit.kind !== "launcher") {
        drag = { mode: "move", kind: hit.kind, index: hit.index, start: p, before: snapshot(), moved: false, original: [...selectionList(hit.kind)[hit.index]] };
      } else {
        const l = level.launcher;
        drag = { mode: "move", kind: "launcher", index: 0, start: p, before: snapshot(), moved: false, original: [l[0], l[1]] };
      }
    } else {
      selection = null;
    }
    renderInspector();
    requestRender();
    return;
  }

  if (settings.tool === "balloon") {
    placeBalloon(p[0], p[1]);
    return;
  }
  if (settings.tool === "wall") {
    drag = { mode: "wall", start: snapped };
    preview = { x: snapped[0], y: snapped[1], w: 0, h: 0 };
    requestRender();
    return;
  }
  if (settings.tool === "spike") {
    placeSpike(p[0], p[1]);
    return;
  }
  if (settings.tool === "launcher") {
    const x = clamp(snapValue(p[0]), 70, WORLD_WIDTH - 70);
    const y = clamp(snapValue(p[1]), 70, WORLD_HEIGHT - 70);
    if (!launcherIsClear(x, y)) {
      toast("Keep the launch spot out of the walls.");
      return;
    }
    pushUndo();
    level.launcher = [x, y];
    selection = { kind: "launcher", index: 0 };
    afterMutation();
    renderInspector();
    return;
  }
  if (settings.tool === "eraser") {
    deleteAt(p);
  }
}

function onPointerMove(ev) {
  if (playing || !drag) return;
  const p = toWorld(ev);
  if (drag.mode === "wall") {
    const snapped = [snapValue(p[0]), snapValue(p[1])];
    preview = {
      x: Math.min(drag.start[0], snapped[0]),
      y: Math.min(drag.start[1], snapped[1]),
      w: Math.abs(snapped[0] - drag.start[0]),
      h: Math.abs(snapped[1] - drag.start[1]),
    };
    requestRender();
    return;
  }
  if (drag.mode === "move") {
    const dx = p[0] - drag.start[0];
    const dy = p[1] - drag.start[1];
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      undoStack.push(drag.before);
      if (undoStack.length > 80) undoStack.shift();
      redoStack = [];
    }
    if (!drag.moved) return;
    const orig = drag.original;
    if (drag.kind === "balloon") {
      const b = level.balloons[drag.index];
      if (!b) return;
      b[0] = clamp(snapValue(orig[0] + dx), 30 + b[2], WORLD_WIDTH - 30 - b[2]);
      b[1] = clamp(snapValue(orig[1] + dy), 30 + b[2], WORLD_HEIGHT - 30 - b[2]);
    } else if (drag.kind === "solid") {
      const s = level.solids[drag.index];
      if (!s) return;
      s[0] = clamp(snapValue(orig[0] + dx), 0, WORLD_WIDTH - s[2]);
      s[1] = clamp(snapValue(orig[1] + dy), 0, WORLD_HEIGHT - s[3]);
    } else if (drag.kind === "spike") {
      const s = level.spikes[drag.index];
      if (!s) return;
      s[0] = clamp(snapValue(orig[0] + dx), 30, WORLD_WIDTH - 30);
      s[1] = clamp(snapValue(orig[1] + dy), 30, WORLD_HEIGHT - 30);
    } else if (drag.kind === "launcher") {
      const x = clamp(snapValue(orig[0] + dx), 70, WORLD_WIDTH - 70);
      const y = clamp(snapValue(orig[1] + dy), 70, WORLD_HEIGHT - 70);
      if (launcherIsClear(x, y)) level.launcher = [x, y];
    }
    markDirty();
    requestRender();
    updateStats();
    if (drag.kind === "launcher") renderInspector();
  }
}

function onPointerUp(ev) {
  if (playing || !drag) return;
  if (drag.mode === "wall") {
    const p = toWorld(ev);
    const snapped = [snapValue(p[0]), snapValue(p[1])];
    preview = null;
    addWall(drag.start[0], drag.start[1], snapped[0], snapped[1]);
  } else if (drag.mode === "move" && drag.moved) {
    afterMutation();
    if (drag.kind === "launcher") renderInspector();
  }
  drag = null;
  requestRender();
}

/* ------------------------------- save / load ------------------------------- */

function saveLevel() {
  const data = levelData();
  if (!nameInput.value.trim()) {
    nameInput.value = "Untitled level";
    data.name = nameInput.value;
    level.name = nameInput.value;
  }
  const now = Date.now();
  if (currentId) {
    const idx = saved.findIndex((s) => s.id === currentId);
    if (idx >= 0) saved[idx] = { ...saved[idx], name: data.name, updatedAt: now, data };
    else saved.unshift({ id: currentId, name: data.name, updatedAt: now, data });
  } else {
    currentId = `my-${now}-${Math.random().toString(36).slice(2, 7)}`;
    saved.unshift({ id: currentId, name: data.name, updatedAt: now, data });
  }
  persistSaved();
  persistDraft();
  dirty = false;
  renderMyLevels();
  refreshSaveState();
  toast("Saved in My levels. Only you can see it.");
}

function openSaved(item) {
  const currentSaved = currentId ? saved.find((s) => s.id === currentId) : null;
  const currentMatches = currentSaved && JSON.stringify(levelData()) === JSON.stringify(currentSaved.data);
  if (dirty && !currentMatches) {
    if (!window.confirm("Open this level? The current unsaved edits will be replaced.")) return;
  }
  if (playing) stopPlay();
  level = normalizeLevel({ ...item.data, author: "you" });
  nameInput.value = item.name || item.data.name || "Untitled level";
  level.name = nameInput.value;
  currentId = item.id;
  selection = null;
  undoStack = [];
  redoStack = [];
  dirty = false;
  persistDraft();
  updateStats();
  renderInspector();
  buildPalette();
  requestRender();
  updateToolState();
  refreshSaveState();
  toast("Opened. Made by you.");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function deleteSaved(item) {
  if (!window.confirm(`Delete “${item.name || "this level"}” from My levels? You cannot undo this.`)) return;
  saved = saved.filter((s) => s.id !== item.id);
  persistSaved();
  if (currentId === item.id) {
    currentId = null;
    dirty = true;
    refreshSaveState();
  }
  renderMyLevels();
  toast("Deleted from My levels.");
}

function newLevel() {
  if (dirty && !window.confirm("Start a new level? The current unsaved edits will be replaced.")) return;
  if (playing) stopPlay();
  level = normalizeLevel({ ...START_LEVEL, name: "My new level", author: "you" });
  nameInput.value = "My new level";
  currentId = null;
  selection = null;
  undoStack = [];
  redoStack = [];
  dirty = false;
  persistDraft();
  updateStats();
  renderInspector();
  buildPalette();
  requestRender();
  updateToolState();
  refreshSaveState();
  toast("New level started.");
}

function undo() {
  if (playing || !undoStack.length) return;
  redoStack.push(snapshot());
  restoreSnapshot(undoStack.pop());
}

function redo() {
  if (playing || !redoStack.length) return;
  undoStack.push(snapshot());
  restoreSnapshot(redoStack.pop());
}

/* ------------------------------- play mode ------------------------------- */

function validateForPlay() {
  if (!level.balloons.length) return "Add at least one balloon before you test the level.";
  if (!launcherIsClear(level.launcher[0], level.launcher[1])) return "Move the launch spot out of the walls.";
  if (level.balloons.some((b) => balloonTouchesWall(b))) return "A balloon is inside a wall. Move it before testing.";
  return null;
}

function setEditingControlsDisabled(disabled) {
  const nodes = document.querySelectorAll(
    ".maker-tools button, .maker-tools input, .maker-side button, #saveBtn, #undoBtn, #redoBtn, #dupBtn, #delBtn, #newBtn, #ioBtn, #levelName",
  );
  for (const node of nodes) node.disabled = disabled;
}

async function startPlay() {
  const problem = validateForPlay();
  if (problem) {
    toast(problem);
    return;
  }
  if (!assets) return;
  const token = ++playToken;
  playing = true;
  player = null;
  $("playOverlay").hidden = true;
  $("playHud").hidden = false;
  $("stageNote").hidden = true;
  $("editor").style.display = "none";
  playCanvas.hidden = false;
  $("playBtn").classList.add("is-stop");
  $("playBtnLabel").textContent = "Stop";
  setEditingControlsDisabled(true);
  updateToolState();
  try {
    const next = await createPlayer(playCanvas, levelData(), {
      onChange(info) {
        $("playLeft").textContent = `${info.balloons - info.popped} balloon${info.balloons - info.popped === 1 ? "" : "s"} left`;
      },
      onEnd(result) {
        showPlayOverlay(result);
      },
    });
    if (token !== playToken || !playing) {
      next.destroy();
      return;
    }
    player = next;
    $("playLeft").textContent = `${level.balloons.length} balloons`;
    updateMuteButton();
    playCanvas.focus({ preventScroll: true });
  } catch (err) {
    console.error(err);
    toast("The play test could not start. Reload the page and try again.");
    stopPlay();
  }
}

function stopPlay() {
  playToken += 1;
  if (player) {
    player.destroy();
    player = null;
  }
  playing = false;
  $("playOverlay").hidden = true;
  $("playHud").hidden = true;
  playCanvas.hidden = true;
  $("editor").style.display = "block";
  $("stageNote").hidden = false;
  $("playBtn").classList.remove("is-stop");
  $("playBtnLabel").textContent = "Test play";
  setEditingControlsDisabled(false);
  updateToolState();
  requestRender();
  editorCanvas.focus({ preventScroll: true });
}

function trapPlayFocus(ev) {
  if (ev.key !== "Tab") return;
  const overlay = $("playOverlay");
  if (overlay.hidden) return;
  const focusable = [...overlay.querySelectorAll("button:not([disabled])")];
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (ev.shiftKey && document.activeElement === first) {
    ev.preventDefault();
    last.focus();
  } else if (!ev.shiftKey && document.activeElement === last) {
    ev.preventDefault();
    first.focus();
  }
}

function updateMuteButton() {
  const button = $("hudMute");
  if (!button) return;
  const muted = player ? player.getMuted() : false;
  const icon = $("hudMuteIcon");
  if (icon) {
    uiUrl(muted ? "soundOff" : "soundOn")
      .then((src) => { icon.src = src; })
      .catch(() => {});
  }
  const label = muted ? "Unmute sound" : "Mute sound";
  button.setAttribute("aria-label", label);
  button.title = label;
}

function showPlayOverlay(result) {
  const overlay = $("playOverlay");
  const win = Boolean(result.win);
  overlay.hidden = false;
  const emoji = $("playEmoji");
  if (emoji) {
    emoji.src = "";
    uiUrl(win ? "emojiWin" : "emojiSad")
      .then((src) => { emoji.src = src; })
      .catch(() => {});
    emoji.alt = win ? "Happy balloon face" : "Sad balloon face";
  }
  const band = $("playOverlayBand");
  if (band) {
    band.style.backgroundImage = "";
    uiUrl(win ? "completeBand" : "failBand")
      .then((src) => { band.style.backgroundImage = `url("${src}")`; })
      .catch(() => {});
  }
  if (win) {
    $("playOverlayTitle").textContent = "COMPLETE";
    $("playOverlayText").textContent = `All ${level.balloons.length} balloon${level.balloons.length === 1 ? "" : "s"} popped with one thorn. Save it for later.`;
    $("overlayRetry").textContent = "Play again";
  } else {
    $("playOverlayTitle").textContent = "FAIL";
    $("playOverlayText").textContent = result.reason === "spike"
      ? "A spike ended the shot. Move the spike, or find another line."
      : "The thorn did not reach every balloon. Adjust the level, or try another angle.";
    $("overlayRetry").textContent = "Try again";
  }
  $("overlayRetry").onclick = () => {
    overlay.hidden = true;
    if (player) player.reset();
    playCanvas.focus({ preventScroll: true });
  };
  $("overlayEdit").onclick = stopPlay;
  window.setTimeout(() => $("overlayRetry").focus({ preventScroll: true }), 30);
}

/* ------------------------------- export / import ------------------------------- */

function openIO() {
  ioText.value = JSON.stringify(levelData(), null, 2);
  ioModal.hidden = false;
  ioText.focus();
}

function closeIO() {
  ioModal.hidden = true;
}

function downloadText(text) {
  try {
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "thorn-and-balloons-level.json";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast("Download started.");
  } catch {
    toast("Download failed. Copy the text instead.");
  }
}

function importLevels() {
  let parsed;
  try {
    parsed = JSON.parse(ioText.value);
  } catch {
    toast("That text is not valid level JSON.");
    return;
  }
  const candidates = [];
  if (parsed && parsed.format === "thorny-level" && parsed.level) candidates.push(parsed.level);
  else if (parsed && Array.isArray(parsed.levels)) candidates.push(...parsed.levels);
  else if (Array.isArray(parsed)) candidates.push(...parsed);
  else if (parsed && Array.isArray(parsed.balloons)) candidates.push(parsed);

  if (!candidates.length) {
    toast("No level found in that text.");
    return;
  }
  let imported = 0;
  for (const candidate of candidates.slice(0, 40)) {
    if (!candidate || !Array.isArray(candidate.balloons)) continue;
    const data = normalizeLevel({
      ...candidate,
      author: "you",
      name: (candidate.name || "Imported level").slice(0, 60),
    });
    data.name = candidate.name || "Imported level";
    const id = `my-${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${imported}`;
    const stored = storedLevel(data);
    saved.unshift({ id, name: stored.name, updatedAt: Date.now(), data: stored });
    imported += 1;
  }
  if (!imported) {
    toast("No playable level found in that text.");
    return;
  }
  persistSaved();
  renderMyLevels();
  toast(`${imported} level${imported === 1 ? "" : "s"} imported into My levels.`);
}

/* ------------------------------- wiring ------------------------------- */

function setTool(tool) {
  if (playing) return;
  settings.tool = tool;
  selection = selection || null;
  preview = null;
  updateToolState();
  updateStats();
  requestRender();
  if (tool !== "select") {
    // keep the selection so the palette can still recolour a balloon if the user wants
  }
}

function begin() {
  editorCanvas.width = WORLD_WIDTH;
  editorCanvas.height = WORLD_HEIGHT;
  playCanvas.width = WORLD_WIDTH;
  playCanvas.height = WORLD_HEIGHT;

  buildPalette();
  buildToolIcons();
  if (settings.tool === "select" && !selection) renderInspector();
  else renderInspector();
  updateStats();
  updateToolState();
  refreshSaveState();
  renderMyLevels();
  requestRender();
}

async function init() {
  applyUi(document).catch((err) => console.error(err));
  try {
    assets = await loadAssets();
  } catch (err) {
    console.error(err);
    toast("The game art did not load. Reload the page to try again.");
    return;
  }
  restoreDraft();
  nameInput.value = level.name || "My new level";
  level.name = nameInput.value;
  begin();

  // tools
  $("tools").addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-tool]");
    if (!btn) return;
    setTool(btn.dataset.tool);
  });
  $("gridToggle").addEventListener("click", () => {
    settings.grid = !settings.grid;
    updateToolState();
    requestRender();
    saveDraftSoon();
  });
  $("snapToggle").addEventListener("click", () => {
    settings.snap = !settings.snap;
    updateToolState();
    saveDraftSoon();
  });
  editorCanvas.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  editorCanvas.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    if (playing) return;
    deleteAt(toWorld(ev));
  });

  $("saveBtn").addEventListener("click", saveLevel);
  $("newBtn").addEventListener("click", newLevel);
  $("undoBtn").addEventListener("click", undo);
  $("redoBtn").addEventListener("click", redo);
  $("dupBtn").addEventListener("click", duplicateSelected);
  $("delBtn").addEventListener("click", deleteSelected);
  $("playBtn").addEventListener("click", () => {
    if (playing) stopPlay();
    else startPlay();
  });
  $("hudStop").addEventListener("click", stopPlay);
  $("hudMute").addEventListener("click", () => {
    if (!player) return;
    player.setMuted(!player.getMuted());
    updateMuteButton();
  });
  $("hudRetry").addEventListener("click", () => {
    $("playOverlay").hidden = true;
    if (player) player.reset();
    playCanvas.focus({ preventScroll: true });
  });
  $("playOverlay").addEventListener("keydown", trapPlayFocus);

  nameInput.addEventListener("input", () => {
    level.name = nameInput.value;
    markDirty();
    refreshSaveState();
  });

  // export / import
  $("ioBtn").addEventListener("click", openIO);
  $("ioClose").addEventListener("click", closeIO);
  ioModal.addEventListener("click", (ev) => {
    if (ev.target === ioModal) closeIO();
  });
  $("ioCurrent").addEventListener("click", () => {
    ioText.value = JSON.stringify({ format: "thorny-level", version: 1, level: levelData() }, null, 2);
  });
  $("ioAll").addEventListener("click", () => {
    ioText.value = JSON.stringify({
      format: "thorny-level-pack",
      version: 1,
      levels: saved.map((s) => s.data),
    }, null, 2);
  });
  $("ioDownload").addEventListener("click", () => downloadText(ioText.value || "{}"));
  $("ioImport").addEventListener("click", importLevels);

  window.addEventListener("keydown", (ev) => {
    const tag = (ev.target && ev.target.tagName) || "";
    const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (ev.key === "Escape") {
      if (!ioModal.hidden) { closeIO(); return; }
      if (playing) { stopPlay(); return; }
      selection = null;
      renderInspector();
      requestRender();
      return;
    }
    if (playing || typing) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      if (ev.shiftKey) redo(); else undo();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "y") {
      ev.preventDefault();
      redo();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "d") {
      ev.preventDefault();
      duplicateSelected();
      return;
    }
    if (ev.key === "Delete" || ev.key === "Backspace") {
      ev.preventDefault();
      deleteSelected();
      return;
    }
    const keys = { v: "select", b: "balloon", w: "wall", s: "spike", l: "launcher", e: "eraser" };
    const tool = keys[ev.key.toLowerCase()];
    if (tool && !ev.ctrlKey && !ev.metaKey) setTool(tool);
  });

  window.addEventListener("pagehide", persistDraft);
  window.addEventListener("beforeunload", persistDraft);
}

init();

// A small surface for checking the maker from the console.
window.fanMaker = {
  getLevel: () => levelData(),
  getSaved: () => saved,
  setTool,
  startPlay,
  stopPlay,
  saveLevel,
};
