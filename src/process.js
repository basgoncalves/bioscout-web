/**
 * process.js -- the lab demo's Process page.
 *
 * Load any lab file (Vicon/Nexus CSV, C3D, OpenSim .mot/.sto, .trc, .xlsx,
 * plain CSV), look at it, and run the BD2II course analyses on it: filtering,
 * EMG envelopes, force-plate peaks and contacts, jump height, centre of
 * pressure, joint power and work, mean ± SD curves and paired comparisons.
 *
 * Everything is a COMMAND. A button only writes the command into the box and
 * runs it, so what a student did is a list of lines they can read, copy into
 * a report, and replay on every loaded file ("Run on all files") -- the
 * Project_analysis notebook's batch step without the notebook.
 *
 * The engine (makeProcessor) is pure state + commands, no DOM, and is what
 * tests/test_process.mjs drives. mountProcess() is the page around it.
 * Nothing leaves the device: files are read in the browser.
 */
import { readAny, toCsv } from "./proc_io.js";
import { docxToHtml, printDocx } from "./docx.js";
import * as D from "./proc_dsp.js";
import { writeC3d } from "./c3dwrite.js";

export const COLORS = ["#2f6fe4", "#e8871a", "#1d7a45", "#c0392b", "#7d5bbe", "#0f8f9c", "#b8860b", "#d6336c"];
const fin = Number.isFinite;
const r3 = (v) => (fin(v) ? +(+v).toPrecision(4) : v);

/** Split a command line into words; "double quotes" keep spaces. */
export function tokenize(line) {
  const out = []; const re = /\x22([^\x22]*)\x22|(\S+)/g; let m;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2]);
  return out;
}
const quote = (s) => (/\s/.test(s) ? `"${s}"` : s);

export const HELP = [
  ["use <n>", "make file n the current file"],
  ["plot <col> [col ...]", "plot columns (no column: clear the plot)"],
  ["xy <colX> <colY>", "plot one column against another (e.g. CoP)"],
  ["window <t0> <t1> | window all", "limit plots and analyses to a time window (s)"],
  ["crop <t0> <t1>", "cut the current file to a window"],
  ["offset <col>", "remove the mean"],
  ["lowpass <col> <fc> [order]", "zero-lag Butterworth low-pass (default 4th order)"],
  ["highpass <col> <fc> [order]", "zero-lag Butterworth high-pass"],
  ["bandpass <col> <lo> <hi> [order]", "zero-lag Butterworth band-pass"],
  ["smooth <col> <n>", "centred moving average over n samples"],
  ["rectify <col>", "absolute value"],
  ["envelope <col> [ms] [band]", "EMG: offset (or 20-450 Hz band-pass) -> rectify -> moving average"],
  ["normalise <col> <ref|max>", "divide by a reference (e.g. MVC) -> %"],
  ["deriv <col> | integrate <col>", "time derivative / cumulative integral"],
  ["scale <col> <k> | divide <col> <k|bw>", "multiply / divide (bw = this file's body weight)"],
  ["fz [plate]", "vertical ground force from the most loaded plate -> column 'Fz'"],
  ["bw [t0 t1]", "body weight = mean Fz over a quiet window (default first 1 s)"],
  ["stats <col>", "mean, SD, min, max, range, RMS in the window"],
  ["peaks <col> <threshold|1.3bw> [half]", "local maxima above a threshold (Excel template rule)"],
  ["contacts <col> [threshold] [min]", "stance/contact phases, two peaks each, time-normalised curves"],
  ["jump <col> [threshold] [quiet_s]", "jump height from flight time and from impulse"],
  ["cop [plate | colX colY]", "sway: path length, ranges, mean velocity, 95 % ellipse"],
  ["power <moment> <angle>", "joint power (W) and positive/negative work (J); 'n:col' takes a column from file n"],
  ["markererr", "IK marker error: mean RMS and max (cm)"],
  ["meansd <col> [contacts]", "mean ± SD curve across files (or across this file's contacts), 0-100 %"],
  ["compare <measure> <A> <B>", "paired comparison of a results measure between two conditions"],
  ["values <label> <v1> <v2> ...", "typed values (ultrasound, raters): mean, SD, range, CV"],
  ["change <label> <before> <after>", "% change between two typed values"],
  ["all <command>", "run a command on every loaded file"],
  ["gait <Fz> <Fy> [mass_kg] [threshold]", "L02 A: stance time, peak 1, valley, peak 2, braking and propulsion (xBW); curves of all files"],
  ["impulse <Fz> [quiet_s] [threshold]", "L02 B: positive, negative and net impulse, take-off velocity, heights"],
  ["filters <col> 5 10 20 50 ma25 [quiet ab | quiet t0 t1]", "L02 C: several filters at once; peak, time of peak and quiet-window mean each"],
  ["overlay <col> [norm]", "the same column from every file on one plot (norm: 0-100 %)"],
  ["mass <kg>", "body mass typed by you; body weight = mass x g for every file"],
  ["step <op> [numbers] | step undo | step clear", "add to the processing applied to every channel: lowpass fc [order], highpass, bandpass lo hi, smooth n, offset, rectify, envelope ms, scale k, divbw, normmax, deriv, integrate"],
  ["sum <col> <col> ...", "add columns into one channel (a person on two force plates)"],
  ["calc stats | area | impulse | flight | time", "between cursors A and B, on the ticked channels after the processing"],
];

/**
 * The processing chain: steps applied, in order, to EVERY channel of a file.
 * f(y, ds, args) -> new array. Filters refuse a cut-off at or above fs/2.
 */
export const STEPS = {
  offset: { n: 0, label: () => "offset removed", f: (y) => { const m = D.mean(y); return y.map((v) => v - m); } },
  rectify: { n: 0, label: () => "rectified", f: (y) => y.map(Math.abs) },
  scale: { n: 1, label: ([k]) => `× ${k}`, f: (y, ds, [k]) => y.map((v) => v * k) },
  divbw: { n: 0, label: () => "÷ body weight", f: (y, ds, a, S) => { const b = S.massKg ? S.massKg * D.G : S.bw[ds.name]; if (!b) throw new Error("type the body mass (kg) first"); return y.map((v) => v / b); } },
  normmax: { n: 0, label: () => "% of max", f: (y) => { const m = D.max(Array.from(y, Math.abs)); return y.map((v) => (100 * v) / m); } },
  smooth: { n: 1, label: ([n]) => `moving average ${n}`, f: (y, ds, [n]) => D.movingAverage(y, n) },
  deriv: { n: 0, label: () => "d/dt", f: (y, ds) => D.numGradient(y, ds.time) },
  integrate: { n: 0, label: () => "∫ dt", f: (y, ds) => D.cumtrapz(D.nanToNum(y), ds.time) },
  lowpass: { n: 1, label: ([fc, o = 4]) => `low-pass ${fc} Hz (${o})`, f: (y, ds, [fc, o = 4]) => { if (!(fc < ds.fs / 2)) throw new Error(`${fc} Hz is above fs/2 (${ds.fs / 2} Hz)`); return D.lowpass(D.nanToNum(y), ds.fs, fc, o); } },
  highpass: { n: 1, label: ([fc, o = 4]) => `high-pass ${fc} Hz (${o})`, f: (y, ds, [fc, o = 4]) => { if (!(fc < ds.fs / 2)) throw new Error(`${fc} Hz is above fs/2 (${ds.fs / 2} Hz)`); return D.highpass(D.nanToNum(y), ds.fs, fc, o); } },
  bandpass: { n: 2, label: ([lo, hi, o = 4]) => `band-pass ${lo}-${hi} Hz (${o})`, f: (y, ds, [lo, hi, o = 4]) => { if (!(lo < ds.fs / 2)) throw new Error(`${lo} Hz is above fs/2`); return D.bandpass(D.nanToNum(y), ds.fs, lo, hi, o); } },
  envelope: { n: 0, label: ([ms = 100]) => `EMG envelope ${ms} ms`, f: (y, ds, [ms = 100]) => D.emgEnvelope(y, ds.fs, ms).envelope },
};
export const stepLabel = (st) => STEPS[st.op].label(st.args);
/** The unit a channel ends in after the chain, and whether body weight was divided out. */
export function chainUnit(pipe, unit) {
  let u = unit || "", bw = false;
  for (const st of pipe) {
    if (st.op === "divbw") { u = "×BW"; bw = true; }
    else if (st.op === "normmax") { u = "%"; bw = false; }
    else if (st.op === "deriv") u = u ? `${u}/s` : "/s";
    else if (st.op === "integrate") u = u ? `${u}·s` : "·s";
  }
  return { unit: u, bw };
}

/**
 * The engine. `t` translates the few words it puts in the results table
 * (it is optional: tests run it without).
 */
