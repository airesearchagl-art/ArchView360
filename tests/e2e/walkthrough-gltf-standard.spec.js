// A plain glb (SketchUp's own export: no baked light, no skp-html-converter mark)
// in the shape review of the glTF walkthrough page.
//
// The files are made here by tests/fixtures/make-standard-glb.mjs, a stand-in for
// SketchUp's exporter, from a fictional two-storey house. Not real project data,
// and not proof that every version of SketchUp writes the same.
const { test, expect } = require('@playwright/test');
const path = require('path');

const FX = (n) => path.join(__dirname, '..', 'fixtures', n);
const at = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

let lib; let house;
test.beforeAll(async () => {
  lib = await import('../fixtures/make-standard-glb.mjs');
  const part = (faces, children = []) => ({ kind: 'group', faces, children });
  const definitions = { 床版: part(lib.box(0, 0, 0, 8000, 6000, 200)), 柱: part(lib.box(0, 0, 0, 300, 300, 3000)), 壁: part(lib.box(0, 0, 0, 8000, 150, 3000)),
    枠: part(lib.box(0, 0, 0, 1000, 60, 60)), ガラス: part(lib.box(0, 0, 60, 1000, 10, 1000)), 窓: part([], [{ def: '枠', name: '枠', matrix: at(0, 0, 0), material: 'アルミ' }, { def: 'ガラス', name: 'ガラス', matrix: at(0, 25, 0), material: 'ガラス' }]) };
  const instances = [0, 3200, 6400].map((z) => ({ def: '床版', name: '床', matrix: at(0, 0, z - 200), material: 'コンクリート' }));
  for (const z of [0, 3200]) {
    for (const [x, y] of [[300, 300], [7400, 300], [300, 5400], [7400, 5400]]) instances.push({ def: '柱', name: '柱', matrix: at(x, y, z), material: 'コンクリート' });
    instances.push({ def: '壁', name: '壁', matrix: at(0, 0, z), material: 'ボード' }, { def: '壁', name: '壁', matrix: at(0, 5850, z), material: 'ボード' }, { def: '窓', name: '窓', matrix: at(3000, -100, z + 800) });
  }
  house = { definitions, instances, materials: { コンクリート: [176, 176, 172, 1], ボード: [240, 238, 230, 1], アルミ: [120, 128, 136, 1], ガラス: [150, 200, 220, 0.4] } };
});
const file = (name, options) => ({ name, mimeType: 'model/gltf-binary', buffer: lib.standardGlb(house, options) });

async function start(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/walkthrough-gltf.html');
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  return errors;
}
const settled = (page) => page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 20000 });
async function open(page, files) {
  await page.evaluate(() => { window.__gw.loaded = false; });
  await page.setInputFiles('#gw-input', files);
  await settled(page);
}
const state = (page) => page.evaluate(() => ({ kind: window.__gw.kind, error: window.__gw.error, unlit: window.__gw.unlitConverted, ...window.__gw.review.state() }));

test('SketchUp glb opens in shape review, divided into floors by height', async ({ page }) => {
  const errors = await start(page);
  await open(page, file('house.glb'));
  const s = await state(page);
  expect(s).toMatchObject({ kind: 'standard', error: null, unlit: 0, on: true, levels: ['1F', '2F', 'RF'] });
  await expect(page.getByLabel('階の高さ')).toHaveValue('1F=0, 2F=3200, RF=6400');
  await expect(page.locator('#sr label', { hasText: '柱' })).toContainText('8');
  await page.locator('#gw-floors button', { hasText: '2F' }).click();
  await page.waitForFunction(() => window.__gw.loaded && !window.__gw.loading && window.__gw.currentFloor === '2F');
  expect((await state(page)).levels).toEqual(['2F']);
  expect(errors).toEqual([]);
});

test('both ways SketchUp may write it give the same members and sizes', async ({ page }) => {
  await start(page);
  const seen = [];
  for (const o of [{}, { holder: false, specGloss: false }]) {
    await open(page, file('house.glb', o));
    seen.push(await page.evaluate(() => window.__gw.review.members().map((m) => [m.id, m.category, m.level, m.bbox_mm])));
  }
  expect(seen[0]).toEqual(seen[1]);
  expect(seen[0].find((m) => m[0] === '柱（1）')[3]).toEqual([[300, 300, 0], [600, 600, 3000]].map((p) => p.map((v) => expect.closeTo(v, 2))));
});

test('floor heights and grouping can be changed', async ({ page }) => {
  await start(page);
  await open(page, file('house.glb'));
  await page.getByLabel('階の高さ').fill('下=0, 上=3200');
  await page.getByRole('button', { name: 'この高さで分ける' }).click();
  await expect(page.locator('#gw-floors button')).toHaveText(['下', '上']);
  await settled(page);
  await page.getByLabel('部位の分け方').selectOption('material');
  await settled(page);
  await expect(page.locator('#sr label', { hasText: 'ガラス' })).toBeVisible();
});

