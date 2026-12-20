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
| Risk Tier | **Tier 1** — a new standalone page plus unmodified vendored three.js add-ons (incl. the Basis WASM transcoder, which runs in a Worker). No change to the panorama viewer, `script.js`, `index.html`, `viewer.html` or `project.json`. |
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
2. `?src=` guard: only same-origin relative paths (no scheme, no `//`, no `..`).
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

- **Quest 3 Human Gate not done.** The real baked model (bake_v4, 69,207 triangles, 4 × 4096² textures; PNG / UASTC / ETC1S variants) stays on the owner's PC and is not in the repository.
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
