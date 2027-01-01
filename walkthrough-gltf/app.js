// ArchView360 — baked glTF walkthrough (standalone page: walkthrough-gltf.html)
//
// Purpose: walk through a light-baked .glb (SketchUp → Blender Cycles bake →
// glTF) on desktop and on Quest 3 (WebXR), as the "baked" alternative to the
// 3DGS walkthrough. The model is read from local files only (file picker or
// drag & drop) and is never uploaded anywhere.
//
// Floors: several .glb files can be opened at once (one per floor, e.g.
// office_1F.glb / office_2F.glb). The floor is taken from the file name
// ("1F", "B1F"…). Only the shown floor is parsed and kept in memory; switching
// frees the previous one first, which matters on Quest 3. Floor buttons are in
// the top bar, and in VR on a small panel on the left controller.
//
// Rendering: lighting is already baked into the textures, so every material is
// shown unlit (MeshBasicMaterial). No lights and no shadows are used, which is
// the cheapest path on Quest 3.
//
// Supported compression: KHR_texture_basisu (KTX2, UASTC / ETC1S) through
// KTX2Loader, and EXT_meshopt_compression through the meshopt decoder. Draco
// is not bundled.
//
// Shape review: a glb marked by skp-html-converter (scene.extras.shc) has no
// baked light and opens in the shape review mode (shape-review.js). So does a
// plain glb written by SketchUp itself (shape-standard.js reads it). Every other
// glb is handled as baked, as before. The list 開き方 in the top bar overrides
// this.
//
// This page does not touch the panorama viewer (index.html / script.js) or
// project.json.

import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three-addons/loaders/GLTFLoader.js';
import { KTX2Loader } from '../vendor/three-addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from '../vendor/three-addons/libs/meshopt_decoder.module.js';
import { createShapeReview, seeThrough, shapeInfo } from './shape-review.js';
import { NotReadable, floorOf, isMarked, isSketchUp, parseLevels, peek, peekFile, placedTriangles, readStandard } from './shape-standard.js';
import { fovFor } from './shape-scenes.js';
import { uses } from './shape-features.js';
import { acceptHandoff } from './handoff.js';
import './zip3d.js'; // sets globalThis.AV360Zip3D (the panorama page loads the same file as a classic script)

const Zip3D = globalThis.AV360Zip3D;

const SPEC = Object.freeze({
  eyeHeight: 1.5,          // eye above the floor, desktop and VR (m); on the desktop a walk that starts from a scene keeps the scene's own
  fov: 70,                 // vertical, on the desktop (deg); the same goes for this
  footing: [0.5, 3.0],     // a scene can be walked from when there is a floor this far under its eye (m)
  moveSpeed: 1.4,          // walking speed (m/s)
  fastFactor: 3,           // Shift on desktop
  vrFastFactor: 2.5,       // trigger held on the left controller
  snapTurnDeg: 30,
  maxStep: 0.30,           // floor following: biggest step up or down (m). Stair risers are at most 0.23 m.
  moveSubstep: 0.1,        // the floor is checked at least every 0.1 m of travel
  floorEase: 0.08,         // s: how quickly the view follows a step (stairs)
  eyeSettle: 3.0,          // s: in VR the eye drifts back to eyeHeight over about this time
  floorNormalY: 0.7,       // a surface counts as horizontal when |normal.y| is above this
  minHeadroom: 2.0,        // auto start: free height above the floor (m)
  maxHeadroom: 6.0,        // auto start: ceiling must be this close (skips roofs and open atria)
  xrFramebufferScale: 1.0,
});
const CALIB_FRAMES = 10;   // VR: frames that set the eye height exactly (session start, floor change, reset)

const $ = (id) => document.getElementById(id);
const canvas = $('gw-canvas');
const ui = {
  input: $('gw-input'), mode: $('gw-mode'), floors: $('gw-floors'), reset: $('gw-reset'), saveStart: $('gw-save-start'), vr: $('gw-vr'),
  drop: $('gw-drop'), stats: $('gw-stats'), msg: $('gw-msg'), home: $('gw-home'), saveZip: $('gw-save-zip'), title: $('gw-title'),
};
if (window.SHC_PACKAGE && ui.home) ui.home.hidden = true; // the offline package has no top page

// Debug surface for tests (read-only snapshot values).
const debug = {
  ready: false, loaded: false, loading: false, error: null, fileName: null, triangles: 0, meshes: 0,
  materials: 0, textures: 0, ktx2Textures: 0, unlitConverted: 0, start: null, xrSupported: null,
  usedExtensions: [], floors: [], currentFloor: null, floorStatus: null, floorIndex: null,
  kind: null,
  openStart: null, // how the search for an open start ended: { end: 'open' | 'none' | 'time' | 'triangles', ms }
  openMs: null,    // tests only: a shorter time for that search than OPEN.ms
};
window.__gw = debug;

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFramebufferScaleFactor(SPEC.xrFramebufferScale);
renderer.xr.setFoveation(1);

const scene = new THREE.Scene();
// What is seen outside the model. Only a picture behind everything: no part of the model, so it is
// never measured, cut, picked or stood on, and it gives no light. For the shape review; the baked
// walkthrough keeps the dark one.
const LOOKS = [['dark', '標準（暗い）'], ['day', '明るい昼空'], ['gray', '薄いグレー'], ['white', '白']];
const LOOK_KEY = 'gw-background';      // what was chosen on this device
const FLAT = { dark: 0x202020, day: 0xcfe2f2, gray: 0xd9dbde, white: 0xffffff };
const look = { said: null, wish: null, now: '', made: new Map() };
try { const k = localStorage.getItem(LOOK_KEY); if (Object.hasOwn(FLAT, k ?? '')) look.said = k; } catch { /* private mode */ }
function skyPicture() { // blue above, white at the horizon, pale ground below
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 512; const x = cv.getContext('2d');
  if (!x) return new THREE.Color(FLAT.day);
  const g = x.createLinearGradient(0, 0, 0, cv.height);
  for (const [at, c] of [[0, '#4f8fd0'], [0.3, '#8fbfe8'], [0.495, '#e6f0f8'], [0.505, '#cdd0cb'], [1, '#b3b5af']]) g.addColorStop(at, c);
  x.fillStyle = g; x.fillRect(0, 0, cv.width, cv.height);
  const t = new THREE.CanvasTexture(cv); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const lookKey = () => (uses('background') && review.active ? look.said || look.wish || 'dark' : 'dark');
function backdrop(cam) { // a parallel view has no horizon: one colour
  const key = lookKey(); const kind = key === 'day' && !cam.isOrthographicCamera ? 'sky' : key;
  if (kind === look.now) return;
  look.now = kind;
  if (!look.made.has(kind)) look.made.set(kind, kind === 'sky' ? skyPicture() : new THREE.Color(FLAT[key]));
  scene.background = look.made.get(kind);
  document.body.classList.toggle('gw-bright', key !== 'dark');
}
scene.background = new THREE.Color(FLAT.dark);

// rig  = the point on the floor under the eye + the turn (yaw).
// lift = VR only: raises or lowers the tracked space so the eye is eyeHeight
//        above the floor whatever the wearer's own height (0 on desktop).
// camera = the eye: eyeHeight + pitch on desktop, the headset pose in VR.
const rig = new THREE.Group();
scene.add(rig);
const lift = new THREE.Group();
rig.add(lift);
const camera = new THREE.PerspectiveCamera(SPEC.fov, window.innerWidth / window.innerHeight, 0.05, 500);
camera.position.set(0, SPEC.eyeHeight, 0);
lift.add(camera);

// Aim marker for VR teleport.
const marker = new THREE.Mesh(
  new THREE.RingGeometry(0.18, 0.24, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.85, depthTest: false }),
);
marker.visible = false;
marker.renderOrder = 999;
scene.add(marker);

// ---------------------------------------------------------------- loaders
// A glb is read from memory, so it never needs the network: any uri inside it
// other than data: / blob: (e.g. an image at https://...) is not fetched. Only
// the KTX2 transcoder, which ships with this page, may be loaded by URL.
const TRANSCODER = new URL('../vendor/three-addons/libs/basis/', import.meta.url).href;
const blockedUris = [];
const loadManager = new THREE.LoadingManager();
loadManager.setURLModifier((url) => {
  if (/^(data|blob):/i.test(url) || url.startsWith(TRANSCODER)) return url;
  blockedUris.push(url);
  return 'data:,'; // an empty resource: that part fails to load, nothing is requested
});
const ktx2 = new KTX2Loader(loadManager).setTranscoderPath(TRANSCODER);
ktx2.detectSupport(renderer);
const gltfLoader = new GLTFLoader(loadManager);
gltfLoader.setKTX2Loader(ktx2);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

let model = null;          // THREE.Group of the loaded glb
let floorMeshes = [];      // opaque meshes: floors for raycasts and the floor index
let floorIndex = null;     // grid of horizontal triangles (see buildFloorIndex)
let modelKey = null;       // localStorage key for the saved start position
let startPose = null;      // { x, y, z, yaw }: the eye's x/z, the floor's y, the view's yaw
const state = { floorY: 0, floorStatus: null, simXr: false, toXr: false, eye: SPEC.eyeHeight, lens: null }; // toXr: VR was asked for and has not begun yet
// eye, lens: on the desktop, the eye above the floor and { fov, aspect } of the scene that the walk started from (lens null: SPEC.fov)

function showMessage(text, isError = false, ms = 4000) {
  ui.msg.textContent = text;
  ui.msg.className = isError ? 'gw-error' : '';
  ui.msg.style.display = 'block';
  clearTimeout(showMessage.t);
  if (ms) showMessage.t = setTimeout(() => { ui.msg.style.display = 'none'; }, ms);
}

function disposeModel() {
  if (!model) return;
  review.detach();
  scene.remove(model);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry?.dispose();
    for (const m of [].concat(o.material)) {
      for (const k of ['map', 'alphaMap', 'emissiveMap', 'aoMap', 'lightMap']) m[k]?.dispose?.();
      m.dispose();
    }
  });
  model = null;
  floorMeshes = [];
  floorIndex = null;
  // The cache holds the floor's materials and textures: drop it now, so they can
  // be freed while the next floor is parsed (and after a failed load).
  unlitCache.clear();
}

