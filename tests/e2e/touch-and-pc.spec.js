// The 3D viewer (walkthrough-gltf.html) on phones and tablets, and five things that were awkward on a PC
// (the browser study of 2026-12-29). Touch is Chromium's emulation (size + touch), not Safari.
//   A  the shape review's panel folds to its first line; a phone starts with it folded
//   B  a pad of four buttons walks like W A S D, on a touch screen only, while walking only
//   C  bigger targets for a finger
//   D  help for fingers; help, numbers and messages do not lie over each other or over the buttons
//   1  「中を歩く」 starts in the open, not right in front of a wall; a saved start and #start= still win
//   2  the first view fits the model beside the panel, not under it
//   3  the shape review says how to move
//   4  the top page's footer comes after the cards
//   5  scenes that do not fit the row: ‹ › to reach them
// Fixtures: fictional models made in memory (tests/fixtures/make-start-glb.mjs and the others), no real project data.
const { test, expect } = require('@playwright/test');
const path = require('path');

let starts; let scenes; let room;
test.beforeAll(async () => {
  starts = await import('../fixtures/make-start-glb.mjs');
  scenes = await import('../fixtures/make-scenes-glb.mjs');
  room = await import('../fixtures/make-room-glb.mjs');
});
const FX = (n) => path.join(__dirname, '..', 'fixtures', n);
const glb = (name, buffer) => ({ name, mimeType: 'model/gltf-binary', buffer });
const startFile = (k) => glb(`start_${k}.glb`, starts.startGlb(k));
const PHONE = { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true };
const PHONE_SIDE = { viewport: { width: 750, height: 342 }, hasTouch: true, isMobile: true };
const TABLET = { viewport: { width: 810, height: 1080 }, hasTouch: true, isMobile: true };

