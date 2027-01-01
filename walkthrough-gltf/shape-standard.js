// ArchView360 — reads a plain glb (SketchUp's own export, no baked light, no
// skp-html-converter mark) for the shape review mode.
//
// The shape review (shape-review.js) wants members, categories and floors. A
// glb written by skp-html-converter carries them; a plain glb does not. They
// are worked out here from what a plain glb does have:
//   member    a node with its own faces (a SketchUp group or component)
//   category  the name of the group at some depth of the nesting, or the material
//   floor     the height of large level surfaces that one can stand on
// All three are guesses: the user can change the last two in the panel.
//
// SketchUp writes one primitive and one material per face, so a building easily
// has 100,000 of them. They are read straight from the file and merged into a
// few meshes; three.js never sees the single faces.
//
// Everything happens in memory. This file makes no request of its own.
//
// Coordinates: glTF is in metres, y up. Shown to the user: mm, Z up
// (X = x, Y = -z, Z = y), which are SketchUp's own axes.

import * as THREE from 'three';
import { readCompare, rulesOf } from './shape-compare.js';

const LIMIT = { triangles: 6e6, edges: 1.5e6, categories: 60 };
const STRENGTH = 'KHR_materials_emissive_strength';
const SPEC_GLOSS = 'KHR_materials_pbrSpecularGlossiness'; // SketchUp 2026 writes it; three.js no longer reads it
const CREASE = 0.94;            // faces that meet at more than about 20 degrees get a line
const NO_NAME = '名前なし';
const OTHERS = 'そのほか';

// This reader does not take the glb (compressed, too large...). The walkthrough still may.
// A broken file is a plain Error.
export class NotReadable extends Error {}

// ---------------------------------------------------------------- file
// The JSON part of a glb, or null when it is not one. Read once per file: it can be
// most of the file, since SketchUp may describe every face there.
const peeked = new WeakMap();
export function peek(buffer) {
  if (!buffer) return null;
  if (!peeked.has(buffer)) peeked.set(buffer, readJson(buffer));
  return peeked.get(buffer);
}
function readJson(buffer) {
  if (buffer.byteLength < 20) return null;
  const v = new DataView(buffer);
  if (v.getUint32(0, true) !== 0x46546c67 || v.getUint32(4, true) !== 2 || v.getUint32(16, true) !== 0x4e4f534a) return null;
  const n = v.getUint32(12, true);
  if (20 + n > buffer.byteLength) return null;
  try { return JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, n))); } catch { return null; }
}
// The same for a file that is not opened yet, without reading the rest of it.
export async function peekFile(file) {
  const v = new DataView(await file.slice(0, 20).arrayBuffer());
  if (v.byteLength < 20 || v.getUint32(0, true) !== 0x46546c67) return null;
  const end = 20 + v.getUint32(12, true);
  return end > file.size ? null : readJson(await file.slice(0, end).arrayBuffer());
}
// Triangles that will be drawn: a mesh counts once for every node that places it, so
// this can be many times what the size of the file suggests. undefined when not told.
export function placedTriangles(json) {
  if (!json) return undefined;
  const own = (json.meshes || []).map((m) => m.primitives.reduce((s, p) => {
    const n = json.accessors[p.indices ?? p.attributes.POSITION].count; const mode = p.mode ?? 4;
    return s + (mode === 4 ? Math.floor(n / 3) : mode > 4 ? Math.max(0, n - 2) : 0);
  }, 0));
  let sum = 0; const seen = new Set(); const put = optionWeights(json); const todo = [...(sceneOf(json).nodes || [])];
  while (todo.length) {
    const i = todo.pop(); if (seen.has(i)) continue; seen.add(i);
    const node = json.nodes[i]; if (node.mesh !== undefined && !put.add(node, own[node.mesh])) sum += own[node.mesh];
    for (const c of node.children || []) todo.push(c);
  }
  return sum + put.most();
}
// Of the design options (shape-compare.js) only one per item is drawn at a time: each item counts
// with its heaviest option. A node of several items counts with the first it names, so the sum is
// never less than what any choice draws.
function optionWeights(json) {
  const said = readCompare(sceneOf(json).extras); const items = said && said.items; const by = new Map();
  return {
    add(node, n) {
      const rule = items && node.extras?.compare !== undefined && rulesOf(node.extras.compare, items)?.[0];
      if (!rule) return false;
      if (!by.has(rule[0])) by.set(rule[0], new Map());
      for (const o of new Set(rule[1])) by.get(rule[0]).set(o, (by.get(rule[0]).get(o) || 0) + n);
      return true;
    },
    most: () => [...by.values()].reduce((s, m) => s + Math.max(...m.values()), 0),
  };
}
const sceneOf = (json) => (json.scenes || [])[json.scene || 0] || {};
export const isMarked = (json) => !!(json && sceneOf(json).extras && sceneOf(json).extras.shc);
// The floor that a marked glb says it is, with its height (mm) and the conversion it comes from; null when it says none.
export function floorOf(json) {
  const s = isMarked(json) ? sceneOf(json).extras.shc : null;
  if (!s || typeof s.level !== 'string' || !s.level.trim()) return null;
  const levels = Array.isArray(s.levels) ? s.levels : []; const own = levels.find((l) => l && l.id === s.level);
  return { id: s.level, z: own && Number.isFinite(own.fl_mm) ? own.fl_mm : undefined, set: s.version ? `${s.version} ${JSON.stringify(levels.map((l) => l && [l.id, l.fl_mm]))}` : undefined };
}
// Written by SketchUp itself (or by an exporter made for it), as the file says. SketchUp 26.2
// leaves the writing to a built-in exporter that only names itself: "SimLab GLTF".
const generator = (json) => clean(json && json.asset && json.asset.generator);
const isSimLab = (json) => /^simlab gltf\b/i.test(generator(json));
export const isSketchUp = (json) => /sketch\s*up/i.test(generator(json)) || isSimLab(json);

