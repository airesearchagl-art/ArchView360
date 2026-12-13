// ArchView360 — 3DGS walkthrough mode (runtime).
//
// Loaded lazily by script.js (dynamic import) ONLY when a project ZIP holds
// 3DGS data, so the panorama-only path never downloads three r180 or Spark.
//
// Isolation: this mode runs in its own full-screen overlay with its own
// canvas, WebGLRenderer, three.js copy (vendor/spark/, r180 — Spark 2.x needs
// >= r180, while the panorama viewer stays on its Quest-verified r169) and
// its own WebXR session. Nothing in the panorama viewer's scene, renderer or
// VR runtime is shared or touched; script.js only pauses its render loop
// while this overlay is open (onEnter / onExit hooks).

import * as THREE from '../vendor/spark/three.module.min.js';
import { SparkRenderer, SplatMesh } from '../vendor/spark/spark.module.min.js';
import { buildWalkthroughSpec } from './spec.js';

export { buildWalkthroughSpec };

// Small debug/state object for tests and on-device troubleshooting. Read-only
// from the outside by convention; nothing in the app reads it.
const debug = {
  moduleLoaded: true,
  offered: false,
  open: false,
  status: 'idle', // idle | loading | ready | error
  roomId: null,
  rooms: [],
  numSplats: 0,
  xrSupported: null,
  inXr: false,
  error: null,
  warnings: [],
  rig: [0, 0, 0],
  yawDeg: 0,
};
window.__archview360Walkthrough = debug;

const FRAME_QUAT = {
  // COLMAP / original 3DGS output: X right, Y down, Z forward.
  opencv: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI),
  'y-up': new THREE.Quaternion(),
  // SketchUp-style Z-up -> three.js Y-up.
  'z-up': new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2),
};

let current = null; // { zip, spec, hooks, ... } while a project offers/opens a walkthrough
let offerBtn = null;
let stylesInjected = false;

function injectStyles() {
  if (stylesInjected) return;
  stylesInjected = true;
  const css = `
.wt-offer-btn{position:fixed;left:16px;bottom:16px;z-index:8500;padding:10px 16px;border-radius:999px;border:none;
  background:#2563eb;color:#fff;font:600 14px/1.2 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.35);cursor:pointer}
.wt-offer-btn:hover{background:#1d4ed8}
.wt-overlay{position:fixed;inset:0;z-index:9000;background:#000;color:#fff;font:14px/1.4 system-ui,sans-serif}
.wt-overlay canvas{display:block;width:100%;height:100%;touch-action:none;cursor:grab}
.wt-overlay canvas:active{cursor:grabbing}
.wt-bar{position:absolute;top:0;left:0;right:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 12px;
  background:linear-gradient(rgba(0,0,0,.7),rgba(0,0,0,0))}
.wt-title{font-weight:700;margin-right:auto}
.wt-bar select,.wt-bar button{font:inherit;padding:6px 10px;border-radius:6px;border:1px solid rgba(255,255,255,.3);
  background:rgba(20,20,20,.8);color:#fff;cursor:pointer}
.wt-bar button.wt-primary{background:#2563eb;border-color:#2563eb}
.wt-bar button[disabled]{opacity:.45;cursor:default}
.wt-status{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:12px 18px;border-radius:8px;
  background:rgba(0,0,0,.65);text-align:center;max-width:80vw;white-space:pre-line}
.wt-status.wt-error{background:rgba(127,29,29,.9)}
.wt-help{position:absolute;left:12px;bottom:12px;padding:8px 12px;border-radius:6px;background:rgba(0,0,0,.55);
  font-size:12px;opacity:.85;white-space:pre-line;pointer-events:none}
`;
  const el = document.createElement('style');
  el.id = 'wt-styles';
  el.textContent = css;
  document.head.appendChild(el);
}

/**
 * Called by script.js after a project ZIP is read. Builds the spec and either
 * opens the walkthrough right away (splat-only project) or offers it with a
 * button next to the panorama viewer.
 *
 * @param {{zip: object, importData: object|null, entryNames: string[],
 *          onEnter?: Function, onExit?: Function, notify?: Function}} opts
 * @returns {{opened: boolean, offered: boolean, errors: string[], warnings: string[]}}
 */
