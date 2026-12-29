// ArchView360 — receiving glb files from the panorama page (walkthrough-gltf.html?from=project)
//
// The panorama page (index.html / viewer.html, script.js) opens this page in a
// new tab with window.open('walkthrough-gltf.html?from=project') and hands the
// glb files over with postMessage, so they open here without being picked again.
//
//   1. this page posts { type: READY } to window.opener, to this site only
//   2. the opener answers { type: FILES, files: File[], mode, name }
//
// Only a message from this site (event.origin) and from the very tab that
// opened this one (event.source === window.opener) is taken, and only once.
// Only the files, the way to open them and a label are read from it: never a
// URL, so the rule "nothing outside the glb is fetched" stays as it is. The
// files are File objects (Blobs): handing them over makes no copy of the data.
//
// Reloading this tab loses what was handed over; the page then says to open it
// again from the panorama page.

export const READY = 'av360:glb-ready';
export const FILES = 'av360:glb-files';
export const MODES = Object.freeze(['auto', 'shape', 'baked']);
export const MAX_FILES = 64;
export const WAIT_MS = 15000;

export const AGAIN = '受け取れませんでした。ArchView360 のトップから、もう一度開いてください。';

const isFileLike = (f) => !!f && typeof f.name === 'string' && typeof f.size === 'number'
  && typeof f.slice === 'function' && typeof f.arrayBuffer === 'function';

// What a FILES message may carry, checked. Returns null when it is not one.
export function readHandoff(data) {
  if (!data || typeof data !== 'object' || data.type !== FILES || !Array.isArray(data.files)) return null;
  const files = data.files.filter(isFileLike).filter((f) => /\.glb$/i.test(f.name)).slice(0, MAX_FILES);
  if (!files.length) return null;
  const mode = MODES.includes(data.mode) ? data.mode : 'auto';
  const name = typeof data.name === 'string' ? data.name.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 100) : '';
  return { files, mode, name };
}

// Starts listening when the page was opened as ?from=project. Returns false
// otherwise (the page then works as before). onFiles(files, mode, name) is
// called at most once; onError(text) when nothing can or did arrive.
export function acceptHandoff({ win = window, onFiles, onError, waitMs = WAIT_MS } = {}) {
  let from = null;
  try { from = new URLSearchParams(win.location.search).get('from'); } catch { from = null; }
  if (from !== 'project') return false;
  const opener = win.opener;
  const origin = win.location.origin;
  if (!opener || !origin || origin === 'null') { onError(AGAIN); return true; }
  let done = false;
  // Whatever the end, the link to the opener is cut: nothing more is taken from it.
  const stop = () => { done = true; win.removeEventListener('message', onMessage); clearTimeout(timer); try { win.opener = null; } catch { /* keep going */ } };
  function onMessage(e) {
    if (done || e.origin !== origin || e.source !== opener) return;
    const got = readHandoff(e.data);
    if (!got) return;
    stop();
    onFiles(got.files, got.mode, got.name);
  }
  win.addEventListener('message', onMessage);
  const timer = setTimeout(() => { if (!done) { stop(); onError(AGAIN); } }, waitMs);
  try { opener.postMessage({ type: READY }, origin); } catch { stop(); onError(AGAIN); }
  return true;
}
