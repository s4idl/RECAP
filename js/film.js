// The film: what happens on every frame. Preview and export both draw through
// `drawFrame`, so what you see is exactly what you save.

export const W = 1080;
export const H = 1920;
export const FPS = 30;

const INTRO = 24; // title
const FLASH = 3; // title again, for a blink, between photos
const SNAP = 2; // frames a photo takes to land after a cut
const STEPS = [1, 0.7, 0.46, 0.26]; // the last photo leaves in hard steps
const STEP_LEN = 3;
const HOLD = 6 + STEPS.length * STEP_LEN; // extra frames on the last photo
const OUTRO = 40; // title
const TITLE_SIZE = 122;
const TRACKING = -0.024;
const FONT = '"Heros", "Helvetica Neue", Helvetica, Arial, sans-serif';

export const loadFont = () => document.fonts.load(`700 100px "Heros"`, 'recap26');

// ---------- timeline ----------

// "frenetico": bursts of very short shots broken by a longer one, so the eye
// gets something to hold on to. The average stays the same.
const BURST = [1.8, 0.55, 0.55, 0.55, 1.5, 0.55, 0.55, 1.9, 0.55, 0.55, 0.55];
const weight = (i, rhythm) => (rhythm === 'frenetico' ? BURST[i % BURST.length] : 1);

const flashes = (n, length, rhythm) => (rhythm === 'frenetico'
  ? Math.min(Math.floor(n / 5), Math.max(0, Math.round(length / 2.5) - 1)) : 0);

// The film has a fixed length. Every photo appears the same number of times
// ("loops"), as many as it takes to get close to the wanted time per photo.
const budget = (n, length, rhythm) =>
  length * FPS - INTRO - HOLD - OUTRO - flashes(n, length, rhythm) * FLASH;
const MIN_LEN = 2; // frames; any faster and a photo is not really seen

export function pace({ count, length, seconds, rhythm }) {
  if (count < 2) return { loops: 1, max: 1, seconds: count ? 4 : 0, at: () => 4 };
  const at = (loops) => budget(count * loops, length, rhythm) / FPS / (count * loops);
  const max = Math.max(1, Math.floor((at(1) * FPS) / MIN_LEN));
  const loops = Math.max(1, Math.min(max, Math.round(at(1) / seconds)));
  return { loops, max, seconds: Math.max(MIN_LEN / FPS, at(loops)), at };
}

export function buildTimeline({ count, length, seconds, rhythm }) {
  const p = pace({ count, length, seconds, rhythm });
  const n = count * p.loops;
  const blinks = flashes(n, length, rhythm);
  const weights = Array.from({ length: n }, (_, i) => weight(i, rhythm));
  const sum = weights.reduce((a, b) => a + b, 0);
  const unit = (count < 2 ? p.seconds * FPS : budget(n, length, rhythm)) / (sum || 1);
  const shots = [];
  let ideal = INTRO;
  let at = INTRO;
  let blinked = 0;
  for (let i = 0; i < n; i++) {
    if (i && blinked < blinks && i >= ((blinked + 1) * n) / (blinks + 1)) {
      blinked++;
      ideal += FLASH;
      at += FLASH; // no shot here: the title shows
    }
    ideal += weights[i] * unit; // rounding against the running total keeps the length exact
    let len = Math.max(MIN_LEN, Math.round(ideal) - at);
    if (i === n - 1) len += HOLD;
    shots.push({ photo: i % count, start: at, len, k: i });
    at += len;
  }
  return { shots, end: at, total: at + OUTRO };
}

export function shotAt(timeline, frame) {
  const { shots } = timeline;
  let lo = 0;
  let hi = shots.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = shots[mid];
    if (frame < s.start) hi = mid - 1;
    else if (frame >= s.start + s.len) lo = mid + 1;
    else return s;
  }
  return null;
}

// ---------- layout ----------

const BOXES = {
  chica: [540, 720],
  centro: [850, 1160],
  grande: [1080, 1500],
};
const MIX = ['centro', 'chica', 'completa', 'centro', 'grande', 'chica', 'completa', 'grande'];

const modeOf = (layout, k) => (layout === 'mezcla' ? MIX[k % MIX.length] : layout);

