/* BioFeedback (testing) -- camera pose -> one joint metric -> threshold ->
 * an Arduino lamp over Web Serial.
 *
 * The Arduino side is assets/arduino/biofeedback_lamp.ino: it reads '1'/'0'
 * at the chosen baud and switches pin 13 (and a relay on pin 7).
 *
 * Web Serial exists only in Chromium desktop browsers (Chrome, Edge, Opera)
 * over https or localhost; elsewhere the screen still runs and shows the
 * light on screen, it just cannot reach a board.
 *
 * Angles come from MediaPipe WORLD landmarks (metres, 3D, hip-centred), so
 * they do not depend on how the person stands relative to the camera the way
 * 2D image angles do. They are camera estimates, not motion capture.
 */

import { flashUno } from "./stk500.js";
import { makeStepDetector, startMotion } from "./phonemotion.js";
import { measure as measureSegs, summarise as summariseSegs, constrain as constrainSegs, fromOsim, SEGS } from "./bodyscale.js";
import { bodyMapHTML, REGIONS } from "./bodymap.js";
import { loadForceModel, predictForces } from "./forces.js";
import { saveFiles } from "./savefiles.js";
import { jointLoadSVG } from "./jointload.js";
import { openYouTubeClip } from "./ytclip.js";

const GREEN = "#22c55e";   // range feedback: inside the range

const L = { sh: [11, 12], el: [13, 14], wr: [15, 16], hip: [23, 24], kn: [25, 26], an: [27, 28] };
const side = (s) => (s === "R" ? 1 : 0);
const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
function ang(a, b, c) {           // angle at b, degrees, 3D
  const u = sub(a, b), v = sub(c, b);
  const d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const m = Math.hypot(...u) * Math.hypot(...v);
  return m < 1e-9 ? NaN : (Math.acos(Math.max(-1, Math.min(1, d / m))) * 180) / Math.PI;
}
const midp = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

/* Each metric: i18n label key, unit, and either
 *   f(world, img)  -> a LIVE value every frame (angles), or
 *   ev: true       -> an EVENT value, produced once per jump / shot by the
 *                     detectors below; the lamp then flashes for PULSE_MS.
 * Flexion is 180 - included angle so standing straight reads ~0. */
const knee = (w, s) => 180 - ang(w[L.hip[s]], w[L.kn[s]], w[L.an[s]]);
const hipF = (w, s) => 180 - ang(w[L.sh[s]], w[L.hip[s]], w[L.kn[s]]);
const elbF = (w, s) => 180 - ang(w[L.sh[s]], w[L.el[s]], w[L.wr[s]]);
const shEl = (w, s) => ang(w[L.hip[s]], w[L.sh[s]], w[L.el[s]]);
const ankD = (w, s) => 90 - ang(w[L.kn[s]], w[L.an[s]], w[31 + s]);   // knee-ankle-toe; ~0 standing
function trunk(w) {               // vs vertical; world y points down
  const s = midp(w[11], w[12]), h = midp(w[23], w[24]);
  const v = sub(s, h), m = Math.hypot(...v);
  return m < 1e-9 ? NaN : (Math.acos(Math.max(-1, Math.min(1, -v[1] / m))) * 180) / Math.PI;
}
const DEG = "°";
/* Knee frontal-plane projection angle (FPPA), 2D on the IMAGE, front camera:
 * 180 - the hip-knee-ankle angle drawn on the screen, positive when the knee
 * sits inside (towards the midline of) the hip-ankle line = valgus, negative
 * = varus. Deliberately NOT the 3D estimate: MediaPipe's 3D frontal knee
 * carries a ~-19 deg bias (McDonnell 2026, see the MSK review). The 2D FPPA
 * is the clinical video measure; it still depends on the camera facing the
 * person square-on, so it is shown as a testing metric. */
let ASPECT = 16 / 9;
function fppa(img, s) {
  if (!img) return NaN;
  const H = img[23 + s], K = img[25 + s], A = img[27 + s];
  const X = (p) => p.x * ASPECT;
  const u = [X(H) - X(K), H.y - K.y], v = [X(A) - X(K), A.y - K.y];
  const m = Math.hypot(...u) * Math.hypot(...v); if (m < 1e-9) return NaN;
  const a = 180 - (Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / m))) * 180) / Math.PI;
  // which side of the hip->ankle line is the knee, relative to the pelvis centre?
  const t = (K.y - H.y) / ((A.y - H.y) || 1e-9), xl = X(H) + t * (X(A) - X(H));
  const mid = (X(img[23]) + X(img[24])) / 2;
  return Math.abs(X(K) - mid) < Math.abs(xl - mid) ? a : -a;
}
/* Hand-held / bar load per side (kg) and body mass, set by the page. Used for
 * the static arm moments below and to scale the per-side model loads. */
export const EXT = { L: 0, R: 0, body: 75, t: NaN };   // t: frame time (s), set by the page
const G0 = 9.80665;
/* Arm moments with the movement's speed in them: each mass (upper arm,
 * forearm+hand, the load in the hand) needs a force m*(a - g) to move as it
 * does, and the joint moment is the sum of r x m*(a - g) about the joint
 * (Newton-Euler with point masses; segment spin inertia left out). Standing
 * still (a = 0) gives the old gravity-only lever-arm value. MediaPipe world
 * axes: metres, y pointing DOWN, so gravity is +y. Accelerations come from
 * smoothed landmark positions over ~0.1 s and are capped, because camera
 * landmarks are noisy. */
const ACC = new Map();
function accel(key, p) {
  const t = EXT.t; if (!Number.isFinite(t)) return { x: 0, y: 0, z: 0 };
  let h = ACC.get(key); if (!h) ACC.set(key, (h = []));
  const last = h[h.length - 1];
  if (!last || last.t !== t) {
    if (last && t - last.t > 0.5) h.length = 0;                 // a pause: start again
    const prev = h[h.length - 1], a = 0.25;                     // position smoothing (camera jitter)
    h.push(prev ? { t, x: prev.x + a * (p.x - prev.x), y: prev.y + a * (p.y - prev.y), z: prev.z + a * (p.z - prev.z) } : { t, x: p.x, y: p.y, z: p.z });
    while (h.length > 2 && h[0].t < t - 0.4) h.shift();
  }
  const p0 = h[h.length - 1];
  const p1 = [...h].reverse().find((q) => p0.t - q.t >= 0.09);
  const p2 = p1 && [...h].reverse().find((q) => p1.t - q.t >= 0.09);
  if (!p2) return { x: 0, y: 0, z: 0 };
  const raw = {};
  for (const c of ["x", "y", "z"]) {
    const v1 = (p0[c] - p1[c]) / (p0.t - p1.t), v2 = (p1[c] - p2[c]) / (p1.t - p2.t);
    let a = (v1 - v2) / ((p0.t - p2.t) / 2);
    a = Math.abs(a) < 0.8 ? 0 : a;                              // below ~0.8 m/s2 it is jitter, not movement
    raw[c] = Math.max(-20, Math.min(20, a));
  }
  // the acceleration itself is smoothed too, once per frame
  const sk = key + ":a", sp = ACC.get(sk);
  if (sp && sp.t === t) return sp.v;
  const v = sp ? { x: sp.v.x + 0.3 * (raw.x - sp.v.x), y: sp.v.y + 0.3 * (raw.y - sp.v.y), z: sp.v.z + 0.3 * (raw.z - sp.v.z) } : raw;
  ACC.set(sk, { t, v }); return v;
}
const lerp = (A, B, f) => ({ x: A.x + f * (B.x - A.x), y: A.y + f * (B.y - A.y), z: A.z + f * (B.z - A.z) });
/* |sum r x m(a - g)| about joint J for masses [{p, m, key}] */
function jointMoment(J, masses) {
  let Mx = 0, My = 0, Mz = 0;
  for (const { p, m, key } of masses) {
    if (!(m > 0)) continue;
    const a = accel(key, p), r = { x: p.x - J.x, y: p.y - J.y, z: p.z - J.z };
    const F = { x: m * a.x, y: m * (a.y - G0), z: m * a.z };
    Mx += r.y * F.z - r.z * F.y; My += r.z * F.x - r.x * F.z; Mz += r.x * F.y - r.y * F.x;
  }
  return Math.hypot(Mx, My, Mz);
}
function elbMom(w, s) {
  const E = w[L.el[s]], W = w[L.wr[s]];
  return jointMoment(E, [{ p: lerp(E, W, 0.682), m: 0.022 * EXT.body, key: "fa" + s }, { p: W, m: EXT["LR"[s]], key: "wr" + s }]);
}
function shMom(w, s) {
  const S = w[L.sh[s]], E = w[L.el[s]], W = w[L.wr[s]];
  return jointMoment(S, [{ p: lerp(S, E, 0.436), m: 0.028 * EXT.body, key: "ua" + s },
    { p: lerp(E, W, 0.682), m: 0.022 * EXT.body, key: "fa" + s }, { p: W, m: EXT["LR"[s]], key: "wr" + s }]);
}
export const METRICS = {
  kneeFlexL: { label: "bfb_m_kneeFlexL", unit: DEG, f: (w) => knee(w, 0) },
  kneeFlexR: { label: "bfb_m_kneeFlexR", unit: DEG, f: (w) => knee(w, 1) },
  hipFlexL:  { label: "bfb_m_hipFlexL",  unit: DEG, f: (w) => hipF(w, 0) },
  hipFlexR:  { label: "bfb_m_hipFlexR",  unit: DEG, f: (w) => hipF(w, 1) },
  valgusL:   { label: "bfb_m_valgusL",   unit: DEG, f: (w, img) => fppa(img, 0) },
  valgusR:   { label: "bfb_m_valgusR",   unit: DEG, f: (w, img) => fppa(img, 1) },
  ankleDFL:  { label: "bfb_m_ankleDFL",  unit: DEG, f: (w) => ankD(w, 0) },
  ankleDFR:  { label: "bfb_m_ankleDFR",  unit: DEG, f: (w) => ankD(w, 1) },
  elbowFlexL:{ label: "bfb_m_elbowFlexL",unit: DEG, f: (w) => elbF(w, 0) },
  elbowFlexR:{ label: "bfb_m_elbowFlexR",unit: DEG, f: (w) => elbF(w, 1) },
  shAbdL:    { label: "bfb_m_shAbdL",    unit: DEG, f: (w) => shEl(w, 0) },
  shAbdR:    { label: "bfb_m_shAbdR",    unit: DEG, f: (w) => shEl(w, 1) },
  trunkLean: { label: "bfb_m_trunkLean", unit: DEG, f: (w) => trunk(w) },
  /* Neck: from the shoulders up only, so it works seated at a desk with the
   * hips out of view. Forward head = ears ahead of / below the shoulder line,
   * as the angle of shoulder-centre -> ear-centre from vertical (press Zero
   * in your neutral posture; the camera's tilt adds to it). */
  neckFlex:  { label: "bfb_m_neckFlex",  unit: DEG, f: (w) => {
    const sh = midp(w[11], w[12]), ear = midp(w[7], w[8]);
    const v = sub(ear, sh), m = Math.hypot(...v);
    return m < 1e-9 ? NaN : (Math.acos(Math.max(-1, Math.min(1, -v[1] / m))) * 180) / Math.PI;
  } },
  /* Head orientation. With the Face Landmarker running (478 face points,
   * facial transformation matrix) these are true 3D head angles; without it
   * they fall back to the pose model's ears and nose. */
  headNod:   { label: "bfb_m_headNod",   unit: DEG, face: true, f: (w, img, hd) =>   // looking down = positive
    hd ? hd.pitch : 90 - ang(midp(w[11], w[12]), midp(w[7], w[8]), w[0]) },
  neckTilt:  { label: "bfb_m_neckTilt",  unit: DEG, face: true, f: (w, img, hd) => {
    if (hd) return Math.abs(hd.roll);
    const e = sub(w[8], w[7]), s2 = sub(w[12], w[11]);
    return Math.abs((Math.atan2(e[1], Math.hypot(e[0], e[2])) - Math.atan2(s2[1], Math.hypot(s2[0], s2[2]))) * 180 / Math.PI);
  } },
  headTurn:  { label: "bfb_m_headTurn",  unit: DEG, face: true, f: (w, img, hd) => (hd ? Math.abs(hd.yaw) : NaN) },
  // left + right together: two bars, two plot lines, lamp when EITHER side crosses
  kneeFlex:  { label: "bfb_m_kneeFlex",  unit: DEG, pair: ["kneeFlexL", "kneeFlexR"] },
  hipFlex:   { label: "bfb_m_hipFlex",   unit: DEG, pair: ["hipFlexL", "hipFlexR"] },
  ankleDF:   { label: "bfb_m_ankleDF",   unit: DEG, pair: ["ankleDFL", "ankleDFR"] },
  elbowFlex: { label: "bfb_m_elbowFlex", unit: DEG, pair: ["elbowFlexL", "elbowFlexR"] },
  shAbd:     { label: "bfb_m_shAbd",     unit: DEG, pair: ["shAbdL", "shAbdR"] },
  elbMomL:   { label: "bfb_m_elbMomL", unit: "Nm", max: 120, f: (w) => elbMom(w, 0) },
  elbMomR:   { label: "bfb_m_elbMomR", unit: "Nm", max: 120, f: (w) => elbMom(w, 1) },
  shMomL:    { label: "bfb_m_shMomL",  unit: "Nm", max: 200, f: (w) => shMom(w, 0) },
  shMomR:    { label: "bfb_m_shMomR",  unit: "Nm", max: 200, f: (w) => shMom(w, 1) },
  elbMom:    { label: "bfb_m_elbMom",  unit: "Nm", max: 120, pair: ["elbMomL", "elbMomR"] },
  shMom:     { label: "bfb_m_shMom",   unit: "Nm", max: 200, pair: ["shMomL", "shMomR"] },
  valgus:    { label: "bfb_m_valgus",    unit: DEG, pair: ["valgusL", "valgusR"] },
  /* Model estimates (data/force_model_v2.json, the app's static-optimisation
   * surrogate) from the live sagittal angles, in body weights. 4th argument
   * `ld` is the latest prediction; see liveLoads(). Testing: inputs are
   * camera angles only, and the surrogate was trained on a gait cohort. */
  hipJCF:    { label: "bfb_m_hipJCF",    unit: "BW", max: 8, load: true, pair: ["hipJCFL", "hipJCFR"] },
  kneeJCF:   { label: "bfb_m_kneeJCF",   unit: "BW", max: 8, load: true, pair: ["kneeJCFL", "kneeJCFR"] },
  ankleJCF:  { label: "bfb_m_ankleJCF",  unit: "BW", max: 8, load: true, pair: ["ankleJCFL", "ankleJCFR"] },
  quadsF:    { label: "bfb_m_quadsF",    unit: "BW", max: 8, load: true, pair: ["quadsFL", "quadsFR"] },
  glutesF:   { label: "bfb_m_glutesF",   unit: "BW", max: 8, load: true, pair: ["glutesFL", "glutesFR"] },
  hamsF:     { label: "bfb_m_hamsF",     unit: "BW", max: 8, load: true, pair: ["hamsFL", "hamsFR"] },
  calvesF:   { label: "bfb_m_calvesF",   unit: "BW", max: 8, load: true, pair: ["calvesFL", "calvesFR"] },
  /* Bar path (squat: bar on the shoulders; deadlift: bar in the hands),
   * from the image, scaled to metres by the athlete's height. 5th argument
   * `bb` = { y: height above the ankles (cm), x: ahead of mid-foot (cm),
   * v: vertical velocity (m/s), p: bar power (W) }. */
  barY:      { label: "bfb_m_barY",      unit: "cm", max: 250, bar: true, f: (w, img, hd, ld, bb) => (bb ? bb.y : NaN) },
  barX:      { label: "bfb_m_barX",      unit: "cm", max: 40, bar: true, f: (w, img, hd, ld, bb) => (bb ? bb.x : NaN) },
  barVel:    { label: "bfb_m_barVel",    unit: "m/s", max: 3, bar: true, f: (w, img, hd, ld, bb) => (bb ? bb.v : NaN) },
  barPow:    { label: "bfb_m_barPow",    unit: "W", max: 3000, bar: true, f: (w, img, hd, ld, bb) => (bb ? bb.p : NaN) },
  // countermovement jump -- one value per jump
  jumpHeight:{ label: "bfb_m_jumpHeight",unit: "cm", ev: true, max: 80 },
  flightTime:{ label: "bfb_m_flightTime",unit: "ms", ev: true, max: 1000 },
  cmKnee:    { label: "bfb_m_cmKnee",    unit: DEG, ev: true },
  cmHip:     { label: "bfb_m_cmHip",     unit: DEG, ev: true },
  cmAnkle:   { label: "bfb_m_cmAnkle",   unit: DEG, ev: true },
  landKnee:  { label: "bfb_m_landKnee",  unit: DEG, ev: true },
  // jump shot -- one value per shot, taken at release (shooting hand highest)
  shotElbow: { label: "bfb_m_shotElbow", unit: DEG, ev: true },
  shotShoulder:{ label: "bfb_m_shotShoulder", unit: DEG, ev: true },
  shotKnee:  { label: "bfb_m_shotKnee",  unit: DEG, ev: true },
  shotTrunk: { label: "bfb_m_shotTrunk", unit: DEG, ev: true },
  shotJump:  { label: "bfb_m_shotJump",  unit: "cm", ev: true, max: 80 },
  // release estimates from the shooting hand's path in the picture (side-on view, scaled by height)
  shotRelAng:{ label: "bfb_m_shotRelAng", unit: DEG, ev: true, max: 90 },
  shotRelSpd:{ label: "bfb_m_shotRelSpd", unit: "m/s", ev: true, max: 12 },
  // heights above the ankles at release: the shooting hand (ball) and the hip centre (stand-in for the centre of mass)
  shotRelHtBall:{ label: "bfb_m_shotRelHtBall", unit: "cm", ev: true, max: 350 },
  shotRelHtCom: { label: "bfb_m_shotRelHtCom",  unit: "cm", ev: true, max: 200 },
};

for (const [k, lab] of [["hipJCF"], ["kneeJCF"], ["ankleJCF"], ["quadsF"], ["glutesF"], ["hamsF"], ["calvesF"]]) {
  for (const sd of ["L", "R"]) {
    METRICS[k + sd] = { label: METRICS[k].label, unit: "BW", max: 8, load: true, side: true,
                        f: (w, img, hd, ld) => (ld ? ld[k + sd] : NaN) };
  }
}
/* Arduino analog inputs A0-A5 as metrics (0-1023, "raw"), so a threshold can
 * watch a sensor. AN_LIVE is filled from the board's "AN ..." / "F ..." lines. */
export const AN_LIVE = [NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN];   // 6 = ΔV across the fingers, 7 = pseudo-EMG
export const AN_V = 5 / 1023;                          // Uno ADC: 0-1023 = 0-5 V
export const AN_KEYS = [0, 1, 2, 3, 4, 5].map((i) => "an" + i);
/* Two-finger "pseudo-EMG" on the chosen input (default A0): ΔV = 5 V − V(pin),
 * the drop across the skin between the red (+5 V) and blue (pin) wires; and an
 * EMG-style envelope: the pin voltage high-passed (slow mean removed), rectified
 * and smoothed, in mV. Skin contact and pressure, not muscle activity: real EMG
 * is µV–mV and needs electrodes plus an instrumentation amplifier. */
METRICS.anDv = { label: "bfb_mAnDv", unit: "V", max: 5, an: 6, f: () => AN_LIVE[6] };
METRICS.anEmg = { label: "bfb_mAnEmg", unit: "mV", max: 1000, an: 7, f: () => AN_LIVE[7] };
for (let i = 0; i < 6; i++) METRICS["an" + i] = { label: "bfb_mAn" + i, unit: "V", max: 5, an: i, f: () => AN_LIVE[i] };
/* Running from the phone's accelerometer (src/phonemotion.js): cadence,
 * impact peak and step time, filled by the motion loop into PH_LIVE. */
export const PH_LIVE = { cadence: NaN, impact: NaN, stepTime: NaN, acc: NaN, sag: NaN, fr: NaN };   // sag/fr: segment angles, rad
METRICS.runCadence = { label: "bfb_m_runCad", unit: "spm", max: 220, phone: true, f: () => PH_LIVE.cadence };
METRICS.runImpact = { label: "bfb_m_runImp", unit: "g", max: 6, phone: true, f: () => PH_LIVE.impact };
METRICS.runStepTime = { label: "bfb_m_runStep", unit: "ms", max: 800, phone: true, f: () => PH_LIVE.stepTime };
METRICS.phSag = { label: "bfb_m_phSag", unit: DEG, phone: true, f: () => PH_LIVE.sag * 180 / Math.PI };
METRICS.phFront = { label: "bfb_m_phFront", unit: DEG, phone: true, f: () => PH_LIVE.fr * 180 / Math.PI };
METRICS.accMag = { label: "bfb_m_acc", unit: "g", max: 4, phone: true, f: () => PH_LIVE.acc };
/* With "Use phone accelerometer" these are the metrics, whatever the movement. */
export const PHONE_KEYS = ["phSag", "phFront", "runCadence", "runImpact", "runStepTime", "accMag"];
export const LOAD_KEYS = ["hipJCF", "kneeJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"];

