/*
 * Analysis > BioScout > Recipe (Bas, build 300): the figures of a paper drawn straight from a bioscout session's
 * results, as a recipe (a .json file kept with the paper) describes them.
 *
 * A recipe names the session, the tasks (label -> trials), the models (iteration prefix, label, colour), the
 * variants (iteration suffix, e.g. "_mri"), the solvers (which JRA / muscle-force files), the quantities (JRA
 * column stems; the force is |(fx, fy, fz)|), the muscle groups, and the figures:
 *   curves_grid   rows = variant x solver, columns = tasks, one line per model (mean of the task's trials)
 *   effects       % change of the peak per modelling choice: OLS on log(peak) ~ model + variant + solver + task,
 *                 standard errors clustered on trial (CR2, t with G - 1 df); Wald F per choice
 *   within_model  per trial, log(b) - log(a) of one choice inside each model; mean with t 95 % CI
 * Everything is read in the browser from the folder the user opened.
 */
import * as S from "./stats.js";
import { readAny } from "./proc_io.js";

const fin = Number.isFinite;
const escX = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ------------------------------------------------------------------ files */
/** The session folder in the opened file list: the folder of the session.yaml whose path ends with recipe.session. */
export function sessionFiles(fileList, recipe) {
  const all = [...fileList], want = String(recipe.session || "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  const yamls = all.filter((f) => /(^|\/)session\.yaml$/.test(f.webkitRelativePath || f.name));
  const y = yamls.find((f) => !want || (f.webkitRelativePath || "").replace(/\/session\.yaml$/, "").endsWith(want)) || (yamls.length === 1 ? yamls[0] : null);
  if (!y) throw new Error(`session ${want || "?"}: no session.yaml found in the opened folder`);
  const base = (y.webkitRelativePath || "").replace(/session\.yaml$/, "");
  const map = new Map();
  for (const f of all) { const p = f.webkitRelativePath || f.name; if (p.startsWith(base)) map.set(p.slice(base.length), f); }
  return { map, yaml: y };
}

/** time_range and body_mass out of session.yaml (only what the recipe needs; no YAML library). */
export function readSessionYaml(text) {
  const out = { body_mass: NaN, windows: {} };
  const bm = text.match(/^body_mass:\s*([-\d.eE]+)/m); if (bm) out.body_mass = +bm[1];
  const lines = text.split(/\r?\n/);
  let trial = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^  ([A-Za-z0-9_.-]+):\s*$/); if (m) { trial = m[1]; continue; }
    if (trial && /^\s{4}time_range:\s*$/.test(lines[i])) {
      const a = (lines[i + 1] || "").match(/^\s*-\s*([-\d.eE]+)/), b = (lines[i + 2] || "").match(/^\s*-\s*([-\d.eE]+)/);
      if (a && b) out.windows[trial] = [+a[1], +b[1]];
    }
    const inl = trial && lines[i].match(/^\s{4}time_range:\s*\[\s*([-\d.eE]+)\s*,\s*([-\d.eE]+)\s*\]/);
    if (inl) out.windows[trial] = [+inl[1], +inl[2]];
  }
  return out;
}

/* ------------------------------------------------------------- signals */
/** y(t) on npts nodes of 0-100 % of the window (or of the signal's own extent); NaN outside what it covers. */
export function normWin(t, y, npts, win) {
  let T = [], Y = [];
  for (let i = 0; i < t.length; i++) if (fin(t[i]) && fin(y[i])) { T.push(t[i]); Y.push(y[i]); }
  const out = new Float64Array(npts).fill(NaN); if (T.length < 2) return out;
  let lo = T[0], hi = T[T.length - 1];
  if (win && win[1] > win[0]) {
    const k = T.map((v, i) => i).filter((i) => T[i] >= win[0] && T[i] <= win[1]);
    if (k.length >= 2) { T = k.map((i) => T[i]); Y = k.map((i) => Y[i]); }
    [lo, hi] = win;
  }
  if (hi <= lo) return out;
  const X = T.map((v) => ((v - lo) / (hi - lo)) * 100);
  let j = 0;
  for (let q = 0; q < npts; q++) {
    const x = (100 * q) / (npts - 1);
    if (x < X[0] || x > X[X.length - 1]) continue;
    while (j < X.length - 2 && X[j + 1] < x) j++;
    const f = X[j + 1] > X[j] ? (x - X[j]) / (X[j + 1] - X[j]) : 0;
    out[q] = Y[j] + f * (Y[j + 1] - Y[j]);
  }
  return out;
}
const peakOf = (y, trimPct) => { const lo = Math.round((y.length * trimPct) / 100); let m = -Infinity; for (let i = lo; i < y.length - lo; i++) if (fin(y[i]) && y[i] > m) m = y[i]; return fin(m) ? m : NaN; };
const meanCurve = (list) => { const Q = list[0].length; return Float64Array.from({ length: Q }, (_, q) => { const v = list.map((y) => y[q]).filter(fin); return v.length ? S.mean(v) : NaN; }); };

