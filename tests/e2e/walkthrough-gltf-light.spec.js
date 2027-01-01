// Shape review mode of the glTF walkthrough page: how bright and in which colour a room is drawn.
// Fixture: tests/fixtures/make-light-glb.mjs, a fictional room with patches of colour, made in memory.
// Everything here is drawn by the processor, so a quarter of the points, and time enough.
const { test, expect } = require('@playwright/test');

let lib;
test.beforeAll(async () => { lib = await import('../fixtures/make-light-glb.mjs'); });
test.setTimeout(120000);
test.use({ deviceScaleFactor: 0.5, viewport: { width: 1000, height: 600 } });

const settled = (page) => page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 20000 });
const button = (page, name) => page.locator('#sr').getByRole('button', { name, exact: true });
async function open(page, { query = '', ...options } = {}) {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`/walkthrough-gltf.html${query}`); await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  await page.evaluate(() => { window.__gw.review.slow.ms = 1e9; }); // never fast enough here
  await page.setInputFiles('#gw-input', { name: 'light_1F.glb', mimeType: 'model/gltf-binary', buffer: lib.lightGlb(options) }); await settled(page);
  return errors;
}
const frames = (page, n = 4) => page.evaluate((k) => new Promise((done) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : done()); f(); }), n);
async function seenAt(page) { // where a point (mm) is on the page, from outside
  const { matrix, projection } = await page.evaluate(() => window.__gw.review.view());
  return (p) => { const w = [p[0] / 1000 - matrix[12], p[2] / 1000 - matrix[13], -p[1] / 1000 - matrix[14]]; const v = [0, 1, 2].map((k) => matrix[k * 4] * w[0] + matrix[k * 4 + 1] * w[1] + matrix[k * 4 + 2] * w[2]); return [((projection[0] * v[0] + projection[8] * v[2]) / -v[2] + 1) * 500, (1 - (projection[5] * v[1] + projection[9] * v[2]) / -v[2]) * 300]; };
}
// Look from a scene, and walk from there when asked to. -> where a point (mm) is on the page
async function look(page, name, quality = null) {
  await page.evaluate(() => window.__gw.review.set({ walking: false })); await page.locator('#gw-scenes').getByRole('button', { name, exact: true }).click(); await settled(page); await frames(page);
  const at = await seenAt(page);
  if (quality) { await button(page, 'この視点から歩く').click(); await button(page, quality).click(); await frames(page, 6); }
  return at;
}
async function colours(page, points) { // of 3 x 3 points round each, in the middle
  const { PNG } = require('playwright-core/lib/utilsBundle'); const p = PNG.sync.read(await page.screenshot()); const k = p.width / 1000;
  return points.map(([x, y]) => [0, 1, 2].map((c) => { const l = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) l.push(p.data[((Math.round(y * k) + j) * p.width + Math.round(x * k) + i) * 4 + c]); return l.sort((a, b) => a - b)[4]; }));
}
const middle = async (page, id) => page.evaluate((m) => { const [a, b] = window.__gw.review.members().find((q) => q.id === m).bbox_mm; return a.map((v, i) => (v + b[i]) / 2); }, id);
async function patches(page, face, quality) {
  const at = await look(page, face, quality); const points = []; for (let i = 0; i < 6; i++) points.push(at(await middle(page, lib.FACES[face] + i)));
  return colours(page, points);
}
const rgb = (h) => [h >> 16, (h >> 8) & 255, h & 255];
const linear = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const shown = (l) => Math.round(255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055));
const sum = (c) => c[0] + c[1] + c[2];

