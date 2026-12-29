// ArchView360 — shape review: normals that let a round thing look round.
//
// A ball or a pipe in a glb is made of small flat faces. When the file gives every face its own
// normal, light falls on each as on a flat plate. Here a second set of normals is worked out for the
// fine drawing (shape-quality.js). The shape itself, and with it sizes, picking and cuts, stays as it is.
//
// What counts as round: small faces of about the same width that turn a little from one to the next, and go
// on turning the same way. So a box, a bevel, a ramp or a roof stays sharp. Where the file itself gives a
// normal that is not that of its face (SketchUp: soft edges), the file is right.

const ROUND = {
  turn: Math.cos(32 * Math.PI / 180), // from one face to the next, at most: a circle of 12 and more
  flat: Math.cos(0.3 * Math.PI / 180), // less than this is one and the same face
  wide: 1.2,                          // m, a face across the turn, at most
  like: 3.5,                          // widths of two neighbours, at most this much apart
  corners: 200,                       // of one face, at most
  triangles: 1.5e6,                   // of one mesh, at most
};
const STEP = 4096;                    // rounds of a loop between two chances to stop

// A generator, so that a big mesh does not hold up the picture: next() until done. The value is an Int16Array,
// four per vertex (0, 0, 0, 0: as the file says), or null when nothing in it is round. scale: metres per unit.
export function* softNormals(geo, scale = 1) {
  const pos = geo.attributes.position; const nor = geo.attributes.normal; const idx = geo.index?.array; const N = pos?.count || 0;
  if (!idx || !nor || idx.length / 3 > ROUND.triangles || idx.length < 12) return null;
  const T = Math.floor(idx.length / 3);

  // ---- the same place (to a hundredth of a mm) is one point, however many faces meet there
  const grid = 1e5 * scale; const G = new Float64Array(N * 3); const P = new Float64Array(N * 3); const at = new Int32Array(N); let points = 0;
  {
    let size = 1024; while (size < N * 2) size *= 2; const slot = new Int32Array(size).fill(-1);
    for (let i = 0; i < N; i++) {
      if (i % STEP === 0) yield;
      const x = pos.getX(i); const y = pos.getY(i); const z = pos.getZ(i); const u = Math.round(x * grid); const v = Math.round(y * grid); const w = Math.round(z * grid);
      let h = Math.imul(u, 73856093) ^ Math.imul(v, 19349663) ^ Math.imul(w, 83492791); h = (h ^ (h >>> 15)) & (size - 1);
      for (;;) {
        const p = slot[h]; if (p < 0) { slot[h] = points; G[points * 3] = u; G[points * 3 + 1] = v; G[points * 3 + 2] = w; P[points * 3] = x; P[points * 3 + 1] = y; P[points * 3 + 2] = z; at[i] = points++; break; }
        if (G[p * 3] === u && G[p * 3 + 1] === v && G[p * 3 + 2] === w) { at[i] = p; break; }
        h = (h + 1) & (size - 1);
      }
    }
  }

  // ---- triangles: their normal, and whether the file draws them flat (1: along it, -1: against it, 0: no)
  const F = new Float64Array(T * 3); const side = new Int8Array(T); let any = 0;
  for (let t = 0; t < T; t++) {
    if (t % STEP === 0) yield;
    const a = at[idx[t * 3]] * 3; const b = at[idx[t * 3 + 1]] * 3; const c = at[idx[t * 3 + 2]] * 3;
    const ux = P[b] - P[a]; const uy = P[b + 1] - P[a + 1]; const uz = P[b + 2] - P[a + 2]; const vx = P[c] - P[a]; const vy = P[c + 1] - P[a + 1]; const vz = P[c + 2] - P[a + 2];
    let x = uy * vz - uz * vy; let y = uz * vx - ux * vz; let z = ux * vy - uy * vx; const l = Math.hypot(x, y, z); if (!(l > 1e-14)) continue; x /= l; y /= l; z /= l;
    F[t * 3] = x; F[t * 3 + 1] = y; F[t * 3 + 2] = z; let s = 0;
    for (let k = 0; k < 3; k++) { const i = idx[t * 3 + k]; const p = nor.getX(i); const r = nor.getY(i); const w = nor.getZ(i); const d = (x * p + y * r + z * w) / (Math.hypot(p, r, w) || 1); const q = d > 0.9995 ? 1 : d < -0.9995 ? -1 : 0; if (!q || (k && q !== s)) { s = 0; break; } s = q; }
    side[t] = s; if (s) any++;
  }
  if (any < 3) return null;

  // ---- edges with exactly two triangles that run round it the same way
  const E = T * 3; const mate = new Int32Array(E).fill(-1); // corner k of t starts the edge k
  {
    let size = 1024; while (size < E * 2) size *= 2; const slot = new Int32Array(size).fill(-1); const more = new Uint8Array(E);
    for (let e = 0; e < E; e++) {
      if (e % STEP === 0) yield;
      const t = Math.floor(e / 3); if (!side[t]) continue; const k = e % 3; const a = at[idx[e]]; const b = at[idx[t * 3 + (k + 1) % 3]]; if (a === b) continue;
      const lo = Math.min(a, b); const hi = Math.max(a, b); let h = Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663); h = (h ^ (h >>> 13)) & (size - 1);
      for (;;) {
        const o = slot[h]; if (o < 0) { slot[h] = e; break; }
        const u = Math.floor(o / 3); const oa = at[idx[o]]; const ob = at[idx[u * 3 + (o % 3 + 1) % 3]];
        if (Math.min(oa, ob) === lo && Math.max(oa, ob) === hi) {
          if (mate[o] < 0 && !more[o]) { if (oa === b && side[u] === side[t]) { mate[o] = e; mate[e] = o; } else more[o] = 1; } else { if (mate[o] >= 0) mate[mate[o]] = -1; mate[o] = -1; more[o] = 1; }
          break;
        }
        h = (h + 1) & (size - 1);
      }
    }
  }
  const find = (up, i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const dot = (t, u) => F[t * 3] * F[u * 3] + F[t * 3 + 1] * F[u * 3 + 1] + F[t * 3 + 2] * F[u * 3 + 2];

  // ---- flat faces: triangles in one plane. Then the edges between them that may be part of something round.
  const face = new Int32Array(T); for (let t = 0; t < T; t++) face[t] = t;
  const bend = [];
  for (let e = 0; e < E; e++) {
    if (e % STEP === 0) yield;
    const o = mate[e]; if (o < e) continue; const t = Math.floor(e / 3); const u = Math.floor(o / 3); const d = dot(t, u);
    if (d >= ROUND.flat) face[find(face, t)] = find(face, u); else if (d >= ROUND.turn) bend.push(e);
  }
  if (bend.length < 2) return null;
  const wanted = new Map(); // the faces beside them -> their points
  for (let i = 0; i < bend.length; i++) { if (i % STEP === 0) yield; for (const x of [bend[i], mate[bend[i]]]) wanted.set(find(face, Math.floor(x / 3)), []); }
  for (let t = 0; t < T; t++) { if (t % STEP === 0) yield; const l = side[t] && wanted.get(find(face, t)); if (l && l.length <= ROUND.corners * 3) l.push(at[idx[t * 3]], at[idx[t * 3 + 1]], at[idx[t * 3 + 2]]); }
  // how far a face reaches from one of its edges, in metres
  const reach = (list, a, b) => {
    const dx = P[b * 3] - P[a * 3]; const dy = P[b * 3 + 1] - P[a * 3 + 1]; const dz = P[b * 3 + 2] - P[a * 3 + 2]; const l = Math.hypot(dx, dy, dz) || 1; let most = 0;
    for (const p of list) { const x = P[p * 3] - P[a * 3]; const y = P[p * 3 + 1] - P[a * 3 + 1]; const z = P[p * 3 + 2] - P[a * 3 + 2]; const h = Math.hypot(y * dz - z * dy, z * dx - x * dz, x * dy - y * dx) / l; if (h > most) most = h; }
    return most * scale;
  };
  const turns = new Map(); const good = []; // face -> how many of its edges bend out, and in
  for (let i = 0; i < bend.length; i++) {
    if (i % 256 === 0) yield;
    const e = bend[i]; const o = mate[e]; const t = Math.floor(e / 3); const u = Math.floor(o / 3); const f = find(face, t); const g = find(face, u); const lf = wanted.get(f); const lg = wanted.get(g);
    if (f === g || lf.length > ROUND.corners * 3 || lg.length > ROUND.corners * 3) continue;
    const a = at[idx[e]]; const b = at[idx[t * 3 + (e % 3 + 1) % 3]]; const w = reach(lf, a, b); const v = reach(lg, a, b);
    if (Math.max(w, v) > ROUND.wide || Math.max(w, v) > Math.min(w, v) * ROUND.like) continue;
    const far = at[idx[u * 3 + (o % 3 + 2) % 3]]; const out = F[t * 3] * (P[far * 3] - P[a * 3]) + F[t * 3 + 1] * (P[far * 3 + 1] - P[a * 3 + 1]) + F[t * 3 + 2] * (P[far * 3 + 2] - P[a * 3 + 2]) < 0 ? 0 : 1;
    for (const x of [f, g]) { if (!turns.has(x)) turns.set(x, [0, 0]); turns.get(x)[out]++; }
    good.push([e, f, g, out]);
  }

  // ---- the corners that are lit as one: round a point, across flat and round edges
  const one = new Int32Array(E); for (let e = 0; e < E; e++) one[e] = e;
  const next = (e) => e - e % 3 + (e % 3 + 1) % 3;
  const join = (e) => { const o = mate[e]; one[find(one, e)] = find(one, next(o)); one[find(one, next(e))] = find(one, o); };
  let round = 0; for (const [e, f, g, out] of good) if (turns.get(f)[out] > 1 || turns.get(g)[out] > 1) { join(e); round++; } // goes on turning
  if (!round) return null;
  for (let e = 0; e < E; e++) { if (e % STEP === 0) yield; const o = mate[e]; if (o > e && dot(Math.floor(e / 3), Math.floor(o / 3)) >= ROUND.flat) join(e); }
  const sum = new Float64Array(E * 3);
  for (let e = 0; e < E; e++) { // each face counts by its angle at the point
    if (e % STEP === 0) yield;
    const t = Math.floor(e / 3); if (!side[t]) continue; const a = at[idx[e]] * 3; const b = at[idx[next(e)]] * 3; const c = at[idx[next(next(e))]] * 3;
    const ux = P[b] - P[a]; const uy = P[b + 1] - P[a + 1]; const uz = P[b + 2] - P[a + 2]; const vx = P[c] - P[a]; const vy = P[c + 1] - P[a + 1]; const vz = P[c + 2] - P[a + 2];
    const w = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / (Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz) || 1)))); const r = find(one, e) * 3;
    sum[r] += F[t * 3] * w; sum[r + 1] += F[t * 3 + 1] * w; sum[r + 2] += F[t * 3 + 2] * w;
  }
  const out = new Int16Array(N * 4); const of = new Int32Array(N).fill(-1); let some = false;
  for (let e = 0; e < E; e++) {
    if (e % STEP === 0) yield;
    const t = Math.floor(e / 3); const s = side[t]; if (!s) continue; const i = idx[e]; const r = find(one, e);
    if (of[i] >= 0) { if (of[i] !== r) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 0; of[i] = E; } continue; } // one vertex for two things: as the file says
    of[i] = r; const x = sum[r * 3]; const y = sum[r * 3 + 1]; const z = sum[r * 3 + 2]; const l = Math.hypot(x, y, z); const d = (x * F[t * 3] + y * F[t * 3 + 1] + z * F[t * 3 + 2]) / (l || 1);
    if (!(l > 0) || d > 0.99999 || d < 0.7) continue; // flat, or not to be believed
    out[i * 4] = Math.round(x / l * s * 32767); out[i * 4 + 1] = Math.round(y / l * s * 32767); out[i * 4 + 2] = Math.round(z / l * s * 32767); some = true;
  }
  return some ? out : null;
}
