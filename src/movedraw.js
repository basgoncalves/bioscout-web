/**
 * movedraw.js -- a person doing each exercise, drawn as SVG from a few key poses (no picture files, sharp at any size,
 * the same in every language). MOVES holds the poses; drawMove(id, u) gives the picture at u (0 = first frame, 1 =
 * second, 1.5 = half-way to the third ...). Units are about centimetres on a 1.78 m person, y up, floor at 0.
 *
 * A pose: P pelvis [x, y] (left out: x 0, lowest foot on the floor, + up), l trunk lean, h head angle,
 * N/F near and far leg, A/B near and far arm. A limb is angles [upper, lower, foot] (0 down, 90 forward, 180 up) or
 * {t:[x,y]} the ankle/wrist there, or {o:[x,y]} the toes there, f the foot's angle, b which way the joint bends.
 * In a front view N and A are the limbs on the right of the picture; `mir` copies them to the left.
 */
const D = Math.PI / 180, L = { th: 43, sh: 42, tr: 50, ua: 31, fa: 26 }, SHW = 18, HPW = 8.5;
const dir = (a) => [Math.sin(a * D), -Math.cos(a * D)], add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k];
const mix = (a, b, u) => a + (b - a) * u, mixP = (p, q, u) => [mix(p[0], q[0], u), mix(p[1], q[1], u)];
const n1 = (v) => (Math.round(v * 10) / 10).toString(), xy = (p) => `${n1(p[0])} ${n1(-p[1])}`;
const C = { skin: "#dfa27c", skinF: "#c0835f", hair: "#4a3226", top: "#2fa596", topF: "#22796f", leg: "#4d639b", legF: "#394a78", shoe: "#f2f3f5", shoeF: "#c3c8d0", ink: "#1d232c", prop: "#9aa3af", propD: "#5d6673", hot: "#f08a24" };

/* ---- the skeleton ---- */
/** Angles of a two-part limb from root to target; b picks the side the joint points to. */
function ik(root, t, a, c, b) {
  const dx = t[0] - root[0], dy = t[1] - root[1], d = Math.max(Math.abs(a - c) + 0.5, Math.min(a + c - 0.02, Math.hypot(dx, dy)));
  const base = Math.atan2(dx, -dy) / D, k = Math.acos((a * a + d * d - c * c) / (2 * a * d)) / D, m = Math.acos((c * c + d * d - a * a) / (2 * c * d)) / D;
  return [base + b * k, base - b * m];
}
const toeOf = (f) => add([17 * dir(f)[0], 17 * dir(f)[1]], [-Math.cos(f * D), -Math.sin(f * D)], 8);
function limb(spec, root, a, c, bend) {
  if (Array.isArray(spec)) return spec;
  const f = spec.f ?? 90, t = spec.o ? add(spec.o, toeOf(f), -1) : spec.t;
  return [...ik(root, t, a, c, spec.b ?? bend), f];
}
/** Joint positions of a pose. */
function solve(p, front) {
  const q = { l: p.l || 0, h: p.h ?? p.l ?? 0, P: p.P };
  const mk = (P) => {
    const up = dir(180 + q.l).map((v, i) => (i ? v : -v)), sd = [up[1], -up[0]], S = add(P, up, L.tr);
    const w = front ? 1 : 0;
    return { up, sd, P, S, sN: add(S, sd, SHW * w || 0), sF: add(S, sd, -SHW * w), hN: add(P, sd, HPW * w || 0.8), hF: add(P, sd, -HPW * w || -0.8) };
  };
  let J = mk(p.P || [p.x || 0, 100]);
  const legs = (J) => { q.N = limb(p.N, J.hN, L.th, L.sh, 1); q.F = limb(p.F || p.N, J.hF, L.th, L.sh, front ? -1 : 1); };
  legs(J);
  if (!p.P) {
    const low = (hip, g) => { const k = add(hip, dir(g[0]), L.th * (g[3] ?? 1)), a = add(k, dir(g[1]), L.sh * (g[4] ?? 1)); return front ? a[1] - 9 : Math.min(a[1] - 8 * Math.sin((g[2] ?? 90) * D), a[1] + toeOf(g[2] ?? 90)[1]); };
    q.P = [p.x || 0, 100 - Math.min(low(J.hN, q.N), low(J.hF, q.F)) + (p.up || 0)]; J = mk(q.P);
  }
  q.A = limb(p.A || [6, 14], J.sN, L.ua, L.fa, front ? 1 : -1); q.B = limb(p.B || p.A || [6, 14], J.sF, L.ua, L.fa, front ? -1 : -1);
  return q;
}
function joints(q, front) {
  const u = [Math.sin(q.l * D), Math.cos(q.l * D)], sd = [u[1], -u[0]], S = add(q.P, u, L.tr), w = front ? 1 : 0;
  const j = { u, sd, P: q.P, S, l: q.l, h: q.h }, hd = [Math.sin(q.h * D), Math.cos(q.h * D)];
  const leg = (r, g) => { const k = add(r, dir(g[0]), L.th * (g[3] ?? 1)); return { r, k, e: add(k, dir(g[1]), L.sh * (g[4] ?? 1)), f: g[2] ?? 90, a: g[1] }; };
  const arm = (r, g) => { const k = add(r, dir(g[0]), L.ua * (g[3] ?? 1)); const e = add(k, dir(g[1]), L.fa * (g[4] ?? 1)); return { r, k, e, a: g[1], h: add(e, dir(g[1]), 5) }; };
  j.N = leg(add(q.P, sd, w ? HPW : 1), q.N); j.F = leg(add(q.P, sd, w ? -HPW : -1), q.F);
  j.A = arm(add(add(S, sd, w ? SHW : 0), u, w ? -4 : -3), q.A); j.B = arm(add(add(S, sd, w ? -SHW : 0), u, w ? -4 : -3), q.B);
  j.neck = add(S, u, 2); j.H = add(add(S, u, 5), hd, 15); j.hd = hd; j.hs = [hd[1], -hd[0]];
  return j;
}
const mirror = (p) => (p.mir ? { ...p, F: p.F || (Array.isArray(p.N) ? [-p.N[0], -p.N[1], ...p.N.slice(2)] : { ...p.N, t: [-p.N.t[0], p.N.t[1]] }), B: p.B || [-p.A[0], -p.A[1], ...p.A.slice(2)] } : p);
const mixA = (a, b, u) => [0, 1, 2, 3, 4].map((i) => mix(a[i] ?? (i === 2 ? 90 : 1), b[i] ?? (i === 2 ? 90 : 1), u));
/** Between two poses. Hands and feet that are set down stay where they are; the rest turns at the joints. */
function between(a, b, u, front) {
  a = mirror(a); b = mirror(b);
  const s = solve(a, front), e = solve(b, front), q = { l: mix(s.l, e.l, u), h: mix(s.h, e.h, u), P: mixP(s.P, e.P, u) };
  const J = joints({ ...q, N: s.N, F: s.F, A: s.A, B: s.B }, front);
  for (const [k, r, x, y, bend] of [["N", J.N.r, L.th, L.sh, 1], ["F", J.F.r, L.th, L.sh, front ? -1 : 1], ["A", J.A.r, L.ua, L.fa, front ? 1 : -1], ["B", J.B.r, L.ua, L.fa, -1]]) {
    const p = a[k] || (k === "F" ? a.N : a.A), o = b[k] || (k === "F" ? b.N : b.A), at = (z) => z && !Array.isArray(z) && (z.o ? "o" : "t");
    const w = at(p);
    q[k] = w && w === at(o) && (p.b ?? bend) === (o.b ?? bend) ? limb({ [w]: mixP(p[w], o[w], u), f: mix(p.f ?? 90, o.f ?? 90, u), b: p.b }, r, x, y, bend) : mixA(s[k], e[k], u);
  }
  return q;
}

