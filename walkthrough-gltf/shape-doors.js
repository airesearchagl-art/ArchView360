// ArchView360 — shape review: automatic doors that open for someone who walks up to them.
//
// Written in the extras of the node of a leaf (skp-html-converter; all optional):
//   autoEntrance  { v: 1, center: [x, y, z], slide: [x, 0, z], reader }  the shut leaf only.
//                 center: the middle of the opening, on the floor; slide: from shut to open.
//                 Both in the metres of the glTF world. reader: there is a card reader; nothing is
//                 asked here, whoever comes near is taken to have been let in.
//   door          { v: 1, id, leaf, pose: 'closed' | 'open' }  which shut and open copies are one door.
// The lines of a leaf are a node of their own and carry the same. What does not move (frame,
// sensor) carries neither.
//
// A glb with autoEntrance alone has no way to tell which open copy belongs to a leaf. Its shut
// leaves move where they are drawn, and its open copies stay as the scene shows them.
//
// This file only decides and moves the leaves. shape-review.js says when somebody walks, draws the
// panel and asks seen() before it draws anything. A door that cannot be moved as a whole stays still
// as a whole. Nothing here is a control of a real door, an entry check or a way out.

import * as THREE from 'three';
import { seenIn } from './shape-scenes.js';

export const LEAF = '自動扉・可動部';   // the category of what moves

const NEAR = { across: 1.7, along: 0.55 };  // m: someone this near the opening opens it (along: beyond half the slide)
const LEFT = { across: 2.1, along: 0.83 };  // m: and it stays open until they are this far
const EYE = { min: 0.2, max: 2.75 };        // m: the eye above the floor of the door; other floors do not count
const SLIDE = { min: 0.2, max: 3 };         // m
const TIME = { open: 0.55, shut: 0.78 };    // s, from end to end: for the picture only
const MOST = 1024;                          // nodes that may move, the lines included

const WHY = {
  version: '読めない版の指定', form: '指定の形が違う', category: `部位が「${LEAF}」でない`,
  pose: '開いた姿と閉じた姿の指定がそろっていない', turn: '置かれ方から動く向きを計算できない', many: '数が多すぎる',
};

const three = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
const leafOf = (d) => d.autoEntrance !== undefined || d.door !== undefined;
// Nobody stands on the top of a leaf, open or shut.
export const isLeaf = (o) => leafOf(o.userData) || o.userData.category === LEAF;

// The slide of a leaf in the space its position is given in: a direction, so the place of the parent
// does not count. null when the parent flattens it.
function local(o, slide) {
  const d = new THREE.Vector3().fromArray(slide); if (!o.parent) return d;
  const m = new THREE.Matrix3().setFromMatrix4(o.parent.matrixWorld);
  const v = d.clone().applyMatrix3(m.clone().invert()); // all zero when there is no way back
  return v.toArray().every(Number.isFinite) && v.clone().applyMatrix3(m).distanceTo(d) < 1e-5 ? v : null;
}

function check(d) { // what is wrong with one node, or null
  const { door, autoEntrance: a } = d;
  if (door !== undefined && (door === null || typeof door !== 'object')) return 'form';
  if ((door && door.v !== 1) || (a && a.v !== 1)) return 'version';
  if (door && (typeof door.id !== 'string' || !door.id)) return 'form';
  if (door && door.pose !== 'closed' && door.pose !== 'open') return 'pose';
  if (door && (door.pose === 'closed') !== !!a) return 'pose'; // the shut leaf says how it moves, the open one does not
  if (!a) return door ? null : 'form';
  if (!three(a.center) || !three(a.slide) || Math.abs(a.slide[1]) > 1e-6) return 'form';
  const w = Math.hypot(a.slide[0], a.slide[2]);
  if (w < SLIDE.min || w > SLIDE.max) return 'form';
  return door || d.category === LEAF ? null : 'category';
}

