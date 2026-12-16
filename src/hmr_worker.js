/* 3D body (human mesh recovery) from one camera, in a worker -- build 309.
 *
 * InstantHMR (github.com/mohamdev/InstantHMR; weights under Meta's SAM License, the
 * `medium-commercial` model, trained only on images that allow commercial use) regresses the
 * Momentum Human Rig (MHR, Apache-2.0) from one person crop; `mhr-body.onnx` turns those parameters
 * into 70 3D keypoints and the 18,439-vertex mesh. Both graphs are downloaded once from Hugging Face
 * (momolesang/InstantHMR) and kept in this browser's Cache Storage.
 *
 * The pre-processing is the repo's own (instanthmr/inference.py, the network graph without the
 * kinematic fit): square crop of the person box x1.2, resized to image_size (metadata, 288),
 * ImageNet mean/std, CHW; cliff_cond = [atan((cx-W/2)/f), atan((cy-H/2)/f), size/f] with
 * f = 1.05 x image diagonal (no camera calibration). Outputs: joints_2d in [-1, 1] of the crop,
 * cam_trans, and the body graph's joints_3d / vertices in metres, camera axes x right, y down,
 * z forward, centred on the body (add cam_trans for camera space).
 *
 * Messages in:  {init: {base}}  ·  {frame: ImageBitmap, box: [x1,y1,x2,y2], mesh: bool, id}
 * Messages out: {status, p?} · {ready, ep, faces: Int32Array} · {result, id, f, j3: Float32Array(210),
 *               j2: Float32Array(140), v?: Float32Array} · {error}
 */
const ORT_VER = "1.22.0";
const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
const HF = "https://huggingface.co/momolesang/InstantHMR/resolve/main/";
const NET = "instanthmr-medium-commercial.onnx", BODY = "mhr-body.onnx";
const CACHE = "bioscout-hmr-v1";
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
const CROP_EXPAND = 1.2, FOCAL_DIAG = 1.05;

let ort = null, net = null, body = null, meta = {}, S = 288, cliffFocal = true, busy = false;
const post = (m, t) => self.postMessage(m, t || []);

/** An ONNX file's metadata_props (ModelProto field 14: key 1, value 2), read off the protobuf. */
function onnxMeta(buf) {
  const b = new Uint8Array(buf), td = new TextDecoder(), out = {};
  const varint = (p) => { let r = 0, s = 0, x; do { x = b[p.i++]; r += (x & 127) * 2 ** s; s += 7; } while (x & 128); return r; };
  const p = { i: 0 };
  while (p.i < b.length) {
    const tag = varint(p), f = Math.floor(tag / 8), wt = tag % 8;
    if (wt === 0) varint(p); else if (wt === 1) p.i += 8; else if (wt === 5) p.i += 4;
    else if (wt === 2) {
      const n = varint(p), s = p.i; p.i += n;
      if (f === 14) {
        const q = { i: s }, kv = {};
        while (q.i < s + n) { const t = varint(q), m = varint(q); kv[t >> 3] = td.decode(b.subarray(q.i, q.i + m)); q.i += m; }
        if (kv[1] !== undefined) out[kv[1]] = kv[2] || "";
      }
    } else break;
  }
  return out;
}

/** One file from Hugging Face, from this browser's cache after the first time; progress 0..1. */
async function getFile(name, onP) {
  const url = HF + name;
  let cache = null; try { cache = await caches.open(CACHE); } catch { /* no Cache Storage */ }
  const hit = cache && await cache.match(url);
  if (hit) return hit.arrayBuffer();
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const total = +r.headers.get("content-length") || 0, rd = r.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; if (total) onP(got / total); }
  const blob = new Blob(parts);
  if (cache) { try { await cache.put(url, new Response(blob)); } catch { /* storage full: next time it downloads again */ } }
  return blob.arrayBuffer();
}

