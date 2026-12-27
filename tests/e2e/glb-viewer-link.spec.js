// The way from the top page to the 3D viewer (/walkthrough-gltf) and back. Both open a
// new tab, so that neither the panoramas being edited nor an opened model is lost.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { gotoApp, expectNoErrors } = require('./helpers');

const FX = (n) => path.join(__dirname, '..', 'fixtures', n);
const inView = (e) => { const r = e.getBoundingClientRect(); const b = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return (b === e || e.contains(b)) && r.left >= 0 && r.right <= innerWidth; };

test('top page: the 3D viewer opens in a tab of its own, and the top page stays', async ({ page }) => {
  const errors = await gotoApp(page);
  const link = page.getByRole('link', { name: '3Dビューアを開く' });
  const [viewer] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await viewer.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  expect(new URL(page.url()).pathname).toBe('/');
  await expect(page.locator('#upload-section')).toBeVisible();
  expectNoErrors(errors);
});

test('the link is on the start screen only: nothing is added while panoramas are open', async ({ page }) => {
  await gotoApp(page);
  await page.setInputFiles('#file-input', FX('fixture-a.png'));
  await expect(page.locator('#viewer-layout')).toBeVisible();
  await expect(page.locator('#open-glb-viewer-link')).toBeHidden();
});

for (const width of [1440, 1000, 720, 390]) {
  test(`${width} px wide: the link and the way back can be pressed`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await gotoApp(page);
    const link = page.locator('#open-glb-viewer-link');
    await link.scrollIntoViewIfNeeded();
    expect(await link.evaluate(inView)).toBe(true);
    expect(await link.evaluate((e) => e.parentElement.scrollWidth <= e.parentElement.clientWidth)).toBe(true);
    await page.goto('/walkthrough-gltf.html');
    expect(await page.locator('#gw-home').evaluate(inView)).toBe(true);
  });
}

test('3D viewer: the way back opens the top page in a tab of its own, and the model stays open', async ({ page }) => {
  await page.goto('/walkthrough-gltf.html');
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  await page.setInputFiles('#gw-input', FX('tiny-room.glb'));
  await page.waitForFunction(() => window.__gw.loaded && !window.__gw.loading, null, { timeout: 20000 });
  const [top] = await Promise.all([page.waitForEvent('popup'), page.locator('#gw-home').click()]);
  await expect(top.locator('#upload-section')).toBeVisible();
  expect(await page.evaluate(() => [window.__gw.loaded, window.__gw.fileName])).toEqual([true, 'tiny-room.glb']);
});
