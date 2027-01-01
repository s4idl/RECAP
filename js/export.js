// Frame-by-frame render to MP4 with WebCodecs. Not a screen recording, so no
// frame is ever dropped, however slow the phone is.

import { Muxer, ArrayBufferTarget } from '../vendor/mp4-muxer.mjs';
import { W, H, FPS, frameAt, paintFrame, scaleFor } from './film.js';
import { decode } from './photos.js';
import { original } from './store.js';

// Generous on purpose: Instagram compresses again, so it should start from a
// clean picture.
const BITRATE = 24_000_000;

const CODECS = [
  ['avc', 'avc1.64002a'],
  ['avc', 'avc1.640028'],
  ['avc', 'avc1.4d0028'],
  ['avc', 'avc1.42e028'],
  ['vp9', 'vp09.00.40.08'], // last resort: plays, but Instagram may refuse it
];

async function pickCodec() {
  if (!('VideoEncoder' in window)) return null;
  for (const [kind, codec] of CODECS) {
    const config = {
      codec,
      width: W,
      height: H,
      framerate: FPS,
      bitrate: BITRATE,
      bitrateMode: 'variable',
      latencyMode: 'quality',
      ...(kind === 'avc' && { avc: { format: 'avc' } }),
    };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return { kind, config };
    } catch { /* try the next one */ }
  }
  return null;
}

// Photos at the size each scene needs, decoded from the original just before
// they appear and dropped after. Small cells use the preview, which is enough.
function photoCache(photos) {
  const LIMIT = 14;
  const cache = new Map();
  const release = (entry) => entry.ready.then((image) => image.close(), () => {});
  return {
    async get(id, scale) {
      const p = photos[id];
      if (scale * Math.max(p.w, p.h) <= Math.max(p.image.width, p.image.height)) return p.image;
      let entry = cache.get(id);
      cache.delete(id);
      if (entry && entry.scale < scale * 0.97) {
        release(entry);
        entry = null;
      }
      if (!entry) {
        entry = { scale, ready: original(p).then((file) => decode(file, () => scale)).then((d) => d.image) };
        entry.ready.catch(() => {}); // surfaced by whoever awaits it
      }
      cache.set(id, entry);
      if (cache.size > LIMIT) {
        const [oldest, old] = cache.entries().next().value;
        cache.delete(oldest);
        release(old);
      }
      return entry.ready;
    },
    clear() {
      cache.forEach(release);
      cache.clear();
    },
  };
}

/** id -> largest scale needed, for everything visible in a frame. */
function needs(shown, photos) {
  const wanted = new Map();
  for (const l of shown.steps.flat()) {
    wanted.set(l.id, Math.max(wanted.get(l.id) || 0, scaleFor(l, photos[l.id])));
  }
  return wanted;
}

const tick = () => new Promise((r) => setTimeout(r));

export async function exportFilm({ photos, film, style, signal, onProgress }) {
  const picked = await pickCodec();
  if (!picked) throw new Error('unsupported');

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });

  const chunks = [];
  let meta;
  let failure = null;
  const encoder = new VideoEncoder({
    output(chunk, m) {
      if (m?.decoderConfig) meta ??= m;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      chunks.push({ data, type: chunk.type, pts: chunk.timestamp });
    },
    error(e) { failure = e; },
  });
  const cache = photoCache(photos);
  const stopIfNeeded = () => {
    if (failure) throw failure;
    if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
  };

  try {
    encoder.configure(picked.config);
    const us = 1e6 / FPS;
    for (let f = 0; f < film.total; f++) {
      stopIfNeeded();
      const shown = frameAt(film, f, style.layout, photos);
      const wanted = needs(shown, photos);
      const images = new Map();
      for (const [id, scale] of wanted) images.set(id, await cache.get(id, scale));
      paintFrame(ctx, shown, style, photos, (id) => images.get(id));
      const frame = new VideoFrame(canvas, { timestamp: Math.round(f * us), duration: Math.round(us) });
      encoder.encode(frame, { keyFrame: f % (FPS * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4) {
        await tick();
        stopIfNeeded();
      }
      if (f % 3 === 0) {
        onProgress(f / film.total, canvas);
        await tick();
      }
    }
    await encoder.flush();
    stopIfNeeded();

    const muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: picked.kind, width: W, height: H, frameRate: FPS },
      fastStart: 'in-memory',
    });
    // Chunks come in decode order. Some encoders reorder frames (B-frames), so
    // decode times are rebuilt and presentation is delayed just enough.
    const delay = Math.max(0, ...chunks.map((c, i) => Math.round(i * us) - c.pts));
    chunks.forEach((c, i) => {
      const pts = c.pts + delay;
      muxer.addVideoChunkRaw(c.data, c.type, pts, Math.round(us), i ? undefined : meta, pts - Math.round(i * us));
    });
    muxer.finalize();
    return {
      blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }),
      instagramReady: picked.kind === 'avc',
    };
  } finally {
    if (encoder.state !== 'closed') encoder.close();
    cache.clear();
    canvas.width = canvas.height = 0;
  }
}