const settled = (page) => page.waitForFunction(() => (window.__gw.loaded || window.__gw.error) && !window.__gw.loading, null, { timeout: 30000 });
async function open(page, files, { query = '', mode = null } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`/walkthrough-gltf.html${query}`);
  await page.waitForFunction(() => window.__gw && window.__gw.ready, null, { timeout: 15000 });
  if (mode) await page.selectOption('#gw-mode', mode);
  if (files) { await page.setInputFiles('#gw-input', files); await settled(page); }
  return errors;
}
const shapeFiles = () => [FX('shape_1F.glb'), FX('shape_2F.glb')];
const bakedRoom = () => glb('room_8x6.glb', room.roomGlb());
const box = (page, sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; });
const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
const shown = (page, sel) => page.locator(sel).first().evaluate((e) => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; });
const pose = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__gw.pose())));
const walkButton = (page) => page.locator('#sr').getByRole('button', { name: '中を歩く', exact: true });
// A finger held on an element for ms, through the touch events of the browser (pointerType "touch").
async function hold(page, sel, ms) {
  const cdp = await page.context().newCDPSession(page);
  const b = await box(page, sel); const x = b.l + b.w / 2; const y = b.t + b.h / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
async function tap(page, sel) {
  const b = await box(page, sel); await page.touchscreen.tap(b.l + b.w / 2, b.t + b.h / 2);
}

// ------------------------------------------------------------------ A, B, C, D on a phone
test.describe('phone, upright (390 x 664, touch)', () => {
  test.use(PHONE);

  test('A: the panel starts folded to its first line, and opens and folds again', async ({ page }) => {
    const errors = await open(page, shapeFiles());
    const sr = page.locator('#sr');
    await expect(sr).toHaveClass(/sr-folded/);
    expect((await box(page, '#sr')).h).toBeLessThan(130);
    await expect(walkButton(page)).toBeVisible();
    await expect(sr.locator('.sr-help')).toBeVisible();
    await expect(sr.getByText('見る向き')).toBeHidden();
    expect((await box(page, '#sr')).b).toBeGreaterThan(600); // at the bottom, not over the bar
    await tap(page, '#sr [data-k=fold]');
    await expect(sr).not.toHaveClass(/sr-folded/);
    await expect(sr.getByText('見る向き')).toBeVisible();
    expect((await box(page, '#sr')).h).toBeGreaterThan(200);
    await tap(page, '#sr [data-k=fold]');
    await expect(sr).toHaveClass(/sr-folded/);
    expect(errors).toEqual([]);
  });

  test('B: the pad shows only while walking, and holding ▲ walks forward on the floor', async ({ page }) => {
    const errors = await open(page, shapeFiles());
    expect(await shown(page, '#gw-pad')).toBe(false); // looking from outside
    await tap(page, '#sr [data-k=walk]');
    await expect(walkButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => shown(page, '#gw-pad')).toBe(true);
    expect(overlap(await box(page, '#gw-pad'), await box(page, '#sr'))).toBe(0); // above the folded panel
    const a = await pose(page);
    await hold(page, '#gw-pad [data-move=KeyW]', 700);
    const b = await pose(page);
    const fwd = [-Math.sin(a.yaw), -Math.cos(a.yaw)];
    const along = (b.x - a.x) * fwd[0] + (b.z - a.z) * fwd[1]; const side = Math.abs((b.x - a.x) * fwd[1] - (b.z - a.z) * fwd[0]);
    expect(along).toBeGreaterThan(0.3);
    expect(side).toBeLessThan(0.05);
    expect(b.y).toBeCloseTo(a.y, 3);
    await page.waitForTimeout(400);
    const c = await pose(page);
    expect(Math.hypot(c.x - b.x, c.z - b.z)).toBeLessThan(0.02); // let go: it stops
    await hold(page, '#gw-pad [data-move=KeyA]', 500); // ◀: sideways, to the left
    const d = await pose(page);
    const right = [-fwd[1], fwd[0]]; // as walk() takes it for D
    expect((d.x - c.x) * right[0] + (d.z - c.z) * right[1]).toBeLessThan(-0.15);
    await tap(page, '#sr [data-k=fold]'); // opened: the pad stays above the panel
    await expect.poll(async () => overlap(await box(page, '#gw-pad'), await box(page, '#sr'))).toBe(0);
    expect((await box(page, '#gw-pad')).t).toBeGreaterThanOrEqual((await box(page, '.gw-bar')).b);
    await tap(page, '#sr [data-k=walk]'); // back to looking from outside
    await expect.poll(() => shown(page, '#gw-pad')).toBe(false);
    expect(errors).toEqual([]);
  });

  test('C, D: big targets; the help for fingers; nothing lies over the buttons; the numbers do not catch a finger', async ({ page }) => {
    const errors = await open(page, [bakedRoom()], { mode: 'baked' });
    for (const h of await page.locator('.gw-bar button:visible, .gw-bar select:visible, .gw-bar label.gw-file:visible, .gw-bar a.gw-home:visible').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(40);
    await expect(page.locator('#gw-help .gw-t')).toBeVisible();
    await expect(page.locator('#gw-help .gw-m')).toBeHidden();
    await expect(page.locator('#gw-help')).toContainText('ダブルタップ');
    expect(await shown(page, '#gw-pad')).toBe(true);
    expect(overlap(await box(page, '#gw-help'), await box(page, '#gw-pad'))).toBe(0);
    expect(await shown(page, '#gw-stats')).toBe(false); // narrow: the numbers are left out
    expect(await page.locator('#gw-stats').evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
    // the message is below the bar, lets touches through
    await expect(page.locator('#gw-msg')).toBeVisible();
    const bar = await box(page, '.gw-bar'); const msg = await box(page, '#gw-msg');
    expect(msg.t).toBeGreaterThanOrEqual(bar.b);
    expect(await page.locator('#gw-msg').evaluate((e) => getComputedStyle(e).pointerEvents)).toBe('none');
    expect(errors).toEqual([]);
  });

  test('D: in the shape review the message does not cover the floor buttons or 「中を歩く」', async ({ page }) => {
    const errors = await open(page, shapeFiles());
    await expect(page.locator('#gw-msg')).toBeVisible();
    const msg = await box(page, '#gw-msg');
    for (const sel of ['#gw-floors button >> nth=0', '#gw-floors button >> nth=1', '#sr [data-k=walk]']) {
      const b = await page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e }; });
      expect(overlap(msg, b), sel).toBe(0);
      expect(b.hit, sel).toBe(true);
    }
    // the targets of the panel, opened
    await tap(page, '#sr [data-k=fold]');
    const sizes = await page.locator('#sr').evaluate((sr) => ({
      buttons: [...sr.querySelectorAll('button')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect().height),
      ticks: [...sr.querySelectorAll('label')].filter((e) => e.offsetParent && e.querySelector('input[type=checkbox]')).map((e) => [e.getBoundingClientRect().height, e.querySelector('input').getBoundingClientRect().width]),
      range: [...sr.querySelectorAll('input[type=range]')].map((e) => e.getBoundingClientRect().height),
    }));
    for (const h of sizes.buttons) expect(h).toBeGreaterThanOrEqual(40);
    for (const [h, w] of sizes.ticks) { expect(h).toBeGreaterThanOrEqual(40); expect(w).toBeGreaterThanOrEqual(22); }
    for (const h of sizes.range) expect(h).toBeGreaterThanOrEqual(40);
    // the help of the shape review, for fingers
    await expect(page.locator('#sr .sr-help .gw-t')).toContainText('2本指');
    expect(errors).toEqual([]);
  });
});