export function makeProcessor() {
  const S = { pipe: [], gait: {}, cursors: {}, ds: [], cur: -1, results: [], plot: { cols: [], xy: null, curves: null, marks: [] }, win: null, bw: {}, contacts: {}, log: [] };

  const rootOf = (ds, k) => (ds.src && ds.src[k]) || k;
  const cur = () => { if (S.cur < 0 || !S.ds[S.cur]) throw new Error("load a file first"); return S.ds[S.cur]; };
  const addResult = (ds, analysis, measure, value, unit = "") => {
    const p = D.parseName(ds.name);
    S.results.push({ file: ds.name, participant: p.participant, condition: p.condition, analysis, measure, value: r3(value), unit });
  };

  /** Find a column by exact name, then case-insensitive, then a unique substring. "@fz" is the vertical force. */
  function col(ds, name, { need = true } = {}) {
    if (name == null) { if (need) throw new Error("which column?"); return null; }
    const m = String(name).match(/^(\d+):(.+)$/);
    if (m) {                                           // a column of another file, resampled onto this file's time
      const other = S.ds[+m[1] - 1]; if (!other) throw new Error(`no file ${m[1]}`);
      const k = col(other, m[2]);
      return { key: `${m[1]}:${k.key}`, y: other === ds ? k.y : D.interp(ds.time, other.time, k.y) };
    }
    if (/^@?fz$/i.test(name) && !ds.cols[name]) {
      if (ds.cols.Fz) return { key: "Fz", y: ds.cols.Fz };
      const v = D.verticalForce(ds);
      // A plate that reports Fz pointing down (Vicon) gets a positive copy, "Fz", made from it,
      // so filtered curves and peaks are compared with a signal of the same sign.
      if (D.mean(ds.cols[v.col]) < 0) { put(ds, "Fz", v.y, "N", v.col); return { key: "Fz", y: ds.cols.Fz }; }
      return { key: v.col, y: ds.cols[v.col] };
    }
    const keys = Object.keys(ds.cols);
    let k = keys.find((c) => c === name) || keys.find((c) => c.toLowerCase() === String(name).toLowerCase());
    if (!k) {
      const hits = keys.filter((c) => c.toLowerCase().includes(String(name).toLowerCase()));
      if (hits.length === 1) k = hits[0];
      else if (hits.length > 1) {
        const ends = hits.filter((c) => c.toLowerCase().endsWith(String(name).toLowerCase()));
        if (ends.length === 1) k = ends[0];
        else throw new Error(`"${name}" matches ${hits.length} columns: ${hits.slice(0, 6).join(", ")}${hits.length > 6 ? ", ..." : ""}`);
      }
    }
    if (!k) throw new Error(`no column "${name}" in ${ds.name}`);
    return { key: k, y: ds.cols[k] };
  }
  const win = (ds) => {
    if (!S.win) return [0, ds.time.length];
    let a = 0; while (a < ds.time.length && ds.time[a] < S.win[0]) a++;
    let b = a; while (b < ds.time.length && ds.time[b] <= S.win[1]) b++;
    if (b - a < 2) throw new Error("the window holds no samples of this file");
    return [a, b];
  };
  const put = (ds, key, y, unit = "", from = null) => {
    ds.cols[key] = Float64Array.from(y); if (unit) ds.units[key] = unit;
    // the raw channel this column was made from (for the raw-vs-processed view)
    const parent = from ?? (S._src && !/^\d+:/.test(S._src) ? S._src : null);
    if (parent && parent !== key) { ds.src = ds.src || {}; ds.src[key] = (ds.src[parent] || parent); ds.par = ds.par || {}; ds.par[key] = parent; }
    const r = rootOf(ds, key); if (!S.plot.cols.includes(r)) S.plot.cols.push(r);
    S.plot.xy = null; S.plot.curves = null;
    return key;
  };
  const numArg = (v, d) => (v == null || v === "" ? d : (() => { const x = Number(v); if (!fin(x)) throw new Error(`"${v}" is not a number`); return x; })());
  const bwOf = (ds) => {
    if (S.bw[ds.name]) return S.bw[ds.name];
    const v = D.verticalForce(ds); const n = Math.trunc(1.0 * ds.fs);
    const w = D.mean(Array.from(v.y).slice(0, n)); S.bw[ds.name] = w; return w;
  };

  /** A channel after the processing chain (cached per file, channel and chain). */
  function processed(ds, key) {
    const sig = JSON.stringify(S.pipe) + "|" + (S.massKg || S.bw[ds.name] || "");
    if (!ds._pc || ds._pc.sig !== sig) ds._pc = { sig, map: {} };
    if (ds._pc.map[key]) return ds._pc.map[key];
    let y = Float64Array.from(ds.cols[key]);
    for (const st of S.pipe) y = Float64Array.from(STEPS[st.op].f(y, ds, st.args, S));
    return (ds._pc.map[key] = y);
  }
  /* Two (or more) plates under one person: their forces summed into one channel,
     "FP5 Fz + FP4 Fz", kept as a raw channel so every tool and plot can use it. */
  function sumColumns(ds, keys) {
    const ks = keys.map((k) => col(ds, k).key);
    const name = ks.join(" + ");
    if (!ds.cols[name]) {
      const out = new Float64Array(ds.time.length);
      for (const k of ks) { const y = ds.cols[k]; for (let i = 0; i < out.length; i++) out[i] += Number.isFinite(y[i]) ? y[i] : 0; }
      ds.cols[name] = out;
      const u = ds.units[ks[0]]; if (u) ds.units[name] = u;
    }
    return name;
  }
  const C = {
    /* sum <col> <col> ...: one channel with the columns added (two force plates) */
    sum(args) {
      const ds = cur(); if (args.length < 2) throw new Error("sum needs two or more columns");
      const name = sumColumns(ds, args);
      S.plot = { cols: [name], xy: null, curves: null, marks: [] };
      return `${name}: summed`;
    },
    /* the chain: "step lowpass 10 4", "step undo", "step clear", "step remove 2" */
    step([op, ...args]) {
      if (!op) throw new Error("step <operation> [numbers]");
      const o = op.toLowerCase();
      if (o === "clear") { S.pipe.length = 0; return "no processing"; }
      if (o === "undo") { S.pipe.pop(); return `${S.pipe.length} step(s)`; }
      if (o === "remove") { S.pipe.splice(numArg(args[0]) - 1, 1); return `${S.pipe.length} step(s)`; }
      if (!STEPS[o]) throw new Error(`unknown step "${op}" -- ${Object.keys(STEPS).join(", ")}`);
      const a = args.map((x) => numArg(x));
      if (a.length < STEPS[o].n) throw new Error(`${o} needs ${STEPS[o].n} number(s)`);
      const st = { op: o, args: a };
      if (S.cur >= 0 && S.ds[S.cur]) { const ds = S.ds[S.cur], k = Object.keys(ds.cols)[0]; if (k) STEPS[o].f(Float64Array.from(ds.cols[k]).slice(0, 400), ds, a, S); }
      S.pipe.push(st);
      return `${S.pipe.length}. ${stepLabel(st)} -- applied to every channel`;
    },
    /* Calculations between cursors A and B, on each ticked channel, after the processing chain.
       calc stats | area | impulse | flight | time */
    calc([what]) {
      const ds = cur(), w = String(what || "stats").toLowerCase();
      const c = (S.cursors || {})[ds.name] || [ds.time[0], ds.time[ds.time.length - 1]];
      const [ta, tb] = c.slice().sort((x, y) => x - y);
      if (w === "time") { addResult(ds, "calculate", "time A-B", tb - ta, "s"); return `${r3(tb - ta)} s between A and B`; }
      if (w === "flight") {
        const tf = tb - ta, h = (D.G * tf * tf) / 8;
        addResult(ds, "calculate", "flight time (A take-off, B landing)", tf, "s"); addResult(ds, "calculate", "jump height (flight time)", 100 * h, "cm");
        return `flight ${r3(tf)} s -> ${r3(100 * h)} cm`;
      }
      let keys = [...new Set(S.plot.cols.map((k) => rootOf(ds, k)))].filter((k) => ds.cols[k]);
      if (!keys.length) throw new Error("tick a channel first");
      // a jump on two plates: the person's force is the sum of both
      if (w === "impulse" && keys.length > 1) keys = [sumColumns(ds, keys)];
      const idx = []; ds.time.forEach((t, i) => { if (t >= ta && t <= tb) idx.push(i); });
      if (idx.length < 2) throw new Error("A and B are too close together");
      const cu = chainUnit(S.pipe, ""), bwN = S.massKg ? S.massKg * D.G : S.bw[ds.name];
      const msgs = [];
      for (const k of keys) {
        const y = S.pipe.length ? processed(ds, k) : ds.cols[k], u = cu.unit || ds.units[k] || "";
        const v = idx.map((i) => y[i]), tt = idx.map((i) => ds.time[i]), name = S.pipe.length ? `${k} (processed)` : k;
        if (w === "stats") {
          const st = D.stats(v, tt);
          for (const [m, val] of Object.entries(st)) if (m !== "n" && m !== "rms") addResult(ds, "calculate", `${name} ${m.replace("t_", "time of ")}`, val, m.startsWith("t_") ? "s" : u);
          msgs.push(`${k}: min ${r3(st.min)}, max ${r3(st.max)}, mean ${r3(st.mean)}`);
        } else if (w === "area") {
          const a = D.cumtrapz(Float64Array.from(v), Float64Array.from(tt)); const area = a[a.length - 1];
          addResult(ds, "calculate", `${name} area A-B`, area, u ? `${u}·s` : "·s");
          msgs.push(`${k}: area ${r3(area)} ${u}·s`);
        } else if (w === "impulse") {
          const r = D.jumpByImpulse(Float64Array.from(y), ds.fs, S.bw[ds.name] || (S.massKg ? S.massKg * D.G : null));
          for (const [n, val, un] of [["body weight", r.bw, "N"], ["movement onset", r.tOnset, "s"], ["lowest point (concentric start)", r.tLow, "s"],
            ["take-off", r.tTakeoff, "s"], ["eccentric (braking) impulse", r.eccImpulse, "N·s"], ["concentric impulse", r.conImpulse, "N·s"],
            ["take-off velocity", r.vTakeoff, "m/s"], ["jump height (impulse)", 100 * r.height, "cm"],
            ...(r.flightHeight != null ? [["jump height (flight time)", 100 * r.flightHeight, "cm"]] : [])])
            addResult(ds, "calculate", `${k} ${n}`, val, un);
          // show the concentric phase with the cursors, and keep the curves for the jump plots
          S.cursors[ds.name] = [r.tLow, r.tTakeoff];
          S.jump = { file: ds.name, channel: k, fs: ds.fs, ...r };
          msgs.push(`${k}: BW ${r3(r.bw)} N; concentric ${r3(r.tLow)}-${r3(r.tTakeoff)} s, impulse ${r3(r.conImpulse)} N·s, v ${r3(r.vTakeoff)} m/s, h ${r3(100 * r.height)} cm${r.flightHeight != null ? ` (flight ${r3(100 * r.flightHeight)} cm)` : ""}`);
          break;
        } else throw new Error("calc stats | area | impulse | flight | time");
      }
      return msgs.join("; ");
    },
    /* body mass typed by the user, in kg: body weight = m g for every file */
    mass([kg]) {
      const m = numArg(kg); if (!(m > 0 && m < 400)) throw new Error("body mass in kg, e.g. 72.5");
      S.massKg = m; for (const d of S.ds) S.bw[d.name] = m * D.G;
      return `body mass ${m} kg = ${r3(m * D.G)} N body weight`;
    },
    use([n]) { const i = +n - 1; if (!S.ds[i]) throw new Error(`no file ${n}`); S.cur = i; S.plot = { cols: [], xy: null, curves: null, marks: [] }; return `using ${S.ds[i].name}`; },
    plot(args) { const ds = cur(); S.plot = { cols: [...new Set(args.map((a) => rootOf(ds, col(ds, a).key)))].filter((k) => ds.cols[k]), xy: null, curves: null, marks: [] }; return args.length ? `plotting ${S.plot.cols.length} column(s)` : "plot cleared"; },
    xy([a, b]) { const ds = cur(); S.plot = { cols: S.plot.cols, xy: [col(ds, a).key, col(ds, b).key], curves: null, marks: [] }; return "xy plot"; },
    window([a, b]) {
      if (!a || /^(all|off)$/i.test(a)) { S.win = null; return "whole trial"; }
      const t0 = numArg(a), t1 = numArg(b); if (!(t1 > t0)) throw new Error("window needs t0 < t1"); S.win = [t0, t1]; return `window ${t0}-${t1} s`;
    },
    crop([a, b]) {
      const ds = cur(); const t0 = numArg(a), t1 = numArg(b);
      const idx = []; ds.time.forEach((t, i) => { if (t >= t0 && t <= t1) idx.push(i); });
      if (idx.length < 2) throw new Error("nothing inside that window");
      ds.time = Float64Array.from(idx, (i) => ds.time[i]);
      for (const k of Object.keys(ds.cols)) ds.cols[k] = Float64Array.from(idx, (i) => ds.cols[k][i]);
      S.win = null; return `cropped to ${idx.length} samples`;
    },
    offset([c]) { const ds = cur(), k = col(ds, c), m = D.mean(k.y); return put(ds, `${k.key}·off`, k.y.map((v) => v - m), ds.units[k.key]); },
    lowpass([c, fc, ord]) { const ds = cur(), k = col(ds, c); fc = numArg(fc); if (!(fc > 0 && fc < ds.fs / 2)) throw new Error(`cut-off must be between 0 and ${ds.fs / 2} Hz`);
      return put(ds, `${k.key}·lp${fc}`, D.lowpass(D.nanToNum(k.y), ds.fs, fc, numArg(ord, 4)), ds.units[k.key]); },
    highpass([c, fc, ord]) { const ds = cur(), k = col(ds, c); fc = numArg(fc); return put(ds, `${k.key}·hp${fc}`, D.highpass(D.nanToNum(k.y), ds.fs, fc, numArg(ord, 4)), ds.units[k.key]); },
    bandpass([c, lo, hi, ord]) { const ds = cur(), k = col(ds, c); return put(ds, `${k.key}·bp${lo}-${hi}`, D.bandpass(D.nanToNum(k.y), ds.fs, numArg(lo), numArg(hi), numArg(ord, 4)), ds.units[k.key]); },
    smooth([c, n]) { const ds = cur(), k = col(ds, c); n = numArg(n, 5); return put(ds, `${k.key}·ma${n}`, D.movingAverage(k.y, n), ds.units[k.key]); },
    rectify([c]) { const ds = cur(), k = col(ds, c); return put(ds, `${k.key}·abs`, k.y.map(Math.abs), ds.units[k.key]); },
    envelope([c, ms, band]) {
      const ds = cur(), k = col(ds, c); const w = numArg(ms, 100);
      const e = D.emgEnvelope(k.y, ds.fs, w, band ? [20, 450] : null);
      return put(ds, `${k.key}·env${w}`, e.envelope, ds.units[k.key]);
    },
    normalise([c, ref]) {
      const ds = cur(), k = col(ds, c); const [a, b] = win(ds);
      const r = !ref || /^max$/i.test(ref) ? D.max(Array.from(k.y).slice(a, b)) : numArg(ref);
      if (!(r !== 0)) throw new Error("reference is zero");
      addResult(ds, "normalise", `${k.key} reference`, r, ds.units[k.key] || "");
      return put(ds, `${k.key}·%`, k.y.map((v) => (100 * v) / r), "%");
    },
    deriv([c]) { const ds = cur(), k = col(ds, c); return put(ds, `d(${k.key})/dt`, D.numGradient(k.y, ds.time)); },
    integrate([c]) { const ds = cur(), k = col(ds, c); return put(ds, `∫${k.key}`, D.cumtrapz(D.nanToNum(k.y), ds.time)); },
    scale([c, f]) { const ds = cur(), k = col(ds, c); f = numArg(f); return put(ds, `${k.key}×${f}`, k.y.map((v) => v * f)); },
    divide([c, f]) {
      const ds = cur(), k = col(ds, c);
      const d = /^bw$/i.test(f) ? bwOf(ds) : numArg(f);
      return put(ds, /^bw$/i.test(f) ? `${k.key} (xBW)` : `${k.key}/${f}`, k.y.map((v) => v / d), /^bw$/i.test(f) ? "xBW" : "");
    },
    fz([plate]) { const ds = cur(), v = D.verticalForce(ds, plate || null); put(ds, "Fz", v.y, "N", v.col); return `Fz from ${v.col}`; },
    bw([a, b, c]) {
      const ds = cur();
      let t0, t1, v;
      if (/^ab$/i.test(a || "")) { const cc = (S.cursors || {})[ds.name]; if (!cc) throw new Error("no cursors yet"); [t0, t1] = cc.slice().sort((x, y) => x - y); v = col(ds, b || "@fz"); }
      else { t0 = numArg(a, 0); t1 = numArg(b, 1); v = col(ds, c || "@fz"); }
      const y = []; ds.time.forEach((t, i) => { if (t >= t0 && t < t1) y.push(v.y[i]); });
      const w = Math.abs(D.mean(y)); S.bw[ds.name] = w; S.massKg = null; addResult(ds, "body weight", "body weight", w, "N"); addResult(ds, "body weight", "body mass", w / D.G, "kg");
      return `body weight ${r3(w)} N (${r3(w / D.G)} kg)`;
    },
    /* L02 Station A (L02_DataAnalysis notebook): one stance, vertical + AP force in xBW. */
    gait([cz, cy, mass, thr]) {
      const ds = cur(), z = col(ds, cz || "@fz"), y = col(ds, cy);
      const bw = mass ? numArg(mass) * D.G : (S.bw[ds.name] || null);
      if (!bw) throw new Error("give the body mass (kg), or run bw first");
      const cs = D.contacts(z.y, numArg(thr, 20));
      if (!cs.length) throw new Error("no stance above the threshold");
      const [s0, e0] = cs[0], st = Array.from(z.y.slice(s0, e0), (v) => v / bw), n = st.length;
      let ap = Array.from(y.y.slice(s0, e0), (v) => v / bw);
      // sign so that braking (first half) is negative, whatever the walking direction (AP_SIGN in the notebook)
      const h = n >> 1, lo = D.min(ap.slice(0, h)), hi = D.max(ap.slice(0, h));
      if (Math.abs(hi) > Math.abs(lo)) ap = ap.map((v) => -v);
      const r = { stance_s: n / ds.fs, peak1_xBW: D.max(st.slice(0, h)), valley_xBW: D.min(st.slice(Math.trunc(0.25 * n), Math.trunc(0.75 * n))),
        peak2_xBW: D.max(st.slice(h)), braking_xBW: D.min(ap.slice(0, h)), propulsion_xBW: D.max(ap.slice(h)) };
      for (const [k, v] of Object.entries(r)) addResult(ds, "walking stance", k.replace(/_(xBW|s)$/, ""), v, k.endsWith("_s") ? "s" : "xBW");
      S.gait[ds.name] = { fz: D.timeNormalise(st), ap: D.timeNormalise(ap) };
      const names = Object.keys(S.gait).filter((k) => S.ds.some((d) => d.name === k));
      const x = Float64Array.from({ length: 101 }, (_, i) => i);
      S.plot = { ...S.plot, curves: null, xy: null, panels: [
        { title: "Vertical GRF (xBW)", xLabel: "stance (%)", series: names.map((k) => ({ label: k, x, y: S.gait[k].fz })) },
        { title: "AP GRF (xBW): braking < 0 < propulsion", xLabel: "stance (%)", series: names.map((k) => ({ label: k, x, y: S.gait[k].ap })) }] };
      return `stance ${r3(r.stance_s)} s, peaks ${r3(r.peak1_xBW)} / ${r3(r.peak2_xBW)} xBW, braking ${r3(r.braking_xBW)}, propulsion ${r3(r.propulsion_xBW)}`;
    },
    /* L02 Station B: positive, negative and net impulse before take-off. */
    impulse([c, quiet, thr]) {
      const ds = cur(), k = col(ds, c || "@fz"), fz = Float64Array.from(k.y, Math.abs), fs = ds.fs;
      const q = numArg(quiet, 0.5), bw = D.mean(Array.from(fz.slice(0, Math.trunc(q * fs)))), m = bw / D.G;
      const f = D.jumpHeightFlight(fz, fs, numArg(thr, 20)), to = f.window[0];
      let pos = 0, neg = 0;
      for (let i = 0; i < to; i++) { const F = fz[i] - bw; if (F > 0) pos += F / fs; else neg += F / fs; }
      const v = (pos + neg) / m;
      const r = { body_weight: [bw, "N"], positive_impulse: [pos, "N·s"], negative_impulse: [neg, "N·s"], net_impulse: [pos + neg, "N·s"],
        takeoff_velocity: [v, "m/s"], height_impulse: [(100 * v * v) / (2 * D.G), "cm"], height_flight: [100 * f.height, "cm"],
        height_positive_only: [(100 * (pos / m) ** 2) / (2 * D.G), "cm"] };
      for (const [n, [val, u]] of Object.entries(r)) addResult(ds, "jump impulse", n, val, u);
      S.bw[ds.name] = bw;
      const y = Array.from(fz, (v2) => v2 / bw), one = y.map(() => 1);
      const pre = (arr) => arr.map((v2, i) => (i < to ? v2 : 1));
      S.plot = { ...S.plot, curves: null, xy: null, panels: [{ title: `${k.key} (xBW): positive / negative impulse before take-off`, xLabel: "s", series: [
        { label: "positive impulse", x: ds.time, y: one, color: "#2f6fe4", band: [one, pre(y.map((v2) => Math.max(v2, 1)))], thin: true },
        { label: "negative impulse", x: ds.time, y: one, color: "#e8871a", band: [pre(y.map((v2) => Math.min(v2, 1))), one], thin: true },
        { label: `${k.key} / BW`, x: ds.time, y, color: "#888" }] }] };
      return `BW ${r3(bw)} N; impulse +${r3(pos)} / ${r3(neg)} N·s; v ${r3(v)} m/s; h ${r3(r.height_impulse[0])} cm (flight ${r3(r.height_flight[0])} cm)`;
    },
    /* L02 Station C: several filters at once, each with peak, time of peak and the quiet-window mean. */
    filters(args) {
      const ds = cur(), k = col(ds, args[0] || "@fz");
      let qa = null, qb = null; const specs = [];
      for (let i = 1; i < args.length; i++) {
        const a = String(args[i]);
        if (/^quiet$/i.test(a)) {
          if (/^ab$/i.test(args[i + 1] || "")) { const c = (S.cursors || {})[ds.name]; if (!c) throw new Error("no cursors yet"); [qa, qb] = c.slice().sort((x, y) => x - y); i += 1; }
          else { qa = numArg(args[i + 1]); qb = numArg(args[i + 2]); i += 2; }
        } else specs.push(a);
      }
      if (qa == null) { qa = ds.time[0]; qb = qa + 0.5; }
      const inQ = (t) => t >= qa && t <= qb;
      const row = (label, y) => {
        const i = D.argmax(y), q = []; ds.time.forEach((t, j) => { if (inQ(t)) q.push(y[j]); });
        const bw = S.bw[ds.name];
        addResult(ds, "filters", `${label} peak`, y[i], ds.units[k.key] || "");
        if (bw) addResult(ds, "filters", `${label} peak (xBW)`, y[i] / bw, "xBW");
        addResult(ds, "filters", `${label} time of peak`, ds.time[i], "s");
        addResult(ds, "filters", `${label} quiet mean`, D.mean(q), ds.units[k.key] || "");
      };
      row("raw", k.y);
      const made = [];
      for (const sp of specs) {
        let key, y;
        const ma = sp.match(/^ma(\d+)$/i);
        if (ma) { y = D.movingAverage(k.y, +ma[1]); key = `${k.key}·ma${ma[1]}`; }
        else { const fc = numArg(sp); if (!(fc > 0 && fc < ds.fs / 2)) { made.push(`${fc} Hz skipped (fs/2 = ${ds.fs / 2})`); continue; } y = D.lowpass(D.nanToNum(k.y), ds.fs, fc); key = `${k.key}·lp${fc}`; }
        put(ds, key, y, ds.units[k.key], k.key); row(key.slice(k.key.length + 1), y); made.push(key);
      }
      S.cursors = S.cursors || {}; S.cursors[ds.name] = [qa, qb];
      return `${made.length} filter(s); quiet window ${r3(qa)}-${r3(qb)} s`;
    },
    /* The same column from every loaded file on one plot (e.g. three walking speeds). */
    overlay([c, mode]) {
      const norm = /^norm/i.test(mode || ""), series = [];
      for (const ds of S.ds) {
        let k; try { k = col(ds, c); } catch { continue; }
        let [a, b] = [0, ds.time.length]; try { [a, b] = win(ds); } catch { continue; }
        const y = k.y.slice(a, b);
        series.push({ label: ds.name, x: norm ? Float64Array.from({ length: 101 }, (_, i) => i) : ds.time.slice(a, b), y: norm ? D.timeNormalise(y) : y });
      }
      if (!series.length) throw new Error(`no file has "${c}"`);
      S.plot = { ...S.plot, curves: null, xy: null, panels: [{ title: `${c} — ${series.length} file(s)`, xLabel: norm ? "%" : "s", series }] };
      return `${series.length} file(s) overlaid`;
    },
    stats([c]) {
      const ds = cur(), k = col(ds, c), [a, b] = win(ds);
      const s = D.stats(Array.from(k.y).slice(a, b), Array.from(ds.time).slice(a, b)); const u = ds.units[k.key] || "";
      for (const [m, v] of Object.entries(s)) if (m !== "n") addResult(ds, "stats", `${k.key} ${m}`, v, m.startsWith("t_") ? "s" : u);
      return `mean ${r3(s.mean)}, SD ${r3(s.sd)}, max ${r3(s.max)} at ${r3(s.t_max)} s`;
    },
    peaks([c, thr, half]) {
      const ds = cur(), k = col(ds, c), [a, b] = win(ds);
      const th = /bw$/i.test(String(thr)) ? parseFloat(thr) * bwOf(ds) : numArg(thr);
      const y = Array.from(k.y).slice(a, b);
      const pk = D.simplePeaks(y, th, numArg(half, 50)).map((i) => i + a);
      const vals = pk.map((i) => k.y[i]);
      S.plot = { cols: [rootOf(ds, k.key)], markCol: k.key, xy: null, curves: null, marks: pk.map((i) => [ds.time[i], k.y[i]]) };
      const [m, s] = D.meanSd(vals); const u = ds.units[k.key] || "";
      addResult(ds, "peaks", `${k.key} n peaks`, pk.length); if (pk.length) { addResult(ds, "peaks", `${k.key} mean peak`, m, u); addResult(ds, "peaks", `${k.key} SD peak`, s, u); }
      return `${pk.length} peaks, mean ${r3(m)} ± ${r3(s)}`;
    },
    contacts([c, thr, mn]) {
      const ds = cur(), k = col(ds, c || "@fz"), [a, b] = win(ds);
      const y = Array.from(k.y).slice(a, b);
      const cs = D.contacts(y, numArg(thr, 20), numArg(mn, 20)).map(([s, e]) => [s + a, e + a]);
      S.contacts[ds.name] = { col: k.key, list: cs };
      const u = ds.units[k.key] || "";
      cs.forEach(([s, e], i) => {
        const st = Array.from(k.y).slice(s, e); const [p1, p2] = D.twoPeaks(st);
        addResult(ds, "contacts", `contact ${i + 1} duration`, (e - s) / ds.fs, "s");
        addResult(ds, "contacts", `contact ${i + 1} peak 1`, p1, u); addResult(ds, "contacts", `contact ${i + 1} peak 2`, p2, u);
      });
      S.plot = { cols: [rootOf(ds, k.key)], markCol: k.key, xy: null, curves: null, marks: cs.flatMap(([s, e]) => [[ds.time[s], k.y[s]], [ds.time[e - 1], k.y[e - 1]]]) };
      return `${cs.length} contact(s)`;
    },
    jump([c, thr, quiet]) {
      const ds = cur(), k = col(ds, c || "@fz"), [a, b] = win(ds);
      const y = Float64Array.from(k.y).slice(a, b);
      const f = D.jumpHeightFlight(y, ds.fs, numArg(thr, 20)), im = D.jumpHeightImpulse(y, ds.fs, numArg(quiet, 1), numArg(thr, 20));
      addResult(ds, "jump", "height (flight time)", f.height * 100, "cm"); addResult(ds, "jump", "flight time", f.flight, "s");
      addResult(ds, "jump", "height (impulse)", im.height * 100, "cm"); addResult(ds, "jump", "take-off velocity", im.vTakeoff, "m/s");
      S.plot = { cols: [rootOf(ds, k.key)], markCol: k.key, xy: null, curves: null, marks: [[ds.time[a + f.window[0]], 0], [ds.time[Math.min(a + f.window[1], ds.time.length - 1)], 0]] };
      return `flight ${r3(f.height * 100)} cm, impulse ${r3(im.height * 100)} cm`;
    },
    cop(args) {
      const ds = cur(); let x, y;
      if (args.length >= 2) { x = col(ds, args[0]); y = col(ds, args[1]); }
      else {
        const pairs = D.copPairs(ds); let p = args[0] ? pairs.find((q) => q.plate.startsWith(args[0])) : null;
        if (!p && pairs.length) { // the plate carrying the load
          let best = null; try { best = D.verticalForce(ds).col; } catch { /* no force */ }
          p = (best && pairs.find((q) => best.startsWith(q.plate))) || pairs[0];
        }
        if (!p) throw new Error("no CoP columns: give the two columns, cop <colX> <colY>");
        x = col(ds, p.x); y = col(ds, p.y);
      }
      const [a, b] = win(ds);
      const m = D.copMetrics(x.y.slice(a, b), y.y.slice(a, b), ds.fs);
      for (const [k, v] of Object.entries(m)) addResult(ds, "CoP", k.replace(/_(mm.*)$/, ""), v, k.match(/_(mm.*)$/)?.[1].replace("mm2", "mm²").replace("mm_s", "mm/s") || "");
      S.plot = { ...S.plot, xy: [x.key, y.key], curves: null, marks: [] };
      return `path ${r3(m.path_length_mm)} mm, ellipse ${r3(m.ellipse95_area_mm2)} mm²`;
    },
    power([mo, an]) {
      const ds = cur(), m = col(ds, mo), a = col(ds, an);
      const angDeg = S.ds.find((d) => d.cols[a.key])?.meta?.inDegrees === false ? a.y.map((v) => (v * 180) / Math.PI) : a.y;
      const p = D.jointPower(m.y, angDeg, ds.time); const [i0, i1] = win(ds);
      const w = D.workPhases(p.slice(i0, i1), ds.time.slice(i0, i1));
      const key = put(ds, `power ${a.key.replace(/^\d+:/, "")}`, p, "W");
      addResult(ds, "power", `${key} peak +`, D.max(p.slice(i0, i1)), "W"); addResult(ds, "power", `${key} peak -`, D.min(p.slice(i0, i1)), "W");
      addResult(ds, "power", `${key} positive work`, w.positive, "J"); addResult(ds, "power", `${key} negative work`, w.negative, "J");
      return `work +${r3(w.positive)} / ${r3(w.negative)} J`;
    },
    markererr() {
      const ds = cur(), rms = col(ds, "marker_error_RMS").y, mx = col(ds, "marker_error_max").y;
      const a = D.mean(rms) * 100, b = D.max(mx) * 100;
      addResult(ds, "IK", "marker error RMS (mean)", a, "cm"); addResult(ds, "IK", "marker error max", b, "cm");
      return `RMS ${r3(a)} cm, max ${r3(b)} cm${b > 4 || a > 2 ? " — above the usual 2 cm RMS / 4 cm max" : ""}`;
    },
    meansd([c, how]) {
      let curves = [], labels = [];
      if (how && /^contacts?$/i.test(how)) {
        const ds = cur(), k = col(ds, c), cs = S.contacts[ds.name];
        if (!cs || !cs.list.length) throw new Error("run contacts first");
        curves = cs.list.map(([s, e]) => D.timeNormalise(k.y.slice(s, e))); labels = cs.list.map((_, i) => `contact ${i + 1}`);
      } else {
        for (const ds of S.ds) {
          let k; try { k = col(ds, c); } catch { continue; }
          let [a, b] = [0, ds.time.length]; try { [a, b] = win(ds); } catch { continue; }
          curves.push(D.timeNormalise(k.y.slice(a, b))); labels.push(ds.name);
        }
      }
      if (!curves.length) throw new Error(`no file has "${c}"`);
      const ms = D.meanSdCurves(curves);
      S.plot = { ...S.plot, xy: null, curves: { name: c, all: curves, labels, mean: ms.mean, sd: ms.sd }, marks: [] };
      return `${curves.length} curve(s), mean ± SD`;
    },
    compare([measure, A, B]) {
      if (!measure || !A || !B) throw new Error("compare <measure> <A> <B>");
      const rows = S.results.filter((r) => r.measure.toLowerCase().includes(measure.toLowerCase()) && fin(r.value));
      if (!rows.length) throw new Error(`no results called "${measure}"`);
      // group like the project notebook: by condition if A/B are conditions, else by participant
      const byCond = rows.some((r) => r.condition === A) && rows.some((r) => r.condition === B);
      const key = byCond ? "condition" : "participant", other = byCond ? "participant" : "condition";
      const avg = {};
      for (const r of rows) { const g = `${r[other]}|${r[key]}`; (avg[g] = avg[g] || []).push(r.value); }
      const ids = [...new Set(rows.map((r) => r[other]))].filter((id) => avg[`${id}|${A}`] && avg[`${id}|${B}`]);
      if (!ids.length) throw new Error(`no ${other} has both ${A} and ${B} -- name files like P01_${A}_1.csv / P01_${B}_1.csv`);
      const a = ids.map((id) => D.mean(avg[`${id}|${A}`])), b = ids.map((id) => D.mean(avg[`${id}|${B}`]));
      const s = D.pairedSummary(a, b);
      const ds = { name: `compare ${A} vs ${B}` };
      for (const [k, v] of Object.entries(s)) if (k !== "t") addResult(ds, `compare ${measure}`, k, v);
      return `n=${s.n}, mean diff ${r3(s.mean_diff)} (dz ${r3(s.cohens_dz)}${fin(s.p_paired_t) ? `, p ${r3(s.p_paired_t)}` : ""})`;
    },
    values([label, ...vals]) {
      const v = vals.map((x) => numArg(x)); if (v.length < 2) throw new Error("give at least two values");
      const r = D.reliability(v), ds = { name: "typed values" };
      for (const [k, x] of Object.entries(r)) addResult(ds, `values ${label}`, `${label} ${k}`, x, k === "cv_pct" ? "%" : "");
      return `${label}: mean ${r3(r.mean)} ± ${r3(r.sd)}, CV ${r3(r.cv_pct)} %`;
    },
    change([label, a, b]) {
      const x = numArg(a), y = numArg(b), ds = { name: "typed values" };
      addResult(ds, "change", `${label} change`, (100 * (y - x)) / x, "%"); return `${label}: ${r3((100 * (y - x)) / x)} %`;
    },
  };

  function run(line) {
    const words = tokenize(String(line).trim());
    if (!words.length) return { ok: true, msg: "" };
    const [cmd, ...args] = words; const c = cmd.toLowerCase();
    try {
      let msg;
      if (c === "all") {
        if (!args.length) throw new Error("all <command>");
        const keep = S.cur, msgs = [];
        for (let i = 0; i < S.ds.length; i++) {
          S.cur = i;
          S._src = null;
          try { if (args[1]) S._src = col(S.ds[i], args[1]).key; } catch { /* not a column */ }
          try { msgs.push(`${S.ds[i].name}: ${C[args[0].toLowerCase()](args.slice(1))}`); }
          catch (e) { msgs.push(`${S.ds[i].name}: ${e.message}`); }
        }
        S.cur = keep; msg = msgs.join("\n");
      } else {
        if (!C[c]) throw new Error(`unknown command "${cmd}" -- see the command list`);
        S._src = null;
        try { if (args[0] && S.ds[S.cur]) S._src = col(S.ds[S.cur], args[0]).key; } catch { /* not a column */ }
        if (c === "power") S._src = null;
        msg = C[c](args);
      }
      S.log.push(String(line).trim());
      return { ok: true, msg: String(msg ?? "") };
    } catch (e) {
      return { ok: false, msg: e.message };
    }
  }

  return {
    S, run, col: (n) => col(cur(), n), processed,
    add(list) { const first = S.ds.length; S.ds.push(...list); if (S.cur < 0 || list.length) S.cur = first; S.plot = { cols: [], xy: null, curves: null, marks: [] }; return list.length; },
    remove(i) { const d = S.ds.splice(i, 1)[0]; if (d) delete S.bw[d.name]; S.cur = Math.min(S.cur, S.ds.length - 1); if (S.cur >= 0 && S.cur === i) S.plot = { cols: [], xy: null, curves: null, marks: [] }; },
    current: () => S.ds[S.cur] || null,
    resultsCsv() {
      const h = ["file", "participant", "condition", "analysis", "measure", "value", "unit"];
      return [h.join(","), ...S.results.map((r) => h.map((k) => { const v = r[k] ?? ""; return /[\x22,\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v; }).join(","))].join("\n");
    },
  };
}

/** Raw channels and what was made from each: { raw: [...], derived: { raw: [keys] } }. */
export function channelTree(ds) {
  const src = ds.src || {}, derived = {};
  for (const [k, r] of Object.entries(src)) if (ds.cols[k] && ds.cols[r]) (derived[r] = derived[r] || []).push(k);
  const raw = Object.keys(ds.cols).filter((k) => !src[k]);
  return { raw, derived };
}

/** Marker triplets: "LASI X/Y/Z" (C3D, .trc) or "LASI - X" (Vicon CSV) -> [{ name, x, y, z }]. */
export function markerTriplets(ds) {
  const out = [];
  for (const k of Object.keys(ds.cols)) {
    const m = k.match(/^(.*?)(?: - | )X$/); if (!m) continue;
    const sep = k.slice(m[1].length, k.length - 1);
    const y = m[1] + sep + "Y", z = m[1] + sep + "Z";
    if (ds.cols[y] && ds.cols[z] && !(ds.src && ds.src[k])) out.push({ name: m[1], x: k, y, z });
  }
  return out;
}

/**
 * A new marker computed from existing ones, frame by frame (a missing marker rebuilt):
 *   { method: "avg", from: [names], off: [dx, dy, dz] }        mean of the markers + a fixed offset (lab axes, file units)
 *   { method: "avg", from: [A, B, C, ...], off, local: true }   the offset is in the frame of the first three markers
 *                                                               (e1 = A->B, e3 = e1 x A->C, e2 = e3 x e1), so the new
 *                                                               marker keeps its place RELATIVE to them as they move
 *   { method: "mirror", src, a, b, off }                        src reflected across the plane half-way between a and b,
 *                                                               perpendicular to a->b (e.g. RTHI mirrored with LASI / RASI)
 * -> { x, y, z } Float64Arrays (NaN where an input is missing).
 */
export function virtualMarker(ds, mk, spec) {
  const n = ds.time.length, by = Object.fromEntries(mk.map((m) => [m.name, m]));
  const at = (nm, i) => { const m = by[nm]; return m ? [ds.cols[m.x][i], ds.cols[m.y][i], ds.cols[m.z][i]] : [NaN, NaN, NaN]; };
  const off = (spec.off || [0, 0, 0]).map((v) => +v || 0), out = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < n; i++) {
    let p = [NaN, NaN, NaN];
    if (spec.method === "mirror") {
      const s = at(spec.src, i), a = at(spec.a, i), b = at(spec.b, i);
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
      if (L > 0) {
        const u = d.map((v) => v / L), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        const k = 2 * ((s[0] - c[0]) * u[0] + (s[1] - c[1]) * u[1] + (s[2] - c[2]) * u[2]);
        p = [s[0] - k * u[0], s[1] - k * u[1], s[2] - k * u[2]];
      }
    } else {
      const ps = (spec.from || []).map((nm) => at(nm, i));
      if (ps.length) p = [0, 1, 2].map((j) => ps.reduce((t, q) => t + q[j], 0) / ps.length);
      if (spec.local && ps.length >= 3) {
        const sub = (u, w) => [u[0] - w[0], u[1] - w[1], u[2] - w[2]], cr = (u, w) => [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const nz = (u) => { const L = Math.hypot(...u); return L > 0 ? u.map((v) => v / L) : [NaN, NaN, NaN]; };
        const e1 = nz(sub(ps[1], ps[0])), e3 = nz(cr(e1, sub(ps[2], ps[0]))), e2 = cr(e3, e1);
        for (let j = 0; j < 3; j++) out[j][i] = p[j] + off[0] * e1[j] + off[1] * e2[j] + off[2] * e3[j];
        continue;
      }
    }
    for (let j = 0; j < 3; j++) out[j][i] = p[j] + off[j];
  }
  return { x: out[0], y: out[1], z: out[2] };
}
/** Every marker triplet as an OpenSim .trc (units of the file, mm by default). */
export function markersToTrc(ds, mk, name = "markers.trc") {
  const n = ds.time.length, fs = ds.fs || (n > 1 ? 1 / (ds.time[1] - ds.time[0]) : 100), u = (ds.units && ds.units[mk[0] && mk[0].x]) || "mm";
  const L = [`PathFileType\t4\t(X/Y/Z)\t${name}`, "DataRate\tCameraRate\tNumFrames\tNumMarkers\tUnits\tOrigDataRate\tOrigDataStartFrame\tOrigNumFrames",
    `${+fs.toFixed(4)}\t${+fs.toFixed(4)}\t${n}\t${mk.length}\t${u}\t${+fs.toFixed(4)}\t1\t${n}`,
    ["Frame#", "Time", ...mk.flatMap((m) => [m.name, "", ""])].join("\t"),
    ["", "", ...mk.flatMap((m, k) => [`X${k + 1}`, `Y${k + 1}`, `Z${k + 1}`])].join("\t")];
  const f = (v) => (Number.isFinite(v) ? (+v.toFixed(5)).toString() : "");
  for (let i = 0; i < n; i++) L.push([i + 1, (+ds.time[i]).toFixed(5), ...mk.flatMap((m) => [f(ds.cols[m.x][i]), f(ds.cols[m.y][i]), f(ds.cols[m.z][i])])].join("\t"));
  return L.join("\n") + "\n";
}

/**
 * Force plates of a C3D's analog dataset in lab coordinates (the file's units, mm):
 * [{ corners: [[x,y,z] x4], F: [Fx,Fy,Fz] (N, on the subject), P: [x,y,z] CoP (NaN off the plate) }]
 * per analog sample. Same maths as c3dexport.c3dToOpenSim, without the OpenSim axis swap. Cached on the dataset.
 */
export function platesLab(an, threshold = 10) {
  if (!an || !an.meta || !an.meta.platesRaw) return [];
  if (an._platesLab) return an._platesLab;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const nz = (a) => { const L = Math.hypot(...a) || 1; return a.map((v) => v / L); };
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const out = [];
  for (const pl of an.meta.platesRaw) {
    const c = [0, 1, 2, 3].map((i) => pl.corners.slice(3 * i, 3 * i + 3));
    if (c.some((v) => v.length < 3 || !v.every(Number.isFinite))) continue;
    const ex = nz(sub(c[0], c[1])), ez = nz(cr(ex, nz(sub(c[0], c[3])))), ey = cr(ez, ex);
    const ctr = [0, 1, 2].map((a) => (c[0][a] + c[1][a] + c[2][a] + c[3][a]) / 4);
    const [ox, oy, oz] = pl.origin.length === 3 ? pl.origin : [0, 0, 0];
    const [Fx, Fy, Fz, Mx, My] = pl.channels, n = Fx.length;
    const F = [new Float64Array(n), new Float64Array(n), new Float64Array(n)], P = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
    for (let i = 0; i < n; i++) {
      const on = Math.abs(Fz[i]) > threshold, zs = -oz;
      const cx = on ? -(My[i] - zs * Fx[i]) / Fz[i] + ox : NaN, cy = on ? (Mx[i] + zs * Fy[i]) / Fz[i] + oy : NaN;
      for (let a = 0; a < 3; a++) {
        F[a][i] = ex[a] * Fx[i] + ey[a] * Fy[i] + ez[a] * Fz[i];
        P[a][i] = on ? ctr[a] + ex[a] * cx + ey[a] * cy : NaN;
      }
    }
    out.push({ corners: c, F, P });
  }
  an._platesLab = out;
  return out;
}

/**
 * Draw one frame of markers on a 2-D canvas: orthographic view, rotated by
 * yaw about the vertical axis and pitched toward the viewer.
 * view: { yaw, pitch, zoom, up: "z"|"y", labels, frame }
 */
export function drawMarkers(ctx, W, H, ds, mk, view, box, plates = null) {
  const up = view.up === "y" ? 1 : 2, h1 = up === 2 ? 1 : 2;     // horizontal axes: x and (y or z)
  const P = (p) => {
    const a = p[0] - box.c[0], b = p[h1] - box.c[h1], v = p[up] - box.c[up];
    const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    const x1 = a * cy - b * sy, d1 = a * sy + b * cy;           // depth before pitch
    const yv = v * cp - d1 * sp, depth = v * sp + d1 * cp;
    const s = (Math.min(W, H) / box.r) * 0.45 * view.zoom;
    return [W / 2 + x1 * s, H / 2 - yv * s, depth];
  };
  ctx.clearRect(0, 0, W, H);
  // floor grid at the lowest marker height
  ctx.strokeStyle = "rgba(128,128,128,.25)"; ctx.lineWidth = 1;
  const g = box.r, step = niceStep(2 * g, 8);
  for (let i = -Math.ceil(g / step); i <= Math.ceil(g / step); i++) {
    for (const [p0, p1] of [[[i * step, -g], [i * step, g]], [[-g, i * step], [g, i * step]]]) {
      const A = [0, 0, 0], B = [0, 0, 0];
      A[0] = box.c[0] + p0[0]; A[h1] = box.c[h1] + p0[1]; A[up] = box.lo;
      B[0] = box.c[0] + p1[0]; B[h1] = box.c[h1] + p1[1]; B[up] = box.lo;
      const a = P(A), b = P(B); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
  }
  // force plates (grey quads) and the ground reaction force at the CoP (red arrow)
  if (plates && plates.list.length) {
    const ai = Math.min(plates.list[0].F[0].length - 1, Math.round(view.frame * plates.ratio));
    for (const pl of plates.list) {
      const q = pl.corners.map(P);
      ctx.fillStyle = "rgba(29,122,138,.28)"; ctx.strokeStyle = "rgba(29,160,170,.9)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); q.forEach((v, k) => (k ? ctx.lineTo(v[0], v[1]) : ctx.moveTo(v[0], v[1]))); ctx.closePath(); ctx.fill(); ctx.stroke();
      const cop = [pl.P[0][ai], pl.P[1][ai], pl.P[2][ai]];
      if (!cop.every(Number.isFinite)) continue;
      const s = plates.scale, tip = [cop[0] + pl.F[0][ai] * s, cop[1] + pl.F[1][ai] * s, cop[2] + pl.F[2][ai] * s];
      const a = P(cop), b = P(tip);
      ctx.strokeStyle = "#e5383b"; ctx.fillStyle = "#e5383b"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      ctx.beginPath(); ctx.moveTo(b[0], b[1]);
      ctx.lineTo(b[0] - 10 * Math.cos(ang - 0.4), b[1] - 10 * Math.sin(ang - 0.4)); ctx.lineTo(b[0] - 10 * Math.cos(ang + 0.4), b[1] - 10 * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(a[0], a[1], 3.5, 0, 2 * Math.PI); ctx.fill();
    }
  }
  const f = view.frame, pts = [];
  for (const m of mk) {
    const p = [ds.cols[m.x][f], ds.cols[m.y][f], ds.cols[m.z][f]];
    if (!p.every(Number.isFinite)) continue;
    const q = P(p); pts.push([q, m.name, m.hl]);
  }
  pts.sort((a, b) => a[0][2] - b[0][2]);
  ctx.font = "11px system-ui, sans-serif";
  for (const [q, name, hl] of pts) {
    const side = hl ? "#e0218a" : /^(L|l_|left)/.test(name) ? "#2f6fe4" : /^(R|r_|right)/.test(name) ? "#e8871a" : "#1d7a45";
    ctx.fillStyle = side; ctx.beginPath(); ctx.arc(q[0], q[1], hl ? 7 : 4, 0, 2 * Math.PI); ctx.fill();
    if (hl) { ctx.strokeStyle = side; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(q[0], q[1], 11, 0, 2 * Math.PI); ctx.stroke(); }
    if (view.labels || hl) { ctx.fillStyle = hl ? side : "rgba(128,128,128,.95)"; ctx.fillText(name, q[0] + 6, q[1] - 4); }
  }
  return pts.length;
}
export function markerBox(ds, mk, up, plates = []) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const pl of plates) for (const p of pl.corners) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; }
  const n = ds.time.length, step = Math.max(1, Math.floor(n / 200));
  for (const m of mk) for (let i = 0; i < n; i += step) {
    const p = [ds.cols[m.x][i], ds.cols[m.y][i], ds.cols[m.z][i]];
    if (!p.every(Number.isFinite)) continue;
    for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; }
  }
  if (!Number.isFinite(lo[0])) return null;
  const c = lo.map((v, k) => (v + hi[k]) / 2), r = Math.max(...hi.map((v, k) => v - lo[k])) || 1;
  return { c, r, lo: lo[up === "y" ? 1 : 2] };
}

