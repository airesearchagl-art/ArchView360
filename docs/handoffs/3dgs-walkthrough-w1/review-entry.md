# Review entry: 3DGS walkthrough mode (W1) — PR #66

> Role: Independent Review Agent (read-only). Read this file first.
> This file holds the Artifact, Contract and Material Facts only (Turn 1).
> Background and design reasoning are in `design-notes.md` and are for Turn 2 only, after your fresh assessment.

## Target

| Item | Value |
|---|---|
| Repository | `airesearchagl-art/ArchView360` |
| PR | #66 (Draft) — https://github.com/airesearchagl-art/ArchView360/pull/66 |
| Task ID | `3dgs-walkthrough-w1` |
| Base | `main` at `8b7a0f84980f07928e5a0afbef4b2967cf9f4c13` (v2.23.0) |
| Code under review | `a3b0b4982a2580d47ce891a7c57aef5808843cce` |
| Review head | The PR head that contains this file. The commit that last changed this file changes only `docs/handoffs/3dgs-walkthrough-w1/`; code equals `a3b0b49…`. If the PR head is later than that, compare the extra commits before reusing evidence. |
| Risk Tier | **Tier 2** (vendors ~11k lines of minified third-party code that runs in the page, including a Blob-URL Worker and inlined WASM). Merge needs an explicit "merge可" from the Review Agent for the exact head. |
| data_model_impact | **CHANGE** — adds an optional top-level `walkthrough` section to `project.json` and accepts 3DGS files inside the project ZIP. Additive; existing fields unchanged. |

## Question (neutral)

Does the diff between the base and the review head meet the Contract below, judged from the Artifact and its evidence?

## Contract

### May change
- Add new files under `walkthrough/`, `vendor/spark/`, `docs/`, `tests/e2e/`.
- In `script.js`: the ZIP import path (`_doImportZipPackage`), a return value at the end of `_doImportWithFiles`, the JSON/ZIP export (3DGS carry-over and toasts), the confirmed clear-all (drops the 3DGS data), and a self-contained walkthrough glue block.
- `docs/project-json.html` (user manual) for the new field.

### Must not change
- Panorama-only behaviour. A ZIP or JSON without 3DGS data must not request anything under `/walkthrough/` or `/vendor/spark/`.
- The existing three.js r169 (`vendor/three.module.min.js`) and the panorama/VR render loop.
- Existing `project.json` fields and their meaning; existing tests (none disabled, skipped or weakened).
- No new network calls to third-party hosts; data loads only from the user's ZIP. No paid or usage-billed service.
- No change to repository settings, CI workflow, `package.json`, version metadata.

### Review points
1. Isolation: Spark runs on its own three.js r180 copy, renderer, canvas and WebXR session, and is loaded only through dynamic `import()` when 3DGS data is present.
2. Correctness of `walkthrough/spec.js`: units (mm/cm/m), axes (`sketchup-z-up` → three `[x, z, -y]`), splat frames (`opencv` / `y-up` / `z-up`), file lookup in the ZIP, clamping, auto mode without a `walkthrough` section.
3. Lifecycle in `walkthrough/walkthrough.js`: open/close, XR session end, renderer/mesh dispose, listener removal, superseded-load guard, keyboard events not leaking to `script.js`.
4. Import flow: cancelled merge (dirty-confirm "cancel") must not set up the walkthrough; a later panorama-only ZIP clears a stale offer.
5. Vendored code: provenance and integrity as recorded in `vendor/spark/README.md` (versions, SHA-256, licenses, the import-path rewrites).
6. Export: ZIP export writes each room's splat file back at its original entry path (stored) and copies the `walkthrough` section verbatim, so the exported ZIP reopens into the same walkthrough; JSON export carries the section only. Check that a new project (clear-all) or another ZIP never exports the previous splats, and that WebGL-context recovery does not drop them.
7. Docs: `docs/walkthrough-3dgs.md` and `docs/project-json.html` match the parser.

### Review mode
反証 (adversarial) recommended for review points 1, 3 and 5.

### Evidence
- CI (GitHub Actions "Playwright smoke tests"): run 49088807614 on `5c56cfd` — 354 passed, 2 failed. One failure was in the new test file (setup mistake, fixed in `24744e9`); the other was `panorama-orientation.spec.js` › "legacy import -> export -> re-import migrates exactly once" (`sampledU` returned `null`, i.e. texture not yet bound when read). Re-run results for the later heads: see the PR checks.
- New spec `tests/e2e/walkthrough-3dgs.spec.js`: parser unit checks; panorama-only ZIP makes no walkthrough/Spark requests; splat-only ZIP opens and renders a synthetic 64-Gaussian `.splat` (numSplats 64, WASD moves, room switch); mixed ZIP offers and returns to panorama; ZIP export round trip (splat bytes equal, section equal, exported ZIP reopens the walkthrough in a fresh tab, JSON export carries the section, panorama-only ZIP afterwards exports no splats); cancelled merge.
- Local: `node --check` on changed JS; parser checked in Node. **Playwright not run locally** (browser download blocked in the cloud environment).
- WebXR cannot run in headless Chromium: **nothing on Quest 3 has been verified**.

## Material Facts

- **Quest 3 Human Gate not done** (merge condition). Steps are in the PR body.
- Real pipeline output (3DGS-360-AutoPipeline `.sog`) has not been loaded; its orientation and scale are assumed (`opencv`, 1 unit = 1 m).
- JSON export cannot carry the splat files themselves (section only; the toast points to the ZIP export). Splat files that no room references are not carried.
- `vendor/spark/spark.module.min.js` is minified upstream code; its first import lines were rewritten to local paths. Review relies on the recorded SHA-256 and the reproduce commands in `vendor/spark/README.md`.
- Branch name uses `feat/` instead of the repository's `feature/` prefix (not renamed, to keep the PR and preview URL).
- Open CI question: the orientation test failure above is on a JSON path this diff does not touch; whether it reproduces is decided by the re-run.

## Stop conditions

- Read-only. Do not push, comment, approve, mark Ready or merge.
- If the review head differs from the head you fetched, or this file's target does not match the PR, stop and report the mismatch.
- Return the result in the format of `02_Prompts/AI_Review/AI_Review_Request_Prompt.md` (総評／良い点／修正必須／修正推奨／後回しでよい改善／リスク・注意点／次にLLM IDEへ渡すべき指示／Obsidianに記録すべき判断), naming the exact head you reviewed.

## Return path

Give the result to the person (S.K.) or the coordinating session; an executor with write access stores it as `docs/handoffs/3dgs-walkthrough-w1/review-<n>.md` and links it from the PR body.
