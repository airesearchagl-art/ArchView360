// Shape review mode of the glTF walkthrough page: what moves or is switched inside a room.
// Fixtures: tests/fixtures/make-interior-glb.mjs (doors, shutters) and make-room-glb.mjs (gloss,
// pictures, glass), a fictional building and a fictional room, made in memory.
const { test, expect } = require('@playwright/test');

let lib;
let room;
test.beforeAll(async () => { lib = await import('../fixtures/make-interior-glb.mjs'); room = await import('../fixtures/make-room-glb.mjs'); });

const settled = (page) => page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 20000 });
const files = (levels, options) => levels.map((l) => ({ name: `room_${l}.glb`, mimeType: 'model/gltf-binary', buffer: lib.interiorGlb(l, options) }));
// places: where to start on a floor, as 「ここを開始位置に」 keeps it: { '1F': [x, y, z] } in the metres of glTF, looking north
async function open(page, { levels = ['1F'], query = '', places = {}, ...options } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`/walkthrough-gltf.html${query}`);
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  const list = files(levels, options);
  await page.evaluate((saved) => { for (const [k, v] of saved) localStorage.setItem(k, v); }, list.flatMap((f, i) => { const p = places[levels[i]]; return p ? [[`gw-start:${f.name}:${f.buffer.length}`, JSON.stringify({ x: p[0], y: p[1], z: p[2], yaw: 0 })]] : []; }));
  await page.setInputFiles('#gw-input', list);
  await settled(page);
  return errors;
}
const visible = (page) => page.evaluate(() => window.__gw.review.state().visible.sort().join(' '));
const button = (page, name) => page.locator('#sr').getByRole('button', { name, exact: true });
const scene = async (page, name) => { await page.locator('#gw-scenes').getByRole('button', { name, exact: true }).click(); await settled(page); };
const doors = (page) => page.evaluate(() => window.__gw.review.doors());
const door = async (page, id, level) => (await doors(page)).doors.find((d) => d.id === id && (!level || d.level === level));
// every leaf of a door is where it should be, to a tenth of a millimetre
async function stands(page, id, amount, level) {
  await expect.poll(async () => (await door(page, id, level)).amount, { timeout: 15000 }).toBe(amount);
  for (const l of (await door(page, id, level)).leaves) { const long = Math.hypot(...l.by); expect(Math.abs(l.by[1])).toBeLessThan(1e-4); expect(amount ? long : 0).toBeCloseTo(long, 4); }
}

test('automatic doors: open for someone who comes near, shut behind them', async ({ page }) => {
  const errors = await open(page, { places: { '1F': [3, 0, -1] } });
  await expect(page.locator('#sr')).toContainText('3か所（うちカードリーダー付き 1');
  await button(page, '中を歩く').click();
  await stands(page, 'd01', 0);
  await page.keyboard.down('KeyW');
  await expect.poll(async () => (await door(page, 'd01')).near, { timeout: 15000 }).toBe(true);
  await page.keyboard.up('KeyW');
  await stands(page, 'd01', 1);
  expect((await door(page, 'd01')).leaves.map((l) => Math.round(l.by[0] * 1000)).sort((a, b) => a - b)).toEqual([-850, -850, -850, 850, 850, 850]); // glass, frame and lines of both leaves
  expect((await door(page, 'd02')).amount).toBe(0);
  await page.keyboard.down('KeyW');
  await expect.poll(async () => (await door(page, 'd01')).near, { timeout: 15000 }).toBe(false);
  await page.keyboard.up('KeyW');
  await stands(page, 'd01', 0);
  expect(errors).toEqual([]);
});