export function setupFromZip(opts) {
  reset();
  const { spec, warnings, errors } = buildWalkthroughSpec(opts.importData, opts.entryNames);
  debug.warnings = warnings.slice();
  if (!spec) {
    if (errors.length) {
      debug.status = 'error';
      debug.error = errors.join('\n');
    }
    return { opened: false, offered: false, errors, warnings };
  }
  const rawSection = opts.importData && typeof opts.importData === 'object'
    ? opts.importData.walkthrough : undefined;
  current = {
    zip: opts.zip,
    spec,
    // Kept verbatim (deep copy) so a re-exported project ZIP carries the
    // walkthrough section exactly as it was imported. undefined = auto mode.
    section: rawSection == null ? undefined : JSON.parse(JSON.stringify(rawSection)),
    onEnter: opts.onEnter || (() => {}),
    onExit: opts.onExit || (() => {}),
    hasPanorama: opts.hasPanorama || (() => false),
    notify: opts.notify || (() => {}),
    errors,
  };
  debug.rooms = spec.rooms.map(r => r.id);
  if (errors.length) current.notify(`3DGSの設定に問題があります: ${errors.join(' / ')}`);
  if (spec.autoStart) {
    open();
    return { opened: true, offered: false, errors, warnings };
  }
  showOfferButton();
  return { opened: false, offered: true, errors, warnings };
}

/** True while the last imported ZIP offered (or opened) a walkthrough. */
export function hasData() { return !!current; }

/** The imported walkthrough section (copy), or undefined in auto mode. */
export function section() {
  return current && current.section !== undefined
    ? JSON.parse(JSON.stringify(current.section)) : undefined;
}

/**
 * What a project ZIP export needs to carry this walkthrough over.
 * Each splat file is written back at the entry path it had in the imported
 * ZIP, so the verbatim walkthrough section resolves to the same files on
 * re-import (spec.js resolveZipEntry). null when there is nothing to carry.
 * @returns {Promise<null|{walkthrough: object|undefined,
 *   files: {path: string, data: Uint8Array}[], missing: string[]}>}
 */
export async function exportPackage() {
  if (!current) return null;
  const files = [];
  const missing = [];
  const seen = new Set();
  for (const room of current.spec.rooms) {
    if (seen.has(room.entry)) continue;
    seen.add(room.entry);
    const entry = current.zip.file(room.entry);
    if (!entry) { missing.push(room.entry); continue; }
    try {
      files.push({ path: room.entry, data: await entry.async('uint8array') });
    } catch {
      missing.push(room.entry);
    }
  }
  return { walkthrough: current.section, files, missing };
}

/** Drops any offer/overlay from a previous project. */
export function reset() {
  close();
  if (offerBtn) { offerBtn.remove(); offerBtn = null; }
  current = null;
  debug.offered = false;
  debug.status = 'idle';
  debug.error = null;
  debug.rooms = [];
  debug.roomId = null;
  debug.numSplats = 0;
}

function showOfferButton() {
  injectStyles();
  offerBtn = document.createElement('button');
  offerBtn.type = 'button';
  offerBtn.id = 'wt-offer-btn';
  offerBtn.className = 'wt-offer-btn';
  offerBtn.textContent = '🚶 3DGSウォークスルー';
  offerBtn.title = 'このプロジェクトの3DGSデータで歩き回るモードに切り替えます';
  offerBtn.addEventListener('click', () => open());
  document.body.appendChild(offerBtn);
  debug.offered = true;
}

// ------------------------------------------------------------------
// Overlay / renderer lifecycle
// ------------------------------------------------------------------
let view = null; // everything created by open(), torn down by close()

export function isOpen() { return !!view; }

