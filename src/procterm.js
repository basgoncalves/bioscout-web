/* procterm.js -- Process > Terminal (Bas, builds 301-304): a bioscout project, its tree, a `bioscout` command line
 * and, on the left, the view of what is picked in the tree.
 *
 * The folder is mounted read-only at /project/<folder name> in the console's Pyodide worker (console_worker.js,
 * WORKERFS: files are read only when a command opens them). Commands run in /work (in memory: pip installs and
 * results last for the tab). The engine is pyosim (py/pyosim).
 *
 * Picking a folder in the tree selects a project, a session (the folder with session.yaml) or a trial
 * (<session>/3_iterations/<iteration>/<trial>). The left panel then shows its saved bioscout page -- the trial's or
 * session's summary.html, the project's summary_project.html: the same figures as bioscout live -- and the session's
 * session.yaml in an editor (saved in place when the folder was opened with write access, else downloaded).
 * `simulate <tool>` without model= / ik= / ... runs on the picked session: the trial, iteration, models and inputs
 * are filled in from session.yaml and the session's folders, and the full command is printed first. */
import { makeZip } from "./zip.js";

const DOCS = "https://github.com/basgoncalves/bioscout#readme";
const KEY_HIST = "bioscout.term.history.v1";

/* ------------------------------------------------------------------ session.yaml (only what is needed here) */
import { yamlUpdateUI } from "./yamlmigrate.js";

