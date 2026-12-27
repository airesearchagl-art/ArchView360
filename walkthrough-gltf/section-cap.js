// Section caps for the shape review mode: closes the cut of a solid with flat
// polygons, so that it reads as solid and not as a hollow shell.
//
// Geometry only (no scene, no material). Lengths are metres in the model's own
// axes (X, Y, Z up); a plane is "axis = c". Works part by part: a part is one
// SketchUp group or component's own faces, numbered by skp-html-converter in
// userData.ranges = [[member, start, count, part], ...].

import { ShapeUtils, Vector2 } from 'three';

const world2model = (m, x, y, z, out) => { // model (X, Y, Z) = world (x, -z, y)
  out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[1] = -(m[2] * x + m[6] * y + m[10] * z + m[14]);
  out[2] = m[1] * x + m[5] * y + m[9] * z + m[13];
};

// Extent of each range on the three axes, kept with the mesh.
function extents(mesh) {
  if (mesh.userData.extents) return mesh.userData.extents;
  const pos = mesh.geometry.attributes.position.array; const idx = mesh.geometry.index.array; const m = mesh.matrixWorld.elements;
  const p = [0, 0, 0];
  const list = mesh.userData.ranges.map(([, start, count]) => {
    const e = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = start; i < start + count; i++) {
      const k = idx[i] * 3;
      world2model(m, pos[k], pos[k + 1], pos[k + 2], p);
      for (let a = 0; a < 3; a++) { if (p[a] < e[a]) e[a] = p[a]; if (p[a] > e[a + 3]) e[a + 3] = p[a]; }
    }
    return e;
  });
  Object.defineProperty(mesh.userData, 'extents', { value: list, enumerable: false });
  return list;
}

const lower = (p, q) => p[0] < q[0] || (p[0] === q[0] && (p[1] < q[1] || (p[1] === q[1] && p[2] < q[2])));

// Where the edge p-q meets the plane. The same two ends give the same bits
// whichever triangle asks, so segments can be joined by exact comparison.
function meet(p, q, axis, c, u, v) {
  if (lower(q, p)) [p, q] = [q, p];
  const t = (c - p[axis]) / (q[axis] - p[axis]);
  if (t <= 0) return [p[u], p[v]];
  if (t >= 1) return [q[u], q[v]];
  return [p[u] + t * (q[u] - p[u]), p[v] + t * (q[v] - p[v])];
}

// Joins segments into closed rings. A chain that does not close means that the
// part is not a closed solid here.
function join(segments) {
  const at = new Map();
  const key = (p) => `${p[0]},${p[1]}`;
  segments.forEach((s, i) => { for (const p of s) { const k = key(p); if (at.has(k)) at.get(k).push(i); else at.set(k, [i]); } });
  const used = new Uint8Array(segments.length); const rings = []; const loose = [];
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const ring = [segments[i][0]]; let end = segments[i][1]; const home = key(segments[i][0]);
    while (key(end) !== home) {
      ring.push(end);
      const n = at.get(key(end)).find((j) => !used[j]);
      if (n === undefined) break;
      used[n] = 1;
      end = key(segments[n][0]) === key(end) ? segments[n][1] : segments[n][0];
    }
    if (key(end) === home) { if (ring.length > 2) rings.push(ring); } else loose.push(ring);
  }
  return { rings, loose };
}

// Drops points on a straight line (triangle diagonals of flat faces). Points that
// all but coincide are made one first: where the plane passes just beside a corner,
// each of the two would take the other for the end of a straight line, and both go.
function simplify(all) {
  const ring = []; const same = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 5e-6; // 0.005 mm
  for (const p of all) if (!ring.length || !same(p, ring[ring.length - 1])) ring.push(p);
  while (ring.length > 1 && same(ring[0], ring[ring.length - 1])) ring.pop();
  const out = ring.filter((p, i) => {
    const a = ring[(i + ring.length - 1) % ring.length]; const b = ring[(i + 1) % ring.length];
    const ux = p[0] - a[0]; const uy = p[1] - a[1]; const vx = b[0] - p[0]; const vy = b[1] - p[1];
    return Math.abs(ux * vy - uy * vx) > 2e-6 * Math.max(Math.hypot(ux, uy), Math.hypot(vx, vy)) || ux * vx + uy * vy < 0; // 0.002 mm off the line, or more
  });
  return out.length > 2 ? out : null;
}

export function inRing(p, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]; const b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
export const inFace = (p, f) => p[0] >= f.box[0] && p[1] >= f.box[1] && p[0] <= f.box[2] && p[1] <= f.box[3] && inRing(p, f.outer) && !f.holes.some((h) => inRing(p, h));

const area = (r) => Math.abs(r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;

// Rings of one part -> faces with holes, by how deep each ring lies inside the
// others. The direction of the rings is not used: SketchUp models often have
// reversed faces.
function facesOf(rings) {
  const list = rings.map((ring) => ({ ring, area: area(ring), probe: [(ring[0][0] + ring[1][0]) / 2, (ring[0][1] + ring[1][1]) / 2] })).filter((r) => r.area > 1e-10);
  for (const r of list) r.around = list.filter((o) => o !== r && o.area > r.area && inRing(r.probe, o.ring));
  return list.filter((r) => r.around.length % 2 === 0).map((r) => {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of r.ring) { box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); }
    return { outer: r.ring, holes: list.filter((h) => h.around.length === r.around.length + 1 && h.around.includes(r)).map((h) => h.ring), area: r.area, box };
  });
}