/* Movement presets: which metrics make sense and a starting threshold. */
export const MOVES = {
  squat:  { label: "bfb_mv_squat",  bar: "shoulders", wt: true, metrics: ["kneeFlex", "valgus", "hipFlex", "ankleDF", "trunkLean", "barY", "barX", "barVel", "barPow", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "kneeFlex", thr: 70, dir: "above" },
  deadlift:{ label: "bfb_mv_deadlift", bar: "hands", wt: true, metrics: ["trunkLean", "hipFlex", "kneeFlex", "shMom", "barY", "barX", "barVel", "barPow", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "trunkLean", thr: 60, dir: "above" },
  pullup: { label: "bfb_mv_pullup", metrics: ["elbowFlex", "shAbd"], def: "elbowFlex", thr: 100, dir: "above" },
  slsquat:{ label: "bfb_mv_slsquat", wt: true, metrics: ["kneeFlex", "valgus", "hipFlex", "ankleDF", "trunkLean", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "kneeFlex", thr: 60, dir: "above" },
  sj:     { label: "bfb_mv_sj",     metrics: ["jumpHeight", "flightTime", "cmKnee", "cmHip", "cmAnkle", "landKnee", "kneeFlex", "hipFlex", "ankleDF", "trunkLean", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "kneeFlex", thr: 90, dir: "above" },
  cmj:    { label: "bfb_mv_cmj",    metrics: ["jumpHeight", "flightTime", "cmKnee", "cmHip", "cmAnkle", "landKnee", "kneeFlex", "hipFlex", "ankleDF", "trunkLean", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "kneeFlex", thr: 90, dir: "above" },
  run:    { label: "bfb_mv_run",    metrics: ["kneeFlex", "hipFlex", "ankleDF", "trunkLean", "runCadence", "runImpact", "runStepTime", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "kneeFlex", thr: 90, dir: "above" },
  walk:   { label: "bfb_mv_walk",   metrics: ["kneeFlex", "hipFlex", "ankleDF", "trunkLean", "runCadence", "runImpact", "runStepTime", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "kneeFlex", thr: 60, dir: "above" },
  shot:   { label: "bfb_mv_shot",   metrics: ["shotElbow", "shotShoulder", "shotKnee", "shotTrunk", "shotJump", "shotRelAng", "shotRelSpd", "shotRelHtBall", "shotRelHtCom", "quadsF", "glutesF", "hamsF", "calvesF", "elbowFlex", "shAbd", "kneeFlex", "trunkLean"], def: "elbowFlex", thr: 20, dir: "below" },
  kick:   { label: "bfb_mv_kick",   metrics: ["hipFlex", "kneeFlex", "trunkLean", "ankleDF", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "hipFlex", thr: 60, dir: "above" },
  padel:  { label: "bfb_mv_padel", metrics: ["shAbd", "elbowFlex", "trunkLean", "kneeFlex", "hipFlex"], def: "shAbd", thr: 90, dir: "above" },
  tennis: { label: "bfb_mv_tennis", metrics: ["shAbd", "elbowFlex", "trunkLean", "kneeFlex", "hipFlex"], def: "shAbd", thr: 90, dir: "above" },
  lunge:  { label: "bfb_mv_lunge", wt: true, metrics: ["kneeFlex", "valgus", "hipFlex", "trunkLean", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "kneeFlex", thr: 80, dir: "above" },
  hinge:  { label: "bfb_mv_hinge", wt: true, metrics: ["trunkLean", "hipFlex", "kneeFlex", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "trunkLean", thr: 45, dir: "above" },
  pushup: { label: "bfb_mv_pushup", metrics: ["elbowFlex", "hipFlex"], def: "elbowFlex", thr: 90, dir: "above" },
  dip:    { label: "bfb_mv_dip",    metrics: ["elbowFlex", "trunkLean"], def: "elbowFlex", thr: 90, dir: "above" },
  snatch: { label: "bfb_mv_snatch", bar: "hands", wt: true, metrics: ["hipFlex", "kneeFlex", "trunkLean", "barY", "barX", "barVel", "barPow", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "hipFlex", thr: 60, dir: "above" },
  clean:  { label: "bfb_mv_clean",  bar: "hands", wt: true, metrics: ["hipFlex", "kneeFlex", "trunkLean", "barY", "barX", "barVel", "barPow", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "hipFlex", thr: 60, dir: "above" },
  ohpress:{ label: "bfb_mv_ohpress", bar: "hands", wt: true, metrics: ["shAbd", "elbowFlex", "shMom", "elbMom", "trunkLean", "barY", "barX", "barVel", "barPow"], def: "shAbd", thr: 160, dir: "above" },
  curl:   { label: "bfb_mv_curl", wt: true, metrics: ["elbowFlex", "elbMom", "shMom"], def: "elbowFlex", thr: 110, dir: "above" },
  row:    { label: "bfb_mv_row", wt: true, metrics: ["elbowFlex", "elbMom", "shMom", "trunkLean", "hipFlex"], def: "elbowFlex", thr: 90, dir: "above" },
  raise:  { label: "bfb_mv_raise", wt: true, metrics: ["shAbd", "shMom", "elbMom"], def: "shAbd", thr: 90, dir: "above" },
  bridge: { label: "bfb_mv_bridge", wt: true, metrics: ["hipFlex", "kneeFlex", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "hipFlex", thr: 15, dir: "below" },
  /* Glute kick back (Bas, 2026-12-06): on all fours or standing, the working hip goes from flexed
   * to extended; a rep is the hip passing 10° of flexion on its way back. */
  kickback: { label: "bfb_mv_kickback", wt: true, metrics: ["hipFlex", "kneeFlex", "trunkLean", "glutesF", "hamsF", "hipJCF", "kneeJCF", "quadsF", "calvesF"], def: "hipFlex", thr: 10, dir: "below" },
  plank:  { label: "bfb_mv_plank",  metrics: ["hipFlex", "neckFlex"], def: "hipFlex", thr: 15, dir: "above" },
  heelraise:{ label: "bfb_mv_heelraise", wt: true, metrics: ["ankleDF", "kneeFlex", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "ankleDF", thr: -15, dir: "below" },
  neck:   { label: "bfb_mv_neck",   metrics: ["neckFlex", "headNod", "neckTilt", "headTurn", "trunkLean"], def: "neckFlex", thr: 20, dir: "above" },
  /* Generic: no task assumed. Every live metric is available and the trial is
   * recorded whole -- nothing is cut into cycles, because a threshold crossing
   * in a movement the app was never told about marks the threshold, not a rep. */
  generic: { label: "bfb_mv_generic", wt: true, metrics: [], def: "kneeFlex", thr: 70, dir: "above" },
  /* Quiet standing: no cycles to count, so the value of it is the steady
   * state -- how the legs are loaded and how still the athlete is. Thresholds
   * sit on trunk lean, which is what drifts when balance goes. */
  stand:  { label: "bfb_mv_stand", wt: true, metrics: ["trunkLean", "kneeFlex", "ankleDF", "valgus", "hipFlex", "kneeJCF", "hipJCF", "ankleJCF", "quadsF", "glutesF", "hamsF", "calvesF"], def: "trunkLean", thr: 10, dir: "above" },
  free:   { label: "bfb_mv_free",   metrics: [], def: "kneeFlex", thr: 70, dir: "above" },
};
/* Free = every live metric once: a left/right pair is ONE entry (both bars),
 * never its single-side halves again. */
{
  const halves = new Set(Object.values(METRICS).flatMap((m) => m.pair || []));
  MOVES.free.metrics = Object.keys(METRICS).filter((k) => !METRICS[k].ev && !METRICS[k].side && !halves.has(k) && !METRICS[k].bar && !METRICS[k].phone);
  MOVES.generic.metrics = MOVES.free.metrics.slice();
}
/* Movements scored per event (jump / shot): their table rows come from the
 * event detectors only, not from the cycle finder as well. */
const EVENT_MOVES = new Set(["cmj", "sj", "shot"]);
/* Movements that are never cut into cycles: the trial is the unit. Generic
 * assumes no task, so there is no cycle for a threshold to find. */
const WHOLE_TRIAL_MOVES = new Set(["generic"]);
/* Hysteresis default per unit: 3 deg is sensible, 3 body weights is not. */
const HYST = { spm: 3, g: 0.15, raw: 10, "°": 3, BW: 0.3, cm: 2, ms: 30, "m/s": 0.05, W: 50, Nm: 3 };

/* Bar tracker. Scale: nose-to-ankle is ~0.89 of standing height, learnt
 * only while standing tall (knees nearly straight) so a squat does not
 * shrink the ruler. Position from the image, velocity from a short
 * least-squares slope (less jittery than frame differences). */
export function makeBarTracker() {
  let pxPerM = NaN, tall = 0; const hist = [];
  return {
    reset() { pxPerM = NaN; tall = 0; hist.length = 0; },
    step(ts, img, W, H, where, heightM, kneeFlexDeg, loadKg) {
      const P = (p) => [p.x * W, p.y * H];
      const [, ny] = P(img[0]), ank = [P(img[27]), P(img[28])], toe = [P(img[31]), P(img[32])];
      const ay = (ank[0][1] + ank[1][1]) / 2;
      if (kneeFlexDeg < 15 && ay > ny) {
        const s = (ay - ny) / (0.89 * heightM);
        pxPerM = Number.isFinite(pxPerM) ? pxPerM + 0.05 * (s - pxPerM) : s;
      }
      /* Until a clearly straight-kneed frame comes (some people and some videos never read
       * below 15° of knee flexion), the tallest nose-to-ankle span seen so far stands in. */
      if (ay > ny && kneeFlexDeg < 35) tall = Math.max(tall, ay - ny);
      const scale = Number.isFinite(pxPerM) ? pxPerM : tall > 0 ? tall / (0.89 * heightM) : NaN;
      if (!Number.isFinite(scale)) return null;
      /* The bar sits in the grip, across the palm below the knuckle line, not at the wrist
       * (Bas, 2026-12-06). Each hand: 30% wrist, 70% mid-knuckles (index + pinky landmarks);
       * the wrist alone where the hand points are missing or unsure. */
      const grip = (w, p, i) => {
        const a = img[w], b = img[p], c = img[i];
        const ok = b && c && (b.visibility ?? 1) > 0.3 && (c.visibility ?? 1) > 0.3;
        return ok ? [0.3 * a.x + 0.35 * (b.x + c.x), 0.3 * a.y + 0.35 * (b.y + c.y)] : [a.x, a.y];
      };
      const gl = grip(15, 17, 19), gr = grip(16, 18, 20);
      const pt = where === "hands" ? [(gl[0] + gr[0]) / 2 * W, (gl[1] + gr[1]) / 2 * H]
                                   : [(img[11].x + img[12].x) / 2 * W, (img[11].y + img[12].y) / 2 * H];
      const midX = (ank[0][0] + ank[1][0] + toe[0][0] + toe[1][0]) / 4;
      const fwd = Math.sign((toe[0][0] + toe[1][0]) - (ank[0][0] + ank[1][0])) || 1;   // which way the feet point
      const y = (ay - pt[1]) / scale, x = fwd * (pt[0] - midX) / scale;
      hist.push([ts / 1000, y]);
      // 0.2 s of samples, but never fewer than 3 (a slow phone or a slow video gives < 15 frames/s), and never older than 0.6 s
      while (hist.length > 3 && hist[0][0] < ts / 1000 - 0.2) hist.shift();
      while (hist.length && hist[0][0] < ts / 1000 - 0.6) hist.shift();
      let v = NaN;
      if (hist.length >= 3) {
        const n = hist.length, mt = hist.reduce((a, h) => a + h[0], 0) / n, my = hist.reduce((a, h) => a + h[1], 0) / n;
        let num = 0, den = 0; for (const [t, yy] of hist) { num += (t - mt) * (yy - my); den += (t - mt) ** 2; }
        v = den > 0 ? num / den : NaN;
      }
      return { y: y * 100, x: x * 100, v, p: loadKg > 0 && Number.isFinite(v) ? loadKg * 9.80665 * v : NaN, raw: pt };
    },
  };
}


const PULSE_MS = 1500;

/* Body map: muscle group -> the BioFeedback movements that load it. Sports
 * movements sit with every group they mainly drive (a jump shot is legs,
 * glutes, shoulders and triceps), so tapping calves offers it too. */
export const REGION_MOVES = {
  neck: ["neck"],
  shoulders: ["ohpress", "snatch", "clean", "raise", "pushup", "dip", "shot", "padel", "tennis"],
  chest: ["pushup", "dip"],
  back: ["deadlift", "snatch", "clean", "pullup", "row", "hinge", "padel", "tennis"],
  biceps: ["curl", "pullup", "row"],
  triceps: ["pushup", "dip", "ohpress", "shot"],
  core: ["plank", "deadlift", "bridge", "hinge", "padel", "tennis", "kick"],
  glutes: ["stand", "squat", "deadlift", "snatch", "clean", "slsquat", "sj", "cmj", "run", "walk", "shot", "kick", "lunge", "bridge", "kickback", "hinge"],
  quads: ["stand", "squat", "snatch", "clean", "slsquat", "sj", "cmj", "run", "walk", "shot", "kick", "lunge"],
  hamstrings: ["stand", "deadlift", "snatch", "clean", "hinge", "bridge", "kickback", "cmj", "sj", "run", "walk", "kick"],
  calves: ["stand", "heelraise", "sj", "cmj", "run", "walk", "shot"],
};
export const regionsOfMove = (mv) => REGIONS.filter((r) => (REGION_MOVES[r] || []).includes(mv));

/* Jump + shot detectors on the IMAGE landmarks (normalised, y down).
 * Take-off = ankles rise more than 7% of leg length above the learnt floor
 * for 2 frames; landing = back within 3%. Height from flight time,
 * h = g t^2 / 8 -- the same flight-time estimate the recorder's jump table
 * uses, and with the same caveat: it overestimates if the knees tuck.
 * Shot release = shooting wrist at its highest while above the nose. */
/* scale() -> { height (m), aspect (video width / height) }: turns the picture's normalised
 * coordinates into metres. The hip-to-ankle height is taken as 0.49 x body height. */
export function makeDetectors(emit, scale = () => ({ height: 1.75, aspect: 16 / 9 })) {
  const buf = [];                       // {ts, knee, hip, ank}
  const jumps = [];                     // finished jumps {t0, t1, h}
  const pend = [];                      // {at, fn} finalisers due later
  let gnd = NaN, Lg = NaN, air = false, up = 0, t0 = 0, best = null, lastShot = -1e9, lastLow = -1e9;
  const avg = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? (a + b) / 2 : Number.isFinite(a) ? a : b);
  const peak = (k, a, b) => buf.reduce((m, f) => (f.ts >= a && f.ts <= b && f[k] > m ? f[k] : m), -Infinity);
  return function step(ts, img, w) {
    const kn = avg(knee(w, 0), knee(w, 1)), hp = avg(hipF(w, 0), hipF(w, 1)), ak = avg(ankD(w, 0), ankD(w, 1));
    const ay = (img[27].y + img[28].y) / 2, hy = (img[23].y + img[24].y) / 2;
    buf.push({ ts, knee: kn, hip: hp, ank: ak, hx: [img[15].x, img[16].x], hy: [img[15].y, img[16].y], hipY: hy, gnd });
    while (buf.length && buf[0].ts < ts - 4000) buf.shift();
    // ---- jump ----
    if (!air) {
      const leg = Math.abs(ay - hy);
      Lg = Number.isFinite(Lg) ? Lg + 0.05 * (leg - Lg) : leg;
      if (!Number.isFinite(gnd) || ay > gnd) gnd = ay;                    // floor can only be lower...
      else if (Math.abs(ay - gnd) < 0.03 * Lg) gnd += 0.05 * (ay - gnd);  // ...or drift slowly
      if (ay < gnd - 0.07 * Lg) { if (++up === 1) t0 = ts; if (up >= 2) air = true; } else up = 0;
    } else if (ay > gnd - 0.03 * Lg || ts - t0 > 1500) {
      air = false; up = 0;
      const t1 = ts, fl = (t1 - t0) / 1000;
      if (fl > 0.12 && fl < 1.0) {
        const h = (9.81 * fl * fl / 8) * 100;
        jumps.push({ t0, t1, h }); if (jumps.length > 10) jumps.shift();
        const j0 = t0;
        pend.push({ at: t1 + 500, fn: () => emit({
          jumpHeight: h, flightTime: fl * 1000,
          cmKnee: peak("knee", j0 - 1500, j0), cmHip: peak("hip", j0 - 1500, j0),
          cmAnkle: peak("ank", j0 - 1500, j0), landKnee: peak("knee", t1, t1 + 500),
        }) });
      }
    }
    // ---- shot ----
    const s = img[15].y < img[16].y ? 0 : 1, wy = img[15 + s].y;
    /* One shot = the hand came up from below the shoulder within 2.5 s and
     * at least 1.5 s after the previous shot. Without these, a hand hovering
     * above the head (or video jitter) was counted as several shots a second. */
    if (Math.min(img[15].y, img[16].y) > Math.min(img[11].y, img[12].y)) lastLow = ts;
    if (wy < img[0].y && ts - lastLow < 2500 && ts - lastShot > 1500) {
      if (!best || wy < best.y) best = { y: wy, ts, elb: elbF(w, s), sh: shEl(w, s), tr: trunk(w) };
    }
    if (best && (wy > best.y + 0.08 * Lg || wy > img[0].y)) {
      const r = best; best = null; lastShot = r.ts;
      /* Release speed and angle: the fastest the shooting hand moved in the 350 ms up to its highest
       * point (the ball leaves the hand while it is still rising), over ~70 ms differences. */
      { const sc = scale(), k = Number.isFinite(Lg) && Lg > 0 ? (0.49 * (sc.height || 1.75)) / Lg : NaN;
        const fr = buf.filter((f) => f.ts >= r.ts - 350 && f.ts <= r.ts);
        let bs = null;
        for (let i = 0; i < fr.length; i++) {
          const j = fr.findIndex((f) => f.ts >= fr[i].ts + 70); if (j < 0) break;
          const dt = (fr[j].ts - fr[i].ts) / 1000;
          const vx = (fr[j].hx[s] - fr[i].hx[s]) * (sc.aspect || 16 / 9) * k / dt, vy = -(fr[j].hy[s] - fr[i].hy[s]) * k / dt;
          const sp = Math.hypot(vx, vy);
          if (vy > 0 && Number.isFinite(sp) && (!bs || sp > bs.sp)) bs = { sp, ang: Math.atan2(vy, Math.abs(vx)) * 180 / Math.PI, f: fr[i], vx, vy };
        }
        r.relSpd = bs ? bs.sp : NaN; r.relAng = bs ? bs.ang : NaN;
        /* The hand's path around the shot, in metres (x right, y up), for the shot plot. */
        const P = (f) => [f.hx[s] * (sc.aspect || 16 / 9) * k, -f.hy[s] * k];
        r.path = Number.isFinite(k) ? { pts: buf.filter((f) => f.ts >= r.ts - 900 && f.ts <= r.ts + 100).map(P),
          rel: bs ? P(bs.f) : null, vx: bs ? bs.vx : NaN, vy: bs ? bs.vy : NaN, ang: r.relAng, spd: r.relSpd } : null;
        r.htBall = bs && Number.isFinite(k) ? (bs.f.gnd - bs.f.hy[s]) * k * 100 : NaN;
        r.htCom = bs && Number.isFinite(k) ? (bs.f.gnd - bs.f.hipY) * k * 100 : NaN; }
      pend.push({ at: r.ts + 700, fn: () => {
        const j = jumps.filter((x) => x.t0 > r.ts - 1000 && x.t0 < r.ts + 300).pop();
        const dip = peak("knee", r.ts - 1500, r.ts);
        if (!j && !(dip > 20)) return;      // a shot has a leg drive: a dip or a jump, not just a raised hand
        emit({ shotElbow: r.elb, shotShoulder: r.sh, shotTrunk: r.tr,
               shotKnee: peak("knee", r.ts - 1500, r.ts), shotJump: j ? j.h : 0,
               shotRelAng: r.relAng, shotRelSpd: r.relSpd, shotRelHtBall: r.htBall, shotRelHtCom: r.htCom, _shotPath: r.path });
      } });
    }
    for (let i = pend.length - 1; i >= 0; i--) if (ts >= pend[i].at) { pend[i].fn(); pend.splice(i, 1); }
  };
}

const SKEL = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const SKEY = "bioscout.biofeedback.v1";

/* Face Landmarker for head pose. The model is served from the repo if
 * assets/face_landmarker.task exists, otherwise fetched once from Google's
 * model bucket (testing feature). */
const FACE_LOCAL = "assets/face_landmarker.task";
const FACE_REMOTE = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
async function makeFace() {
  const mp = await import("../assets/vendor/vision_bundle.mjs");
  const fs = await mp.FilesetResolver.forVisionTasks("./assets/vendor/wasm");
  let path = FACE_REMOTE;
  try { const r = await fetch(FACE_LOCAL); if (r.ok) path = FACE_LOCAL; } catch { /* use remote */ }   // GET: the service worker answers it offline (a HEAD bypasses it)
  const opts = (delegate) => ({ baseOptions: { modelAssetPath: path, delegate }, runningMode: "VIDEO", numFaces: 1,
    outputFacialTransformationMatrixes: true, minFaceDetectionConfidence: 0.4, minTrackingConfidence: 0.4 });
  try { return await mp.FaceLandmarker.createFromOptions(fs, opts("GPU")); }
  catch { return mp.FaceLandmarker.createFromOptions(fs, opts("CPU")); }
}
/* Rotation of the face's 4x4 transform (column-major) -> pitch / yaw / roll
 * in degrees. Pitch is positive looking down. */
export function headPose(m) {
  const r00 = m[0], r10 = m[1], r20 = m[2], r21 = m[6], r22 = m[10];
  const d = 180 / Math.PI;
  return { pitch: Math.atan2(r21, r22) * d, yaw: Math.asin(Math.max(-1, Math.min(1, -r20))) * d, roll: Math.atan2(r10, r00) * d };
}

/* Live loads: a rolling window of sagittal angles in the surrogate's
 * coordinates (Rajagopal signs, degrees; pelvis height in metres), the model
 * run on the last few frames ~15 times a second, the last frame read out.
 * Mirrors squatRepCoordinates() in kinematics.js; coordinates the camera
 * cannot give are held at the training mean by buildFeatures(). */
const GROUPS = { quadsF: ["recfem", "vasint", "vaslat", "vasmed"], glutesF: ["glmax", "glmed"],
                 hamsF: ["bflh", "bfsh", "semimem", "semiten"], calvesF: ["gaslat", "gasmed", "soleus"] };
export function liveCoords(w) {
  const c = {};
  for (const [s, i] of [["l", 0], ["r", 1]]) {
    c["hip_flexion_" + s] = Math.max(-20, Math.min(130, hipF(w, i)));
    c["knee_angle_" + s] = Math.max(0, Math.min(145, knee(w, i)));
    c["ankle_angle_" + s] = Math.max(-40, Math.min(40, ankD(w, i)));
  }
  c.lumbar_extension = Math.max(-60, Math.min(30, -trunk(w)));
  const hy = (w[23].y + w[24].y) / 2, ay = (w[27].y + w[28].y) / 2;
  c.pelvis_ty = Math.max(0.3, Math.min(1.3, ay - hy + 0.07));
  return c;
}
export function makeLoadEstimator() {
  let model = null, loading = null, last = 0, out = null;
  const buf = [];
  return {
    ready: () => !!model,
    async load() { if (!model) model = await (loading || (loading = loadForceModel())); return model; },
    push(ts, w, bodyKg = 75, loadKg = 0, heightM = 1.75, side = null) {
      const c = liveCoords(w); if (Object.values(c).some((x) => !Number.isFinite(x))) return out;
      buf.push({ t: ts / 1000, c }); while (buf.length > 9) buf.shift();
      if (!model || buf.length < 5 || ts - last < 66) return out;
      last = ts;
      const coords = {}; for (const k of Object.keys(buf[0].c)) coords[k] = buf.map((b) => b.c[k]);
      /* An external bar is folded in as extra system mass (the surrogate has
       * no separate load input), then everything is expressed in the
       * athlete's OWN body weights. Crude, and said so on the page. */
      const tot = bodyKg + Math.max(0, loadKg), k = tot / bodyKg;
      const r = predictForces(model, coords, buf.length, { massKg: tot, heightM, times: buf.map((b) => b.t) });
      const n = buf.length - 1, bw = bodyKg * 9.80665, o = {};
      r.jrfNames.forEach((nm, i) => {           // hip_r_mag -> hipJCFR
        const [j, sd] = nm.split("_"); o[j + "JCF" + sd.toUpperCase()] = r.jrf[n][i] * k;
      });
      /* Uneven loads (dumbbell in one hand, offset bar): each leg is scaled as
       * if the athlete carried twice THAT side's load, instead of the mean. */
      const ks = { L: k, R: k };
      if (side && loadKg > 0) for (const sd of ["L", "R"]) ks[sd] = (bodyKg + 2 * Math.max(0, side[sd] || 0)) / bodyKg;
      for (const [g, pre] of Object.entries(GROUPS)) for (const sd of ["l", "r"]) {
        let f = 0; r.muscleNames.forEach((nm, i) => { if (nm.endsWith("_" + sd) && pre.some((p) => nm.startsWith(p))) f += r.forces[n][i]; });
        o[g + sd.toUpperCase()] = Math.max(0, f / bw);
      }
      if (side && loadKg > 0) for (const key of Object.keys(o)) {
        o[key] *= ks[key.slice(-1)] / k;
      }
      out = o; return out;
    },
  };
}

/** Wire up #viewBiofeedback. deps: { $, tr, getLandmarker } */
export function initBiofeedback({ $, tr, getLandmarker }) {
  const st = {
    port: null, writer: null, reader: null, lm: null, stream: null, raf: 0,
    active: false, lit: null, value: NaN, lastTs: -1,
  };
  let cfg = { move: "generic", metric: "kneeFlexL", thr: 70, thr1Off: true, dir: "above", hyst: 3, baud: 9600, invert: false, zero: {}, green: "flash", sound: "beep", src: "camera", facing: "environment", extra: [], mass: 75, height: 1.75, load: 0, thr2: null, thr3: null, pins: [13, 12, 11, 8, 7] };
  try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(SKEY) || "{}") }; } catch { /* private */ }
  cfg.src = null;                                      // no source until the user picks camera or phone
  /* Load per movement and side: cfg.wt[move] = { L, R } kg. Only movements
   * marked wt take one; a kick or a jump shot never does. */
  if (!cfg.wt) { cfg.wt = {}; if (cfg.load > 0) for (const mv of ["squat", "deadlift"]) cfg.wt[mv] = { L: cfg.load / 2, R: cfg.load / 2 }; }
  const wtOf = (move) => (MOVES[move] && MOVES[move].wt ? { L: 0, R: 0, ...(cfg.wt[move] || {}) } : { L: 0, R: 0 });
  const loadOf = (move) => { const x = wtOf(move); return (+x.L || 0) + (+x.R || 0); };
  const syncExt = () => { const x = wtOf(cfg.move); EXT.L = +x.L || 0; EXT.R = +x.R || 0; EXT.body = cfg.mass || 75; };
  const metOf = (i) => (i > 1 && (cfg.tm || [])[i - 2] && METRICS[cfg.tm[i - 2]] ? cfg.tm[i - 2] : cfg.metric);
  function limOf(k) {                                   // slider range for metric k: default, or what the user set
    const m = METRICS[k] || METRICS.kneeFlexL, d = [m.unit === DEG ? -90 : 0, m.unit === "BW" ? 1000 : m.max || 180];
    const u = (cfg.lim || {})[k]; return u && Number.isFinite(u.min) && Number.isFinite(u.max) && u.max > u.min ? [u.min, u.max] : d;
  }
  const save = () => { try { localStorage.setItem(SKEY, JSON.stringify(cfg)); } catch { /* full */ } };

  const hasSerial = "serial" in navigator;
  const status = (k, vars, bad) => { const e = $("bfbPortStatus"); e.textContent = tr(k, vars); e.classList.toggle("bad", !!bad); };
  const log = (s) => { const e = $("bfbLog"); e.textContent = (s + "\n" + e.textContent).slice(0, 2000); };

  /* ---------- selects ---------- */
  function fillMoves() {
    $("bfbMove").innerHTML = Object.entries(MOVES).map(([k, m]) => `<option value="${k}">${tr(m.label)}</option>`).join("");
    $("bfbMove").value = cfg.move;
  }
  function fillMetrics() {
    const mv = MOVES[cfg.move] || MOVES.free;
    // Only time-varying metrics drive the lamp and the plot; per-jump / per-shot
    // values (jump height, release angles...) go to the table, one row each.
    // impact (g) needs the accelerometer; cadence and step time also come from the picture (camStep)
    // Per-event values (jump height, release angle and speed...) can drive the lamp too: it flashes per
    // jump / shot (Bas, 2026-12-06). They are listed after the continuous ones.
    const all = cfg.src === "phone" ? PHONE_KEYS : mv.metrics.filter((k) => k !== "runImpact");
    const live = [...all.filter((k) => !METRICS[k].ev), ...all.filter((k) => METRICS[k].ev)];
    if (!live.includes(cfg.metric)) cfg.metric = cfg.src === "phone" ? "accMag" : live.includes(mv.def) ? mv.def : live[0];
    $("bfbMetric").innerHTML = live.map((k) => `<option value="${k}">${tr(METRICS[k].label)}</option>`).join("");
    $("bfbMetric").value = cfg.metric;
  }
  function syncInputs() {
    const m = METRICS[cfg.metric] || METRICS.kneeFlexL;
    for (const i of [1, 2, 3]) {                     // each threshold row: its metric's limits (editable)
      const k = metOf(i), [mn, mx] = limOf(k), mm = METRICS[k], sfx = i === 1 ? "" : i;
      for (const id of ["bfbThr" + sfx, "bfbThrN" + sfx]) { $(id).max = mx; $(id).min = mn; $(id).step = mm.unit === "BW" || mm.unit === "m/s" ? "0.1" : "1"; }
      const box = document.querySelector(`.bfbLim[data-row="${i}"]`);
      if (box) box.innerHTML = `<input type="number" data-lim="min" value="${mn}" title="${esc(tr("bfb_limMin"))}">–<input type="number" data-lim="max" value="${mx}" title="${esc(tr("bfb_limMax"))}"> ${esc(mm.unit)}`;
      if (i > 1) {
        const sel = $("bfbThrMet" + i), live = liveKeys(MOVES[cfg.move] || MOVES.free);
        const opts = [...new Set([...live, ...AN_KEYS, "anDv", "anEmg"])].filter((x) => x !== cfg.metric);
        sel.innerHTML = `<option value="">${esc(tr("bfb_sameMetric"))}</option>` + opts.map((x) => `<option value="${x}">${esc(tr(METRICS[x].label))}</option>`).join("");
        sel.value = (cfg.tm || [])[i - 2] && opts.includes(cfg.tm[i - 2]) ? cfg.tm[i - 2] : "";
      }
    }
    $("bfbUnit").textContent = m.unit;
    { const ru = $("bfbRangeUnit"); if (ru) ru.textContent = m.unit; }
    $("bfbHint").textContent = [cfg.move === "shot" ? tr("bfb_hintShot") : cfg.move === "cmj" || cfg.move === "sj" ? tr("bfb_hintJump") : "",
      m.load ? tr("bfb_hintLoad") : ""].filter(Boolean).join(" ");
    updInfo();
    $("bfbHystUnit").textContent = m.unit;
    $("bfbHyst").step = m.unit === "BW" ? "0.1" : "1";
    $("bfbHyst").disabled = !!m.ev; $("bfbZero").disabled = !!m.ev;
    const zk = m.pair ? m.pair[0] : cfg.metric, z = cfg.zero && cfg.zero[zk];
    $("bfbZeroNote").textContent = z ? tr("bfb_zeroed", { v: z.toFixed(0) }) : "";
    $("bfbValue").textContent = "–"; $("bfbResults").innerHTML = ""; ema = emaL = emaR = NaN; buildBars();
    $("bfbThr").value = cfg.thr; $("bfbThrN").value = cfg.thr;
    $("bfbThrOn1").checked = !cfg.thr1Off; $("bfbThr").disabled = $("bfbThrN").disabled = !!cfg.thr1Off;
    for (const i of [2, 3]) {
      const t = cfg["thr" + i], on = Number.isFinite(t);
      $("bfbThrOn" + i).checked = on; $("bfbThr" + i).disabled = $("bfbThrN" + i).disabled = !on;
      $("bfbThr" + i).value = on ? t : cfg.thr; $("bfbThrN" + i).value = on ? t : "";
    }
    renderPick();
    if (document.body.classList.contains("labMode")) {       // height and mass sit in the card above (shared with Record)
      const lm = +($("labMass") || {}).value, lh = +($("labHeight") || {}).value;
      if (lm >= 20 && lm <= 250) cfg.mass = lm;
      if (lh >= 1 && lh <= 2.4) cfg.height = lh;
    }
    $("bfbMass").value = cfg.mass ?? 75; $("bfbHeight").value = cfg.height ?? 1.75; const wx = wtOf(cfg.move);
    for (const sd of ["L", "R"]) if (document.activeElement !== $("bfbLoad" + sd)) $("bfbLoad" + sd).value = wx[sd];
    syncExt();
    $("bfbLoadWrap").classList.toggle("hidden", !(MOVES[cfg.move] && MOVES[cfg.move].wt));
    $("bfbLoadNote").textContent = MOVES[cfg.move] && MOVES[cfg.move].bar ? tr("bfb_loadBarHint") : "";
    $("bfbDir").value = cfg.dir; $("bfbSound").value = cfg.sound || "beep"; $("bfbHyst").value = cfg.hyst; $("bfbBaud").value = String(cfg.baud);
    /* A paused video is read once per position: without this, a new metric kept the old one's plot on screen until
     * the video moved again (Bas, 2026-12-29). */
    if (st.stream) { st.lastVt = null; plot(performance.now()); }
  }
  // Back camera by default (Bas, 2026-12-06): a saved front camera from before this is reset once.
  if (!cfg.facingV2) { cfg.facing = "environment"; cfg.facingV2 = true; save(); }
  $("bfbMove").onchange = () => pickMove($("bfbMove").value);
  /* Feedback type and range. A new range starts around the current threshold. */
  const paintMode = () => {
    document.body.classList.toggle("bfbRange", isRange());
    $("bfbFbType").value = isRange() ? "range" : "thr";
    $("bfbRangeLo").value = Number.isFinite(+cfg.rLo) && cfg.rLo !== null ? cfg.rLo : ""; $("bfbRangeHi").value = Number.isFinite(+cfg.rHi) && cfg.rHi !== null ? cfg.rHi : "";
    $("bfbRangeUnit").textContent = (METRICS[cfg.metric] || {}).unit || "";
  };
  $("bfbFbType").onchange = () => {
    cfg.mode = $("bfbFbType").value;
    if (isRange() && !(Number.isFinite(cfg.rLo) && Number.isFinite(cfg.rHi))) { const t = +cfg.thr || 0, w = Math.max(5, Math.abs(t) * 0.1); cfg.rLo = +(t - w).toFixed(2); cfg.rHi = +(t + w).toFixed(2); }
    save(); paintMode(); buildBars();
  };
  for (const id of ["bfbRangeLo", "bfbRangeHi"]) $(id).onchange = () => { const v = parseFloat($(id).value); cfg[id === "bfbRangeLo" ? "rLo" : "rHi"] = Number.isFinite(v) ? v : null; save(); buildBars(); };
  paintMode();
  for (const [id, key, lo, hi] of [["bfbMass", "mass", 20, 250], ["bfbHeight", "height", 1, 2.4]]) {
    $(id).onchange = () => { cfg[key] = Math.max(lo, Math.min(hi, +$(id).value || 0)); $(id).value = cfg[key]; syncExt(); save(); if (key === "height") barT.reset(); };
  }
  for (const sd of ["L", "R"]) $("bfbLoad" + sd).oninput = () => {        // live while typing; no rewrite of the box
    const v = +$("bfbLoad" + sd).value; if (!Number.isFinite(v) || v < 0 || v > 300) return;
    cfg.wt = { ...cfg.wt, [cfg.move]: { ...wtOf(cfg.move), [sd]: v } }; syncExt(); save();
  };
  for (const sd of ["L", "R"]) $("bfbLoad" + sd).onchange = () => {
    const v = Math.max(0, Math.min(300, +$("bfbLoad" + sd).value || 0)); $("bfbLoad" + sd).value = v;
    cfg.wt = { ...cfg.wt, [cfg.move]: { ...wtOf(cfg.move), [sd]: v } }; syncExt(); save();
  };
  $("bfbMetric").onchange = () => {
    const before = METRICS[cfg.metric] && METRICS[cfg.metric].unit;
    cfg.metric = $("bfbMetric").value;
    const u = METRICS[cfg.metric].unit;   // a 30 deg threshold means nothing in body weights
    if (u !== before) { cfg.thr = { BW: 3, cm: 30, ms: 500, "m/s": 0.5, W: 500, Nm: 30 }[u] ?? 30; cfg.hyst = HYST[u] ?? 3; cfg.thr2 = cfg.thr3 = null; }
    syncInputs(); save();
  };
  /* Slider limits per metric (the bars and plot follow them) and an own
   * metric for thresholds 2 and 3, so one lamp can watch e.g. elbow moment
   * and another trunk lean. */
  $("viewBiofeedback").addEventListener("change", (e) => {
    const el = e.target;
    if (el.matches && el.matches(".bfbLim input")) {
      const i = +el.closest(".bfbLim").dataset.row, k = metOf(i), [mn, mx] = limOf(k);
      const v = +el.value; if (!Number.isFinite(v)) return;
      const lim = { min: mn, max: mx, [el.dataset.lim]: v };
      if (lim.max <= lim.min) return syncInputs();
      cfg.lim = { ...(cfg.lim || {}), [k]: lim }; save(); syncInputs();
    } else if (el.matches && el.matches(".bfbThrMet")) {
      const i = +el.id.slice(-1); cfg.tm = [...(cfg.tm || [null, null])]; cfg.tm[i - 2] = el.value || null;
      const [mn, mx] = limOf(metOf(i)); cfg["thr" + i] = Number.isFinite(cfg["thr" + i]) ? Math.max(mn, Math.min(mx, cfg["thr" + i])) : cfg["thr" + i];
      if (el.value && !Number.isFinite(cfg["thr" + i])) cfg["thr" + i] = +(mn + (mx - mn) * 0.5).toFixed(1);
      lampEma[i - 1] = NaN; save(); syncInputs();
      const an = METRICS[el.value] && METRICS[el.value].an;
      if (an != null && !(cfg.an || []).includes(an)) { cfg.an = [...(cfg.an || []), an]; save(); renderAnPick(); if (st.ver >= 5) writeLine("A"); }
      anPlot();
    }
  });
  /* Orange (2) and red (3) thresholds: optional, off = null. Turning one on
   * starts it a step beyond the one before, in the "light when" direction. */
  for (const i of [2, 3]) {
    const clamp = (v) => Math.max(+$("bfbThr" + i).min, Math.min(+$("bfbThr" + i).max, v));
    $("bfbThrOn" + i).onchange = () => {
      if ($("bfbThrOn" + i).checked) {
        const own = metOf(i) !== cfg.metric, [mn, mx] = limOf(metOf(i));
        const prev = own ? mn + (mx - mn) * 0.4 : Number.isFinite(cfg["thr" + (i - 1)]) ? cfg["thr" + (i - 1)] : cfg.thr;
        const d = Math.max(+$("bfbThr" + i).step || 1, (mx - mn) * 0.1) * (cfg.dir === "above" ? 1 : -1);
        cfg["thr" + i] = +clamp(prev + d).toFixed(2);
      } else cfg["thr" + i] = null;
      save(); syncInputs();
    };
    $("bfbThr" + i).oninput = () => { cfg["thr" + i] = +$("bfbThr" + i).value; $("bfbThrN" + i).value = cfg["thr" + i]; save(); };
    $("bfbThrN" + i).onchange = () => { cfg["thr" + i] = clamp(+$("bfbThrN" + i).value || 0); $("bfbThr" + i).value = cfg["thr" + i]; save(); };
  }
  $("bfbThrOn1").onchange = () => { cfg.thr1Off = !$("bfbThrOn1").checked; save(); syncInputs(); };
  $("bfbThr").oninput = () => { cfg.thr = +$("bfbThr").value; $("bfbThrN").value = cfg.thr; save(); };
  $("bfbThrN").onchange = () => { cfg.thr = Math.max(+$("bfbThr").min || 0, Math.min(+$("bfbThr").max || 180, +$("bfbThrN").value || 0)); $("bfbThr").value = cfg.thr; save(); };
  $("bfbDir").onchange = () => { cfg.dir = $("bfbDir").value; save(); };
  $("bfbHyst").onchange = () => { cfg.hyst = Math.max(0, +$("bfbHyst").value || 0); save(); };
  $("bfbBaud").onchange = async () => { cfg.baud = +$("bfbBaud").value; save(); if (st.port) await openPort(st.port); };

  /* ---------- sound (Web Audio, no Arduino needed) ----------
   * off | beep: one beep when the threshold is crossed | repeat: beeps every
   * 0.4 s while over it. Events (jump/shot) get a high double beep on a hit
   * and a low one on a miss. Created on the Activate click: browsers only
   * allow audio after a user gesture. */
  let actx = null, overSince = false;
  function tone(f = 880, ms = 120, when = 0) {
    if (cfg.sound === "off") return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state !== "running") actx.resume();
      const t = actx.currentTime + when, o = actx.createOscillator(), g = actx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + ms / 1000 + 0.02);
    } catch { /* no audio */ }
  }
  setInterval(() => { if (st.stream && overSince && cfg.sound === "repeat") tone(880, 90); }, 400);
  $("bfbSound").onchange = () => { cfg.sound = $("bfbSound").value; save(); tone(880, 120); };

  /* ---------- body map ---------- */
  let region = null;
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function renderBody() {
    const host = $("bfbBody"); if (!host) return;
    const mv = region ? (REGION_MOVES[region] || []) : [];
    host.innerHTML = bodyMapHTML(tr, { selected: region, trained: regionsOfMove(cfg.move), regions: Object.keys(REGION_MOVES), list: false })
      + (region
        ? `<div class="bfbChips"><b>${esc(tr("bm_" + region))}</b> ${mv.map((k) =>
            `<button type="button" class="ghost bmEx${k === cfg.move ? " on" : ""}" data-bfbmove="${k}">${esc(tr(MOVES[k].label))}</button>`).join("")}</div>`
        : "");
  }
  function pickMove(k) {
    cfg.move = k; const mv = MOVES[k];
    cfg.metric = mv.def; cfg.thr = mv.thr; cfg.dir = mv.dir; cfg.hyst = HYST[METRICS[mv.def].unit] ?? 3; cfg.thr2 = cfg.thr3 = null; cfg.tm = [null, null];
    $("bfbMove").value = k; fillMetrics(); syncInputs(); save(); renderBody(); renderQuick();
  }
  $("bfbBody").addEventListener("click", (e) => {
    const b = e.target.closest("[data-bfbmove]"); if (b) { pickMove(b.dataset.bfbmove); return; }
    const g = e.target.closest("[data-region]"); if (g) { region = g.dataset.region === region ? null : g.dataset.region; renderBody(); }
  });
  $("bfbBody").addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target.closest("[data-region]")) { e.preventDefault(); e.target.closest("[data-region]").dispatchEvent(new window.MouseEvent("click", { bubbles: true })); }
  });

  /* ---------- serial ---------- */
  async function listPorts() {
    const sel = $("bfbPortSel");
    if (!hasSerial) { sel.innerHTML = ""; return; }
    const ports = await navigator.serial.getPorts();
    sel.innerHTML = `<option value="">${tr("bfb_portPick")}</option>` + ports.map((p, i) => {
      const inf = p.getInfo(); const id = inf.usbVendorId ? `USB ${inf.usbVendorId.toString(16)}:${(inf.usbProductId || 0).toString(16)}` : tr("bfb_portN", { n: i + 1 });
      return `<option value="${i}">${id}${p === st.port ? " ✓" : ""}</option>`;
    }).join("");
    sel._ports = ports;
    if (st.port) sel.value = String(ports.indexOf(st.port));
  }
  async function closePort() {
    try { if (st.reader) { await st.reader.cancel(); st.reader.releaseLock(); } } catch { /* gone */ }
    try { if (st.writer) { st.writer.releaseLock(); } } catch { /* gone */ }
    try { if (st.port) await st.port.close(); } catch { /* already closed */ }
    st.reader = st.writer = null; st.lit = null;
  }
  async function openPort(port) {
    await closePort();
    try {
      await port.open({ baudRate: cfg.baud });
      st.port = port; st.writer = port.writable.getWriter();
      status("bfb_portOpen", { baud: cfg.baud });
      readLoop(port);
      await listPorts();
      // Uno-style boards reset when the port opens; give the bootloader a moment.
      st.v3 = false; st.ver = 0; st.boardPins = null; renderPins();
      setTimeout(() => { writeLine("V"); writeLine("?"); send(false, true); }, 1800);
    } catch (e) { st.port = null; status("bfb_portFail", { err: e.message }, true); }
    renderConn();
  }
  /* Live analog inputs A0-A5 (sketch v5 "A"/"a" -> "AN v0,...,v5" at 25 Hz). */
  const AN_COL = ["#4fb3a0", "#7aa2f7", "#e8823a", "#c678dd", "#e5c07b", "#f7768e"], anHist = [];
  /* Scaling factor per input (Arduino window): value shown/used = raw 0-1023 x factor. */
  const anScale = (i) => { const f = +((cfg.anScale || [])[i]); return Number.isFinite(f) && f !== 0 ? f : 1; };
  function applyAnScale() {
    for (let i = 0; i < 6; i++) { const m = METRICS["an" + i]; m.max = Math.round(5 * Math.abs(anScale(i)) * 100) / 100; m.unit = anScale(i) === 1 ? "V" : "V×" + anScale(i); }
  }
  applyAnScale();
  function renderAnPick() {
    const sel = cfg.an || [];
    for (const [hostId, withScale] of [["bfbAnPick", true], ["bfbAnPick2", false]]) {
      const host = $(hostId); if (!host) continue;
      host.innerHTML = [0, 1, 2, 3, 4, 5].map((i) => `<label><input type="checkbox" data-an="${i}"${sel.includes(i) ? " checked" : ""}${st.port ? "" : " disabled"}>
        <span class="bfbSw" style="background:${AN_COL[i]}"></span>A${i}${withScale ? ` <span class="note">×</span><input type="number" class="bfbAnScale" data-anscale="${i}" step="any" value="${anScale(i)}" title="${esc(tr("bfb_anScale"))}">` : ""} <span class="note" data-anv="${i}"></span></label>`).join("");
      for (const inp of host.querySelectorAll("[data-anscale]")) inp.onchange = () => {
        const i = +inp.dataset.anscale, f = +inp.value;
        cfg.anScale = [...(cfg.anScale || [1, 1, 1, 1, 1, 1])]; cfg.anScale[i] = Number.isFinite(f) && f !== 0 ? f : 1; save();
        applyAnScale(); renderAnPick(); syncInputs(); anPlot();
      };
    }
    anFold();
    for (const cb of document.querySelectorAll("#bfbAnPick [data-an], #bfbAnPick2 [data-an]")) cb.onchange = () => {
      const i = +cb.dataset.an; cfg.an = cb.checked ? [...new Set([...(cfg.an || []), i])] : (cfg.an || []).filter((x) => x !== i); save();
      anHist.length = 0;
      if (st.ver >= 5) writeLine(cfg.an.length ? "A" : "a");
      else { flashHint(); writeLine(cfg.an.includes(0) ? "S" : "s"); }   // old board: only A0 can be previewed
      renderAnPick(); anPlot();
    };
  }
  /* Drawn twice: in the Arduino window and under the main plot on the page
   * (the page one only while some input is ticked). Thresholds of lamps that
   * watch an analog input are drawn as dashed lines in the lamp colour. */
  /* Without the camera running, lamps that watch an analog input still work:
   * evaluated here on every reading (the camera loop does it when it runs). */
  function anLamps() {
    if (st.stream) return;
    if (![1, 2, 3].some((r) => METRICS[metOf(r)] && METRICS[metOf(r)].an != null)) return;
    const sts = lampStates(NaN, (k) => (METRICS[k] && METRICS[k].an != null ? AN_LIVE[METRICS[k].an] : NaN));
    showLamps(sts); if (st.active) sendLamps(sts);
  }
  /* The page's "Live inputs" block is folded unless an Arduino is connected: it opens when a port
   * connects and folds when it goes (a tap on its title still opens it by hand). */
  function anFold() {
    const box = $("bfbAnWrap"); if (!box) return;
    const has = !!st.port; if (box._port !== has) { box._port = has; box.open = has || !!(st.hr && st.hr.on); }
  }
  function anPlot() {
    anFold();
    anPlotOn("bfbAnCv"); if (!(st.hr && st.hr.on)) anPlotOn("bfbAnCv2");
  }
  /* Demo: a virtual heart-rate monitor in place of the Arduino inputs (a synthetic ECG-like trace;
   * the rate climbs while the demo video plays and settles when it is paused). Not a measurement. */
  function hrTick() {
    const h = st.hr, now = performance.now(), cv = $("bfbAnCv2"); if (!h || !h.on || !cv) return;
    const playing = !!st.stream && !$("bfbVideo").paused;
    h.bpm += ((playing ? 132 : 72) - h.bpm) * 0.003 + (Math.random() - 0.5) * 0.25;
    h.ph += (h.bpm / 60) * ((now - h.last) / 1000); h.last = now;
    const p = h.ph % 1, g = (c0, w, a) => a * Math.exp(-((p - c0) ** 2) / (2 * w * w));
    h.hist.push({ t: now, v: g(0.2, 0.025, 0.12) + g(0.36, 0.008, -0.12) + g(0.385, 0.009, 1) + g(0.41, 0.009, -0.22) + g(0.62, 0.045, 0.3) + (Math.random() - 0.5) * 0.02 });
    while (h.hist.length && h.hist[0].t < now - 6000) h.hist.shift();
    if (!cv.offsetParent) return;
    const W = cv.clientWidth || 400, H = cv.clientHeight || 110, dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const X = (t) => 6 + ((t - (now - 6000)) / 6000) * (W - 12), Y = (v) => H - 14 - ((v + 0.3) / 1.4) * (H - 34);
    c.strokeStyle = "#ef4444"; c.lineWidth = 1.8; c.beginPath(); h.hist.forEach((q, j) => (j ? c.lineTo(X(q.t), Y(q.v)) : c.moveTo(X(q.t), Y(q.v)))); c.stroke();
    c.fillStyle = "#ef4444"; c.font = "700 15px system-ui, sans-serif"; c.fillText("♥ " + Math.round(h.bpm) + " bpm", 8, 16);
    c.fillStyle = "#888"; c.font = "11px system-ui, sans-serif"; c.textAlign = "right"; c.fillText(tr("bfb_hrVirtual"), W - 6, 14); c.textAlign = "left";
  }
  function hrDemo(on) {
    st.hr = st.hr || { on: false, hist: [], ph: 0, bpm: 72, last: 0, timer: null };
    st.hr.on = on; clearInterval(st.hr.timer); st.hr.timer = null; $("bfbHrDemo").checked = on;
    if (on) { st.hr.hist.length = 0; st.hr.last = performance.now(); st.hr.timer = setInterval(hrTick, 20); $("bfbAnWrap").open = true; }
    else anPlot();
  }
  $("bfbHrDemo").onchange = () => hrDemo($("bfbHrDemo").checked);
  function anPlotOn(id) {
    const cv = $(id); if (!cv || !cv.isConnected || !cv.offsetParent) return;
    const W = cv.clientWidth || 400, H = cv.clientHeight || 110, dpr = window.devicePixelRatio || 1;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const now = performance.now(); while (anHist.length && anHist[0].t < now - 10000) anHist.shift();
    const ends = (cfg.an || []).length ? cfg.an.map((i) => 5 * anScale(i)) : [5];
    const hi = Math.max(0, ...ends), lo = Math.min(0, ...ends), span = hi - lo || 1;
    const X = (t) => 30 + ((t - (now - 10000)) / 10000) * (W - 34), Y = (v) => 6 + (1 - (v - lo) / span) * (H - 16);
    const lab = (x) => String(Math.round(x * 100) / 100);
    c.font = "10px system-ui, sans-serif"; c.fillStyle = "#888"; c.fillText(lab(hi), 0, 12); c.fillText(lab(lo), 0, H - 8);
    if ((cfg.an || []).length && !anHist.length) {
      c.fillStyle = "#aaa"; c.font = "12px system-ui, sans-serif";
      c.fillText(st.port ? (st.ver >= 5 ? tr("bfb_anWait") : tr("bfb_anOld")) : tr("bfb_flashConnect"), 40, H / 2);
    }
    c.setLineDash([5, 4]); c.lineWidth = 1.4;
    for (const r of [1, 2, 3]) {
      const k = metOf(r), t = r === 1 ? cfg.thr : cfg["thr" + r];
      if (!METRICS[k] || METRICS[k].an == null || !Number.isFinite(t)) continue;
      c.strokeStyle = LVCOL[r - 1]; c.beginPath(); c.moveTo(30, Y(t)); c.lineTo(W - 4, Y(t)); c.stroke();
    }
    c.setLineDash([]);
    for (const i of cfg.an || []) {
      c.strokeStyle = AN_COL[i]; c.lineWidth = 1.8; c.beginPath();
      anHist.forEach((h, j) => (j ? c.lineTo(X(h.t), Y(h.v[i])) : c.moveTo(X(h.t), Y(h.v[i])))); c.stroke();
    }
  }
  /* "Pseudo-EMG": the chosen input's voltage on LCD line 2, ~4 times a
   * second (raw 0..1023 → 0..5 V, before the × scale). Line 1 stays the lamp text. */
  const emgPin = () => (Number.isInteger(cfg.emgPin) ? cfg.emgPin : 0);
  const emg = { mean: NaN, env: 0 };
  function emgStep(raw) {
    const V = raw[emgPin()] / 1023 * 5; if (!Number.isFinite(V)) return;
    emg.mean = Number.isFinite(emg.mean) ? emg.mean + 0.08 * (V - emg.mean) : V;   // ~0.5 s baseline at 25 Hz
    emg.env += 0.3 * (Math.abs(V - emg.mean) * 1000 - emg.env);
    AN_LIVE[6] = 5 - V; AN_LIVE[7] = emg.env;
  }
  // Line 2 modes: "" off, "v" pin voltage, "dv" ΔV red−blue, "emg" envelope
  const lcdMode = () => (["v", "dv", "emg"].includes(cfg.lcdV) ? cfg.lcdV : Number.isInteger(cfg.lcdV) ? "v" : "");
  function lcdVolt(raw) {
    const m = lcdMode(); if (!m || !st.writer || !(st.ver >= 8)) return;
    const t = performance.now(); if (t - (st.lcdVT || 0) < 250) return; st.lcdVT = t;
    const i = emgPin(), V = raw[i] / 1023 * 5;
    const txt = m === "v" ? `A${i} ${V.toFixed(2)} V` : m === "dv" ? `dV ${(5 - V).toFixed(2)} V` : `EMG ${Math.round(emg.env)} mV`;
    writeLine("w2:" + txt.padEnd(16), true);
  }
  function renderLcdV() {
    $("bfbLcdV").value = lcdMode(); $("bfbEmgPin").value = String(emgPin());
    $("bfbLcdVNote").textContent = emgPin() > 0 ? tr("bfb_lcdVPin") : "";
  }
  const lcdSrcOn = () => {
    const i = emgPin(); if (!(cfg.an || []).includes(i)) { cfg.an = [...(cfg.an || []), i]; save(); renderAnPick(); }
    if (st.ver >= 5) writeLine("A");
  };
  $("bfbLcdV").onchange = () => {
    cfg.lcdV = $("bfbLcdV").value || null; save(); renderLcdV();
    if (!cfg.lcdV) { writeLine("w2:", true); return; }
    lcdSrcOn();
  };
  $("bfbEmgPin").onchange = () => { cfg.emgPin = +$("bfbEmgPin").value; emg.mean = NaN; emg.env = 0; save(); renderLcdV(); lcdSrcOn(); };
  renderLcdV();
  function onLine(ln) {
    const fm = /^F (\d+)$/.exec(ln);
    if (fm) {                                        // v4 board: A0 only, via its "S" stream
      const v = [+fm[1] * AN_V * anScale(0), NaN, NaN, NaN, NaN, NaN]; AN_LIVE[0] = v[0]; anHist.push({ t: performance.now(), v }); anPlot(); anLamps();
      for (const el of document.querySelectorAll('[data-anv="0"]')) el.textContent = Math.round(v[0] * 100) / 100;
      return true;
    }
    if (/^(STREAM_ON|STREAM_OFF|AN_ON|AN_OFF)$/.test(ln)) return true;
    if (ln.startsWith("AN ")) {
      const v = ln.slice(3).split(",").map(Number); if (v.length !== 6) return true;
      emgStep(v); lcdVolt(v);
      v.forEach((x, i) => { v[i] = x * AN_V * anScale(i); AN_LIVE[i] = v[i]; });   // volts (0-5 V) x factor
      anHist.push({ t: performance.now(), v }); anPlot(); anLamps();
      for (const i of cfg.an || []) for (const el of document.querySelectorAll(`[data-anv="${i}"]`)) el.textContent = Math.round(v[i] * 100) / 100;
      return true;                                   // not logged: 25 lines a second
    }
    if (ln.startsWith("BIOSCOUT_LAMP_READY")) { st.ver = +((/v(\d+)/.exec(ln) || [])[1] || 2); st.v3 = st.ver >= 3; renderPins(); if (st.ver < 5) flashHint(); lcdRetry(); }
    const vm = /^VERSION (\d+)/.exec(ln) || (/^PIN \d+ [01]/.test(ln) ? [0, 5] : null);
    if (vm && +vm[1] > (st.ver || 0)) { st.ver = +vm[1]; st.v3 = true; renderPins(); lcdRetry(); $("bfbFlashNote").textContent = ""; $("bfbFlash").classList.remove("pulse"); if ((cfg.an || []).length && st.ver >= 5) writeLine("A"); }
    const m = /^PINS ([\d,]+)/.exec(ln);
    if (m) {
      st.v3 = true; st.boardPins = m[1].split(",").map(Number);
      if (importPins) {
        importPins = false;
        const P = [...(cfg.pins || [13, 12, 11, 8, 7])]; for (let i = 0; i < 3; i++) P[i] = st.boardPins[i] || 0;
        cfg.pins = P; save();
        $("bfbFlashNote").textContent = tr("bfb_pinsImported", { pins: P.slice(0, 3).map((n) => n || "–").join(", ") });
      }
      renderPins();
    }
  }
  async function readLoop(port) {
    const dec = new TextDecoder(); let buf = "";
    try {
      st.reader = port.readable.getReader();
      for (;;) {
        const { value, done } = await st.reader.read(); if (done) break;
        buf += dec.decode(value); let i;
        while ((i = buf.indexOf("\n")) >= 0) { const ln = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (ln && onLine(ln)) continue; if (ln && ln !== st.lastRx) { st.lastRx = ln; log("← " + ln); } }
      }
    } catch { /* port closed or unplugged */ }
  }
  /* Lamp level 0-3 on the wire: "L<n>" for a v3 sketch, plain 1/0 (yellow
   * only) for an older one, which ignores the L. */
  const lvMsg = (lv) => (st.v3 ? "L" + lv : lv ? "1" : "0");
  async function sendLevel(lv, force = false) {
    if (cfg.invert) lv = lv ? 0 : 1;
    if (!force && st.lit === lv) return;
    st.lit = lv;
    showDots(lv);
    if (!st.writer) return;
    try { await st.writer.write(new TextEncoder().encode(lvMsg(lv) + "\n")); log("→ " + lvMsg(lv)); }
    catch (e) { status("bfb_portFail", { err: e.message }, true); }
  }
  /* Text per lamp (sketch v8): while lamp n is the highest one lit, the LCD
   * shows its text ("Move up", "Stop"...). Sent with lowercase w1:/w2:, which
   * the board shows WITHOUT saving -- a flashing lamp would otherwise wear out
   * the EEPROM. Level 0 shows the "no lamp" text, or the saved screen text. */
  /* Called whenever the lamps change (camera, events, pressure). The text of
   * the highest lamp lit shows when its line is crossed and STAYS until another
   * line is crossed: going back below every line keeps it, unless a "No lamp
   * lit" text is set. On the video always; on the LCD while Activate is on. */
  function lampMsg(sts) {
    const top = sts.lastIndexOf(true);
    if (top === st.msgTop) return;
    st.msgTop = top;
    if (top >= 0 && +(cfg.motor || {}).lamp === top + 1) motorPulse();   // crossed into the motor's lamp
    const T = cfg.lampTxt || [], txt = top >= 0 ? (T[top + 1] || "") : (T[0] || "");
    if (!txt) return;                                // nothing set for this lamp: keep what is shown
    const msg = $("bfbLampMsg");
    if (msg) { msg.textContent = txt; msg.style.color = top >= 0 ? LVCOL[top] : "#fff"; }
    lcdLampText(txt);                                // the LCD follows as soon as a board is connected
  }
  /* Motor (through a transistor on a free pin, default 9): on for N seconds
   * when the chosen lamp's line is crossed. Uses the pin tester command
   * T<pin>:1 / :0 (firmware v5+), so no new upload is needed. */
  cfg.motor = { lamp: 0, pin: 9, secs: 2, ...(cfg.motor || {}) };
  let motorTo = 0;
  async function motorPulse() {
    const M = cfg.motor; if (!st.writer || !(st.ver >= 5) || !M.pin) return;
    clearTimeout(motorTo);
    await writeLine(`T${M.pin}:1`, true);
    motorTo = setTimeout(() => writeLine(`T${M.pin}:0`, true), Math.max(0.1, +M.secs || 2) * 1000);
  }
  $("bfbMotPin").innerHTML = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((n) => `<option>${n}</option>`).join("");
  $("bfbMotLamp").value = String(cfg.motor.lamp); $("bfbMotPin").value = String(cfg.motor.pin); $("bfbMotSecs").value = cfg.motor.secs;
  /* The motor's lamp is set in the Arduino window or with the motor tick on each threshold row; the two stay in step. */
  const paintMotTicks = () => { for (const cb of document.querySelectorAll("[data-motrow]")) cb.checked = +cfg.motor.lamp === +cb.dataset.motrow; $("bfbMotLamp").value = String(cfg.motor.lamp); };
  $("bfbMotLamp").onchange = () => { cfg.motor.lamp = +$("bfbMotLamp").value; save(); paintMotTicks(); };
  for (const cb of document.querySelectorAll("[data-motrow]")) cb.onchange = () => { cfg.motor.lamp = cb.checked ? +cb.dataset.motrow : 0; save(); paintMotTicks(); };
  paintMotTicks();
  $("bfbMotPin").onchange = () => { writeLine(`T${cfg.motor.pin}:0`, true); cfg.motor.pin = +$("bfbMotPin").value; save(); };
  $("bfbMotSecs").onchange = () => { const s = +$("bfbMotSecs").value; cfg.motor.secs = Number.isFinite(s) && s > 0 ? Math.min(30, s) : 2; $("bfbMotSecs").value = cfg.motor.secs; save(); };
  $("bfbMotTest").onclick = () => {
    const n = $("bfbMotNote");
    if (!st.port || !st.writer) { n.textContent = tr("bfb_lcdConnect"); return; }
    if (!(st.ver >= 5)) { n.textContent = tr("bfb_lcdOld"); return; }
    n.textContent = tr("bfb_motOn", { pin: cfg.motor.pin, s: Math.max(0.1, +cfg.motor.secs || 2) });
    motorPulse();
  };
  async function lcdLampText(txt) {
    if (!st.writer) return;
    if (!(st.ver >= 8)) { $("bfbLcdNote").textContent = tr("bfb_lcdOld"); $("bfbLcdFlash").classList.remove("hidden"); flashHint(); return; }
    await writeLine("w1:" + lcdAscii(txt), true);
    if (!lcdMode()) await writeLine("w2:", true);       // line 2 keeps the live voltage when one is chosen
  }
  const send = (on, force = false) => sendLevel(on ? 1 : 0, force);
  const writeLine = async (txt, quiet = false) => {
    if (!st.writer) return;
    try { await st.writer.write(new TextEncoder().encode(txt + "\n")); if (!quiet) log("→ " + txt); } catch { /* port gone */ }
  };
  /* "Connect external device": a small button opens a window listing the
   * devices (only the Arduino for now); the dot next to it is green while a
   * board is connected. */
  $("bfbDevBtn").onclick = () => { $("bfbDevDlg").showModal(); listPorts(); };
  $("bfbDevClose").onclick = () => $("bfbDevDlg").close();
  $("bfbDevArduino").onclick = () => {
    const p = $("bfbArduinoPanel"); p.classList.toggle("hidden");
    $("bfbDevArduino").classList.toggle("on", !p.classList.contains("hidden"));
  };
  function renderConn() {
    $("bfbDevDot").classList.toggle("on", !!st.port);
    $("bfbDisconnect").disabled = !st.port;
    $("bfbTestOn").disabled = $("bfbTestOff").disabled = !st.port;
    for (const b of document.querySelectorAll("#bfbArduinoPanel [data-testlv]")) b.disabled = !st.port;
    renderPins();
  }
  $("bfbChoosePort").onclick = async () => {
    if (!hasSerial) return;
    try { const p = await navigator.serial.requestPort(); await openPort(p); }
    catch { /* user cancelled the picker */ }
  };
  $("bfbPortSel").onchange = async () => {
    const p = ($("bfbPortSel")._ports || [])[+$("bfbPortSel").value];
    if (p && p !== st.port) await openPort(p);
  };
  $("bfbDisconnect").onclick = async () => { await send(false, true); await closePort(); st.port = null; status("bfb_portNone"); renderConn(); listPorts(); };
  /* Pin tester: switch any digital pin 2-13 on or off, to find which
   * socket a cable is in or check an LED. Needs sketch v4+ ("T<pin>:<0|1>"). */
  const pinOn = new Set();
  function renderPinTest() {
    const host = $("bfbPinTest"); if (!host) return;
    const P = cfg.pins || [13, 12, 11, 8, 7], role = {}; for (const i of [2, 1, 0]) if (P[i]) role[P[i]] = LVCOL[i];
    host.innerHTML = Array.from({ length: 12 }, (_, j) => j + 2).map((n) =>
      `<button type="button" class="ghost bfbPinBtn${pinOn.has(n) ? " on" : ""}" data-tpin="${n}"${st.port || assignLamp != null ? "" : " disabled"}
        style="${role[n] ? `box-shadow:inset 0 -3px 0 ${role[n]}` : ""}">${n}</button>`).join("")
;
    /* Pulse > 0: a tap lights the pin for that long; 0: tap on, tap off. */
    for (const b of host.querySelectorAll("[data-tpin]")) b.onclick = () => {
      if (assignLamp != null) { setLampPin(assignLamp, +b.dataset.tpin); return; }
      if (!(st.ver >= 5)) { flashHint(); return; }               // older sketches read "T6:1" as "lamp on"
      const n = +b.dataset.tpin, ms = +cfg.pulse || 0, on = !pinOn.has(n);
      on ? pinOn.add(n) : pinOn.delete(n); writeLine(`T${n}:${on ? 1 : 0}`); renderPinTest();
      if (on && ms > 0) setTimeout(() => { if (pinOn.delete(n)) { writeLine(`T${n}:0`); renderPinTest(); } }, ms);
    };
  }
  if (cfg.pulse == null) cfg.pulse = 1000;
  $("bfbPulse").value = cfg.pulse;
  $("bfbPulse").onchange = () => { cfg.pulse = Math.max(0, Math.min(10000, +$("bfbPulse").value || 0)); $("bfbPulse").value = cfg.pulse; save(); };
  /* Update board firmware: writes the bundled sketch (.hex, built from the
   * .ino in the repo) through this same port. Fixes "old sketch" for good. */
  /* Flash progress / result, shown at the top AND next to the screen-text button (the user may be scrolled down there). */
  const flashMsg = (m) => { $("bfbFlashNote").textContent = m; if (!$("bfbLcdFlash").classList.contains("hidden")) $("bfbLcdNote").textContent = m; };
  /* The text inside an Intel HEX image (to read the firmware version it carries). */
  const hexText = (hex) => { let o = ""; for (const l of hex.split(/\r?\n/)) if (l.slice(7, 9) === "00") for (let i = 9; i < l.length - 2; i += 2) o += String.fromCharCode(parseInt(l.slice(i, i + 2), 16)); return o; };
  function flashHint() { $("bfbFlashNote").textContent = tr("bfb_flashNeed"); $("bfbFlash").classList.add("pulse"); }
  /* LCD 1602 text (sketch v7): "W1:<text>" / "W2:<text>", 16 characters a
   * line, ASCII only (the LCD has no accents: "Übung" -> "Ubung"). The board
   * keeps the last text in EEPROM, so it is still there after a power-off. */
  const lcdAscii = (s) => String(s || "").replace(/ß/g, "ss").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "?").slice(0, 16);
  cfg.lcd = Array.isArray(cfg.lcd) ? cfg.lcd : ["BioScout", "ready"];
  let lcdPending = null;
  /* After a firmware update the board answers "VERSION 7": send the waiting text then. */
  const lcdRetry = () => { if (lcdPending && st.ver >= 7) lcdSend(lcdPending); };
  $("bfbLcd1").value = cfg.lcd[0] || ""; $("bfbLcd2").value = cfg.lcd[1] || "";
  async function lcdSend(lines) {
    if (!st.port) { $("bfbLcdNote").textContent = tr("bfb_lcdConnect"); return; }
    if (!(st.ver >= 7)) {                         // old firmware: offer the update right here, send once it is on
      $("bfbLcdNote").textContent = tr("bfb_lcdOld"); flashHint();
      $("bfbLcdFlash").classList.remove("hidden"); lcdPending = lines; return;
    }
    lcdPending = null; $("bfbLcdFlash").classList.add("hidden");
    const L = lines.map(lcdAscii);
    await writeLine("W1:" + L[0]); await writeLine("W2:" + L[1]);
    $("bfbLcdNote").textContent = tr("bfb_lcdSent");
  }
  const lcdApply = () => {
    cfg.lcd = [$("bfbLcd1").value, $("bfbLcd2").value]; save();
    $("bfbLcd1").value = lcdAscii(cfg.lcd[0]); $("bfbLcd2").value = lcdAscii(cfg.lcd[1]);
    lcdSend(cfg.lcd);
  };
  $("bfbLcdClear").onclick = () => lcdSend(["", ""]);
  cfg.lampTxt = Array.isArray(cfg.lampTxt) ? cfg.lampTxt : ["", "", "", ""];
  for (const el of document.querySelectorAll("[data-lamptxt]")) {
    const i = +el.dataset.lamptxt; el.value = cfg.lampTxt[i] || "";
    el.oninput = () => { cfg.lampTxt[i] = el.value; save(); };
    el.onchange = () => {
      el.value = lcdAscii(el.value); cfg.lampTxt[i] = el.value; save();
      if (st.port && !(st.ver >= 8)) { $("bfbLcdNote").textContent = tr("bfb_lcdOld"); $("bfbLcdFlash").classList.remove("hidden"); flashHint(); }
    };
  }
  $("bfbLcdFlash").onclick = () => { $("bfbLcdNote").textContent = ""; $("bfbFlash").click(); };
  /* No button: the text goes to the board when a box is left or Enter is pressed. */
  for (const id of ["bfbLcd1", "bfbLcd2"]) { $(id).onchange = lcdApply; $(id).onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); lcdApply(); } }; }
  $("bfbFlash").onclick = async () => {
    const port = st.port; if (!port) { $("bfbFlashNote").textContent = tr("bfb_flashConnect"); return; }
    $("bfbFlash").disabled = true; $("bfbFlash").classList.remove("pulse");
    try {
      // "?check" makes the service worker go to the network: a cached older .hex would flash the old firmware again
      const hex = await (await fetch(new URL("../assets/arduino/biofeedback_lamp/biofeedback_lamp.hex?check=" + Date.now(), import.meta.url), { cache: "no-store" })).text();
      const hv = (/BIOSCOUT_LAMP_READY v(\d+)/.exec(hexText(hex)) || [])[1];
      flashMsg(tr("bfb_flashing", { p: 0 }) + (hv ? ` (v${hv})` : ""));
      await closePort();
      const r = await flashUno(port, hex, { onProgress: (f) => flashMsg(tr("bfb_flashing", { p: Math.round(f * 100) })) });
      flashMsg(tr("bfb_flashDone", { kb: (r.bytes / 1024).toFixed(1) }));
      await openPort(port);
      setTimeout(async () => { const P = cfg.pins || [13, 12, 11, 8, 7]; for (let i = 0; i < 3; i++) await writeLine(`P${i}:${P[i]}`); }, 2600);
    } catch (e) {
      flashMsg(tr("bfb_flashFail", { err: e.message }));
      try { await openPort(port); } catch { /* leave it */ }
    }
    $("bfbFlash").disabled = false;
  };
  $("bfbTestOn").onclick = () => sendLevel(3, true);
  $("bfbTestOff").onclick = async () => {        // the one "All off": lamps and any pin switched on in "Test each pin"
    lampsOff(); for (const n of [...pinOn]) await writeLine(`T${n}:0`); pinOn.clear(); await sendLevel(0, true); renderPinTest();
  };
  /* Lamp 1/2/3 buttons: each switches only its own lamp, on and off.
   * Sketch v5 drives the lamp's pin directly (T<pin>); older sketches only
   * know levels, so there the button shows that level. */
  const lampOn = [false, false, false];
  const lampTest = async (b) => {
    const i = +b.dataset.testlv - 1, P = cfg.pins || [13, 12, 11, 8, 7];
    lampOn[i] = !lampOn[i];
    for (const x of document.querySelectorAll("#bfbArduinoPanel [data-testlv]")) x.classList.toggle("on", lampOn[+x.dataset.testlv - 1]);
    if (!P[i]) { lampOn[i] = false; b.classList.remove("on"); return; }
    if (st.ver >= 5) await writeLine(`T${P[i]}:${lampOn[i] ? 1 : 0}`);
    else { lampOn[i] = false; b.classList.remove("on"); flashHint(); }
  };
  const bindLampTests = () => { for (const b of document.querySelectorAll("#bfbArduinoPanel [data-testlv]")) b.onclick = () => lampTest(b); };
  const lampsOff = () => { lampOn.fill(false); for (const x of document.querySelectorAll("#bfbArduinoPanel [data-testlv]")) x.classList.remove("on"); };
  /* Pins: which Arduino pin drives each lamp. A v3 sketch takes "P<i>:<pin>"
   * and keeps it in EEPROM, so trying another pin or cable needs no upload. */
  const PIN_KEYS = ["bfb_pinY", "bfb_pinO", "bfb_pinR"];   // slots 3-4 (green, old relay) not shown
  let assignLamp = null;
  function setLampPin(i, pin) {
    const P = [...(cfg.pins || [13, 12, 11, 8, 7])];
    if (pin) for (let j = 0; j < 3; j++) if (j !== i && P[j] === pin) { P[j] = 0; if (st.v3) writeLine(`P${j}:0`); }   // one lamp per pin
    P[i] = pin; cfg.pins = P; save(); assignLamp = null;
    if (st.v3) writeLine(`P${i}:${pin}`);
    renderPins();
  }
  function renderPins() {
    const host = $("bfbPins"); if (!host) return;
    const P = cfg.pins || [13, 12, 11, 8, 7];
    /* Each lamp: colour + name + its pin. Tap the pin chip, then a number in
     * "Test each pin" (or None) -- no dropdowns. */
    host.innerHTML = PIN_KEYS.map((k, i) => `<div class="bfbLampChip${assignLamp === i ? " on" : ""}">
        <input type="color" class="bfbCol" data-col="${i}" value="${LVCOL[i]}" aria-label="${esc(tr(k))}">
        <button type="button" class="ghost bfbPinPick bfbLvBtn${lampOn[i] ? " on" : ""}" data-testlv="${i + 1}" title="${esc(tr("bfb_lampTest"))}">${esc(tr(k))}</button>
        <button type="button" class="ghost bfbPinPick" data-assign="${i}" title="${esc(tr("bfb_lampPin"))}">${P[i] ? "pin " + P[i] : esc(tr("bfb_none"))}</button>
      </div>`).join("")
      + (assignLamp != null ? `<span class="note">${esc(tr("bfb_assignHint", { lamp: tr(PIN_KEYS[assignLamp]) }))}</span>
        <button type="button" class="ghost bfbPinPick" data-none="1">${esc(tr("bfb_none"))}</button>` : "");
    bindLampTests();
    for (const b of host.querySelectorAll("[data-assign]")) b.onclick = () => { assignLamp = assignLamp === +b.dataset.assign ? null : +b.dataset.assign; renderPins(); };
    const none = host.querySelector("[data-none]"); if (none) none.onclick = () => setLampPin(assignLamp, 0);
    const B = st.boardPins, same = B && B.every((n, i) => n === P[i]);
    const used = [0, 1, 2].map((i) => P[i]).filter(Boolean), dup = used.find((n, i) => used.indexOf(n) !== i);
    $("bfbPinsNote").textContent = [dup ? tr("bfb_pinsClash", { pin: dup }) : "", !st.port ? "" : !st.v3 ? tr("bfb_oldSketch")
      : same || !(st.ver >= 5) ? "" : tr("bfb_pinsDiff", { pins: (B || []).slice(0, 3).map((n) => n || "–").join(", ") })].filter(Boolean).join(" ");
    paintColors(); renderAnPick();
    $("bfbFlash").parentElement.classList.toggle("hidden", !!st.port && st.ver >= 8);   // one button, only while the board is behind the bundled firmware (v8)
    renderPinTest();
  }
  $("bfbDevDone").onclick = () => $("bfbDevDlg").close();
  /* Keep what is already on the board: ask it for its pins ("?" -> "PINS a,b,c,...")
   * and take them as the lamps' pins, instead of updating the firmware. */
  let importPins = false;
  $("bfbPinsImport").onclick = () => {
    if (!st.port) { $("bfbFlashNote").textContent = tr("bfb_flashConnect"); return; }
    importPins = true; writeLine("?");
    setTimeout(() => { if (importPins) { importPins = false; $("bfbFlashNote").textContent = tr("bfb_pinsNoReply"); } }, 1500);
  };
  /* Sketch editor: the .ino in a window, editable, kept in this browser.
   * The browser cannot compile for the Arduino, so it is downloaded and
   * uploaded with the Arduino IDE; the bundled .hex goes on with Update board firmware. */
  const SK_KEY = "bioscout.bfb.sketch.v1";
  const withPins = (txt) => txt.replace(/const byte DEF\[5\] = \{[^}]*\};/, `const byte DEF[5] = {${(cfg.pins || [13, 12, 11, 8, 7]).join(", ")}};`);
  async function defaultSketch() {
    const r = await fetch(new URL("../assets/arduino/biofeedback_lamp/biofeedback_lamp.ino", import.meta.url), { cache: "no-cache" }); return r.ok ? r.text() : "";
  }
  $("bfbSketchEdit").onclick = async () => {
    let txt = null; try { txt = localStorage.getItem(SK_KEY); } catch { /* private */ }
    $("bfbSketchTxt").value = txt || withPins(await defaultSketch());
    $("bfbSketchDlg").showModal();
  };
  $("bfbSketchTxt").oninput = () => { try { localStorage.setItem(SK_KEY, $("bfbSketchTxt").value); } catch { /* full */ } };
  $("bfbSketchPins").onclick = () => { $("bfbSketchTxt").value = withPins($("bfbSketchTxt").value); $("bfbSketchTxt").oninput(); };
  $("bfbSketchReset").onclick = async () => { $("bfbSketchTxt").value = withPins(await defaultSketch()); try { localStorage.removeItem(SK_KEY); } catch { /* private */ } };
  $("bfbSketchCopy").onclick = () => navigator.clipboard && navigator.clipboard.writeText($("bfbSketchTxt").value);
  $("bfbSketchDl").onclick = () => {
    const url = URL.createObjectURL(new Blob([$("bfbSketchTxt").value], { type: "text/plain" })), a = document.createElement("a");
    a.href = url; a.download = "biofeedback_lamp.ino"; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 3000);
  };
  $("bfbSketchClose").onclick = () => $("bfbSketchDlg").close();
  if (hasSerial) {
    navigator.serial.addEventListener("disconnect", (e) => {
      if (e.target === st.port) { closePort(); st.port = null; status("bfb_portLost", null, true); renderConn(); }
      listPorts();
    });
    navigator.serial.addEventListener("connect", listPorts);
  }

  /* ---------- camera + pose ---------- */
  /* Source: the camera, or a shared screen / window / tab (getDisplayMedia)
   * -- a YouTube video or a Zoom call. On a screen, "Select area" drags a
   * rectangle around the person; only that crop goes to the model, which
   * both speeds it up and stops it locking on to someone else on screen. */
  const isScreen = () => cfg.src === "screen";
  /* A loaded video file as the source (demos): it plays on a loop in the same <video> the camera
   * uses, and a stand-in for the stream keeps every `st.stream` check working unchanged. */
  const isFile = () => cfg.src === "file";
  async function startCam() {
    if (st.stream) return true;
    try {
      if (isFile()) {
        if (!st.fileUrl) return false;
        const v = $("bfbVideo"); v.srcObject = null; v.loop = true; v.muted = true; v.playsInline = true; v.src = st.fileUrl; await v.play();
        st.stream = { file: true, getTracks: () => [], getVideoTracks: () => [] };
        $("bfbStage").classList.add("noMirror");
        st.crop = null; st.picking = false; renderSrc();
        return true;
      }
      st.stream = isScreen()
        ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: false })
        : await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: cfg.facing || "user" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      const v = $("bfbVideo"); v.srcObject = st.stream; await v.play();
      // Sharing stopped from the browser's own bar: stop here too.
      st.stream.getVideoTracks()[0].addEventListener("ended", () => { stopCam(); $("bfbCamBtn").textContent = camLabel(); });
      v.loop = false;
      // Mirror only the selfie camera (it is what people expect); a screen or
      // the back camera is shown as it is.
      $("bfbStage").classList.toggle("noMirror", isScreen() || cfg.facing === "environment");
      st.crop = null; st.picking = false; renderSrc();
      return true;
    } catch (e) { $("bfbCamNote").textContent = tr("bfb_camFail", { err: e.message }); return false; }
  }
  const isPhone = () => cfg.src === "phone";
  const camLabel = () => (isPhone() ? tr(st.motionStop ? "bfb_motStop" : "bfb_motStart")
    : isFile() ? tr(st.stream ? "bfb_fileStop" : "bfb_fileStart")
    : tr(st.stream ? (isScreen() ? "bfb_scrStop" : "bfb_camStop") : (isScreen() ? "bfb_scrStart" : "bfb_camStart")));
  /* Phone motion (running): no camera, the accelerometer drives the value,
   * bars, plot and lamps 10 times a second. */
  const stepDet = makeStepDetector();
  async function startPhone() {
    stepDet.reset(); ema = NaN; Object.assign(vert, { t: 0, vz: 0, dz: 0, air: 0, lastAir: 0 }); Object.assign(jd, { air: 0, vals: [], land: null });
    accBuf.length = 0; stepTs.length = 0;
    try {
      st.motionStop = await startMotion((t, a, xyz) => {
        vertPush(t, a); jumpPush(t, a); if (Array.isArray(xyz)) orientPush(xyz);
        if (rec.t0 == null) rec.t0 = t;
        if (rec.acc.length < 400000) rec.acc.push({ t: (t - rec.t0) / 1000, x: xyz && xyz[0], y: xyz && xyz[1], z: xyz && xyz[2], a, sag: PH_LIVE.sag * 180 / Math.PI, fr: PH_LIVE.fr * 180 / Math.PI });
        const sp = stepDet.push(t, a); if (sp) {
          rec.steps.push({ t: (sp.t - rec.t0) / 1000, n: rec.steps.length + 1, impact_g: sp.peak, step_ms: rec.steps.length ? (sp.t - rec.t0) - rec.steps[rec.steps.length - 1].t * 1000 : NaN }); stepTs.push(sp.t); if (stepTs.length > 20) stepTs.shift(); }
        const [x, y, z] = Array.isArray(xyz) ? xyz : [NaN, NaN, NaN];   // an older cached phonemotion.js passes no axes
        accBuf.push({ t, a, x, y, z, sag: PH_LIVE.sag * 180 / Math.PI, fr: PH_LIVE.fr * 180 / Math.PI }); while (accBuf.length && t - accBuf[0].t > 6000) accBuf.shift();
      });
    }
    catch (e) { st.motionStop = null; $("bfbCamNote").textContent = tr("bfb_motFail", { err: e.message }); renderSrc(); return; }
    // the user may have switched to the camera while the sensor was starting (≈1 s): stop again
    if (!isPhone()) { stopPhone(); renderSrc(); return; }
    $("bfbCamNote").textContent = tr("bfb_motHint");
    clearInterval(st.phT); st.phT = setInterval(phoneTick, 100); renderSrc();
    const loop = () => { if (!st.motionStop) return; drawMotion(performance.now()); drawAcc(performance.now()); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  /* Phone view: no video. The stage shows a runner/walker animated from the
   * detected steps (phase between steps, bounce at impact) — an estimate of
   * the motion, not a measurement of joint angles — and the plot below shows
   * the raw accelerometer axes and |a| with the detected steps marked. */
  const accBuf = [], stepTs = [];
  function fitCv(cv) {
    const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const c = cv.getContext("2d"); c.setTransform(d, 0, 0, d, 0, 0); return [c, r.width, r.height];
  }
  /* Vertical motion estimate for the figure: |a| − 1 g integrated twice with
   * leaky integrators (drift dies out in ~3 s), plus flight detection (|a| well
   * below 1 g = free fall). Only drives the drawing, never a metric. */
  const vert = { t: 0, vz: 0, dz: 0, air: 0, lastAir: 0 };
  /* Jumps from flight time (lab L03): in the air the phone reads ≈ 0 g. Take-off = |a|
   * drops below 0.5 g, landing = the impact above 1.5 g. A flight counts when it lasts
   * 0.2–1.0 s, its median |a| is < 0.45 g and a push-off > 1.3 g came just before. Height h = g·t²/8. */
  const jd = { air: 0, vals: [], land: null };
  function jumpPush(t, a) {
    // the landing impact peak: the highest |a| in the 300 ms after touch-down
    if (jd.land) { if (t - jd.land.t <= 300) { const j = jd.land.j; if (a > j.impact_g) { j.impact_g = j.row.impactG = a; renderJumps(); renderTables(); } } else jd.land = null; }
    if (!jd.air) { if (a < 0.5) Object.assign(jd, { air: t, vals: [a] }); return; }
    if (a <= 1.5) { jd.vals.push(a); if (t - jd.air > 1500) jd.air = 0; return; }
    const ft = (t - jd.air) / 1000, t0 = jd.air, v = jd.vals.slice().sort((x, y) => x - y), med = v[v.length >> 1]; jd.air = 0;
    // push-off = the highest |a| in the 600 ms before take-off; a real jump pushes > 1.3 g first,
    // the unweighting of a countermovement (standing → dip) does not
    let pk = -Infinity, pushT = t0; for (const s of accBuf) if (s.t >= t0 - 600 && s.t <= t0 && s.a > pk) { pk = s.a; pushT = s.t; }
    const push = Number.isFinite(pk) ? pk : NaN;
    if (ft < 0.2 || ft > 1.0 || med > 0.45 || !(push > 1.3)) return;
    const n = rec.jumps.length + 1, prev = rec.jumps[rec.jumps.length - 1];
    const j = { n, t_takeoff_s: rec.t0 != null ? (t0 - rec.t0) / 1000 : 0, type: prev ? prev.type : (cfg.move === "sj" ? "SJ" : cfg.move === "cmj" ? "CMJ" : ""), flight_s: ft, height_cm: (9.81 * ft * ft / 8) * 100, pushoff_g: push, impact_g: a, pushT };
    // also a trial in the Trials table next to the figure, like a camera-scored jump
    j.row = { t: j.t_takeoff_s + ft, ev: true, jumpHeight: j.height_cm, flightTime: ft * 1000, pushG: push, impactG: a, hit: cfg.metric === "jumpHeight" ? meets(j.height_cm) : null, lv: 0 };
    rec.jumps.push(j); jumpRowTo(j); jd.land = { t, j };
    renderJumps(); renderTables();
  }
  const jumpMove = (j) => (j.type === "SJ" ? "sj" : j.type === "CMJ" ? "cmj" : MOVES[cfg.move] && /^(sj|cmj)$/.test(cfg.move) ? cfg.move : "cmj");
  function jumpRowOut(j) {
    for (const [mv, rows] of Object.entries(rec.rows)) { const i = rows.indexOf(j.row); if (i >= 0) { rows.splice(i, 1); if (!rows.length) delete rec.rows[mv]; } }
  }
  function jumpRowTo(j) {
    jumpRowOut(j); const mv = jumpMove(j), rows = (rec.rows[mv] ||= []);
    let k = rows.findIndex((r) => r.t > j.row.t); if (k < 0) k = rows.length; rows.splice(k, 0, j.row);
  }
  const JTYPES = ["", "SJ", "CMJ", "DJ", "other"];
  function renderJumps() {
    const host = $("bfbJumps"); if (!host) return;
    const J = rec.jumps;
    if (!J.length) { host.innerHTML = `<p class="note">${esc(tr("bfb_jmpNone"))}</p>`; return; }
    const ms = (v) => { const n = v.length, m = v.reduce((a, b) => a + b, 0) / n, s = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)) : NaN; return { n, m, s }; };
    const f = (x, d) => (Number.isFinite(x) ? x.toFixed(d) : "–");
    const groups = [...new Set(J.map((j) => j.type))].map((ty) => [ty, J.filter((j) => j.type === ty)]);
    if (groups.length > 1) groups.push(["*", J]);
    host.innerHTML = `<table class="bfbJmpTbl"><thead><tr><th>#</th><th>${esc(tr("bfb_jmpType"))}</th><th>${esc(tr("bfb_jmpFlight"))}</th><th>${esc(tr("bfb_jmpHeight"))}</th><th>${esc(tr("bfb_jmpPush"))} (g)</th><th>${esc(tr("bfb_jmpImpact"))} (g)</th><th></th></tr></thead><tbody>${
      J.map((j, i) => `<tr><td>${j.n}</td><td><select data-jtype="${i}">${JTYPES.map((ty) => `<option value="${ty}"${ty === j.type ? " selected" : ""}>${ty || "–"}</option>`).join("")}</select></td><td>${f(j.flight_s, 3)}</td><td><b>${f(j.height_cm, 1)}</b></td><td>${f(j.pushoff_g, 2)}</td><td>${f(j.impact_g, 2)}</td><td><button type="button" class="ghost" data-jdel="${i}" aria-label="remove">×</button></td></tr>`).join("")}</tbody>
      <tfoot>${groups.map(([ty, g]) => { const a = ms(g.map((j) => j.flight_s)), b = ms(g.map((j) => j.height_cm));
        const c = ms(g.map((j) => j.pushoff_g).filter(Number.isFinite)), d = ms(g.map((j) => j.impact_g));
        return `<tr><td colspan="2">${esc(tr("bfb_jmpMean"))} ${ty === "*" ? esc(tr("bfb_jmpAll")) : esc(ty || "–")} (n=${a.n})</td><td>${f(a.m, 3)} ± ${f(a.s, 3)}</td><td><b>${f(b.m, 1)}</b> ± ${f(b.s, 1)}</td><td>${f(c.m, 2)} ± ${f(c.s, 2)}</td><td>${f(d.m, 2)} ± ${f(d.s, 2)}</td><td></td></tr>`; }).join("")}</tfoot></table>
      <p class="note">${esc(tr("bfb_jmpNote"))}</p>`;
  }
  function vertPush(t, a) {
    const dt = vert.t ? Math.min(0.05, (t - vert.t) / 1000) : 0; vert.t = t;
    const av = (a - 1) * 9.81; vert.vz = vert.vz * 0.99 + av * dt; vert.dz = vert.dz * 0.99 + vert.vz * dt;
    if (a < 0.35) { if (!vert.air) vert.air = t; } else if (vert.air) { vert.lastAir = t; vert.air = 0; }
  }
  /* Segment orientation from gravity. The phone's acceleration low-passed
   * (~1.5 Hz) is mostly gravity, so its direction gives the segment's tilt.
   * Calibration per placement: g0 = neutral (standing still), then a
   * forward movement of the segment gives the medio-lateral axis
   * ml = g0 × g1. Sagittal angle = rotation of gravity about ml (forward +),
   * frontal angle = rotation about the antero-posterior axis ap = ml × g0.
   * Without the forward step only the total tilt from neutral is known. */
  const gLp = [NaN, NaN, NaN];
  const v3 = { dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
               norm: (a) => { const n = Math.hypot(...a) || 1; return a.map((x) => x / n); } };
  const sAng = (u, w, ax) => {           // signed angle u -> w about axis ax, both projected onto the plane normal to ax
    const pu = v3.norm(u.map((x, i) => x - v3.dot(u, ax) * ax[i])), pw = v3.norm(w.map((x, i) => x - v3.dot(w, ax) * ax[i]));
    return Math.atan2(v3.dot(ax, v3.cross(pu, pw)), v3.dot(pu, pw));
  };
  const calOf = () => ((cfg.phCal || {})[cfg.phonePos || "pelvis"]) || null;
  function orientPush(xyz) {
    if (!xyz.every(Number.isFinite)) return;
    for (let i = 0; i < 3; i++) gLp[i] = Number.isFinite(gLp[i]) ? gLp[i] + 0.08 * (xyz[i] - gLp[i]) : xyz[i];
    const g = v3.norm(gLp), cal = calOf();
    if (!cal || !cal.g0) { PH_LIVE.sag = PH_LIVE.fr = NaN; return; }
    if (cal.ml) { const ap = v3.norm(v3.cross(cal.ml, cal.g0)); PH_LIVE.sag = sAng(cal.g0, g, cal.ml); PH_LIVE.fr = sAng(cal.g0, g, ap); }
    else { PH_LIVE.sag = Math.acos(Math.max(-1, Math.min(1, v3.dot(cal.g0, g)))); PH_LIVE.fr = NaN; }
  }
  function calStep(which) {
    const n = $("bfbPhCalNote");
    if (!st.motionStop || !gLp.every(Number.isFinite)) { n.textContent = tr("bfb_phCalStart"); return; }
    const g = v3.norm(gLp), pos = cfg.phonePos || "pelvis"; cfg.phCal = cfg.phCal || {};
    if (which === 0) { cfg.phCal[pos] = { g0: g }; n.textContent = tr("bfb_phCal0ok"); }
    else {
      const cal = cfg.phCal[pos]; if (!cal || !cal.g0) { n.textContent = tr("bfb_phCalNeed0"); return; }
      const ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(cal.g0, g))));
      if (ang < 0.17) { n.textContent = tr("bfb_phCalSmall"); return; }
      cal.ml = v3.norm(v3.cross(cal.g0, g)); n.textContent = tr("bfb_phCal1ok", { a: Math.round(ang * 180 / Math.PI) });
    }
    save(); renderCal();
  }
  function renderCal() {
    const cal = calOf();
    $("bfbPhCalSt").textContent = tr(cal && cal.ml ? "bfb_phCalFull" : cal && cal.g0 ? "bfb_phCalHalf" : "bfb_phCalNone");
  }
  const POSES = { run: "gait", walk: "gait", squat: "squat", stand: "stand", slsquat: "slsquat", lunge: "lunge", deadlift: "hinge", hinge: "hinge", snatch: "hinge", clean: "hinge",
                  cmj: "jump", sj: "jump", shot: "jump", heelraise: "raise" };
  function drawMotion(ts) {
    const [c, W, H] = fitCv($("bfbMotCv"));
    c.fillStyle = "#0d1117"; c.fillRect(0, 0, W, H);
    const n = stepTs.length, last = n ? stepTs[n - 1] : NaN, mode = POSES[cfg.move] || "stand";
    const T = Number.isFinite(PH_LIVE.stepTime) ? PH_LIVE.stepTime : 600;
    const moving = mode === "gait" && n && ts - last < 2000, cad = PH_LIVE.cadence, run = cfg.move === "run" || (cfg.move !== "walk" && Number.isFinite(cad) && cad > 140);
    const s = H / 5.2, gx = W * 0.42, ground = H * 0.88, pxm = s / 0.45;      // segment ≈ 0.45 m
    const seg = (a, len, ang) => [a[0] + len * Math.sin(ang), a[1] + len * Math.cos(ang)];
    // pose: per leg thigh angle (from vertical, + forward) and knee flexion; trunk lean; arms; lift (airborne, px)
    let L = { th: 0, kn: 0.05 }, R = { th: 0, kn: 0.05 }, lean = 0.05, armL = 0.1, armR = -0.1, elb = 0.3, lift = 0, label = "bfb_motIdle", toe = 0;
    const depth = Math.max(0, Math.min(1, -vert.dz / 0.35));                  // 0 standing .. 1 deep
    if (mode === "gait") {
      const ph = moving ? (((n % 2) + Math.min(1.2, (ts - last) / T)) / 2) % 1 : 0, w = 2 * Math.PI * ph, amp = moving ? (run ? 1 : 0.6) : 0;
      const legA = (p) => ({ th: amp * 0.55 * Math.sin(w + p), kn: amp * (run ? 1.1 : 0.6) * Math.max(0, Math.sin(w + p + 1.2)) + 0.08 });
      L = legA(0); R = legA(Math.PI); armL = -amp * 0.5 * Math.sin(w + Math.PI); armR = -amp * 0.5 * Math.sin(w); elb = run ? 1.4 : 0.4;
      lean = run ? 0.18 : 0.06; lift = moving ? (run ? 0.12 : 0.05) * s * Math.abs(Math.sin(w)) : 0;
      label = moving ? (run ? "bfb_motRun" : "bfb_motWalk") : "bfb_motIdle";
    } else if (mode === "squat" || mode === "slsquat" || mode === "lunge") {
      const q = depth * 1.25;
      L = { th: q, kn: 1.7 * q + 0.05 }; R = { ...L }; lean = 0.15 + 0.55 * q; armL = armR = 0.2 + 1.2 * depth; elb = 0.1;
      if (mode === "slsquat") R = { th: 0.9, kn: 1.4 };                       // free leg held forward
      if (mode === "lunge") { L = { th: 0.5 + 0.6 * depth, kn: 0.1 + 1.4 * depth }; R = { th: -0.45, kn: 0.2 + 1.3 * depth }; lean = 0.05; armL = armR = 0.1; }
      label = depth > 0.15 ? "bfb_motDown" : "bfb_motUp";
    } else if (mode === "hinge") {
      L = { th: 0.15 * depth, kn: 0.35 * depth + 0.05 }; R = { ...L }; lean = 0.1 + 1.2 * depth; armL = armR = -lean + 0.05; elb = 0;
      label = depth > 0.15 ? "bfb_motDown" : "bfb_motUp";
    } else if (mode === "jump") {
      const inAir = vert.air && ts - vert.air < 1500;
      if (inAir) {
        const te = (ts - vert.air) / 1000, v0 = 2.6; lift = Math.max(0, v0 * te - 4.905 * te * te) * pxm;
        L = R = { th: 0.1, kn: 0.15 }; armL = armR = 2.6; elb = 0.1; lean = 0.02; toe = 0.5; label = "bfb_motAir";
      } else {
        const q = depth * 1.1; L = { th: q, kn: 1.7 * q + 0.05 }; R = { ...L }; lean = 0.15 + 0.5 * q; armL = armR = -0.6 * depth; elb = 0.1;
        label = ts - vert.lastAir < 600 ? "bfb_motLand" : depth > 0.15 ? "bfb_motDown" : "bfb_motIdle";
      }
    } else if (mode === "raise") {
      lift = Math.max(0, Math.min(1, vert.dz / 0.08)) * 0.08 * pxm; toe = lift / (0.1 * pxm); label = "bfb_motUp";
    } else {
      lift = Math.max(-0.1, Math.min(0.1, vert.dz)) * pxm; label = "bfb_motFree";
    }
    // the segment wearing the phone follows its measured angle (calibrated); the rest is the task template
    const A = PH_LIVE.sag, pos = cfg.phonePos || "pelvis", meas = Number.isFinite(A);
    if (meas) {
      if (pos === "pelvis" || pos === "trunk") lean = A;
      else if (pos === "thigh") R = { th: A, kn: Math.max(0, R.kn + A - R.th) };
      else if (pos === "shank") R = { th: R.th, kn: R.th - A };
      else if (pos === "upperArm") armR = A;
      else if (pos === "wrist") { armR = A; elb = 0.1; }
    }
    if (cfg.phView === "front") { drawFront(c, W, H, { L, R, lift, ground, s, gx: W * 0.42, label, n }); return; }
    // hip height so that the stance foot stays on the ground
    const legH = (g) => s * (Math.cos(g.th) + Math.cos(g.th - g.kn));
    const hip = [gx, ground - Math.max(legH(L), legH(R)) - lift];
    c.strokeStyle = "#3a4250"; c.lineWidth = 2; c.beginPath(); c.moveTo(0, ground); c.lineTo(W, ground); c.stroke();
    const off = moving ? ((ts / (run ? 4 : 9)) % 40) : 0;
    for (let x = -off; x < W; x += 40) { c.beginPath(); c.moveTo(x, ground); c.lineTo(x - 10, ground + 8); c.stroke(); }
    const sh = seg(hip, -1.5 * s, -lean), head = seg(sh, -0.35 * s, -lean), pts = { pelvis: hip, trunk: seg(hip, -0.75 * s, -lean) };
    const leg = (g, col, side) => {
      const k = seg(hip, s, g.th), a = seg(k, s, g.th - g.kn), t = seg(a, 0.28 * s, g.th - g.kn + 1.6 - toe);
      c.strokeStyle = col; c.lineWidth = 6; c.lineCap = "round"; c.beginPath(); c.moveTo(...hip); c.lineTo(...k); c.lineTo(...a); c.lineTo(...t); c.stroke();
      if (side === "R") { pts.thigh = seg(hip, 0.5 * s, g.th); pts.shank = seg(k, 0.5 * s, g.th - g.kn); }
    };
    const arm = (ang, col, side) => {
      const e = seg(sh, 0.75 * s, ang), h = seg(e, 0.65 * s, ang + elb);
      c.strokeStyle = col; c.lineWidth = 5; c.beginPath(); c.moveTo(...sh); c.lineTo(...e); c.lineTo(...h); c.stroke();
      if (side === "R") { pts.upperArm = seg(sh, 0.4 * s, ang); pts.wrist = h; }
    };
    leg(L, "#5b6b85", "L"); arm(armL, "#5b6b85", "L");
    c.strokeStyle = "#e6edf3"; c.lineWidth = 7; c.beginPath(); c.moveTo(...hip); c.lineTo(...sh); c.stroke();
    c.fillStyle = "#e6edf3"; c.beginPath(); c.arc(head[0], head[1], 0.24 * s, 0, 7); c.fill();
    leg(R, "#58a6ff", "R"); arm(armR, "#58a6ff", "R");
    // where the phone is worn
    const pp = pts[cfg.phonePos || "pelvis"];
    if (pp) { c.fillStyle = "#ffd54a"; c.strokeStyle = "#0d1117"; c.lineWidth = 2; c.beginPath(); c.roundRect(pp[0] - 6, pp[1] - 9, 12, 18, 3); c.fill(); c.stroke(); }
    motText(c, W, H, label, n);
  }
  function motText(c, W, H, label, n) {
    c.fillStyle = "#8b949e"; c.font = "12px system-ui"; c.textAlign = "left";
    c.fillText(tr(label), 10, H - 52);   // bottom left: the value HUD is top left
    c.fillText(tr(Number.isFinite(PH_LIVE.sag) ? "bfb_motEstSeg" : "bfb_motEst"), 10, H - 36);
    // live readout, always shown whatever metric drives the lamps
    const f = (v, d, u) => (Number.isFinite(v) ? v.toFixed(d) + " " + u : "–"), dg = (r) => (Number.isFinite(r) ? Math.round(r * 180 / Math.PI) + "°" : "–");
    // only the accelerations: live |a| and the peaks found (last jump's push-off / landing, last step's impact)
    const lj = rec.jumps[rec.jumps.length - 1], ls = rec.steps[rec.steps.length - 1];
    const rows = [[tr("bfb_jmpPush"), f(lj && lj.pushoff_g, 2, "g")], [tr("bfb_jmpImpact"), f(lj && lj.impact_g, 2, "g")]];
    void ls;
    void dg;
    c.font = "13px system-ui"; c.textAlign = "right";
    rows.forEach(([k, v], i) => { c.fillStyle = "#8b949e"; c.fillText(k.replace(/\s*\(.*\)/, ""), W - 70, 56 + i * 19); c.fillStyle = "#e6edf3"; c.fillText(v, W - 10, 56 + i * 19); });
    c.textAlign = "left";
  }
  /* Front view: legs side by side (their visible length shortens with knee
   * bend), the phone segment tilted by its measured frontal angle. */
  function drawFront(c, W, H, o) {
    const { L, R, lift, ground, s, gx, label, n } = o, F = Number.isFinite(PH_LIVE.fr) ? PH_LIVE.fr : 0, pos = cfg.phonePos || "pelvis";
    const legH = (g) => s * (Math.cos(g.th) + Math.cos(g.th - g.kn)), hipY = ground - Math.max(legH(L), legH(R)) - lift, hw = 0.32 * s;
    c.strokeStyle = "#3a4250"; c.lineWidth = 2; c.beginPath(); c.moveTo(0, ground); c.lineTo(W, ground); c.stroke();
    const rot = (o2, len, ang) => [o2[0] + len * Math.sin(ang), o2[1] - len * Math.cos(ang)];   // ang from vertical up, + = to viewer's right
    const tilt = pos === "pelvis" || pos === "trunk" ? F : 0, hipC = [gx, hipY], sh = rot(hipC, 1.5 * s, tilt), head = rot(sh, 0.35 * s, tilt);
    const hipL = [gx - hw, hipY], hipR = [gx + hw, hipY], pts = { pelvis: hipC, trunk: rot(hipC, 0.75 * s, tilt) };
    const leg = (hp, g, col, ab, right) => {
      const th = Math.cos(g.th) * s, sk = Math.cos(g.th - g.kn) * s;
      const k = [hp[0] + th * Math.sin(ab), hp[1] + th * Math.cos(ab)], a = [k[0] + sk * Math.sin(right && pos === "shank" ? F : ab), k[1] + sk * Math.cos(right && pos === "shank" ? F : ab)];
      c.strokeStyle = col; c.lineWidth = 6; c.lineCap = "round"; c.beginPath(); c.moveTo(...hp); c.lineTo(...k); c.lineTo(...a); c.lineTo(a[0] + (right ? 10 : -10), a[1]); c.stroke();
      if (right) { pts.thigh = [(hp[0] + k[0]) / 2, (hp[1] + k[1]) / 2]; pts.shank = [(k[0] + a[0]) / 2, (k[1] + a[1]) / 2]; }
    };
    leg(hipL, L, "#5b6b85", 0, false); leg(hipR, R, "#58a6ff", pos === "thigh" ? F : 0, true);
    c.strokeStyle = "#e6edf3"; c.lineWidth = 7; c.beginPath(); c.moveTo(...hipL); c.lineTo(...hipR); c.moveTo(...hipC); c.lineTo(...sh); c.stroke();
    c.fillStyle = "#e6edf3"; c.beginPath(); c.arc(head[0], head[1], 0.24 * s, 0, 7); c.fill();
    const shL = [sh[0] - 0.4 * s, sh[1]], shR = [sh[0] + 0.4 * s, sh[1]];
    c.beginPath(); c.moveTo(...shL); c.lineTo(...shR); c.stroke();
    const armAb = pos === "upperArm" || pos === "wrist" ? Math.abs(F) : 0.12;
    const arm = (o2, ab, col, right) => {
      const e = [o2[0] + 0.75 * s * Math.sin(ab), o2[1] + 0.75 * s * Math.cos(ab)], h = [e[0] + 0.65 * s * Math.sin(ab), e[1] + 0.65 * s * Math.cos(ab)];
      c.strokeStyle = col; c.lineWidth = 5; c.beginPath(); c.moveTo(...o2); c.lineTo(...e); c.lineTo(...h); c.stroke();
      if (right) { pts.upperArm = [(o2[0] + e[0]) / 2, (o2[1] + e[1]) / 2]; pts.wrist = h; }
    };
    arm(shL, -0.12, "#5b6b85", false); arm(shR, armAb, "#58a6ff", true);
    const pp = pts[pos];
    if (pp) { c.fillStyle = "#ffd54a"; c.strokeStyle = "#0d1117"; c.lineWidth = 2; c.beginPath(); c.roundRect(pp[0] - 6, pp[1] - 9, 12, 18, 3); c.fill(); c.stroke(); }
    motText(c, W, H, label, n);
  }
  function drawAng(ts) {
    const cv = $("bfbAngCv"); if (!cv) return;
    const [c, W, H] = fitCv(cv); c.clearRect(0, 0, W, H);
    const span = 6000, X = (t) => 40 + (W - 48) * (1 - (ts - t) / span);
    let lo = -30, hi = 30; for (const p of accBuf) for (const v of [p.sag, p.fr]) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    lo = Math.floor(lo / 15) * 15; hi = Math.ceil(hi / 15) * 15;
    const Y = (v) => 8 + (H - 22) * (1 - (v - lo) / (hi - lo));
    c.strokeStyle = "rgba(127,127,127,.25)"; c.fillStyle = "#8b949e"; c.font = "10px system-ui"; c.lineWidth = 1;
    for (let v = lo; v <= hi; v += 15) { c.beginPath(); c.moveTo(40, Y(v)); c.lineTo(W - 8, Y(v)); c.stroke(); c.fillText(v + "°", 4, Y(v) + 3); }
    for (const [k, col] of [["sag", "#58a6ff"], ["fr", "#f4a261"]]) {
      c.strokeStyle = col; c.lineWidth = 2; c.beginPath(); let on = false;
      for (const p of accBuf) { if (!Number.isFinite(p[k])) { on = false; continue; } on ? c.lineTo(X(p.t), Y(p[k])) : c.moveTo(X(p.t), Y(p[k])); on = true; }
      c.stroke();
    }
    c.font = "11px system-ui"; c.fillStyle = "#58a6ff"; c.fillText(tr("bfb_m_phSag"), 44, H - 2); c.fillStyle = "#f4a261"; c.fillText(tr("bfb_m_phFront"), 170, H - 2);
    if (!accBuf.some((p) => Number.isFinite(p.sag))) { c.fillStyle = "#8b949e"; c.font = "12px system-ui"; c.fillText(tr("bfb_phCalNone"), 48, H / 2); }
  }
  function drawAcc(ts) {
    const [c, W, H] = fitCv($("bfbAccCv"));
    c.clearRect(0, 0, W, H);
    const span = 6000, X = (t) => 36 + (W - 44) * (1 - (ts - t) / span);
    let lo = -1.5, hi = 1.5;
    for (const p of accBuf) { for (const v of [p.x, p.y, p.z, p.a]) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
    lo = Math.floor(lo); hi = Math.ceil(hi);
    hi += 1;                                             // room for the peak labels
    const Y = (v) => 8 + (H - 36) * (1 - (v - lo) / (hi - lo)), yb = H - 28;
    c.strokeStyle = "rgba(127,127,127,.25)"; c.fillStyle = "#8b949e"; c.font = "10px system-ui"; c.lineWidth = 1;
    for (let v = lo; v <= hi - 1; v++) { c.beginPath(); c.moveTo(36, Y(v)); c.lineTo(W - 8, Y(v)); c.stroke(); c.fillText(v + " g", 4, Y(v) + 3); }
    // time axis: seconds before now
    c.textAlign = "center";
    for (let s = 0; s <= span / 1000; s++) { const x = X(ts - s * 1000); c.beginPath(); c.moveTo(x, yb); c.lineTo(x, yb + 4); c.stroke(); c.fillText(s ? `−${s} s` : tr("bfb_now"), Math.min(W - 16, x), yb + 14); }
    c.textAlign = "left";
    c.strokeStyle = "rgba(255,213,74,.6)";
    for (const t of stepTs) if (ts - t < span) { c.beginPath(); c.moveTo(X(t), 8); c.lineTo(X(t), yb); c.stroke(); }
    const ink = getComputedStyle(document.body).color || "#e6edf3";   // |a| in the text colour: visible in light and dark
    const lines = [["x", "#ff7b72"], ["y", "#3fb950"], ["z", "#79c0ff"], ["a", ink]];
    for (const [k, col] of lines) {
      c.strokeStyle = col; c.lineWidth = k === "a" ? 2 : 1.2; c.beginPath();
      accBuf.forEach((p, i) => (i ? c.lineTo(X(p.t), Y(p[k])) : c.moveTo(X(p.t), Y(p[k])))); c.stroke();
    }
    // the peaks found, labelled with their g: step impacts (yellow), jump push-off and landing (white)
    const abs = (sec) => rec.t0 + sec * 1000, lab = (t, v, col) => {
      if (!(ts - t < span) || !Number.isFinite(v)) return;
      c.fillStyle = col; c.beginPath(); c.arc(X(t), Y(v), 3, 0, 7); c.fill(); c.fillText(v.toFixed(1) + " g", X(t) - 12, Y(v) - 6);
    };
    if (rec.t0 != null) {
      c.font = "10px system-ui";
      const jt = [];
      for (const j of rec.jumps.slice(-4)) { const tl = abs(j.t_takeoff_s + j.flight_s); jt.push(j.pushT, tl); lab(j.pushT, j.pushoff_g, "#58a6ff"); lab(tl, j.impact_g, "#58a6ff"); }
      for (const s of rec.steps.slice(-12)) { const t = abs(s.t); if (!jt.some((u) => Math.abs(u - t) < 250)) lab(t, s.impact_g, "#d29922"); }
    }
    let lx = 40; c.font = "11px system-ui";
    for (const [k, col] of lines) { c.fillStyle = col; const t = k === "a" ? "|a|" : k; c.fillText(t, lx, H - 2); lx += 30; }
    c.fillStyle = "#ffd54a"; c.fillText(tr("bfb_motSteps"), lx, H - 2);
  }
  function stopPhone() {
    if (st.motionStop) st.motionStop(); st.motionStop = null;
    clearInterval(st.phT); st.phT = 0; Object.assign(PH_LIVE, { cadence: NaN, impact: NaN, stepTime: NaN, acc: NaN });
  }
  function phoneTick() {
    if (!isPhone() || !METRICS[cfg.metric] || typeof METRICS[cfg.metric].f !== "function") { if (!isPhone()) stopPhone(); return; }
    const ts = performance.now(), v = stepDet.values(ts);
    Object.assign(PH_LIVE, { cadence: v.cadence, impact: v.impact, stepTime: v.stepTime, acc: stepDet.level() });
    if (rec.t0 != null && rec.samples.length < 200000)
      rec.samples.push({ t: (ts - rec.t0) / 1000, move: cfg.move, source: "phone", phonePos: cfg.phonePos || "pelvis", cadence_spm: v.cadence, impact_g: v.impact, stepTime_ms: v.stepTime,
                         acc_g: PH_LIVE.acc, segSagittal_deg: PH_LIVE.sag * 180 / Math.PI, segFrontal_deg: PH_LIVE.fr * 180 / Math.PI });
    if (!(st.saveT > ts - 1000)) { st.saveT = ts; $("bfbSave").disabled = !rec.samples.length && !Object.keys(rec.rows).length; }
    const val = (k) => METRICS[k].f() - ((cfg.zero && cfg.zero[k]) || 0);
    const x = val(cfg.metric);
    ema = Number.isFinite(x) ? (Number.isFinite(ema) ? ema + 0.35 * (x - ema) : x) : NaN;
    if (!Number.isFinite(ema)) {      // the chosen metric needs steps: show the live acceleration meanwhile
      $("bfbValue").textContent = Number.isFinite(PH_LIVE.acc) ? `|a| ${PH_LIVE.acc.toFixed(2)} g` : tr("bfb_motWait", { n: v.steps });
      plot(ts); return;
    }
    showBar(ema); hist.push({ t: ts, a: ema, b: NaN, o: {} }); plot(ts);
    st.value = ema; $("bfbValue").textContent = fmt(ema);
    const sts = lampStates(ema, val), lv = sts.filter(Boolean).length, top = sts.lastIndexOf(true);
    if (top + 1 > (st.repTop || 0)) st.repTop = top + 1;   // highest lamp lit during the current rep (for the trials table colour)
    if (lv > lastLv && cfg.sound !== "off") tone([880, 1047, 1319][lv - 1], 140);
    lastLv = lv; on = lv > 0;
    $("bfbValue").classList.toggle("hit", on); $("bfbValue").style.color = on ? LVCOL[top] : "";
    showLamps(sts); if (st.active) sendLamps(sts);
  }
  /* Phones and tablets have no screen capture at all (no getDisplayMedia):
   * the Screen source is not offered there instead of failing on press. */
  if (!MOVES[cfg.move]) cfg.move = "squat";
  if (cfg.src === "file") cfg.src = "";                 // a file does not survive a reload: choose again
  const canScreen = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  if (!canScreen) {
    const o = $("bfbSrc").querySelector('option[value="screen"]'); if (o) o.remove();
    if (cfg.src === "screen") cfg.src = "camera";
  }
  $("bfbFlip").onclick = async () => {
    cfg.facing = cfg.facing === "environment" ? "user" : "environment"; save();
    if (st.stream && !isScreen()) { stopCam(); if (await startCam()) frame(); }
    renderSrc();
  };
  function renderSrc() {
    const none = !cfg.src;
    $("bfbLiveWrap").classList.toggle("hidden", none);
    $("bfbNoSrc").classList.toggle("hidden", !none);
    $("bfbStage").classList.toggle("phone", isPhone());
    $("bfbAccWrap").classList.toggle("hidden", !isPhone());
    // phone: the accelerometer graph already shows |a|; the lamp meter + 10 s plot would repeat it
    $("bfbPlot").classList.toggle("hidden", isPhone()); $("bfbBars").classList.toggle("hidden", isPhone());
    $("bfbFlip").classList.toggle("hidden", isScreen() || isPhone() || isFile());
    $("bfbUseCam").classList.toggle("on", !!cfg.src && !isPhone() && !isFile()); $("bfbUsePhone").classList.toggle("on", isPhone());
    $("bfbSeekRow").classList.toggle("hidden", !(isFile() && st.stream));
    $("bfbDemoEmpty").classList.toggle("hidden", isFile());
    $("bfbSrcRow").classList.toggle("hidden", none || isPhone() || isFile());
    $("bfbPhPosRow").classList.toggle("hidden", !isPhone()); $("bfbPhPos").value = cfg.phonePos || "pelvis"; $("bfbPhView").value = cfg.phView || "side"; renderCal();
    $("bfbSrc").value = cfg.src === "screen" ? "screen" : "camera";
    $("bfbArea").classList.toggle("hidden", !isScreen() || !st.stream);
    $("bfbAreaClear").classList.toggle("hidden", !isScreen() || !st.stream || !st.crop);
    $("bfbArea").textContent = tr(st.picking ? "bfb_areaDone" : "bfb_area");
    $("bfbCamBtn").textContent = camLabel();
    $("bfbSrcCv").classList.toggle("hidden", !(st.crop && !st.picking));
    $("bfbVideo").style.visibility = st.crop && !st.picking ? "hidden" : "";
  }
  /* Use camera / Use phone accelerometer: chosen before starting, for any task.
   * The phone gives its own metrics (cadence, impact, step time, acceleration). */
  function useSource(src) {
    if (st.stream) stopCam();
    stopPhone();
    cfg.src = src; save(); fillMetrics(); syncInputs(); renderSrc();
  }
  $("bfbUseCam").onclick = () => useSource(isScreen() ? "screen" : "camera");
  $("bfbUsePhone").onclick = () => { if (!isPhone()) cfg.metric = "accMag"; useSource("phone"); };   // phone: |a| (g) is the default metric
  /* Demo with a video: a pop-up takes the live block, a loaded video plays in it on a loop with the
   * tracking on, and the bar over the picture pauses it and moves back and forth. A paused frame is
   * still read every tick, so the value, lamps and plot follow wherever the bar is dragged. */
  const demoHome = document.createComment("bfbLiveWrap");
  const quickHome = document.createComment("bfbQuick");
  const openDemo = () => {
    const dlg = $("bfbDemoDlg"); if (dlg.open) return;
    const lw = $("bfbLiveWrap"); lw.before(demoHome); $("bfbDemoBody").appendChild(lw);
    /* Computer screen: the rep list (movement, column picker, reps) goes to the right-hand
     * column, under the reference light and above the plot. It goes back when the demo closes. */
    /* (Bas, 2026-12-06) The trial summary and the live-feedback block go to the right-hand column, as
     * in the page; they go back when the demo closes. */
    if (window.matchMedia("(min-width: 860px)").matches) {
      const ts = document.querySelector(".bfbTrialSec"), fs = document.querySelector(".bfbFeedSec");
      if (ts) { ts.before(quickHome); lw.querySelector(".bfbLive").after(ts); $("bfbQuick").classList.add("side");
        if (fs && !document.body.classList.contains("labMode")) ts.after(fs); }   // lab: Live Feedback stays under the picture; profile: one block, together
    }
    dlg.showModal();
    renderQuick();          // the box draws its own task and metric menus once it is inside the pop-up
  };
  $("bfbDemoLink").onclick = (e) => { e.preventDefault(); openDemo(); if (!st.fileUrl) { /* the demo clips are offered in the pop-up */ } else if (!st.stream) { useSource("file"); $("bfbCamBtn").click(); } };
  $("bfbDemoLoad").onclick = () => $("bfbFile").click();
  /* Demo clips shipped with the app (assets/demo): walking and deadlift are free Mixkit clips (Mixkit licence),
   * running and squat are Bas's own, the jump shot is 4:00-4:15 of a YouTube video (nXCol8YeqxQ, channel
   * LetsGoWarriors), credited with a link in the Demo pop-up. Picking one also picks its movement. */
  for (const b of document.querySelectorAll("#bfbDemoDlg [data-demo]")) b.onclick = async () => {
    const k = b.dataset.demo; b.disabled = true;
    try {
      const r = await fetch("assets/demo/" + k + ".mp4"); if (!r.ok) throw new Error(r.status);
      const f = new File([await r.blob()], k + ".mp4", { type: "video/mp4" });
      if (MOVES[k]) pickMove(k);
      loadDemoFile(f);
    } catch (err) { console.warn("demo clip", k, err); } finally { b.disabled = false; }
  };
  /* Jump shot from YouTube (Bas, 2026-12-06): the official YouTube player plays the clip on this page and
   * the tab is recorded (ytclip.js, the same as Record's "From URL"); nothing is downloaded or kept.
   * Set DEMO_SHOT_YT to the link to prefill it; empty, the URL box opens empty. */
  const DEMO_SHOT_YT = "";
  { const b = $("bfbDemoYt");
    if (b) b.onclick = () => openYouTubeClip({
      t: (k, v) => esc(tr(k, v)), url: DEMO_SHOT_YT, parent: $("bfbDemoDlg").open ? $("bfbDemoDlg") : null,
      onFile: () => $("bfbFile").click(),
      onClip: (file) => { pickMove("shot"); loadDemoFile(file); },
    }); }
  /* The jump-shot clip (assets/demo/shot.mp4) is offered only once it is in the repo. */
  { const b = document.querySelector('#bfbDemoDlg [data-demo="shot"]');
    if (b) fetch("assets/demo/shot.mp4", { method: "HEAD" }).then((r) => { if (r.ok) b.classList.remove("hidden"); }).catch(() => {}); }
  $("bfbDemoDlg").addEventListener("close", () => {
    if (st.hr && st.hr.on) hrDemo(false);          // the virtual heart-rate signal belongs to the demo
    if (quickHome.parentNode) { const ts = document.querySelector(".bfbTrialSec"), fs = document.querySelector(".bfbFeedSec"); quickHome.replaceWith(ts); $("bfbQuick").classList.remove("side");
      if (fs && ts.nextElementSibling !== fs) ts.after(fs); }
    renderQuick();          // back on the page: the menus return under Movement
    if (st.active) $("bfbActivate").click();
    stopCam(); demoHome.replaceWith($("bfbLiveWrap"));
    if (isFile()) { cfg.src = ""; save(); fillMetrics(); syncInputs(); }
    renderSrc();
  });
  const loadDemoFile = (f) => {
    if (!f) return;
    openDemo(); useSource("file");
    if (st.fileUrl) URL.revokeObjectURL(st.fileUrl);
    st.fileUrl = URL.createObjectURL(f);
    renderSrc();
    $("bfbCamBtn").click();
  };
  $("bfbFile").onchange = () => { const f = $("bfbFile").files[0]; $("bfbFile").value = ""; loadDemoFile(f); };
  /* A video can also be dropped on the pop-up: some embedded browsers (an editor's preview pane)
   * never open a file picker. */
  $("bfbDemoDlg").addEventListener("dragover", (e) => { e.preventDefault(); });
  $("bfbDemoDlg").addEventListener("drop", (e) => {
    e.preventDefault();
    const f = [...(e.dataTransfer ? e.dataTransfer.files : [])].find((x) => /^video\//.test(x.type) || /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(x.name));
    loadDemoFile(f);
  });
  const clock = (s) => (Number.isFinite(s) ? Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0") : "0:00");
  let seeking = false;
  const seekShow = () => {
    const v = $("bfbVideo"), d = v.duration;
    if (!seeking && d > 0) $("bfbSeek").value = Math.round((v.currentTime / d) * 1000);
    $("bfbSeekT").textContent = clock(v.currentTime) + " / " + clock(d);
    $("bfbPlayPause").textContent = v.paused ? "\u25B6" : "\u275A\u275A";
  };
  for (const ev of ["timeupdate", "play", "pause", "loadedmetadata", "seeked"]) $("bfbVideo").addEventListener(ev, seekShow);
  $("bfbPlayPause").onclick = () => { const v = $("bfbVideo"); if (v.paused) v.play().catch(() => {}); else v.pause(); };
  $("bfbSeek").addEventListener("pointerdown", () => { seeking = true; });
  $("bfbSeek").addEventListener("input", () => { const v = $("bfbVideo"); if (v.duration > 0) v.currentTime = ($("bfbSeek").value / 1000) * v.duration; });
  $("bfbSeek").addEventListener("change", () => { seeking = false; });
  $("bfbPhPos").onchange = () => { cfg.phonePos = $("bfbPhPos").value; save(); renderCal(); };
  $("bfbPhView").onchange = () => { cfg.phView = $("bfbPhView").value; save(); };
  $("bfbPhCal0").onclick = () => calStep(0);
  $("bfbPhCal1").onclick = () => calStep(1);
  $("bfbSrc").onchange = () => {
    if (st.stream) stopCam();
    stopPhone();
    cfg.src = $("bfbSrc").value; save(); renderSrc();
  };
  /* Area picking: drag on the stage; coordinates mapped from the element to
   * video pixels through object-fit: contain (screen is never mirrored). */
  function stagePt(e) {
    const v = $("bfbVideo"), r = $("bfbStage").getBoundingClientRect();
    const k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
    const ox = (r.width - v.videoWidth * k) / 2, oy = (r.height - v.videoHeight * k) / 2;
    return [Math.max(0, Math.min(v.videoWidth, (e.clientX - r.left - ox) / k)),
            Math.max(0, Math.min(v.videoHeight, (e.clientY - r.top - oy) / k))];
  }
  let drag = null;
  $("bfbStage").addEventListener("pointerdown", (e) => {
    if (!st.picking) return; e.preventDefault();
    drag = { a: stagePt(e), b: stagePt(e) }; $("bfbStage").setPointerCapture(e.pointerId);
  });
  $("bfbStage").addEventListener("pointermove", (e) => { if (drag) drag.b = stagePt(e); });
  $("bfbStage").addEventListener("pointerup", () => {
    if (!drag) return;
    const [x0, y0] = drag.a, [x1, y1] = drag.b; drag = null;
    if (Math.abs(x1 - x0) > 40 && Math.abs(y1 - y0) > 40) {
      st.crop = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      st.picking = false; ema = emaL = emaR = NaN; renderSrc();
    }
  });
  $("bfbArea").onclick = () => { st.picking = !st.picking; renderSrc(); };
  $("bfbAreaClear").onclick = () => { st.crop = null; st.picking = false; ema = emaL = emaR = NaN; renderSrc(); };
  /** What the model looks at this frame: the crop (drawn, and shown) or the video. */
  function source(v) {
    if (!st.crop || st.picking) return { el: v, w: v.videoWidth, h: v.videoHeight };
    const c = st.crop, cv = $("bfbSrcCv");
    if (cv.width !== Math.round(c.w) || cv.height !== Math.round(c.h)) { cv.width = Math.round(c.w); cv.height = Math.round(c.h); }
    cv.getContext("2d").drawImage(v, c.x, c.y, c.w, c.h, 0, 0, cv.width, cv.height);
    return { el: cv, w: cv.width, h: cv.height };
  }
  function stopCam() {
    window.cancelAnimationFrame(st.raf); st.raf = 0; clearTimeout(st.bgT); keepAlive(false);
    if (st.stream) st.stream.getTracks().forEach((t) => t.stop());
    if (st.stream && st.stream.file) { const v = $("bfbVideo"); v.pause(); v.loop = false; v.removeAttribute("src"); v.load(); }
    st.stream = null;
  }
  let ema = NaN, emaL = NaN, emaR = NaN, on = false, pulseTo = 0, lastLv = 0;
  const loadEst = makeLoadEstimator();
  const barT = makeBarTracker(), barTrail = [];
  /* Bar path card (squat, deadlift): the bar in the sagittal plane, x = ahead of mid-foot, y = height,
   * both in cm on one scale so the shape is true. Every finished rep stays as a dotted line, the
   * newest brightest; the rep in progress is the thick line. bp.cur holds the last 8 s of the bar;
   * when a rep is counted, its part of bp.cur (from the rep's start) becomes a finished rep. */
  const bp = { move: null, reps: [], cur: [] };
  const bpReset = () => { bp.reps = []; bp.cur = []; };
  function bpPush(ts, bb) {
    if (bp.move !== cfg.move) { bp.move = cfg.move; bpReset(); }
    if (!bb || !Number.isFinite(bb.x) || !Number.isFinite(bb.y)) return;
    if (bp.cur.length && ts < bp.cur[bp.cur.length - 1][0]) bp.cur = [];   // video looped or dragged back
    bp.cur.push([ts, bb.x, bb.y]); while (bp.cur[0][0] < ts - 8000) bp.cur.shift();
  }
  $("bfbPathOn").onchange = () => { cfg.showPath = $("bfbPathOn").checked; save(); drawPath(); };
  function bpRep(startTs) {
    const pts = bp.cur.filter((p) => p[0] >= startTs - 200);
    if (pts.length > 4 && cfg.showPath) { bp.reps.push(pts.map((p) => [p[1], p[2]])); if (bp.reps.length > 12) bp.reps.shift(); }
    bp.cur = bp.cur.slice(-1);
  }
  /* Opt-in: the "Bar path" switch is offered only for lifts with a bar (squat, deadlift, snatch,
   * clean, overhead press), and the card opens only once the bar has been found in the picture. */
  function drawPath() {
    if (bp.move !== cfg.move) { bp.move = cfg.move; bpReset(); }      // another movement: start empty
    const barMove = !!(MOVES[cfg.move] && MOVES[cfg.move].bar) && !isPhone() && !!cfg.src;
    $("bfbPathOpt").classList.toggle("hidden", !barMove); $("bfbPathOn").checked = !!cfg.showPath;
    const show = barMove && !!cfg.showPath && bp.cur.length + bp.reps.length > 0;
    $("bfbPathWrap").classList.toggle("hidden", !show); if (!show) return;
    const cv = $("bfbPathCv"), W = cv.clientWidth || 300, H = cv.clientHeight || 300, dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const css = getComputedStyle(document.documentElement), ink = css.getPropertyValue("--muted").trim() || "#999", acc = css.getPropertyValue("--accent").trim() || "#4fb3a0";
    const cur = bp.cur.map((p) => [p[1], p[2]]), all = [...bp.reps.flat(), ...cur];
    $("bfbPathN").textContent = bp.reps.length ? tr("bfb_pathReps", { n: bp.reps.length }) : "";
    c.font = `${W >= 500 ? 15 : 11}px system-ui, sans-serif`; c.fillStyle = ink;
    if (!all.length) { c.textAlign = "center"; c.fillText(tr("bfb_pathWait"), W / 2, H / 2); c.textAlign = "left"; return; }
    let x0 = Math.min(-15, ...all.map((p) => p[0])), x1 = Math.max(15, ...all.map((p) => p[0]));
    let y0 = Math.min(...all.map((p) => p[1])), y1 = Math.max(...all.map((p) => p[1]));
    y0 -= 5; y1 += 5; if (y1 - y0 < 30) { const m = (y0 + y1) / 2; y0 = m - 15; y1 = m + 15; }
    const L = 30, R = 8, T = 10, B = 20, pw = W - L - R, ph = H - T - B;
    const k = Math.min(pw / (x1 - x0), ph / (y1 - y0));                     // one scale for both axes
    const ox = L + (pw - k * (x1 - x0)) / 2 - k * x0, oy = T + (ph - k * (y1 - y0)) / 2 + k * y1;
    const X = (x) => ox + k * x, Y = (y) => oy - k * y;
    c.strokeStyle = ink; c.globalAlpha = 0.25; c.lineWidth = 1;
    const step = (y1 - y0) > 120 ? 20 : 10;
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) { c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(W - R, Y(v)); c.stroke(); }
    c.globalAlpha = 1;
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step * 2) c.fillText(String(v), 2, Y(v) + 4);
    c.setLineDash([3, 4]); c.globalAlpha = 0.6; c.beginPath(); c.moveTo(X(0), T); c.lineTo(X(0), H - B); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
    c.textAlign = "center"; c.fillText(tr("bfb_pathMid"), X(0), H - 6); c.textAlign = "left";
    c.fillText("cm", 2, T + 2);
    bp.reps.forEach((r, i) => {
      const age = bp.reps.length - 1 - i;
      c.strokeStyle = acc; c.globalAlpha = Math.max(0.25, 0.85 - age * 0.12); c.lineWidth = age ? 1.5 : 2;
      c.setLineDash([4, 4]); c.beginPath(); r.forEach((p, j) => (j ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])))); c.stroke();
    });
    c.setLineDash([]); c.globalAlpha = 1;
    if (cur.length > 1) {
      c.strokeStyle = "#ffd54a"; c.lineWidth = 4; c.lineJoin = c.lineCap = "round";
      c.beginPath(); cur.forEach((p, j) => (j ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])))); c.stroke();
    }
    if (cur.length) { const p = cur[cur.length - 1]; c.fillStyle = "#ffd54a"; c.beginPath(); c.arc(X(p[0]), Y(p[1]), 6, 0, 7); c.fill(); }
  }
  const unit = () => METRICS[cfg.metric].unit;
  const fmt = (v) => (unit() === "m/s" ? v.toFixed(2) : unit() === "cm" || unit() === "BW" ? v.toFixed(1) : v.toFixed(0)) + (unit() === DEG ? "°" : " " + unit());
  /* Feedback type (Bas, 2026-12-06): "thr" = up to three thresholds, "range" = green inside [lo, hi]. */
  // declarations (hoisted): the settings code above runs before this line
  function isRange() { return cfg.mode === "range"; }
  function inRange(v) { const a = cfg.rLo == null ? NaN : +cfg.rLo, b = cfg.rHi == null ? NaN : +cfg.rHi; return Number.isFinite(v) && Number.isFinite(a) && Number.isFinite(b) && v >= Math.min(a, b) && v <= Math.max(a, b); }
  const meets = (v) => (isRange() ? inRange(v) : cfg.dir === "above" ? v > cfg.thr : v < cfg.thr);
  /* Three thresholds -> yellow, orange, red. Level = how many are crossed
   * (each with its own hysteresis), so the lamps light cumulatively. */
  /* Lamp colours, editable; default green, yellow, red. LVCOL is cfg.colors
   * itself, so a change shows everywhere at once. */
  const LVDEF = ["#4caf50", "#ffd54a", "#ff4d4d"];
  if (!Array.isArray(cfg.colors) || cfg.colors.length !== 3) cfg.colors = [...LVDEF];
  const LVCOL = cfg.colors;
  const thrs = () => [cfg.thr1Off ? NaN : cfg.thr, cfg.thr2, cfg.thr3].map((t, i) => (Number.isFinite(t) && metOf(i + 1) === cfg.metric ? t : NaN));
  /* Each lamp i: its own metric's value against its own threshold, with
   * hysteresis in that metric's unit. Lamps are independent now. */
  const lampEma = [NaN, NaN, NaN], lampOnSt = [false, false, false];
  function lampStates(mainV, val) {
    if (isRange()) { const on = inRange(mainV); lampOnSt[0] = on; lampOnSt[1] = lampOnSt[2] = false; return [on, false, false]; }
    return [1, 2, 3].map((i) => {
      const t = i === 1 ? (cfg.thr1Off ? NaN : cfg.thr) : cfg["thr" + i], k = metOf(i);
      if (!Number.isFinite(t)) return (lampOnSt[i - 1] = false);
      let v = mainV;
      if (k !== cfg.metric) {
        const mm = METRICS[k]; let x;
        if (mm.pair) { const a = [val(mm.pair[0]), val(mm.pair[1])].filter(Number.isFinite); x = a.length ? (cfg.dir === "above" ? Math.max(...a) : Math.min(...a)) : NaN; }
        else x = val(k);
        const p = lampEma[i - 1]; v = lampEma[i - 1] = Number.isFinite(x) ? (Number.isFinite(p) ? p + 0.35 * (x - p) : x) : NaN;
      }
      if (!Number.isFinite(v)) return (lampOnSt[i - 1] = false);
      const h = k === cfg.metric ? cfg.hyst : HYST[METRICS[k].unit] ?? 3, was = lampOnSt[i - 1];
      return (lampOnSt[i - 1] = cfg.dir === "above" ? (was ? v > t - h : v > t) : (was ? v < t + h : v < t));
    });
  }
  function showLamps(sts) {
    lampMsg(sts);
    ["bfbLamp", "bfbLamp2", "bfbLamp3"].forEach((id, i) => {
      const el = $(id), on = !!sts[i], c = isRange() ? GREEN : LVCOL[i];
      el.classList.toggle("on", on);
      el.style.background = on ? c : ""; el.style.borderColor = on ? c : ""; el.style.boxShadow = on ? `0 0 14px 5px ${c}b3` : "";
    });
  }
  /* To the board: each lamp on its own pin (sketch v5 T<pin>); older sketches
   * only have cumulative levels, so they get the count. */
  async function sendLamps(sts, force = false) {
    if (cfg.invert) sts = sts.map((x) => !x);
    const key = sts.map(Number).join("");
    if (!force && st.litKey === key) return;
    st.litKey = key; st.lamps = sts;
    if (!st.writer) return;
    if (st.ver >= 5) { const P = cfg.pins || [13, 12, 11]; for (let i = 0; i < 3; i++) if (P[i]) await writeLine(`T${P[i]}:${sts[i] ? 1 : 0}`, true); log("→ lamps " + key); }
    else await sendLevel(sts.filter(Boolean).length, true);
  }
  const levelNow = (v) => isRange() ? (inRange(v) ? 1 : 0) : thrs().filter((t) => Number.isFinite(t) && (cfg.dir === "above" ? v > t : v < t)).length;
  const cross = [false, false, false];
  function levelOf(v) {
    if (isRange()) return inRange(v) ? 1 : 0;
    const h = cfg.hyst; let n = 0;
    thrs().forEach((t, i) => {
      if (!Number.isFinite(t) || !Number.isFinite(v)) { cross[i] = false; return; }
      cross[i] = cfg.dir === "above" ? (cross[i] ? v > t - h : v > t) : (cross[i] ? v < t + h : v < t);
      if (cross[i]) n++;
    });
    return n;
  }
  function showDots(lv) {
    lampMsg([lv > 0, lv > 1, lv > 2]);
    ["bfbLamp", "bfbLamp2", "bfbLamp3"].forEach((id, i) => {
      const el = $(id), on = lv > i, c = LVCOL[i];
      el.classList.toggle("on", on);
      el.style.background = on ? c : ""; el.style.borderColor = on ? c : ""; el.style.boxShadow = on ? `0 0 14px 5px ${c}b3` : "";
    });
  }
  function paintColors() {
    for (const el of document.querySelectorAll("#viewBiofeedback [data-sw], #bfbDevDlg [data-sw]")) el.style.background = LVCOL[+el.dataset.sw];
    for (const el of document.querySelectorAll("#viewBiofeedback input[data-col]")) if (el !== document.activeElement) el.value = LVCOL[+el.dataset.col];
  }
  $("viewBiofeedback").addEventListener("input", (e) => {
    const el = e.target; if (!el.matches || !el.matches("input[data-col]")) return;
    LVCOL[+el.dataset.col] = el.value; save(); paintColors(); buildBars(); renderPinTest();
  });
  for (const el of document.querySelectorAll("#viewBiofeedback [data-colreset]")) el.onclick = () => {
    LVCOL.splice(0, 3, ...LVDEF); save(); paintColors(); buildBars(); renderPinTest();
  };
  const barMax = () => ((cfg.lim || {})[cfg.metric] ? limOf(cfg.metric)[1] : METRICS[cfg.metric].max || 180);
  const barMin = () => ((cfg.lim || {})[cfg.metric] ? limOf(cfg.metric)[0] : unit() === DEG ? Math.min(0, cfg.thr - 10) : 0);
  const pct = (x) => Math.max(0, Math.min(100, ((x - barMin()) / (barMax() - barMin())) * 100));
  /* One bar per side (L, R) for paired metrics, one bar otherwise. */
  function buildBars() {
    const m = METRICS[cfg.metric], sides = m.pair ? ["L", "R"].filter((sd) => trk() === "both" || trk() === sd) : [""];
    paintSide();
    $("bfbBars").innerHTML = sides.map((sd) => `<div class="bfbBarRow"><span class="bfbSide">${sd}</span>
      <div class="bfbBar"><div class="bfbBarFill" data-side="${sd}"></div>${[0, 1, 2].map((i) => `<div class="bfbBarThr" data-lv="${i}" style="background:${LVCOL[i]}"></div>`).join("")}</div>
      <span class="bfbBarVal" data-side="${sd}">–</span></div>`).join("");
    hist.length = 0;
  }
  function showBar(v, side = "") {
    const f = $("bfbBars").querySelector(`.bfbBarFill[data-side="${side}"]`); if (!f) return;
    const ok = Number.isFinite(v) && meets(v);
    const lv = Number.isFinite(v) ? levelNow(v) : 0;
    f.style.width = Number.isFinite(v) ? pct(v) + "%" : "0"; f.classList.toggle("hit", ok);
    f.style.background = lv ? (isRange() ? GREEN : LVCOL[lv - 1]) : "";
    $("bfbBars").querySelector(`.bfbBarVal[data-side="${side}"]`).textContent = Number.isFinite(v) ? fmt(v) : "–";
    const T = isRange() ? [cfg.rLo == null ? NaN : +cfg.rLo, cfg.rHi == null ? NaN : +cfg.rHi, NaN] : thrs();          // range: its two ends, in green
    for (const t of $("bfbBars").querySelectorAll(".bfbBarThr")) {
      const x = T[+t.dataset.lv]; t.style.display = Number.isFinite(x) ? "" : "none"; if (Number.isFinite(x)) t.style.left = pct(x) + "%";
      t.style.background = isRange() ? GREEN : LVCOL[+t.dataset.lv];
    }
  }
  /* Live plot: last 10 s, one line per side, dashed threshold, plus up to
   * 5 lines in all from the chips under it. */
  const hist = [], WIN = 10000, MAXLINES = 5;
  const XCOL = ["#7aa2f7", "#c678dd", "#56b6c2", "#f7768e", "#9ece6a"];
  const nMain = () => (METRICS[cfg.metric].pair ? 2 : 1);
  function extraCols() {
    const live = liveKeys(MOVES[cfg.move] || MOVES.free);
    const out = [];
    for (const k of cfg.extra || []) {
      if (k === cfg.metric || !METRICS[k] || METRICS[k].ev || !(MOVES[cfg.move] || MOVES.free).metrics.includes(k)) continue;
      if (METRICS[k].pair) out.push([k + "_L", k, "L"], [k + "_R", k, "R"]); else out.push([k, k, ""]);
    }
    return out.slice(0, MAXLINES - nMain());
  }
  function renderPick() {
    const host = $("bfbPlotPick"); if (!host) return;
    host.classList.toggle("hidden", cfg.src === "phone");     // phone: the x, y, z plot below replaces these camera metrics
    if (cfg.src === "phone") return;
    const mv = MOVES[cfg.move] || MOVES.free;
    const keys = mv.metrics.filter((k) => !METRICS[k].ev && k !== cfg.metric);
    /* A drop-down rather than a row of buttons: a movement can offer a dozen
     * extra metrics, and as buttons they wrapped into three lines that pushed
     * the live plot off the screen on a phone. Picking one adds it; the chips
     * below show what is on and remove it when tapped, so the lines actually
     * plotted stay visible without the menu being open. */
    const on = (cfg.extra || []).filter((k) => keys.includes(k));
    host.innerHTML = `
      <label class="note" for="bfbPlotMore">${esc(tr("bfb_plotAlso"))}</label>
      <select id="bfbPlotMore" style="margin:4px 0 6px">
        <option value="">${esc(tr("bfb_plotAdd"))}</option>
        ${keys.filter((k) => !on.includes(k)).map((k) =>
          `<option value="${esc(k)}">${esc(short(k))}</option>`).join("")}
      </select>
      <div>${on.map((k) =>
        `<button type="button" class="ghost bmEx on" data-extra="${esc(k)}"
           title="${esc(tr("bfb_plotRemove"))}">${esc(short(k))} &times;</button>`).join("")}</div>`;
  }
  /* ---------- reference band and ring view ----------
   * LIT: peak range per movement and metric. Contact and muscle forces come from review 3b
   * (_private/review/3b_..., forces.json): for each, the healthy / baseline condition of every study
   * that reports a mean and SD in body weights, pooled as an n-weighted mean with a pooled SD that
   * includes the spread between studies; the band is mean ± 1 SD. All are model estimates except the
   * implant data for walking hip force. Squat angles are one lab athlete (GPK), labelled as such.
   * `load` picks a band by the bar load relative to body mass: "bw" below 20 kg, "heavy" from
   * 0.75 × body mass up; in between there is no published band and none is shown.
   * Each counted rep's peak is compared with the range: green inside, red outside. */
  const LIT = {
    walk: {
      kneeJCF: { lo: 1.92, hi: 2.48, src: "Richards 2018 · normal walking · peak ±1 SD" },
      hipJCF: { lo: 2.38, hi: 3.0, src: "Implant data, Bergmann 2001 and 2016, and Altai 2024 · walking · range of peaks" },
    },
    run: {
      hipJCF: { lo: 6.75, hi: 10.07, src: "5 studies, n = 111 (Altai 2024, Thomas 2020, Mei 2019, Rubio 2023) · peak ±1 SD" },
      kneeJCF: { lo: 8.99, hi: 12.3, src: "6 studies, n = 141 (Altai 2024, Thomas 2020, Willy 2016, Mei 2019, Rubio 2023) · peak ±1 SD" },
      ankleJCF: { lo: 8.24, hi: 13.19, src: "5 studies, n = 111 (Altai 2024, Thomas 2020, Mei 2019, Rubio 2023) · peak ±1 SD" },
      quadsF: { lo: 6.68, hi: 9.41, src: "Jacobson 2022, n = 45 · quadriceps peak ±1 SD" },
      calvesF: { lo: 4.1, hi: 6.58, src: "Kulmala 2013, Quan 2026, n = 54 · Achilles tendon force peak ±1 SD" },
    },
    squat: {
      kneeJCF: { bw: [2.21, 2.99, "Glitsch 2022, n = 13 · bodyweight deep squat · peak ±1 SD"],
                 heavy: [16.4, 22.6, "Purzel 2025, n = 29 · back squat at 70% 1RM · peak ±1 SD"] },
      hipJCF: { heavy: [10.62, 16.78, "Purzel 2025, n = 29 · back squat at 70% 1RM · peak ±1 SD"] },
      ankleJCF: { heavy: [8.52, 12.36, "Purzel 2025, n = 29 · back squat at 70% 1RM · peak ±1 SD"] },
      kneeFlex: { lo: 129.3, hi: 132.4, lo35: 120.2, hi35: 131.6, src: "Lab reference (1 athlete, GPK) · squat · peak", lab: true },
      hipFlex: { lo: 90.3, hi: 97.2, lo35: 93.5, hi35: 100.5, src: "Lab reference (1 athlete, GPK) · squat · peak", lab: true },
      ankleDF: { lo: 29.3, hi: 37.2, lo35: 28.8, hi35: 31.9, src: "Lab reference (1 athlete, GPK) · squat · peak", lab: true },
    },
  };
  /* Knee-angle-specific band for squat contact forces (Bas, 2026-12-06): data/norms.json carries one
   * lab athlete's bodyweight squat (GPK model) as knee angle and hip/knee contact force over the rep.
   * At a given knee flexion the band runs from the descent to the ascent value (they differ), with a
   * 0.15 BW margin, so the reference follows the depth instead of being one peak range. */
  let NORM_JCF = null;
  fetch("data/norms.json").then((r) => r.json()).then((n) => {
    const b = n && n.squat && n.squat.bodyweight; if (!b) return;
    const ang = b.joint_angle.knee.mean.map((x) => Math.abs(x)), top = ang.indexOf(Math.max(...ang));
    const half = (jcf, i0, i1) => { const p = []; for (let i = i0; i <= i1; i++) p.push([ang[i], jcf[i]]); return p.sort((a, c) => a[0] - c[0]); };
    NORM_JCF = {};
    for (const [k, j] of [["kneeJCF", "knee"], ["hipJCF", "hip"]]) {
      const f = b.joint_contact_force[j]; if (!f) continue;
      NORM_JCF[k] = { down: half(f.mean, 0, top), up: half(f.mean, top, ang.length - 1), max: ang[top] };
    }
  }).catch(() => {});
  const interpP = (P, x) => { if (!P.length) return NaN; if (x <= P[0][0]) return P[0][1]; for (let i = 1; i < P.length; i++) if (x <= P[i][0]) { const [a0, b0] = P[i - 1], [a1, b1] = P[i]; return b0 + (b1 - b0) * (x - a0) / ((a1 - a0) || 1); } return P[P.length - 1][1]; };
  function angBand(key, knee) {
    const N = NORM_JCF && NORM_JCF[key]; if (!N || !Number.isFinite(knee)) return null;
    const x = Math.min(Math.abs(knee), N.max), a = interpP(N.down, x), b = interpP(N.up, x);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return { lo: Math.max(0, Math.min(a, b) - 0.15), hi: Math.max(a, b) + 0.15 };
  }
  function litOf(move = cfg.move, key = cfg.metric, knee = st.kneeNow) {
    if (move === "squat" && (key === "kneeJCF" || key === "hipJCF") && loadOf(move) < 20 && NORM_JCF && NORM_JCF[key]) {
      const b = angBand(key, knee);
      return { lo: b ? b.lo : NaN, hi: b ? b.hi : NaN, src: tr("bfb_litAngSrc"), angular: true };
    }
    const r = LIT[move] && LIT[move][key]; if (!r) return null;
    const kg = loadOf(move), body = cfg.mass || 75;
    if (r.bw || r.heavy) {
      const b = kg < 20 ? r.bw : kg >= 0.75 * body ? r.heavy : null;
      return b ? { lo: b[0], hi: b[1], src: b[2] } : null;
    }
    const heavy = kg >= 20 && Number.isFinite(r.lo35);
    return { lo: heavy ? r.lo35 : r.lo, hi: heavy ? r.hi35 : r.hi, src: r.src + (heavy ? " · 35 kg" : r.lo35 ? " · bodyweight" : ""), lab: !!r.lab };
  }
  const litList = () => Object.entries(LIT).flatMap(([mv, ks]) => Object.keys(ks).map((k) => tr(MOVES[mv].label) + " · " + short(k))).join(", ");
  const litOn = () => !!cfg.litOn && !!litOf();
  let litLast = null;                                                  // { v, ok } of the last counted rep
  function litRep(row) {
    // angle-specific band: judged at the deepest knee flexion of the rep
    const kq = [row.kneeFlex_L, row.kneeFlex_R, row.kneeFlexL, row.kneeFlexR, row.kneeFlex].filter(Number.isFinite);
    const r = litOf(cfg.move, cfg.metric, kq.length ? Math.max(...kq.map(Math.abs)) : st.kneeMax); st.kneeMax = NaN;
    if (!r || !Number.isFinite(r.lo)) return;
    const mm = METRICS[cfg.metric], vs = mm.pair ? [row[cfg.metric + "_L"], row[cfg.metric + "_R"]] : [row[cfg.metric]];
    const ok = vs.filter(Number.isFinite); if (!ok.length) return;
    const v = ok.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
    const hiSide = ok.some((x) => x > r.hi), loSide = ok.some((x) => x < r.lo);
    litLast = { v, ok: !hiSide && !loSide, side: hiSide ? "above" : loSide ? "below" : "in", n: (litLast ? litLast.n : 0) + 1 };
    row.lit = litLast.ok;
  }
  let litKey = "";
  function renderLit() {
    if (litKey !== cfg.move + "/" + cfg.metric) { litKey = cfg.move + "/" + cfg.metric; litLast = null; }
    const r = litOf();
    /* Always offered, so it can be found; greyed out, with the reason, where no band exists. */
    $("bfbLitOpt").classList.remove("hidden"); $("bfbLitOn").checked = !!cfg.litOn && !!r; $("bfbLitOn").disabled = !r;
    $("bfbLitOpt").classList.toggle("off", !r);
    const raw = LIT[cfg.move] && LIT[cfg.move][cfg.metric];
    $("bfbLitNone").textContent = r ? "" : raw ? tr("bfb_litLoad", { bw: raw.bw ? tr("bfb_litLoadBw") : "", heavy: raw.heavy ? Math.round(0.75 * (cfg.mass || 75)) : "–" })
      : tr("bfb_litNone", { list: litList() });
    $("bfbLitTip").classList.toggle("hidden", !$("bfbLitNone").textContent);
    const b = $("bfbLitBadge"); b.classList.toggle("hidden", !(r && cfg.litOn));
    if (!r || !cfg.litOn) return;
    const d = unit() === "BW" ? 1 : 0, f = (x) => (Number.isFinite(x) ? x.toFixed(d) : "–");
    b.className = "bfbLitBadge" + (litLast ? (litLast.ok ? " in" : " out") : "");
    b.innerHTML = `<i></i><span>${litLast ? esc(tr(litLast.side === "above" ? "bfb_litAbove" : litLast.side === "below" ? "bfb_litBelow" : "bfb_litIn", { v: f(litLast.v) + " " + unit() })) : esc(tr("bfb_litWait"))}</span>`
      + `<small>${esc(tr("bfb_litRange", { lo: f(r.lo), hi: f(r.hi), u: unit() }))} · ${esc(r.src)}</small>`;
  }
  /* Bar weight next to the plot for lifts with a bar: bar power (load × g × bar velocity) and the
   * joint loads need it. It is the same load as Settings' left/right boxes, split half and half. */
  function renderBarKg() {
    const on = !!(MOVES[cfg.move] && MOVES[cfg.move].bar) && cfg.src !== "phone";
    $("bfbBarKgWrap").classList.toggle("hidden", !on);
    if (on && document.activeElement !== $("bfbBarKg")) $("bfbBarKg").value = loadOf(cfg.move) || "";
  }
  $("bfbBarKg").oninput = () => {
    const v = +$("bfbBarKg").value; if (!Number.isFinite(v) || v < 0 || v > 400) return;
    cfg.wt = { ...cfg.wt, [cfg.move]: { L: v / 2, R: v / 2 } }; syncExt(); save();
    for (const sd of ["L", "R"]) $("bfbLoad" + sd).value = v / 2;
  };
  $("bfbLitOn").onchange = () => { cfg.litOn = $("bfbLitOn").checked; save(); renderLit(); };
  for (const b of document.querySelectorAll("#bfbPlotMode [data-pm]")) b.onclick = () => { cfg.plotMode = b.dataset.pm; save(); };
  /* Track the left side, the right side or both (Bas, 2026-12-06): only the tracked side(s) light the
   * lamps, get a bar, a line and a ring. Paired (L/R) metrics only. */
  function trk() { return cfg.trackSide || "both"; }   // a declaration: buildBars() runs before this line
  function paintSide() {
    const pair = !!(METRICS[cfg.metric] && METRICS[cfg.metric].pair);
    $("bfbSideSel").classList.toggle("hidden", !pair);
    for (const b of document.querySelectorAll("#bfbSideSel [data-ts]")) b.setAttribute("aria-pressed", String(trk() === b.dataset.ts));
  }
  for (const b of document.querySelectorAll("#bfbSideSel [data-ts]")) b.onclick = () => { cfg.trackSide = b.dataset.ts; save(); buildBars(); paintSide(); };
  /* Ring view: one ring per threshold that is on, filling as the value moves toward it and turning
   * the lamp colour once it is passed; with no threshold, one ring up to the metric's range.
   * The big number is the current value (the side further from rest for left/right metrics). */
  const ringBest = {};
  function drawRings(cv, c, W, H) {
    const css = getComputedStyle(document.documentElement);
    const ink = css.getPropertyValue("--ink").trim() || "#eee", mut = css.getPropertyValue("--muted").trim() || "#999";
    const acc = css.getPropertyValue("--accent").trim() || "#4fb3a0", trk_ = css.getPropertyValue("--line").trim() || "#333";
    const h = hist[hist.length - 1] || {}, vs = [h.a, h.b].filter(Number.isFinite);
    const v = vs.length ? vs.reduce((a, b) => (cfg.dir === "below" ? Math.min(a, b) : Math.max(a, b))) : NaN;
    const d = unit() === "BW" || unit() === "m/s" ? (unit() === "m/s" ? 2 : 1) : 0;
    /* Value on the left, rings on the right, so the box stays short (Bas, 2026-12-06). */
    const L = Math.max(120, W * 0.42), fs = Math.min(64, H * 0.4);
    const labY = Math.max(22, H / 2 - fs / 2 - 6), by = labY + 6 + fs;
    c.fillStyle = mut; c.font = "600 13px system-ui, sans-serif"; c.textAlign = "left"; c.fillText(short(cfg.metric), 14, labY);
    c.fillStyle = Number.isFinite(v) && litOn() && litLast ? (litLast.ok ? "#22c55e" : "#ef4444") : acc;
    c.font = `700 ${fs}px system-ui, sans-serif`;
    const big = Number.isFinite(v) ? v.toFixed(d) + (unit() === DEG ? "°" : "") : "–", bw = c.measureText(big).width;
    c.fillText(big, 14, by);
    if (METRICS[cfg.metric].unit === "W" && !(loadOf(cfg.move) > 0)) { c.font = "12px system-ui, sans-serif"; c.fillStyle = mut; c.fillText(tr("bfb_barKgNeed"), 14, Math.min(H - 6, by + 20)); }
    if (unit() !== DEG) { c.font = "600 15px system-ui, sans-serif"; c.fillStyle = mut; c.fillText(unit(), 20 + bw, by); }
    /* One ring per tracked side (Bas, 2026-12-06). The ring fills with the value over the bar's range
     * and takes the colour of the highest lamp reached (the accent below every threshold); each
     * threshold is a tick in its lamp's colour. */
    const rings = METRICS[cfg.metric].pair ? [["L", h.a], ["R", h.b]].filter(([sd]) => trk() === "both" || trk() === sd) : [["", h.a]];
    const TT = isRange() ? [[cfg.rLo == null ? NaN : +cfg.rLo, 0], [cfg.rHi == null ? NaN : +cfg.rHi, 0]].filter(([t]) => Number.isFinite(t)) : thrs().map((t, i) => [t, i]).filter(([t]) => Number.isFinite(t));
    const n = rings.length, gap = 18, aw = W - L - 14;
    const R = Math.max(16, Math.min((aw - gap * (n - 1)) / n / 2, (H - 34) / 2));
    const y = 8 + R, x0 = L + aw / 2 - (n * 2 * R + (n - 1) * gap) / 2 + R, A0 = -Math.PI / 2;
    rings.forEach(([sd, val], k) => {
      const x = x0 + k * (2 * R + gap), lw = Math.max(7, R * 0.18), rr = R - lw / 2;
      const frac = Number.isFinite(val) ? pct(val) / 100 : 0, lv = Number.isFinite(val) ? levelNow(val) : 0;
      c.lineWidth = lw; c.lineCap = "round"; c.strokeStyle = trk_; c.beginPath(); c.arc(x, y, rr, 0, 7); c.stroke();
      const lvc = lv > 0 ? (isRange() ? GREEN : LVCOL[lv - 1]) : null;
      c.strokeStyle = lvc || acc; c.beginPath(); c.arc(x, y, rr, A0, A0 + Math.max(0.001, frac) * 2 * Math.PI); c.stroke();
      c.lineCap = "butt";
      for (const [t, i] of TT) { const a = A0 + (pct(t) / 100) * 2 * Math.PI; c.strokeStyle = isRange() ? GREEN : LVCOL[i]; c.lineWidth = 3;
        c.beginPath(); c.moveTo(x + Math.cos(a) * (rr - lw * 0.9), y + Math.sin(a) * (rr - lw * 0.9)); c.lineTo(x + Math.cos(a) * (rr + lw * 0.9), y + Math.sin(a) * (rr + lw * 0.9)); c.stroke(); }
      c.fillStyle = lvc || ink; c.textAlign = "center"; c.font = `700 ${Math.max(12, R * 0.42)}px system-ui, sans-serif`;
      c.fillText(Number.isFinite(val) ? val.toFixed(d) + (unit() === DEG ? "°" : "") : "–", x, y + R * 0.15);
      if (sd) { c.font = "600 13px system-ui, sans-serif"; c.fillStyle = sd === "L" ? SIDE_L : SIDE_R; c.fillText(sd === "L" ? tr("leftShort") : tr("rightShort"), x, y + R + 18); }
    });
    c.textAlign = "left";
  }
  /* Release angle / speed: the last shot's hand path and the release direction, instead of a
   * line or rings (Bas, 2026-12-06). */
  function drawShot(c, W, H) {
    const ink = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#999";
    c.font = "13px system-ui, sans-serif"; c.fillStyle = ink;
    const sp = st.shotPath;
    if (!sp || !sp.pts || sp.pts.length < 2) { c.textAlign = "center"; c.fillText(tr("bfb_shotWait"), W / 2, H / 2); c.textAlign = "left"; return; }
    const flip = $("bfbStage").classList.contains("noMirror") ? 1 : -1;        // as on screen: a shot to the left is drawn to the left
    const pts = sp.pts.map(([x, y]) => [x * flip, y]);
    const vx = sp.vx * flip, vy = sp.vy, dirX = vx < 0 ? -1 : 1, rel = sp.rel ? [sp.rel[0] * flip, sp.rel[1]] : pts[pts.length - 1];
    const L = 0.12 * (sp.spd || 5);                                           // arrow: 0.12 s of flight
    const ext = [...pts, [rel[0] + vx / (sp.spd || 1) * L, rel[1] + vy / (sp.spd || 1) * L]];
    const xs = ext.map((p) => p[0]), ys = ext.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sc = Math.min((W - 60) / ((x1 - x0) || 1), (H - 50) / ((y1 - y0) || 1));
    const X = (x) => 30 + (x - x0) * sc + ((W - 60) - (x1 - x0) * sc) / 2, Y = (y) => H - 25 - (y - y0) * sc;
    c.strokeStyle = SIDE_R; c.lineWidth = 2.5; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y)))); c.stroke();
    if (sp.rel && Number.isFinite(vy)) {
      const ax = rel[0] + vx / sp.spd * L, ay = rel[1] + vy / sp.spd * L;
      c.setLineDash([5, 4]); c.strokeStyle = ink; c.lineWidth = 1; c.beginPath(); c.moveTo(X(rel[0]), Y(rel[1])); c.lineTo(X(rel[0]) + 70 * dirX, Y(rel[1])); c.stroke(); c.setLineDash([]);
      c.strokeStyle = "#ffd54a"; c.fillStyle = "#ffd54a"; c.lineWidth = 3; c.beginPath(); c.moveTo(X(rel[0]), Y(rel[1])); c.lineTo(X(ax), Y(ay)); c.stroke();
      const a = Math.atan2(-(Y(ay) - Y(rel[1])), X(ax) - X(rel[0]));
      c.beginPath(); c.moveTo(X(ax), Y(ay)); c.lineTo(X(ax) - 10 * Math.cos(a - 0.4), Y(ay) + 10 * Math.sin(a - 0.4)); c.lineTo(X(ax) - 10 * Math.cos(a + 0.4), Y(ay) + 10 * Math.sin(a + 0.4)); c.fill();
      c.beginPath(); c.arc(X(rel[0]), Y(rel[1]), 6, 0, 2 * Math.PI); c.fillStyle = "#e8a33a"; c.fill();   // the ball at release
      c.fillStyle = "#ffd54a"; c.font = "bold 16px system-ui, sans-serif";
      c.fillText(`${Math.round(sp.ang)}° · ${sp.spd.toFixed(1)} m/s`, Math.max(4, Math.min(W - 130, dirX < 0 ? X(ax) - 125 : X(ax) + 8)), Math.max(18, Y(ay) - 6));
    }
    if (W >= 380) { c.fillStyle = ink; c.font = "11px system-ui, sans-serif"; c.fillText(tr("bfb_shotPathNote"), 6, H - 6); }
  }
  function plot(now) {
    drawPath(); renderLit(); renderBarKg(); renderTrailBtn();
    const cv = $("bfbPlot"); if (!cv) return;
    if (cfg.metric === "shotRelAng" || cfg.metric === "shotRelSpd") {      // rings on the left, the hand path beside them
      cv.classList.add("rings"); cv.classList.add("shot");
      const W = cv.clientWidth || 600, H = cv.clientHeight || 240, dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
      /* Phone (narrow): no ring squeezed beside the path; the path gets the whole box, value in its label. */
      if (W < 560) { drawShot(c, W, H); return; }
      const half = Math.round(W * 0.5);
      drawRings(cv, c, half, H);
      c.save(); c.translate(half, 0); drawShot(c, W - half, H); c.restore();
      return;
    }
    const rings = cfg.plotMode === "rings";
    cv.classList.toggle("rings", rings); cv.classList.remove("shot");
    for (const b of document.querySelectorAll("#bfbPlotMode [data-pm]")) b.setAttribute("aria-pressed", String((cfg.plotMode || "line") === b.dataset.pm));
    if (rings) {
      const W = cv.clientWidth || 600, H = cv.clientHeight || 240, dpr = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
      while (hist.length && hist[0].t < now - WIN) hist.shift();
      drawRings(cv, c, W, H); return;
    }
    const W = cv.clientWidth || 600, H = cv.clientHeight || 140, dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    while (hist.length && hist[0].t < now - WIN) hist.shift();
    const LB = litOn() ? litOf() : null;
    const angB = LB && LB.angular ? hist.map((h) => angBand(cfg.metric, h.kn)) : null;
    const TT = [...thrs(), ...(LB ? [LB.lo, LB.hi] : []), ...(angB ? angB.filter(Boolean).flatMap((b) => [b.lo, b.hi]) : [])].filter(Number.isFinite);
    let lo = Math.min(...TT), hi = Math.max(...TT);
    const sameCols = extraCols().filter(([, k]) => METRICS[k].unit === unit()).map(([col]) => col);
    for (const h of hist) for (const x of [h.a, h.b, ...sameCols.map((c) => (h.o ? h.o[c] : NaN))]) if (Number.isFinite(x)) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
    const pad = Math.max(unit() === "BW" ? 0.3 : 5, (hi - lo) * 0.15); lo -= pad; hi += pad;
    const css = getComputedStyle(document.documentElement);
    const ink = css.getPropertyValue("--muted").trim() || "#999", acc = css.getPropertyValue("--accent").trim() || "#4fb3a0";
    const fs = cv.closest("#bfbDemoDlg") && window.matchMedia("(min-width: 1000px)").matches ? 2 : W >= 600 ? 1.4 : 1, PL = Math.round(34 * fs);           // larger type on a wide (computer) plot
    const X = (t) => PL + ((t - (now - WIN)) / WIN) * (W - PL - 6), Y = (v) => 8 * fs + (1 - (v - lo) / (hi - lo)) * (H - 22 * fs);
    c.font = `${Math.round(11 * fs)}px system-ui, sans-serif`; c.fillStyle = ink; c.strokeStyle = ink; c.globalAlpha = 0.35; c.lineWidth = 1;
    for (const v of [lo + pad, (lo + hi) / 2, hi - pad]) { c.beginPath(); c.moveTo(PL, Y(v)); c.lineTo(W - 6, Y(v)); c.stroke(); }
    c.globalAlpha = 1;
    for (const v of [lo + pad, hi - pad]) c.fillText(v.toFixed(unit() === "BW" ? 1 : 0), 2, Y(v) + 4);
    c.fillText("-10 s", PL, H - 3); c.textAlign = "right"; c.fillText("now", W - 6, H - 3); c.textAlign = "left";
    if (angB) {                              // knee-angle-specific band: follows the depth sample by sample
      c.fillStyle = "rgba(148,163,184,.26)"; c.beginPath(); let started = false; const up = [];
      hist.forEach((h, i) => { const b = angB[i]; if (!b) return; const x = X(h.t); started ? c.lineTo(x, Y(b.hi)) : c.moveTo(x, Y(b.hi)); started = true; up.push([x, Y(b.lo)]); });
      for (let i = up.length - 1; i >= 0; i--) c.lineTo(up[i][0], up[i][1]);
      if (started) { c.closePath(); c.fill(); c.fillStyle = ink; c.fillText(tr("bfb_litBandAng"), PL + 4, 8 * fs + 10); }
    } else if (LB) {                         // reference peak range: a grey band across the plot
      c.fillStyle = "rgba(148,163,184,.22)"; c.fillRect(PL, Y(LB.hi), W - PL - 6, Math.max(2, Y(LB.lo) - Y(LB.hi)));
      c.fillStyle = ink; c.fillText(tr("bfb_litBand"), PL + 4, Y(LB.hi) - 3);
    }
    c.setLineDash([6, 4]); c.lineWidth = 1.5;
    thrs().forEach((t, i) => { if (!Number.isFinite(t)) return; c.strokeStyle = LVCOL[i]; c.beginPath(); c.moveTo(PL, Y(t)); c.lineTo(W - 6, Y(t)); c.stroke(); });
    c.setLineDash([]);
    const line = (get, col, dash) => {
      c.strokeStyle = col; c.lineWidth = 2; c.setLineDash(dash || []); c.beginPath(); let pen = false;
      for (const h of hist) { const v = get(h); if (!Number.isFinite(v)) { pen = false; continue; }
        pen ? c.lineTo(X(h.t), Y(v)) : c.moveTo(X(h.t), Y(v)); pen = true; }
      c.stroke(); c.setLineDash([]);
    };
    line((h) => h.a, acc); line((h) => h.b, "#e8823a");
    /* Extra lines: same unit -> drawn on this axis; other unit -> scaled to fit
     * (its own min..max over the window), marked "~" in the legend. */
    const legend = METRICS[cfg.metric].pair ? [["L", acc], ["R", "#e8823a"]] : [[short(cfg.metric), acc]];
    extraCols().forEach(([col, k, sd], i) => {
      const color = XCOL[i % XCOL.length], same = METRICS[k].unit === unit();
      let get = (h) => (h.o ? h.o[col] : NaN);
      if (!same) {
        const v = hist.map(get).filter(Number.isFinite); if (!v.length) return;
        const a = Math.min(...v), b = Math.max(...v), r = b - a || 1;
        const g0 = get; get = (h) => lo + pad + ((g0(h) - a) / r) * (hi - lo - 2 * pad);
      }
      line(get, color, [4, 2]);
      legend.push([(same ? "" : "~") + short(k) + (sd ? " " + sd : ""), color]);
    });
    c.textAlign = "right"; let lx = W - 6;
    for (const [txt, col] of legend.reverse()) { c.fillStyle = col; c.fillText(txt, lx, Math.round(14 * fs)); lx -= c.measureText(txt).width + 10; }
    c.textAlign = "left";
  }
  /* An event (one jump / one shot) arrived: show it, log it, flash the lamp. */
  const detScale = () => { const v = $("bfbVideo"); return { height: cfg.height || 1.75, aspect: v && v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9 }; };
  const detect = makeDetectors((vals) => {
    if (vals._shotPath) { st.shotPath = vals._shotPath; }
    const { _shotPath, ...vals2 } = vals; vals = vals2;
    recordEvent(vals);
    const m = METRICS[cfg.metric]; if (!m.ev || !(cfg.metric in vals)) return;
    const v = vals[cfg.metric]; if (!Number.isFinite(v)) return;
    const ok = meets(v);
    $("bfbValue").textContent = fmt(v); $("bfbValue").classList.toggle("hit", ok); showBar(v);
    { const t = performance.now(); hist.push({ t, a: v, b: NaN }); plot(t); }
    const li = document.createElement("li"); li.textContent = (ok ? "✓ " : "✗ ") + fmt(v);
    li.className = ok ? "ok" : ""; $("bfbResults").prepend(li);
    while ($("bfbResults").children.length > 8) $("bfbResults").lastChild.remove();
    if (ok) { tone(988, 110); tone(1319, 160, 0.13); } else tone(330, 220);
    if (ok) {
      const lv = levelNow(v);
      showDots(lv);
      if (st.active) sendLevel(lv, true);
      clearTimeout(pulseTo);
      pulseTo = setTimeout(() => { showDots(0); if (st.active) sendLevel(0, true); }, PULSE_MS);
    }
  }, detScale);
  /* "Scale to me": a guided capture -> personal segment lengths (bodyscale.js).
   * Bones keep the camera's direction, take the person's length, so angles
   * stay as they were and lever arms (moments) become the person's own. */
  let scaleRun = null;
  const STEPS = [["bfb_sc1", 4], ["bfb_sc2", 4], ["bfb_sc3", 4], ["bfb_sc4", 8]];
  function renderScale() {
    const p = cfg.scale;
    $("bfbScaleSt").textContent = p ? tr(p.source === "osim" ? "bfb_scaleOsimOn" : p.source === "manual" ? "bfb_scaleManOn" : "bfb_scaleOn", { date: (p.made || "").slice(0, 10) }) : tr("bfb_scaleOff");
    $("bfbScaleUse").checked = !!(p && cfg.useScale); $("bfbScaleUse").disabled = !p; $("bfbScaleClear").disabled = !p;
    $("bfbScaleTbl").innerHTML = p ? `<table><tr>${Object.keys(SEGS).map((k) => `<td>${esc(tr("bfb_seg_" + k))}</td>`).join("")}</tr><tr>${Object.keys(SEGS).map((k) =>
      `<td><b>${(p.seg[k] * 100).toFixed(1)}</b> cm${p.from && p.from[k] === "height" ? "*" : p.spread && Number.isFinite(p.spread[k]) ? ` <small>±${(p.spread[k] * (p.sizeFactor || 1) * 50).toFixed(1)}</small>` : ""}</td>`).join("")}</tr></table>`
      + (p.from ? `<small>${esc(tr("bfb_scaleStar"))}</small>` : "") : "";
  }
  $("bfbScaleUse").onchange = () => { cfg.useScale = $("bfbScaleUse").checked; save(); renderScale(); };
  $("bfbScaleClear").onclick = () => { cfg.scale = null; cfg.useScale = false; save(); renderScale(); };
  $("bfbScaleOsim").onchange = async () => {
    const f = $("bfbScaleOsim").files[0]; if (!f) return;
    try {
      const p = fromOsim(await f.text(), cfg.height || 1.75);
      openScaleReview(p);                       // shown next to the current model; used only after Accept
    } catch (e) { $("bfbScaleSt").textContent = tr("bfb_scaleFail", { err: e.message }); }
    $("bfbScaleOsim").value = "";
  };
  function startScaleCapture() {
    if (!st.stream) return false;
    if (scaleRun) return true;
    scaleRun = { frames: [] };
    const total = STEPS.reduce((a, [, s]) => a + s, 0), t0 = performance.now();
    $("bfbGuide").classList.remove("hidden");
    const tick = () => {
      const el = (performance.now() - t0) / 1000;
      let acc = 0, step = STEPS.length - 1;
      for (let i = 0; i < STEPS.length; i++) { if (el < acc + STEPS[i][1]) { step = i; break; } acc += STEPS[i][1]; }
      $("bfbGuideTxt").textContent = `${step + 1}/${STEPS.length} · ${tr(STEPS[step][0])}`;
      $("bfbGuideFill").style.width = Math.min(100, (el / total) * 100) + "%";
      if (el < total && st.stream) { requestAnimationFrame(tick); return; }
      $("bfbGuide").classList.add("hidden");
      const fr = scaleRun.frames; scaleRun = null;
      if (fr.length < 30) { $("bfbScaleSt").textContent = tr("bfb_scaleFew"); return; }
      tone(1047, 120); tone(1319, 160, 0.13);
      openScaleReview(summariseSegs(fr, cfg.height || 1.75));   // nothing changes until Accept
    };
    tick();
    return true;
  }
  /* "Scale model" (Bas, 2026-12-06): a window with the instructions, a guided capture, and a review
   * that shows the current model next to the rescaled one. The lengths can be typed in by hand, and
   * nothing is used until Accept. */
  const genericSeg = () => Object.fromEntries(Object.keys(SEGS).map((k) => [k, SEGS[k].frac * (cfg.height || 1.75)]));
  const currentSeg = () => (cfg.scale && cfg.useScale && cfg.scale.seg ? { ...genericSeg(), ...cfg.scale.seg } : genericSeg());
  function scaleFig(seg, k, color) {            // front-view stick figure, k = px per metre
    const H = cfg.height || 1.75, hr = 0.06 * H, sy = 2 * hr + 0.04 * H, hy = sy + 0.30 * H, cx = 70;
    const P = (x, y) => `${(cx + x * k).toFixed(1)},${(8 + y * k).toFixed(1)}`;
    const sw = seg.shoulders / 2, hw = seg.hips / 2, ky = hy + seg.thigh, ay = ky + seg.shank, ey = sy + seg.upperarm, wy = ey + seg.forearm;
    const L = (a, b) => `<line x1="${a.split(",")[0]}" y1="${a.split(",")[1]}" x2="${b.split(",")[0]}" y2="${b.split(",")[1]}"/>`;
    let g = `<circle cx="${cx}" cy="${(8 + hr * k).toFixed(1)}" r="${(hr * k).toFixed(1)}" fill="none"/>` + L(P(0, 2 * hr), P(0, sy)) + L(P(-sw, sy), P(sw, sy)) + L(P(0, sy), P(0, hy)) + L(P(-hw, hy), P(hw, hy));
    for (const sgn of [-1, 1]) g += L(P(sgn * sw, sy), P(sgn * (sw + 0.03), ey)) + L(P(sgn * (sw + 0.03), ey), P(sgn * (sw + 0.04), wy))
      + L(P(sgn * hw, hy), P(sgn * hw, ky)) + L(P(sgn * hw, ky), P(sgn * hw, ay)) + L(P(sgn * hw, ay), P(sgn * (hw + 0.07), ay));
    return `<svg viewBox="0 0 140 ${(16 + (ay + 0.02) * k).toFixed(0)}" width="140" style="stroke:${color};stroke-width:3;stroke-linecap:round">${g}</svg>`;
  }
  let scalePend = null;
  const scaleDlg = document.createElement("dialog"); scaleDlg.className = "recSetDlg bfbScaleDlg"; scaleDlg.id = "bfbScaleDlg";
  $("viewBiofeedback").appendChild(scaleDlg);
  scaleDlg.addEventListener("click", (e) => { if (e.target.closest("[data-scclose]")) scaleDlg.close(); });
  const parkScale = () => { const home = document.querySelector(".bfbScale"); if (!home) return;
    for (const n of [$("bfbScaleOsim") && $("bfbScaleOsim").closest("label"), $("bfbScaleUse") && $("bfbScaleUse").closest("label"), $("bfbScaleClear")]) if (n && scaleDlg.contains(n)) home.appendChild(n); };
  function openScaleDlg(msg = "") {
    parkScale();
    const secs = STEPS.reduce((a, [, x]) => a + x, 0);
    scaleDlg.innerHTML = `<div class="lmHead"><b>${esc(tr("bfb_scaleGo"))}</b><button type="button" class="ghost lmX" data-scclose aria-label="Close">✕</button></div>
      <ol class="bfbScHow"><li>${esc(tr("bfb_scHow1"))}</li><li>${esc(tr("bfb_scHow2", { s: secs }))}<ul>${STEPS.map(([k]) => `<li>${esc(tr(k))}</li>`).join("")}</ul></li><li>${esc(tr("bfb_scHow3"))}</li></ol>
      <p class="note bfbScMsg">${esc(msg)}</p>
      <div class="bfbScBtns"><button type="button" data-scstart>${esc(tr("bfb_scStart"))}</button>
        <button type="button" class="ghost bfbPinPick" data-sccheck>${esc(tr("bfb_scCheck"))}</button><span data-scosim></span></div>
      <p class="note bfbScState"></p><div class="bfbScUse"></div>`;
    scaleDlg.querySelector("[data-scosim]").appendChild($("bfbScaleOsim").closest("label"));     // moved, so its listener still works
    scaleDlg.querySelector(".bfbScUse").append($("bfbScaleUse").closest("label"), $("bfbScaleClear"));
    scaleDlg.querySelector(".bfbScState").textContent = $("bfbScaleSt").textContent;
    scaleDlg.querySelector("[data-scstart]").onclick = () => {
      if (!st.stream) { scaleDlg.querySelector(".bfbScMsg").textContent = tr("bfb_scaleCam"); return; }
      scaleDlg.close(); for (const d of document.querySelectorAll("dialog.recSetDlg[open]:not(.bfbDemoDlg)")) d.close();   // the picture shows the steps
      startScaleCapture();
    };
    scaleDlg.querySelector("[data-sccheck]").onclick = () => openScaleReview(null);
    if (!scaleDlg.open) scaleDlg.showModal();
  }
  function openScaleReview(pend) {
    parkScale();
    const cur = currentSeg();
    scalePend = pend ? { ...pend, seg: { ...genericSeg(), ...pend.seg } } : { seg: { ...cur }, source: "manual" };
    const draw = () => {
      const tot = (g) => 0.42 * (cfg.height || 1.75) + g.thigh + g.shank, k = 190 / Math.max(tot(cur), tot(scalePend.seg), 0.5);
      scaleDlg.querySelector("[data-figcur]").innerHTML = scaleFig(cur, k, "var(--muted)");
      scaleDlg.querySelector("[data-fignew]").innerHTML = scaleFig(scalePend.seg, k, "var(--accent)");
      for (const td of scaleDlg.querySelectorAll("[data-diff]")) { const kk = td.dataset.diff, d = (scalePend.seg[kk] / cur[kk] - 1) * 100; td.textContent = Math.abs(d) < 0.05 ? "" : (d > 0 ? "+" : "") + d.toFixed(0) + " %"; }
    };
    scaleDlg.innerHTML = `<div class="lmHead"><b>${esc(tr("bfb_scCheck"))}</b><button type="button" class="ghost lmX" data-scclose aria-label="Close">✕</button></div>
      <div class="bfbScCmp"><figure><div data-figcur></div><figcaption>${esc(tr("bfb_scCur"))}</figcaption></figure>
        <figure><div data-fignew></div><figcaption>${esc(tr("bfb_scNew"))}</figcaption></figure>
        <table><thead><tr><th></th><th>${esc(tr("bfb_scCur"))}</th><th>${esc(tr("bfb_scNew"))}</th><th></th></tr></thead><tbody>${Object.keys(SEGS).map((k) =>
          `<tr><td>${esc(tr("bfb_seg_" + k))}</td><td class="num">${(cur[k] * 100).toFixed(1)} cm</td><td><input type="number" min="5" max="90" step="0.1" data-seg="${k}" value="${(scalePend.seg[k] * 100).toFixed(1)}" aria-label="${esc(tr("bfb_seg_" + k))}"> cm</td><td class="num" data-diff="${k}"></td></tr>`).join("")}</tbody></table></div>
      <p class="note">${esc(tr("bfb_scEditNote"))}</p>
      <div class="bfbScBtns"><button type="button" data-scaccept>${esc(tr("bfb_scAccept"))}</button><button type="button" class="ghost" data-scback>${esc(tr("bfb_scCancel"))}</button></div>`;
    for (const inp of scaleDlg.querySelectorAll("[data-seg]")) inp.oninput = () => { const v = parseFloat(inp.value); if (v >= 5 && v <= 90) { scalePend.seg[inp.dataset.seg] = v / 100; scalePend.edited = true; draw(); } };
    scaleDlg.querySelector("[data-scback]").onclick = () => { scalePend = null; openScaleDlg(); };
    scaleDlg.querySelector("[data-scaccept]").onclick = () => {
      const p = scalePend; scalePend = null;
      if (p.edited) { p.source = p.source === "osim" ? "osim" : "manual"; delete p.spread; delete p.from; }
      p.made = p.made || new Date().toISOString();
      cfg.scale = p; cfg.useScale = true;
      if (Number.isFinite(p.massKg) && p.massKg > 20) { cfg.mass = +p.massKg.toFixed(1); $("bfbMass").value = cfg.mass; syncExt(); }
      save(); renderScale(); scaleDlg.close();
    };
    draw();
    if (!scaleDlg.open) scaleDlg.showModal();
  }
  $("bfbScaleGo").onclick = () => openScaleDlg();
  /* Keep going when another window covers the browser or the tab is in the
   * background: rAF stops there, so the loop falls back to a timer, and a
   * silent audio node keeps the browser from throttling that timer to 1 per
   * second. (A phone suspends the whole page when another app is in front;
   * no web page can record there.) */
  const nextFrame = () => {
    if (document.hidden) { clearTimeout(st.bgT); st.bgT = setTimeout(frame, 40); }
    else st.raf = requestAnimationFrame(frame);
  };
  function keepAlive(on) {
    try {
      if (on && !st.ka && actx) { const o = actx.createOscillator(), g = actx.createGain(); g.gain.value = 0.0001; o.connect(g).connect(actx.destination); o.start(); st.ka = o; actx.resume(); }
      if (!on && st.ka) { st.ka.stop(); st.ka = null; }
    } catch { /* no audio */ }
  }
  document.addEventListener("visibilitychange", () => {
    if (!st.stream) return;
    keepAlive(document.hidden);
    if (document.hidden) { window.cancelAnimationFrame(st.raf); nextFrame(); }
    else { clearTimeout(st.bgT); window.cancelAnimationFrame(st.raf); st.raf = requestAnimationFrame(frame); }
  });
  /* Live forces: time-based low-pass (~0.15 s) per value, on top of the
   * display smoothing, so the force numbers, bars and lamps stop jittering. */
  const ldSm = {}; let ldT = 0;
  function smoothLoads(ld, ts) {
    if (!ld) return ld;
    const k = 1 - Math.exp(-Math.max(1, ts - ldT) / 150); ldT = ts;
    const out = { ...ld };
    for (const key of Object.keys(ld)) {
      const x = ld[key]; if (typeof x !== "number") continue;
      if (!Number.isFinite(x)) { out[key] = x; continue; }
      const p = ldSm[key]; out[key] = ldSm[key] = Number.isFinite(p) ? p + k * (x - p) : x;
    }
    return out;
  }
  /* Cadence and step time from the picture (camera, screen or a loaded video), for run and walk.
   * The height difference between the two ankles repeats once per stride. Its period is read from
   * the autocorrelation of the last 3.5 s (resampled to 30 Hz, lags 0.4-1.6 s), and a step is half
   * a stride. Counting sign changes was tried first and dropped: in a side view the pose model
   * swaps the legs for a few frames now and then, and every swap counted as a step. Nothing is
   * shown below 1.8 s of signal or when the signal is not periodic (r < 0.3). Impact (g) stays
   * with the accelerometer: a picture cannot give it. */
  const cs = { buf: [], at: 0 };
  function camStep(ts, w) {
    const d = w[27].y - w[28].y; if (!Number.isFinite(d)) return;
    if (cs.buf.length && ts < cs.buf[cs.buf.length - 1][0]) { cs.buf.length = 0; cs.at = 0; }   // the video looped or was dragged back
    cs.buf.push([ts, d]); while (cs.buf[0][0] < ts - 3500) cs.buf.shift();
    const t0 = cs.buf[0][0];
    if (ts - cs.at < 250 || ts - t0 < 1800) return;
    cs.at = ts;
    const y = []; let k = 0, mean = 0;
    for (let t = t0; t <= ts; t += 1000 / 30) {
      while (k < cs.buf.length - 2 && cs.buf[k + 1][0] < t) k++;
      const [ta, a] = cs.buf[k], [tb, b] = cs.buf[k + 1], v = tb > ta ? a + (b - a) * Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : a;
      y.push(v); mean += v;
    }
    mean /= y.length; for (let i = 0; i < y.length; i++) y[i] -= mean;
    const corr = (lag) => { let ab = 0, aa = 0, bb = 0; for (let i = 0; i + lag < y.length; i++) { ab += y[i] * y[i + lag]; aa += y[i] * y[i]; bb += y[i + lag] * y[i + lag]; } return ab / Math.sqrt(aa * bb + 1e-9); };
    let best = 0, lag = 0;
    for (let l = 12; l <= 48 && l < y.length / 2; l++) { const r = corr(l); if (r > best) { best = r; lag = l; } }
    if (!lag || best < 0.3) { PH_LIVE.stepTime = PH_LIVE.cadence = NaN; return; }
    const r0 = corr(lag - 1), r1 = corr(lag + 1), den = r0 - 2 * best + r1;
    const fine = lag + (den < 0 ? 0.5 * (r0 - r1) / den : 0);                 // parabola through the peak
    PH_LIVE.stepTime = (fine / 30) * 1000 / 2; PH_LIVE.cadence = 60000 / PH_LIVE.stepTime;
  }
  /* Path drawn on the video, chosen with the "Path" button: off, bar (lifts with a bar only),
   * pelvis (mid-hips), head (nose) or centre of mass. The centre of mass is an image-plane
   * estimate from segment midpoints weighted by typical segment masses (head 8%, trunk 50%,
   * arms 10%, thighs 20%, shanks and feet 12%); it is a guide, not a force-plate COM. */
  const TRAILS = ["off", "bar", "pelvis", "head", "com"];
  const trailOk = (k) => k !== "bar" || !!(MOVES[cfg.move] && MOVES[cfg.move].bar);
  const trailNow = () => { const k = cfg.trail ?? (MOVES[cfg.move] && MOVES[cfg.move].bar ? "bar" : "off"); return trailOk(k) ? k : "off"; };
  function trailPt(k, img, S, bb) {
    const P = (i) => [img[i].x * S.w, img[i].y * S.h], mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (k === "bar") return bb ? bb.raw : null;
    if (k === "head") return P(0);
    const hip = mid(P(23), P(24));
    if (k === "pelvis") return hip;
    const sh = mid(P(11), P(12)), knee = mid(P(25), P(26)), ank = mid(P(27), P(28)), wr = mid(P(15), P(16));
    const parts = [[P(0), 0.08], [mid(sh, hip), 0.5], [mid(sh, wr), 0.1], [mid(hip, knee), 0.2], [mid(knee, ank), 0.12]];
    return [parts.reduce((a, [p, m]) => a + p[0] * m, 0), parts.reduce((a, [p, m]) => a + p[1] * m, 0)];
  }
  function drawTrail(ctx, ts, img, S, bb) {
    const k = trailNow();
    if (k !== st.trailK) { st.trailK = k; barTrail.length = 0; }
    if (k === "off") return;
    const p = trailPt(k, img, S, bb); if (!p || !Number.isFinite(p[0])) return;
    barTrail.push([ts, p]); while (barTrail.length && (barTrail[0][0] < ts - 3000 || barTrail[0][0] > ts)) barTrail.shift();
    ctx.strokeStyle = "rgba(255,213,74,.9)"; ctx.lineWidth = 3; ctx.beginPath();
    barTrail.forEach(([, q], i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.stroke();
    ctx.fillStyle = "#ffd54a"; ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, 7); ctx.fill();
  }
  function renderTrailBtn() {
    const k = trailNow();
    $("bfbTrailBtn").textContent = tr("bfb_trail", { what: tr("bfb_trail_" + k) });
  }
  $("bfbTrailBtn").onclick = () => {
    let i = TRAILS.indexOf(trailNow());
    do { i = (i + 1) % TRAILS.length; } while (!trailOk(TRAILS[i]));
    cfg.trail = TRAILS[i]; save(); renderTrailBtn();
  };
  /* 3D body on the Live feedback picture (build 310): off -> mesh -> points, src/hmr.js as in Record */
  const hmrB = { obj: null, mode: "off", loading: null };
  const hmrBtn = () => { const b = $("bfbHmr"); if (b) b.textContent = tr("bfb_hmr_" + hmrB.mode); };
  const hmrMsg = (s) => { const el = $("bfbHmrMsg"); if (!el) return; el.textContent = s || ""; el.classList.toggle("hidden", !s); };
  if ($("bfbHmr")) {
    hmrBtn();
    $("bfbHmr").onclick = async () => {
      hmrB.mode = { off: "mesh", mesh: "points", points: "off" }[hmrB.mode]; hmrBtn();
      if (hmrB.mode !== "off" && !hmrB.obj) {
        hmrMsg(tr("hmr_loading", { p: 0 }));
        hmrB.loading = hmrB.loading || import("./hmr.js").then((m) => m.createHMR($("bfbStage"), { onStatus(s, x) {
          if (s === "loading") hmrMsg(tr("hmr_loading", { p: Math.round(x * 100) }));
          else if (s === "ready") { hmrMsg(tr(x === "webgpu" ? "hmr_readyGpu" : "hmr_readyCpu")); setTimeout(() => hmrMsg(""), 4000); }
          else if (s === "error") hmrMsg(tr("hmr_err", { msg: String(x).slice(0, 120) }));
        } }));
        try { hmrB.obj = await hmrB.loading; } catch (e) { hmrMsg(tr("hmr_err", { msg: e.message })); hmrB.mode = "off"; hmrBtn(); return; }
      }
      if (!hmrB.obj) return;
      if (hmrB.mode !== "off") hmrB.obj.setMode(hmrB.mode);
      hmrB.obj.setOn(hmrB.mode !== "off");
      if (hmrB.mode === "off") hmrMsg("");
    };
  }
  function frame() {
    nextFrame();
    const v = $("bfbVideo"); if (!st.lm || v.readyState < 2) return;
    if (st.stream && st.stream.file) {
      seekShow();
      /* Paused on the same frame: nothing new to read. Re-reading it gave jittering values, plot
       * lines and even counted reps while nothing moved (Bas, 2026-12-06). A scrub is one new frame. */
      if (v.paused && v.currentTime === st.lastVt) return;
      st.lastVt = v.currentTime;
    } else st.lastVt = NaN;
    let ts = performance.now(); if (ts <= st.lastTs) ts = st.lastTs + 1; st.lastTs = ts;
    const cv = $("bfbCanvas"), ctx = cv.getContext("2d");
    if (st.picking) {               // choosing the area: show the drag rectangle, no tracking
      cv.width = v.videoWidth; cv.height = v.videoHeight; ctx.clearRect(0, 0, cv.width, cv.height);
      if (drag) {
        const [x0, y0] = drag.a, [x1, y1] = drag.b;
        ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(0, 0, cv.width, cv.height);
        ctx.clearRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
        ctx.strokeStyle = "#ffd54a"; ctx.lineWidth = 4; ctx.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      }
      return;
    }
    const S = source(v);
    const r = st.lm.detectForVideo(S.el, ts);
    if (hmrB.obj) hmrB.obj.push(S.el, r.landmarks && r.landmarks[0], false, S.w, S.h);   // 3D body (build 310); the page mirrors the canvases
    cv.width = S.w; cv.height = S.h;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const img = r.landmarks && r.landmarks[0], w0 = r.worldLandmarks && r.worldLandmarks[0];
    if (w0 && scaleRun) scaleRun.frames.push(measureSegs(w0));
    const w = w0 && cfg.useScale && cfg.scale ? constrainSegs(w0, cfg.scale) : w0;   // personal bone lengths
    const m = METRICS[cfg.metric];
    if (!img || !w) { if (!m.ev) { $("bfbValue").textContent = "–"; if (st.active) send(false); } return; }
    ctx.lineWidth = 4; ctx.strokeStyle = "rgba(80,200,170,.9)";
    for (const [a, b] of SKEL) { ctx.beginPath(); ctx.moveTo(img[a].x * cv.width, img[a].y * cv.height); ctx.lineTo(img[b].x * cv.width, img[b].y * cv.height); ctx.stroke(); }
    /* Head and neck: shoulder centre -> neck -> ear centre (what "head
     * forward" measures), ear centre -> nose (what "head nod" measures),
     * plus ear-ear, eye-eye and mouth so the head's tilt is visible. */
    const P = (p) => [p.x * cv.width, p.y * cv.height];
    const line = (p, q) => { ctx.beginPath(); ctx.moveTo(...P(p)); ctx.lineTo(...P(q)); ctx.stroke(); };
    const shM = midp(img[11], img[12]), earM = midp(img[7], img[8]), mouthM = midp(img[9], img[10]);
    const neckM = { x: (shM.x * 2 + earM.x) / 3, y: (shM.y * 2 + earM.y) / 3, z: 0 };
    line(shM, neckM); line(neckM, earM); line(earM, img[0]);
    line(img[7], img[8]); line(img[2], img[5]); line(img[9], img[10]); line(img[0], mouthM);
    ctx.fillStyle = "rgba(255,213,74,.95)";
    for (const p of [shM, neckM, earM, img[0], img[7], img[8]]) { const [x, y] = P(p); ctx.beginPath(); ctx.arc(x, y, 5, 0, 2 * Math.PI); ctx.fill(); }
    // Head pose from the face model, only while a head metric is chosen.
    let head = null;
    if (m.face || cfg.move === "neck") {
      if (!st.face && !st.faceLoading) {
        st.faceLoading = true; $("bfbCamNote").textContent = tr("bfb_faceLoading");
        makeFace().then((f) => { st.face = f; $("bfbCamNote").textContent = ""; })
          .catch(() => { $("bfbCamNote").textContent = tr("bfb_faceFail"); });
      }
      if (st.face) {
        const fr = st.face.detectForVideo(S.el, ts);
        const fm = fr.facialTransformationMatrixes && fr.facialTransformationMatrixes[0];
        const fl = fr.faceLandmarks && fr.faceLandmarks[0];
        if (fm) head = headPose(fm.data);
        if (fl) {   // head axes: forehead-chin and cheek-cheek
          ctx.strokeStyle = "rgba(255,213,74,.95)"; ctx.lineWidth = 3;
          line(fl[10], fl[152]); line(fl[234], fl[454]); line(fl[168], fl[1]);
          ctx.strokeStyle = "rgba(80,200,170,.9)"; ctx.lineWidth = 4;
        }
      }
    }
    detect(ts, img, w);
    // a loaded video is timed by its own clock, so a slow computer or slowed playback cannot stretch the steps
    if (cfg.move === "run" || cfg.move === "walk") camStep(st.stream && st.stream.file ? v.currentTime * 1000 : ts, w);
    ASPECT = (S.w / S.h) || ASPECT;
    // "Zero" removes camera tilt / posture offset, per side for paired metrics.
    let ld = null;
    const mv = MOVES[cfg.move] || MOVES.free;
    if (m.load || (cfg.move !== "free" && mv.metrics.some((k) => METRICS[k].load))) {
      if (!loadEst.ready()) loadEst.load().then(() => { $("bfbCamNote").textContent = ""; })
        .catch(() => { $("bfbCamNote").textContent = tr("bfb_loadFail"); });
      ld = loadEst.push(ts, w, cfg.mass || 75, loadOf(cfg.move), cfg.height || 1.75, wtOf(cfg.move));
      ld = smoothLoads(ld, ts);
      if (!ld) $("bfbCamNote").textContent = tr("bfb_loadLoading");
    }
    let bb = null;
    if (mv.bar) {
      bb = barT.step(ts, img, S.w, S.h, mv.bar, cfg.height || 1.75, Math.max(knee(w, 0), knee(w, 1)), loadOf(cfg.move));
      bpPush(ts, bb);
      if (!bb) $("bfbCamNote").textContent = tr("bfb_barScale");
    }
    drawTrail(ctx, ts, img, S, bb);
    EXT.t = ts / 1000;                      // arm moments use the movement's accelerations
    const val = (k) => METRICS[k].f(w, img, head, ld, bb) - ((cfg.zero && cfg.zero[k]) || 0);
    const o = recordFrame(ts, val, mv, w) || {};
    { const kn = [val("kneeFlexL"), val("kneeFlexR")].filter(Number.isFinite);           // for the knee-angle band
      st.kneeNow = kn.length ? Math.max(...kn.map(Math.abs)) : NaN;
      if (Number.isFinite(st.kneeNow)) st.kneeMax = Number.isFinite(st.kneeMax) ? Math.max(st.kneeMax, st.kneeNow) : st.kneeNow; }
    if (m.ev) return;                       // event metrics update on their own
    const sm = (prev, x) => (Number.isFinite(x) ? (Number.isFinite(prev) ? prev + 0.35 * (x - prev) : x) : NaN);
    let shown;
    if (m.pair) {
      emaL = sm(emaL, val(m.pair[0])); emaR = sm(emaR, val(m.pair[1]));
      const tL = trk() === "R" ? NaN : emaL, tR = trk() === "L" ? NaN : emaR;   // the tracked side(s) only
      showBar(tL, "L"); showBar(tR, "R");
      hist.push({ t: ts, a: tL, b: tR, o, kn: st.kneeNow });
      const both = [tL, tR].filter(Number.isFinite); if (!both.length) { plot(ts); return; }
      ema = cfg.dir === "above" ? Math.max(...both) : Math.min(...both);   // either side crossing counts
      shown = [trk() !== "R" ? `L ${Number.isFinite(emaL) ? fmt(emaL) : "–"}` : "", trk() !== "L" ? `R ${Number.isFinite(emaR) ? fmt(emaR) : "–"}` : ""].filter(Boolean).join("  ");
    } else {
      ema = sm(ema, val(cfg.metric));
      if (!Number.isFinite(ema)) { plot(ts); return; }
      showBar(ema); hist.push({ t: ts, a: ema, b: NaN, o });
      shown = fmt(ema);
    }
    plot(ts);
    st.value = ema; st.valL = emaL; st.valR = emaR;
    $("bfbValue").textContent = shown;
    // Hysteresis: switch on past thr, off only once back by `hyst`.
    const sts = lampStates(ema, val), lv = sts.filter(Boolean).length, top = sts.lastIndexOf(true);
    if (top + 1 > (st.repTop || 0)) st.repTop = top + 1;   // highest lamp lit during the current rep (for the trials table colour)
    if (lv > lastLv && cfg.sound !== "off") tone([880, 1047, 1319][lv - 1], 140);   // higher pitch per lamp
    lastLv = lv; on = lv > 0;
    $("bfbValue").classList.toggle("hit", on);
    $("bfbValue").style.color = on ? LVCOL[top] : "";
    showLamps(sts);
    overSince = on;
    if (st.active) sendLamps(sts);
  }
  /* Belt and braces: while active, re-send the lamp state every 500 ms, so a
   * byte lost to a board reset or a busy port corrects itself. Not logged. */
  setInterval(() => {
    if (!st.active || !st.writer) return;
    if (st.ver >= 5 && st.lamps) { const P = cfg.pins || [13, 12, 11]; for (let i = 0; i < 3; i++) if (P[i]) writeLine(`T${P[i]}:${st.lamps[i] ? 1 : 0}`, true); return; }
    if (st.lit == null) return;
    st.writer.write(new TextEncoder().encode(lvMsg(st.lit) + "\n")).catch(() => {});
  }, 500);
  $("bfbCamBtn").onclick = async () => {
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch { /* no audio */ }
    if (isPhone()) { if (st.motionStop) { stopPhone(); renderSrc(); } else await startPhone(); return; }
    if (st.stream) { stopCam(); renderSrc(); return; }
    if (isFile() && !st.fileUrl) { $("bfbFile").click(); return; }
    $("bfbCamNote").textContent = tr("bfb_loadingModel");
    if (!st.lm) { st.lm = await getLandmarker(); if (!st.lm) { $("bfbCamNote").textContent = tr("bfb_modelFail"); return; } }
    if (!(await startCam())) return;
    $("bfbCamNote").textContent = isScreen() ? tr("bfb_scrHint") : "";
    renderSrc();
    frame();
  };
  /* Zero: the current reading becomes 0 for this metric. The camera's own
   * tilt shows up directly in trunk lean (a webcam on a monitor looks down
   * ~10-20 deg), so stand in your neutral posture and press it once. */
  $("bfbZero").onclick = () => {
    const m = METRICS[cfg.metric]; if (m.ev || !Number.isFinite(st.value)) return;
    const z = { ...(cfg.zero || {}) };
    const add = (k, v) => { if (Number.isFinite(v)) z[k] = (z[k] || 0) + v; };
    if (m.pair) { add(m.pair[0], st.valL); add(m.pair[1], st.valR); } else add(cfg.metric, st.value);
    cfg.zero = z; ema = emaL = emaR = NaN; save();
    $("bfbZeroNote").textContent = tr("bfb_zeroed", { v: (z[m.pair ? m.pair[0] : cfg.metric] || 0).toFixed(0) });
  };
  $("bfbZeroReset").onclick = () => {
    const m = METRICS[cfg.metric];
    if (cfg.zero) for (const k of m.pair || [cfg.metric]) delete cfg.zero[k];
    ema = emaL = emaR = NaN; save(); $("bfbZeroNote").textContent = "";
  };
  $("bfbActivate").onclick = () => {
    st.active = !st.active;
    if (st.active) { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch { /* no audio */ } overSince = false; }
    if (st.active && !METRICS[cfg.metric].ev) send(on, true);   // tell the board the state right now
    $("bfbActivate").textContent = tr(st.active ? "bfb_deactivate" : "bfb_activate");
    $("bfbActivate").classList.toggle("danger", st.active);
    if (!st.active) send(false, true);
  };

  /* The chips remove a line; the drop-down adds one. */
  $("bfbPlotPick").addEventListener("click", (e) => {
    const b = e.target.closest("[data-extra]"); if (!b) return;
    cfg.extra = (cfg.extra || []).filter((x) => x !== b.dataset.extra);
    save(); renderPick();
  });
  $("bfbPlotPick").addEventListener("change", (e) => {
    if (e.target.id !== "bfbPlotMore") return;
    const k = e.target.value;
    e.target.value = "";
    if (!k || !METRICS[k] || (cfg.extra || []).includes(k)) return;
    const lines = nMain() + extraCols().length + (METRICS[k].pair ? 2 : 1);
    if (lines > MAXLINES) { $("bfbCamNote").textContent = tr("bfb_plotMax", { n: MAXLINES }); return; }
    cfg.extra = [...(cfg.extra || []), k];
    save(); renderPick();
  });

  /* ---------- session: cycles, tables, export ----------
   * Every frame the live metrics of the chosen movement are recorded
   * (rec.samples). A CYCLE is found on the movement's main metric: it starts
   * when the value leaves its resting baseline by more than `exc` and ends
   * when it is back within 30% of the excursion; each cycle adds one row to
   * that movement's table with the peak of every metric (left / right).
   * Jumps and shots add one row per event from the event detectors. One table
   * per movement, rows keep adding, like the recorder's session. */
  const rec = { t0: null, samples: [], rows: {}, cyc: null, acc: [], steps: [], jumps: [] };   // acc/steps: phone accelerometer mode
    const EXC = { "°": 15, BW: 0.5, cm: 5, ms: 100, "m/s": 0.3, W: 200 };
  const mainKey = (mv) => (cfg.move === "free" ? cfg.metric : mv.def);
  const liveKeys = (mv) => (cfg.src === "phone" ? PHONE_KEYS : cfg.move === "free" ? [cfg.metric, ...(cfg.extra || []).filter((k) => MOVES.free.metrics.includes(k))] : mv.metrics).filter((k) => METRICS[k] && !METRICS[k].ev);
  function readAll(val, keys) {
    const o = {};
    for (const k of keys) {
      const mm = METRICS[k];
      if (mm.pair) { o[k + "_L"] = val(mm.pair[0]); o[k + "_R"] = val(mm.pair[1]); } else o[k] = val(k);
    }
    return o;
  }
  function recordFrame(ts, val, mv, w) {
    if (rec.t0 == null) rec.t0 = ts;
    const keys = liveKeys(mv); if (!keys.length) return {};
    const o = readAll(val, keys);
    // _c: the frame's model coordinates (liveCoords), for the rep report's
    // stick figures and contact-force dials. Not exported as columns.
    if (rec.samples.length < 200000) rec.samples.push({ t: (ts - rec.t0) / 1000, move: cfg.move, ...o, _c: w ? liveCoords(w) : null });
    // main signal: the side further from rest (either side counts)
    const mk = mainKey(mv), mm = METRICS[mk];
    if (!mm || mm.ev || EVENT_MOVES.has(cfg.move) || WHOLE_TRIAL_MOVES.has(cfg.move)) return o;
    const xs = mm.pair ? [o[mk + "_L"], o[mk + "_R"]].filter(Number.isFinite) : [o[mk]].filter(Number.isFinite);
    if (!xs.length) return o;
    let c = rec.cyc;
    if (!c || c.move !== cfg.move || c.key !== mk) c = rec.cyc = { move: cfg.move, key: mk, b: NaN, inC: false, frames: [], quiet: 0 };
    const x = Number.isFinite(c.b) ? xs.reduce((a, v) => (Math.abs(v - c.b) > Math.abs(a - c.b) ? v : a), xs[0]) : xs[0];
    const E = EXC[mm.unit] ?? 15;
    if (!c.inC) {
      c.b = Number.isFinite(c.b) ? c.b + 0.05 * (x - c.b) : x;
      if (Math.abs(x - c.b) > E) { c.inC = true; c.start = ts; c.peak = 0; c.frames = []; c.i0 = Math.max(0, rec.samples.length - 6); }
    }
    if (c.inC) {
      c.frames.push(o); c.peak = Math.max(c.peak, Math.abs(x - c.b));
      if (Math.abs(x - c.b) < 0.3 * c.peak) c.quiet++; else c.quiet = 0;
      if (c.quiet >= 3 || ts - c.start > 15000) {
        const dur = (ts - c.start) / 1000; c.inC = false;
        if (dur > 0.4 && dur < 15) { addCycleRow(mv, c, dur, (c.start - rec.t0) / 1000); if (mv.bar) bpRep(c.start); }
      }
    }
    return o;
  }
  /* Extreme of a column over the cycle: whichever of max/min lies further from the first frame. */
  function extreme(frames, col) {
    const v = frames.map((f) => f[col]).filter(Number.isFinite); if (!v.length) return NaN;
    const a = Math.max(...v), b = Math.min(...v);
    return Math.abs(a - v[0]) >= Math.abs(b - v[0]) ? a : b;
  }
  function addCycleRow(mv, c, dur, t) {
    const row = { t, dur, i0: c.i0, i1: rec.samples.length };
    for (const k of liveKeys(mv)) {
      const mm = METRICS[k];
      if (mm.pair) { row[k + "_L"] = extreme(c.frames, k + "_L"); row[k + "_R"] = extreme(c.frames, k + "_R"); }
      else row[k] = extreme(c.frames, k);
    }
    /* Bar per rep: vertical range, largest drift from mid-foot, peak and mean
     * concentric (upward) velocity, peak power; and the path itself for the report. */
    if (MOVES[cfg.move] && MOVES[cfg.move].bar) {
      const ys = c.frames.map((f) => f.barY).filter(Number.isFinite), xs = c.frames.map((f) => f.barX).filter(Number.isFinite);
      const up = c.frames.map((f) => f.barVel).filter((v) => Number.isFinite(v) && v > 0.05);
      if (ys.length) row.barRange = Math.max(...ys) - Math.min(...ys);
      if (xs.length) row.barDrift = xs.reduce((a, v) => (Math.abs(v) > Math.abs(a) ? v : a), 0);
      if (up.length) { row.barVpk = Math.max(...up); row.barVmean = up.reduce((a, v) => a + v, 0) / up.length; }
      const pw = c.frames.map((f) => f.barPow).filter(Number.isFinite); if (pw.length) row.barPpk = Math.max(...pw);
      row.load = loadOf(c.move || cfg.move);
      delete row.barY; delete row.barX; delete row.barVel; delete row.barPow;
    }
    const p = METRICS[c.key];
    const main = p.pair ? [row[c.key + "_L"], row[c.key + "_R"]].filter(Number.isFinite) : [row[c.key]];
    row.hit = main.some((v) => meets(v));
    litRep(row);
    // highest lamp this rep reached (0 = none): the quick table colours the rep with it
    /* The rep's colour = the highest lamp that actually lit during it (what the
     * person saw), not a count of thresholds passed: a count gave the wrong
     * colour when a threshold is off, on another metric, or out of order. */
    row.lv = st.repTop || 0; st.repTop = 0;
    pushRow(cfg.move, row);
  }
  function recordEvent(vals) {
    const mv = MOVES[cfg.move]; if (!mv) return;
    const keys = mv.metrics.filter((k) => METRICS[k].ev && k in vals); if (!keys.length) return;
    const row = { t: rec.t0 == null ? 0 : (performance.now() - rec.t0) / 1000, ev: true };
    for (const k of keys) row[k] = vals[k];
    row.hit = null;
    pushRow(cfg.move, row);
  }
  /* Rep report: everything recorded for one row, in a window, while the
   * session keeps recording underneath. Cycle rows have their sample range;
   * a jump / shot shows the 2.5 s before and 1 s after it. */
  /* Rep report, in the recorder's format: the joint-load figure (stick
   * figures at the rep's key instants, vertical GRF, polar contact-force
   * dials; jointload.js, sagittal / frontal, left / right), then one line
   * plot with a menu of every variable, over 0-100 % of the rep. Above it,
   * the rep's values with left and right side by side; a pair whose sides
   * differ by more than 15 % is marked orange. Recording carries on. */
  const SIDE_L = "#2f9e5f", SIDE_R = "#d1493f", ASYM = 0.15;
  const RECORDER_ACT = { squat: "squat", slsquat: "slsquat", cmj: "cmj", sj: "sj", shot: "jumpshot" };
  async function openRep(move, idx) {
    const row = rec.rows[move][idx]; if (!row) return;
    // a jump found by the phone: the |a| trace from 1.5 s before take-off to 0.8 s after landing
    const smp = row.pushG !== undefined ? rec.acc.filter((x) => x.t > row.t - row.flightTime / 1000 - 1.5 && x.t < row.t + 0.8).map((x) => ({ t: x.t, accMag: x.a, _c: true }))
      : (row.i0 != null ? rec.samples.slice(row.i0, row.i1 + 1)
      : rec.samples.filter((x) => x.t > row.t - 2.5 && x.t < row.t + 1 && x.move === move)).filter((x) => x._c);
    const cols = columns(move), u = (k) => METRICS[k].unit;
    const asym = (l, r) => Number.isFinite(l) && Number.isFinite(r) && Math.max(Math.abs(l), Math.abs(r)) > 1e-6
      && Math.abs(l - r) / Math.max(Math.abs(l), Math.abs(r)) > ASYM;
    const phoneJump = row.pushG !== undefined;
    const valRows = (phoneJump ? [] : cols).map((k) => {
      const m = METRICS[k];
      if (!m.pair) return `<tr data-k="${k}"><td>${esc(short(k))}</td><td colspan="3" class="num">${cell(row[k], u(k))} ${esc(u(k))}</td></tr>`;
      const l = row[k + "_L"], r = row[k + "_R"], bad = asym(l, r);
      const d = Number.isFinite(l) && Number.isFinite(r) && Math.max(Math.abs(l), Math.abs(r)) > 1e-6
        ? ((l - r) / Math.max(Math.abs(l), Math.abs(r)) * 100).toFixed(0) + " %" : "–";
      return `<tr class="${bad ? "asym" : ""}"><td>${esc(short(k))} <small>(${esc(u(k))})</small></td>
        <td class="num">${cell(l, u(k))}</td><td class="num">${cell(r, u(k))}</td><td class="num">${d}</td></tr>`;
    }).join("");
    const repVals = Object.keys(REPCOLS).filter((k) => k in row).map((k) =>
      `<tr data-k="${k}"><td>${esc(tr(REPCOLS[k][0]))} <small>(${REPCOLS[k][1]})</small></td><td colspan="3" class="num">${repCell(k, row[k])}</td></tr>`).join("");
    const evVals = Object.keys(row).filter((k) => METRICS[k] && METRICS[k].ev).map((k) =>
      `<tr data-k="${k}"><td>${esc(short(k))} <small>(${esc(u(k))})</small></td><td colspan="3" class="num">${cell(row[k], u(k))}</td></tr>`).join("");
    // every variable recorded in this rep, for the line plot's menu
    const vars = [...new Set(Object.keys(smp[0] || {}).filter((c) => !["t", "move", "_c"].includes(c)).map((c) => c.replace(/_[LR]$/, "")))]
      .filter((k) => METRICS[k]);
    const dlg = document.createElement("dialog"); dlg.className = "bfbRep";
    const nRows = rec.rows[move].length;
    dlg.innerHTML = `<div class="lmHead"><b>${esc(tr(MOVES[move].label))} · ${esc(tr("bfb_rep"))} ${idx + 1} / ${nRows}</b>
        <span class="bfbRepNav"><button type="button" class="ghost" data-repnav="-1"${idx ? "" : " disabled"} aria-label="${esc(tr("bfb_repPrev"))}" title="${esc(tr("bfb_repPrev"))}">‹</button><button type="button" class="ghost" data-repnav="1"${idx < nRows - 1 ? "" : " disabled"} aria-label="${esc(tr("bfb_repNext"))}" title="${esc(tr("bfb_repNext"))}">›</button>
        <button type="button" class="ghost lmX" aria-label="Close">✕</button></span></div>
      <p class="note">t = ${row.t.toFixed(1)} s${row.dur != null ? ` · ${esc(tr("bfb_dur"))} ${row.dur.toFixed(1)}` : ""}${row.hit ? " · ✓" : ""}</p>
      <table class="bfbRepVals"><thead><tr><th></th><th class="num"><i class="swatch" style="background:${SIDE_L}"></i>${esc(tr("leftShort"))}</th>
        <th class="num"><i class="swatch" style="background:${SIDE_R}"></i>${esc(tr("rightShort"))}</th><th class="num">L−R</th></tr></thead>
        <tbody>${repVals}${evVals}${valRows}</tbody></table>
      <p class="note">${esc(tr("bfb_asymNote"))}</p>
      <div class="bfbJL"></div>
      ${smp.some((x) => Number.isFinite(x.barY)) ? `<div class="note">${esc(tr("bfb_barPath"))}</div><canvas class="bfbPath" width="300" height="300"></canvas>` : ""}
      <div class="row bfbRow"><label><span data-i18n="bfb_repVar">${esc(tr("bfb_repVar"))}</span><select class="bfbRepSel">${vars.map((k) =>
        `<option value="${k}"${k === (vars.includes(cfg.metric) ? cfg.metric : vars[0]) ? " selected" : ""}>${esc(short(k))} (${esc(u(k))})</option>`).join("")}</select></label></div>
      <div class="row bfbRow"><label><span>${esc(tr("bfb_repCmp"))}</span><select class="bfbRepCmp"><option value="">${esc(tr("bfb_repCmpNone"))}</option>${nRows > 1 ? `<option value="avg">${esc(tr("bfb_repCmpAvg", { n: nRows }))}</option>` : ""}${rec.rows[move].map((_, i) => i === idx ? "" : `<option value="${i}">${esc(tr("bfb_rep"))} ${i + 1}</option>`).join("")}</select></label></div>
      <canvas class="bfbRepPlot" height="220"></canvas>`;
    document.body.appendChild(dlg);
    dlg.querySelector(".lmX").onclick = () => dlg.close();
    for (const b of dlg.querySelectorAll("[data-repnav]")) b.onclick = () => { const j = idx + +b.dataset.repnav; dlg.close(); openRep(move, j); };
    dlg.addEventListener("keydown", (e) => { if (e.target.tagName === "SELECT") return;
      if (e.key === "ArrowLeft" && idx > 0) { dlg.close(); openRep(move, idx - 1); }
      if (e.key === "ArrowRight" && idx < nRows - 1) { dlg.close(); openRep(move, idx + 1); } });
    /* Samples of another rep (same selection rule as this one), for the comparison line. */
    const repSmp = (rw) => (rw.i0 != null ? rec.samples.slice(rw.i0, rw.i1 + 1)
      : rec.samples.filter((x) => x.t > rw.t - 2.5 && x.t < rw.t + 1 && x.move === move)).filter((x) => x._c);
    /* A series on 0..100 % of the rep, 101 points (linear interpolation). */
    const norm = (sm, col) => { const out = new Array(101).fill(NaN); if (sm.length < 2) return out;
      const t0 = sm[0].t, T = sm[sm.length - 1].t - t0 || 1;
      for (let p = 0, j = 0; p <= 100; p++) { const t = t0 + T * p / 100; while (j < sm.length - 2 && sm[j + 1].t < t) j++;
        const a = sm[j], b = sm[j + 1], va = a[col], vb = b[col]; if (!Number.isFinite(va) || !Number.isFinite(vb)) continue;
        const f = (t - a.t) / ((b.t - a.t) || 1); out[p] = va + (vb - va) * Math.max(0, Math.min(1, f)); }
      return out; };
    const cmpSeries = (col) => { const v = dlg.querySelector(".bfbRepCmp")?.value; if (!v) return null;
      if (v === "avg") { const all = rec.rows[move].map((rw) => norm(repSmp(rw), col));
        return all[0].map((_, p) => { const xs = all.map((a) => a[p]).filter(Number.isFinite); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN; }); }
      return norm(repSmp(rec.rows[move][+v]), col); };
    dlg.addEventListener("close", () => dlg.remove());
    dlg.showModal();
    const css = getComputedStyle(document.documentElement);
    const ink = css.getPropertyValue("--muted").trim() || "#999";

    /* line plot, % of the rep */
    const drawLine = () => {
      const k = dlg.querySelector(".bfbRepSel").value, cv = dlg.querySelector(".bfbRepPlot");
      if (!METRICS[k]) return;
      const W = cv.clientWidth || 600, H = 220, dpr = window.devicePixelRatio || 1;
      cv.width = W * dpr; cv.height = H * dpr; const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const ser = METRICS[k].pair ? [[k + "_L", SIDE_L, tr("leftShort")], [k + "_R", SIDE_R, tr("rightShort")]] : [[k, SIDE_R, ""]];
      const cmp = ser.map(([col]) => cmpSeries(col));
      const all = [...smp.flatMap((x) => ser.map(([col]) => x[col])), ...cmp.flatMap((a) => a || [])].filter(Number.isFinite);
      if (!all.length || smp.length < 2) return;
      let lo = Math.min(...all), hi = Math.max(...all);
      if (k === cfg.metric) { lo = Math.min(lo, cfg.thr); hi = Math.max(hi, cfg.thr); }
      const pd = (hi - lo) * 0.1 || 1; lo -= pd; hi += pd;
      const t0 = smp[0].t, t1 = smp[smp.length - 1].t;
      const X = (t) => 40 + ((t - t0) / (t1 - t0 || 1)) * (W - 50), Y = (v) => 10 + (1 - (v - lo) / (hi - lo)) * (H - 34);
      c.font = "11px system-ui, sans-serif"; c.fillStyle = ink; c.strokeStyle = ink; c.globalAlpha = 0.3;
      for (const f of [0, 0.25, 0.5, 0.75, 1]) { const y = 10 + f * (H - 34); c.beginPath(); c.moveTo(40, y); c.lineTo(W - 10, y); c.stroke(); }
      c.globalAlpha = 1;
      for (const f of [0, 0.5, 1]) { const v = hi - f * (hi - lo); c.fillText(v.toFixed(u(k) === "BW" || u(k) === "m/s" ? 1 : 0), 2, 14 + f * (H - 34)); }
      for (const p of [0, 25, 50, 75, 100]) c.fillText(p + " %", 40 + (p / 100) * (W - 50) - (p === 100 ? 26 : 0), H - 4);
      if (k === cfg.metric) { c.setLineDash([6, 4]); c.strokeStyle = "#ffd54a"; c.beginPath(); c.moveTo(40, Y(cfg.thr)); c.lineTo(W - 10, Y(cfg.thr)); c.stroke(); c.setLineDash([]); }
      for (const [col, color] of ser) {
        c.strokeStyle = color; c.lineWidth = 2.2; c.beginPath(); let pen = false;
        for (const x of smp) { const v = x[col]; if (!Number.isFinite(v)) { pen = false; continue; } pen ? c.lineTo(X(x.t), Y(v)) : c.moveTo(X(x.t), Y(v)); pen = true; }
        c.stroke();
      }
      ser.forEach(([, color], si) => { const a = cmp[si]; if (!a) return;
        c.strokeStyle = color; c.globalAlpha = 0.6; c.lineWidth = 1.8; c.setLineDash([5, 4]); c.beginPath(); let pen = false;
        a.forEach((v, p) => { if (!Number.isFinite(v)) { pen = false; return; } const x = 40 + (p / 100) * (W - 50); pen ? c.lineTo(x, Y(v)) : c.moveTo(x, Y(v)); pen = true; });
        c.stroke(); c.setLineDash([]); c.globalAlpha = 1; });
      c.textAlign = "right"; let lx = W - 10;
      for (const [, color, name] of ser.slice().reverse()) if (name) { c.fillStyle = color; c.fillText(name, lx, 12); lx -= c.measureText(name).width + 10; }
      c.textAlign = "left";
    };
    dlg.querySelector(".bfbRepSel").onchange = drawLine;
    dlg.querySelector(".bfbRepCmp").onchange = () => { drawLine(); fillCmpCol(); };
    /* Values table: a column for the compared rep (or the mean of all reps). */
    const fillCmpCol = () => {
      const v = dlg.querySelector(".bfbRepCmp").value, tb = dlg.querySelector(".bfbRepVals");
      tb.querySelectorAll(".cmpCell").forEach((e) => e.remove());
      if (!v) return;
      const rows = v === "avg" ? rec.rows[move] : [rec.rows[move][+v]];
      const mean = (k) => { const xs = rows.map((rw) => rw[k]).filter(Number.isFinite); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN; };
      const th = document.createElement("th"); th.className = "num cmpCell"; th.textContent = v === "avg" ? tr("bfb_repMean") : tr("bfb_rep") + " " + (+v + 1);
      tb.querySelector("thead tr").appendChild(th);
      for (const tr_ of tb.querySelectorAll("tbody tr[data-k]")) { const td = document.createElement("td"); td.className = "num cmpCell";
        const k = tr_.dataset.k; td.textContent = METRICS[k] ? cell(mean(k), u(k)) : repCell(k, mean(k)); tr_.appendChild(td); }
    };
    drawLine();

    /* bar path */
    const pc = dlg.querySelector("canvas.bfbPath");
    if (pc) {
      const pts = smp.filter((x) => Number.isFinite(x.barY) && Number.isFinite(x.barX)), c = pc.getContext("2d");
      if (pts.length) {
        const ys = pts.map((q) => q.barY), xs = pts.map((q) => q.barX);
        const span = Math.max(20, Math.max(...ys) - Math.min(...ys), 2 * Math.max(10, ...xs.map(Math.abs))) * 1.15;
        const cy = (Math.max(...ys) + Math.min(...ys)) / 2, S = 280 / span, X = (x) => 150 + x * S, Y = (y) => 150 - (y - cy) * S;
        c.strokeStyle = ink; c.setLineDash([4, 3]); c.beginPath(); c.moveTo(150, 4); c.lineTo(150, 296); c.stroke(); c.setLineDash([]);
        c.fillStyle = ink; c.font = "10px system-ui, sans-serif"; c.fillText(tr("bfb_midfoot"), 154, 292);
        c.strokeStyle = "#ffd54a"; c.lineWidth = 3; c.beginPath();
        pts.forEach((q, i) => (i ? c.lineTo(X(q.barX), Y(q.barY)) : c.moveTo(X(q.barX), Y(q.barY)))); c.stroke();
        c.fillStyle = SIDE_L; c.beginPath(); c.arc(X(pts[0].barX), Y(pts[0].barY), 5, 0, 7); c.fill();
      }
    }

    /* joint-load figure: the surrogate re-run over the whole rep (loads,
     * vectors and magnitudes), drawn by the recorder's jointLoadSVG. */
    const box = dlg.querySelector(".bfbJL");
    if (smp.length < 6 || phoneJump) { box.innerHTML = ""; return; }
    box.innerHTML = `<p class="note">${esc(tr("bfb_loadLoading"))}</p>`;
    let model;
    try { model = await loadEst.load(); } catch { box.innerHTML = `<p class="note">${esc(tr("bfb_loadFail"))}</p>`; return; }
    const coords = {}; for (const key of Object.keys(smp[0]._c)) coords[key] = smp.map((x) => x._c[key]);
    const times = smp.map((x) => x.t - smp[0].t);
    const body = cfg.mass || 75, ext = loadOf(move);
    const out = predictForces(model, coords, smp.length, { massKg: body + ext, heightM: cfg.height || 1.75, times });
    const repObj = { coords, times, loads: out.loads, loadNames: out.loadNames, jrf: out.jrf, jrfNames: out.jrfNames };
    let plane = "sagittal", side = "r";
    const act = RECORDER_ACT[move] || "squat";
    const paint = () => {
      const fig = repObj.loads ? jointLoadSVG(repObj, { plane, side, activity: act,
        spec: move === "cmj" || move === "sj" ? { jump: true } : move === "shot" ? { shot: true } : {},
        massKg: body, externalKg: ext, heightM: cfg.height || 1.75, colors: { l: SIDE_L, r: SIDE_R }, tr }) : null;
      if (!fig) { box.innerHTML = ""; return; }
      const b = (grp, v, label, col) => `<label class="${(grp === "plane" ? plane : side) === v ? "on" : ""}"><input type="radio" name="bjl_${grp}" value="${v}"${
        (grp === "plane" ? plane : side) === v ? " checked" : ""}>${col ? `<i class="swatch" style="background:${col};margin:0"></i>` : ""}${esc(label)}</label>`;
      const pk = Object.entries(fig.peaks).map(([j, v]) => `${tr("jl_" + j)} ${v.toFixed(1)}`).join(" · ");
      box.innerHTML = `<h3 style="margin:10px 0 4px">${esc(tr("jlTitle"))}</h3>
        <div class="jmpick">${b("plane", "sagittal", tr("jlViewSagittal"))}${b("plane", "frontal", tr("jlViewFrontal"))}
          <span style="flex:0 0 8px"></span>${b("side", "l", tr("leftShort"), SIDE_L)}${b("side", "r", tr("rightShort"), SIDE_R)}</div>
        ${fig.svg}<p class="jmpeaks">${esc(tr("jlPeaks", { peaks: pk }))}</p>
        <p class="note">${esc(tr("jlNote"))} ${esc(tr("jlNoteGrfModel"))}${plane === "frontal" ? " " + esc(tr("jlNoteFrontal")) : ""}${ext ? " " + esc(tr("bfb_loadNote")) : ""}</p>`;
      for (const inp of box.querySelectorAll("input[type=radio]")) inp.onchange = () => {
        if (inp.name === "bjl_plane") plane = inp.value; else side = inp.value; paint();
      };
    };
    paint();
  }
  $("bfbTables").addEventListener("click", (e) => {
    /* One-tap delete of a single rep from the full table too (Bas, 2026-12-12). */
    const del = e.target.closest("[data-qdel]");
    if (del) { e.stopPropagation(); dropRep(del.dataset.move, +del.dataset.qdel); return; }
    const tr_ = e.target.closest("tr[data-row]"); if (!tr_) return;
    openRep(tr_.dataset.move, +tr_.dataset.row);
  });
  function pushRow(move, row) { (rec.rows[move] ||= []).push(row); renderTables(); }
  /* Short column titles: the metric label without its qualifiers. */
  const short = (k) => tr(METRICS[k].label).replace(/\s*\((?:per |peak|por |pro |Spitze|pico|model|modelo|Modell)[^)]*\)/gi, "").replace(/, (model|modelo|Modell)\b/i, "");
  const cell = (v, u) => (Number.isFinite(v) ? (u === "m/s" ? v.toFixed(2) : u === "BW" || u === "cm" ? v.toFixed(1) : v.toFixed(0)) : "–");
  function columns(move) {
    const mv = MOVES[move]; const cols = [];
    const keys = move === "free" ? Object.keys(Object.assign({}, ...rec.rows[move])).filter((k) => METRICS[k.replace(/_[LR]$/, "")]) : mv.metrics;
    const seen = new Set();
    for (const kk of keys) {
      const k = kk.replace(/_[LR]$/, ""); if (seen.has(k)) continue; seen.add(k);
      if (METRICS[k] && METRICS[k].bar) continue;
      if (!rec.rows[move].some((r) => (k in r) || ((k + "_L") in r))) continue;
      cols.push(k);
    }
    return cols;
  }
  /* Per-rep bar columns (not live metrics, so declared here). */
  const REPCOLS = { load: ["bfb_c_load", "kg"], barRange: ["bfb_c_barRange", "cm"], barDrift: ["bfb_c_barDrift", "cm"],
                    barVpk: ["bfb_c_barVpk", "m/s"], barVmean: ["bfb_c_barVmean", "m/s"], barPpk: ["bfb_c_barPpk", "W"],
                    pushG: ["bfb_jmpPush", "g"], impactG: ["bfb_jmpImpact", "g"] };
  const repCell = (k, v) => (Number.isFinite(v) ? (REPCOLS[k][1] === "m/s" || REPCOLS[k][1] === "g" ? v.toFixed(2) : v.toFixed(0)) : "–");
  function renderTables() {
    const host = $("bfbTables"); if (!host) return;
    host.innerHTML = Object.keys(rec.rows).map((move) => {
      const rows = rec.rows[move], cols = columns(move);
      const rc = Object.keys(REPCOLS).filter((k) => rows.some((r) => k in r));
      const head = `<tr><th>#</th><th>t (s)</th>${rows[0].dur != null ? `<th>${esc(tr("bfb_dur"))}</th>` : ""}${rc.map((k) =>
        `<th>${esc(tr(REPCOLS[k][0]))} <small>(${REPCOLS[k][1]})</small></th>`).join("")}${cols.map((k) =>
        `<th>${esc(short(k))}${METRICS[k].pair ? " <small>L / R</small>" : ""} <small>(${esc(METRICS[k].unit)})</small></th>`).join("")}<th>✓</th><th></th></tr>`;
      const body = rows.map((r, i) => `<tr data-move="${move}" data-row="${i}" class="${r.hit ? "hit" : ""}" title="${esc(tr("bfb_repOpen"))}"><td>${i + 1}</td><td>${r.t.toFixed(1)}</td>${r.dur != null ? `<td>${r.dur.toFixed(1)}</td>` : ""}${rc.map((k) => `<td>${repCell(k, r[k])}</td>`).join("")}${cols.map((k) => {
        const u = METRICS[k].unit;
        return `<td>${METRICS[k].pair ? `${cell(r[k + "_L"], u)} / ${cell(r[k + "_R"], u)}` : cell(r[k], u)}</td>`;
      }).join("")}<td>${r.hit ? "✓" : r.hit === false ? "✗" : ""}</td><td style="width:1%"><button type="button" class="ghost qdel" data-qdel="${i}" data-move="${esc(move)}" aria-label="${esc(tr("bfb_repDelete"))}" title="${esc(tr("bfb_repDelete"))}">&times;</button></td></tr>`).join("");
      return `<div class="bfbTbl"><b>${esc(tr(MOVES[move].label))}</b> <span class="note">${esc(tr("bfb_nCycles", { n: rows.length }))}</span>
        <div class="tableScroll"><table><thead>${head}</thead><tbody>${body}</tbody></table></div></div>`;
    }).join("");
    $("bfbSave").disabled = !rec.samples.length && !Object.keys(rec.rows).length;
    renderQuick();
  }
  /* Quick view next to the camera: trial count + one value of choice for the
     current movement (newest first). Clicking a row opens the full rep report. */
  function renderQuick() {
    const host = $("bfbQuick"); if (!host) return;
    { const pp = $("bfbPlotPick"); if (pp && host.contains(pp)) host.after(pp); }   // keep it out of the rewrite below
    /* The menu lives under the movement menu when that host exists (Bas, 2026-12-06). */
    /* Profile interface: one metric for the reps, the bars and the plot, chosen in Feedback settings; the box names it. */
    const PF = !document.body.classList.contains("labMode");
    const selHost = host.closest("dialog") && !PF ? null : $("bfbQuickSelHost");   // in the lab's Demo pop-up the menu stays in the box
    const NAME = PF ? `<button type="button" class="qMetric" data-opendlg="bfbFbDlg" title="${esc(tr("bfb_fbSetTitle"))}">${esc(short(cfg.metric))}</button>` : "";
    const SELROW = `<span class="qSelRow"><select class="qMain" aria-label="${esc(tr("bfb_quickCol"))}"></select><select class="qSub hidden" aria-label="${esc(tr("bfb_quickCol"))}"></select><span class="secInfo qInfo hidden" tabindex="0" role="button" aria-label="Info">i<span class="secInfoTip qInfoTip" role="tooltip"></span></span></span>`;
    if (selHost && !selHost.querySelector(".qSelRow")) selHost.innerHTML = SELROW;
    const selBox = () => (selHost || host).querySelector(".qSelRow");
    /* One menu entry per group: "Muscle force" and "Joint contact force", with the muscle or joint in a
     * second menu right beside it (Bas, 2026-12-06). opts: [value, label]; apply(value) does the pick. */
    const noPar = (l) => l.replace(/\s*\([^)]*\)\s*$/, "");
    const GROUPS = [["g:mus", "bfb_grpMus", /^(m:)?(quads|glutes|hams|calves)F[LR]?$/], ["g:jcf", "bfb_grpJcf", /^(m:)?(hip|knee|ankle)JCF[LR]?$/]];
    /* Jump shot (Bas, 2026-12-06): release angle, speed and height first; then joint angles, the
     * at-release values and muscle force, each with its own second menu. */
    const shotMenu = cfg.move === "shot";
    if (shotMenu) GROUPS.unshift(
      ["g:relh", "bfb_grpRelH", /^(m:)?shotRelHt(Ball|Com)$/, (l) => noPar(l).replace(/^[^,]*,\s*/, "")],
      ["g:joint", "bfb_grpJoint", /^(m:)?(elbowFlex|shAbd|kneeFlex|trunkLean)$/, (l) => l],
      ["g:rel", "bfb_grpRel", /^(m:)?shot(Elbow|Shoulder|Knee|Trunk|Jump)$/, noPar]);
    const shotRank = (v) => { const k = v.replace(/^m:/, ""); return k === "shotRelAng" ? 0 : k === "shotRelSpd" ? 1 : /^shotRelHt/.test(k) ? 2 : GROUPS[1][2].test(v) ? 3 : GROUPS[2][2].test(v) ? 4 : /F[LR]?$/.test(k) && GROUPS[3][2].test(v) ? 5 : 6; };
    const fillSel = (opts, cur, apply) => {
      const row = selBox(), main = row.querySelector(".qMain"), sub = row.querySelector(".qSub");
      const grpOf = (v) => GROUPS.find((g) => g[2].test(v));
      const mainOpts = [], members = {};
      if (shotMenu) opts = opts.map((o, i) => [o, i]).sort((a, b) => shotRank(a[0][0]) - shotRank(b[0][0]) || a[1] - b[1]).map((x) => x[0]);
      for (const [v, l] of opts) {
        const g = grpOf(v);
        if (!g) { mainOpts.push([v, l]); continue; }
        if (!members[g[0]]) { members[g[0]] = []; mainOpts.push([g[0], tr(g[1])]); }
        members[g[0]].push([v, g[3] ? g[3](l) : l.replace(/\s*(force|contact force)$/i, "")]);
      }
      const cg = grpOf(cur);
      main.innerHTML = mainOpts.map(([v, l]) => `<option value="${esc(v)}"${v === (cg ? cg[0] : cur) ? " selected" : ""}>${esc(l)}</option>`).join("");
      const showSub = (gid, pick) => {
        const list = members[gid] || []; sub.classList.toggle("hidden", !list.length);
        sub.innerHTML = list.map(([v, l]) => `<option value="${esc(v)}"${v === pick ? " selected" : ""}>${esc(l)}</option>`).join("");
      };
      showSub(cg ? cg[0] : "", cur);
      main.onchange = () => { const v = main.value; if (members[v]) { showSub(v, members[v][0][0]); apply(members[v][0][0]); } else apply(v); };
      sub.onchange = () => apply(sub.value);
      updInfo();
      const pp = $("bfbPlotPick"); if (pp) row.after(pp);   // secondary metric: a small menu right under the main one
    };
    /* Demo pop-up: a task menu above the metric menu, so a clip can be re-read as another task
     * (and the effect of the wrong task shown). It drives the same setting as the page's menu. */
    const inDemo = !!host.closest("dialog");
    const TASKSEL = inDemo ? `<label class="qTask"><span>${esc(tr("bfb_movement"))}</span><select class="qTaskSel">${[...$("bfbMove").options].map((o) =>
      `<option value="${esc(o.value)}"${o.value === cfg.move ? " selected" : ""}>${esc(o.textContent)}</option>`).join("")}</select></label>` : "";
    const wireTask = () => { const t = host.querySelector(".qTaskSel"); if (t) t.onchange = () => { pickMove(t.value); renderQuick(); }; };
    /* In the demo the list follows the chosen task, so a re-read starts its own list. */
    const move = inDemo ? cfg.move : (rec.rows[cfg.move] ? cfg.move : Object.keys(rec.rows).pop());
    const rows = (move && rec.rows[move]) || [];
    if (!rows || !rows.length) {
      host.innerHTML = `${TASKSEL}<div class="qh"><span>${esc(tr("bfb_quickTitle"))}</span><b>0</b>${NAME}</div>
        ${selHost ? "" : SELROW}
        <p class="note">${esc(tr("bfb_quickEmpty"))}</p>`;
      fillSel([...$("bfbMetric").options].map((o) => [o.value, o.textContent]), cfg.metric,
        (v) => { $("bfbMetric").value = v; $("bfbMetric").onchange(); renderQuick(); });
      wireTask();
      return;
    }
    const opts = PF ? [] : [...Object.keys(REPCOLS).filter((k) => rows.some((r) => k in r)).map((k) => ["r:" + k, tr(REPCOLS[k][0])]),
                  ...columns(move).map((k) => ["m:" + k, short(k)])];
    /* One menu for the table and the plot (Bas, 2026-12-06): every live metric is offered here,
     * and picking one also drives the plot; rep-only columns change the table alone. */
    for (const o of $("bfbMetric").options) if (!opts.some((x) => x[0] === "m:" + o.value)) opts.push(["m:" + o.value, o.textContent]);
    if (rows[0].dur != null && !PF) opts.unshift(["dur", tr("bfb_dur")]);
    let pick = PF ? "m:" + cfg.metric : (cfg.quick || {})[move];
    /* A picked value sticks. It used to be replaced by the plot metric whenever it was an "m:" entry,
     * so the forces and other non-plot columns could never be chosen (Bas, 2026-12-06). */
    if (!pick) pick = "m:" + cfg.metric;
    /* ...but a metric the plot can show IS the plotted metric: the two cannot disagree (an older saved
     * pick showed "Release angle" while the plot stayed on elbow flexion). */
    if (pick.startsWith("m:") && pick !== "m:" + cfg.metric && [...$("bfbMetric").options].some((o) => o.value === pick.slice(2))) pick = "m:" + cfg.metric;
    if (!opts.some((o) => o[0] === pick)) pick = (opts.find((o) => o[0] === "m:" + cfg.metric.replace(/[LR]$/, "")) || opts.find((o) => o[0].startsWith("m:")) || opts[0] || [""])[0];
    /* The bar metrics are kept per rep under their own names (peak power, peak speed, range,
     * drift), so a bar metric picked in the menu reads the rep value (Bas, 2026-12-06). */
    const BAR_REP = { barPow: "barPpk", barVel: "barVpk", barY: "barRange", barX: "barDrift" };
    const menuPick = pick;
    if (pick.startsWith("m:") && BAR_REP[pick.slice(2)] && REPCOLS[BAR_REP[pick.slice(2)]]) pick = "r:" + BAR_REP[pick.slice(2)];
    const val = (r) => {
      if (pick === "dur") return r.dur != null ? r.dur.toFixed(1) + " s" : "–";
      const k = pick.slice(2);
      if (pick.startsWith("r:")) return repCell(k, r[k]) + " " + REPCOLS[k][1];
      if (!METRICS[k]) return "–";
      const u = METRICS[k].unit;
      if (!METRICS[k].pair && !(k in r)) return "–";
      return METRICS[k].pair ? `${cell(r[k + "_L"], u)} / ${cell(r[k + "_R"], u)}` : cell(r[k], u) + " " + u;
    };
    /* Only the last four, newest first. This sits beside the live camera on a
     * phone: a table that grows with every rep pushes the picture off the
     * screen, and the rep anyone looks at mid-set is the one just done. The
     * full list is in the tables below and in the export. */
    const QUICK_N = +cfg.quickN || (window.matchMedia("(min-width: 900px)").matches ? 4 : 3);   // 4 on a computer, so Live Feedback stays in view   // Settings; auto: 3 phone, 8 computer
    const shown = rows.map((r, i) => [r, i]).reverse().slice(0, QUICK_N);
    const body = shown.map(([r, i]) =>
      `<tr data-move="${move}" data-row="${i}" class="${r.hit ? "hit" : ""}" style="${r.lv > 0 ? `--lv:${LVCOL[r.lv - 1]}` : ""}"><td title="${esc(tr("bfb_repOpen"))}">${i + 1}</td><td title="${esc(tr("bfb_repOpen"))}">${val(r)}</td>
        <td style="width:1%"><button type="button" class="ghost qdel" data-qdel="${i}" data-move="${esc(move)}"
          aria-label="${esc(tr("bfb_repDelete"))}" title="${esc(tr("bfb_repDelete"))}">&times;</button></td></tr>`).join("");
    host.innerHTML = `${TASKSEL}<div class="qh"><span>${esc(tr(MOVES[move].label))}</span><b>${rows.length}</b>${NAME}</div>
      ${selHost ? "" : SELROW}
      <div class="qs"><table><tbody>${body}</tbody></table></div>
      ${rows.length > QUICK_N ? `<p class="note">${esc(tr("bfb_quickMore", { n: rows.length - QUICK_N }))}</p>` : ""}
      <button type="button" class="ghost" id="bfbQuickClear" data-move="${esc(move)}">${esc(tr("bfb_clearReps"))}</button>`;
    fillSel(opts, menuPick, (v) => {
      cfg.quick = { ...(cfg.quick || {}), [move]: v };
      const k = v.startsWith("m:") ? v.slice(2) : "";
      if (k && [...$("bfbMetric").options].some((o) => o.value === k)) { $("bfbMetric").value = k; $("bfbMetric").onchange(); }
      save(); renderQuick();
    });
    wireTask();
  }
  /* The movement / metric notes (bfbHint) show behind an (i) beside the metric menu. */
  function updInfo() {
    const txt = ($("bfbHint") || {}).textContent || "";
    for (const i of document.querySelectorAll(".qInfo")) { i.classList.toggle("hidden", !txt); i.setAttribute("aria-label", txt); i.querySelector(".qInfoTip").textContent = txt; }
  }
  $("bfbQuickN").value = cfg.quickN ? String(cfg.quickN) : "";
  $("bfbQuickN").onchange = () => { cfg.quickN = +$("bfbQuickN").value || 0; save(); renderQuick(); };
  $("bfbQuick").addEventListener("click", (e) => {
    /* Delete one rep. A miscounted rep is common -- a shuffle between sets
     * reads as a cycle -- and it should cost one tap, not a lost trial. */
    const del = e.target.closest("[data-qdel]");
    if (del) {
      dropRep(del.dataset.move, +del.dataset.qdel);
      return;
    }
    /* Clear the reps of this movement and keep recording: the recording goes
     * on, only the counted reps of this task go. */
    const clr = e.target.closest("#bfbQuickClear");
    if (clr) {
      const move = clr.dataset.move;
      const n = (rec.rows[move] || []).length;
      if (!n || !confirm(tr("bfb_clearRepsConfirm", { n, move: tr(MOVES[move].label) }))) return;
      /* A jump owns its row, so clearing the movement's reps must drop the
       * jumps whose rows live there -- otherwise they reappear on the next
       * render. jumpMove() is what decides where a jump's row goes. */
      if (move === cfg.move) bpReset();
      for (const k of Object.keys(ringBest)) if (k.startsWith(move + "/")) delete ringBest[k];
      const mine = rec.jumps.filter((j) => jumpMove(j) === move);
      for (const j of mine) jumpRowOut(j);
      rec.jumps = rec.jumps.filter((j) => !mine.includes(j));
      rec.jumps.forEach((x, k) => (x.n = k + 1));
      delete rec.rows[move];
      renderJumps(); renderTables();
      return;
    }
    const tr_ = e.target.closest("tr[data-row]"); if (!tr_) return;
    openRep(tr_.dataset.move, +tr_.dataset.row);
  });
  /* Remove one counted rep, keeping the jump list consistent with it. */
  function dropRep(move, i) {
    const rows = rec.rows[move];
    if (!rows || !rows[i]) return;
    const [gone] = rows.splice(i, 1);
    const j = rec.jumps.findIndex((x) => x.row === gone);
    if (j >= 0) { jumpRowOut(rec.jumps[j]); rec.jumps.splice(j, 1); rec.jumps.forEach((x, k) => (x.n = k + 1)); renderJumps(); }
    if (!rows.length) delete rec.rows[move];
    renderTables();
  }
  const csv = (rows, cols) => [cols.join(","), ...rows.map((r) => cols.map((c) => {
    const v = r[c]; return v == null ? "" : typeof v === "number" ? (Number.isFinite(v) ? +v.toFixed(4) : "") : String(v).includes(",") ? `"${v}"` : v;
  }).join(","))].join("\n");
  $("bfbJumps").addEventListener("change", (e) => { const i = e.target.dataset.jtype; if (i != null) { const j = rec.jumps[+i]; j.type = e.target.value; jumpRowTo(j); renderJumps(); renderTables(); } });
  $("bfbJumps").addEventListener("click", (e) => { const b = e.target.closest("[data-jdel]"); if (b) { const [j] = rec.jumps.splice(+b.dataset.jdel, 1); jumpRowOut(j); rec.jumps.forEach((x, k) => (x.n = k + 1)); renderJumps(); renderTables(); } });
  $("bfbSave").onclick = async () => {
    const bar = $("bfbSaveBar"), note = $("bfbSaveNote");
    $("bfbSave").disabled = true; bar.classList.remove("hidden"); bar.removeAttribute("value"); note.textContent = tr("bfb_saving");
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));   // let the bar paint before the CSVs are built
    try {
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
    const files = [];
    for (const [move, rows] of Object.entries(rec.rows)) {
      const cols = ["t", ...(rows[0].dur != null ? ["dur"] : []), ...[...new Set(rows.flatMap((r) => Object.keys(r)))].filter((c) => !["t", "dur", "hit", "i0", "i1", "ev"].includes(c)), "hit"];
      files.push({ name: `summary_${move}.csv`, data: csv(rows, cols) });
    }
    if (rec.acc.length) files.push({ name: "accelerometer_raw.csv", data: csv(rec.acc, ["t", "x", "y", "z", "a", "sag", "fr"]) });
    if (rec.steps.length) files.push({ name: "steps.csv", data: csv(rec.steps, ["n", "t", "step_ms", "impact_g"]) });
    if (rec.jumps.length) files.push({ name: "jumps.csv", data: csv(rec.jumps, ["n", "type", "t_takeoff_s", "flight_s", "height_cm", "pushoff_g", "impact_g"]) });
    if (rec.samples.length) {
      const cols = ["t", "move", ...[...new Set(rec.samples.flatMap((r) => Object.keys(r)))].filter((c) => c !== "t" && c !== "move" && c !== "_c")];
      files.push({ name: "timeseries.csv", data: csv(rec.samples, cols) });
    }
    files.push({ name: "settings.json", data: JSON.stringify({ saved: new Date().toISOString(), source: cfg.src, movement: cfg.move,
      metric: cfg.metric, phonePlacement: cfg.src === "phone" ? (cfg.phonePos || "pelvis") : undefined, phoneCalibration: cfg.src === "phone" ? ((cfg.phCal || {})[cfg.phonePos || "pelvis"] || null) : undefined, bodyMassKg: cfg.mass, heightM: cfg.height, loadKg: wtOf(cfg.move), threshold: cfg.thr, thresholds: { yellow: cfg.thr, orange: cfg.thr2, red: cfg.thr3 }, unit: METRICS[cfg.metric].unit, lightWhen: cfg.dir, hysteresis: cfg.hyst, zero: cfg.zero }, null, 2) });
    files.push({ name: "README.txt", data: tr("bfb_readme") });
      const r = await saveFiles(files, `bioscout_biofeedback_${stamp}`, (i, n) => { bar.max = n; bar.value = i; });
      note.textContent = r.how === "folder" || r.how === "files" ? tr("bfb_savedDir", { where: r.where }) : r.how === "zip" ? tr("bfb_savedZip", { where: r.where }) + (r.reason ? ` — ${r.reason}` : "") : "";
    } catch (e) { note.textContent = "✗ " + e.message; }
    finally { bar.max = 1; bar.value = 1; setTimeout(() => bar.classList.add("hidden"), 700); $("bfbSave").disabled = !rec.samples.length && !Object.keys(rec.rows).length; }
  };
  /* Clear session: back to the page as first opened — camera/phone off, no source chosen,
   * recorded data and notes gone. Movement, metric and thresholds are kept. */
  $("bfbClear").onclick = () => {
    if (st.stream) stopCam();
    stopPhone();
    rec.t0 = null; rec.samples = []; rec.rows = {}; rec.cyc = null; rec.acc = []; rec.steps = []; rec.jumps = []; renderJumps(); bpReset();
    for (const k of Object.keys(ringBest)) delete ringBest[k];
    cfg.src = null; save();
    for (const id of ["bfbCamNote", "bfbSaveNote", "bfbPhCalNote"]) if ($(id)) $(id).textContent = "";
    if ($("bfbValue")) $("bfbValue").textContent = "–";
    $("bfbSave").disabled = true;
    fillMetrics(); syncInputs(); renderSrc(); renderTables();
  };

  /* ---------- open / leave ---------- */
  function open() {
    $("bfbNoSerial").classList.toggle("hidden", hasSerial);
    if (!MOVES[cfg.move]) cfg.move = "squat";
    fillMoves(); fillMetrics(); syncInputs(); renderScale(); renderConn(); listPorts(); renderBody(); renderSrc(); renderTables(); renderJumps();
    if (!st.port) status("bfb_portNone");
  }
  async function leave() {
    if (st.active) $("bfbActivate").click();
    stopCam(); renderSrc();
  }
  return { open, leave, relabel: () => { fillMoves(); fillMetrics(); } };
}
