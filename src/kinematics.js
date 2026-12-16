/**
 * kinematics.js -- the movement-agnostic core: pose features, rep detection,
 * joint angles, pixel-to-metre scaling, .mot export and the activity table.
 *
 * Named for what it does. It began life as pullupkit.js when pull-ups were the
 * only movement; it now serves pull-ups, squats and the neck test, and adding a
 * movement means adding an entry to ACTIVITIES rather than touching analyse().
 *
 * This is a deliberate line-by-line port, not a reimplementation: the numeric
 * helpers below reproduce numpy's exact semantics (percentile interpolation,
 * convolve 'same' offset and zero padding, nan handling) so that the browser
 * and the desktop produce identical numbers. test_port.mjs asserts that
 * against real landmark data; if you change anything here, run it.
 *
 * Sign conventions are Rajagopal (knee flexion POSITIVE, anterior pelvic tilt
 * NEGATIVE), matching the OpenSim models this feeds.
 */

export const LANDMARK_NAMES = [
  "nose", "left_eye_inner", "left_eye", "left_eye_outer",
  "right_eye_inner", "right_eye", "right_eye_outer",
  "left_ear", "right_ear", "mouth_left", "mouth_right",
  "left_shoulder", "right_shoulder", "left_elbow", "right_elbow",
  "left_wrist", "right_wrist", "left_pinky", "right_pinky",
  "left_index", "right_index", "left_thumb", "right_thumb",
  "left_hip", "right_hip", "left_knee", "right_knee",
  "left_ankle", "right_ankle", "left_heel", "right_heel",
  "left_foot_index", "right_foot_index",
];

export const DEFAULT_FRACTIONS = {
  trunk: 0.288, thigh: 0.245, shank: 0.246, upper_arm: 0.186, forearm: 0.146,
};

export const DRIVEN_COORDS = [
  "pelvis_tilt", "pelvis_tx", "pelvis_ty", "pelvis_tz",
  "hip_flexion_r", "hip_flexion_l", "knee_angle_r", "knee_angle_l",
  "arm_flex_r", "arm_flex_l", "elbow_flex_r", "elbow_flex_l",
  "flex_extension",
];

//: Ankle joint centre height above the floor (m), to turn a measured
// hip-above-ankle distance into an absolute pelvis height.
export const ANKLE_JOINT_HEIGHT_M = 0.07;

// Knee sign per model family. OpenSim accepts out-of-range values silently and
// renders a collapsed figure, so this has to be right, not nearly right.
//   rajagopal     knee_angle 0..+145 deg, flexion POSITIVE
//   gpk/gait2392  knee_angle -145..+10 deg, flexion NEGATIVE
export const KNEE_SIGN = { rajagopal: 1, gpk: -1, gait2392: -1 };

export const SQUAT_DRIVEN_COORDS = [
  "pelvis_tilt", "pelvis_tx", "pelvis_ty", "pelvis_tz",
  "hip_flexion_r", "hip_flexion_l", "knee_angle_r", "knee_angle_l",
  "ankle_angle_r", "ankle_angle_l", "lumbar_extension",
];

// ---------------------------------------------------------------------------
// numpy-equivalent helpers
// ---------------------------------------------------------------------------
const isNum = (v) => typeof v === "number" && !Number.isNaN(v);

export function nanmean(vals) {
  const v = vals.filter(isNum);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
}

export function nanmedian(vals) {
  const v = vals.filter(isNum).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** numpy.nanpercentile with the default linear interpolation. */
export function nanpercentile(vals, q) {
  const v = vals.filter(isNum).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const pos = (v.length - 1) * (q / 100);
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  if (lo === hi) return v[lo];
  return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}

/** numpy.interp-style linear fill of interior NaNs; all-NaN becomes zeros. */
export function interpNan(arr) {
  const out = Array.from(arr, Number);
  const idx = [];
  for (let i = 0; i < out.length; i++) if (isNum(out[i])) idx.push(i);
  if (!idx.length) return out.map(() => 0);
  for (let i = 0; i < out.length; i++) {
    if (isNum(out[i])) continue;
    if (i < idx[0]) { out[i] = out[idx[0]]; continue; }          // np.interp clamps
    if (i > idx[idx.length - 1]) { out[i] = out[idx[idx.length - 1]]; continue; }
    let k = 0;
    while (idx[k + 1] < i) k++;
    const a = idx[k], b = idx[k + 1];
    out[i] = out[a] + (out[b] - out[a]) * ((i - a) / (b - a));
  }
  return out;
}

/** numpy.convolve(arr, ones(win)/win, mode='same') -- zero padded, centred. */
/**
 * Moving average, over the samples that EXIST.
 *
 * The window is divided by how many samples fell inside it, not by its nominal
 * width. The previous version convolved with a zero-padded array, which meant
 * the first and last few samples of every signal were mixed with zeros and
 * pulled toward it -- the final sample of a 3-wide smooth came out at two
 * thirds of its true value, and of a 9-wide smooth at five ninths.
 *
 * That is not cosmetic. Every detector in this file thresholds a smoothed
 * signal: foot contacts, jump rise, dip depth, hand height. A clip that ended
 * mid-stride had its last contact pulled below the threshold and lost, and a
 * signal that was flat to the end acquired a cliff at the end that looked
 * exactly like a real fall -- which is how a hand held motionless above the
 * head came to be detected as a shot being released.
 */
export function smooth(arr, win) {
  const a = Array.from(arr, Number);
  if (win <= 1 || a.length < win) return a;
  const n = a.length;
  const half = (win - 1) >> 1;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0, k = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
      const v = a[j];
      if (Number.isFinite(v)) { sum += v; k++; }
    }
    out[i] = k ? sum / k : NaN;
  }
  return out;
}

export const clip = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clipArr = (a, lo, hi) => a.map((v) => clip(v, lo, hi));

// ---------------------------------------------------------------------------
// geometry
// ---------------------------------------------------------------------------
export function angle3(a, b, c) {
  if (!a || !b || !c) return NaN;
  const v1 = [a[0] - b[0], a[1] - b[1]];
  const v2 = [c[0] - b[0], c[1] - b[1]];
  const dot = v1[0] * v2[0] + v1[1] * v2[1];
  const mag = Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]);
  if (mag < 1e-9) return NaN;
  return (Math.acos(clip(dot / mag, -1, 1)) * 180) / Math.PI;
}

export function mid(a, b) {
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function segLen(lm, a, b) {
  const pa = lm[a], pb = lm[b];
  return pa && pb ? Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) : NaN;
}

// ---------------------------------------------------------------------------
// pull-ups
// ---------------------------------------------------------------------------
export function buildFeatures(poses) {
  const frames = Object.keys(poses).map(Number).sort((a, b) => a - b);
  if (!frames.length) throw new Error("no pose frames");
  const lo = frames[0], hi = frames[frames.length - 1];
  const n = hi - lo + 1;
  const keys = ["shoulder_cy", "hip_cy", "hip_cx", "wrist_cy", "nose_y",
                "elbow", "shoulder", "hip", "knee", "trunk"];
  const F = {};
  for (const k of keys) F[k] = new Array(n).fill(NaN);

  for (const fi of frames) {
    const i = fi - lo, lm = poses[fi];
    const ls = lm.left_shoulder, rs = lm.right_shoulder;
    const lh = lm.left_hip, rh = lm.right_hip;
    const le = lm.left_elbow, re = lm.right_elbow;
    const lw = lm.left_wrist, rw = lm.right_wrist;
    const lk = lm.left_knee, rk = lm.right_knee;
    const la = lm.left_ankle, ra = lm.right_ankle;
    const sh = mid(ls, rs), hp = mid(lh, rh), wr = mid(lw, rw);
    if (sh) F.shoulder_cy[i] = sh[1];
    if (hp) { F.hip_cy[i] = hp[1]; F.hip_cx[i] = hp[0]; }
    if (wr) F.wrist_cy[i] = wr[1];
    if (lm.nose) F.nose_y[i] = lm.nose[1];
    F.elbow[i] = nanmean([angle3(ls, le, lw), angle3(rs, re, rw)]);
    F.shoulder[i] = nanmean([angle3(lh, ls, le), angle3(rh, rs, re)]);
    F.hip[i] = nanmean([angle3(ls, lh, lk), angle3(rs, rh, rk)]);
    F.knee[i] = nanmean([angle3(lh, lk, la), angle3(rh, rk, ra)]);
    if (sh && hp) {
      F.trunk[i] = Math.abs((Math.atan2(hp[0] - sh[0], hp[1] - sh[1]) * 180) / Math.PI);
    }
  }

  const torso = F.shoulder_cy.map((v, i) => Math.abs(v - F.hip_cy[i]));
  let scale = nanmedian(torso);
  if (!(scale > 1e-6)) scale = 1.0;

  F.hands_overhead = F.shoulder_cy.map((s, i) => {
    const w = F.wrist_cy[i];
    if (!isNum(s) || !isNum(w)) return NaN;
    return (s - w) > 0.30 * scale ? 1 : 0;
  });
  const dead = nanpercentile(F.shoulder_cy, 90);
  F.rise = F.shoulder_cy.map((s) => (dead - s) / scale);

  F._lo = lo; F._n = n; F._scale = scale;
  F._coverage = frames.length / n;
  return F;
}

export const DEFAULT_PULLUP_CFG = {
  topRiseFrac: 0.50, minRepFrames: 12, minElbowFlexionDeg: 40,
  smoothWin: 5, requireOverhead: true,
};

function localMaxima(arr, minDistance, minHeight) {
  const cand = [];
  for (let i = 1; i < arr.length - 1; i++) {
    if (arr[i] >= minHeight && arr[i] >= arr[i - 1] && arr[i] > arr[i + 1]) cand.push(i);
  }
  cand.sort((a, b) => arr[b] - arr[a]);
  const chosen = [];
  for (const i of cand) {
    if (chosen.every((j) => Math.abs(i - j) >= minDistance)) chosen.push(i);
  }
  return chosen.sort((a, b) => a - b);
}

function argmin(arr, from, to) {
  let best = from;
  for (let i = from; i <= to; i++) if (arr[i] < arr[best]) best = i;
  return best;
}

export function findReps(F, cfg = DEFAULT_PULLUP_CFG) {
  const n = F._n;
  const rise = smooth(interpNan(F.rise), cfg.smoothWin);
  const elbow = interpNan(F.elbow);
  const overhead = F.hands_overhead.map((v) => (isNum(v) ? v : 0) > 0.5);
  const tops = localMaxima(rise, cfg.minRepFrames, cfg.topRiseFrac);
  const reps = [];
  for (let k = 0; k < tops.length; k++) {
    const top = tops[k];
    const left = k > 0 ? tops[k - 1] : 0;
    const right = k < tops.length - 1 ? tops[k + 1] : n - 1;
    const b0 = top > left ? argmin(rise, left, top) : left;
    const b1 = right > top ? argmin(rise, top, right) : right;
    const eb = Math.max(elbow[b0], elbow[b1]), et = elbow[top];
    if (isNum(eb) && isNum(et) && (eb - et) < cfg.minElbowFlexionDeg) continue;
    if ((b1 - b0) < cfg.minRepFrames) continue;
    if ((top - b0) < 3 || (b1 - top) < 3) continue;
    if (cfg.requireOverhead) {
      const bout = overhead.slice(b0, b1 + 1);
      const frac = bout.reduce((a, b) => a + (b ? 1 : 0), 0) / bout.length;
      if (!(overhead[b0] || overhead[b1] || frac >= 0.5)) continue;
    }
    reps.push([b0, top, b1]);
  }
  return { reps, rise };
}

export function repCoordinates(F, rep, fps, pxPerM, deadHangY, midX) {
  const [b0, , b1] = rep, lo = F._lo;
  const sl = (a) => interpNan(a).slice(b0, b1 + 1);
  const elbow = sl(F.elbow), shoulder = sl(F.shoulder);
  const hip = sl(F.hip), knee = sl(F.knee), trunk = sl(F.trunk);
  const hipY = sl(F.hip_cy), hipX = sl(F.hip_cx);
  const times = [], z = [];
  for (let i = b0; i <= b1; i++) { times.push((lo + i) / fps); z.push(0); }
  return {
    times,
    coords: {
      pelvis_tilt: z, pelvis_tx: z,
      pelvis_ty: hipY.map((y) => (deadHangY - y) / pxPerM),
      pelvis_tz: hipX.map((x) => (x - midX) / pxPerM),
      hip_flexion_r: clipArr(hip.map((v) => 180 - v), -20, 120),
      hip_flexion_l: clipArr(hip.map((v) => 180 - v), -20, 120),
      knee_angle_r: clipArr(knee.map((v) => 180 - v), 0, 140),
      knee_angle_l: clipArr(knee.map((v) => 180 - v), 0, 140),
      arm_flex_r: clipArr(shoulder, 0, 180), arm_flex_l: clipArr(shoulder, 0, 180),
      elbow_flex_r: clipArr(elbow.map((v) => 180 - v), 0, 150),
      elbow_flex_l: clipArr(elbow.map((v) => 180 - v), 0, 150),
      flex_extension: clipArr(trunk, -30, 30),
    },
  };
}

export function referencePositions(F) {
  return [nanpercentile(interpNan(F.hip_cy), 90), nanmedian(interpNan(F.hip_cx))];
}

// ---------------------------------------------------------------------------
// dips
// ---------------------------------------------------------------------------
/* A dip is a pull-up read upside down, and almost nothing else has to change.
 *
 * The same landmarks answer it -- elbow, shoulder, trunk, and how far the body
 * travelled -- because in both movements the arms carry the whole body and the
 * legs carry nothing. What differs is the direction and therefore the order of
 * the phases: a pull-up starts at the bottom and the effort raises you, a dip
 * starts at LOCKOUT and the effort stops you falling and then puts you back.
 * So the rep runs top - bottom - top, and the eccentric comes first.
 *
 * The one thing that must not be shared is the hands-overhead test. It is what
 * makes a pull-up a pull-up, and for a dip the same test has to come out the
 * other way: hands at the hips, taking load from below. Without that check the
 * two movements are the same signal with the sign flipped, and a clip of one
 * would happily be measured as the other.
 */
export const DEFAULT_DIP_CFG = {
  // As a fraction of torso length. A dip to 90 degrees of elbow flexion drops
  // the shoulders by roughly a third of a torso; the floor is set below that so
  // a shallow rep is still counted and reported as shallow, rather than being
  // silently dropped and reported as no rep at all.
  minDropFrac: 0.18,
  minRepFrames: 12,
  minElbowFlexionDeg: 40,
  smoothWin: 5,
  // Hands overhead means the athlete is hanging, not supporting. A dip filmed
  // so badly that the wrists read overhead for most of it is not a dip this
  // app can measure.
  maxOverheadFrac: 0.3,
};

/**
 * Dip features: everything buildFeatures gives, plus how far the body has sunk
 * below its own lockout.
 *
 * Lockout is the 10th percentile of shoulder height (image y grows downward,
 * so the smallest y is the highest position) rather than the minimum: one
 * frame of tracking noise at the top would otherwise set the reference for the
 * whole clip and shift every depth in it.
 */
export function buildDipFeatures(poses) {
  const F = buildFeatures(poses);
  const lockY = nanpercentile(F.shoulder_cy, 10);
  F.drop = F.shoulder_cy.map((y) => (isNum(y) && isNum(lockY)
    ? (y - lockY) / F._scale : NaN));
  F._lockY = lockY;
  return F;
}

/** Reps of a dip: lockout, bottom, lockout. */
export function findDipReps(F, cfg = DEFAULT_DIP_CFG) {
  const n = F._n;
  const drop = smooth(interpNan(F.drop), cfg.smoothWin);
  const elbow = interpNan(F.elbow);
  const overhead = F.hands_overhead.map((v) => (isNum(v) ? v : 0) > 0.5);
  const overheadFrac = overhead.reduce((a, b) => a + (b ? 1 : 0), 0) / (n || 1);
  // Hanging, not supporting: refuse rather than measure a pull-up as a dip.
  if (overheadFrac > cfg.maxOverheadFrac) return { reps: [], drop, refused: "handsOverhead" };

  const bottoms = localMaxima(drop, cfg.minRepFrames, cfg.minDropFrac);
  const reps = [];
  for (let k = 0; k < bottoms.length; k++) {
    const bot = bottoms[k];
    const left = k > 0 ? bottoms[k - 1] : 0;
    const right = k < bottoms.length - 1 ? bottoms[k + 1] : n - 1;
    const b0 = bot > left ? argmin(drop, left, bot) : left;
    const b1 = right > bot ? argmin(drop, bot, right) : right;
    // Elbows must actually bend. A body that sinks with straight arms is the
    // shoulders shrugging, or the bar moving, and neither is a dip.
    const straight = Math.max(elbow[b0], elbow[b1]), bent = elbow[bot];
    if (isNum(straight) && isNum(bent)
        && (straight - bent) < cfg.minElbowFlexionDeg) continue;
    if ((b1 - b0) < cfg.minRepFrames) continue;
    if ((bot - b0) < 3 || (b1 - bot) < 3) continue;
    reps.push([b0, bot, b1]);
  }
  return { reps, drop, refused: reps.length ? null : "noDips" };
}

// ---------------------------------------------------------------------------
// push-ups
// ---------------------------------------------------------------------------
/* A push-up is a dip done lying down, and the dip's rule reads it unchanged:
 * lockout, shoulders lowered toward the hands while the elbows bend, back to
 * lockout. Filmed from the side, the shoulders still fall and rise in the
 * picture, and the elbow still has to fold for it to count.
 *
 * What must be added is the one thing that separates it from a dip: the body
 * is horizontal. A dip is upright, a push-up lies along the floor, and without
 * that check a dip clip picked as "push-up" would be measured as one. So most
 * of the clip has to show the shoulder-hip line well away from vertical.
 *
 * Depth is reported from the SHOULDERS, not the hips. A push-up pivots about
 * the toes, so the hips travel roughly half as far as the chest; reporting
 * hip travel as depth would halve every rep.
 *
 * Arm moments are not computed: the model behind them hangs the whole body
 * from the hands, and in a push-up the feet carry part of it. Angles,
 * velocities and depth are what the camera can say here. */
export const DEFAULT_PUSHUP_CFG = {
  ...DEFAULT_DIP_CFG,
  /* Everything below is in fractions of BODY HEIGHT in pixels (F._hpx), not
   * of the torso's vertical extent.
   *
   * The first version borrowed the dip's scale -- the vertical gap between
   * shoulders and hips -- which for a body lying down is a few centimetres and
   * changes through the rep, so every threshold meant something different in
   * every clip. It also asked for the shoulder-hip line to lie flat in the
   * picture, which from the front or at an angle it never does, and for the
   * elbow to fold in the picture, which from the front (elbows bending back,
   * toward the feet) it barely does. Filmed front-on or angled, a clip was
   * refused or its reps dropped (Bas, 2026-09-11). */
  // Shoulders lowered by at least this much (~11 cm for 1.8 m). A full push-up
  // moves them 0.15-0.2 of height; a shallow one is counted and reported.
  minDropFrac: 0.06,
  minRepS: 0.5,
  minElbowFlexionDeg: 35,
  // ...or, where the elbow cannot be read, the shoulders close at least this
  // fraction of their height above the hands.
  minArmShortening: 0.25,
  // The hands stay on the floor: they may move at most this fraction of what
  // the shoulders moved. A curl, a squat holding something, waving -- the
  // hands move there, and none of them is a push-up.
  maxHandTravel: 0.6,
  // Refused only when the body is clearly UPRIGHT (hips well below the
  // shoulders, the trunk near vertical) for most of the clip -- a dip, or
  // standing -- rather than required to look flat in the picture.
  uprightTrunkDeg: 35,
  uprightHipFrac: 0.2,
  maxUprightFrac: 0.5,
};

/* Body height in pixels from whichever segments the camera sees least
 * foreshortened: the median length of each over the clip, divided by its
 * share of height, and the largest of those. Side-on that is the trunk or a
 * leg; front-on the shoulder width or the upper arm, which a side view
 * squashes to nothing. */
const SHOULDER_WIDTH_FRAC = 0.23;
function bodyHeightPx(poses, minFrames = 3) {
  const segs = { ...SEGMENT_PAIRS, shoulders: [["left_shoulder", "right_shoulder"]] };
  const frac = { ...DEFAULT_FRACTIONS, shoulders: SHOULDER_WIDTH_FRAC };
  let best = NaN;
  for (const [seg, pairs] of Object.entries(segs)) {
    const L = [];
    for (const lm of Object.values(poses)) {
      let m = NaN;
      for (const [a, b] of pairs) { const v = segLen(lm, a, b); if (isNum(v) && !(v <= m)) m = v; }
      if (isNum(m)) L.push(m);
    }
    if (L.length < minFrames) continue;
    const est = nanmedian(L) / frac[seg];
    if (isNum(est) && !(est <= best)) best = est;
  }
  return best;
}

export function buildPushupFeatures(poses) {
  const F = buildDipFeatures(poses);
  const hpx = bodyHeightPx(poses);
  F._hpx = hpx > 1e-6 ? hpx : F._scale / DEFAULT_FRACTIONS.trunk;
  // Upright: trunk near vertical in the picture AND the hips well below the
  // shoulders. Both, because front-on a lying body's trunk also reads near
  // vertical -- but there the hips are hidden behind the shoulders, level
  // with them, not a torso below.
  // Against the body's size in THAT frame, since walking up to the phone or
  // away from it changes how many pixels a metre is.
  const frames = Object.keys(poses).map(Number);
  const hpxAt = new Array(F._n).fill(NaN);
  for (const fi of frames) hpxAt[fi - F._lo] = bodyHeightPx({ 0: poses[fi] }, 1);
  F.upright = F.trunk.map((t, i) => {
    const h = F.hip_cy[i], sh = F.shoulder_cy[i], H = hpxAt[i];
    if (!isNum(t) || !isNum(h) || !isNum(sh) || !(H > 0)) return NaN;
    return t < DEFAULT_PUSHUP_CFG.uprightTrunkDeg
      && (h - sh) / H > DEFAULT_PUSHUP_CFG.uprightHipFrac ? 1 : 0;
  });
  return F;
}

/** Reps of a push-up: lockout, bottom, lockout. Works side-on, front-on and
 *  in between; refused when the body is upright for most of the clip. */
export function findPushupReps(F, cfg = DEFAULT_PUSHUP_CFG) {
  const c = { ...DEFAULT_PUSHUP_CFG, ...cfg };
  const n = F._n, fps = F._fps || 30, H = F._hpx || F._scale;
  const up = F.upright || [];
  const seen = up.filter(isNum);
  const uprightFrac = seen.length ? seen.filter((v) => v === 1).length / seen.length : 0;
  const shY = interpNan(F.shoulder_cy);
  if (uprightFrac > c.maxUprightFrac) {
    return { reps: [], drop: shY.map(() => 0), refused: "notLying" };
  }
  // Lockout from the frames that are not upright, so walking into position,
  // kneeling down or standing up afterwards does not set it.
  const down = shY.filter((y, i) => isNum(y) && up[i] !== 1);
  const lockY = nanpercentile(down, 10);
  const drop = smooth(shY.map((y, i) => (up[i] === 1 || !isNum(y) ? 0 : (y - lockY) / H)),
                      c.smoothWin);
  const elbow = interpNan(F.elbow);
  const wr = interpNan(F.wrist_cy);
  const gap = shY.map((y, i) => wr[i] - y);                 // shoulders above the hands
  const minFrames = Math.max(4, Math.round(c.minRepS * fps));

  const bottoms = localMaxima(drop, minFrames, c.minDropFrac);
  const reps = [];
  for (let k = 0; k < bottoms.length; k++) {
    const bot = bottoms[k];
    let left = k > 0 ? bottoms[k - 1] : 0;
    let right = k < bottoms.length - 1 ? bottoms[k + 1] : n - 1;
    // Not across upright frames: the lockout either side of a rep is in the
    // plank, not back where the athlete stood before getting down.
    for (let i = bot; i >= left; i--) if (up[i] === 1) { left = i + 1; break; }
    for (let i = bot; i <= right; i++) if (up[i] === 1) { right = i - 1; break; }
    const b0 = bot > left ? argmin(drop, left, bot) : left;
    const b1 = right > bot ? argmin(drop, bot, right) : right;
    if ((b1 - b0) < minFrames || (bot - b0) < 2 || (b1 - bot) < 2) continue;
    // It has to come back up: a lowering to the floor at the end of a set is
    // not a rep.
    const travel = drop[bot] - Math.max(drop[b0], drop[b1]);
    if (travel < c.minDropFrac * 0.6) continue;
    // The arms did it: the elbow folded, or the shoulders closed on the hands.
    const straight = Math.max(elbow[b0], elbow[b1]), bent = elbow[bot];
    const folded = isNum(straight) && isNum(bent) && (straight - bent) >= c.minElbowFlexionDeg;
    const g0 = Math.max(gap[b0], gap[b1]), gb = gap[bot];
    const closed = isNum(g0) && isNum(gb) && g0 > 0 && (g0 - gb) / g0 >= c.minArmShortening;
    if (!folded && !closed) continue;
    // ...with the hands staying where they were.
    let wLo = Infinity, wHi = -Infinity, sLo = Infinity, sHi = -Infinity;
    for (let i = b0; i <= b1; i++) {
      if (isNum(wr[i])) { wLo = Math.min(wLo, wr[i]); wHi = Math.max(wHi, wr[i]); }
      if (isNum(shY[i])) { sLo = Math.min(sLo, shY[i]); sHi = Math.max(sHi, shY[i]); }
    }
    if (isFinite(wHi) && isFinite(sHi) && (wHi - wLo) > c.maxHandTravel * (sHi - sLo)) continue;
    reps.push([b0, bot, b1]);
  }
  return { reps, drop, refused: reps.length ? null : "noPushups" };
}

/** Push-up extras for one rep: shoulder travel (the depth) and, side-on only,
 *  how far the body bent away from a straight line at the hip -- sagging or
 *  piking. Front-on the shoulder-hip-knee angle in the picture is not that
 *  angle, so it is left out rather than flagged as a sag. */
export function pushupMetrics(F, b, pxPerM, { heightM = null, sideOn = true } = {}) {
  const [b0, , b1] = b;
  const sh = interpNan(F.shoulder_cy).slice(b0, b1 + 1).filter(isNum);
  const hip = interpNan(F.hip).slice(b0, b1 + 1).filter(isNum);
  const travel = sh.length ? Math.max(...sh) - Math.min(...sh) : NaN;
  // Metres from body height when it is known: the per-segment scale shrinks
  // with every foreshortened segment, body height from the longest does not.
  const depth = !isNum(travel) ? null
    : heightM > 0 && F._hpx > 0 ? (travel / F._hpx) * heightM
    : pxPerM > 0 ? travel / pxPerM : null;
  return {
    depth_m: depth != null ? +depth.toFixed(3) : null,
    // F.hip is the included shoulder-hip-knee angle: 180 is a straight body.
    body_bend_deg: sideOn && hip.length ? +(180 - Math.min(...hip)).toFixed(1) : null,
  };
}