// Lighting is baked, so show each material unlit. The baked image may sit in
// baseColorTexture or emissiveTexture depending on how the bake was exported.
// Only for a glb that SketchUp wrote itself: it may call glass with a half clear
// picture "MASK", which cuts the picture into solid stripes and holes, or nothing.
let bySketchUp = false;
function clearLikeSketchUp(m) {
  const kind = seeThrough(m.map);
  if (kind === 'veil') { m.transparent = true; m.alphaTest = 0; m.depthWrite = false; }
  else if (kind === 'holes' && !m.alphaTest) m.alphaTest = 0.5;
}
const unlitCache = new Map();
debug.unlitCached = () => unlitCache.size;
function toUnlit(src) {
  if (src.isMeshBasicMaterial) return src;
  if (unlitCache.has(src)) return unlitCache.get(src);
  const map = src.map || src.emissiveMap || null;
  let color;
  if (src.map) color = src.color.clone();
  else if (src.emissiveMap) color = new THREE.Color(1, 1, 1);
  else if (src.emissive && (src.emissive.r + src.emissive.g + src.emissive.b) > 0
           && (src.color.r + src.color.g + src.color.b) < 1e-3) color = src.emissive.clone();
  else color = src.color.clone();
  const dst = new THREE.MeshBasicMaterial({
    name: src.name, map, color,
    transparent: src.transparent, opacity: src.opacity, alphaTest: src.alphaTest,
    side: src.side, depthWrite: src.depthWrite, vertexColors: src.vertexColors,
  });
  if (bySketchUp && map && !map.isCompressedTexture && !src.transparent) clearLikeSketchUp(dst);
  if (src.alphaMap) dst.alphaMap = src.alphaMap;
  // Only the textures move over; free the PBR material itself.
  src.dispose();
  unlitCache.set(src, dst);
  debug.unlitConverted++;
  return dst;
}

function prepareModel(root, shape = false, json = null) {
  unlitCache.clear(); bySketchUp = !shape && isSketchUp(json);
  const mats = new Set(); const texs = new Set();
  let tris = 0; let meshes = 0; let hidden = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    if (!shape && !review.drawn(o)) { o.visible = false; hidden++; } // a marked glb with scenes, opened as baked: as it was exported
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    const convert = shape ? review.material : toUnlit;
    o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
    let opaque = true;
    for (const m of [].concat(o.material)) {
      mats.add(m);
      if (m.map) texs.add(m.map);
      if (m.transparent && m.opacity < 0.99) opaque = false;
    }
    o.frustumCulled = true;
    if (opaque) floorMeshes.push(o);
  });
  let ktx = 0;
  for (const t of texs) if (t.isCompressedTexture) ktx++;
  Object.assign(debug, { triangles: Math.round(tris), meshes, hidden, materials: mats.size, textures: texs.size, ktx2Textures: ktx });
  indexFloors();
}
// Again when a scene of the shape review shows other things: nobody stands on what is not drawn.
function indexFloors() {
  const t0 = performance.now();
  floorIndex = buildFloorIndex(floorMeshes.filter(debug.kind === 'shape' ? review.ground : review.drawn));
  debug.floorIndex = floorIndex && { triangles: floorIndex.count, cell: floorIndex.cell, ms: Math.round(performance.now() - t0) };
}

// ---------------------------------------------------------------- floor index
// The floor under the eye is checked every frame while walking. A baked
// building has a few hundred thousand triangles in a few large meshes, so
// raycasting the meshes would cost tens of ms on Quest 3. Instead, the
// horizontal triangles (|normal.y| > floorNormalY, opaque meshes only) are put
// once into a 2D grid; a query then tests only the triangles of one cell.
function buildFloorIndex(meshes) {
  const a = new THREE.Vector3(); const b = new THREE.Vector3(); const c = new THREE.Vector3();
  const ab = new THREE.Vector3(); const ac = new THREE.Vector3(); const n = new THREE.Vector3();
  let tri = new Float32Array(9 * 1024); let up = new Uint8Array(1024); let count = 0;
  for (const mesh of meshes) {
    const g = mesh.geometry; const pos = g.attributes.position;
    if (!pos) continue;
    const idx = g.index; const nTri = Math.floor((idx ? idx.count : pos.count) / 3);
    const mw = mesh.matrixWorld; const mirror = mw.determinant() < 0 ? -1 : 1;
    for (let t = 0; t < nTri; t++) {
      const k = 3 * t;
      a.fromBufferAttribute(pos, idx ? idx.getX(k) : k).applyMatrix4(mw);
      b.fromBufferAttribute(pos, idx ? idx.getX(k + 1) : k + 1).applyMatrix4(mw);
      c.fromBufferAttribute(pos, idx ? idx.getX(k + 2) : k + 2).applyMatrix4(mw);
      n.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a));
      const len = n.length();
      if (len < 1e-12) continue;
      const ny = mirror * n.y / len;
      if (Math.abs(ny) <= SPEC.floorNormalY) continue;
      if (count === up.length) {
        const t2 = new Float32Array(tri.length * 2); t2.set(tri); tri = t2;
        const u2 = new Uint8Array(up.length * 2); u2.set(up); up = u2;
      }
      const o = count * 9;
      tri[o] = a.x; tri[o + 1] = a.y; tri[o + 2] = a.z;
      tri[o + 3] = b.x; tri[o + 4] = b.y; tri[o + 5] = b.z;
      tri[o + 6] = c.x; tri[o + 7] = c.y; tri[o + 8] = c.z;
      up[count] = ny > 0 ? 1 : 0;
      count++;
    }
  }
  if (!count) return null;
  let minX = Infinity; let maxX = -Infinity; let minZ = Infinity; let maxZ = -Infinity;
  for (let i = 0; i < count * 9; i += 3) {
    const x = tri[i]; const z = tri[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  let cell = Math.min(4, Math.max(0.5, Math.sqrt(Math.max((maxX - minX) * (maxZ - minZ), 1) / 65536)));
  let nx; let nz; let start; let items;
  for (;;) {
    nx = Math.floor((maxX - minX) / cell) + 1; nz = Math.floor((maxZ - minZ) / cell) + 1;
    start = new Uint32Array(nx * nz + 1);
    let total = 0;
    const span = (t, cb) => {
      const o = t * 9;
      const x0 = Math.min(tri[o], tri[o + 3], tri[o + 6]); const x1 = Math.max(tri[o], tri[o + 3], tri[o + 6]);
      const z0 = Math.min(tri[o + 2], tri[o + 5], tri[o + 8]); const z1 = Math.max(tri[o + 2], tri[o + 5], tri[o + 8]);
      const i0 = Math.floor((x0 - minX) / cell); const i1 = Math.floor((x1 - minX) / cell);
      const j0 = Math.floor((z0 - minZ) / cell); const j1 = Math.floor((z1 - minZ) / cell);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cb(j * nx + i);
    };
    for (let t = 0; t < count; t++) span(t, (k) => { start[k + 1]++; total++; });
    if (total > 16e6 && cell < 64) { cell *= 2; continue; }
    for (let k = 0; k < nx * nz; k++) start[k + 1] += start[k];
    items = new Uint32Array(total);
    const fill = start.slice(0, nx * nz);
    for (let t = 0; t < count; t++) span(t, (k) => { items[fill[k]++] = t; });
    break;
  }
  // y of triangle t at (x, z), or NaN when (x, z) is outside it.
  const yAt = (t, x, z) => {
    const o = t * 9;
    const ax = tri[o]; const az = tri[o + 2];
    const v0x = tri[o + 3] - ax; const v0z = tri[o + 5] - az;
    const v1x = tri[o + 6] - ax; const v1z = tri[o + 8] - az;
    const px = x - ax; const pz = z - az;
    const den = v0x * v1z - v1x * v0z;
    if (Math.abs(den) < 1e-12) return NaN;
    const u = (px * v1z - v1x * pz) / den; const v = (v0x * pz - px * v0z) / den;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) return NaN;
    return tri[o + 1] + u * (tri[o + 4] - tri[o + 1]) + v * (tri[o + 7] - tri[o + 1]);
  };
  const each = (x, z, cb) => {
    const i = Math.floor((x - minX) / cell); const j = Math.floor((z - minZ) / cell);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return;
    const k = j * nx + i;
    for (let e = start[k]; e < start[k + 1]; e++) {
      const t = items[e]; const y = yAt(t, x, z);
      if (y === y) cb(y, up[t] === 1);
    }
  };
  return {
    count, cell, bounds: { minX, maxX, minZ, maxZ },
    // Highest upward-facing surface at (x, z) with lo <= y <= hi, or null.
    highestUp(x, z, lo, hi) {
      let best = null;
      each(x, z, (y, isUp) => { if (isUp && y >= lo && y <= hi && (best === null || y > best)) best = y; });
      return best;
    },
    // Every horizontal surface at (x, z), lowest first: [y, facesUp].
    column(x, z) {
      const out = [];
      each(x, z, (y, isUp) => out.push([y, isUp]));
      return out.sort((p, q) => p[0] - q[0]);
    },
  };
}

// Pick a floor point to start on: sample a grid of columns over the model,
// keep indoor floor points (a ceiling between 2 m and 6 m above, which skips
// roofs and open atria), group them by height, take the most common floor
// level, then the point of that level closest to the level's centre. A start
// position the user saved, or #start=x,y,z[,yawDeg] in the URL, takes precedence.
// height: only floor points of that storey (m), when several are shown together.
// solids: the model is made of solids (shape review), so a point inside a column or a wall can be told
// and is left out. Without a ceiling the top of the column would pass for one.
function autoStart(root, height, solids = false) {
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  if (!floorIndex) return { x: center.x, y: box.min.y, z: center.z, yaw: 0, auto: 'bbox' };
  const { minX, maxX, minZ, maxZ } = floorIndex.bounds;
  const step = Math.max(0.25, Math.max(maxX - minX, maxZ - minZ) / 64);
  const cands = [];
  const within = (col, i) => { // more solids entered than left below this height, and the next surface is the top of one
    const y = col[i][0]; let depth = 0;
    for (let j = 0; j < col.length; j++) {
      const h = col[j]; if (h[0] > y + 0.05) return depth > 0 && h[1];
      let twice = false; for (let k = j - 1; k >= 0 && h[0] - col[k][0] < 1e-4; k--) if (col[k][1] === h[1]) twice = true; // on an edge
      if (!twice) depth += h[1] ? -1 : 1;
    }
    return false;
  };
  for (let x = minX + step / 2; x < maxX; x += step) {
    for (let z = minZ + step / 2; z < maxZ; z += step) {
      const col = floorIndex.column(x, z);
      for (let i = 0; i < col.length; i++) {
        const [y, isUp] = col[i];
        if (!isUp) continue;
        let room = Infinity;
        for (let j = i + 1; j < col.length; j++) if (col[j][0] > y + 0.05) { room = col[j][0] - y; break; }
        if (room >= SPEC.minHeadroom) cands.push({ x, y, z, indoor: room <= SPEC.maxHeadroom, within: solids && within(col, i) });
      }
    }
  }
  const free = cands.filter((c) => !c.within);
  if (free.length) cands.splice(0, cands.length, ...free);
  if (height !== undefined) {
    const near = cands.filter((c) => Math.abs(c.y - height) < 0.35);
    if (!near.length) return { x: center.x, y: height, z: center.z, yaw: 0, auto: 'level' };
    cands.splice(0, cands.length, ...near);
  }
  const indoor = cands.filter((c) => c.indoor);
  const pool = indoor.length ? indoor : cands;
  if (!pool.length) return { x: center.x, y: box.min.y, z: center.z, yaw: 0, auto: 'bbox' };
  const bucket = (v) => Math.round(v / 0.25);
  const counts = new Map();
  for (const p of pool) counts.set(bucket(p.y), (counts.get(bucket(p.y)) || 0) + 1);
  let best = null; let bestN = -1;
  for (const [k, n] of counts) if (n > bestN) { best = k; bestN = n; }
  const level = pool.filter((p) => bucket(p.y) === best);
  const cx = level.reduce((s, p) => s + p.x, 0) / level.length;
  const cz = level.reduce((s, p) => s + p.z, 0) / level.length;
  level.sort((p, q) => (p.x - cx) ** 2 + (p.z - cz) ** 2 - ((q.x - cx) ** 2 + (q.z - cz) ** 2));
  const p = level[0];
  let open = null;
  try { open = openStart(level, cx, cz); } catch { open = null; } // anything odd: the start as it always was
  if (open) return { x: open.x, y: open.y, z: open.z, yaw: open.yaw, auto: 'floor', pick: 'open', clear: open.clear, ahead: open.ahead };
  return { x: p.x, y: p.y, z: p.z, yaw: 0, auto: 'floor', pick: 'centre' };
}