/* ---- the drawing ---- */
/** Smooth closed outline through points. */
function blob(P) {
  const m = P.length; let d = `M${xy(P[0])}`;
  for (let i = 0; i < m; i++) { const [a, b, c, e] = [P[(i + m - 1) % m], P[i], P[(i + 1) % m], P[(i + 2) % m]]; d += `C${xy(add(b, [(c[0] - a[0]) / 6, (c[1] - a[1]) / 6]))} ${xy(add(c, [(b[0] - e[0]) / 6, (b[1] - e[1]) / 6]))} ${xy(c)}`; }
  return d + "Z";
}
/** A tapered part between two joints, round at both ends; m adds a muscle: [where along, how much, which side]. */
function taper(p, r, q, s, m) {
  const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy) || 1, t = [dx / d, dy / d], v = [-t[1], t[0]], at = (a, w) => add(add(p, t, a * d), v, w), w = (a) => r + (s - r) * a;
  const cap = (c, k, e) => [add(add(c, v, e * k * 0.72), t, e > 0 === (c === q) ? k * 0.72 : -k * 0.72)];
  const [ma, mw, ms] = m || [0.4, 0, 1];
  return blob([at(0, r), at(ma, w(ma) + (ms > 0 ? mw : 0)), at(1, s), add(q, add([t[0] * s, t[1] * s], [0, 0])), at(1, -s), at(ma, -w(ma) - (ms < 0 ? mw : 0)), at(0, -r), add(p, t, -r)]);
}
const part = (list) => `<g stroke="${C.ink}" stroke-width="2.6" stroke-linejoin="round">${list.map(([d, f]) => `<path d="${d}" fill="${f}"/>`).join("")}</g>${list.map(([d, f]) => `<path d="${d}" fill="${f}"/>`).join("")}`;
function legSVG(g, far, front) {
  const sk = far ? C.skinF : C.skin, sh = far ? C.legF : C.leg, so = far ? C.shoeF : C.shoe, mid = add(g.r, [(g.k[0] - g.r[0]) * 0.62, (g.k[1] - g.r[1]) * 0.62]);
  const d = dir(g.f), up = [-d[1], d[0]], P = (a, b) => add(add(g.e, d, a), up, b);     // the shoe: along the foot, up from it
  const w = Math.abs(g.a) > 45 ? dir(g.a) : [0, -1], Q = (a, b) => add(add(g.e, w, a), [-w[1], w[0]], b);
  const shoe = front ? blob([Q(-1, -5), Q(-1, 5), Q(8, 6.5), Q(9.5, 0), Q(8, -6.5)])
    : blob([P(-5, 3), P(3.5, 3.5), P(9, -1), P(17, -3.5), P(19, -7.6), P(6, -8), P(-6, -8), P(-7, -3)]);
  const calf = taper(g.k, 6.6, g.e, 4, front ? [0.3, 0.4, 1] : [0.3, 1.8, -1]);
  return part([[calf, sk], [shoe, so], [taper(g.r, 10, g.k, 6.9), sk], [taper(g.r, 11, mid, 9.3), sh]]);
}
function armSVG(a, far) {
  const sk = far ? C.skinF : C.skin, mid = add(a.r, [(a.k[0] - a.r[0]) * 0.55, (a.k[1] - a.r[1]) * 0.55]);
  return part([[taper(a.k, 4.6, a.e, 3.2, [0.25, 0.6, 1]), sk], [taper(a.e, 3.4, a.h, 3.9), sk], [taper(a.r, 6.2, a.k, 4.6), sk], [taper(a.r, 7.2, mid, 6.3), far ? C.topF : C.top]]);
}
function trunkSVG(j, front) {
  const at = (s, v) => add(add(j.P, j.u, s), j.sd, v);
  const shirt = front ? [at(-2, -13), at(14, -12.5), at(32, -16.5), at(45, -19), at(51, -13), at(55, -5), at(55, 5), at(51, 13), at(45, 19), at(32, 16.5), at(14, 12.5), at(-2, 13)]
    : [at(-3, -10.5), at(12, -8.5), at(30, -11.5), at(44, -10.5), at(53, -4), at(52, 4), at(42, 10.5), at(30, 11.5), at(14, 9), at(-3, 9.5)];
  const hips = front ? [at(-9, -14), at(5, -13.5), at(5, 13.5), at(-9, 14), at(-11, 0)] : [at(-9, -10), at(3, -11.5), at(6, 0), at(3, 9.8), at(-8, 9.5), at(-11, 0)];
  return part([[blob(hips), C.leg], [blob(shirt), C.top]]);
}
function headSVG(j, front) {
  const at = (s, v) => add(add(j.H, j.hd, s), j.hs, v), neck = taper(add(j.S, j.u, -1), 5.4, at(-7, front ? 0 : -2), 5);
  if (front) return part([[neck, C.skinF], [blob([at(12, 0), at(7, 9), at(-3, 9), at(-11, 4), at(-13, 0), at(-11, -4), at(-3, -9), at(7, -9)]), C.skin], [blob([at(14.5, 0), at(10, 9), at(2, 10), at(6, 6.5), at(8, 0), at(6, -6.5), at(2, -10), at(10, -9)]), C.hair]])
    + [-3.8, 3.8].map((v) => `<circle cx="${n1(at(0, v)[0])}" cy="${n1(-at(0, v)[1])}" r="1.1" fill="${C.ink}"/>`).join("") + `<path d="M${xy(at(-6.5, -2.6))}Q${xy(at(-8, 0))} ${xy(at(-6.5, 2.6))}" fill="none" stroke="${C.ink}" stroke-width="1.1" stroke-linecap="round"/>`;
  return part([[neck, C.skin], [blob([at(12, 0), at(8, 8), at(2, 9.2), at(-1.5, 12), at(-4, 9.2), at(-10, 8), at(-12, 3), at(-8, -4), at(0, -9), at(8, -8)]), C.skin], [blob([at(14, 0), at(10.5, 8.5), at(6, 8), at(4, 2), at(-2, -1), at(-7, -6), at(-3, -10.8), at(7, -10.5), at(12.5, -6)]), C.hair]])
    + `<circle cx="${n1(at(1.5, 6)[0])}" cy="${n1(-at(1.5, 6)[1])}" r="1.1" fill="${C.ink}"/><path d="M${xy(at(-6.6, 6))}L${xy(at(-6.3, 8.6))}" stroke="${C.ink}" stroke-width="1.1" stroke-linecap="round"/><circle cx="${n1(at(-1.5, -2)[0])}" cy="${n1(-at(-1.5, -2)[1])}" r="2" fill="${C.skinF}"/>`;
}

