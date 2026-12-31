// Shape review mode: design options chosen one item at a time, walking from where a scene looks,
// and the background. Fixture: tests/fixtures/make-compare-glb.mjs, a fictional room, made in memory.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

let lib;
test.beforeAll(async () => { lib = await import('../fixtures/make-compare-glb.mjs'); });

const settled = (page) => page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 30000 });
const glb = (level, options) => ({ name: `room_${level}.glb`, mimeType: 'model/gltf-binary', buffer: lib.compareGlb(level, options) });
async function open(page, { levels = ['2F'], query = '', ...options } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`/walkthrough-gltf.html${query}`);
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  await page.setInputFiles('#gw-input', levels.map((l) => glb(l, options)));
  await settled(page);
  return errors;
}
const button = (page, name) => page.locator('#sr').getByRole('button', { name, exact: true });
const key = (page, k) => page.locator(`#sr [data-k="${k}"]`);
const scene = async (page, name) => { await page.locator('#gw-scenes').getByRole('button', { name, exact: true }).click(); await settled(page); };
const gw = (page, f, arg) => page.evaluate(f, arg);
const now = (page) => gw(page, () => Object.fromEntries(window.__gw.review.compare().items.map((i) => [i.id, i.now])));
const drawn = (page) => gw(page, () => window.__gw.review.state().visible.map((id) => id.replace(/-\dF$/, '')).sort().join(' '));
// what must be the same before and after: where one is and looks, the walk, the floor, tags, doors, shutters, quality, the cut
const rest = (page) => gw(page, () => { const g = window.__gw; const s = g.review.state(); const q = g.review.quality();
  return { pose: g.pose(), eye: g.eyeWorld(), lens: g.lens(), view: g.review.view(), walking: s.walking, floor: g.currentFloor, hidden: s.hidden, section: s.section, doors: g.review.doors(), shutters: g.review.shutters(), quality: [q.mode, q.now], look: g.look().key }; });

test('each item is chosen alone: every combination shows what belongs to it, once', async ({ page }) => {
  const errors = await open(page);
  const { ITEMS } = lib;
  const list = []; for (const colour of ITEMS.colour) for (const duct of ITEMS.duct) for (const opening of ITEMS.opening) for (const above of ITEMS.above) list.push({ colour, duct, opening, above });
  expect(list).toHaveLength(48);
  const wrong = await gw(page, (all) => {
    const press = (k) => document.querySelector(`#sr [data-k="${k}"]`); const out = [];
    const COLOUR = {}; let refused = 0;
    for (const c of all) {
      press('compare-opening-open').click(); // from here every duct can be chosen
      for (const id of ['colour', 'duct', 'above', 'opening']) { const b = press(`compare-${id}-${c[id]}`); if (b.disabled) refused++; else b.click(); }
      const got = Object.fromEntries(window.__gw.review.compare().items.map((i) => [i.id, i.now]));
      const nodes = window.__gw.review.nodes(); const ids = nodes.flatMap((n) => n.ids.map((x) => x.replace(/-\dF$/, ''))); const has = new Set(ids);
      const up = got.above === 'show';
      const ok = ids.length === has.size // no member twice, in two colours
        && ['now', 'r1', 'r2'].every((d) => has.has(`DU-${d}`) === (up && got.duct === d)) && has.has('CL') === (up && got.opening === 'closed') && has.has('OP') === (up && got.opening === 'open') && has.has('CE') === up
        && has.has('SC') === (got.colour === 'oak' || got.colour === 'blue') && [1, 2, 3, 4, 5, 6].every((t) => has.has(`TB${t}`)) && ['FL', 'WA', 'SH'].every((x) => has.has(x));
      const colours = new Set(nodes.filter((n) => n.ids[0].startsWith('TB')).map((n) => n.color)); COLOUR[got.colour] ??= [...colours].join();
      if (!ok || colours.size !== 1 || COLOUR[got.colour] !== [...colours][0]) out.push({ c, got, ids });
    }
    return { out, refused, kinds: new Set(Object.values(COLOUR)).size };
  }, list);
  expect(wrong).toEqual({ out: [], refused: 8, kinds: 4 }); // 経路2 is not made for the closed roof: 4 colours x 2
  expect(errors).toEqual([]);
});

