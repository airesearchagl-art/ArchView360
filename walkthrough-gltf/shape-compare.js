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
// it has something for. Each file numbers the scenes its own way: add() is given how to read a number
// here as the file's own. What a scene shows of an item is said by the floor one is on, for all floors.
//
// This file only decides. shape-review.js asks out() and there() before it draws, counts, finds or cuts.

import { seenIn } from './shape-scenes.js';
import { CURTAIN } from './shape-shutters.js';

export const FORMAT = 'archview360-compare/1';
const MOST = { items: 12, options: 12, rules: 100, name: 40 };
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const list = (v) => (Array.isArray(v) ? v : []);
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && ID.test(v);
const words = (v, id) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim() : '').slice(0, MOST.name) || id;

// What a file says of its items -> { items, views, exclude, background, over }, or null when it says
// nothing; { unknown: true } when it is written in a way this page does not know.
export function readCompare(extras) {
  const d = extras?.compare; if (d === undefined) return null;
  if (!plain(d) || d.format !== FORMAT) return { unknown: true };
  const items = new Map(); let over = false;
  for (const i of list(d.items)) {
    if (!plain(i) || !isId(i.id) || items.has(i.id)) continue;
    const options = new Map();
    for (const o of list(i.options)) {
      if (!plain(o) || !isId(o.id) || options.has(o.id)) continue;
      if (options.size >= MOST.options) { over = true; break; }
      options.set(o.id, { id: o.id, name: words(o.name, o.id), aid: o.aid === true });
    }
    if (options.size < 2) continue;
    if (items.size >= MOST.items) { over = true; break; }
    items.set(i.id, { id: i.id, name: words(i.name, i.id), options, usual: options.has(i.default) ? i.default : options.keys().next().value });
  }
  const choice = (v) => new Map(plain(v) ? Object.entries(v).filter(([k, o]) => items.get(k)?.options.has(o)) : []);
  return { items, over, views: list(d.views).map(choice), exclude: list(d.exclude).slice(0, MOST.rules).filter((r) => plain(r) && Object.keys(r).length > 1 && choice(r).size === Object.keys(r).length).map(choice),
    background: typeof d.background === 'string' ? d.background : null };
}
// What a node says -> [[item, [options]]]; [] when it names no item of its file; null when it cannot be read.
export function rulesOf(c, items) {
  if (!plain(c) || !plain(c.in)) return null;
  const rules = Object.entries(c.in).filter(([id]) => items.has(id)).map(([id, v]) => [id, list(v).filter((o) => items.get(id).options.has(o))]);
  return rules.some(([, v]) => !v.length) ? null : rules;
}
// A copy that lies in the place of another part: the open pose of a door, a curtain that is down.
// It comes with an option only where the file says so; the shut leaf and the frame come always.
const rests = (d) => d.door?.pose === 'open' || d.shutter?.role === 'curtain' || d.category === CURTAIN;

