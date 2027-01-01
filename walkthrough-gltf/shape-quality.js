// ArchView360 — shape review: how fine a room is drawn for someone who walks in it.
//
//   light     lit, no reflections, no shades. Also used from outside, in a cut and in VR.
//   standard  the gloss of the glb (roughness, metal, normal maps) under a plain room light, shades
//             where surfaces meet (under furniture, along walls), a soft shadow under the furniture,
//             sharper pictures at a low angle.
//   high      the same, finer; pictures with a little relief; round things that are made of flat faces lit
//             as round (shape-smooth.js); a faint glow round what shines; and the glass that takes the most
//             of the view reflects the room: soft while one moves, clear a moment after one stops.
//
// The room light is set so that a surface comes out near the colour that the glb gives it, whichever way
// it faces: a white ceiling is white. tests/e2e/walkthrough-gltf-light.spec.js holds it to that with a
// colour chart. Only what is brighter than 0.8 is eased towards white; below that no colour is bent.
//
// Nothing is written into the glb or its light materials: a second material is made for each, and
// the meshes change over. Everything made here is freed again with the model. What goes wrong
// (no memory for a picture, a shader, a lost graphics card, too slow) ends in `light`, once said.
//
// Shades: the depth of what is solid and the way it faces, drawn first, tell where a point is hemmed in
// (scalable ambient obscurance, McGuire et al. 2012), twice: widely and faintly for the room, narrowly for thin grooves
// and joints. Grooves of any other width, up to a hand, take a shade by how much stands close round them on the average
// of twelve ways, walls and furniture left out. A rim round the picture is looked at as well, or the shades would end
// before its edge. Each point of a face takes the shade of its own depth, so none leaks over an edge. Drawn new whenever
// the eye or a door moves, so a door leaves no shade behind. They take from the light of the room only: what shines,
// and glass, stay as they are.
//
// Shadow: one light from straight above, seen by nothing higher than a door, so that walls, beams and
// ceilings throw none. It is drawn when something comes, goes or moves, or the eye gets far, not per picture.

import * as THREE from 'three';
import { softNormals } from './shape-smooth.js';

export const MODES = [['light', '軽量'], ['standard', '標準'], ['high', '高精細']];
const nameOf = (m) => MODES.find(([k]) => k === m)[1];
const KEY = 'gw-quality';             // what was chosen on this device

const SPEC = {
  standard: { scale: 0.5, pixels: 1.3e6, samples: 12, steps: 12, shadow: 1024 }, // of the shades: their size against the picture, and at most; looks round a point, and steps each of twelve ways for the grooves; px of the shadow
  high: { scale: 1, pixels: 4.2e6, samples: 24, steps: 8, shadow: 1024 },
};
const COARSE = 2.6e6;                 // pixels of the picture itself: only when `standard` is too slow at its full size
const SHADE = { radius: 0.45, full: 0.35, deep: 0.45, near: 0.045, nearFrom: 0.06, nearFull: 0.24, nearDeep: 0.5, groove: 0.2, close: 0.1, steep: 0.14, out: 0.045, grooveFrom: 0.15, grooveFull: 0.45, grooveDeep: 0.65, side: 1.4, reach: 30 }; // m; hemmed in so much (0 to 1) -> so dark; the same for thin grooves and joints, which are more hemmed in than a corner; broad grooves: m looked at, and m from a side to the other one and to its mouth; what stands or falls away less steeply is nothing (sine); m that something stands out and counts in full; hemmed in so much -> so dark; how much a side counts against the bottom; m
const RIM = 0.06;                    // of the height: so much round the picture is looked at as well, for the shades near its edge
const ROOM = { env: 0.25, metal: 2.4, sky: 1.05, ground: 2.14, top: 0.65 }; // the gloss, how much more of it on metal (that has no colour but what it mirrors), the light all round: from above, from below against that, and the one that throws the shadow
const SHADOW = { height: 2.1, below: 0.9, area: 32, slack: 3, step: 0.6, rest: 120 }; // m above the floor and under it; m square round the eye; m that the eye may leave its middle; m up or down; ms between two while something moves
const UNDER = '0.3';                 // of the light all round that is gone in the shadow
const GLOW = { least: 0.25, much: 1.4, most: 0.22 };      // how bright a face must shine, how much of it spreads, and at most: near a large one, a shining ceiling or a screen
const GLASS = { rough: 0.06, env: 2.4 };                   // clear, and the glb says nothing better than "matt"
const PANE = 0.08;                    // m: a pane of glass is not thicker
const PAIRS = 5e6;                    // pairs of faces that are looked at for it in one mesh, at most; with more, the mesh stays as it is
const RELIEF = 0.0012;                // m between the dark and the bright of a picture
const STILL = 150;                    // ms without moving: one stands
const SOFT = { small: 0.5, wide: 1 / 100, look: 200, wait: 400, in: 350, out: 180, clear: 600, blur: 250, most: 3000 }; // the reflection on the way: its size against the clear one; how far it is blurred, of its width; ms between two looks which glass it is, and at most for the answer; ms to come, to go, to get clear and to get soft again; and how long the first one is waited for
const SPARE = 6;                      // ms of a picture that may go into the round things, until they are done
const MIRROR = { size: 1024, triangles: 4e4, planes: 12, far: 15, least: 0.01, rough: 0.4 }; // px; of clear faces, at most; how many planes are looked at; m; share of the view; frosted glass shows no picture
const SLOW = { ms: 50, over: 3000, wait: 1500 };           // the middle frame of so many ms takes longer than this: one step down
const SOLID = 10; const SEEN = 11;    // layers: what casts shades; what a glass shows (VR uses 1 and 2)
const EASE = `{ vec3 c = gl_FragColor.rgb; float p = max(c.r, max(c.g, c.b)); // up to 0.8 as it is; above, towards white, never past it
  if (p > 0.8) { float q = 1.0 - 0.04 / (p - 0.6); c *= q / p; gl_FragColor.rgb = mix(c, vec3(q), 1.0 - 1.0 / (0.15 * (p - q) + 1.0)); } }`;

const quad = (fragmentShader, uniforms, more = {}) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, toneMapped: false, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
  vertexShader: 'varying vec2 at; void main() { at = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader, ...more });

const DEPTH = `
  uniform sampler2D depth; uniform vec2 range; varying vec2 at;
  float away(vec2 p) { float d = texture2D(depth, p).x; return range.x * range.y / (range.y - (range.y - range.x) * d); } // m in front of the eye`;