// The start above, made better when it needs to be: not right in front of a wall or a door, but where
// there is room around the eye, looking the way that is open longest, so that the floor is seen
// ahead. What stands at eye level (walls, doors, shelves, a table) is put in a 2D grid over the
// floor level, and every candidate gets its distance to the nearest of it. The start as it was is
// kept where it has room (1 m around the eye), and so is looking north where the floor is seen
// that way (2.5 m). Null when nothing is to be changed, or when it cannot be told well (too many
// triangles, nothing open, too little room): then the start is exactly as before.
// The search keeps to the grid over the floors (floorIndex.bounds): what reaches beyond it (a far
// slanted face) is cut to it, so its work is never more than the grid. The clock is looked at every
// few thousand steps of work, not only after a whole mesh, and the search gives up early when it is
// plainly going to take longer than its time (a slow device, or very many triangles).
const OPEN = { lo: 0.25, hi: 1.9, keep: 1.0, minClear: 0.6, good: 2.0, minAhead: 1.5, seen: 2.5, far: 30, dirs: 32, maxTriangles: 3e6, maxCells: 4e5, ms: 1500, every: 4096, reach: 1e7 }; // reach: metres; a point further out than this is no part of a building
function openStart(level, cx, cz) {
  const t0 = performance.now();
  const ms = Number.isFinite(debug.openMs) ? debug.openMs : OPEN.ms;
  const said = (end, out = null) => { debug.openStart = { end, ms: Math.round(performance.now() - t0) }; return out; };
  if (!floorIndex || level.length < 4) return said('none');
  const r = openSearch(level, t0, ms);
  return r === 'time' || r === 'triangles' ? said(r) : said(r ? 'open' : 'none', r);
}
function openSearch(level, t0, ms) {
  const y0 = level[0].y; const lo = y0 + OPEN.lo; const hi = y0 + OPEN.hi;
  const { minX, maxX, minZ, maxZ } = floorIndex.bounds;
  const cell = Math.max(0.1, Math.sqrt(((maxX - minX) * (maxZ - minZ)) / OPEN.maxCells));
  const nx = Math.floor((maxX - minX) / cell) + 1; const nz = Math.floor((maxZ - minZ) / cell) + 1;
  const occ = new Uint8Array(nx * nz);
  const mark = (x, z) => { const i = Math.floor((x - minX) / cell); const j = Math.floor((z - minZ) / cell); if (i >= 0 && j >= 0 && i < nx && j < nz) occ[j * nx + i] = 1; };
  const gx1 = minX + nx * cell; const gz1 = minZ + nz * cell; // the far edges of the grid
  // The part [a, b] of the segment p + t (q - p), 0 <= t <= 1, that lies over the grid, or null.
  const overGrid = (p, q) => {
    let a = 0; let b = 1;
    for (const [o, d, lo, hi] of [[p[0], q[0] - p[0], minX, gx1], [p[2], q[2] - p[2], minZ, gz1]]) {
      if (Math.abs(d) < 1e-12) { if (o < lo || o > hi) return null; continue; }
      let s0 = (lo - o) / d; let s1 = (hi - o) / d; if (s0 > s1) [s0, s1] = [s1, s0];
      a = Math.max(a, s0); b = Math.min(b, s1); if (a > b) return null;
    }
    return [a, b];
  };
  let work = 0; let due = OPEN.every; let done = 0; // steps of work so far, when the clock is looked at next, triangles done
  const late = () => { // past the time, or plainly going to be (given how far it has come)
    due = work + OPEN.every;
    const spent = performance.now() - t0;
    return spent > ms || (spent > ms / 6 && done > 0 && spent * (total / done) > 2 * ms);
  };
  const meshes = floorMeshes.filter((o) => o.visible && review.drawn(o));
  const box = new THREE.Box3(); const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const atEye = (m) => { // the mesh reaches eye level (and so is looked at, triangle by triangle)
    const g = m.geometry; if (!g.attributes.position) return false;
    if (!g.boundingBox) g.computeBoundingBox();
    box.copy(g.boundingBox).applyMatrix4(m.matrixWorld);
    return !(box.max.y < lo || box.min.y > hi);
  };
  const looked = meshes.filter(atEye); // only these count toward the time it will take
  let total = 0;
  for (const m of meshes) { const g = m.geometry; total += (g.index ? g.index.count : g.attributes.position?.count || 0) / 3; }
  if (total > OPEN.maxTriangles) return 'triangles';
  total = 0;
  for (const m of looked) { const g = m.geometry; total += Math.floor((g.index ? g.index.count : g.attributes.position.count) / 3); }
  const stray = (p) => !(Math.abs(p.x) < OPEN.reach && Math.abs(p.y) < OPEN.reach && Math.abs(p.z) < OPEN.reach); // NaN and Infinity too
  for (const m of looked) {
    const g = m.geometry; const pos = g.attributes.position;
    const idx = g.index; const n = Math.floor((idx ? idx.count : pos.count) / 3);
    for (let t = 0; t < n; t++, done++) {
      if (++work >= due && late()) return 'time';
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, idx ? idx.getX(3 * t + k) : 3 * t + k).applyMatrix4(m.matrixWorld);
      if (stray(v[0]) || stray(v[1]) || stray(v[2])) continue; // a stray point: left out, so every count below stays small and finite
      const ylo = Math.min(v[0].y, v[1].y, v[2].y); const yhi = Math.max(v[0].y, v[1].y, v[2].y);
      if (yhi < lo || ylo > hi) continue;
      // the part of the triangle between lo and hi, seen from above: its outline, and inside it
      let poly = v.map((p) => [p.x, p.y, p.z]);
      for (const [h, keep] of [[lo, 1], [hi, -1]]) {
        const out = [];
        for (let a = 0; a < poly.length; a++) {
          const p = poly[a]; const q = poly[(a + 1) % poly.length]; const pin = keep * (p[1] - h) >= 0; const qin = keep * (q[1] - h) >= 0;
          if (pin) out.push(p);
          if (pin !== qin) { const s = (h - p[1]) / (q[1] - p[1]); out.push([p[0] + s * (q[0] - p[0]), h, p[2] + s * (q[2] - p[2])]); }
        }
        poly = out; if (poly.length < 2) break;
      }
      if (poly.length < 2) continue;
      let x0 = Infinity; let x1 = -Infinity; let z0 = Infinity; let z1 = -Infinity;
      for (let a = 0; a < poly.length; a++) {
        const p = poly[a]; const q = poly[(a + 1) % poly.length];
        const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[2] - p[2]) / (cell / 2)));
        const part = overGrid(p, q); // only the samples over the grid (the same ones as before: the rest marked nothing)
        if (part) {
          const s1 = Math.min(steps, Math.floor(part[1] * steps) + 1);
          const s0 = Math.max(0, Math.ceil(part[0] * steps) - 1);
          for (let s = s0; s <= s1; s++) mark(p[0] + (q[0] - p[0]) * s / steps, p[2] + (q[2] - p[2]) * s / steps);
          work += s1 - s0 + 1;
        }
        x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]);
      }
      if (poly.length > 2 && (x1 - x0) > cell && (z1 - z0) > cell) { // lying, or slanted: fill it (it is convex)
        let area = 0; for (let a = 0; a < poly.length; a++) { const p = poly[a]; const q = poly[(a + 1) % poly.length]; area += p[0] * q[2] - q[0] * p[2]; }
        const sign = Math.sign(area);
        // The same points as before (x0 + cell / 2 + k cell), but only those over the grid.
        const first = (a0, lo) => a0 + cell / 2 + Math.max(0, Math.floor((lo - a0 - cell / 2) / cell)) * cell;
        const zs = first(z0, minZ); const ze = Math.min(z1, gz1); const xs = first(x0, minX); const xe = Math.min(x1, gx1);
        if (sign && zs < ze && xs < xe) work += Math.ceil((ze - zs) / cell) * Math.ceil((xe - xs) / cell);
        if (sign) for (let z = zs; z < ze; z += cell) for (let x = xs; x < xe; x += cell) {
          let inside = true;
          for (let a = 0; a < poly.length && inside; a++) { const p = poly[a]; const q = poly[(a + 1) % poly.length]; if (sign * ((q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0])) < 0) inside = false; }
          if (inside) mark(x, z);
        }
      }
    }
    if (performance.now() - t0 > ms) return 'time';
  }
  // Distance to the nearest marked cell (in cells), two passes (chamfer 1 / 1.414).
  const dist = new Float32Array(nx * nz);
  for (let k = 0; k < dist.length; k++) dist[k] = occ[k] ? 0 : 1e9;
  const D = Math.SQRT2;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; let d = dist[k]; if (!d) continue;
    if (i > 0) d = Math.min(d, dist[k - 1] + 1);
    if (j > 0) { d = Math.min(d, dist[k - nx] + 1); if (i > 0) d = Math.min(d, dist[k - nx - 1] + D); if (i < nx - 1) d = Math.min(d, dist[k - nx + 1] + D); }
    dist[k] = d;
  }
  for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
    const k = j * nx + i; let d = dist[k]; if (!d) continue;
    if (i < nx - 1) d = Math.min(d, dist[k + 1] + 1);
    if (j < nz - 1) { d = Math.min(d, dist[k + nx] + 1); if (i < nx - 1) d = Math.min(d, dist[k + nx + 1] + D); if (i > 0) d = Math.min(d, dist[k + nx - 1] + D); }
    dist[k] = d;
  }
  const at = (x, z) => { const i = Math.floor((x - minX) / cell); const j = Math.floor((z - minZ) / cell); return i >= 0 && j >= 0 && i < nx && j < nz ? j * nx + i : -1; };
  const clearOf = (x, z) => { const k = at(x, z); return k < 0 ? 0 : Math.min(dist[k] * cell, 50); };
  // The start as it always was (level[0], the nearest to the middle) stays where it has room enough.
  const scored = level.map((q) => ({ q, c: clearOf(q.x, q.z) }));
  let best = scored[0];
  if (best.c < OPEN.keep) {
    const most = scored.reduce((m, s) => Math.max(m, s.c), 0);
    if (most < OPEN.minClear) return null; // nowhere with room around the eye
    // Enough room is enough: among the places with nearly the most of it, the one nearest the middle.
    const enough = Math.min(most, OPEN.good) * 0.9;
    best = scored.filter((s) => s.c >= enough)[0]; // level is sorted by the distance to the middle
  }
  // How far one can see along the floor in each direction: up to something at eye level, or where the floor ends.
  const p = best.q; const far = [];
  for (let d = 0; d < OPEN.dirs; d++) {
    const yaw = (d / OPEN.dirs) * 2 * Math.PI; const dx = -Math.sin(yaw); const dz = -Math.cos(yaw);
    let s = 0; let floorAt = 0;
    for (; s < OPEN.far; s += cell / 2) {
      const x = p.x + dx * s; const z = p.z + dz * s; const k = at(x, z);
      if (k < 0 || occ[k]) break;
      if (s - floorAt >= 0.25) { if (floorIndex.highestUp(x, z, p.y - SPEC.maxStep, p.y + SPEC.maxStep) === null) break; floorAt = s; }
    }
    far.push(s);
  }
  const ahead = far.map((_, d) => Math.min(far[(d + OPEN.dirs - 1) % OPEN.dirs], far[d], far[(d + 1) % OPEN.dirs])); // not a thin gap
  let dir = 0; for (let d = 1; d < OPEN.dirs; d++) if (ahead[d] > ahead[dir]) dir = d;
  if (ahead[dir] < OPEN.minAhead) return null;
  // North, as before, while the floor is seen ahead that way (or it is open nearly as far as the best way).
  if (ahead[0] >= OPEN.seen || ahead[0] >= 0.9 * ahead[dir]) dir = 0;
  if (best === scored[0] && dir === 0) return null; // nothing to make better: exactly as before
  if (performance.now() - t0 > ms) return 'time';
  const yaw = (dir / OPEN.dirs) * 2 * Math.PI;
  return { x: p.x, y: p.y, z: p.z, yaw: yaw > Math.PI ? yaw - 2 * Math.PI : yaw, clear: +best.c.toFixed(2), ahead: +ahead[dir].toFixed(2) };
}