test('automatic doors: open or shut by hand; a parent that turns and stretches; as the scene has them', async ({ page }) => {
  const errors = await open(page, { places: { '1F': [1, 0, -1] } });
  await button(page, '中を歩く').click();
  await button(page, '開けたまま').click();
  await stands(page, 'd02', 1);
  for (const l of (await door(page, 'd02')).leaves) expect(l.by.map((v) => Math.round(v * 1e4) / 1e4 + 0)).toEqual([0, 0, 0.95]);
  await button(page, '閉めたまま').click();
  await stands(page, 'd02', 0);
  await button(page, '開けたまま').click();
  await stands(page, 'd01', 1);
  await button(page, 'シーンの姿').click();
  expect((await doors(page)).doors.every((d) => d.amount === 0)).toBe(true);
  expect(errors).toEqual([]);
});

test('automatic doors: one door, not two, where the scene shows the open copy', async ({ page }) => {
  await open(page, { places: { '1F': [3, 0, -1] } });
  await scene(page, '扉を開いた姿');
  expect(await visible(page)).toContain('AD-1-left-開');
  await button(page, '中を歩く').click();
  expect(await visible(page)).not.toContain('開');
  expect(await visible(page)).toContain('AD-1-left');
  await button(page, '全体').click();
  expect(await visible(page)).toContain('AD-1-left-開');
});

test('automatic doors: a cut and a hidden category put them back; the marked leaf moves along', async ({ page }) => {
  await open(page, { places: { '1F': [3, 0, -3.2] } });
  await button(page, '中を歩く').click();
  await stands(page, 'd01', 1);
  await page.evaluate(() => window.__gw.review.find('AD-1-left'));
  await expect.poll(() => page.evaluate(() => Math.round(window.__gw.review.boxes()[0].min[0])), { timeout: 5000 }).toBe(1250);
  const cut = await page.evaluate(() => { window.__gw.review.section(2, 1200); return window.__gw.review.caps()[2].faces.filter((f) => f.id === 'AD-1-left').map((f) => f.box.map(Math.round)); });
  expect(cut).toEqual([[2100, 3980, 3000, 4020]]);
  await page.evaluate(() => window.__gw.review.section(2, null));
  await stands(page, 'd01', 1);
  await page.evaluate(() => window.__gw.review.set({ hidden: ['自動扉・可動部'] }));
  await stands(page, 'd01', 0);
});

test('automatic doors: only those of the floor one stands on, the same ID on two floors', async ({ page }) => {
  await open(page, { levels: ['1F', '2F'], places: { '1F': [3, 0, -3], '2F': [3, 4, -3] } });
  await button(page, '全階を表示').click(); await settled(page);
  await button(page, '中を歩く').click();
  await stands(page, 'd01', 1, '1F');
  expect((await door(page, 'd01', '2F')).amount).toBe(0);
  await page.locator('#gw-floors button', { hasText: '2F' }).click(); await settled(page);
  await stands(page, 'd01', 1, '2F');
});

test('automatic doors: what cannot be moved stands still as a whole and is named', async ({ page }) => {
  const errors = await open(page, { places: { '1F': [3, 0, -3] }, change: (e, { door: d, leaf }) => (d?.id === 'd01' && leaf === 'right' && e.autoEntrance ? { ...e, autoEntrance: { ...e.autoEntrance, slide: [1, 0.5, 0] } } : e.door && d?.id === 'd02' ? { ...e, door: { ...e.door, v: 2 } } : e) });
  await expect(page.locator('#sr [data-still]')).toContainText('1か所（指定の形が違う）');
  await expect(page.locator('#sr [data-still]')).toContainText('1か所（読めない版の指定）');
  await button(page, '中を歩く').click();
  expect((await doors(page)).doors.map((d) => d.id)).toEqual([null]);
  expect(await visible(page)).toContain('AD-1-left');
  expect(errors).toEqual([]);
});

test('automatic doors: nothing of it without the data, or when it is switched off', async ({ page }) => {
  await open(page, { doors: [] });
  await expect(page.locator('#sr')).not.toContainText('自動ドア');
  await open(page, { query: '?off=doors', places: { '1F': [3, 0, -3] } });
  await expect(page.locator('#sr')).not.toContainText('自動ドア');
  await button(page, '中を歩く').click();
  expect((await doors(page)).doors).toEqual([]);
});

