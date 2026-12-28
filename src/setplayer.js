/* The last set's video in the profile interface: play, pause and a time slider, with the tracked body drawn on it.
 * It is its own player, so the camera can stay on for the next set. The file never leaves the page: it is held in
 * memory and gone with the session. A recording made in the browser has no length written in it, so the length is
 * found by seeking past its end once. */
export function makeSetPlayer(host, { names, bones, label }) {
  host.innerHTML = `<div class="spPic"><video playsinline muted preload="auto"></video><canvas></canvas></div>
    <div class="spBar"><button type="button"></button><input type="range" min="0" max="1000" value="0" step="1"><span>0.0 s</span></div>`;
  const v = host.querySelector("video"), cv = host.querySelector("canvas"), g = cv.getContext("2d"),
        b = host.querySelector("button"), sl = host.querySelector("input"), tm = host.querySelector("span");
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>', STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';
  let media = null, url = "", len = 0, drag = false, raf = 0, want = null, drawn = -1;
  const paint = () => {
    const w = v.videoWidth, h = v.videoHeight; if (!w || !media) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    g.clearRect(0, 0, w, h); drawn = v.currentTime;
    const F = media.frames, t = v.currentTime * 1000; let lo = 0, hi = F.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (F[m].t < t) lo = m + 1; else hi = m; }
    const f = lo > 0 && Math.abs(F[lo - 1].t - t) < Math.abs(F[lo].t - t) ? F[lo - 1] : F[lo];
    if (f && f.lm && Math.abs(f.t - t) < 250) {
      const sx = media.size?.w ? w / media.size.w : 1, sy = media.size?.h ? h / media.size.h : 1, P = (i) => f.lm[names[i]];
      g.lineWidth = Math.max(2, w / 200); g.strokeStyle = "rgba(91,147,245,.95)"; g.beginPath();
      for (const [a, c] of bones()) { const p = P(a), q = P(c); if (p && q) { g.moveTo(p[0] * sx, p[1] * sy); g.lineTo(q[0] * sx, q[1] * sy); } }
      g.stroke();
    }
    if (!drag) sl.value = len ? Math.round(1000 * Math.min(1, v.currentTime / len)) : 0;
    tm.textContent = `${v.currentTime.toFixed(1)} s`; sl.setAttribute("aria-valuetext", tm.textContent);
  };
  const face = () => { b.innerHTML = v.paused ? PLAY : STOP; b.setAttribute("aria-label", label(v.paused ? "play" : "pause")); sl.setAttribute("aria-label", label("time")); };
  const loop = () => { raf = 0; if (v.paused) return; if (v.currentTime !== drawn) paint(); raf = requestAnimationFrame(loop); };
  // One seek at a time: a phone that gets a new one before the last is done never shows a picture.
  const seek = (t) => { if (v.seeking) { want = t; return; } want = null; v.currentTime = t; };
  v.addEventListener("seeked", () => { paint(); if (want != null) seek(want); });
  v.addEventListener("loadeddata", paint);
  v.addEventListener("play", () => { face(); if (!raf) raf = requestAnimationFrame(loop); });
  v.addEventListener("pause", () => { face(); paint(); }); v.addEventListener("ended", () => { face(); paint(); });
  v.addEventListener("loadedmetadata", () => {
    host.style.setProperty("--ar", `${v.videoWidth} / ${v.videoHeight}`); host.style.setProperty("--arn", String(v.videoWidth / v.videoHeight || 1));
    if (Number.isFinite(v.duration)) { len = v.duration; return; }
    const got = () => { if (!Number.isFinite(v.duration)) return; v.removeEventListener("durationchange", got); len = v.duration; seek(0); };
    v.addEventListener("durationchange", got); v.currentTime = 1e7;
  });
  const toggle = () => { if (v.paused) { if (len && v.currentTime >= len - 0.05) v.currentTime = 0; v.play().catch(() => {}); } else v.pause(); };
  b.onclick = toggle; host.querySelector(".spPic").onclick = toggle;
  sl.addEventListener("input", () => { drag = true; v.pause(); if (len) seek(len * sl.value / 1000); });
  sl.addEventListener("change", () => { drag = false; });
  const hide = () => { v.pause(); host.classList.add("hidden"); media = null; if (url) { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); url = ""; } };
  return {
    show(m) {
      if (!m?.file || !m.frames?.length) { hide(); return; }
      if (media === m) return;
      hide(); media = m; drawn = -1; want = null; len = m.frames[m.frames.length - 1].t / 1000; url = URL.createObjectURL(m.file); v.src = url;
      host.classList.remove("hidden"); face();
    }, hide, pause: () => v.pause(),
  };
}
