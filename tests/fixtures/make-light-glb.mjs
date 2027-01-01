// A marked glb of a fictional, empty room for how bright and in which colour things are drawn: the same
// six patches of colour on the floor, under the ceiling and on two walls, a lamp whose lower face is a
// material of its own that shines, and a table. A scene looks at each of them. In it is also a light of its
// own (KHR_lights_punctual), strong enough to drown every colour if someone used it.
import { box, pack, png } from './make-standard-glb.mjs';
import { store } from './make-shared-glb.mjs';

export const PATCHES = [0xe0e0e0, 0x9a9a9a, 0xa8432f, 0x3f6b4a, 0x2f4f7d, 0xc9a25b]; // as on the screen (sRGB); invented
export const FACES = { 床: 'F', 天井: 'C', 北の壁: 'N', 西の壁: 'W' }; // scene -> the patches are called F0...F5, C0...C5 ...
const from = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const eye = (name, at, target) => ({ name, shows: false, levels: [], camera: { eye: at, target, up: [0, 0, 1], fov: 60, height: null, aspect: 0 } });
const SCENES = [eye('床', [2700, 2000, 1500], [2700, 4050, 0]), eye('天井', [2700, 2000, 1500], [2700, 4050, 3000]), eye('北の壁', [2700, 3900, 1500], [2700, 6000, 1650]), eye('西の壁', [2100, 2700, 1500], [0, 2700, 1650]),
  eye('照明', [4800, 1500, 1500], [4800, 3050, 2950]), eye('机', [4800, 2900, 1500], [4800, 1300, 200])];

// strength: of the lamp (KHR_materials_emissive_strength), or null for a glb that says nothing of shining. marked: false for a plain glb.
// picture: its light is a picture (and it is painted with the same one). ceiling: the whole ceiling shines
export const PICTURE = [255, 208, 87];
export function lightGlb({ strength = 1, marked = true, picture = false, ceiling = false } = {}) {
  const { nodes, solid, wire, file } = store(); const members = [];
  const put = (id, category, b, material) => {
    const i = members.push({ id, category, level: '1F', bbox_mm: [b.slice(0, 3), [0, 1, 2].map((a) => b[a] + b[a + 3])] }) - 1; const { mesh, spans } = solid([box(...b)], material);
    nodes.push({ mesh, extras: { category, ranges: [[i, ...spans[0], i]] } }, { mesh: wire([box(...b)]), extras: { category, edges: true } });
  };
  put('FL', '床', [0, 0, -200, 6000, 6000, 200], 0); put('CE', '天井', [0, 0, 3000, 6000, 6000, 200], 0);
  put('WN', '壁', [0, 6000, 0, 6000, 100, 3000], 0); put('WS', '壁', [0, -100, 0, 6000, 100, 3000], 0); put('WW', '壁', [-100, 0, 0, 100, 6000, 3000], 0); put('WE', '壁', [6000, 0, 0, 100, 6000, 3000], 0);
  PATCHES.forEach((_, i) => {
    const [a, b] = [2000 + 500 * (i % 3), 500 * Math.floor(i / 3)];
    put(`F${i}`, '見本', [a, 3600 + b, 0, 400, 400, 10], 3 + i); put(`C${i}`, '見本', [a, 3600 + b, 2990, 400, 400, 10], 3 + i);
    put(`N${i}`, '見本', [a, 5990, 1200 + b, 400, 10, 400], 3 + i); put(`W${i}`, '見本', [0, a, 1200 + b, 10, 400, 400], 3 + i);
  });
  put('LB', '照明器具', [4450, 3000, 2960, 700, 100, 40], 1); put('LF', '照明の発光面', [4470, 3020, 2950, 660, 60, 10], 2);
  put('TT', '家具', [4100, 900, 700, 1400, 800, 40], 1);
  const shc = { format: 'shc-model/1', level: '1F', version: 'test', source_sha256: '記載なし', previous_version: null, levels: [{ id: '1F', name: '1階', fl_mm: 0 }], unit: 'mm', references: {}, members, removed: [], spaces: [], scenes: SCENES };
  const buf = file(shc, [[0.6, 0.6, 0.6], [0.5, 0.35, 0.2], [0.8, 0.8, 0.8], ...PATCHES.map((h) => [h >> 16, (h >> 8) & 255, h & 255].map(from))]);
  const n = buf.readUInt32LE(12); const json = JSON.parse(buf.subarray(20, 20 + n));
  if (strength !== null) { Object.assign(json.materials[2], { emissiveFactor: [1, 0.95, 0.85] }, strength === 1 ? {} : { extensions: { KHR_materials_emissive_strength: { emissiveStrength: strength } } }); if (strength !== 1) json.extensionsUsed = ['KHR_materials_emissive_strength']; }
  json.extensionsUsed = [...(json.extensionsUsed || []), 'KHR_lights_punctual']; json.extensions = { KHR_lights_punctual: { lights: [{ type: 'point', intensity: 5000 }] } };
  json.scenes[0].nodes.push(json.nodes.push({ translation: [3, 2, -3], extensions: { KHR_lights_punctual: { light: 0 } } }) - 1);
  if (!marked) { delete json.scenes[0].extras; json.nodes.forEach((n, i) => { const m = members[Math.floor(i / 2)]; if (n.extras) { n.name = m?.category; delete n.extras; } }); }
  for (const i of [0, 1, 2, 3, 4, 5]) delete json.meshes[json.nodes[members.findIndex((m) => m.id === `N${i}`) * 2].mesh].primitives[0].attributes.NORMAL; // as some writers leave them out
  if (ceiling) { json.meshes[json.nodes[2].mesh].primitives[0].material = 2; json.materials[2].emissiveFactor = [0.5, 0.45, 0.4]; }
  const parts = [buf.subarray(20 + n + 8)];
  if (picture) {
    const add = (b) => { let at = parts.reduce((s, x) => s + x.length, 0); const pad = (4 - (at % 4)) % 4; parts.push(Buffer.alloc(pad), b); at += pad; json.buffers[0].byteLength = at + b.length; return json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length }) - 1; };
    const face = json.meshes[json.nodes[members.findIndex((m) => m.id === 'LF') * 2].mesh].primitives[0].attributes; const count = json.accessors[face.POSITION].count;
    face.TEXCOORD_0 = json.accessors.push({ bufferView: add(Buffer.from(new Float32Array(count * 2).fill(0.5).buffer)), componentType: 5126, count, type: 'VEC2' }) - 1;
    json.images = [{ bufferView: add(png(4, 4, () => [...PICTURE, 255])), mimeType: 'image/png' }]; json.textures = [{ source: 0 }];
    Object.assign(json.materials[2], { emissiveFactor: [1, 1, 1], emissiveTexture: { index: 0 } }); Object.assign(json.materials[2].pbrMetallicRoughness, { baseColorFactor: [1, 1, 1, 1], baseColorTexture: { index: 0 } });
  }
  return pack(json, Buffer.concat(parts));
}