/* ---- things in the picture ---- */
const ln = (p, q, w, c = C.prop, x = "") => `<path d="M${xy(p)}L${xy(q)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" fill="none"${x}/>`;
const box = (x, y, w, h, c, r = 2) => `<rect x="${n1(x)}" y="${n1(-y - h)}" width="${n1(w)}" height="${n1(h)}" rx="${r}" fill="${c}"/>`;
const disc = (p, r, c, s = "") => `<circle cx="${n1(p[0])}" cy="${n1(-p[1])}" r="${r}" fill="${c}"${s}/>`;
const OUT = ` stroke="${C.ink}" stroke-width="1.3"`, midOf = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const PROPS = {
  plate: { front: (j) => disc(j.A.h, 17, C.propD, OUT) + disc(j.A.h, 11.5, C.prop) + disc(j.A.h, 3, C.ink), under: true },
  dbSide: { front: (j) => disc(j.A.h, 7.2, C.propD, OUT) + disc(j.A.h, 2.6, C.prop) },
  barF: { back: (j) => { const m = midOf(j.A.h, j.B.h), e = (s, w, h, c) => [-1, 1].map((k) => box(m[0] + k * s - w / 2, m[1] - h / 2, w, h, c)).join(""); return ln([m[0] - 66, m[1]], [m[0] + 66, m[1]], 3) + e(56, 6, 34, C.propD) + e(49, 5, 26, C.prop); } },
  dbF: { front: (j) => [j.A.h, j.B.h].map((h) => ln([h[0] - 8, h[1]], [h[0] + 8, h[1]], 3) + box(h[0] - 12, h[1] - 6, 6, 12, C.propD) + box(h[0] + 6, h[1] - 6, 6, 12, C.propD)).join("") },
  highBar: { back: () => ln([-62, 214], [62, 214], 5) + ln([-58, 214], [-58, 0], 4, C.propD) + ln([58, 214], [58, 0], 4, C.propD) },
  rail: { back: () => ln([-34, 96], [44, 96], 5) + ln([-28, 94], [-28, 0], 4, C.propD) + ln([38, 94], [38, 0], 4, C.propD) },
  wall: { back: () => box(-68, 0, 12, 160, C.prop, 1) },
  mat: { back: () => "" },
};
const ballAt = (b, j) => (b === "hands" ? add(midOf(j.A.h, j.B.h), dir(j.A.a), 9) : b);
const basket = (p) => disc(p, 11.5, C.hot, OUT) + `<path d="M${xy(add(p, [-11.5, 0]))}H${n1(p[0] + 11.5)}M${xy(add(p, [0, 11.5]))}V${n1(-p[1] + 11.5)}" stroke="${C.ink}" stroke-width="1" fill="none"/>`;
const foot = (p) => disc(p, 11, "#f4f5f7", OUT) + `<path d="${blob([0, 72, 144, 216, 288].map((a) => add(p, dir(a + 36), 4.6)))}" fill="${C.ink}"/>`;
const tennis = (p) => disc(p, 4.2, "#d6e84a", OUT);
const racket = (j, a) => { const d = dir(a), t = add(j.A.h, d, 20), c = add(j.A.h, d, 34), g = n1(90 - a); return ln(j.A.h, t, 3.4, C.propD) + `<ellipse cx="${n1(c[0])}" cy="${n1(-c[1])}" rx="16" ry="11.5" transform="rotate(${g} ${n1(c[0])} ${n1(-c[1])})" fill="#ffffff33" stroke="${C.hot}" stroke-width="3"/>`; };