// How a photo was arranged by hand: shape of the crop, zoom, and the point of
// the photo (0..1) that stays in the middle.
export const SHAPES = { original: 0, vertical: 4 / 5, cuadrada: 1, historia: W / H };
export const newView = () => ({ shape: 'original', zoom: 1, cx: 0.5, cy: 0.5 });

/** Visible part of the photo, in 0..1 units, never past its edges. */
export function region({ shape, zoom, cx, cy }, w, h, full) {
  const aspect = full ? W / H : SHAPES[shape] || w / h;
  const rw = Math.min(1, (aspect * h) / w) / zoom;
  const rh = Math.min(1, w / (aspect * h)) / zoom;
  const inside = (c, r) => Math.max(0, Math.min(1 - r, c - r / 2));
  return { x: inside(cx, rw), y: inside(cy, rh), w: rw, h: rh, aspect };
}

function place(layout, k, photo) {
  const mode = modeOf(layout, k);
  const full = mode === 'completa';
  const src = region(photo.view, photo.w, photo.h, full);
  if (full) return { w: W, h: H, src };
  const [bw, bh] = BOXES[mode];
  const w = Math.min(bw, bh * src.aspect);
  return { w, h: w / src.aspect, src };
}

/** Scale at which the original has to be decoded to look sharp in the film. */
export function sharpScale(layout, view, w, h) {
  const need = (mode) => {
    const box = place(mode, 0, { view, w, h });
    return box.w / (box.src.w * w);
  };
  const s = layout === 'mezcla' ? Math.max(need('completa'), need('grande')) : need(layout);
  return Math.min(s * 1.05, 4096 / Math.max(w, h));
}

// ---------- colour ----------

export function inkFor(hex) {
  const lin = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return l > 0.36 ? '#111111' : '#ffffff';
}

// ---------- drawing ----------

function drawText(ctx, text, x, y, size, color) {
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const chars = Array.from(text);
  const track = size * TRACKING;
  const widths = chars.map((c) => ctx.measureText(c).width + track);
  let cx = x - (widths.reduce((a, b) => a + b, 0) - track) / 2;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.014; // nudges the bold cut towards black
  chars.forEach((c, i) => {
    ctx.fillText(c, cx, y);
    ctx.strokeText(c, cx, y);
    cx += widths[i];
  });
}

function drawTitle(ctx, title, ink) {
  ctx.font = `700 ${TITLE_SIZE}px ${FONT}`;
  const width = ctx.measureText(title).width * 0.95;
  const size = Math.min(TITLE_SIZE, (TITLE_SIZE * 900) / Math.max(1, width));
  drawText(ctx, title, W / 2, H / 2 + size * 0.36, size, ink);
}

/**
 * @param getPhoto (index) => { image, w, h, label, view } or null
 */
export function drawFrame(ctx, frame, timeline, style, getPhoto) {
  const { color, title, layout, months } = style;
  const ink = inkFor(color);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);

  const shot = shotAt(timeline, frame);
  const photo = shot && getPhoto(shot.photo);
  if (!photo) {
    drawTitle(ctx, title, ink);
    return;
  }

  const t = frame - shot.start;
  const left = shot.len - t; // frames until the cut
  const box = place(layout, shot.k, photo);
  let scale = t < SNAP ? 1 + 0.035 * (SNAP - t) : 1;
  let leaving = false;
  if (shot.k === timeline.shots.length - 1 && left <= STEPS.length * STEP_LEN) {
    scale = STEPS[STEPS.length - Math.ceil(left / STEP_LEN)];
    leaving = true;
  }
  const w = box.w * scale;
  const h = box.h * scale;
  const { image } = photo;
  const { src } = box;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, src.x * image.width, src.y * image.height, src.w * image.width, src.h * image.height,
    (W - w) / 2, (H - h) / 2, w, h);

  if (months && photo.label && !leaving) {
    ctx.save();
    const over = box.h > 1200;
    if (over) {
      ctx.shadowColor = 'rgba(0,0,0,.45)';
      ctx.shadowBlur = 28;
    }
    drawText(ctx, photo.label, W / 2, 1640, 46, over ? '#ffffff' : ink);
    ctx.restore();
  }
}
