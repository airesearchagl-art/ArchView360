// Smoke tests for the baked glTF walkthrough page (walkthrough-gltf.html).
//
// Fixtures are tiny self-made rooms (tests/fixtures/make-gltf-fixtures.js),
// in three forms: plain glb, meshopt-compressed, and KTX2 + meshopt. No real
// project data. WebXR itself can't run headless, so these cover loading,
// unlit conversion, the auto start position and desktop walking; the VR
// controls run through window.__gw.sim, which feeds simulated head poses and
// controller inputs to the same per-frame VR code as a real session.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { twoStoreyGlb, externalUriGlb } = require('../fixtures/make-gltf-fixtures.js');

const FIXTURE = path.join(__dirname, '..', 'fixtures', 'tiny-room.glb');

async function open(page, query = '') {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`/walkthrough-gltf.html${query}`);
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  return errors;
}

async function waitLoaded(page) {
  await page.waitForFunction(() => window.__gw.loaded || window.__gw.error, null, { timeout: 20000 });
  return page.evaluate(() => ({ ...window.__gw, pose: window.__gw.pose() }));
}

test('page opens without errors and asks for a glb', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#gw-drop')).toBeVisible();
  await expect(page.locator('#gw-reset')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('plain glb: loads, converts to unlit, starts on the main floor', async ({ page }) => {
  const errors = await open(page, '?src=tests/fixtures/tiny-room.glb');
  const s = await waitLoaded(page);
  expect(s.error).toBeNull();
  expect(s.triangles).toBe(10);
  expect(s.materials).toBe(3);
  expect(s.textures).toBe(1);
  expect(s.unlitConverted).toBe(3);
  expect(s.start.auto).toBe('floor');
  expect(Math.abs(s.start.y)).toBeLessThan(0.01);
  await expect(page.locator('#gw-reset')).toBeEnabled();
  await expect(page.locator('#gw-stats')).toContainText('三角形 10');
  expect(errors).toEqual([]);
});

test('meshopt glb loads', async ({ page }) => {
  const errors = await open(page, '?src=tests/fixtures/tiny-room-meshopt.glb');
  const s = await waitLoaded(page);
  expect(s.error).toBeNull();
  expect(s.usedExtensions).toContain('EXT_meshopt_compression');
  expect(s.triangles).toBeGreaterThanOrEqual(10);
  expect(errors).toEqual([]);
});

test('KTX2 + meshopt glb loads with a compressed texture', async ({ page }) => {
  const errors = await open(page, '?src=tests/fixtures/tiny-room-ktx2-meshopt.glb');
  const s = await waitLoaded(page);
  expect(s.error).toBeNull();
  expect(s.usedExtensions).toContain('KHR_texture_basisu');
  expect(s.textures).toBe(1);
  expect(s.ktx2Textures).toBe(1);
  expect(errors).toEqual([]);
});

test('file picker loads a local glb and W walks forward', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#gw-input', FIXTURE);
  const s = await waitLoaded(page);
  expect(s.fileName).toBe('tiny-room.glb');
  const before = s.pose;
  // Forward is where the eye looks. (The automatic start of this room looks along its open floor,
  // no longer north into the glass pane, so the test goes by the yaw and not by z alone.)
  const fwd = [-Math.sin(before.yaw), -Math.cos(before.yaw)];
  const along = (p) => (p.x - before.x) * fwd[0] + (p.z - before.z) * fwd[1];
  await page.locator('#gw-canvas').click({ position: { x: 5, y: 300 } });
  await page.keyboard.down('KeyW');
  await page.waitForFunction(([x0, z0, f]) => { const p = window.__gw.pose(); return (p.x - x0) * f[0] + (p.z - z0) * f[1] > 0.2; }, [before.x, before.z, fwd], { timeout: 5000 });
  await page.keyboard.up('KeyW');
  const after = await page.evaluate(() => window.__gw.pose());
  expect(along(after)).toBeGreaterThan(0.2);
});

test('one click of the right button, or two of the left, goes to that floor', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#gw-input', FIXTURE);
  const p = (await waitLoaded(page)).pose;
  // The room ends less than two metres ahead, so its floor is only seen by someone who looks down: 0.6 rad, a drag of 150.
  const spot = (d) => [640, 450 * (1 + Math.tan(Math.atan(1.5 / d) - 0.6) / Math.tan((Math.PI * 35) / 180))]; // the floor d metres ahead, in a window of 1280 x 900
  const gone = () => page.evaluate((q) => { const n = window.__gw.pose(); return Math.hypot(n.x - q.x, n.z - q.z); }, p);
  for (const [d, act, options] of [[1.4, 'click', { button: 'right' }], [1.6, 'dblclick', {}]]) {
    await page.locator('#gw-reset').click();
    await page.mouse.move(640, 500); await page.mouse.down(); await page.mouse.move(640, 350, { steps: 5 }); await page.mouse.up();
    expect(await gone()).toBeLessThan(0.01);
    await page.mouse[act](...spot(d), options);
    await expect.poll(async () => Math.abs(await gone() - d), { timeout: 5000 }).toBeLessThan(0.05);
  }
  expect(await page.evaluate(() => { const e = new MouseEvent('contextmenu', { cancelable: true, bubbles: true }); document.getElementById('gw-canvas').dispatchEvent(e); return e.defaultPrevented; })).toBe(true);
});