export function open() {
  if (view || !current) return;
  injectStyles();
  const { spec } = current;

  const overlay = document.createElement('div');
  overlay.id = 'wt-overlay';
  overlay.className = 'wt-overlay';
  overlay.innerHTML = `
    <div class="wt-bar">
      <span class="wt-title">3DGSウォークスルー</span>
      <select class="wt-room" aria-label="部屋を選ぶ"></select>
      <button type="button" class="wt-reset">開始位置へ</button>
      <button type="button" class="wt-vr wt-primary" disabled>VRで歩く</button>
      <button type="button" class="wt-close"></button>
    </div>
    <div class="wt-status"></div>
    <div class="wt-help">ドラッグ: 見回す ／ W A S D・矢印: 移動 ／ Q E: 上下 ／ Shift: 速く
VR: 左スティック 移動 ／ 右スティック左右 回転 ／ A・X 次の部屋 ／ B・Y 前の部屋</div>`;
  document.body.appendChild(overlay);

  overlay.querySelector('.wt-close').textContent = current.hasPanorama() ? 'パノラマに戻る' : '閉じる';
  const roomSel = overlay.querySelector('.wt-room');
  spec.rooms.forEach(r => {
    const o = document.createElement('option');
    o.value = r.id; o.textContent = r.name;
    roomSel.appendChild(o);
  });
  roomSel.style.display = spec.rooms.length > 1 ? '' : 'none';

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
  } catch (err) {
    document.body.removeChild(overlay);
    setStatusError(null, `WebGL2 を使えないため3DGSを表示できません: ${err.message || err}`);
    current.notify('この端末のブラウザでは3DGSを表示できません（WebGL2が必要です）');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFramebufferScaleFactor(spec.xrFramebufferScale || 0.5);
  renderer.xr.setFoveation(1);
  overlay.insertBefore(renderer.domElement, overlay.firstChild);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 500);
  const rig = new THREE.Group(); // floor point under the viewer; yaw lives here
  rig.add(camera);
  scene.add(rig);
  const spark = new SparkRenderer({ renderer });
  scene.add(spark);

  view = {
    overlay, renderer, scene, camera, rig, spark,
    roomSel, statusEl: overlay.querySelector('.wt-status'),
    vrBtn: overlay.querySelector('.wt-vr'),
    mesh: null, room: null, loadToken: 0,
    yaw: 0, pitch: 0,
    keys: new Set(),
    drag: null,
    clock: new THREE.Clock(),
    xrPads: { snapArmed: true, buttons: {} },
    listeners: [],
  };
  debug.open = true;
  debug.offered = !!offerBtn;
  if (offerBtn) offerBtn.style.display = 'none';

  resetCameraLocal();
  wireDesktopControls();
  wireXr();

  overlay.querySelector('.wt-close').addEventListener('click', () => close());
  overlay.querySelector('.wt-reset').addEventListener('click', () => { if (view.room) placeAtStart(view.room); });
  roomSel.addEventListener('change', () => loadRoom(roomSel.value));
  const onResize = () => {
    if (!view || renderer.xr.isPresenting) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  addListener(window, 'resize', onResize);

  current.onEnter();
  renderer.setAnimationLoop(tick);
  loadRoom(spec.initialRoomId);
}

export function close() {
  if (!view) return;
  const v = view;
  view = null;
  try { const s = v.renderer.xr.getSession(); if (s) s.end().catch(() => {}); } catch { /* ignore */ }
  v.renderer.setAnimationLoop(null);
  v.listeners.forEach(([t, ev, fn, o]) => t.removeEventListener(ev, fn, o));
  if (v.mesh) { v.scene.remove(v.mesh); try { v.mesh.dispose(); } catch { /* ignore */ } }
  try { v.renderer.dispose(); v.renderer.forceContextLoss(); } catch { /* ignore */ }
  v.overlay.remove();
  debug.open = false;
  debug.inXr = false;
  if (debug.status !== 'error') debug.status = 'idle';
  debug.roomId = null;
  debug.numSplats = 0;
  if (offerBtn) offerBtn.style.display = '';
  if (current) current.onExit();
}

