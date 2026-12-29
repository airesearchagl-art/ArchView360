// A ZIP of 3D models (walkthrough-gltf/zip3d.js, docs/3d-model-zip.html): dropped or picked on
// the top page, it opens the 3D viewer in a new tab after one click; dropped on the 3D viewer,
// it opens there. 「ZIPで保存」 on the 3D viewer makes one. Fictional fixtures only.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const JSZip = require('jszip');
const { gotoApp, gotoViewerHtml, expectNoErrors } = require('./helpers');

const FX = (n) => path.join(__dirname, '..', 'fixtures', n);
const glb = (n) => fs.readFileSync(FX(n));
const ready = (p) => p.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
const loaded = (p) => p.waitForFunction(() => window.__gw.loaded && !window.__gw.loading, null, { timeout: 30000 });
async function zipOf(entries, compression = 'STORE') {
  const z = new JSZip();
  for (const [name, data] of Object.entries(entries)) z.file(name, data);
  return z.generateAsync({ type: 'nodebuffer', compression });
}
const asFile = (name, buffer) => ({ name, mimeType: 'application/zip', buffer });

test('top page: a ZIP of floor glbs opens in the 3D viewer after one click, and the top page stays', async ({ page }) => {
  const errors = await gotoApp(page);
  await page.setInputFiles('#file-input', asFile('見本の建物.zip', await zipOf({ '見本の建物/office_1F.glb': glb('shape_1F.glb'), '見本の建物/office_2F.glb': glb('shape_2F.glb') })));
  await expect(page.locator('#glb-open-modal')).toBeVisible();
  await expect(page.locator('#glb-open-title')).toHaveText('3Dモデルを開く：見本の建物');
  await expect(page.locator('#viewer-layout')).toBeHidden();
  const [viewer] = await Promise.all([page.waitForEvent('popup'), page.locator('#glb-open-btn').click()]);
  await ready(viewer); await loaded(viewer);
  expect(await viewer.evaluate(() => ({ floors: window.__gw.floors.map((f) => f.label), title: document.getElementById('gw-title').textContent })))
    .toEqual({ floors: ['1F', '2F'], title: '3Dモデル：見本の建物' });
  await expect(page.locator('#upload-section')).toBeVisible();
  expectNoErrors(errors);
});

test('top page: a ZIP with two sets lists them; each 「歩いて見る」 opens its own set and way to open', async ({ page }) => {
  await gotoApp(page);
  const man = { format: 'archview360-3d/1', name: '架空の案件', sets: [{ name: '形状', mode: 'shape', files: [{ path: 's/shape_1F.glb' }] }, { name: '焼き込み', mode: 'baked', files: [{ path: 'b/tiny-room.glb' }] }] };
  await page.setInputFiles('#file-input', asFile('c.zip', await zipOf({ 'archview360.json': JSON.stringify(man), 's/shape_1F.glb': glb('shape_1F.glb'), 'b/tiny-room.glb': glb('tiny-room.glb') }, 'DEFLATE')));
  const sets = page.locator('#glb-open-list .glb-set-item');
  await expect(sets).toHaveCount(2);
  const [viewer] = await Promise.all([page.waitForEvent('popup'), sets.nth(1).locator('[data-glb="walk-set"]').click()]);
  await ready(viewer); await loaded(viewer);
  expect(await viewer.evaluate(() => [window.__gw.kind, document.getElementById('gw-mode').value, window.__gw.fileName])).toEqual(['baked', 'baked', 'tiny-room.glb']);
});

test('top page: a ZIP with neither project.json nor glbs says so', async ({ page }) => {
  await gotoApp(page);
  await page.setInputFiles('#file-input', asFile('n.zip', await zipOf({ 'readme.txt': 'x' })));
  await expect(page.locator('#global-error')).toContainText('パノラマの案件（project.json）も3Dモデル（.glb）も見つかりませんでした');
});

test('viewer.html: the same ZIP opens, and nothing can be added to a project there', async ({ page }) => {
  await gotoViewerHtml(page);
  await page.setInputFiles('#file-input', asFile('k.zip', await zipOf({ 'k_1F.glb': glb('shape_1F.glb') })));
  await expect(page.locator('#glb-open-modal')).toBeVisible();
  await expect(page.locator('#glb-add-btn')).toBeHidden();
});