test('src outside this site is refused without fetching', async ({ page }) => {
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/walkthrough-gltf.html?src=https://example.com/a.glb');
  await page.waitForFunction(() => window.__gw && window.__gw.ready);
  await expect(page.locator('#gw-msg')).toContainText('相対パス');
  // The page's own URL carries example.com in its query, so check request hosts.
  expect(requests.some((u) => new URL(u).hostname === 'example.com')).toBe(false);
});

// Each of these passes a text check (no scheme, no leading '//', no '..') but
// the browser resolves it to https://evil.test/a.glb.
for (const src of ['/\\evil.test/a.glb', '\\\\evil.test/a.glb', '\t//evil.test/a.glb', '/\t/evil.test/a.glb', ' //evil.test/a.glb']) {
  test(`src that resolves to another site is refused without fetching: ${JSON.stringify(src)}`, async ({ page }) => {
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.goto(`/walkthrough-gltf.html?src=${encodeURIComponent(src)}`);
    await page.waitForFunction(() => window.__gw && window.__gw.ready);
    await expect(page.locator('#gw-msg')).toContainText('相対パス');
    await page.waitForTimeout(300);
    expect(requests.filter((u) => new URL(u).hostname === 'evil.test')).toEqual([]);
  });
}

test('src given as another same-site form still loads', async ({ page }) => {
  const errors = await open(page, `?src=${encodeURIComponent('/tests/fixtures/./tiny-room.glb')}`);
  const s = await waitLoaded(page);
  expect(s.error).toBeNull();
  expect(s.fileName).toBe('tiny-room.glb');
  expect(errors).toEqual([]);
});

test('a uri inside the glb that points elsewhere is not fetched', async ({ page }) => {
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await open(page);
  await page.setInputFiles('#gw-input', { name: 'external-uri.glb', mimeType: 'model/gltf-binary', buffer: externalUriGlb() });
  const s = await waitLoaded(page);
  expect(s.error).toBeNull();
  expect(s.blockedUris).toBe(1);
  await expect(page.locator('#gw-msg')).toContainText('外部参照 1 件');
  expect(requests.filter((u) => new URL(u).hostname === 'example.com')).toEqual([]);
});

test('a broken #start= is ignored and the file still opens at its automatic start', async ({ page }) => {
  for (const hash of ['#start=%E0%A4%A', '#start=,,', '#start=1,2', '#start=1e308,0,0', '#start=1,2,3,4,5', '#start=a,b,c']) {
    await page.goto('about:blank'); // a new document each time (a hash-only change would not reload)
    const errors = await open(page, hash);
    await page.setInputFiles('#gw-input', [storey('1F')]);
    const s = await waitLoaded(page);
    expect(s.error, hash).toBeNull();
    expect(s.start.auto, hash).toBe('floor');
    expect(errors, hash).toEqual([]);
  }
});

