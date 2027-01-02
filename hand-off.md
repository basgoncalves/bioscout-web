
### V2 build 300 (2026-12-07 22:42) -- Analysis > BioScout: paper figures from a recipe
- Bas: set up BioScout's analyses to give the Powerlifting R1 figures (results_r1/figures), all from the project results. Chosen first: S22a-c and Figure 8 + S19; Figure 8 statistics as option B (OLS on log peaks with trial-clustered SE, small-sample corrected). Fig 1 (model diagram) and S6 (gamma sweep outputs) are not done.
- `src/anrecipe.js`: `runRecipe(recipe, files)` reads a session's results as a recipe (.json) describes them: tasks, models (iteration prefix), variants (suffix), solvers (JRA / muscle-force file candidates), quantities (JRA stems, |(fx,fy,fz)|), muscle groups, figures. Types: `curves_grid` (S22), `effects` (Fig 8: OLS + CR2, t with G-1 df, Wald F per choice, GPK vs Lernagopal as a contrast), `within_model` (S19). Normalised like results.py (session.yaml time_range, NaN outside, 101 nodes; peaks ignore the first/last 5 %).
- The recipe for the paper lives in his project: `Powerlifiting/results_r1/figures/bioscout_figures.json` (picked up by itself when the project folder is opened). BioScout tab: "Paper figures (recipe)" card, Make figures, PNG / SVG / CSV per figure.
- Checked: on his master_discrete.csv (n = 94) `fitEffects` gives the same percentage changes as lmm_figures.py to 0.01 (CIs wider: CR2 with 7 df instead of z). From the session itself (node, `_scratch/run_recipe.mjs`): n = 96 per JCF, 768 muscle-force rows; S22 and S19 match his figures by eye. Difference to the paper: JCF in BW of the session body mass (results.py used each iteration's scaled-model mass), so MRI vs scaled can differ slightly.

### V2 build 301 (2026-12-07 22:59) -- Process > Terminal (in the browser, pyosim)
- Bas: Process gets a terminal: a bioscout project path first, a foldable project tree under it, a terminal under that with a link to the bioscout documentation, able to run `bioscout simulate ...`. He chose option 2 (in the browser, pyosim; not a serve.py bridge to the real CLI).
- `src/procterm.js` (`mountTerminal(root, stage, ...)`), third Process mode `#prModeTerm` (`setProcessMode("term")`, the old boolean calls still work). The project folder (webkitdirectory) is mounted read-only at `/project/<folder>` in the console's Pyodide worker via WORKERFS (`{mount}` message added to `src/console_worker.js`; files are read only when a command opens them; a copy fallback up to 200 MB if WORKERFS is missing). Commands run in `/work` (writable, `{home}` on first boot); "Download /work (.zip)" uses the new `{getAll}` message. Same `py/bioscout_console.py` as console.html, so `simulate ik|scale|id|so|ma|jra|cmc|ceinms`, ls/cd/cat/head/py, plus `get` and `clear`.
- Tree: folders fold, opened lazily (at most 400 files listed per folder); clicking a file pastes its /project path into the command line and previews it on the left stage (text head, images).
- Documentation link: https://github.com/basgoncalves/bioscout#readme.
- Not tested here: Pyodide (cdn.jsdelivr.net) cannot load in my test browser, so only the folder, tree and preview were checked; run a command once on the real site.

### V2 build 302 (2026-12-07 23:06) -- Process > Terminal: a throw-away Python environment
- Bas: a little virtual environment where the user can install things, deleted as soon as the app closes. The terminal's Pyodide worker already lives in memory only (/work is MEMFS), so it is that environment: `console_worker.js` now runs `pip install|uninstall|list|freeze` (micropip: pure-Python wheels from PyPI and Pyodide's own packages) and `python <file.py> [args]` / `python -c` itself, with Python's stdout/stderr sent to the terminal. Installs last for the tab; closing the app or **New environment** (`#ptReset`: terminate the worker, remount the project) throws everything away. Packages with compiled code that Pyodide does not ship cannot be installed (micropip says so).
- The developer Console (console.html) gets the same commands; there /drive stays persistent as before.
- Not tested here (Pyodide cannot load in my test browser).

### V2 build 303 (2026-12-07 23:12) -- Process > Terminal in place of the data-file panel
- Bas (version 3): with Terminal picked, the Data files panel (Process card, Commands) and its empty stage stayed on screen and the terminal sat below them. Version 3 gives `#processRoot` `display:flex/grid !important`, which beat `.hidden`; now `#processRoot.hidden`, `#imagesRoot.hidden` and `#termWrap.hidden` are `display:none !important`.

### V2 build 304 (2026-12-08 08:22) -- Process > Terminal: project / session / trial view, session-aware simulate, session.yaml editor
- Bas: the left should show the picked bioscout project, session or trial like bioscout live; the terminal should always run simulate on the session picked in the tree; and session.yaml should be easy to change from the left.
- Tree folders are tagged project / session (has session.yaml) / trial (<session>/3_iterations/<it>/<trial>); clicking one selects it (bar above the terminal: session, iteration and trial menus). Left panel: **View** = the saved bioscout page in a sandboxed iframe (<trial>/summary.html, <session>/summary.html, <project>/summary_project.html; the same figures as bioscout live, from the same summary_web JS), else an iteration x trial overview; **session.yaml** = editor; the picked file as a third tab.
- `simulate <tool>` without model= is expanded from the selection (`expand()` in procterm.js): scaled model from the iteration's model_scaled (placeholders, project_dir/models_dir; `_mvicx<k>` for SO when mvic_scaling), ik = external_biomechanics/joint_angles.mot, id = .../inverse_dynamics.sto, grf/trc/emg from 2_experimental/<trial>, actuators from so_actuators, SO forces for ma/jra, t0/t1 from time_range; out under /work/<session>/3_iterations/<it>/<trial>/<tool>. The full command is printed first; cwd is /work/<session> (writable).
- session.yaml editing: "Open project folder" now uses showDirectoryPicker (readwrite) where the browser has it (Chrome/Edge desktop) and saves in place (then remounts for the terminal); "Open read-only" / other browsers: Save downloads the file.
- Not tested here with Pyodide; the tree, selection, view iframe and editor were checked in headless Chrome.

### V2 build 305 (2026-12-08 09:18) -- Terminal: faster project load, project page
- Opening a folder read every file one after the other; now all folders and files are read at once, and __pycache__/.vscode/.git/node_modules are skipped. Project/trial/result checks use a folder index instead of scanning all files (was slow with 15k files). Python starts loading as soon as the folder is picked.
- Project view: any summary_project*.html anywhere in the project is shown (shallowest first); without one, the sessions of the project are listed (iterations, trials with results), click to open; the note names `bioscout plot project_summary`.
- Tested in headless Chrome on a 3,005-file fake project (no Pyodide).

### V2 build 306 (2026-12-08 12:39) -- Simulate: terminal under the 3D view; From c3d / Bioscout session / Bioscout project
- Bas: the terminal belongs in Simulate, on the left under the 3D view, once a run starts or a command is run on the session; rename Step-by-step -> From c3d, Batch mode -> Bioscout session, add Bioscout project.
- index.html: `#simLeft` holds `#simStage` + `#simTermBox`; `simTermSync()` (called at the end of renderOsim) shows the terminal in Bioscout session/project and as soon as a run is busy in From c3d, mounts procterm.js with `compact:true` (no project card/tree), follows labSession (S.root, S.ses, S.iteration, S.trial) through the new `useSession()` and copies S.runLog / S.batchLog lines into it.
- Bioscout session = `osim.batch` with `osim.scope='session'`: the picker opens a folder with session.yaml as the session itself (openSingleSession), else a project; no batch list, one Run. Bioscout project = the old batch mode (all sessions, batch selection).
- Process > Terminal button hidden (code kept).
- Not run here with Pyodide or a real session.

### V2 build 307 (2026-12-08 12:50) -- Simulate terminal: Python prompt ready at start
- The compact (Simulate) terminal starts Pyodide as soon as it mounts and prints pt_pyReady.
- py/bioscout_console.py: any line whose first word is not a bioscout command (help, simulate, ls, cd, pwd, cat, head, py) runs as Python in one persistent namespace (_NS): expressions print their repr (1+1 -> 2), statements run (x = 3, import numpy). `py` uses the same namespace.

### V2 build 308 (2026-12-08 13:03) -- simulate scale in the terminal, OpenSim guard, Update session.yaml
- `simulate scale` was not expanded (no case in expand()), so it went out without model= ('missing model='). Now: model = the iteration's model_generic (models_dir), else the app's copy (data/opensim/models, by name or the model chosen in Simulate), trc = static_trial's marker_experimental.trc, setup = scale_tool (setup_dir) / iteration setup_scale.xml / the app's setup_scale.xml, mass = body_mass, out = /work/<ses>/3_iterations/<it>/scaled.osim; later steps use that scaled model when the session has none. /app/models|setup/... files are fetched and put into the worker before the command.
- Paths with spaces (generic models/...) are quoted.
- CLAUDE.md engine rule: simulate refuses an iteration with engine: opensim (pt_opensimIt) -- the browser is pyosim only.
- src/yamlmigrate.js (new, in sw.js SHELL): migrateSessionYaml(text) ports Session.migrate()/normalise_iterations()/gait_events.migrate_text on the text (models->iterations, old model keys -> model_generic/model_scaled, session markerset into iterations, project_dir, gait events list -> `<event>_<n>_<side>: {time, ...}`); yamlUpdateUI() shows 'Update session.yaml' above the editors (Simulate session editor, Bioscout session/project editor, terminal session.yaml tab) only when something would change. Checked on H1_orthoload/11_05_06: only its Walking_01 events list changes, a second pass changes nothing.

### V2 build 309 (2026-12-10 14:41) -- 3D body (human mesh recovery) on the live camera view, version 3
- Bas saw CameraHMR in a talk; CameraHMR is research-only and ViT-H sized, so the app uses InstantHMR (github.com/mohamdev/InstantHMR): `instanthmr-medium-commercial.onnx` (weights under the SAM License, trained only on commercially usable images; 3DPW PA-MPJPE 50.7 mm vs 40.0 for the non-commercial medium) + `mhr-body.onnx` (Meta MHR, Apache-2.0), fetched at run time from Hugging Face momolesang/InstantHMR and kept in Cache Storage `bioscout-hmr-v1` (not in the repo).
- src/hmr_worker.js: onnxruntime-web 1.22.0 from jsDelivr (WebGPU, else WASM); pre-processing ported from instanthmr/inference.py (network graph, no kinematic fit): 1.2x square crop at image_size (metadata, 288), ImageNet mean/std, cliff_cond with f = 1.05 x diagonal; ONNX metadata (image_size, cliff_focal, crops, mesh_faces) read straight off the protobuf (onnxMeta).
- src/hmr.js: person box from BioScout's own pose landmarks (keypoint_box rule, no detector), one frame in flight (newest waits, older dropped); 'points' = MHR70 keypoints projected with the same pinhole, 'mesh' = three.js overlay with the matching field of view, mirrored like the video.
- index.html: `#hmrCtl` tick + mesh/points menu on the camera view (body.v3 only), `hmr.push()` after draw(res) in the camera loop.
- Tested in headless Chrome with dummy ONNX graphs of the same input/output names (local onnxruntime-web, WASM): load, metadata, crop, both graphs, points and mesh drawing. The real weights were not reachable from here (Hugging Face blocked), so the real model and its speed are untested. Not yet stored in the take or exported (next: per-frame 3D keypoints -> .trc for Simulate).

