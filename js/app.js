import { EFFECTS, FPS, MONTHS, W, buildFilm, colorFor, effectFits, frameAt, inkFor, loadFont, newView, pace, paintFrame, region } from './film.js';
import { byMonth, monthGroups, readPhoto, setMonth } from './photos.js';
import { setupEditor } from './editor.js';
import { setupPicker } from './picker.js';
import { setupTempo } from './tempo.js';
import { exportFilm } from './export.js';
import { inApp, realBrowser, warnInApp } from './inapp.js';
import { keepList, keepPhoto, recall } from './store.js';

const $ = (id) => document.getElementById(id);
// January to December. Neighbours contrast on purpose: each month is a jolt.
const YEAR = ['#1f35d6', '#f3b7c6', '#0f4a34', '#f6c62e', '#e8542a', '#7cc7f0',
  '#d3202f', '#b9d93b', '#5a2a82', '#ff8a5c', '#123a5a', '#7e170e'];
const COLORS = ['#7e170e', '#111111', '#efece4', ...YEAR.slice(0, 11)];
const KEY = 'recap26.v6';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const style = {
  color: COLORS[0], // titles and closing; everything, when byMonth is off
  byMonth: true,
  monthColors: YEAR,
  bpm: 0,
  title: 'recap26',
  length: 30, // of the whole film, in seconds
  fit: true, // let it grow when there are more photos than that length holds
  extra: 0, // seconds added to go slower
  seconds: 0, // wanted per photo; 0 lets the film decide
  effects: Array(12).fill('auto'), // one per month
  layout: 'centro',
  months: true,
  numbers: true, // "tu año en números" before the ending
};
try {
  const saved = JSON.parse(localStorage.getItem(KEY)) || {};
  for (const k in style) if (typeof saved[k] === typeof style[k] && Array.isArray(saved[k]) === Array.isArray(style[k])) style[k] = saved[k];
  if (!('extra' in saved)) Object.assign(style, { fit: true, seconds: 0 }); // from before the film adapted
  const ok = (c) => /^#[\da-f]{6}$/i.test(c);
  if (!ok(style.color)) style.color = COLORS[0];
  if (style.monthColors.length !== 12 || !style.monthColors.every(ok)) style.monthColors = YEAR;
  if (style.effects.length !== 12) style.effects = Array(12).fill('auto');
} catch { /* private mode or old data */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(style)); } catch { /* ok */ } };

let photos = [];
let sorted = true; // until someone reorders by hand
let month = 0; // the one whose colour is being chosen
let effectMonth = -1; // the one whose effect is being chosen, -1 for all
let film;
let frame = 0;
let playing = !calm;
let exporting = null;
let reading = false;
let result = null;

const screen = $('film');
const ctx = screen.getContext('2d', { alpha: false });
ctx.scale(screen.width / W, screen.width / W);

// ---------- preview ----------

// Before any photo is added the film runs with blank prints, tinted from the
// background, so the effect explains itself.
const BLANKS = [[3, 4], [4, 3], [1, 1], [9, 16], [4, 5], [3, 2], [2, 3], [16, 9]];
let blanks = [];
function makeBlanks() {
  // Six per month, so the demo walks through the year like the real thing.
  blanks = Array.from({ length: 72 }, (_, i) => {
    const label = MONTHS[Math.floor(i / 6)];
    const color = colorFor(style, label);
    const ink = inkFor(color);
    const [w, h] = BLANKS[i % BLANKS.length];
    const image = document.createElement('canvas');
    image.width = w * 20;
    image.height = h * 20;
    const c = image.getContext('2d');
    c.fillStyle = color;
    c.fillRect(0, 0, image.width, image.height);
    c.globalAlpha = [0.14, 0.9, 0.3, 0.2, 0.6, 0.1, 0.42, 0.24][(i * 3) % 8];
    c.fillStyle = ink;
    c.fillRect(0, 0, image.width, image.height);
    return { image, w, h, label, view: newView() };
  });
}

