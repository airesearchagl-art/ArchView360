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
// A curtain without it in a glb that has it elsewhere is a copy for a scene of its own (half down, say): it is
// there as the scene has it, and gives way as soon as the shutter in the same place is switched by hand.
//
// This file only decides. shape-review.js asks seen() before it draws, counts, finds or cuts, and
// what is switched off by its category or tag stays off whatever is said here.

export const FRAME = 'シャッター';
export const CURTAIN = 'シャッター幕';
const HANGS = 6;                     // m below its frame where a copy is looked for when the shutter has no curtain of its own

// -> { id, role } of a node, null when it is not one, 'bad' when what it says cannot be read
function read(d) {
  const s = d.shutter;
  if (s === undefined) return d.category === FRAME ? { id: null, role: 'frame' } : d.category === CURTAIN ? { id: null, role: 'curtain' } : null;
  return s && s.v === 1 && typeof s.id === 'string' && s.id && (s.role === 'frame' || s.role === 'curtain') ? { id: s.id, role: s.role } : 'bad';
}
// Nobody stands on the edge of a curtain.
export const isCurtain = (o) => { const r = read(o.userData); return r !== null && r !== 'bad' ? r.role === 'curtain' : o.userData.category === CURTAIN; };

// the space a node takes, and whether two of them are in the same place (metres; side by side is not)
const room = (o) => { o.updateWorldMatrix(true, false); if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); return o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld); };
const together = (a, b) => { const by = ['x', 'y', 'z'].map((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k])); return by.every((v) => v > -0.001) && by.filter((v) => v > 0.05).length > 1; };

export function createShutters() {
  let list = new Map();              // key -> { key, level, id, part, frame: [extras], curtain: [extras] } of the floors that are shown
  let of = new Map();                // extras -> [key, role]
  let copies = new Map();            // extras of a copy -> the keys of the shutters in its place
  let bad = new Set();               // IDs, or numbers, of what cannot be read
  const said = new Map();            // key -> 'open' | 'closed' | 'hidden', by hand; also for floors that are shown again later
  let target = null;                 // the key the buttons are for; null: all that are shown

  const aim = () => (list.has(target) ? [list.get(target)] : [...list.values()]);
  return {
    add(part) {
      const nodes = []; part.root.traverse((o) => { if (o.isMesh || o.isLineSegments) nodes.push(o); });
      const marked = nodes.some((o) => o.userData.shutter !== undefined); const own = []; const loose = [];
      for (const o of nodes) {
        const d = o.userData; const r = read(d); if (r === null) continue;
        if (marked && r.id === null) { if (r.role === 'curtain') loose.push(o); continue; }
        if (r === 'bad') { bad.add(typeof d.shutter?.id === 'string' ? `${part.label}/${d.shutter.id}` : bad.size); continue; }
        const key = JSON.stringify([part.label, r.id]);
        if (!list.has(key)) list.set(key, { key, level: part.label, id: r.id, part, frame: [], curtain: [] });
        list.get(key)[r.role].push(d); of.set(d, [key, r.role]); own.push([key, r.role, o]);
      }
      if (!loose.length) return;
      const places = own.filter(([key, role]) => role === 'curtain' || !list.get(key).curtain.length).map(([key, role, o]) => { const b = room(o); if (role === 'frame') b.min.y -= HANGS; return { key, b, bare: role === 'frame' }; });
      for (const o of loose) {
        const b = room(o); const here = places.filter((p) => together(b, p.b)); const drop = (p) => Math.abs(p.b.max.y - b.max.y);
        // Where a curtain is, it is that one's. Else it hangs from the nearest frame, not from that of the storey above.
        const sure = here.filter((p) => !p.bare); const least = Math.min(...here.map(drop));
        const keys = new Set((sure.length ? sure : here.filter((p) => drop(p) < least + 0.3)).map((p) => p.key)); if (keys.size) copies.set(o.userData, [...keys]);
      }
    },
    clear() { list = new Map(); of = new Map(); copies = new Map(); bad = new Set(); },
    // The next scene, or other files: as saved again.
    forget() { said.clear(); target = null; },
    has: (x) => of.has(x) || copies.has(x),
    // Is this node there (x: its extras)? undefined: nothing was said, the scene decides.
    seen(x) {
      if (copies.get(x)?.some((key) => said.has(key))) return false;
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
