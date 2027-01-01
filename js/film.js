// The film. It is a list of scenes; for any frame, `frameAt` says which photos
// are on screen and where, and `paintFrame` draws that. Preview and export both
// use them, so what you see is exactly what you save.

export const W = 1080;
export const H = 1920;
export const FPS = 30;

export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const INTRO = 32; // title: small, full width, then only the year
const OUTRO = 46; // title: small, then full width
const CARD = 7; // giant card that opens each month
const STAT = 15; // each "your year in numbers" card
const FINALE = { fill: 26, hold: 16, empty: 14 }; // mosaic of the whole year
const GAP = 12; // between photos in grids
const SIDE = 88; // strip on the left where the month stands, never under a photo
const TITLE_SIZE = 122;
const TRACKING = -0.03;
const FONT = '"Recap Black", "Helvetica Neue", Helvetica, Arial, sans-serif';

export const loadFont = () => document.fonts.load(`900 100px "Recap Black"`, 'recap26');

// ---------- framing ----------

const BOXES = {
  chica: [540, 720],
  centro: [850, 1160],
  grande: [1080, 1500],
};
const MIX = ['centro', 'chica', 'completa', 'centro', 'grande', 'chica', 'completa', 'grande'];

// How a photo was arranged by hand: shape of the crop, zoom, and the point of
// the photo (0..1) that stays in the middle.
export const SHAPES = { original: 0, vertical: 4 / 5, cuadrada: 1, historia: W / H };
export const newView = () => ({ shape: 'original', zoom: 1, cx: 0.5, cy: 0.5 });

/** Visible part of the photo, in 0..1 units, never past its edges. */
export function region({ shape, zoom, cx, cy }, w, h, forced) {
  const aspect = forced || SHAPES[shape] || w / h;
  const rw = Math.min(1, (aspect * h) / w) / zoom;
  const rh = Math.min(1, w / (aspect * h)) / zoom;
  const inside = (c, r) => Math.max(0, Math.min(1 - r, c - r / 2));
  return { x: inside(cx, rw), y: inside(cy, rh), w: rw, h: rh, aspect };
}

function boxFor(layout, k, photo) {
  const mode = layout === 'mezcla' ? MIX[k % MIX.length] : layout;
  if (mode === 'completa') return [W, H];
  return contain(photo, ...BOXES[mode]);
}
function contain(photo, bw, bh) {
  const { aspect } = region(photo.view, photo.w, photo.h);
  const w = Math.min(bw, bh * aspect);
  return [w, w / aspect];
}

// ---------- motion ----------

const clamp = (t) => Math.max(0, Math.min(1, t));
const out = (t) => 1 - 2 ** (-9 * clamp(t)) * (1 - clamp(t)); // fast in, soft landing
const inOut = (t) => ((t = clamp(t)) < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);
const lerp = (a, b, t) => a + (b - a) * t;
const land = (t) => (t < 1 ? 1.07 : t < 2 ? 1.03 : 1); // recoil after a hard cut
const pop = (t) => (t < 1 ? 0.86 : t < 2 ? 0.96 : 1);