test('a failed load does not keep the previous floor\'s materials', async ({ page }) => {
  await open(page);
  await page.setInputFiles('#gw-input', [storey('1F')]);
  await waitLoaded(page);
  expect(await page.evaluate(() => window.__gw.unlitCached())).toBeGreaterThan(0);
  await page.setInputFiles('#gw-input', { name: 'broken.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('not a glb') });
  await page.waitForFunction(() => window.__gw.error && !window.__gw.loading);
  await expect(page.locator('#gw-msg')).toContainText('読み込めませんでした');
  expect(await page.evaluate(() => window.__gw.unlitCached())).toBe(0);
});

// ---------------------------------------------------------------- floors, stairs, eye height, VR controls
// One building in two files (tests/fixtures/make-gltf-fixtures.js, built in
// memory): 1F floor at y = 0 with a stair of 0.2 m risers up to a landing at
// y = 3 and a 0.5 m bench; 2F floor at y = 3.
const storey = (level) => ({ name: `two-storey-${level}.glb`, mimeType: 'model/gltf-binary', buffer: twoStoreyGlb(level) });
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol;

async function waitFloor(page, label) {
  await page.waitForFunction((l) => window.__gw.currentFloor === l && window.__gw.loaded && !window.__gw.loading,
    label, { timeout: 20000 });
  return page.evaluate(() => ({ ...window.__gw, pose: window.__gw.pose(), eye: window.__gw.eyeHeight(), eyeWorld: window.__gw.eyeWorld() }));
}

test('several floor files: the floor buttons switch floors, eye 1.5 m above each floor', async ({ page }) => {
  const errors = await open(page);
  await page.setInputFiles('#gw-input', [storey('2F'), storey('1F')]);
  let s = await waitFloor(page, '1F');
  expect(s.floors.map((f) => f.label)).toEqual(['1F', '2F']);
  expect(s.start.auto).toBe('floor');
  expect(near(s.pose.y, 0)).toBe(true);
  expect(near(s.eye, 1.5, 1e-9)).toBe(true);
  expect(near(s.eyeWorld[1], 1.5)).toBe(true);
  const buttons = page.locator('#gw-floors button');
  await expect(buttons).toHaveText(['1F', '2F']);
  await expect(buttons.nth(0)).toHaveAttribute('aria-pressed', 'true');

  await buttons.nth(1).click();
  s = await waitFloor(page, '2F');
  expect(s.fileName).toBe('two-storey-2F.glb');
  expect(s.start.auto).toBe('floor');
  expect(near(s.pose.y, 3)).toBe(true);
  expect(near(s.eyeWorld[1], 4.5)).toBe(true);
  await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#gw-stats')).toContainText('2F ／ two-storey-2F.glb');

  await buttons.nth(0).click();
  s = await waitFloor(page, '1F');
  expect(near(s.pose.y, 0)).toBe(true);
  expect(errors).toEqual([]);
});

test('floor files opened one at a time (as on Quest 3) add floors and switch to the new one', async ({ page }) => {
  const errors = await open(page);
  await page.setInputFiles('#gw-input', [storey('1F')]);
  let s = await waitFloor(page, '1F');
  expect(s.floors.map((f) => f.label)).toEqual(['1F']);
  await expect(page.locator('#gw-floors')).toBeHidden();
  expect(near(s.pose.y, 0)).toBe(true);

  await page.setInputFiles('#gw-input', [storey('2F')]); // one more file: added, and shown
  s = await waitFloor(page, '2F');
  expect(s.floors.map((f) => f.label)).toEqual(['1F', '2F']);
  expect(near(s.pose.y, 3)).toBe(true);
  expect(near(s.eyeWorld[1], 4.5)).toBe(true);
  const buttons = page.locator('#gw-floors button');
  await expect(buttons).toHaveText(['1F', '2F']);
  await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true');

  await buttons.nth(0).click(); // the floor opened first is still there
  s = await waitFloor(page, '1F');
  expect(near(s.pose.y, 0)).toBe(true);

  await page.setInputFiles('#gw-input', [storey('2F')]); // the same floor again: replaced, not doubled
  s = await waitFloor(page, '2F');
  expect(s.floors.map((f) => f.label)).toEqual(['1F', '2F']);
  expect(near(s.pose.y, 3)).toBe(true);
  expect(errors).toEqual([]);
});

test('walking follows a stair of 0.2 m risers up and down', async ({ page }) => {
  const errors = await open(page, '#start=-2.5,0,2.5,-90'); // at the foot of the stair, facing +x
  await page.setInputFiles('#gw-input', [storey('1F')]);
  const s = await waitLoaded(page);
  expect(s.start.auto).toBe('url');
  await page.locator('#gw-canvas').click({ position: { x: 5, y: 300 } });
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__gw.pose().x > 2.5, null, { timeout: 10000 });
  await page.keyboard.up('KeyW');
  let p = await page.evaluate(() => window.__gw.pose());
  expect(near(p.y, 3)).toBe(true); // on the landing
  await page.keyboard.down('KeyS');
  await page.waitForFunction(() => window.__gw.pose().x < -2.3, null, { timeout: 10000 });
  await page.keyboard.up('KeyS');
  await page.keyboard.up('ShiftLeft');
  p = await page.evaluate(() => window.__gw.pose());
  expect(near(p.y, 0)).toBe(true); // back on the floor
  expect(await page.evaluate(() => window.__gw.floorStatus)).toBe('ok');
  expect(errors).toEqual([]);
});

test('a 0.5 m bench is not climbed, and past the floor edge the height is kept', async ({ page }) => {
  const errors = await open(page, '#start=0,0,-1.5,-90'); // facing +x, the bench is at x 2..3
  await page.setInputFiles('#gw-input', [storey('1F')]);
  await waitLoaded(page);
  await page.locator('#gw-canvas').click({ position: { x: 5, y: 300 } });
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__gw.pose().x > 2.5, null, { timeout: 10000 });
  let p = await page.evaluate(() => window.__gw.pose());
  expect(near(p.y, 0)).toBe(true); // over the bench, still on the floor
  await page.waitForFunction(() => window.__gw.pose().x > 4.4, null, { timeout: 10000 }); // the floor ends at x = 4
  await page.keyboard.up('KeyW');
  p = await page.evaluate(() => window.__gw.pose());
  expect(near(p.y, 0)).toBe(true);
  await page.waitForFunction(() => window.__gw.floorStatus === 'none');
  await expect(page.locator('#gw-stats')).toContainText('床なし');
  expect(errors).toEqual([]);
});

