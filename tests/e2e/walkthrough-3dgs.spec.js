// 3DGS walkthrough mode (walkthrough/, vendor/spark/).
//
// Covers: the project.json "walkthrough" spec parser (units, axes, file
// lookup, auto mode), the panorama-only ZIP path staying untouched (the
// walkthrough code is never fetched), a splat-only ZIP opening straight into
// the walkthrough and actually loading the splat with Spark, a mixed
// panorama + 3DGS ZIP offering the mode and switching back, the ZIP export
// round trip keeping the 3DGS data, and a cancelled merge not leaving a
// stale offer behind.
//
// The splat fixture is generated here in memory: 64 Gaussians in the
// antimatter15 ".splat" layout (32 bytes each), well under 3 KB — no binary
// fixture is committed. WebXR itself can't run in headless Chromium, so the
// VR path is limited to "the button exists"; locomotion in the headset is a
// manual Quest 3 check (see the PR description).
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const { gotoApp, expectNoErrors, enterEditor } = require('./helpers');

const FIXTURE_A = path.join(__dirname, '..', 'fixtures', 'fixture-a.png');
const FIXTURE_B = path.join(__dirname, '..', 'fixtures', 'fixture-b.png');
const FIXTURE_C = path.join(__dirname, '..', 'fixtures', 'fixture-c.png');

// 4 x 4 x 4 grid of small coloured Gaussians, 0.5 m apart, around the origin.
function buildTinySplat() {
  const n = 64;
  const buf = Buffer.alloc(n * 32);
  let i = 0;
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) for (let z = 0; z < 4; z++) {
    const o = i * 32;
    buf.writeFloatLE((x - 1.5) * 0.5, o);
    buf.writeFloatLE((y - 1.5) * 0.5, o + 4);
    buf.writeFloatLE((z - 1.5) * 0.5, o + 8);
    buf.writeFloatLE(0.05, o + 12);
    buf.writeFloatLE(0.05, o + 16);
    buf.writeFloatLE(0.05, o + 20);
    buf.writeUInt8(60 + x * 60, o + 24);
    buf.writeUInt8(60 + y * 60, o + 25);
    buf.writeUInt8(60 + z * 60, o + 26);
    buf.writeUInt8(255, o + 27);
    // identity quaternion (w, x, y, z) encoded as q * 128 + 128
    buf.writeUInt8(255, o + 28);
    buf.writeUInt8(128, o + 29);
    buf.writeUInt8(128, o + 30);
    buf.writeUInt8(128, o + 31);
    i++;
  }
  return buf;
}

function projectJson(extra) {
  return {
    appVersion: '2.23.0',
    exportedAt: new Date().toISOString(),
    projectName: '架空プロジェクト：3DGSテスト',
    projectInfo: { client: '', author: '', date: '', notes: '' },
    scenes: [], groups: [], floorplans: [], markers: [], compareSets: [],
    ...extra,
  };
}

const WALKTHROUGH = {
  version: 1,
  units: 'mm',
  eyeHeight: 1500,
  start: { position: [0, 0, 3000], yawDeg: 0, splatId: 'room-a' },
  splats: [
    { id: 'room-a', name: '架空ホール', file: 'splats/room-a.splat', splatFrame: 'y-up', splatUnit: 'm' },
    { id: 'room-b', name: '架空会議室', file: 'splats/room-b.splat', splatFrame: 'y-up', splatUnit: 'm',
      start: { position: [0, 0, 2000], yawDeg: 180 } },
  ],
};

