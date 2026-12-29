// A glb dropped or picked on the panorama page is handed to the 3D viewer in a new tab
// (walkthrough-gltf/handoff.js): the dialog waits for a click (a drop does not allow a new
// tab), the new tab tells the page it is ready, and only that tab, on this site, gets the files.
const { test, expect } = require('@playwright/test');
const path = require('path');
const fs = require('fs');
const { gotoApp, expectNoErrors } = require('./helpers');

const FX = (n) => path.join(__dirname, '..', 'fixtures', n);
const b64 = (n) => fs.readFileSync(FX(n)).toString('base64');
// A real drop: DataTransfer with File objects, as a file dragged from the desktop gives.
async function dropFiles(page, selector, files) {
  await page.evaluate(({ selector, files }) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type || '' }));
    document.querySelector(selector).dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, { selector, files });
}
const ready = (p) => p.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
const loaded = (p) => p.waitForFunction(() => window.__gw.loaded && !window.__gw.loading, null, { timeout: 20000 });

for (const where of ['/', '/viewer.html']) {
  test(`${where}: dropped floor glbs open in a new 3D tab, after a click`, async ({ page }) => {
    const errors = await gotoApp(page);
    if (where !== '/') { await page.goto(where); await page.waitForFunction(() => window.THREE !== undefined, { timeout: 15000 }); }
    await dropFiles(page, '#drop-zone', [{ name: 'shape_1F.glb', data: b64('shape_1F.glb') }, { name: 'shape_2F.glb', data: b64('shape_2F.glb') }]);
    const dialog = page.locator('#glb-open-modal');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('li')).toHaveCount(2);
    const [viewer] = await Promise.all([page.waitForEvent('popup'), page.locator('#glb-open-btn').click()]);
    await ready(viewer); await loaded(viewer);
    const s = await viewer.evaluate(() => ({ h: window.__gw.handoff, floors: window.__gw.floors.map((f) => f.label), current: window.__gw.currentFloor, opener: window.opener }));
    expect(s).toEqual({ h: { mode: 'auto', name: '', files: 2 }, floors: ['1F', '2F'], current: '1F', opener: null });
    expect(new URL(viewer.url()).search).toBe('?from=project');
    await expect(dialog).toBeHidden();
    await expect(page.locator('#upload-section')).toBeVisible(); // the top page stays as it was
    expectNoErrors(errors);
  });
}

test('the file picker takes a glb too, and a dropped glb does not end the panoramas being viewed', async ({ page }) => {
  await gotoApp(page);
  await page.setInputFiles('#file-input', FX('fixture-a.png'));
  await expect(page.locator('#viewer-layout')).toBeVisible();
  await dropFiles(page, '#viewer-layout .viewer-wrap', [{ name: 'tiny-room.glb', data: b64('tiny-room.glb') }]);
  await expect(page.locator('#glb-open-modal li')).toHaveCount(1);
  await expect(page.locator('#scene-list li')).toHaveCount(1);
  const [viewer] = await Promise.all([page.waitForEvent('popup'), page.locator('#glb-open-btn').click()]);
  await ready(viewer); await loaded(viewer);
  expect(await viewer.evaluate(() => window.__gw.fileName)).toBe('tiny-room.glb');
});

test('the 3D tab opened on its own with ?from=project says to open it again from the top page', async ({ page }) => {
  await page.goto('/walkthrough-gltf.html?from=project');
  await ready(page);
  await expect(page.locator('#gw-msg')).toContainText('もう一度開いてください');
});

test('the 3D tab takes files only from the tab that opened it', async ({ page }) => {
  await gotoApp(page);
  const [viewer] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.open('/walkthrough-gltf.html?from=project', '_blank'); })]);
  await ready(viewer);
  // the same site, but sent by the 3D tab itself (event.source is not window.opener): ignored
  await viewer.evaluate(async (data) => {
    const f = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'tiny-room.glb');
    window.postMessage({ type: 'av360:glb-files', files: [f] }, location.origin);
    await new Promise((r) => setTimeout(r, 300));
  }, b64('tiny-room.glb'));
  expect(await viewer.evaluate(() => [window.__gw.handoff, window.__gw.loaded])).toEqual(['waiting', false]);
});
