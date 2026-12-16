/* C3D viewer (build 356, Visualise in version 3): one .c3d opens as a 3D space like Mokka -- markers, force plates
 * with their ground reaction vectors, events -- with a play bar under the view and every input in a side panel on
 * the right quarter: file facts, markers (tick to show, click to highlight), force plates, events (click to jump),
 * analog channels (click to plot with the time cursor).
 *
 * mountC3dView(host, { buf, name, tr, esc, onClose }) -> { destroy } */
import * as THREE from "../assets/vendor/three.module.min.js";
import { readC3d } from "./proc_io.js";

export function mountC3dView(host, { buf, name, tr, esc, onClose }) {
  const ds = readC3d(buf, name), mk = ds.find((d) => d.meta && d.meta.markers), an = ds.find((d) => d.meta && d.meta.platesRaw);
  if (!mk) throw new Error(tr("c3v_noMarkers"));
  const labels = mk.meta.markers, nF = mk.time.length, fs = mk.fs || 100, events = mk.meta.events || [];
  const unitMm = /mm/i.test(Object.values(mk.units || {})[0] || "mm");
  const k = unitMm ? 0.001 : 1;
  const P = labels.map((lb, i) => [mk.cols[`${lb || "P" + (i + 1)} X`], mk.cols[`${lb || "P" + (i + 1)} Y`], mk.cols[`${lb || "P" + (i + 1)} Z`]]);
  // lab Z up -> three Y up (x stays, lab y -> -z)
  const v3 = (x, y, z) => [x * k, z * k, -y * k];
  const plates = (an && an.meta.platesRaw) || [], apf = an ? Math.max(1, Math.round(an.fs / fs)) : 1;
  const S = { fr: 0, play: false, on: new Set(labels.map((_, i) => i)), hi: -1, labels: false, grf: true, ch: null, raf: 0, last: 0 };

  host.innerHTML = `<div class="c3v">
    <div class="c3vMain"><div class="c3vStage"><canvas></canvas><div class="c3vTitle">${esc(name)}</div>
      <button type="button" class="ghost c3vReset" title="${esc(tr("c3v_reset"))}">⌖</button></div>
      <div class="c3vBar"><button type="button" class="c3vPlay">▶</button><input type="range" min="0" max="${nF - 1}" value="0" class="c3vSl">
        <span class="c3vT">0.000 s · 1/${nF}</span><select class="c3vSpeed">${[0.25, 0.5, 1, 2].map((x) => `<option value="${x}"${x === 1 ? " selected" : ""}>×${x}</option>`).join("")}</select></div>
      <div class="c3vPlot"></div></div>
    <aside class="c3vSide">
      <div class="c3vHead"><b>${esc(tr("c3v_title"))}</b><button type="button" class="ghost c3vClose">✕</button></div>
      <details open><summary>${esc(tr("c3v_info"))}</summary><table class="c3vInfo">
        <tr><td>${esc(tr("c3v_frames"))}</td><td>${nF}</td></tr><tr><td>${esc(tr("c3v_rate"))}</td><td>${fs} Hz</td></tr>
        <tr><td>${esc(tr("c3v_dur"))}</td><td>${(nF / fs).toFixed(2)} s</td></tr><tr><td>${esc(tr("c3v_markers"))}</td><td>${labels.length}</td></tr>
        <tr><td>${esc(tr("c3v_analog"))}</td><td>${an ? Object.keys(an.cols).length + " · " + an.fs + " Hz" : "—"}</td></tr>
        <tr><td>${esc(tr("c3v_plates"))}</td><td>${plates.length}</td></tr></table></details>
      <details open><summary>${esc(tr("c3v_markers"))} (${labels.length})</summary>
        <div class="c3vTools"><button type="button" class="linkBtn" data-mall="1">${esc(tr("px_all"))}</button> · <button type="button" class="linkBtn" data-mall="0">${esc(tr("px_noneBtn"))}</button>
          · <label><input type="checkbox" class="c3vLbl"> ${esc(tr("c3v_names"))}</label></div>
        <div class="c3vList">${labels.map((lb, i) => `<label data-mi="${i}"><input type="checkbox" checked data-mk="${i}"> ${esc(lb || "P" + (i + 1))}</label>`).join("")}</div></details>
      ${plates.length ? `<details open><summary>${esc(tr("c3v_plates"))} (${plates.length})</summary><label><input type="checkbox" class="c3vGrf" checked> ${esc(tr("c3v_grf"))}</label>
        <div class="c3vPlRead"></div></details>` : ""}
      ${events.length ? `<details open><summary>${esc(tr("c3v_events"))} (${events.length})</summary><div class="c3vList">${events.map((e, i) => `<button type="button" class="c3vEv" data-ev="${i}">${esc(e.context || "")} ${esc(e.label || "")} · ${e.t.toFixed(3)} s</button>`).join("")}</div></details>` : ""}
      ${an ? `<details><summary>${esc(tr("c3v_analog"))} (${Object.keys(an.cols).length})</summary><div class="c3vList">${Object.keys(an.cols).map((c) => `<button type="button" class="c3vCh" data-ch="${esc(c)}">${esc(c)}</button>`).join("")}</div></details>` : ""}
    </aside></div>`;
  const q = (s) => host.querySelector(s);

  /* ---- three.js scene ---- */
  const cv = q("canvas"), R = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); R.setClearColor(0x0b1716);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 1, 0.01, 200);
  scene.add(new THREE.AmbientLight(0xffffff, 0.9));
  // the floor where the markers are: bounding box of the whole trial
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of P) for (let f = 0; f < nF; f += Math.max(1, Math.floor(nF / 200))) { const a = v3(p[0][f], p[1][f], p[2][f]); a.forEach((x, j) => { if (Number.isFinite(x)) { lo[j] = Math.min(lo[j], x); hi[j] = Math.max(hi[j], x); } }); }
  const mid = lo.map((x, j) => Number.isFinite(x) ? (x + hi[j]) / 2 : 0), ext = Math.max(1, ...hi.map((x, j) => Number.isFinite(x) ? x - lo[j] : 0));
  const grid = new THREE.GridHelper(Math.ceil(ext * 3), Math.ceil(ext * 3) * 2, 0x2f6f67, 0x1d3a37); grid.position.set(mid[0], 0, mid[2]); scene.add(grid);
  const axes = new THREE.AxesHelper(0.5); scene.add(axes);
  const pg = new THREE.BufferGeometry(), pos = new Float32Array(labels.length * 3), col = new Float32Array(labels.length * 3);
  pg.setAttribute("position", new THREE.BufferAttribute(pos, 3)); pg.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.025, vertexColors: true })); scene.add(pts);
  for (const pl of plates) {          // plate outlines
    const c = pl.corners, g = new THREE.BufferGeometry().setFromPoints([0, 1, 2, 3, 0].map((j) => new THREE.Vector3(...v3(c[3 * j], c[3 * j + 1], 0))));
    scene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x8a8f99 })));
  }
  const arrows = plates.map(() => { const a = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 0.1, 0xf0c040, 0.05, 0.03); scene.add(a); return a; });
  const sign = plates.map((pl) => { const fz = pl.channels[2]; let s = 0; for (let i = 0; i < fz.length; i += 10) s += fz[i]; return s < 0 ? -1 : 1; });
  const orb = { th: Math.PI / 4, ph: 1.2, r: ext * 1.8, tg: new THREE.Vector3(mid[0], Math.max(0.5, mid[1]), mid[2]) };
  const reset = () => { Object.assign(orb, { th: Math.PI / 4, ph: 1.2, r: ext * 1.8 }); orb.tg.set(mid[0], Math.max(0.5, mid[1]), mid[2]); draw(); };
  const labelBox = document.createElement("div"); labelBox.className = "c3vLabels"; q(".c3vStage").appendChild(labelBox);

  function frame() {
    const f = S.fr;
    labels.forEach((_, i) => { const a = S.on.has(i) ? v3(P[i][0][f], P[i][1][f], P[i][2][f]) : [NaN, NaN, NaN];
      const ok = a.every(Number.isFinite); pos.set(ok ? a : [0, -999, 0], 3 * i);
      col.set(i === S.hi ? [1, 0.3, 0.3] : [0.35, 0.85, 0.75], 3 * i); });
    pg.attributes.position.needsUpdate = true; pg.attributes.color.needsUpdate = true;
    const reads = [];
    plates.forEach((pl, j) => {
      const s = f * apf, ch = pl.channels, F = [ch[0][s], ch[1][s], ch[2][s]].map((x) => x * sign[j]), fz = F[2];
      const show = S.grf && Math.abs(fz) > 10;
      arrows[j].visible = show;
      reads.push(`P${j + 1}: Fz ${(ch[2][s] * sign[j]).toFixed(0)} N`);
      if (!show) return;
      const c = pl.corners, cx = (c[0] + c[3] + c[6] + c[9]) / 4, cy = (c[1] + c[4] + c[7] + c[10]) / 4;
      const px = cx + (-ch[4][s] * sign[j]) / fz * 1000 * (unitMm ? 1 : 0.001), py = cy + (ch[3][s] * sign[j]) / fz * 1000 * (unitMm ? 1 : 0.001);
      const o = new THREE.Vector3(...v3(px, py, 0)), d = new THREE.Vector3(F[0], F[2], -F[1]), L = d.length();
      arrows[j].position.copy(o); arrows[j].setDirection(d.normalize()); arrows[j].setLength(Math.max(0.05, L / 1000), 0.05, 0.03);
    });
    if (q(".c3vPlRead")) q(".c3vPlRead").textContent = reads.join(" · ");
    q(".c3vT").textContent = `${(f / fs).toFixed(3)} s · ${f + 1}/${nF}`;
    q(".c3vSl").value = f;
    plotCursor(); draw();
  }
  function draw() {
    const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
    if (cv.width !== w * devicePixelRatio) { R.setPixelRatio(devicePixelRatio); R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    cam.position.set(orb.tg.x + orb.r * Math.sin(orb.ph) * Math.cos(orb.th), orb.tg.y + orb.r * Math.cos(orb.ph), orb.tg.z + orb.r * Math.sin(orb.ph) * Math.sin(orb.th));
    cam.lookAt(orb.tg); R.render(scene, cam);
    labelBox.innerHTML = "";
    if (S.labels || S.hi >= 0) labels.forEach((lb, i) => {
      if (!S.on.has(i) || (!S.labels && i !== S.hi)) return; const v = new THREE.Vector3(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]); if (v.y < -900) return;
      v.project(cam); const s = document.createElement("span"); s.textContent = lb; s.style.left = ((v.x + 1) / 2 * w) + "px"; s.style.top = ((1 - v.y) / 2 * h) + "px"; labelBox.appendChild(s); });
  }
  // orbit
  let drag = null;
  cv.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button === 2 }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener("pointermove", (e) => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.pan) { const s = orb.r * 0.0015, r = new THREE.Vector3().setFromMatrixColumn(cam.matrix, 0), u = new THREE.Vector3().setFromMatrixColumn(cam.matrix, 1); orb.tg.addScaledVector(r, -dx * s).addScaledVector(u, dy * s); }
    else { orb.th += dx * 0.008; orb.ph = Math.max(0.05, Math.min(Math.PI - 0.05, orb.ph - dy * 0.008)); }
    draw(); });
  cv.addEventListener("pointerup", () => { drag = null; });
  cv.addEventListener("contextmenu", (e) => e.preventDefault());
  cv.addEventListener("wheel", (e) => { e.preventDefault(); orb.r = Math.max(0.3, Math.min(100, orb.r * Math.exp(e.deltaY * 0.001))); draw(); }, { passive: false });
  // play
  const tick = (ts) => { if (!S.play) { S.raf = 0; return; } const dt = S.last ? (ts - S.last) / 1000 : 0; S.last = ts;
    S.acc = (S.acc || 0) + dt * fs * +q(".c3vSpeed").value; const st = Math.floor(S.acc); if (st) { S.acc -= st; S.fr = (S.fr + st) % nF; frame(); } S.raf = requestAnimationFrame(tick); };
  const play = (on) => { S.play = on; q(".c3vPlay").textContent = on ? "❚❚" : "▶"; if (on && !S.raf) { S.last = 0; S.raf = requestAnimationFrame(tick); } };
  q(".c3vPlay").onclick = () => play(!S.play);
  q(".c3vSl").oninput = (e) => { S.fr = +e.target.value; frame(); };
  q(".c3vReset").onclick = reset;
  q(".c3vClose").onclick = () => { destroy(); onClose && onClose(); };
  // side panel
  host.addEventListener("change", (e) => {
    if (e.target.dataset.mk != null) { const i = +e.target.dataset.mk; e.target.checked ? S.on.add(i) : S.on.delete(i); frame(); }
    if (e.target.classList.contains("c3vLbl")) { S.labels = e.target.checked; draw(); }
    if (e.target.classList.contains("c3vGrf")) { S.grf = e.target.checked; frame(); }
  });
  host.addEventListener("click", (e) => {
    const a = e.target.closest("[data-mall]"); if (a) { labels.forEach((_, i) => a.dataset.mall === "1" ? S.on.add(i) : S.on.delete(i)); host.querySelectorAll("[data-mk]").forEach((c) => { c.checked = a.dataset.mall === "1"; }); frame(); return; }
    const m = e.target.closest("[data-mi]"); if (m && e.target.tagName !== "INPUT") { S.hi = S.hi === +m.dataset.mi ? -1 : +m.dataset.mi; host.querySelectorAll("[data-mi]").forEach((x) => x.classList.toggle("on", +x.dataset.mi === S.hi)); frame(); return; }
    const ev = e.target.closest("[data-ev]"); if (ev) { play(false); S.fr = Math.max(0, Math.min(nF - 1, Math.round(events[+ev.dataset.ev].t * fs))); frame(); return; }
    const ch = e.target.closest("[data-ch]"); if (ch) { S.ch = S.ch === ch.dataset.ch ? null : ch.dataset.ch; host.querySelectorAll("[data-ch]").forEach((x) => x.classList.toggle("on", x.dataset.ch === S.ch)); plot(); return; }
    const pl = e.target.closest(".c3vPlot svg"); if (pl) { const r = pl.getBoundingClientRect(); S.fr = Math.max(0, Math.min(nF - 1, Math.round((e.clientX - r.left) / r.width * (nF - 1)))); play(false); frame(); }
  });
  // analog channel plot, with the time cursor; click it to jump
  function plot() {
    const box = q(".c3vPlot"); if (!S.ch || !an) { box.innerHTML = ""; return; }
    const y = an.cols[S.ch], W = 600, H = 120, n = y.length, step = Math.max(1, Math.floor(n / 1200));
    let mn = Infinity, mx = -Infinity; for (let i = 0; i < n; i += step) { if (y[i] < mn) mn = y[i]; if (y[i] > mx) mx = y[i]; } if (mx === mn) mx = mn + 1;
    let d = ""; for (let i = 0; i < n; i += step) d += (d ? "L" : "M") + (W * i / (n - 1)).toFixed(1) + " " + (H - 6 - (H - 12) * (y[i] - mn) / (mx - mn)).toFixed(1);
    box.innerHTML = `<div class="sub">${esc(S.ch)} · ${mn.toFixed(2)} … ${mx.toFixed(2)} ${esc((an.units || {})[S.ch] || "")}</div>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="width:100%;height:${H}px;cursor:crosshair"><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="1.2"/><line class="c3vCur" y1="0" y2="${H}" stroke="#e5484d"/></svg>`;
    plotCursor();
  }
  function plotCursor() { const l = host.querySelector(".c3vCur"); if (l) { const x = 600 * S.fr / Math.max(1, nF - 1); l.setAttribute("x1", x); l.setAttribute("x2", x); } }
  const ro = new ResizeObserver(() => draw()); ro.observe(cv);
  function destroy() { play(false); ro.disconnect(); R.dispose(); host.innerHTML = ""; }
  frame(); reset();
  return { destroy };
}