function addListener(target, ev, fn, opts) {
  target.addEventListener(ev, fn, opts);
  view.listeners.push([target, ev, fn, opts]);
}

function setStatus(text) {
  if (!view) return;
  view.statusEl.classList.remove('wt-error');
  view.statusEl.textContent = text;
  view.statusEl.style.display = text ? '' : 'none';
}

function setStatusError(v, text) {
  debug.status = 'error';
  debug.error = text;
  if (v) {
    v.statusEl.classList.add('wt-error');
    v.statusEl.textContent = text;
    v.statusEl.style.display = '';
  }
}

// ------------------------------------------------------------------
// Rooms
// ------------------------------------------------------------------
async function loadRoom(roomId) {
  if (!view || !current) return;
  const v = view;
  const room = current.spec.rooms.find(r => r.id === roomId) || current.spec.rooms[0];
  const token = ++v.loadToken;
  v.roomSel.value = room.id;
  debug.status = 'loading';
  debug.error = null;
  debug.roomId = room.id;
  debug.numSplats = 0;
  setStatus(`「${room.name}」を読み込み中…`);

  if (v.mesh) {
    v.scene.remove(v.mesh);
    try { v.mesh.dispose(); } catch { /* ignore */ }
    v.mesh = null;
  }

  let mesh;
  try {
    const entry = current.zip.file(room.entry);
    if (!entry) throw new Error(`ZIP内に ${room.entry} がありません`);
    const bytes = await entry.async('uint8array');
    if (view !== v || token !== v.loadToken) return; // closed or superseded
    mesh = new SplatMesh({ fileBytes: bytes, fileName: room.fileName });
    applyRoomTransform(mesh, room);
    v.scene.add(mesh);
    await mesh.initialized;
  } catch (err) {
    if (mesh) { v.scene.remove(mesh); try { mesh.dispose(); } catch { /* ignore */ } }
    if (view !== v || token !== v.loadToken) return;
    const msg = `「${room.name}」を読み込めませんでした: ${err && err.message ? err.message : err}`;
    setStatusError(v, msg);
    console.warn('[Walkthrough]', msg);
    return;
  }
  if (view !== v || token !== v.loadToken) {
    v.scene.remove(mesh); try { mesh.dispose(); } catch { /* ignore */ }
    return;
  }
  v.mesh = mesh;
  v.room = room;
  debug.numSplats = (mesh.packedSplats && mesh.packedSplats.numSplats)
    || (mesh.extSplats && mesh.extSplats.numSplats) || 0;
  placeAtStart(room);
  debug.status = 'ready';
  setStatus('');
}

function applyRoomTransform(mesh, room) {
  const user = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    THREE.MathUtils.degToRad(room.rotationDeg[0]),
    THREE.MathUtils.degToRad(room.rotationDeg[1]),
    THREE.MathUtils.degToRad(room.rotationDeg[2]), 'XYZ'));
  mesh.quaternion.copy(user).multiply(FRAME_QUAT[room.splatFrame] || FRAME_QUAT.opencv);
  mesh.position.set(room.position[0], room.position[1], room.position[2]);
  mesh.scale.setScalar(room.scaleToMetres);
  mesh.updateMatrixWorld(true);
}

function placeAtStart(room) {
  const v = view;
  if (!v) return;
  const spec = current.spec;
  let start = room.start || (room.id === spec.initialRoomId ? spec.start : null);
  if (!start) {
    // No start given: stand in the middle of the splat's bounds, feet at its
    // lowest point. Good enough for a single interior; set "start" for real use.
    let box = null;
    try { box = v.mesh && v.mesh.getBoundingBox(true); } catch { box = null; }
    if (box && !box.isEmpty()) {
      box = box.clone().applyMatrix4(v.mesh.matrixWorld);
      const c = box.getCenter(new THREE.Vector3());
      start = { position: [c.x, box.min.y, c.z], yawDeg: 0 };
    } else {
      start = { position: [0, 0, 0], yawDeg: 0 };
    }
  }
  v.rig.position.set(start.position[0], start.position[1], start.position[2]);
  v.yaw = THREE.MathUtils.degToRad(start.yawDeg || 0);
  v.pitch = 0;
  v.rig.rotation.set(0, v.yaw, 0);
  if (!v.renderer.xr.isPresenting) resetCameraLocal();
  syncDebugPose();
}

