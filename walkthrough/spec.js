// ArchView360 — 3DGS walkthrough: project.json "walkthrough" section parser.
//
// Pure functions only (no DOM, no three.js, no Spark), so the same module is
// used by the runtime (walkthrough/walkthrough.js) and can be unit-tested in
// isolation. The format itself is documented in docs/walkthrough-3dgs.md.
//
// World frame used by the runtime: three.js convention, Y up, metres,
// floor at y = 0. Everything the spec gives in other units / axes is
// converted here, once, so the runtime never has to think about mm.

export const WALKTHROUGH_SPEC_VERSION = 1;

// Splat formats Spark 2.x can load from a single file. ".sog" is the bundled
// (zip) PlayCanvas SOG; the unbundled meta.json + webp variant is not accepted
// because it would need several ZIP entries per splat.
export const SPLAT_FILE_RE = /\.(sog|spz|ply|splat|ksplat|rad)$/i;

const UNIT_TO_METRES = { mm: 0.001, cm: 0.01, m: 1 };
const SPLAT_FRAMES = ['opencv', 'y-up', 'z-up'];
const WORLD_AXES = ['y-up', 'sketchup-z-up'];

export function isSplatFileName(name) {
  return typeof name === 'string' && SPLAT_FILE_RE.test(name);
}

function _num(v, fallback) {
  return (typeof v === 'number' && Number.isFinite(v)) ? v : fallback;
}

function _vec3(v, fallback) {
  if (Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n))) {
    return [v[0], v[1], v[2]];
  }
  return fallback ? fallback.slice() : null;
}

function _unit(u, fallback, warnings, where) {
  if (u === undefined || u === null) return fallback;
  if (Object.prototype.hasOwnProperty.call(UNIT_TO_METRES, u)) return u;
  warnings.push(`${where}: 単位 "${u}" は未対応のため "${fallback}" として扱います`);
  return fallback;
}

// SketchUp is Z-up (x east, y north, z up). three.js is Y-up with -Z forward.
// (x, y, z)_sketchup -> (x, z, -y)_three keeps handedness and plan direction.
export function toWorldPosition(vec, axes, unitScale) {
  const [x, y, z] = vec;
  if (axes === 'sketchup-z-up') return [x * unitScale, z * unitScale, -y * unitScale];
  return [x * unitScale, y * unitScale, z * unitScale];
}

// Resolves a spec file path to an actual ZIP entry. Exact path first, then
// "anywhere in the archive with this basename" — the same lenient lookup the
// panorama importer uses (it keys images by basename).
export function resolveZipEntry(file, entryNames) {
  if (typeof file !== 'string' || !file) return null;
  const norm = file.replace(/\\/g, '/').replace(/^\.?\//, '');
  const exact = entryNames.find(n => n === norm);
  if (exact) return exact;
  const lower = norm.toLowerCase();
  const ci = entryNames.find(n => n.toLowerCase() === lower);
  if (ci) return ci;
  const base = lower.split('/').pop();
  return entryNames.find(n => n.toLowerCase().split('/').pop() === base) || null;
}

function _idFromName(name, used) {
  const base = (name.split('/').pop() || 'splat').replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]+/g, '-') || 'splat';
  let id = base; let i = 2;
  while (used.has(id)) id = `${base}-${i++}`;
  used.add(id);
  return id;
}

/**
 * Builds the normalized walkthrough spec for a loaded project ZIP.
 *
 * @param {object|null} importData  parsed project.json (or null when the ZIP has none)
 * @param {string[]} entryNames     every non-directory entry name in the ZIP
 * @returns {{spec: object|null, warnings: string[], errors: string[]}}
 *   spec is null when the ZIP has nothing to walk through.
 */
