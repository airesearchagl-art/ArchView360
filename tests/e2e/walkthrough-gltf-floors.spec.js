// Shape review mode: floors whose files list other scenes, or the same in another order. The scene
// stays by its name; where a floor has none of that name, its first one. Fictional rooms, made in memory
// (tests/fixtures/make-compare-glb.mjs).
const { test, expect } = require('@playwright/test');

test.use({ deviceScaleFactor: 0.5 }); // as in walkthrough-gltf-compare.spec.js
test.describe.configure({ timeout: 90000 });

let lib; let UPPER; let LOWER;
test.beforeAll(async () => {
  lib = await import('../fixtures/make-compare-glb.mjs');
  const [as, ...list] = lib.VIEWS; const v = Object.fromEntries(list.map((x) => [x.name, x]));
  const route2 = { ...v['室内'], name: '室内 経路2', duct: 'r2' };
  // By number, the third of the upper floor is the third of the lower one, which shows something else;
  // and the last ones of the upper floor are none of the lower one at all.
  UPPER = [as, v['室内'], v['室内 青'], { ...v['室内'], name: '入口' }, v['平面'], v['室内 経路1'], v['机の上から'], v['視点だけ'], v['鳥瞰']];
  LOWER = [as, { ...v['室内'], name: '入口' }, v['室内 経路1'], route2, v['室内'], v['視点だけ']];
});

const settled = (page) => page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 30000 });
const gw = (page, f, arg) => page.evaluate(f, arg);
const button = (page, name) => page.locator('#sr').getByRole('button', { name, exact: true });
const key = (page, k) => page.locator(`#sr [data-k="${k}"]`);
const scene = async (page, name) => { await page.locator('#gw-scenes').getByRole('button', { name, exact: true }).click(); await settled(page); };
const floor = async (page, name) => { await page.locator('#gw-floors').getByRole('button', { name, exact: true }).click(); await settled(page); };
const now = (page) => gw(page, () => Object.fromEntries(window.__gw.review.compare().items.map((i) => [i.id, i.now])));
const visible = (page) => gw(page, () => [...new Set(window.__gw.review.state().visible)].sort());
const pressed = (page) => page.locator('#gw-scenes button[aria-pressed="true"]').allTextContents();
const has = (ids, name) => ids.some((x) => x.startsWith(`${name}-`));
const ducts = (ids, level) => ids.filter((x) => x.startsWith('DU-') && x.endsWith(level)).map((x) => x.slice(3, -3));
async function open(page, { lower = LOWER, upper = UPPER, ...options } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/walkthrough-gltf.html'); await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  await gw(page, () => { const q = window.__gw.review.slow; if (q) q.ms = 1e9; });
  await page.setInputFiles('#gw-input', [['1F', lower], ['2F', upper]].map(([l, views]) => ({ name: `room_${l}.glb`, mimeType: 'model/gltf-binary', buffer: lib.compareGlb(l, { views, ...options }) })));
  await settled(page); return errors;
}

