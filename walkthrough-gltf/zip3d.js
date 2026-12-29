// ArchView360 — 3D model ZIPs (spec: docs/3d-model-zip.html, format "archview360-3d/1")
//
// One file for both pages: the panorama page loads it as a classic script
// (<script src="walkthrough-gltf/zip3d.js">), the 3D viewer imports it as a
// module (import './zip3d.js'). Either way it sets globalThis.AV360Zip3D.
//
// Reading: only the ZIP's directory at its end is loaded. A stored (not
// compressed) glb becomes a slice of the ZIP file itself, so no copy is made
// and nothing is read until the floor is shown; a compressed one is inflated
// when asked for (DecompressionStream). Nothing is fetched: names in the ZIP
// and in archview360.json are only looked up inside the ZIP.
//
// Writing: makeZip() puts glbs, stored, with an archview360.json, into a Blob
// made of the files themselves (no copy of their bytes).
(function () {
  'use strict';
  const FORMAT = 'archview360-3d/1';
  const MANIFEST = 'archview360.json';
  const MODES = ['auto', 'shape', 'baked'];
  const MAX_GLB = 300 * 1024 * 1024;
  const MAX_JSON = 50 * 1024 * 1024;
  const MAX_SETS = 100;
  const MAX_FILES = 64;
  const MAX_SET_INFLATED = 2 * 1024 * 1024 * 1024; // all compressed glbs of one set, once inflated

  class ZipError extends Error {}
  class JsonError extends ZipError {} // the JSON itself is not valid (as opposed to too big, or unreadable here)

  function decodeName(bytes, utf8Flag) {
    if (utf8Flag) return new TextDecoder('utf-8').decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* not UTF-8 */ }
    try { return new TextDecoder('shift_jis').decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); } // older Windows ZIPs
  }

  // The central directory: [{ name, flags, method, csize, usize, off, dir }]
  async function readDirectory(file) {
    if (!file || typeof file.slice !== 'function' || file.size < 22) throw new ZipError('ZIPではないか、壊れています');
    const tailLen = Math.min(file.size, 22 + 65535);
    const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) { if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new ZipError('ZIPの目次が見つかりません（ZIPではないか、壊れています）');
    const disk = tail.getUint16(eocd + 4, true), count = tail.getUint16(eocd + 10, true);
    const cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
    if (disk !== 0) throw new ZipError('分割されたZIPは開けません');
    if (count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) throw new ZipError('4 GBを超える形のZIP（ZIP64）は開けません');
    if (cdOff + cdSize > file.size) throw new ZipError('ZIPの目次が壊れています');
    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const out = [];
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== 0x02014b50) throw new ZipError('ZIPの目次が壊れています');
      const flags = cd.getUint16(p + 8, true);
      const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
      if (p + 46 + nl > cd.byteLength) throw new ZipError('ZIPの目次が壊れています');
      const name = decodeName(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl), (flags & 0x0800) !== 0).replace(/\\/g, '/');
      out.push({
        name, flags, method: cd.getUint16(p + 10, true),
        csize: cd.getUint32(p + 20, true), usize: cd.getUint32(p + 24, true), off: cd.getUint32(p + 42, true),
        dir: name.endsWith('/'),
      });
      p += 46 + nl + xl + cl;
    }
    return out;
  }

  function capStream(cap) {
    let n = 0;
    return new TransformStream({ transform(chunk, ctl) { n += chunk.byteLength; if (n > cap) ctl.error(new ZipError('展開すると大きすぎます')); else ctl.enqueue(chunk); } });
  }
  function canInflate() {
    try { return typeof Response !== 'undefined' && typeof TransformStream !== 'undefined' && !!new DecompressionStream('deflate-raw'); } catch { return false; }
  }
  // One entry as a Blob: a slice when stored, inflated when compressed.
  async function entryBlob(file, e, cap = MAX_GLB) {
    if (e.flags & 1) throw new ZipError('パスワード付き（暗号化された）ZIPは開けません');
    if (e.usize > cap || (e.method === 0 && e.csize > cap)) throw new ZipError(`大きすぎます（${Math.round(Math.max(e.usize, e.csize) / 1048576)} MB）`);
    const h = new DataView(await file.slice(e.off, e.off + 30).arrayBuffer());
    if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw new ZipError('ZIPの中身が壊れています');
    const start = e.off + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    if (start + e.csize > file.size) throw new ZipError('ZIPの中身が壊れています');
    const raw = file.slice(start, start + e.csize);
    if (e.method === 0) return raw;
    if (e.method === 8) {
      if (!canInflate()) throw new ZipError('このブラウザでは、圧縮して入れたファイルを読めません（無圧縮で入れたZIPなら開けます）');
      return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).pipeThrough(capStream(cap))).blob();
    }
    throw new ZipError(`この圧縮の方式（${e.method}）は読めません`);
  }

  const base = (path) => path.split('/').pop();
  const stem = (name) => name.replace(/\.zip$/i, '').replace(/\.[^.]+$/, '') || name;
  const clean = (s, n = 100) => String(s).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
  const isGlb = (path) => /\.glb$/i.test(path);
  const safePath = (path) => path && !path.startsWith('/') && !path.split('/').some((s) => s === '..') && !/^[A-Za-z]:/.test(path);

  // One top folder that holds everything ("compress this folder") is left out.
  function topFolder(entries) {
    const files = entries.filter((e) => !e.dir && !/(^|\/)(__MACOSX|\.DS_Store$)/.test(e.name));
    if (!files.length) return '';
    const first = files[0].name.split('/');
    if (first.length < 2) return '';
    const top = first[0] + '/';
    return files.every((e) => e.name.startsWith(top)) ? top : '';
  }

  // What a ZIP holds, without reading the glbs.
  //   kind: 'project' (panorama project: project.json with scenes) — the panorama page opens it as before
  //         'models'  (3D model sets)
  //         'none'    (neither)
  //   sets: [{ name, mode, entries: [{ entry, path, name }] }]  (kind 'models')
  //   missing: paths named in archview360.json / project.json that are not in the ZIP
  async function inspect(zipFile, { zipName } = {}) {
    const dir = await readDirectory(zipFile);
    const all = dir.filter((e) => !e.dir && !/(^|\/)__MACOSX\//.test(e.name));
    const top = topFolder(all);
    const rel = (e) => (top && e.name.startsWith(top) ? e.name.slice(top.length) : e.name);
    const byPath = new Map(all.map((e) => [rel(e), e]));
    const title = clean(stem(zipName || zipFile.name || '3Dモデル')) || '3Dモデル';
    const result = { kind: 'none', name: title, sets: [], missing: [], dir, notes: [] };
    const readJson = async (e) => { const text = await (await entryBlob(zipFile, e, MAX_JSON)).text(); try { return JSON.parse(text); } catch { throw new JsonError('形が正しくありません'); } };

    // project.json: a panorama project (with scenes) is opened by the panorama page as before;
    // its 3D model sets (models/<id>/) are listed too, so the 3D viewer can walk them.
    const projEntry = all.find((e) => /(^|\/)project\.json$/i.test(e.name));
    if (projEntry) {
      let proj;
      try { proj = await readJson(projEntry); } catch (err) { throw new (err instanceof JsonError ? JsonError : ZipError)(`project.jsonを読めませんでした（${err instanceof ZipError ? err.message : '読めません'}）`); }
      result.project = proj;
      if (Array.isArray(proj && proj.models)) {
        for (const md of proj.models.slice(0, MAX_SETS)) {
          if (!md || typeof md !== 'object' || !Array.isArray(md.files) || typeof md.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(md.id)) continue;
          const entries = [];
          for (const f of md.files.slice(0, MAX_FILES)) {
            if (!f || typeof f.fileName !== 'string' || !isGlb(f.fileName) || /[\\/]/.test(f.fileName)) continue;
            const e = all.find((x) => base(x.name) === f.fileName && x.name.split('/').slice(-2, -1)[0] === md.id && x.name.split('/').slice(-3, -2)[0] === 'models');
            if (e) entries.push({ entry: e, path: rel(e), name: f.fileName }); else result.missing.push(f.fileName);
          }
          if (entries.length) result.sets.push({ name: clean(md.name || '') || `3Dモデル ${result.sets.length + 1}`, mode: MODES.includes(md.mode) ? md.mode : 'auto', entries });
        }
      }
      if (Array.isArray(proj && proj.scenes) && proj.scenes.length > 0) { result.kind = 'project'; return result; }
      if (result.sets.length) { result.kind = 'models'; return result; }
      result.missing = [];
    }

    // archview360.json
    const manEntry = byPath.get(MANIFEST) || all.find((e) => base(e.name) === MANIFEST && !rel(e).includes('/'));
    if (manEntry) {
      let man = null;
      try { man = await readJson(manEntry); } catch { result.notes.push(`${MANIFEST} を読めなかったので、フォルダの決まりで開きます`); }
      if (man && man.format === FORMAT && Array.isArray(man.sets)) {
        if (typeof man.name === 'string' && clean(man.name)) result.name = clean(man.name);
        for (const sd of man.sets.slice(0, MAX_SETS)) {
          if (!sd || typeof sd !== 'object' || !Array.isArray(sd.files)) continue;
          const entries = [];
          for (const f of sd.files.slice(0, MAX_FILES)) {
            const path = f && typeof f.path === 'string' ? f.path.replace(/\\/g, '/').replace(/^\.\//, '') : '';
            if (!safePath(path) || !isGlb(path)) continue;
            const e = byPath.get(path) || (top && path.startsWith(top) ? byPath.get(path.slice(top.length)) : null);
            if (!e) { result.missing.push(path); continue; }
            const label = f && typeof f.label === 'string' ? clean(f.label, 40).replace(/[\\/:*?"<>|]/g, '') : '';
            entries.push({ entry: e, path, name: base(path), label: label || null });
          }
          if (entries.length) result.sets.push({ name: clean(sd.name || '') || `3Dモデル ${result.sets.length + 1}`, mode: MODES.includes(sd.mode) ? sd.mode : 'auto', entries });
        }
        if (result.sets.length) { result.kind = 'models'; return result; }
      } else if (man) {
        result.notes.push(`${MANIFEST} の形（format）が違うので、フォルダの決まりで開きます`);
      }
    }

    // Older project ZIPs may name their JSON otherwise (the panorama page takes any .json): one whose scenes
    // name their image files is a project. Checked after archview360.json, so another JSON in a 3D ZIP (a
    // converter's work file, a glTF .json) does not turn it into a project.
    if (!projEntry) {
      for (const e of all.filter((x) => /\.json$/i.test(x.name) && base(x.name) !== MANIFEST).slice(0, 5)) {
        let data = null;
        try { data = await readJson(e); } catch { data = null; }
        if (data && Array.isArray(data.scenes) && data.scenes.some((x) => x && typeof x.fileName === 'string')) { result.kind = 'project'; result.project = data; return result; }
      }
    }

    // GLBs by folder
    const groups = new Map();
    for (const e of all) {
      const path = rel(e);
      if (!isGlb(path)) continue;
      const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder).push({ entry: e, path, name: base(path) });
    }
    const folders = [...groups.keys()].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b, 'ja')));
    for (const folder of folders.slice(0, MAX_SETS)) {
      const entries = groups.get(folder).sort((a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true })).slice(0, MAX_FILES);
      result.sets.push({ name: folder ? clean(folder.split('/').pop()) : (top ? clean(top.slice(0, -1)) || title : title), mode: 'auto', entries });
    }
    if (result.sets.length) result.kind = 'models';
    return result;
  }

  // The glb Files of one set. With a label (archview360.json) and no floor
  // in the name, the file is named after the label, which the 3D viewer
  // shows as the floor (the glb's own floor, when it has one, still comes first).
  const FLOOR_RE = /(?:^|[^A-Za-z0-9])B?\d{1,3}F(?![A-Za-z0-9])/i;
  async function setFiles(zipFile, set) {
    const files = [];
    const failed = [];
    const used = new Set();
    let inflated = 0;
    for (const it of set.entries) {
      if (it.entry.method !== 0) {
        inflated += it.entry.usize;
        if (inflated > MAX_SET_INFLATED) { failed.push(`${it.name}（圧縮して入れたファイルの合計が大きすぎます）`); continue; }
      }
      try {
        const blob = await entryBlob(zipFile, it.entry, MAX_GLB);
        let name = it.name;
        if (it.label && !FLOOR_RE.test(name.replace(/\.glb$/i, ''))) name = /^B?\d{1,3}F$/i.test(it.label) ? `${it.name.replace(/\.glb$/i, '')}_${it.label}.glb` : `${it.label}.glb`;
        while (used.has(name)) name = name.replace(/\.glb$/i, '_.glb');
        used.add(name);
        files.push(new File([blob], name, { type: 'model/gltf-binary' }));
      } catch (err) {
        failed.push(`${it.name}（${err instanceof ZipError ? err.message : '読めません'}）`);
      }
    }
    return { files, failed };
  }

  // ---------------------------------------------------------------- writing
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  async function crc32(blob) {
    let c = 0xffffffff;
    const step = 8 * 1024 * 1024;
    for (let o = 0; o < blob.size; o += step) {
      const b = new Uint8Array(await blob.slice(o, o + step).arrayBuffer());
      for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }
  function dosTime(d) {
    const t = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
    const day = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
    return [t, day];
  }
  // items: [{ path, blob }] -> Blob (stored, UTF-8 names). Each file stays a reference.
  async function storeZip(items, onProgress) {
    const enc = new TextEncoder();
    const [tm, dt] = dosTime(new Date());
    const parts = []; const central = [];
    let off = 0; let done = 0;
    for (const it of items) {
      if (it.blob.size >= 0xffffffff || off >= 0xffffffff) throw new ZipError('4 GBを超えるZIPは作れません');
      const name = enc.encode(it.path);
      const crc = await crc32(it.blob);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, tm, true); lh.setUint16(12, dt, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, it.blob.size, true); lh.setUint32(22, it.blob.size, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(lh.buffer, name, it.blob);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, tm, true); ch.setUint16(14, dt, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, it.blob.size, true); ch.setUint32(24, it.blob.size, true); ch.setUint16(28, name.length, true);
      ch.setUint32(42, off, true);
      central.push(ch.buffer, name);
      off += 30 + name.length + it.blob.size;
      done++; if (onProgress) onProgress(done, items.length);
    }
    const cdSize = central.reduce((n, b) => n + b.byteLength, 0);
    if (off + cdSize >= 0xffffffff) throw new ZipError('4 GBを超えるZIPは作れません');
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, items.length, true); end.setUint16(10, items.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
  }
  // sets: [{ name, mode, files: [{ file, label? }] }] -> Blob of a 3D model ZIP
  async function makeZip({ name, sets }, onProgress) {
    const items = []; const manifest = { format: FORMAT, name: clean(name || '3Dモデル'), sets: [] };
    const folderOf = (s, i) => {
      if (sets.length < 2) return '';
      const f = clean(s.name || '', 60).replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+$/, '');
      return `${f || `set${i + 1}`}/`;
    };
    const usedFolders = new Set();
    sets.forEach((s, i) => {
      let folder = folderOf(s, i);
      while (folder && usedFolders.has(folder)) folder = folder.replace(/\/$/, '_/');
      usedFolders.add(folder);
      const files = [];
      const usedNames = new Set();
      for (const f of s.files) {
        let fn = base(f.file.name).replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+$/, '_.glb');
        while (usedNames.has(fn)) fn = fn.replace(/\.glb$/i, '_.glb');
        usedNames.add(fn);
        items.push({ path: folder + fn, blob: f.file });
        files.push(f.label ? { path: folder + fn, label: clean(f.label, 40) } : { path: folder + fn });
      }
      manifest.sets.push({ name: clean(s.name || `3Dモデル ${i + 1}`), mode: MODES.includes(s.mode) ? s.mode : 'auto', files });
    });
    items.unshift({ path: MANIFEST, blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }) });
    return storeZip(items, onProgress);
  }

  globalThis.AV360Zip3D = Object.freeze({ FORMAT, MANIFEST, ZipError, JsonError, readDirectory, entryBlob, inspect, setFiles, makeZip, storeZip, crc32, canInflate });
})();
