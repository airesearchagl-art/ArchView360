// Makes the meshopt-compressed fixtures (EXT_meshopt_compression, container only:
// every mesh view is encoded as it is; nodes, extras, accessors stay) from the
// fictional shape_1F.glb / shape_2F.glb. No real project data.
//
//   npm i --no-save meshoptimizer@0.22
//   node tests/fixtures/make-meshopt-glb.mjs tests/fixtures/shape_1F.glb tests/fixtures/shape_1F_meshopt.glb
//   node tests/fixtures/make-meshopt-glb.mjs tests/fixtures/shape_1F.glb tests/fixtures/heavy_1F_meshopt.glb 60
//
// The third argument adds a mesh that no node places, whose vertices (all zero)
// unpack to that many MB: a small file that is large once read, for the check
// before floors are shown together (shape-review.js HEAVY).
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder } from 'meshoptimizer/meshopt_encoder.module.js';

await MeshoptEncoder.ready;
const parse = (b) => { const n = b.readUInt32LE(12); const o = 20 + n; return { json: JSON.parse(b.subarray(20, o)), bin: b.subarray(o + 8, o + 8 + b.readUInt32LE(o)) }; };
function build(json, bin) {
  let j = Buffer.from(JSON.stringify(json)); j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
  bin = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const h = Buffer.alloc(20); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + bin.length, 8); h.writeUInt32LE(j.length, 12); h.write('JSON', 16);
  const c = Buffer.alloc(8); c.writeUInt32LE(bin.length, 0); c.write('BIN\0', 4);
  return Buffer.concat([h, j, c, bin]);
}
const SZ = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }; const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function compress(b, ext = 'EXT_meshopt_compression') {
  const { json, bin } = parse(b); const j = structuredClone(json); const mode = [];
  for (const m of j.meshes) for (const p of m.primitives) { if (p.indices !== undefined) mode[j.accessors[p.indices].bufferView] = (p.mode ?? 4) === 4 ? 'TRIANGLES' : 'INDICES'; for (const a of Object.values(p.attributes)) mode[j.accessors[a].bufferView] = 'ATTRIBUTES'; }
  const stride = []; for (const a of j.accessors) stride[a.bufferView] = j.bufferViews[a.bufferView].byteStride || SZ[a.componentType] * N[a.type];
  const out = []; let at = 0;
  const put = (u) => { const o = at; out.push(Buffer.from(u)); at += u.length; const pad = (4 - (at % 4)) % 4; if (pad) { out.push(Buffer.alloc(pad)); at += pad; } return o; };
  j.bufferViews.forEach((v, i) => {
    const src = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
    if (!mode[i]) { v.byteOffset = put(src); return; } // pictures
    const count = v.byteLength / stride[i]; const e = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(src), count, stride[i], mode[i]);
    if (e.length >= v.byteLength) { v.byteOffset = put(src); return; }
    v.extensions = { [ext]: { buffer: 0, byteOffset: put(e), byteLength: e.length, byteStride: stride[i], count, mode: mode[i] } }; v.buffer = 1;
  });
  j.buffers = [{ byteLength: at }, { byteLength: json.buffers[0].byteLength, extensions: { [ext]: { fallback: true } } }];
  for (const k of ['extensionsUsed', 'extensionsRequired']) j[k] = [...new Set([...(j[k] || []), ext])];
  return build(j, Buffer.concat(out));
}
const [src, dst, padMB = 0] = process.argv.slice(2);
let b = readFileSync(src);
if (Number(padMB)) {
  const { json, bin } = parse(b); const j = structuredClone(json);
  const count = Math.floor(Number(padMB) * 1e6 / 12); const off = bin.length + ((4 - (bin.length % 4)) % 4);
  j.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: count * 12, target: 34962 });
  j.accessors.push({ bufferView: j.bufferViews.length - 1, componentType: 5126, count, type: 'VEC3', min: [0, 0, 0], max: [0, 0, 0] });
  j.meshes.push({ name: 'unplaced padding', primitives: [{ attributes: { POSITION: j.accessors.length - 1 }, mode: 0 }] });
  const all = Buffer.concat([bin, Buffer.alloc(off - bin.length + count * 12)]); j.buffers[0].byteLength = all.length;
  b = build(j, all);
}
const c = compress(b);
writeFileSync(dst, c);
console.log(dst, `${b.length} -> ${c.length} bytes`);