export function makeReader(map) {
  const cache = new Map();
  async function read(rel) {
    if (cache.has(rel)) return cache.get(rel);
    const f = map.get(rel); if (!f) { cache.set(rel, null); return null; }
    const p = readAny(f).then((d) => d.find((x) => Object.keys(x.cols).length) || null).catch(() => null);
    cache.set(rel, p); return p;
  }
  /** first of the candidate files of an iteration/trial that exists (a "*" in a name matches anything) */
  async function first(it, trial, cands) {
    for (const c of cands) {
      const pat = `3_iterations/${it}/${trial}/${c}`;
      if (!pat.includes("*")) { if (map.has(pat)) return { rel: pat, ds: await read(pat) }; continue; }
      const re = new RegExp("^" + pat.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*") + "$");
      for (const k of map.keys()) if (re.test(k)) return { rel: k, ds: await read(k) };
    }
    return null;
  }
  return { read, first };
}

/** |(fx, fy, fz)| of the first stem the file has, in N; null when none. */
function jraMag(ds, stems, side) {
  for (const st0 of stems) {
    const st = st0.replace(/\{s\}/g, side), c = ["x", "y", "z"].map((a) => ds.cols[`${st}_f${a}`]);
    if (c.every(Boolean)) return Float64Array.from(c[0], (_, i) => Math.hypot(c[0][i], c[1][i], c[2][i]));
  }
  return null;
}
const timeOf = (ds) => ds.time || ds.cols.time;

/* -------------------------------------------------------------- the data */
/** Every (model, variant, solver, trial) curve of one quantity: { y (normalised), peak }. */
async function collect(R, ctx, qkey, { window = true } = {}) {
  const { reader, win, bw } = ctx, side = R.side || "r", npts = R.npts || 101, out = [];
  const q = qkey === "muscle" ? null : R.quantities[qkey];
  for (const m of R.models) for (const v of R.variants) for (const s of R.solvers) for (const task of R.tasks) for (const trial of task.trials) {
    const it = m.key + (v.suffix || "");
    if (qkey === "muscle") {
      const got = await reader.first(it, trial, s.force || []); if (!got || !got.ds) continue;
      const T = timeOf(got.ds);
      for (const [g, muscles] of Object.entries(R.muscleGroups || {})) {
        const cs = muscles.map((n) => got.ds.cols[`${n}_${side}`]).filter(Boolean); if (!cs.length) continue;
        const sum = Float64Array.from(cs[0], (_, i) => cs.reduce((a, c) => a + c[i], 0));
        const y = normWin(T, sum, npts, window ? win[trial] : null);
        out.push({ model: m.key, variant: v.key, solver: s.key, task: task.label, trial, channel: g, y, peak: peakOf(y, R.peakTrim ?? 5), file: got.rel });
      }
      continue;
    }
    const got = await reader.first(it, trial, s.jra || []); if (!got || !got.ds) continue;
    const mag = jraMag(got.ds, q.stems, side); if (!mag) continue;
    const scale = q.unit === "N" ? 1 : 1 / bw(it);
    const y = normWin(timeOf(got.ds), mag.map((x) => x * scale), npts, window ? win[trial] : null);
    out.push({ model: m.key, variant: v.key, solver: s.key, task: task.label, trial, channel: qkey, y, peak: peakOf(y, R.peakTrim ?? 5), file: got.rel });
  }
  return out;
}

/* ------------------------------------------------------------- statistics */
function inv(A) {                       // Gauss-Jordan, small symmetric matrices
  const n = A.length, M = A.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error("singular design (a factor level has no data)");
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c]; for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c]; if (f) for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; }
  }
  return M.map((r) => r.slice(n));
}
const mm = (A, B) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
const tr_ = (A) => A[0].map((_, j) => A.map((r) => r[j]));
/** symmetric A -> A^(-1/2) (Jacobi eigen); tiny eigenvalues are left out */
function invSqrt(A) {
  const n = A.length, a = A.map((r) => [...r]), V = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2;
    if (off < 1e-20) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-15) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < n; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
    }
  }
  const d = a.map((r, i) => (r[i] > 1e-10 ? 1 / Math.sqrt(r[i]) : 0));
  return V.map((r, i) => V.map((r2, j) => r.reduce((s, v, k) => s + v * d[k] * r2[k], 0)));
}

