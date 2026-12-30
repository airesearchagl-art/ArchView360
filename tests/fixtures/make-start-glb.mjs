// Fictional rooms to test where 「中を歩く」 and the baked walkthrough start (walkthrough-gltf/app.js,
// autoStart and openStart): marked glbs (shc-model/1) of plain boxes, in mm, SketchUp axes (Z up).
// No real project data.
//   small      a room of 3 m x 3 m
//   corridor   a corridor of 2 m x 20 m, with a door at its north end
//   furnished  a room of 8 m x 6 m with desks, cabinets and shelves
//   closet     a room of 0.9 m x 0.9 m: too small for a better start, so the start is as before
//   stacked1F / stacked2F  two floors with different rooms, for 「階を重ねる」 (2F at 3000)
//   nofloor    upright panels only: nothing to stand on
//   probe      a room of 40 m x 40 m crossed by 4 steep triangles (two diagonal faces) at eye level that
//              reach 1 km out on every side, far past the floors: the start search must cut them to its grid
//   stray      the same room with one steep triangle at eye level whose third point is a stray one, 1e16 m away
import { box, pack } from './make-standard-glb.mjs';

const H = 2700; const T = 150; // room height, wall thickness

// A room of w x d (inside), walls around it, a floor under and a ceiling over it. Openings: [{ side: 'N'|'S'|'E'|'W', at, width }].
function room(x, y, w, d, z = 0, openings = [], p = '') {
  const parts = [[`${p}FL`, '床', [x - T, y - T, z - 200, w + 2 * T, d + 2 * T, 200]], [`${p}CE`, '天井', [x - T, y - T, z + H, w + 2 * T, d + 2 * T, 100]]];
  const wall = (side, from, len, mk) => {
    const cuts = openings.filter((o) => o.side === side).sort((a, b) => a.at - b.at); let s = from; let n = 0;
    for (const o of cuts) { if (o.at > s) parts.push([`${p}W${side}${n++}`, '壁', mk(s, o.at - s)]); s = o.at + o.width; }
    if (from + len > s) parts.push([`${p}W${side}${n}`, '壁', mk(s, from + len - s)]);
  };
  wall('S', x - T, w + 2 * T, (s, l) => [s, y - T, z, l, T, H]);
  wall('N', x - T, w + 2 * T, (s, l) => [s, y + d, z, l, T, H]);
  wall('W', y, d, (s, l) => [x - T, s, z, T, l, H]);
  wall('E', y, d, (s, l) => [x + w, s, z, T, l, H]);
  return parts;
}

export const MODELS = {
  small: () => ({ level: '1F', parts: room(0, 0, 3000, 3000) }),
  corridor: () => ({ level: '1F', parts: room(0, 0, 2000, 20000, 0, [{ side: 'N', at: 600, width: 800 }]) }),
  furnished: () => {
    const parts = room(0, 0, 8000, 6000);
    let n = 0;
    for (const [x, y] of [[600, 600], [2600, 600], [4600, 600], [600, 2200], [2600, 2200], [4600, 2200]]) parts.push([`DK${++n}`, '家具', [x, y, 0, 1600, 800, 720]]);
    for (let i = 0; i < 4; i++) parts.push([`SH${i + 1}`, '家具', [7500, 300 + i * 1300, 0, 450, 1100, 1800]]);
    parts.push(['CB1', '家具', [300, 5400, 0, 3000, 450, 1000]], ['CB2', '家具', [3600, 4400, 0, 900, 900, 1200]]);
    return { level: '1F', parts };
  },
  closet: () => ({ level: '1F', parts: room(0, 0, 900, 900) }),
  stacked1F: () => ({ level: '1F', parts: room(0, 0, 10000, 3000, 0, [], 'A').concat(room(0, 3300, 4000, 4000, 0, [], 'B')) }),
  stacked2F: () => ({ level: '2F', fl: 3000, parts: room(0, 0, 4000, 7300, 3000, [], 'C').concat(room(4300, 0, 5700, 7300, 3000, [], 'D')).map(([id, c, b]) => [`${id}-2`, c, b]) }),
  nofloor: () => ({ level: '1F', faces: true, parts: [['P1', '壁', [0, 0, 0, 4000, 0, 2700]], ['P2', '壁', [0, 3000, 0, 4000, 0, 2700]]] }),
  probe: () => {
    // A face through the middle of the room, along u (on the plan, diagonal) and w (slanted up at 55°,
    // so it is no floor), from 500 below the floor to 3000 above it, 1 km out along u both ways.
    const c = [20000, 20000, 0]; const R = 1e6 * Math.SQRT2; const W = Math.sqrt(6);
    const at = (u, w, a, b) => c.map((v, k) => v + a * u[k] / Math.SQRT2 + b * w[k] / W);
    const face = (u, w) => { const [b0, b1] = [-500 * W / 2, 3000 * W / 2]; const q = [at(u, w, -R, b0), at(u, w, R, b0), at(u, w, R, b1), at(u, w, -R, b1)]; return [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]; };
    return { level: '1F', parts: room(0, 0, 40000, 40000).concat([['X1', '壁', { tris: face([1, 1, 0], [-1, 1, 2]) }], ['X2', '壁', { tris: face([1, -1, 0], [1, 1, 2]) }]]) };
  },
  stray: () => ({ level: '1F', parts: room(0, 0, 40000, 40000).concat([['X1', '壁', { tris: [[[20000, 20000, 500], [21000, 20500, 1500], [1e19, 1e19, 1000]]] }]]) }),
};

