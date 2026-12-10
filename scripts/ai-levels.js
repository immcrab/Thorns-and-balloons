// AI level pack page: 50 fan levels built from the original game's art.
import { normalizeLevel } from "./fan-physics.js";
import { loadAssets, drawThumbnail } from "./fan-render.js";
import { createPlayer } from "./fan-player.js";
import { applyUi, uiUrl } from "./fan-ui.js";

const KEY = "thorny-ai-progress-v1";
const packView = document.getElementById("packView");
const playView = document.getElementById("playView");
const grid = document.getElementById("levelGrid");
const filterCount = document.getElementById("filterCount");
const toastEl = document.getElementById("toast");
const overlay = document.getElementById("overlay");
const overlayEmoji = document.getElementById("overlayEmoji");
const overlayTitle = document.getElementById("overlayTitle");
const overlayText = document.getElementById("overlayText");
const overlayMain = document.getElementById("overlayMain");
const overlayMainLabel = document.getElementById("overlayMainLabel");
const overlayMainIcon = document.getElementById("overlayMainIcon");
const overlayBand = document.getElementById("overlayBand");
const overlayBack = document.getElementById("overlayBack");
const gameCanvas = document.getElementById("game");

let data = null;
let levels = [];
let assets = null;
let player = null;
let current = 0;
let openToken = 0;
let state = { filter: "all" };
let progress = loadProgress();
let toastTimer = 0;
let overlayAction = "retry";

function loadProgress() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    return { cleared: raw && raw.cleared ? raw.cleared : {}, last: raw && raw.last ? raw.last : 1 };
  } catch {
    return { cleared: {}, last: 1 };
  }
}

function saveProgress() {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch { /* private mode etc. */ }
}

function clearedCount() {
  return levels.filter((l) => progress.cleared[l.id]).length;
}

function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

function starsFor(n) {
  const full = "★".repeat(Math.max(0, Math.min(5, n)));
  const rest = "★".repeat(Math.max(0, 5 - n));
  return { full, rest };
}

function updateProgressView() {
  const done = clearedCount();
  const total = levels.length || 50;
  document.getElementById("progressCount").textContent = `${done} / ${total}`;
  document.getElementById("progressBar").style.width = `${(done / total) * 100}%`;
  const next = levels.find((l) => !progress.cleared[l.id]);
  const button = document.getElementById("continueBtn");
  const text = next ? "Start the pack" : "Replay the pack";
  if (button) button.setAttribute("aria-label", text);
  const wrap = document.getElementById("progressWrap");
  if (wrap) {
    wrap.setAttribute("aria-valuemax", String(total));
    wrap.setAttribute("aria-valuenow", String(done));
  }
}

function wantedLevel(level) {
  if (state.filter === "cleared") return Boolean(progress.cleared[level.id]);
  if (state.filter === "easy") return level.difficulty <= 2;
  if (state.filter === "medium") return level.difficulty === 3;
  if (state.filter === "hard") return level.difficulty >= 4;
  return true;
}

function renderGrid() {
  if (!assets) return;
  grid.innerHTML = "";
  const shown = levels.filter(wantedLevel);
  filterCount.textContent = shown.length === levels.length
    ? `${levels.length} levels`
    : `${shown.length} of ${levels.length} levels`;

  if (!shown.length) {
    const note = document.createElement("p");
    note.className = "empty-note";
    note.textContent = state.filter === "cleared"
      ? "No cleared levels yet. Pop some balloons first."
      : "No levels in this filter.";
    grid.append(note);
    return;
  }

  for (const level of shown) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "level-card";
    card.dataset.id = String(level.id);
    card.setAttribute("aria-label", `AI made level ${level.id}: ${level.name}. ${level.balloons.length} balloons, ${level.difficulty} of 5 difficulty.${progress.cleared[level.id] ? " Cleared." : ""}`);

    const ribbon = document.createElement("span");
    ribbon.className = "card-ribbon";
    ribbon.textContent = `LV ${level.id}`;
    card.append(ribbon);

    const frame = document.createElement("span");
    frame.className = "card-frame";
    const thumb = document.createElement("canvas");
    thumb.className = "thumb";
    thumb.width = 384;
    thumb.height = 216;
    frame.append(thumb);

    const ai = document.createElement("span");
    ai.className = "card-ai";
    ai.textContent = "AI MADE";
    frame.append(ai);

    if (progress.cleared[level.id]) {
      const done = document.createElement("span");
      done.className = "card-clear";
      done.textContent = "✓";
      done.setAttribute("aria-hidden", "true");
      frame.append(done);
    }

    const info = document.createElement("span");
    info.className = "card-info";
    const name = document.createElement("span");
    name.className = "card-name";
    name.textContent = level.name;
    const meta = document.createElement("span");
    meta.className = "card-meta";
    const stars = document.createElement("span");
    stars.className = "stars";
    const { full, rest } = starsFor(level.difficulty);
    stars.innerHTML = `${full}<span class="off">${rest}</span>`;
    stars.title = `${level.difficulty} of 5 difficulty`;
    const balloons = document.createElement("span");
    balloons.textContent = `${level.balloons.length} balloons`;
    meta.append(stars, balloons);
    info.append(name, meta);
    card.append(frame, info);

    card.addEventListener("click", () => openLevel(level.id - 1));
    grid.append(card);
    drawThumbnail(thumb, assets, level);
  }
}

