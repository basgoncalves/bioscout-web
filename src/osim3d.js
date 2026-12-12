/**
 * osim3d.js -- a small OpenSim model viewer for Visualise (no server, no OpenSim needed):
 *   parseOsim3d(text)          -> model: bodies, joint tree, coordinates, couplers, meshes, markers, muscle paths
 *   parseVtp(text)             -> Promise<{pos: Float32Array, idx: Uint32Array}> (ascii or zlib/base64 binary .vtp)
 *   new Viewer3d()             -> .el (a div to put in the page), .setModel(model, geoms), .setPose(q, inDeg, grf, act), .resize()
 * Forward kinematics follow py/pyosim/model.py (CustomJoint transform axes with their functions, Pin/Weld/Ball/Free...).
 * Ground frame as in OpenSim: y up. Drag = rotate, right-drag / shift-drag = move, wheel = zoom.
 */
import * as THREE from "../assets/vendor/three.module.min.js";

const num = (s, n = 3) => { const a = String(s || "").trim().split(/\s+/).filter(Boolean).map(Number); return a.length ? a : new Array(n).fill(0); };
const kid = (el, tag) => { if (!el) return null; for (const c of el.children) if (c.tagName === tag) return c; return null; };
const txt = (el, tag) => { const c = kid(el, tag); return c ? c.textContent.trim() : ""; };
const last = (s) => String(s || "").trim().split("/").filter((x) => x && x !== "..").pop() || "";
// 3x3 matrices, row-major arrays of 9
const I3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
const mul = (A, B) => { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; return C; };
const mv = (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
const tr = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
function rotAxis(ax, q) {
  const n = Math.hypot(ax[0], ax[1], ax[2]) || 1, x = ax[0] / n, y = ax[1] / n, z = ax[2] / n, s = Math.sin(q), c = 1 - Math.cos(q);
  const K = [0, -z, y, z, 0, -x, -y, x, 0], KK = mul(K, K), R = I3();
  for (let i = 0; i < 9; i++) R[i] += s * K[i] + c * KK[i];
  return R;
}
const rotXYZ = (a) => mul(mul(rotAxis([1, 0, 0], a[0]), rotAxis([0, 1, 0], a[1])), rotAxis([0, 0, 1], a[2]));

// ---------------------------------------------------------------- functions (as pyosim Func)
const KNOWN = ["LinearFunction", "Constant", "SimmSpline", "NaturalCubicSpline", "GCVSpline", "MultiplierFunction", "PolynomialFunction"];
function makeFunc(el) {
  if (!el) return null;
  const f = KNOWN.includes(el.tagName) ? el : [...el.children].find((c) => KNOWN.includes(c.tagName));
  if (!f) return null;
  const k = f.tagName;
  if (k === "LinearFunction") { const c = num(txt(f, "coefficients"), 2); return (v) => c[0] * v + c[1]; }
  if (k === "Constant") { const c = +txt(f, "value") || 0; return () => c; }
  if (k === "PolynomialFunction") { const c = num(txt(f, "coefficients"), 1); return (v) => c.reduce((s, a) => s * v + a, 0); }
  if (k === "MultiplierFunction") { const g = makeFunc(kid(f, "function")) || ((v) => v), s = +txt(f, "scale") || 1; return (v) => s * g(v); }
  const x = num(txt(f, "x"), 0), y = num(txt(f, "y"), 0), n = x.length;
  const b = new Array(n).fill(0), c = new Array(n).fill(0), d = new Array(n).fill(0);
  if (n === 2) b[0] = b[1] = (y[1] - y[0]) / (x[1] - x[0]);
  else if (n >= 3 && k === "SimmSpline") {             // Forsythe-Malcolm-Moler, as OpenSim
    const m = n - 1; d[0] = x[1] - x[0]; c[1] = (y[1] - y[0]) / d[0];
    for (let i = 1; i < m; i++) { d[i] = x[i + 1] - x[i]; b[i] = 2 * (d[i - 1] + d[i]); c[i + 1] = (y[i + 1] - y[i]) / d[i]; c[i] = c[i + 1] - c[i]; }
    b[0] = -d[0]; b[m] = -d[n - 2]; c[0] = 0; c[m] = 0;
    if (n > 3) { c[0] = c[2] / (x[3] - x[1]) - c[1] / (x[2] - x[0]); c[m] = c[n - 2] / (x[m] - x[n - 3]) - c[n - 3] / (x[n - 2] - x[n - 4]);
      c[0] = c[0] * d[0] * d[0] / (x[3] - x[0]); c[m] = -c[m] * d[n - 2] * d[n - 2] / (x[m] - x[n - 4]); }
    for (let i = 1; i < n; i++) { const t = d[i - 1] / b[i - 1]; b[i] -= t * d[i - 1]; c[i] -= t * c[i - 1]; }
    c[m] /= b[m];
    for (let i = n - 2; i >= 0; i--) c[i] = (c[i] - d[i] * c[i + 1]) / b[i];
    b[m] = (y[m] - y[n - 2]) / d[n - 2] + d[n - 2] * (c[n - 2] + 2 * c[m]);
    for (let i = 0; i < m; i++) { b[i] = (y[i + 1] - y[i]) / d[i] - d[i] * (c[i + 1] + 2 * c[i]); d[i] = (c[i + 1] - c[i]) / d[i]; c[i] = 3 * c[i]; }
    c[m] = 3 * c[m]; d[m] = d[n - 2];
  } else if (n >= 3) {                                  // natural cubic spline (tridiagonal solve)
    const h = []; for (let i = 0; i < n - 1; i++) h.push(x[i + 1] - x[i]);
    const al = new Array(n).fill(0), l = new Array(n).fill(1), mu = new Array(n).fill(0), z = new Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) al[i] = 3 / h[i] * (y[i + 1] - y[i]) - 3 / h[i - 1] * (y[i] - y[i - 1]);
    for (let i = 1; i < n - 1; i++) { l[i] = 2 * (x[i + 1] - x[i - 1]) - h[i - 1] * mu[i - 1]; mu[i] = h[i] / l[i]; z[i] = (al[i] - h[i - 1] * z[i - 1]) / l[i]; }
    for (let j = n - 2; j >= 0; j--) { c[j] = z[j] - mu[j] * c[j + 1]; b[j] = (y[j + 1] - y[j]) / h[j] - h[j] * (c[j + 1] + 2 * c[j]) / 3; d[j] = (c[j + 1] - c[j]) / (3 * h[j]); }
    const i = n - 2; b[n - 1] = b[i] + 2 * c[i] * h[i] + 3 * d[i] * h[i] * h[i];
  }
  return (v) => {
    if (n === 0) return 0; if (n === 1) return y[0];
    if (v <= x[0]) return y[0] + b[0] * (v - x[0]);
    if (v >= x[n - 1]) return y[n - 1] + b[n - 1] * (v - x[n - 1]);
    let i = 0; while (i < n - 2 && x[i + 1] < v) i++;
    const dx = v - x[i]; return y[i] + b[i] * dx + c[i] * dx * dx + d[i] * dx * dx * dx;
  };
}
const funcOf = (parent) => { for (const c of parent.children) if (c.tagName === "function" || c.getAttribute("name") === "function") return makeFunc(c); return null; };

