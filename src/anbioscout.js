/*
 * Analysis > BioScout: a whole bioscout project at once (Bas, build 299).
 *
 * Load the project folder (the one holding simulations/<participant>/<session>/3_iterations/<iteration>/<trial>/),
 * put the participants into as many groups as wanted, tick the sessions, pick an iteration, a trial filter, a
 * result file and a column. Combine reads every matching trial, time-normalises it to 0-100 %, averages the trials
 * of each participant x session, and shows the group means +- SD, a table of each participant's peak / minimum /
 * mean, and a first test on the peaks (two groups: independent t-test; more: one-way ANOVA; one group, two
 * sessions: paired t-test). The same curves go to SPM, the peaks to Statistics, both as CSV.
 *
 * Nothing is uploaded: the folder is read in the browser.
 */
import * as S from "./stats.js";
import * as G from "./anfigs.js";
import { readAny } from "./proc_io.js";
import { normalise } from "./spm.js";
import { runRecipe } from "./anrecipe.js";

const RES = /\.(mot|sto|csv)$/i;
const fin = Number.isFinite;
const pS = (p) => { const s = S.fmtP(p); return s.startsWith("<") || s === "–" ? s : "= " + s; };

/** File list (webkitdirectory) -> index of result files: { subj, ses, it, trial, kind, file }. */
export function indexProject(fileList) {
  const out = [];
  for (const f of fileList) {
    if (!RES.test(f.name)) continue;
    const parts = String(f.webkitRelativePath || f.name).split("/");
    const k = parts.indexOf("3_iterations");
    if (k < 2 || parts.length < k + 4) continue;           // <subject>/<session>/3_iterations/<it>/<trial>/<file...>
    const subj = parts[k - 2], ses = parts[k - 1], it = parts[k + 1], trial = parts[k + 2];
    const rest = parts.slice(k + 3).join("/");
    // the same result in every trial, whatever the trial is called (Gehen_02_ik.mot -> {trial}_ik.mot)
    const kind = rest.split(trial).join("{trial}");
    out.push({ subj, ses, it, trial, kind, file: f });
  }
  return out;
}

const uniq = (a) => [...new Set(a)].sort((x, y) => String(x).localeCompare(String(y), undefined, { numeric: true }));

