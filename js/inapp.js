// Browsers built into other apps may not let a video be saved, and what is
// stored there does not show up in the real browser. Better said before anyone
// picks a hundred photos.

const $ = (id) => document.getElementById(id);
const UA = navigator.userAgent;

export const inApp = /Instagram|FBAN|FBAV|FB_IAB|musical_ly|TikTok|BytedanceWebview|; wv\)/i.test(UA);
export const realBrowser = /Android/i.test(UA) ? 'chrome' : 'safari';

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* not allowed here: the old way */ }
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.className = 'sr';
  $('outside').append(field); // has to be inside the open dialog to take focus
  field.select();
  field.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* ok stays false */ }
  field.remove();
  return ok;
}

export function warnInApp() {
  if (!inApp) return;
  const link = location.origin + location.pathname;
  $('outside-title').textContent = `ábrelo en ${realBrowser}`;
  $('outside-link').textContent = link.replace(/^https?:\/\/|\/$/g, '');
  $('outside-copy').onclick = async () => {
    $('outside-copy').textContent = await copy(link) ? `copiado. pégalo en ${realBrowser}` : 'copia el link de arriba';
  };
  $('outside-stay').onclick = () => $('outside').close();
  $('outside').showModal();
}
