// ArchView360 — shape review mode (形状確認モード) for walkthrough-gltf.
//
// A glb without baked lighting, made by skp-html-converter, carries
// scene.extras.shc (format "shc-model/1": members, levels, reference points,
// spaces, changes). Only such a glb enters this mode; every other glb keeps the
// baked walkthrough exactly as before. A plain glb, such as SketchUp's own export,
// is brought into the same form by shape-standard.js (info.standard is set then).
//
// The host (app.js) still does the loading, the floor list, blocking of
// external uris, walking and VR. This file adds what a shape check needs: view
// from outside, categories on/off, section planes with solid cut faces, picking
// a member, spaces, several floors together, and what changed since the
// previous version.
//
// The same file is bundled into the offline package, where the page is opened
// by double click (file:). It makes no request of its own.
//
// Coordinates: the glb is in metres, y up. The model's own coordinates (shown
// to the user) are SketchUp's: mm, z up. x = X, y = Z, z = -Y.

import * as THREE from 'three';
import { cut, inFace, outlines } from './section-cap.js';
import { drawScenes, firstScene, fovFor, orbitOf, sameScene, seenIn } from './shape-scenes.js';
import { NONE, createTags, folderKey, markKey, readTags, tagRows } from './shape-tags.js';
import { createDoors, isLeaf } from './shape-doors.js';
import { createShutters, isCurtain } from './shape-shutters.js';
import { MODES, createQuality } from './shape-quality.js';
import { createCompare } from './shape-compare.js';
import { uses } from './shape-features.js';

const FORMAT = 'shc-model/1';
const CHANGE = { 追加: 0x16a34a, 寸法: 0xea580c, 移動: 0x2563eb, 属性: 0x9333ea, 材質: 0x9333ea, 削除: 0xdc2626 };
// A change the converter may add later, or a value of another shape, is shown in grey rather than stopping the panel.
const changeOf = (m) => (Array.isArray(m.change) && m.change.length && m.change.every((c) => typeof c === 'string') ? m.change : null);
const changeColor = (k) => (Object.hasOwn(CHANGE, k) ? CHANGE[k] : 0x888888);
const PICK = 0xffc400;
const CUT = { solid: 0x2b3038, see: 0x7fb2cc, line: 0xf4f6f8, open: 0xff7a1a }; // cut faces, their outlines, solids that do not close
// Floors shown together: above this, the panel says how heavy it is and asks first.
const HEAVY = { triangles: 1e6, bytes: 100e6 };

const toWorld = (p, t = new THREE.Vector3()) => t.set(p[0] / 1000, p[2] / 1000, -p[1] / 1000);
const mm = (v) => Math.round(v).toLocaleString('ja-JP');

export const shapeInfo = (gltf) => {
  const s = gltf.scene.userData && gltf.scene.userData.shc;
  return s && s.format === FORMAT ? s : null;
};

const CSS = `
#sr { position: fixed; top: max(52px, calc(var(--gw-bar-bottom, 0px) + 8px)); right: 8px; bottom: 8px; width: 272px; z-index: 2; overflow: auto; font-size: 13px;
  background: rgba(17,20,26,.88); border: 1px solid rgba(255,255,255,.16); border-radius: 8px; padding: 10px 12px; line-height: 1.6; }
#sr[hidden] { display: none; }
#sr h2 { font-size: 12px; margin: 12px 0 4px; color: #a9b4c4; font-weight: 600; }
#sr h2:first-child { margin-top: 0; }
#sr label { display: flex; gap: 6px; align-items: center; cursor: pointer; }
#sr label span { flex: 1; }
#sr .sr-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
#sr button, #sr input[type=text], #sr select { font: inherit; padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,.3); background: #1b2230; color: #fff; }
#sr button { cursor: pointer; }
#sr button[disabled], #sr button[aria-disabled=true] { opacity: .55; cursor: default; }
#sr button[aria-pressed=true] { background: #2563eb; border-color: #2563eb; }
#sr input[type=text] { width: 100%; box-sizing: border-box; }
#sr input[type=range] { flex: 1; min-width: 90px; }
#sr :focus-visible { outline: 2px solid #93c5fd; outline-offset: 1px; }
#sr .sr-key { display: inline-block; width: 10px; height: 10px; border-radius: 2px; flex: none; }
#sr dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; margin: 4px 0; }
#sr dt { color: #a9b4c4; } #sr dd { margin: 0; overflow-wrap: anywhere; }
#sr .sr-cat { display: flex; gap: 6px; align-items: center; margin: 2px 0; } #sr .sr-cat label { flex: 1; min-width: 0; }
#sr .sr-cat label span:first-of-type { overflow-wrap: anywhere; } #sr .sr-cat button { flex: none; padding: 1px 6px; font-size: 12px; }
#sr .sr-folder label span:first-of-type { font-weight: 600; } #sr .sr-cat button.sr-fold { padding: 0; width: 20px; border-color: transparent; background: none; }
#sr .sr-dim { opacity: .55; } #sr .sr-axis { gap: 4px; margin: 2px 0 6px; } #sr .sr-axis > span { flex: 0 0 100%; } #sr .sr-axis button { padding: 1px 7px; font-size: 12px; }
#sr .sr-num { color: #a9b4c4; font-variant-numeric: tabular-nums; }
#sr .sr-note { color: #ffd27a; margin: 0 0 6px; }
#sr ul { margin: 0; padding: 0; list-style: none; }
#sr li button { width: 100%; text-align: left; margin: 2px 0; }
#sr .sr-warn { color: #ffd27a; margin: 4px 0; }
body.sr-on #gw-help { display: none; }
body.sr-on #gw-stats { max-width: calc(100% - 310px); }
#sr .sr-head { display: flex; gap: 6px; align-items: center; }
#sr .sr-head .sr-title { flex: 1; font-weight: 600; }
#sr .sr-help { font-size: 11px; color: #bbb; margin: 4px 0 8px; line-height: 1.5; }
#sr.sr-folded { bottom: auto; height: auto; }
#sr.sr-folded > :not(.sr-head):not(.sr-help) { display: none; }
#sr.sr-folded .sr-help { margin-bottom: 0; }
@media (max-width: 640px) { #sr { top: auto; left: 8px; width: auto; height: 38vh; } #sr.sr-folded { bottom: 8px; height: auto; } body.sr-on #gw-stats { display: none; } }
body.sr-on #gw-pad { bottom: calc(10px + var(--sr-under, 0px)); }
@media (min-width: 641px) { body.sr-on #gw-msg { left: calc((100% - 306px) / 2); max-width: calc(100% - 322px); } }
@media (pointer: coarse) {
  #sr button, #sr select, #sr input[type=text] { min-height: 40px; }
  #sr .sr-cat button { min-height: 40px; padding: 1px 8px; }
  #sr .sr-cat button.sr-fold { min-width: 36px; }
  #sr .sr-axis button { min-height: 40px; padding: 1px 10px; }
  #sr label { min-height: 40px; }
  #sr input[type=checkbox] { width: 22px; height: 22px; margin: 0; flex: none; }
  #sr input[type=range] { height: 40px; }
  #sr .sr-head button { min-width: 44px; }
}
`;

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'on') for (const [n, f] of Object.entries(v)) e.addEventListener(n, f);
    else if (k in e && k !== 'style') e[k] = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids);
  return e;
}

// host = { scene, canvas, renderer, walkCamera, floors(), reload(), message(text), xrActive(), selfCheck,
//   footing(eye), walkFrom(pose), usualEye(), restand(), look, looks, setLook(key), wishLook(key) }
// How a picture lets light through: 'none' (every pixel solid), 'holes' (solid
// with holes, e.g. punched metal) or 'veil' (nowhere solid, e.g. figured glass).
export function seeThrough(map) {
  const N = 64; const cv = document.createElement('canvas'); cv.width = N; cv.height = N;
  const x = cv.getContext('2d', { willReadFrequently: true });
  if (!x || !map.image || map.isCompressedTexture) return 'holes';
  x.imageSmoothingEnabled = false; x.drawImage(map.image, 0, 0, N, N);
  const d = x.getImageData(0, 0, N, N).data; let solid = 0; let clear = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 250) solid++; else clear++;
  return clear === 0 ? 'none' : solid === 0 ? 'veil' : 'holes';
}

