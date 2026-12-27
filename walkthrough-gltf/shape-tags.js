// ArchView360 — shape review: what is switched on and off, and the SketchUp tags of a
// marked glb (skp-html-converter): their folders, tags inside tags, and the filter.
//
// scene.extras.shc, all optional. A glb without them has its categories in one flat list.
//   tags        [{ name, path }]  the tags used on this floor; path: the names of the folders, from outside
//   facet_axes  [{ name, values }]  what can be filtered by, and the order of the values
//   groups      [{ category, tag, facets }]  tag: numbers in `tags`, the outer tag first ([] without a tag);
//               facets: a value per axis
// A node, and a member, carries `group`: the number of its group. The numbers differ from floor to
// floor, so a tag is known by its folders and its name (key).
// A group (or category) that holds nothing but reference points gets a row of its own, outside the folders:
// it starts off, and must not take furniture with the same tag along.
//
// This file only decides; it draws nothing. shape-review.js has the panel and the model.

export const NONE = '記載なし';     // a member that has no value on an axis

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => typeof v === 'string' && v !== '';
// A tag in no folder has its name as key, so it is the same as the category of a glb without tags.
const keyOf = (path, name) => (path.length ? JSON.stringify([...path, name]) : name);
export const folderKey = (path) => `/${JSON.stringify(path)}`;
export const markKey = (name) => `//${name}`; // reference points
const plainTag = (name) => ({ key: name, name, path: [] });
const flat = new Map();             // category -> its unit
const unitOf = (category) => { if (!flat.has(category)) flat.set(category, { chain: [plainTag(category)], facets: {} }); return flat.get(category); };

// Reads the groups of one floor. -> { tagged, axes, unit(x) }: the unit { chain, facets } of a node or a member
// (reference points: also `reference`, and `tags`, the tags they have in SketchUp).
export function readTags(info) {
  const tags = list(info.tags).map((t) => { const path = list(t?.path).filter(text); return text(t?.name) ? { key: keyOf(path, t.name), name: t.name, path } : null; });
  const groups = list(info.groups).map((g) => {
    if (!g || typeof g !== 'object') return null;
    const chain = [...new Map(list(g.tag).map((i) => tags[i]).filter(Boolean).map((t) => [t.key, t])).values()];
    const facets = Object.fromEntries(Object.entries(g.facets || {}).filter(([, v]) => text(v)));
    return { chain: chain.length ? chain : [plainTag(String(g.category))], facets };
  });
  const id = (x) => (groups[x.group] ? x.group : `${x.category}`);
  const only = new Map(); for (const m of list(info.members)) only.set(id(m), !!m.reference && only.get(id(m)) !== false);
  const marks = new Map(); const mark = (k, { chain, facets }) => {
    const { name } = chain[chain.length - 1];
    if (!marks.has(k)) marks.set(k, { chain: [{ key: markKey(name), name: name.includes('基準点') ? name : `${name}（基準点）`, path: [] }], tags: chain, facets, reference: true });
    return marks.get(k);
  };
  const axes = ([info.facet_axes, info.axes].find(Array.isArray) || []).filter((a) => text(a?.name)).map((a) => ({ name: a.name, values: list(a.values).filter(text) }));
  return { tagged: groups.length > 0, axes, unit: (x) => { const u = groups[x.group] || unitOf(x.category); return only.get(id(x)) ? mark(id(x), u) : u; } };
}