for (const compare of [true, false]) {
  test(`the scene of the same name on the other floor, ${compare ? 'with options' : 'a file without options'}`, async ({ page }) => {
    const errors = await open(page, { compare }); await floor(page, '2F');
    for (const [name, duct] of [['入口', 'now'], ['室内', 'now'], ['室内 経路1', 'r1']]) {
      await scene(page, name); expect(ducts(await visible(page), '2F')).toEqual([duct]);
      await floor(page, '1F');
      expect(await pressed(page)).toEqual([name]); const there = await visible(page);
      expect(ducts(there, '1F')).toEqual([duct]); expect(has(there, 'CE')).toBe(true); expect(has(there, 'TB1')).toBe(true);
      if (compare) expect(await now(page)).toMatchObject({ duct, above: 'show' });
      await scene(page, name); expect(await visible(page)).toEqual(there); // the same as when it is pressed there
      await floor(page, '2F'); expect(await pressed(page)).toEqual([name]); expect(ducts(await visible(page), '2F')).toEqual([duct]);
    }
    await expect(page.locator('#sr [data-instead]')).toHaveCount(0); expect(errors).toEqual([]);
  });

  test(`a scene that the other floor does not have: its first one, and it is said, ${compare ? 'with options' : 'a file without options'}`, async ({ page }) => {
    const errors = await open(page, { compare }); await floor(page, '2F');
    for (const name of ['鳥瞰', '机の上から', '室内 青']) { // the eighth, the sixth and the second
      await scene(page, name); await floor(page, '1F');
      expect(await pressed(page)).toEqual(['入口']); const there = await visible(page); const view = await gw(page, () => window.__gw.review.view());
      for (const id of ['CE', 'FL', 'WA', 'TB1', 'TB6', 'DU-now']) expect(has(there, id), id).toBe(true);
      await expect(page.locator('#sr [data-instead]')).toHaveText(`この階にはシーン「${name}」がないので、「入口」を出しています。`);
      if (compare) expect(await now(page)).toEqual({ colour: 'oak', duct: 'now', above: 'show' });
      await scene(page, '入口'); expect(await visible(page)).toEqual(there); expect((await gw(page, () => window.__gw.review.view())).at).toBe(view.at);
      const again = await gw(page, () => window.__gw.review.view()); again.eye.forEach((x, i) => expect(x).toBeCloseTo(view.eye[i], 3)); // and looked at from there
      await expect(page.locator('#sr [data-instead]')).toHaveCount(0);
      await floor(page, '2F'); expect(await pressed(page)).toEqual(['入口']);
    }
    expect(errors).toEqual([]);
  });
}

test('as exported stays as exported, and a scene that is only a place leaves what is visible', async ({ page }) => {
  const errors = await open(page); await floor(page, '2F'); await floor(page, '1F');
  expect((await gw(page, () => window.__gw.review.view())).at).toBe(0); expect(await pressed(page)).toEqual(['元の表示']);
  await floor(page, '2F'); await scene(page, '室内 経路1'); await scene(page, '視点だけ');
  await floor(page, '1F'); expect(await pressed(page)).toEqual(['視点だけ']); expect(ducts(await visible(page), '1F')).toEqual(['r1']); expect(await now(page)).toMatchObject({ duct: 'r1' });
  expect(errors).toEqual([]);
});

test('what was chosen by hand stays chosen, by the scene of the same name and by the first one', async ({ page }) => {
  const errors = await open(page); await floor(page, '2F');
  for (const [name, then] of [['室内', '室内'], ['鳥瞰', '入口']]) {
    await scene(page, name); await key(page, 'compare:above:show').click(); await key(page, 'compare:duct:r2').click(); await key(page, 'compare:colour:blue').click();
    await floor(page, '1F'); expect(await pressed(page)).toEqual([then]);
    expect(await now(page)).toEqual({ colour: 'blue', duct: 'r2', above: 'show' }); let there = await visible(page); expect(ducts(there, '1F')).toEqual(['r2']); expect(has(there, 'CE')).toBe(true);
    await key(page, 'compare-back').click(); expect(await now(page)).toEqual({ colour: 'oak', duct: 'now', above: 'show' }); there = await visible(page); expect(ducts(there, '1F')).toEqual(['now']);
    await floor(page, '2F');
  }
  expect(errors).toEqual([]);
});

test('walking: the other floor shows the scene of the same name, one walks on, and stands on a floor', async ({ page }) => {
  const errors = await open(page); await floor(page, '2F'); await scene(page, '室内 経路1');
  await button(page, '中を歩く').click(); await floor(page, '1F');
  expect(await gw(page, () => window.__gw.review.state().walking)).toBe(true); expect(await pressed(page)).toEqual(['室内 経路1']); expect(ducts(await visible(page), '1F')).toEqual(['r1']);
  expect(Math.abs((await gw(page, () => window.__gw.eyeWorld()))[1] - 1.5)).toBeLessThan(0.05);
  await floor(page, '2F'); await scene(page, '鳥瞰'); await button(page, '中を歩く').click(); await floor(page, '1F');
  expect(await gw(page, () => window.__gw.review.state().walking)).toBe(true); expect(ducts(await visible(page), '1F')).toEqual(['now']);
  await key(page, 'compare:duct:r2').click(); expect(ducts(await visible(page), '1F')).toEqual(['r2']); expect(errors).toEqual([]);
});

