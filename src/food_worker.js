/* Recognises food in a photo, on the device: OpenCLIP's picture network (8-bit, WebAssembly) turns a square of the photo
 * into 512 numbers, and foodlook.js compares them with the same numbers for each food's name. Everything is loaded from
 * this site (assets/vendor/food) and kept by the service worker; the photo goes nowhere.
 *
 * In:  {cmd:"start", id} · {cmd:"photo", id, bitmap} · {cmd:"spot", id, x, y}   (x, y as a share of the photo's sides)
 * Out: {load: 0..1} · {id, ready} · {id, on, maybe} · {id, spot: [names]} · {id?, error}
 */
import { squares, spotSquares, shares, judge, judgeSpot, NAMES } from "./foodlook.js";
const BASE = new URL("../assets/vendor/food/", import.meta.url).href, PARTS = 4, BYTES = 96074727;
const MEAN = [0.48145466, 0.4578275, 0.40821073], STD = [0.26862954, 0.26130258, 0.27577711], S = 224;
let ort = null, net = null, words = null, photo = null, starting = null;

async function file(name, onBytes) {
  const r = await fetch(BASE + name); if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const rd = r.body.getReader(), parts = [];
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); onBytes(value.length); }
  return parts;
}
async function start() {
  let got = 0; const tell = (n) => { got += n; self.postMessage({ load: Math.min(0.99, got / BYTES) }); };
  const all = []; for (let i = 0; i < PARTS; i++) all.push(...await file(`eye-${i}.bin`, tell));
  words = new Int8Array(await new Blob(await file("words.bin", () => {})).arrayBuffer());
  if (words.length !== NAMES.length * 512) throw new Error("the food list and its numbers do not match");
  ort = await import(BASE + "ort.wasm.min.mjs");
  ort.env.wasm.wasmPaths = BASE; ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  net = await ort.InferenceSession.create(new Uint8Array(await new Blob(all).arrayBuffer()), { executionProviders: ["wasm"], graphOptimizationLevel: "all" });
}
async function look([x, y, side]) {
  const c = new OffscreenCanvas(S, S), g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  if (side) g.drawImage(photo, x, y, side, side, 0, 0, S, S);
  else { const k = S / Math.max(photo.width, photo.height), w = photo.width * k, h = photo.height * k; g.fillStyle = "rgb(124,116,104)"; g.fillRect(0, 0, S, S); g.drawImage(photo, (S - w) / 2, (S - h) / 2, w, h); }
  const d = g.getImageData(0, 0, S, S).data, t = new Float32Array(3 * S * S);
  for (let i = 0; i < S * S; i++) for (let k = 0; k < 3; k++) t[k * S * S + i] = (d[i * 4 + k] / 255 - MEAN[k]) / STD[k];
  const out = await net.run({ x: new ort.Tensor("float32", t, [1, 3, S, S]) });
  return shares(out.e.data, words);
}
let queue = Promise.resolve();
self.onmessage = ({ data: m }) => {
  queue = queue.then(async () => {
    try {
      await (starting = starting || start().catch((e) => { starting = null; throw e; }));
      if (m.cmd === "start") { self.postMessage({ id: m.id, ready: true }); return; }
      if (m.cmd === "photo") { photo?.close?.(); photo = m.bitmap; }
      const sq = m.cmd === "photo" ? squares(photo.width, photo.height) : spotSquares(photo.width, photo.height, m.x * photo.width, m.y * photo.height), L = [];
      for (const q of sq) L.push(await look(q));
      self.postMessage(m.cmd === "photo" ? { id: m.id, ...judge(L) } : { id: m.id, spot: judgeSpot(L) });
    } catch (e) { self.postMessage({ id: m.id, error: String(e.message || e) }); }
  });
};
