// Two marked floors of a small fictional house with the scenes of a SketchUp model, the
// way walkthrough-gltf/shape-scenes.js describes them: scene.extras.shc.scenes, and
// `scenes` on the nodes and members that are not visible in every view.
// Table B and the roof plate are the two things that come and go.
import { box } from './make-standard-glb.mjs';
import { store } from './make-shared-glb.mjs';

const PARTS = [ // view 0 is as exported, scene n is view n + 1
  { id: 'FL-1', category: '床', level: '1F', at: [0, 0, -200, 8000, 6000, 200] },
  { id: 'WA-1', category: '壁', level: '1F', at: [0, 5850, 0, 8000, 150, 2800] },
  { id: 'TA-1', category: '家具', level: '1F', at: [1000, 1000, 0, 1600, 800, 700], scenes: [0, 1, 3, 4] },
  { id: 'TB-1', category: '家具', level: '1F', at: [5000, 3000, 0, 1200, 1200, 700], scenes: [2] },
  { id: 'FL-2', category: '床', level: '2F', at: [0, 0, 2800, 8000, 6000, 200] },
  { id: 'WA-2', category: '壁', level: '2F', at: [0, 5850, 3000, 8000, 150, 2500] },
  { id: 'RF-2', category: '屋根', level: '2F', at: [0, 0, 5500, 8000, 6000, 200], scenes: [0, 1, 3] },
  { id: 'RP-2', category: '基準点', level: '2F', at: [-1000, -1000, 3000, 100, 100, 100], reference: true },
];
export const SCENES = [
  { name: '外観', shows: true, levels: ['1F', '2F'], camera: { eye: [20000, -15000, 12000], target: [4000, 3000, 2500], up: [0, 0, 1], fov: 35, height: null, aspect: 1.5 } },
  { name: '1階 B案 平面', shows: true, levels: ['1F'], camera: { eye: [4000, 3000, 9000], target: [4000, 3000, 0], up: [0, 1, 0], fov: null, height: 7000, aspect: 1.5 } },
  { name: '南から（視点だけ）', shows: false, levels: [], camera: { eye: [4000, -9000, 1500], target: [4000, 3000, 1500], up: [0.1, 0, 1], fov: 50, height: null, aspect: 0 } },
  { name: '屋根を外す', shows: true, levels: ['1F', '2F'], camera: null },
];

const LEVELS = [{ id: '1F', name: '1階', fl_mm: 0 }, { id: '2F', name: '2階', fl_mm: 3000 }];
// extra: so many places of a loose block, to make a small file heavy to draw.
// as, levels: the same floor under another ID, in another list of floors. sha: null leaves it out, as
// skp-html-converter 0.8.0 does for a glb that is handed on.
export function scenesGlb(level, { scenes = SCENES, extra = 0, as = level, levels = LEVELS, version = 'test', sha = '0'.repeat(64) } = {}) {
  const { nodes, solid, file } = store();
  const parts = PARTS.filter((p) => p.level === level);
  const members = parts.map(({ at: [x, y, z, w, d, h], ...m }) => ({ ...m, level: as, bbox_mm: [[x, y, z], [x + w, y + d, z + h]] }));
  parts.forEach((p, i) => { // a node per member keeps what comes and goes apart
    const { mesh, spans } = solid([box(...p.at)], p.category === '家具' ? 1 : 0);
    nodes.push({ mesh, extras: { category: p.category, ranges: [[i, ...spans[0], i]], ...(p.scenes ? { scenes: p.scenes } : {}) } });
  });
  if (extra) { const { mesh } = solid([box(6500, 1000, 3000, 500, 500, 500)], 1); for (let i = 0; i < extra; i++) nodes.push({ mesh }); }
  return file({ format: 'shc-model/1', level: as, version, source_sha256: sha ?? '記載なし', previous_version: null, levels, unit: 'mm', references: {}, members, removed: [], spaces: [], scenes },
    [[0.6, 0.6, 0.6], [0.6, 0.3, 0.1]]);
}