// ---------------------------------------------------------------- model
export function parseOsim3d(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("not a readable .osim file");
  const m = doc.querySelector("OpenSimDocument > Model") || doc.querySelector("Model");
  const bodies = new Set(["ground"]);
  for (const b of kid(kid(m, "BodySet"), "objects")?.children || []) bodies.add(b.getAttribute("name"));
  const coords = {};                                   // name -> {def, rot, coupled}
  const pof = {};                                      // offset frames anywhere: name -> {parent, R, p}
  /* A frame owned by a Body (Body > components > PhysicalOffsetFrame) names its parent "..": that is the Body (or
   * frame) it sits in, e.g. Digital Athlete's spine and skull geometry frames. */
  const owner = (f) => { let o = f.parentElement; while (o && !["Body", "PhysicalOffsetFrame", "Ground"].includes(o.tagName)) o = o.parentElement; return o ? (o.tagName === "Ground" ? "ground" : o.getAttribute("name")) : ""; };
  for (const f of m.getElementsByTagName("PhysicalOffsetFrame")) pof[f.getAttribute("name")] = { parent: last(txt(f, "socket_parent")) || owner(f), R: rotXYZ(num(txt(f, "orientation"))), p: num(txt(f, "translation")) };
  const toBody = (name, seen = 0) => {                 // a frame name -> its body and the frame's pose in it
    if (bodies.has(name) || !pof[name] || seen > 20) return { b: name, R: I3(), p: [0, 0, 0] };
    const F = pof[name], up = toBody(F.parent, seen + 1);
    return { b: up.b, R: mul(up.R, F.R), p: add(up.p, mv(up.R, F.p)) };
  };
  const joints = [];
  for (const j of kid(kid(m, "JointSet"), "objects")?.children || []) {
    const local = {};
    for (const f of kid(j, "frames")?.children || []) local[f.getAttribute("name")] = { parent: last(txt(f, "socket_parent")), R: rotXYZ(num(txt(f, "orientation"))), p: num(txt(f, "translation")) };
    const res = (s) => { const n = last(s), F = local[n]; if (!F) return toBody(n); const up = toBody(F.parent); return { b: up.b, R: mul(up.R, F.R), p: add(up.p, mv(up.R, F.p)) }; };
    const J = { name: j.getAttribute("name"), type: j.tagName, P: res(txt(j, "socket_parent_frame")), C: res(txt(j, "socket_child_frame")), coords: [], axes: [] };
    for (const c of j.getElementsByTagName("Coordinate")) {
      const mt = txt(c, "motion_type").toLowerCase();
      J.coords.push(c.getAttribute("name"));
      coords[c.getAttribute("name")] = { def: +txt(c, "default_value") || 0, mt };
    }
    if (J.type === "CustomJoint") for (const ta of kid(j, "SpatialTransform")?.children || []) {
      const names = txt(ta, "coordinates").split(/\s+/).filter(Boolean);
      J.axes.push({ r: ta.getAttribute("name").startsWith("rotation"), ax: num(txt(ta, "axis")), names, f: funcOf(ta) });
    }
    const rotN = new Set(J.axes.filter((a) => a.r).flatMap((a) => a.names));
    J.coords.forEach((n, k) => { const c = coords[n];
      c.rot = c.mt ? c.mt === "rotational" || c.mt === "coupled" && rotN.has(n) : J.type === "CustomJoint" ? rotN.has(n) : J.type === "FreeJoint" ? k < 3 : J.type !== "SliderJoint"; });
    joints.push(J);
  }
  const couplers = [];
  for (const c of m.getElementsByTagName("CoordinateCouplerConstraint")) {
    const dep = txt(c, "dependent_coordinate_name"), ind = txt(c, "independent_coordinate_names").split(/\s+/)[0];
    let fe = kid(c, "coupled_coordinates_function") || [...c.children].find((x) => x.getAttribute("name") === "coupled_coordinates_function");
    const f = makeFunc(fe); if (dep && ind && f) couplers.push({ dep, ind, f });
  }
  // parents first
  const known = new Set(["ground"]), order = []; let todo = joints.slice(), guard = 0;
  while (todo.length && guard++ < 1000) { const j = todo.find((x) => known.has(x.P.b)); if (!j) break; order.push(j); known.add(j.C.b); todo = todo.filter((x) => x !== j); }
  // meshes: owner = closest Body / PhysicalOffsetFrame / Ground
  const meshes = [];
  for (const g of m.getElementsByTagName("Mesh")) {
    let o = g.parentElement; while (o && !["Body", "PhysicalOffsetFrame", "Ground"].includes(o.tagName)) o = o.parentElement;
    if (!o || o.tagName === "Ground") continue;
    const fr = o.tagName === "Body" ? { b: o.getAttribute("name"), R: I3(), p: [0, 0, 0] } : toBody(o.getAttribute("name"));
    const vis = txt(kid(g, "Appearance"), "visible"); if (vis === "false") continue;
    meshes.push({ file: txt(g, "mesh_file"), scale: num(txt(g, "scale_factors"), 3).map((v) => v || 1), ...fr });
  }
  const markers = [];
  for (const mk of kid(kid(m, "MarkerSet"), "objects")?.children || []) { const fr = toBody(last(txt(mk, "socket_parent_frame") || txt(mk, "body"))); markers.push({ name: mk.getAttribute("name"), b: fr.b, loc: add(fr.p, mv(fr.R, num(txt(mk, "location")))) }); }
  const muscles = [];
  const fs = kid(kid(m, "ForceSet"), "objects");
  for (const mu of fs?.children || []) {
    const gp = kid(mu, "GeometryPath"); if (!gp) continue;
    const pts = [];
    for (const pp of kid(kid(gp, "PathPointSet"), "objects")?.children || []) {
      const fr = toBody(last(txt(pp, "socket_parent_frame") || txt(pp, "body")));
      const P = { ...fr, loc: num(txt(pp, "location")), kind: pp.tagName };
      if (pp.tagName === "ConditionalViaPoint") { P.coord = last(txt(pp, "socket_coordinate") || txt(pp, "coordinate")); P.range = num(txt(pp, "range"), 2); }
      if (pp.tagName === "MovingPathPoint") P.mov = ["x", "y", "z"].map((a) => { const e = kid(pp, `${a}_location`); return e ? { f: makeFunc(e), c: last(txt(pp, `socket_${a}_coordinate`) || txt(e, "coordinate")) } : null; });
      pts.push(P);
    }
    if (pts.length > 1) muscles.push({ name: mu.getAttribute("name"), pts });
  }
  return { name: m.getAttribute("name"), joints: order, coords, couplers, meshes, markers, muscles, bodies: [...bodies] };
}

