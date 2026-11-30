/**
 * c3dexport.js -- a C3D becomes the files a bioscout trial starts from, as
 * bioscout/session/exportC3D.py writes them into 2_experimental/<trial>/:
 *
 *   marker_experimental.trc   markers, mm, rotated -90 deg about X (lab Z-up -> OpenSim Y-up), time from 0
 *   grf.mot                   per plate ground_force_<n>_v{x,y,z} (N), _p{x,y,z} (m, CoP) and
 *                             ground_moment_<n>_m{x,y,z} (N m, free moment), OpenSim axes, time from 0
 *   emg.mot                   the analog channels that look like EMG (optional)
 *
 * The plate maths follows OpenSim's C3DFileAdapter (forces at the centre of
 * pressure): plate axes from CORNERS, the plate origin offset from ORIGIN, the
 * stored force taken as the reaction on the subject, CoP from the moments about
 * the plate origin. Checked on runA1.c3d: the CoP lands under the foot markers.
 */
import { readC3d } from "./proc_io.js";

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a) => { const n = Math.hypot(...a) || 1; return a.map((v) => v / n); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mul = (R, v) => [0, 1, 2].map((r) => R[0][r] * v[0] + R[1][r] * v[1] + R[2][r] * v[2]);   // R = [ex, ey, ez] columns

/**
 * Lab -> OpenSim axes. OpenSim: X forward, Y up, Z = X x Y (to the right). A lab is described by which of its
 * axes points forward (direction of walking) and which points up; the third follows, so it stays a rotation.
 *   zup      Z up, walking along +X   (Vicon default: x -> x, y -> z, z -> -y, as bioscout's exportC3D)
 *   zup_y    Z up, walking along +Y
 *   zup_-x   Z up, walking along -X
 *   zup_-y   Z up, walking along -Y
 *   yup      Y up, walking along +X   (no rotation: Qualisys / OptiTrack / Motive exports set up like OpenSim)
 *   yup_z    Y up, walking along +Z
 *   yup_-x   Y up, walking along -X
 *   auto     the up axis from the markers (the axis with the largest head-to-foot spread), forward = the
 *            first horizontal lab axis (x, else y); decided per file
 */
export const LAB_AXES = {
  "zup": [[1, 0, 0], [0, 0, 1]], "zup_y": [[0, 1, 0], [0, 0, 1]], "zup_-x": [[-1, 0, 0], [0, 0, 1]], "zup_-y": [[0, -1, 0], [0, 0, 1]],
  "yup": [[1, 0, 0], [0, 1, 0]], "yup_z": [[0, 0, 1], [0, 1, 0]], "yup_-x": [[-1, 0, 0], [0, 1, 0]],
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function axesMap(fwd, up) {
  const r = cross(fwd, up);
  return (v) => [dot(v, fwd), dot(v, up), dot(v, r)];
}
/** "auto": [fwd, up] from the markers -- up = the axis with the largest median per-frame spread, signed so
 *  markers sit above the floor (median height > 0). */
export function guessLabAxes(mk) {
  const names = mk.meta.markers, n = mk.time.length, step = Math.max(1, Math.floor(n / 100));
  const ext = [[], [], []], pos = [[], [], []];
  for (let i = 0; i < n; i += step) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const m of names) {
      const p = ["X", "Y", "Z"].map((a) => mk.cols[`${m} ${a}`][i]);
      if (!p.every(Number.isFinite)) continue;
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); pos[k].push(p[k]); }
    }
    if (Number.isFinite(lo[0])) for (let k = 0; k < 3; k++) ext[k].push(hi[k] - lo[k]);
  }
  const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
  const e = ext.map(med), k = e.indexOf(Math.max(...e));
  const up = [0, 0, 0]; up[k] = med(pos[k]) < 0 ? -1 : 1;
  const fwd = [0, 0, 0]; fwd[k === 0 ? 1 : 0] = 1;
  return [fwd, up];
}
const axisName = (v) => `${v.find((x) => x) < 0 ? "-" : "+"}${"XYZ"[v.findIndex((x) => x)]}`;

const fmt = (v) => (Number.isFinite(v) ? v.toFixed(8) : "nan");