/** OLS with cluster-robust (CR2, Bell & McCaffrey) covariance; t with G - 1 df. */
export function olsCR2(X, y, cl) {
  const n = X.length, XtXi = inv(mm(tr_(X), X)), b = mm(XtXi, mm(tr_(X), y.map((v) => [v]))).map((r) => r[0]);
  const e = y.map((v, i) => v - X[i].reduce((s, x, k) => s + x * b[k], 0));
  const groups = [...new Set(cl)], p = b.length, meat = Array.from({ length: p }, () => new Array(p).fill(0));
  for (const g of groups) {
    const idx = cl.map((c, i) => (c === g ? i : -1)).filter((i) => i >= 0), Xg = idx.map((i) => X[i]);
    const Hgg = mm(mm(Xg, XtXi), tr_(Xg)), A = invSqrt(Hgg.map((r, i) => r.map((v, j) => (i === j ? 1 : 0) - v)));
    const u = mm(tr_(Xg), mm(A, idx.map((i) => [e[i]]))).map((r) => r[0]);
    for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) meat[i][j] += u[i] * u[j];
  }
  const V = mm(mm(XtXi, meat), XtXi);
  return { b, V, df: groups.length - 1, n, G: groups.length };
}
function contrast(fit, c) {
  const est = c.reduce((s, v, k) => s + v * fit.b[k], 0), se = Math.sqrt(c.reduce((s, ci, i) => s + ci * c.reduce((t, cj, j) => t + cj * fit.V[i][j], 0), 0));
  const t = est / se, tc = S.tInv(0.975, fit.df);
  return { est, lo: est - tc * se, hi: est + tc * se, p: S.tP2(t, fit.df) };
}
function wald(fit, rows) {
  const Rb = rows.map((r) => r.reduce((s, v, k) => s + v * fit.b[k], 0)), RVR = rows.map((r) => rows.map((r2) => r.reduce((s, v, i) => s + v * r2.reduce((t, w, j) => t + w * fit.V[i][j], 0), 0)));
  const W = inv(RVR), q = rows.length, F = Rb.reduce((s, v, i) => s + v * Rb.reduce((t, w, j) => t + W[i][j] * w, 0), 0) / q;
  return { F, df1: q, df2: fit.df, p: S.fSf(F, q, fit.df) };
}
const pct = (b) => 100 * (Math.exp(b) - 1);

/** The rows of one outcome as the effects model wants them: log(peak), muscle groups relative to their task mean. */
function effectRows(R, list) {
  const rows = list.filter((r) => fin(r.peak) && r.peak > 0).map((r) => ({ ...r, ly: Math.log(r.peak) }));
  // master_discrete has one value per (task, trial, model, variant, solver, channel): average duplicates
  const key = (r) => [r.task, r.trial, r.model, r.variant, r.solver, r.channel].join("\u0000"), m = new Map();
  for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, { ...r, list: [] }); m.get(k).list.push(r.ly); }
  const out = [...m.values()].map((r) => ({ ...r, ly: S.mean(r.list) }));
  if (out.some((r) => r.channel !== out[0].channel)) {          // several muscle groups: relative to each group's task mean
    const g = new Map(); for (const r of out) { const k = r.task + "\u0000" + r.channel; (g.get(k) || g.set(k, []).get(k)).push(r.ly); }
    for (const r of out) r.ly -= S.mean(g.get(r.task + "\u0000" + r.channel));
  }
  return out;
}

