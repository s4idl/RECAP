// Keeps the photos on this phone (IndexedDB) so a reload loses nothing. iOS
// drops background pages often, so each photo is written as soon as it is read.
// Nothing here ever leaves the browser.

const FILES = 'files'; // id -> original, preview and size; written once
const LIST = 'list'; // one record: the order, and what was done to each photo

let opening = null;
function open() {
  opening ??= new Promise((yes, no) => {
    const r = indexedDB.open('recap26', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(FILES, { keyPath: 'id' });
      r.result.createObjectStore(LIST);
    };
    r.onsuccess = () => {
      r.result.onclose = () => { opening = null; };
      yes(r.result);
    };
    r.onerror = () => no(r.error);
    setTimeout(no, 5000, new Error('storage did not open'));
  });
  opening.catch(() => { opening = null; });
  return opening;
}

/** Runs one transaction; `work` may return a request, whose result is given back. */
async function run(mode, work, again = true) {
  try {
    const db = await open();
    return await new Promise((yes, no) => {
      const t = db.transaction([FILES, LIST], mode);
      const request = work(t.objectStore(FILES), t.objectStore(LIST));
      t.oncomplete = () => yes(request?.result);
      t.onerror = t.onabort = () => no(t.error || new Error('not stored'));
      setTimeout(no, 15_000, new Error('storage is stuck'));
    });
  } catch (e) {
    // iOS loses the connection while the page is in the background.
    if (!again || e?.name === 'QuotaExceededError') throw e;
    opening = null;
    return run(mode, work, false);
  }
}

const marks = (photos) => photos.map(({ id, date, label, view }) => ({ id, date, label, view: { ...view } }));

async function previewOf(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d').drawImage(image, 0, 0);
  const blob = await new Promise((r) => { canvas.toBlob(r, 'image/jpeg', 0.9); });
  canvas.width = canvas.height = 0;
  return blob;
}

/** Stores a new photo together with the list it now belongs to. */
export async function keepPhoto(photo, photos, sorted) {
  // A copy of the bytes: what the gallery hands over is a temporary file.
  const file = new Blob([await photo.file.arrayBuffer()], { type: photo.file.type });
  const preview = await previewOf(photo.image);
  const { id, w, h } = photo;
  await run('readwrite', (files, list) => {
    files.put({ id, file, preview, w, h });
    list.put({ sorted, photos: marks(photos) }, 0);
  });
}

/** Stores the order, months and crops, and forgets the photos no longer there. */
export function keepList(photos, sorted) {
  const ids = new Set(photos.map((p) => p.id));
  return run('readwrite', (files, list) => {
    list.put({ sorted, photos: marks(photos) }, 0);
    const keys = files.getAllKeys();
    keys.onsuccess = () => keys.result.forEach((id) => { if (!ids.has(id)) files.delete(id); });
  });
}

/** What was there last time, or null. */
export async function recall() {
  const list = await run('readonly', (_, l) => l.get(0));
  if (!list?.photos.length) return null;
  const files = new Map((await run('readonly', (f) => f.getAll())).map((f) => [f.id, f]));
  const photos = [];
  for (let i = 0; i < list.photos.length; i += 8) {
    photos.push(...await Promise.all(list.photos.slice(i, i + 8).map(async (mark) => {
      try {
        const { file, preview, w, h } = files.get(mark.id);
        return { ...mark, file, w, h, image: await createImageBitmap(preview) };
      } catch { return null; }
    })));
  }
  return { sorted: list.sorted, photos: photos.filter(Boolean) };
}
