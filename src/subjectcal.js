/* Subject calibration in Record (build 313, version 3): the participant's segment lengths from a short
 * video or a few seconds of live camera, standing still facing the camera (bodyscale.js: MediaPipe world
 * landmarks, one size factor anchored to the body height so the proportions stay the person's own), and the
 * generic OpenSim model scaled to them body by body (each body's meshes, joint offsets, markers and muscle
 * points times its factor -- OpenSim's per-body scaling, with one factor per body).
 *
 *   modelLengths(model)        the generic model's thigh / shank / upper arm / forearm / hips / shoulders (m)
 *   bodyFactors(model, seg)    {body: factor} from measured / model lengths
 *   scaleModel(model, f)       the parsed model (osim3d.parseOsim3d) scaled in place
 *   mountSubjectCal(host, o)   the card's contents
 */
import { measure, summarise, SEGS } from "./bodyscale.js";

const KEY = "bioscout.subjcal.v1";
const len = (p) => Math.hypot(p[0], p[1], p[2]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const isBody = (b, re) => re.test(String(b).toLowerCase());
const RULES = [                                      // body name -> segment it takes its factor from
  [/^femur|thigh/, "thigh"], [/^tibia|shank|patella|fibula/, "shank"],
  [/^humerus|upperarm/, "upperarm"], [/^ulna|^radius|forearm/, "forearm"], [/^pelvis/, "hips"],
];

/** The generic model's segment lengths, from its joint centres: knee in the femur, ankle in the tibia, etc. */
export function modelLengths(model) {
  const out = {}, J = model.joints || [];
  const childOn = (re) => J.filter((j) => isBody(j.P.b, re) && !isBody(j.C.b, re));
  const pick = (re, seg) => {
    const v = childOn(re).map((j) => len(sub(j.P.p, ownOrigin(j.P.b)))).filter((x) => x > 0.05 && x < 0.8);
    if (v.length) out[seg] = v.reduce((a, b) => a + b, 0) / v.length;
  };
  // the body's own origin is its joint with its parent: offsets are measured from it
  const ownOrigin = () => [0, 0, 0];
  pick(/^femur/, "thigh"); pick(/^tibia/, "shank"); pick(/^humerus/, "upperarm"); pick(/^ulna|^radius/, "forearm");
  const hips = J.filter((j) => isBody(j.P.b, /^pelvis/) && isBody(j.C.b, /^femur/));
  if (hips.length === 2) out.hips = len(sub(hips[0].P.p, hips[1].P.p));
  const sh = J.filter((j) => isBody(j.C.b, /^humerus/) || isBody(j.C.b, /^scapula|^clavicle/)).filter((j) => /_r$/.test(j.C.b) || /_l$/.test(j.C.b));
  const shR = sh.find((j) => /humerus_r$/.test(j.C.b)), shL = sh.find((j) => /humerus_l$/.test(j.C.b));
  if (shR && shL && shR.P.b === shL.P.b) out.shoulders = len(sub(shR.P.p, shL.P.p));
  return out;
}

/** One factor per body: its segment's measured / model length; everything else (trunk, head, feet, hands)
 *  the overall size factor, the median of the leg factors. */
export function bodyFactors(model, seg) {
  const L = modelLengths(model), f = {};
  for (const k of Object.keys(L)) if (seg[k] > 0) f[k] = seg[k] / L[k];
  const legs = ["thigh", "shank"].map((k) => f[k]).filter(Number.isFinite);
  const size = legs.length ? legs.reduce((a, b) => a + b, 0) / legs.length : 1;
  const out = {};
  for (const b of model.bodies) {
    if (b === "ground") continue;
    const r = RULES.find(([re]) => isBody(b, re));
    out[b] = r && Number.isFinite(f[r[1]]) ? f[r[1]] : size;
  }
  return { body: out, seg: f, size, model: L };
}

/** Scale the parsed model in place, one uniform factor per body. */
export function scaleModel(model, factors) {
  const s = (b) => factors[b] || 1, mul = (p, k) => [p[0] * k, p[1] * k, p[2] * k];
  for (const j of model.joints) { j.P.p = mul(j.P.p, s(j.P.b)); j.C.p = mul(j.C.p, s(j.C.b)); }
  for (const m of model.meshes) { const k = s(m.b); m.p = mul(m.p, k); m.scale = mul(m.scale, k); }
  for (const mk of model.markers) mk.loc = mul(mk.loc, s(mk.b));
  for (const mu of model.muscles) for (const p of mu.pts) if (p.loc) p.loc = mul(p.loc, s(p.b));
  return model;
}

/** one camera frame of world landmarks -> segment lengths (for the live capture) */
export const measureFrame = (w) => measure(w);

export const loadCal = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
const saveCal = (c) => { try { if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY); } catch { /* private mode */ } };