test.describe('phone on its side (750 x 342, touch)', () => {
  test.use(PHONE_SIDE);
  test('A, B, D: folded at first, beside the bar; 「中を歩く」 can be pressed at once; the pad walks', async ({ page }) => {
    const errors = await open(page, shapeFiles());
    await expect(page.locator('#sr')).toHaveClass(/sr-folded/);
    const sr = await box(page, '#sr'); const bar = await box(page, '.gw-bar');
    expect(sr.t).toBeGreaterThanOrEqual(bar.b); // not over the second row of the bar
    expect(sr.h).toBeLessThan(140);
    expect(overlap(await box(page, '#gw-msg'), await box(page, '#sr [data-k=walk]'))).toBe(0);
    await tap(page, '#sr [data-k=walk]');
    await expect.poll(() => shown(page, '#gw-pad')).toBe(true);
    expect(overlap(await box(page, '#gw-pad'), await box(page, '#sr'))).toBe(0);
    expect(overlap(await box(page, '#gw-pad'), bar)).toBe(0);
    const a = await pose(page);
    await hold(page, '#gw-pad [data-move=KeyS]', 600); // ▼: back
    const b = await pose(page);
    expect((b.x - a.x) * -Math.sin(a.yaw) + (b.z - a.z) * -Math.cos(a.yaw)).toBeLessThan(-0.25);
    expect(errors).toEqual([]);
  });
});

test.describe('tablet (810 x 1080, touch)', () => {
  test.use(TABLET);
  test('A, D: the panel starts open; walking shows the pad, the numbers above it and the help beside it', async ({ page }) => {
    const errors = await open(page, [bakedRoom()], { mode: 'baked' });
    const pad = await box(page, '#gw-pad'); const stats = await box(page, '#gw-stats'); const help = await box(page, '#gw-help');
    expect(await shown(page, '#gw-stats')).toBe(true);
    expect(overlap(pad, stats)).toBe(0); expect(overlap(pad, help)).toBe(0); expect(overlap(stats, help)).toBe(0);
    await page.selectOption('#gw-mode', 'auto'); await settled(page);
    await page.setInputFiles('#gw-input', shapeFiles()); await settled(page);
    await expect(page.locator('#sr')).not.toHaveClass(/sr-folded/);
    expect(errors).toEqual([]);
  });

  test('B: the pad lets go when the window loses the focus or the page is hidden', async ({ page }) => {
    const errors = await open(page, [bakedRoom()], { mode: 'baked' });
    await expect.poll(() => shown(page, '#gw-pad')).toBe(true);
    const still = async () => { const a = await pose(page); await page.waitForTimeout(300); const b = await pose(page); return Math.hypot(b.x - a.x, b.z - a.z) < 0.02; };
    for (const away of [
      () => page.evaluate(() => window.dispatchEvent(new Event('blur'))),
      () => page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); }),
    ]) {
      const cdp = await page.context().newCDPSession(page);
      const b = await box(page, '#gw-pad [data-move=KeyW]');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.l + b.w / 2, y: b.t + b.h / 2, id: 1 }] }); // held, not let go
      await expect(page.locator('#gw-pad [data-move=KeyW]')).toHaveClass(/gw-held/);
      expect(await still()).toBe(false); // walking
      await away();
      await expect(page.locator('#gw-pad button.gw-held')).toHaveCount(0);
      expect(await still()).toBe(true); // stopped, though the finger is still down
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
      await page.evaluate(() => { delete document.hidden; });
    }
    await hold(page, '#gw-pad [data-move=KeyW]', 400); // and it walks again on the next touch
    await expect(page.locator('#gw-pad button.gw-held')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('B: the pad climbs a stair as the keys do (floors and steps are followed the same way)', async ({ page }) => {
    const { twoStoreyGlb } = require('../fixtures/make-gltf-fixtures.js');
    const errors = await open(page, [glb('two-storey-1F.glb', twoStoreyGlb('1F'))], { query: '#start=-2.5,0,2.5,-90' }); // at the foot of the stair, facing +x
    expect(await page.evaluate(() => window.__gw.start.auto)).toBe('url');
    await hold(page, '#gw-pad [data-move=KeyW]', 2500);
    await expect.poll(async () => (await pose(page)).y, { timeout: 5000 }).toBeGreaterThan(0.9); // up the treads of 0.2 m
    expect(errors).toEqual([]);
  });

  test('B: no pad in VR', async ({ page }) => {
    await open(page, [bakedRoom()], { mode: 'baked' });
    expect(await shown(page, '#gw-pad')).toBe(true);
    await page.evaluate(() => { window.__gw.sim.begin(); window.__gw.sim.step(0.1, { head: { position: [0, 1.6, 0] } }); });
    await expect.poll(() => shown(page, '#gw-pad')).toBe(false);
    await page.evaluate(() => window.__gw.sim.end());
    await expect.poll(() => shown(page, '#gw-pad')).toBe(true);
  });
});

