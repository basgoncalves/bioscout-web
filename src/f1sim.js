/* F1 racing simulator for the Physics playground (build 333).
 *
 * A point-mass lap-time simulation on the real circuit layouts of the F1 calendar (data/f1_circuits.json,
 * from bacinger/f1-circuits, MIT). The track is resampled every 5 m and its curvature taken from the smoothed
 * centre line. Each point's cornering limit comes from a friction circle that grows with downforce:
 *   m v^2 k = mu (m g + 1/2 rho ClA v^2)   ->   v^2 = mu g / (k - mu rho ClA / 2m)
 * then a forward pass (engine power, traction, drag) and a backward pass (braking on the same friction circle)
 * give the fastest speed the car can hold everywhere; time follows from distance / speed. The car is then
 * driven round in (scaled) real time with a dashboard: speed, gear, rpm, throttle, brake, g-forces, lap times.
 *
 * initF1({ host, tr }) -> { show, hide, draw } */
const RHO = 1.2, G = 9.81, DS = 5;
const GEARS = [0, 85, 120, 155, 190, 228, 265, 300, 345];     // top speed per gear, km/h (8 gears)
const RPM_MAX = 12500, RPM_SHIFT = 11800;

export function initF1({ host, tr }) {
  let data = null, trk = null, raf = 0, last = 0, running = false;
  const P = { circuit: "", power: 750, mass: 800, cla: 4.5, cda: 1.1, mu: 1.8, mult: 1 };
  const S = { t: 0, lap: 1, lapT: 0, last: null, best: null, sec: [], secLast: [], idx: 0, trail: [] };
  const $ = (s) => host.querySelector(s);

  host.innerHTML = `<div class="f1Wrap">
    <div class="f1Left">
      <div class="f1Bar"><select data-f1circ aria-label="${tr("f1_circuit")}"></select>
        <button type="button" data-f1play>${tr("ph_play")}</button><button type="button" class="ghost" data-f1reset>${tr("ph_reset")}</button>
        <select data-f1mult aria-label="${tr("f1_speedUp")}">${[1, 2, 5, 10, 20].map((m) => `<option value="${m}">×${m}</option>`).join("")}</select></div>
      <canvas class="f1Cv" aria-label="${tr("f1_track")}"></canvas>
      <canvas class="f1Trace" aria-label="${tr("f1_trace")}"></canvas>
      <details class="f1Car"><summary>${tr("f1_car")}</summary><div class="phCtl f1Ctl"></div></details>
      <p class="note">${tr("f1_note")}</p>
    </div>
    <aside class="f1Dash" aria-live="off"></aside>
  </div>`;

  const SL = [["power", 300, 1100, 10, "kW", "f1_power"], ["mass", 600, 1100, 5, "kg", "f1_mass"], ["cla", 0, 6, 0.1, "m²", "f1_cla"],
    ["cda", 0.6, 2, 0.05, "m²", "f1_cda"], ["mu", 0.8, 2.2, 0.05, "", "f1_mu"]];
  function ctlHTML() {
    $(".f1Ctl").innerHTML = SL.map(([k, mn, mx, st, u, lab]) => `<div class="phSl"><span>${tr(lab)} <b data-f1v="${k}">${P[k]}</b> ${u}</span><input type="range" min="${mn}" max="${mx}" step="${st}" value="${P[k]}" data-f1k="${k}"></div>`).join("");
  }

  /* ---- the track: resample, smooth, curvature, speed profile ---- */
  function build(c) {
    const raw = c.pts, n0 = raw.length, cum = [0];
    for (let i = 1; i <= n0; i++) cum.push(cum[i - 1] + Math.hypot(raw[i % n0][0] - raw[i - 1][0], raw[i % n0][1] - raw[i - 1][1]));
    const L = cum[n0], n = Math.max(50, Math.round(L / DS)), ds = L / n;
    let x = new Float64Array(n), y = new Float64Array(n);
    for (let i = 0, j = 0; i < n; i++) {
      const s = i * ds; while (cum[j + 1] < s) j++;
      const f = (s - cum[j]) / ((cum[j + 1] - cum[j]) || 1), a = raw[j], b = raw[(j + 1) % n0];
      x[i] = a[0] + f * (b[0] - a[0]); y[i] = a[1] + f * (b[1] - a[1]);
    }
    for (let pass = 0; pass < 6; pass++) {            // smooth the centre line (the source is a polyline)
      const nx = new Float64Array(n), ny = new Float64Array(n);
      for (let i = 0; i < n; i++) { const p = (i - 1 + n) % n, q = (i + 1) % n; nx[i] = (x[p] + 2 * x[i] + x[q]) / 4; ny[i] = (y[p] + 2 * y[i] + y[q]) / 4; }
      x = nx; y = ny;
    }
    const k = new Float64Array(n), h = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const p = (i - 2 + n) % n, q = (i + 2) % n;
      const ax = x[i] - x[p], ay = y[i] - y[p], bx = x[q] - x[i], by = y[q] - y[i];
      const cr = ax * by - ay * bx, la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), lc = Math.hypot(x[q] - x[p], y[q] - y[p]);
      k[i] = la && lb && lc ? 2 * cr / (la * lb * lc) : 0;     // signed curvature, 1/m
      h[i] = Math.atan2(y[q] - y[p], x[q] - x[p]);
    }
    return { c, n, ds, L, x, y, k, h };
  }
  function profile() {
    const { n, ds, k } = trk, m = P.mass, kd = RHO * P.cla / (2 * m), kD = RHO * P.cda / (2 * m), vmax = 360 / 3.6;
    const vc = new Float64Array(n);
    for (let i = 0; i < n; i++) { const kk = Math.abs(k[i]), den = kk - P.mu * kd; vc[i] = den <= 1e-6 ? vmax : Math.min(vmax, Math.sqrt(P.mu * G / den)); }
    const grip = (v, i) => {   // longitudinal grip left after cornering, m/s^2
      const tot = P.mu * (G + kd * v * v), lat = v * v * Math.abs(k[i]);
      return Math.sqrt(Math.max(0, tot * tot - lat * lat));
    };
    const v = Float64Array.from(vc), i0 = vc.indexOf(Math.min(...vc));
    for (let lap = 0; lap < 2; lap++) for (let s = 0; s < n; s++) {            // forward: accelerate
      const i = (i0 + s) % n, j = (i + 1) % n, vi = Math.max(v[i], 5);
      const a = Math.min(P.power * 1000 / (m * vi), grip(vi, i)) - kD * vi * vi;
      v[j] = Math.min(v[j], Math.sqrt(Math.max(0, vi * vi + 2 * a * ds)));
    }
    for (let lap = 0; lap < 2; lap++) for (let s = 0; s < n; s++) {            // backward: brake
      const i = (i0 - s + 2 * n) % n, j = (i - 1 + n) % n, vi = v[i];
      const a = grip(vi, i) + kD * vi * vi;
      v[j] = Math.min(v[j], Math.sqrt(vi * vi + 2 * a * ds));
    }
    const t = new Float64Array(n + 1), ax = new Float64Array(n);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; t[i + 1] = t[i] + 2 * ds / (v[i] + v[j]); ax[i] = (v[j] * v[j] - v[i] * v[i]) / (2 * ds); }
    Object.assign(trk, { v, t, ax, lapTime: t[n] });
  }

  /* ---- drawing ---- */
  function fit(cv) {
    const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
    const g = cv.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); return [g, r.width, r.height];
  }
  const css = (n, f) => getComputedStyle(host).getPropertyValue(n).trim() || f;
  function speedCol(v) { const f = Math.max(0, Math.min(1, (v * 3.6 - 60) / 280)); return `hsl(${(1 - f) * 220}, 80%, 55%)`; }
  function draw() {
    if (!trk) return;
    const [g, W, H] = fit($(".f1Cv"));
    g.clearRect(0, 0, W, H);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < trk.n; i++) { x0 = Math.min(x0, trk.x[i]); x1 = Math.max(x1, trk.x[i]); y0 = Math.min(y0, trk.y[i]); y1 = Math.max(y1, trk.y[i]); }
    const sc = Math.min((W - 30) / (x1 - x0), (H - 30) / (y1 - y0)), ox = (W - sc * (x1 + x0)) / 2, oy = (H - sc * (y1 + y0)) / 2;
    const X = (i) => ox + sc * trk.x[i], Y = (i) => oy + sc * trk.y[i];
    g.lineCap = "round"; g.lineJoin = "round";
    g.strokeStyle = "rgba(128,128,128,.35)"; g.lineWidth = Math.max(6, 14 * sc); g.beginPath();
    for (let i = 0; i <= trk.n; i++) { const j = i % trk.n; i ? g.lineTo(X(j), Y(j)) : g.moveTo(X(j), Y(j)); } g.stroke();
    g.lineWidth = 3;
    for (let i = 0; i < trk.n; i++) { const j = (i + 1) % trk.n; g.strokeStyle = speedCol(trk.v[i]); g.beginPath(); g.moveTo(X(i), Y(i)); g.lineTo(X(j), Y(j)); g.stroke(); }
    // start/finish and sector marks
    for (const [f, lab] of [[0, "S/F"], [1 / 3, "S2"], [2 / 3, "S3"]]) {
      const i = Math.floor(f * trk.n), a = trk.h[i] + Math.PI / 2, r = 10;
      g.strokeStyle = css("--text", "#ddd"); g.lineWidth = 2; g.beginPath(); g.moveTo(X(i) - r * Math.cos(a), Y(i) - r * Math.sin(a)); g.lineTo(X(i) + r * Math.cos(a), Y(i) + r * Math.sin(a)); g.stroke();
      g.fillStyle = css("--muted", "#999"); g.font = "11px system-ui"; g.fillText(lab, X(i) + 12, Y(i) - 6);
    }
    // the car
    const i = S.idx, a = trk.h[i];
    g.save(); g.translate(X(i), Y(i)); g.rotate(a);
    g.fillStyle = "#e10600"; g.beginPath(); g.moveTo(9, 0); g.lineTo(-7, -4.5); g.lineTo(-5, 0); g.lineTo(-7, 4.5); g.closePath(); g.fill();
    g.restore();
    g.fillStyle = css("--text", "#ddd"); g.font = "600 13px system-ui"; g.fillText(`${trk.c.name} · ${trk.c.loc}`, 10, 18);
    g.font = "11px system-ui"; g.fillStyle = css("--muted", "#999"); g.fillText(`${(trk.L / 1000).toFixed(3)} km`, 10, 34);
    drawTrace(); dash();
  }
  function drawTrace() {
    const [g, W, H] = fit($(".f1Trace")); g.clearRect(0, 0, W, H);
    const pl = 34, pb = 16, vmax = 360;
    g.strokeStyle = "rgba(128,128,128,.2)"; g.fillStyle = css("--muted", "#999"); g.font = "10px system-ui";
    for (const s of [100, 200, 300]) { const y = H - pb - (H - pb - 6) * s / vmax; g.beginPath(); g.moveTo(pl, y); g.lineTo(W, y); g.stroke(); g.fillText(s, 4, y + 3); }
    g.strokeStyle = css("--accent", "#4aa89a"); g.lineWidth = 1.5; g.beginPath();
    for (let i = 0; i < trk.n; i++) { const x = pl + (W - pl) * i / trk.n, y = H - pb - (H - pb - 6) * trk.v[i] * 3.6 / vmax; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    const cx = pl + (W - pl) * S.idx / trk.n; g.strokeStyle = "#e10600"; g.beginPath(); g.moveTo(cx, 4); g.lineTo(cx, H - pb); g.stroke();
    g.fillText(tr("f1_traceLab"), pl, H - 3);
  }
  const fmt = (s) => s == null ? "—" : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0")}`;
  function dash() {
    const i = S.idx, v = trk.v[i], kmh = v * 3.6;
    let gear = 1; while (gear < 8 && kmh > GEARS[gear] * 0.97) gear++;
    const lo = GEARS[gear - 1] * 0.7, rpm = Math.round(Math.min(RPM_MAX, 6500 + (RPM_SHIFT - 6500) * Math.max(0, (kmh - lo)) / Math.max(1, GEARS[gear] - lo)));
    const ax = trk.ax[i], m = P.mass, kD = RHO * P.cda / (2 * m);
    const thr = ax > -kD * v * v + 0.3 ? Math.min(100, Math.round(100 * (ax + kD * v * v) / (P.power * 1000 / (m * Math.max(v, 5))))) : 0;
    const brk = ax < -kD * v * v - 0.3 ? Math.min(100, Math.round(100 * -ax / (P.mu * (G + RHO * P.cla / (2 * m) * v * v)))) : 0;
    const latG = v * v * trk.k[i] / G, lonG = ax / G, sec = Math.min(3, 1 + Math.floor(3 * i / trk.n));
    const bar = (p, col) => `<span class="f1Meter"><i style="width:${p}%;background:${col}"></i></span>`;
    const gx = 50 + Math.max(-1, Math.min(1, latG / 6)) * 42, gy = 50 - Math.max(-1, Math.min(1, lonG / 6)) * 42;
    $(".f1Dash").innerHTML = `
      <div class="f1Big"><b>${Math.round(kmh)}</b><span>km/h</span></div>
      <div class="f1Row"><div class="f1Gear"><b>${gear}</b><span>${tr("f1_gear")}</span></div>
        <div class="f1Rpm"><span class="sub">${tr("f1_rpm")} ${rpm.toLocaleString()}</span>${bar(100 * rpm / RPM_MAX, rpm > RPM_SHIFT - 300 ? "#e10600" : "var(--accent)")}</div></div>
      <div class="f1Pedal"><span>${tr("f1_throttle")}</span>${bar(thr, "#2e9a52")}<b>${thr}%</b></div>
      <div class="f1Pedal"><span>${tr("f1_brake")}</span>${bar(brk, "#e10600")}<b>${brk}%</b></div>
      <div class="f1Row"><svg class="f1G" viewBox="0 0 100 100" aria-label="g-g"><circle cx="50" cy="50" r="42" fill="none" stroke="currentColor" opacity=".25"/><circle cx="50" cy="50" r="21" fill="none" stroke="currentColor" opacity=".15"/>
          <line x1="8" y1="50" x2="92" y2="50" stroke="currentColor" opacity=".15"/><line x1="50" y1="8" x2="50" y2="92" stroke="currentColor" opacity=".15"/><circle cx="${gx}" cy="${gy}" r="5" fill="#e10600"/></svg>
        <div class="f1Gs"><span>${tr("f1_latG")} <b>${Math.abs(latG).toFixed(1)} g</b></span><span>${tr(lonG >= 0 ? "f1_accG" : "f1_brkG")} <b>${Math.abs(lonG).toFixed(1)} g</b></span><span class="sub">${tr("f1_gScale")}</span></div></div>
      <table class="f1Laps"><tr><td>${tr("f1_lap")}</td><td><b>${S.lap}</b></td></tr>
        <tr><td>${tr("f1_lapTime")}</td><td><b>${fmt(S.lapT)}</b></td></tr>
        <tr><td>${tr("f1_lastLap")}</td><td>${fmt(S.last)}</td></tr>
        <tr><td>${tr("f1_bestLap")}</td><td>${fmt(S.best)}</td></tr>
        <tr><td>${tr("f1_sector")}</td><td>S${sec} ${S.secLast.length ? "· " + S.secLast.map((x) => x.toFixed(3)).join(" / ") : ""}</td></tr>
        <tr><td>${tr("f1_dist")}</td><td>${(i * trk.ds / 1000).toFixed(2)} / ${(trk.L / 1000).toFixed(2)} km</td></tr>
        <tr><td>${tr("f1_simLap")}</td><td>${fmt(trk.lapTime)}</td></tr>
        <tr><td>${tr("f1_top")}</td><td>${Math.round(Math.max(...trk.v) * 3.6)} km/h</td></tr></table>`;
  }

  /* ---- running ---- */
  function placeAt(lapT) {
    const t = trk.t; let lo = 0, hi = trk.n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < lapT) lo = m + 1; else hi = m; }
    S.idx = Math.max(0, Math.min(trk.n - 1, lo - 1));
  }
  function reset() { Object.assign(S, { t: 0, lap: 1, lapT: 0, last: null, best: null, sec: [], secLast: [], idx: 0 }); draw(); }
  function tick(ts) {
    if (!running) { raf = 0; return; }
    const dt = last ? Math.min(0.1, (ts - last) / 1000) * P.mult : 0; last = ts;
    S.lapT += dt;
    const secB = [trk.t[Math.floor(trk.n / 3)], trk.t[Math.floor(2 * trk.n / 3)]];
    for (let s = 0; s < 2; s++) if (S.sec.length === s && S.lapT >= secB[s]) S.sec.push(secB[s] - (s ? secB[0] : 0));
    if (S.lapT >= trk.lapTime) {
      S.lapT -= trk.lapTime; S.lap++; S.last = trk.lapTime; S.best = S.best == null ? S.last : Math.min(S.best, S.last);
      S.secLast = [...S.sec, trk.lapTime - secB[1]]; S.sec = [];
    }
    placeAt(S.lapT); draw();
    raf = requestAnimationFrame(tick);
  }
  function play(on) { running = on; $("[data-f1play]").textContent = tr(on ? "ph_pause" : "ph_play"); if (on && !raf) { last = 0; raf = requestAnimationFrame(tick); } }
  function select(id) {
    const c = data.circuits.find((x) => x.id === id) || data.circuits[0]; P.circuit = c.id;
    trk = build(c); profile(); reset();
  }

  host.addEventListener("change", (e) => {
    if (e.target.matches("[data-f1circ]")) select(e.target.value);
    if (e.target.matches("[data-f1mult]")) P.mult = +e.target.value;
  });
  host.addEventListener("input", (e) => {
    const k = e.target.dataset.f1k; if (!k) return;
    P[k] = +e.target.value; const o = host.querySelector(`[data-f1v="${k}"]`); if (o) o.textContent = e.target.value;
    profile(); placeAt(Math.min(S.lapT, trk.lapTime)); draw();
  });
  host.addEventListener("click", (e) => {
    if (e.target.closest("[data-f1play]")) play(!running);
    if (e.target.closest("[data-f1reset]")) { play(false); reset(); }
  });

  async function load() {
    if (data) return;
    const r = await fetch(new URL("../data/f1_circuits.json", import.meta.url)); data = await r.json();
    $("[data-f1circ]").innerHTML = data.circuits.map((c) => `<option value="${c.id}">${c.loc} · ${c.name}</option>`).join("");
    ctlHTML(); select(data.circuits[0].id);
  }
  return {
    async show() { host.classList.remove("hidden"); try { await load(); draw(); } catch (err) { $(".f1Dash").textContent = String(err.message || err); } },
    hide() { play(false); host.classList.add("hidden"); },
    draw,
  };
}
