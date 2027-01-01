/**
 * trainsummary.js -- the training summary charts: what the last week or month
 * of training looked like, one question at a time.
 *
 *   time       when in the day you train (a smoothed curve over 24 h)
 *   intensity  how heavy the sets were, as a multiple of body weight
 *   weekday    how much was done on each day of the week
 *   movements  which movements the work went into
 *   rest       how many days you usually leave between training days
 *   balance    which muscle groups the work went into (a radar)
 *   (weight    the body-weight timeline -- same menu, drawn by dashboard.js)
 *
 * Everything here is counting and smoothing of what was logged -- nothing is
 * estimated. Each chart says what it is made of ("from 14 sets") so a curve
 * drawn through three sets is not read like one drawn through thirty.
 *
 * Pure: takes collectDays()'s map, returns numbers; dashboard.js draws them.
 */

import { REGIONS, REGION_EXERCISES, regionsFor } from "./bodymap.js";
import { netVerticalKg } from "./loaddir.js";
import { liftedKg } from "./energy.js";

/* "weight" is drawn from the weigh-ins (weight.js), not from here; it is in
 * the list because it is picked from the same menu. */
export const SUMMARY_CHARTS = ["weight", "time", "intensity", "weekday", "movements", "rest", "balance"];
export const SUMMARY_WINDOWS = { week: 7, month: 30, year: 365 };

const pad = (n) => String(n).padStart(2, "0");
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The training days inside the last `n` days up to and including `today`. */
export function windowDays(days, n, today = new Date()) {
  const out = [];
  const cur = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  for (let i = 0; i < n; i++) {
    const d = days.get(keyOf(cur));
    if (d) out.push(d);
    cur.setDate(cur.getDate() - 1);
  }
  return out.reverse();
}

/** Local clock time of an ISO timestamp, in hours (14.5 = 14:30), or null. */
function hourOf(iso) {
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? null : t.getHours() + t.getMinutes() / 60;
}

/**
 * When in the day: one point per set (at its recording time) and one per
 * cardio activity, smoothed with a Gaussian that wraps around midnight -- a
 * 23:30 session and a 00:30 one are an hour apart, not twenty-three.
 * Returns `curve` (96 points, one per 15 min, peak = 1), the `peak` hour and
 * how many points it rests on.
 */
export function timeOfDay(list, { bandwidthH = 0.75, steps = 96 } = {}) {
  const hours = [];
  for (const d of list) {
    for (const s of d.sets || []) { const h = hourOf(s.at); if (h !== null) hours.push(h); }
    for (const c of d.cardio || []) { const h = hourOf(c.at); if (h !== null) hours.push(h); }
  }
  if (!hours.length) return { n: 0, curve: [], peak: null };
  const curve = [];
  for (let i = 0; i < steps; i++) {
    const x = (24 * i) / steps;
    let v = 0;
    for (const h of hours) {
      let dx = Math.abs(x - h);
      dx = Math.min(dx, 24 - dx);                         // around the clock
      v += Math.exp(-0.5 * (dx / bandwidthH) ** 2);
    }
    curve.push(v);
  }
  const max = Math.max(...curve);
  const peakI = curve.indexOf(max);
  return { n: hours.length, curve: curve.map((v) => v / max), peak: (24 * peakI) / steps };
}

/**
 * How heavy: each set's total load as a multiple of body weight -- body plus
 * added load minus assistance. A bodyweight push-up is 1.0x, a squat with a
 * bar of your own weight 2.0x, a band-assisted pull-up below 1. Sets without a
 * body mass cannot be placed and are left out (and counted as such).
 * Bins of 0.1x from 0 to 3x; anything above goes in the last bin.
 */
export function intensity(list, { binW = 0.1, maxX = 3 } = {}) {
  const nb = Math.round(maxX / binW);
  const bins = new Array(nb).fill(0);
  let n = 0, skipped = 0, sum = 0;
  for (const d of list) {
    for (const s of d.sets || []) {
      const m = Number(s.massKg);
      if (!(m > 0)) { skipped++; continue; }
      const x = (m + netVerticalKg(s)) / m;   // a sideways pull is not weight
      if (!Number.isFinite(x) || x < 0) { skipped++; continue; }
      bins[Math.min(nb - 1, Math.floor(x / binW + 1e-9))]++;
      n++; sum += x;
    }
  }
  return { n, skipped, bins, binW, maxX, mean: n ? sum / n : null };
}

/** Reps and sets per day of the week, Monday first. */
export function weekdayVolume(list) {
  const reps = new Array(7).fill(0), sets = new Array(7).fill(0), minutes = new Array(7).fill(0);
  for (const d of list) {
    const [y, m, dd] = d.key.split("-").map(Number);
    const w = (new Date(y, m - 1, dd).getDay() + 6) % 7;   // Monday = 0
    for (const s of d.sets || []) { reps[w] += s.reps || 0; sets[w]++; }
    minutes[w] += Math.round((d.cardioSeconds || 0) / 60);
  }
  return { reps, sets, minutes };
}

/** Reps and sets per movement, biggest first. */
export function movementMix(list) {
  const by = new Map();
  for (const d of list) {
    for (const s of d.sets || []) {
      if (!s.activity) continue;
      const r = by.get(s.activity) || { activity: s.activity, reps: 0, sets: 0 };
      r.reps += s.reps || 0; r.sets++;
      by.set(s.activity, r);
    }
  }
  return [...by.values()].sort((a, b) => b.reps - a.reps || b.sets - a.sets);
}