// Beside the two shades of a point goes its depth, in two bytes: who takes the shade sees at once whose it is.
const NEARNESS = 'vec2 write(float z) { float k = clamp(z / REACH, 0.0, 1.0) * 255.0; return vec2(floor(k) / 255.0, fract(k)); } float read(vec2 k) { return (floor(k.x * 255.0 + 0.5) + k.y) / 255.0 * REACH; }';
const SHADES = `${DEPTH}
  ${NEARNESS}
  uniform sampler2D facing; uniform vec2 px, open; uniform vec3 above, aside; uniform float scale;
  vec3 place(vec2 p, float z) { return vec3((p * 2.0 - 1.0) * open * z, -z); }
  // How much stands in front of the point c, that faces n, within R m (r points of the picture). Every look goes to the
  // middle of a point, where the depth was written: so next to nothing has to be forgiven (slack) and a groove counts.
  float hemmed(vec3 c, vec3 n, float R, float r, int looks, float turns, float turn, float slack) {
    float sum = 0.0;
    for (int i = 0; i < looks; i++) {
      float a = (float(i) + 0.5) / float(looks); float t = a * 6.2831853 * turns + turn;
      vec2 p = (floor((at + vec2(cos(t), sin(t)) * max(a * r, 1.0) * px) / px) + 0.5) * px;
      if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) continue;
      vec3 v = place(p, away(p)) - c; float vv = dot(v, v); float vn = dot(v, n) - slack;
      float f = max(R * R - vv, 0.0); sum += f * f * f * max(vn, 0.0) * inversesqrt(vv + 1e-8);
    }
    return sum / (0.457 * pow(R, 6.0) * float(looks)); // 0: open all round, 1: closed; where two walls meet about 0.3
  }
  vec2 seen(vec3 a) { return (floor((a.xy / (open * -a.z) * 0.5 + 0.5) / px) + 0.5) * px; }
  bool outside(vec2 p) { return p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0; }
  // How steeply things stand off the face (c, n) along e, within GROOVE m (x), how steeply the face falls away there,
  // within CLOSE m (y), and how much this way counts (z): not at all where something tall stands, a wall, a ceiling or
  // furniture. What stands out like a pipe or a rail counts less, for light comes in behind it. What only a few steps
  // meet is a thin bar: now met, now missed, it would leave grain on the wall behind.
  vec3 stands(vec3 c, vec3 n, vec3 e, float shift, float slack) {
    vec2 steep = vec2(0.0); float hits = 0.0, most = 0.0;
    for (int i = 0; i < GROOVE_STEPS; i++) {
      float k = (float(i) + shift) / float(GROOVE_STEPS); float r = GROOVE * k * sqrt(k); vec3 a = c + e * r; vec2 p = seen(a); if (a.z > -0.01 || outside(p)) break;
      vec3 v = place(p, away(p)) - c; float up = dot(v, n); if (abs(up) <= slack || up > GROOVE) continue;
      vec2 d = vec2(r * r + up * up, dot(v, v)); // what stands there is as high at that step; where it falls away, the edge is nearer than the step
      steep = max(steep, max(1.0 - d / vec2(GROOVE * GROOVE, CLOSE * CLOSE), 0.0) * vec2(up - slack, -up - slack) * inversesqrt(d)); most = max(most, up); if (up > 0.0) hits += 1.0;
    }
    return vec3(max(steep - STEEP, 0.0) * vec2(smoothstep(0.08, 0.4, hits / float(GROOVE_STEPS)) * (1.0 - smoothstep(OUT, GROOVE, most)), 1.0), 1.0 - smoothstep(OUT * 3.0, GROOVE, most));
  }
  float faced(vec3 c, vec3 n, float shift, float slack) { // how close by something stands opposite the face; 0: nothing
    for (int i = 0; i < 4; i++) {
      float k = (float(i) + shift) * 0.25; vec3 a = c + n * (CLOSE * k); vec2 p = seen(a); if (a.z > -0.01 || outside(p)) break;
      float d = -a.z - away(p); if (d > 2.0 * slack && d < GROOVE) return 1.0 - k;
    }
    return 0.0;
  }
  // How much a point is hemmed in by what stands close by and is low, on the average of twelve ways: a little in the
  // corner of a frame, much in a groove, evenly all along it. Or, on a side of a groove: the other side stands opposite,
  // and the face soon falls away, at the mouth.
  float groove(vec3 c, vec3 n, float shift, float slack) {
    vec3 t = cross(n, above); t = normalize(dot(t, t) > 0.05 ? t : cross(n, aside)); vec3 u = cross(n, t); // fixed to the building, or it would shimmer when the eye turns
    float opposite = faced(c, n, shift, slack) * smoothstep(0.1, 0.3, dot(n, -normalize(c))); // a side seen from almost beside it is thinner than a point: no dots
    float sum = 0.0, all = 0.0, falls = 0.0;
    for (int i = 0; i < 12; i++) {
      float q = 2.6179939 * float(i) + 0.2617994; vec3 a = stands(c, n, t * cos(q) + u * sin(q), fract(shift + 0.618 * float(i)), slack);
      sum += a.x; all += a.z; falls = max(falls, a.y); if (i == 5 && sum + opposite <= 0.0) return 0.0;
    }
    return max(smoothstep(GROOVE_FROM, GROOVE_FULL, sum / max(all, 4.0)), min(SIDE * opposite * falls, 1.0));
  }
  void main() {
    float z = away(at); gl_FragColor = vec4(1.0, 1.0, write(z));
    float r = RADIUS * scale / z; if (z > REACH || r < 2.0) return;
    vec3 c = place(at, z);
    vec3 n = texture2D(facing, at).xyz * 2.0 - 1.0;
    if (abs(dot(n, n) - 1.0) > 0.3) { // a mesh without normals: from the depth beside it
      float zl = away(at - vec2(px.x, 0.0)), zr = away(at + vec2(px.x, 0.0)), zd = away(at - vec2(0.0, px.y)), zu = away(at + vec2(0.0, px.y));
      vec3 dx = abs(zl - z) < abs(zr - z) ? c - place(at - vec2(px.x, 0.0), zl) : place(at + vec2(px.x, 0.0), zr) - c;
      vec3 dy = abs(zd - z) < abs(zu - z) ? c - place(at - vec2(0.0, px.y), zd) : place(at + vec2(0.0, px.y), zu) - c;
      n = cross(dx, dy);
    }
    n = normalize(n);
    float turn = 6.2831853 * fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
    float h = hemmed(c, n, RADIUS, min(r, 160.0), SAMPLES, 7.0, turn, 0.002 + 0.001 * z); float wide = DEEP * smoothstep(0.0, FULL, h);
    float q = NEAR * scale / z; float fine = q < 1.5 ? 0.0 : NEAR_DEEP * smoothstep(1.5, 4.0, q) * smoothstep(NEAR_FROM, NEAR_FULL, hemmed(c, n, NEAR, min(q, 60.0), NEAR_SAMPLES, 5.0, turn, 0.0005 + 0.0003 * z));
    float g = GROOVE * scale / z; if (g >= 2.0 && h > 0.004) { // nothing in front of it: no groove
      float slack = 0.001 + 0.0005 * z;
      fine = max(fine, GROOVE_DEEP * smoothstep(2.0, 6.0, g) * groove(c, n, turn / 6.2831853, slack)); }
    vec2 shade = 1.0 - vec2(wide, fine);
    gl_FragColor.xy = mix(shade, vec2(1.0), smoothstep(REACH * 0.6, REACH, z));
  }`;
const SOFTEN = `${NEARNESS}
  uniform sampler2D shades; uniform vec2 px; varying vec2 at;
  void main() { // along one direction, not across an edge
    vec4 c = texture2D(shades, at); float z = read(c.zw); vec2 sum = vec2(0.0), all = vec2(0.0);
    for (int i = -4; i <= 4; i++) { // the fine ones less, or a groove would be gone
      vec4 s = i == 0 ? c : texture2D(shades, at + float(i) * px); vec2 w = exp(-float(i * i) / vec2(10.0, 2.5)) * max(0.0, 1.0 - abs(read(s.zw) - z) / (0.03 + 0.02 * z));
      sum += w * s.xy; all += w;
    }
    gl_FragColor = vec4(sum / max(all, vec2(1e-4)), c.zw);
  }`;
// In a material: the shade of this face, not that of what lies behind its edge. Where an edge runs through a point of the
// picture, the shade there may belong to the other side: then the nearest one at this depth is taken (none: no shade).
// Without it every beam and pipe in front of a shaded ceiling has a ragged rim, whatever smooths the edges themselves.
const SHADED = `${NEARNESS.replaceAll('REACH', SHADE.reach.toFixed(1))}
  uniform sampler2D shades; uniform vec3 shadesPx; uniform float shaded;
  float shadeAt(float z) {
    float slack = 0.01 + 0.006 * z + 1.5 * fwidth(z); if (z > ${SHADE.reach.toFixed(1)}) return 1.0;
    ivec2 most = textureSize(shades, 0) - 1; vec2 p = gl_FragCoord.xy * shadesPx.xy + shadesPx.z - 0.5; ivec2 o = ivec2(floor(p + 0.01)); vec2 f = clamp(p - vec2(o), 0.0, 1.0);
    float sum = 0.0, all = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 k = ivec2(i & 1, i >> 1); float w = (k.x == 1 ? f.x : 1.0 - f.x) * (k.y == 1 ? f.y : 1.0 - f.y); if (w < 0.02) continue;
      vec4 s = texelFetch(shades, clamp(o + k, ivec2(0), most), 0); if (abs(read(s.zw) - z) < slack) { sum += w * s.x * s.y; all += w; }
    }
    if (all > 0.0) return sum / all;
    o = ivec2(floor(p + 0.5)); float best = 3.0 * slack; sum = 1.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec4 s = texelFetch(shades, clamp(o + ivec2(x, y), ivec2(0), most), 0); float d = abs(read(s.zw) - z); if (d < best) { best = d; sum = s.x * s.y; }
    }
    return sum;
  }`;
// The room in the glass: from behind it, softened by `soft` (0: clear). A tent of nine looks into the smaller copies.
const MIRRORED = `
  uniform sampler2D room; uniform float show, soft, wide; uniform vec3 n; uniform vec2 px; varying vec3 at;
  vec3 look(vec2 p, float l) { return min(textureLod(room, clamp(p, 0.0, 1.0), l).rgb, vec3(1.0)); }
  void main() {
    vec2 p = gl_FragCoord.xy * px; p.x = 1.0 - p.x; float f = pow(1.0 - abs(dot(normalize(cameraPosition - at), n)), 5.0);
    vec2 s = vec2(textureSize(room, 0)); float r = soft * wide * s.x; vec3 c;
    if (r < 0.05) c = look(p, 0.0); else {
      float l = max(0.0, log2(r)); vec2 d = r / s; c = 4.0 * look(p, l);
      c += 2.0 * (look(p + vec2(d.x, 0.0), l) + look(p - vec2(d.x, 0.0), l) + look(p + vec2(0.0, d.y), l) + look(p - vec2(0.0, d.y), l));
      c += look(p + d, l) + look(p - d, l) + look(p + vec2(d.x, -d.y), l) + look(p + vec2(-d.x, d.y), l); c /= 16.0;
    }
    gl_FragColor = linearToOutputTexel(vec4(c, 1.0)); gl_FragColor.a = show * min(0.1 + 0.9 * f, 0.5);
  }`;
