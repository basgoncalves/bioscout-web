/**
 * sessionsummary.js -- a picked BioScout session folder -> the `data` of bioscout's session summary page.
 *
 * The page itself is bioscout's own sessionhtml.js (bioscout/plot/summary_web/, loaded through
 * summarysrc.js); this file only gathers its input in the browser. It is a port of
 *   bioscout/plot/session_summary.py  collect_session(), _thin(), _actuators_text(), _emg_quality()
 *   bioscout/plot/live.py             collect(), _contrib(), _moments_contrib()
 * so a change of the file layout there has to be repeated here.
 *
 * No DOM: runs in the browser and in Node (tests/test_sessionsummary.mjs).
 */

// ------------------------------------------------------------------ .sto text
export function parseSto(text) {
  const lines = String(text).split(/\r?\n/), h = lines.findIndex((l) => l.trim().toLowerCase() === "endheader");
  if (h < 0) return null;
  const split = (l) => (l.includes("\t") ? l.split("\t").map((x) => x.trim()) : l.trim().split(/\s+/));
  const names = split(lines[h + 1] || ""), rows = [];
  for (let i = h + 2; i < lines.length; i++) if (lines[i].trim()) rows.push(split(lines[i]));
  const cols = {}; names.forEach((n, j) => { cols[n] = Float64Array.from(rows, (r) => +r[j]); });
  return { header: lines.slice(0, h), names, cols, n: rows.length };
}
const g6 = (v) => String(+(+v).toPrecision(6));
function stoText(time, cols) {
  const names = Object.keys(cols);
  const out = [`live\nversion=1\nnRows=${time.length}\nnColumns=${names.length + 1}\ninDegrees=no\nendheader`, ["time", ...names].join("\t")];
  for (let i = 0; i < time.length; i++) out.push([(+time[i]).toFixed(6), ...names.map((n) => g6(cols[n][i]))].join("\t"));
  return out.join("\n") + "\n";
}
/** at most maxRows data rows (every k-th plus the last), 5 significant digits -- session_summary._thin */
export function thin(text, maxRows = 150) {
  const lines = String(text).split(/\r?\n/), h = lines.findIndex((l) => l.trim().toLowerCase() === "endheader");
  if (h < 0) return text;
  const rows = lines.slice(h + 2).filter((l) => l.trim()), k = Math.max(1, Math.ceil(rows.length / maxRows));
  const keep = rows.filter((_, i) => i % k === 0); if (rows.length && keep[keep.length - 1] !== rows[rows.length - 1]) keep.push(rows[rows.length - 1]);
  const round = (row) => (row.includes("\t") ? row.split("\t") : row.trim().split(/\s+/))
    .map((v, i) => { const x = Number(v); return v.trim() === "" || !Number.isFinite(x) ? v : String(+x.toPrecision(i ? 5 : 6)); }).join("\t");
  const head = lines.slice(0, h + 1).map((l) => l.replace(/^nRows=\d+/, `nRows=${keep.length}`));
  return [...head, ...lines.slice(h + 1, h + 2), ...keep.map(round)].join("\n") + "\n";
}
function interp(x, xp, fp) {                          // np.interp (clamped at the ends)
  const out = new Float64Array(x.length); let j = 0; const n = xp.length;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (v <= xp[0]) { out[i] = fp[0]; continue; } if (v >= xp[n - 1]) { out[i] = fp[n - 1]; continue; }
    if (xp[j] > v) j = 0; while (j < n - 2 && xp[j + 1] < v) j++;
    const d = xp[j + 1] - xp[j]; out[i] = d > 0 ? fp[j] + (fp[j + 1] - fp[j]) * (v - xp[j]) / d : fp[j];
  }
  return out;
}

