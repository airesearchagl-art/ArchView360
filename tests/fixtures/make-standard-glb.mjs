// Stand-in for SketchUp's own glb export, for tests of the shape review with a
// plain glb. It is NOT SketchUp: it copies what is known of the files that
// SketchUp writes (asset.generator "SketchUp GLTF Exporter"):
//   - a "Root Node" with the matrix inch -> metre, Z up -> y up
//   - a node per group or component, named after it, or a number without a name
//   - one primitive and one material per face, the material names numbered
//   - colours as whole 255ths, KHR_materials_pbrSpecularGlossiness (SketchUp 2026)
//   - no tags, no attributes
// Whether the faces sit on the group's node or on a nameless child is not known
// for every version, so both can be made (holder).
// SketchUp 26.2 was seen to write another form (simlab): asset.generator "SimLab GLTF",
//   - a nameless root (axes), then "Assembly-1" (mm -> metre), then a view and the groups (inch -> mm)
//   - the faces on leaves "Geom3D_" and the group's name, one leaf per material
//   - the second and later group of one name ends in "_1"
//   - "MASK" on every material, clear or not, and both ways of writing a material
//
// House: { definitions: { name: { kind, faces: [{ outer, holes, material }], children } },
//          instances: [{ def, matrix, name, material, hidden }], materials, textures } in mm, Z up.
//
//   node tests/fixtures/make-standard-glb.mjs house.json out.glb [images folder]
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const INCH = 25.4;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };

// Faces with holes or notches need a triangulator (outline, holes) => triangles; without one a face is a plain fan.
const fan = (outer) => outer.slice(2).map((_, i) => [0, i + 1, i + 2]);
function flatten(face, triangulate = fan) { // -> corners (mm), triangles, normal; same winding as the outer ring
  const n = [0, 0, 0]; face.outer.forEach((a, i) => { const b = face.outer[(i + 1) % face.outer.length]; const c = cross(a, b); for (let k = 0; k < 3; k++) n[k] += c[k]; });
  const normal = unit(n); const u = unit(sub(face.outer[1], face.outer[0])); const v = cross(normal, u);
  const flat = (r) => r.map((p) => ({ x: p[0] * u[0] + p[1] * u[1] + p[2] * u[2], y: p[0] * v[0] + p[1] * v[1] + p[2] * v[2] }));
  const holes = face.holes || [];
  const points = [face.outer, ...holes].flat(); const triangles = triangulate(flat(face.outer), holes.map(flat));
  // Corners in line with a triangle's side (two windows at one height): SketchUp ties
  // them with triangles without area, so that every edge has its partner.
  const uses = new Map(); const key = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (const t of triangles) for (let k = 0; k < 3; k++) { const e = key(t[k], t[(k + 1) % 3]); uses.set(e, (uses.get(e) || 0) + 1); }
  let at = 0; for (const r of [face.outer, ...holes]) { r.forEach((_, i) => { const e = key(at + i, at + ((i + 1) % r.length)); uses.set(e, (uses.get(e) || 0) + 1); }); at += r.length; }
  for (const [e, n] of [...uses]) {
    if (n % 2 === 0) continue; const [a, b] = e.split(',').map(Number); const d = sub(points[b], points[a]); const l = Math.hypot(...d);
    const on = points.map((p, i) => ({ i, t: (sub(p, points[a])[0] * d[0] + sub(p, points[a])[1] * d[1] + sub(p, points[a])[2] * d[2]) / (l * l), off: Math.hypot(...cross(sub(p, points[a]), d)) / l })).filter((q) => q.off < 1e-6 && q.t > 1e-9 && q.t < 1 - 1e-9).sort((p, q) => p.t - q.t);
    let from = a; for (const q of on) { triangles.push([from, q.i, b]); from = q.i; }
  }
  return { points, triangles, normal, u, v };
}