/** Your year in numbers, from the photos themselves. */
function stats(list) {
  if (!style.numbers || list.length < 8) return [];
  const perMonth = new Map();
  for (const p of list) if (p.label) perMonth.set(p.label, (perMonth.get(p.label) || 0) + 1);
  const cards = [{ big: String(list.length), small: 'fotos' }];
  if (perMonth.size > 1) {
    const [[top, n], [, second]] = [...perMonth].sort((x, y) => y[1] - x[1]);
    cards.push({ big: String(perMonth.size), small: 'meses', invert: true });
    // Only when a month clearly stands out; with an even year there is nothing to say.
    const dated = [...perMonth.values()].reduce((s, x) => s + x, 0);
    if (n > second && n >= (1.5 * dated) / perMonth.size) cards.push({ big: top, small: 'fue tu mes' });
  }
  return cards;
}

const optionsFor = (list, length) => ({
  stats: stats(list),
  groups: monthGroups(list, style.effects),
  months: style.months,
  bpm: style.bpm,
  seconds: style.seconds,
  length,
});

// Left to itself the film lasts what its photos need to be seen once, without
// rushing: the shortest multiple of STEP that gives each one enough time.
const STEP = 5;
const MAX_LENGTH = 90;
const ENOUGH = 0.22; // seconds per photo
function lengthFor(list) {
  let length = style.length;
  if (style.fit) {
    length = 15;
    if (list.length > 1) while (length < MAX_LENGTH && pace(optionsFor(list, length)).at(1) < ENOUGH) length += STEP;
  }
  return Math.min(MAX_LENGTH, length + style.extra);
}
const options = () => optionsFor(photos, lengthFor(photos));
const currentPace = () => pace(options());

function rebuild() {
  film = buildFilm(photos.length ? options() : { groups: monthGroups(blanks), months: true, length: 20, seconds: 0.2 });
  if (frame >= film.total) frame = 0;
}

function paint() {
  const source = photos.length ? photos : blanks;
  const look = photos.length ? style : { ...style, title: 'recap26', layout: 'centro', months: true };
  const shown = frameAt(film, Math.floor(frame), look.layout, source, 3);
  paintFrame(ctx, shown, look, source, (id) => source[id].image);
  if (!photos.length) tint(colorFor(look, shown.month)); // the whole page follows the demo
  $('bar').style.transform = `scaleX(${frame / film.total})`;
}

let before = 0;
function loop(now) {
  const dt = Math.min(100, now - before);
  before = now;
  if (playing && !exporting && !editor.open && !picker.open && !tempo.open) {
    frame = (frame + (dt * FPS) / 1000) % film.total;
    paint();
  }
  requestAnimationFrame(loop);
}

function setPlaying(on) {
  playing = on;
  document.body.classList.toggle('is-paused', !on);
  $('play').setAttribute('aria-label', on ? 'pausar' : 'reproducir');
}

// ---------- interface ----------

function mix(hex, other, amount) {
  const at = (h, i) => parseInt(h.slice(i, i + 2), 16);
  return '#' + [1, 3, 5].map((i) => Math.round(at(hex, i) * (1 - amount) + at(other, i) * amount)
    .toString(16).padStart(2, '0')).join('');
}

const press = (el, on) => el.setAttribute('aria-pressed', on);
const comma = (n, d) => n.toFixed(d).replace('.', ',');

function note(text) { $('note').textContent = text; }

function info() {
  if (!photos.length) return note('no salen de tu celular');
  const s = film.total / FPS;
  const { loops, seconds } = currentPace();
  note([
    `${photos.length} ${photos.length === 1 ? 'foto' : 'fotos'}`,
    `${Math.round(s)} s`,
    loops > 1 && `ojo, se repiten: cada una sale ${loops} veces`,
    seconds < 0.15 && 'van muy rápido, sube la duración',
  ].filter(Boolean).join(' · '));
}

