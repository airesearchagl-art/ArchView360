// ArchView360 — shape review: design options, chosen one item at a time.
//
// A glb may hold several options of one thing (colours of the furniture, routes of the ducts, an
// opening in the roof...). A SketchUp scene shows one of them, but a scene also moves the eye and
// ends the walk. Here each item is chosen alone: the eye, the floor, the walk, the other items, the
// tags, the doors and the shutters stay as they are.
//
// All of it is written in the glb (docs/glb-compare.md), nothing in it is run:
//   scene.extras.compare  { format: "archview360-compare/1",
//     items: [{ id, name, default, options: [{ id, name, aid }] }],
//     views: [{ item: option }]   per view, numbered like `scenes` of the nodes (0: as exported)
//     exclude: [{ item: option }] combinations that were not made
//     background }                how the page looks when the file opens (app.js)
//   node.extras.compare   { in: { item: [options] }, scenes: [views] }
// A node is there when it fits every item it names. `scenes` of the node keeps saying what a view
// shows, options included, so a page that knows nothing of this still shows the scenes right.
// A glb without it is as before.
//
// Files of several floors: the same item id is one item, chosen once. A floor names only the items
// it has something for.
//
// This file only decides. shape-review.js asks seen() before it draws, counts, finds or cuts.

export const FORMAT = 'archview360-compare/1';
const MOST = { items: 12, options: 12, rules: 100, name: 40 };
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const list = (v) => (Array.isArray(v) ? v : []);
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && ID.test(v);
const words = (v, id) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim() : '').slice(0, MOST.name) || id;

// What a file says of its items -> { items, views, exclude, background }, or null when it says
// nothing; { unknown: true } when it is written in a way this page does not know.
export function readCompare(extras) {
  const d = extras?.compare; if (d === undefined) return null;
  if (!plain(d) || d.format !== FORMAT) return { unknown: true };
  const items = new Map();
  for (const i of list(d.items)) {
    if (items.size >= MOST.items) break;
    if (!plain(i) || !isId(i.id) || items.has(i.id)) continue;
    const options = new Map();
    for (const o of list(i.options)) if (options.size < MOST.options && plain(o) && isId(o.id) && !options.has(o.id)) options.set(o.id, { id: o.id, name: words(o.name, o.id), aid: o.aid === true });
    if (options.size > 1) items.set(i.id, { id: i.id, name: words(i.name, i.id), options, usual: options.has(i.default) ? i.default : options.keys().next().value });
  }
  const choice = (v) => new Map(plain(v) ? Object.entries(v).filter(([k, o]) => items.get(k)?.options.has(o)) : []);
  return { items, views: list(d.views).map(choice), exclude: list(d.exclude).slice(0, MOST.rules).filter((r) => plain(r) && Object.keys(r).length > 1 && choice(r).size === Object.keys(r).length).map(choice),
    background: typeof d.background === 'string' ? d.background : null };
}

export function createCompare() {
  let files = [];                    // what the shown floors say, in the order they were added
  let of = new Map();                // extras of a node -> { in: [[item, [options]]], scenes }
  let bad = 0; let unknown = false;
  const said = new Map();            // item -> option, by hand; also for floors that are shown again later

  const find = (id) => { for (const f of files) if (f.items.has(id)) return f.items.get(id); return null; };
  const has = (id, o) => files.some((f) => f.items.get(id)?.options.has(o));
  // The option that a view shows; the first floor that knows says it.
  function base(id, at) {
    for (const f of files) { const o = f.views[at]?.get(id); if (o !== undefined) return o; }
    return find(id)?.usual;
  }
  const now = (id, at) => (has(id, said.get(id)) ? said.get(id) : base(id, at));
  const fits = (c, choice) => c.in.every(([id, options]) => options.includes(choice(id)));
  return {
    add(part) {
      const f = readCompare(part.root.userData); if (!f) return;
      if (f.unknown) { unknown = true; return; }
      if (!f.items.size) return;
      files.push(f);
      part.root.traverse((o) => {
        const c = o.userData.compare; if (c === undefined || !(o.isMesh || o.isLineSegments)) return;
        const rules = plain(c) && plain(c.in) ? Object.entries(c.in).filter(([id]) => f.items.has(id)).map(([id, v]) => [id, list(v).filter((x) => f.items.get(id).options.has(x))]) : [];
        // Nothing that can be read: as the scenes have it. An item this file does not know says nothing.
        if (!rules.length || rules.some(([, v]) => !v.length)) { if (!plain(c) || !plain(c.in) || rules.length) bad++; return; }
        of.set(o.userData, { in: rules, scenes: Array.isArray(c.scenes) ? c.scenes : null });
      });
    },
    clear() { files = []; of = new Map(); bad = 0; unknown = false; },
    // The next scene, or other files: as saved again.
    release() { said.clear(); },
    has: (x) => of.has(x),
    // Is this node there (x: its extras)? false: another option is chosen. true: it was chosen by
    // hand, and no scene speaks against it. undefined: nothing to say, the scene decides.
    seen(x, at) {
      const c = of.get(x); if (!c) return undefined;
      if (c.in.every(([id]) => now(id, at) === base(id, at))) return undefined; // its items are as the scene was saved
      if (!fits(c, (id) => now(id, at))) return false;
      if (fits(c, (id) => base(id, at))) return undefined;
      return c.scenes === null || c.scenes.includes(at);
    },
    items(at) {
      const seen = new Map();        // floors together: an item once, with the options of all of them
      for (const f of files) for (const i of f.items.values()) {
        if (!seen.has(i.id)) seen.set(i.id, { id: i.id, name: i.name, options: new Map() });
        for (const o of i.options.values()) if (!seen.get(i.id).options.has(o.id)) seen.get(i.id).options.set(o.id, o);
      }
      return [...seen.values()].map((i) => ({ id: i.id, name: i.name, now: now(i.id, at), options: [...i.options.values()].map((o) => ({ ...o, off: now(i.id, at) !== o.id && this.barred(i.id, o.id, at) })) }));
    },
    // Would this option make a combination that was not made?
    barred(id, o, at) { return files.some((f) => f.exclude.some((r) => r.get(id) === o && [...r].every(([k, v]) => k === id || now(k, at) === v))); },
    pick(id, o, at) { if (!has(id, o) || (now(id, at) !== o && this.barred(id, o, at))) return false; said.set(id, o); return true; },
    told: () => said.size > 0,
    // Is something shown that the scene would not show?
    moved: (at) => [...said.keys()].some((id) => find(id) && now(id, at) !== base(id, at)),
    get bad() { return bad; }, get unknown() { return unknown; },
    get background() { for (const f of files) if (f.background) return f.background; return null; },
  };
}
