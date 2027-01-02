/**
 * musclework.js -- training volume per muscle group as muscle work: force times length change, in joules.
 *
 * For every step of a rep the joint moments are shared over the muscles by static optimisation (least sum of
 * (F / Fmax)^2 that balances every joint), and each muscle's force is multiplied by how much it shortened or lengthened
 * in that step: the sum over its joints of moment arm times rotation. Shortening under force is concentric work,
 * lengthening under force eccentric; the total is the two added. Because the forces balance the moments, the muscles'
 * net work equals the joints' work, which equals the weight lifted times its rise (tests/test_musclework.mjs).
 *
 * WHERE THE MOMENTS COME FROM
 *   measured   a filmed set whose mean curves hold leg moments and angles (profiles.js `wave`, one leg, doubled)
 *   worked out everything else, plans included: the posture at the top and the bottom of the exercise (MOVES) with the
 *              body's segment masses (Winter) and the added load on it, moved slowly. Without speed the way down costs
 *              what the way up does, so the two halves are alike.
 *
 * LIMITS. Two dimensions. Leg strengths and moment arms are the Rajagopal 2015 / GPK models', grouped; the arms' are
 * rounded from Holzbaur et al. 2005. In the arm exercises the share between shoulder and elbow (`sh`) is an assumption.
 * A hold has no length change and so no work, however hard it is: a plank counts as zero, and so does the trunk in a
 * deadlift. Runs, walks and sports are left out, as in the sets-a-week figure.
 */
import { netVerticalKg } from "./loaddir.js";
import { regionsFor } from "./bodymap.js";

const G = 9.80665, RAD = Math.PI / 180, STEPS = 24;
const at = (tab, from, step, x) => { const u = Math.max(0, Math.min(tab.length - 1, (x - from) / step)), i = Math.min(tab.length - 2, Math.floor(u)); return tab[i] + (tab[i + 1] - tab[i]) * (u - i); };
const hip = (...t) => (q) => at(t, 0, 20, q.hip), knee = (...t) => (q) => at(t, 0, 20, q.knee), ankle = (...t) => (q) => at(t, -40, 10, q.ankle), flat = (v) => () => v;
/* region, Fmax (N, one side), moment arm (m) per joint, extension (plantar flexion) positive. Angles in degrees: hip and
 * knee flexion, ankle dorsiflexion positive. */
const LEG = [
  { r: "glutes", f: 3338, hip: hip(0.0621, 0.0582, 0.0536, 0.0461, 0.0377, 0.03, 0.0234) },
  { r: "adductors", f: 2389, hip: hip(0.0087, 0.0224, 0.0323, 0.0374, 0.0377, 0.0337, 0.0263) },
  { r: "hamstrings", f: 4105, hip: hip(0.0457, 0.0563, 0.0591, 0.0549, 0.045, 0.0308, 0.014), knee: knee(-0.0318, -0.0376, -0.0431, -0.0444, -0.0408, -0.0318, -0.0184) },
  { r: "hamstrings", f: 557, knee: knee(-0.0213, -0.0261, -0.0326, -0.0389, -0.0405, -0.0282, -0.0022) },
  { r: "hipflex", f: 2448, hip: hip(-0.0285, -0.0305, -0.0336, -0.0373, -0.0384, -0.0329, -0.006) },
  { r: "quads", f: 2192, hip: hip(-0.0343, -0.0445, -0.0503, -0.0504, -0.0439, -0.031, -0.0128), knee: knee(0.0473, 0.047, 0.0437, 0.0392, 0.0292, 0.0192, 0.0297) },
  { r: "quads", f: 9594, knee: knee(0.0424, 0.0438, 0.0387, 0.0335, 0.0238, 0.0188, 0.0281) },
  { r: "calves", f: 4691, knee: flat(-0.02), ankle: ankle(0.0382, 0.0415, 0.0434, 0.044, 0.0431, 0.0411, 0.038, 0.034) },
  { r: "calves", f: 7925, ankle: ankle(0.0356, 0.0369, 0.0371, 0.0362, 0.0343, 0.0315, 0.028, 0.0238) },
  { r: "shin", f: 1227, ankle: ankle(-0.0315, -0.035, -0.038, -0.0406, -0.0426, -0.0438, -0.044, -0.0425) },
];
/* The arm, by what the shoulder does: push (arms forward, across the chest), lift (arms up), pull (arms down or back).
 * `sho` and `elb` are arms in the working direction; a muscle with a negative one works against it. */