test('the scenes show what they were saved with, with the options and without them', async ({ page, context }) => {
  const errors = await open(page); const older = await context.newPage(); await open(older, { compare: false });
  await expect(older.locator('#sr')).not.toContainText('案を見比べる');
  for (const name of [null, '室内', '室内 青', '室内 経路1', '平面', '鳥瞰', '元の表示']) {
    if (name) { await scene(page, name); await scene(older, name); }
    expect(await drawn(page)).toBe(await drawn(older));
    const at = name && name !== '元の表示' ? lib.VIEWS.find((v) => v.name === name) : lib.VIEWS[0];
    expect(await now(page)).toEqual({ colour: at.colour, duct: at.duct, opening: at.opening, above: at.above });
    await expect(key(page, 'compare-back')).toBeDisabled();
  }
  expect(errors).toEqual([]);
});

test('while walking: the eye, the tags, the doors, the shutter, the quality and the cut stay', async ({ page }) => {
  const errors = await open(page, { background: null });
  await scene(page, '室内'); await button(page, 'この視点から歩く').click();
  await page.keyboard.down('KeyW'); await page.waitForTimeout(400); await page.keyboard.up('KeyW');
  await button(page, '開けたまま').click(); await button(page, '閉鎖').click(); await button(page, '標準').click();
  await page.locator('#sr .sr-cat', { hasText: '間仕切り' }).getByRole('checkbox').uncheck();
  await expect.poll(async () => (await rest(page)).doors.doors[0].amount).toBe(1);
  const before = await rest(page); expect(before).toMatchObject({ walking: true, floor: '2F', hidden: ['間仕切り'], quality: ['standard', 'standard'] });
  for (const k of ['compare-colour-blue', 'compare-duct-r1', 'compare-opening-closed', 'compare-above-hide', 'compare-above-show', 'compare-colour-plain']) { await key(page, k).click(); await page.waitForTimeout(60); expect(await rest(page)).toEqual(before); }
  expect(await now(page)).toEqual({ colour: 'plain', duct: 'r1', opening: 'closed', above: 'show' });
  expect(await drawn(page)).toContain('SK'); // the curtain is still down
  await key(page, 'compare-back').click();
  expect(await rest(page)).toEqual(before); expect(await now(page)).toEqual({ colour: 'oak', duct: 'now', opening: 'open', above: 'show' });
  // a section goes through what is chosen
  const cut = (axis, at) => gw(page, ([a, v]) => { window.__gw.review.section(a, v); return window.__gw.review.caps()[a].faces.map((f) => f.id.replace(/-\dF$/, '')).filter((x) => x.startsWith('DU')); }, [axis, at]);
  expect(await cut(0, 1100)).toEqual(['DU-now']);
  await key(page, 'compare-duct-r2').click(); const sliced = await rest(page);
  expect(await cut(0, 1100)).toEqual(['DU-r2']); expect(sliced.section).toEqual([1100, null, null]); expect(sliced.pose).toEqual(before.pose);
  expect(errors).toEqual([]);
});

test('a scene takes the choice back, one that only moves the eye does not', async ({ page }) => {
  const errors = await open(page);
  await key(page, 'compare-colour-dark').click(); await key(page, 'compare-duct-r1').click();
  await scene(page, '視点だけ');
  expect(await now(page)).toMatchObject({ colour: 'dark', duct: 'r1' });
  await scene(page, '室内 青');
  expect(await now(page)).toEqual({ colour: 'blue', duct: 'now', opening: 'open', above: 'show' });
  // the plan leaves out what hangs overhead, whatever duct is chosen, until it is asked for
  await scene(page, '平面'); await key(page, 'compare-duct-r1').click();
  expect(await drawn(page)).not.toContain('DU'); await key(page, 'compare-above-show').click(); expect(await drawn(page)).toContain('DU-r1');
  expect(errors).toEqual([]);
});

