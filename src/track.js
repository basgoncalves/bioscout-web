/* A walk, a run or a ride recorded with the phone's own GPS, or read from a GPX file.
 *
 * Pure: fixes in, distance, time and route out. A phone standing still wanders a few metres a second, and one bad
 * fix can jump a street away, so a fix counts only when it is accurate enough, has really moved, and was reached
 * at a speed the activity allows. A pause starts a new piece of route: nothing is added across it.
 * The finished activity goes with the other endurance records (cardio.js), its route packed as text. */
const R = 6371008.8, rad = (d) => d * Math.PI / 180;
export const KINDS = ["walk", "run", "ride"];
const TOP = { walk: 4, run: 9, ride: 25 };              // m/s: faster is a GPS jump
const WORST = 40;                                       // m: a less certain fix is left out

export function distance(a, b) {
  const p = Math.sin(rad(b[0] - a[0]) / 2), l = Math.sin(rad(b[1] - a[1]) / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(p * p + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * l * l)));
}

export function newTrack(kind, now = Date.now()) {
  return { kind: KINDS.includes(kind) ? kind : "walk", at: now, segs: [[]], metres: 0, ms: 0, since: now, last: null, odd: 0 };
}
/** Time on the move in seconds: the clock, less the pauses. */
export const seconds = (t, now = Date.now()) => Math.max(0, (t.ms + (t.since == null ? 0 : now - t.since)) / 1000);
export function pauseTrack(t, now = Date.now()) {
  if (t.since != null) { t.ms += Math.max(0, now - t.since); t.since = null; }
  return t;
}
export function resumeTrack(t, now = Date.now()) {
  if (t.since == null) { t.since = now; t.last = null; t.odd = 0; if (t.segs[t.segs.length - 1].length) t.segs.push([]); }
  return t;
}

/** One position from the phone. True when it moved the track on. */
export function addFix(t, { lat, lon, acc, time }) {
  if (t.since == null || ![lat, lon, time].every(Number.isFinite) || !(acc <= WORST)) return false;
  const seg = t.segs[t.segs.length - 1], p = [lat, lon];
  if (!t.last) { seg.push(p); t.last = { p, time }; return true; }
  const d = distance(t.last.p, p), dt = (time - t.last.time) / 1000;
  if (dt <= 0) return false;
  if (d < Math.max(5, Math.min(acc, 25) * 0.6)) return false;        // standing still
  if (d / dt > TOP[t.kind]) {
    // One jump is noise; several in a row mean the last good point was the wrong one, or a lift was taken.
    if (++t.odd >= 4) { t.segs.push([p]); t.last = { p, time }; t.odd = 0; }
    return false;
  }
  t.odd = 0; t.metres += d; seg.push(p); t.last = { p, time };
  return true;
}

/* --- the route as text: Google's polyline format, pieces separated by a space ------------------------------ */
function thin(pts, tol) {                                 // Douglas-Peucker, tolerance in metres
  if (pts.length < 3) return pts;
  const k = Math.cos(rad(pts[0][0])) * 111320, keep = new Set([0, pts.length - 1]), todo = [[0, pts.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), A = pts[a], dx = (pts[b][1] - A[1]) * k, dy = (pts[b][0] - A[0]) * 110540, len = Math.hypot(dx, dy);
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) {
      const x = (pts[i][1] - A[1]) * k, y = (pts[i][0] - A[0]) * 110540;
      const u = len ? Math.max(0, Math.min(1, (x * dx + y * dy) / (len * len))) : 0, d = Math.hypot(x - u * dx, y - u * dy);
      if (d > far) { far = d; at = i; }
    }
    if (far > tol) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep.has(i));
}
const num = (v) => { let n = v < 0 ? ~(v << 1) : v << 1, s = ""; while (n >= 32) { s += String.fromCharCode((32 | (n & 31)) + 63); n >>= 5; } return s + String.fromCharCode(n + 63); };
export function packRoute(segs, max = 800) {
  let tol = 3, out = segs.filter((s) => s.length > 1);
  if (!out.length) return "";
  let small = out.map((s) => thin(s, tol));
  while (small.reduce((n, s) => n + s.length, 0) > max && tol < 500) { tol *= 1.6; small = out.map((s) => thin(s, tol)); }
  return small.map((s) => { let a = 0, b = 0; return s.map(([lat, lon]) => { const y = Math.round(lat * 1e5), x = Math.round(lon * 1e5), t = num(y - a) + num(x - b); a = y; b = x; return t; }).join(""); }).join(" ");
}
export function unpackRoute(text) {
  return String(text || "").slice(0, 60000).split(" ").map((s) => {
    const pts = []; let i = 0, y = 0, x = 0;
    const next = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32 && i < s.length); return r & 1 ? ~(r >> 1) : r >> 1; };
    while (i < s.length) { y += next(); x += next(); if (Math.abs(y) <= 9e6 && Math.abs(x) <= 18e6) pts.push([y / 1e5, x / 1e5]); }
    return pts;
  }).filter((s) => s.length > 1);
}

