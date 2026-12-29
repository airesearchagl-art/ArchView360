// Two marked floors of a fictional building with things that move or are switched inside:
// automatic doors, the way walkthrough-gltf/shape-doors.js describes them, and shutters
// (shape-shutters.js). As a converter writes them: glass, frame and lines of a leaf are nodes of their own with the same extras,
// and the open leaf is a second copy that only some views show. The rooms are 4 m high.
import { box, pack } from './make-standard-glb.mjs';
import { store } from './make-shared-glb.mjs';

const LEAF = '自動扉・可動部';
export const FLOOR = 4000;
const LEVELS = [{ id: '1F', name: '1階', fl_mm: 0 }, { id: '2F', name: '2階', fl_mm: FLOOR }];
export const SCENES = [ // view 0 is as exported, scene n is view n + 1
  { name: '扉を閉じた姿', shows: true, levels: ['1F'], camera: null },
  { name: '扉を開いた姿', shows: true, levels: ['1F'], camera: null },
  { name: '視点だけ', shows: false, levels: [], camera: { eye: [3000, 1000, 1500], target: [3000, 4000, 1500], up: [0, 0, 1], fov: 60, height: null, aspect: 0 } },
  { name: 'シャッターを閉じた姿', shows: true, levels: ['1F'], camera: null },
];
const SHUT = [0, 1, 4]; const OPEN = [2];
const y = ([a, b, c]) => [a / 1000, c / 1000, b === 0 ? 0 : -b / 1000]; // a place or a direction: mm, Z up -> the metres of glTF

// The doors, mm. leaves: [name, x, y, width, depth, slide]; a leaf is 2100 high.
export const DOORS = {
  '1F': [
    { id: 'd01', at: [3000, 4000, 0], leaves: [['left', 2100, 3980, 900, 40, [-850, 0, 0]], ['right', 3000, 3980, 900, 40, [850, 0, 0]]] },
    { id: 'd02', at: [10000, 6000, 0], reader: true, turned: true, leaves: [['single', 9980, 5500, 40, 1000, [0, -950, 0]]] }, // in a wall along Y
    { at: [7000, 4000, 0], leaves: [['', 6500, 3980, 1000, 40, [1000, 0, 0]]] }, // as before the IDs
  ],
  '2F': [{ id: 'd01', at: [3000, 4000, FLOOR], leaves: [['left', 2100, 3980, 900, 40, [-850, 0, 0]], ['right', 3000, 3980, 900, 40, [850, 0, 0]]] }], // the same ID on another floor
};

// The shutters, mm: the frame above the opening, the curtain below it. half: the views that show a copy that is half down. up: how much higher it hangs. down: the views that show the curtain.
export const SHUTTERS = {
  '1F': [{ id: 's01', x: 2000, width: 2000 }, { id: 's02', x: 5000, width: 2000 }, { id: 's03', x: 8000, width: 1200, curtain: false }],
  '2F': [{ id: 's01', x: 2000, width: 2000 }],
};
const DOWN = [4];