test('picking a part, then the group around it; section faces are closed', async ({ page }) => {
  await start(page);
  await open(page, file('house.glb'));
  const hit = await page.evaluate(() => window.__gw.review.ray([3500, -5000, 1400], [3500, 0, 1400]));
  expect(hit.id).toContain('ガラス');
  await page.locator('#sr').getByRole('button', { name: '窓', exact: true }).click();
  await expect(page.locator('#sr dl').first()).toContainText('中の部材2');
  const cut = await page.evaluate(() => { const r = window.__gw.review; r.set({ section: [null, null, 1000] }); return r.caps()[2]; });
  expect(cut.open).toEqual([]);
  expect(cut.faces.filter((f) => f.id.startsWith('柱')).map((f) => Math.round(f.area / 100))).toEqual([900, 900, 900, 900]);
});

test('a picked group lights up only what is shown of it', async ({ page }) => {
  const errors = await start(page);
  await open(page, file('house.glb'));
  await page.getByLabel('部位の分け方').selectOption('material');
  await settled(page);
  await page.evaluate(() => window.__gw.review.ray([3500, -5000, 1400], [3500, 0, 1400]));
  await page.locator('#sr').getByRole('button', { name: '窓', exact: true }).click();
  const lit = () => page.evaluate(() => window.__gw.review.boxes().length);
  expect(await lit()).toBe(2);
  await page.locator('#sr label', { hasText: 'ガラス' }).locator('input').uncheck();
  expect(await lit()).toBe(1);
  await expect(page.locator('#sr [data-off]')).toContainText('部位「ガラス」を隠しているので、その部材は');
  await page.getByRole('button', { name: 'すべて隠す' }).click();
  expect(await lit()).toBe(0);
  await page.getByRole('button', { name: 'すべて表示' }).click();
  expect(await lit()).toBe(2);
  expect(errors).toEqual([]);
});

test('開き方: the baked walkthrough stays the default for other files and can be chosen for any', async ({ page }) => {
  await start(page);
  await open(page, FX('tiny-room.glb'));
  expect(await state(page)).toMatchObject({ kind: 'baked', on: false, unlit: 3 });
  const choose = async (v) => { await page.evaluate(() => { window.__gw.loaded = false; }); await page.getByLabel('開き方').selectOption(v); await settled(page); };
  await choose('shape');
  expect(await state(page)).toMatchObject({ kind: 'standard', on: true, unlit: 0 });
  await choose('baked');
  await open(page, file('house.glb'));
  expect(await state(page)).toMatchObject({ kind: 'baked', on: false });
  await choose('shape');
  await open(page, FX('tiny-room-meshopt.glb')); // compressed: not for this reader, opens as before
  expect(await state(page)).toMatchObject({ kind: 'baked', on: false, error: null });
  await expect(page.locator('#gw-msg')).toContainText('圧縮');
});

// Glass made of a picture that is half clear everywhere (stripes of 24 % and 51 %), and a
// punched panel. Seen on Quest 3: such glass was solid in the shape review, and thin blue
// stripes with holes between them in the baked mode, as when the file says "MASK".
for (const mode of ['MASK', 'BLEND', null]) {
  test(`a half clear picture is glass in both modes, whatever the file calls it (${mode || 'nothing'})`, async ({ page }) => {
    const errors = await start(page);
    const pictured = { ...house, textures: { ガラス: { file: 'glass', size_mm: [200, 200] }, ボード: { file: 'punched', size_mm: [100, 100] }, コンクリート: { file: 'tile', size_mm: [600, 600] } },
      materials: { ...house.materials, ガラス: [150, 200, 220, 1] } };
    const images = { glass: lib.png(64, 64, (x) => [150, 200, 220, (x >> 2) % 2 ? 130 : 60]), punched: lib.png(64, 64, (x, y) => [240, 238, 230, (x % 32 - 16) ** 2 + (y % 32 - 16) ** 2 < 100 ? 0 : 255]), tile: lib.png(8, 8, () => [176, 176, 172, 255]) };
    const glb = { name: 'house.glb', mimeType: 'model/gltf-binary', buffer: lib.standardGlb(pictured, { images, fallback: true, alphaMode: (n) => (n === 'ガラス' || n === 'ボード' ? mode : null) }) };
    const looks = () => page.evaluate(() => window.__gw.looks().filter((m) => m.picture).map((m) => [m.transparent, m.depthWrite]).sort().map(String));
    await open(page, glb);
    expect((await state(page)).kind).toBe('standard');
    expect(await looks()).toEqual(['false,true', 'true,false', 'true,true']); // tile, glass, punched panel
    await page.locator('#gw-mode').selectOption('baked');
    await page.waitForFunction(() => window.__gw.loaded && !window.__gw.loading && window.__gw.kind === 'baked');
    const baked = await page.evaluate(() => window.__gw.looks().filter((m) => m.picture));
    expect(baked.filter((m) => m.transparent && !m.depthWrite && m.alphaTest === 0).length).toBeGreaterThan(0); // glass
    expect(baked.filter((m) => !m.transparent && m.alphaTest === 0).length).toBeGreaterThan(0); // tile
    if (mode !== 'BLEND') expect(baked.filter((m) => !m.transparent && m.alphaTest === 0.5).length).toBeGreaterThan(0); // holes stay cut out
    expect(errors).toEqual([]);
  });
}