test('automatic doors: never in VR', async ({ page }) => {
  await open(page, { places: { '1F': [3, 0, -3] } });
  await button(page, '中を歩く').click();
  await stands(page, 'd01', 1);
  await page.evaluate(() => { window.__gw.sim.begin(); window.__gw.sim.step(0.1, { head: { position: [0, 1.6, 0] } }); });
  await stands(page, 'd01', 0);
  await page.evaluate(() => window.__gw.sim.end());
  await stands(page, 'd01', 1);
});

// ---- shutters
const shutters = async (page) => (await visible(page)).split(' ').filter((x) => /^S[HC]-/.test(x)).join(' ');
const eye = (page) => page.evaluate(() => JSON.stringify([window.__gw.pose(), window.__gw.currentFloor, window.__gw.review.state().walking]));
const TABLE = [['開放', 'SH-1 SH-2 SH-3'], ['閉鎖', 'SC-1 SC-2 SH-1 SH-2 SH-3'], ['非表示', ''], ['シーンに戻す', 'SH-1 SH-2 SH-3']];

for (const keys of [true, false]) {
  test(`shutters: up, down, away and back, ${keys ? 'with IDs' : 'by category'}; the eye and the rest stay`, async ({ page }) => {
    const errors = await open(page, { keys, places: { '1F': [4.5, 0, -4.6] } });
    for (const walking of [true, false]) {
      await button(page, walking ? '中を歩く' : '全体').click();
      const before = await eye(page); const rest = (await visible(page)).replace(/S[HC]-\d ?/g, '');
      for (const [name, want] of TABLE) {
        await button(page, name).click();
        expect(await shutters(page)).toBe(want);
        expect((await visible(page)).replace(/S[HC]-\d ?/g, '')).toBe(rest);
        expect(await eye(page)).toBe(before);
        await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
      }
    }
    expect(errors).toEqual([]);
  });
}

test('shutters: a curtain that is down can be picked and cut; up, it is not there for anything', async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => window.__gw.review.find('SC-1'))).toBe(false);
  await button(page, '閉鎖').click();
  expect(await page.evaluate(() => window.__gw.review.ray([3000, 5000, 1000], [3000, 8000, 1000]).id)).toBe('SC-1');
  const cut = () => page.evaluate(() => window.__gw.review.caps()[2].faces.some((f) => f.id === 'SC-1'));
  await page.evaluate(() => window.__gw.review.section(2, 1000));
  expect(await cut()).toBe(true);
  await button(page, '開放').click();
  expect(await cut()).toBe(false);
  expect(await page.evaluate(() => window.__gw.review.state().overlays)).toBe(0);
  await expect(page.locator('#sr [data-away]')).toBeVisible();
});

test('shutters: one alone; a scene takes it back; a category that is off wins and is named', async ({ page }) => {
  await open(page, { levels: ['1F', '2F'] });
  const list = page.locator('#sr [data-k="shutter"]');
  await list.selectOption({ label: '1F　s03' });
  await expect(button(page, '閉鎖')).toBeDisabled();
  await list.selectOption({ label: '1F　s02' });
  await button(page, '閉鎖').click();
  expect(await shutters(page)).toBe('SC-2 SH-1 SH-2 SH-3');
  await page.locator('#sr .sr-cat', { has: page.getByText('シャッター幕', { exact: true }) }).locator('input').uncheck();
  expect(await shutters(page)).toBe('SH-1 SH-2 SH-3');
  await button(page, '「シャッター幕」を表示').click();
  expect(await shutters(page)).toBe('SC-2 SH-1 SH-2 SH-3');
  await scene(page, '視点だけ');
  expect(await shutters(page)).toBe('SC-2 SH-1 SH-2 SH-3');
  await scene(page, 'シャッターを閉じた姿');
  expect(await shutters(page)).toBe('SC-1 SC-2 SH-1 SH-2 SH-3');
  await scene(page, '元の表示');
  expect(await shutters(page)).toBe('SH-1 SH-2 SH-3');
});

