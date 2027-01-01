// A marked glb of a fictional, empty room for how its details are drawn: a wall of upright battens with a groove
// between every two, a corner under the ceiling, a beam in front of a ceiling that is in the shade, the same glass as a
// solid pane and as a single sheet, and a wall with a picture of thin lines whose writer asked for no smaller copies of
// it. A scene looks at each of them.
import { box, pack, png } from './make-standard-glb.mjs';
import { store } from './make-shared-glb.mjs';

const eye = (name, at, target) => ({ name, shows: false, levels: [], camera: { eye: at, target, up: [0, 0, 1], fov: 60, height: null, aspect: 0 } });
const SCENES = [eye('桟', [1100, 1500, 1500], [0, 1500, 1500]), eye('隅', [3000, 4800, 1800], [3000, 6000, 2700]), eye('梁', [3300, 3300, 1700], [4300, 4150, 2900]), eye('ガラス', [3000, 2600, 1500], [3000, 0, 1500]), eye('絵', [3000, 1000, 1500], [3000, 6000, 1500])];
export const BATTENS = { first: 1000, pitch: 60, wide: 40, deep: 30, count: 18 }; // mm, along y on the wall x = 0
export const BEAM = { x: [3000, 5800], y: [4300, 4360], z: [2880, 2940] };

export function finishGlb() {
  const { nodes, solid, file } = store(); const members = [];
  const put = (id, category, boxes, material) => {
    const b = boxes.flatMap((q) => [q.slice(0, 3), [0, 1, 2].map((a) => q[a] + q[a + 3])]); const bbox = [Math.min, Math.max].map((f) => [0, 1, 2].map((a) => f(...b.map((p) => p[a]))));
    const i = members.push({ id, category, level: '1F', bbox_mm: bbox }) - 1; const { mesh, spans } = solid(boxes.map((q) => box(...q)), material);
    nodes.push({ mesh, extras: { category, ranges: spans.map((s) => [i, ...s, i]) } }); return mesh;
  };
  put('FL', '床', [[0, 0, -200, 6000, 6000, 200]], 0); put('CE', '天井', [[0, 0, 3000, 6000, 6000, 200]], 0);
  const picture = put('WN', '壁', [[0, 6000, 0, 6000, 100, 3000]], 3); put('WS', '壁', [[0, -100, 0, 6000, 100, 3000]], 0); put('WW', '壁', [[-100, 0, 0, 100, 6000, 3000]], 0); put('WE', '壁', [[6000, 0, 0, 100, 6000, 3000]], 0);
  put('BT', '造作', [[0, BATTENS.first - 100, 0, 2, BATTENS.count * BATTENS.pitch + 200, 3000], ...[...Array(BATTENS.count)].map((_, i) => [0, BATTENS.first + i * BATTENS.pitch, 0, BATTENS.deep, BATTENS.wide, 3000])], 1);
  put('BM', '梁', [[BEAM.x[0], BEAM.y[0], BEAM.z[0], BEAM.x[1] - BEAM.x[0], BEAM.y[1] - BEAM.y[0], BEAM.z[1] - BEAM.z[0]]], 0);
  const sheet = put('G1', 'ガラス', [[2300, 600, 1000, 600, 10, 1000]], 2); put('G2', 'ガラス', [[3100, 600, 1000, 600, 10, 1000]], 2);
  const shc = { format: 'shc-model/1', level: '1F', version: 'test', source_sha256: '記載なし', previous_version: null, levels: [{ id: '1F', name: '1階', fl_mm: 0 }], unit: 'mm', references: {}, members, removed: [], spaces: [], scenes: SCENES };
  const buf = file(shc, [[0.8, 0.8, 0.8], [0.5, 0.35, 0.2], [0.1, 0.3, 0.3], [1, 1, 1]]);
  const n = buf.readUInt32LE(12); const json = JSON.parse(buf.subarray(20, 20 + n)); const body = buf.subarray(20 + n + 8); const parts = [body];
  json.materials[2].alphaMode = 'BLEND'; json.materials[2].pbrMetallicRoughness.baseColorFactor[3] = 0.4; json.materials[2].pbrMetallicRoughness.roughnessFactor = 1;
  const face = json.accessors[json.meshes[sheet].primitives[0].indices]; const at = json.bufferViews[face.bufferView].byteOffset; const pos = json.bufferViews[json.accessors[json.meshes[sheet].primitives[0].attributes.NORMAL].bufferView].byteOffset;
  const idx = new Uint32Array(body.buffer.slice(body.byteOffset + at, body.byteOffset + at + face.count * 4)); const nor = (i) => body.readFloatLE(pos + idx[i] * 12 + 8); // of this one only the face towards the eye is left
  const front = [...idx.keys()].filter((i) => i % 3 === 0 && nor(i) < -0.9); const kept = front.flatMap((i) => [idx[i], idx[i + 1], idx[i + 2]]); kept.forEach((v, i) => body.writeUInt32LE(v, at + i * 4));
  face.count = kept.length; json.nodes.find((q) => q.mesh === sheet).extras.ranges[0][2] = kept.length;
  const add = (b) => { let o = parts.reduce((s, x) => s + x.length, 0); const pad = (4 - (o % 4)) % 4; parts.push(Buffer.alloc(pad), b); o += pad; json.buffers[0].byteLength = o + b.length; return json.bufferViews.push({ buffer: 0, byteOffset: o, byteLength: b.length }) - 1; };
  const wall = json.meshes[picture].primitives[0].attributes; const p = json.accessors[wall.POSITION]; const start = json.bufferViews[p.bufferView].byteOffset;
  const uv = Float32Array.from({ length: p.count * 2 }, (_, i) => body.readFloatLE(start + (i >> 1) * 12 + (i & 1 ? 4 : 0))); // once a metre
  wall.TEXCOORD_0 = json.accessors.push({ bufferView: add(Buffer.from(uv.buffer)), componentType: 5126, count: p.count, type: 'VEC2' }) - 1;
  json.images = [{ bufferView: add(png(256, 4, (x) => { const v = x & 1 ? 230 : 90; return [v, v, v, 255]; })), mimeType: 'image/png' }]; json.samplers = [{ magFilter: 9729, minFilter: 9729 }]; json.textures = [{ source: 0, sampler: 0 }];
  json.materials[3].pbrMetallicRoughness.baseColorTexture = { index: 0 };
  return pack(json, Buffer.concat(parts));
}