// ============================================================== drawing
const escX = (s) => String(s).replace(/[&<>\x22]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function niceStep(span, target = 5) {
  const raw = span / target, mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) || mag;
}
/** At most ~2 points per pixel column: min and max of each bucket, so spikes survive. */
function decimate(x, y, buckets) {
  if (x.length <= buckets * 2) return [Array.from(x), Array.from(y)];
  const X = [], Y = [], per = x.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const s = Math.floor(b * per), e = Math.min(x.length, Math.floor((b + 1) * per));
    let lo = s, hi = s;
    for (let i = s; i < e; i++) { if (y[i] < y[lo] || !fin(y[lo])) lo = i; if (y[i] > y[hi] || !fin(y[hi])) hi = i; }
    for (const i of lo < hi ? [lo, hi] : [hi, lo]) { X.push(x[i]); Y.push(y[i]); }
  }
  return [X, Y];
}
/**
 * series: [{ x, y, color, label, dash, band:[lo,hi] }]. Returns { svg, map }
 * where map converts a pointer x (0..1 of width) to a data x for the readout.
 */
export function chartSVG({ series, xLabel = "s", yLabel = "", yLabelR = "", marks = [], equal = false, W = 640, H = 300, cursors = null, xRange = null }) {
  const hasR = series.some((s) => s.axis === "r");
  const L = 78, R = hasR ? 78 : 12, T = 18, B = 46;
  const xs = series.flatMap((s) => Array.from(s.x)).filter(fin);
  const ys = series.filter((s) => s.axis !== "r").flatMap((s) => [...Array.from(s.y), ...(s.band ? [...s.band[0], ...s.band[1]] : [])]).filter(fin);
  const ysR = series.filter((s) => s.axis === "r").flatMap((s) => Array.from(s.y)).filter(fin);
  if (!xs.length || !ys.length) return { svg: "", x0: 0, x1: 1 };
  let x0 = xRange ? xRange[0] : Math.min(...xs), x1 = xRange ? xRange[1] : Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (x1 - x0 < 1e-12) { x0 -= 1; x1 += 1; } if (y1 - y0 < 1e-12) { y0 -= 1; y1 += 1; }
  if (equal) { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, ax = (W - L - R) / (H - T - B); const sx = Math.max(x1 - x0, (y1 - y0) * ax), sy = sx / ax; x0 = cx - sx / 2; x1 = cx + sx / 2; y0 = cy - sy / 2; y1 = cy + sy / 2; }
  const ys0 = niceStep(y1 - y0); y0 = Math.floor(y0 / ys0) * ys0; y1 = Math.ceil(y1 / ys0) * ys0;
  const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - R), Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  // right axis: its own range, ticks drawn at the same heights as the left grid
  // as many decimals as the step has (0.25 -> 2), so -0.25 is not printed as -0.3
  const dp = (st) => (st < 1 ? Math.min(4, (String(+st.toPrecision(6)).split(".")[1] || "").length) : 0);
  let YR = Y, rTicks = "";
  if (hasR && ysR.length) {
    let r0 = Math.min(...ysR), r1 = Math.max(...ysR); if (r1 - r0 < 1e-12) { r0 -= 1; r1 += 1; }
    const n = Math.round((y1 - y0) / ys0), st = niceStep(r1 - r0, n);
    r0 = Math.floor(r0 / st) * st; r1 = r0 + st * n; while (r1 < Math.max(...ysR)) r1 += st;
    YR = (v) => T + (1 - (v - r0) / (r1 - r0)) * (H - T - B);
    const dpr = dp(st);
    for (let v = r0; v <= r1 + st / 2; v += st) rTicks += `<text x="${W - R + 6}" y="${(YR(v) + 5).toFixed(1)}" font-size="18" fill="var(--muted)">${v.toFixed(dpr)}</text>`;
  }
  let g = "";
  for (let v = y0; v <= y1 + ys0 / 2; v += ys0) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--line)"${Math.abs(v) < ys0 / 1e6 ? "" : ' stroke-dasharray="2 3"'}/><text x="${L - 5}" y="${(Y(v) + 4).toFixed(1)}" font-size="18" text-anchor="end" fill="var(--muted)">${v.toFixed(dp(ys0))}</text>`;
  const xs0 = niceStep(x1 - x0, 6);
  for (let v = Math.ceil(x0 / xs0) * xs0; v <= x1 + 1e-9; v += xs0) g += `<line x1="${X(v).toFixed(1)}" x2="${X(v).toFixed(1)}" y1="${T}" y2="${H - B}" stroke="var(--line)" stroke-dasharray="2 3"/><text x="${X(v).toFixed(1)}" y="${H - B + 22}" font-size="18" text-anchor="middle" fill="var(--muted)">${v.toFixed(dp(xs0))}</text>`;
  const buckets = W - L - R;
  const paths = series.map((s) => {
    let band = "";
    if (s.band) {
      const up = Array.from(s.x, (x, i) => `${X(x).toFixed(1)},${Y(s.band[1][i]).toFixed(1)}`);
      const dn = Array.from(s.x, (x, i) => `${X(x).toFixed(1)},${Y(s.band[0][i]).toFixed(1)}`).reverse();
      band = `<polygon points="${up.concat(dn).join(" ")}" fill="${s.color}" fill-opacity=".2" stroke="none"/>`;
    }
    const [px, py] = decimate(s.x, s.y, buckets), Yf = s.axis === "r" ? YR : Y;
    let d = "", pen = false;
    for (let i = 0; i < px.length; i++) { if (!fin(py[i]) || !fin(px[i])) { pen = false; continue; } d += `${pen ? "L" : "M"}${X(px[i]).toFixed(1)} ${Yf(py[i]).toFixed(1)}`; pen = true; }
    return `${band}<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.thin ? 1 : 1.6}"${s.dash ? ` stroke-dasharray="${typeof s.dash === "string" ? s.dash : "5 3"}"` : ""}${s.thin ? ' stroke-opacity=".45"' : ""}><title>${escX(s.label || "")}</title></path>`;
  }).join("");
  const mk = marks.filter(([x, y]) => fin(x) && fin(y)).map(([x, y]) => `<circle cx="${X(x).toFixed(1)}" cy="${Y(y).toFixed(1)}" r="4" fill="none" stroke="var(--warn)" stroke-width="1.8"/>`).join("");
  const cur = (cursors || []).map((c, i) => fin(c) ? `<g class="prCur" data-cur="${i}" transform="translate(${X(c).toFixed(1)},0)"><line x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--accent)" stroke-width="1.5"/><rect x="-9" y="${T - 2}" width="18" height="16" rx="3" fill="var(--accent)"/><text x="0" y="${T + 10}" font-size="13" fill="#fff" text-anchor="middle">${"AB"[i]}</text></g>` : "").join("");
  const svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;touch-action:pan-y" role="img" data-l="${L}" data-r="${R}" data-w="${W}" data-x0="${x0}" data-x1="${x1}">`
    + `<rect x="0" y="0" width="${W}" height="${H}" fill="var(--card)"/>${g}${rTicks}${paths}${mk}${cur}`
    + (hasR && yLabelR ? `<text x="${W - R - 4}" y="${T + 12}" font-size="17" text-anchor="end" fill="var(--muted)">${escX(yLabelR)}</text>` : "")
    + `<text x="${W - R}" y="${H - 4}" font-size="17" text-anchor="end" fill="var(--muted)">${escX(xLabel)}</text>`
    + (yLabel ? `<text x="${L + 4}" y="${T + 12}" font-size="17" fill="var(--muted)">${escX(yLabel)}</text>` : "")
    + `<line class="prCursor" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--muted)" stroke-width="1" visibility="hidden"/></svg>`;
  return { svg, x0, x1, L, R, W };
}