// What shines, by itself, where nothing solid is in front of it; then spread, twice, the second time wider.
const SHINES = `uniform sampler2D depth, map; uniform vec2 range, px, inner; uniform vec3 color; uniform bool pictured; varying float z; varying vec2 st;
  void main() { float d = texture2D(depth, (gl_FragCoord.xy * px - 0.5) * inner + 0.5).x; float s = range.x * range.y / (range.y - (range.y - range.x) * d); if (z > s + 0.03 + 0.01 * z) discard;
    gl_FragColor = vec4(min(color * (pictured ? texture2D(map, st).rgb : vec3(1.0)), vec3(1.0)), 1.0); }`;
const SPREAD = `uniform sampler2D from; uniform vec2 px; varying vec2 at;
  void main() { vec4 s = vec4(0.0); float all = 0.0; for (int i = -6; i <= 6; i++) { float w = exp(-float(i * i) / 12.0); s += w * texture2D(from, at + float(i) * px); all += w; } gl_FragColor = s / all; }`;
const SHED = 'uniform sampler2D near, wide; uniform float much, most; varying vec2 at; void main() { vec3 c = much * (0.5 * texture2D(near, at).rgb + 1.3 * texture2D(wide, at).rgb); float p = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * min(1.0, most / max(p, 1e-4)), 1.0); }';

// A plain lit room, seen from its middle, for the gloss: light panels on a pale ceiling, grey walls, a darker floor.
function roomLight(renderer) {
  const room = new THREE.Scene(); const made = [];
  const add = (geo, value, x, y, z) => { const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); mat.color.setRGB(value, value, value); const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); room.add(m); made.push(geo, mat); };
  const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2);
  add(new THREE.BoxGeometry(12, 5, 12), 0.5, 0, 0, 0); add(flat(11.9, 11.9), 0.85, 0, 2.45, 0); add(flat(11.9, 11.9), 0.3, 0, -2.45, 0);
  for (const x of [-3.6, 0, 3.6]) add(flat(0.9, 9), 4.5, x, 2.4, 0);
  const make = new THREE.PMREMGenerator(renderer);
  try { return make.fromScene(room, 0.03); } finally { make.dispose(); for (const x of made) x.dispose(); }
}

