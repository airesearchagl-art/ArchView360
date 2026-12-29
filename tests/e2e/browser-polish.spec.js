// Follow-ups for the browser (2026-12-30): the weight of meshopt-compressed floors,
// change values the panel did not know, names that look like HTML, a picture that
// points elsewhere in a SketchUp glb, the 開き方 select after a reload, and the
// project side: the 「歩いて見る」 notice, undo/redo after a new project or an
// import of a set of the same id, and duplicate glb names in project.json.
// Fixtures are fictional (shape_*F*.glb, made by tests/fixtures/make-meshopt-glb.mjs).
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const JSZip = require('jszip');
const { gotoApp, expectNoErrors } = require('./helpers');

const FX = (n) => path.join(__dirname, '..', 'fixtures', n);
const parse = (b) => { const n = b.readUInt32LE(12); const o = 20 + n; return { json: JSON.parse(b.subarray(20, o)), bin: b.subarray(o + 8, o + 8 + b.readUInt32LE(o)) }; };
function build(json, bin) {
  let j = Buffer.from(JSON.stringify(json)); j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
  bin = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const h = Buffer.alloc(20); h.write('glTF'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + bin.length, 8); h.writeUInt32LE(j.length, 12); h.write('JSON', 16);
  const c = Buffer.alloc(8); c.writeUInt32LE(bin.length, 0); c.write('BIN\0', 4);
  return Buffer.concat([h, j, c, bin]);
}
// shape_1F.glb with its extras changed by edit(shc)
function edited(edit) {
  const { json, bin } = parse(fs.readFileSync(FX('shape_1F.glb')));
  edit(json.scenes[json.scene || 0].extras.shc);
  return { name: 'shape_1F.glb', mimeType: 'model/gltf-binary', buffer: build(json, bin) };
}

async function open3d(page, files) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/walkthrough-gltf.html');
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  const asBuffer = (f) => (typeof f === 'string' ? { name: f, mimeType: 'model/gltf-binary', buffer: fs.readFileSync(FX(f)) } : f);
  await page.setInputFiles('#gw-input', files.some((f) => typeof f !== 'string') ? files.map(asBuffer) : files.map(FX));
  await page.waitForFunction(() => (window.__gw.loaded && !window.__gw.loading) || window.__gw.error, null, { timeout: 20000 });
  return errors;
}

test('meshopt-compressed floors open in the shape review like the plain ones; their weight is told unpacked', async ({ page }) => {
  const errors = await open3d(page, ['shape_1F_meshopt.glb', 'shape_2F_meshopt.glb']);
  const s = await page.evaluate(() => ({ err: window.__gw.error, kind: window.__gw.kind, ext: window.__gw.usedExtensions, st: window.__gw.review.state() }));
  expect(s.err).toBeNull();
  expect(s.kind).toBe('shape');
  expect(s.ext).toContain('EXT_meshopt_compression');
  expect(s.st.members).toContain('C-111');
  await expect(page.locator('#sr')).toContainText('（展開後）');
  expect(await page.evaluate(() => window.__gw.review.find('C-111'))).toBe(true);
  expect(errors).toEqual([]);
});

test('floors that are small files but large once read: 全階を表示 asks first', async ({ page }) => {
  const errors = await open3d(page, ['heavy_1F_meshopt.glb', 'heavy_2F_meshopt.glb']);
  expect(await page.evaluate(() => window.__gw.review.heavy(['1F', '2F']))).toBe(true); // 2 MB of files, 120 MB read
  await page.locator('#sr').getByRole('button', { name: '全階を表示' }).click();
  await expect(page.locator('#sr .sr-warn', { hasText: '大きいので' })).toBeVisible();
  expect(await page.evaluate(() => window.__gw.review.state().levels)).toEqual(['1F']);
  expect(errors).toEqual([]);
});

test('a floor with an odd primitive (no POSITION) still opens beside a good one', async ({ page }) => {
  const { json, bin } = parse(fs.readFileSync(FX('shape_2F.glb')));
  json.meshes.push({ name: 'odd', primitives: [{ attributes: { NORMAL: 0 } }] }); // no POSITION: nothing to draw
  const odd = { name: 'shape_2F.glb', mimeType: 'model/gltf-binary', buffer: build(json, bin) };
  const errors = await open3d(page, ['shape_1F.glb', odd]);
  expect(await page.evaluate(() => [window.__gw.error, window.__gw.floors.map((f) => f.label)])).toEqual([null, ['1F', '2F']]);
  await page.locator('#gw-floors button', { hasText: '2F' }).click();
  await page.waitForFunction(() => window.__gw.loaded && window.__gw.currentFloor === '2F');
  expect(await page.evaluate(() => window.__gw.error)).toBeNull();
  expect(errors).toEqual([]);
});

