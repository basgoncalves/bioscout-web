# BioScout Web — hand-off (2026-12-06)

Hand-off notes from the chat with Claude on 6 Dec 2026 (builds 232 → 250).
Nothing from builds 232–250 had been committed when this file was written. Bas commits and pushes himself.

## Working rules (from Bas)
- **Version 3 may be on `main`, but it must be deployed ONLY in Developer mode** (Bas, 2026-12-07 08:09; this replaces the 2026-12-06 no-merge rule, which he lifted). Nothing of version 3 may show to a visitor who has not gone through the developer page: keep every V3 style on `body.v3` and every V3 behaviour behind `V3UI`.
- Never commit or push. Give Bas bash commands in chat (paths as `C:/...`), and leave out any Co-Authored-By line.
- Commit messages start with the version and build, e.g. `git commit --no-verify -m "V2 build 250: ..."`.
- Every user-visible string needs a key in `src/i18n.js` in en, pt and de.
- Pages and HTML need dark mode.
- Bump the build by hand. `window.BUILD` and `window.BUILD_AT` in `index.html` must match `const BUILD` in `sw.js`. The git hook needs node, and Bas's shell has none.
- Don't include Bas's own uncommitted edits in commits: `py/pyosim/*`, `src/summaryhtml.js`, `src/visualise.js`.
- Reply endings: "good boy" (pass) or "bad girl" (fail). Times in Vienna local time.
- Test features on session `C:\Git\bioscout\example_data\orthoload\simulations\H1_orthoload\11_05_06` (Python bioscout). Use conda env `msk311`.
- When changing the version, also update `README.md` and the setup files.

## Pending commit (run from Git Bash)
```bash
cd C:/Git/bioscout_web
git add index.html sw.js src/biofeedback.js src/i18n.js metrics.html assets/demo builds.json tools/builds_json.mjs hand-off.md
git commit --no-verify -m "V2 build 250: Record/Live feedback layout, rep report and polar windows, demo clips, older-build menus"
git push origin main
```

## What changed, by area

### Record (index.html)
- The session card title is now "Session" and the subtitle line is gone. The set box plot is wider, with larger text (font 15 on a computer). The metric drop-down (`.thsel`) is larger.
- **Rep report window** (`#repDlg`, `openRepReport()`): click a rep or the mean row in the reps table. It moves `repTabs`, `loadBox`, `chartBox` and `forceBox` into a dark full-width dialog with the clip looping, and moves them back on close. The video is not yet synced to the rep.
- The **polar joint-loading plot** is out of the main page. The "Joint contact forces (polar plot)" button opens `#jcfDlg`, with fit-to-window and zoom (−/Fit/+, Ctrl+wheel; `jcfFit` / `jcfSet` change the width).
- The line plot is no longer stretched: `chartW()` sets the viewBox width to the box width.
- An **(i) helper** `infoTip(html)` (CSS `details.iTip`) is used:
  - on the trial title ("2 × Squat"), holding the grading text, camera, sides and view notes and the countermovement warnings;
  - on "Muscle and joint forces", holding the surrogate R² and the Limitations link.
- The line-plot title has a **"Metrics" link** to the new general page `metrics.html#<metric>`, which explains how each plot is calculated. The peaks line and the notes under the plot were removed.
- **Force sections side by side** at ≥1200 px: `.forceGrid` with 3 columns, wrappers `.fgCol`.
- "Check landmarks frame by frame" now sits under the rep tabs.
- Height, body mass and the load button sit above "Next person" and are no longer in Settings.
- **Computer layout:** two columns from the start. On the left, an empty camera box `#stageIdle` with Start camera / Analyse video buttons (`data-stageclick`). After a file is analysed, the page falls back to one column. The live camera was 0 px wide, so the camera ran unseen; fixed (`#stage.on{width:100%}`).
- Back and Home were moved next to Settings in both views (`.recNav`, shown only in lab mode).

### Live feedback (src/biofeedback.js + index.html)
- **Computer layout** mirrors Record:
  - `#viewBiofeedback > .card` is a 2-column grid, and `#bfbLiveWrap` becomes `display:contents`.
  - `.bfbLive` and the idle `#bfbIdle` sit on the left.
  - The right column has, in order: a foldable "1. Movement and metrics" (`#bfbMoveFold`, body map + movement), then "External device" (`.bfbExtDev`, Arduino + Activate), then a foldable "2. Live Feedback" (`#bfbLiveFold`).
- The reference-band tick box sits under the plot. The reason there is no band is behind an (i) (`#bfbLitTip`).
- Rings view: a shorter box (150 px), with the value on the left and the ring on the right. The label is "Session highest".
- The bar is tracked at the **grip** (30% wrist + 70% mid-knuckles, landmarks 15/17/19 and 16/18/20), not at the wrist.
- New movement **Glute kick back** (`kickback`, hipFlex below 10°, metrics include glutesF and hamsF). The hip angle has no sign, so extension past neutral reads as positive.
- **One metric menu:** the one above the rep table drives both the table and the plot. `#bfbMetricRow` is hidden. For bar metrics the table shows rep values (`BAR_REP`: barPow→barPpk, barVel→barVpk, barY→barRange, barX→barDrift).
- **Demo clips** live in `assets/demo/` (walk, run, squat, deadlift), about 1.2 MB in total. They are fetched only when tapped and are not precached. Walk and deadlift are Mixkit (free licence); run and squat are Bas's own clips. The originals are in `C:/Users/Basilio/Videos/dynamic_tasks/demo`.

