/* 3D body on the live camera view (build 309): the 70 InstantHMR keypoints ("points") or the MHR mesh
 * ("mesh") over the picture, from src/hmr_worker.js. The person box comes from BioScout's own pose
 * landmarks (the repo's keypoint_box: their extent, padded, at a detector's tighter framing), so no
 * second detector runs. Frames go to the worker one at a time; while it is busy the newest frame waits
 * its turn and older ones are dropped, so the overlay lags a little behind the picture on slow devices. */
import * as THREE from "../assets/vendor/three.module.min.js";

// MHR70 keypoint order (instanthmr/skeleton.py) and its skeleton lines
const EDGES = [[0, 69], [69, 5], [69, 6], [5, 9], [6, 10], [9, 10], [5, 7], [7, 62], [6, 8], [8, 41],
  [9, 11], [11, 13], [13, 17], [10, 12], [12, 14], [14, 20], [13, 15], [14, 18]];
const BODY_PTS = [...Array(21).keys(), 41, 62, 63, 64, 65, 66, 67, 68, 69];
const DETECTOR_TO_GT_BOX = 1 / 0.866;

export function createHMR(stage, { onStatus = () => {} } = {}) {
  const pts = document.createElement("canvas"), gl = document.createElement("canvas");
  for (const c of [pts, gl]) { c.className = "overlay hmrLayer"; stage.appendChild(c); }
  const st = { worker: null, ready: false, faces: null, mode: "mesh", on: false, last: null, id: 0, pending: null, mirrored: true, ep: "" };
  let three = null;

  function worker() {
    if (st.worker) return st.worker;
    st.worker = new Worker(new URL("./hmr_worker.js", import.meta.url), { type: "module" });
    st.worker.onmessage = (e) => {
      const m = e.data;
      if (m.status) onStatus("loading", m.p || 0);
      else if (m.ready) { st.ready = true; st.faces = m.faces; st.ep = m.ep; onStatus("ready", m.ep); }
      else if (m.error) onStatus("error", m.error);
      else if (m.result) { st.last = m; paint(); }
      if (m.result || m.skipped || m.error) { st.busy = false; const p = st.pending; st.pending = null; if (p && st.on) { st.busy = true; send(p); } }
    };
    st.worker.onerror = (e) => onStatus("error", e.message || "worker");
    st.worker.postMessage({ init: { base: location.href } });
    return st.worker;
  }

  /** a detector-like person box from BioScout's pose landmarks (normalised x, y) */
  function boxOf(lm, w, h) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
    for (const p of lm || []) {
      if ((p.visibility ?? 1) < 0.3) continue;
      const x = p.x * w, y = p.y * h; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (n < 6) return null;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hx = (x1 - x0) * 0.65 / DETECTOR_TO_GT_BOX, hy = (y1 - y0) * 0.65 / DETECTOR_TO_GT_BOX;
    return [Math.max(0, cx - hx), Math.max(0, cy - hy), Math.min(w, cx + hx), Math.min(h, cy + hy)];
  }
  function send(job) { (job.video.videoWidth || job.video.width ? createImageBitmap(job.video) : Promise.reject(new Error("no frame"))).then((frame) => worker().postMessage({ frame, box: job.box, mesh: st.mode === "mesh", id: ++st.id }, [frame])).catch(() => { st.busy = false; }); }

  /** one camera frame: the landmarks of the person to follow (player 1) */
  function push(video, lm, mirrored, w = video.videoWidth, h = video.videoHeight) {
    st.mirrored = mirrored;                 // false where the page mirrors the overlay canvases itself (Live feedback)
    if (!st.on || !st.ready || !w) return;
    const box = boxOf(lm, w, h);
    if (!box) { st.last = null; paint(); return; }
    const job = { video, box };
    if (st.busy) { st.pending = job; return; }
    st.busy = true; send(job);
  }

  function paint() {
    const r = st.last, show = st.on && r;
    pts.style.display = show && st.mode === "points" ? "" : "none";
    gl.style.display = show && st.mode === "mesh" && r && r.v ? "" : "none";
    if (!show) return;
    if (st.mode === "points") drawPoints(r); else if (r.v) drawMesh(r);
  }
  const proj = (r, i) => { const x = r.j3[3 * i], y = r.j3[3 * i + 1], z = Math.max(0.05, r.j3[3 * i + 2]); let u = r.f * x / z + r.w / 2; if (st.mirrored) u = r.w - u; return [u, r.f * y / z + r.h / 2]; };
  function drawPoints(r) {
    if (pts.width !== r.w) { pts.width = r.w; pts.height = r.h; }
    const g = pts.getContext("2d"); g.clearRect(0, 0, r.w, r.h);
    g.lineWidth = Math.max(2, r.w / 240); g.strokeStyle = "rgba(255,170,60,.95)";
    for (const [a, b] of EDGES) { const p = proj(r, a), q = proj(r, b); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); }
    g.fillStyle = "#ffd48a";
    for (const i of BODY_PTS) { const p = proj(r, i); g.beginPath(); g.arc(p[0], p[1], Math.max(2.5, r.w / 300), 0, 7); g.fill(); }
  }
  function drawMesh(r) {
    if (!three) {
      const ren = new THREE.WebGLRenderer({ canvas: gl, alpha: true, antialias: true }); ren.setClearColor(0x000000, 0);
      const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, 1, 0.05, 60);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.4)); const dl = new THREE.DirectionalLight(0xffffff, 1.1); dl.position.set(0.5, 1, 1); scene.add(dl);
      const geo = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(r.v.length), 3);
      geo.setAttribute("position", pos); geo.setIndex(new THREE.BufferAttribute(new Uint32Array(st.faces), 1));
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x8fd6cb, roughness: 0.55, metalness: 0.05, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
      scene.add(mesh); three = { ren, scene, cam, geo, pos };
    }
    const { ren, scene, cam, geo, pos } = three;
    if (gl.width !== r.w || gl.height !== r.h) ren.setSize(r.w, r.h, false);
    cam.fov = 2 * Math.atan(r.h / 2 / r.f) * 180 / Math.PI; cam.aspect = r.w / r.h; cam.updateProjectionMatrix();
    const a = pos.array, v = r.v;                     // camera axes (x right, y down, z forward) -> three.js (y up, z back)
    for (let i = 0; i < v.length; i += 3) { a[i] = v[i]; a[i + 1] = -v[i + 1]; a[i + 2] = -v[i + 2]; }
    pos.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
    gl.style.transform = st.mirrored ? "scaleX(-1)" : "";
    ren.render(scene, cam);
  }

  return {
    setOn(on) { st.on = !!on; if (on) worker(); else { st.last = null; st.busy = false; st.pending = null; } paint(); },
    setMode(m) { st.mode = m === "points" ? "points" : "mesh"; st.last = null; paint(); },
    push,
    get ready() { return st.ready; },
    /** the latest 3D keypoints (camera frame, metres) with their names' order = MHR70 */
    latest: () => st.last,
  };
}
