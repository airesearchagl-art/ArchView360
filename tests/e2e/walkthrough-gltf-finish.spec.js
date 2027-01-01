// Shape review mode of the glTF walkthrough page: the details of a room that is drawn finer.
// Fixture: tests/fixtures/make-finish-glb.mjs, a fictional room, made in memory.
// Everything here is drawn by the processor, so a quarter of the points, and time enough.
const { test, expect } = require('@playwright/test');

let lib;
test.beforeAll(async () => { lib = await import('../fixtures/make-finish-glb.mjs'); });
test.setTimeout(120000);
test.use({ deviceScaleFactor: 0.5, viewport: { width: 1000, height: 600 } });

const settled = (page) => page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 20000 });
const button = (page, name) => page.locator('#sr').getByRole('button', { name, exact: true });
const frames = (page, n = 4) => page.evaluate((k) => new Promise((done) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : done()); f(); }), n);
async function open(page) {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/walkthrough-gltf.html'); await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  await page.evaluate(() => { window.__gw.review.slow.ms = 1e9; }); // never fast enough here
  await page.setInputFiles('#gw-input', { name: 'finish_1F.glb', mimeType: 'model/gltf-binary', buffer: lib.finishGlb() }); await settled(page);
  return errors;
}
// Look from a scene, and walk from there when asked to. -> the picture, and where a point (mm) is in it
async function look(page, name, quality = null) {
  await page.evaluate(() => window.__gw.review.set({ walking: false })); await page.locator('#gw-scenes').getByRole('button', { name, exact: true }).click(); await settled(page); await frames(page);
  const { matrix, projection } = await page.evaluate(() => window.__gw.review.view());
  if (quality) { await button(page, 'この視点から歩く').click(); await button(page, quality).click(); await frames(page, 6); }
  const { PNG } = require('playwright-core/lib/utilsBundle'); const p = PNG.sync.read(await page.screenshot()); const k = p.width / 1000;
  const to = (q) => { const w = [q[0] / 1000 - matrix[12], q[2] / 1000 - matrix[13], -q[1] / 1000 - matrix[14]]; const v = [0, 1, 2].map((c) => matrix[c * 4] * w[0] + matrix[c * 4 + 1] * w[1] + matrix[c * 4 + 2] * w[2]); return [((projection[0] * v[0] + projection[8] * v[2]) / -v[2] + 1) * 500 * k, (1 - (projection[5] * v[1] + projection[9] * v[2]) / -v[2]) * 300 * k]; };
  const px = (x, y) => [0, 1, 2].map((c) => p.data[(Math.floor(y) * p.width + Math.floor(x)) * 4 + c]); const sum = (x, y) => px(x, y).reduce((s, v) => s + v, 0);
  return { to, px, sum, of: (q) => px(...to(q)), bright: (q) => sum(...to(q)) };
}

test('a groove between two battens is darker than they are; the battens keep their colour', async ({ page }) => {
  const errors = await open(page); const { first, pitch, wide, deep } = lib.BATTENS;
  for (const quality of ['標準', '高精細']) {
    const p = await look(page, '桟', quality); // straight on: the groove is open to the eye
    for (const i of [7, 8, 9]) {
      const y = first + i * pitch; const on = p.bright([deep, y + wide / 2, 1500]); const groove = p.bright([2, y + (wide + pitch) / 2, 1500]); const next = p.bright([deep, y + pitch + wide / 2, 1500]);
      expect(groove, `${quality} ${i}: ${on} ${groove} ${next}`).toBeLessThan(Math.min(on, next) * (quality === '標準' ? 0.96 : 0.9)); expect(Math.abs(on - next), `${quality} ${i}: ${on} ${groove} ${next}`).toBeLessThanOrEqual(9); // of 765: at this small size the shade of a groove spreads a little over them
    }
  }
  expect(errors).toEqual([]);
});