// ------------------------------------------------------------------ contributions (jcf_contributions.stack_group)
const STACK_GROUPS = {
  "Adductors": ["hip adductors", "adductors (l/b/gr)", "adductor magnus"], "Gluteus maximus": ["glut max", "gluteus maximus"],
  "Gluteus med+min": ["hip abductors", "gluteus medius", "gluteus minimus"], "Hamstrings": ["hamstrings", "biceps femoris", "semimembranosus", "semitendinosus"],
  "Iliopsoas": ["hip flexors", "iliopsoas"], "Rectus femoris": ["rectus femoris"], "Gastrocnemius": ["gastrocnemius", "gastrocnemii"],
  "Soleus": ["soleus"], "Triceps surae": ["triceps surae"], "Vasti": ["vasti"],
};
const MUSCLE_PREFIX = {                               // bioscout.plot.muscle_style.GROUPS
  "Adductors": ["addbrev", "addlong", "addmag"], "Gluteus maximus": ["glmax"], "Gluteus med+min": ["glmed", "glmin"],
  "Hamstrings": ["bflh", "bfsh", "semimem", "semiten"], "Iliopsoas": ["iliacus", "psoas"], "Rectus femoris": ["recfem"],
  "Gastrocnemius": ["gaslat", "gasmed"], "Soleus": ["soleus"], "Vasti": ["vasint", "vaslat", "vasmed"],
};
export function stackGroup(source) {
  const s = String(source);
  if (s === "Non-muscle (gravity+GRF+residuals)" || s.startsWith("Non-muscle")) return "Intersegmental";
  if (s === "Reserve actuators") return "Reserve actuators";
  if (s === "Ligaments") return "Ligaments";
  const base = s.replace(/^[RL]\s+/, "").trim().toLowerCase();
  if (base === "other leg") return "Other leg (lumped)";
  for (const [g, stems] of Object.entries(STACK_GROUPS)) if (stems.includes(base)) return g;
  for (const [g, pre] of Object.entries(MUSCLE_PREFIX)) if (pre.some((p) => base.startsWith(p))) return g;
  return "Other muscles";
}
/** contributions/<method>.sto -> '<joint>|<Group>' along-|JCF| sums (N) -- live._contrib */
export function contribText(text) {
  const S = parseSto(text); if (!S) return null;
  const names = {};
  for (const hl of S.header) if (hl.startsWith("source=")) { const r = hl.slice(7), i = r.indexOf("="); if (i > 0) names[r.slice(0, i)] = r.slice(i + 1).trim(); }
  const sum = {};
  for (const c of S.names) {
    const p = c.split("/"); if (p.length !== 3 || p[2] !== "along") continue;
    const g = stackGroup(names[p[1]] || p[1].replace(/_/g, " ")).replace(/ /g, "_").replace(/[()]/g, ""), key = `${p[0]}|${g}`, v = S.cols[c];
    const acc = sum[key] || (sum[key] = new Float64Array(S.n)); for (let i = 0; i < S.n; i++) acc[i] += v[i];
  }
  const keys = Object.keys(sum).sort(); if (!keys.length) return null;
  return stoText(S.cols.time, Object.fromEntries(keys.map((k) => [k, sum[k]])));
}