export function parseSessionYaml(text) {
  const top = {}, its = {}, trials = {};
  let block = null, name = null, sub = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "");
    if (!line.trim() || /^\s*#/.test(raw)) continue;
    let m = line.match(/^([A-Za-z_][\w]*):\s*(.*)$/);
    if (m) { block = m[1]; name = null; sub = null; if (m[2] !== "") top[m[1]] = unq(m[2]); continue; }
    m = line.match(/^  ([^\s:][^:]*):\s*(.*)$/);
    if (m && (block === "iterations" || block === "trials")) { name = m[1].trim(); sub = null; (block === "iterations" ? its : trials)[name] = (block === "iterations" ? its : trials)[name] || {}; continue; }
    m = line.match(/^    ([\w]+):\s*(.*)$/);
    if (m && name) { const o = (block === "iterations" ? its : trials)[name]; sub = m[1]; if (m[2] !== "") o[m[1]] = unq(m[2]); else o[m[1]] = o[m[1]] || []; continue; }
    m = line.match(/^\s{4,}-\s*(.+)$/);
    if (m && name && sub) { const o = (block === "iterations" ? its : trials)[name]; if (Array.isArray(o[sub])) o[sub].push(unq(m[1])); }
  }
  return { top, its, trials };
}
const unq = (s) => String(s).trim().replace(/^['"]|['"]$/g, "");
const norm = (p) => { const out = []; for (const s of p.replace(/\\/g, "/").split("/")) { if (!s || s === ".") continue; if (s === "..") out.pop(); else out.push(s); } return out.join("/"); };

export function mountTerminal(root, stage, { t, esc, download, compact = false, genericModel = () => "" }) {
  const st = { files: null, name: "", handles: null, worker: null, seq: 0, pending: new Map(), cwd: "/work", hist: [], hpos: 0,
    open: new Set(), pick: "", sel: null, view: "view", yamlText: "", yamlDirty: false, made: new Set() };
  try { st.hist = JSON.parse(localStorage.getItem(KEY_HIST) || "[]"); } catch { /* private mode */ }
  st.hpos = st.hist.length;
  const writable = typeof window.showDirectoryPicker === "function";

  root.innerHTML = `
    <div class="card termCard${compact ? " hidden" : ""}"><div class="labHead"><b>${t("pt_project")}</b>
        <span class="anBtns" style="margin:0">${writable ? `<button type="button" class="ghost anSmall" id="ptDirRW">${t("pt_open")}</button>` : ""}
        <label class="ghost anSmall anFileBtn"><input type="file" id="ptDir" webkitdirectory multiple hidden>${writable ? t("pt_openRO") : t("pt_open")}</label></span></div>
      <p class="note" id="ptPath">${t("pt_none")}</p></div>
    <details class="card termCard${compact ? " hidden" : ""}" id="ptTreeBox" open><summary><b>${t("pt_tree")}</b> <span class="note" id="ptCount"></span></summary>
      <div class="ptTree" id="ptTree"><p class="note">${t("pt_treeEmpty")}</p></div></details>
    <div class="card termCard"><div class="labHead"><b>${t("pt_terminal")}</b>
        <span class="anBtns" style="margin:0"><a class="ghost anSmall ptDocs" href="${DOCS}" target="_blank" rel="noopener">${t("pt_docs")}</a>
        <button type="button" class="ghost anSmall" id="ptHelp">help</button><button type="button" class="ghost anSmall" id="ptZip">${t("pt_zip")}</button><button type="button" class="ghost anSmall" id="ptReset" title="${esc(t("pt_resetTip"))}">${t("pt_reset")}</button></span></div>
      <p class="note ptSel" id="ptSel">${t(compact ? "pt_selSim" : "pt_selNone")}</p>
      <pre class="ptOut" id="ptOut" aria-live="polite"></pre>
      <form class="ptLine" id="ptForm"><span class="ptPrompt" id="ptPrompt">/work $</span><input id="ptIn" autocomplete="off" spellcheck="false" placeholder="simulate so"><button type="submit" style="width:auto">${t("pt_run")}</button></form>
      <p class="note ptEnv">${t("pt_env")}</p><p class="note">${t("pt_note")}</p></div>`;
  const $ = (id) => root.querySelector("#" + id), out = $("ptOut");
  const print = (s, cls) => { const sp = document.createElement("span"); if (cls) sp.className = cls; sp.textContent = s + "\n"; out.appendChild(sp); out.scrollTop = out.scrollHeight; };
  print(t("pt_hello"), "dim");
  let warm = null;     // Python starts loading when the folder is picked, while the files are still being read
  const warmUp = () => { if (!warm) warm = call({ line: "py None" }).then(() => print(t("pt_pyReady"), "dim")).catch(() => {}); return warm; };

  /* ------------------------------------------------------------------------- the worker */
  function worker() {
    if (st.worker) return st.worker;
    st.worker = new Worker(new URL("./console_worker.js", import.meta.url));
    st.worker.onmessage = (e) => {
      const m = e.data, p = st.pending.get(m.id);
      if (m.log !== undefined) print(m.log);
      if (!p) return;
      if (m.error) { print(m.error, "err"); st.pending.delete(m.id); p.reject(Object.assign(new Error(m.error), { printed: true })); }
      else if (m.file || m.files) { st.pending.delete(m.id); p.resolve(m.file || m.files); }
      else if (m.done) { st.cwd = m.cwd || st.cwd; $("ptPrompt").textContent = st.cwd + " $"; st.pending.delete(m.id); p.resolve(m); }
    };
    return st.worker;
  }
  const call = (msg) => new Promise((resolve, reject) => {
    const id = ++st.seq; st.pending.set(id, { resolve, reject });
    worker().postMessage({ id, base: new URL("./", location.href).href, home: "/work", ...msg });
  });
  /** commands run in /work/<session> (writable: GRF.xml and other side files land there, not in the read-only project) */
  const workIn = (ses) => (st.worker ? call({ line: `py __import__("os").makedirs(${JSON.stringify("/work/" + ses)}, exist_ok=True) or __import__("os").chdir(${JSON.stringify("/work/" + ses)})` }).catch(() => {}) : null);
  const mount = () => call({ mount: st.files.map((f) => ({ name: f.relPath, data: f })) });

  /* ------------------------------------------------------------------------- files */
  const relOf = (f) => f.relPath;
  const byPath = new Map();
  const has = (p) => byPath.has(p);
  const fileAt = (p) => byPath.get(p);
  const SKIP = new Set([".git", "node_modules", "__pycache__", ".vscode", ".ipynb_checkpoints"]);
  /** every folder and file is read at once (not one after the other): ~15k files go from minutes to seconds */
  async function walkHandle(dir, pre, list, handles) {
    const jobs = [];
    for await (const [n, h] of dir.entries()) {
      const p = pre + n;
      if (h.kind === "directory") { if (!SKIP.has(n)) jobs.push(walkHandle(h, p + "/", list, handles)); }
      else jobs.push(h.getFile().then((f) => { f.relPath = p; list.push(f); handles.set(p, h); }, () => {}));
    }
    await Promise.all(jobs);
  }
  /** folder index: kind / result checks look up a Set instead of scanning every file */
  const dirs = new Set();
  const hasDir = (d) => dirs.has(d);

  /* ------------------------------------------------------------------------- the tree */
  function treeOf(files) {
    const rootN = { dirs: new Map(), files: [] };
    for (const f of files) {
      const parts = relOf(f).split("/"); let n = rootN;
      for (const d of parts.slice(0, -1)) { if (!n.dirs.has(d)) n.dirs.set(d, { dirs: new Map(), files: [] }); n = n.dirs.get(d); }
      n.files.push({ name: parts[parts.length - 1], path: parts.join("/"), size: f.size });
    }
    return rootN;
  }
  const kb = (b) => (b > 1e6 ? (b / 1e6).toFixed(1) + " MB" : b > 1e3 ? Math.round(b / 1e3) + " kB" : b + " B");
  function kindOf(p) {
    if (has(p + "/session.yaml")) return "session";
    const parts = p.split("/"), k = parts.lastIndexOf("3_iterations");
    if (k > 0 && parts.length === k + 3 && has(parts.slice(0, k).join("/") + "/session.yaml")) return "trial";
    if (has(p + "/project.yaml") || hasDir(p + "/simulations")) return "project";
    return "";
  }
  function treeHTML(n, path) {
    const dirs = [...n.dirs.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
    const files = n.files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), shown = files.slice(0, 400);
    return `<ul>${dirs.map(([d, c]) => { const p = path ? path + "/" + d : d, k = kindOf(p), on = st.sel && st.sel.path === p;
        return `<li><details data-ptdir="${esc(p)}"${st.open.has(p) ? " open" : ""}><summary class="${on ? "on" : ""}">${esc(d)}/${k ? ` <span class="ptKind">${t("pt_k_" + k)}</span>` : ""}</summary>${st.open.has(p) ? treeHTML(c, p) : ""}</details></li>`; }).join("")}
      ${shown.map((f) => `<li><button type="button" class="ptFile${f.path === st.pick ? " on" : ""}" data-ptfile="${esc(f.path)}" title="${esc(t("pt_fileTip"))}">${esc(f.name)}</button> <span class="note">${kb(f.size)}</span></li>`).join("")}
      ${files.length > shown.length ? `<li class="note">… ${files.length - shown.length} ${t("pt_more")}</li>` : ""}</ul>`;
  }
  let tree = null;
  const paintTree = () => { if (tree) $("ptTree").innerHTML = treeHTML(tree, ""); };

  /* ------------------------------------------------------------------------- the selection */
  async function select(p) {
    const k = kindOf(p); if (!k) return;
    let ses = null, it = "", trial = "";
    if (k === "session") ses = p;
    if (k === "trial") { const parts = p.split("/"), i = parts.lastIndexOf("3_iterations"); ses = parts.slice(0, i).join("/"); it = parts[i + 1]; trial = parts[i + 2]; }
    st.sel = { kind: k, path: p, ses, it, trial, cfg: null };
    if (ses) { try { st.sel.cfg = parseSessionYaml(await fileAt(ses + "/session.yaml").text()); } catch { /* shown as missing */ } }
    if (ses && !it) { const its = Object.keys((st.sel.cfg && st.sel.cfg.its) || {}); st.sel.it = its.find((x) => hasDir(`${ses}/3_iterations/${x}`)) || its[0] || ""; }
    paintTree(); paintSel(); await paintStage();
    if (ses) workIn(ses);
  }
  function paintSel() {
    const s = st.sel;
    if (!s || !s.ses) { $("ptSel").innerHTML = s ? `${t("pt_k_" + s.kind)}: <b>${esc(s.path)}</b>` : t(compact ? "pt_selSim" : "pt_selNone"); return; }
    const its = Object.keys((s.cfg && s.cfg.its) || {}), trs = Object.keys((s.cfg && s.cfg.trials) || {}).filter((x) => ((s.cfg.trials[x] || {}).type || "") !== "static");
    const opt = (list, cur, none) => `${none ? `<option value="">${esc(none)}</option>` : ""}${list.map((x) => `<option value="${esc(x)}"${x === cur ? " selected" : ""}>${esc(x)}</option>`).join("")}`;
    $("ptSel").innerHTML = `${t("pt_k_session")}: <b>${esc(s.ses)}</b> · ${t("pt_iteration")} <select id="ptIt">${opt(its, s.it)}</select> · ${t("pt_trial")} <select id="ptTr">${opt(trs, s.trial, t("pt_trialPick"))}</select>`;
  }

  /* ------------------------------------------------------------------------- the left panel */
  let frameUrl = null;
  function pageFor(s) {
    if (!s) return null;
    if (s.kind === "trial") return [`${s.path}/summary.html`];
    if (s.kind === "session") return [`${s.path}/summary.html`];
    if (s.kind === "project") return [...byPath.keys()].filter((x) => x.startsWith(s.path + "/") && /(^|\/)summary_project[^/]*\.html$/i.test(x)).sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
    return null;
  }
  async function paintStage() {
    if (!stage) return;
    const s = st.sel;
    if (frameUrl) { URL.revokeObjectURL(frameUrl); frameUrl = null; }
    if (!s && !st.pick) { stage.innerHTML = `<p class="note ptStageMsg">${esc(t("pt_stage"))}</p>`; return; }
    const tabs = `<div class="ptTabs">${s ? `<button type="button" class="ghost${st.view === "view" ? " on" : ""}" data-ptview="view">${t("pt_vView")}</button>` : ""}
      ${s && s.ses ? `<button type="button" class="ghost${st.view === "yaml" ? " on" : ""}" data-ptview="yaml">session.yaml</button>` : ""}
      ${st.pick ? `<button type="button" class="ghost${st.view === "file" ? " on" : ""}" data-ptview="file">${esc(st.pick.split("/").pop())}</button>` : ""}</div>`;
    if (st.view === "yaml" && s && s.ses) {
      const f = fileAt(s.ses + "/session.yaml");
      if (!st.yamlDirty || st.yamlFor !== s.ses) { st.yamlText = f ? await f.text() : ""; st.yamlFor = s.ses; st.yamlDirty = false; }
      const canWrite = !!(st.handles && st.handles.get(s.ses + "/session.yaml"));
      stage.innerHTML = `${tabs}<div class="ptYaml"><div class="ptYamlBar"><b>${esc(s.ses)}/session.yaml</b><span class="note" id="ptYamlMsg">${st.yamlDirty ? t("pt_yamlDirty") : ""}</span>
          <button type="button" id="ptYamlSave" style="width:auto">${canWrite ? t("pt_yamlSave") : t("pt_yamlDownload")}</button>
          <button type="button" class="ghost" id="ptYamlUndo" style="width:auto">${t("pt_yamlUndo")}</button></div>
        <textarea id="ptYamlText" spellcheck="false">${esc(st.yamlText)}</textarea>
        <p class="note">${canWrite ? t("pt_yamlNoteRW") : t("pt_yamlNoteRO")}</p></div>`;
      yamlUpdateUI(stage.querySelector("#ptYamlText"), t, { projectDir: /(^|\/)simulations\/[^/]+\/[^/]+$/.test(s.ses) ? "../../.." : null });
      return;
    }
    if (st.view === "file" && st.pick) { stage.innerHTML = tabs + (await filePreview(st.pick)); return; }
    const cands = pageFor(s) || [], hit = cands.find(has);
    if (!hit) { stage.innerHTML = `${tabs}<div class="ptStage"><b>${esc(s.path)}</b><p class="note">${t("pt_noPage_" + s.kind)}</p>${s.kind !== "project" ? summaryOf(s) : projectOf(s)}</div>`; return; }
    frameUrl = URL.createObjectURL(new Blob([fileAt(hit)], { type: "text/html" }));
    stage.innerHTML = `${tabs}<p class="note ptFrameNote">${esc(hit)} · ${kb(fileAt(hit).size)}</p><iframe class="ptFrame" sandbox="allow-scripts allow-popups allow-downloads" src="${frameUrl}" title="${esc(hit)}"></iframe>`;
  }
  /** a plain overview when no saved page is there: iterations and trials of the session */
  function summaryOf(s) {
    if (!s.cfg) return "";
    const its = Object.keys(s.cfg.its), trs = Object.keys(s.cfg.trials);
    const done = (it, tr) => hasDir(`${s.ses}/3_iterations/${it}/${tr}`);
    return `<table class="anTbl ptGrid"><thead><tr><th></th>${its.map((i) => `<th>${esc(i)}</th>`).join("")}</tr></thead><tbody>${trs.map((tr) => `<tr><td>${esc(tr)}</td>${its.map((i) => `<td>${done(i, tr) ? "●" : "·"}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }
  /** a project without a saved page: its sessions (click one to pick it) and how many trials have results */
  function projectOf(s) {
    const ses = [...byPath.keys()].filter((x) => x.startsWith(s.path + "/") && x.endsWith("/session.yaml")).map((x) => x.slice(0, -13)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!ses.length) return "";
    const nTr = (d) => { const its = new Set(), trs = new Set(); for (const x of dirs) { if (!x.startsWith(d + "/3_iterations/")) continue; const r = x.slice(d.length + 14).split("/"); if (r.length === 1) its.add(r[0]); if (r.length === 2) trs.add(r[1]); } return [its.size, trs.size]; };
    return `<p class="note">${t("pt_projSessions", { n: ses.length })}</p><table class="anTbl ptGrid"><thead><tr><th>${t("pt_k_session")}</th><th>${t("pt_iteration")}</th><th>${t("pt_trial")}</th></tr></thead><tbody>${ses.map((d) => { const [i, n] = nTr(d); return `<tr><td style="text-align:left"><button type="button" class="ptFile" data-ptsel="${esc(d)}">${esc(d.slice(s.path.length + 1))}</button></td><td>${i}</td><td>${n}</td></tr>`; }).join("")}</tbody></table>`;
  }
  async function filePreview(path) {
    const f = fileAt(path); if (!f) return "";
    const name = esc(path.split("/").pop());
    if (/\.(png|jpe?g|gif|svg|webp)$/i.test(f.name)) { const u = URL.createObjectURL(f); return `<div class="ptStage"><b>${name}</b><img src="${u}" alt=""></div>`; }
    if (/\.html?$/i.test(f.name)) { frameUrl = URL.createObjectURL(new Blob([f], { type: "text/html" })); return `<iframe class="ptFrame" sandbox="allow-scripts allow-popups allow-downloads" src="${frameUrl}" title="${name}"></iframe>`; }
    if (f.size > 8e6 || /\.(c3d|zip|mp4|mov|vtp|obj|stl)$/i.test(f.name)) return `<div class="ptStage"><b>${name}</b><p class="note">${kb(f.size)} · ${t("pt_noPreview")}</p></div>`;
    const txt = (await f.slice(0, 200000).text()).split(/\r?\n/).slice(0, 400).join("\n");
    return `<div class="ptStage"><b>${name}</b> <span class="note">${kb(f.size)}</span><pre>${esc(txt)}</pre></div>`;
  }
  async function saveYaml() {
    const s = st.sel; if (!s || !s.ses) return;
    const text = stage.querySelector("#ptYamlText").value, h = st.handles && st.handles.get(s.ses + "/session.yaml"), msg = stage.querySelector("#ptYamlMsg");
    try {
      parseSessionYaml(text);
      if (h) {
        const w = await h.createWritable(); await w.write(text); await w.close();
        const f = await h.getFile(); f.relPath = s.ses + "/session.yaml"; byPath.set(f.relPath, f);
        const i = st.files.findIndex((x) => x.relPath === f.relPath); if (i >= 0) st.files[i] = f;
        msg.textContent = t("pt_yamlSaved");
        if (st.worker) mount().catch(() => {});          // the terminal reads the new file
      } else { download("session.yaml", new Blob([text], { type: "text/yaml" })); msg.textContent = t("pt_yamlDownloaded"); }
      st.yamlText = text; st.yamlDirty = false; s.cfg = parseSessionYaml(text); paintSel();
    } catch (e) { msg.textContent = e.message; }
  }

  /* ------------------------------------------------------------------------- simulate on the selection */
  /** "simulate so" -> "simulate so model=… ik=… id=… …" from the picked session, iteration and trial */
  function expand(line) {
    const w = line.trim().replace(/^bioscout\s+/, "").split(/\s+/);
    if (w[0] !== "simulate" || !w[1] || /(^|\s)model=/.test(line)) return line;
    const s = st.sel; if (!s || !s.ses) throw new Error(t("pt_needSession"));
    const kv = Object.fromEntries(w.slice(2).filter((x) => x.includes("=")).map((x) => [x.split("=")[0], x.slice(x.indexOf("=") + 1)]));
    const it = kv.iteration || s.it, trial = kv.trial || s.trial;
    if (!it) throw new Error(t("pt_needIteration"));
    if (!trial && w[1] !== "scale") throw new Error(t("pt_needTrial"));
    const cfg = (s.cfg && s.cfg.its[it]) || {}, top = (s.cfg && s.cfg.top) || {}, tcfg = (s.cfg && s.cfg.trials[trial]) || {};
    // the browser runs pyosim only; an OpenSim iteration is computed by OpenSim from start to end (bioscout on the computer)
    if (String(cfg.engine || "").toLowerCase() === "opensim") throw new Error(t("pt_opensimIt", { it }));
    const projRel = norm(s.ses + "/" + (top.project_dir || "../../.."));
    const sub = (v) => String(v || "").replace(/<subject>/g, top.subject || "").replace(/<session>/g, String(top.session || "")).replace(/<iteration>/g, it);
    const P = (rel) => { const p = rel.startsWith("/") ? rel : `/project/${rel}`; return /\s/.test(p) ? `"${p}"` : p; }, itDir = `${s.ses}/3_iterations/${it}`, trDir = `${itDir}/${trial}`, exp = `${s.ses}/2_experimental/${trial}`;
    const first = (...c) => c.map((x) => x && norm(x)).find((x) => x && has(x)) || "";
    let model = first(projRel + "/" + norm((top.models_dir || ".") + "/" + sub(cfg.model_scaled)), projRel + "/" + sub(cfg.model_scaled), itDir + "/scaled.osim");
    const scaled = `/work/${itDir}/scaled.osim`;            // what simulate scale writes here
    if (!model && st.made.has(scaled)) model = scaled;
    if (w[1] === "so" && cfg.mvic_scaling && model) { const m = model.replace(/\.osim$/i, `_mvicx${(+cfg.mvic_scaling).toFixed(2)}.osim`); if (has(m)) model = m; }
    const ik = first(`${trDir}/external_biomechanics/joint_angles.mot`, `${trDir}/inverse_kinematics/ik.mot`, `${trDir}/ik.mot`);
    const id = first(`${trDir}/external_biomechanics/inverse_dynamics.sto`, `${trDir}/inverse_dynamics/inverse_dynamics.sto`);
    const grf = first(`${exp}/grf.mot`), trc = first(`${exp}/marker_experimental.trc`);
    const act = first(projRel + "/" + norm((top.setup_dir || "setupFiles") + "/" + sub(cfg.so_actuators)), `${itDir}/actuators_so.xml`);
    const forces = first(`${trDir}/muscle_forces/so/StaticOptimization_force.sto`, `${trDir}/static_optimisation/SO_StaticOptimization_force.sto`);
    const emg = first(`${exp}/emg_filtered_normalised.mot`);
    const tr = Array.isArray(tcfg.time_range) && tcfg.time_range.length === 2 ? ` t0=${tcfg.time_range[0]} t1=${tcfg.time_range[1]}` : "";
    const outDir = `/work/${s.ses}/3_iterations/${it}/${trial || "scale"}/${w[1]}`;
    const need = (v, what) => { if (!v) throw new Error(t("pt_missing", { what, it, trial })); return P(v); };
    const extra = w.slice(2).filter((x) => !/^(iteration|trial)=/.test(x)).join(" ");
    let args;
    if (w[1] === "scale") {
      // generic model: the session's model_generic, else the app's copy of it (or the model chosen in Simulate)
      const BUNDLED = ["GPK_v4_016.osim", "Rajagopal2015.osim", "Digital_Athlete.osim", "Neck_model.osim"], base = String(cfg.model_generic || "").split("/").pop();
      const gen = first(projRel + "/" + norm((top.models_dir || ".") + "/" + sub(cfg.model_generic)), projRel + "/" + sub(cfg.model_generic))
        || `/app/models/${BUNDLED.includes(base) ? base : genericModel() || "GPK_v4_016.osim"}`;
      const stat = top.static_trial, strc = stat ? first(`${s.ses}/2_experimental/${stat}/marker_experimental.trc`) : "";
      if (!strc) throw new Error(t("pt_missing", { what: `static trial marker_experimental.trc${stat ? ` (${stat})` : " (static_trial in session.yaml)"}`, it, trial: stat || "-" }));
      const setup = first(projRel + "/" + norm((top.setup_dir || "setupFiles") + "/" + sub(cfg.scale_tool)), `${itDir}/setup_scale.xml`) || "/app/setup/setup_scale.xml";
      return `simulate scale model=${P(gen)} trc=${P(strc)} setup=${P(setup)}${top.body_mass ? ` mass=${top.body_mass}` : ""} out=${scaled}${extra ? " " + extra : ""}`;
    }
    switch (w[1]) {
      case "ik": args = `model=${need(model, "scaled model")} trc=${need(trc, "marker_experimental.trc")}${tr}`; break;
      case "id": args = `model=${need(model, "scaled model")} ik=${need(ik, "IK")}${grf ? ` grf=${P(grf)}` : ""}${tr}`; break;
      case "so": args = `model=${need(model, "scaled model")} ik=${need(ik, "IK")} id=${need(id, "ID")}${act ? ` actuators=${P(act)}` : ""}${tr}`; break;
      case "ma": args = `model=${need(model, "scaled model")} ik=${need(ik, "IK")}${forces ? ` forces=${P(forces)}` : ""}`; break;
      case "jra": args = `model=${need(model, "scaled model")} ik=${need(ik, "IK")} forces=${need(forces, "SO forces")} grf=${need(grf, "grf.mot")}`; break;
      case "ceinms": args = `model=${need(model, "scaled model")} ik=${need(ik, "IK")} id=${need(id, "ID")}${emg ? ` emg=${P(emg)}` : ""}${tr}`; break;
      case "cmc": args = `model=${need(model, "scaled model")} ik=${need(ik, "IK")} loads=${need(first(`${exp}/GRF.xml`), "GRF.xml")}${grf ? ` grf=${P(grf)}` : ""}${tr}`; break;
      default: return line;
    }
    const ext = w[1] === "jra" ? "/jra.sto" : w[1] === "id" ? "/inverse_dynamics.sto" : w[1] === "ik" ? "/ik.mot" : "";
    return `simulate ${w[1]} ${args} out=${outDir}${ext}${extra ? " " + extra : ""}`;
  }

  /* ------------------------------------------------------------------------- commands */
  async function openList(list, handles) {
    st.files = list; st.handles = handles || null; byPath.clear(); dirs.clear();
    for (const f of list) { byPath.set(f.relPath, f); const q = f.relPath.split("/"); for (let i = 1; i < q.length; i++) dirs.add(q.slice(0, i).join("/")); }
    if (!list.length) return;
    st.name = list[0].relPath.split("/")[0] || "project";
    tree = treeOf(list); st.open = new Set([st.name]); st.sel = null; st.pick = ""; paintTree(); paintSel(); paintStage();
    $("ptCount").textContent = `${list.length.toLocaleString()} ${t("pt_files")}`;
    $("ptPath").innerHTML = `<b>/project/${esc(st.name)}</b> · ${list.length.toLocaleString()} ${t("pt_files")} · ${handles ? t("pt_rw") : t("pt_readOnly")}`;
    if (kindOf(st.name)) select(st.name);
    print(`mounting ${st.name} at /project/${st.name} …`, "dim");
    try { await mount(); print(`/project/${st.name} (${list.length} files)`, "dim"); if (st.sel && st.sel.ses) workIn(st.sel.ses); } catch (e) { if (!e.printed) print(e.message, "err"); }
  }
  async function run(text) {
    const s = text.trim(); if (!s) return;
    st.hist = st.hist.filter((h) => h !== s).concat(s).slice(-200); st.hpos = st.hist.length;
    try { localStorage.setItem(KEY_HIST, JSON.stringify(st.hist)); } catch { /* */ }
    const w = s.replace(/^bioscout\s+/, "").split(/\s+/);
    try {
      if (w[0] === "clear") { out.textContent = ""; return; }
      const line = expand(s);
      print(`${st.cwd} $ ${line}`, "cmd");
      if (w[0] === "get") { const buf = await call({ get: w[1].startsWith("/") ? w[1] : st.cwd + "/" + w[1] }); download(w[1].split("/").pop(), new Blob([buf])); return; }
      // the app's own models and setup files (/app/models/…, /app/setup/…) are copied in when a command needs them
      const put = {};
      for (const m of line.matchAll(/\/app\/(models|setup)\/(\S+)/g)) {
        const url = `data/opensim/${m[1] === "models" ? "models" : "setup_files"}/${m[2]}`, r = await fetch(url);
        if (!r.ok) throw new Error(`${url}: ${r.status}`); put[m[0]] = await r.arrayBuffer();
      }
      if (Object.keys(put).length) await call({ put });
      const o = line.match(/\sout=(\S+)/);
      if (o) { const dir = /\.(sto|mot|osim)$/.test(o[1]) ? o[1].replace(/\/[^/]+$/, "") : o[1]; await call({ line: `py __import__("os").makedirs(${JSON.stringify(dir)}, exist_ok=True)` }); }
      await call({ line });
      if (o && w[1] === "scale") st.made.add(o[1]);
      if (w[0] === "help") print(t("pt_helpJs"));
    } catch (err) { if (!err.printed) print(err.message, "err"); }
  }

  root.addEventListener("change", async (e) => {
    if (e.target.id === "ptDir") { warmUp(); const l = [...e.target.files]; for (const f of l) f.relPath = f.webkitRelativePath || f.name; openList(l, null); }
    if (e.target.id === "ptIt" && st.sel) { st.sel.it = e.target.value; }
    if (e.target.id === "ptTr" && st.sel) { st.sel.trial = e.target.value; }
  });
  root.addEventListener("toggle", (e) => {
    const d = e.target; if (!d.matches || !d.matches("details[data-ptdir]")) return;
    const p = d.dataset.ptdir; if (d.open) st.open.add(p); else st.open.delete(p);
    if (d.open && !d.querySelector("ul")) paintTree();
  }, true);
  root.addEventListener("click", async (e) => {
    const sm = e.target.closest("details[data-ptdir] > summary");
    if (sm) { const p = sm.parentElement.dataset.ptdir; if (kindOf(p)) { st.view = "view"; select(p); } return; }
    const f = e.target.closest("[data-ptfile]");
    if (f) { const p = "/project/" + f.dataset.ptfile, inp = $("ptIn"); inp.value = (inp.value && !/\s$/.test(inp.value) ? inp.value + " " : inp.value) + p; inp.focus(); st.pick = f.dataset.ptfile; st.view = "file"; paintTree(); paintStage(); return; }
    if (e.target.id === "ptDirRW") {
      try {
        const dir = await window.showDirectoryPicker({ mode: "readwrite" }), list = [], handles = new Map();
        $("ptPath").textContent = t("pt_reading"); warmUp();
        await walkHandle(dir, dir.name + "/", list, handles); openList(list, handles);
      } catch (err) { if (err && err.name !== "AbortError") print(err.message, "err"); }
      return;
    }
    if (e.target.id === "ptHelp") run("help");
    if (e.target.id === "ptReset") {
      if (st.worker) st.worker.terminate(); st.worker = null;
      for (const p of st.pending.values()) p.reject(Object.assign(new Error("reset"), { printed: true })); st.pending.clear();
      st.cwd = "/work"; $("ptPrompt").textContent = "/work $"; out.textContent = ""; print(t("pt_resetDone"), "dim");
      if (st.files) mount().catch(() => {});
      return;
    }
    if (e.target.id === "ptZip") call({ getAll: "/work" }).then((files) => {
      const list = Object.entries(files || {}).map(([name, data]) => ({ name: "work/" + name, data: new Uint8Array(data) }));
      if (!list.length) { print(t("pt_zipEmpty"), "dim"); return; }
      download(`bioscout_work_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "")}.zip`, makeZip(list));
    }).catch((err) => { if (!err.printed) print(err.message, "err"); });
  });
  if (stage) {
    stage.addEventListener("click", (e) => {
      const v = e.target.closest("[data-ptview]"); if (v) { st.view = v.dataset.ptview; paintStage(); return; }
      const g = e.target.closest("[data-ptsel]");
      if (g) { const q = g.dataset.ptsel.split("/"); for (let i = 1; i < q.length; i++) st.open.add(q.slice(0, i).join("/")); st.view = "view"; select(g.dataset.ptsel); return; }
      if (e.target.id === "ptYamlSave") saveYaml();
      if (e.target.id === "ptYamlUndo") { st.yamlDirty = false; st.yamlFor = ""; paintStage(); }
    });
    stage.addEventListener("input", (e) => { if (e.target.id === "ptYamlText") { st.yamlText = e.target.value; if (!st.yamlDirty) { st.yamlDirty = true; const m = stage.querySelector("#ptYamlMsg"); if (m) m.textContent = t("pt_yamlDirty"); } } });
  }
  $("ptForm").onsubmit = (e) => { e.preventDefault(); const s = $("ptIn").value; $("ptIn").value = ""; run(s); };
  $("ptIn").onkeydown = (e) => {
    if (e.key === "ArrowUp" && st.hpos > 0) { $("ptIn").value = st.hist[--st.hpos]; e.preventDefault(); }
    if (e.key === "ArrowDown") { st.hpos = Math.min(st.hist.length, st.hpos + 1); $("ptIn").value = st.hist[st.hpos] || ""; e.preventDefault(); }
  };
  if (compact) warmUp();      // Simulate: a Python prompt is ready at once (Pyodide ~30 MB the first time, then cached)
  /** Simulate's own session (or project) folder: read it once, then follow its session / iteration / trial */
  let shownDir = null;
  async function useSession(dir, sesRel, it, trial) {
    if (!dir) return;
    let same = false; try { same = !!(shownDir && (shownDir === dir || await shownDir.isSameEntry(dir))); } catch { /* */ }
    if (!same) {
      shownDir = dir; const list = [], handles = new Map();
      $("ptPath").textContent = t("pt_reading"); warmUp();
      await walkHandle(dir, dir.name + "/", list, handles); await openList(list, handles);
    }
    const p = sesRel ? `${dir.name}/${sesRel}` : dir.name;
    if (!st.sel || st.sel.path !== p) await select(p);
    if (st.sel && st.sel.ses) { if (it) st.sel.it = it; if (trial) st.sel.trial = trial; paintSel(); }
  }
  /** lines from a Simulate run, shown as they come */
  const log = (line, cls) => print(String(line), cls);
  return { openList, useSession, log };
}
