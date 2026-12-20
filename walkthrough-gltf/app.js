// ArchView360 — baked glTF walkthrough (standalone page: walkthrough-gltf.html)
//
// Purpose: walk through a light-baked .glb (SketchUp → Blender Cycles bake →
// glTF) on desktop and on Quest 3 (WebXR), as the "baked" alternative to the
// 3DGS walkthrough. The model is read from a local file only (file picker or
// drag & drop) and is never uploaded anywhere.
//
// Rendering: lighting is already baked into the textures, so every material is
// shown unlit (MeshBasicMaterial). No lights and no shadows are used, which is
// the cheapest path on Quest 3.
//
// Supported compression: KHR_texture_basisu (KTX2, UASTC / ETC1S) through
// KTX2Loader, and EXT_meshopt_compression through the meshopt decoder. Draco
// is not bundled.
//
// This page does not touch the panorama viewer (index.html / script.js) or
// project.json.

import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three-addons/loaders/GLTFLoader.js';
import { KTX2Loader } from '../vendor/three-addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from '../vendor/three-addons/libs/meshopt_decoder.module.js';

const SPEC = Object.freeze({
  eyeHeight: 1.6,          // desktop eye height above the floor (m)
  moveSpeed: 1.4,          // walking speed (m/s)
  fastFactor: 3,           // Shift on desktop
  vrFastFactor: 2.5,       // trigger held on the left controller
  snapTurnDeg: 30,
  maxStep: 0.45,           // floor following: biggest step up/down per sample (m)
  floorNormalY: 0.7,       // a surface counts as floor when its normal.y is above this
  minHeadroom: 2.0,        // auto start: free height above the floor (m)
  maxHeadroom: 6.0,        // auto start: ceiling must be this close (skips roofs and open atria)
  xrFramebufferScale: 1.0,
});

const $ = (id) => document.getElementById(id);
const canvas = $('gw-canvas');
const ui = {
  input: $('gw-input'), reset: $('gw-reset'), saveStart: $('gw-save-start'), vr: $('gw-vr'),
  drop: $('gw-drop'), stats: $('gw-stats'), msg: $('gw-msg'),
};

// Debug surface for tests (read-only snapshot values).
const debug = {
  ready: false, loaded: false, error: null, fileName: null, triangles: 0, meshes: 0,
  materials: 0, textures: 0, ktx2Textures: 0, unlitConverted: 0, start: null, xrSupported: null,
  usedExtensions: [],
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
scene.background = new THREE.Color(0x202020);

// rig = position on the floor + yaw; camera = eye height + pitch (desktop).
const rig = new THREE.Group();
scene.add(rig);
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 500);
camera.position.set(0, SPEC.eyeHeight, 0);
rig.add(camera);

// Aim marker for VR teleport.
const marker = new THREE.Mesh(
  new THREE.RingGeometry(0.18, 0.24, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.85, depthTest: false }),
);
marker.visible = false;
marker.renderOrder = 999;
scene.add(marker);

// ---------------------------------------------------------------- loaders
const ktx2 = new KTX2Loader().setTranscoderPath(new URL('../vendor/three-addons/libs/basis/', import.meta.url).href);
ktx2.detectSupport(renderer);
const gltfLoader = new GLTFLoader();
gltfLoader.setKTX2Loader(ktx2);
gltfLoader.setMeshoptDecoder(MeshoptDecoder);

let model = null;          // THREE.Group of the loaded glb
let floorMeshes = [];      // opaque meshes used for floor raycasts
let modelKey = null;       // localStorage key for the saved start position
let startPose = null;      // { x, y, z, yaw }

function showMessage(text, isError = false, ms = 4000) {
  ui.msg.textContent = text;
  ui.msg.className = isError ? 'gw-error' : '';
  ui.msg.style.display = 'block';
  clearTimeout(showMessage.t);
  if (ms) showMessage.t = setTimeout(() => { ui.msg.style.display = 'none'; }, ms);
}

function disposeModel() {
  if (!model) return;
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
}

// Lighting is baked, so show each material unlit. The baked image may sit in
// baseColorTexture or emissiveTexture depending on how the bake was exported.
const unlitCache = new Map();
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
  if (src.alphaMap) dst.alphaMap = src.alphaMap;
  // Only the textures move over; free the PBR material itself.
  src.dispose();
  unlitCache.set(src, dst);
  debug.unlitConverted++;
  return dst;
}

function prepareModel(root) {
  unlitCache.clear();
  const mats = new Set(); const texs = new Set();
  let tris = 0; let meshes = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    o.material = Array.isArray(o.material) ? o.material.map(toUnlit) : toUnlit(o.material);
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
  Object.assign(debug, { triangles: Math.round(tris), meshes, materials: mats.size, textures: texs.size, ktx2Textures: ktx });
}