test('shutters: a copy that is half down for one scene gives way to what is said by hand', async ({ page }) => {
  await open(page, { shutters: [{ id: 's01', x: 2000, width: 2000, half: [2] }, { id: 's02', x: 5000, width: 2000 }] });
  const there = () => page.evaluate(() => window.__gw.review.state().visible.filter((x) => /^S[CP]-/.test(x)).sort().join(' '));
  expect(await there()).toBe('');
  await scene(page, '扉を開いた姿');
  expect(await there()).toBe('SP-1');
  const list = page.locator('#sr [data-k="shutter"]');
  expect(await list.locator('option').count()).toBe(3); // all, s01, s02: the copy is not a shutter of its own
  await list.selectOption({ label: '1F　s02' }); await button(page, '閉鎖').click();
  expect(await there()).toBe('SC-2 SP-1');
  await list.selectOption({ label: '1F　s01' });
  for (const [name, want] of [['閉鎖', 'SC-1 SC-2'], ['非表示', 'SC-2'], ['開放', 'SC-2'], ['シーンに戻す', 'SC-2 SP-1']]) { await button(page, name).click(); expect(await there()).toBe(want); }
});

test('shutters: another floor keeps its own; off with ?off=shutters', async ({ page }) => {
  await open(page, { levels: ['1F', '2F'] });
  await button(page, '閉鎖').click();
  await button(page, '全階を表示').click(); await settled(page);
  expect(await page.evaluate(() => window.__gw.review.shutters().map((s) => `${s.level}${s.id}:${s.state}`))).toEqual(['1Fs01:closed', '1Fs02:closed', '1Fs03:null', '2Fs01:null']);
  await open(page, { query: '?off=shutters' });
  await expect(button(page, '閉鎖')).toHaveCount(0);
  expect(await shutters(page)).toBe('SH-1 SH-2 SH-3');
});

test('shutters above each other without curtains: a copy goes with the frame it hangs from', async ({ page }) => {
  await open(page, { shutters: [{ id: 'low', x: 2000, width: 2000, curtain: false, half: [2] }, { id: 'high', x: 2000, width: 2000, up: 3000, curtain: false, half: [2] }] });
  const there = async () => (await visible(page)).split(' ').filter((x) => /^S[HP]-/.test(x)).join(' ');
  await scene(page, '扉を開いた姿');
  expect(await there()).toBe('SH-1 SH-2 SP-1 SP-2');
  for (const [id, left] of [['high', 'SH-1 SH-2 SP-1'], ['low', 'SH-1 SH-2 SP-2']]) {
    await page.locator('#sr [data-k="shutter"]').selectOption({ label: `1F　${id}` });
    await button(page, '開放').click();
    expect(await there()).toBe(left);
    await button(page, 'シーンに戻す').click();
  }
});

