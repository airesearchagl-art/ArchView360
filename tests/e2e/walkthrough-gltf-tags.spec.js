// Shape review mode of the glTF walkthrough page: the SketchUp tags of a marked glb (the
// tree of their folders, tags inside tags, the filter). Fixture: tests/fixtures/make-tags-glb.mjs,
// a fictional two-storey house, made in memory.
const { test, expect } = require('@playwright/test');

let lib;
test.beforeAll(async () => { lib = await import('../fixtures/make-tags-glb.mjs'); });

const settled = (page) => page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 20000 });
async function open(page, options) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/walkthrough-gltf.html');
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  await page.setInputFiles('#gw-input', ['1F', '2F'].map((l) => ({ name: `house_${l}.glb`, mimeType: 'model/gltf-binary', buffer: lib.tagsGlb(l, options) })));
  await settled(page);
  return errors;
}
const visible = (page) => page.evaluate(() => window.__gw.review.state().visible.sort().join(' '));
const floor = async (page, name) => { await page.locator('#gw-floors button', { hasText: name }).click(); await settled(page); };
const button = (page, name) => page.locator('#sr').getByRole('button', { name, exact: true });
const row = (page, name) => page.locator('#sr .sr-cat', { has: page.getByText(name, { exact: true }) });
const box = (page, name) => row(page, name).locator('input');

test('tags: a tree of folders; a folder switches everything in it, also on the next floor', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#sr .sr-cat label > span:first-of-type')).toHaveText(['家具', '打合せ', '確認対象', '家具_確定', '建築', '床', '壁', 'タグなし', '家具一式']);
  expect(await visible(page)).toBe('FL-1 TA-1 TB-1 TC-1 WA-1 XX-1');
  await box(page, '家具').uncheck();
  expect(await visible(page)).toBe('FL-1 WA-1 XX-1');
  await box(page, '確認対象').check();
  expect(await visible(page)).toBe('FL-1 TB-1 WA-1 XX-1');
  expect(await box(page, '家具').evaluate((e) => e.indeterminate)).toBe(true);
  await floor(page, '2F'); // a tag of the same folder that only this floor has
  expect(await visible(page)).toBe('AC-2 CE-2 FL-2 WA-2');
  await button(page, 'すべて表示').click();
  expect(await visible(page)).toBe('AC-2 CE-2 FL-2 TA-2 TD-2 WA-2'); // not the reference point
  await button(page, 'フォルダ 家具 をたたむ').click();
  await expect(row(page, '家具_確定')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('tags inside tags: the outer one hides the inner one; one alone looks past it', async ({ page }) => {
  const errors = await open(page);
  await box(page, '家具一式').uncheck();
  expect(await visible(page)).toBe('FL-1 TC-1 WA-1 XX-1');
  await expect(row(page, '確認対象').locator('label')).toHaveAttribute('title', /外側のタグを隠している/);
  await button(page, '確認対象だけ表示').click();
  expect(await visible(page)).toBe('TB-1');
  await button(page, '家具一式だけ表示').click();
  expect(await visible(page)).toBe('TA-1 TB-1');
  await button(page, '家具_確定だけ表示').click();
  await floor(page, '2F'); // the same tag has another number here
  expect(await visible(page)).toBe('TA-2');
  expect(errors).toEqual([]);
});

test('filter: both axes at once, members without a value, across floors', async ({ page }) => {
  const errors = await open(page);
  const pick = (axis, name) => page.locator('#sr').getByRole('group', { name: `${axis}で絞り込む` }).getByRole('button', { name });
  await pick('確度', /^確定/).click();
  expect(await visible(page)).toBe('TA-1 TC-1');
  await pick('種別', /^既製品/).click();
  expect(await visible(page)).toBe('TA-1');
  await page.evaluate(() => window.__gw.review.find('TC-1'));
  await expect(page.locator('#sr [data-axis]')).toContainText('絞り込み（種別）に合わない');
  await pick('種別', 'すべて').click();
  await floor(page, '2F');
  expect(await visible(page)).toBe('TA-2');
  await floor(page, '1F');
  await pick('確度', /^確定/).click(); // off again
  await pick('確度', /^記載なし/).click();
  expect(await visible(page)).toBe('FL-1 WA-1 XX-1');
  expect(errors).toEqual([]);
});

test('no folder names: one flat list; no tags at all: categories as before', async ({ page }) => {
  await open(page, { folders: false });
  await expect(page.locator('#sr .sr-folder')).toHaveCount(0);
  await expect(page.locator('#sr')).toContainText('タグ（6部材）');
  await open(page, { tagged: false });
  await expect(page.locator('#sr')).toContainText('部位（6部材）');
  await expect(page.locator('#sr')).not.toContainText('絞り込み');
});

test('a reference point with the tag of the furniture: only the point starts off', async ({ page }) => {
  const errors = await open(page, { mark: { tags: ['家具_確定'] } });
  await floor(page, '2F');
  expect(await visible(page)).toBe('AC-2 CE-2 FL-2 TA-2 TD-2 WA-2');
  await expect(box(page, '家具_確定（基準点）')).not.toBeChecked();
  await floor(page, '1F');
  expect(await visible(page)).toBe('FL-1 TA-1 TB-1 TC-1 WA-1 XX-1');
  await floor(page, '2F');
  await button(page, 'フォルダ 家具 だけ表示').click();
  expect(await visible(page)).toBe('TA-2 TD-2');
  await box(page, '家具_確定（基準点）').check();
  expect(await visible(page)).toBe('RP-2 TA-2 TD-2');
  expect(errors).toEqual([]);
});

test('no ceiling: walking does not start inside a wall', async ({ page }) => {
  const errors = await open(page);
  const inside = () => page.evaluate(() => { const { x, y, z } = window.__gw.start; const p = [x * 1000, -z * 1000, y * 1000 + 1600]; return window.__gw.review.members().filter((m) => m.bbox_mm[0].every((v, i) => p[i] > v && p[i] < m.bbox_mm[1][i])).map((m) => m.id); });
  expect(await inside()).toEqual([]);
  await floor(page, '2F');
  expect(await inside()).toEqual([]);
  expect(errors).toEqual([]);
});