// #start=x,y,z[,yawDeg] in glTF metres (y up), e.g. from a known camera position.
// A broken value (bad percent-encoding, empty or non-numeric parts, far out of
// range) is ignored, so the file still opens at its automatic start.
const START_LIMIT = 1e5; // metres
function startFromHash() {
  const m = /(?:^#|&)start=([^&]+)/.exec(location.hash);
  if (!m) return null;
  let parts;
  try { parts = decodeURIComponent(m[1]).split(','); } catch { return null; }
  if (parts.length < 3 || parts.length > 4 || parts.some((s) => s.trim() === '')) return null;
  const v = parts.map(Number);
  if (v.some((n) => !Number.isFinite(n) || Math.abs(n) > START_LIMIT)) return null;
  return { x: v[0], y: v[1], z: v[2], yaw: THREE.MathUtils.degToRad(v.length > 3 ? v[3] : 0), auto: 'url' };
}

// ---------------------------------------------------------------- shape review
const review = createShapeReview({
  scene, canvas, renderer, walkCamera: camera, sceneBar: $('gw-scenes'), busy: () => !!switching, regrid: () => indexFloors(),
  floors: () => floors,
  message: (t) => showMessage(t),
  xrActive: () => xrActive(),
  toXr: () => state.toXr,
  // Background: what there is to choose, what is chosen, and what a file asks for when nobody chose.
  looks: uses('background') ? LOOKS : null, look: lookKey,
  setLook: (k) => { look.said = k; try { localStorage.setItem(LOOK_KEY, k); } catch { /* private mode */ } },
  wishLook: (k) => { look.wish = Object.hasOwn(FLAT, k ?? '') ? k : null; },
  usualEye: () => usualEye(),
  floorY: () => state.floorY,
  // Find the start again, unless it was saved or given: other things are there now than when it was looked for.
  restand: () => { if (switching && startPose && !['saved', 'url'].includes(startPose.auto)) standOn(switching); },
  // The floor under an eye (world, m), or null: a storey's own floor before the top of a table on it.
  footing: (eye) => {
    if (!floorIndex) return null;
    const [near, far] = SPEC.footing; const under = floorIndex.column(eye.x, eye.z).filter(([y, up]) => up && eye.y - y >= near && eye.y - y <= far).map(([y]) => y);
    const known = under.filter((y) => floors.some((f) => f.height !== undefined && Math.abs(f.height - y) < 0.35)); const list = known.length ? known : under;
    return list.length ? list.reduce((a, b) => (Math.abs(eye.y - b - SPEC.eyeHeight) < Math.abs(eye.y - a - SPEC.eyeHeight) ? b : a)) : null;
  },
  // Walk on from there: p = { x, y (the floor), z, eye (above it), yaw, pitch, fov, aspect }.
  walkFrom: (p) => {
    applyPose(p); state.eye = p.y + p.eye - state.floorY; // the floor may be a little higher just there: the eye stays
    state.lens = { fov: p.fov, aspect: p.aspect }; setLens();
    camera.position.y = state.eye; camera.rotation.x = THREE.MathUtils.clamp(p.pitch, -1.4, 1.4);
  },
  // labels: the floors to show together. The current one stays the base if it is among them.
  reload: (labels) => { const f = labels && !(current && labels.has(current.label)) ? floors.find((x) => labels.has(x.label)) : current || floors[0]; current = null; if (f) selectFloor(floors.indexOf(f)); },
  // What the panel offers for a plain glb.
  standard: {
    group(key) { grouping = key; for (const f of floors) f.std?.setGrouping(key); again(); },
    // text: "1F=0, 2F=3500", '' for no division, null for the first guess. False when it cannot be read.
    levels(text) {
      const f = floors[0]; const list = text === null ? f.std.guess : parseLevels(text);
      if (!f.from || !list) return false;
      f.std.setLevels(list); divide(f.std, f.from); again(); return true;
    },
  },
  selfCheck: window.SHC_PACKAGE && window.SHC_SELF_CHECK ? () => window.SHC_SELF_CHECK(debug, renderer) : null,
});
debug.review = review.api;

// The height of a marked floor (m), as its file says.
const heightOf = (info) => { const l = (info.levels || []).find((x) => x.id === info.level); return l && Number.isFinite(l.fl_mm) ? l.fl_mm / 1000 : undefined; };

// The other floors, drawn together with the shown one (shape review only: a
// baked floor is too large for that). A floor that fails to load is reported.
async function addOtherFloors(shown, labels) {
  for (const f of floors) {
    if (f === shown || !labels.has(f.label)) continue;
    const buf = await readFloor(f);
    if (kindOf(buf, f) === 'standard') {
      const { info, root } = await (await readPlain(f, buf)).build();
      model.add(root); review.addPart(info, root, f.label);
      continue;
    }
    const gltf = await parseGlb(buf);
    const info = shapeInfo(gltf);
    if (!info) throw new Error(`${f.label} は形状確認用の glb ではありません`);
    model.add(gltf.scene); f.height = heightOf(info);
    review.addPart(info, gltf.scene, f.label);
  }
}
const readFloor = async (f) => f.buffer || (f.load ? f.load() : f.file.arrayBuffer());
// How many triangles each floor will draw, told by the head of its file: the shape
// review asks before it shows many of them together. Not used by the baked mode.
async function weighFloors() {
  for (const f of floors) {
    if (f.triangles !== undefined || f.facts || !f.file) continue; // f.facts: its head was read already
    try { f.triangles = placedTriangles(await peekFile(f.file)); } catch { /* a broken file: said when it is opened */ }
  }
}
const parseGlb = (buf) => new Promise((resolve, reject) => gltfLoader.parse(buf, '', resolve, reject));

// ---------------------------------------------------------------- plain glb (no baked light, no mark)
// How a file is opened: 'shape' (marked), 'standard' (plain, also in the shape
// review) or 'baked' (the walkthrough).
// f.facts, when its head was read with the floor's name, saves reading the JSON again.
// In the same order as always: the mark first, and only an unmarked glb is asked who made it.
function kindOf(buf, f) {
  const facts = f?.facts; const json = facts ? null : peek(buf);
  if ((!facts && !json) || ui.mode.value === 'baked') return 'baked';
  if (facts ? facts.marked : isMarked(json)) return 'shape';
  return ui.mode.value === 'shape' || (facts ? facts.sketchUp : isSketchUp(json)) ? 'standard' : 'baked';
}
let grouping = null;       // the way of grouping chosen in the panel, for the other floors of these files
async function readPlain(f, buf, whole = false) {
  const std = await readStandard(buf, { name: f.name, parse: parseGlb });
  if (grouping) std.setGrouping(grouping);
  if (!whole) std.setLevels([]); // one file per floor: not divided any further
  return std;
}
// A single plain glb holds the whole building. Its floors, told by height, take the
// place of the file in the floor list: { std, from }, all with the one model in memory.
function divide(std, from) {
  const levels = std.levels;
  floors = levels.length ? levels.map((l, i) => ({ label: l.label, order: i, name: from.name, size: from.size, triangles: l.triangles, height: l.z / 1000, std, from })) : [{ ...from, std, from }];
  current = null;
  // A light model starts with all its floors: where one floor ends is only a guess.
  if (levels.length && std.triangles <= review.limits.triangles) review.preset(levels.map((l) => l.label)); else review.single();
  debug.floors = floors.map((f) => ({ label: f.label, name: f.name }));
  buildPanel();
}
function again() { const i = Math.max(0, floors.indexOf(current)); current = null; selectFloor(i); }

// ---------------------------------------------------------------- pose helpers
const _up = new THREE.Vector3(0, 1, 0);
const _head = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

const xrActive = () => renderer.xr.isPresenting || state.simXr;

// The eye in world space, from the rig as it is now and the last head pose.
function headWorld(target) {
  return target.copy(camera.position).add(lift.position).applyQuaternion(rig.quaternion).add(rig.position);
}
// Yaw of where the eye looks: the rig's turn plus the headset's own yaw.
function viewYaw() {
  _q.copy(rig.quaternion).multiply(camera.quaternion);
  return _e.setFromQuaternion(_q, 'YXZ').y;
}
const headYaw = () => _e.setFromQuaternion(camera.quaternion, 'YXZ').y;

// Follow the floor under the eye: the highest upward-facing surface within
// maxStep above or below the current floor. When there is none (a bigger
// step, an atrium, a hole, a glass floor, outside the model), the height is
// kept and walking goes on: nothing blocks and nothing drops.
function settleFloor() {
  if (!floorIndex) return;
  headWorld(_head);
  const y = floorIndex.highestUp(_head.x, _head.z, state.floorY - SPEC.maxStep, state.floorY + SPEC.maxStep);
  if (y === null) state.floorStatus = 'none';
  else { state.floorY = y; state.floorStatus = 'ok'; }
}

function walk(dx, dz) {
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / SPEC.moveSubstep));
  for (let i = 0; i < n; i++) {
    rig.position.x += dx / n; rig.position.z += dz / n;
    settleFloor();
  }
}

function easeHeight(dt) {
  const d = state.floorY - rig.position.y;
  rig.position.y = Math.abs(d) < 1e-4 ? state.floorY : rig.position.y + d * (1 - Math.exp(-dt / SPEC.floorEase));
}

