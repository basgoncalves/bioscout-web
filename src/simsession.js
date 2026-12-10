/**
 * simsession.js -- Batch mode of Simulate: the per-step page working inside a
 * bioscout PROJECT folder, in the layout the Python bioscout reads
 * (bioscout/session/config.py, e.g. Charite_Data/tests/_data):
 *
 *   <project>/models/generic/<family>/<model>.osim           models_dir
 *   <project>/models/personalised/<subject>/<session>/<iteration>_scaled.osim
 *   <project>/setupFiles/markers_*.xml, setup_scale.xml ...   setup_dir
 *   <project>/simulations/<subject>/<session>/session.yaml
 *       1_c3dfiles/*.c3d · 2_experimental/<trial>/ · 3_iterations/<iteration>/<trial>/external_biomechanics/
 *
 * session.yaml: `models_dir` / `setup_dir` (relative to project_dir) root the
 * iteration file keys (`./generic/...`, `./personalised/<subject>/<session>/...`,
 * `./markers.xml`); without them a key is relative to the iteration folder.
 * Only the keys this page needs are read; the rest of the file is left as it
 * is (blocks are added as text, never by rewriting the file).
 */
import { c3dToOpenSim, c3dEvents } from "./c3dexport.js";
import { grfEventsFigure, emgProcessingFigure } from "./simfigs.js";
import { summaryModule } from "./summarysrc.js";   // summaryhtml.js lives in the Python bioscout package