/* ---- the poses ---- */
const S = (x = 0, y = 8) => ({ t: [x, y] });                       // a foot flat on the floor
const HIPS = [-42, 38], q4 = { o: [-84, 0], f: 8 };                // hands on the hips; toes tucked behind
export const MOVES = {
  squat: { k: [{ P: [-1, 92], A: [4, 12], N: S() }, { P: [-14, 72], l: 24, h: 8, A: [55, 68], N: S() }, { P: [-24, 45], l: 36, h: 12, A: [82, 90], N: S() }, { P: [-12, 76], l: 20, h: 6, A: [45, 60], N: S() }] },
  deadlift: { prop: ["plate"], k: [{ P: [-1, 92], A: [6, 6], N: S() }, { P: [-13, 88], l: 42, h: 30, A: [-8, -8], N: S() }, { P: [-23, 83], l: 74, h: 58, A: [-12, -12], N: S() }, { P: [-9, 90], l: 24, h: 16, A: [-2, -2], N: S() }] },
  pullup: { front: true, prop: ["highBar"], k: [{ P: [0, 107], N: [2, -4], A: { t: [37, 209], b: -1 }, mir2: 1 }, { P: [0, 127], N: [3, -8], A: { t: [37, 209], b: -1 }, mir2: 1 }, { P: [0, 150], N: [4, -10], A: { t: [37, 209], b: -1 }, mir2: 1 }, { P: [0, 124], N: [3, -6], A: { t: [37, 209], b: -1 }, mir2: 1 }] },
  slsquat: { k: [{ P: [1, 92], N: S(), F: [4, -58, 35], A: [8, 16] }, { P: [-10, 77], l: 18, h: 6, N: S(), F: [6, -80, 6], A: [55, 66] }, { P: [-18, 60], l: 32, h: 12, N: S(), F: [8, -99, -8], A: [80, 88] }, { P: [-7, 82], l: 14, h: 4, N: S(), F: [5, -72, 14], A: [40, 52] }] },
  sj: { k: [{ P: [-20, 52], l: 34, h: 12, N: S(), A: HIPS }, { P: [1, 101], l: 4, N: { o: [17, 0], f: 42 }, A: HIPS }, { P: [6, 132], N: [2, -4, 28], A: HIPS }, { P: [-13, 72], l: 26, h: 8, N: S(), A: HIPS }] },
  cmj: { k: [{ P: [-1, 92], N: S(), A: [4, 12] }, { P: [-20, 54], l: 38, h: 14, N: S(), A: [-52, -34] }, { P: [1, 102], l: 5, N: { o: [17, 0], f: 42 }, A: [120, 140] }, { P: [6, 136], N: [2, -4, 28], A: [160, 170] }, { P: [-13, 72], l: 26, h: 8, N: S(), A: [58, 72] }] },
  walk: { loop: 1, k: [{ l: 3, N: [23, 17, 104], F: [-14, -36, 56], A: [-22, -10], B: [18, 34] }, { l: 3, N: [4, -4, 90], F: [14, -40, 66], A: [-4, 8], B: [2, 16] }, { l: 3, N: [-14, -36, 56], F: [23, 17, 104], A: [18, 34], B: [-22, -10] }, { l: 3, N: [14, -40, 66], F: [4, -4, 90], A: [2, 16], B: [-4, 8] }] },
  run: { loop: 1, k: [{ l: 8, h: 2, N: [24, -8, 88], F: [-2, -92, 10], A: [-48, 34], B: [18, 108] }, { l: 9, h: 2, N: [-20, -34, 46], F: [54, -28, 74], A: [30, 122], B: [-56, 26] }, { l: 8, h: 2, up: 9, N: [-14, -92, 0], F: [42, 6, 96], A: [22, 112], B: [-46, 36] }, { l: 8, h: 2, N: [-2, -92, 10], F: [24, -8, 88], A: [18, 108], B: [-48, 34] }] },
  sidestep: { front: true, k: [{ P: [-22, 84], N: { t: [-8, 9] }, F: { t: [-36, 9] }, A: [22, 60, 0, 1, 0.75], B: [-22, -60, 0, 1, 0.75] }, { P: [2, 80], l: 4, N: { t: [46, 14] }, F: { t: [-36, 9] }, A: [46, 62, 0, 1, 0.8], B: [-34, -20, 0, 1, 0.8] }, { P: [18, 68], l: -3, N: { t: [50, 9] }, F: { t: [-14, 12] }, A: [30, 74, 0, 1, 0.8], B: [-40, -66, 0, 1, 0.8] }, { P: [-4, 80], l: -8, N: { t: [46, 12] }, F: { t: [-34, 9] }, A: [30, 26, 0, 1, 0.8], B: [-46, -60, 0, 1, 0.8] }] },
  jumpshot: { hoop: true, k: [{ P: [-18, 66], l: 22, h: 4, N: S(), A: [18, 84], B: [26, 88], ball: "hands" }, { P: [-2, 91], l: 4, h: -8, N: S(), A: [96, 164], B: [104, 160], ball: "hands" }, { P: [6, 116], l: 0, h: -12, N: [3, -6, 32], A: [142, 158], B: [132, 160], ball: "hands" }, { P: [6, 118], l: 0, h: -12, N: [3, -6, 32], A: [146, 142], B: [118, 150], ball: [84, 246] }, { P: [-4, 88], l: 6, h: -10, N: S(), A: [138, 112], B: [70, 100], ball: [142, 236] }] },
  kick: { k: [{ P: [-44, 88], l: 6, N: [26, -4, 92], F: [-20, -52, 44], A: [-34, -10], B: [30, 52], ball: [45, 11] }, { P: [-6, 86], l: 4, N: [-30, -100, -10], F: S(12), A: [-52, -34], B: [58, 78], ball: [45, 11] }, { P: [0, 88], l: 8, h: 18, N: [30, -7, 78], F: S(12), A: [-20, 0], B: [20, 44], ball: [45, 11] }, { P: [4, 91], l: -8, h: 4, N: [66, 58, 118], F: S(12), A: [44, 70], B: [-34, -16], ball: [112, 50] }] },
  stroke: { k: [{ P: [-4, 84], l: 12, h: 4, N: S(8), F: S(-10), A: [22, 82], B: [34, 86], rk: 128 }, { P: [-12, 82], l: 4, N: S(20), F: S(-22), A: [-66, -84], B: [70, 84], rk: -128, ball: [106, 110] }, { P: [6, 82], l: 10, h: 8, N: S(24), F: { o: [-10, 0], f: 58 }, A: [46, 74], B: [30, 112], rk: 92, ball: [100, 100] }, { P: [10, 86], l: 6, N: S(24), F: { o: [-10, 0], f: 48 }, A: [106, 196], B: [16, 96], rk: 232, ball: [124, 126] }] },
  lunge: { k: [{ P: [-40, 80], N: S(), F: { o: [-84, 0], f: 48 }, A: HIPS }, { P: [-40, 66], l: 4, N: S(), F: { o: [-84, 0], f: 36 }, A: HIPS }, { P: [-40, 51], l: 6, h: 2, N: S(), F: { o: [-84, 0], f: 24 }, A: HIPS }, { P: [-40, 70], l: 3, N: S(), F: { o: [-84, 0], f: 40 }, A: HIPS }] },
  pushup: { k: [{ P: [1, 44], l: 72, h: 66, N: q4, A: { t: [48, 5] } }, { P: [4, 32], l: 81, h: 74, N: q4, A: { t: [48, 5] } }, { P: [5, 21], l: 88, h: 80, N: q4, A: { t: [48, 5] } }, { P: [3, 34], l: 79, h: 72, N: q4, A: { t: [48, 5] } }] },
  dip: { prop: ["rail"], k: [{ P: [-8, 105], l: 6, N: [6, -72, 20], A: { t: [2, 101] } }, { P: [-14, 91], l: 16, h: 10, N: [8, -76, 20], A: { t: [2, 101] } }, { P: [-20, 78], l: 25, h: 14, N: [10, -80, 20], A: { t: [2, 101] } }, { P: [-13, 93], l: 14, h: 8, N: [8, -76, 20], A: { t: [2, 101] } }] },
  ohpress: { front: true, prop: ["barF"], k: [{ mir: 1, P: [0, 92], N: { t: [13, 9] }, A: [22, 172] }, { mir: 1, P: [0, 92], N: { t: [13, 9] }, A: [84, 178] }, { mir: 1, P: [0, 92], N: { t: [13, 9] }, A: [164, 176] }, { mir: 1, P: [0, 92], N: { t: [13, 9] }, A: [70, 177] }] },
  curl: { prop: ["dbSide"], k: [{ P: [-1, 92], N: S(), A: [0, 6] }, { P: [-1, 92], N: S(), A: [0, 76] }, { P: [-1, 92], N: S(), A: [6, 142] }, { P: [-1, 92], N: S(), A: [0, 58] }] },
  row: { prop: ["plate"], k: [{ P: [-20, 78], l: 58, h: 44, N: S(), A: [-2, 0] }, { P: [-20, 78], l: 58, h: 44, N: S(), A: [-38, 6] }, { P: [-20, 78], l: 57, h: 42, N: S(), A: [-78, 2] }, { P: [-20, 78], l: 58, h: 44, N: S(), A: [-30, 4] }] },
  raise: { front: true, prop: ["dbF"], k: [{ mir: 1, P: [0, 92], N: { t: [12, 9] }, A: [10, 8] }, { mir: 1, P: [0, 92], N: { t: [12, 9] }, A: [46, 40] }, { mir: 1, P: [0, 92], N: { t: [12, 9] }, A: [87, 82] }, { mir: 1, P: [0, 92], N: { t: [12, 9] }, A: [38, 32] }] },
  heelraise: { zoom: [-54, 54, -8, 112], k: [{ P: [0, 92], N: { o: [17, 0], f: 90 }, A: [4, 12] }, { P: [6, 98], N: { o: [17, 0], f: 66 }, A: [4, 12] }, { P: [11, 103], N: { o: [17, 0], f: 40 }, A: [4, 12] }, { P: [5, 97], N: { o: [17, 0], f: 70 }, A: [4, 12] }] },
  kickback: { k: [{ P: [-22, 49], l: 86, h: 78, N: [0, -88, -96], F: [0, -88, -96], A: { t: [28, 5] } }, { P: [-22, 49], l: 86, h: 78, N: [-44, -112, -60], F: [0, -88, -96], A: { t: [28, 5] } }, { P: [-22, 49], l: 85, h: 78, N: [-90, -96, 0], F: [0, -88, -96], A: { t: [28, 5] } }, { P: [-22, 49], l: 86, h: 78, N: [-40, -108, -60], F: [0, -88, -96], A: { t: [28, 5] } }] },
  bridge: { k: [{ P: [0, 11], l: -90, h: -86, N: S(44), A: { t: [6, 5], b: 1 } }, { P: [-3, 25], l: -106, h: -86, N: S(44), A: { t: [6, 5], b: 1 } }, { P: [-8, 38], l: -123, h: -86, N: S(44), A: { t: [6, 5], b: 1 } }, { P: [-2, 22], l: -103, h: -86, N: S(44), A: { t: [6, 5], b: 1 } }] },
  wallsit: { prop: ["wall"], k: [{ P: [-44, 80], N: S(), A: [8, 22] }, { P: [-44, 66], N: S(), A: [24, 44] }, { P: [-44, 51], N: S(), A: [46, 78] }, { P: [-44, 68], N: S(), A: [22, 40] }] },
  plank: { k: [{ P: [9, 45], l: 98, h: 92, N: [-28, -92, -40], A: [2, 88] }, { P: [6, 37], l: 88, h: 82, N: { o: [-80, 0], f: 8 }, A: [2, 88] }, { P: [5, 30], l: 82, h: 78, N: { o: [-80, 0], f: 8 }, A: [2, 88] }] },
  sideplank: { front: true, k: [{ P: [-4.2, 15], l: 46, h: 46, N: [-88, -88], F: [-83, -83], A: [0, 88, 0, 1, 0.7], B: [22, 36] }, { P: [-7, 26], l: 58, h: 56, N: [-81, -81], F: [-77, -77], A: [0, 88, 0, 1, 0.7], B: [24, 60] }, { P: [-8.5, 38], l: 70, h: 66, N: [-74, -74], F: [-68, -68], A: [0, 88, 0, 1, 0.7], B: [160, 160] }] },
  neck: { front: true, zoom: [-34, 34, 118, 188], k: [{ mir: 1, P: [0, 92], N: { t: [12, 9] }, A: [6, 4] }, { mir: 1, P: [0, 92], h: 34, N: { t: [12, 9] }, A: [6, 4] }, { mir: 1, P: [0, 92], N: { t: [12, 9] }, A: [6, 4] }, { mir: 1, P: [0, 92], h: -34, N: { t: [12, 9] }, A: [6, 4] }] },
  neck_fe: { zoom: [-34, 34, 118, 188], k: [{ P: [0, 92], N: S(), A: [2, 6] }, { P: [0, 92], h: 44, N: S(), A: [2, 6] }, { P: [0, 92], N: S(), A: [2, 6] }, { P: [0, 92], h: -40, N: S(), A: [2, 6] }] },
  hand: { hand: true, k: [{ c: [0, 0, 0, 0, 0] }, { c: [0.1, 0.55, 0.55, 0.55, 0.55] }, { c: [0.75, 1, 1, 1, 1] }, { c: [0.6, 0.62, 0, 0, 0], pinch: 1 }] },
};
/** The hand, palm to us: c is how far the thumb and each finger are bent, 0..1. */
function handSVG(c, pinch) {
  const F = [[-15, 30, 13, 40, -7], [-5, 33, 13.5, 45, -2], [5, 32, 13, 42, 3], [14.5, 27, 11.5, 33, 9]], out = [[blob([[-20, -6], [-20, 18], [-15, 32], [0, 36], [14, 32], [20, 22], [18, -4], [11, -20], [-11, -20]]), C.skin], [taper([0, -22], 11, [0, -44], 11.5), C.skin]], over = [], lines = [];
  F.forEach(([x, y, w, len, a], i) => {
    const b = c[i + 1], d = dir(180 - a), k = 1 - 0.72 * b, tip = add([x, y], d, len * k);
    if (b < 0.95) { over.push([[taper([x, y - 3], w / 2, tip, w / 2 - 1.2), C.skin]]); lines.push([add([x, y], d, len * k * 0.4), a], [add([x, y], d, len * k * 0.7), a]); }
    if (b > 0.3) { const e = add([x, y], d, len * k * 0.95); over.push([[taper(e, w / 2, add(e, pinch && i === 0 ? dir(-38) : dir(0), len * (0.14 + 0.42 * b)), w / 2 - 0.8), C.skin]]); }
  });
  const t = c[0], a = mix(-128, -192, t), k = add([-17, 4], dir(a), 19), z = mix(-140, -262, t), e = pinch ? [-27, 31] : add(k, dir(z), 17);
  over.push([[taper([-13, -4], 8.5, k, 6.8), C.skin], [taper(k, 6.8, e, 5.4), C.skin]]);
  return part(out) + over.map(part).join("") + lines.map(([p, g]) => `<path d="M${xy(add(p, [-3, 0]))}h6" transform="rotate(${g} ${xy(p)})" stroke="${C.skinF}" stroke-width="1.2" stroke-linecap="round"/>`).join("");
}