// ---- to a floor that is pointed at
const pose = (page) => page.evaluate(() => { const p = window.__gw.pose(); return [p.x, p.y, p.z].map((v) => Math.round(v * 100) / 100); });
const picked = (page) => page.evaluate(() => window.__gw.review.state().selected);
const onScreen = (page, at) => page.evaluate((p) => { const c = window.__gw.review.camera(); c.updateWorldMatrix(true, true); const v = new c.position.constructor(...p).project(c); return [((v.x + 1) / 2) * window.innerWidth, ((1 - v.y) / 2) * window.innerHeight]; }, at);
const tilt = (page, x) => page.evaluate((v) => { window.__gw.review.camera().rotation.x = v; }, x); // a floor two metres ahead is below the window of someone who looks straight on
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('one click of the right button goes to the floor it points at; the left one only picks', async ({ page }) => {
  const errors = await open(page, { places: { '1F': [3, 0, -1] } });
  await button(page, '中を歩く').click();
  await tilt(page, -0.6);
  const spot = await onScreen(page, [3, 0, -3]);
  await page.mouse.dblclick(...spot); // picks (twice), stays
  expect(await pose(page)).toEqual([3, 0, -1]);
  expect(await picked(page)).not.toBe(null);
  const was = await picked(page);
  await page.mouse.move(...spot); await page.mouse.down({ button: 'right' }); await page.mouse.move(spot[0] + 40, spot[1], { steps: 4 }); await page.mouse.up({ button: 'right' }); // looks round
  expect(await pose(page)).toEqual([3, 0, -1]);
  const again = await onScreen(page, [3, 0, -3]);
  await page.mouse.click(...again, { button: 'right' });
  await expect.poll(async () => near(await pose(page), [3, 0, -3]), { timeout: 5000 }).toBeLessThan(0.1);
  expect(await picked(page)).toEqual(was); // what was picked stays picked
  await tilt(page, 0);
  await page.mouse.click(await page.evaluate(() => window.innerWidth / 2), 150, { button: 'right' }); // not a floor
  await expect(page.locator('#gw-msg')).toContainText('床を右クリック');
  expect(near(await pose(page), [3, 0, -3])).toBeLessThan(0.1);
  expect(await page.evaluate(() => { const e = new MouseEvent('contextmenu', { cancelable: true, bubbles: true }); document.getElementById('gw-canvas').dispatchEvent(e); return e.defaultPrevented; })).toBe(true);
  expect(errors).toEqual([]);
});

test('a click goes through what is switched off to the floor behind it', async ({ page }) => {
  await open(page, { places: { '1F': [1.8, 0, -3] } }); // north of the table: 1 to 2.6 m, 1 to 1.8 m, 0.7 m high
  await button(page, '中を歩く').click();
  await page.evaluate(() => { window.__gw.review.camera().parent.parent.rotation.y = Math.PI; window.__gw.review.camera().rotation.x = -0.5; });
  const spot = await onScreen(page, [1.8, 0.7, -1.6]);
  await page.mouse.click(...spot, { button: 'right' });
  await expect.poll(async () => (await pose(page))[1], { timeout: 5000 }).toBeCloseTo(0.7, 2); // on the table
  await page.locator('#gw-reset').click();
  await page.evaluate(() => { window.__gw.review.set({ hidden: ['家具'] }); window.__gw.review.camera().parent.parent.rotation.y = Math.PI; window.__gw.review.camera().rotation.x = -0.5; });
  await page.mouse.click(...spot, { button: 'right' });
  await expect.poll(async () => (await pose(page))[2], { timeout: 5000 }).toBeGreaterThan(-1.5);
  expect((await pose(page))[1]).toBe(0);
});

test('two quick taps go there too, and leave nothing picked', async ({ page }) => {
  await open(page, { places: { '1F': [3, 0, -1] } });
  await button(page, '中を歩く').click();
  await tilt(page, -0.6);
  const spot = await onScreen(page, [3, 0, -3]);
  const tap = (times) => page.evaluate(([x, y, n]) => {
    const c = document.getElementById('gw-canvas'); c.setPointerCapture = () => {}; // made here, not by a finger
    for (let i = 0; i < n; i++) for (const type of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(type, { pointerId: 7, isPrimary: true, pointerType: 'touch', button: 0, clientX: x + i, clientY: y, bubbles: true }));
  }, [...spot, times]);
  await tap(1);
  expect(await pose(page)).toEqual([3, 0, -1]);
  expect(await picked(page)).not.toBe(null);
  await page.evaluate(() => window.__gw.review.select(null)); await page.waitForTimeout(500);
  await tap(2);
  await expect.poll(async () => near(await pose(page), [3, 0, -3]), { timeout: 5000 }).toBeLessThan(0.1);
  expect(await picked(page)).toBe(null);
});

