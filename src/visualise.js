import { makeZip } from "./zip.js";
// Visualise — load a BioScout session folder (or individual OpenSim result files) and show it the way the
// running playground does: stick figure + GRF, hip/knee/ankle angle and moment with stacked muscle-group
// moment contributions (force x moment arm) and reserves, group activations over time, bars at this frame.
// Everything is read in the browser; nothing is uploaded.

const DOFS = ["hip_flexion", "knee_angle", "ankle_angle"];
export const GROUPS = [                                 // sagittal summary groups, base muscle names (Rajagopal / gait2392 style)
  ["Gluteus max", /^glmax|^glut_max/, "#e63946"], ["Gluteus med+min", /^glmed|^glmin|^glut_med|^glut_min/, "#f4a6a6"],
  ["Hamstrings", /^bflh|^semimem|^semiten|^bifemlh/, "#90be6d"], ["Biceps fem. short", /^bfsh|^bifemsh/, "#43aa8b"],
  ["Adductors", /^add|^grac/, "#2ec4b6"], ["Iliopsoas", /^iliacus|^psoas/, "#e9c46a"], ["Rectus femoris", /^recfem|^rect_fem/, "#57cc99"],
  ["Vasti", /^vas/, "#48cae4"], ["Gastrocnemius", /^gas|^lat_gas|^med_gas/, "#4361ee"], ["Soleus", /^soleus|^soleus/, "#8e44ec"],
  ["Dorsiflexors", /^tibant|^edl|^ehl|^tib_ant|^ext_dig|^ext_hal/, "#e056c1"],
];
const OTHER = ["Other muscles", null, "#9aa0a6"];
const RCOL = "#ff8a65";
function shade(hex, k) {                                 // k-th member of a group: the group colour, lighter / darker in turn
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, f = [0, 0.35, -0.3, 0.6, -0.5, 0.15, -0.15][k % 7];
  const m = (c) => Math.round(f >= 0 ? c + (255 - c) * f : c * (1 + f));
  return `rgb(${m(r)}, ${m(g)}, ${m(b)})`;
}

// ---------- parsing ----------
export function parseSto(text) {                       // OpenSim .mot/.sto -> { names, cols: {name: Float64Array}, n, inDeg }
  const L = text.split(/\r?\n/), h = L.findIndex((l) => l.trim().toLowerCase() === "endheader");
  if (h < 0) throw new Error("no endheader");
  const inDeg = !/inDegrees\s*=\s*no/i.test(L.slice(0, h).join("\n"));
  let r = h + 1; while (r < L.length && !L[r].trim()) r++;
  const names = L[r].trim().split(/\s+/), rows = [];
  for (let i = r + 1; i < L.length; i++) { const l = L[i].trim(); if (l) rows.push(l.split(/\s+/)); }
  const cols = {}; names.forEach((k, j) => { const a = new Float64Array(rows.length); for (let i = 0; i < rows.length; i++) a[i] = +rows[i][j]; cols[k] = a; });
  const bw = (L.slice(0, h).join("\n").match(/body_weight_N\s*=\s*([\d.eE+-]+)/) || [])[1];
  return { names, cols, n: rows.length, inDeg, bw: bw ? +bw : null };
}
export function parseCycles(yaml) {                    // movement_detection.yaml -> [{name, side, t0, t1}] (only the "cycles:" list)
  const out = [], L = yaml.split(/\r?\n/); let on = false, cur = null, tr = null;
  for (const l of L) {
    if (/^cycles:/.test(l)) { on = true; continue; }
    if (!on) continue;
    if (/^\S/.test(l) && !/^-/.test(l)) break;
    let m;
    if ((m = l.match(/^- name:\s*(\S+)/))) { cur = { name: m[1] }; out.push(cur); tr = null; continue; }
    if (!cur) continue;
    if ((m = l.match(/^  side:\s*(\w+)/))) cur.side = m[1][0];
    if (/^  time_range:/.test(l)) { tr = []; continue; }
    if (tr && (m = l.match(/^  - ([-\d.eE]+)/))) { tr.push(+m[1]); if (tr.length === 2) { cur.t0 = tr[0]; cur.t1 = tr[1]; tr = null; } continue; }
    if (!/^  - /.test(l)) tr = null;
  }
  return out.filter((c) => Number.isFinite(c.t0));
}
const JRF_GROUPS = [[/glut.*max/i, 0], [/glut.*(med|min)/i, 1], [/semimem|semiten|biceps_fem|hamstring/i, 2], [/adduct/i, 4], [/iliopsoas|iliacus|psoas/i, 5],
  [/rectus_fem/i, 6], [/vast/i, 7], [/triceps_surae|gastro|soleus/i, 9], [/tibialis_anterior|dorsi/i, 10]];
function jrfLabel(sname) {                             // contribution source -> legend label (muscle groups share the moment-view names)
  if (/reserve/i.test(sname)) return "Reserve";
  if (/non-muscle|intersegmental/i.test(sname)) return "Non-muscle (gravity, GRF, residuals)";
  if (/total/i.test(sname)) return "Total";
  const g = JRF_GROUPS.find(([re]) => re.test(sname)); if (g) return /triceps_surae/i.test(sname) ? "Triceps surae" : GROUPS[g[1]][0];
  return OTHER[0];
}
function jrfCol(sname) {
  if (/reserve/i.test(sname)) return RCOL; if (/non-muscle|intersegmental/i.test(sname)) return "#5c636a";
  const g = JRF_GROUPS.find(([re]) => re.test(sname)); return g ? GROUPS[g[1]][2] : OTHER[2];
}
// ---------- cropping a session to a time window ----------
export function cropText(name, text, t0, t1) {           // OpenSim .mot/.sto and .trc keep their header; only the rows in [t0, t1] stay
  const L = text.split(/\r?\n/), nl = text.includes("\r\n") ? "\r\n" : "\n", inside = (t) => t >= t0 - 1e-9 && t <= t1 + 1e-9;
  if (/\.trc$/i.test(name)) {
    const keep = L.slice(5).filter((l) => l.trim() && inside(+l.split("\t")[1]));
    const keys = (L[1] || "").split("\t"), vals = (L[2] || "").split("\t"), k = keys.findIndex((x) => x.trim() === "NumFrames");
    if (k >= 0) { vals[k] = String(keep.length); L[2] = vals.join("\t"); }
    return L.slice(0, 5).concat(keep).join(nl) + nl;
  }
  const h = L.findIndex((l) => l.trim().toLowerCase() === "endheader"); if (h < 0) return null;
  let r = h + 1; while (r < L.length && !L[r].trim()) r++;
  const cols = L[r].trim().split(/\s+/), ti = Math.max(0, cols.indexOf("time"));
  const keep = L.slice(r + 1).filter((l) => l.trim() && inside(+l.trim().split(/\s+/)[ti]));
  const head = L.slice(0, r + 1).map((l) => l.replace(/^(nRows\s*=\s*)\d+/, `$1${keep.length}`).replace(/^(datarows\s+)\d+/, `$1${keep.length}`)
    .replace(/^(range\s+)\S+\s+\S+/, `$1${t0} ${t1}`));
  return head.concat(keep).join(nl) + nl;
}
export function cropSessionYaml(yaml, trial, t0, t1) {    // trials: <trial>: time_range: [t0, t1]
  const L = yaml.split(/\r?\n/); let inT = false, tr = -1;
  for (let i = 0; i < L.length; i++) {
    if (/^trials:/.test(L[i])) { inT = true; continue; }
    if (inT && /^\S/.test(L[i])) break;
    if (inT && new RegExp(`^  ${trial.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\s*$`).test(L[i])) { tr = i; continue; }
    if (tr >= 0 && /^  \S/.test(L[i])) break;
    if (tr >= 0 && /^\s+time_range:/.test(L[i]) && /^\s+-/.test(L[i + 1] || "") && /^\s+-/.test(L[i + 2] || "")) {
      L[i + 1] = L[i + 1].replace(/-\s*\S+/, `- ${t0}`); L[i + 2] = L[i + 2].replace(/-\s*\S+/, `- ${t1}`); break;
    }
  }
  return L.join("\n");
}
export function parseEmgMap(yaml) {                    // session.yaml "emg_map:" -> { channel: [muscle, ...] }
  const out = {}, L = yaml.split(/\r?\n/); let on = false, cur = null;
  for (const l of L) {
    if (/^emg_map:/.test(l)) { on = true; continue; }
    if (!on) continue;
    if (/^\S/.test(l)) break;
    let m;
    if ((m = l.match(/^  ([^\s:-][^:]*):\s*$/))) { cur = m[1].trim(); out[cur] = []; continue; }
    if (cur && (m = l.match(/^\s+-\s*(\S+)/))) out[cur].push(m[1]);
  }
  return out;
}
function interp(t, x, y) {                             // y(x) sampled at t; NaN outside
  const out = new Float64Array(t.length); let j = 0;
  for (let i = 0; i < t.length; i++) {
    const v = t[i]; if (v < x[0] - 1e-9 || v > x[x.length - 1] + 1e-9) { out[i] = NaN; continue; }
    while (j < x.length - 2 && x[j + 1] < v) j++;
    const d = x[j + 1] - x[j]; out[i] = d > 0 ? y[j] + (y[j + 1] - y[j]) * (v - x[j]) / d : y[j];
  }
  return out;
}

// ---------- build one view model from parsed files ----------
// F: { ik, id, act, force, ma: {hip_flexion, knee_angle, ankle_angle}, mk, grf }  (parsed .sto objects; any but ik may be missing)
export function buildModel(F, side, win) {
  const tAll = F.ik.cols.time, keep = []; for (let i = 0; i < tAll.length; i++) if (!win || (tAll[i] >= win[0] - 1e-9 && tAll[i] <= win[1] + 1e-9)) keep.push(i);
  if (keep.length < 3) throw new Error("no frames in this window");
  const t = Float64Array.from(keep, (i) => tAll[i]), N = t.length, at = (p, k) => (p && p.cols[k] ? interp(t, p.cols.time, p.cols[k]) : null);
  const conv = F.ik.inDeg ? 1 : 180 / Math.PI;
  const ang = DOFS.map((d) => { const a = at(F.ik, `${d}_${side}`); return a ? a.map((v) => v * conv) : new Float64Array(N).fill(NaN); });
  const mom = DOFS.map((d) => at(F.id, `${d}_${side}_moment`) || new Float64Array(N).fill(NaN));
  const res = DOFS.map((d) => at(F.force, `${d}_${side}_reserve`));
  const muscles = (F.force || F.act) ? (F.force || F.act).names.filter((n) => new RegExp(`_${side}$`).test(n)) : [];
  const groups = GROUPS.concat([OTHER]).map(([n, re, col]) => ({ n, re, col, mem: [] }));
  for (const m of muscles) { const b = m.replace(/_[lr]$/, ""); (groups.find((g) => g.re && g.re.test(b)) || groups[groups.length - 1]).mem.push(m); }
  const G = groups.filter((g) => g.mem.length).map((g) => {
    const act = new Float64Array(N), contrib = DOFS.map(() => new Float64Array(N));
    for (const m of g.mem) {
      const a = at(F.act, m); if (a) for (let i = 0; i < N; i++) act[i] += a[i] / g.mem.length;
      const f = at(F.force, m);
      DOFS.forEach((d, k) => { const r = F.ma && F.ma[d] ? at(F.ma[d], m) : null; if (!r) return;
        if (F.maMom && F.maMom[d]) { for (let i = 0; i < N; i++) contrib[k][i] += r[i] || 0; }          // muscle moment file: already N m
        else if (f) for (let i = 0; i < N; i++) contrib[k][i] += (f[i] * r[i]) || 0; });             // moment arm x force
    }
    return { n: g.n, col: g.col, act: F.act ? act : null, contrib, mem: g.mem };
  });
  // stick figure from model marker locations (sagittal: x forward, y up)
  const stickFor = (sd) => {
    const S = sd.toUpperCase(), P = (m) => { const x = at(F.mk, `${m}_tx`), y = at(F.mk, `${m}_ty`); return x && y ? { x, y } : null; };
    const mids = (a, b) => (a && b ? { x: a.x.map((v, i) => (v + b.x[i]) / 2), y: a.y.map((v, i) => (v + b.y[i]) / 2) } : a || b);
    const names = F.mk.names.filter((k) => k.endsWith("_tx")).map((k) => k.slice(0, -3));
    const asis = P(S + "ASIS") || P(S + "ASI"), psis = P(S + "PSIS") || P(S + "PSI");
    return {
      pelvis: [asis, psis], knee: mids(P(S + "MCO") || P(S + "KNEM"), P(S + "LCO") || P(S + "KNE")),
      ankle: mids(P(S + "MMA") || P(S + "ANKM"), P(S + "LMA") || P(S + "ANK")), heel: P(S + "HEEL") || P(S + "HEE"),
      toe: P(S + "MET01") || P(S + "TOE") || P(S + "METP"), met5: P(S + "MET05"),
      all: names.filter((m) => m[0] === S || !/^[LR][A-Z]/.test(m)).map((m) => ({ m, ...P(m) })),
    };
  };
  const stick = F.mk ? stickFor(side) : null, stick2 = F.mk ? stickFor(side === "r" ? "l" : "r") : null;
  const grf = [];
  if (F.grf) for (let k = 1; k <= 4; k++) { const fx = at(F.grf, `ground_force_${k}_vx`), fy = at(F.grf, `ground_force_${k}_vy`), px = at(F.grf, `ground_force_${k}_px`); if (fx && fy && px) grf.push({ fx, fy, px }); }
  const actM = {}; if (F.act) for (const m of F.act.names) { if (m === "time") continue; const a = at(F.act, m); if (a) actM[m] = a; }   // both sides: EMG may be on either leg
  let emg = null;
  if (F.emg && F.emgMap) { emg = {}; for (const [ch, mus] of Object.entries(F.emgMap)) { const e = at(F.emg, ch), mm = mus.filter((m) => actM[m]); if (e && mm.length) emg[ch] = { v: e, mus: mm }; } }
  // joint reaction forces (BW): each source's component along the total, which sums to the total magnitude
  let jrf = null;
  if (F.jrc) {
    const bw = F.jrc.bw || F.bodyWeightN || 1, J = ["hip", "knee", "ankle"].map((j) => `${j}_${side}`);
    const pipe = F.jrc.names.some((n) => n.includes("|"));
    const col = (j, sname) => at(F.jrc, pipe ? `${j}|${sname}` : `${j}/${sname}/along`);
    const srcs = pipe ? [...new Set(F.jrc.names.filter((n) => J.some((j) => n.startsWith(j + "|"))).map((n) => n.split("|").slice(1).join("|")))]
      : [...new Set(F.jrc.names.filter((n) => n.endsWith("/along") && n.startsWith(J[0] + "/")).map((n) => n.slice(J[0].length + 1, -6)))];
    const mine = srcs.filter((sname) => !/total/i.test(sname));   // every source the file attributes to this joint; together they sum to the total
    const src = mine.map((sname) => ({ n: jrfLabel(sname), col: jrfCol(sname), res: /reserve|non-muscle|intersegmental/i.test(sname), v: J.map((j) => (col(j, sname) || new Float64Array(N)).map((x) => x / bw)) }));
    jrf = { bw, src,
      total: J.map((j, k) => { const a = pipe ? null : at(F.jrc, `${j}/total_mag`) || at(F.jrc, `${j}/total_mag/along`); if (a) return a.map((x) => x / bw);
        if (!pipe) return null; const t = new Float64Array(N); for (const x of src) for (let i = 0; i < N; i++) t[i] += x.v[k][i] || 0; return t; }),
      invivo: ["hip", "knee", "ankle"].map((j) => (F.invivo && (!F.measuredSide || F.measuredSide === side) ? at(F.invivo, `${j}_measured_f_BW`) : null)) };
    // merge sources that share a label (e.g. the small deep rotators all go to "Other muscles")
    const by = new Map(); for (const sObj of jrf.src) { const o = by.get(sObj.n); if (!o) by.set(sObj.n, sObj); else o.v = o.v.map((arr, k) => arr.map((x, i) => x + sObj.v[k][i])); }
    jrf.src = [...by.values()].filter((sObj) => sObj.v.some((arr) => arr.some((x) => Math.abs(x) > 1e-6)));
    // the file lumps gastrocnemius and soleus as "Triceps surae": split it back. Soleus does not cross the knee, so the knee part is all
    // gastrocnemius; elsewhere it is shared by the two muscles' SO forces at each frame.
    const ts = jrf.src.find((x) => x.n === "Triceps surae");
    if (ts) {
      const sumF = (re) => { const out = new Float64Array(N); if (F.force) for (const m of F.force.names) if (re.test(m) && m.endsWith("_" + side)) { const a = at(F.force, m); for (let i = 0; i < N; i++) out[i] += a[i] || 0; } return out; };
      const fg = sumF(/^(gas|lat_gas|med_gas)/), fsol = sumF(/^soleus/);
      const share = Array.from(fg, (g, i) => (g + fsol[i] > 1e-9 ? g / (g + fsol[i]) : 0.5));
      const gas = { n: GROUPS[8][0], col: GROUPS[8][2], v: ts.v.map((arr, k) => arr.map((x, i) => (k === 1 ? x : x * share[i]))) };
      const sol = { n: GROUPS[9][0], col: GROUPS[9][2], v: ts.v.map((arr, k) => arr.map((x, i) => (k === 1 ? 0 : x * (1 - share[i])))) };
      jrf.src.splice(jrf.src.indexOf(ts), 1, gas, sol);
    }
  }
  return { t, N, ang, mom, res, G, stick, stick2, grf, side, actM, emg, jrf };
}