test('VR (simulated): after snap turns the left stick walks where the eye looks', async ({ page }) => {
  const errors = await open(page);
  await page.setInputFiles('#gw-input', [storey('1F')]);
  await waitLoaded(page);
  const r = await page.evaluate(() => {
    const sim = window.__gw.sim; const dt = 1 / 72;
    const head = { position: [0, 1.7, 0], quaternion: [0, 0, 0, 1] };
    sim.begin();
    for (let i = 0; i < 12; i++) sim.step(dt, { head });
    const before = window.__gw.pose();
    // Six snap turns to the right: 6 x 30° = 180°.
    for (let i = 0; i < 6; i++) {
      sim.step(dt, { head, right: { axes: [1, 0] } });
      sim.step(dt, { head, right: { axes: [0, 0] } });
    }
    const turned = window.__gw.pose();
    const walk = (h) => {
      const a = window.__gw.pose();
      for (let i = 0; i < 36; i++) sim.step(dt, { head: h, left: { axes: [0, -1] } }); // stick forward, 0.5 s
      const b = window.__gw.pose();
      return [b.x - a.x, b.z - a.z];
    };
    const ahead = walk(head);
    const s = Math.SQRT1_2;
    const lookLeft = walk({ position: [0, 1.7, 0], quaternion: [0, s, 0, s] }); // head turned 90° left
    const eye = window.__gw.eyeHeight();
    sim.end();
    return { before, turned, ahead, lookLeft, eye };
  });
  expect(near(Math.abs(r.before.yaw), 0, 1e-9)).toBe(true);
  expect(near(Math.abs(r.turned.yaw), Math.PI, 1e-9)).toBe(true);
  // The turns pivot on the eye: it does not slide.
  expect(near(r.turned.x, r.before.x, 1e-9) && near(r.turned.z, r.before.z, 1e-9)).toBe(true);
  // Facing +z after the half turn: forward is +z, not back towards -z.
  expect(r.ahead[1]).toBeGreaterThan(0.65);
  expect(Math.abs(r.ahead[0])).toBeLessThan(0.01);
  // Head turned left from there (yaw -90°): forward is +x.
  expect(r.lookLeft[0]).toBeGreaterThan(0.65);
  expect(Math.abs(r.lookLeft[1])).toBeLessThan(0.01);
  expect(near(r.eye, 1.5, 1e-9)).toBe(true);
  expect(errors).toEqual([]);
});

test('VR (simulated): eye 1.5 m above the floor for a seated wearer; the panel switches floors', async ({ page }) => {
  const errors = await open(page);
  await page.setInputFiles('#gw-input', [storey('1F'), storey('2F')]);
  await waitFloor(page, '1F');
  const seated = { position: [0.3, 1.15, 0.2], quaternion: [0, 0, 0, 1] }; // head 1.15 m above the room floor, off-centre
  const a = await page.evaluate((head) => {
    const sim = window.__gw.sim; const dt = 1 / 72;
    sim.begin();
    for (let i = 0; i < 12; i++) sim.step(dt, { head });
    const eye = window.__gw.eyeWorld();
    const target = sim.panelButton('2F');
    const ray = { origin: eye, dir: target.map((v, k) => v - eye[k]) };
    const hover = sim.step(dt, { head, right: { ray } }).hover;
    sim.step(dt, { head, right: { ray, trigger: true } });
    return { eyeH: window.__gw.eyeHeight(), eye, hover };
  }, seated);
  expect(near(a.eyeH, 1.5, 1e-9)).toBe(true);
  expect(near(a.eye[1], 1.5)).toBe(true);
  expect(a.hover).toBe('2F');
  await waitFloor(page, '2F');
  const b = await page.evaluate((head) => {
    const sim = window.__gw.sim;
    for (let i = 0; i < 12; i++) sim.step(1 / 72, { head });
    const out = { eyeH: window.__gw.eyeHeight(), eye: window.__gw.eyeWorld(), pose: window.__gw.pose(), start: window.__gw.start };
    sim.end();
    return out;
  }, seated);
  expect(near(b.pose.y, 3)).toBe(true);
  expect(near(b.eyeH, 1.5, 1e-9)).toBe(true);
  expect(near(b.eye[1], 4.5)).toBe(true);
  // The eye (not the tracked-space origin) stands on the floor's start point.
  expect(near(b.eye[0], b.start.x, 1e-6) && near(b.eye[2], b.start.z, 1e-6)).toBe(true);
  expect(errors).toEqual([]);
});