// ---------------------------------------------------------------------------
// squats
// ---------------------------------------------------------------------------
export const DEFAULT_SQUAT_CFG = {
  minDepthFrac: 0.12, minRepFrames: 12, minKneeFlexionDeg: 45,
  smoothWin: 5, minHipFlexionDeg: 25,
};

export function buildSquatFeatures(poses) {
  const frames = Object.keys(poses).map(Number).sort((a, b) => a - b);
  if (!frames.length) throw new Error("no pose frames");
  const lo = frames[0], hi = frames[frames.length - 1];
  const n = hi - lo + 1;
  const keys = ["hip_cy", "hip_cx", "shoulder_cy", "shoulder_cx",
                "ankle_cy", "ankle_cx", "knee_cy", "knee_cx", "toe_cy", "toe_cx",
                "knee_flex", "hip_flex", "ankle_dorsi", "trunk_lean", "shank_len",
                // Per side. The two-legged tasks average the sides because they
                // are meant to be symmetric; a single-leg squat, a stride and a
                // side step are not, and averaging them destroys the one thing
                // worth measuring. Filled for every squat-like task so the code
                // below can pick per-leg or averaged without a second pass.
                "knee_flex_l", "knee_flex_r", "hip_flex_l", "hip_flex_r",
                "ankle_dorsi_l", "ankle_dorsi_r", "foot_y_l", "foot_y_r",
                "hip_y_l", "hip_y_r"];
  const F = {};
  for (const k of keys) F[k] = new Array(n).fill(NaN);

  for (const fi of frames) {
    const i = fi - lo, lm = poses[fi];
    const ls = lm.left_shoulder, rs = lm.right_shoulder;
    const lh = lm.left_hip, rh = lm.right_hip;
    const lk = lm.left_knee, rk = lm.right_knee;
    const la = lm.left_ankle, ra = lm.right_ankle;
    const lf = lm.left_foot_index, rf = lm.right_foot_index;
    const sh = mid(ls, rs), hp = mid(lh, rh), an = mid(la, ra);
    const kn = mid(lk, rk), ft = mid(lf, rf);
    if (sh) { F.shoulder_cy[i] = sh[1]; F.shoulder_cx[i] = sh[0]; }
    if (hp) { F.hip_cy[i] = hp[1]; F.hip_cx[i] = hp[0]; }
    if (an) { F.ankle_cy[i] = an[1]; F.ankle_cx[i] = an[0]; }
    if (kn) { F.knee_cy[i] = kn[1]; F.knee_cx[i] = kn[0]; }
    if (ft) { F.toe_cy[i] = ft[1]; F.toe_cx[i] = ft[0]; }
    F.knee_flex[i] = 180 - nanmean([angle3(lh, lk, la), angle3(rh, rk, ra)]);
    F.hip_flex[i] = 180 - nanmean([angle3(ls, lh, lk), angle3(rs, rh, rk)]);
    F.ankle_dorsi[i] = 90 - nanmean([angle3(lk, la, lf), angle3(rk, ra, rf)]);
    F.knee_flex_l[i] = 180 - angle3(lh, lk, la);
    F.knee_flex_r[i] = 180 - angle3(rh, rk, ra);
    F.hip_flex_l[i] = 180 - angle3(ls, lh, lk);
    F.hip_flex_r[i] = 180 - angle3(rs, rh, rk);
    F.ankle_dorsi_l[i] = 90 - angle3(lk, la, lf);
    F.ankle_dorsi_r[i] = 90 - angle3(rk, ra, rf);
    // Lowest point of each foot: whichever of ankle and toe is further down the
    // image. Contact is about the foot, not about one landmark on it.
    const fl = [la && la[1], lf && lf[1]].filter(isNum);
    const fr = [ra && ra[1], rf && rf[1]].filter(isNum);
    if (fl.length) F.foot_y_l[i] = Math.max(...fl);
    if (fr.length) F.foot_y_r[i] = Math.max(...fr);
    if (lh) F.hip_y_l[i] = lh[1];
    if (rh) F.hip_y_r[i] = rh[1];
    if (sh && hp) {
      F.trunk_lean[i] = (Math.atan2(sh[0] - hp[0], Math.max(hp[1] - sh[1], 1e-6)) * 180) / Math.PI;
    }
    if (hp && an) F.shank_len[i] = Math.abs(hp[1] - an[1]);
  }

  const standY = nanpercentile(F.hip_cy, 10);
  let scale = nanmedian(F.shank_len);
  if (!(scale > 1e-6)) scale = 1.0;
  F.depth = F.hip_cy.map((y) => (y - standY) / scale);

  F._lo = lo; F._n = n; F._scale = scale; F._standY = standY;
  /* Which way the athlete faces. trunk_lean is signed by IMAGE direction, so
   * without this a squat filmed from the left leans the opposite way to the
   * same squat filmed from the right. */
  F._facing = facingSign(poses);
  /* The athlete's own ankle angle standing still, used as the zero.
   *
   * knee-ankle-toe is not dorsiflexion: the toe landmark sits forward AND
   * below the ankle, so the interior angle is ~110-120 deg with the foot flat
   * and the raw measure reads ~25 deg of PLANTARflexion while standing
   * upright. The offset is the subject's foot geometry, not their ankle, so
   * the angle is referenced to their own quiet stance -- measured over the
   * most upright fifth of the clip, where the knee is least flexed. */
  {
    const kf = interpNan(F.knee_flex);
    const upright = nanpercentile(kf.filter(isNum), 20);
    const at = [];
    for (let i = 0; i < n; i++) if (isNum(kf[i]) && kf[i] <= upright && isNum(F.ankle_dorsi[i])) at.push(F.ankle_dorsi[i]);
    F._ankleRef = at.length ? nanmedian(at) : 0;
  }
  // Frames the tracker actually found a body in. `n` spans the clip and now
  // includes the holes a missed frame leaves, so a coverage measured against
  // n would punish a clip for frames that were never tracked at all.
  F._tracked = frames.length;
  // Floor level in image pixels: the lowest foot position observed.
  // The floor is where the feet spend their time, not the single lowest pixel
  // any foot ever reached. One dropped frame or one crouch put the floor below
  // the feet for the whole clip, and everything after looked airborne.
  const feet = [...F.toe_cy, ...F.ankle_cy].filter(isNum);
  F._floorY = feet.length ? nanpercentile(feet, 97) : 0;
  F._coverage = frames.length / n;
  return F;
}

export function findSquatReps(F, cfg = DEFAULT_SQUAT_CFG) {
  const n = F._n;
  const depth = smooth(interpNan(F.depth), cfg.smoothWin);
  const knee = interpNan(F.knee_flex), hip = interpNan(F.hip_flex);
  const bottoms = localMaxima(depth, cfg.minRepFrames, cfg.minDepthFrac);
  const reps = [];
  for (let k = 0; k < bottoms.length; k++) {
    const bot = bottoms[k];
    const left = k > 0 ? bottoms[k - 1] : 0;
    const right = k < bottoms.length - 1 ? bottoms[k + 1] : n - 1;
    const t0 = bot > left ? argmin(depth, left, bot) : left;
    const t1 = right > bot ? argmin(depth, bot, right) : right;
    if ((knee[bot] - Math.min(knee[t0], knee[t1])) < cfg.minKneeFlexionDeg) continue;
    if ((hip[bot] - Math.min(hip[t0], hip[t1])) < cfg.minHipFlexionDeg) continue;
    if ((t1 - t0) < cfg.minRepFrames) continue;
    if ((bot - t0) < 3 || (t1 - bot) < 3) continue;
    reps.push([t0, bot, t1]);
  }
  return { reps, depth };
}

/**
 * Can the two legs be told apart on this clip?
 *
 * Side-on, the far leg is behind the near one for most of the movement. The
 * pose model still emits landmarks for it, inferred rather than seen, so a
 * left-right difference computed from them is a property of the model, not of
 * the athlete. Front-on, both legs are in view and the sides are real.
 *
 * `frontality` is the shoulder/hip separation over torso length (viewOf):
 * ~0 side-on, large front-on. The same 0.45 boundary that calls a view
 * "frontal" is what makes the sides trustworthy, and the per-side angles must
 * also actually exist on enough frames.
 */
export function sidesSeparable(F, view, t0 = 0, t1 = (F._n || 1) - 1) {
  if (!view || !isNum(view.frontality) || view.frontality < 0.45) return false;
  const have = (a) => {
    if (!a) return 0;
    let k = 0;
    for (let i = t0; i <= t1 && i < a.length; i++) if (isNum(a[i])) k++;
    return k / Math.max(1, t1 - t0 + 1);
  };
  return Math.min(have(F.knee_flex_l), have(F.knee_flex_r)) > 0.6;
}

export function squatRepCoordinates(F, rep, fps, pxPerM, standHipY, midX,
                                    { model = "gpk", ankleValid = true, sides = false } = {}) {
  const [t0, , t1] = rep, lo = F._lo;
  /* `ankleValid` is either true/false for the whole clip or a per-frame mask
   * over the WHOLE clip (index 0 = clip frame 0). A frame the camera could not
   * show the ankle in gets NaN, not a number: the plot then breaks the line
   * there instead of drawing through frames nobody measured. */
  const maskObj = ankleValid && typeof ankleValid === "object" ? ankleValid : null;
  const ankOk = maskObj ? (i) => maskObj[lo + t0 + i] === true
                        : () => ankleValid !== false;
  let anyAnkle = ankleValid !== false;
  if (maskObj) { anyAnkle = false;
    for (let i = 0; i <= t1 - t0; i++) if (maskObj[lo + t0 + i]) { anyAnkle = true; break; } }
  const sl = (a) => interpNan(a).slice(t0, t1 + 1);
  const knee = sl(F.knee_flex), hip = sl(F.hip_flex);
  const ankle = sl(F.ankle_dorsi), lean = sl(F.trunk_lean);
  // Positive = leaning FORWARD, whichever way the athlete faces the camera.
  const fwdLean = lean.map((v) => (F._facing || 1) * v);
  /* Per side when the view allows it (sidesSeparable), both sides from the
   * one measured curve when it does not. The fallback is a copy and is
   * labelled as one everywhere it surfaces -- it is not a measurement of two
   * legs, and presenting it as one would invent an asymmetry. */
  const kneeL = sides ? sl(F.knee_flex_l) : null, kneeR = sides ? sl(F.knee_flex_r) : null;
  const hipL = sides ? sl(F.hip_flex_l) : null, hipR = sides ? sl(F.hip_flex_r) : null;
  const ankL = sides ? sl(F.ankle_dorsi_l) : null, ankR = sides ? sl(F.ankle_dorsi_r) : null;
  const hipY = sl(F.hip_cy), hipX = sl(F.hip_cx), ankleY = sl(F.ankle_cy);
  const times = [], z = [];
  for (let i = t0; i <= t1; i++) { times.push((lo + i) / fps); z.push(0); }
  const sign = KNEE_SIGN[model] ?? -1;
  const hipFlex = clipArr(hip, -20, 130);
  const kneeAng = clipArr(knee, 0, 145).map((v) => sign * v);
  /* A frontal frame pins knee-ankle-toe at the clip bound, and a saturated
   * constant masquerades as data -- so an unmeasurable frame gets NaN and the
   * chart leaves a gap. Zero used to go here and read as a held joint. */
  /* Masked AND unsaturated. The mask is built from the per-frame median of the
   * two sides, while the feature here is their mean after interpolation, so a
   * frame can clear the mask and still land on the clip bound. A value sitting
   * exactly on +-40 is the bound talking, not the ankle, so it goes too. */
  const maskAnk = (arr) => clipArr(arr, -40, 40)
    .map((v, i) => (ankOk(i) && Math.abs(v) < 40 ? v : NaN));
  /* Referenced to quiet standing (see F._ankleRef), so 0 is this athlete's
   * own neutral ankle and the sign means what OpenSim thinks it means. */
  const aRef = F._ankleRef || 0;
  const deRef = (arr) => arr.map((v) => (isNum(v) ? v - aRef : v));
  const ankleAng = anyAnkle ? maskAnk(deRef(ankle)) : ankle.map(() => NaN);
  return {
    times,
    coords: {
      pelvis_tx: z,
      // ABSOLUTE height above the floor, not a displacement: OpenSim's
      // pelvis_ty is the pelvis origin height (GPK defaults to 0.93 m), so a
      // displacement starting near zero drops the model through the floor.
      pelvis_ty: ankleY.map((ay, i) => (ay - hipY[i]) / pxPerM + ANKLE_JOINT_HEIGHT_M),
      pelvis_tz: hipX.map((x) => (x - midX) / pxPerM),
      hip_flexion_r: sides ? clipArr(hipR, -20, 130) : hipFlex,
      hip_flexion_l: sides ? clipArr(hipL, -20, 130) : hipFlex,
      knee_angle_r: sides ? clipArr(kneeR, 0, 145).map((v) => sign * v) : kneeAng,
      knee_angle_l: sides ? clipArr(kneeL, 0, 145).map((v) => sign * v) : kneeAng,
      ankle_angle_r: sides && anyAnkle ? maskAnk(deRef(ankR)) : ankleAng,
      ankle_angle_l: sides && anyAnkle ? maskAnk(deRef(ankL)) : ankleAng,
      /* The whole measured trunk lean goes in the PELVIS, and the lumbar stays
       * at zero.
       *
       * One camera sees a single trunk line, shoulder to hip. It cannot tell a
       * pelvis that tilted from a spine that flexed, so splitting the lean
       * between the two would be inventing the split. Driving the pelvis and
       * leaving the lumbar at its default puts the torso where the camera
       * actually saw it, and hip_flexion -- measured trunk-to-thigh -- is then
       * exactly what OpenSim wants, femur relative to pelvis.
       *
       * This column used to be the lean with its sign flipped and the pelvis
       * left at zero, which stood the model upright and leaned it BACKWARDS by
       * up to the 30 deg clip: a squat loaded in OpenSim looked like someone
       * reclining with their knees up. */
      pelvis_tilt: clipArr(fwdLean.map((v) => -v), -90, 90),
      lumbar_extension: z,
    },
    /* Whether the two sides above are two measurements or one copied twice.
     * Everything downstream that compares sides must check this first. */
    sidesMeasured: !!sides,
  };
}

export function squatReferencePositions(F) {
  return [F._standY, nanmedian(interpNan(F.hip_cx))];
}

// ---------------------------------------------------------------------------
// neck (close-up cervical range of motion)
// ---------------------------------------------------------------------------
// Coordinate ranges in bas_v3 / gwen_v3, degrees. Used to split a measured
// angle between the two cervical joints and to clip each to its own limit.
export const NECK_RANGES = {
  pitch1: [-16, 24], pitch2: [-33, 48],
  roll1: [-6, 6],    roll2: [-33, 33],
  yaw1: [-38, 38],   yaw2: [-27, 27],
};
export const NECK_DRIVEN_COORDS = ["pitch1", "roll1", "yaw1", "pitch2", "roll2", "yaw2"];
export const DEFAULT_NECK_CFG = { minExcursionDeg: 20, minRepFrames: 10, smoothWin: 5 };

export function buildNeckFeatures(poses) {
  /* Only head and shoulder landmarks: designed for a camera near the face,
     where hips and knees are out of frame and MediaPipe's estimates of them
     are guesses. */
  const frames = Object.keys(poses).map(Number).sort((a, b) => a - b);
  if (!frames.length) throw new Error("no pose frames");
  const lo = frames[0], hi = frames[frames.length - 1], n = hi - lo + 1;
  const F = {};
  for (const k of ["pitch", "yaw", "roll", "head_px", "shoulder_cy", "hip_cy"]) {
    F[k] = new Array(n).fill(NaN);
  }
  for (const fi of frames) {
    const i = fi - lo, lm = poses[fi];
    const le = lm.left_ear, re = lm.right_ear, nose = lm.nose;
    const ls = lm.left_shoulder, rs = lm.right_shoulder;
    const sh = mid(ls, rs), hp = mid(lm.left_hip, lm.right_hip);
    if (sh) F.shoulder_cy[i] = sh[1];
    if (hp) F.hip_cy[i] = hp[1];
    if (!(le && re && nose)) continue;

    const em = [(le[0] + re[0]) / 2, (le[1] + re[1]) / 2];
    const ev = [re[0] - le[0], re[1] - le[1]];
    const el = Math.hypot(ev[0], ev[1]);
    if (el < 1e-6) continue;
    F.head_px[i] = el;
    const ux = ev[0] / el, uy = ev[1] / el;
    const dx = nose[0] - em[0], dy = nose[1] - em[1];
    // Yaw: nose slides along the ear axis as the head turns.
    const along = dx * ux + dy * uy;
    F.yaw[i] = -(Math.asin(Math.max(-1, Math.min(1, along / (el * 0.9)))) * 180) / Math.PI;
    // Pitch: nose above/below the ear line.
    const perp = dx * -uy + dy * ux;
    F.pitch[i] = (Math.atan2(perp, el * 0.75) * 180) / Math.PI - 35;
    // Roll: ear line tilted against the shoulder line.
    const ea = (Math.atan2(ev[1], ev[0]) * 180) / Math.PI;
    if (ls && rs) {
      const sa = (Math.atan2(rs[1] - ls[1], rs[0] - ls[0]) * 180) / Math.PI;
      // Wrapped into [-180, 180). JS `%` keeps the sign of the dividend, so the
      // old ((d + 180) % 360) - 180 returned -359 deg whenever the ear line sat
      // just past -180 and the shoulder line just short of +180 -- which is a
      // level head facing the camera. A held head then read as flipping
      // between 0 and -360, and the detector cut those flips into "movements"
      // (Bas's isometric hold, 2026-10-01: four reps, side bend -39 +- 18 deg).
      F.roll[i] = ((((ea - sa + 180) % 360) + 360) % 360) - 180;
    } else {
      // No shoulders: the ear line against the horizontal. Facing the camera
      // the ear line points ~180 deg (the right ear is on the image's left),
      // mirrored ~0 deg; fold both so a level head reads 0.
      let r = ((((ea + 180) % 360) + 360) % 360) - 180;
      if (r > 90) r -= 180; else if (r < -90) r += 180;
      F.roll[i] = r;
    }
  }
  let scale = nanmedian(F.head_px);
  if (!(scale > 1e-6)) scale = 1;
  F._lo = lo; F._n = n; F._scale = scale; F._coverage = frames.length / n;
  return F;
}

export function findNeckReps(F, cfg = DEFAULT_NECK_CFG) {
  let axis = "pitch", best = -1, v = null;
  for (const k of ["pitch", "yaw", "roll"]) {
    const a = smooth(interpNan(F[k]), cfg.smoothWin);
    const r = a.length ? Math.max(...a) - Math.min(...a) : 0;
    if (r > best) { best = r; axis = k; v = a; }
  }
  const n = v ? v.length : 0;
  if (!v || n < cfg.minRepFrames || best < cfg.minExcursionDeg) {
    return { reps: [], depth: v || [], axis };
  }
  const midv = (Math.max(...v) + Math.min(...v)) / 2;
  const away = v.map((x) => Math.abs(x - midv) > best * 0.30);
  const reps = [];
  let i = 0;
  while (i < n) {
    if (!away[i]) { i++; continue; }
    let j = i;
    while (j < n && away[j]) j++;
    if (j - i >= cfg.minRepFrames) {
      let ext = i, bestd = -1;
      for (let k = i; k < j; k++) {
        const d = Math.abs(v[k] - midv);
        if (d > bestd) { bestd = d; ext = k; }
      }
      const a = Math.max(0, i - 2), b = Math.min(n - 1, j + 1);
      if (ext - a >= 2 && b - ext >= 2) reps.push([a, ext, b]);
    }
    i = j;
  }
  return { reps, depth: v, axis };
}

export function neckRepCoordinates(F, rep, fps) {
  const [t0, , t1] = rep, lo = F._lo;
  const sl = (a) => interpNan(a).slice(t0, t1 + 1);
  const pitch = sl(F.pitch), yaw = sl(F.yaw), roll = sl(F.roll);
  const times = [];
  for (let i = t0; i <= t1; i++) times.push((lo + i) / fps);
  // Share one measured angle between the two cervical joints in proportion to
  // their ranges, so neither is driven past what the model allows.
  const split = (val, upper, lower) => {
    const [lu, hu] = NECK_RANGES[upper], [ll, hl] = NECK_RANGES[lower];
    const su = hu - lu, slw = hl - ll, f = su / Math.max(1e-6, su + slw);
    return [val.map((x) => clip(x * f, lu, hu)),
            val.map((x) => clip(x * (1 - f), ll, hl))];
  };
  const [p1, p2] = split(pitch, "pitch1", "pitch2");
  const [r1, r2] = split(roll, "roll1", "roll2");
  const [y1, y2] = split(yaw, "yaw1", "yaw2");
  return { times, coords: { pitch1: p1, pitch2: p2, roll1: r1, roll2: r2,
                            yaw1: y1, yaw2: y2 } };
}

export function neckReferencePositions() { return [0, 0]; }

// ---------------------------------------------------------------------------
// scaling and export
// ---------------------------------------------------------------------------
const SEGMENT_PAIRS = {
  trunk: [["left_shoulder", "left_hip"], ["right_shoulder", "right_hip"]],
  thigh: [["left_hip", "left_knee"], ["right_hip", "right_knee"]],
  shank: [["left_knee", "left_ankle"], ["right_knee", "right_ankle"]],
  upper_arm: [["left_shoulder", "left_elbow"], ["right_shoulder", "right_elbow"]],
  forearm: [["left_elbow", "left_wrist"], ["right_elbow", "right_wrist"]],
};

export function computePxPerM(poses, heightM, fractions = null) {
  const fr = { ...DEFAULT_FRACTIONS, ...(fractions || {}) };
  const ests = [], detail = {};
  for (const [seg, pairs] of Object.entries(SEGMENT_PAIRS)) {
    const lengths = [];
    for (const lm of Object.values(poses)) {
      for (const [a, b] of pairs) {
        const L = segLen(lm, a, b);
        if (isNum(L)) lengths.push(L);
      }
    }
    if (!lengths.length) continue;
    const medPx = nanmedian(lengths);
    const metric = fr[seg] * heightM;
    const est = medPx / metric;
    ests.push(est);
    detail[seg] = { median_px: medPx, metric_m: metric, px_per_m: est };
  }
  if (!ests.length) throw new Error("no usable segments for pixel scaling");
  return { pxPerM: nanmedian(ests), detail };
}

/**
 * Per frame: can this frame's ankle angle be believed?
 *
 * Dorsiflexion is a rotation in the sagittal plane, so a frame shot face-on is
 * looking down that plane edge-on and the knee-ankle-toe angle is a projection
 * of a rotation the camera cannot see. Two more ways a frame fails: the foot
 * pointing at or away from the lens flattens the angle toward 180 deg, and an
 * implied dorsiflexion outside roughly +-40 deg is past any real ankle, so the
 * export would flatline on its clip bound.
 *
 * Keyed by FRAME INDEX, the same keys `poses` has -- not a dense array.
 * Feature arrays span lo..hi including the holes a missed frame leaves, so a
 * dense array in pose order would slide out of step with them on any clip the
 * tracker dropped frames from.
 */
export function ankleValidMask(poses, torsoPx = null) {
  const vals = Object.values(poses);
  let torso = torsoPx;
  if (!isNum(torso)) {
    const ts = [];
    for (const lm of vals) {
      const sh = mid(lm.left_shoulder, lm.right_shoulder), hp = mid(lm.left_hip, lm.right_hip);
      if (sh && hp) ts.push(Math.hypot(sh[0] - hp[0], sh[1] - hp[1]));
    }
    torso = ts.length ? nanmedian(ts) : 1;
  }
  const out = {};
  for (const [key, lm] of Object.entries(poses)) out[key] = (() => {
    const ls = lm.left_shoulder, rs = lm.right_shoulder;
    if (!ls || !rs || !(torso > 1e-6)) return false;
    const fr = Math.abs(ls[0] - rs[0]) / torso;
    if (!isNum(fr) || fr >= 0.45) return false;                 // frontal: not visible
    const as = [];
    for (const side of ["left", "right"]) {
      const a = angle3(lm[`${side}_knee`], lm[`${side}_ankle`], lm[`${side}_foot_index`]);
      if (isNum(a)) as.push(a);
    }
    if (!as.length) return false;
    const interior = nanmedian(as);
    if (!isNum(interior) || interior >= 155) return false;      // degenerate
    return Math.abs(90 - interior) < 40;                        // within a real ankle
  })();
  return out;
}

export function viewQuality(poses) {
  /* How side-on the camera is, and whether the feet are usable.
     Every angle here is SAGITTAL and only meaningful from the side. Filmed
     face-on, knee and hip still produce plausible-looking numbers while
     measuring something else, and the ankle degenerates completely. */
  const seps = [], torsos = [], ankles = [];
  for (const lm of Object.values(poses)) {
    const ls = lm.left_shoulder, rs = lm.right_shoulder;
    const sh = mid(ls, rs), hp = mid(lm.left_hip, lm.right_hip);
    if (ls && rs) seps.push(Math.abs(ls[0] - rs[0]));
    if (sh && hp) torsos.push(Math.hypot(sh[0] - hp[0], sh[1] - hp[1]));
    for (const side of ["left", "right"]) {
      const a = angle3(lm[`${side}_knee`], lm[`${side}_ankle`], lm[`${side}_foot_index`]);
      if (isNum(a)) ankles.push(a);
    }
  }
  const torso = torsos.length ? nanmedian(torsos) : 1;
  const frontality = seps.length && torso > 1e-6 ? nanmedian(seps) / torso : NaN;
  const medAnkle = ankles.length ? nanmedian(ankles) : NaN;
  const view = !isNum(frontality) ? "unknown"
    : frontality < 0.30 ? "sagittal" : frontality < 0.45 ? "oblique" : "frontal";
  /* Is the ankle angle a measurement or an artefact of the projection?
   *
   * Three ways it can fail, and the first two used to be missed:
   *
   * 1. THE VIEW. Dorsiflexion is a rotation in the sagittal plane. Filmed
   *    front-on you are looking down that plane edge-on, so the knee-ankle-toe
   *    angle is a projection of a rotation the camera cannot see. No threshold
   *    on the angle itself rescues that, so a frontal view disqualifies the
   *    ankle outright.
   * 2. SATURATION. A real ankle lives inside roughly +-40 deg, which is why
   *    the export clips there. When most frames land OUTSIDE that range the
   *    clip stops being a safety rail and becomes the signal: the export
   *    flatlines on the bound and reads as a held joint. Measured on the
   *    unclipped value, so the check cannot be fooled by its own clipping.
   * 3. DEGENERACY. The foot pointing straight at or away from the lens
   *    flattens knee-ankle-toe toward 180 deg (the original check).
   */
  const dorsi = ankles.map((a) => 90 - a);
  const saturated = dorsi.length
    ? dorsi.filter((v) => Math.abs(v) >= 40).length / dorsi.length : 1;
  /* Decided PER FRAME, not once for the clip.
   *
   * A person can turn mid-trial: stand facing the camera, turn side-on, turn
   * back. One verdict for the whole clip threw away the stretch where the
   * ankle was perfectly measurable, because the median view was frontal. The
   * frame is the unit the projection argument actually applies to. */
  const mask = ankleValidMask(poses, torso);
  const keys = Object.keys(mask);
  const validFrac = keys.length ? keys.filter((k) => mask[k]).length / keys.length : 0;
  return {
    frontality: isNum(frontality) ? +frontality.toFixed(3) : null,
    view,
    // Worth reporting at all: enough frames to show a stretch of real ankle.
    ankle_usable: validFrac >= 0.15,
    ankle_valid_frac: +validFrac.toFixed(2),
    ankle_mask: mask,
    ankle_saturated_frac: +saturated.toFixed(2),
    median_ankle_interior_deg: isNum(medAnkle) ? +medAnkle.toFixed(1) : null,
  };
}

