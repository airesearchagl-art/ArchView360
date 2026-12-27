// ArchView360 — shape review: shutters shown up, down or not at all, wherever one stands.
//
// A SketchUp model shows a shutter that is down in a scene of its own, and a scene also moves the
// eye. Here the frame and the curtain are switched alone: the eye, the floor and all other parts
// stay as they are.
//
// Written in the extras of a node (skp-html-converter; optional), its lines the same:
//   shutter  { v: 1, id, role: 'frame' | 'curtain' }
// A glb without it: the categories 「シャッター」 (frame) and 「シャッター幕」 (curtain), exactly these
// words, are switched all together, floor by floor. Names or numbers of scenes say nothing here.
//
// This file only decides. shape-review.js asks seen() before it draws, counts, finds or cuts, and
// what is switched off by its category or tag stays off whatever is said here.

export const FRAME = 'シャッター';
export const CURTAIN = 'シャッター幕';

// -> { id, role } of a node, null when it is not one, 'bad' when what it says cannot be read
function read(d) {
  const s = d.shutter;
  if (s === undefined) return d.category === FRAME ? { id: null, role: 'frame' } : d.category === CURTAIN ? { id: null, role: 'curtain' } : null;
  return s && s.v === 1 && typeof s.id === 'string' && s.id && (s.role === 'frame' || s.role === 'curtain') ? { id: s.id, role: s.role } : 'bad';
}
// Nobody stands on the edge of a curtain.
export const isCurtain = (o) => { const r = read(o.userData); return r !== null && r !== 'bad' ? r.role === 'curtain' : o.userData.category === CURTAIN; };

export function createShutters() {
  let list = new Map();              // key -> { key, level, id, part, frame: [extras], curtain: [extras] } of the floors that are shown
  let of = new Map();                // extras -> [key, role]
  let bad = new Set();               // IDs, or numbers, of what cannot be read
  const said = new Map();            // key -> 'open' | 'closed' | 'hidden', by hand; also for floors that are shown again later
  let target = null;                 // the key the buttons are for; null: all that are shown

  const aim = () => (list.has(target) ? [list.get(target)] : [...list.values()]);
  return {
    add(part) {
      part.root.traverse((o) => {
        const d = o.userData; if (!(o.isMesh || o.isLineSegments)) return;
        const r = read(d); if (r === null) return;
        if (r === 'bad') { bad.add(typeof d.shutter?.id === 'string' ? `${part.label}/${d.shutter.id}` : bad.size); return; }
        const key = JSON.stringify([part.label, r.id]);
        if (!list.has(key)) list.set(key, { key, level: part.label, id: r.id, part, frame: [], curtain: [] });
        list.get(key)[r.role].push(d); of.set(d, [key, r.role]);
      });
    },
    clear() { list = new Map(); of = new Map(); bad = new Set(); },
    // The next scene, or other files: as saved again.
    forget() { said.clear(); target = null; },
    has: (x) => of.has(x),
    // Is this node there (x: its extras)? undefined: nothing was said, the scene decides.
    seen(x) {
      const k = of.get(x); const s = k && said.get(k[0]); if (!s) return undefined;
      return k[1] === 'frame' ? s !== 'hidden' : s === 'closed';
    },
    all: () => [...list.values()],
    get bad() { return bad.size; },
    get target() { return list.has(target) ? target : null; },
    set target(key) { target = key; },
    // Down is only possible where there is a curtain.
    canShut: () => aim().some((s) => s.curtain.length),
    without: () => aim().filter((s) => !s.curtain.length).length, // so many have none
    set(state) { for (const s of aim()) { if (state === null) said.delete(s.key); else if (state !== 'closed' || s.curtain.length) said.set(s.key, state); else if (said.get(s.key) === 'hidden') said.set(s.key, 'open'); } }, // without a curtain: the frame at least
    get(key) { return said.get(key) || null; },
    told: () => [...list.keys()].some((k) => said.has(k)),
    // what all of them have been told: a state, null (nothing) or undefined (not the same)
    // (a frame without a curtain is as down as it can be)
    now() {
      const v = aim().map((s) => ({ s: said.get(s.key) || null, bare: !s.curtain.length })); const down = v.some((x) => x.s === 'closed');
      const w = new Set(v.filter((x) => !(down && x.bare && x.s !== 'hidden')).map((x) => x.s)); return w.size === 1 ? [...w][0] : undefined;
    },
  };
}
