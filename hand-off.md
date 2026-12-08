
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