test('a combination that was not made cannot be pressed', async ({ page }) => {
  await open(page);
  await key(page, 'compare-opening-closed').click();
  await expect(key(page, 'compare-duct-r2')).toBeDisabled(); await expect(key(page, 'compare-duct-r1')).toBeEnabled();
  await key(page, 'compare-opening-open').click(); await key(page, 'compare-duct-r2').click();
  await expect(key(page, 'compare-opening-closed')).toBeDisabled();
  expect(await now(page)).toMatchObject({ duct: 'r2', opening: 'open' });
});

test('several floors: one choice for both, an item only where the floor has it', async ({ page }) => {
  const errors = await open(page, { levels: ['1F', '2F'] });
  expect(Object.keys(await now(page))).toEqual(['colour', 'duct', 'above']);
  await key(page, 'compare-colour-blue').click();
  await page.locator('#gw-floors').getByRole('button', { name: '2F' }).click(); await settled(page);
  expect(await now(page)).toEqual({ colour: 'blue', duct: 'now', opening: 'open', above: 'hide' });
  await key(page, 'compare-opening-closed').click(); await key(page, 'compare-above-show').click();
  await page.locator('#gw-floors').getByRole('button', { name: '1F' }).click(); await settled(page);
  await page.locator('#gw-floors').getByRole('button', { name: '2F' }).click(); await settled(page);
  expect(await now(page)).toEqual({ colour: 'blue', duct: 'now', opening: 'closed', above: 'show' });
  await button(page, '全階を表示').click(); await settled(page);
  expect(await gw(page, () => window.__gw.review.state().levels.sort())).toEqual(['1F', '2F']);
  await key(page, 'compare-duct-r1').click();
  const ids = await gw(page, () => window.__gw.review.nodes().flatMap((n) => n.ids)); expect(new Set(ids).size).toBe(ids.length);
  expect(ids.filter((x) => x.startsWith('DU')).sort()).toEqual(['DU-r1-1F', 'DU-r1-2F']);
  // other files: nothing is kept
  await page.setInputFiles('#gw-input', [{ ...glb('1F'), name: 'other.glb', buffer: lib.compareGlb('1F', { change: (j) => { j.scenes[0].extras.shc.version = 'other'; } }) }]); await settled(page);
  expect(await now(page)).toEqual({ colour: 'oak', duct: 'now', above: 'hide' });
  expect(errors).toEqual([]);
});

test('one shape for all colours: the file and the graphics card keep it once', async ({ page }) => {
  const n = (tables) => { const b = lib.compareGlb('1F', { tables }); const l = b.readUInt32LE(12); return JSON.parse(b.subarray(20, 20 + l)); };
  const json = n(6); const uses = json.nodes.filter((x) => x.extras?.compare?.in.colour?.length === 1).map((x) => json.meshes[x.mesh].primitives[0]);
  expect(uses).toHaveLength(24); expect(new Set(uses.map((p) => p.indices)).size).toBe(6);
  await open(page, { levels: ['1F'], tables: 30 });
  const count = () => gw(page, () => window.__gw.memory().geometries); await page.waitForTimeout(200); const before = await count();
  for (const c of ['blue', 'dark', 'plain']) { await key(page, `compare-colour-${c}`).click(); await page.waitForTimeout(150); }
  expect(await count()).toBeLessThanOrEqual(before + 1); // the panel's own marks aside
});