const ELBOW_FLEX = [{ r: "biceps", f: 1060, elb: flat(0.036), sho: flat(0) }, { r: "biceps", f: 1249, elb: flat(0.025) }];
const TRI = [{ r: "triceps", f: 799, elb: flat(0.021), sho: flat(0) }, { r: "triceps", f: 1249, elb: flat(0.021) }];
const ARM = {
  push: [{ r: "chest", f: 1270, sho: flat(0.045) }, { r: "shoulders", f: 1143, sho: flat(0.03) }, ...TRI],
  lift: [{ r: "shoulders", f: 2285, sho: flat(0.03) }, { r: "chest", f: 364, sho: flat(0.015) }, ...TRI],
  pull: [{ r: "back", f: 1485, sho: flat(0.035) }, { r: "shoulders", f: 260, sho: flat(0.03) }, { r: "chest", f: 515, sho: flat(0.015) }, ...ELBOW_FLEX],
  curl: ELBOW_FLEX,
};

/* Body, as parts of the body mass and height. */
const M = { shank: 0.0465, thigh: 0.1, trunk: 0.578, arm: 0.05 }, L = { shank: 0.246, thigh: 0.245, trunk: 0.288 };
/* What each exercise does. leg: posture at the bottom (shank lean and knee flexion, degrees; straight at the top, the hip follows from balance),
 * `hands` when the weight hangs from them, `one` on one leg, `over` where the weight is over the foot (parts of height before the ankle; a lunge has the back foot too), `fly` a jump (rise above standing, m). The others: `rise`,
 * how far the weight travels (parts of height), `body`, the part of the body that goes with it, and the joints' ranges. */
const MOVES = {
  squat: { leg: [30, 108] }, slsquat: { leg: [24, 82], one: true }, lunge: { leg: [8, 88], one: true, over: -0.05 }, deadlift: { leg: [10, 72], hands: true },
  cmj: { leg: [26, 75], fly: 0.25 }, sj: { leg: [28, 85], fly: 0.23 },
  bridge: { hipOnly: [65, 0], knee: [90, 90], rise: 0.17, body: 0.55 }, kickback: { hipOnly: [60, 0], knee: [60, 20], rise: 0.2, body: 0.13 },
  heelraise: { calf: [10, -30], rise: 0.05, body: 1 },
  pushup: { arm: "push", sh: 0.6, rise: 0.2, body: 0.65, sho: 75, elb: 90 }, dip: { arm: "push", sh: 0.5, rise: 0.19, body: 0.95, sho: 65, elb: 90 },
  ohpress: { arm: "lift", sh: 0.55, rise: 0.31, body: 0.07, sho: 110, elb: 110 }, raise: { arm: "lift", sh: 1, rise: 0.36, body: 0.045, sho: 85, elb: 0 },
  pullup: { arm: "pull", sh: 0.6, rise: 0.3, body: 1, sho: 120, elb: 110 }, row: { arm: "pull", sh: 0.6, rise: 0.2, body: 0.06, sho: 75, elb: 85 },
  curl: { arm: "curl", sh: 0, rise: 0.24, body: 0.03, sho: 0, elb: 120 },
};
export const HOLD_MOVES = ["plank", "sideplank", "wallsit"];
/** The rows of the list, and the parts of the figure, in this order. Adductors have no place on the figure. */
export const WORK_REGIONS = ["shoulders", "chest", "back", "biceps", "triceps", "core", "glutes", "quads", "hamstrings", "adductors", "calves"];