/** Coordinates (rad / m) -> {body: {R, p}} in ground. q: values from an IK file (deg when inDeg). */
export function bodyPoses(model, qIn, inDeg) {
  const q = {};
  for (const [n, c] of Object.entries(model.coords)) { const v = qIn[n]; q[n] = Number.isFinite(v) ? (inDeg && c.rot ? v * Math.PI / 180 : v) : c.def; }
  for (const c of model.couplers) if (!Number.isFinite(qIn[c.dep]) && c.ind in q) q[c.dep] = c.f(q[c.ind]);
  const T = { ground: { R: I3(), p: [0, 0, 0] } };
  for (const j of model.joints) {
    const B = T[j.P.b]; if (!B) continue;
    const Rf = mul(B.R, j.P.R), pf = add(B.p, mv(B.R, j.P.p));
    let R = I3(), p = [0, 0, 0];
    const cq = j.coords.map((n) => q[n]);
    if (j.type === "CustomJoint") {
      for (const a of j.axes) if (a.r) { const v = a.names.length ? q[a.names[0]] : 0; R = mul(R, rotAxis(a.ax, a.f ? a.f(v) : a.names.length ? v : 0)); }
      for (const a of j.axes) if (!a.r) { const v = a.names.length ? q[a.names[0]] : 0, dd = a.f ? a.f(v) : a.names.length ? v : 0, nn = Math.hypot(...a.ax) || 1; p = add(p, a.ax.map((x) => x / nn * dd)); }
    } else if (j.type === "PinJoint") R = rotAxis([0, 0, 1], cq[0]);
    else if (j.type === "SliderJoint") p = [cq[0], 0, 0];
    else if (j.type === "UniversalJoint") R = mul(rotAxis([1, 0, 0], cq[0]), rotAxis([0, 1, 0], cq[1]));
    else if (j.type === "BallJoint" || j.type === "GimbalJoint") R = rotXYZ(cq);
    else if (j.type === "FreeJoint") { R = rotXYZ(cq.slice(0, 3)); p = cq.slice(3, 6); }
    const Rm = mul(Rf, R), pm = add(pf, mv(Rf, p));
    const Rb = mul(Rm, tr(j.C.R));
    T[j.C.b] = { R: Rb, p: add(pm, mv(Rb, j.C.p).map((x) => -x)) };
  }
  return { T, q };
}