/** The record that is kept with the other endurance activities. */
export function toCardio(t, profile, now = Date.now()) {
  const at = new Date(t.at).toISOString();
  return { id: "gps:" + at, at, profile, kind: t.kind, sport: { walk: "Walk", run: "Run", ride: "Ride" }[t.kind], src: "gps",
           seconds: Math.round(seconds(t, now)), metres: Math.round(t.metres), route: packRoute(t.segs) };
}

/** A GPX file (Strava, Garmin, Komoot and most watches export it): one activity, or null. */
export function parseGpx(text, profile) {
  const s = String(text); if (!/<gpx[\s>]/i.test(s)) return null;
  const segs = (s.match(/<trkseg[\s\S]*?<\/trkseg>/gi) || []).map((g) => [...g.matchAll(/<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/gi)].map((m) => {
    const at = (k) => parseFloat(new RegExp(k + '\\s*=\\s*["\']([^"\']+)').exec(m[1])?.[1]), b = m[2] || "";
    return { p: [at("lat"), at("lon")], t: Date.parse(/<time>([^<]+)/i.exec(b)?.[1]), hr: parseFloat(/<(?:\w+:)?hr>([^<]+)/i.exec(b)?.[1]) };
  }).filter((q) => Math.abs(q.p[0]) <= 90 && Math.abs(q.p[1]) <= 180));
  const all = segs.flat(), timed = all.filter((q) => Number.isFinite(q.t));
  if (all.length < 2 || timed.length < 2) return null;    // a planned route has no times: nobody has done it yet
  let metres = 0, sec = 0;
  for (const g of segs) for (let i = 1; i < g.length; i++) {
    const d = distance(g[i - 1].p, g[i].p), dt = (g[i].t - g[i - 1].t) / 1000; metres += d;
    if (dt > 0 && (dt <= 10 || d / dt > 0.4)) sec += dt;  // a long stop is not time on the move
  }
  const type = (/<type>([^<]+)/i.exec(s)?.[1] || "").toLowerCase(), v = sec ? metres / sec : 0;
  const kind = /rid|cycl|bik|^1$/.test(type) ? "ride" : /run|^9$/.test(type) ? "run" : /walk|hik|^10$/.test(type) ? "walk" : v > 5.5 ? "ride" : v > 2.2 ? "run" : "walk";
  const hr = all.map((q) => q.hr).filter((x) => x > 30 && x < 250), at = new Date(timed[0].t).toISOString();
  return { id: "gpx:" + at, at, profile, kind, sport: { walk: "Walk", run: "Run", ride: "Ride" }[kind], src: "gpx", seconds: Math.round(sec), metres: Math.round(metres),
           route: packRoute(segs.map((g) => g.map((q) => q.p))), ...(hr.length ? { avgHr: Math.round(hr.reduce((a, b) => a + b, 0) / hr.length) } : {}) };
}

/* --- the map: OpenStreetMap squares behind the line, drawn as one SVG -------------------------------------- */
const world = ([lat, lon], z) => { const n = 256 * 2 ** z, s = Math.sin(rad(Math.max(-85, Math.min(85, lat)))); return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
export function mapSVG(segs, { w = 400, h = 260, label = "", live = false } = {}) {
  const all = segs.flat(); if (!all.length) return "";
  let z = 17, box;
  for (; z >= 1; z--) {
    const q = all.map((p) => world(p, z)), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
    box = [xs.reduce((a, b) => Math.min(a, b)), ys.reduce((a, b) => Math.min(a, b)), xs.reduce((a, b) => Math.max(a, b)), ys.reduce((a, b) => Math.max(a, b))];
    if (box[2] - box[0] <= w - 48 && box[3] - box[1] <= h - 48) break;
  }
  const ox = (box[0] + box[2] - w) / 2, oy = (box[1] + box[3] - h) / 2, n = 2 ** z, tiles = [];
  for (let x = Math.floor(ox / 256); x * 256 < ox + w; x++) for (let y = Math.floor(oy / 256); y * 256 < oy + h; y++)
    if (y >= 0 && y < n) tiles.push(`<image href="https://tile.openstreetmap.org/${z}/${((x % n) + n) % n}/${y}.png" x="${(x * 256 - ox).toFixed(1)}" y="${(y * 256 - oy).toFixed(1)}" width="256.5" height="256.5"/>`);
  const at = (p) => { const q = world(p, z); return [(q[0] - ox).toFixed(1), (q[1] - oy).toFixed(1)]; };
  const lines = segs.filter((s) => s.length > 1).map((s) => s.map((p) => at(p).join(",")).join(" "));
  const dot = (p, c) => { const [x, y] = at(p); return `<circle cx="${x}" cy="${y}" r="7" fill="${c}" stroke="#fff" stroke-width="3"/>`; };
  return `<svg class="routeMap" viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}"><rect width="${w}" height="${h}" fill="#dfe5e3"/>${tiles.join("")}${
    ["#fff", "#e0442e"].map((c, i) => lines.map((l) => `<polyline points="${l}" fill="none" stroke="${c}" stroke-width="${i ? 4.5 : 8}" stroke-linejoin="round" stroke-linecap="round"/>`).join("")).join("")}${
    dot(all[0], "#12805c")}${all.length > 1 || live ? dot(all[all.length - 1], live ? "#2f6bff" : "#111") : ""}</svg>`;
}