export function buildWalkthroughSpec(importData, entryNames) {
  const warnings = [];
  const errors = [];
  const names = Array.isArray(entryNames) ? entryNames : [];
  const splatEntries = names.filter(isSplatFileName);
  const raw = importData && typeof importData === 'object' ? importData.walkthrough : undefined;

  if (raw === undefined || raw === null) {
    // No section: auto mode — every splat file in the ZIP becomes one room,
    // with all defaults. Lets a quick test ZIP be just "project.json + .sog"
    // (or even only the .sog).
    if (!splatEntries.length) return { spec: null, warnings, errors };
    const used = new Set();
    const rooms = splatEntries.slice().sort().map(entry => ({
      id: _idFromName(entry, used),
      name: entry.split('/').pop(),
      entry,
      fileName: entry.split('/').pop(),
      splatFrame: 'opencv',
      scaleToMetres: 1,
      position: [0, 0, 0],
      rotationDeg: [0, 0, 0],
      start: null,
      floorplanId: null,
    }));
    return {
      spec: {
        version: WALKTHROUGH_SPEC_VERSION,
        auto: true,
        eyeHeight: 1.5,
        moveSpeed: 1.4,
        snapTurnDeg: 30,
        xrFramebufferScale: 0.5,
        start: null,
        rooms,
        initialRoomId: rooms[0].id,
        autoStart: true,
      },
      warnings,
      errors,
    };
  }

  if (typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('walkthrough はオブジェクトで指定してください');
    return { spec: null, warnings, errors };
  }

  const version = _num(raw.version, WALKTHROUGH_SPEC_VERSION);
  if (version > WALKTHROUGH_SPEC_VERSION) {
    warnings.push(`walkthrough.version ${version} はこの版より新しい形式です。読める項目だけ使います`);
  }

  const units = _unit(raw.units, 'mm', warnings, 'walkthrough.units');
  const unitScale = UNIT_TO_METRES[units];
  let axes = raw.axes || 'y-up';
  if (!WORLD_AXES.includes(axes)) {
    warnings.push(`walkthrough.axes "${axes}" は未対応のため "y-up" として扱います`);
    axes = 'y-up';
  }

  // Default eye height is 1.5 m whatever `units` says (a bare 1500 would be
  // 1500 m when units is "m").
  const eyeHeightM = (typeof raw.eyeHeight === 'number' && Number.isFinite(raw.eyeHeight) && raw.eyeHeight > 0)
    ? raw.eyeHeight * unitScale : 1.5;

  const moveSpeed = Math.max(0.1, Math.min(10, _num(raw.moveSpeed, 1.4)));
  const snapTurnDeg = Math.max(5, Math.min(90, _num(raw.snapTurnDeg, 30)));
  // WebXR render resolution relative to the headset's native size. Spark's
  // own XR helper defaults to 0.5 for performance on standalone headsets.
  const xrFramebufferScale = Math.max(0.25, Math.min(1, _num(raw.xrFramebufferScale, 0.5)));

  const parseStart = (s, where) => {
    if (!s || typeof s !== 'object') return null;
    const pos = _vec3(s.position, null);
    if (!pos) { warnings.push(`${where}.position は [x, y, z] の数値3つで指定してください`); return null; }
    return { position: toWorldPosition(pos, axes, unitScale), yawDeg: _num(s.yawDeg, 0) };
  };

  const rawSplats = Array.isArray(raw.splats) ? raw.splats : [];
  if (!Array.isArray(raw.splats)) errors.push('walkthrough.splats が配列ではありません');

  const used = new Set();
  const rooms = [];
  rawSplats.forEach((s, i) => {
    const where = `walkthrough.splats[${i}]`;
    if (!s || typeof s !== 'object') { errors.push(`${where} がオブジェクトではありません`); return; }
    if (!isSplatFileName(s.file)) {
      errors.push(`${where}.file "${s.file}" は対応形式 (.sog / .spz / .ply / .splat / .ksplat / .rad) ではありません`);
      return;
    }
    const entry = resolveZipEntry(s.file, names);
    if (!entry) { errors.push(`${where}.file "${s.file}" がZIP内に見つかりません`); return; }
    let splatFrame = s.splatFrame || 'opencv';
    if (!SPLAT_FRAMES.includes(splatFrame)) {
      warnings.push(`${where}.splatFrame "${splatFrame}" は未対応のため "opencv" として扱います`);
      splatFrame = 'opencv';
    }
    const splatUnit = _unit(s.splatUnit, 'm', warnings, `${where}.splatUnit`);
    const scale = _num(s.scale, 1);
    let id = typeof s.id === 'string' && s.id ? s.id : _idFromName(entry, used);
    if (used.has(id) && typeof s.id === 'string') {
      warnings.push(`${where}.id "${id}" が重複しています`);
      id = _idFromName(id, used);
    } else {
      used.add(id);
    }
    rooms.push({
      id,
      name: typeof s.name === 'string' && s.name ? s.name : entry.split('/').pop(),
      entry,
      fileName: entry.split('/').pop(),
      splatFrame,
      scaleToMetres: UNIT_TO_METRES[splatUnit] * scale,
      position: toWorldPosition(_vec3(s.position, [0, 0, 0]), axes, unitScale),
      rotationDeg: _vec3(s.rotationDeg, [0, 0, 0]),
      start: parseStart(s.start, `${where}.start`),
      floorplanId: typeof s.floorplanId === 'string' ? s.floorplanId : null,
    });
  });

  if (!rooms.length) {
    if (!errors.length) errors.push('walkthrough.splats に読み込める3DGSファイルがありません');
    return { spec: null, warnings, errors };
  }

  const start = parseStart(raw.start, 'walkthrough.start');
  const wantedRoom = (raw.start && typeof raw.start.splatId === 'string') ? raw.start.splatId : null;
  const initialRoom = rooms.find(r => r.id === wantedRoom) || rooms[0];
  if (wantedRoom && initialRoom.id !== wantedRoom) {
    warnings.push(`walkthrough.start.splatId "${wantedRoom}" が見つからないため最初の部屋から始めます`);
  }

  const hasScenes = !!(importData && Array.isArray(importData.scenes) && importData.scenes.length);
  return {
    spec: {
      version,
      auto: false,
      eyeHeight: eyeHeightM,
      moveSpeed,
      snapTurnDeg,
      xrFramebufferScale,
      start,
      rooms,
      initialRoomId: initialRoom.id,
      // With panoramas in the same project, open in panorama mode and offer
      // the walkthrough button; a splat-only project goes straight in.
      autoStart: typeof raw.autoStart === 'boolean' ? raw.autoStart : !hasScenes,
    },
    warnings,
    errors,
  };
}