// ============================================================== the page
/**
 * Tools: forms that write commands. `f` fields: c = column, n = number, s = text.
 * Labels are i18n keys; the command words stay English (they are the language).
 */
export const TOOLS = [
  { group: "pr_gBasic", items: [
    { k: "pr_tSum", f: [], ui: "sum" },
    { k: "pr_tBwSet", f: [], ui: "bwab" },
    { k: "pr_tOffset", f: [], cmd: () => "step offset" },
    { k: "pr_tRectify", f: [], cmd: () => "step rectify" },
    { k: "pr_tSmooth", f: [["n", "pr_fSamples", 25]], cmd: (v) => `step smooth ${v[0]}` },
  ] },
  { group: "pr_gFilter", items: [
    { k: "pr_tHighpass", f: [["n", "pr_fCutoff", 20], ["n", "pr_fOrder", 4]], cmd: (v) => `step highpass ${v[0]} ${v[1]}` },
    { k: "pr_tBandpass", f: [["n", "pr_fLow", 20], ["n", "pr_fHigh", 450], ["n", "pr_fOrder", 4]], cmd: (v) => `step bandpass ${v[0]} ${v[1]} ${v[2]}` },
    { k: "pr_tLowpass", f: [["n", "pr_fCutoff", 10], ["n", "pr_fOrder", 4]], cmd: (v) => `step lowpass ${v[0]} ${v[1]}` },
  ] },
  { group: "pr_gCalc", note: "pr_calcNote", items: [
    { k: "pr_cStats", f: [], cmd: () => "calc stats" },
    { k: "pr_cArea", f: [], cmd: () => "calc area" },
    { k: "pr_cImpulse", f: [], cmd: () => "calc impulse" },
    { k: "pr_cFlight", f: [], cmd: () => "calc flight" },
    { k: "pr_cTime", f: [], cmd: () => "calc time" },
  ] },
];