export function writeMot(name, columns, times, coords) {
  const cols = ["time", ...columns];
  const lines = [name, "version=1", `nRows=${times.length}`,
                 `nColumns=${cols.length}`, "inDegrees=yes", "endheader",
                 cols.join("\t")];
  for (let i = 0; i < times.length; i++) {
    const row = [times[i], ...columns.map((c) => (coords[c] ? coords[c][i] : 0))];
    lines.push(row.map((v) => v.toFixed(8).padStart(16)).join("\t"));
  }
  return lines.join("\n") + "\n";
}

export function jointPositionsM(F, rep, pxPerM, floorY) {
  /* Landmark positions for one rep in METRES, world frame, y UP.
     Image y grows downward and the floor is the lowest observed foot position,
     so this flips and offsets into a physical frame the dynamics can use. */
  const [t0, , t1] = rep;
  const grab = (xk, yk) => {
    const x = interpNan(F[xk]).slice(t0, t1 + 1);
    const y = interpNan(F[yk]).slice(t0, t1 + 1);
    return x.map((v, i) => [v / pxPerM, (floorY - y[i]) / pxPerM]);
  };
  return {
    ankle: grab("ankle_cx", "ankle_cy"), knee: grab("knee_cx", "knee_cy"),
    hip: grab("hip_cx", "hip_cy"), shoulder: grab("shoulder_cx", "shoulder_cy"),
    toe: grab("toe_cx", "toe_cy"),
  };
}

/* A runner crossing the frame: the scale is measured EVERY frame instead of once.
 *
 * Moving towards or away from the camera changes the pixels per metre, and a
 * single pxPerM then turns that into fake vertical and fore-aft acceleration,
 * which inverse dynamics reads as ground reaction. The leg itself is a ruler
 * that travels with the athlete: thigh + shank in pixels, smoothed over about
 * a second (the distance changes slowly; the leg's own bending averages out
 * over a stride), gives each frame its own scale. Positions are then built
 * relative to the hip in that frame's scale, and the hip is carried forward by
 * its frame-to-frame displacement in the scale of the frame it happened in, and
 * up from a floor that is also found locally (the lowest foot within +-0.6 s)
 * -- so neither the drift in scale nor the far end of the frame being lower in
 * the picture becomes an acceleration. */
export function travelScale(F, pxPerM, fps) {
  const hx = interpNan(F.hip_cx), hy = interpNan(F.hip_cy), kx = interpNan(F.knee_cx), ky = interpNan(F.knee_cy);
  const ax = interpNan(F.ankle_cx), ay = interpNan(F.ankle_cy), n = hx.length;
  const leg = Array.from({ length: n }, (_, i) => Math.hypot(hx[i] - kx[i], hy[i] - ky[i]) + Math.hypot(kx[i] - ax[i], ky[i] - ay[i]));
  const win = (arr, h, fn) => arr.map((_, i) => fn(arr.slice(Math.max(0, i - h), Math.min(n, i + h + 1)).filter(Number.isFinite)));
  const med = (a) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
  const mean = (a) => (a.length ? a.reduce((s2, v) => s2 + v, 0) / a.length : NaN);
  const h = Math.max(2, Math.round(0.5 * fps));
  const legS = win(win(leg, h, med), h, mean), ref = med(legS.filter(Number.isFinite));
  const s = legS.map((v) => (Number.isFinite(v) && ref > 0 ? pxPerM * v / ref : pxPerM));
  const foot = Array.from({ length: n }, (_, i) => Math.max(...[ay[i], F.toe_cy ? interpNan(F.toe_cy)[i] : NaN].filter(Number.isFinite)));
  const floor = win(foot, Math.max(2, Math.round(0.6 * fps)), (a) => (a.length ? Math.max(...a) : NaN));
  const X = new Float64Array(n);
  for (let i = 1; i < n; i++) X[i] = X[i - 1] + (hx[i] - hx[i - 1]) / ((s[i] + s[i - 1]) / 2);
  const Y = Float64Array.from({ length: n }, (_, i) => (floor[i] - hy[i]) / s[i]);
  return { s, hipX: X, hipY: Y, hx, hy, scaleRange: [Math.min(...s), Math.max(...s)] };
}
/** jointPositionsM for a travelling athlete: each frame in its own scale, about the carried-forward hip. */
export function jointPositionsTravel(F, rep, T) {
  const [t0, , t1] = rep;
  const grab = (xk, yk) => {
    const x = interpNan(F[xk]), y = interpNan(F[yk]), out = [];
    for (let i = t0; i <= t1; i++) out.push([T.hipX[i] + (x[i] - T.hx[i]) / T.s[i], T.hipY[i] + (T.hy[i] - y[i]) / T.s[i]]);
    return out;
  };
  return {
    ankle: grab("ankle_cx", "ankle_cy"), knee: grab("knee_cx", "knee_cy"),
    hip: grab("hip_cx", "hip_cy"), shoulder: grab("shoulder_cx", "shoulder_cy"),
    toe: grab("toe_cx", "toe_cy"),
  };
}

// ---------------------------------------------------------------------------
// orchestration
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// vertical jumps: countermovement (CMJ) and squat jump (SJ)
// ---------------------------------------------------------------------------
/* A jump is the one task here with a FLIGHT phase, and that is what makes it
 * findable: during a squat the feet never leave the floor, so a foot rise of
 * more than a few centimetres is not ambiguous. It is also what makes the
 * height computable, by two independent routes that are worth reporting
 * separately because they fail in different ways.
 *
 *   flight time    h = g t^2 / 8. The textbook method. It assumes the body is
 *                  in the same posture at take-off and at touch-down; land
 *                  with more knee flexion than you took off with and it
 *                  overestimates. Its resolution is the frame rate: one frame
 *                  of error at 30 fps is about 2 cm at a 40 cm jump, 1 cm at
 *                  60 fps. Reported with that uncertainty attached.
 *
 *   COM rise       how far the hip centre actually travelled, in metres,
 *                  from take-off to the apex. No posture assumption, but it
 *                  inherits every bit of pose jitter and the pixel-to-metre
 *                  scale, and the hip is not the whole-body centre of mass.
 *
 * They usually disagree by a few centimetres. That disagreement is information
 * about the jump, not an error to hide, so both are shown.
 */
export const DEFAULT_JUMP_CFG = {
  smoothWin: 3,
  // Foot rise that counts as airborne, as a fraction of F._scale, so it scales
  // with the athlete and the camera distance.
  //
  // F._scale is the median HIP-TO-ANKLE distance -- standing hip height, about
  // 0.95 m on a 1.81 m athlete -- not the shank. Reading it as a shank made
  // every threshold here 2.3x what was intended: the take-off edge sat at 4.8
  // cm instead of 2 cm, so the first airborne frames were missed and the flight
  // came up 3 cm short at 60 fps. 0.07 is about 6.6 cm: above heel lift in a
  // deep squat, below any real flight.
  liftFrac: 0.07,
  // The threshold that FINDS a jump is the wrong one to TIME it with. Timing
  // from the moment the foot passes 6 cm cost 30% of the flight in testing
  // (0.35 s measured against 0.50 s true), because the foot spends real time
  // between the floor and 6 cm at both ends. So the edges are located at a
  // near-floor threshold instead, and the crossing is interpolated between
  // frames -- which also buys back most of the frame-rate resolution.
  // About 1.4 cm of hip height: above pose jitter, low enough that the first
  // airborne frames are not skipped. What actually caused the 0.4 s flight to
  // be read as 1.99 s -- a 48 cm jump as 484 cm -- was not this threshold but
  // the walk out to it running unbounded to the ends of the window. The walk
  // is capped now, so the edge can stay where the physics wants it.
  edgeFrac: 0.015,
  maxEdgeWalkS: 0.10,   // the foot clears 2 cm in a frame or two, not in half a second
  /* Flight bounds in SECONDS, not frames. In frames they meant 0.07-2.0 s at
   * 30 fps and 0.03-1.0 s at 60 -- so the same wobble that was too short to be
   * a jump on one phone became a jump on another, and a long hang was cut.
   * minFlightFrames is still honoured as an absolute floor: a flight seen in
   * one frame is not a flight whatever the rate. */
  minFlightS: 0.067,
  maxFlightS: 2.0,
  minFlightFrames: 2,     // 2 frames at 30 fps is a 6.7 cm jump -- the floor
  // A countermovement is a dip below the starting hip height, as a fraction of
  // shank length. 0.08 is about 3 cm, past pose jitter.
  dipFrac: 0.08,
  preRollFrames: 45,      // how far back to look for the start of the movement
  postRollFrames: 30,
  /* Everything here is measured from the FEET, so the feet have to be in the
   * picture. MediaPipe reports a position for every landmark whether or not it
   * can see it, and an off-screen ankle comes back as a confident guess that
   * drifts -- which reads as flight. Below this fraction of frames with a
   * usable foot, a jump is not measurable from this clip and saying so is the
   * only honest output. */
  minFootCoverage: 0.9,
  /* A hard physical ceiling. The best standing vertical jumps ever recorded
   * are a little over a metre; anything past this is not a jump that was
   * mismeasured, it is not a jump. */
  maxHeightM: 1.10,
  /* The two heights are independent -- flight time knows nothing about the
   * pixel scale, hip rise knows nothing about gravity -- so on a clean clip
   * they agree within a few centimetres. A factor of 1.5 is already far outside
   * that. */
  maxHeightRatio: 1.5,
  /* Two physical tests that a squat cannot pass, however the foot signal
   * misbehaves. A frontal-view squat produced three "squat jumps" with peak
   * moments of 77 kN.m, and no threshold on the FEET alone was ever going to
   * stop it -- the feet are exactly what the camera sees worst.
   *
   *   the hip must leave the ground   during flight the hip has to rise above
   *   the highest it reached with the feet down. In a squat it never does; the
   *   hip only ever goes lower than standing.
   *
   *   the hip must be in free fall    fit the hip's path during flight and its
   *   acceleration must be about g. A body in the air has no choice about
   *   this; a body squatting has no reason to obey it.
   */
  minApexRiseFrac: 0.03,   // ~3 cm of hip height above the standing reference
  freeFallMin: 4.0,        // m/s^2 -- wide, because pxPerM and pose both wobble
  freeFallMax: 20.0,
  freeFallMinFrames: 5,
};

export function buildJumpFeatures(poses) {
  const F = buildSquatFeatures(poses);
  // Height of the LOWEST part of the foot above the floor, in pixels. The
  // floor is the lowest foot position seen anywhere in the clip, which for a
  // jump is a stance frame -- the athlete is on the ground far more of the
  // time than in the air.
  const n = F._n;
  F.foot_rise = new Array(n).fill(NaN);
  // The same lowest-foot position in image pixels, NaN where the tracker lost
  // the foot. The jump detector measures it against a LOCAL floor (jumpSignals
  // below); foot_rise, against the one clip-wide floor, is kept for the
  // callers that only need "roughly how high are the feet".
  F.foot_low = new Array(n).fill(NaN);
  let seen = 0;
  for (let i = 0; i < n; i++) {
    const a = F.ankle_cy[i], t = F.toe_cy[i];
    const low = Math.max(isNum(a) ? a : -Infinity, isNum(t) ? t : -Infinity);
    if (Number.isFinite(low)) { F.foot_rise[i] = F._floorY - low; F.foot_low[i] = low; seen++; }
  }
  // Of the frames that HAVE a body, how many have a foot. This used to be
  // measured against every frame in the clip's span, which was the same number
  // until missed frames started being kept as holes (live recording, Sep 2026).
  // After that a clip where the tracker lost the body for a tenth of the frames
  // -- ordinary on a phone, and likeliest mid-jump -- was refused outright with
  // "the feet were not in the picture", which was not what had happened.
  F._footCoverage = F._tracked ? seen / F._tracked : (n ? seen / n : 0);
  F._trackCoverage = n ? (F._tracked ?? n) / n : 1;
  return F;
}

/* ---- where the floor is, jump by jump --------------------------------------
 *
 * The first version measured every foot against ONE floor for the whole clip:
 * the 97th percentile of every foot position seen. Both halves of that failed
 * on real clips, and a simulated phone recording (tests/jump_sim.mjs) shows
 * each failure on demand:
 *
 *   jitter   the 97th percentile of a wobbling landmark is its wobble's lower
 *            extreme, a centimetre or two BELOW where the foot actually rests.
 *            A standing foot then reads as a little airborne, the take-off and
 *            touch-down edges walk outward into the stance, and every flight is
 *            too long: +7 cm of height on average at ordinary jitter, +22 cm at
 *            worst.
 *   drift    athletes creep between jumps, and a few centimetres nearer the
 *            camera moves the feet down the picture. Against a fixed floor the
 *            standing feet of a later jump sit above it for seconds at a time --
 *            a "flight" too long to be one, so the jump was thrown away. One in
 *            five jumps went missing that way.
 *
 * So the floor is found where the feet are: first roughly (a rolling median,
 * which is the ground whenever the feet spend most of a second on it), then
 * exactly, as the median foot position of each separate stretch of standing
 * between flights. A flight runs from one stretch's floor to the next one's.
 * The detection threshold is raised to sit above this clip's own jitter.
 */
function rollingMedian(arr, half) {
  const n = arr.length, out = new Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const w = [];
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
      if (isNum(arr[j])) w.push(arr[j]);
    }
    if (w.length) { w.sort((a, b) => a - b); out[i] = w[w.length >> 1]; }
  }
  return out;
}

export function jumpSignals(F, cfg = DEFAULT_JUMP_CFG) {
  if (F._jumpSig && F._jumpSig.cfg === cfg) return F._jumpSig;
  const n = F._n, fps = F._fps || 30, scale = F._scale || 1;
  let low = F.foot_low || F.foot_rise.map((r) => (isNum(r) ? F._floorY - r : NaN));
  let observed = low.map(isNum);
  /* One landmark, not whichever is lowest this frame.
   *
   * "Lowest point of the foot" is the toe for the whole of a jump -- flat,
   * on the toes, and in the air. But when the tracker drops the toe and keeps
   * the ankle, the lowest point it has is the ankle, 7 cm higher on a flat
   * foot and 12 on a pointed one: a spike of that size in the middle of the
   * flight, which is what threw the timing off by up to 11 cm of height. So
   * where the toe is usually seen, the toe is the signal; a frame with only
   * the ankle is bridged with the toe-to-ankle offset from the frames around
   * it, and left out of anything that times the flight. */
  const toe = F.toe_cy, ank = F.ankle_cy;
  if (toe && ank && toe.filter(isNum).length >= 0.5 * n) {
    const off = toe.map((t, i) => (isNum(t) && isNum(ank[i]) ? t - ank[i] : NaN));
    const offS = off.some(isNum) ? interpNan(rollingMedian(off, Math.max(2, Math.round(0.25 * fps)))) : off.map(() => 0);
    low = toe.map((t, i) => (isNum(t) ? Math.max(t, isNum(ank[i]) ? ank[i] : -Infinity)
                                      : isNum(ank[i]) ? ank[i] + Math.max(0, offS[i]) : NaN));
    observed = toe.map(isNum);
  }
  // Pass 1: a rough floor, good enough to find the flights.
  const rough = interpNan(rollingMedian(low, Math.max(5, Math.round(fps))));
  const lowI = interpNan(low);
  const rise1 = smooth(rough.map((f, i) => f - lowI[i]), cfg.smoothWin);
  const lift = cfg.liftFrac * scale;
  const pad = Math.max(2, Math.round(0.05 * fps));
  const airish = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (rise1[i] > lift) for (let k = Math.max(0, i - pad); k <= Math.min(n - 1, i + pad); k++) airish[k] = true;
  }
  // Pass 2: each stretch of standing gets its own floor.
  const segs = [];
  for (let i = 0; i < n;) {
    if (airish[i]) { i++; continue; }
    let j = i;
    while (j + 1 < n && !airish[j + 1]) j++;
    const v = [];
    for (let k = i; k <= j; k++) if (observed[k]) v.push(low[k]);
    segs.push({ a: i, b: j, floor: v.length ? nanmedian(v) : NaN });
    i = j + 1;
  }
  const floor = rough.slice();
  for (const sg of segs) if (isNum(sg.floor)) for (let k = sg.a; k <= sg.b; k++) floor[k] = sg.floor;
  // Across a flight, from the floor it left to the floor it came down on.
  for (let q = 0; q + 1 < segs.length; q++) {
    const A = segs[q], B = segs[q + 1];
    if (!isNum(A.floor) || !isNum(B.floor)) continue;
    for (let k = A.b + 1; k < B.a; k++) {
      floor[k] = A.floor + (B.floor - A.floor) * (k - A.b) / (B.a - A.b);
    }
  }
  const riseRaw = floor.map((f, i) => f - lowI[i]);
  // This clip's own jitter, from the standing frames: robust SD of the foot
  // about its floor.
  const dev = [];
  for (const sg of segs) {
    for (let k = sg.a; k <= sg.b; k++) if (observed[k]) dev.push(Math.abs(low[k] - sg.floor));
  }
  const sigma = dev.length ? 1.4826 * nanmedian(dev) : 0;
  const sig = {
    cfg, fps, observed, floor, riseRaw, sigma,
    rise: smooth(riseRaw, cfg.smoothWin),
    thresh: Math.max(lift, 4 * sigma),
    edge: Math.max(cfg.edgeFrac * scale, 2.5 * sigma),
    segs,
  };
  F._jumpSig = sig;
  return sig;
}

/** Least-squares y = c0 + c1 x + c2 x^2. Null if singular. */
export function fitParabola(xs, ys) {
  let n0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i], y = ys[i];
    if (!isNum(x) || !isNum(y)) continue;
    const x2 = x * x;
    n0++; s1 += x; s2 += x2; s3 += x2 * x; s4 += x2 * x2; t0 += y; t1 += x * y; t2 += x2 * y;
  }
  if (n0 < 3) return null;
  const M = [[n0, s1, s2, t0], [s1, s2, s3, t1], [s2, s3, s4, t2]];
  for (let c = 0; c < 3; c++) {
    let piv = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) return null;
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k];
    }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

/** Contiguous runs where the feet are off the floor. */
function flightRuns(rise, thresh, cfg, fps = 30) {
  const lo = Math.max(cfg.minFlightFrames, Math.round((cfg.minFlightS ?? 0.067) * fps));
  const hi = Math.max(lo, Math.round((cfg.maxFlightS ?? 2) * fps));
  const runs = [];
  let start = -1;
  for (let i = 0; i < rise.length; i++) {
    const air = rise[i] > thresh;
    if (air && start < 0) start = i;
    if ((!air || i === rise.length - 1) && start >= 0) {
      const end = air ? i : i - 1;
      const len = end - start + 1;
      if (len >= lo && len <= hi) {
        runs.push([start, end]);
      }
      start = -1;
    }
  }
  return runs;
}

/** One "rep" per jump: [start of movement, take-off, end of landing]. */
export function findJumpReps(F, cfg = DEFAULT_JUMP_CFG) {
  const n = F._n;
  // No feet, no jump. Refusing is the answer here, not a number with a
  // caveat: with the ankles off-screen every quantity below is measuring
  // MediaPipe's imagination.
  if ((F._footCoverage ?? 1) < cfg.minFootCoverage) {
    return { reps: [], rise: [], refused: "feet" };
  }
  const sig = jumpSignals(F, cfg);
  const rise = sig.rise;
  const hipY = smooth(interpNan(F.hip_cy), cfg.smoothWin);
  const thresh = sig.thresh;
  const reps = [];
  let prevEnd = -1;
  const runs = flightRuns(rise, thresh, cfg, F._fps || 30);
  /* How high the hip gets while the feet are demonstrably on the floor. The
   * 10th percentile rather than the minimum, so one noisy frame cannot raise
   * the bar the jump has to clear. Taken from the stretch of standing just
   * before THIS jump: an athlete who has crept toward the camera stands lower
   * in the picture than they did three jumps ago, and a clip-wide reference
   * would make a real jump look like it never left the ground. */
  const edge = sig.edge;
  const standRefBefore = (a) => {
    const sg = [...sig.segs].reverse().find((q) => q.b < a) || sig.segs[0];
    const v = [];
    if (sg) for (let i = sg.a; i <= sg.b; i++) if (!(rise[i] > edge) && isNum(hipY[i])) v.push(hipY[i]);
    if (!v.length) for (let i = 0; i < n; i++) if (!(rise[i] > edge) && isNum(hipY[i])) v.push(hipY[i]);
    return v.length ? nanpercentile(v, 10) : -Infinity;
  };

  for (let ri = 0; ri < runs.length; ri++) {
    const [a, b] = runs[ri];
    const standRef = standRefBefore(a);
    // Smaller y is higher on screen: the apex must beat the standing reference.
    let apexY = Infinity;
    for (let i = a; i <= b; i++) if (isNum(hipY[i]) && hipY[i] < apexY) apexY = hipY[i];
    if (!(standRef - apexY > cfg.minApexRiseFrac * (F._scale || 1))) continue;
    // Never let one jump's trailing window swallow the next one's start. The
    // half-second of post-roll is for watching the landing, not for claiming
    // the frames the following jump needs.
    const nextStart = ri + 1 < runs.length ? runs[ri + 1][0] : n;
    const takeoff = a;
    // Walk back to where the hip stopped being still: the top of the dip for a
    // countermovement jump, the start of the push for a squat jump.
    let t0 = Math.max(prevEnd + 1, takeoff - cfg.preRollFrames);
    // A previous jump's window must not push the start past this take-off.
    if (t0 > takeoff - 3) t0 = Math.max(0, takeoff - 3);
    let best = takeoff;
    for (let i = takeoff; i > t0; i--) {
      if (hipY[i] > hipY[best]) best = i;      // larger y = lower on screen
    }
    // the frame before the descent began, searching back from the lowest point
    let s0 = best;
    while (s0 > t0 && hipY[s0 - 1] < hipY[s0]) s0--;
    t0 = Math.min(best, s0);
    const t1 = Math.min(n - 1, b + cfg.postRollFrames, nextStart - 1);
    if (t1 - t0 < 4) continue;
    reps.push([t0, takeoff, t1]);
    prevEnd = t1;
  }
  return { reps, rise };
}

/**
 * Jump metrics for one rep. `rep` is [t0, takeoff, t1] from findJumpReps.
 * Returns null when the flight phase cannot be located again, which should not
 * happen but is not worth throwing over.
 */