// ------------------------------------------------------------------ the PC (mouse, no touch)
test.describe('PC (1280 x 800, mouse)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('B, C, D: no pad with a mouse; the bar keeps its size; the help is for the mouse', async ({ page }) => {
    const errors = await open(page, [bakedRoom()], { mode: 'baked' });
    await page.mouse.click(400, 400);
    expect(await shown(page, '#gw-pad')).toBe(false);
    await expect(page.locator('#gw-help .gw-m')).toBeVisible();
    await expect(page.locator('#gw-help .gw-t')).toBeHidden();
    expect((await box(page, '#gw-reset')).h).toBeLessThan(36);
    await page.selectOption('#gw-mode', 'auto'); await settled(page);
    await page.setInputFiles('#gw-input', shapeFiles()); await settled(page);
    await walkButton(page).click();
    expect(await shown(page, '#gw-pad')).toBe(false);
    expect(await shown(page, '#gw-stats')).toBe(true);
    expect(errors).toEqual([]);
  });

  test('2: the first view fits the model beside the panel; folding it gives the room back', async ({ page }) => {
    const errors = await open(page, shapeFiles());
    const extent = () => page.evaluate(() => {
      const r = window.__gw.review; const c = r.camera(); c.updateMatrixWorld(); const V = c.position.constructor;
      let l = Infinity; let rt = -Infinity; let t = Infinity; let b = -Infinity;
      for (const m of r.members()) {
        if (m.category === '基準点') continue;
        for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) {
          const p = new V(m.bbox_mm[x][0] / 1000, m.bbox_mm[z][2] / 1000, -m.bbox_mm[y][1] / 1000).project(c);
          const sx = (p.x + 1) / 2 * innerWidth; const sy = (1 - p.y) / 2 * innerHeight;
          l = Math.min(l, sx); rt = Math.max(rt, sx); t = Math.min(t, sy); b = Math.max(b, sy);
        }
      }
      const t0 = r.orbit.target.clone().project(c);
      return { l, r: rt, t, b, mid: (t0.x + 1) / 2 * innerWidth };
    });
    const panel = await box(page, '#sr'); const bar = await box(page, '.gw-bar');
    const e = await extent();
    expect(e.l).toBeGreaterThanOrEqual(0);
    expect(e.r).toBeLessThanOrEqual(panel.l); // the right side is not under the panel
    expect(e.t).toBeGreaterThanOrEqual(bar.b - 1);
    expect(e.b).toBeLessThanOrEqual(800);
    expect(Math.abs(e.mid - panel.l / 2)).toBeLessThan(2);
    await page.locator('#sr [data-k=fold]').click();
    await expect(page.locator('#sr')).toHaveClass(/sr-folded/);
    expect(Math.abs((await extent()).mid - 640)).toBeLessThan(2);
    await page.locator('#sr [data-k=fold]').click();
    expect(Math.abs((await extent()).mid - panel.l / 2)).toBeLessThan(2);
    expect(errors).toEqual([]);
  });

  test('3: the shape review says how to move, from outside and walking', async ({ page }) => {
    await open(page, shapeFiles());
    const help = page.locator('#sr .sr-help');
    await expect(help).toBeVisible();
    await expect(help.locator('.gw-m')).toContainText('ホイール');
    await expect(help.locator('.gw-m')).toContainText('Shift+ドラッグ');
    await expect(help.locator('.gw-t')).toBeHidden();
    await walkButton(page).click();
    await expect(help.locator('.gw-m')).toContainText('W A S D');
    await expect(help.locator('.gw-m')).toContainText('右クリック');
  });

  test('4: the footer of the top page comes after the cards', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.THREE !== undefined, null, { timeout: 30000 });
    const r = await page.evaluate(() => ({ footer: document.querySelector('.footer').getBoundingClientRect().top + scrollY, upload: document.getElementById('upload-section').getBoundingClientRect().bottom + scrollY }));
    expect(r.footer).toBeGreaterThanOrEqual(r.upload - 1);
    // with panoramas open, the viewer still fits the window: no page scroll
    await page.setInputFiles('#file-input', FX('fixture-a.png'));
    await expect(page.locator('#viewer-layout')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);
  });

  test('5: scenes that do not fit: › and ‹ bring the others into view', async ({ page }) => {
    const errors = await open(page, [glb('house_1F.glb', scenes.scenesGlb('1F')), glb('house_2F.glb', scenes.scenesGlb('2F'))]);
    const row = page.locator('#gw-scenes');
    const next = row.locator('.gw-next'); const prev = row.locator('.gw-prev');
    await expect(next).toBeVisible();
    await expect(prev).toBeHidden();
    await expect(row.getByRole('button')).toHaveCount(scenes.SCENES.length + 1); // the arrows are not scene buttons
    const last = row.getByRole('button').last();
    const hit = () => last.evaluate((e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === e && r.right <= innerWidth; });
    expect(await hit()).toBe(false);
    for (let i = 0; i < 5 && !(await hit()); i++) { await next.click(); await page.waitForTimeout(500); }
    expect(await hit()).toBe(true);
    await expect(prev).toBeVisible();
    await last.click(); await settled(page);
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await prev.click(); await page.waitForTimeout(500);
    expect(await row.evaluate((e) => e.scrollLeft)).toBeLessThan(await row.evaluate((e) => e.scrollWidth - e.clientWidth));
    expect(errors).toEqual([]);
  });
});