async function buildSplatOnlyZip() {
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify(projectJson({ walkthrough: WALKTHROUGH }), null, 2));
  zip.file('splats/room-a.splat', buildTinySplat());
  zip.file('splats/room-b.splat', buildTinySplat());
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function buildMixedZip() {
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify(projectJson({
    scenes: [{ id: 'wt-scene', name: '架空パノラマ', fileName: 'fixture-c.png', flipped: false, floorplanId: null, groupId: null }],
    walkthrough: { units: 'mm', splats: [{ id: 'room-a', file: 'splats/room-a.splat', splatFrame: 'y-up' }] },
  }), null, 2));
  zip.file('panoramas/fixture-c.png', fs.readFileSync(FIXTURE_C));
  zip.file('splats/room-a.splat', buildTinySplat());
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function buildPanoramaOnlyZip() {
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify(projectJson({
    scenes: [{ id: 'pano-only', name: '架空パノラマ', fileName: 'fixture-c.png', flipped: false, floorplanId: null, groupId: null }],
  }), null, 2));
  zip.file('panoramas/fixture-c.png', fs.readFileSync(FIXTURE_C));
  return zip.generateAsync({ type: 'nodebuffer' });
}

function zipFile(name, buffer) {
  return { name, mimeType: 'application/zip', buffer };
}

function wtState(page) {
  return page.evaluate(() => window.__archview360Walkthrough || null);
}