export function jumpMetrics(F, rep, fps, pxPerM, cfg = DEFAULT_JUMP_CFG) {
  const [t0, takeoff, t1] = rep;
  // Two versions of the same signal, on purpose. Smoothing is what makes the
  // FLIGHT PHASE findable through pose jitter, and it is also what ruins the
  // take-off INSTANT: a 3-frame average spreads a transition that really
  // happens between two frames, and at 30 fps the foot covers ~10 cm in one
  // frame, so the smeared edge overestimated height by up to 10 cm. Detect on
  // the smoothed signal, time on the raw one.
  const sig = jumpSignals(F, cfg);
  const riseRaw = sig.riseRaw;
  const rise = sig.rise;
  const hipY = smooth(interpNan(F.hip_cy), cfg.smoothWin);
  const hipRaw = interpNan(F.hip_cy);
  const thresh = sig.thresh;
  const edge = sig.edge;
  let land = takeoff;
  while (land + 1 <= t1 && rise[land + 1] > thresh) land++;
  const flightFrames = land - takeoff + 1;
  if (flightFrames < Math.max(cfg.minFlightFrames,
                              Math.round((cfg.minFlightS ?? 0.067) * (fps || 30)))) return null;

  // Walk out to the near-floor crossings, then interpolate between the two
  // frames that straddle each one for a sub-frame instant.
  const walk = Math.max(1, Math.round(cfg.maxEdgeWalkS * fps));
  const aMin = Math.max(t0, takeoff - walk), bMax = Math.min(t1, land + walk);
  let a = takeoff;
  while (a > aMin && riseRaw[a - 1] > edge) a--;
  let b2 = land;
  while (b2 < bMax && riseRaw[b2 + 1] > edge) b2++;
  /* Find the edge with a threshold that sits above pose jitter, then read the
   * instant off the AIRBORNE side of it.
   *
   * Timing the crossing of a 2 cm threshold rather than the floor shortens the
   * flight systematically -- 2 to 4 cm of height at 60 fps in testing. But the
   * two frames either side of the threshold straddle the take-off itself: the
   * earlier one has the foot still on the floor, so a line through them is not
   * the foot's trajectory and extrapolating it lands early. The first two
   * frames that are genuinely in the air are on the trajectory, and just after
   * take-off the foot rises very nearly linearly, so the line through those,
   * run back to zero, is the take-off instant. Same argument in reverse for
   * touch-down. Clamped to one frame either side, since the crossing cannot be
   * further away than that.
   */
  const zeroBefore = (i, j) => {          // i, j airborne; j is further in
    const yi = riseRaw[i], yj = riseRaw[j];
    if (!Number.isFinite(yi) || !Number.isFinite(yj) || yi === yj) return i;
    const t = i + (0 - yi) * (j - i) / (yj - yi);
    const lo = Math.min(i, i - (j - i)), hi = Math.max(i, i - (j - i));
    return Math.max(lo, Math.min(hi, t));
  };
  let offF = a + 1 <= b2 ? zeroBefore(a, a + 1) : a;
  let onF = b2 - 1 >= a ? zeroBefore(b2, b2 - 1) : b2;
  /* Better, when there is enough flight to fit: the whole airborne path.
   *
   * The two-frame extrapolation above reads the take-off off the first two
   * airborne frames and the touch-down off the last two, so a single frame of
   * landmark jitter at either end moves the flight by a frame -- at 30 fps,
   * 5 to 10 cm of height. In the air the foot follows a parabola, and a
   * parabola fitted through every frame the foot was actually SEEN airborne
   * (not the ones interpolated across a dropout) crosses its floor at the
   * take-off and touch-down instants with the jitter averaged out.
   *
   * Its roots are trusted only between the frames that bracket each edge in
   * what the camera SAW: take-off after the last frame the foot was seen on
   * the floor and before the first it was seen in the air, touch-down the
   * same way round. Bracketing by frames the tracker dropped -- and so were
   * filled in by interpolation -- let a dropout at take-off drag the edge a
   * frame early and add 6-11 cm; a fixed bound in frames rejected every good
   * fit at 60 fps, where a frame is half as long. Outside the brackets the
   * edges above stand. */
  {
    const obs = sig.observed;
    const isAir = (i) => obs[i] && riseRaw[i] > edge;
    let aO = null, g0 = aMin;
    for (let j = takeoff; j >= aMin; j--) {
      if (!obs[j]) continue;
      if (riseRaw[j] > edge) aO = j; else { g0 = j; break; }
    }
    let bO = null, g1 = bMax;
    for (let j = land; j <= bMax; j++) {
      if (!obs[j]) continue;
      if (riseRaw[j] > edge) bO = j; else { g1 = j; break; }
    }
    const xs = [], ys = [];
    if (aO != null && bO != null) {
      for (let i = aO; i <= bO; i++) if (isAir(i)) { xs.push(i); ys.push(riseRaw[i]); }
    }
    const c = xs.length >= 5 ? fitParabola(xs, ys) : null;
    if (c && c[2] < 0) {
      const disc = c[1] * c[1] - 4 * c[2] * c[0];
      if (disc > 0) {
        const r1 = (-c[1] + Math.sqrt(disc)) / (2 * c[2]);
        const r2 = (-c[1] - Math.sqrt(disc)) / (2 * c[2]);
        const lo = Math.min(r1, r2), hi = Math.max(r1, r2);
        /* A frame read as grounded may still be low in the air -- just under
         * the edge, which sits above the jitter -- so the bracket reaches past
         * it by about the time the foot takes to cross that band: one frame
         * at 30 fps, two at 60. */
        const slack = Math.max(1, Math.round(0.035 * fps));
        if (lo >= g0 - slack && lo <= aO + 0.25 && hi >= bO - 0.25 && hi <= g1 + slack) {
          offF = lo; onF = hi;
        }
      }
    }
  }
  const G = 9.80665;
  const flight_s = Math.max(0, (onF - offF)) / fps;
  const height_flight_m = (G * flight_s * flight_s) / 8;
  // One frame either side of the flight phase, converted to height. This is
  // the resolution of the method, not a confidence interval.
  const dt = 1 / fps;
  const hPlus = (G * (flight_s + dt) ** 2) / 8;
  const hMinus = (G * Math.max(0, flight_s - dt) ** 2) / 8;
  const flight_uncertainty_m = Math.max(hPlus - height_flight_m,
                                        height_flight_m - hMinus);

  // Apex of the hip centre during flight, in metres above its height at the
  // instant the feet left the floor -- not at the threshold crossing, which is
  // already several centimetres into the rise.
  const offIdx = Math.max(0, Math.round(offF));
  let apex = offIdx;
  for (let i = offIdx; i <= b2; i++) if (hipY[i] < hipY[apex]) apex = i;
  let height_com_m = pxPerM > 0 ? (hipY[offIdx] - hipY[apex]) / pxPerM : NaN;
  /* Same idea for the hip: a parabola through the raw hip over the frames
   * strictly inside the flight, read at the take-off instant and at its
   * vertex. Frame-picking on the smoothed hip both rounds the take-off to a
   * whole frame and shaves the apex (a 3-frame average of a peak is below the
   * peak). Kept only if it curves the right way. */
  {
    const xs = [], ys = [];
    for (let i = Math.ceil(offF); i <= Math.floor(onF); i++) if (isNum(hipRaw[i])) { xs.push(i); ys.push(hipRaw[i]); }
    const c = xs.length >= 5 ? fitParabola(xs, ys) : null;
    if (c && c[2] > 0 && pxPerM > 0) {
      const xv = -c[1] / (2 * c[2]);
      if (xv > offF && xv < onF) {
        const at = (x) => c[0] + c[1] * x + c[2] * x * x;
        height_com_m = (at(offF) - at(xv)) / pxPerM;
        apex = Math.round(xv);
      }
    }
  }

  // Countermovement: how far the hip dipped below where it started.
  let lowest = t0;
  for (let i = t0; i <= offIdx; i++) if (hipY[i] > hipY[lowest]) lowest = i;
  const dip_px = hipY[lowest] - hipY[t0];
  const countermovement_m = pxPerM > 0 ? dip_px / pxPerM : NaN;
  const hasCountermovement = dip_px > cfg.dipFrac * (F._scale || 1);

  /* Two guards, because a number in a table is read as a measurement.
   *
   * A flight longer than the detector will accept is not a flight -- it is the
   * foot signal never coming back to the floor, which is what a lost or
   * out-of-frame foot looks like.
   *
   * And the two heights are independent: flight time knows nothing about the
   * pixel scale, hip rise knows nothing about gravity. When they disagree by
   * more than a factor of two something is wrong with one of them, and which
   * one is not knowable from here. */
  /* Free fall. Least squares parabola through the hip during flight; the
   * quadratic term is half the acceleration. Image y grows downward, so a body
   * in the air gives a POSITIVE acceleration of about g. Anything else was not
   * in the air. */
  let freeFallA = null;
  if (b2 - offIdx + 1 >= cfg.freeFallMinFrames && pxPerM > 0) {
    let n0 = 0, sx1 = 0, sx2 = 0, sx3 = 0, sx4 = 0, sy0 = 0, sxy = 0, sx2y = 0;
    for (let i = offIdx; i <= b2; i++) {
      const y = hipY[i];
      if (!Number.isFinite(y)) continue;
      const x = (i - offIdx) / fps;
      const x2 = x * x;
      n0++; sx1 += x; sx2 += x2; sx3 += x2 * x; sx4 += x2 * x2;
      sy0 += y; sxy += x * y; sx2y += x2 * y;
    }
    if (n0 >= cfg.freeFallMinFrames) {
      // Solve the 3x3 normal equations by elimination; only the quadratic
      // coefficient is wanted.
      const M = [[n0, sx1, sx2, sy0], [sx1, sx2, sx3, sxy], [sx2, sx3, sx4, sx2y]];
      for (let c = 0; c < 3; c++) {
        let piv = c;
        for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
        [M[c], M[piv]] = [M[piv], M[c]];
        if (Math.abs(M[c][c]) < 1e-12) { freeFallA = null; break; }
        for (let r = 0; r < 3; r++) {
          if (r === c) continue;
          const f = M[r][c] / M[c][c];
          for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k];
        }
      }
      if (Math.abs(M[2][2]) > 1e-12) freeFallA = 2 * (M[2][3] / M[2][2]) / pxPerM;
    }
  }
  const notFalling = freeFallA != null
    && (freeFallA < cfg.freeFallMin || freeFallA > cfg.freeFallMax);

  const tooLong = flight_s > (cfg.maxFlightS ?? cfg.maxFlightFrames / fps);
  const tooHigh = height_flight_m > cfg.maxHeightM
    || (Number.isFinite(height_com_m) && height_com_m > cfg.maxHeightM);
  const comH = Number.isFinite(height_com_m) ? height_com_m : null;
  const R = cfg.maxHeightRatio;
  const disagree = comH != null && comH > 0.02
    && (height_flight_m > R * comH || comH > R * height_flight_m);
  if (tooLong || tooHigh || notFalling) return null;

  /* Peak power of the push, per kg: the hip centre (a stand-in for the centre
   * of mass) vertical velocity times (acceleration + g), from the start of the
   * movement to take-off, on the upward part only. */
  let pPeak = NaN;
  if (pxPerM > 0) {
    for (let i = Math.max(1, t0); i <= Math.min(offIdx, hipY.length - 2); i++) {
      const v = -(hipY[i + 1] - hipY[i - 1]) * fps / 2 / pxPerM;
      const acc = -(hipY[i + 1] - 2 * hipY[i] + hipY[i - 1]) * fps * fps / pxPerM;
      if (Number.isFinite(v) && Number.isFinite(acc) && v > 0) pPeak = Math.max(Number.isFinite(pPeak) ? pPeak : -Infinity, v * (acc + 9.80665));
    }
  }

  return {
    peak_power_wkg: Number.isFinite(pPeak) && pPeak > 0 ? +pPeak.toFixed(1) : null,
    implausible: disagree,
    free_fall_accel_ms2: freeFallA == null ? null : +freeFallA.toFixed(2),
    takeoff_frame: offIdx, land_frame: b2, apex_frame: apex,
    flight_s: +flight_s.toFixed(3),
    height_flight_m: +height_flight_m.toFixed(3),
    flight_uncertainty_m: +flight_uncertainty_m.toFixed(3),
    height_com_m: Number.isFinite(height_com_m) ? +height_com_m.toFixed(3) : null,
    countermovement_m: Number.isFinite(countermovement_m)
      ? +countermovement_m.toFixed(3) : null,
    has_countermovement: hasCountermovement,
    // Time from the start of the movement to take-off. For a CMJ this is the
    // whole countermovement plus push; for an SJ it is the push alone.
    push_s: +((offIdx - t0) / fps).toFixed(3),
  };
}

export function jumpReferencePositions(F) {
  return squatReferencePositions(F);
}


// ---------------------------------------------------------------------------
// single-leg squat, running and the side step
// ---------------------------------------------------------------------------
/* These three share the squat's feature builder and its coordinate set, and
 * differ in what counts as a repetition and in which side is measured.
 *
 * The squat, the pull-up and both jumps are written to the model symmetrically:
 * the two legs are averaged and the same curve is sent to left and right. That
 * is a defensible approximation for a two-legged task filmed from one camera.
 * It is not defensible here. A single-leg squat is asymmetric by definition, a
 * stride is asymmetric by a half-cycle, and a side step is asymmetric on
 * purpose -- so all three write the two legs separately, from the per-side
 * angles filled in by buildSquatFeatures.
 *
 * What they DON'T get is inverse dynamics on the same terms as a squat. Running
 * and the side step move the athlete through the frame, which breaks the fixed
 * pixel-to-metre scale that the ground reaction is derived from, and a side
 * step is a frontal-plane task that a sagittal camera cannot measure at all.
 * Those refusals live in index.html, next to the other view refusals.
 */

/** Which leg is on the floor: the one whose foot sits nearest the floor line
 *  for the largest share of the clip. Returns "l", "r", or null when neither
 *  side is clearly loaded (a two-legged movement mislabelled as single-leg). */
export function stanceSide(F, band = 0.10, i0 = 0, i1 = null) {
  const fl = interpNan(F.foot_y_l), fr = interpNan(F.foot_y_r);
  const tol = band * F._scale;
  let nl = 0, nr = 0, both = 0, n = 0;
  for (let i = Math.max(0, i0); i <= Math.min(F._n - 1, i1 == null ? F._n - 1 : i1); i++) {
    if (!isNum(fl[i]) || !isNum(fr[i])) continue;
    n++;
    const dl = F._floorY - fl[i], dr = F._floorY - fr[i];
    const downL = dl < tol, downR = dr < tol;
    if (downL && downR) both++;
    else if (downL) nl++;
    else if (downR) nr++;
  }
  if (!n) return null;
  // Both feet down for most of the clip is a two-legged movement, whatever the
  // athlete was asked to do. Saying so is more useful than picking a side.
  if (both / n > 0.6) return null;
  if (nl === nr) return null;
  return nl > nr ? "l" : "r";
}

export const DEFAULT_SLSQUAT_CFG = {
  // Shallower than a two-legged squat on every threshold. A single-leg squat to
  // 45 deg of knee flexion is a normal one; using the squat's 45 deg minimum
  // found no reps at all in the first pass over real footage.
  minDepthFrac: 0.06, minRepFrames: 12, minKneeFlexionDeg: 25,
  smoothWin: 5, minHipFlexionDeg: 15,
};

export function findSLSquatReps(F, cfg = DEFAULT_SLSQUAT_CFG) {
  const side = stanceSide(F);
  if (!side) {
    return { reps: [], depth: F.depth,
             refused: "bothFeetDown", stanceSide: null };
  }
  /* build 369: the stance leg is decided PER REP. A set of five on the right and then five on the left was
   * all labelled right, because one side was picked for the whole clip (Bas, 2026-12-16). */
  const depth = smooth(interpNan(F.depth), cfg.smoothWin);
  const sides = [];
  const bottoms = localMaxima(depth, cfg.minRepFrames, cfg.minDepthFrac);
  const reps = [];
  for (let k = 0; k < bottoms.length; k++) {
    const bot = bottoms[k];
    const left = k > 0 ? bottoms[k - 1] : 0;
    const right = k < bottoms.length - 1 ? bottoms[k + 1] : F._n - 1;
    const t0 = bot > left ? argmin(depth, left, bot) : left;
    const t1 = right > bot ? argmin(depth, bot, right) : right;
    const sd = stanceSide(F, 0.10, t0, t1) || side;
    const knee = interpNan(F["knee_flex_" + sd]), hip = interpNan(F["hip_flex_" + sd]);
    if ((knee[bot] - Math.min(knee[t0], knee[t1])) < cfg.minKneeFlexionDeg) continue;
    if ((hip[bot] - Math.min(hip[t0], hip[t1])) < cfg.minHipFlexionDeg) continue;
    if ((t1 - t0) < cfg.minRepFrames) continue;
    if ((bot - t0) < 3 || (t1 - bot) < 3) continue;
    reps.push([t0, bot, t1]); sides.push(sd);
  }
  const nL = sides.filter((x) => x === "l").length;
  return { reps, depth, stanceSide: sides.length ? (nL * 2 > sides.length ? "l" : nL * 2 < sides.length ? "r" : side) : side,
           repSides: sides };
}

/* Foot contact, per side. A foot is down when it is within `band` shank lengths
 * of the floor line. The floor is the 97th percentile of every observed foot
 * position, which is robust to the one dropped frame that a plain minimum is
 * not. Returns contiguous [start, end] index pairs. */
/* The floor, and the body, as they are AT EACH MOMENT rather than on average.
 *
 * A clip where the athlete walks away from the camera and back breaks both of
 * the constants this used to rely on. Walking away moves the feet UP the image
 * -- that is perspective, not the foot leaving the ground -- so a floor line
 * fixed at the clip's 97th percentile sits far below the planted foot at the
 * far end, and every step there reads as airborne. At the same time the body
 * shrinks, so a contact band that is a fixed fraction of the MEDIAN shank is
 * several times too wide near the camera and far too narrow away from it.
 *
 * Both are therefore taken locally: the floor from a high percentile of the
 * foot's own recent history, and the scale from this frame's shank. The window
 * is deliberately wider than a stride, so it spans stance and swing and lands
 * on the floor rather than on whatever the foot was doing just then.
 */
function rollingStat(y, win, q) {
  const out = new Array(y.length).fill(NaN);
  for (let i = 0; i < y.length; i++) {
    const lo = Math.max(0, i - win), hi = Math.min(y.length - 1, i + win);
    const w = [];
    for (let k = lo; k <= hi; k++) if (isNum(y[k])) w.push(y[k]);
    out[i] = w.length ? nanpercentile(w, q) : NaN;
  }
  return out;
}

function contactPeriods(F, side, band = 0.09, minFrames = 3, mergeGap = 3,
                        hipRelative = false) {
  const y = interpNan(F["foot_y_" + side]);
  // Hysteresis: a foot has to come well clear of the floor to count as lifted,
  // once it is down. A single threshold chopped one stance into three whenever
  // the ankle landmark wobbled across the line -- and three stances is three
  // strides, which is how a 0.63 s stride came out as 0.42 s.
  /* Measure the foot against the HIP, not against the picture.
   *
   * Walking away from the camera moves the feet up the image and shrinks the
   * body, and it does both to the hip as well -- so the drop from hip to foot,
   * divided by the leg, is the same number at either end of the room while an
   * absolute floor line is wrong at both. That ratio is what the contact test
   * runs on now. It is dimensionless, it needs no rolling window chasing the
   * athlete down the corridor, and a clip filmed head-on stops being a special
   * case.
   *
   * A rolling floor was tried first and is not enough: a symmetric window over
   * a moving athlete is biased toward the near end of the window by roughly
   * half the distance travelled across it, which at the far end of a room is
   * several times the contact band.
   */
  const hip = interpNan(F.hip_cy || []);
  const shank = interpNan(F.shank_len || []);
  const rel = new Array(F._n).fill(NaN);
  for (let i = 0; i < F._n; i++) {
    if (isNum(y[i]) && isNum(hip[i]) && isNum(shank[i]) && shank[i] > 1e-6) {
      rel[i] = (y[i] - hip[i]) / shank[i];
    }
  }
  /* Hip-relative ONLY where the hip is a valid stand-in for the ground.
   *
   * In a walk one foot is always down, so the hip stays a fixed height above
   * the floor and moving with it costs nothing. In a run the hip is airborne
   * for part of every stride -- it rises with the feet -- so measuring the
   * feet against it cancels precisely the flight phase the run is defined by.
   * Turned on for walking, it read a run's duty factor as 0.5 with 17 ms of
   * flight, which is a walk's description of a run.
   */
  const usable = hipRelative && rel.filter(isNum).length >= 0.5 * F._n;
  // The planted foot sits at the far end of that ratio; 97th percentile for
  // the same reason the floor used one, to survive a dropped frame.
  const ground = usable ? nanpercentile(rel, 97) : null;

  const out = [];
  let start = -1, down = false;
  for (let i = 0; i < F._n; i++) {
    // Falls back to the absolute floor where the hip is not tracked, which is
    // the close-up shots -- there the camera is not moving relative to the
    // athlete anyway, so the old measure is fine.
    const h = usable
      ? (isNum(rel[i]) ? ground - rel[i] : Infinity)
      : (isNum(y[i]) ? (F._floorY - y[i]) / F._scale : Infinity);
    const inTol = band, outTol = 1.8 * band;
    down = down ? h < outTol : h < inTol;
    if (down && start < 0) start = i;
    if (!down && start >= 0) { out.push([start, i - 1]); start = -1; }
  }
  if (start >= 0) out.push([start, F._n - 1]);
  // Close brief gaps, then drop anything too short to be a stance. Order
  // matters: dropping first would leave the two halves of a split stance to be
  // discarded separately instead of joined.
  const merged = [];
  for (const c of out) {
    const last = merged[merged.length - 1];
    if (last && c[0] - last[1] <= mergeGap) last[1] = c[1];
    else merged.push([c[0], c[1]]);
  }
  return merged.filter(([a, b]) => b - a + 1 >= minFrames);
}

/* Keep the contacts that are actually stances.
 *
 * Two kinds of rubbish come out of a threshold on foot height. The swing foot
 * dips back under the line for a frame or two as it passes the stance foot,
 * which looks like a very short contact; and the athlete stands still at both
 * ends of the clip, which looks like one very long one. Neither is a stance,
 * and both corrupt a stride: the short ones cut a 0.63 s stride to 0.42 s, and
 * the long ones put the whole standing period inside the first stride's
 * contact phase.
 *
 * The anchor is the 75th percentile of the observed lengths, not the median.
 * At a slow cadence the short artefacts can OUTNUMBER the real stances -- six
 * of them against four -- and a median then sits among the artefacts and throws
 * the real stances away instead. The upper quartile stays inside the real
 * stances in both cases. */
function realStances(cs, n) {
  if (cs.length < 3) return cs;
  const lens = cs.map(([a, b]) => b - a + 1).sort((a, b) => a - b);
  const typical = lens[Math.min(lens.length - 1,
                                Math.floor(0.75 * lens.length))];
  return cs.filter(([a, b], i) => {
    const len = b - a + 1;
    if (a === 0 || b === n - 1) return false;      // standing at either end
    return len >= 0.5 * typical && len <= 2.0 * typical;
  });
}

export const DEFAULT_RUN_CFG = {
  contactBand: 0.09, minContactFrames: 3, minStrideFrames: 10,
  maxStrideFrames: 90, smoothWin: 3,
  // Below this much horizontal hip travel, in metres, the runner is on the
  // spot. See runTravel().
  stationaryM: 0.35,
};

/* Running on the spot is a different measurement problem from running past a
 * camera, and a better one.
 *
 * The reason this app refuses moments and ground reaction for running is not
 * running itself -- it is TRAVEL. As the athlete crosses the frame their
 * distance to the camera changes, the pixel-to-metre scale drifts with it, and
 * the ground reaction is derived from that scale. On a treadmill, or running on
 * the spot, none of that happens: the athlete stays put, the scale is as fixed
 * as it is in a squat, and the kinetics are as defensible as a squat's.
 *
 * So measure the travel rather than assuming it. The hip's horizontal position
 * is smoothed first, because a stride swings the pelvis a few centimetres
 * side to side and the raw range would count that as travel. The threshold is
 * in metres, not frame fractions: a third of a metre is less than one stride
 * length, so anything genuinely moving down the frame is well past it, while
 * a runner holding station drifts far less.
 */
export function runTravel(F, pxPerM, cfg = DEFAULT_RUN_CFG) {
  const x = smooth(interpNan(F.hip_cx), 9).filter(isNum);
  if (x.length < 5 || !(pxPerM > 0)) return null;
  // 5th to 95th percentile, not min to max: one dropped-out frame at either end
  // would otherwise decide the answer.
  const sorted = [...x].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1,
                                    Math.max(0, Math.round(q * (sorted.length - 1))))];
  const travel_m = (at(0.95) - at(0.05)) / pxPerM;
  return { travel_m: +travel_m.toFixed(3),
           stationary: travel_m <= cfg.stationaryM };
}

/* A stride, not a step: contact of one foot to the next contact of the SAME
 * foot. That is the unit every running-gait norm is written in, and it is the
 * only unit whose start and end are the same event, which is what an ensemble
 * average needs. The middle marker is toe-off, so phases come out as
 * stance / swing rather than the squat's down / up. */
export function findRunReps(F, cfg = DEFAULT_RUN_CFG) {
  // Measure the side with more complete contact data; a stride is a stride
  // whichever foot defines it.
  const cl = realStances(contactPeriods(F, "l", cfg.contactBand,
                                        cfg.minContactFrames, 3, cfg.hipRelative), F._n);
  const cr = realStances(contactPeriods(F, "r", cfg.contactBand,
                                        cfg.minContactFrames, 3, cfg.hipRelative), F._n);
  const side = cl.length >= cr.length ? "l" : "r";
  const cs = side === "l" ? cl : cr;
  // Strides for BOTH feet. The charts and the ensemble mean still run off one
  // side -- they need a single cycle definition -- but reporting only that side
  // throws away the comparison a runner actually wants, and which foot happened
  // to track more cleanly is an accident of the camera, not a choice.
  const strides = (contacts) => {
    const out = [];
    for (let k = 0; k < contacts.length - 1; k++) {
      const t0 = contacts[k][0], toeOff = contacts[k][1], t1 = contacts[k + 1][0];
      const len = t1 - t0;
      if (len < cfg.minStrideFrames || len > cfg.maxStrideFrames) continue;
      if (toeOff <= t0 || toeOff >= t1) continue;
      out.push([t0, toeOff, t1]);
    }
    return out;
  };
  const sideReps = { l: strides(cl), r: strides(cr) };
  // Every stride of BOTH feet, in the order they happened, each carrying the
  // foot it belongs to. Reporting one foot was the old behaviour and it hid the
  // comparison a runner is actually after; which foot tracked more cleanly is
  // an accident of where the camera stood, not a choice worth making for them.
  const tagged = [...sideReps.l.map((b) => ({ b, sd: "l" })),
                  ...sideReps.r.map((b) => ({ b, sd: "r" }))]
    .sort((p, q) => p.b[0] - q.b[0]);
  if (!tagged.length) {
    return { reps: [], depth: F.depth, refused: "noStrides", runSide: side,
             contacts: cs, sideContacts: { l: cl, r: cr }, sideReps,
             repSides: [] };
  }
  return { reps: tagged.map((t) => t.b), repSides: tagged.map((t) => t.sd),
           depth: F.depth, runSide: side, contacts: cs,
           sideContacts: { l: cl, r: cr }, sideReps,
           otherContacts: side === "l" ? cr : cl };
}

/* Walking is the same measurement as running with one thing taken away: the
 * flight phase. Nothing in findRunReps needs flight -- a stride there is one
 * foot's contact to that same foot's next contact, which is exactly the unit
 * the walk test asks for -- so walking reuses it rather than getting a second
 * stride finder that could disagree with the first.
 *
 * What does change is the clock. A walking stride is slower than a running one
 * and a slow walk slower still, so the stride window opens up; and both feet
 * are down together for a fifth of the cycle, which makes the swing foot's
 * dip past the stance foot less pronounced, so the contact band stays where it
 * is rather than being tightened for a task that never leaves the floor.
 */
export const DEFAULT_WALK_CFG = {
  ...DEFAULT_RUN_CFG,
  /* Measure the feet against the hip rather than against a fixed floor line.
   * The assessment asks the athlete to walk away from the camera and back, and
   * filmed head-on that moves the feet up the image and shrinks the body -- so
   * an absolute floor is wrong everywhere except where it was measured, and
   * every step at the far end reads as airborne. The hip moves with both, and
   * in a walk it never leaves the ground. See contactPeriods. */
  hipRelative: true,
  // 1.6 s at 60 fps is a slow but ordinary walking stride; the running ceiling
  // of 90 frames would throw those away as "too long to be a stride".
  maxStrideFrames: 150,
  // Walking down a corridor covers ground, and the kinetics warning that
  // follows from travelling is the same one running gets.
  stationaryM: 0.35,
};

/* --- heel raises (the tip-toe test) --------------------------------------
 *
 * A heel raise is the smallest movement this app measures: the heel comes up a
 * few centimetres while the toe stays where it is. Everything else here is
 * found from how far the body travels, which is useless at this scale, so the
 * signal is the heel's height ABOVE THE TOE OF THE SAME FOOT rather than above
 * the floor. That difference matters: it cancels the camera drifting, the
 * athlete swaying, and the floor line being wrong, because both landmarks move
 * together with all three.
 *
 * Scaled by foot length -- the heel-to-toe distance while the foot is flat --
 * rather than by shank, so "a full raise" means the same thing on a tall
 * athlete and a short one, and so the number has a meaning: a lift of 1.0 is
 * the heel raised by the length of the foot.
 */