/** Forces (N) that balance `need` (one moment per joint) with the least sum of squared effort; no muscle pushes. */
export function shareForces(muscles, arms, need) {
  const n = need.length; let on = muscles.map((_, i) => i);
  for (let pass = 0; pass < muscles.length; pass++) {
    const K = need.map((_, a) => need.map((_, b) => on.reduce((s, i) => s + arms[i][a] * arms[i][b] * muscles[i].f ** 2, 0) + (a === b ? 1e-3 : 0))), y = need.slice();
    for (let c = 0; c < n; c++) for (let r = c + 1; r < n; r++) { const k = K[r][c] / K[c][c]; for (let j = c; j < n; j++) K[r][j] -= k * K[c][j]; y[r] -= k * y[c]; }
    for (let r = n - 1; r >= 0; r--) { for (let j = r + 1; j < n; j++) y[r] -= K[r][j] * y[j]; y[r] /= K[r][r]; }
    const F = new Array(muscles.length).fill(0); for (const i of on) F[i] = muscles[i].f ** 2 * arms[i].reduce((s, v, a) => s + v * y[a], 0);
    const keep = on.filter((i) => F[i] >= 0); if (keep.length === on.length) return F;
    on = keep;
  }
  return new Array(muscles.length).fill(0);
}
/** Work of each region along a path: `q`, the angles at each step; `need(i)`, the joints' moments between step i and i+1;
 *  `turn(i)`, the rotation (rad) in the moment's positive direction in that step. Returns { region: [concentric, eccentric] }. */
function alongPath(muscles, joints, q, need, turn) {
  const out = {};
  for (let i = 0; i + 1 < q.length; i++) {
    const mid = Object.fromEntries(Object.keys(q[i]).map((k) => [k, (q[i][k] + q[i + 1][k]) / 2])), arms = muscles.map((m) => joints.map((j) => (m[j] ? m[j](mid) : 0)));
    const F = shareForces(muscles, arms, need(i, mid)), d = turn(i);
    muscles.forEach((m, k) => { const w = F[k] * arms[k].reduce((s, v, a) => s + v * d[a], 0), o = (out[m.r] ||= [0, 0]); if (w > 0) o[0] += w; else o[1] -= w; });
  }
  return out;
}
const both = (up) => Object.fromEntries(Object.entries(up).map(([r, [c, e]]) => [r, [c + e, e + c]]));      // slowly up, and the same way down
const legTurn = (q) => (i) => ["hip", "knee", "ankle"].map((j) => -(q[i + 1][j] - q[i][j]) * RAD);