test('a broad and deep groove is clearly darker than its battens from 2, 4 and 5 m', async ({ page }) => {
  const errors = await open(page); const { first, pitch, wide, deep } = lib.BROAD;
  for (const quality of ['標準', '高精細']) for (const [scene, most] of [['広い桟を近くから', 0.85], ['広い桟', quality === '標準' ? 0.92 : 0.85], ['広い桟を遠くから', 0.93]]) {
    if (quality === '標準' && most === 0.93) continue; // at this size a groove is one point of its shades from there
    const p = await look(page, scene, quality);
    const list = [1, 2, 3].map((i) => { const y = first + i * pitch; return p.bright([5998, y + (wide + pitch) / 2, 1500]) / p.bright([6000 - deep, y + wide / 2, 1500]); });
    if (most === 0.85 && scene === '広い桟を近くから') { // down to where the groove leaves the picture it is as dark as in the middle
      const y = first + 2 * pitch + (wide + pitch) / 2; const [, bottom] = p.to([5998, y, 0]); const along = []; for (let z = 1500; p.to([5998, y, z])[1] < 299 && z > 0; z -= 20) along.push(p.bright([5998, y, z]));
      expect(bottom).toBeGreaterThan(300); const middle = along.slice(0, 20).reduce((a, v) => a + v / 20, 0);
      expect(Math.min(...along) / middle, `${quality} ${along}`).toBeGreaterThan(0.9); expect(Math.max(...along) / middle, `${quality} ${along}`).toBeLessThan(1.1);
    }
    expect(Math.max(...list), `${quality} ${scene} ${list}`).toBeLessThan(most); expect(Math.min(...list), `${quality} ${scene} ${list}`).toBeGreaterThan(0.4);
  }
  expect(errors).toEqual([]);
});

test('between pictures that hang side by side the wall is softly shaded, with no line in the middle', async ({ page }) => {
  const errors = await open(page); const { y, z, side, gap } = lib.PICTURES;
  for (const quality of ['標準', '高精細']) {
    const p = await look(page, '額', quality); const open1 = p.bright([6000, y - 250, z + side]);
    for (const at of [(a) => [6000, y + side + a, z + side / 2], (a) => [6000, y + side / 2, z + side + a]]) {
      const [l, c, r] = [[18, 22, 26], [36, 40, 44], [54, 58, 62]].map((q) => q.reduce((m, a) => m + p.bright(at(a)) / open1 / 3, 0));
      expect(c, `${quality} ${l} ${c} ${r}`).toBeGreaterThan(0.85); expect((l + r) / 2 - c, `${quality} ${l} ${c} ${r}`).toBeLessThan(0.05);
    }
  }
  expect(errors).toEqual([]);
});

test('where the joints of a wall of panels cross there is no ring and no star', async ({ page }) => {
  const errors = await open(page); const { y, z, side, gap, deep } = lib.PANELS; const mid = side + gap / 2;
  for (const quality of ['標準', '高精細']) {
    const p = await look(page, 'パネル', quality); const face = p.bright([deep, y + side / 2, z + side / 2]);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { // from the crossing outwards, in the middle of a joint: it only gets darker, for the crossing is more open
      const line = [...Array(30)].map((_, i) => p.bright([0, y + mid + a * i * 10, z + mid + b * i * 10]) / face); let least = 1e9; const rise = line.map((v) => { least = Math.min(least, v); return v - least; });
      expect(line[29], `${quality} ${line}`).toBeLessThan(0.75); expect(Math.max(...rise), `${quality} ${line}`).toBeLessThan(0.04);
    }
  }
  expect(errors).toEqual([]);
});