function shuffled(n, seed) {
  const list = Array.from({ length: n }, (_, i) => i);
  let s = seed * 7919 + 17;
  for (let i = n - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** The nearest musical division (half, quarter...) not much longer than `step`. */
function onBeat(step, { beat }) {
  if (!beat) return step;
  let g = beat;
  while (g > step * 1.15) g /= 2;
  return g;
}

function cell(i, cols, rows) {
  const w = (W - GAP * (cols + 1)) / cols;
  const h = (H - GAP * (rows + 1)) / rows;
  return {
    x: GAP + (i % cols) * (w + GAP) + w / 2,
    y: GAP + Math.floor(i / cols) * (h + GAP) + h / 2,
    w,
    h,
  };
}

// ---------- scenes ----------
//
// Each scene has `size` (length measured in average shots) and `layers(t, s)`:
// t = frames since it started; s = { len, unit, ids, v, ... }. A layer is a
// photo centred on x, y. `max` is the widest it gets, for choosing resolution.

// Bursts of very short shots broken by a longer one, so the eye gets something
// to hold on to.
const BEAT = [1.8, 0.55, 0.55, 0.55, 1.5, 0.55, 0.55, 1.9, 0.55, 0.55, 0.55];

const SCENES = {
  // Shutter: photo after photo, hard cuts.
  rafaga: {
    size: (n) => n,
    prepare(s) {
      const w = s.ids.map((_, i) => BEAT[(i + s.v * 3) % BEAT.length]);
      const sum = w.reduce((a, b) => a + b, 0);
      let at = 0;
      const cuts = w.map((x) => { const c = (at / sum) * s.len; at += x; return c; });
      // On the beat if they fit, on half of it if not.
      const grids = s.beat ? [s.beat / 2, s.beat / 4] : [];
      s.cuts = [...grids.map((g) => cuts.map((c) => Math.round(Math.round(c / g) * g))), cuts.map(Math.round)]
        .find((list) => list.every((c, i) => !i || c > list[i - 1]) && list.at(-1) < s.len - 1) || cuts.map(Math.floor);
    },
    layers(t, s, photos, layout) {
      let i = s.cuts.length - 1;
      while (i > 0 && s.cuts[i] > t) i--;
      const id = s.ids[i];
      // A photo cut to itself changes size, as if the camera punched in.
      const again = s.ids[i - 1] === id;
      const [w, h] = boxFor(again ? 'mezcla' : layout, again ? i : s.first + i, photos[id]);
      const z = land(t - s.cuts[i]);
      return { layers: [{ id, x: W / 2, y: H / 2, w: w * z, h: h * z, max: w }], headline: s.chapter % 2 === 1 && h <= 1200 ? (H - h) / 2 : 0 };
    },
  },

  // Grid: cells pop in scattered order, trade photos, then the camera dives into one.
  cuadricula: {
    size: (n) => n * 0.45 + 4.2,
    layers(t, s) {
      const n = s.ids.length;
      const { cols } = s;
      const rows = n / cols;
      const order = shuffled(n, s.v + n);
      const step = onBeat(Math.max(1, Math.min(s.unit * 0.45, (s.len * 0.6) / n)), s);
      const full = step * n;
      const dive = Math.max(8, s.unit * 1.5);
      const trades = Math.max(0, Math.min(2, Math.floor((t - full) / Math.max(3, s.unit * 0.8))));
      const hero = order[0];
      const target = cell(hero, cols, rows);
      const k = cols === rows ? inOut((t - (s.len - dive)) / dive) : 0;
      const zoom = lerp(1, W / target.w, k);
      const layers = [];
      for (let i = 0; i < n; i++) {
        const age = t - order.indexOf(i) * step;
        if (age < 0) continue;
        const c = cell(i, cols, rows);
        const z = zoom * pop(age);
        layers.push({
          id: s.ids[(i + trades * (cols + 1)) % n],
          x: W / 2 + (c.x - lerp(W / 2, target.x, k)) * zoom,
          y: H / 2 + (c.y - lerp(H / 2, target.y, k)) * zoom,
          w: c.w * z,
          h: c.h * z,
          max: cols === rows && i === hero ? W : c.w,
        });
      }
      return { layers, blur: k > 0 && k < 1 };
    },
  },

  // Three bands sliding in from alternate sides.
  bandas: {
    size: () => 4.6,
    layers(t, s) {
      const n = s.ids.length;
      const go = Math.max(8, s.unit * 1.6);
      let moving = false;
      const layers = s.ids.map((id, i) => {
        const p = out((t + 1 - i * Math.max(2, s.unit * 0.6)) / go);
        if (p > 0 && p < 0.98) moving = true;
        const off = (1 - p) * (i % 2 ? 1 : -1);
        const c = cell(i, 1, n);
        return { id, x: c.x + off * W, y: c.y, w: c.w, h: c.h, max: c.w };
      });
      return { layers, blur: moving };
    },
  },

  // Contact strip whipping past and braking on its last photo.
  carrete: {
    size: (n) => n * 0.8,
    layers(t, s) {
      const w = 820;
      const h = 1060;
      const flat = s.v % 2 === 1;
      const pitch = (flat ? w : h) + GAP * 2;
      const p = inOut((t + 1) / (s.len - Math.max(4, s.unit * 0.8)));
      const at = p * (s.ids.length - 1);
      const layers = [];
      s.ids.forEach((id, i) => {
        const d = (i - at) * pitch;
        if (Math.abs(d) > (flat ? W + w : H + h) / 2) return;
        layers.push({ id, x: W / 2 + (flat ? d : 0), y: H / 2 + (flat ? 0 : d), w, h, max: w });
      });
      return { layers, blur: p > 0.004 && p < 0.996 };
    },
  },

  // Prints dealt on top of each other along a diagonal.
  cascada: {
    size: (n) => n * 0.65 + 1.6,
    layers(t, s, photos) {
      const n = s.ids.length;
      const step = onBeat(Math.max(1, Math.min(s.unit * 0.65, (s.len * 0.75) / n)), s);
      const side = s.v % 2 ? -1 : 1;
      const layers = [];
      s.ids.forEach((id, i) => {
        const age = t - i * step;
        if (age < 0) return;
        const k = i / (n - 1) - 0.5;
        const [w, h] = contain(photos[id], 600, 760);
        const z = land(age);
        layers.push({ id, x: W / 2 + side * k * 400, y: H / 2 + k * 980, w: w * z, h: h * z, max: w });
      });
      return { layers };
    },
  },

  // Tunnel: each photo grows out of the middle of the one before.
  tunel: {
    size: (n) => n * 1.15 + 0.8,
    layers(t, s) {
      const step = s.unit * 1.15;
      const grow = step * 1.7;
      const layers = [];
      s.ids.forEach((id, i) => {
        const p = i ? clamp((t - (i - 1) * step - step * 0.5) / grow) : 1;
        if (p <= 0) return;
        const z = i ? lerp(0.04, 1, inOut(p * 0.98 + 0.02)) : 1;
        if (z >= 1) layers.length = 0; // it covers everything before it
        layers.push({ id, x: W / 2, y: H / 2, w: W * z, h: H * z, max: W });
      });
      return { layers, blur: true };
    },
  },

  // The whole year at once, then it empties and leaves the title behind.
  mosaico: {
    layers(t, s) {
      const n = s.ids.length;
      const rows = n / s.cols;
      const inOrder = shuffled(n, 5);
      const outOrder = shuffled(n, 11);
      const layers = [];
      for (let i = 0; i < n; i++) {
        const age = t - (inOrder[i] / n) * FINALE.fill;
        const gone = t - FINALE.fill - FINALE.hold - (outOrder[i] / n) * FINALE.empty;
        if (age < 0 || gone >= 0) continue;
        const c = cell(i, s.cols, rows);
        const z = pop(age);
        layers.push({ id: s.ids[i], x: c.x, y: c.y, w: c.w * z, h: c.h * z, max: c.w });
      }
      return { layers, title: t > FINALE.fill + FINALE.hold };
    },
  },

  // Without a mosaic, the last photo leaves in hard steps instead.
  salida: {
    layers(t, s, photos, layout) {
      const id = s.ids[0];
      const [w, h] = boxFor(layout, s.first, photos[id]);
      const z = [1, 1, 0.7, 0.46, 0.26][Math.min(4, Math.floor(t / 3))];
      return { layers: [{ id, x: W / 2, y: H / 2, w: w * z, h: h * z, max: w }] };
    },
  },
};

// Each month is a chapter: its card, a burst, and one of these. Which one comes
// first changes from month to month. `aspect` is the shape it crops photos to.
const SPECIALS = [
  { type: 'cuadricula', n: 9, cols: 3, aspect: W / H },
  { type: 'carrete', n: 5, aspect: 820 / 1060 },
  { type: 'cascada', n: 5 },
  { type: 'cuadricula', n: 4, cols: 2, aspect: W / H },
  { type: 'tunel', n: 4, aspect: W / H },
  { type: 'bandas', n: 3, aspect: 1056 / 624 },
];

/** What can be picked for a month, besides 'auto'. */
export const EFFECTS = ['solo', 'cuadricula', 'carrete', 'cascada', 'tunel', 'bandas'];

// A 3x3 is fine with eight photos: a single one shows twice.
const enough = ({ n }, count) => n <= count + (n === 9);
export const effectFits = (effect, count) =>
  effect === 'auto' || effect === 'solo' || SPECIALS.some((s) => s.type === effect && enough(s, count));

/** Share of the photos left after cropping them to `aspect`, 0..1. */
function kept(aspects, aspect) {
  if (!aspect || !aspects.length) return 1;
  return aspects.reduce((sum, a) => sum + Math.min(a / aspect, aspect / a), 0) / aspects.length;
}

const MOSAICS = [[5, 8], [4, 6], [3, 4], [2, 3], [2, 2]];

// The year goes by once, in order. When there are few photos they repeat inside
// their own month, never across months.
function write(groups, loops) {
  const scenes = [];
  const seen = {};
  let from = 0;
  groups.forEach(({ label, n: distinct, effect = 'auto', aspects = [] }, chapter) => {
    const add = (type, n, cols) => {
      const v = seen[type] = (seen[type] ?? -1) + 1;
      const ids = Array.from({ length: n }, (_, i) => from + ((at + i) % distinct));
      scenes.push({ type, n, cols, v, ids, first: from + at, label, chapter });
      at += n;
    };
    let at = 0;
    if (label) scenes.push({ type: 'tarjeta', label, chapter });
    const slots = distinct * loops;
    for (let round = 0; at < slots; round++) {
      const left = slots - at;
      const burstBefore = (n) => { const rest = Math.max(0, left - n); return rest <= 5 ? rest : 4; };
      const fits = (s) => {
        if (!enough(s, left) || !enough(s, distinct)) return false;
        if (effect !== 'auto') return s.type === effect;
        // Left to itself, never an effect that would throw away half the photo.
        const from = at + burstBefore(s.n);
        const its = aspects.length ? Array.from({ length: s.n }, (_, i) => aspects[(from + i) % distinct]) : [];
        return kept(its, s.aspect) >= 0.55;
      };
      const order = SPECIALS.map((_, i) => SPECIALS[(chapter + round + i) % SPECIALS.length]);
      const special = effect === 'solo' ? null
        : effect === 'auto' ? order.find(fits) : SPECIALS.find(fits);
      if (!special) { add('rafaga', left); break; }
      const burst = burstBefore(special.n);
      if (burst) add('rafaga', burst);
      add(special.type, special.n, special.cols);
    }
    from += distinct;
  });
  return scenes;
}

// ---------- timeline ----------

const finaleFor = (count) => MOSAICS.find(([c, r]) => c * r <= count);
const FINALE_LEN = FINALE.fill + FINALE.hold + FINALE.empty;
const EXIT_LEN = 15;
const MIN_UNIT = 2.5; // frames per photo; any faster and nothing is really seen

const SLOW = 0.5; // seconds per photo that still feel like a shutter

const countOf = (groups) => groups.reduce((sum, g) => sum + g.n, 0);

function plan({ groups, length, stats = [] }, loops) {
  const scenes = write(groups, loops);
  const mosaic = groups.some((g) => g.effect !== 'solo') && finaleFor(countOf(groups));
  let room = length * FPS - INTRO - OUTRO - (mosaic ? FINALE_LEN : EXIT_LEN) - stats.length * STAT;
  let size = 0;
  for (const s of scenes) {
    if (s.type === 'tarjeta') room -= CARD;
    else size += SCENES[s.type].size(s.n);
  }
  return { scenes, mosaic, unit: room / size };
}

/** How many times each photo comes up, and the average time it gets. */
export function pace(opts) {
  if (countOf(opts.groups) < 2) return { loops: 1, max: 1, seconds: 4, at: () => 4 };
  const at = (loops) => plan(opts, loops).unit / FPS;
  const guess = at(1);
  const max = Math.max(1, Math.floor((guess * FPS) / MIN_UNIT));
  // Left to itself, photos only repeat when a single pass would drag.
  const wanted = opts.seconds || (guess <= SLOW ? guess : 0.2);
  const loops = Math.max(1, Math.min(max, Math.round(guess / wanted)));
  return { loops, max, seconds: at(loops), at };
}

/**
 * @param opts.groups [{ label, n, effect, aspects }] photos per month, in the order given
 * @param opts.months whether the month is written beside the photos
 * @param opts.seconds wanted per photo, 0 to decide by itself
 * @param opts.bpm tempo of the song the video will be used with, 0 for none
 */
export function buildFilm(opts) {
  const { groups, length, bpm = 0 } = opts;
  const count = countOf(groups);
  const single = count < 2;
  const { scenes, mosaic, unit } = single
    ? { scenes: write(groups, 1), unit: 4 * FPS }
    : plan(opts, pace(opts).loops);

  const sizes = scenes.map((s) => (s.type === 'tarjeta' ? CARD : SCENES[s.type].size(s.n) * unit));
  const list = [...scenes];
  const add = (s, size) => { list.push(s); sizes.push(size); };
  if (!mosaic) {
    const last = scenes.at(-1);
    add({ type: 'salida', v: 0, first: last.first + last.n - 1, ids: [last.ids.at(-1)], label: last.label }, EXIT_LEN);
  }
  if (!single) for (const stat of opts.stats || []) add({ type: 'dato', ...stat }, STAT);
  if (mosaic) {
    const [cols, rows] = mosaic;
    const n = cols * rows;
    add({ type: 'mosaico', cols, v: 0, ids: Array.from({ length: n }, (_, i) => Math.floor((i * count) / n)) }, FINALE_LEN);
  }

  // Scenes start on the beat (or a clean fraction of it). The grid is counted
  // from frame zero, so rounding never drifts away from the song.
  let beat = bpm ? (60 / bpm) * FPS : 0;
  while (beat > 10) beat /= 2;
  const end = single ? 0 : length * FPS;
  const starts = (grid) => {
    let ideal = INTRO;
    let step = 0;
    return [...sizes, 0].map((size) => {
      step = Math.max(step + 1, Math.round(ideal / grid));
      ideal += size;
      return Math.round(step * grid);
    });
  };
  let at = beat ? starts(beat) : null;
  if (!at || (end && at.at(-1) > end - OUTRO / 2)) {
    beat = 0; // too much to fit on the grid: keep the length instead
    let ideal = INTRO;
    at = [...sizes, 0].map((size) => { const r = Math.round(ideal); ideal += size; return r; });
  }
  list.forEach((s, i) => {
    s.start = at[i];
    s.len = at[i + 1] - at[i];
    s.unit = unit;
    s.beat = beat;
    SCENES[s.type]?.prepare?.(s);
  });
  return { months: opts.months, scenes: list, outro: at.at(-1), total: end || at.at(-1) + OUTRO };
}

/**
 * Makes room for the month. Photos that fill the screen fill what is left of
 * it; those that already leave enough margin stay where they are.
 */
function beside(layers, type) {
  if (type === 'carrete') return layers;
  const k = (W - SIDE) / W;
  return layers.map((l) => {
    if ((type === 'rafaga' || type === 'salida') && l.max <= W - SIDE * 2) return l;
    const fills = type !== 'cascada' && (type !== 'rafaga' && type !== 'salida' || Math.abs(l.h * W - l.w * H) < W);
    return { ...l, x: SIDE + l.x * k, w: l.w * k, h: fills ? l.h : l.h * k };
  });
}

const CARDS = ['ancho', 'pila', 'vertical'];

/**
 * What is on screen. `steps` holds one list of layers, or several slices of
 * the same frame when something moves fast (motion blur, like a real shutter).
 */
export function frameAt(film, frame, layout, photos, slices = 14) {
  const s = film.scenes.find((x) => frame >= x.start && frame < x.start + x.len);
  if (!s) {
    // Opening and closing titles go from small to huge in hard cuts.
    const opening = frame < film.outro;
    const t = opening ? frame : frame - film.outro;
    const size = opening ? (t < 13 ? '' : t < 23 ? 'ancho' : 'final') : t < 18 ? '' : 'ancho';
    return { steps: [], title: true, size };
  }
  if (s.type === 'dato') return { steps: [], big: s.big, small: s.small, invert: s.invert };
  if (s.type === 'tarjeta') {
    const m = MONTHS.indexOf(s.label);
    return { steps: [], card: s.label, month: s.label, invert: s.chapter % 2 === 0, size: CARDS[m % CARDS.length], t: frame - s.start };
  }
  const scene = SCENES[s.type];
  const layers = (at) => {
    const now = scene.layers(at, s, photos, layout);
    const side = film.months && s.label && !now.headline ? SIDE : 0;
    return { ...now, side, layers: side ? beside(now.layers, s.type) : now.layers };
  };
  const t = frame - s.start;
  const now = layers(t);
  const steps = [now.layers];
  if (now.blur) {
    for (let i = 1; i < slices; i++) steps.push(layers(t + (i / slices) * 0.6).layers);
  }
  return { steps, title: now.title, label: s.label, month: s.label, headline: now.headline, side: now.side };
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

/** Background for a month: its own colour, or the general one. */
export const colorFor = (style, month) =>
  (style.byMonth && style.monthColors[MONTHS.indexOf(month)]) || style.color;

// ---------- drawing ----------

function drawText(ctx, text, x, y, size, color) {
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const chars = Array.from(text);
  const track = size * TRACKING;
  const widths = chars.map((c) => ctx.measureText(c).width + track);
  let cx = x - (widths.reduce((a, b) => a + b, 0) - track) / 2;
  ctx.fillStyle = color;
  chars.forEach((c, i) => {
    ctx.fillText(c, cx, y);
    cx += widths[i];
  });
}

/** Font size at which the text is `width` wide, but no taller than `height`. */
function fit(ctx, text, width, height = Infinity) {
  ctx.font = `900 100px ${FONT}`;
  const chars = Array.from(text);
  const w = chars.reduce((sum, c) => sum + ctx.measureText(c).width + 100 * TRACKING, 0);
  return Math.min((width / Math.max(1, w)) * 100, height / 0.95);
}

const FULL = W - 56;
const MID = 0.36; // half the height of the letters, to centre on them

function drawTitle(ctx, title, ink) {
  const size = Math.min(TITLE_SIZE, fit(ctx, title, 900));
  drawText(ctx, title, W / 2, H / 2 + size * MID, size, ink);
}

// The same word, huge. Always set normally, never stretched.
const POSTERS = {
  ancho(ctx, text, ink) {
    const size = fit(ctx, text, FULL, H * 0.7);
    drawText(ctx, text, W / 2, H / 2 + size * MID, size, ink);
  },
  // Only the year, when the title ends in digits.
  final(ctx, text, ink) {
    const year = text.match(/\d{1,4}$/)?.[0];
    if (year) POSTERS.ancho(ctx, year, ink); else POSTERS.vertical(ctx, text, ink);
  },
  // Stacked from edge to edge, one more row per frame.
  pila(ctx, text, ink, t = 99) {
    const size = fit(ctx, text, FULL, H / 3);
    const pitch = size * 0.86;
    const rows = Math.max(1, Math.floor((H - 40) / pitch));
    const top = (H - rows * pitch) / 2;
    const shown = Math.ceil((rows * (t + 2)) / 5);
    for (let i = 0; i < Math.min(rows, shown); i++) {
      drawText(ctx, text, W / 2, top + pitch * i + pitch * 0.5 + size * MID * 0.86, size, ink);
    }
  },
  vertical(ctx, text, ink) {
    const size = fit(ctx, text, H - 80, W * 0.98);
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-Math.PI / 2);
    drawText(ctx, text, 0, size * 0.3, size, ink);
    ctx.restore();
  },
};

function drawStat(ctx, big, small, ink) {
  const size = fit(ctx, big, FULL, H * 0.5);
  const under = Math.min(150, fit(ctx, small, FULL * 0.9));
  const y = H / 2 + size * MID - under * 0.4;
  drawText(ctx, big, W / 2, y, size, ink);
  drawText(ctx, small, W / 2, y + Math.max(size * 0.12, 30) + under * 0.95, under, ink);
}

// Which month it is: small, standing on the left edge, clear of the photos.
function drawMonth(ctx, label, ink) {
  const size = 62;
  ctx.save();
  ctx.translate(SIDE / 2, H / 2);
  ctx.rotate(-Math.PI / 2);
  drawText(ctx, label, 0, size * 0.27, size, ink);
  ctx.restore();
}

const cropOf = (l, photo) => region(photo.view, photo.w, photo.h, l.w / l.h);

/** Scale at which the original has to be decoded to look sharp in this layer. */
export function scaleFor(layer, photo) {
  const need = layer.max / (cropOf(layer, photo).w * photo.w);
  return Math.min(1, need, 4096 / Math.max(photo.w, photo.h));
}

function drawLayers(ctx, layers, photos, imageOf, side = 0) {
  ctx.save();
  if (side) {
    ctx.beginPath();
    ctx.rect(side, 0, W - side, H);
    ctx.clip();
  }
  for (const l of layers) {
    const image = imageOf(l.id);
    const src = cropOf(l, photos[l.id]);
    ctx.drawImage(image, src.x * image.width, src.y * image.height, src.w * image.width, src.h * image.height,
      l.x - l.w / 2, l.y - l.h / 2, l.w, l.h);
  }
  ctx.restore();
}

let slice; // scratch canvas for motion blur

/** @param imageOf (photo index) => something drawable */
export function paintFrame(ctx, shown, style, photos, imageOf) {
  const { title, months } = style;
  const color = colorFor(style, shown.month);
  const ink = inkFor(color);
  // With a colour per month the card already changes everything; no need to invert.
  const back = shown.invert && !(style.byMonth && shown.month) ? ink : color;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, W, H);
  const front = back === color ? ink : color;
  if (shown.big) drawStat(ctx, shown.big, shown.small, front);
  if (shown.title || shown.card) {
    const text = (months && shown.card) || title;
    if (shown.size) POSTERS[shown.size](ctx, text, front, shown.t); else drawTitle(ctx, text, front);
  }
  // In some bursts the month is a headline the photos sit on.
  if (months && shown.label && shown.headline) {
    const size = fit(ctx, shown.label, FULL, 520);
    drawText(ctx, shown.label, W / 2, shown.headline + size * 0.08, size, ink);
  }

  const { steps } = shown;
  if (steps.length === 1) {
    drawLayers(ctx, steps[0], photos, imageOf, shown.side);
  } else if (steps.length) {
    const { width, height } = ctx.canvas;
    slice ??= document.createElement('canvas');
    if (slice.width !== width) { slice.width = width; slice.height = height; }
    const c = slice.getContext('2d', { alpha: false });
    c.setTransform(width / W, 0, 0, height / H, 0, 0);
    c.imageSmoothingQuality = 'high';
    steps.forEach((layers, i) => {
      c.fillStyle = back;
      c.fillRect(0, 0, W, H);
      drawLayers(c, layers, photos, imageOf, shown.side);
      ctx.globalAlpha = 1 / (i + 1); // running average of all slices
      ctx.drawImage(slice, 0, 0, W, H);
    });
    ctx.globalAlpha = 1;
  }

  if (shown.side) drawMonth(ctx, shown.label, ink);
}
