// Two marked floors of a small fictional meeting room with design options, the way docs/glb-compare.md
// describes them: scene.extras.compare (the items) and `compare` on the nodes that come and go.
//   colour   the furniture in three colours and a plain grey; the shape is there once, for all of them
//   duct     three routes, the third not together with a closed roof; `duct` is one item for both floors
//   opening  the roof with an opening or without (upper floor only)
//   above    what hangs overhead: there, or left out (as in the plan)
// Beside them a shutter, an automatic door and a table under the eye of a scene.
import { box } from './make-standard-glb.mjs';
import { store } from './make-shared-glb.mjs';

const LEVELS = [{ id: '1F', name: '1階', fl_mm: 0 }, { id: '2F', name: '2階', fl_mm: 4000 }];
const IN = { eye: [1500, 1200, 1200], target: [8000, 6000, 2000], up: [0, 0, 1], fov: 50, height: null, aspect: 1.5 };
export const VIEWS = [ // name, camera (Z over the floor), what is chosen; the first is what was exported
  { colour: 'oak', duct: 'now', opening: 'open', above: 'hide' },
  { name: '室内', camera: IN, colour: 'oak', duct: 'now', opening: 'open', above: 'show' },
  { name: '室内 青', camera: IN, colour: 'blue', duct: 'now', opening: 'open', above: 'show' },
  { name: '室内 経路1', camera: IN, colour: 'oak', duct: 'r1', opening: 'closed', above: 'show' },
  { name: '平面', camera: { eye: [5000, 4000, 9000], target: [5000, 4000, 0], up: [0, 1, 0], fov: null, height: 9000, aspect: 1.5 }, colour: 'oak', duct: 'now', opening: 'open', above: 'hide' },
  { name: '鳥瞰', camera: { eye: [18000, -12000, 14000], target: [5000, 4000, 0], up: [0, 0, 1], fov: 35, height: null, aspect: 1.5 }, colour: 'oak', duct: 'now', opening: 'open', above: 'hide' },
  { name: '机の上から', camera: { ...IN, eye: [3300, 3000, 1600] }, colour: 'oak', duct: 'now', opening: 'open', above: 'show' },
  { name: '視点だけ', only: true, camera: { ...IN, eye: [8500, 1200, 1700], target: [1500, 6000, 1200] } },
];
const NAMES = {
  colour: ['家具の色', { oak: '木目', blue: '青', dark: '濃色', plain: '無彩色' }], duct: ['ダクトの経路', { now: '現況', r1: '経路1', r2: '経路2' }],
  opening: ['屋根の開口', { open: '開口あり', closed: '開口なし' }], above: ['天井と頭上', { show: '出す', hide: '隠す' }],
};
export const ITEMS = Object.fromEntries(Object.entries(NAMES).map(([id, [, o]]) => [id, Object.keys(o)]));
const MATERIALS = { floor: [0.45, 0.42, 0.38], wall: [0.82, 0.82, 0.8], oak: [0.62, 0.36, 0.18], blue: [0.2, 0.42, 0.5], dark: [0.16, 0.17, 0.19], plain: [0.6, 0.6, 0.6], metal: [0.55, 0.6, 0.65], glass: [0.7, 0.85, 0.9] };
const M = Object.keys(MATERIALS);