// host = { scene, canvas, renderer, lights: { sky, sun }, usual(), floorY(), message(text), optional(node), left(node) }
//   usual: gives the two lights back what they are in `light`; floorY: the floor that one stands on (m)
//   optional: it belongs to a design option (shape-compare.js); left: to one that is not chosen now
export function createQuality(host) {
  const { scene, renderer } = host; const gl = renderer.getContext();
  let mode = 'light'; try { const s = localStorage.getItem(KEY); if (SPEC[s]) mode = s; } catch { /* private mode */ }
  let now = 'light';                  // what is drawn: the mode while someone walks, else light
  let parts = [];
  const looks = new Map();            // light material -> what the glb says beyond it (rough, metal, maps)
  const fine = new Map();             // light material -> the other one
  let kit = null;                     // everything else that is made: freed together
  let trouble = null;                 // said by the graphics card while drawing
  let mirrors = null;                 // the planes of the glass, once they are needed
  let shown = null;                   // the plane that reflects now
  let aim = null;                     // the one that should
  let show = 0; let clear = 0;        // how much of the reflection is there, and how clear it is, 0 to 1
  let dirty = true;                   // the room or the eye moved since the reflection was drawn
  let throws = true; let thrown = 0;  // the shadow is to be drawn again; when it was
  let glows = true;                   // and so is the glow
  let tick = 0; let looked = 0; let settled = -1; let asked = null; // the last picture; the last look which glass; the stop it was done for; a look that is on its way
  let glide = true; let moving = 0;   // also on the way (not when that is too slow); how many of the timed pictures had it
  let work = null;                    // the round things still to be worked out
  const even = new WeakSet();         // geometries without any
  const last = new THREE.Matrix4(); const lastView = new THREE.Matrix4(); let movedAt = 0; let stale = true; // the shades are to be drawn again
  let times = []; let since = 0; let before = 0; const patient = new Set(); // modes chosen again after they were too slow
  let calls = 0; let ratio = null; let coarse = false;
  const sharp = new Set();            // pictures that are drawn sharper at a low angle now
  const size = new THREE.Vector2();

  // ---- materials
  function keep(src, m, see) {
    const std = !!src.isMeshStandardMaterial;
    looks.set(m, { see, rough: std ? src.roughness : 1, metal: std ? src.metalness : 0, emissive: src.emissive?.clone(), glow: src.emissiveIntensity ?? 1, normalScale: src.normalScale?.clone(), aoMapIntensity: src.aoMapIntensity,
      maps: std ? Object.fromEntries(['roughnessMap', 'metalnessMap', 'normalMap', 'aoMap', 'emissiveMap'].map((k) => [k, src[k] || null])) : {} });
  }
  function finer(m) {
    if (fine.has(m)) return fine.get(m);
    const l = looks.get(m); if (!l) return m;
    const glass = l.see && !l.maps.roughnessMap; // clear: gloss, unless the glb says how much
    const f = new THREE.MeshStandardMaterial({ color: m.color, map: m.map, side: m.side, transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite, alphaTest: m.alphaTest,
      polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits,
      roughness: glass && l.rough === 1 ? GLASS.rough : l.rough, metalness: l.metal, ...l.maps, envMap: kit.room.texture, envMapIntensity: ROOM.env * (glass ? GLASS.env : 1 + ROOM.metal * l.metal) });
    if (l.emissive) { f.emissive.copy(l.emissive); f.emissiveIntensity = l.glow; }
    if (l.maps.normalMap && l.normalScale) f.normalScale.copy(l.normalScale);
    if (l.maps.aoMap) f.aoMapIntensity = l.aoMapIntensity;
    f.onBeforeCompile = lit; if (!l.see && !m.transparent) f.defines.SHADED = '';
    if (l.see) f.defines.PANE = ''; f.defaultAttributeValues = { round4: [0, 0, 0, 0], pane: [0] };
    f.defines.ROUND = ''; // from the start: a mesh without round4 reads 0 there, and nothing is put together anew on the way
    f.userData.see = m.userData.see; f.userData.relief = !!m.map && !l.maps.normalMap && !l.see && !m.transparent && !m.alphaTest;
    fine.set(m, f); return f;
  }
  // A pane of glass is a solid: a face towards the eye and one behind it. With both drawn its colour counts twice, and
  // a pale green becomes a dark one. So the corners of such faces are marked, and a marked face is left out where it is
  // seen from behind. A triangle is one when whoever goes into it, near any of its corners or in its middle, comes out
  // of a face of the same member after less than PANE. A flat face is marked as a whole or not at all, or it would show
  // two colours. Single sheets and blocks are drawn from both sides.
  const searched = new WeakSet();      // geometries that were looked at
  function panes(o) {
    const g = o.geometry; if (searched.has(g)) return; searched.add(g); const idx = g.index; const pos = g.attributes.position; const total = (idx || pos).count; if (total / 3 > MIRROR.triangles) return; o.updateWorldMatrix(true, false);
    const at = (i) => (idx ? idx.getX(i) : i); const turned = o.matrixWorld.determinant() < 0 ? -1 : 1; const p = [0, 1, 2].map(() => new THREE.Vector3()); const u = new THREE.Vector3(); const v = new THREE.Vector3(); let mark = null; let left = PAIRS;
    const key = (n, sign) => [n.x, n.y, n.z].map((k) => Math.round(sign * k * 100) + 0).join();
    for (const [, start, count] of o.userData.ranges || [[0, 0, total]]) {
      const ways = new Map(); const edges = new Map(); // which way a face looks -> its triangles, in m; an edge -> the triangles at it
      for (let i = start; i + 2 < start + count; i += 3) {
        p.forEach((q, k) => q.fromBufferAttribute(pos, at(i + k)).applyMatrix4(o.matrixWorld)); const n = u.subVectors(p[1], p[0]).cross(v.subVectors(p[2], p[0])).clone(); if (!(n.length() > 0)) continue; n.normalize().multiplyScalar(turned);
        const way = key(n, 1); if (!ways.has(way)) ways.set(way, { back: key(n, -1), list: [] }); const t = { i, n, area: v.subVectors(p[1], p[0]).cross(u.subVectors(p[2], p[0])).length(), p: p.map((q) => q.clone()), mid: p[0].clone().add(p[1]).add(p[2]).divideScalar(3), is: false, face: null }; ways.get(way).list.push(t);
        const ends = p.map((q) => q.toArray().map((x) => Math.round(x * 1e4)).join()); for (const k of [0, 1, 2]) { const e = [ends[k], ends[(k + 1) % 3]].sort().join('|'); if (!edges.has(e)) edges.set(e, []); edges.get(e).push(t); t.edges = (t.edges || []).concat(e); }
      }
      for (const { back, list } of ways.values()) {
        const other = ways.get(back)?.list; if (!other) continue;
        const n0 = list[0].n.toArray().map(Math.abs); const axis = n0.indexOf(Math.min(...n0)); const side = (t, f) => f(...t.p.map((q) => q.getComponent(axis))); // across the faces: only those beside each other are compared
        const all = list.concat(other).map((q) => ({ q, lo: side(q, Math.min), hi: side(q, Math.max) })).sort((a, b) => a.lo - b.lo); const widest = all.reduce((w, a) => Math.max(w, a.hi - a.lo), 0);
        for (const t of list) {
          const lo = side(t, Math.min); const hi = side(t, Math.max); let from = 0; for (let end = all.length; from < end;) { const k = (from + end) >> 1; if (all[k].lo < lo - widest) from = k + 1; else end = k; }
          const near = []; for (let k = from; k < all.length && all[k].lo <= hi; k++) { left--; const q = all[k].q; const d = u.subVectors(t.mid, q.mid).dot(t.n); if (d > 0.0005 && d < PANE) near.push({ q, d }); }
          if (left < 0) return; if (!near.length) continue; near.sort((a, b) => a.d - b.d);
          const out = (x) => { const f = near.find(({ q }) => over(x, q, t.n)); return !!f && f.q.n.dot(t.n) < 0; };
          t.is = out(t.mid) && t.p.every((q) => out(v.copy(q).lerp(t.mid, 0.1).clone()));
        }
      }
      for (const { list } of ways.values()) for (const first of list) {
        if (first.face) continue; const face = [first]; first.face = face; let all = 0; let ok = 0; // what lies in one plane and hangs together
        for (const t of face) { all += t.area; if (t.is) ok += t.area; for (const e of t.edges) for (const q of edges.get(e)) if (!q.face && q.n.dot(first.n) > 0.9999 && Math.abs(u.subVectors(q.mid, first.mid).dot(first.n)) < 0.0005) { q.face = face; face.push(q); } }
        if (ok < 0.98 * all) continue; mark ||= new Uint8Array(pos.count); for (const t of face) for (const k of [0, 1, 2]) mark[at(t.i + k)] = 1;
      }
    }
    if (mark) g.setAttribute('pane', new THREE.BufferAttribute(mark, 1));
  }
  // Is x, seen along n, over this triangle?
  function over(x, { p }, n) { const e = new THREE.Vector3(); const f = new THREE.Vector3(); let plus = false; let minus = false; for (let k = 0; k < 3; k++) { const s = e.subVectors(p[(k + 1) % 3], p[k]).cross(f.subVectors(x, p[k])).dot(n); if (s > 1e-9) plus = true; if (s < -1e-9) minus = true; } return !(plus && minus); }
  // The shades take from the light all round, not from what shines; and what is too bright is eased.
  const shade = { shades: { value: null }, shadesPx: { value: new THREE.Vector3() }, shaded: { value: 0 } };
  function lit(s) {
    roundly(s); Object.assign(s.uniforms, shade);
    s.fragmentShader = s.fragmentShader.replace('#include <clipping_planes_fragment>', '#ifdef PANE\nbool behind = !gl_FrontFacing;\n#ifdef FLIP_SIDED\nbehind = !behind;\n#endif\nif (vPane > 0.99 && behind) discard;\n#endif\n#include <clipping_planes_fragment>')
      .replace('#include <common>', `#include <common>\n#ifdef PANE\nvarying float vPane;\n#endif\n#ifdef SHADED\n${SHADED}\n#endif`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n#ifdef SHADED\nif (shaded > 0.5) { float a = shadeAt(vViewPosition.z);\n#if NUM_DIR_LIGHTS > 0\nvec3 top = directionalLights[0].color * saturate(dot(geometryNormal, directionalLights[0].direction)) * BRDF_Lambert(material.diffuseColor); float full = top.r + top.g + top.b;\nif (full > 1e-4) a *= 1.0 - ${UNDER} * saturate(dot(geometryNormal, directionalLights[0].direction)) * (1.0 - min(1.0, dot(reflectedLight.directDiffuse, vec3(1.0)) / full)); // what keeps the light from above away keeps some of the rest away too\n#endif\n reflectedLight.indirectDiffuse *= a; reflectedLight.indirectSpecular *= a; }\n#endif`)
      .replace('#include <tonemapping_fragment>', EASE);
  }
  // Lit by the second normals where a mesh has them and they are not 0. And a face that is seen from above although its
  // own normal looks down is kept clear of its own shadow on the side where the light comes from.
  const UPWARDS = THREE.ShaderChunk.shadowmap_vertex.replace('vec4 shadowWorldPosition;', 'vec4 shadowWorldPosition; if (shadowWorldNormal.y < 0.0) shadowWorldNormal = -shadowWorldNormal;');
  function roundly(s) { s.vertexShader = s.vertexShader.replace('#include <shadowmap_vertex>', UPWARDS).replace('#include <common>', '#ifdef ROUND\nattribute vec4 round4;\n#endif\n#ifdef PANE\nattribute float pane; varying float vPane;\n#endif\n#include <common>').replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n#ifdef PANE\nvPane = pane;\n#endif\n#ifdef ROUND\nif (dot(round4.xyz, round4.xyz) > 0.25) objectNormal = round4.xyz;\n#endif'); }
  const meshes = function* () { for (const p of parts) { const list = []; p.root.traverse((o) => { if (o.isMesh || o.isLineSegments) list.push(o); }); yield* list; } };
  const each = (material, f) => (Array.isArray(material) ? material.map(f) : f(material));
  const back = new Map();             // the finer one -> the light one
  function change(on) {
    for (const o of meshes()) {
      if (o.isMesh) o.material = on ? each(o.material, (m) => { if (m.userData.see) panes(o); const f = finer(m); if (f !== m) back.set(f, m); return f; }) : each(o.material, (m) => back.get(m) || m);
      const see = o.isMesh && [].concat(o.material).some((m) => m.transparent); const holes = o.isMesh && [].concat(o.material).some((m) => m.alphaTest > 0);
      for (const [layer, is] of [[SOLID, o.isMesh && !see && !holes], [SEEN, !see]]) if (on && is) o.layers.enable(layer); else o.layers.disable(layer);
    }
    const { sky, sun } = host.lights; if (on) sky.layers.enable(SEEN); else sky.layers.disable(SEEN);
    if (on) { sky.intensity = ROOM.sky; sky.groundColor.setScalar(ROOM.ground); } else host.usual();
    if (on) sun.visible = false;
  }

  // ---- the shadow under the furniture
  function overhead(on, px = 0) {
    const l = kit?.top; renderer.shadowMap.enabled = on; for (const o of meshes()) if (o.isMesh) { o.castShadow = on && ![].concat(o.material).some((m) => m.transparent || m.alphaTest > 0); o.receiveShadow = on; }
    if (!on) { if (l) { scene.remove(l, l.target); l.shadow.map?.dispose(); l.shadow.map = null; } return; }
    renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false; scene.add(l, l.target); l.layers.enable(SEEN);
    if (l.shadow.mapSize.x !== px) { l.shadow.map?.dispose(); l.shadow.map = null; l.shadow.mapSize.set(px, px); }
    l.userData.at = null; throws = true;
  }
  function throwShadow(cam, t) {
    const l = kit.top; const eye = eyeAt(cam); const y = host.floorY?.() ?? eye.y - 1.5; const at = l.userData.at;
    if (!at || Math.abs(y - at.y) > SHADOW.step || Math.max(Math.abs(eye.x - at.x), Math.abs(eye.z - at.z)) > SHADOW.slack) {
      l.userData.at = new THREE.Vector3(eye.x, y, eye.z); throws = true; thrown = 0;
      l.position.set(eye.x, y + SHADOW.height, eye.z); l.target.position.set(eye.x, y, eye.z); l.updateMatrixWorld(); l.target.updateMatrixWorld();
    }
    if (!throws || t - thrown < SHADOW.rest) return;
    throws = false; thrown = t; renderer.shadowMap.needsUpdate = true;
  }
  // Relief: only in `high`.
  function relief(on) { for (const f of fine.values()) if (f.userData.relief && !!f.bumpMap !== on) { f.bumpMap = on ? f.map : null; f.bumpScale = RELIEF; f.needsUpdate = true; } }
  // Round things: only in `high`. A little of it with each picture, so that nobody waits.
  function* rounding() {
    const by = new Map(); for (const o of meshes()) if (o.isMesh && o.geometry.index) { if (!by.has(o.geometry)) by.set(o.geometry, []); by.get(o.geometry).push(o); }
    for (const [geo, list] of [...by].sort((a, b) => a[0].index.count - b[0].index.count)) {
      if (!geo.attributes.round4 && !even.has(geo)) {
        const m = list[0]; m.updateWorldMatrix(true, false); let soft = null;
        try { soft = yield* softNormals(geo, m.matrixWorld.getMaxScaleOnAxis()); } catch (e) { console.warn('shape-quality: round', e); } // no memory for it: as the file says
        if (soft) { const a = new THREE.BufferAttribute(soft, 4, true); a.onUploadCallback = () => { a.box = gl.getParameter(gl.ARRAY_BUFFER_BINDING); }; geo.setAttribute('round4', a); } else even.add(geo);
      }
      if (geo.attributes.round4) dirty = true;
    }
  }
  function round(on) { work = on ? rounding() : null; }
  function unround() { // an attribute that is taken away is not freed by three.js
    work = null; for (const o of meshes()) { const a = o.isMesh && o.geometry.attributes.round4; if (!a) continue; if (a.box) { gl.deleteBuffer(a.box); a.box = null; } o.geometry.deleteAttribute('round4'); }
  }
  // Pictures sharper at a low angle: a setting of the picture on the graphics card, so it is not sent again.
  const ext = gl.getExtension('EXT_texture_filter_anisotropic');
  function sharpen(on) {
    if (!ext) return;
    const set = (t, v) => { const id = renderer.properties.get(t).__webglTexture; if (!id) return false; renderer.state.bindTexture(gl.TEXTURE_2D, id); gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, v); return true; };
    if (on) { const most = Math.min(8, renderer.capabilities.getMaxAnisotropy()); for (const m of fine.values()) if (m.map && m.map.isTexture && !sharp.has(m.map) && set(m.map, most)) sharp.add(m.map); } else { for (const t of sharp) set(t, t.anisotropy); sharp.clear(); }
  }

  // ---- what is drawn beside the picture itself
  function target(w, h, options) {
    const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: false, ...options });
    const old = renderer.getRenderTarget(); const xr = renderer.xr.enabled;
    try { renderer.xr.enabled = false; renderer.setRenderTarget(t); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('描画先を作れませんでした'); } catch (e) { t.dispose(); throw e; } finally { renderer.setRenderTarget(old); renderer.xr.enabled = xr; }
    return t;
  }
  function begin() {
    kit = { room: null, targets: {}, made: [] };
    kit.room = roomLight(renderer);
    kit.screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); kit.screen.frustumCulled = false; kit.made.push(kit.screen.geometry);
    kit.stage = new THREE.Scene().add(kit.screen); kit.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    kit.solid = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false }); kit.facing = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending }); kit.eye = new THREE.PerspectiveCamera(); kit.eye.matrixAutoUpdate = false; kit.eye.matrixWorldAutoUpdate = false;
    kit.made.push(kit.solid, kit.facing);
    const top = kit.top = new THREE.DirectionalLight(0xffffff, ROOM.top); top.castShadow = true; const half = SHADOW.area / 2; // straight down; `height` is where its view begins
    top.shadow.camera.up.set(0, 0, -1); Object.assign(top.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 0, far: SHADOW.height + SHADOW.below }); top.shadow.camera.updateProjectionMatrix(); top.shadow.bias = -0.0008; top.shadow.normalBias = 0.055;
  }
  function shaders(spec) {
    if (kit.spec === spec) return; kit.spec = spec; for (const k of ['shades', 'soften']) kit[k]?.dispose();
    const range = new THREE.Vector2(); const fixed = (v) => v.toFixed(4);
    kit.shades = quad(SHADES, { depth: null, facing: null, range, px: new THREE.Vector2(), open: new THREE.Vector2(), above: new THREE.Vector3(0, 1, 0), aside: new THREE.Vector3(1, 0, 0), scale: 1 }, { defines: { RADIUS: fixed(SHADE.radius), REACH: fixed(SHADE.reach), FULL: fixed(SHADE.full), DEEP: fixed(SHADE.deep), SAMPLES: spec.samples, GROOVE: fixed(SHADE.groove), CLOSE: fixed(SHADE.close), STEEP: fixed(SHADE.steep), OUT: fixed(SHADE.out), GROOVE_FROM: fixed(SHADE.grooveFrom), GROOVE_FULL: fixed(SHADE.grooveFull), GROOVE_DEEP: fixed(SHADE.grooveDeep), SIDE: fixed(SHADE.side), GROOVE_STEPS: spec.steps, NEAR: fixed(SHADE.near), NEAR_FROM: fixed(SHADE.nearFrom), NEAR_FULL: fixed(SHADE.nearFull), NEAR_DEEP: fixed(SHADE.nearDeep), NEAR_SAMPLES: Math.round(spec.samples * 0.7) } });
    kit.soften = quad(SOFTEN, { shades: null, px: new THREE.Vector2() }, { defines: { REACH: fixed(SHADE.reach) } });
  }
  function fit() { // the size of the canvas and of what is drawn beside it
    const spec = SPEC[now]; const w = host.canvas.clientWidth || window.innerWidth; const h = host.canvas.clientHeight || window.innerHeight;
    ratio ??= renderer.getPixelRatio();
    const want = coarse ? Math.min(ratio, Math.sqrt(COARSE / Math.max(1, w * h))) : ratio; if (Math.abs(renderer.getPixelRatio() - want) > 1e-3) renderer.setPixelRatio(want);
    renderer.getDrawingBufferSize(size); const k = Math.min(spec.scale, Math.sqrt(spec.pixels / (size.x * size.y))); const W = Math.max(1, Math.round(size.x * k)); const H = Math.max(1, Math.round(size.y * k));
    const rim = Math.ceil(H * RIM); const wide = W + 2 * rim; const high = H + 2 * rim;
    if (kit.targets.depth?.width === wide && kit.targets.depth.height === high) return;
    for (const t of ['depth', 'a', 'b']) { kit.targets[t]?.depthTexture?.dispose(); kit.targets[t]?.dispose(); delete kit.targets[t]; }
    kit.rim = rim; kit.inner = [W / wide, H / high];
    kit.targets.depth = target(wide, high, { depthBuffer: true, depthTexture: new THREE.DepthTexture(wide, high, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const points = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }; kit.targets.a = target(wide, high, points); kit.targets.b = target(wide, high, points); stale = true;
  }

  // Draws something beside the picture and puts back whatever it had to touch, also when it fails.
  function aside(f) {
    const old = { target: renderer.getRenderTarget(), xr: renderer.xr.enabled, clear: renderer.autoClear, over: scene.overrideMaterial, ground: scene.background, auto: scene.matrixWorldAutoUpdate };
    try { renderer.xr.enabled = false; scene.matrixWorldAutoUpdate = false; return f(); } finally {
      scene.overrideMaterial = old.over; scene.background = old.ground; scene.matrixWorldAutoUpdate = old.auto; renderer.autoClear = old.clear; renderer.xr.enabled = old.xr; renderer.setRenderTarget(old.target);
    }
  }
  const draw = (what, cam, to) => { renderer.setRenderTarget(to); renderer.render(what, cam); calls += renderer.info.render.calls; };
  const cover = (mat, to) => { kit.screen.material = mat; draw(kit.stage, kit.flat, to); };
  // A camera of its own that sees what the other sees, but only one layer.
  function eyeOf(cam, layer) {
    const e = kit.eye; e.projectionMatrix.copy(cam.projectionMatrix); e.projectionMatrixInverse.copy(cam.projectionMatrixInverse); e.matrixWorld.copy(cam.matrixWorld); e.matrixWorldInverse.copy(cam.matrixWorld).invert(); e.near = cam.near; e.far = cam.far; e.layers.set(layer); return e;
  }
  function drawShades(cam) {
    const { depth, a, b } = kit.targets; const W = depth.width; const H = depth.height; const e = eyeOf(cam, SOLID); const P = e.projectionMatrix.elements;
    for (let i = 0; i < 16; i += 4) { P[i] *= kit.inner[0]; P[i + 1] *= kit.inner[1]; } e.projectionMatrixInverse.copy(e.projectionMatrix).invert(); // the picture and a rim round it, point on point
    scene.overrideMaterial = kit.facing; scene.background = null; draw(scene, e, depth); scene.overrideMaterial = null;
    const s = kit.shades.uniforms; s.facing.value = depth.texture; s.depth.value = depth.depthTexture; s.range.value.set(cam.near, cam.far); s.px.value.set(1 / W, 1 / H); s.open.value.set(1 / P[0], 1 / P[5]); s.above.value.fromArray(cam.matrixWorldInverse.elements, 4); s.aside.value.fromArray(cam.matrixWorldInverse.elements); s.scale.value = H * P[5] / 2;
    cover(kit.shades, a);
    const u = kit.soften.uniforms; u.shades.value = a.texture; u.px.value.set(1 / W, 0); cover(kit.soften, b); u.shades.value = b.texture; u.px.value.set(0, 1 / H); cover(kit.soften, a);
  }

  // ---- what shines: a faint glow round it. Its faces are drawn by themselves, small, so the room is not drawn again.
  function lamps() {
    const stage = new THREE.Scene(); const by = new Map();
    for (const o of meshes()) {
      if (!o.isMesh || Array.isArray(o.material)) continue; const f = o.material; const e = f.emissive; if (!e || Math.max(e.r, e.g, e.b) * f.emissiveIntensity < GLOW.least) continue;
      if (!by.has(f)) by.set(f, new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        uniforms: { depth: { value: null }, range: { value: new THREE.Vector2() }, px: { value: new THREE.Vector2() }, inner: { value: new THREE.Vector2() }, color: { value: e.clone().multiplyScalar(f.emissiveIntensity) }, map: { value: f.emissiveMap }, turn: { value: f.emissiveMap ? (f.emissiveMap.updateMatrix(), f.emissiveMap.matrix) : new THREE.Matrix3() }, pictured: { value: !!f.emissiveMap } },
        vertexShader: `uniform mat3 turn; ${f.emissiveMap?.channel === 1 ? 'attribute vec2 uv1; ' : ''}varying float z; varying vec2 st; void main() { st = (turn * vec3(${f.emissiveMap?.channel === 1 ? 'uv1' : 'uv'}, 1.0)).xy; vec4 p = modelViewMatrix * vec4(position, 1.0); z = -p.z; gl_Position = projectionMatrix * p; }`, fragmentShader: SHINES }));
      const m = new THREE.Mesh(o.geometry, by.get(f)); m.matrixAutoUpdate = false; m.userData.of = o; stage.add(m);
    }
    kit.lamps = { stage, mats: [...by.values()] };
  }
  function drawGlow(cam) {
    if (!kit.lamps) lamps(); const { stage, mats } = kit.lamps; if (!mats.length) return;
    if (glows) {
      glows = false; const T = kit.targets; const W = Math.max(8, size.x >> 2); const H = Math.max(8, size.y >> 2); let any = false;
      for (const m of stage.children) { m.visible = visible(m.userData.of); if (m.visible) { any = true; m.matrix.copy(m.userData.of.matrixWorld); m.matrixWorldNeedsUpdate = true; } }
      kit.lamps.any = any; if (!any) return;
      if (T.near?.width !== W || T.near.height !== H) { for (const k of ['near', 'near2', 'wide', 'wide2']) { T[k]?.dispose(); delete T[k]; } const o = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType }; T.near = target(W, H, o); T.near2 = target(W, H, o); T.wide = target(Math.max(2, W >> 2), Math.max(2, H >> 2), o); T.wide2 = target(Math.max(2, W >> 2), Math.max(2, H >> 2), o); }
      for (const m of mats) { const u = m.uniforms; u.depth.value = T.depth.depthTexture; u.range.value.set(cam.near, cam.far); u.px.value.set(1 / W, 1 / H); u.inner.value.fromArray(kit.inner); }
      const e = eyeOf(cam, 0); const c = renderer.getClearColor(new THREE.Color()); const a = renderer.getClearAlpha(); renderer.setClearColor(0x000000, 1); try { draw(stage, e, T.near); } finally { renderer.setClearColor(c, a); }
      kit.spread ||= quad(SPREAD, { from: null, px: new THREE.Vector2() }); const s = kit.spread.uniforms;
      for (const [from, to, x, y] of [[T.near, T.near2, 1, 0], [T.near2, T.near, 0, 1], [T.near, T.wide2, 3, 0], [T.wide2, T.wide, 0, 1.5]]) { s.from.value = from.texture; s.px.value.set(x / from.width, y / from.height); cover(kit.spread, to); }
    }
    if (!kit.lamps.any) return;
    kit.shed ||= quad(SHED, { near: null, wide: null, much: GLOW.much, most: GLOW.most }, { transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor });
    kit.shed.uniforms.near.value = kit.targets.near.texture; kit.shed.uniforms.wide.value = kit.targets.wide.texture; renderer.autoClear = false; cover(kit.shed, null);
  }
  function unlamp() { if (!kit) return; for (const m of kit.lamps?.mats || []) m.dispose(); kit.lamps = null; for (const k of ['near', 'near2', 'wide', 'wide2']) { kit.targets[k]?.dispose(); delete kit.targets[k]; } }

  // ---- glass that reflects. The planes of all clear faces, each with its triangles.
  // Frosted, also where only a picture says so (its green, on the whole).
  const frost = new Map();
  function frosted(m) {
    if (!m.roughnessMap) return m.roughness > MIRROR.rough;
    if (!frost.has(m)) {
      let rough = 0;
      try { const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(m.roughnessMap.image, 0, 0, 16, 16); const d = x.getImageData(0, 0, 16, 16).data; for (let i = 1; i < d.length; i += 4) rough += d[i]; rough *= m.roughness / 255 / 256; } catch { /* a picture that cannot be read here: not frosted */ }
      frost.set(m, rough > MIRROR.rough);
    }
    return frost.get(m);
  }
  function planesOf() {
    const found = new Map(); const a = new THREE.Vector3(); const b = new THREE.Vector3(); const c = new THREE.Vector3(); const n = new THREE.Vector3(); let count = 0;
    for (const o of meshes()) {
      if (!o.isMesh || Array.isArray(o.material) || !o.material.userData.see || frosted(o.material) || !o.geometry.index || host.left?.(o)) continue;
      const pos = o.geometry.attributes.position; const idx = o.geometry.index; o.updateWorldMatrix(true, false);
      if ((count += idx.count / 3) > MIRROR.triangles) return []; // figured or curved glass without end: no reflections, rather than a stop
      for (let i = 0; i + 2 < idx.count; i += 3) {
        const [p, q, r] = [a, b, c].map((v, k) => v.fromBufferAttribute(pos, idx.getX(i + k)).applyMatrix4(o.matrixWorld));
        n.subVectors(q, p).cross(new THREE.Vector3().subVectors(r, p)); const area = n.length() / 2; if (area < 1e-6) continue;
        n.divideScalar(area * 2); if (n.x < -1e-4 || (Math.abs(n.x) <= 1e-4 && (n.y < -1e-4 || (Math.abs(n.y) <= 1e-4 && n.z < 0)))) n.negate(); // both sides are one plane
        const at = n.dot(p); const key = [...n.toArray().map((v) => Math.round(v * 200)), Math.round(at * 200)].join();
        if (!found.has(key)) found.set(key, { normal: n.clone(), at, area: 0, by: new Map() });
        const f = found.get(key); f.area += area; if (!f.by.has(o)) f.by.set(o, []); f.by.get(o).push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
      }
    }
    return [...found.values()].filter((p) => p.area > 0.15).map((p) => {
      p.faces = [...p.by].map(([o, list]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', o.geometry.attributes.position); g.setIndex(list); if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); g.boundingSphere = o.geometry.boundingSphere; const m = new THREE.Mesh(g); m.matrixAutoUpdate = false; m.frustumCulled = false; m.userData.of = o; return m; });
      const v = new THREE.Vector3(); p.faces.forEach((m, k) => { const [o, list] = [...p.by][k]; m.userData.box = new THREE.Box3(); for (const i of list) m.userData.box.expandByPoint(v.fromBufferAttribute(o.geometry.attributes.position, i)); m.userData.at = null; });
      p.box = new THREE.Box3(); delete p.by; return place(p);
    });
  }
  // Where it is now: the glass of an automatic door moves.
  function place(p) {
    if (p.faces.every((m) => m.userData.at?.equals(m.userData.of.matrixWorld))) return p;
    p.box.makeEmpty(); const b = new THREE.Box3(); for (const m of p.faces) { m.userData.at = (m.userData.at || new THREE.Matrix4()).copy(m.userData.of.matrixWorld); p.box.union(b.copy(m.userData.box).applyMatrix4(m.userData.at)); }
    return p;
  }
  const visible = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const turn = (m) => new THREE.Matrix4().copy(m).invert();
  const inView = (cam) => new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, turn(cam.matrixWorld)));
  const eyeAt = (cam) => new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
  const offs = (p, eye) => p.normal.dot(eye) - p.at; // m in front of the plane, or behind it
  const there = (p, cam) => Math.abs(offs(p, eyeAt(cam))) > 0.03 && inView(cam).intersectsBox(place(p).box) && p.faces.some((m) => visible(m.userData.of));
  // Which plane takes the most of the view, counted on a small picture with everything solid in front of it.
  // The count is fetched when the graphics card has it, some pictures later: waiting for it would hold up this one.
  function ask(cam) {
    const eye = eyeAt(cam); const view = inView(cam); const near = (p) => place(p).box.distanceToPoint(eye);
    const list = mirrors.filter((p) => Math.abs(offs(p, eye)) > 0.03 && near(p) < MIRROR.far && view.intersectsBox(p.box) && p.faces.some((m) => visible(m.userData.of)))
      .sort((p, q) => q.area / (1 + near(q) ** 2) - p.area / (1 + near(p) ** 2)).slice(0, MIRROR.planes);
    drop(); if (!list.length) { aim = null; return; }
    const W = 96; const H = Math.max(8, Math.round(W * size.y / size.x)); if (kit.targets.vote && kit.targets.vote.height !== H) { kit.targets.vote.dispose(); delete kit.targets.vote; }
    const vote = kit.targets.vote ||= target(W, H, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const stage = new THREE.Scene(); const mats = []; const n = W * H * 4; const ground = scene.background;
    try {
      list.forEach((p, i) => { const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }); mat.color.setRGB((i + 1) / 255, 0, 0); mats.push(mat); for (const m of p.faces) if (visible(m.userData.of)) { m.material = mat; m.matrix.copy(m.userData.of.matrixWorld); m.layers.enable(SOLID); stage.add(m); } });
      scene.overrideMaterial = kit.solid; scene.background = null; const e = eyeOf(cam, SOLID); draw(scene, e, vote); scene.overrideMaterial = null; scene.background = ground;
      renderer.autoClear = false; draw(stage, e, vote); renderer.autoClear = true;
      asked = { list, W, H, px: new Uint8Array(n) };
      asked.box = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, asked.box);
      try { gl.bufferData(gl.PIXEL_PACK_BUFFER, n, gl.STREAM_READ); renderer.setRenderTarget(vote); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0); } finally { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); }
      asked.done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    } finally { stage.clear(); for (const m of mats) m.dispose(); }
  }
  function answer(t) { // after a while, waited for all the same
    const s = gl.clientWaitSync(asked.done, 0, 0); if (s === gl.TIMEOUT_EXPIRED && t - looked < SOFT.wait) return; if (s === gl.WAIT_FAILED) { drop(); return; }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, asked.box); try { gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, asked.px); } finally { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); }
    count();
  }
  function count() {
    const { list, W, H, px } = asked; drop(); const n = new Array(list.length + 1).fill(0); for (let i = 0; i < px.length; i += 4) if (px[i] <= list.length) n[px[i]]++;
    let best = 0; for (let i = 1; i < n.length; i++) if (n[i] > (best ? n[best] : W * H * MIRROR.least)) best = i;
    const now = list.indexOf(shown) + 1; if (now && best && n[now] > 0.6 * n[best]) best = now; // not to and fro between two
    aim = best ? list[best - 1] : null;
  }
  function drop() { if (asked?.done) gl.deleteSync(asked.done); if (asked?.box) gl.deleteBuffer(asked.box); asked = null; }

  const mirrorSize = (name) => { const k = Math.min(0.5, MIRROR.size / Math.max(size.x, size.y)) * (name === 'mirror' ? 1 : SOFT.small); return [size.x, size.y].map((v) => Math.max(1, Math.round(v * k))); };
  const mirrorTarget = (name) => target(...mirrorSize(name), { depthBuffer: true, type: gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: name === 'mirror' ? 4 : 0, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  // The room as seen from behind the glass. Clear things are left out, so no reflection holds another.
  function reflect(cam, p, name) {
    const T = kit.targets; const [W, H] = mirrorSize(name);
    if (T[name] && (T[name].width !== W || T[name].height !== H)) { T[name].dispose(); delete T[name]; }
    T[name] ||= mirrorTarget(name);
    const side = Math.sign(offs(p, eyeAt(cam))); const n = p.normal.clone().multiplyScalar(side); const d = -p.at * side; // the plane, facing the eye
    const flip = new THREE.Matrix4().set(1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, -2 * n.x * d, -2 * n.x * n.y, 1 - 2 * n.y * n.y, -2 * n.y * n.z, -2 * n.y * d, -2 * n.x * n.z, -2 * n.y * n.z, 1 - 2 * n.z * n.z, -2 * n.z * d, 0, 0, 0, 1);
    const e = eyeOf(cam, SEEN); e.matrixWorld.premultiply(flip).multiply(new THREE.Matrix4().makeScale(-1, 1, 1)); e.matrixWorldInverse.copy(e.matrixWorld).invert(); // mirrored twice: the faces keep their winding, the picture is turned round
    // what is behind the glass is cut off by the near side of the view (Lengyel 2005)
    const plane = new THREE.Plane(n, d - 0.004).applyMatrix4(e.matrixWorldInverse); const P = e.projectionMatrix.elements; const c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const q = new THREE.Vector4((Math.sign(c.x) + P[8]) / P[0], (Math.sign(c.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); c.multiplyScalar(2 / c.dot(q)); P[2] = c.x; P[6] = c.y; P[10] = c.z + 1; P[14] = c.w; e.projectionMatrixInverse.copy(e.projectionMatrix).invert();
    const had = shade.shaded.value; shade.shaded.value = 0; try { draw(scene, e, T[name]); } finally { shade.shaded.value = had; } // the shades lie where the eye sees them, not here
    const u = kit.glass.uniforms; u.room.value = T[name].texture; u.n.value.copy(n); u.px.value.set(1 / size.x, 1 / size.y);
    for (const m of kit.panes.children) { m.visible = visible(m.userData.of); m.matrix.copy(m.userData.of.matrixWorld); } kit.panes.updateMatrixWorld(true);
    shown.from = name; dirty = false;
  }
  const reflecting = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
    uniforms: { room: { value: null }, show: { value: 0 }, soft: { value: 1 }, wide: { value: SOFT.wide }, n: { value: new THREE.Vector3() }, px: { value: new THREE.Vector2() } },
    vertexShader: 'varying vec3 at; void main() { vec4 w = modelMatrix * vec4(position, 1.0); at = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: MIRRORED });
  function pane(p) { // the glass that reflects from now on
    plain(); shown = p; if (!p) return;
    kit.glass ||= reflecting();
    kit.panes = new THREE.Group(); for (const f of p.faces) { const m = new THREE.Mesh(f.geometry, kit.glass); m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = 5; m.userData.of = f.userData.of; kit.panes.add(m); }
    scene.add(kit.panes); dirty = true;
  }
  function plain() { if (kit?.panes) { scene.remove(kit.panes); kit.panes.clear(); kit.panes = null; } shown = null; show = 0; }

  // The commands for the graphics card are put together for everything in the room at once, with the first picture: else
  // each would be when its thing first comes into view, and who walks on or turns round would wait for it. The card does
  // that by itself meanwhile; no glass reflects until what it needs is there (or `most` has gone by).
  function prepare(cam, t) {
    const had = new Set(renderer.info.programs); const old = renderer.getRenderTarget();
    const all = (to, eye, more) => { const g = new THREE.Group(); for (const m of more) g.add(new THREE.Mesh(kit.screen.geometry, m)); scene.add(g); try { renderer.setRenderTarget(to); renderer.compile(scene, eye); } finally { scene.remove(g); renderer.setRenderTarget(old); } };
    if (now === 'high') { all(kit.targets.glance ||= mirrorTarget('glance'), eyeOf(cam, SEEN), [kit.solid]); all(null, cam, [kit.glass ||= reflecting()]); } else all(null, cam, []);
    kit.warm = { since: t, list: renderer.info.programs.filter((p) => !had.has(p)) };
  }
  function ready(t) { const k = kit.warm; if (k.list.length && (t - k.since > SOFT.most || k.list.every((p) => p.isReady()))) k.list = []; return !k.list.length; }
  // Once per picture: which glass, how much of it, how clear; and the room in it anew when something moved.
  const ease = (x) => x * x * (3 - 2 * x);
  function mirror(cam, t) {
    const dt = Math.min(100, t - tick); tick = t; const still = t - movedAt >= STILL;
    mirrors ||= planesOf();
    if (!mirrors.length || !ready(t)) return;
    if (asked) answer(t);
    if (still ? settled !== movedAt : glide && !asked && t - looked > SOFT.look) { looked = t; if (still) settled = movedAt; ask(cam); }
    const on = shown && there(shown, cam); if (shown && !on) show = 0;
    if (shown !== aim) { show = Math.max(0, show - dt / SOFT.out); if (!show) { if (aim && (glide || still)) pane(aim); else plain(); } }
    else if (shown) show = still || glide ? Math.min(1, show + dt / SOFT.in) : Math.max(0, show - dt / SOFT.out);
    if (!shown || (shown === aim && !on && !there(shown, cam))) { if (kit.panes) kit.panes.visible = false; clear = 0; return; }
    clear = still ? Math.min(1, clear + dt / SOFT.clear) : Math.max(0, clear - dt / SOFT.blur);
    const from = still || clear > 0 ? 'mirror' : 'glance'; kit.panes.visible = show > 0; if (!show) return;
    if (dirty || shown.from !== from) reflect(cam, shown, from);
    if (!still) moving++;
    const u = kit.glass.uniforms; u.show.value = ease(show); u.soft.value = 1 - ease(clear);
  }

  // Another design option is there: its glass takes the place of the other one's. Glass that is always there keeps its reflection.
  const letGo = () => { for (const p of mirrors || []) for (const m of p.faces) { m.geometry.deleteAttribute('position'); m.geometry.dispose(); } mirrors = null; };
  function regroup() {
    if (!mirrors) return; let some = false;
    for (const o of meshes()) if (o.isMesh && !Array.isArray(o.material) && o.material.userData.see && host.optional?.(o)) { some = true; break; }
    if (some) { plain(); drop(); aim = null; letGo(); settled = -1; dirty = true; }
  }

  // ---- in and out
  function off() {
    plain(); if (now === 'light') return; now = 'light';
    overhead(false); change(false); sharpen(false); round(false); drop(); renderer.debug.onShaderError = null;
    if (ratio !== null) { const r = ratio; ratio = null; if (Math.abs(renderer.getPixelRatio() - r) > 1e-3) renderer.setPixelRatio(r); }
  }
  function free() {
    off(); unround(); frost.clear(); aim = null; for (const f of fine.values()) { f.map = f.bumpMap = null; f.dispose(); } fine.clear(); back.clear();
    letGo(); unlamp(); shade.shades.value = null; shade.shaded.value = 0;
    if (kit) { kit.room?.dispose(); kit.top?.dispose(); for (const t of Object.values(kit.targets)) { t.depthTexture?.dispose(); t.dispose(); } for (const x of [...kit.made, kit.shades, kit.soften, kit.glass, kit.spread, kit.shed]) x?.dispose(); kit = null; }
  }
  function fail(why) { free(); mode = 'light'; trouble = null; host.message(`画質を「軽量」に戻しました：${why}`); host.changed(); }
  function on(m) {
    const from = now;
    try {
      renderer.debug.onShaderError = (g, program, v, f) => { trouble = '描画の命令を組み立てられませんでした'; console.warn('shape-quality: shader', g.getProgramInfoLog(program), g.getShaderInfoLog(v), g.getShaderInfoLog(f)); };
      if (!kit) begin();
      now = m; kit.warm = null;
      if (from === 'light') change(true);
      relief(m === 'high'); round(m === 'high'); if (m !== 'high') { plain(); unround(); unlamp(); for (const k of ['mirror', 'glance', 'vote']) { kit.targets[k]?.dispose(); delete kit.targets[k]; } } shaders(SPEC[m]); fit(); overhead(true, SPEC[m].shadow); plain(); drop(); aim = null; stale = dirty = glows = true; times = []; moving = 0; since = performance.now(); before = 0; movedAt = tick = since; looked = 0; clear = 0; settled = -1;
    } catch (e) { console.warn('shape-quality:', e); if (now === 'light') now = m; fail(String(e.message || e)); }
  }
  host.canvas.addEventListener('webglcontextlost', () => { if (now !== 'light' || kit) { free(); mode = 'light'; kit = null; trouble = null; host.lost = true; } });
  host.canvas.addEventListener('webglcontextrestored', () => { if (host.lost) { host.lost = false; host.message('描画が一度途切れたので、画質を「軽量」にして続けます。'); host.changed(); } });

  function pace(t) { // too slow for this device?
    const d = before ? t - before : 0; before = t;
    if (t - since < SLOW.wait || d <= 0 || d > 1000 || patient.has(now)) return;
    times.push(d); if (times.reduce((s, x) => s + x, 0) < SLOW.over || times.length < 8) return;
    const mid = times.sort((a, b) => a - b)[times.length >> 1]; const often = moving > times.length / 4; times = []; moving = 0;
    if (mid <= SLOW.ms) return;
    if (now === 'high' && glide && often) { glide = false; patient.add('high?'); since = t; host.message('この端末では重いので、動いている間のガラスの映り込みを止めました。止まると映ります。'); return; }
    if (now === 'standard' && !coarse && size.x * size.y > COARSE * 1.1) { coarse = true; patient.add('standard?'); since = t; try { fit(); host.message('この端末では重いので、描く細かさを下げました。'); } catch (e) { fail(String(e.message || e)); } return; }
    const slow = now; mode = slow === 'high' ? 'standard' : 'light'; patient.add(`${slow}?`);
    host.message(`この端末では重いので、画質を「${nameOf(slow)}」から「${nameOf(mode)}」に下げました。右のパネルで選び直せます。`); host.changed();
  }

  return {
    keep,
    parts(list) { parts = list; },
    images: () => new Set([...looks.values()].flatMap((l) => Object.values(l.maps)).filter(Boolean).map((t) => t.image)),
    free(again) { free(); looks.forEach((l) => { for (const t of new Set(Object.values(l.maps))) if (t) { t.dispose(); if (!again) t.image?.close?.(); } }); // again: the same pictures are used once more, by a plain glb that is divided anew
      looks.clear(); parts = []; },
    get mode() { return mode; },
    get now() { return now; },
    choose(m) { const again = (coarse || !glide) && m === now; coarse = false; glide = true; if (again || patient.has(`${m}?`)) patient.add(m); mode = m; if (again) this.resize(); try { localStorage.setItem(KEY, m); } catch { /* private mode */ } },
    due: (walks, away) => (walks ? mode : 'light') !== now || (away && !!kit),
    // Someone walks, or stopped -> it changed. away: VR needs the memory
    control(walks, away) { if (!this.due(walks, away)) return false; if (walks && mode !== 'light') on(mode); else off(); if (mode === 'light' || away) free(); return true; },
    resize() { if (now !== 'light') { try { fit(); stale = dirty = glows = true; movedAt = performance.now(); } catch (e) { fail(String(e.message || e)); } } },
    touch() { stale = dirty = glows = throws = true; movedAt = performance.now(); }, // something in the room moves
    regroup,
    changed() { stale = dirty = glows = throws = true; settled = -1; thrown = 0; }, // something came or went, was marked or not: at once, no softening
    // Before the picture is drawn.
    before(cam) {
      calls = 0; if (now === 'light') return;
      if (trouble) { fail(trouble); return; }
      const t = performance.now(); pace(t); if (now === 'light' || mode !== now) return;
      cam.updateWorldMatrix(true, false);
      if (!last.equals(cam.matrixWorld) || !lastView.equals(cam.projectionMatrix)) { last.copy(cam.matrixWorld); lastView.copy(cam.projectionMatrix); stale = dirty = glows = true; movedAt = t; }
      sharpen(true);
      try {
        scene.updateMatrixWorld(); throwShadow(cam, t); if (!kit.warm) aside(() => prepare(cam, t));
        if (now === 'high') {
          if (work) { const end = performance.now() + SPARE; while (work && performance.now() < end) if (work.next().done) work = null; }
          aside(() => mirror(cam, t));
        }
        if (stale) { aside(() => drawShades(cam)); stale = false; }
        shade.shades.value = kit.targets.a.texture; shade.shadesPx.value.set((kit.targets.a.width - 2 * kit.rim) / size.x, (kit.targets.a.height - 2 * kit.rim) / size.y, kit.rim); shade.shaded.value = 1;
      } catch (e) { console.warn('shape-quality:', e); fail(String(e.message || e)); }
    },
    // After it: the glow is laid over it.
    after(cam) {
      if (now === 'light') return;
      calls += renderer.info.render.calls;
      if (now === 'high') try { aside(() => drawGlow(cam)); } catch (e) { console.warn('shape-quality:', e); fail(String(e.message || e)); return; }
      renderer.info.render.calls = calls;
    },
    slow: SLOW,
    state: () => ({ mode, now, glass: shown && { normal: shown.normal.toArray(), at: shown.at, area: shown.area, show: ease(show), clear: ease(clear), from: shown.from }, targets: kit ? Object.keys(kit.targets).length : 0, lamps: kit?.lamps ? kit.lamps.stage.children.length : 0, shadow: kit?.top.shadow.map ? kit.top.shadow.mapSize.x : 0, fine: fine.size, sharp: sharp.size, round: work ? null : [...meshes()].filter((o) => o.isMesh && o.geometry.attributes.round4).length, glide, ratio: renderer.getPixelRatio() }),
  };
}
