// Real user-interface art from the original Thorn and Balloons game.
// Frames are cropped from the game's own sprite sheets and rotated back where
// the sheet stores them on their side.

const SHEETS = {
  s0: "images/shared-0-sheet0.webp",
  s1: "images/shared-0-sheet1.webp",
  s2: "images/shared-0-sheet2.webp",
  splash: "images/splash-sheet2.webp",
};

// w/h are the displayed size. `turn` is -1 or 1 when the stored frame is
// rotated in the sheet.
const DEFS = {
  title:        { sheet: "s0", x: 1445, y: 1, w: 1200, h: 240, turn: -1, scale: 0.8 },
  balloons:     { sheet: "s0", x: 1, y: 1, w: 1440, h: 720, turn: -1, scale: 0.8 },
  play:         { sheet: "s1", x: 877, y: 769, w: 144, h: 144 },
  board:        { sheet: "s1", x: 195, y: 435, w: 288, h: 96, turn: -1 },
  emojiWin:     { sheet: "s1", x: 581, y: 387, w: 192, h: 192 },
  emojiSad:     { sheet: "s1", x: 775, y: 387, w: 192, h: 192 },
  home:         { sheet: "s2", x: 1, y: 129, w: 96, h: 96 },
  refresh:      { sheet: "s2", x: 129, y: 1, w: 96, h: 96 },
  soundOn:      { sheet: "s2", x: 99, y: 257, w: 96, h: 96 },
  soundOff:     { sheet: "s2", x: 1, y: 257, w: 96, h: 96 },
  back:         { sheet: "s2", x: 129, y: 129, w: 96, h: 96 },
  left:         { sheet: "s1", x: 293, y: 769, w: 144, h: 144 },
  right:        { sheet: "s1", x: 585, y: 769, w: 144, h: 144 },
  completeBand: { sheet: "s0", x: 1851, y: 1, w: 1440, h: 162, turn: -1, scale: 0.55 },
  failBand:     { sheet: "s0", x: 1687, y: 1, w: 1440, h: 162, turn: 1, scale: 0.55 },
  splash1:      { sheet: "splash", x: 1, y: 1, w: 240, h: 240 },
  splash2:      { sheet: "splash", x: 257, y: 1, w: 240, h: 240 },
  splash3:      { sheet: "splash", x: 1, y: 257, w: 240, h: 240 },
  splash4:      { sheet: "splash", x: 257, y: 257, w: 240, h: 240 },
};

const images = new Map();
const crops = new Map();

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Cannot load ${src}`));
    img.src = src;
  });
}

function sheet(name) {
  if (!images.has(name)) images.set(name, loadImage(SHEETS[name]));
  return images.get(name);
}

function crop(key) {
  if (crops.has(key)) return crops.get(key);
  const def = DEFS[key];
  if (!def) return Promise.reject(new Error(`Unknown UI sprite: ${key}`));
  const promise = sheet(def.sheet).then((img) => {
    const scale = def.scale || 1;
    const W = Math.max(1, Math.round(def.w * scale));
    const H = Math.max(1, Math.round(def.h * scale));
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (def.turn === -1) {
      // Stored on its side, reading bottom to top.
      ctx.translate(0, H);
      ctx.rotate(-Math.PI / 2);
      ctx.drawImage(img, def.x, def.y, def.h, def.w, 0, 0, H, W);
    } else if (def.turn === 1) {
      ctx.translate(W, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, def.x, def.y, def.h, def.w, 0, 0, H, W);
    } else {
      ctx.drawImage(img, def.x, def.y, def.w, def.h, 0, 0, W, H);
    }
    return canvas.toDataURL("image/png");
  });
  crops.set(key, promise);
  return promise;
}

/** Promise of a data URL for one UI sprite. */
export function uiUrl(key) {
  return crop(key);
}

/** Swap every [data-ui] placeholder to the real game art. */
export async function applyUi(root = document) {
  const nodes = Array.from(root.querySelectorAll("[data-ui]"));
  await Promise.all(nodes.map(async (node) => {
    const key = node.getAttribute("data-ui");
    if (!key) return;
    try {
      const url = await uiUrl(key);
      if (node.tagName === "IMG") node.src = url;
      else node.style.backgroundImage = `url("${url}")`;
    } catch (err) {
      console.error(err);
    }
  }));
}