let tinted = '';
/** Dresses the page in a colour. Around a video, a shade off so its edges read. */
function tint(color, framed = false) {
  if (tinted === color + framed) return;
  tinted = color + framed;
  const ink = inkFor(color);
  const room = !framed ? color
    : ink === '#ffffff' ? (color === '#111111' ? '#232323' : mix(color, '#000000', 0.28))
      : mix(color, '#ffffff', 0.4);
  const root = document.documentElement.style;
  root.setProperty('--color', color);
  root.setProperty('--room', room);
  root.setProperty('--ink', ink);
  root.setProperty('--paper', ink === '#ffffff' ? '#111111' : '#ffffff');
  document.querySelector('meta[name=theme-color]').content = room;
}

/** Something changed: refresh everything that depends on it. */
function update() {
  const empty = !photos.length;
  tint(style.color, !empty);
  document.body.classList.toggle('empty', empty);

  makeBlanks();
  rebuild();
  const picked = style.byMonth ? style.monthColors[month] : style.color;
  for (const b of $('swatches').children) press(b, b.dataset.color === picked);
  press($('custom').parentElement, !COLORS.includes(picked));
  $('custom').value = picked;
  document.querySelectorAll('[data-bymonth]').forEach((b) => press(b, !!b.dataset.bymonth === style.byMonth));
  $('month-colors').hidden = !style.byMonth;
  [...$('month-colors').children].forEach((b, i) => {
    b.style.setProperty('--c', style.monthColors[i]);
    b.style.setProperty('--t', inkFor(style.monthColors[i]));
    press(b, i === month);
  });
  press($('beat'), !!style.bpm);
  $('beat').textContent = style.bpm ? `${style.bpm} bpm` : 'beat';
  document.querySelectorAll('[data-length]').forEach((b) => press(b, +b.dataset.length === lengthFor(photos)));
  const chosen = effectMonth < 0 ? style.effects : [style.effects[effectMonth]];
  document.querySelectorAll('[data-effect]').forEach((b) => press(b, chosen.every((e) => e === b.dataset.effect)));
  [...$('month-effects').children].forEach((b, i) => {
    press(b, i - 1 === effectMonth);
    b.classList.toggle('own', i > 0 && style.effects[i - 1] !== 'auto');
  });
  document.querySelectorAll('[data-layout]').forEach((b) => press(b, b.dataset.layout === style.layout));
  const now = currentPace();
  $('speed').textContent = `${comma(now.seconds, 2)} s`;
  $('slower').disabled = now.loops <= 1 && lengthFor(photos) >= MAX_LENGTH;
  document.querySelectorAll('#tools [data-length]').forEach((b) => {
    const { loops, seconds } = pace({ ...options(), length: +b.dataset.length, seconds: 0 });
    b.lastElementChild.textContent = loops > 1 ? 'se repiten' : `${comma(seconds, 2)} c/u`;
  });
  $('faster').disabled = !style.extra && now.loops >= now.max;
  const dated = photos.some((p) => p.label);
  press($('months'), style.months && dated);
  $('months').disabled = !dated;
  press($('numbers'), style.numbers);
  $('months').textContent = dated ? 'meses' : 'fotos sin fecha';

  result = null;
  $('export-text').textContent = 'exportar';
  info();
  paint();
  save();
  keepSoon();
}

function drawThumb(canvas, p) {
  const src = region(p.view, p.w, p.h);
  const w = src.w * p.image.width;
  const h = src.h * p.image.height;
  const s = Math.max(84 / w, 112 / h);
  canvas.width = 84;
  canvas.height = 112;
  canvas.getContext('2d').drawImage(p.image, src.x * p.image.width, src.y * p.image.height, w, h,
    (84 - w * s) / 2, (112 - h * s) / 2, w * s, h * s);
}