// tables: how many. compare: false leaves the options out (the scenes still show them). views: another list
// of scenes than VIEWS, the exported view first. change(json): the last word.
export function compareGlb(level = '1F', { tables = 6, compare = true, background = 'day', views = VIEWS, change = () => {} } = {}) {
  const upper = level === '2F'; const z = LEVELS.find((l) => l.id === level).fl_mm; const items = Object.keys(NAMES).filter((k) => upper || k !== 'opening');
  const { nodes, solid, wire, file } = store(); const members = []; const again = []; const shows = views.map((v, i) => ({ v, i })).filter(({ v }) => !v.only);
  // looks: [{ material, in }] one node each, all with the same shape
  function put(id, category, boxes, looks, extras = {}) {
    const at = boxes.map(([x, y, h, ...size]) => [x, y, h + z, ...size]); const lo = [0, 1, 2].map((k) => Math.min(...at.map((b) => b[k]))); const hi = [0, 1, 2].map((k) => Math.max(...at.map((b) => b[k] + b[k + 3])));
    const index = members.push({ id: `${id}-${level}`, category, level, bbox_mm: [lo, hi] }) - 1; const seen = new Set(); let first = null;
    for (const { material, in: rule = {} } of looks) {
      const on = shows.filter(({ v }) => Object.entries(rule).every(([k, o]) => o.includes(v[k]))).map(({ i }) => i); on.forEach((i) => seen.add(i));
      const more = { category, ...(on.length < shows.length ? { scenes: on } : {}), ...(compare && Object.keys(rule).length ? { compare: { in: rule } } : {}), ...extras };
      let node;
      if (!first) { const { mesh, spans } = solid(at.map((b) => box(...b)), M.indexOf(material)); first = { mesh, n: spans.reduce((s, [, c]) => s + c, 0) }; node = { mesh }; } else { node = { mesh: first.mesh }; again.push([node, first.mesh, M.indexOf(material)]); }
      nodes.push({ ...node, extras: { ...more, ranges: [[index, 0, first.n, index]] } }); if (again.length && again[again.length - 1][0] === node) again[again.length - 1][0] = nodes[nodes.length - 1];
    }
    if (seen.size < shows.length) members[index].scenes = [...seen].sort((a, b) => a - b);
  }
  const one = (material, rule) => [{ material, in: rule }];
  put('FL', '床', [[0, 0, -200, 10000, 8000, 200]], one('floor'));
  put('WA', '壁', [[0, 7850, 0, 10000, 150, 3200], [0, 0, 0, 150, 7850, 3200], [9850, 0, 0, 150, 7850, 3200], [150, 0, 0, 9700, 150, 3200]], one('wall'));
  put('CE', '天井', [[0, 0, 3200, 3000, 8000, 200], [7000, 0, 3200, 3000, 8000, 200], [3000, 0, 3200, 4000, 2500, 200], [3000, 5500, 3200, 4000, 2500, 200]], one('wall', { above: ['show'] }));
  if (upper) {
    put('CL', '天井', [[3000, 2500, 3200, 4000, 3000, 200]], one('wall', { opening: ['closed'], above: ['show'] }));
    put('OP', '天井', [[3000, 2400, 3400, 4000, 100, 900], [3000, 5500, 3400, 4000, 100, 900]], one('wall', { opening: ['open'], above: ['show'] }));
  }
  const routes = { now: [[600, 1000, 2850, 8800, 400, 250]], r1: [[600, 6400, 2850, 8800, 400, 250], [4800, 2600, 2850, 300, 3800, 250]], r2: [[1000, 400, 2750, 300, 7000, 350], [8600, 400, 2750, 300, 7000, 350]] };
  for (const [k, boxes] of Object.entries(routes)) {
    put(`DU-${k}`, 'ダクト', boxes, one('metal', { duct: [k], above: ['show'] })); const { ranges, ...extras } = nodes[nodes.length - 1].extras;
    nodes.push({ mesh: wire(boxes.map(([x, y, h, ...s]) => box(x, y, h + z, ...s))), extras: { ...extras, edges: true } }); // its lines come and go with it
  }
  put('SC', '間仕切り', [[6900, 300, 0, 30, 2000, 2400]], [{ material: 'glass', in: { colour: ['oak', 'blue'] } }]); // glass, with two of the colours
  const looks = [{ material: 'oak', in: { colour: ['oak'] } }, { material: 'blue', in: { colour: ['blue'] } }, { material: 'dark', in: { colour: ['dark'] } }, { material: 'plain', in: { colour: ['plain'] } }];
  for (let t = 0; t < tables; t++) {
    const x = 2600 + (t % 3) * 2400; const y = 2600 + Math.floor(t / 3) * 2400;
    put(`TB${t + 1}`, '家具', [[x, y, 680, 1500, 800, 40], ...[[50, 50], [1390, 50], [50, 690], [1390, 690]].map(([a, b]) => [x + a, y + b, 0, 60, 60, 680])], looks);
  }
  put('SH', 'シャッター', [[4000, 7700, 2400, 2000, 140, 300]], one('metal'), { shutter: { v: 1, id: 's01', role: 'frame' } });
  put('SK', 'シャッター幕', [[4000, 7760, 0, 2000, 30, 2400]], one('dark'), { shutter: { v: 1, id: 's01', role: 'curtain' }, scenes: [] });
  put('AD', '自動扉・可動部', [[7000, 7760, 0, 900, 30, 2100]], one('metal'), { door: { v: 1, id: 'd01', leaf: 'left', pose: 'closed' }, autoEntrance: { v: 1, center: [7.45, z / 1000, -7.775], slide: [-0.85, 0, 0], reader: false } });
  const lift = (c) => ({ ...c, eye: [c.eye[0], c.eye[1], c.eye[2] + z], target: [c.target[0], c.target[1], c.target[2] + z] });
  const scenes = views.slice(1).map(({ name, camera, only }) => ({ name, shows: !only, levels: only ? [] : [level], camera: lift(camera) }));
  const shc = { format: 'shc-model/1', level, version: 'test', source_sha256: '記載なし', previous_version: null, levels: LEVELS, unit: 'mm', references: {}, members, removed: [], spaces: [], scenes };
  const buf = file(shc, Object.values(MATERIALS));
  const n = buf.readUInt32LE(12); const json = JSON.parse(buf.subarray(20, 20 + n)); const bin = buf.subarray(20 + n);
  for (const [node, mesh, material] of again) json.nodes[nodes.indexOf(node)].mesh = json.meshes.push({ primitives: [{ ...json.meshes[mesh].primitives[0], material }] }) - 1; // the same accessors
  const g = json.materials[M.indexOf('glass')]; g.alphaMode = 'BLEND'; g.pbrMetallicRoughness.baseColorFactor[3] = 0.35;
  if (compare) {
    json.scenes[0].extras.compare = {
      format: 'archview360-compare/1', ...(background ? { background } : {}),
      items: items.map((id) => ({ id, name: NAMES[id][0], default: Object.keys(NAMES[id][1])[0], options: Object.entries(NAMES[id][1]).map(([o, name]) => ({ id: o, name, ...(o === 'plain' ? { aid: true } : {}) })) })),
      views: views.map((v) => Object.fromEntries(items.filter((k) => v[k]).map((k) => [k, v[k]]))),
      exclude: upper ? [{ duct: 'r2', opening: 'closed' }] : [],
    };
  }
  change(json);
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const head = Buffer.alloc(20); [0x46546c67, 2, 20 + text.length + bin.length, text.length, 0x4e4f534a].forEach((v, i) => head.writeUInt32LE(v, i * 4));
  return Buffer.concat([head, text, bin]);
}
