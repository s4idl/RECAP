// Reading photos: decode, downscale and find out when they were taken.
// Everything stays in the browser.

import { MONTHS, newView } from './film.js';

// Decoding goes through <img> because it applies EXIF rotation in every browser.
export async function decode(file, targetScale) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new Error('empty image');
    const s = Math.min(1, targetScale(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * s));
    canvas.height = Math.max(1, Math.round(h * s));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const image = await createImageBitmap(canvas);
    canvas.width = canvas.height = 0; // iOS keeps canvas memory around otherwise
    return { image, w, h };
  } finally {
    URL.revokeObjectURL(url);
    img.src = '';
  }
}

// Minimal EXIF reader: only DateTimeOriginal, only JPEG.
async function takenAt(file) {
  try {
    const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (v.getUint16(0) !== 0xffd8) return null;
    let p = 2;
    while (p + 10 < v.byteLength) {
      const marker = v.getUint16(p);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
      if (marker === 0xffe1 && v.getUint32(p + 4) === 0x45786966) {
        return exifDate(v, p + 10);
      }
      p += 2 + v.getUint16(p + 2);
    }
  } catch { /* truncated or odd metadata: treat as undated */ }
  return null;
}

function exifDate(v, tiff) {
  const le = v.getUint16(tiff) === 0x4949;
  const find = (dir, tag) => {
    const n = v.getUint16(dir, le);
    for (let i = 0; i < n; i++) {
      const e = dir + 2 + i * 12;
      if (v.getUint16(e, le) === tag) return tiff + v.getUint32(e + 8, le);
    }
    return 0;
  };
  const exif = find(tiff + v.getUint32(tiff + 4, le), 0x8769);
  const at = exif && find(exif, 0x9003);
  if (!at) return null;
  let s = '';
  for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(at + i));
  const m = s.match(/^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/);
  if (!m || m[1] === '0000' || +m[2] < 1 || +m[2] > 12) return null;
  return new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
}

// Chat apps strip EXIF but usually leave the date in the name: IMG-20260314-WA0001.
function namedAt(name) {
  const m = name.match(/(?<!\d)(20\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?!\d)/);
  return m ? new Date(+m[1], m[2] - 1, +m[3], 12).getTime() : null;
}

// The file's own date is a fair guess, unless it was only just written.
const DAY = 86_400_000;
const savedAt = (file) => (Date.now() - file.lastModified > DAY ? file.lastModified : null);

const PREVIEW = 720;

export async function readPhoto(file) {
  const sure = await takenAt(file) ?? namedAt(file.name);
  const taken = sure ?? savedAt(file);
  const { image, w, h } = await decode(file, (iw, ih) => PREVIEW / Math.max(iw, ih));
  return {
    file,
    image,
    w,
    h,
    view: newView(),
    date: taken ?? file.lastModified,
    day: sure ? new Date(sure).getDate() : 0, // only marked when it is certain
    label: taken ? MONTHS[new Date(taken).getMonth()] : '',
  };
}

/** Puts a photo in a month by hand, keeping "por fecha" in agreement. */
export function setMonth(photo, month) {
  if (photo.label !== MONTHS[month]) photo.day = 0;
  const d = new Date(photo.date);
  d.setMonth(month, Math.min(d.getDate(), 28));
  if (!photo.label) d.setFullYear(2026);
  photo.date = d.getTime();
  photo.label = MONTHS[month];
}

/** Keeps the list as the film shows it: January to December, undated last. */
export function byMonth(photos) {
  const rank = (p) => (p.label ? MONTHS.indexOf(p.label) : 12);
  return photos.sort((a, b) => rank(a) - rank(b));
}

/** [{ label, n }] for a list already in month order. */
export function monthGroups(photos) {
  const groups = [];
  for (const { label } of photos) {
    if (groups.at(-1)?.label === label) groups.at(-1).n++;
    else groups.push({ label, n: 1 });
  }
  return groups;
}