function renderStrip() {
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'add';
  add.textContent = '+';
  add.setAttribute('aria-label', 'agregar fotos');
  add.onclick = () => picker.show();
  photos.forEach((p, i) => {
    if (!p.thumb) {
      p.thumb = document.createElement('button');
      p.thumb.type = 'button';
      p.thumb.append(document.createElement('canvas'));
      p.thumb.onclick = () => editor.show(p);
      drawThumb(p.thumb.firstChild, p);
    }
    p.thumb.setAttribute('aria-label', `acomodar foto ${i + 1}`);
  });
  $('strip').replaceChildren(add, ...photos.map((p) => p.thumb));
}

function refresh() {
  byMonth(photos);
  frame = 0;
  update();
  renderStrip();
}

const editor = setupEditor({
  photos: () => photos,
  layout: () => style.layout,
  drawThumb,
  onChange(p) { keepSoon(); if (p.thumb) drawThumb(p.thumb.firstChild, p); },
  onMove() { sorted = false; },
  onClose: refresh,
});

const picker = setupPicker({
  photos: () => photos,
  length: () => style.length,
  setLength(n) { Object.assign(style, { length: n, fit: true, extra: 0, seconds: 0 }); update(); },
  lengthFor,
  drawThumb,
  onFiles: addFiles,
  arrange: () => editor.show(photos[0]),
});

const tempo = setupTempo({
  bpm: () => style.bpm,
  setBpm(n) { style.bpm = n; update(); },
  onClose() { frame = 0; setPlaying(!calm); },
});

function openTab(name) {
  for (const t of document.querySelectorAll('[role=tab]')) {
    const on = t.id === `tab-${name}`;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
}

// ---------- photos kept on this phone ----------

let loaded = false; // nothing is written before knowing what was there
let unkept = false; // the phone refused: private tab, or no space left
let pending = 0;
function keepNow() {
  clearTimeout(pending);
  pending = 0;
  return keepList(photos, sorted).catch(() => { unkept = photos.length > 0; });
}
function keepSoon() {
  if (!loaded || reading) return;
  clearTimeout(pending);
  pending = setTimeout(keepNow, 400);
}
const keepPending = () => (pending ? keepNow() : null);
addEventListener('pagehide', keepPending);
document.addEventListener('visibilitychange', () => { if (document.hidden) keepPending(); });

async function restore() {
  let last = null;
  try {
    last = await recall().catch(() => recall()); // the first try after waking up may fail
  } catch {
    // Left as it is, never overwritten just because it could not be read now.
    if ('indexedDB' in window) note('no pude leer lo guardado. recarga la página');
    return;
  }
  loaded = true;
  if (!last?.photos.length) return;
  ({ photos, sorted } = last);
  refresh();
  const message = `tus ${photos.length} fotos siguen aquí`;
  note(message);
  if (photos.length < Math.min(90, style.length / 0.3)) { picker.show(); picker.say(message); }
}

// ---------- photos in ----------

const byDate = (list) => list.sort((a, b) => a.date - b.date);

// A photo that never finishes opening must not hold back the others.
const PATIENCE = 15_000;
function inTime(work) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(no, PATIENCE, new Error('too slow')); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** @param month index to file them under, when they were added from a month */
async function addFiles(list, month = -1) {
  await restored;
  const files = [...list].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|hei[cf])$/i.test(f.name));
  if (reading || exporting) return;
  if (!files.length) { picker.show(); picker.nothing(); return; }
  reading = true;
  const added = [];
  let bad = 0;
  unkept = false;
  await keepPending();
  loaded = true;
  document.body.classList.add('busy');
  picker.show();
  picker.reading(added, 0, files.length);
  for (const [i, file] of files.entries()) {
    try {
      const p = await inTime(readPhoto(file));
      if (month >= 0 && p.label !== MONTHS[month]) setMonth(p, month);
      p.id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      added.push(p);
      if (!unkept) await keepPhoto(p, [...photos, ...added], sorted).catch(() => { unkept = true; });
    } catch { bad++; }
    picker.reading(added, i + 1, files.length);
  }
  reading = false;
  document.body.classList.remove('busy');
  if (added.length) {
    byDate(added);
    photos.push(...added);
    style.fit = true;
    if (sorted) byDate(photos);
    setPlaying(!calm);
    openTab('fotos');
    refresh();
  }
  picker.done(bad);
  if (added.length && !unkept) picker.say(`guardadas en este celular. ${$('hint').textContent}`);
  if (unkept) picker.say('no se pudieron guardar en tu celular. no cierres esta página');
}