export function fitEffects(R, rows) {
  const M = R.models.map((m) => m.key), Vv = R.variants.map((v) => v.key), Sv = R.solvers.map((s) => s.key), T = R.tasks.map((t) => t.label);
  const tasks = T.filter((t) => rows.some((r) => r.task === t));
  const names = ["(Intercept)", ...M.slice(1).map((k) => "model:" + k), ...Vv.slice(1).map((k) => "variant:" + k), ...Sv.slice(1).map((k) => "solver:" + k), ...tasks.slice(1).map((k) => "task:" + k)];
  const X = rows.map((r) => [1, ...M.slice(1).map((k) => +(r.model === k)), ...Vv.slice(1).map((k) => +(r.variant === k)), ...Sv.slice(1).map((k) => +(r.solver === k)), ...tasks.slice(1).map((k) => +(r.task === k))]);
  const fit = olsCR2(X, rows.map((r) => r.ly), rows.map((r) => r.trial));
  const e = (n) => { const c = names.map((x) => +(x === n)); return c; };
  const effects = [];
  const lab = (k, list) => (list.find((x) => x.key === k) || {}).label || k;
  for (let i = 1; i < M.length; i++) effects.push({ block: "model", label: `${lab(M[i], R.models)} vs ${lab(M[0], R.models)}`, ...contrast(fit, e("model:" + M[i])) });
  for (let i = 1; i < M.length; i++) for (let j = i + 1; j < M.length; j++) { const c = e("model:" + M[j]).map((v, k) => v - e("model:" + M[i])[k]); effects.push({ block: "model", label: `${lab(M[j], R.models)} vs ${lab(M[i], R.models)}`, ...contrast(fit, c) }); }
  for (let i = 1; i < Vv.length; i++) effects.push({ block: "variant", label: R.effectLabels?.variant || `${lab(Vv[i], R.variants)} vs ${lab(Vv[0], R.variants)}`, ...contrast(fit, e("variant:" + Vv[i])) });
  for (let i = 1; i < Sv.length; i++) effects.push({ block: "solver", label: R.effectLabels?.solver || `${lab(Sv[i], R.solvers)} vs ${lab(Sv[0], R.solvers)}`, ...contrast(fit, e("solver:" + Sv[i])) });
  for (const x of effects) Object.assign(x, { pct: pct(x.est), plo: pct(x.lo), phi: pct(x.hi) });
  const tests = {
    model: wald(fit, M.slice(1).map((k) => e("model:" + k))),
    variant: wald(fit, Vv.slice(1).map((k) => e("variant:" + k))),
    solver: wald(fit, Sv.slice(1).map((k) => e("solver:" + k))),
  };
  return { effects, tests, n: rows.length, G: fit.G, df: fit.df };
}

/** per trial, mean over the other factor (and muscle groups) of log(b) - log(a), inside each model */
export function withinModel(R, rows, factor, a, b) {
  const other = factor === "variant" ? "solver" : "variant", out = [];
  for (const m of R.models) {
    const per = new Map();
    for (const r of rows) {
      if (r.model !== m.key || r[factor] !== a) continue;
      const mate = rows.find((x) => x.model === m.key && x[factor] === b && x.trial === r.trial && x[other] === r[other] && x.channel === r.channel);
      if (!mate) continue;
      (per.get(r.trial) || per.set(r.trial, []).get(r.trial)).push(mate.ly - r.ly);
    }
    const v = [...per.values()].map((d) => S.mean(d));
    if (v.length < 2) continue;
    const mu = S.mean(v), h = S.tInv(0.975, v.length - 1) * S.sd(v) / Math.sqrt(v.length);
    out.push({ model: m.key, label: m.label, color: m.color, pct: pct(mu), plo: pct(mu - h), phi: pct(mu + h), n: v.length });
  }
  return out;
}

/* ---------------------------------------------------------------- drawing */
const FONT = `font-family="Archivo, Helvetica, Arial, sans-serif"`;
function ticks(lo, hi, n = 5) {
  const span = hi - lo || 1, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0)), step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => span / s <= n + 0.5) || mag * 10;
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10)); return out;
}
const fmtT = (v) => (Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v)) : String(+v.toFixed(2)));