// ---- how fine the room is drawn
const quality = (page) => page.evaluate(() => window.__gw.review.quality());
async function openRoom(page, { place = [4.3, 0, -4, -1.2], options, slow = 1e9 } = {}) {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto('/walkthrough-gltf.html');
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  const file = { name: 'room_1F.glb', mimeType: 'model/gltf-binary', buffer: room.roomGlb(options) };
  await page.evaluate(([k, p, ms]) => { localStorage.setItem(k, JSON.stringify({ x: p[0], y: p[1], z: p[2], yaw: p[3] })); window.__gw.review.slow.ms = ms; }, [`gw-start:${file.name}:${file.buffer.length}`, place, slow]); // drawn by the processor here: never fast enough
  await page.setInputFiles('#gw-input', file); await settled(page);
  return errors;
}
test.describe('quality', () => {
test.setTimeout(120000); // everything here is drawn by the processor,
test.use({ deviceScaleFactor: 0.5 }); // so a quarter of the points
const said = (page) => page.evaluate(() => { window.__said = []; new MutationObserver(() => window.__said.push(document.getElementById('gw-msg').textContent)).observe(document.getElementById('gw-msg'), { childList: true, characterData: true, subtree: true }); });
const looks = (page) => page.evaluate(() => JSON.stringify(window.__gw.looks()));

test('quality: light to begin with; the finer ones only for someone who walks, and kept on this device', async ({ page }) => {
  const errors = await openRoom(page);
  const before = await looks(page);
  expect((await quality(page)).mode).toBe('light');
  await button(page, '中を歩く').click();
  expect(await looks(page)).toBe(before);
  await button(page, '標準').click();
  await expect.poll(async () => (await quality(page)).targets).toBe(3);
  expect(await quality(page)).toMatchObject({ mode: 'standard', now: 'standard', glass: null });
  await button(page, '全体').click();
  expect((await quality(page)).now).toBe('light');
  expect(await looks(page)).toBe(before);
  await button(page, '中を歩く').click();
  await page.evaluate(() => window.__gw.review.section(2, 1500));
  expect((await quality(page)).now).toBe('light');
  await page.evaluate(() => window.__gw.review.section(2, null));
  await expect.poll(async () => (await quality(page)).now).toBe('standard');
  await page.evaluate(() => { window.__gw.sim.begin(); window.__gw.sim.step(0.1, { head: { position: [0, 1.6, 0] } }); });
  await expect.poll(async () => (await quality(page)).now).toBe('light');
  await page.evaluate(() => window.__gw.sim.end());
  await page.reload(); await page.waitForFunction(() => window.__gw && window.__gw.ready);
  expect((await quality(page)).mode).toBe('standard');
  expect(errors).toEqual([]);
});

test('quality: high: the glass reflects, soft on the way and clear when one stands still', async ({ page }) => {
  const errors = await openRoom(page);
  const clear = async () => { const { glass } = await quality(page); return [glass?.show, glass?.clear]; };
  await button(page, '中を歩く').click();
  await button(page, '高精細').click();
  await expect.poll(clear, { timeout: 40000 }).toEqual([1, 1]);
  const { glass } = await quality(page);
  expect(Math.abs(glass.normal[0])).toBeCloseTo(1, 5);
  expect(Math.abs(glass.at)).toBeCloseTo(5.2, 3);
  await page.keyboard.down('KeyS');
  await expect.poll(async () => [...await clear(), (await quality(page)).glass?.from], { timeout: 20000 }).toEqual([1, 0, 'glance']); // still there, but soft
  await page.keyboard.up('KeyS');
  await expect.poll(clear, { timeout: 40000 }).toEqual([1, 1]);
  expect(errors).toEqual([]);
});

test('quality: high: frosted glass shows no picture of the room', async ({ page }) => {
  for (const [options, there] of [[{ glass: 0.9 }, false], [{ matt: 0.9 }, false], [{ matt: 0.1 }, true]]) { // matt: said by a picture
    await openRoom(page, { options });
    await button(page, '中を歩く').click();
    await button(page, '高精細').click();
    await page.evaluate(() => new Promise((done) => { const t = performance.now(); let n = 0; const f = () => (++n > 8 && performance.now() - t > 1500 ? done() : requestAnimationFrame(f)); f(); }));
    if (there) await expect.poll(async () => !!(await quality(page)).glass, { timeout: 20000 }).toBe(true); else expect(await quality(page)).toMatchObject({ now: 'high', glass: null });
  }
});

test('quality: high: what is round is lit as round, everything else and every other way as the glb says', async ({ page }) => {
  await openRoom(page);
  await button(page, '中を歩く').click();
  const before = await page.evaluate(() => JSON.stringify([window.__gw.review.members().map((m) => m.bbox_mm), window.__gw.triangles]));
  await button(page, '高精細').click();
  await expect.poll(async () => (await quality(page)).round, { timeout: 30000 }).toBe(6); // the six balls, not the walls, the table, the sofa
  expect(await page.evaluate(() => JSON.stringify([window.__gw.review.members().map((m) => m.bbox_mm), window.__gw.triangles]))).toBe(before);
  await button(page, '軽量').click();
  await expect.poll(async () => (await quality(page)).round).toBe(0);
});

test('quality: no more is held after going through the modes and opening the file again', async ({ page }) => {
  await page.addInitScript(() => { // what the page itself holds: three.js does not count buffers
    window.__buffers = 0; const gl = WebGL2RenderingContext.prototype; const { createBuffer, deleteBuffer } = gl;
    gl.createBuffer = function () { window.__buffers++; return createBuffer.call(this); };
    gl.deleteBuffer = function (b) { if (b) window.__buffers--; return deleteBuffer.call(this, b); };
  });
  await openRoom(page);
  await button(page, '中を歩く').click();
  const frames = (n) => page.evaluate((k) => new Promise((done) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : done()); f(); }), n);
  const round = async () => { for (const m of ['標準', '高精細', '軽量']) { await button(page, m).click(); await frames(3); if (m === '高精細') await expect.poll(async () => (await quality(page)).round, { timeout: 30000 }).toBe(6); } return page.evaluate(() => ({ ...window.__gw.memory(), buffers: window.__buffers })); };
  await round(); const first = await round();
  expect(await round()).toEqual(first);
});

