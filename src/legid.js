/* Open-chain inverse dynamics of one swinging leg (build 368).
 *
 * For the glute kick back the working leg is in the air: nothing pushes on the
 * foot from the ground, so the closed-chain solver (dynamics.js, ground
 * reaction under the feet) does not apply. Here the chain is solved from the
 * free end inwards instead: foot, shank, thigh, each with Winter's segment
 * mass, centre of mass and radius of gyration, its measured linear and angular
 * acceleration, gravity and -- when the person adds load -- an ankle weight
 * (or cable) of `loadKg` acting at the ankle as a hanging mass. What is left at
 * the hip is the moment the hip muscles must make.
 *
 * Planar, in the plane the camera sees. Positions in metres, y up.
 * Extension positive at the hip and ankle, and the knee's sign follows
 * dynamics.js (moment on the shank).
 */
import { G, SEGMENTS } from "./dynamics.js";

const med = (a) => { const v = a.filter(Number.isFinite).sort((x, y) => x - y); return v.length ? v[v.length >> 1] : 0; };
function smooth(x, win) {
  if (win < 3 || x.length < win) return [...x];
  if (win % 2 === 0) win += 1;
  const pad = win >> 1, out = new Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let j = -pad; j <= pad; j++) s += x[Math.min(x.length - 1, Math.max(0, i + j))];
    out[i] = s / win;
  }
  return out;
}
function deriv(x, dt) {
  const n = x.length, d = new Array(n).fill(0);
  if (n < 2) return d;
  for (let i = 1; i < n - 1; i++) d[i] = (x[i + 1] - x[i - 1]) / (2 * dt);
  d[0] = (x[1] - x[0]) / dt; d[n - 1] = (x[n - 1] - x[n - 2]) / dt;
  return d;
}
function unwrap(a) {
  const out = [...a];
  for (let i = 1; i < out.length; i++) {
    while (out[i] - out[i - 1] > Math.PI) out[i] -= 2 * Math.PI;
    while (out[i] - out[i - 1] < -Math.PI) out[i] += 2 * Math.PI;
  }
  return out;
}
function segment(name, prox, dist, massKg, dt, win) {
  const p = SEGMENTS[name];
  const mass = p.mass * massKg;
  const length = med(prox.map((q, i) => Math.hypot(q[0] - dist[i][0], q[1] - dist[i][1])));
  const inertia = mass * (p.rg * length) ** 2;
  const com = prox.map((q, i) => [q[0] + p.com * (dist[i][0] - q[0]), q[1] + p.com * (dist[i][1] - q[1])]);
  const ax = deriv(deriv(smooth(com.map((c) => c[0]), win), dt), dt);
  const ay = deriv(deriv(smooth(com.map((c) => c[1]), win), dt), dt);
  const ang = smooth(unwrap(prox.map((q, i) => Math.atan2(dist[i][1] - q[1], dist[i][0] - q[0]))), win);
  const alpha = deriv(deriv(ang, dt), dt);
  return { mass, inertia, com, acc: ax.map((v, i) => [v, ay[i]]), alpha };
}
const cz = (r, f) => r[0] * f[1] - r[1] * f[0];
const d2 = (a, b) => [a[0] - b[0], a[1] - b[1]];

/** {hip, knee, ankle, toe}: arrays of [x, y] in metres (y up), one per frame. */
export function legOpenChain({ hip, knee, ankle, toe }, massKg, fps, { loadKg = 0, smoothWin = 9, facing = null } = {}) {
  const dt = 1 / fps, n = hip.length;
  const foot = segment("foot", ankle, toe, massKg, dt, smoothWin);
  const shank = segment("shank", knee, ankle, massKg, dt, smoothWin);
  const thigh = segment("thigh", hip, knee, massKg, dt, smoothWin);
  /* the added load hangs at the ankle and moves with it */
  const ax = deriv(deriv(smooth(ankle.map((q) => q[0]), smoothWin), dt), dt);
  const ay = deriv(deriv(smooth(ankle.map((q) => q[1]), smoothWin), dt), dt);
  const L = Math.max(0, loadKg || 0);
  const hip_m = [], knee_m = [], ankle_m = [];
  for (let i = 0; i < n; i++) {
    const ext = [-L * ax[i], -L * (ay[i] + G)];                       // the load's pull on the foot, at the ankle
    // Foot: F_a is the force from the shank on the foot, at the ankle.
    const Fa = [foot.mass * foot.acc[i][0] - ext[0], foot.mass * foot.acc[i][1] + foot.mass * G - ext[1]];
    const Ma = foot.inertia * foot.alpha[i] - cz(d2(ankle[i], foot.com[i]), ext) - cz(d2(ankle[i], foot.com[i]), Fa);
    // Shank: -Fa at the ankle, F_k from the thigh at the knee.
    const Fk = [shank.mass * shank.acc[i][0] + Fa[0], shank.mass * shank.acc[i][1] + shank.mass * G + Fa[1]];
    const Mk = shank.inertia * shank.alpha[i] + Ma + cz(d2(ankle[i], shank.com[i]), Fa) - cz(d2(knee[i], shank.com[i]), Fk);
    // Thigh: -Fk at the knee, F_h from the pelvis at the hip.
    const Fh = [thigh.mass * thigh.acc[i][0] + Fk[0], thigh.mass * thigh.acc[i][1] + thigh.mass * G + Fk[1]];
    const Mh = thigh.inertia * thigh.alpha[i] + Mk + cz(d2(knee[i], thigh.com[i]), Fk) - cz(d2(hip[i], thigh.com[i]), Fh);
    hip_m.push(Mh); knee_m.push(Mk); ankle_m.push(Ma);
  }
  const face = facing || Math.sign(med(toe.map((p, i) => p[0] - ankle[i][0]))) || 1;   // the way the athlete faces
  return {
    hip_moment: hip_m.map((v) => -face * v),
    knee_moment: knee_m.map((v) => +face * v),
    ankle_moment: ankle_m.map((v) => -face * v),
  };
}