export function initBioscout({ L, esc, sel, render, download, toSpm, toStats }) {
  const st = {
    idx: [], root: "", groups: ["Group 1", "Group 2"], who: {}, off: new Set(), sessions: new Set(), it: "", trial: "",
    kind: "", cols: [], col: "", Q: 101, busy: false, msg: "", res: null,
    files: null, recipe: null, recipeName: "", figs: null, figLog: "",
  };
  const subjects = () => uniq(st.idx.map((r) => r.subj));
  const kinds = () => {
    const c = new Map();
    for (const r of st.idx) if (!st.it || r.it === st.it) c.set(r.kind, (c.get(r.kind) || 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
  };
  const trialRe = () => { try { return st.trial ? new RegExp(st.trial, "i") : null; } catch { return null; } };
  const picked = () => {
    const re = trialRe();
    return st.idx.filter((r) => r.kind === st.kind && (!st.it || r.it === st.it) && st.sessions.has(r.ses) && !st.off.has(r.subj) && (!re || re.test(r.trial)));
  };
  const groupOf = (s) => st.groups[Math.min(st.who[s] ?? 0, st.groups.length - 1)];

  async function loadCols() {
    st.cols = []; st.col = "";
    const r = st.idx.find((x) => x.kind === st.kind && (!st.it || x.it === st.it)); if (!r) return;
    try {
      const ds = (await readAny(r.file)).find((d) => Object.keys(d.cols).length);
      st.cols = ds ? Object.keys(ds.cols) : [];
      st.col = st.cols.find((c) => /knee|hip|ankle|flexion|angle/i.test(c)) || st.cols[0] || "";
    } catch (e) { st.msg = e.message; }
  }

  async function open(files) {
    st.files = [...files]; st.figs = null;
    st.idx = indexProject(files); st.res = null; st.msg = "";
    // a recipe kept with the project (e.g. results_r1/figures/bioscout_figures.json) is picked up by itself
    const rf = st.files.find((f) => /bioscout_figures\.json$/i.test(f.name));
    if (rf && !st.recipe) { try { st.recipe = JSON.parse(await rf.text()); st.recipeName = rf.webkitRelativePath || rf.name; } catch (e) { st.msg = `${rf.name}: ${e.message}`; } }
    if (!st.idx.length && !st.recipe) { st.msg = L("bs_none"); return; }
    st.root = String(files[0].webkitRelativePath || "").split("/")[0];
    st.sessions = new Set(uniq(st.idx.map((r) => r.ses)));
    const its = uniq(st.idx.map((r) => r.it)); st.it = its[0] || "";
    st.who = {}; st.off = new Set();
    const ks = kinds(); st.kind = ks.find((k) => /ik\.mot$|inverse_kinematics/i.test(k)) || ks[0] || "";
    await loadCols();
  }

  /** Read, normalise, average per participant x session; descriptives and a first test on the peaks. */
  async function combine() {
    const rows = picked(); if (!rows.length) throw new Error(L("bs_noMatch"));
    const curves = [];
    let bad = 0;
    for (const r of rows) {
      try {
        const ds = (await readAny(r.file)).find((d) => Object.keys(d.cols).length);
        const y = ds && ds.cols[st.col];
        if (!y || !Array.from(y).some(fin)) { bad++; continue; }
        const yn = normalise(y, st.Q, ds.time && ds.time.length === y.length ? ds.time : null);
        curves.push({ name: r.trial, path: r.file.webkitRelativePath || r.file.name, ds, subject: r.subj, A: groupOf(r.subj), B: r.ses, cov: NaN, use: true, y: yn });
      } catch { bad++; }
    }
    if (!curves.length) throw new Error(L("bs_noMatch"));
    // one curve per participant x session: the mean of its trials
    const cell = new Map();
    for (const c of curves) { const k = c.subject + "\u0000" + c.B; if (!cell.has(k)) cell.set(k, { subject: c.subject, group: c.A, session: c.B, list: [] }); cell.get(k).list.push(c.y); }
    const parts = [...cell.values()].map((p) => {
      const y = Array.from({ length: st.Q }, (_, q) => S.mean(p.list.map((v) => v[q]).filter(fin)));
      const v = y.filter(fin);
      return { ...p, n: p.list.length, y, peak: Math.max(...v), min: Math.min(...v), mean: S.mean(v) };
    });
    const sesL = uniq(parts.map((p) => p.session)), grpL = st.groups.filter((g) => parts.some((p) => p.group === g));
    // group (x session) means +- SD
    const series = [], desc = [];
    let ci = 0;
    for (const g of grpL) for (const s of sesL) {
      const ps = parts.filter((p) => p.group === g && p.session === s); if (!ps.length) continue;
      const m = [], sd = [];
      for (let q = 0; q < st.Q; q++) { const v = ps.map((p) => p.y[q]).filter(fin); m.push(S.mean(v)); sd.push(v.length > 1 ? S.sd(v) : 0); }
      const label = sesL.length > 1 ? `${g} · ${s}` : g, color = G.PALETTE[ci++ % G.PALETTE.length];
      series.push({ y: m, lo: m.map((v, i) => v - sd[i]), hi: m.map((v, i) => v + sd[i]), color, label: `${label} (n = ${ps.length})` });
      const pk = ps.map((p) => p.peak);
      desc.push({ label, n: ps.length, peak: S.mean(pk), peakSd: pk.length > 1 ? S.sd(pk) : NaN, mean: S.mean(ps.map((p) => p.mean)) });
    }
    // a first test on the peaks
    let test = null;
    const s0 = sesL[0], bySes = (s) => (g) => parts.filter((p) => p.group === g && p.session === s).map((p) => p.peak);
    if (grpL.length === 2) {
      const r = S.tTestIndependent(bySes(s0)(grpL[0]), bySes(s0)(grpL[1]));
      test = { name: L("bs_tInd", { a: grpL[0], b: grpL[1] }) + (sesL.length > 1 ? ` (${s0})` : ""), line: `t(${S.fmt(r.student.df, 0)}) = ${S.fmt(r.student.t, 2)}, p ${pS(r.student.p)}, d = ${S.fmt(r.student.d, 2)}` };
    } else if (grpL.length > 2) {
      const r = S.anovaOneWay(grpL.map(bySes(s0)));
      test = { name: L("bs_anova") + (sesL.length > 1 ? ` (${s0})` : ""), line: `F(${r.df1}, ${r.df2}) = ${S.fmt(r.F, 2)}, p ${pS(r.p)}, η² = ${S.fmt(r.eta2, 2)}` };
    } else if (sesL.length === 2) {
      const subs = uniq(parts.map((p) => p.subject)), pk = (s) => subs.map((u) => (parts.find((p) => p.subject === u && p.session === s) || {}).peak ?? NaN);
      const r = S.tTestPaired(pk(sesL[0]), pk(sesL[1]));
      test = { name: L("bs_tPaired", { a: sesL[0], b: sesL[1] }), line: `t(${S.fmt(r.df, 0)}) = ${S.fmt(r.t, 2)}, p ${pS(r.p)}, n = ${r.pairs}` };
    }
    st.res = { curves, parts, series, desc, test, bad, col: st.col, kind: st.kind, sesL, grpL };
  }

  const csvParts = () => {
    const P = st.res.parts, head = ["participant", "group", "session", "trials", "peak", "min", "mean", ...Array.from({ length: st.Q }, (_, i) => `n${String(i).padStart(3, "0")}`)];
    const q = (v) => (/[",;\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    return [head, ...P.map((p) => [p.subject, p.group, p.session, p.n, p.peak, p.min, p.mean, ...p.y])].map((r) => r.map(q).join(",")).join("\r\n") + "\r\n";
  };

  function html() {
    const subs = subjects(), its = uniq(st.idx.map((r) => r.it)), ses = uniq(st.idx.map((r) => r.ses)), ks = kinds();
    const R = st.res, n = picked().length;
    const loader = `<div class="card"><div class="labHead"><b>${L("bs_title")}</b></div>
      <p class="note">${L("bs_intro")}</p>
      <div class="anBtns"><label class="ghost anSmall anFileBtn"><input type="file" id="anBsDir" webkitdirectory multiple hidden>${L("bs_open")}</label>
        ${st.root ? `<span class="note" style="align-self:center">${esc(st.root)} · ${subs.length} ${L("bs_participants")} · ${st.idx.length} ${L("bs_files")}</span>` : ""}</div>
      ${st.idx.length ? `
      <h4 style="margin:14px 0 6px">${L("bs_groups")}</h4>
      <div class="anRoles">${st.groups.map((g, i) => `<label class="anRole"><span>${i + 1}</span><input type="text" data-bsgname="${i}" value="${esc(g)}"></label>`).join("")}
        <div class="anBtns"><button type="button" class="ghost anSmall" id="anBsGAdd">+ ${L("bs_group")}</button>${st.groups.length > 1 ? `<button type="button" class="ghost anSmall" id="anBsGDel">− ${L("bs_group")}</button>` : ""}</div></div>
      <div class="bsWho">${subs.map((s) => `<label class="bsP${st.off.has(s) ? " off" : ""}"><input type="checkbox" data-bson="${esc(s)}"${st.off.has(s) ? "" : " checked"}><b>${esc(s)}</b>
        <select data-bsg="${esc(s)}">${st.groups.map((g, i) => `<option value="${i}"${(st.who[s] ?? 0) === i ? " selected" : ""}>${esc(g)}</option>`).join("")}</select></label>`).join("")}</div>
      <h4 style="margin:14px 0 6px">${L("bs_what")}</h4>
      <div class="anRoles">
        <div class="anRole"><span>${L("bs_sessions")}</span><div class="anBtns">${ses.map((s) => `<label class="anChip${st.sessions.has(s) ? " on" : ""}"><input type="checkbox" data-bsses="${esc(s)}"${st.sessions.has(s) ? " checked" : ""}> ${esc(s)}</label>`).join("")}</div></div>
        <label class="anRole"><span>${L("bs_iteration")}</span>${sel("anBsIt", its.map((x) => [x, x]), st.it)}</label>
        <label class="anRole"><span>${L("bs_trial")}</span><input type="text" id="anBsTrial" value="${esc(st.trial)}" placeholder="Gehen" spellcheck="false"></label>
        <label class="anRole"><span>${L("bs_result")}</span>${sel("anBsKind", ks.map((k) => [k, k]), st.kind)}</label>
        ${st.cols.length ? `<label class="anRole"><span>${L("variable")}</span>${sel("anBsCol", st.cols.map((c) => [c, c]), st.col)}</label>` : ""}
      </div>
      <div class="anBtns" style="margin-top:10px"><button type="button" id="anBsRun" style="width:auto"${n && st.col ? "" : " disabled"}>${L("bs_combine", { n })}</button></div>` : ""}
      ${st.msg ? `<p class="note bad">${esc(st.msg)}</p>` : ""}${st.busy ? `<p class="note">${L("working")}</p>` : ""}</div>`;
    const recipe = `<div class="card"><div class="labHead"><b>${L("bs_recipe")}</b>
        <span class="anBtns" style="margin:0"><label class="ghost anSmall anFileBtn"><input type="file" id="anBsRecipe" accept=".json" hidden>${L("bs_recipeLoad")}</label>
        ${st.recipe && st.files ? `<button type="button" class="anSmall" id="anBsRecipeRun" style="width:auto">${L("bs_recipeRun")}</button>` : ""}</span></div>
      <p class="note">${L("bs_recipeIntro")}</p>
      ${st.recipe ? `<p class="note"><b>${esc(st.recipe.name || st.recipeName)}</b> · ${esc(st.recipeName)} · ${(st.recipe.figures || []).map((f) => esc(f.id)).join(", ")}${st.files ? "" : ` · ${L("bs_recipeNeedsFolder")}`}</p>` : ""}
      ${st.figLog ? `<p class="note">${esc(st.figLog)}</p>` : ""}</div>`;
    const figs = (st.figs || []).map((f, i) => `<div class="card bsFig"><div class="labHead"><b>${esc(f.fig.id)} · ${esc(f.fig.title || f.fig.file || "")}</b>
        ${f.error ? "" : `<span class="anBtns" style="margin:0"><button type="button" class="ghost anSmall" data-bsfig="png" data-i="${i}">PNG</button><button type="button" class="ghost anSmall" data-bsfig="svg" data-i="${i}">SVG</button><button type="button" class="ghost anSmall" data-bsfig="csv" data-i="${i}">CSV</button></span>`}</div>
      ${f.error ? `<p class="note bad">${esc(f.error)}</p>` : `<div class="bsFigSvg">${f.svg}</div>${f.fig.note ? `<p class="note">${esc(f.fig.note)}</p>` : ""}`}</div>`).join("");
    /* one left-hand element (version 3 puts .anResult on the left): the figures, then the combined result */
    const left = (inner) => (inner ? `<div class="anResult bsLeft">${inner}</div>` : "");
    if (!R) return left(figs) + loader + recipe;
    const f2 = (v) => (fin(v) ? S.fmt(v, 2) : "–");
    const result = `<div class="card"><div class="labHead"><b>${esc(R.col)}</b>
        <span class="anBtns" style="margin:0"><button type="button" class="ghost anSmall" id="anBsSpm">${L("bs_toSpm")}</button><button type="button" class="ghost anSmall" id="anBsStats">${L("bs_toStats")}</button><button type="button" class="ghost anSmall" id="anBsCsv">CSV</button></span></div>
      <p class="note">${esc(R.kind)} · ${R.curves.length} ${L("bs_trials")} · ${R.parts.length} ${L("bs_cells")}${R.bad ? ` · ${L("bs_bad", { n: R.bad })}` : ""}</p>
      ${G.curvesSVG(R.series, { xlabel: L("bs_x"), ylabel: R.col })}
      ${R.test ? `<p style="margin:8px 0 4px"><b>${esc(R.test.name)}</b> ${L("bs_onPeaks")}: ${esc(R.test.line)}</p>` : ""}
      <div class="anTblWrap"><table class="anTbl"><thead><tr><th>${L("bs_groupCol")}</th><th>n</th><th>${L("bs_peak")} (M ± SD)</th><th>${L("bs_mean")}</th></tr></thead><tbody>
        ${R.desc.map((d) => `<tr><td>${esc(d.label)}</td><td>${d.n}</td><td>${f2(d.peak)} ± ${f2(d.peakSd)}</td><td>${f2(d.mean)}</td></tr>`).join("")}</tbody></table></div>
      <details style="margin-top:8px"><summary>${L("bs_perP")}</summary><div class="anTblWrap"><table class="anTbl"><thead><tr><th>${L("bs_participant")}</th><th>${L("bs_groupCol")}</th><th>${L("bs_session")}</th><th>${L("bs_trials")}</th><th>${L("bs_peak")}</th><th>${L("bs_min")}</th><th>${L("bs_mean")}</th></tr></thead><tbody>
        ${R.parts.map((p) => `<tr><td>${esc(p.subject)}</td><td>${esc(p.group)}</td><td>${esc(p.session)}</td><td>${p.n}</td><td>${f2(p.peak)}</td><td>${f2(p.min)}</td><td>${f2(p.mean)}</td></tr>`).join("")}</tbody></table></div></details></div>`;
    return left(figs + result) + loader + recipe;
  }

  const busy = async (fn) => { st.busy = true; st.msg = ""; render(); try { await fn(); } catch (e) { st.msg = e.message || String(e); console.error(e); } st.busy = false; render(); };

  function click(b) {
    if (b.dataset.bsfig) {
      const f = st.figs && st.figs[+b.dataset.i]; if (!f) return true;
      const base = f.fig.file || `figure_${f.fig.id}`;
      if (b.dataset.bsfig === "svg") download(base + ".svg", new Blob([f.svg], { type: "image/svg+xml" }));
      else if (b.dataset.bsfig === "csv") download(base + ".csv", f.csv.map((r) => r.map((v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(",")).join("\r\n") + "\r\n");
      else G.svgStringToPng(f.svg, 2400).then((blob) => blob && download(base + ".png", blob));
      return true;
    }
    switch (b.id) {
      case "anBsRecipeRun": busy(async () => {
        const r = await runRecipe(st.recipe, st.files, { log: (m) => { st.figLog = m; } });
        st.figs = r.figures; st.figLog = `${r.session} · body mass ${r.bodyMass} kg · ${r.windows} trial windows from session.yaml`;
      }); return true;
      case "anBsGAdd": st.groups.push(`Group ${st.groups.length + 1}`); render(); return true;
      case "anBsGDel": st.groups.pop(); for (const k of Object.keys(st.who)) if (st.who[k] >= st.groups.length) st.who[k] = st.groups.length - 1; render(); return true;
      case "anBsRun": busy(combine); return true;
      case "anBsCsv": if (st.res) download(`bioscout_${(st.root || "project").replace(/[^\w.-]+/g, "_")}_${st.res.col.replace(/[^\w.-]+/g, "_")}.csv`, csvParts()); return true;
      case "anBsSpm": if (st.res) toSpm({ curves: st.res.curves.map((c) => ({ ...c })), variable: st.res.col, ylabel: st.res.col }); return true;
      case "anBsStats": if (st.res) {
        const P = st.res.parts;
        toStats({ headers: ["participant", "group", "session", "trials", "peak", "min", "mean"], rows: P.map((p) => [p.subject, p.group, p.session, String(p.n), String(p.peak), String(p.min), String(p.mean)]) }, `bioscout_${st.res.col}.csv`);
      } return true;
    }
    return false;
  }

  async function change(el) {
    if (el.id === "anBsDir") { await busy(() => open(el.files)); return true; }
    if (el.id === "anBsRecipe") { const f = el.files[0]; if (!f) return true; try { st.recipe = JSON.parse(await f.text()); st.recipeName = f.name; st.figs = null; st.msg = ""; } catch (e) { st.msg = `${f.name}: ${e.message}`; } render(); return true; }
    if (el.dataset.bsgname != null) { st.groups[+el.dataset.bsgname] = el.value.trim() || `Group ${+el.dataset.bsgname + 1}`; render(); return true; }
    if (el.dataset.bsg != null) { st.who[el.dataset.bsg] = +el.value; return true; }
    if (el.dataset.bson != null) { el.checked ? st.off.delete(el.dataset.bson) : st.off.add(el.dataset.bson); render(); return true; }
    if (el.dataset.bsses != null) { el.checked ? st.sessions.add(el.dataset.bsses) : st.sessions.delete(el.dataset.bsses); render(); return true; }
    switch (el.id) {
      case "anBsIt": st.it = el.value; if (!kinds().includes(st.kind)) st.kind = kinds()[0] || ""; await busy(loadCols); return true;
      case "anBsTrial": st.trial = el.value.trim(); render(); return true;
      case "anBsKind": st.kind = el.value; await busy(loadCols); return true;
      case "anBsCol": st.col = el.value; return true;
    }
    return false;
  }

  return { html, click, change };
}
