/**
 * bfclip.js -- the stick figure that shows how to be measured for body fat: walk back from the phone, face it with the
 * arms away from the body, turn sideways with the arms down. Drawn as SVG from a time, so there is no video to load and
 * the words under it can be in any language. Pure: clipAt(t) is a string; playClip() puts it on the page.
 */
export const STEPS = [3.4, 3.2, 3.6];                 // seconds: walk back, front, side
export const CLIP_LEN = STEPS.reduce((a, b) => a + b, 0);
const ease = (x) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
const n = (v) => v.toFixed(1);
const line = (...p) => `<path d="M${p.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}"/>`;

/** The figure, 100 units tall, feet at (x, y). turn: 0 faces us, 1 sideways; arm: degrees away from the body;
 *  step: -1..1, how far the legs are apart in a walk; dir: which way it faces when sideways. */
export function figure({ x, y, s = 1, turn = 0, arm = 12, step = 0, dir = -1 }) {
  const c = Math.cos(turn * Math.PI / 2), k = Math.sin(turn * Math.PI / 2), P = (dx, dy) => [x + dx * s, y - dy * s];
  const sh = 13 * c, hip = 7 * c, a = arm * Math.PI / 180, out = [];
  for (const side of [-1, 1]) {
    const foot = side * (9 * c + 15 * step * k), knee = side * (8 * c + 8 * step * k) + dir * 2 * k;
    out.push(line(P(side * hip, 46), P(knee, 25), P(foot, 3), P(foot + side * 4 * c + dir * 9 * k, 1)));
    const ex = side * (sh + Math.sin(a) * 17 * c) - side * dir * 5 * step * k, hx = side * (sh + Math.sin(a) * 33 * c) - side * 11 * step * k * dir + dir * 3 * k;
    out.push(line(P(side * sh, 77), P(ex, 77 - Math.cos(a) * 17), P(hx, 77 - Math.cos(a) * 33)));
  }
  const [hx, hy] = P(0, 92);
  return `<g class="fig" style="stroke-width:${n(6.5 * s)}">${out.join("")}${line(P(-sh, 77), P(sh, 77), P(hip, 46), P(-hip, 46), P(-sh, 77))}
    <circle cx="${n(hx)}" cy="${n(hy)}" r="${n(8.5 * s)}"/>${k > 0.3 ? `<path d="M${n(hx + dir * 8.5 * s)} ${n(hy)}l${n(dir * 4 * k * s)} ${n(2 * s)}"/>` : ""}</g>`;
}
const frame = (on) => { const [a, b, c, d] = [98, 14, 222, 166], q = 14;
  return `<path class="frm${on ? " on" : ""}" d="M${a} ${b + q}V${b}H${a + q}M${c - q} ${b}H${c}V${b + q}M${c} ${d - q}V${d}H${c - q}M${a + q} ${d}H${a}V${d - q}"/>`; };
const flash = (u) => (u > 0 && u < 1 ? `<rect class="fl" x="98" y="14" width="124" height="152" rx="6" style="opacity:${n(0.9 * (1 - u))}"/>` : "");

/** Which of the three steps the clip is in at t, and how far into it (0..1). */
export function stepAt(t) {
  let u = ((t % CLIP_LEN) + CLIP_LEN) % CLIP_LEN;
  for (let i = 0; i < STEPS.length; i++) { if (u < STEPS[i]) return { i, u: u / STEPS[i] }; u -= STEPS[i]; }
  return { i: 0, u: 0 };
}
export function clipAt(t) {
  const { i, u } = stepAt(t);
  let body;
  if (i === 0) {
    const go = ease(u / 0.72), x = 92 + 148 * go, walk = u < 0.72 ? Math.sin(go * Math.PI * 7) : 0;
    body = `<path class="gnd" d="M20 158H300"/><g class="ph"><path d="M52 158V104M40 158H64"/><rect x="45" y="76" width="14" height="28" rx="3"/></g>
      ${figure({ x, y: 156, s: 1.18, turn: 1, arm: 0, step: walk, dir: -1 })}
      <path class="dst" d="M64 172H${n(Math.max(70, x - 4))}"/>${u > 0.6 ? `<text x="${n((64 + x) / 2)}" y="168" style="opacity:${n(ease((u - 0.6) / 0.15))}">2–3 m</text>` : ""}`;
  } else if (i === 1) {
    body = `${frame(u > 0.55)}${figure({ x: 160, y: 158, s: 1.32, turn: 0, arm: 10 + 34 * ease(u / 0.35) })}${flash((u - 0.7) / 0.2)}`;
  } else {
    const turn = ease(u / 0.4);
    body = `${frame(u > 0.6)}${figure({ x: 160, y: 158, s: 1.32, turn, arm: 44 - 44 * turn })}${flash((u - 0.74) / 0.18)}`;
  }
  return `<svg viewBox="0 0 320 180" aria-hidden="true">${body}</svg>`;
}
/** One still pose for the camera screen: "front" or "side". */
export const poseSVG = (which) => `<svg viewBox="100 10 120 160" aria-hidden="true">${figure({ x: 160, y: 158, s: 1.32, turn: which === "side" ? 1 : 0, arm: which === "side" ? 0 : 44 })}</svg>`;

/** Plays in `box` and calls onStep(i) when the step changes; returns stop(). Without motion: one still per step. */
export function playClip(box, onStep) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, t0 = performance.now();
  let raf = 0, last = -1, at = -1e9;
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (now - at < 32) return; at = now;
    const t = (now - t0) / 1000, { i } = stepAt(t);
    if (i !== last) { last = i; onStep?.(i); if (calm) box.innerHTML = clipAt(STEPS.slice(0, i).reduce((a, b) => a + b, 0) + STEPS[i] * 0.66); }
    if (!calm) box.innerHTML = clipAt(t);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}