// On the desktop: the eye and the angle of view as they always are, or those of a scene (walkFrom).
function setLens() { camera.fov = state.lens ? fovFor(state.lens, camera.aspect) : SPEC.fov; camera.updateProjectionMatrix(); }
function usualEye() { state.eye = SPEC.eyeHeight; state.lens = null; camera.position.y = state.eye; setLens(); }

// Stand at p: the eye over (p.x, p.z), looking towards p.yaw, on the floor p.y.
function applyPose(p) {
  const xr = xrActive();
  rig.rotation.set(0, (p.yaw || 0) - (xr ? headYaw() : 0), 0);
  rig.position.set(p.x, p.y, p.z);
  if (xr) {
    headWorld(_head);
    rig.position.x += p.x - _head.x; rig.position.z += p.z - _head.z;
    xrs.calib = CALIB_FRAMES;
  } else {
    camera.rotation.set(0, 0, 0);
    usualEye();
  }
  state.floorY = p.y;
  settleFloor();
  rig.position.y = state.floorY;
}

function currentPose() {
  const h = headWorld(new THREE.Vector3());
  return { x: h.x, y: state.floorY, z: h.z, yaw: viewYaw() };
}

// ---------------------------------------------------------------- floors (files)
// One entry per opened file: { label, order, name, size, file | buffer }, and for a glb that says
// itself which floor it is: { id, z (its height, mm), set (the conversion it comes from) }.
let floors = [];
let current = null;        // the entry shown now
let switching = null;      // the entry being loaded
let queued = null;         // files picked while a floor was loading: shown when it is done

function floorInfo(name) {
  const stem = name.replace(/\.glb$/i, '');
  const m = /(?:^|[^A-Za-z0-9])(B?)(\d{1,3})F(?![A-Za-z0-9])/i.exec(stem);
  if (!m) return { label: stem, order: null };
  const n = Number(m[2]);
  return { label: `${m[1].toUpperCase()}${n}F`, order: m[1] ? -n : n };
}

// What a marked glb says goes before its file name: the name may be anything, and the scenes
// know a floor by that ID. Any other file: from the name, as before.
// It also keeps what the head of the file says, so that it is read once (a SketchUp
// glb's JSON can be most of the file): what kind of glb it is, its triangles, and
// its size once meshopt-compressed data is unpacked.
function describeFloor(name, json, size = 0) {
  const byName = floorInfo(name); const own = floorOf(json);
  const told = {};
  if (json) {
    // A glb of an odd shape (a primitive without POSITION, a generator that is not text, ...)
    // is still opened as before: what could not be told is left to be read when it is opened.
    try { const marked = isMarked(json); told.facts = { marked, sketchUp: !marked && isSketchUp(json) }; } catch { /* kindOf reads the head itself */ }
    try { told.triangles = placedTriangles(json); told.unpacked = unpackedBytes(json, size); } catch { told.triangles = undefined; delete told.unpacked; }
  }
  return { ...byName, named: byName.order !== null, ...(own && { ...own, label: own.id, order: floorInfo(own.id).order }), ...told };
}
// The bytes a glb takes once read: a meshopt-compressed view (EXT_/KHR_meshopt_compression)
// keeps its packed bytes in the file (the extension's byteLength) and unpacks to the view's own byteLength.
function unpackedBytes(json, size) {
  const ext = (v) => v?.extensions?.EXT_meshopt_compression || v?.extensions?.KHR_meshopt_compression;
  let grow = 0;
  for (const v of Array.isArray(json.bufferViews) ? json.bufferViews : []) {
    const e = ext(v);
    if (e && Number.isFinite(e.byteLength) && Number.isFinite(v.byteLength)) grow += Math.max(0, v.byteLength) - Math.max(0, e.byteLength);
  }
  return Number.isFinite(grow) ? Math.max(size, size + grow) : size;
}

function sortFloors(list) {
  const seen = new Map();
  for (const f of list) seen.set(f.label, (seen.get(f.label) || 0) + 1);
  for (const f of list) {
    if (seen.get(f.label) > 1) { f.label = f.name.replace(/\.glb$/i, ''); f.order = null; f.named = false; delete f.id; delete f.set; }
  }
  if (list.every((f) => f.id && f.z !== undefined)) return list.sort((p, q) => p.z - q.z); // also a mezzanine and a roof
  const numbered = list.filter((f) => f.order !== null).sort((p, q) => p.order - q.order);
  return numbered.concat(list.filter((f) => f.order === null));
}

// Opening one more file whose name has a floor adds or replaces that floor
// (so floors can also be opened one at a time); anything else replaces the list.
// So does a floor of the same conversion, whatever its name.
const named = (f) => f.named ?? f.order !== null; // by its file name
const joins = (e) => floors.length > 0 && ((named(e) && floors.every((f) => named(f) && !f.from)) || (!!e.set && floors.every((f) => f.set === e.set)));
function setFloorFiles(entries) {
  if (!entries.length) return;
  let pick;
  if (entries.length === 1 && joins(entries[0])) {
    const e = entries[0];
    floors = sortFloors(floors.filter((f) => f.label !== e.label).concat(e));
    if (current && current.label === e.label) current = null;
    if (review.together) review.single(); // that floor alone: the others join it only when asked for
    pick = e;
  } else {
    floors = sortFloors(entries);
    current = null; grouping = null;
    review.single(); review.anew();
    pick = floors.find((f) => f.first) || floors[0];
  }
  debug.floors = floors.map((f) => ({ label: f.label, name: f.name }));
  buildPanel();
  refreshFloorUI();
  if (switching) queued = pick; else selectFloor(floors.indexOf(pick));
}

let reading = Promise.resolve(); // files picked one after the other are taken in that order
let modelTitle = ''; // the set's name (a ZIP, the panorama page), for 「ZIPで保存」
function showTitle(name) {
  modelTitle = name || '';
  if (ui.title && !window.SHC_PACKAGE) ui.title.textContent = modelTitle ? `3Dモデル：${modelTitle}` : '3Dモデルビューア';
}
// The page's HTML keeps its old title words, which skp-html-converter's offline build
// replaces with its own; on this site the bar says 3Dモデルビューア.
showTitle('');
const failedReading = (err) => { debug.loading = false; debug.error = String(err && err.message || err); showMessage(`読み込めませんでした: ${debug.error}`, true, 0); };

// A ZIP of 3D models (zip3d.js, docs/3d-model-zip.html). One set opens at once;
// several are listed to choose from. A panorama project ZIP opens its 3D sets.
function openZip(zip) {
  debug.zip = { name: zip.name, loading: true };
  reading = reading.then(async () => {
    let info;
    try { info = await Zip3D.inspect(zip); } catch (err) { debug.zip = { name: zip.name, error: err.message }; showMessage(`ZIPを開けませんでした: ${err.message}`, true, 0); return; }
    const notes = [...info.notes];
    if (info.missing.length) notes.push(`ZIPに無いファイル: ${info.missing.join(', ')}`);
    debug.zip = { name: zip.name, kind: info.kind, sets: info.sets.map((x) => ({ name: x.name, mode: x.mode, files: x.entries.length })) };
    if (!info.sets.length) {
      showMessage(info.kind === 'project'
        ? 'このZIPはパノラマの案件で、3Dモデルは入っていません。ArchView360のトップで開いてください。'
        : 'このZIPには3Dモデル（.glb）が見つかりませんでした。', true, 0);
      return;
    }
    if (notes.length) showMessage(notes.join(' '), true, 8000);
    if (info.sets.length === 1) await openZipSet(zip, info.sets[0]);
    else chooseSet(zip, info);
  }).catch(failedReading);
}
async function openZipSet(zip, set) {
  hideSets();
  const got = await Zip3D.setFiles(zip, set);
  if (got.failed.length) showMessage(`読めなかったファイル: ${got.failed.join(', ')}`, true, 8000);
  if (!got.files.length) return;
  ui.mode.value = set.mode; showTitle(set.name);
  floors = []; // a set from a ZIP replaces what was open
  setGlbs(got.files);
}
let setsEl = null;
function hideSets() { if (setsEl) setsEl.hidden = true; }
function chooseSet(zip, info) {
  if (!setsEl) {
    setsEl = document.createElement('div'); setsEl.id = 'gw-sets'; setsEl.setAttribute('role', 'dialog'); setsEl.setAttribute('aria-label', '歩く組を選ぶ');
    document.body.appendChild(setsEl);
  }
  const h = document.createElement('p'); h.className = 'gw-sets-title'; h.textContent = `${info.name}：歩く組を選んでください`;
  const list = info.sets.map((x, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.set = String(i);
    b.textContent = `🚶 ${x.name}（${x.entries.length} ファイル）`;
    b.addEventListener('click', () => { reading = reading.then(() => openZipSet(zip, x)).catch(failedReading); });
    return b;
  });
  const close = document.createElement('button'); close.type = 'button'; close.className = 'gw-sets-close'; close.textContent = '閉じる';
  close.addEventListener('click', () => { hideSets(); if (!floors.length) ui.drop.classList.remove('gw-hidden'); });
  setsEl.replaceChildren(h, ...list, close);
  setsEl.onkeydown = (e) => { if (e.key === 'Escape') close.click(); };
  setsEl.hidden = false; ui.drop.classList.add('gw-hidden');
  list[0].focus();
}

function setFiles(fileList) {
  const all = [...(fileList || [])];
  const zip = all.find((f) => /\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed');
  if (zip) { openZip(zip); return; }
  if (all.some((f) => /\.glb$/i.test(f.name))) { hideSets(); showTitle(''); } // loose glbs: no set name of a ZIP
  setGlbs(all);
}
function setGlbs(fileList) {
  const files = [...(fileList || [])];
  const glbs = files.filter((f) => /\.glb$/i.test(f.name));
  if (!glbs.length) {
    if (files.length) showMessage('glb ファイル（1つのファイルにまとまった glTF）か、glb を入れた ZIP を選んでください。', true);
    return;
  }
  debug.loading = true; debug.loaded = false; debug.error = null;
  const describe = async (f) => ({ ...describeFloor(f.name, await peekFile(f).catch(() => null), f.size), name: f.name, size: f.size, file: f }); // a broken file: said when it is opened
  reading = reading.then(async () => setFloorFiles(await Promise.all(glbs.map(describe))))
    .catch((err) => { debug.loading = false; debug.error = String(err && err.message || err); showMessage(`読み込めませんでした: ${debug.error}`, true, 0); });
}

// Where to start on a floor: the URL, the saved place, or one found in the model.
function standOn(f, useHash = false) {
  modelKey = `gw-start:${f.name}:${f.size}${f.std && floors.length > 1 ? `:${f.label}` : ''}`;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(modelKey) || 'null'); } catch { saved = null; }
  const fromUrl = useHash ? startFromHash() : null;
  debug.openStart = null;
  startPose = fromUrl || (saved && Number.isFinite(saved.x) ? { ...saved, auto: 'saved' } : autoStart(model, review.together ? f.height : undefined, debug.kind !== 'baked'));
  debug.start = { ...startPose };
  applyPose(startPose);
}

