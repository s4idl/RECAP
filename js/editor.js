// The sheet where photos are arranged: crop, zoom, order, remove.
// Opens by itself after adding photos; "listo" is always one tap away.

import { byMonth, decode, setMonth } from './photos.js';
import { original } from './store.js';
import { H, MONTHS, SHAPES, W, region } from './film.js';

const $ = (id) => document.getElementById(id);
const MAX_ZOOM = 4;

export function setupEditor({ photos, layout, drawThumb, onChange, onMove, onClose }) {
  const sheet = $('editor');
  const canvas = $('crop');
  const ctx = canvas.getContext('2d');
  let photo = null;
  let sharp = null; // bigger version of the open photo, only while it is open
  let strip = new Map();

  // With full-bleed photos the shape is always the story's.
  const forced = () => (layout() === 'completa' ? W / H : 0);

  // ---------- drawing ----------

  function geometry() {
    const src = region(photo.view, photo.w, photo.h, forced());
    const { clientWidth: cw, clientHeight: ch } = canvas;
    const w = Math.min(cw - 40, (ch - 12) * src.aspect);
    return { src, cw, ch, w, h: w / src.aspect };
  }

  function draw() {
    if (!photo) return;
    const { src, cw, ch, w, h } = geometry();
    const dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = cw * dpr;
    canvas.height = ch * dpr;
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingQuality = 'high';
    const x = (cw - w) / 2;
    const y = (ch - h) / 2;
    const all = [x - (src.x / src.w) * w, y - (src.y / src.h) * h, w / src.w, h / src.h];
    const image = sharp || photo.image;
    ctx.globalAlpha = 0.22; // what is left out stays visible, faintly
    ctx.drawImage(image, ...all);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(image, ...all);
  }

  function render() {
    const list = photos();
    const i = list.indexOf(photo);
    $('which').textContent = `${i + 1} de ${list.length}`;
    $('zoom').value = photo.view.zoom;
    $('month').value = photo.label;
    $('shapes').hidden = !!forced();
    for (const b of $('shapes').children) b.setAttribute('aria-pressed', b.dataset.shape === photo.view.shape);
    // Photos trade places within their month; the months themselves stay in order.
    $('move-left').disabled = list[i - 1]?.label !== photo.label;
    $('move-right').disabled = list[i + 1]?.label !== photo.label;
    strip.forEach((b, p) => b.setAttribute('aria-pressed', p === photo));
    draw();
  }

  function renderStrip() {
    const old = strip;
    strip = new Map(photos().map((p, i) => {
      let b = old.get(p);
      if (!b) {
        b = document.createElement('button');
        b.type = 'button';
        b.append(document.createElement('canvas'));
        b.onclick = () => open(p);
        drawThumb(b.firstChild, p);
      }
      b.setAttribute('aria-label', `foto ${i + 1}`);
      return [p, b];
    }));
    $('editor-strip').replaceChildren(...strip.values());
  }

  function open(p) {
    photo = p;
    sharp?.close();
    sharp = null;
    render();
    strip.get(p).scrollIntoView({ block: 'nearest', inline: 'center' });
    original(p).then((file) => decode(file, (w, h) => 1800 / Math.max(w, h))).then(({ image }) => {
      if (photo !== p || sharp) return image.close();
      sharp = image;
      draw();
    }, () => {});
  }

  // ---------- changes ----------

  function change(view) {
    Object.assign(photo.view, view);
    const { zoom } = photo.view;
    photo.view.zoom = Math.max(1, Math.min(MAX_ZOOM, zoom));
    // Keep the centre where the crop really is, so dragging back responds at once.
    const r = region(photo.view, photo.w, photo.h, forced());
    photo.view.cx = r.x + r.w / 2;
    photo.view.cy = r.y + r.h / 2;
    render();
  }

  function commit() {
    drawThumb(strip.get(photo).firstChild, photo);
    onChange(photo);
  }

  /** Zoom keeping the point under the fingers (canvas pixels from the centre) still. */
  function zoomAt(zoom, px, py) {
    const before = geometry();
    const next = Math.max(1, Math.min(MAX_ZOOM, zoom));
    const k = 1 - photo.view.zoom / next;
    change({
      zoom: next,
      cx: photo.view.cx + (px / before.w) * before.src.w * k,
      cy: photo.view.cy + (py / before.h) * before.src.h * k,
    });
  }

  const fingers = new Map();
  const center = () => {
    const all = [...fingers.values()];
    return {
      x: all.reduce((s, f) => s + f.x, 0) / all.length,
      y: all.reduce((s, f) => s + f.y, 0) / all.length,
      spread: all.length > 1 ? Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y) : 0,
    };
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  };
  canvas.onpointermove = (e) => {
    if (!fingers.has(e.pointerId)) return;
    const a = center();
    fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    const b = center();
    const { src, w, h, cw, ch } = geometry();
    change({
      cx: photo.view.cx - ((b.x - a.x) / w) * src.w,
      cy: photo.view.cy - ((b.y - a.y) / h) * src.h,
    });
    if (a.spread && b.spread) zoomAt((photo.view.zoom * b.spread) / a.spread, b.x - cw / 2, b.y - ch / 2);
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    if (fingers.delete(e.pointerId)) commit();
  };
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(photo.view.zoom * Math.exp(-e.deltaY / 400), e.offsetX - canvas.clientWidth / 2, e.offsetY - canvas.clientHeight / 2);
    commit();
  }, { passive: false });

  $('zoom').oninput = (e) => { change({ zoom: +e.target.value }); commit(); };
  for (const b of $('shapes').children) {
    b.onclick = () => { if (b.dataset.shape in SHAPES) { change({ shape: b.dataset.shape }); commit(); } };
  }

  $('month').append(...['', ...MONTHS].map((m) => new Option(m || 'sin mes', m)));
  $('month').onchange = (e) => {
    if (e.target.value) setMonth(photo, MONTHS.indexOf(e.target.value));
    else photo.label = '';
    byMonth(photos());
    renderStrip();
    render();
    strip.get(photo).scrollIntoView({ block: 'nearest', inline: 'center' });
  };

  function move(by) {
    const list = photos();
    const i = list.indexOf(photo);
    [list[i], list[i + by]] = [list[i + by], list[i]];
    onMove();
    renderStrip();
    render();
    strip.get(photo).scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  $('move-left').onclick = () => move(-1);
  $('move-right').onclick = () => move(1);
  $('remove').onclick = () => {
    const list = photos();
    const i = list.indexOf(photo);
    list.splice(i, 1);
    photo.image.close();
    if (!list.length) return sheet.close();
    renderStrip();
    open(list[Math.min(i, list.length - 1)]);
  };

  $('done').onclick = () => sheet.close();
  sheet.onclick = (e) => { if (e.target === sheet && !inside(e)) sheet.close(); };
  const inside = (e) => {
    const r = sheet.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  };
  sheet.onclose = () => {
    photo = null;
    sharp?.close();
    sharp = null;
    strip = new Map();
    fingers.clear();
    $('editor-strip').replaceChildren();
    onClose();
  };
  const resized = new ResizeObserver(draw);
  resized.observe(canvas);

  return {
    get open() { return sheet.open; },
    show(p) {
      if (!sheet.open) sheet.showModal();
      renderStrip();
      open(p);
    },
  };
}