/* ---- one picture ---- */
const mir2 = (p) => (p.mir2 ? { ...p, F: [-p.N[0], -p.N[1]], B: { t: [-p.A.t[0], p.A.t[1]], b: -p.A.b } } : p);
for (const m of Object.values(MOVES)) m.k = m.k.map(mir2);
const VIEW = {};
/** The same frame for every picture of a movement: all its poses fit. */
function viewOf(id) {
  if (VIEW[id]) return VIEW[id];
  const m = MOVES[id]; let [x0, x1, y0, y1] = [1e9, -1e9, 0, -1e9];
  if (m.hand) [x0, x1, y0, y1] = [-40, 40, -46, 84];
  else if (m.zoom) [x0, x1, y0, y1] = m.zoom;
  else for (const k of m.k) {
    const j = joints(between(k, k, 0, m.front), m.front), P = [j.P, j.S, add(j.H, [0, 14]), add(j.H, [12, 0]), add(j.H, [-12, 0]), j.N.k, j.F.k, add(j.N.e, [19, 0]), add(j.F.e, [-19, 0]), add(j.N.e, [-19, 0]), j.A.k, j.A.h, j.B.k, j.B.h, ...(Array.isArray(k.ball) ? [k.ball] : [])];
    for (const p of P) { x0 = Math.min(x0, p[0] - 6); x1 = Math.max(x1, p[0] + 6); y1 = Math.max(y1, p[1] + 4); }
    if (k.rk != null) { const t = add(j.A.h, dir(k.rk), 52); x0 = Math.min(x0, t[0]); x1 = Math.max(x1, t[0]); y1 = Math.max(y1, t[1]); }
  }
  const pr = m.prop || []; if (pr.includes("barF")) { x0 = Math.min(x0, -62); x1 = Math.max(x1, 62); } if (pr.includes("highBar")) y1 = Math.max(y1, 220); if (pr.includes("wall")) x0 = Math.min(x0, -72);
  if (m.hoop) { x1 = 176; y1 = 262; }
  const pad = m.zoom || m.hand ? 2 : 9; let w = x1 - x0 + 2 * pad, h = y1 - y0 + pad + (m.zoom || m.hand ? 0 : 8), cx = (x0 + x1) / 2;
  if (w < h) w = h; else if (h < w * 0.62) h = w * 0.62;
  return (VIEW[id] = { x: cx - w / 2, y: -(y0 + h - (m.zoom || m.hand ? 0 : 8)), w, h });
}
export const frameCount = (id) => MOVES[id].k.length;
/** The picture at u, in frames. A movement that loops goes from its last frame back to the first. */
export function drawMove(id, u = 0) {
  const m = MOVES[id], N = m.k.length, i = ((Math.floor(u) % N) + N) % N, f = u - Math.floor(u), a = m.k[i], b = m.k[(i + 1) % N], v = viewOf(id);
  let g = "";
  if (m.hand) { const c = a.c.map((x, k) => mix(x, b.c[k], f)); g = handSVG(c, f < 0.5 ? a.pinch : b.pinch); }
  else {
    const q = between(a, b, f, m.front), j = joints(q, m.front), pr = (m.prop || []).map((p) => PROPS[p]);
    const back = pr.map((p) => p.back?.(j) || "").join(""), fore = pr.map((p) => p.front?.(j) || "").join("");
    g = (m.zoom && m.zoom[2] > 50 ? "" : `<path d="M${n1(v.x)} 1.5H${n1(v.x + v.w)}" stroke="${C.prop}" stroke-width="3" opacity=".55"/>`) + back;
    if (m.hoop) g += ln([170, 0], [170, 232], 4, C.propD) + box(158, 196, 4, 50, C.prop) + ln([128, 204], [158, 204], 4, C.hot) + `<path d="M${xy([130, 203])}l5 18h16l5 -18" fill="none" stroke="${C.prop}" stroke-width="1.6"/>`;
    let ball = "";
    if (a.ball || b.ball) { const w = f < 1e-6 ? a : a.ball && b.ball ? null : a.ball ? a : b, pa = ballAt(a.ball || b.ball, joints(between(a, a, 0, m.front), m.front)), pb = ballAt(b.ball || a.ball, joints(between(b, b, 0, m.front), m.front));
      const p = a.ball === "hands" && b.ball === "hands" ? ballAt("hands", j) : mixP(pa, pb, f); if (!w || w.ball) ball = (m.hoop ? basket : id === "kick" ? foot : tennis)(p); }
    const parts = m.front ? [legSVG(j.F, false, 1), legSVG(j.N, false, 1), trunkSVG(j, 1), headSVG(j, 1), armSVG(j.B, false), armSVG(j.A, false)]
      : [armSVG(j.B, true), legSVG(j.F, true), headSVG(j), legSVG(j.N), trunkSVG(j)];
    g += parts.join("");
    if (m.front) g += fore + ball;
    else { const rk = a.rk != null ? racket(j, mix(a.rk, b.rk, f)) : ""; g += rk + (m.hoop ? ball : "") + armSVG(j.A, false) + fore + (m.hoop ? "" : ball); }
  }
  return `<svg viewBox="${n1(v.x)} ${n1(v.y)} ${n1(v.w)} ${n1(v.h)}" aria-hidden="true">${g}</svg>`;
}
/** Plays the movement in `box`: rests on each frame, moves to the next; calls onFrame(i). Returns { stop, show(i) }. */
export function playMove(box, id, onFrame) {
  const N = frameCount(id), calm = matchMedia("(prefers-reduced-motion: reduce)").matches, HOLD = MOVES[id].loop ? 0.12 : 0.65, GO = MOVES[id].loop ? 0.38 : 0.7, T = HOLD + GO;
  let raf = 0, t0 = performance.now(), last = -1, at = 0, still = calm;
  const mark = (i) => { if (i !== last) { last = i; onFrame?.(i); } };
  const tick = (now) => {
    raf = requestAnimationFrame(tick); if (still || now - at < 30) return; at = now;
    const t = ((now - t0) / 1000) % (N * T), i = Math.floor(t / T), r = (t - i * T - HOLD) / GO, e = r <= 0 ? 0 : MOVES[id].loop ? r : r * r * (3 - 2 * r);
    box.innerHTML = drawMove(id, i + Math.min(0.9999, e)); mark(e > 0.5 ? (i + 1) % N : i);
  };
  box.innerHTML = drawMove(id, 0); mark(0); raf = requestAnimationFrame(tick);
  return { stop: () => cancelAnimationFrame(raf), show(i) { still = true; box.innerHTML = drawMove(id, i); mark(i); }, play() { still = false; t0 = performance.now() - Math.max(0, last) * T * 1000; }, pause() { still = true; }, get playing() { return !still; } };
}