// ---------------------------------------------------------------- raycasts
const raycaster = new THREE.Raycaster();
const _down = new THREE.Vector3(0, -1, 0);
const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();

function worldNormal(hit) {
  if (!hit.face) return null;
  _nm.getNormalMatrix(hit.object.matrixWorld);
  return _n.copy(hit.face.normal).applyMatrix3(_nm).normalize();
}

function castFloor(origin, maxDist) {
  raycaster.set(origin, _down); raycaster.far = maxDist;
  const hits = raycaster.intersectObjects(floorMeshes, false);
  for (const h of hits) {
    const n = worldNormal(h);
    if (n && n.y > SPEC.floorNormalY) return h; // faces up: a floor, not a ceiling seen from above
  }
  return null;
}

function headroomAt(point) {
  raycaster.set(new THREE.Vector3(point.x, point.y + 0.05, point.z), _up);
  raycaster.far = 50;
  const hits = raycaster.intersectObjects(floorMeshes, false);
  return hits.length ? hits[0].distance : Infinity;
}

// Pick a floor point to start on: sample a grid over the model from above,
// keep indoor floor points (a ceiling between 2 m and 6 m above, which skips
// roofs and open atria), group them by height, take the most common floor
// level, then the point closest to the model's centre. A start position the
// user saved, or #start=x,y,z[,yawDeg] in the URL, takes precedence.
function autoStart(root) {
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const N = 17; const cands = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const x = box.min.x + size.x * (i + 0.5) / N;
      const z = box.min.z + size.z * (j + 0.5) / N;
      // Walk down through every floor level under this column.
      let y = box.max.y + 1;
      for (let guard = 0; guard < 6; guard++) {
        const h = castFloor(new THREE.Vector3(x, y, z), y - box.min.y + 2);
        if (!h) break;
        const room = headroomAt(h.point);
        if (room >= SPEC.minHeadroom) cands.push({ p: h.point.clone(), indoor: room <= SPEC.maxHeadroom });
        y = h.point.y - 0.05;
      }
    }
  }
  const indoor = cands.filter((c) => c.indoor);
  const pool = (indoor.length ? indoor : cands).map((c) => c.p);
  if (!pool.length) {
    return { x: center.x, y: box.min.y, z: center.z, yaw: 0, auto: 'bbox' };
  }
  const bucket = (v) => Math.round(v / 0.25);
  const counts = new Map();
  for (const p of pool) counts.set(bucket(p.y), (counts.get(bucket(p.y)) || 0) + 1);
  let best = null; let bestN = -1;
  for (const [k, n] of counts) if (n > bestN) { best = k; bestN = n; }
  const level = pool.filter((p) => bucket(p.y) === best);
  level.sort((a, b) => (a.x - center.x) ** 2 + (a.z - center.z) ** 2 - ((b.x - center.x) ** 2 + (b.z - center.z) ** 2));
  const p = level[0];
  return { x: p.x, y: p.y, z: p.z, yaw: 0, auto: 'floor' };
}

// #start=x,y,z[,yawDeg] in glTF metres (y up), e.g. from a known camera position.
function startFromHash() {
  const m = /(?:^#|&)start=([^&]+)/.exec(location.hash);
  if (!m) return null;
  const v = decodeURIComponent(m[1]).split(',').map(Number);
  if (v.length < 3 || v.slice(0, 3).some((n) => !Number.isFinite(n))) return null;
  return { x: v[0], y: v[1], z: v[2], yaw: THREE.MathUtils.degToRad(Number.isFinite(v[3]) ? v[3] : 0), auto: 'url' };
}

function applyPose(p) {
  rig.position.set(p.x, p.y, p.z);
  rig.rotation.set(0, p.yaw || 0, 0);
  if (!renderer.xr.isPresenting) camera.rotation.set(0, 0, 0);
}

// ---------------------------------------------------------------- loading
async function loadArrayBuffer(buf, name, size) {
  ui.drop.classList.add('gw-hidden');
  showMessage(`読み込み中: ${name}`, false, 0);
  debug.loaded = false; debug.error = null; debug.unlitConverted = 0;
  try {
    const gltf = await new Promise((resolve, reject) => gltfLoader.parse(buf, '', resolve, reject));
    disposeModel();
    model = gltf.scene;
    scene.add(model);
    model.updateMatrixWorld(true);
    prepareModel(model);
    debug.usedExtensions = (gltf.parser?.json?.extensionsUsed || []).slice();
    debug.fileName = name;
    modelKey = `gw-start:${name}:${size}`;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(modelKey) || 'null'); } catch { saved = null; }
    const fromUrl = startFromHash();
    startPose = fromUrl || (saved && Number.isFinite(saved.x) ? { ...saved, auto: 'saved' } : autoStart(model));
    debug.start = { ...startPose };
    applyPose(startPose);
    ui.reset.disabled = false; ui.saveStart.disabled = false;
    debug.loaded = true;
    showMessage(`読み込みました: ${name}`);
  } catch (err) {
    debug.error = String(err && err.message || err);
    ui.drop.classList.remove('gw-hidden');
    showMessage(`読み込めませんでした: ${debug.error}`, true, 0);
  }
}

