// One marked floor of a fictional room to look at how it is drawn (walkthrough-gltf/shape-quality.js):
// a carpet and a wooden table with pictures made here, a clear wall, a sofa and shelves to cast shades,
// and a row of balls and plates that differ in gloss only. 8 m x 6 m, 2.7 m high.
import { box, pack, png } from './make-standard-glb.mjs';

const noise = (x, y, s = 0) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
const PICTURES = {
  carpet: () => png(256, 256, (x, y) => { const k = 0.75 + 0.3 * noise(x, y) + 0.12 * ((x >> 1) + (y >> 1) & 1); const tile = (x < 2 || y < 2) ? 0.8 : 1; return [96, 104, 116].map((v) => Math.min(255, v * k * tile)).concat(255); }),
  wood: () => png(256, 64, (x, y) => { const w = Math.sin(y * 0.5 + 2.2 * Math.sin(x * 0.021) + 0.6 * noise(0, y)) * 0.12 + 0.06 * noise(x >> 4, y); const joint = y < 1 ? 0.6 : 1; return [[168, 0.9], [116, 0.88], [70, 0.85]].map(([v, k]) => v * (k + w) * joint).concat(255); }),
};
export const GLOSS = [0.05, 0.3, 0.6, 1]; // roughness of the pieces, left to right; the last pair is metal