const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function reader(json, buffer) {
  let at = 20 + new DataView(buffer).getUint32(12, true); at += (4 - (at % 4)) % 4;
  const bin = at + 8 <= buffer.byteLength ? { start: at + 8, length: new DataView(buffer).getUint32(at, true) } : null;
  const cache = new Map();
  const view = (i) => {
    const b = json.bufferViews[i];
    if (!bin || (json.buffers[b.buffer] || {}).uri) throw new Error('データが1つのファイルにまとまっていません');
    const start = bin.start + (b.byteOffset || 0);
    if (start + b.byteLength > buffer.byteLength) throw new Error('ファイルが途中で切れています');
    return { start, length: b.byteLength, stride: b.byteStride || 0 };
  };
  // -> a typed array without gaps; floats when the accessor is normalized
  const accessor = (i) => {
    if (cache.has(i)) return cache.get(i);
    const a = json.accessors[i]; const T = TYPES[a.componentType]; const n = SIZE[a.type];
    if (!T || !n || a.sparse) throw new NotReadable('対応していない形のデータです');
    let out;
    if (a.bufferView === undefined) out = new T(a.count * n);
    else {
      const v = view(a.bufferView); const start = v.start + (a.byteOffset || 0); const step = v.stride || T.BYTES_PER_ELEMENT * n;
      if ((a.byteOffset || 0) + step * (a.count - 1) + T.BYTES_PER_ELEMENT * n > v.length) throw new Error('ファイルの中の長さが合いません');
      if (step === T.BYTES_PER_ELEMENT * n && start % T.BYTES_PER_ELEMENT === 0) out = new T(buffer, start, a.count * n);
      else {
        out = new T(a.count * n); const src = new DataView(buffer); const b = T.BYTES_PER_ELEMENT;
        const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
        for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = src[get](start + k * step + c * b, true);
      }
    }
    if (a.normalized && T !== Float32Array) { const top = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType]; out = Float32Array.from(out, (x) => Math.max(x / top, -1)); }
    cache.set(i, out);
    return out;
  };
  return { view, accessor };
}

