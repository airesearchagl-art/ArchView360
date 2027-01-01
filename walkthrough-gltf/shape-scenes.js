// ArchView360 — shape review: the scenes of the SketchUp model (skp-html-converter).
//
// scene.extras.shc.scenes = [{ name, camera, shows, levels }], one per SketchUp scene.
//   camera  { eye, target, up (mm, SketchUp's axes), fov (degrees, vertical), height (mm, a parallel
//           view; null for perspective), aspect } or null: the scene does not set the view
//   shows   true when the scene sets what is visible (tags, hidden objects)
//   levels  the floors that have something to show in it
// A node, and a member, that is not visible everywhere carries `scenes`: the numbers of the views
// that show it. View 0 is what was visible when the model was exported; scene n is view n + 1.
// A glb without scenes has none of this and looks as before.

import * as THREE from 'three';

const toWorld = (p) => new THREE.Vector3(p[0] / 1000, p[2] / 1000, -p[1] / 1000);
const half = (deg) => Math.tan(THREE.MathUtils.degToRad(deg) / 2);

export const seenIn = (o, at) => !Array.isArray(o.scenes) || o.scenes.includes(at);

// Files of several floors may list their scenes in another order, or not the same ones: a scene is
// known by its name, and the second of a name by being the second (the last one, where there are fewer).
// Its number counts in its own file only. -> the number in `to`, -1 for none
export function sameScene(from, n, to) {
  const { name } = from[n]; const nth = from.slice(0, n).filter((s) => s.name === name).length;
  const list = to.flatMap((s, i) => (s.name === name ? [i] : [])); return list[Math.min(nth, list.length - 1)] ?? -1;
}
// The scene of a floor that stands in for one that its file does not have: the first that shows the floor, -1 (as exported) for none.
export const firstScene = (list, level) => list.findIndex((s) => s.shows && s.levels.includes(level));

// A SketchUp camera as an orbit: around the target, with a turn about the line of sight (roll).
export function orbitOf(c, fov) {
  const target = toWorld(c.target); const back = toWorld(c.eye).sub(target); const up = toWorld(c.up);
  let dist = back.length();
  if (!(dist > 1e-6) || !(up.length() > 1e-9)) return null;
  back.divideScalar(dist); up.normalize();
  const pitch = Math.asin(THREE.MathUtils.clamp(back.y, -1, 1));
  const steep = Math.cos(pitch) < 1e-3; // straight down or up: which way is up tells the turn
  const yaw = steep ? Math.atan2(-up.x, -up.z) : Math.atan2(back.x, back.z);
  const usual = steep ? up.clone() : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(usual, back).normalize(); const top = new THREE.Vector3().crossVectors(back, right);
  const roll = Math.atan2(-up.dot(right), up.dot(top));
  const flat = c.height !== null && c.height !== undefined;
  if (flat) { fov = 45; dist = c.height / 1000 / 2 / half(fov); } else if (c.fov) fov = c.fov;
  return { target, yaw, pitch: steep ? Math.sign(pitch) * Math.PI / 2 : pitch, roll: Math.abs(roll) < 1e-4 ? 0 : roll, dist, fov, flat, aspect: c.aspect || 0 };
}

// The vertical angle that keeps what the scene showed inside a window of another shape.
export const fovFor = (o, aspect) => (o.aspect && aspect < o.aspect ? THREE.MathUtils.radToDeg(2 * Math.atan(half(o.fov) * o.aspect / aspect)) : o.fov);

// The buttons beside 「VRで歩く」. go(n): a scene, or -1 for the view as it was exported.
export function drawScenes(bar, scenes, now, go) {
  const key = JSON.stringify([now, scenes.map((s) => s.name)]);
  if (bar.dataset.key === key) return;
  bar.dataset.key = key;
  bar.hidden = !scenes.length;
  bar.parentElement.classList.toggle('gw-has-scenes', !!scenes.length);
  const button = (text, n) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = text; b.title = text; b.setAttribute('aria-pressed', String(n === now));
    if (n === now) b.classList.add('gw-primary');
    b.addEventListener('click', () => go(n));
    return b;
  };
  const at = bar.scrollLeft; const focus = [...bar.children].indexOf(document.activeElement);
  const label = document.createElement('span'); label.textContent = 'シーン'; label.style.flex = 'none';
  // When the row is wider than its place: ‹ and › at its ends (only a pointer needs them: Tab reaches every button).
  const arrow = (text, side, dir) => {
    const a = document.createElement('span'); a.className = `gw-scroll ${side}`; a.textContent = text; a.hidden = true; a.setAttribute('aria-hidden', 'true');
    a.title = dir < 0 ? '前のシーンを見る' : '続きのシーンを見る';
    a.addEventListener('click', () => bar.scrollBy({ left: dir * Math.max(80, bar.clientWidth * 0.7), behavior: 'smooth' }));
    return a;
  };
  bar.replaceChildren(...(scenes.length ? [arrow('‹', 'gw-prev', -1), label, button('元の表示', -1), ...scenes.map((s, n) => button(s.name, n)), arrow('›', 'gw-next', 1)] : []));
  bar.scrollLeft = at;
  if (focus >= 0) bar.children[focus]?.focus();
  if (!bar.dataset.wheel) { // a mouse wheel moves the row sideways
    bar.dataset.wheel = '1';
    bar.addEventListener('wheel', (e) => { if (bar.scrollWidth > bar.clientWidth && !e.deltaX) { e.preventDefault(); bar.scrollLeft += e.deltaY; } }, { passive: false });
    bar.addEventListener('scroll', () => ends(bar, false), { passive: true });
    if (window.ResizeObserver) new ResizeObserver(() => ends(bar, true)).observe(bar);
  }
  ends(bar, true);
}
// The arrows of the scene row: shown when it does not fit, each while there is more on its side.
function ends(bar, measure) {
  const prev = bar.querySelector('.gw-prev'); const next = bar.querySelector('.gw-next');
  if (!prev || !next) return;
  if (measure) {
    prev.hidden = true; next.hidden = true;
    bar.dataset.over = String(!bar.hidden && bar.scrollWidth > bar.clientWidth + 1);
  }
  const over = bar.dataset.over === 'true';
  prev.hidden = !over; next.hidden = !over;
  if (!over) return;
  prev.style.visibility = bar.scrollLeft > 1 ? '' : 'hidden';
  next.style.visibility = bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1 ? '' : 'hidden';
}