// meshes: [{ mesh, owner, see }] (owner: any value given back; see: the material lets light through)
// -> { faces: [{ owner, member, see, outer, holes, area, box, triangles }], open: [{ owner, member, lines }] }
export function cut(meshes, axis, at) {
  const c = at - 1e-5; // a face that ends exactly at the plane counts as cut, whatever the rounding of its numbers
  const u = (axis + 1) % 3; const v = (axis + 2) % 3;
  const parts = new Map(); const P = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const { mesh, owner, see } of meshes) {
    const pos = mesh.geometry.attributes.position.array; const idx = mesh.geometry.index.array; const m = mesh.matrixWorld.elements;
    const ext = extents(mesh);
    mesh.userData.ranges.forEach(([member, start, count, part], r) => {
      if (!(ext[r][axis] < c && ext[r][axis + 3] >= c)) return;
      if (!parts.has(owner)) parts.set(owner, new Map());
      const mine = parts.get(owner); const id = part ?? `m${member}`;
      let g = mine.get(id);
      if (!g) mine.set(id, g = { owner, member, see: true, segments: [] });
      g.see = g.see && see;
      for (let i = start; i < start + count; i += 3) {
        for (let k = 0; k < 3; k++) { const j = idx[i + k] * 3; world2model(m, pos[j], pos[j + 1], pos[j + 2], P[k]); }
        const s = P.map((p) => p[axis] >= c);
        if (s[0] === s[1] && s[1] === s[2]) continue;
        const ends = [];
        for (let k = 0; k < 3; k++) if (s[k] !== s[(k + 1) % 3]) ends.push(meet(P[k].slice(), P[(k + 1) % 3].slice(), axis, c, u, v));
        if (ends[0][0] !== ends[1][0] || ends[0][1] !== ends[1][1]) g.segments.push(ends);
      }
    });
  }
  const faces = []; const open = [];
  for (const mine of parts.values()) {
    for (const g of mine.values()) {
      if (!g.segments.length) continue;
      const { rings, loose } = join(g.segments);
      for (const f of facesOf(rings.map(simplify).filter(Boolean))) {
        const V = (r) => r.map((p) => new Vector2(p[0], p[1]));
        faces.push({ owner: g.owner, member: g.member, see: g.see, ...f, triangles: ShapeUtils.triangulateShape(V(f.outer), f.holes.map(V)) });
      }
      if (loose.length) open.push({ owner: g.owner, member: g.member, lines: loose });
    }
  }
  return { faces, open };
}

// Outlines of the faces, without the pieces that lie inside another face: where
// two solids overlap they read as one. An edge that only touches is kept.
export function outlines(faces) {
  const CELL = 2; const grid = new Map();
  const cells = (x0, y0, x1, y1, f) => { for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) f(`${i},${j}`); };
  faces.forEach((f, n) => cells(...f.box, (k) => { if (grid.has(k)) grid.get(k).push(n); else grid.set(k, [n]); }));
  const out = [];
  faces.forEach((f, n) => {
    for (const ring of [f.outer, ...f.holes]) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const x0 = Math.min(a[0], b[0]); const x1 = Math.max(a[0], b[0]); const y0 = Math.min(a[1], b[1]); const y1 = Math.max(a[1], b[1]);
        const near = new Set();
        cells(x0, y0, x1, y1, (k) => { for (const m of grid.get(k) || []) { const q = faces[m].box; if (m !== n && faces[m].see === f.see && q[0] < x1 + 1e-6 && q[2] > x0 - 1e-6 && q[1] < y1 + 1e-6 && q[3] > y0 - 1e-6) near.add(m); } });
        if (!near.size) { out.push(a, b); return; }
        const d = [b[0] - a[0], b[1] - a[1]]; const len = Math.hypot(...d);
        if (len < 1e-7) return;
        const side = [(-d[1] / len) * 5e-5, (d[0] / len) * 5e-5]; // 0.05 mm to each side
        const stops = [0, 1];
        for (const m of near) for (const r of [faces[m].outer, ...faces[m].holes]) r.forEach((p, k) => {
          const q = r[(k + 1) % r.length]; const e = [q[0] - p[0], q[1] - p[1]];
          const det = d[0] * e[1] - d[1] * e[0]; const w = [p[0] - a[0], p[1] - a[1]];
          if (Math.abs(det) > 1e-12) { const t = (w[0] * e[1] - w[1] * e[0]) / det; if (t > 0 && t < 1) stops.push(t); } else for (const z of [p, q]) { const t = ((z[0] - a[0]) * d[0] + (z[1] - a[1]) * d[1]) / (len * len); if (t > 0 && t < 1) stops.push(t); }
        });
        stops.sort((x, y) => x - y);
        for (let k = 0; k + 1 < stops.length; k++) {
          if ((stops[k + 1] - stops[k]) * len < 1e-6) continue;
          const t = (stops[k] + stops[k + 1]) / 2; const c = [a[0] + d[0] * t, a[1] + d[1] * t];
          const l = [c[0] + side[0], c[1] + side[1]]; const r = [c[0] - side[0], c[1] - side[1]];
          if (![...near].some((m) => inFace(l, faces[m]) && inFace(r, faces[m]))) out.push([a[0] + d[0] * stops[k], a[1] + d[1] * stops[k]], [a[0] + d[0] * stops[k + 1], a[1] + d[1] * stops[k + 1]]);
        }
      });
    }
  });
  return out;
}
