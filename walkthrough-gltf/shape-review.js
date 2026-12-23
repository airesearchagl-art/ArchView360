// ArchView360 — shape review mode (形状確認モード) for walkthrough-gltf.
//
// A glb without baked lighting, made by skp-html-converter, carries
// scene.extras.shc (format "shc-model/1": members, levels, reference points,
// spaces, changes). Only such a glb enters this mode; every other glb keeps the
// baked walkthrough exactly as before.
//
// The host (app.js) still does the loading, the floor list, blocking of
// external uris, walking and VR. This file adds what a shape check needs: view
// from outside, categories on/off, section planes, picking a member, spaces,
// and what changed since the previous version.
//
// The same file is bundled into the offline package, where the page is opened
// by double click (file:). It makes no request of its own.
//
// Coordinates: the glb is in metres, y up. The model's own coordinates (shown
// to the user) are SketchUp's: mm, z up. x = X, y = Z, z = -Y.

import * as THREE from 'three';

const FORMAT = 'shc-model/1';
const CHANGE = { 追加: 0x16a34a, 寸法: 0xea580c, 移動: 0x2563eb, 属性: 0x9333ea, 材質: 0x9333ea, 削除: 0xdc2626 };
const PICK = 0xffc400;
const CUT = 0x4b2e2e;

const toWorld = (p, t = new THREE.Vector3()) => t.set(p[0] / 1000, p[2] / 1000, -p[1] / 1000);
const mm = (v) => Math.round(v).toLocaleString('ja-JP');

export const shapeInfo = (gltf) => {
  const s = gltf.scene.userData && gltf.scene.userData.shc;
  return s && s.format === FORMAT ? s : null;
};

