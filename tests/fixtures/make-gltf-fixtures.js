// Generates tests/fixtures/tiny-room.glb — a tiny, self-made "baked room" for
// the glTF walkthrough tests (no real project data).
//
//   node tests/fixtures/make-gltf-fixtures.js [out.glb]
//
// Contents: a 6 m x 4 m floor (textured with fixture-a.png as a stand-in for a
// baked lightmap), a ceiling 2.7 m above it, a raised platform 0.3 m high, and
// a semi-transparent "glass" pane (alphaMode BLEND). 10 triangles in total.
// tiny-room-meshopt.glb is the same file run through gltfpack -c (meshopt).
//
// The spec also builds two more models in memory with twoStoreyGlb('1F' |
// '2F'): one building in two files, one per floor, for the floor switching,
// stair and eye height tests (nothing is written for those).
const fs = require('fs');
const path = require('path');

function quad(p0, p1, p2, p3) { return [p0, p1, p2, p3]; }

const TINY_ROOM = [
  // name, corners (counter-clockwise seen from the visible side), material
  { name: 'Floor', v: quad([-3, 0, 2], [3, 0, 2], [3, 0, -2], [-3, 0, -2]), mat: 0, normal: [0, 1, 0] },
  { name: 'Ceiling', v: quad([-3, 2.7, -2], [3, 2.7, -2], [3, 2.7, 2], [-3, 2.7, 2]), mat: 1, normal: [0, -1, 0] },
  { name: 'Platform', v: quad([1.5, 0.3, 1.5], [2.5, 0.3, 1.5], [2.5, 0.3, 0.5], [1.5, 0.3, 0.5]), mat: 1, normal: [0, 1, 0] },
  { name: 'Glass', v: quad([-1, 0, -1.5], [1, 0, -1.5], [1, 2.2, -1.5], [-1, 2.2, -1.5]), mat: 2, normal: [0, 0, 1] },
  { name: 'Wall', v: quad([-3, 0, -2], [3, 0, -2], [3, 2.7, -2], [-3, 2.7, -2]), mat: 1, normal: [0, 0, 1] },
];
const TINY_ROOM_MATERIALS = [
  { name: 'Baked_Floor', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } },
  { name: 'Baked_White', pbrMetallicRoughness: { baseColorFactor: [0.9, 0.9, 0.9, 1], metallicFactor: 0, roughnessFactor: 1 } },
  { name: 'Glass', alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorFactor: [0.1, 0.2, 0.3, 0.7], metallicFactor: 0, roughnessFactor: 0.1 } },
];

// parts: quads as above; png: Buffer for texture 0, or null for no texture;
// edit: optional function that changes the glTF JSON before it is written.
function buildGlb(parts, materials, png, edit = null) {
  const bufs = []; let offset = 0;
  const bufferViews = []; const accessors = []; const meshes = []; const nodes = [];
  function push(buf, target) {
    const pad = (4 - (buf.length % 4)) % 4;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, ...(target ? { target } : {}) });
    bufs.push(buf, Buffer.alloc(pad)); offset += buf.length + pad;
    return bufferViews.length - 1;
  }

  for (const part of parts) {
    const pos = new Float32Array(part.v.flat());
    const nrm = new Float32Array([].concat(...part.v.map(() => part.normal)));
    const uv = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
    const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
    const min = [0, 1, 2].map((k) => Math.min(...part.v.map((p) => p[k])));
    const max = [0, 1, 2].map((k) => Math.max(...part.v.map((p) => p[k])));
    const a = accessors.length;
    accessors.push({ bufferView: push(Buffer.from(pos.buffer), 34962), componentType: 5126, count: 4, type: 'VEC3', min, max });
    accessors.push({ bufferView: push(Buffer.from(nrm.buffer), 34962), componentType: 5126, count: 4, type: 'VEC3' });
    accessors.push({ bufferView: push(Buffer.from(uv.buffer), 34962), componentType: 5126, count: 4, type: 'VEC2' });
    accessors.push({ bufferView: push(Buffer.from(idx.buffer), 34963), componentType: 5123, count: 6, type: 'SCALAR' });
    meshes.push({ name: part.name, primitives: [{ attributes: { POSITION: a, NORMAL: a + 1, TEXCOORD_0: a + 2 }, indices: a + 3, material: part.mat }] });
    nodes.push({ name: part.name, mesh: meshes.length - 1 });
  }
  const imgView = png ? push(png) : null;

  const json = {
    asset: { version: '2.0', generator: 'ArchView360 test fixture' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes, meshes, accessors, bufferViews,
    buffers: [{ byteLength: offset }],
    ...(png ? {
      images: [{ bufferView: imgView, mimeType: 'image/png' }],
      samplers: [{ magFilter: 9729, minFilter: 9987 }],
      textures: [{ source: 0, sampler: 0 }],
    } : {}),
    materials,
  };
  if (edit) edit(json);

  let jsonBuf = Buffer.from(JSON.stringify(json));
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(bufs);
  const header = Buffer.alloc(12); const jh = Buffer.alloc(8); const bh = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + bin.length, 8);
  jh.writeUInt32LE(jsonBuf.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, jsonBuf, bh, bin]);
}

// One building, 8 m x 6 m, in two files. '1F': floor at y = 0, ceiling at
// 2.8 m, a straight stair of 15 risers of 0.2 m (treads 0.25 m, x from -2 to
// 1.75 at z 2..3) up to a landing at y = 3, and a 0.5 m bench (x 2..3,
// z -2..-1) standing on the floor. '2F': floor at y = 3, ceiling at 5.8 m.
function twoStoreyGlb(level) {
  const up = [0, 1, 0]; const down = [0, -1, 0];
  const parts = [];
  const rect = (name, x0, x1, z0, z1, y, n) => parts.push({
    name, mat: 0, normal: n,
    v: n[1] > 0 ? quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]) : quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]),
  });
  if (level === '1F') {
    rect('Floor1F', -4, 4, -3, 3, 0, up);
    rect('Ceiling1F', -4, 4, -3, 3, 2.8, down);
    for (let k = 1; k <= 15; k++) rect(`Tread${k}`, -2 + 0.25 * (k - 1), -2 + 0.25 * k, 2, 3, Math.round(k * 0.2 * 100) / 100, up);
    rect('Landing', 1.75, 4, 2, 3, 3, up);
    rect('Bench', 2, 3, -2, -1, 0.5, up);
  } else {
    rect('Floor2F', -4, 4, -3, 3, 3, up);
    rect('Ceiling2F', -4, 4, -3, 3, 5.8, down);
  }
  return buildGlb(parts, [TINY_ROOM_MATERIALS[1]], null);
}

// A 4 m x 4 m floor whose texture points outside the file (images[0].uri is an
// https URL), for the test that the page does not fetch what a glb refers to.
function externalUriGlb() {
  const parts = [{ name: 'Floor', mat: 0, normal: [0, 1, 0], v: quad([-2, 0, 2], [2, 0, 2], [2, 0, -2], [-2, 0, -2]) }];
  const mat = { name: 'Remote', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 } };
  return buildGlb(parts, [mat], null, (json) => {
    json.images = [{ uri: 'https://example.com/external-texture.png' }];
    json.textures = [{ source: 0 }];
  });
}

module.exports = { buildGlb, twoStoreyGlb, externalUriGlb };

if (require.main === module) {
  const png = fs.readFileSync(path.join(__dirname, 'fixture-a.png'));
  const out = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, 'tiny-room.glb');
  fs.writeFileSync(out, buildGlb(TINY_ROOM, TINY_ROOM_MATERIALS, png));
  console.log(`wrote ${out}`);
}