// ---------- video out ----------

async function runExport() {
  exporting = new AbortController();
  document.body.classList.add('busy');
  $('play').disabled = true;
  $('export-text').textContent = '0% · cancelar';
  note('no cierres esta pantalla');
  let lock;
  let message = '';
  try {
    navigator.wakeLock?.request('screen').then((l) => { lock = l; if (!exporting) l.release(); }, () => {});
    await loadFont();
    const out = await exportFilm({
      photos: [...photos],
      film,
      style: { ...style },
      signal: exporting.signal,
      onProgress(p, canvas) {
        ctx.drawImage(canvas, 0, 0);
        $('bar').style.transform = `scaleX(${p})`;
        $('fill').style.transform = `scaleX(${p})`;
        $('export-text').textContent = `${Math.round(p * 100)}% · cancelar`;
      },
    });
    const name = `${style.title.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'recap'}.mp4`;
    result = new File([out.blob], name, { type: 'video/mp4' });
    message = out.instagramReady
      ? `listo · ${comma(result.size / 1e6, 1)} mb · ponle música en instagram`
      : 'listo, pero para instagram expórtalo desde chrome o safari';
  } catch (e) {
    if (e.name !== 'AbortError') {
      console.error(e);
      message = e.message === 'unsupported'
        ? 'tu navegador no puede crear video. actualízalo o usa chrome o safari'
        : 'algo falló al exportar. intenta otra vez';
    }
  }
  exporting = null;
  lock?.release();
  document.body.classList.remove('busy');
  $('play').disabled = false;
  $('fill').style.transform = '';
  $('export-text').textContent = result ? 'guardar video' : 'exportar';
  if (message) note(message); else info();
  frame = 0;
  paint();
}

async function saveVideo() {
  // Hosted as a claude.ai artifact, only the host can save files.
  if (window.claude?.use) {
    try {
      const downloads = await window.claude.use('downloads');
      if (!downloads) throw { code: 'unavailable' };
      await downloads.save({ filename: result.name, data: result });
    } catch (e) {
      if (e.code !== 'declined') note('aquí no se puede guardar. abre la página en tu navegador');
    }
    return;
  }
  // On phones the share sheet leads to both the camera roll and Instagram.
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [result] })) {
    try {
      await navigator.share({ files: [result] });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(result);
  a.download = result.name;
  a.click();
  if (inApp) note(`si no se guardó, esta app no lo permite. hazlo desde ${realBrowser}`);
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

// ---------- wiring ----------

function setColor(c) {
  if (style.byMonth) style.monthColors = style.monthColors.map((old, i) => (i === month ? c : old));
  else style.color = c;
  update();
}
/** Takes the preview to a month, to see what is being changed. */
function jumpTo(name) {
  const card = film.scenes.find((s) => s.type === 'tarjeta' && s.label === name);
  if (card) frame = card.start;
}
$('month-colors').append(...MONTHS.map((name, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = name.slice(0, 3);
  b.setAttribute('aria-label', `color de ${name}`);
  b.onclick = () => {
    month = i;
    jumpTo(name);
    update();
  };
  return b;
}));
$('month-effects').append(...['todos', ...MONTHS].map((name, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = i ? name.slice(0, 3) : name;
  b.setAttribute('aria-label', `efecto de ${name}`);
  b.onclick = () => {
    effectMonth = i - 1;
    jumpTo(name);
    update();
  };
  return b;
}));
const EFFECT_NAMES = { auto: 'automático', solo: 'solo fotos', cuadricula: 'cuadrícula', tunel: 'túnel' };
$('effect-list').append(...['auto', ...EFFECTS].map((effect) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.effect = effect;
  b.textContent = EFFECT_NAMES[effect] || effect;
  b.onclick = () => {
    style.effects = style.effects.map((old, i) => (effectMonth < 0 || i === effectMonth ? effect : old));
    update();
    if (effectMonth < 0) return;
    const name = MONTHS[effectMonth];
    jumpTo(name);
    const count = photos.filter((p) => p.label === name).length;
    if (!effectFits(effect, count)) note(`${name} tiene pocas fotos para ese efecto`);
  };
  return b;
}));

document.querySelectorAll('[data-bymonth]').forEach((b) => {
  b.onclick = () => { style.byMonth = !!b.dataset.bymonth; update(); };
});

$('swatches').append(...COLORS.map((c) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.color = c;
  b.style.setProperty('--c', c);
  b.setAttribute('aria-label', `color ${c}`);
  b.onclick = () => setColor(c);
  return b;
}));
const custom = document.createElement('label');
custom.innerHTML = '<input type="color" id="custom" aria-label="otro color">';
$('swatches').append(custom);
$('custom').oninput = (e) => setColor(e.target.value);