// ---------------------------------------------------------------- names
// SketchUp writes a number for a group without a name, and "Root Node" on top.
const GENERIC = /^(?:root(?: node)?|scene|model|untitled|mesh|node|geom(?:etry)?|geom3d|group|component|グループ|コンポーネント|構成要素)?[\s_#.\-]*\d*$/i;
const clean = (s) => String(s || '').normalize('NFKC').trim();
const named = (s) => !GENERIC.test(clean(s));
// A group per floor ("1F", "B1階", "RF") says where, not what.
const FLOOR = /^(?:B?\d{1,3}|M\d?|P?R|PH\d?)\s*(?:F|FL|階)(?:[^A-Za-z]|$)|^屋上|^屋根階/i;
// "壁#12", "壁-03", "壁 (3)" -> "壁": copies of one thing get one name
const family = (s) => clean(s).replace(/[\s_#.\-・]*[(]?\d+[)]?$/, '').trim() || clean(s);

// ---------------------------------------------------------------- parts
// Walks the nodes: one part per group or component that has faces of its own.
function collect(json) {
  const parts = []; const nodes = json.nodes || [];
  const M = new THREE.Matrix4(); const Q = new THREE.Quaternion(); const P = new THREE.Vector3(); const S = new THREE.Vector3();
  const local = (n) => {
    if (n.matrix) return M.fromArray(n.matrix).clone();
    return M.compose(P.fromArray(n.translation || [0, 0, 0]), Q.fromArray(n.rotation || [0, 0, 0, 1]), S.fromArray(n.scale || [1, 1, 1])).clone();
  };
  const solid = (n) => n.mesh !== undefined && json.meshes[n.mesh].primitives.some((p) => (p.mode ?? 4) === 4 && p.attributes.POSITION !== undefined);
  let lines = 0;
  // SimLab: everything is inside one more wrapper ("Assembly-134"); the faces of a group are on leaves
  // below it, "Geom3D_" and its name, one per material; and the second and later of one name end in "_1".
  const sim = isSimLab(json); const all = new Set(nodes.map((n) => clean(n.name)));
  const nameOf = (n) => { const s = faces(n) ? '' : clean(n.name); const one = s.replace(/_1$/, ''); return sim && one !== s && all.has(one) ? one : s; };
  const faces = (n) => sim && /^geom3d(?:_|$)/i.test(clean(n.name)) && !(n.children || []).length;
  const stack = [...(sceneOf(json).nodes || nodes.map((_, i) => i))].reverse().map((i) => ({ i, up: new THREE.Matrix4(), trail: [], depth: 0 }));
  while (stack.length) {
    const { i, up, trail, depth } = stack.pop(); const n = nodes[i];
    if (!n || depth > 200) continue;
    const m = up.clone().multiply(local(n));
    const kids = n.children || [];
    // The wrapper on top (axes and unit) is not a group of the model.
    const wrapper = kids.length > 0 && ((depth === 0 && (sceneOf(json).nodes || []).length === 1 && !named(n.name)) || (sim && depth <= 1 && !trail.length && /^assembly-\d+$/i.test(clean(n.name))));
    const here = wrapper ? trail : [...trail, { node: i, name: nameOf(n) }];
    if (solid(n)) parts.push({ meshes: [n.mesh], matrix: m, trail: here });
    if (n.mesh !== undefined) lines += json.meshes[n.mesh].primitives.filter((p) => p.mode === 1 || p.mode === 3).length;
    // A nameless leaf that only holds the faces of the group above belongs to that group.
    const plain = kids.filter((k) => nodes[k] && solid(nodes[k]) && !(nodes[k].children || []).length && (faces(nodes[k]) || !named(nodes[k].name)));
    const place = (k) => local(nodes[k]).elements.join();
    const holders = solid(n) || wrapper || !plain.length ? [] : plain.length === 1 ? plain : plain.filter((k) => faces(nodes[k]) && place(k) === place(plain[0]));
    if (holders.length) parts.push({ meshes: holders.map((k) => nodes[k].mesh), matrix: m.clone().multiply(local(nodes[holders[0]])), trail: here });
    for (const k of [...kids].reverse()) if (!holders.includes(k)) stack.push({ i: k, up: m, trail: here, depth: depth + 1 });
  }
  return { parts, lines };
}

// ---------------------------------------------------------------- materials
// SketchUp has written colours as they are on screen (n/255) where glTF asks for
// linear light. Told by the numbers: all of them are whole 255ths.
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
function screenColours(list) {
  const v = list.flatMap((c) => c.slice(0, 3)).filter((x) => x > 0 && x < 1);
  return v.length > 0 && v.every((x) => Math.abs(x * 255 - Math.round(x * 255)) < 1e-4);
}
function materialsOf(json) {
  const own = isSketchUp(json);
  const plain = (json.materials || []).map((m) => {
    const old = m.extensions && m.extensions[SPEC_GLOSS]; const p = m.pbrMetallicRoughness || {};
    const colour = (old ? old.diffuseFactor : p.baseColorFactor) || [1, 1, 1, 1];
    const map = (old && old.diffuseTexture) || p.baseColorTexture;
    const shine = (m.emissiveFactor || []).some((x) => x > 0) ? { emissiveFactor: m.emissiveFactor, ...(m.emissiveTexture ? { emissiveTexture: m.emissiveTexture } : {}), ...(m.extensions?.[STRENGTH] ? { extensions: { [STRENGTH]: m.extensions[STRENGTH] } } : {}) } : null; // a lamp
    // SketchUp shows a picture as clear as its pixels are, whatever the file says: "MASK" (cut out
    // where less than half solid) or nothing at all. BLEND: the shape review looks at the pixels.
    return { colour: [...colour, 1].slice(0, 4), map, ...(shine ? { shine } : {}), ...(own && map ? { alphaMode: 'BLEND' } : { alphaMode: m.alphaMode, alphaCutoff: m.alphaCutoff }) };
  });
  const screen = own && screenColours(plain.map((p) => p.colour));
  const names = new Map(); const key = plain.map((p) => JSON.stringify(p));
  (json.materials || []).forEach((m, i) => { if (!names.has(clean(m.name))) names.set(clean(m.name), key[i]); });
  const unique = new Map(); const defs = []; const label = [];
  const of = plain.map((p, i) => {
    // "Brick3" with the same look as "Brick" is SketchUp's copy of it
    const name = clean(json.materials[i].name); const base = name.replace(/\d+$/, '');
    const shown = base !== name && names.get(base) === key[i] ? base : name;
    const k = `${shown}|${key[i]}`;
    if (!unique.has(k)) {
      const [r, g, b, a] = p.colour;
      const c = p.map && own ? [1, 1, 1] : screen ? [r, g, b].map(lin) : [r, g, b]; // SketchUp shows a picture without tinting it
      unique.set(k, defs.length); label.push(/^default_face_material$/i.test(shown) || !shown ? '材質なし' : shown);
      defs.push({ pbrMetallicRoughness: { baseColorFactor: [...c, a], metallicFactor: 0, roughnessFactor: 1, ...(p.map ? { baseColorTexture: p.map } : {}) }, ...p.shine,
        ...(p.alphaMode && p.alphaMode !== 'OPAQUE' ? { alphaMode: p.alphaMode, ...(p.alphaCutoff !== undefined ? { alphaCutoff: p.alphaCutoff } : {}) } : a < 0.999 ? { alphaMode: 'BLEND' } : {}) });
    }
    return unique.get(k);
  });
  return { of, defs, label, screen };
}
// Materials with their pictures, made by the page's own glTF loader from a small
// glb that holds nothing else: its rules (no outside address) apply here too.
// Without names, since the shape review takes equal names for one picture.
async function loadMaterials(json, buffer, read, defs, parse) {
  const bytes = []; let size = 0; const views = [];
  const images = (json.images || []).map(({ name, ...im }) => {
    if (im.bufferView === undefined) return im;
    const v = read.view(im.bufferView); const pad = (4 - (size % 4)) % 4;
    bytes.push(new Uint8Array(pad), new Uint8Array(buffer, v.start, v.length)); size += pad;
    views.push({ buffer: 0, byteOffset: size, byteLength: v.length }); size += v.length;
    return { bufferView: views.length - 1, mimeType: im.mimeType };
  });
  const small = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [] }], materials: [...defs, { pbrMetallicRoughness: { baseColorFactor: [0.8, 0.8, 0.8, 1], metallicFactor: 0 } }],
    images, textures: (json.textures || []).map(({ name, ...t }) => t), samplers: json.samplers || [], bufferViews: views, buffers: [{ byteLength: size }],
    extensionsUsed: (json.extensionsUsed || []).filter((x) => x.startsWith('KHR_texture') || x === STRENGTH) };
  for (const k of ['images', 'textures', 'samplers', 'bufferViews', 'extensionsUsed']) if (!small[k].length) delete small[k];
  if (!size) delete small.buffers;
  let text = new TextEncoder().encode(JSON.stringify(small)); text = Uint8Array.from([...text, ...new Array((4 - (text.length % 4)) % 4).fill(32)]);
  const body = size + ((4 - (size % 4)) % 4);
  const out = new Uint8Array(20 + text.length + (size ? 8 + body : 0)); const d = new DataView(out.buffer);
  d.setUint32(0, 0x46546c67, true); d.setUint32(4, 2, true); d.setUint32(8, out.length, true); d.setUint32(12, text.length, true); d.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
  if (size) { let at = 20 + text.length; d.setUint32(at, body, true); d.setUint32(at + 4, 0x004e4942, true); at += 8; for (const b of bytes) { out.set(b, at); at += b.length; } }
  const gltf = await parse(out.buffer);
  return Promise.all(small.materials.map((_, i) => gltf.parser.getDependency('material', i)));
}