export function createShapeReview(host) {
  const { scene, canvas, renderer } = host;
  const FOV = 45;
  const wide = new THREE.PerspectiveCamera(FOV, 1, 0.05, 2000); const level = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 2000);
  let cam = wide;                    // level: a parallel view
  const orbit = { target: new THREE.Vector3(), yaw: 0.7, pitch: 0.6, dist: 20, roll: 0, fov: FOV, flat: false, aspect: 0 };
  let at = 0;                        // which view decides what is visible: 0 as exported, n + 1 scene n
  let sceneNow = -1;                 // the scene button that is pressed, -1 for none
  let lead = null;                   // the part of the floor one is on: at and sceneNow count in its list of scenes
  let listed = [];                   // that list, kept while the next floor is loaded
  let instead = null;                // { was, now, only }: names, when this floor does not have the scene that was pressed (only: it has one that is only a place)
  let posed = false;                 // the view was set by a scene: joining floors must not move it
  let loose = false;                 // the same, and its target is SketchUp's: anywhere on the line of sight
  const lights = new THREE.Group();
  // As much from below as from above, so that a white ceiling is white; the slanted one tells the walls apart.
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(0.5, 1, 0.8);
  const sky = new THREE.HemisphereLight(0xffffff, 0xffffff, 2.0); lights.add(sky, sun);
  // view.colours: the same light from everywhere, just enough to give a surface the colour that the file says.
  function usual() { const c = view.colours; sky.intensity = c ? Math.PI : 2.0; sky.groundColor.setScalar(c ? 1 : 1.2); sun.visible = !c; }
  const extra = new THREE.Group();   // highlight, changes, spaces: rebuilt when needed
  const caps = new THREE.Group();    // the cut faces of the section planes
  const planes = [new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];
  const clips = planes.map(() => new THREE.Plane()); // the same, 0.05 mm further out: a face lying exactly in a plane is kept whole
  let on = false;
  let walking = false;
  let parts = [];                    // [{ info, root }] one per shown level
  let selected = null;               // { part, index, group? } or { space }; group: the node of a surrounding group (plain glb)
  let panel = null;
  let folded = null;                 // the panel folded to its first line: at first on a small screen, then as the user leaves it
  const materials = new Map();
  // Kept while switching floors.
  const view = { section: [null, null, null], flip: [false, false, false], edges: null, spaces: false, changes: false, colours: false }; // edges: null until someone says: not where the room is drawn finer
  let picked = null;                 // labels of the floors ticked to be shown together, or null: one floor
  let together = null;               // those that are loaded that way
  let cuts = [null, null, null];     // per axis: { at, faces, open, lines } of the shown categories
  const quality = uses('quality') ? createQuality({ scene, canvas, renderer, lights: { sky, sun }, usual, floorY: host.floorY, message: host.message, changed: () => refresh(), optional: (o) => compare.has(o.userData), left: (o) => compare.has(o.userData) && !drawn(o) }) : null; // finer, for someone who walks
  let fresh = true;
  let refit = false;                 // set when other floors are added or left out
  const tags = createTags();         // what is switched on and off, also for floors that are shown later; reference points start off
  const doors = createDoors();       // automatic doors: they open for someone who walks
  const shutters = createShutters(); // up, down or away, by hand
  const compare = createCompare();   // design options, one item at a time
  const held = new Map();            // a member that has a door, a shutter or options -> the extras of its nodes

  // ---- materials: lit. Pushed back a little, so that lines and cut faces win where they coincide.
  const pictures = new Map();        // the same picture comes once per floor: keep one copy on the GPU
  // The same one only when its name is made from what is in it (skp-html-converter: the start of its SHA-256)
  // and it is used the same way. Any other name may stand for two pictures.
  const pictureKey = (t) => (/^[0-9a-f]{16,64}$/i.test(t.name) ? [t.name, t.image?.width, t.image?.height, t.wrapS, t.wrapT, t.magFilter, t.minFilter, t.channel, t.colorSpace, t.flipY, t.rotation, ...t.offset, ...t.repeat, ...t.center].join() : null);
  const spare = new Set();           // pictures of the floor being read that came before: closed when all of its materials are known
  function closeSpare() {
    const used = quality?.images() || new Set(); for (const m of materials.values()) for (const t of [m.map, m.emissiveMap]) if (t) used.add(t.image);
    for (const i of spare) if (!used.has(i)) i?.close?.(); spare.clear();
  }
  function material(src) {
    if (materials.has(src)) return materials.get(src);
    let map = src.map || null;
    // Some writers ask for a picture without its smaller copies: from afar its grain turns into waves that are not there.
    if (map && !map.isCompressedTexture && !(src.alphaTest > 0) && map.magFilter === THREE.LinearFilter && map.minFilter === THREE.LinearFilter) { map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; }
    const key = map && pictureKey(map);
    if (key) {
      if (pictures.has(key)) { const same = pictures.get(key); if (same !== map) { map.dispose(); spare.add(map.image); map = same; } } else pictures.set(key, map);
    }
    const kind = map && src.transparent && src.opacity === 1 ? seeThrough(map) : src.transparent ? 'veil' : map && src.alphaTest > 0 ? 'cut' : 'none';
    const m = new THREE.MeshLambertMaterial({ color: src.color, map, side: THREE.DoubleSide, transparent: kind === 'veil' || kind === 'holes', opacity: src.opacity,
      depthWrite: kind !== 'veil', alphaTest: kind === 'holes' ? 0.02 : kind === 'cut' ? src.alphaTest : 0, clippingPlanes: active(),
      polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 });
    if (src.emissive) { m.emissive.copy(src.emissive); m.emissiveMap = src.emissiveMap || null; m.userData.glow = src.emissiveIntensity; m.emissiveIntensity = view.colours ? 0 : src.emissiveIntensity; } // a lamp shines
    m.userData.see = kind === 'veil';
    quality?.keep(src, m, kind === 'veil');
    src.dispose();
    materials.set(src, m);
    return m;
  }

  const active = (list = clips, but = -1) => list.filter((_, i) => i !== but && view.section[i] !== null);
  let capCost = 0; let capTimer = null; // ms the last cut took; a slow one waits until the slider rests
  function applySection(sliding = false) {
    if (sync()) { rebuild(); return; }
    const N = [[-1, 0, 0], [0, 0, 1], [0, -1, 0]]; // keep the smaller side of X, Y, Z (model axes)
    planes.forEach((p, i) => {
      if (view.section[i] === null) return;
      p.normal.fromArray(N[i]); p.constant = view.section[i] / 1000;
      if (view.flip[i]) p.negate();
      clips[i].copy(p).constant += 5e-5;
    });
    const list = active();
    renderer.localClippingEnabled = list.length > 0;
    const set = (m) => { m.clippingPlanes = list; m.needsUpdate = true; };
    for (const m of materials.values()) set(m);
    for (const p of parts) p.root.traverse((o) => { if (o.isLineSegments) set(o.material); });
    extra.traverse((o) => { if (o.material && !o.isSprite) set(o.material); });
    clearTimeout(capTimer);
    if (sliding && capCost > 40) { clear(caps); capTimer = setTimeout(rebuildCaps, 150); } else rebuildCaps();
  }

  // ---- cut faces: flat polygons that close every cut solid
  const shown = (part, x) => tags.shown(part.tags.unit(x)); // x: a node of the part or one of its members
  // Is a node (x: its extras) or a member there at all in this view, before the categories are asked?
  // Everything that shows, counts, finds, measures or cuts something asks here.
  // What belongs to an option that is not chosen is not there, whatever was said of a shutter in it.
  const whose = new WeakMap();       // extras of a node, a member -> its part
  // The same view in the numbers of another floor's file; one that it does not have: its first scene.
  function viewOf(part, n = at) {
    if (!n || !part || part === lead || !lead) return n;
    const own = part.info.scenes || []; if (own === lead.info.scenes) return n;
    part.views ||= new Map();
    if (!part.views.has(n)) { const k = lead.info.scenes?.[n - 1] ? sameScene(lead.info.scenes, n - 1, own) : -1; part.views.set(n, (k >= 0 && own[k].shows ? k : firstScene(own, part.info.level)) + 1); }
    return part.views.get(n);
  }
  const nameAt = (list, n) => list[n]?.name ?? '元の表示';
  // Said in the panel: a floor that does not have the scene, and what it shows in its place.
  function insteadRows() {
    const say = (floor, was, now, only) => el('p', { className: 'sr-warn', 'data-instead': floor }, only ? `${floor}のシーン「${was}」は視点だけなので、見え方は「${now}」です。` : `${floor}にはシーン「${was}」がないので、「${now}」を出しています。`);
    const list = lead.info.scenes || []; const s = list[at - 1];
    return [...(instead ? [say('この階', instead.was, instead.now, instead.only)] : []),
      ...(s ? parts : []).filter((p) => p !== lead && p.info.scenes?.length && p.info.scenes !== list).flatMap((p) => { const n = sameScene(list, at - 1, p.info.scenes); return n >= 0 && p.info.scenes[n].shows ? [] : [say(p.label, s.name, nameAt(p.info.scenes, viewOf(p) - 1), n >= 0)]; })];
  }
  const inOwn = (x) => seenIn(x, viewOf(whose.get(x)));
  const ruled = (x) => (compare.out(x, at) ? false : shutters.seen(x) ?? doors.seen(x, at, (y) => (compare.has(y) ? compare.there(y, at) : inOwn(y))) ?? (compare.has(x) ? compare.there(x, at) : undefined));
  function seen(x) {
    const nodes = held.get(x); if (!nodes) return ruled(x) ?? inOwn(x);
    const say = nodes.map(ruled); return say.every((v) => v === undefined) ? inOwn(x) : nodes.some((d, i) => say[i] ?? inOwn(d));
  }
  const drawn = (o) => seen(o.userData);
  // Doors are ours only while someone walks on the screen: not in a cut, not from outside, not in VR.
  // Asked before anything is drawn or cut, so that a cut goes through the doors as the glb has them.
  const sliced = () => view.section.some((v) => v !== null);
  const inHand = () => on && walking && !sliced() && !host.xrActive();
  const sync = () => { const h = inHand(); const a = doors.control(h); const xr = host.toXr() || host.xrActive(); const b = !!quality?.control(h && !xr && !view.colours, xr); return a || b; };
  const edged = () => view.edges ?? (quality?.now ?? 'light') === 'light';
  function tint(on) { view.colours = on; for (const m of materials.values()) if (m.userData.glow !== undefined) m.emissiveIntensity = on ? 0 : m.userData.glow; sync(); if ((quality?.now ?? 'light') === 'light') usual(); }
  function cutAt(axis) {
    const at = view.section[axis];
    if (at === null) return null;
    if (cuts[axis] && cuts[axis].at === at) return cuts[axis];
    const list = [];
    for (const part of parts) {
      for (const mesh of meshesOf(part)) {
        if (!shown(part, mesh.userData) || !drawn(mesh)) continue;
        mesh.updateWorldMatrix(true, false);
        list.push({ mesh, owner: part, see: !!mesh.material.userData.see });
      }
    }
    const r = cut(list, axis, at / 1000);
    return { at, ...r, lines: outlines(r.faces) };
  }
  function capColor(f) {
    if (inSelection(f.owner, f.member)) return PICK;
    const m = f.owner.info.members[f.member];
    if (view.changes && changeOf(m)) return changeColor(changeOf(m)[0]);
    return f.see ? CUT.see : CUT.solid;
  }
  // a point of the plane (its two other axes, in m) -> world
  const onPlane = (axis, at, p) => { const q = [0, 0, 0]; q[axis] = at; q[(axis + 1) % 3] = p[0] * 1000; q[(axis + 2) % 3] = p[1] * 1000; return toWorld(q); };
  function rebuildCaps() {
    const t0 = performance.now();
    clear(caps);
    cuts = [0, 1, 2].map(cutAt);
    cuts.forEach((k, axis) => {
      if (!k) return;
      const others = active(clips, axis);
      const pos = []; const col = []; const idx = []; const c = new THREE.Color();
      for (const f of k.faces) {
        const start = pos.length / 3; c.set(capColor(f));
        for (const r of [f.outer, ...f.holes]) for (const p of r) { pos.push(...onPlane(axis, k.at, p).toArray()); col.push(c.r, c.g, c.b); }
        for (const t of f.triangles) idx.push(t[0] + start, t[1] + start, t[2] + start);
      }
      const add = (o) => { o.userData.axis = axis; caps.add(o); };
      if (idx.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
        add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes: others, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })));
      }
      const line = (points, color) => { if (points.length) add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color, clippingPlanes: others }))); };
      line(k.lines.map((p) => onPlane(axis, k.at, p)), CUT.line);
      line(k.open.flatMap((o) => o.lines.flatMap((r) => r.slice(1).flatMap((p, i) => [onPlane(axis, k.at, r[i]), onPlane(axis, k.at, p)]))), CUT.open);
    });
    if (panel) paintCut();
    capCost = performance.now() - t0;
  }
  // members cut now that could not be closed
  const openNow = () => new Set(cuts.flatMap((k) => (k ? k.open.map((o) => o.owner.info.members[o.member].id) : [])));
  let cutNote = null;
  function paintCut() {
    if (!cutNote) return;
    const ids = [...openNow()];
    cutNote.hidden = !ids.length;
    cutNote.textContent = ids.length ? `形が閉じていないため、切り口をふさげない部材：${ids.length}（オレンジの線）　${ids.slice(0, 3).join('、')}${ids.length > 3 ? ' ほか' : ''}` : '';
  }

  // ---- attach / detach
  function attach(info, root, label) {
    if (!on) { scene.add(lights, extra, caps); on = true; if ((quality?.now ?? 'light') === 'light') usual(); }
    addPart(info, root, label, true);
    const turned = follow();
    let fitted = false;
    if (fresh) {
      walking = false; fit([1, 0.75, 1]); fresh = false; fitted = true;
      if (bounds().isEmpty() && scenes().length) { const n = scenes().findIndex((s) => s.levels.includes(info.level)); if (n >= 0) { sceneNow = n; apply(n); } } // nothing was visible when it was exported
    }
    if (refit) { if (posed) place(); else { fit(); fitted = true; } refit = false; }
    const settled = compare.settle(at);
    const own = turned || settled || compare.told() || compare.loose || (parts.length > 1 && compare.items(at).length > 0); // floors together follow the one one is on
    if (turned) quality?.regroup();
    if (own || shutters.told()) host.regrid(); // what was said by hand holds for the floors that are shown again
    if (own) host.restand(); // and so for where one starts on them
    host.wishLook(compare.background);
    refresh();
    if (fitted && !posed) fit(); // again, now that the panel is there and its size is known
  }

  // Another floor: its file may list other scenes, or the same in another order. The scene stays by its
  // name; where there is none of that name, the floor's first one. What was chosen by hand stays, and so
  // does a walk. -> what is visible must be looked at again (it was asked for with the old numbers)
  function follow() {
    const list = lead.info.scenes || []; const before = listed; listed = list; instead = null;
    if (fresh) return false;
    const was = at; const pressed = before[sceneNow]; const find = (n) => (before[n] ? sameScene(before, n, list) : -1); const here = find(sceneNow);
    if (here >= 0 && list[here].shows) { sceneNow = here; at = here + 1; } else {
      if (at > 0) {
        let n = find(at - 1); const only = n >= 0 && !list[n].shows;
        if (n < 0 || only) { n = firstScene(list, lead.info.level); instead = { was: before[at - 1].name, now: nameAt(list, n), only }; }
        at = n + 1;
      }
      if (here >= 0) sceneNow = here; else if (pressed) { sceneNow = at - 1; instead = { was: pressed.name, now: nameAt(list, at - 1) }; } // the one that was pressed is named, also when it was only a place
    }
    const s = list[sceneNow];
    if (posed && !walking && s && JSON.stringify(s.camera) !== JSON.stringify(pressed?.camera)) { look(s); place(); } // the same place: as one has turned it
    return at !== was || parts.some((p) => viewOf(p) !== at);
  }

  // main: the floor one is on, the last to come.
  function addPart(info, root, label = info.level, main = false) {
    const part = { info, root, label, tags: readTags(info) }; parts.push(part); if (main) lead = part;
    root.traverse((o) => whose.set(o.userData, part)); for (const m of info.members) whose.set(m, part);
    quality?.parts(parts); closeSpare(); cuts = [null, null, null]; extent = null;
    if (!info.standard) {
      if (uses('doors')) doors.add(part);
      if (uses('shutters')) shutters.add(part);
      if (uses('compare')) compare.add(part, main, (n) => viewOf(part, n));
      hold(root, info, (d) => doors.has(d) || shutters.has(d) || compare.has(d));
    }
    for (const m of info.members) { const u = part.tags.unit(m); if (u.reference) tags.startOff(u); }
    root.traverse((o) => {
      if (o.isMesh && !o.geometry.attributes.normal) flatten(o.geometry);
      if (o.isLight) o.layers.disableAll(); // the room is lit from here; what hangs below it stays
      if (o.isLineSegments) { o.material.dispose(); o.material = new THREE.LineBasicMaterial({ color: 0x20242b, transparent: true, opacity: 0.55 }); }
    });
  }

  // A mesh without normals: flat faces, as glTF asks for. The triangles keep their order, so the ranges hold.
  function flatten(g) {
    if (g.index) { const n = g.index.count; for (const [k, a] of Object.entries(g.toNonIndexed().attributes)) g.setAttribute(k, a); g.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1)); }
    g.computeVertexNormals();
  }

  // The members of which a node is ours to switch, with all of their nodes: a part that does not move counts too.
  function hold(root, info, ours) {
    const nodes = []; root.traverse((o) => { if (o.isMesh && o.userData.ranges) nodes.push(o.userData); });
    for (const d of nodes) if (ours(d)) for (const [i] of d.ranges) if (info.members[i]) held.set(info.members[i], []);
    if (held.size) for (const d of nodes) for (const m of new Set(d.ranges.map(([i]) => info.members[i]))) held.get(m)?.push(d);
  }

  // The host is about to free the model.
  function detach() {
    clearTimeout(capTimer); closeSpare(); quality?.free(plain());
    clear(extra); clear(caps); cuts = [null, null, null]; pictures.clear();
    for (const p of parts) p.root.traverse((o) => { if (o.isLineSegments) { o.geometry.dispose(); o.material.dispose(); } });
    parts = []; lead = null; selected = null; taps = []; materials.clear(); extent = null; doors.clear(); shutters.clear(); compare.clear(); held.clear();
    if (on) { scene.remove(lights, extra, caps); on = false; renderer.localClippingEnabled = false; }
    if (panel) panel.hidden = true;
    document.body.classList.remove('sr-on');
  }

  function clear(group) {
    for (const o of [...group.children]) {
      group.remove(o);
      if (o.userData.borrowed) { o.geometry.deleteAttribute('position'); o.geometry.deleteAttribute('normal'); } // still used by the model
      o.geometry?.dispose();
      o.material?.map?.dispose?.();
      o.material?.dispose();
    }
  }

  // ---- members
  function* meshesOf(part) {
    const list = [];
    part.root.traverse((o) => { if (o.isMesh && o.userData.ranges) list.push(o); });
    yield* list;
  }
  function memberMesh(part, index, mat) {
    const g = new THREE.Group();
    for (const o of meshesOf(part)) {
      if (!drawn(o)) continue;
      for (const [i, start, count] of o.userData.ranges) {
        if (i !== index) continue;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', o.geometry.attributes.position);
        geo.setAttribute('normal', o.geometry.attributes.normal);
        geo.setIndex(new THREE.BufferAttribute(o.geometry.index.array.slice(start, start + count), 1));
        const m = new THREE.Mesh(geo, mat);
        m.userData.borrowed = true;
        m.frustumCulled = false; // its bounds would be those of the whole mesh
        o.updateWorldMatrix(true, false);
        m.applyMatrix4(o.matrixWorld);
        m.userData.of = o;
        g.add(m);
      }
    }
    return g.children.slice();
  }
  // The members inside the selected group, or the selected one alone.
  const inSelection = (part, index) => selected && selected.part === part && (selected.index === index
    || (selected.group !== undefined && part.info.members[index].trail.some((t) => t.node === selected.group)));
  function groupMeshes(part, mat) { // one mesh per mesh, however many members
    const out = [];
    for (const o of meshesOf(part)) {
      const list = !drawn(o) || !shown(part, o.userData) ? [] : o.userData.ranges.filter(([i]) => inSelection(part, i)); if (!list.length) continue;
      const src = o.geometry.index.array; const idx = new Uint32Array(list.reduce((s, r) => s + r[2], 0)); let n = 0;
      for (const [, start, count] of list) { idx.set(src.subarray(start, start + count), n); n += count; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', o.geometry.attributes.position); geo.setAttribute('normal', o.geometry.attributes.normal); geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const m = new THREE.Mesh(geo, mat); m.userData.borrowed = true; m.userData.of = o; m.frustumCulled = false; o.updateWorldMatrix(true, false); m.applyMatrix4(o.matrixWorld); out.push(m);
    }
    return out;
  }
  const overlay = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

  function spaceMeshes(s, n) {
    const shape = new THREE.Shape(s.outline_mm.map((p) => new THREE.Vector2(p[0] / 1000, p[1] / 1000)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: (s.z_mm[1] - s.z_mm[0]) / 1000, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2).translate(0, s.z_mm[0] / 1000, 0); // (x, y, z up) -> (x, z, -y)
    const hue = (0.55 + n * 0.382) % 1; // neighbours in the list get clearly different colours
    const mesh = new THREE.Mesh(geo, overlay(new THREE.Color().setHSL(hue, 0.7, 0.5), selected && selected.space === s ? 0.5 : 0.22));
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
    const x = cv.getContext('2d');
    const out = [mesh];
    if (x) {
      x.fillStyle = 'rgba(10,14,22,.8)'; x.fillRect(0, 0, 512, 96);
      x.fillStyle = '#fff'; x.font = '600 40px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(`${s.name}  ${s.area_m2.toFixed(1)}㎡`, 256, 50, 500);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      const c = s.outline_mm.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]).map((v) => v / s.outline_mm.length);
      toWorld([c[0], c[1], (s.z_mm[0] + s.z_mm[1]) / 2], sp.position);
      sp.scale.set(1.8, 0.34, 1); sp.renderOrder = 10; sp.userData.space = s;
      out.push(sp);
    }
    mesh.userData.space = s;
    return out;
  }

  const lay = (list) => { for (const o of list) extra.add(o); }; // often none: what is hidden has no meshes
  function rebuild() {
    if (sync()) extent = null;
    clear(extra);
    for (const p of parts) {
      p.root.traverse((o) => {
        if (o.userData.category === undefined && o.userData.group === undefined) return;
        o.visible = shown(p, o.userData) && (!o.userData.edges || edged()) && drawn(o);
      });
      if (view.changes) {
        p.info.members.forEach((m, i) => {
          if (changeOf(m) && shown(p, m) && seen(m)) lay(memberMesh(p, i, overlay(changeColor(changeOf(m)[0]), 0.6)));
        });
        for (const r of p.info.removed) {
          const [a, b] = r.bbox_mm.map((q) => toWorld(q));
          const box = new THREE.Box3().setFromPoints([a, b]);
          const h = new THREE.Mesh(new THREE.BoxGeometry(...box.getSize(new THREE.Vector3()).toArray()), overlay(CHANGE.削除, 0.35));
          box.getCenter(h.position);
          extra.add(h);
        }
      }
      if (view.spaces) p.info.spaces.forEach((s, n) => lay(spaceMeshes(s, n)));
    }
    if (selected && selected.group !== undefined) lay(groupMeshes(selected.part, overlay(PICK, 0.65)));
    else if (selected && selected.part && shown(selected.part, selected.part.info.members[selected.index])) lay(memberMesh(selected.part, selected.index, overlay(PICK, 0.65)));
    cuts = [null, null, null]; // the shown categories may have changed
    quality?.changed();
    applySection();
  }

  // Bounds of the triangles that are drawn (not of every vertex in a shared buffer).
  function drawnBox(o) {
    const b = new THREE.Box3(); const v = new THREE.Vector3();
    const pos = o.geometry.attributes.position; const idx = o.geometry.index;
    o.updateWorldMatrix(true, false);
    for (let i = 0; i < (idx ? idx.count : pos.count); i++) b.expandByPoint(v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(o.matrixWorld));
    return b;
  }

  // ---- picking
  const ray = new THREE.Raycaster();
  // Which member a triangle belongs to: from the ranges of the mesh. A mesh that is
  // placed many times (one shape, a node per place) has no number at its vertices.
  // Whatever the order of the ranges; undefined for a triangle that is in none of them.
  function memberAt(o, face) {
    const range = o.userData.ranges.find(([, start, count]) => face * 3 >= start && face * 3 < start + count);
    return range && range[0];
  }
  function pickRay() {
    const hits = [];
    for (const p of parts) for (const o of meshesOf(p)) if (o.visible) hits.push(...ray.intersectObject(o, false).map((h) => ({ ...h, part: p })));
    hits.sort((a, b) => a.distance - b.distance);
    const list = active(planes);
    const h = hits.find((x) => list.every((pl) => pl.distanceToPoint(x.point) >= -1e-6));
    const c = pickCap();
    if (c && (!h || c.distance <= h.distance + 1e-6)) return c;
    if (!h) return null;
    const index = memberAt(h.object, h.faceIndex);
    return h.part.info.members[index] ? { part: h.part, index, point: h.point } : null;
  }
  function pickCap() {
    let best = null;
    cuts.forEach((k, axis) => {
      if (!k) return;
      const point = ray.ray.intersectPlane(planes[axis], new THREE.Vector3());
      if (!point || active(planes, axis).some((pl) => pl.distanceToPoint(point) < -1e-6)) return;
      const distance = point.distanceTo(ray.ray.origin);
      const m = [point.x, -point.z, point.y]; const p = [m[(axis + 1) % 3], m[(axis + 2) % 3]];
      const f = k.faces.filter((q) => inFace(p, q)).sort((a, b) => a.area - b.area)[0];
      if (f && (!best || distance < best.distance)) best = { part: f.owner, index: f.member, point, distance };
    });
    return best;
  }
  function pickAt(x, y) {
    const r = canvas.getBoundingClientRect();
    const c = camera(); c.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), c);
    if (view.spaces) {
      const s = ray.intersectObjects(extra.children.filter((o) => o.isSprite), false)[0];
      if (s) return { space: s.object.userData.space };
    }
    return pickRay();
  }
  function select(s) { selected = s; refresh(); }
  function find(text) {
    const t = text.trim().toLowerCase();
    if (!t) return null;
    for (const exact of [true, false]) {
      for (const part of parts) {
        const index = part.info.members.findIndex((m) => seen(m) && (exact ? m.id.toLowerCase() === t : m.id.toLowerCase().includes(t)));
        if (index >= 0) return { part, index };
      }
    }
    return null;
  }

  // ---- view from outside
  const camera = () => (walking || host.xrActive() ? host.walkCamera : cam);
  // How much of the bottom of the window the panel takes when it lies there (a phone upright): the
  // pad that walks (app.js) stands above it.
  function under() {
    const p = panel && !panel.hidden ? panel.getBoundingClientRect() : null; const H = window.innerHeight;
    const low = p && p.height > 0 && p.top > H / 2 && p.width > window.innerWidth * 0.6;
    document.body.style.setProperty('--sr-under', `${low ? Math.ceil(H - p.top + 4) : 0}px`);
  }
  // The part of the window that the model is fitted into: below the top bar and beside (or above) the
  // panel. A scene keeps its own view, as SketchUp saved it: the whole window.
  function room() {
    const W = canvas.clientWidth || window.innerWidth; const H = canvas.clientHeight || window.innerHeight;
    const r = { W, H, left: 0, top: 0, right: W, bottom: H };
    if (posed || !on) return r;
    const bar = document.querySelector('.gw-bar'); const b = bar && bar.getBoundingClientRect();
    if (b && b.bottom > 0 && b.bottom < H / 2) r.top = b.bottom;
    const p = panel && !panel.hidden ? panel.getBoundingClientRect() : null;
    if (p && p.width > 0 && p.height > 0) {
      if (p.left > W * 0.35 && p.top < H / 2 && p.height > H * 0.4) r.right = Math.max(W * 0.3, p.left); // beside, on the right
      else if (p.top > H * 0.3 && p.width > W * 0.6) r.bottom = Math.max(r.top + H * 0.2, p.top); // under it
    }
    return r;
  }
  function place() {
    const cp = Math.cos(orbit.pitch); const aspect = (canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight);
    const box = extent || (extent = bounds()); const mid = box.isEmpty() ? orbit.target : box.getCenter(new THREE.Vector3()); const size = box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length();
    cam = orbit.flat ? level : wide;
    // A parallel view looks the same from any distance: stand outside, so that nothing is behind the eye.
    const away = orbit.flat ? Math.max(orbit.dist, orbit.target.distanceTo(mid) + size) : orbit.dist;
    cam.position.set(Math.sin(orbit.yaw) * cp, Math.sin(orbit.pitch), Math.cos(orbit.yaw) * cp).multiplyScalar(away).add(orbit.target);
    cam.up.set(0, 1, 0);
    if (cp < 1e-3) cam.up.set(-Math.sin(orbit.yaw), 0, -Math.cos(orbit.yaw)); // straight down: north stays up
    cam.near = Math.max(0.02, (box.containsPoint(cam.position) ? 0 : orbit.dist) / 1000);
    cam.far = Math.max(orbit.dist * 20 + 200, cam.position.distanceTo(mid) + size);
    const fov = fovFor(orbit, aspect);
    if (orbit.flat) { cam.top = orbit.dist * Math.tan(THREE.MathUtils.degToRad(fov / 2)); cam.bottom = -cam.top; cam.right = cam.top * aspect; cam.left = -cam.right; } else { cam.fov = fov; cam.aspect = aspect; }
    const r = room(); const ox = r.W / 2 - (r.left + r.right) / 2; const oy = r.H / 2 - (r.top + r.bottom) / 2;
    if (Math.abs(ox) >= 1 || Math.abs(oy) >= 1) cam.setViewOffset(r.W, r.H, ox, oy, r.W, r.H); // the middle of that part, not of the window
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    cam.lookAt(orbit.target);
    if (orbit.roll) cam.rotateZ(orbit.roll);
  }
  let extent = null;                 // what place() needs of bounds(): kept until the shown members change
  function bounds() {
    const b = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const p of parts) for (const m of p.info.members) if (!m.reference && seen(m)) for (const q of m.bbox_mm) b.expandByPoint(toWorld(q, v));
    return b;
  }
  function fit(dir) {
    const b = bounds();
    if (b.isEmpty()) return;
    b.getCenter(orbit.target);
    const r = b.getSize(new THREE.Vector3()).length() / 2;
    Object.assign(orbit, { roll: 0, fov: FOV, aspect: 0 }); posed = false; loose = false; extent = null; // parallel or not: as it is
    const w = room(); const share = Math.min(1, (w.bottom - w.top) / w.H, (w.right - w.left) / w.H); // of the height of the window: the room it has across and up
    orbit.dist = Math.max(1, r / Math.sin(Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * share)));
    if (dir) {
      orbit.yaw = Math.atan2(dir[0], dir[2]);
      orbit.pitch = Math.atan2(dir[1], Math.hypot(dir[0], dir[2]));
    }
    place();
  }

  // Perspective or parallel, by hand. Both show the same size at the target, so only the target
  // matters: what is in the middle of the window (the view itself does not move by this).
  function project(flat) {
    if (walking || orbit.flat === flat) return;
    if (loose) {
      cam.updateMatrixWorld();
      ray.setFromCamera(new THREE.Vector2(0, 0), cam);
      ray.near = orbit.flat ? 0 : 0.2; // not the wall the eye stands in
      const hit = pickRay(); ray.near = 0; const b = bounds(); const from = orbit.flat ? orbit.target : cam.position;
      const p = hit ? hit.point : b.isEmpty() ? null : b.getCenter(new THREE.Vector3());
      const depth = p ? ray.ray.direction.dot(p.clone().sub(from)) : 0;
      if (orbit.flat) orbit.target.addScaledVector(ray.ray.direction, depth);
      else if (depth > 0.2) { orbit.target.copy(from).addScaledVector(ray.ray.direction, depth); orbit.dist = depth; }
      loose = false;
    }
    orbit.flat = flat;
    place();
  }

  // ---- the scenes of the SketchUp model
  const scenes = () => (lead || parts[0])?.info.scenes || [];
  // Floors that the pressed scene shows and that are not opened (on Quest the files are opened one at a time).
  function closedFloors() {
    const s = scenes()[sceneNow]; const have = new Set(host.floors().map((f) => f.label));
    return (s && s.shows ? s.levels : []).filter((l) => !have.has(l) && !parts.some((p) => p.info.level === l));
  }
  // A scene puts everything back as it was saved, like in SketchUp: what is visible and the view.
  // What it does not save stays as it is. -1: as exported.
  function goScene(n) {
    const s = scenes()[n];
    if (n >= 0 && !s) return;
    if (host.busy()) { host.message('読み込みが終わってから、もう一度押してください。'); return; }
    sceneNow = n; walking = false; instead = null;
    apply(n);
    refresh();
    // The floors that the scene shows, all together: a scene is of the whole building.
    const have = new Set(host.floors().map((f) => f.label));
    const closed = closedFloors(); // the panel keeps saying it: this message gives way to that of the next load
    if (closed.length) host.message(`このシーンに出る階のうち、${closed.join('・')}はまだ開いていません。`);
    const want = new Set((s && s.shows ? s.levels : []).filter((l) => have.has(l)));
    if (!want.size || have.size < 2) return;
    const missing = [...want].some((l) => !shownFloors().includes(l));
    if (missing && heavy(weigh(want))) { picked = want; refresh(); host.message('このシーンは複数の階にまたがり、大きいので、読み込む前に止めました。右の「階を重ねる」で、読み込むかを選べます。'); return; }
    if (want.size > 1) showFloors(want);
    else if (missing || together) { picked = null; together = null; refit = true; host.reload(want); }
  }
  // What is visible and the view of scene n, without loading anything.
  function apply(n) {
    const s = scenes()[n];
    if (!s || s.shows) {
      sync(); at = n + 1; extent = null;
      doors.mode = 'auto'; shutters.forget(); compare.release(); quality?.regroup();
      tags.showAll(); tags.anyValue(); view.section = [null, null, null]; view.flip = [false, false, false]; view.changes = false;
      if (selected && selected.part && !seen(selected.part.info.members[selected.index])) selected = null;
      host.regrid();
    }
    if (!s) { orbit.flat = false; fit([1, 0.75, 1]); } // as it opened
    else { look(s); posed = true; place(); }
  }
  function look(s) {
    const o = s.camera && orbitOf(s.camera, FOV);
    if (o) { orbit.target.copy(o.target); delete o.target; Object.assign(orbit, o); loose = true; }
  }

  const touches = new Map();
  let press = null;
  let taps = [];                     // the last two clicks: when, and what was selected before
  const orbiting = () => on && !walking && !host.xrActive();
  function pan(dx, dy) {
    const k = (2 * orbit.dist * Math.tan(THREE.MathUtils.degToRad(fovFor(orbit, (canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight)) / 2))) / (canvas.clientHeight || window.innerHeight);
    orbit.target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), -dx * k)
      .addScaledVector(new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), dy * k);
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!on) return;
    press = { x: e.clientX, y: e.clientY, moved: false };
    if (!orbiting()) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button !== 0 || e.shiftKey });
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) press.moved = true;
    const t = touches.get(e.pointerId);
    if (!t || !orbiting()) return;
    const dx = e.clientX - t.x; const dy = e.clientY - t.y;
    if (touches.size === 2) {
      const o = [...touches].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(t.x - o.x, t.y - o.y); const after = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      if (before > 1 && after > 1) orbit.dist = THREE.MathUtils.clamp(orbit.dist * (before / after), Math.min(0.2, orbit.dist), Math.max(1500, orbit.dist));
      pan(dx / 2, dy / 2);
    } else if (t.pan) pan(dx, dy);
    else { orbit.roll = 0; orbit.yaw -= dx * 0.006; orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + dy * 0.006, -Math.PI / 2, Math.PI / 2); }
    t.x = e.clientX; t.y = e.clientY;
    place();
  });
  const release = (e) => {
    touches.delete(e.pointerId);
    if (on && press && !press.moved && e.type === 'pointerup' && e.button === 0) { taps = [...taps, { was: selected, t: e.timeStamp }].slice(-2); select(pickAt(e.clientX, e.clientY)); }
    press = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', (e) => {
    if (!orbiting()) return;
    e.preventDefault();
    orbit.dist = THREE.MathUtils.clamp(orbit.dist * Math.exp(Math.sign(e.deltaY) * 0.12), Math.min(0.2, orbit.dist), Math.max(1500, orbit.dist));
    place();
  }, { passive: false });

  // ---- panel
  // The categories; with the SketchUp tags of the converter, a tree of their folders.
  const tagged = () => parts.some((p) => p.tags.tagged);
  const word = () => (tagged() ? 'タグ' : '部位');
  const inView = () => parts.flatMap((p) => p.info.members.filter(seen).map((m) => p.tags.unit(m)));
  const path = (names) => names.join(' › ');
  const count = (r) => el('span', { className: 'sr-num', style: 'flex:none', title: r.all > r.own ? `このタグの部材 ${r.own}、中に入れた別のタグの部材 ${r.all - r.own}` : '' }, r.all > r.own ? `${r.own}（中 ${r.all - r.own}）` : String(r.own));
  // One alone, without unticking the others one by one. Pressed again: everything, as it opened, so
  // the reference points of a marked glb stay off.
  function onlyButton(r, name, key, only) {
    return el('button', { type: 'button', 'data-k': `only${key}`, 'aria-pressed': String(r.alone), 'aria-label': `${name}だけ表示`, title: r.alone ? 'もう一度押すと、すべて表示' : `${name}だけ表示`,
      on: { click: () => { if (r.alone) tags.showAll(); else only(); refresh(); } } }, 'だけ表示');
  }
  function categoryRows() {
    const { rows, every } = tagRows(inView(), tags); const asked = tags.asked();
    const missing = asked && asked.length && !every.some((r) => tags.isOn(r.tag)) ? asked : [];
    const tick = (r, name, turn, more) => {
      const c = check(name, r.state === 'on', turn, more); c.firstChild.indeterminate = r.state === 'some';
      if (r.blocked) { c.classList.add('sr-dim'); c.title = `外側のタグを隠しているので、出ていません`; }
      return c;
    };
    return [el('div', { className: 'sr-row' }, el('button', { type: 'button', 'data-k': 'all', on: { click: () => { tags.showAll(); tags.anyValue(); refresh(); } } }, 'すべて表示'), el('button', { type: 'button', 'data-k': 'none', on: { click: () => { tags.hideAll(); refresh(); } } }, 'すべて隠す')),
      ...(missing.length ? [el('p', { className: 'sr-warn' }, `${missing[0].folder ? 'フォルダ' : word()}${missing.map((r) => `「${r.name}」`).join('')}は、この表示にはありません。`)] : []),
      ...rows.map((r, i) => {
        const style = r.depth ? `padding-left:${r.depth * 16}px` : '';
        if (r.folder) {
          const key = folderKey(r.folder);
          return el('div', { className: 'sr-cat sr-folder', style }, el('button', { type: 'button', className: 'sr-fold', 'data-k': `fold${key}`, 'aria-expanded': String(r.open), 'aria-label': `フォルダ ${r.name} を${r.open ? 'たたむ' : '開く'}`, on: { click: () => { if (r.open) tags.folded.add(key); else tags.folded.delete(key); refresh(); } } }, r.open ? '▾' : '▸'),
            tick(r, r.name, (v) => tags.turnFolder(r.folder, v), el('span', { className: 'sr-num', style: 'flex:none' }, String(r.own))), onlyButton(r, `フォルダ ${r.name} `, key, () => tags.onlyFolder(r.folder)));
        }
        return el('div', { className: 'sr-cat', style }, tick(r, r.tag.name, (v) => tags.turn(r.tag, v), count(r)), onlyButton(r, r.tag.name, i, () => tags.only(r.tag)));
      })];
  }
  // The filter: a member stays when it fits on every axis. The numbers count what the ticks above and the other axes leave.
  function filterRows() {
    const axes = new Map();
    for (const p of parts) for (const a of p.tags.axes) axes.set(a.name, new Set([...(axes.get(a.name) || []), ...a.values]));
    for (const a of tags.axes()) if (!axes.has(a)) axes.set(a, new Set()); // chosen on another floor
    if (!axes.size) return [];
    const units = inView().filter(tags.passes);
    const rows = [...axes].map(([axis, names], i) => {
      const n = new Map(); for (const u of units) if (tags.fits(u, axis)) { const v = u.facets[axis] ?? NONE; n.set(v, (n.get(v) || 0) + 1); }
      const now = tags.values(axis); const values = [...new Set([...names, ...n.keys(), ...now])].filter((v) => v !== NONE); values.push(NONE);
      const button = (label, pressed, key, press) => el('button', { type: 'button', 'aria-pressed': String(pressed), 'data-k': `f${i}-${key}`, on: { click: () => { press(); refresh(); } } }, label);
      return el('div', { className: 'sr-row sr-axis', role: 'group', 'aria-label': `${axis}で絞り込む` }, el('span', { className: 'sr-num' }, axis),
        button('すべて', !now.size, 'all', () => tags.anyValue(axis)), ...values.map((v) => button(`${v} ${n.get(v) || 0}`, now.has(v), v, () => tags.pick(axis, v))));
    });
    const none = units.length > 0 && !units.some((u) => tags.fits(u));
    return [el('h2', {}, '絞り込み'), ...rows, ...(none ? [el('p', { className: 'sr-warn' }, '絞り込みに合う部材は、この表示にはありません。')] : [])];
  }
  // ---- several floors together (an atrium, a stair well)
  const weigh = (labels) => {
    const list = host.floors().filter((f) => labels.has(f.label));
    const known = list.reduce((s, f) => s + (f.triangles || 0), 0); // at least this many
    // the bytes once read: a meshopt-compressed glb unpacks to about twice its file
    const bytes = list.reduce((s, f) => s + (f.unpacked ?? f.size ?? 0), 0);
    return { floors: list.length, bytes, packed: list.some((f) => (f.unpacked ?? 0) > (f.size ?? 0)), known, triangles: list.every((f) => f.triangles !== undefined) ? known : null };
  };
  // A plain glb: one file in memory whatever is shown, and no baseline for the weight of a floor but its triangles.
  const plain = () => !!(parts[0] && parts[0].info.standard);
  const heavy = (w) => (!plain() && w.bytes > HEAVY.bytes) || w.known > HEAVY.triangles;
  const size = (b) => (b < 1e5 ? `${Math.ceil(b / 1e3)}KB` : `${(b / 1e6).toFixed(1)}MB`);
  const weight = (w) => [w.triangles === null ? '' : `三角形 ${w.triangles.toLocaleString('ja-JP')}`, plain() && w.triangles !== null ? '' : `${size(w.bytes)}${w.packed ? '（展開後）' : ''}`].filter(Boolean).join('・');
  // Shows these floors together (labels), or only the current one (null).
  function showFloors(labels) {
    const now = labels && labels.size > 1 ? new Set(labels) : null;
    picked = now;
    if (String(now && [...now].sort()) === String(together && [...together].sort())) { refresh(); return; }
    together = now; refit = true; host.reload(now);
  }
  // A plain glb comes as one part, whatever floors it shows.
  const shownFloors = () => (parts.length === 1 && together ? [...together] : parts.map((p) => p.label));
  function floorRows() {
    const all = host.floors();
    if (all.length < 2) return [];
    const labels = shownFloors();
    const want = picked || new Set(labels);
    const w = weigh(want); const waiting = heavy(w) && [...want].some((l) => !labels.includes(l));
    const tick = (l, v) => { const s = new Set(want); if (v) s.add(l); else s.delete(l); if (!s.size) return refresh(); if (heavy(weigh(s))) { picked = s; return refresh(); } return showFloors(s); };
    const everything = new Set(all.map((f) => f.label));
    return [el('h2', {}, '階を重ねる（吹き抜けなど）'),
      ...all.map((f) => el('label', {}, el('input', { type: 'checkbox', checked: want.has(f.label), on: { change: (e) => tick(f.label, e.target.checked) } }), el('span', {}, f.label),
        el('span', { className: 'sr-num', style: 'flex:none' }, weight(weigh(new Set([f.label])))))),
      el('div', { className: 'sr-num' }, `合計 ${w.floors}階　${weight(w)}`),
      ...(waiting ? [el('p', { className: 'sr-warn' }, '大きいので、表示が遅くなったり、メモリが足りなくなったりするおそれがあります。階を減らすか、このまま読み込むかを選んでください。'),
        el('div', { className: 'sr-row' }, el('button', { type: 'button', on: { click: () => showFloors(want) } }, 'このまま読み込む'), el('button', { type: 'button', on: { click: () => { picked = together; refresh(); } } }, 'やめる'))]
        : [el('div', { className: 'sr-row' }, el('button', { type: 'button', 'aria-pressed': String(labels.length === all.length), on: { click: () => { if (heavy(weigh(everything))) { picked = everything; refresh(); } else showFloors(everything); } } }, '全階を表示'))])];
  }
  const check = (label, checked, change, ...more) => el('label', {}, el('input', { type: 'checkbox', checked, on: { change: (e) => { change(e.target.checked); refresh(); } } }), el('span', {}, label), ...more);

  // What is selected stays selected when its category is switched off (and can be found by its ID),
  // but it is not drawn: say so, instead of lighting up something that is not there.
  function hiddenNote() {
    if (!selected || !selected.part) return [];
    const inside = selected.part.info.members.filter((m, i) => inSelection(selected.part, i));
    if (!inside.some(seen)) return [el('p', { className: 'sr-warn', 'data-away': '' }, compare.told() ? '案、自動ドア、シャッターのどれかの切り替えで、いまはモデルに出ていません。' : '自動ドアかシャッターの切り替えで、いまはモデルに出ていません。')];
    const units = [...new Set(inside.map((m) => selected.part.tags.unit(m)))];
    return whyHidden(units, selected.group === undefined ? '' : 'その部材は');
  }
  // units that are not drawn: which category, tag or filter keeps them away, and a button to undo that
  function whyHidden(units, some) {
    // what to switch on: the tags that were switched off, else the innermost one
    const off = [...new Map(units.filter((u) => !tags.passes(u)).flatMap((u) => { const no = u.chain.filter((t) => tags.said(t) === false); return no.length ? no : u.chain.slice(-1); }).map((t) => [t.key, t])).values()];
    const axes = off.length ? [] : tags.axes().filter((a) => units.some((u) => !tags.values(a).has(u.facets[a] ?? NONE)));
    const button = (label, press) => el('div', { className: 'sr-row' }, el('button', { type: 'button', on: { click: () => { press(); refresh(); } } }, label));
    if (off.length) {
      const names = off.map((t) => `「${t.name}」`).join('');
      return [el('p', { className: 'sr-warn', 'data-off': off.map((t) => t.name).join(' ') }, `${word()}${names}を隠しているので、${some}モデルに出ていません。`), button(`${names}を表示`, () => { for (const t of off) tags.turn(t, true); })];
    }
    if (!axes.length) return [];
    return [el('p', { className: 'sr-warn', 'data-axis': axes.join(' ') }, `絞り込み（${axes.join('・')}）に合わないので、${some}モデルに出ていません。`), button('絞り込みを外す', () => { for (const a of axes) tags.anyValue(a); })];
  }
  // Automatic doors: how they behave for someone who walks.
  function doorRows() {
    if (!doors.count && !doors.still.length) return [];
    const mode = (label, m, title) => el('button', { type: 'button', 'data-k': `door-${m}`, 'aria-pressed': String(doors.mode === m), title, on: { click: () => { doors.mode = m; quality?.regroup(); refresh(); } } }, label);
    return [el('h2', {}, '自動ドア（中を歩く時）'),
      ...(doors.count ? [el('div', { className: 'sr-row', role: 'group', 'aria-label': '自動ドアの動き' }, mode('自動', 'auto', '近づくと開き、離れると閉まります'), mode('開けたまま', 'open', '歩いている間、すべて開けておきます'), mode('閉めたまま', 'closed', '歩いている間、すべて閉めておきます'),
        mode('シーンの姿', 'scene', '動かさず、シーンに保存された姿で出します')),
      el('div', { className: 'sr-num' }, `${doors.count}か所${doors.readers ? `（うちカードリーダー付き ${doors.readers}。認証が済んだものとして開きます）` : ''}。外から見る時・断面・VRでは、保存された姿のままです。`)] : []),
      ...(doors.still.length ? [el('p', { className: 'sr-warn', 'data-still': '' }, `動かせないので、止めたままの自動ドア：${doors.still.map(([why, n]) => `${n}か所（${why}）`).join('、')}`)] : [])];
  }
  // Design options. Only what is there changes: not the eye, the walk, the floor, the tags, the doors...
  function choose(f) { f(); extent = null; host.regrid(); quality?.regroup(); refresh(); }
  const NOT_MADE = 'いまのほかの選択とは、組み合わせが用意されていません';
  function compareRows() { // aria-disabled, not disabled: the focus stays, and a tap says why
    const list = compare.items(at); if (!list.length && !compare.unknown && !compare.bad) return [];
    const warn = (text) => el('p', { className: 'sr-warn' }, text);
    return [el('h2', {}, '案を見比べる'),
      ...list.map((i) => el('div', { className: 'sr-row sr-axis', role: 'group', 'aria-label': i.name }, el('span', { className: 'sr-num' }, i.name),
        ...i.options.map((o) => el('button', { type: 'button', 'data-k': `compare:${i.id}:${o.id}`, 'aria-pressed': String(o.id === i.now), 'aria-disabled': String(o.off), title: o.off ? NOT_MADE : '',
          on: { click: () => (o.off ? host.message(`${NOT_MADE}。`) : choose(() => compare.pick(i.id, o.id, at))) } }, o.name)))),
      ...(list.length ? [el('div', { className: 'sr-row' }, el('button', { type: 'button', 'data-k': 'compare-back', 'aria-disabled': String(!compare.moved(at)), title: '案の選択だけを、シーンに保存された案へ戻します。見ている場所は変わりません', on: { click: () => { if (compare.moved(at)) choose(() => compare.release()); } } }, 'シーンの案に戻す'))] : []),
      ...(compare.dropped.length ? [warn(`この階では用意されていない組み合わせになるので、${compare.dropped.map((n) => `「${n}」`).join('')}をシーンの案に戻しました。`)] : []),
      ...(compare.clash(at) ? [warn('重ねた階の案が、用意されていない組み合わせになっています。')] : []),
      ...(compare.over ? [warn('比較の項目か案が多すぎるので、先に書かれた12個ずつだけを出しています。')] : []),
      ...(compare.unknown ? [warn('このファイルの比較の設定は、この版では読めません（シーンのとおりに出しています）。')] : []),
      ...(compare.bad ? [warn(`読めない指定の部品：${compare.bad}か所（シーンのとおりに出しています）`)] : [])];
  }
  // What is seen outside the model.
  function lookRows() {
    if (!host.looks) return [];
    return [el('h2', {}, '背景'), el('div', { className: 'sr-row', role: 'group', 'aria-label': '背景' }, ...host.looks.map(([k, label]) => el('button', { type: 'button', 'data-k': `look-${k}`, 'aria-pressed': String(host.look() === k), on: { click: () => { host.setLook(k); refresh(); } } }, label)))];
  }
  // Walking from where a scene looks: from its eye, at its height, the same way and as wide.
  const canStand = () => (!walking && posed && sceneNow >= 0 && cam === wide ? host.footing(cam.position) : null);
  function walkRow() {
    if (canStand() === null) return [];
    return [el('div', { className: 'sr-row' }, el('button', { type: 'button', 'data-k': 'walk-here', title: 'いま見えている位置・向き・高さのまま、歩き始めます', on: { click: walkHere } }, 'この視点から歩く'))];
  }
  function walkHere() {
    const floor = canStand();
    if (floor === null) { host.message('この視点の下に、立てる床が見つかりません。'); refresh(); return; }
    const d = cam.getWorldDirection(new THREE.Vector3());
    // straight up or down the direction says no turn: the orbit does
    host.walkFrom({ x: cam.position.x, y: floor, z: cam.position.z, eye: cam.position.y - floor, yaw: Math.hypot(d.x, d.z) > 1e-3 ? Math.atan2(-d.x, -d.z) : orbit.yaw, pitch: Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)), fov: orbit.fov, aspect: orbit.aspect });
    walking = true; refresh();
  }
  // How fine the room is drawn for someone who walks.
  function qualityRows() {
    if (!quality) return [];
    const what = { light: '光だけの、軽い描き方です。', standard: 'つやと、家具の影、壁ぎわの陰を足します。', high: '「標準」に加え、丸いものを滑らかにし、照明のまわりをほのかに光らせ、ガラスに部屋を映します。映り込みは、動いている間はぼけ、止まると鮮明になります。' };
    return [el('h2', {}, '画質（中を歩く時）'),
      el('div', { className: 'sr-row', role: 'group', 'aria-label': '画質' }, ...MODES.map(([m, label]) => el('button', { type: 'button', 'data-k': `quality-${m}`, 'aria-pressed': String(quality.mode === m), title: what[m], on: { click: () => { quality.choose(m); refresh(); } } }, label))),
      el('div', { className: 'sr-num' }, `${what[quality.mode]}${quality.mode !== 'light' && !inHand() ? '外から見る時・断面・VRでは「軽量」で描きます。' : ''}`)];
  }
  // Every colour as the file has it: to hold against a maker's sample, not to look at a room.
  function colourRows() {
    if (!uses('colours')) return [];
    return [el('div', { className: 'sr-row', style: 'margin-top:6px' }, el('button', { type: 'button', 'data-k': 'colours', 'aria-pressed': String(view.colours), title: '光と陰を外し、ファイルに入っている色をそのまま出します', on: { click: () => { tint(!view.colours); refresh(); } } }, '色の確認')),
      ...(view.colours ? [el('div', { className: 'sr-num' }, '光・陰・映り込み・発光を外し、ファイルの色をそのまま出しています。もう一度押すと戻ります。')] : [])];
  }
  // Shutters: up, down or away, without moving the eye.
  const shuttersNow = () => { const order = host.floors().map((f) => f.label); return shutters.all().sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || String(a.id ?? '').localeCompare(String(b.id ?? ''), 'ja', { numeric: true })); };
  function shutterRows() {
    const list = shuttersNow(); if (!list.length && !shutters.bad) return [];
    const now = shutters.now(); const down = shutters.canShut(); const without = down ? shutters.without() : 0;
    const button = (label, state, more = {}) => el('button', { type: 'button', 'data-k': `shutter-${state}`, 'aria-pressed': String(now === state), ...more, on: { click: () => { shutters.set(state); extent = null; host.regrid(); quality?.regroup(); refresh(); } } }, label);
    const name = (s) => `${s.level}　${s.id ?? '番号なし（まとめて）'}`;
    const kept = list.filter((s) => shutters.get(s.key)).flatMap((s) => [...s.frame, ...s.curtain].filter((d) => seen(d) && !shown(s.part, d)).map((d) => s.part.tags.unit(d))); // told to be there, but its category is off
    return [el('h2', {}, 'シャッター'),
      ...(list.length > 1 ? [el('div', { className: 'sr-row' }, el('span', { className: 'sr-num' }, '対象'), el('select', { 'aria-label': '切り替えるシャッター', 'data-k': 'shutter', on: { change: (e) => { shutters.target = e.target.value || null; if (walking) e.target.blur(); refresh(); } } },
        el('option', { value: '', selected: !shutters.target }, `すべて（${list.length}）`), ...list.map((s) => el('option', { value: s.key, selected: s.key === shutters.target }, name(s)))))] : []),
      ...(list.length ? [el('div', { className: 'sr-row', role: 'group', 'aria-label': 'シャッターの表示', style: 'margin-top:4px' }, button('開放', 'open'), button('閉鎖', 'closed', down ? {} : { disabled: true, title: '幕の形が、このファイルに入っていません' }), button('非表示', 'hidden'), button('シーンに戻す', null))] : []),
      ...(without && now === 'closed' ? [el('div', { className: 'sr-num' }, `幕の形が入っていない ${without}か所は、閉じられません。`)] : []),
      ...(!down && list.length ? [el('div', { className: 'sr-num' }, '幕の形が入っていないので、閉鎖は選べません。')] : []),
      ...(shutters.bad ? [el('p', { className: 'sr-warn' }, `読めない指定のシャッター：${shutters.bad}か所（シーンのとおりに出しています）`)] : []),
      ...(kept.length ? whyHidden([...new Set(kept)], 'シャッターは') : [])];
  }
  function details() {
    if (!selected) return [el('div', { className: 'sr-num' }, 'モデルを押すと、部材の情報が出ます。')];
    const row = (k, v) => [el('dt', {}, k), el('dd', {}, String(v))];
    if (selected.space) {
      const s = selected.space;
      return [el('dl', {}, ...row('空間', s.name), ...row('ID', s.id), ...row('階', s.level), ...row('面積', `${s.area_m2.toFixed(2)} ㎡`),
        ...row('高さ', `${mm(s.z_mm[0])}〜${mm(s.z_mm[1])}`), ...Object.entries(s.attrs || {}).flatMap(([k, v]) => row(k, v)))];
    }
    const m = selected.part.info.members[selected.index];
    if (plain()) return plainDetails(m, row);
    const [a, b] = m.bbox_mm;
    const A = { spec: '仕様', finish: '仕上' };
    const { chain: rows, tags: chain = rows, facets } = selected.part.tags.unit(m); const inner = chain[chain.length - 1];
    const tag = !selected.part.tags.tagged ? row('部位', m.category) : [...row('タグ', path(chain.map((t) => t.name))), ...(inner.path.length ? row('フォルダ', path(inner.path)) : []), ...selected.part.tags.axes.flatMap((a) => row(a.name, facets[a.name] ?? NONE))];
    return [el('dl', {}, ...row('ID', m.id), ...(m.name ? row('名前', m.name) : []), ...tag, ...row('階', m.level),
      ...Object.entries(m.attrs || {}).flatMap(([k, v]) => row(A[k] || k, v)),
      ...row('外形mm', `${[0, 1, 2].map((i) => mm(b[i] - a[i])).join(' × ')}（X×Y×Z）`),
      ...row('位置mm', `X ${mm(a[0])}　Y ${mm(a[1])}　Z ${mm(a[2])}`), ...(m.open ? row('切り口', '形が閉じていないので、断面でふさげない所があります') : []), ...(changeOf(m) ? row('変更', changeOf(m).join('・')) : []))];
  }

  // ---- a plain glb: names instead of IDs, the nesting, and what was guessed
  function plainDetails(m, row) {
    const last = m.trail.length - 1; const group = selected.group === undefined ? -1 : m.trail.findIndex((t) => t.node === selected.group);
    const inside = group < 0 ? [m] : selected.part.info.members.filter((x, i) => inSelection(selected.part, i));
    const [a, b] = [0, 1].map((k) => [0, 1, 2].map((i) => inside.reduce((v, x) => (k ? Math.max : Math.min)(v, x.bbox_mm[k][i]), k ? -Infinity : Infinity)));
    return [
      ...(last > 0 ? [el('div', { className: 'sr-row', 'aria-label': '入れ子（外側から）' }, ...m.trail.flatMap((t, i) => [...(i ? ['›'] : []),
        el('button', { type: 'button', 'aria-pressed': String(i === (group < 0 ? last : group)), on: { click: () => select({ part: selected.part, index: selected.index, ...(i < last ? { group: t.node } : {}) }) } }, t.name)]))] : []),
      el('dl', {}, ...row('名前', group < 0 ? m.id : m.trail[group].name), ...(group < 0 ? [...row('部位', m.category), ...(m.level ? row('階', m.level) : []), ...Object.entries(m.attrs).flatMap(([k, v]) => row(k, v))] : row('中の部材', inside.length)),
        ...row('外形mm', `${[0, 1, 2].map((i) => mm(b[i] - a[i])).join(' × ')}（X×Y×Z）`), ...row('位置mm', `X ${mm(a[0])}　Y ${mm(a[1])}　Z ${mm(a[2])}`),
        ...(inside.some((x) => x.open) ? row('切り口', '形が閉じていないので、断面でふさげない所があります') : []))];
  }
  function plainFloors(s) {
    if (!s.divisible) return [];
    const box = el('input', { type: 'text', value: s.levels, placeholder: '1F=0, 2F=4000', 'aria-label': '階の高さ', 'data-k': 'levels' });
    const apply = (text) => { if (!host.standard.levels(text)) host.message('「1F=0, 2F=4000」の形で入れてください（単位はmm）。'); };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(box.value); });
    return [el('h2', {}, '階の分け方（床の高さ mm）'), el('div', { className: 'sr-num' }, s.levels ? '広い水平な面から推定しました。違うときは直してください。' : '階に分けていません。高さを入れると分けられます。'),
      box, el('div', { className: 'sr-row', style: 'margin-top:4px' }, el('button', { type: 'button', on: { click: () => apply(box.value) } }, 'この高さで分ける'),
        el('button', { type: 'button', on: { click: () => apply(null) } }, '推定に戻す'), el('button', { type: 'button', on: { click: () => apply('') } }, '分けない')),
      ...(s.spanning ? [el('div', { className: 'sr-num' }, `いくつかの階にまたがる部材：${s.spanning}（通る階のすべてに出ます）`)] : [])];
  }
  function plainGroups(s) {
    return [el('div', { className: 'sr-row' }, el('span', { className: 'sr-num' }, '分け方'),
      el('select', { 'aria-label': '部位の分け方', 'data-k': 'group', on: { change: (e) => { tags.regroup(); host.standard.group(e.target.value); } } }, ...s.ways.map((w) => el('option', { value: w.key, selected: w.key === s.grouping }, w.label))))];
  }
  const plainFile = (s) => [el('h2', {}, '開いたファイル'),
    el('dl', {}, el('dt', {}, '名前'), el('dd', {}, s.file), el('dt', {}, '作ったソフト'), el('dd', {}, s.generator || '記録なし'), el('dt', {}, '全体の大きさ'), el('dd', {}, `${s.size_m.map((v) => v.toFixed(2)).join(' × ')} m（X×Y×Z）`)),
    el('div', { className: 'sr-num' }, `部位と階は、グループの名前と高さからの推定です。タグと属性は、この形式のファイルには入っていません。${s.lines ? '線だけの図形は出していません。' : ''}${s.noOutline ? '三角形が多いので、輪郭線を省きました。' : ''}`)];

  function refresh() {
    if (!on) return;
    rebuild();
    if (!panel) {
      document.head.append(el('style', { textContent: CSS })); panel = el('div', { id: 'sr', role: 'region', 'aria-label': '形状確認' }); document.body.append(panel);
      if (window.ResizeObserver) new ResizeObserver(under).observe(panel);
      window.addEventListener('resize', under);
    }
    if (folded === null) folded = !!window.matchMedia?.('(max-width: 640px), (max-height: 500px) and (pointer: coarse)').matches; // a phone, upright or on its side
    panel.classList.toggle('sr-folded', folded);
    const keep = panel.scrollTop;
    const focus = document.activeElement && panel.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    panel.hidden = false;
    document.body.classList.add('sr-on');
    const info = parts[0].info; const closed = closedFloors();
    drawScenes(host.sceneBar, scenes(), sceneNow, goScene);
    const members = parts.flatMap((p) => p.info.members.filter((m) => !m.reference && seen(m)));
    const b = bounds();
    const range = [[b.min.x, b.max.x], [-b.max.z, -b.min.z], [b.min.y, b.max.y]].map((r) => r.map((v) => Math.round(v * 1000)));
    const changed = info.previous_version ? parts.flatMap((p) => [...p.info.members.filter((m) => changeOf(m)).map((m) => changeOf(m)[0]), ...p.info.removed.map(() => '削除')]) : [];
    const views = [['全体', [1, 0.75, 1]], ['上', [0, 1, 0]], ['南', [0, 0, 1]], ['北', [0, 0, -1]], ['東', [1, 0, 0]], ['西', [-1, 0, 0]]];
    // How to move: with a mouse or with fingers (body.gw-touch shows the one, app.js), looking from outside or walking.
    const help = walking
      ? [['ドラッグ: 見回す ／ W A S D・矢印: 移動（Shift: 速く）／ 床を右クリック: そこへ移動 ／ クリック: 部材を選ぶ'], ['1本指: 見回す ／ ダブルタップ: そこへ移動 ／ 左下のボタン: 歩く ／ タップ: 部材を選ぶ']]
      : [['ドラッグ: 回す ／ ホイール: 寄る ／ 右ドラッグかShift+ドラッグ: 平行移動 ／ クリック: 部材を選ぶ'], ['1本指: 回す ／ 2本指: 寄る・動かす ／ タップ: 部材を選ぶ']];
    panel.replaceChildren(
      el('div', { className: 'sr-head' }, el('span', { className: 'sr-title' }, '形状確認'),
        el('button', { type: 'button', 'data-k': 'walk', 'aria-pressed': String(walking), on: { click: () => { walking = !walking; if (walking) host.usualEye(); refresh(); } } }, '中を歩く'),
        el('button', { type: 'button', 'data-k': 'fold', 'aria-controls': 'sr', 'aria-expanded': String(!folded), title: folded ? 'パネルを開きます' : 'パネルをたたみ、この行だけ残します',
          on: { click: () => { folded = !folded; refresh(); place(); } } }, folded ? '開く' : 'たたむ')),
      el('p', { className: 'sr-help', 'data-help': walking ? 'walk' : 'orbit' }, el('span', { className: 'gw-m' }, help[0][0]), el('span', { className: 'gw-t' }, help[1][0])),
      el('p', { className: 'sr-note' }, '確認用の表示です。設計原本ではありません。'),
      ...(closed.length ? [el('p', { className: 'sr-warn', 'data-closed': closed.join(' ') }, `シーン「${scenes()[sceneNow].name}」に出る${closed.join('・')}は、まだ開いていません。ファイルを開いてから、シーンをもう一度押すと出ます。`)] : []),
      ...insteadRows(),
      ...walkRow(), ...compareRows(),
      el('h2', {}, '選んだもの'), ...hiddenNote(), ...details(),
      el('h2', {}, '見る向き'),
      el('div', { className: 'sr-row' }, ...views.map(([t, d]) => el('button', { type: 'button', on: { click: () => { walking = false; fit(d); refresh(); } } }, t))),
      el('div', { className: 'sr-row', role: 'group', 'aria-label': '見え方', style: 'margin-top:6px' }, ...[['遠近法', false], ['平行投影', true]].map(([t, flat]) => // walking is always in perspective
        el('button', { type: 'button', 'data-k': `p${Number(flat)}`, 'aria-pressed': String(flat === (orbit.flat && !walking)), disabled: walking, title: walking ? '「中を歩く」の間は遠近法です' : '', on: { click: () => { project(flat); refresh(); } } }, t))),
      check('輪郭線', edged(), (v) => { view.edges = v; }),
      ...lookRows(),
      ...qualityRows(), ...colourRows(), ...doorRows(), ...shutterRows(),
      ...floorRows(),
      ...(plain() ? plainFloors(info.standard) : []),
      el('h2', {}, `${word()}（${members.length}部材）`),
      ...(plain() ? plainGroups(info.standard) : []),
      ...categoryRows(), ...filterRows(),
      el('h2', {}, '断面（mm）'),
      ...['X', 'Y', 'Z'].map((ax, i) => {
        const cut = view.section[i] !== null;
        const val = el('span', { className: 'sr-num' }, cut ? mm(view.section[i]) : 'なし');
        return el('div', { className: 'sr-row' },
          el('button', { type: 'button', 'aria-pressed': String(cut), on: { click: () => { view.section[i] = cut ? null : Math.round((range[i][0] + range[i][1]) / 2); refresh(); } } }, ax),
          el('input', { type: 'range', min: range[i][0] - 10, max: range[i][1] + 10, step: 10, value: cut ? view.section[i] : range[i][1], disabled: !cut, 'aria-label': `${ax}の断面`, 'data-k': `s${i}`,
            on: { input: (e) => { view.section[i] = Number(e.target.value); val.textContent = mm(view.section[i]); applySection(true); } } }),
          val, el('button', { type: 'button', disabled: !cut, 'aria-label': `${ax}の残す側を入れ替える`, on: { click: () => { view.flip[i] = !view.flip[i]; refresh(); } } }, '⇄'));
      }),
      cutNote = el('p', { className: 'sr-warn', hidden: true }),
      ...(parts.some((p) => p.info.spaces.length) ? [el('h2', {}, '空間'), check('空間を重ねる', view.spaces, (v) => { view.spaces = v; if (!v && selected && selected.space) selected = null; }),
        ...(view.spaces ? [el('ul', {}, ...parts.flatMap((p) => p.info.spaces).map((s) => el('li', {}, el('button', { type: 'button', 'aria-pressed': String(!!selected && selected.space === s), on: { click: () => select({ space: s }) } }, `${s.id}　${s.name}`))))] : [])] : []),
      ...(info.previous_version ? [el('h2', {}, `前の版との違い（この表示で${changed.length}件）`), check('色分けする', view.changes, (v) => { view.changes = v; }),
        ...[...new Set(changed)].map((k) => el('div', { className: 'sr-row' }, el('span', { className: 'sr-key', style: `background:#${changeColor(k).toString(16).padStart(6, '0')}` }), `${k} ${changed.filter((c) => c === k).length}`))] : []),
      el('h2', {}, plain() ? '名前で探す' : 'IDで探す'),
      el('input', { type: 'text', placeholder: plain() ? '例：柱' : '例：C-111', 'aria-label': plain() ? '部材の名前' : '部材のID', 'data-k': 'id', on: { keydown: (e) => { if (e.key !== 'Enter') return; const f = find(e.target.value); if (f) select(f); else host.message(`この表示の中に、その${plain() ? '名前' : 'ID'}はありません。`); } } }),
      ...(plain() ? plainFile(info.standard) : [el('h2', {}, 'この版'),
      el('dl', {}, el('dt', {}, '版'), el('dd', {}, info.version), ...(/^[0-9a-f]{64}$/i.test(info.source_sha256) ? [el('dt', {}, '元のSKP'), el('dd', {}, `${info.source_sha256.slice(0, 12)}…（SHA-256）`)] : []), // left out by the converter: nothing to say
        ...(info.previous_version ? [el('dt', {}, '前の版'), el('dd', {}, info.previous_version)] : []))]),
      ...(host.selfCheck ? [el('button', { type: 'button', on: { click: host.selfCheck } }, '自己点検（結果を保存）')] : []),
    );
    paintCut();
    panel.scrollTop = keep; under();
    if (focus) [...panel.querySelectorAll('[data-k]')].find((e) => e.dataset.k === focus)?.focus(); // a key may hold any name
  }

  place();
  return {
    material, attach, detach, camera, orbiting, addPart,
    drawn,
    // Two quick taps meant "go there": what they picked, the first at the time t, is let go again.
    untap(t) { const first = on && taps.find((k) => k.t >= t); taps = []; if (first) select(first.was); },
    // Something to stand on? The top of a leaf of an automatic door or of a curtain is not.
    ground: (o) => drawn(o) && !(uses('doors') && isLeaf(o)) && !(uses('shutters') && isCurtain(o)),
    // Once per frame, before it is drawn. eye: of whoever walks, in the world.
    step(dt, eye) {
      if (!on) return;
      const h = inHand(); if (doors.due(h) || quality?.due(h && !host.toXr() && !view.colours, host.toXr() || host.xrActive())) refresh(); // VR began or ended, or the device is too slow
      const moved = doors.step(dt, eye); if (moved) quality?.touch();
      if (moved) for (const m of extra.children) { const o = m.userData.of; if (o && doors.has(o.userData)) { o.updateWorldMatrix(true, false); o.matrixWorld.decompose(m.position, m.quaternion, m.scale); } } // the marked member moves along
    },
    // Right before and right after the picture is drawn.
    before(cam) { if (on) quality?.before(cam); },
    after(cam) { if (on) quality?.after(cam); },
    get active() { return on; },
    get walking() { return walking; },
    get together() { return together; },
    single() { picked = null; together = null; refit = true; posed = false; }, // a floor button: that floor alone
    preset(labels) { picked = null; together = labels.length > 1 ? new Set(labels) : null; refit = true; }, // these together, at the next load
    anew() { fresh = true; if (view.colours) { tint(false); refresh(); } doors.mode = 'auto'; shutters.forget(); compare.release(); tags.forget(); view.section = [null, null, null]; view.flip = [false, false, false]; at = 0; sceneNow = -1; listed = []; instead = null; posed = false; orbit.flat = false; this.leave(); }, // other files are opened
    leave() { drawScenes(host.sceneBar, [], -1, goScene); },
    limits: HEAVY,
    resize() { place(); quality?.resize(); },
    // for tests and the self check
    api: {
      state: () => ({ on, walking, levels: plain() ? shownFloors() : parts.map((p) => p.info.level), members: parts.flatMap((p) => p.info.members.map((m) => m.id)), hidden: [...new Set(parts.flatMap((p) => p.info.members.filter((m) => !shown(p, m)).map((m) => m.category)))], section: view.section.slice(),
        visible: parts.flatMap((p) => { const s = new Set(); for (const o of meshesOf(p)) if (o.visible) for (const r of o.userData.ranges) s.add(p.info.members[r[0]].id); return [...s]; }),
        selected: selected && (selected.space ? selected.space.id : selected.part.info.members[selected.index].id), overlays: extra.children.length }),
      members: () => parts.flatMap((p) => p.info.members),
      shutters: () => shuttersNow().map((s) => ({ level: s.level, id: s.id, state: shutters.get(s.key), frame: s.frame.length, curtain: s.curtain.length })),
      quality: (m) => { if (m) { quality.choose(m); refresh(); } return quality && quality.state(); }, slow: quality?.slow,
      doors: () => ({ mode: doors.mode, still: doors.still, doors: doors.state() }),
      compare: () => ({ items: compare.items(at).map((i) => ({ id: i.id, name: i.name, now: i.now, options: i.options.map((o) => ({ id: o.id, name: o.name, off: o.off, aid: o.aid })) })), bad: compare.bad, unknown: compare.unknown, moved: compare.moved(at) }),
      nodes: () => parts.flatMap((p) => { const s = []; p.root.traverse((o) => { if (o.isMesh && o.visible && o.userData.ranges) s.push({ ids: [...new Set(o.userData.ranges.map(([i]) => p.info.members[i].id))], color: o.material.color.getHexString(), triangles: o.geometry.index.count / 3 }); }); return s; }),
      scene: goScene, scenes, view: () => { cam.updateMatrixWorld(); return { scene: sceneNow, at, flat: orbit.flat, matrix: cam.matrixWorld.toArray(), projection: cam.projectionMatrix.toArray(), eye: cam.position.toArray() }; },
      // the cut faces, in mm: area by member, and the members that do not close
      caps: () => cuts.map((k) => k && { at: k.at, open: [...new Set(k.open.map((o) => o.owner.info.members[o.member].id))], lines: k.lines.length / 2,
        faces: k.faces.map((f) => ({ id: f.owner.info.members[f.member].id, see: f.see, area: (f.area - f.holes.reduce((s, h) => s + Math.abs(h.reduce((t, a, i) => { const b = h[(i + 1) % h.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2, 0)) * 1e6, box: f.box.map((x) => x * 1000), holes: f.holes.length,
          covered: f.triangles.reduce((s, t) => { const p = [f.outer, ...f.holes].flat(); const [a, b, c] = t.map((i) => p[i]); return s + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2; }, 0) * 1e6 })) }),
      section(axis, at) { view.section[axis] = at; applySection(); }, // what the slider does
      floors: (labels) => showFloors(labels && new Set(labels)), heavy: (labels) => heavy(weigh(new Set(labels))), limits: HEAVY,
      // drawn boxes in the model's mm: the picked member, the spaces
      boxes: () => extra.children.filter((o) => o.isMesh).map((o) => { const b = drawnBox(o); return { space: o.userData.space && o.userData.space.id, min: [b.min.x, -b.max.z, b.min.y].map((v) => v * 1000), max: [b.max.x, -b.min.z, b.max.y].map((v) => v * 1000) }; }),
      set(o) { for (const [k, v] of Object.entries(o)) if (k === 'hidden') { tags.regroup(); for (const c of v) for (const key of [c, markKey(c)]) tags.turn({ key, name: c, path: [] }, false); } else if (k === 'walking') walking = v; else if (k === 'colours') tint(v); else view[k] = v; refresh(); },
      ray(from, to) { toWorld(from, ray.ray.origin); ray.ray.direction.copy(toWorld(to)).sub(ray.ray.origin).normalize(); ray.near = 0; ray.far = Infinity; const h = pickRay(); if (h) select(h); return h && { id: h.part.info.members[h.index].id, point_mm: [h.point.x * 1000, -h.point.z * 1000, h.point.y * 1000] }; },
      find: (t) => { const f = find(t); if (f) select(f); return !!f; }, pickAt, select, fit, orbit, place, camera, project,
    },
  };
}