### V2 build 310 (2026-12-10 15:11) -- 3D body in Live feedback too
- Bas looked for the 3D mesh in Live feedback; 309 had it only on the Record camera view. Live feedback's camera bar now has `3D body: off / mesh / points` (#bfbHmr, v3 only); biofeedback.js frame() pushes each frame's landmarks to src/hmr.js on #bfbStage (mirrored=false: .bfbStage canvas is mirrored by CSS). hmr.push() takes the frame size, so a cropped screen source works too.

### V2 build 311 (2026-12-10 17:20) -- YouTube clip: crop the picture, save the clip
- src/ytclip.js: 'Crop picture' (drag a rectangle over the player, kept as fractions; 'Whole picture' clears). The tab recording is now drawn through a canvas that cuts out the player (when Region Capture is missing) and the crop, and the canvas stream is recorded -- so the file is already cropped and onClip gets crop=null. The crop outline is hidden while recording.
- After recording, the window stays open with 'Analyse clip' and 'Save clip' (download as yt_<id>_<start>_<end>.webm); 'Record clip and analyse' is now 'Record clip'.
- Not tested with a real YouTube recording here (no YouTube / screen sharing in the test browser).

### V2 build 312 -- Record dashboard (v3): review in the camera screen, session last
- Bas (neck isometric test from a video): after a video file is analysed, it now plays in the camera screen (#stage.review) with the tracked body drawn per frame (nearest frame by time, binary search) and native controls to scrub; reviewOn() after analyseVideoBlob, reviewOff() when the camera starts or another file is analysed. v3 only.
- Order (v3): the set's results right after the controls (beside the video on a computer), the session card last and full width; in the card, End session and New session are now the last things (after the summary box).
- A cropped file analysis (Analyse a region) draws in the crop's coordinates: not offset yet.

### V2 build 313 (2026-12-10 17:37) -- Record v3: subject calibration, load menu, neck tests
- `2. Subject calibration` card (src/subjectcal.js, v3): segment lengths from a video (page landmarker on seeked frames, first 8 s at 15 fps) or 5 s of live camera (camera loop pushes world landmarks), bodyscale.summarise anchored to the height; table person vs from-height; kept in localStorage bioscout.subjcal.v1; the Record 3D model (env3d) is scaled per body (femur/tibia/humerus/ulna-radius/pelvis from their measured/model lengths, the rest by the leg factor) via scaleModel on the parsed model.
- `3. Movement and metrics`: Load menu (#recLoadKg, presets + Other) and, for neck, Load from (#recLoadFrom: weight down, band pulls L/R/fwd/back, pad pushed L/R/fwd/back) -- both write the load dialog's #added / #loadDir, so analysis (neck hold, neck model) reads them unchanged. Band pulls left = athlete pushes right.
- Neck: 'Neck (close-up)' is now 'Neck lateral flexion'; new 'Neck flexion / extension' is the same activity (value neck, data-plane=fe) -- it only presets the load direction (forward) for now; the analysis reports both planes.

### V2 build 314 (2026-12-10 17:44) -- load typed, shorter live camera
- #recLoadKg is a number input with the presets as a datalist (typed or picked; sets #added on every keystroke).
- v3 desktop: live #stage 4:3 and at most min(72vh, 680px) (it was 3:4); the HUD pills sit below the Camera / 3D model switch.

### V2 build 315 (2026-12-10 17:46) -- neck dashboard
- neckDashHTML(): ring = peak neck moment |M| at C7/T1 (N·m), arc = % of the model neck's capacity for that load direction (h.pct); muscle forces (top 6, N + % bar) beside it; then moment tiles; then angle tiles (hold: held · SD · max off). Load in one line. The long notes, the old load box and the old moment/muscle tables are folded under 'About these numbers'. Used for the hold and (with load) the moving neck sets.

### V2 build 316 (2026-12-10 17:50) -- Next person above Personal details (v3)
- placeLabCard() moves #labNewBtn just before #labCard in v3 (Record and Live feedback).

### V2 build 317 (2026-12-10 17:57) -- Record v3: session table on the left, Download session, 3D replay
- v3: #stage and #trainingCard moved into #recLeftCol (left column on a computer); the session card shows the table only (chart, New session and the result's 'Download angles' hidden in v3); 'Download session' zips every take (sessTakes, filled by labTrialReady) as bioscout trials + neck moments/muscles CSV + session_summary.csv + GPK_v4_016.osim + subject calibration.
- Review + '3D model': review3d() poses the Record 3D model from the take's coordinates at the video's time and colours muscles from r.forces (grey unused -> red strongest of the take; osim3d musStyle 'grey'); the video sits small in the corner and drives it. Neck sets have no muscles on the GPK model (the cervical model is a separate table), so only the body moves.

### V2 build 318 (2026-12-10 17:59) -- tracking preview inside the camera screen (v3, phone too)
- lmreview.js show(): in v3 the .lmPreview box is moved into #stage; CSS lays it over the whole camera screen (stage shown while it is visible, idle buttons hidden). Phone: no separate preview card above an empty camera box.

### V2 build 319 (2026-12-10 18:23) -- Simulate v3: project folder first, steps as tabs
- renderOsim(): in v3 ctx.folder, osim.batch/scope project forced, mode buttons hidden. simHTML(folder): no folder -> only sessionHTML (Choose project folder) + note; with a folder: session card, generic model with the marker set as a link under it (shown once a generic model is chosen; opens the old marker-set row), then a tab per step (scale, ik, id, ma, rra, so, ceinms_cal, ceinms) showing one section at a time.
- Tabs enabled from refreshHave() (simsession.js, file lookups): scale needs generic + converted static trial; ik needs a model + a converted trial; id/ma need IK of the trial; rra/so/ceinms need IK + ID. Disabled tabs say what they need (title).
- The old 'Allow access to a .c3d or session folder' section 0 is not part of the folder flow (C3D conversion is the session card's Export button); the phone 'upload' privacy line is removed.
- Bas: the app state (session.yaml + bioscout_web block) is saved only when the user presses Save in Settings -- not built yet.
- 'Open in Simulate' under 'Open in Process' (lab): takeToSimulate() files the take as a trial in the open project session (labTrialSave) and selects it; with no folder open, Simulate asks for one and renderOsim files the take once it is open.

### V2 build 320 (2026-12-10 18:26) -- Movement menu stays in its card
- renderRtp() moved #activityRow back after #planNow (the Record box) on every renderTraining, i.e. after the first set; it now leaves the row alone when it sits in #recMoveCard (lab).

### V2 build 321 (2026-12-10 18:35) -- Record v3: steady layout while analysing
- v3: 'Analyse a video file' link, the page-wide status bar and Cancel hidden; on a computer the Record view keeps its two columns at all times. bar() also drives pendingSet(): a slim row 'Set N · analysing [bar] 48% ✕' just above the session table (✕ cancels); removed when the analysis ends.

## Build 322 (2026-12-10 18:42) — Record v3: 4. Results fold, 5. Next, landmark check under camera, 3D replay bar
- `v3ResultsShape()` (MutationObserver on #results) wraps whatever renders into `details#resFold` "4. Results" and adds `#nextCard` "5. Next" (Process → #procBtn, Simulate → takeToSimulate, Export → downloadSession). Old dl/proc/sim buttons hidden in v3.
- `addReviewButton` puts `.lmReviewRow` after #stage in #recLeftCol (v3).
- `#rv3dBar` in #stage: play/pause + slider + time, shown in 3D mode while a take is under review (`rv3dSync`).

## Build 323 (2026-12-10 18:44) — plot explorer for the neck hold
- New `src/plotex.js` `mountPlotExplorer(box, {t, vars, onSeek, tr, esc})` → `{setTime}`: variable menu (angles / moments / muscle forces), line chips with All/None, Single / Multiple / Stack (stacked areas), click → cursor + readout of every line + onSeek.
- `mountNeckExplorer()` in index.html replaces the neck-hold lineChart; moments and forces are flat (one static solve) unless the take has `r.forces`. onSeek moves the review video + 3D replay; the review paint loop calls `plotEx.setTime`.
- Added to sw.js SHELL. Not yet used for the other movements.

## Build 324 (2026-12-10 18:48) — faster video analysis
- Play-through paths may now run faster than real time: `MAX_RATE = min(4, max(1, 55·nativeDt))` (~55 presented frames/s, so 1.8x for 30 fps). The no-worker path adapts up to MAX_RATE from the model's cost; the worker path plays at MAX_RATE (it still pauses at 24 frames in flight).
- If missed slots (`stats.missed`) climb on phones, lower 55.

## Build 325 (2026-12-10 18:49) — 3D replay head follows the video (neck)
- GPK has no neck joint: osim3d now hangs hat_skull/hat_jaw from `headPivot` (pivot = skull bbox bottom-centre, torso frame) and `setHead(rx, ry, rz)` turns it.
- `headAnglesAt(t)` in index.html: lateral bend from the eye line, rotation from nose vs ear midpoint, flexion from nose height vs ears; relative to the median of the first 10 frames (`review.head0`). review3d applies it for neck takes even when no reps were found.
- Signs set from geometry, not checked against a real take.

## Build 326 (2026-12-10 18:50) — Simulate v3: "Project folder | From c3d" switch
- `osim.v3src` ("project" default | "c3d"); renderOsim passes `ctx.c3dV3` (step mode underneath: batch=false, quick=false).
- simHTML `ctx.c3dV3`: 1. c3d files (section0: pick the c3d folder, convert), 2. Model (generic select / own .osim, marker-set link), 3. Steps as the folder-mode tabs (tabOk via refreshHave) + Run all. simWire wires tabs for folder || c3dV3.

## Build 327 (2026-12-10 18:52) — neck hold at zero load
- A neck take whose range-of-motion finder finds nothing is re-analysed as a hold (`hold: true`), any load or none.
- `neckHold(model, {kg, dir, massKg})`: head weight = 6.94 % of body mass (de Leva 1996, head + neck), Qgravity scaled by it; the moment at C7/T1 now includes the head's weight; with kg 0 capacity is in head-weights (`capacityKg = lo·headKg`, pct = headKg / capacity). 75 kg, no load: flexion 1.6 N·m, 2.4 % of capacity. 10 kg left: 18.3 N·m lateral, 45 %.
- The muscle model runs for any neck hold (results card no longer says "no load: angles only" for a hold).

## Build 328 (2026-12-10 18:53) — reopen old sets from the session table
- Session rows carry `data-setrow`; click → `openSetRow(idx)`: render that set's results (pageSets, else the stored-curves path via #setSel) and, if it came from a video, `reviewOn` its file + frames (`res.media`, kept at analysis end). Selected row highlighted (`.setOn`).
- Works during an analysis (the tracker uses its own hidden video); `#stage.peekSet` hides the live tracking preview behind the old set until the new take lands.
- Media lives only in memory: sets from before a reload show results, no video.

## Build 329 (2026-12-10 18:57) — Settings → Edit defaults
- New `src/appdefaults.js`: CATALOG of settings (person: height/mass/sex/headSize; movement: activity, recLoadKg, recLoadFrom; recording: saveVideo, fileRoi, camMoving, gestureOn; app: lang; Simulate: simModel). Stored in `bioscout.defaults.v1`.
- `applyDefaults()` at page start fills a control only while it is at its built-in value (a profile or a choice is kept); simModel is filled when Simulate draws it (MutationObserver). Save also applies them at once.
- "Edit defaults" button in every Settings dialog (v3SetBody, recSetBody, bfbSetBody). To add a default: add the control id to CATALOG + `df_f_<id>` keys.

## Build 330 (2026-12-10 18:58) — Reprocess a set as "Set 1b / 1c ..."
- "Reprocess" in 5. Next → `reprocessSet(viewingSet)`: the set's kept frames (`res.media`, build 328) go through `finish()` with the current settings; `reprocessOf = {label, reOf}` passes to `addSet` (profiles.js stores `label`, `reOf`). The original row stays.
- Every "setLabel" display now uses `set.label || set.index`.
- Not possible for sets without kept frames (before a reload / before build 328) or while a video is analysing — says so.

## Build 331 (2026-12-10 19:09) — Neck_model, knee on the body map, neck chips, Simulate switch style
- `data/opensim/models/Neck_model.osim` copied from bioscout `models/generic/Neck_model`, with cerv1-6, jaw, skull, ribcage .vtp from `Lernagopal/Geometry`. Still missing (not found in bioscout/models): rotatedcerv7, tlspine, l/r scapula, l/r clavicle — those bones are not drawn.
- Neck_model in the local engine's model list and procterm BUNDLED.
- Record 3D: neck takes switch the view to Neck_model (`swapEnvModel`), driven by the take's pitch/roll/yaw 1-2 (degrees → rad), else by the face-landmark angles split over both levels; other movements switch back to GPK. Coupled aux joints are not driven.
- Body map (Record): `knee: ["walk", "squat"]`; chips are built per <option> (by index), so both neck planes show; click sets selectedIndex.
- `.simSrc` restyled as a full-width segmented control; the raw "sim_srcProject" Bas saw was a stale i18n.js (key is present; `t()` resolves it in node) — Update fixes it.

## Build 332 (2026-12-10 19:13) — reprocess button under the load
- `reprocPaint()` (called from paintRecLoad, openSetRow, after a reprocess): when the shown set (viewingSet) has kept frames and its load, direction or movement differs from the current settings, `#reprocBtn` "Reprocess Set N with X kg and these settings" appears under the load note → reprocessSet().
- The 5. Next card is rebuilt if it lacks the Reprocess button (card made by an older build).

## Build 333 (2026-12-10 19:25) — Physics playground: F1 lap simulator
- New tab "F1 lap" (`f1` in physics.js SIMS) → `src/f1sim.js` (lazy-loaded) in `#phF1`. Data: `data/f1_circuits.json` (23 circuits of the 2026 calendar, metres, from bacinger/f1-circuits, MIT).
- Point-mass QSS lap sim: 5 m resample, smoothed centre line, curvature; corner limit from a downforce friction circle, forward (power/traction/drag) and backward (braking) passes. Defaults 750 kW, 800 kg, ClA 4.5, CdA 1.1, μ 1.8 → Albert Park 1:26.3 (centre line, no racing line).
- Left: circuit map coloured by speed with the car, speed trace; right: dashboard (speed, gear, rpm, throttle, brake, g-g circle, lap/last/best, sectors). Car setup sliders, ×1–×20 time.

## Build 334 (2026-12-11 11:23) — interactive results charts
- `lineChart()` registers each chart's data in `LC` (svg `data-lc`, class `lcI`; capped at 300 charts). Document-level pointer handlers: click → `#lcPop` box with every curve's value at the nearest frame + dashed cursor (and the review video jumps there); drag → shaded range + `.lcTbl` under the legend with Mean / Max / Min / Sum per curve (checkboxes hide columns, `LC_STATS`), Clear removes it. Reference curves are listed too.

## Build 335 (2026-12-11 11:24) — load now changes squat forces
- `enrich`: `res.loadDir` is the dial only for neck; every other movement is "down" (a leftover "push right" made the squat load horizontal → externalKg 0).
- The force surrogate is trained unloaded: its muscle forces and JRF (×BW) are scaled by (body + net external)/body (`r.loadScale`). First-order approximation; ID moments and GRF already used systemKg.

## Build 336 (2026-12-11 11:58) — 3D replay keeps the feet on the floor
- review3d: after setPose, the lowest of calcn/toes (both sides) is compared with its height in the model's default standing pose (`v.footRef`, per model); pelvis_ty is shifted by the difference and the pose set again. Always grounded for now (`review.airOk` hook unused, so jumps stay on the floor too).

## Build 337 (2026-12-11 12:00) — Record v3 order and buttons in the camera screen
- Headings without numbers (sec_personal, rec_step*); "Subject calibration" → "Calibration". Order: Next person, Calibration, Personal details, Movement and metrics (placeLabCard).
- `v3StageBar()` moves #startBtn/#recBtn with their Load video buttons and `.recLinks` into `#stage > #stageBar` (small overlay bar at the foot; above the video controls in review). #recBtn shows only while #controls is not hidden (`.camOn`). #setup / #controls get `.v3Empty` (no box) when nothing inside shows.

## Build 338 (2026-12-11 12:23) — bars under the screen, edit icon, Start new session, About flow
- v3: the review video has no native controls; `#rv3dBar` (play/pause, slider, time) and `#stageBar` (Start camera / Record / Load video + links) are moved out of #stage to sit right under it in #recLeftCol (order -3 on phone).
- "Check landmarks frame by frame" is a ✎ icon in the time bar (v3).
- labNew → "Start new session" (en/pt/de).
- About: new section `#abFlow` (Session → Person → Sets pipeline → Outputs) above "What the numbers mean"; HTML/CSS boxes, stacks on phone; keys abf_*.

## Build 339 (2026-12-11 12:26) — phone fixes
- Start-up error box ignores the browser's "ResizeObserver loop completed with undelivered notifications" notice; the v3Empty card check is deferred to the next animation frame so it no longer feeds that loop.
- hmr_worker: a frame that fails on WebGPU (Android: "ceil() in shape computation is not yet supported for MaxPool") rebuilds both sessions on WebAssembly and retries (`run` → `run1`, posts {epChange}).
- The button overlay in Bas's screenshot was build 337; build 338 already moves the buttons under the screen.

## Build 340 (2026-12-11 12:30) — calibration from any task
- subjectcal.js: "Task" menu (standing still, squat, walking, running, jump, neck test, any other movement; saved as `cal.task`). Moving tasks read up to 20 s of video / 10 s live; lengths are still the median of MediaPipe 3-D world segment lengths (summarise), which movement does not foreshorten.
- Intro paragraph removed; a status line with a red (not calibrated) / green (calibrated) dot sits right under the buttons (`.scState`, `.scDot`).

## Build 341 (2026-12-11 13:24) — Record v3 phone fixes
- Freeze: review `paint` re-armed requestVideoFrameCallback on every "seeked"/"loadeddata" too, so each seek (slider drags) added another chain; now only the callback itself re-arms (`typeof src === "number"`), plus a rAF loop (`paint("raf")`) draws when the time moved but no frame callback came.
- 3D: floor target fixed at 3.5 cm for the foot bodies (the old reference from setPose({}) put the pelvis at floor level); pelvis_tilt/list minus the take's first-second median (camera tilt).
- #stageBar hidden until a take exists (`body.v3HasTake`, cleared by Start new session); From URL link on the empty screen; analysing row sits under the screen; the review screen uses the video's aspect ratio (`--vidAR`, max 72vh).

## Build 342 (2026-12-11 13:40) — calibration crop, keep-calibration question
- subjectcal "From a video": first frame → `o.pickCrop(v)` (askZones, the same box picker as "Box the athlete first"; "whole frame" keeps it all); frames are drawn cropped (upscaled to 512 px) into a canvas for detectForVideo.
- Start new session: if a calibration exists, confirm(sc_keepAsk) — Cancel deletes it, rebuilds the card and resets the 3D model.
- Speed question (not changed): Record's video path is already ~real time (5.7 s clip in ~6 s: pose model on every 1/30 s grid frame + seeks); Live feedback only looks the same because it shows the numbers while the video plays. Options offered: show results live during tracking, or a 15 fps grid.

## Build 343 (2026-12-11 13:47) — box picker fits one phone screen
- playerzones.js askZones: dialog max 96dvh, smaller title/hint, picture max-height calc(96dvh - 150px), Undo / Clear / Cancel / Done in one 4-column row (`.pzBtns`). Used by calibration crop, "Box the athlete first" and multi-player zones.

## Build 344 (2026-12-11 13:48) — calibration no longer hangs
- subjectcal video loop: every seek has a 1.5 s timeout and the loop stops 0.15 s before the end (a seek near the end never fired "seeked" on Bas's phone: bar stuck at ~88 %).
- The "· calibrated" note next to the heading follows the calibration (cleared when it is cleared).

## Build 345 (2026-12-11 13:53) — live metrics while a video analyses; high-fps clips keep every frame
- `liveMetrics` (index.html, next to pendingSet): every tracked frame (worker and page paths) pushes 2-D knee/hip flexion L/R; `#liveMx` under the "Set N · analysing" row shows the current values and a growing line plot (redrawn at most every 120 ms); reset with the row.
- Worker path played clips at ≥1× (`MAX_RATE` floor 1), so a 120/240 fps clip presented only ~60 frames a second and the rest were holes. Now `WORKER_RATE = min(4, max(1/16, 55·frameInterval))`: high-speed clips play slower than real time and every frame is tracked at the clip's own rate.

## Build 346 (2026-12-11 14:01) — muscle ranking chart, plot defaults, review screen width fix
- Results: one "Muscles, ranked" chart (`musRankHTML`/`musRankBody`) with Metric (force-time integral / peak force / peak muscle moment = |F·arm| max over MOM_DOFS, arms from data/moment_arms.json, right-side table mirrored for left) and Side (right / left / both) menus; the choice (`musRank`) is kept across reps and sets. Replaces the impulse and peak bar charts.
- Joint contact force table: the note under it removed.
- Line plots: JCF defaults to the knee (L and R); muscle forces to the strongest muscle only. Ticks set by the user stay (per movement) when the plot menu changes.
- Bug from build 341: the review screen had `width:auto` and collapsed to zero width after analysis (video "disappeared"); now `width:min(100%, 72vh × aspect)`.

## Build 347 (2026-12-11 14:11) — stance foot locked in the 3D replay; muscle ranking R+L
- review3d: after grounding, the lower calcn (within 3 cm of the floor) is the stance foot; it is locked where it landed (`review.lock` {sd,x,z,t}) and pelvis_tx/tz are shifted each frame to keep it there. Re-locks when the other foot becomes the stance foot, the foot lifts, or the time jumps > 0.25 s (seeks).
- Muscle ranking: right and left bars per muscle (SIDE_R / SIDE_L), ranked by their sum (shown at the end); Top 5 / Top 10 / All; "Group muscle parts" sums numbered parts (glmax1/2/3 → glmax (3)). Side menu removed. State in `musRank` {metric, count, group}.

## Build 348 (2026-12-11 14:33)
- The live-metrics hooks from build 345 never landed (the replace missed on indentation): `liveMetrics.push` now sits after both `frames.push` calls (page and worker paths).
- Interactive charts: `chart()` and `curveChart()` (joint angles, moments, power…) now register with `lcReg()` like lineChart, so click / drag-range works on them too.
- Desktop review screen keeps the default camera-view size (4:3, full column; video contained); phones keep the video-shaped screen.
- Live feedback: "Load a video (plays like the camera)" link under Demo → opens the Demo player and its Load video picker.
- Not yet: Record using Live feedback's full live layout (lamp/rings/rep list) while analysing — only the knee/hip live panel.

## Build 349 (2026-12-11 15:04) — set dashboard, arm model in 3D, fixed Record screen, small reprocess button
- `repDashHTML(res)` above the results table (v3): ring = mean of a metric over the live reps with a tick per rep; menu under it (PEAK_VARS keys present + derived `peak_conc_power_w` = peak of summed joint power after the lowest pelvis point). Defaults in `DASH_DEF` (squat/slsquat/deadlift: concentric power; jumpshot: release height; cmj/sj: flight height). Figure: jumpshot → `dashPathFig` (all shot paths grey, mean red, click → nearest point readout); others → `dashCurveFig` (pelvis_ty as COM, 0–100 %, registered in LC so click/drag works).
- 3D replay: `ARM_ACTS` replay on Digital_Athlete.osim (`ARM_MODEL`), arms from 2-D landmarks (`armAnglesAt`: arm_flex in side views, arm_add in frontal, elbow_flex), lumbar_extension → flex_extension. The rep under the video time is used (was always reps[0]). Camera-tilt baseline = the take's most upright 15 % of frames (was the first second → jump shot leaned back).
- Desktop v3 `#stage` is always 4:3 (`!important`), video absolutely contained: tracking preview / review can no longer stretch it.
- Reprocess button: small, in `#recLoadRow` beside Load ("Reprocess Set N", full text as tooltip).
- liveMetrics is per movement: neck → side bend / rotation / flexion from the face points; else knee/hip.
- Tested in headless Chrome with synthetic reps (dashboard, path click, COM popup, ring menu, stage 633×475 in idle/on/review, neck live panel, Digital Athlete pose: hand overhead at 1.94 m, feet on floor). `_t_index.html` is a test copy (git-excluded locally); delete it when convenient.
- Movement definitions are scattered: ACTIVITIES (src/kinematics.js), MOVES (src/biofeedback.js), REC_REGION_ACTIVITIES (src/bodymap.js), PEAK_VARS / DASH_DEF / ARM_ACTS (index.html). Bas asked about one file per movement — proposed src/movements/<id>.js, not built.

## Build 350 — phone: ring left, metrics beside it
- ≤560 px: `.nkTop` stays two columns (112 px ring | muscle forces, force values no longer wrap); `.repDash` likewise (ring | figure). CSS only, not viewed on a phone.

## Build 351 (2026-12-11 15:17) — 3D replay: the standing foot lies flat
- Bas's recording (build 349, squat): standing was fine but in the squat the feet pointed into the floor — the body's overall pitch was wrong, not its height.
- review3d, right after the first setPose: for flat-foot movements (not gait / jump / heelraise / run / walk / sidestep / kick / jumpshot) the lower calcn's pitch (asin of its x-axis' y component) is driven to 0 by changing pelvis_tilt (numeric slope from a 5° probe, two Newton steps). Then the existing grounding and stance-foot lock run.
- Headless test, synthetic squat with a 35° pitch error: foot pitch 0.0° and heel/toe at 0.037/0.035 m through the whole rep.

## Build 352 (2026-12-11 15:56) — Calibration inside Personal details
- placeLabCard (v3): `#recCalCard` is moved into `#labCard` after `#labBodyRow` (flat style, top rule); it folds with the card and travels with it to Live feedback. "Start new session" sits directly above Personal details.

## Build 353 (2026-12-11 16:01) — shot-path click seeks; 3D view aligned with the video
- kinematics.js: `shot_path.t` (video time of each point, i/fps); the dashboard path click seeks the review video and 3D replay there (sets analysed before this build have no `t`).
- `alignView3d()`: camera placed where the video's camera stood — sagittal ±z by facing side (nose vs ear midpoint), frontal +x, oblique ±45°; run once per take when first shown in 3D and from the ⌖ button (`#rv3dAlign`) in the time bar. Camera positions checked headless.
- Known limit: the 3D replay is a fixed-floor, stance-locked reconstruction; it does not reproduce walking across the court or flight in a jump shot.

## Build 354 (2026-12-11 16:20) — jump shot live elbows + releases; ring default; align by body turn
- liveMetrics jumpshot: elbow R/L flexion; a release = shooting elbow's straightest frame (<45° flexion, wrist above nose, ≥1 s apart); dashed vertical line + "release N°" (wrist travel over the 2 frames into release).
- DASH_DEF.jumpshot = release_angle_deg.
- alignView3d: body yaw from shoulder width vs trunk length (0.8×trunk = facing), which shoulder is on the picture's left (facing / away), nose vs ears (left/right); circular mean over the take → orb.th. Headless: front 0°, ¾ left −54°, side right 88°, back 180°.
- Overlay canvases get the same absolute 100%/contain box as the video on the 4:3 desktop screen (skeleton was offset from the player).

## Build 355 — fixes from Bas's single-leg squat recording
- Flat-foot pitch correction capped at ±15° pelvis tilt (it tipped the body ~45° forward on a single-leg squat).
- Chart value box (#lcPop) closes on page scroll and on any click elsewhere (it stayed fixed on screen and stacked over other panels).

## Build 356 (2026-12-11 16:58) — C3D viewer in Visualise; generic live joint
- New `src/c3dview.js` `mountC3dView(host,{buf,name,tr,esc,onClose})`: three.js 3D space (3/4 width) with markers (Z-up lab → Y-up), plate outlines, GRF arrows at COP (−My/Fz, Mx/Fz from the plate centre; sign so Fz is positive), grid; play/slider/speed under it; side panel (1/4): file facts, markers (tick/highlight/names), plates (GRF toggle, Fz readout), events (click → frame), analog channels (click → plot with cursor; click plot → frame). Orbit drag / shift-pan / wheel, ⌖ reset.
- index.html: in v3, a single .c3d picked or dropped anywhere in #viewVisualise is caught (capture phase) and opened in `#c3vHost`; ✕ returns to the normal Visualise.
- liveMetrics generic (generic/movement/auto): knee, hip, elbow, shoulder L/R followed; from frame 100 only the pair with the largest ROM is drawn.
- Not tested with a real .c3d (none reachable here) — please test on 11_05_06's 1_c3dfiles.

## Build 357 (2026-12-11 17:05) — 3D replay matches the video (tested end-to-end here)
- The full app now runs in the cloud test browser (wasm + pose_landmarker_full.task copied into /home/claude/v3); Bas's single-leg squat (50577) analysed and the 3D replay screenshotted at 5 times.
- Cause: the analysis writes no pelvis_tilt for these movements, so the pelvis stayed upright and hip flexion lifted the thighs. `tiltFromVideo(tm, q)`: pelvis_tilt = thigh angle in the picture − hip flexion (mean of both legs; legs agreed within 4°, ~−35° at the bottom); lumbar_extension = −trunk lean in the picture − tilt (lean was counted twice). Not used in frontal views; the flat-foot pitch fix is skipped when the video tilt is used.
- Phone: the tracking preview takes the video's height (no black bands); the record/load bar has a 10 px gap under the screen.

### V2 build 358 (2026-12-12 13:23) -- Live feedback settings icon, Record button with REC badge, delete per rep
- Live feedback: the feedback settings (type, range, lamps/thresholds, hysteresis, sound) moved out of the main Settings into their own dialog `#bfbFbDlg`, opened by a sliders icon `.bfbFbGear` at the top left of the Live Feedback card (`#bfbFbBox` is moved into `#bfbFbBody` at start). The lamp dots still open one lamp's row.
- Record (v3): `#stageBar` shows as soon as the camera runs (`.camOn`), so Record is there before the first take. While recording, `body.isRec` turns the button red and shows `#recBadge` (blinking dot, "REC", mm:ss) on the picture.
- Live feedback rep table (`renderTables`, biofeedback.js): a last column with × deletes that rep (`dropRep`), same as the trial summary.

### V2 build 359 (2026-12-12 13:28) -- Centre of mass height in absolute metres
- Results dashboard figure (`dashCurveFig`): pelvis_ty is plotted as stored, the height above the floor in m (axis from >= 0, 2 decimals, popup/table unit m), not cm relative to the rep start (which went negative). The range table header shows % instead of s on %-axis charts.

### V2 build 360 (2026-12-12 13:40) -- Results curves: right red / left green, one subplot per joint or muscle
- `sidedSubplots(series, bands, hlines, render)`: when the curves have sides, right is SIDE_R (red) and left SIDE_L (green), as in the ranked-muscle bars (no dotted left any more), and each ticked structure gets its own subplot: hip on top, knee, ankle (SUB_ORDER), muscles in their ranked order. Reference curves and gait levels go to their joint's subplot. Used by `lineChart` (joint contact force; old body is `lineChart1`) and the muscle-force plot (`curveChart`). jrfPlot/musclePlot pass `side` in the series options.

### V2 build 361 (2026-12-12 13:53) -- Results: no notes under the curves and force tables
- CSS hides p.note in #chartBox and #forceBox (curve explanations, gait-level note, mean/phase note, missing-coordinates note). Kept: banners and the 'nothing ticked' / 'no muscle forces' messages (class keep).

### V2 build 362 (2026-12-12 13:57) -- Terms: recording and processing tool, not a medical specialist
- termsBody (en/pt/de, and the inline fallback in index.html) and privacy.html: BioScout is a recording and processing tool, not a medical device and not a medical specialist; its figures can contain errors and should be inspected case by case before conclusions are drawn. TKEY bumped to bioscout.terms.v6, so everyone is asked to agree again.

### V2 build 363 (2026-12-12 17:47) -- 3D replay: the whole leg from the video
- `tiltFromVideo` (side/oblique views) now also sets each hip (thigh angle - tilt), knee (shank against thigh) and ankle (foot against shank) from the tracked points, so thigh, shank and foot lie as in the picture; the foot on the floor is flat except in gait, jumps and heel raises. Before, knee and ankle came from the analysis and the standing foot was on its toes with the shank off the video. Checked headless on the single-leg squat take, facing right and mirrored (facing left).

### V2 build 364 (2026-12-12 17:57) -- 3D replay: foot contact model, GRF vectors and point of application
- review3d (end): three contact points per foot (heel, ball, toe tip; pressed within 2.5 cm of the floor), vertical GRF per foot from rep.jm.feet_grf_l/r (src/grf.js; body weight when absent; a foot off the floor carries nothing; lever rule about the centre of mass when both are down and the video gave no split), applied at the quasi-static centre of pressure (model COM from Winter segment masses, dropped on the floor, held inside the pressed part of the foot). Vertical only.
- osim3d.js setPose(q, inDeg, grf, act, contacts): arrows take g.color, a ring marks each point of application, contact dots light up when pressed. Right red, left green. Toggle: #rv3dGrf in the time bar (review.grfOff). i18n env_grf.

### V2 build 365 (2026-12-13 17:15) -- Phone: video stage keeps the camera's 4:3 box
- Phone CSS: #stage stays 4:3 while a loaded video is tracked (lmPreview) and replayed; video, overlay and preview canvas use object-fit:contain, so a portrait video gets black at the sides instead of a long screen. Replaces the build 357 'preview takes the video height' rule.

### V2 build 366 (2026-12-14 12:50) -- Main app (V2, not developer mode) Record back to the build 268 layout
- CSS: the build 269 phone changes (empty camera box before the camera starts, Personal details folded with a caret) now apply only in developer mode (body.v3). Outside it: Personal details open with height, mass and Start new session; '2. Movement and metrics'; the Record card with its links; no empty camera box on the phone. Wide desktop keeps its idle camera box as in 268.

### V2 build 367 (2026-12-16 17:30) -- Try V3 button
- #tryV3Btn at the start of the header links (top right) in the V2 app: sets sessionStorage bioscout.v3.v1 and reloads on the same view (Home -> Record). Hidden in V3. i18n tryV3.

### V2 build 368 (2026-12-16 17:35) -- Glute kick back: hip, knee and ankle moments by open-chain inverse dynamics
- src/legid.js legOpenChain(): the working leg (rep.stance_side) solved from the free foot inwards (Winter segments, measured accelerations, gravity) with the set's added load (res.externalKg) hanging at the ankle; facing from nose vs hip. Wired in the joint-metrics loop (legPrep); fills jm.hip/knee/ankle_moment, so power follows. kickbackNoKinetics note no longer shown. Check: leg held horizontal behind, 80 kg: hip extension 49 N m, +5 kg at the ankle 92 N m.

### V2 build 369 (2026-12-16 17:58) -- Single-leg squat: stance leg per rep
- src/kinematics.js findSLSquatReps: stanceSide(F, band, i0, i1) is now evaluated over each rep's window; knee/hip gates use that rep's leg; returns repSides, and stanceSide becomes the majority. analyse() uses repSides[i] for stance_side, stance knee/hip peaks and the rest-joint check. Before, one side for the whole clip labelled 5 right + 5 left reps all Right.

### V2 build 370 (2026-12-16 18:18) -- Single-leg squat table and dashboard figure menu
- slsquat rep table: Down, Up, Peak knee flexion (stance leg), Peak hip flexion (stance leg); the L-R difference column is gone.
- dashCurveFig(live, key): a menu (.dashVar) picks centre of mass height or the stance leg's hip / knee / ankle angle, pelvis tilt or lumbar extension (DASH_VARS, dashSeries uses each rep's stance_side); window.__dashCurve redraws. i18n dash_var, dash_vHip/Knee/Ankle/Tilt/Lumbar.

### V2 build 371 (2026-12-16 18:31) -- Record: several videos at once
- #fileInput is multiple; analyseVideoQueue(files) analyses them one after the other in the picked order (each its own set), saying 'Video i of n: name'; drag-and-drop takes several too. i18n vidQueue. Checked headless: two clips -> two sets.

### V2 build 372 (2026-12-16 19:25) -- One curve format; Muscle forces section with ranked and 3D views; anatomical muscle groups
- Curves (joint angle/velocity/moment/power, muscle forces, joint contact force): right red (SIDE_R), left green (SIDE_L), and each joint or muscle its own line type (LINE_TYPES; joints fixed by STRUCT_LT: knee solid, hip dashed, ankle dotted). sidedSubplots no longer splits into subplots. Tick swatches show the line type (grey); side ticks red/green. Joint plots get R/L ticks (jointSideSel) when the joint is sided.
- Joint moments: the muscle overlays and muscle chips are gone, and so is the moment-contribution note.
- forcePanel: 'Muscle forces' section with a Ranked | 3D switch (mus3dHTML, MUS3D). 3D loads the athlete (env3dLoad, ENV_MODEL) posed through the rep (slider, starts at the frame of largest total force); each muscle grey -> red by force in body weights, scaled to the rep's largest (legend 0 .. x BW). 'Joint contact force' is its own section below.
- Ranked muscles: 'All' now ranks every predicted muscle (was only the 8 drawn on the curve plot); Group muscle parts groups anatomically (musGroupOf / MUS_GROUPS: quadriceps = vasti + rectus femoris, hamstrings, glutei, adductors, triceps surae, iliopsoas, dorsiflexors, peroneals, deep plantar flexors).

### V2 build 373 (2026-12-17 07:35) -- Single-leg squat live plot: stance knee only
- liveMetrics.make: slsquat draws only the stance leg's knee (right red / left green); the stance leg is the lower ankle in the picture over the last ~15 frames (this.w, this.slSide), so it follows a leg switch mid-video.

### V2 build 374 (2026-12-17 07:41) -- Muscle forces: body map instead of the moving 3D model
- The second view of the Muscle forces section (label 'Body map') is the Movement-and-metrics body figure (bodyMapHTML) with each region filled grey -> red by the largest load its muscles reach in the rep (musBodyHTML, MUS_REGION: quads, hamstrings, glutes, calves, shin, hip and groin; left + right summed), in body weights, scaled to the most loaded region; region list with values under it. No time slider, no WebGL.

### V2 build 375 (2026-12-17 07:46) -- Back to V2 button
- #backV2Btn beside #tryV3Btn (top right), shown only in V3: removes sessionStorage bioscout.v3.v1 and reloads on the same view. i18n backV2. Checked headless: V2 -> Try V3 -> Back to V2 on Record.

### V2 build 376 (2026-12-17 07:55) -- Download session: time-normalised reps
- Tick 'Time-normalised' (#sessDlNorm, kept in localStorage bioscout.sdnorm.v1) under Download session: each take also gets 3_iterations/bioscout_web/<trial>/time_normalised/rep_NN.csv -- 101 rows (frame 1-101, percent 0-100), time_s for reference, then every coordinate, jm_* joint metric, force_<muscle>_N and jrf_<joint>_BW of the rep, linearly resampled (repNormCSV / resample101). The un-normalised files are unchanged.

### V2 build 377 (2026-12-17 07:58) -- V2 Record: session buttons after the results
- #sessActions (Download session + Time-normalised tick + End session) is moved by placeSessActions() to the end of #results, after Open in Simulate, in V2 whenever results are on screen; otherwise it stays in the session card. The session card's own 'Start a new session' is hidden (it is under Personal details), and the trial-name note (#labTrialNote) is hidden.

### V2 build 382 (2026-12-17 14:43) -- Hand and fingers movement (hand model)
- New movement 'hand' (Hand and fingers). A video analysed with it goes to handVideo() instead of the body pipeline: src/handtrack.js runs MediaPipe HandLandmarker (VIDEO mode, 1 hand, frame by frame by seeking) on assets/hand_landmarker.task, which is the standard bundle rebuilt from the mediapipe 0.10.18 wheel (palm_detection_full.tflite -> hand_detector.tflite, hand_landmark_full.tflite -> hand_landmarks_detector.tflite, zip -0), because storage.googleapis.com is blocked here.
- Per frame: flexion of every finger joint (thumb CMC/MCP/IP, fingers MCP/PIP/DIP) from the 3D world points, total per finger, grip aperture (mean fingertip-wrist distance / palm length); 5-frame smoothing; grip cycles by hysteresis on the aperture.
- Results: replay video with the 21 points drawn over it, a table of peak flexion and range per joint, a plot (total per finger, one finger's joints, or aperture), and Download hand angles (CSV). Handedness is flipped because the model assumes a mirrored selfie picture. Live camera with this movement still uses the body model.

### V2 build 383 (2026-12-18 09:31) -- Hand on the Record body map
- bodymap.js: the hands on the front figure are a tappable region 'hand' (REC_REGION_ACTIVITIES.hand = ['hand']), so Hand and fingers can be picked from the Movement and metrics figure; recRegionsFor now walks REC_REGION_ACTIVITIES (so knee and hand tint too). i18n bm_hand.


## Build 384 (2026-12-18) - hand joints
- Hand results plot defaults to each joint (MCP/PIP/DIP; thumb CMC/MCP/IP) with per-joint ticks: colour = finger, line type = joint (solid/dashed/dotted). Index on by default.
- Finger total relabelled as the sum of its 3 joint flexions; a note under the plot explains each view.
- While tracking, a live index-finger MCP/PIP/DIP plot shows under the preview (redrawn every 6 frames).
- i18n: handLiveIdx, handVarJoints, handHowJoint, handHowTotal, handHowAp.

## Build 385 (2026-12-18) - 3D hand model
- New OpenSim model data/opensim/models/Hand_DA.osim, made by tools/make_hand_model.py from the Digital Athlete's hand_r: carpals + metacarpals 2-5 on 'hand'; thumb metacarpal and phalanges are DA's own meshes; DA has no phalanges for fingers 2-5, so they are made from DA's thumb phalanx meshes placed along each metacarpal at typical phalanx/metacarpal ratios (Geometry/<finger>_p1..p3_rvs.vtp). 15 PinJoints, coordinates named as the tracker's angles (index_mcp ... thumb_ip), flexion positive; joint frames sit at the same point in the hand frame so meshes need no offsets.
- Hand results: a 3D view under the video poses the model from the tracked joint flexions, synced with the video; a left hand is shown mirrored. i18n hand3dTitle.
- Not yet: wrist orientation and finger abduction are not driven (pin joints only); not ported to the Python bioscout.

## Build 386 (2026-12-18) - Simulate from one c3d; missing inputs in red
- Simulate > From c3d, step 0: besides the folder button, 'Pick .c3d file(s)' and a drop zone (the whole step 0 box takes drops: loose .c3d files or one folder, read through webkitGetAsEntry). Loose files make a session named after the first file; a single trial with no static-named capture is also copied as <name>_static.c3d so Scale has a static trial (it averages that trial's markers) and the trial itself runs through the rest. All paths go through the same ingest() as the folder button (simtools.js stepWire).
- Inputs the pipeline still needs show red (#e05555) until given: the c3d drop zone (no session), generic model select, static-trial select (CSS :has on the empty option), required step file slots, Scale body mass (cleared live on typing). Error banners red too.
- Tested headless with a synthetic 16-marker trial: session, static copy, pyCGM marker set, iteration made. Pyodide steps not run here (CDN blocked in the test box).

## Build 387 (2026-12-20) - fully offline
- Pyodide 0.26.4 vendored in assets/vendor/pyodide (core + numpy, scipy, openblas, micropip, packaging; 76 MB); pyosim_worker and console_worker load it from there instead of jsDelivr. pip install of other packages in the Terminal still needs internet.
- bioscout's summary page code vendored in assets/vendor/summary_web (summaryhtml, sessionhtml, simfigs; Plotly pointed at assets/vendor/plotly). summarysrc.js still loads jsDelivr first and falls back to this copy. Refresh: tools/vendor_offline.sh [bioscout ref].
- sw_offline.js (generated by tools/offline_list.py; rerun when adding files) lists the extra files: shell = py/**/*.py, data/opensim json + setup_files, all src/*.js; heavy = pyodide, summary_web, plotly, *.task (hand/face/pose), data/opensim/models/** (osim + Geometry). Small heavy files are kept at install; Simulate's ~100 MB (pyodide + OpenSim models) the first time Simulate opens online (page posts {cmd:'offlineSimulate'}).
- Face model: fetched with GET (a HEAD bypassed the service worker, so offline it fell back to Google).
- Fixed: typing in a step option (e.g. body mass) and then clicking Run all lost the click (change on blur repainted the button away); option saves now wait for the pointer release.
- Tested headless: online visit + Simulate -> 151 Simulate files cached; offline reload -> build 387 served, single .c3d dropped, Run all ran Scale, IK, MA in the browser offline (ID/SO need GRF; the synthetic trial had none).
- Still online-only by nature: sign-in/sync/feed, Google Drive, YouTube tutorials, InstantHMR (huggingface model + onnxruntime from jsDelivr), Terminal pip installs.

## Build 388 (2026-12-28) - profile page redesign (viewLogin, viewDash only)
- One flat page: who, first steps (until done), goal, New training session, a week strip that opens to the month, then the day as one line per section (`details.pfLine`, `line()` in dashboard.js) that opens when tapped. Open lines and week/month are remembered per device (bioscout.lines.v1, bioscout.calopen.v1). Water, coffee and mood are logged from the line itself.
- All styling is in `<style id="profile388">` under `body.pf` (set by showView); other views do not match it. Words new to the page are in src/profiletext.js (en, pt, de), the rest still comes from i18n.js.
- Colours, text size, language, version and About/Terms/Try V3 are moved into Edit profile while it is open (nodes moved, back on close).
- Fixed: a new athlete was saved with the fields' defaults (1.75 m, 83 kg) as soon as any profile field changed, and a second athlete saw the first one's height and mass. Height and mass are saved only when typed (heightTouched / massTouched); the recorder still falls back to the defaults.
- Tested headless: all controls on the page, en/pt/de at 360 px, light/dark, desktop; Record, Live feedback, Simulate, Analysis, About and Home compared with build 387 by screenshot: unchanged.

## Build 389 (2026-12-28) - icons back for water and coffee; the athlete's own metrics
- Water and coffee show their ten icons again under the amount; tapping the nth icon sets the count to n (the last filled one, tapped again, takes one off).
- "+ Track something else": name, one of 25 icons in six colours or the athlete's own picture, what a tap adds, unit, daily goal. src/metrics.js (pure: icons, checks, series), stores in profiles.js (bioscout.metrics.v1, bioscout.metriclog.v1), setup dialog #metricDlg. Up to 20 per athlete; more than ten icons for a goal becomes a bar. They shade the calendar and appear in the Progress chart list.
- An uploaded picture is redrawn at 96 px and kept as a data URL in the metric; only embedded png/jpeg/webp passes okImg, also from an imported file.
- In the export file and erased with the athlete; NOT in the account sync: the server's list of record kinds needs `metrics` and `metriclog` first (schema.sql), then PER_ATHLETE in cloud.js.
- tests/test_metrics.mjs.

## Build 390 (2026-12-28) - health rating on top; sports group; assessment, sport picker and recorder in the profile's look
- Health rating (with Full summary) is the first thing under the name, above the goal weight; without height and weight it says what is missing.
- New training session: Strength, Sports (opens Tennis, Padel, Basketball and other sports), Return to play, Tabata, Tom Holland. Sport ids are unchanged. Tennis and padel start on strokes.
- `body.pfm` (showView, never in the lab) gives every page opened from the profile the same surfaces and buttons; `:where()` keeps those rules weak so classed controls keep their look.
- Physical assessment: one line per test, the next one open; tip-toe says repetitions, not strides. Fixed: renderAssess ended on a leftover `next`, a ReferenceError shown as "Start-up error" on every visit.

## Build 391 (2026-12-28) - a health assessment from the RGB Health app, saved to a profile
- `#rgb=<base64url JSON>` in the link (made by bgb-health site/check.js, v 1) or pasted under Physical assessment > Add a result. src/rgbimport.js checks, cuts and escapes it; dialog #rgbDlg asks whose profile it is, and nothing is saved before Save.
- The address is cleaned at start; the text waits in sessionStorage (bioscout.rgbin) until answered, so an update's reload keeps it. The link opens the personal app, also from a lab tab.
- Filed in bioscout.assessments.v1 with `rgb` set and no score: its answers and phone-squat estimates are not this app's tests. Same result twice is filed once.
- It carries `u` (when it was added); cloud.js toRows uses it, else a result older than the last sync would never be sent.
- tests/test_rgbimport.mjs.

## Build 392 (2026-12-28) - an RGB Health report PDF can be imported too
- Physical assessment > Add a result > Choose a report PDF. src/rgbpdf.js: new reports carry the result in the PDF's keywords (`rgbhealth:`); older ones are read from the page by position and size (scores = bar width / 42 mm x 9), in en, pt and de, all four layouts made so far. Scans and re-printed PDFs are refused.
- The same result as link and as PDF is filed once (sameRgb: day, scores, advice). Old PDFs know only the day: noon, and a minute later for a second one that day.
- tests/fixtures/rgb_report_pt.pdf is made up.

## Build 393 (2026-12-28) - physical assessment covers what the RGB Health assessment does; one Import button
- Page: three health lines (sleep, nutrition, everyday movement: three questions each, score out of 9, complaints) above the five movement tests; "n of 8". Questions and advice: src/healthq.js, words copied from bgb-health site/text.js. Kept in the open assessment as `health`, filed as `health` on the record (same shape as `rgb`). Never part of the movement score.
- Import (top right): RGB Health PDF or link, or a BioScout export (.json, same importFile() as Edit profile).
- An import still files its own dated record, and its values fill the open lines: areas not answered here, and the squat (depth, load, power) when no squat is recorded. importedFor(): only what was brought in after the last finished or restarted assessment, at most 90 days old. Importing it again puts the values back. Finishing files answered and imported values together.

## Build 394 (2026-12-28) - three kinds of profile, and routes with GPS (profile interface only)
- `profile.level`: elite | amateur | casual (src/levels.js: which lines and which of the last-7-days numbers each sees). Chosen when a profile is made, changed in Edit profile or from the Last 7 days heading. No level (older profiles) shows everything. Hidden lines keep their records.
- casual page: distance, time, pace, activities; map of the day's or the latest activity; calendar strip. Nothing else.
- src/track.js (pure, tests/test_track.mjs): GPS fixes to distance, time and route; packed polyline; GPX import; map as one SVG over OpenStreetMap squares (attribution must stay). src/trackui.js: the full-screen recorder and viewer, draft in bioscout.track.v1.
- Activities are cardio records with kind, route, src "gps" or "gpx", so they sync, export and count like imported ones.
- A web page gets no GPS while the phone is locked: the screen is kept on with a wake lock, and the page says so.
- currentSettings() now keeps profile fields that have no input (level, tags, foods): saving Edit profile used to drop tags and foods.

## Build 395 (2026-12-28) - profile interface: explanations behind (i), folding results, a simple report
- src/infotips.js: in the profile interface every `p.note` is hidden behind an (i) at the nearest heading (`.keep`, `.banner`, ids, alerts, the cycle caveat and account deletion stay in sight). New notes need nothing special; `data-ihead` marks a heading it cannot find.
- Settings: no skeleton overlay (the profile interface always draws landmarks only); app settings have their own window (#appDlg).
- Results (not LAB): sections Muscle forces (open, body map first), Joint contact force, Joint angles; `resOpen` keeps what is open. The per-set chart sits above Download session. No landmark check button.
- Non-athlete (level casual): water, coffee, own metrics and New training session; `body.pfSimple` shows the body map and the table on the results, session end and past session pages; Full report (`simpleFull`) shows the rest until the profile page is opened again.

## Build 396 (2026-12-28) - profile interface: the training page, shorter and with the last set's video
- Order: body part (folded), movement, camera, last set's video (src/setplayer.js, #setVid), Rest timer button (#restDlg), rep table, Muscle forces, Joint contact force, Time-varying metrics, GPS position, sets table, Each set, Download session. #trainingCard is moved after #results at start; placeSessActions does nothing here.
- "GPS position" is the old position & lift report. The floor map in it comes from the CAMERA (postrack.js), not from GPS; the name is Bas's.
- Every camera set is recorded into memory for playback, gone with the session; only the "keep video" tick puts it in the download.
- deleteSet() (profiles.js), x in the sets table and in a past session, two taps. Set index is now highest + 1. An emptied session keeps an empty record so the deletion syncs. dropPath() for the floor map.
- Gone here: Remove or restore reps, Download trial, Open in Process, the Phone motion card (the sensor still runs for the session reports).

## Build 397 (2026-12-28)
- #restQuick beside the Rest timer button: starts and pauses the countdown without opening #restDlg.

## Build 398 (2026-12-29)
- The top heading (colours, text size, language, version, Update, About) is on every page of the profile interface again; the App settings window of 395 is gone.
- window.BUILD_AT had stood still since 387: set it by hand when tools/bump_build.mjs is not used. "Update ready" no longer shows an empty build number.

## Build 399 (2026-12-29) - Live feedback: one metric, chosen in its settings (profile interface)
- The Live Feedback title and its gear sit under the picture; the "Trial summary" title is gone. The metric menus (main and secondary) are in Feedback settings, and the box names the metric (tap opens the settings). Rep-only values (duration, bar) are in the tables below, not in this menu.
- Everywhere: changing the metric on a PAUSED video re-reads the frame and redraws the plot; it used to keep the old metric until the video moved.

## Build 400 (2026-12-29) - Developer mode in every Settings window
- The Developer mode button and its password box move to whichever Settings window opens (Record, Live feedback, the other screens). It was only in the general one, which version 3 does not show on Record.

## Build 401 (2026-12-29) - Offline copies of the other apps are left alone
- sw.js activate deletes only old caches named bioscout-*. RGB Health and Perry share the origin; before, every BioScout update removed their offline copies.

## Build 402 (2026-12-29) - a past day's training from its videos (profile interface)
- New training session on a past day opens #dayDlg (src/dayvids.js): the day's videos, each with its movement and load, analysed one after the other. Also behind "Videos from this day" on the recorder. A web page cannot search the gallery: with showDirectoryPicker (Chrome on Android 132+, computers) the camera folder is chosen once and its handle kept in IndexedDB (bioscout-folder); elsewhere the person picks and the date sorts. Date: mvhd in the file, else the name (PXL_ is UTC), else lastModified.
- addSet/addManualSet take `at`: a video's set carries the time it was filmed.
- "+ Add sets without a video" (#moreDlg; replaces the by-hand counter here). src/estset.js withEstimates(): hand-counted sets are shown with the mean of the session's videos of that movement (each video once, same load first). Display only: perRep stays empty in the record, so trends and records do not see it. Marked with ≈.
- analyseVideoFile() now awaits finish(): in a queue of videos the next one could start before the last set was filed.
- tests/test_dayvids.mjs.

## Build 403 (2026-12-29) - a past day's videos: the folder first, never the whole gallery by surprise
- In a session on a past day, Load video and Analyse a video file open #dayDlg too (pastDayVideos). The whole gallery is only a small link there.
- Android does not keep a folder's permission between visits; "Show this day's videos" asks again, or reopens the folder window. Without showDirectoryPicker a webkitdirectory input does the job (Firefox, Samsung Internet). iPhone: gallery only.

## Build 404 (2026-12-29) - the camera folder is asked for once per visit
- dayvids.js keeps the folder (or the folder input's files) in `live` until the page closes: no permission call after choosing, none for another day. A folder from an earlier visit costs one question at most. A browser whose showDirectoryPicker refuses goes to the folder input at once from then on (bioscout.nodirpicker).

## Build 405 (2026-12-29) - a past day's session: typed sets first, one import button
- New training session on a past day no longer opens the video window. The recorder shows movement, sets, reps, kg, "Add sets" and "Import videos from gallery" (paintPastDay, body.pastDay); camera, other video buttons, live feedback, load and rest timer are left out. Today is unchanged.
- iPhone: the button opens the gallery in the same tap. The filming date is read from com.apple.quicktime.creationdate; without one the video goes to the chosen day with no time. Previews play for a moment (Safari loads no frame otherwise). The file inputs live inside the dialog, since a modal makes the page inert.

## Build 406 (2026-12-29) - single-leg squat no longer read as running; one Share button
- detect.js: a flight needs the ankles off the floor too (the toe of a planted foot sinks in the picture with depth); walking and running need the feet to swap (feet_swap_frac); a raised foot needs a free leg (free_leg: angle between the shins at the bottom), so a two-footed squat filmed at an angle is a squat again. Two cases added to test_newtasks.mjs, both failed before.
- Recorder: one Share button (paintShareBtn) for the set just analysed and the session; the window has "This set" / "Full session". Past-day pictures carry the training day's date; the session card leaves the minutes out above four hours.
- detect.js: foot, hip and knee signals are the median of five frames, so a few misplaced frames no longer decide the movement (same clip: 5 of 5 runs right).

## Build 407 (2026-12-31) - the profile page as an app home: day bar, four tabs, rings
- dashboard.js renderDashboard draws one tab (view.tab: overview, training, nutrition, sleep) under a sticky bar (homeBarHTML). The calendar is a window over the page (#calDlg, homeCalendarHTML/openCalendar); a day closes it. Styles: end of <style id="profile388">.
- Overview rings: health (rate(), BMI only) in the middle, training days of the last 7 on the left (full at 5), goalProgress on the right. plan.fromKg is the weight a goal started at; older goals use goalStart().
- Name, edit, friends, chat, share, summary and the app header moved to the profile menu behind the picture (body.pfMenu, a history step).
- Explanations: put a <p class="note"> in a card and infotips.js makes the (i); it now opens as a balloon beside it (#infoDlg).

## Build 408 (2026-12-31) - goal band shows the kg left; water and coffee in Overview
- goalProgress returns {v, left}: closeness to the target (empty 5 kg away, or at the starting weight if further). The share of the way from the start read 0% at 82.6 of 83 kg.
- Water and coffee counters are in Overview too, with the athlete's own metrics; still in Nutrition.

## Build 409 (2026-12-31) - health questions: protein asked without naming foods, same words as RGB Health

## Build 410 (2026-12-31) - new Goal window
- Four buttons set the hidden #energyGoal; now and target side by side; "now" can be typed and is logged as today's weight on Save; the plan shows as kg per week and kcal per day, words only when the date cannot be met. Explanations in the (i).

## Build 411 (2026-12-31) - the app header is back on the profile page
- Header (version, Update, colours, language) above the day bar; the bar sticks to the top once the header scrolls away. The goal row shows a tick only when the goal is reached.

## Build 412 (2026-12-31) - login heading is "Select Profile", without the line under it

## Build 413 (2026-12-31) - the calendar can show one thing at a time
- A list on top (#calPick, homeTracks): training, mood, sleep, weight, water, coffee, meals, steps, resting heart rate and own metrics. A logged day gets that icon and amount; the foot says how many days and the average. The choice is kept in bioscout.calshow.v1.

## Build 414 (2026-12-31) - sets by hand on any day, compact recorder buttons, delete in the menu
- #pastBox (sets, reps, kg, Add) shows for today too (handSets()); the import button in it only on past days. Camera button, then small tiles (.recLinks).
- "Delete athlete" is under "Switch athlete" and asks first (#delDlg); it used to delete at one tap in Edit profile. deleteProfile removes the profile only, its records stay under the name.

## Build 415 (2026-12-31) - body fat window: clip, full-screen camera with big words, result
- src/bfclip.js draws the stick-figure clip (SVG from a time). #bfDlg has three pages (data-page intro, shoot, result).
- bfShoot waits until the whole body is in the picture the right way round (bfProblem), then counts down from 5; leaving the picture goes back to waiting. "Take it anyway" shows after 25 s. It used to measure on a timer whatever was in the picture.
- Front camera first (the words are on the screen), spoken instructions with a mute button; the camera opens on Start, not with the window.

## Build 416 (2026-12-31) - how to do each movement
- A ? next to the Movement menu (#moveHelpBtn, profile interface only) and in the add-sets window (#msHelp) opens #moveDlg: a drawn person doing the movement, 3 to 5 frames with captions, what it is, three tips. On "whole trial" or "detect" it lists all exercises.
- src/movedraw.js: key poses (MOVES) and the SVG figure; src/movetext.js: the words in en, pt, de. Both load on the first tap. A new movement in the menu needs an entry in both (tests/test_movehelp.mjs fails otherwise).

## Build 417 (2026-12-31) - meals put together by tapping
- "Add meal" in the profile interface opens #mealDlg: 12 meals as pictures, then size (small 0.65, medium 1, large 1.4), ingredients to tap in and out (up to 4 of each), any other food by name and grams, live picture and calories. The old typed form stays behind "Something else" and in the lab.
- src/mealbuild.js: foods (kcal per 100 g, generic), meals (grams of one medium portion), arithmetic, drawings. tests/test_mealbuild.mjs. The log keeps every ingredient in `items`, the list shows "Burger, large".

## Build 418 (2026-12-31) - my meals, and an empty plate
- #mealDlg has two tabs: Meals, and My meals with "New plate" (every food, in five groups; each food gets its own part of the drawn plate) and the meals the person saved. Any built meal can be saved, changed and deleted there.
- Kept on the profile as `myMeals` (profiles.js profileMeals / saveProfileMeal / deleteProfileMeal; mealbuild.js packMeal / unpackMeal), so it is in the export file and the account sync. At most 60.

## Build 419 (2026-12-31) - own ingredients with grams and calories
- In #mealDlg an ingredient of one's own has a name, grams and calories, for that amount or per 100 g; tapping its tile changes it. Calories the app knows fill in and follow the grams until a number is typed. A typed value is kept on the profile (saveProfileFood). Over 900 kcal per 100 g is refused.

## Build 420 (2027-01-01) - grams of every ingredient
- #mealDlg lists what is in the meal as rows: - / + in grams (1, 5 or 10 at a time), a field to type in, "+1 portion", and x. mealbuild.js gramsOf / setGrams / sized; grams set by hand are in `b.g` and in saved meals (`g`).

## Build 421 (2027-01-01) - a photo of the plate
- #mealDlg: "Photo of your plate" / "From gallery". The photo is recognised on the device (src/food_worker.js, src/foodlook.js, assets/vendor/food) and fills the plate with usual portions; likely others are offered, and a tap in the picture checks that spot. Grams are NOT measured from the photo.
- Model: OpenCLIP ViT-B/32 LAION-2B, picture half, 8-bit ONNX in 4 parts (96 MB) + ONNX Runtime Web 1.22.0 (11 MB). Downloaded on the first use only, after a button that says so; then in the heavy cache (path has /vendor/). words.bin = the 182 names of foodlook.js NAMES as numbers, same order: a new name needs a new row (made with open_clip, prompts averaged).
- Keep assets/vendor/food OUT of sw_offline.js when that list is generated again, or every user downloads 107 MB at install.
- Measured on 75 Food-101 photos (names and thresholds were tuned on the same ones, so expect less): main food first 66, in the first five 71; 88 % of what it puts on the plate is there. Side dishes are its weak point.

## Build 422 (2027-01-01) - sleep quality
- Sleep tab: "How did you sleep?", five faces, one tap (again takes it back). Field `q` on the sleep record, 1 to 5, 0 = taken back, absent = never said; a night may have a rating and no times. Shown in the overview row, under the last 7 nights, as a 14-night mean and as its own list in the calendar. Not part of the health score.
- syncmeta.js wholeNight: merging two copies of a night keeps times from one and the rating from the other.

## Build 423 (2027-01-01) - protein, carbs and fat on the overview wheel
- dashboard.js wheelHTML: health in the middle; around it protein, carbs, fat (a third each, full at the day's target from macroTargets); outside training and the goal. Under it the grams, eaten / target, which open the Nutrition tab; the same line replaces the bare targets there. The casual profile, which has no meals, keeps the old rings (ringsHTML).
- src/macros.js: [protein, carbs, fat] per 100 g for every food in mealbuild.js, foodlook.js and foods.js, found by the logged name in any language, so meals logged earlier count too. A new food there needs a line here (tests/test_macros.mjs fails otherwise). Own foods and calories typed alone are not guessed: their kcal are shown as missing.

## Build 424 (2027-01-01) - own ingredients with protein, carbs and fat
- #mealDlg "Something else" no longer opens the old typed form (that stays in the lab): it opens the own-ingredient form on its own (`solo`), with a button to the food list. Saving the meal also takes what is still in the form.
- The form has protein, carbs and fat in grams, optional, for the amount or per 100 g like the calories. Calories left empty are worked out once all three are typed. Kept on the item as `m100` [p, c, f] and on the profile as `foodMacros` (profiles.js), which also fills in the same food in meals logged earlier. A food with only some of the three counts for those, and its calories stay listed as missing.

## Build 425 (2027-01-01) - one wheel for Overview, one for Nutrition
- dashboard.js wheelHTML(mid, parts, notes) draws both. Overview: health in the middle, around it sleep (full at SLEEP_FULL), training (days of the last 7) and nutrition (kcal of the day's target); casual profiles have water in place of calories. The goal left the wheel, its row stays. Nutrition: calories in the middle, protein, carbs and fat around them; the "Targets for the day" card is gone, its note is in the (i).
- This replaces ringsHTML and the build 423 wheel.

## Build 426 (2027-01-01) - nutrients against what is needed, and logged meals can be changed
- Nutrition tab, "Energy and nutrients": nine boxes (calories, protein, carbs, fat, fibre, sugars, saturated fat, salt, water); a tap opens the scale under the row (dashView.nut keeps which). dashboard.js nutrientNeeds has the limits and their sources. The Energy line under it no longer repeats the macro table (the lab's does).
- macros.js numbers have seven values per 100 g: protein, carbs, fat, fibre, sugars, saturated fat, salt (NUTRIENTS). `m100` on items and `foodMacros` on the profile may still have three. A food without a value makes that nutrient "at least" (part).
- Tap a logged meal to change it: mealbuild.js mealToBuild, profiles.js updateMeal (same `at`, new `u`). Meals keep `form` ("burger:l") from now on; older ones open as a plate. Foods logged in pieces keep their entry (`raw`) until a weight is given; a meal with calories only asks for its weight.

## Build 427 (2027-01-01) - training at a glance
- Training tab, top (not for casual profiles): the body from the front and behind with each muscle group coloured by its sets a week, the days ring, the three exercises with the most volume; week, month or year (dashView.trainWin, kept with the summary choice). Tapping the figure lists the groups.
- dashboard.js LOAD holds the colours: green 12 to 20 sets (Baz-Valle et al. 2022), red from 32 (rule of thumb). trainsummary.js weeklySets, weeksIn (a new user's month is not divided by weeks before the first training), topExercises (reps x liftedKg). bodymap.js bodyHeatHTML.

## Build 428 (2027-01-01) - always a recommendation
- Nutrition circle: eaten, and "/ target kcal" under it. Without a weight, height or age the EU reference intakes stand in (dashboard.js GENERAL_DAY), and a line says so, names what is missing and opens the profile. A logged weight now counts when the profile has none.

## Build 429 (2027-01-01) - days out of 7, 30 and 365, and a day view
- The training rings count trained days out of the days there are (TRAIN_FULL is 7, was 5), in Overview and Training. Training has Day next to Week, Month and Year: the ring shows that day's sets (or minutes of a route), the body figure uses half the week's scale.

## Build 430 (2027-01-01) - muscle balance in the Training tab
- The radar from Overview's Progress (dashboard.js balanceHTML) is a card in Training too, over the period chosen at the top of that tab.

## Build 431 (2027-01-01) - the demo athlete
- Select Profile has "Try the demo athlete": half a year of made-up training, meals, sleep, cycle, weights, assessments and plans (src/demoathlete.js, pure and seeded, counted back from today).
- The demo lives in the tab, not on the device: the first script in index.html sends every "bioscout." key (except theme, zoom, layout, lang, terms, pinBuild) to sessionStorage "bsdemo:", and the meal photos to their own database. So it cannot push real sessions out of the 50 kept, is never synced (the cloud is off in it) and is gone with the tab. src/demo.js fills it, starts it again on a new day, opens and leaves it.

## Build 432 (2027-01-02) - plan a session on the body figure
- The plan form (profile interface) has the figure on top: tapped parts (planParts) list the exercises that train them (plans.js suggestFor), with the sets, reps and load of the last time (lastDose, else 3 x 10). A tap puts one in the plan or takes it out; parts the plan trains are tinted.

## Build 433 (2027-01-02) - order of the overview wheel
- Training, nutrition (water for casual profiles), sleep: as the tabs and the rows under it.

## Build 434 (2027-01-02) - training volume per muscle, as muscle work
- src/musclework.js: joint moments shared over the muscles (static optimisation), each force times its length change; concentric, eccentric, total in J per region. A filmed set with leg moments uses its stored mean curves (`wave`); everything else, plans included, is worked out from posture (MOVES), body and load. Read its header for the limits. A new exercise needs a row in MOVES, or it is listed as not counted.
- Shown from the plan form ("Check training volume", #volDlg) and at the end of a session under the spider plot (#endVol): index.html volumeHTML / paintVolume. Colour is the share of the busiest muscle, not a judgement: there is no known best amount of muscle work.
- Fixed: with a filmed set in an open session the page stopped while starting ("Cannot access kgOf before initialization") and stayed empty. kgOf is a function declaration now.

## Build 435 (2027-01-02) - start today's plan from the overview
- #planGoBtn, right of New training session, only for today and while a plan of today has sets left. "Continue" once sets of it are done: an open session of today with such a set goes on (startFromPlan(id, true)) instead of being filed.

## Build 436 (2027-01-02) - volume as work in Training, and a scale with overload
- Top 3 by volume (trainsummary.js topExercises) goes by muscle work in kJ (musclework.js setWork), not kg moved. repOf keeps worked-out reps, so a year of sets stays fast.
- The volume figure and list now run from low to overload. There is no known limit in joules, so each muscle's work is read in normal sets (`eq`, normalSets, SESSION_SETS 6/10/16 = half of the week's scale): prime movers (regionsFor) one per set, helpers by their work against an everyday exercise, 5 to 12 reps one set, more reps up to two. Replaces the share of the busiest muscle.

## Build 437 (2027-01-02) - each profile its own goal
- Goal, plan and everyday activity are kept on the profile (`goals`), read through energyPrefs (getters) and written with saveEnergyPrefs({ ... }). bioscout.energy.v1 keeps only `mode` in use; the old shared goal goes once (`moved`) to the profile it was made for (moveSharedGoal), or to nobody when that is unclear. The old values stay in the key.
- The menu says Switch profile.

## Build 438 (2027-01-02) - the demo athlete is called Perry
- demoathlete.js DEMO_NAME.

## Build 439 (2027-01-02) - daily goals beside the overview circles
- Overview wheel: training top left, sleep top right, nutrition (water) at the bottom, as the legend under it (`at` of a part).
- src/dailygoals.js: the tick list right of it. On the profile: `daily` (the list) and `dailyDone` (ticks by hand, per day). Five known goals tick themselves from the log; a tick by hand wins. Edited in the goals window (#goalDaily).

## Build 440 (2027-01-02) - fridge and shopping list
- Nutrition page: My fridge. src/fridge.js (logic), src/fridgeui.js (card and window). On the profile: `fridge`, `shopping`, `shopAt`. Shops: Billa, Hofer, other; a new one is a line in SHOPS (id = the Open Food Facts stores tag).
- GROCERY = usual foods with a usual pack, not a shop's range. Real products: Open Food Facts, asked only when the person presses the button (word and shop are sent). Numbers that do not add up are left out.
- Meals: "In my fridge" in the meal window; saving takes what was used out of the fridge (`fr`, `fid`), cooked weight turned back to bought weight (`cook`).

## Build 441 (2027-01-02) - plans for non-athletes, a badge for the kind of profile
- Casual profiles have Plan a session too (quickActsHTML).
- levels.js levelBadge: star, dumbbell, heart; on the avatar (paintWhoAvatar), in the list of profiles and in the choice of kind. A profile without a level has none.

## Build 442 (2027-01-02) - the fridge is an icon
- No section any more: a small fridge right of the circles in Nutrition (fridgeIconHTML) opens the window, which has the shopping list and "Make a meal from it".

## Build 443 (2027-01-02) - brands per shop
- A tap on a food lists the shop's own products of it with their nutrition facts (fridge.js shelfURLs: Open Food Facts category + shop, and the shop's own brands; then the German word). "With usual values" stays as the last choice. Answers stay on the device for 30 days (bioscout.products.v1).
- A product has `pic` (the food it looks like) instead of `key`: weighed as sold, so its name in a meal says dry or raw weight.
- Shop is a drop-down; shopBadge = initial on a colour of this app. Not the shops' logos: those are theirs.

## Build 444 (2027-01-02) - daily goals follow the log again
- Ticking and unticking by hand before anything was logged left a 0 that beat the log for good. Now only what differs from the log is kept (1, -1); an old 0 is ignored. A logged night under 7 hours shows a red X.

## Build 445 (2027-01-02) - the whole Nutrition page for non-athletes
- Casual profiles get the rings, meals, nutrients and the fridge too, and may put calories and protein in their daily goals. Their overview keeps water in the wheel.

## Build 446 (2027-01-02) - exercises by volume as a section
- The top 3 left the top of Training; under the muscle group balance, exercisesHTML lists up to 12 exercises of the period with their drawing (movedraw.js), a bar (kJ) and, on a tap, the sets-a-week scale of each muscle they train.

## Build 447 (2027-01-02) - the planner
- Overview: Plan (next to New training session) opens #programDlg: a day, a week or a month from a goal. src/program.js makes it (sets a week per muscle, menus fitted to calories and protein), src/programui.js is the window, openPlanner in index.html saves it.
- Saved as ordinary plans with `auto: 1` (profiles.js replaceProgram: planning the same days again replaces these, never plans made by hand), `mealPlan` and `planner` on the profile. Planned meals show in Nutrition; Log opens the meal window with that meal.
- No fat-loss plan below BMI 18.5 or under 18.

## Build 448 (2027-01-02) - delete a whole session
- A bin in the session's row on the day and a red button at the end of its page (data-rmsess, askDropSession, profiles.js deleteSession). Asks first; the empty record stays for the other devices, as with deleteSet.

## Build 449 (2027-01-02) - body composition
- Overview row between sleep and goal opens #bodyDlg: weight (the weights log) and body fat of the day (`bodyFat` on the profile: { day: % }), fat and lean mass from both, or the camera. The latest body fat also becomes the goal's "now".
- Progress graph: body fat under the weight, and as a choice of its own (not in SUMMARY_CHARTS, which the lab shares).

## Build 450 (2027-01-02) - daily goals as a line that opens
- The tick list left the circles (full size again, in the middle) and is a pfLine ("daily") between Weight and Mood, with how many are done.

## Build 451 (2027-01-02) - progress by icons
- The drop-down of the progress graph is five icons (PROGRESS in dashboard.js): body (weight, body fat), training (time of day, intensity, volume per weekday in kJ, days between sessions), muscles (balance, movements), nutrition (calories, macros, water, and what the person counts themselves), sleep. Old saved choices are mapped (WAS).

## Build 452 (2027-01-02) - smooth, readable body curves
- Weight and body fat are drawn as a monotone cubic through the measurements (weight.js smoothWeights), dashed after the last one. A tap, drag or arrow key reads a day (wireCurve): measured, between two measurements (marked as about), or the last value still standing.

## Build 453 (2027-01-02) - fix: taps on the body curves
- 452 went out with an undeclared variable in wireCurve, so a tap did nothing. Fixed; a tap near a measured day picks that day.

## Build 454 (2027-01-02) - a thin frame around each Progress graph
- CSS only, plus wireCurve reads the tap through the drawing's own matrix, as the frame has padding.

## Build 455 (2027-01-02) - room inside the frame of the Movements list

## Build 456 (2027-01-02) - one reminder a day
- Profile menu > Daily reminder (src/remind.js, sw.js periodicsync). No server: an installed Chrome/Edge app wakes the worker at most every 12 h and it shows a notification from 11:00 if nothing was logged. The moment is the browser's. A fixed time, and iPhone, go through the calendar (.ics, or a Google Calendar page on Android).
- Real push (Web Push) would need a server that keeps each phone's push address; not done, as the app is to collect no data for now.