### Older builds
- The ▾ after the build number opens the Version and Build menus (`#relSel`, `#buildSel`). They only work on https (the live site).
- `builds.json` was rebuilt from the history of `sw.js` and has 77 builds. `tools/builds_json.mjs` now parses `git log -p -- sw.js` in one pass. Re-run it with node before committing.

### Review 9 (market)
- `_private/review/9_2026_Dec_Review_Sports_Tracking_Market/`: md, market.json, PDF and interactive HTML. Artifact: https://claude.ai/artifact/GQd1LvnUtVTEevMUNjWyWr

## Open items
1. Bas's message was cut off: "change the 'Record' in main menu for …". Ask him what the new label should be.
2. Sync the rep report video to the rep, matching `C:\Users\Basilio\ucloud\Charite_Data\results\K2L_Gehen_01_knee_muscle_contributions.mp4`. Folder access was never granted.
3. Deadlift rep counting in Live feedback may count each lift twice: values alternate about 30° / 82° on the demo clip.
4. The jump promo video (pelvis path, jump height, knee moment and muscle contributions): a draft frame was shown, and Bas's feedback is still pending.
5. Possibly make the kick-back hip angle signed.
6. Pandy muscle-force reference bands need their normalisation from Bas.
7. An old RPE popup request was never done. Confirm with Bas before starting it.