test('how heavy a floor is: the options that are not shown do not count', async ({ page }) => {
  await open(page, { levels: ['1F', '2F'], tables: 100 });
  const told = await gw(page, () => [...document.querySelectorAll('#sr label')].filter((l) => /^[12]F/.test(l.textContent)).map((l) => Number(/三角形 ([\d,]+)/.exec(l.textContent)[1].replace(/,/g, ''))));
  const all = lib.compareGlb('1F', { tables: 100 }); const l = all.readUInt32LE(12); const j = JSON.parse(all.subarray(20, 20 + l));
  const tri = (x) => { const p = j.meshes[x.mesh].primitives[0]; return p.mode === 1 ? 0 : j.accessors[p.indices].count / 3; }; const nodes = j.nodes.filter((x) => x.mesh !== undefined);
  const every = nodes.reduce((s, x) => s + tri(x), 0); const tables = nodes.filter((x) => x.extras.category === '家具').reduce((s, x) => s + tri(x), 0);
  expect(told[0]).toBeLessThan(every - tables * 0.7); // four colours, one counts
  // never less than what any choice draws
  const most = await gw(page, () => { let m = 0; for (const c of ['oak', 'blue', 'dark']) for (const d of ['now', 'r1', 'r2']) { document.querySelector(`[data-k="compare-above-show"]`).click(); document.querySelector(`[data-k="compare-colour-${c}"]`).click(); document.querySelector(`[data-k="compare-duct-${d}"]`).click(); m = Math.max(m, window.__gw.review.nodes().length); } return m; });
  expect(most).toBeGreaterThan(100); expect(told[0]).toBeGreaterThanOrEqual(100 * 60);
});

test('what cannot be read is said, and the scenes stay as they were saved', async ({ page }) => {
  const errors = await open(page, { change: (j) => { j.scenes[0].extras.compare.format = 'archview360-compare/9'; } });
  await expect(page.locator('#sr')).toContainText('比較の設定は、この版では読めません'); await scene(page, '室内 青'); expect(await drawn(page)).toContain('TB1');
  const bad = async (change, check) => { await page.setInputFiles('#gw-input', [{ ...glb('2F'), name: 'x.glb', buffer: lib.compareGlb('2F', { change }) }]); await settled(page); await check(); };
  await bad((j) => { // every kind of nonsense at once
    const c = j.scenes[0].extras.compare;
    c.items[0].name = '<img src=x onerror="window.__hit=1">家具の色とても長い名前とても長い名前とても長い名前とても長い名前'; c.items[0].options.push(null, 5, { id: '__proto__', name: 'x' }, { id: 'oak', name: '二つ目' }, { id: '日本語' });
    c.items.push(null, { id: 'constructor', name: '一つだけ', options: [{ id: 'a' }] }, { id: 'duct', options: [{ id: 'a' }, { id: 'b' }] }, { id: 'none' }); c.items[1].default = 'nowhere';
    c.views[1] = { duct: 'nowhere', toString: 'x' }; c.views[2] = null; c.exclude = [null, { duct: 'r2' }, { duct: 'r2', opening: 'nowhere' }, 7]; c.background = { a: 1 };
    const of = (id) => j.nodes.filter((n) => n.extras?.compare?.in?.[id]); of('duct')[0].extras.compare = { in: { duct: ['nowhere'] } }; of('opening')[0].extras.compare = 'x'; of('opening')[0].extras.compare.in = { 未知: ['a'] };
  }, async () => {
    const c = await gw(page, () => window.__gw.review.compare()); expect(c.items.map((i) => i.id)).toEqual(['colour', 'duct', 'opening', 'above']);
    expect(c.items[0].options.map((o) => o.id)).toEqual(['oak', 'blue', 'dark', 'plain']); expect(c.items[0].name.length).toBeLessThanOrEqual(40); expect(c.items[0].options[0].name).toBe('木目'); expect(c.items[1].now).toBe('now'); expect(c.bad).toBe(2);
    await expect(page.locator('#sr')).toContainText('読めない指定の部品：2か所'); expect(await gw(page, () => window.__hit)).toBeUndefined(); await expect(page.locator('#sr img')).toHaveCount(0);
    await key(page, 'compare-opening-closed').click(); await expect(key(page, 'compare-duct-r2')).toBeEnabled();
  });
  await bad((j) => { j.scenes[0].extras.compare = [1]; }, async () => { await expect(page.locator('#sr')).toContainText('この版では読めません'); });
  await bad((j) => { j.scenes[0].extras.compare.items = 'x'; }, async () => { await expect(page.locator('#sr')).not.toContainText('案を見比べる'); });
  expect(errors.filter((e) => !/x:1|404/.test(e))).toEqual([]);
});