test('a floor whose generator is not text still opens beside a good one', async ({ page }) => {
  const { json, bin } = parse(fs.readFileSync(FX('shape_2F.glb')));
  json.asset.generator = { toString: 1 }; // not as glTF says (a string): made by hand
  const errors = await open3d(page, ['shape_1F.glb', { name: 'shape_2F.glb', mimeType: 'model/gltf-binary', buffer: build(json, bin) }]);
  expect(await page.evaluate(() => [window.__gw.error, window.__gw.floors.map((f) => f.label)])).toEqual([null, ['1F', '2F']]);
  await page.locator('#gw-floors button', { hasText: '2F' }).click(); // the marked floor itself opens, as before
  await page.waitForFunction(() => (window.__gw.loaded && window.__gw.currentFloor === '2F') || window.__gw.error);
  expect(await page.evaluate(() => [window.__gw.error, window.__gw.kind])).toEqual([null, 'shape']);
  expect(errors).toEqual([]);
});

test('the plain floors are not asked about (as before)', async ({ page }) => {
  await open3d(page, ['shape_1F.glb', 'shape_2F.glb']);
  expect(await page.evaluate(() => window.__gw.review.heavy(['1F', '2F']))).toBe(false);
  await expect(page.locator('#sr')).not.toContainText('（展開後）');
});

test('a change the panel does not know, or a change that is not a list, does not stop the panel', async ({ page }) => {
  const file = edited((shc) => {
    shc.previous_version = 'v0';
    shc.members.find((m) => m.id === 'C-111').change = ['将来の種類'];
    shc.members.find((m) => m.id !== 'C-111').change = '寸法';
  });
  const errors = await open3d(page, [file]);
  await expect(page.locator('#sr')).toContainText('将来の種類 1');
  await page.locator('#sr label', { hasText: '色分けする' }).locator('input').check();
  expect(await page.evaluate(() => window.__gw.review.find('C-111'))).toBe(true);
  await expect(page.locator('#sr dl').first()).toContainText('将来の種類');
  expect(errors).toEqual([]);
});

test('names that look like HTML are shown as text', async ({ page }) => {
  const evil = '<img src=x onerror="window.__xss=1">';
  const file = edited((shc) => { const m = shc.members.find((x) => x.id === 'C-111'); m.name = evil; m.category = evil; m.attrs = { spec: evil }; });
  const errors = await open3d(page, [file]);
  await expect(page.locator('#sr')).toContainText(evil);
  expect(await page.evaluate(() => window.__gw.review.find('C-111'))).toBe(true);
  await expect(page.locator('#sr dl').first()).toContainText(evil);
  expect(await page.evaluate(() => [window.__xss, document.querySelectorAll('#sr img').length])).toEqual([undefined, 0]);
  expect(errors).toEqual([]);
});

// A SketchUp glb (no mark) whose picture points to another site: opened in the shape review, never fetched.
function sketchUpWithOutsidePicture() {
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]); const uv = new Float32Array([0, 0, 1, 0, 0, 1]); const idx = new Uint16Array([0, 1, 2, 0]);
  const bin = Buffer.concat([Buffer.from(pos.buffer), Buffer.from(uv.buffer), Buffer.from(idx.buffer)]);
  const json = {
    asset: { version: '2.0', generator: 'SketchUp glTF exporter' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: '床', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }],
    materials: [{ name: '床材', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }], images: [{ uri: 'https://example.com/picture.png' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 0, 1] },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' },
      { bufferView: 2, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 24 }, { buffer: 0, byteOffset: 60, byteLength: 6 }],
    buffers: [{ byteLength: bin.length }],
  };
  return { name: 'house.glb', mimeType: 'model/gltf-binary', buffer: build(json, bin) };
}
test('a SketchUp glb whose picture points to another site: opened, the picture is not fetched', async ({ page }) => {
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await open3d(page, [sketchUpWithOutsidePicture()]);
  const s = await page.evaluate(() => ({ err: window.__gw.error, kind: window.__gw.kind, blocked: window.__gw.blockedUris }));
  expect(s.err).toBeNull();
  expect(s.kind).toBe('standard');
  expect(s.blocked).toBeGreaterThan(0);
  expect(requests.filter((u) => new URL(u).hostname === 'example.com')).toEqual([]);
});

test('開き方 goes back to 自動 when the page is opened again', async ({ page }) => {
  await page.goto('/walkthrough-gltf.html');
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  expect(await page.getAttribute('#gw-mode', 'autocomplete')).toBe('off');
  await page.selectOption('#gw-mode', 'shape');
  await page.reload();
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  expect(await page.inputValue('#gw-mode')).toBe('auto');
});