/** one small panel: lines on 0-100 %, axes, optional title / y label / x label */
function panel(x0, y0, w, h, series, { title, ylab, xlab, xt = true }) {
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const v of s.y) if (fin(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (!fin(lo)) { lo = 0; hi = 1; }
  const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
  const X = (p) => x0 + (p / 100) * w, Y = (v) => y0 + h - ((v - lo) / (hi - lo)) * h;
  let s = `<line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 + h}" stroke="#222" stroke-width="1"/><line x1="${x0}" y1="${y0 + h}" x2="${x0 + w}" y2="${y0 + h}" stroke="#222" stroke-width="1"/>`;
  for (const t of ticks(lo, hi, 4)) s += `<line x1="${x0 - 4}" x2="${x0}" y1="${Y(t)}" y2="${Y(t)}" stroke="#222"/><text x="${x0 - 6}" y="${Y(t) + 3.5}" text-anchor="end" font-size="10" fill="#222" ${FONT}>${fmtT(t)}</text>`;
  for (const t of [0, 50, 100]) s += `<line x1="${X(t)}" x2="${X(t)}" y1="${y0 + h}" y2="${y0 + h + 4}" stroke="#222"/>${xt ? `<text x="${X(t)}" y="${y0 + h + 15}" text-anchor="middle" font-size="10" fill="#222" ${FONT}>${t}</text>` : ""}`;
  for (const sr of series) {
    const pts = []; sr.y.forEach((v, i) => { if (fin(v)) pts.push(`${X((100 * i) / (sr.y.length - 1)).toFixed(1)},${Y(v).toFixed(1)}`); });
    s += `<polyline points="${pts.join(" ")}" fill="none" stroke="${sr.color}" stroke-width="1.6"/>`;
  }
  if (title) s += `<text x="${x0 + w / 2}" y="${y0 - 10}" text-anchor="middle" font-size="12" fill="#222" ${FONT}>${escX(title)}</text>`;
  if (ylab) s += `<text transform="translate(${x0 - 40} ${y0 + h / 2}) rotate(-90)" text-anchor="middle" font-size="10.5" fill="#222" ${FONT}>${ylab.split("\n").map((l, i) => `<tspan x="0" dy="${i ? 12 : -4}">${escX(l)}</tspan>`).join("")}</text>`;
  if (xlab) s += `<text x="${x0 + w / 2}" y="${y0 + h + 30}" text-anchor="middle" font-size="10.5" fill="#222" ${FONT}>${escX(xlab)}</text>`;
  return s;
}
const svgDoc = (W, H, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>${body}</svg>`;
const legendRow = (cx, y, items) => {
  const w = items.map((it) => 34 + it.label.length * 6.4), tot = w.reduce((a, b) => a + b, 0); let x = cx - tot / 2, s = "";
  items.forEach((it, i) => { s += `<line x1="${x}" x2="${x + 22}" y1="${y}" y2="${y}" stroke="${it.color}" stroke-width="2"/>${it.dot ? `<circle cx="${x + 11}" cy="${y}" r="3.5" fill="${it.color}"/>` : ""}<text x="${x + 28}" y="${y + 4}" font-size="11" fill="#222" ${FONT}>${escX(it.label)}</text>`; x += w[i]; });
  return s;
};

export function figCurvesGrid(R, fig, list) {
  const cols = R.tasks, rows = fig.rows, pw = 150, ph = 120, gx = 52, gy = 34, L = 78, T = 34;
  const W = L + cols.length * (pw + gx), H = T + rows.length * (ph + gy) + 40;
  let s = "";
  const csv = [["row", "task", "model", "n_trials", ...Array.from({ length: R.npts || 101 }, (_, i) => `p${i}`)]];
  rows.forEach(([vk, sk, lab], r) => cols.forEach((task, c) => {
    const series = [];
    for (const m of R.models) {
      const cv = list.filter((x) => x.model === m.key && x.variant === vk && x.solver === sk && x.task === task.label);
      if (!cv.length) continue;
      const y = meanCurve(cv.map((x) => x.y)); series.push({ y, color: m.color });
      csv.push([lab, task.label, m.label, cv.length, ...Array.from(y, (v) => (fin(v) ? +v.toFixed(5) : ""))]);
    }
    s += panel(L + c * (pw + gx), T + r * (ph + gy), pw, ph, series, { title: r === 0 ? task.label : "", ylab: c === 0 ? `${lab}\n${fig.ylabel || ""}` : "", xlab: r === rows.length - 1 ? fig.xlabel || "% task window" : "", xt: r === rows.length - 1 });
  }));
  s += legendRow(W / 2, H - 12, R.models.map((m) => ({ label: m.label, color: m.color })));
  return { svg: svgDoc(W, H, s), csv };
}

function forestPanel(x0, y0, w, h, items, ypos, { title, lo, hi }) {
  const X = (v) => x0 + ((v - lo) / (hi - lo)) * w;
  let s = `<line x1="${x0}" y1="${y0 + h}" x2="${x0 + w}" y2="${y0 + h}" stroke="#222"/><line x1="${X(0)}" y1="${y0}" x2="${X(0)}" y2="${y0 + h}" stroke="#bbb"/>`;
  s += `<line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 + h}" stroke="#222"/>`;
  for (const t of ticks(lo, hi, 4)) s += `<line x1="${X(t)}" x2="${X(t)}" y1="${y0 + h}" y2="${y0 + h + 4}" stroke="#222"/><text x="${X(t)}" y="${y0 + h + 16}" text-anchor="middle" font-size="10.5" fill="#222" ${FONT}>${fmtT(t)}</text>`;
  for (const it of items) {
    const y = ypos(it); s += `<line x1="${X(it.plo)}" x2="${X(it.phi)}" y1="${y}" y2="${y}" stroke="${it.color}" stroke-width="1.8"/><circle cx="${X(it.pct)}" cy="${y}" r="4.2" fill="${it.color}"/>`;
    if (it.ptext) s += `<text x="${x0 + w}" y="${y - 14}" text-anchor="end" font-size="10" fill="${it.color}" ${FONT}>${it.ptext}</text>`;
  }
  s += `<text x="${x0}" y="${y0 - 10}" font-size="13" fill="#222" ${FONT}>${escX(title)}</text><text x="${x0 + w / 2}" y="${y0 + h + 34}" text-anchor="middle" font-size="12" fill="#222" ${FONT}>change (%)</text>`;
  return s;
}
const pText = (p) => (p < 0.001 ? "p &lt; 0.001" : `p = ${p.toFixed(3)}`);
const range = (vals) => { let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals); const pad = (hi - lo) * 0.08 || 1; return [lo - pad, hi + pad]; };