test('left out by ?off=compare,background: as it always was', async ({ page }) => {
  await open(page, { query: '?off=compare,background' });
  await expect(page.locator('#sr')).not.toContainText('案を見比べる'); await expect(page.locator('#sr')).not.toContainText('背景');
  await scene(page, '室内 経路1'); expect(await drawn(page)).toContain('DU-r1'); expect((await gw(page, () => window.__gw.look())).key).toBe('dark');
});

test('walking from a scene: its place, height, direction and angle of view', async ({ page }) => {
  const errors = await open(page);
  for (const [name, eye] of [['室内', 1.2], ['机の上から', 1.6], ['視点だけ', 1.7]]) {
    await scene(page, name);
    const was = await gw(page, () => window.__gw.review.view()); await button(page, 'この視点から歩く').click(); await page.waitForTimeout(150);
    const is = await gw(page, () => { const c = window.__gw.review.camera(); c.updateWorldMatrix(true, false); return { matrix: c.matrixWorld.toArray(), projection: c.projectionMatrix.toArray(), pose: window.__gw.pose(), walking: window.__gw.review.state().walking, above: window.__gw.eyeHeight() }; });
    is.matrix.forEach((v, i) => expect(v).toBeCloseTo(was.matrix[i], 4)); // the very same picture
    for (const i of [0, 5]) expect(is.projection[i]).toBeCloseTo(was.projection[i], 4);
    expect(is.walking).toBe(true); expect(is.pose.y).toBeCloseTo(4, 3); expect(is.above).toBeCloseTo(eye, 3); // on the floor, not on the table
  }
  // steps, a floor that is pointed at: at that height; back to the start: as always
  await page.keyboard.down('KeyS'); await page.waitForTimeout(300); await page.keyboard.up('KeyS'); expect(await gw(page, () => window.__gw.eyeHeight())).toBeCloseTo(1.7, 3);
  await page.setViewportSize({ width: 700, height: 900 }); await expect.poll(async () => (await gw(page, () => window.__gw.lens())).fov).toBeGreaterThan(70); // still as wide as the scene
  await page.locator('#gw-reset').click(); expect(await gw(page, () => ({ ...window.__gw.lens(), high: window.__gw.eyeHeight() }))).toMatchObject({ fov: 70, pitch: 0, high: 1.5 });
  expect(errors).toEqual([]);
});

test('walking from a scene: not from the sky, from a parallel view or without a scene', async ({ page }) => {
  await open(page); await expect(button(page, 'この視点から歩く')).toHaveCount(0);
  for (const name of ['平面', '鳥瞰']) { await scene(page, name); await expect(button(page, 'この視点から歩く')).toHaveCount(0); }
  await scene(page, '室内'); await expect(button(page, 'この視点から歩く')).toHaveCount(1);
  await button(page, '中を歩く').click(); await expect(button(page, 'この視点から歩く')).toHaveCount(0); // as before: from the start of the floor
  expect(await gw(page, () => window.__gw.eyeHeight())).toBeCloseTo(1.5, 3);
  await scene(page, '室内'); await button(page, '南').click(); await expect(button(page, 'この視点から歩く')).toHaveCount(0);
  // pushed out of the building by hand while the button still stands: it says so and stays outside
  await scene(page, '室内'); await gw(page, () => { const r = window.__gw.review; r.orbit.dist = 200; r.orbit.pitch = 0.5; r.place(); });
  await button(page, 'この視点から歩く').click(); await expect(page.locator('#gw-msg')).toContainText('立てる床が見つかりません'); expect((await rest(page)).walking).toBe(false);
});

test('VR after a walk from a scene: the eye goes back to 1.5 m', async ({ page }) => {
  await open(page); await scene(page, '室内'); await button(page, 'この視点から歩く').click();
  const out = await gw(page, () => { const g = window.__gw; const p = g.pose(); g.sim.begin(); let s; for (let i = 0; i < 12; i++) s = g.sim.step(1 / 72, { head: { position: [0, 1.1, 0] } }); g.sim.end(); return { p, s, after: g.eyeHeight(), lens: g.lens() }; });
  expect(out.s.eyeHeight).toBeCloseTo(1.5, 3); expect(out.s.pose.x).toBeCloseTo(out.p.x, 3); expect(out.after).toBeCloseTo(1.5, 3); expect(out.lens.fov).toBe(70);
});