async function init(base) {
  post({ status: "loading", p: 0 });
  ort = await import(`${ORT_BASE}ort.webgpu.min.mjs`);
  ort.env.wasm.wasmPaths = ORT_BASE;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  const [a, bb] = [await getFile(NET, (x) => post({ status: "loading", p: x * 0.85 })), await getFile(BODY, (x) => post({ status: "loading", p: 0.85 + x * 0.15 }))];
  meta = onnxMeta(a);
  S = +meta.image_size || 288; cliffFocal = (meta.cliff_focal || "true") === "true";
  if (+meta.crops) throw new Error("this graph has the kinematic fit built in; BioScout uses the network graph");
  const faces = new Int32Array(Uint8Array.from(atob(onnxMeta(bb).mesh_faces || ""), (c) => c.charCodeAt(0)).buffer);
  let ep = "webgpu";
  const make = async (buf) => {
    try { return await ort.InferenceSession.create(buf, { executionProviders: [ep === "webgpu" ? "webgpu" : "wasm", "wasm"], graphOptimizationLevel: "all" }); }
    catch (e) { if (ep !== "webgpu") throw e; ep = "wasm"; return ort.InferenceSession.create(buf, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }); }
  };
  try { if (!navigator.gpu || !(await navigator.gpu.requestAdapter())) ep = "wasm"; } catch { ep = "wasm"; }   // no WebGPU: WebAssembly on the CPU
  net = await make(a); body = await make(bb);
  // build 339: some graphs build on WebGPU but fail on the first frame (e.g. "ceil() in shape computation is not
  // yet supported for MaxPool"); keep the bytes so run() can rebuild both on WebAssembly and carry on
  bufs = { a, bb, ep };
  post({ ready: true, ep, faces }, [faces.buffer]);
  void base;
}

let bufs = null;
async function run(arg) {
  try { return await run1(arg); }
  catch (e) {
    if (!bufs || bufs.ep !== "webgpu") throw e;
    bufs.ep = "wasm";
    net = await ort.InferenceSession.create(bufs.a, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
    body = await ort.InferenceSession.create(bufs.bb, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
    post({ epChange: "wasm" });
    return run1(arg);
  }
}
async function run1({ frame, box, mesh, id }) {
  const W = frame.width, H = frame.height, f = FOCAL_DIAG * Math.hypot(W, H);
  const [x1, y1, x2, y2] = box, cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, size = Math.max(x2 - x1, y2 - y1);
  const cliff = cliffFocal ? [Math.atan((cx - W / 2) / f), Math.atan((cy - H / 2) / f), size / f] : [2 * cx / W - 1, 2 * cy / H - 1, size / Math.max(W, H)];
  const side = size * CROP_EXPAND, ix1 = Math.floor(cx - side / 2), iy1 = Math.floor(cy - side / 2);
  const sw = Math.ceil(cx - side / 2 + side) - ix1, sh = Math.ceil(cy - side / 2 + side) - iy1;
  const oc = new OffscreenCanvas(S, S), g = oc.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#000"; g.fillRect(0, 0, S, S);
  g.drawImage(frame, ix1, iy1, sw, sh, 0, 0, S, S);     // outside the frame stays black, as cv2's border
  frame.close();
  const px = g.getImageData(0, 0, S, S).data, n = S * S, img = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) img[c * n + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  const o = await net.run({ image: new ort.Tensor("float32", img, [1, 3, S, S]), cliff_cond: new ort.Tensor("float32", Float32Array.from(cliff), [1, 3]) });
  const bo = await body.run({ mhr_params: o.mhr_params, shape_params: o.shape_params }, mesh ? ["joints_3d", "vertices"] : ["joints_3d"]);
  const t = o.cam_trans.data, j3 = Float32Array.from(bo.joints_3d.data);
  for (let i = 0; i < j3.length; i += 3) { j3[i] += t[0]; j3[i + 1] += t[1]; j3[i + 2] += t[2]; }
  const jn = o.joints_2d.data, j2 = new Float32Array(jn.length);
  for (let i = 0; i < jn.length; i += 2) { j2[i] = (jn[i] + 1) * 0.5 * sw + ix1; j2[i + 1] = (jn[i + 1] + 1) * 0.5 * sh + iy1; }
  const msg = { result: true, id, f, w: W, h: H, j3, j2 }, tr = [j3.buffer, j2.buffer];
  if (mesh) { const v = Float32Array.from(bo.vertices.data); for (let i = 0; i < v.length; i += 3) { v[i] += t[0]; v[i + 1] += t[1]; v[i + 2] += t[2]; } msg.v = v; tr.push(v.buffer); }
  post(msg, tr);
}

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.init) { await init(m.init.base); return; }
    if (m.frame) {
      if (!net || busy) { m.frame.close(); post({ skipped: true, id: m.id }); return; }
      busy = true;
      try { await run(m); } finally { busy = false; }
    }
  } catch (err) { busy = false; post({ error: String((err && err.message) || err) }); }
};