// ---------------------------------------------------------------- lines and closedness of one part
// tri: corner numbers after joining equal points; p: their coordinates (m)
function outline(tri, p) {
  const n = p.length / 3; const edges = new Map(); const flat = [];
  const add = (a, b, normal) => {
    if (a === b) return;
    const k = a < b ? a * n + b : b * n + a; let e = edges.get(k);
    if (!e) edges.set(k, e = { a: Math.min(a, b), b: Math.max(a, b), uses: 0, normals: [] });
    e.uses++; if (normal) e.normals.push(normal);
  };
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]]; const A = a * 3; const B = b * 3; const C = c * 3;
    const ux = p[B] - p[A]; const uy = p[B + 1] - p[A + 1]; const uz = p[B + 2] - p[A + 2]; const vx = p[C] - p[A]; const vy = p[C + 1] - p[A + 1]; const vz = p[C + 2] - p[A + 2];
    const x = uy * vz - uz * vy; const y = uz * vx - ux * vz; const z = ux * vy - uy * vx; const l = Math.hypot(x, y, z);
    const long = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz);
    const normal = l > 1e-6 * long && l > 1e-12 ? [x / l, y / l, z / l] : null; // SketchUp also writes triangles without area
    add(a, b, normal); add(b, c, normal); add(c, a, normal);
    if (!normal && a !== b && b !== c && c !== a) flat.push([a, b, c]);
  }
  let open = false; for (const e of edges.values()) if (e.uses % 2) open = true;
  // A triangle without area ties its long side to the two short ones: hand the faces over.
  const len = (a, b) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  const at = (a, b) => edges.get(a < b ? a * n + b : b * n + a);
  flat.map((t) => [[t[0], t[1], t[2]], [t[1], t[2], t[0]], [t[2], t[0], t[1]]].map(([a, b, c]) => ({ a, b, c, l: len(a, b) })).sort((s, t2) => t2.l - s.l)[0]).sort((s, t) => t.l - s.l).forEach(({ a, b, c }) => {
    const long = at(a, b); long.gone = true;
    at(a, c).normals.push(...long.normals); at(c, b).normals.push(...long.normals);
  });
  const lines = [];
  for (const e of edges.values()) {
    if (e.gone) continue; const [s, t] = e.normals;
    if (e.normals.length === 2 && Math.abs(s[0] * t[0] + s[1] * t[1] + s[2] * t[2]) >= CREASE) continue;
    if (e.normals.length) lines.push(e.a, e.b);
  }
  return { lines, open };
}
// Numbers equal points (to 0.01 mm) alike.
function weld(pos) {
  const n = pos.length / 3; let size = 16; while (size < n * 2) size *= 2;
  const slot = new Int32Array(size).fill(-1); const id = new Uint32Array(n); const pts = [];
  const q = (v) => Math.round(v * 1e5);
  for (let i = 0; i < n; i++) {
    const x = q(pos[i * 3]); const y = q(pos[i * 3 + 1]); const z = q(pos[i * 3 + 2]);
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1);
    for (;;) {
      const s = slot[h];
      if (s < 0) { slot[h] = pts.length / 3; id[i] = pts.length / 3; pts.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); break; }
      if (q(pts[s * 3]) === x && q(pts[s * 3 + 1]) === y && q(pts[s * 3 + 2]) === z) { id[i] = s; break; }
      h = (h + 1) & (size - 1);
    }
  }
  return { id, pts };
}

