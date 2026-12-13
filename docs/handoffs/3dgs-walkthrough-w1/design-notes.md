# Design notes: 3DGS walkthrough mode (W1) — Turn 2 only

> Do not send this file in the first review turn. Use it only after the reviewer's fresh assessment, to resolve findings or confirm intent.

## Background

ArchView360 today shows still 360° panoramas rendered per scene (SketchUp → D5 Render) and switches between them in VR. The goal is to walk through one rendered model continuously in Quest 3, standalone, using 3D Gaussian Splatting (trained from D5 renders with the user's own pipeline on an RTX 4090, compressed to SOG). Only free/OSS tools may be used.

## Decisions

- **Renderer: Spark 2.4.0 (MIT, World Labs).** Reads SOG/SPZ/PLY/SPLAT/KSPLAT/RAD, has WebXR support and LOD. It needs three.js ≥ 0.180, while the panorama code is verified on r169 on Quest 3. To avoid touching the verified panorama path, the walkthrough uses its own three r180 copy, renderer, canvas and XR session, loaded by dynamic `import()` only when 3DGS data is present.
- **No build step.** The repo has none, so Spark and three r180 are vendored as ES modules with import paths rewritten to local files.
- **Data stays local.** Splats are read from the user's ZIP with JSZip; no upload and no third-party host.
- **Units and axes.** `project.json` positions default to mm and allow SketchUp's Z-up axes, matching the user's SketchUp habit. Splat files default to the COLMAP/OpenCV frame and metres, which is what common 3DGS trainers output.
- **Auto mode.** Without a `walkthrough` section, each splat file becomes a room, so a ZIP with only a `.sog` works.
- **VR defaults.** Framebuffer scale 0.5 (Spark's XR default) and foveation on, for Quest 3 performance; adjustable with `xrFramebufferScale`.
- **Controls.** Desktop WASD + mouse drag; Quest left stick walks along the head direction, right stick snap-turns (30°), A/X and B/Y switch rooms. No teleport, collision or floor-plan linkage yet.
- **Export.** First shipped as a warning only; replaced in `a3b0b49` by a real carry-over (splats at their original entry paths, stored uncompressed; `walkthrough` section verbatim). Only the deliberate clear-all drops the 3DGS data; recovery paths keep it.

## Roadmap context

W0 policy (done) → **W1 viewer integration (this PR)** → W2 first trial (hallway + 1 room, 20–30 D5 views) → W3 machine quality review (held-out views, PSNR/SSIM/LPIPS) → W4 data-size check on Quest 3 (~700k Gaussians) → W5 storage/distribution (offline cache; APK only if needed; keeping 3DGS in exported ZIPs is done in W1).