for (const compare of [true, false]) {
  test(`two floors together: each shows its own scene of that name, ${compare ? 'with options' : 'files without options'}`, async ({ page }) => {
    const errors = await open(page, { compare });
    for (const first of ['2F', '1F']) {
      await floor(page, first); await scene(page, '室内 経路1'); await button(page, '全階を表示').click(); await settled(page);
      expect(await gw(page, () => window.__gw.review.state().levels.sort())).toEqual(['1F', '2F']); expect(await pressed(page)).toEqual(['室内 経路1']);
      const both = async (one, two) => { const ids = await visible(page); expect(ducts(ids, '1F')).toEqual([one]); expect(ducts(ids, '2F')).toEqual([two]); for (const l of ['1F', '2F']) expect(ids).toContain(`CE-${l}`); };
      await both('r1', 'r1');
      await gw(page, () => window.__gw.review.scene(window.__gw.review.scenes().findIndex((s) => s.name === '室内'))); await settled(page);
      if ((await gw(page, () => window.__gw.review.state().levels)).length === 1) { await button(page, '全階を表示').click(); await settled(page); }
      await both('now', 'now');
      if (compare) {
        await key(page, 'compare:duct:r2').click(); await both('r2', 'r2'); await key(page, 'compare:above:hide').click();
        const ids = await visible(page); expect(ids.filter((x) => /^(CE|DU)/.test(x))).toEqual([]); await key(page, 'compare-back').click(); await both('now', 'now');
      }
    }
    expect(errors).toEqual([]);
  });
}

test('two floors together: a scene that only one has shows the first one of the other, options as the panel says', async ({ page }) => {
  const errors = await open(page); await floor(page, '2F'); await scene(page, '室内 青'); await button(page, '全階を表示').click(); await settled(page);
  expect(await pressed(page)).toEqual(['室内 青']); expect(await now(page)).toMatchObject({ colour: 'blue', duct: 'now', above: 'show' });
  const ids = await visible(page); for (const l of ['1F', '2F']) for (const id of ['CE', 'FL', 'TB1', 'DU-now']) expect(ids).toContain(`${id}-${l}`);
  const colours = await gw(page, () => [...new Set(window.__gw.review.nodes().filter((n) => n.ids[0].startsWith('TB')).map((n) => n.color))]);
  expect(colours).toHaveLength(1); expect(errors).toEqual([]);
});

test('floors that list the same scenes keep the number, also where two have one name', async ({ page }) => {
  const twice = UPPER.map((v) => (v.name === '室内 経路1' ? { ...v, name: '室内' } : v));
  const errors = await open(page, { lower: twice, upper: twice }); await floor(page, '2F');
  await gw(page, () => window.__gw.review.scene(4)); await settled(page); expect(ducts(await visible(page), '2F')).toEqual(['r1']);
  await floor(page, '1F'); expect(await gw(page, () => window.__gw.review.view().scene)).toBe(4); expect(ducts(await visible(page), '1F')).toEqual(['r1']); expect(errors).toEqual([]);
});

test('the second of a name where the other floor has one of it: that one', async ({ page }) => {
  const upper = UPPER.map((v) => (v.name === '室内 経路1' ? { ...v, name: '室内' } : v));
  const errors = await open(page, { upper }); await floor(page, '2F'); await gw(page, () => window.__gw.review.scene(4)); await settled(page);
  await floor(page, '1F'); expect(await pressed(page)).toEqual(['室内']); await expect(page.locator('#sr [data-instead]')).toHaveCount(0); expect(errors).toEqual([]);
});