test('the background: asked for by the file, chosen by hand, and no part of the model', async ({ page }) => {
  const errors = await open(page);
  const look = () => gw(page, () => window.__gw.look()); const pixel = async (x, y) => { const { PNG } = require('playwright-core/lib/utilsBundle'); const p = PNG.sync.read(await page.screenshot()); const i = (y * p.width + x) * 4; return [...p.data.subarray(i, i + 3)]; };
  expect(await look()).toMatchObject({ key: 'day', kind: 'sky' });
  const what = () => gw(page, () => { const r = window.__gw.review; r.section(0, 5000); const caps = r.caps(); r.section(0, null); const hit = r.ray([5000, 4000, 9000], [5000, 4000, 0]); return JSON.stringify({ caps, hit, s: r.state(), t: [window.__gw.triangles, window.__gw.floorIndex.triangles] }); });
  const first = await what(); const seen = {};
  for (const [k, name] of [['dark', '標準（暗い）'], ['gray', '薄いグレー'], ['white', '白'], ['day', '明るい昼空']]) { await button(page, name).click(); await page.waitForTimeout(120); expect(await what()).toBe(first); seen[k] = await pixel(300, 160); }
  expect(seen.dark).toEqual([32, 32, 32]); expect(seen.white).toEqual([255, 255, 255]); expect(seen.gray).toEqual([217, 219, 222]); expect(seen.day[2]).toBeGreaterThan(180);
  await scene(page, '平面'); await page.waitForTimeout(100); expect(await look()).toMatchObject({ key: 'day', kind: 'day' }); // a parallel view: one colour
  await button(page, '薄いグレー').click(); await page.reload(); await page.waitForFunction(() => window.__gw && window.__gw.ready);
  await page.setInputFiles('#gw-input', [glb('2F')]); await settled(page); expect((await look()).key).toBe('gray'); // kept on this device, before what the file asks for
  // the baked walkthrough: as before
  await page.setInputFiles('#gw-input', [path.join(__dirname, '../fixtures/tiny-room.glb')]); await settled(page); await page.waitForTimeout(100); expect(await look()).toMatchObject({ key: 'dark', kind: 'dark' });
  expect(await gw(page, () => document.body.classList.contains('gw-bright'))).toBe(false); expect(errors).toEqual([]);
});

test('a file that asks for nothing opens dark, as before', async ({ page }) => {
  await open(page, { background: null }); expect((await gw(page, () => window.__gw.look())).key).toBe('dark');
  await page.setInputFiles('#gw-input', [{ name: 'shape_1F.glb', mimeType: 'model/gltf-binary', buffer: fs.readFileSync(path.join(__dirname, '../fixtures/shape_1F.glb')) }]); await settled(page);
  expect((await gw(page, () => window.__gw.look())).key).toBe('dark'); await expect(page.locator('#sr')).not.toContainText('案を見比べる');
});

test('fine quality: the glass of an option comes and goes with it', async ({ page }) => {
  const errors = await open(page); await scene(page, '視点だけ'); await key(page, 'compare-colour-oak').click(); await button(page, 'この視点から歩く').click(); await button(page, '高精細').click();
  const glass = () => gw(page, () => window.__gw.review.quality().glass); await expect.poll(async () => !!(await glass()), { timeout: 15000 }).toBe(true);
  await key(page, 'compare-colour-dark').click(); await expect.poll(async () => !!(await glass()), { timeout: 15000 }).toBe(false);
  await key(page, 'compare-colour-blue').click(); await expect.poll(async () => !!(await glass()), { timeout: 15000 }).toBe(true);
  expect(await gw(page, () => window.__gw.review.quality().mode)).toBe('high'); expect(errors).toEqual([]);
});