// matt: how rough the glass is, 0 to 1, said by a picture alone.
// rough: false writes 1 for every material, as skp-html-converter 0.8.3 does. pictures: false leaves them out.
export function roomGlb({ glass = 0.04, matt = null, rough = true, pictures = true, name = (k) => k } = {}) {
  const bin = []; let size = 0; const views = []; const accessors = []; const meshes = []; const nodes = []; const members = []; const materials = []; const images = [];
  const view = (b) => { const pad = (4 - (size % 4)) % 4; if (pad) { bin.push(Buffer.alloc(pad)); size += pad; } views.push({ buffer: 0, byteOffset: size, byteLength: b.length }); bin.push(b); size += b.length; return views.length - 1; };
  const add = (a, type) => { const n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type]; accessors.push({ bufferView: view(Buffer.from(a.buffer)), componentType: a instanceof Uint32Array ? 5125 : 5126, count: a.length / n, type, ...(type === 'VEC3' ? { min: [0, 1, 2].map((k) => Math.min(...a.filter((_, i) => i % 3 === k))), max: [0, 1, 2].map((k) => Math.max(...a.filter((_, i) => i % 3 === k))) } : {}) }); return accessors.length - 1; };
  const material = (color, { r = 1, metal = 0, alpha = 1, picture, gloss = null } = {}) => {
    const pbr = { baseColorFactor: [...color, alpha], metallicFactor: rough ? metal : 0, roughnessFactor: rough ? r : 1 };
    if (picture && pictures) { pbr.baseColorFactor = [1, 1, 1, alpha]; pbr.baseColorTexture = { index: images.push({ name: name(picture), mimeType: 'image/png', bufferView: view(PICTURES[picture]()) }) - 1 }; }
    if (gloss !== null) pbr.metallicRoughnessTexture = { index: images.push({ name: 'gloss', mimeType: 'image/png', bufferView: view(png(8, 8, () => [0, Math.round(gloss * 255), 0, 255])) }) - 1 };
    return materials.push({ name: `m${materials.length}`, doubleSided: true, pbrMetallicRoughness: pbr, ...(alpha < 1 ? { alphaMode: 'BLEND' } : {}) }) - 1;
  };
  function put(id, category, faces, mat, every = 0) { // every: mm that one picture covers
    const pos = []; const nor = []; const uv = []; const idx = []; const lo = [Infinity, Infinity, Infinity]; const hi = lo.map(() => -Infinity);
    for (const { outer } of faces) {
      const [a, b, c] = outer; const u = b.map((v, k) => v - a[k]); const v = c.map((x, k) => x - b[k]); const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; const o = pos.length / 3;
      for (const p of outer) { pos.push(p[0] / 1000, p[2] / 1000, -p[1] / 1000); nor.push(n[0] / l, n[2] / l, -n[1] / l); p.forEach((x, k) => { lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); }); const [s, t] = Math.abs(n[2]) / l > 0.7 ? [p[0], p[1]] : Math.abs(n[0]) / l > 0.7 ? [p[1], p[2]] : [p[0], p[2]]; uv.push(s / (every || 1000), -t / (every ? every / 4 : 1000)); }
      for (let i = 2; i < outer.length; i++) idx.push(o, o + i - 1, o + i);
    }
    const i = members.push({ id, category, level: '1F', bbox_mm: [lo, hi] }) - 1;
    meshes.push({ primitives: [{ attributes: { POSITION: add(Float32Array.from(pos), 'VEC3'), NORMAL: add(Float32Array.from(nor), 'VEC3'), ...(every ? { TEXCOORD_0: add(Float32Array.from(uv), 'VEC2') } : {}) }, indices: add(Uint32Array.from(idx), 'SCALAR'), material: mat }] });
    nodes.push({ mesh: meshes.length - 1, extras: { category, ranges: [[i, 0, idx.length, i]] } });
  }
  function ball(x, y, z, r) { const out = []; const N = 20; const M = 12; const p = (i, j) => { const a = (i / N) * 2 * Math.PI; const b = (j / M) * Math.PI; return [x + r * Math.sin(b) * Math.cos(a), y + r * Math.sin(b) * Math.sin(a), z - r * Math.cos(b)]; };
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) out.push({ outer: j === 0 ? [p(i, 0), p(i + 1, 1), p(i, 1)] : j === M - 1 ? [p(i, j), p(i + 1, j), p(i, M)] : [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)] }); return out; }
  const wall = material([0.82, 0.81, 0.78], { r: 0.85 }); const dark = material([0.12, 0.13, 0.15], { r: 0.7 });
  put('FL', '床', box(0, 0, -100, 8000, 6000, 100), material([0.12, 0.13, 0.16], { r: 0.95, picture: 'carpet' }), 1000);
  put('CE', '天井', box(0, 0, 2700, 8000, 6000, 50), wall); put('WN', '壁', box(0, 6000, 0, 8000, 100, 2700), wall); put('WW', '壁', box(-100, 0, 0, 100, 6000, 2700), wall); put('WE', '壁', box(8000, 0, 0, 100, 6000, 2700), wall); put('WS', '壁', box(0, -100, 0, 8000, 100, 2700), wall);
  const pane = material([0.75, 0.86, 0.86], { alpha: 0.22, r: !rough || matt !== null ? 1 : glass, gloss: matt });
  put('GL', 'ガラス間仕切り', box(5200, 1200, 0, 12, 4800, 2700), pane, matt === null ? 0 : 1000);
  put('TT', '家具', box(1600, 2600, 700, 2000, 900, 40), material([0.5, 0.33, 0.19], { r: 0.42, picture: 'wood' }), 1600);
  for (const [n, x, y] of [[1, 1660, 2660], [2, 3480, 2660], [3, 1660, 3380], [4, 3480, 3380]]) put(`TL${n}`, '家具', box(x, y, 0, 60, 60, 700), dark);
  put('SF', '家具', [...box(1200, 5000, 120, 2400, 850, 300), ...box(1200, 5650, 420, 2400, 200, 400)], material([0.35, 0.16, 0.12], { r: 0.9 })); put('SH', '家具', [0, 500, 1000, 1500].flatMap((z) => box(6200, 5600, z + 40, 1500, 380, 30)).concat(box(6170, 5600, 0, 30, 380, 1600), box(7700, 5600, 0, 30, 380, 1600)), material([0.7, 0.68, 0.62], { r: 0.6 }));
  GLOSS.forEach((r, i) => put(`BA${i + 1}`, '試験片', ball(1900 + i * 450, 3050, 860, 110), material([0.6, 0.08, 0.06], { r }))); GLOSS.slice(0, 2).forEach((r, i) => put(`BM${i + 1}`, '試験片', ball(6400 + i * 700, 5780, 720, 150), material([0.8, 0.78, 0.74], { r: r + 0.1, metal: 1 })));
  const json = { asset: { version: '2.0', generator: 'make-room-glb.mjs (test)' }, scene: 0, scenes: [{ nodes: [nodes.push({ children: nodes.map((_, i) => i) }) - 1], extras: { shc: { format: 'shc-model/1', level: '1F', version: 'test', source_sha256: '記載なし', previous_version: null, levels: [{ id: '1F', name: '1階', fl_mm: 0 }], unit: 'mm', references: {}, members, removed: [], spaces: [] } } }],
    nodes, meshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: size }], ...(images.length ? { images, textures: images.map((_, source) => ({ source, sampler: 0 })), samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] } : {}) };
  return pack(json, Buffer.concat(bin));
}