/**
 * Days between consecutive training days in the window: 1 = the next day,
 * 2 = one rest day between, and so on (7+ in the last bin). The first training
 * day in the window is measured from the one before it, when there is one.
 */
export function restGaps(days, n, today = new Date()) {
  const all = [...days.keys()].sort();
  const cur = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const from = new Date(cur); from.setDate(from.getDate() - n + 1);
  const lo = keyOf(from), hi = keyOf(cur);
  const inWin = all.filter((k) => k >= lo && k <= hi);
  const before = all.filter((k) => k < lo).pop();
  const seq = before ? [before, ...inWin] : inWin;
  const bins = new Array(7).fill(0);                    // 1..6, 7+
  const toDate = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  let sum = 0, count = 0;
  for (let i = 1; i < seq.length; i++) {
    const gap = Math.round((toDate(seq[i]) - toDate(seq[i - 1])) / 86400000);
    if (gap < 1) continue;
    bins[Math.min(7, gap) - 1]++;
    sum += gap; count++;
  }
  return { bins, n: count, mean: count ? sum / count : null, days: inWin.length };
}

/* The groups a radar can have an axis for.
 *
 * `core` is in REGION_EXERCISES with an empty list -- the app cannot track a
 * core movement yet -- and an axis pinned at zero forever reads as a training
 * hole rather than a gap in what BioScout measures. It is left out until
 * something trains it. */
export const BALANCE_REGIONS = REGIONS.filter((r) => REGION_EXERCISES[r].length);

/**
 * Reps per muscle group over the window, for the balance radar.
 *
 * A rep counts once for EVERY group its movement trains: a squat rep is a rep
 * for the quads and a rep for the glutes, because it is. So the axes do not
 * sum to the session's rep count and are not meant to -- the shape is what
 * carries, not the total, and a movement that trains three groups genuinely
 * does more work than one that trains one.
 *
 * What it cannot see: load. Ten bodyweight squats and ten with 60 kg are the
 * same ten reps here. Intensity is its own chart.
 *
 * Returns { regions: [{region, reps}] in BALANCE_REGIONS order, sets, max }.
 */
export function muscleBalance(list) {
  const by = new Map(BALANCE_REGIONS.map((r) => [r, 0]));
  let sets = 0;
  for (const d of list) {
    for (const s of d.sets || []) {
      if (!s.activity || !s.reps) continue;
      const regs = regionsFor(s.activity).filter((r) => by.has(r));
      if (!regs.length) continue;      // a movement no group claims (walk, run)
      sets++;
      for (const r of regs) by.set(r, by.get(r) + s.reps);
    }
  }
  const regions = BALANCE_REGIONS.map((r) => ({ region: r, reps: by.get(r) }));
  return { regions, sets, max: Math.max(0, ...regions.map((r) => r.reps)) };
}

/** How many weeks a window of `n` days stands for: from the first training ever when that is inside it, at least one. */
export function weeksIn(days, n, today = new Date()) {
  const first = [...days.keys()].sort()[0]; if (!first) return n / 7;
  const [y, m, d] = first.split("-").map(Number), had = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(y, m - 1, d)) / 86400000) + 1;
  return Math.max(1, Math.min(n, had) / 7);
}
/** Sets a week per muscle group, most first. A set counts for every group its movement trains, as in the studies the
 *  12 to 20 range comes from (Baz-Valle et al. 2022). Runs, walks and sports have no sets and are not in it. */
export function weeklySets(list, weeks = 1) {
  const by = new Map(BALANCE_REGIONS.map((r) => [r, 0]));
  for (const d of list) for (const s of d.sets || []) if (s.activity) for (const r of regionsFor(s.activity)) if (by.has(r)) by.set(r, by.get(r) + 1);
  return [...by].map(([region, n]) => ({ region, sets: n / weeks })).sort((a, b) => b.sets - a.sets);
}
/** kg moved in one rep: liftedKg, and for the movements it has no entry for (deadlift, curl, row, press ...) the load
 *  itself, with the part of the body that goes up with it: head, arms and trunk in a deadlift, all but the shins in a lunge. */
const BODY_PART = { deadlift: 0.68, lunge: 0.85 };
const movedKg = (s) => liftedKg(s) ?? Math.max(0, (Number(s.massKg) || 0) * (BODY_PART[s.activity] || 0) + (netVerticalKg(s) || 0));
/** The exercises with the most volume: reps times the weight that moved (the moving part of the body, plus or minus the
 *  load). `massKg` stands in where a set has no body weight. Without any weight they go by reps. */
export function topExercises(list, n = 3, massKg = null) {
  const by = new Map();
  for (const d of list) for (const s of d.sets || []) {
    if (!s.activity || !(s.reps > 0) || !regionsFor(s.activity).length) continue;
    const r = by.get(s.activity) || { activity: s.activity, kg: 0, reps: 0, sets: 0 };
    r.kg += s.reps * movedKg(s.massKg > 0 ? s : { ...s, massKg }); r.reps += s.reps; r.sets++;
    by.set(s.activity, r);
  }
  return [...by.values()].sort((a, b) => b.kg - a.kg || b.reps - a.reps).slice(0, n);
}