function setSoundIcon() {
  const muted = Boolean(player && player.getMuted());
  const icon = document.getElementById("soundIcon");
  if (icon) {
    uiUrl(muted ? "soundOff" : "soundOn")
      .then((src) => { icon.src = src; })
      .catch(() => {});
  }
  const button = document.getElementById("soundBtn");
  if (button) {
    const label = muted ? "Unmute sound" : "Mute sound";
    button.setAttribute("aria-label", label);
    button.title = label;
  }
}

function updatePlayHeader() {
  const level = levels[current];
  if (!level) return;
  document.getElementById("playName").textContent = `LEVEL ${level.id}`;
  document.getElementById("playMeta").textContent =
    `${level.name} · ${level.balloons.length} balloons · ${level.solids.length} walls`;
  document.getElementById("balloonLeft").textContent = `${level.balloons.length} balloons`;
  document.getElementById("prevBtn").disabled = current <= 0;
  document.getElementById("nextBtn").disabled = current >= levels.length - 1;
  setSoundIcon();
  document.title = `Level ${level.id}: ${level.name} — AI levels`;
}

function showUiImage(img, key, fallback = "") {
  if (!img) return;
  img.src = fallback;
  uiUrl(key).then((src) => { img.src = src; }).catch(() => {});
}

function setOverlay(which, result) {
  const level = levels[current];
  const win = which === "win";
  overlay.hidden = false;
  overlayMain.onclick = null;
  overlayMainIcon.style.display = "";
  showUiImage(overlayEmoji, win ? "emojiWin" : "emojiSad");
  overlayEmoji.alt = win ? "Happy balloon face" : "Sad balloon face";
  overlayBand.style.backgroundImage = "";
  uiUrl(win ? "completeBand" : "failBand")
    .then((src) => { overlayBand.style.backgroundImage = `url("${src}")`; })
    .catch(() => {});
  if (win) {
    overlayTitle.textContent = "COMPLETE";
    overlayText.textContent = `All ${level.balloons.length} balloon${level.balloons.length === 1 ? "" : "s"} popped with one thorn. Nice aim.`;
    overlayMainLabel.textContent = current < levels.length - 1 ? "Next level" : "Back to levels";
    showUiImage(overlayMainIcon, "right");
    overlayAction = "next";
  } else {
    overlayTitle.textContent = "FAIL";
    overlayText.textContent = result && result.reason === "spike"
      ? "A spike stopped the thorn. Try a line that stays clear of it."
      : "The thorn did not reach every balloon. One thorn, all balloons — try another angle.";
    overlayMainLabel.textContent = "Try again";
    showUiImage(overlayMainIcon, "refresh");
    overlayAction = "retry";
  }
  overlayMain.onclick = () => runOverlayAction();
  overlayBack.onclick = () => showPack();
  window.setTimeout(() => overlayMain.focus({ preventScroll: true }), 30);
}

function runOverlayAction() {
  if (overlayAction === "next") {
    if (current < levels.length - 1) openLevel(current + 1);
    else showPack();
  } else {
    retryLevel();
  }
}

function retryLevel() {
  overlay.hidden = true;
  if (player) player.reset();
  updatePlayHeader();
  gameCanvas.focus({ preventScroll: true });
}

function markCleared(level) {
  if (progress.cleared[level.id]) return;
  progress.cleared[level.id] = true;
  progress.last = level.id;
  saveProgress();
  updateProgressView();
}

function onPlayerChange(info) {
  const left = Math.max(0, info.balloons - info.popped);
  document.getElementById("balloonLeft").textContent = `${left} balloon${left === 1 ? "" : "s"} left`;
  setSoundIcon();
}

function onPlayerEnd(result) {
  if (result.win) markCleared(levels[current]);
  setOverlay(result.win ? "win" : "fail", result);
}