$('pick').onclick = () => picker.show();
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); });

$('play').onclick = () => setPlaying(!playing);
$('by-date').onclick = () => { sorted = true; byDate(photos); refresh(); };
$('shuffle').onclick = () => {
  sorted = false;
  for (let i = photos.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [photos[i], photos[j]] = [photos[j], photos[i]];
  }
  refresh();
};
// They are stored now, so one stray tap must not throw them away.
let sure = 0;
$('clear').onclick = () => {
  const reset = () => { clearTimeout(sure); sure = 0; $('clear').textContent = 'empezar de cero'; };
  if (!sure) {
    $('clear').textContent = '¿borrar todas?';
    sure = setTimeout(reset, 3500);
    return;
  }
  reset();
  photos.forEach((p) => p.image.close());
  photos = [];
  sorted = true;
  setPlaying(!calm);
  refresh();
};
// Slower: fewer repeats, and when there are none left, a longer film. Faster undoes it.
function pacer(slower) {
  const now = currentPace();
  if (slower ? now.loops > 1 : !style.extra) {
    style.seconds = now.at(now.loops + (slower ? -1 : 1));
  } else {
    style.extra = Math.max(0, style.extra + (slower ? STEP : -STEP));
    style.seconds = currentPace().at(1);
  }
  update();
}
$('slower').onclick = () => pacer(true);
$('faster').onclick = () => pacer(false);
$('beat').onclick = () => tempo.show();
document.querySelectorAll('#tools [data-length]').forEach((b) => { b.onclick = () => { Object.assign(style, { length: +b.dataset.length, fit: false, extra: 0, seconds: 0 }); update(); }; });
document.querySelectorAll('[data-layout]').forEach((b) => { b.onclick = () => { style.layout = b.dataset.layout; update(); }; });
$('months').onclick = () => { style.months = !style.months; update(); };

$('numbers').onclick = () => { style.numbers = !style.numbers; update(); };

$('title').value = style.title;
$('title').oninput = (e) => { style.title = e.target.value; frame = 0; update(); };
$('title').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };

const tabs = [...document.querySelectorAll('[role=tab]')];
tabs.forEach((t, i) => {
  t.onclick = () => openTab(t.id.slice(4));
  t.onkeydown = (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    const next = tabs[(i + by + tabs.length) % tabs.length];
    openTab(next.id.slice(4));
    next.focus();
  };
});

$('export').onclick = () => {
  if (exporting) exporting.abort();
  else if (result) saveVideo();
  else runExport();
};
addEventListener('beforeunload', (e) => { if (exporting) e.preventDefault(); });

openTab('fotos');
await loadFont().catch(() => {});
document.body.classList.toggle('is-paused', !playing);
update();
const restored = restore();
warnInApp();
requestAnimationFrame((t) => { before = t; loop(t); });