export function buildHeelRaiseFeatures(poses) {
  const frames = Object.keys(poses).map(Number).sort((a, b) => a - b);
  if (!frames.length) throw new Error("no pose frames");
  const lo = frames[0], hi = frames[frames.length - 1], n = hi - lo + 1;
  const F = {};
  for (const k of ["lift_l", "lift_r", "heel_y_l", "heel_y_r", "toe_y_l", "toe_y_r",
                   "foot_len_l", "foot_len_r", "hip_cy", "knee_flex_l", "knee_flex_r"]) {
    F[k] = new Array(n).fill(NaN);
  }
  for (const fi of frames) {
    const i = fi - lo, lm = poses[fi];
    const lh = lm.left_heel, rh = lm.right_heel;
    const lt = lm.left_foot_index, rt = lm.right_foot_index;
    const lhip = lm.left_hip, rhip = lm.right_hip;
    const lk = lm.left_knee, rk = lm.right_knee, la = lm.left_ankle, ra = lm.right_ankle;
    if (lh) F.heel_y_l[i] = lh[1];
    if (rh) F.heel_y_r[i] = rh[1];
    if (lt) F.toe_y_l[i] = lt[1];
    if (rt) F.toe_y_r[i] = rt[1];
    if (lh && lt) F.foot_len_l[i] = Math.hypot(lt[0] - lh[0], lt[1] - lh[1]);
    if (rh && rt) F.foot_len_r[i] = Math.hypot(rt[0] - rh[0], rt[1] - rh[1]);
    const hp = mid(lhip, rhip);
    if (hp) F.hip_cy[i] = hp[1];
    F.knee_flex_l[i] = 180 - angle3(lhip, lk, la);
    F.knee_flex_r[i] = 180 - angle3(rhip, rk, ra);
  }
  // Foot length from the flat-footed frames: the 80th percentile, because a
  // raised heel SHORTENS the heel-to-toe distance in the image and the median
  // would be dragged down by the raises themselves.
  for (const sd of ["l", "r"]) {
    const flat = nanpercentile(F["foot_len_" + sd], 80);
    const len = flat > 1e-6 ? flat : 1;
    for (let i = 0; i < n; i++) {
      // y grows downward, so the heel being ABOVE the toe is toe_y - heel_y.
      F["lift_" + sd][i] = (F["toe_y_" + sd][i] - F["heel_y_" + sd][i]) / len;
    }
    // Standing is not lift zero: the heel landmark sits slightly above the toe
    // even flat-footed. Subtract that resting offset so a rep is measured from
    // where this athlete's foot actually rests.
    const rest = nanpercentile(F["lift_" + sd], 20);
    for (let i = 0; i < n; i++) F["lift_" + sd][i] -= rest;
    F["_footLen_" + sd] = len;
  }
  F._lo = lo; F._n = n; F._scale = nanmedian(F.foot_len_l) || 1;
  F._coverage = frames.length / n;
  /* Everything else a per-leg task reads -- the floor, the pelvis, the trunk,
   * each leg's hip and ankle -- from the squat feature set. Without these,
   * analyse() threw on the first line that asked for them (the reference
   * positions) and a heel-raise recording ended in "Analysis failed". The
   * heel-raise columns above win where the names overlap. */
  const S = buildSquatFeatures(poses);
  for (const [k, v] of Object.entries(S)) if (!(k in F)) F[k] = v;
  return F;
}

export const DEFAULT_HEELRAISE_CFG = {
  // A raise counts once the heel is a third of a foot length up. Full range in
  // the standardised test is higher than that, but the test is scored on reps
  // and a threshold set at the ideal would silently drop the late, smaller
  // reps -- which is exactly where the endurance information is.
  minLift: 0.33,
  minRepFrames: 8,      // ~0.3 s at 30 fps: faster than that is a bounce
  smoothWin: 5,
};

/* One rep is one heel lift and return, counted per foot. Both feet are counted
 * from the same clip and each rep carries the side it happened on, so a single
 * recording gives the left count, the right count, and the symmetry between
 * them -- which is the comparison the test is usually run for. */
export function findHeelRaiseReps(F, cfg = DEFAULT_HEELRAISE_CFG) {
  const perSide = (sd) => {
    const y = smooth(interpNan(F["lift_" + sd]), cfg.smoothWin);
    const peaks = localMaxima(y, cfg.minRepFrames, cfg.minLift);
    const out = [];
    for (let k = 0; k < peaks.length; k++) {
      const pk = peaks[k];
      const left = k > 0 ? peaks[k - 1] : 0;
      const right = k < peaks.length - 1 ? peaks[k + 1] : F._n - 1;
      // Down either side of the peak: the rep runs trough to trough, so the
      // return to the floor is inside it rather than being someone else's rep.
      const t0 = pk > left ? argmin(y, left, pk) : left;
      const t1 = right > pk ? argmin(y, pk, right) : right;
      if (t1 - t0 < cfg.minRepFrames) continue;
      out.push([t0, pk, t1]);
    }
    return out;
  };
  const l = perSide("l"), r = perSide("r");
  const tagged = [...l.map((b) => ({ b, sd: "l" })), ...r.map((b) => ({ b, sd: "r" }))]
    .sort((p, q) => p.b[0] - q.b[0]);
  if (!tagged.length) {
    return { reps: [], repSides: [], sideReps: { l, r }, depth: F.lift_l,
             refused: "noHeelRaises" };
  }
  return { reps: tagged.map((t) => t.b), repSides: tagged.map((t) => t.sd),
           sideReps: { l, r }, depth: F.lift_l };
}

/** Per-rep numbers for a heel raise: how high, and how long it took. */
export function heelRaiseMetrics(F, rep, fps, sd) {
  const [t0, pk, t1] = rep;
  const y = F["lift_" + sd];
  return {
    heel_lift: +(y[pk] || 0).toFixed(3),
    up_s: +((pk - t0) / fps).toFixed(2),
    down_s: +((t1 - pk) / fps).toFixed(2),
    stance_side: sd,
  };
}

export const DEFAULT_SIDESTEP_CFG = {
  // A side step is judged by how far the hips travel sideways, in shank
  // lengths. 0.5 is about a third of a metre on an adult -- below that it is
  // shuffling, not a cut.
  minExcursionFrac: 0.25, minRepFrames: 8, smoothWin: 5,
};

/* One rep is one lateral excursion and return: from a turning point in the hip
 * x-trace, through the far extreme, to the next turning point. The far extreme
 * is the plant, which is the instant the whole task is about. */
export function findSidestepReps(F, cfg = DEFAULT_SIDESTEP_CFG) {
  const x = smooth(interpNan(F.hip_cx), cfg.smoothWin);
  const mid0 = nanmedian(x);
  // Excursions to both sides. localMaxima only finds peaks, so the mirrored
  // trace is searched too and the two sets merged in time order.
  const dev = x.map((v) => Math.abs(v - mid0));
  const peaks = localMaxima(dev, cfg.minRepFrames, cfg.minExcursionFrac * F._scale);
  const reps = [];
  for (let k = 0; k < peaks.length; k++) {
    const pk = peaks[k];
    const left = k > 0 ? peaks[k - 1] : 0;
    const right = k < peaks.length - 1 ? peaks[k + 1] : F._n - 1;
    const t0 = pk > left ? argmin(dev, left, pk) : left;
    const t1 = right > pk ? argmin(dev, pk, right) : right;
    if ((t1 - t0) < cfg.minRepFrames) continue;
    if ((pk - t0) < 2 || (t1 - pk) < 2) continue;
    reps.push([t0, pk, t1]);
  }
  return { reps, depth: dev, midX: mid0 };
}

/* Per-leg coordinates. Same shape as squatRepCoordinates, but left and right
 * carry their own angles instead of one averaged curve. */
export function perLegRepCoordinates(F, rep, fps, pxPerM, standHipY, midX,
                                     { model = "gpk", ankleValid = true } = {}) {
  const [t0, , t1] = rep, lo = F._lo;
  const sl = (a) => interpNan(a).slice(t0, t1 + 1);
  const lean = sl(F.trunk_lean);
  const hipY = sl(F.hip_cy), hipX = sl(F.hip_cx), ankleY = sl(F.ankle_cy);
  const times = [], z = [];
  for (let i = t0; i <= t1; i++) { times.push((lo + i) / fps); z.push(0); }
  const sign = KNEE_SIGN[model] ?? -1;
  const kneeOf = (sd) => clipArr(sl(F["knee_flex_" + sd]), 0, 145).map((v) => sign * v);
  const hipOf = (sd) => clipArr(sl(F["hip_flex_" + sd]), -20, 130);
  const mo1 = ankleValid && typeof ankleValid === "object" ? ankleValid : null;
  const ankValidAt = mo1 ? (i) => mo1[lo + t0 + i] === true : () => ankleValid !== false;
  const ankOf = (sd) => clipArr(sl(F["ankle_dorsi_" + sd]), -40, 40)
    .map((v, i) => (ankValidAt(i) && Math.abs(v) < 40 ? v : NaN));
  return {
    times,
    coords: {
      pelvis_tx: z,
      pelvis_ty: ankleY.map((ay, i) => (ay - hipY[i]) / pxPerM + ANKLE_JOINT_HEIGHT_M),
      pelvis_tz: hipX.map((x) => (x - midX) / pxPerM),
      hip_flexion_r: hipOf("r"), hip_flexion_l: hipOf("l"),
      knee_angle_r: kneeOf("r"), knee_angle_l: kneeOf("l"),
      ankle_angle_r: ankOf("r"), ankle_angle_l: ankOf("l"),
      lumbar_extension: clipArr(lean.map((v) => -v), -60, 30),
    },
  };
}

/** Stride timing, in seconds, for one running rep. */
export function strideMetrics(F, rep, fps, found) {
  const [t0, toeOff, t1] = rep;
  const stride = (t1 - t0) / fps;
  const contact = (toeOff - t0 + 1) / fps;
  const swing = stride - contact;
  // Flight is the part of the stride with NEITHER foot down. On a walk it is
  // zero or negative, which is the honest way to say "this was not a run".
  const other = found.otherContacts || [];
  let bothDown = 0;
  for (const [a, b] of other) {
    const s0 = Math.max(a, t0), s1 = Math.min(b, toeOff);
    if (s1 >= s0) bothDown += s1 - s0 + 1;
  }
  let otherDown = 0;
  for (const [a, b] of other) {
    const s0 = Math.max(a, t0), s1 = Math.min(b, t1);
    if (s1 >= s0) otherDown += s1 - s0 + 1;
  }
  const airborne = Math.max(0, (t1 - t0 + 1) - (toeOff - t0 + 1) - otherDown
                               + bothDown);
  return {
    stride_s: +stride.toFixed(3),
    contact_s: +contact.toFixed(3),
    swing_s: +swing.toFixed(3),
    flight_s: +(airborne / fps).toFixed(3),
    duty_factor: +(contact / stride).toFixed(3),
    cadence_spm: +(120 / stride).toFixed(1),
    // A duty factor at or above 0.5 means at least one foot was always down.
    // That is walking, and it is worth saying out loud on a screen that says
    // "running" at the top.
    walking: contact / stride >= 0.5,
  };
}

/** Whole-bout running summary: how long the running lasted, and each foot's
 *  mean stride separately.
 *
 *  The bout is measured first foot-strike to last, not clip start to clip end.
 *  A clip almost always opens with the runner walking into frame and closes
 *  with them slowing down, and counting that as running quietly deflates every
 *  per-minute figure derived from it.
 *
 *  Each side is averaged over ITS OWN strides. A left and a right mean built
 *  from different numbers of strides are still comparable -- they are means --
 *  whereas interleaving both feet into one list and averaging that would hide
 *  exactly the left-right difference the two rows exist to show.
 */
export function runSummary(F, found, fps) {
  const per = (contacts, other) => {
    const reps = [];
    for (let k = 0; k < contacts.length - 1; k++) {
      const t0 = contacts[k][0], toeOff = contacts[k][1], t1 = contacts[k + 1][0];
      if (toeOff <= t0 || toeOff >= t1) continue;
      reps.push(strideMetrics(F, [t0, toeOff, t1], fps, { otherContacts: other }));
    }
    if (!reps.length) return null;
    const mean = (k) => {
      const v = reps.map((r) => r[k]).filter((x) => Number.isFinite(x));
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const r3 = (x) => (x == null ? null : +x.toFixed(3));
    return {
      strides: reps.length,
      stride_s: r3(mean("stride_s")),
      contact_s: r3(mean("contact_s")),
      flight_s: r3(mean("flight_s")),
      duty_factor: r3(mean("duty_factor")),
      cadence_spm: mean("cadence_spm") == null ? null
                   : +mean("cadence_spm").toFixed(1),
    };
  };

  const sc = found.sideContacts || { l: [], r: [] };
  const all = [...sc.l, ...sc.r];
  if (!all.length) return null;
  const first = Math.min(...all.map((c) => c[0]));
  const last = Math.max(...all.map((c) => c[1]));
  const left = per(sc.l, sc.r);
  const right = per(sc.r, sc.l);
  return {
    run_time_s: +((last - first + 1) / fps).toFixed(2),
    // A step is one foot going down; a stride is the same foot going down
    // twice. Both are worth printing -- steps is what a watch counts, strides
    // is the unit every running-gait norm is written in.
    steps: all.length,
    strides: (left?.strides || 0) + (right?.strides || 0),
    left, right,
    // Only worth printing when both feet were actually measured; one side alone
    // is a number with nothing to compare against.
    asymmetry: left && right
      ? +Math.abs(left.stride_s - right.stride_s).toFixed(3) : null,
  };
}

/** Lateral excursion and plant timing for one side-step rep. */
export function sidestepMetrics(F, rep, fps, pxPerM, midX) {
  const [t0, pk, t1] = rep;
  const x = interpNan(F.hip_cx);
  const lean = interpNan(F.trunk_lean);
  const side = x[pk] > midX ? "r" : "l";
  const knee = interpNan(F["knee_flex_" + side]);
  return {
    excursion_m: +(Math.abs(x[pk] - midX) / pxPerM).toFixed(3),
    plant_side: side,
    out_s: +((pk - t0) / fps).toFixed(3),
    back_s: +((t1 - pk) / fps).toFixed(3),
    knee_flex_at_plant_deg: isNum(knee[pk]) ? +knee[pk].toFixed(1) : null,
    trunk_lean_at_plant_deg: isNum(lean[pk]) ? +lean[pk].toFixed(1) : null,
  };
}

// ---------------------------------------------------------------------------
// glute kick back
// ---------------------------------------------------------------------------
/* The glute kick back: one leg driven back into hip extension and returned,
 * on all fours or standing (cable, band, bodyweight). Filmed SIDE-ON, like
 * every other sagittal task here.
 *
 * The hip angle has to be SIGNED, which none of the other tasks needed. The
 * squat's hip flexion is 180 minus the included angle shoulder-hip-knee, and
 * an included angle cannot go past straight: a thigh 20 degrees behind the
 * trunk line reads the same as a thigh 20 degrees in front of it. For a squat
 * that never matters -- the thigh is always in front. For a kick back the top
 * of the rep IS the thigh behind the trunk, and an unsigned angle would fold
 * the best part of every rep back onto itself: the harder the kick, the
 * smaller the number.
 *
 * So the angle is measured from the trunk line continued through the hip (the
 * thigh's position in quiet standing) to the thigh, positive toward the way
 * the athlete faces: flexion positive, extension negative -- the same
 * convention as the other hip curves, just allowed to go below zero. On all
 * fours the start of a rep is about +90 (knee under the hip); a thigh level
 * with the back is 0; above that is extension.
 *
 * The rep signal is the hip's excursion from where that leg rests, in
 * degrees. Degrees and not a length: the athlete sets up at whatever distance
 * from the camera, and an angle does not care. */

/** Which way the athlete faces in the image: +1 toward larger x, -1 toward
 *  smaller. The nose against the ears first -- that holds on all fours and
 *  standing alike -- then the shoulders against the hips (on all fours the
 *  head end is the shoulder end), then +1. */
export function facingSign(poses) {
  const votes = [];
  for (const lm of Object.values(poses)) {
    const ear = mid(lm.left_ear, lm.right_ear);
    if (lm.nose && ear && isNum(lm.nose[0]) && isNum(ear[0])) votes.push(lm.nose[0] - ear[0]);
  }
  let m = votes.length ? nanmedian(votes) : NaN;
  if (!(Math.abs(m) > 1e-6)) {
    const d = [];
    for (const lm of Object.values(poses)) {
      const sh = mid(lm.left_shoulder, lm.right_shoulder);
      const hp = mid(lm.left_hip, lm.right_hip);
      if (sh && hp) d.push(sh[0] - hp[0]);
    }
    m = d.length ? nanmedian(d) : NaN;
  }
  return m < 0 ? -1 : 1;
}

/** Signed hip flexion, degrees: from the trunk line continued through the hip
 *  to the thigh, positive in the facing direction. NaN where a landmark is
 *  missing. */
export function hipFlexSigned(sh, hp, kn, facing) {
  if (!sh || !hp || !kn) return NaN;
  // Angle of a vector measured from straight DOWN the image, positive toward
  // the facing direction. y grows downward, so "down" is +y.
  const ang = (vx, vy) => Math.atan2(facing * vx, vy);
  const neutral = ang(hp[0] - sh[0], hp[1] - sh[1]);   // trunk line, continued
  const thigh = ang(kn[0] - hp[0], kn[1] - hp[1]);
  let d = thigh - neutral;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return (d * 180) / Math.PI;
}

export function buildKickbackFeatures(poses) {
  const F = buildSquatFeatures(poses);
  const facing = facingSign(poses);
  const frames = Object.keys(poses).map(Number).sort((a, b) => a - b);
  const lo = F._lo;
  F.trunk_pitch = new Array(F._n).fill(NaN);
  for (const fi of frames) {
    const i = fi - lo, lm = poses[fi];
    const sh = mid(lm.left_shoulder, lm.right_shoulder);
    const hp = mid(lm.left_hip, lm.right_hip);
    // Per side, the trunk is the shoulder-hip midline: one side's shoulder is
    // often hidden side-on, and a leg does not have a trunk of its own.
    F.hip_flex_l[i] = hipFlexSigned(sh, lm.left_hip, lm.left_knee, facing);
    F.hip_flex_r[i] = hipFlexSigned(sh, lm.right_hip, lm.right_knee, facing);
    F.hip_flex[i] = nanmean([F.hip_flex_l[i], F.hip_flex_r[i]]);
    // Trunk pitch: forward lean from vertical, degrees, in the facing
    // direction. About 0 standing, about 90 on all fours. What matters for a
    // kick back is how much it CHANGES during a rep -- the lower back arching
    // or the hips rolling to find range the hip did not produce.
    if (sh && hp) {
      F.trunk_pitch[i] = (Math.atan2(facing * (sh[0] - hp[0]), hp[1] - sh[1]) * 180) / Math.PI;
    }
  }
  // Each leg's excursion from where it rests: the 80th percentile of its hip
  // flexion, i.e. its usual, more flexed, starting position -- the kicks are
  // the minority of the clip, so they cannot drag it.
  for (const sd of ["l", "r"]) {
    const h = F["hip_flex_" + sd];
    const rest = nanpercentile(h, 80);
    F["kick_" + sd] = h.map((v) => rest - v);
    F["_hipRest_" + sd] = rest;
  }
  F._facing = facing;
  return F;
}

export const DEFAULT_KICKBACK_CFG = {
  // Twenty degrees of hip travel is the floor for a rep. A standing kick back
  // done well only travels 25-35 degrees (from neutral into extension); on
  // all fours it is closer to 90. A lower bar would count the working leg
  // settling between reps.
  minExcursionDeg: 20,
  minRepFrames: 8,
  smoothWin: 5,
};

/* One rep is one kick and return of one leg: trough to peak to trough of that
 * leg's excursion. Both legs are searched, and each rep carries its side, so a
 * set that alternates legs, or does all of one then all of the other, is
 * counted per leg from one clip -- as the heel raise is.
 *
 * Side-on, the far leg is half hidden and the pose model sometimes paints it
 * onto the near one. Two legs "kicking" at the same moment is that, not a
 * double kick, so where a left and a right rep peak inside each other's
 * windows only the larger is kept. */
export function findKickbackReps(F, cfg = DEFAULT_KICKBACK_CFG) {
  const sig = {};
  const perSide = (sd) => {
    const y = smooth(interpNan(F["kick_" + sd]), cfg.smoothWin);
    sig[sd] = y;
    const peaks = localMaxima(y, cfg.minRepFrames, cfg.minExcursionDeg);
    const out = [];
    for (let k = 0; k < peaks.length; k++) {
      const pk = peaks[k];
      const left = k > 0 ? peaks[k - 1] : 0;
      const right = k < peaks.length - 1 ? peaks[k + 1] : F._n - 1;
      const t0 = pk > left ? argmin(y, left, pk) : left;
      const t1 = right > pk ? argmin(y, pk, right) : right;
      if (t1 - t0 < cfg.minRepFrames) continue;
      if (pk - t0 < 2 || t1 - pk < 2) continue;
      // The excursion has to be a movement away from AND back: a leg that
      // starts a clip extended and never comes back is not a rep.
      if (y[pk] - Math.max(y[t0], y[t1]) < cfg.minExcursionDeg) continue;
      out.push([t0, pk, t1]);
    }
    return out;
  };
  const l = perSide("l"), r = perSide("r");
  let tagged = [...l.map((b) => ({ b, sd: "l" })), ...r.map((b) => ({ b, sd: "r" }))];
  const excursion = (t) => sig[t.sd][t.b[1]] - Math.min(sig[t.sd][t.b[0]], sig[t.sd][t.b[2]]);
  /* "At the same moment" means the upper halves of the two kicks overlap --
   * not the trough-to-trough windows, which on an alternating set run from
   * one leg's kick right through the other leg's and would make every
   * alternate rep look like a ghost. */
  const core = (t) => {
    const y = sig[t.sd], half = y[t.b[1]] - 0.5 * excursion(t);
    let a = t.b[1], z = t.b[1];
    while (a > t.b[0] && y[a - 1] > half) a--;
    while (z < t.b[2] && y[z + 1] > half) z++;
    return [a, z];
  };
  const drop = new Set();
  for (const a of tagged) {
    for (const b of tagged) {
      if (a === b || a.sd === b.sd || drop.has(a) || drop.has(b)) continue;
      const [a0, a1] = core(a), [b0, b1] = core(b);
      if (a0 <= b1 && b0 <= a1) drop.add(excursion(a) >= excursion(b) ? b : a);
    }
  }
  tagged = tagged.filter((t) => !drop.has(t)).sort((p, q) => p.b[0] - q.b[0]);
  if (!tagged.length) {
    return { reps: [], repSides: [], sideReps: { l: [], r: [] }, depth: sig.l, kick: sig,
             refused: "noKickbacks" };
  }
  return { reps: tagged.map((t) => t.b), repSides: tagged.map((t) => t.sd),
           sideReps: { l: tagged.filter((t) => t.sd === "l").map((t) => t.b),
                       r: tagged.filter((t) => t.sd === "r").map((t) => t.b) },
           depth: sig.l, kick: sig };
}

/** Per-rep numbers for a kick back, from the working leg. */
export function kickbackMetrics(F, rep, fps, sd) {
  const [t0, pk, t1] = rep;
  const hip = interpNan(F["hip_flex_" + sd]).slice(t0, t1 + 1).filter(isNum);
  const knee = interpNan(F["knee_flex_" + sd]);
  const pitch = interpNan(F.trunk_pitch).slice(t0, t1 + 1).filter(isNum);
  const r1 = (v) => (isNum(v) ? +v.toFixed(1) : null);
  return {
    stance_side: sd,                 // the WORKING leg, as for the heel raise
    // Extension positive here, because that is the number a kick back is
    // judged on. It is negative when the thigh never got past the trunk line
    // -- on all fours, a kick that stops below the level of the back.
    hip_ext_max_deg: hip.length ? r1(-Math.min(...hip)) : null,
    hip_range_deg: hip.length ? r1(Math.max(...hip) - Math.min(...hip)) : null,
    knee_flex_at_top_deg: r1(knee[pk]),
    trunk_motion_deg: pitch.length ? r1(Math.max(...pitch) - Math.min(...pitch)) : null,
  };
}

/* Kick back coordinates. The per-leg set, with the pelvis pitched by the trunk
 * so an all-fours clip drives a model on all fours rather than a standing one
 * with its legs swung up; hip flexion is already relative to the trunk. The
 * pelvis height is taken from the floor under the athlete (knees and feet on
 * all fours), not from the ankle, which on all fours is in the air. */
export function kickbackRepCoordinates(F, rep, fps, pxPerM, standHipY, midX,
                                       { model = "gpk", ankleValid = true } = {}) {
  const [t0, , t1] = rep, lo = F._lo;
  const sl = (a) => interpNan(a).slice(t0, t1 + 1);
  const hipY = sl(F.hip_cy), hipX = sl(F.hip_cx);
  const times = [], z = [];
  for (let i = t0; i <= t1; i++) { times.push((lo + i) / fps); z.push(0); }
  const sign = KNEE_SIGN[model] ?? -1;
  const kneeOf = (sd) => clipArr(sl(F["knee_flex_" + sd]), 0, 145).map((v) => sign * v);
  const hipOf = (sd) => clipArr(sl(F["hip_flex_" + sd]), -40, 130);
  const mo2 = ankleValid && typeof ankleValid === "object" ? ankleValid : null;
  const ankValidAt2 = mo2 ? (i) => mo2[lo + t0 + i] === true : () => ankleValid !== false;
  const ankOf = (sd) => clipArr(sl(F["ankle_dorsi_" + sd]), -40, 40)
    .map((v, i) => (ankValidAt2(i) && Math.abs(v) < 40 ? v : NaN));
  return {
    times,
    coords: {
      // OpenSim's pelvis_tilt is positive tipping backwards, so a forward
      // lean is negative.
      pelvis_tilt: clipArr(sl(F.trunk_pitch).map((v) => -v), -100, 30),
      pelvis_tx: z,
      pelvis_ty: hipY.map((y) => Math.max(0, (F._floorY - y) / pxPerM)),
      pelvis_tz: hipX.map((x) => (x - midX) / pxPerM),
      hip_flexion_r: hipOf("r"), hip_flexion_l: hipOf("l"),
      knee_angle_r: kneeOf("r"), knee_angle_l: kneeOf("l"),
      ankle_angle_r: ankOf("r"), ankle_angle_l: ankOf("l"),
      lumbar_extension: z,
    },
  };
}

// ---------------------------------------------------------------------------
// the football kick
// ---------------------------------------------------------------------------
/* A kick is found from the FOOT: the kicking foot is by far the fastest thing
 * on the body for a tenth of a second, while the other foot is planted beside
 * the ball. That is what tells it from running, where the swing foot is fast
 * too but the hips travel with it and the feet take turns.
 *
 * What a single phone sees and what it does not:
 *   - foot speed is the toe (else the ankle) in the picture plane, in metres
 *     per second through the athlete's own pixels-per-metre. Side-on that is
 *     most of it; any component toward the camera is lost, so it is a floor.
 *     At 30 fps the foot moves ~0.6 m between frames at impact, so the peak
 *     is sampled, not caught -- at 12-20 fps live it reads clearly low.
 *   - ball speed is MEASURED when the ball tracker follows the ball out of
 *     the frame after impact; otherwise it is ESTIMATED as 1.25 x foot speed
 *     (instep kicks: ball/foot speed ratio 1.1-1.35, Lees & Nolan 1998;
 *     Kellis & Katis 2007), and labelled as an estimate.
 *   - the angles are sagittal: backswing knee flexion, hip extension, the
 *     knee's extension velocity into impact (the "whip"), the support knee,
 *     trunk lean at impact and the height of the follow-through. */
export const DEFAULT_KICK_CFG = {
  smoothWin: 3,
  // Peak foot speed, in leg-lengths (F._scale, hip-to-ankle) per second. A leg
  // is ~0.9 m, so 9 is ~8 m/s: a firm pass. A jogging swing foot is 4-7.
  minPeak: 9,
  // At the peak the kicking foot must be this many times faster than the other
  // foot (planted), and than the hips (no running stride).
  footRatio: 3, hipRatio: 2.6,
  // Two kicks cannot be closer than this.
  minGapS: 1.0,
  // The kick runs out from the peak to where foot speed falls to this share,
  edgeFrac: 0.2,
  // and no further than this before / after impact.
  backS: 1.0, followS: 0.6,
};

export function buildKickFeatures(poses) {
  const F = buildSquatFeatures(poses);
  const facing = facingSign(poses);
  const frames = Object.keys(poses).map(Number).sort((a, b) => a - b);
  const lo = F._lo, n = F._n;
  for (const k of ["foot_x_l", "foot_y_l", "foot_x_r", "foot_y_r", "hipS_l", "hipS_r", "trunk_pitch"]) F[k] = new Array(n).fill(NaN);
  for (const fi of frames) {
    const i = fi - lo, lm = poses[fi];
    const sh = mid(lm.left_shoulder, lm.right_shoulder), hp = mid(lm.left_hip, lm.right_hip);
    for (const [sd, side] of [["l", "left"], ["r", "right"]]) {
      const p = lm[side + "_foot_index"] || lm[side + "_ankle"];
      if (p) { F["foot_x_" + sd][i] = p[0]; F["foot_y_" + sd][i] = p[1]; }
      F["hipS_" + sd][i] = hipFlexSigned(sh, lm[side + "_hip"], lm[side + "_knee"], facing);
    }
    if (sh && hp) F.trunk_pitch[i] = (Math.atan2(facing * (sh[0] - hp[0]), hp[1] - sh[1]) * 180) / Math.PI;
  }
  F._facing = facing;
  return F;
}

/** Speed of a 2-D track, px per frame, central differences on smoothed positions. */
function trackSpeed(xs, ys, win) {
  const x = smooth(interpNan(xs), win), y = smooth(interpNan(ys), win), n = x.length;
  return x.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    return b > a ? Math.hypot(x[b] - x[a], y[b] - y[a]) / (b - a) : NaN;
  });
}

