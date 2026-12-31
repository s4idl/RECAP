import { FPS, W, buildTimeline, drawFrame, inkFor, loadFont, pace } from './film.js';
import { readPhoto } from './photos.js';
import { exportFilm } from './export.js';

const $ = (id) => document.getElementById(id);
const COLORS = ['#7e170e', '#111111', '#1f35d6', '#0f4a34', '#e8542a', '#f3b7c6', '#efece4'];
const KEY = 'recap26';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const style = {
  color: COLORS[0],
  title: 'recap26',
  length: 30, // of the whole film, in seconds
  seconds: 0.28, // wanted per photo; the real value depends on how many there are
  rhythm: 'acelera',
  layout: 'centro',
  months: true,
};
try {
  const saved = JSON.parse(localStorage.getItem(KEY)) || {};
  for (const k in style) if (typeof saved[k] === typeof style[k]) style[k] = saved[k];
  if (!/^#[\da-f]{6}$/i.test(style.color)) style.color = COLORS[0];
} catch { /* private mode or old data */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(style)); } catch { /* ok */ } };

let photos = [];
let selected = null;
let timeline;
let frame = 0;
let playing = !calm;
let exporting = null;
let reading = false;
let result = null;

const film = $('film');
const ctx = film.getContext('2d', { alpha: false });
ctx.scale(film.width / W, film.width / W);

// ---------- preview ----------

// Before any photo is added the film runs with blank prints, tinted from the
// background, so the effect explains itself.
const SHAPES = [[3, 4], [4, 3], [1, 1], [9, 16], [4, 5], [3, 2], [2, 3], [16, 9]];
let blanks = [];
function makeBlanks() {
  const ink = inkFor(style.color);
  blanks = SHAPES.map(([w, h], i) => {
    const image = document.createElement('canvas');
    image.width = w * 20;
    image.height = h * 20;
    const c = image.getContext('2d');
    c.fillStyle = style.color;
    c.fillRect(0, 0, image.width, image.height);
    c.globalAlpha = [0.14, 0.9, 0.3, 0.2, 0.6, 0.1, 0.42, 0.24][i];
    c.fillStyle = ink;
    c.fillRect(0, 0, image.width, image.height);
    return { image, w, h, label: '' };
  });
}

const currentPace = () => pace({ count: photos.length, length: style.length, seconds: style.seconds });

function rebuild() {
  timeline = photos.length
    ? buildTimeline({ count: photos.length, length: style.length, seconds: style.seconds, rhythm: style.rhythm })
    : buildTimeline({ count: blanks.length, length: 9, seconds: 0.16, rhythm: 'acelera' });
  if (frame >= timeline.total) frame = 0;
}

function paint() {
  const source = photos.length ? photos : blanks;
  const look = photos.length ? style : { ...style, title: 'recap26', layout: 'centro' };
  drawFrame(ctx, Math.floor(frame), timeline, look, (i) => source[i]);
  $('bar').style.transform = `scaleX(${frame / timeline.total})`;
}