/** One rep worked out from the exercise, for a body (kg, m) and an added load (kg, may be negative for assistance). */
export function repWork(activity, massKg, heightM, loadKg = 0) {
  const s = MOVES[activity]; if (!s) return null;
  const m = massKg, h = heightM;
  if (s.leg) {
    const [sh0, kn0] = s.leg, load = s.hands ? Math.max(0, loadKg) : Math.max(-m * 0.6, loadKg), legs = s.one ? 1 : 2;
    const pose = (a) => {
      const sl = a.ankle * RAD, tl = (a.ankle - a.knee) * RAD, bl = (a.ankle - a.knee + a.hip) * RAD, K = [L.shank * h * Math.sin(sl), L.shank * h * Math.cos(sl)];
      const H = [K[0] + L.thigh * h * Math.sin(tl), K[1] + L.thigh * h * Math.cos(tl)], S = [H[0] + L.trunk * h * Math.sin(bl), H[1] + L.trunk * h * Math.cos(bl)], on = (P, Q, u) => [P[0] + (Q[0] - P[0]) * u, P[1] + (Q[1] - P[1]) * u];
      // [mass, where, carried by hip / knee]; the free leg of a one-legged exercise hangs at the hip
      const w = [[legs * M.shank * m, on([0, 0], K, 0.57), 0, 0], [legs * M.thigh * m, on(K, H, 0.57), 0, 1], [(M.trunk + 2 * M.arm) * m, on(H, S, 0.66), 1, 1], [load, S, 1, 1]];
      if (s.one) w.push([0.161 * m, H, 1, 1]);
      return { K, H, w };
    };
    // The trunk leans as far as it must for the weight to stay over the middle of the foot, so a bar changes the posture.
    const lean = (u) => { let lo = 0, hi = 140; const over = (x) => pose({ hip: x, knee: kn0 * u, ankle: sh0 * u }).w.reduce((a, [k, P]) => a + k * (P[0] - (s.over ?? 0.03) * h * u), 0);
      for (let i = 0; i < 30; i++) { const x = (lo + hi) / 2; if (over(x) < 0) lo = x; else hi = x; } return (lo + hi) / 2; };
    const q = Array.from({ length: STEPS + 1 }, (_, i) => { const u = 1 - i / STEPS; return { hip: u ? lean(u) : 0, knee: kn0 * u, ankle: sh0 * u }; });
    const push = s.fly ? (() => { const E = (p) => pose(p).w.reduce((a, [k, P]) => a + k * P[1], 0), rise = E(q[STEPS]) - E(q[0]), tot = pose(q[0]).w.reduce((a, [k]) => a + k, 0); return 1 + tot * s.fly / rise; })() : 1;      // a jump puts the flight in on the way up and takes it out on landing
    return both(alongPath(LEG, ["hip", "knee", "ankle"], q, (_, mid) => {
      const { K, H, w } = pose(mid); let mh = 0, mk = 0, ma = 0;
      for (const [k, P, hi, kn] of w) { if (hi) mh += k * (P[0] - H[0]); if (kn) mk += k * (K[0] - P[0]); ma += k * P[0]; }
      return [mh, mk, s.over < 0 ? Math.max(0, ma) : ma].map((v) => v * G * push);
    }, legTurn(q)));
  }
  const E = (Math.max(s.body ? -s.body * m * 0.8 : 0, loadKg) + s.body * m) * G * s.rise * h; if (!(E > 0)) return {};
  if (s.calf || s.hipOnly) {
    const [a, b] = s.calf || s.hipOnly, part = (k, x, y) => x + (y - x) * k / STEPS, M0 = E / (Math.abs(a - b) * RAD);
    const q = Array.from({ length: STEPS + 1 }, (_, i) => (s.calf ? { hip: 0, knee: 0, ankle: part(i, a, b) } : { hip: part(i, a, b), knee: part(i, s.knee[0], s.knee[1]), ankle: 0 }));
    return both(alongPath(LEG, ["hip", "knee", "ankle"], q, () => (s.calf ? [0, 0, M0] : [M0, 0, 0]), legTurn(q)));
  }
  const q = Array.from({ length: STEPS + 1 }, () => ({})), ms = s.sho ? E * s.sh / (s.sho * RAD) : 0, me = s.elb ? E * (1 - s.sh) / (s.elb * RAD) : 0;
  const joints = ["sho", "elb"].filter((j) => s[j]), need = joints.map((j) => (j === "sho" ? ms : me)), d = joints.map((j) => s[j] * RAD / STEPS);
  return both(alongPath(ARM[s.arm].filter((x) => joints.some((j) => x[j])), joints, q, () => need, () => d));
}
/** One rep from a filmed set's mean curves (one leg, doubled); null without hip and knee moments. */
export function waveWork(wave) {
  const get = (j, k) => wave?.[`${j}_${k}`], n = get("knee", "moment")?.length;
  if (!n || ["hip", "knee"].some((j) => get(j, "moment")?.length !== n || get(j, "angle")?.length !== n)) return null;
  const has = get("ankle", "moment")?.length === n && get("ankle", "angle")?.length === n, all = [];
  for (let i = 0; i < n; i++) { const v = [get("hip", "angle")[i], get("knee", "angle")[i], has ? get("ankle", "angle")[i] : 0]; if (!v.every(Number.isFinite)) return null; all.push({ hip: v[0], knee: v[1], ankle: v[2] }); }
  const mom = ["hip", "knee", "ankle"].map((j) => (j !== "ankle" || has ? get(j, "moment") : new Array(n).fill(0)));
  const one = alongPath(LEG, ["hip", "knee", "ankle"], all, (i) => mom.map((v) => ((v[i] ?? 0) + (v[i + 1] ?? 0)) / 2), legTurn(all));
  return Object.fromEntries(Object.entries(one).map(([r, w]) => [r, w.map((v) => v * 2)]));
}