export function findKickReps(F, cfg = DEFAULT_KICK_CFG) {
  const c = { ...DEFAULT_KICK_CFG, ...cfg }, fps = F._fps || 30, n = F._n;
  const toLegs = fps / F._scale;                             // px/frame -> legs/s
  const sp = { l: trackSpeed(F.foot_x_l, F.foot_y_l, c.smoothWin).map((v) => v * toLegs),
               r: trackSpeed(F.foot_x_r, F.foot_y_r, c.smoothWin).map((v) => v * toLegs) };
  const hipSp = trackSpeed(F.hip_cx, F.hip_cy, c.smoothWin).map((v) => v * toLegs);
  const sec = (x) => Math.max(1, Math.round(x * fps));
  const cands = [];
  for (const sd of ["l", "r"]) {
    const v = sp[sd], o = sp[sd === "l" ? "r" : "l"];
    for (let i = 1; i < n - 1; i++) {
      if (!(v[i] >= c.minPeak && v[i] >= v[i - 1] && v[i] > v[i + 1])) continue;
      if (!(v[i] >= c.footRatio * (o[i] || 0))) continue;
      if (!(v[i] >= c.hipRatio * (hipSp[i] || 0))) continue;
      cands.push({ i, sd, v: v[i] });
    }
  }
  cands.sort((a, b) => b.v - a.v);
  const kept = [];
  for (const k of cands) if (!kept.some((q) => Math.abs(q.i - k.i) < sec(c.minGapS))) kept.push(k);
  kept.sort((a, b) => a.i - b.i);
  const reps = [], sides = [];
  for (const k of kept) {
    const v = sp[k.sd], edge = c.edgeFrac * k.v;
    let a = k.i; while (a > 0 && k.i - a < sec(c.backS) && v[a - 1] > edge) a--;
    let z = k.i; while (z < n - 1 && z - k.i < sec(c.followS) && v[z + 1] > edge) z++;
    a = Math.max(0, Math.min(a, k.i - 3)); z = Math.min(n - 1, Math.max(z, k.i + 3));
    reps.push([a, k.i, z]); sides.push(k.sd);
  }
  return { reps, repSides: sides, footSpeed: sp, hipSpeed: hipSp, kickSig: null,
           refused: reps.length ? null : "noKicks" };
}

export function kickMetrics(F, rep, fps, pxPerM, found, idx) {
  const [b0, pk, b1] = rep, sd = found.repSides[idx], st = sd === "l" ? "r" : "l";
  const r1 = (v, d = 1) => (isNum(v) ? +v.toFixed(d) : null);
  const legsToMs = pxPerM > 0 ? F._scale / pxPerM : null;   // legs/s -> m/s
  const v = found.footSpeed[sd];
  const footPeak = v[pk];
  const knee = interpNan(F["knee_flex_" + sd]), sknee = interpNan(F["knee_flex_" + st]);
  const hip = interpNan(F["hipS_" + sd]), pitch = interpNan(F.trunk_pitch);
  const rate = (arr, i) => (i > 0 && i < arr.length - 1 ? (arr[i + 1] - arr[i - 1]) * fps / 2 : NaN);
  let kneeMax = -Infinity, hipMin = Infinity, kneeExtV = 0, hipFlexV = 0, follow = -Infinity, tKnee = pk, tHip = pk;
  for (let i = b0; i <= pk; i++) {
    if (knee[i] > kneeMax) kneeMax = knee[i];
    if (hip[i] < hipMin) hipMin = hip[i];
  }
  for (let i = Math.max(1, b0); i <= Math.min(pk + 1, F._n - 2); i++) {
    const kv = -rate(knee, i), hv = rate(hip, i);
    if (kv > kneeExtV) { kneeExtV = kv; tKnee = i; }
    if (hv > hipFlexV) { hipFlexV = hv; tHip = i; }
  }
  for (let i = pk; i <= b1; i++) if (hip[i] > follow) follow = hip[i];
  // Run-up: how fast the hips were travelling in the half second before the swing.
  const hs = found.hipSpeed, w0 = Math.max(0, b0 - Math.round(0.5 * fps)), app = [];
  for (let i = w0; i <= b0; i++) if (isNum(hs[i])) app.push(hs[i]);
  const foot_ms = legsToMs ? footPeak * legsToMs : null;
  return {
    kick_side: sd, stance_side: sd,
    contact_frame: F._lo + pk,
    foot_speed_ms: r1(foot_ms, 2),
    foot_speed_kmh: r1(foot_ms != null ? foot_ms * 3.6 : null),
    ball_speed_est_ms: r1(foot_ms != null ? 1.25 * foot_ms : null, 2),
    ball_speed_est_kmh: r1(foot_ms != null ? 1.25 * foot_ms * 3.6 : null),
    backswing_knee_flex_deg: r1(kneeMax),
    backswing_hip_ext_deg: r1(isFinite(hipMin) ? -hipMin : NaN),
    knee_ext_vel_dps: r1(kneeExtV, 0),
    hip_flex_vel_dps: r1(hipFlexV, 0),
    // Proximal-to-distal: the hip's peak before the knee's is the textbook whip.
    hip_knee_lag_s: r1((tKnee - tHip) / fps, 3),
    support_knee_flex_deg: r1(sknee[pk]),
    trunk_lean_impact_deg: r1(pitch[pk]),
    follow_hip_flex_deg: r1(isFinite(follow) ? follow : NaN),
    approach_speed_ms: r1(app.length && legsToMs ? nanmedian(app) * legsToMs : null, 2),
    swing_s: r1((pk - b0) / fps, 3), follow_s: r1((b1 - pk) / fps, 3),
  };
}

// ---------------------------------------------------------------------------
// the jump shot
// ---------------------------------------------------------------------------
/* Shooting mechanics from one side-on camera, and nothing about the ball.
 *
 * WHAT THIS CAN AND CANNOT SEE. There is no ball and no hoop in these
 * measurements: the pose model tracks a body, so what is measured is what the
 * body did. That is most of shooting mechanics -- the dip, the legs, when the
 * hand released relative to the top of the jump, and above all whether the
 * same thing happened on every attempt -- but it is not the shot going in.
 * Whether it went in is the athlete's own tap, and the report never guesses it.
 *
 * RELEASE IS A PROXY. The instant the ball leaves the hand cannot be seen
 * without the ball. The frame used here is peak wrist height, which follows
 * true release by a frame or two as the hand finishes its snap -- at 30 fps
 * that is 30-60 ms, and at 240 fps it is 4-8. Every number timed from release
 * inherits that offset. It is constant across attempts of the same style, so
 * differences BETWEEN shots are trustworthy while the absolute value is not,
 * and the report says so rather than implying a precision it does not have.
 *
 * SIDE-ON ONLY. Elbow flare, guide-hand position and left-right alignment are
 * frontal questions and are not answered here. A frontal clip is refused for
 * this task rather than measured badly.
 */
export const DEFAULT_SHOT_CFG = {
  smoothWin: 3,
  /* Everything about the hand is measured AGAINST THE SHOULDER, in hip-heights
   * (F._scale), not against the floor.
   *
   * The first version asked for a hand 0.95 hip-heights above the floor. That
   * is the height of a hand hanging at the side: every dribble, every chest
   * pass and every time the ball was picked up cleared it, and each one that
   * had a small dip in front became a "shot" (Bas, 2026-09-10: extra shots,
   * odd numbers). Measured from the shoulder the rule means what it says --
   * the hand finished above the head -- and it holds while the body is in the
   * air, where a floor-based height has the jump folded into it.
   *
   * For scale: the nose is about 0.2 hip-heights above the shoulder, the top of
   * the head about 0.4, and a shooting arm at release puts the wrist 0.6-0.8
   * above the shoulder. */
  minOverhead: 0.45,
  // The hand has to come UP into the shot from low -- chest or below. A hand
  // that was already high and went a little higher is not a shot.
  minRise: 0.5,
  // ...and come DOWN after it. Two peaks with less than this between them are
  // one shot (a set point then the release; a wobble in the follow-through).
  minDrop: 0.35,
  // How far before release the dip is looked for. Without a limit the first
  // shot's dip was the lowest hand anywhere before it -- bending to pick up
  // the ball ten seconds earlier -- and its load time and knee came from there.
  dipLookS: 1.5,
  // How long a held follow-through may last before the arm must come down.
  holdS: 2.5,
  // Two shots cannot be closer than this.
  minGapS: 0.8,
  // How long after release the window runs, in seconds: long enough for the
  // landing and the quarter second after it (the load figure's last instant).
  followS: 0.9,
  // Below this the clip is frontal and the sagittal measures are not valid.
  minFrontality: 0.6,
};

/** Jump-shot features: the jump, plus the shooting arm. */
export function buildShotFeatures(poses, cfg = DEFAULT_SHOT_CFG) {
  const F = buildJumpFeatures(poses);
  const shotFacing = facingSign(poses);
  F._facing = shotFacing;
  const frames = Object.keys(poses).map(Number).sort((a, b) => a - b);
  const n = F._n, lo = F._lo;
  for (const k of ["wrist_y_l", "wrist_y_r", "wrist_x_l", "wrist_x_r",
                   "elbow_flex_l", "elbow_flex_r", "head_y", "over_l", "over_r", "sh_flex_l", "sh_flex_r"]) {
    F[k] = new Array(n).fill(NaN);
  }
  for (const fi of frames) {
    const i = fi - lo, lm = poses[fi];
    const ls = lm.left_shoulder, rs = lm.right_shoulder;
    const le = lm.left_elbow, re = lm.right_elbow;
    const lw = lm.left_wrist, rw = lm.right_wrist;
    if (lw) { F.wrist_y_l[i] = lw[1]; F.wrist_x_l[i] = lw[0]; }
    if (rw) { F.wrist_y_r[i] = rw[1]; F.wrist_x_r[i] = rw[0]; }
    // Height above the shoulder. Each wrist against the mean of both
    // shoulders, so a left/right label swap on the shoulders changes nothing.
    const shY = ls && rs ? (ls[1] + rs[1]) / 2 : (ls || rs || [NaN, NaN])[1];
    if (lw && isNum(shY)) F.over_l[i] = (shY - lw[1]) / F._scale;
    if (rw && isNum(shY)) F.over_r[i] = (shY - rw[1]) / F._scale;
    F.elbow_flex_l[i] = 180 - angle3(ls, le, lw);
    F.elbow_flex_r[i] = 180 - angle3(rs, re, rw);
    /* Shoulder flexion for the stick figure: the upper arm against the trunk
     * line continued down through the shoulder, positive toward the front --
     * hipFlexSigned with a point mirrored above the shoulder as the "trunk". */
    const hp = mid(lm.left_hip, lm.right_hip);
    for (const [sd, S, E] of [["l", ls, le], ["r", rs, re]]) {
      if (S && E && hp) F["sh_flex_" + sd][i] = hipFlexSigned([2 * S[0] - hp[0], 2 * S[1] - hp[1]], S, E, shotFacing);
    }
    if (lm.nose) F.head_y[i] = lm.nose[1];
  }
  /* The shooting hand is the one that goes highest.
   *
   * Not the one that is higher on average, and not a handedness setting: the
   * guide hand rides up with the ball and separates only at the top, so the
   * two are close together for most of every shot and only the peak tells them
   * apart. Picking it per clip rather than per athlete also means a left-handed
   * athlete, or a right-hander shooting lefty for a drill, needs no setting.
   * Smoothed first, so one frame of a wrist flung up by a tracking glitch
   * cannot pick the side on its own.
   */
  const top = (a) => { const v = smooth(interpNan(a), cfg.smoothWin || 3).filter(isNum);
                       return v.length ? Math.max(...v) : -Infinity; };
  const side = top(F.over_r) >= top(F.over_l) ? "r" : "l";
  F._shootSide = side;
  F.wrist_y = F["wrist_y_" + side];
  F.wrist_x = F["wrist_x_" + side];
  F.elbow_flex = F["elbow_flex_" + side];
  // Hand height above the floor, in hip-heights -- for the release height.
  F.hand = F.wrist_y.map((y) => (isNum(y) && isNum(F._floorY)
    ? (F._floorY - y) / F._scale : NaN));
  /* What finds the shots: the HIGHER of the two hands above the shoulder,
   * frame by frame. The shooting hand is the higher one at every release, so
   * this is the shooting hand where it matters -- and it does not care which
   * label the pose model gave it, which in a side view it swaps now and then. */
  F.over = F.over_l.map((a, i) => {
    const b = F.over_r[i];
    return isNum(a) && isNum(b) ? Math.max(a, b) : isNum(a) ? a : b;
  });
  return F;
}

/** Sub-frame position of a peak (or trough) at i, from the parabola through
 *  i-1, i, i+1. Half a frame either way at most. At the 12-20 fps a phone
 *  manages live, a frame is 50-80 ms, which is the size of the difference
 *  between releasing at the top and releasing on the way down. */
function subFrame(arr, i) {
  const a = arr[i - 1], b = arr[i], c = arr[i + 1];
  if (!isNum(a) || !isNum(b) || !isNum(c)) return i;
  const den = a - 2 * b + c;
  if (!den) return i;
  const d = (0.5 * (a - c)) / den;
  return i + Math.max(-0.5, Math.min(0.5, d));
}

/**
 * One "rep" per attempt: [dip, release, end of follow-through].
 *
 * Release is peak wrist height -- see the note at the top of this section for
 * what that costs. Every window is sized in seconds from F._fps, because a
 * live recording runs at whatever rate the phone manages (often 12-20 fps),
 * not the 30 the first version assumed.
 */
export function findShotReps(F, cfg = DEFAULT_SHOT_CFG) {
  const n = F._n, fps = F._fps || 30;
  const c = { ...DEFAULT_SHOT_CFG, ...cfg };
  const over = smooth(interpNan(F.over), c.smoothWin);
  const hand = smooth(interpNan(F.hand), c.smoothWin);
  const sec = (s) => Math.max(1, Math.round(s * fps));

  // Every local top above the head.
  let peaks = [];
  for (let i = 1; i < n - 1; i++) {
    if (isNum(over[i]) && over[i] >= c.minOverhead
        && over[i] >= over[i - 1] && over[i] > over[i + 1]) peaks.push(i);
  }
  /* One shot, one peak. Two tops with no real drop between them -- the set
   * point and the release, or a wobble while the follow-through is held -- are
   * the same attempt; the higher one is its release. Tops closer than minGapS
   * are merged the same way. */
  const merged = [];
  for (const p of peaks) {
    const q = merged[merged.length - 1];
    if (q !== undefined) {
      let low = Infinity;
      for (let i = q; i <= p; i++) if (over[i] < low) low = over[i];
      if (Math.min(over[q], over[p]) - low < c.minDrop || p - q < sec(c.minGapS)) {
        if (over[p] > over[q]) merged[merged.length - 1] = p;
        continue;
      }
    }
    merged.push(p);
  }

  const reps = [];
  let prevEnd = 0;
  for (let rel of merged) {
    // The dip: the lowest the hand got in the last dipLookS before release,
    // and not before the previous shot's follow-through ended.
    const from = Math.max(prevEnd, rel - sec(c.dipLookS));
    const dip = argmin(over, from, rel);
    if (over[rel] - over[dip] < c.minRise) continue;      // the hand was already up
    if (rel - dip < 2) continue;
    /* The hand must COME DOWN again -- within holdS, so a follow-through held
     * for a second still counts. Without this, a hand raised and held (a
     * rebound, a catch above the head, standing with the ball up while
     * someone else shoots) has a highest frame like any other. When the
     * recording stops before holdS is up, a smaller drop is enough: stopping
     * the camera with the arm still up is how many live takes end. */
    const lim = rel + sec(c.holdS);
    const stop = Math.min(n - 1, lim);
    let low = over[rel];
    for (let i = rel + 1; i <= stop; i++) if (over[i] < low) low = over[i];
    const need = lim > n - 1 ? c.minDrop / 3 : c.minDrop;
    if (over[rel] - low < need) continue;
    /* Release is the hand's highest point above the FLOOR between the dip and
     * the top found above. Against the shoulder the top kept coming at the
     * landing: the shoulders drop as the knees take the load while the
     * follow-through is still held up, so the hand reads highest "above the
     * shoulder" just after touch-down (Bas, 2026-10-15). */
    let relF = dip;
    for (let i = dip; i <= rel; i++) if (isNum(hand[i]) && !(hand[i] <= hand[relF])) relF = i;
    if (relF > dip + 1) rel = relF;
    const end = Math.min(n - 1, rel + sec(c.followS));
    if (end <= rel) continue;
    reps.push([dip, rel, end]);
    prevEnd = end;
  }
  return { reps, rise: hand, over,
           refused: reps.length ? null : "noShots",
           shootSide: F._shootSide };
}

/**
 * What one attempt did.
 *
 * `apexOffset_s` is the only number here that is hard to get any other way and
 * is worth the whole module: whether the ball left the hand on the way up, at
 * the top, or on the way down. Negative is before the apex. Both the release
 * and the apex are placed between frames (subFrame), which at live frame
 * rates is the difference between a number and a coin toss.
 */
export function shotMetrics(F, rep, fps, pxPerM, cfg = DEFAULT_SHOT_CFG) {
  const [dip, rel, end] = rep;
  const wristY = interpNan(F.wrist_y), hipY = interpNan(F.hip_cy);
  const elbow = interpNan(F.elbow_flex), knee = interpNan(F.knee_flex);
  const over = F.over ? smooth(interpNan(F.over), cfg.smoothWin || 3) : null;
  const m = (px) => (pxPerM > 0 ? +(px / pxPerM).toFixed(3) : null);
  // The apex of the BODY, not of the hand: the highest the hips got between
  // the dip and the end of the follow-through.
  let apex = dip;
  for (let i = dip; i <= end; i++) if (hipY[i] < hipY[apex]) apex = i;
  const relT = over ? subFrame(over, rel) : rel;
  const apexT = apex > dip && apex < end ? subFrame(hipY.map((y) => -y), apex) : apex;
  /* The legs' load: the deepest the knee bent in the second before release.
   * Not the knee at the hand's lowest frame -- the ball bottoms out at the
   * chest while the knees are still going down, or before they start. */
  let kneeMax = NaN;
  for (let i = Math.max(0, rel - Math.round(fps)); i <= rel; i++) {
    if (isNum(knee[i]) && !(knee[i] <= kneeMax)) kneeMax = knee[i];
  }
  // Flight, by the same rule the jumps use, so a jump shot and a
  // countermovement jump do not report height two different ways.
  const lift = cfg.liftFrac ?? DEFAULT_JUMP_CFG.liftFrac;
  let air = 0;
  for (let i = dip; i <= end; i++) {
    if (F.foot_rise[i] > lift * F._scale) air++;
  }
  const flight = air / fps;
  const G = 9.80665;
  /* The chain, legs to hand. Peak knee-extension and elbow-extension rates in
   * the push from the dip to release, and how long after the legs the arm
   * peaked: a shot that lets the legs finish before the arm starts loses the
   * energy the legs made ("two-motion" shot), one that fires both at once is
   * all arm. Wrist speed at release is the hand's speed in the picture plane
   * -- a floor under the ball's launch speed, not the ball. Fade is how far
   * the hips drifted sideways in the picture from the dip to the end of the
   * follow-through. */
  const rate = (arr, i) => (i > 0 && i < arr.length - 1 ? (arr[i + 1] - arr[i - 1]) * fps / 2 : NaN);
  let kneeV = 0, elbowV = 0, tK = dip, tE = rel;
  for (let i = Math.max(1, dip); i <= Math.min(rel + 1, F._n - 2); i++) {
    const kv = -rate(knee, i), ev = -rate(elbow, i);
    if (kv > kneeV) { kneeV = kv; tK = i; }
    if (ev > elbowV) { elbowV = ev; tE = i; }
  }
  const wx = interpNan(F.wrist_x), hipX = interpNan(F.hip_cx);
  const wristV = rel > 0 && rel < F._n - 1 && pxPerM > 0
    ? Math.hypot(wx[rel + 1] - wx[rel - 1], wristY[rel + 1] - wristY[rel - 1]) * fps / 2 / pxPerM : NaN;
  const fade = pxPerM > 0 && isNum(hipX[dip]) && isNum(hipX[end]) ? Math.abs(hipX[end] - hipX[dip]) / pxPerM : NaN;
  /* Release speed and angle: the hand's velocity at its FASTEST in the last
   * 0.3 s before the top of its path -- the ball leaves the hand while the
   * hand is still moving, and at the very top (the release frame used above,
   * the hand's highest point) its velocity is zero by definition, which is
   * why the old "wrist at release" column read 0.1-1 m/s. Picture plane,
   * angle from the horizontal. */
  let vRel = NaN, angRel = NaN;
  if (pxPerM > 0) {
    for (let i = Math.max(1, rel - Math.round(0.3 * fps)); i <= Math.min(rel, F._n - 2); i++) {
      const vx = (wx[i + 1] - wx[i - 1]) * fps / 2 / pxPerM, vy = -(wristY[i + 1] - wristY[i - 1]) * fps / 2 / pxPerM;
      const sp = Math.hypot(vx, vy);
      if (isNum(sp) && !(sp <= vRel)) { vRel = sp; angRel = (Math.atan2(vy, Math.abs(vx)) * 180) / Math.PI; }
    }
  }
  /* Power of the push, per kg: centre of mass (hip centre) vertical velocity
   * times (acceleration + g), from the dip to take-off (or release, if the
   * feet never left). Peak, and the mean over the upward part. The page
   * multiplies by body mass for watts. */
  let pPeak = NaN, pMean = NaN;
  if (pxPerM > 0) {
    const yM = smooth(hipY.map((y) => (F._floorY - y) / pxPerM), 5);
    let off = rel;
    for (let i = dip; i <= rel; i++) if (F.foot_rise[i] > lift * F._scale) { off = i; break; }
    const P = [];
    for (let i = Math.max(1, dip); i <= Math.min(off, F._n - 2); i++) {
      const v = (yM[i + 1] - yM[i - 1]) * fps / 2, a = (yM[i + 1] - 2 * yM[i] + yM[i - 1]) * fps * fps;
      if (isNum(v) && isNum(a) && v > 0) P.push(v * (a + G));
    }
    if (P.length) { pPeak = Math.max(...P); pMean = P.reduce((x, y) => x + y, 0) / P.length; }
  }
  /* The shot path: the shooting wrist from the dip to just past release, as
   * height above the floor against horizontal distance from the release point,
   * positive in the direction the athlete faces (toward the basket). Metres. */
  const path = { x: [], y: [], t: [], rel: 0 };   // t: the video time of each point (build 353), so a click can go there
  if (pxPerM > 0) {
    const fc = F._facing || 1, stop = Math.min(F._n - 1, rel + Math.round(0.1 * fps));
    for (let i = dip; i <= stop; i++) {
      if (!isNum(wx[i]) || !isNum(wristY[i])) continue;
      if (i === rel) path.rel = path.x.length;
      path.x.push(+(fc * (wx[i] - wx[rel]) / pxPerM).toFixed(3));
      path.y.push(+((F._floorY - wristY[i]) / pxPerM).toFixed(3));
      path.t.push(+(i / fps).toFixed(3));
    }
  }
  const extras = {
    shot_path: path.x.length > 2 ? path : null,
    release_speed_ms: isNum(vRel) ? +vRel.toFixed(2) : null,
    release_angle_deg: isNum(angRel) ? +angRel.toFixed(1) : null,
    peak_power_wkg: isNum(pPeak) ? +pPeak.toFixed(1) : null,
    mean_power_wkg: isNum(pMean) ? +pMean.toFixed(1) : null,
    knee_ext_vel_dps: kneeV ? +kneeV.toFixed(0) : null,
    elbow_ext_vel_dps: elbowV ? +elbowV.toFixed(0) : null,
    legs_to_arm_s: kneeV && elbowV ? +((tE - tK) / fps).toFixed(3) : null,
    release_wrist_speed_ms: isNum(wristV) ? +wristV.toFixed(2) : null,
    fade_m: isNum(fade) ? +fade.toFixed(2) : null,
  };
  return {
    ...extras,
    release_height_m: m(F._floorY - wristY[rel]),
    dip_hand_m: m(F._floorY - wristY[dip]),
    release_elbow_deg: isNum(elbow[rel]) ? +elbow[rel].toFixed(1) : null,
    dip_elbow_deg: isNum(elbow[dip]) ? +elbow[dip].toFixed(1) : null,
    knee_flex_at_dip_deg: isNum(kneeMax) ? +kneeMax.toFixed(1) : null,
    // Up from the dip to release: the part of a shot a coach calls the motion.
    load_s: +((relT - dip) / fps).toFixed(3),
    follow_s: +((end - rel) / fps).toFixed(3),
    // Negative: released on the way up. Positive: released while falling.
    apex_offset_s: +((relT - apexT) / fps).toFixed(3),
    flight_s: air ? +flight.toFixed(3) : 0,
    jump_height_m: air ? +((G * flight * flight) / 8).toFixed(3) : 0,
    shoot_side: F._shootSide,
  };
}

/* ---- racket strokes (tennis, padel) ------------------------------------------
 *
 * A stroke is found from the BODY: the racket hand is the fastest thing on a
 * player, and a swing is a burst of hand speed with a quiet arm either side.
 * Hand speed is measured against the hips, so running to the ball is not a
 * swing, and in hip-heights per second, so it holds at any camera distance.
 *
 * What this cannot see is the racket or the ball. "Hand speed" is the wrist,
 * in the picture plane -- a floor under the true speed whenever the swing has
 * a component toward or away from the camera, and well below racket-head
 * speed always. The ball's numbers come from src/balltrack.js, separately.
 *
 * Forehand or backhand is which way the hand crosses the chest: a forehand
 * starts out on the racket side and finishes across the body, a backhand
 * starts across and finishes out. That is read along the shoulder line. From
 * behind or in front the shoulder line is in the picture; side-on it points
 * at the camera, and the pose model's depth (third element of a landmark,
 * when the recorder kept it) is what is left. With neither, the stroke is
 * counted and left unnamed rather than guessed. */