export function createCompare() {
  let files = [];                    // what the shown floors say, in the order they were added
  let of = new Map();                // extras of a node -> { in: [[item, [options]]], scenes, file, rests }
  let bad = 0; let unknown = false; let dropped = [];
  const said = new Map();            // item -> option, by hand, the last one last; also for floors that are shown again later

  // What a floor has in its own view. Its nodes' `scenes` tell the same.
  const saved = (id, at, f) => f.views[f.view(at)]?.get(id) ?? f.items.get(id).usual;
  // The option that a view shows; the first floor that knows says it. f: as that floor has it (a floor
  // may lack an option that another one has: it then stays with its own).
  function base(id, at, f = null) {
    let o; for (const g of files) { o = g.views[g.view(at)]?.get(id); if (o !== undefined) break; }
    o ??= files.find((g) => g.items.has(id))?.items.get(id).usual;
    return !f || f.items.get(id).options.has(o) ? o : saved(id, at, f);
  }
  const knows = (id, o, f) => (f ? [f] : files).some((g) => g.items.get(id)?.options.has(o));
  const now = (id, at, f = null) => (said.has(id) && knows(id, said.get(id), f) ? said.get(id) : base(id, at, f));
  const fits = (c, choice) => c.in.every(([id, options]) => options.includes(choice(id)));
  const same = (c, at) => c.in.every(([id]) => now(id, at, c.file) === saved(id, at, c.file));
  const met = (r, at, but) => [...r].every(([k, v]) => k === but || (files.some((f) => f.items.has(k)) && now(k, at) === v));
  return {
    // first: the floor one is on, asked before the others. view: a number of a view here -> in that file.
    add(part, first = true, view = (at) => at) {
      const f = readCompare(part.root.userData); if (!f) return;
      if (f.unknown) { unknown = true; return; }
      f.view = view; if (first) files.unshift(f); else files.push(f);
      if (!f.items.size) return;
      part.root.traverse((o) => {
        const c = o.userData.compare; if (c === undefined || o === part.root) return;
        const rules = o.isMesh || o.isLineSegments ? rulesOf(c, f.items) : null; // not a mesh: a parent, or a mesh of several materials
        if (!rules) { bad++; return; } // as the scenes have it
        if (rules.length) of.set(o.userData, { in: rules, scenes: Array.isArray(c.scenes) ? c.scenes : null, file: f, rests: rests(o.userData) });
      });
    },
    clear() { files = []; of = new Map(); bad = 0; unknown = false; dropped = []; },
    // The next scene, or other files: as saved again.
    release() { said.clear(); dropped = []; },
    has: (x) => of.has(x),
    // Does this node (x: its extras) belong to an option that is not chosen?
    out(x, at) {
      const c = of.get(x); if (!c) return false;
      if (same(c, at)) return !fits(c, (id) => saved(id, at, c.file)) && !(Array.isArray(x.scenes) && x.scenes.includes(c.file.view(at))); // the scene decides; where it says nothing: the option
      return !fits(c, (id) => now(id, at, c.file));
    },
    // Is it in the view (only for a node that has(x)): by its scenes, or because its option was chosen by hand and nothing speaks against it.
    there(x, at) {
      const c = of.get(x);
      const v = c.file.view(at);
      if (fits(c, (id) => saved(id, at, c.file))) return seenIn(x, v);
      if (same(c, at)) return Array.isArray(x.scenes) && x.scenes.includes(v);
      return c.scenes ? c.scenes.includes(v) : !c.rests;
    },
    items(at) {
      const seen = new Map();        // floors together: an item once, with the options of all of them, in the order of the fullest list
      for (const f of [...files].sort((a, b) => b.items.size - a.items.size)) for (const i of f.items.values()) {
        if (!seen.has(i.id)) seen.set(i.id, { id: i.id, name: i.name, options: new Map() });
        for (const o of i.options.values()) if (!seen.get(i.id).options.has(o.id)) seen.get(i.id).options.set(o.id, o);
      }
      return [...seen.values()].map((i) => ({ id: i.id, name: i.name, now: now(i.id, at), options: [...i.options.values()].map((o) => ({ ...o, off: now(i.id, at) !== o.id && this.barred(i.id, o.id, at) })) }));
    },
    // Would this option make a combination that was not made?
    barred(id, o, at) { return files.some((f) => f.exclude.some((r) => r.get(id) === o && met(r, at, id))); },
    pick(id, o, at) { if (!knows(id, o) || (now(id, at) !== o && this.barred(id, o, at))) return false; dropped = []; said.delete(id); said.set(id, o); return true; },
    // Another floor is there: what was chosen without it may not have been made together with what it has.
    // The last choice gives way. -> something changed
    settle(at) {
      let some = false;
      for (let i = 0; i < MOST.items; i++) {
        const r = files.flatMap((f) => f.exclude).find((x) => met(x, at) && [...x.keys()].some((k) => said.has(k))); if (!r) break;
        const id = [...said.keys()].filter((k) => r.has(k)).pop(); said.delete(id); some = true;
        const item = files.find((f) => f.items.has(id)).items.get(id); dropped.push(item.name);
      }
      return some;
    },
    // Floors together follow one of them: is that, without any choice by hand, a combination that was not made?
    clash: (at) => files.length > 1 && files.some((f) => f.exclude.some((r) => met(r, at))),
    told: () => said.size > 0,
    // Is something shown that the scene would not show?
    moved: (at) => [...said.keys()].some((id) => files.some((f) => f.items.has(id) && now(id, at, f) !== base(id, at, f))),
    // Is there a node that only the option decides on? What a view shows is then not known from its scenes alone.
    get loose() { return [...of.keys()].some((x) => !Array.isArray(x.scenes)); },
    get bad() { return bad; }, get unknown() { return unknown; }, get over() { return files.some((f) => f.over); }, get dropped() { return dropped; },
    get background() { for (const f of files) if (f.background) return f.background; return null; },
  };
}