// A floor chosen on the VR panel. When it is already shown with the others, the
// wearer only moves there: the building stays whole and nothing is loaded again.
function visitFloor(f) {
  if (switching || !model) return;
  if (!review.together) { selectFloor(floors.indexOf(f)); return; }
  if (review.together.has(f.label) && f.height !== undefined) {
    current = f; debug.currentFloor = f.label;
    standOn(f); refreshFloorUI();
    return;
  }
  review.single(); current = null; // that floor alone
  selectFloor(floors.indexOf(f));
}

async function selectFloor(i) {
  const f = floors[i];
  if (!f || switching) return;
  if (f === current && model) { if (startPose) applyPose(startPose); return; }
  switching = f; debug.loading = true; refreshFloorUI();
  try {
    const buf = f.std ? null : await readFloor(f);
    current = (await loadArrayBuffer(buf, f.name, f.size, floors.length === 1)) ? switching : null;
  } catch (err) {
    debug.error = String(err && err.message || err);
    showMessage(`読み込めませんでした: ${debug.error}`, true, 0);
    current = null;
  } finally {
    switching = null; debug.loading = false;
    if (current && !floors.includes(current)) current = null;
    debug.currentFloor = current ? current.label : null;
    refreshFloorUI();
  }
  if (queued) { const q = queued; queued = null; selectFloor(floors.indexOf(q)); }
}

function refreshFloorUI() {
  ui.floors.hidden = floors.length < 2;
  ui.mode.disabled = !!switching;
  ui.floors.replaceChildren(...floors.map((f, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = f.label; b.title = f.name;
    b.setAttribute('aria-pressed', String(f === current));
    if (f === current) b.classList.add('gw-primary');
    b.disabled = !!switching;
    b.addEventListener('click', () => {
      if (review.together) { review.single(); current = null; }
      selectFloor(i);
    });
    return b;
  }));
  paintPanel();
}

// ---------------------------------------------------------------- loading
// buf is null for a plain glb that is already read (switching.std).
async function loadArrayBuffer(buf, name, size, useHash) {
  ui.drop.classList.add('gw-hidden');
  let what = floors.length > 1 && switching ? `${switching.label}（${name}）` : name;
  showMessage(`読み込み中: ${what}`, false, 0);
  debug.loaded = false; debug.error = null; debug.unlitConverted = 0;
  blockedUris.length = 0; debug.blockedUris = 0;
  // Free the floor shown so far before parsing the next one (memory on Quest 3).
  disposeModel();
  const blockedNote = () => (blockedUris.length ? `（glb の中の外部参照 ${blockedUris.length} 件は読み込んでいません）` : '');
  try {
    let kind = buf ? kindOf(buf, switching) : 'standard'; let std = switching.std; let note = '';
    if (kind === 'standard' && !std) {
      const whole = floors.length === 1 && switching.order === null;
      try { std = await readPlain(switching, buf, whole); } catch (e) {
        if (!(e instanceof NotReadable)) throw e;
        kind = 'baked'; note = `（形状確認では開けません：${e.message}）`; // compressed and the like: as before
      }
      if (std && whole) { divide(std, switching); [switching] = floors; refreshFloorUI(); if (floors.length > 1) what = `${name}（${floors.length}つの階に分けました）`; }
    }
    // A plain glb: the floors wanted are built in one go, from the model in memory.
    const plain = kind === 'standard' ? await std.build(switching.std && std.levels.length ? review.together || new Set([switching.label]) : null) : null;
    const gltf = plain ? { scene: plain.root } : await parseGlb(buf);
    const shape = plain ? plain.info : kind === 'baked' ? null : shapeInfo(gltf);
    if (plain) plain.info.standard.divisible = !!switching.from;
    debug.kind = shape ? kind : 'baked';
    debug.blockedUris = blockedUris.length;
    model = shape ? new THREE.Group().add(gltf.scene) : gltf.scene; // a group: other floors may join it
    scene.add(model);
    if (shape && switching && !switching.std && review.together) await addOtherFloors(switching, review.together);
    model.updateMatrixWorld(true);
    prepareModel(model, !!shape, gltf.parser?.json);
    debug.usedExtensions = (plain ? std.usedExtensions : gltf.parser?.json?.extensionsUsed || []).slice();
    debug.fileName = name;
    if (shape && !plain) switching.height = heightOf(shape);
    standOn(switching, useHash);
    if (shape && floors.length > 1) await weighFloors();
    if (shape) review.attach(shape, gltf.scene, switching?.label); else review.leave();
    ui.reset.disabled = false; ui.saveStart.disabled = false;
    if (ui.saveZip) ui.saveZip.hidden = !canSaveZip();
    debug.loaded = true;
    if (blockedUris.length) showMessage(`読み込みました: ${what}${blockedNote()}`, true, 8000);
    else if (note) showMessage(`読み込みました: ${what}${note}`, true, 8000);
    else showMessage(`読み込みました: ${what}`);
    return true;
  } catch (err) {
    disposeModel(); review.leave();
    debug.blockedUris = blockedUris.length;
    debug.error = String(err && err.message || err);
    ui.drop.classList.remove('gw-hidden');
    ui.reset.disabled = true; ui.saveStart.disabled = true;
    if (ui.saveZip) ui.saveZip.hidden = true;
    showMessage(`読み込めませんでした: ${debug.error}${blockedNote()}`, true, 0);
    return false;
  }
}

ui.mode.addEventListener('change', () => { // open the same files again, the other way
  const files = [...new Set(floors.map((f) => f.from || f))].map(({ std, from, ...f }) => f);
  floors = []; setFloorFiles(files);
});
ui.input.addEventListener('change', () => { setFiles(ui.input.files); ui.input.value = ''; });
window.addEventListener('dragover', (e) => { e.preventDefault(); ui.drop.classList.add('gw-over'); });
window.addEventListener('dragleave', () => ui.drop.classList.remove('gw-over'));
window.addEventListener('drop', (e) => {
  e.preventDefault(); ui.drop.classList.remove('gw-over');
  setFiles(e.dataTransfer?.files);
});

// 「ZIPで保存」: the glbs open now, as a 3D model ZIP (docs/3d-model-zip.html), made
// here in the browser: the files stay in the ZIP as they are (stored, no copy).
// Only files opened here can be saved (not the offline package's, not ?src=).
function canSaveZip() {
  if (window.SHC_PACKAGE || !Zip3D || !floors.length) return false;
  return floors.every((f) => { const o = f.from || f; return !!(o.file && typeof o.file.name === 'string' && typeof o.file.slice === 'function'); });
}
async function saveZip() {
  if (!canSaveZip()) return;
  const originals = [...new Set(floors.map((f) => f.from || f))];
  const floorInName = (n) => /(?:^|[^A-Za-z0-9])B?\d{1,3}F(?![A-Za-z0-9])/i.test(n.replace(/\.glb$/i, ''));
  const name = modelTitle || (originals[0].file.name.replace(/\.glb$/i, '').replace(/[_\- ]?B?\d{1,3}F$/i, '') || '3Dモデル');
  const files = originals.map((f) => ({ file: f.file, label: !floorInName(f.file.name) && !f.id && originals.length > 1 ? f.label : undefined }));
  ui.saveZip.disabled = true; showMessage('ZIPを作っています…', false, 0);
  try {
    const blob = await Zip3D.makeZip({ name, sets: [{ name, mode: ui.mode.value, files }] });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${name.replace(/[\\/:*?"<>|]/g, '_')}.zip`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    debug.savedZip = { name: a.download, size: blob.size, files: files.length };
    showMessage(`ZIPを保存しました: ${a.download}（${(blob.size / 1048576).toFixed(1)} MB）。ArchView360のトップや、この画面に落とすと開けます`);
  } catch (err) {
    showMessage(`ZIPを作れませんでした: ${err.message}`, true, 0);
  } finally { ui.saveZip.disabled = false; }
}
if (ui.saveZip) ui.saveZip.addEventListener('click', saveZip);

// ?src=relative/path.glb — files on this site only (used by tests). The check is
// made on the URL as the browser resolves it, not on the text: '/\host', '\\host',
// a leading space or tab and the like all resolve to another site.
(function loadFromQuery() {
  const src = new URLSearchParams(location.search).get('src');
  if (!src) return;
  let url = null;
  try { url = new URL(src, location.href); } catch { url = null; }
  if (!url || url.origin !== location.origin || !/^https?:$/.test(url.protocol)) {
    showMessage('src には同じサイト内の相対パスだけを指定できます。', true, 0);
    return;
  }
  // redirect: 'error' — a same-site path that redirects elsewhere must not be followed.
  fetch(url, { redirect: 'error' }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer().then((b) => {
      let name = url.pathname.split('/').pop();
      try { name = decodeURIComponent(name); } catch { /* keep it encoded */ }
      setFloorFiles([{ ...describeFloor(name, peek(b), b.byteLength), name, size: b.byteLength, buffer: b }]);
    });
  }).catch((e) => { debug.error = String(e.message || e); showMessage(`読み込めませんでした: ${debug.error}`, true, 0); });
})();

// ?from=project — glb files handed over by the panorama page (handoff.js).
if (!window.SHC_PACKAGE) {
  debug.handoff = null;
  const listening = acceptHandoff({
    onFiles: (files, mode, name) => { ui.mode.value = mode; showTitle(name); debug.handoff = { mode, name, files: files.length }; setGlbs(files); },
    onError: (text) => { debug.handoff = { error: text }; showMessage(text, true, 0); },
  });
  if (listening && debug.handoff === null) debug.handoff = 'waiting';
}

ui.reset.addEventListener('click', () => { if (startPose) applyPose(startPose); });
ui.saveStart.addEventListener('click', () => {
  if (!modelKey) return;
  startPose = currentPose();
  try { localStorage.setItem(modelKey, JSON.stringify(startPose)); } catch { /* private mode */ }
  debug.start = { ...startPose, auto: 'saved' };
  showMessage('今の位置と向きを、このファイルの開始位置にしました（この端末のみ）。');
});

// ---------------------------------------------------------------- desktop input
const keys = new Set();
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
window.addEventListener('keydown', (e) => {
  if (review.active && (review.orbiting() || e.target.closest?.('input, select'))) return; // typing an ID, choosing in a list, or looking from outside
  if (MOVE_KEYS.has(e.code)) { keys.add(e.code); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (renderer.xr.isPresenting || review.orbiting()) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing';
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x; const dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  rig.rotation.y += dx * 0.004;
  camera.rotation.x = THREE.MathUtils.clamp(camera.rotation.x + dy * 0.004, -1.4, 1.4);
});
const endDrag = (e) => { if (drag && drag.id === e.pointerId) { drag = null; canvas.style.cursor = 'grab'; } };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

const raycaster = new THREE.Raycaster();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();
function worldNormal(hit) {
  if (!hit.face) return null;
  _nm.getNormalMatrix(hit.object.matrixWorld);
  return _n.copy(hit.face.normal).applyMatrix3(_nm).normalize();
}

// To the floor that was pointed at: one click of the right button, or two quick taps where there is no such
// button. The left button is for looking round and, in the shape review, for picking a member; two clicks of it
// still work in the baked mode, where they pick nothing.
const NO_BUTTON = /OculusBrowser/.test(navigator.userAgent); // a headset's controller on the flat page
const byTouch = (e) => e.pointerType === 'touch' || e.pointerType === 'pen' || NO_BUTTON;
const TAP = { ms: 350, px: 30, still: 4, finger: 12 }; // ms and px between two taps; px a mouse, or a finger, may slip in a click
let press = null; let tapped = null; let touched = false;
const walks = () => model && !renderer.xr.isPresenting && !review.orbiting();
canvas.addEventListener('pointerdown', (e) => {
  touched = byTouch(e); if (!e.isPrimary) { press = tapped = null; return; } // a second finger: not a tap
  press = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
});
canvas.addEventListener('pointermove', (e) => { if (press && press.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > (touched ? TAP.finger : TAP.still)) press = null; });
canvas.addEventListener('pointercancel', () => { press = tapped = null; });
canvas.addEventListener('pointerup', (e) => {
  const p = press; press = null; if (!p || p.id !== e.pointerId || !walks()) { tapped = null; return; }
  if (e.button === 2) { if (!goTo(e)) showMessage('床を右クリックすると、その場所へ移ります。'); return; }
  if (e.button !== 0 || !byTouch(e)) return;
  if (e.timeStamp - p.t > TAP.ms) { tapped = null; return; }
  if (tapped && p.t - tapped.t < TAP.ms && Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < TAP.px) { const { t } = tapped; tapped = null; if (goTo(e)) review.untap(t); } else tapped = { x: e.clientX, y: e.clientY, t: e.timeStamp };
});
canvas.addEventListener('contextmenu', (e) => { if (model) e.preventDefault(); });
canvas.addEventListener('dblclick', (e) => { if (walks() && !touched && debug.kind === 'baked') goTo(e); });
function goTo(e) {
  const ndc = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera); raycaster.far = 200;
  const hit = raycaster.intersectObjects(floorMeshes.filter((o) => o.visible && review.drawn(o)), false)[0]; // what is switched off is not in the way
  const n = hit && worldNormal(hit);
  if (hit && n && n.y > SPEC.floorNormalY && (debug.kind !== 'shape' || review.ground(hit.object))) {
    rig.position.set(hit.point.x, hit.point.y, hit.point.z);
    state.floorY = hit.point.y;
    return true;
  }
  return false;
}

window.addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  setLens();
  renderer.setSize(window.innerWidth, window.innerHeight);
  review.resize();
});

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();