test('色の確認: every colour is the one of the file, whichever way it faces and however fine the room is drawn', async ({ page }) => {
  const errors = await open(page); const say = button(page, '色の確認');
  const exact = async (face, quality) => { const seen = await patches(page, face, quality); seen.forEach((c, i) => c.forEach((v, k) => expect(Math.abs(v - rgb(lib.PATCHES[i])[k]), `${face} ${i} ${c}`).toBeLessThanOrEqual(1))); };
  await say.click(); await expect(say).toHaveAttribute('aria-pressed', 'true');
  for (const face of Object.keys(lib.FACES)) await exact(face);
  await exact('西の壁', '高精細'); expect((await page.evaluate(() => window.__gw.review.quality())).now).toBe('light'); // chosen, but not now
  await say.click(); await expect.poll(async () => (await page.evaluate(() => window.__gw.review.quality())).now).toBe('high');
  await button(page, '軽量').click(); await frames(page);
  expect((await patches(page, '西の壁'))[0]).not.toEqual(rgb(lib.PATCHES[0]));
  await say.click(); await page.evaluate(() => window.__gw.review.section(2, 2900)); await frames(page); await page.evaluate(() => window.__gw.review.section(2, null)); await say.click(); // a cut in between
  const at = await look(page, '照明'); const lamp = [at(await middle(page, 'LF'))]; const lit = (await colours(page, lamp))[0]; await say.click(); await frames(page); const plain = (await colours(page, lamp))[0];
  expect(sum(lit)).toBeGreaterThan(sum(plain)); plain.forEach((v) => expect(Math.abs(v - 231)).toBeLessThanOrEqual(1)); // what the face is painted with
  // another file that cannot be read: the room stays, lit, and the button is free again
  await page.evaluate(() => { window.__gw.loaded = false; File.prototype.arrayBuffer = () => Promise.reject(new Error('moved away')); });
  await page.setInputFiles('#gw-input', { name: 'gone.glb', mimeType: 'model/gltf-binary', buffer: lib.lightGlb({ marked: false }) }); await settled(page); await frames(page);
  await expect(say).toHaveAttribute('aria-pressed', 'false'); expect((await colours(page, lamp))[0]).toEqual(lit);
  expect(await page.evaluate(() => window.__gw.review.find('N0'))).toBe(true); await frames(page); // one of the patches that came without normals
  expect(errors).toEqual([]);
});

test('the light of the room: a white ceiling is light, no colour is bent, nothing burns out', async ({ page }) => {
  const errors = await open(page);
  for (const [quality, faces] of [[null, Object.keys(lib.FACES)], ['標準', ['天井']], ['高精細', Object.keys(lib.FACES)]]) for (const face of faces) {
    const seen = await patches(page, face, quality); const name = `${quality} ${face} ${JSON.stringify(seen)}`; const light = linear(seen[1][1]) / linear(rgb(lib.PATCHES[1])[1]); // on the grey one
    expect(light, name).toBeGreaterThan(0.6); expect(light, name).toBeLessThan(1.15);
    seen.forEach((c, i) => c.forEach((v, k) => { expect(Math.abs(v - shown(light * linear(rgb(lib.PATCHES[i])[k]))), name).toBeLessThanOrEqual(8); expect(v, name).toBeLessThan(250); })); // the others as much
  }
  expect(errors).toEqual([]);
});

test('a lamp shines in every way of drawing; a little of it spreads in the finest', async ({ page }) => {
  const beside = {}; for (const strength of [null, 1, 4]) {
    const errors = await open(page, { strength });
    for (const quality of strength === 1 ? [null, '標準', '高精細'] : [null, '高精細']) {
      const at = await look(page, '照明', quality); if (quality) await frames(page, 4); const c = (await colours(page, [at(await middle(page, 'LF'))]))[0];
      if (strength === null) expect(Math.min(...c)).toBeLessThan(234); else expect(Math.min(...c), `${strength} ${quality} ${c}`).toBeGreaterThan(235);
      if (strength && quality) { expect(c[0], `${c}`).toBeLessThan(255); expect(c[0] - c[2], `${c}`).toBeGreaterThan(4); } // eased, not cut off: still a warm white
      if (quality === '高精細') [beside[strength ?? 0]] = await colours(page, [at([4800, 2900, 3000])]); // the ceiling next to it
      const q = await page.evaluate(() => window.__gw.review.quality()); expect(q.lamps).toBe(quality === '高精細' && strength !== null ? 1 : 0);
    }
    expect(errors).toEqual([]);
  }
  expect(sum(beside[1]), JSON.stringify(beside)).toBeGreaterThan(sum(beside[0]) + 5);
});

