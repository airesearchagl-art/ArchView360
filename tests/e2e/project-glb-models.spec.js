// 3D model sets (glb) in the project: the Editor's 「3Dモデル」 section, project.json `models`,
// the ZIP (models/<id>/<file>.glb, stored), and 「歩いて見る」, which hands the set to the 3D
// viewer in a new tab (walkthrough-gltf/handoff.js). See docs/Project_3D_Models.md.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const JSZip = require('jszip');
const { gotoApp, expectNoErrors } = require('./helpers');

const FX = (n) => path.join(__dirname, '..', 'fixtures', n);
const ready = (p) => p.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
const loaded = (p) => p.waitForFunction(() => window.__gw.loaded && !window.__gw.loading, null, { timeout: 20000 });
// stored = 0, deflated = 8, as the ZIP's own directory says
function methods(buf) {
  const out = {}; const e = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])); let q = buf.readUInt32LE(e + 16);
  for (let i = 0; i < buf.readUInt16LE(e + 10); i++) { const nl = buf.readUInt16LE(q + 28); out[buf.toString('utf8', q + 46, q + 46 + nl)] = buf.readUInt16LE(q + 10); q += 46 + nl + buf.readUInt16LE(q + 30) + buf.readUInt16LE(q + 32); }
  return out;
}
async function editorWithPanorama(page) {
  const errors = await gotoApp(page);
  await page.goto('/?mode=editor');
  await page.waitForFunction(() => window.THREE !== undefined, { timeout: 15000 });
  await page.setInputFiles('#file-input', FX('fixture-a.png'));
  await expect(page.locator('#viewer-layout')).toBeVisible();
  return errors;
}
const rows = (page) => page.locator('#model-list-el .model-item');

test('Editor: picking floor glbs makes one set; 「歩いて見る」 opens both floors in a new 3D tab', async ({ page }) => {
  const errors = await editorWithPanorama(page);
  await expect(page.locator('#model-section')).toBeVisible();
  await expect(page.locator('#walk-btn')).toBeHidden();
  await page.setInputFiles('#model-pick-input', [FX('shape_1F.glb'), FX('shape_2F.glb')]);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).locator('.model-name')).toHaveText('shape');
  await expect(page.locator('#walk-btn')).toBeVisible();
  await rows(page).locator('.model-mode').selectOption('shape');
  const [viewer] = await Promise.all([page.waitForEvent('popup'), rows(page).locator('.model-walk-btn').click()]);
  await ready(viewer); await loaded(viewer);
  expect(await viewer.evaluate(() => ({ h: window.__gw.handoff, floors: window.__gw.floors.map((f) => f.label), mode: document.getElementById('gw-mode').value })))
    .toEqual({ h: { mode: 'shape', name: 'shape', files: 2 }, floors: ['1F', '2F'], mode: 'shape' });
  expectNoErrors(errors);
});

test('ZIP: glbs are stored under models/<id>/, and the set comes back from the ZIP, also in viewer.html', async ({ page, browser }) => {
  await editorWithPanorama(page);
  await page.setInputFiles('#model-pick-input', [FX('shape_1F.glb'), FX('shape_2F.glb')]);
  await page.setInputFiles('#model-pick-input', [FX('tiny-room.glb')]);
  await rows(page).nth(1).locator('.model-mode').selectOption('baked');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-package-btn', { force: true })]);
  const buf = fs.readFileSync(await download.path());
  const zip = await JSZip.loadAsync(buf);
  const data = JSON.parse(await zip.file('project.json').async('string'));
  expect(data.models.map((m) => [m.name, m.mode, m.files.map((f) => f.fileName)])).toEqual([['shape', 'auto', ['shape_1F.glb', 'shape_2F.glb']], ['tiny-room', 'baked', ['tiny-room.glb']]]);
  const meth = methods(buf);
  for (const m of data.models) for (const f of m.files) expect(meth[`models/${m.id}/${f.fileName}`]).toBe(0);
  expect(meth['project.json']).toBe(8);
  expect(Buffer.from(await zip.file(`models/${data.models[0].id}/shape_1F.glb`).async('nodebuffer')).equals(fs.readFileSync(FX('shape_1F.glb')))).toBe(true);

  const zipPath = path.join(test.info().outputDir, 'with-models.zip');
  fs.mkdirSync(path.dirname(zipPath), { recursive: true }); fs.writeFileSync(zipPath, buf);
  const ctx = await browser.newContext();
  const v = await ctx.newPage();
  await v.goto('/viewer.html');
  await v.waitForFunction(() => window.THREE !== undefined, { timeout: 15000 });
  await v.setInputFiles('#zip-import-input', zipPath);
  await expect(v.locator('#model-list-el .model-item')).toHaveCount(2);
  await expect(v.locator('#model-add-btn')).toHaveCount(0); // viewer.html has no way to change sets
  await expect(v.locator('.model-lacking')).toHaveCount(0);
  await expect(v.locator('#walk-btn')).toBeVisible();
  await v.locator('#walk-btn').click();
  await expect(v.locator('#walk-menu button')).toHaveText(['shape', 'tiny-room']);
  const [viewer] = await Promise.all([v.waitForEvent('popup'), v.locator('#walk-menu button').nth(1).click()]);
  await ready(viewer); await loaded(viewer);
  expect(await viewer.evaluate(() => [window.__gw.fileName, window.__gw.kind])).toEqual(['tiny-room.glb', 'baked']);
  await ctx.close();
});

test('Viewer cannot change sets; the glb dialog offers 「プロジェクトに入れる」 in Editor only', async ({ page }) => {
  await gotoApp(page);
  await page.setInputFiles('#file-input', FX('fixture-a.png'));
  await expect(page.locator('#viewer-layout')).toBeVisible();
  await expect(page.locator('#model-section')).toBeHidden();
  await page.setInputFiles('#file-input', FX('tiny-room.glb'));
  await expect(page.locator('#glb-open-modal')).toBeVisible();
  await expect(page.locator('#glb-add-btn')).toBeHidden();
  await page.locator('#glb-open-modal [data-glb="cancel"]').first().click();

  await page.goto('/?mode=editor');
  await page.waitForFunction(() => window.THREE !== undefined, { timeout: 15000 });
  await page.setInputFiles('#file-input', FX('fixture-a.png'));
  await page.setInputFiles('#file-input', FX('tiny-room.glb'));
  await expect(page.locator('#glb-add-btn')).toBeVisible();
  await page.locator('#glb-add-btn').click();
  await expect(rows(page)).toHaveCount(1);
});

test('project.json without the glbs: the set stays, says what is missing, and the JSON import asks for the glbs too', async ({ page }) => {
  await editorWithPanorama(page);
  await page.setInputFiles('#model-pick-input', [FX('shape_1F.glb'), FX('shape_2F.glb')]);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-json-btn', { force: true })]);
  const jsonPath = await download.path();
  await page.goto('/');
  await page.waitForFunction(() => window.THREE !== undefined, { timeout: 15000 });
  await page.setInputFiles('#json-import-input', jsonPath);
  await expect(page.locator('#import-modal')).toBeVisible();
  await expect(page.locator('#import-modal-body')).toContainText('shape_2F.glb');
  await page.setInputFiles('#import-images-input', [FX('fixture-a.png'), FX('shape_1F.glb')]);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).locator('.model-meta')).toContainText('1 件が無い');
});