function desktopMove(dt) {
  const held = (k) => keys.has(k) || padKeys.has(k); // the keyboard, or the pad on a touch screen
  const f = (held('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (held('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const s = (held('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (held('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  if (!f && !s) return false;
  const speed = SPEC.moveSpeed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? SPEC.fastFactor : 1);
  _fwd.set(-Math.sin(rig.rotation.y), 0, -Math.cos(rig.rotation.y));
  _right.set(-_fwd.z, 0, _fwd.x);
  _move.set(0, 0, 0).addScaledVector(_fwd, f).addScaledVector(_right, s).normalize();
  walk(_move.x * speed * dt, _move.z * speed * dt);
  return true;
}

// ---------------------------------------------------------------- touch screens
// A phone or a tablet (a coarse pointer, or a finger was seen on a screen that also has a mouse):
// body.gw-touch, which switches the help to what fingers do. While walking (body.gw-walk) a pad of
// four buttons at the bottom left moves the same way as W A S D, held down: walk() follows the floor
// and the steps just as it does for the keys. Not shown with a mouse, while looking from outside, or in VR.
const coarse = window.matchMedia ? window.matchMedia('(pointer: coarse)') : { matches: false };
let fingerSeen = false;
function touchMode() { document.body.classList.toggle('gw-touch', coarse.matches || fingerSeen || NO_BUTTON); }
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' || e.pointerType === 'pen') fingerSeen = true;
  else if (e.pointerType === 'mouse') fingerSeen = false;
  touchMode();
}, true);
coarse.addEventListener?.('change', touchMode);
touchMode();
const padKeys = new Set();
const pad = document.createElement('div');
pad.id = 'gw-pad'; pad.setAttribute('role', 'group'); pad.setAttribute('aria-label', '歩く');
for (const [code, text, label] of [['KeyW', '▲', '前へ'], ['KeyA', '◀', '左へ'], ['KeyD', '▶', '右へ'], ['KeyS', '▼', '後ろへ']]) {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.move = code; b.textContent = text; b.setAttribute('aria-label', label); b.tabIndex = -1;
  const letGo = (e) => { if (e.pointerId !== undefined && b.dataset.finger !== String(e.pointerId)) return; delete b.dataset.finger; padKeys.delete(code); b.classList.remove('gw-held'); };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); b.dataset.finger = String(e.pointerId);
    try { b.setPointerCapture(e.pointerId); } catch { /* the finger is gone already */ }
    padKeys.add(code); b.classList.add('gw-held');
  });
  b.addEventListener('pointerup', letGo); b.addEventListener('pointercancel', letGo); b.addEventListener('lostpointercapture', letGo);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  pad.appendChild(b);
}
document.body.appendChild(pad);
// Let go of every button of the pad (as the keys are let go of on blur): the window lost the focus, the
// page was hidden (another app, a locked screen), or walking ended. A finger still on a button then
// moves nothing until it is put down again.
function releasePad() { padKeys.clear(); for (const b of pad.children) { b.classList.remove('gw-held'); delete b.dataset.finger; } }
window.addEventListener('blur', releasePad);
document.addEventListener('visibilitychange', () => { if (document.hidden) releasePad(); });
let walkShown = false;
function walkState() { // once per frame: is someone walking on the flat page now?
  const now = !!model && !!debug.loaded && !xrActive() && !state.toXr && (!review.active || review.walking);
  if (now === walkShown) return;
  walkShown = now; document.body.classList.toggle('gw-walk', now);
  if (!now) releasePad();
}
// How far down the top bar reaches (it takes more rows on a narrow screen): the panel of the shape
// review and the messages are put below it.
const bar = document.querySelector('.gw-bar');
function barBottom() { if (bar) document.documentElement.style.setProperty('--gw-bar-bottom', `${Math.ceil(bar.getBoundingClientRect().bottom)}px`); }
if (bar && window.ResizeObserver) new ResizeObserver(barBottom).observe(bar);
barBottom();

// ---------------------------------------------------------------- VR floor panel
// A small panel above the left controller (floating in front of the user
// until the left controller connects): one button per floor. Point at a
// button with the right controller and pull the right trigger.
const panel = new THREE.Group();
panel.visible = false;
lift.add(panel);
const PANEL_FLOAT = { pos: [0, 1.1, -0.5], rotX: 0 };
const PANEL_ON_HAND = { pos: [0, 0.07, -0.03], rotX: -0.5 };
function placePanel(parent, at) {
  parent.add(panel);
  panel.position.fromArray(at.pos); panel.rotation.set(at.rotX, 0, 0);
}
placePanel(lift, PANEL_FLOAT);

const BTN = { w: 0.055, h: 0.038, gap: 0.008, perRow: 4, titleH: 0.024, pxPerM: 4096 };
let panelButtons = [];     // { mesh, label (canvas plane), floor }
let panelTitle = null;
let panelKey = '';

function labelPlane(w, h, order) {
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * BTN.pxPerM); cv.height = Math.round(h * BTN.pxPerM);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.renderOrder = order;
  return { mesh, cv, ctx: cv.getContext('2d'), tex };
}

function paintPlane(p, text, bg, size = 0.5) {
  const { ctx, cv } = p;
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = bg;
  const r = cv.height * 0.18;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(2, 2, cv.width - 4, cv.height - 4, r); else ctx.rect(2, 2, cv.width - 4, cv.height - 4);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${Math.round(cv.height * size)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, cv.width / 2, cv.height / 2 + 1, cv.width - 8);
  p.tex.needsUpdate = true;
}

function buildPanel() {
  for (const o of [...panel.children]) {
    panel.remove(o); o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose();
  }
  panelButtons = []; panelTitle = null; panelKey = '';
  if (floors.length < 2) return;
  const cols = Math.min(BTN.perRow, floors.length); const rows = Math.ceil(floors.length / BTN.perRow);
  const width = cols * BTN.w + (cols - 1) * BTN.gap;
  const bgW = width + 2 * BTN.gap; const bgH = BTN.titleH + rows * (BTN.h + BTN.gap) + 2 * BTN.gap;
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(bgW, bgH), new THREE.MeshBasicMaterial({
    color: 0x0b1220, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  }));
  bg.renderOrder = 1000;
  panel.add(bg);
  panelTitle = labelPlane(bgW - 2 * BTN.gap, BTN.titleH, 1001);
  panelTitle.mesh.position.set(0, bgH / 2 - BTN.gap - BTN.titleH / 2, 0);
  panel.add(panelTitle.mesh);
  floors.forEach((f, i) => {
    const p = labelPlane(BTN.w, BTN.h, 1001);
    const col = i % BTN.perRow; const row = Math.floor(i / BTN.perRow);
    p.mesh.position.set(-width / 2 + BTN.w / 2 + col * (BTN.w + BTN.gap),
      bgH / 2 - 2 * BTN.gap - BTN.titleH - BTN.h / 2 - row * (BTN.h + BTN.gap), 0);
    panel.add(p.mesh);
    panelButtons.push({ ...p, floor: f });
  });
  paintPanel();
}

function paintPanel() {
  if (!panelTitle) return;
  const hover = xrs.hover && xrs.hover.floor;
  const key = [current?.label, switching?.label, hover?.label, floors.length].join('|');
  if (key === panelKey) return;
  panelKey = key;
  paintPlane(panelTitle, switching ? `読み込み中: ${switching.label}` : '階を選ぶ（右トリガー）', 'rgba(0,0,0,0)', 0.62);
  for (const b of panelButtons) {
    const bg = b.floor === switching ? '#b45309' : b.floor === current ? '#2563eb' : b.floor === hover ? '#475569' : '#1f2937';
    paintPlane(b, b.floor.label, bg);
  }
}

function panelHit(ray) {
  if (!panel.visible || !panelButtons.length) return null;
  panel.updateWorldMatrix(true, true);
  raycaster.set(ray.origin, ray.dir); raycaster.far = 5;
  const hit = raycaster.intersectObjects(panelButtons.map((b) => b.mesh), false)[0];
  if (!hit) return null;
  return { floor: panelButtons.find((b) => b.mesh === hit.object).floor, distance: hit.distance };
}

// Pointer line from the right controller, shown while it points at the panel.
const pointer = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]),
  new THREE.LineBasicMaterial({ color: 0x93c5fd, transparent: true, depthTest: false }),
);
pointer.visible = false;
pointer.renderOrder = 1002;