export const DEFAULT_STROKE_CFG = {
  smoothWin: 3,
  // Peak hand speed a swing must reach, in hip-heights per second. A hip is
  // about 0.95 m up, so this is roughly 4 m/s: above an arm swinging on a run
  // (2-3), below any stroke hit with intent (6-15).
  minSpeed: 4.0,
  // ...and at least this share of the clip's own fastest swings, so a clip of
  // hard hitting does not count every recovery step of the arm.
  relPeak: 0.5,
  // The arm coming back to ready after a stroke is fast too. A burst within
  // this long of a stroke, and under this share of its speed, is that.
  recoverS: 1.0, recoverFrac: 0.6,
  // Two strokes cannot be closer than this.
  minGapS: 0.6,
  // The swing runs out from the peak to where speed falls to this share of it,
  edgeFrac: 0.3,
  // and no further than this either side.
  maxHalfS: 0.7,
  // Wrist this far above the shoulders at some point in the swing: a serve or
  // a smash. A topspin forehand finishes by the ear, 0.2 at most.
  minOverhead: 0.5,
  // How far across the chest (in shoulder widths) the hand must travel for
  // the stroke to be named.
  minCross: 0.25,
  // "l" or "r" to fix the racket hand; null picks the faster hand of the clip.
  side: null,
};

/** Stroke features: the jump shot's (both wrists, hand above shoulder) plus
 *  the shoulders one by one and, where the frames carry it, depth. */
export function buildStrokeFeatures(poses) {
  const F = buildShotFeatures(poses);
  const frames = Object.keys(poses).map(Number).sort((a, b) => a - b);
  const n = F._n, lo = F._lo;
  for (const k of ["sh_x_l", "sh_x_r", "sh_z_l", "sh_z_r", "wrist_z_l", "wrist_z_r"]) {
    F[k] = new Array(n).fill(NaN);
  }
  for (const fi of frames) {
    const i = fi - lo, lm = poses[fi];
    for (const [sd, name] of [["l", "left"], ["r", "right"]]) {
      const sh = lm[name + "_shoulder"], wr = lm[name + "_wrist"];
      if (sh) { F["sh_x_" + sd][i] = sh[0]; if (isNum(sh[2])) F["sh_z_" + sd][i] = sh[2]; }
      if (wr && isNum(wr[2])) F["wrist_z_" + sd][i] = wr[2];
    }
  }
  return F;
}

/** Hand speed against the hips, hip-heights per second, for one side. */
function handSpeed(F, sd, fps, win) {
  const n = F._n;
  const hx = interpNan(F.hip_cx), hy = interpNan(F.hip_cy);
  const x = smooth(interpNan(F["wrist_x_" + sd]).map((v, i) => v - hx[i]), win);
  const y = smooth(interpNan(F["wrist_y_" + sd]).map((v, i) => v - hy[i]), win);
  const v = new Array(n).fill(NaN);
  for (let i = 1; i < n - 1; i++) {
    const d = Math.hypot(x[i + 1] - x[i - 1], y[i + 1] - y[i - 1]);
    if (isNum(d)) v[i] = (d * fps) / 2 / (F._scale || 1);
  }
  if (n > 2) { v[0] = v[1]; v[n - 1] = v[n - 2]; }
  return v;
}

/** Where the racket hand is along the shoulder line, in shoulder widths from
 *  the middle of the chest: positive out on the racket side, negative across
 *  the body. NaN where the shoulder line cannot be placed. */
function crossBody(F, side) {
  const o = side === "r" ? "l" : "r", n = F._n, scale = F._scale || 1;
  const sx = interpNan(F["sh_x_" + side]), ox = interpNan(F["sh_x_" + o]);
  const sz = interpNan(F["sh_z_" + side]), oz = interpNan(F["sh_z_" + o]);
  const wx = interpNan(F["wrist_x_" + side]), wz = interpNan(F["wrist_z_" + side]);
  const hasZ = sz.some(isNum) && oz.some(isNum) && wz.some(isNum);
  // Without depth: the shoulder line's direction in the picture, one sign for
  // the whole clip, and only if the shoulders are actually apart in it.
  const gaps = sx.map((v, i) => v - ox[i]).filter(isNum);
  const med = gaps.length ? nanmedian(gaps) : NaN;
  const flat = isNum(med) && Math.abs(med) >= 0.12 * scale ? Math.sign(med) : 0;
  const u = new Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    const mx = (sx[i] + ox[i]) / 2;
    if (hasZ && isNum(sz[i]) && isNum(oz[i]) && isNum(wz[i])) {
      const ax = sx[i] - ox[i], az = sz[i] - oz[i], aa = ax * ax + az * az;
      if (aa > (0.1 * scale) ** 2) {
        u[i] = ((wx[i] - mx) * ax + (wz[i] - (sz[i] + oz[i]) / 2) * az) / aa;
        continue;
      }
    }
    // Shoulder breadth is about half a hip-height.
    if (flat && isNum(wx[i]) && isNum(mx)) u[i] = (flat * (wx[i] - mx)) / (0.49 * scale);
  }
  return u;
}

/**
 * One "rep" per stroke: [swing start, fastest hand (taken as contact), end of
 * the follow-through]. `types[i]` is "forehand", "backhand", "overhead" or
 * null (counted, not named).
 */
export function findStrokeReps(F, cfg = DEFAULT_STROKE_CFG) {
  const n = F._n, fps = F._fps || 30;
  const c = { ...DEFAULT_STROKE_CFG, ...cfg };
  const sec = (s) => Math.max(1, Math.round(s * fps));
  const sp = { l: handSpeed(F, "l", fps, c.smoothWin), r: handSpeed(F, "r", fps, c.smoothWin) };
  const p98 = (a) => { const v = a.filter(isNum); return v.length ? nanpercentile(v, 98) : 0; };
  const side = c.side === "l" || c.side === "r" ? c.side : (p98(sp.r) >= p98(sp.l) ? "r" : "l");
  const v = sp[side];
  const thr = Math.max(c.minSpeed, c.relPeak * p98(v));

  let peaks = [];
  for (let i = 1; i < n - 1; i++) {
    if (!(isNum(v[i]) && v[i] >= thr && v[i] >= v[i - 1] && v[i] > v[i + 1])) continue;
    // One frame of a wrist flung across the picture by the tracker is not a
    // swing: its neighbours have to be moving too.
    if (Math.min(v[i - 1], v[i + 1]) < 0.4 * v[i]) continue;
    peaks.push(i);
  }
  const merged = [];
  for (const p of peaks) {
    const q = merged[merged.length - 1];
    if (q !== undefined && p - q < sec(c.minGapS)) {
      if (v[p] > v[q]) merged[merged.length - 1] = p;
      continue;
    }
    if (q !== undefined && p - q < sec(c.recoverS) && v[p] < c.recoverFrac * v[q]) continue;
    merged.push(p);
  }

  const u = crossBody(F, side);
  const over = interpNan(F["over_" + side]);
  const meanOf = (a, from, to) => {
    const w = a.slice(from, to + 1).filter(isNum);
    return w.length ? w.reduce((x, y) => x + y, 0) / w.length : NaN;
  };
  const reps = [], types = [];
  let prevEnd = 0;
  for (const p of merged) {
    let a = p, b = p;
    while (a > prevEnd && p - a < sec(c.maxHalfS) && v[a - 1] > c.edgeFrac * v[p]) a--;
    while (b < n - 1 && b - p < sec(c.maxHalfS) && v[b + 1] > c.edgeFrac * v[p]) b++;
    if (a > prevEnd) a--;
    if (b < n - 1) b++;
    if (p - a < 1 || b - p < 1) continue;
    let type = null;
    let top = -Infinity;
    for (let k = a; k <= b; k++) if (isNum(over[k]) && over[k] > top) top = over[k];
    if (top >= c.minOverhead) type = "overhead";
    else {
      const before = meanOf(u, a, a + Math.floor((p - a) / 2));
      const after = meanOf(u, p + Math.ceil((b - p) / 2), b);
      const du = after - before;
      if (isNum(du) && Math.abs(du) >= c.minCross) type = du < 0 ? "forehand" : "backhand";
    }
    reps.push([a, p, b]);
    types.push(type);
    prevEnd = b;
  }
  return { reps, types, speed: v, cross: u, racketSide: side,
           refused: reps.length ? null : "noStrokes" };
}

/** What one stroke did. Speeds are the WRIST's, in the picture plane. */
export function strokeMetrics(F, rep, fps, pxPerM, found, i) {
  const [a, p, b] = rep;
  const side = found.racketSide;
  const v = found.speed[p];
  const ms = isNum(v) && pxPerM > 0 ? (v * (F._scale || 1)) / pxPerM : null;
  const wy = interpNan(F["wrist_y_" + side]);
  const knee = interpNan(F.knee_flex);
  let kneeMax = NaN;
  for (let k = a; k <= p; k++) if (isNum(knee[k]) && !(knee[k] <= kneeMax)) kneeMax = knee[k];
  return {
    stroke_type: found.types[i] ?? null,
    racket_side: side,
    hand_speed_ms: ms != null ? +ms.toFixed(2) : null,
    hand_speed_kmh: ms != null ? +(ms * 3.6).toFixed(1) : null,
    contact_height_m: pxPerM > 0 && isNum(wy[p]) ? +((F._floorY - wy[p]) / pxPerM).toFixed(2) : null,
    knee_flex_load_deg: isNum(kneeMax) ? +kneeMax.toFixed(1) : null,
    // The frame the hand was fastest on, in the clip's own frame numbering:
    // what the ball track is lined up against.
    contact_frame: (F._lo || 0) + p,
    contact_s: +(p / fps).toFixed(3),
  };
}

/* ---- more strength and rehab exercises (2026-10-09) ---------------------
 *
 * Ten movements on one shared feature set: three isometric holds (plank, side
 * plank, wall sit) and seven rep tasks (deadlift / RDL, lunge, glute bridge,
 * overhead press, biceps curl, bent-over row, lateral / front raise).
 *
 * Each rep task is cut on ONE angle-like signal oriented so the rep's middle
 * is its maximum, the same trough -> peak -> trough rule the kick back uses,
 * with a minimum excursion so a fidget is not a rep. Holds are the longest
 * stretch where the posture is held, reported as one rep with its duration
 * and how well the line was kept.
 *
 * All ten are `openChain` here: angles and timing only. The ground-reaction,
 * moment and muscle models were built and checked on squats, jumps and gait;
 * running them on a hinge or a lying bridge would print numbers nobody has
 * validated (see bioscout_msk_evidence). */
export function buildMoreFeatures(poses) {
  const F = buildSquatFeatures(poses);
  const frames = Object.keys(poses).map(Number).sort((a, b) => a - b);
  const lo = F._lo, n = F._n;
  for (const k of ["elbow_flex", "elbow_flex_l", "elbow_flex_r", "shoulder_elev",
                   "wrist_rise", "body_line", "body_tilt", "trunk_pitch",
                   "ankle_ahead_l", "ankle_ahead_r"]) F[k] = new Array(n).fill(NaN);
  const facing = facingSign(poses);
  F._facing = facing;
  for (const fi of frames) {
    const i = fi - lo, lm = poses[fi];
    const L = (s) => lm["left_" + s], R = (s) => lm["right_" + s];
    const el = 180 - angle3(L("shoulder"), L("elbow"), L("wrist"));
    const er = 180 - angle3(R("shoulder"), R("elbow"), R("wrist"));
    F.elbow_flex_l[i] = el; F.elbow_flex_r[i] = er;
    F.elbow_flex[i] = nanmean([el, er]);
    // Arm elevation: 0 hanging by the side, 90 level, 180 straight overhead --
    // front-on that is abduction, side-on flexion; either way "how high".
    F.shoulder_elev[i] = nanmean([angle3(L("hip"), L("shoulder"), L("elbow")),
                                  angle3(R("hip"), R("shoulder"), R("elbow"))]);
    const sh = mid(L("shoulder"), R("shoulder")), hp = mid(L("hip"), R("hip"));
    const an = mid(L("ankle"), R("ankle")), wr = mid(L("wrist"), R("wrist"));
    const elb = mid(L("elbow"), R("elbow"));
    // Wrist height above the shoulder in upper-arm lengths: scale-free, so the
    // press reads the same at any camera distance.
    if (sh && wr && elb) {
      const ua = Math.hypot(elb[0] - sh[0], elb[1] - sh[1]);
      if (ua > 1e-6) F.wrist_rise[i] = (sh[1] - wr[1]) / ua;
    }
    // Body line: how far shoulder-hip-ankle is from straight (0 = a plank),
    // and the tilt of the shoulder-ankle line from horizontal.
    if (sh && hp && an) {
      F.body_line[i] = 180 - angle3(sh, hp, an);
      F.body_tilt[i] = Math.abs(Math.atan2(Math.abs(an[1] - sh[1]), Math.abs(an[0] - sh[0]) || 1e-6) * 180 / Math.PI);
    }
    // How far each ankle is in front of the hip, in the facing direction:
    // the front leg of a lunge is the one whose foot is ahead.
    if (hp && L("ankle")) F.ankle_ahead_l[i] = facing * (L("ankle")[0] - hp[0]);
    if (hp && R("ankle")) F.ankle_ahead_r[i] = facing * (R("ankle")[0] - hp[0]);
    if (sh && hp) F.trunk_pitch[i] = Math.abs(Math.atan2(sh[0] - hp[0], hp[1] - sh[1]) * 180 / Math.PI);
  }
  return F;
}

export const DEFAULT_MORE_CFG = { minRepFrames: 8, smoothWin: 5, minHoldS: 2 };

/** Trough -> peak -> trough reps of one signal, each moving at least `minExc`. */
function cycleReps(sig, minExc, cfg) {
  const y0 = smooth(interpNan(sig), cfg.smoothWin);
  const base = nanpercentile(y0, 10);
  const y = y0.map((v) => v - base);
  const peaks = localMaxima(y, cfg.minRepFrames, 0.6 * minExc);
  const reps = [];
  for (let k = 0; k < peaks.length; k++) {
    const pk = peaks[k];
    const left = k > 0 ? peaks[k - 1] : 0;
    const right = k < peaks.length - 1 ? peaks[k + 1] : y.length - 1;
    const t0 = pk > left ? argmin(y, left, pk) : left;
    const t1 = right > pk ? argmin(y, pk, right) : right;
    if (t1 - t0 < cfg.minRepFrames || pk - t0 < 2 || t1 - pk < 2) continue;
    if (y[pk] - Math.max(y[t0], y[t1]) < minExc) continue;
    reps.push([t0, pk, t1]);
  }
  return { reps, sig: y, depth: y };
}

/** The longest stretch where `ok(i)` holds, gaps of up to 0.3 s bridged. */
function holdRep(F, ok, cfg) {
  const n = F._n, fps = F._fps || 30, gap = Math.round(0.3 * fps);
  let best = null, s = -1, miss = 0;
  for (let i = 0; i <= n; i++) {
    const good = i < n && ok(i);
    if (good) { if (s < 0) s = i; miss = 0; }
    else if (s >= 0 && (++miss > gap || i === n)) {
      const e = i - miss;
      if (!best || e - s > best[1] - best[0]) best = [s, e];
      s = -1; miss = 0;
    }
  }
  if (!best || (best[1] - best[0]) / fps < cfg.minHoldS) return { reps: [], depth: [] };
  return { reps: [[best[0], best[1], best[1]]], depth: [] };
}

const at = (a, i) => (a && isNum(a[i]) ? a[i] : NaN);
const MORE_FIND = {
  plank: (F, c) => holdRep(F, (i) => at(F.body_tilt, i) < 35 && at(F.body_line, i) < 35, c),
  sideplank: (F, c) => holdRep(F, (i) => at(F.body_tilt, i) < 50 && at(F.body_line, i) < 35, c),
  wallsit: (F, c) => holdRep(F, (i) => at(F.knee_flex, i) > 55 && at(F.knee_flex, i) < 125
                                    && at(F.trunk_pitch, i) < 35, c),
  deadlift: (F, c) => cycleReps(F.hip_flex, 35, c),
  bridge: (F, c) => {
    const rest = nanpercentile(F.hip_flex, 80);
    return cycleReps(F.hip_flex.map((v) => rest - v), 20, c);
  },
  ohpress: (F, c) => cycleReps(F.wrist_rise, 0.8, c),
  curl: (F, c) => cycleReps(F.elbow_flex, 50, c),
  row: (F, c) => cycleReps(F.elbow_flex, 40, c),
  raise: (F, c) => cycleReps(F.shoulder_elev, 40, c),
  // Lunge: the hip drops and comes back; the front leg is the one whose foot
  // is ahead of the hip at the bottom, and each rep is tagged with it.
  lunge: (F, c) => {
    const f = cycleReps(F.depth, 0.08, c);
    const knee = interpNan(F.knee_flex);
    f.reps = f.reps.filter(([a, p, b]) => knee[p] - Math.min(knee[a], knee[b]) >= 30);
    f.repSides = f.reps.map(([, p]) => (at(F.ankle_ahead_l, p) >= at(F.ankle_ahead_r, p) ? "l" : "r"));
    f.sideReps = { l: f.reps.filter((_, i) => f.repSides[i] === "l"), r: f.reps.filter((_, i) => f.repSides[i] === "r") };
    return f;
  },
};
/* Generic movement: the fallback when nothing specific was recognised. The
 * joint with the largest range in the clip drives the cycles; if it never
 * repeats, the whole clip is one "rep", so angles, curves and the joint-load
 * figure are still shown rather than "nothing found". */
MORE_FIND.movement = (F, c) => {
  const cands = ["knee_flex", "hip_flex", "elbow_flex", "shoulder_elev", "trunk_pitch"]
    .map((k) => { const v = (F[k] || []).filter(isNum); return [k, v.length ? Math.max(...v) - Math.min(...v) : 0]; })
    .sort((a, b) => b[1] - a[1]);
  const [key, rom] = cands[0];
  const f = rom >= 25 ? cycleReps(F[key], Math.max(20, 0.5 * rom), c) : { reps: [], depth: [] };
  f.driver = key;
  if (!f.reps.length && F._n > 10) {
    const y = interpNan(F[key] || []); let pk = 0;
    for (let i = 1; i < y.length; i++) if (isNum(y[i]) && (!isNum(y[pk]) || y[i] > y[pk])) pk = i;
    f.reps = [[0, Math.min(Math.max(pk, 1), F._n - 2), F._n - 1]];
  }
  return f;
};
/* Whole trial, one "rep", no detection of anything.
 *
 * Every other finder answers "where are the reps"; this one is for the trials
 * where that question has no answer -- a warm-up, a drill, a movement the app
 * has never heard of, a clip someone just wants the angles out of. Asking a
 * rep finder to guess there produces cycles that are an artefact of the
 * threshold rather than of the movement, so nothing is guessed: the clip is
 * the unit, and every angle, curve and range is still measured over it. */
MORE_FIND.generic = (F) => {
  const n = F._n || 0;
  // The midpoint stands in for the "top" the rep machinery expects; nothing
  // generic reports is computed from it, and no phase split is claimed.
  return n >= 2 ? { reps: [[0, Math.max(1, (n - 1) >> 1), n - 1]], depth: [], driver: null }
                : { reps: [], depth: [], driver: null };
};
const moreFinder = (id) => (F, cfg = DEFAULT_MORE_CFG) => MORE_FIND[id](F, cfg);

/** Per-rep numbers for the ten, from the measured angles in the rep window. */
export function moreMetrics(activity, F, rep, fps, found, i) {
  const [t0, pk, t1] = rep;
  const seg = (k) => interpNan(F[k] || []).slice(t0, t1 + 1).filter(isNum);
  const mx = (k) => { const v = seg(k); return v.length ? +Math.max(...v).toFixed(1) : null; };
  const mn = (k) => { const v = seg(k); return v.length ? +Math.min(...v).toFixed(1) : null; };
  const mean = (k) => { const v = seg(k); return v.length ? +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : null; };
  const rng = (k) => { const a = mx(k), b = mn(k); return a != null && b != null ? +(a - b).toFixed(1) : null; };
  const o = {};
  switch (activity) {
    case "plank": case "sideplank":
      o.hold_s = +((t1 - t0) / fps).toFixed(1);
      o.body_line_mean_deg = mean("body_line");
      o.body_line_max_deg = mx("body_line");
      o.main_range = o.hold_s; break;
    case "wallsit":
      o.hold_s = +((t1 - t0) / fps).toFixed(1);
      o.knee_flex_mean_deg = mean("knee_flex");
      o.hip_flex_mean_deg = mean("hip_flex");
      o.main_range = o.hold_s; break;
    case "deadlift":
      o.hip_flex_max_deg = mx("hip_flex");
      o.hip_range_deg = rng("hip_flex");
      o.trunk_pitch_max_deg = mx("trunk_pitch");
      o.knee_flex_at_bottom_deg = isNum(F.knee_flex[pk]) ? +F.knee_flex[pk].toFixed(1) : null;
      o.main_range = o.hip_range_deg; break;
    case "bridge":
      o.hip_range_deg = rng("hip_flex");
      o.hip_flex_top_deg = mn("hip_flex");      // 0 = shoulders, hips and knees in a line
      o.main_range = o.hip_range_deg; break;
    case "ohpress":
      o.elbow_flex_top_deg = isNum(F.elbow_flex[pk]) ? +F.elbow_flex[pk].toFixed(1) : null;   // lockout
      o.shoulder_elev_max_deg = mx("shoulder_elev");
      o.trunk_motion_deg = rng("trunk_pitch");
      o.main_range = rng("wrist_rise"); break;
    case "curl": case "row":
      o.elbow_flex_max_deg = mx("elbow_flex");
      o.elbow_flex_min_deg = mn("elbow_flex");
      o.elbow_range_deg = rng("elbow_flex");
      if (activity === "curl") o.shoulder_swing_deg = rng("shoulder_elev");
      else o.trunk_pitch_mean_deg = mean("trunk_pitch");
      o.main_range = o.elbow_range_deg; break;
    case "movement": case "generic":
      o.knee_range_deg = rng("knee_flex"); o.hip_range_deg = rng("hip_flex");
      o.elbow_range_deg = rng("elbow_flex"); o.shoulder_range_deg = rng("shoulder_elev");
      o.trunk_range_deg = rng("trunk_pitch");
      o.main_range = Math.max(...[o.knee_range_deg, o.hip_range_deg, o.elbow_range_deg, o.shoulder_range_deg].filter(isNum), 0); break;
    case "raise":
      o.shoulder_elev_max_deg = mx("shoulder_elev");
      o.shoulder_range_deg = rng("shoulder_elev");
      o.elbow_flex_mean_deg = mean("elbow_flex");
      o.main_range = o.shoulder_range_deg; break;
    case "lunge": {
      const sd = found.repSides ? found.repSides[i] : "l";
      o.stance_side = sd;
      o.front_knee_flex_max_deg = mx("knee_flex_" + sd);
      o.trunk_lean_max_deg = mx("trunk_pitch");
      o.main_range = o.front_knee_flex_max_deg; break;
    }
  }
  return o;
}

const MORE = (label, findId, extra = {}) => ({
  label, generic: true, openChain: true,
  columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_MORE_CFG,
  features: buildMoreFeatures, findReps: moreFinder(findId),
  coords: squatRepCoordinates, reference: squatReferencePositions,
  phases: ["eccentric_s", "concentric_s"], ...extra,
});
export const MORE_ACTIVITIES = {
  plank: MORE("plank", "plank", { isometric: true, phases: ["hold_s", "end_s"] }),
  sideplank: MORE("side plank", "sideplank", { isometric: true, phases: ["hold_s", "end_s"] }),
  wallsit: MORE("wall sit", "wallsit", { isometric: true, phases: ["hold_s", "end_s"] }),
  deadlift: MORE("deadlift", "deadlift"),
  lunge: MORE("lunge", "lunge", { perLeg: true, coords: perLegRepCoordinates }),
  bridge: MORE("glute bridge", "bridge", { lying: true, phases: ["concentric_s", "eccentric_s"] }),
  ohpress: MORE("overhead press", "ohpress", { armTask: true, phases: ["concentric_s", "eccentric_s"] }),
  curl: MORE("biceps curl", "curl", { armTask: true, phases: ["concentric_s", "eccentric_s"] }),
  row: MORE("bent-over row", "row", { armTask: true, phases: ["concentric_s", "eccentric_s"] }),
  raise: MORE("lateral / front raise", "raise", { armTask: true, phases: ["concentric_s", "eccentric_s"] }),
  movement: MORE("movement", "movement", { phases: ["concentric_s", "eccentric_s"] }),
  /* "Generic" -- the whole trial as one, no task assumed. `phases: null`
   * because a trial that was never cut into reps has no concentric and no
   * eccentric to time. */
  generic: MORE("whole trial", "generic", { wholeTrial: true, phases: null }),
};

