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
4. Floor logic: `castFloor` / `autoStart` / `followFloor` — transparent meshes excluded from floors; step limit; behaviour when no floor is found.
5. WebXR: session start/end restores the desktop camera; snap turn around the head; teleport lands the head (not the rig origin) on the aimed point; B/Y resets.
6. Vendored code: provenance and SHA-256 in `vendor/three-addons/README.md`.

### Review mode
反証 (adversarial) recommended for points 2 and 4.

## Evidence

- New spec `tests/e2e/walkthrough-gltf.spec.js`: page opens without console errors; plain glb (10 triangles, 3 materials, 1 texture, all converted to unlit, auto start on the y = 0 floor); meshopt glb; KTX2 + meshopt glb (1 compressed texture); local file picker + W key walking; external `?src=` refused with no request made.
- Fixtures: `tiny-room.glb` from `make-gltf-fixtures.js`; `tiny-room-meshopt.glb` by gltfpack 1.3 (`-c -kn -km`); `tiny-room-ktx2-meshopt.glb` by gltfpack 1.0 native (`-c -tc -kn -km`).
- Local: `node --check` on the new JS. **Playwright was not run locally** (browser download is blocked in the cloud environment); results come from the PR's CI.
- WebXR cannot run headless: **nothing on Quest 3 has been verified.**

## Material Facts

- **Quest 3 Human Gate not done.** The real baked model (bake_v4, 69,207 triangles, 4 × 4096² textures; PNG / UASTC / ETC1S variants) stays on the owner's PC and is not in the repository.
- No wall collision. Floor following uses up to one downward raycast per 50 ms while moving, without a BVH.
- Draco is not supported (not used by the bake pipeline).
- The page is linked from README and the doc only; there is no button in the main app yet.

## Stop conditions

- Read-only. Do not push, comment, approve, mark Ready or merge.
- If the PR head differs from the head you fetched, stop and report the mismatch.
- Return the result in the format of `02_Prompts/AI_Review/AI_Review_Request_Prompt.md`, naming the exact head you reviewed.

## Return path

Give the result to the person (S.K.) or the coordinating session; an executor with write access stores it as `docs/handoffs/gltf-baked-walkthrough-b2/review-<n>.md` and links it from the PR body.