export function standardGlb(house, { holder = true, specGloss = true, fallback = false, alphaMode = () => null, linear = false, names = true, lines = false, images = {}, turned = () => false, simlab = false, triangulate }  = {}) {
  if (simlab) { fallback = true; alphaMode = () => 'MASK'; }
  const bin = []; let size = 0; const views = []; const accessors = []; const materials = []; const meshes = []; const nodes = []; const count = new Map();
  const view = (b) => { while (size % 4) { bin.push(Buffer.alloc(1)); size++; } views.push({ buffer: 0, byteOffset: size, byteLength: b.length }); bin.push(b); size += b.length; return views.length - 1; };
  const add = (array, type, componentType, extra = {}) => { accessors.push({ bufferView: view(Buffer.from(array.buffer)), componentType, count: array.length / { SCALAR: 1, VEC2: 2, VEC3: 3 }[type], type, ...extra }); return accessors.length - 1; };
  const pictures = []; const texture = (name) => { const t = house.textures?.[name]; if (!t || !images[t.file]) return null; let i = pictures.findIndex((p) => p.name === name); if (i < 0) { pictures.push({ name, bufferView: view(images[t.file]) }); i = pictures.length - 1; } return { index: i, size: t.size_mm }; };
  const c = (v) => { const x = v / 255; return linear ? (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4) : Math.fround(x); };
  const material = (name) => {
    const [r, g, b, a] = house.materials[name] || [250, 250, 250, 1]; const base = name || 'default_face_material'; const n = count.get(base) || 0; count.set(base, n + 1);
    const factor = [c(r), c(g), c(b), a]; const t = texture(name); const tex = t ? { index: t.index } : null; const mode = alphaMode(name) || (a < 1 ? 'BLEND' : null);
    const plain = { baseColorFactor: tex ? [1, 1, 1, a] : factor, ...(tex ? { baseColorTexture: tex } : {}) }; // fallback: written beside the older form
    materials.push({ name: `${base}${n || ''}`, doubleSided: true, ...(mode ? { alphaMode: mode } : {}), ...(specGloss && fallback ? { pbrMetallicRoughness: plain } : {}),
      ...(specGloss ? { extensions: { KHR_materials_pbrSpecularGlossiness: { diffuseFactor: factor, ...(tex ? { diffuseTexture: tex } : {}), specularFactor: [0, 0, 0], glossinessFactor: 0 } } }
        : { pbrMetallicRoughness: { baseColorFactor: factor, ...(tex ? { baseColorTexture: tex } : {}) } }) });
    return { index: materials.length - 1, size: t && t.size };
  };
  let number = 20000; const named = new Set();
  const off = new Set((house.tags || []).filter((t) => t.visible === false).map((t) => t.name));
  function mesh(def, inherited, flip, only = () => true) {
    const primitives = house.definitions[def].faces.filter(only).map((f) => {
      const face = flip ? { outer: [...f.outer].reverse(), holes: (f.holes || []).map((h) => [...h].reverse()), material: f.material } : f;
      const { points, triangles, normal, u, v } = flatten(face, triangulate); const m = material(face.material || inherited);
      const attributes = { POSITION: add(Float32Array.from(points.flat(), (x) => x / INCH), 'VEC3', 5126), NORMAL: add(Float32Array.from(points.flatMap(() => normal)), 'VEC3', 5126) };
      if (m.size) attributes.TEXCOORD_0 = add(Float32Array.from(points.flatMap((p) => [(p[0] * u[0] + p[1] * u[1] + p[2] * u[2]) / m.size[0], -(p[0] * v[0] + p[1] * v[1] + p[2] * v[2]) / m.size[1]])), 'VEC2', 5126);
      return { attributes, indices: add(Uint16Array.from(triangles.flat()), 'SCALAR', 5123), material: m.index };
    });
    if (lines) primitives.push({ mode: 1, attributes: { POSITION: add(Float32Array.from(house.definitions[def].faces.flatMap((f) => f.outer.flatMap((p, i) => [p, f.outer[(i + 1) % f.outer.length]])).flat(), (x) => x / INCH), 'VEC3', 5126) } });
    meshes.push({ primitives }); return meshes.length - 1;
  }
  function place(e, inherited, trail) {
    const d = house.definitions[e.def]; const own = e.material || inherited; const children = (d.children || []).filter((k) => !k.hidden).map((k) => place(k, own, [...trail, e.name]));
    if (simlab) {
      const again = named.has(e.name); named.add(e.name);
      const used = (f) => f.material || own; const leaves = [...new Set(d.faces.map(used))].map((m) => { nodes.push({ mesh: mesh(e.def, own, turned(e), (f) => used(f) === m), name: `Geom3D_${e.name}` }); return nodes.length - 1; });
      const scale = trail.length ? 1 : INCH; const matrix = e.matrix.map((v, i) => (i < 11 ? v * scale : i < 15 && trail.length ? v / INCH : v));
      nodes.push({ name: again ? `${e.name}_1` : e.name, matrix, ...(leaves.length + children.length ? { children: [...leaves, ...children] } : {}) }); return nodes.length - 1;
    }
    const node = { name: names && e.name ? e.name : String(++number), matrix: e.matrix.map((v, i) => (i > 11 && i < 15 ? v / INCH : v)) };
    if (d.faces.length) { const m = mesh(e.def, own, turned(e)); if (holder) { nodes.push({ mesh: m, name: String(++number) }); children.unshift(nodes.length - 1); } else node.mesh = m; }
    if (children.length) node.children = children;
    nodes.push(node); return nodes.length - 1;
  }
  const top = house.instances.filter((e) => !e.hidden && !off.has(e.tag)).map((e) => place(e, null, []));
  if (simlab) {
    nodes.push({ name: 'Active View' }, { name: 'Assembly-1', scale: [0.001, 0.001, 0.001], children: [nodes.length, ...top] });
    nodes.push({ matrix: [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1], children: [nodes.length - 1] });
  } else nodes.push({ name: 'Root Node', matrix: [0.0254, 0, 0, 0, 0, 0, -0.0254, 0, 0, 0.0254, 0, 0, 0, 0, 0, 1].map(Math.fround), children: top });
  const json = { asset: { version: '2.0', generator: simlab ? 'SimLab GLTF' : 'SketchUp GLTF Exporter', copyright: 'stand-in, not made by SketchUp' }, scene: 0, scenes: [{ nodes: [nodes.length - 1] }], nodes, meshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: size }],
    ...(specGloss ? { extensionsUsed: ['KHR_materials_pbrSpecularGlossiness'] } : {}),
    ...(pictures.length ? { images: pictures.map((p) => ({ bufferView: p.bufferView, mimeType: 'image/png' })), textures: pictures.map((_, i) => ({ source: i, sampler: 0 })), samplers: [{ wrapS: 10497, wrapT: 10497 }] } : {}) };
  return pack(json, Buffer.concat(bin));
}

