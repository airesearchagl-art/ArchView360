// Smoke tests for the baked glTF walkthrough page (walkthrough-gltf.html).
//
// Fixtures are tiny self-made rooms (tests/fixtures/make-gltf-fixtures.js),
// in three forms: plain glb, meshopt-compressed, and KTX2 + meshopt. No real
// project data. WebXR itself can't run headless, so these cover loading,
// unlit conversion, the auto start position and desktop walking.
const { test, expect } = require('@playwright/test');
const path = require('path');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'tiny-room.glb');

async function open(page, query = '') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`/walkthrough-gltf.html${query}`);
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  return errors;
}

async function waitLoaded(page) {
  await page.waitForFunction(() => window.__gw.loaded || window.__gw.error, null, { timeout: 20000 });
  return page.evaluate(() => ({ ...window.__gw, pose: window.__gw.pose() }));
}

test('page opens without errors and asks for a glb', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#gw-drop')).toBeVisible();
  await expect(page.locator('#gw-reset')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('plain glb: loads, converts to unlit, starts on the main floor', async ({ page }) => {
  const errors = await open(page, '?src=tests/fixtures/tiny-room.glb');
  const s = await waitLoaded(page);
  expect(s.error).toBeNull();
  expect(s.triangles).toBe(10);
  expect(s.materials).toBe(3);
  expect(s.textures).toBe(1);
  expect(s.unlitConverted).toBe(3);
  expect(s.start.auto).toBe('floor');
  expect(Math.abs(s.start.y)).toBeLessThan(0.01);
  await expect(page.locator('#gw-reset')).toBeEnabled();
  await expect(page.locator('#gw-stats')).toContainText('三角形 10');
  expect(errors).toEqual([]);
});

test('meshopt glb loads', async ({ page }) => {
  const errors = await open(page, '?src=tests/fixtures/tiny-room-meshopt.glb');
  const s = await waitLoaded(page);
  expect(s.error).toBeNull();
  expect(s.usedExtensions).toContain('EXT_meshopt_compression');
  expect(s.triangles).toBeGreaterThanOrEqual(10);
  expect(errors).toEqual([]);
});

test('KTX2 + meshopt glb loads with a compressed texture', async ({ page }) => {
  const errors = await open(page, '?src=tests/fixtures/tiny-room-ktx2-meshopt.glb');
  const s = await waitLoaded(page);
  expect(s.error).toBeNull();
  expect(s.usedExtensions).toContain('KHR_texture_basisu');
  expect(s.textures).toBe(1);
  expect(s.ktx2Textures).toBe(1);
  expect(errors).toEqual([]);
});

test('file picker loads a local glb and W walks forward', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#gw-input', FIXTURE);
  const s = await waitLoaded(page);
  expect(s.fileName).toBe('tiny-room.glb');
  const before = s.pose;
  await page.locator('#gw-canvas').click({ position: { x: 5, y: 300 } });
  await page.keyboard.down('KeyW');
  await page.waitForFunction((z0) => window.__gw.pose().z < z0 - 0.2, before.z, { timeout: 5000 });
  await page.keyboard.up('KeyW');
  const after = await page.evaluate(() => window.__gw.pose());
  expect(after.z).toBeLessThan(before.z);
});

test('src outside this site is refused without fetching', async ({ page }) => {
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/walkthrough-gltf.html?src=https://example.com/a.glb');
  await page.waitForFunction(() => window.__gw && window.__gw.ready);
  await expect(page.locator('#gw-msg')).toContainText('相対パス');
  // The page's own URL carries example.com in its query, so check request hosts.
  expect(requests.some((u) => new URL(u).hostname === 'example.com')).toBe(false);
});