export function createTags() {
  // Set by hand: key -> { on, path, folder }. The nearest one counts: the tag's own, else that of its
  // innermost folder, else `usual`. So a choice also holds for tags of floors that are not open yet.
  const rules = new Map();
  let usual = true;                 // false after だけ表示 and すべて隠す
  const start = new Map();          // off when the glb opens: the reference points
  const filter = new Map();         // axis -> Set of the values that stay
  const folded = new Set();         // folders closed in the list

  const said = (tag) => {
    const own = rules.get(tag.key); if (own) return own.on;
    for (let i = tag.path.length; i > 0; i--) { const r = rules.get(folderKey(tag.path.slice(0, i))); if (r) return r.on; }
    return undefined;
  };
  const isOn = (tag) => said(tag) ?? usual;
  // Like SketchUp: a tag that is off hides what is inside it. Only 「だけ表示」 looks past an outer tag
  // that is off just because it was not asked for.
  function passes(unit) {
    let some = false;
    for (const t of unit.chain) { const s = said(t); if (s === false) return false; if (s ?? usual) some = true; }
    return some;
  }
  const fits = (unit, but) => { for (const [axis, keep] of filter) if (axis !== but && !keep.has(unit.facets[axis] ?? NONE)) return false; return true; };
  const inside = (path, r) => r.path.length >= path.length && path.every((p, i) => r.path[i] === p);

  const restart = (on) => { rules.clear(); usual = on; for (const [k, r] of start) rules.set(k, r); };
  function turn(tag, on) { rules.set(tag.key, { on, path: tag.path, name: tag.name }); }
  function turnFolder(path, on) {   // everything in it, also what was set one by one
    for (const [k, r] of [...rules]) if (inside(path, r)) rules.delete(k);
    rules.set(folderKey(path), { on, path, folder: true });
  }
  return {
    isOn, passes, turn, turnFolder, folded,
    said,
    shown: (unit) => passes(unit) && fits(unit),
    fits,
    // things that start switched off
    startOff(unit) { const t = unit.chain[unit.chain.length - 1]; if (start.has(t.key)) return; start.set(t.key, { on: false, path: t.path, name: t.name }); if (!rules.has(t.key)) rules.set(t.key, start.get(t.key)); },
    showAll() { restart(true); },
    hideAll() { restart(false); },
    only(tag) { restart(false); turn(tag, true); },
    onlyFolder(path) { restart(false); turnFolder(path, true); },
    // what 「だけ表示」 or single ticks asked for, when everything else is off; null otherwise
    asked: () => (usual ? null : [...rules].filter(([, r]) => r.on).map(([key, r]) => ({ key, name: r.folder ? r.path[r.path.length - 1] : r.name, folder: !!r.folder, path: r.path }))),
    // the filter
    values: (axis) => filter.get(axis) || new Set(),
    axes: () => [...filter.keys()],
    pick(axis, value) { const s = new Set(filter.get(axis)); if (s.has(value)) s.delete(value); else s.add(value); if (s.size) filter.set(axis, s); else filter.delete(axis); },
    anyValue(axis) { if (axis === undefined) filter.clear(); else filter.delete(axis); },
    // regroup: the names mean something else now. forget: other files are opened.
    regroup() { rules.clear(); usual = true; },
    forget() { rules.clear(); start.clear(); filter.clear(); folded.clear(); usual = true; },
  };
}

// The rows of the list. units: one per member that is in the view. -> { rows, total, lit }
//   { folder: path, name, depth, own, all, state }  and  { tag, depth, own, all, state, blocked, alone }
//   own: the members whose innermost tag it is (they add up to the number of members); all: with those further inside
//   state: 'on' | 'off' | 'some'; blocked: it is on, but a tag around it is off
export function tagRows(units, tags) {
  const seen = new Map(); let lit = 0;
  for (const u of units) {
    const ok = tags.passes(u); if (ok) lit++;
    u.chain.forEach((t, i) => {
      let r = seen.get(t.key); if (!r) seen.set(t.key, r = { tag: t, own: 0, all: 0, lit: 0 });
      r.all++; if (ok) r.lit++; if (i === u.chain.length - 1) r.own++;
    });
  }
  const asked = tags.asked();
  for (const r of seen.values()) {
    const s = tags.said(r.tag);
    r.state = s === false ? 'off' : tags.isOn(r.tag) || r.lit === r.all ? 'on' : r.lit ? 'some' : 'off';
    r.blocked = r.state === 'on' && !r.lit;
    r.alone = r.lit > 0 && r.lit === r.all && r.lit === lit && r.all < units.length && (!asked || asked.length !== 1 || asked[0].key === r.tag.key);
  }
  const root = { path: [], folders: new Map(), tags: [] };
  for (const r of seen.values()) {
    let at = root;
    r.tag.path.forEach((name, i) => { if (!at.folders.has(name)) at.folders.set(name, { path: r.tag.path.slice(0, i + 1), name, folders: new Map(), tags: [] }); at = at.folders.get(name); });
    at.tags.push(r);
  }
  const by = (f) => (a, b) => f(a).localeCompare(f(b), 'ja');
  const rows = [];
  const walk = (node, depth, hidden) => { // -> the tags inside
    const all = [];
    for (const f of [...node.folders.values()].sort(by((x) => x.name))) {
      const row = { folder: f.path, name: f.name, depth, open: !tags.folded.has(folderKey(f.path)) }; if (!hidden) rows.push(row);
      const inner = walk(f, depth + 1, hidden || !row.open); all.push(...inner);
      row.own = inner.reduce((s, r) => s + r.own, 0); row.state = inner.every((r) => r.state === 'on') ? 'on' : inner.every((r) => r.state === 'off') ? 'off' : 'some';
      row.blocked = row.state === 'on' && inner.every((r) => r.blocked);
      row.alone = !!asked && asked.length === 1 && asked[0].key === folderKey(f.path) && row.state === 'on';
    }
    for (const r of node.tags.sort(by((x) => x.tag.name))) { all.push(r); if (!hidden) rows.push({ ...r, depth }); }
    return all;
  };
  const every = walk(root, 0, false);
  return { rows, every, total: units.length, lit };
}
