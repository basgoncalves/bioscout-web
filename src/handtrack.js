/* Hand tracking (build 378).
 *
 * The body pose model knows the hand only by the wrist and three points, so on a
 * close-up of a hand it puts a whole body skeleton on the fingers (Bas's video,
 * 2026-12-17). This module runs MediaPipe's hand model instead -- 21 points per
 * hand, in the picture and in metres ("world" points, centred on the hand) --
 * and turns them into finger joint angles.
 *
 * assets/hand_landmarker.task is the standard bundle: hand_detector.tflite (the
 * palm detector) + hand_landmarks_detector.tflite, stored uncompressed.
 *
 * Angles are flexion in degrees (0 = straight), from the 3D world points so the
 * camera angle matters less than it would in the picture:
 *   finger MCP  wrist -> MCP -> PIP      PIP  MCP -> PIP -> DIP      DIP  PIP -> DIP -> tip
 *   thumb  CMC  wrist -> CMC -> MCP      MCP  CMC -> MCP -> IP       IP   MCP -> IP -> tip
 * Grip aperture: mean distance of the five fingertips from the wrist, divided by
 * the palm length (wrist -> middle-finger MCP); 1.9-2.2 open, about 1 in a fist.
 */
import { FilesetResolver, HandLandmarker } from "../assets/vendor/vision_bundle.mjs";

export const HAND_EDGES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11],
  [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
export const FINGERS = [
  { id: "thumb", pts: [0, 1, 2, 3, 4], joints: ["cmc", "mcp", "ip"] },
  { id: "index", pts: [0, 5, 6, 7, 8], joints: ["mcp", "pip", "dip"] },
  { id: "middle", pts: [0, 9, 10, 11, 12], joints: ["mcp", "pip", "dip"] },
  { id: "ring", pts: [0, 13, 14, 15, 16], joints: ["mcp", "pip", "dip"] },
  { id: "little", pts: [0, 17, 18, 19, 20], joints: ["mcp", "pip", "dip"] },
];

let landmarker = null;
async function getLandmarker() {
  if (landmarker) return landmarker;
  const fs = await FilesetResolver.forVisionTasks(new URL("../assets/vendor/wasm", import.meta.url).href);
  const make = (delegate) => HandLandmarker.createFromOptions(fs, {
    baseOptions: { modelAssetPath: new URL("../assets/hand_landmarker.task", import.meta.url).href, delegate },
    numHands: 1, runningMode: "VIDEO", minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4, minTrackingConfidence: 0.4 });
  try { landmarker = await make("GPU"); } catch { landmarker = await make("CPU"); }
  return landmarker;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
function flex(a, b, c) {   // 0 = straight, in degrees
  const u = sub(b, a), v = sub(c, b), d = len(u) * len(v);
  if (!(d > 0)) return NaN;
  return Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / d))) * 180 / Math.PI;
}
export function handAngles(w) {
  const out = {};
  for (const f of FINGERS) {
    const p = f.pts.map((i) => w[i]);
    f.joints.forEach((j, k) => { out[`${f.id}_${j}`] = flex(p[k], p[k + 1], p[k + 2]); });
    out[`${f.id}_total`] = f.joints.reduce((s, j) => s + out[`${f.id}_${j}`], 0);
  }
  const palm = len(sub(w[9], w[0]));
  out.aperture = palm > 0 ? [4, 8, 12, 16, 20].reduce((s, i) => s + len(sub(w[i], w[0])), 0) / 5 / palm : NaN;
  return out;
}

function seek(v, t) {
  return new Promise((res) => {
    let done = false; const fin = () => { if (!done) { done = true; v.removeEventListener("seeked", fin); res(); } };
    v.addEventListener("seeked", fin); v.currentTime = t; setTimeout(fin, 1500);
  });
}