/** Mount the page into `root`. `t` translates, `download(name, text|blob)` saves a file. */
export function mountProcess(root, { t, download }) {
  const P = makeProcessor();
  const S = P.S;
  let colFilter = "", out = [];
  /* The channel list is rebuilt on every render, which resets its scroll to
   * the top -- so ticking the tenth channel used to throw the list back to the
   * first. Remembered here and put back after the rebuild. */
  let chanScroll = 0;
  /* Series switched off by clicking the legend. Keyed by label, because that
   * is what the legend shows and what survives a re-render. Separate from the
   * tick boxes on purpose: a channel can stay ticked (and stay in the table
   * and the export) while being hidden from a crowded plot. */
  const hidden = new Set();
  const vis = { toolTab: 0, minmax: false, show3d: false, view: { yaw: 0.6, pitch: 0.35, zoom: 1, up: null, labels: false, frame: 0 }, playing: false, speed: 1, box: null, boxFor: null };
  const cursors = S.cursors;   // dataset name -> [tA, tB]; the engine reads them for "bw ab" / "quiet ab"

  const say = (r, line) => { out.unshift({ ok: r.ok, line, msg: r.msg }); out = out.slice(0, 30); };
  const exec = (line) => { const r = P.run(line); say(r, line); render(); return r; };

  // ---- what is plotted ---------------------------------------------------------
  const rootOf = (ds, k) => (ds.src && ds.src[k]) || k;
  function span(ds) {
    let i0 = 0, i1 = ds.time.length;
    if (S.win) { i0 = Math.max(0, ds.time.findIndex((v) => v >= S.win[0])); i1 = ds.time.findIndex((v) => v > S.win[1]); if (i1 < 0) i1 = ds.time.length; }
    return [i0, Math.max(i0 + 2, i1)];
  }
  function curOf(ds) {
    const [i0, i1] = span(ds), a = ds.time[i0], b = ds.time[i1 - 1];
    let c = cursors[ds.name];
    if (!c || !(c[0] >= a && c[0] <= b) || !(c[1] >= a && c[1] <= b)) c = cursors[ds.name] = [a + 0.1 * (b - a), a + 0.9 * (b - a)];
    return c;
  }
  /* raw = ticked channels (solid); proc = each one through the chain, dashed in the
     same colour, plus any column a command made from it. y arrays are full length. */
  let pipeErr = null;
  function plotted(ds) {
    const tree = channelTree(ds);
    const ticked = [...new Set(S.plot.cols.map((k) => rootOf(ds, k)))].filter((k) => ds.cols[k]);
    const raw = ticked.map((k, i) => ({ key: k, color: COLORS[i % COLORS.length], y: ds.cols[k] }));
    const proc = []; pipeErr = null;
    raw.forEach((r) => {
      if (S.pipe.length) {
        try { proc.push({ key: `${r.key} · ${t("pr_procShort")}`, parent: r.key, color: r.color, dash: "6 4", y: P.processed(ds, r.key) }); }
        catch (e) { pipeErr = e.message; }
      }
      (tree.derived[r.key] || []).forEach((d) => proc.push({ key: d, parent: r.key, base: ds.par && ds.par[d], color: r.color, dash: "2 3", y: ds.cols[d] }));
    });
    return { tree, raw, proc };
  }
  /** Min/max/mean between the cursors, and the processed-vs-raw differences. */
  function compareRows(ds, pl) {
    const [ta, tb] = curOf(ds).slice().sort((x, y) => x - y);
    let a = ds.time.findIndex((v) => v >= ta), b = ds.time.findIndex((v) => v > tb); if (b < 0) b = ds.time.length;
    const iA = Math.max(0, a), iB = Math.max(iA + 1, b);
    const st = (k) => {
      const y = typeof k === "string" ? ds.cols[k] : k; let mn = Infinity, mx = -Infinity, imn = iA, imx = iA, s = 0, n = 0;
      for (let i = iA; i < iB; i++) { const v = y[i]; if (!fin(v)) continue; if (v < mn) { mn = v; imn = i; } if (v > mx) { mx = v; imx = i; } s += v; n++; }
      return { min: mn, tmin: ds.time[imn], max: mx, tmax: ds.time[imx], mean: n ? s / n : NaN, range: mx - mn, atA: y[iA], atB: y[iB - 1] };
    };
    const rows = [];
    for (const r of pl.raw) {
      const s0r = st(r.y); rows.push({ name: r.key, kind: "raw", color: r.color, ...s0r });
      for (const p of pl.proc.filter((q) => q.parent === r.key)) {
        const s1 = st(p.y);
        // compared with what it was made from (e.g. Fz·lp10 with Fz, not with the downward plate signal)
        const s0 = p.base && ds.cols[p.base] && p.base !== r.key ? st(p.base) : s0r;
        rows.push({ name: p.key, kind: "proc", color: p.color, ...s1,
          dPeak: s0.max ? (100 * (s1.max - s0.max)) / Math.abs(s0.max) : NaN, dT: s1.tmax - s0.tmax });
      }
    }
    return { rows, ta, tb };
  }

  // ---- the plot card -------------------------------------------------------------
  function legendOf(series) {
    return  `<div class="sub prLegend" style="font-size:16px;display:flex;flex-wrap:wrap;gap:4px 12px;margin:2px 0 0">${series.map((s) => {
      const off = hidden.has(s.label);
      return `<button type="button" class="prLegItem" data-hide="${escX(s.label)}" title="${t(off ? "pr_legendShow" : "pr_legendHide")}"
        style="background:none;border:0;padding:0;margin:0;width:auto;font:inherit;color:inherit;cursor:pointer;opacity:${off ? ".4" : "1"}">
        <i style="display:inline-block;width:12px;height:0;border-top:2px ${s.dash ? (s.dash === "2 3" ? "dotted" : "dashed") : "solid"} ${s.color};vertical-align:middle"></i>
        <span style="${off ? "text-decoration:line-through" : ""}">${escX(s.label)}</span></button>`;
    }).join("")}</div>`;
  }

  /**
   * Centre-of-pressure column pairs in this dataset.
   *
   * A CoP is two columns that belong together -- the x and the y of one plate
   * -- and plotting them against time says almost nothing, while plotting them
   * against each other is the standard picture of a quiet-standing trial: the
   * sway path a clinician reads at a glance. The pairing is by name, which is
   * how C3D and .mot files carry it (FP1 CoPx / FP1 CoPy, COP_x / COP_y,
   * ground_force_px / _py).
   */
  function copPairs(ds) {
    const cols = Object.keys(ds.cols || {});
    const out2 = [];
    for (const k of cols) {
      const m = /^(.*?)(cop|cp|_p)[\s_]*x$/i.exec(k.trim());
      if (!m) continue;
      const y = cols.find((c) => c !== k && c.toLowerCase().replace(/\s+/g, "") === k.toLowerCase().replace(/\s+/g, "").replace(/x$/i, "y"));
      if (y) out2.push({ x: k, y, label: (m[1] || k).trim() || k });
    }
    return out2;
  }

  /* The CoP sway path: x against y with equal axes, never against time. The
   * plate's own millimetres, so the picture is the real size of the sway. */
  function copPlotHTML(ds) {
    const pairs = copPairs(ds);
    const [i0, i1] = span(ds);
    const series = pairs.map((p2, i) => ({
      x: ds.cols[p2.x].slice(i0, i1), y: ds.cols[p2.y].slice(i0, i1),
      color: COLORS[i % COLORS.length], label: p2.label,
    })).filter((q) => q.x.some(fin) && q.y.some(fin));
    const close = ` <button type="button" class="ghost" id="prCopClose" style="margin:0 0 0 6px;width:auto;padding:2px 10px;font-size:16px">${t("pr_backProc")}</button>`;
    if (!series.length) return `<div class="prPlotTitle">${t("pr_copTitle")}${close}</div><p class="note prEmpty">${t("pr_copEmpty")}</p>`;
    const shown = series.filter((q) => !hidden.has(q.label));
    const u = ds.units[pairs[0].x] || "mm";
    return `<div class="prPlotTitle">${t("pr_copTitle")}${close}</div>
      <div class="prPlot">${chartSVG({ series: shown, xLabel: `x (${u})`, yLabel: `y (${u})`, equal: true, H: 300 }).svg}</div>
      ${legendOf(series)}
      <p class="note">${t("pr_copNote")}</p>`;
  }

  function plotCardHTML(ds) {
    if (!S.plot.cols.length && !S.plot.curves && !S.plot.xy && !S.plot.cop) {
      let k = Object.keys(ds.cols)[0];
      try { if (D.verticalForceCandidates(ds).length) k = D.verticalForce(ds).col; } catch { /* no force */ }
      if (k) S.plot.cols = [k];
    }
    const pl = plotted(ds), [i0, i1] = span(ds);
    const x = ds.time.slice(i0, i1), xr = [ds.time[i0], ds.time[i1 - 1]];
    const cur = curOf(ds);
    const marksFor = (keys) => (keys.includes(S.plot.markCol) ? S.plot.marks.filter(([tm]) => tm >= xr[0] && tm <= xr[1]) : []);
    /* Clicking a legend entry hides that line. With a dozen channels on one
     * plot, finding the right tick box in the list is slower than tapping the
     * line you want gone -- and the one you want gone is often the one off the
     * top of the axis, whose tick box is nowhere near your eyes. */
    const legend = legendOf;

    /* The legend lists every series; only the shown ones are drawn, so a
     * hidden line can be brought back from the same place it was dismissed. */
    const plotBox = (id, title, series, unit, marks, extra = "", unitR = "") => {
      const shown = series.filter((q) => !hidden.has(q.label));
      return `<div class="prPlotTitle">${title}${extra}</div>${series.length
        ? `<div class="prPlot" id="${id}">${chartSVG({ series: shown, xLabel: t("pr_timeS"), yLabel: unit, yLabelR: unitR, marks, cursors: cur, xRange: xr, H: 250 }).svg}<div class="prReadout sub" style="font-size:16px;min-height:16px;margin:2px 0 0"></div></div>${legend(series)}`
        : `<p class="note prEmpty">${id === "prRaw" ? t("pr_tickToPlot") : t("pr_vNone")}</p>`}`;
    };
    const rawSeries = pl.raw.map((r) => ({ x, y: r.y.slice(i0, i1), color: r.color, label: r.key }));
    // min / max of every curve between the cursors, marked on the plot (Basic tab)
    const mmMarks = (list) => {
      if (!vis.minmax) return [];
      const [ta, tb] = cur.slice().sort((p1, p2) => p1 - p2), out2 = [];
      for (const q2 of list) {
        let lo = -1, hi = -1;
        for (let i = 0; i < ds.time.length; i++) { const tt = ds.time[i]; if (tt < ta || tt > tb || !fin(q2.y[i])) continue; if (lo < 0 || q2.y[i] < q2.y[lo]) lo = i; if (hi < 0 || q2.y[i] > q2.y[hi]) hi = i; }
        if (lo >= 0) out2.push([ds.time[lo], q2.y[lo]], [ds.time[hi], q2.y[hi]]);
      }
      return out2;
    };
    const units = (list) => [...new Set(list.map((s) => ds.units[s.key]).filter(Boolean))].join(", ");
    let bottom;
    if (S.plot.panels && S.plot.panels.length) {
      const clear = ` <button type="button" class="ghost" id="prResultClose" style="margin:0 0 0 6px;width:auto;padding:2px 10px;font-size:16px">${t("pr_backProc")}</button>`;
      bottom = S.plot.panels.map((pn, pi) => {
        const series = pn.series.map((q, i) => ({ ...q, color: q.color || COLORS[i % COLORS.length] }));
        return `<div class="prPlotTitle">${escX(pn.title)}${pi === 0 ? clear : ""}</div><div class="prPlot">${chartSVG({ series, xLabel: pn.xLabel || "", H: 260 }).svg}</div>${legend(series.filter((q) => !q.band || q.label))}`;
      }).join("");
    } else if (S.plot.cop) {
      bottom = copPlotHTML(ds);
    } else if (S.plot.curves || S.plot.xy) {
      const clear = ` <button type="button" class="ghost" id="prResultClose" style="margin:0 0 0 6px;width:auto;padding:2px 8px;font-size:16px">${t("pr_backProc")}</button>`;
      let ch;
      if (S.plot.curves) {
        const c = S.plot.curves, xx = Float64Array.from({ length: c.mean.length }, (_, i) => (100 * i) / (c.mean.length - 1));
        const series = c.all.map((y, i) => ({ x: xx, y, color: COLORS[(i + 1) % COLORS.length], thin: true, label: c.labels[i] }));
        series.push({ x: xx, y: c.mean, band: [c.mean.map((m, i) => m - c.sd[i]), c.mean.map((m, i) => m + c.sd[i])], color: COLORS[0], label: `${t("pr_meanSd")} (n = ${c.all.length})` });
        ch = chartSVG({ series, xLabel: "%", yLabel: c.name, H: 250 }).svg + legend([series[series.length - 1]]);
      } else {
        const [a, b] = S.plot.xy;
        ch = chartSVG({ series: [{ x: ds.cols[a].slice(i0, i1), y: ds.cols[b].slice(i0, i1), color: COLORS[0], label: `${b} vs ${a}` }], xLabel: a, yLabel: b, equal: true, H: 300 }).svg;
      }
      bottom = `<div class="prPlotTitle">${t("pr_result")}${clear}</div><div class="prPlot">${ch}</div>`;
    } else {
      // ÷ body weight: one axis in ×BW, the raw curve divided too. Any other change of unit
      // (% of max, d/dt, ∫dt): the processed curves on a second axis on the right.
      const rawUnit = units(pl.raw), cu = chainUnit(S.pipe, rawUnit);
      const bwN = S.massKg ? S.massKg * D.G : S.bw[ds.name];
      const asBw = cu.bw && cu.unit === "×BW" && bwN > 0, twoAxes = !asBw && cu.unit !== rawUnit && S.pipe.length > 0;
      const procSeries = pl.proc.length ? [
        ...pl.raw.map((r) => ({ x, y: asBw ? r.y.slice(i0, i1).map((v) => v / bwN) : r.y.slice(i0, i1), color: r.color, label: `${r.key} (${t("pr_raw").toLowerCase()})`, thin: true })),
        ...pl.proc.map((p) => ({ x, y: p.y.slice(i0, i1), color: p.color, dash: p.dash, label: p.key, axis: twoAxes && !p.base && p.dash === "6 4" ? "r" : undefined }))] : [];
      bottom = plotBox("prProc", t("pr_processed"), procSeries, asBw ? "×BW" : rawUnit, [...marksFor(pl.proc.map((p) => p.key)), ...(twoAxes || asBw ? [] : mmMarks(pl.proc))],
        pipeErr ? ` <span style="color:var(--warn);font-weight:400">${escX(pipeErr)}</span>` : "", twoAxes ? `${cu.unit} →` : "");
    }
    const cmp = pl.raw.length ? compareRows(ds, pl) : null;
    const f = (v) => (fin(v) ? r3(v) : "–");
    const cmpHTML = cmp ? `<div class="prCmp"><div class="prPlotTitle" style="margin-top:0">${t("pr_cmpTitle", { a: f(cmp.ta), b: f(cmp.tb) })}</div>
      <div style="overflow-x:auto"><table><thead><tr><th></th><th>${t("pr_min")}</th><th>${t("pr_atT")}</th><th>${t("pr_max")}</th><th>${t("pr_atT")}</th><th>${t("pr_mean")}</th><th>${t("pr_range")}</th><th>A</th><th>B</th><th>${t("pr_peakChange")}</th><th>${t("pr_peakShift")}</th></tr></thead><tbody>${
      cmp.rows.map((r) => `<tr${r.kind === "raw" ? ' class="prCmpRaw"' : ""}><td><i style="display:inline-block;width:10px;height:0;border-top:2px solid ${r.color};vertical-align:middle"></i> ${escX(r.name)}</td><td>${f(r.min)}</td><td>${f(r.tmin)}</td><td>${f(r.max)}</td><td>${f(r.tmax)}</td><td>${f(r.mean)}</td><td>${f(r.range)}</td><td>${f(r.atA)}</td><td>${f(r.atB)}</td><td>${r.kind === "proc" ? `${f(r.dPeak)} %` : ""}</td><td>${r.kind === "proc" ? `${f(r.dT)} s` : ""}</td></tr>`).join("")}</tbody></table></div>
      <button type="button" class="ghost" id="prZoomCur" style="margin:6px 0 0;width:auto;padding:4px 10px;font-size:16px">${t("pr_zoomCur")}</button></div>` : "";
    const mk = markerTriplets(ds);
    const chans = pl.tree.raw.filter((k) => !colFilter || k.toLowerCase().includes(colFilter.toLowerCase()));
    return `<div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b>${escX(ds.name)}</b>
        ${mk.length ? `<button type="button" class="${vis.show3d ? "" : "ghost"}" id="prShow3d" style="margin:0;width:auto;padding:4px 10px;font-size:16px">${t("pr_v3d")} (${mk.length})</button>` : ""}</div>
      <div class="row" style="margin-top:8px;align-items:flex-end;gap:8px">
        <div><label for="prT0">${t("pr_from")}</label><input id="prT0" type="number" step="any" value="${S.win ? S.win[0] : ""}" placeholder="${(+ds.time[0]).toFixed(2)}"></div>
        <div><label for="prT1">${t("pr_to")}</label><input id="prT1" type="number" step="any" value="${S.win ? S.win[1] : ""}" placeholder="${(+ds.time[ds.time.length - 1]).toFixed(2)}"></div>
        <div><button type="button" class="ghost" id="prWinAll" style="margin:0">${t("pr_whole")}</button></div>
      </div>
      ${vis.show3d && mk.length ? markers3dHTML(ds, mk) : ""}
      <div class="prVis">
        <div class="prChanCol">
          <input id="prColFilter" type="search" placeholder="${t("pr_filterCols")}" value="${escX(colFilter)}">
          <div class="row" style="gap:6px;margin:4px 0 2px">
            <button type="button" class="ghost" id="prColAll" style="margin:0;width:auto;padding:4px 10px;font-size:15.5px">${t("pr_selectAll")}</button>
            <button type="button" class="ghost" id="prColNone" style="margin:0;width:auto;padding:4px 10px;font-size:15.5px">${t("pr_clearSel")}</button>
          </div>
          ${copPairs(ds).length ? `<button type="button" class="ghost" id="prCop" style="margin:2px 0 4px;width:auto;padding:4px 10px;font-size:15.5px">${t("pr_copPlot")}</button>` : ""}
          <div class="prChanList">${chans.map((k) => `<label class="prCol"><input type="checkbox" data-col="${escX(k)}"${S.plot.cols.some((c) => rootOf(ds, c) === k) ? " checked" : ""}> ${escX(k)}${pl.tree.derived[k] ? ` <span class="sub" style="font-size:15px">→ ${pl.tree.derived[k].length}</span>` : ""}${ds.units[k] ? ` <span class="sub" style="font-size:15px">(${escX(ds.units[k])})</span>` : ""}</label>`).join("") || `<p class="note">${t("pr_noCols")}</p>`}</div>
          ${ds.meta?.text ? `<p class="note" style="margin:6px 0 0">${t("pr_textCols")}: ${Object.keys(ds.meta.text).map(escX).join(", ")}</p>` : ""}
        </div>
        <div class="prPlots">
          ${plotBox("prRaw", t("pr_raw"), rawSeries, units(pl.raw), [...marksFor(pl.raw.map((r) => r.key)), ...mmMarks(pl.raw)])}
          ${bottom}
          <div class="row" style="margin-top:8px;gap:8px"><button type="button" class="ghost" id="prCsv" style="margin:0">${t("pr_saveCsv")}</button><button type="button" class="ghost" id="prPng" style="margin:0">${t("pr_savePng")}</button>${ds.kind === "c3d" ? `<button type="button" class="ghost" id="prC3d" style="margin:0">${t("pr_saveC3d")}</button>` : ""}</div>
          ${cmpHTML}
        </div>
      </div>
    </div>`;
  }

  /* the analog half of the same C3D (force plates), loaded alongside the markers */
  function analogOf(ds) {
    if (ds.meta && ds.meta.platesRaw) return ds;
    const base = ds.name.replace(/ · markers$/, "");
    return S.ds.find((d) => d !== ds && d.meta && d.meta.platesRaw && d.name.replace(/ · analog$/, "") === base) || null;
  }
  function markersOf(ds) {
    if (ds.meta && ds.meta.markers) return ds;
    const base = ds.name.replace(/ · analog$/, "");
    return S.ds.find((d) => d !== ds && d.meta && d.meta.markers && d.name.replace(/ · markers$/, "") === base) || null;
  }
  /* Save C3D: markers (with any added marker) + analog channels + plates + events, over the From/To window.
     The processing chain is applied to the current file's channels, as Save CSV does. */
  function c3dOf(ds) {
    const mds = markersOf(ds), ads = analogOf(ds);
    const proc = (d, k) => (d === ds && S.pipe.length ? P.processed(d, k) : d.cols[k]);
    const base = mds || ads, [i0, i1] = span(base), t0 = base.time[i0];
    const rate = mds ? mds.fs : ads.fs;
    const markers = mds ? markerTriplets(mds).map((m) => ({ name: m.name, x: proc(mds, m.x).slice(i0, i1), y: proc(mds, m.y).slice(i0, i1), z: proc(mds, m.z).slice(i0, i1) })) : [];
    let analog = null, plates = [];
    if (ads) {
      const ratio = mds ? Math.max(1, Math.round(ads.fs / mds.fs)) : 1, a0 = i0 * ratio, a1 = Math.min(ads.time.length, i1 * ratio);
      const derived = /^FP\d+ (Fx|Fy|Fz|Mx|My|Mz|CoPx|CoPy)$/;
      const raw = ads.meta.platesRaw || [], plateArrs = new Set(raw.flatMap((p) => p.channels));
      const channels = Object.keys(ads.cols).filter((k) => !derived.test(k) && !(ads.src && ads.src[k]) && !plateArrs.has(ads.cols[k]))
        .map((k) => ({ name: k, unit: ads.units[k] || "", y: proc(ads, k).slice(a0, a1) }));
      raw.forEach((p, k) => {
        if (p.corners.length < 12) return;
        const idx = ["Fx", "Fy", "Fz", "Mx", "My", "Mz"].map((nm, j) => channels.push({ name: `FP${k + 1}_${nm}`, unit: j < 3 ? "N" : "Nmm", y: p.channels[j].slice(a0, a1) }) - 1);
        plates.push({ corners: p.corners, origin: p.origin, channels: idx });
      });
      analog = { ratio, channels };
    }
    const events = ((mds && mds.meta.events) || []).map((e) => ({ ...e, t: e.t - t0 })).filter((e) => e.t >= 0 && e.t <= base.time[i1 - 1] - t0);
    return writeC3d({ rate, markers, units: (mds && mds.units[markerTriplets(mds)[0]?.x]) || "mm", analog, plates, events });
  }
  function markers3dHTML(ds, mk) {
    const n = ds.time.length;
    if (vis.view.up == null) vis.view.up = ds.kind === "trc" ? "y" : "z";
    vis.view.frame = Math.min(vis.view.frame, n - 1);
    const np = platesLab(analogOf(ds)).length;
    return `<div class="pr3d" style="margin-top:10px"><div class="prPlotTitle">${t("pr_v3d")} (${mk.length})${np ? ` · ${t("pr_v3dPlates", { n: np })}` : ""}</div>
      <canvas id="prCanvas" style="width:100%;height:min(62vh,560px);display:block;background:#0f1720;border:1px solid var(--line);border-radius:10px;touch-action:none;cursor:grab;margin-top:6px"></canvas>
      <p class="note" style="margin:4px 0 6px">${t("pr_vDrag")}</p>
      <div class="row" style="gap:8px;align-items:center">
        <button type="button" id="prPlay" style="margin:0;width:auto;padding:6px 14px">${vis.playing ? t("pr_pause") : t("pr_play")}</button>
        <input id="prFrame" type="range" min="0" max="${n - 1}" value="${vis.view.frame}" style="flex:1">
        <span id="prFrameT" class="sub" style="font-size:16px;min-width:64px;text-align:right">${(+ds.time[vis.view.frame]).toFixed(2)} s</span></div>
      <div class="row" style="gap:12px;align-items:center;margin-top:6px;font-size:15px">
        <label>${t("pr_up")} <select id="prUp" style="width:auto;display:inline-block">${["z", "y"].map((a) => `<option${vis.view.up === a ? " selected" : ""}>${a}</option>`).join("")}</select></label>
        <label>${t("pr_speed")} <select id="prSpeed" style="width:auto;display:inline-block">${[0.25, 0.5, 1, 2].map((v) => `<option value="${v}"${vis.speed === v ? " selected" : ""}>${v}×</option>`).join("")}</select></label>
        <label><input type="checkbox" id="prLabels"${vis.view.labels ? " checked" : ""} style="width:auto;display:inline-block;min-height:0"> ${t("pr_labels")}</label>
        <button type="button" class="ghost" id="prTrc" style="margin:0;width:auto;padding:4px 10px">${t("pr_saveTrc")}</button></div>
      ${addMarkerHTML(mk)}</div>`;
  }
  function addMarkerHTML(mk) {
    const a = vis.add, names = mk.map((m) => m.name);
    const opt = (cur) => names.map((nm) => `<option${nm === cur ? " selected" : ""}>${escX(nm)}</option>`).join("");
    if (!a) return `<button type="button" class="ghost" id="prAddMk" style="margin:8px 0 0;width:auto;padding:6px 12px">＋ ${t("pr_addMk")}</button>`;
    const loc = a.method === "avg" && a.local && a.from.length >= 3;
    const ax = loc ? [`${a.from[0]}→${a.from[1]}`, "⊥ (in plane)", `⊥ ${a.from[0]}-${a.from[1]}-${a.from[2]}`] : (vis.view.up === "y" ? ["X", "Y (up)", "Z"] : ["X", "Y", "Z (up)"]);
    return `<div class="prAddMk" style="margin-top:10px;border-top:1px solid var(--line);padding-top:8px">
      <b>${t("pr_addMk")}</b> <span class="sub" style="font-size:14px">${t("pr_addMkNote")}</span>
      <div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:6px">
        <label>${t("pr_mkName")} <input id="prMkName" type="text" value="${escX(a.name)}" style="width:110px"></label>
        <label>${t("pr_mkMethod")} <select id="prMkMethod" style="width:auto"><option value="avg"${a.method === "avg" ? " selected" : ""}>${t("pr_mkAvg")}</option><option value="mirror"${a.method === "mirror" ? " selected" : ""}>${t("pr_mkMirror")}</option></select></label>
      </div>
      ${a.method === "mirror" ? `<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:6px">
        <label>${t("pr_mkSrc")} <select id="prMkSrc" style="width:auto">${opt(a.src)}</select></label>
        <label>${t("pr_mkPlane")} <select id="prMkA" style="width:auto">${opt(a.a)}</select> – <select id="prMkB" style="width:auto">${opt(a.b)}</select></label></div>`
      : `<div style="margin-top:6px"><span class="sub" style="font-size:14px">${t("pr_mkFrom")}</span>
        <div style="display:flex;flex-wrap:wrap;gap:2px 12px;max-height:120px;overflow:auto;margin-top:2px">${names.map((nm) => `<label style="font-size:14px"><input type="checkbox" data-mkfrom="${escX(nm)}"${a.from.includes(nm) ? " checked" : ""} style="width:auto;min-height:0"> ${escX(nm)}${a.from.includes(nm) ? ` <small class="sub">${a.from.indexOf(nm) + 1}</small>` : ""}</label>`).join("")}</div>
        <label style="font-size:14px;display:block;margin-top:4px"><input type="checkbox" id="prMkLocal"${a.local ? " checked" : ""} style="width:auto;min-height:0"> ${t("pr_mkLocal")}</label>
        ${a.local && a.from.length < 3 ? `<p class="sub" style="font-size:14px;margin:2px 0">${t("pr_mkLocal3")}</p>` : ""}</div>`}
      <div style="margin-top:6px">${[0, 1, 2].map((j) => `<div class="row" style="gap:8px;align-items:center;margin:2px 0"><span style="min-width:110px;font-size:14px">${t("pr_mkOff")} ${ax[j]}</span>
        <input type="range" min="-300" max="300" step="1" value="${a.off[j]}" data-mkoff="${j}" style="flex:1"><input type="number" step="1" value="${a.off[j]}" data-mkoffn="${j}" style="width:80px"> <span class="sub" style="font-size:14px">mm</span></div>`).join("")}</div>
      <p class="sub" id="prMkInfo" style="font-size:14px;margin:4px 0"></p>
      <div class="row" style="gap:8px"><button type="button" id="prMkSave" style="margin:0;width:auto;padding:6px 14px">${t("pr_mkSave")}</button>
        <button type="button" class="ghost" id="prMkCancel" style="margin:0;width:auto;padding:6px 14px">${t("cancel")}</button></div></div>`;
  }

  // ---- tools: one row each, the button first --------------------------------------
  function toolsHTML(ds) {
    const keys = ds ? Object.keys(ds.cols) : [];
    const pl = ds ? plotted(ds) : { raw: [], proc: [] };
    const pre = [...pl.proc.map((p) => p.key), ...pl.raw.map((r) => r.key)];
    const colSel = (id, pick) => `<select id="${id}">${["@fz", ...keys].map((k) => `<option value="${escX(k)}"${k === pick ? " selected" : ""}>${escX(k === "@fz" ? t("pr_autoFz") : k)}</option>`).join("")}</select>`;
    const tabs = `<div class="prTabs">${TOOLS.map((g, gi) => `<button type="button" class="${gi === vis.toolTab ? "" : "ghost"}" data-ttab="${gi}">${t(g.group)}</button>`).join("")}</div>`;
    const chain = `<div class="prChain"><b>${t("pr_steps")}</b> ${S.pipe.length ? S.pipe.map((st, i) => `<span class="prChip">${i + 1}. ${escX(stepLabel(st))} <button type="button" data-unstep="${i + 1}" aria-label="${t("pr_remove")}">×</button></span>`).join("")
      + ` <button type="button" class="ghost" id="prStepsClear" style="margin:0;width:auto;padding:4px 12px">${t("pr_clearSteps")}</button>` : `<span class="sub">${t("pr_noSteps")}</span>`}</div>`;
    return chain + tabs + [TOOLS[vis.toolTab]].map((g) => { const gi = vis.toolTab; return `<div class="prGroup">${g.note ? `<p class="note" style="margin:6px 0 4px">${t(g.note)}</p>` : ""}${g.items.map((it, ii) => {
      const id = `prT${gi}_${ii}`; let ci = 0;
      const fields = it.f.map(([type, lbl, def, pick], fi) => `<label>${t(lbl)} ${type === "c"
        ? colSel(`${id}_${fi}`, pick === "fz" ? (keys.find((k) => /^(Fz|Fz_N|Fz \(N\))$/i.test(k)) || "@fz")
          : pick === "fy" ? (keys.find((k) => /(^|[ ._-])Fy(_N)?$/.test(k) && !/·/.test(k)) || "")
          : pl.raw[ci] ? (ci++ === 0 ? pl.raw[0].key : pre[ci - 1]) : "")
        : `<input id="${id}_${fi}" type="${type === "n" ? "number" : "text"}" step="any" value="${escX(pick === "mass" ? (S.massKg ?? "") : (def ?? ""))}"${type === "n" ? ' class="prNum"' : ""}${pick === "mass" ? ' placeholder="kg"' : ""}>`}</label>`).join("");
      const on = it.ui === "minmax" && vis.minmax;
      return `<div class="prToolRow"><button type="button" data-tool="${gi}_${ii}"${it.ui === "minmax" && !on ? ' class="ghost"' : ""}>${t(it.k)}${it.ui ? (on ? " ✓" : "") : ""}</button>${fields}</div>`;
    }).join("")}</div>`; }).join("");
  }

  /* Jump height from impulse: the force with the impulse shaded, and the centre-of-mass velocity. */
  function jumpCardHTML(j) {
    const fs = j.fs, a = Math.max(0, j.iOnset - Math.round(0.3 * fs)), b = Math.min(j.F.length, j.iTakeoff + Math.round(0.15 * fs));
    const x = Float64Array.from({ length: b - a }, (_, i) => (a + i) / fs), F = j.F.slice(a, b), bwL = x.map(() => j.bw);
    const inPhase = (lo, hi) => (arr, fill) => Array.from(arr, (vv, i) => (a + i >= lo && a + i < hi ? vv : fill));
    const ecc = inPhase(j.iOnset, j.iLow), con = inPhase(j.iLow, j.iTakeoff);
    const forceSeries = [
      { label: `${t("pr_jEcc")} (${r3(j.eccImpulse)} N·s)`, x, y: bwL, color: "#e8871a", thin: true, band: [ecc(F.map((vv) => Math.min(vv, j.bw)), j.bw), ecc(F.map((vv) => Math.max(vv, j.bw)), j.bw)] },
      { label: `${t("pr_jCon")} (${r3(j.conImpulse)} N·s)`, x, y: bwL, color: "#2f6fe4", thin: true, band: [con(F.map((vv) => Math.min(vv, j.bw)), j.bw), con(F.map((vv) => Math.max(vv, j.bw)), j.bw)] },
      { label: `${j.channel} (N)`, x, y: F, color: "#888" },
    ];
    const vx = Float64Array.from({ length: Math.min(b, j.v.length) - a }, (_, i) => (a + i) / fs);
    const vSeries = [{ label: t("pr_jVel"), x: vx, y: j.v.slice(a, Math.min(b, j.v.length)), color: "#1d7a45" }];
    const marks = [[j.tLow, 0], [j.tTakeoff, j.vTakeoff]];
    const leg = (series) => `<div class="sub" style="display:flex;flex-wrap:wrap;gap:4px 14px;margin:2px 0 0">${series.map((q) => `<span><i style="display:inline-block;width:12px;height:${q.band ? 10 : 0}px;${q.band ? `background:${q.color};opacity:.4` : `border-top:2px solid ${q.color}`};vertical-align:middle"></i> ${escX(q.label)}</span>`).join("")}</div>`;
    const big = (label, val, unit, main) => `<div class="prJumpStat${main ? " main" : ""}"><span>${label}</span><b>${val}<small> ${unit}</small></b></div>`;
    return `<div class="card"><b>${t("pr_jTitle")}</b>
      <div class="prJumpStats">${big(t("pr_jHeight"), r3(100 * j.height), "cm", true)}${big(t("pr_jTakeoffV"), r3(j.vTakeoff), "m/s")}${
        j.flightHeight != null ? big(t("pr_jFlightH"), r3(100 * j.flightHeight), "cm") : ""}${big(t("pr_jConImp"), r3(j.conImpulse), "N·s")}</div>
      <p class="note" style="margin:4px 0 8px">${t("pr_jNote", { bw: r3(j.bw), low: r3(j.tLow), to: r3(j.tTakeoff), v: r3(j.vTakeoff), h: r3(100 * j.height) })}</p>
      <div class="prPlotTitle">${t("pr_jForce")}</div>${chartSVG({ series: forceSeries, xLabel: t("pr_timeS"), yLabel: "N", H: 250, xRange: [x[0], x[x.length - 1]] }).svg}${leg(forceSeries)}
      <div class="prPlotTitle">${t("pr_jVel")}</div>${chartSVG({ series: vSeries, xLabel: t("pr_timeS"), yLabel: "m/s", marks, H: 230, xRange: [x[0], x[x.length - 1]] }).svg}${leg(vSeries)}
    </div>`;
  }

  function render() {
    const open = [];
    const ds = P.current();
    root.innerHTML = `
    <div class="card">
      <div class="labHead" style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <b style="font-size:16px">${t("pr_title")}</b>
        <span style="display:flex;gap:6px">
          ${document.documentElement.dataset.fromSim ? `<button type="button" class="ghost labSimBtn" style="margin:0;width:auto;padding:6px 12px">${t("pr_backSim")}</button>` : ""}
          <button type="button" class="ghost labBackBtn" style="margin:0;width:auto;padding:6px 12px">${t("labBack")}</button>
          <button type="button" class="ghost labHomeBtn" style="margin:0;width:auto;padding:6px 12px">${t("labHome")}</button>
        </span>
      </div>
      <p class="note" style="margin:4px 0 10px">${t("pr_intro")}</p>
      <label class="prDrop" for="prFiles"><input id="prFiles" type="file" multiple style="display:none"
        accept=".csv,.txt,.tsv,.mot,.sto,.trc,.c3d,.xlsx,.xlsm,.zip,.docx">${t("pr_drop")}</label>
      <label class="ghost prFolderBtn" style="display:inline-block;margin:6px 0 0;cursor:pointer;padding:6px 12px;border:1px solid var(--line);border-radius:8px">📁 ${t("pr_folder")}<input id="prFolder" type="file" webkitdirectory multiple style="display:none"></label>
      ${S.ds.length ? `<div class="prFiles">${S.ds.map((d, i) => `<div class="prFile${i === S.cur ? " sel" : ""}">
        <button type="button" class="ghost" data-use="${i + 1}" style="margin:0;text-align:left">${i + 1} · ${escX(d.name)}
          <span class="sub" style="font-size:15.5px;display:block;margin:0">${d.fs ? `${+d.fs.toFixed(2)} Hz · ` : ""}${d.time.length} ${t("pr_samples")} · ${Object.keys(d.cols).length} ${t("pr_columns")}${d.meta?.noTime ? " · " + t("pr_noTime") : ""}</span></button>
        <button type="button" class="ghost" data-del="${i}" aria-label="${t("pr_remove")}" style="margin:0;width:auto;padding:6px 10px">×</button></div>`).join("")}</div>` : ""}
    </div>
    ${S.docx ? docCardHTML() : ""}
    ${ds ? plotCardHTML(ds) : ""}
    ${ds ? `<div class="card"><b>${t("pr_tools")}</b><p class="note" style="margin:4px 0 6px">${t("pr_toolsNote")}</p>${toolsHTML(ds)}</div>` : ""}
    ${ds && S.jump && S.jump.file === ds.name ? jumpCardHTML(S.jump) : ""}
    <div class="card">
      <b>${t("pr_commands")}</b>
      <form id="prCmdForm" style="display:flex;gap:6px;margin-top:8px" autocomplete="off">
        <input id="prCmd" type="text" spellcheck="false" autocapitalize="off" placeholder="lowpass Fz 10" style="flex:1;font-family:ui-monospace,Consolas,monospace">
        <button type="submit" style="margin:0;width:auto;padding:0 16px">${t("pr_run")}</button>
      </form>
      ${out.length ? `<div class="osimLog" style="max-height:150px">${out.map((o) => `<div style="${o.ok ? "" : "color:var(--warn)"}">&gt; ${escX(o.line)}${o.msg ? `\n  ${escX(o.msg)}` : ""}</div>`).join("")}</div>` : ""}
    </div>
    ${S.results.length ? `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><b>${t("pr_results")}</b>
      <span><button type="button" class="ghost" id="prResCsv" style="margin:0;width:auto;padding:6px 10px">${t("pr_saveCsv")}</button>
      <button type="button" class="ghost" id="prResClear" style="margin:0;width:auto;padding:6px 10px">${t("pr_clear")}</button></span></div>
      <div style="overflow-x:auto;max-height:340px;margin-top:8px"><table style="font-size:16px"><thead><tr><th>${t("pr_file")}</th><th>${t("pr_measure")}</th><th>${t("pr_value")}</th><th></th></tr></thead><tbody>${
        S.results.slice().reverse().map((r) => `<tr><td>${escX(r.file.replace(/ · .*/, ""))}</td><td>${escX(r.measure)}</td><td style="text-align:right">${escX(r.value)}</td><td>${escX(r.unit)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}
    <p class="note" style="margin:6px 4px 0">${t("pr_honest")}</p>`;
    root.querySelectorAll(".prGroup").forEach((d, i) => { if (open[i] !== undefined) d.open = open[i]; });
    wire(ds);
  }

  /* Word .docx -> preview with typeable form boxes -> print to PDF (src/docx.js) */
  function docCardHTML() {
    return `<div class="card prDocCard"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
      <b>${escX(S.docx.name)}</b>
      <span style="display:flex;gap:6px"><button type="button" id="prDocPdf" style="margin:0;width:auto;padding:6px 14px">${t("pr_docPdf")}</button>
      <button type="button" class="ghost" id="prDocClose" style="margin:0;width:auto;padding:6px 12px">${t("pr_docClose")}</button></span></div>
      <p class="note" style="margin:4px 0 8px">${t("pr_docNote")}${S.docx.fields ? ` (${S.docx.fields})` : ""}</p>
      <div class="prDocView"><style>${S.docx.css}</style>${S.docx.html}</div></div>`;
  }
  async function loadDocx(f) {
    const r = await docxToHtml(await f.arrayBuffer());
    S.docx = { name: f.name, html: r.html, css: r.css.replace(/@page[^}]*}/, ""), page: r.css, fields: r.fields.length, vals: {} };
    say({ ok: true, msg: `${r.fields.length} ${t("pr_docFields")}` }, `load ${f.name}`);
  }

  async function load(files) {
    for (const f of files) {
      if (/\.docx$/i.test(f.name)) { try { await loadDocx(f); } catch (e) { say({ ok: false, msg: e.message }, `load ${f.name}`); } continue; }
      try {
        const list = await readAny(f); P.add(list);
        // open on something: the first few channels of the new file
        /* the plot card picks the first channel (the loaded force plate if any) */
        say({ ok: true, msg: list.map((d) => `${d.name}: ${Object.keys(d.cols).length} ${t("pr_columns")}`).join("\n") }, `load ${f.name}`);
      } catch (e) { say({ ok: false, msg: e.message }, `load ${f.name}`); }
    }
    render();
  }

  function svgForExport(svgs, titles) {
    const W = 720; let y = 0, body = "";
    svgs.forEach((s, i) => {
      const vb = s.getAttribute("viewBox").split(" ").map(Number), h = vb[3];
      body += `<text x="8" y="${y + 18}" font-size="17" font-weight="600" fill="#222">${escX(titles[i])}</text>`;
      body += s.outerHTML.replace("<svg ", `<svg x="0" y="${y + 24}" width="${W}" height="${h}" `);
      y += h + 30;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}"><rect width="${W}" height="${y}" fill="#fff"/>${body}</svg>`
      .replace(/var\(--card\)/g, "#fff").replace(/var\(--line\)/g, "#ddd").replace(/var\(--muted\)/g, "#666").replace(/var\(--warn\)/g, "#b4540f").replace(/var\(--accent\)/g, "#2d706c")
      .replace(/<line class="prCursor"[^>]*\/>/g, "");
  }

  /* "plot ..." resets the result views, which the tick boxes must not do --
   * ticking a channel while a result is open should leave the result alone. */
  function keepingResult(fn) {
    const keep = { curves: S.plot.curves, xy: S.plot.xy, panels: S.plot.panels, cop: S.plot.cop };
    fn();
    Object.assign(S.plot, keep);
    render();
  }

  function wire(ds) {
    const q = (s) => root.querySelector(s);
    q("#prFiles").onchange = (e) => load([...e.target.files]);
    const dv = q(".prDocView");
    if (dv) {   // keep what was typed across re-renders
      const v = S.docx.vals;
      dv.querySelectorAll("input,select").forEach((el) => {
        if (el.id in v) { if (el.type === "checkbox") el.checked = v[el.id]; else el.value = v[el.id]; }
        el.oninput = el.onchange = () => { v[el.id] = el.type === "checkbox" ? el.checked : el.value; };
      });
      q("#prDocPdf").onclick = () => printDocx(dv.querySelector(".dxDoc"), S.docx.page, S.docx.name.replace(/\.docx$/i, ""));
      q("#prDocClose").onclick = () => { S.docx = null; render(); };
    }
    // a whole folder (e.g. one saved by BioFeedback / Record): every data file in it, sub-folders too
    q("#prFolder").onchange = (e) => {
      const fs = [...e.target.files].filter((f) => /\.(csv|txt|tsv|mot|sto|trc|c3d|xlsx|xlsm)$/i.test(f.name) && !/(^|\/)\./.test(f.webkitRelativePath || f.name));
      load(fs.map((f) => (f.webkitRelativePath ? new File([f], f.webkitRelativePath, { type: f.type }) : f)));
    };
    const drop = q(".prDrop");
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); load([...e.dataTransfer.files]); };
    root.querySelectorAll("[data-use]").forEach((b) => { b.onclick = () => exec(`use ${b.dataset.use}`); });
    root.querySelectorAll("[data-del]").forEach((b) => { b.onclick = () => { P.remove(+b.dataset.del); render(); }; });
    q("#prCmdForm").onsubmit = (e) => { e.preventDefault(); const v = q("#prCmd").value; if (v.trim()) { exec(v); root.querySelector("#prCmd")?.focus(); } };
    if (q("#prRunAll")) q("#prRunAll").onclick = () => {
      const lines = q("#prRecipe").value.split("\n").map((l) => l.trim()).filter((l) => l && !/^(use|all)\b/i.test(l));
      const keep = S.cur;
      for (let i = 0; i < S.ds.length; i++) { S.cur = i; for (const l of lines) { const r = P.run(l); if (!r.ok) say(r, `${S.ds[i].name}: ${l}`); } }
      S.cur = keep; say({ ok: true, msg: `${lines.length} × ${S.ds.length}` }, t("pr_runAll")); render();
    };
    if (q("#prRecipeSave")) q("#prRecipeSave").onclick = () => download("process_recipe.txt", q("#prRecipe").value);
    if (q("#prResCsv")) q("#prResCsv").onclick = () => download("process_results.csv", P.resultsCsv());
    if (q("#prResClear")) q("#prResClear").onclick = () => { S.results.length = 0; render(); };
    if (!ds) return;
    const setWin = () => { const a = q("#prT0").value, b = q("#prT1").value; if (a !== "" && b !== "") exec(`window ${a} ${b}`); };
    q("#prT0").onchange = setWin; q("#prT1").onchange = setWin;
    q("#prWinAll").onclick = () => exec("window all");
    if (q("#prZoomCur")) q("#prZoomCur").onclick = () => { const c = curOf(ds).slice().sort((x, y) => x - y); exec(`window ${r3(c[0])} ${r3(c[1])}`); };
    if (q("#prResultClose")) q("#prResultClose").onclick = () => { S.plot.curves = null; S.plot.xy = null; S.plot.panels = null; S.plot.cop = null; render(); };
    if (q("#prShow3d")) q("#prShow3d").onclick = () => { vis.show3d = !vis.show3d; vis.playing = false; render(); };
    /* Put the channel list back where it was: a tick must not scroll the list. */
    const list = root.querySelector(".prChanList");
    if (list) { list.scrollTop = chanScroll; list.onscroll = () => { chanScroll = list.scrollTop; }; }
    if (q("#prColAll")) q("#prColAll").onclick = () => {
      // Everything the search box is currently showing, not every column in
      // the file: with a filter typed, "select all" means all of these.
      const ks = [...root.querySelectorAll("[data-col]")].map((c) => c.dataset.col);
      keepingResult(() => exec(`plot ${ks.map(quote).join(" ")}`.trim()));
    };
    if (q("#prColNone")) q("#prColNone").onclick = () => { hidden.clear(); keepingResult(() => exec("plot")); };
    if (q("#prCop")) q("#prCop").onclick = () => { S.plot.cop = true; S.plot.curves = null; S.plot.xy = null; S.plot.panels = null; render(); };
    if (q("#prCopClose")) q("#prCopClose").onclick = () => { S.plot.cop = null; render(); };
    root.querySelectorAll("[data-hide]").forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.hide;
        if (hidden.has(k)) hidden.delete(k); else hidden.add(k);
        render();
      };
    });
    const f = q("#prColFilter");
    f.oninput = () => { colFilter = f.value; const pos = f.selectionStart; render(); const g = root.querySelector("#prColFilter"); g.focus(); g.setSelectionRange(pos, pos); };
    root.querySelectorAll("[data-col]").forEach((c) => {
      c.onchange = () => {
        const k = c.dataset.col, now = [...new Set(S.plot.cols.map((x) => rootOf(ds, x)))];
        const next = c.checked ? [...now.filter((x) => x !== k), k] : now.filter((x) => x !== k);
        keepingResult(() => exec(`plot ${next.map(quote).join(" ")}`.trim()));
      };
    });
    root.querySelectorAll("[data-ttab]").forEach((b) => { b.onclick = () => { vis.toolTab = +b.dataset.ttab; render(); }; });
    root.querySelectorAll("[data-unstep]").forEach((b) => { b.onclick = () => exec(`step remove ${b.dataset.unstep}`); });
    if (q("#prStepsClear")) q("#prStepsClear").onclick = () => exec("step clear");
    root.querySelectorAll("[data-tool]").forEach((b) => {
      b.onclick = () => {
        const [gi, ii] = b.dataset.tool.split("_").map(Number), it = TOOLS[gi].items[ii];
        if (it.ui === "minmax") { vis.minmax = !vis.minmax; render(); return; }
        if (it.ui === "sum") {
          const ks = plotted(ds).raw.map((r) => r.key);
          if (ks.length < 2) { say({ ok: false, msg: t("pr_sumNeedTwo") }, "sum"); render(); return; }
          const line = `sum ${ks.map(quote).join(" ")}`; q("#prCmd").value = line; exec(line); return;
        }
        if (it.ui === "bwab") {
          const ks = plotted(ds).raw.map((r) => r.key);
          // two plates ticked: body weight from their sum
          if (ks.length > 1) { const r1 = P.run(`sum ${ks.map(quote).join(" ")}`); say(r1, `sum ${ks.map(quote).join(" ")}`); }
          const k = plotted(ds).raw[0]; const line = `bw ab ${quote(k ? k.key : "@fz")}`; q("#prCmd").value = line; exec(line); return;
        }
        const v = it.f.map((_, fi) => root.querySelector(`#prT${gi}_${ii}_${fi}`).value);
        const lines = [].concat(it.cmd(v));
        for (const line of lines.slice(0, -1)) say(P.run(line), line);
        q("#prCmd").value = lines[lines.length - 1]; exec(lines[lines.length - 1]);
      };
    });
    if (q("#prCsv")) q("#prCsv").onclick = () => {
      // every channel of the file, through the processing chain, over the current window
      const [i0, i1] = span(ds), keys = channelTree(ds).raw, cols = {};
      try { for (const k of keys) cols[k] = (S.pipe.length ? P.processed(ds, k) : ds.cols[k]).slice(i0, i1); }
      catch (e) { say({ ok: false, msg: e.message }, t("pr_saveCsv")); render(); return; }
      download(`${ds.name.replace(/[^\w.-]+/g, "_")}_${S.pipe.length ? "processed" : "raw"}.csv`, toCsv({ time: ds.time.slice(i0, i1), cols }, keys));
    };
    if (q("#prC3d")) q("#prC3d").onclick = () => {
      try {
        const nm = ds.name.replace(/ · (markers|analog)$/, "").replace(/\.c3d$/i, "").replace(/[^\w.-]+/g, "_");
        download(`${nm}_${S.pipe.length ? "processed" : "export"}.c3d`, new Blob([c3dOf(ds)], { type: "application/octet-stream" }));
        say({ ok: true, msg: `${nm}.c3d` }, t("pr_saveC3d"));
      } catch (e) { say({ ok: false, msg: e.message }, t("pr_saveC3d")); }
      render();
    };
    if (q("#prPng")) q("#prPng").onclick = () => {
      const svgs = [...root.querySelectorAll(".prPlots .prPlot svg")];
      const titles = [...root.querySelectorAll(".prPlots .prPlotTitle")].map((e) => e.firstChild.textContent);
      if (!svgs.length) return;
      const text = svgForExport(svgs, titles);
      const img = new Image(), url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
      img.onload = () => {
        const c = document.createElement("canvas"); c.width = img.width * 2; c.height = img.height * 2;
        const g = c.getContext("2d"); g.scale(2, 2); g.drawImage(img, 0, 0); URL.revokeObjectURL(url);
        c.toBlob((b) => download(`${ds.name.replace(/[^\w.-]+/g, "_")}_plot.png`, b), "image/png");
      };
      img.src = url;
    };
    // hover readout + draggable cursors, on both plots
    for (const svg of root.querySelectorAll(".prPlots .prPlot svg")) {
      const box = svg.closest(".prPlot"), ro = box.querySelector(".prReadout"), line = svg.querySelector(".prCursor");
      const W = +svg.dataset.w, L = +svg.dataset.l, R = +svg.dataset.r, x0 = +svg.dataset.x0, x1 = +svg.dataset.x1;
      const toT = (e) => { const rc = svg.getBoundingClientRect(); const px = ((e.clientX - rc.left) / rc.width) * W; return [px, x0 + ((px - L) / (W - L - R)) * (x1 - x0)]; };
      const isTime = !!svg.querySelector(".prCur");
      let drag = null;
      svg.onpointerdown = (e) => {
        if (!isTime) return;
        // press anywhere: the nearer cursor jumps there and follows the pointer
        const [px, tm] = toT(e), c = curOf(ds);
        if (px < L || px > W - R) return;
        const k = Math.abs(c[0] - tm) <= Math.abs(c[1] - tm) ? 0 : 1;
        drag = k; e.preventDefault();
        try { svg.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
        svg.onpointermove(e);
      };
      svg.onpointermove = (e) => {
        const [px, tm] = toT(e); if (px < L || px > W - R) return;
        if (drag != null) {
          const c = curOf(ds); c[drag] = Math.max(x0, Math.min(x1, tm));
          const tx = L + ((c[drag] - x0) / (x1 - x0)) * (W - L - R);
          root.querySelectorAll(`.prPlots .prCur[data-cur="${drag}"]`).forEach((g) => g.setAttribute("transform", `translate(${tx.toFixed(1)},0)`));
        }
        if (!ro || !isTime) return;
        const i = Math.max(0, Math.min(ds.time.length - 1, ds.time.findIndex((v) => v >= tm)));
        // the plotted series themselves: a processed one ("X · processed") is not a column of the file, so
        // ds.cols[key] was undefined and the readout threw on every pointer move. Built once per plot, not per move.
        if (!box._series) { const pl = plotted(ds); box._series = box.id === "prRaw" ? pl.raw : pl.proc; }
        ro.textContent = `${r3(ds.time[i])} s — ${box._series.filter((r) => r.y).map((r) => `${r.key}: ${r3(r.y[i])}`).join(" · ")}`;
        line.setAttribute("x1", px); line.setAttribute("x2", px); line.setAttribute("visibility", "visible");
      };
      svg.onpointerup = () => { if (drag != null) { drag = null; render(); } };
    }
    wire3d(ds);
  }

  function wire3d(ds) {
    const cv = root.querySelector("#prCanvas"); if (!cv) { vis.playing = false; return; }
    const mk = markerTriplets(ds), key = ds.name + vis.view.up, an = analogOf(ds), plList = platesLab(an);
    const plates = plList.length ? { list: plList, ratio: an.fs / (ds.fs || an.fs), scale: 0.5 } : null;   // 0.5 mm per N
    if (vis.boxFor !== key) { vis.box = markerBox(ds, mk, vis.view.up, plList); vis.boxFor = key; }
    const draw = () => {
      const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
      const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      let dsD = ds, mkD = mk;
      if (vis.add) {                                  // the marker being built, drawn live in pink
        const v = virtualMarker(ds, mk, vis.add), nm = (vis.add.name || "NEW") + " *";
        dsD = { ...ds, cols: { ...ds.cols, [nm + " X"]: v.x, [nm + " Y"]: v.y, [nm + " Z"]: v.z } };
        mkD = [...mk, { name: nm, x: nm + " X", y: nm + " Y", z: nm + " Z", hl: true }];
        const info = root.querySelector("#prMkInfo"), f = vis.view.frame;
        if (info) info.textContent = Number.isFinite(v.x[f]) ? `${t("pr_mkAt")}: ${[v.x[f], v.y[f], v.z[f]].map((q) => q.toFixed(1)).join(", ")} · ${Array.from(v.x).filter(Number.isFinite).length}/${v.x.length} ${t("pr_samples")}` : t("pr_mkNone");
      }
      if (vis.box) drawMarkers(ctx, r.width, r.height, dsD, mkD, vis.view, vis.box, plates);
      const fr = root.querySelector("#prFrame"), ft = root.querySelector("#prFrameT");
      if (fr) fr.value = vis.view.frame; if (ft) ft.textContent = `${(+ds.time[vis.view.frame]).toFixed(2)} s`;
      // the 3D frame as the vertical bar on the time plots below
      const tf = +ds.time[vis.view.frame];
      for (const svg of root.querySelectorAll(".prPlots .prPlot svg")) {
        const line = svg.querySelector(".prCursor"); if (!line || !svg.querySelector(".prCur")) continue;
        const W = +svg.dataset.w, L = +svg.dataset.l, R = +svg.dataset.r, x0 = +svg.dataset.x0, x1 = +svg.dataset.x1;
        if (!(tf >= x0 && tf <= x1)) { line.setAttribute("visibility", "hidden"); continue; }
        const px = L + ((tf - x0) / (x1 - x0)) * (W - L - R);
        line.setAttribute("x1", px); line.setAttribute("x2", px); line.setAttribute("visibility", "visible");
      }
    };
    draw();
    let drag = null;
    cv.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = (e) => { if (!drag) return; vis.view.yaw += (e.clientX - drag[0]) * 0.01; vis.view.pitch = Math.max(-1.5, Math.min(1.5, vis.view.pitch + (e.clientY - drag[1]) * 0.01)); drag = [e.clientX, e.clientY]; draw(); };
    cv.onpointerup = () => { drag = null; };
    cv.onwheel = (e) => { e.preventDefault(); vis.view.zoom = Math.max(0.2, Math.min(8, vis.view.zoom * (e.deltaY < 0 ? 1.1 : 0.9))); draw(); };
    root.querySelector("#prFrame").oninput = (e) => { vis.view.frame = +e.target.value; draw(); };
    root.querySelector("#prUp").onchange = (e) => { vis.view.up = e.target.value; render(); };
    root.querySelector("#prSpeed").onchange = (e) => { vis.speed = +e.target.value; };
    root.querySelector("#prLabels").onchange = (e) => { vis.view.labels = e.target.checked; draw(); };
    const q = (sel) => root.querySelector(sel);
    q("#prTrc").onclick = () => download(`${ds.name.replace(/ · .*/, "").replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "_")}.trc`, markersToTrc(ds, markerTriplets(ds), ds.name));
    if (q("#prAddMk")) q("#prAddMk").onclick = () => {
      const nm = mk.map((m) => m.name), pick = (re) => nm.find((x) => re.test(x)) || nm[0];
      vis.add = { name: "NEW", method: "avg", from: [], local: true, off: [0, 0, 0], src: nm[0], a: pick(/^L.*ASI/i), b: pick(/^R.*ASI/i) }; render();
    };
    if (vis.add) {
      const A = vis.add;
      q("#prMkName").oninput = (e) => { A.name = e.target.value.trim().replace(/\s+/g, "_"); draw(); };
      q("#prMkMethod").onchange = (e) => { A.method = e.target.value; render(); };
      for (const [id, k] of [["#prMkSrc", "src"], ["#prMkA", "a"], ["#prMkB", "b"]]) if (q(id)) q(id).onchange = (e) => { A[k] = e.target.value; draw(); };
      root.querySelectorAll("[data-mkfrom]").forEach((c) => { c.onchange = () => { const nmk = c.dataset.mkfrom; A.from = c.checked ? [...A.from, nmk] : A.from.filter((x) => x !== nmk); render(); }; });
      if (q("#prMkLocal")) q("#prMkLocal").onchange = (e) => { A.local = e.target.checked; render(); };
      root.querySelectorAll("[data-mkoff]").forEach((r2) => { r2.oninput = () => { const j = +r2.dataset.mkoff; A.off[j] = +r2.value; q(`[data-mkoffn="${j}"]`).value = r2.value; draw(); }; });
      root.querySelectorAll("[data-mkoffn]").forEach((r2) => { r2.oninput = () => { const j = +r2.dataset.mkoffn; A.off[j] = +r2.value || 0; q(`[data-mkoff="${j}"]`).value = A.off[j]; draw(); }; });
      q("#prMkCancel").onclick = () => { vis.add = null; render(); };
      q("#prMkSave").onclick = () => {
        const nm = A.name || "NEW";
        if (mk.some((m) => m.name === nm)) { alert(t("pr_mkExists", { name: nm })); return; }
        const v = virtualMarker(ds, mk, A), u = ds.units[mk[0].x] || "mm";
        for (const [ax, arr] of [["X", v.x], ["Y", v.y], ["Z", v.z]]) { ds.cols[`${nm} ${ax}`] = arr; ds.units[`${nm} ${ax}`] = u; }
        const how = A.method === "mirror" ? `mirror ${A.src} ${A.a} ${A.b}` : `${A.local && A.from.length >= 3 ? "relative to" : "avg"} ${A.from.join(" ")}`;
        say({ ok: true, msg: `${nm}: ${how}${A.off.some(Boolean) ? ` + [${A.off.join(", ")}] mm` : ""}` }, `addmarker ${nm}`);
        vis.add = null; vis.boxFor = null; render();
      };
    }
    root.querySelector("#prPlay").onclick = (e) => {
      vis.playing = !vis.playing; e.target.textContent = vis.playing ? t("pr_pause") : t("pr_play");
      if (!vis.playing) return;
      let last = performance.now(), acc = 0;
      const tick = (now) => {
        if (!vis.playing || !cv.isConnected) { vis.playing = false; return; }
        acc += ((now - last) / 1000) * vis.speed * (ds.fs || 100); last = now;
        const step = Math.floor(acc); acc -= step;
        if (step) { vis.view.frame = (vis.view.frame + step) % ds.time.length; draw(); }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
  }

  render();
  return { P, render, load };
}