// SketchUp 26.2 leaves the writing to an exporter that names itself "SimLab GLTF" and never says
// SketchUp. Such a file opened in the baked mode, and its glass was left as the file says ("MASK").
test('the form SketchUp 26.2 writes ("SimLab GLTF") opens in shape review, with the same members and clear glass', async ({ page }) => {
  const errors = await start(page);
  const made = { ...house, definitions: { ...house.definitions, 壁: { ...house.definitions.壁, faces: house.definitions.壁.faces.map((f, i) => (i === 2 ? { ...f, material: 'タイル' } : f)) } },
    textures: { ガラス: { file: 'glass', size_mm: [200, 200] } }, materials: { ...house.materials, ガラス: [150, 200, 220, 1], タイル: [190, 120, 90, 1] } };
  const images = { glass: lib.png(64, 64, (x) => [150, 200, 220, (x >> 2) % 2 ? 130 : 60]) };
  const glb = (options) => ({ name: 'house.glb', mimeType: 'model/gltf-binary', buffer: lib.standardGlb(made, { images, ...options }) });
  const members = () => page.evaluate(() => window.__gw.review.members().map((m) => JSON.stringify([m.category, m.level, m.bbox_mm.flat().map((v) => Math.round(v))])).sort());
  await open(page, glb({}));
  const before = { members: await members(), levels: (await state(page)).levels };
  await open(page, glb({ simlab: true }));
  expect(await state(page)).toMatchObject({ kind: 'standard', error: null, on: true, levels: before.levels });
  expect(await members()).toEqual(before.members);
  await expect(page.locator('#sr')).not.toContainText(/Geom3D|Assembly/);
  const glass = () => page.evaluate(() => window.__gw.looks().filter((m) => m.picture).map((m) => [m.transparent, m.depthWrite, m.alphaTest]));
  expect((await glass()).every(([clear, depth]) => clear && !depth)).toBe(true);
  await page.locator('#gw-mode').selectOption('baked');
  await page.waitForFunction(() => window.__gw.loaded && !window.__gw.loading && window.__gw.kind === 'baked');
  const baked = await glass();
  expect(baked.length).toBeGreaterThan(0);
  expect(baked.every(([clear, depth, cut]) => clear && !depth && cut === 0)).toBe(true);
  expect(errors).toEqual([]);
});

test('VR panel: with the whole building shown, each floor button takes the wearer to that floor', async ({ page }) => {
  const errors = await start(page);
  await open(page, file('house.glb'));
  const visit = (label) => page.evaluate(async (l) => {
    const { sim } = window.__gw; const dt = 1 / 72; const head = { position: [0, 1.7, 0] };
    for (let i = 0; i < 12; i++) sim.step(dt, { head });
    const eye = window.__gw.eyeWorld(); const ray = { origin: eye, dir: sim.panelButton(l).map((v, i) => v - eye[i]) };
    const { hover } = sim.step(dt, { head, right: { ray } });
    sim.step(dt, { head, right: { ray, trigger: true } }); sim.step(dt, { head });
    while (window.__gw.loading) await new Promise((r) => setTimeout(r, 20));
    for (let i = 0; i < 12; i++) sim.step(dt, { head });
    return { hover, y: Math.round(window.__gw.pose().y * 1000), eye: Math.round(window.__gw.eyeHeight() * 1000), now: window.__gw.currentFloor, shown: window.__gw.review.state().levels };
  }, label);
  await page.evaluate(() => window.__gw.sim.begin());
  for (const [label, y] of [['2F', 3200], ['RF', 6400], ['1F', 0], ['RF', 6400]]) expect(await visit(label)).toEqual({ hover: label, y, eye: 1500, now: label, shown: ['1F', '2F', 'RF'] });
  await page.evaluate(() => window.__gw.sim.end());
  expect(errors).toEqual([]);
});