test('a plain glb: its lamps shine too, also after it was divided anew', async ({ page }) => {
  await open(page); await page.setInputFiles('#gw-input', { name: 'plain.glb', mimeType: 'model/gltf-binary', buffer: lib.lightGlb({ strength: 4, marked: false, picture: true }) }); await settled(page);
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && /detached|texSubImage/.test(m.text())) errors.push(m.text()); });
  await page.evaluate(() => { window.__gw.loaded = false; }); await page.getByLabel('開き方').selectOption('shape'); await settled(page); await frames(page);
  expect(await page.evaluate(() => [window.__gw.kind, window.__gw.looks().filter((m) => m.shines).map((m) => [m.shines, m.picture])])).toEqual(['standard', [[4, true]]]);
  const seen = async () => { await page.evaluate(() => { const { orbit } = window.__gw.review; Object.assign(orbit, { dist: 2, yaw: 0, pitch: -1.4 }); orbit.target.set(4.8, 2.95, -3.05); window.__gw.review.place(); }); await frames(page); const at = await seenAt(page); return (await colours(page, [at([4800, 3050, 2950])]))[0]; };
  const first = await seen(); expect(first[0] - first[2], `${first}`).toBeGreaterThan(60); // the colour of the picture
  await page.getByLabel('階の高さ').fill('下=0, 上=2900'); await page.evaluate(() => { window.__gw.loaded = false; }); await page.getByRole('button', { name: 'この高さで分ける' }).click(); await expect(page.locator('#gw-floors button')).toHaveText(['下', '上']); await settled(page);
  for (const floor of ['下', '上']) { await page.evaluate(() => { window.__gw.loaded = false; }); await page.locator('#gw-floors').getByRole('button', { name: floor, exact: true }).click(); await settled(page); }
  expect(await seen()).toEqual(first); expect(errors).toEqual([]);
});

test('高精細: next to a large face that shines, colours stay', async ({ page }) => {
  await open(page, { ceiling: true }); const wall = {}; for (const quality of ['標準', '高精細']) wall[quality] = await patches(page, '天井', quality);
  wall['高精細'].forEach((c, i) => c.forEach((v, k) => expect(v - wall['標準'][i][k], JSON.stringify(wall)).toBeLessThan(75)));
  expect(Math.max(...wall['高精細'][4]), JSON.stringify(wall)).toBeLessThan(190);
});

test('the finer ways: a soft shadow under the table, no outlines until someone asks; all of it gone afterwards', async ({ page }) => {
  const errors = await open(page); const lines = page.getByLabel('輪郭線'); await expect(lines).toBeChecked();
  const q = () => page.evaluate(() => window.__gw.review.quality());
  const spots = [[4800, 1400, 0], [4800, 2250, 0]]; const light = async () => { const at = await look(page, '机'); return colours(page, spots.map(at)); }; const first = await light(); expect(first[0]).toEqual(first[1]);
  for (const [quality, size] of [['標準', 1024], ['高精細', 1024]]) {
    const at = await look(page, '机', quality); const [under, beside] = await colours(page, spots.map(at));
    expect(sum(under), `${quality} ${under} ${beside}`).toBeLessThan(sum(beside) * 0.93); expect(sum(under)).toBeGreaterThan(sum(beside) * 0.5);
    expect((await q()).shadow).toBe(size); await expect(lines).not.toBeChecked();
    if (quality === '標準') { // the table goes, and its shadow with it
      await page.evaluate(() => window.__gw.review.set({ hidden: ['家具'] })); await frames(page, 6); const [free, far] = await colours(page, spots.map(at)); expect(Math.abs(free[0] - far[0]), `${free} ${far}`).toBeLessThanOrEqual(2);
      await page.evaluate(() => window.__gw.review.set({ hidden: [] }));
    }
  }
  { // shades where two walls meet, none in the middle of one
    const at = await look(page, '天井', '高精細'); const [corner, open1] = await colours(page, [at([2700, 5960, 3000]), at([2700, 4700, 3000])]); expect(sum(corner), `${corner} ${open1}`).toBeLessThan(sum(open1) * 0.85);
  }
  await lines.check(); await button(page, '標準').click(); await expect(lines).toBeChecked(); // said by hand: stays
  await button(page, '軽量').click(); await frames(page); expect(await q()).toMatchObject({ now: 'light', shadow: 0, targets: 0, lamps: 0 }); await expect(lines).toBeChecked();
  expect(await light()).toEqual(first); // lit as it was
  expect(errors).toEqual([]);
});

test('色の確認 is left out by ?off=colours', async ({ page }) => {
  await open(page, { query: '?off=colours' }); await expect(button(page, '中を歩く')).toBeVisible(); await expect(button(page, '色の確認')).toHaveCount(0);
});