test('quality: too slow, or no memory for a picture: one step down, or light, said once', async ({ page }) => {
  await openRoom(page, { slow: 0 });
  await said(page);
  await page.evaluate(() => Object.assign(window.__gw.review.slow, { over: 400, wait: 100 }));
  await button(page, '中を歩く').click();
  await button(page, '高精細').click();
  await expect.poll(async () => (await quality(page)).now, { timeout: 40000 }).toBe('light');
  const words = await page.evaluate(() => window.__said.join(' '));
  expect(words).toContain('「高精細」から「標準」');
  expect(words).toContain('「標準」から「軽量」');
  await page.evaluate(() => { window.__gw.review.slow.ms = 1e9; WebGL2RenderingContext.prototype.checkFramebufferStatus = () => 36061; });
  await button(page, '標準').click();
  await expect(page.locator('#gw-msg')).toContainText('画質を「軽量」に戻しました');
  expect(await quality(page)).toMatchObject({ mode: 'light', now: 'light', targets: 0 });
});

test('quality: the picture is never coarser than in light', async ({ page }) => {
  await openRoom(page);
  await page.setViewportSize({ width: 3400, height: 2000 }); // 1700 x 1000 points: more than what standard spends on the shades
  await button(page, '中を歩く').click();
  const full = (await quality(page)).ratio; expect(full).toBe(0.5);
  // asked before anything of that size is drawn: by the processor it takes most of a minute
  expect(await page.evaluate(() => { const { review } = window.__gw; const l = ['standard', 'high'].map((m) => { review.quality(m); const { now, ratio } = review.quality(); return [now, ratio]; }); review.quality('light'); return l; })).toEqual([['standard', full], ['high', full]]);
});
});

test('quality: off with ?off=quality', async ({ page }) => {
  await open(page, { query: '?off=quality' });
  await expect(button(page, '高精細')).toHaveCount(0);
  expect(await quality(page)).toBe(null);
});
