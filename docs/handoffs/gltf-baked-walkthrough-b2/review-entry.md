# Review entry: baked glTF walkthrough page (B2)

> Role: Independent Review Agent (read-only). Read this file first.

## Target

| Item | Value |
|---|---|
| Repository | `airesearchagl-art/ArchView360` |
| PR | Draft PR from `feature/gltf-baked-walkthrough` (number in the PR body) |
| Task ID | `gltf-baked-walkthrough-b2` |
| Base | `main` at `8b7a0f84980f07928e5a0afbef4b2967cf9f4c13` |
| Code under review | The PR head named in the PR body |
| Risk Tier | **Tier 2** (set by the independent review of 601cd0c; the author's first call was Tier 1). Merging deploys to production; the page is a new input surface for the user's own files with a privacy boundary (read on the device, sent nowhere); `?src=` is a URL-driven fetch path; third-party WASM and a Worker go to production. Security, privacy and production → Tier 2 under DevVault_Review_Depth_Tiering "Tier判定の境界". No change to the panorama viewer, `script.js`, `index.html`, `viewer.html` or `project.json`. |
| data_model_impact | **NONE** — no project data format is read or written. A start position is kept in the browser's `localStorage` under `gw-start:<file name>:<size>`. |

## Question (neutral)

Does the diff meet the Contract below, judged from the Artifact and its evidence?

## Contract

### May change
- New: `walkthrough-gltf.html`, `walkthrough-gltf/app.js`, `vendor/three-addons/**`, `docs/walkthrough-gltf.md`, `docs/handoffs/gltf-baked-walkthrough-b2/**`, `tests/e2e/walkthrough-gltf.spec.js`, `tests/fixtures/make-gltf-fixtures.js`, `tests/fixtures/tiny-room*.glb`.
- `tests/server.js`: MIME types for `.wasm` and `.glb` only.
- `README.md`: a short pointer section.

### Must not change
- The panorama viewer and its VR path (`index.html`, `script.js`, `viewer.html`, `style.css`, `vendor/three.module.min.js`, `vendor/three-global.js`).
- PR #66 and its branch.
- Existing tests (none disabled, skipped or weakened); CI workflow; `package.json`; version metadata; `vercel.json`.
- No network calls to third-party hosts. The model is read only from a local file or a same-origin relative `?src=`.
- No real project data in the repository (fixtures are self-generated).

### Review points
1. Isolation: the page loads only three r169 from `vendor/` via an import map; nothing in the main app loads `vendor/three-addons/`.
2. `?src=` guard: the URL as the browser resolves it (`new URL(src, location.href)`) must have the page's origin and an http(s) scheme; that URL is what is fetched (Follow-up 2). URIs inside a glb other than `data:` / `blob:` are not fetched.
3. Unlit conversion (`toUnlit`): baked image taken from `map` or `emissiveMap`; transparency, side, alphaTest kept; one converted material per source material; PBR materials disposed.
4. Floor logic: `buildFloorIndex` / `settleFloor` / `walk` / `autoStart` — transparent meshes excluded from floors; step limit 0.30 m up and down; behaviour when no floor is found (height kept, nothing blocks or drops).
5. WebXR: session start/end restores the desktop camera; stick direction = rig turn + headset yaw (`viewYaw`); snap turn around the eye; teleport lands the eye (not the rig origin) on the aimed point; B/Y resets; eye height 1.5 m above the floor through the `lift` group.
7. Floors: several files → one floor each (label from the file name); only the shown floor is parsed, the previous one is disposed first; DOM buttons and the VR panel call the same `selectFloor`.
6. Vendored code: provenance and SHA-256 in `vendor/three-addons/README.md`.

### Review mode
反証 (adversarial) recommended for points 2 and 4.

## Evidence

- New spec `tests/e2e/walkthrough-gltf.spec.js`: page opens without console errors; plain glb (10 triangles, 3 materials, 1 texture, all converted to unlit, auto start on the y = 0 floor); meshopt glb; KTX2 + meshopt glb (1 compressed texture); local file picker + W key walking; external `?src=` refused with no request made.
- Fixtures: `tiny-room.glb` from `make-gltf-fixtures.js`; `tiny-room-meshopt.glb` by gltfpack 1.3 (`-c -kn -km`); `tiny-room-ktx2-meshopt.glb` by gltfpack 1.0 native (`-c -tc -kn -km`).
- Local (first head): `node --check` on the new JS. Playwright was not run locally then (browser download is blocked in the cloud environment); results came from the PR's CI.
- WebXR cannot run headless: **nothing on Quest 3 has been verified.**

## Material Facts

- **Quest 3 Human Gate: done by the owner (S.K.) for the Follow-up 1 behaviour** (see Follow-up 2). Before that it had not been done. The real baked model (bake_v4, 69,207 triangles, 4 × 4096² textures; PNG / UASTC / ETC1S variants) stays on the owner's PC and is not in the repository.
- No wall collision. Floor following uses a 2D grid of the model's horizontal triangles (built once per model), not mesh raycasts; teleport aim still raycasts the meshes at 10 Hz.
- Draco is not supported (not used by the bake pipeline).
- The page is linked from README and the doc only; there is no button in the main app yet.

## Stop conditions

- Read-only. Do not push, comment, approve, mark Ready or merge.
- If the PR head differs from the head you fetched, stop and report the mismatch.
- Return the result in the format of `02_Prompts/AI_Review/AI_Review_Request_Prompt.md`, naming the exact head you reviewed.

## Return path

Give the result to the person (S.K.) or the coordinating session; an executor with write access stores it as `docs/handoffs/gltf-baked-walkthrough-b2/review-<n>.md` and links it from the PR body.

## Follow-up 1 — after the first Quest 3 walk (2026-12-21)

The owner walked the full-building bake (one ETC1S glb per floor, 1F / 2F / 3F) on Quest 3 and asked for three control fixes. The Contract above is unchanged: the same files change.

| Fix | Cause / change |
|---|---|
| 1. Stick direction after snap turns | The stick used `renderer.xr.getCamera().getWorldDirection()`. That camera has no parent, so the call rebuilt its world matrix in the tracked space and dropped the rig's turn; after a 180° turn, forward went backwards. Now forward = yaw of (rig turn × headset pose), the same for snap-turn pivot and teleport (`headWorld`, `viewYaw`). |
| 2. Eye height | The eye is 1.5 m above the floor under it (was 1.6 m on desktop, the wearer's own height in VR). In VR a `lift` group between rig and camera/controllers sets it exactly on entering VR, on a floor change and on B/Y, and drifts back over ~3 s otherwise. The floor is found under the eye (not the rig origin) with a 2D grid of horizontal triangles, checked every 0.1 m of travel. Step limit 0.30 m up and down (was 0.45 m). No floor within the limit: keep the height and go on. |
| 3. Floor switching | `multiple` on the file input; floors labelled from the file name (`1F`, `B1F`…), sorted; buttons in the top bar and a panel on the left controller (point with the right controller, right trigger). Switching disposes the shown floor before parsing the next; the eye lands on the floor's start point at 1.5 m. |

Evidence (this follow-up):
- New tests in `tests/e2e/walkthrough-gltf.spec.js` (two-storey fixture built in memory by `make-gltf-fixtures.js`): floor buttons; stair up and down (0.2 m risers); 0.5 m bench not climbed and height kept past the floor edge; simulated VR (`window.__gw.sim` runs the same `xrStep` as a session): direction after six snap turns and with the head turned, pivot on the eye, eye 1.5 m for a seated wearer, the panel switching floors.
- Mutation check: with forward taken from the headset yaw only (the old behaviour), the direction test fails (moved -0.70 m instead of +0.7 m).
- `tests/fixtures/make-gltf-fixtures.js` still writes a byte-identical `tiny-room.glb`.
- Local Playwright run on Windows (Chromium 1228) — see the PR body for the counts on the reviewed head.
- Owner's PC only (real files, not in the repository): the three per-floor glbs opened together; auto start on each floor's own level (1F y = -0.085, 2F 4.498, 3F 8.700), eye 1.5 m above it; floor index 120–142 k triangles in 43–60 ms; 6 m walks with the floor found throughout; JS heap after GC 813 / 565 / 565 / 814 MB for 1F → 2F → 3F → 1F (the previous floor is freed).
- Not verified: anything on Quest 3 itself (panel placement on the hand, readability, multi-select in the Quest file picker, timings).

## Follow-up 2 — independent review of 601cd0c (2026-12-21)

The review ([independent-review-601cd0c.md](independent-review-601cd0c.md), fresh-context, adversarial) found one blocking issue; the request ([fix-request-001.md](fix-request-001.md)) also asked for six recommended changes. Both files are copied here from the branch `handoff/pr67-independent-review-601cd0c`. Risk Tier is now **Tier 2** (Target table).

| Finding | Action |
|---|---|
| **F1 (must)** `?src=` guard bypassed by `/\host`, `\\host`, a leading space or tab, `/\t/host` | **Fixed.** `loadFromQuery` resolves `new URL(src, location.href)` and refuses it unless its origin is the page's origin and its scheme is http(s); the fetch uses that URL. Tests: the five bypass forms each show the refusal and no request reaches `evil.test`; a same-site form (`/tests/fixtures/./tiny-room.glb`) still loads. |
| F2 URIs inside a glb were fetched | **Fixed.** `GLTFLoader` and `KTX2Loader` share a `LoadingManager` whose URL modifier passes `data:`, `blob:` and the page's own transcoder folder only; anything else becomes an empty `data:` URL (nothing is requested). The count is shown after loading (「glb の中の外部参照 N 件は読み込んでいません」) and kept in `__gw.blockedUris`. Test: a glb whose image points to `https://example.com/…` loads, 1 blocked, no request to example.com. |
| F3 `unlitCache` kept the previous floor | **Fixed.** `disposeModel()` clears it, so the previous floor's materials and textures can be freed while the next floor is parsed and after a failed load. Test: after a failed load nothing is cached (`__gw.unlitCached()` 0). |
| F4 broken `#start=` stopped the file from opening | **Fixed.** Decoding is in a try; 3 or 4 parts, none empty, all finite and within ±100 km; otherwise ignored and the automatic start is used. Test: six broken hashes (`%E0%A4%A`, `,,`, two parts, `1e308`, five parts, letters). |
| CI did not cover opening floors one at a time (the Quest path) | **Added** a test: 1F, then 2F as a separate pick → floors [1F, 2F], 2F shown at y 3 with the eye at 4.5 m; back to 1F; 2F picked again replaces it (still two floors). |
| Licence texts for ktx-parse, zstddec (MIT) and the Basis transcoder (Apache-2.0) | **Added** `vendor/three-addons/THIRD-PARTY-NOTICES.md`: full MIT texts for ktx-parse and meshoptimizer (copied from their npm packages on the owner's PC: ktx-parse 1.1.0, meshoptimizer 1.2.0, same authors and licences as the copies in three@0.169.0); zstddec and Basis Universal: upstream locations (the full texts were not available offline). No vendored file changed. |
| PR body and docs out of date | **Updated.** Quest 3 gate (below); the Quest procedure is now "pick the floor files one at a time" (`docs/walkthrough-gltf.md`, the page's drop text), with multi-select as the PC option. |
| F5 10 Hz mesh raycast in VR, F6 saved-start y/z/yaw checks, F7 details, `window.__gw.sim` and other test hooks in production, wall collision, Draco | **Deferred** (not in this follow-up). |

Quest 3 Human Gate (owner, S.K., on Quest 3 with the full-building bake, one ETC1S glb per floor; this was the behaviour of head 601cd0c — the Follow-up 2 and 3 changes have not been checked on Quest 3): after right-stick turns the left stick walks where the eye looks; eye 1.5 m above the floor; stairs OK; walking into a bench keeps the height (acceptable for now). The Quest file picker cannot select several files; adding the floor files one at a time switches floors as intended.

Evidence (this follow-up):
- Local Playwright on Windows (Chromium 1228): `tests/e2e/walkthrough-gltf.spec.js` 21 passed (11 before, 10 new).
- Mutation checks: with the 601cd0c `app.js`, the five F1 tests, the F2 test and the F4 test fail; with the new `app.js` minus the `unlitCache.clear()` in `disposeModel()`, the F3 test fails (1 cached instead of 0).
- `node --check` on `app.js` (as a module), the spec and the fixture script. `make-gltf-fixtures.js` still writes a byte-identical `tiny-room.glb` (SHA-256 061ea43c…); the new `externalUriGlb()` is built in memory only.
- Not changed: `index.html`, `script.js`, `viewer.html`, `style.css`, `vercel.json`, `vendor/three.module.min.js` and the other existing vendor files, the vendored add-ons themselves, PR #66.

## Follow-up 3 — independent re-review of 7357682 (2026-12-21)

A second fresh-context independent review (chain: full@601cd0c + delta@601cd0c..7357682) found no must-fix items and three recommendations. Changes in this follow-up:

| Finding | Action |
|---|---|
| R1 a same-site `?src=` path that redirects could be followed to another host | **Fixed.** The `?src=` fetch uses `redirect: 'error'`. Not covered by an e2e test (the test server has no redirect route). |
| R3 licence notices: meshoptimizer year range, zstddec / Apache-2.0 texts only linked | **Updated** `vendor/three-addons/THIRD-PARTY-NOTICES.md`: full zstddec text (MIT, with the Zstandard BSD text it carries; from npm zstddec 0.1.0) and the full Apache License 2.0 text (copied from npm typescript 5.6.3's LICENSE.txt); a note that the bundled meshopt decoder says 2016-2022 while the copied text keeps the npm package's range. No vendored file changed. |
| R4 the Quest 3 gate was of the 601cd0c behaviour | **Clarified** above and in the PR body. A short Quest 3 check of one ETC1S floor on this head is recommended, because the loader's URL handling (F2) is on every load path. |

Deferred, as before: F5–F7, test hooks in production, wall collision, Draco; the transcoder allow-check is a same-site path prefix (never another host); the refusal message wording.