// ---------------------------------------------------------------- the panorama page
async function editorWithPanorama(page) {
  const errors = await gotoApp(page);
  await page.goto('/?mode=editor');
  await page.waitForFunction(() => window.THREE !== undefined, { timeout: 15000 });
  await page.setInputFiles('#file-input', FX('fixture-a.png'));
  await expect(page.locator('#viewer-layout')).toBeVisible();
  return errors;
}
const rows = (page) => page.locator('#model-list-el .model-item');
const undoCount = (page) => page.evaluate(() => window.__historyManagerForTests.undoCount);
// A project ZIP: one scene and the sets given ([{ id, name, files: [fixture names] }])
async function projectZip(sets, scene = 'fixture-b.png') {
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify({ appVersion: '2.23.0', projectName: '架空の案件', scenes: [{ id: 'sc-zip', name: '架空のシーン', fileName: scene, flipped: false }], groups: [], floorplans: [], markers: [],
    models: sets.map((s) => ({ id: s.id, name: s.name, mode: 'auto', files: s.files.map((f) => ({ fileName: f })) })) }));
  zip.file(`panoramas/${scene}`, fs.readFileSync(FX(scene)));
  for (const s of sets) for (const f of new Set(s.files)) zip.file(`models/${s.id}/${f}`, fs.readFileSync(FX(f)), { compression: 'STORE' });
  const p = path.join(test.info().outputDir, `project-${Date.now()}.zip`);
  fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, await zip.generateAsync({ type: 'nodebuffer' }));
  return p;
}
async function importZip(page, zipPath) {
  await page.setInputFiles('#zip-import-input', zipPath);
  const discard = page.locator('#dirty-confirm-discard-btn');
  await Promise.race([discard.waitFor({ state: 'visible', timeout: 3000 }).then(() => discard.click()).catch(() => {}), page.waitForTimeout(3000)]);
}

test('opening a project ZIP with 3D models: 「歩いて見る」 is told after the first scene is shown', async ({ page }) => {
  const errors = await gotoApp(page);
  await page.setInputFiles('#zip-import-input', await projectZip([{ id: 'set-a', name: '架空の建物', files: ['shape_1F.glb', 'shape_2F.glb'] }]));
  await expect(page.locator('#viewer-layout')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('この案件の3Dモデルは「🚶 歩いて見る」で開けます', { timeout: 12000 });
  expectNoErrors(errors);
});

test('the notice is not told about a project that was cleared meanwhile', async ({ page }) => {
  await gotoApp(page);
  await page.setInputFiles('#zip-import-input', await projectZip([{ id: 'set-a', name: '架空の建物', files: ['shape_1F.glb'] }]));
  await expect(page.locator('#viewer-layout')).toBeVisible();
  await page.click('#clear-all-btn');
  const discard = page.locator('#dirty-confirm-discard-btn');
  if (await discard.isVisible().catch(() => false)) await discard.click();
  await expect(page.locator('#upload-section')).toBeVisible();
  const seen = [];
  const until = Date.now() + 7000;
  while (Date.now() < until) { seen.push(await page.locator('#toast').textContent()); await page.waitForTimeout(250); }
  expect(seen.some((t) => t.includes('歩いて見る'))).toBe(false);
});

test('a new project starts without the undo steps of the one before', async ({ page }) => {
  const errors = await editorWithPanorama(page);
  await page.setInputFiles('#model-pick-input', [FX('shape_1F.glb')]);
  await expect(rows(page)).toHaveCount(1);
  expect(await undoCount(page)).toBeGreaterThan(0);
  await page.click('#clear-all-btn');
  await page.locator('#dirty-confirm-discard-btn').click();
  await expect(page.locator('#upload-section')).toBeVisible();
  expect(await undoCount(page)).toBe(0);
  await page.setInputFiles('#file-input', FX('fixture-b.png'));
  await expect(page.locator('#viewer-layout')).toBeVisible();
  await expect(page.locator('#undo-btn')).toBeDisabled();
  await expect(rows(page)).toHaveCount(0);
  expectNoErrors(errors);
});

test('undo takes back only the set added by hand, not one an import brought in, and marks the project unsaved', async ({ page }) => {
  await editorWithPanorama(page);
  await page.setInputFiles('#model-pick-input', [FX('tiny-room.glb')]);
  await expect(rows(page)).toHaveCount(1);
  await importZip(page, await projectZip([{ id: 'set-b', name: '読み込んだ組', files: ['shape_1F.glb'] }]));
  await expect(rows(page)).toHaveCount(2);
  await page.click('#undo-btn');
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).locator('.model-name')).toHaveText('読み込んだ組');
  await expect(page.locator('#dirty-indicator')).toBeVisible();
  await page.click('#redo-btn');
  await expect(rows(page)).toHaveCount(2);
});

test('importing a set of the same id: undo steps for the old set are dropped', async ({ page }) => {
  await editorWithPanorama(page);
  const z = await projectZip([{ id: 'set-same', name: '元の組', files: ['shape_1F.glb'] }]);
  await importZip(page, z);
  await expect(rows(page)).toHaveCount(1);
  await page.setInputFiles('#model-pick-input', [FX('tiny-room.glb')]); // something to undo
  await expect(rows(page)).toHaveCount(2);
  expect(await undoCount(page)).toBeGreaterThan(0);
  await importZip(page, z);
  expect(await undoCount(page)).toBe(0);
  await expect(page.locator('#undo-btn')).toBeDisabled();
});

test('a glb named twice in one set of project.json is taken once', async ({ page }) => {
  const errors = await gotoApp(page);
  await page.setInputFiles('#zip-import-input', await projectZip([{ id: 'set-d', name: '重なりのある組', files: ['shape_1F.glb', 'shape_1F.glb', 'shape_2F.glb'] }]));
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).locator('.model-meta')).toContainText('2 ファイル');
  expectNoErrors(errors);
});