function stepRoom(delta) {
  if (!view || !current) return;
  const rooms = current.spec.rooms;
  if (rooms.length < 2) return;
  const i = Math.max(0, rooms.findIndex(r => r.id === debug.roomId));
  loadRoom(rooms[(i + delta + rooms.length) % rooms.length].id);
}

// ------------------------------------------------------------------
// Desktop controls: drag to look, WASD / arrows to walk, Q/E up/down
// ------------------------------------------------------------------
const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);

function resetCameraLocal() {
  const v = view;
  v.camera.position.set(0, current.spec.eyeHeight, 0);
  v.camera.rotation.set(v.pitch, 0, 0, 'YXZ');
}

function wireDesktopControls() {
  const v = view;
  const canvas = v.renderer.domElement;
  addListener(canvas, 'pointerdown', (e) => {
    v.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  addListener(canvas, 'pointermove', (e) => {
    if (!v.drag || v.drag.id !== e.pointerId || v.renderer.xr.isPresenting) return;
    const dx = e.clientX - v.drag.x;
    const dy = e.clientY - v.drag.y;
    v.drag.x = e.clientX; v.drag.y = e.clientY;
    v.yaw += dx * 0.004;
    v.pitch = THREE.MathUtils.clamp(v.pitch + dy * 0.004, -1.45, 1.45);
    v.rig.rotation.y = v.yaw;
    v.camera.rotation.set(v.pitch, 0, 0, 'YXZ');
  });
  const endDrag = (e) => { if (v.drag && v.drag.id === e.pointerId) v.drag = null; };
  addListener(canvas, 'pointerup', endDrag);
  addListener(canvas, 'pointercancel', endDrag);

  // Capture phase on window runs before script.js's document-level shortcut
  // handlers, so walkthrough keys never leak into the panorama viewer.
  addListener(window, 'keydown', (e) => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (MOVE_KEYS.has(e.code)) { v.keys.add(e.code); e.preventDefault(); }
    e.stopPropagation();
  }, true);
  addListener(window, 'keyup', (e) => { v.keys.delete(e.code); e.stopPropagation(); }, true);
  addListener(window, 'blur', () => v.keys.clear());
}

const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function desktopMove(dt) {
  const v = view;
  const k = v.keys;
  if (!k.size) return;
  const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
  const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
  const u = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
  const speed = current.spec.moveSpeed * ((k.has('ShiftLeft') || k.has('ShiftRight')) ? 3 : 1);
  // Yaw-only forward: walking never tilts into the floor/ceiling.
  _fwd.set(-Math.sin(v.yaw), 0, -Math.cos(v.yaw));
  _right.crossVectors(_fwd, _up);
  _move.set(0, 0, 0).addScaledVector(_fwd, f).addScaledVector(_right, s);
  if (_move.lengthSq() > 1) _move.normalize();
  v.rig.position.addScaledVector(_move, speed * dt);
  v.rig.position.y += u * speed * dt;
}

// ------------------------------------------------------------------
// WebXR (Quest 3): left stick walks (head-relative, horizontal), right stick
// snap-turns around the head, A/X next room, B/Y previous room.
// ------------------------------------------------------------------
function wireXr() {
  const v = view;
  const xr = navigator.xr;
  if (!xr || !xr.isSessionSupported) {
    debug.xrSupported = false;
    v.vrBtn.title = 'このブラウザはWebXRに対応していません';
    return;
  }
  xr.isSessionSupported('immersive-vr').then((ok) => {
    debug.xrSupported = !!ok;
    if (view !== v) return;
    v.vrBtn.disabled = !ok;
    if (!ok) v.vrBtn.title = 'この端末ではVR表示を使えません';
  }).catch(() => { debug.xrSupported = false; });

  v.vrBtn.addEventListener('click', async () => {
    if (v.renderer.xr.isPresenting) { v.renderer.xr.getSession()?.end(); return; }
    try {
      const session = await xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor'],
      });
      session.addEventListener('end', () => {
        debug.inXr = false;
        if (view !== v) return;
        v.vrBtn.textContent = 'VRで歩く';
        resetCameraLocal();
        syncDebugPose();
      });
      await v.renderer.xr.setSession(session);
      debug.inXr = true;
      v.vrBtn.textContent = 'VRを終える';
      // In XR the headset supplies pitch and eye height; keep only yaw on the rig.
      v.pitch = 0;
    } catch (err) {
      current.notify(`VRを開始できませんでした: ${err && err.message ? err.message : err}`);
    }
  });
}

