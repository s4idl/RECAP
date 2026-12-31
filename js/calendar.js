// Calendar sheets for 2026, drawn from scratch: tight black numerals, binding
// marks on top, and the day each photo was taken, marked.

import { MONTHS } from './film.js';

const YEAR = 2026;
const LETTERS = ['d', 'l', 'm', 'm', 'j', 'v', 's'];
const EDGE = 44;

/** @param t the text tools of film.js: { W, H, draw, fit } */
export function calendarKit({ W, H, draw, fit }) {
  const RIGHT = W - EDGE;

  const widthOf = (ctx, text, size) => size * (100 / fit(ctx, text, 100)) ;
  const left = (ctx, text, x, y, size, color) =>
    draw(ctx, text, x + widthOf(ctx, text, size) / 2, y, size, color);

  function upright(ctx, text, x, y, size, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-Math.PI / 2);
    draw(ctx, text, 0, size * 0.36, size, color);
    ctx.restore();
  }

  // Marks where a wall calendar would be bound.
  function binding(ctx, ink) {
    const y = 56;
    const h = 20;
    ctx.fillStyle = ink;
    const bar = (x, w) => { ctx.beginPath(); ctx.roundRect(x, y - h / 2, w, h, h / 2); ctx.fill(); };
    bar(EDGE, 20); bar(EDGE + 32, 74);
    bar(W / 2 - 96, 74); bar(W / 2 - 10, 20); bar(W / 2 + 22, 74);
    bar(RIGHT - 106, 74); bar(RIGHT - 20, 20);
  }

  // Month number in a circle, year in an outline, and three dots of colour.
  function stamp(ctx, m, x, y, ink, dots) {
    const h = 62;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(x + h / 2, y, h / 2, 0, 7);
    ctx.stroke();
    draw(ctx, String(m + 1), x + h / 2, y + 13, 36, ink);
    ctx.beginPath();
    ctx.roundRect(x + h + 8, y - h / 2, 150, h, h / 2);
    ctx.stroke();
    draw(ctx, String(YEAR), x + h + 83, y + 15, 42, ink);
    dots.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(x + h + 192 + i * 40, y, 17, 0, 7);
      ctx.fill();
    });
  }

  /**
   * The numbers. `box` = { x, y, w, h } area, `shown` = how many days so far,
   * `day` = the marked one, `discs` = every day on a disc.
   */
  function days(ctx, m, box, { ink, paper, size, shown = 31, day = 0, discs = false }) {
    const first = new Date(YEAR, m, 1).getDay();
    const total = new Date(YEAR, m + 1, 0).getDate();
    const rows = Math.ceil((first + total) / 7);
    const col = box.w / 7;
    const row = box.h / rows;
    const r = Math.min(col, row) / 2;
    for (let d = 1; d <= Math.min(total, shown); d++) {
      const at = first + d - 1;
      const x = box.x + (at % 7) * col + col / 2;
      const y = box.y + Math.floor(at / 7) * row + row / 2;
      const marked = d === day;
      if (discs || marked) {
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(x, y, marked && !discs ? Math.max(r, size * 0.68) : r - 1, 0, 7);
        ctx.fill();
      }
      draw(ctx, String(d), x, y + size * 0.36, size, discs || marked ? paper : ink);
    }
  }

  function letters(ctx, box, y, size, ink) {
    LETTERS.forEach((l, i) => draw(ctx, l, box.x + ((i + 0.5) * box.w) / 7, y, size, ink));
  }

  const PAGES = [
    // Name on top, numbers down to the edge.
    function sheet(ctx, m, look) {
      const name = MONTHS[m];
      const size = Math.min(290, fit(ctx, name, W - EDGE * 2));
      left(ctx, name, EDGE - size * 0.05, 118 + size * 0.76, size, look.ink);
      const y = 118 + size * 1.12;
      stamp(ctx, m, EDGE, y + 40, look.ink, look.dots);
      const box = { x: EDGE - 12, w: W - EDGE * 2 + 24, y: y + 210, h: H - y - 250 };
      letters(ctx, box, y + 178, 84, look.ink);
      days(ctx, m, box, { ...look, size: 106 });
    },
    // Year stacked, days on discs, name climbing the side.
    function discs(ctx, m, look) {
      const box = { x: EDGE, w: 756, y: 0, h: 0 };
      const rows = Math.ceil((new Date(YEAR, m, 1).getDay() + new Date(YEAR, m + 1, 0).getDate()) / 7);
      box.h = (box.w / 7) * rows;
      box.y = H - EDGE - box.h;
      const top = 120;
      const size = Math.min(600, (box.y - top - 110) / 1.5);
      left(ctx, '20', EDGE - size * 0.04, top + size * 0.74, size, look.ink);
      left(ctx, '26', EDGE - size * 0.04, top + size * 1.5, size, look.ink);
      letters(ctx, box, box.y - 26, 52, look.ink);
      days(ctx, m, box, { ...look, size: 58, discs: true });
      const name = MONTHS[m];
      const tall = Math.min(270, fit(ctx, name, H - 210));
      upright(ctx, name, RIGHT - tall * 0.4, H - EDGE - widthOf(ctx, name, tall) / 2, tall, look.ink);
    },
    // Name on the left edge, numbers in tall columns.
    function side(ctx, m, look) {
      const name = MONTHS[m];
      const size = Math.min(330, fit(ctx, name, H - 190));
      upright(ctx, name, EDGE + size * 0.4, H - EDGE - widthOf(ctx, name, size) / 2, size, look.ink);
      const x = EDGE + size * 0.98;
      const box = { x, w: RIGHT - x + 10, y: 330, h: H - 330 - EDGE };
      stamp(ctx, m, x + 14, 160, look.ink, look.dots);
      letters(ctx, box, 296, 64, look.ink);
      days(ctx, m, box, { ...look, size: (box.w / 7) * 0.75 });
    },
  ];

  return {
    /** A whole page; `t` frames in, the days fill up fast. */
    page(ctx, m, t, look) {
      binding(ctx, look.ink);
      PAGES[m % PAGES.length](ctx, m, { ...look, shown: Math.ceil((31 * (t + 1)) / 5) });
    },
    /** Lower half of a wall calendar; the photo hangs above `top`. */
    half(ctx, m, day, top, look) {
      const name = MONTHS[m];
      const size = Math.min(220, fit(ctx, name, W - EDGE * 2));
      left(ctx, name, EDGE - size * 0.05, top + 36 + size * 0.74, size, look.ink);
      const y = top + 36 + size * 1.02;
      const box = { x: EDGE - 12, w: W - EDGE * 2 + 24, y: y + 86, h: H - y - 86 - 30 };
      letters(ctx, box, y + 68, 54, look.ink);
      days(ctx, m, box, { ...look, size: Math.min(100, (box.h / 6) * 0.92), day });
    },
    /** Only the numbers, edge to edge, to go behind a photo. */
    backdrop(ctx, m, day, look) {
      binding(ctx, look.ink);
      days(ctx, m, { x: 14, w: W - 28, y: 110, h: H - 130 }, { ...look, size: 112, day });
    },
  };
}