let before = 0;
function loop(now) {
  const dt = Math.min(100, now - before);
  before = now;
  if (playing && !exporting) {
    frame = (frame + (dt * FPS) / 1000) % timeline.total;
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
  const s = timeline.total / FPS;
  const { loops } = currentPace();
  note([
    `${photos.length} ${photos.length === 1 ? 'foto' : 'fotos'}`,
    `${Math.round(s)} s`,
    loops > 1 && `${loops} vueltas`,
    s > 60.5 && 'instagram corta a los 60',
  ].filter(Boolean).join(' · '));
}

/** Something changed: refresh everything that depends on it. */
function update() {
  const ink = inkFor(style.color);
  const empty = !photos.length;
  // The room is a shade off the video, so its edges read without a border.
  const room = empty ? style.color
    : ink === '#ffffff' ? (style.color === '#111111' ? '#232323' : mix(style.color, '#000000', 0.28))
      : mix(style.color, '#ffffff', 0.4);
  const root = document.documentElement.style;
  root.setProperty('--color', style.color);
  root.setProperty('--room', room);
  root.setProperty('--ink', ink);
  root.setProperty('--paper', ink === '#ffffff' ? '#111111' : '#ffffff');
  document.querySelector('meta[name=theme-color]').content = room;
  document.body.classList.toggle('empty', empty);

  makeBlanks();
  rebuild();
  for (const b of $('swatches').children) press(b, b.dataset.color === style.color);
  press($('custom').parentElement, !COLORS.includes(style.color));
  document.querySelectorAll('[data-length]').forEach((b) => press(b, +b.dataset.length === style.length));
  press($('ease'), style.rhythm === 'acelera');
  document.querySelectorAll('[data-layout]').forEach((b) => press(b, b.dataset.layout === style.layout));
  const now = currentPace();
  $('speed').textContent = `${comma(now.seconds, 2)} s c/u`;
  $('slower').disabled = now.loops <= 1;
  $('faster').disabled = now.loops >= now.max;
  const dated = photos.some((p) => p.label);
  press($('months'), style.months && dated);
  $('months').disabled = !dated;
  $('months').textContent = dated ? 'mes de cada foto' : 'fotos sin fecha';

  result = null;
  $('export-text').textContent = 'exportar';
  info();
  paint();
  save();
}

function thumb(p) {
  const b = document.createElement('button');
  b.type = 'button';
  const c = document.createElement('canvas');
  c.width = 84;
  c.height = 112;
  const s = Math.max(84 / p.w, 112 / p.h);
  c.getContext('2d').drawImage(p.image, (84 - p.w * s) / 2, (112 - p.h * s) / 2, p.w * s, p.h * s);
  b.append(c);
  b.onclick = () => select(selected === p ? null : p);
  return b;
}

function renderStrip() {
  const add = document.createElement('label');
  add.htmlFor = 'files';
  add.textContent = '+';
  add.setAttribute('aria-label', 'agregar fotos');
  photos.forEach((p, i) => {
    p.thumb ??= thumb(p);
    p.thumb.setAttribute('aria-label', `foto ${i + 1}`);
    press(p.thumb, p === selected);
  });
  $('strip').replaceChildren(add, ...photos.map((p) => p.thumb));
  $('photo-actions').hidden = !!selected;
  $('one-photo').hidden = !selected;
}

function select(p) {
  selected = p;
  if (p) {
    // Hold the film on the photo being edited.
    setPlaying(false);
    const shot = timeline.shots.find((s) => s.photo === photos.indexOf(p));
    frame = shot.start + Math.min(shot.len - 1, 6);
    paint();
  } else {
    setPlaying(!calm);
  }
  renderStrip();
}

function reorder(change) {
  change();
  update();
  if (selected) select(selected); else { frame = 0; renderStrip(); paint(); }
}

function move(by) {
  const i = photos.indexOf(selected);
  const j = i + by;
  if (j < 0 || j >= photos.length) return;
  reorder(() => { [photos[i], photos[j]] = [photos[j], photos[i]]; });
  selected.thumb.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function openTab(name) {
  for (const t of document.querySelectorAll('[role=tab]')) {
    const on = t.id === `tab-${name}`;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
  if (name !== 'fotos' && selected) select(null);
}

// ---------- photos in ----------

const byDate = (list) => list.sort((a, b) => a.date - b.date);

async function addFiles(list) {
  const files = [...list].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|hei[cf])$/i.test(f.name));
  if (!files.length || reading || exporting) return;
  reading = true;
  const first = !photos.length;
  const added = [];
  let bad = 0;
  document.body.classList.add('busy');
  for (const [i, file] of files.entries()) {
    const text = `${i + 1} de ${files.length}`;
    if (first) $('pick-text').textContent = text; else note(text);
    try { added.push(await readPhoto(file)); } catch { bad++; }
  }
  reading = false;
  document.body.classList.remove('busy');
  $('pick-text').textContent = 'sube tus fotos';
  if (added.length) {
    byDate(added);
    photos.push(...added);
    selected = null;
    frame = 0;
    setPlaying(!calm);
    if (first) openTab('fotos');
    update();
    renderStrip();
  }
  if (bad) note(`${bad} ${bad === 1 ? 'foto no se pudo' : 'fotos no se pudieron'} abrir. prueba en jpg`);
}

// ---------- video out ----------

async function runExport() {
  exporting = new AbortController();
  document.body.classList.add('busy');
  $('play').disabled = true;
  if (selected) select(null);
  $('export-text').textContent = '0% · cancelar';
  note('no cierres esta pantalla');
  let lock;
  let message = '';
  try {
    navigator.wakeLock?.request('screen').then((l) => { lock = l; if (!exporting) l.release(); }, () => {});
    await loadFont();
    const out = await exportFilm({
      photos: [...photos],
      timeline,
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
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

// ---------- wiring ----------

$('swatches').append(...COLORS.map((c) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.color = c;
  b.style.setProperty('--c', c);
  b.setAttribute('aria-label', `color ${c}`);
  b.onclick = () => { style.color = c; update(); };
  return b;
}));
const custom = document.createElement('label');
custom.innerHTML = '<input type="color" id="custom" aria-label="otro color">';
$('swatches').append(custom);
$('custom').value = style.color;
$('custom').oninput = (e) => { style.color = e.target.value; update(); };

$('files').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); addFiles(e.dataTransfer.files); });

$('play').onclick = () => { if (selected) select(null); else setPlaying(!playing); };
$('by-date').onclick = () => reorder(() => byDate(photos));
$('shuffle').onclick = () => reorder(() => {
  for (let i = photos.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [photos[i], photos[j]] = [photos[j], photos[i]];
  }
});
$('clear').onclick = () => {
  photos.forEach((p) => p.image.close());
  photos = [];
  frame = 0;
  setPlaying(!calm);
  update();
};
$('move-left').onclick = () => move(-1);
$('move-right').onclick = () => move(1);
$('deselect').onclick = () => select(null);
$('remove').onclick = () => {
  const i = photos.indexOf(selected);
  photos.splice(i, 1);
  selected.image.close();
  selected = photos[Math.min(i, photos.length - 1)] || null;
  if (!selected) { frame = 0; setPlaying(!calm); }
  reorder(() => {});
};

// Faster = the photos go round more times within the same length.
const step = (by) => {
  const now = currentPace();
  style.seconds = now.at(now.loops + by);
  update();
};
$('slower').onclick = () => step(-1);
$('faster').onclick = () => step(1);
$('ease').onclick = () => { style.rhythm = style.rhythm === 'acelera' ? 'parejo' : 'acelera'; update(); };
document.querySelectorAll('[data-length]').forEach((b) => { b.onclick = () => { style.length = +b.dataset.length; update(); }; });
document.querySelectorAll('[data-layout]').forEach((b) => { b.onclick = () => { style.layout = b.dataset.layout; update(); }; });
$('months').onclick = () => { style.months = !style.months; update(); };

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
requestAnimationFrame((t) => { before = t; loop(t); });
