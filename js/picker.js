// "tu año": what people see before and after the phone's gallery. It says how
// many photos to pick, shows them falling into their month, and points out the
// empty ones.

import { MONTHS } from './film.js';
import { byMonth } from './photos.js';

const $ = (id) => document.getElementById(id);
const GOAL = { 15: 50, 30: 100, 45: 100, 60: 200 };
const perMonth = (length) => Math.floor(GOAL[length] / 12);

export function setupPicker({ photos, length, setLength, lengthFor, drawThumb, onFiles, arrange }) {
  const sheet = $('picker');
  let into = -1; // month being filled, or -1 for all
  let incoming = [];

  const tiles = MONTHS.map((name, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<canvas hidden></canvas><span></span><span class="n"></span>';
    b.children[1].textContent = name.slice(0, 3);
    b.onclick = () => browse(i);
    return b;
  });
  $('year').append(...tiles);

  function browse(month = -1) {
    into = month;
    // Emptied here and not on arrival: the files must stay alive while they are
    // read, and picking the same ones again still has to count as a change.
    $('files').value = '';
    $('files').click();
    // The phone may take a while to hand them over, above all from iCloud.
    $('hint').textContent = 'al darle a la palomita, espera aquí. si están en icloud tardan un poco';
  }

  function hint(all, empty) {
    const goal = GOAL[length()];
    if (!all.length) return 'elígelas todas juntas y se acomodan solas, o toca un mes para llenarlo';
    const undated = all.filter((p) => !p.label).length;
    if (undated) return `${undated} sin mes. se lo pones en acomodar`;
    if (empty.length && empty.length <= 3) return `te falta ${empty.map((i) => MONTHS[i]).join(', ')}. toca el mes para llenarlo`;
    if (empty.length) return `${empty.length} meses vacíos. toca uno para llenarlo`;
    if (all.length < goal * 0.6) return 'ya quedó. tu video dura lo que tus fotos necesitan';
    return 'año completo';
  }

  function nothing() {
    $('hint').textContent = 'no llegó ninguna foto. si sí elegiste, prueba otra vez con menos';
  }

  function render() {
    const all = [...photos(), ...incoming];
    $('count').textContent = all.length;
    $('count').classList.toggle('long', all.length > 99);
    const seconds = lengthFor(byMonth([...all]));
    $('goal').textContent = all.length > GOAL[length()] ? `fotos\nvideo: ${seconds} s`
      : `de ${GOAL[length()]} fotos\nunas ${perMonth(length())} por mes`;
    for (const b of $('goals').children) b.setAttribute('aria-pressed', GOAL[b.dataset.length] === GOAL[length()]);
    const empty = [];
    tiles.forEach((b, i) => {
      const mine = all.filter((p) => p.label === MONTHS[i]);
      const [canvas, , n] = b.children;
      const latest = mine.at(-1);
      if (!mine.length) empty.push(i);
      if (latest && b.latest !== latest) drawThumb(canvas, latest);
      b.latest = latest;
      canvas.hidden = !latest;
      b.classList.toggle('full', !!latest);
      n.textContent = `${mine.length}/${perMonth(length())}`;
      b.classList.toggle('enough', mine.length >= perMonth(length()));
      b.setAttribute('aria-label', `${MONTHS[i]}, ${mine.length} fotos. agregar`);
    });
    $('hint').textContent = hint(all, empty);
    $('choose').textContent = all.length ? 'ver mi recap' : 'elegir fotos';
    $('after').hidden = !all.length;
    $('picker-close').hidden = !!all.length;
  }

  for (const b of $('goals').children) b.onclick = () => { setLength(+b.dataset.length); render(); };
  $('choose').onclick = () => { if (photos().length) sheet.close(); else browse(); };
  $('more').onclick = () => browse();
  $('arrange').onclick = () => { sheet.close(); arrange(); };
  $('picker-close').onclick = () => sheet.close();
  $('files').onchange = (e) => {
    onFiles([...e.target.files], into);
  };
  $('files').addEventListener('cancel', (e) => {
    e.stopPropagation(); // it is the gallery that was closed, not this sheet
    nothing();
  });
  sheet.oncancel = (e) => { if (sheet.classList.contains('reading')) e.preventDefault(); };

  return {
    get open() { return sheet.open; },
    show() {
      if (!sheet.open) sheet.showModal();
      render();
    },
    reading(added, i, total) {
      incoming = added;
      sheet.classList.add('reading');
      render();
      $('choose').textContent = `${i} de ${total}`;
      $('hint').textContent = 'acomodando por mes';
    },
    nothing,
    say(text) { $('hint').textContent = text; },
    done(bad) {
      incoming = [];
      sheet.classList.remove('reading');
      render();
      if (bad) $('hint').textContent = `${bad} ${bad === 1 ? 'foto no se pudo' : 'fotos no se pudieron'} abrir. si están en icloud, ábrelas primero en tu galería`;
    },
  };
}