// A picture, for tests: pixel(x, y) -> [r, g, b, a].
export function png(width, height, pixel) {
  const crc = (b) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]); const n = Buffer.alloc(4); n.writeUInt32BE(data.length); const e = Buffer.alloc(4); e.writeUInt32BE(crc(b)); return Buffer.concat([n, b, e]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  const rows = []; for (let y = 0; y < height; y++) { rows.push(0); for (let x = 0; x < width; x++) rows.push(...pixel(x, y)); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
}

export function pack(json, body) {
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]); const pad = Buffer.concat([body, Buffer.alloc((4 - (body.length % 4)) % 4)]);
  const head = Buffer.alloc(20); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + pad.length, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  const mid = Buffer.alloc(8); mid.writeUInt32LE(pad.length, 0); mid.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, text, mid, pad]);
}

// A box of faces, seen from outside, for small models in tests.
export function box(x, y, z, w, d, h) {
  const [X, Y, Z] = [x + w, y + d, z + h]; const f = (...outer) => ({ outer });
  return [f([x, y, z], [x, Y, z], [X, Y, z], [X, y, z]), f([x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]), f([x, y, z], [X, y, z], [X, y, Z], [x, y, Z]), f([X, Y, z], [x, Y, z], [x, Y, Z], [X, Y, Z]), f([x, Y, z], [x, y, z], [x, y, Z], [x, Y, Z]), f([X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z])];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [from, to, folder] = process.argv.slice(2); const house = JSON.parse(readFileSync(from, 'utf8')); const images = {};
  if (folder) for (const t of Object.values(house.textures || {})) images[t.file] = readFileSync(join(folder, t.file));
  const { ShapeUtils, Vector2 } = await import('../../vendor/three.module.min.js'); const v = (r) => r.map((p) => new Vector2(p.x, p.y));
  writeFileSync(to, standardGlb(house, { images, triangulate: (outer, holes) => ShapeUtils.triangulateShape(v(outer), holes.map(v)) }));
}
