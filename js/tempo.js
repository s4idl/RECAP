// Tap along to a song to get its tempo, so the cuts land on the beat once the
// same song is added in Instagram.

const $ = (id) => document.getElementById(id);
const MIN = 60;
const MAX = 200;

/** Slope of the best line through the taps: steadier than averaging gaps. */
export function tempoOf(taps) {
  const n = taps.length;
  const mi = (n - 1) / 2;
  const mt = taps.reduce((a, b) => a + b, 0) / n;
  let up = 0;
  let down = 0;
  taps.forEach((t, i) => { up += (i - mi) * (t - mt); down += (i - mi) ** 2; });
  let bpm = 60_000 / (up / down);
  while (bpm < MIN) bpm *= 2;
  while (bpm > MAX) bpm /= 2;
  return Math.round(bpm); // nearly every song is on a whole number
}

export function setupTempo({ bpm, setBpm, onClose }) {
  const sheet = $('tempo');
  let taps = [];

  function render() {
    const now = bpm();
    $('bpm').textContent = now || 'toca';
    $('tap-note').textContent = taps.length && taps.length < 5 ? `${5 - taps.length} más`
      : now ? (taps.length && taps.length < 12 ? 'sigue, se va afinando' : 'bpm') : 'mínimo 5 veces';
    for (const id of ['bpm-less', 'bpm-more', 'bpm-off']) $(id).disabled = !now;
  }

  function tap(time) {
    if (taps.length && time - taps.at(-1) > 2000) taps = []; // paused: start over
    taps.push(time);
    if (taps.length > 32) taps.shift();
    if (taps.length >= 5) setBpm(tempoOf(taps));
    render();
  }
  $('tap').onpointerdown = (e) => { e.preventDefault(); tap(e.timeStamp); };
  $('tap').onkeydown = (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); tap(e.timeStamp); }
  };
  const nudge = (by) => { setBpm(Math.max(MIN, Math.min(MAX, bpm() + by))); render(); };
  $('bpm-less').onclick = () => nudge(-1);
  $('bpm-more').onclick = () => nudge(1);
  $('bpm-off').onclick = () => { taps = []; setBpm(0); render(); };
  $('tempo-done').onclick = () => sheet.close();
  sheet.onclose = onClose;

  return {
    get open() { return sheet.open; },
    show() { taps = []; sheet.showModal(); render(); },
  };
}