export function figEffects(R, fig, fits) {
  const blocks = [["model", fig.blockLabels?.model || "generic model"], ["variant", fig.blockLabels?.variant || "anatomy"], ["solver", fig.blockLabels?.solver || "motor control"]];
  const labels = []; const yIdx = new Map(); let k = 0;
  for (const [b] of blocks) { const ls = fits[0].res.effects.filter((e) => e.block === b).map((e) => e.label); ls.forEach((l, i) => { yIdx.set(l, { k, first: i === 0, block: b }); labels.push(l); k++; }); k += 0.7; }
  const pw = 170, gx = 46, L = 230, T = 40, rowH = 34, h = k * rowH, W = L + fits.length * (pw + gx), H = T + h + 50;
  let s = "";
  for (const [l, v] of yIdx) s += `<text x="${L - 10}" y="${T + v.k * rowH + 16 + 4}" text-anchor="end" font-size="11" fill="#222" ${FONT}>${escX(l)}</text>`;
  for (const [b, lab] of blocks) { const f = [...yIdx.values()].find((v) => v.block === b && v.first); if (f) s += `<text x="8" y="${T + f.k * rowH + 16 - 14}" font-size="12" font-weight="700" fill="#222" ${FONT}>${escX(lab)}</text>`; }
  const csv = [["outcome", "effect", "pct", "lo", "hi", "p", "factor_p", "n", "clusters"]];
  fits.forEach(({ label, res }, c) => {
    const items = res.effects.map((e) => {
      const v = yIdx.get(e.label), tp = res.tests[e.block].p, col = tp < 0.05 ? "#d62728" : "#7f7f7f";
      csv.push([label, e.label, e.pct.toFixed(3), e.plo.toFixed(3), e.phi.toFixed(3), e.p.toPrecision(4), tp.toPrecision(4), res.n, res.G]);
      return { ...e, color: col, k: v.k, ptext: v.first ? pText(tp) : "" };
    });
    const [lo, hi] = range(items.flatMap((i) => [i.plo, i.phi]));
    s += forestPanel(L + c * (pw + gx), T, pw, h, items, (it) => T + it.k * rowH + 16, { title: label, lo, hi });
  });
  return { svg: svgDoc(W, H, s), csv };
}