// ------------------------------------------------------------------ the flat page of the Quest browser
// Its controller points like a finger (app.js NO_BUTTON), so the help is the one for fingers and the
// pad is there while walking (the pointer can press it). The help for VR is there as it always was.
const VR_LINES = ['VR: 左スティック 移動 ／ 右スティック左右 回転 ／ 右トリガー: 指した床へ移動 ／ B・Y: 開始位置へ', 'VR の階の切り替え: 左手の上のパネルを右コントローラーで指して右トリガー'];
test.describe('the flat page of the Quest 3 browser (OculusBrowser)', () => {
  test.use({ viewport: { width: 1280, height: 720 }, userAgent: 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/37.0.0.0.0 SamsungBrowser/4.0 Chrome/132.0.0.0 VR Safari/537.36' });
  test('the help for VR is shown, as before; the help for fingers and the pad while walking', async ({ page }) => {
    const errors = await open(page, [bakedRoom()], { mode: 'baked' });
    await expect(page.locator('body')).toHaveClass(/gw-touch/);
    const text = await page.locator('#gw-help').evaluate((e) => e.innerText);
    for (const line of VR_LINES) expect(text).toContain(line);
    await expect(page.locator('#gw-help .gw-vr')).toBeVisible();
    await expect(page.locator('#gw-help .gw-t')).toBeVisible();
    await expect(page.locator('#gw-help .gw-m')).toBeHidden();
    expect(await shown(page, '#gw-pad')).toBe(true);
    expect(overlap(await box(page, '#gw-help'), await box(page, '#gw-pad'))).toBe(0);
    expect(errors).toEqual([]);
  });
});

test.describe('PC: the help as it was', () => {
  test('with a mouse, the help reads exactly as before (the mouse lines, then the VR lines)', async ({ page }) => {
    await open(page, [bakedRoom()], { mode: 'baked' });
    await expect(page.locator('body')).not.toHaveClass(/gw-touch/);
    expect(await page.locator('#gw-help').evaluate((e) => e.innerText.trim())).toBe(['ドラッグ: 見回す ／ W A S D・矢印: 移動 ／ Shift: 速く ／ 床を右クリック（タッチはダブルタップ）: そこへ移動 ／ 上の 1F・2F…: 階の切り替え', ...VR_LINES].join('\n'));
  });
});

test.describe('PC (1920 x 1080)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  test('5: every scene fits: no arrows', async ({ page }) => {
    await open(page, [glb('house_1F.glb', scenes.scenesGlb('1F')), glb('house_2F.glb', scenes.scenesGlb('2F'))]);
    await expect(page.locator('#gw-scenes .gw-next')).toBeHidden();
    await expect(page.locator('#gw-scenes .gw-prev')).toBeHidden();
  });
});