test('3D viewer: a dropped/picked ZIP opens its floors; 「ZIPで保存」 saves them as a ZIP that opens again', async ({ page }) => {
  await page.goto('/walkthrough-gltf.html');
  await ready(page);
  await expect(page).toHaveTitle('ArchView360 — 3Dモデルビューア');
  await expect(page.locator('#gw-save-zip')).toBeHidden();
  // An ASCII name here: the test browser (headless shell) names a download with Japanese letters just "download".
  await page.setInputFiles('#gw-input', asFile('building.zip', await zipOf({ 'b_1F.glb': glb('shape_1F.glb'), 'b_2F.glb': glb('shape_2F.glb') })));
  await loaded(page);
  expect(await page.evaluate(() => window.__gw.floors.map((f) => f.label))).toEqual(['1F', '2F']);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#gw-save-zip').click()]);
  expect(download.suggestedFilename()).toBe('building.zip');
  const buf = fs.readFileSync(await download.path());
  const z = await JSZip.loadAsync(buf, { checkCRC32: true });
  expect(Object.keys(z.files).sort()).toEqual(['archview360.json', 'b_1F.glb', 'b_2F.glb']);
  expect(JSON.parse(await z.file('archview360.json').async('string')).format).toBe('archview360-3d/1');
  expect(Buffer.from(await z.file('b_1F.glb').async('nodebuffer')).equals(glb('shape_1F.glb'))).toBe(true);
  await page.reload(); await ready(page);
  await page.setInputFiles('#gw-input', asFile('building.zip', buf));
  await loaded(page);
  expect(await page.evaluate(() => window.__gw.floors.map((f) => f.label))).toEqual(['1F', '2F']);
});

test('top page: a panorama project ZIP with 3D models opens as before, and points at 「歩いて見る」', async ({ page }) => {
  await gotoApp(page);
  const proj = { scenes: [{ id: 's1', name: '架空シーン', fileName: 'fixture-a.png' }], models: [{ id: 'm1', name: '架空の建物', mode: 'shape', files: [{ fileName: 'shape_1F.glb', size: glb('shape_1F.glb').length }] }] };
  await page.setInputFiles('#file-input', asFile('p.zip', await zipOf({ 'project.json': JSON.stringify(proj), 'panoramas/fixture-a.png': fs.readFileSync(FX('fixture-a.png')), 'models/m1/shape_1F.glb': glb('shape_1F.glb') })));
  await expect(page.locator('#viewer-layout')).toBeVisible();
  await expect(page.locator('#model-list-el .model-item')).toHaveCount(1);
  await expect(page.locator('#glb-open-modal')).toBeHidden();
  await expect(page.locator('#toast')).toContainText('「🚶 歩いて見る」で開けます', { timeout: 8000 });
  await expect(page.locator('#walk-btn')).toHaveClass(/walk-btn-hint/);
});

test('top page: a project.json that is not valid JSON is said at once', async ({ page }) => {
  await gotoApp(page);
  await page.setInputFiles('#file-input', asFile('j.zip', await zipOf({ 'project.json': '{ broken', 'models/m1/a.glb': glb('shape_1F.glb') })));
  await expect(page.locator('#global-error')).toContainText('project.jsonを読めませんでした');
});

test('3D viewer: a ZIP with two sets asks which one; 「閉じる」 leaves it', async ({ page }) => {
  await page.goto('/walkthrough-gltf.html');
  await ready(page);
  const man = { format: 'archview360-3d/1', name: '架空の案件', sets: [{ name: '形状', mode: 'shape', files: [{ path: 's/shape_1F.glb' }] }, { name: '焼き込み', mode: 'baked', files: [{ path: 'b/tiny-room.glb' }] }] };
  const buf = await zipOf({ 'archview360.json': JSON.stringify(man), 's/shape_1F.glb': glb('shape_1F.glb'), 'b/tiny-room.glb': glb('tiny-room.glb') });
  await page.setInputFiles('#gw-input', asFile('c.zip', buf));
  await expect(page.locator('#gw-sets button')).toHaveCount(3);
  await page.locator('#gw-sets .gw-sets-close').click();
  await expect(page.locator('#gw-sets')).toBeHidden();
  await page.setInputFiles('#gw-input', asFile('c.zip', buf));
  await page.locator('#gw-sets button', { hasText: '焼き込み' }).click();
  await loaded(page);
  expect(await page.evaluate(() => [window.__gw.kind, document.getElementById('gw-title').textContent])).toEqual(['baked', '3Dモデル：焼き込み']);
});

test('3D viewer: 「ZIPで保存」 is not offered for a model it did not open from files (?src=)', async ({ page }) => {
  await page.goto('/walkthrough-gltf.html?src=tests/fixtures/tiny-room.glb');
  await ready(page); await loaded(page);
  await expect(page.locator('#gw-save-zip')).toBeHidden();
});

for (const width of [1440, 720, 390]) {
  test(`${width} px wide: the top page shows what can be dropped, and every way to open fits`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await gotoApp(page);
    await expect(page.locator('.drop-kinds li')).toHaveCount(3);
    for (const id of ['#open-json-btn', '#open-zip-btn', '#open-glb-viewer-link']) {
      const el = page.locator(id);
      await el.scrollIntoViewIfNeeded();
      expect(await el.evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })).toBe(true);
    }
    expect(await page.locator('#upload-section').evaluate((e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth)).toBe(true);
  });
}