// shutters, keys: false writes the shutters as before they had an ID. change(extras, what): last word on the extras of a node of a door, for broken files.
export function interiorGlb(level, { doors = DOORS[level], shutters = SHUTTERS[level], keys = true, scenes = SCENES, change = (e) => e } = {}) {
  const { nodes, solid, wire, file } = store(); const z = level === '1F' ? 0 : FLOOR;
  const members = []; const inner = [];
  const put = (id, c, boxes, material, extras = {}, more = {}) => { // -> the member
    const i = members.push({ id, category: c, level, bbox_mm: [0, 1].map((k) => [0, 1, 2].map((a) => (k ? Math.max : Math.min)(...boxes.map((b) => b[a] + (k ? b[a + 3] : 0))))), ...more }) - 1;
    const { mesh, spans } = solid(boxes.map((b) => box(...b)), material);
    nodes.push({ mesh, extras: { category: c, ranges: spans.map((s) => [i, ...s, i]), ...extras } }, { mesh: wire(boxes.map((b) => box(...b))), extras: { category: c, edges: true, ...extras } });
    return i;
  };
  put('FL', '床', [[0, 0, z - 200, 12000, 8000, 200]], 0); put('CE', '天井', [[0, 0, z + 3000, 12000, 8000, 100]], 0);
  put('WA', '壁', [[0, 3950, z, 2100, 100, 3000], [3900, 3950, z, 2600, 100, 3000], [7500, 3950, z, 4500, 100, 3000], [2100, 3950, z + 2100, 1800, 100, 900], [6500, 3950, z + 2100, 1000, 100, 900], [9950, 4050, z, 100, 1450, 3000], [9950, 6500, z, 100, 1500, 3000], [9950, 5500, z + 2100, 100, 1000, 900]], 0);
  put('TA', '家具', [[1000, 1000, z, 1600, 800, 700]], 1);
  doors.forEach((d, n) => {
    const name = `AD-${n + 1}`;
    put(`${name}-FR`, '自動扉・固定部', [[d.at[0] - 60, d.at[1] - 60, z + 2100, 120, 120, 80]], 0); // the sensor: does not move
    for (const [leaf, x, yy, w, t, slide] of d.leaves) {
      for (const pose of d.id ? ['closed', 'open'] : ['closed']) {
        const by = pose === 'open' ? slide : [0, 0, 0]; const v = pose === 'open' ? OPEN : SHUT; const at = [x + by[0], yy + by[1], z];
        const glass = [...at, w, t, 2100]; const bar = [at[0], at[1], z + 2100, w, t, 60];
        const extras = change({ ...(d.id ? { scenes: v, door: { v: 1, id: d.id, leaf, pose } } : {}), ...(pose === 'closed' ? { autoEntrance: { v: 1, center: y(d.at), slide: y(slide), reader: !!d.reader } } : {}) }, { door: d, leaf, pose });
        const id = [name, leaf, pose === 'open' ? '開' : ''].filter(Boolean).join('-'); const from = nodes.length;
        const i = put(id, LEAF, [glass], 2, extras, d.id ? { scenes: v } : {});
        const { mesh, spans } = solid([box(...bar)], 1); nodes.push({ mesh, extras: { category: LEAF, ranges: [[i, ...spans[0], i]], ...extras } }); // the frame of the leaf, the same member
        if (d.turned) inner.push([from, nodes.length]);
      }
    }
  });
  shutters.forEach((s, n) => {
    const h = z + (s.up || 0);
    const say = (role) => change(keys ? { shutter: { v: 1, id: s.id, role } } : {}, { shutter: s, role });
    put(`SH-${n + 1}`, 'シャッター', [[s.x - 100, 7850, h + 2400, s.width + 200, 150, 300]], 0, say('frame'));
    if (s.curtain !== false) put(`SC-${n + 1}`, 'シャッター幕', [[s.x, 7900, h, s.width, 30, 2400]], 1, { ...say('curtain'), scenes: DOWN }, { scenes: DOWN });
    if (s.half) put(`SP-${n + 1}`, 'シャッター幕', [[s.x, 7900, h + 1200, s.width, 30, 1200]], 1, { scenes: s.half }, { scenes: s.half }); // half down, as a copy that says nothing of itself
  });
  const shc = { format: 'shc-model/1', level, version: 'test', source_sha256: '記載なし', previous_version: null, levels: LEVELS, unit: 'mm', references: {}, members, removed: [], spaces: [], scenes };
  const buf = file(shc, [[0.62, 0.62, 0.6], [0.45, 0.3, 0.18], [0.55, 0.75, 0.8]]);
  // What the small builder does not do: clear glass, and a parent that turns and stretches what is in it.
  const n = buf.readUInt32LE(12); const json = JSON.parse(buf.subarray(20, 20 + n)); const bin = buf.subarray(20 + n + 8);
  Object.assign(json.materials[2], { alphaMode: 'BLEND' }); json.materials[2].pbrMetallicRoughness.baseColorFactor[3] = 0.35;
  const top = json.nodes[json.scenes[0].nodes[0]];
  for (const [a, b] of inner) { // the parent: a quarter turn, twice as wide as high, somewhere else. Its children undo that, so the shape stays where it is
    const list = Array.from({ length: b - a }, (_, i) => a + i); const [s, t] = [2, 0.5];
    top.children = top.children.filter((i) => !list.includes(i)); // local x -> world -z * s, local z -> world x * t
    top.children.push(json.nodes.push({ matrix: [0, 0, -s, 0, 0, 1, 0, 0, t, 0, 0, 0, 5, 0, 1, 1], children: list }) - 1);
    for (const i of list) json.nodes[i].matrix = [0, 0, 1 / t, 0, 0, 1, 0, 0, -1 / s, 0, 0, 0, 1 / s, 0, -5 / t, 1];
  }
  return pack(json, bin);
}