let T = (k) => k;
export const setT = (t) => { T = t; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const S = {           // the one open project + session
  root: null, name: "", simDir: "simulations", hasProject: false, newSub: false, subjects: [], all: [], batchSel: new Set(), batchLog: [], subject: "", sessions: [], session: "", ses: "",   // ses = simDir/subject/session
  yaml: "", cfg: null, trials: [], iterations: [], iteration: "", trial: "",
  c3dDir: "1_c3dfiles", c3ds: [], msg: "", busy: false, runLog: [], newIt: null, weight: null,
  skip: new Set(["rra", "ceinms_cal", "ceinms"]),   // the steps' skip ticks, as in Quick run
  exportSkip: false, useEvents: false,               // step 0: time_range of each trial from its C3D events                                 // step 0: 1_c3dfiles -> 2_experimental (only trials not exported yet)
  pick: null,                                        // ticked trials (Set); null = every non-static trial
};
const sp = (rel) => (S.ses ? `${S.ses}/${rel}` : rel);       // session-relative -> project-relative (a single session folder is its own root)
/** session.yaml `c3d_dir` (relative to the session folder, {subject}/{session} filled in) ->
 *  project-relative path; null when it points outside the project folder (or is absolute). */
export function resolveC3dDir(ses, value, subject, session) {
  const v = String(value || "").replace(/\{subject\}/g, subject || "").replace(/\{session\}/g, session || "").replace(/\\/g, "/").trim();
  if (!v || /^([A-Za-z]:|\/)/.test(v)) return null;
  const out = [];
  for (const p of `${ses}/${v}`.split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") { if (!out.length) return null; out.pop(); } else out.push(p);
  }
  return out.join("/");
}
/** Trial names: session.yaml trials + the .c3d stems + 2_experimental folders, in that order, once each. */
export function mergeTrials(yamlTrials, c3ds, exported) {
  const seen = new Set(), out = [];
  for (const t of [...yamlTrials, ...c3ds.map((n) => n.replace(/\.c3d$/i, "")), ...exported]) if (t && !seen.has(t)) { seen.add(t); out.push(t); }
  return out;
}
/** A static trial by its name: static / statisch / statique / estatico / "cal", anywhere in the name. */
export const guessStatic = (names) => names.find((t) => /stat(ic|isch|ique)|est[aá]tic|(^|[_\W])(cal|neutral)([_\W\d]|$)/i.test(t)) || "";
const hasRoot = (key) => (["model_generic", "model_scaled"].includes(key) ? S.cfg.top.models_dir : S.cfg.top.setup_dir) || "";
/** An iteration file key -> project-relative path (models_dir / setup_dir when set, else the iteration folder). */
export function itPath(it, key, val) {
  if (!val) return null;
  const v = String(val).replace(/<subject>/g, S.subject).replace(/<session>/g, S.session).replace(/<iteration>/g, it);
  if (/^[a-zA-Z]:|^\//.test(v)) return null;                 // absolute: not reachable from the folder handle
  const root = hasRoot(key);
  if (root) return `${root}/${v.replace(/^\.\//, "")}`;
  return sp(`3_iterations/${it}/${v}`);
}

// ------------------------------------------------------------------ folder helpers
/** Project-relative path with "." / ".." resolved ("a/b/../c" -> "a/c"). Throws when ".." climbs above
 *  the project folder: the browser's folder handle cannot reach it (and rejects ".." as a name). */
export function normPath(path) {
  const out = [];
  for (const p of String(path || "").replace(/\\/g, "/").split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") { if (!out.length) throw new Error(`path leaves the project folder: ${path}`); out.pop(); }
    else out.push(p);
  }
  return out.join("/");
}
async function dirAt(root, path, create = false) {
  let d = root;
  for (const p of normPath(path).split("/").filter(Boolean)) d = await d.getDirectoryHandle(p, { create });
  return d;
}
async function listDirs(root, path) {
  try { const d = await dirAt(root, path); const out = []; for await (const [n, h] of d.entries()) if (h.kind === "directory" && !n.startsWith(".")) out.push(n); return out.sort(); }
  catch { return []; }
}
async function listFiles(root, path, re) {
  try { const d = await dirAt(root, path); const out = []; for await (const [n, h] of d.entries()) if (h.kind === "file" && re.test(n)) out.push(n); return out.sort(); }
  catch { return []; }
}
const C3D_DIRS = ["1_c3dfiles", "c3dfiles"];
async function c3dDir(root) { for (const d of C3D_DIRS) { try { await dirAt(root, d); return d; } catch { /* next */ } } return C3D_DIRS[0]; }
async function readFile(root, path) {
  try { const parts = normPath(path).split("/"); const d = await dirAt(root, parts.slice(0, -1).join("/")); return await (await d.getFileHandle(parts[parts.length - 1])).getFile(); }
  catch { return null; }
}
async function writeFile(root, path, data) {
  const parts = normPath(path).split("/"); const d = await dirAt(root, parts.slice(0, -1).join("/"), true);
  const w = await (await d.getFileHandle(parts[parts.length - 1], { create: true })).createWritable(); await w.write(data); await w.close();
}

// ------------------------------------------------------------------ session.yaml (the subset this page needs)
export function parseYaml(text) {
  const cfg = { top: {}, trials: {}, iterations: {} };
  let section = null, item = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "").replace(/\t/g, "  ");
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const ind = line.search(/\S/), m = line.trim().match(/^([^:]+):\s*(.*)$/);
    if (!m) continue;
    const key = m[1].trim(), val = m[2].replace(/^['"]|['"]$/g, "");
    if (ind === 0) { section = key === "trials" || key === "iterations" ? key : null; item = null; if (!section && val !== "") cfg.top[key] = val; }
    else if (ind === 2 && section) { item = key; cfg[section][key] = cfg[section][key] || {}; }
    else if (ind === 4 && section && item && val !== "") cfg[section][item][key] = val;
  }
  return cfg;
}
/** session.yaml `emg_map:` (channel: [muscles], as bioscout writes it) -> {channel: [muscles]}. */
export function yamlEmgMap(text) {
  const out = {}; let on = false, ch = null;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "");
    if (/^\S/.test(line)) { on = /^emg_map:\s*$/.test(line); ch = null; continue; }
    if (!on || !line.trim()) continue;
    let m = line.match(/^  ([^\s:][^:]*):\s*(.*)$/);
    if (m) { ch = m[1].trim().replace(/^['"]|['"]$/g, ""); out[ch] = []; const v = m[2].trim();
      if (/^\[.*\]$/.test(v)) out[ch] = v.slice(1, -1).split(",").map((x) => x.trim().replace(/^['"]|['"]$/g, "")).filter(Boolean);
      else if (v) out[ch] = [v.replace(/^['"]|['"]$/g, "")]; continue; }
    m = line.match(/^\s+-\s*(.+)$/); if (m && ch) out[ch].push(m[1].trim().replace(/^['"]|['"]$/g, ""));
  }
  for (const k of Object.keys(out)) if (!out[k].length) delete out[k];
  return out;
}
/** trials: <trial>: <key>: <value> (block made from "{}" when needed; value null removes the key). */
export function setTrialKey(text, trial, key, value) {
  const L = text.split(/\r?\n/), ti = L.findIndex((l) => /^trials:/.test(l));
  if (ti < 0) return text;
  if (/^trials:\s*\{\s*\}\s*$/.test(L[ti])) L[ti] = "trials:";
  let i = ti + 1; while (i < L.length && !(new RegExp(`^  ${trial.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:`).test(L[i])) && !/^\S/.test(L[i])) i++;
  if (i >= L.length || /^\S/.test(L[i])) { L.splice(i, 0, `  ${trial}:`); }
  L[i] = `  ${trial}:`;                                   // "{}" -> block
  let j = i + 1, at = -1; while (j < L.length && (/^    /.test(L[j]) || !L[j].trim())) { if (new RegExp(`^    ${key}:`).test(L[j])) at = j; j++; }
  if (value == null) { if (at >= 0) L.splice(at, 1); }
  else if (at >= 0) L[at] = `    ${key}: ${value}`; else L.splice(i + 1, 0, `    ${key}: ${value}`);
  if (value == null && !(L[i + 1] || "").startsWith("    ")) L[i] = `  ${trial}: {}`;
  return L.join("\n");
}
export async function setTrialFlag(trial, key, on) {
  S.yaml = setTrialKey(S.yaml, trial, key, on ? "true" : null); await writeFile(S.root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml);
}
export const trialFlag = (trial, key) => String(((S.cfg && S.cfg.trials[trial]) || {})[key] || "") === "true";
/** As bioscout.session.config.scaffold_session_yaml: trials from the c3d names, no guessed
 *  trial type, body_mass only when known, project_dir relative (<project>/simulations/<subject>/<session>). */
export function scaffoldYaml({ subject, session, bodyMass, staticTrial, trials, modelsDir = "", setupDir = "", c3dDir = "1_c3dfiles" }) {
  const lines = [`subject: ${subject || "subject"}`, `session: '${session}'`, `project_dir: ../../..`];
  // where the .c3d files are, relative to this session folder; {subject} / {session} are filled in
  if (c3dDir) lines.push(`c3d_dir: ${c3dDir}`);
  if (modelsDir) lines.push(`models_dir: ${modelsDir}`);
  if (setupDir) lines.push(`setup_dir: ${setupDir}`);
  if (bodyMass) lines.push(`body_mass: ${bodyMass}`);
  if (staticTrial) lines.push(`static_trial: ${staticTrial}`);
  lines.push(`trials:`);
  for (const t of trials) lines.push(`  ${t}: {}`);
  lines.push(`iterations: {}`);
  return lines.join("\n") + "\n";
}
/** Set one top-level scalar in the yaml text (replace the line, or insert it after `session:`). */
export function setTopKey(text, key, value) {
  const L = text.split(/\r?\n/), re = new RegExp(`^${key}:`);
  const i = L.findIndex((l) => re.test(l));
  const line = `${key}: ${value}`;
  if (i >= 0) L[i] = line;
  else { let j = L.findIndex((l) => /^project_dir:/.test(l)); if (j < 0) j = L.findIndex((l) => /^session:/.test(l)); if (j < 0) j = L.findIndex((l) => /^subject:/.test(l)); L.splice(j >= 0 ? j + 1 : 0, 0, line); }
  return L.join("\n");
}
export function addIterationYaml(text, name, fields) {
  const block = [`  ${name}:`, `    # files: relative to this iteration's folder (3_iterations/${name})`,
    ...Object.entries(fields).map(([k, v]) => `    ${k}: ${v}`)].join("\n") + "\n";
  const L = text.split(/\r?\n/);
  const e = L.findIndex((l) => /^iterations:\s*\{\s*\}\s*$/.test(l));
  if (e >= 0) L[e] = "iterations:";
  const i = L.findIndex((l) => /^iterations:\s*$/.test(l));
  if (i < 0) return text.replace(/\s*$/, "\n") + "iterations:\n" + block;
  let j = i + 1; while (j < L.length && (!L[j].trim() || /^\s/.test(L[j]))) j++;   // end of the iterations section
  while (j > i + 1 && !L[j - 1].trim()) j--;                                          // but before trailing blank lines
  L.splice(j, 0, ...block.replace(/\n$/, "").split("\n"));
  return L.join("\n");
}

// ------------------------------------------------------------------ open / refresh
async function firstDir(root, names) { for (const d of names) { try { await dirAt(root, d); return d; } catch { /* next */ } } return null; }
export async function openProject(root) {
  S.single = false;
  S.root = root; S.name = root.name; S.msg = "";
  S.hasYaml = !!(await readFile(root, "project.yaml"));
  // a project is the layout, not the yaml: simulations/ next to models/ or setupFiles/ (older projects
  // such as ones set up with settings.py have no project.yaml and are still bioscout projects)
  S.hasProject = S.hasYaml || (!!(await firstDir(root, ["simulations", "Simulations"])) && !!(await firstDir(root, ["models", "setupFiles", "setup_files"])));
  S.simDir = await firstDir(root, ["simulations", "Simulations"]) || "simulations";
  S.subjects = await listDirs(root, S.simDir);
  S.all = [];
  for (const sub of S.subjects) for (const ses of await listDirs(root, `${S.simDir}/${sub}`)) S.all.push(`${sub}/${ses}`);
  if (!S.subjects.includes(S.subject)) S.subject = S.subjects[0] || "";
  await openSubject();
  S.batchSel = new Set(S.subject && S.session ? [`${S.subject}/${S.session}`] : []);
}
export async function openSubject() {
  S.sessions = S.subject ? await listDirs(S.root, `${S.simDir}/${S.subject}`) : [];
  if (!S.sessions.includes(S.session)) S.session = S.sessions[0] || "";
  await openSession();
}
export async function openSession() {
  S.ses = S.single ? "" : `${S.simDir}/${S.subject}/${S.session}`;
  S.yaml = ""; S.cfg = { top: {}, trials: {}, iterations: {} }; S.trials = []; S.iterations = []; S.c3ds = [];
  if (!S.subject || !S.session) return;
  const root = S.root;
  const f = await readFile(root, sp("session.yaml"));
  S.yaml = f ? await f.text() : "";
  const exported = await listDirs(root, sp("2_experimental"));
  S.iterations = await listDirs(root, sp("3_iterations"));
  S.cfg = parseYaml(S.yaml);
  S.iterations = [...new Set([...S.iterations, ...Object.keys(S.cfg.iterations || {})])].sort();   // an iteration in the yaml counts even before its folder exists
  // the c3d folder: session.yaml `c3d_dir` when set, else 1_c3dfiles / c3dfiles in the session
  S.c3dWarn = "";
  if (S.cfg.top.c3d_dir) {
    S.c3dDir = S.cfg.top.c3d_dir;
    S.c3dAbs = resolveC3dDir(S.ses, S.c3dDir, S.subject, S.session);
    if (!S.c3dAbs) S.c3dWarn = T("ss_c3dOutside", { dir: S.c3dDir });
  } else {
    const d = await firstDir(root, C3D_DIRS.map(sp));
    S.c3dDir = d ? (S.ses ? d.slice(S.ses.length + 1) : d) : C3D_DIRS[0];
    S.c3dAbs = sp(S.c3dDir);
  }
  S.c3ds = S.c3dAbs ? await listFiles(root, S.c3dAbs, /\.c3d$/i) : [];
  if (!S.yaml) {
    const names = mergeTrials([], S.c3ds, exported);
    S.yaml = scaffoldYaml({ subject: S.subject, session: S.session, staticTrial: guessStatic(names), trials: names, c3dDir: S.c3dDir,
      modelsDir: await firstDir(root, ["models"]) || "", setupDir: await firstDir(root, ["setupFiles", "setup_files"]) || "" });
    await writeFile(root, sp("session.yaml"), S.yaml);
    S.msg = T("ss_scaffolded");
    S.cfg = parseYaml(S.yaml);
  }
  S.trials = mergeTrials(Object.keys(S.cfg.trials || {}), S.c3ds, exported);
  S.exported = exported;
  // no static_trial in the yaml: take the one whose name says static (statisch, ...) and write it down
  if (!S.cfg.top.static_trial) {
    const g = guessStatic(S.trials);
    if (g) { S.yaml = setTopKey(S.yaml, "static_trial", g); await writeFile(root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml); S.msg = T("ss_staticGuess", { trial: g }); }
  }
  if (!S.iterations.includes(S.iteration)) S.iteration = S.iterations[0] || "";
  if (!S.trials.includes(S.trial)) S.trial = "";
}
async function refresh() { if (S.root) await openSession(); }

const SETUP_TEMPLATES = ["setup_scale.xml", "markers_pyCGM.xml", "IK_task_set.xml", "setup_IK.xml", "setup_ID.xml", "setup_MA.xml",
  "setup_SO.xml", "actuators_so.xml", "setup_JRA.xml", "externalloads.xml"];
/** `bioscout init` in the browser: the standard folders, the bundled setup templates (never
 *  overwriting) and a starter project.yaml -- the marker the Python bioscout looks for. */
export async function initProject(log) {
  if (!S.root) return;
  const setupDir = await firstDir(S.root, ["setupFiles", "setup_files"]) || "setup_files";
  for (const d of [S.simDir || "simulations", "models", "models/generic", "models/personalised", setupDir, "logs", "results"]) { await dirAt(S.root, d, true); }
  log(`folders: ${S.simDir}/ models/ ${setupDir}/ logs/ results/`);
  let n = 0;
  for (const f of SETUP_TEMPLATES) { const pth = `${setupDir}/${f}`; if (!(await readFile(S.root, pth))) { await ensureFile(pth, new URL("../data/opensim/setup_files/" + f, import.meta.url)); n++; } }
  log(`${setupDir}/: ${n} template(s) added (existing files kept)`);
  if (!(await readFile(S.root, "project.yaml"))) {
    await writeFile(S.root, "project.yaml", "# project.yaml — lab facts that differ from bioscout's bundled\n# defaults. No code, no run selection. Add `batch:` / `ceinms:`\n# entries only for what actually differs — everything else is\n# inherited. Written by BioScout Web (Batch mode > Initiate project).\n" +
      `schema: 1\nname: ${S.root.name}\n`);
    log("project.yaml written");
  }
  await openProject(S.root);
}
/** Step-by-step: one folder holding .c3d files becomes a bioscout SESSION folder by itself --
 *  the captures copied into 1_c3dfiles/, session.yaml scaffolded, 2_experimental/ and 3_iterations/<it>/
 *  written next to them. The folder's name is the session (and, until changed, the subject). */
export async function openSingleSession(root, log = () => {}) {
  S.single = true; S.root = root; S.name = root.name; S.simDir = ""; S.subject = "subject";
  S.session = root.name; S.subjects = [S.subject]; S.sessions = [S.session]; S.hasProject = false; S.msg = "";
  // loose .c3d files in the folder go to 1_c3dfiles/ (copied, never moved or deleted)
  const c3dDirName = await firstDir(root, C3D_DIRS) || C3D_DIRS[0];
  for await (const [n, h] of root.entries()) {
    if (h.kind !== "file" || !/\.c3d$/i.test(n)) continue;
    if (await readFile(root, `${c3dDirName}/${n}`)) continue;
    await writeFile(root, `${c3dDirName}/${n}`, await h.getFile()); log(`${n} → ${c3dDirName}/`);
  }
  await openSession();
  // a lone session folder is its own project root (the scaffold assumes simulations/<subject>/<session>)
  if (/^project_dir:\s*\.\.\/\.\.\/\.\.\s*$/m.test(S.yaml)) { S.yaml = setTopKey(S.yaml, "project_dir", "."); await writeFile(root, "session.yaml", S.yaml); S.cfg = parseYaml(S.yaml); }
}
/** simulations/<subject>/<session>/1_c3dfiles + its session.yaml (scaffolded by openSession). */
export async function newSubjectSession(subject, session, log) {
  subject = subject.trim().replace(/[^\w.-]+/g, "_"); session = (session || "session1").trim().replace(/[^\w.-]+/g, "_");
  if (!subject) return;
  await dirAt(S.root, `${S.simDir}/${subject}/${session}/1_c3dfiles`, true);
  S.subjects = await listDirs(S.root, S.simDir); S.subject = subject; S.session = session;
  S.sessions = await listDirs(S.root, `${S.simDir}/${subject}`);
  await openSession();
  log(`${S.simDir}/${subject}/${session}/ created — put the .c3d files in 1_c3dfiles (or use Add C3D files…)`);
}

/** Create 3_iterations/<name>, its yaml block, and copy the marker set in. */
/** The iteration keys of bioscout.session.config.IterationKeys this page lets you set, with defaults
 *  in the project layout (models_dir / setup_dir) when the session has one, else iteration-relative. */
export function iterationDefaults(name, genericName) {
  const g = genericName || "GPK_v4_016.osim", md = S.cfg && S.cfg.top.models_dir, sd = S.cfg && S.cfg.top.setup_dir;
  const fam = /^GPK/i.test(g) ? "GPK" : /catelli/i.test(g) ? "Catelli" : g.replace(/\.osim$/i, "");
  return {
    model_generic: md ? `./generic/${fam}/${g}` : g,
    model_scaled: md ? `./personalised/<subject>/<session>/${name || "<iteration>"}_scaled.osim` : g.replace(/\.osim$/i, "") + "_scaled.osim",
    markerset: sd ? "./markers_pyCGM.xml" : "markers.xml",
    scale_tool: sd ? "./setup_scale.xml" : "",
    so_actuators: sd ? "./actuators_so.xml" : "",
    linear_scaling: "true", marker_placer: "true", preserve_mass_distribution: "true", muscle_opt: "false", mvic_scaling: "1.0",
    label: "", color: "black", group: "generic",
  };
}
/** Write a bundled app file (model / setup template) to a project path when it is not there yet. */
async function ensureFile(path, url, blob) {
  if (await readFile(S.root, path)) return;
  let data = blob || null;
  if (!data) { try { const r = await fetch(url); if (r.ok) data = await r.blob(); } catch { /* none */ } }
  if (data) await writeFile(S.root, path, data);
}
export async function createIteration(name, fields, { genericFile, markersetFile }) {
  if (!S.root || !name) return;
  await dirAt(S.root, sp("3_iterations/" + name), true);
  fields = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== "" && v != null));
  fields.model_scaled = (fields.model_scaled || "").replace(/<iteration>/g, name);
  // the generic model, marker set and setup files go where the yaml says, so the Python bioscout finds them too
  const gp = itPath(name, "model_generic", fields.model_generic);
  if (gp) await ensureFile(gp, new URL("../data/opensim/models/" + gp.split("/").pop(), import.meta.url), genericFile && genericFile.name === gp.split("/").pop() ? genericFile : null);
  const mp = itPath(name, "markerset", fields.markerset);
  if (mp) await ensureFile(mp, new URL("../data/opensim/setup_files/" + mp.split("/").pop(), import.meta.url), markersetFile);
  for (const k of ["scale_tool", "so_actuators"]) { const pth = itPath(name, k, fields[k]); if (pth) await ensureFile(pth, new URL("../data/opensim/setup_files/" + pth.split("/").pop(), import.meta.url)); }
  S.yaml = addIterationYaml(S.yaml, name, fields);
  await writeFile(S.root, sp("session.yaml"), S.yaml);
  S.iteration = name;
  await refresh();
}

/** Picked C3D files are copied into 1_c3dfiles/ first (the session's raw captures), then exported. */
export async function addC3d(files, log) {
  if (!S.c3dAbs) throw new Error(S.c3dWarn);
  for (const f of files) { await writeFile(S.root, `${S.c3dAbs}/${f.name}`, f); log(`${f.name} → ${S.c3dDir}/`); }
  await refresh();
}
/** 1_c3dfiles/*.c3d -> 2_experimental/<stem>/ (marker_experimental.trc, grf.mot, emg.mot), as bioscout's export. */
export async function exportC3d(log, { onlyMissing = true, only = null } = {}) {
  let n = 0;
  for (const name of S.c3ds) {
    const stem = name.replace(/\.c3d$/i, "");
    if (only && !only.has(stem)) continue;                  // only the ticked trials (+ static)
    if (onlyMissing && await readFile(S.root, sp(`2_experimental/${stem}/marker_experimental.trc`))) { log(`${stem}: already exported`); continue; }
    const f = await readFile(S.root, `${S.c3dAbs}/${name}`); if (!f) continue;
    log(`${stem}: reading ${(f.size / 1e6).toFixed(1)} MB`);
    const info = {}, out = c3dToOpenSim(await f.arrayBuffer(), f.name, { lab: labAxes(), info });
    for (const [fn, text] of Object.entries(out)) await writeFile(S.root, sp(`2_experimental/${stem}/${fn}`), text);
    log(`${stem}: lab ${info.forward} forward, ${info.up} up → OpenSim X forward, Y up`);
    log(`${stem}: ${Object.keys(out).join(", ")} → 2_experimental/${stem}`); n++;
    try { const figs = await experimentalFigures(stem); if (figs.length) log(`${stem}: ${figs.join(", ")}`); } catch (e) { log(`${stem}: figures — ${e.message}`); }
    if (S.useEvents) await eventWindow(stem, f, log);
    // a trial exported for the first time gets its yaml entry
    if (!(S.cfg.trials || {})[stem]) { S.yaml = addTrialYaml(S.yaml, stem); await writeFile(S.root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml); }
  }
  if (!S.c3ds.length) log(S.c3dWarn || T("ss_noC3d", { dir: S.c3dDir }));
  await refresh();
  return n;
}
/** time_range of one trial = its first to last C3D event (or removed, when events are off / absent). */
export async function eventWindow(stem, file, log = () => {}) {
  if (!file) { const c = S.c3ds.find((n) => n.replace(/\.c3d$/i, "") === stem); file = c && S.c3dAbs ? await readFile(S.root, `${S.c3dAbs}/${c}`) : null; }
  if (!file) return;
  if (!(S.cfg.trials || {})[stem]) S.yaml = addTrialYaml(S.yaml, stem);
  let ev = []; if (S.useEvents) { try { ev = c3dEvents(await file.arrayBuffer(), file.name); } catch { ev = []; } }
  ev = ev.filter((e) => e.t >= 0);
  const span = ev.length >= 2 ? ev[ev.length - 1].t - ev[0].t : 0;
  if (S.useEvents && span >= 0.05) {                       // events all at one instant (e.g. placeholders at 0 s) are no window
    const t0 = ev[0].t, t1 = ev[ev.length - 1].t;
    S.yaml = setTrialKey(S.yaml, stem, "time_range", `[${t0}, ${t1}]`);
    log(`${stem}: ${ev.length} events → ${t0}–${t1} s (${ev.map((e) => `${e.context} ${e.label}`.trim()).join(", ")})`);
  } else {
    S.yaml = setTrialKey(S.yaml, stem, "time_range", null);
    if (S.useEvents) log(`${stem}: ${!ev.length ? "no events" : ev.length === 1 ? "one event only" : `${ev.length} events all at ${ev[0].t} s`} — whole trial`);
  }
  await writeFile(S.root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml);
}
export function addTrialYaml(text, name) {
  const L = text.split(/\r?\n/);
  const e = L.findIndex((l) => /^trials:\s*\{\s*\}\s*$/.test(l)); if (e >= 0) L[e] = "trials:";
  const i = L.findIndex((l) => /^trials:\s*$/.test(l));
  if (i < 0) return text.replace(/\s*$/, "\n") + `trials:\n  ${name}: {}\n`;
  let j = i + 1; while (j < L.length && (!L[j].trim() || /^\s/.test(L[j]))) j++;
  while (j > i + 1 && !L[j - 1].trim()) j--;
  L.splice(j, 0, `  ${name}: {}`);
  return L.join("\n");
}
/** Files of one trial ([{name, data}] relative to the session) into the open session + its yaml entry. */
export async function writeTrial(trial, files) {
  for (const f of files) await writeFile(S.root, sp(f.name), f.data);
  if (!(S.cfg.trials || {})[trial]) { S.yaml = addTrialYaml(S.yaml, trial); await writeFile(S.root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml); }
  await refresh();
}
/** Mean vertical GRF of the static trial -> body mass (kg). */
export async function weightFromStatic() {
  const st = S.cfg.top.static_trial; if (!st) throw new Error(T("ss_noStatic"));
  let f = await readFile(S.root, sp(`2_experimental/${st}/grf.mot`));
  if (!f) {   // not exported yet: export just the static trial from the c3d folder
    const c = S.c3ds.find((n) => n.replace(/\.c3d$/i, "") === st), raw = c && S.c3dAbs && await readFile(S.root, `${S.c3dAbs}/${c}`);
    if (raw) { const out = c3dToOpenSim(await raw.arrayBuffer(), raw.name, { lab: labAxes() }); for (const [fn, text] of Object.entries(out)) await writeFile(S.root, sp(`2_experimental/${st}/${fn}`), text); }
    f = await readFile(S.root, sp(`2_experimental/${st}/grf.mot`));
    if (!f) throw new Error(T("ss_noGrf", { trial: st }));
  }
  const L = (await f.text()).split(/\r?\n/), h = L.findIndex((l) => l.trim().toLowerCase() === "endheader");
  const cols = L[h + 1].trim().split(/[\t ]+/), rows = L.slice(h + 2).filter((l) => l.trim()).map((l) => l.trim().split(/[\t ]+/).map(Number));
  const vy = cols.map((c, i) => (/force.*vy$/i.test(c) ? i : -1)).filter((i) => i >= 0);
  if (!vy.length) throw new Error("no ground_force_*_vy columns");
  const tot = rows.map((r) => vy.reduce((a, i) => a + (r[i] || 0), 0));
  const on = tot.filter((v) => v > 100);
  const mean = (on.length ? on : tot).reduce((a, b) => a + b, 0) / Math.max(1, (on.length ? on : tot).length);
  return { trial: st, plates: vy.length, frames: rows.length, meanN: mean, kg: mean / 9.80665 };
}
export async function setBodyMass(kg) {
  S.yaml = setTopKey(S.yaml, "body_mass", (+kg).toFixed(2)); await writeFile(S.root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml);
}
/** How the lab's axes map to OpenSim's (session.yaml lab_axes; c3dexport.LAB_AXES or "auto"; default zup = Vicon). */
export const labAxes = () => String((S.cfg && S.cfg.top && S.cfg.top.lab_axes) || "zup").replace(/^['"]|['"]$/g, "");
export async function setLabAxes(v) {
  S.yaml = setTopKey(S.yaml, "lab_axes", v); await writeFile(S.root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml);
}
export async function setSubject(name) {
  S.yaml = setTopKey(S.yaml, "subject", name); await writeFile(S.root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml);
}
export async function setStaticTrial(name) {
  S.yaml = setTopKey(S.yaml, "static_trial", name); await writeFile(S.root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml);
}

/** Put the chosen iteration + trial into the step sections. hooks: send(key, file), setDir(tool, handle), setGeneric(file), setScaled(file) */
/* EMG channel -> model muscle stems (same rules as pyosim/ceinms.py EMG_MAP) */
const EMG_RULES = [[/tib.?ant|\bta\b/, ["tibant", "tib_ant"]], [/gas\w*.?med|gastro.?med|\bgm\b|med.?gas/, ["gasmed", "med_gas"]],
  [/gas\w*.?lat|gastro.?lat|\bgl\b|lat.?gas/, ["gaslat", "lat_gas"]], [/sol/, ["soleus"]], [/vas\w*.?lat|\bvl\b/, ["vaslat", "vasint", "vas_lat", "vas_int"]],
  [/vas\w*.?med|\bvm\b/, ["vasmed", "vas_med"]], [/rec\w*.?fem|\brf\b/, ["recfem", "rect_fem"]], [/bic\w*.?fem|biceps|\bbf\b|lat.?ham/, ["bflh", "bfsh", "bifemlh", "bifemsh"]],
  [/semit|semim|\bst\b|med.?ham/, ["semiten", "semimem"]], [/glu\w*.?max|glmax/, ["glmax", "glut_max"]], [/glu\w*.?med|glmed/, ["glmed", "glut_med"]],
  [/add\w*.?long/, ["addlong", "add_long"]], [/tfl|tens/, ["tfl"]], [/per\w*.?lon/, ["perlong", "per_long"]]];
export function autoEmgMap(channels, muscles) {
  const out = {};
  for (const c of channels) {
    const lab = c.split(".").pop().toLowerCase();
    const m = lab.match(/(?:^|[_\s-])([lr])(?:[_\s-]|$)/) || lab.match(/^([lr])/); if (!m) continue;
    const rule = EMG_RULES.find(([re]) => re.test(lab)); if (!rule) continue;
    const mus = muscles.filter((mu) => (mu.match(/_([rl])\d*$/) || [])[1] === m[1] && rule[1].some((s) => mu.replace(/_[rl]\d*$/, "").startsWith(s)));
    if (mus.length) out[c] = mus;
  }
  return out;
}
const emgMapPath = () => (S.iteration ? sp(`3_iterations/${S.iteration}/emg_map.json`) : null);
/** EMG channels (first calibration trial, else first trial with emg.mot), model muscles, saved and automatic maps. */
export async function emgMapInfo() {
  const cand = [...S.trials.filter((x) => trialFlag(x, "calibration")), ...S.trials];
  let channels = [], trial = "";
  for (const x of cand) {
    const f = await readFile(S.root, sp(`2_experimental/${x}/emg.mot`)); if (!f) continue;
    const L = (await f.text()).split(/\r?\n/), h = L.findIndex((l) => /^endheader/i.test(l.trim()));
    channels = L[h + 1].split(/\t/).map((s) => s.trim()).filter((c) => c && !/^time$/i.test(c)); trial = x; break;
  }
  const c = (S.cfg.iterations || {})[S.iteration] || {};
  const mp = itPath(S.iteration, "model_scaled", c.model_scaled), gp = itPath(S.iteration, "model_generic", c.model_generic);
  const mf = (mp && await readFile(S.root, mp)) || (gp && await readFile(S.root, gp));
  const muscles = mf ? [...new Set([...(await mf.text()).matchAll(/<(\w*Muscle\w*)\s+name="([^"]+)"/g)].map((m) => m[2]))] : [];
  const auto = autoEmgMap(channels, muscles);
  const p = emgMapPath(), f = p && await readFile(S.root, p);
  const ym = yamlEmgMap(S.yaml);
  let map = Object.keys(ym).length ? ym : auto; if (f) { try { map = JSON.parse(await f.text()); } catch { /* auto */ } }
  return { channels, muscles, auto, map, trial };
}
export async function saveEmgMap(map) { const p = emgMapPath(); if (p) await writeFile(S.root, p, new Blob([JSON.stringify(map, null, 1)])); }

/** Trials (static excluded) with their session.yaml time_range as [t0, t1] or null. */
export function timeRanges() {
  return S.trials.filter((x) => x !== S.cfg.top.static_trial).map((x) => {
    const m = String(((S.cfg.trials || {})[x] || {}).time_range || "").match(/[-\d.eE]+/g);
    return { trial: x, range: m && m.length === 2 ? [+m[0], +m[1]] : null };
  });
}
/** {trial: [t0, t1] | null} -> session.yaml (null removes time_range: whole trial). */
export async function saveTimeRanges(map) {
  for (const [x, r] of Object.entries(map)) S.yaml = setTrialKey(S.yaml, x, "time_range", r ? `[${r[0]}, ${r[1]}]` : null);
  await writeFile(S.root, sp("session.yaml"), S.yaml); S.cfg = parseYaml(S.yaml);
}
/** The exported marker / force files of a trial (2_experimental/<trial>/). */
export async function trialData(trial) {
  const b = sp(`2_experimental/${trial}/`);
  const trc = await readFile(S.root, b + "marker_experimental.trc"), grf = await readFile(S.root, b + "grf.mot"), emg = await readFile(S.root, b + "emg.mot");
  return { trc: trc ? await trc.text() : null, grf: grf ? await grf.text() : null, emg: emg ? await emg.text() : null };
}
/** The iteration's SO reserve actuators (session.yaml so_actuators, else 3_iterations/<it>/actuators_so.xml). */
export function actuatorsPath() {
  const it = S.iteration; if (!S.root || !it) return null;
  const c = (S.cfg.iterations || {})[it] || {};
  return itPath(it, "so_actuators", c.so_actuators || "actuators_so.xml");
}
export async function readActuators() {
  const p = actuatorsPath(); if (!p) return null;
  await ensureFile(p, new URL("../data/opensim/setup_files/actuators_so.xml", import.meta.url));
  const f = await readFile(S.root, p); return f ? f.text() : "";
}
export async function saveActuators(text) { const p = actuatorsPath(); if (p) await writeFile(S.root, p, new Blob([text.replace(/\s*$/, "\n")])); }

/** Batch: every ticked subject/session of the project, with this session's iteration settings and ticked steps. */
export async function runSelected(ctx, hooks) {
  const list = S.all.filter((k) => S.batchSel.has(k));
  if (!list.length) return;
  const it = S.iteration, tpl = { ...((S.cfg.iterations || {})[it] || {}) };
  S.batchRun = true; S.batchCancel = false; S.batchLog = [];
  try {
    for (const [i, key] of list.entries()) {
      if (S.batchCancel) { S.batchLog.push("■ " + T("sim_cancelled")); break; }
      const [sub, ses] = key.split("/");
      S.subject = sub; S.session = ses; S.pick = null;
      S.sessions = await listDirs(S.root, `${S.simDir}/${sub}`);
      await openSession();
      if (it && !S.iterations.includes(it)) await createIteration(it, { ...tpl }, { genericFile: hooks.genericFile(), markersetFile: hooks.markersetFile() });
      S.iteration = it;
      S.batchLog.push(`${i + 1}/${list.length} · ${key} …`); hooks.repaint();
      await runAll(ctx, hooks);
      S.batchLog[S.batchLog.length - 1] = `${i + 1}/${list.length} · ${key}: ${S.runLog.slice(-1)[0] || ""}`;
      if (S.cancel) S.batchCancel = true;
    }
  } finally { S.batchRun = false; hooks.repaint(); }
}

/* What the open session already holds for its iteration and first trial (build 319): Simulate's tabs are
 * enabled only when their inputs exist. Files are looked up, not read. */
export async function refreshHave(generic = false) {
  const h = { generic: !!generic, static: false, trials: 0, scaled: false, ik: false, id: false, so: false };
  if (S.root && S.session) {
    const it = S.iteration, cfg = (S.cfg.iterations || {})[it] || {}, top = S.cfg.top || {};
    const ex = S.exported || [];
    h.static = !!top.static_trial && ex.includes(top.static_trial);
    h.trials = ex.filter((t) => t !== top.static_trial).length;
    h.generic = h.generic || !!cfg.model_generic;
    const has = async (p) => !!(p && await readFile(S.root, p));
    if (it) {
      h.scaled = await has(itPath(it, "model_scaled", cfg.model_scaled)) || await has(sp(`3_iterations/${it}/scaled.osim`));
      const tr = S.trial || pickedTrials()[0];
      if (tr) {
        const eb = trialDir(it, tr, "external_biomechanics");
        h.ik = await has(`${eb}/joint_angles.mot`) || await has(`${eb}/ik.mot`);
        h.id = await has(`${eb}/inverse_dynamics.sto`);
        h.so = await has(`${trialDir(it, tr, "static_optimisation")}/SO_StaticOptimization_force.sto`);
      }
    }
  }
  S.have = h; return h;
}
export async function applySelection(hooks) {
  if (!S.root || !S.session) return;
  const it = S.iteration, cfg = (S.cfg.iterations || {})[it] || {};
  if (it) {
    // Scale writes the scaled model where the yaml says (models/personalised/<subject>/<session>/<it>_scaled.osim)
    const scaled = itPath(it, "model_scaled", cfg.model_scaled);
    const outDir = scaled ? scaled.split("/").slice(0, -1).join("/") : sp("3_iterations/" + it);
    hooks.setDir("scale", await dirAt(S.root, outDir, true));
    const gp = itPath(it, "model_generic", cfg.model_generic);
    const gname = gp ? gp.split("/").pop() : null;
    hooks.setRenames("scale", scaled && gname ? { [gname.replace(/\.osim$/i, "") + "_scaled.osim"]: scaled.split("/").pop(),
      [gname.replace(/\.osim$/i, "") + "_scaled_scale_factors.xml"]: scaled.split("/").pop().replace(/\.osim$/i, "") + "_scale_factors.xml" } : {});
    // the copies in the iteration folder are the ones fitted to this trial's markers (markers on bodies the model
    // lacks left out; scale measurements made from the markers there are): they go before the project's templates
    const itd = sp(`3_iterations/${it}/`);
    const mp = itPath(it, "markerset", cfg.markerset);
    { const f = (mp && await readFile(S.root, itd + mp.split("/").pop())) || (mp && await readFile(S.root, mp)); if (f) await hooks.send("scale:markerset", f); }
    const stp = itPath(it, "scale_tool", cfg.scale_tool);
    { const f = await readFile(S.root, itd + "setup_scale.xml") || (stp && await readFile(S.root, stp)); if (f) await hooks.send("scale:scale_setup", f); }
    { const p = emgMapPath(); let f = p && await readFile(S.root, p);
      // no emg_map.json: the session.yaml emg_map (as the Python bioscout reads it)
      if (!f) { const ym = yamlEmgMap(S.yaml); if (Object.keys(ym).length) f = new File([JSON.stringify(ym)], "emg_map.json", { type: "application/json" }); }
      if (f) { await hooks.send("ceinms_cal:emg_map", f); await hooks.send("ceinms:emg_map", f); } }
    const ap = actuatorsPath(); if (ap) { const f = await readFile(S.root, ap); if (f) await hooks.send("so:actuators", f); }
    if (gp) { const f = await readFile(S.root, gp); if (f) hooks.setGeneric(f); }
    if (scaled) { const f = await readFile(S.root, scaled); hooks.setScaled(f || null); }
  }
  const st = S.cfg.top.static_trial;
  if (st) { const f = await readFile(S.root, sp(`2_experimental/${st}/marker_experimental.trc`)); if (f) await hooks.send("scale:static_trc", f); }
  if (it && S.single) hooks.setDir("ceinms_cal", await dirAt(S.root, sp(`3_iterations/${it}/ceinms_calibration`), true));
  if (S.cfg.top.body_mass) hooks.setOption("scale", "mass", String(+S.cfg.top.body_mass));
  if (S.trial) {
    const base = sp(`2_experimental/${S.trial}/`);
    const trc = await readFile(S.root, base + "marker_experimental.trc"), grf = await readFile(S.root, base + "grf.mot"), xml = await readFile(S.root, base + "GRF.xml");
    if (trc) await hooks.send("ik:motion_trc", trc);
    if (grf) await hooks.send("id:grf_mot", grf);
    if (xml) await hooks.send("id:grf_xml", xml);
    if (it) { const out = await dirAt(S.root, sp(`3_iterations/${it}/${S.trial}/external_biomechanics`), true); hooks.setDir("ik", out); hooks.setDir("id", out); }
    if (it && S.single) hooks.setRenames("ik", { "ik.mot": "joint_angles.mot" });   // bioscout's name for the IK result
    if (it && S.single) for (const [tool, sub] of [["ma", "muscle_analysis"], ["so", "static_optimisation"], ["ceinms", "ceinms"]]) hooks.setDir(tool, await dirAt(S.root, sp(`3_iterations/${it}/${S.trial}/${sub}`), true));
    const tr = ((S.cfg.trials || {})[S.trial] || {}).time_range;
    // inverse kinematics runs IK_MARGIN s wider than the trial's time_range; inverse dynamics filters and differentiates
    // all of it and writes only the window (the ends of a short window are where both go wrong), and static
    // optimisation / CEINMS / joint reactions follow the inverse-dynamics times
    const m = tr ? String(tr).match(/[-\d.eE]+/g) : null;
    if (m && m.length === 2) {
      await hooks.setOptions("ik", { t0: String(+Math.max(0, +m[0] - IK_MARGIN).toFixed(4)), t1: String(+(+m[1] + IK_MARGIN).toFixed(4)) });
      await hooks.setOptions("id", { t0: m[0], t1: m[1] });
    } else await hooks.setOptions("id", { t0: "", t1: "" });
  }
}

// ------------------------------------------------------------------ running the iteration
/* Per trial, the bioscout layout (as Charite_Data/.../3_iterations/<it>/<trial>/):
 *   external_biomechanics/  IK + ID (+ body_positions.sto, the task figures)
 *   muscle_analysis/        _MuscleAnalysis_*.sto
 *   static_optimisation/    SO forces / activations + muscle_groups / muscle_moments_*.png
 *   joint_contact_forces/   jra_so.sto, jra_ceinms.sto + jrf_*.png
 *   ceinms/                 CEINMS execution (Python version) + ceinms_*.png
 * and per iteration: 3_iterations/<it>/ceinms_calibration/ (calibrated model, calibration.json). */
const STEP_ORDER = ["scale", "ik", "id", "ma", "rra", "so", "ceinms_cal", "ceinms"];
const IK_MARGIN = 0.2;       // s of inverse kinematics either side of time_range
const SUB = { ik: "external_biomechanics", id: "external_biomechanics", ma: "muscle_analysis", so: "static_optimisation", ceinms: "ceinms" };
function folderOf(tool, name) {
  if (/^(jra_|jrf_|jcf_)/.test(name)) return "joint_contact_forces";
  if (name === "body_positions.sto" || /^(ik_|_ik_|inverse_dynamics|kinematics_moments|residuals)/.test(name)) return "external_biomechanics";
  if (/^ceinms_|^CEINMS/.test(name)) return "ceinms";
  if (/^muscle_(groups|moments)/.test(name) || /^SO_/.test(name)) return "static_optimisation";
  if (/^_MuscleAnalysis/.test(name)) return "muscle_analysis";
  return SUB[tool] || "external_biomechanics";
}
export const pickedTrials = () => S.trials.filter((t) => t !== S.cfg.top.static_trial && (!S.pick || S.pick.has(t)));
const trialDir = (it, t, sub) => sp(`3_iterations/${it}/${t}${sub ? "/" + sub : ""}`);
async function fileIn(path) { return readFile(S.root, path); }
async function textIn(path) { const f = await readFile(S.root, path); return f ? f.text() : null; }
/** The inputs a later step needs, from the folders, when the step that makes them is skipped. */
const STALE = ["id:ik_mot", "so:ik_mot", "ma:ik_mot", "ceinms_cal:ik_mot", "ceinms:ik_mot", "so:id_sto", "ceinms_cal:id_sto", "ceinms:id_sto",
  "ma:so_force", "so:bodies", "ceinms_cal:emg_mot", "ceinms:emg_mot", "id:grf_xml", "so:grf_mot", "so:grf_xml"];

/** The ticked steps for every ticked trial of the iteration, written into the bioscout layout. */
export async function runAll(ctx, hooks) {
  const { client, job } = ctx, id = job.id, it = S.iteration;
  const have = new Set((ctx.health && ctx.health.tools) || STEP_ORDER);
  S.busy = true; S.cancel = false; S.runLog = []; S.progress = { done: 0, total: 1, label: "" };
  const log = (s) => { S.runLog.push(s); hooks.repaint(); };
  const tick = (label) => { S.progress.done++; S.progress.label = label; hooks.repaint(); };
  const wait = async (tool) => { for (;;) { await new Promise((r) => setTimeout(r, 1000)); const st = (await client.status(id)).tools[tool]; if (st.state === "done" || st.state === "error") return st; } };
  const run = async (tool, label) => {
    if (S.cancel) throw new Error(T("sim_cancelled"));     // stops between steps; a step already running finishes first
    log(`${label}: ${tool} …`); S.progress.label = `${label}: ${tool}`; hooks.repaint();
    await client.toolRun(id, tool);
    const st = await wait(tool);
    if (st.state === "error") { log(`${label}: ${tool} failed — ${st.error}`); return false; }
    log(`${label}: ${tool} done in ${st.seconds} s`); return true;
  };
  const store = async (tool, trial) => {                 // every output into its bioscout folder
    for (const o of await hooks.outputs(tool)) {
      const name = o.path === "ik.mot" ? "joint_angles.mot" : o.path;   // bioscout's name for the IK result (later steps read either)
      const path = tool === "ceinms_cal" ? sp(`3_iterations/${it}/ceinms_calibration/${name}`) : `${trialDir(it, trial, folderOf(tool, o.path))}/${name}`;
      await writeFile(S.root, path, new Blob([o.data]));
      if (o.path === "GRF.xml") await writeFile(S.root, sp(`2_experimental/${trial}/GRF.xml`), new Blob([o.data]));   // as bioscout: next to grf.mot
    }
  };
  try {
    if (!it) throw new Error(T("ss_noIteration"));
    // 0. c3d export (only the trials not exported yet)
    if (!S.exportSkip && S.c3ds.length) await exportC3d(log, S.single ? { only: new Set([S.cfg.top.static_trial, ...pickedTrials(), ...S.trials.filter((t) => trialFlag(t, "calibration") || trialFlag(t, "emg_normalisation"))].filter(Boolean)) } : {});
    // EMG normalisation trials (session.yaml emg_normalisation: true): CEINMS scales each channel to its peak over them
    { for (const x of S.trials) await hooks.clear("ceinms", `emg_norm_${x}`); let n = 0;
      for (const x of S.trials.filter((t) => trialFlag(t, "emg_normalisation"))) {
        const f = await fileIn(sp(`2_experimental/${x}/emg.mot`)); if (!f) continue;
        await hooks.send(`ceinms:emg_norm_${x}`, new File([f], `${x}_emg.mot`)); n++;
      }
      if (n) log(`EMG normalisation: peak over ${n} trial(s) (${S.trials.filter((t) => trialFlag(t, "emg_normalisation")).join(", ")})`); }
    const cal = S.trials.filter((t) => trialFlag(t, "calibration") && t !== S.cfg.top.static_trial);
    const trials = [...new Set([...(S.skip.has("ceinms_cal") ? [] : cal), ...pickedTrials()])];
    if (!trials.length) throw new Error(T("ss_noTrials"));
    if (!S.skip.has("ceinms_cal") && cal.length) log(`CEINMS calibration: ${cal[0]}`);
    { const steps = STEP_ORDER.slice(1).filter((x) => !S.skip.has(x) && have.has(x) && x !== "ceinms_cal").length;
      S.progress = { done: 0, total: Math.max(1, (S.skip.has("scale") ? 0 : 1) + trials.length * steps + (S.skip.has("ceinms_cal") ? 0 : 1)), label: "" }; }
    // 1. scale, once for the iteration
    await applySelection(hooks); await new Promise((r) => setTimeout(r, 300));
    // Scale unticked is only right when a scaled model is there: on the generic model the legs keep the generic
    // lengths (marker errors of 50 mm, wrong moment arms and moments) and everything after is off
    let needScale = !S.skip.has("scale");
    if (!needScale) {
      const cfgIt = (S.cfg.iterations || {})[it] || {}, sp0 = itPath(it, "model_scaled", cfgIt.model_scaled);
      if (!(sp0 && await fileIn(sp0)) && !(hooks.hasScaled && hooks.hasScaled())) { needScale = true; log(`${it}: ${T("ss_scaleForced")}`); }
    }
    if (needScale) {   // Scale needs the static trial's markers: say so here instead of a bare "scale failed" from the engine
      const st = S.cfg.top.static_trial;
      if (!st) throw new Error(T("ss_noStaticScale"));
      if (!await fileIn(sp(`2_experimental/${st}/marker_experimental.trc`))) throw new Error(T("ss_noStaticTrc", { trial: st }));
    }
    if (needScale) { if (await run("scale", it)) { await hooks.save("scale"); tick(`${it}: scale`); } else throw new Error("scale failed"); }
    else log(`${it}: scale ${T("sq_skipped")} — ${T("ss_usingScaled")}`);
    let calibrated = false;
    for (const trial of trials) {
      S.trial = trial;
      for (const k of STALE) { const [tl, slot] = k.split(":"); await hooks.clear(tl, slot); }
      await applySelection(hooks); await new Promise((r) => setTimeout(r, 300));
      const eb = trialDir(it, trial, "external_biomechanics"), exp = sp(`2_experimental/${trial}`);
      await liveUpdate(it, trial, { open: S.liveAuto !== false }).catch(() => {});
      // inputs every later step can use
      const emg = await fileIn(`${exp}/emg.mot`); if (emg) { await hooks.send("ceinms_cal:emg_mot", emg); await hooks.send("ceinms:emg_mot", emg); }
      const bp = await fileIn(`${eb}/body_positions.sto`); if (bp) await hooks.send("so:bodies", bp);
      let ok = true;
      for (const tool of STEP_ORDER.slice(1)) {
        if (S.skip.has(tool)) {
          // a skipped step's results already in the trial folder stand in for it
          if (tool === "ik") { const f = await fileIn(`${eb}/ik.mot`) || await fileIn(`${eb}/joint_angles.mot`); if (f) { for (const k of ["id", "so", "ma", "ceinms_cal", "ceinms"]) await hooks.send(`${k}:ik_mot`, f); } else { log(`${trial}: no ik.mot in ${eb} — trial skipped`); ok = false; break; } }
          if (tool === "id") { const f = await fileIn(`${eb}/inverse_dynamics.sto`); if (f) for (const k of ["so", "ceinms_cal", "ceinms"]) await hooks.send(`${k}:id_sto`, f); }
          if (tool === "so") { const f = await fileIn(`${trialDir(it, trial, "static_optimisation")}/SO_StaticOptimization_force.sto`); if (f) await hooks.send("ma:so_force", f); }
          if (tool === "ceinms_cal" && !calibrated) {
            const cd = sp(`3_iterations/${it}/ceinms_calibration`), cj = await fileIn(`${cd}/calibration.json`);
            if (cj) { await hooks.send("ceinms:calibration", cj); try { for await (const [n, h] of (await dirAt(S.root, cd)).entries()) if (/_calibrated\.osim$/i.test(n)) await hooks.send("ceinms:model", await h.getFile()); } catch { /* none */ } }
          }
          continue;
        }
        if (!have.has(tool)) { log(`${trial}: ${tool} ${T("sq_needsEngine")}`); continue; }
        if (tool === "ceinms_cal" && calibrated) continue;   // one calibration per iteration (the first trial)
        const done = await run(tool, trial); tick(`${trial}: ${tool}`);
        if (!done) { if (tool === "ik") { ok = false; break; } continue; }
        await store(tool, trial);
        if (tool === "ceinms_cal") calibrated = true;
        liveUpdate(it, trial).catch(() => {});                // the live panel follows the run
      }
      if (ok) { try { if (await trialSummary(it, trial)) log(`${trial}: summary.html`); } catch (e) { log(`${trial}: summary — ${e.message}`); } log(`${trial}: ✓ → ${trialDir(it, trial)}`); }
    }
    log(T("ss_allDone"));
  } catch (e) { log((S.cancel ? "■ " : "✗ ") + e.message); }
  finally { S.busy = false; if (S.progress && !S.cancel) S.progress.done = S.progress.total; hooks.repaint(); }
}

/** 2_experimental/<trial>/: grf_events.png and emg_processing.png (as the Python bioscout export), and
 *  GRF.xml from the trial's ID when it has run. Returns the names written. */
export async function experimentalFigures(trial, { onlyMissing = false } = {}) {
  const base = sp(`2_experimental/${trial}/`), done = [], tr = ((S.cfg && S.cfg.trials[trial]) || {}).time_range || null;
  const put = async (name, make) => {
    if (onlyMissing && await readFile(S.root, base + name)) return;
    const blob = await make(); if (blob) { await writeFile(S.root, base + name, blob); done.push(name); }
  };
  const grf = await readFile(S.root, base + "grf.mot"), emg = await readFile(S.root, base + "emg.mot");
  if (grf) await put("grf_events.png", async () => grfEventsFigure(await grf.text(), tr));
  if (emg && trial !== (S.cfg && S.cfg.top.static_trial)) await put("emg_processing.png", async () => emgProcessingFigure(await emg.text(), yamlEmgMap(S.yaml), tr));
  if (!(await readFile(S.root, base + "GRF.xml"))) {
    for (const it of S.iterations || []) { const x = await readFile(S.root, sp(`3_iterations/${it}/${trial}/external_biomechanics/GRF.xml`)); if (x) { await writeFile(S.root, base + "GRF.xml", x); done.push("GRF.xml"); break; } }
  }
  return done;
}
/** 3_iterations/<it>/<trial>/summary.html: every output of the trial on one interactive page (summaryhtml.js). */
/** The summary page's data for a trial: {D, title, side} (D null when the trial has no IK yet). */
export async function trialSummaryData(it, trial) {
  const files = {};
  for (const sub of ["external_biomechanics", "muscle_analysis", "static_optimisation", "joint_contact_forces", "ceinms", "moco"]) {
    let d; try { d = await dirAt(S.root, trialDir(it, trial, sub)); } catch { continue; }
    for await (const [n, h] of d.entries()) if (h.kind === "file" && /\.(sto|mot)$/i.test(n) && !files[n] && (!/^_MuscleAnalysis/.test(n) || /MomentArm_(hip_flexion|knee_angle|ankle_angle)_|NormalizedFiberLength/.test(n))) files[n] = await (await h.getFile()).text();
  }
  const g = await textIn(sp(`2_experimental/${trial}/grf.mot`)); if (g) files["grf.mot"] = g;
  const e = await textIn(sp(`2_experimental/${trial}/emg.mot`)); if (e) files["emg.mot"] = e;
  const { summaryData } = await summaryModule();
  const top = (S.cfg && S.cfg.top) || {}, D = summaryData(files, { mass: +top.body_mass || 0, emgMap: yamlEmgMap(S.yaml) });
  const sides = Object.values(yamlEmgMap(S.yaml)).flat().map((m) => (m.match(/_([rl])$/) || [])[1]).filter(Boolean);
  const side = sides.filter((x) => x === "l").length > sides.length / 2 ? "l" : "r";
  return { D, side, title: `${top.subject || S.subject} · ${S.sessionName || top.session || S.session} · ${trial} · ${it}` };
}
/** Live results while Run all works: a floating panel (outside the page that is redrawn on every poll)
 *  showing summary.html of the trial being run, updated after every step. */
export const live = { box: null, frame: null, key: "" };
export async function liveUpdate(it, trial, { open = false } = {}) {
  if (!live.box && !open) return;
  let r; try { r = await trialSummaryData(it, trial); } catch { return; }
  const D = r.D || { t: [0], mass: 0, sides: { r: { joints: { hip: { m: {} }, knee: { m: {} }, ankle: { m: {} } } }, l: { joints: { hip: { m: {} }, knee: { m: {} }, ankle: { m: {} } } } }, methods: {} };
  if (!live.box) {
    const b = document.createElement("div");
    b.style.cssText = "position:fixed;right:12px;bottom:12px;width:min(60vw,1100px);height:min(80vh,900px);z-index:50;background:var(--card,#1c1d21);border:1px solid var(--line,#444);border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.45);display:flex;flex-direction:column;resize:both;overflow:hidden";
    b.innerHTML = `<div style="display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:1px solid var(--line,#444)"><b style="flex:1">${esc(T("sim_live_title"))}</b>
      <button type="button" class="ghost" data-lmax style="width:auto;margin:0;padding:2px 10px">⤢</button><button type="button" class="ghost" data-lx style="width:auto;margin:0;padding:2px 10px">✕</button></div><iframe style="flex:1;border:0;width:100%;background:#fff"></iframe>`;
    document.body.appendChild(b);
    b.querySelector("[data-lx]").onclick = () => { b.remove(); live.box = live.frame = null; live.key = ""; };
    b.querySelector("[data-lmax]").onclick = () => { const big = b.style.width === "96vw"; b.style.width = big ? "min(60vw,1100px)" : "96vw"; b.style.height = big ? "min(80vh,900px)" : "92vh"; };
    live.box = b; live.frame = b.querySelector("iframe");
  }
  const key = `${it}/${trial}`;
  const { summaryHtml, plotlyInline } = await summaryModule();
  if (live.key !== key) { live.key = key; live.frame.srcdoc = summaryHtml(D, { title: r.title, side: r.side, plotly: await plotlyInline() }); }   // a new trial: a new page
  else live.frame.contentWindow && live.frame.contentWindow.postMessage({ type: "bioscout-summary", D, title: r.title }, "*");
}
export async function trialSummary(it, trial) {
  const { D, title, side } = await trialSummaryData(it, trial);
  if (!D) return false;
  const { summaryHtml, plotlyInline } = await summaryModule();
  const html = summaryHtml(D, { title, side, plotly: await plotlyInline() });
  await writeFile(S.root, `${trialDir(it, trial)}/summary.html`, new Blob([html], { type: "text/html" }));
  return true;
}
/** Before a zip: the 2_experimental figures and the summaries that are not there yet. */
export async function completeFigures(log = () => {}) {
  for (const trial of await listDirs(S.root, sp("2_experimental"))) {
    try { const d = await experimentalFigures(trial, { onlyMissing: true }); if (d.length) log(`${trial}: ${d.join(", ")}`); } catch (e) { log(`${trial}: ${e.message}`); }
  }
  for (const it of S.iterations || []) for (const trial of await listDirs(S.root, sp(`3_iterations/${it}`))) {
    if (trial === "ceinms_calibration" || await readFile(S.root, `${trialDir(it, trial)}/summary.html`)) continue;
    try { if (await trialSummary(it, trial)) log(`${trial}: summary.html`); } catch (e) { log(`${trial}: summary — ${e.message}`); }
  }
}

/** One step run again from its own "Run …" button after Run all: logged in the Run all box, its outputs written
 *  into the trial's bioscout folders (as Run all does), the live panel and summary.html updated. */
export async function runStep(ctx, hooks, tool) {
  const { client, job } = ctx, id = job.id, it = S.iteration, trial = S.trial;
  if (!it || !trial) return false;
  S.busy = true; S.cancel = false;
  const log = (x) => { S.runLog.push(x); hooks.repaint(); };
  try {
    await applySelection(hooks);
    log(`${trial}: ${tool} … (run again)`);
    await client.toolRun(id, tool);
    let st; for (;;) { await new Promise((r) => setTimeout(r, 1000)); st = (await client.status(id)).tools[tool]; if (st.state === "done" || st.state === "error") break; }
    if (st.state === "error") { log(`${trial}: ${tool} failed — ${st.error}`); return false; }
    log(`${trial}: ${tool} done in ${st.seconds} s`);
    for (const o of await hooks.outputs(tool)) {
      const name = o.path === "ik.mot" ? "joint_angles.mot" : o.path;
      const path = tool === "ceinms_cal" ? sp(`3_iterations/${it}/ceinms_calibration/${name}`) : `${trialDir(it, trial, folderOf(tool, o.path))}/${name}`;
      await writeFile(S.root, path, new Blob([o.data]));
      if (o.path === "GRF.xml") await writeFile(S.root, sp(`2_experimental/${trial}/GRF.xml`), new Blob([o.data]));
    }
    if (tool === "scale") await hooks.save("scale");
    liveUpdate(it, trial).catch(() => {});
    try { if (await trialSummary(it, trial)) log(`${trial}: summary.html`); } catch (e) { log(`${trial}: summary — ${e.message}`); }
    log(`${trial}: ✓ ${tool} → ${trialDir(it, trial)}`);
    return true;
  } catch (e) { log("✗ " + e.message); return false; }
  finally { S.busy = false; hooks.repaint(); }
}

/** Every figure of the ticked trials again from their folders; nothing re-run. */
export async function redoFiguresAll(ctx, hooks) {
  const it = S.iteration; S.busy = true; S.runLog = [];
  const log = (s) => { S.runLog.push(s); hooks.repaint(); };
  try {
    if (!it) throw new Error(T("ss_noIteration"));
    if (!ctx.client.figuresOnly) throw new Error("figures need the in-browser engine");
    const cfg = (S.cfg.iterations || {})[it] || {}, scaled = itPath(it, "model_scaled", cfg.model_scaled);
    const model = scaled ? await fileIn(scaled) : null;
    for (const trial of pickedTrials()) {
      const f = {};
      for (const sub of ["external_biomechanics", "muscle_analysis", "static_optimisation", "joint_contact_forces", "ceinms"]) {
        let d; try { d = await dirAt(S.root, trialDir(it, trial, sub)); } catch { continue; }
        for await (const [n, h] of d.entries()) if (h.kind === "file" && /\.(sto|mot)$/i.test(n) && !/^_MuscleAnalysis/.test(n)) f[n] = await (await h.getFile()).text();
      }
      if (!f["ik.mot"] && f["joint_angles.mot"]) f["ik.mot"] = f["joint_angles.mot"];
      for (const n of ["grf.mot", "GRF.xml"]) { const x = await textIn(sp(`2_experimental/${trial}/${n}`)); if (x) f[n] = x; }
      if (!f["ik.mot"]) { log(`${trial}: no ik.mot — skipped`); continue; }
      log(`${trial}:`);
      const figs = await ctx.client.figuresOnly(f, model, log);
      for (const [n, v] of Object.entries(figs)) await writeFile(S.root, `${trialDir(it, trial, folderOf(/^ceinms_|^jrf_ceinms/.test(n) ? "ceinms" : "so", n))}/${n}`, v instanceof Blob ? v : new Blob([v]));
      try { await experimentalFigures(trial); if (await trialSummary(it, trial)) log(`${trial}: summary.html`); } catch (e) { log(`${trial}: summary — ${e.message}`); }
    }
    log(T("ss_allDone"));
  } catch (e) { log("✗ " + e.message); }
  finally { S.busy = false; hooks.repaint(); }
}

// ------------------------------------------------------------------ the panel
export function sessionHTML(ctx) {
  T = ctx.t;
  const t = ctx.t, top = S.cfg ? S.cfg.top : {}, one = ctx.scope === "session";   // Bioscout session: one session, no batch list
  const opt = (list, cur, none) => `<option value="">${esc(none)}</option>` + list.map((x) => `<option value="${esc(x)}"${x === cur ? " selected" : ""}>${esc(x)}</option>`).join("");
  const itForm = S.newIt ? `<div class="card" style="margin-top:8px;padding:10px">
      <b>${t("ss_newIteration")}</b> <span class="sub">${t("ss_itNote")}</span>
      <div class="simOpts" style="margin-top:6px">
        <label class="simOpt">name <input type="text" data-it="name" value="${esc(S.newIt.name || "")}" placeholder="gpk"></label>
        ${Object.entries(S.newIt.fields).map(([k, v]) => `<label class="simOpt">${esc(k)} <input type="text" data-it="${esc(k)}" value="${esc(v)}"></label>${k === "mvic_scaling" ? `<p class="note" style="margin:0 0 4px;flex-basis:100%">${t("ss_mvicNote")}</p>` : ""}`).join("")}
      </div>
      <div style="display:flex;gap:8px;margin-top:8px"><button type="button" data-ss-itsave>${t("ss_create")}</button><button type="button" class="ghost" data-ss-itcancel>${t("pr_remove").replace(/^Remove$/, "Cancel")}</button></div>
    </div>` : "";
  const weight = S.weight ? `<div class="card" style="margin-top:8px;padding:10px">
      <b>${t("ss_weightTitle")}</b>
      <p class="note" style="margin:4px 0 8px">${t("ss_weightNote", { trial: S.weight.trial, plates: S.weight.plates, n: S.weight.meanN.toFixed(1), kg: S.weight.kg.toFixed(2) })}</p>
      <div class="simOpts"><label class="simOpt">${t("sim_opt_mass")} <input type="text" data-ss-kg value="${S.weight.kg.toFixed(2)}"></label>
        <button type="button" data-ss-kgsave>${t("ss_weightApply")}</button><button type="button" class="ghost" data-ss-kgcancel>Cancel</button></div>
    </div>` : "";
  const editor = S.edit ? `<div class="card" style="margin-top:8px;padding:10px">
      <b>${esc(S.edit.path.split("/").pop())}</b> <span class="sub">${esc(S.edit.path)}</span>
      ${S.edit.note ? `<p class="note" style="margin:4px 0 6px">${t(S.edit.note)}</p>` : ""}
      <textarea data-ss-yamltext spellcheck="false" style="width:100%;min-height:320px;font-family:ui-monospace,Consolas,monospace;font-size:13px;box-sizing:border-box">${esc(S.edit.text)}</textarea>
      <div style="display:flex;gap:8px;margin-top:8px"><button type="button" data-ss-yamlsave>${t("ss_saveYaml")}</button><button type="button" class="ghost" data-ss-yamlcancel>Cancel</button></div>
    </div>` : "";
  return `<div class="card" id="simSession" style="margin-bottom:12px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b>${t(one ? "ss_titleSession" : "ss_title")}</b>
      <button type="button" class="ghost" data-ss-pick style="margin:0;width:auto;padding:6px 12px">${S.root ? esc(S.name) : t(one ? "ss_pickSession" : "ss_pick")}</button></div>
    <p class="note" style="margin:4px 0 8px">${t(one ? "ss_introSession" : "ss_intro")}</p>
    ${S.root && S.hasProject && !S.hasYaml ? `<p class="note" style="margin:4px 0">${t("ss_noYamlLayout")}</p>` : ""}
    ${S.root && !S.hasProject && !S.single ? `<div class="card" style="padding:10px;margin:6px 0"><b>${t("ss_noProject")}</b>
      <p class="note" style="margin:4px 0 8px">${t("ss_noProjectNote", { name: esc(S.name) })}</p>
      <button type="button" data-ss-init${S.busy ? " disabled" : ""}>${t("ss_init")}</button></div>` : ""}
    ${S.root && !S.single ? `<div class="simOpts" style="margin-top:4px">${S.newSub
      ? `<label class="simOpt">${t("ss_subjectSel")} <input type="text" data-ss-nsub placeholder="P001" style="width:110px"></label>
         <label class="simOpt">${t("ss_session")} <input type="text" data-ss-nses value="session1" style="width:110px"></label>
         <button type="button" data-ss-nsave>${t("ss_create")}</button><button type="button" class="ghost" data-ss-ncancel>Cancel</button>`
      : `<button type="button" class="ghost" data-ss-newsub>${t("ss_newSubject")}</button>${S.hasProject ? `<button type="button" class="ghost" data-ss-editproj>${t("ss_editProject")}</button>` : ""}${S.subjects.length ? "" : ` <span class="sub">${t("ss_noSubjects", { dir: esc(S.simDir) })}</span>`}`}</div>` : ""}
    ${S.root && !S.session ? editor : ""}
    ${S.root && !S.single ? `
    <div class="simOpts">
      <label class="simOpt">${t("ss_subjectSel")} <select data-ss-subjsel>${opt(S.subjects, S.subject, t("ss_none"))}</select></label>
      <label class="simOpt">${t("ss_session")} <select data-ss-sessel>${opt(S.sessions, S.session, t("ss_none"))}</select></label>
      <span class="sub">${esc(S.ses)}${top.models_dir ? ` · models_dir ${esc(top.models_dir)}` : ""}${top.setup_dir ? ` · setup_dir ${esc(top.setup_dir)}` : ""}</span>
    </div>` : ""}
    ${S.root && S.session ? `
    <div class="simOpts">
      <button type="button" class="ghost" data-ss-reload>${t("ss_reloadYaml")}</button>
      <button type="button" class="ghost" data-ss-edit>${t("ss_editYaml")}</button>
    </div>
    ${editor}
    <div class="simOpts" style="margin-top:6px;align-items:center">
      <span class="sub">c3d_dir ${esc(S.c3dDir)}: ${S.c3ds.length} .c3d · 2_experimental: ${(S.exported || []).length}</span>
      ${S.c3dWarn ? `<span class="sub" style="color:var(--bad,#e66)">${esc(S.c3dWarn)}</span>` : ""}
      <button type="button" class="ghost" data-ss-addc3d style="width:auto;margin:0;padding:4px 10px;font-size:12px">${t("ss_addC3d")}</button><input type="file" ${/Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "") ? "" : 'accept=".c3d"'} multiple data-ss-c3dfile hidden>
      <button type="button" class="ghost" data-ss-export${S.busy ? " disabled" : ""}>${t("ss_exportC3d", { dir: S.c3dDir })}</button>
    </div>
    <div class="simOpts">
      <label class="simOpt">${t("ss_static")} <select data-ss-static>${opt(S.trials, top.static_trial || "", t("ss_none"))}</select></label>
      <label class="simOpt">${t("sim_opt_mass")} <input type="text" data-ss-mass value="${esc(top.body_mass || "")}" style="width:90px"></label>
      <button type="button" class="ghost" data-ss-weight>${t("ss_weightBtn")}</button>
    </div>
    ${weight}
    <div class="simOpts" style="margin-top:6px">
      <label class="simOpt">${t("ss_iteration")} <select data-ss-iteration>${opt(S.iterations, S.iteration, t("ss_none"))}</select></label>
      <button type="button" class="ghost" data-ss-itnew>${t("ss_newIteration")}…</button>
    </div>
    ${itForm}
    <div style="margin-top:8px"><span class="sub">${t("ss_runTrials")}</span>
      <div style="display:flex;gap:4px 14px;flex-wrap:wrap;margin-top:4px">${S.trials.filter((x) => x !== top.static_trial).map((x) => `<label class="simOpt" style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" data-ss-tick="${esc(x)}"${!S.pick || S.pick.has(x) ? " checked" : ""}> ${esc(x)}</label>`).join("") || `<span class="sub">—</span>`}</div>
      <label class="simOpt" style="display:inline-flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" data-ss-exportskip${S.exportSkip ? " checked" : ""}> ${t("ss_exportSkip")}</label>
    </div>
    ${!top.static_trial ? `<p class="note" style="margin:6px 0 0;color:var(--warn,#e0a040)">⚠ ${t("ss_noStaticScale")}</p>` : ""}
    ${one ? "" : `<div style="margin-top:10px"><span class="sub">${t("ss_batchSessions")}</span>
      <a href="#" data-ss-ball="1">${t("sim_all")}</a> · <a href="#" data-ss-ball="0">${t("sim_none")}</a>
      <div style="display:flex;gap:4px 14px;flex-wrap:wrap;margin-top:4px">${(S.all || []).map((k) => `<label class="simOpt" style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" data-ss-bsel="${esc(k)}"${S.batchSel && S.batchSel.has(k) ? " checked" : ""}> ${esc(k)}</label>`).join("")}</div>
      <p class="note" style="margin:4px 0 0">${t("ss_batchNote")}</p>
    </div>`}
    <p class="note" style="margin:8px 0 0">${t("ss_stepsLine", { steps: STEP_ORDER.filter((x) => !S.skip.has(x)).map((x) => t(`sim_tool_${x}`)).join(" → ") || "—", n: pickedTrials().length })}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center">
      ${one ? "" : `<button type="button" data-ss-runsel${S.busy || S.batchRun || !S.iteration || !(S.batchSel && S.batchSel.size) ? " disabled" : ""}>${t("ss_runSelected", { n: S.batchSel ? S.batchSel.size : 0 })}</button>`}
      ${S.busy || S.batchRun ? `<button type="button" class="ghost" data-ss-cancel>${t("sim_cancel")}</button>` : ""}
      <button type="button" class="${one ? "" : "ghost"}" data-ss-runall${S.busy || !S.iteration ? " disabled" : ""}>${t("ss_runAll")}</button>
      <button type="button" class="ghost" data-ss-figs${S.busy || !S.iteration ? " disabled" : ""}>${t("sq_figs")}</button>
      ${S.msg ? `<span class="sub">${esc(S.msg)}</span>` : ""}
    </div>
    <div style="margin-top:14px;padding-top:8px;border-top:1px solid var(--line,#333)"><b>${t("ss_stepHead")}</b>
      <p class="note" style="margin:2px 0 0">${t("ss_stepHeadNote")}</p></div>
    <div class="simOpts" style="margin-top:6px">
      <label class="simOpt">${t("ss_trialStep")} <select data-ss-trial>${opt(S.trials, S.trial, t("ss_none"))}</select></label>
      <span class="sub">${t("ss_trialStepNote")}</span>
    </div>
    ${S.batchLog && S.batchLog.length ? `<div class="osimLog" style="margin-top:8px">${S.batchLog.map(esc).join("\n")}</div>` : ""}
    ${S.runLog.length ? `<div class="osimLog" style="margin-top:8px">${S.runLog.map(esc).join("\n")}</div>` : ""}` : ""}
  </div>`;
}

export function sessionWire(box, ctx, hooks) {
  const q = (s) => box.querySelector(s);
  const busy = async (fn) => { S.busy = true; S.runLog = []; hooks.repaint(); try { await fn((s) => { S.runLog.push(s); hooks.repaint(); }); } catch (e) { S.runLog.push("✗ " + e.message); } finally { S.busy = false; hooks.repaint(); } };
  const pick = q("[data-ss-pick]");
  if (pick) pick.onclick = async () => {
    if (!window.showDirectoryPicker) { alert(ctx.t("sim_outdir_unsupported")); return; }
    let h; try { h = await window.showDirectoryPicker({ mode: "readwrite" }); } catch { return; }
    // Bioscout session: a folder with session.yaml is the session itself; anything else is opened as a project
    let single = false; if (ctx.scope === "session") { try { await h.getFileHandle("session.yaml"); single = true; } catch { /* a project */ } }
    if (single) await openSingleSession(h); else await openProject(h);
    await applySelection(hooks); hooks.repaint();
  };
  const on = (sel, ev, fn) => { const el = q(sel); if (el) el[ev] = fn; };
  on("[data-ss-subjsel]", "onchange", async (e) => { S.subject = e.target.value; S.session = ""; await openSubject(); await applySelection(hooks); hooks.repaint(); });
  on("[data-ss-sessel]", "onchange", async (e) => { S.session = e.target.value; await openSession(); await applySelection(hooks); hooks.repaint(); });
  on("[data-ss-static]", "onchange", async (e) => { await setStaticTrial(e.target.value); await applySelection(hooks); hooks.repaint(); });
  on("[data-ss-mass]", "onchange", async (e) => { const v = parseFloat(e.target.value); if (v > 0) { await setBodyMass(v); hooks.setOption("scale", "mass", String(v)); } });
  on("[data-ss-weight]", "onclick", async () => { try { S.weight = await weightFromStatic(); } catch (e) { S.msg = "✗ " + e.message; } hooks.repaint(); });
  on("[data-ss-kgsave]", "onclick", async () => { const v = parseFloat(q("[data-ss-kg]").value); if (v > 0) { await setBodyMass(v); hooks.setOption("scale", "mass", String(v)); } S.weight = null; hooks.repaint(); });
  on("[data-ss-kgcancel]", "onclick", () => { S.weight = null; hooks.repaint(); });
  on("[data-ss-iteration]", "onchange", async (e) => { S.iteration = e.target.value; await applySelection(hooks); hooks.repaint(); });
  on("[data-ss-trial]", "onchange", async (e) => { S.trial = e.target.value; await applySelection(hooks); hooks.repaint(); });
  on("[data-ss-itnew]", "onclick", () => { S.newIt = { name: "", fields: iterationDefaults("", hooks.genericName()) }; hooks.repaint(); });
  on("[data-ss-itcancel]", "onclick", () => { S.newIt = null; hooks.repaint(); });
  on("[data-ss-itsave]", "onclick", async () => {
    const fields = {}; let name = "";
    box.querySelectorAll("[data-it]").forEach((el) => { if (el.dataset.it === "name") name = el.value; else fields[el.dataset.it] = el.value.trim(); });
    name = name.trim().replace(/[^\w-]+/g, "_"); if (!name) return;
    if (!fields.label) fields.label = name;
    await createIteration(name, fields, { genericFile: hooks.genericFile(), markersetFile: hooks.markersetFile() });
    S.newIt = null; await applySelection(hooks); hooks.repaint();
  });
  const c3 = q("[data-ss-c3dfile]");
  if (c3) { on("[data-ss-addc3d]", "onclick", () => c3.click()); c3.onchange = () => { const files = [...c3.files]; if (files.length) busy(async (log) => { await addC3d(files, log); await exportC3d(log); }); }; }
  on("[data-ss-export]", "onclick", () => busy((log) => exportC3d(log)));
  on("[data-ss-runall]", "onclick", () => runAll(ctx, hooks));
  on("[data-ss-init]", "onclick", () => busy(async (log) => { await initProject(log); await applySelection(hooks); }));
  on("[data-ss-newsub]", "onclick", () => { S.newSub = true; hooks.repaint(); });
  on("[data-ss-ncancel]", "onclick", () => { S.newSub = false; hooks.repaint(); });
  on("[data-ss-nsave]", "onclick", () => { const a = q("[data-ss-nsub]").value, b = q("[data-ss-nses]").value; S.newSub = false; busy(async (log) => { await newSubjectSession(a, b, log); await applySelection(hooks); }); });
  on("[data-ss-figs]", "onclick", () => redoFiguresAll(ctx, hooks));
  on("[data-ss-reload]", "onclick", async () => { await openSession(); S.msg = T("ss_reloaded"); await applySelection(hooks); hooks.repaint(); });
  on("[data-ss-edit]", "onclick", () => { S.edit = { path: sp("session.yaml"), text: S.yaml, note: "ss_editNote" }; hooks.repaint(); });
  on("[data-ss-editproj]", "onclick", async () => { const f = await readFile(S.root, "project.yaml"); S.edit = { path: "project.yaml", text: f ? await f.text() : "" }; hooks.repaint(); });
  on("[data-ss-yamlcancel]", "onclick", () => { S.edit = null; hooks.repaint(); });
  on("[data-ss-yamlsave]", "onclick", async () => {
    const text = q("[data-ss-yamltext]").value, path = S.edit.path;
    await writeFile(S.root, path, text.replace(/\s*$/, "\n"));
    S.edit = null;
    if (path === "project.yaml") await openProject(S.root); else await openSession();
    S.msg = T("ss_yamlSaved", { file: path.split("/").pop() }); await applySelection(hooks); hooks.repaint();
  });
  on("[data-ss-runsel]", "onclick", () => runSelected(ctx, hooks));
  on("[data-ss-cancel]", "onclick", () => { S.cancel = true; S.batchCancel = true; hooks.repaint(); });
  box.querySelectorAll("[data-ss-bsel]").forEach((cb) => { cb.onchange = () => { cb.checked ? S.batchSel.add(cb.dataset.ssBsel) : S.batchSel.delete(cb.dataset.ssBsel); hooks.repaint(); }; });
  box.querySelectorAll("[data-ss-ball]").forEach((a) => { a.onclick = (e) => { e.preventDefault(); S.batchSel = new Set(a.dataset.ssBall === "1" ? S.all : []); hooks.repaint(); }; });
  on("[data-ss-exportskip]", "onchange", (e) => { S.exportSkip = e.target.checked; });
  box.querySelectorAll("[data-ss-tick]").forEach((cb) => {
    cb.onchange = () => {
      if (!S.pick) S.pick = new Set(S.trials.filter((x) => x !== S.cfg.top.static_trial));
      cb.checked ? S.pick.add(cb.dataset.ssTick) : S.pick.delete(cb.dataset.ssTick);
    };
  });
}