/* Track a video file frame by frame. onProgress(fraction, frame) is called after every frame. */
export async function analyseHandVideo(file, { fps = 30, onProgress, signal } = {}) {
  const hl = await getLandmarker();
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto";
  const url = URL.createObjectURL(file); v.src = url;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error("video")); });
  const dur = v.duration, n = Math.max(1, Math.floor(dur * fps)), frames = [];
  let lastTs = -1;
  for (let k = 0; k < n; k++) {
    if (signal && signal.aborted) break;
    const t = k / fps;
    await seek(v, Math.min(dur - 0.001, t));
    let ts = Math.round(t * 1000); if (ts <= lastTs) ts = lastTs + 1; lastTs = ts;
    let r = null; try { r = hl.detectForVideo(v, ts); } catch { r = null; }
    const fr = { t, lm: null, w: null, side: null, score: 0 };
    if (r && r.landmarks && r.landmarks.length) {
      fr.lm = r.landmarks[0].map((q) => [q.x, q.y, q.z]);
      fr.w = (r.worldLandmarks && r.worldLandmarks[0] ? r.worldLandmarks[0] : r.landmarks[0]).map((q) => [q.x, q.y, q.z]);
      const h = r.handedness && r.handedness[0] && r.handedness[0][0];
      if (h) { fr.side = h.categoryName; fr.score = h.score; }
      fr.ang = handAngles(fr.w);
    }
    frames.push(fr);
    if (onProgress) onProgress((k + 1) / n, fr, v);
  }
  const size = { w: v.videoWidth, h: v.videoHeight };
  URL.revokeObjectURL(url);
  return { fps, dur, frames, size };
}

/* Light smoothing (centred moving average over 5 frames), gaps filled by linear interpolation. */
export function series(frames, key, win = 5) {
  const y = frames.map((f) => (f.ang && Number.isFinite(f.ang[key]) ? f.ang[key] : NaN));
  const ok = y.map((v, i) => (Number.isFinite(v) ? i : -1)).filter((i) => i >= 0);
  if (!ok.length) return y;
  const g = y.map((v, i) => { if (Number.isFinite(v)) return v; const a = ok.filter((k) => k < i).pop(), b = ok.find((k) => k > i);
    return a == null ? y[b] : b == null ? y[a] : y[a] + (y[b] - y[a]) * (i - a) / (b - a); });
  const h = win >> 1;
  return g.map((_, i) => { let s = 0, c = 0; for (let j = i - h; j <= i + h; j++) if (j >= 0 && j < g.length) { s += g[j]; c++; } return s / c; });
}

/* Grip cycles: open -> closed -> open, from the aperture with hysteresis (a third of its range). */
export function gripCycles(ap, t) {
  const fin = ap.filter(Number.isFinite); if (fin.length < 5) return [];
  const lo = Math.min(...fin), hi = Math.max(...fin), band = (hi - lo) / 3;
  if (!(hi - lo > 0.15)) return [];
  const reps = []; let state = "open", start = 0, minI = 0;
  for (let i = 0; i < ap.length; i++) {
    if (state === "open") { if (ap[i] > hi - band) start = i; if (ap[i] < lo + band) { state = "closed"; minI = i; } }
    else { if (ap[i] < ap[minI]) minI = i; if (ap[i] > hi - band) { reps.push({ i0: start, iMin: minI, i1: i, t0: t[start], t1: t[i], closed: ap[minI] }); state = "open"; start = i; } }
  }
  return reps;
}

/* Draw the 21 points on a canvas laid over the video ([0,1] picture coordinates). */
export function drawHand(ctx, lm, W, H, { color = "#4fd1b5", clear = true } = {}) {
  if (clear) ctx.clearRect(0, 0, W, H);
  if (!lm) return;
  ctx.lineWidth = Math.max(2, W / 300); ctx.strokeStyle = color; ctx.lineCap = "round";
  for (const [a, b] of HAND_EDGES) { ctx.beginPath(); ctx.moveTo(lm[a][0] * W, lm[a][1] * H); ctx.lineTo(lm[b][0] * W, lm[b][1] * H); ctx.stroke(); }
  ctx.fillStyle = "#ffd23f";
  for (const p of lm) { ctx.beginPath(); ctx.arc(p[0] * W, p[1] * H, Math.max(2.5, W / 220), 0, 2 * Math.PI); ctx.fill(); }
}