// ---------------------------------------------------------------- floors
// Heights one can stand on: upward faces with 1.9 m or more of free height, seen
// on a grid of columns. Large ones, at least 2 m apart, are taken as floors.
function guessLevels(eachTriangle, box) {
  const w = box.max.x - box.min.x; const d = box.max.z - box.min.z;
  const step = Math.max(0.25, Math.max(w, d) / 96); const nx = Math.max(1, Math.ceil(w / step)); const nz = Math.max(1, Math.ceil(d / step));
  const columns = Array.from({ length: nx * nz }, () => []);
  const x0 = box.min.x + (w - (nx - 1) * step) / 2 + 0.0123 * step; const z0 = box.min.z + (d - (nz - 1) * step) / 2 + 0.0177 * step; // off the round numbers, where edges are
  eachTriangle((ax, ay, az, bx, by, bz, cx, cy, cz) => {
    const den = (bz - az) * (cx - ax) - (bx - ax) * (cz - az); // y of the normal
    const nX = (by - ay) * (cz - az) - (bz - az) * (cy - ay); const nZ = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(den) < 0.95 * Math.hypot(nX, den, nZ) || den === 0) return;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x0) / step)); const i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - x0) / step));
    const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - z0) / step)); const j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - z0) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = x0 + i * step - ax; const pz = z0 + j * step - az;
      const u = (px * (cz - az) - (cx - ax) * pz) / -den; const v = ((bx - ax) * pz - px * (bz - az)) / -den;
      if (u < 0 || v < 0 || u + v > 1) continue;
      columns[j * nx + i].push([ay + u * (by - ay) + v * (cy - ay), den > 0]);
    }
  });
  const seen = (anyFace) => {
    const list = [];
    for (const c of columns) {
      c.sort((a, b) => a[0] - b[0]);
      c.forEach(([y, up], i) => {
        if (!up && !anyFace) return;
        let room = Infinity; for (let k = i + 1; k < c.length; k++) if (c[k][0] > y + 0.05) { room = c[k][0] - y; break; }
        if (room >= 1.9) list.push({ y, indoor: room <= 8 });
      });
    }
    return list;
  };
  let spots = seen(false); if (!spots.length) spots = seen(true); // every face turned over
  const peaks = (list) => {
    const bins = new Map(); for (const s of list) { const k = Math.round(s.y / 0.05); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(s.y); }
    const count = (k) => (bins.get(k - 1) || []).length + (bins.get(k) || []).length + (bins.get(k + 1) || []).length;
    return [...bins.keys()].map((k) => ({ k, n: count(k), own: bins.get(k).length })).sort((a, b) => b.n - a.n || b.own - a.own).map(({ k, n }) => {
      const by = new Map(); for (const y of bins.get(k)) { const r = Math.round(y * 1000); by.set(r, (by.get(r) || 0) + 1); }
      return { y: [...by].sort((a, b) => b[1] - a[1])[0][0] / 1000, n };
    });
  };
  const inside = peaks(spots.filter((s) => s.indoor)); const outside = peaks(spots.filter((s) => !s.indoor));
  const first = inside.length ? inside : outside; const out = [];
  const take = (list, least, ok = () => true) => { for (const p of list) if (p.n >= least && ok(p) && out.every((o) => Math.abs(o.y - p.y) >= 2)) out.push(p); };
  if (!first.length) return [];
  take(first, Math.max(2, first[0].n * 0.15));
  const top = Math.max(...out.map((o) => o.y));
  if (inside.length) take(outside, Math.max(2, first[0].n * 0.15), (p) => p.y > top && p.y < top + 12); // the roof, or a storey without one
  const ys = out.map((o) => o.y).sort((a, b) => a - b);
  const one = Math.max(0, ys.findIndex((y) => y > -1.5));
  return ys.map((y, i) => ({ z: Math.round(y * 1000) + 0, label: i === ys.length - 1 && i > 0 && box.max.y - y < 2.2 ? 'RF' : i >= one ? `${i - one + 1}F` : `B${one - i}F` }));
}
// "1F=0, 2F=3500" <-> [{ label, z }]
export const levelText = (levels) => levels.map((l) => `${l.label}=${l.z}`).join(', ');
export function parseLevels(text) {
  const items = clean(text).replace(/[−ー](?=\d)/g, '-').split(/[,、\n]+/).map((s) => s.trim()).filter(Boolean);
  const out = items.map((s) => /^(.+?)\s*[=:\s]\s*(-?\d+(?:\.\d+)?)$/.exec(s)).map((m) => m && { label: m[1].trim(), z: Number(m[2]) });
  if (out.some((l) => !l) || new Set(out.map((l) => l.label)).size !== out.length) return null;
  return out.sort((a, b) => a.z - b.z);
}