/**
 * o: { t, esc, height(), landmarker(), cameraOn(), startCamera(), live: {frames|null} (filled by the camera loop),
 *      onChange(cal|null) }
 */
export function mountSubjectCal(host, o) {
  const { t, esc } = o;
  /* build 340: any task can calibrate -- the segment lengths are the median over many frames of MediaPipe's
   * 3-D world landmarks, which a moving limb does not shorten the way a 2-D projection would. A movement
   * takes longer (up to 20 s of video, 10 s live) so every segment is seen often enough. */
  const TASKS = [["stand", t("sc_tStand")], ["squat", t("sc_tSquat")], ["walk", t("sc_tWalk")], ["run", t("sc_tRun")], ["jump", t("sc_tJump")], ["neck", t("sc_tNeck")], ["other", t("sc_tOther")]];
  host.innerHTML = `<label class="scTask"><span>${t("sc_task")}</span><select data-sctask>${TASKS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select></label>
    <div class="anBtns" style="display:flex;gap:8px;flex-wrap:wrap">
      <button type="button" class="ghost scBtn" data-scpick>${t("sc_fromVideo")}</button><input type="file" accept="video/*" data-scfile hidden>
      <button type="button" class="ghost scBtn" data-sclive>${t("sc_live")}</button>
      <button type="button" class="ghost scBtn" data-scclear>${t("sc_clear")}</button></div>
    <p class="scState" data-scstate></p>
    <div class="sbar hidden" data-scbar style="margin-top:8px"><span data-scfill></span></div>
    <p class="status" data-scmsg style="margin:8px 0 0"></p>
    <div data-sctbl></div>`;
  const q = (s) => host.querySelector(s), msg = (s) => { q("[data-scmsg]").textContent = s || ""; };
  const bar = (x) => { const b = q("[data-scbar]"); b.classList.toggle("hidden", x == null); if (x != null) q("[data-scfill]").style.width = Math.round(x * 100) + "%"; };
  let cal = loadCal();
  const task = () => q("[data-sctask]").value, moving = () => task() !== "stand";
  if (cal && cal.task) q("[data-sctask]").value = cal.task;

  const paint = () => {
    q("[data-scclear]").disabled = !cal;
    q("[data-scstate]").innerHTML = `<i class="scDot ${cal ? "ok" : "no"}"></i>${esc(t(cal ? "sc_ok" : "sc_none"))}`;
    q("[data-sclive]").textContent = t(moving() ? "sc_liveMove" : "sc_live");
    if (!cal) { q("[data-sctbl]").innerHTML = ""; return; }
    const gen = (k) => SEGS[k].frac * cal.heightM, keys = Object.keys(SEGS);
    q("[data-sctbl]").innerHTML = `<p class="note" style="margin:6px 0 4px">${esc(t("sc_made", { date: (cal.made || "").slice(0, 16).replace("T", " "), src: t(cal.src === "live" ? "sc_srcLive" : "sc_srcVideo"), n: cal.frames, h: cal.heightM.toFixed(2) }))}</p>
      <table class="anTbl" style="font-size:13px"><thead><tr><th></th>${keys.map((k) => `<th>${esc(t("bfb_seg_" + k))}</th>`).join("")}</tr></thead><tbody>
      <tr><td>${t("sc_person")}</td>${keys.map((k) => `<td><b>${(cal.seg[k] * 100).toFixed(1)}</b></td>`).join("")}</tr>
      <tr><td class="sub">${t("sc_generic")}</td>${keys.map((k) => `<td class="sub">${(gen(k) * 100).toFixed(1)}</td>`).join("")}</tr>
      <tr><td class="sub">${t("sc_spread")}</td>${keys.map((k) => `<td class="sub">${Number.isFinite(cal.spread[k]) ? "±" + (cal.spread[k] * (cal.sizeFactor || 1) * 50).toFixed(1) : "–"}</td>`).join("")}</tr>
      </tbody></table><p class="note" style="margin:4px 0 0">${t("sc_units")}</p>`;
  };
  const finish = (frames, src) => {
    bar(null);
    if (frames.length < 15) { msg(t("sc_few", { n: frames.length })); return; }
    const p = summarise(frames, o.height());
    cal = { ...p, src, frames: frames.length, task: task() };
    saveCal(cal); paint(); msg(t("sc_done")); o.onChange(cal);
  };

  q("[data-scpick]").onclick = () => q("[data-scfile]").click();
  q("[data-scfile]").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    const lm = o.landmarker(); if (!lm) { msg(t("sc_noEngine")); return; }
    if (o.cameraOn()) { msg(t("sc_closeCam")); return; }
    const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(f);
    try {
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error(t("sc_badVideo"))); });
      // build 342: crop to the person first (or keep the whole frame), as for an analysed video
      await new Promise((r) => { const to = setTimeout(r, 1500); v.onseeked = () => { clearTimeout(to); r(); }; v.currentTime = 0.05; });
      const z = o.pickCrop ? await o.pickCrop(v) : null;
      const W = v.videoWidth, H = v.videoHeight, cr = z ? { x: z.x * W, y: z.y * H, w: z.w * W, h: z.h * H } : null;
      let cv = null, cx = null;
      if (cr && cr.w > 8 && cr.h > 8) { const up = Math.max(1, 512 / Math.max(cr.w, cr.h)); cv = document.createElement("canvas"); cv.width = Math.round(cr.w * up); cv.height = Math.round(cr.h * up); cx = cv.getContext("2d"); }
      const dur = Math.min(v.duration || 0, moving() ? 20 : 8), step = 1 / 15, frames = [];
      let ts = performance.now();
      // build 344: a seek that never lands (near the end, some phone decoders) must not hang the calibration
      const seek = (x) => new Promise((r) => { const to = setTimeout(r, 1500); v.onseeked = () => { clearTimeout(to); r(); }; v.currentTime = x; });
      const end = Math.max(0.1, (v.duration || dur) - 0.15);
      for (let x = 0.05; x < Math.min(dur, end); x += step) {
        await seek(x);
        ts = Math.max(ts + 1, performance.now());
        if (cv) cx.drawImage(v, cr.x, cr.y, cr.w, cr.h, 0, 0, cv.width, cv.height);
        const r = lm.detectForVideo(cv || v, ts), w = r.worldLandmarks && r.worldLandmarks[0];
        if (w) { const m = measure(w); if (Object.keys(m).length >= 3) frames.push(m); }
        bar(x / dur);
      }
      finish(frames, "video");
    } catch (err) { bar(null); msg(String(err.message || err)); }
    finally { URL.revokeObjectURL(v.src); }
  };
  q("[data-sclive]").onclick = async () => {
    if (!o.cameraOn()) { msg(t("sc_starting")); await o.startCamera(); if (!o.cameraOn()) { msg(t("sc_noCam")); return; } }
    o.live.frames = []; const T = moving() ? 10000 : 5000, t0 = performance.now();
    msg(t(moving() ? "sc_holdMove" : "sc_hold"));
    const tick = () => {
      const el = performance.now() - t0; bar(Math.min(1, el / T));
      if (el < T) { requestAnimationFrame(tick); return; }
      const fr = o.live.frames || []; o.live.frames = null; finish(fr, "live");
    };
    tick();
  };
  q("[data-scclear]").onclick = () => { cal = null; saveCal(null); paint(); msg(""); o.onChange(null); };
  q("[data-sctask]").onchange = () => paint();
  paint();
  return { get: () => cal };
}
