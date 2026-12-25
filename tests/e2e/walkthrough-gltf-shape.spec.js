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
  if (!files.length) return errors;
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

test('a member whose category is switched off is not lit up, and the panel says so', async ({ page }) => {
  const errors = await open(page, ['shape_1F.glb']);
  const box = page.locator('#sr label', { hasText: '躯体' }).locator('input'); const note = page.locator('#sr [data-off]');
  const search = async () => { await page.getByLabel('部材のID').fill('C-111'); await page.keyboard.press('Enter'); };
  const lit = () => page.evaluate(() => { const r = window.__gw.review; return [r.state().selected, r.state().visible.includes('C-111'), r.boxes().length]; });
  await page.getByLabel('部材のID').click(); await search();
  expect(await lit()).toEqual(['C-111', true, 1]);
  await expect(note).toHaveCount(0);
  await box.uncheck();
  expect(await lit()).toEqual(['C-111', false, 0]);
  await expect(note).toContainText('部位「躯体」を隠しているので');
  await search(); // found, but still not drawn
  expect(await lit()).toEqual(['C-111', false, 0]);
  await expect(note).toBeVisible();
  await page.locator('#sr').getByRole('button', { name: '「躯体」を表示' }).click();
  expect(await lit()).toEqual(['C-111', true, 1]);
  await expect(box).toBeChecked();
  await expect(note).toHaveCount(0);
  expect(errors).toEqual([]);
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

// One shape placed many times (skp-html-converter 0.4.0 and later): made here by
// tests/fixtures/make-shared-glb.mjs, four chairs of one shape on a floor.
test.describe('one shape placed many times', () => {
  let lib;
  test.beforeAll(async () => { lib = await import('../fixtures/make-shared-glb.mjs'); });
  async function openShared(page) {
    const errors = await open(page, []);
    await page.setInputFiles('#gw-input', { name: 'chairs_1F.glb', mimeType: 'model/gltf-binary', buffer: lib.sharedGlb() });
    await page.waitForFunction(() => window.__gw.loaded || window.__gw.error, null, { timeout: 20000 });
    return errors;
  }

  test('clicking each copy picks that copy, and only it lights up', async ({ page }) => {
    const errors = await openShared(page);
    await page.locator('#sr').getByRole('button', { name: '上', exact: true }).click();
    for (const { id, bbox_mm: [a, b] } of lib.CHAIRS) {
      const at = await page.evaluate(([x, y, z]) => {
        const c = window.__gw.review.camera(); c.updateMatrixWorld();
        const p = c.position.clone().set(x / 1000, z / 1000, -y / 1000).project(c); const r = document.querySelector('canvas').getBoundingClientRect();
        return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height];
      }, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, b[2]]);
      await page.mouse.click(...at);
      const { selected, boxes } = await page.evaluate(() => ({ selected: window.__gw.review.state().selected, boxes: window.__gw.review.boxes() }));
      expect(selected).toBe(id);
      expect(boxes).toHaveLength(1);
      [...boxes[0].min, ...boxes[0].max].forEach((v, i) => expect(v).toBeCloseTo([...a, ...b][i], 1));
    }
    expect(errors).toEqual([]);
  });

  test('section, picking on a cut face, category off; ranges in any order, or none', async ({ page }) => {
    const errors = await openShared(page);
    const r = await page.evaluate((chairs) => {
      const api = window.__gw.review; const down = (x, y) => api.ray([x, y, 5000], [x, y, 0]);
      const over = chairs.map(({ bbox_mm: [a, b] }) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      api.set({ section: [null, null, 400] });
      const caps = api.caps()[2]; const cut = over.map((p) => down(...p));
      api.set({ section: [null, null, null], hidden: ['家具'] });
      const through = over.map((p) => down(...p).id);
      return { open: caps.open, areas: caps.faces.filter((f) => f.id.startsWith('CH-')).map((f) => Math.round(f.area)), cut: cut.map((h) => [h.id, Math.round(h.point_mm[2])]), through,
        wall: api.ray([200, -3000, 1000], [200, 0, 1000]).id, past: api.ray([6750, -3000, 250], [6750, 0, 250]).id };
    }, lib.CHAIRS);
    expect(r).toEqual({ open: [], areas: [240000, 240000, 240000, 240000], cut: lib.CHAIRS.map((c) => [c.id, 400]), through: ['FL-1', 'FL-1', 'FL-1', 'FL-1'], wall: 'WA-1', past: 'WA-1' });
    expect(errors).toEqual([]);
  });
});

// Files dropped on the page: the triangles are counted before a floor is opened.
test('all floors: asked first when they draw too many triangles, however small the files', async ({ page }) => {
  const { sharedGlb } = await import('../fixtures/make-shared-glb.mjs');
  const floor = (n, places) => ({ name: `chairs_${n}F.glb`, mimeType: 'model/gltf-binary', buffer: sharedGlb({ extra: places }) });
  const show = async (places) => {
    await page.evaluate(() => { window.__gw.loaded = false; });
    await page.setInputFiles('#gw-input', [floor(1, 0), floor(2, places)]);
    await page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 20000 });
    await page.locator('#sr').getByRole('button', { name: '全階を表示' }).click();
  };
  const levels = () => page.evaluate(() => window.__gw.review.state().levels.length);
  const errors = await open(page, []);
  await show(0);
  await expect.poll(levels).toBe(2);
  await expect(page.locator('#sr')).not.toContainText('大きいので');
  await show(100000); // 12 triangles each: 1.2 million, on a floor that is not opened
  await expect(page.locator('#sr')).toContainText('大きいので');
  expect(await levels()).toBe(1);
  await page.locator('#sr').getByRole('button', { name: 'やめる' }).click();
  await expect(page.locator('#sr')).not.toContainText('大きいので');
  expect(errors).toEqual([]);
});

