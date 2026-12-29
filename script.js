'use strict';

/* ============================================================
 * ArchView360
 * Three.js 0.169.0 ローカル同梱
 * （vendor/three.module.min.js + vendor/three-global.js シム経由で
 *   window.THREE として公開される。WebXR-Sandbox 実機検証と同一バージョン）
 * ============================================================ */

// ============================================================
// HistoryManager — Undo/Redo foundation (not yet wired to any
// editing operation; this commit only adds the stack + registration
// API described in the Roadmap task).
// ============================================================
//
// Kept as a standalone, DOM/THREE-free class (defined outside init())
// rather than in a separate file, since index.html can't gain a new
// <script> tag to load one and this app has no bundler/module loader —
// script.js itself is loaded as a single classic script. Being
// self-contained also means it's independently testable without
// waiting on THREE.js/app init.
//
// Command-pattern, not snapshot-based: the existing ~30 mutation call
// sites (markProjectDirty() callers across scenes/markers/floorplans/
// groups/compareSets/projectInfo) each already know their own
// before/after values at the point of mutation (e.g. a rename handler
// has both the old and new name in scope). Capturing an {undo, redo}
// closure pair right there is a small, local addition per call site
// when that wiring happens later. A snapshot/diff approach would need
// a generic deep-clone of heterogeneous state (including scene
// blobUrl/File references that can't be JSON-cloned) and a separate
// diffing step, which is more machinery than this foundation needs
// before any real operation is connected.
//
// Intentionally NOT in scope for undo/redo (per the Roadmap task):
// Import/Export (JSON/ZIP) — these load/save whole-project state, not
// a single editing action; Viewer/Editor mode switching — never
// mutates project data; Dirty State itself — a derived indicator, not
// an editable value.
class HistoryManager {
  constructor({ maxSize = 100, onChange } = {}) {
    this.maxSize = maxSize;
    this._undoStack = [];
    this._redoStack = [];
    // Optional UI-notification hook: called after every stack change
    // (push/undo/redo — including a failed undo/redo, since the entry
    // still moves between/back onto a stack — and clear), so a caller
    // can keep e.g. button disabled-state in sync without polling
    // canUndo()/canRedo() itself. Never called from inside this class
    // for any other reason, and this class never touches the DOM —
    // the callback is the caller's own function.
    this.onChange = typeof onChange === 'function' ? onChange : null;
  }

  _notify() {
    if (this.onChange) this.onChange();
  }

  // Registers an action that has ALREADY been applied. `entry.undo()`
  // reverts it, `entry.redo()` re-applies it; neither runs at
  // registration time. `entry.label` is optional, for future UI/debug
  // display only. Pushing a new entry always clears the redo stack —
  // the standard rule that a fresh action invalidates the redone-away
  // branch of history.
  push(entry) {
    if (!entry || typeof entry.undo !== 'function' || typeof entry.redo !== 'function') {
      throw new TypeError('HistoryManager.push() requires an { undo, redo } entry');
    }
    this._undoStack.push({ label: entry.label || null, undo: entry.undo, redo: entry.redo });
    if (this._undoStack.length > this.maxSize) this._undoStack.shift();
    this._redoStack.length = 0;
    this._notify();
  }

  canUndo() { return this._undoStack.length > 0; }
  canRedo() { return this._redoStack.length > 0; }

  undo() {
    if (!this.canUndo()) return false;
    const entry = this._undoStack.pop();
    try {
      entry.undo();
    } catch (err) {
      this._undoStack.push(entry); // failed — keep it on the undo side, not lost
      this._notify();
      throw err; // never swallowed; caller decides how to handle it
    }
    this._redoStack.push(entry);
    this._notify();
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    const entry = this._redoStack.pop();
    try {
      entry.redo();
    } catch (err) {
      this._redoStack.push(entry); // failed — keep it on the redo side, not lost
      this._notify();
      throw err; // never swallowed; caller decides how to handle it
    }
    this._undoStack.push(entry);
    this._notify();
    return true;
  }

  clear() {
    this._undoStack.length = 0;
    this._redoStack.length = 0;
    this._notify();
  }

  get undoCount() { return this._undoStack.length; }
  get redoCount() { return this._redoStack.length; }
}
// Exposed for testing only (class declarations aren't auto-global like
// function/var); never referenced by any UI or editing code in this
// commit.
window.HistoryManager = HistoryManager;

function init() {
  if (typeof THREE === 'undefined') {
    show('threejs-error');
    hide('upload-section');
    return;
  }

  // ---- Helpers ----
  function $(id) { return document.getElementById(id); }
  function show(id) { $(id).style.display = ''; }
  function hide(id) { $(id).style.display = 'none'; }
  function showEl(el) { el.style.display = ''; }
  function hideEl(el) { el.style.display = 'none'; }

  // ---- DOM refs ----
  const uploadSection      = $('upload-section');
  const viewerLayout       = $('viewer-layout');
  const dropZone           = $('drop-zone');
  const fileInput          = $('file-input');

  // Single toolbar
  const toolbarSingle      = $('toolbar-single');
  const addImgBtn          = $('add-img-btn');
  const updateSceneBtn     = $('update-scene-btn');
  const splitCompareBtn    = $('split-compare-btn');
  const sliderCompareBtn   = $('slider-compare-btn');
  const flipBtn            = $('flip-btn');
  const autorotateBtn      = $('autorotate-btn');
  const resetBtn           = $('reset-btn');
  const fullscreenBtn      = $('fullscreen-btn');
  const fullscreenIcon     = $('fullscreen-icon');
  const backBtn            = $('back-btn');
  const undoBtn            = $('undo-btn');
  const redoBtn            = $('redo-btn');

  // Compare toolbar
  const toolbarCompare     = $('toolbar-compare');
  const exitCompareBtn     = $('exit-compare-btn');
  const switchToSplitBtn   = $('switch-to-split-btn');
  const switchToSliderBtn  = $('switch-to-slider-btn');
  const pickerBtnA         = $('picker-btn-a');
  const pickerBtnB         = $('picker-btn-b');
  const pickerThumbA       = $('picker-thumb-a');
  const pickerThumbB       = $('picker-thumb-b');
  const pickerNameA        = $('picker-name-a');
  const pickerNameB        = $('picker-name-b');
  const flipABtn           = $('flip-a-btn');
  const flipBBtn           = $('flip-b-btn');
  const swapAbBtn          = $('swap-ab-btn');
  const syncBtn            = $('sync-btn');
  const saveSetBtn         = $('save-set-btn');
  const layoutLrBtn        = $('layout-lr-btn');
  const layoutTbBtn        = $('layout-tb-btn');
  const splitLayoutSep     = $('split-layout-sep');
  const compareAutorotBtn  = $('compare-autorotate-btn');
  const compareResetBtn    = $('compare-reset-btn');
  const compareFsBtn       = $('compare-fullscreen-btn');

  // Sidebar
  const addSceneBtn        = $('add-scene-btn');
  const clearAllBtn        = $('clear-all-btn');
  const sceneListEl        = $('scene-list');
  const sceneCounter       = $('scene-counter');
  const compareSetsPanelEl = $('compare-sets-panel');
  const compareSetsList    = $('compare-sets-list');
  const compareSetsEmpty   = $('compare-sets-empty');

  // Picker dropdown
  const pickerDropdown     = $('picker-dropdown');
  const pickerDropdownList = $('picker-dropdown-list');

  // FloorMap Navigator
  const floormapNavigator  = $('floormap-navigator');
  const floormapFpTabs     = $('floormap-fp-tabs');
  const floormapOrientBar  = $('floormap-orient-bar');
  const floormapOrientL    = $('floormap-orient-l');
  const floormapOrientR    = $('floormap-orient-r');
  const floormapOrientVal  = $('floormap-orient-val');
  const floormapOrientPreset = $('floormap-orient-preset');
  const floormapPlaceBtn   = $('floormap-place-btn');
  const floormapToggleBtn  = $('floormap-toggle-btn');
  const floormapBody       = $('floormap-body');
  const floormapCanvas     = $('floormap-canvas');
  const floormapPlaceHint  = $('floormap-place-hint');
  const floormapTooltip    = $('floormap-tooltip');
  // Info panel (v2.4)
  const floormapInfoPanel  = $('floormap-info-panel');
  const floormapInfoName   = $('floormap-info-name');
  const floormapInfoScene  = $('floormap-info-scene');
  const floormapInfoDir    = $('floormap-info-dir');
  const floormapRenameBtn  = $('floormap-rename-btn');
  const floormapRotL       = $('floormap-rot-l');
  const floormapRotR       = $('floormap-rot-r');
  const floormapDelMk      = $('floormap-del-mk');
  // Marker list (v2.4)
  const floormapMkListUl    = $('floormap-mk-list-ul');
  const floormapMkListEmpty = $('floormap-mk-list-empty');
  // Scene fade overlay (v2.4)
  const sceneFadeOverlay   = $('scene-fade-overlay');
  // Unplaced warning (v2.6)
  const unplacedWarning    = $('unplaced-warning');

  // Viewer drop overlay
  const viewerDropOverlay  = $('viewer-drop-overlay');

  // Project toolbar buttons
  const addFloorplanBtn    = $('add-floorplan-btn');
  const exportJsonBtn      = $('export-json-btn');
  const importJsonBtn      = $('import-json-btn');
  const exportPackageBtn   = $('export-package-btn');
  const importPackageBtn   = $('import-package-btn');

  // Floor plan file input & JSON inputs
  const floorplanInput     = $('floorplan-input');
  const jsonImportInput    = $('json-import-input');
  const importImagesInput  = $('import-images-input');
  const replaceSceneInput  = $('replace-scene-input');
  const zipImportInput     = $('zip-import-input');

  // Import modal
  const importModal        = $('import-modal');
  const importModalBody    = $('import-modal-body');
  const importCloseBtn     = $('import-close-btn');
  const importCancelBtn    = $('import-cancel-btn');
  const importUploadBtn    = $('import-upload-btn');

  // Sidebar floor plan elements
  const floorplanListEl    = $('floorplan-list-el');
  const floorplanEmptyMsg  = $('floorplan-empty-msg');

  // Set-name modal
  const setNameModal       = $('set-name-modal');
  const setNameModalTitle  = $('set-name-modal-title');
  const setNameModalInfo   = $('set-name-modal-info');
  const setNameModalNote   = $('set-name-modal-note');
  const setNameInput       = $('set-name-input');
  const setNameOkBtn       = $('set-name-ok-btn');
  const setNameCancelBtn   = $('set-name-cancel-btn');
  const setNameCloseBtn    = $('set-name-close-btn');

  // Quick help modal (v2.9.4)
  const quickHelpBtn       = $('quick-help-btn');
  const quickHelpModal     = $('quick-help-modal');
  const quickHelpCloseBtn  = $('quick-help-close-btn');
  const quickHelpOkBtn     = $('quick-help-ok-btn');

  // App Mode (Viewer / Editor) switch — foundation
  const appModeLabel       = $('app-mode-label');
  const appModeToggleBtn   = $('app-mode-toggle-btn');

  // Viewer Preview (Phase 1)
  const viewerPreviewBtn     = $('viewer-preview-btn');
  const viewerPreviewExitBtn = $('viewer-preview-exit-btn');

  // Dirty State (unsaved changes) — foundation
  const dirtyIndicator         = $('dirty-indicator');
  const dirtyConfirmModal      = $('dirty-confirm-modal');
  const dirtyConfirmCloseBtn   = $('dirty-confirm-close-btn');
  const dirtyConfirmCancelBtn  = $('dirty-confirm-cancel-btn');
  const dirtyConfirmDiscardBtn = $('dirty-confirm-discard-btn');
  const dirtyConfirmBodyEl     = $('dirty-confirm-modal-body');

  // Viewer
  const viewerCanvas       = $('viewer-canvas');
  const viewerContainer    = $('viewer-container');
  const loadingOverlay     = $('loading-overlay');
  const loadingMessage     = $('loading-message');
  const errorOverlay       = $('error-overlay');
  const errorMessage       = $('error-message');
  const errorBackBtn       = $('error-back-btn');
  const statusFov          = $('status-fov');
  const currentSceneNameEl = $('current-scene-name');
  const toast              = $('toast');
  const globalError        = $('global-error');

  // Compare
  const compareContainer   = $('compare-container');
  const paneBEl            = $('compare-pane-b');
  const canvasA            = $('canvas-a');
  const canvasB            = $('canvas-b');
  const loadingA           = $('loading-a');
  const loadingB           = $('loading-b');
  const compareNameA       = $('compare-name-a');
  const compareNameB       = $('compare-name-b');
  const sliderDivider      = $('slider-divider');

  // Thumb preview overlay (injected once into body)
  const thumbPreview    = document.createElement('div');
  const thumbPreviewImg = document.createElement('img');
  thumbPreview.id        = 'thumb-preview';
  thumbPreview.className = 'thumb-preview';
  thumbPreview.style.display = 'none';
  thumbPreviewImg.alt    = '';
  thumbPreviewImg.draggable = false;
  thumbPreview.appendChild(thumbPreviewImg);
  document.body.appendChild(thumbPreview);
  let thumbPreviewTimer = null;

  // ---- Three.js (single) ----
  let renderer, threeScene, camera, sphere;
  // v2.16: renderer.setAnimationLoop(renderLoop) が設定済みかどうか。
  // 旧 rAF ループ（animFrameId）は廃止 — WebXR-Sandbox と同じく単一の
  // setAnimationLoop が通常表示と VR の両方を駆動する。
  let animLoopActive = false;

  // ---- WebXR / VR (v2.10) ----
  const vrBtn = $('vr-btn');
  let xrSupported  = false; // navigator.xr.isSessionSupported('immersive-vr') result
  let xrSession    = null;
  let inVrSession  = false;
  let autoRotateWasOnBeforeVr = false;

  // ---- VR HUD & Controller Navigation (v2.16 — WebXR-Sandbox runtime port) ----
  // Transient, VR-session-local only — never persisted to project JSON/ZIP.
  //
  // v2.16 stops layering incremental fixes and instead ports the VR runtime
  // verified working on Meta Quest 3 / Quest Browser in the WebXR-Sandbox
  // project as one unit:
  //   - three.js 0.169.0 — the exact version the Sandbox was verified with.
  //     The old vendored r128 (2021) was the largest untested difference
  //     between the two codebases and is replaced wholesale.
  //   - Renderer: renderer.xr.enabled = true for the renderer's whole
  //     lifetime (Sandbox sets it once at init), never toggled per session.
  //   - Loop: a single renderer.setAnimationLoop(renderLoop) drives both
  //     normal and VR rendering. No rAF↔XR-loop swapping on session
  //     start/end — three.js internally moves the loop onto the XR
  //     session's requestAnimationFrame while presenting.
  //   - HUD attachment: "camera-forward" as actually implemented in the
  //     Sandbox — the HUD mesh is a *child of the main camera*, and the
  //     camera itself is part of the scene graph (threeScene.add(camera)).
  //     v2.15 misported this as a world-positioned mesh repositioned every
  //     frame from the camera pose; that variant was never verified on
  //     hardware and is removed.
  //   - Input: session.inputSources polled once per frame, reading
  //     gamepad.buttons directly and edge-detecting the false→true
  //     transition (Sandbox-verified). No controller
  //     'selectstart'/'squeezestart' event listeners — those did not fire
  //     reliably on Quest 3 hardware in v2.13/v2.13.1 real-device testing.
  let vrHudVisible = true;
  let vrHudMesh = null, vrHudCanvas = null, vrHudCtx = null, vrHudTexture = null;
  let vrDebugDetailed = false; // Left Y (button[5]): simple <-> detailed debug panel
  let vrLastInputAt = 0;
  const VR_INPUT_COOLDOWN_MS = 400; // within the 300-500ms range from Sandbox findings
  // Per-gamepad previous-button-state, keyed by the gamepad object itself
  // (stable while a controller stays connected; WeakMap avoids manual cleanup).
  const vrPrevButtonState = new WeakMap();
  // Live debug snapshot drawn into the HUD every frame, and mirrored onto
  // the normal-screen VR Debug Log — Quest Browser has no accessible
  // DevTools mid-session. Session-local only, never persisted.
  const vrDebug = {
    inputSourceCount: 0,
    left: null,   // { hasGamepad, buttonsLength, pressedCount } | null
    right: null,
    lastAction: '-',
    nextCount: 0,
    prevCount: 0,
    hudCount: 0,
    debugCount: 0
  };
  // On-screen (non-VR) debug log so the last VR session's input state is
  // visible after removing the headset, without needing devtools. Left
  // populated after the session ends.
  const vrDebugLogEl = $('vr-debug-log');

  // ---- VR Scene Ring Navigation (v2.17) ----
  // Additive VR-only layer: the existing navigation targets (_getNavOrder(),
  // the same marker.order chain FloorMap numbering and nextScene()/prevScene()
  // use) are laid out as a ring of selectable items at equal intervals
  // around the wearer. A controller's laser pointer hovers an item and the
  // Trigger (button[0], previously reserved/unused — see _pollVrInputSources
  // comments) of the SAME hand confirms it, jumping straight to that scene.
  // This is NOT a spatial-hotspot system: project data has no per-scene 3D
  // coordinates, so ring positions are synthetic (evenly spaced) and are
  // unrelated to FloorMap pin positions. Deliberately independent of the
  // button-mapped polling above: it reads its own Trigger edge state so the
  // existing Right A/Left X/Right B/Left Y polling in _pollVrInputSources is
  // untouched. No new scene data or JSON fields. Session-local only; never
  // persisted to project JSON/ZIP.
  //
  // v2.20.2: Quest 3 real-device testing found the ring's synthetic,
  // evenly-spaced item layout doesn't correspond to the actual direction of
  // each linked scene inside the 360° panorama, which reads as disorienting
  // now that the minimap (below) offers a spatially-grounded alternative.
  // v2.24 (B5-2): re-enabled. The alignment this was waiting for now exists
  // — ring items are placed from sceneLink `heading` via
  // _sceneLinkRingLayout()/_sceneLinkRingPosition(), so each item sits in the
  // real in-panorama direction of the scene it links to instead of on a
  // synthetic evenly-spaced circle. The Left Menu handoff was NOT taken
  // back: button[12] stays the minimap compact/expanded control and the ring
  // has no visibility toggle of its own — it simply appears when the current
  // scene has links to show, and is empty when it does not.
  const VR_SCENE_RING_ENABLED = true;
  let vrRingGroup = null;      // THREE.Group holding the ring item sprites (VR-only, never created outside a session)
  let vrRingItems = [];        // { mesh, sceneIdx, name, normalTexture, hoverTexture, baseScale }[]
  // Hover is tracked per hand so each laser can only be confirmed by the
  // trigger of the same hand (left trigger never fires the right laser's
  // target and vice versa).
  const vrRingHovered = { left: null, right: null }; // ring item record | null
  let vrController1 = null, vrController2 = null; // renderer.xr.getController(0/1)
  let vrControllerLaser1 = null, vrControllerLaser2 = null;
  // v2.20.2: small always-camera-facing dots marking each laser's
  // intersection with the minimap plane while expanded (real Quest 3
  // feedback: "拡大中にController laserが見えず照準位置が分かりにくい").
  // Built once alongside the lasers in _createVrSceneRing() regardless of
  // VR_SCENE_RING_ENABLED — they belong to the controller/laser runtime the
  // minimap shares with Scene Ring, not to Scene Ring itself. Sprites here
  // are purely decorative (never raycast targets), so they don't conflict
  // with the "Mesh raycasting only" rule that applies to minimap marker
  // hit-testing.
  let vrLaserHitDot1 = null, vrLaserHitDot2 = null;
  let vrLaserHitDotTexture = null;
  const vrRaycaster = new THREE.Raycaster();
  // Per-hand Trigger (button[0]) arm/edge state — keyed by handedness, not
  // by gamepad object identity. Starts un-armed: each hand must first be
  // observed with the trigger RELEASED once before its presses may select,
  // so the trigger squeeze that clicked the "enter VR" button (often still
  // held on the first VR frames) can never fire an immediate selection.
  // armed also drops on every selection, so re-selecting always requires a
  // release-then-press. Separate from vrPrevButtonState above, which only
  // tracks the mapped buttons (#4/#5).
  const vrRingTrigger = {
    left:  { pressed: false, armed: false },
    right: { pressed: false, armed: false }
  };
  let vrRingFadeMesh = null;       // black plane, child of camera, for a VR-native fade (DOM fade is invisible in-headset)
  let vrRingFadeState = 'idle';    // 'idle' | 'out' | 'loading' | 'in'
  let vrRingFadeAlpha = 0;
  let vrRingPendingSceneIdx = -1;
  let vrRingFadeSphereRef = null;  // `sphere` snapshot to detect when the new texture has finished loading
  let vrRingFadeLoadFrames = 0;    // safety counter while waiting for the new texture
  const VR_RING_RADIUS = 3;        // meters, fixed world coordinates (same convention the former Cube Probe used)
  const VR_RING_HEIGHT = 1.5;      // meters, near eye height
  const VR_RING_FADE_STEP = 0.06;  // per-frame opacity step (~0.3s at 60fps each way)
  const VR_RING_FADE_TIMEOUT_FRAMES = 300; // ~5s at 60fps: force fade-in if the texture never finishes loading
  // inputActive (v2.20.2): whether Ring hover/select processing actually ran
  // this frame — VR_SCENE_RING_ENABLED && items exist && !fading &&
  // !minimapExpanded, mirrored here so the Debug panel (which can't see
  // _updateVrSceneRing()'s local vars) can show "Scene Ring input active".
  const vrRingDebug = { hoveredLeft: '-', hoveredRight: '-', selectedName: '-', lastError: '-', inputActive: false };

  // v2.24 (B5-2): the v2.17.1 ring-visibility toggle is gone along with its
  // Left Menu binding and per-gamepad edge state. Now that ring items are
  // built from the current scene's links, "is there a ring" is answered by
  // whether that scene has any — vrRingItems.length — so a manual on/off
  // switch has nothing left to express, and button[12] stays the minimap
  // control it became in v2.20.2 rather than being taken back.

  // ---- VR Floor Navigation (v2.19) ----
  // Floors are existing FloorMap floor plans (projectState.floorplans); no
  // new project data. Bound to left/right stick-click (button[3]) — real
  // hardware mapping confirmed by the project owner (this project's own
  // measurement, not the axes this button-click is distinct from), and
  // otherwise unused everywhere else in this file (_vrActionForButton only
  // maps #4/#5; Trigger is #0; Ring toggle is #12). Same per-hand
  // armed/pressed edge-detection pattern as vrRingTrigger, so a stick
  // already held down when the VR session starts can never fire an
  // immediate floor change.
  const vrFloorStick = {
    left:  { pressed: false, armed: false },
    right: { pressed: false, armed: false }
  };
  // Per-floorplan "last viewed scene index this VR session" — session-local
  // only, never persisted to project JSON/ZIP; cleared on VR session end.
  let vrFloorLastScene = new Map();
  const vrFloorDebug = { lastAction: '-', lastError: '-' };

  // ---- VR Minimap Navigation (v2.20, two-stage v2.20.1) ----
  // A second camera-parented CanvasTexture panel (same construction pattern
  // as the main HUD) showing the CURRENT floor's FloorMap image and its
  // markers, with the current-scene marker highlighted. No new project
  // data: reuses projectState.floorplans / projectState.markers / the same
  // normalized [0,1]-within-letterbox marker coordinate system the normal
  // 2D FloorMap panel already uses (renderFloormapCanvas/_canvasToImage).
  // Markers are drawn into the canvas, not built as individual THREE
  // objects — hit-testing intersects the single plane mesh and converts the
  // local-space hit point to canvas pixels, then matches against a cached
  // per-floor marker position list.
  //
  // Real Quest 3 testing of the always-small single-panel v2.20 design
  // found direct marker selection on the small corner panel impractical.
  // v2.20.1 splits this into two modes sharing ONE mesh/canvas/texture
  // (resized via mesh.scale + a mode-specific canvas resolution, never
  // recreated per-frame):
  //   'compact'  — the original small bottom-right panel, always visible,
  //                camera-following. No per-marker hit-testing: the whole
  //                panel is a single hover/select target. Trigger on it
  //                enters 'expanded'; it never jumps scenes directly.
  //   'expanded' — a large panel just below view-center, big enough for
  //                real per-marker aiming. Individual markers are
  //                hover/select targets; Trigger on a marker jumps (reusing
  //                the same Fade Out -> switchToScene -> Fade In machinery)
  //                and returns to 'compact'; Trigger on the panel
  //                background/anywhere else while expanded also returns to
  //                'compact' without jumping. Scene Ring hover/select is
  //                fully suspended (and the ring hidden) while expanded, so
  //                the two can never compete for the same Trigger press.
  // Trigger selection shares vrRingTrigger's armed/pressed state with Scene
  // Ring (one physical button, one state machine, one priority check) so
  // compact-panel-select / expanded-marker-select / expanded-close /
  // Ring-select can never double-fire off a single press, and switching
  // mode always consumes the press (armed=false) so the newly-entered mode
  // requires a fresh release+press before it reacts to anything.
  const VR_MINIMAP_CANVAS_SIZE = 640;      // px, shared square canvas resolution for both modes
  const VR_MINIMAP_TITLE_H = 56;           // px reserved at the top of the canvas for the floor-name title
  const VR_MINIMAP_MARGIN = 14;            // px inset before the letterboxed floor image area
  const VR_MINIMAP_HIT_RADIUS = 34;        // px, canvas-space hit-test radius around a marker's drawn position (expanded mode only)
  const VR_MINIMAP_COMPACT_PLANE_SIZE = 0.46;  // meters — unchanged from the v2.20 single-panel size/position
  const VR_MINIMAP_COMPACT_POSITION = { x: 1.15, y: -0.70, z: -2.0 };
  const VR_MINIMAP_EXPANDED_PLANE_SIZE = 1.3;  // meters — large enough for real per-marker aiming on Quest 3
  const VR_MINIMAP_EXPANDED_POSITION = { x: 0, y: -0.35, z: -1.6 }; // just below view-center, closer than the main HUD so it reads as a distinct overlay
  let vrMinimapMesh = null, vrMinimapCanvas = null, vrMinimapCtx = null, vrMinimapTexture = null;
  let vrMinimapMode = 'compact'; // 'compact' | 'expanded' — session-local only, never persisted
  let vrMinimapMarkers = [];          // [{ id, sceneIdx, name, px, py }] for the current floor only, rebuilt on floor change
  let vrMinimapCurrentMarkerId = null;
  const vrMinimapHovered = { left: null, right: null };       // expanded mode: marker record | null
  const vrMinimapCompactHovered = { left: false, right: false }; // compact mode: whole-panel hit | not
  let vrMinimapPendingFloorChange = false; // set in _updateVrRingFade's 'out' stage, consumed at fade-in completion
  // ---- VR Minimap Left Menu toggle (v2.20.2) ----
  // Left Menu (button[12]) toggles the minimap between compact and expanded
  // — the primary open/close control (compact-panel Trigger remains a
  // secondary way to expand). Same armed/pressed edge-detection shape as
  // vrRingTrigger/vrFloorStick so a held Menu button can never
  // repeat-toggle. v2.24 (B5-2): this is now the button's only meaning.
  // Scene Ring, which held button[12] before v2.20.2, was re-enabled
  // WITHOUT taking it back — the ring has no visibility toggle any more, it
  // simply shows the current scene's links and is empty when there are none.
  const vrMinimapMenuToggle = { pressed: false, armed: false };
  const vrMinimapDebug = {
    mode: 'compact', floorName: '-', markerCount: 0, imageLoaded: false, imageBounds: '-',
    currentMarkerId: '-', hoveredLeft: '-', hoveredRight: '-',
    compactHoverLeft: false, compactHoverRight: false,
    rayHitLeft: false, rayHitRight: false, switching: false, ringSuspended: false,
    lastAction: '-', lastError: '-', closeReason: '-',
    // v2.20.2: toggle source ('menu' | 'compact-trigger' | 'background-close'
    // | 'scene-switch' | 'floor-switch'), Left Menu armed state, and
    // controller-laser hit feedback (see _updateVrSceneRing).
    toggleSource: '-', menuArmed: false, laserVisible: false, laserHand: '-',
    laserHitX: null, laserHitY: null
  };

  // ---- VR Render Path ----
  // v2.16: there is only one render path — renderer.setAnimationLoop(renderLoop)
  // drives normal and VR rendering alike (renderLoop branches on inVrSession).
  // This flag is kept purely for the on-screen VR Debug Log.
  let renderMode = 'normal'; // 'normal' | 'vr'

  // ---- VR Observer Mode (v2.11) ----
  // Transient, browser-local only — never persisted to project JSON.
  const observerBtn = $('observer-btn');
  const observerPanel = $('observer-panel');
  const observerState = {
    enabled: false,
    role: null,        // 'observer' | 'viewer'
    sessionId: null,
    connected: false,
    sceneId: null,
    markerId: null,
    floorplanId: null,
    yaw: 0,            // degrees, 0-360, floor-map heading
    fov: 100,
    updatedAt: null
  };

  // ---- Three.js (compare) ----
  let rendererA = null, rendererB = null;
  let sceneA    = null, sceneB    = null;
  let cameraA   = null, cameraB   = null;
  let sphereA   = null, sphereB   = null;
  let compareInited = false;

  // ---- Camera state — shared (single mode + sync ON) ----
  const DEFAULT_FOV   = 100; // Wide initial FOV
  const MIN_FOV       = 30;
  const MAX_FOV       = 120; // v2.5: extended to 120° for ultra-wide
  const DEFAULT_PHI   = Math.PI / 2;
  const DEFAULT_THETA = 0;
  let phi   = DEFAULT_PHI;
  let theta = DEFAULT_THETA;
  let fov   = DEFAULT_FOV;

  // ---- Camera state — independent A/B (sync OFF) ----
  let phiA = DEFAULT_PHI, thetaA = DEFAULT_THETA, fovA = DEFAULT_FOV;
  let phiB = DEFAULT_PHI, thetaB = DEFAULT_THETA, fovB = DEFAULT_FOV;

  // ---- Autorotate ----
  let autoRotate = false;
  const AUTO_ROTATE_SPEED = 0.0015;

  // ---- Canvas drag ----
  let isDragging    = false;
  let draggingPane  = null; // null | 'a' | 'b'
  let lastX = 0, lastY = 0;
  let lastTouches = null, lastPinchDist = null;

  // ---- Slider drag ----
  let isSliderDragging = false;

  // ---- Toast timer ----
  let toastTimer = null;

  // ---- Viewer state ----
  let viewerActive = false;

  // ============================================================
  // App Mode (Viewer / Editor) — foundation (v2.21)
  // ============================================================
  // Application-wide mode, independent of View Type. Panorama / Compare /
  // Slider / VR remain "what you're looking at" (View Type) and are
  // unaffected by this; appMode instead governs whether project data
  // (scenes/projectState/compareSets) can be mutated at all, and whether
  // save/export can run. VR is not a separate mode here — VR's own
  // read-only viewing (panorama, Minimap navigation, Scene Ring — the
  // latter currently disabled via VR_SCENE_RING_ENABLED, unrelated to and
  // unchanged by this feature) works the same in both Viewer and Editor;
  // no VR-side editing UI exists or is added by this change.
  //
  // Session-local only: never read from or written to project JSON, ZIP,
  // or localStorage. Every page load/reload re-derives its initial value
  // fresh (via resolveInitialAppMode() below) — there is no persisted
  // 'editor' state carried across reloads, so this requirement can't
  // regress by omission.
  //
  // UI code must never assign to `appMode` directly. All transitions go
  // through enterViewerMode() / enterEditorMode() / requestEditorAccess()
  // so there is exactly one place (`renderModeUi()`) that reacts to a
  // mode change, and exactly one seam (`requestEditorAccess()`) where a
  // future auth/license/permission check can be inserted without touching
  // any button handler.
  //
  // Phase 1 (URL指定による起動モード分離, see
  // docs/ViewerEditor_Entrypoints_Investigation.md 9節/10節): the initial
  // value only may come from the URL's `mode` query parameter, read once
  // here at startup and never again. Contract: no parameter, `?mode=viewer`,
  // an empty value, a case variant (`Editor`/`EDITOR`), or anything else
  // that isn't the exact lowercase string `editor` all resolve to
  // `'viewer'`; only an exact `?mode=editor` resolves to `'editor'` (strict
  // equality, no trimming/case-folding — 9.2節 treats case variants the
  // same as any other invalid value, not as an accepted alias). This is a
  // convenience default, not an access-control decision — nothing in this
  // file treats the URL as a permission check (see 11節), and this value is
  // never written back to the URL (no history.replaceState/pushState calls
  // exist anywhere in this file), so it has no effect on the in-page
  // Viewer<->Editor switch below.
  function resolveInitialAppMode() {
    return new URLSearchParams(window.location.search).get('mode') === 'editor' ? 'editor' : 'viewer';
  }

  let appMode = resolveInitialAppMode(); // 'viewer' | 'editor'

  function getAppMode() { return appMode; }

  // The single predicate every mutation guard below calls. Kept
  // deliberately trivial today so future gating logic only needs to
  // change requestEditorAccess() (how you GET to 'editor'), not this
  // check (what 'editor' is allowed to do).
  function canMutateProject() { return appMode === 'editor'; }

  // Call at the top of any function that writes to scenes/projectState/
  // compareSets, or starts a save/export. Returns false (and the caller
  // must then return without acting) when not in Editor mode. Logs to
  // console and shows one toast so hidden DOM, keyboard shortcuts,
  // context-menu items, or a direct console call can never silently
  // mutate project data while Viewing. `label` is a short user-facing
  // description of the blocked action, not an internal function name.
  function assertEditorMode(label) {
    if (appMode === 'editor') return true;
    console.warn(`[ArchView360] Viewer mode: blocked "${label}"`);
    showToast('Viewerモードのため実行できません（Editorへ切り替えてください）');
    return false;
  }

  function enterViewerMode() {
    if (appMode === 'viewer') return;
    appMode = 'viewer';
    renderModeUi();
  }

  function enterEditorMode() {
    // Defensive, not just the normal path: this is the only place that ever
    // sets appMode to 'editor', so clearing previewActive here (rather than
    // only in exitViewerPreview()) guarantees Preview's session flag can
    // never survive a return to Editor, even via a hidden/forced/legacy
    // path that bypasses exitViewerPreview() itself.
    previewActive = false;
    if (appMode === 'editor') return;
    appMode = 'editor';
    renderModeUi();
  }

  // The only sanctioned entry point for switching INTO Editor — UI event
  // handlers call this, never enterEditorMode() directly. Today it is a
  // straight passthrough; this indirection exists so a future
  // auth -> license -> permission check sequence can be inserted here
  // without any call site (the toggle button, or anything else) changing.
  function requestEditorAccess() {
    enterEditorMode();
  }

  // Applies the current mode to the DOM: a body-level class pair that
  // `.viewer-only` / `.editor-only` CSS rules key off, plus the mode
  // switch UI's own label/button text. Called once at startup and on
  // every mode transition. Pure class/text toggling — never rebuilds or
  // reattaches listeners, never recreates a renderer/scene/VR object, so
  // repeated toggling cannot duplicate events or objects.
  function renderModeUi() {
    const editing = appMode === 'editor';
    document.body.classList.toggle('mode-editor', editing);
    document.body.classList.toggle('mode-viewer', !editing);
    if (appModeLabel) appModeLabel.textContent = editing ? 'Editor' : (previewActive ? 'Viewer (Preview)' : 'Viewer');
    if (appModeToggleBtn) {
      appModeToggleBtn.textContent = editing ? 'Viewerで確認' : 'Editorへ切替';
      appModeToggleBtn.title = editing
        ? 'Viewer表示に戻ります（表示のみ・編集はできません）'
        : 'Editorに切り替えて編集機能を利用します';
      // Preview reuses real Viewer mode, so the normal toggle button would
      // otherwise sit right next to the dedicated Preview-exit button in
      // the exact same state (appMode === 'viewer'). Hiding it during
      // Preview is what keeps the two return-to-Editor paths from being
      // confused with each other — see startViewerPreview()/
      // exitViewerPreview() below.
      appModeToggleBtn.style.display = previewActive ? 'none' : '';
    }
    if (viewerPreviewExitBtn) viewerPreviewExitBtn.style.display = previewActive ? '' : 'none';
    document.body.classList.toggle('preview-active', previewActive);
    updateHistoryControls();
    renderModelList();
  }

  // ============================================================
  // Viewer Preview (Phase 1, v2.22.x+)
  // ============================================================
  // Lets Editor temporarily see the project exactly as Viewer mode shows
  // it, without leaving Editor's own confirm/dirty semantics behind.
  // Deliberately reuses the real 'viewer' appMode as-is — there is no
  // third appMode value — so every existing mutation guard
  // (assertEditorMode()/canMutateProject(), all ~54 call sites),
  // editor-only CSS, and Export gating keeps working completely
  // unmodified. previewActive is a separate session-local flag layered on
  // top of appMode purely to (a) know which of the two return-to-Editor
  // buttons to show, and (b) skip the normal switch-to-viewer confirmation
  // (Preview never actually leaves Editor's data, so nothing needs
  // confirming). Never persisted to JSON/ZIP/localStorage — matches
  // appMode's and Dirty State's own non-persistence contract.
  let previewActive = false;

  // Starts Preview only from Editor — this is an Editor-only operation
  // (the button itself is also `.editor-only`, but the mutation-guard
  // lesson from PR #13 is that CSS visibility alone is never the actual
  // boundary, so this checks appMode directly too). Skips
  // confirmUnsavedChanges('switch-to-viewer') entirely: Preview keeps all
  // in-memory project data untouched and returns to the exact same Editor
  // state, so there is nothing to confirm and nothing to mark dirty.
  function startViewerPreview() {
    if (appMode !== 'editor') return;
    if (inVrSession) { showToast('VR表示中はプレビューを開始できません'); return; }
    previewActive = true;
    enterViewerMode(); // real Viewer mode — every existing guard applies unchanged
  }

  // Returns to Editor from Preview. Calls enterEditorMode() directly —
  // deliberately NOT requestEditorAccess(). requestEditorAccess() is
  // documented (see its own definition above) as the seam where a future
  // auth/license/permission check will be inserted for a genuine
  // Viewer -> Editor transition. Preview never actually left Editor's
  // authority (it started FROM Editor), so exiting it must never be
  // gated behind whatever gets added there later — it has to be an
  // unconditional return, which only enterEditorMode() itself guarantees.
  // Also reachable defensively via enterEditorMode() itself clearing
  // previewActive, so this never leaves the flag set if Editor is reached
  // by some other path (e.g. the normal toggle button, forced or not).
  function exitViewerPreview() {
    if (!previewActive) return;
    previewActive = false;
    enterEditorMode(); // unconditional return to Editor — never gated
  }

  // ============================================================
  // Dirty State (unsaved changes) — foundation (v2.21.x)
  // ============================================================
  // Tracks whether project data has unsaved changes. Independent of
  // appMode, but only ever reachable through it: every function that
  // writes to scenes/projectState/compareSets is already gated by
  // assertEditorMode()/canMutateProject() (see App Mode above), so
  // markProjectDirty() is only ever called after a real Editor-mode
  // mutation actually succeeds — Viewer itself can never become dirty.
  //
  // Session-local only: never read from or written to project JSON, ZIP,
  // localStorage, or a URL parameter, and never restored after reload —
  // matches appMode's non-persistence contract exactly. Every page
  // load/reload always starts clean.
  //
  // UI code must never assign to `projectDirty` directly. All transitions
  // go through markProjectDirty()/markProjectClean() so there is exactly
  // one place (renderDirtyUi()) that reacts to a change.
  let projectDirty = false;
  let _lastDirtyReason = null; // last transition's reason, for debugging only — never displayed or persisted
  const _baseDocumentTitle = document.title;

  function isProjectDirty() { return projectDirty; }

  // Call immediately after a mutation has actually been applied to
  // scenes/projectState/compareSets — never at the start of a handler, and
  // never before a guard/validation/cancel check. `reason` is a short
  // internal label (mirrors assertEditorMode()'s `label`), not shown to
  // the user.
  function markProjectDirty(reason) {
    if (projectDirty) return; // no-op if already dirty; avoids redundant renders
    projectDirty = true;
    _lastDirtyReason = reason || null;
    renderDirtyUi();
  }

  // Call after a save/export actually completes, or after a load/import
  // fully replaces the working state with content that has no unsaved
  // edits of its own (fresh open, successful restore, or an explicit
  // discard). Never call this before an async save's success is known.
  function markProjectClean(reason) {
    if (!projectDirty) return;
    projectDirty = false;
    _lastDirtyReason = reason || null;
    renderDirtyUi();
  }

  function renderDirtyUi() {
    if (dirtyIndicator) dirtyIndicator.style.display = projectDirty ? '' : 'none';
    document.title = projectDirty ? `* ${_baseDocumentTitle}` : _baseDocumentTitle;
  }

  // ============================================================
  // Unsaved-changes confirmation (Dirty State) — foundation (v2.21.x/2.22.x)
  // ============================================================
  // The single shared gate in front of any operation that needs the user's
  // acknowledgement of unsaved Editor changes. Two contexts, because they
  // mean genuinely different things and must never share copy or a result
  // token:
  //
  //   'switch-to-viewer' — Editor -> Viewer. This NEVER touches project
  //   data (Viewer keeps browsing the same in-memory state), so nothing is
  //   actually discarded here. Resolves 'continue-without-saving' (user
  //   acknowledged and wants to proceed) or 'cancel'. The caller must NOT
  //   call markProjectClean() on 'continue-without-saving' — the unsaved
  //   changes are still unsaved after the switch.
  //
  //   'replace-project' — an operation that actually overwrites/merges
  //   into current project data (JSON/ZIP import into a non-empty
  //   project, or clearing the project). Resolves 'discard-and-continue'
  //   or 'cancel'. Here the caller's own mutation logic determines the
  //   resulting dirty/clean state (e.g. clearAllAndShowUpload({markClean})
  //   or the import's own post-merge markProjectDirty()).
  //
  // Resolves immediately (no dialog) when clean, since there is nothing to
  // acknowledge. Never stacks a second dialog.
  //
  // This PR intentionally offers only continue/discard + Cancel from the
  // dialog itself, not a third "save and continue" option — see PR body
  // for the reasoning (no single canonical save action exists: JSON
  // export and ZIP export are two separate, format-choosing actions, and
  // guessing one on the user's behalf risks silently saving the wrong
  // artifact). Saving remains an explicit, separate action via the
  // existing export buttons, done before triggering the operation that
  // needs this gate.
  const DIRTY_CONFIRM_COPY = {
    'switch-to-viewer': {
      body: '編集中の内容はまだ保存されていません。保存せずにViewerへ移動しても、編集内容はメモリ上に残り、Editorへ戻れば引き続き編集できます。ただし保存されるまでは、ページの再読み込みやファイルを開く操作で失われる可能性があります。',
      confirmLabel: '保存せずViewerへ移動',
      confirmClass: 'btn-primary',
      resultToken: 'continue-without-saving',
    },
    'replace-project': {
      body: 'このまま続行すると、保存していない変更が失われます。保存する場合は先にキャンセルし、既存の「設定を書き出し」または「パッケージ書き出し」から保存してください。',
      confirmLabel: '破棄して続行',
      confirmClass: 'btn-danger',
      resultToken: 'discard-and-continue',
    },
  };
  let _dirtyConfirmResolve = null;
  let _dirtyConfirmActiveCopy = null;

  function confirmUnsavedChanges(context) {
    if (!projectDirty) return Promise.resolve('proceed');
    if (_dirtyConfirmResolve) return Promise.resolve('cancel'); // already open — never stack a second dialog
    const copy = DIRTY_CONFIRM_COPY[context];
    _dirtyConfirmActiveCopy = copy;
    if (dirtyConfirmBodyEl) dirtyConfirmBodyEl.textContent = copy.body;
    if (dirtyConfirmDiscardBtn) {
      dirtyConfirmDiscardBtn.textContent = copy.confirmLabel;
      dirtyConfirmDiscardBtn.classList.remove('btn-primary', 'btn-danger');
      dirtyConfirmDiscardBtn.classList.add(copy.confirmClass);
    }
    showEl(dirtyConfirmModal);
    return new Promise((resolve) => { _dirtyConfirmResolve = resolve; });
  }

  function _closeDirtyConfirmModal(result) {
    hideEl(dirtyConfirmModal);
    const resolve = _dirtyConfirmResolve;
    _dirtyConfirmResolve = null;
    _dirtyConfirmActiveCopy = null;
    if (resolve) resolve(result);
  }

  if (dirtyConfirmDiscardBtn) {
    dirtyConfirmDiscardBtn.addEventListener('click', () => {
      _closeDirtyConfirmModal(_dirtyConfirmActiveCopy ? _dirtyConfirmActiveCopy.resultToken : 'cancel');
    });
  }
  if (dirtyConfirmCancelBtn)  dirtyConfirmCancelBtn.addEventListener('click',  () => _closeDirtyConfirmModal('cancel'));
  if (dirtyConfirmCloseBtn)   dirtyConfirmCloseBtn.addEventListener('click',   () => _closeDirtyConfirmModal('cancel'));
  if (dirtyConfirmModal) {
    dirtyConfirmModal.addEventListener('click', (e) => {
      if (e.target === dirtyConfirmModal) _closeDirtyConfirmModal('cancel');
    });
  }

  // beforeunload: always attached, but only actually warns while dirty —
  // never added/removed dynamically, so it can't fall out of sync with
  // projectDirty. Viewer can never be dirty (see above), so browsing-only
  // sessions never see this warning; it fires only for unsaved Editor
  // changes, matching the browser's own generic warning text (custom
  // messages are ignored by modern browsers regardless).
  window.addEventListener('beforeunload', (e) => {
    if (!projectDirty) return;
    e.preventDefault();
    e.returnValue = '';
  });

  // ---- Project State ----
  const projectState = {
    projectName: 'Untitled Project',
    projectInfo: { client: '', author: '', date: '', notes: '' },
    floorplans: [], // { id, name, fileName, blobUrl, imgEl }
    markers:    [], // { id, floorplanId, sceneId, x, y, rotation, name }
    groups:     [], // { id, name } — scene groupings
    // sceneLink / tour graph (B2, docs/SceneLink_TourGraph_Investigation.md):
    // directed scene-to-scene links. Top-level (not attached to a marker or
    // scene) so a scene that was never placed on a FloorMap can still be
    // linked, and so deleting a scene can clear inbound and outbound links
    // with one symmetric filter — the same shape `markers` already has.
    // { id, sourceSceneId, targetSceneId, heading, label, order, enabled }
    sceneLinks: [],
    // 3D models (glb), see "3D models (glb) in the project" below.
    // { id, name, mode, files: [{ fileName, size, file }] }
    models:     [],
  };

  // Reflects HistoryManager's current undo/redo availability onto the
  // Undo/Redo toolbar buttons. Called after the manager is created, after
  // every push/undo/redo/clear (via the onChange hook below), and after
  // every Viewer/Editor mode switch (see renderModeUi()). Editor-only
  // visibility itself is handled by the existing `.editor-only` CSS rule
  // (the buttons carry that class already); this only ever toggles
  // `disabled`, which is meaningless-but-harmless while hidden in Viewer.
  function updateHistoryControls() {
    if (!undoBtn || !redoBtn) return;
    undoBtn.disabled = !historyManager.canUndo();
    redoBtn.disabled = !historyManager.canRedo();
  }

  // Undo/Redo foundation (see HistoryManager above). Scene renaming (see
  // applySceneName()), single-view and compare-mode scene flip (see
  // applySceneFlip()), and FloorMap renaming (see applyFloorMapName())
  // are the only editing operations wired into it so far — every other
  // mutation (scenes add/delete/reorder, markers, floorplan add/delete,
  // groups, compare sets, project info, Import/Export) is still
  // unconnected.
  const historyManager = new HistoryManager({ maxSize: 100, onChange: updateHistoryControls });
  updateHistoryControls(); // set the buttons' initial (empty-history) disabled state
  // Test-only hook: there is no Undo/Redo keyboard/UI test seam otherwise,
  // so Playwright can reach the manager directly. Deliberately named
  // differently from window.HistoryManager (the class, exposed for the
  // same reason) since this is a specific instance, not the constructor.
  // Never read by any production/UI code path.
  window.__historyManagerForTests = historyManager;

  // ---- FloorMap Navigator state ----
  let activeFloorplanId   = null;
  let selectedMarkerId    = null;
  let isPlacementMode     = false;
  let isFloormapCollapsed = false;
  let isFloormapExpanded  = false;
  let isDraggingMarker    = false;
  let _dragMarkerId       = null;
  // Marker position at drag start (U1: Undo/Redo — captured on mousedown,
  // used to push a single history entry per drag gesture on mouseup,
  // rather than one per mousemove tick).
  let _dragMarkerStartX   = null;
  let _dragMarkerStartY   = null;

  // ---- Scene filter / group state (v2.5) ----
  let sceneFilterFloorplanId = null; // null = all, string = filter by floorplan, '__unplaced__' = unplaced
  const collapsedGroups      = new Set();
  let   _groupPickerSceneIdx = -1;

  // ---- Marker placement helpers (v2.7) ----
  // A scene is "placed" if it has at least one marker on any floorplan
  function isScenePlaced(scene) {
    return projectState.markers.some(m => m.sceneId === scene.id);
  }
  // A scene is "on" a specific floorplan if it has a marker on that floorplan
  function isSceneOnFloorplan(scene, floorplanId) {
    return projectState.markers.some(m => m.sceneId === scene.id && m.floorplanId === floorplanId);
  }
  // Next auto order for current floorplan
  function _nextMarkerOrder() {
    const orders = projectState.markers
      .filter(m => m.floorplanId === activeFloorplanId)
      .map(m => m.order || 0);
    return orders.length ? Math.max(...orders) + 1 : 1;
  }

  // Set marker order and resolve duplicates (v2.8)
  // U4: Undo/Redo expansion — snapshots the whole floor plan's marker
  // order before/after (conflict resolution can shift markers other than
  // the one directly edited), then pushes a single history entry via
  // applyMarkerOrders(). Genuinely a no-op (typed the same value, no
  // conflicts to resolve) if the before/after snapshots are identical —
  // matches every other applyXxx() commit point's no-op-guard rule.
  function setMarkerOrder(markerId, newOrder) {
    if (!assertEditorMode('マーカー番号変更')) return false;
    const v = parseInt(newOrder, 10);
    if (!Number.isInteger(v) || v < 1) return false;
    const mk = projectState.markers.find(m => m.id === markerId);
    if (!mk) return false;
    const floorplanId = mk.floorplanId;
    const before = _snapshotMarkerOrders(floorplanId);
    mk.order = v;
    _resolveOrderConflicts(floorplanId, markerId);
    const after = _snapshotMarkerOrders(floorplanId);
    const changed = before.length !== after.length
      || before.some((b, i) => b.id !== after[i].id || b.order !== after[i].order);
    if (!changed) return true;
    applyMarkerOrders(after);
    historyManager.push({
      label: 'Marker order (direct edit)',
      undo: () => applyMarkerOrders(before),
      redo: () => applyMarkerOrders(after),
    });
    return true;
  }

  // Bump colliding markers up; pinned marker keeps its slot (v2.8)
  function _resolveOrderConflicts(floorplanId, pinnedId) {
    const pinned = projectState.markers.find(m => m.id === pinnedId && m.floorplanId === floorplanId);
    if (!pinned) return;
    const others = projectState.markers
      .filter(m => m.floorplanId === floorplanId && m.id !== pinnedId)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    const used = new Set([pinned.order]);
    others.forEach(m => {
      let o = m.order || 1;
      while (used.has(o)) o++;
      m.order = o;
      used.add(o);
    });
  }

  // Re-sequence to 1,2,3... in current order (v2.8)
  // U4: Undo/Redo expansion — no-op guarded before any mutation happens
  // (stricter than setMarkerOrder: here the mutation itself is trivially
  // avoidable when already 1,2,3...), then a single history entry via
  // applyMarkerOrders().
  function resequenceMarkers() {
    if (!activeFloorplanId) return;
    if (!assertEditorMode('マーカー番号整理')) return;
    const targets = projectState.markers
      .filter(m => m.floorplanId === activeFloorplanId)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    if (!targets.length) return; // nothing to renumber — not a mutation
    const alreadySequential = targets.every((m, i) => (m.order || 0) === i + 1);
    if (alreadySequential) return; // already 1,2,3... in this order — not a mutation
    const before = _snapshotMarkerOrders(activeFloorplanId);
    targets.forEach((m, i) => { m.order = i + 1; });
    const after = _snapshotMarkerOrders(activeFloorplanId);
    applyMarkerOrders(after);
    historyManager.push({
      label: 'Resequence markers',
      undo: () => applyMarkerOrders(before),
      redo: () => applyMarkerOrders(after),
    });
    showToast('番号を整理しました');
  }

  // ---- Import state ----
  let _importData         = null;

  // ---- Viewer D&D counter ----
  let viewerDragCounter   = 0;

  // ---- compareState: centralised compare mode state ----
  const compareState = {
    mode:           'single', // 'single' | 'split' | 'slider'
    sceneAIndex:    0,
    sceneBIndex:    1,
    layout:         'side',   // 'side' | 'stack'
    sliderPosition: 50,
    syncViews:      true,
    activeSetId:    null,
  };
  // Test-only hook (U9 required fix, review #4889199582 on PR #48):
  // compareState.activeSetId has no DOM-observable proxy at every point in
  // the undo/redo cycle (e.g. immediately after an undo that removes the
  // set it references, the .active CSS class simply has nothing to attach
  // to either way, whether or not activeSetId was actually restored
  // correctly) — a getter is the only reliable external seam. Same
  // never-read-by-production-code rule as window.__historyManagerForTests
  // above.
  window.__activeCompareSetIdForTests = () => compareState.activeSetId;

  // Same reasoning for the compare pair itself: the A/B badges in the scene
  // list are only painted by renderSceneList(), which entering compare mode
  // does not call, so they lag the real state and cannot be used to assert
  // that something left the comparison untouched (B4 sceneLink navigation).
  // Getter, never read by production code.
  window.__compareStateForTests = () => ({
    mode:        compareState.mode,
    sceneAIndex: compareState.sceneAIndex,
    sceneBIndex: compareState.sceneBIndex,
  });

  // ---- Picker state ----
  let pickerActiveSide = null; // null | 'a' | 'b'

  // ---- localStorage key ----
  const LS_COMPARE_SETS = 'archview360.compareSets';

  // Convenience aliases (always read from / write to compareState)
  function get_viewMode()      { return compareState.mode; }
  function get_compareIdxA()   { return compareState.sceneAIndex; }
  function get_compareIdxB()   { return compareState.sceneBIndex; }
  function get_compareLayout() { return compareState.layout; }
  function get_sliderPos()     { return compareState.sliderPosition; }
  function get_syncViews()     { return compareState.syncViews; }

  // ---- Drag-and-drop reorder state ----
  let dragSrcIdx  = -1;
  let dragOverIdx = -1;

  // ---- Scenes ----
  let scenes     = [];
  let currentIdx = -1;

  function genId() { return Math.random().toString(36).slice(2, 10); }

  // ============================================================
  // Thumbnail generation  (240×135 @ 16:9, center-crop)
  // ============================================================
  function generateThumb(blobUrl, callback) {
    const img = new Image();
    img.onload = () => {
      const W = 240, H = 135;
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      const aspect = img.width / img.height;
      const target = W / H;
      let sx, sy, sw, sh;
      if (aspect > target) {
        sh = img.height; sw = Math.round(img.height * target);
        sx = Math.round((img.width - sw) / 2); sy = 0;
      } else {
        sw = img.width; sh = Math.round(img.width / target);
        sx = 0; sy = Math.round((img.height - sh) / 2);
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
      callback(c.toDataURL('image/jpeg', 0.7));
    };
    img.onerror = () => callback(null);
    img.src = blobUrl;
  }

  // ============================================================
  // Three.js — single
  // ============================================================
  function initThree() {
    if (renderer) return;
    threeScene = new THREE.Scene();
    camera     = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.1, 1000);
    // v2.16 (WebXR-Sandbox runtime): the camera is part of the scene graph
    // so camera-parented meshes (VR HUD) are rendered — Sandbox does the
    // same (`scene.add(camera)`).
    threeScene.add(camera);
    renderer   = new THREE.WebGLRenderer({ canvas: viewerCanvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // v2.16: xr.enabled stays true for the renderer's whole lifetime
    // (Sandbox sets it once at init); harmless while no session is active.
    renderer.xr.enabled = true;

    viewerCanvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      stopRender();
      showError('WebGLコンテキストが失われました。ページを再読み込みしてください。');
    });
    // WebGL context loss is involuntary — never a confirmed user decision
    // to discard unsaved work — so this recovery reset must not clear an
    // existing dirty flag.
    viewerCanvas.addEventListener('webglcontextrestored', () => clearAllAndShowUpload({ markClean: false }));
  }

  function fitSingleCanvas() {
    const w = viewerContainer.clientWidth  || window.innerWidth;
    const h = viewerContainer.clientHeight || Math.round(window.innerHeight * 0.7);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  // ============================================================
  // Three.js — compare
  // ============================================================
  function initCompareRenderers() {
    if (compareInited) return;
    compareInited = true;

    sceneA    = new THREE.Scene();
    cameraA   = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.1, 1000);
    rendererA = new THREE.WebGLRenderer({ canvas: canvasA, antialias: true });
    rendererA.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    sceneB    = new THREE.Scene();
    cameraB   = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.1, 1000);
    rendererB = new THREE.WebGLRenderer({ canvas: canvasB, antialias: true });
    rendererB.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  }

  function fitComparePanes() {
    fitOnePane(canvasA, rendererA, cameraA);
    fitOnePane(canvasB, rendererB, cameraB);
  }

  function fitOnePane(canvas, rend, cam) {
    if (!rend) return;
    const pane = canvas.parentElement;
    const w = pane.clientWidth  || 200;
    const h = pane.clientHeight || 200;
    rend.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }

  // ============================================================
  // GPU helpers
  // ============================================================
  function disposeMesh(mesh, scene) {
    if (!mesh) return;
    mesh.geometry.dispose();
    if (mesh.material.map) mesh.material.map.dispose();
    mesh.material.dispose();
    if (scene) scene.remove(mesh);
  }

  function disposeCurrentSphere() { disposeMesh(sphere, threeScene); sphere = null; }

  // The DEFAULT is a mirrored sample, not the identity — see buildSphere()
  // for why. flipH=true is therefore the identity here.
  function applyFlip(mesh, flipH) {
    if (!mesh?.material?.map) return;
    const tex = mesh.material.map;
    tex.wrapS = THREE.RepeatWrapping;
    tex.repeat.x = flipH ? 1 : -1;
    tex.offset.x = flipH ? 0 : 1;
    tex.needsUpdate = true;
  }

  // ============================================================
  // Scene add — U7: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U7: シーン追加)
  // ============================================================
  // entries: [{scene, index}], captured once at the live add — one
  // <input multiple> file-selection batch is one undo unit (same design
  // decision as U8's floorplan add), covering however many scenes that
  // batch created. isPresent=true (re)inserts each scene at its captured
  // index and regenerates blobUrl/thumbUrl from the retained `file`;
  // isPresent=false removes them and revokes blobUrl. Never calls
  // historyManager.push() itself, and never touches this project's
  // *first* file selection (the empty->non-empty "open a project" load,
  // handled inline in handleFiles() below) — that's a load, not a
  // trackable edit, same "intentionally out of Undo/Redo scope" category
  // as Import/Export (see HistoryManager's own class comment).
  //
  // Undo (isPresent=false) live-scans projectState.markers for whatever
  // CURRENTLY references any of these scene ids — there was nothing to
  // snapshot at add time, since the scenes (and therefore any marker
  // that could reference them) didn't exist yet — matching the
  // referential-invariant fix applied to FloorMap add/delete in U8 (PR
  // #52 reviews #4893987323 / #4894418976): a marker placed for one of
  // these scenes after the add must never survive that scene becoming
  // absent again. compareState's A/B slot indices are clamped back into
  // range (never restored to a specific prior value — out of Undo/Redo
  // scope, same as U6's deleteScene) so they can never point past the
  // end of a shrunken scenes array.
  function applySceneAdd(entries, isPresent) {
    if (isPresent) {
      entries.forEach(({ scene, index }) => {
        if (scenes.some(s => s.id === scene.id)) return;
        scene.blobUrl = URL.createObjectURL(scene.file);
        const at = Math.min(index, scenes.length);
        scenes.splice(at, 0, scene);
        generateThumb(scene.blobUrl, (dataUrl) => {
          scene.thumbUrl = dataUrl;
          renderSceneList();
        });
      });
      // Scenes are back in `scenes` above, so both endpoints resolve.
      _cascadeRestoreSceneLinks(entries);
      markProjectDirty('画像追加');
      renderSceneFilterBar();
      renderDashboard();
      renderSceneList();
      if (compareState.mode !== 'single') updateCompareSelects();
      updateCompareBtns();
    } else {
      const ids = new Set(entries.map(e => e.scene.id));
      const curSceneId = currentIdx >= 0 ? scenes[currentIdx]?.id : null;
      const wasCurrentRemoved = curSceneId != null && ids.has(curSceneId);
      if (wasCurrentRemoved) stopRender();
      projectState.markers = projectState.markers.filter(m => !ids.has(m.sceneId));
      // Undoing an add removes scenes too, so links attached to them since
      // the add must cascade — same execution-scoped capture as a delete,
      // stored on the closure-captured `entries` array (docs 8.1).
      _cascadeRemoveSceneLinks(ids, entries);
      entries.forEach(({ scene }) => { if (scene.blobUrl) URL.revokeObjectURL(scene.blobUrl); });
      scenes = scenes.filter(s => !ids.has(s.id));
      if (compareState.sceneAIndex >= scenes.length) compareState.sceneAIndex = Math.max(0, scenes.length - 1);
      if (compareState.sceneBIndex >= scenes.length) compareState.sceneBIndex = Math.max(0, scenes.length - 1);
      if (compareState.sceneAIndex === compareState.sceneBIndex && scenes.length >= 2) {
        compareState.sceneBIndex = compareState.sceneAIndex === 0 ? 1 : 0;
      }
      updateCompareBtns();
      markProjectDirty('画像追加取消');
      renderSceneFilterBar();
      renderDashboard();
      if (wasCurrentRemoved) {
        currentIdx = -1;
        if (scenes.length) switchToScene(0);
        else renderSceneList();
      } else {
        currentIdx = curSceneId != null ? scenes.findIndex(s => s.id === curSceneId) : -1;
        renderSceneList();
      }
      if (compareState.mode !== 'single') updateCompareSelects();
    }
  }

  // ============================================================
  // Scene management
  // ============================================================
  function handleFiles(fileList) {
    const allowed  = new Set(['image/jpeg','image/png','image/webp']);
    const maxBytes = 100 * 1024 * 1024;
    const valid    = Array.from(fileList).filter(f => allowed.has(f.type) && f.size <= maxBytes);

    if (!valid.length) {
      if (fileList.length) showGlobalError('有効なファイルがありません。JPEG・PNG・WebP（100MB以下）を選択してください。');
      return;
    }

    const skipped = fileList.length - valid.length;
    if (skipped) showGlobalError(`${skipped} 件をスキップしました（対応外の形式または100MB超）。`);

    const wasEmpty    = !scenes.length;
    const firstNewIdx = scenes.length;

    // Opening files into an empty project ("view this") is allowed in
    // Viewer mode; adding more to an already-loaded project is editing
    // and requires Editor. Guarded here (not at each button handler)
    // because add-img-btn / add-scene-btn / Ctrl+O / viewer drag&drop all
    // funnel into this one function via the shared fileInput.
    if (!wasEmpty && !assertEditorMode('画像追加')) return;

    const newEntries = valid.map((f, i) => ({
      scene: {
        id:          genId(),
        name:        f.name.replace(/\.[^.]+$/, ''),
        fileName:    f.name,
        file:        f, // v2.12: retained for ZIP package export
        flipH:       false,
        thumbUrl:    null,
        floorplanId: activeFloorplanId || null, // auto-associate with current floor plan
        groupId:     null,
      },
      index: firstNewIdx + i,
    }));

    if (wasEmpty) {
      // Opening files as a fresh project is a load, not an edit — always
      // ends clean, regardless of which mode opened it in, and is never
      // tracked by HistoryManager (see applySceneAdd()'s comment above).
      newEntries.forEach(({ scene }) => {
        scene.blobUrl = URL.createObjectURL(scene.file);
        scenes.push(scene);
        generateThumb(scene.blobUrl, (dataUrl) => {
          scene.thumbUrl = dataUrl;
          renderSceneList();
        });
      });
      markProjectClean('新規プロジェクトを開く');
      showViewerLayout();
      initThree();
      requestAnimationFrame(() => {
        fitSingleCanvas();
        switchToScene(0);
      });
      renderCompareSets();
    } else {
      applySceneAdd(newEntries, true);
      historyManager.push({
        label: 'Add scene',
        undo: () => applySceneAdd(newEntries, false),
        redo: () => applySceneAdd(newEntries, true),
      });
      showToast(`${valid.length} 件のシーンを追加しました`);
      sceneListEl.querySelectorAll('.scene-item')[firstNewIdx]
        ?.scrollIntoView({ block: 'nearest' });
    }
    renderSceneFilterBar();
    renderDashboard();
  }

  // ============================================================
  // Scene image update — U7: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U7: シーン画像の更新)
  // ============================================================
  // Same "set to this value" shape as U1's applyXxx(id, value) functions
  // (marker move/rotate, FloorMap name), extended to a paired
  // {file, fileName} value since the scene's image is a File, not a
  // primitive. scene.id and every other reference (markers/compareSets/
  // groups/floorplanId) stay untouched — this only ever swaps
  // file/fileName/blobUrl/thumbUrl. Never calls historyManager.push()
  // itself; the commit point below (replaceSceneInput's 'change'
  // listener) pushes exactly once, passing the exact before/after
  // File objects as the undo/redo closures' arguments.
  //
  // scene.file is now kept as the live source of truth for the
  // currently-displayed image (previously only blobUrl/fileName were
  // updated on replace, leaving `file` pointing at the original upload
  // forever) — required so undo/redo can regenerate blobUrl from `file`
  // exactly like every other File-retaining entity in this codebase
  // (scenes on delete/restore, FloorMap add/delete).
  function applySceneImage(id, file, fileName) {
    const s = scenes.find(x => x.id === id);
    if (!s) return;
    const oldBlobUrl = s.blobUrl;

    s.file     = file;
    s.fileName = fileName;
    s.blobUrl  = URL.createObjectURL(file);
    s.thumbUrl = null;
    markProjectDirty('シーン画像の更新');

    generateThumb(s.blobUrl, (dataUrl) => {
      s.thumbUrl = dataUrl;
      renderSceneList();
    });

    const idx = scenes.indexOf(s);
    if (idx === currentIdx && compareState.mode === 'single') {
      loadPanorama(s.blobUrl, s.name, s.flipH);
    }
    if (compareState.mode !== 'single') {
      if (idx === compareState.sceneAIndex) loadCompareSphere('a', idx);
      if (idx === compareState.sceneBIndex) loadCompareSphere('b', idx);
      updateCompareSelects();
    }

    URL.revokeObjectURL(oldBlobUrl);
    renderSceneList();
  }

  let _replaceTargetIdx = -1;
  function openReplaceScenePicker(idx) {
    if (!assertEditorMode('シーン画像の更新')) return;
    _replaceTargetIdx = idx;
    replaceSceneInput.value = '';
    replaceSceneInput.click();
  }

  replaceSceneInput.addEventListener('change', () => {
    const f = replaceSceneInput.files[0];
    const idx = _replaceTargetIdx;
    _replaceTargetIdx = -1;
    if (!f || idx < 0 || idx >= scenes.length) return;
    // Defense-in-depth: openReplaceScenePicker() already guards entry, but
    // this is the actual mutation point (native file picker 'change' can
    // fire after a mode switch race, or via a direct programmatic call on
    // the hidden input), so it gets its own check too.
    if (!assertEditorMode('シーン画像の更新')) return;

    const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const maxBytes = 100 * 1024 * 1024;
    if (!allowed.has(f.type) || f.size > maxBytes) {
      showGlobalError('有効な画像ファイルではありません。JPEG・PNG・WebP（100MB以下）を選択してください。');
      return;
    }

    const s = scenes[idx];
    const sceneId       = s.id;
    const beforeFile     = s.file;
    const beforeFileName = s.fileName;
    const afterFile       = f;
    const afterFileName   = f.name;

    applySceneImage(sceneId, afterFile, afterFileName);
    historyManager.push({
      label: 'Update scene image',
      undo: () => applySceneImage(sceneId, beforeFile, beforeFileName),
      redo: () => applySceneImage(sceneId, afterFile, afterFileName),
    });
    showToast('シーンを更新しました');
  });

  let _fadePending = false;
  function switchToScene(idx) {
    if (idx < 0 || idx >= scenes.length) return;
    // Fade transition when already viewing a scene (not first load)
    // v2.13: skip the DOM fade while in VR — the overlay is invisible in-headset
    // and the 150ms delay would only postpone the texture swap.
    if (currentIdx >= 0 && currentIdx !== idx && !_fadePending && compareState.mode === 'single' && !inVrSession) {
      _fadePending = true;
      sceneFadeOverlay.style.opacity = '1';
      setTimeout(() => {
        _doSwitchToScene(idx);
        requestAnimationFrame(() => {
          sceneFadeOverlay.style.opacity = '0';
          _fadePending = false;
        });
      }, 150);
      return;
    }
    _doSwitchToScene(idx);
  }

  function _doSwitchToScene(idx) {
    currentIdx = idx;
    const s = scenes[idx];
    currentSceneNameEl.textContent = s.name;
    if (flipBtn) flipBtn.classList.toggle('active', s.flipH);
    renderSceneList();
    loadPanorama(s.blobUrl, s.name, s.flipH);
    // Auto-sync FloorMap: v2.7 uses marker-based lookup first, then scene.floorplanId fallback
    const markerForScene = projectState.markers.find(m => m.sceneId === s.id);
    const targetFpId = markerForScene?.floorplanId || s.floorplanId || null;
    if (targetFpId && targetFpId !== activeFloorplanId) {
      const fp = projectState.floorplans.find(f => f.id === targetFpId);
      if (fp) {
        activeFloorplanId = targetFpId;
        _updateFloormapSelect();
        renderFloorplanList();
      }
    }
    if (activeFloorplanId) setTimeout(() => { renderFloormapCanvas(); renderMarkerList(); }, 0);
    _updateObserverForScene(s);
  }

  // ---- VR Observer Mode (v2.11) ----
  function _thetaToFloorDeg(t) {
    // theta increases counter-clockwise from +X axis; floor heading is clockwise from north (0°)
    return ((90 - (t * 180 / Math.PI)) + 360) % 360;
  }

  function _updateObserverForScene(s) {
    if (!observerState.enabled) return;
    observerState.sceneId = s.id;
    const om = projectState.markers.find(m => m.sceneId === s.id);
    if (om) {
      observerState.markerId = om.id;
      observerState.floorplanId = om.floorplanId;
    } else {
      observerState.markerId = null;
      observerState.floorplanId = null;
    }
    observerState.updatedAt = Date.now();
    renderObserverPanel();
    renderFloormapCanvas();
  }

  function startObserverMode(role) {
    observerState.enabled = true;
    observerState.role = role || 'observer';
    if (!observerState.sessionId) observerState.sessionId = _genObserverSessionId();
    if (currentIdx >= 0 && scenes[currentIdx]) _updateObserverForScene(scenes[currentIdx]);
    updateObserverBtn();
    renderObserverPanel();
    showToast('Observer Modeを開始しました');
  }

  function endObserverMode() {
    observerState.enabled = false;
    observerState.role = null;
    observerState.connected = false;
    updateObserverBtn();
    renderObserverPanel();
    renderFloormapCanvas();
    showToast('Observer Modeを終了しました');
  }

  function _genObserverSessionId() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const part = () => Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    return `${part()}-${part()}`;
  }

  function updateObserverBtn() {
    if (!observerBtn) return;
    observerBtn.classList.toggle('active', observerState.enabled);
  }

  function renderObserverPanel() {
    if (!observerPanel) return;
    const stateLabel = inVrSession ? 'VR中（追跡中）'
      : observerState.connected ? '接続中'
      : observerState.enabled ? '待機中' : '停止中';
    const scene = scenes.find(sc => sc.id === observerState.sceneId);
    const fp = projectState.floorplans.find(f => f.id === observerState.floorplanId);
    const marker = projectState.markers.find(m => m.id === observerState.markerId);

    const $val = (id) => observerPanel.querySelector('#' + id);
    if ($val('obs-state')) $val('obs-state').textContent = stateLabel;
    if ($val('obs-scene')) $val('obs-scene').textContent = scene ? scene.name : '—';
    if ($val('obs-floorplan')) $val('obs-floorplan').textContent = fp ? fp.name : '—';
    if ($val('obs-marker')) $val('obs-marker').textContent = marker ? `#${marker.order || '?'} ${marker.name || ''}`.trim() : '未配置';
    if ($val('obs-yaw')) $val('obs-yaw').textContent = `${Math.round(observerState.yaw)}°`;
    if ($val('obs-fov')) $val('obs-fov').textContent = `${Math.round(observerState.fov)}°`;
    if ($val('obs-session')) $val('obs-session').textContent = observerState.sessionId || '—';
    if ($val('obs-warning')) {
      $val('obs-warning').style.display = (observerState.enabled && observerState.sceneId && !marker) ? '' : 'none';
    }
    const startBtn = $val('obs-start-btn');
    const endBtn = $val('obs-end-btn');
    if (startBtn) startBtn.style.display = observerState.enabled ? 'none' : '';
    if (endBtn) endBtn.style.display = observerState.enabled ? '' : 'none';
  }

  let _lastObsCanvasYaw = null;
  function _observerFrameTick(yawDeg, fovDeg) {
    observerState.yaw = yawDeg;
    observerState.fov = fovDeg;
    observerState.updatedAt = Date.now();
    const yEl = observerPanel && observerPanel.querySelector('#obs-yaw');
    if (yEl) yEl.textContent = `${Math.round(yawDeg)}°`;
    // Only redraw the FloorMap canvas when the heading changed enough to matter visually
    if (_lastObsCanvasYaw === null || Math.abs(((yawDeg - _lastObsCanvasYaw + 540) % 360) - 180) > 2) {
      _lastObsCanvasYaw = yawDeg;
      if (activeFloorplanId === observerState.floorplanId) renderFloormapCanvas();
    }
  }

  function _getNavOrder() {
    // Priority 1: markers on active floorplan sorted by order
    if (activeFloorplanId) {
      const fpMarkers = projectState.markers
        .filter(m => m.floorplanId === activeFloorplanId)
        .sort((a, b) => (a.order || 999) - (b.order || 999));
      if (fpMarkers.length) {
        return fpMarkers.map(m => scenes.findIndex(s => s.id === m.sceneId)).filter(i => i >= 0);
      }
    }
    // Priority 2: filtered scene indices
    if (sceneFilterFloorplanId) {
      return scenes.reduce((acc, s, i) => {
        if (sceneFilterFloorplanId === '__unplaced__') { if (!isScenePlaced(s)) acc.push(i); }
        else if (isSceneOnFloorplan(s, sceneFilterFloorplanId)) acc.push(i);
        return acc;
      }, []);
    }
    // Priority 3: all scenes in order
    return scenes.map((_, i) => i);
  }

  function prevScene() {
    if (!scenes.length) return;
    const order = _getNavOrder();
    if (order.length <= 1) { switchToScene((currentIdx - 1 + scenes.length) % scenes.length); return; }
    const pos = order.indexOf(currentIdx);
    const nextPos = pos < 0 ? 0 : (pos - 1 + order.length) % order.length;
    switchToScene(order[nextPos]);
  }

  function nextScene() {
    if (!scenes.length) return;
    const order = _getNavOrder();
    if (order.length <= 1) { switchToScene((currentIdx + 1) % scenes.length); return; }
    const pos = order.indexOf(currentIdx);
    const nextPos = pos < 0 ? 0 : (pos + 1) % order.length;
    switchToScene(order[nextPos]);
  }

  // ============================================================
  // Scene removal (delete/restore) — U6: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U6: シーン削除)
  // ============================================================
  // isPresent=false removes the scene (a live delete, or redo replaying
  // one); isPresent=true restores it at its original array index (undo).
  // Both directions restore/remove the exact same marker objects that
  // referenced the scene, so no marker orphaning or duplication can occur
  // across repeated undo/redo. blobUrl is revoked on removal and
  // regenerated from the scene's retained `file` (kept for ZIP export,
  // see handleFiles()) on restore — the same scene object/id is reused
  // throughout, so a saved compare set referencing this scene's id
  // becomes resolvable again the moment it's restored, with no compare-
  // set-specific code needed here at all. Never calls
  // historyManager.push() itself.
  function applySceneRemoval(snapshot, isPresent) {
    const { scene, index, markers } = snapshot;
    if (isPresent) {
      scene.blobUrl = URL.createObjectURL(scene.file);
      scenes.splice(index, 0, scene);
      projectState.markers.push(...markers);
      // After the scene is back in `scenes`, so both endpoints resolve.
      _cascadeRestoreSceneLinks(snapshot);
    } else {
      URL.revokeObjectURL(scene.blobUrl);
      const at = scenes.findIndex(s => s.id === scene.id);
      if (at < 0) return; // already absent — nothing to do
      scenes.splice(at, 1);
      projectState.markers = projectState.markers.filter(m => m.sceneId !== scene.id);
      // Execution-scoped: re-scan and replace the capture on every
      // delete/redo rather than replaying a stale one (docs 8.1).
      _cascadeRemoveSceneLinks(new Set([scene.id]), snapshot);
    }
    markProjectDirty('シーン削除');
    if (activeFloorplanId) { renderFloormapCanvas(); renderMarkerList(); }
    renderSceneFilterBar();
    renderDashboard();
    const targetId = isPresent ? snapshot.beforeCurrentSceneId : snapshot.afterCurrentSceneId;
    const targetIdx = scenes.findIndex(s => s.id === targetId);
    currentIdx = -1;
    if (targetIdx >= 0) switchToScene(targetIdx);
    else renderSceneList();
  }

  function deleteScene(idx) {
    if (idx < 0 || idx >= scenes.length) return;
    if (!assertEditorMode('シーン削除')) return;
    const scene = scenes[idx];
    const wasCurrent = idx === currentIdx;
    if (wasCurrent) stopRender();
    if (compareState.mode !== 'single') exitCompareMode(true);

    if (scenes.length <= 1) {
      // Deleting the last remaining scene wipes the whole project
      // (floorplans/markers/groups too, via clearAllAndShowUpload()) — a
      // full project reset, not a single-scene edit. Same "intentionally
      // out of Undo/Redo scope" category as Import/Export (see
      // HistoryManager's own class comment): not tracked here.
      URL.revokeObjectURL(scene.blobUrl);
      scenes.splice(idx, 1);
      // Mark dirty for the delete itself before the cascade below —
      // deleting the last scene wasn't confirmed through
      // confirmUnsavedChanges(), and it also wipes floorplans/markers/
      // groups via clearAllAndShowUpload(), so this must not silently
      // present as clean just because the project ends up empty.
      markProjectDirty('シーン削除');
      disposeCurrentSphere();
      clearAllAndShowUpload({ markClean: false });
      return;
    }

    // ---- U6: snapshot before mutating ----
    const beforeCurrentSceneId = scenes[currentIdx]?.id ?? null;
    const markers = projectState.markers.filter(m => m.sceneId === scene.id);
    const postSplice = scenes.filter((_, i) => i !== idx);
    let nextIdx;
    if (wasCurrent) nextIdx = Math.min(idx, postSplice.length - 1);
    else if (idx < currentIdx) nextIdx = currentIdx - 1;
    else nextIdx = currentIdx;
    const afterCurrentSceneId = postSplice[nextIdx]?.id ?? null;

    // Pre-existing bookkeeping unrelated to U6 scope: keep compareState's
    // A/B slot indices roughly valid for a future re-entry into compare
    // mode. Not reversed by undo — compare mode/A-B slot state is out of
    // scope, same as U1-U9.
    if (idx < compareState.sceneAIndex) compareState.sceneAIndex--;
    else if (idx === compareState.sceneAIndex) compareState.sceneAIndex = Math.min(compareState.sceneAIndex, postSplice.length - 1);
    if (idx < compareState.sceneBIndex) compareState.sceneBIndex--;
    else if (idx === compareState.sceneBIndex) compareState.sceneBIndex = Math.min(compareState.sceneBIndex, postSplice.length - 1);
    // Keep A !== B if possible
    if (compareState.sceneAIndex === compareState.sceneBIndex && postSplice.length >= 2) {
      compareState.sceneBIndex = compareState.sceneAIndex === 0 ? 1 : 0;
    }
    updateCompareBtns();

    const snapshot = { scene, index: idx, markers, beforeCurrentSceneId, afterCurrentSceneId };
    applySceneRemoval(snapshot, false);
    historyManager.push({
      label: 'Delete scene',
      undo: () => applySceneRemoval(snapshot, true),
      redo: () => applySceneRemoval(snapshot, false),
    });
  }

  // ============================================================
  // Scene order — U6: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U6: シーン並び替え)
  // ============================================================
  // `order` is the full target list of scene ids that were part of this
  // reorder (not a from/to move) — same full-snapshot shape as U9's
  // compare-set arrays, and more robust for undo/redo replay than
  // replaying a single splice: it applies identically regardless of how
  // many moves happened between the snapshot and now.
  //
  // Required fix (Review Agent #4890280247 on PR #49): U7 (scene add/
  // image update) isn't implemented yet, so a scene added *after* this
  // history entry was recorded is untracked by it. `order` only lists the
  // ids this specific reorder actually snapshotted, so this must never
  // rebuild the whole `scenes` array from `order` alone (that would
  // silently drop any scene outside the snapshot). Instead: find every
  // array position CURRENTLY occupied by a snapshotted id, and overwrite
  // only those positions, in order, with the snapshot's target sequence.
  // Any scene not in `order` (or a snapshotted id no longer present,
  // e.g. since deleted) is never read or written at all — same array
  // position, same object reference, same id, same content, throughout.
  //
  // currentIdx and the compare A/B slot indices are re-derived by id
  // after reordering (reordering never changes *which* scene occupies a
  // role, only its position), so this is correct for both directions
  // without needing separate before/after copies of them.
  function applySceneOrder(order) {
    const byId = new Map(scenes.map(s => [s.id, s]));
    const currentSceneId = currentIdx >= 0 ? scenes[currentIdx]?.id : null;
    const sceneAId = compareState.sceneAIndex >= 0 ? scenes[compareState.sceneAIndex]?.id : null;
    const sceneBId = compareState.sceneBIndex >= 0 ? scenes[compareState.sceneBIndex]?.id : null;

    const orderSet = new Set(order);
    const trackedPositions = [];
    scenes.forEach((s, i) => { if (orderSet.has(s.id)) trackedPositions.push(i); });
    const targetIds = order.filter(id => byId.has(id));
    trackedPositions.forEach((pos, i) => { scenes[pos] = byId.get(targetIds[i]); });

    if (currentSceneId != null) currentIdx = scenes.findIndex(s => s.id === currentSceneId);
    if (sceneAId != null) compareState.sceneAIndex = scenes.findIndex(s => s.id === sceneAId);
    if (sceneBId != null) compareState.sceneBIndex = scenes.findIndex(s => s.id === sceneBId);

    markProjectDirty('シーン並び替え');
    renderSceneList();
    if (compareState.mode !== 'single') updateCompareSelects();
    updateCompareBtns();
  }

  // ---- Drag-and-drop reorder ----
  function reorderScene(fromIdx, toIdx) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0) return;
    if (!assertEditorMode('シーン並び替え')) return;

    const before = scenes.map(s => s.id);
    const after = before.slice();
    const [movedId] = after.splice(fromIdx, 1);
    after.splice(toIdx, 0, movedId);

    applySceneOrder(after);
    historyManager.push({
      label: 'Reorder scene',
      undo: () => applySceneOrder(before),
      redo: () => applySceneOrder(after),
    });
  }

  // markClean defaults to false: this function is also called from
  // forced/automatic recovery paths (WebGL context restore, error
  // recovery) where the reset is involuntary, not a confirmed user
  // decision to start fresh — those must NOT silently clear an unsaved
  // dirty flag. Only call sites that represent a genuinely confirmed,
  // intentional "start a new empty project" pass markClean: true.
  function clearAllAndShowUpload({ markClean = false } = {}) {
    if (inVrSession) exitVr();
    if (observerState.enabled) endObserverMode();
    if (compareState.mode !== 'single') exitCompareMode(true);
    stopRender();
    hideToast();
    disposeCurrentSphere();
    hideThumbPreview();
    scenes.forEach(s => URL.revokeObjectURL(s.blobUrl));
    scenes = []; currentIdx = -1; viewerActive = false;

    autoRotate = false;
    autorotateBtn.classList.remove('active');
    compareAutorotBtn.classList.remove('active');

    compareState.mode           = 'single';
    compareState.sceneAIndex    = 0;
    compareState.sceneBIndex    = 1;
    compareState.layout         = 'side';
    compareState.sliderPosition = 50;
    compareState.syncViews      = true;
    compareState.activeSetId    = null;

    // Clear project state
    projectState.floorplans.forEach(fp => URL.revokeObjectURL(fp.blobUrl));
    projectState.floorplans = [];
    projectState.markers    = [];
    projectState.groups     = [];
    projectState.sceneLinks = [];
    projectState.models     = [];
    renderModelList();
    projectState.projectInfo = { client: '', author: '', date: '', notes: '' };
    activeFloorplanId        = null;
    selectedMarkerId         = null;
    isPlacementMode          = false;
    sceneFilterFloorplanId   = null;
    collapsedGroups.clear();
    hideEl(floormapNavigator);
    renderFloorplanList();
    renderSceneFilterBar();
    const dashEl = $('project-dashboard'); if (dashEl) hideEl(dashEl);

    const exitFs = document.exitFullscreen || document.webkitExitFullscreen;
    if ((document.fullscreenElement || document.webkitFullscreenElement) && exitFs)
      exitFs.call(document).catch(() => {});

    hideEl(viewerLayout);
    showEl(uploadSection);
    // The project data itself is always empty/pristine after this point,
    // but whether that counts as an acknowledged "clean" state depends on
    // *why* this ran — see markClean's doc comment above and each call
    // site. The discard *confirmation* before an intentional clear lives
    // at the clear-all-btn/back-btn handlers, not in this shared reset
    // function.
    if (markClean) markProjectClean('プロジェクトをクリア');
  }

  // ============================================================
  // Scene renaming — first operation wired into HistoryManager (v2.22.x+)
  // ============================================================
  // Single point that actually applies a scene's name and refreshes every
  // place that currently displays it (sidebar list, current-scene label,
  // and — matching the rename handler's pre-existing behavior — the
  // compare-mode select labels when compare mode is active). Used both
  // for a live user rename and for undo/redo replaying a past rename, so
  // there is exactly one place that needs to stay in sync with whatever
  // the sidebar/labels actually show.
  //
  // Always marks the project dirty, including when called from undo/redo:
  // those are real changes to the working state relative to whatever was
  // last saved, matching Dirty State's existing "never auto-clean" rule —
  // undoing back to a previously-saved name does not by itself mean the
  // project is saved again.
  //
  // Never calls historyManager.push() itself — only the rename commit
  // handler below does, at the single point a user actually confirms a
  // new name. That keeps undo()/redo() (which call this function) from
  // ever recording a new history entry while replaying one.
  function applySceneName(sceneId, name) {
    const s = scenes.find(sc => sc.id === sceneId);
    if (!s) return;
    s.name = name;
    renderSceneList();
    if (currentIdx >= 0 && scenes[currentIdx] && scenes[currentIdx].id === sceneId) {
      currentSceneNameEl.textContent = name;
    }
    if (compareState.mode !== 'single') updateCompareSelects();
    markProjectDirty('シーン名称変更');
  }

  // ============================================================
  // Render scene list — v2.5: filtered + grouped
  // ============================================================
  function renderSceneList() {
    sceneListEl.innerHTML = '';

    // 1. Filter by active floor plan or unplaced (v2.7: marker-based)
    const visibleIndices = scenes.reduce((acc, s, i) => {
      if (!sceneFilterFloorplanId) acc.push(i);
      else if (sceneFilterFloorplanId === '__unplaced__') { if (!isScenePlaced(s)) acc.push(i); }
      else if (isSceneOnFloorplan(s, sceneFilterFloorplanId)) acc.push(i);
      return acc;
    }, []);

    // 2. Group visible scenes by groupId
    const groupOrder  = [];
    const byGroup     = {};
    const ungrouped   = [];
    visibleIndices.forEach(i => {
      const s = scenes[i];
      const gid = s.groupId && projectState.groups.find(g => g.id === s.groupId) ? s.groupId : null;
      if (gid) {
        if (!byGroup[gid]) { byGroup[gid] = []; groupOrder.push(gid); }
        byGroup[gid].push(i);
      } else {
        ungrouped.push(i);
      }
    });

    const frag = document.createDocumentFragment();

    // 3. Ungrouped scenes first
    ungrouped.forEach(i => frag.appendChild(_createSceneItem(i)));

    // 4. Grouped scenes with collapsible headers
    groupOrder.forEach(gid => {
      const group = projectState.groups.find(g => g.id === gid);
      if (!group) return;
      const isCollapsed = collapsedGroups.has(gid);
      const count = byGroup[gid].length;

      const hdr = document.createElement('li');
      hdr.className = 'scene-group-header';
      hdr.dataset.gid = gid;

      const toggle = document.createElement('span');
      toggle.className = 'scene-group-toggle';
      toggle.textContent = isCollapsed ? '▶' : '▼';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'scene-group-name';
      nameSpan.textContent = group.name;

      const countSpan = document.createElement('span');
      countSpan.className = 'scene-group-count';
      countSpan.textContent = count;

      // Rename button
      const renameBtn = document.createElement('button');
      renameBtn.className = 'scene-group-rename-btn editor-only';
      renameBtn.title = 'グループ名を変更';
      renameBtn.textContent = '✏';
      renameBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        _startGroupRename(hdr, group, nameSpan, renameBtn);
      });

      // Delete button
      const delBtn = document.createElement('button');
      delBtn.className = 'scene-group-del-btn editor-only';
      delBtn.title = 'グループを削除';
      delBtn.textContent = '🗑';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!assertEditorMode('グループ削除')) return;
        if (!confirm('グループを削除しますか？シーンは削除されません。未分類へ移動します。')) return;
        scenes.forEach(s => { if (s.groupId === gid) s.groupId = null; });
        projectState.groups = projectState.groups.filter(g => g.id !== gid);
        collapsedGroups.delete(gid);
        markProjectDirty('グループ削除');
        renderSceneList();
      });

      hdr.appendChild(toggle); hdr.appendChild(nameSpan); hdr.appendChild(countSpan);
      hdr.appendChild(renameBtn); hdr.appendChild(delBtn);
      hdr.addEventListener('click', () => {
        if (collapsedGroups.has(gid)) collapsedGroups.delete(gid); else collapsedGroups.add(gid);
        renderSceneList();
      });
      frag.appendChild(hdr);

      if (!isCollapsed) {
        byGroup[gid].forEach(i => {
          const li = _createSceneItem(i);
          li.classList.add('scene-in-group');
          frag.appendChild(li);
        });
      }
    });

    sceneListEl.appendChild(frag);

    // 5. Update counter
    const shown = visibleIndices.length;
    const total = scenes.length;
    if (!total) {
      sceneCounter.textContent = '0 / 0';
    } else if (sceneFilterFloorplanId) {
      sceneCounter.textContent = `${shown} / ${total}`;
    } else {
      sceneCounter.textContent = `${currentIdx + 1} / ${total}`;
    }
    // Show/hide unplaced warning (v2.7: marker-based)
    if (currentIdx >= 0) {
      const curScene = scenes[currentIdx];
      if (projectState.floorplans.length && curScene && !isScenePlaced(curScene)) showEl(unplacedWarning);
      else hideEl(unplacedWarning);
    }

    sceneListEl.querySelector('.scene-item.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

    // The sceneLink panel (B3) is scoped to the scene currently open, so it
    // follows every repaint of this list: scene switch, add, delete, rename
    // and import all land here. Link-only mutations repaint from the
    // applySceneLink* functions instead, which is what covers undo/redo.
    renderSceneLinkPanel();
    renderSceneLinkNav();
  }

  function _createSceneItem(i) {
    const s = scenes[i];
    const isActive = i === currentIdx;
    const li = document.createElement('li');
    li.className = 'scene-item' + (isActive ? ' active' : '');
    li.draggable = canMutateProject();
    li.dataset.idx = i;

    // ---- Left: meta block (number/name row + sub-info row) ----
    const main = document.createElement('div');
    main.className = 'scene-item-main';

    const titleRow = document.createElement('div');
    titleRow.className = 'scene-item-title-row';

    const numEl = document.createElement('span');
    numEl.className = 'scene-num';
    numEl.textContent = i + 1;
    titleRow.appendChild(numEl);

    const nameEl = document.createElement('span');
    nameEl.className = 'scene-name';
    nameEl.textContent = s.name;
    nameEl.title = s.name;
    titleRow.appendChild(nameEl);

    nameEl.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (!canMutateProject()) return;
      nameEl.contentEditable = 'true';
      nameEl.classList.add('editing');
      const r = document.createRange();
      r.selectNodeContents(nameEl);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    });
    nameEl.addEventListener('blur', () => {
      nameEl.contentEditable = 'false';
      nameEl.classList.remove('editing');
      if (!canMutateProject()) return;
      const n = nameEl.textContent.trim();
      if (n && n !== s.name) {
        // Capture before/after now — s.id never changes, but s.name is
        // about to; renderSceneList() inside applySceneName() also
        // recreates this exact DOM node, so nothing here is touched again
        // after the branch below.
        const sceneId = s.id, oldName = s.name, newName = n;
        applySceneName(sceneId, newName);
        historyManager.push({
          label: 'Rename scene',
          undo: () => applySceneName(sceneId, oldName),
          redo: () => applySceneName(sceneId, newName),
        });
      } else {
        nameEl.textContent = s.name;
        nameEl.title = s.name;
        if (i === currentIdx) currentSceneNameEl.textContent = s.name;
        if (compareState.mode !== 'single') updateCompareSelects();
      }
    });
    nameEl.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter')  { e.preventDefault(); nameEl.blur(); }
      if (e.key === 'Escape') { nameEl.textContent = s.name; nameEl.blur(); }
    });

    // Marker order badge (e.g. "#1") — prefers a marker on the active floorplan
    const marker = projectState.markers.find(m => m.sceneId === s.id && m.floorplanId === activeFloorplanId)
                 || projectState.markers.find(m => m.sceneId === s.id);
    if (marker && marker.order) {
      const ordEl = document.createElement('span');
      ordEl.className = 'scene-order-badge';
      ordEl.textContent = `#${marker.order}`;
      ordEl.title = 'FloorMap上の番号';
      titleRow.appendChild(ordEl);
    }

    main.appendChild(titleRow);

    const subRow = document.createElement('div');
    subRow.className = 'scene-item-sub-row';

    const fp = s.floorplanId ? projectState.floorplans.find(f => f.id === s.floorplanId) : null;
    if (fp) {
      const badge = document.createElement('span');
      badge.className = 'scene-floor-badge';
      badge.textContent = fp.name;
      badge.title = fp.name;
      subRow.appendChild(badge);
    }

    const curGroup = s.groupId ? projectState.groups.find(g => g.id === s.groupId) : null;
    if (curGroup) {
      const gTag = document.createElement('span');
      gTag.className = 'scene-group-tag';
      gTag.textContent = curGroup.name;
      gTag.title = `グループ: ${curGroup.name}`;
      subRow.appendChild(gTag);
    }

    if (projectState.floorplans.length) {
      const placed = isScenePlaced(s);
      const statusEl = document.createElement('span');
      statusEl.className = 'scene-status-tag' + (placed ? ' placed' : ' unplaced');
      statusEl.textContent = placed ? '配置済' : '未配置';
      subRow.appendChild(statusEl);
    }

    main.appendChild(subRow);

    // ---- Right: fixed-size thumbnail ----
    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'scene-thumb-wrap' + (s.thumbUrl ? '' : ' scene-thumb-placeholder');
    if (s.thumbUrl) {
      const img = document.createElement('img');
      img.className = 'scene-thumb'; img.src = s.thumbUrl; img.alt = ''; img.draggable = false;
      thumbWrap.appendChild(img);
      thumbWrap.addEventListener('mouseenter', () => showThumbPreview(s.thumbUrl, li));
      thumbWrap.addEventListener('mouseleave', hideThumbPreview);
    }
    if (compareState.mode !== 'single') {
      if (i === compareState.sceneAIndex) {
        const ab = document.createElement('span');
        ab.className = 'scene-ab-badge scene-ab-badge-a'; ab.textContent = 'A';
        thumbWrap.appendChild(ab);
      } else if (i === compareState.sceneBIndex) {
        const ab = document.createElement('span');
        ab.className = 'scene-ab-badge scene-ab-badge-b'; ab.textContent = 'B';
        thumbWrap.appendChild(ab);
      }
    }

    // ---- Actions: compact, revealed on hover/focus ----
    const actions = document.createElement('div');
    actions.className = 'scene-item-actions';

    const groupBtn = document.createElement('button');
    groupBtn.className = 'scene-group-btn editor-only' + (curGroup ? ' has-group' : '');
    groupBtn.title = curGroup ? `グループ: ${curGroup.name}（クリックで変更）` : 'グループを設定';
    groupBtn.textContent = '📁';
    groupBtn.addEventListener('click', (e) => { e.stopPropagation(); openGroupPicker(i, groupBtn); });
    actions.appendChild(groupBtn);

    const replaceBtn = document.createElement('button');
    replaceBtn.className = 'scene-replace-btn editor-only';
    replaceBtn.title = '画像を差し替え（markers/比較セット/グループ/平面図紐付けは維持）';
    replaceBtn.textContent = '🖼';
    replaceBtn.addEventListener('click', (e) => { e.stopPropagation(); openReplaceScenePicker(i); });
    actions.appendChild(replaceBtn);

    const delBtn = document.createElement('button');
    delBtn.className = 'scene-delete-btn editor-only';
    delBtn.title = 'このシーンを削除';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteScene(i); });
    actions.appendChild(delBtn);

    li.appendChild(main);
    li.appendChild(thumbWrap);
    li.appendChild(actions);

    // Click to switch scene
    li.addEventListener('click', () => {
      if (nameEl.contentEditable === 'true') return;
      if (i !== currentIdx) switchToScene(i);
    });

    // Drag & Drop
    li.addEventListener('dragstart', (e) => {
      dragSrcIdx = i; li.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(i));
    });
    li.addEventListener('dragend', () => {
      dragSrcIdx = -1; dragOverIdx = -1;
      li.classList.remove('dragging');
      sceneListEl.querySelectorAll('.drop-before,.drop-after').forEach(el =>
        el.classList.remove('drop-before', 'drop-after'));
    });
    li.addEventListener('dragover', (e) => {
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      if (dragSrcIdx === i) return;
      const rect = li.getBoundingClientRect();
      const insertBefore = e.clientY < rect.top + rect.height / 2;
      sceneListEl.querySelectorAll('.drop-before,.drop-after').forEach(el => {
        if (el !== li) el.classList.remove('drop-before', 'drop-after');
      });
      if (insertBefore) {
        li.classList.add('drop-before'); li.classList.remove('drop-after'); dragOverIdx = i;
      } else {
        li.classList.add('drop-after'); li.classList.remove('drop-before'); dragOverIdx = i + 1;
      }
    });
    li.addEventListener('dragleave', () => li.classList.remove('drop-before', 'drop-after'));
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      li.classList.remove('drop-before', 'drop-after');
      if (dragSrcIdx < 0 || dragSrcIdx === dragOverIdx) return;
      let insertAt = dragOverIdx;
      if (insertAt > dragSrcIdx) insertAt--;
      reorderScene(dragSrcIdx, insertAt);
    });

    return li;
  }

  // ============================================================
  // Scene filter bar (v2.5)
  // ============================================================
  function renderSceneFilterBar() {
    const bar = $('scene-filter-bar');
    if (!bar) return;
    if (!projectState.floorplans.length) { hideEl(bar); return; }
    showEl(bar);
    bar.innerHTML = '';

    // Label (v2.8)
    const label = document.createElement('div');
    label.className = 'scene-filter-label';
    label.textContent = '表示範囲';
    bar.appendChild(label);

    const allBtn = document.createElement('button');
    allBtn.className = 'scene-filter-btn' + (!sceneFilterFloorplanId ? ' active' : '');
    allBtn.textContent = `すべて (${scenes.length})`;
    allBtn.addEventListener('click', () => {
      sceneFilterFloorplanId = null;
      renderSceneFilterBar(); renderSceneList();
    });
    bar.appendChild(allBtn);

    projectState.floorplans.forEach(fp => {
      const count = scenes.filter(s => isSceneOnFloorplan(s, fp.id)).length;
      const btn = document.createElement('button');
      btn.className = 'scene-filter-btn' + (sceneFilterFloorplanId === fp.id ? ' active' : '');
      btn.textContent = `${fp.name} (${count})`;
      btn.title = fp.name;
      btn.addEventListener('click', () => {
        sceneFilterFloorplanId = fp.id;
        if (fp.id !== activeFloorplanId) setActiveFloorplan(fp.id);
        renderSceneFilterBar(); renderSceneList();
      });
      bar.appendChild(btn);
    });

    // Unplaced tab (marker-based)
    const unplacedCount = scenes.filter(s => !isScenePlaced(s)).length;
    if (unplacedCount > 0) {
      const btn = document.createElement('button');
      btn.className = 'scene-filter-btn' + (sceneFilterFloorplanId === '__unplaced__' ? ' active' : '');
      btn.textContent = `未配置 (${unplacedCount})`;
      btn.title = 'マーカーが配置されていないシーン';
      btn.addEventListener('click', () => {
        sceneFilterFloorplanId = '__unplaced__';
        renderSceneFilterBar(); renderSceneList();
      });
      bar.appendChild(btn);
    }
  }

  // ============================================================
  // Project Dashboard (v2.7)
  // ============================================================
  function renderDashboard() {
    const el = $('project-dashboard');
    if (!el) return;
    if (!scenes.length && !projectState.floorplans.length) { hideEl(el); return; }
    showEl(el);
    const placedCount   = scenes.filter(s => isScenePlaced(s)).length;
    const unplacedCount = scenes.length - placedCount;
    const placedPct     = scenes.length ? Math.round(placedCount / scenes.length * 100) : 0;
    const csets         = _loadCompareSets();
    el.innerHTML =
      `<div class="dashboard-grid">` +
      `<div class="dashboard-cell"><span class="dashboard-val">${scenes.length}</span><span class="dashboard-lbl">シーン</span></div>` +
      `<div class="dashboard-cell"><span class="dashboard-val">${projectState.floorplans.length}</span><span class="dashboard-lbl">FloorMap</span></div>` +
      `<div class="dashboard-cell"><span class="dashboard-val">${projectState.markers.length}</span><span class="dashboard-lbl">マーカー</span></div>` +
      `<div class="dashboard-cell dashboard-cell-placed" title="配置済シーンをフィルタ" style="cursor:pointer"><span class="dashboard-val dashboard-placed">${placedCount}</span><span class="dashboard-lbl">配置済</span></div>` +
      `<div class="dashboard-cell dashboard-cell-unplaced" title="未配置シーンをフィルタ" style="cursor:pointer"><span class="dashboard-val dashboard-unplaced">${unplacedCount}</span><span class="dashboard-lbl">未配置</span></div>` +
      `<div class="dashboard-cell"><span class="dashboard-val">${projectState.groups.length}</span><span class="dashboard-lbl">グループ</span></div>` +
      `<div class="dashboard-cell"><span class="dashboard-val">${csets.length}</span><span class="dashboard-lbl">比較セット</span></div>` +
      `<div class="dashboard-cell dashboard-cell-rate"><span class="dashboard-val dashboard-rate">${placedPct}%</span><span class="dashboard-lbl">配置率</span></div>` +
      `</div>`;
    // Click handlers for placed/unplaced cells (v2.8)
    el.querySelector('.dashboard-cell-unplaced')?.addEventListener('click', () => {
      sceneFilterFloorplanId = '__unplaced__';
      renderSceneFilterBar(); renderSceneList();
    });
    el.querySelector('.dashboard-cell-placed')?.addEventListener('click', () => {
      sceneFilterFloorplanId = null;
      renderSceneFilterBar(); renderSceneList();
    });
  }

  // ============================================================
  // Group picker (v2.5)
  // ============================================================
  function openGroupPicker(sceneIdx, anchorEl) {
    if (!assertEditorMode('グループ編集')) return;
    _groupPickerSceneIdx = sceneIdx;
    const picker = $('group-picker');
    _renderGroupPickerList();
    showEl(picker);
    const rect = anchorEl.getBoundingClientRect();
    picker.style.left = Math.min(rect.left, window.innerWidth - 230) + 'px';
    picker.style.top  = Math.min(rect.bottom + 4, window.innerHeight - 250) + 'px';
    setTimeout(() => document.addEventListener('click', _onGroupPickerOutside, { once: true }), 0);
  }

  function _onGroupPickerOutside(e) {
    const picker = $('group-picker');
    if (picker && !picker.contains(e.target)) {
      closeGroupPicker();
    } else {
      document.addEventListener('click', _onGroupPickerOutside, { once: true });
    }
  }

  function closeGroupPicker() {
    const picker = $('group-picker');
    if (picker) hideEl(picker);
    _groupPickerSceneIdx = -1;
  }

  function _renderGroupPickerList() {
    const list = $('group-picker-list');
    list.innerHTML = '';
    const s = _groupPickerSceneIdx >= 0 ? scenes[_groupPickerSceneIdx] : null;

    const noneItem = document.createElement('li');
    noneItem.className = 'group-picker-item' + (!s?.groupId ? ' active' : '');
    noneItem.textContent = '未分類';
    noneItem.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!assertEditorMode('グループ割り当て')) return;
      if (s && s.groupId !== null) { s.groupId = null; markProjectDirty('グループ割り当て'); }
      closeGroupPicker(); renderSceneList();
    });
    list.appendChild(noneItem);

    projectState.groups.forEach(g => {
      const item = document.createElement('li');
      item.className = 'group-picker-item' + (s?.groupId === g.id ? ' active' : '');

      const nameSpan = document.createElement('span');
      nameSpan.textContent = g.name;

      const delBtn = document.createElement('button');
      delBtn.className = 'group-picker-del';
      delBtn.textContent = '×';
      delBtn.title = 'グループを削除';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!assertEditorMode('グループ削除')) return;
        scenes.forEach(sc => { if (sc.groupId === g.id) sc.groupId = null; });
        projectState.groups = projectState.groups.filter(x => x.id !== g.id);
        collapsedGroups.delete(g.id);
        markProjectDirty('グループ削除');
        _renderGroupPickerList(); renderSceneList();
      });

      item.appendChild(nameSpan); item.appendChild(delBtn);
      item.addEventListener('click', (e) => {
        if (e.target === delBtn) return;
        e.stopPropagation();
        if (!assertEditorMode('グループ割り当て')) return;
        if (s && s.groupId !== g.id) { s.groupId = g.id; markProjectDirty('グループ割り当て'); }
        closeGroupPicker(); renderSceneList();
      });
      list.appendChild(item);
    });
  }

  // ============================================================
  // Group rename (v2.6)
  // ============================================================
  function _startGroupRename(hdr, group, nameSpan, renameBtn) {
    if (!assertEditorMode('グループ名変更')) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'scene-group-name-input';
    input.value = group.name;
    input.maxLength = 40;
    hdr.replaceChild(input, nameSpan);
    renameBtn.style.opacity = '0';
    input.focus();
    input.select();
    const commit = () => {
      const v = input.value.trim();
      if (v && v !== group.name) { group.name = v; markProjectDirty('グループ名変更'); }
      renderSceneList();
    };
    const cancel = () => renderSceneList();
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter')  { e.preventDefault(); input.removeEventListener('blur', commit); commit(); }
      if (e.key === 'Escape') { input.removeEventListener('blur', commit); cancel(); }
    });
  }

  // ============================================================
  // Thumb hover preview
  // ============================================================
  function showThumbPreview(thumbUrl, itemEl) {
    clearTimeout(thumbPreviewTimer);
    thumbPreviewTimer = setTimeout(() => {
      if (!thumbUrl) return;
      thumbPreviewImg.src = thumbUrl;
      thumbPreview.style.display = '';
      // Position: to the right of the sidebar
      const sidebarEl = itemEl.closest('.scene-panel');
      const sidebarRect = sidebarEl ? sidebarEl.getBoundingClientRect() : { right: 250 };
      const itemRect = itemEl.getBoundingClientRect();
      const pw = 240, ph = 135;
      let left = sidebarRect.right + 8;
      let top  = itemRect.top + (itemRect.height - ph) / 2;
      // Clamp to viewport
      top  = Math.max(8, Math.min(window.innerHeight - ph - 8, top));
      left = Math.max(8, Math.min(window.innerWidth  - pw - 8, left));
      thumbPreview.style.left = `${left}px`;
      thumbPreview.style.top  = `${top}px`;
    }, 120);
  }

  function hideThumbPreview() {
    clearTimeout(thumbPreviewTimer);
    thumbPreview.style.display = 'none';
  }

  // ============================================================
  // Compare button availability
  // ============================================================
  function updateCompareBtns() {
    const ok = scenes.length >= 2;
    splitCompareBtn.disabled  = !ok;
    sliderCompareBtn.disabled = !ok;
    splitCompareBtn.title  = ok ? '分割して2シーンを比較 (C)' : '2枚以上のシーンが必要です';
    sliderCompareBtn.title = ok ? 'スライダーで2シーンを比較 (S)' : '2枚以上のシーンが必要です';
    switchToSplitBtn.disabled  = !ok;
    switchToSliderBtn.disabled = !ok;
    updateVrBtn();
  }

  // ============================================================
  // Panorama load
  // ============================================================
  function loadPanorama(src, name, flipH) {
    showLoadingOverlay(true, `「${name}」を読み込み中…`);
    hideErrorOverlay();
    stopRender();

    new THREE.TextureLoader().load(
      src,
      (texture) => {
        // three 0.169: renderer.outputColorSpace のデフォルトが sRGB のため、
        // 写真テクスチャは sRGB として明示しないと色が浅く（白っぽく）なる。
        texture.colorSpace = THREE.SRGBColorSpace;
        buildSphere(texture, flipH);
        showLoadingOverlay(false);
        // v2.13: during a VR session the XR animation loop is already rendering —
        // starting the rAF loop as well would double-render every frame.
        if (!inVrSession) startRender();
        showToast('ドラッグで自由に見回せます');
      },
      (prog) => {
        if (prog.total > 0) {
          const pct = Math.round(prog.loaded / prog.total * 100);
          showLoadingOverlay(true, `「${name}」を読み込み中… ${pct}%`);
        }
      },
      () => {
        showLoadingOverlay(false);
        showError('画像の読み込みに失敗しました。\n正距円筒図法の JPEG / PNG / WebP を選択してください。');
      }
    );
  }

  // Panorama orientation (v2.24).
  //
  // three.js SphereGeometry carries a leading minus on x
  // (vertex.x = -r*cos(phi)*sin(theta)), and `side: BackSide` only changes
  // which faces are culled — it moves no vertex and rewrites no UV. So an
  // untouched texture on a BackSide sphere samples u = 0.5 - theta/360:
  // turning right walks LEFT through the source image, i.e. the panorama is
  // mirrored. (The canonical three.js equirectangular example avoids this
  // with geometry.scale(-1,1,1) on a FrontSide sphere, which differs from
  // plain BackSide by exactly one horizontal mirror.)
  //
  // The fix is applied on the texture rather than by switching to
  // scale(-1,1,1), because that form also rotates the mapping by 180 degrees
  // and would move the initial view from the image centre to its left edge.
  // Mirroring the sample instead gives u = 0.5 + theta/360: upright, and
  // theta=0 still shows the centre, so existing framing is untouched.
  //
  // Consequently flipH=true is the IDENTITY sample and flipH=false is the
  // mirrored one. flipH now means what the UI always claimed it meant — a
  // user-requested left/right mirror — instead of silently cancelling the
  // renderer's own mirror. The heading sign convention in
  // thetaToFloorRotation()/_sceneLinkThetaDeg()/_sceneLinkRingPosition() is
  // inverted in lockstep; see thetaToFloorRotation() for why that keeps
  // every stored marker.rotation and sceneLink.heading valid.
  function buildSphere(texture, flipH) {
    disposeCurrentSphere();
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.x = flipH ? 1 : -1;
    texture.offset.x = flipH ? 0 : 1;
    const geo = new THREE.SphereGeometry(500, 60, 40);
    const mat = new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide });
    sphere = new THREE.Mesh(geo, mat);
    threeScene.add(sphere);
    // v2.13: in VR the HMD owns the camera pose — resetting phi/theta/fov here
    // would fight WebXR and visibly snap the view on in-headset scene switches.
    if (!inVrSession) resetView();
  }

  function loadCompareSphere(side, idx) {
    if (idx < 0 || idx >= scenes.length) return;
    const s      = scenes[idx];
    const loadEl = side === 'a' ? loadingA : loadingB;
    const nameEl = side === 'a' ? compareNameA : compareNameB;
    nameEl.textContent = s.name;
    showEl(loadEl);

    new THREE.TextureLoader().load(
      s.blobUrl,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        // Same orientation convention as buildSphere() — compare panes must
        // never disagree with the single view about which way round a scene is.
        texture.wrapS = THREE.RepeatWrapping;
        texture.repeat.x = s.flipH ? 1 : -1;
        texture.offset.x = s.flipH ? 0 : 1;
        const mesh = new THREE.Mesh(
          new THREE.SphereGeometry(500, 60, 40),
          new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide })
        );
        if (side === 'a') {
          disposeMesh(sphereA, sceneA); sphereA = mesh; sceneA.add(sphereA);
          fitOnePane(canvasA, rendererA, cameraA);
        } else {
          disposeMesh(sphereB, sceneB); sphereB = mesh; sceneB.add(sphereB);
          fitOnePane(canvasB, rendererB, cameraB);
        }
        hideEl(loadEl);
      },
      null,
      () => hideEl(loadEl)
    );
  }

  // ============================================================
  // Render loop (v2.16 — single setAnimationLoop, WebXR-Sandbox runtime)
  // ============================================================
  // One loop drives both normal and VR rendering, exactly like the Sandbox.
  // While an XR session is presenting, three.js internally moves
  // setAnimationLoop onto the session's requestAnimationFrame — the loop
  // itself is never swapped or torn down around session start/end.
  function renderLoop() {
    if (inVrSession) { vrFrame(); return; }

    if (compareState.mode === 'split' || compareState.mode === 'slider') {
      if (compareState.syncViews) {
        if (autoRotate && !isDragging && !isSliderDragging) theta += AUTO_ROTATE_SPEED;
        const lx = Math.sin(phi) * Math.cos(theta);
        const ly = Math.cos(phi);
        const lz = Math.sin(phi) * Math.sin(theta);
        if (rendererA && sceneA && cameraA) { cameraA.lookAt(lx,ly,lz); rendererA.render(sceneA, cameraA); }
        if (rendererB && sceneB && cameraB) { cameraB.lookAt(lx,ly,lz); rendererB.render(sceneB, cameraB); }
      } else {
        if (autoRotate && !isDragging && !isSliderDragging) {
          thetaA += AUTO_ROTATE_SPEED;
          thetaB += AUTO_ROTATE_SPEED;
        }
        if (rendererA && sceneA && cameraA) {
          cameraA.fov = fovA; cameraA.updateProjectionMatrix();
          cameraA.lookAt(Math.sin(phiA)*Math.cos(thetaA), Math.cos(phiA), Math.sin(phiA)*Math.sin(thetaA));
          rendererA.render(sceneA, cameraA);
        }
        if (rendererB && sceneB && cameraB) {
          cameraB.fov = fovB; cameraB.updateProjectionMatrix();
          cameraB.lookAt(Math.sin(phiB)*Math.cos(thetaB), Math.cos(phiB), Math.sin(phiB)*Math.sin(thetaB));
          rendererB.render(sceneB, cameraB);
        }
      }
    } else {
      if (autoRotate && !isDragging) theta += AUTO_ROTATE_SPEED;
      const lx = Math.sin(phi) * Math.cos(theta);
      const ly = Math.cos(phi);
      const lz = Math.sin(phi) * Math.sin(theta);
      if (renderer && threeScene && camera) { camera.lookAt(lx,ly,lz); renderer.render(threeScene, camera); }
      if (observerState.enabled) _observerFrameTick(_thetaToFloorDeg(theta), fov);
    }
  }

  function startRender() {
    if (animLoopActive) return;
    if (!renderer) initThree();
    if (compareState.mode === 'single') fitSingleCanvas();
    animLoopActive = true;
    renderer.setAnimationLoop(renderLoop);
  }

  function stopRender() {
    // v2.16: never tear the loop down mid-VR-session — the XR compositor
    // drives it (loadPanorama calls stopRender() on every scene switch,
    // including switches triggered from inside VR).
    if (inVrSession) return;
    if (animLoopActive && renderer) renderer.setAnimationLoop(null);
    animLoopActive = false;
  }

  // ============================================================
  // View control
  // ============================================================
  function resetView() {
    phi = DEFAULT_PHI; theta = DEFAULT_THETA; fov = DEFAULT_FOV;
    phiA = DEFAULT_PHI; thetaA = DEFAULT_THETA; fovA = DEFAULT_FOV;
    phiB = DEFAULT_PHI; thetaB = DEFAULT_THETA; fovB = DEFAULT_FOV;
    applyFov();
  }

  function applyFov() {
    if (camera)  { camera.fov  = fov; camera.updateProjectionMatrix(); }
    if (cameraA) { cameraA.fov = fov; cameraA.updateProjectionMatrix(); }
    if (cameraB) { cameraB.fov = fov; cameraB.updateProjectionMatrix(); }
    statusFov.textContent = `FOV: ${Math.round(fov)}°`;
  }

  // ============================================================
  // View sync toggle
  // ============================================================
  function toggleSyncViews() {
    compareState.syncViews = !compareState.syncViews;
    if (compareState.syncViews) {
      phiA = phi; thetaA = theta; fovA = fov;
      phiB = phi; thetaB = theta; fovB = fov;
      if (cameraA) { cameraA.fov = fov; cameraA.updateProjectionMatrix(); }
      if (cameraB) { cameraB.fov = fov; cameraB.updateProjectionMatrix(); }
    }
    updateSyncBtn();
    showToast(compareState.syncViews ? '視点同期 ON — 両面が連動します' : '視点同期 OFF — 別々に操作できます');
  }

  function updateSyncBtn() {
    syncBtn.classList.toggle('active', compareState.syncViews);
    const label = syncBtn.querySelector('.btn-label');
    if (label) label.textContent = compareState.syncViews ? '視点同期 ON' : '視点同期 OFF';
  }

  // ============================================================
  // Show viewer
  // ============================================================
  function showViewerLayout() {
    viewerActive = true;
    hideEl(uploadSection);
    viewerLayout.style.display = 'flex';
    showEl(toolbarSingle);
    hideEl(toolbarCompare);
    showEl(viewerContainer);
    hideEl(compareContainer);
    updateCompareBtns();
  }

  // ============================================================
  // Split compare mode
  // ============================================================
  function enterSplitMode({ idxA, idxB, layout, syncViews } = {}) {
    if (scenes.length < 2) { showToast('分割比較には2枚以上のシーンが必要です'); return; }
    if (compareState.mode === 'slider') _exitCompareUI();

    compareState.mode = 'split';
    if (idxA !== undefined) {
      compareState.sceneAIndex = idxA;
      compareState.sceneBIndex = idxB;
      if (layout !== undefined) compareState.layout = layout;
    } else {
      compareState.sceneAIndex = currentIdx >= 0 ? currentIdx : 0;
      compareState.sceneBIndex = compareState.sceneAIndex === scenes.length - 1
        ? compareState.sceneAIndex - 1 : compareState.sceneAIndex + 1;
      compareState.layout = 'side';
    }

    hideEl(viewerContainer);
    hideEl(toolbarSingle);
    showEl(toolbarCompare);
    showEl(compareContainer);
    compareContainer.classList.remove('slider-mode');
    hideEl(sliderDivider);
    paneBEl.style.clipPath    = '';
    paneBEl.style.pointerEvents = '';

    showEl(layoutLrBtn);
    showEl(layoutTbBtn);
    showEl(splitLayoutSep);

    applyCompareLayout(false);
    updateCompareSelects();
    switchToSplitBtn.classList.add('active');
    switchToSliderBtn.classList.remove('active');

    compareState.syncViews = syncViews !== undefined ? syncViews : true;
    phiA = phi; thetaA = theta; fovA = fov;
    phiB = phi; thetaB = theta; fovB = fov;
    updateSyncBtn();

    initCompareRenderers();
    requestAnimationFrame(() => {
      fitComparePanes();
      loadCompareSphere('a', compareState.sceneAIndex);
      loadCompareSphere('b', compareState.sceneBIndex);
    });
    stopRender(); startRender();
    updateVrBtn();
  }

  // ============================================================
  // Slider compare mode
  // ============================================================
  function enterSliderMode({ idxA, idxB, sliderPos, syncViews } = {}) {
    if (scenes.length < 2) { showToast('スライダー比較には2枚以上のシーンが必要です'); return; }
    if (compareState.mode === 'split') _exitCompareUI();

    compareState.mode = 'slider';
    if (idxA !== undefined) {
      compareState.sceneAIndex = idxA;
      compareState.sceneBIndex = idxB;
    } else {
      compareState.sceneAIndex = currentIdx >= 0 ? currentIdx : 0;
      compareState.sceneBIndex = compareState.sceneAIndex === scenes.length - 1
        ? compareState.sceneAIndex - 1 : compareState.sceneAIndex + 1;
    }

    hideEl(viewerContainer);
    hideEl(toolbarSingle);
    showEl(toolbarCompare);
    showEl(compareContainer);
    compareContainer.classList.add('slider-mode');
    compareContainer.classList.remove('stack');
    showEl(sliderDivider);
    paneBEl.style.pointerEvents = 'none';

    hideEl(layoutLrBtn);
    hideEl(layoutTbBtn);
    hideEl(splitLayoutSep);

    switchToSliderBtn.classList.add('active');
    switchToSplitBtn.classList.remove('active');

    compareState.syncViews = syncViews !== undefined ? syncViews : true;
    phiA = phi; thetaA = theta; fovA = fov;
    phiB = phi; thetaB = theta; fovB = fov;
    updateSyncBtn();

    compareState.sliderPosition = sliderPos !== undefined ? sliderPos : 50;
    updateSlider(compareState.sliderPosition);

    updateCompareSelects();
    initCompareRenderers();
    requestAnimationFrame(() => {
      fitComparePanes();
      loadCompareSphere('a', compareState.sceneAIndex);
      loadCompareSphere('b', compareState.sceneBIndex);
    });
    stopRender(); startRender();
    updateVrBtn();
  }

  function _exitCompareUI() {
    compareContainer.classList.remove('slider-mode', 'stack');
    paneBEl.style.clipPath    = '';
    paneBEl.style.pointerEvents = '';
  }

  function exitCompareMode(silent) {
    if (compareState.mode === 'single' && !silent) return;
    _exitCompareUI();
    compareState.mode = 'single';

    hideEl(compareContainer);
    hideEl(sliderDivider);
    hideEl(toolbarCompare);
    showEl(toolbarSingle);
    showEl(viewerContainer);
    switchToSplitBtn.classList.remove('active');
    switchToSliderBtn.classList.remove('active');

    stopRender();
    if (scenes.length) { fitSingleCanvas(); startRender(); }
    updateVrBtn();
  }

  function applyCompareLayout(fit) {
    if (compareState.layout === 'stack') {
      compareContainer.classList.add('stack');
      layoutLrBtn.classList.remove('active');
      layoutTbBtn.classList.add('active');
    } else {
      compareContainer.classList.remove('stack');
      layoutLrBtn.classList.add('active');
      layoutTbBtn.classList.remove('active');
    }
    if (fit !== false) requestAnimationFrame(fitComparePanes);
  }

  function updateCompareSelects() {
    const sa = scenes[compareState.sceneAIndex];
    const sb = scenes[compareState.sceneBIndex];
    if (sa) {
      if (sa.thumbUrl) { pickerThumbA.src = sa.thumbUrl; pickerThumbA.style.display = ''; }
      else pickerThumbA.style.display = 'none';
      pickerNameA.textContent = sa.name;
    }
    if (sb) {
      if (sb.thumbUrl) { pickerThumbB.src = sb.thumbUrl; pickerThumbB.style.display = ''; }
      else pickerThumbB.style.display = 'none';
      pickerNameB.textContent = sb.name;
    }
    if (flipABtn) flipABtn.classList.toggle('active', sa?.flipH || false);
    if (flipBBtn) flipBBtn.classList.toggle('active', sb?.flipH || false);
  }

  // ============================================================
  // Scene picker dropdown
  // ============================================================
  function openPicker(side) {
    if (pickerActiveSide === side) { closePicker(); return; }
    pickerActiveSide = side;

    pickerDropdownList.innerHTML = '';
    scenes.forEach((s, i) => {
      const curIdx = side === 'a' ? compareState.sceneAIndex : compareState.sceneBIndex;
      const li = document.createElement('li');
      li.className = 'picker-item' + (i === curIdx ? ' selected' : '');
      li.setAttribute('role', 'option');

      const thumbEl = document.createElement('div');
      thumbEl.className = 'picker-item-thumb' + (s.thumbUrl ? '' : ' picker-item-thumb-empty');
      if (s.thumbUrl) {
        const img = document.createElement('img');
        img.src = s.thumbUrl; img.alt = ''; img.draggable = false;
        thumbEl.appendChild(img);
      }
      const numEl = document.createElement('span');
      numEl.className = 'picker-item-num';
      numEl.textContent = i + 1;
      const nameEl = document.createElement('span');
      nameEl.className = 'picker-item-name';
      nameEl.textContent = s.name;

      li.appendChild(thumbEl);
      li.appendChild(numEl);
      li.appendChild(nameEl);

      li.addEventListener('click', () => {
        if (side === 'a') {
          compareState.sceneAIndex = i;
          loadCompareSphere('a', i);
        } else {
          compareState.sceneBIndex = i;
          loadCompareSphere('b', i);
        }
        updateCompareSelects();
        closePicker();
      });
      pickerDropdownList.appendChild(li);
    });

    const btn = side === 'a' ? pickerBtnA : pickerBtnB;
    const rect = btn.getBoundingClientRect();
    pickerDropdown.style.display = '';
    pickerDropdown.style.left = `${rect.left}px`;
    pickerDropdown.style.top  = `${rect.bottom + 4}px`;

    requestAnimationFrame(() => {
      const dpRect = pickerDropdown.getBoundingClientRect();
      if (dpRect.right > window.innerWidth - 8)
        pickerDropdown.style.left = `${Math.max(8, window.innerWidth - dpRect.width - 8)}px`;
      if (dpRect.bottom > window.innerHeight - 8)
        pickerDropdown.style.top = `${Math.max(8, rect.top - dpRect.height - 4)}px`;
    });
  }

  function closePicker() {
    pickerActiveSide = null;
    pickerDropdown.style.display = 'none';
  }

  // ============================================================
  // Compare sets — localStorage CRUD
  // ============================================================
  function _loadCompareSets() {
    try { return JSON.parse(localStorage.getItem(LS_COMPARE_SETS)) || []; }
    catch { return []; }
  }

  function _saveCompareSetsToStorage(sets) {
    try { localStorage.setItem(LS_COMPARE_SETS, JSON.stringify(sets)); } catch {}
  }

  // ---- Modal helpers ----
  let _setNameOnOk = null;

  function openSetNameModal({ title, infoHTML, note, defaultName, okLabel = '保存' }, onOk) {
    _setNameOnOk = onOk;
    setNameModalTitle.textContent = title;
    if (infoHTML) {
      setNameModalInfo.innerHTML = infoHTML;
      showEl(setNameModalInfo);
    } else {
      setNameModalInfo.innerHTML = '';
      hideEl(setNameModalInfo);
    }
    if (note) {
      setNameModalNote.textContent = note;
      showEl(setNameModalNote);
    } else {
      setNameModalNote.textContent = '';
      hideEl(setNameModalNote);
    }
    setNameInput.value = defaultName || '';
    setNameOkBtn.textContent = okLabel;
    showEl(setNameModal);
    // defer focus so modal is visible first (avoids INP on keydown)
    setTimeout(() => { setNameInput.select(); setNameInput.focus(); }, 0);
  }

  function _closeSetNameModal(confirmed) {
    hideEl(setNameModal);
    const name = confirmed ? setNameInput.value.trim() : null;
    const cb = _setNameOnOk;
    _setNameOnOk = null;
    if (confirmed && cb) cb(name);
  }

  if (setNameOkBtn) setNameOkBtn.addEventListener('click', () => _closeSetNameModal(true));
  if (setNameCancelBtn) setNameCancelBtn.addEventListener('click', () => _closeSetNameModal(false));
  if (setNameCloseBtn) setNameCloseBtn.addEventListener('click', () => _closeSetNameModal(false));
  if (setNameModal) setNameModal.addEventListener('click', (e) => { if (e.target === setNameModal) _closeSetNameModal(false); });
  if (setNameInput) setNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter')  { e.preventDefault(); _closeSetNameModal(true); }
    if (e.key === 'Escape') { e.preventDefault(); _closeSetNameModal(false); }
  });

  // ---- App Mode switch UI (v2.21) ----
  // The single click handler that can move the app INTO Editor —
  // requestEditorAccess() is the only function it calls, never
  // appMode = 'editor' or enterEditorMode() directly.
  if (appModeToggleBtn) {
    appModeToggleBtn.addEventListener('click', async () => {
      if (getAppMode() === 'editor') {
        // Editor -> Viewer never touches project data (Viewer keeps
        // browsing the same in-memory state) — nothing is actually
        // discarded by switching, so the dirty flag must NOT be cleared
        // here. It stays dirty (indicator + beforeunload keep warning)
        // until an actual save or an actual data-replacing operation
        // resolves it. See confirmUnsavedChanges()'s 'switch-to-viewer'
        // context.
        const result = await confirmUnsavedChanges('switch-to-viewer');
        if (result === 'cancel') return;
        enterViewerMode();
      } else {
        // Viewer -> Editor never needs an unsaved-changes confirmation:
        // Viewer can never be dirty (every mutation path is guarded), so
        // this is always a no-op fast path via confirmUnsavedChanges().
        requestEditorAccess();
      }
    });
  }
  // ---- Viewer Preview (Phase 1) ----
  // Deliberately separate buttons/handlers from app-mode-toggle-btn above:
  // Preview must never be reachable through the normal Editor<->Viewer
  // toggle's confirmUnsavedChanges('switch-to-viewer') path, and the
  // normal toggle button is hidden (see renderModeUi()) for the entire
  // duration of Preview so it cannot be clicked into firing that path by
  // mistake.
  if (viewerPreviewBtn)     viewerPreviewBtn.addEventListener('click', startViewerPreview);
  if (viewerPreviewExitBtn) viewerPreviewExitBtn.addEventListener('click', exitViewerPreview);
  renderModeUi(); // apply the initial 'viewer' state to the DOM immediately

  // ---- Quick help modal (v2.9.4) ----
  function openQuickHelp() { showEl(quickHelpModal); }
  function closeQuickHelp() { hideEl(quickHelpModal); }
  quickHelpBtn.addEventListener('click', openQuickHelp);
  quickHelpCloseBtn.addEventListener('click', closeQuickHelp);
  quickHelpOkBtn.addEventListener('click', closeQuickHelp);
  quickHelpModal.addEventListener('click', (e) => { if (e.target === quickHelpModal) closeQuickHelp(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && quickHelpModal.style.display !== 'none') closeQuickHelp();
  });

  // ============================================================
  // Compare set state — U9: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U9: 比較セット)
  // ============================================================
  // Compare sets live entirely in localStorage (LS_COMPARE_SETS) — there is
  // no persistent in-memory array between calls, every read goes through
  // _loadCompareSets(). This is the single point that writes a full
  // snapshot of the sets array back to localStorage and re-renders the
  // sidebar list, used both for a live save/delete/rename and for undo/redo
  // replaying a past change; it never calls historyManager.push() itself.
  // Because it always writes localStorage then synchronously re-renders
  // from it, localStorage and the UI list can never disagree at any point
  // this function returns — including immediately after undo()/redo().
  // Always marks the project dirty, matching the U1-U3 rule that undo/redo
  // replay dirties the project the same as the original live edit.
  //
  // Required fix (Review Agent #4889199582 on PR #48): the set array is
  // not the only state a save/delete can change — saving sets
  // compareState.activeSetId to the new set's id, and deleting the active
  // set clears it to null. That in-memory reference must travel with the
  // set-array snapshot through undo/redo, or undo can leave activeSetId
  // pointing at a set that no longer exists (post-save undo) or fail to
  // restore which set was active (post-delete undo). `activeSetId` is
  // therefore now a required second argument, snapshotted at the same
  // commit point as `sets` and applied atomically with it.
  function applyCompareSetsState(sets, activeSetId) {
    _saveCompareSetsToStorage(sets);
    compareState.activeSetId = activeSetId;
    markProjectDirty('比較セット変更');
    renderCompareSets();
  }

  // ---- Save / Restore / Delete / Rename ----
  function saveCurrentCompareSet() {
    if (!assertEditorMode('比較セット保存')) return;
    if (compareState.mode === 'single') { showToast('比較モード中のみ保存できます'); return; }
    const sa = scenes[compareState.sceneAIndex];
    const sb = scenes[compareState.sceneBIndex];
    if (!sa || !sb) return;

    const modeLabel    = compareState.mode === 'slider' ? 'スライダー比較' : '分割比較';
    const layoutLabel  = compareState.layout === 'stack'  ? '上下' : '左右';
    const syncLabel    = compareState.syncViews ? '視点同期 ON' : '視点同期 OFF';
    const infoHTML =
      `<div class="modal-scene-row"><span class="tb-badge tb-badge-a">A</span>` +
      `<span class="modal-scene-text">${_esc(sa.name)}</span></div>` +
      `<div class="modal-scene-row"><span class="tb-badge tb-badge-b">B</span>` +
      `<span class="modal-scene-text">${_esc(sb.name)}</span></div>` +
      `<div class="modal-mode-row"><span>${modeLabel}</span>` +
      (compareState.mode === 'split' ? `<span>・${layoutLabel}</span>` : '') +
      `<span>・${syncLabel}</span></div>`;
    const note = 'ℹ️ 比較セットはこのブラウザ内にのみ保存されます。画像データは保存されません。別のPCやブラウザには共有されません。';

    openSetNameModal(
      { title: '比較セットを保存', infoHTML, note, defaultName: `${sa.name} vs ${sb.name}` },
      (name) => {
        if (name === null) return;
        const setName = name || `${sa.name} vs ${sb.name}`;
        const before = _loadCompareSets();
        const beforeActiveSetId = compareState.activeSetId;
        const existingIdx = before.findIndex(s => s.name === setName);
        const newSet = {
          id:             existingIdx >= 0 ? before[existingIdx].id : genId(),
          name:           setName,
          mode:           compareState.mode,
          sceneAId:       sa.id,
          sceneAName:     sa.name,
          sceneBId:       sb.id,
          sceneBName:     sb.name,
          layout:         compareState.layout,
          sliderPosition: compareState.sliderPosition,
          syncViews:      compareState.syncViews,
          createdAt:      existingIdx >= 0 ? before[existingIdx].createdAt : new Date().toISOString(),
        };
        const after = existingIdx >= 0
          ? before.map((s, i) => (i === existingIdx ? newSet : s))
          : [...before, newSet];
        const afterActiveSetId = newSet.id;
        applyCompareSetsState(after, afterActiveSetId);
        showToast(`比較セット「${setName}」を保存しました — サイドバーから再表示できます`);
        historyManager.push({
          label: 'Save compare set',
          undo: () => applyCompareSetsState(before, beforeActiveSetId),
          redo: () => applyCompareSetsState(after, afterActiveSetId),
        });
      }
    );
  }

  function restoreCompareSet(set) {
    const idxA = scenes.findIndex(s => s.id === set.sceneAId);
    const idxB = scenes.findIndex(s => s.id === set.sceneBId);
    if (idxA < 0 || idxB < 0) {
      showToast('シーンが見つかりません（削除済みかもしれません）', 4000);
      return;
    }
    compareState.activeSetId = set.id;
    if (set.mode === 'slider') {
      enterSliderMode({ idxA, idxB, sliderPos: set.sliderPosition ?? 50, syncViews: set.syncViews ?? true });
    } else {
      enterSplitMode({ idxA, idxB, layout: set.layout || 'side', syncViews: set.syncViews ?? true });
    }
    // Update card highlight without full rebuild
    setTimeout(() => renderCompareSets(), 0);
  }

  function deleteCompareSet(setId) {
    if (!assertEditorMode('比較セット削除')) return;
    const before = _loadCompareSets();
    if (!before.some(s => s.id === setId)) return; // no-op: nothing to delete, no mutation/dirty/history
    const beforeActiveSetId = compareState.activeSetId;
    const after = before.filter(s => s.id !== setId);
    const afterActiveSetId = beforeActiveSetId === setId ? null : beforeActiveSetId;
    applyCompareSetsState(after, afterActiveSetId);
    showToast('比較セットを削除しました');
    historyManager.push({
      label: 'Delete compare set',
      undo: () => applyCompareSetsState(before, beforeActiveSetId),
      redo: () => applyCompareSetsState(after, afterActiveSetId),
    });
  }

  function renameCompareSet(setId) {
    if (!assertEditorMode('比較セット名変更')) return;
    const before = _loadCompareSets();
    const set = before.find(s => s.id === setId);
    if (!set) return;
    openSetNameModal(
      { title: 'セット名を変更', defaultName: set.name, okLabel: '変更' },
      (name) => {
        if (!name || name === set.name) return; // no real change — no mutation, no dirty, no history
        // Rename never changes which set is active — the same activeSetId
        // is replayed on both undo and redo (see applyCompareSetsState()'s
        // required-fix comment above for why this is a parameter at all).
        const activeSetId = compareState.activeSetId;
        const after = before.map(s => (s.id === setId ? { ...s, name } : s));
        applyCompareSetsState(after, activeSetId);
        historyManager.push({
          label: 'Rename compare set',
          undo: () => applyCompareSetsState(before, activeSetId),
          redo: () => applyCompareSetsState(after, activeSetId),
        });
      }
    );
  }

  function _esc(str) {
    return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function _formatDate(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return `${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getDate()).padStart(2,'0')} ` +
             `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
    } catch { return ''; }
  }

  // ============================================================
  // Render compare sets sidebar section
  // ============================================================
  function renderCompareSets() {
    const sets = _loadCompareSets();
    compareSetsList.innerHTML = '';

    if (!sets.length) {
      hideEl(compareSetsList);
      showEl(compareSetsEmpty);
      return;
    }
    hideEl(compareSetsEmpty);
    showEl(compareSetsList);

    const frag = document.createDocumentFragment();
    sets.forEach(set => {
      const li = document.createElement('li');
      li.className = 'compare-set-item' + (set.id === compareState.activeSetId ? ' active' : '');

      // ---- header row ----
      const hd = document.createElement('div');
      hd.className = 'cset-header';

      const iconEl = document.createElement('span');
      iconEl.className = 'cset-mode-icon';
      iconEl.textContent = set.mode === 'slider' ? '◫' : '⊞';

      const nameEl = document.createElement('span');
      nameEl.className = 'cset-name';
      nameEl.textContent = set.name;
      nameEl.title = set.name;

      const actionsEl = document.createElement('div');
      actionsEl.className = 'cset-actions';

      const openBtn = document.createElement('button');
      openBtn.className = 'cset-btn cset-btn-open';
      openBtn.title = 'この比較セットを開く';
      openBtn.textContent = '開く';
      openBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (scenes.length < 2) { showToast('2枚以上のシーンが必要です'); return; }
        restoreCompareSet(set);
      });

      const renameBtn = document.createElement('button');
      renameBtn.className = 'cset-btn editor-only';
      renameBtn.title = '名前を変更';
      renameBtn.textContent = '✏';
      renameBtn.addEventListener('click', (e) => { e.stopPropagation(); renameCompareSet(set.id); });

      const delBtn = document.createElement('button');
      delBtn.className = 'cset-btn cset-btn-del editor-only';
      delBtn.title = 'このセットを削除';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteCompareSet(set.id); });

      actionsEl.appendChild(openBtn);
      actionsEl.appendChild(renameBtn);
      actionsEl.appendChild(delBtn);
      hd.appendChild(iconEl);
      hd.appendChild(nameEl);
      hd.appendChild(actionsEl);

      // ---- scenes row ----
      const scenesRow = document.createElement('div');
      scenesRow.className = 'cset-scenes';

      const labelA = document.createElement('span');
      labelA.className = 'cset-scene-label';
      const badgeA = document.createElement('span');
      badgeA.className = 'tb-badge tb-badge-a';
      badgeA.textContent = 'A';
      const nameA = document.createElement('span');
      nameA.className = 'cset-scene-name';
      // Try to resolve live scene name if still in memory
      const liveA = scenes.find(s => s.id === set.sceneAId);
      nameA.textContent = liveA ? liveA.name : (set.sceneAName || set.sceneAId);
      nameA.title = nameA.textContent;
      labelA.appendChild(badgeA);
      labelA.appendChild(nameA);

      const arrow = document.createElement('span');
      arrow.className = 'cset-arrow';
      arrow.textContent = '→';

      const labelB = document.createElement('span');
      labelB.className = 'cset-scene-label';
      const badgeB = document.createElement('span');
      badgeB.className = 'tb-badge tb-badge-b';
      badgeB.textContent = 'B';
      const nameB = document.createElement('span');
      nameB.className = 'cset-scene-name';
      const liveB = scenes.find(s => s.id === set.sceneBId);
      nameB.textContent = liveB ? liveB.name : (set.sceneBName || set.sceneBId);
      nameB.title = nameB.textContent;
      labelB.appendChild(badgeB);
      labelB.appendChild(nameB);

      scenesRow.appendChild(labelA);
      scenesRow.appendChild(arrow);
      scenesRow.appendChild(labelB);

      // ---- meta row ----
      const metaRow = document.createElement('div');
      metaRow.className = 'cset-meta';

      const modeTag = document.createElement('span');
      modeTag.className = 'cset-tag';
      modeTag.textContent = set.mode === 'slider' ? 'スライダー' : '分割';
      metaRow.appendChild(modeTag);

      if (set.mode === 'split') {
        const layoutTag = document.createElement('span');
        layoutTag.className = 'cset-tag';
        layoutTag.textContent = set.layout === 'stack' ? '上下' : '左右';
        metaRow.appendChild(layoutTag);
      }

      const syncTag = document.createElement('span');
      syncTag.className = 'cset-tag';
      syncTag.textContent = set.syncViews ? '同期ON' : '同期OFF';
      metaRow.appendChild(syncTag);

      const dateEl = document.createElement('span');
      dateEl.className = 'cset-date';
      dateEl.textContent = _formatDate(set.createdAt);
      metaRow.appendChild(dateEl);

      li.appendChild(hd);
      li.appendChild(scenesRow);
      li.appendChild(metaRow);

      // Click card body to open (but not when clicking buttons)
      li.addEventListener('click', (e) => {
        if (e.target.closest('.cset-actions')) return;
        if (scenes.length < 2) { showToast('2枚以上のシーンが必要です'); return; }
        restoreCompareSet(set);
      });

      frag.appendChild(li);
    });
    compareSetsList.appendChild(frag);
  }

  // ============================================================
  // Slider
  // ============================================================
  function updateSlider(pos) {
    compareState.sliderPosition = Math.max(2, Math.min(98, pos));
    paneBEl.style.clipPath   = `inset(0 0 0 ${compareState.sliderPosition}%)`;
    sliderDivider.style.left = `${compareState.sliderPosition}%`;
  }

  // ============================================================
  // A/B swap
  // ============================================================
  function swapAB() {
    [compareState.sceneAIndex, compareState.sceneBIndex] = [compareState.sceneBIndex, compareState.sceneAIndex];
    updateCompareSelects();
    loadCompareSphere('a', compareState.sceneAIndex);
    loadCompareSphere('b', compareState.sceneBIndex);
  }

  // ============================================================
  // Flip
  // ============================================================
  // Single point that actually applies a scene's flip state and refreshes
  // every surface that currently shows it. flipH lives on the scene
  // itself (scenes[i].flipH) — it is not per-compare-slot state — so a
  // scene picked for BOTH compare slots at once is handled correctly by
  // just checking each slot independently below, no special-casing
  // needed. All three "current" references (single-view currentIdx,
  // compare slot A, compare slot B) are checked unconditionally,
  // regardless of which view type is on screen right now:
  //  - this keeps the single view's flip button + live sphere in sync
  //    even while compare mode is what's actually visible, so switching
  //    back to single view later (exitCompareMode() doesn't rebuild
  //    the single sphere or re-sync flipBtn on its own) shows the
  //    correct state without any extra work there;
  //  - conversely, flipping in single view keeps the A/B compare
  //    surfaces in sync for whenever compare mode is re-entered.
  // Touching a hidden view's button/sphere here is harmless (applyFlip
  // no-ops on a null/disposed mesh, and updateCompareSelects()/
  // loadCompareSphere() already reset stale classes on next compare
  // entry regardless).
  // Used both for a live user toggle and for undo/redo replaying a past
  // toggle. Always marks the project dirty, including when called from
  // undo/redo, matching applySceneName()'s same rule. Never calls
  // historyManager.push() itself — only toggleFlipSingle()/
  // toggleFlipCompare() do, at the single point a user actually toggles
  // the flip — so undo()/redo() (which call this function) can never
  // record a new history entry while replaying one.
  function applySceneFlip(sceneId, flipH) {
    const s = scenes.find(sc => sc.id === sceneId);
    if (!s) return;
    // docs 6.4: re-encode outgoing sceneLink headings so the physical
    // direction survives the flip. Guarded on an actual change so
    // re-applying the same value can never double-encode; involutive, so
    // this same call on undo restores the original headings inside the
    // flip's own history entry.
    if (s.flipH !== flipH) _migrateSceneLinkHeadingsForFlip(sceneId);
    s.flipH = flipH;
    if (currentIdx >= 0 && scenes[currentIdx] && scenes[currentIdx].id === sceneId) {
      if (flipBtn) flipBtn.classList.toggle('active', flipH);
      applyFlip(sphere, flipH);
    }
    if (compareState.sceneAIndex >= 0 && scenes[compareState.sceneAIndex] && scenes[compareState.sceneAIndex].id === sceneId) {
      if (flipABtn) flipABtn.classList.toggle('active', flipH);
      applyFlip(sphereA, flipH);
    }
    if (compareState.sceneBIndex >= 0 && scenes[compareState.sceneBIndex] && scenes[compareState.sceneBIndex].id === sceneId) {
      if (flipBBtn) flipBBtn.classList.toggle('active', flipH);
      applyFlip(sphereB, flipH);
    }
    markProjectDirty('左右反転');
  }

  function toggleFlipSingle() {
    if (currentIdx < 0) return;
    if (!assertEditorMode('左右反転')) return;
    const s = scenes[currentIdx];
    const sceneId = s.id;
    const oldFlip = s.flipH;
    const newFlip = !oldFlip;
    applySceneFlip(sceneId, newFlip);
    historyManager.push({
      label: 'Flip scene',
      undo: () => applySceneFlip(sceneId, oldFlip),
      redo: () => applySceneFlip(sceneId, newFlip),
    });
  }

  function toggleFlipCompare(side) {
    const idx = side === 'a' ? compareState.sceneAIndex : compareState.sceneBIndex;
    if (idx < 0 || idx >= scenes.length) return;
    if (!assertEditorMode('左右反転')) return;
    const s = scenes[idx];
    const sceneId = s.id;
    const oldFlip = s.flipH;
    const newFlip = !oldFlip;
    applySceneFlip(sceneId, newFlip);
    historyManager.push({
      label: 'Flip scene (compare)',
      undo: () => applySceneFlip(sceneId, oldFlip),
      redo: () => applySceneFlip(sceneId, newFlip),
    });
  }

  // ============================================================
  // Autorotate
  // ============================================================
  function toggleAutoRotate(forced) {
    autoRotate = forced !== undefined ? forced : !autoRotate;
    autorotateBtn.classList.toggle('active', autoRotate);
    compareAutorotBtn.classList.toggle('active', autoRotate);
    if (autoRotate) showToast('自動回転 ON');
  }

  // ============================================================
  // UI Overlays
  // ============================================================
  function showLoadingOverlay(visible, msg) {
    loadingOverlay.style.display = visible ? '' : 'none';
    if (msg) loadingMessage.textContent = msg;
  }

  function showError(msg) {
    errorMessage.textContent = msg;
    errorOverlay.style.display = '';
  }

  function hideErrorOverlay() { hideEl(errorOverlay); }

  function showGlobalError(msg) {
    if (!msg) return;
    globalError.textContent = msg;
    globalError.style.display = '';
    setTimeout(() => hideEl(globalError), 6000);
  }

  function showToast(msg, dur = 3000) {
    hideToast();
    toast.textContent = msg;
    toast.classList.add('show');
    toastTimer = setTimeout(hideToast, dur);
  }

  function hideToast() {
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    toast.classList.remove('show');
  }

  // ============================================================
  // 3D models (glb): shown in the walkthrough page, in a new tab
  // ============================================================
  // A dropped or picked .glb is not a panorama: it is handed to
  // walkthrough-gltf.html, opened in a new tab, so it shows there without
  // being picked again. Nothing is added to the project (that is the Editor's
  // 3D model section), so this works the same in Viewer and Editor, with or
  // without a project open.
  //
  // window.open() needs a click of the user's own: a drop or a file picker
  // closing does not count (the browser would block the tab). So the files
  // wait in a small dialog until「3Dビューアで開く」is pressed.
  //
  // Handover (see walkthrough-gltf/handoff.js): the new tab posts READY to
  // this tab; only that tab (event.source) on this site (event.origin) is
  // answered, once, with the File objects themselves (no copy, no URL).
  const GLB_HANDOFF = Object.freeze({ ready: 'av360:glb-ready', files: 'av360:glb-files' });
  const GLB_HANDOFF_WAIT_MS = 5 * 60 * 1000; // a first load on Quest 3 can be slow
  function _isGlbFile(f) { return !!f && /\.glb$/i.test(f.name || ''); }
  function _fmtMB(bytes) { return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`; }

  function openGlbInWalkthrough(files, { mode = 'auto', name = '' } = {}) {
    const glbs = Array.from(files || []).filter(_isGlbFile);
    if (!glbs.length) return null;
    if (!/^https?:$/.test(location.protocol)) {
      showGlobalError('3Dビューアは、サーバーから開いたArchView360でだけ使えます。');
      return null;
    }
    let tab = null;
    try { tab = window.open(new URL('walkthrough-gltf.html?from=project', location.href).href, '_blank'); } catch { tab = null; }
    if (!tab) {
      showGlobalError('3Dビューアのタブを開けませんでした。ブラウザがポップアップを止めていないか確かめてください。');
      return null;
    }
    const origin = location.origin;
    let timer = null;
    const onMessage = (e) => {
      if (e.source !== tab || e.origin !== origin || !e.data || e.data.type !== GLB_HANDOFF.ready) return;
      window.removeEventListener('message', onMessage); clearTimeout(timer);
      try {
        tab.postMessage({ type: GLB_HANDOFF.files, files: glbs, mode, name }, origin);
      } catch (err) {
        showGlobalError(`3Dビューアにファイルを渡せませんでした: ${err.message}`);
      }
    };
    window.addEventListener('message', onMessage);
    timer = setTimeout(() => window.removeEventListener('message', onMessage), GLB_HANDOFF_WAIT_MS);
    return tab;
  }

  // The dialog that holds dropped/picked glbs until the user's click.
  let _glbPending = [];
  let _glbPendingMeta = {};   // { name, mode } of a set that came from a ZIP
  let _glbPendingSets = null; // several sets from one ZIP: [{ name, mode, files }]
  let _glbDialog = null;
  function _glbDialogEl() {
    if (_glbDialog) return _glbDialog;
    const el = document.createElement('div');
    el.id = 'glb-open-modal'; el.className = 'modal-overlay'; el.style.display = 'none';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'glb-open-title');
    el.innerHTML =
      '<div class="modal-box" style="max-width:560px">' +
        '<div class="modal-hd"><span class="modal-title" id="glb-open-title">3Dモデル（GLB）を開く</span>' +
        '<button type="button" class="modal-close-btn" data-glb="cancel" aria-label="閉じる">✕</button></div>' +
        '<div class="modal-body">' +
          '<ul class="import-files-list" id="glb-open-list"></ul>' +
          '<p class="import-note" id="glb-open-note"></p>' +
        '</div>' +
        '<div class="modal-ft" style="flex-wrap:wrap">' +
          '<button type="button" class="btn btn-secondary" data-glb="cancel">キャンセル</button>' +
          '<button type="button" class="btn btn-secondary" data-glb="more">ほかの階も選ぶ</button>' +
          '<button type="button" class="btn btn-secondary" data-glb="add" id="glb-add-btn">プロジェクトに入れる</button>' +
          '<button type="button" class="btn btn-primary" data-glb="open" id="glb-open-btn">3Dビューアで開く</button>' +
        '</div>' +
      '</div>' +
      '<input type="file" id="glb-open-input" accept=".glb,model/gltf-binary" multiple class="visually-hidden">';
    document.body.appendChild(el);
    const input = el.querySelector('#glb-open-input');
    el.addEventListener('click', (e) => {
      const act = e.target.closest('[data-glb]')?.dataset.glb || (e.target === el ? 'cancel' : null);
      if (act === 'cancel') _closeGlbDialog();
      else if (act === 'more') input.click();
      else if (act === 'open') {
        const files = _glbPending;
        if (openGlbInWalkthrough(files, _glbPendingMeta)) _closeGlbDialog();
      } else if (act === 'walk-set') {
        const set = _glbPendingSets && _glbPendingSets[Number(e.target.closest('[data-set]')?.dataset.set)];
        if (set) openGlbInWalkthrough(set.files, { mode: set.mode, name: set.name }); // the dialog stays: another set may follow
      } else if (act === 'add') {
        const sets = _glbPendingSets || [{ files: _glbPending, ..._glbPendingMeta }];
        let added = 0;
        for (const set of sets) if (addModelSet(set.files, { name: set.name, mode: set.mode })) added++;
        if (added) _closeGlbDialog();
      }
    });
    el.addEventListener('keydown', (e) => {
      e.stopPropagation(); // keep the viewer's shortcuts out of the dialog
      if (e.key === 'Escape') _closeGlbDialog();
    });
    input.addEventListener('change', () => {
      const picked = Array.from(input.files || []);
      input.value = '';
      if (picked.length) _showGlbDialog(picked);
    });
    _glbDialog = el;
    return el;
  }
  function _closeGlbDialog() {
    _glbPending = []; _glbPendingMeta = {}; _glbPendingSets = null;
    if (_glbDialog) hideEl(_glbDialog);
  }
  // The add button follows the project: a ZIP dropped beside glbs may bring the scenes in later.
  function _refreshGlbDialog() {
    if (!_glbDialog || _glbDialog.style.display === 'none') return;
    const canAdd = canMutateProject() && scenes.length > 0;
    _glbDialog.querySelector('#glb-add-btn').style.display = canAdd ? '' : 'none';
    _glbDialog.querySelector('#glb-open-note').textContent = _glbNote(canAdd);
  }
  function _glbNote(canAdd) {
    const several = !!_glbPendingSets;
    return (several ? '組ごとの「🚶 歩いて見る」を押すと、' : '') + '3Dビューアを別のタブで開いて表示します。' +
      (canAdd ? `「プロジェクトに入れる」を押すと、${several ? 'これらの組' : 'この組'}を「3Dモデル」の欄に足します（ZIPにも入ります）。` : 'プロジェクトには入りません。') +
      'ファイルはこの端末の中だけで扱い、どこにも送りません。';
  }
  // Several sets of one ZIP: one row and one 「歩いて見る」 each.
  function _showGlbSetsDialog(sets, title) {
    const el = _glbDialogEl();
    _glbPending = []; _glbPendingMeta = {}; _glbPendingSets = sets;
    el.querySelector('#glb-open-title').textContent = title ? `3Dモデルを開く：${title}` : '3Dモデルを開く';
    el.querySelector('#glb-open-list').replaceChildren(...sets.map((set, i) => {
      const li = document.createElement('li');
      li.className = 'import-file-item glb-set-item'; li.dataset.set = String(i);
      const cat = document.createElement('span'); cat.className = 'import-file-cat'; cat.textContent = '🧊';
      const label = document.createElement('span'); label.className = 'glb-set-label';
      label.textContent = `${set.name}（${set.files.length} ファイル・${_fmtMB(set.files.reduce((n, f) => n + f.size, 0))}）`;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-primary btn-sm'; b.dataset.glb = 'walk-set'; b.textContent = '🚶 歩いて見る';
      li.append(cat, label, b);
      return li;
    }));
    el.querySelector('[data-glb="more"]').style.display = 'none';
    el.querySelector('#glb-open-btn').style.display = 'none';
    el.querySelector('.modal-ft [data-glb="cancel"]').textContent = '閉じる';
    const canAdd = canMutateProject() && scenes.length > 0;
    el.querySelector('#glb-add-btn').style.display = canAdd ? '' : 'none';
    el.querySelector('#glb-open-note').textContent = _glbNote(canAdd);
    showEl(el);
    el.querySelector('[data-glb="walk-set"]').focus();
  }
  function _showGlbDialog(files, meta = null) {
    const el = _glbDialogEl();
    if (meta || _glbPendingSets) { _glbPending = []; _glbPendingSets = null; }
    if (meta) _glbPendingMeta = { name: meta.name, mode: meta.mode };
    el.querySelector('#glb-open-title').textContent = _glbPendingMeta.name ? `3Dモデルを開く：${_glbPendingMeta.name}` : '3Dモデル（GLB）を開く';
    el.querySelector('[data-glb="more"]').style.display = '';
    el.querySelector('#glb-open-btn').style.display = '';
    el.querySelector('.modal-ft [data-glb="cancel"]').textContent = 'キャンセル';
    const seen = new Set(_glbPending.map(f => `${f.name}\n${f.size}`));
    for (const f of files.filter(_isGlbFile)) {
      const k = `${f.name}\n${f.size}`;
      if (!seen.has(k)) { seen.add(k); _glbPending.push(f); }
    }
    if (!_glbPending.length) return;
    const list = el.querySelector('#glb-open-list');
    list.replaceChildren(..._glbPending.map(f => {
      const li = document.createElement('li');
      li.className = 'import-file-item';
      const cat = document.createElement('span'); cat.className = 'import-file-cat'; cat.textContent = '🧊';
      li.append(cat, `${f.name}（${_fmtMB(f.size)}）`);
      return li;
    }));
    // Editor with a project open may also keep them in the project (3D model section, and the ZIP).
    const canAdd = canMutateProject() && scenes.length > 0;
    el.querySelector('#glb-add-btn').style.display = canAdd ? '' : 'none';
    el.querySelector('#glb-open-note').textContent = _glbNote(canAdd);
    showEl(el);
    el.querySelector('#glb-open-btn').focus();
  }
  // Takes the glbs out of a drop or a pick. Returns what is left for the
  // usual panorama / JSON paths.
  function _takeGlbFiles(files) {
    const all = Array.from(files || []);
    const glbs = all.filter(_isGlbFile);
    if (glbs.length) _showGlbDialog(glbs);
    return glbs.length ? all.filter(f => !_isGlbFile(f)) : all;
  }

  // ============================================================
  // 3D models (glb) in the project
  // ============================================================
  // projectState.models: [{ id, name, mode, files: [{ fileName, size, file }] }]
  //   One entry is one "set" (組): the floors of one building, or one model.
  //   mode is the 3D viewer's 開き方 (auto / shape / baked). file is the File;
  //   it is null for a file named in project.json that was not given back
  //   (a JSON import without that glb). Floors, scenes and the tag tree are
  //   not stored: the 3D viewer takes them from the glb names and contents.
  // Editor adds, renames, changes the way to open and deletes; Viewer and
  // viewer.html only walk (「歩いて見る」), which changes nothing.
  // In a ZIP: models/<id>/<fileName>, stored (not compressed).
  // renderModeUi() runs early in init(); this `var` (hoisted, no TDZ) keeps
  // renderModelList() quiet until the constants below exist.
  var _modelsReady = false; // eslint-disable-line no-var
  const MODEL_MODES = ['auto', 'shape', 'baked'];
  const MODEL_MODE_LABEL = { auto: '開き方：自動', shape: '開き方：形状確認', baked: '開き方：焼き込みを歩く' };
  const MODEL_MAX_FILE_BYTES = 300 * 1024 * 1024;
  const ZIP_WARN_BYTES = 1024 * 1024 * 1024;
  const ZIP_MAX_BYTES  = 2 * 1024 * 1024 * 1024;
  const MODEL_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
  const modelSection  = $('model-section');
  const modelListEl   = $('model-list-el');
  const modelEmptyMsg = $('model-empty-msg');
  const modelAddBtn   = $('model-add-btn');
  const walkBtn       = $('walk-btn');

  // A name for a new set: the file name without its floor (office_1F.glb -> office).
  function _modelNameFor(files) {
    const stem = (n) => n.replace(/\.glb$/i, '').replace(/(^|[_\-\s.])(B?\d{1,2}F|RF|PH)(?=$|[_\-\s.])/gi, '$1').replace(/[_\-\s.]+$/,'').replace(/^[_\-\s.]+/, '');
    const names = files.map(f => stem(f.name || f.fileName || ''));
    const first = names[0] || '';
    if (first && names.every(n => n === first)) return first.slice(0, 100);
    return `3Dモデル ${projectState.models.length + 1}`;
  }
  // The glbs that can go into the project (300 MB each at most). Says what was left out.
  function _modelFilesFromPicked(files) {
    const all = Array.from(files || []);
    // The same rules as project.json gives back (_modelsFromData), so that what is saved can be read again.
    const glbs = all.filter(f => _isGlbFile(f) && !/[\\/]/.test(f.name) && f.name.length <= 255);
    const ok = glbs.filter(f => f.size <= MODEL_MAX_FILE_BYTES);
    const big = glbs.length - ok.length, other = all.length - glbs.length;
    if (big || other) showGlobalError(`${big + other} 件を入れませんでした（glb 以外、名前が長すぎるもの、または 300 MB を超えるもの）。`);
    const byName = new Map(); // two glbs of one name would overwrite each other in the ZIP: the last one is kept
    for (const f of ok) byName.set(f.name, { fileName: f.name, size: f.size, file: f });
    return [...byName.values()];
  }
  function _modelSize(m) { return m.files.reduce((a, f) => a + (f.size || 0), 0); }
  function _findModel(id) { return projectState.models.find(m => m.id === id); }

  // Undo / redo act on one set, found by its id, so that a set brought in by a
  // JSON/ZIP import (which has no undo entry) is never taken away or brought
  // back by them. Each undo and redo marks the project unsaved, as the other
  // undoable edits do.
  function _modelHistory(label, apply, revert) {
    apply();
    renderModelList();
    historyManager.push({
      label,
      undo: () => { revert(); renderModelList(); markProjectDirty(label); },
      redo: () => { apply(); renderModelList(); markProjectDirty(label); },
    });
  }
  function _removeModel(id) { projectState.models = projectState.models.filter(m => m.id !== id); }
  function _insertModel(m, index) {
    if (_findModel(m.id)) return;
    const list = projectState.models.slice();
    list.splice(Math.min(Math.max(index, 0), list.length), 0, m);
    projectState.models = list;
  }
  function _patchModel(id, patch) {
    const m = _findModel(id);
    if (m) projectState.models = projectState.models.map(x => (x.id === id ? { ...x, ...patch } : x));
  }

  function addModelSet(files, { name, mode = 'auto' } = {}) {
    if (!assertEditorMode('3Dモデル追加')) return null;
    const entries = _modelFilesFromPicked(files);
    if (!entries.length) return null;
    const m = { id: genId(), name: (name || _modelNameFor(entries.map(e => e.file))).slice(0, 100), mode: MODEL_MODES.includes(mode) ? mode : 'auto', files: entries };
    const index = projectState.models.length;
    _modelHistory('Add 3D model', () => _insertModel(m, index), () => _removeModel(m.id));
    markProjectDirty('3Dモデル追加');
    showToast(`3Dモデル「${m.name}」を足しました（${entries.length} ファイル・${_fmtMB(_modelSize(m))}）`);
    return m;
  }
  // Floors picked one by one (Quest 3) join the set. A file of the same name takes the old one's place.
  function addFilesToModel(id, files) {
    if (!assertEditorMode('3Dモデルに足す')) return;
    const m = _findModel(id);
    const entries = _modelFilesFromPicked(files);
    if (!m || !entries.length) return;
    const before = m.files.slice();
    const after = m.files.slice();
    for (const e of entries) {
      const i = after.findIndex(f => f.fileName === e.fileName);
      if (i >= 0) after[i] = e; else after.push(e);
    }
    _modelHistory('Add 3D model files', () => _patchModel(id, { files: after }), () => _patchModel(id, { files: before }));
    markProjectDirty('3Dモデルに足す');
  }
  function deleteModelSet(id) {
    if (!assertEditorMode('3Dモデル削除')) return;
    const m = _findModel(id);
    if (!m) return;
    const index = projectState.models.indexOf(m);
    _modelHistory('Delete 3D model', () => _removeModel(id), () => _insertModel(m, index));
    markProjectDirty('3Dモデル削除');
  }
  function _changeModel(id, patch, label) {
    if (!assertEditorMode(label)) return;
    const m = _findModel(id);
    if (!m) return;
    const old = {}; for (const k of Object.keys(patch)) old[k] = m[k];
    _modelHistory(label === '3Dモデルの名前' ? 'Rename 3D model' : 'Change 3D model mode', () => _patchModel(id, patch), () => _patchModel(id, old));
    markProjectDirty(label);
  }
  // Viewer and Editor alike: nothing in the project changes.
  function walkModel(id) {
    const m = _findModel(id);
    if (!m) return;
    const files = m.files.filter(f => f.file).map(f => f.file);
    const lacking = m.files.length - files.length;
    if (!files.length) { showGlobalError(`「${m.name}」の glb がありません。JSONから開いたときは、同じ名前の glb も選んでください。`); return; }
    if (openGlbInWalkthrough(files, { mode: m.mode, name: m.name }) && lacking) showToast(`${lacking} 件の glb が無いので、残りで開きます`);
  }

  // The hidden picker for 「＋ 追加」 and 「＋ 階」.
  let _modelPickTarget = null; // null: a new set; an id: add to that set
  const modelPickInput = document.createElement('input');
  modelPickInput.type = 'file'; modelPickInput.id = 'model-pick-input'; modelPickInput.multiple = true;
  modelPickInput.accept = '.glb,model/gltf-binary'; modelPickInput.className = 'visually-hidden';
  document.body.appendChild(modelPickInput);
  modelPickInput.addEventListener('change', () => {
    const picked = Array.from(modelPickInput.files || []);
    modelPickInput.value = '';
    if (!picked.length) return;
    if (_modelPickTarget && _findModel(_modelPickTarget)) addFilesToModel(_modelPickTarget, picked);
    else addModelSet(picked);
  });
  function _pickModelFiles(targetId) {
    if (!assertEditorMode('3Dモデル追加')) return;
    _modelPickTarget = targetId || null;
    modelPickInput.click();
  }
  if (modelAddBtn) modelAddBtn.addEventListener('click', () => _pickModelFiles(null));

  function renderModelList() {
    if (!_modelsReady || !modelSection || !modelListEl) return;
    const models = projectState.models;
    const editing = canMutateProject();
    modelSection.style.display = models.length || editing ? '' : 'none';
    if (walkBtn) walkBtn.style.display = models.length ? '' : 'none';
    modelListEl.replaceChildren();
    if (modelEmptyMsg) modelEmptyMsg.style.display = models.length ? 'none' : '';
    modelListEl.style.display = models.length ? '' : 'none';
    for (const m of models) {
      const row = document.createElement('div');
      row.className = 'floorplan-item model-item';
      row.dataset.modelId = m.id;
      const icon = document.createElement('span'); icon.className = 'floorplan-icon'; icon.textContent = '🧊';
      const body = document.createElement('div'); body.className = 'model-body';
      const nameEl = document.createElement('span'); nameEl.className = 'floorplan-name model-name';
      nameEl.textContent = m.name; nameEl.title = m.files.map(f => f.fileName).join('\n');
      const lacking = m.files.filter(f => !f.file).length;
      const meta = document.createElement('span'); meta.className = 'model-meta' + (lacking ? ' model-lacking' : '');
      meta.textContent = `${m.files.length} ファイル・${_fmtMB(_modelSize(m))}` + (lacking ? `・${lacking} 件が無い` : '');
      body.append(nameEl, meta);
      nameEl.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (!canMutateProject()) return;
        nameEl.contentEditable = 'true'; nameEl.classList.add('editing'); nameEl.focus();
        const r = document.createRange(); r.selectNodeContents(nameEl);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      });
      nameEl.addEventListener('blur', () => {
        nameEl.contentEditable = 'false'; nameEl.classList.remove('editing');
        const v = nameEl.textContent.trim().slice(0, 100);
        if (canMutateProject() && v && v !== m.name) _changeModel(m.id, { name: v }, '3Dモデルの名前');
        else nameEl.textContent = m.name;
      });
      nameEl.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); nameEl.blur(); }
        if (e.key === 'Escape') { nameEl.textContent = m.name; nameEl.blur(); }
      });
      const mode = document.createElement('select'); mode.className = 'model-mode editor-only'; mode.setAttribute('aria-label', '開き方');
      for (const v of MODEL_MODES) { const o = document.createElement('option'); o.value = v; o.textContent = MODEL_MODE_LABEL[v]; mode.appendChild(o); }
      mode.value = m.mode;
      mode.addEventListener('change', () => _changeModel(m.id, { mode: mode.value }, '3Dモデルの開き方'));
      mode.addEventListener('keydown', (e) => e.stopPropagation());
      const walk = document.createElement('button'); walk.type = 'button'; walk.className = 'sidebar-btn model-walk-btn';
      walk.textContent = '🚶 歩いて見る'; walk.title = '3Dビューアを別のタブで開いて、この組の glb を見ます';
      walk.addEventListener('click', (e) => { e.stopPropagation(); walkModel(m.id); });
      const more = document.createElement('button'); more.type = 'button'; more.className = 'sidebar-btn model-more-btn editor-only';
      more.textContent = '＋ 階'; more.title = 'この組に glb を足します（1F・2F… を1つずつ選んでも同じ組に入ります）';
      more.addEventListener('click', (e) => { e.stopPropagation(); _pickModelFiles(m.id); });
      const del = document.createElement('button'); del.type = 'button'; del.className = 'floorplan-del-btn model-del-btn editor-only';
      del.textContent = '×'; del.title = 'この3Dモデルの組を削除';
      del.addEventListener('click', (e) => { e.stopPropagation(); deleteModelSet(m.id); });
      const actions = document.createElement('div'); actions.className = 'model-actions';
      actions.append(mode, walk, more);
      row.append(icon, body, del, actions);
      modelListEl.appendChild(row);
    }
  }

  // 「歩いて見る」 on the toolbar: one set opens at once, several give a short list.
  let _walkMenu = null;
  function _closeWalkMenu() { if (_walkMenu) { _walkMenu.remove(); _walkMenu = null; } }
  if (walkBtn) walkBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const models = projectState.models;
    if (models.length === 1) { walkModel(models[0].id); return; }
    if (_walkMenu) { _closeWalkMenu(); return; }
    _walkMenu = document.createElement('div');
    _walkMenu.id = 'walk-menu'; _walkMenu.className = 'walk-menu'; _walkMenu.setAttribute('role', 'menu');
    for (const m of models) {
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.textContent = m.name;
      b.addEventListener('click', (ev) => { ev.stopPropagation(); _closeWalkMenu(); walkModel(m.id); });
      _walkMenu.appendChild(b);
    }
    const r = walkBtn.getBoundingClientRect();
    _walkMenu.style.left = `${Math.max(8, r.left)}px`; _walkMenu.style.top = `${r.bottom + 4}px`;
    document.body.appendChild(_walkMenu);
  });
  document.addEventListener('click', _closeWalkMenu);

  // project.json `models`, checked: an id, a name, a way to open, and plain glb names.
  function _modelsFromData(data) {
    if (!Array.isArray(data && data.models)) return [];
    const out = [];
    for (const md of data.models.slice(0, 100)) {
      if (!md || typeof md !== 'object' || !Array.isArray(md.files)) continue;
      const files = md.files
        .filter(f => f && typeof f.fileName === 'string' && /\.glb$/i.test(f.fileName) && !/[\\/]/.test(f.fileName) && f.fileName.length <= 255)
        .slice(0, 64)
        .map(f => ({ fileName: f.fileName, size: Number.isFinite(f.size) && f.size >= 0 ? f.size : 0, file: null }));
      if (!files.length) continue;
      let id = typeof md.id === 'string' && MODEL_ID_RE.test(md.id) ? md.id : genId();
      while (out.some(m => m.id === id)) id = genId(); // two sets of one id: the second gets a new one
      out.push({
        id,
        name: (typeof md.name === 'string' && md.name.trim() ? md.name.trim() : `3Dモデル ${out.length + 1}`).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 100),
        mode: MODEL_MODES.includes(md.mode) ? md.mode : 'auto',
        files,
      });
    }
    return out;
  }
  _modelsReady = true;
  renderModelList();

  // ============================================================
  // Drop zone — supports panorama images, JSON, or JSON + images together
  // ============================================================
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault(); dropZone.classList.add('drag-over');
  });
  dropZone.addEventListener('dragleave', (e) => {
    if (!dropZone.contains(e.relatedTarget)) dropZone.classList.remove('drag-over');
  });
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault(); dropZone.classList.remove('drag-over');
    _handleDropZoneFiles(Array.from(e.dataTransfer.files));
  });
  dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener('change', () => {
    const picked = Array.from(fileInput.files || []);
    fileInput.value = '';
    _handleDropZoneFiles(picked); // the same paths as a drop: images, JSON, ZIP, glb
  });

  function _isZipFile(f) { return !!f && (/\.zip$/i.test(f.name || '') || f.type === 'application/zip' || f.type === 'application/x-zip-compressed'); }
  function _handleDropZoneFiles(files) {
    const zipFiles   = files.filter(_isZipFile);
    if (zipFiles.length > 0) { _takeGlbFiles(files); _doImportZipPackage(zipFiles[0]); return; } // glbs beside a ZIP still wait in the dialog
    files = _takeGlbFiles(files);
    if (!files.length) return;

    const jsonFiles  = files.filter(f => f.name.endsWith('.json') || f.type === 'application/json');
    const imageFiles = files.filter(f => ['image/jpeg','image/png','image/webp'].includes(f.type));
    const others = files.filter(f => !jsonFiles.includes(f) && !imageFiles.includes(f));
    if (others.length) showToast(`開けない種類のファイルは使いませんでした: ${others.map(f => f.name).slice(0, 5).join(', ')}${others.length > 5 ? ' など' : ''}`);

    if (jsonFiles.length > 0) {
      // Read the first JSON file
      const jsonFile = jsonFiles[0];
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          _importData = JSON.parse(ev.target.result);
        } catch {
          showGlobalError('JSONファイルの解析に失敗しました。');
          return;
        }
        if (imageFiles.length > 0) {
          // Case 3: JSON + images dropped together — try direct restore
          _doImportWithFiles(imageFiles);
        } else {
          // Case 1: JSON only — show modal to let user select images
          _showImportModal();
        }
      };
      reader.readAsText(jsonFile);
    } else if (imageFiles.length > 0) {
      // Case 2 / Case 4: images only — standard new project
      handleFiles(imageFiles);
    }
  }

  // ============================================================
  // Canvas interaction
  // ============================================================
  const SENSITIVITY = 0.3;

  let _floormapRotRafPending = false;

  // ---- Panorama-drag rotation: one gesture = one history entry ----
  // rotate() writes the current scene's marker.rotation on every mousemove
  // so the FloorMap cone follows the view live, and that value is persisted
  // (markers round-trip through _buildProjectData()). Those per-move writes
  // are treated as display-only here: they never mark the project dirty and
  // never push history. Instead the gesture is bracketed — the heading is
  // snapshotted on mousedown/touchstart and committed once on
  // mouseup/touchend — so a drag behaves like every other tracked edit
  // (dirty + exactly one undoable entry), matching the click-based marker
  // reposition path in the FloorMap canvas handler, which already snapshots
  // old values and pushes a single entry at the end of the gesture.
  let _rotDragMarkerId = null;
  let _rotDragBeforeRotation = 0;

  // The marker panorama rotation writes to: the one on the active floorplan
  // belonging to the current scene (same lookup rotate() itself uses).
  function _rotationDragMarker() {
    if (!activeFloorplanId || currentIdx < 0) return null;
    const curScene = scenes[currentIdx];
    if (!curScene) return null;
    return projectState.markers
      .find(m => m.floorplanId === activeFloorplanId && m.sceneId === curScene.id) || null;
  }

  function _beginRotationDrag() {
    const mk = _rotationDragMarker();
    _rotDragMarkerId = mk ? mk.id : null;
    _rotDragBeforeRotation = mk ? (mk.rotation || 0) : 0;
  }

  // Puts a marker back on the heading a gesture started from, WITHOUT going
  // through applyMarkerRotation() — a rolled-back gesture must leave no trace,
  // so this deliberately skips markProjectDirty() and pushes no history. Used
  // by both the explicit cancel and the identity-mismatch path below, since a
  // discarded gesture may already have written live headings during its moves.
  function _rollbackRotationTo(markerId, rotation) {
    const mk = projectState.markers.find(m => m.id === markerId);
    if (!mk || (mk.rotation || 0) === rotation) return;
    mk.rotation = rotation;
    if (activeFloorplanId) renderFloormapCanvas();
    if (selectedMarkerId === markerId) _updateInfoPanel();
  }

  // Abandons the pending gesture: nothing is committed, the project is not
  // dirtied, no history entry is pushed, and any heading the gesture already
  // wrote live is rolled back. Called when the interaction stops being the
  // single-pointer rotation gesture it started as (a second finger turning it
  // into a pinch).
  function _cancelRotationDrag() {
    const markerId = _rotDragMarkerId;
    _rotDragMarkerId = null;
    if (markerId == null) return;
    _rollbackRotationTo(markerId, _rotDragBeforeRotation);
  }

  function _commitRotationDrag() {
    const markerId = _rotDragMarkerId;
    _rotDragMarkerId = null;
    if (markerId == null) return;
    const mk = projectState.markers.find(m => m.id === markerId);
    if (!mk) return; // marker deleted mid-gesture — nothing to commit
    // Identity re-check. rotate()'s live writes resolve the marker from
    // whatever scene/floorplan is current at that moment, while this snapshot
    // was taken from the marker current when the gesture began. If the scene
    // or floorplan changed mid-gesture those are different markers, and
    // committing would attach this gesture's before/after to the wrong one.
    // Discard instead, rolling the original marker back to where it started.
    const live = _rotationDragMarker();
    if (!live || live.id !== markerId) {
      _rollbackRotationTo(markerId, _rotDragBeforeRotation);
      return;
    }
    const before = _rotDragBeforeRotation;
    const after  = mk.rotation || 0;
    // A press-and-release with no movement, or a drag that lands back on the
    // same rounded heading, is a genuine no-op: no dirty, no history entry.
    if (after === before) return;
    // The live moves already wrote `after` straight onto the marker; replay it
    // through applyMarkerRotation() so markProjectDirty() and the info-panel
    // refresh happen exactly once per gesture, at the same point history is
    // pushed. applyMarkerRotation() never pushes history itself, so undo/redo
    // replaying it can never record a new entry.
    applyMarkerRotation(markerId, after);
    renderMarkerList();
    historyManager.push({
      label: 'Rotate panorama',
      undo: () => applyMarkerRotation(markerId, before),
      redo: () => applyMarkerRotation(markerId, after),
    });
  }

  function rotate(dx, dy, pane) {
    const r = Math.PI / 180;
    if (!compareState.syncViews && pane === 'a') {
      thetaA -= dx * SENSITIVITY * r;
      phiA   -= dy * SENSITIVITY * r;
      phiA    = Math.max(0.05, Math.min(Math.PI - 0.05, phiA));
    } else if (!compareState.syncViews && pane === 'b') {
      thetaB -= dx * SENSITIVITY * r;
      phiB   -= dy * SENSITIVITY * r;
      phiB    = Math.max(0.05, Math.min(Math.PI - 0.05, phiB));
    } else {
      theta -= dx * SENSITIVITY * r;
      phi   -= dy * SENSITIVITY * r;
      phi    = Math.max(0.05, Math.min(Math.PI - 0.05, phi));
      // Update current scene's marker rotation in real time.
      // canMutateProject() gate: marker.rotation is persisted project data,
      // so writing it while Viewing would let a viewer silently change what a
      // later Editor session exports — the same hidden-mutation class the
      // existing assertEditorMode()/canMutateProject() guards exist to stop.
      // The silent variant is used (not assertEditorMode) because this runs on
      // every mousemove: a toast per frame would be unusable. Looking around
      // in Viewer therefore leaves the cone on the marker's stored heading
      // instead of following the camera.
      if (activeFloorplanId && currentIdx >= 0 && canMutateProject()) {
        const curScene = scenes[currentIdx];
        if (curScene) {
          const mk = projectState.markers.find(m => m.floorplanId === activeFloorplanId && m.sceneId === curScene.id);
          // Only the marker this gesture snapshotted may be written. If the
          // scene or floorplan changed mid-gesture, the newly-current marker
          // has no snapshot of its own, so writing it here would leave a
          // heading that nothing can undo or roll back.
          if (mk && mk.id === _rotDragMarkerId) {
            mk.rotation = Math.round(thetaToFloorRotation(theta, curScene.flipH || false));
          }
        }
      }
    }
    // Throttled floormap redraw
    if (activeFloorplanId && !_floormapRotRafPending) {
      _floormapRotRafPending = true;
      requestAnimationFrame(() => { _floormapRotRafPending = false; renderFloormapCanvas(); });
    }
  }

  function zoomBy(delta, pane) {
    if (!compareState.syncViews && pane === 'a') {
      fovA = Math.min(MAX_FOV, Math.max(MIN_FOV, fovA + delta));
      statusFov.textContent = `FOV: ${Math.round(fovA)}°`;
    } else if (!compareState.syncViews && pane === 'b') {
      fovB = Math.min(MAX_FOV, Math.max(MIN_FOV, fovB + delta));
      statusFov.textContent = `FOV: ${Math.round(fovB)}°`;
    } else {
      fov = Math.min(MAX_FOV, Math.max(MIN_FOV, fov + delta));
      applyFov();
      // Update FOV cone in FloorMap
      if (activeFloorplanId && !_floormapRotRafPending) {
        _floormapRotRafPending = true;
        requestAnimationFrame(() => { _floormapRotRafPending = false; renderFloormapCanvas(); });
      }
    }
  }

  function pinchDist(t) {
    return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  }

  function attachCanvasInteraction(canvas, pane) {
    canvas.style.cursor = 'grab';

    canvas.addEventListener('mousedown', (e) => {
      isDragging = true; draggingPane = pane;
      lastX = e.clientX; lastY = e.clientY;
      canvas.style.cursor = 'grabbing';
      _beginRotationDrag();
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomBy(e.deltaY > 0 ? 3 : -3, pane);
    }, { passive: false });

    canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      draggingPane = pane;
      if (e.touches.length === 1) {
        isDragging = true;
        lastX = e.touches[0].clientX; lastY = e.touches[0].clientY;
        lastPinchDist = null;
        _beginRotationDrag();
      } else if (e.touches.length >= 2) {
        // A second finger ends the single-pointer rotation gesture and turns
        // this into a pinch. The pending snapshot must be cancelled here, or
        // the eventual touchend would commit a heading from an interaction the
        // user stopped performing.
        _cancelRotationDrag();
        if (e.touches.length === 2) lastPinchDist = pinchDist(e.touches);
      }
      lastTouches = e.touches;
    }, { passive: false });

    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (e.touches.length === 1 && lastTouches?.length === 1) {
        rotate(e.touches[0].clientX - lastX, e.touches[0].clientY - lastY, pane);
        lastX = e.touches[0].clientX; lastY = e.touches[0].clientY;
      } else if (e.touches.length === 2) {
        const d = pinchDist(e.touches);
        if (lastPinchDist !== null) zoomBy((lastPinchDist - d) * 0.15, pane);
        lastPinchDist = d;
      }
      lastTouches = e.touches;
    }, { passive: false });

    canvas.addEventListener('touchend', () => {
      isDragging = false; draggingPane = null;
      lastTouches = null; lastPinchDist = null;
      canvas.style.cursor = 'grab';
      // Safe after a pinch too: _beginRotationDrag() only ran for a
      // single-touch start, so otherwise there is no pending gesture to commit.
      _commitRotationDrag();
    });
  }

  attachCanvasInteraction(viewerCanvas, null);
  attachCanvasInteraction(canvasA, 'a');
  attachCanvasInteraction(canvasB, 'b');

  window.addEventListener('mousemove', (e) => {
    if (isSliderDragging) {
      const rect = compareContainer.getBoundingClientRect();
      updateSlider(((e.clientX - rect.left) / rect.width) * 100);
      return;
    }
    if (!isDragging) return;
    rotate(e.clientX - lastX, e.clientY - lastY, draggingPane);
    lastX = e.clientX; lastY = e.clientY;
  });

  window.addEventListener('mouseup', () => {
    if (isSliderDragging) { isSliderDragging = false; return; }
    if (!isDragging) return;
    isDragging = false; draggingPane = null;
    [viewerCanvas, canvasA, canvasB].forEach(c => { c.style.cursor = 'grab'; });
    _commitRotationDrag();
  });

  sliderDivider.addEventListener('mousedown', (e) => {
    e.preventDefault(); e.stopPropagation(); isSliderDragging = true;
  });

  sliderDivider.addEventListener('touchstart', (e) => {
    e.preventDefault(); e.stopPropagation(); isSliderDragging = true;
  }, { passive: false });

  window.addEventListener('touchmove', (e) => {
    if (!isSliderDragging) return;
    e.preventDefault();
    if (e.touches.length === 1) {
      const rect = compareContainer.getBoundingClientRect();
      updateSlider(((e.touches[0].clientX - rect.left) / rect.width) * 100);
    }
  }, { passive: false });

  window.addEventListener('touchend', () => { isSliderDragging = false; });

  // ============================================================
  // Keyboard shortcuts
  // ============================================================
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const tag = document.activeElement?.tagName;
    if (['INPUT','TEXTAREA','SELECT','BUTTON'].includes(tag)) return;
    if (document.activeElement?.contentEditable === 'true') return;
    if (!viewerActive) return;
    if (setNameModal && setNameModal.style.display !== 'none') return; // modal open

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        if (compareState.mode === 'single') prevScene();
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (compareState.mode === 'single') nextScene();
        break;
      case 'Escape':
        e.preventDefault();
        if (compareState.mode !== 'single') exitCompareMode();
        break;
      case 'r': case 'R':
        resetView(); break;
      case 'a': case 'A':
        toggleAutoRotate(); break;
      case 'f': case 'F':
        triggerFullscreen(); break;
      case 'm': case 'M':
        if (compareState.mode === 'single') toggleFlipSingle(); break;
      case 'c': case 'C':
        if (compareState.mode === 'split') exitCompareMode(); else enterSplitMode(); break;
      case 's': case 'S':
        if (compareState.mode === 'slider') exitCompareMode(); else enterSliderMode(); break;
      case 'v': case 'V':
        if (compareState.mode === 'split') {
          compareState.layout = compareState.layout === 'side' ? 'stack' : 'side';
          applyCompareLayout();
        }
        break;
      case 'l': case 'L':
        if (compareState.mode !== 'single') toggleSyncViews(); break;
    }
  });

  // ============================================================
  // Button event wiring
  // ============================================================
  if (addImgBtn) addImgBtn.addEventListener('click', () => fileInput.click());
  if (addSceneBtn) addSceneBtn.addEventListener('click', () => fileInput.click());
  if (updateSceneBtn) updateSceneBtn.addEventListener('click', () => {
    if (currentIdx < 0 || !scenes.length) { showToast('シーンがありません'); return; }
    openReplaceScenePicker(currentIdx);
  });
  // These are the only two user-initiated entry points to
  // clearAllAndShowUpload() — the confirm gate lives here, not inside the
  // shared reset function itself, because that function is also called
  // from forced/automatic recovery paths (WebGL context restore, error
  // recovery, the last-scene-deleted cascade) that must never block on a
  // dialog. See clearAllAndShowUpload()'s own comment. This is a genuine
  // 'replace-project' operation — the current project is actually wiped —
  // so it uses the discard/cancel context, not 'switch-to-viewer'.
  async function _confirmedClearAll() {
    const result = await confirmUnsavedChanges('replace-project');
    if (result === 'cancel') return;
    // User explicitly confirmed discarding — this intentionally creates a
    // fresh empty project, so it's the one clearAllAndShowUpload() call
    // site that always ends clean.
    clearAllAndShowUpload({ markClean: true });
  }
  clearAllBtn.addEventListener('click',  _confirmedClearAll);
  backBtn.addEventListener('click',      _confirmedClearAll);

  splitCompareBtn.addEventListener('click',   () => enterSplitMode());
  sliderCompareBtn.addEventListener('click',  () => enterSliderMode());
  exitCompareBtn.addEventListener('click',    () => exitCompareMode());
  // Switching between split/slider while already comparing must keep the current A/B pair
  // (not the click MouseEvent, which would be misread as the options arg and trigger
  // the "fresh entry" currentIdx-based fallback inside enterSplitMode/enterSliderMode).
  switchToSplitBtn.addEventListener('click', () => {
    if (compareState.mode === 'single') { enterSplitMode(); return; }
    enterSplitMode({
      idxA: compareState.sceneAIndex,
      idxB: compareState.sceneBIndex,
      layout: compareState.layout,
      syncViews: compareState.syncViews,
    });
  });
  switchToSliderBtn.addEventListener('click', () => {
    if (compareState.mode === 'single') { enterSliderMode(); return; }
    enterSliderMode({
      idxA: compareState.sceneAIndex,
      idxB: compareState.sceneBIndex,
      sliderPos: compareState.sliderPosition,
      syncViews: compareState.syncViews,
    });
  });

  if (flipBtn) flipBtn.addEventListener('click', toggleFlipSingle);
  if (flipABtn) flipABtn.addEventListener('click', () => toggleFlipCompare('a'));
  if (flipBBtn) flipBBtn.addEventListener('click', () => toggleFlipCompare('b'));
  swapAbBtn.addEventListener('click', swapAB);
  syncBtn.addEventListener('click',   toggleSyncViews);

  autorotateBtn.addEventListener('click',    () => toggleAutoRotate());
  compareAutorotBtn.addEventListener('click', () => toggleAutoRotate());

  resetBtn.addEventListener('click',        resetView);
  compareResetBtn.addEventListener('click',  resetView);

  layoutLrBtn.addEventListener('click', () => {
    if (compareState.mode !== 'split') return;
    compareState.layout = 'side';
    applyCompareLayout();
  });

  layoutTbBtn.addEventListener('click', () => {
    if (compareState.mode !== 'split') return;
    compareState.layout = 'stack';
    applyCompareLayout();
  });

  pickerBtnA.addEventListener('click', (e) => { e.stopPropagation(); openPicker('a'); });
  pickerBtnB.addEventListener('click', (e) => { e.stopPropagation(); openPicker('b'); });
  if (saveSetBtn) saveSetBtn.addEventListener('click', saveCurrentCompareSet);

  // Close picker when clicking outside
  document.addEventListener('click', (e) => {
    if (pickerActiveSide && !pickerDropdown.contains(e.target) &&
        e.target !== pickerBtnA && e.target !== pickerBtnB &&
        !pickerBtnA.contains(e.target) && !pickerBtnB.contains(e.target)) {
      closePicker();
    }
  });

  errorBackBtn.addEventListener('click', () => {
    hideErrorOverlay();
    // Dismissing a global error is UI recovery, not a confirmed decision
    // to discard unsaved work — never auto-clean here.
    if (!scenes.length) clearAllAndShowUpload({ markClean: false });
  });

  // ============================================================
  // Fullscreen
  // ============================================================
  const supportsFs = !!(viewerContainer.requestFullscreen || viewerContainer.webkitRequestFullscreen);
  if (!supportsFs) { hideEl(fullscreenBtn); hideEl(compareFsBtn); }

  function triggerFullscreen() {
    if (!supportsFs) return;
    const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    const target = (compareState.mode === 'single') ? viewerContainer : compareContainer;
    if (!isFs) {
      const req = target.requestFullscreen || target.webkitRequestFullscreen;
      if (req) req.call(target).catch(err => showGlobalError(`全画面表示に失敗しました: ${err.message}`));
    } else {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document).catch(() => {});
    }
  }

  fullscreenBtn.addEventListener('click', triggerFullscreen);
  compareFsBtn.addEventListener('click',  triggerFullscreen);

  function onFsChange() {
    const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    fullscreenIcon.textContent = isFs ? '✕' : '⛶';
    fullscreenBtn.title = isFs ? '全画面を終了 (F)' : '全画面表示 (F)';
    requestAnimationFrame(() => {
      if (compareState.mode === 'single' && renderer) fitSingleCanvas();
      if (compareState.mode === 'split' || compareState.mode === 'slider') fitComparePanes();
    });
  }
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);

  // ============================================================
  // WebXR / VR mode (v2.10 — single scene only)
  // ============================================================
  function checkXrSupport() {
    if (!navigator.xr || !navigator.xr.isSessionSupported) {
      xrSupported = false;
      updateVrBtn();
      return;
    }
    navigator.xr.isSessionSupported('immersive-vr')
      .then((supported) => { xrSupported = !!supported; updateVrBtn(); })
      .catch(() => { xrSupported = false; updateVrBtn(); });
  }

  function updateVrBtn() {
    if (!vrBtn) return;
    const compareActive = compareState.mode !== 'single';
    if (!xrSupported) {
      vrBtn.disabled = true;
      vrBtn.title = 'このブラウザはWebXR VRに対応していません';
    } else if (compareActive) {
      vrBtn.disabled = true;
      vrBtn.title = 'VRモードは通常表示のみ対応です';
    } else {
      vrBtn.disabled = false;
      vrBtn.title = 'Meta Quest Browserなど、WebXR対応ブラウザで現在シーンをVR表示します。PC画面拡張ではなく、Quest側ブラウザでの利用を推奨します。VR中はQuest Touch Plusコントローラーの右Aボタン（button[4]）で次のシーンへ、左Xボタン（button[4]）で前のシーンへ、右Bボタン（button[5]）でHUD表示切替、左Yボタン（button[5]）でDebug Panelの詳細/簡易切替ができます。右下に表示される小さいミニマップは、左コントローラーのMenuボタン（button[12]）で拡大／縮小を切り替えられます（ミニマップ自体へのレイでのTriggerでも拡大できます）。拡大中はコントローラーのレーザーが表示され、マーカーを狙ってトリガー（button[0]）で選択するとそのシーンへ移動します。マーカー以外でのトリガーでも縮小表示に戻ります。現在のシーンからリンクが設定されている場合は、そのリンク先の方向にシーンリング（VR Scene Ring Navigation）が表示され、レーザーで狙ってトリガー（button[0]）を引くとそのシーンへ移動します。リンクが無いシーンではリングは表示されません。';
    }
    vrBtn.classList.toggle('active', inVrSession);
  }

  // ============================================================
  // VR HUD & Controller Navigation (v2.16 — WebXR-Sandbox runtime port)
  // ============================================================
  // camera-forward HUD, as verified on Quest 3 in the Sandbox: a
  // PlaneGeometry + CanvasTexture panel added as a *child of the main
  // camera* (the camera itself is in the scene graph — see initThree).
  // The HMD moves the camera, the HUD follows for free; no per-frame
  // world-position math. State is VR-session-local, never saved to JSON/ZIP.

  function _vrNavPosition() {
    const order = _getNavOrder();
    const pos = order.indexOf(currentIdx);
    if (pos >= 0) return { pos: pos + 1, total: order.length };
    // Current scene outside the nav order (e.g. unplaced scene while a
    // floorplan with markers is active) — fall back to plain scene index.
    return { pos: currentIdx + 1, total: scenes.length };
  }

  function _createVrHud() {
    if (vrHudMesh || !camera) return;
    vrHudCanvas = document.createElement('canvas');
    vrHudCanvas.width = 1024; vrHudCanvas.height = 700;
    vrHudCtx = vrHudCanvas.getContext('2d');
    vrHudTexture = new THREE.CanvasTexture(vrHudCanvas);
    vrHudTexture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: vrHudTexture, transparent: true, opacity: 1,
      depthTest: false, side: THREE.DoubleSide
    });
    vrHudMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.1), mat);
    vrHudMesh.renderOrder = 999;
    vrHudMesh.visible = vrHudVisible;
    // v2.16 (Sandbox "camera-forward", Quest 3 verified): fixed local offset
    // as a child of the main camera — slightly below center so it doesn't
    // block the middle of the panorama.
    vrHudMesh.position.set(0, -0.45, -2.0);
    camera.add(vrHudMesh);
    _drawVrHud();
    console.log('[VR] hud created (camera-forward, camera-parented)');
  }

  function _disposeVrHud() {
    if (!vrHudMesh) return;
    if (vrHudMesh.parent) vrHudMesh.parent.remove(vrHudMesh);
    vrHudMesh.geometry.dispose();
    vrHudMesh.material.dispose();
    if (vrHudTexture) vrHudTexture.dispose();
    vrHudMesh = null; vrHudCanvas = null; vrHudCtx = null; vrHudTexture = null;
  }

  function _vrButtonSummary(side) {
    const s = vrDebug[side];
    if (!s) return '-';
    return s.hasGamepad ? `${s.buttonsLength}` : 'no gamepad';
  }

  function _vrHandDetail(side) {
    const s = vrDebug[side];
    if (!s || !s.hasGamepad) return 'no gamepad';
    return `buttons:${s.buttonsLength} pressed:${s.pressedCount}`;
  }

  // Debug detail text runs two to a row (v2.20, two-column layout) — each
  // column has roughly half the canvas width, so free-text fields (floor
  // names, scene names, error messages) must be truncated defensively or a
  // long one silently overflows the canvas edge. Truncates by measured
  // PIXEL width (via ctx.measureText, at the ctx's current font) rather
  // than character count — a character-count limit under- or over-shoots
  // badly once Japanese (full-width) and Latin (half-width) characters mix
  // in the same free-text field (floor/scene names are user-provided).
  function _dbgTrunc(ctx, s, maxPx) {
    const str = (s == null || s === '') ? '-' : String(s);
    if (ctx.measureText(str).width <= maxPx) return str;
    let lo = 0, hi = str.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(str.slice(0, mid) + '…').width <= maxPx) lo = mid; else hi = mid - 1;
    }
    return str.slice(0, lo) + '…';
  }

  // ------------------------------------------------------------
  // VR Controller Visual Guide (v2.18) — drawn into the same HUD canvas as
  // everything else, in the "always visible" band above the Debug
  // simple/detailed split, so it shows/hides with the HUD (vrHudVisible)
  // and is unaffected by the Left Y detail toggle. Pure Canvas 2D drawing:
  // no new DOM element, no input handling, no change to button mapping —
  // it only *reads* the ring item count to grey out the Trigger affordance.
  // Internal button indices (#0/#4/#5/#12) are intentionally not printed
  // here; they remain in docs/vr.html for reference. Shape/layout follows a
  // reference diagram supplied by the project owner: a tracking-ring
  // silhouette with a keyring-style loop at the top (Trigger → シーン選択)
  // and a 2x2 button grid inside the ring (thumbstick + 3 labeled buttons
  // per hand). v2.20.2: the Menu icon's label was changed from
  // "リンク先 ON・OFF" (Scene Ring visibility) to "マップ 拡大/縮小"
  // (minimap compact/expanded toggle); shape/color/other button labels are
  // unchanged. v2.24 (B5-2) keeps it that way — the re-enabled ring has no
  // visibility toggle to label.
  function _drawVrHudButtonDot(ctx, x, y, symbol, labelX, labelY, label, active, color, iconType) {
    ctx.beginPath();
    ctx.arc(x, y, 15, 0, Math.PI * 2);
    ctx.fillStyle = active ? color : 'rgba(140, 140, 150, 0.45)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = active ? '#ffffff' : 'rgba(200, 200, 200, 0.4)';
    ctx.stroke();

    const iconColor = active ? '#0d121c' : 'rgba(20, 20, 24, 0.85)';
    if (iconType === 'menu') {
      // Hamburger icon (3 horizontal bars) drawn as vectors rather than a
      // glyph, so it renders identically regardless of font availability.
      ctx.strokeStyle = iconColor;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      [-6, 0, 6].forEach((dy) => {
        ctx.beginPath();
        ctx.moveTo(x - 8, y + dy);
        ctx.lineTo(x + 8, y + dy);
        ctx.stroke();
      });
    } else if (iconType === 'meta') {
      // Infinity icon (Meta/Oculus logo shape) — two touching circles.
      ctx.strokeStyle = iconColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(x - 5, y, 5.5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + 5, y, 5.5, 0, Math.PI * 2); ctx.stroke();
    } else {
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = iconColor;
      ctx.fillText(symbol, x, y + 1);
      ctx.textBaseline = 'alphabetic';
    }

    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(labelX, labelY);
    ctx.strokeStyle = active ? 'rgba(210, 225, 255, 0.55)' : 'rgba(150, 150, 150, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = '19px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = active ? '#eaf1ff' : 'rgba(190, 190, 190, 0.6)';
    // label may be a single string or an array of strings (multi-line,
    // e.g. the Menu/Meta labels).
    const labelLines = Array.isArray(label) ? label : [label];
    labelLines.forEach((line, i) => ctx.fillText(line, labelX, labelY + i * 22));
  }

  // Leader line + label from the thumbstick position, for VR floor
  // navigation (v2.19, stick-click / button[3]) — no circle marker of its
  // own (the thumbstick's undecorated fill circle, drawn separately, is
  // enough of a visual anchor) and no internal button number in the label,
  // matching the existing labeled buttons' text style. Greyed out via
  // `active` on single/zero-floor projects, same convention as the Trigger
  // loop's Ring-off state.
  function _drawVrHudStickLabel(ctx, x, y, labelX, labelY, label, active, color) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(labelX, labelY);
    ctx.strokeStyle = active ? 'rgba(210, 225, 255, 0.55)' : 'rgba(150, 150, 150, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = '19px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = active ? '#eaf1ff' : 'rgba(190, 190, 190, 0.6)';
    ctx.fillText(label, labelX, labelY);
  }

  // Trigger is represented as a small keyring-style loop at the top of the
  // ring (not a face button), with a leader line straight to "シーン選択" —
  // matches the reference diagram's convention of putting the most
  // important action at the top, independent of the button grid below.
  function _drawVrHudTriggerLoop(ctx, cx, ringCy, ringR, labelX, active, color) {
    const loopHalf = 12;
    const loopTop = ringCy - ringR - 32;
    ctx.beginPath();
    ctx.moveTo(cx - loopHalf, ringCy - ringR + 8);
    ctx.lineTo(cx - loopHalf, loopTop + 10);
    ctx.arcTo(cx - loopHalf, loopTop, cx, loopTop, 10);
    ctx.arcTo(cx + loopHalf, loopTop, cx + loopHalf, loopTop + 10, 10);
    ctx.lineTo(cx + loopHalf, ringCy - ringR + 8);
    ctx.strokeStyle = active ? color : 'rgba(140, 140, 150, 0.45)';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, loopTop, 4, 0, Math.PI * 2);
    ctx.fillStyle = active ? color : 'rgba(140, 140, 150, 0.45)';
    ctx.fill();

    const labelY = loopTop + 8;
    ctx.beginPath();
    ctx.moveTo(cx, loopTop);
    ctx.lineTo(labelX, labelY);
    ctx.strokeStyle = active ? 'rgba(210, 225, 255, 0.55)' : 'rgba(150, 150, 150, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = 'bold 21px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = active ? '#eaf1ff' : 'rgba(190, 190, 190, 0.6)';
    ctx.fillText('シーン選択', labelX, labelY);
  }

  function _drawVrHudControllerGuide(ctx) {
    const ringEnabled = vrRingItems.length > 0;
    // v2.19: stick-click floor navigation is only meaningful with 2+ valid
    // floors — on a single/zero-floor project the labels below stay drawn
    // (layout is stable) but greyed out, same convention as the Trigger
    // loop's Ring-off state.
    const floorNavActive = _vrValidFloorplans().length >= 2;

    function controller(cx, hand, color) {
      // `inward` points toward the canvas center — used to mirror the
      // Trigger label and the decorative grip bump so both controllers
      // read as a symmetric pair, matching the reference diagram.
      const inward = hand === 'left' ? 1 : -1;
      const ringCy = 348, ringR = 58;

      _drawVrHudTriggerLoop(ctx, cx, ringCy, ringR, cx + inward * 100, ringEnabled, color);

      // Tracking ring.
      ctx.beginPath();
      ctx.arc(cx, ringCy, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.stroke();

      // Grip: a tapered silhouette below the ring, narrowing to a rounded
      // point (bullet shape), rather than the old plain rectangle.
      ctx.beginPath();
      ctx.moveTo(cx - 28, ringCy + ringR - 6);
      ctx.bezierCurveTo(cx - 32, ringCy + ringR + 14, cx - 14, ringCy + ringR + 34, cx, ringCy + ringR + 46);
      ctx.bezierCurveTo(cx + 14, ringCy + ringR + 34, cx + 32, ringCy + ringR + 14, cx + 28, ringCy + ringR - 6);
      ctx.closePath();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.stroke();

      // Decorative finger-loop bump on the inner side of the grip — a
      // silhouette cue only, no leader line/label (matches reference).
      ctx.beginPath();
      ctx.moveTo(cx + inward * 26, ringCy + ringR + 4);
      ctx.quadraticCurveTo(cx + inward * 46, ringCy + ringR + 20, cx + inward * 26, ringCy + ringR + 34);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.stroke();

      // 2x2 button grid inside the ring.
      const gx = 24, gy = 22;
      const at = (qx, qy) => ({ x: cx + qx * gx, y: ringCy + qy * gy });
      const drawStick = (p) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.55;
        ctx.fill();
        ctx.globalAlpha = 1;
      };

      const topLeft = at(-1, -1), topRight = at(1, -1), botLeft = at(-1, 1), botRight = at(1, 1);
      if (hand === 'left') {
        drawStick(topLeft);
        _drawVrHudStickLabel(ctx, topLeft.x, topLeft.y, cx - 150, 300, '下の階', floorNavActive, color);
        _drawVrHudButtonDot(ctx, topRight.x, topRight.y, 'Y', cx + 150, topRight.y - 11, ['デバッグ', 'ON・OFF'], true, color);
        _drawVrHudButtonDot(ctx, botLeft.x, botLeft.y, null, cx - 150, botLeft.y + 32, ['マップ', '拡大/縮小'], true, color, 'menu');
        _drawVrHudButtonDot(ctx, botRight.x, botRight.y, 'X', cx + 150, botRight.y + 32, '前シーン', true, color);
      } else {
        _drawVrHudButtonDot(ctx, topLeft.x, topLeft.y, 'B', cx - 150, topLeft.y - 11, ['操作方法', 'ON・OFF'], true, color);
        drawStick(topRight);
        _drawVrHudStickLabel(ctx, topRight.x, topRight.y, cx + 150, 300, '上の階', floorNavActive, color);
        _drawVrHudButtonDot(ctx, botLeft.x, botLeft.y, 'A', cx - 150, botLeft.y + 32, '次シーン', true, color);
        _drawVrHudButtonDot(ctx, botRight.x, botRight.y, null, cx + 150, botRight.y + 32, ['メニュー', '※長押しで', '視界リセット'], true, color, 'meta');
      }
    }

    controller(260, 'left', '#5fd0c0');
    controller(764, 'right', '#e0a75f');
  }

  function _drawVrHud() {
    if (!vrHudCtx) return;
    const ctx = vrHudCtx, W = 1024, H = 700;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(13, 18, 28, 0.88)';
    ctx.strokeStyle = 'rgba(120, 170, 255, 0.6)';
    ctx.lineWidth = 4;
    const r = 36;
    ctx.beginPath();
    ctx.moveTo(r, 0); ctx.lineTo(W - r, 0); ctx.arcTo(W, 0, W, r, r);
    ctx.lineTo(W, H - r); ctx.arcTo(W, H, W - r, H, r);
    ctx.lineTo(r, H); ctx.arcTo(0, H, 0, H - r, r);
    ctx.lineTo(0, r); ctx.arcTo(0, 0, r, 0, r);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    const nav = _vrNavPosition();
    const s = (currentIdx >= 0 && scenes[currentIdx]) ? scenes[currentIdx] : null;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 46px system-ui, sans-serif';
    ctx.fillText('ArchView360 VR', W / 2, 70);
    ctx.font = 'bold 56px system-ui, sans-serif';
    ctx.fillText(`Scene ${nav.pos} / ${nav.total}`, W / 2, 140);
    ctx.font = '42px system-ui, sans-serif';
    ctx.fillStyle = '#cfe0ff';
    let name = s ? s.name : '—';
    if (name.length > 24) name = name.slice(0, 23) + '…';
    ctx.fillText(name, W / 2, 200);

    // v2.19: current floor indicator — only drawn when the project actually
    // has 2+ floors with valid scenes (_vrFloorHudInfo returns null on
    // single/zero-floor projects, so this stays silent there by design).
    const floorInfo = _vrFloorHudInfo();
    if (floorInfo) {
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillStyle = '#9fd8c8';
      ctx.textAlign = 'center';
      ctx.fillText(`${floorInfo.name}（${floorInfo.index} / ${floorInfo.total}）`, W / 2, 228);
    }

    ctx.strokeStyle = 'rgba(120, 170, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(80, 238); ctx.lineTo(W - 80, 238); ctx.stroke();

    // v2.18: visual Controller guide replaces the old plain-text button
    // legend (still drawn in the "always visible" band, independent of the
    // Left Y detail toggle below — see _drawVrHudControllerGuide comments).
    _drawVrHudControllerGuide(ctx);

    ctx.strokeStyle = 'rgba(120, 170, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(80, 468); ctx.lineTo(W - 80, 468); ctx.stroke();

    ctx.font = '24px monospace';
    ctx.fillStyle = '#7a8bab';
    ctx.textAlign = 'center';
    let y = 480;
    if (vrDebugDetailed) {
      // v2.20: two-column layout (was single-column) — three PRs' worth of
      // debug fields (Ring, Floor Nav, Minimap) no longer fit one column at
      // a size legible in-headset. Column A keeps the original Ring/session
      // fields at their original 24px/23px sizing (v2.20.2: the last two
      // lines now report the VR_SCENE_RING_ENABLED feature flag and whether
      // Ring input is actually live this frame, replacing the old single
      // "ring enabled" runtime-toggle line — see vrRingDebug.inputActive).
      // Column B holds `selected` plus every field added since (Floor Nav
      // v2.19, Minimap v2.20/v2.20.1, Menu-toggle + controller-laser
      // feedback v2.20.2) at a slightly tighter 21px pitch so the extra
      // laser/menu line still fits inside the 700px canvas.
      const colA = W / 4, colB = (3 * W) / 4;
      let yA = y, yB = y;
      ctx.fillText(`inputSources: ${vrDebug.inputSourceCount}`, colA, yA); yA += 23;
      ctx.fillText(`left: ${_vrHandDetail('left')}`, colA, yA); yA += 23;
      ctx.fillText(`right: ${_vrHandDetail('right')}`, colA, yA); yA += 23;
      ctx.fillText(`last action: ${vrDebug.lastAction}`, colA, yA); yA += 23;
      ctx.fillText(`current scene: ${currentIdx}`, colA, yA); yA += 23;
      ctx.fillText(`nav order length: ${_getNavOrder().length}`, colA, yA); yA += 23;
      ctx.fillText(`ring items: ${vrRingItems.length}`, colA, yA); yA += 23;
      ctx.fillText(`ring feature enabled: ${VR_SCENE_RING_ENABLED}`, colA, yA); yA += 23;
      ctx.fillText(`ring input active: ${vrRingDebug.inputActive}`, colA, yA); yA += 23;
      ctx.fillText(`hovered L:${vrRingDebug.hoveredLeft} R:${vrRingDebug.hoveredRight}`, colA, yA);

      // Column B's usable half-width (center to canvas edge) is ~256px;
      // every free-text field below is pixel-truncated (_dbgTrunc) against
      // a budget sized so the whole line stays comfortably inside that,
      // however wide the mostly-Japanese source text renders.
      ctx.fillText(`selected: ${_dbgTrunc(ctx, vrRingDebug.selectedName, 260)}`, colB, yB); yB += 21;
      // v2.19: VR Floor Navigation debug fields.
      const fi = _vrFloorHudInfo();
      const fiText = fi ? `${_dbgTrunc(ctx, fi.name, 130)} [${fi.index}/${fi.total}] sc:${fi.sceneCount}` : 'n/a (1 floor)';
      ctx.fillText(`floor: ${fiText}`, colB, yB); yB += 21;
      ctx.fillText(`floor stick L p:${vrFloorStick.left.pressed ? 1 : 0} a:${vrFloorStick.left.armed ? 1 : 0} R p:${vrFloorStick.right.pressed ? 1 : 0} a:${vrFloorStick.right.armed ? 1 : 0}`, colB, yB); yB += 21;
      ctx.fillText(`floor last:${_dbgTrunc(ctx, vrFloorDebug.lastAction, 220)} err:${_dbgTrunc(ctx, vrFloorDebug.lastError, 100)}`, colB, yB); yB += 21;
      // v2.20 / v2.20.1 / v2.20.2: VR Minimap Navigation debug fields
      // (compact/expanded, Menu-toggle source + armed state, controller
      // laser/hit-dot feedback).
      ctx.fillText(`mm mode:${vrMinimapDebug.mode} src:${_dbgTrunc(ctx, vrMinimapDebug.toggleSource, 90)}`, colB, yB); yB += 21;
      ctx.fillText(`mm ${_dbgTrunc(ctx, vrMinimapDebug.floorName, 130)} mk:${vrMinimapDebug.markerCount} img:${vrMinimapDebug.imageLoaded ? 'ok' : 'none'}`, colB, yB); yB += 21;
      {
        const hovText = vrMinimapDebug.mode === 'expanded'
          ? `hov L:${_dbgTrunc(ctx, vrMinimapDebug.hoveredLeft, 90)} R:${_dbgTrunc(ctx, vrMinimapDebug.hoveredRight, 90)}`
          : `hov L:${vrMinimapDebug.compactHoverLeft} R:${vrMinimapDebug.compactHoverRight}`;
        ctx.fillText(`mm cur:${_dbgTrunc(ctx, vrMinimapCurrentMarkerId, 70)} ${hovText}`, colB, yB); yB += 21;
      }
      ctx.fillText(`mm ray L:${vrMinimapDebug.rayHitLeft} R:${vrMinimapDebug.rayHitRight} sw:${vrMinimapDebug.switching}`, colB, yB); yB += 21;
      {
        const handTag = vrMinimapDebug.laserHand === 'left' ? 'L' : vrMinimapDebug.laserHand === 'right' ? 'R' : '-';
        const xy = (vrMinimapDebug.laserHitX != null) ? `${vrMinimapDebug.laserHitX},${vrMinimapDebug.laserHitY}` : '-';
        ctx.fillText(`mm laser:${vrMinimapDebug.laserVisible ? 1 : 0} h:${handTag} xy:${xy} arm:${vrMinimapDebug.menuArmed ? 1 : 0}`, colB, yB); yB += 21;
      }
      ctx.fillText(`mm last:${_dbgTrunc(ctx, vrMinimapDebug.lastAction, 170)} close:${_dbgTrunc(ctx, vrMinimapDebug.closeReason, 90)}`, colB, yB); yB += 21;
      ctx.fillText(`mm err:${_dbgTrunc(ctx, vrMinimapDebug.lastError, 220)}`, colB, yB);
    } else {
      // Simple panel: just the controller guide already drawn above, plus
      // a one-line input-sources sanity check.
      ctx.fillText(`inputSources: ${vrDebug.inputSourceCount}`, W / 2, y);
    }

    if (vrHudTexture) vrHudTexture.needsUpdate = true;
  }

  function _vrShowHud() {
    _drawVrHud();
  }

  // ============================================================
  // VR Scene Ring Navigation (v2.17)
  // ============================================================
  // Self-contained VR-only subsystem, following the same pattern the (now
  // removed) VR Cube Probe used: it hooks in with one call each from
  // enterVr() / onVrSessionEnd() / the enterVr() catch branch, and one call
  // from vrFrame() (see below) — the HUD, controller button polling and
  // render loop code above/elsewhere are otherwise untouched.
  //
  // What this is NOT: it does not place hotspots at FloorMap pin positions
  // in 3D space. Project data carries no per-scene spatial coordinates, so
  // the ring simply presents the existing navigation targets at synthetic,
  // evenly spaced positions around the wearer.

  function _buildRingItemTexture(name, hovered) {
    const W = 256, H = 256;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.arc(W / 2, 104, hovered ? 78 : 70, 0, Math.PI * 2);
    ctx.fillStyle = hovered ? 'rgba(120, 190, 255, 0.95)' : 'rgba(79, 124, 255, 0.82)';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = hovered ? 8 : 5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${hovered ? 30 : 26}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    // ZIP/JSON-restored scenes may carry an empty or missing name — coerce
    // here as well so a bad value can never throw mid-creation.
    const text = String(name == null ? '' : name);
    const label = text.length > 14 ? text.slice(0, 13) + '…' : text;
    ctx.fillText(label, W / 2, 216);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  function _buildLaserLine() {
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -8)
    ]);
    const material = new THREE.LineBasicMaterial({
      color: 0x4f7cff, transparent: true, opacity: 0.85,
      depthTest: false, depthWrite: false
    });
    const line = new THREE.Line(geometry, material);
    line.renderOrder = 997;
    return line;
  }

  // v2.20.2: shortens/restores a laser's existing endpoint in place — the
  // BufferGeometry is never disposed/recreated, only its position attribute
  // is mutated (design requirement: no per-frame geometry/material
  // regeneration). `dist` is clamped so a very close or stale huge value can
  // never invert/degenerate the line.
  function _setLaserLength(laser, dist) {
    if (!laser) return;
    const clamped = Math.max(0.05, Math.min(dist, 8));
    const pos = laser.geometry.attributes.position;
    pos.setXYZ(1, 0, 0, -clamped);
    pos.needsUpdate = true;
  }

  // Small always-camera-facing dot marking a laser's intersection with the
  // minimap plane while expanded (real Quest 3 feedback: aiming was hard to
  // judge without it). Built once and shared as the map for both hands'
  // sprites — never recreated per frame.
  function _buildLaserHitDotTexture() {
    const S = 64;
    const canvas = document.createElement('canvas');
    canvas.width = S; canvas.height = S;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(79,124,255,0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2); ctx.stroke();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  // A THREE.Sprite is used purely for its always-camera-facing billboard
  // behavior — it is never a raycast target (the "Mesh raycasting only, no
  // new Sprites" rule applies to minimap marker HIT-TESTING objects, not to
  // this decorative, non-interactive indicator).
  function _buildLaserHitDot() {
    const material = new THREE.SpriteMaterial({
      map: vrLaserHitDotTexture, transparent: true, depthTest: false, depthWrite: false
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(0.05, 0.05, 1);
    sprite.renderOrder = 1001; // above the minimap panel (999) and laser (997)
    sprite.visible = false;
    return sprite;
  }

  // v2.24 (B5-2): one ring item per NAVIGABLE LINK out of the current scene,
  // placed in that link's real direction. This replaces the v2.17 layout,
  // which put one item per other scene on an evenly-spaced circle — a
  // synthetic arrangement unrelated to where anything actually was, and the
  // reason the ring was suspended in v2.20.2.
  //
  // Both the placement and the membership come from B5-1's pure helpers, so
  // the ring shows exactly what the B4 Viewer navigation list shows (enabled
  // links whose target still resolves, in `order`) and sits where
  // _sceneLinkRingPosition() says. A scene with no links produces no items
  // at all — deliberately NOT a fallback to the old synthetic ring, which is
  // the behaviour that had to be withdrawn.
  //
  // Items hold `targetSceneId`, never a scene index: an index is a stale
  // identity the moment scenes are reordered or deleted, so selection
  // re-resolves it at activation time (see _selectVrRingItem).
  function _populateVrRingItems() {
    _sceneLinkRingLayout(VR_RING_RADIUS).forEach((entry) => {
      const target = scenes.find(s => s.id === entry.targetSceneId);
      if (!target) return; // already filtered by the layout; belt and braces
      // A link's own label wins, falling back to the target scene's name.
      // ZIP/JSON-restored scenes may have an empty/missing name — normalize
      // to a displayable string before any .length/.slice access.
      const safeName = String(entry.label || target.name || target.title || 'Scene');
      const x = entry.x;
      const z = entry.z;
      const normalTexture = _buildRingItemTexture(safeName, false);
      const hoverTexture = _buildRingItemTexture(safeName, true);
      // THREE.Sprite always faces the camera (billboard) and scales with
      // perspective distance automatically (sizeAttenuation defaults to
      // true) — no per-frame lookAt/scale math needed.
      // depthTest/depthWrite off: the sprite's transparent texels must never
      // write depth or occlude the panorama sphere.
      const material = new THREE.SpriteMaterial({
        map: normalTexture, transparent: true, depthTest: false, depthWrite: false
      });
      const sprite = new THREE.Sprite(material);
      const baseScale = 0.9;
      sprite.scale.set(baseScale, baseScale, 1);
      sprite.position.set(x, VR_RING_HEIGHT, z);
      sprite.renderOrder = 998;
      vrRingGroup.add(sprite);
      vrRingItems.push({
        mesh: sprite, linkId: entry.linkId, targetSceneId: entry.targetSceneId,
        name: safeName, normalTexture, hoverTexture, baseScale,
      });
    });
  }

  function _disposeVrRingSprites() {
    vrRingItems.forEach((h) => {
      if (vrRingGroup) vrRingGroup.remove(h.mesh);
      h.normalTexture.dispose();
      h.hoverTexture.dispose();
      h.mesh.material.dispose();
    });
    vrRingItems = [];
    vrRingHovered.left = null;
    vrRingHovered.right = null;
    vrRingDebug.hoveredLeft = '-';
    vrRingDebug.hoveredRight = '-';
  }

  // Called once the post-switch fade-in completes, so the ring reflects
  // the new current scene ("現在Scene以外を表示").
  function _rebuildVrRing() {
    if (!vrRingGroup) return;
    _disposeVrRingSprites();
    if (VR_SCENE_RING_ENABLED) _populateVrRingItems();
  }

  // renderer.xr.getController() indices are connection slots, not hands —
  // the actual handedness arrives with the 'connected' event's
  // XRInputSource. It is cached on the controller so each laser's hover can
  // only be confirmed by the trigger of the same hand; a controller whose
  // handedness is unknown never hovers and never selects.
  function _onRingControllerConnected(event) {
    const h = event.data && event.data.handedness;
    event.target.userData.ringHandedness = (h === 'left' || h === 'right') ? h : null;
  }

  function _onRingControllerDisconnected(event) {
    event.target.userData.ringHandedness = null;
  }

  function _resetVrRingTriggerState() {
    vrRingTrigger.left.pressed = false;
    vrRingTrigger.left.armed = false;
    vrRingTrigger.right.pressed = false;
    vrRingTrigger.right.armed = false;
  }

  // Left Menu (button[12]) toggles the minimap's compact/expanded state.
  // Reuses _setVrMinimapMode so a Menu-driven transition shares the exact
  // same hover-reset/redraw/laser-reset path as the Trigger-driven
  // compact<->expanded transitions; only the recorded toggle source differs.
  // v2.24 (B5-2): this binding is permanent — re-enabling Scene Ring did not
  // take button[12] back, because the ring no longer has a visibility toggle.
  function _toggleVrMinimapModeViaMenu() {
    if (!vrMinimapMesh || vrRingFadeState !== 'idle') return;
    _setVrMinimapMode(vrMinimapMode === 'expanded' ? 'compact' : 'expanded', 'menu');
  }

  function _createVrSceneRing() {
    if (vrRingGroup || !threeScene || !camera || !renderer) return;
    // With a single scene there is nothing to navigate to — skip the whole
    // layer (ring, lasers, controllers, fade plane) instead of showing an
    // empty ring and dangling laser pointers.
    if (scenes.length <= 1) {
      console.log('[VR Ring]', 'skipped (single scene)');
      return;
    }
    _resetVrRingTriggerState();
    try {
      vrRingGroup = new THREE.Group();
      threeScene.add(vrRingGroup);
      // v2.20.2: Scene Ring items are only populated (and therefore only
      // ever visible/hoverable/selectable) while VR_SCENE_RING_ENABLED is
      // true — see the flag's comment. vrRingGroup itself is still created
      // unconditionally because Floor Navigation and the Minimap's Trigger
      // handling (both in _updateVrSceneRing()) key off its existence, and
      // the controller/laser runtime below is shared with the minimap.
      if (VR_SCENE_RING_ENABLED) _populateVrRingItems();

      // Controller pose comes from three.js's own WebXR controller-space
      // tracking, a mechanism entirely separate from the gamepad.buttons
      // polling in _pollVrInputSources.
      vrController1 = renderer.xr.getController(0);
      vrController2 = renderer.xr.getController(1);
      [vrController1, vrController2].forEach((controller) => {
        controller.userData.ringHandedness = null;
        controller.addEventListener('connected', _onRingControllerConnected);
        controller.addEventListener('disconnected', _onRingControllerDisconnected);
      });
      vrControllerLaser1 = _buildLaserLine();
      vrControllerLaser2 = _buildLaserLine();
      vrController1.add(vrControllerLaser1);
      vrController2.add(vrControllerLaser2);
      threeScene.add(vrController1, vrController2);

      // v2.20.2: hit-point indicators for the minimap's expanded mode (see
      // _updateVrSceneRing). Added directly to threeScene, not as controller
      // children, because their position is set every frame from the
      // raycast's world-space intersection point.
      vrLaserHitDotTexture = _buildLaserHitDotTexture();
      vrLaserHitDot1 = _buildLaserHitDot();
      vrLaserHitDot2 = _buildLaserHitDot();
      threeScene.add(vrLaserHitDot1, vrLaserHitDot2);

      const fadeMat = new THREE.MeshBasicMaterial({
        color: 0x000000, transparent: true, opacity: 0, depthTest: false, depthWrite: false
      });
      vrRingFadeMesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), fadeMat);
      vrRingFadeMesh.position.set(0, 0, -0.3);
      vrRingFadeMesh.renderOrder = 1000;
      vrRingFadeMesh.visible = false;
      camera.add(vrRingFadeMesh);

      vrRingFadeState = 'idle';
      vrRingFadeAlpha = 0;
      vrRingPendingSceneIdx = -1;
      vrRingDebug.hoveredLeft = '-';
      vrRingDebug.hoveredRight = '-';
      vrRingDebug.selectedName = '-';
      console.log('[VR Ring]', 'ring created', vrRingItems.length, 'items');
    } catch (err) {
      // A ring failure must never take the VR session, HUD or A/X/B/Y
      // controls down — drop just the (possibly partially built) ring layer
      // and carry on with the base VR runtime.
      const msg = (err && err.message) ? err.message : String(err);
      console.error('[VR Ring]', 'creation failed — continuing without ring:', err);
      vrRingDebug.lastError = 'create: ' + msg;
      try { _disposeVrSceneRing(); } catch (e2) { /* partially built — ignore */ }
      _renderVrDebugLog('ring creation failed: ' + msg);
    }
  }

  function _disposeVrSceneRing() {
    _disposeVrRingSprites();
    if (vrRingGroup) { threeScene.remove(vrRingGroup); vrRingGroup = null; }
    [vrControllerLaser1, vrControllerLaser2].forEach((laser) => {
      if (!laser) return;
      laser.geometry.dispose();
      laser.material.dispose();
    });
    vrControllerLaser1 = null; vrControllerLaser2 = null;
    // v2.20.2: hit-dot sprites share THREE.Sprite's internal default
    // geometry (never a per-instance one — see _disposeVrRingSprites()'s
    // identical convention for the ring item sprites above), so only the
    // material is disposed here; the texture is disposed once, separately.
    [vrLaserHitDot1, vrLaserHitDot2].forEach((dot) => {
      if (!dot) return;
      if (dot.parent) dot.parent.remove(dot);
      dot.material.dispose();
    });
    vrLaserHitDot1 = null; vrLaserHitDot2 = null;
    if (vrLaserHitDotTexture) { vrLaserHitDotTexture.dispose(); vrLaserHitDotTexture = null; }
    [vrController1, vrController2].forEach((controller) => {
      if (!controller) return;
      controller.removeEventListener('connected', _onRingControllerConnected);
      controller.removeEventListener('disconnected', _onRingControllerDisconnected);
      controller.userData.ringHandedness = null;
      threeScene.remove(controller);
    });
    vrController1 = null; vrController2 = null;
    if (vrRingFadeMesh) {
      if (vrRingFadeMesh.parent) vrRingFadeMesh.parent.remove(vrRingFadeMesh);
      vrRingFadeMesh.geometry.dispose();
      vrRingFadeMesh.material.dispose();
      vrRingFadeMesh = null;
    }
    vrRingFadeState = 'idle';
    vrRingFadeAlpha = 0;
    vrRingPendingSceneIdx = -1;
    vrRingFadeSphereRef = null;
    vrRingFadeLoadFrames = 0;
    _resetVrRingTriggerState();
    vrRingDebug.hoveredLeft = '-';
    vrRingDebug.hoveredRight = '-';
    vrRingDebug.selectedName = '-';
    // vrRingDebug.lastError is intentionally kept so a failure stays
    // readable on the on-screen VR Debug Log after the session ends.
  }

  function _setRingItemHighlight(record, active) {
    record.mesh.material.map = active ? record.hoverTexture : record.normalTexture;
    record.mesh.material.needsUpdate = true;
    const scale = active ? record.baseScale * 1.12 : record.baseScale;
    record.mesh.scale.set(scale, scale, 1);
  }

  // Per-hand hover bookkeeping. An item stays highlighted while EITHER hand
  // hovers it; un-highlighting only happens once neither hand points at it.
  function _updateRingHandHover(hand, record) {
    if (vrRingHovered[hand] === record) return;
    const prev = vrRingHovered[hand];
    const otherHand = hand === 'left' ? 'right' : 'left';
    vrRingHovered[hand] = record;
    if (prev && vrRingHovered[otherHand] !== prev) _setRingItemHighlight(prev, false);
    if (record) _setRingItemHighlight(record, true);
    vrRingDebug[hand === 'left' ? 'hoveredLeft' : 'hoveredRight'] = record ? record.name : '-';
  }

  // v2.24 (B5-2): the target is resolved HERE, not when the item was built.
  // A ring item can outlive the scene it points at (a delete during the same
  // VR session cascades the link away, but the sprite for it may still be
  // hovered in the frame that follows), and a scene index captured at build
  // time would by then address a different scene or none at all. A target
  // that no longer resolves is a silent no-op: no navigation and, crucially,
  // no fade — starting one would black the view out for a jump that is never
  // going to happen. Returns whether a fade was actually started.
  function _selectVrRingItem(record) {
    if (vrRingFadeState !== 'idle') return false;
    const idx = scenes.findIndex(s => s.id === record.targetSceneId);
    if (idx < 0) {
      vrRingDebug.lastError = 'select: target scene gone ' + record.targetSceneId;
      console.warn('[VR Ring]', 'target scene gone', record.targetSceneId);
      return false;
    }
    if (idx === currentIdx) return false; // already there
    vrRingPendingSceneIdx = idx;
    vrRingDebug.selectedName = record.name;
    console.log('[VR Ring]', 'selected', record.name, 'sceneIdx', idx);
    vrRingFadeState = 'out';
    return true;
  }

  // Fade Out -> Texture Load -> Fade In, driven once per frame from
  // _updateVrSceneRing(). The existing VR Runtime (renderLoop/vrFrame,
  // enterVr/onVrSessionEnd, camera-forward HUD) is not modified to support
  // this — the fade plane is a child of `camera` created/disposed only by
  // this feature, and "Texture Load" completion is detected by watching
  // the existing `sphere` variable for the reassignment buildSphere()
  // already performs, with no changes to loadPanorama/buildSphere/switchToScene.
  function _updateVrRingFade() {
    if (vrRingFadeState === 'idle') return;
    // Defensive: a fade state machine running without its plane (partial
    // dispose) must self-reset instead of blocking selection forever.
    if (!vrRingFadeMesh) { vrRingFadeState = 'idle'; return; }

    if (vrRingFadeState === 'out') {
      vrRingFadeMesh.visible = true;
      vrRingFadeAlpha = Math.min(1, vrRingFadeAlpha + VR_RING_FADE_STEP);
      vrRingFadeMesh.material.opacity = vrRingFadeAlpha;
      if (vrRingFadeAlpha >= 1) {
        const idx = vrRingPendingSceneIdx;
        vrRingPendingSceneIdx = -1;
        vrRingFadeSphereRef = sphere;
        vrRingFadeLoadFrames = 0;
        // Every failure below (invalid index, switchToScene throwing) falls
        // through to 'in' instead of 'loading', so the black plane can never
        // be left covering the view; on failure the current scene is kept.
        let switched = false;
        // v2.20: captured before switchToScene() so the fade-in completion
        // below (several frames later) knows whether to fully rebuild the
        // minimap (floor changed) or just refresh its current-position
        // highlight (same floor) — switchToScene()/_doSwitchToScene()
        // already auto-syncs activeFloorplanId, this only observes it.
        const floorBefore = activeFloorplanId;
        if (idx >= 0 && idx < scenes.length) {
          try {
            switchToScene(idx);
            switched = true;
          } catch (err) {
            const msg = (err && err.message) ? err.message : String(err);
            console.error('[VR Ring]', 'switchToScene failed', err);
            vrRingDebug.lastError = 'switch: ' + msg;
          }
        } else {
          vrRingDebug.lastError = 'switch: invalid sceneIdx ' + idx;
        }
        if (switched) vrMinimapPendingFloorChange = activeFloorplanId !== floorBefore;
        vrRingFadeState = switched ? 'loading' : 'in';
      }
      return;
    }

    if (vrRingFadeState === 'loading') {
      // Screen stays fully black (opacity already 1) until buildSphere()
      // has swapped `sphere` for the newly loaded texture. The frame-count
      // safety valve (~5s) forces the fade-in even if the texture load
      // errors out or stalls — the previous panorama is still on `sphere`,
      // so a failed switch fades back into the original scene rather than
      // leaving the wearer staring at black.
      vrRingFadeLoadFrames++;
      if (sphere !== vrRingFadeSphereRef || vrRingFadeLoadFrames > VR_RING_FADE_TIMEOUT_FRAMES) {
        _vrShowHud();
        vrRingFadeState = 'in';
      }
      return;
    }

    // vrRingFadeState === 'in'
    vrRingFadeAlpha = Math.max(0, vrRingFadeAlpha - VR_RING_FADE_STEP);
    vrRingFadeMesh.material.opacity = vrRingFadeAlpha;
    if (vrRingFadeAlpha <= 0) {
      vrRingFadeMesh.visible = false;
      vrRingFadeState = 'idle';
      _rebuildVrRing();
      // v2.20: minimap update on the same fade-completion hook Scene Ring
      // uses — full rebuild only when the floor actually changed, otherwise
      // just a lightweight current-position redraw (design requirement:
      // rebuild the FloorMap/marker list only on floor change). v2.20.1:
      // any fade completing while the expanded minimap is open also
      // returns it to compact — covers both a successful marker jump and,
      // as a safety net, a floor-nav stick-click firing while expanded was
      // still showing a now-stale floor.
      if (vrMinimapMode === 'expanded') {
        _setVrMinimapMode('compact', vrMinimapPendingFloorChange ? 'floor-switch' : 'scene-switch');
      }
      if (vrMinimapPendingFloorChange) _rebuildVrMinimapForFloor();
      else _drawVrMinimap();
      vrMinimapPendingFloorChange = false;
    }
  }

  // ------------------------------------------------------------
  // VR Floor Navigation (v2.19)
  // ------------------------------------------------------------
  // Floors are existing FloorMap floor plans (projectState.floorplans); a
  // floor's scene set/order mirrors exactly what _getNavOrder() already
  // uses for the active floorplan (markers on that floorplan, sorted by
  // marker.order). nextScene()/prevScene() (Right A/Left X) and Scene Ring
  // (_populateVrRingItems) are BOTH already routed through _getNavOrder()
  // and the shared activeFloorplanId, and _doSwitchToScene() already
  // auto-syncs activeFloorplanId to the current scene's floor on every
  // switchToScene() call (marker lookup, falling back to scene.floorplanId)
  // — in VR and out. So once a floor move lands on a scene belonging to the
  // target floor, A/X and Scene Ring are automatically re-scoped to that
  // floor with no changes to either. The helpers below duplicate
  // _getNavOrder()'s marker-based lookup read-only, because _getNavOrder()
  // can only report on the CURRENTLY active floorplan and floor navigation
  // needs to inspect floors that are not currently active (e.g. to find the
  // next non-empty floor, or its first scene).

  function _vrFloorSceneIndices(floorplanId) {
    const fpMarkers = projectState.markers
      .filter(m => m.floorplanId === floorplanId)
      .sort((a, b) => (a.order || 999) - (b.order || 999));
    return fpMarkers.map(m => scenes.findIndex(s => s.id === m.sceneId)).filter(i => i >= 0);
  }

  // Floors with zero valid scenes are excluded from floor navigation
  // entirely, in the existing projectState.floorplans array order (upload
  // order — the only order that exists; no floor-number field, no reorder
  // UI, so there is nothing to string-sort).
  function _vrValidFloorplans() {
    return projectState.floorplans.filter(fp => _vrFloorSceneIndices(fp.id).length > 0);
  }

  // Mirrors the marker-then-scene.floorplanId fallback _doSwitchToScene()
  // already uses to keep activeFloorplanId in sync, for the case where
  // activeFloorplanId is null, stale, or points at a now-invalid floor.
  function _vrResolveCurrentFloorId(validFloors) {
    if (activeFloorplanId && validFloors.some(fp => fp.id === activeFloorplanId)) return activeFloorplanId;
    const s = (currentIdx >= 0 && scenes[currentIdx]) ? scenes[currentIdx] : null;
    if (!s) return null;
    const markerForScene = projectState.markers.find(m => m.sceneId === s.id);
    const fallbackId = markerForScene?.floorplanId || s.floorplanId || null;
    return (fallbackId && validFloors.some(fp => fp.id === fallbackId)) ? fallbackId : null;
  }

  // Priority: the scene last viewed on that floor this VR session, else the
  // floor's nav-order first scene. Falls back past a stale remembered index
  // (e.g. a marker was moved to a different floor mid-session) instead of
  // trusting it blindly.
  function _vrTargetSceneForFloor(floorplanId) {
    const last = vrFloorLastScene.get(floorplanId);
    if (last != null && last >= 0 && last < scenes.length && isSceneOnFloorplan(scenes[last], floorplanId)) {
      return last;
    }
    const indices = _vrFloorSceneIndices(floorplanId);
    return indices.length ? indices[0] : null;
  }

  // Small read-only summary for the HUD (current-floor line + Debug detail).
  // Returns null when floor navigation has nothing to show (0 or 1 valid
  // floors) — HUD callers use this to stay silent on single-floor projects.
  function _vrFloorHudInfo() {
    const floors = _vrValidFloorplans();
    if (floors.length < 2) return null;
    const curId = _vrResolveCurrentFloorId(floors);
    const idx = curId ? floors.findIndex(fp => fp.id === curId) : -1;
    if (idx < 0) return null;
    const fp = floors[idx];
    return {
      id: fp.id,
      name: fp.name || `Floor ${idx + 1}`,
      index: idx + 1,
      total: floors.length,
      sceneCount: _vrFloorSceneIndices(fp.id).length
    };
  }

  function _vrResetFloorNavState() {
    vrFloorStick.left.pressed = false;
    vrFloorStick.left.armed = false;
    vrFloorStick.right.pressed = false;
    vrFloorStick.right.armed = false;
    vrFloorLastScene = new Map();
    vrFloorDebug.lastAction = '-';
    vrFloorDebug.lastError = '-';
  }

  // direction: -1 (left stick-click → one floor down) | +1 (right
  // stick-click → one floor up). No cycling: past the top/bottom floor is a
  // no-op. Reuses the exact same Fade Out -> switchToScene -> Fade In state
  // machine Scene Ring selection uses (vrRingFadeState/vrRingPendingSceneIdx
  // /_updateVrRingFade), so fade behavior, the failure-falls-through-to-'in'
  // guarantee, and the post-fade _rebuildVrRing() call (which re-scopes the
  // ring to the new activeFloorplanId) are unmodified and shared between
  // the two features — nothing here duplicates or re-implements that state
  // machine, it only feeds it a target scene index.
  function _vrGoFloor(direction) {
    if (!vrRingGroup) return; // no ring/fade infra built (<=1 scene) — nothing to navigate
    try {
      if (vrRingFadeState !== 'idle') { vrFloorDebug.lastError = 'busy: fade in progress'; return; }
      const floors = _vrValidFloorplans();
      if (floors.length < 2) { vrFloorDebug.lastAction = 'no-op (single floor)'; return; }
      const curId = _vrResolveCurrentFloorId(floors);
      if (!curId) { vrFloorDebug.lastError = 'current floor unresolved'; return; }
      const curIdx = floors.findIndex(fp => fp.id === curId);
      const targetIdx = curIdx + direction;
      if (targetIdx < 0 || targetIdx >= floors.length) {
        vrFloorDebug.lastAction = (direction < 0 ? 'down' : 'up') + ' blocked (edge floor)';
        return;
      }
      const targetFloor = floors[targetIdx];
      const targetSceneIdx = _vrTargetSceneForFloor(targetFloor.id);
      if (targetSceneIdx == null) {
        vrFloorDebug.lastError = 'no target scene on floor ' + (targetFloor.name || targetFloor.id);
        return;
      }
      vrFloorLastScene.set(curId, currentIdx);
      vrFloorDebug.lastAction = (direction < 0 ? 'down -> ' : 'up -> ') + (targetFloor.name || targetFloor.id);
      vrFloorDebug.lastError = '-';
      console.log('[VR Floor]', vrFloorDebug.lastAction);
      // Safely reset hover/selected/Trigger-arm for the floor change, same
      // as the Ring visibility toggle does when re-enabling.
      vrRingDebug.selectedName = '-';
      _resetVrRingTriggerState();
      vrRingPendingSceneIdx = targetSceneIdx;
      vrRingFadeState = 'out';
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err);
      console.error('[VR Floor]', 'floor navigation failed:', err);
      vrFloorDebug.lastError = msg;
    }
  }

  // ------------------------------------------------------------
  // VR Minimap Navigation (v2.20)
  // ------------------------------------------------------------
  // Second camera-parented CanvasTexture panel (same construction as the
  // main HUD) showing the current floor's FloorMap image + markers. See the
  // state block above for the overall design notes.

  let vrMinimapImageArea = null; // { dx, dy, dw, dh } in minimap-canvas pixels, from the same letterbox-fit math renderFloormapCanvas() uses

  // `isCurrent` is passed in rather than read from the marker record — the
  // record is cached at floor-rebuild time, but currentIdx can change on
  // every A/X press without a floor change (no rebuild), so "which marker
  // is the current position" must always be resolved live against the
  // live currentIdx, never trusted from a stale cached flag. `expanded`
  // only scales the drawn radii up for the bigger panel — the underlying
  // px/py positions are identical in both modes (same shared canvas/fit).
  function _drawMinimapMarkerDot(ctx, m, isCurrent, hovered, expanded) {
    const baseR = isCurrent ? (expanded ? 20 : 12) : (expanded ? 11 : 6);
    const r = hovered ? baseR + (expanded ? 7 : 4) : baseR;
    if (isCurrent) {
      // Double-ring emphasis for "you are here" (design: bigger + bright
      // outline + double circle, in place of a per-frame pulse animation).
      ctx.beginPath();
      ctx.arc(m.px, m.py, r + (expanded ? 9 : 6), 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.lineWidth = expanded ? 3 : 2;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(m.px, m.py, r, 0, Math.PI * 2);
    ctx.fillStyle = isCurrent ? '#4f7cff' : (hovered ? '#ffd166' : 'rgba(160, 160, 160, 0.85)');
    ctx.fill();
    ctx.strokeStyle = isCurrent ? '#ffffff' : 'rgba(255, 255, 255, 0.4)';
    ctx.lineWidth = isCurrent ? 2.5 : 1.5;
    ctx.stroke();
  }

  // Redraws the minimap canvas from already-cached state (vrMinimapMarkers,
  // vrMinimapImageArea, hover) for whichever mode is currently active.
  // Never rebuilds the marker list or reloads the image itself — only
  // _rebuildVrMinimapForFloor() does that. Called on hover change, scene
  // change, floor change and mode change, not unconditionally every frame.
  function _drawVrMinimap() {
    if (!vrMinimapCtx) return;
    const ctx = vrMinimapCtx, S = VR_MINIMAP_CANVAS_SIZE;
    const expanded = vrMinimapMode === 'expanded';
    const panelHovered = vrMinimapCompactHovered.left || vrMinimapCompactHovered.right;
    ctx.clearRect(0, 0, S, S);

    ctx.fillStyle = 'rgba(13, 18, 28, 0.9)';
    ctx.strokeStyle = (!expanded && panelHovered) ? 'rgba(255, 209, 102, 0.9)' : 'rgba(120, 170, 255, 0.6)';
    ctx.lineWidth = (!expanded && panelHovered) ? 6 : 3;
    const r = 20;
    ctx.beginPath();
    ctx.moveTo(r, 0); ctx.lineTo(S - r, 0); ctx.arcTo(S, 0, S, r, r);
    ctx.lineTo(S, S - r); ctx.arcTo(S, S, S - r, S, r);
    ctx.lineTo(r, S); ctx.arcTo(0, S, 0, S - r, r);
    ctx.lineTo(0, r); ctx.arcTo(0, 0, r, 0, r);
    ctx.closePath(); ctx.fill(); ctx.stroke();

    ctx.font = `bold ${expanded ? 30 : 22}px system-ui, sans-serif`;
    ctx.fillStyle = '#9fd8c8';
    ctx.textAlign = 'center';
    const titleMax = expanded ? 20 : 16;
    let title = vrMinimapDebug.floorName === '-' ? 'FloorMap' : vrMinimapDebug.floorName;
    if (title.length > titleMax) title = title.slice(0, titleMax - 1) + '…';
    ctx.fillText(title, S / 2, expanded ? 42 : 30);

    if (!vrMinimapDebug.imageLoaded || !vrMinimapImageArea) {
      ctx.font = `${expanded ? 26 : 18}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(190, 190, 190, 0.7)';
      ctx.fillText('FloorMapなし', S / 2, S / 2);
      if (vrMinimapTexture) vrMinimapTexture.needsUpdate = true;
      return;
    }

    const fpId = _vrResolveCurrentFloorId(projectState.floorplans);
    const fp = fpId ? projectState.floorplans.find(f => f.id === fpId) : null;
    const { dx, dy, dw, dh } = vrMinimapImageArea;
    if (fp && fp.imgEl) {
      try { ctx.drawImage(fp.imgEl, dx, dy, dw, dh); } catch (err) { /* image draw failed — background/markers still render below */ }
    }

    // "Current position" is resolved live against currentIdx on every draw
    // (not from a cached flag) so an A/X move that doesn't trigger a floor
    // rebuild still highlights the right marker. Per-marker hover only
    // applies in expanded mode — compact mode never hovers individual
    // markers (whole-panel hover only, drawn via the border glow above).
    const hoveredIds = expanded
      ? new Set([vrMinimapHovered.left && vrMinimapHovered.left.id, vrMinimapHovered.right && vrMinimapHovered.right.id].filter(Boolean))
      : new Set();
    vrMinimapMarkers.filter(m => m.sceneIdx !== currentIdx).forEach(m => _drawMinimapMarkerDot(ctx, m, false, hoveredIds.has(m.id), expanded));
    const curMarker = vrMinimapMarkers.find(m => m.sceneIdx === currentIdx);
    if (curMarker) _drawMinimapMarkerDot(ctx, curMarker, true, hoveredIds.has(curMarker.id), expanded);
    vrMinimapCurrentMarkerId = curMarker ? curMarker.id : null;
    vrMinimapDebug.currentMarkerId = curMarker ? curMarker.id : '-';

    if (expanded) {
      const hoveredRecord = vrMinimapHovered.left || vrMinimapHovered.right;
      if (hoveredRecord) {
        let label = hoveredRecord.name;
        if (label.length > 22) label = label.slice(0, 21) + '…';
        ctx.font = 'bold 26px system-ui, sans-serif';
        ctx.fillStyle = '#eaf1ff';
        ctx.textAlign = 'center';
        ctx.fillText(label, S / 2, S - 40);
        ctx.font = '18px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(210, 225, 255, 0.7)';
        ctx.fillText('Triggerで移動', S / 2, S - 14);
      } else {
        ctx.font = '18px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(190, 190, 190, 0.6)';
        ctx.textAlign = 'center';
        ctx.fillText('マーカー以外でTrigger: 閉じる', S / 2, S - 14);
      }
    } else if (panelHovered) {
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillStyle = '#ffd166';
      ctx.textAlign = 'center';
      ctx.fillText('Triggerで拡大', S / 2, S - 14);
    }

    if (vrMinimapTexture) vrMinimapTexture.needsUpdate = true;
  }

  // Full rebuild: resolves the current floor (reusing the same helper VR
  // Floor Navigation uses, passing ALL floorplans rather than just
  // nav-"valid" ones — a floor with a FloorMap image but zero markers is
  // still worth displaying here even though it's excluded from floor-nav
  // targets), reloads the floor image if needed, and recomputes the
  // per-floor marker list with the exact letterbox-fit math
  // renderFloormapCanvas() uses (scoped to this canvas's own dimensions).
  // Only called on VR start and on floor change — never per-frame, never
  // per-scene-switch (see _drawVrMinimap for the lightweight path).
  function _rebuildVrMinimapForFloor() {
    if (!vrMinimapCanvas) return;
    try {
      vrMinimapMarkers = [];
      vrMinimapCurrentMarkerId = null;
      vrMinimapImageArea = null;
      vrMinimapHovered.left = null;
      vrMinimapHovered.right = null;
      vrMinimapDebug.hoveredLeft = '-';
      vrMinimapDebug.hoveredRight = '-';

      const fpId = _vrResolveCurrentFloorId(projectState.floorplans);
      const fp = fpId ? projectState.floorplans.find(f => f.id === fpId) : null;
      vrMinimapDebug.floorName = fp ? (fp.name || fpId) : '-';

      if (!fp || !fp.imgEl) {
        vrMinimapDebug.imageLoaded = false;
        vrMinimapDebug.imageBounds = '-';
        vrMinimapDebug.markerCount = 0;
        vrMinimapDebug.currentMarkerId = '-';
        _drawVrMinimap();
        return;
      }

      const img = fp.imgEl;
      if (!img.complete || !img.naturalWidth) {
        vrMinimapDebug.imageLoaded = false;
        vrMinimapDebug.imageBounds = '-';
        // Adds a listener rather than assigning img.onload — the normal 2D
        // FloorMap panel already owns that property (renderFloormapCanvas);
        // this must never clobber it.
        img.addEventListener('load', () => {
          if (fpId === _vrResolveCurrentFloorId(projectState.floorplans)) _rebuildVrMinimapForFloor();
        }, { once: true });
        _drawVrMinimap();
        return;
      }
      vrMinimapDebug.imageLoaded = true;

      const areaW = VR_MINIMAP_CANVAS_SIZE - VR_MINIMAP_MARGIN * 2;
      const areaH = VR_MINIMAP_CANVAS_SIZE - VR_MINIMAP_TITLE_H - VR_MINIMAP_MARGIN * 2;
      const ia = img.naturalWidth / img.naturalHeight;
      const ca = areaW / areaH;
      let dw, dh, dx, dy;
      if (ia > ca) { dw = areaW; dh = areaW / ia; dx = VR_MINIMAP_MARGIN; dy = VR_MINIMAP_TITLE_H + VR_MINIMAP_MARGIN + (areaH - dh) / 2; }
      else         { dh = areaH; dw = areaH * ia; dy = VR_MINIMAP_TITLE_H + VR_MINIMAP_MARGIN; dx = VR_MINIMAP_MARGIN + (areaW - dw) / 2; }
      vrMinimapImageArea = { dx, dy, dw, dh };
      vrMinimapDebug.imageBounds = `${Math.round(dw)}x${Math.round(dh)}@${Math.round(dx)},${Math.round(dy)}`;

      // "Current position" is NOT baked into these records — _drawVrMinimap()
      // resolves it live against currentIdx every time it draws, so it
      // stays correct across A/X moves that don't trigger a rebuild.
      const list = [];
      projectState.markers
        .filter(m => m.floorplanId === fpId)
        .forEach((m) => {
          const sceneIdx = scenes.findIndex(s => s.id === m.sceneId);
          if (sceneIdx < 0) return; // marker references a missing/deleted scene — skip just this marker
          const scn = scenes[sceneIdx];
          const safeName = String(scn.name || scn.title || `Scene ${sceneIdx + 1}`);
          list.push({
            id: m.id, sceneIdx, name: safeName,
            px: dx + m.x * dw, py: dy + m.y * dh
          });
        });
      vrMinimapMarkers = list;
      vrMinimapDebug.markerCount = list.length;
      _drawVrMinimap();
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err);
      console.error('[VR Minimap]', 'rebuild failed:', err);
      vrMinimapDebug.lastError = 'rebuild: ' + msg;
      vrMinimapMarkers = [];
      vrMinimapCurrentMarkerId = null;
      try { _drawVrMinimap(); } catch (e2) { /* canvas itself is broken — nothing more to do safely */ }
    }
  }

  // Expanded-mode per-marker hover.
  function _updateMinimapHandHover(hand, record) {
    if (vrMinimapHovered[hand] === record) return;
    vrMinimapHovered[hand] = record;
    vrMinimapDebug[hand === 'left' ? 'hoveredLeft' : 'hoveredRight'] = record ? record.name : '-';
    _drawVrMinimap();
  }

  // Compact-mode whole-panel hover (no individual markers) — hit or miss,
  // used only to show the "Triggerで拡大" hover glow.
  function _updateMinimapCompactHover(hand, hit) {
    if (vrMinimapCompactHovered[hand] === hit) return;
    vrMinimapCompactHovered[hand] = hit;
    vrMinimapDebug[hand === 'left' ? 'compactHoverLeft' : 'compactHoverRight'] = hit;
    _drawVrMinimap();
  }

  // Mirrors _selectVrRingItem/_vrGoFloor's reuse of the shared Fade Out ->
  // switchToScene -> Fade In state machine. Guards against re-triggering a
  // fade to the scene already being viewed (design requirement: selecting
  // the current-position marker must not cause a re-transition). Clears
  // hover immediately so the about-to-close expanded panel doesn't keep
  // showing a stale hovered marker while the fade plays out.
  function _selectVrMinimapMarker(record) {
    if (vrRingFadeState !== 'idle') return;
    if (record.sceneIdx === currentIdx) { vrMinimapDebug.lastAction = 'no-op (already current scene)'; return; }
    vrMinimapDebug.lastAction = 'jump -> ' + record.name;
    vrMinimapDebug.lastError = '-';
    console.log('[VR Minimap]', 'selected', record.name, 'sceneIdx', record.sceneIdx);
    vrMinimapHovered.left = null;
    vrMinimapHovered.right = null;
    vrMinimapDebug.hoveredLeft = '-';
    vrMinimapDebug.hoveredRight = '-';
    vrRingPendingSceneIdx = record.sceneIdx;
    vrRingFadeState = 'out';
  }

  function _createVrMinimap() {
    if (vrMinimapMesh || !camera) return;
    try {
      vrMinimapCanvas = document.createElement('canvas');
      vrMinimapCanvas.width = VR_MINIMAP_CANVAS_SIZE; vrMinimapCanvas.height = VR_MINIMAP_CANVAS_SIZE;
      vrMinimapCtx = vrMinimapCanvas.getContext('2d');
      vrMinimapTexture = new THREE.CanvasTexture(vrMinimapCanvas);
      vrMinimapTexture.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshBasicMaterial({
        map: vrMinimapTexture, transparent: true, opacity: 1,
        depthTest: false, side: THREE.DoubleSide
      });
      // Geometry is always built at the COMPACT size — expanded mode
      // enlarges it via mesh.scale (see _setVrMinimapMode), never by
      // disposing/recreating the geometry. Object3D.worldToLocal() already
      // undoes scale, so raycasting hit-testing always works in this same
      // base geometry space regardless of which mode is active (see the
      // hit-test code below).
      vrMinimapMesh = new THREE.Mesh(new THREE.PlaneGeometry(VR_MINIMAP_COMPACT_PLANE_SIZE, VR_MINIMAP_COMPACT_PLANE_SIZE), mat);
      vrMinimapMesh.renderOrder = 999;
      vrMinimapMode = 'compact';
      vrMinimapDebug.mode = 'compact';
      const p = VR_MINIMAP_COMPACT_POSITION;
      vrMinimapMesh.position.set(p.x, p.y, p.z);
      vrMinimapMesh.scale.set(1, 1, 1);
      camera.add(vrMinimapMesh);
      _rebuildVrMinimapForFloor();
      console.log('[VR Minimap]', 'created');
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err);
      console.error('[VR Minimap]', 'creation failed — continuing without minimap:', err);
      vrMinimapDebug.lastError = 'create: ' + msg;
      try { _disposeVrMinimap(); } catch (e2) { /* partially built — ignore */ }
    }
  }

  function _disposeVrMinimap() {
    if (vrMinimapMesh) {
      if (vrMinimapMesh.parent) vrMinimapMesh.parent.remove(vrMinimapMesh);
      vrMinimapMesh.geometry.dispose();
      vrMinimapMesh.material.dispose();
    }
    if (vrMinimapTexture) vrMinimapTexture.dispose();
    vrMinimapMesh = null; vrMinimapCanvas = null; vrMinimapCtx = null; vrMinimapTexture = null;
    vrMinimapMode = 'compact'; // v2.20.1: never leave a session in 'expanded'
    vrMinimapMarkers = [];
    vrMinimapCurrentMarkerId = null;
    vrMinimapImageArea = null;
    vrMinimapHovered.left = null;
    vrMinimapHovered.right = null;
    vrMinimapCompactHovered.left = false;
    vrMinimapCompactHovered.right = false;
    vrMinimapPendingFloorChange = false;
    vrMinimapDebug.mode = 'compact';
    vrMinimapDebug.floorName = '-';
    vrMinimapDebug.markerCount = 0;
    vrMinimapDebug.imageLoaded = false;
    vrMinimapDebug.imageBounds = '-';
    vrMinimapDebug.currentMarkerId = '-';
    vrMinimapDebug.hoveredLeft = '-';
    vrMinimapDebug.hoveredRight = '-';
    vrMinimapDebug.compactHoverLeft = false;
    vrMinimapDebug.compactHoverRight = false;
    vrMinimapDebug.rayHitLeft = false;
    vrMinimapDebug.rayHitRight = false;
    vrMinimapDebug.switching = false;
    vrMinimapDebug.ringSuspended = false;
    vrMinimapDebug.lastAction = '-';
    vrMinimapDebug.closeReason = '-';
    vrMinimapDebug.toggleSource = '-';
    vrMinimapDebug.menuArmed = false;
    vrMinimapDebug.laserVisible = false;
    vrMinimapDebug.laserHand = '-';
    vrMinimapDebug.laserHitX = null;
    vrMinimapDebug.laserHitY = null;
    vrMinimapMenuToggle.pressed = false;
    vrMinimapMenuToggle.armed = false;
    // lastError intentionally kept, same convention as vrRingDebug.lastError
    // (stays readable on the on-screen VR Debug Log after the session ends).
  }

  // Switches between 'compact' and 'expanded': repositions/rescales the
  // SAME mesh (never disposes/recreates geometry/material/texture),
  // clears both hover trackers (whole-panel and per-marker track different
  // things across the two modes, so stale hover must never carry over),
  // resets both lasers/hit-dots to their default (full-length, hidden)
  // state, and redraws. `source` — one of 'menu' | 'compact-trigger' |
  // 'background-close' | 'scene-switch' | 'floor-switch' — records what
  // caused this transition (Debug: "minimap toggle source" on open, "last
  // minimap close reason" on close).
  function _setVrMinimapMode(mode, source) {
    if (!vrMinimapMesh || vrMinimapMode === mode) return;
    vrMinimapMode = mode;
    vrMinimapDebug.mode = mode;
    vrMinimapDebug.toggleSource = source || '-';
    if (mode === 'expanded') {
      const p = VR_MINIMAP_EXPANDED_POSITION;
      vrMinimapMesh.position.set(p.x, p.y, p.z);
      const scale = VR_MINIMAP_EXPANDED_PLANE_SIZE / VR_MINIMAP_COMPACT_PLANE_SIZE;
      vrMinimapMesh.scale.set(scale, scale, 1);
      vrMinimapDebug.lastAction = 'expanded (' + (source || '-') + ')';
      vrMinimapDebug.closeReason = '-';
      console.log('[VR Minimap]', 'expanded', source);
    } else {
      const p = VR_MINIMAP_COMPACT_POSITION;
      vrMinimapMesh.position.set(p.x, p.y, p.z);
      vrMinimapMesh.scale.set(1, 1, 1);
      vrMinimapDebug.closeReason = source || '-';
      vrMinimapDebug.lastAction = 'closed (' + (source || '-') + ')';
      console.log('[VR Minimap]', 'closed to compact:', source);
    }
    vrMinimapHovered.left = null;
    vrMinimapHovered.right = null;
    vrMinimapCompactHovered.left = false;
    vrMinimapCompactHovered.right = false;
    vrMinimapDebug.hoveredLeft = '-';
    vrMinimapDebug.hoveredRight = '-';
    vrMinimapDebug.compactHoverLeft = false;
    vrMinimapDebug.compactHoverRight = false;
    // A mode transition always leaves both lasers/hit-dots in their default
    // (full-length, hidden) state — whichever mode is now active recomputes
    // them fresh next frame, so a stale shortened laser/hit-dot from
    // expanded can never linger after closing to compact.
    if (vrControllerLaser1) _setLaserLength(vrControllerLaser1, 8);
    if (vrControllerLaser2) _setLaserLength(vrControllerLaser2, 8);
    if (vrLaserHitDot1) vrLaserHitDot1.visible = false;
    if (vrLaserHitDot2) vrLaserHitDot2.visible = false;
    _drawVrMinimap();
  }

  // Per-frame ring raycast + per-hand hover + armed-Trigger-select, called
  // once from vrFrame() after renderer.render() (so controller matrixWorld
  // reflects this frame's freshly-updated pose). The whole body is guarded:
  // any failure inside the ring layer logs, disposes just the ring, and
  // leaves the XR animation loop / HUD / A/X/B/Y running.
  function _updateVrSceneRing() {
    if (!vrRingGroup) return;
    try {
      _updateVrRingFade();

      // v2.20.1: cached once per frame so raycasting and Trigger handling
      // below agree on the same mode even if a mode switch happens to fire
      // mid-frame (e.g. both hands pressing Trigger the same frame) — the
      // switch still only ever takes effect starting next frame.
      const minimapExpanded = vrMinimapMode === 'expanded';
      vrMinimapDebug.ringSuspended = minimapExpanded;

      // Fade中、Ring表示トグルOFF中、VR_SCENE_RING_ENABLEDがfalse、または
      // ミニマップ拡大表示中は、リングを非表示にしhover/選択を完全に止める
      // （要件: 「Ring非表示時はRing items、hover、Trigger選択をすべて無効化
      // する」。ミニマップ拡大中はScene Ring入力を完全に一時停止する）。
      // v2.20.2: レーザー自体はRingとは切り離した可視性を持つ — Scene Ring
      // が無効化されていてもミニマップexpanded中は表示する（実機フィード
      // バック: 「expanded中にController laserが見えず照準位置が分からな
      // い」への対応）。
      const fading = vrRingFadeState !== 'idle';
      const ringVisible = VR_SCENE_RING_ENABLED && vrRingItems.length > 0 && !fading && !minimapExpanded;
      vrRingGroup.visible = ringVisible;
      vrRingDebug.inputActive = ringVisible;
      const laserVisible = !fading && (ringVisible || minimapExpanded);
      if (vrControllerLaser1) vrControllerLaser1.visible = laserVisible;
      if (vrControllerLaser2) vrControllerLaser2.visible = laserVisible;
      if (vrLaserHitDot1 && !laserVisible) vrLaserHitDot1.visible = false;
      if (vrLaserHitDot2 && !laserVisible) vrLaserHitDot2.visible = false;
      vrMinimapDebug.laserVisible = laserVisible;

      vrMinimapDebug.switching = fading;

      // Sprite.raycast() reads raycaster.camera internally — leaving it
      // unset (or stale) throws every frame, which kills the XR animation
      // loop entirely (seen on Quest 3 as a freeze plus last-frame
      // reprojection covering only part of the view). The principled
      // source is the active XR camera (renderer.xr.getCamera(camera)),
      // which is only meaningful while a frame is actually being rendered
      // inside an XR session; resolving it is wrapped so a throw or a
      // falsy return can never propagate. Only Ring-sprite hover needs
      // this — the v2.20 minimap below is a Mesh (not a Sprite), whose
      // raycast() doesn't read raycaster.camera at all, so minimap hover
      // works even in a frame where the XR camera can't be resolved.
      let xrCam = null;
      try {
        xrCam = (renderer && renderer.xr && renderer.xr.getCamera) ? renderer.xr.getCamera(camera) : null;
      } catch (err) {
        xrCam = null;
      }
      if (xrCam) vrRaycaster.camera = xrCam;

      const ringHits = { left: null, right: null };
      const minimapMarkerHits = { left: null, right: null };  // expanded mode only
      const minimapPanelHits = { left: false, right: false }; // compact: whole-panel hit; expanded: hit-but-no-marker (used for the close fallback)
      // Per-hand raycast: each laser only feeds the hover slot of its own
      // handedness (resolved via the 'connected' event, see
      // _onRingControllerConnected). A controller with unknown handedness
      // contributes no hover and therefore can never select anything.
      const controllerRig = [
        { controller: vrController1, laser: vrControllerLaser1, hitDot: vrLaserHitDot1 },
        { controller: vrController2, laser: vrControllerLaser2, hitDot: vrLaserHitDot2 }
      ];
      controllerRig.forEach(({ controller, laser, hitDot }) => {
        if (!controller) return;
        const hand = controller.userData.ringHandedness;
        if (hand !== 'left' && hand !== 'right') return;
        vrRaycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
        vrRaycaster.ray.direction.set(0, 0, -1).transformDirection(controller.matrixWorld).normalize();

        if (ringVisible && xrCam) {
          const intersects = vrRaycaster.intersectObjects(vrRingGroup.children, false);
          ringHits[hand] = intersects.length
            ? (vrRingItems.find((h) => h.mesh === intersects[0].object) || null)
            : null;
        }

        // Minimap hover — independent of Ring visibility/fade state (design
        // requirement: minimap works even with Ring OFF). Hits the single
        // minimap plane; Object3D.worldToLocal() already undoes the mesh's
        // current scale, so the local-space hit point is always in the same
        // base (compact-size) geometry coordinates regardless of which mode
        // is active — the same VR_MINIMAP_COMPACT_PLANE_SIZE conversion
        // works unchanged for both. Compact mode only cares whether the ray
        // hit the panel at all (no per-marker distinction); expanded mode
        // additionally finds the nearest cached marker within
        // VR_MINIMAP_HIT_RADIUS — no per-marker 3D objects needed either way.
        // v2.20.2: while expanded, a real hit also shortens this hand's
        // laser to the intersection distance and shows its hit-dot there
        // (marker hits scale the dot up slightly) — a background hit with
        // no nearby marker still gets both, so aiming is legible even off
        // any marker (real Quest 3 feedback: "markerがない背景上でもrayの
        // 指示位置が分かるように"). Reset below to full-length/hidden
        // whenever this hand has no live expanded hit this frame.
        let hitThisHand = false;
        if (vrMinimapMesh) {
          try {
            const mmIntersects = vrRaycaster.intersectObject(vrMinimapMesh, false);
            const hit = mmIntersects.length > 0;
            vrMinimapDebug[hand === 'left' ? 'rayHitLeft' : 'rayHitRight'] = hit;
            if (!hit) {
              // no-op — panel/marker hover cleared below via the hit=false default
            } else if (!minimapExpanded) {
              minimapPanelHits[hand] = true;
            } else {
              const localPoint = vrMinimapMesh.worldToLocal(mmIntersects[0].point.clone());
              const cx = (localPoint.x / VR_MINIMAP_COMPACT_PLANE_SIZE + 0.5) * VR_MINIMAP_CANVAS_SIZE;
              const cy = (0.5 - localPoint.y / VR_MINIMAP_COMPACT_PLANE_SIZE) * VR_MINIMAP_CANVAS_SIZE;
              let closest = null, closestDist = VR_MINIMAP_HIT_RADIUS;
              vrMinimapMarkers.forEach((m) => {
                const d = Math.hypot(m.px - cx, m.py - cy);
                if (d <= closestDist) { closest = m; closestDist = d; }
              });
              minimapMarkerHits[hand] = closest;
              minimapPanelHits[hand] = true; // hit the panel even if no marker was close enough

              hitThisHand = true;
              if (laser) _setLaserLength(laser, mmIntersects[0].distance);
              if (hitDot) {
                hitDot.visible = laserVisible;
                hitDot.position.copy(mmIntersects[0].point);
                const dotScale = closest ? 0.075 : 0.05;
                hitDot.scale.set(dotScale, dotScale, 1);
              }
              vrMinimapDebug.laserHand = hand;
              vrMinimapDebug.laserHitX = Math.round(cx);
              vrMinimapDebug.laserHitY = Math.round(cy);
            }
          } catch (err) {
            vrMinimapDebug[hand === 'left' ? 'rayHitLeft' : 'rayHitRight'] = false;
          }
        }
        if (!hitThisHand) {
          if (laser) _setLaserLength(laser, 8);
          if (hitDot) hitDot.visible = false;
        }
      });

      if (ringVisible) {
        _updateRingHandHover('left', ringHits.left);
        _updateRingHandHover('right', ringHits.right);
      } else {
        _updateRingHandHover('left', null);
        _updateRingHandHover('right', null);
      }
      if (vrMinimapMesh) {
        if (minimapExpanded) {
          _updateMinimapHandHover('left', minimapMarkerHits.left);
          _updateMinimapHandHover('right', minimapMarkerHits.right);
        } else {
          _updateMinimapCompactHover('left', minimapPanelHits.left);
          _updateMinimapCompactHover('right', minimapPanelHits.right);
        }
      }

      // Trigger (button[0]) arm/press handling, keyed by handedness and
      // independent of the button-mapped polling in _pollVrInputSources —
      // Trigger is explicitly reserved/unused there. A hand starts un-armed
      // and only arms once seen with the trigger RELEASED, so the squeeze
      // that started the VR session can never select on the first frames;
      // every selection drops armed again, so re-selecting (including after
      // a fade, and after any minimap mode switch) always requires
      // release-then-press. State keeps updating during the fade so nothing
      // stale fires when it ends.
      //
      // Left Menu (button[12]) is polled here too, unconditionally. v2.20.2:
      // with Scene Ring suspended, it now toggles the minimap's
      // compact/expanded state instead of ring visibility (see
      // VR_SCENE_RING_ENABLED / _toggleVrMinimapModeViaMenu) — it is the
      // primary open/close control; compact-panel Trigger remains a
      // secondary way to expand. It only ever reads
      // source.gamepad.buttons[12] on the left hand; it does not touch the
      // Right A/Left X/Right B/Left Y polling in _pollVrInputSources.
      const session = renderer && renderer.xr && renderer.xr.getSession ? renderer.xr.getSession() : null;
      const sources = session && session.inputSources ? Array.from(session.inputSources) : [];
      // Floor stick-click (button[3]) edges this frame, collected per hand
      // so a same-frame double-press (both sticks clicked together) can be
      // detected and ignored below, instead of acting on whichever hand's
      // XRInputSource happens to iterate first.
      const floorStickEdge = { left: false, right: false };
      // v2.20.2: set when Left Menu actually changes the minimap mode this
      // frame — the Trigger handling below was computed against the mode
      // cached at the TOP of this function (minimapExpanded), which a
      // same-frame Menu toggle can make stale (e.g. Menu just closed
      // expanded->compact, but minimapMarkerHits was still populated from
      // this frame's earlier expanded-mode raycast and would otherwise fire
      // a scene jump the instant the panel closes). Left Menu and Trigger
      // are physically only ever both pressable on the SAME hand (left), so
      // this only ever suppresses that one hand's Trigger action for the
      // rest of this frame — satisfies "左Menu toggleとTrigger selectionが
      // 同一フレームで競合しない" without re-raycasting mid-frame.
      let minimapModeChangedByMenu = false;
      sources.forEach((source) => {
        const handedness = source.handedness;
        if (handedness !== 'left' && handedness !== 'right') return;
        const gamepad = source.gamepad;
        if (!gamepad || !gamepad.buttons) return;

        // v2.20.2: same armed/pressed edge-detection shape as
        // vrRingTrigger/vrFloorStick below — a held Menu button can never
        // repeat-toggle, and it only re-arms once observed released.
        if (handedness === 'left' && gamepad.buttons[12]) {
          const menuPressed = !!gamepad.buttons[12].pressed;
          if (!menuPressed) {
            vrMinimapMenuToggle.armed = true;
          } else if (vrMinimapMenuToggle.armed && !vrMinimapMenuToggle.pressed) {
            const modeBefore = vrMinimapMode;
            _toggleVrMinimapModeViaMenu();
            if (vrMinimapMode !== modeBefore) minimapModeChangedByMenu = true;
            vrMinimapMenuToggle.armed = false;
          }
          vrMinimapMenuToggle.pressed = menuPressed;
          vrMinimapDebug.menuArmed = vrMinimapMenuToggle.armed;
        }

        // Stick-click (button[3]) — VR floor navigation (v2.19). Confirmed
        // unused elsewhere in this file. Independent per-hand armed/pressed
        // state (vrFloorStick), same edge-detection shape as vrRingTrigger
        // below, but a separate button/state entirely — never touches
        // Trigger, Menu, or the Right A/Left X/Right B/Left Y polling in
        // _pollVrInputSources. Placed before the `if (!gamepad.buttons[0])
        // return;` below so it still runs even on a gamepad that happens to
        // lack a trigger entry.
        if (gamepad.buttons[3]) {
          const fst = vrFloorStick[handedness];
          const stickPressed = !!gamepad.buttons[3].pressed;
          if (!stickPressed) {
            // Observed released — from here on a fresh press may move a floor.
            fst.armed = true;
          } else if (fst.armed && !fst.pressed) {
            floorStickEdge[handedness] = true;
            fst.armed = false;
          }
          fst.pressed = stickPressed;
        }

        if (!gamepad.buttons[0]) return;
        const st = vrRingTrigger[handedness];
        const pressed = !!gamepad.buttons[0].pressed;
        if (!pressed) {
          // Observed released — from here on a fresh press may select.
          st.armed = true;
        } else if (st.armed && !st.pressed && !fading && !(handedness === 'left' && minimapModeChangedByMenu)) {
          // v2.20.1: exactly one Trigger action per hand per frame, chosen
          // by the mode cached at the top of this function —
          //   compact:  panel hover -> enter expanded; else Ring hover -> select.
          //   expanded: marker hover -> jump; else (panel or nothing) -> close
          //             to compact. Scene Ring never reacts while expanded
          //             (visible/hover are already forced off above).
          // One shared armed/pressed state the whole way through — no
          // parallel state, so nothing here can double-fire off one press.
          if (!minimapExpanded) {
            if (minimapPanelHits[handedness]) {
              _setVrMinimapMode('expanded', 'compact-trigger');
              st.armed = false;
            } else if (VR_SCENE_RING_ENABLED && vrRingHovered[handedness]) {
              _selectVrRingItem(vrRingHovered[handedness]);
              st.armed = false;
            }
          } else {
            if (minimapMarkerHits[handedness]) {
              _selectVrMinimapMarker(minimapMarkerHits[handedness]);
              st.armed = false;
            } else {
              _setVrMinimapMode('compact', 'background-close');
              st.armed = false;
            }
          }
        }
        st.pressed = pressed;
      });

      // Both stick-clicks edged in the same frame: act on neither (avoids
      // an ambiguous double floor move). Left alone → one floor down;
      // right alone → one floor up. _vrGoFloor no-ops safely on its own
      // (busy/edge-floor/single-floor), so no extra guard is needed here.
      if (floorStickEdge.left && floorStickEdge.right) {
        vrFloorDebug.lastAction = 'ignored (both stick-clicks same frame)';
      } else if (floorStickEdge.left) {
        _vrGoFloor(-1);
      } else if (floorStickEdge.right) {
        _vrGoFloor(1);
      }
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err);
      console.error('[VR Ring]', 'update failed — disposing ring:', err);
      vrRingDebug.lastError = 'update: ' + msg;
      try { _disposeVrSceneRing(); } catch (e2) { /* already broken — ignore */ }
      _renderVrDebugLog('ring update failed: ' + msg);
    }
  }

  function vrGoNextScene() {
    if (!inVrSession || !scenes.length) return;
    // Reuses the shared navigation order (marker.order on the active
    // floorplan → scene filter → plain scene order); currentIdx, scene
    // list, FloorMap and observerState all sync via switchToScene. The
    // VR-safe guards added in v2.13 (skip DOM fade / no resetView / keep
    // the XR animation loop instead of restarting rAF) still apply here.
    nextScene();
    vrDebug.nextCount++;
    console.log('[VR]', 'scene next', currentIdx);
    _vrShowHud();
    // A/X never changes floor (_getNavOrder() stays scoped to
    // activeFloorplanId), so only the current-position highlight needs a
    // lightweight redraw — no marker-list/image rebuild.
    _drawVrMinimap();
  }

  function vrGoPrevScene() {
    if (!inVrSession || !scenes.length) return;
    prevScene();
    vrDebug.prevCount++;
    console.log('[VR]', 'scene prev', currentIdx);
    _vrShowHud();
    _drawVrMinimap();
  }

  function vrToggleHud() {
    vrHudVisible = !vrHudVisible;
    vrDebug.hudCount++;
    console.log('[VR]', 'hud toggle', vrHudVisible);
    if (vrHudMesh) vrHudMesh.visible = vrHudVisible;
    if (vrHudVisible) _vrShowHud();
  }

  function vrToggleDebugDetail() {
    vrDebugDetailed = !vrDebugDetailed;
    vrDebug.debugCount++;
    console.log('[VR]', 'debug detail toggle', vrDebugDetailed);
    _vrShowHud();
  }

  // Quest Touch Plus mapping, as measured against WebXR-Sandbox
  // (merge commit 34e3d4cf5f1da9c1c7fe3181a67bbe78fdc26ee2):
  //   Right: trigger #0, grip #1, stick click #3, A #4, B #5
  //   Left:  trigger #0, grip #1, stick click #3, X #4, Y #5, menu #12
  // Only button[4] (A/X) and button[5] (B/Y) are used for the primary
  // actions below; trigger/grip/stick-click/menu/axes are intentionally
  // left unused in this PR.
  function _vrActionForButton(handedness, buttonIndex) {
    if (handedness === 'right') {
      if (buttonIndex === 4) return 'next';   // Right A
      if (buttonIndex === 5) return 'hud';    // Right B
    } else if (handedness === 'left') {
      if (buttonIndex === 4) return 'prev';   // Left X
      if (buttonIndex === 5) return 'debug';  // Left Y
    }
    return null;
  }

  function _vrRunAction(action, handedness, buttonIndex) {
    vrDebug.lastAction = `${handedness || 'unknown'} button[${buttonIndex}] ${action}`;
    console.log('[VR]', 'button edge', handedness, buttonIndex);
    const now = Date.now();
    if (now - vrLastInputAt < VR_INPUT_COOLDOWN_MS) return;
    vrLastInputAt = now;
    if (action === 'next') vrGoNextScene();
    else if (action === 'prev') vrGoPrevScene();
    else if (action === 'hud') vrToggleHud();
    else if (action === 'debug') vrToggleDebugDetail();
  }

  // v2.15: primary input path (WebXR-Sandbox verified). Polled once per
  // frame from vrFrame — no controller 'selectstart'/'squeezestart' event
  // listeners, which did not fire reliably on Meta Quest 3 hardware in
  // v2.13/v2.13.1 real-device testing. Reads session.inputSources directly
  // each frame and edge-detects gamepad.buttons[].pressed transitions.
  function _pollVrInputSources() {
    const session = renderer && renderer.xr && renderer.xr.getSession ? renderer.xr.getSession() : xrSession;
    const sources = session && session.inputSources ? Array.from(session.inputSources) : [];
    vrDebug.inputSourceCount = sources.length;
    vrDebug.left = null;
    vrDebug.right = null;

    for (const source of sources) {
      const handedness = source.handedness; // 'left' | 'right' | 'none' | undefined
      const gamepad = source.gamepad;
      if (!gamepad || !gamepad.buttons) continue;

      let prev = vrPrevButtonState.get(gamepad);
      if (!prev) { prev = []; vrPrevButtonState.set(gamepad, prev); }
      let pressedCount = 0;
      gamepad.buttons.forEach((button, idx) => {
        const nowPressed = !!(button && button.pressed);
        if (nowPressed) pressedCount++;
        const wasPressed = !!prev[idx];
        if (!wasPressed && nowPressed) {
          console.log('[VR]', 'input source', handedness, gamepad.buttons.length);
          const action = _vrActionForButton(handedness, idx);
          if (action) _vrRunAction(action, handedness, idx);
        }
        prev[idx] = nowPressed;
      });

      const summary = { hasGamepad: true, buttonsLength: gamepad.buttons.length, pressedCount };
      if (handedness === 'left') vrDebug.left = summary;
      else if (handedness === 'right') vrDebug.right = summary;
    }
  }

  function _vrResetInputState() {
    vrDebug.inputSourceCount = 0;
    vrDebug.left = null;
    vrDebug.right = null;
    vrDebug.lastAction = '-';
    vrDebug.nextCount = 0;
    vrDebug.prevCount = 0;
    vrDebug.hudCount = 0;
    vrDebug.debugCount = 0;
    vrDebugDetailed = false;
    vrLastInputAt = 0;
  }

  // ------------------------------------------------------------
  // On-screen (normal, non-VR) VR Debug Log
  // ------------------------------------------------------------
  // Quest Browser gives no practical access to devtools mid-session, so
  // input state is mirrored into a small panel on the regular 2D screen.
  // It stays populated after the VR session ends so results can be read
  // once the headset is off. Local-only; never sent anywhere, never saved
  // to JSON/ZIP.
  // v2.15.2 audit fields, kept separate from vrDebug (input state) so this
  // one block can be read as "is the render path itself alive" independent
  // of whether any controller input has occurred. See
  // docs/vr-render-path-audit.md and requirement 7 in the audit brief.
  const vrRenderDebug = {
    threeSceneUuid: '-',
    cameraUuid: '-',
    xrEnabled: false,
    animationLoopActive: false,
    normalRafActive: false,
    lastLoopAt: 0,
    frameCount: 0
  };

  function _renderVrDebugLog(statusLine) {
    if (!vrDebugLogEl) return;
    vrDebugLogEl.style.display = '';
    vrDebugLogEl.textContent =
`VR Debug:
${statusLine}
renderMode: ${renderMode}
threeScene uuid: ${vrRenderDebug.threeSceneUuid}
camera uuid: ${vrRenderDebug.cameraUuid}
renderer.xr.enabled: ${vrRenderDebug.xrEnabled}
animationLoop active: ${vrRenderDebug.animationLoopActive}
normalRAF active: ${vrRenderDebug.normalRafActive}
last vrFrame timestamp: ${vrRenderDebug.lastLoopAt}
vrFrame count: ${vrRenderDebug.frameCount}
inputSources: ${vrDebug.inputSourceCount}
left buttons: ${_vrButtonSummary('left')}
right buttons: ${_vrButtonSummary('right')}
last action: ${vrDebug.lastAction}
next:${vrDebug.nextCount} prev:${vrDebug.prevCount} hud:${vrDebug.hudCount} debug:${vrDebug.debugCount}
hud: ${vrHudMesh ? 'visible=' + vrHudVisible : '-'}
ring: ${vrRingGroup ? vrRingItems.length + ' items' : 'off'} / last ring error: ${vrRingDebug.lastError}`;
  }

  let _vrHudDebugFrameCount = 0;
  let _vrObsFrameCount = 0;
  let _vrDebugLogFrameCount = 0;
  // v2.16: per-frame VR work, called from the single renderLoop while
  // inVrSession is true. This is not a separate animation loop — the same
  // setAnimationLoop(renderLoop) installed at startRender() keeps running
  // through session start/end (WebXR-Sandbox runtime structure).
  function vrFrame() {
    vrRenderDebug.frameCount++;
    vrRenderDebug.lastLoopAt = Date.now();
    _pollVrInputSources();
    // Redraw the HUD canvas a few times a second so the live debug
    // counters/inputSources info stay current even without a button edge.
    if (vrHudCtx) {
      _vrHudDebugFrameCount = (_vrHudDebugFrameCount + 1) % 20;
      if (_vrHudDebugFrameCount === 0) _drawVrHud();
    }
    // Mirror the input state onto the normal-screen debug log a few times
    // a second so it stays current for anyone watching a mirrored display,
    // and is left in place once the session ends.
    _vrDebugLogFrameCount = (_vrDebugLogFrameCount + 1) % 30;
    if (_vrDebugLogFrameCount === 0) _renderVrDebugLog('VR session running');
    if (renderer && threeScene && camera) renderer.render(threeScene, camera);
    // v2.17: single additive call — controller matrixWorld reflects this
    // frame's pose only after render() has run its scene-graph update.
    _updateVrSceneRing();
    if (observerState.enabled && observerState.connected) {
      // Throttle: update Observer/FloorMap state every ~6 frames (~10/sec at 60fps)
      _vrObsFrameCount = (_vrObsFrameCount + 1) % 6;
      if (_vrObsFrameCount === 0) {
        // camera.matrixWorld holds HMD pose while a WebXR session is active;
        // forward (-Z) rotated into world space gives the look direction.
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
        const yawRad = Math.atan2(fwd.x, -fwd.z); // 0 = looking toward -Z (theta=0 equivalent)
        _observerFrameTick(((yawRad * 180 / Math.PI) + 360) % 360, fov);
      }
    }
  }

  function onVrSessionEnd() {
    inVrSession = false;
    renderMode = 'normal';
    xrSession = null;
    console.log('[VR]', 'session ended', JSON.parse(JSON.stringify(vrDebug)));
    // v2.16: no loop teardown / restart — the single setAnimationLoop keeps
    // running; three.js moves it back off the session's rAF automatically.
    // renderer.xr.enabled also stays true for the renderer's lifetime.
    vrRenderDebug.animationLoopActive = animLoopActive;
    vrRenderDebug.normalRafActive = animLoopActive;
    vrRenderDebug.xrEnabled = renderer ? renderer.xr.enabled : false;
    // Leave the on-screen log populated with the final state — this is the
    // only way to review input results once the headset is off.
    _renderVrDebugLog('session ended');
    _disposeVrHud();
    _disposeVrSceneRing();
    _disposeVrMinimap();
    vrHudVisible = true;
    _vrResetInputState();
    _vrResetFloorNavState();
    autoRotate = autoRotateWasOnBeforeVr;
    if (compareState.mode === 'single' && scenes.length) fitSingleCanvas();
    // clearAllAndShowUpload() during VR can't stop the loop itself (stopRender
    // is a no-op mid-session) — if the session ended with no scenes left,
    // stop it here instead of rendering an empty scene forever.
    if (!scenes.length) stopRender();
    observerState.connected = false;
    renderObserverPanel();
    updateVrBtn();
    showToast('VRモードを終了しました');
  }

  async function enterVr() {
    if (!vrBtn || vrBtn.disabled || inVrSession) return;
    if (!window.isSecureContext) { showToast('VR表示にはHTTPS環境が必要です'); return; }
    if (!navigator.xr) { showToast('このブラウザはVR表示に対応していません'); return; }
    if (compareState.mode !== 'single' || !renderer || !camera || !threeScene) {
      showToast('VRモードは通常表示のみ対応です');
      return;
    }
    if (previewActive) { showToast('プレビュー中はVRを開始できません'); return; }
    try {
      startRender(); // no-op when the loop is already running (normal case)
      vrHudVisible = true;
      _vrResetInputState();
      _vrResetFloorNavState();
      _createVrHud();
      _createVrSceneRing();
      _createVrMinimap();
      vrRenderDebug.threeSceneUuid = threeScene.uuid;
      vrRenderDebug.cameraUuid = camera.uuid;
      vrRenderDebug.frameCount = 0;
      vrRenderDebug.xrEnabled = renderer.xr.enabled;
      // v2.16: same optionalFeatures as three.js VRButton — the exact
      // session-start path the WebXR-Sandbox was verified with on Quest 3.
      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'layers']
      });
      xrSession = session;
      inVrSession = true;
      renderMode = 'vr';
      autoRotateWasOnBeforeVr = autoRotate;
      autoRotate = false;
      session.addEventListener('end', onVrSessionEnd);
      // v2.16: no loop swap — the single setAnimationLoop(renderLoop) keeps
      // running; setSession moves it onto the session's rAF internally.
      await renderer.xr.setSession(session);
      vrRenderDebug.animationLoopActive = animLoopActive;
      vrRenderDebug.normalRafActive = false;
      console.log('[VR]', 'session started');
      console.log('[VR Render]', 'threeScene', threeScene.uuid, 'camera', camera.uuid);
      _vrShowHud();
      _renderVrDebugLog('session started');
      // Observer Mode (v2.11): entering VR makes this browser tab act as the "viewer" side
      observerState.role = 'viewer';
      observerState.connected = true;
      observerState.enabled = true;
      if (!observerState.sessionId) observerState.sessionId = _genObserverSessionId();
      if (currentIdx >= 0 && scenes[currentIdx]) _updateObserverForScene(scenes[currentIdx]);
      updateObserverBtn();
      renderObserverPanel();
      updateVrBtn();
      showToast('VRモードを開始しました');
    } catch (err) {
      inVrSession = false;
      renderMode = 'normal';
      xrSession = null;
      console.log('[VR]', 'session error', err && err.message);
      _renderVrDebugLog('session failed to start');
      _disposeVrHud();
      _disposeVrSceneRing();
      _disposeVrMinimap();
      _vrResetInputState();
      _vrResetFloorNavState();
      // v2.16: the loop was never swapped, so there is nothing to restart;
      // renderer.xr.enabled also stays true for the renderer's lifetime.
      vrRenderDebug.animationLoopActive = animLoopActive;
      vrRenderDebug.normalRafActive = animLoopActive;
      updateVrBtn();
      showToast('VRセッションを開始できませんでした');
    }
  }

  function exitVr() {
    if (xrSession) xrSession.end().catch(() => {});
  }

  if (vrBtn) {
    vrBtn.addEventListener('click', () => { inVrSession ? exitVr() : enterVr(); });
  }
  checkXrSupport();
  // Test-only hook, kept to the minimum that isn't already observable
  // through the DOM: whether Preview is active (`.preview-active` on
  // `body`) and whether a VR session is active (`.active` on `#vr-btn`,
  // via updateVrBtn()) are both readable without any JS seam, so no
  // getters for previewActive/inVrSession are exposed here. What genuinely
  // has no other seam:
  //   - setInVrSession: genuine WebXR immersive sessions require real XR
  //     hardware/runtime and have never been reachable in this headless
  //     test environment (xrSupported resolves false, vrBtn stays disabled
  //     — VR entry itself has no Playwright coverage for this reason), so
  //     there is no other way to simulate "a VR session is active" for
  //     testing the Preview<->VR exclusion guards.
  //   - enterVr: same reason — calling the real function directly is the
  //     only way to exercise its previewActive guard once vrBtn.disabled
  //     is forced false for the test.
  //   - getCameraFov: plain read-only accessor for asserting the single
  //     -view camera's zoom is untouched across a Preview round-trip
  //     (there is no dedicated zoom state variable or DOM reflection of
  //     it — see script.js's camera object itself).
  // Never read by any production/UI code path.
  window.__viewerPreviewTestHooks = {
    setInVrSession: (v) => { inVrSession = v; },
    enterVr,
    getCameraFov:   () => (camera ? camera.fov : null),
  };

  // ============================================================
  // VR Observer Mode (v2.11)
  // ============================================================
  if (observerBtn) {
    observerBtn.addEventListener('click', () => {
      if (observerPanel) observerPanel.classList.toggle('open');
      renderObserverPanel();
    });
  }
  if (observerPanel) {
    const closeBtn = observerPanel.querySelector('#obs-close-btn');
    const startBtn = observerPanel.querySelector('#obs-start-btn');
    const endBtn = observerPanel.querySelector('#obs-end-btn');
    const viewerBtn = observerPanel.querySelector('#obs-viewer-btn');
    const copyBtn = observerPanel.querySelector('#obs-copy-btn');
    if (closeBtn) closeBtn.addEventListener('click', () => observerPanel.classList.remove('open'));
    if (startBtn) startBtn.addEventListener('click', () => startObserverMode('observer'));
    if (endBtn) endBtn.addEventListener('click', endObserverMode);
    if (viewerBtn) viewerBtn.addEventListener('click', () => {
      showToast('ローカル同期は今後対応予定です（v2.11ではローカルデモのみ）');
    });
    if (copyBtn) copyBtn.addEventListener('click', () => {
      if (!observerState.sessionId) { showToast('セッションがありません'); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(observerState.sessionId)
          .then(() => showToast('セッションIDをコピーしました'))
          .catch(() => showToast('コピーに失敗しました'));
      } else {
        showToast('このブラウザではコピーに対応していません');
      }
    });
  }

  window.addEventListener('resize', () => {
    if (!viewerActive) return;
    if (compareState.mode === 'single' && renderer) fitSingleCanvas();
    if (compareState.mode === 'split' || compareState.mode === 'slider') fitComparePanes();
    if (activeFloorplanId) renderFloormapCanvas();
  });

  // ============================================================
  // Floor Plan Management
  // ============================================================
  // ============================================================
  // FloorMap (floorplan) add / delete — U8: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U8: FloorMap追加・削除)
  // ============================================================
  // Same image-binary retention pattern already established for scenes
  // (handleFiles()/applySceneRemoval(), U6): the floorplan object keeps
  // its original `file` (the File picked by the user) permanently, and
  // blobUrl/imgEl are only ever a disposable *view* of that File,
  // regenerated fresh via URL.createObjectURL(fp.file) + new Image()
  // every time the floorplan becomes present again (first live add, undo
  // of a delete, or redo of an add) and revoked every time it becomes
  // absent (live delete, undo of an add, or redo of a delete). No new
  // production test hook is needed to observe this: renderFloormapCanvas()
  // already self-registers `imgEl.onload = () => renderFloormapCanvas()`
  // when the image isn't loaded yet, so a freshly (re)created Image
  // naturally ends up rendered once ready, and its actual pixel content
  // is externally observable via the FloorMap canvas's own toDataURL().
  //
  // Both operate purely by floorplan id (and, for cascade-deleted
  // markers, by marker id) against the live arrays — never rebuilding
  // projectState.floorplans/markers from the snapshot alone — so a
  // different floorplan or marker added after this entry was pushed is
  // never read or written, same discipline as U5/U6's id-scoped replay.
  //
  // applyFloorplanAdd(floorplans, isPresent): floorplans is the array of
  // {id, name, fileName, file, rotationOffset} objects created by one
  // file-selection batch (one <input multiple> confirm = one undo unit,
  // covering however many floor plans that batch added).
  function applyFloorplanAdd(floorplans, isPresent) {
    if (isPresent) {
      floorplans.forEach(fp => {
        if (projectState.floorplans.some(f => f.id === fp.id)) return;
        fp.blobUrl = URL.createObjectURL(fp.file);
        fp.imgEl = new Image();
        fp.imgEl.src = fp.blobUrl;
        projectState.floorplans.push(fp);
      });
      if (!activeFloorplanId && projectState.floorplans.length)
        activeFloorplanId = projectState.floorplans[0].id;
    } else {
      const ids = new Set(floorplans.map(fp => fp.id));
      floorplans.forEach(fp => { if (fp.blobUrl) URL.revokeObjectURL(fp.blobUrl); });
      projectState.floorplans = projectState.floorplans.filter(f => !ids.has(f.id));
      // Undoing an add must behave like deleting these floorplans: live-scan
      // for whatever currently references them (a marker placed on one, or
      // a scene pointed at one, after the add) rather than assuming nothing
      // changed since. Required Fix (PR #52 review #4893987323).
      const liveMarkerIds = new Set(
        projectState.markers.filter(m => ids.has(m.floorplanId)).map(m => m.id)
      );
      projectState.markers = projectState.markers.filter(m => !liveMarkerIds.has(m.id));
      if (liveMarkerIds.has(selectedMarkerId)) selectedMarkerId = null;
      scenes.forEach(s => { if (ids.has(s.floorplanId)) s.floorplanId = null; });
      if (ids.has(activeFloorplanId)) activeFloorplanId = projectState.floorplans[0]?.id || null;
      if (ids.has(sceneFilterFloorplanId)) sceneFilterFloorplanId = null;
    }
    markProjectDirty(isPresent ? '平面図追加' : '平面図追加取消');
    renderFloorplanList();
    renderFloormap();
    renderSceneFilterBar();
    renderSceneList();
    renderMarkerList();
    _updateInfoPanel();
    renderDashboard();
  }

  function handleFloorplanFiles(fileList) {
    if (!assertEditorMode('平面図追加')) return;
    const allowed = new Set(['image/jpeg','image/png','image/webp']);
    const valid   = Array.from(fileList).filter(f => allowed.has(f.type) && f.size <= 50*1024*1024);
    if (!valid.length) return;
    const newFloorplans = valid.map(f => ({
      id: genId(), name: f.name.replace(/\.[^.]+$/, ''), fileName: f.name, file: f, rotationOffset: 0,
    }));
    applyFloorplanAdd(newFloorplans, true);
    historyManager.push({
      label: 'Add floor plan',
      undo: () => applyFloorplanAdd(newFloorplans, false),
      redo: () => applyFloorplanAdd(newFloorplans, true),
    });
    showToast(`平面図を ${valid.length} 件追加しました`);
  }

  // isPresent=true restores the deleted floorplan (undo of a delete);
  // isPresent=false removes it (a live delete, or redo replaying one).
  // Restore (isPresent=true) pushes the snapshot's original marker
  // objects back by reference (never rebuilding the whole markers array) —
  // those are the exact markers that existed at delete time, and the live
  // array can no longer answer "which markers were on this floorplan"
  // once they're already removed. Delete/redo (isPresent=false) instead
  // live-scans projectState.markers for whatever currently has
  // floorplanId === floorplan.id, rather than trusting the snapshot's
  // marker list: a redo replays this branch, and a marker may have been
  // added to the floorplan during the undo window that the original
  // snapshot never saw (Required Fix, PR #52 review #4893987323).
  // scene.floorplanId is symmetric: restored from the snapshot's
  // affectedSceneIds on undo, cleared via a live re-scan on delete/redo.
  //
  // selectedMarkerId is nulled on delete if it pointed to a
  // cascade-deleted marker, but never proactively restored on undo —
  // same "not part of any apply function's snapshot" rule already
  // established for marker create/delete (U5): no error results, no
  // stale/wrong marker is shown, just no selection. activeFloorplanId
  // IS restored (to its exact pre-delete value), since deleteFloorplan()
  // itself already treats it as real state to keep in sync, not ephemeral
  // UI focus.
  function applyFloorplanRemoval(snapshot, isPresent) {
    const { floorplan, index, markers, affectedSceneIds } = snapshot;
    if (isPresent) {
      floorplan.blobUrl = URL.createObjectURL(floorplan.file);
      floorplan.imgEl = new Image();
      floorplan.imgEl.src = floorplan.blobUrl;
      if (!projectState.floorplans.some(f => f.id === floorplan.id)) {
        projectState.floorplans.splice(index, 0, floorplan);
      }
      markers.forEach(mk => {
        if (!projectState.markers.some(m => m.id === mk.id)) projectState.markers.push(mk);
      });
      affectedSceneIds.forEach(sid => {
        const s = scenes.find(sc => sc.id === sid);
        if (s) s.floorplanId = floorplan.id;
      });
      activeFloorplanId = snapshot.beforeActiveFloorplanId;
    } else {
      URL.revokeObjectURL(floorplan.blobUrl);
      projectState.floorplans = projectState.floorplans.filter(f => f.id !== floorplan.id);
      // Live-scan for markers currently on this floorplan rather than
      // trusting the delete-time snapshot's marker list: a redo replays
      // this same branch, and by then a marker may have been added to the
      // (undo-restored) floorplan that the original snapshot never saw.
      // Required Fix (PR #52 review #4893987323) — using the stale
      // snapshot here left such markers dangling (floorplanId pointing at
      // a deleted floorplan) after delete -> undo -> add marker -> redo.
      const liveMarkerIds = new Set(
        projectState.markers.filter(m => m.floorplanId === floorplan.id).map(m => m.id)
      );
      projectState.markers = projectState.markers.filter(m => !liveMarkerIds.has(m.id));
      if (liveMarkerIds.has(selectedMarkerId)) selectedMarkerId = null;
      // Clear floorplanId from scenes that currently reference this
      // floorplan — matches pre-U8 deleteFloorplan()'s exact live re-scan.
      scenes.forEach(s => { if (s.floorplanId === floorplan.id) s.floorplanId = null; });
      if (activeFloorplanId === floorplan.id)
        activeFloorplanId = projectState.floorplans[0]?.id || null;
      if (sceneFilterFloorplanId === floorplan.id) sceneFilterFloorplanId = null;
    }
    markProjectDirty(isPresent ? '平面図削除取消' : '平面図削除');
    renderFloorplanList();
    renderFloormap();
    renderSceneFilterBar();
    renderSceneList();
    renderMarkerList();
    _updateInfoPanel();
    renderDashboard();
  }

  function deleteFloorplan(id) {
    if (!assertEditorMode('平面図削除')) return;
    const fp = projectState.floorplans.find(f => f.id === id);
    if (!fp) return;
    const snapshot = {
      floorplan: fp,
      index: projectState.floorplans.indexOf(fp),
      markers: projectState.markers.filter(m => m.floorplanId === id),
      affectedSceneIds: scenes.filter(s => s.floorplanId === id).map(s => s.id),
      beforeActiveFloorplanId: activeFloorplanId,
    };
    applyFloorplanRemoval(snapshot, false);
    historyManager.push({
      label: 'Delete floor plan',
      undo: () => applyFloorplanRemoval(snapshot, true),
      redo: () => applyFloorplanRemoval(snapshot, false),
    });
  }

  function setActiveFloorplan(id) {
    activeFloorplanId = id;
    selectedMarkerId  = null;
    renderFloorplanList();
    renderFloormap();
    renderSceneFilterBar();
    renderMarkerList();
  }

  // ============================================================
  // FloorMap (floorplan) renaming — third operation wired into
  // HistoryManager (v2.22.x+)
  // ============================================================
  // Single point that actually applies a floorplan's name and refreshes
  // every place that currently displays it (the sidebar floorplan list,
  // and — matching the rename handler's pre-existing behavior — the
  // FloorMap Navigator's floorplan select when this is the active
  // floorplan). Used both for a live user rename and for undo/redo
  // replaying a past rename, so there is exactly one place that needs to
  // stay in sync with whatever the sidebar/select actually show.
  //
  // Always marks the project dirty, including when called from undo/
  // redo, matching applySceneName()'s same rule: undoing back to a
  // previously-saved name does not by itself mean the project is saved
  // again.
  //
  // Never calls historyManager.push() itself — only the rename commit
  // handler below does, at the single point a user actually confirms a
  // new name. That keeps undo()/redo() (which call this function) from
  // ever recording a new history entry while replaying one.
  function applyFloorMapName(floorplanId, name) {
    const fp = projectState.floorplans.find(f => f.id === floorplanId);
    if (!fp) return;
    fp.name = name;
    renderFloorplanList();
    if (floorplanId === activeFloorplanId) _updateFloormapSelect();
    markProjectDirty('平面図名称変更');
  }

  function renderFloorplanList() {
    floorplanListEl.innerHTML = '';
    if (!projectState.floorplans.length) {
      hideEl(floorplanListEl);
      showEl(floorplanEmptyMsg);
      return;
    }
    showEl(floorplanListEl);
    hideEl(floorplanEmptyMsg);

    projectState.floorplans.forEach(fp => {
      const div = document.createElement('div');
      div.className = 'floorplan-item' + (fp.id === activeFloorplanId ? ' active' : '');

      const icon = document.createElement('span');
      icon.className = 'floorplan-icon';
      icon.textContent = '🗺';

      const nameEl = document.createElement('span');
      nameEl.className = 'floorplan-name';
      nameEl.textContent = fp.name;
      nameEl.title = fp.name;

      nameEl.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        if (!canMutateProject()) return;
        nameEl.contentEditable = 'true';
        nameEl.classList.add('editing');
        const r = document.createRange(); r.selectNodeContents(nameEl);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      });
      nameEl.addEventListener('blur', () => {
        nameEl.contentEditable = 'false'; nameEl.classList.remove('editing');
        if (!canMutateProject()) { nameEl.textContent = fp.name; return; }
        const newName = nameEl.textContent.trim() || fp.name;
        if (newName !== fp.name) {
          // Capture before/after now — fp.id never changes, but fp.name is
          // about to; renderFloorplanList() inside applyFloorMapName() also
          // recreates this exact DOM node, so nothing here is touched again
          // after this branch.
          const floorplanId = fp.id, oldName = fp.name, confirmedName = newName;
          applyFloorMapName(floorplanId, confirmedName);
          historyManager.push({
            label: 'Rename floor map',
            undo: () => applyFloorMapName(floorplanId, oldName),
            redo: () => applyFloorMapName(floorplanId, confirmedName),
          });
        } else {
          nameEl.textContent = fp.name;
          // Update select if this is active
          if (fp.id === activeFloorplanId) _updateFloormapSelect();
        }
      });
      nameEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter')  { e.preventDefault(); nameEl.blur(); }
        if (e.key === 'Escape') { nameEl.textContent = fp.name; nameEl.blur(); }
      });

      const delBtn = document.createElement('button');
      delBtn.className = 'floorplan-del-btn editor-only';
      delBtn.textContent = '×'; delBtn.title = 'この平面図を削除';
      delBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteFloorplan(fp.id); });

      div.appendChild(icon); div.appendChild(nameEl); div.appendChild(delBtn);
      // Mirrors the scene list's `if (i !== currentIdx) switchToScene(i)`
      // guard: a native dblclick fires two click events before the dblclick
      // itself, and re-rendering on an already-active item would tear down
      // nameEl mid-rename.
      div.addEventListener('click', () => { if (fp.id !== activeFloorplanId) setActiveFloorplan(fp.id); });
      floorplanListEl.appendChild(div);
    });
  }

  // ============================================================
  // FloorMap Navigator
  // ============================================================

  // Convert camera yaw (theta radians) to floor plan arrow direction
  // (degrees). The sign compensates for the panorama's texture orientation,
  // so it must always be the inverse of which flipH state is the mirrored
  // one: flipH=false is mirrored (buildSphere()), hence -1 there and +1 for
  // flipH=true.
  //
  // Why the stored numbers survived the v2.24 orientation fix without
  // migration: with the mirrored state the real-world azimuth is
  // 180 - theta, and with the upright state it is 180 + theta, so this
  // function yields (180 - azimuth) in BOTH cases. That value is a property
  // of the real world, not of the rendering convention — which is exactly
  // why inverting the texture default and this sign TOGETHER leaves every
  // saved marker.rotation and sceneLink.heading meaning what it always did.
  // Changing only one of the two would silently invert every stored angle.
  function thetaToFloorRotation(theta, flipH) {
    const sign = flipH ? 1 : -1;
    return ((sign * theta * 180 / Math.PI) % 360 + 360) % 360;
  }

  function renderFloormap() {
    if (!projectState.floorplans.length || !activeFloorplanId) {
      hideEl(floormapNavigator);
      return;
    }
    showEl(floormapNavigator);
    _updateFloormapSelect();
    // Sync canvas size to body on first show
    requestAnimationFrame(() => {
      const bw = floormapBody.clientWidth;
      const bh = floormapBody.clientHeight;
      if (bw > 0 && bh > 0) { floormapCanvas.width = bw; floormapCanvas.height = bh; }
      renderFloormapCanvas();
      renderMarkerList();
    });
  }

  function _updateFloormapSelect() {
    renderFloormapTabs();
  }

  function renderFloormapTabs() {
    floormapFpTabs.innerHTML = '';
    projectState.floorplans.forEach(fp => {
      // count = scenes with a marker on this floorplan
      const count = scenes.filter(s => isSceneOnFloorplan(s, fp.id)).length;
      const btn = document.createElement('button');
      btn.className = 'floormap-fp-tab' + (fp.id === activeFloorplanId ? ' active' : '');
      btn.textContent = `${fp.name} (${count})`;
      btn.title = fp.name;
      btn.addEventListener('click', () => {
        if (fp.id !== activeFloorplanId) setActiveFloorplan(fp.id);
      });
      floormapFpTabs.appendChild(btn);
    });
    // Show/hide orientation bar
    const fp = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (fp) {
      if (floormapOrientBar) showEl(floormapOrientBar);
      if (floormapOrientVal) floormapOrientVal.textContent = `${fp.rotationOffset || 0}°`;
      if (floormapOrientPreset) floormapOrientPreset.value = String((fp.rotationOffset || 0) % 360);
    } else {
      if (floormapOrientBar) hideEl(floormapOrientBar);
    }
  }

  function renderFloormapCanvas() {
    const fp = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (!fp?.imgEl || !fp.imgEl.complete || !fp.imgEl.naturalWidth) {
      fp && (fp.imgEl.onload = () => renderFloormapCanvas());
      return;
    }
    // Keep canvas dimensions in sync with body element
    const bw = floormapBody.clientWidth;
    const bh = floormapBody.clientHeight;
    if (bw > 0 && bh > 0 && (floormapCanvas.width !== bw || floormapCanvas.height !== bh)) {
      floormapCanvas.width = bw; floormapCanvas.height = bh;
    }
    const img = fp.imgEl;
    const W   = floormapCanvas.width;
    const H   = floormapCanvas.height;
    const ctx = floormapCanvas.getContext('2d');

    // Draw background
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    // Letter-box fit
    const ia = img.naturalWidth / img.naturalHeight;
    const ca = W / H;
    let dw, dh, dx, dy;
    if (ia > ca) { dw = W; dh = W / ia; dx = 0; dy = (H - dh) / 2; }
    else         { dh = H; dw = H * ia; dy = 0; dx = (W - dw) / 2; }
    ctx.drawImage(img, dx, dy, dw, dh);

    // Store render area for coordinate mapping
    fp._renderArea = { dx, dy, dw, dh };

    // Draw markers (non-current first so current renders on top)
    const curSceneId = currentIdx >= 0 ? scenes[currentIdx]?.id : null;
    const markers = projectState.markers.filter(m => m.floorplanId === activeFloorplanId);
    // Draw non-current markers first
    markers.filter(m => m.sceneId !== curSceneId).forEach(m => {
      const px = dx + m.x * dw;
      const py = dy + m.y * dh;
      const label = m.order || '?';
      const displayDeg = ((m.rotation || 0) + (fp.rotationOffset || 0) + 360) % 360;
      _drawMarker(ctx, px, py, displayDeg, false, m.id === selectedMarkerId, label, null);
    });
    // Draw current marker on top with FOV cone
    markers.filter(m => m.sceneId === curSceneId).forEach(m => {
      const px = dx + m.x * dw;
      const py = dy + m.y * dh;
      const label = m.order || '?';
      // Use shared fov in single/sync mode
      const coneFov = (compareState.mode === 'single' || compareState.syncViews) ? fov : null;
      const displayDeg = ((m.rotation || 0) + (fp.rotationOffset || 0) + 360) % 360;
      _drawMarker(ctx, px, py, displayDeg, true, m.id === selectedMarkerId, label, coneFov);
    });

    // ---- Observer Mode (v2.11): VR viewer marker, drawn on its own layer on top ----
    if (observerState.enabled && observerState.floorplanId === activeFloorplanId && observerState.markerId) {
      const om = projectState.markers.find(m => m.id === observerState.markerId);
      if (om) {
        const px = dx + om.x * dw;
        const py = dy + om.y * dh;
        const displayDeg = (observerState.yaw + (fp.rotationOffset || 0) + 360) % 360;
        _drawObserverMarker(ctx, px, py, displayDeg, observerState.fov);
      }
    }
  }

  function _drawObserverMarker(ctx, px, py, deg, fovDeg) {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(deg * Math.PI / 180);

    // FOV cone — red/magenta, semi-transparent, behind the pin
    if (fovDeg != null) {
      const coneLen = 60;
      const halfFov = (fovDeg / 2) * Math.PI / 180;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, coneLen, -Math.PI / 2 - halfFov, -Math.PI / 2 + halfFov);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,64,96,0.18)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,64,96,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Arrow pointing in look direction
    ctx.beginPath();
    ctx.moveTo(0, -18); ctx.lineTo(7, -9); ctx.lineTo(-7, -9); ctx.closePath();
    ctx.fillStyle = '#ff3366';
    ctx.fill();

    // Circle body (slightly larger + offset to stay distinct from the blue current marker)
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,51,102,0.95)';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Label, drawn without rotation so text stays upright
    ctx.rotate(-(deg * Math.PI / 180));
    ctx.font = 'bold 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText('VR', 0, -24);

    ctx.restore();
  }

  function _drawMarker(ctx, px, py, deg, isCurrent, isSelected, label, fovDeg) {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(deg * Math.PI / 180);

    // FOV cone (drawn first so it's behind the pin)
    if (isCurrent && fovDeg != null) {
      const coneLen = 55;
      const halfFov = (fovDeg / 2) * Math.PI / 180;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      // arc centered on "up" direction (-π/2 in standard canvas angles)
      ctx.arc(0, 0, coneLen, -Math.PI / 2 - halfFov, -Math.PI / 2 + halfFov);
      ctx.closePath();
      ctx.fillStyle = 'rgba(79,124,255,0.15)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(79,124,255,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Arrow pointing "up" (in the direction of rotation)
    ctx.beginPath();
    ctx.moveTo(0, -16); ctx.lineTo(6, -8); ctx.lineTo(-6, -8); ctx.closePath();
    ctx.fillStyle = isCurrent ? '#4f7cff' : 'rgba(160,160,160,0.9)';
    ctx.fill();

    // Circle body
    ctx.beginPath();
    ctx.arc(0, 0, 9, 0, Math.PI * 2);
    ctx.fillStyle = isCurrent ? 'rgba(79,124,255,0.9)' : 'rgba(100,100,100,0.8)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#fff' : (isCurrent ? 'rgba(107,147,255,0.7)' : 'rgba(255,255,255,0.3)');
    ctx.lineWidth = isSelected ? 2 : 1;
    ctx.stroke();

    // Scene number label (drawn without rotation so text stays upright)
    if (label != null) {
      ctx.rotate(-(deg * Math.PI / 180));
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(String(label), 0, 1);
    }

    ctx.restore();
  }

  function _canvasToImage(e) {
    const fp = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (!fp?._renderArea) return null;
    const rect = floormapCanvas.getBoundingClientRect();
    const scaleX = floormapCanvas.width  / rect.width;
    const scaleY = floormapCanvas.height / rect.height;
    const cx = (e.clientX - rect.left) * scaleX;
    const cy = (e.clientY - rect.top)  * scaleY;
    const { dx, dy, dw, dh } = fp._renderArea;
    if (cx < dx || cx > dx + dw || cy < dy || cy > dy + dh) return null;
    return { x: (cx - dx) / dw, y: (cy - dy) / dh, cx, cy };
  }

  function _findMarkerAt(cx, cy) {
    const fp = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (!fp?._renderArea) return null;
    const { dx, dy, dw, dh } = fp._renderArea;
    const HIT = 12;
    return projectState.markers
      .filter(m => m.floorplanId === activeFloorplanId)
      .find(m => Math.hypot(cx - (dx + m.x * dw), cy - (dy + m.y * dh)) <= HIT) || null;
  }

  function _updateInfoPanel() {
    const mk = projectState.markers.find(m => m.id === selectedMarkerId);
    if (mk) {
      const sc = scenes.find(s => s.id === mk.sceneId);
      floormapInfoName.textContent  = mk.name || sc?.name || '---';
      floormapInfoScene.textContent = sc?.name || '---';
      floormapInfoDir.textContent   = (mk.rotation || 0) + '°';
      // Order cell (v2.8): click to edit inline
      const orderEl = $('floormap-info-order');
      if (orderEl) {
        orderEl.textContent = `#${mk.order || '?'}`;
        orderEl.onclick = null;
        orderEl.onclick = () => _startInfoOrderEdit(mk, orderEl);
      }
      showEl(floormapInfoPanel);
    } else {
      hideEl(floormapInfoPanel);
    }
  }

  function _startInfoOrderEdit(mk, orderEl) {
    if (!canMutateProject()) return;
    if (orderEl.querySelector('input')) return; // already editing
    const prev = mk.order || 1;
    orderEl.textContent = '';
    const input = document.createElement('input');
    input.type = 'number'; input.min = '1'; input.max = '999';
    input.value = prev;
    input.className = 'floormap-order-input';
    orderEl.appendChild(input);
    input.focus(); input.select();
    const commit = () => {
      const ok = setMarkerOrder(mk.id, input.value);
      if (!ok) mk.order = prev;
      renderMarkerList(); renderFloormapCanvas(); _updateInfoPanel();
    };
    const cancel = () => { mk.order = prev; _updateInfoPanel(); };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter')  { e.preventDefault(); input.removeEventListener('blur', commit); commit(); }
      if (e.key === 'Escape') { input.removeEventListener('blur', commit); cancel(); }
    });
  }

  function renderMarkerList() {
    if (!activeFloorplanId) return;
    // Sort by order (v2.7)
    const markers = projectState.markers
      .filter(m => m.floorplanId === activeFloorplanId)
      .sort((a, b) => (a.order || 999) - (b.order || 999));

    const curSceneId = currentIdx >= 0 ? scenes[currentIdx]?.id : null;
    floormapMkListUl.innerHTML = '';

    if (!markers.length) {
      showEl(floormapMkListEmpty);
      return;
    }
    hideEl(floormapMkListEmpty);

    let _mkDragSrcIdx = -1;

    markers.forEach((mk, listIdx) => {
      const sc    = scenes.find(s => s.id === mk.sceneId);
      const isCur = mk.sceneId === curSceneId;
      const isSel = mk.id === selectedMarkerId;
      const li    = document.createElement('li');
      li.className = 'floormap-mk-list-item'
        + (isCur ? ' current-scene' : '')
        + (isSel ? ' active' : '');
      li.draggable = canMutateProject();
      li.dataset.mkid = mk.id;

      // Drag handle (v2.9)
      const handleEl = document.createElement('div');
      handleEl.className = 'floormap-mk-drag-handle';
      handleEl.textContent = '⠿';
      handleEl.title = 'ドラッグして並び替え';

      // Order number chip — single click to edit (v2.8)
      const numEl = document.createElement('div');
      numEl.className = 'floormap-mk-list-num';
      numEl.textContent = mk.order || (listIdx + 1);
      numEl.title = 'クリックして番号を変更';
      numEl.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!canMutateProject()) return;
        if (numEl.querySelector('input')) return;
        const prev = mk.order || (listIdx + 1);
        numEl.textContent = '';
        const input = document.createElement('input');
        input.type = 'number'; input.min = '1'; input.max = '999';
        input.value = prev;
        input.className = 'floormap-order-input';
        numEl.appendChild(input);
        input.focus(); input.select();
        const commit = () => {
          const ok = setMarkerOrder(mk.id, input.value);
          if (!ok) mk.order = prev;
          renderMarkerList(); renderFloormapCanvas(); _updateInfoPanel();
        };
        const cancel = () => { mk.order = prev; renderMarkerList(); };
        input.addEventListener('blur', commit);
        input.addEventListener('keydown', (ev) => {
          ev.stopPropagation();
          if (ev.key === 'Enter')  { ev.preventDefault(); input.removeEventListener('blur', commit); commit(); }
          if (ev.key === 'Escape') { input.removeEventListener('blur', commit); cancel(); }
        });
      });

      const textEl = document.createElement('div');
      textEl.className = 'floormap-mk-list-text';
      const nameEl = document.createElement('div');
      nameEl.className = 'floormap-mk-list-name';
      nameEl.textContent = mk.name || sc?.name || '---';
      const sceneEl = document.createElement('div');
      sceneEl.className = 'floormap-mk-list-scene';
      sceneEl.textContent = sc?.name || '---';
      textEl.appendChild(nameEl);
      textEl.appendChild(sceneEl);

      const dirEl = document.createElement('div');
      dirEl.className = 'floormap-mk-list-dir';
      dirEl.textContent = (mk.rotation || 0) + '°';

      li.appendChild(handleEl);
      li.appendChild(numEl);
      li.appendChild(textEl);
      li.appendChild(dirEl);

      // Row click: navigate to scene (but not when clicking num/handle)
      li.addEventListener('click', (e) => {
        if (e.target === numEl || numEl.contains(e.target)) return;
        if (e.target === handleEl) return;
        selectedMarkerId = mk.id;
        const idx = scenes.findIndex(s => s.id === mk.sceneId);
        if (idx >= 0) switchToScene(idx);
        renderFloormapCanvas();
        _updateInfoPanel();
        renderMarkerList();
      });

      // Drag & drop for reordering (v2.9)
      li.addEventListener('dragstart', (e) => {
        _mkDragSrcIdx = listIdx;
        li.classList.add('mk-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', mk.id);
      });
      li.addEventListener('dragend', () => {
        _mkDragSrcIdx = -1;
        floormapMkListUl.querySelectorAll('.mk-drop-before,.mk-drop-after,.mk-dragging')
          .forEach(el => el.classList.remove('mk-drop-before', 'mk-drop-after', 'mk-dragging'));
      });
      li.addEventListener('dragover', (e) => {
        e.preventDefault(); e.dataTransfer.dropEffect = 'move';
        if (_mkDragSrcIdx === listIdx) return;
        floormapMkListUl.querySelectorAll('.mk-drop-before,.mk-drop-after')
          .forEach(el => { if (el !== li) el.classList.remove('mk-drop-before', 'mk-drop-after'); });
        const mid = li.getBoundingClientRect().top + li.getBoundingClientRect().height / 2;
        if (e.clientY < mid) { li.classList.add('mk-drop-before'); li.classList.remove('mk-drop-after'); }
        else                  { li.classList.add('mk-drop-after');  li.classList.remove('mk-drop-before'); }
      });
      li.addEventListener('dragleave', () => li.classList.remove('mk-drop-before', 'mk-drop-after'));
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('mk-drop-before', 'mk-drop-after');
        if (_mkDragSrcIdx < 0 || _mkDragSrcIdx === listIdx) return;
        if (!assertEditorMode('マーカー並び替え')) return;
        const isBefore = e.clientY < li.getBoundingClientRect().top + li.getBoundingClientRect().height / 2;
        let insertAt = isBefore ? listIdx : listIdx + 1;
        if (_mkDragSrcIdx < insertAt) insertAt--;
        // U4: Undo/Redo — insertAt can land back on the source slot after
        // the above adjustment even when listIdx !== _mkDragSrcIdx (e.g.
        // dropping "after" the item immediately before the source); that's
        // a genuine no-op gesture and must not mutate or push history.
        if (insertAt === _mkDragSrcIdx) return;
        const before = _snapshotMarkerOrders(activeFloorplanId);
        // Reorder: remove from src, insert at dest
        const moved = markers.splice(_mkDragSrcIdx, 1)[0];
        markers.splice(insertAt, 0, moved);
        // Re-sequence orders 1,2,3...
        markers.forEach((m, i) => { m.order = i + 1; });
        const after = _snapshotMarkerOrders(activeFloorplanId);
        applyMarkerOrders(after);
        historyManager.push({
          label: 'Marker order (drag reorder)',
          undo: () => applyMarkerOrders(before),
          redo: () => applyMarkerOrders(after),
        });
        showToast('マーカーを並び替えました');
      });

      floormapMkListUl.appendChild(li);
    });
  }

  // ============================================================
  // FloorMap pin right-click context menu (v2.9)
  // ============================================================
  let _ctxMenuEl = null;

  function _closeCtxMenu() {
    if (_ctxMenuEl) { _ctxMenuEl.remove(); _ctxMenuEl = null; }
    document.removeEventListener('click',   _closeCtxMenu);
    document.removeEventListener('keydown', _ctxMenuKey);
  }
  function _ctxMenuKey(e) { if (e.key === 'Escape') _closeCtxMenu(); }

  floormapCanvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    _closeCtxMenu();
    if (!canMutateProject()) return; // every item in this menu mutates markers
    const fp = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (!fp?._renderArea) return;
    const rect = floormapCanvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (floormapCanvas.width  / rect.width);
    const cy = (e.clientY - rect.top)  * (floormapCanvas.height / rect.height);
    const mk = _findMarkerAt(cx, cy);
    if (!mk) return;

    // Build sorted list for prev/next
    const fpMarkers = projectState.markers
      .filter(m => m.floorplanId === activeFloorplanId)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    const mkPos = fpMarkers.findIndex(m => m.id === mk.id);

    const menu = document.createElement('div');
    menu.className = 'mk-ctx-menu';
    _ctxMenuEl = menu;

    const items = [
      { label: '↑ 番号を前へ', disabled: mkPos <= 0, action: () => {
        if (!assertEditorMode('マーカー番号swap')) return;
        const prev = fpMarkers[mkPos - 1];
        const idA = mk.id, idB = prev.id;
        const orderABefore = mk.order, orderBBefore = prev.order;
        const orderAAfter = prev.order, orderBAfter = mk.order;
        applyMarkerOrderSwap(idA, orderAAfter, idB, orderBAfter);
        historyManager.push({
          label: 'Marker order swap',
          undo: () => applyMarkerOrderSwap(idA, orderABefore, idB, orderBBefore),
          redo: () => applyMarkerOrderSwap(idA, orderAAfter, idB, orderBAfter),
        });
      }},
      { label: '↓ 番号を後ろへ', disabled: mkPos >= fpMarkers.length - 1, action: () => {
        if (!assertEditorMode('マーカー番号swap')) return;
        const next = fpMarkers[mkPos + 1];
        const idA = mk.id, idB = next.id;
        const orderABefore = mk.order, orderBBefore = next.order;
        const orderAAfter = next.order, orderBAfter = mk.order;
        applyMarkerOrderSwap(idA, orderAAfter, idB, orderBAfter);
        historyManager.push({
          label: 'Marker order swap',
          undo: () => applyMarkerOrderSwap(idA, orderABefore, idB, orderBBefore),
          redo: () => applyMarkerOrderSwap(idA, orderAAfter, idB, orderBAfter),
        });
      }},
      { label: '🔢 番号を変更', action: () => {
        selectedMarkerId = mk.id;
        _updateInfoPanel(); renderMarkerList();
        // Trigger edit on info panel order cell
        const orderEl = $('floormap-info-order');
        if (orderEl) setTimeout(() => _startInfoOrderEdit(mk, orderEl), 50);
      }},
      { label: '✏ 名称変更', action: () => {
        selectedMarkerId = mk.id;
        _updateInfoPanel();
        setTimeout(() => { if (floormapRenameBtn) floormapRenameBtn.click(); }, 50);
      }},
      { label: '× 削除', danger: true, action: () => {
        selectedMarkerId = mk.id;
        deleteSelectedMarker();
      }},
    ];

    items.forEach(item => {
      const btn = document.createElement('button');
      btn.className = 'mk-ctx-item' + (item.danger ? ' mk-ctx-danger' : '');
      btn.textContent = item.label;
      if (item.disabled) btn.disabled = true;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        _closeCtxMenu();
        if (!item.disabled) item.action();
      });
      menu.appendChild(btn);
    });

    document.body.appendChild(menu);
    // Position: avoid clipping
    const mw = 160, mh = items.length * 28 + 8;
    let left = e.clientX, top = e.clientY;
    if (left + mw > window.innerWidth)  left = window.innerWidth  - mw - 4;
    if (top  + mh > window.innerHeight) top  = window.innerHeight - mh - 4;
    menu.style.left = left + 'px';
    menu.style.top  = top  + 'px';

    setTimeout(() => {
      document.addEventListener('click',   _closeCtxMenu, { once: true });
      document.addEventListener('keydown', _ctxMenuKey);
    }, 0);
  });

  // ============================================================
  // Marker attribute operations — U1: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U1: マーカー移動・
  // マーカー回転・マーカー名称変更)
  // ============================================================
  // Same shape as applySceneName()/applySceneFlip()/applyFloorMapName():
  // a single point that mutates the marker and refreshes every place that
  // currently displays it, used both for a live user edit and for
  // undo/redo replaying a past change. Never calls historyManager.push()
  // itself — only the live-edit commit points below do, at the single
  // point a user actually confirms a change — so undo()/redo() (which
  // call these functions) can never record a new history entry while
  // replaying one. Always marks the project dirty, including when called
  // from undo/redo, matching the existing three operations' same rule.
  // A missing marker (e.g. deleted since the entry was pushed) is a
  // silent no-op, matching applySceneName()'s `if (!s) return;` guard.
  function applyMarkerPosition(markerId, x, y) {
    const mk = projectState.markers.find(m => m.id === markerId);
    if (!mk) return;
    mk.x = x; mk.y = y;
    markProjectDirty('マーカー移動');
    renderFloormapCanvas();
    if (selectedMarkerId === markerId) _updateInfoPanel();
  }

  function applyMarkerRotation(markerId, rotation) {
    const mk = projectState.markers.find(m => m.id === markerId);
    if (!mk) return;
    mk.rotation = rotation;
    markProjectDirty('マーカー回転');
    renderFloormapCanvas();
    if (selectedMarkerId === markerId) _updateInfoPanel();
  }

  function applyMarkerName(markerId, name) {
    const mk = projectState.markers.find(m => m.id === markerId);
    if (!mk) return;
    mk.name = name;
    markProjectDirty('マーカー名称変更');
    renderMarkerList();
    if (selectedMarkerId === markerId) _updateInfoPanel();
  }

  // ============================================================
  // sceneLink / tour graph — B2: data model, history, cascade
  // (docs/SceneLink_TourGraph_Investigation.md)
  // ============================================================
  // Directed scene-to-scene links. `heading` is stored in the SAME
  // marker-space degrees as marker.rotation — heading = normalize(sign · θ°)
  // with sign = flipH ? 1 : -1, exactly what thetaToFloorRotation() produces.
  // marker-space is NOT world space: every world/VR consumer must first
  // recover θ° = normalize(sign · heading) (docs section 6.2). B2 only
  // stores, validates and migrates the value — nothing renders it yet (the
  // Editor UI is B3, Viewer navigation B4, VR Scene Ring B5).
  //
  // Identity is `id` alone (docs section 5.1): a duplicate id is never
  // created or restored, and at most one *enabled* link may exist for a
  // given source->target pair in B2.
  //
  // The apply* functions mutate and mark dirty only; they never call
  // historyManager.push(). The commit points below push exactly one entry
  // per user action, so undo/redo replaying an apply function can never
  // record a new entry — the same split every U1-U9 operation uses.

  function _normDeg(d) { return ((Math.round(d) % 360) + 360) % 360; }

  // marker-space heading -> camera/world theta in degrees (docs 6.2).
  // Exposed to tests so the flip migration can be asserted on the physical
  // direction rather than on the stored number.
  function _sceneLinkThetaDeg(link) {
    const src = scenes.find(s => s.id === link.sourceSceneId);
    // Must stay identical to thetaToFloorRotation()'s sign — the two are one
    // convention, and splitting them corrupts every heading round trip.
    const sign = (src && src.flipH) ? 1 : -1;
    return _normDeg(sign * link.heading);
  }

  function applySceneLinkLifecycle(link, isPresent) {
    if (isPresent) {
      if (projectState.sceneLinks.some(l => l.id === link.id)) return; // never duplicate an id
      projectState.sceneLinks.push(link);
    } else {
      projectState.sceneLinks = projectState.sceneLinks.filter(l => l.id !== link.id);
    }
    markProjectDirty(isPresent ? 'リンク作成' : 'リンク削除');
    renderSceneLinkPanel();
    renderSceneLinkNav();
  }

  function applySceneLinkHeading(linkId, heading) {
    const l = projectState.sceneLinks.find(x => x.id === linkId);
    if (!l) return;
    l.heading = _normDeg(heading);
    markProjectDirty('リンク方向の変更');
    renderSceneLinkPanel();
    renderSceneLinkNav();
  }

  function applySceneLinkTarget(linkId, targetSceneId) {
    const l = projectState.sceneLinks.find(x => x.id === linkId);
    if (!l) return;
    l.targetSceneId = targetSceneId;
    markProjectDirty('リンク先の変更');
    renderSceneLinkPanel();
    renderSceneLinkNav();
  }

  function applySceneLinkLabel(linkId, label) {
    const l = projectState.sceneLinks.find(x => x.id === linkId);
    if (!l) return;
    l.label = label;
    markProjectDirty('リンク名称の変更');
    renderSceneLinkPanel();
    renderSceneLinkNav();
  }

  function applySceneLinkEnabled(linkId, enabled) {
    const l = projectState.sceneLinks.find(x => x.id === linkId);
    if (!l) return;
    l.enabled = !!enabled;
    markProjectDirty('リンク有効/無効の変更');
    renderSceneLinkPanel();
    renderSceneLinkNav();
  }

  // ---- Commit points (Editor-only, exactly one history entry each) ----

  // Returns the new link's id, or null when rejected. A rejection is a
  // silent no-op: no mutation, no dirty, no history entry.
  function createSceneLink({ sourceSceneId, targetSceneId, heading, label } = {}) {
    if (!assertEditorMode('リンク作成')) return null;
    if (!sourceSceneId || !targetSceneId || sourceSceneId === targetSceneId) return null;
    if (!scenes.some(s => s.id === sourceSceneId)) return null;
    if (!scenes.some(s => s.id === targetSceneId)) return null;
    // docs 5.1: at most one enabled link per source->target pair in B2.
    if (projectState.sceneLinks.some(l => l.enabled &&
        l.sourceSceneId === sourceSceneId && l.targetSceneId === targetSceneId)) return null;
    const link = {
      id: genId(),
      sourceSceneId,
      targetSceneId,
      heading: _normDeg(heading || 0),
      label:   label || '',
      order:   projectState.sceneLinks.filter(l => l.sourceSceneId === sourceSceneId).length + 1,
      enabled: true,
    };
    applySceneLinkLifecycle(link, true);
    historyManager.push({
      label: 'Create scene link',
      undo: () => applySceneLinkLifecycle(link, false),
      redo: () => applySceneLinkLifecycle(link, true),
    });
    return link.id;
  }

  function deleteSceneLink(linkId) {
    if (!assertEditorMode('リンク削除')) return;
    const link = projectState.sceneLinks.find(l => l.id === linkId);
    if (!link) return;
    applySceneLinkLifecycle(link, false);
    historyManager.push({
      label: 'Delete scene link',
      undo: () => applySceneLinkLifecycle(link, true),
      redo: () => applySceneLinkLifecycle(link, false),
    });
  }

  function setSceneLinkHeading(linkId, heading) {
    if (!assertEditorMode('リンク方向の変更')) return;
    const l = projectState.sceneLinks.find(x => x.id === linkId);
    if (!l) return;
    const before = l.heading;
    const after  = _normDeg(heading);
    if (after === before) return; // genuine no-op
    applySceneLinkHeading(linkId, after);
    historyManager.push({
      label: 'Scene link heading',
      undo: () => applySceneLinkHeading(linkId, before),
      redo: () => applySceneLinkHeading(linkId, after),
    });
  }

  function setSceneLinkTarget(linkId, targetSceneId) {
    if (!assertEditorMode('リンク先の変更')) return;
    const l = projectState.sceneLinks.find(x => x.id === linkId);
    if (!l) return;
    if (!scenes.some(s => s.id === targetSceneId)) return;
    if (targetSceneId === l.sourceSceneId) return;
    const before = l.targetSceneId;
    if (targetSceneId === before) return;
    // Retargeting must not create a duplicate ENABLED pair — but only the
    // edited link being enabled can create one. docs 5.1 constrains the
    // enabled edge set alone, so a disabled link may freely land on a pair
    // an enabled link already owns; refusing that would make this editor
    // unable to express a state the model and the import path both allow.
    // Re-enabling such a duplicate stays refused by setSceneLinkEnabled().
    if (l.enabled !== false && projectState.sceneLinks.some(x => x.id !== linkId && x.enabled &&
        x.sourceSceneId === l.sourceSceneId && x.targetSceneId === targetSceneId)) return;
    applySceneLinkTarget(linkId, targetSceneId);
    historyManager.push({
      label: 'Scene link target',
      undo: () => applySceneLinkTarget(linkId, before),
      redo: () => applySceneLinkTarget(linkId, targetSceneId),
    });
  }

  function setSceneLinkLabel(linkId, label) {
    if (!assertEditorMode('リンク名称の変更')) return;
    const l = projectState.sceneLinks.find(x => x.id === linkId);
    if (!l) return;
    const before = l.label || '';
    const after  = label || '';
    if (after === before) return; // genuine no-op
    applySceneLinkLabel(linkId, after);
    historyManager.push({
      label: 'Scene link label',
      undo: () => applySceneLinkLabel(linkId, before),
      redo: () => applySceneLinkLabel(linkId, after),
    });
  }

  // Re-enabling has to re-check the docs 5.1 invariant: a disabled link may
  // sit on a pair another enabled link already owns, so switching it back on
  // could otherwise create the second enabled edge the contract forbids.
  // Disabling is always allowed.
  function setSceneLinkEnabled(linkId, enabled) {
    if (!assertEditorMode('リンク有効/無効の変更')) return;
    const l = projectState.sceneLinks.find(x => x.id === linkId);
    if (!l) return;
    const before = l.enabled !== false;
    const after  = !!enabled;
    if (after === before) return; // genuine no-op
    if (after && projectState.sceneLinks.some(x => x.id !== linkId && x.enabled &&
        x.sourceSceneId === l.sourceSceneId && x.targetSceneId === l.targetSceneId)) return;
    applySceneLinkEnabled(linkId, after);
    historyManager.push({
      label: 'Scene link enabled',
      undo: () => applySceneLinkEnabled(linkId, before),
      redo: () => applySceneLinkEnabled(linkId, after),
    });
  }

  // ---- Scene-removal cascade: execution-scoped snapshot (docs 8.1) ----
  // Every delete/redo execution live-scans, captures exactly the links IT
  // removed into `box.removedSceneLinks` (replacing any capture from an
  // earlier execution), and removes them. The paired undo restores only that
  // captured set, skipping links whose endpoints are gone or whose id is
  // already present. Replacing the capture each time is what stops a redo
  // from resurrecting links that no longer belong to the replayed state (the
  // U8 failure class) while still catching links added during the undo
  // window (the U6 one).
  function _cascadeRemoveSceneLinks(sceneIdSet, box) {
    const removed = projectState.sceneLinks.filter(
      l => sceneIdSet.has(l.sourceSceneId) || sceneIdSet.has(l.targetSceneId)
    );
    box.removedSceneLinks = removed;
    if (!removed.length) return;
    const ids = new Set(removed.map(l => l.id));
    projectState.sceneLinks = projectState.sceneLinks.filter(l => !ids.has(l.id));
  }

  function _cascadeRestoreSceneLinks(box) {
    const captured = box.removedSceneLinks || [];
    captured.forEach((l) => {
      if (projectState.sceneLinks.some(x => x.id === l.id)) return;         // no duplicate restore
      if (!scenes.some(s => s.id === l.sourceSceneId)) return;              // endpoint gone
      if (!scenes.some(s => s.id === l.targetSceneId)) return;
      projectState.sceneLinks.push(l);
    });
  }

  // ---- flipH migration (docs 6.4) ----
  // heading is marker-space, so flipping the SOURCE scene would otherwise
  // silently reverse the physical direction the link describes. Re-encode
  // under the new sign so the world direction is preserved:
  //   θ = normalize(oldSign · oldHeading) ; new = normalize(newSign · θ)
  // For a flip (newSign = -oldSign) that reduces to normalize(-heading),
  // which is involutive — so undoing the flip restores the original headings
  // through the flip's own history entry, with no separate entry of its own.
  function _migrateSceneLinkHeadingsForFlip(sceneId) {
    projectState.sceneLinks.forEach((l) => {
      if (l.sourceSceneId !== sceneId) return;
      l.heading = _normDeg(-l.heading);
    });
  }

  // ---- Import validation (docs 7.1 / 5.1) ----
  // createSceneLink()/setSceneLinkTarget() enforce the docs 5.1 invariants at
  // the commit point, but a project JSON is hand-editable and can also come
  // from an older build, so the import path re-derives them instead of
  // trusting the payload. Rejected on the way in:
  //   - a missing id, or an id repeated inside the same payload
  //   - a missing endpoint, a self-link, or an endpoint that is not a scene
  //     in the post-merge scene set
  //   - a second ENABLED sourceSceneId -> targetSceneId edge. Disabled rows
  //     are exempt: 5.1 constrains the enabled edge set only, so any number
  //     of disabled links may sit on the same pair.
  // Headings are normalised so hand-written or legacy degrees can't leak in
  // out of range or fractional.
  //
  // Merge shape follows the marker merge in the importer (merge-with-
  // replace-by-id): an imported link replaces the existing link that shares
  // its id, and links the payload never mentions are kept. Import appends
  // scenes (scenes.push(...newScenes)) rather than replacing them, so those
  // links' endpoints are still present afterwards and dropping them would be
  // silent data loss.
  //
  // Replacement is transactional per id: a candidate is committed into the
  // graph only once it has cleared every check, so rejecting it never costs
  // the link it was going to replace. Dropping the old row up front and
  // validating afterwards loses both - the incoming row is refused and the
  // row it targeted is already gone (existing X: A->B and Y: C->D with an
  // incoming X: C->D would otherwise leave Y alone).
  //
  // Returns the links actually adopted from the payload.
  function _restoreSceneLinksFromData(data) {
    const incoming = (data && data.sceneLinks) || [];
    if (!Array.isArray(incoming)) return [];

    const validIds = new Set(scenes.map(s => s.id));
    // Encoded rather than string-joined, so the key stays unambiguous even
    // for hand-written ids that contain whatever separator we would pick.
    const pairKey  = l => JSON.stringify([l.sourceSceneId, l.targetSceneId]);

    // Working copy of the live graph, written to only on acceptance.
    const merged   = projectState.sceneLinks.slice();
    const consumed = new Set(); // ids already claimed by a row in this payload
    const restored = [];

    incoming.forEach((ld) => {
      if (!ld || !ld.id || consumed.has(ld.id)) return;
      if (!ld.sourceSceneId || !ld.targetSceneId) return;
      if (ld.sourceSceneId === ld.targetSceneId) return;
      if (!validIds.has(ld.sourceSceneId) || !validIds.has(ld.targetSceneId)) return;
      consumed.add(ld.id);

      // Unusable degrees (absent, Infinity, non-numeric) fall back to 0
      // rather than poisoning the heading with NaN.
      const deg  = Number(ld.heading);
      const link = {
        id:            ld.id,
        sourceSceneId: ld.sourceSceneId,
        targetSceneId: ld.targetSceneId,
        heading:       _normDeg(Number.isFinite(deg) ? deg : 0),
        label:         ld.label || '',
        order:         ld.order || (restored.length + 1),
        enabled:       ld.enabled !== false,
      };

      // The row being replaced is excluded from its own collision check, so
      // an incoming link may keep the edge its predecessor already held.
      const at = merged.findIndex(l => l.id === link.id);
      if (link.enabled) {
        const key = pairKey(link);
        if (merged.some((l, i) => i !== at && l.enabled && pairKey(l) === key)) return;
      }

      if (at >= 0) merged[at] = link; else merged.push(link);
      restored.push(link);
    });

    projectState.sceneLinks = merged;
    return restored;
  }

  // Test-only hook. B2 ships the data model without any UI, so these are the
  // same production commit points B3 will wire to buttons — reached here
  // directly because no button exists yet. Same never-read-by-production
  // rule as window.__historyManagerForTests / __viewerPreviewTestHooks /
  // __activeCompareSetIdForTests.
  window.__sceneLinkTestHooks = {
    create:     createSceneLink,
    remove:     deleteSceneLink,
    setHeading: setSceneLinkHeading,
    setTarget:  setSceneLinkTarget,
    setLabel:   setSceneLinkLabel,
    setEnabled: setSceneLinkEnabled,
    list:       () => projectState.sceneLinks.map(l => ({ ...l })),
    sceneIds:   () => scenes.map(s => s.id),
    thetaDegOf: (linkId) => {
      const l = projectState.sceneLinks.find(x => x.id === linkId);
      return l ? _sceneLinkThetaDeg(l) : null;
    },
    importForTests:      (data) => _restoreSceneLinksFromData(data),
    deleteSceneForTests: (sceneId) => {
      const idx = scenes.findIndex(s => s.id === sceneId);
      if (idx >= 0) deleteScene(idx);
    },
    // Injects a link straight into state, past every validator. No
    // production path can produce a dangling target — import drops them and
    // scene deletion cascades them away — so the renderers' own
    // target-must-exist guard is defence in depth that can only be
    // exercised by planting one deliberately.
    forceLinkForTests: (link) => { projectState.sceneLinks.push({ ...link }); },
  };

  // ============================================================
  // sceneLink Editor UI — B3
  // (docs/SceneLink_TourGraph_Investigation.md)
  // ============================================================
  // A sidebar section under the scene list showing the OUTGOING links of the
  // scene currently open, because that is the only scene whose camera
  // direction the user can actually read off the panorama. Every mutation
  // goes through the B2 commit points above — this layer never touches
  // projectState.sceneLinks itself, so one user action stays one history
  // entry and undo/redo replay stays free of new entries. Rendering is
  // driven from the apply* functions, which is what makes undo/redo repaint
  // the panel without the UI knowing anything about HistoryManager.
  //
  // Editor-only twice over: the section carries `.editor-only` (CSS) and
  // every handler bottoms out in a commit point that calls
  // assertEditorMode(). PR #13's lesson is that CSS visibility is never the
  // boundary, so a Viewer-side dispatchEvent() reaches a real guard.
  //
  // Out of scope here: Viewer link navigation (B4), panorama hotspots,
  // FloorMap link drawing, the VR Scene Ring (B5), and `order` editing —
  // order is still assigned at creation time only.

  const sceneLinkSection   = $('scene-link-section');
  const sceneLinkForm      = $('scene-link-form');
  const sceneLinkAddBtn    = $('scene-link-add-btn');
  const sceneLinkTargetSel = $('scene-link-target-select');
  const sceneLinkHeadingIn = $('scene-link-heading-input');
  const sceneLinkHeadCamBtn= $('scene-link-heading-cam-btn');
  const sceneLinkLabelIn   = $('scene-link-label-input');
  const sceneLinkCreateBtn = $('scene-link-create-btn');
  const sceneLinkCancelBtn = $('scene-link-cancel-btn');
  const sceneLinkListEl    = $('scene-link-list');
  const sceneLinkEmptyEl   = $('scene-link-empty');

  // The scene the open create form belongs to, or null when no form is
  // open. The form holds a heading read off THIS scene's panorama and a
  // target list that excludes THIS scene, so it is meaningless anywhere
  // else — tracking the id explicitly (rather than inferring validity from
  // the form being visible) is what makes scene switch and scene deletion
  // invalidate it in one place.
  let sceneLinkFormSourceId = null;

  function _currentSceneForLinks() {
    return currentIdx >= 0 ? scenes[currentIdx] : null;
  }

  // Camera yaw -> the same marker-space degrees sceneLink.heading stores
  // (docs 6.2). thetaToFloorRotation() already applies the flipH sign, so
  // this is exactly the encoding marker.rotation uses for the same camera.
  function _currentCameraHeadingDeg() {
    const s = _currentSceneForLinks();
    if (!s) return 0;
    return _normDeg(thetaToFloorRotation(theta, s.flipH || false));
  }

  function _sceneNameById(id) {
    const s = scenes.find(x => x.id === id);
    return s ? s.name : '(削除済みシーン)';
  }

  // Options are every scene except `excludeId` — the source scene can never
  // be its own target (docs 5.1), so it is never offered in the first place
  // rather than only rejected on commit.
  function _fillSceneLinkTargetOptions(selectEl, excludeId, selectedId) {
    selectEl.innerHTML = '';
    scenes.forEach((s) => {
      if (s.id === excludeId) return;
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.name;
      if (s.id === selectedId) opt.selected = true;
      selectEl.appendChild(opt);
    });
  }

  function _hideSceneLinkForm() {
    if (sceneLinkForm) sceneLinkForm.style.display = 'none';
    sceneLinkFormSourceId = null;
  }

  function _openSceneLinkForm() {
    if (!canMutateProject()) return;
    const src = _currentSceneForLinks();
    if (!src || scenes.length < 2) { showToast('リンクを作成するにはシーンが2つ以上必要です'); return; }
    sceneLinkFormSourceId = src.id;
    _fillSceneLinkTargetOptions(sceneLinkTargetSel, src.id, null);
    sceneLinkHeadingIn.value = String(_currentCameraHeadingDeg());
    sceneLinkLabelIn.value = '';
    sceneLinkForm.style.display = '';
  }

  function _commitSceneLinkForm() {
    if (!canMutateProject()) return;
    const src = _currentSceneForLinks();
    // Re-check the binding at commit time: the form's heading and target
    // options were built for sceneLinkFormSourceId, so combining them with
    // any other current scene would silently store an A-derived heading on
    // a B link. A mismatch is a closed form, never a create.
    if (!src || !sceneLinkFormSourceId || src.id !== sceneLinkFormSourceId) {
      _hideSceneLinkForm();
      return;
    }
    const targetSceneId = sceneLinkTargetSel.value;
    if (!targetSceneId) return;
    const id = createSceneLink({
      sourceSceneId: src.id,
      targetSceneId,
      heading: Number(sceneLinkHeadingIn.value),
      label:   sceneLinkLabelIn.value.trim(),
    });
    if (!id) {
      // The only rejection reachable from here: an enabled link for this
      // pair already exists (self-target is not offered, both scenes exist).
      showToast('同じリンク先への有効なリンクが既にあります');
      return;
    }
    _hideSceneLinkForm();
  }

  // Builds one editable row. Rebuilt wholesale on every render — the rows
  // hold no state of their own, so there is nothing to preserve across a
  // repaint, and a stale row can never outlive the link it edits.
  function _buildSceneLinkRow(link, sourceSceneId) {
    const li = document.createElement('li');
    li.className = 'scene-link-item' + (link.enabled ? '' : ' is-disabled');
    li.dataset.linkId = link.id;

    const top = document.createElement('div');
    top.className = 'scene-link-item-row';

    const enabled = document.createElement('input');
    enabled.type = 'checkbox';
    enabled.className = 'scene-link-item-enabled';
    enabled.checked = link.enabled !== false;
    enabled.title = '有効 / 無効';
    enabled.addEventListener('change', () => {
      setSceneLinkEnabled(link.id, enabled.checked);
      // Re-enabling can be refused when another enabled link owns the pair;
      // the box must go back to what state actually says.
      renderSceneLinkPanel();
    });

    const name = document.createElement('span');
    name.className = 'scene-link-item-name';
    name.textContent = _sceneNameById(link.targetSceneId);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'scene-link-item-del';
    del.textContent = '🗑';
    del.title = 'このリンクを削除';
    del.addEventListener('click', () => deleteSceneLink(link.id));

    top.append(enabled, name, del);

    const mid = document.createElement('div');
    mid.className = 'scene-link-item-row';

    const target = document.createElement('select');
    target.className = 'scene-link-item-target';
    target.title = 'リンク先シーン';
    _fillSceneLinkTargetOptions(target, sourceSceneId, link.targetSceneId);
    target.addEventListener('change', () => {
      setSceneLinkTarget(link.id, target.value);
      renderSceneLinkPanel(); // a refused retarget must not leave the picker lying
    });

    const heading = document.createElement('input');
    heading.type = 'number';
    heading.className = 'scene-link-item-heading';
    heading.min = '0'; heading.max = '359'; heading.step = '1';
    heading.value = String(link.heading);
    heading.title = '向き (0-359°)';
    heading.addEventListener('change', () => {
      const v = Number(heading.value);
      if (Number.isFinite(v) && heading.value !== '') setSceneLinkHeading(link.id, v);
      // Repaint even when the commit was a no-op or was refused: 450 and 90
      // are the same stored heading, so the field has to snap back to the
      // canonical value instead of keeping whatever was typed.
      renderSceneLinkPanel();
    });

    const cam = document.createElement('button');
    cam.type = 'button';
    cam.className = 'scene-link-item-cam';
    cam.textContent = '📷';
    cam.title = '現在のカメラ方向を取得';
    cam.addEventListener('click', () => setSceneLinkHeading(link.id, _currentCameraHeadingDeg()));

    mid.append(target, heading, cam);

    const bottom = document.createElement('div');
    bottom.className = 'scene-link-item-row';

    const label = document.createElement('input');
    label.type = 'text';
    label.className = 'scene-link-item-label';
    label.maxLength = 60;
    label.placeholder = 'ラベル (任意)';
    label.value = link.label || '';
    label.addEventListener('change', () => {
      setSceneLinkLabel(link.id, label.value.trim());
      renderSceneLinkPanel(); // snap back when trimming made the commit a no-op
    });

    bottom.append(label);

    li.append(top, mid, bottom);
    return li;
  }

  // Repaints the panel from projectState. Safe to call at any time — it is
  // wired into renderSceneList() (scene switch/add/delete/import) and into
  // the apply* functions (link mutations, including undo/redo replay), so
  // no caller has to remember to refresh it.
  function renderSceneLinkPanel() {
    if (!sceneLinkSection || !sceneLinkListEl) return;
    const src = _currentSceneForLinks();
    sceneLinkListEl.innerHTML = '';
    // An open form outlives neither a scene switch nor the deletion of the
    // scene it was opened on. A rename leaves the id alone, so the form
    // stays up with the heading the user already captured.
    if (sceneLinkFormSourceId && (!src || src.id !== sceneLinkFormSourceId)) _hideSceneLinkForm();
    if (!src) {
      _hideSceneLinkForm();
      if (sceneLinkEmptyEl) sceneLinkEmptyEl.style.display = '';
      return;
    }
    const outgoing = projectState.sceneLinks
      .filter(l => l.sourceSceneId === src.id)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    outgoing.forEach(l => sceneLinkListEl.appendChild(_buildSceneLinkRow(l, src.id)));
    if (sceneLinkEmptyEl) sceneLinkEmptyEl.style.display = outgoing.length ? 'none' : '';
  }

  if (sceneLinkAddBtn)     sceneLinkAddBtn.addEventListener('click', _openSceneLinkForm);
  if (sceneLinkCreateBtn)  sceneLinkCreateBtn.addEventListener('click', _commitSceneLinkForm);
  if (sceneLinkCancelBtn)  sceneLinkCancelBtn.addEventListener('click', _hideSceneLinkForm);
  if (sceneLinkHeadCamBtn) sceneLinkHeadCamBtn.addEventListener('click', () => {
    if (!canMutateProject()) return;
    // Same binding rule as the commit: only write a heading into a form
    // that belongs to the scene the camera is currently looking at.
    const src = _currentSceneForLinks();
    if (!src || src.id !== sceneLinkFormSourceId) return;
    sceneLinkHeadingIn.value = String(_currentCameraHeadingDeg());
  });

  // ============================================================
  // sceneLink Viewer navigation — B4
  // (docs/SceneLink_TourGraph_Investigation.md section 9)
  // ============================================================
  // The read-only counterpart of the B3 editor above: it turns the stored
  // graph into a way to actually move between scenes. Section 9 lists link
  // display and link traversal as available to Viewer as well as Editor
  // (traversal is a viewing action, not a mutation), so this section is
  // deliberately NOT `.editor-only` and ships in viewer.html too.
  //
  // It is an ADDITIONAL route, not a replacement: the scene list, the
  // ArrowLeft/ArrowRight shortcuts and the FloorMap navigator all keep
  // working exactly as before, and this reuses their switchToScene() rather
  // than loading panoramas its own way.
  //
  // Nothing here can mutate the project: the only interactive element is a
  // button whose handler calls switchToScene(). No dirty, no history entry.
  //
  // Out of scope for B4: panorama hotspots, FloorMap link drawing, and the
  // VR Scene Ring (B5). `heading` is deliberately NOT rendered here — it is
  // reserved as the B5 input, so no direction-drawing logic is introduced
  // ahead of that.

  const sceneLinkNavSection = $('scene-link-nav-section');
  const sceneLinkNavListEl  = $('scene-link-nav-list');

  // Enabled outgoing links of the current scene whose target still resolves
  // to a real scene, in `order`. Array#sort is stable, so links sharing an
  // order keep the order they were created/imported in.
  function _navigableLinksForCurrentScene() {
    const src = _currentSceneForLinks();
    if (!src) return [];
    const byId = new Map(scenes.map(s => [s.id, s]));
    return projectState.sceneLinks
      .filter(l => l.sourceSceneId === src.id)
      .filter(l => l.enabled !== false)
      .filter(l => byId.has(l.targetSceneId))   // dangling target: not shown, not walkable
      .sort((a, b) => (a.order || 0) - (b.order || 0));
  }

  function _navigateSceneLink(link) {
    // Re-resolve at activation time rather than trusting the row: the graph
    // can have changed since it was rendered.
    const idx = scenes.findIndex(s => s.id === link.targetSceneId);
    if (idx < 0) return;
    if (idx === currentIdx) return;
    // Same call the scene list makes, including while comparing — compare
    // state is deliberately left alone here rather than inventing new
    // compare semantics for links.
    switchToScene(idx);
  }

  function _buildSceneLinkNavRow(link) {
    const target = scenes.find(s => s.id === link.targetSceneId);
    const name   = target ? target.name : '';
    const label  = (link.label || '').trim();

    const li  = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'scene-link-nav-btn';
    btn.dataset.linkId = link.id;
    btn.title = `${label || name} へ移動`;

    // Primary line is the label when there is one, the target scene name
    // otherwise; the secondary line only exists to name the destination when
    // the label alone would not.
    const primary = document.createElement('span');
    primary.className = 'scene-link-nav-label';
    primary.textContent = label || name;
    btn.appendChild(primary);
    if (label) {
      const secondary = document.createElement('span');
      secondary.className = 'scene-link-nav-target';
      secondary.textContent = name;
      btn.appendChild(secondary);
    }

    // A real <button>: focusable and Enter/Space activated for free, with
    // its visible text as the accessible name.
    btn.addEventListener('click', () => _navigateSceneLink(link));
    li.appendChild(btn);
    return li;
  }

  // Repainted from the same places the B3 panel is: renderSceneList() (scene
  // switch, add, delete, rename, import) and the applySceneLink* functions
  // (link mutations, undo/redo replay included).
  function renderSceneLinkNav() {
    if (!sceneLinkNavSection || !sceneLinkNavListEl) return;
    const usable = _navigableLinksForCurrentScene();
    sceneLinkNavListEl.innerHTML = '';
    usable.forEach(l => sceneLinkNavListEl.appendChild(_buildSceneLinkNavRow(l)));
    // Nothing to navigate to means the whole section goes away rather than
    // sitting in the sidebar as an empty box.
    sceneLinkNavSection.style.display = usable.length ? '' : 'none';
  }

  // Test-only hook, same never-read-by-production rule as
  // window.__sceneLinkTestHooks / __historyManagerForTests. Exposes only the
  // two things a UI test cannot otherwise observe: the camera-derived
  // heading the 📷 buttons write, and an explicit repaint for the import
  // path (import is driven directly in tests, bypassing renderSceneList()).
  window.__sceneLinkUiTestHooks = {
    currentCameraHeading: () => _currentCameraHeadingDeg(),
    refresh:              () => { renderSceneLinkPanel(); renderSceneLinkNav(); },
  };

  // ============================================================
  // sceneLink -> VR Scene Ring mapping — B5-1
  // (docs/SceneLink_TourGraph_Investigation.md sections 6.2.1 and 10)
  // ============================================================
  // The Scene Ring was suspended in v2.20.2 (see VR_SCENE_RING_ENABLED)
  // because _populateVrRingItems() spaces its items evenly — a synthetic
  // layout with no relation to where the linked scenes actually are, which
  // reads as disorienting in a headset. This is the replacement geometry and
  // the replacement notion of "which links belong on the ring", written as
  // pure functions so both can be pinned by Playwright without a headset.
  //
  // NOTHING here is wired into the VR runtime yet. VR_SCENE_RING_ENABLED
  // stays false, _populateVrRingItems() is untouched, no controller binding
  // moves and the minimap is unchanged — switching the ring over is B5-2 and
  // is gated on Quest 3 verification.

  // heading (marker-space) -> a point on the ring circle, in world metres.
  //
  //   sign  = source scene flipH ? 1 : -1
  //   theta = normalize(sign * heading)   <- world direction, RECOVERED first
  //   a     = normalize(theta + 90)
  //   x     = sin(a) * R,  z = -cos(a) * R
  //
  // The recovery step is the whole point. `heading` is stored in marker-space
  // (section 6.2), so a = heading + 90 is only right when flipH is false; on
  // a flipped scene it mirrors the item by 180 degrees, which is precisely
  // the disorientation that suspended the ring. Verified in 6.2.1:
  // flipH=true, heading=90 must land on -Z, and the naive form gives +Z.
  //
  // floorplan.rotationOffset is deliberately NOT applied (section 6.3): it
  // corrects how the FloorMap IMAGE is pasted relative to north and never
  // reaches world space, which is tied directly to camera theta.
  //
  // Pure: reads only its arguments, mutates nothing.
  function _sceneLinkRingPosition(link, sourceScene, radius) {
    const R    = Number.isFinite(radius) ? radius : VR_RING_RADIUS;
    const deg  = Number((link && link.heading));
    const head = _normDeg(Number.isFinite(deg) ? deg : 0);
    const sign = (sourceScene && sourceScene.flipH) ? 1 : -1;
    const theta = _normDeg(sign * head);
    const a     = _normDeg(theta + 90);
    const rad   = a * Math.PI / 180;
    return { x: Math.sin(rad) * R, z: -Math.cos(rad) * R, theta, a };
  }

  // The links that belong on the ring, in ring order, each with the position
  // above and the identity B5-2 needs to act on a selection.
  //
  // Membership is NOT defined here: it delegates to the same
  // _navigableLinksForCurrentScene() the B4 Viewer navigation list uses, so
  // the two surfaces cannot drift apart (enabled only, target must still
  // resolve, current scene as source, `order`). A scene with nothing to walk
  // to yields [] — section 10 point 5 chose "show no ring" over falling back
  // to the synthetic layout, since that layout is what was disorienting.
  //
  // Entries carry targetSceneId rather than a scene index: an index is a
  // stale identity the moment scenes are reordered or deleted, so selection
  // must re-resolve it at activation time (the same rule B4 navigation
  // follows).
  function _sceneLinkRingLayout(radius) {
    const src = _currentSceneForLinks();
    if (!src) return [];
    return _navigableLinksForCurrentScene().map(l => {
      const pos = _sceneLinkRingPosition(l, src, radius);
      return {
        linkId:        l.id,
        targetSceneId: l.targetSceneId,
        heading:       l.heading,
        label:         l.label || '',
        x:             pos.x,
        z:             pos.z,
        theta:         pos.theta,
        a:             pos.a,
      };
    });
  }

  // Test-only hook, same never-read-by-production rule as the hooks above.
  // These two functions have no production caller yet by design — B5-2 is
  // what wires them into _populateVrRingItems() — so this seam is the only
  // way to pin the contract before a headset is involved.
  // Test-only hook for the panorama orientation convention, same
  // never-read-by-production rule as the hooks above. sampledUAt() raycasts
  // the REAL sphere the app built and reports the texture u actually
  // sampled (repeat/offset applied), so a test measures the effective
  // mapping instead of restating the formula it is meant to check.
  window.__panoramaOrientationTestHooks = {
    sampledUAt: (thetaDeg, side) => {
      const mesh = side === 'a' ? sphereA : side === 'b' ? sphereB : sphere;
      if (!mesh || !mesh.material || !mesh.material.map) return null;
      const t = thetaDeg * Math.PI / 180;
      const dir = new THREE.Vector3(Math.cos(t), 0, Math.sin(t)); // equator
      const rc = new THREE.Raycaster(new THREE.Vector3(0, 0, 0), dir, 0.1, 10000);
      const hits = rc.intersectObject(mesh, false);
      if (!hits.length || !hits[0].uv) return null;
      const map = mesh.material.map;
      const sampled = map.offset.x + map.repeat.x * hits[0].uv.x;
      return ((sampled % 1) + 1) % 1;
    },
    floorRotationFor: (thetaDeg, flipH) =>
      Math.round(thetaToFloorRotation(thetaDeg * Math.PI / 180, flipH)),
    setThetaDegForTests: (thetaDeg) => { theta = thetaDeg * Math.PI / 180; },
    thetaFromHeadingForTests: (heading, sourceSceneId) =>
      _sceneLinkThetaDeg({ heading, sourceSceneId }),
    orientationVersion: () => PANORAMA_ORIENTATION_VERSION,
  };

  window.__sceneLinkRingTestHooks = {
    position:       (link, sourceScene, radius) => _sceneLinkRingPosition(link, sourceScene, radius),
    layout:         (radius) => _sceneLinkRingLayout(radius),
    radius:         () => VR_RING_RADIUS,
    featureEnabled: () => VR_SCENE_RING_ENABLED,
    // B5-2. A WebXR session cannot be created headlessly, so these run the
    // real _populateVrRingItems()/_selectVrRingItem() outside one rather
    // than letting a test reimplement them. What they cannot show is how any
    // of it looks in a headset — that stays a Quest 3 human gate.
    buildItemsForTests: () => {
      if (!threeScene) return null;
      const hadGroup = !!vrRingGroup;
      if (!hadGroup) { vrRingGroup = new THREE.Group(); threeScene.add(vrRingGroup); }
      _disposeVrRingSprites();
      _populateVrRingItems();
      const snapshot = vrRingItems.map(h => ({
        linkId: h.linkId, targetSceneId: h.targetSceneId, name: h.name,
        x: h.mesh.position.x, y: h.mesh.position.y, z: h.mesh.position.z,
        hasSceneIdx: Object.prototype.hasOwnProperty.call(h, 'sceneIdx'),
      }));
      _disposeVrRingSprites();
      if (!hadGroup) { threeScene.remove(vrRingGroup); vrRingGroup = null; }
      return snapshot;
    },
    selectForTests:   (record) => _selectVrRingItem(record),
    fadeState:        () => vrRingFadeState,
    pendingSceneIdx:  () => vrRingPendingSceneIdx,
    ringToggleExists: () => typeof _toggleVrRingEnabled !== 'undefined',
  };


  // ============================================================
  // Marker order swap — U3: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U3: マーカー番号swap)
  // ============================================================
  // Same applyXxx()/historyManager.push() separation as U1/U2, but this
  // operation touches exactly two markers (the context-menu 前へ/後ろへ
  // swap), so both markers' before/after order values are captured by the
  // caller and passed in explicitly rather than derived inside this
  // function — undo() and redo() below are just this same function called
  // with the opposite pair of values. A missing marker on either side
  // (e.g. deleted since the entry was pushed) is a silent no-op, same as
  // the other applyXxx() functions.
  function applyMarkerOrderSwap(markerIdA, orderA, markerIdB, orderB) {
    const mkA = projectState.markers.find(m => m.id === markerIdA);
    const mkB = projectState.markers.find(m => m.id === markerIdB);
    if (!mkA || !mkB) return;
    mkA.order = orderA;
    mkB.order = orderB;
    markProjectDirty('マーカー番号変更');
    renderMarkerList();
    renderFloormapCanvas();
    if (selectedMarkerId === markerIdA || selectedMarkerId === markerIdB) _updateInfoPanel();
  }

  // ============================================================
  // Bulk marker order — U4: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U4: マーカー番号一括変更)
  // ============================================================
  // Same applyXxx()/historyManager.push() separation as U1/U2/U3/U6/U9, but
  // this operation can touch an arbitrary number of markers in one user
  // gesture (direct number edit's conflict resolution, list drag reorder,
  // and the "番号を整理" resequence button can all renumber every marker on
  // the active floor plan at once) — so the snapshot is a full {id, order}
  // array for every marker on the affected floor plan, captured before and
  // after the mutation, rather than a per-field value pair. A marker id
  // missing from the live array when this replays (deleted since the entry
  // was pushed) is silently skipped, same as the other applyXxx()
  // functions. Never calls historyManager.push() itself — only the three
  // live-edit commit points (setMarkerOrder, the list drag/drop handler,
  // and resequenceMarkers) do, exactly once, each guarded so a no-op
  // gesture never pushes an entry.
  function _snapshotMarkerOrders(floorplanId) {
    return projectState.markers
      .filter(m => m.floorplanId === floorplanId)
      .map(m => ({ id: m.id, order: m.order }));
  }

  function applyMarkerOrders(orders) {
    orders.forEach(({ id, order }) => {
      const mk = projectState.markers.find(m => m.id === id);
      if (mk) mk.order = order;
    });
    markProjectDirty('マーカー番号変更');
    renderMarkerList();
    renderFloormapCanvas();
    _updateInfoPanel();
  }

  // ============================================================
  // Marker creation / deletion — U5: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U5: マーカー配置・削除)
  // ============================================================
  // isPresent=false removes the marker (a live delete, or redo replaying
  // one); isPresent=true restores it (undo of a delete, or redo replaying
  // a create). Both directions operate purely by the marker's own id
  // against projectState.markers — never rebuilding or iterating any
  // other marker — so a different marker created/deleted after this
  // entry was pushed is never read or written, structurally ruling out
  // the class of data loss the U6 required fix guarded against for scene
  // reorder. Deleting a marker never renumbers or shifts any other
  // marker's order (confirmed by reading the pre-U5 deleteSelectedMarker()
  // — it only ever filters the one marker out), so the order value the
  // deleted marker held becomes a permanent gap until "番号を整理" (U4)
  // is run; undo here simply restores the exact original marker object,
  // gap and all, matching that existing no-renumber behavior exactly.
  // Never calls historyManager.push() itself. Selecting the marker is
  // part of the replayed state, not just a live-click nicety: isPresent
  // =true always selects it (matching the live create's own selection),
  // so undo of a delete restores exactly the pre-delete visual state
  // (selection ring included) and _updateInfoPanel() shows the right
  // marker immediately, before the live commit point below runs any
  // further code of its own.
  function applyMarkerLifecycle(marker, isPresent) {
    const scene = scenes.find(s => s.id === marker.sceneId);
    if (isPresent) {
      if (!projectState.markers.some(m => m.id === marker.id)) {
        projectState.markers.push({ ...marker });
      }
      if (scene) scene.floorplanId = marker.floorplanId;
      selectedMarkerId = marker.id;
    } else {
      projectState.markers = projectState.markers.filter(m => m.id !== marker.id);
      if (selectedMarkerId === marker.id) selectedMarkerId = null;
      if (scene && !isScenePlaced(scene)) scene.floorplanId = null;
    }
    markProjectDirty(isPresent ? 'マーカー配置' : 'マーカー削除');
    renderFloormapCanvas();
    _updateInfoPanel();
    renderMarkerList();
    renderSceneList();
    renderSceneFilterBar();
    renderDashboard();
  }

  // FloorMap canvas events
  floormapCanvas.addEventListener('mousedown', (e) => {
    if (isPlacementMode) return;
    const fp = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (!fp?._renderArea) return;
    const rect = floormapCanvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (floormapCanvas.width  / rect.width);
    const cy = (e.clientY - rect.top)  * (floormapCanvas.height / rect.height);
    const mk = _findMarkerAt(cx, cy);
    if (mk) {
      isDraggingMarker = true; _dragMarkerId = mk.id;
      // U1: Undo/Redo — remember the pre-drag position so mouseup can
      // push a single history entry for the whole gesture.
      _dragMarkerStartX = mk.x; _dragMarkerStartY = mk.y;
      selectedMarkerId = mk.id;
      floormapCanvas.style.cursor = 'grabbing';
      // Switch to that scene on click (not drag)
      _markerClickX = e.clientX; _markerClickY = e.clientY;
    } else {
      selectedMarkerId = null;
    }
    renderFloormapCanvas(); _updateInfoPanel(); renderMarkerList();
  });

  let _markerClickX = 0, _markerClickY = 0;

  floormapCanvas.addEventListener('mousemove', (e) => {
    // Tooltip hover
    if (!isDraggingMarker) {
      const fp = projectState.floorplans.find(f => f.id === activeFloorplanId);
      if (fp?._renderArea) {
        const rect = floormapCanvas.getBoundingClientRect();
        const sx = floormapCanvas.width  / rect.width;
        const sy = floormapCanvas.height / rect.height;
        const cx = (e.clientX - rect.left) * sx;
        const cy = (e.clientY - rect.top)  * sy;
        const hovered = _findMarkerAt(cx, cy);
        if (hovered) {
          const sc = scenes.find(s => s.id === hovered.sceneId);
          const ttName  = hovered.name || sc?.name || '';
          const ttScene = sc?.name || '';
          floormapTooltip.innerHTML = `<strong>${_esc(ttName)}</strong>${ttScene && ttScene !== ttName ? '<br>' + _esc(ttScene) : ''}`;
          const bodyRect = floormapBody.getBoundingClientRect();
          floormapTooltip.style.left = (e.clientX - bodyRect.left + 12) + 'px';
          floormapTooltip.style.top  = (e.clientY - bodyRect.top  - 32) + 'px';
          showEl(floormapTooltip);
        } else {
          hideEl(floormapTooltip);
        }
      }
    }
    // Drag marker — position mutation only; click-to-select/navigate
    // (mousedown/mouseup below) stays available in Viewer mode, it just
    // never moves anything: no early return here on purpose, so a Viewer
    // dragging a marker still sees normal cursor/select feedback with no
    // visible "broken" drag, it simply doesn't move the marker.
    if (!isDraggingMarker || !_dragMarkerId) return;
    const fp2 = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (!fp2?._renderArea) return;
    if (!canMutateProject()) return;
    const coords = _canvasToImage(e);
    if (!coords) return;
    const mk = projectState.markers.find(m => m.id === _dragMarkerId);
    if (mk) applyMarkerPosition(mk.id, coords.x, coords.y);
  });

  floormapCanvas.addEventListener('mouseleave', () => {
    hideEl(floormapTooltip);
  });

  floormapCanvas.addEventListener('mouseup', (e) => {
    if (isDraggingMarker) {
      // If barely moved = click → navigate to scene
      const dist = Math.hypot(e.clientX - _markerClickX, e.clientY - _markerClickY);
      if (dist < 5 && _dragMarkerId) {
        const mk = projectState.markers.find(m => m.id === _dragMarkerId);
        if (mk) {
          const idx = scenes.findIndex(s => s.id === mk.sceneId);
          if (idx >= 0) switchToScene(idx);
        }
      }
      // U1: Undo/Redo — push a single entry for the whole drag gesture
      // (mousemove already applied the live position via
      // applyMarkerPosition(); this only records history once the
      // gesture is done). Gated on the same dist<5 threshold as the
      // click-to-navigate branch above: a dist<5 "click" can still cause
      // a sub-pixel position jitter via mousemove's live updates, but
      // that was never a real drag and pushing history for it would let
      // undo "restore" a position the user never intentionally set.
      if (dist >= 5 && _dragMarkerId && _dragMarkerStartX !== null) {
        const draggedId = _dragMarkerId;
        const mkAfter = projectState.markers.find(m => m.id === draggedId);
        if (mkAfter && (mkAfter.x !== _dragMarkerStartX || mkAfter.y !== _dragMarkerStartY)) {
          const oldX = _dragMarkerStartX, oldY = _dragMarkerStartY;
          const newX = mkAfter.x, newY = mkAfter.y;
          historyManager.push({
            label: 'Move marker',
            undo: () => applyMarkerPosition(draggedId, oldX, oldY),
            redo: () => applyMarkerPosition(draggedId, newX, newY),
          });
        }
      }
      isDraggingMarker = false; _dragMarkerId = null;
      _dragMarkerStartX = null; _dragMarkerStartY = null;
      floormapCanvas.style.cursor = isPlacementMode ? 'crosshair' : 'default';
      _updateInfoPanel(); renderMarkerList();
    }
  });

  floormapCanvas.addEventListener('click', (e) => {
    if (!isPlacementMode) {
      // In non-placement mode, click on marker is handled by mouseup; but check if
      // clicked on empty area to deselect — already handled in mousedown.
      return;
    }
    // Defense-in-depth: isPlacementMode can normally only become true via
    // the already-guarded togglePlacementMode(), but this is the actual
    // marker-creation entry point, so it gets its own check too.
    if (!canMutateProject()) return;
    if (currentIdx < 0 || !scenes.length) { showToast('シーンを選択してください'); return; }

    // Check if clicked on an existing marker → navigate to that scene
    const fp2 = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (fp2?._renderArea) {
      const rect2 = floormapCanvas.getBoundingClientRect();
      const cx2 = (e.clientX - rect2.left) * (floormapCanvas.width / rect2.width);
      const cy2 = (e.clientY - rect2.top)  * (floormapCanvas.height / rect2.height);
      const hitMk = _findMarkerAt(cx2, cy2);
      if (hitMk) {
        const idx = scenes.findIndex(s => s.id === hitMk.sceneId);
        if (idx >= 0) switchToScene(idx);
        selectedMarkerId = hitMk.id;
        renderFloormapCanvas(); _updateInfoPanel();
        return;
      }
    }

    const coords = _canvasToImage(e);
    if (!coords) return;
    const curScene = scenes[currentIdx];
    // Use current yaw (theta) as initial rotation; snap to 15° increments
    const initialRot = Math.round(thetaToFloorRotation(theta, curScene.flipH || false) / 15) * 15 % 360;
    let mk = projectState.markers.find(m => m.floorplanId === activeFloorplanId && m.sceneId === curScene.id);
    const isNew = !mk;
    if (mk) {
      // Existing marker on this scene/floor plan: re-placing it moves it.
      // U5 Required Fix (review #4891276690): this click-based reposition
      // used to be untracked, which let an older, still-tracked create
      // entry for this same marker resurrect a stale position on redo
      // after this untracked move (create at P1 [tracked] -> reposition
      // to P2 [untracked] -> undo replays the create's P1 snapshot,
      // removing the marker -> redo recreates it at P1, silently losing
      // P2). Now routed through the same U1 applyMarkerPosition()/
      // applyMarkerRotation() apply functions the drag-based move and
      // rotate-button paths already use — position and rotation change
      // atomically as a single user gesture here, so both are replayed
      // together as exactly one history entry.
      const markerId = mk.id;
      const oldX = mk.x, oldY = mk.y, oldRotation = mk.rotation || 0;
      const newX = coords.x, newY = coords.y, newRotation = initialRot;
      curScene.floorplanId = activeFloorplanId;
      selectedMarkerId = markerId;
      if (newX === oldX && newY === oldY && newRotation === oldRotation) {
        // Genuine no-op (re-placing at the exact same spot/orientation) —
        // no mutation, no history push.
        renderFloormapCanvas();
        _updateInfoPanel();
      } else {
        applyMarkerPosition(markerId, newX, newY);
        applyMarkerRotation(markerId, newRotation);
        renderMarkerList();
        renderSceneList();
        renderSceneFilterBar();
        historyManager.push({
          label: 'Reposition marker',
          undo: () => { applyMarkerPosition(markerId, oldX, oldY); applyMarkerRotation(markerId, oldRotation); },
          redo: () => { applyMarkerPosition(markerId, newX, newY); applyMarkerRotation(markerId, newRotation); },
        });
      }
    } else {
      mk = { id: genId(), floorplanId: activeFloorplanId, sceneId: curScene.id,
             x: coords.x, y: coords.y, rotation: initialRot, name: curScene.name,
             order: _nextMarkerOrder() };
      applyMarkerLifecycle(mk, true);
      historyManager.push({
        label: 'Place marker',
        undo: () => applyMarkerLifecycle(mk, false),
        redo: () => applyMarkerLifecycle(mk, true),
      });
    }
    showToast(`「${curScene.name}」のマーカーを配置しました（向き: ${initialRot}°）`);
  });

  function togglePlacementMode() {
    if (!assertEditorMode('マーカー配置モード')) return;
    isPlacementMode = !isPlacementMode;
    if (floormapPlaceBtn) floormapPlaceBtn.classList.toggle('active', isPlacementMode);
    floormapCanvas.classList.toggle('placement-mode', isPlacementMode);
    floormapPlaceHint.style.display = isPlacementMode ? '' : 'none';
    if (isPlacementMode) showToast('マーカー配置モード: 平面図をクリックして配置');
  }

  function toggleFloormapCollapse() {
    isFloormapCollapsed = !isFloormapCollapsed;
    floormapNavigator.classList.toggle('collapsed', isFloormapCollapsed);
    floormapToggleBtn.textContent = isFloormapCollapsed ? '+' : '−';
    floormapToggleBtn.title = isFloormapCollapsed ? '展開する' : '折りたたむ';
  }

  function toggleFloormapExpand() {
    isFloormapExpanded = !isFloormapExpanded;
    floormapNavigator.classList.toggle('expanded', isFloormapExpanded);
    requestAnimationFrame(() => {
      const w = floormapBody.clientWidth;
      const h = floormapBody.clientHeight;
      if (w > 0 && h > 0) { floormapCanvas.width = w; floormapCanvas.height = h; }
      renderFloormapCanvas();
    });
  }

  function rotateSelectedMarker(delta) {
    const mk = projectState.markers.find(m => m.id === selectedMarkerId);
    if (!mk) return;
    if (!assertEditorMode('マーカー回転')) return;
    const markerId = mk.id;
    const oldRotation = mk.rotation || 0;
    const newRotation = (oldRotation + delta + 360) % 360;
    applyMarkerRotation(markerId, newRotation);
    renderMarkerList();
    historyManager.push({
      label: 'Rotate marker',
      undo: () => applyMarkerRotation(markerId, oldRotation),
      redo: () => applyMarkerRotation(markerId, newRotation),
    });
  }

  function deleteSelectedMarker() {
    if (!selectedMarkerId) return;
    if (!assertEditorMode('マーカー削除')) return;
    const mk = projectState.markers.find(m => m.id === selectedMarkerId);
    if (mk) {
      const markerSnapshot = { ...mk };
      applyMarkerLifecycle(markerSnapshot, false);
      historyManager.push({
        label: 'Delete marker',
        undo: () => applyMarkerLifecycle(markerSnapshot, true),
        redo: () => applyMarkerLifecycle(markerSnapshot, false),
      });
    } else {
      selectedMarkerId = null;
      renderFloormapCanvas(); _updateInfoPanel(); renderMarkerList();
      renderSceneList(); renderSceneFilterBar(); renderDashboard();
    }
    showToast('マーカーを削除しました');
  }

  // FloorMap size presets
  const FM_LS_KEY = 'archview360.floormapWidth';
  function _applyFloormapWidth(w) {
    floormapNavigator.style.width = w + 'px';
    // Resize canvas to fit new body width
    requestAnimationFrame(() => {
      const bw = floormapBody.clientWidth;
      const bh = floormapBody.clientHeight;
      if (bw > 0 && bh > 0) { floormapCanvas.width = bw; floormapCanvas.height = bh; }
      renderFloormapCanvas();
    });
  }

  floormapNavigator.querySelectorAll('.floormap-size-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const w = parseInt(btn.dataset.size, 10);
      _applyFloormapWidth(w);
      try { localStorage.setItem(FM_LS_KEY, w); } catch {}
    });
  });

  // Restore saved width
  try {
    const saved = parseInt(localStorage.getItem(FM_LS_KEY), 10);
    if (saved >= 240 && saved <= 700) floormapNavigator.style.width = saved + 'px';
  } catch {}

  // Drag resize handle (top edge → resize height of floormap-body)
  const floormapResizeHandle     = document.getElementById('floormap-resize-handle');
  const floormapResizeHandleLeft = document.getElementById('floormap-resize-handle-left');
  let _fmResizing = false, _fmResizeStartY = 0, _fmResizeStartH = 0;
  floormapResizeHandle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    _fmResizing = true;
    _fmResizeStartY = e.clientY;
    _fmResizeStartH = floormapBody.clientHeight;
    document.addEventListener('mousemove', _fmResizeMove);
    document.addEventListener('mouseup',   _fmResizeUp);
  });
  function _fmResizeMove(e) {
    if (!_fmResizing) return;
    const dy = _fmResizeStartY - e.clientY; // dragging up increases height
    const newH = Math.max(100, Math.min(window.innerHeight * 0.7, _fmResizeStartH + dy));
    floormapBody.style.height = newH + 'px';
    floormapCanvas.width  = floormapBody.clientWidth;
    floormapCanvas.height = newH;
    renderFloormapCanvas();
  }
  function _fmResizeUp() {
    _fmResizing = false;
    document.removeEventListener('mousemove', _fmResizeMove);
    document.removeEventListener('mouseup',   _fmResizeUp);
    try { localStorage.setItem('archview360.floormapHeight', floormapBody.clientHeight); } catch {}
  }

  // Drag resize handle (left edge → resize width)
  let _fmResizingW = false, _fmResizeStartX = 0, _fmResizeStartW = 0;
  floormapResizeHandleLeft.addEventListener('mousedown', (e) => {
    e.preventDefault();
    _fmResizingW = true;
    _fmResizeStartX = e.clientX;
    _fmResizeStartW = floormapNavigator.offsetWidth;
    document.addEventListener('mousemove', _fmResizeMoveW);
    document.addEventListener('mouseup',   _fmResizeUpW);
  });
  function _fmResizeMoveW(e) {
    if (!_fmResizingW) return;
    const dx = _fmResizeStartX - e.clientX; // dragging left increases width
    const newW = Math.max(240, Math.min(window.innerWidth * 0.85, _fmResizeStartW + dx));
    floormapNavigator.style.width = newW + 'px';
    requestAnimationFrame(() => {
      const bw = floormapBody.clientWidth;
      const bh = floormapBody.clientHeight;
      if (bw > 0 && bh > 0) { floormapCanvas.width = bw; floormapCanvas.height = bh; }
      renderFloormapCanvas();
    });
  }
  function _fmResizeUpW() {
    _fmResizingW = false;
    document.removeEventListener('mousemove', _fmResizeMoveW);
    document.removeEventListener('mouseup',   _fmResizeUpW);
    try { localStorage.setItem(FM_LS_KEY, floormapNavigator.offsetWidth); } catch {}
  }

  // Restore saved height
  try {
    const savedH = parseInt(localStorage.getItem('archview360.floormapHeight'), 10);
    if (savedH >= 100) floormapBody.style.height = savedH + 'px';
  } catch {}

  // ============================================================
  // FloorMap orientation operations — U2: Undo/Redo expansion
  // (docs/UndoRedo_Expansion_Implementation_Plan.md U2: FloorMap方位補正)
  // ============================================================
  // Same shape as applyMarkerPosition()/applyMarkerRotation()/
  // applyMarkerName() (U1) and the original 3 operations: a single point
  // that mutates the floorplan and refreshes every place that currently
  // displays it, used both for a live user edit and for undo/redo
  // replaying a past change. Never calls historyManager.push() itself —
  // only the live-edit commit points below do, at the single point a
  // user actually confirms a change — so undo()/redo() (which call this
  // function) can never record a new history entry while replaying one.
  // Always marks the project dirty, including when called from undo/redo,
  // matching the existing operations' same rule. A missing floorplan
  // (e.g. deleted since the entry was pushed) is a silent no-op, matching
  // applySceneName()'s `if (!s) return;` guard. Only refreshes the
  // orient-bar display elements when the target floorplan is the one
  // currently active — they display whichever floorplan is active, which
  // may differ from the one an undo/redo is replaying (e.g. the user
  // switched FloorMap tabs in between), same as U1's
  // `if (selectedMarkerId === markerId) _updateInfoPanel();` pattern.
  function applyFloorMapOrientation(floorplanId, rotationOffset) {
    const fp = projectState.floorplans.find(f => f.id === floorplanId);
    if (!fp) return;
    fp.rotationOffset = rotationOffset;
    markProjectDirty('平面図の方位補正');
    if (floorplanId === activeFloorplanId) {
      if (floormapOrientVal) floormapOrientVal.textContent = `${fp.rotationOffset}°`;
      if (floormapOrientPreset) floormapOrientPreset.value = String(fp.rotationOffset);
    }
    renderFloormapCanvas();
  }

  // FloorMap button wiring
  if (floormapOrientL) floormapOrientL.addEventListener('click', () => _adjustOrientOffset(-15));
  if (floormapOrientR) floormapOrientR.addEventListener('click', () => _adjustOrientOffset(+15));
  if (floormapOrientPreset) floormapOrientPreset.addEventListener('change', () => {
    if (!assertEditorMode('平面図の方位補正')) return;
    const fp = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (!fp) return;
    const floorplanId = fp.id;
    const oldRotation = fp.rotationOffset || 0;
    const newRotation = parseInt(floormapOrientPreset.value, 10);
    if (newRotation === oldRotation) return; // no real change — no mutation, no dirty, no history
    applyFloorMapOrientation(floorplanId, newRotation);
    historyManager.push({
      label: 'FloorMap orientation',
      undo: () => applyFloorMapOrientation(floorplanId, oldRotation),
      redo: () => applyFloorMapOrientation(floorplanId, newRotation),
    });
  });
  function _adjustOrientOffset(delta) {
    if (!assertEditorMode('平面図の方位補正')) return;
    const fp = projectState.floorplans.find(f => f.id === activeFloorplanId);
    if (!fp) return;
    const floorplanId = fp.id;
    const oldRotation = fp.rotationOffset || 0;
    const newRotation = (oldRotation + delta + 360) % 360;
    if (newRotation === oldRotation) return; // no real change — no mutation, no dirty, no history
    applyFloorMapOrientation(floorplanId, newRotation);
    historyManager.push({
      label: 'FloorMap orientation',
      undo: () => applyFloorMapOrientation(floorplanId, oldRotation),
      redo: () => applyFloorMapOrientation(floorplanId, newRotation),
    });
  }
  if (floormapPlaceBtn) floormapPlaceBtn.addEventListener('click', togglePlacementMode);
  floormapToggleBtn.addEventListener('click', toggleFloormapCollapse);
  $('floormap-reseq-btn')?.addEventListener('click', resequenceMarkers);
  if (floormapRotL) floormapRotL.addEventListener('click', () => rotateSelectedMarker(-15));
  if (floormapRotR) floormapRotR.addEventListener('click', () => rotateSelectedMarker(+15));
  if (floormapDelMk) floormapDelMk.addEventListener('click', deleteSelectedMarker);

  // Rename button: make info-name div editable
  if (floormapRenameBtn) floormapRenameBtn.addEventListener('click', () => {
    // Defense-in-depth: this button lives inside .floormap-info-actions
    // (editor-only in CSS) and the context-menu path to it is already
    // gated, but the handler itself had no independent check — add one so
    // a hidden-element/programmatic click can't enable editing in Viewer.
    if (!canMutateProject()) return;
    floormapInfoName.contentEditable = 'true';
    floormapInfoName.focus();
    const r = document.createRange();
    r.selectNodeContents(floormapInfoName);
    const sel = window.getSelection();
    sel.removeAllRanges(); sel.addRange(r);
  });
  floormapInfoName.addEventListener('dblclick', () => {
    if (!canMutateProject()) return;
    floormapInfoName.contentEditable = 'true';
    floormapInfoName.focus();
    const r = document.createRange();
    r.selectNodeContents(floormapInfoName);
    const sel = window.getSelection();
    sel.removeAllRanges(); sel.addRange(r);
  });
  floormapInfoName.addEventListener('blur', () => {
    floormapInfoName.contentEditable = 'false';
    if (!canMutateProject()) return;
    const mk = projectState.markers.find(m => m.id === selectedMarkerId);
    if (mk) {
      const trimmed = floormapInfoName.textContent.trim();
      if (trimmed && trimmed !== mk.name) {
        const markerId = mk.id, oldName = mk.name, newName = trimmed;
        applyMarkerName(markerId, newName);
        historyManager.push({
          label: 'Rename marker',
          undo: () => applyMarkerName(markerId, oldName),
          redo: () => applyMarkerName(markerId, newName),
        });
      }
      floormapInfoName.textContent = mk.name || '';
      renderMarkerList();
    }
  });
  floormapInfoName.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); floormapInfoName.blur(); }
    if (e.key === 'Escape') { floormapInfoName.contentEditable = 'false'; _updateInfoPanel(); }
  });

  // Floor plan file input
  if (addFloorplanBtn) addFloorplanBtn.addEventListener('click', () => floorplanInput.click());
  floorplanInput.addEventListener('change', () => {
    if (floorplanInput.files.length) handleFloorplanFiles(floorplanInput.files);
    floorplanInput.value = '';
  });

  // Group picker add button wiring
  const groupPickerInput  = $('group-picker-input');
  const groupPickerAddBtn = $('group-picker-add-btn');
  if (groupPickerInput && groupPickerAddBtn) {
    groupPickerAddBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!assertEditorMode('グループ作成')) return;
      const name = groupPickerInput.value.trim();
      if (!name) return;
      const group = { id: genId(), name };
      projectState.groups.push(group);
      if (_groupPickerSceneIdx >= 0 && scenes[_groupPickerSceneIdx]) {
        scenes[_groupPickerSceneIdx].groupId = group.id;
      }
      markProjectDirty('グループ作成');
      groupPickerInput.value = '';
      closeGroupPicker();
      renderSceneList();
      renderDashboard();
    });
    groupPickerInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); groupPickerAddBtn.click(); }
      if (e.key === 'Escape') { e.stopPropagation(); closeGroupPicker(); }
    });
    groupPickerInput.addEventListener('click', (e) => e.stopPropagation());
  }

  // ============================================================
  // Project Info Modal (v2.5)
  // ============================================================
  function openProjectInfoModal() {
    // project-info-btn (the only caller) is already editor-only in the DOM;
    // guard here too so a hidden-element/programmatic call can't surface
    // this editing-oriented modal in Viewer (saveProjectInfo() is guarded
    // independently, but the dialog itself should never appear either).
    if (!assertEditorMode('プロジェクト情報編集')) return;
    $('pi-name').value   = projectState.projectName || '';
    $('pi-client').value = projectState.projectInfo.client || '';
    $('pi-author').value = projectState.projectInfo.author || '';
    $('pi-date').value   = projectState.projectInfo.date   || '';
    $('pi-notes').value  = projectState.projectInfo.notes  || '';
    showEl($('project-info-modal'));
  }

  function closeProjectInfoModal() { hideEl($('project-info-modal')); }

  function saveProjectInfo() {
    if (!assertEditorMode('プロジェクト情報保存')) return;
    const name = $('pi-name').value.trim();
    if (name) projectState.projectName = name;
    projectState.projectInfo.client = $('pi-client').value.trim();
    projectState.projectInfo.author = $('pi-author').value.trim();
    projectState.projectInfo.date   = $('pi-date').value;
    projectState.projectInfo.notes  = $('pi-notes').value.trim();
    markProjectDirty('プロジェクト情報保存');
    closeProjectInfoModal();
    showToast('プロジェクト情報を保存しました');
  }

  const projectInfoBtn = $('project-info-btn');
  if (projectInfoBtn) projectInfoBtn.addEventListener('click', openProjectInfoModal);
  const piCloseBtn = $('pi-close-btn');
  const piCancelBtn = $('pi-cancel-btn');
  const piSaveBtn = $('pi-save-btn');
  if (piCloseBtn) piCloseBtn.addEventListener('click', closeProjectInfoModal);
  if (piCancelBtn) piCancelBtn.addEventListener('click', closeProjectInfoModal);
  if (piSaveBtn) piSaveBtn.addEventListener('click', saveProjectInfo);
  const projectInfoModalEl = $('project-info-modal');
  if (projectInfoModalEl) {
    projectInfoModalEl.addEventListener('click', (e) => {
      if (e.target === projectInfoModalEl) closeProjectInfoModal();
    });
  }

  // ============================================================
  // JSON Export
  // ============================================================
  // Identifies which panorama orientation convention a project was written
  // under. Version 1 (the absent value) is everything exported before the
  // v2.24 fix, when the default sphere sample was mirrored and scene.flipped
  // therefore meant the opposite of what it does now. Deliberately a single
  // narrow field rather than a schema-wide version: it only has to answer
  // "does scene.flipped need inverting on the way in".
  const PANORAMA_ORIENTATION_VERSION = 2;

  function _buildProjectData() {
    return {
      appVersion:  '2.23.0',
      exportedAt:  new Date().toISOString(),
      panoramaOrientationVersion: PANORAMA_ORIENTATION_VERSION,
      projectName: projectState.projectName,
      projectInfo: { ...projectState.projectInfo },
      scenes: scenes.map(s => ({
        id:          s.id,
        name:        s.name,
        fileName:    s.fileName || `${s.name}.jpg`,
        flipped:     s.flipH || false,
        floorplanId: s.floorplanId || null,
        groupId:     s.groupId     || null,
      })),
      groups: projectState.groups.map(g => ({ ...g })),
      floorplans: projectState.floorplans.map(f => ({
        id:             f.id,
        name:           f.name,
        fileName:       f.fileName,
        rotationOffset: f.rotationOffset || 0,
      })),
      markers: projectState.markers.map((m, i) => ({ ...m, order: m.order || (i + 1) })),
      // B2: additive and optional — an older build simply ignores this key,
      // and a project written before B2 imports as an empty graph.
      sceneLinks: projectState.sceneLinks.map(l => ({ ...l })),
      // 3D models: additive and optional like sceneLinks. Only the names and
      // sizes are written; the glbs themselves go into the ZIP (models/<id>/).
      models: projectState.models.map(m => ({
        id: m.id, name: m.name, mode: m.mode,
        files: m.files.map(f => ({ fileName: f.fileName, size: f.size })),
      })),
      compareSets: _loadCompareSets(),
    };
  }

  function exportProjectJSON() {
    if (!assertEditorMode('JSON書き出し')) return;
    const data = _buildProjectData();
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = 'archview360-project.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    // Browsers give no reliable "saved to disk" signal for a download; per
    // this app's existing save UX, reaching this point (blob built, download
    // triggered without throwing) is treated as save success — see PR body.
    markProjectClean('JSON書き出し');
    showToast('プロジェクトをJSONとして書き出しました（画像データは含まれません）');
  }

  // ============================================================
  // ZIP Project Package Export (v2.12)
  // ============================================================
  function _pad2(n) { return String(n).padStart(2, '0'); }

  async function exportProjectPackage() {
    if (!assertEditorMode('ZIPパッケージ書き出し')) return;
    if (typeof JSZip === 'undefined') { showGlobalError('JSZipの読み込みに失敗しました。'); return; }
    if (!scenes.length) { showToast('書き出すシーンがありません'); return; }
    // The whole ZIP is built in the browser's memory: say how big it gets
    // before starting, ask past 1 GB, stop past 2 GB.
    const _sizeOf = (e) => (e.file ? e.file.size : 0);
    const totalBytes = scenes.reduce((a, x) => a + _sizeOf(x), 0)
      + projectState.floorplans.reduce((a, x) => a + _sizeOf(x), 0)
      + projectState.models.reduce((a, m) => a + m.files.reduce((b, f) => b + (f.file ? f.file.size : 0), 0), 0);
    if (totalBytes > ZIP_MAX_BYTES) {
      showGlobalError(`ZIPが大きすぎます（約 ${_fmtMB(totalBytes)}）。2 GB までにしてください（3Dモデルの組を分けるなど）。`);
      return;
    }
    if (totalBytes > ZIP_WARN_BYTES && !confirm(`ZIPは約 ${_fmtMB(totalBytes)} になります。作るのに時間とメモリがかかります。書き出しますか？`)) return;
    showToast(`パッケージを作成中…（約 ${_fmtMB(totalBytes)}）`);
    try {
      const zip = new JSZip();
      const data = _buildProjectData();
      const missing = [];

      const fetchBlob = async (blobUrl) => {
        const res = await fetch(blobUrl);
        return res.blob();
      };
      // Prefer the originally retained File object; fall back to re-fetching the blob: URL
      // (covers scenes/floorplans restored before v2.12, where `.file` may be absent).
      const resolveBlob = (entity) => entity.file ? Promise.resolve(entity.file) : fetchBlob(entity.blobUrl);

      for (const s of scenes) {
        try {
          const blob = await resolveBlob(s);
          zip.file(`panoramas/${s.fileName || (s.name + '.jpg')}`, blob);
        } catch {
          missing.push(s.fileName || s.name);
        }
      }
      for (const f of projectState.floorplans) {
        try {
          const blob = await resolveBlob(f);
          zip.file(`floorplans/${f.fileName}`, blob);
        } catch {
          missing.push(f.fileName);
        }
      }

      // glbs are stored as they are: KTX2 / meshopt data hardly shrinks, and a
      // stored entry can be read straight from the ZIP file later (see
      // _zipEntryBlob), without loading it into memory.
      for (const m of projectState.models) {
        for (const f of m.files) {
          if (f.file) zip.file(`models/${m.id}/${f.fileName}`, f.file, { binary: true, compression: 'STORE' });
          else missing.push(f.fileName);
        }
      }

      zip.file('project.json', JSON.stringify(data, null, 2));
      zip.file('README.txt',
        'ArchView360 Project Package\n' +
        '============================\n\n' +
        'このZIPには以下が含まれます:\n' +
        '  - project.json      : シーン構成・マーカー・比較セットなどの設定\n' +
        '  - panoramas/         : パノラマ画像\n' +
        '  - floorplans/        : 平面図画像\n' +
        '  - models/            : 3Dモデル（GLB）。組ごとのフォルダに、圧縮せずに入っています\n\n' +
        '3Dモデルについて:\n' +
        '  3Dモデルの入ったZIPを古い版のArchView360で開くと、3Dモデルだけが無視されます。\n' +
        '  その版で書き出し直すと、3Dモデルは入りません。\n\n' +
        '開き方:\n' +
        '  ArchView360 (index.html) を開き、この ZIP ファイルをそのまま\n' +
        '  ドラッグ＆ドロップしてください。画像・平面図・設定がまとめて復元されます。\n\n' +
        'すべての処理はブラウザ内で行われ、外部送信は行われません。\n' +
        `書き出し日時: ${new Date().toISOString()}\n`
      );

      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      const now = new Date();
      const stamp = `${now.getFullYear()}${_pad2(now.getMonth()+1)}${_pad2(now.getDate())}_${_pad2(now.getHours())}${_pad2(now.getMinutes())}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ArchView360_Project_${stamp}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      // Same "no reliable disk-save signal" constraint as JSON export — see
      // exportProjectJSON() and PR body.
      markProjectClean('ZIPパッケージ書き出し');

      if (missing.length) {
        showToast(`パッケージを書き出しました（一部画像が取得できませんでした: ${missing.join(', ')}）`);
      } else {
        showToast('パッケージ(ZIP)を書き出しました');
      }
    } catch (err) {
      showGlobalError(`パッケージの書き出しに失敗しました: ${err.message}`);
    }
  }

  // ============================================================
  // JSON Import
  // ============================================================
  function openImportJSON() { jsonImportInput.click(); }

  jsonImportInput.addEventListener('change', () => {
    const f = jsonImportInput.files[0];
    if (!f) return;
    jsonImportInput.value = '';
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        _importData = JSON.parse(e.target.result);
        _showImportModal();
      } catch {
        showGlobalError('JSONファイルの解析に失敗しました。');
      }
    };
    reader.readAsText(f);
  });

  function _showImportModal() {
    if (!_importData) return;
    const sceneFiles = (_importData.scenes     || []).map(s => s.fileName);
    const fpFiles    = (_importData.floorplans || []).map(f => f.fileName);
    const sceneCount = _importData.scenes?.length     || 0;
    const fpCount    = _importData.floorplans?.length || 0;
    const mkCount    = _importData.markers?.length    || 0;
    const csCount    = _importData.compareSets?.length || 0;
    const modelFiles = _modelsFromData(_importData).flatMap(m => m.files.map(f => f.fileName));
    const totalFiles = sceneFiles.length + fpFiles.length + modelFiles.length;

    const panoList = sceneFiles.map(fn =>
      `<li class="import-file-item"><span class="import-file-cat">🖼️</span>${_esc(fn)}</li>`
    ).join('');
    const fpList = fpFiles.map(fn =>
      `<li class="import-file-item"><span class="import-file-cat">🗺️</span>${_esc(fn)}</li>`
    ).join('');
    const modelList = modelFiles.map(fn =>
      `<li class="import-file-item"><span class="import-file-cat">🧊</span>${_esc(fn)}</li>`
    ).join('');

    importModalBody.innerHTML =
      `<div class="import-summary">` +
        `<span class="import-badge">シーン ${sceneCount}</span>` +
        `<span class="import-badge">平面図 ${fpCount}</span>` +
        `<span class="import-badge">マーカー ${mkCount}</span>` +
        `<span class="import-badge">比較セット ${csCount}</span>` +
        (modelFiles.length ? `<span class="import-badge">3Dモデル ${_modelsFromData(_importData).length}</span>` : '') +
      `</div>` +
      `<p class="import-files-label">必要な画像ファイル（合計 ${totalFiles} 件）— 同名ファイルを選択してください</p>` +
      `<ul class="import-files-list">` +
        (panoList || `<li class="import-file-item import-file-none">パノラマ画像なし</li>`) +
        (fpList   || '') +
        (modelList || '') +
      `</ul>` +
      `<p class="import-note">ℹ️ JSONには画像データが含まれません。ファイル名が完全一致したものだけ復元されます。別PCで復元するには画像ファイル一式が必要です。</p>`;

    importUploadBtn.textContent = '画像ファイルを選択して復元';
    showEl(importModal);
  }

  // modelFiles (ZIP only): Map of `${id}/${fileName}` -> File, so that two sets
  // may hold glbs of the same name. From JSON, glbs are matched by name.
  async function _doImportWithFiles(fileList, modelFiles = null) {
    if (!_importData) return;
    // Same "open into empty project" exception as handleFiles(): restoring
    // a JSON/ZIP into an empty viewer is viewing a file, not editing one.
    // Importing into an already-loaded project merges/overwrites existing
    // scenes/floorplans/markers, which is editing and requires Editor.
    // Covers both the JSON-only path and the ZIP path (_doImportZipPackage
    // delegates to this same function).
    const projectWasEmpty = !scenes.length && !projectState.floorplans.length;
    if (!projectWasEmpty && !assertEditorMode('JSON/ZIP読み込み')) return;
    // Importing into a non-empty project can overwrite projectInfo/
    // projectName and any marker sharing an id with the imported data, so
    // it goes through the same 'replace-project' confirmation as any other
    // project-replacing operation. Opening into an empty project never
    // reaches here (nothing to lose), so it's never gated.
    if (!projectWasEmpty) {
      const result = await confirmUnsavedChanges('replace-project');
      if (result === 'cancel') return;
    }
    const fileMap = {};
    Array.from(fileList).forEach(f => { fileMap[f.name] = f; });

    // Restore groups (v2.5) — before scenes so groupId references work
    const importedGroups = _importData.groups || [];
    const existingGroupIds = new Set(projectState.groups.map(g => g.id));
    importedGroups.forEach(g => {
      if (!existingGroupIds.has(g.id)) projectState.groups.push({ id: g.id, name: g.name });
    });

    // Restore scenes
    let restoredScenes = 0;
    const newScenes = [];
    // v2.24 orientation migration. A project written before the fix was
    // saved under the mirrored default, where flipped=true was the UPRIGHT
    // state; under the corrected convention that is flipped=false. Inverting
    // the flag on the way in is what makes such a project keep looking
    // exactly as it did.
    //
    // marker.rotation and sceneLink.heading are deliberately NOT touched:
    // they store (180 - real azimuth), which is independent of the
    // convention, and the sign in thetaToFloorRotation() flipped along with
    // the texture default — so they stay correct untouched, and rewriting
    // them would double-correct.
    //
    // applySceneFlip() is likewise NOT used here. It re-encodes outgoing
    // sceneLink headings because a USER flip must preserve world direction;
    // a migration is not a flip of the scene, it is the same scene described
    // in the new convention, so re-encoding would corrupt every heading.
    const _legacyOrientation = (_importData.panoramaOrientationVersion || 1) < PANORAMA_ORIENTATION_VERSION;
    (_importData.scenes || []).forEach(sd => {
      const file = fileMap[sd.fileName];
      if (!file) return;
      const blobUrl = URL.createObjectURL(file);
      const storedFlip = sd.flipped || false;
      const scene = {
        id: sd.id, name: sd.name, fileName: sd.fileName, blobUrl, file, // v2.12: retained for ZIP package export
        flipH: _legacyOrientation ? !storedFlip : storedFlip, thumbUrl: null,
        floorplanId: sd.floorplanId || null, // v2.5
        groupId:     sd.groupId     || null, // v2.5
      };
      newScenes.push(scene);
      restoredScenes++;
      generateThumb(blobUrl, (dataUrl) => { scene.thumbUrl = dataUrl; renderSceneList(); });
    });

    // Restore floor plans
    let restoredFPs = 0;
    const newFPs = [];
    (_importData.floorplans || []).forEach(fd => {
      const file = fileMap[fd.fileName];
      if (!file) return;
      const blobUrl = URL.createObjectURL(file);
      const imgEl   = new Image();
      imgEl.onload  = () => renderFloormapCanvas();
      imgEl.src     = blobUrl;
      newFPs.push({ id: fd.id, name: fd.name, fileName: fd.fileName, blobUrl, file, imgEl, rotationOffset: fd.rotationOffset || 0 });
      restoredFPs++;
    });

    // Apply
    if (newScenes.length) {
      const wasEmpty = !scenes.length;
      scenes.push(...newScenes);
      if (wasEmpty) {
        showViewerLayout(); initThree();
        requestAnimationFrame(() => { fitSingleCanvas(); switchToScene(0); });
        renderCompareSets();
      } else {
        renderSceneList(); updateCompareBtns();
      }
    }

    if (newFPs.length) {
      projectState.floorplans.push(...newFPs);
      if (!activeFloorplanId) activeFloorplanId = newFPs[0].id;
      renderFloorplanList();
    }

    // 3D models — kept even when a glb is missing, so that the set and its
    // name survive a JSON import; the row then says how many are missing.
    // Same merge rule as markers: a set of the same id is replaced.
    const newModels = _modelsFromData(_importData);
    let restoredModelFiles = 0;
    for (const m of newModels) {
      for (const f of m.files) {
        const got = modelFiles ? modelFiles.get(`${m.id}/${f.fileName}`) : fileMap[f.fileName];
        if (got && _isGlbFile(got)) { f.file = got; f.size = got.size; restoredModelFiles++; }
      }
    }
    for (const m of newModels) {
      const had = projectState.models.find(x => x.id === m.id);
      if (!had) continue;
      for (const f of m.files) {
        if (f.file) continue;
        const kept = had.files.find(x => x.fileName === f.fileName && x.file);
        if (kept) { f.file = kept.file; f.size = kept.size; }
      }
    }
    if (newModels.length && scenes.length) {
      const ids = new Set(newModels.map(m => m.id));
      projectState.models = [...projectState.models.filter(m => !ids.has(m.id)), ...newModels];
      renderModelList();
    }

    // Markers — use restored scene/FP IDs (JSON IDs preserved)
    const validSceneIds = new Set(scenes.map(s => s.id));
    const validFpIds    = new Set(projectState.floorplans.map(f => f.id));
    // Build scene lookup for name fallback
    const sceneNameById = {};
    [...scenes, ...newScenes].forEach(s => { sceneNameById[s.id] = s.name; });

    const newMarkers = (_importData.markers || []).filter(m =>
      validSceneIds.has(m.sceneId) && validFpIds.has(m.floorplanId)
    ).map((m, i) => ({
      ...m,
      name:  m.name  || sceneNameById[m.sceneId] || '',
      order: m.order || (i + 1), // auto-fill order for old JSON (v2.7)
    }));
    // Merge: remove existing markers with same id, then push new
    const newMarkerIds = new Set(newMarkers.map(m => m.id));
    projectState.markers = [
      ...projectState.markers.filter(m => !newMarkerIds.has(m.id)),
      ...newMarkers,
    ];
    const restoredMk = newMarkers.length;

    // sceneLinks (B2) — after scenes are restored, so endpoint validation
    // can resolve against the real scene set.
    const restoredLinks = _restoreSceneLinksFromData(_importData).length;
    void restoredLinks;

    // Compare sets
    let restoredCs = 0;
    if (_importData.compareSets?.length) {
      _saveCompareSetsToStorage(_importData.compareSets);
      restoredCs = _importData.compareSets.length;
      setTimeout(() => renderCompareSets(), 0);
    }

    if (_importData.projectName) projectState.projectName = _importData.projectName;
    // Restore project info (v2.5)
    if (_importData.projectInfo) {
      projectState.projectInfo = { ...projectState.projectInfo, ..._importData.projectInfo };
    }

    // Rebuild scene.floorplanId from markers (v2.7: marker-based source of truth)
    scenes.forEach(s => {
      const mk = projectState.markers.find(m => m.sceneId === s.id);
      if (mk) s.floorplanId = mk.floorplanId;
      else if (!projectState.floorplans.some(f => f.id === s.floorplanId)) s.floorplanId = null;
    });

    renderFloormap();
    renderSceneFilterBar();
    renderDashboard();
    hideEl(importModal);
    _importData = null;
    // Opening into an empty project is a load (clean); merging into an
    // already-loaded one is an edit (dirty) — same "open vs add" split as
    // handleFiles().
    if (projectWasEmpty) markProjectClean('プロジェクトを開く');
    else markProjectDirty('JSON/ZIP読み込み');
    showToast(`復元完了: シーン ${restoredScenes} / 平面図 ${restoredFPs} / マーカー ${restoredMk} / 比較セット ${restoredCs}` +
      (newModels.length ? ` / 3Dモデル ${newModels.length}（glb ${restoredModelFiles}/${newModels.reduce((a, m) => a + m.files.length, 0)}）。3Dモデルは「🚶 歩いて見る」で開けます` : ''));
    if (newModels.length && restoredModelFiles && walkBtn) {
      walkBtn.classList.add('walk-btn-hint');
      setTimeout(() => walkBtn.classList.remove('walk-btn-hint'), 6000);
      // said again once the first scene's own hint (ドラッグで自由に見回せます) has had its turn
      setTimeout(() => showToast('このZIPの3Dモデルは「🚶 歩いて見る」で開けます'), 3000);
    }
    _refreshGlbDialog();
  }

  // ============================================================
  // ZIP Project Package Import (v2.12)
  // ============================================================
  function openImportZip() { zipImportInput && zipImportInput.click(); }

  // ---- Reading a ZIP with 3D models, without loading it into memory ----
  // JSZip reads the whole ZIP into memory. With glbs inside (hundreds of MB),
  // that is too much on Quest 3. So a ZIP that has models/ is read here: only
  // its directory at the end is loaded; a stored glb becomes a slice of the
  // ZIP file itself (no copy); images and project.json are decompressed one
  // by one (DecompressionStream). A ZIP without models/ (every older ZIP) is
  // read by JSZip exactly as before. ZIP64, split and encrypted ZIPs are left
  // to JSZip too.
  async function _readZipDirectory(file) {
    const tailLen = Math.min(file.size, 22 + 65535);
    const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) { if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('ZIPの目次が見つかりません');
    const disk = tail.getUint16(eocd + 4, true), count = tail.getUint16(eocd + 10, true);
    const cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true);
    if (disk !== 0 || count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) throw new Error('ZIP64・分割ZIP');
    if (cdOff + cdSize > file.size) throw new Error('ZIPの目次が壊れています');
    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const dec = new TextDecoder('utf-8');
    const out = [];
    let p = 0;
    for (let n = 0; n < count; n++) {
      if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== 0x02014b50) throw new Error('ZIPの目次が壊れています');
      const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
      out.push({
        name, flags: cd.getUint16(p + 8, true), method: cd.getUint16(p + 10, true),
        csize: cd.getUint32(p + 20, true), usize: cd.getUint32(p + 24, true), off: cd.getUint32(p + 42, true),
        dir: name.endsWith('/'),
      });
      p += 46 + nl + xl + cl;
    }
    return out;
  }
  // Inflating stops past `cap` bytes (a small ZIP can hold a huge entry).
  function _capStream(cap) {
    let n = 0;
    return new TransformStream({ transform(chunk, ctl) { n += chunk.byteLength; if (n > cap) ctl.error(new Error('展開すると大きすぎます')); else ctl.enqueue(chunk); } });
  }
  async function _zipEntryBlob(file, e, cap = MODEL_MAX_FILE_BYTES) {
    if (e.flags & 1) throw new Error('暗号化されています');
    const h = new DataView(await file.slice(e.off, e.off + 30).arrayBuffer());
    if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50) throw new Error('ZIPの中身が壊れています');
    const start = e.off + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    if (start + e.csize > file.size) throw new Error('ZIPの中身が壊れています');
    const raw = file.slice(start, start + e.csize);
    if (e.method === 0) return raw;
    if (e.method === 8) return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).pipeThrough(_capStream(cap))).blob();
    throw new Error(`この圧縮の方式（${e.method}）は読めません`);
  }
  // ZIP entries of models/<id>/<file>.glb -> Map `${id}/${file}` -> File
  function _zipModelKey(name) {
    const m = /^(?:.*\/)?models\/([A-Za-z0-9_-]{1,40})\/([^/\\]+\.glb)$/i.exec(name);
    return m ? `${m[1]}/${m[2]}` : null;
  }

  async function _doImportZipLazy(zipFile, dir) {
    const entries = dir.filter(e => !e.dir);
    const jsonEntry = entries.find(e => /(^|\/)project\.json$/i.test(e.name)) || entries.find(e => e.name.toLowerCase().endsWith('.json'));
    if (!jsonEntry) return false; // let JSZip look, and say so as before
    let importData;
    try {
      importData = JSON.parse(await (await _zipEntryBlob(zipFile, jsonEntry, 50 * 1024 * 1024)).text());
    } catch {
      return false; // unreadable here (an older browser, an odd ZIP): JSZip reads it as before
    }
    const fileList = [];
    const modelFiles = new Map();
    const unread = [];
    for (const e of entries) {
      if (e === jsonEntry || /readme\.txt$/i.test(e.name)) continue;
      const baseName = e.name.split('/').pop();
      const key = _zipModelKey(e.name);
      try {
        if (key) {
          modelFiles.set(key, new File([await _zipEntryBlob(zipFile, e)], baseName, { type: 'model/gltf-binary' }));
        } else if (/\.(jpe?g|png|webp)$/i.test(e.name)) {
          const ext = (baseName.split('.').pop() || '').toLowerCase();
          const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
          fileList.push(new File([await _zipEntryBlob(zipFile, e, 100 * 1024 * 1024)], baseName, { type: mime }));
        }
      } catch (err) { unread.push({ name: baseName, why: err.message }); }
    }
    const unreadNames = new Set(unread.map(u => u.name));
    const availableNames = new Set(fileList.map(f => f.name));
    const missing = [
      ...((importData.scenes || []).map(s => s.fileName)),
      ...((importData.floorplans || []).map(f => f.fileName)),
    ].filter(Boolean).filter(n => !availableNames.has(n));
    for (const m of _modelsFromData(importData)) for (const f of m.files) if (!modelFiles.has(`${m.id}/${f.fileName}`)) missing.push(f.fileName);
    _importData = importData;
    _doImportWithFiles(fileList, modelFiles);
    const notFound = missing.filter(n => !unreadNames.has(n));
    const msgs = [];
    if (notFound.length) msgs.push(`一部のファイルがZIP内に見つかりませんでした: ${notFound.join(', ')}`);
    if (unread.length) msgs.push(`読めなかったファイル: ${unread.map(u => `${u.name}（${u.why}）`).join(', ')}`);
    if (msgs.length) showToast(msgs.join(' '));
    return true;
  }

  // A ZIP of 3D models only (walkthrough-gltf/zip3d.js, docs/3d-model-zip.html):
  // straight to the 3D viewer, one click away (a new tab needs the user's click).
  async function _openZipModels(zipFile, info) {
    showToast('3Dモデルを読み込み中…');
    const loose = _glbPending.slice(); // glbs dropped beside the ZIP: a set of their own
    const sets = [];
    const failed = [];
    for (const set of info.sets) {
      const got = await AV360Zip3D.setFiles(zipFile, set);
      failed.push(...got.failed);
      if (got.files.length) sets.push({ name: set.name, mode: set.mode, files: got.files });
    }
    const notes = [...info.notes];
    if (info.missing.length) notes.push(`ZIPに無いファイル: ${info.missing.join(', ')}`);
    if (failed.length) notes.push(`読めなかったファイル: ${failed.join(', ')}`);
    if (loose.length && !_glbPendingSets) sets.push({ name: '一緒に落としたGLB', mode: _glbPendingMeta.mode || 'auto', files: loose });
    if (!sets.length) { showGlobalError(`このZIPの3Dモデルを開けませんでした。${notes.join(' ')}`); return; }
    if (sets.length === 1) _showGlbDialog(sets[0].files, { name: sets[0].name, mode: sets[0].mode });
    else _showGlbSetsDialog(sets, info.name);
    if (notes.length) showToast(notes.join(' '));
  }

  async function _doImportZipPackage(zipFile) {
    // What the ZIP holds, from its directory only (walkthrough-gltf/zip3d.js).
    if (typeof AV360Zip3D !== 'undefined') {
      let info = null; let problem = null;
      try { info = await AV360Zip3D.inspect(zipFile); } catch (err) { problem = err; }
      if (info && info.kind === 'models') { await _openZipModels(zipFile, info); return; }
      if (info && info.kind === 'none' && !info.dir.some(e => !e.dir && /\.json$/i.test(e.name))) {
        showGlobalError('このZIPには、パノラマの案件（project.json）も3Dモデル（.glb）も見つかりませんでした。');
        return;
      }
      // A project.json that cannot be read: said here, so that a ZIP with
      // glbs is not read whole into memory by JSZip only to fail the same way.
      if (problem instanceof AV360Zip3D.JsonError) { showGlobalError(problem.message); return; }
    }
    // A ZIP with 3D models: read without loading the whole file (see above).
    let inflates = false; // 'deflate-raw' came later than DecompressionStream itself (Chrome 103)
    try { inflates = typeof Response !== 'undefined' && typeof TransformStream !== 'undefined' && !!new DecompressionStream('deflate-raw'); } catch { inflates = false; }
    if (inflates) {
      let dir = null;
      try { dir = await _readZipDirectory(zipFile); } catch { dir = null; }
      if (dir && dir.some(e => !e.dir && _zipModelKey(e.name))) {
        showToast('パッケージを読み込み中…');
        if (await _doImportZipLazy(zipFile, dir)) return;
      }
    }
    if (typeof JSZip === 'undefined') { showGlobalError('JSZipの読み込みに失敗しました。'); return; }
    showToast('パッケージを読み込み中…');
    let zip;
    try {
      zip = await JSZip.loadAsync(zipFile);
    } catch (err) {
      showGlobalError(`ZIPファイルの読み込みに失敗しました: ${err.message}`);
      return;
    }

    // Locate project.json anywhere in the archive (root or subfolder)
    const entries = Object.keys(zip.files).filter(name => !zip.files[name].dir);
    const jsonEntryName = entries.find(n => /(^|\/)project\.json$/i.test(n))
      || entries.find(n => n.toLowerCase().endsWith('.json'));
    if (!jsonEntryName) {
      showGlobalError('ZIP内にproject.jsonが見つかりませんでした。');
      return;
    }

    let importData;
    try {
      const jsonText = await zip.files[jsonEntryName].async('string');
      importData = JSON.parse(jsonText);
    } catch (err) {
      showGlobalError(`project.jsonの解析に失敗しました: ${err.message}`);
      return;
    }

    // Collect all image-like entries (panoramas/, floorplans/, or anywhere else) keyed by basename
    const imageEntryNames = entries.filter(n =>
      n !== jsonEntryName && !/readme\.txt$/i.test(n) && /\.(jpe?g|png|webp)$/i.test(n)
    );
    const fileList = [];
    for (const name of imageEntryNames) {
      const baseName = name.split('/').pop();
      try {
        const blob = await zip.files[name].async('blob');
        const ext = (baseName.split('.').pop() || '').toLowerCase();
        const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
        fileList.push(new File([blob], baseName, { type: mime }));
      } catch { /* skip unreadable entry; reported as missing below */ }
    }

    // Detect files referenced by project.json but absent from the archive
    const availableNames = new Set(fileList.map(f => f.name));
    const expectedNames = [
      ...((importData.scenes || []).map(s => s.fileName)),
      ...((importData.floorplans || []).map(f => f.fileName)),
    ].filter(Boolean);
    const missing = expectedNames.filter(n => !availableNames.has(n));

    // 3D models, when the reader above could not be used (no
    // DecompressionStream, ZIP64…): through JSZip, into memory.
    const modelFiles = new Map();
    if (Array.isArray(importData.models)) {
      for (const name of entries) {
        const key = _zipModelKey(name);
        if (!key) continue;
        try { modelFiles.set(key, new File([await zip.files[name].async('blob')], name.split('/').pop(), { type: 'model/gltf-binary' })); } catch { /* reported by the row */ }
      }
    }

    _importData = importData;
    _doImportWithFiles(fileList, modelFiles.size ? modelFiles : null);

    if (missing.length) {
      showToast(`一部の画像がZIP内に見つかりませんでした: ${missing.join(', ')}`);
    }
  }

  if (zipImportInput) {
    zipImportInput.addEventListener('change', () => {
      const f = zipImportInput.files[0];
      zipImportInput.value = '';
      if (f) _doImportZipPackage(f);
    });
  }

  // Import modal wiring
  importCloseBtn.addEventListener('click',  () => { hideEl(importModal); _importData = null; });
  importCancelBtn.addEventListener('click', () => { hideEl(importModal); _importData = null; });
  importUploadBtn.addEventListener('click', () => importImagesInput.click());
  importImagesInput.addEventListener('change', () => {
    // Snapshot into a plain array before resetting .value: _doImportWithFiles()
    // is async and, for a non-empty project, suspends at its own
    // `await confirmUnsavedChanges()` before ever reading this list — by
    // which time a live FileList reference from importImagesInput.files would
    // already have been emptied by the reset below. _doImportWithFiles()
    // already treats its argument as an iterable (Array.from(fileList)), so
    // an Array works exactly like the FileList did.
    const files = Array.from(importImagesInput.files || []);
    importImagesInput.value = '';
    if (files.length) _doImportWithFiles(files);
  });
  importModal.addEventListener('click', (e) => {
    if (e.target === importModal) { hideEl(importModal); _importData = null; }
  });

  // ============================================================
  // Viewer Drag & Drop (add while viewing)
  // ============================================================
  const viewerWrapEl = viewerLayout.querySelector('.viewer-wrap');

  viewerWrapEl.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes?.('Files')) return;
    e.preventDefault(); e.stopPropagation();
    viewerDragCounter++;
    if (viewerDragCounter === 1) showEl(viewerDropOverlay);
  });

  viewerWrapEl.addEventListener('dragleave', (e) => {
    if (!e.dataTransfer?.types?.includes?.('Files')) return;
    viewerDragCounter = Math.max(0, viewerDragCounter - 1);
    if (viewerDragCounter === 0) hideEl(viewerDropOverlay);
  });

  viewerWrapEl.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes?.('Files')) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  });

  viewerWrapEl.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.types?.includes?.('Files')) return;
    e.preventDefault(); e.stopPropagation();
    viewerDragCounter = 0; hideEl(viewerDropOverlay);
    const dropped = Array.from(e.dataTransfer.files);
    const zipFiles = dropped.filter(f => f.name.toLowerCase().endsWith('.zip') || f.type === 'application/zip' || f.type === 'application/x-zip-compressed');
    if (zipFiles.length > 0) { _takeGlbFiles(dropped); _doImportZipPackage(zipFiles[0]); return; }
    const rest = _takeGlbFiles(dropped);
    if (rest.length) handleFiles(rest); // always adds, never replaces
  });

  // ============================================================
  // Ctrl + O shortcut (add images while viewing)
  // ============================================================
  document.addEventListener('keydown', (e) => {
    if (e.key === 'o' && e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault(); fileInput.click();
    }
  });

  // ============================================================
  // Undo / Redo — buttons + Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z
  // ============================================================
  // Only scene renaming is wired into HistoryManager so far (see
  // applySceneName()); these buttons/shortcuts just expose whatever is
  // already on its stacks, so no operation-specific logic lives here.
  function performUndo() {
    if (!canMutateProject()) return;
    if (!historyManager.canUndo()) return;
    historyManager.undo();
  }

  function performRedo() {
    if (!canMutateProject()) return;
    if (!historyManager.canRedo()) return;
    historyManager.redo();
  }

  if (undoBtn) undoBtn.addEventListener('click', performUndo);
  if (redoBtn) redoBtn.addEventListener('click', performRedo);

  document.addEventListener('keydown', (e) => {
    // Ignore key-repeat so holding the combo doesn't fire undo/redo
    // over and over.
    if (e.repeat) return;
    if (e.key.toLowerCase() !== 'z') return;
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

    // Never steal the shortcut from a field the user is actively typing
    // or editing in — this includes the scene-name span while it's the
    // contentEditable rename field, so the browser's own native undo
    // inside that field keeps working exactly as before.
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (document.activeElement?.contentEditable === 'true') return;

    if (!canMutateProject()) return; // Viewer mode: never run, never preventDefault

    if (e.shiftKey) {
      if (!historyManager.canRedo()) return; // empty: never preventDefault
      e.preventDefault();
      historyManager.redo();
    } else {
      if (!historyManager.canUndo()) return; // empty: never preventDefault
      e.preventDefault();
      historyManager.undo();
    }
  });

  if (exportJsonBtn) exportJsonBtn.addEventListener('click', exportProjectJSON);
  if (importJsonBtn) importJsonBtn.addEventListener('click', openImportJSON);
  if (exportPackageBtn) exportPackageBtn.addEventListener('click', exportProjectPackage);
  if (importPackageBtn) importPackageBtn.addEventListener('click', openImportZip);

  // Upload-page "設定JSONから開く" button
  const openJsonBtn = document.getElementById('open-json-btn');
  if (openJsonBtn) openJsonBtn.addEventListener('click', openImportJSON);

  // Upload-page "プロジェクトZIPから開く" button
  const openZipBtn = document.getElementById('open-zip-btn');
  if (openZipBtn) openZipBtn.addEventListener('click', openImportZip);

} // end init()

// ---- Wait for Three.js ----
(function waitForThree(retries) {
  if (typeof THREE !== 'undefined') {
    init();
  } else if (retries > 0) {
    setTimeout(() => waitForThree(retries - 1), 100);
  } else {
    const el = document.getElementById('threejs-error');
    if (el) el.style.display = '';
    const us = document.getElementById('upload-section');
    if (us) us.style.display = 'none';
  }
})(50);