const _head = new THREE.Vector3();
const _offset = new THREE.Vector3();

function xrUpdate(dt) {
  const v = view;
  const session = v.renderer.xr.getSession();
  if (!session) return;
  const xrCam = v.renderer.xr.getCamera();
  let moveX = 0; let moveY = 0; let turnX = 0; let fast = false;
  const pressed = {};
  for (const src of session.inputSources) {
    const gp = src.gamepad;
    if (!gp) continue;
    const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] || 0, gp.axes[1] || 0];
    if (src.handedness === 'left') { moveX = ax[0]; moveY = ax[1]; }
    else if (src.handedness === 'right') { turnX = ax[0]; }
    if (gp.buttons[0] && gp.buttons[0].pressed) fast = true; // trigger: faster
    const a = gp.buttons[4] && gp.buttons[4].pressed; // A (right) / X (left)
    const b = gp.buttons[5] && gp.buttons[5].pressed; // B (right) / Y (left)
    pressed[`${src.handedness}-next`] = !!a;
    pressed[`${src.handedness}-prev`] = !!b;
  }

  // Walk
  const dead = 0.15;
  if (Math.abs(moveX) > dead || Math.abs(moveY) > dead) {
    xrCam.getWorldDirection(_fwd);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, -1);
    _fwd.normalize();
    _right.crossVectors(_fwd, _up);
    _move.set(0, 0, 0).addScaledVector(_fwd, -moveY).addScaledVector(_right, moveX);
    if (_move.lengthSq() > 1) _move.normalize();
    v.rig.position.addScaledVector(_move, current.spec.moveSpeed * (fast ? 2.5 : 1) * dt);
  }

  // Snap turn around the head, so the view doesn't swing sideways.
  const pads = v.xrPads;
  if (pads.snapArmed && Math.abs(turnX) > 0.6) {
    pads.snapArmed = false;
    const angle = THREE.MathUtils.degToRad(current.spec.snapTurnDeg) * (turnX > 0 ? -1 : 1);
    _head.setFromMatrixPosition(xrCam.matrixWorld);
    _offset.copy(v.rig.position).sub(_head).applyAxisAngle(_up, angle);
    v.rig.position.set(_head.x + _offset.x, v.rig.position.y, _head.z + _offset.z);
    v.yaw += angle;
    v.rig.rotation.y = v.yaw;
  } else if (Math.abs(turnX) < 0.3) {
    pads.snapArmed = true;
  }

  // Room cycling on button press edges.
  for (const key of Object.keys(pressed)) {
    if (pressed[key] && !pads.buttons[key]) stepRoom(key.endsWith('next') ? 1 : -1);
    pads.buttons[key] = pressed[key];
  }
}

function syncDebugPose() {
  if (!view) return;
  const p = view.rig.position;
  debug.rig = [p.x, p.y, p.z];
  debug.yawDeg = THREE.MathUtils.radToDeg(view.yaw);
}

function tick() {
  const v = view;
  if (!v) return;
  const dt = Math.min(v.clock.getDelta(), 0.1);
  if (v.renderer.xr.isPresenting) xrUpdate(dt);
  else desktopMove(dt);
  syncDebugPose();
  v.renderer.render(v.scene, v.camera);
}