// ---------------------------------------------------------------- the model
// parse: (ArrayBuffer) => Promise<gltf>, the page's loader
export async function readStandard(buffer, { name = '', parse } = {}) {
  const json = peek(buffer);
  if (!json) throw new Error('glb として読めません');
  const packed = (json.bufferViews || []).some((b) => b.extensions && (b.extensions.EXT_meshopt_compression || b.extensions.KHR_meshopt_compression))
    || (json.meshes || []).some((m) => m.primitives.some((p) => p.extensions && p.extensions.KHR_draco_mesh_compression));
  if (packed) throw new NotReadable('形が圧縮されている glb です');
  const read = reader(json, buffer);
  const { parts, lines } = collect(json);
  if (!parts.length) throw new NotReadable('面のある形が入っていません');
  const mats = materialsOf(json); const none = mats.defs.length;
  const prims = (part) => part.meshes.flatMap((i) => json.meshes[i].primitives).filter((p) => (p.mode ?? 4) === 4 && p.attributes.POSITION !== undefined);
  const corners = (p) => (p.indices === undefined ? json.accessors[p.attributes.POSITION].count : json.accessors[p.indices].count);
  for (const p of parts) p.triangles = prims(p).reduce((s, q) => s + Math.floor(corners(q) / 3), 0);
  const total = parts.reduce((s, p) => s + p.triangles, 0);
  if (total > LIMIT.triangles) throw new NotReadable(`三角形が多すぎます（${total.toLocaleString('ja-JP')}）。範囲を分けて書き出してください`);

  // Extent, and faces turned inside out as a whole (negative volume).
  const eachPoint = (part, f) => { // f(x, y, z) of every corner of every triangle, in m
    const e = part.matrix.elements;
    for (const p of prims(part)) {
      const pos = read.accessor(p.attributes.POSITION); const idx = p.indices === undefined ? null : read.accessor(p.indices); const n = Math.floor(corners(p) / 3) * 3;
      for (let i = 0; i < n; i++) { const k = (idx ? idx[i] : i) * 3; const x = pos[k]; const y = pos[k + 1]; const z = pos[k + 2];
        f(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]); }
    }
  };
  const eachTriangle = (part, f) => { const t = new Float64Array(9); let k = 0; eachPoint(part, (x, y, z) => { t[k++] = x; t[k++] = y; t[k++] = z; if (k === 9) { k = 0; f(...t); } }); };
  const all = new THREE.Box3();
  for (const p of parts) {
    const b = p.box = new THREE.Box3(); const v = new THREE.Vector3(); eachPoint(p, (x, y, z) => b.expandByPoint(v.set(x, y, z)));
    let vol = 0; const o = b.min;
    eachTriangle(p, (ax, ay, az, bx, by, bz, cx, cy, cz) => { ax -= o.x; bx -= o.x; cx -= o.x; ay -= o.y; by -= o.y; cy -= o.y; az -= o.z; bz -= o.z; cz -= o.z; vol += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx); });
    p.mirrored = p.matrix.determinant() < 0;
    p.volume = vol / 6 * (p.mirrored ? -1 : 1);
    all.union(b);
  }
  if (![...all.min.toArray(), ...all.max.toArray()].every(Number.isFinite)) throw new Error('座標に数でない値があります');

  // names and numbers
  const taken = new Map();
  parts.forEach((p) => {
    p.own = [...p.trail].reverse().find((t) => named(t.name))?.name || '';
    const base = p.own || NO_NAME; const n = (taken.get(base) || 0) + 1; taken.set(base, n); p.serial = n;
    const by = new Map(); for (const q of prims(p)) { const m = q.material === undefined ? none : mats.of[q.material]; by.set(m, (by.get(m) || 0) + corners(q)); }
    p.materials = [...by].sort((a, b) => b[1] - a[1]).map(([m]) => m);
  });
  parts.forEach((p) => { p.id = `${p.own || NO_NAME}${taken.get(p.own || NO_NAME) > 1 ? `（${p.serial}）` : ''}`; });
  const matName = (m) => (m === none ? '材質なし' : mats.label[m]);

  // ---- categories
  const deepest = Math.min(4, Math.max(...parts.map((p) => p.trail.length)));
  const nameAt = (p, d) => { for (let i = Math.min(d, p.trail.length) - 1; i >= 0; i--) if (named(p.trail[i].name)) return family(p.trail[i].name); return NO_NAME; };
  const ways = [...Array.from({ length: deepest }, (_, i) => ({ key: `depth${i + 1}`, label: `入れ子の${i + 1}段目の名前`, of: (p) => nameAt(p, i + 1) })),
    { key: 'name', label: 'いちばん内側の名前', of: (p) => family(p.own) || NO_NAME }, { key: 'material', label: '材質', of: (p) => matName(p.materials[0]) }];
  const score = (w) => { const c = new Map(); for (const p of parts) { const k = w.of(p); c.set(k, (c.get(k) || 0) + 1); } return { kinds: c.size, bare: (c.get(NO_NAME) || 0) / parts.length, floors: [...c.keys()].filter((k) => FLOOR.test(k)).length }; };
  const good = (w, least) => { const s = score(w); return s.kinds >= least && s.kinds <= LIMIT.categories && s.bare <= 0.5 && s.floors < s.kinds / 2; };
  let grouping = (ways.slice(0, -1).find((w) => good(w, 3)) || ways.slice(0, -1).find((w) => good(w, 2)) || ways[ways.length - 1]).key;
  function categorise() {
    const w = ways.find((x) => x.key === grouping); const c = new Map(); for (const p of parts) { p.category = w.of(p); c.set(p.category, (c.get(p.category) || 0) + 1); }
    const keep = new Set([...c].sort((a, b) => b[1] - a[1]).slice(0, LIMIT.categories).map(([k]) => k));
    if (c.size > keep.size) for (const p of parts) if (!keep.has(p.category)) p.category = OTHERS;
  }
  categorise();

  // ---- floors
  const guess = guessLevels((f) => { for (const p of parts) { const flip = (p.volume < 0) !== p.mirrored; eachTriangle(p, flip ? (a, b, c, d, e, g, h, i, j) => f(a, b, c, h, i, j, d, e, g) : f); } }, all);
  let levels = [];
  function assign() {
    const z = levels.map((l) => l.z / 1000);
    for (const p of parts) {
      const lo = p.box.min.y; const hi = p.box.max.y; const wide = Math.min(p.box.max.x - p.box.min.x, p.box.max.z - p.box.min.z) > 1;
      let i = 0;
      z.forEach((h, k) => { if (h <= lo + 0.3) i = k; });
      z.forEach((h, k) => { if (wide && hi - lo <= 0.45 && hi >= h - 0.03 && hi <= h + 0.3) i = k; }); // the slab one stands on goes with its floor
      let j = i; z.forEach((h, k) => { if (k > j && hi > h + 1) j = k; });
      p.levels = [i, j];
    }
    levels.forEach((l, i) => { const mine = parts.filter((p) => p.levels[0] <= i && i <= p.levels[1]); l.triangles = mine.reduce((s, p) => s + p.triangles, 0); l.members = mine.length; });
  }
  function setLevels(list) {
    levels = list.map(({ label, z }) => ({ label, z })); assign();
    levels = levels.filter((l) => l.members); if (levels.length < 2) levels = []; assign();
  }
  setLevels(guess);

  const centre = all.getCenter(new THREE.Vector3()).round();
  let materials = null;

  // labels: a Set of floor names, or null for everything -> { info, root } as the shape review takes it
  async function build(labels = null) {
    materials ||= await loadMaterials(json, buffer, read, mats.defs, parse);
    const on = levels.map((l) => !labels || labels.has(l.label));
    const mine = levels.length && labels ? parts.filter((p) => { for (let i = p.levels[0]; i <= p.levels[1]; i++) if (on[i]) return true; return false; }) : parts;
    const drawn = mine.reduce((s, p) => s + p.triangles, 0); const withLines = drawn <= LIMIT.edges;
    const groups = new Map(); const lineGroups = new Map();
    const members = mine.map((p, index) => {
      const by = new Map(); for (const q of prims(p)) { const m = q.material === undefined ? none : mats.of[q.material]; const uv = q.attributes.TEXCOORD_0 !== undefined && !!(materials[m].map || materials[m].emissiveMap); const k = `${p.category}\n${m}\n${uv}`; if (!by.has(k)) by.set(k, []); by.get(k).push(q); }
      for (const [k, list] of by) {
        if (!groups.has(k)) groups.set(k, { category: p.category, material: materials[Number(k.split('\n')[1])], uv: k.endsWith('true'), items: [], vertices: 0, corners: 0 });
        const g = groups.get(k); g.items.push({ index, part: p, list });
        for (const q of list) { g.vertices += json.accessors[q.attributes.POSITION].count; g.corners += Math.floor(corners(q) / 3) * 3; }
      }
      const b = p.box; const r = (v) => Math.round(v * 1e6) / 1e3 + 0;
      return { id: p.id, name: p.own || NO_NAME, category: p.category, level: levels.length ? [...new Set(p.levels.map((i) => levels[i].label))].join('〜') : '',
        bbox_mm: [[r(b.min.x), r(-b.max.z), r(b.min.y)], [r(b.max.x), r(-b.min.z), r(b.max.y)]], trail: p.trail.map((t) => ({ node: t.node, name: named(t.name) ? t.name : NO_NAME })),
        attrs: { 材質: p.materials.map(matName).join('、'), 三角形: p.triangles.toLocaleString('ja-JP') } };
    });
    const root = new THREE.Group(); const T = new THREE.Vector3(); const N = new THREE.Matrix3(); const A = new THREE.Vector3(); const B = new THREE.Vector3();
    const welded = withLines ? mine.map(() => []) : null;
    for (const g of groups.values()) {
      const pos = new Float32Array(g.vertices * 3); const nor = new Int8Array(g.vertices * 4); const uv = g.uv ? new Float32Array(g.vertices * 2) : null;
      const idx = new Uint32Array(g.corners); const ranges = []; let v = 0; let c = 0;
      for (const { index, part, list } of g.items) {
        const start = c; const e = part.matrix.elements; N.getNormalMatrix(part.matrix); const turn = part.volume < 0; const swap = part.mirrored !== turn; const sign = turn ? -1 : 1;
        for (const q of list) {
          const P = read.accessor(q.attributes.POSITION); const n = P.length / 3; const I = q.indices === undefined ? null : read.accessor(q.indices); const m = Math.floor(corners(q) / 3) * 3;
          for (let i = 0; i < n; i++) {
            const x = P[i * 3]; const y = P[i * 3 + 1]; const z = P[i * 3 + 2]; const k = (v + i) * 3;
            pos[k] = e[0] * x + e[4] * y + e[8] * z + e[12] - centre.x; pos[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13] - centre.y; pos[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14] - centre.z;
          }
          for (let i = 0; i < m; i += 3) {
            const a = I ? I[i] : i; const b = I ? I[i + 1] : i + 1; const d = I ? I[i + 2] : i + 2;
            if (a >= n || b >= n || d >= n) throw new Error('頂点の番号が範囲を超えています');
            idx[c + i] = v + a; idx[c + i + 1] = v + (swap ? d : b); idx[c + i + 2] = v + (swap ? b : d);
          }
          const put = (i, t) => { t.normalize(); const k = (v + i) * 4; nor[k] = Math.round(t.x * 127); nor[k + 1] = Math.round(t.y * 127); nor[k + 2] = Math.round(t.z * 127); };
          if (q.attributes.NORMAL !== undefined) { const S = read.accessor(q.attributes.NORMAL); for (let i = 0; i < n; i++) put(i, T.set(S[i * 3], S[i * 3 + 1], S[i * 3 + 2]).applyMatrix3(N).multiplyScalar(sign)); } else {
            const sum = new Float64Array(n * 3);
            for (let i = 0; i < m; i += 3) {
              const t = [idx[c + i], idx[c + i + 1], idx[c + i + 2]]; const o = t[0] * 3;
              A.set(pos[t[1] * 3] - pos[o], pos[t[1] * 3 + 1] - pos[o + 1], pos[t[1] * 3 + 2] - pos[o + 2]); B.set(pos[t[2] * 3] - pos[o], pos[t[2] * 3 + 1] - pos[o + 1], pos[t[2] * 3 + 2] - pos[o + 2]); A.cross(B);
              for (const k of t) { sum[(k - v) * 3] += A.x; sum[(k - v) * 3 + 1] += A.y; sum[(k - v) * 3 + 2] += A.z; }
            }
            for (let i = 0; i < n; i++) put(i, T.set(sum[i * 3], sum[i * 3 + 1], sum[i * 3 + 2]));
          }
          if (uv) uv.set(read.accessor(q.attributes.TEXCOORD_0).subarray(0, n * 2), v * 2);
          if (welded) welded[index].push({ pos, idx, start: c, count: m });
          v += n; c += m;
        }
        ranges.push([index, start, c - start, index]);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
      if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      const mesh = new THREE.Mesh(geo, g.material); mesh.userData = { category: g.category, ranges }; mesh.position.copy(centre); root.add(mesh);
    }
    if (welded) {
      welded.forEach((list, index) => {
        const n = list.reduce((s, l) => s + l.count, 0); const pts = new Float64Array(n * 3); let k = 0;
        for (const l of list) for (let i = l.start; i < l.start + l.count; i++) { const j = l.idx[i] * 3; pts[k++] = l.pos[j]; pts[k++] = l.pos[j + 1]; pts[k++] = l.pos[j + 2]; }
        const { id, pts: p } = weld(pts); const o = outline(id, p);
        if (o.open) members[index].open = true;
        const c = members[index].category; if (!lineGroups.has(c)) lineGroups.set(c, []); const out = lineGroups.get(c);
        for (const i of o.lines) out.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
        list.length = 0;
      });
      for (const [category, p] of lineGroups) {
        if (!p.length) continue;
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
        const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial()); l.userData = { category, edges: true }; l.position.copy(centre); root.add(l);
      }
    }
    const size = all.getSize(new THREE.Vector3());
    return { root, info: { format: 'standard', level: labels ? [...labels].join('・') : '', members, spaces: [], removed: [], previous_version: null,
      standard: { file: name, generator: clean(json.asset && json.asset.generator), size_m: [size.x, size.z, size.y], grouping, ways: ways.map(({ key, label }) => ({ key, label })), levels: levelText(levels), spanning: levels.length ? mine.filter((p) => p.levels[0] !== p.levels[1]).length : 0,
        lines, noOutline: !withLines, pictures: (json.images || []).length } } };
  }

  return {
    build, triangles: total, parts: parts.length, usedExtensions: json.extensionsUsed || [],
    get levels() { return levels.map((l) => ({ ...l })); },
    guess: guess.map((l) => ({ ...l })),
    setLevels,
    get grouping() { return grouping; },
    setGrouping(k) { if (ways.some((w) => w.key === k)) { grouping = k; categorise(); } },
  };
}