export const ACTIVITIES = {
  pullup: {
    label: "pull-up", columns: DRIVEN_COORDS, defaultCfg: DEFAULT_PULLUP_CFG,
    features: buildFeatures, findReps, coords: repCoordinates,
    reference: referencePositions, phases: ["concentric_s", "eccentric_s"],
  },
  /* The phase order is the whole difference from a pull-up, and it is not
   * cosmetic: `phases` names what the first and second halves of the rep ARE.
   * A dip lowers first, so the eccentric is first, and a dip reported with a
   * pull-up's phase names would put every athlete's descent in the column
   * headed "up". */
  dip: {
    label: "dip", columns: DRIVEN_COORDS, defaultCfg: DEFAULT_DIP_CFG,
    features: buildDipFeatures, findReps: findDipReps, coords: repCoordinates,
    reference: referencePositions, phases: ["eccentric_s", "concentric_s"],
  },
  /* Lowered first, like a dip. */
  pushup: {
    label: "push-up", columns: DRIVEN_COORDS, defaultCfg: DEFAULT_PUSHUP_CFG,
    features: buildPushupFeatures, findReps: findPushupReps, coords: repCoordinates,
    reference: referencePositions, phases: ["eccentric_s", "concentric_s"],
  },
  neck: {
    label: "neck movement", columns: NECK_DRIVEN_COORDS, defaultCfg: DEFAULT_NECK_CFG,
    features: buildNeckFeatures, findReps: findNeckReps,
    coords: neckRepCoordinates, reference: neckReferencePositions,
    phases: ["out_s", "back_s"],
  },
  squat: {
    label: "squat", columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_SQUAT_CFG,
    features: buildSquatFeatures, findReps: findSquatReps,
    coords: squatRepCoordinates, reference: squatReferencePositions,
    phases: ["eccentric_s", "concentric_s"],
  },
  // Both jumps share everything but the label and what the athlete was asked
  // to do. Keeping them as separate activities means the app can say when the
  // recording disagrees with the instruction -- a squat jump with a 9 cm dip
  // in it is a countermovement jump, whatever it was called.
  cmj: {
    label: "countermovement jump", jump: true, expectCountermovement: true,
    columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_JUMP_CFG,
    features: buildJumpFeatures, findReps: findJumpReps,
    coords: squatRepCoordinates, reference: jumpReferencePositions,
    phases: ["push_s", "landing_s"],
  },
  sj: {
    label: "squat jump", jump: true, expectCountermovement: false,
    columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_JUMP_CFG,
    features: buildJumpFeatures, findReps: findJumpReps,
    coords: squatRepCoordinates, reference: jumpReferencePositions,
    phases: ["push_s", "landing_s"],
  },
  // The three asymmetric tasks. `perLeg` means the two legs are written
  // separately rather than averaged; `travels` means the athlete moves across
  // the frame, which invalidates the fixed pixel-to-metre scale the ground
  // reaction is derived from; `frontalTask` means the movement of interest is
  // out of the sagittal plane and a side-on camera is the wrong camera.
  slsquat: {
    label: "single-leg squat", perLeg: true,
    columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_SLSQUAT_CFG,
    features: buildSquatFeatures, findReps: findSLSquatReps,
    coords: perLegRepCoordinates, reference: squatReferencePositions,
    phases: ["eccentric_s", "concentric_s"],
  },
  /* Walking and running share every function here. They are separate entries
   * because the athlete was asked for one of them: an assessment that says
   * "walk" and reports "running" is telling them their test was misread, and
   * the refusal text has to talk about the task they actually performed. */
  /* The tip-toe test. Per-leg because the two sides are counted separately and
   * the comparison between them is most of the point; not `travels`, because
   * the athlete stands still, so the kinetics caveat that follows travelling
   * does not apply. */
  heelraise: {
    label: "heel raises", perLeg: true, heelRaise: true,
    columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_HEELRAISE_CFG,
    features: buildHeelRaiseFeatures, findReps: findHeelRaiseReps,
    coords: perLegRepCoordinates, reference: squatReferencePositions,
    phases: ["up_s", "down_s"],
  },
  walk: {
    label: "walking", perLeg: true, travels: true, cyclic: true, gait: true,
    columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_WALK_CFG,
    features: buildSquatFeatures, findReps: findRunReps,
    coords: perLegRepCoordinates, reference: squatReferencePositions,
    phases: ["contact_phase_s", "swing_phase_s"],
  },
  run: {
    label: "running", perLeg: true, travels: true, cyclic: true, gait: true,
    columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_RUN_CFG,
    features: buildSquatFeatures, findReps: findRunReps,
    coords: perLegRepCoordinates, reference: squatReferencePositions,
    phases: ["contact_phase_s", "swing_phase_s"],
  },
  /* A jump shot is a jump plus an arm, so it borrows the jump's coordinate set
   * and its features. It is deliberately NOT flagged `jump: true`: that flag
   * routes a rep into jumpMetrics and the jump table, which report take-off and
   * landing, and a shot is not read that way -- the events that matter are the
   * dip and the release. */
  jumpshot: {
    label: "jump shot", columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_SHOT_CFG,
    features: buildShotFeatures, findReps: findShotReps,
    coords: squatRepCoordinates, reference: jumpReferencePositions,
    phases: ["load_s", "follow_s"], shot: true,
  },
  /* A racket stroke borrows the shot's coordinate set for the legs. The
   * player may travel: `travels` keeps the force models off a clip where the
   * body crossed the court, and a stroke hit on the spot gets the legs'
   * ground reaction, muscle forces and joint loads like a squat or a jump. */
  stroke: {
    label: "racket stroke", columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_STROKE_CFG,
    features: buildStrokeFeatures, findReps: findStrokeReps,
    coords: squatRepCoordinates, reference: jumpReferencePositions,
    phases: ["swing_s", "follow_s"], stroke: true, travels: true,
  },
  /* Glute kick back. Per leg, like the heel raise: one clip, each rep tagged
   * with the leg that kicked. `openChain` because the working leg is in the
   * air -- there is no ground reaction under it to derive a moment from, and
   * the muscle-force surrogate was trained on standing, weight-bearing tasks,
   * so both are left out rather than guessed (see enrich in index.html). */
  kickback: {
    label: "glute kick back", perLeg: true, kickback: true, openChain: true,
    columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_KICKBACK_CFG,
    features: buildKickbackFeatures, findReps: findKickbackReps,
    coords: kickbackRepCoordinates, reference: squatReferencePositions,
    phases: ["kick_s", "return_s"],
  },
  /* Football kick: per leg, like the kick back, and open chain for the same
   * reason -- the kicking leg is in the air, and the moment that matters is the
   * impact, which no force plate or pose model sees. */
  kick: {
    label: "football kick", perLeg: true, kick: true, openChain: true,
    columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_KICK_CFG,
    features: buildKickFeatures, findReps: findKickReps,
    coords: perLegRepCoordinates, reference: squatReferencePositions,
    phases: ["swing_s", "follow_s"],
  },
  sidestep: {
    label: "side step", perLeg: true, travels: true, frontalTask: true,
    columns: SQUAT_DRIVEN_COORDS, defaultCfg: DEFAULT_SIDESTEP_CFG,
    features: buildSquatFeatures, findReps: findSidestepReps,
    coords: perLegRepCoordinates, reference: squatReferencePositions,
    phases: ["out_s", "back_s"],
  },
  ...MORE_ACTIVITIES,
};

/* ---- cropping a rep to the movement ----------------------------------------
 *
 * The detectors split the clip at the LOWEST point between one rep's peak and
 * the next: a pull-up runs from the bottom before it to the bottom after it.
 * That is right when reps follow each other without a pause, and wrong the
 * moment anyone rests. The argmin of a flat dead hang is whichever frame of it
 * happened to be noisiest, so rep 1 of a real set carried three seconds of
 * hanging, the tail of the athlete's setup, and a phase time of "3.69 s up"
 * that was mostly standing still; rep 4 carried a half-pull the counter had
 * rightly refused. Every curve, table value and moment computed from those
 * windows inherited the mess.
 *
 * So each rep is cut down to where its own progress signal (shoulder rise,
 * dip depth, squat depth, heel lift, hand height) leaves its resting level on
 * the way in and first returns to it on the way out -- walking outward from
 * the peak, so a second partial movement after the return is never reached.
 * A rest is found by stillness, scaled to the rep's own excursion so it holds
 * at any camera distance (details in the function). A tenth of a second
 * either side is kept so the start and the finish are in the picture. A rep
 * is never widened, only narrowed. */
export function trimToMovement(sig, rep, fps, { left = true, right = true } = {}) {
  const [b0, mid, b1] = rep;
  if (!sig || !(mid > b0) || !(b1 > mid)) return rep;
  const at = (i) => (isNum(sig[i]) ? sig[i] : NaN);
  const peak = at(mid);
  if (!isNum(peak)) return rep;
  let lo0 = Infinity, lo1 = Infinity;
  for (let i = b0; i <= mid; i++) if (isNum(sig[i]) && sig[i] < lo0) lo0 = sig[i];
  for (let i = mid; i <= b1; i++) if (isNum(sig[i]) && sig[i] < lo1) lo1 = sig[i];
  const pad = Math.max(1, Math.round(0.10 * fps));
  let s = b0, e = b1;
  /* Walking outward from the peak, each side, in two steps.
   *
   *   1. Off the top: past any pause at the peak (a chin held over the bar,
   *      a held bottom of a squat) until the signal is clearly on its way
   *      down -- half the excursion.
   *   2. On through the movement for as long as it keeps MOVING, and stop at
   *      the first stillness that lasts more than a quarter of a second, or
   *      at the resting floor. The stop is the start of that stillness.
   *
   * A level threshold alone ("back to within a tenth of the bottom") was the
   * first version, and it walked straight through a rest taken partway up --
   * an athlete re-gripping on bent arms before the next pull -- because that
   * rest is nowhere near the bottom. It also stopped late on the way in: by
   * the time the signal crosses a tenth of the excursion the pull is well
   * under way (the elbow was already 35-50 degrees bent). Stillness is what
   * a rest actually is, wherever it happens.
   *
   * "Moving" means faster than 1% of the excursion per 1/30 s -- a rep
   * taking about three seconds end to end -- so a slow drift in a dead hang
   * reads as still. */
  const slope = 0.01 * 30 / fps;
  const maxStill = Math.max(2, Math.round(0.25 * fps));
  const walk = (from, step, stopAt, lo) => {
    const A = peak - lo;
    let i = from;
    while (i !== stopAt && at(i) > peak - 0.5 * A) i += step;          // step 1
    let still = 0;
    while (i !== stopAt) {                                              // step 2
      const nxt = at(i + step);
      if (!(nxt > lo + 0.02 * A)) break;
      if (nxt < at(i) - slope * A) still = 0;
      else if (++still > maxStill) { i -= step * (still - 1); break; }
      i += step;
    }
    return i;
  };
  if (left && peak > lo0) s = Math.max(b0, walk(mid, -1, b0, lo0) - pad);
  if (right && peak > lo1) e = Math.min(b1, walk(mid, +1, b1, lo1) + pad);
  if (mid - s < 3) s = Math.max(b0, mid - 3);
  if (e - mid < 3) e = Math.min(b1, mid + 3);
  return [s, mid, e];
}

/** The signal each task's reps are cut on, oriented so the rep's middle bound
 *  is its maximum -- or null for the tasks whose windows are already defined
 *  by events (jumps: movement onset to landing; gait: contact to contact;
 *  neck: already cut to the excursion). */
function trimSignal(activity, F, found, i) {
  switch (activity) {
    case "pullup": return found.rise;
    case "dip": case "pushup": return found.drop;
    case "squat": case "slsquat": return found.depth;
    case "sidestep": return found.depth;
    case "heelraise": {
      const sd = found.repSides ? found.repSides[i] : "l";
      return smooth(interpNan(F["lift_" + sd]), 3);
    }
    case "jumpshot": return found.rise;
    case "kickback": {
      const sd = found.repSides ? found.repSides[i] : "l";
      return found.kick ? found.kick[sd] : null;
    }
    default: return (ACTIVITIES[activity]?.generic && found.sig) || null;
  }
}

/** The joint whose resting angle says whether a rep started and finished
 *  properly: the elbow for the arm tasks, the (working) knee for squats. */
function restJointSeries(activity, F, found, i) {
  if (activity === "pullup" || activity === "dip" || activity === "pushup") return interpNan(F.elbow).map((v) => 180 - v);
  if (activity === "squat") return interpNan(F.knee_flex);
  if (activity === "slsquat") {
    const sd = (found.repSides && found.repSides[i]) || (found.stanceSide === "l" ? "l" : "r");
    return F["knee_flex_" + sd] ? interpNan(F["knee_flex_" + sd]) : null;
  }
  return null;
}

export function analyse(poses, fps, { heightM = 1.75, activity = "pullup",
                                      cfg = null, osimModel = "gpk", trim = true,
                                      hold = false } = {}) {
  const spec = ACTIVITIES[activity];
  if (!spec) throw new Error(`unknown activity ${activity}`);
  const conf = cfg || spec.defaultCfg;
  const F = spec.features(poses);
  let pxPerM = 1, detail = {};
  try { ({ pxPerM, detail } = computePxPerM(poses, heightM)); }
  catch (err) { if (activity !== "neck" && !spec.generic) throw err; }
  const [refA, refB] = spec.reference(F);
  F._fps = fps;          // the jump detector sizes its floor window in seconds
  let found = spec.findReps(F, conf);
  /* An isometric neck hold is ONE rep: the whole take. The movement detector
   * looks for the head going out and coming back, and a held head under a
   * sideways pull wobbles by a few degrees -- which it dutifully cut into four
   * "movements" (Bas's lateral hold, 2026-10-01). There is nothing to cut; the
   * hold is the set. */
  const isHold = hold && activity === "neck";
  if (isHold) {
    const n = F._n || 0;
    found = { reps: n >= 2 ? [[0, n - 1, n - 1]] : [], axis: "roll", depth: [] };
  }
  // Cut every rep down to the movement (see trimToMovement). `trim: false` is
  // for test_port.mjs, which checks the detector against the Python pipeline
  // -- that pipeline does not crop, and the parity it guards is the detector's.
  // The shot keeps
  // its follow-through: the hand coming down after release is part of the
  // shot, so only the wait before the dip is trimmed.
  const bounds = found.reps.map((b, i) => {
    const sig = trimSignal(activity, F, found, i);
    return sig && trim ? trimToMovement(sig, b, fps, { right: activity !== "jumpshot" }) : b;
  });
  found.untrimmed = found.reps;
  found.reps = bounds;
  const view = viewQuality(poses);

  /* Front-on clips give two legs; side-on clips give one leg twice. Decided
   * once per clip from the view, not per rep, so a single rep where the far
   * leg happened to be visible cannot turn the whole set into a left-right
   * comparison that the rest of the clip does not support. */
  const twoSides = sidesSeparable(F, view);
  const reps = bounds.map((b, i) => {
    const { times, coords } = (activity === "squat" || spec.jump || spec.perLeg
                               || spec.shot || spec.stroke || spec.generic)
      ? spec.coords(F, b, fps, pxPerM, refA, refB,
                    { model: osimModel,
                      ankleValid: view.ankle_usable ? view.ankle_mask : false,
                      sides: twoSides })
      : activity === "neck"
        ? spec.coords(F, b, fps)
        : spec.coords(F, b, fps, pxPerM, refA, refB);
    const [b0, top, b1] = b;
    const s = {
      rep: i + 1, times, coords, bounds: b,
      duration_s: (b1 - b0) / fps,
    };
    /* The main joint at rest just before and just after the rep, from the
     * stretch the crop removed. "Did you start from straight arms" is a
     * question about the hang BEFORE the pull, which the cropped window --
     * starting as the pull starts -- no longer contains. The 20th percentile,
     * so one frame of tracking glitch cannot pass or fail it on its own. */
    const restJoint = restJointSeries(activity, F, found, i);
    const full = (found.untrimmed || [])[i];
    if (restJoint && full) {
      const pad = Math.max(1, Math.round(0.10 * fps));
      const seg = (a, z) => restJoint.slice(Math.max(0, a), Math.max(a + 1, z + 1)).filter(isNum);
      const pb = seg(full[0], b0 + pad), pa = seg(b1 - pad, full[2]);
      if (pb.length) s.rest_before_deg = +nanpercentile(pb, 20).toFixed(1);
      if (pa.length) s.rest_after_deg = +nanpercentile(pa, 20).toFixed(1);
    }
    if (spec.jump) {
      const jm = jumpMetrics(F, b, fps, pxPerM, conf);
      if (jm) {
        Object.assign(s, jm);
        s.mismatch = spec.expectCountermovement !== jm.has_countermovement;
        // The deepest the joints went before take-off (the countermovement), either side.
        const upto = Math.max(1, (jm.takeoff_frame ?? b[1]) - b[0] + 1);
        const peak = (names) => {
          let m = -Infinity;
          for (const nm of names) { const arr = coords[nm]; if (!arr) continue;
            for (let k = 0; k < Math.min(upto, arr.length); k++) if (isNum(arr[k]) && arr[k] > m) m = arr[k]; }
          return Number.isFinite(m) ? +m.toFixed(1) : null;
        };
        s.peak_hip_flex_deg = peak(["hip_flexion_r", "hip_flexion_l"]);
        s.peak_knee_flex_deg = peak(["knee_angle_r", "knee_angle_l"]);
        // OpenSim: + is dorsiflexion. null when the view could not show it.
        // Over the frames that WERE measurable; null when none were.
        s.peak_ankle_df_deg = view.ankle_usable === false ? null
          : peak(["ankle_angle_r", "ankle_angle_l"]);
      }
    }
    if (spec.phases) {
      s[spec.phases[0]] = (top - b0) / fps;
      s[spec.phases[1]] = (b1 - top) / fps;
    }
    if (activity === "neck") {
      const span = (a, b2) => {
        const t = coords[a].map((v, k) => v + coords[b2][k]);
        return +(Math.max(...t) - Math.min(...t)).toFixed(1);
      };
      s.flexion_extension_range_deg = span("pitch1", "pitch2");
      s.lateral_bend_range_deg = span("roll1", "roll2");
      s.rotation_range_deg = span("yaw1", "yaw2");
      if (isHold) {
        /* How still the head stayed: the posture held (median), its spread,
         * and the furthest it strayed from that posture. A hold that drifts
         * 15 degrees is a different test from one that drifts 2. */
        const stat = (a, b2) => {
          const t = coords[a].map((v, k) => v + coords[b2][k]).filter(isNum);
          if (!t.length) return [null, null, null];
          const med = nanmedian(t);
          const m = t.reduce((x, y) => x + y, 0) / t.length;
          const sd = Math.sqrt(t.reduce((x, y) => x + (y - m) ** 2, 0) / t.length);
          const drift = Math.max(...t.map((v) => Math.abs(v - med)));
          return [+med.toFixed(1), +sd.toFixed(1), +drift.toFixed(1)];
        };
        s.hold = true;
        s.hold_s = +((b1 - b0) / fps).toFixed(2);
        [s.bend_hold_deg, s.bend_sd_deg, s.bend_drift_deg] = stat("roll1", "roll2");
        [s.flex_hold_deg, s.flex_sd_deg, s.flex_drift_deg] = stat("pitch1", "pitch2");
        [s.rot_hold_deg, s.rot_sd_deg, s.rot_drift_deg] = stat("yaw1", "yaw2");
      }
    } else if (activity === "squat" || spec.jump || spec.perLeg || spec.shot || spec.stroke || spec.generic) {
      // knee_angle is SIGNED per model family, so report peak flexion as a
      // magnitude; otherwise a GPK export summarises as "-2 deg".
      s.knee_flex_max_deg = Math.max(...coords.knee_angle_r.map(Math.abs));
      s.hip_flex_max_deg = Math.max(...coords.hip_flexion_r);
      /* null, not 0, when the camera could not see the ankle: the coords
       * carry zeros there, and a reported "0 deg of dorsiflexion" is a
       * measurement nobody made. */
      const ankFin = (coords.ankle_angle_r || []).filter(isNum);
      s.ankle_dorsi_max_deg = view.ankle_usable === false || !ankFin.length ? null
        : Math.max(...ankFin.map(Math.abs));
      // pelvis_ty is an ABSOLUTE height, so depth is the drop, not -min.
      s.depth_m = Math.max(...coords.pelvis_ty) - Math.min(...coords.pelvis_ty);
      if (spec.perLeg) {
        // Both legs, separately. On an asymmetric task the difference between
        // them IS the measurement, and a single averaged number hides it.
        s.knee_flex_max_l_deg = Math.max(...coords.knee_angle_l.map(Math.abs));
        s.knee_flex_max_r_deg = Math.max(...coords.knee_angle_r.map(Math.abs));
        s.hip_flex_max_l_deg = Math.max(...coords.hip_flexion_l);
        s.hip_flex_max_r_deg = Math.max(...coords.hip_flexion_r);
        s.knee_asymmetry_deg =
          +Math.abs(s.knee_flex_max_l_deg - s.knee_flex_max_r_deg).toFixed(1);
      }
      if (activity === "slsquat") {
        s.stance_side = (found.repSides && found.repSides[i]) || found.stanceSide || null;
        // Peak knee flexion of the leg that was actually working. Reporting the
        // averaged figure for a single-leg squat is how a 20 deg swinging leg
        // turns a 70 deg rep into a 45 deg one.
        const st = s.stance_side === "l" ? "l" : "r";
        s.stance_knee_flex_max_deg =
          Math.max(...coords["knee_angle_" + st].map(Math.abs));
        s.stance_hip_flex_max_deg = Math.max(...coords["hip_flexion_" + st]);
      }
      if (spec.gait) {
        // Which foot this stride belongs to decides what "the other foot" means
        // when flight is worked out, so it has to be this rep's side and not
        // the clip's dominant one.
        const sd = found.repSides ? found.repSides[i] : found.runSide;
        s.stance_side = sd || null;
        const sc = found.sideContacts || {};
        Object.assign(s, strideMetrics(F, b, fps,
          { otherContacts: sd === "l" ? sc.r : sc.l }));
        /* Stride length, over the ground.
         *
         * How far the hip actually moved between this foot's two contacts.
         * On a treadmill that is close to zero, and that is the true answer to
         * the question asked -- the athlete did not travel. It is not the
         * belt's stride length, which no camera pointed at the runner can see,
         * and the app must not print one as though it could. */
        const hx = F.hip_cx;
        if (hx && Number.isFinite(hx[b[0]]) && Number.isFinite(hx[b[2]])
            && pxPerM > 0) {
          s.stride_length_m = +(Math.abs(hx[b[2]] - hx[b[0]]) / pxPerM).toFixed(3);
        }
      }
      if (spec.shot) {
        Object.assign(s, shotMetrics(F, b, fps, pxPerM, conf));
        // Both arms over the rep, for the stick figures (jointload.js poseAt).
        const cut = (a) => (a ? interpNan(a).slice(b[0], b[2] + 1).map((v) => (isNum(v) ? +v.toFixed(1) : 0)) : null);
        // Where release falls in the rep, 0-1: what the load figure marks, and
        // what survives into the mean rep (a scalar is averaged there).
        s.release_frac = b[2] > b[0] ? +((b[1] - b[0]) / (b[2] - b[0])).toFixed(4) : null;
        s.release_i = (F._lo || 0) + b[1];   // the release frame's grid index (ballmodel.js flies the ball from here)
        s.arm = { r: { shoulder: cut(F.sh_flex_r), elbow: cut(F.elbow_flex_r) },
                  l: { shoulder: cut(F.sh_flex_l), elbow: cut(F.elbow_flex_l) } };
      }
      if (spec.stroke) {
        Object.assign(s, strokeMetrics(F, b, fps, pxPerM, found, i));
        // where contact falls in the rep, 0-1: the joint-load figure marks it
        s.contact_frac = b[2] > b[0] ? +((b[1] - b[0]) / (b[2] - b[0])).toFixed(4) : null;
      }
      if (activity === "sidestep") {
        Object.assign(s, sidestepMetrics(F, b, fps, pxPerM, found.midX ?? refB));
      }
      if (spec.heelRaise) {
        Object.assign(s, heelRaiseMetrics(F, b, fps, found.repSides ? found.repSides[i] : "l"));
      }
      if (spec.kickback) {
        Object.assign(s, kickbackMetrics(F, b, fps, found.repSides ? found.repSides[i] : "l"));
      }
      if (spec.kick) Object.assign(s, kickMetrics(F, b, fps, pxPerM, found, i));
      if (spec.generic) Object.assign(s, moreMetrics(activity, F, b, fps, found, i));
    } else {
      /* The peak is taken from the MEASUREMENT, not from the exported column.
       *
       * `coords.elbow_flex_r` is clipped to the OpenSim model's own range on
       * the way out, which is right for a .mot file and wrong for a summary:
       * three dips in a row reported peak elbow flexion of exactly 150 deg,
       * and identical peaks to three significant figures across independent
       * reps are not a measurement, they are a ceiling. The clipped column
       * still goes to the file; the number the athlete reads is what the
       * camera saw, with a flag when the two differ. */
      const rawElbow = interpNan(F.elbow).slice(b[0], b[2] + 1)
        .map((v) => 180 - v).filter(isNum);
      const capped = Math.max(...coords.elbow_flex_r);
      s.elbow_flex_min_deg = Math.min(...coords.elbow_flex_r);
      s.elbow_flex_max_deg = rawElbow.length
        ? +Math.max(...rawElbow).toFixed(1) : capped;
      s.elbow_clipped = rawElbow.length
        ? Math.max(...rawElbow) > capped + 0.5 : false;
      s.arm_flex_range_deg = Math.max(...coords.arm_flex_r) - Math.min(...coords.arm_flex_r);
      if (activity === "pushup") Object.assign(s, pushupMetrics(F, b, pxPerM,
        { heightM, sideOn: view.view !== "frontal" }));
    }
    if (coords.pelvis_ty) {
      s.pelvis_travel_m = Math.max(...coords.pelvis_ty) - Math.min(...coords.pelvis_ty);
    }
    return s;
  });

  /* The whole clip as one curve, for gait.
   *
   * Every other panel is one stride cut out of the run, which is the right unit
   * for comparing strides and the wrong one for seeing the run: a limp that
   * builds over eight strides, or one stride that is not like the others, is
   * invisible when each stride is drawn on its own axis at its own scale. This
   * is the same coordinate set over the whole recording, uncut, so the video
   * and the curve can be read against each other end to end. */
  let whole = null;
  if (spec.gait && F._n > 2) {
    try {
      const wb = [0, Math.floor((F._n - 1) / 2), F._n - 1];
      const w = spec.coords(F, wb, fps, pxPerM, refA, refB,
                            { model: osimModel,
                              ankleValid: view.ankle_usable ? view.ankle_mask : false });
      /* Where each foot met the floor, in seconds from the start of the clip.
       *
       * The whole-run panel without them is a wall of oscillation: the eye can
       * see that something changes across the bout and cannot see which stride
       * it changed in. With them the panel becomes readable as strides, and it
       * is the one place the stride boundaries can be shown at all -- every
       * other panel IS a stride. Sides are kept apart because the two feet
       * land at different times and one merged list of marks would say the
       * athlete contacted twice as often as they did. */
      const sc = found.sideContacts || {};
      const at = (cs) => (cs || []).map((c) => +(c[0] / fps).toFixed(3));
      whole = { rep: "all", wholeTrial: true, times: w.times, coords: w.coords,
                bounds: wb,
                contacts: { l: at(sc.l), r: at(sc.r) } };
    } catch { whole = null; }
  }

  return { activity, fps, pxPerM, scaleDetail: detail, view, osimModel,
           coverage: F._coverage, reps, whole,
           /* A coordinate the camera could not see is LEFT OUT of the export,
            * not written as zero. A zero column is a measurement of neutral --
            * it plots as a flat line, loads into OpenSim as a held joint, and
            * nothing downstream can tell it from data. A missing column asks
            * the question out loud. */
           /* The plot and the export have different bars, on purpose.
            *
            * The chart can show a stretch of real ankle and a gap either side,
            * which is exactly what a clip where the athlete turns deserves. A
            * .mot cannot: a column of holes is not a motion file, and filling
            * the holes would invent the frames the camera never saw. So the
            * ankle is exported only when nearly the whole trial was
            * measurable, and shown in the app whenever any of it was. */
           columns: (view.ankle_valid_frac ?? 0) < 0.8
             ? spec.columns.filter((c) => !/^ankle_angle(_[lr])?$/.test(c))
             : spec.columns,
           ankleMeasured: (view.ankle_valid_frac ?? 0) >= 0.8,
           ankleShownFrac: view.ankle_valid_frac ?? 0,
           /* Two measured legs, or one measured leg written to both sides.
            * The results page and the .mot export both say which. */
           sidesMeasured: twoSides,
           refused: found.refused || null,
           runSummary: spec.gait ? runSummary(F, found, fps) : null,
           // Whether the athlete held station. Only running asks -- it is the
           // one task whose kinetics are refused for travel alone.
           travel: spec.gait ? runTravel(F, pxPerM, conf) : null,
           footCoverage: F._footCoverage ?? null,
           hold: isHold || undefined };
}
