// A small marked glb (scene.extras.shc) with one shape placed many times, the way
// skp-html-converter 0.4.0 and later writes repeated parts: one mesh, a node with a
// matrix per place, its member in the node's ranges, and no number at the vertices.
// Fictional: a floor, a wall and four chairs (as placed, turned, mirrored, stretched).
// Two more meshes are there to be survived, not written by the converter: one whose
// ranges are out of order (floor and wall) and one without ranges (a loose block).
import { box, pack } from './make-standard-glb.mjs';

const turn = (deg, x, y, z) => { const a = (deg * Math.PI) / 180; const c = Math.round(Math.cos(a)); const s = Math.round(Math.sin(a)); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, x, y, z, 1]; };
export const CHAIRS = [ // mm, Z up
  { id: 'CH-1', matrix: turn(0, 1000, 1000, 0), bbox_mm: [[1000, 1000, 0], [1600, 1400, 800]] },
  { id: 'CH-2', matrix: turn(90, 3000, 1000, 0), bbox_mm: [[2600, 1000, 0], [3000, 1600, 800]] },
  { id: 'CH-3', matrix: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 4600, 1000, 0, 1], bbox_mm: [[4000, 1000, 0], [4600, 1400, 800]] },
  { id: 'CH-4', matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1.5, 0, 5000, 1000, 0, 1], bbox_mm: [[5000, 1000, 0], [5600, 1400, 1200]] },
];

// The parts of a glb, filled box by box.
export function store() {
  const bin = []; let size = 0; const views = []; const accessors = []; const meshes = []; const nodes = [];
  const add = (array, type) => {
    const b = Buffer.from(array.buffer); const n = array.length / { SCALAR: 1, VEC3: 3 }[type]; views.push({ buffer: 0, byteOffset: size, byteLength: b.length }); bin.push(b); size += b.length;
    const three = type === 'VEC3' ? { min: [0, 1, 2].map((k) => Math.min(...array.filter((_, i) => i % 3 === k))), max: [0, 1, 2].map((k) => Math.max(...array.filter((_, i) => i % 3 === k))) } : {};
    accessors.push({ bufferView: views.length - 1, componentType: type === 'VEC3' ? 5126 : 5125, count: n, type, ...three }); return accessors.length - 1;
  };
  const y = (p) => [p[0] / 1000, p[2] / 1000, -p[1] / 1000];
  function solid(boxes, material) { // -> the mesh, and where each box starts and how many corners it has
    const pos = []; const nor = []; const idx = []; const spans = [];
    for (const faces of boxes) {
      const start = idx.length;
      for (const { outer: [a, b, c, d] } of faces) {
        const [u, v] = [b, c].map((p) => p.map((x, k) => x - a[k])); const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n); const o = pos.length / 3;
        for (const p of [a, b, c, d]) { pos.push(...y(p)); nor.push(n[0] / l, n[2] / l, -n[1] / l); }
        idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
      spans.push([start, idx.length - start]);
    }
    meshes.push({ primitives: [{ attributes: { POSITION: add(Float32Array.from(pos), 'VEC3'), NORMAL: add(Float32Array.from(nor), 'VEC3') }, indices: add(Uint32Array.from(idx), 'SCALAR'), material }] });
    return { mesh: meshes.length - 1, spans };
  }
  function wire(boxes) { // the edges of the boxes, as lines -> the mesh
    const pos = []; for (const faces of boxes) for (const { outer } of faces) outer.forEach((p, i) => pos.push(...y(p), ...y(outer[(i + 1) % 4])));
    meshes.push({ primitives: [{ attributes: { POSITION: add(Float32Array.from(pos), 'VEC3') }, mode: 1, material: 0 }] }); return meshes.length - 1;
  }
  const paint = (r, g, b) => ({ doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [r, g, b, 1], metallicFactor: 0 } });
  const file = (shc, materials) => pack({ asset: { version: '2.0', generator: 'make-shared-glb.mjs (test)' }, scene: 0, scenes: [{ nodes: [nodes.push({ children: nodes.map((_, i) => i) }) - 1], extras: { shc } }],
    nodes, meshes, materials: materials.map((c) => paint(...c)), accessors, bufferViews: views, buffers: [{ byteLength: size }] }, Buffer.concat(bin));
  return { nodes, solid, wire, file };
}

// extra: so many more places of the loose block, to make a small file heavy to draw.
export function sharedGlb({ change = false, extra = 0 } = {}) {
  const { nodes, solid, file } = store();
  const members = [{ id: 'FL-1', category: '床', level: '1F', bbox_mm: [[0, 0, -200], [8000, 4000, 0]] }, { id: 'WA-1', category: '壁', level: '1F', bbox_mm: [[0, 3850, 0], [8000, 4000, 2500]] },
    ...CHAIRS.map(({ id, bbox_mm }, i) => ({ id, category: '家具', level: '1F', bbox_mm, ...(change && i === 1 ? { change: ['移動'] } : {}) }))];
  const body = solid([box(0, 0, -200, 8000, 4000, 200), box(0, 3850, 0, 8000, 150, 2500)], 0);
  nodes.push({ mesh: body.mesh, extras: { category: '床', ranges: body.spans.map(([start, count], i) => [i, start, count, i]).reverse() } });
  const chair = solid([box(0, 0, 0, 600, 400, 800)], 1);
  CHAIRS.forEach(({ matrix: m }, i) => {
    const matrix = [0, 2, 1, 3].flatMap((c) => { const s = c === 1 ? -1 : 1; const k = c === 3 ? 1000 : 1; return [(s * m[c * 4]) / k, (s * m[c * 4 + 2]) / k, (-s * m[c * 4 + 1]) / k, c === 3 ? 1 : 0].map((v) => v + 0); });
    nodes.push({ mesh: chair.mesh, matrix, extras: { category: '家具', ranges: [[i + 2, 0, chair.spans[0][1], i + 2]] } });
  });
  const block = solid([box(6500, 1000, 0, 500, 500, 500)], 1).mesh;
  for (let i = 0; i <= extra; i++) nodes.push({ mesh: block });
  const shc = { format: 'shc-model/1', level: '1F', version: 'test', source_sha256: '0'.repeat(64), previous_version: change ? 'before' : null, levels: [{ id: '1F', name: '1階', fl_mm: 0 }], unit: 'mm', references: {}, members, removed: [], spaces: [] };
  return file(shc, [[0.6, 0.6, 0.6], [0.6, 0.3, 0.1]]);
}