## Testing notes
- Local server: `python serve.py` (no-cache), or `python -m http.server 8765` (port 8000 is blocked on Bas's PC). On localhost the service worker bypasses its caches.
- Known failing tests that were already failing before this work: `test_dom_ids` (viDragCss), `test_wiring` (5 known problems), `test_sessionsummary`. Use `window.matchMedia` (not bare `matchMedia`) to keep the wiring test quiet.

## Build 251 (2026-12-06, ~11:50) — one right-hand column for Record and Live feedback
- **Shared top cards.** `#labCard` (height, mass, load, Next person, Data protection) is moved by `placeLabCard(id)` (called from `showView`) to the top of whichever view is showing. Its "Lab demo" title and (i) are hidden (`#labCard > .labHead`).
- **Record gets "1. Movement and metrics"** (`#recMoveCard`, a `details.secCard`): body map (`renderRecBody`, `REC_REGION_ACTIVITIES`/`recRegionsFor` in `src/bodymap.js`, sports included) plus the `#activity` menu (moved in by `enterLab`).
- **Record button:** in lab mode `#startBtn` reads "Record" (key `recModeRecord`). Analyse a video file / From URL / Screen record are small links (`.recLinks`, `button.recLink`). On a computer, Analyse is hidden there because the camera screen on the left has it. `srRecordScreen` is now "Screen record".
- **Live feedback:** the outer card is flattened. Each block is a `.secCard`: 1. Movement and metrics, 2. Live Feedback, and **3. External device** (`#bfbExtFold`, foldable, new key `bfb_step4`). Its own Data protection is hidden because the shared card carries it. In lab mode, `#bfbBodyRow` is hidden and height/mass come from the shared card (biofeedback.js sync + `enterLab` listener).
- `#bfbCamNote` (camera errors, loading hints) now sits right under the live picture inside `.bfbLive`, rather than at the bottom of the right column.
- Not checked visually in a browser yet.

## Builds 252–253 (2026-12-06)
- 252: "1. Personal details" title (key `sec_personal`) on the shared card. In Record it is always placed above the movement card (`placeLabCard`). Sections renumbered. The status line now reads just "Ready".
- 253 (Live feedback):
  - The Source menu (`#bfbSrcRow`) sits above the picture.
  - Under the picture are two `.secCard`s: "Trial summary" (`#bfbQuick`, key `bfb_trialSum`) and "Live Feedback" (bars, plot, reference band, bar path, Arduino inputs; key `bfb_liveSec`).
  - Section 2 is renamed "2. Source". Its buttons now read "Camera" and "Accelerometer", the latter with an (i) (`bfb_accTip`).
  - Clicking the lamps in the picture's corner (`.bfbDots`) opens Settings at the thresholds.
  - Not checked in a browser yet.
- 254: Two new per-shot jump-shot metrics, `shotRelAng` (release angle) and `shotRelSpd` (release speed, m/s). Both are taken from the shooting wrist's path in the picture, at the fastest rising speed in the 350 ms before the hand's highest point. They are scaled to metres by height (hip-to-ankle = 0.49 × H) and corrected for the video aspect ratio (`makeDetectors(emit, scale)`). They are hand estimates and need a side-on view. Not yet tested on a real shot clip or against a radar or ball-tracking reference.
- 255–259: The movement menu stays visible when its section is folded, and the body-map hint moved into an (i). The Source section was removed (Camera / Accelerometer / Demo are now on the idle camera screen). Per-shot metrics can be picked in the metric menus. Fold states are kept in `bioscout.folds.v1`.
- 260:
  - The trial summary shows the last 4 reps on a computer.
  - Its "Value to show" menu moved under the Movement menu (`#bfbQuickSelHost`).
  - The lamp pop-up (`dialog.bfbLampDlg`, now inside `#viewBiofeedback`) is compact, with a large on/off tick.
  - The rep report has ‹ › buttons, ← → keys, and a "Compare with" menu (another rep, or the average of all reps). The comparison is drawn as a dashed line on 0–100 % of the rep, with a column in the values table.
  - Open: a jump-shot stick figure with arms and the ball at release. The figure in "Joint loading at key instants" (jointload) is legs only, and the samples store angles, not landmarks.
- 261: The camera views (`#stage`, `#bfbStage`) can be resized from the right edge, the bottom edge or the corner (`.rsz` handles). Double-click a handle to reset. Sizes are kept in `bioscout.stageSize.v1`.
- 262–271: see the commit messages. Main points:
  - Demo pop-up: task menu above the metric menu, Trial summary on the right, Live Feedback under the picture. A paused video is not re-analysed.
  - Metric menu: "Muscle force" and "Joint contact force" each open a second menu (`fillSel`, `GROUPS`). Notes sit behind an (i) (`updInfo`; `#bfbHint` is hidden).
  - Jump shot: `shotRelAng` / `shotRelSpd` draw the hand path and release arrow (`drawShot`, `st.shotPath`). `assets/demo/shot.mp4` is Mixkit 2284 (front view, so the release angle reads near 90°).
  - L / Both / R tracking (`cfg.trackSide`, `#bfbSideSel`). One ring per tracked side, coloured by the lamp reached.
  - Camera views resize from the edges or corner (`.rsz`, `bioscout.stageSize.v1`); the right panel follows.
  - All sections start folded, Personal details included (`#labCard.fold`). The phone shows the idle camera box.
- 272 (not checked in a browser):
  - **Range feedback**: Settings → Feedback type (`#bfbFbType`, `cfg.mode` = "thr" | "range", `cfg.rLo` / `cfg.rHi`). Inside the range, lamp 1, the bar and the ring are green (`GREEN`); `isRange()` / `inRange()` feed `meets`, `lampStates`, `levelNow` and `levelOf`. In range mode a lamp click opens the range row.
  - Settings pop-up has headed groups (`.bfbSetH`). The per-lamp Motor ticks are hidden; the motor is set in the Arduino settings ("Start with").
  - **Scale model** window (`#bfbScaleDlg`, `openScaleDlg` / `openScaleReview`): instructions, Start calibration, Check dimensions. The review shows the current and rescaled stick figures (`scaleFig`) with editable lengths; nothing is used until Accept (`scalePend`). The .osim load goes through the same review. The lengths table at the bottom of Settings is hidden.
  - Live feedback's idle camera box keeps Record's default width.
  - Also 272: a plot-capable pick in the metric menu always equals the plotted metric. "Live inputs" is a folded `<details>` that opens when a port connects (`anFold`). Demo: a virtual heart-rate signal (`hrDemo` / `hrTick`, `#bfbHrDemo`), a synthetic trace and not a measurement.

## Design refresh (branch `design-refresh`, 2026-12-06 ~15:45) — local only, nothing committed
A visual redesign layered over build 278. The build number was NOT bumped: bump it (index.html + sw.js) when this is kept.
- **Where:** `index.html` gets a second stylesheet `<style id="skin3">` right after the main one, a `<header class="topBar">` around the brand / appearance / tagline, a new home (`#homeHero`, `.homeFoot`), and one classic `<script>` before the module (the example jump). `src/i18n.js`: 15 `hero*` keys in en/pt/de. `sw.js`: the font added to SHELL. New `assets/fonts/` (Archivo variable, OFL licence text beside it).
- **Look:** surface colours tinted from the logo's teal (light and dark, written twice as usual), Archivo for all text (wide cut for titles), the five accent schemes unchanged.
- **Home:** a dark panel with a simulated countermovement jump drawn as a strip of figures over time, knee flexion and vertical ground force under it on the same time axis. Hover, drag or arrow keys move through time; it plays once on first view (not with reduced motion). It is labelled as simulated: COM path = quintics on the ground + ballistic flight, force = 1 + a/g. Its knee/force colours are fixed, not the accent. Doors are tiles (3 / 2 / 1 columns by the home's own width, container queries); Record is the filled one. Data protection, Glossary and Developer mode sit in one row under them.
- **Everywhere:** pill nav buttons, one chevron for every fold (`details > summary`, `#labCard .secHead`), focus rings, softer cards and dialogs (blurred backdrop), the idle camera box is a dark grid with readable buttons (the outline buttons were dark on black), dark buttons use dark text on the lighter accent (`--onAccent`).
- **Fixed on the way:** the address ends in `#viewHome`, so a home tall enough to scroll opened below its header (`scroll-margin-top` on the view sections).
- **Checked** in a headless Chrome at 1440, 900 and 390 px, light and dark, en/de/pt, teal/rose/amber: Home, Record, Live feedback (idle), Process, Simulate, Visualise, Analysis, Physics, Settings and Data protection dialogs. **Not checked:** developer mode (login, dashboard, feed), a live camera or an analysed video, Safari/iPhone.
- Tests: `test_i18n` passes; `test_dom_ids`, `test_wiring` give the same output as build 278; `test_sw_cache` fails on `src/assets/demo/` (from Live feedback's demo clips, not this change); `test_sessionsummary` was failing before.
- **Example movements (added ~16:05).** The home panel now has a picker, Jump / Squat / Walk / Run (`#heroTasks`); 12 more `hero*` keys.
  - Squat: same method as the jump (COM path -> force, legs solved), about 110 degrees of knee flexion.
  - Walk and run: thigh, knee and ankle angle curves and each leg's vertical force are hand-drawn to the textbook shapes over the gait cycle, NOT from a data set and not derived from one another. The pelvis is placed so the lowest foot is on the floor and the loaded foot does not slide; the figure crosses the strip at its own speed (walk about 1.4 m/s, 1.5 m stride; run about 3.7 m/s), so the strip's width sets the duration. Traces and read-outs are the right leg's; the far-side limbs are drawn dimmer.
  - If the curves should be real, the place to put measured ones is the `hip` / `knee` / `ankle` / `force` entries of `walk` and `run` in the script before the module.
- **Picker trimmed (~17:30, at Bas's request).** Walk / Run / Squat, walk first; the jump is gone (code and its keys). The squat no longer slides along the time axis: the figure stays in one place, with faint figures of the way down drawn over each other, and only the traces run over time (`still` and `xFix` in the script). This edit was patched into the page as it stood at 17:22, which already carried another session's build-279 changes (`.bfbPlot.rings.shot`, `window.BUILD = 279`); those were left as they were.
- **Record: tracking preview on the left (~17:35).** On a computer, while a video file or link is tracked, `.lmPreview` takes the camera box's place in the left column and the idle box is hidden until tracking ends (CSS only, next to the Record layout rules in the main stylesheet; no script change). Checked with a stand-in preview in headless Chrome, not with a real tracked video. The phone layout is unchanged. Build number not bumped.
- To drop it all: `git checkout main` after `git restore index.html src/i18n.js sw.js` and removing `assets/fonts/`.
- 280: Back camera by default. New **About** page (`#viewAbout`, header link `#aboutLinkBtn`): the example-movement hero moved there from Home, followed by:
  - Live feedback as the lead section, with a button that opens it (`data-abgo`).
  - An outputs table with reference ranges taken from the LIT table.
  - The route to OpenSim (trial export, then the Python pipeline).
  - A "Tested against OpenSim" section, which has no results yet: run `tests/vision_model` and publish the numbers there.
  - Keys `ab_*` and `aboutLink`. Not checked in a browser.
- `_private/opensim_validation/` (2026-12-06): OpenSim vs pyosim vs BioScout Web on a copy of OrthoLoad H1 Walking_01; see its README. OpenSim SO/JRA still needs running in msk311.
- 281: For squats, the knee and hip JCF reference band follows the knee angle (`NORM_JCF` and `angBand` from data/norms.json, Athlete03 GPK bodyweight squat; descent-to-ascent value at the current knee flexion ±0.15 BW). Reps are judged at their deepest knee flexion. Other tasks keep the constant peak band.

## Version 3 (branch `v3.0.0`, opened 2026-12-06 21:05 from main at V2 build 281)
- `window.RELEASE = "V3"`, build count restarted at 1 (`tools/bump_build.mjs`: a new release restarts the count), `sw.js` BUILD = 1, README header and `package.json` version 3.0.0. Commit messages on this branch start `V3 build N: ...`.
- Direction from Bas: the hero with the example movements moved to the About page (he likes it, but it was too much for the front page). For V3 the front page should already be the camera / 3D viewer, with the whole app designed around it. Layout not decided yet.

### V3 build 2 (2026-12-06 21:18) -- the front page is the 3D environment
Bas's answers: one stage with a Camera / 3D switch; the menu options to the right of it, buttons without sub text; the "3D environment" is the area always used for the video, the frames of a video being tracked, or the 3D view of a model.
- **Routing.** In the lab, `showView("viewHome")` (and any non-lab view) now opens `viewRecord`; `enterLab` lands there too. `#viewHome` and its doors stay in the page, hidden: the menu buttons click the doors, so every door handler is unchanged. Home buttons in the other tools therefore come back to the stage; Record's own Home button is hidden.
- **Menu** `nav#v3Menu` in `#viewRecord` (static markup, the doors' icons and names, plus About): Process, Simulate, Visualise, Analysis, Physics playground, About. `.homeFoot` (Data protection, Glossary, Developer mode) is moved under it by `enterLab`. On a computer it is the top of the right-hand column; on a phone it follows the stage (`order` on a flex column: `body.labMode #viewRecord`).
- **Stage.** `#envSwitch` (Camera | 3D model) and `#env3d` inside `#stage`; `setEnv()` / `env3dLoad()` just before `if (LAB)`. 3D loads `src/osim3d.js` on first use and shows `data/opensim/models/GPK_v4_016.osim` standing (no geometry files are bundled, so it is bones as lines, muscle paths and markers). Drag rotates, Shift-drag moves, wheel zooms. Keys `env_*`.
- **Tracking preview** also takes the stage's place on a phone now.
- **Not done yet:** the 3D model does not follow the camera or a recorded take; Live feedback, Process, Simulate, Visualise and Analysis still have their own layouts (Visualise's 3D view is not yet in the stage); the menu is only on the front page.
- **Checked** in headless Chrome (1440 and 390 px, light and dark): landing, each menu button and Home back, Record <-> Live feedback, Developer mode form, the 3D view loading and rotating. Not checked: a real camera or tracked video (no pose engine there), Safari/iPhone, developer mode's own screens.

### V3 build 3 (2026-12-06 21:32) -- bones in the 3D view
- Bas: the bones were missing; use GPK's generic Geometry as the generic folder. The 24 `.vtp` files of `C:/Git/bioscout/bioscout/models/generic/GPK/Geometry` are copied to `data/opensim/models/Geometry/` (5.4 MB, byte for byte; `.gitattributes` marks them `-text`). `GPK_v4_016.osim` references exactly those 24.
- `env3dLoad()` fetches each mesh file of the model from `GEOMETRY_DIR`, parses it with `parseVtp` and hands them to `Viewer3d.setModel`; a file that fails leaves that bone out. The first view is set back and turned a little (`orb.r` 3.5) so the whole body is in the picture.
- `sw.js`: `/Geometry/` is treated as heavy (cache-first, kept across builds); the files are not precached, they come down the first time 3D is opened.
- If the GPK Geometry changes in the Python repo, copy it again; nothing syncs it.
- Checked in headless Chrome (desktop and phone): all 24 files load, the skeleton draws with the muscle paths. Not checked on a real phone.

### V3 build 4 (2026-12-07 07:50) -- header and menu tidy
- Bas: Developer mode belongs under About and Terms; About only at the top. The header's links are now `.brandLinks` (About, Terms on one line; `.devBox` under them, shown only in lab mode). The password form and the "wrong password" note sit in `.devPop`, a small panel that drops down from the link and closes when the link is clicked again. The menu beside the stage lost its About button (five buttons); Data protection and the Glossary stay under it.
- Local viewing: use `python serve.py 8765` and `http://localhost:8765`. `python -m http.server` let the browser pair a new index.html with a cached old `src/bodymap.js` ("does not provide an export named REC_REGION_ACTIVITIES"); nothing was wrong in the code.
- Checked in headless Chrome (desktop and phone): the form opens, wrong password shows, it closes, About opens from the header.

### V3 build 5 (2026-12-07 07:55) -- header links; the tools laid out like Record
- **Header:** Data protection and Glossary now sit with About and Terms (`.blRow`), Developer mode under them. `.homeFoot` is gone from the page.
- **Process, Simulate, Visualise, Analysis** (Bas: same setup as Record, the 3D view / main plotting view on the left, the settings on the right). CSS only, on a computer (>= 1000 px, desktop layout, lab mode); nothing is moved in the DOM because the modules look their elements up inside their own roots.
  - Process: `#processRoot` is a two-column grid; the dataset card (`.card:has(> .prVis)`: plots, 3D markers, channel ticks) is the left, files / tools / commands the right. In that card the plots take the full width and the channel ticks sit above them in columns.
  - Analysis: `#analysisRoot` grid; `.anResult` (and Basic's results card) on the left, tabs / data / test settings on the right.
  - Visualise: with something open `.rmWrap.rmRun` is reversed (view left, side panel right); before that an empty stage on the left.
  - Simulate: new `#simStage` beside `#osimCard`, with the same 3D model view as the front page (`env3dLoad(host)` now takes its host). It loads when the stage is first on screen; it is not shown on a phone, so nothing is fetched there. It shows the bundled GPK model, not yet the model picked in Simulate or a result's motion.
  - Before a tool has anything to show, the left is an empty stage (`::before`).
- **Checked** in headless Chrome at 1440 px: Process with a made-up CSV, Analysis with its Statistics example, Simulate's model, the empty states, the Data protection dialog from the header; phone header. **Not checked:** Visualise with a real session or results open (only its empty state), Process with c3d / markers / images, Reliability and SPM beyond their structure, Simulate after running steps.

### V3 build 6 (2026-12-07 08:02) -- version 3 only from Developer mode
- Bas: version 3 belongs to developer mode; the developer page gets entries. The Developer mode password now opens `#viewDevHub` (not straight `#viewLogin`): **Version 3.0.0** (`window.VERSION`), **Profile interface** (the full app: athletes, calendar, profile pages; what the password used to open) and **Console**. Bas said three entries and named two; Console is my guess for the third -- ask.
- `V3UI` (sessionStorage `bioscout.v3.v1`, this tab only) is set by the Version 3 entry and cleared by Profile interface. With it `<body>` gets class `v3`, and every V3 style now hangs on `body.v3` (was `body.labMode`); `showView` turns home into the stage only then. Without it the lab is the home with its doors again, Record has no Camera | 3D switch or menu, and the tools keep their one-column layout. The header links (About, Terms, Data protection, Glossary, Developer mode) are for everybody.
- `bioscout.devhub.v1` (sessionStorage) says the password was given in this tab; `#viewDevHub` typed into the address bar without it lands on home. As before this is a front door, not a lock.
- When the version changes: `window.VERSION`, `package.json`, README.
- Checked in headless Chrome: public lab (doors, no V3 parts), the hub after the password, Version 3 -> stage with menu, Profile interface -> "Who is training?".

### V2 build 282 (2026-12-07 08:12) -- ready for main, version 3 behind Developer mode
- Bas lifted the no-merge rule and set the new one above. So that the public app does not claim to be version 3: `window.RELEASE` is "V2" again and the build count continues from main (282); `window.VERSION` ("3.0.0") names the preview, and in version 3 the header stamp is prefixed "V3.0.0 preview". The V3 builds 1-6 of this branch stay in builds.json under release V3.
- Checked before merging: the Update link compares the served build with `!==`, so a build number going down or up is noticed either way; `main` has no commits that `v3.0.0` lacks (fast-forward).
- What a visitor notices compared with build 281: the header links (Data protection, Glossary, Developer mode beside About and Terms), and the developer page after the password. Still only checked in headless Chrome.

### V2 build 283 (2026-12-07 08:22) -- phone: the version-3 stage is the full width
- Bas on his Android phone: the stage (camera / 3D view) was a narrow upright box. In version 3 on the phone layout `#stage` is now forced to the full width (4:3 while idle; the running camera keeps its own shape). Checked at 412 px in headless Chrome (stage 384 px = the menu width); his narrow box was not reproduced there, so confirm on the phone.

### V2 build 284 (2026-12-07 08:26) -- a way back to the developer page
- Bas: the Console's back link landed in the Profile interface, which had no way back; version 3 needed one too. Once the password was given in this tab (`body.hubOpen`): a "‹ Developer page" button shows at the top of "Who is training?" and at the end of the version-3 menu (`.hubBtn`, `goDevHub()`), the header's Developer mode link goes straight to the developer page (also in the Profile interface, where it was hidden), and the Console's back link opens the developer page. Not walked through in a browser yet.

### V2 build 285 (2026-12-07 08:46) -- version 3: the stage in the tools on a phone and in narrow windows
- Bas: Simulate and Process had no 3D view. The two-column layout of build 5 only applies to the desktop layout at 1000 px and wider; below that there was no stage at all. Now, in version 3 without room for two columns, the stage is stacked on top, full width (4:3, at most 62vh): Simulate shows the 3D model there (so the model and bones, about 6 MB, are fetched on a phone too when Simulate is opened), and Process / Analysis / Visualise show the empty stage until a plot or result takes that place. Process has no 3D model of its own: its left side is the plots, and the marker 3D view when a file has markers.
- Checked in headless Chrome at 1440, 1050 and 900 px (stage sizes); not on a phone.

### V2 build 286 (2026-12-07 08:52) -- Bas's pyosim edits go in
- Bas asked for his uncommitted `py/pyosim` edits to be committed so Simulate uses the latest pyosim: ceinms, id, jra, muscles, scale, so (modified) and iaa, cmc, moco (new). The earlier rule to leave them out no longer holds for these; `src/summaryhtml.js` and `src/visualise.js` are still his and still uncommitted.
- Found on the way: `src/pyosim_worker.js` has listed `iaa.py` in PY_FILES since an earlier commit, but `iaa.py` was never committed, and the worker throws on a missing file. So Simulate's in-browser engine could not start on the deployed site until this commit. `cmc.py` and `moco.py` are not in PY_FILES (the browser does not load them yet).
- Not tested here: the VM has no scipy, so the modules were only byte-compiled. The six files that are the same in both repos match `C:/Git/bioscout/bioscout/pyosim` byte for byte; `__init__`, `io`, `ma`, `millard`, `scale` differ between the two repos (not looked into).

### V2 build 287 (2026-12-07 08:53) -- version 3: one top bar, Developer mode in Settings, phone stage
- Bas (phone screenshots): the stage was still narrow on his phone; Back and Home belong at the top; Settings should be there on every screen; Developer mode goes into Settings.
- Narrow stage: the cause was not CSS. The resizable-stage code re-applies a size dragged earlier (`bioscout.stageSize.v1`) inline with `!important`, which beat build 283's rule. In version 3 outside the desktop layout `apply()` now ignores the saved size, and the drag handles are hidden there.
- `#v3Top` (after the header, shown only with `body.v3`, not on the developer page): Back, Home, Settings. The views' own `.labBackBtn` / `.labHomeBtn` / `.recGear` / `.recNav` are hidden in version 3 (they still exist; the same delegated click handler serves the bar). Home is dimmed on Record, which is home.
- Settings opens `recSetDlg` on Record, `bfbSetDlg` on Live feedback, and the new `v3SetDlg` elsewhere. Each ends with a "Developer mode" button (`.hubBtn`, added by script when `V3UI`), which closes the dialog and goes to the developer page. The header's Developer mode link and the menu's "Developer page" button are hidden in version 3. Outside version 3 nothing changed (the header link is still the door).
- No new i18n keys (labBack, labHome, recSettings, devModeBtn reused).

### V2 build 288 (2026-12-07 09:18) -- version 3 tabs in the bar; Settings on the main page; Main app
- Bas: the tools go next to Record / Live feedback in version 3; the main app (version 2) gets the Settings button with Developer mode in it; in developer mode Settings offers "Main app".
- `#v3Top` now holds `#v3Tabs` (Record, Live feedback, Process, Simulate, Visualise, Analysis, Physics playground) and `.v3Nav` (Back, Home, Settings). The tabs reuse what was there: `data-recmode` (the delegated Record | Live feedback handler) and `data-door` (clicks the old home's door). `showView` marks the open one. In version 3 `.v3Menu` and the views' `.recBar` are hidden.
- Outside version 3 (`body.labMode:not(.v3)`) the bar shows only Settings, on `#viewHome` and `#viewDevHub`. In the lab the header's `.devBox` (Developer mode button + password box) is moved by script into `#v3SetBody`; the password closes the dialog and opens the developer page as before. Outside the lab (Profile interface) nothing moved.
- Once the password was given (`body.hubOpen`) every Settings dialog ends with "Developer page" and "Main app" (`.v3DevRow.hubOnly`) instead of Developer mode. Main app = `leaveDevMode()`: removes the three sessionStorage keys and reloads `?lab=1#viewHome`, so the password is asked again next time.
- New i18n key: `devMainApp` (en/pt/de).

### V2 build 289 (2026-12-07 09:40) -- version 3: Physics playground with the viewer on the left
- Bas: the playground should be laid out like the other tools. CSS only, on `body.v3 #viewPhysics > .card`: in the desktop layout from 1000 px a two-column grid with `#phCv` on the left (sticky, up to 70vh) and the picker, Play / Reset, read-outs, sliders and note on the right; `#phRun` (Biomechanics of running) spans both columns. On a phone the canvas is ordered first. `physics.js` sizes the canvas from its box, so nothing changed there. Also in 288 after the first test: the Record stage starts in grid row 1 now that the switch row above it is hidden.
- Jump-shot demo clip: Bas wants a side view with the hoop in frame. Nothing on Mixkit fits (looked through its basketball clips: front views, layups, moving cameras). Best found: Pexels 5192076 "Man Playing Basketball" (side view, hoop left, jump shot; camera drifts in, player fairly small). Not downloaded or swapped yet -- waiting for his yes.
\n
### V2 build 290 (2026-12-07 09:48) -- phone layout: appearance in Settings, heading no longer crowded
- Bas (main app, phone layout in a 640 px window): dark mode and colours into Settings; the heading was crowded. Cause: the two-column heading is a viewport media query (1000 px), so the phone layout in a wide window got it inside a narrow `.wrap`. In the phone layout the heading is now always one column.
- In the lab (main app and version 3) with the phone layout, `.appearance` (layout, dark mode, colours, A-/A+, language) is moved by script into the Settings dialog being opened (`placeAppearance`), before the developer rows; a MutationObserver on `data-layout` puts it back in the heading for the desktop layout. The Profile interface (no Settings bar) keeps it in the heading. Build 289 (Physics playground) was not committed separately; both go in one commit.

### V2 build 291 (2026-12-07 09:46) -- phone layout: Settings rows; layout and language back in the heading
- Bas: the phone / desktop switch and the language menu belong outside Settings; inside, one row each: Font size, Dark mode (a switch), Colours.
- `.appearance` stays in the heading again. In the lab with the phone layout `placeAppearance` moves `#textSmaller`, `#textLarger` and `#swatches` into `.setRows` (built by script, put into the Settings dialog being opened) and back before `#lang` in the desktop layout. Dark mode is `#setDark` (`role="switch"`), which clicks `#themeToggle`; the heading's own toggle is hidden in the lab's phone layout. `.setRows` is hidden in the desktop layout.
- New i18n keys: `setFontSize`, `setColours` (en/pt/de); Dark mode reuses `themeDark`.
- Build stamps: 289 and 290 carried estimated times that ran about 10 minutes ahead; from here the stamp is read from the clock.
- Also in 291 -- Simulate's stage follows the chosen generic model (Bas: picking Digital Athlete must change the view, with its geometry and all its muscles; same for any model). `env3dModel(lib, src)` loads a bundled model by name or `{ text }` of the user's own .osim, with a per-file geometry cache; `simStageShow` re-runs `Viewer3d.setModel` on `#simModel` change, on an own .osim picked (`[data-genericfile]`) and on its removal. Record's 3D view still shows GPK.
- Geometry: 87 .vtp files added to `data/opensim/models/Geometry` (now 111 files, 7.5 MB) so all three bundled models have their bones: arms and hands from `bioscout/models/generic/Digital_Athlete/Geometry`, spine and ribs from `Lernagopal/Geometry`, `l_tibia` / `r_tibia` (Rajagopal) from `Catelli_V4.0/Geometry`. Existing files were not overwritten. Still missing because they are nowhere in the bioscout repo: `clavicle.vtp`, `clavicle_l.vtp`, `scapula.vtp`, `scapula_l.vtp`, and the ball (`soccer_ball*.obj`; the viewer reads .vtp only).
- Not synced: the bundled `Digital_Athlete.osim` (2026-10-15) is older than bioscout's (2026-11-17); both have 575 muscles and 53 bodies, the difference is 36 lines around the ball's geometry frame.
- Checked in headless Chrome: switching between the three models redraws the stage (Digital Athlete with trunk and arm muscles, Rajagopal with its upper body); the only 404s are the four clavicle / scapula files.

### V2 build 292 (2026-12-07 09:55) -- main menu in one column on the phone layout
- Bas (phone): the main app's menu should be one column. In the phone layout `#viewHome .labDoors` is now one column at any width (the container queries gave two from 520 px), icon beside the text. The desktop layout keeps its two / three columns.

### V2 build 293 (2026-12-07 10:12) -- Digital Athlete with its whole skeleton
- Bas: Digital Athlete was missing bones in Simulate's view that OpenSim shows. Cause: `parseOsim3d` (src/osim3d.js) read a PhysicalOffsetFrame's `socket_parent` of `..` as no parent, so geometry on frames owned by a Body (Digital Athlete's skull, ribs, cervical and thoracic vertebrae on `torso`) was dropped. Now `..` resolves to the owning Body / frame. Also helps Visualise, which uses the same parser.
- Clavicles and scapulae: the model's `clavicle.vtp` / `scapula.vtp` (and `_l`) exist nowhere, not even in OpenSim's install. Bas's bioscout `Digital_Athlete.osim` now uses Lernagopal's `clavicle_rv/lv.vtp` and `scapula_rv/lv.vtp` (checked in the viewer: they sit right on both sides). Also edited there: every bone grey (0.8 0.8 0.8), every muscle path visible, every wrap surface hidden; the spine, ribs, clavicle and scapula files were copied into `Digital_Athlete/Geometry` so OpenSim finds all bones in the model folder. The ball (`soccer_ball*.obj`) is still missing everywhere. The bundled `data/opensim/models/Digital_Athlete.osim` is now that edited file (synced with bioscout).

### V2 build 294 (2026-12-07 10:16) -- Simulate: marker set menu and editor
- Bas: drop the note under the generic model; add a marker set menu where the user can bring their own or edit the current one; the marker set must be in the final zip.
- `#simMarkerset` (src/simtools.js `markersetHTML`): "Fitted to the trial" (empty: `bestMarkerset` picks and fits a bundled set, as before), the bundled `markers_FAIS.xml` / `markers_pyCGM.xml`, and the user's own file once one is used. 🔍 picks an .xml, ✏️ opens `editMarkerset`: a table of name / body (suggested from the generic model's bodies) / x y z / fixed, add and remove rows, saved as `<name>_edited.xml` (OpenSim 4 MarkerSet). All go into the existing `scale:markerset` slot; a file chosen this way carries `userPicked`, so the automatic fit no longer replaces it.
- zipSession: the marker set in use is always written to `<project>/setupFiles/` and named in session.yaml / scale_setup.xml, also when it was never written into the session folder.
- New i18n keys `sim_markerset`, `sim_ms_*` (en/pt/de). `sim_modelNote` / `sim_generic_own` are no longer shown (kept in i18n.js).

### V2 build 295 (2026-12-07 10:21) -- the whole model in view after switching models
- Bas: after choosing another model Simulate's view stayed zoomed in and cut the head off. `env3dFrame(v)` now frames every load and every model switch the same way (centred over the root body, r 3.5, a little from the front and above), whatever the earlier zoom.

### V2 build 296 (2026-12-07 10:33) -- Visualise (version 3): the model is the stage
- Bas: the small stick figure is not needed in version 3; the .osim model belongs in the 3D view on the left. In version 3, when Visualise has a model to show (`S.m3`), its 3D view (`.vi3d.viStage`) is rendered as the first child of `.rmWrap` and takes the stage place (the empty `::before` stage is hidden), and `drawA` no longer draws the stick figure, so the plots get the whole canvas. Without a model (no .osim in the session) the stick figure stays. Outside version 3 nothing changed.

### V2 build 297 (2026-12-07 10:38) -- new jump-shot demo clip
- `assets/demo/shot.mp4` replaced by Bas's cut of a YouTube video: https://www.youtube.com/watch?v=nXCol8YeqxQ at 4:00-4:15 (channel LetsGoWarriors, its watermark is in the picture), side view of a real jump shot with the hoop in frame. Re-encoded 640x360, no audio, H.264 CRF 27 (507 kB, was 371 kB). Credited with a link under the demo buttons in the Demo pop-up (`.bfbDemoCredit`, key `bfb_shotCredit`). Unlike the Mixkit clips it carries no free licence: the link is attribution, not permission.

### V2 build 298 (2026-12-07 10:46) -- Visualise: a model even when the session folder has none
- Bas: Visualise (Charite H2R 11_08_15, iteration rajagopal2015) still drew the stick figure. The session folder holds no .osim (its models are in the project's models/ folder), so `S.m3` stayed empty and build 296 fell back to the stick figure. `prep3d` now uses the bundled generic model of the iteration's family (rajagopal -> Rajagopal2015, digital/athlete -> Digital_Athlete, otherwise GPK_v4_016) with the bundled Geometry, posed by the trial's IK. It is the generic, not the participant's scaled model, so segment lengths are generic.

### V2 build 299 (2026-12-07 21:47) -- Analysis > BioScout: a whole project at once
- Bas: an option after SPM, "BioScout", to load a project, split the participants into groups and sessions, combine all the results and output plots and statistics.
- `src/anbioscout.js` (`initBioscout`, `indexProject`), mounted from `mountAnalysis` as tab `bioscout`. Opens the project folder (webkitdirectory) and indexes every .mot/.sto/.csv under `<participant>/<session>/3_iterations/<iteration>/<trial>/`; the result kind is the path below the trial folder with the trial name replaced by `{trial}`.
- UI: groups (add/remove, names editable), one group menu and an include tick per participant, session ticks, iteration, a trial-name filter (regex, case-insensitive), result file, column. Combine: each trial time-normalised to 101 nodes (`normalise` from spm.js), trials averaged per participant x session, group (x session) mean +- SD plot (`curvesSVG`), descriptives of the peaks, per-participant table (peak, minimum, mean), and a first test on the peaks: 2 groups independent t-test, >2 one-way ANOVA, 1 group with 2 sessions paired t-test (first session when there are several).
- "SPM on these curves" hands the trial curves (subject, A = group, B = session) to the SPM tab, "Statistics on the peaks" the per-participant table to Statistics, CSV writes the per-participant curves and peaks.
- New i18n keys `an_bs_*` (en/pt/de). Not tested on a real project folder here; checked with a made-up one in headless Chrome.
