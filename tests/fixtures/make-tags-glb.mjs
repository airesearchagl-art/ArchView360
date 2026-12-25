// Two marked floors of a small fictional house with SketchUp tags, the way
// walkthrough-gltf/shape-tags.js describes them: folders, tags inside tags, two axes to
// filter by, members without a value and without a tag. The floors list their tags in
// another order, and each has tags of its own. As skp-html-converter writes it: a node per
// group and set of scenes, its lines in a node of their own.
import { box } from './make-standard-glb.mjs';
import { store } from './make-shared-glb.mjs';

const T = { // name -> its folders
  床: ['建築'], 壁: ['建築'], 天井: ['建築'], 家具一式: [], 家具_確定: ['家具'], 家具_仮: ['家具'], 確認対象: ['家具', '打合せ'], 機器: ['設備'], 基準点: [],
};
export const AXES = [{ name: '確度', values: ['確定', '仮設定'] }, { name: '種別', values: ['造作', '既製品'] }];
const PARTS = [ // tags: the outer one first
  { id: 'FL-1', level: '1F', tags: ['床'], at: [0, 0, -200, 8000, 6000, 200] },
  { id: 'WA-1', level: '1F', tags: ['壁'], at: [0, 5850, 0, 8000, 150, 2800] },
  { id: 'TA-1', level: '1F', tags: ['家具一式', '家具_確定'], facets: { 確度: '確定', 種別: '既製品' }, at: [1000, 1000, 0, 1600, 800, 700] },
  { id: 'TB-1', level: '1F', tags: ['家具一式', '確認対象'], facets: { 確度: '仮設定', 種別: '造作' }, at: [5000, 3000, 0, 1200, 1200, 700], scenes: [0, 2] },
  { id: 'TC-1', level: '1F', tags: ['家具_確定'], facets: { 確度: '確定' }, at: [3500, 1000, 0, 800, 800, 700] },
  { id: 'XX-1', level: '1F', tags: [], at: [6500, 1000, 0, 500, 500, 500] },
  { id: 'FL-2', level: '2F', tags: ['床'], at: [0, 0, 2800, 8000, 6000, 200] },
  { id: 'WA-2', level: '2F', tags: ['壁'], at: [0, 5850, 3000, 8000, 150, 2500] },
  { id: 'CE-2', level: '2F', tags: ['天井'], at: [0, 0, 5400, 8000, 6000, 50] },
  { id: 'TA-2', level: '2F', tags: ['家具_確定'], facets: { 確度: '確定', 種別: '造作' }, at: [1000, 1000, 3000, 1600, 800, 700] },
  { id: 'TD-2', level: '2F', tags: ['家具_仮'], facets: { 確度: '仮設定', 種別: '既製品' }, at: [4000, 1000, 3000, 1600, 800, 700] },
  { id: 'AC-2', level: '2F', tags: ['機器'], at: [6000, 4000, 5000, 900, 900, 300] },
  { id: 'RP-2', level: '2F', tags: ['基準点'], at: [-1000, -1000, 3000, 100, 100, 100], reference: true },
];
const LEVELS = [{ id: '1F', name: '1階', fl_mm: 0 }, { id: '2F', name: '2階', fl_mm: 3000 }];
export const SCENES = [{ name: '確認対象なし', shows: true, levels: ['1F', '2F'], camera: null }, { name: '全部', shows: true, levels: ['1F', '2F'], camera: null }];

// folders: false leaves the names of the folders out. axes: the name of the item (null: none). many: so many
// more groups of one block each, to count what has to be drawn. tagged: false writes the glb as before the tags.
// mark: other tags or facets for the reference point; shared: true puts it in one group with furniture.
export function tagsGlb(level, { folders = true, axes = 'facet_axes', many = 0, scenes = SCENES, tagged = true, mark = null } = {}) {
  const { nodes, solid, wire, file } = store();
  const parts = PARTS.filter((p) => p.level === level).map((p) => ({ ...p, ...(p.reference ? mark : {}) }));
  for (let i = 0; i < many; i++) parts.push({ id: `B-${i}`, level, tags: [`タグ${i}`], facets: { 確度: AXES[0].values[i % 2] }, at: [(i % 20) * 400, Math.floor(i / 20) * 400, (level === '1F' ? 0 : 3000) + 1000, 300, 300, 300] });
  const pathOf = (n) => (folders ? T[n] || ['多い'] : []);
  const names = [...new Set(parts.flatMap((p) => p.tags))]; if (level === '2F') names.reverse();
  const category = (p) => p.tags[p.tags.length - 1] || 'タグなし';
  const groups = []; const keys = [];
  for (const p of parts) { const k = JSON.stringify([p.tags, p.facets, !!p.reference && !p.shared]); p.group = keys.indexOf(k); if (p.group < 0) { p.group = keys.push(k) - 1; groups.push({ category: category(p), tag: p.tags.map((n) => names.indexOf(n)), ...(p.facets && axes ? { facets: p.facets } : {}) }); } }
  const members = parts.map((p) => { const [x, y, z, w, d, h] = p.at; return { id: p.id, category: category(p), level, bbox_mm: [[x, y, z], [x + w, y + d, z + h]], ...(p.reference ? { reference: true } : {}), ...(p.scenes ? { scenes: p.scenes } : {}), ...(tagged ? { group: p.group } : {}) }; });
  const sets = new Map(); parts.forEach((p, i) => { const k = `${p.group}/${p.scenes || ''}`; if (!sets.has(k)) sets.set(k, []); sets.get(k).push(i); });
  for (const list of sets.values()) {
    const p = parts[list[0]]; const boxes = list.map((i) => box(...parts[i].at)); const { mesh, spans } = solid(boxes, p.tags.length > 1 || p.facets ? 1 : 0);
    const extras = { category: category(p), ...(tagged ? { group: p.group } : {}), ...(p.scenes ? { scenes: p.scenes } : {}) };
    nodes.push({ mesh, extras: { ...extras, ranges: list.map((i, n) => [i, ...spans[n], i]) } }, { mesh: wire(boxes), extras: { ...extras, edges: true } });
  }
  return file({ format: 'shc-model/1', level, version: 'test', source_sha256: '記載なし', previous_version: null, levels: LEVELS, unit: 'mm', axes: 'X・Y・Zが上（SketchUpの原点）', references: {}, members, removed: [], spaces: [], scenes,
    ...(tagged ? { tags: names.map((name) => ({ name, path: pathOf(name) })), groups, ...(axes ? { [axes]: AXES } : {}) } : {}) }, [[0.6, 0.6, 0.6], [0.6, 0.3, 0.1]]);
}