export function figWithin(R, fig, sets) {
  const pw = 170, gx = 46, L = 140, T = 40, nM = R.models.length, blockH = nM * 30 + 40, h = fig.effects.length * blockH, W = L + sets.length * (pw + gx), H = T + h + 80;
  let s = "";
  fig.effects.forEach((e, j) => s += `<text x="${L - 10}" y="${T + j * blockH + (nM * 30) / 2 + 10}" text-anchor="end" font-size="11" fill="#222" ${FONT}>${escX(e.label)}</text>`);
  const csv = [["outcome", "effect", "model", "pct", "lo", "hi", "n_trials"]];
  sets.forEach(({ label, per }, c) => {
    const items = [];
    per.forEach((list, j) => list.forEach((r) => { const mi = R.models.findIndex((m) => m.key === r.model); items.push({ ...r, y: T + j * blockH + 15 + mi * 30 }); csv.push([label, fig.effects[j].label, r.label, r.pct.toFixed(3), r.plo.toFixed(3), r.phi.toFixed(3), r.n]); }));
    const [lo, hi] = range(items.flatMap((i) => [i.plo, i.phi]));
    s += forestPanel(L + c * (pw + gx), T, pw, h, items, (it) => it.y, { title: label, lo, hi });
  });
  s += legendRow(W / 2, H - 14, R.models.map((m) => ({ label: m.label, color: m.color, dot: true })));
  return { svg: svgDoc(W, H, s), csv };
}

/* ------------------------------------------------------------------- run */
export async function runRecipe(R, fileList, { only = null, log = () => {} } = {}) {
  const { map, yaml } = sessionFiles(fileList, R);
  const Y = readSessionYaml(await yaml.text()), reader = makeReader(map);
  const mass = R.bodyMass === "session" || R.bodyMass == null ? Y.body_mass : +R.bodyMass;
  if (!fin(mass)) throw new Error("no body mass (session.yaml body_mass or recipe bodyMass)");
  const ctx = { reader, win: Y.windows, bw: () => mass * (R.g || 9.80665) };
  const cache = new Map();
  const data = async (q, window) => { const k = q + "|" + window; if (!cache.has(k)) cache.set(k, await collect(R, ctx, q, { window })); return cache.get(k); };
  const out = [];
  for (const fig of R.figures) {
    if (only && !only.includes(fig.id)) continue;
    try {
      log(`${fig.id}: reading`);
      if (fig.type === "curves_grid") {
        const list = await data(fig.quantity, fig.window ?? false);
        out.push({ fig, ...figCurvesGrid(R, fig, list), n: list.length });
      } else if (fig.type === "effects") {
        const fits = [];
        for (const [q, label] of fig.outcomes) fits.push({ label, res: fitEffects(R, effectRows(R, await data(q, fig.window ?? true))) });
        out.push({ fig, ...figEffects(R, fig, fits), n: fits.reduce((a, f) => a + f.res.n, 0), fits });
      } else if (fig.type === "within_model") {
        const sets = [];
        for (const [q, label] of fig.outcomes) { const rows = effectRows(R, await data(q, fig.window ?? true)); sets.push({ label, per: fig.effects.map((e) => withinModel(R, rows, e.factor, e.a, e.b)) }); }
        out.push({ fig, ...figWithin(R, fig, sets) });
      } else throw new Error(`unknown figure type ${fig.type}`);
    } catch (e) { out.push({ fig, error: e.message || String(e) }); }
  }
  return { figures: out, session: yaml.webkitRelativePath, bodyMass: mass, windows: Object.keys(Y.windows).length };
}
