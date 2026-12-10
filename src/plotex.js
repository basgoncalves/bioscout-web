/* Plot explorer (build 323): one line chart that can switch variable (angles, moments, muscle forces),
 * pick which lines to draw, and show them as one plot, one plot per line, or stacked. Clicking a plot puts
 * a cursor there, lists every drawn line's value at that time and asks the host to move the video there.
 *
 * mountPlotExplorer(box, { t: number[], vars: { key: { label, unit, lines: [[name, number[]]] } },
 *                          onSeek(time), tr, esc }) -> { setTime(time) }   (plain SVG, no library) */
const COLORS = ["#4e8cf7", "#f08a24", "#2e9a52", "#d64b6a", "#9a6cf0", "#c9a227", "#21a5b8", "#8a8f99", "#e0662f", "#5fb34a"];

export function mountPlotExplorer(box, opt) {
  const { t, vars, onSeek } = opt, tr = opt.tr || ((k) => k), esc = opt.esc || ((s) => String(s));
  const keys = Object.keys(vars).filter((k) => vars[k] && vars[k].lines && vars[k].lines.length);
  if (!box || !t || !t.length || !keys.length) return { setTime() {} };
  const st = { v: keys[0], mode: "single", on: {}, cur: null };
  const color = (i) => COLORS[i % COLORS.length];
  const lines = () => vars[st.v].lines;
  const shown = () => lines().map((l, i) => ({ name: l[0], y: l[1], c: color(i), i })).filter((l) => st.on[st.v + "|" + l.name] !== false);
  const t0 = t[0], t1 = t[t.length - 1] || t0 + 1;
  const W = 640, PL = 46, PR = 10;
  const xOf = (x) => PL + (W - PL - PR) * (x - t0) / ((t1 - t0) || 1);
  const idxAt = (tm) => { let lo = 0, hi = t.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < tm) lo = m + 1; else hi = m; } return lo; };
  const fmt = (v) => Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);

  function panel(ls, H, stacked, title) {
    let lo = Infinity, hi = -Infinity;
    const cum = stacked ? t.map(() => 0) : null, ys = [];
    for (const l of ls) {
      let y = l.y;
      if (stacked) { y = y.map((v, k) => (cum[k] += Math.max(0, v || 0))); }
      ys.push(y);
      for (const v of y) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
    }
    if (stacked) lo = 0;
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (hi - lo < 1e-6) { hi += 1; lo -= stacked ? 0 : 1; }
    const pad = (hi - lo) * 0.06; hi += pad; if (!stacked) lo -= pad;
    const PT = title ? 16 : 6, PB = 18;
    const yOf = (v) => PT + (H - PT - PB) * (1 - (v - lo) / (hi - lo));
    let s = `<svg viewBox="0 0 ${W} ${H}" class="pxSvg" preserveAspectRatio="none" style="width:100%;height:${H}px;display:block;cursor:crosshair">`;
    if (title) s += `<text x="${PL}" y="11" font-size="11" fill="currentColor" opacity=".8">${esc(title)}</text>`;
    for (let g = 0; g <= 3; g++) { const v = lo + (hi - lo) * g / 3, y = yOf(v);
      s += `<line x1="${PL}" x2="${W - PR}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${PL - 6}" y="${y + 3}" font-size="10" text-anchor="end" fill="currentColor" opacity=".7">${fmt(v)}</text>`; }
    for (let g = 0; g <= 4; g++) { const x = t0 + (t1 - t0) * g / 4;
      s += `<text x="${xOf(x)}" y="${H - 4}" font-size="10" text-anchor="middle" fill="currentColor" opacity=".6">${x.toFixed(1)} s</text>`; }
    const step = Math.max(1, Math.floor(t.length / 900));
    ls.forEach((l, j) => {
      const y = ys[j]; let d = "";
      for (let k = 0; k < t.length; k += step) if (Number.isFinite(y[k])) d += (d ? "L" : "M") + xOf(t[k]).toFixed(1) + " " + yOf(y[k]).toFixed(1);
      if (stacked) {
        const prev = j ? ys[j - 1] : null; let b = "";
        for (let k = t.length - 1; k >= 0; k -= step) b += "L" + xOf(t[k]).toFixed(1) + " " + yOf(prev ? prev[k] : 0).toFixed(1);
        s += `<path d="${d}${b}Z" fill="${l.c}" opacity=".35"/>`;
      }
      s += `<path d="${d}" fill="none" stroke="${l.c}" stroke-width="2" data-line="${esc(l.name)}"/>`;
    });
    if (st.cur != null) { const x = xOf(st.cur); s += `<line class="pxCur" x1="${x}" x2="${x}" y1="${PT}" y2="${H - PB}" stroke="currentColor" opacity=".7" stroke-dasharray="3 3"/>`; }
    return s + "</svg>";
  }

  function readout() {
    if (st.cur == null) return `<span class="sub">${esc(tr("px_clickHint"))}</span>`;
    const k = idxAt(st.cur), u = vars[st.v].unit;
    return `<b>${t[k].toFixed(2)} s</b> · ` + shown().map((l) => `<span style="color:${l.c}">●</span> ${esc(l.name)} <b>${Number.isFinite(l.y[k]) ? fmt(l.y[k]) : "—"}</b> ${esc(u)}`).join(" · ");
  }

  function draw() {
    const ls = shown(), u = vars[st.v].unit;
    let plots;
    if (!ls.length) plots = `<p class="sub">${esc(tr("px_none"))}</p>`;
    else if (st.mode === "multi") plots = ls.map((l) => panel([l], 96, false, `${l.name} (${u})`)).join("");
    else plots = panel(ls, 230, st.mode === "stack", u);
    const chips = lines().map((l, i) => { const on = st.on[st.v + "|" + l[0]] !== false;
      return `<label class="pxChip${on ? " on" : ""}"><input type="checkbox" data-pxline="${i}"${on ? " checked" : ""}><span style="background:${color(i)}"></span>${esc(l[0])}</label>`; }).join("");
    box.innerHTML = `<div class="pxBar">
        <select data-pxvar>${keys.map((k) => `<option value="${k}"${k === st.v ? " selected" : ""}>${esc(vars[k].label)}</option>`).join("")}</select>
        <div class="pxModes" role="group">${["single", "multi", "stack"].map((m) => `<button type="button" data-pxmode="${m}" class="${st.mode === m ? "on" : ""}" aria-pressed="${st.mode === m}">${esc(tr("px_" + m))}</button>`).join("")}</div>
        <span class="pxAll"><button type="button" class="linkBtn" data-pxall="1">${esc(tr("px_all"))}</button> · <button type="button" class="linkBtn" data-pxall="0">${esc(tr("px_noneBtn"))}</button></span>
      </div><div class="pxChips">${chips}</div><div class="pxPlots">${plots}</div><p class="pxRead">${readout()}</p>`;
  }

  box.addEventListener("change", (e) => {
    if (e.target.matches("[data-pxvar]")) { st.v = e.target.value; draw(); }
    else if (e.target.matches("[data-pxline]")) { st.on[st.v + "|" + lines()[+e.target.dataset.pxline][0]] = e.target.checked; draw(); }
  });
  box.addEventListener("click", (e) => {
    const m = e.target.closest("[data-pxmode]"); if (m) { st.mode = m.dataset.pxmode; draw(); return; }
    const a = e.target.closest("[data-pxall]"); if (a) { for (const l of lines()) st.on[st.v + "|" + l[0]] = a.dataset.pxall === "1"; draw(); return; }
    const svg = e.target.closest(".pxSvg"); if (!svg) return;
    const r = svg.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width * W;
    const tm = Math.min(t1, Math.max(t0, t0 + (fx - PL) / (W - PL - PR) * (t1 - t0)));
    st.cur = t[idxAt(tm)]; draw();
    if (onSeek) onSeek(st.cur);
  });
  draw();
  return {
    setTime(tm) {   // the video moved: move the cursor without redrawing every line
      if (tm == null || tm < t0 || tm > t1 || !box.isConnected) return;
      st.cur = t[idxAt(tm)];
      for (const c of box.querySelectorAll(".pxCur")) { const x = xOf(st.cur); c.setAttribute("x1", x); c.setAttribute("x2", x); }
      if (!box.querySelector(".pxCur")) { draw(); return; }
      const p = box.querySelector(".pxRead"); if (p) p.innerHTML = readout();
    },
  };
}
