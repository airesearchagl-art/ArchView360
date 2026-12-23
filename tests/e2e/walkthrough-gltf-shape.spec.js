// Shape review mode (形状確認モード) of the glTF walkthrough page.
//
// Fixtures shape_1F.glb / shape_2F.glb: a fictional two-storey house made by
// skp-html-converter (scene.extras.shc). No real project data. The baked mode's
// own tests are in walkthrough-gltf.spec.js and must stay unchanged.
const { test, expect } = require('@playwright/test');
const path = require('path');

const FX = (n) => path.join(__dirname, '..', 'fixtures', n);

async function open(page, files) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/walkthrough-gltf.html');
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  await page.setInputFiles('#gw-input', files.map(FX));
  await page.waitForFunction(() => window.__gw.loaded || window.__gw.error, null, { timeout: 20000 });
  return errors;
}

test('a marked glb opens in shape review: panel, members, not converted to unlit', async ({ page }) => {
  const errors = await open(page, ['shape_1F.glb', 'shape_2F.glb']);
  await expect(page.locator('#sr')).toBeVisible();
  await expect(page.locator('#sr')).toContainText('設計原本ではありません');
  const s = await page.evaluate(() => ({ st: window.__gw.review.state(), unlit: window.__gw.unlitConverted, err: window.__gw.error }));
  expect(s.err).toBeNull();
  expect(s.unlit).toBe(0);
  expect(s.st.levels).toEqual(['1F']);
  expect(s.st.members).toContain('C-111');
  expect(errors).toEqual([]);
});

test('category on/off, section, picking by ID, floor switching', async ({ page }) => {
  await open(page, ['shape_1F.glb', 'shape_2F.glb']);
  await page.locator('#sr label', { hasText: '外壁' }).locator('input').uncheck();
  expect(await page.evaluate(() => window.__gw.review.state().visible.some((id) => id.startsWith('W-')))).toBe(false);
  await page.locator('#sr').getByRole('button', { name: 'Z', exact: true }).click();
  expect(await page.evaluate(() => window.__gw.review.state().section[2])).not.toBeNull();
  const box = page.getByLabel('部材のID');
  await box.click(); await page.keyboard.type('s-1f'); await page.keyboard.press('Enter'); // W A S D must reach the field
  await expect(page.locator('#sr dl').first()).toContainText('S-1F');
  await page.locator('#gw-floors button', { hasText: '2F' }).click();
  await page.waitForFunction(() => window.__gw.loaded && window.__gw.currentFloor === '2F');
  expect(await page.evaluate(() => window.__gw.review.state().levels)).toEqual(['2F']);
});

test('clicking the model picks a member; walking keeps the 1.5 m eye height', async ({ page }) => {
  await open(page, ['shape_1F.glb']);
  const size = page.viewportSize();
  await page.mouse.click(size.width / 2 - 60, size.height / 2);
  expect(await page.evaluate(() => window.__gw.review.state().selected)).not.toBeNull();
  await page.locator('#sr').getByRole('button', { name: '中を歩く' }).click();
  expect(await page.evaluate(() => window.__gw.eyeHeight())).toBeCloseTo(1.5, 2);
});

test('section faces are closed; all floors together; a floor button shows that floor alone', async ({ page }) => {
  const errors = await open(page, ['shape_1F.glb', 'shape_2F.glb']);
  await page.locator('#sr').getByRole('button', { name: '全階を表示' }).click();
  await page.waitForFunction(() => window.__gw.loaded && !window.__gw.loading && window.__gw.review.state().levels.length === 2);
  const cut = await page.evaluate(() => { const r = window.__gw.review; r.set({ section: [null, null, 5000] }); return r.caps()[2]; });
  expect(cut.open).toEqual([]);
  expect(cut.faces.find((f) => f.id === 'C-211').area).toBeCloseTo(400 * 400, -1);
  await page.locator('#gw-floors button', { hasText: '1F' }).click();
  await page.waitForFunction(() => window.__gw.loaded && !window.__gw.loading && window.__gw.review.state().levels.length === 1);
  expect(errors).toEqual([]);
});

test('an unmarked glb after a marked one goes back to the baked mode', async ({ page }) => {
  await open(page, ['shape_1F.glb', 'shape_2F.glb']);
  await page.evaluate(() => { window.__gw.loaded = false; });
  await page.setInputFiles('#gw-input', FX('tiny-room.glb'));
  await page.waitForFunction(() => window.__gw.loaded && window.__gw.fileName === 'tiny-room.glb');
  await expect(page.locator('#sr')).toBeHidden();
  expect(await page.evaluate(() => [window.__gw.unlitConverted, window.__gw.review.state().on])).toEqual([3, false]);
});
