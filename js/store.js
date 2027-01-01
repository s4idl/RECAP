// Keeps the photos on this phone (IndexedDB) so a reload loses nothing. iOS
// drops background pages often, so each photo is written as soon as it is read.
// Nothing here ever leaves the browser.
//
// Everything goes in as plain bytes: Safari can refuse to store Blobs.

const FILES = 'files'; // id -> bytes of the original; read one at a time
const SMALL = 'small'; // id -> bytes of the preview, and the original's size
const LIST = 'list'; // one record: the order, and what was done to each photo

let opening = null;
function open() {
  opening ??= new Promise((yes, no) => {
    const r = indexedDB.open('recap26', 2);
    r.onupgradeneeded = () => {
      const has = r.result.objectStoreNames;
      if (!has.contains(FILES)) r.result.createObjectStore(FILES, { keyPath: 'id' });
      if (!has.contains(SMALL)) r.result.createObjectStore(SMALL, { keyPath: 'id' });
      if (!has.contains(LIST)) r.result.createObjectStore(LIST);
    };
    r.onsuccess = () => {
      r.result.onclose = () => { opening = null; };
      r.result.onversionchange = () => { r.result.close(); opening = null; };
      yes(r.result);
    };
    r.onerror = () => no(r.error);
    setTimeout(no, 5000, new Error('storage did not open'));
  });
  opening.catch(() => { opening = null; });
  return opening;
}

/** Runs one transaction over { files, small, list }; `work` may return a request, whose result is given back. */
async function run(mode, work, again = true) {
  try {
    const db = await open();
    return await new Promise((yes, no) => {
      const t = db.transaction([FILES, SMALL, LIST], mode);
      const request = work({ files: t.objectStore(FILES), small: t.objectStore(SMALL), list: t.objectStore(LIST) });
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
  const { id, w, h } = photo;
  const bytes = await photo.file.arrayBuffer();
  const preview = await (await previewOf(photo.image)).arrayBuffer();
  await run('readwrite', ({ files, small, list }) => {
    files.put({ id, bytes, type: photo.file.type });
    small.put({ id, preview, w, h });
    list.put({ sorted, photos: marks(photos) }, 0);
  });
}

/** Stores the order, months and crops, and forgets the photos no longer there. */
export function keepList(photos, sorted) {
  const ids = new Set(photos.map((p) => p.id));
  return run('readwrite', ({ files, small, list }) => {
    list.put({ sorted, photos: marks(photos) }, 0);
    for (const store of [files, small]) {
      const keys = store.getAllKeys();
      keys.onsuccess = () => keys.result.forEach((id) => { if (!ids.has(id)) store.delete(id); });
    }
  });
}

// Records from the first version held Blobs.
const blobOf = (record) => record.file || new Blob([record.bytes], { type: record.type });

/** The original of a photo: the one just picked, or the stored copy. */
export async function original(photo) {
  if (photo.file) return photo.file;
  const record = await run('readonly', ({ files }) => files.get(photo.id));
  if (!record) throw new Error('photo is gone');
  return blobOf(record);
}

/** What was there last time, or null. Throws if it could not be read. */
export async function recall() {
  const list = await run('readonly', (s) => s.list.get(0));
  if (!list?.photos.length) return null;
  // Only previews: every original at once would not fit in a phone's memory.
  const small = new Map((await run('readonly', (s) => s.small.getAll())).map((r) => [r.id, r]));
  const load = async (mark) => {
    try {
      const r = small.get(mark.id) || await run('readonly', ({ files }) => files.get(mark.id));
      const preview = r.preview instanceof Blob ? r.preview : new Blob([r.preview], { type: 'image/jpeg' });
      return { ...mark, w: r.w, h: r.h, image: await createImageBitmap(preview) };
    } catch { return null; }
  };
  const photos = [];
  for (let i = 0; i < list.photos.length; i += 8) {
    photos.push(...await Promise.all(list.photos.slice(i, i + 8).map(load)));
  }
  const good = photos.filter(Boolean);
  if (!good.length) throw new Error('nothing could be read');
  return { sorted: list.sorted, photos: good };
}