// ---------------------------------------------------------------- .vtp
async function inflate(u8) { const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate")); return new Uint8Array(await new Response(s).arrayBuffer()); }
const b64 = (s) => Uint8Array.from(atob(s.replace(/\s+/g, "")), (c) => c.charCodeAt(0));
async function readArray(da, compressed, hdr64) {
  const type = da.getAttribute("type"), fmt = (da.getAttribute("format") || "ascii").toLowerCase(), s = da.textContent;
  const C = { Float32: Float32Array, Float64: Float64Array, Int32: Int32Array, Int64: BigInt64Array, UInt32: Uint32Array, UInt64: BigUint64Array, UInt8: Uint8Array, Int8: Int8Array }[type] || Float64Array;
  if (fmt === "ascii") return Float64Array.from(s.trim().split(/\s+/).filter(Boolean).map(Number));
  if (fmt !== "binary") throw new Error("appended .vtp data are not supported");
  const hs = hdr64 ? 8 : 4, raw = s.trim();
  let bytes;
  if (!compressed) { const all = b64(raw); bytes = all.slice(hs); }
  else {
    // header (base64 on its own): nblocks, blocksize, lastsize, compressed sizes...
    const first = b64(raw.slice(0, Math.ceil(3 * hs / 3) * 4 + 8)); const dv0 = new DataView(first.buffer);
    const nb = hdr64 ? Number(dv0.getBigUint64(0, true)) : dv0.getUint32(0, true), hl = hs * (3 + nb), hlen = Math.ceil(hl / 3) * 4;
    const head = new DataView(b64(raw.slice(0, hlen)).buffer), data = b64(raw.slice(hlen)), parts = []; let o = 0;
    for (let k = 0; k < nb; k++) { const cs = hdr64 ? Number(head.getBigUint64(hs * (3 + k), true)) : head.getUint32(hs * (3 + k), true); parts.push(await inflate(data.slice(o, o + cs))); o += cs; }
    bytes = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
  }
  const arr = new C(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / C.BYTES_PER_ELEMENT));
  return Float64Array.from(arr, Number);
}
export async function parseVtp(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml"), vf = doc.querySelector("VTKFile");
  if (!vf) throw new Error("not a .vtp file");
  const comp = !!vf.getAttribute("compressor"), h64 = vf.getAttribute("header_type") === "UInt64";
  const pos = [], idx = []; let base = 0;
  for (const pc of doc.querySelectorAll("Piece")) {
    const P = await readArray(pc.querySelector("Points DataArray"), comp, h64);
    const polys = pc.querySelector("Polys"); if (!polys) continue;
    const da = [...polys.querySelectorAll("DataArray")], con = await readArray(da.find((d) => d.getAttribute("Name") === "connectivity"), comp, h64), off = await readArray(da.find((d) => d.getAttribute("Name") === "offsets"), comp, h64);
    for (let i = 0; i < P.length; i++) pos.push(P[i]);
    let s = 0; for (const e of off) { for (let k = s + 1; k < e - 1; k++) idx.push(base + con[s], base + con[k], base + con[k + 1]); s = e; }
    base += P.length / 3;
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

// ---------------------------------------------------------------- viewer
export class Viewer3d {
  constructor() {
    this.el = document.createElement("div"); this.el.style.cssText = "position:absolute;inset:0";
    this.r = new THREE.WebGLRenderer({ antialias: true }); this.r.setPixelRatio(window.devicePixelRatio || 1); this.r.setClearColor(0x0b0f14);
    this.el.appendChild(this.r.domElement); this.r.domElement.style.cssText = "width:100%;height:100%;display:block;touch-action:none";
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6)); const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(2, 4, 3); this.scene.add(dl);
    const grid = new THREE.GridHelper(6, 30, 0x335566, 0x1c2a36); this.scene.add(grid);
    this.orb = { th: Math.PI / 2, ph: 1.35, r: 3, tg: new THREE.Vector3(0, 0.6, 0) };   // looks along -z: the lab's x to the right, as OpenSim's front view
    let drag = null;
    const cv = this.r.domElement;
    cv.addEventListener("contextmenu", (e) => e.preventDefault());
    cv.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointerup", () => { drag = null; });
    cv.addEventListener("pointermove", (e) => {
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (drag.pan) { const s = this.orb.r * 0.0015, right = new THREE.Vector3().setFromMatrixColumn(this.cam.matrix, 0), up = new THREE.Vector3().setFromMatrixColumn(this.cam.matrix, 1);
        this.orb.tg.addScaledVector(right, -dx * s).addScaledVector(up, dy * s); }
      else { this.orb.th -= dx * 0.008; this.orb.ph = Math.max(0.05, Math.min(Math.PI - 0.05, this.orb.ph - dy * 0.008)); }
      this.draw();
    });
    cv.addEventListener("wheel", (e) => { e.preventDefault(); this.orb.r = Math.max(0.3, Math.min(20, this.orb.r * Math.exp(e.deltaY * 0.001))); this.draw(); }, { passive: false });
    this.groups = {}; this.arrows = []; this.mus = null; this.bones = null; this.mk = null;
  }
  setModel(model, geoms) {
    for (const g of Object.values(this.groups)) this.scene.remove(g);
    for (const o of [this.mus, this.bones, this.mk]) if (o) this.scene.remove(o);
    this.model = model; this.groups = {}; this.headPivot = null; this.headBox = null;
    const mat = new THREE.MeshStandardMaterial({ color: 0xe9dfc6, roughness: 0.75 });
    let any = 0;
    for (const b of model.bodies) { const g = new THREE.Group(); g.matrixAutoUpdate = false; this.groups[b] = g; this.scene.add(g); }
    for (const ms of model.meshes) {
      const G = geoms[ms.file.toLowerCase()] || geoms[ms.file.replace(/\.(vtp|stl|obj)$/i, ".vtp").toLowerCase()]; if (!G || !this.groups[ms.b]) continue;
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(G.pos, 3)); geo.setIndex(new THREE.BufferAttribute(G.idx, 1)); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat); mesh.matrixAutoUpdate = false;
      const R = ms.R, s = ms.scale; mesh.matrix.set(R[0] * s[0], R[1] * s[1], R[2] * s[2], ms.p[0], R[3] * s[0], R[4] * s[1], R[5] * s[2], ms.p[1], R[6] * s[0], R[7] * s[1], R[8] * s[2], ms.p[2], 0, 0, 0, 1);
      // build 325: skull and jaw hang from a pivot so the head can turn on a model without a neck joint
      if (/hat_(skull|jaw)/i.test(ms.file)) {
        if (!this.headPivot) { this.headPivot = new THREE.Group(); this.headPivot.matrixAutoUpdate = false; this.headBody = ms.b; this.headBox = new THREE.Box3(); this.groups[ms.b].add(this.headPivot); }
        if (/skull/i.test(ms.file)) { geo.computeBoundingBox(); this.headBox.union(geo.boundingBox.clone().applyMatrix4(mesh.matrix)); }
        this.headPivot.add(mesh); any++; continue;
      }
      this.groups[ms.b].add(mesh); any++;
    }
    this.nMesh = any;
    if (!any) { this.bones = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xe9dfc6 })); this.scene.add(this.bones); }
    const nSeg = model.muscles.reduce((a, m) => a + m.pts.length - 1, 0);
    const mg = new THREE.BufferGeometry(); mg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nSeg * 6), 3)); mg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(nSeg * 6), 3));
    this.mus = new THREE.LineSegments(mg, new THREE.LineBasicMaterial({ vertexColors: true })); this.scene.add(this.mus);
    const kg = new THREE.BufferGeometry(); kg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(model.markers.length * 3), 3));
    this.mk = new THREE.Points(kg, new THREE.PointsMaterial({ color: 0xff7ad9, size: 0.018 })); this.scene.add(this.mk);
    this.fitted = false;
  }
  /** build 325: turn the head (skull + jaw) about the top of the neck, in the torso's frame (x forward,
   *  y up, z right), radians: lateral bend about x, rotation about y, flexion(-)/extension(+) about z. */
  setHead(rx = 0, ry = 0, rz = 0) {
    const h = this.headPivot, b = this.headBox; if (!h || !b || b.isEmpty()) return false;
    const c = new THREE.Vector3(); b.getCenter(c); const p = new THREE.Vector3(c.x, b.min.y, c.z);
    const R = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, "YXZ"));
    h.matrix.makeTranslation(p.x, p.y, p.z).multiply(R).multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    h.matrixWorldNeedsUpdate = true; this.draw(); return true;
  }
  /** q: {coordinate: value} from IK; grf: [{f:[x,y,z], p:[x,y,z]}] in N and m (ground); act: {muscle: 0..1} or null */
  setPose(qIn, inDeg, grf, act) {
    const M = this.model; if (!M) return;
    const { T, q } = bodyPoses(M, qIn, inDeg);
    const P = (b, v) => { const t = T[b]; return t ? add(t.p, mv(t.R, v)) : null; };
    for (const [b, g] of Object.entries(this.groups)) { const t = T[b]; if (!t) { g.visible = false; continue; } g.visible = true; const R = t.R;
      g.matrix.set(R[0], R[1], R[2], t.p[0], R[3], R[4], R[5], t.p[1], R[6], R[7], R[8], t.p[2], 0, 0, 0, 1); g.matrixWorldNeedsUpdate = true; }
    if (this.bones) { const a = []; for (const j of M.joints) { const p0 = T[j.P.b], p1 = T[j.C.b]; if (p0 && p1 && j.P.b !== "ground") a.push(...p0.p, ...p1.p); }
      this.bones.geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(a), 3)); }
    const pa = this.mus.geometry.attributes.position.array, ca = this.mus.geometry.attributes.color.array; let k = 0;
    for (const mu of M.muscles) {
      const pts = [];
      for (const pp of mu.pts) {
        if (pp.kind === "ConditionalViaPoint" && pp.coord in q && !(q[pp.coord] >= pp.range[0] && q[pp.coord] <= pp.range[1])) continue;
        let loc = pp.loc;
        if (pp.mov) loc = loc.map((v, a) => (pp.mov[a] && pp.mov[a].f && pp.mov[a].c in q ? pp.mov[a].f(q[pp.mov[a].c]) : v));
        const w = P(pp.b, add(pp.p, mv(pp.R, loc))); if (w) pts.push(w);
      }
      const a = act && Number.isFinite(act[mu.name]) ? Math.max(0, Math.min(1, act[mu.name])) : null;
      const col = this.musStyle === "grey"     // Record's replay (build 317): grey (unused) -> red (the strongest)
        ? (a == null ? [0.45, 0.45, 0.45] : [0.45 + 0.55 * a, 0.45 * (1 - a) + 0.05 * a, 0.45 * (1 - a) + 0.05 * a])
        : a == null ? [0.75, 0.2, 0.2] : [0.15 + 0.85 * a, 0.25 * (1 - a), 0.85 * (1 - a)];   // blue (off) -> red (on), as OpenSim
      for (let i = 0; i < mu.pts.length - 1; i++) {
        const s0 = pts[Math.min(i, pts.length - 1)], s1 = pts[Math.min(i + 1, pts.length - 1)];
        pa.set(s0 || [0, 0, 0], k * 6); pa.set(s1 || s0 || [0, 0, 0], k * 6 + 3); ca.set(col, k * 6); ca.set(col, k * 6 + 3); k++;
      }
    }
    this.mus.geometry.attributes.position.needsUpdate = true; this.mus.geometry.attributes.color.needsUpdate = true; this.mus.geometry.computeBoundingSphere();
    const ka = this.mk.geometry.attributes.position.array; M.markers.forEach((m, i) => { ka.set(P(m.b, m.loc) || [0, 0, 0], i * 3); }); this.mk.geometry.attributes.position.needsUpdate = true; this.mk.geometry.computeBoundingSphere();
    (grf || []).forEach((g, i) => {
      if (!this.arrows[i]) { this.arrows[i] = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 1, 0x37d67a, 0.06, 0.035); this.scene.add(this.arrows[i]); }
      const A = this.arrows[i], F = new THREE.Vector3(...g.f), L = F.length() * 0.001;   // 1 m per 1000 N
      A.visible = L > 0.01 && g.p.every(Number.isFinite); if (!A.visible) return;
      A.position.set(...g.p); A.setDirection(F.normalize()); A.setLength(L, Math.min(0.08, L * 0.25), Math.min(0.04, L * 0.12));
    });
    for (let i = (grf || []).length; i < this.arrows.length; i++) this.arrows[i].visible = false;
    /* build 364: where each force acts (a ring on the floor at the centre of pressure, in the arrow's colour) and
     * the foot's contact points (heel, ball, toe tip): lit while they press on the floor, dim while they are off it */
    this.cops = this.cops || []; this.cdots = this.cdots || [];
    (grf || []).forEach((g, i) => {
      if (!this.cops[i]) { const m = new THREE.Mesh(new THREE.RingGeometry(0.016, 0.03, 24), new THREE.MeshBasicMaterial({ color: 0x37d67a, side: THREE.DoubleSide, depthTest: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = 5; this.scene.add(m); this.cops[i] = m; }
      const C = this.cops[i], A = this.arrows[i]; C.visible = !!(A && A.visible); if (!C.visible) return;
      C.position.set(g.p[0], g.p[1] + 0.003, g.p[2]);
      if (g.color != null) { C.material.color.setHex(g.color); A.setColor(g.color); }
    });
    for (let i = (grf || []).length; i < this.cops.length; i++) this.cops[i].visible = false;
    const cts = (arguments[4] || []);
    cts.forEach((c, i) => {
      if (!this.cdots[i]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true })); m.renderOrder = 6; this.scene.add(m); this.cdots[i] = m; }
      const D = this.cdots[i]; D.visible = c.p.every(Number.isFinite); D.position.set(...c.p);
      D.material.color.setHex(c.on ? (c.color != null ? c.color : 0x37d67a) : 0x7a8a86); D.material.opacity = c.on ? 1 : 0.45;
    });
    for (let i = cts.length; i < this.cdots.length; i++) this.cdots[i].visible = false;
    if (!this.fitted) { const pv = T[M.joints[0]?.C.b]; if (pv) { this.orb.tg.set(pv.p[0], Math.max(0.4, pv.p[1] - 0.3), pv.p[2]); this.orb.r = 2.6; } this.fitted = true; }
    this.draw();
  }
  resize() { const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.draw(); }
  draw() {
    const o = this.orb; this.cam.position.set(o.tg.x + o.r * Math.sin(o.ph) * Math.cos(o.th), o.tg.y + o.r * Math.cos(o.ph), o.tg.z + o.r * Math.sin(o.ph) * Math.sin(o.th));
    this.cam.lookAt(o.tg); this.r.render(this.scene, this.cam);
  }
}