async function loadFile(file) {
  if (!file) return;
  if (!/\.glb$/i.test(file.name)) {
    showMessage('glb ファイル（1つのファイルにまとまった glTF）を選んでください。', true);
    return;
  }
  const buf = await file.arrayBuffer();
  await loadArrayBuffer(buf, file.name, file.size);
}

ui.input.addEventListener('change', () => { loadFile(ui.input.files[0]); ui.input.value = ''; });
window.addEventListener('dragover', (e) => { e.preventDefault(); ui.drop.classList.add('gw-over'); });
window.addEventListener('dragleave', () => ui.drop.classList.remove('gw-over'));
window.addEventListener('drop', (e) => {
  e.preventDefault(); ui.drop.classList.remove('gw-over');
  loadFile(e.dataTransfer?.files?.[0]);
});

// ?src=relative/path.glb — same-origin relative paths only (used by tests).
(function loadFromQuery() {
  const src = new URLSearchParams(location.search).get('src');
  if (!src) return;
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//') || src.includes('..')) {
    showMessage('src には同じサイト内の相対パスだけを指定できます。', true, 0);
    return;
  }
  fetch(new URL(src, location.href)).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer().then((b) => loadArrayBuffer(b, src.split('/').pop(), b.byteLength));
  }).catch((e) => { debug.error = String(e.message || e); showMessage(`読み込めませんでした: ${debug.error}`, true, 0); });
})();

ui.reset.addEventListener('click', () => { if (startPose) applyPose(startPose); });
ui.saveStart.addEventListener('click', () => {
  if (!modelKey) return;
  startPose = { x: rig.position.x, y: rig.position.y, z: rig.position.z, yaw: rig.rotation.y };
  try { localStorage.setItem(modelKey, JSON.stringify(startPose)); } catch { /* private mode */ }
  debug.start = { ...startPose, auto: 'saved' };
  showMessage('今の位置と向きを、このファイルの開始位置にしました（この端末のみ）。');
});

// ---------------------------------------------------------------- desktop input
const keys = new Set();
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
window.addEventListener('keydown', (e) => { if (MOVE_KEYS.has(e.code)) { keys.add(e.code); e.preventDefault(); } });
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  if (renderer.xr.isPresenting) return;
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

canvas.addEventListener('dblclick', (e) => {
  if (!model) return;
  const ndc = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera); raycaster.far = 200;
  const hit = raycaster.intersectObjects(floorMeshes, false)[0];
  const n = hit && worldNormal(hit);
  if (hit && n && n.y > SPEC.floorNormalY) rig.position.copy(hit.point);
});

window.addEventListener('resize', () => {
  if (renderer.xr.isPresenting) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();

function desktopMove(dt) {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const s = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  if (!f && !s) return false;
  const speed = SPEC.moveSpeed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? SPEC.fastFactor : 1);
  _fwd.set(-Math.sin(rig.rotation.y), 0, -Math.cos(rig.rotation.y));
  _right.set(-_fwd.z, 0, _fwd.x);
  _move.set(0, 0, 0).addScaledVector(_fwd, f).addScaledVector(_right, s).normalize();
  rig.position.addScaledVector(_move, speed * dt);
  return true;
}

// Keep the rig on the floor while walking (stairs, small level changes).
let floorClock = 0;
function followFloor(dt, moved) {
  if (!model || !moved) return;
  floorClock += dt;
  if (floorClock < 0.05) return;
  floorClock = 0;
  const p = rig.position;
  const h = castFloor(new THREE.Vector3(p.x, p.y + SPEC.maxStep + 0.3, p.z), SPEC.maxStep * 2 + 0.3);
  if (h && Math.abs(h.point.y - p.y) <= SPEC.maxStep) p.y = h.point.y;
}

// ---------------------------------------------------------------- WebXR
const controllers = [0, 1].map((i) => {
  const c = renderer.xr.getController(i);
  c.userData.handedness = null;
  c.addEventListener('connected', (e) => { c.userData.handedness = e.data.handedness; c.userData.gamepad = e.data.gamepad; });
  c.addEventListener('disconnected', () => { c.userData.handedness = null; c.userData.gamepad = null; });
  rig.add(c);
  return c;
});
const pads = { snapArmed: true, prev: {} };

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

ui.vr.addEventListener('click', async () => {
  if (renderer.xr.isPresenting) { renderer.xr.getSession()?.end(); return; }
  try {
    const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    session.addEventListener('end', () => {
      camera.position.set(0, SPEC.eyeHeight, 0); camera.rotation.set(0, 0, 0);
      marker.visible = false; ui.vr.textContent = 'VRで歩く';
    });
    camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0);
    await renderer.xr.setSession(session);
    ui.vr.textContent = 'VRを終える';
  } catch (err) {
    showMessage(`VRを始められませんでした: ${err.message || err}`, true);
  }
});