export function createDoors() {
  let doors = [];                    // { level, id, leaves: [{ o, rest, by }], open: [extras], extras: [...], at, along, w, reader, amount, near }
  let still = [];                    // why a door does not move, one entry per door
  let extras = new Map();            // the extras of a node that belongs to a door that moves -> { door, open } or { bare }
  let moving = false;                // the doors are in our hands: someone walks
  let mode = 'auto';                 // 'auto' | 'open' | 'closed' | 'scene' (leave them as the scene shows them)
  let used = 0;

  // Reads the doors of one floor.
  function add(part) {
    const found = new Map(); const plain = [];
    part.root.updateWorldMatrix(true, true);
    part.root.traverse((o) => {
      const d = o.userData;
      if (!leafOf(d)) { if (d.category === LEAF) plain.push(o); return; }
      const a = d.autoEntrance;
      const key = typeof d.door?.id === 'string' ? `#${d.door.id}` : three(a?.center) ? `@${a.center.map((v) => Math.round(v * 1000))}` : `?${found.size}`; // without an ID: those of one opening
      if (!found.has(key)) found.set(key, []); found.get(key).push(o);
    });
    for (const nodes of found.values()) {
      const shut = nodes.filter((o) => o.userData.autoEntrance); const first = shut[0]?.userData.autoEntrance;
      let why = nodes.map((o) => check(o.userData)).find(Boolean) || null;
      if (!why && nodes.some((o) => !(o.isMesh || o.isLineSegments) || o.isSkinnedMesh || o.isInstancedMesh)) why = 'form';
      if (!why && nodes.some((o) => { for (let p = o.parent; p; p = p.parent) if (leafOf(p.userData)) return true; return false; })) why = 'form'; // it would move twice
      if (!why && !shut.some((o) => o.isMesh)) why = 'pose';
      if (!why && shut.some((o) => o.userData.autoEntrance.center.some((v, i) => Math.abs(v - first.center[i]) > 0.01))) why = 'pose';
      const by = why ? [] : shut.map((o) => local(o, o.userData.autoEntrance.slide));
      if (!why && by.includes(null)) why = 'turn';
      if (!why && used + shut.length > MOST) why = 'many';
      if (why) { still.push(why); continue; }
      used += shut.length;
      const long = shut.map((o) => o.userData.autoEntrance.slide).sort((a, b) => Math.hypot(b[0], b[2]) - Math.hypot(a[0], a[2]))[0]; const w = Math.hypot(long[0], long[2]);
      const door = { level: part.label, id: nodes[0].userData.door?.id ?? null, leaves: shut.map((o, i) => ({ o, rest: o.position.clone(), by: by[i] })),
        open: nodes.filter((o) => !shut.includes(o)).map((o) => o.userData), shut: shut.map((o) => o.userData), at: first.center.slice(), along: [long[0] / w, long[2] / w], w, reader: shut.some((o) => o.userData.autoEntrance.reader === true), amount: 0, near: false };
      doors.push(door);
      for (const o of nodes) extras.set(o.userData, { door, open: !shut.includes(o) });
    }
    // Lines that do not say whose they are would stay behind in the air. They are taken away while the
    // doors are in our hands, when nothing but moving leaves is shown together with them.
    const alike = (d) => JSON.stringify([d.group, d.scenes]); const goes = new Set(doors.filter((k) => k.level === part.label).flatMap((k) => k.shut.map(alike)));
    const stays = new Set(plain.filter((o) => o.isMesh).map((o) => alike(o.userData)));
    for (const o of plain) if (o.isLineSegments && goes.has(alike(o.userData)) && !stays.has(alike(o.userData))) extras.set(o.userData, { bare: true });
  }

  const put = (k) => { for (const { o, rest, by } of k.leaves) o.position.copy(rest).addScaledVector(by, k.amount); };
  function reset(k) { const was = k.amount !== 0; k.amount = 0; k.near = false; for (const { o, rest } of k.leaves) o.position.copy(rest); return was; }
  const lit = (o) => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };

  function near(k, eye) {
    const up = eye.y - k.at[1]; if (up <= EYE.min || up >= EYE.max) return false;
    const x = eye.x - k.at[0]; const z = eye.z - k.at[2]; const [dx, dz] = k.along; const far = k.near ? LEFT : NEAR;
    return Math.abs(x * dz - z * dx) <= far.across && Math.abs(x * dx + z * dz) <= k.w / 2 + far.along;
  }

  return {
    add,
    // The model is about to be freed, or other files are opened.
    clear() { doors = []; still = []; extras = new Map(); moving = false; used = 0; },
    get count() { return doors.length; },
    get readers() { return doors.filter((k) => k.reader).length; },
    get mode() { return mode; },
    set mode(m) { mode = m; },
    // -> [[why, how many]]
    get still() { const n = new Map(); for (const w of still) n.set(WHY[w], (n.get(WHY[w]) || 0) + 1); return [...n]; },
    // Someone walks, or stopped. Taken out of our hands, every leaf is back where the glb has it. -> it changed
    control(on) {
      if (!this.due(on)) return false;
      moving = !moving; for (const k of doors) reset(k);
      return true;
    },
    due: (on) => (on && mode !== 'scene' && doors.length > 0) !== moving,
    // Is this node drawn (x: its extras, at: the view)? undefined: not ours to say. While someone walks, a door
    // that is in the view, in either pose, is its shut leaves, moved. So it is never drawn twice.
    // there: is a pose of it in the view; the scenes say so, or a design option that was chosen by hand.
    seen(x, at, there = seenIn) {
      const e = moving && extras.get(x); if (!e) return undefined;
      if (e.bare) return false;
      if (!e.door.open.length) return undefined;
      return !e.open && [...e.door.shut, ...e.door.open].some((d) => there(d, at));
    },
    has: (x) => extras.has(x),
    // One frame. -> something moved
    step(dt, eye) {
      if (!moving) return false;
      let moved = false;
      for (const k of doors) {
        if (!k.leaves.some(({ o }) => lit(o))) { if (reset(k)) moved = true; continue; } // switched off
        k.near = near(k, eye);
        const open = mode === 'open' || (mode === 'auto' && k.near);
        const to = Math.max(0, Math.min(1, k.amount + (open ? dt / TIME.open : -dt / TIME.shut)));
        if (to === k.amount) continue;
        k.amount = to; put(k); moved = true;
      }
      return moved;
    },
    // for tests: how far each leaf is from where the glb has it (m, world)
    state: () => doors.map((k) => ({ level: k.level, id: k.id, amount: k.amount, near: k.near, reader: k.reader, leaves: k.leaves.map(({ o, rest }) => {
      const m = new THREE.Matrix3(); if (o.parent) m.setFromMatrix4(o.parent.matrixWorld);
      return { lines: !!o.isLineSegments, visible: lit(o), by: o.position.clone().sub(rest).applyMatrix3(m).toArray() };
    }) })),
  };
}