/** The C3D's events ({label, context, t}) on the exported files' clock, sorted by time; [] when it has none. */
export function c3dEvents(buf, fileName = "") {
  const mk = readC3d(buf, fileName).find((d) => d.meta.markers);
  return (mk && mk.meta.events) || [];
}
export function c3dToOpenSim(buf, fileName, { emgPattern = /emg|voltage/i, forceThreshold = 10, lab = "zup", info = null } = {}) {
  const ds = readC3d(buf, fileName);
  const mk = ds.find((d) => d.meta.markers), an = ds.find((d) => d.meta.platesRaw);
  const out = {};
  const [fwd, up] = lab === "auto" && mk ? guessLabAxes(mk) : (LAB_AXES[lab] || LAB_AXES.zup);
  const toOsim = axesMap(fwd, up);
  if (info) { info.forward = axisName(fwd); info.up = axisName(up); }
  // ---- markers -> .trc
  if (mk) {
    const names = mk.meta.markers, n = mk.time.length, rate = mk.fs;
    const head = [`PathFileType\t4\t(X/Y/Z)\tmarker_experimental.trc`,
      `DataRate\tCameraRate\tNumFrames\tNumMarkers\tUnits\tOrigDataRate\tOrigDataStartFrame\tOrigNumFrames`,
      `${rate.toFixed(6)}\t${rate.toFixed(6)}\t${n}\t${names.length}\tmm\t${rate.toFixed(6)}\t${mk.meta.first || 0}\t${n}`,
      `Frame#\tTime\t` + names.map((m) => `${m}\t\t`).join("\t"),
      `\t\t` + names.map((_, i) => `X${i + 1}\tY${i + 1}\tZ${i + 1}`).join("\t"), ""];
    const rows = [];
    for (let i = 0; i < n; i++) {
      const r = [String(i + 1), (i / rate).toFixed(5)];
      for (const m of names) {
        const v = toOsim([mk.cols[`${m} X`][i], mk.cols[`${m} Y`][i], mk.cols[`${m} Z`][i]]);
        r.push(...v.map((x) => (Number.isFinite(x) ? x.toFixed(5) : "")));
      }
      rows.push(r.join("\t"));
    }
    out["marker_experimental.trc"] = head.join("\n") + rows.join("\n") + "\n";
  }
  // ---- force plates -> grf.mot
  if (an && an.meta.platesRaw.length) {
    const n = an.time.length, fs = an.fs, cols = ["time"], data = [an.time.map((_, i) => i / fs)];
    const plates = [];
    an.meta.platesRaw.forEach((pl, k) => {
      const c = [0, 1, 2, 3].map((i) => pl.corners.slice(3 * i, 3 * i + 3));
      if (c.some((v) => v.length < 3)) return;
      // C3D corners: 1 (+x,+y), 2 (-x,+y), 3 (-x,-y), 4 (+x,-y) in plate axes, listed looking down on the plate
      const ex = norm(sub(c[0], c[1])), eyRaw = norm(sub(c[0], c[3])), ez = norm(cross(ex, eyRaw)), ey = cross(ez, ex);
      const centre = [0, 1, 2].map((a) => (c[0][a] + c[1][a] + c[2][a] + c[3][a]) / 4);
      const R = [ex, ey, ez];
      const [ox, oy, oz] = pl.origin.length === 3 ? pl.origin : [0, 0, 0];   // plate origin relative to the surface centre, plate axes (mm)
      const [Fx, Fy, Fz, Mx, My, Mz] = pl.channels;
      const F = [new Float64Array(n), new Float64Array(n), new Float64Array(n)], P = [new Float64Array(n), new Float64Array(n), new Float64Array(n)], T = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
      for (let i = 0; i < n; i++) {
        const f = [Fx[i], Fy[i], Fz[i]], m = [Mx[i], My[i], Mz[i]];               // what the plate measured, about its origin
        const on = Math.abs(f[2]) > forceThreshold;
        // CoP on the surface (plate axes, relative to the plate origin): z_s = -oz
        const zs = -oz;
        // moment about the surface point (cx, cy, zs): M' = M - r x F ; choose cx, cy so M'x = M'y = 0
        //   M'x = Mx - (cy*Fz - zs*Fy) = 0  -> cy = (Mx + zs*Fy)/Fz
        //   M'y = My - (zs*Fx - cx*Fz) = 0  -> cx = -(My - zs*Fx)/Fz
        const CX = on ? -(m[1] - zs * f[0]) / f[2] : 0, CY = on ? (m[0] + zs * f[1]) / f[2] : 0;
        const Tz = on ? m[2] - (CX * f[1] - CY * f[0]) : 0;
        // type-2/4 plates store the force the plate applies to the subject (the reaction) in plate axes
        const Flab = mul(R, f);
        const Plab = on ? [0, 1, 2].map((a) => centre[a] + mul(R, [CX + ox, CY + oy, 0])[a]) : [NaN, NaN, NaN];
        const Tlab = mul(R, [0, 0, -Tz]);
        const fo = toOsim(Flab), po = on ? toOsim(Plab).map((v) => v / 1000) : [0, 0, 0], to = toOsim(Tlab).map((v) => v / 1000);
        for (let a = 0; a < 3; a++) { F[a][i] = fo[a]; P[a][i] = po[a]; T[a][i] = on ? to[a] : 0; }
      }
      const id = k + 1;
      for (const [a, ax] of ["x", "y", "z"].entries()) { cols.push(`ground_force_${id}_v${ax}`); data.push(F[a]); }
      for (const [a, ax] of ["x", "y", "z"].entries()) { cols.push(`ground_force_${id}_p${ax}`); data.push(P[a]); }
      for (const [a, ax] of ["x", "y", "z"].entries()) { cols.push(`ground_moment_${id}_m${ax}`); data.push(T[a]); }
      plates.push(id);
    });
    if (plates.length) {
      let txt = `grf\nversion=1\nnRows=${n}\nnColumns=${cols.length}\ninDegrees=no\nendheader\n${cols.join("\t")}\n`;
      for (let i = 0; i < n; i++) txt += data.map((d) => fmt(d[i])).join("\t") + "\n";
      out["grf.mot"] = txt;
    }
    // ---- EMG -> emg.mot
    const emg = Object.keys(an.cols).filter((c) => emgPattern.test(c) && !/^FP\d/.test(c));
    if (emg.length) {
      let txt = `emg\nversion=1\nnRows=${n}\nnColumns=${emg.length + 1}\ninDegrees=no\nendheader\ntime\t${emg.join("\t")}\n`;
      for (let i = 0; i < n; i++) txt += (i / fs).toFixed(8) + "\t" + emg.map((c) => fmt(an.cols[c][i])).join("\t") + "\n";
      out["emg.mot"] = txt;
    }
  }
  return out;
}