const CSS = `
#sr { position: fixed; top: 52px; right: 8px; bottom: 8px; width: 272px; z-index: 2; overflow: auto; font-size: 13px;
  background: rgba(17,20,26,.88); border: 1px solid rgba(255,255,255,.16); border-radius: 8px; padding: 10px 12px; line-height: 1.6; }
#sr[hidden] { display: none; }
#sr h2 { font-size: 12px; margin: 12px 0 4px; color: #a9b4c4; font-weight: 600; }
#sr h2:first-child { margin-top: 0; }
#sr label { display: flex; gap: 6px; align-items: center; cursor: pointer; }
#sr label span { flex: 1; }
#sr .sr-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
#sr button, #sr input[type=text], #sr select { font: inherit; padding: 4px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,.3); background: #1b2230; color: #fff; }
#sr button { cursor: pointer; }
#sr button[aria-pressed=true] { background: #2563eb; border-color: #2563eb; }
#sr input[type=text] { width: 100%; box-sizing: border-box; }
#sr input[type=range] { flex: 1; min-width: 90px; }
#sr :focus-visible { outline: 2px solid #93c5fd; outline-offset: 1px; }
#sr .sr-key { display: inline-block; width: 10px; height: 10px; border-radius: 2px; flex: none; }
#sr dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; margin: 4px 0; }
#sr dt { color: #a9b4c4; } #sr dd { margin: 0; overflow-wrap: anywhere; }
#sr .sr-num { color: #a9b4c4; font-variant-numeric: tabular-nums; }
#sr .sr-note { color: #ffd27a; margin: 0 0 6px; }
#sr ul { margin: 0; padding: 0; list-style: none; }
#sr li button { width: 100%; text-align: left; margin: 2px 0; }
body.sr-on #gw-help { display: none; }
body.sr-on #gw-stats { max-width: calc(100% - 310px); }
@media (max-width: 640px) { #sr { top: auto; left: 8px; width: auto; height: 38vh; } body.sr-on #gw-stats { display: none; } }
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

// host = { scene, canvas, renderer, walkCamera, floors(), current(), parse(buf), addToModel(group), rescan(), reload(), message(text), xrActive() }
export function createShapeReview(host) {
  const { scene, canvas, renderer } = host;
  const cam = new THREE.PerspectiveCamera(45, 1, 0.05, 2000);
  const orbit = { target: new THREE.Vector3(), yaw: 0.7, pitch: 0.6, dist: 20 };
  const lights = new THREE.Group();
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(0.5, 1, 0.8);
  lights.add(new THREE.HemisphereLight(0xffffff, 0x8a8f98, 2.0), sun);
  const extra = new THREE.Group();   // highlight, changes, spaces: rebuilt when needed
  const uCut = { value: 0 };
  const planes = [new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];
  let on = false;
  let walking = false;
  let parts = [];                    // [{ info, root }] one per shown level
  let selected = null;               // { part, index } or { space }
  let panel = null;
  const materials = new Map();
  // Kept while switching floors.
  const view = { hidden: new Set(), section: [null, null, null], flip: [false, false, false], edges: true, spaces: false, changes: false, all: false };
  let fresh = true;
  let refit = false;                 // set when all floors are shown or hidden
  const seenReference = new Set();   // reference points start hidden

  // ---- materials: lit, with the inside of a cut solid shown in one flat colour
  function material(src) {
    if (materials.has(src)) return materials.get(src);
    const m = new THREE.MeshLambertMaterial({ color: src.color, map: src.map || null, side: THREE.DoubleSide,
      transparent: src.transparent, opacity: src.opacity, depthWrite: !src.transparent, clippingPlanes: active(),
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    if (!src.transparent) {
      m.onBeforeCompile = (s) => {
        s.uniforms.uCut = uCut;
        s.uniforms.uCutColor = { value: new THREE.Color(CUT) };
        s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uCut;\nuniform vec3 uCutColor;\nvoid main() {')
          .replace('#include <tonemapping_fragment>', 'if (uCut > 0.5 && !gl_FrontFacing) gl_FragColor = vec4(uCutColor, 1.0);\n#include <tonemapping_fragment>');
      };
    }
    src.dispose();
    materials.set(src, m);
    return m;
  }

  const active = () => planes.filter((_, i) => view.section[i] !== null);
  function applySection() {
    const N = [[-1, 0, 0], [0, 0, 1], [0, -1, 0]]; // keep the smaller side of X, Y, Z (model axes)
    planes.forEach((p, i) => {
      if (view.section[i] === null) return;
      p.normal.fromArray(N[i]); p.constant = view.section[i] / 1000;
      if (view.flip[i]) p.negate();
    });
    const list = active();
    uCut.value = list.length ? 1 : 0;
    renderer.localClippingEnabled = list.length > 0;
    const set = (m) => { m.clippingPlanes = list; m.needsUpdate = true; };
    for (const m of materials.values()) set(m);
    for (const p of parts) p.root.traverse((o) => { if (o.isLineSegments) set(o.material); });
    extra.traverse((o) => { if (o.material && !o.isSprite) set(o.material); });
  }

  // ---- attach / detach
  function attach(info, root) {
    if (!on) { scene.add(lights, extra); on = true; }
    addPart(info, root);
    if (fresh) {
      walking = false; fit([1, 0.75, 1]); fresh = false;
    }
    if (refit) { fit(); refit = false; }
    refresh();
  }

  function addPart(info, root) {
    parts.push({ info, root });
    for (const m of info.members) {
      if (m.reference && !seenReference.has(m.category)) { seenReference.add(m.category); view.hidden.add(m.category); }
    }
    root.traverse((o) => {
      if (o.isLineSegments) { o.material.dispose(); o.material = new THREE.LineBasicMaterial({ color: 0x20242b, transparent: true, opacity: 0.55 }); }
    });
  }

  // The host is about to free the model.
  function detach() {
    clear(extra);
    for (const p of parts) p.root.traverse((o) => { if (o.isLineSegments) { o.geometry.dispose(); o.material.dispose(); } });
    parts = []; selected = null; materials.clear();
    if (on) { scene.remove(lights, extra); on = false; renderer.localClippingEnabled = false; }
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
        g.add(m);
      }
    }
    return g.children.slice();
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

  function rebuild() {
    clear(extra);
    for (const p of parts) {
      p.root.traverse((o) => {
        if (o.userData.category === undefined) return;
        o.visible = !view.hidden.has(o.userData.category) && (!o.userData.edges || view.edges);
      });
      if (view.changes) {
        p.info.members.forEach((m, i) => {
          if (m.change && !view.hidden.has(m.category)) extra.add(...memberMesh(p, i, overlay(CHANGE[m.change[0]], 0.6)));
        });
        for (const r of p.info.removed) {
          const [a, b] = r.bbox_mm.map((q) => toWorld(q));
          const box = new THREE.Box3().setFromPoints([a, b]);
          const h = new THREE.Mesh(new THREE.BoxGeometry(...box.getSize(new THREE.Vector3()).toArray()), overlay(CHANGE.削除, 0.35));
          box.getCenter(h.position);
          extra.add(h);
        }
      }
      if (view.spaces) p.info.spaces.forEach((s, n) => extra.add(...spaceMeshes(s, n)));
    }
    if (selected && selected.part) extra.add(...memberMesh(selected.part, selected.index, overlay(PICK, 0.65)));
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
  function pickRay() {
    const hits = [];
    for (const p of parts) for (const o of meshesOf(p)) if (o.visible) hits.push(...ray.intersectObject(o, false).map((h) => ({ ...h, part: p })));
    hits.sort((a, b) => a.distance - b.distance);
    const list = active();
    const h = hits.find((x) => list.every((pl) => pl.distanceToPoint(x.point) >= -1e-6));
    if (!h) return null;
    return { part: h.part, index: Math.round(h.object.geometry.attributes._member.getX(h.face.a)), point: h.point };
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
        const index = part.info.members.findIndex((m) => (exact ? m.id.toLowerCase() === t : m.id.toLowerCase().includes(t)));
        if (index >= 0) return { part, index };
      }
    }
    return null;
  }

  // ---- view from outside
  const camera = () => (walking || host.xrActive() ? host.walkCamera : cam);
  function place() {
    const cp = Math.cos(orbit.pitch);
    cam.position.set(Math.sin(orbit.yaw) * cp, Math.sin(orbit.pitch), Math.cos(orbit.yaw) * cp).multiplyScalar(orbit.dist).add(orbit.target);
    cam.up.set(0, 1, 0);
    if (cp < 1e-3) cam.up.set(-Math.sin(orbit.yaw), 0, -Math.cos(orbit.yaw)); // straight down: north stays up
    cam.near = Math.max(0.02, orbit.dist / 1000); cam.far = orbit.dist * 20 + 200;
    cam.aspect = (canvas.clientWidth || window.innerWidth) / (canvas.clientHeight || window.innerHeight);
    cam.updateProjectionMatrix();
    cam.lookAt(orbit.target);
  }
  function bounds() {
    const b = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const p of parts) for (const m of p.info.members) if (!m.reference) for (const q of m.bbox_mm) b.expandByPoint(toWorld(q, v));
    return b;
  }
  function fit(dir) {
    const b = bounds();
    if (b.isEmpty()) return;
    b.getCenter(orbit.target);
    const r = b.getSize(new THREE.Vector3()).length() / 2;
    orbit.dist = Math.max(1, r / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2)));
    if (dir) {
      orbit.yaw = Math.atan2(dir[0], dir[2]);
      orbit.pitch = Math.atan2(dir[1], Math.hypot(dir[0], dir[2]));
    }
    place();
  }

  const touches = new Map();
  let press = null;
  const orbiting = () => on && !walking && !host.xrActive();
  function pan(dx, dy) {
    const k = (2 * orbit.dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / (canvas.clientHeight || window.innerHeight);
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
      if (before > 1 && after > 1) orbit.dist = THREE.MathUtils.clamp(orbit.dist * (before / after), 0.2, 1500);
      pan(dx / 2, dy / 2);
    } else if (t.pan) pan(dx, dy);
    else { orbit.yaw -= dx * 0.006; orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + dy * 0.006, -Math.PI / 2, Math.PI / 2); }
    t.x = e.clientX; t.y = e.clientY;
    place();
  });
  const release = (e) => {
    touches.delete(e.pointerId);
    if (on && press && !press.moved && e.type === 'pointerup' && e.button === 0) select(pickAt(e.clientX, e.clientY));
    press = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('contextmenu', (e) => { if (on) e.preventDefault(); });
  canvas.addEventListener('wheel', (e) => {
    if (!orbiting()) return;
    e.preventDefault();
    orbit.dist = THREE.MathUtils.clamp(orbit.dist * Math.exp(Math.sign(e.deltaY) * 0.12), 0.2, 1500);
    place();
  }, { passive: false });

  // ---- panel
  const categories = () => {
    const c = new Map();
    for (const p of parts) for (const m of p.info.members) c.set(m.category, (c.get(m.category) || 0) + 1);
    return [...c].sort((a, b) => a[0].localeCompare(b[0], 'ja'));
  };
  const check = (label, checked, change, ...more) => el('label', {}, el('input', { type: 'checkbox', checked, on: { change: (e) => { change(e.target.checked); refresh(); } } }), el('span', {}, label), ...more);

  function details() {
    if (!selected) return [el('div', { className: 'sr-num' }, 'モデルを押すと、部材の情報が出ます。')];
    const row = (k, v) => [el('dt', {}, k), el('dd', {}, String(v))];
    if (selected.space) {
      const s = selected.space;
      return [el('dl', {}, ...row('空間', s.name), ...row('ID', s.id), ...row('階', s.level), ...row('面積', `${s.area_m2.toFixed(2)} ㎡`),
        ...row('高さ', `${mm(s.z_mm[0])}〜${mm(s.z_mm[1])}`), ...Object.entries(s.attrs || {}).flatMap(([k, v]) => row(k, v)))];
    }
    const m = selected.part.info.members[selected.index];
    const [a, b] = m.bbox_mm;
    const A = { spec: '仕様', finish: '仕上' };
    return [el('dl', {}, ...row('ID', m.id), ...(m.name ? row('名前', m.name) : []), ...row('部位', m.category), ...row('階', m.level),
      ...Object.entries(m.attrs || {}).flatMap(([k, v]) => row(A[k] || k, v)),
      ...row('外形mm', `${[0, 1, 2].map((i) => mm(b[i] - a[i])).join(' × ')}（X×Y×Z）`),
      ...row('位置mm', `X ${mm(a[0])}　Y ${mm(a[1])}　Z ${mm(a[2])}`), ...(m.change ? row('変更', m.change.join('・')) : []))];
  }

  function refresh() {
    if (!on) return;
    rebuild();
    if (!panel) { document.head.append(el('style', { textContent: CSS })); panel = el('div', { id: 'sr', role: 'region', 'aria-label': '形状確認' }); document.body.append(panel); }
    const keep = panel.scrollTop;
    const focus = document.activeElement && panel.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    panel.hidden = false;
    document.body.classList.add('sr-on');
    const info = parts[0].info;
    const members = parts.flatMap((p) => p.info.members.filter((m) => !m.reference));
    const b = bounds();
    const range = [[b.min.x, b.max.x], [-b.max.z, -b.min.z], [b.min.y, b.max.y]].map((r) => r.map((v) => Math.round(v * 1000)));
    const changed = info.previous_version ? parts.flatMap((p) => [...p.info.members.filter((m) => m.change).map((m) => m.change[0]), ...p.info.removed.map(() => '削除')]) : [];
    const views = [['全体', [1, 0.75, 1]], ['上', [0, 1, 0]], ['南', [0, 0, 1]], ['北', [0, 0, -1]], ['東', [1, 0, 0]], ['西', [-1, 0, 0]]];
    panel.replaceChildren(
      el('p', { className: 'sr-note' }, '確認用の表示です。設計原本ではありません。'),
      el('h2', {}, '選んだもの'), ...details(),
      el('h2', {}, '見る向き'),
      el('div', { className: 'sr-row' }, ...views.map(([t, d]) => el('button', { type: 'button', on: { click: () => { walking = false; fit(d); refresh(); } } }, t)),
        el('button', { type: 'button', 'aria-pressed': String(walking), on: { click: () => { walking = !walking; refresh(); } } }, '中を歩く')),
      ...(host.floors().length > 1 ? [check('全部の階を重ねる', view.all, (v) => { view.all = v; refit = true; host.reload(); })] : []),
      check('輪郭線', view.edges, (v) => { view.edges = v; }),
      el('h2', {}, `部位（${members.length}部材）`),
      ...categories().map(([c, n]) => check(c, !view.hidden.has(c), (v) => { if (v) view.hidden.delete(c); else view.hidden.add(c); }, el('span', { className: 'sr-num', style: 'flex:none' }, String(n)))),
      el('h2', {}, '断面（mm）'),
      ...['X', 'Y', 'Z'].map((ax, i) => {
        const cut = view.section[i] !== null;
        const val = el('span', { className: 'sr-num' }, cut ? mm(view.section[i]) : 'なし');
        return el('div', { className: 'sr-row' },
          el('button', { type: 'button', 'aria-pressed': String(cut), on: { click: () => { view.section[i] = cut ? null : Math.round((range[i][0] + range[i][1]) / 2); refresh(); } } }, ax),
          el('input', { type: 'range', min: range[i][0] - 10, max: range[i][1] + 10, step: 10, value: cut ? view.section[i] : range[i][1], disabled: !cut, 'aria-label': `${ax}の断面`, 'data-k': `s${i}`,
            on: { input: (e) => { view.section[i] = Number(e.target.value); val.textContent = mm(view.section[i]); applySection(); } } }),
          val, el('button', { type: 'button', disabled: !cut, 'aria-label': `${ax}の残す側を入れ替える`, on: { click: () => { view.flip[i] = !view.flip[i]; refresh(); } } }, '⇄'));
      }),
      ...(parts.some((p) => p.info.spaces.length) ? [el('h2', {}, '空間'), check('空間を重ねる', view.spaces, (v) => { view.spaces = v; if (!v && selected && selected.space) selected = null; }),
        ...(view.spaces ? [el('ul', {}, ...parts.flatMap((p) => p.info.spaces).map((s) => el('li', {}, el('button', { type: 'button', 'aria-pressed': String(!!selected && selected.space === s), on: { click: () => select({ space: s }) } }, `${s.id}　${s.name}`))))] : [])] : []),
      ...(info.previous_version ? [el('h2', {}, `前の版との違い（この表示で${changed.length}件）`), check('色分けする', view.changes, (v) => { view.changes = v; }),
        ...[...new Set(changed)].map((k) => el('div', { className: 'sr-row' }, el('span', { className: 'sr-key', style: `background:#${CHANGE[k].toString(16).padStart(6, '0')}` }), `${k} ${changed.filter((c) => c === k).length}`))] : []),
      el('h2', {}, 'IDで探す'),
      el('input', { type: 'text', placeholder: '例：C-111', 'aria-label': '部材のID', 'data-k': 'id', on: { keydown: (e) => { if (e.key !== 'Enter') return; const f = find(e.target.value); if (f) select(f); else host.message('この表示の中に、そのIDはありません。'); } } }),
      el('h2', {}, 'この版'),
      el('dl', {}, el('dt', {}, '版'), el('dd', {}, info.version), el('dt', {}, '元のSKP'), el('dd', {}, `${info.source_sha256.slice(0, 12)}…（SHA-256）`),
        ...(info.previous_version ? [el('dt', {}, '前の版'), el('dd', {}, info.previous_version)] : [])),
      ...(host.selfCheck ? [el('button', { type: 'button', on: { click: host.selfCheck } }, '自己点検（結果を保存）')] : []),
    );
    panel.scrollTop = keep;
    if (focus) panel.querySelector(`[data-k="${focus}"]`)?.focus();
  }

  place();
  return {
    material, attach, detach, camera, orbiting, addPart,
    get active() { return on; },
    get walking() { return walking; },
    get all() { return view.all; },
    resize: place,
    // for tests and the self check
    api: {
      state: () => ({ on, walking, levels: parts.map((p) => p.info.level), members: parts.flatMap((p) => p.info.members.map((m) => m.id)), hidden: [...view.hidden], section: view.section.slice(),
        visible: parts.flatMap((p) => { const s = new Set(); for (const o of meshesOf(p)) if (o.visible) for (const r of o.userData.ranges) s.add(p.info.members[r[0]].id); return [...s]; }),
        selected: selected && (selected.space ? selected.space.id : selected.part.info.members[selected.index].id), overlays: extra.children.length }),
      // drawn boxes in the model's mm: the picked member, the spaces
      boxes: () => extra.children.filter((o) => o.isMesh).map((o) => { const b = drawnBox(o); return { space: o.userData.space && o.userData.space.id, min: [b.min.x, -b.max.z, b.min.y].map((v) => v * 1000), max: [b.max.x, -b.min.z, b.max.y].map((v) => v * 1000) }; }),
      set(o) { for (const [k, v] of Object.entries(o)) if (k === 'hidden') view.hidden = new Set(v); else if (k === 'walking') walking = v; else view[k] = v; refresh(); },
      ray(from, to) { toWorld(from, ray.ray.origin); ray.ray.direction.copy(toWorld(to)).sub(ray.ray.origin).normalize(); ray.near = 0; ray.far = Infinity; const h = pickRay(); if (h) select(h); return h && { id: h.part.info.members[h.index].id, point_mm: [h.point.x * 1000, -h.point.z * 1000, h.point.y * 1000] }; },
      find: (t) => { const f = find(t); if (f) select(f); return !!f; }, pickAt, select, fit, orbit, place, camera,
    },
  };
}