const KEPT = new Map(), FILMED = new WeakMap();      // a year of sets repeats a few exercises and loads
/** One rep of a set: { work: { region: [con, ecc] }, film } in J, or null where the exercise has no work here. */
function repOf(s, massKg, heightM) {
  const film = MOVES[s.activity]?.leg && s.wave ? (FILMED.has(s.wave) ? FILMED.get(s.wave) : (FILMED.set(s.wave, waveWork(s.wave)), FILMED.get(s.wave))) : null; if (film) return { work: film, film: true };
  const load = s.kg != null ? Number(s.kg) || 0 : netVerticalKg(s) || 0, m = Number(s.massKg) > 0 ? +s.massKg : massKg > 0 ? massKg : 70, h = heightM > 0 ? heightM : 1.72, k = [s.activity, m, h, load].join("|");
  if (!KEPT.has(k)) { if (KEPT.size > 3000) KEPT.clear(); KEPT.set(k, repWork(s.activity, m, h, load)); }
  return KEPT.get(k) ? { work: KEPT.get(k), film: false } : null;
}
/** Work of a whole set over all muscles (J, both halves), or null. */
export function setWork(s, { massKg = null, heightM = null } = {}) {
  const w = s.activity && s.reps > 0 ? repOf(s, massKg, heightM) : null;
  return w ? s.reps * Object.values(w.work).reduce((a, [c, e]) => a + c + e, 0) : null;
}
/* HOW MUCH IS A LOT. No study gives a best or a largest amount of muscle work in joules, so the work is read in normal
 * sets, for which there is one (12 to 20 a week, trainsummary.js weeklySets). A muscle the exercise is for (regionsFor)
 * gets one normal set per set; a helper gets the part of one that its work is of an everyday exercise for that muscle
 * (NORMAL: ten reps, added load as part of body weight). 5 to 12 reps are one set, more reps count up to two. */
const NORMAL = { glutes: ["squat", 0], quads: ["squat", 0], adductors: ["squat", 0], hamstrings: ["bridge", 0], calves: ["heelraise", 0], chest: ["pushup", 0], triceps: ["pushup", 0], shoulders: ["ohpress", 0.2], back: ["row", 0.4], biceps: ["curl", 0.18] };
const repShare = (n) => (n < 5 ? n / 5 : n <= 12 ? 1 : Math.min(2, n / 12));
function normalSets(s, region, work, massKg, heightM) {
  if (regionsFor(s.activity).includes(region)) return repShare(s.reps);
  const [a, part] = NORMAL[region] || [], m = Number(s.massKg) > 0 ? +s.massKg : massKg > 0 ? massKg : 70, ref = a && repOf({ activity: a, kg: Math.round(part * m), massKg: m }, m, heightM)?.work[region];
  return ref ? repShare(s.reps) * Math.min(1, (work[0] + work[1]) / (ref[0] + ref[1])) : 0;
}
/** Where a session stands, in normal sets of one muscle: 6 to 10 is the week's 12 to 20 trained twice, from 16 overload. */
export const SESSION_SETS = { good: 6, much: 10, over: 16, top: 22 };
export const sessionLevel = (n) => (n < 0.05 ? "None" : n < SESSION_SETS.good ? "Low" : n <= SESSION_SETS.much ? "Good" : n < SESSION_SETS.over ? "Much" : "Over");

/**
 * Work per region over some sets. Each: { activity, reps, sets (planned, default 1), addedKg | kg, massKg, wave }.
 * Returns { rows: [{ region, con, ecc, total, eq }] in J, eq in normal sets, most first; measured, sets; holds, left: activities without work here }.
 */
export function muscleVolume(list, { massKg = null, heightM = null } = {}) {
  const sum = new Map(WORK_REGIONS.map((r) => [r, [0, 0, 0]])), holds = new Set(), left = new Set(); let measured = 0, sets = 0;
  for (const s of list || []) {
    const n = (Number(s.reps) || 0) * (Number(s.sets) || 1); if (!s.activity || !(n > 0)) continue;
    if (HOLD_MOVES.includes(s.activity)) { holds.add(s.activity); continue; }
    const w = repOf(s, massKg, heightM), times = Number(s.sets) || 1;
    if (!w) { left.add(s.activity); continue; }
    sets += times; if (w.film) measured++;
    for (const [r, [c, e]] of Object.entries(w.work)) if (sum.has(r) && c + e > 0) { const o = sum.get(r); o[0] += c * n; o[1] += e * n; o[2] += times * normalSets(s, r, [c, e], massKg, heightM); }
  }
  const rows = [...sum].map(([region, [con, ecc, eq]]) => ({ region, con, ecc, total: con + ecc, eq })).sort((a, b) => b.total - a.total);
  return { rows, measured, sets, holds: [...holds], left: [...left] };
}