test.describe('3DGS walkthrough', () => {
  test('spec parser: mm / SketchUp axes / file lookup / auto mode', async ({ page }) => {
    await gotoApp(page);
    const r = await page.evaluate(async () => {
      const m = await import('/walkthrough/spec.js');
      const entries = ['project.json', 'splats/hall.sog', 'splats/room1.spz', 'panoramas/a.jpg'];
      return {
        full: m.buildWalkthroughSpec({
          scenes: [{ id: 's' }],
          walkthrough: {
            units: 'mm', axes: 'sketchup-z-up', eyeHeight: 1600,
            start: { position: [1000, 2000, 0], yawDeg: 90, splatId: 'r1' },
            splats: [
              { id: 'hall', file: 'hall.sog' },
              { id: 'r1', file: 'splats/room1.spz', splatUnit: 'mm', position: [0, 0, 3000] },
              { file: 'missing.sog' },
              { file: 'not-a-splat.jpg' },
            ],
          },
        }, entries),
        auto: m.buildWalkthroughSpec(null, entries),
        none: m.buildWalkthroughSpec({ scenes: [] }, ['project.json', 'a.jpg']),
      };
    });

    const s = r.full.spec;
    expect(s.eyeHeight).toBeCloseTo(1.6);
    expect(s.initialRoomId).toBe('r1');
    expect(s.autoStart).toBe(false); // project has panoramas -> offer, don't force
    // SketchUp (x, y, z) mm -> three.js (x, z, -y) m
    expect(s.start.position[0]).toBeCloseTo(1);
    expect(s.start.position[1]).toBeCloseTo(0);
    expect(s.start.position[2]).toBeCloseTo(-2);
    expect(s.rooms.map(x => x.id)).toEqual(['hall', 'r1']);
    expect(s.rooms[0].entry).toBe('splats/hall.sog'); // basename fallback
    expect(s.rooms[1].scaleToMetres).toBeCloseTo(0.001);
    expect(s.rooms[1].position[1]).toBeCloseTo(3); // SketchUp z=3000mm -> y=3m
    expect(r.full.errors).toHaveLength(2);

    expect(r.auto.spec.auto).toBe(true);
    expect(r.auto.spec.autoStart).toBe(true);
    expect(r.auto.spec.rooms.map(x => x.entry)).toEqual(['splats/hall.sog', 'splats/room1.spz']);

    expect(r.none.spec).toBeNull();
  });

  test('panorama-only ZIP never fetches the walkthrough code', async ({ page }) => {
    const fetched = [];
    page.on('request', (req) => {
      const u = req.url();
      if (u.includes('/walkthrough/') || u.includes('/vendor/spark/')) fetched.push(u);
    });
    const errors = await gotoApp(page);
    await page.locator('#zip-import-input').setInputFiles(zipFile('pano.zip', await buildPanoramaOnlyZip()));
    await expect(page.locator('#viewer-layout')).toBeVisible();
    await expect(page.locator('#wt-offer-btn')).toHaveCount(0);
    await expect(page.locator('#wt-overlay')).toHaveCount(0);
    expect(fetched).toEqual([]);
    expectNoErrors(errors);
  });

  test('splat-only ZIP opens the walkthrough, loads the splat, walks and switches rooms', async ({ page }) => {
    await gotoApp(page);
    await page.locator('#zip-import-input').setInputFiles(zipFile('splat.zip', await buildSplatOnlyZip()));

    await expect(page.locator('#wt-overlay')).toBeVisible({ timeout: 20000 });
    await expect.poll(async () => (await wtState(page))?.status, { timeout: 30000 }).toBe('ready');
    let st = await wtState(page);
    expect(st.error).toBeNull();
    expect(st.roomId).toBe('room-a');
    expect(st.rooms).toEqual(['room-a', 'room-b']);
    expect(st.numSplats).toBe(64);
    // start position from project.json: (0, 0, 3000 mm) -> z = 3 m
    expect(st.rig[2]).toBeCloseTo(3);
    await expect(page.locator('#wt-overlay .wt-close')).toHaveText('閉じる');

    // Walk forward (W): yaw 0 faces -Z, so z decreases.
    await page.locator('#wt-overlay canvas').click();
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await wtState(page)).rig[2], { timeout: 5000 }).toBeLessThan(2.9);
    await page.keyboard.up('KeyW');

    // Room switch -> room-b with its own start position.
    await page.locator('#wt-overlay .wt-room').selectOption('room-b');
    await expect.poll(async () => {
      const s = await wtState(page);
      return s.roomId === 'room-b' && s.status === 'ready';
    }, { timeout: 30000 }).toBe(true);
    st = await wtState(page);
    expect(st.rig[2]).toBeCloseTo(2);
    expect(st.yawDeg).toBeCloseTo(180);

    await page.locator('#wt-overlay .wt-close').click();
    await expect(page.locator('#wt-overlay')).toHaveCount(0);
    expect((await wtState(page)).open).toBe(false);
  });

  test('panorama + 3DGS ZIP: opens in panorama mode, offers walkthrough, and returns', async ({ page }) => {
    await gotoApp(page);
    await page.locator('#zip-import-input').setInputFiles(zipFile('mixed.zip', await buildMixedZip()));

    await expect(page.locator('#viewer-layout')).toBeVisible();
    await expect(page.locator('#wt-offer-btn')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('#wt-overlay')).toHaveCount(0);

    await page.click('#wt-offer-btn');
    await expect(page.locator('#wt-overlay')).toBeVisible();
    await expect.poll(async () => (await wtState(page))?.status, { timeout: 30000 }).toBe('ready');
    await expect(page.locator('#wt-overlay .wt-close')).toHaveText('パノラマに戻る');
    await expect(page.locator('#wt-overlay .wt-vr')).toHaveCount(1);

    await page.locator('#wt-overlay .wt-close').click();
    await expect(page.locator('#wt-overlay')).toHaveCount(0);
    await expect(page.locator('#viewer-layout')).toBeVisible();
    await expect(page.locator('#wt-offer-btn')).toBeVisible();

    // Loading a panorama-only ZIP afterwards drops the stale offer.
    await enterEditor(page);
    await page.locator('#zip-import-input').setInputFiles(zipFile('pano.zip', await buildPanoramaOnlyZip()));
    await expect(page.locator('#wt-offer-btn')).toHaveCount(0);
  });

  test('ZIP export keeps the 3DGS data and walkthrough section, and the exported ZIP opens the walkthrough again', async ({ page, context }) => {
    await gotoApp(page);
    await enterEditor(page);
    await page.locator('#zip-import-input').setInputFiles(zipFile('mixed.zip', await buildMixedZip()));
    await expect(page.locator('#wt-offer-btn')).toBeVisible({ timeout: 20000 });

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#export-package-btn', { force: true }),
    ]);
    expect(download.suggestedFilename()).toMatch(/^ArchView360_Project_\d{8}_\d{4}\.zip$/);
    await expect(page.locator('#toast')).toContainText('3DGSデータとウォークスルー設定を含みます');

    const exported = fs.readFileSync(await download.path());
    await download.delete();
    const out = await JSZip.loadAsync(exported);
    expect(out.file('panoramas/fixture-c.png')).not.toBeNull();
    const splat = await out.file('splats/room-a.splat').async('nodebuffer');
    expect(splat.equals(buildTinySplat())).toBe(true);
    const outJson = JSON.parse(await out.file('project.json').async('string'));
    expect(outJson.walkthrough).toEqual({
      units: 'mm', splats: [{ id: 'room-a', file: 'splats/room-a.splat', splatFrame: 'y-up' }],
    });
    expect(outJson.scenes.map(s => s.fileName)).toEqual(['fixture-c.png']);

    // JSON export carries the section only, and says the splats need the ZIP.
    const [jsonDl] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#export-json-btn', { force: true }),
    ]);
    const jsonData = JSON.parse(fs.readFileSync(await jsonDl.path(), 'utf8'));
    await jsonDl.delete();
    expect(jsonData.walkthrough).toEqual(outJson.walkthrough);
    await expect(page.locator('#toast')).toContainText('ZIP書き出しを使ってください');

    // The exported ZIP, opened in a fresh tab, offers and loads the walkthrough.
    const page2 = await context.newPage();
    const errors2 = await gotoApp(page2);
    await page2.locator('#zip-import-input').setInputFiles(zipFile('exported.zip', exported));
    await expect(page2.locator('#viewer-layout')).toBeVisible();
    await expect(page2.locator('#wt-offer-btn')).toBeVisible({ timeout: 20000 });
    await page2.click('#wt-offer-btn');
    await expect.poll(async () => (await wtState(page2))?.status, { timeout: 30000 }).toBe('ready');
    expect((await wtState(page2)).rooms).toEqual(['room-a']);
    await page2.locator('#wt-overlay .wt-close').click();
    expectNoErrors(errors2);
    await page2.close();

    // After a panorama-only ZIP replaces it, export carries no 3DGS data.
    await page.locator('#zip-import-input').setInputFiles(zipFile('pano.zip', await buildPanoramaOnlyZip()));
    await expect(page.locator('#wt-offer-btn')).toHaveCount(0);
    const [panoDl] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#export-package-btn', { force: true }),
    ]);
    const panoOut = await JSZip.loadAsync(fs.readFileSync(await panoDl.path()));
    await panoDl.delete();
    expect(Object.keys(panoOut.files).some(n => /\.splat$/i.test(n))).toBe(false);
    expect(JSON.parse(await panoOut.file('project.json').async('string')).walkthrough).toBeUndefined();
    await expect(page.locator('#toast')).not.toContainText('3DGS');
  });

  test('cancelled merge of a panorama + 3DGS ZIP does not offer the walkthrough', async ({ page }) => {
    await gotoApp(page);
    await enterEditor(page);
    const fileInput = page.locator('#file-input');
    await fileInput.setInputFiles(FIXTURE_A); // empty -> clean, 1 scene
    await fileInput.setInputFiles(FIXTURE_B); // additive -> dirty
    await expect(page.locator('#dirty-indicator')).toBeVisible();

    await page.locator('#zip-import-input').setInputFiles(zipFile('mixed.zip', await buildMixedZip()));
    await expect(page.locator('#dirty-confirm-modal')).toBeVisible();
    await page.click('#dirty-confirm-cancel-btn', { force: true });
    await expect(page.locator('#dirty-confirm-modal')).toBeHidden();
    // Give a (wrongly) resolved import a moment to load the module and offer.
    await page.waitForTimeout(1000);
    await expect(page.locator('#wt-offer-btn')).toHaveCount(0);
    await expect(page.locator('#wt-overlay')).toHaveCount(0);
    expect(await page.evaluate(() => window.__archview360Walkthrough === undefined)).toBe(true);
  });
});
