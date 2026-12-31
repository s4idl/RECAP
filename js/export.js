// Frame-by-frame render to MP4 with WebCodecs. Not a screen recording, so no
// frame is ever dropped, however slow the phone is.

import { Muxer, ArrayBufferTarget } from '../vendor/mp4-muxer.mjs';
import { W, H, FPS, drawFrame, fitPhoto, shotAt } from './film.js';
import { decode } from './photos.js';

const CODECS = [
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
      bitrate: 12_000_000,
      ...(kind === 'avc' && { avc: { format: 'avc' } }),
    };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return { kind, config };
    } catch { /* try the next one */ }
  }
  return null;
}

// Full-size photos, decoded just before they are needed and dropped after.
function photoCache(photos, layout) {
  const LIMIT = 8;
  const cache = new Map();
  const scale = (w, h) => {
    const box = fitPhoto(layout === 'mezcla' ? 'completa' : layout, 0, w, h);
    return (box.w / w) * 1.05;
  };
  const release = (entry) => entry.then((p) => p.image.close(), () => {});
  return {
    get(i) {
      let entry = cache.get(i);
      if (entry) {
        cache.delete(i);
      } else {
        entry = decode(photos[i].file, scale).then((p) => ({ ...p, label: photos[i].label }));
        entry.catch(() => {}); // surfaced by whoever awaits it
      }
      cache.set(i, entry);
      if (cache.size > LIMIT) {
        const [oldest, old] = cache.entries().next().value;
        cache.delete(oldest);
        release(old);
      }
      return entry;
    },
    clear() {
      cache.forEach(release);
      cache.clear();
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r));

export async function exportFilm({ photos, timeline, style, signal, onProgress }) {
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
  const cache = photoCache(photos, style.layout);
  const stopIfNeeded = () => {
    if (failure) throw failure;
    if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
  };

  try {
    encoder.configure(picked.config);
    const us = 1e6 / FPS;
    for (let f = 0; f < timeline.total; f++) {
      stopIfNeeded();
      const shot = shotAt(timeline, f);
      let photo = null;
      if (shot) {
        photo = await cache.get(shot.photo);
        const next = timeline.shots[shot.k + 1];
        if (next) cache.get(next.photo);
      }
      drawFrame(ctx, f, timeline, style, () => photo);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(f * us), duration: Math.round(us) });
      encoder.encode(frame, { keyFrame: f % (FPS * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 4) {
        await tick();
        stopIfNeeded();
      }
      if (f % 3 === 0) {
        onProgress(f / timeline.total, canvas);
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