const _head = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
let aimClock = 0;
let aimPoint = null;

function edge(key, pressed) {
  const was = pads.prev[key];
  pads.prev[key] = pressed;
  return pressed && !was;
}

function xrUpdate(dt) {
  const xrCam = renderer.xr.getCamera();
  let moveX = 0; let moveY = 0; let turnX = 0; let fast = false; let moved = false;
  let right = null;
  for (const c of controllers) {
    const gp = c.userData.gamepad; const hand = c.userData.handedness;
    if (!gp || !hand) continue;
    const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
    const back = gp.buttons[5] && gp.buttons[5].pressed; // B (right) / Y (left)
    if (edge(`${hand}-back`, !!back) && startPose) applyPose(startPose);
    if (hand === 'left') {
      moveX = ax[0]; moveY = ax[1];
      fast = !!(gp.buttons[0] && gp.buttons[0].pressed);
    } else if (hand === 'right') {
      turnX = ax[0]; right = c;
      const trig = !!(gp.buttons[0] && gp.buttons[0].pressed);
      if (edge('right-trigger', trig) && aimPoint) {
        // Land so that the head (not the rig origin) ends up over the aimed point.
        _head.setFromMatrixPosition(xrCam.matrixWorld);
        rig.position.set(aimPoint.x - (_head.x - rig.position.x), aimPoint.y, aimPoint.z - (_head.z - rig.position.z));
      }
    }
  }
  if (Math.hypot(moveX, moveY) > 0.15) {
    xrCam.getWorldDirection(_fwd); _fwd.y = 0; _fwd.normalize();
    _right.set(-_fwd.z, 0, _fwd.x);
    _move.set(0, 0, 0).addScaledVector(_fwd, -moveY).addScaledVector(_right, moveX);
    if (_move.lengthSq() > 1) _move.normalize();
    rig.position.addScaledVector(_move, SPEC.moveSpeed * (fast ? SPEC.vrFastFactor : 1) * dt);
    moved = true;
  }
  if (pads.snapArmed && Math.abs(turnX) > 0.6) {
    pads.snapArmed = false;
    const angle = THREE.MathUtils.degToRad(SPEC.snapTurnDeg) * (turnX > 0 ? -1 : 1);
    _head.setFromMatrixPosition(xrCam.matrixWorld);
    rig.position.sub(_head).applyAxisAngle(_up, angle).add(_head);
    rig.rotation.y += angle;
  } else if (Math.abs(turnX) < 0.3) {
    pads.snapArmed = true;
  }
  // Teleport aim from the right controller, sampled at ~10 Hz.
  aimClock += dt;
  if (right && model && aimClock > 0.1) {
    aimClock = 0;
    right.updateMatrixWorld(true);
    _rayOrigin.setFromMatrixPosition(right.matrixWorld);
    _rayDir.set(0, 0, -1).transformDirection(right.matrixWorld);
    raycaster.set(_rayOrigin, _rayDir); raycaster.far = 30;
    const hit = raycaster.intersectObjects(floorMeshes, false)[0];
    const n = hit && worldNormal(hit);
    aimPoint = hit && n && n.y > SPEC.floorNormalY ? hit.point.clone() : null;
    marker.visible = !!aimPoint;
    if (aimPoint) marker.position.copy(aimPoint).y += 0.01;
  } else if (!right) {
    aimPoint = null; marker.visible = false;
  }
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
  ui.stats.textContent = [
    `${debug.fileName}`,
    `三角形 ${debug.triangles.toLocaleString()} ／ 部品 ${debug.meshes} ／ 材質 ${debug.materials}`,
    `テクスチャ ${debug.textures}（KTX2 ${debug.ktx2Textures}）／ 描画回数 ${info.calls}`,
    `${fps.toFixed(0)} fps ／ 開始位置: ${{ saved: '保存した位置', url: 'URLで指定' }[startPose?.auto] || '自動'}`,
  ].join('\n');
}

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const moved = renderer.xr.isPresenting ? xrUpdate(dt) : desktopMove(dt);
  followFloor(dt, moved);
  renderer.render(scene, camera);
  updateStats(dt);
});

debug.pose = () => ({ x: rig.position.x, y: rig.position.y, z: rig.position.z, yaw: rig.rotation.y });
debug.ready = true;