// ---------------------------------------------------------------- WebXR
const controllers = [0, 1].map((i) => {
  const c = renderer.xr.getController(i);
  c.userData.handedness = null;
  c.addEventListener('connected', (e) => {
    c.userData.handedness = e.data.handedness; c.userData.gamepad = e.data.gamepad;
    if (e.data.handedness === 'left') placePanel(c, PANEL_ON_HAND);
    if (e.data.handedness === 'right') c.add(pointer);
  });
  c.addEventListener('disconnected', () => {
    if (panel.parent === c) placePanel(lift, PANEL_FLOAT);
    if (pointer.parent === c) c.remove(pointer);
    c.userData.handedness = null; c.userData.gamepad = null;
  });
  lift.add(c);
  return c;
});
// calib: frames left that set the eye height exactly; prev: last button states.
const xrs = { calib: 0, snapArmed: true, prev: {}, aimClock: 0, aimPoint: null, hover: null };

if (navigator.xr && navigator.xr.isSessionSupported) {
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    debug.xrSupported = !!ok;
    ui.vr.disabled = !ok;
    if (!ok) ui.vr.title = 'このブラウザはVR表示に対応していません';
  }).catch(() => { debug.xrSupported = false; });
} else {
  debug.xrSupported = false;
  ui.vr.title = 'このブラウザはVR表示に対応していません';
}

function beginXrView() {
  camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0);
  xrs.calib = CALIB_FRAMES; xrs.prev = {}; xrs.snapArmed = true;
}
// Back to the desktop view, keeping where the eye was and where it looked.
function endXrView() {
  const h = headWorld(new THREE.Vector3()); const yaw = viewYaw();
  lift.position.y = 0;
  camera.position.set(0, SPEC.eyeHeight, 0); camera.rotation.set(0, 0, 0); usualEye();
  rig.rotation.set(0, yaw, 0);
  rig.position.x = h.x; rig.position.z = h.z;
  marker.visible = false; pointer.visible = false; panel.visible = false;
  xrs.hover = null; xrs.aimPoint = null;
}

ui.vr.addEventListener('click', async () => {
  if (renderer.xr.isPresenting) { renderer.xr.getSession()?.end(); return; }
  state.toXr = true; review.step(0, headWorld(_head)); // the canvas gets its own size back while it still can
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    session.addEventListener('end', () => { endXrView(); ui.vr.textContent = 'VRで歩く'; });
    beginXrView();
    await renderer.xr.setSession(session);
    ui.vr.textContent = 'VRを終える';
  } catch (err) {
    showMessage(`VRを始められませんでした: ${err.message || err}`, true);
  } finally { state.toXr = false; }
});

function edge(key, pressed) {
  const was = xrs.prev[key];
  xrs.prev[key] = pressed;
  return pressed && !was;
}

const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
function readXrInput() {
  const inp = { left: null, right: null };
  for (const c of controllers) {
    const gp = c.userData.gamepad; const hand = c.userData.handedness;
    if (!gp || (hand !== 'left' && hand !== 'right')) continue;
    const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
    const btn = (k) => !!(gp.buttons[k] && gp.buttons[k].pressed);
    const s = { axes: ax, trigger: btn(0), back: btn(5) }; // 0: trigger, 5: B (right) / Y (left)
    if (hand === 'right') {
      c.updateWorldMatrix(true, false);
      s.ray = { origin: _rayOrigin.setFromMatrixPosition(c.matrixWorld), dir: _rayDir.set(0, 0, -1).transformDirection(c.matrixWorld) };
    }
    inp[hand] = s;
  }
  return inp;
}

// One VR frame. Inputs: left/right = { axes: [x, y], trigger, back, ray? };
// the head pose is already in `camera` (three.js puts it there each frame).
function xrStep(dt, inp) {
  // Eye height: set exactly for a few frames after entering VR, a floor change
  // or a reset; in between, drift slowly back to eyeHeight so quick head
  // movements still move the view, while sitting down or standing up is undone.
  const target = SPEC.eyeHeight - camera.position.y;
  if (xrs.calib > 0) { lift.position.y = target; xrs.calib--; }
  else lift.position.y += (target - lift.position.y) * (1 - Math.exp(-dt / SPEC.eyeSettle));

  const l = inp.left; const r = inp.right;
  for (const [hand, s] of [['left', l], ['right', r]]) {
    if (edge(`${hand}-back`, !!(s && s.back)) && startPose) applyPose(startPose);
  }

  xrs.hover = r && r.ray ? panelHit(r.ray) : null;
  pointer.visible = !!xrs.hover;
  if (xrs.hover) pointer.scale.set(1, 1, xrs.hover.distance);
  paintPanel();

  if (edge('right-trigger', !!(r && r.trigger))) {
    if (xrs.hover) {
      visitFloor(xrs.hover.floor);
    } else if (xrs.aimPoint) {
      // Land so that the eye (not the rig origin) ends up over the aimed point.
      headWorld(_head);
      rig.position.x += xrs.aimPoint.x - _head.x; rig.position.z += xrs.aimPoint.z - _head.z;
      state.floorY = xrs.aimPoint.y; rig.position.y = state.floorY;
    }
  }

  let moved = false;
  if (l && Math.hypot(l.axes[0], l.axes[1]) > 0.15) {
    // Forward is where the eye looks now: rig turn + headset yaw.
    const yaw = viewYaw();
    _fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    _right.set(-_fwd.z, 0, _fwd.x);
    _move.set(0, 0, 0).addScaledVector(_fwd, -l.axes[1]).addScaledVector(_right, l.axes[0]);
    if (_move.lengthSq() > 1) _move.normalize();
    const d = SPEC.moveSpeed * (l.trigger ? SPEC.vrFastFactor : 1) * dt;
    walk(_move.x * d, _move.z * d);
    moved = true;
  } else {
    settleFloor(); // the wearer can also walk in the room
  }

  const turnX = r ? r.axes[0] : 0;
  if (xrs.snapArmed && Math.abs(turnX) > 0.6) {
    xrs.snapArmed = false;
    const angle = THREE.MathUtils.degToRad(SPEC.snapTurnDeg) * (turnX > 0 ? -1 : 1);
    headWorld(_head); // turn around the eye, so the view does not slide
    rig.position.sub(_head).applyAxisAngle(_up, angle).add(_head);
    rig.rotation.y += angle;
  } else if (Math.abs(turnX) < 0.3) {
    xrs.snapArmed = true;
  }

  // Teleport aim from the right controller, sampled at ~10 Hz.
  xrs.aimClock += dt;
  if (r && r.ray && model && !xrs.hover && xrs.aimClock > 0.1) {
    xrs.aimClock = 0;
    raycaster.set(r.ray.origin, r.ray.dir); raycaster.far = 30;
    const hit = raycaster.intersectObjects(floorMeshes.filter(review.drawn), false)[0];
    const n = hit && worldNormal(hit);
    xrs.aimPoint = hit && n && n.y > SPEC.floorNormalY ? hit.point.clone() : null;
  } else if (!r || xrs.hover || !model) {
    xrs.aimPoint = null;
  }
  marker.visible = !!xrs.aimPoint;
  if (xrs.aimPoint) marker.position.copy(xrs.aimPoint).y += 0.01;
  return moved;
}

// ---------------------------------------------------------------- loop & stats
const clock = new THREE.Clock();
let fpsFrames = 0; let fpsTime = 0; let fps = 0;

function updateStats(dt) {
  fpsFrames++; fpsTime += dt;
  if (fpsTime < 0.5) return;
  fps = fpsFrames / fpsTime; fpsFrames = 0; fpsTime = 0;
  if (!debug.loaded) { ui.stats.textContent = ''; return; }
  const info = renderer.info.render;
  const eye = lift.position.y + camera.position.y;
  ui.stats.textContent = [
    `${floors.length > 1 && current ? `${current.label} ／ ` : ''}${debug.fileName}`,
    `三角形 ${debug.triangles.toLocaleString()} ／ 部品 ${debug.meshes} ／ 材質 ${debug.materials}`,
    `テクスチャ ${debug.textures}（KTX2 ${debug.ktx2Textures}）／ 描画回数 ${info.calls}`,
    `${fps.toFixed(0)} fps ／ 開始位置: ${{ saved: '保存した位置', url: 'URLで指定' }[startPose?.auto] || '自動'}`
      + ` ／ 目の高さ ${eye.toFixed(2)} m${state.floorStatus === 'none' ? '（床なし: 高さを保持）' : ''}`,
  ].join('\n');
}

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (renderer.xr.isPresenting) xrStep(dt, readXrInput());
  else if (!state.simXr) desktopMove(dt);
  easeHeight(dt);
  panel.visible = xrActive() && floors.length >= 2;
  walkState();
  debug.floorStatus = state.floorStatus;
  review.step(dt, headWorld(_head));
  const cam = review.active ? review.camera() : camera;
  backdrop(cam);
  review.before(cam);
  renderer.render(scene, cam);
  review.after(cam);
  updateStats(dt);
});

debug.looks = () => { const m = new Set(); model?.traverse((o) => { if (o.isMesh) m.add(o.material); }); return [...m].map((x) => ({ picture: !!x.map, transparent: x.transparent, alphaTest: x.alphaTest, depthWrite: x.depthWrite, ...(x.emissive && x.emissive.getHex() ? { shines: x.emissiveIntensity } : {}) })); };
debug.memory = () => ({ ...renderer.info.memory, programs: renderer.info.programs.length });
debug.pose = () => currentPose();
debug.eyeHeight = () => lift.position.y + camera.position.y; // eye above the floor the rig stands on
debug.look = () => ({ key: lookKey(), kind: look.now, wish: look.wish });
debug.lens = () => ({ fov: camera.fov, pitch: camera.rotation.x, eye: state.eye });
debug.eyeWorld = () => headWorld(new THREE.Vector3()).toArray();
// Simulated VR frames for tests (WebXR cannot run headless). `step` takes the
// head pose relative to the tracked space and controller inputs, and runs the
// same xrStep as a real session.
debug.sim = {
  begin() { state.simXr = true; beginXrView(); },
  step(dt, input = {}) {
    const h = input.head || {};
    if (h.position) camera.position.fromArray(h.position);
    if (h.quaternion) camera.quaternion.fromArray(h.quaternion);
    camera.updateMatrixWorld();
    const conv = (s) => s && {
      axes: s.axes || [0, 0], trigger: !!s.trigger, back: !!s.back,
      ray: s.ray && { origin: new THREE.Vector3().fromArray(s.ray.origin), dir: new THREE.Vector3().fromArray(s.ray.dir).normalize() },
    };
    panel.visible = floors.length >= 2;
    xrStep(dt, { left: conv(input.left), right: conv(input.right) });
    return { pose: currentPose(), eyeHeight: debug.eyeHeight(), hover: xrs.hover ? xrs.hover.floor.label : null };
  },
  end() { endXrView(); state.simXr = false; },
  panelButton(label) {
    const b = panelButtons.find((p) => p.floor.label === label);
    if (!b) return null;
    b.mesh.updateWorldMatrix(true, false);
    return new THREE.Vector3().setFromMatrixPosition(b.mesh.matrixWorld).toArray();
  },
};
// Offline package: the floors come from the package itself (see skp-html-converter).
if (window.SHC_PACKAGE) {
  ui.mode.hidden = true;
  setFloorFiles(window.SHC_PACKAGE.files.map((f, i) => ({ label: f.level, order: i, name: f.level, size: f.bytes, triangles: f.triangles, first: f.first, load: f.load })));
}
debug.ready = true;