test('a wall behind rods is at most softly shaded; a hollow in a wall and the corners of a frame are no grooves', async ({ page }) => {
  const errors = await open(page); const { y, radius, half } = lib.NICHE;
  for (const quality of ['標準', '高精細']) {
    const p = await look(page, 'へこみ', quality); const open1 = p.bright([6000, 2800, 1500]);
    for (const rods of lib.RODS) { // where none of them hides the wall
      const spans = [...Array(rods.count)].flatMap((_, i) => [rods.off, rods.off + rods.wide].flatMap((d) => [0, rods.wide].map((w) => p.to([6000 - d, rods.first + i * rods.pitch + w, 1500])[0]))).reduce((l, x, i) => (i % 4 ? l[l.length - 1].push(x) : l.push([x]), l), []).map((l) => [Math.min(...l), Math.max(...l)]);
      const behind = []; for (let at = rods.first; at < rods.first + rods.count * rods.pitch; at += 4) { const [x] = p.to([6000, at, 1500]); if (!spans.some(([a, b]) => x > a - 1 && x < b + 1)) behind.push(p.bright([6000, at, 1500]) / open1); }
      expect(behind.length).toBeGreaterThan(3); expect(Math.min(...behind), `${quality} ${rods.off} ${behind}`).toBeGreaterThan(rods.wide < 20 ? 0.93 : 0.75);
    }
    const [f0, f1] = lib.FRAME.y.map((v, i) => v + (i ? -1 : 1) * lib.FRAME.wide), [g0, g1] = lib.FRAME.z.map((v, i) => v + (i ? -1 : 1) * lib.FRAME.wide); const middle = p.bright([6000, (f0 + f1) / 2, (g0 + g1) / 2]);
    const corners = [30, 40, 50].flatMap((d) => [[f0 + d, g0 + d], [f1 - d, g0 + d], [f0 + d, g1 - d], [f1 - d, g1 - d]]).map(([a, b]) => p.bright([6000, a, b]) / middle);
    expect(Math.min(...corners), `${quality} ${corners}`).toBeGreaterThan(0.85);
    const hollow = []; for (let a = -half * 0.8; a <= half * 0.8; a += 2) hollow.push(p.bright([5998 - radius * (1 - Math.cos(a * Math.PI / 180)), y + radius * Math.sin(a * Math.PI / 180), 1500]));
    expect(Math.min(...hollow) / Math.max(...hollow), `${quality} ${hollow}`).toBeGreaterThan(0.95);
  }
  expect(errors).toEqual([]);
});

test('a corner under the ceiling is a little darker, not a dark band', async ({ page }) => {
  const errors = await open(page);
  for (const quality of ['標準', '高精細']) {
    const p = await look(page, '隅', quality); const open1 = p.bright([3000, 5400, 3000]); const near = [10, 20, 30, 45, 60, 90].map((d) => p.bright([3000, 6000 - d, 3000]) / open1);
    expect(Math.min(...near), `${quality} ${near}`).toBeGreaterThan(0.68); expect(Math.min(...near), `${quality} ${near}`).toBeLessThan(0.95);
  }
  expect(errors).toEqual([]);
});