async function openLevel(index) {
  if (!levels.length) return;
  const clamped = Math.max(0, Math.min(index, levels.length - 1));
  if (clamped !== index) return;
  current = clamped;
  const token = ++openToken;

  packView.hidden = true;
  playView.hidden = false;
  document.body.classList.add("in-play");
  overlay.hidden = true;
  updatePlayHeader();
  window.scrollTo(0, 0);
  progress.last = levels[current].id;
  saveProgress();
  try {
    history.replaceState(null, "", `${location.pathname}?level=${levels[current].id}`);
  } catch { /* ignore */ }

  if (player) {
    player.destroy();
    player = null;
  }
  try {
    const next = await createPlayer(gameCanvas, levels[current], {
      onChange: onPlayerChange,
      onEnd: onPlayerEnd,
    });
    if (token !== openToken) {
      next.destroy();
      return;
    }
    player = next;
    updatePlayHeader();
    gameCanvas.focus({ preventScroll: true });
  } catch (err) {
    console.error(err);
    overlay.hidden = false;
    showUiImage(overlayEmoji, "emojiSad");
    overlayEmoji.alt = "Art failed to load";
    overlayBand.style.backgroundImage = "";
    uiUrl("failBand")
      .then((src) => { overlayBand.style.backgroundImage = `url("${src}")`; })
      .catch(() => {});
    overlayTitle.textContent = "ART ERROR";
    overlayText.textContent = "The game images did not load. Check your connection and reload the page.";
    overlayMainLabel.textContent = "Back to levels";
    overlayMainIcon.style.display = "none";
    overlayMain.onclick = () => showPack();
    overlayBack.onclick = () => showPack();
    window.setTimeout(() => overlayMain.focus({ preventScroll: true }), 30);
  }
}

function showPack() {
  openToken += 1;
  if (player) {
    player.destroy();
    player = null;
  }
  playView.hidden = true;
  packView.hidden = false;
  document.body.classList.remove("in-play");
  overlay.hidden = true;
  document.title = "50 AI levels — Thorn and Balloons (fan-made)";
  try {
    history.replaceState(null, "", location.pathname);
  } catch { /* ignore */ }
  renderGrid();
  updateProgressView();
  window.scrollTo(0, 0);
  const start = document.getElementById("continueBtn");
  if (start) start.focus({ preventScroll: true });
}

function trapOverlayFocus(ev) {
  if (ev.key !== "Tab" || overlay.hidden) return;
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

function wireControls() {
  document.getElementById("backBtn").onclick = showPack;
  overlay.addEventListener("keydown", trapOverlayFocus);
  document.getElementById("overlayBack").onclick = showPack;
  document.getElementById("retryBtn").onclick = retryLevel;
  document.getElementById("nextBtn").onclick = () => {
    if (current < levels.length - 1) openLevel(current + 1);
  };
  document.getElementById("prevBtn").onclick = () => {
    if (current > 0) openLevel(current - 1);
  };
  document.getElementById("soundBtn").onclick = () => {
    if (!player) return;
    player.setMuted(!player.getMuted());
    updatePlayHeader();
  };
  document.getElementById("continueBtn").onclick = () => {
    const next = levels.find((l) => !progress.cleared[l.id]);
    openLevel(next ? next.id - 1 : 0);
  };
  document.getElementById("filters").addEventListener("click", (ev) => {
    const chip = ev.target.closest(".chip");
    if (!chip) return;
    state.filter = chip.dataset.filter;
    for (const other of document.querySelectorAll("#filters .chip")) {
      other.setAttribute("aria-pressed", String(other === chip));
    }
    renderGrid();
  });
  window.addEventListener("keydown", (ev) => {
    if (!playView.hidden && ev.key === "Escape") {
      ev.preventDefault();
      showPack();
    }
    if (!playView.hidden && (ev.key === "r" || ev.key === "R") && overlay.hidden && document.activeElement !== gameCanvas) {
      retryLevel();
    }
  });
}

async function init() {
  grid.innerHTML = '<p class="empty-note">Loading the 50 AI levels…</p>';
  applyUi(document).catch((err) => console.error(err));
  wireControls();
  try {
    const [res, art] = await Promise.all([
      fetch("levels/ai-levels.json", { cache: "no-cache" }),
      loadAssets(),
    ]);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
    assets = art;
    levels = (data.levels || []).map((l) => normalizeLevel(l));
    if (!levels.length) throw new Error("No levels in the pack file");
    updateProgressView();
    renderGrid();
    const wanted = Number(new URLSearchParams(location.search).get("level"));
    if (Number.isInteger(wanted) && wanted >= 1 && wanted <= levels.length) openLevel(wanted - 1);
  } catch (err) {
    console.error(err);
    grid.innerHTML = "";
    const note = document.createElement("p");
    note.className = "empty-note";
    note.textContent = "The AI level pack did not load. Reload the page, or check that levels/ai-levels.json is present.";
    grid.append(note);
  }
}

// Small read-only surface, handy for checking a level from the console.
window.fanLevels = {
  openLevel,
  showPack,
  levels: () => levels,
  current: () => levels[current],
  player: () => player,
};

init();