const COLORS = { 床: [0.55, 0.55, 0.58], 天井: [0.9, 0.9, 0.9], 壁: [0.82, 0.8, 0.76], 家具: [0.55, 0.38, 0.22] };

export function startGlb(name) {
  const { level, fl = 0, parts, faces } = MODELS[name]();
  const bin = []; let size = 0; const views = []; const accessors = []; const meshes = []; const nodes = []; const members = []; const materials = []; const mat = {};
  const view = (b) => { const pad = (4 - (size % 4)) % 4; if (pad) { bin.push(Buffer.alloc(pad)); size += pad; } views.push({ buffer: 0, byteOffset: size, byteLength: b.length }); bin.push(b); size += b.length; return views.length - 1; };
  const add = (a, type) => { const n = { SCALAR: 1, VEC3: 3 }[type]; accessors.push({ bufferView: view(Buffer.from(a.buffer)), componentType: a instanceof Uint32Array ? 5125 : 5126, count: a.length / n, type, ...(type === 'VEC3' ? { min: [0, 1, 2].map((k) => Math.min(...a.filter((_, i) => i % 3 === k))), max: [0, 1, 2].map((k) => Math.max(...a.filter((_, i) => i % 3 === k))) } : {}) }); return accessors.length - 1; };
  for (const [id, category, b] of parts) {
    // b: a box [x, y, z, w, d, h], or { tris: [[p, p, p], ...] } (points in mm)
    const pts = b.tris ? b.tris.flat() : null;
    const [x, y, z, w, d, h] = pts ? [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))).concat([0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])) - Math.min(...pts.map((p) => p[k])))) : b;
    // an upright panel (no thickness): one face, both sides drawn
    const list = pts ? b.tris.map((t) => ({ outer: t })) : faces ? [{ outer: [[x, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y, z + h]] }] : box(x, y, z, w, d, h);
    const pos = []; const nor = []; const idx = [];
    for (const { outer } of list) {
      const [a, p, c] = outer; const u = p.map((v, k) => v - a[k]); const v = c.map((q, k) => q - p[k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; const o = pos.length / 3;
      for (const q of outer) { pos.push(q[0] / 1000, q[2] / 1000, -q[1] / 1000); nor.push(n[0] / l, n[2] / l, -n[1] / l); }
      for (let i = 2; i < outer.length; i++) idx.push(o, o + i - 1, o + i);
    }
    if (!(category in mat)) mat[category] = materials.push({ name: category, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...COLORS[category], 1], metallicFactor: 0, roughnessFactor: 1 } }) - 1;
    const i = members.push({ id, category, level, bbox_mm: [[x, y, z], [x + w, y + d, z + h]] }) - 1;
    meshes.push({ primitives: [{ attributes: { POSITION: add(Float32Array.from(pos), 'VEC3'), NORMAL: add(Float32Array.from(nor), 'VEC3') }, indices: add(Uint32Array.from(idx), 'SCALAR'), material: mat[category] }] });
    nodes.push({ mesh: meshes.length - 1, extras: { category, ranges: [[i, 0, idx.length, i]] } });
  }
  const levels = [{ id: '1F', name: '1階', fl_mm: 0 }, { id: '2F', name: '2階', fl_mm: 3000 }].filter((l) => l.id === level || name.startsWith('stacked'));
  const json = { asset: { version: '2.0', generator: 'make-start-glb.mjs (test)' }, scene: 0,
    scenes: [{ nodes: [nodes.push({ children: nodes.map((_, i) => i) }) - 1], extras: { shc: { format: 'shc-model/1', level, version: 'test', source_sha256: '記載なし', previous_version: null, levels: levels.length ? levels : [{ id: level, name: level, fl_mm: fl }], unit: 'mm', references: {}, members, removed: [], spaces: [] } } }],
    nodes, meshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: size }] };
  return pack(json, Buffer.concat(bin));
}