test('the edge of a thin beam under a shaded ceiling is as light as its middle, all along', async ({ page }) => {
  const errors = await open(page); const { x, y, z } = lib.BEAM;
  const dark = (p) => { // across its lower face, many times along it: the darkest points, each against its middle
    const list = []; for (let k = 0; k < 200; k++) { const at = x[0] + 700 + k * 6; const [a, b] = [p.to([at, y[0], z[0]]), p.to([at, y[1], z[0]])]; const mid = p.sum((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); for (const t of [0.12, 0.88]) list.push(p.sum(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) / mid); }
    return list.sort((p, q) => p - q)[10];
  };
  for (const quality of ['標準', '高精細']) { const p = await look(page, '梁', quality); const d = dark(p); expect(d, `${quality} ${d}`).toBeGreaterThan(0.96); }
  expect(errors).toEqual([]);
});

test('glass as a solid pane has its colour once, like a single sheet in the same mesh, from both sides; the light way draws it as before', async ({ page }) => {
  const errors = await open(page); const points = [[2600, 1505, 1500], [3400, 1505, 1500], [3000, 1505, 1500]]; // sheet, pane, between them
  for (const scene of ['ガラス', 'ガラスの裏']) {
    for (const quality of ['標準', '高精細']) {
      const p = await look(page, scene, quality); const [s, q, w] = points.map(p.of);
      s.forEach((v, c) => expect(Math.abs(v - q[c]), `${scene} ${quality} ${s} ${q}`).toBeLessThanOrEqual(quality === '標準' ? 3 : 14)); for (const c of [s, q]) expect(c[0], `${scene} ${quality} ${c} ${w}`).toBeLessThan(w[0] - (quality === '標準' ? 15 : 8)); // still glass, which reflects a little in the finest
    }
    const p = await look(page, scene); expect(p.of(points[1])[0]).toBeLessThan(p.of(points[0])[0] - 8);
  }
  expect(errors).toEqual([]);
});

test('sheets of glass that are no panes stay, from both sides, also in one member with others', async ({ page }) => {
  const errors = await open(page); const points = [[2450, 1500, 700], [2800, 1530, 700], [3350, 1505, 700], [3675, 1500, 700]]; // two sheets that look away from each other, a pane, a small sheet in its plane
  for (const scene of ['ガラス', 'ガラスの裏']) for (const quality of ['標準', '高精細']) {
    const p = await look(page, scene, quality); const beside = p.of([3025, 1505, 700]);
    for (const at of points) expect(p.of(at)[0], `${scene} ${quality} ${at}: ${p.of(at)}, beside it ${beside}`).toBeLessThan(beside[0] - 8);
  }
  expect(errors).toEqual([]);
});

test('glass round a corner has one colour all over a face', async ({ page }) => {
  const errors = await open(page);
  for (const quality of ['標準', '高精細']) {
    const p = await look(page, 'ガラス', quality); const list = [3815, 3870, 3925, 3980, 4015].map((x) => p.of([x, 1505, 700])[0]); expect(Math.max(...list), `${quality} ${list}`).toBeLessThan(p.of([3750, 1505, 700])[0] - 8); expect(Math.max(...list) - Math.min(...list), `${quality} ${list}`).toBeLessThanOrEqual(quality === '標準' ? 4 : 10);
  }
  expect(errors).toEqual([]);
});

test('a face seen from above is as light when it is wound the other way', async ({ page }) => {
  const errors = await open(page);
  for (const quality of ['標準', '高精細']) {
    const p = await look(page, '裏向きの面', quality); const [a, b] = [p.of([4700, 3600, 100]), p.of([5100, 3600, 100])];
    a.forEach((v, c) => expect(Math.abs(v - b[c]), `${quality} ${a} ${b}`).toBeLessThanOrEqual(4));
  }
  expect(errors).toEqual([]);
});

test('a slope throws no stripes of shadow on itself', async ({ page }) => {
  const errors = await open(page); const { x, y, z } = lib.RAMP;
  for (const quality of ['標準', '高精細']) {
    const p = await look(page, '斜面', quality); const list = []; for (let t = 0.3; t < 0.8; t += 0.01) list.push(p.of([(x[0] + x[1]) / 2, y[0] + (y[1] - y[0]) * t, z[0] + (z[1] - z[0]) * t])[1]);
    expect(Math.max(...list) - Math.min(...list), `${quality} ${list}`).toBeLessThanOrEqual(3);
  }
  expect(errors).toEqual([]);
});

test('a picture of thin lines is an even grey from afar, also when its writer asked for no smaller copies', async ({ page }) => {
  const errors = await open(page);
  for (const quality of [null, '標準']) {
    const p = await look(page, '絵', quality); const [x, y] = p.to([3000, 6000, 1500]); const list = []; for (let i = -40; i < 40; i++) list.push(p.sum(x + i, y) / 3);
    expect(Math.max(...list) - Math.min(...list), `${quality} ${list}`).toBeLessThan(20);
  }
  expect(errors).toEqual([]);
});

test('高精細: what the glass needs is put together before any glass is looked at, not at the first step towards it', async ({ page }) => {
  await page.addInitScript(() => { window.__linked = 0; const link = WebGL2RenderingContext.prototype.linkProgram; WebGL2RenderingContext.prototype.linkProgram = function (p) { window.__linked++; return link.call(this, p); }; });
  const errors = await open(page); await look(page, 'ガラスに背を向けて', '高精細'); await frames(page, 10); const q = () => page.evaluate(() => window.__gw.review.quality()); expect((await q()).glass).toBe(null);
  const before = await page.evaluate(() => window.__linked); 
  for (let i = 0; i < 12 && !(await q()).glass; i++) { await page.mouse.move(600, 400); await page.mouse.down(); await page.mouse.move(400, 400, { steps: 2 }); await page.mouse.up(); await frames(page, 12); } // turns round to it
  await expect.poll(async () => (await q()).glass?.clear ?? 0, { timeout: 30000 }).toBe(1);
  expect(await page.evaluate(() => window.__linked) - before).toBeLessThanOrEqual(1); expect(errors).toEqual([]); // the small count of which glass it is
});