// ------------------------------------------------------------------ session.yaml (the subset the page needs)
const unq = (v) => String(v).trim().replace(/^(['"])(.*)\1$/, "$2");
export function parseSessionYaml(text) {
  const cfg = { top: {}, trials: {}, iterations: {}, emg_map: {}, summary_intro: [] };
  let sec = null, item = null, ch = null, block = null;
  const lines = String(text || "").split(/\r?\n/);
  for (let n = 0; n < lines.length; n++) {
    const raw = lines[n].replace(/\t/g, "  ");
    if (block) {                                       // a `|` / `>` block scalar (summary_notes)
      if (!raw.trim() || raw.search(/\S/) > 0) { block.push(raw.replace(/^ {2}/, "")); continue; }
      cfg.top[block.key] = block.join(block.fold ? " " : "\n").trim(); block = null;
    }
    const line = raw.replace(/\s+#.*$/, ""); if (!line.trim() || line.trim().startsWith("#")) continue;
    const ind = line.search(/\S/), t = line.trim();
    if (ind === 0) {
      const m = t.match(/^([^:]+):\s*(.*)$/); if (!m) continue;
      sec = m[1].trim(); item = ch = null; const v = m[2].trim();
      if (/^[|>][+-]?$/.test(v)) { block = []; block.key = sec; block.fold = v[0] === ">"; }
      else if (sec === "summary_intro" && v) cfg.summary_intro = /^\[.*\]$/.test(v) ? v.slice(1, -1).split(",").map(unq).filter(Boolean) : [unq(v)];
      else if (v !== "") cfg.top[sec] = unq(v);
      continue;
    }
    if (sec === "summary_intro") { const m = t.match(/^-\s*(.+)$/); if (m) cfg.summary_intro.push(unq(m[1])); continue; }
    if (sec === "emg_map") {
      let m = ind === 2 && t.match(/^([^:]+):\s*(.*)$/);
      if (m) { ch = unq(m[1]); const v = m[2].trim(); cfg.emg_map[ch] = /^\[.*\]$/.test(v) ? v.slice(1, -1).split(",").map(unq).filter(Boolean) : v ? [unq(v)] : []; continue; }
      m = t.match(/^-\s*(.+)$/); if (m && ch) cfg.emg_map[ch].push(unq(m[1]));
      continue;
    }
    if (sec !== "trials" && sec !== "iterations") continue;
    const m = t.match(/^([^:]+):\s*(.*)$/); if (!m) continue;
    if (ind === 2) { item = m[1].trim(); cfg[sec][item] = cfg[sec][item] || {}; }
    else if (ind === 4 && item) {
      let v = m[2];
      if (m[1].trim() === "so_actuators" && v.trim().startsWith("{")) {      // flow mapping over several lines
        while ((v.match(/{/g) || []).length > (v.match(/}/g) || []).length && n + 1 < lines.length) v += " " + lines[++n].replace(/\s+#.*$/, "").trim();
        v = v.trim().replace(/^{\s*|\s*}$/g, "").replace(/\s+/g, " ");
      }
      if (v !== "") cfg[sec][item][m[1].trim()] = unq(v);
    }
  }
  if (block) cfg.top[block.key] = block.join(block.fold ? " " : "\n").trim();
  for (const k of Object.keys(cfg.emg_map)) if (!cfg.emg_map[k].length) delete cfg.emg_map[k];
  return cfg;
}

/** short text of the SO actuators an iteration ran with -- session_summary._actuators_text */
function actuatorsText(spec, xml) {
  const full = spec ? (/[:{]/.test(spec) ? spec : spec.split(/[\\/]/).pop()) : "the model's own actuators";
  const short = full.length < 40 ? full : full.slice(0, 37) + "...";
  if (!xml) return [short, full];
  try {
    const res = {}, resid = {}, re = /<\w+\s+name="([^"]+)"[^>]*>/g; let m; const hits = [];
    while ((m = re.exec(xml))) hits.push([m[1], m.index + m[0].length]);
    hits.forEach(([nm, at], i) => { const seg = xml.slice(at, i + 1 < hits.length ? hits[i + 1][1] : xml.length), f = seg.match(/<optimal_force>\s*([^<\s]+)\s*<\/optimal_force>/);
      if (f && Number.isFinite(+f[1])) (nm.endsWith("_reserve") ? res : resid)[nm] = +f[1]; });
    const g3 = (v) => String(+(+v).toPrecision(3)), parts = [], rv = Object.values(res);
    if (rv.length) {
      const s = [...rv].sort((a, b) => a - b), med = s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
      parts.push(`reserves ${g3(med)} N·m`);
      const odd = {};
      for (const [k, v] of Object.entries(res)) if (Math.abs(v - med) > 1e-6 * Math.max(1, med)) { const b = k.slice(0, -"_reserve".length).replace(/[_rl]+$/, ""); (odd[b] = odd[b] || []).push(v); }
      for (const k of Object.keys(odd).sort()) { const lo = g3(Math.min(...odd[k])), hi = g3(Math.max(...odd[k])); parts.push(`${k} ${lo}` + (hi !== lo ? `–${hi}` : "")); }
    } else parts.push("no reserves");
    const pel = ["FX", "FY", "FZ"].filter((k) => k in resid).map((k) => resid[k]);
    if (pel.length) parts.push(Math.round(Math.max(...pel)) !== Math.round(Math.min(...pel)) ? `residual F ${Math.min(...pel).toFixed(0)}–${Math.max(...pel).toFixed(0)} N` : `residual F ${pel[0].toFixed(0)} N`);
    return [parts.join(" · "), full];
  } catch { return [short, full]; }
}
function emgQuality(csv) {
  const out = {}, lines = String(csv || "").split(/\r?\n/).filter((l) => l.trim()); if (lines.length < 2) return out;
  const cells = (l) => { const r = []; let c = "", q = false; for (const x of l) { if (x === '"') q = !q; else if (x === "," && !q) { r.push(c); c = ""; } else c += x; } r.push(c); return r; };
  const hd = cells(lines[0]).map((x) => x.trim()), ix = (k) => hd.indexOf(k);
  for (const l of lines.slice(1)) { const r = cells(l), tr = r[ix("trial")] || "", chn = r[ix("channel")] || "";
    (out[tr] = out[tr] || {})[chn] = { label: (r[ix("label")] || "").trim().toLowerCase(), score: r[ix("score")], detail: r[ix("detail")] || "" }; }
  return out;
}

// ------------------------------------------------------------------ one trial (live.collect)
const MF_LEGACY = { so: "static_optimisation", ceinms: "ceinms", moco: "moco", mew: "mew", cmc: "forward_simulation/cmc" };
const DOFS = ["hip_flexion", "hip_adduction", "hip_rotation", "knee_angle", "ankle_angle", "subtalar_angle"];
async function collectTrial(X, it, tn) {
  const T = `${X.root}3_iterations/${it}/${tn}/`, EX = `${X.root}2_experimental/${tn}/`, get = (p) => X.byPath.get(p) || null;
  const mfDir = (m) => (X.dirs.has(`${T}muscle_forces/${m}`) || !MF_LEGACY[m] || !X.dirs.has(T + MF_LEGACY[m]) ? `${T}muscle_forces/${m}/` : `${T}${MF_LEGACY[m]}/`);
  const jra = (m) => get(`${T}joint_contact_forces/jra_${m}.sto`) || get(`${T}joint_contact_forces/output_${m}.sto`) || get(`${T}joint_contact_forces/Analyse_JRA_ReactionLoads_${m.toUpperCase()}.sto`);
  const con = (m) => get(`${T}joint_contact_forces/contributions/${m}.sto`) || get(`${T}joint_contact_forces/contributions/contributions_${m}.sto`) || get(`${T}joint_contact_forces/contributions_${m}.sto`);
  const src = {
    "joint_angles.mot": get(T + "external_biomechanics/joint_angles.mot"), "inverse_dynamics.sto": get(T + "external_biomechanics/inverse_dynamics.sto"),
    "ik_marker_errors_all.sto": get(T + "external_biomechanics/_ik_marker_errors_all.sto"),
    "grf.mot": get(EX + "grf.mot"), "emg.mot": get(EX + "emg.mot"), "invivo_jcf.mot": get(EX + "invivo_jcf.mot"),
    "_MuscleAnalysis_NormalizedFiberLength.sto": get(T + "muscle_analysis/_MuscleAnalysis_NormalizedFiberLength.sto"),
    "_LigamentMoments.sto": get(T + "muscle_analysis/_LigamentMoments.sto"), "_LigamentForces.sto": get(T + "muscle_analysis/_LigamentForces.sto"),
  };
  for (const d of DOFS) for (const s of "rl") { const n = `_MuscleAnalysis_MomentArm_${d}_${s}.sto`; src[n] = get(T + "muscle_analysis/" + n); }
  const so = mfDir("so"), ce = mfDir("ceinms"), mo = mfDir("moco"), mw = mfDir("mew"), cm = mfDir("cmc");
  let ceExe = null, newest = -1;
  for (const [p, fl] of X.byPath) if (p.startsWith(ce + "Execution") && p.endsWith("/MuscleForces.sto") && p.slice(ce.length).split("/").length === 2 && (fl.lastModified || 0) > newest) { newest = fl.lastModified || 0; ceExe = p.slice(0, -"MuscleForces.sto".length); }
  const meth = {
    so: ["SO_StaticOptimization_force.sto", get(so + "StaticOptimization_force.sto"), "SO_StaticOptimization_activation.sto", get(so + "StaticOptimization_activation.sto")],
    ceinms: ["CEINMS_forces.sto", ceExe && get(ceExe + "MuscleForces.sto"), "CEINMS_activations.sto", ceExe && get(ceExe + "Activations.sto")],
    moco: ["MOCO_forces.sto", get(mo + "moco_force.sto"), "MOCO_activations.sto", get(mo + "moco_activation.sto")],
    mew: ["MEW_forces.sto", get(mw + "MuscleForces.sto"), "MEW_activations.sto", get(mw + "Activations.sto")],
    cmc: ["CMC_forces.sto", get(cm + "CMC_Actuation_force_resampled.sto") || get(cm + "CMC_Actuation_force.sto"), "CMC_activations.sto", null],
  };
  for (const [m, [fn, fp, an, ap]] of Object.entries(meth)) {
    src[fn] = fp; src[an] = ap;
    src[`jra_${m}.sto`] = m === "mew" ? get(mw + "JRA_ReactionLoads.sto") : jra(m);
    src[`jra_${m}_contrib.sto`] = con(m);
  }
  const variants = new Set();                         // muscle_forces/mew_<name>: each its own method on the page
  for (const p of X.byPath.keys()) { const m = p.startsWith(T + "muscle_forces/mew_") && p.slice(T.length).match(/^muscle_forces\/(mew_[^/]+)\/MuscleForces\.sto$/); if (m) variants.add(m[1]); }
  for (const k of [...variants].sort()) { const d = `${T}muscle_forces/${k}/`;
    src[`${k}__forces.sto`] = get(d + "MuscleForces.sto"); src[`${k}__activations.sto`] = get(d + "Activations.sto"); src[`${k}__forces_passive.sto`] = get(d + "MuscleForcesPassive.sto");
    src[`jra_${k}.sto`] = get(d + "JRA_ReactionLoads.sto"); src[`jra_${k}_contrib.sto`] = con(k); }
  src["CEINMS_forces_passive.sto"] = ceExe && get(ceExe + "MuscleForcesPassive.sto");
  src["MEW_forces_passive.sto"] = get(mw + "MuscleForcesPassive.sto"); src["MOCO_forces_passive.sto"] = get(mo + "moco_force_passive.sto");

  const files = {}, raw = {};
  for (const [k, fl] of Object.entries(src)) {
    if (!fl) continue;
    try { const txt = await fl.text(); raw[k] = txt; if (k.endsWith("_contrib.sto")) { const c = contribText(txt); if (c) files[k] = c; } else files[k] = txt; }
    catch (e) { X.skipped.push(`${it}/${tn}/${k}`); }
  }
  try {                                                // live._moments_contrib (SO only, as there)
    const idm = raw["inverse_dynamics.sto"] && parseSto(raw["inverse_dynamics.sto"]);
    if (idm) {
      const fr = raw["SO_StaticOptimization_force.sto"] ? parseSto(raw["SO_StaticOptimization_force.sto"]) : null; let tb = null; const cols = {};
      for (const d of DOFS) for (const s of "rl") {
        const q = `${d}_${s}`, fl = get(`${so}_MuscleMoments_${q}.sto`) || get(`${T}muscle_analysis/_MuscleMoments_${q}_so.sto`);
        if (!fl || !idm.cols[`${q}_moment`]) continue;
        const mm = parseSto(await fl.text()); if (!mm || !mm.n) continue;
        if (!tb) tb = mm.cols.time;
        const tot = new Float64Array(tb.length);
        for (const m of mm.names) { if (m === "time") continue; const v = interp(tb, mm.cols.time, mm.cols[m]); if (v.some((x) => Math.abs(x) > 1e-6)) { cols[`${q}|${m}`] = v; for (let i = 0; i < tot.length; i++) tot[i] += v[i]; } }
        const idv = interp(tb, idm.cols.time, idm.cols[`${q}_moment`]);
        cols[`${q}|reserve`] = fr && fr.cols[`${q}_reserve`] ? interp(tb, fr.cols.time, fr.cols[`${q}_reserve`]) : idv.map((x, i) => x - tot[i]);
        cols[`${q}|ID`] = idv;
      }
      if (tb && Object.keys(cols).length) files["SO_StaticOptimization_moments_contrib.sto"] = stoText(tb, cols);
    }
  } catch (e) { /* the page draws without the per-muscle moments */ }
  return files;
}

/** One trial's files (as bioscout's summary page reads them) + mass / emgMap / side, from a picked session folder. */
export async function trialFiles(byPath, root, it, tn) {
  const dirs = new Set();
  for (const p of byPath.keys()) { if (!p.startsWith(`${root}3_iterations/${it}/${tn}/`) && !p.startsWith(`${root}2_experimental/${tn}/`)) continue; let i = p.lastIndexOf("/"); while (i > 0) { const d = p.slice(0, i); if (dirs.has(d)) break; dirs.add(d); i = d.lastIndexOf("/"); } }
  const X = { byPath, root, dirs, skipped: [] }, y = byPath.get(root + "session.yaml"), cfg = parseSessionYaml(y ? await y.text().catch(() => "") : "");
  const e = byPath.get(root + "2_experimental/emg_quality.csv"), q = emgQuality(e ? await e.text().catch(() => "") : "");
  const side = String(cfg.top.instrumented_side || cfg.top.measured_side || cfg.top.implanted_side || "").trim().toLowerCase()[0] || "";
  return { files: await collectTrial(X, it, tn), mass: +cfg.top.body_mass || 0, emgMap: cfg.emg_map, side, emgQuality: q[tn] || {} };
}

async function deflate64(text) {
  const buf = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * byPath: Map(path -> File) of the picked folder, root: the prefix of the session folder inside it ("" or "x/y/").
 * -> {title, side, joint, iterations, trials:[{it, trial, task, z}], emgQuality, notes, intro, skipped}  (collect_session)
 * opts.plain = true keeps `files` on each trial instead of the compressed `z` (tests).
 */
export async function collectSession(byPath, root, { dirName = "", onProgress = null, plain = false } = {}) {
  const dirs = new Set();
  for (const p of byPath.keys()) { let i = p.lastIndexOf("/"); while (i > 0) { const d = p.slice(0, i); if (dirs.has(d)) break; dirs.add(d); i = d.lastIndexOf("/"); } }
  const X = { byPath, root, dirs, skipped: [] }, txt = async (p) => { const fl = byPath.get(root + p); try { return fl ? await fl.text() : ""; } catch { return ""; } };
  const cfg = parseSessionYaml(await txt("session.yaml"));
  const side0 = String(cfg.top.instrumented_side || cfg.top.measured_side || cfg.top.implanted_side || "r").trim().toLowerCase()[0];
  const out = { title: cfg.top.subject || cfg.top.session ? `${cfg.top.subject || ""} / ${cfg.top.session || dirName}` : dirName || "session",
                side: side0 === "l" || side0 === "r" ? side0 : "r", joint: String(cfg.top.instrumented_joint || ""), iterations: [], trials: [],
                emgQuality: emgQuality(await txt("2_experimental/emg_quality.csv")), notes: String(cfg.top.summary_notes || ""), intro: [] };
  for (const p of cfg.summary_intro) {
    const parts = (root + p).replace(/\\/g, "/").split("/"), st = [];
    for (const s of parts) { if (s === "..") st.pop(); else if (s && s !== ".") st.push(s); }
    const fl = byPath.get(st.join("/"));
    out.intro.push({ path: p, md: fl ? await fl.text().catch(() => "") : `*${p.split("/").pop()}: not inside the chosen folder*` });
  }
  const pre = root + "3_iterations/", trialsOf = {};
  for (const d of dirs) { if (!d.startsWith(pre) || !d.endsWith("/external_biomechanics")) continue; const r = d.slice(pre.length).split("/"); if (r.length === 3 && !/^[_.]/.test(r[0])) (trialsOf[r[0]] = trialsOf[r[0]] || []).push(r[1]); }
  const onDisk = Object.keys(trialsOf).sort(), names = [...Object.keys(cfg.iterations).filter((n) => trialsOf[n]), ...onDisk.filter((n) => !cfg.iterations[n])];
  const total = names.reduce((a, n) => a + trialsOf[n].length, 0); let done = 0;
  for (const it of names) {
    const ic = cfg.iterations[it] || {}, tns = trialsOf[it].sort();
    const xmlF = tns.map((t) => byPath.get(`${pre}${it}/${t}/muscle_forces/so/actuators_so.xml`)).find(Boolean);
    const [act, actFull] = actuatorsText(ic.so_actuators || "", xmlF ? await xmlF.text().catch(() => "") : "");
    out.iterations.push({ name: it, label: String(ic.label || it), color: String(ic.color || ""), actuators: act, actuatorsFull: actFull });
    for (const tn of tns) {
      if (onProgress) onProgress(done++, total, `${it} / ${tn}`);
      let files; try { files = await collectTrial(X, it, tn); } catch (e) { X.skipped.push(`${it}/${tn}: ${e.message || e}`); continue; }
      for (const k of Object.keys(files)) if (k !== "emg.mot") files[k] = thin(files[k]);
      const task = String((cfg.trials[tn] || {}).type || tn.replace(/_\d+$/, "")), payload = { files, mass: +cfg.top.body_mass || 0, emgMap: cfg.emg_map };
      out.trials.push(plain ? { it, trial: tn, task, ...payload } : { it, trial: tn, task, z: await deflate64(JSON.stringify(payload)) });
    }
  }
  out.skipped = X.skipped;
  return out;
}
