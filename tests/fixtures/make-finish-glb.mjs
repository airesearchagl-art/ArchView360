// A marked glb of a fictional, empty room for how its details are drawn: two walls of upright battens with a groove
// between every two, narrow and broad, rods in front of a wall, a frame and four pictures on it, a hollow in it, a wall of four panels, a corner under the ceiling, a beam in front of a ceiling that is in the shade, the same glass as a
// solid pane and as a single sheet, a slope, and a wall with a picture of thin lines whose writer asked for no smaller copies of
// it. A scene looks at each of them.
import { box, pack, png } from './make-standard-glb.mjs';
import { store } from './make-shared-glb.mjs';

const eye = (name, at, target) => ({ name, shows: false, levels: [], camera: { eye: at, target, up: [0, 0, 1], fov: 60, height: null, aspect: 0 } });
const SCENES = [eye('広い桟', [2200, 5000, 1500], [6000, 5000, 1500]), eye('広い桟を近くから', [3800, 5000, 1500], [6000, 5000, 1500]), eye('広い桟を遠くから', [700, 5000, 1500], [6000, 5000, 1500]), eye('パネル', [800, 3625, 1325], [0, 3625, 1325]), eye('額', [2800, 1340, 1440], [6000, 1340, 1440]), eye('桟', [1100, 1500, 1500], [0, 1500, 1500]), eye('へこみ', [2600, 3100, 1500], [6000, 3100, 1500]), eye('隅', [3000, 4800, 1800], [3000, 6000, 2700]), eye('梁', [3300, 3300, 1700], [4300, 4150, 2900]), eye('ガラス', [3000, 3500, 1500], [3000, 0, 1500]), eye('ガラスに背を向けて', [3000, 3500, 1500], [3000, 6000, 1500]), eye('ガラスの裏', [3000, 100, 1500], [3000, 3000, 1500]), eye('斜面', [4900, 300, 1600], [4900, 1900, 400]), eye('裏向きの面', [4900, 2700, 1600], [4900, 3600, 0]), eye('絵', [3000, 1000, 1500], [3000, 6000, 1500])];
export const BATTENS = { first: 1000, pitch: 60, wide: 40, deep: 30, count: 18 }; // mm, along y on the wall x = 0
export const BROAD = { first: 4740, pitch: 150, wide: 90, deep: 40, count: 7 }; // the same on the wall x = 6000, wider apart and deeper, seen from 4 m
export const RODS = [{ first: 4260, pitch: 80, wide: 40, off: 200, count: 5 }, { first: 3700, pitch: 130, wide: 50, off: 60, count: 4 }, { first: 2100, pitch: 110, wide: 12, off: 38, count: 4, top: 1700 }]; // upright rods, off the same wall: what is between them is no groove
export const FRAME = { y: [2050, 2550], z: [1850, 2350], wide: 50, deep: 40 }; // a frame on the same wall: its corners are no grooves
export const PICTURES = { y: 900, z: 1000, side: 400, gap: 80, deep: 25 }; // four boards on the same wall, two by two
export const PANELS = { y: 3000, z: 700, side: 600, gap: 50, deep: 40 }; // four panels with deep joints on the wall x = 0, two by two
export const NICHE = { y: 3300, radius: 500, half: 35, parts: 14 }; // a hollow of flat strips in the same wall: mm, degrees to either side
export const RAMP = { x: [4500, 5300], y: [1500, 2300], z: [0, 800] };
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
  put('BB', '造作', [[5998, BROAD.first - 60, 0, 2, BROAD.count * BROAD.pitch + 60, 2800], ...[...Array(BROAD.count)].map((_, i) => [6000 - BROAD.deep, BROAD.first + i * BROAD.pitch, 0, BROAD.deep, BROAD.wide, 2800])], 1);
  put('RD', '設備', RODS.flatMap((q) => [...Array(q.count)].map((_, i) => [6000 - q.off - q.wide, q.first + i * q.pitch, 0, q.wide, q.wide, q.top || 2800])), 1);
  const [y0, y1] = FRAME.y, [z0, z1] = FRAME.z, [fw, fd] = [FRAME.wide, FRAME.deep];
  put('FR', '造作', [[6000 - fd, y0, z0, fd, y1 - y0, fw], [6000 - fd, y0, z1 - fw, fd, y1 - y0, fw], [6000 - fd, y0, z0 + fw, fd, fw, z1 - z0 - 2 * fw], [6000 - fd, y1 - fw, z0 + fw, fd, fw, z1 - z0 - 2 * fw]], 0);
  put('PC', '造作', [0, 1, 2, 3].map((i) => [6000 - PICTURES.deep, PICTURES.y + (i & 1) * (PICTURES.side + PICTURES.gap), PICTURES.z + (i >> 1) * (PICTURES.side + PICTURES.gap), PICTURES.deep, PICTURES.side, PICTURES.side]), 1);
  put('PN', '造作', [0, 1, 2, 3].map((i) => [0, PANELS.y + (i & 1) * (PANELS.side + PANELS.gap), PANELS.z + (i >> 1) * (PANELS.side + PANELS.gap), PANELS.deep, PANELS.side, PANELS.side]), 0);
  const bow = (i) => { const a = (i / NICHE.parts * 2 - 1) * NICHE.half * Math.PI / 180; return [5998 - NICHE.radius * (1 - Math.cos(a)), NICHE.y + NICHE.radius * Math.sin(a)]; };
  const strips = solid([[...Array(NICHE.parts)].map((_, i) => { const [a, b] = [bow(i), bow(i + 1)]; return { outer: [[...b, 0], [...a, 0], [...a, 2800], [...b, 2800]] }; })], 0);
  members.push({ id: 'NC', category: '壁', level: '1F', bbox_mm: [[5900, 3000, 0], [5998, 3600, 2800]] }); nodes.push({ mesh: strips.mesh, extras: { category: '壁', ranges: [[members.length - 1, ...strips.spans[0], members.length - 1]] } });
  put('BM', '梁', [[BEAM.x[0], BEAM.y[0], BEAM.z[0], BEAM.x[1] - BEAM.x[0], BEAM.y[1] - BEAM.y[0], BEAM.z[1] - BEAM.z[0]]], 0);
  const glass = solid([box(2300, 1500, 1000, 600, 10, 1000), box(3100, 1500, 1000, 600, 10, 1000)], 2); // one mesh, as writers put them together that go by the material
  const both = ['G1', 'G2'].map((id, i) => members.push({ id, category: 'ガラス', level: '1F', bbox_mm: [[2300 + i * 800, 1500, 1000], [2900 + i * 800, 1510, 2000]] }) - 1); nodes.push({ mesh: glass.mesh, extras: { category: 'ガラス', ranges: both.map((m, i) => [m, ...glass.spans[i], m]) } });
  const { x, y, z } = RAMP; const ramp = solid([[{ outer: [[x[0], y[0], z[0]], [x[1], y[0], z[0]], [x[1], y[1], z[1]], [x[0], y[1], z[1]]] }]], 0); members.push({ id: 'RP', category: '造作', level: '1F', bbox_mm: [[x[0], y[0], z[0]], [x[1], y[1], z[1]]] }); nodes.push({ mesh: ramp.mesh, extras: { category: '造作', ranges: [[members.length - 1, ...ramp.spans[0], members.length - 1]] } });
  // one member of glass with what is not a pane: two sheets side by side, 30 mm apart, that look away from each other, and a small one in the plane of a pane
  const quad = (a, b, turn) => { const list = [[a[0], a[1], a[2]], [b[0], b[1], a[2]], [b[0], b[1], b[2]], [a[0], a[1], b[2]]]; return [{ outer: turn ? list.reverse() : list }]; };
  const mixed = solid([quad([2300, 1500, 500], [2600, 1500, 900]), quad([2650, 1530, 500], [2950, 1530, 900], true), box(3100, 1500, 500, 500, 10, 400), quad([3650, 1500, 600], [3700, 1500, 800])], 2); // the two sheets are one range, the pane and the small one another
  members.push({ id: 'G3', category: 'ガラス', level: '1F', bbox_mm: [[2300, 1500, 500], [3700, 1530, 900]] }); nodes.push({ mesh: mixed.mesh, extras: { category: 'ガラス', ranges: [0, 2].map((i) => [members.length - 1, mixed.spans[i][0], mixed.spans[i][1] + mixed.spans[i + 1][1], members.length - 1]) } });
  // glass round a corner, one solid: the inner faces are shorter than the outer ones
  const plan = [[3800, 1500], [4050, 1500], [4050, 2000], [4040, 2000], [4040, 1510], [3800, 1510]]; const up = (z) => plan.map(([a, b]) => [a, b, z]);
  const corner = solid([[{ outer: up(500).reverse() }, { outer: up(900) }, ...plan.map(([a, b], i) => { const [c, d] = plan[(i + 1) % 6]; return { outer: [[a, b, 500], [c, d, 500], [c, d, 900], [a, b, 900]] }; })]], 2);
  members.push({ id: 'G4', category: 'ガラス', level: '1F', bbox_mm: [[3800, 1500, 500], [4050, 2000, 900]] }); nodes.push({ mesh: corner.mesh, extras: { category: 'ガラス', ranges: [[members.length - 1, ...corner.spans[0], members.length - 1]] } });
  // the same sheet twice, a little over the floor: wound as it should be, and the other way
  const flat = (x0, x1, turn) => { const list = [[x0, 3200, 100], [x1, 3200, 100], [x1, 4000, 100], [x0, 4000, 100]]; return [{ outer: turn ? list.reverse() : list }]; };
  const sheets = solid([flat(4500, 4890), flat(4910, 5300, true)], 0); members.push({ id: 'TW', category: '造作', level: '1F', bbox_mm: [[4500, 3200, 100], [5300, 4000, 100]] }); nodes.push({ mesh: sheets.mesh, extras: { category: '造作', ranges: sheets.spans.map((q) => [members.length - 1, ...q, members.length - 1]) } });
  const shc = { format: 'shc-model/1', level: '1F', version: 'test', source_sha256: '記載なし', previous_version: null, levels: [{ id: '1F', name: '1階', fl_mm: 0 }], unit: 'mm', references: {}, members, removed: [], spaces: [], scenes: SCENES };
  const buf = file(shc, [[0.8, 0.8, 0.8], [0.5, 0.35, 0.2], [0.1, 0.3, 0.3], [1, 1, 1]]);
  const n = buf.readUInt32LE(12); const json = JSON.parse(buf.subarray(20, 20 + n)); const body = buf.subarray(20 + n + 8); const parts = [body];
  json.materials[2].alphaMode = 'BLEND'; json.materials[2].pbrMetallicRoughness.baseColorFactor[3] = 0.4; json.materials[2].pbrMetallicRoughness.roughnessFactor = 1;
  // of the first one only the face on one side is left: a single sheet, in the same mesh as a solid pane
  const prim = json.meshes[glass.mesh].primitives[0]; const at = json.bufferViews[json.accessors[prim.indices].bufferView].byteOffset; const nor = json.bufferViews[json.accessors[prim.attributes.NORMAL].bufferView].byteOffset;
  for (let i = 0; i < glass.spans[0][1]; i += 3) { const v = body.readUInt32LE(at + i * 4); if (body.readFloatLE(nor + v * 12 + 8) > -0.9) for (const k of [1, 2]) body.writeUInt32LE(v, at + (i + k) * 4); }
  const add = (b) => { let o = parts.reduce((s, x) => s + x.length, 0); const pad = (4 - (o % 4)) % 4; parts.push(Buffer.alloc(pad), b); o += pad; json.buffers[0].byteLength = o + b.length; return json.bufferViews.push({ buffer: 0, byteOffset: o, byteLength: b.length }) - 1; };
  const wall = json.meshes[picture].primitives[0].attributes; const p = json.accessors[wall.POSITION]; const start = json.bufferViews[p.bufferView].byteOffset;
  const uv = Float32Array.from({ length: p.count * 2 }, (_, i) => body.readFloatLE(start + (i >> 1) * 12 + (i & 1 ? 4 : 0))); // once a metre
  wall.TEXCOORD_0 = json.accessors.push({ bufferView: add(Buffer.from(uv.buffer)), componentType: 5126, count: p.count, type: 'VEC2' }) - 1;
  json.images = [{ bufferView: add(png(256, 4, (x) => { const v = x & 1 ? 230 : 90; return [v, v, v, 255]; })), mimeType: 'image/png' }]; json.samplers = [{ magFilter: 9729, minFilter: 9729 }]; json.textures = [{ source: 0, sampler: 0 }];
  json.materials[3].pbrMetallicRoughness.baseColorTexture = { index: 0 };
  return pack(json, Buffer.concat(parts));
}