test('a scene that is only a place on one floor, or is missing there: the button, the panel and the picture agree', async ({ page }) => {
  const [as, ...list] = lib.VIEWS; const place = list.find((v) => v.only); const v = Object.fromEntries(list.map((x) => [x.name, x])); const note = page.locator('#sr [data-instead]');
  const upper = [as, v['室内 経路1'], v['室内'], { ...place, name: '奥から' }, { ...place, name: '手前から' }];
  const lower = [as, v['平面'], { ...place, name: '室内' }, { ...v['室内 経路1'], name: '奥から' }, v['室内 経路1']];
  const errors = await open(page, { upper, lower }); await floor(page, '2F');
  await scene(page, '室内'); await floor(page, '1F'); // only a place here
  expect(await pressed(page)).toEqual(['室内']); await expect(note).toHaveText('この階のシーン「室内」は視点だけなので、見え方は「平面」です。'); expect(has(await visible(page), 'CE')).toBe(false); expect(await now(page)).toMatchObject({ above: 'hide' });
  await floor(page, '2F'); await scene(page, '元の表示'); await scene(page, '奥から'); await floor(page, '1F'); // more than a place here
  expect(await pressed(page)).toEqual(['奥から']); await expect(note).toHaveCount(0); expect(ducts(await visible(page), '1F')).toEqual(['r1']); expect(await now(page)).toMatchObject({ duct: 'r1' });
  await floor(page, '2F'); await scene(page, '室内 経路1'); await scene(page, '手前から'); await floor(page, '1F'); // not here: what is visible stays
  expect(await pressed(page)).toEqual(['室内 経路1']); await expect(note).toHaveText('この階にはシーン「手前から」がないので、「室内 経路1」を出しています。'); expect(ducts(await visible(page), '1F')).toEqual(['r1']);
  await floor(page, '2F'); await scene(page, '室内'); await scene(page, '手前から'); await floor(page, '1F'); // neither: the one that was pressed is named
  expect(await pressed(page)).toEqual(['平面']); await expect(note).toHaveText('この階にはシーン「手前から」がないので、「平面」を出しています。');
  expect(errors).toEqual([]);
});

test('no scene of its own to fall back on: as exported, never an empty floor', async ({ page }) => {
  const change = (j) => { for (const s of j.scenes[0].extras.shc.scenes) if (j.scenes[0].extras.shc.level === '1F') s.levels = ['2F']; };
  const errors = await open(page, { change }); await floor(page, '2F'); await scene(page, '鳥瞰'); await floor(page, '1F');
  expect(await pressed(page)).toEqual(['元の表示']); await expect(page.locator('#sr [data-instead]')).toHaveText('この階にはシーン「鳥瞰」がないので、「元の表示」を出しています。'); expect(has(await visible(page), 'FL')).toBe(true); expect(errors).toEqual([]);
});

test('two floors together: it is said when one lacks the scene, and when their options were not made together', async ({ page }) => {
  const [as, ...list] = lib.VIEWS; const v = Object.fromEntries(list.map((x) => [x.name, x]));
  const lower = [as, { ...v['室内'], duct: 'r2' }, v['室内 経路1']]; const upper = [as, { ...v['室内'], duct: 'r1', opening: 'closed' }, v['平面']];
  const errors = await open(page, { lower, upper }); const clash = page.locator('#sr .sr-warn', { hasText: '用意されていない組み合わせになっています。' });
  await scene(page, '室内'); await button(page, '全階を表示').click(); await settled(page);
  await expect(clash).toHaveCount(1); await expect(page.locator('#sr [data-instead]')).toHaveCount(0); const ids = await visible(page);
  const said = await now(page); expect(said).toMatchObject({ duct: 'r2', opening: 'closed' }); expect(ducts(ids, '1F')).toEqual(['r2']); expect(ducts(ids, '2F')).toEqual(['r2']);
  await key(page, 'compare:duct:now').click(); await expect(clash).toHaveCount(0);
  await gw(page, () => window.__gw.review.scene(1)); await settled(page); if ((await gw(page, () => window.__gw.review.state().levels)).length === 1) { await button(page, '全階を表示').click(); await settled(page); }
  await expect(page.locator('#sr [data-instead="2F"]')).toHaveText('2Fにはシーン「室内 経路1」がないので、「室内」を出しています。'); expect(errors).toEqual([]);
});