// ------------------------------------------------------------------ 1: where walking starts
// Distance (m, on the plan) from the eye to the nearest member that stands at eye height.
const roomAround = (page) => page.evaluate(() => {
  const { x, y, z } = window.__gw.start; const p = [x * 1000, -z * 1000]; const eye = y * 1000 + 1500; let near = Infinity;
  for (const m of window.__gw.review.members()) {
    const [lo, hi] = m.bbox_mm; if (m.category === '基準点' || lo[2] > eye || hi[2] < eye - 1200) continue;
    const dx = Math.max(lo[0] - p[0], 0, p[0] - hi[0]); const dy = Math.max(lo[1] - p[1], 0, p[1] - hi[1]);
    near = Math.min(near, Math.hypot(dx, dy) / 1000);
  }
  return near;
});
const startOf = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__gw.start)));

test.describe('1: where walking starts', () => {
  test('the sample building: in the open, looking where the floor goes on', async ({ page }) => {
    const errors = await open(page, [FX('shape_1F.glb')]);
    const s = await startOf(page);
    expect(s).toMatchObject({ auto: 'floor', pick: 'open' });
    expect(await roomAround(page)).toBeGreaterThanOrEqual(1.0); // was 0.025 m from a partition
    expect(s.ahead).toBeGreaterThanOrEqual(2.5);
    await walkButton(page).click();
    // the floor is seen ahead: a ray through the lower middle of the window meets the floor within the room
    const floorSeen = await page.evaluate(() => window.__gw.review.pickAt(innerWidth * 0.3, innerHeight * 0.92));
    expect(floorSeen && floorSeen.part.info.members[floorSeen.index].category).toBe('床');
    expect(errors).toEqual([]);
  });

  for (const [name, check] of [
    ['furnished', (s, around) => { expect(s.pick).toBe('open'); expect(around).toBeGreaterThanOrEqual(0.9); }],
    ['small', (s) => { expect(s.pick).toBe('open'); expect([s.x, s.z].map((v) => Math.round(v * 10) / 10)).toEqual([1.5, -1.5]); expect(s.yaw).not.toBe(0); }], // the middle stays; it looks across
    ['corridor', (s) => { expect(s).toMatchObject({ pick: 'centre', yaw: 0 }); }], // the middle of it, looking along it: as before
    ['closet', (s) => { expect(s).toMatchObject({ pick: 'centre', yaw: 0 }); }], // too small to be better: as before
  ]) {
    test(`a fictional room: ${name}`, async ({ page }) => {
      const errors = await open(page, [startFile(name)]);
      const s = await startOf(page);
      expect(s.auto).toBe('floor');
      check(s, await roomAround(page));
      expect(errors).toEqual([]);
    });
  }

  test('a model with nothing to stand on: the middle of its box, as before', async ({ page }) => {
    await open(page, [startFile('nofloor')]);
    expect(await startOf(page)).toMatchObject({ auto: 'bbox', yaw: 0 });
  });

  test('floors shown together: the start is on the floor asked for, in the open', async ({ page }) => {
    const errors = await open(page, [startFile('stacked1F'), startFile('stacked2F')]);
    await page.locator('#sr').getByRole('button', { name: '全階を表示', exact: true }).click(); await settled(page);
    let s = await startOf(page);
    expect(Math.abs(s.y)).toBeLessThan(0.01);
    expect(await roomAround(page)).toBeGreaterThanOrEqual(1.0);
    await page.locator('#gw-floors button', { hasText: '2F' }).click(); await settled(page);
    s = await startOf(page);
    expect(s.y).toBeCloseTo(3, 2);
    expect(await roomAround(page)).toBeGreaterThanOrEqual(1.0);
    expect(errors).toEqual([]);
  });

  test('a saved start and #start= still come first, unchanged', async ({ page }) => {
    const file = startFile('furnished');
    await page.goto('/walkthrough-gltf.html'); await page.waitForFunction(() => window.__gw && window.__gw.ready);
    await page.evaluate(([k]) => localStorage.setItem(k, JSON.stringify({ x: 1.25, y: 0, z: -0.25, yaw: 0.5 })), [`gw-start:${file.name}:${file.buffer.length}`]);
    await page.setInputFiles('#gw-input', [file]); await settled(page);
    expect(await startOf(page)).toEqual({ x: 1.25, y: 0, z: -0.25, yaw: 0.5, auto: 'saved' });
    await page.goto('/walkthrough-gltf.html#start=2,0,-3,45'); await page.waitForFunction(() => window.__gw && window.__gw.ready);
    await page.setInputFiles('#gw-input', [file]); await settled(page);
    const s = await startOf(page);
    expect(s).toMatchObject({ x: 2, y: 0, z: -3, auto: 'url' });
    expect(s.yaw).toBeCloseTo(Math.PI / 4, 9);
  });

  // Faces that reach far past the floors (here 1 km, slanted, crossing the room at eye level) are cut to
  // the grid over the floors: the search stays short (it took 10 s before), and its answer is kept.
  test('a far-reaching slanted face: the start search stays short and is not thrown away', async ({ page }) => {
    await page.addInitScript(() => { window.__long = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ type: 'longtask', buffered: true }); } catch { /* no long tasks here */ } });
    const errors = await open(page, [startFile('probe')]);
    expect(Math.max(0, ...(await page.evaluate(() => window.__long)))).toBeLessThan(3000); // no long freeze
    const s = await startOf(page); const search = await page.evaluate(() => window.__gw.openStart);
    expect(s.auto).toBe('floor');
    expect(search.end).not.toBe('time');
    expect(search.ms).toBeLessThan(2000);
    expect(errors).toEqual([]);
  });

  // One stray point very far out (here 1e16 m) made the counts too large to step through, and the tab hung.
  test('a stray point far away: the file opens and the search ends', async ({ page }) => {
    test.setTimeout(60000);
    const errors = await open(page, [startFile('stray')]);
    const s = await startOf(page); const search = await page.evaluate(() => window.__gw.openStart);
    expect(s.auto).toBe('floor');
    expect(search.end).not.toBe('time');
    expect(search.ms).toBeLessThan(2000);
    expect(errors).toEqual([]);
  });

  test('when the search runs out of time, the start is the one it always was', async ({ page }) => {
    await page.goto('/walkthrough-gltf.html'); await page.waitForFunction(() => window.__gw && window.__gw.ready);
    await page.evaluate(() => { window.__gw.openMs = 0; });
    await page.setInputFiles('#gw-input', [startFile('small')]); await settled(page);
    expect(await page.evaluate(() => window.__gw.openStart.end)).toBe('time');
    const s = await startOf(page);
    expect(s).toMatchObject({ auto: 'floor', pick: 'centre', yaw: 0 });
    expect(s.clear).toBeUndefined();
    // the same room with time enough: the better start (the middle, looking across), so the cap was what changed it
    await page.evaluate(() => { window.__gw.openMs = null; });
    await page.goto('/walkthrough-gltf.html'); await page.waitForFunction(() => window.__gw && window.__gw.ready);
    await page.setInputFiles('#gw-input', [startFile('small')]); await settled(page);
    expect(await page.evaluate(() => window.__gw.openStart.end)).toBe('open');
    const t = await startOf(page);
    expect(t.pick).toBe('open');
    expect([t.x, t.z]).toEqual([s.x, s.z]);
  });

  test('the baked mode starts in the open too', async ({ page }) => {
    const errors = await open(page, [bakedRoom()], { mode: 'baked' });
    const s = await startOf(page);
    expect(s).toMatchObject({ auto: 'floor', pick: 'open' });
    expect(s.clear).toBeGreaterThanOrEqual(1.0);
    expect(errors).toEqual([]);
  });
});
