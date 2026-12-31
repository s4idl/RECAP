// The film: what happens on every frame. Preview and export both draw through
// `drawFrame`, so what you see is exactly what you save.

export const W = 1080;
export const H = 1920;
export const FPS = 30;

const INTRO = 34; // title, digits rolling
const ROLL = 20; // frames until the digits settle
const HOLD = 16; // extra frames on the last photo
const BLADE = 6; // shutter opening / closing
const OUTRO = 44; // title again
const TITLE_SIZE = 122;
const TRACKING = -0.024;
const FONT = '"Heros", "Helvetica Neue", Helvetica, Arial, sans-serif';

export const loadFont = () => document.fonts.load(`700 100px "Heros"`, 'recap26');

// ---------- timeline ----------

// "acelera": opens slow, hits full shutter speed, eases into the last photo.
function weight(i, n, rhythm) {
  if (rhythm !== 'acelera') return 1;
  const ramp = Math.max(1, Math.min(7, Math.floor(n / 3)));
  const head = Math.max(0, 1 - i / ramp);
  const tail = Math.max(0, 1 - (n - 1 - i) / ramp);
  return 1 + 2.4 * head * head + 1.6 * tail * tail;
}

// The film has a fixed length. Every photo appears the same number of times
// ("loops"), as many as it takes to get close to the wanted time per photo.
const budget = (length) => length * FPS - INTRO - HOLD - OUTRO;
const MIN_LEN = 2; // frames; any faster and a photo is not really seen

export function pace({ count, length, seconds }) {
  if (count < 2) return { loops: 1, max: 1, seconds: count ? 4 : 0, at: () => 4 };
  const at = (loops) => budget(length) / FPS / (count * loops);
  const max = Math.max(1, Math.floor(budget(length) / (count * MIN_LEN)));
  const loops = Math.max(1, Math.min(max, Math.round(budget(length) / FPS / (count * seconds))));
  return { loops, max, seconds: Math.max(MIN_LEN / FPS, at(loops)), at };
}

export function buildTimeline({ count, length, seconds, rhythm }) {
  const p = pace({ count, length, seconds });
  const n = count * p.loops;
  const weights = Array.from({ length: n }, (_, i) => weight(i, n, rhythm));
  const sum = weights.reduce((a, b) => a + b, 0);
  const unit = (count < 2 ? p.seconds * FPS : budget(length)) / (sum || 1);
  const shots = [];
  let ideal = INTRO;
  let at = INTRO;
  for (let i = 0; i < n; i++) {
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

export function fitPhoto(layout, k, w, h) {
  const mode = layout === 'mezcla' ? MIX[k % MIX.length] : layout;
  if (mode === 'completa') {
    const s = Math.max(W / w, H / h);
    return { w: w * s, h: h * s, full: true };
  }
  const [bw, bh] = BOXES[mode];
  const s = Math.min(bw / w, bh / h);
  return { w: w * s, h: h * s, full: false };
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

const easeOut = (t) => 1 - (1 - t) ** 3;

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

function drawTitle(ctx, title, ink, frame) {
  let text = title;
  if (frame < ROLL) {
    // Digits flick through like a shutter counter; the last one settles last.
    const digits = (title.match(/\d/g) || []).length;
    let seen = 0;
    text = title.replace(/\d/g, (d) => {
      const stop = ROLL - (digits - 1 - seen) * 5;
      seen++;
      if (frame >= stop) return d;
      const tick = Math.floor(frame / 2);
      const settle = Math.floor((stop - 1) / 2);
      return String((Number(d) + (settle - tick + 1) * (seen % 2 ? 3 : 7)) % 10);
    });
  }
  ctx.font = `700 ${TITLE_SIZE}px ${FONT}`;
  const width = ctx.measureText(text).width * 0.95;
  const size = Math.min(TITLE_SIZE, (TITLE_SIZE * 900) / Math.max(1, width));
  drawText(ctx, text, W / 2, H / 2 + size * 0.36, size, ink);
}

/**
 * @param getPhoto (index) => { image, w, h, label } or null
 */
export function drawFrame(ctx, frame, timeline, style, getPhoto) {
  const { color, title, layout, months } = style;
  const ink = inkFor(color);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);

  const shot = shotAt(timeline, frame);
  const photo = shot && getPhoto(shot.photo);
  if (!photo) {
    drawTitle(ctx, title, ink, frame < timeline.end ? frame : ROLL);
    return;
  }

  const t = frame - shot.start;
  const first = shot.k === 0;
  const last = shot.k === timeline.shots.length - 1;
  let open = 1;
  if (first) open = Math.min(open, easeOut(Math.min(1, (t + 1) / BLADE)));
  if (last) open = Math.min(open, 1 - easeOut(Math.max(0, 1 - (shot.len - t) / BLADE)));
  if (open < 1) drawTitle(ctx, title, ink, ROLL);

  const box = fitPhoto(layout, shot.k, photo.w, photo.h);
  // Each cut lands with a tiny recoil, then keeps drifting while it is held.
  const scale = 1 + 0.055 * Math.exp(-t / 2) + 0.0007 * t;
  const w = box.w * scale;
  const h = box.h * scale;
  const clipH = (box.full ? H : h) * open;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, (H - clipH) / 2, W, clipH);
  ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo.image, (W - w) / 2, (H - h) / 2, w, h);
  ctx.restore();

  if (months && photo.label && open === 1) {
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