test.describe('the scenes of the SketchUp model', () => {
  let lib;
  test.beforeAll(async () => { lib = await import('../fixtures/make-scenes-glb.mjs'); });
  const file = (level, options) => ({ name: `house_${level}.glb`, mimeType: 'model/gltf-binary', buffer: lib.scenesGlb(level, options) });
  const settled = (page) => page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 20000 });
  async function give(page, files) {
    await page.evaluate(() => { window.__gw.loaded = false; });
    await page.setInputFiles('#gw-input', files);
    await settled(page);
  }
  const bar = (page) => page.locator('#gw-scenes');
  const press = async (page, name) => { await bar(page).getByRole('button', { name, exact: true }).click(); await settled(page); };
  const visible = (page) => page.evaluate(() => window.__gw.review.state().visible.sort());

  // From skp-html-converter 0.8.0: a glb that is handed on. Its file may be renamed, and it does not carry the number of the SketchUp file.
  test('the floor is what the glb says, not what its file is called', async ({ page }) => {
    const errors = await open(page, []);
    const named = (name, ...a) => ({ name, mimeType: 'model/gltf-binary', buffer: lib.scenesGlb(...a) });
    const floors = page.locator('#gw-floors button');
    await give(page, [named('案A_上.glb', '2F'), named('案A_下.glb', '1F')]);
    await expect(floors).toHaveText(['1F', '2F']);
    await press(page, '外観');
    expect(await visible(page)).toEqual(['FL-1', 'FL-2', 'RF-2', 'TA-1', 'WA-1', 'WA-2']);
    await expect(page.locator('#sr [data-closed]')).toHaveCount(0);
    // one after the other, as on Quest
    await give(page, [named('別の版.glb', '1F', { version: 'other' })]);
    await expect(page.locator('#gw-floors')).toBeHidden(); // one floor alone: nothing to choose
    await give(page, [named('続き.glb', '2F', { version: 'other' })]);
    await expect(floors).toHaveText(['1F', '2F']);
    // a mezzanine and a roof, in the order of their heights
    const levels = [['RF', 9000], ['1F', 0], ['M2F', 1500], ['2F', 3000]].map(([id, fl_mm]) => ({ id, name: id, fl_mm }));
    await give(page, ['RF', '2F', 'M2F', '1F'].map((as, i) => named(`${i}.glb`, i < 2 ? '2F' : '1F', { as, levels, version: 'four' })));
    await expect(floors).toHaveText(['1F', 'M2F', '2F', 'RF']);
    expect(errors).toEqual([]);
  });

  test('a glb without the number of its SketchUp file says nothing about it', async ({ page }) => {
    await open(page, []);
    await give(page, [file('1F')]);
    await expect(page.locator('#sr')).toContainText('元のSKP');
    await give(page, [file('1F', { sha: null })]);
    await expect(page.locator('#sr')).toContainText('この版');
    await expect(page.locator('#sr')).not.toContainText(/元のSKP|記載なし|SHA-256/);
  });

  test('one category alone, also on a floor that joins later; then everything again', async ({ page }) => {
    const errors = await open(page, []);
    await give(page, [file('1F'), file('2F')]);
    const button = (name) => page.locator('#sr').getByRole('button', { name, exact: true });
    await button('床だけ表示').click();
    expect(await visible(page)).toEqual(['FL-1']);
    await expect(button('床だけ表示')).toHaveAttribute('aria-pressed', 'true');
    await button('全階を表示').click(); await settled(page);
    expect(await visible(page)).toEqual(['FL-1', 'FL-2']); // not the roof, which the first floor does not have
    await button('床だけ表示').click(); // again: everything, but not the reference point
    expect(await visible(page)).toEqual(['FL-1', 'FL-2', 'RF-2', 'TA-1', 'WA-1', 'WA-2']);
    await button('家具だけ表示').click();
    await page.locator('#gw-floors button', { hasText: '2F' }).click(); await settled(page);
    expect(await visible(page)).toEqual([]);
    await expect(page.locator('#sr')).toContainText('部位「家具」は、この表示にはありません');
    await button('すべて表示').click();
    expect(await visible(page)).toEqual(['FL-2', 'RF-2', 'WA-2']);
    expect(errors).toEqual([]);
  });

  test('what is hidden stays hidden on the other floor, which has categories of its own', async ({ page }) => {
    const errors = await open(page, []);
    await give(page, [file('1F'), file('2F')]);
    const panel = page.locator('#sr');
    const button = (name) => panel.getByRole('button', { name, exact: true });
    const floor = async (name) => { await page.locator('#gw-floors button', { hasText: name }).click(); await settled(page); };
    await floor('2F');
    expect(await visible(page)).toEqual(['FL-2', 'RF-2', 'WA-2']); // the reference point is off
    await floor('1F');
    await button('すべて隠す').click();
    await floor('2F');
    expect(await visible(page)).toEqual([]);
    await button('すべて表示').click();
    expect(await visible(page)).toEqual(['FL-2', 'RF-2', 'WA-2']);
    await floor('1F');
    await button('家具だけ表示').click();
    await panel.locator('.sr-cat label', { hasText: '壁' }).locator('input').check();
    expect(await visible(page)).toEqual(['TA-1', 'WA-1']);
    await floor('2F');
    expect(await visible(page)).toEqual(['WA-2']);
    expect(errors).toEqual([]);
  });

  test('a button per scene: what is visible, the floors, the view', async ({ page }) => {
    const errors = await open(page, []);
    await expect(bar(page)).toBeHidden();
    await give(page, [file('1F'), file('2F')]);
    await expect(bar(page).getByRole('button')).toHaveText(['元の表示', ...lib.SCENES.map((s) => s.name)]);
    expect(await visible(page)).toEqual(['FL-1', 'TA-1', 'WA-1']);
    await press(page, '外観');
    expect(await visible(page)).toEqual(['FL-1', 'FL-2', 'RF-2', 'TA-1', 'WA-1', 'WA-2']);
    const eye = await page.evaluate(() => window.__gw.review.view().eye.map((v) => Math.round(v * 1000)));
    expect(eye).toEqual([20000, 12000, 15000]); // glTF axes: X, Z, -Y
    await press(page, '1階 B案 平面');
    expect(await visible(page)).toEqual(['FL-1', 'TB-1', 'WA-1']);
    expect(await page.evaluate(() => window.__gw.review.view().flat)).toBe(true);
    expect(await page.evaluate(() => window.__gw.review.find('TA-1'))).toBe(false); // not in this scene
    // What is seen in the middle of the parallel view is what a click there picks.
    const at = await page.evaluate(() => { const c = window.__gw.review.camera(); c.updateMatrixWorld(); const p = c.position.clone().set(5.6, 0.7, -3.6).project(c); return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight]; });
    await page.mouse.click(at[0], at[1]);
    expect(await page.evaluate(() => window.__gw.review.state().selected)).toBe('TB-1');
    await press(page, '元の表示');
    expect(await visible(page)).toEqual(['FL-1', 'TA-1', 'WA-1']);
    expect(errors).toEqual([]);
  });

  test('a reference point stays hidden, a floor that is not opened is named, a broken file leaves no buttons', async ({ page }) => {
    await open(page, []);
    await give(page, [file('1F'), file('2F')]);
    await page.locator('#gw-floors button', { hasText: '2F' }).click(); await settled(page);
    await page.locator('#gw-floors button', { hasText: '1F' }).click(); await settled(page);
    await press(page, '外観');
    expect(await visible(page)).not.toContain('RP-2');
    await give(page, [{ name: 'broken.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('not a glb') }]);
    await expect(bar(page)).toBeHidden();
    await give(page, [file('1F')]);
    await press(page, '外観');
    await expect(page.locator('#gw-msg')).toContainText('2Fはまだ開いていません');
  });

  test('other files have no scene buttons; the baked mode shows what was visible at export', async ({ page }) => {
    await open(page, ['shape_1F.glb']);
    await expect(bar(page)).toBeHidden();
    await give(page, [{ name: 'house.glb', mimeType: 'model/gltf-binary', buffer: lib.scenesGlb('1F') }]);
    await expect(bar(page)).toBeVisible();
    await page.evaluate(() => { window.__gw.loaded = false; });
    await page.locator('#gw-mode').selectOption('baked');
    await settled(page);
    await expect(bar(page)).toBeHidden();
    expect(await page.evaluate(() => [window.__gw.kind, window.__gw.meshes, window.__gw.hidden])).toEqual(['baked', 4, 1]);
  });

  test('perspective or parallel by hand: the middle keeps its size; a scene brings its own; walking stays in perspective', async ({ page }) => {
    const errors = await open(page, []);
    await give(page, [file('1F'), file('2F')]);
    const button = (name) => page.locator('#sr').getByRole('button', { name, exact: true });
    const flat = () => page.evaluate(() => window.__gw.review.view().flat);
    // How tall 1 m looks at the target, as a share of the window.
    const size = () => page.evaluate(() => { const r = window.__gw.review; const c = r.camera(); c.updateMatrixWorld(); const up = c.position.clone().set(0, 1, 0).transformDirection(c.matrixWorld); const t = r.orbit.target; return t.clone().add(up).project(c).y - t.clone().project(c).y; });
    await expect(button('遠近法')).toHaveAttribute('aria-pressed', 'true');
    const before = await size();
    await button('平行投影').click();
    expect(await flat()).toBe(true);
    expect(await size()).toBeCloseTo(before, 6);
    await button('上').click();
    expect(await flat()).toBe(true); // a direction keeps the choice
    const at = await page.evaluate(() => { const c = window.__gw.review.camera(); c.updateMatrixWorld(); const p = c.position.clone().set(1.8, 0.7, -1.4).project(c); return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight]; });
    await page.mouse.click(at[0], at[1]);
    expect(await page.evaluate(() => window.__gw.review.state().selected)).toBe('TA-1');
    await button('中を歩く').click();
    await expect(button('平行投影')).toBeDisabled();
    expect(await page.evaluate(() => !!window.__gw.review.camera().isPerspectiveCamera)).toBe(true);
    await button('中を歩く').click();
    await expect(button('平行投影')).toHaveAttribute('aria-pressed', 'true');
    await press(page, '外観');
    await expect(button('遠近法')).toHaveAttribute('aria-pressed', 'true');
    await press(page, '1階 B案 平面');
    await expect(button('平行投影')).toHaveAttribute('aria-pressed', 'true');
    await press(page, '元の表示');
    expect(await flat()).toBe(false);
    expect(errors).toEqual([]);
  });

  test('floors that are not opened are named as long as the scene is chosen', async ({ page }) => {
    await open(page, []);
    const scenes = lib.SCENES.map((s, i) => (i ? s : { ...s, levels: ['1F', '2F', '3F'] }));
    await give(page, [file('1F', { scenes }), file('2F', { scenes })]);
    const note = page.locator('#sr [data-closed]');
    await expect(note).toHaveCount(0);
    await press(page, '外観');
    await expect.poll(() => page.evaluate(() => window.__gw.review.state().levels.length)).toBe(2);
    await expect(page.locator('#gw-msg')).toContainText('読み込みました'); // the short message is gone by now
    await expect(note).toContainText('3Fは、まだ開いていません');
    await press(page, '1階 B案 平面');
    await expect(note).toHaveCount(0);
  });

  for (const width of [1440, 1000, 720, 480]) {
    test(`${width} px wide: VR and the scenes can be pressed`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page, []);
      await give(page, [file('1F'), file('2F')]);
      await expect(page.locator('#gw-msg')).toBeHidden({ timeout: 10000 }); // 「読み込みました」 goes away by itself
      for (const b of [page.locator('#gw-vr'), page.locator('#gw-floors button').first(), bar(page).getByRole('button').first()]) {
        expect(await b.evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e && r.right <= innerWidth; })).toBe(true);
      }
      const last = bar(page).getByRole('button').last();
      await last.scrollIntoViewIfNeeded();
      expect(await last.evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e; })).toBe(true);
    });
  }
});