// ---------- UI ----------
export function initVisualise({ host, tr }) {
  const S = { src: "so", crop: null, view: "mom", speed: 0.25, emgFile: "", emgMap: {}, E: null, mode: "session", side: "r", fr: 0, play: false, files: null, sess: null, iter: "", trial: "", cycle: "", M: null, err: "" };
  const hide = new Set(), hideA = new Set(), css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "#888";
  const f = (x, n = 1) => (Number.isFinite(x) ? x.toFixed(n) : "–");
  let raf = 0, last = 0;
  const ROLES = [["ik", "vi_fIK"], ["id", "vi_fID"], ["force", "vi_fForce"], ["act", "vi_fAct"], ["mk", "vi_fMk"], ["grf", "vi_fGrf"], ["jra", "vi_fJra"], ["invivo", "vi_fInvivo"]];
  const MA = DOFS.flatMap((d, k) => ["r", "l"].map((sd) => [`ma_${d}_${sd}`, ["vi_fMAhip", "vi_fMAknee", "vi_fMAankle"][k], sd]));
  const single = {};                                   // role -> File (individual mode)
  const geomFiles = [];                                // individual mode: the model's Geometry .vtp files (3D view)
  let V3 = null, M3key = "", GEO = {};                 // 3D viewer, the model it shows, parsed meshes by file name
  const extras = [];                                   // individual mode: any other files (marker errors, other moment arms, forces...) for the plot below

  // session folder: index the picked files by their path inside the session
  function indexSession(list) {
    const byPath = new Map(); let root = null;
    for (const fl of list) { const p = (fl.webkitRelativePath || fl.name).replace(/\\/g, "/"); byPath.set(p, fl); }
    const iters = {}, exp = {};
    for (const p of byPath.keys()) {
      let m = p.match(/^(.*?)3_iterations\/([^/]+)\/([^/]+)\/external_biomechanics\/(?:joint_angles|ik)\.mot$/);
      if (m) { root = m[1]; (iters[m[2]] = iters[m[2]] || []).push(m[3]); }
      m = p.match(/^(.*?)2_experimental\/([^/]+)\//); if (m) exp[m[2]] = true;
    }
    const raw = {};                                   // no results yet: trials with markers only (2_experimental/<trial>/ or .c3d files)
    if (root == null) {
      for (const [p, fl] of byPath) { const m = p.match(/^(.*?)2_experimental\/([^/]+)\/marker_experimental\.trc$/); if (m) { if (root == null) root = m[1]; raw[m[2]] = { trc: fl, grf: byPath.get(`${m[1]}2_experimental/${m[2]}/grf.mot`) || null }; } }
      for (const [p, fl] of byPath) { const m = p.match(/^(.*?)(?:1_c3dfiles\/)?([^/]+)\.c3d$/i); if (m && !raw[m[2]]) { if (root == null) root = p.split("/")[0] + "/"; raw[m[2]] = { c3d: fl }; } }
      if (!Object.keys(raw).length) throw new Error(tr("vi_noSession"));
    }
    return { byPath, root: root || "", iters, raw };
  }
  const sessFile = (rel) => S.sess.byPath.get(S.sess.root + rel);
  const read = async (fl) => {                       // one unreadable file (changed or locked after picking, e.g. by cloud sync) must not sink the rest
    if (!fl) return null;
    try { return parseSto(await fl.text()); } catch (e) { (S.unread = S.unread || []).push(`${fl.webkitRelativePath || fl.name}: ${e.message}`); return null; }
  };
  const findIn = (dir, re) => { const pre = S.sess.root + dir; for (const [p, fl] of S.sess.byPath) if (p.startsWith(pre) && re.test(p.slice(pre.length))) return fl; return null; };
  const hasCeinms = () => !!(S.sess && S.iter && S.trial && findIn(`3_iterations/${S.iter}/${S.trial}/ceinms/`, /^CEINMS_forces\.sto$/));
  async function loadSession() {
    if (S.src === "ceinms" && !hasCeinms()) S.src = "so";
    const it = S.iter, tl = S.trial, b = `3_iterations/${it}/${tl}/`, side = S.side;
    const F = {
      ik: await read(sessFile(b + "external_biomechanics/joint_angles.mot") || sessFile(b + "external_biomechanics/ik.mot")), id: await read(sessFile(b + "external_biomechanics/inverse_dynamics.sto")),
      ...(S.src === "ceinms" ? {
        act: await read(findIn(b + "ceinms/", /^CEINMS_activations\.sto$/)), force: await read(findIn(b + "ceinms/", /^CEINMS_forces\.sto$/)),
        jrc: await read(sessFile(b + "joint_contact_forces/contributions_ceinms.sto") || sessFile(b + "joint_contact_forces/jra_ceinms_contrib.sto")) } : {
        act: await read(sessFile(b + "static_optimisation/StaticOptimization_activation.sto") || findIn(b + "static_optimisation/", /^[^/]*StaticOptimization_activation\.sto$/)),
        force: await read(sessFile(b + "static_optimisation/StaticOptimization_force.sto") || findIn(b + "static_optimisation/", /^[^/]*StaticOptimization_force\.sto$/)),
        jrc: await read(sessFile(b + "joint_contact_forces/contributions_so.sto") || sessFile(b + "joint_contact_forces/jra_so_contrib.sto")) }), invivo: await read(sessFile(`2_experimental/${tl}/invivo_jcf.mot`)),
      mk: await read(sessFile(b + "external_biomechanics/_ik_model_marker_locations.sto")), grf: await read(sessFile(`2_experimental/${tl}/grf.mot`)), ma: {},
    };
    for (const d of DOFS) F.ma[d] = await read(sessFile(`${b}muscle_analysis/_MuscleAnalysis_MomentArm_${d}_${side}.sto`));
    const sy = sessFile("session.yaml");
    const syText = sy ? await sy.text() : "";
    const bm = syText.match(/^body_mass:\s*['"]?([\d.]+)/m); F.bodyWeightN = bm ? +bm[1] * 9.81 : null;   // for contributions saved in N
    S.emgMap = parseEmgMap(syText);
    const ms = syText.match(/^measured_side:\s*['"]?([lr])/mi);       // instrumented-implant side; in vivo data belong to that leg only
    F.measuredSide = ms ? ms[1].toLowerCase() : null;
    const y = sessFile(`2_experimental/${tl}/movement_detection.yaml`);
    S.cycles = y ? parseCycles(await y.text()) : [];
    return F;
  }
  async function loadSingle() {
    const F = { ma: {} };
    for (const [k] of ROLES) F[k] = await read(single[k]);
    F.maMom = {};
    for (const d of DOFS) { const fl = single[`ma_${d}_${S.side}`]; F.ma[d] = await read(fl);   // moment arms of the side being shown
      F.maMom[d] = !!fl && /_Moment_/i.test(fl.name) && !/MomentArm/i.test(fl.name); }           // ...or muscle moments (N m), used as they are
    if (!F.ik) throw new Error(tr("vi_needIK"));
    return F;
  }
  async function refresh() {
    if (S.mode === "compare") { S.err = ""; render(); return; }
    const prevT = S.M ? S.M.t[Math.round(S.fr)] : NaN;
    S.err = ""; S.M = null; S.unread = [];
    try {
      const F = S.mode === "session" ? (S.sess && S.iter && S.trial ? await loadSession() : null) : await loadSingle();   // markers-only sessions: no model, see showRaw()
      if (F && !F.ik) throw new Error(tr("vi_needIK"));
      S.F = F; if (F) await prep3d();
      if (F) { const c = (S.cycles || []).find((x) => x.name === S.cycle); const tNow = prevT; S.M = buildModel(F, S.side, S.crop || (c ? [c.t0, c.t1] : null)); S.fr = 0;
        if (Number.isFinite(tNow)) { let b = 0; for (let i = 0; i < S.M.N; i++) if (Math.abs(S.M.t[i] - tNow) < Math.abs(S.M.t[b] - tNow)) b = i; S.fr = b; }   // stay at the same time when the side or iteration changes
        if (!extraFiles().includes(S.extra)) S.extra = ""; await loadExtra(); if (!extraFiles().includes(S.emgFile)) S.emgFile = ""; await loadEmg(); }
    } catch (e) { S.err = e.message || String(e); }
    if (S.M) loadSesData();
    if (S.unread.length) S.err = (S.err ? S.err + " · " : "") + tr("vi_unread") + " " + S.unread.join("; ");
    render();
  }

  function controls() {
    const fileIn = ([k, lab, sd]) => `<label class="phSl">${tr(lab)}${sd ? ` — ${tr(sd === "r" ? "vi_right" : "vi_left")}` : ""}<input type="file" accept=".mot,.sto,.txt" data-role="${k}"><small>${single[k] ? single[k].name : ""}</small></label>`;
    if (S.mode === "single") {                         // grouped like the pipeline: external biomechanics -> muscle analysis -> muscle forces -> joint loads
      const split = (lab) => { const t = tr(lab), m = t.match(/^(.*?)\s*\((.*)\)\s*$/); return m ? [m[1], m[2]] : [t, ""]; };
      const card = (k, lab, opts = {}) => { const [ttl, hint] = opts.title ? [opts.title, opts.hint || ""] : split(lab), fl = opts.files ? null : single[k], n = opts.files ? opts.files.length : 0, ok = opts.files ? n > 0 : !!fl;
        return `<label class="viCard${ok ? " ok" : ""}" data-card="${k}"><input type="file" ${opts.multi ? "multiple " : ""}accept="${opts.accept || ".mot,.sto,.txt"}" ${opts.attr || `data-role="${k}"`} hidden>
          <span class="viCardT">${ok ? "✓ " : ""}${ttl}</span><span class="viCardF">${ok ? (opts.files ? n + " " + (opts.unit || "files") : fl.name) : hint || tr("vi_dropOne")}</span>${ok && !opts.files ? `<a href="#" class="viCardX" data-unset="${k}" title="${tr("vi_cmpClear")}">✕</a>` : ""}</label>`; };
      const sec = (n, key, body, note) => `<section class="viSec"><h4>${n}. ${tr(key)}</h4>${note ? `<p class="sub">${tr(note)}</p>` : ""}<div class="viCards">${body}</div></section>`;
      const sd = S.side, maCards = DOFS.map((d, j) => card(`ma_${d}_${sd}`, "", { title: tr(["vi_hip", "vi_knee", "vi_ankle"][j]), hint: `_MuscleAnalysis_MomentArm_${d}_${sd}.sto` })).join("");
      const nSet = Object.values(single).filter(Boolean).length + geomFiles.length + extras.length;
      return `<div class="viDrop" data-dropall><b>${tr("vi_dropAll")}</b><span class="sub">${tr("vi_dropAllNote")}</span>${nSet ? `<a href="#" class="sub" data-unsetall>${tr("vi_cmpClear")}</a>` : ""}</div>
      <label class="phSl" style="max-width:220px">${tr("vi_side")}<select data-vs="side"><option value="r"${sd === "r" ? " selected" : ""}>${tr("vi_right")}</option><option value="l"${sd === "l" ? " selected" : ""}>${tr("vi_left")}</option></select></label>
      ${sec(1, "vi_secExt", card("ik", "vi_fIK") + card("grf", "vi_fGrf") + card("id", "vi_fID") + card("ikerr", "vi_fIkErr") + card("mk", "vi_fMk")
        + card("osim", "vi_f3dModel", { accept: ".osim", attr: "data-osim3d" }) + card("geom", "vi_f3dGeom", { accept: ".vtp", multi: true, attr: "data-geom3d", files: geomFiles, unit: ".vtp" }))}
      ${sec(2, "vi_secMA", maCards, "vi_secMANote")}
      ${sec(3, "vi_secForce", card("force", "vi_fForce") + card("act", "vi_fAct"))}
      ${sec(4, "vi_secJcf", card("jra", "vi_fJra") + card("invivo", "vi_fInvivo") + `<label class="viCard"><span class="viCardT">${tr("vi_bwN")}</span><input type="number" min="0" step="1" data-bwn value="${S.bwN || ""}" placeholder="${tr("vi_bwAuto")}" style="margin:4px 0 0"></label>`, "vi_secJcfNote")}
      ${sec(5, "vi_secMore", card("extras", "vi_fExtras", { title: tr("vi_secMore"), multi: true, attr: "data-extras", files: extras }))}`;
    }
    const it = S.sess ? Object.keys(S.sess.iters) : [], trials = S.sess && S.iter ? S.sess.iters[S.iter] || [] : [];
    const opt = (arr, v) => arr.map((a) => `<option value="${a}"${a === v ? " selected" : ""}>${a}</option>`).join("");
    return `<div class="phSl"><span>${tr("vi_pick")}</span><div class="row"><button type="button" class="ghost" data-pickdir style="width:auto">${tr("vi_chooseDir")}</button><span class="note">${S.dirName || tr("vi_noDir")}</span></div><input type="file" webkitdirectory directory multiple data-dir hidden></div>
      ${S.sess && !S.iter ? `<p class="note">${tr("vi_c3dOnly")}</p><div class="phCtl"><label class="phSl">${tr("vi_trial")}<select data-vs="trial">${opt(Object.keys(S.sess.raw).sort(), S.trial)}</select></label>
        <button type="button" data-rawview style="width:auto;align-self:flex-end">👁 ${tr("vi_showMarkers")}</button></div>` : ""}
      ${S.sess && S.iter ? `<div class="phCtl"><label class="phSl">${tr("vi_iter")}<select data-vs="iter">${opt(it, S.iter)}</select></label>
      <label class="phSl">${tr("vi_trial")}<select data-vs="trial">${opt(trials, S.trial)}</select></label>
      <label class="phSl">${tr("vi_cycle")}<select data-vs="cycle"><option value="">${tr("vi_whole")}</option>${(S.cycles || []).map((c) => `<option value="${c.name}"${c.name === S.cycle ? " selected" : ""}>${c.name} (${c.side || "?"}, ${f(c.t0, 2)}–${f(c.t1, 2)} s)</option>`).join("")}</select></label>
      <label class="phSl">${tr("vi_side")}<select data-vs="side"><option value="r"${S.side === "r" ? " selected" : ""}>${tr("vi_right")}</option><option value="l"${S.side === "l" ? " selected" : ""}>${tr("vi_left")}</option></select></label>
      ${hasCeinms() ? `<label class="phSl">${tr("vi_src")}<select data-vs="src"><option value="so"${S.src === "so" ? " selected" : ""}>${tr("vi_srcSo")}</option><option value="ceinms"${S.src === "ceinms" ? " selected" : ""}>CEINMS</option></select></label>` : ""}</div>` : ""}`;
  }
  const chip = (key, n, col, set, dash) => `<button type="button" class="ghost${set.has(n) ? " off" : ""}" data-${key}="${n}"><i style="background:${col}${dash ? ";height:2px" : ""}"></i>${n}</button>`;
  const legendT = () => !S.M ? "" : chip("mu", tr("vi_angle"), css("--accent"), hide) + chip("mu", tr("vi_idMom"), "#f4a261", hide).replace(`>${tr("vi_idMom")}<`, `>${S.view === "jrf" ? tr("vi_jrfTot") : tr("vi_idMom")}<`) + (S.view === "jrf" && S.M.jrf && S.M.jrf.invivo.some(Boolean) ? `<span class="note">- - ${tr("vi_invivo")}</span>` : "");
  const legendJ = () => !S.M ? "" : S.view === "jrf" && S.M.jrf ? S.M.jrf.src.map((x) => chip("mu", x.n, x.col, hide)).join("") + (S.M.G.some((g) => g.act) ? S.M.G.filter((g) => g.act && !S.M.jrf.src.some((x) => x.n === g.n)).map((g) => chip("mu", g.n, g.col, hide)).join("") : "") + `<span class="note">${tr("rm_legTap")}</span>` : [].concat(S.M.G.filter((g) => g.act || g.contrib.some((a) => a.some((v) => v))).map((g) => chip("mu", g.n, g.col, hide)))
    .concat(S.M.res.some(Boolean) ? [chip("mu", tr("vi_reserve"), RCOL, hide)] : []).join("") + `<span class="note">${tr("rm_legTap")}</span>`;
  const legendA = () => {
    if (!S.M || !S.X) return "";
    const names = [...GROUPS.map((g) => g[0]), tr("vi_cmpGRes"), tr("vi_cmpGOther")], gs = [...new Set(S.X.cols.map((c) => c.g))];
    return `<div style="width:100%;margin-bottom:4px"><b>${tr("vi_cmpCols")}</b> <a href="#" class="sub" data-maall="1">${tr("vi_all")}</a> · <a href="#" class="sub" data-maall="0">${tr("vi_none")}</a></div>`
      + gs.map((g) => `<div style="width:100%;display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin:2px 0"><span style="min-width:130px;font-size:12px"><b>${names[g] || ""}</b> <a href="#" class="sub" data-magrp="${g}:1">${tr("vi_all")}</a> · <a href="#" class="sub" data-magrp="${g}:0">${tr("vi_none")}</a></span>`
        + S.X.cols.filter((c) => c.g === g).map((c) => chip("ma", c.n, c.col, hideA)).join("") + "</div>").join("");
  };
  const singleFile = (r) => (r.startsWith("file:") ? Object.values(single).concat(extras).find((fl) => fl && "file:" + fl.name === r) : null);
  function extraFiles() {                             // every .sto/.mot of this trial in the chosen iteration (and its experimental folder)
    if (S.mode === "single") return [...new Set(Object.values(single).concat(extras).filter(Boolean).map((fl) => "file:" + fl.name))].sort();
    if (S.mode !== "session" || !S.sess) return [];
    const a = `3_iterations/${S.iter}/${S.trial}/`, b = `2_experimental/${S.trial}/`, out = [];
    for (const p of S.sess.byPath.keys()) { const r = p.slice(S.sess.root.length); if ((r.startsWith(a) || r.startsWith(b)) && /\.(sto|mot)$/i.test(r)) out.push(r); }
    return out.sort();
  }
  async function loadExtra() {
    const prev = S.X ? { names: new Set(S.X.cols.map((c) => c.n)), shown: new Set(S.X.cols.filter((c) => !hideA.has(c.n)).map((c) => c.n)) } : null;
    S.X = null; if (!S.extra || !S.M) return;
    try {
      const d = parseSto(await (S.mode === "single" ? singleFile(S.extra) : sessFile(S.extra)).text()), side = S.side, M = S.M;
      let names = d.names.filter((n) => n !== "time"); const sided = names.filter((n) => new RegExp(`_${side}($|_)`).test(n)); if (sided.length) names = sided;
      let cols = names.map((n) => ({ n, v: interp(M.t, d.cols.time, d.cols[n]) })).filter((c) => c.v.some(Number.isFinite));
      const rng = (v) => { let lo = Infinity, hi = -Infinity; for (const x of v) if (Number.isFinite(x)) { lo = Math.min(lo, x); hi = Math.max(hi, x); } return hi - lo; };
      cols.sort((x, y) => rng(y.v) - rng(x.v));
      hideA.clear();
      if (prev && prev.shown.size && cols.some((c) => prev.names.has(c.n))) { for (const c of cols) if (!prev.shown.has(c.n)) hideA.add(c.n); }   // another file with the same muscles: keep what was ticked
      else if (cols.length > 24) for (const c of cols.slice(24)) hideA.add(c.n);    // the 24 largest curves shown first; the rest one tap away
      const RES = GROUPS.length, OTH = GROUPS.length + 1;                      // groups: muscle groups, then reserves / residuals, then the rest
      for (const c of cols) { const b = c.n.replace(/_[lr]$/, ""), g = GROUPS.findIndex(([, re]) => re.test(b)); c.g = g >= 0 ? g : /reserve|_moment$|^pelvis_|residual|_grf_/i.test(c.n) ? RES : OTH; }
      cols.sort((x, y) => x.g - y.g || x.n.localeCompare(y.n));
      const inG = {}; for (const c of cols) { const k = (inG[c.g] = (inG[c.g] || 0) + 1) - 1, base = c.g < GROUPS.length ? GROUPS[c.g][2] : null;
        c.col = base ? shade(base, k) : `hsl(${(k * 137.5) % 360}, ${c.g === RES ? 25 : 60}%, ${c.g === RES ? 65 : 60}%)`; }
      S.X = { cols, name: S.extra.replace(/^file:/, "").split("/").pop() };
    } catch (e) { S.err = e.message; }
  }
  /** Markers-only session: the trial's markers in 3D with its vertical GRF, read from 2_experimental or converted from the .c3d here. */
  async function showRaw(trial) {
    const [{ viewTrc, parseTrc, parseGrfMot }, c3dx] = await Promise.all([import("./trcview.js"), import("./c3dexport.js")]);
    const trials = Object.keys(S.sess.raw).sort();
    for (let cur = trial; cur;) {
      const r = S.sess.raw[cur]; let trc = null, grf = null;
      try {
        if (r.trc) { trc = await r.trc.text(); grf = r.grf ? await r.grf.text() : null; }
        else { const out = c3dx.c3dToOpenSim(await r.c3d.arrayBuffer(), r.c3d.name, { lab: S.lab || "auto" }); trc = out["marker_experimental.trc"]; grf = out["grf.mot"] || null; }
        let g = null; try { if (grf) g = parseGrfMot(grf); } catch { /* markers only */ }
        const LAB = ["zup", "zup_y", "zup_-x", "zup_-y", "yup", "yup_z", "yup_-x", "auto"];
        const res = await viewTrc(tr, parseTrc(trc), [NaN, NaN], g, { trials, trial: cur, viewOnly: true, title: `👁 ${cur}`,
          labAxes: r.c3d ? { label: tr("sim_s0lab"), note: tr("sim_s0labNote"), value: S.lab || "auto", options: LAB.map((k) => [k, tr("sim_lab_" + k)]) } : null });
        if (res && res.relabel) S.lab = res.relabel;
        cur = res ? res.switchTo : null; if (cur) S.trial = cur;
      } catch (e) { S.err = `${cur}: ${e.message || e}`; render(); return; }
    }
    render();
  }
  // ---------- Compare files: any .mot / .sto files; one small plot per column, one line per file that has it ----------
  const CMP = { files: [], filter: "", off: new Set() }, CMPCOL = ["#4ab3a6", "#f4a261", "#e76f51", "#8e7cc3", "#e9c46a", "#48cae4", "#90be6d", "#f28482", "#adb5bd", "#c77dff"];
  function parseCsv(text) {                         // header row; column "time" (or the first column) is the x axis
    const L = text.split(/\r?\n/).filter((l) => l.trim()), sep = [",", ";", "\t"].sort((a, b) => L[0].split(b).length - L[0].split(a).length)[0];
    const head = L[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, "")), rows = L.slice(1).map((l) => l.split(sep).map((v) => parseFloat(v.replace(",", "."))));
    let ti = head.findIndex((h) => /^time$/i.test(h) || /^time\b|\(s\)$/i.test(h)); if (ti < 0) ti = 0;
    const cols = {}, names = [];
    head.forEach((h, j) => { const a = Float64Array.from(rows, (r) => r[j]); if (j === ti) cols.time = a; else if (a.some(Number.isFinite)) { const n = cols[h] ? `${h}_${j}` : h; cols[n] = a; names.push(n); } });
    if (!cols.time) throw new Error("no numeric columns");
    return { names: ["time", ...names], cols };
  }
  function parseOsim(text) {                          // a model -> categorical "columns": muscle parameters (x = muscle) and body masses (x = body)
    const doc = new DOMParser().parseFromString(text, "application/xml"), cols = {}, names = [];
    const num = (el, tag) => { const c = [...el.children].find((x) => x.tagName === tag); return c ? parseFloat(c.textContent) : NaN; };
    const muscles = [...doc.getElementsByTagName("*")].filter((el) => /Muscle$/.test(el.tagName) && el.getAttribute("name") && [...el.children].some((c) => c.tagName === "max_isometric_force"));
    for (const [tag, lab] of [["max_isometric_force", "muscles: max isometric force (N)"], ["optimal_fiber_length", "muscles: optimal fibre length (m)"], ["tendon_slack_length", "muscles: tendon slack length (m)"], ["pennation_angle_at_optimal", "muscles: pennation angle (rad)"]]) {
      const x = muscles.map((m) => m.getAttribute("name")), v = Float64Array.from(muscles, (m) => num(m, tag));
      if (v.some(Number.isFinite)) { cols[lab] = { x, v }; names.push(lab); }
    }
    const bodies = [...doc.getElementsByTagName("Body")].filter((b) => b.getAttribute("name"));
    if (bodies.length) { cols["bodies: mass (kg)"] = { x: bodies.map((b) => b.getAttribute("name")), v: Float64Array.from(bodies, (b) => num(b, "mass")) }; names.push("bodies: mass (kg)"); }
    if (!names.length) throw new Error("no muscles or bodies found");
    return { names, cols, cat: true };
  }
  async function addCompareFiles(list) {
    for (const fl of list) {
      try {
        const txt = await fl.text(), ext = (fl.name.match(/\.(\w+)$/) || [])[1]?.toLowerCase();
        const d = ext === "osim" ? parseOsim(txt) : ext === "csv" ? parseCsv(txt) : parseSto(txt);
        if (!d.cat && !d.cols.time) throw new Error("no time column");
        CMP.files.push({ name: fl.name, d, col: CMPCOL[CMP.files.length % CMPCOL.length] }); }
      catch (e) { S.err = `${fl.name}: ${e.message}`; }
    }
    render();
  }
  // column groups: muscles first, then reserves / residual actuators, then everything else (GRF, ...)
  const cmpGroup = (n) => /^(act_|reserve_|res_)|_reserve$|^[FM][XYZ]$|^(residual|pelvis_t[xyz]_res)/i.test(n) ? 1
    : /grf|ground_|_F[xyz]$|_p[xyz]$|_T[xyz]$|^time$/i.test(n) ? 2 : 0;
  const CMPGROUPS = ["vi_cmpGMus", "vi_cmpGRes", "vi_cmpGOther"];
  function allCompareColumns() {
    const seen = new Map();
    for (const F of CMP.files) for (const n of F.d.names) if (n !== "time" && !seen.has(n)) seen.set(n, seen.size);
    return [...seen.keys()].sort((a, b) => cmpGroup(a) - cmpGroup(b) || seen.get(a) - seen.get(b));
  }
  function compareColumns() {
    const q = CMP.filter.trim().toLowerCase();
    return allCompareColumns().filter((n) => !CMP.off.has(n) && (!q || q.split(/\s+/).every((w) => n.toLowerCase().includes(w))));
  }
  function columnList() {                             // scrollable tick list, by group, with all / none per group
    const all = allCompareColumns(); if (!all.length) return "";
    const esc = (x) => String(x).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
    return `<details class="viCmpCols" open style="margin-top:6px"><summary class="sub" style="cursor:pointer">${tr("vi_cmpCols")} (${all.length - [...CMP.off].filter((n) => all.includes(n)).length}/${all.length})</summary>
      <div style="max-height:220px;overflow:auto;border:1px solid var(--line,#333);border-radius:8px;padding:6px 10px;margin-top:4px;columns:220px">
      ${CMPGROUPS.map((key, gi) => { const g = all.filter((n) => cmpGroup(n) === gi); if (!g.length) return "";
        return `<div style="break-inside:avoid;margin-bottom:6px"><b class="sub">${tr(key)}</b> <a href="#" data-cmpgrp="${gi}:1" class="sub">${tr("sim_all")}</a> · <a href="#" data-cmpgrp="${gi}:0" class="sub">${tr("sim_none")}</a>
          ${g.map((n) => `<label style="display:block;font-size:12px;white-space:nowrap"><input type="checkbox" data-cmpcol="${esc(n)}"${CMP.off.has(n) ? "" : " checked"} style="width:auto;margin:0 6px 0 0">${esc(n)}</label>`).join("")}</div>`; }).join("")}
      </div></details>`;
  }
  function renderCompare() {
    const cols = compareColumns(), shown = cols.slice(0, 120);
    host.innerHTML = `<div class="rmWrap" style="display:block"><div class="rmSide" style="max-width:none">
      <div class="chips phTabs"><button type="button" class="ghost" data-mode="session">${tr("vi_tSession")}</button><button type="button" class="ghost" data-mode="single">${tr("vi_tSingle")}</button><button type="button" class="ghost on" data-mode="compare">${tr("vi_tCompare")}</button></div>
      <p class="note">${tr("vi_cmpNote")}</p>
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center"><button type="button" class="ghost" data-cmppick style="width:auto">${tr("vi_cmpAdd")}</button><span class="sub">${tr("vi_cmpDrop")}</span><input type="file" multiple accept=".mot,.sto,.txt,.csv,.osim" data-cmpfiles hidden>
        ${CMP.files.length ? `<button type="button" class="ghost" data-cmpclear style="width:auto">${tr("vi_cmpClear")}</button>` : ""}
        <input type="search" data-cmpfilter value="${CMP.filter.replace(/"/g, "&quot;")}" placeholder="${tr("vi_cmpFilter")}" style="flex:1;min-width:180px"></div>
      <div class="rmLeg">${CMP.files.map((F, k) => `<span class="ghost" style="display:inline-flex;gap:6px;align-items:center;margin:2px 8px 2px 0"><i style="display:inline-block;width:14px;height:3px;background:${F.col}"></i>${F.name} <a href="#" data-cmprm="${k}">✕</a></span>`).join("")}</div>
      ${S.err ? `<p class="warn">${S.err}</p>` : ""}
      ${columnList()}
      ${CMP.files.length ? `<p class="sub">${tr("vi_cmpCount", { n: cols.length, m: shown.length })}</p>` : ""}</div>
      <div class="viCmpGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:8px;margin-top:8px">
        ${shown.map((n, i) => `<canvas class="phCv" data-cmpcv="${i}" style="width:100%;height:170px"></canvas>`).join("")}</div></div>`;
    requestAnimationFrame(() => drawCompare(shown));
  }
  function drawCompare(cols) {
    cols.forEach((name, i) => {
      const cv = host.querySelector(`[data-cmpcv="${i}"]`); if (!cv) return;
      const [c, W, H] = fit(cv); cv._cmp = true;
      if (CMP.files.some((F) => F.d.cat && F.d.cols[name])) { drawCat(cv, name); return; }
      const ser = CMP.files.filter((F) => !F.d.cat && F.d.cols[name]).map((F) => ({ n: F.name, col: F.col, t: F.d.cols.time, v: F.d.cols[name] }));
      let t0 = Infinity, t1 = -Infinity, lo = Infinity, hi = -Infinity;
      for (const q of ser) for (let k = 0; k < q.t.length; k++) { const v = q.v[k]; if (!Number.isFinite(v)) continue; t0 = Math.min(t0, q.t[k]); t1 = Math.max(t1, q.t[k]); lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (!Number.isFinite(lo)) return; if (hi - lo < 1e-9) { hi += 1; lo -= 1; } const pad = (hi - lo) * 0.08; lo -= pad; hi += pad; if (t1 <= t0) t1 = t0 + 1;
      const x0 = 46, y0 = 20, w = W - 54, h = H - 38, X = (t) => x0 + w * (t - t0) / (t1 - t0), Y = (v) => y0 + h - h * (v - lo) / (hi - lo);
      c.fillStyle = css("--card"); c.fillRect(x0, y0, w, h); c.strokeStyle = css("--line"); c.strokeRect(x0, y0, w, h);
      if (lo < 0 && hi > 0) { c.beginPath(); c.moveTo(x0, Y(0)); c.lineTo(x0 + w, Y(0)); c.stroke(); }
      c.font = "bold 12px system-ui"; c.fillStyle = css("--ink"); c.fillText(name, x0, 14);
      c.font = "10px system-ui"; c.fillStyle = css("--muted");
      for (const v of [hi, lo]) { const s2 = f(v, Math.abs(hi - lo) < 5 ? 2 : 0); c.fillText(s2, x0 - c.measureText(s2).width - 4, Y(v) + 4); }
      c.fillText(`${f(t0, 2)} s`, x0, H - 4); const te = `${f(t1, 2)} s`; c.fillText(te, x0 + w - c.measureText(te).width, H - 4);
      for (const q of ser) { c.strokeStyle = q.col; c.lineWidth = 1.8; c.beginPath(); let pen = false;
        for (let k = 0; k < q.t.length; k++) { const v = q.v[k]; if (!Number.isFinite(v)) { pen = false; continue; } pen ? c.lineTo(X(q.t[k]), Y(v)) : c.moveTo(X(q.t[k]), Y(v)); pen = true; } c.stroke(); }
      cv._hits = [{ x0, y0, w, h, cmp: true, t0, t1, title: name, ser }];
    });
  }
  function drawCat(cv, name) {                       // models: x = muscle / body name (union over the files), one line + dots per model
    const [c, W, H] = fit(cv), files = CMP.files.filter((F) => F.d.cat && F.d.cols[name]), cats = [];
    for (const F of files) for (const x of F.d.cols[name].x) if (!cats.includes(x)) cats.push(x);
    const ser = files.map((F) => { const m = new Map(F.d.cols[name].x.map((x, k) => [x, F.d.cols[name].v[k]])); return { n: F.name, col: F.col, v: Float64Array.from(cats, (x) => (m.has(x) ? m.get(x) : NaN)) }; });
    let lo = Infinity, hi = -Infinity; for (const q of ser) for (const v of q.v) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (!Number.isFinite(lo)) return; lo = Math.min(lo, 0); if (hi - lo < 1e-9) hi = lo + 1; hi += (hi - lo) * 0.08;
    const x0 = 46, y0 = 20, w = W - 54, h = H - 38, N = cats.length, X = (i) => x0 + w * (N > 1 ? i / (N - 1) : 0.5), Y = (v) => y0 + h - h * (v - lo) / (hi - lo);
    c.fillStyle = css("--card"); c.fillRect(x0, y0, w, h); c.strokeStyle = css("--line"); c.strokeRect(x0, y0, w, h);
    c.font = "bold 12px system-ui"; c.fillStyle = css("--ink"); c.fillText(name, x0, 14);
    c.font = "10px system-ui"; c.fillStyle = css("--muted");
    for (const v of [hi, lo]) { const s2 = f(v, Math.abs(hi - lo) < 5 ? 3 : 0); c.fillText(s2, x0 - c.measureText(s2).width - 4, Y(v) + 4); }
    c.fillText(`${N} ${N === 1 ? "item" : "items"} · hover for names`, x0, H - 4);
    for (const q of ser) { c.strokeStyle = q.col; c.fillStyle = q.col; c.lineWidth = 1.2; c.globalAlpha = 0.7; c.beginPath(); let pen = false;
      q.v.forEach((v, i) => { if (!Number.isFinite(v)) { pen = false; return; } pen ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v)); pen = true; }); c.stroke(); c.globalAlpha = 1;
      q.v.forEach((v, i) => { if (Number.isFinite(v)) { c.beginPath(); c.arc(X(i), Y(v), 2.5, 0, 7); c.fill(); } }); }
    cv._cmp = true; cv._hits = [{ x0, y0, w, h, cat: true, cats, title: name, ser }];
  }
  // BioScout session tab: below the angle / moment plots, the trial's contact forces, muscle dynamics and
  // ligament dynamics -- the quantities of bioscout's summary page, computed by its own summaryData()
  // (summaryhtml.js, via summarysrc.js) from the trial's result files and drawn here on the trial's time axis.
  const SD = { key: "", D: null, err: "", busy: false };
  const JCOL = ["#e76f51", "#4ab3a6", "#8e7cc3", "#e9c46a", "#48cae4"], MCOL = ["#4ab3a6", "#f4a261", "#e76f51", "#8e7cc3", "#e9c46a", "#48cae4", "#90be6d", "#f28482", "#adb5bd", "#c77dff", "#ff70a6", "#70d6ff"];
  async function loadSesData() {
    if (S.mode !== "session" || !S.sess || !S.iter || !S.trial) { SD.key = ""; SD.D = null; return; }
    const key = `${S.dirName}|${S.iter}|${S.trial}`; if (SD.key === key) return;
    SD.key = key; SD.D = null; SD.err = ""; SD.busy = true;
    try {
      const [{ trialFiles }, { summaryModule }] = await Promise.all([import("./sessionsummary.js"), import("./summarysrc.js")]);
      const [T, mod] = await Promise.all([trialFiles(S.sess.byPath, S.sess.root, S.iter, S.trial), summaryModule()]);
      if (SD.key !== key) return;
      SD.D = mod.summaryData(T.files, { mass: T.mass, emgMap: T.emgMap, measuredSide: T.side, emgQuality: T.emgQuality });
    } catch (e) { if (SD.key === key) SD.err = e.message || String(e); }
    if (SD.key === key) { SD.busy = false; if (S.M) render(); }
  }
  const sdSide = () => SD.D && SD.D.sides && SD.D.sides[S.side];
  const sdMethod = () => { const m = SD.D ? Object.entries(SD.D.methods).filter(([, v]) => v.ok).map(([k]) => k) : []; return m.includes(S.src) ? S.src : m[0] || "so"; };
  const onM = (y) => (y && SD.D ? interp(S.M.t, SD.D.t, Float64Array.from(y, (v) => (v == null ? NaN : v))) : null);
  function sesHtml() {
    if (S.mode !== "session" || !S.sess || !S.iter) return "";
    if (SD.busy || (!SD.D && !SD.err)) return `<p class="note" style="margin-top:10px">${tr("vi_sumRead")}</p>`;
    if (SD.err) return `<p class="warn">${tr("vi_sumFail")} ${SD.err.replace(/</g, "&lt;")}</p>`;
    const sd = sdSide(); if (!sd) return "";
    const nM = (sd.muscles || []).length, lig = (sd.ligaments || []).length || Object.keys(sd.ligMoments || {}).length;
    const me = sdMethod(), ml = (SD.D.methods[me] || {}).label || me;
    return `<h4 style="margin:16px 0 4px">${tr("vi_sJcf")}</h4><canvas class="phCv" id="viCvJcf" style="height:250px"></canvas>
      ${nM ? `<h4 style="margin:16px 0 4px">${tr("vi_sMus")} <span class="note">(${ml} · ${tr("vi_sMusCols")})</span></h4><canvas class="phCv" id="viCvMus" style="height:${nM * 120 + 20}px"></canvas>` : ""}
      ${lig ? `<h4 style="margin:16px 0 4px">${tr("vi_sLig")}</h4><canvas class="phCv" id="viCvLig" style="height:${(sd.ligaments || []).length && Object.keys(sd.ligMoments || {}).length ? 440 : 220}px"></canvas>` : ""}`;
  }
  function drawSes() {
    const sd = sdSide(), M = S.M; if (!sd || !M) return;
    const fr = Math.round(S.fr), N = M.N, gap = 10;
    const grid = (cv, rows, cols, fn) => { const [c, W, H] = fit(cv), px = 44, pw = (W - 2 * px - (cols - 1) * gap) / cols, ph = (H - 20 - (rows - 1) * 6) / rows;
      for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) fn(c, px + k * (pw + gap), 2 + r * (ph + 6), pw, ph, r, k);
      c.font = "13px system-ui"; c.fillStyle = css("--muted"); c.fillText(`${f(M.t[0], 2)} s`, px, H - 3); const te = `${f(M.t[N - 1], 2)} s`; c.fillText(te, W - px - c.measureText(te).width, H - 3); };
    // contact force per joint: every solver of the run, dashed = in vivo (measured side)
    const cJ = host.querySelector("#viCvJcf");
    if (cJ) { const J = ["hip", "knee", "ankle"], ms = Object.entries(SD.D.methods).filter(([, v]) => v.ok), unit = SD.D.mass ? "BW" : "N";
      grid(cJ, 1, 3, (c, x, y, w, h, r, k) => { const o = sd.joints[J[k]] || {}, ser = [];
        ms.forEach(([key, v], i) => { const y2 = o.m && o.m[key] && o.m[key].jcf; if (y2) ser.push({ v: onM(y2), col: JCOL[i % JCOL.length], lw: 2.5, n: `${v.label} (${unit})` }); });
        const iv = SD.D.invivo && SD.D.invivo.joints[J[k]];
        if (iv && (!SD.D.invivo.side || SD.D.invivo.side === S.side)) ser.push({ v: interp(M.t, Float64Array.from(iv.t), Float64Array.from(iv.y)), col: css("--ink"), lw: 2, dash: true, n: `${tr("vi_invivo")} (${unit})` });
        panel(c, x, y, w, h, tr(["vi_hip", "vi_knee", "vi_ankle"][k]), ser.length ? { lab: unit, s: ser } : null, null, fr, null, N); }); }
    // muscle dynamics: one row per muscle -- activation (+ EMG envelope), normalised fibre length (+ velocity), force
    const cM = host.querySelector("#viCvMus"), me = sdMethod();
    if (cM) { const mus = sd.muscles;
      grid(cM, mus.length, 3, (c, x, y, w, h, r, k) => { const m = mus[r];
        if (k === 0) { const s1 = []; if (m.act[me]) s1.push({ v: onM(m.act[me]), col: "#4ab3a6", lw: 2, n: tr("vi_sAct") }); if (m.emg) s1.push({ v: onM(m.emg), col: css("--ink"), lw: 1.5, dash: true, n: `EMG ${m.channel || ""}${m.quality ? " (" + m.quality + ")" : ""}` });
          panel(c, x, y, w, h, m.name, s1.length ? { lab: tr("vi_sAct"), s: s1 } : null, null, fr, null, N); }
        else if (k === 1) panel(c, x, y, w, h, "", m.nfl ? { lab: "l/l₀", s: [{ v: onM(m.nfl), col: "#e9c46a", lw: 2, n: tr("vi_sNfl") }] } : null, m.vel ? { lab: "l₀/s", s: [{ v: onM(m.vel), col: "#8e7cc3", lw: 1.5, n: tr("vi_sVel") }] } : null, fr, null, N);
        else { const s1 = []; if (m.force[me]) s1.push({ v: onM(m.force[me]), col: "#e76f51", lw: 2, n: tr("vi_sForce") + " (N)" }); if (m.passive[me]) s1.push({ v: onM(m.passive[me]), col: "#f4a261", lw: 1.5, dash: true, n: tr("vi_sPassive") + " (N)" });
          panel(c, x, y, w, h, "", s1.length ? { lab: "N", s: s1 } : null, null, fr, null, N); } }); }
    // ligaments: force and strain of each, then their total moment about the hip DoFs
    const cL = host.querySelector("#viCvLig");
    if (cL) { const L = sd.ligaments || [], LM = Object.entries(sd.ligMoments || {}), rows = (L.length ? 1 : 0) + (LM.length ? 1 : 0);
      grid(cL, rows, Math.max(L.length ? 2 : 0, LM.length), (c, x, y, w, h, r, k) => {
        if (L.length && r === 0) { if (k > 1) return; const key = k ? "strain" : "force";
          panel(c, x, y, w, h, k ? tr("vi_sStrain") : tr("vi_sForce") + " (N)", { lab: k ? "" : "N", s: L.filter((l) => l[key]).map((l, i) => ({ v: onM(k ? l[key].map((v) => 100 * v) : l[key]), col: MCOL[i % MCOL.length], lw: 2, n: l.name + (k ? " (%)" : " (N)") })) }, null, fr, null, N); return; }
        if (!LM[k]) return; panel(c, x, y, w, h, LM[k][0].replace(/_/g, " "), { lab: "N·m", s: [{ v: onM(LM[k][1]), col: "#00897b", lw: 2, n: LM[k][0] + " (N·m)" }] }, null, fr, null, N); }); }
  }
  function render() {
    if (S.mode === "compare") { renderCompare(); return; }
    const ex = extraFiles(), act = "static_optimisation/StaticOptimization_activation.sto";
    /* Version 3 (Bas, build 296): the .osim model moving in the 3D view is the stage on the left; the small
     * stick figure above the plots is no longer drawn when the model is there. */
    const stage = document.body.classList.contains("v3") && S.m3;
    const view3d = S.m3 ? `<div class="vi3d${stage ? " viStage" : ""}"${stage ? "" : ` style="position:relative;height:380px;border-radius:12px;overflow:hidden;margin:6px 0"`}><div id="vi3dHost" style="position:absolute;inset:0"></div><span class="note" style="position:absolute;left:10px;bottom:6px;pointer-events:none">${tr("vi_3dNote")}${S.m3.noGeo ? " · " + tr("vi_3dNoGeom") : ""}</span></div>` : "";
    host.innerHTML = `<div class="rmWrap">${stage ? view3d : ""}<div class="rmSide">
      <div class="chips phTabs"><button type="button" class="ghost${S.mode === "session" ? " on" : ""}" data-mode="session">${tr("vi_tSession")}</button><button type="button" class="ghost${S.mode === "single" ? " on" : ""}" data-mode="single">${tr("vi_tSingle")}</button><button type="button" class="ghost${S.mode === "compare" ? " on" : ""}" data-mode="compare">${tr("vi_tCompare")}</button></div>
      ${controls()}${S.err ? `<p class="warn">${S.err}</p>` : ""}<p data-secinfo hidden>${tr("vi_note")}</p></div>
      ${S.M ? `<div class="rmMain">
      <div class="row bfbRow viBar"><button type="button" id="viPlay" style="width:auto">${tr(S.play ? "ph_pause" : "ph_play")}</button>
        <div class="viSpeed" title="${tr("vi_speed")}"><button type="button" class="ghost" data-sp="-1" aria-label="slower">−</button><b data-spv>${S.speed}×</b><button type="button" class="ghost" data-sp="1" aria-label="faster">+</button></div>
        <div class="phSl" style="flex:1"><span>${tr("vi_time")} <b data-vv>${f(S.M.t[Math.round(S.fr)], 3)} s</b></span><div class="viStep"><button type="button" class="ghost" data-step="-1" aria-label="previous frame">◀</button><input type="range" min="0" max="${S.M.N - 1}" step="1" value="${Math.round(S.fr)}" data-vfr><button type="button" class="ghost" data-step="1" aria-label="next frame">▶</button></div></div></div>
      <div class="viCrop"><span>${tr("vi_crop")}</span><input type="number" step="0.001" data-c0 value="${f(S.M.t[0], 3)}"><span>–</span><input type="number" step="0.001" data-c1 value="${f(S.M.t[S.M.N - 1], 3)}"><span>s</span>
        <button type="button" class="ghost" data-cset="0">${tr("vi_cStart")}</button><button type="button" class="ghost" data-cset="1">${tr("vi_cEnd")}</button>
        ${S.crop ? `<button type="button" class="ghost" data-creset>${tr("vi_cReset")}</button>` : ""}
        ${S.mode === "session" ? `<button type="button" data-csave>${tr("vi_cSave")}</button>` : ""}<span class="note" data-cmsg></span></div>
      ${stage ? "" : view3d}
      <div class="viAWrap"><canvas class="phCv viCvA" id="viCvA"></canvas><div class="viViews" id="viViews"><button type="button" class="ghost${S.view === "mom" ? " on" : ""}" data-view="mom">${tr("vi_vMom")}</button><button type="button" class="ghost${S.view === "jrf" ? " on" : ""}" data-view="jrf"${S.M.jrf ? "" : " disabled title=\"" + tr("vi_noJrf") + "\""}>${tr("vi_vJrf")}</button>${S.mode === "session" && hasCeinms() ? `<span style="width:12px"></span><button type="button" class="ghost${S.src === "so" ? " on" : ""}" data-src="so">SO</button><button type="button" class="ghost${S.src === "ceinms" ? " on" : ""}" data-src="ceinms">CEINMS</button>` : ""}</div></div><div class="rmLeg">${legendT()}</div>${(() => { const h = sesHtml(); return h ? `<div class="viSes">${h}</div>` : ""; })()}
      <div class="viSelRow"><select data-extra class="viTitleSel"><option value="">${tr("vi_actDefault")}</option>${ex.filter((r) => !r.endsWith(act)).map((r) => `<option value="${r}"${r === S.extra ? " selected" : ""}>${r.replace(/^file:/, "").replace(/^3_iterations\/[^/]+\/[^/]+\//, "").replace(/^2_experimental\/[^/]+\//, "exp / ")}</option>`).join("")}</select>${!S.extra && S.mode === "session" ? `<select data-emg class="viTitleSel" style="margin-left:8px"><option value="">${tr("vi_noEmg")}</option>${ex.filter((r) => r.startsWith(`2_experimental/${S.trial}/`)).sort((a, b) => (/emg/i.test(b) ? 1 : 0) - (/emg/i.test(a) ? 1 : 0)).map((r) => `<option value="${r}"${r === S.emgFile ? " selected" : ""}>${tr("vi_emgVs")} ${r.split("/").pop()}</option>`).join("")}</select>` : ""}</div>
      <canvas class="phCv viCvB" id="viCvB"></canvas>${S.X ? `<div class="rmLeg">${legendA()}</div>` : ""}<div class="rmLeg">${legendJ()}</div>${S.mode === "single" && S.F && S.F.jra ? `<h4 style="margin:14px 0 4px">${tr("vi_jcfTitle")}</h4><canvas class="phCv" id="viCvJ" style="height:max(260px, 32vh)"></canvas>` : ""}</div>` : ""}</div>`;
    const h3 = host.querySelector("#vi3dHost"); if (h3 && V3) { h3.appendChild(V3.el); if (stage && V3.r) V3.r.setClearColor(0x0b1716); V3.resize(); }
    draw();
  }
  function fit(cv) {
    const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1, w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const c = cv.getContext("2d"); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, r.width, r.height); cv._hits = []; return [c, r.width, r.height];
  }
  function axes(c, x0, y0, w, h, ser, side) {
    let lo = Infinity, hi = -Infinity; for (const s of ser) for (const v of s.v) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (!Number.isFinite(lo)) { lo = -1; hi = 1; }
    lo = Math.min(lo, 0); hi = Math.max(hi, 0); if (hi - lo < 1e-6) hi = lo + 1; const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    const Y = (v) => y0 + h - h * (v - lo) / (hi - lo);
    c.font = "13px system-ui"; c.fillStyle = ser[0].col || css("--muted");
    for (const v of [hi, (hi + lo) / 2, lo]) { const t = f(v, Math.abs(hi - lo) < 5 ? 1 : 0), tw = c.measureText(t).width; c.fillText(t, side < 0 ? x0 - tw - 4 : x0 + w + 4, Math.min(y0 + h, Math.max(y0 + 12, Y(v) + 5))); }
    return Y;
  }
  function panel(c, x0, y0, w, h, title, L, R, fr, stack, N) {
    const line = css("--line"), X = (i) => x0 + w * i / (N - 1);
    c.fillStyle = css("--card"); c.fillRect(x0, y0, w, h); c.strokeStyle = line; c.lineWidth = 1; c.strokeRect(x0, y0, w, h);
    for (let g = 1; g < 4; g++) { c.globalAlpha = 0.35; c.beginPath(); c.moveTo(x0 + w * g / 4, y0); c.lineTo(x0 + w * g / 4, y0 + h); c.stroke(); c.globalAlpha = 1; }
    const draw1 = (ser, Y) => { c.beginPath(); c.moveTo(x0, Y(0)); c.lineTo(x0 + w, Y(0)); c.strokeStyle = line; c.stroke();
      for (const s of ser) { if (s.hide) continue; c.setLineDash(s.dash ? [6, 4] : []); c.strokeStyle = s.col; c.lineWidth = s.lw || 2.5; c.beginPath(); let pen = false;
        s.v.forEach((v, i) => { if (!Number.isFinite(v)) { pen = false; return; } pen ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v)); pen = true; }); c.stroke(); }
      c.setLineDash([]); };
    if (L && L.s.length) draw1(L.s, axes(c, x0, y0, w, h, L.s, -1));
    if (R && R.s.length) {
      const Y = axes(c, x0, y0, w, h, R.s, 1);
      if (stack) { const up = new Array(N).fill(0), dn = new Array(N).fill(0);
        for (const it of stack) for (const sg of [1, -1]) { const base = sg > 0 ? up : dn, top = Array.from(it.v, (v, i) => base[i] + (sg > 0 ? Math.max(v || 0, 0) : Math.min(v || 0, 0)));
          if (top.every((v, i) => Math.abs(v - base[i]) < 1e-9)) continue;
          c.fillStyle = it.col; c.globalAlpha = it.res ? 0.45 : 0.8; c.beginPath(); top.forEach((v, i) => (i ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v))));
          for (let i = N - 1; i >= 0; i--) c.lineTo(X(i), Y(base[i])); c.closePath(); c.fill(); c.globalAlpha = 1; for (let i = 0; i < N; i++) base[i] = top[i]; } }
      draw1(R.s, Y);
    }
    c.strokeStyle = "#e76f51"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(X(fr), y0); c.lineTo(X(fr), y0 + h); c.stroke();
    // hover: remember this panel and its named curves (tooltip shows every curve's value at the hovered frame)
    if (c.canvas._hits) c.canvas._hits.push({ x0, y0, w, h, N, title, ser: [...(L ? L.s : []), ...(R ? R.s : []), ...(stack || [])].filter((q) => q.n && !q.hide) });
    if (title) {                                       // readable title: a solid label in the top-left corner
      c.font = "bold 15px system-ui"; let tw = c.measureText(title).width + 16; c.font = "bold 14px system-ui";
      const labs = [L, R].filter((a) => a && a.lab); for (const a of labs) tw += c.measureText(a.lab).width + 14;
      c.fillStyle = css("--bg") || "#111"; c.globalAlpha = 0.92; c.fillRect(x0 + 1, y0 + 1, tw, 26); c.globalAlpha = 1;
      c.font = "bold 15px system-ui"; c.fillStyle = css("--ink"); c.fillText(title, x0 + 7, y0 + 19);
      let tx = x0 + 16 + c.measureText(title).width; c.font = "bold 14px system-ui";
      for (const a of labs) { c.fillStyle = a.s[0].col; c.fillText(a.lab, tx, y0 + 19); tx += c.measureText(a.lab).width + 14; }
    }
  }
  function draw() { drawA(); drawB(); drawJ(); drawSes(); draw3d(); }
  // joint contact forces: |F| of each joint in the JointReaction file vs the implant's measured force (same joint)
  function jcfSeries() {
    const F = S.F, M = S.M, J = F.jra, out = [];
    let bw = +S.bwN || 0, bwSrc = bw ? "input" : "";
    const iv = F.invivo;
    if (!bw && iv) for (const n of iv.names) { const m = n.match(/^(.*)_f$/); if (m && iv.cols[n + "_BW"]) { const r = []; iv.cols[n].forEach((v, i) => { const b = iv.cols[n + "_BW"][i]; if (Math.abs(b) > 0.2) r.push(v / b); }); r.sort((a, b) => a - b); if (r.length) { bw = r[r.length >> 1]; bwSrc = "invivo"; } break; } }
    const sc = bw > 0 ? 1 / bw : 1, unit = bw > 0 ? "BW" : "N";
    const jn = [...new Set(J.names.map((n) => (n.match(/^(.*)_fx$/) || [])[1]).filter(Boolean))];
    const sideJ = jn.filter((n) => new RegExp(`_${S.side}_on_`).test(n)), use = sideJ.length ? sideJ : jn;
    const kind = (n) => (/hip/i.test(n) ? "hip" : /knee|tibi|patell/i.test(n) ? "knee" : /ankle|talus|subtalar/i.test(n) ? "ankle" : null);
    for (const b of use) {
      const fx = J.cols[b + "_fx"], fy = J.cols[b + "_fy"], fz = J.cols[b + "_fz"]; if (!fx || !fy || !fz) continue;
      const mag = Float64Array.from(fx, (v, i) => Math.hypot(v, fy[i], fz[i]) * sc);
      const ser = [{ v: interp(M.t, J.cols.time, mag), col: "#e76f51", lw: 2.5, n: tr("vi_jcfModel") + ` (${unit})` }];
      const k = kind(b);
      if (iv && k) { const col = iv.cols[`${k}_measured_f`]; if (col) ser.push({ v: interp(M.t, iv.cols.time, Float64Array.from(col, (v) => v * sc)), col: "#4ab3a6", lw: 2.5, dash: true, n: tr("vi_invivo") + ` (${unit})` }); }
      out.push({ title: b.split("_on_")[0], ser, unit });
    }
    return { out, bw, bwSrc };
  }
  function drawJ() {
    const cv = host.querySelector("#viCvJ"); if (!cv || !S.M || !S.F || !S.F.jra) return;
    const [c, W, H] = fit(cv), { out, bw, bwSrc } = jcfSeries(), N = S.M.N, fr = Math.round(S.fr);
    if (!out.length) { c.fillStyle = css("--muted"); c.font = "13px system-ui"; c.fillText(tr("vi_jcfNone"), 20, 30); return; }
    const gap = 16, px = 44, pw = (W - 88 - gap * (out.length - 1)) / out.length;
    out.forEach((p, k) => { panel(c, px + k * (pw + gap), 2, pw, H - 22, p.title, { lab: p.unit, s: p.ser }, null, fr, null, N); const h = cv._hits[cv._hits.length - 1]; if (h && p.ser.length > 1) h.jcfErr = [p.ser[0].v, p.ser[1].v]; });
    c.font = "11px system-ui"; c.fillStyle = css("--muted");
    c.fillText(`— ${tr("vi_jcfModel")}   - - ${tr("vi_invivo")}` + (bw > 0 ? `   ·   BW = ${f(bw, 0)} N (${tr(bwSrc === "input" ? "vi_bwFromIn" : "vi_bwFromIv")})` : `   ·   ${tr("vi_bwNone")}`), px, H - 5);
  }
  // 3D view: the .osim (individual files, or the session's scaled model) posed by the IK file, with the GRF arrows
  async function prep3d() {
    let mf = null, vtps = [];
    if (S.mode === "single") { mf = single.osim || null; vtps = geomFiles; }
    else if (S.sess) {
      const all = [...S.sess.byPath.entries()], osims = all.filter(([p]) => /\.osim$/i.test(p));
      const pick = osims.find(([p]) => p.includes(`3_iterations/${S.iter}/`) && /scaled/i.test(p)) || osims.find(([p]) => /scaled/i.test(p)) || osims[0];
      mf = pick ? pick[1] : null; vtps = all.filter(([p]) => /\.vtp$/i.test(p)).map(([, fl]) => fl);
    }
    /* No .osim in the folder (a session whose models live in the project's models/ folder, outside the session):
     * the bundled generic model of that family, posed by the same IK, with the bundled bones (Bas, build 298). */
    let bundled = "";
    if (!mf && S.mode === "session" && S.sess) {
      const it = String(S.iter || "");
      bundled = /rajagopal/i.test(it) ? "Rajagopal2015.osim" : /digital|athlete/i.test(it) ? "Digital_Athlete.osim" : "GPK_v4_016.osim";
      try { const r = await fetch(new URL("../data/opensim/models/" + bundled, import.meta.url)); if (r.ok) mf = new File([await r.text()], bundled, { type: "text/xml" }); } catch { /* no model then */ }
    }
    if (!mf) { S.m3 = null; return; }
    try {
      const lib = await import("./osim3d.js");
      for (const fl of vtps) { const k = fl.name.toLowerCase(); if (!GEO[k]) { try { GEO[k] = await lib.parseVtp(await fl.text()); } catch (e) { GEO[k] = null; } } }
      const key = (mf.webkitRelativePath || mf.name) + mf.size + mf.lastModified + "|" + vtps.length;
      if (key !== M3key || !V3) {
        const model = lib.parseOsim3d(await mf.text());
        if (bundled) await Promise.all([...new Set(model.meshes.map((m) => String(m.file || "").split(/[\\/]/).pop()).filter((n) => /\.vtp$/i.test(n)))].map(async (n) => {
          const k = n.toLowerCase(); if (k in GEO) return;
          try { const g = await fetch(new URL("../data/opensim/models/Geometry/" + encodeURIComponent(n), import.meta.url)); GEO[k] = g.ok ? await lib.parseVtp(await g.text()) : null; } catch { GEO[k] = null; }
        }));
        if (!V3) V3 = new lib.Viewer3d();
        const geos = {}; for (const [k, g] of Object.entries(GEO)) if (g) geos[k] = g;
        V3.setModel(model, geos); M3key = key;
        S.m3 = { model, noGeo: !V3.nMesh };
      }
    } catch (e) { S.m3 = null; S.err = (S.err ? S.err + " · " : "") + "3D: " + (e.message || e); }
  }
  const nearest = (t, x) => { let lo = 0, hi = t.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; t[m] < x ? (lo = m) : (hi = m); } return Math.abs(t[hi] - x) < Math.abs(t[lo] - x) ? hi : lo; };
  function draw3d() {
    if (!S.m3 || !V3 || !S.F || !S.F.ik || !S.M || !V3.el.isConnected) return;
    const t = S.M.t[Math.round(S.fr)], ik = S.F.ik, i = nearest(ik.cols.time, t), q = {};
    for (const n of ik.names) if (n !== "time") q[n] = ik.cols[n][i];
    const grf = [];
    if (S.F.grf) { const g = S.F.grf, j = nearest(g.cols.time, t);
      for (const n of g.names) { const m = n.match(/^(.*)_vx$/); if (!m) continue; const b = m[1], pre = b.replace(/_v$/, "_p").replace(/force_(\d+)$/, "force_$1"), px = [`${b}_px`, `${pre}x`].find((c) => g.cols[c]);
        const pb = px ? px.slice(0, -1) : null; if (!pb || !g.cols[`${b}_vy`] || !g.cols[`${b}_vz`]) continue;
        grf.push({ f: [g.cols[`${b}_vx`][j], g.cols[`${b}_vy`][j], g.cols[`${b}_vz`][j]], p: [g.cols[`${pb}x`][j], g.cols[`${pb}y`][j], g.cols[`${pb}z`][j]] }); } }
    let act = null;
    if (S.F.act) { const a = S.F.act, j = nearest(a.cols.time, t); act = {}; for (const n of a.names) if (n !== "time") act[n] = a.cols[n][j]; }
    V3.setPose(q, ik.inDeg, grf, act);
  }
  function drawA() {
    const cv = host.querySelector("#viCvA"), M = S.M; if (!cv || !M) return;
    const [c, W, H] = fit(cv), mut = css("--muted"), acc = css("--accent"), mom = "#f4a261", N = M.N, fr = Math.round(S.fr);
    const st = document.body.classList.contains("v3") && S.m3 ? null : M.stick;   // version 3: the model on the stage instead
    // the 2D stick figure needs model marker locations; without them the 3D view above shows the model,
    // so the plots take the whole canvas (only a strip for the Joint moments / reaction buttons)
    const fh = st ? Math.round(H * 0.27) : 34, px = 44, py = fh + 6, pw = W - 88, ph = H - py - 2;
    if (st) {
      const pv = st.pelvis[0] || st.knee, cx = pv ? pv.x[fr] : 0, sc = (fh - 44) / 1.1, X = (x) => W / 2 + (x - cx) * sc, Y = (y) => fh - 36 - y * sc   /* room for the view buttons below the feet */, P = (p) => (p ? [X(p.x[fr]), Y(p.y[fr])] : null);
      c.strokeStyle = css("--line"); c.lineWidth = 1; c.beginPath(); c.moveTo(0, Y(0)); c.lineTo(W, Y(0)); c.stroke();
      c.lineCap = "round"; c.lineJoin = "round";
      const chain = (pts) => { const q = pts.filter(Boolean); if (q.length < 2) return; c.beginPath(); q.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.stroke(); };
      const legOf = (s2, col, lw) => { if (!s2) return; const pm2 = s2.pelvis[0] && s2.pelvis[1] ? [(P(s2.pelvis[0])[0] + P(s2.pelvis[1])[0]) / 2, (P(s2.pelvis[0])[1] + P(s2.pelvis[1])[1]) / 2] : null;
        c.strokeStyle = col; c.lineWidth = lw; chain([P(s2.pelvis[1]), pm2, P(s2.pelvis[0])]); chain([pm2, P(s2.knee), P(s2.ankle), P(s2.heel), P(s2.toe), P(s2.ankle)]); };
      legOf(M.stick2, mut, 3); legOf(st, acc, 4);
      c.fillStyle = mut; for (const m of st.all) if (m.x) { const p = P(m); c.beginPath(); c.arc(p[0], p[1], 2, 0, 7); c.fill(); }
      const k = 0.3 / 1000;
      for (const g of M.grf) { const fy = g.fy[fr]; if (!(fy > 20)) continue; const x0 = X(g.px[fr]);
        c.strokeStyle = "#e76f51"; c.lineWidth = 3; c.beginPath(); c.moveTo(x0, Y(0)); c.lineTo(x0 + g.fx[fr] * k * sc, Y(fy * k)); c.stroke(); }
    }
    const gap = 6, jh = (ph - 2 * gap - 14) / 3, JN = [tr("rm_hip"), tr("rm_knee"), tr("rm_ankle")], hA = hide.has(tr("vi_angle")), hM = hide.has(tr("vi_idMom"));
    const vv = host.querySelector("#viViews"); if (vv) vv.style.top = (cv.getBoundingClientRect().top - vv.parentElement.getBoundingClientRect().top + fh - 30) + "px";   // just under the feet, above the plots
    if (S.view === "jrf" && M.jrf) {
      for (let d = 0; d < 3; d++) {
        const items = M.jrf.src.filter((x) => !hide.has(x.n)).map((x) => ({ col: x.col, res: x.res, v: x.v[d], n: x.n }));
        const pos = Array.from({ length: N }, (_, i) => items.reduce((a, it) => a + Math.max(0, it.v[i] || 0), 0)), neg = Array.from({ length: N }, (_, i) => items.reduce((a, it) => a + Math.min(0, it.v[i] || 0), 0));
        const tot = M.jrf.total[d], iv = M.jrf.invivo[d], y0 = py + d * (jh + gap);
        const R = [{ v: tot || pos, col: "#f4a261", lw: 3, hide: hM, n: tr("vi_jrfTot") }, { v: pos, hide: true }, { v: neg, hide: true }]; if (iv) R.push({ v: iv, col: css("--ink"), lw: 2.5, dash: true, n: tr("vi_invivo") });
        panel(c, px, y0, pw, jh, JN[d], { lab: tr("vi_angAx"), s: [{ v: M.ang[d], col: acc, hide: hA, n: tr("vi_angle") }] }, { lab: tr("vi_jrfAx"), s: R }, fr, items, N);
        if (iv && items.length) {                        // agreement of the ticked sources' sum with the in vivo (instrumented implant) force
          const sm = pos.map((v, i) => v + neg[i]);
          let n = 0, mu = 0, ssr = 0, sst = 0; for (let i = 0; i < N; i++) if (Number.isFinite(iv[i])) { n++; mu += iv[i]; } mu /= n || 1;
          for (let i = 0; i < N; i++) if (Number.isFinite(iv[i])) { ssr += (iv[i] - sm[i]) ** 2; sst += (iv[i] - mu) ** 2; }
          const txt = `${tr("vi_invivo")}: RMSE ${f(Math.sqrt(ssr / (n || 1)), 2)} BW · R² ${f(1 - ssr / (sst || 1), 2)} · ${tr("vi_nowJ")} ${f(sm[fr] - iv[fr], 2)} BW`;
          c.font = "bold 14px system-ui"; const tw = c.measureText(txt).width + 12;
          c.fillStyle = css("--bg") || "#111"; c.globalAlpha = 0.92; c.fillRect(px + pw - tw - 2, y0 + 2, tw, 22); c.globalAlpha = 1; c.fillStyle = css("--ink"); c.fillText(txt, px + pw - tw + 4, y0 + 16);
        }
      }
      c.font = "13px system-ui"; c.fillStyle = mut; c.fillText(`${f(M.t[0], 2)} s`, px, H - 2); const te2 = `${f(M.t[N - 1], 2)} s`; c.fillText(te2, px + pw - c.measureText(te2).width, H - 2);
      return;
    }
    for (let d = 0; d < 3; d++) {
      const items = M.G.filter((g) => !hide.has(g.n) && g.contrib[d].some((v) => v)).map((g) => ({ col: g.col, v: g.contrib[d], n: g.n }));
      if (M.res[d] && !hide.has(tr("vi_reserve"))) items.push({ col: RCOL, res: true, v: M.res[d], n: tr("vi_reserve") });
      const pos = Array.from({ length: N }, (_, i) => items.reduce((s2, it) => s2 + Math.max(0, it.v[i] || 0), 0)), neg = Array.from({ length: N }, (_, i) => items.reduce((s2, it) => s2 + Math.min(0, it.v[i] || 0), 0));
      panel(c, px, py + d * (jh + gap), pw, jh, JN[d], { lab: tr("vi_angAx"), s: [{ v: M.ang[d], col: acc, hide: hA, n: tr("vi_angle") }] },
        { lab: tr("vi_momAx"), s: [{ v: M.mom[d], col: mom, lw: 3, hide: hM, n: tr("vi_idMom") }, { v: pos, hide: true }, { v: neg, hide: true }] }, fr, items, N);
      // fit of the ticked contributions to the ID moment: R², RMSE over the window and the gap at this frame
      if (items.length) {
        const sum = pos.map((v, i) => v + neg[i]), id = M.mom[d]; let n = 0, mu = 0, ssr = 0, sst = 0;
        for (let i = 0; i < N; i++) if (Number.isFinite(id[i])) { n++; mu += id[i]; } mu /= n || 1;
        for (let i = 0; i < N; i++) if (Number.isFinite(id[i])) { ssr += (id[i] - sum[i]) ** 2; sst += (id[i] - mu) ** 2; }
        const txt = `R² ${f(1 - ssr / (sst || 1), 2)} · RMSE ${f(Math.sqrt(ssr / (n || 1)), 1)} N·m · ${tr("vi_now")} ${f(id[fr] - sum[fr], 1)} N·m`;
        const y0 = py + d * (jh + gap); c.font = "bold 14px system-ui"; const tw = c.measureText(txt).width + 12;
        c.fillStyle = css("--bg") || "#111"; c.globalAlpha = 0.92; c.fillRect(px + pw - tw - 2, y0 + 2, tw, 20); c.globalAlpha = 1;
        c.fillStyle = css("--ink"); c.fillText(txt, px + pw - tw + 4, y0 + 16);
      }
    }
    c.font = "13px system-ui"; c.fillStyle = mut; c.fillText(`${f(M.t[0], 2)} s`, px, H - 2); const te = `${f(M.t[N - 1], 2)} s`; c.fillText(te, px + pw - c.measureText(te).width, H - 2);
  }
  function drawB() {
    const cv = host.querySelector("#viCvB"), M = S.M; if (!cv || !M) return;
    const [c, W, H] = fit(cv), ink = css("--ink"), N = M.N, fr = Math.round(S.fr), px = 44, pw = W - 88;
    if (S.X) {
      const ser = S.X.cols.filter((x) => !hideA.has(x.n)).map((x) => ({ v: x.v, col: x.col, lw: 1.8, n: x.n }));
      if (ser.length) panel(c, px, 2, pw, H - 6, "", { s: ser }, null, fr, null, N);
      return;
    }
    const ah = H * 0.55, bh = H - ah - 8, al = M.G.filter((g) => g.act && !hide.has(g.n)).map((g) => ({ v: Array.from(g.act, (v) => v * 100), col: g.col, lw: 2, n: g.n + " (%)" }));
    // EMG (dashed) on the same plot, coloured like the group of the muscles it is mapped to
    const gOf = (m) => (GROUPS.find(([, re]) => re.test(m.replace(/_[lr]$/, ""))) || OTHER), em = [];
    if (S.E) for (const e of S.E) { const g = e.mus.length ? gOf(e.mus[0]) : OTHER; if (hide.has(g[0])) continue;
      const mx = Math.max(...Array.from(e.v).filter(Number.isFinite)), sc = mx <= 1.5 ? 100 : 100 / (mx || 1);
      em.push({ v: Array.from(e.v, (v) => v * sc), col: g[2], lw: 2.2, dash: true, ch: e.ch, n: "EMG " + e.ch }); }
    const all = al.concat(em);
    if (all.length) panel(c, px, 2, pw, ah, "", { lab: "%", s: all.concat([{ v: [0, 100], hide: true }]) }, null, fr, null, N);
    if (em.length) { c.font = "bold 11px system-ui"; const bw2 = Math.max(...em.map((e) => c.measureText("- - " + e.ch).width)) + 12;
      c.fillStyle = css("--bg") || "#111"; c.globalAlpha = 0.9; c.fillRect(px + pw - bw2 - 4, 4, bw2, 6 + 14 * em.length); c.globalAlpha = 1;
      em.forEach((e, i) => { c.fillStyle = e.col; c.fillText("- - " + e.ch, px + pw - bw2 + 2, 17 + i * 14); }); }
    const by = ah + 8, items = M.G.filter((g) => g.act && !hide.has(g.n));
    c.fillStyle = css("--card"); c.fillRect(px, by, pw, bh); c.strokeStyle = css("--line"); c.strokeRect(px, by, pw, bh);
    const bw = pw / Math.max(1, items.length), base = by + bh - 30, top = by + 18;
    items.forEach((g, i) => { const v = g.act[fr] * 100, x = px + i * bw + bw * 0.15, w = bw * 0.7, h = (base - top) * Math.min(1, Math.max(0, v / 100));
      c.fillStyle = g.col; c.fillRect(x, base - h, w, h); c.fillStyle = ink; c.font = "11px system-ui";
      const vt = f(v, 0); c.fillText(vt, x + w / 2 - c.measureText(vt).width / 2, base - h - 4);
      c.font = "10px system-ui"; g.n.split(" ").forEach((wd, j) => c.fillText(wd, x + w / 2 - c.measureText(wd).width / 2, base + 12 + j * 11)); });
  }
  async function loadEmg() {                          // EMG file from 2_experimental -> each mapped channel with its muscles' SO activations
    S.E = null; if (!S.emgFile || !S.M) return;
    try {
      const d = parseSto(await sessFile(S.emgFile).text()), M = S.M, chans = d.names.filter((n) => n !== "time"), out = [];
      for (const ch of chans) {
        const key = Object.keys(S.emgMap).find((k) => k === ch || k.endsWith(ch) || ch.endsWith(k));
        const mus = key ? S.emgMap[key].filter((m) => M.actM[m]) : [];
        const v = interp(M.t, d.cols.time, d.cols[ch]); if (!v.some(Number.isFinite)) continue;
        out.push({ ch: ch.replace(/^EMG_Channels_/, ""), v, mus });
      }
      const mapped = out.filter((o) => o.mus.length);
      S.E = (mapped.length ? mapped : out).slice(0, 12);
    } catch (e) { S.err = e.message; }
  }
  async function saveCropped() {                    // the trial's files, cropped, in the same session layout, as one .zip
    if (!S.sess || !S.M) return;
    const msg = host.querySelector("[data-cmsg]"), t0 = +S.M.t[0].toFixed(5), t1 = +S.M.t[S.M.N - 1].toFixed(5), top = S.dirName || "session";
    if (msg) msg.textContent = tr("vi_cWorking");
    const pre = [`2_experimental/${S.trial}/`, `3_iterations/${S.iter}/${S.trial}/`], files = [], skipped = [];
    for (const [p, fl] of S.sess.byPath) {
      const r = p.slice(S.sess.root.length);
      const isIterTop = r.startsWith(`3_iterations/${S.iter}/`) && r.split("/").length === 3;
      if (!(r === "session.yaml" || isIterTop || pre.some((x) => r.startsWith(x)))) continue;
      if (/\.(png|jpe?g|gif|bmp|mp4|avi)$/i.test(r) || fl.size > 60e6) continue;
      try {
        if (/\.(mot|sto|trc)$/i.test(r)) { const txt = cropText(r, await fl.text(), t0, t1); files.push({ name: `${top}/${r}`, data: txt == null ? new Uint8Array(await fl.arrayBuffer()) : txt }); }
        else if (r === "session.yaml") files.push({ name: `${top}/${r}`, data: cropSessionYaml(await fl.text(), S.trial, t0, t1) });
        else files.push({ name: `${top}/${r}`, data: new Uint8Array(await fl.arrayBuffer()) });
      } catch (e) { skipped.push(r); }
    }
    const blob = makeZip(files), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `${top}_${S.trial}_${t0.toFixed(2)}-${t1.toFixed(2)}s.zip`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    if (msg) msg.textContent = `${files.length} ${tr("vi_cSaved")}` + (skipped.length ? ` · ${tr("vi_unread")} ${skipped.join(", ")}` : "");
  }
  function loop(ts) {
    if (!S.play || !S.M) { raf = 0; return; }
    const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0; last = ts;
    const span = S.M.t[S.M.N - 1] - S.M.t[0]; S.fr = (S.fr + dt * S.speed * (S.M.N - 1) / Math.max(span, 1e-3)) % (S.M.N - 1);   // S.speed x real time
    const sl = host.querySelector("[data-vfr]"), o = host.querySelector("[data-vv]"); if (sl) sl.value = Math.round(S.fr); if (o) o.textContent = f(S.M.t[Math.round(S.fr)], 3) + " s";
    draw(); raf = requestAnimationFrame(loop);
  }
  function play(on) { S.play = on; const b = host.querySelector("#viPlay"); if (b) b.textContent = tr(on ? "ph_pause" : "ph_play"); if (on && !raf) { last = 0; raf = requestAnimationFrame(loop); } }

  host.addEventListener("click", (e) => {
    const md = e.target.closest("[data-mode]"); if (md) { S.mode = md.dataset.mode; play(false); refresh(); return; }
    if (e.target.id === "viPlay") { play(!S.play); return; }
    const stp = e.target.closest("[data-step]"); if (stp) { play(false); S.fr = Math.max(0, Math.min(S.M.N - 1, Math.round(S.fr) + +stp.dataset.step)); const sl = host.querySelector("[data-vfr]"), o = host.querySelector("[data-vv]"); if (sl) sl.value = S.fr; if (o) o.textContent = f(S.M.t[S.fr], 3) + " s"; draw(); return; }
    const cs = e.target.closest("[data-cset]"); if (cs) { const t = S.M.t[Math.round(S.fr)], w = S.crop || [S.M.t[0], S.M.t[S.M.N - 1]]; const nw = cs.dataset.cset === "0" ? [t, w[1]] : [w[0], t]; if (nw[1] - nw[0] > 0.02) { S.crop = nw; refresh(); } return; }
    if (e.target.closest("[data-creset]")) { S.crop = null; refresh(); return; }
    if (e.target.closest("[data-csave]")) { saveCropped(); return; }
    const vw = e.target.closest("[data-view]"); if (vw && !vw.disabled) { S.view = vw.dataset.view; render(); return; }
    const sb = e.target.closest("[data-src]"); if (sb) { S.src = sb.dataset.src; refresh(); return; }
    const sp = e.target.closest("[data-sp]"); if (sp) { const L = [0.1, 0.25, 0.5, 1, 2, 5], i = Math.max(0, Math.min(L.length - 1, L.indexOf(S.speed) + +sp.dataset.sp)); S.speed = L[i]; host.querySelector("[data-spv]").textContent = S.speed + "×"; return; }
    const un = e.target.closest("[data-unset]"); if (un) { e.preventDefault(); e.stopPropagation(); const k = un.dataset.unset; delete single[k]; if (k === "osim") M3key = ""; refresh(); return; }
    if (e.target.closest("[data-unsetall]")) { e.preventDefault(); for (const k of Object.keys(single)) delete single[k]; geomFiles.length = 0; extras.length = 0; S.extra = ""; M3key = ""; refresh(); return; }
    if (e.target.closest("[data-dropall]") && S.mode === "single") { let inp = host.querySelector("[data-allfiles]"); if (!inp) { inp = document.createElement("input"); inp.type = "file"; inp.multiple = true; inp.hidden = true; inp.dataset.allfiles = "1"; host.appendChild(inp); } inp.click(); return; }
    if (e.target.closest("[data-pickdir]")) { host.querySelector("[data-dir]").click(); return; }
    if (e.target.closest("[data-extrasclr]")) { e.preventDefault(); extras.length = 0; if (!extraFiles().includes(S.extra)) S.extra = ""; refresh(); return; }
    if (e.target.closest("[data-cmppick]")) { host.querySelector("[data-cmpfiles]").click(); return; }
    const cg = e.target.closest("[data-cmpgrp]"); if (cg) { e.preventDefault(); const [gi, on] = cg.dataset.cmpgrp.split(":");
      for (const n of allCompareColumns()) if (cmpGroup(n) === +gi) on === "1" ? CMP.off.delete(n) : CMP.off.add(n);
      const sc = host.querySelector(".viCmpCols div")?.scrollTop || 0; render(); const d2 = host.querySelector(".viCmpCols div"); if (d2) d2.scrollTop = sc; return; }
    if (e.target.closest("[data-cmpclear]")) { CMP.off.clear(); CMP.files = []; S.err = ""; render(); return; }
    const crm = e.target.closest("[data-cmprm]"); if (crm) { e.preventDefault(); CMP.files.splice(+crm.dataset.cmprm, 1); CMP.files.forEach((F, k) => { F.col = CMPCOL[k % CMPCOL.length]; }); render(); return; }
    if (e.target.closest("[data-rawview]")) { showRaw(S.trial); return; }
    const mall = e.target.closest("[data-maall]"); if (mall && S.X) { e.preventDefault(); for (const c of S.X.cols) mall.dataset.maall === "1" ? hideA.delete(c.n) : hideA.add(c.n); render(); return; }
    const mg = e.target.closest("[data-magrp]"); if (mg && S.X) { e.preventDefault(); const [g, on] = mg.dataset.magrp.split(":"); for (const c of S.X.cols) if (c.g === +g) on === "1" ? hideA.delete(c.n) : hideA.add(c.n); render(); return; }
    const ma = e.target.closest("[data-ma]"); if (ma) { const n = ma.dataset.ma; hideA.has(n) ? hideA.delete(n) : hideA.add(n); ma.classList.toggle("off", hideA.has(n)); drawB(); return; }
    const mu = e.target.closest("[data-mu]"); if (mu) { const n = mu.dataset.mu; hide.has(n) ? hide.delete(n) : hide.add(n); mu.classList.toggle("off", hide.has(n)); draw(); }
  });
  // hover over any plot panel: the time and every named curve's value at that frame
  function tipAt(e, rows) {
    let tip = document.querySelector(".viTip");
    if (!rows) { if (tip) tip.remove(); return; }
    if (!tip) { tip = document.createElement("div"); tip.className = "viTip";
      tip.style.cssText = "position:fixed;z-index:9999;pointer-events:none;background:var(--bg,#111);color:var(--ink,#eee);border:1px solid var(--line,#444);border-radius:8px;padding:6px 8px;font:12px system-ui;box-shadow:0 4px 14px rgba(0,0,0,.35);max-width:360px";
      document.body.appendChild(tip); }
    tip.innerHTML = rows;
    const r = tip.getBoundingClientRect(); let x = e.clientX + 14, y = e.clientY + 14;
    if (x + r.width > innerWidth - 4) x = e.clientX - r.width - 14; if (y + r.height > innerHeight - 4) y = e.clientY - r.height - 14;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  }
  const byVal = (rows) => rows.sort((a, b) => (Number.isFinite(b.val) ? b.val : -Infinity) - (Number.isFinite(a.val) ? a.val : -Infinity));
  host.addEventListener("mousemove", (e) => {
    const cv = e.target.closest && e.target.closest("canvas"); if (!cv || !cv._hits || !S.M && !cv._cmp) { tipAt(e, null); return; }
    const b = cv.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
    const hit = cv._hits.find((q) => mx >= q.x0 && mx <= q.x0 + q.w && my >= q.y0 && my <= q.y0 + q.h);
    if (!hit || !hit.ser.length) { tipAt(e, null); return; }
    const esc = (x) => String(x).replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]);
    if (hit.cat) {                                     // model parameters: the muscle / body under the mouse, each model's value
      const N = hit.cats.length, i = Math.max(0, Math.min(N - 1, Math.round((mx - hit.x0) / hit.w * (N - 1))));
      tipAt(e, `<b>${esc(hit.cats[i])}</b> · ${esc(hit.title)}<br>` + byVal(hit.ser.map((q) => ({ q, val: q.v[i] }))).map(({ q, val }) => `<span style="color:${q.col}">■</span> ${esc(q.n)}: <b>${f(val, 4)}</b>`).join("<br>"));
      return;
    }
    if (hit.cmp) {                                     // compare view: each file at its own nearest time
      const tt = hit.t0 + (mx - hit.x0) / hit.w * (hit.t1 - hit.t0);
      tipAt(e, `<b>${esc(hit.title)}</b> · ${f(tt, 3)} s<br>` + byVal(hit.ser.map((q) => { let k = 0; for (let i = 0; i < q.t.length; i++) if (Math.abs(q.t[i] - tt) < Math.abs(q.t[k] - tt)) k = i;
        return { q, val: q.v[k] }; })).map(({ q, val }) => `<span style="color:${q.col}">■</span> ${esc(q.n)}: <b>${f(val, 3)}</b>`).join("<br>"));
      return;
    }
    const i = Math.max(0, Math.min(hit.N - 1, Math.round((mx - hit.x0) / hit.w * (hit.N - 1))));
    tipAt(e, `${hit.title ? `<b>${esc(hit.title)}</b> · ` : ""}${f(S.M.t[i], 3)} s<br>` + byVal(hit.ser.map((q) => ({ q, val: q.v[i] }))).map(({ q, val }) => `<span style="color:${q.col}">■</span> ${esc(q.n)}: <b>${f(val, 2)}</b>`).join("<br>")
      + (hit.jcfErr && Math.abs(hit.jcfErr[1][i]) > 1e-9 ? `<br>${tr("vi_jcfErr")}: <b>${(hit.jcfErr[0][i] >= hit.jcfErr[1][i] ? "+" : "") + f(100 * (hit.jcfErr[0][i] - hit.jcfErr[1][i]) / hit.jcfErr[1][i], 1)} %</b>` : ""));
  });
  host.addEventListener("mouseleave", (e) => tipAt(e, null));
  // click or drag on any time-series plot panel: move the time line there (pauses playback)
  function setFrame(i) {
    if (!S.M) return; S.fr = Math.max(0, Math.min(S.M.N - 1, i));
    const sl = host.querySelector("[data-vfr]"), o = host.querySelector("[data-vv]"); if (sl) sl.value = Math.round(S.fr); if (o) o.textContent = f(S.M.t[Math.round(S.fr)], 3) + " s";
    draw();
  }
  function frameAt(e, cv) {
    if (!cv || !cv._hits || !S.M || cv._cmp) return null;
    const b = cv.getBoundingClientRect(), mx = e.clientX - b.left, my = e.clientY - b.top;
    const hit = cv._hits.find((q) => !q.cat && !q.cmp && mx >= q.x0 && mx <= q.x0 + q.w && my >= q.y0 && my <= q.y0 + q.h);
    return hit ? Math.round((mx - hit.x0) / hit.w * (hit.N - 1)) : null;
  }
  let dragCv = null;
  host.addEventListener("pointerdown", (e) => {
    const cv = e.target.closest && e.target.closest("canvas"), i = frameAt(e, cv); if (i == null) return;
    dragCv = cv; cv.setPointerCapture(e.pointerId); play(false); setFrame(i); e.preventDefault();
  });
  host.addEventListener("pointermove", (e) => {
    if (!dragCv) return; const b = dragCv.getBoundingClientRect(), hit = dragCv._hits.find((q) => !q.cat && !q.cmp);
    if (hit) setFrame(Math.round((e.clientX - b.left - hit.x0) / hit.w * (hit.N - 1)));   // keeps following outside the panel
  });
  const endDrag = () => { dragCv = null; };
  host.addEventListener("pointerup", endDrag); host.addEventListener("pointercancel", endDrag);
  // spacebar: play / pause while the visualiser is on screen (not while typing in a field)
  document.addEventListener("keydown", (e) => {
    if (e.code !== "Space" || e.repeat || !S.M || host.closest(".hidden") || !host.isConnected) return;
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName))) return;
    e.preventDefault(); play(!S.play);
  });
  // Compare files: drag and drop files (or whole folders: every .mot / .sto inside) anywhere on the panel
  async function dropped(dt) {
    const out = [], items = dt.items ? [...dt.items].map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean) : [];
    const walk = async (en) => {
      if (en.isFile) { const fl = await new Promise((ok, no) => en.file(ok, no)); if (/\.(mot|sto|csv|osim)$/i.test(fl.name)) out.push(fl); return; }
      const rd = en.createReader(); for (;;) { const batch = await new Promise((ok, no) => rd.readEntries(ok, no)); if (!batch.length) break; for (const b of batch) await walk(b); }
    };
    if (items.length) for (const en of items) await walk(en); else out.push(...[...dt.files].filter((fl) => /\.(mot|sto|csv|osim)$/i.test(fl.name)));
    return out;
  }
  // individual files: put each file in its slot by its name (OpenSim's default output names)
  function assignFiles(list) {
    const RULES = [[/marker_errors/i, "ikerr"], [/marker_locations/i, "mk"], [/StaticOptimization_force/i, "force"], [/StaticOptimization_activation/i, "act"],
      [/JointReaction|ReactionLoads/i, "jra"], [/invivo|in_vivo|measured/i, "invivo"], [/(^|[_-])grf|ground_reaction/i, "grf"], [/inverse_dynamics|(^|_)id\.sto$/i, "id"],
      [/(^|_)ik\.mot$|joint_angles|inverse_kinematics|_ik\.(mot|sto)$/i, "ik"]];
    let sideSeen = null;
    for (const fl of list) {
      const n = fl.name;
      if (/\.osim$/i.test(n)) { single.osim = fl; M3key = ""; continue; }
      if (/\.vtp$/i.test(n)) { const k = geomFiles.findIndex((x) => x.name === n); k >= 0 ? geomFiles.splice(k, 1, fl) : geomFiles.push(fl); delete GEO[n.toLowerCase()]; M3key = ""; continue; }
      const ma = n.match(/_(MomentArm|Moment)_(hip_flexion|knee_angle|ankle_angle)_([lr])\b/i);
      if (ma) { const key = `ma_${ma[2]}_${ma[3]}`; if (!single[key] || /MomentArm/i.test(ma[1])) single[key] = fl; sideSeen = sideSeen || ma[3]; continue; }
      const r = RULES.find(([re]) => re.test(n)); if (r && !/\.(xml|trc|c3d)$/i.test(n)) { single[r[1]] = fl; continue; }
      if (/\.(mot|sto|txt)$/i.test(n)) { const k = extras.findIndex((x) => x.name === n); k >= 0 ? extras.splice(k, 1, fl) : extras.push(fl); }
    }
    if (sideSeen) S.side = sideSeen;
    return refresh();
  }
  host.addEventListener("dragover", (e) => { if (S.mode !== "single") return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; host.classList.add("viDrag"); });
  host.addEventListener("drop", async (e) => { if (S.mode !== "single") return; e.preventDefault(); host.classList.remove("viDrag");
    const out = []; const items = e.dataTransfer.items ? [...e.dataTransfer.items].map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean) : [];
    const walk = async (en) => { if (en.isFile) { out.push(await new Promise((ok, no) => en.file(ok, no))); return; } const rd = en.createReader(); for (;;) { const b = await new Promise((ok, no) => rd.readEntries(ok, no)); if (!b.length) break; for (const x of b) await walk(x); } };
    if (items.length) for (const en of items) await walk(en); else out.push(...e.dataTransfer.files);
    const card = e.target.closest && e.target.closest("[data-card]"), k = card && card.dataset.card;
    if (k && out.length === 1 && !["geom", "extras", "osim"].includes(k)) { single[k] = out[0]; return refresh(); }
    assignFiles(out); });
  host.addEventListener("dragover", (e) => { if (S.mode !== "compare") return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; host.classList.add("viDrag"); });
  host.addEventListener("dragleave", (e) => { if (!host.contains(e.relatedTarget)) host.classList.remove("viDrag"); });
  host.addEventListener("drop", async (e) => { if (S.mode !== "compare") return; e.preventDefault(); host.classList.remove("viDrag");
    S.err = ""; const list = await dropped(e.dataTransfer); if (!list.length) { S.err = tr("vi_cmpNoFiles"); render(); return; } await addCompareFiles(list); });
  if (!document.getElementById("viDragCss")) { const st = document.createElement("style"); st.id = "viDragCss";
    st.textContent = ".viDrag .rmSide{outline:2px dashed var(--accent,#4ab3a6);outline-offset:4px;border-radius:12px}"
      + ".viDrop{display:flex;flex-direction:column;gap:4px;align-items:center;text-align:center;padding:18px 12px;margin:6px 0 14px;border:2px dashed var(--line,#3a4450);border-radius:14px;cursor:pointer;transition:border-color .15s,background .15s}"
      + ".viDrop:hover,.viDrag .viDrop{border-color:var(--accent,#4ab3a6);background:color-mix(in srgb,var(--accent,#4ab3a6) 8%,transparent)}"
      + ".viSec{margin:16px 0 4px}.viSec h4{margin:0 0 4px}.viSec>.sub{margin:0 0 8px}"
      + ".viCards{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px}"
      + ".viCard{position:relative;display:flex;flex-direction:column;gap:3px;padding:10px 12px;border:1px solid var(--line,#3a4450);border-radius:10px;cursor:pointer;margin:0;min-height:58px;transition:border-color .15s,background .15s}"
      + ".viCard:hover{border-color:var(--accent,#4ab3a6)}.viCard.ok{border-color:color-mix(in srgb,var(--accent,#4ab3a6) 70%,transparent);background:color-mix(in srgb,var(--accent,#4ab3a6) 10%,transparent)}"
      + ".viCardT{font-weight:600;font-size:13px}.viCardF{font-size:11.5px;opacity:.7;word-break:break-all}.viCard.ok .viCardF{opacity:.95}"
      + ".viCardX{position:absolute;top:6px;right:8px;text-decoration:none;opacity:.6;font-size:12px}.viCardX:hover{opacity:1}"; document.head.appendChild(st); }
  let cmpT = 0;
  host.addEventListener("input", (e) => { if ("cmpfilter" in e.target.dataset) { CMP.filter = e.target.value; clearTimeout(cmpT); cmpT = setTimeout(() => { const pos = e.target.selectionStart; render(); const el = host.querySelector("[data-cmpfilter]"); if (el) { el.focus(); el.setSelectionRange(pos, pos); } }, 250); } });
  host.addEventListener("input", (e) => { if ("vfr" in e.target.dataset) { S.fr = +e.target.value; const o = host.querySelector("[data-vv]"); if (o) o.textContent = f(S.M.t[S.fr], 3) + " s"; draw(); } });
  host.addEventListener("change", async (e) => {
    const el = e.target;
    if ("cmpcol" in el.dataset) { el.checked ? CMP.off.delete(el.dataset.cmpcol) : CMP.off.add(el.dataset.cmpcol);
      const sc = host.querySelector(".viCmpCols div")?.scrollTop || 0; render(); const d2 = host.querySelector(".viCmpCols div"); if (d2) d2.scrollTop = sc; return; }
    if ("cmpfiles" in el.dataset) { S.err = ""; await addCompareFiles([...el.files]); el.value = ""; return; }
    if ("dir" in el.dataset) {
      S.dirName = el.files.length ? String(el.files[0].webkitRelativePath || "").split("/")[0] : "";
      try { S.sess = indexSession(el.files); S.iter = Object.keys(S.sess.iters)[0] || ""; S.trial = S.iter ? S.sess.iters[S.iter][0] : Object.keys(S.sess.raw).sort()[0]; S.cycle = ""; } catch (err) { S.sess = null; S.err = err.message; render(); return; }
      return refresh();
    }
    if ("c0" in el.dataset || "c1" in el.dataset) { const a = +host.querySelector("[data-c0]").value, b = +host.querySelector("[data-c1]").value; if (b - a > 0.02) { S.crop = [a, b]; refresh(); } return; }
    if ("speed" in el.dataset) { S.speed = +el.value; return; }
    if ("emg" in el.dataset) { S.emgFile = el.value; await loadEmg(); render(); return; }
    if ("extra" in el.dataset) { S.extra = el.value; await loadExtra(); if (S.extra) S.E = null; else await loadEmg(); render(); return; }
    if (el.dataset.role) { single[el.dataset.role] = el.files[0]; return refresh(); }
    if ("allfiles" in el.dataset) { const l = [...el.files]; el.value = ""; return assignFiles(l); }
    if ("bwn" in el.dataset) { S.bwN = +el.value || 0; draw(); return; }
    if ("osim3d" in el.dataset) { single.osim = el.files[0]; M3key = ""; return refresh(); }
    if ("geom3d" in el.dataset) { for (const fl of el.files) { const k = geomFiles.findIndex((x) => x.name === fl.name); k >= 0 ? geomFiles.splice(k, 1, fl) : geomFiles.push(fl); delete GEO[fl.name.toLowerCase()]; } M3key = ""; return refresh(); }
    if ("extras" in el.dataset) { for (const fl of el.files) { const k = extras.findIndex((x) => x.name === fl.name); k >= 0 ? extras.splice(k, 1, fl) : extras.push(fl); }
      S.extra = "file:" + el.files[el.files.length - 1].name; return refresh(); }
    const k = el.dataset.vs; if (!k) return;
    S[k] = el.value;
    if (k === "iter") { const ts = S.sess.iters[S.iter] || []; if (!ts.includes(S.trial)) { S.trial = ts[0]; S.cycle = ""; } }   // keep trial (and cycle) when the new iteration has it
    if (k === "trial") S.cycle = "";
    if (k === "trial" || k === "cycle") S.crop = null;
    if (k === "cycle") { const c = (S.cycles || []).find((x) => x.name === S.cycle); if (c && c.side) S.side = c.side; }
    refresh();
  });
  window.addEventListener("resize", () => { if (!host.closest(".hidden")) { if (V3 && V3.el.isConnected) V3.resize(); draw(); } });
  render();                                          // fill the page now, so it is never blank however the view was reached
  return {
    open() { render(); },
    /** Show a session handed over as File objects carrying their path in `webkitRelativePath` (e.g. from Simulate). */
    async loadFiles(list, dirName) {
      S.mode = "session"; S.dirName = dirName || "session"; S.cycle = ""; S.crop = null;
      try { S.sess = indexSession(list); S.iter = Object.keys(S.sess.iters)[0] || ""; S.trial = S.iter ? S.sess.iters[S.iter][0] : Object.keys(S.sess.raw).sort()[0]; } catch (err) { S.sess = null; S.err = err.message; render(); return; }
      await refresh();
    },
    leave() { play(false); },
    /** Clear button: forget every loaded file (session folder, individual files, compare files) and start empty. */
    clear() {
      play(false);
      for (const k of Object.keys(single)) delete single[k];
      geomFiles.length = 0; extras.length = 0; CMP.files = []; CMP.off.clear();
      hide.clear(); hideA.clear();
      Object.assign(S, { crop: null, fr: 0, files: null, sess: null, iter: "", trial: "", cycle: "", M: null, F: null, X: null, E: null, emgFile: "", emgMap: {}, err: "", dirName: "", extra: "" });
      SD.key = ""; SD.D = null; SD.err = "";
      M3key = ""; tipAt(null, null); render();
    },
  };
}
