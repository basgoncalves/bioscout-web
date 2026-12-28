/**
 * metrics.js -- what an athlete chooses to count for themselves: vitamins, pages read, minutes of
 * stretching, anything with a number a day. Water and coffee stay as they are (water.js); these sit
 * under them and work the same way: a row of icons, - and +, saved on every tap.
 *
 * A metric is {id, profile, name, unit, step, goal, icon, colour, img, at}: `step` is what one tap adds,
 * `goal` the day's aim (optional), `icon` a key of ICONS or, with `img`, the athlete's own picture.
 * A day's count is {profile, m: metric id, at, v}. Pure apart from drawing strings; profiles.js stores both.
 */
import { dayKey } from "./vitals.js";

/* Drawn on a 24 grid, one closed shape first (filled when counted), then details (always lines). */
export const ICONS = {
  drop: ["M12 3 C12 3 5.5 10.5 5.5 14.8 A6.5 6.5 0 0 0 18.5 14.8 C18.5 10.5 12 3 12 3 Z"],
  pill: ["M8.2 20.2 A4.6 4.6 0 0 1 3.8 13.6 L13.6 3.8 A4.6 4.6 0 0 1 20.2 10.4 L10.4 20.2 A4.6 4.6 0 0 1 8.2 20.2 Z", "M8.8 8.7 L15.3 15.2"],
  apple: ["M12 7.5 C9.5 5.6 4.5 6.4 4.5 12 C4.5 16.5 7.5 21 10 21 C11 21 11.3 20.5 12 20.5 C12.7 20.5 13 21 14 21 C16.5 21 19.5 16.5 19.5 12 C19.5 6.4 14.5 5.6 12 7.5 Z", "M12 7.5 C12 5 13 3.4 15 3"],
  leaf: ["M4.5 19.5 C3 10 9 4 20 4 C20.5 14.5 14.5 21 6.5 18.5 Z", "M4 21 C7 15 11 11.5 15 9.5"],
  egg: ["M12 3 C8.5 3 5.5 9 5.5 13.8 A6.5 6.8 0 0 0 18.5 13.8 C18.5 9 15.5 3 12 3 Z"],
  bowl: ["M3 11 H21 C21 16 18 20 14.5 20 H9.5 C6 20 3 16 3 11 Z", "M8 7.5 C7 6.3 9 5.3 8 4 M12 7.5 C11 6.3 13 5.3 12 4 M16 7.5 C15 6.3 17 5.3 16 4"],
  shake: ["M6.5 8 H17.5 L16.3 21 H7.7 Z", "M5.5 8 H18.5 M12 8 L14 3 H17"],
  beer: ["M5 7 H15 V20.5 H5 Z", "M15 10 H18 Q20 10 20 12 V15 Q20 17 18 17 H15 M8.4 11 V16.5 M11.6 11 V16.5"],
  shoe: ["M3 8 L7.5 7 C8.5 10 11 11.5 14 12 C18 12.6 21 13.5 21 17 V18.5 H3 Z", "M9.8 10.3 L8.8 12 M12.3 11.6 L11.4 13.3"],
  dumbbell: ["M4 7.5 H8 V16.5 H4 Z M16 7.5 H20 V16.5 H16 Z", "M8 12 H16 M2 10.2 V13.8 M22 10.2 V13.8"],
  bike: ["M2.5 16 A3.7 3.7 0 1 0 9.9 16 A3.7 3.7 0 1 0 2.5 16 Z M14.1 16 A3.7 3.7 0 1 0 21.5 16 A3.7 3.7 0 1 0 14.1 16 Z", "M6.2 16 L9.6 8.6 H15 L17.8 16 M9.6 8.6 L12.5 16 L15 8.6 M8 8.6 H11 M15 8.6 L14.3 6 H16.8"],
  stretch: ["M13.7 4.6 A2.1 2.1 0 1 0 17.9 4.6 A2.1 2.1 0 1 0 13.7 4.6 Z", "M3.5 20 H21 M5 20 L11 14.5 L10 9.5 L15 9 M11 14.5 L16 16 L20 20 M10 9.5 L5 7"],
  heart: ["M12 20.5 C4 15 3 11 3 8.8 A4.8 4.8 0 0 1 12 6.6 A4.8 4.8 0 0 1 21 8.8 C21 11 20 15 12 20.5 Z"],
  breath: ["M3 9 H13.5 A2.7 2.7 0 1 0 11 5.3 M3 13 H18 A2.7 2.7 0 1 1 15.5 16.7 M3 17 H9.5 A2 2 0 1 1 7.7 19.8"],
  moon: ["M19.8 14.6 A8.6 8.6 0 1 1 9.4 4.2 A7 7 0 0 0 19.8 14.6 Z"],
  sun: ["M7.6 12 A4.4 4.4 0 1 0 16.4 12 A4.4 4.4 0 1 0 7.6 12 Z", "M12 2.5 V4.6 M12 19.4 V21.5 M2.5 12 H4.6 M19.4 12 H21.5 M5.3 5.3 L6.8 6.8 M17.2 17.2 L18.7 18.7 M18.7 5.3 L17.2 6.8 M6.8 17.2 L5.3 18.7"],
  book: ["M4 5 C7 4 10 4.4 12 6 C14 4.4 17 4 20 5 V19 C17 18 14 18.4 12 20 C10 18.4 7 18 4 19 Z", "M12 6 V20"],
  mind: ["M9.8 5.2 A2.2 2.2 0 1 0 14.2 5.2 A2.2 2.2 0 1 0 9.8 5.2 Z", "M12 8.5 V14 M12 9.5 C9 10 7.5 12.5 5.5 14.5 M12 9.5 C15 10 16.5 12.5 18.5 14.5 M4 19.5 C7 16.5 10 20 12 17 C14 20 17 16.5 20 19.5"],
  phone: ["M7 3 H17 V21 H7 Z", "M10.8 18.3 H13.2"],
  clock: ["M3.5 12 A8.5 8.5 0 1 0 20.5 12 A8.5 8.5 0 1 0 3.5 12 Z", "M12 7 V12 L15.5 14"],
  tooth: ["M7 4 C9 4 10 5 12 5 C14 5 15 4 17 4 C19.5 4 20.5 6.5 19.8 9.5 C19 13 18.3 20.5 16.2 20.5 C14.3 20.5 14.5 14.5 12 14.5 C9.5 14.5 9.7 20.5 7.8 20.5 C5.7 20.5 5 13 4.2 9.5 C3.5 6.5 4.5 4 7 4 Z"],
  flame: ["M12 2.8 C13 7 18 9 18 14.6 A6 6 0 0 1 6 14.6 C6 12 7.4 10.6 8.4 9 C9.4 10 9.6 11 10 11.6 C11.4 9.4 12.4 6.4 12 2.8 Z"],
  cold: ["M12 2.5 V21.5 M3.8 7.2 L20.2 16.8 M20.2 7.2 L3.8 16.8 M9.5 4.3 L12 6.6 L14.5 4.3 M9.5 19.7 L12 17.4 L14.5 19.7 M4 10.6 L7.3 9.3 L6.8 5.8 M20 13.4 L16.7 14.7 L17.2 18.2 M20 10.6 L16.7 9.3 L17.2 5.8 M4 13.4 L7.3 14.7 L6.8 18.2"],
  star: ["M12 3 L14.7 9 L21.2 9.6 L16.3 13.9 L17.8 20.3 L12 16.9 L6.2 20.3 L7.7 13.9 L2.8 9.6 L9.3 9 Z"],
  check: ["M4 4 H20 V20 H4 Z", "M8 12.3 L11 15.3 L16.3 9"],
};
export const ICON_KEYS = Object.keys(ICONS);
const LINES = new Set(["breath", "cold"]);        // no closed shape: counted ones are drawn heavier instead
const INSIDE = new Set(["pill", "leaf", "shoe", "book", "phone", "clock", "check", "beer"]);   // details drawn on the shape: darker, to show
export const COLOURS = ["#3d9be9", "#1fae6b", "#e9584c", "#e59a1f", "#9a6be0", "#a8693c"];
export const METRICS_MAX = 20, SLOTS = 10;

const num = (x, lo, hi) => { const v = parseFloat(String(x ?? "").replace(",", ".")); return Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 100) / 100 : null; };
/* A picture is drawn into the page, and can arrive in an imported file: only a real embedded raster passes. */
export const okImg = (s) => typeof s === "string" && s.length < 60000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(s) ? s : null;

/** A metric as it may be stored, or null when it has no name. */
export function cleanMetric(x) {
  if (!x || typeof x !== "object") return null;
  const name = String(x.name ?? "").trim().slice(0, 30), id = String(x.id ?? "");
  if (!name || !/^[\w-]{1,40}$/.test(id)) return null;
  return { id, profile: x.profile ?? null, name, unit: String(x.unit ?? "").trim().slice(0, 12), step: num(x.step, 0.01, 100000) || 1,
           goal: num(x.goal, 0.01, 1000000), icon: ICONS[x.icon] ? x.icon : "star", colour: COLOURS.includes(x.colour) ? x.colour : COLOURS[0],
           img: okImg(x.img), at: String(x.at || new Date().toISOString()), ...(x.u ? { u: x.u } : {}) };
}
export const clampValue = (v) => { const n = Math.round(+v * 100) / 100; return Number.isFinite(n) ? Math.max(0, Math.min(1000000, n)) : null; };

/** metric id -> (day -> value), for one athlete's entries. */
export function collectMetrics(log) {
  const out = new Map();
  for (const e of log || []) {
    const key = dayKey(e?.at), v = clampValue(e?.v);
    if (!key || !e.m || !v) continue;
    if (!out.has(e.m)) out.set(e.m, new Map());
    out.get(e.m).set(key, v);
  }
  return out;
}

/** How many icons the row shows and how many are filled; null when that would be more than ten. */
export function slots(m, v = 0) {
  const filled = Math.floor(v / m.step + 1e-6), want = m.goal ? Math.ceil(m.goal / m.step - 1e-6) : Math.max(5, filled);
  const n = Math.max(want, filled);
  return want > SLOTS ? null : { n: Math.min(n, SLOTS), filled: Math.min(filled, SLOTS), more: Math.max(0, filled - SLOTS) };
}
export const fmtMetric = (m, v) => `${(+v).toLocaleString([], { maximumFractionDigits: 2 })}${m.unit ? " " + m.unit : ""}`;

const attr = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function iconSVG(m, on = true) {
  if (m.img && okImg(m.img)) return `<img class="mIcon${on ? " on" : ""}" src="${m.img}" alt="" draggable="false">`;
  const [shape, ...rest] = ICONS[m.icon] || ICONS.star, line = LINES.has(m.icon);
  return `<svg class="mIcon${on ? " on" : ""}${line ? " line" : ""}" viewBox="0 0 24 24" style="--mc:${attr(m.colour)}" aria-hidden="true"><path class="shape" d="${shape}"/>${rest.map((d) => `<path class="${INSIDE.has(m.icon) ? "det" : "out"}" d="${d}"/>`).join("")}</svg>`;
}

/** One value per day over the last `n` days ending on `endKey`; over a year, the mean of each month's logged days. */
export function metricSeries(days, n, end) {
  const at = (k) => { const d = new Date(end); d.setDate(d.getDate() - k); return d; };
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const list = Array.from({ length: n }, (_, i) => { const d = at(n - 1 - i); return { d, v: days?.get(key(d)) || 0 }; });
  const logged = list.filter((x) => x.v), mean = logged.length ? logged.reduce((a, x) => a + x.v, 0) / logged.length : null;
  if (n <= 31) return { list, logged: logged.length, mean };
  const by = new Map();
  for (const x of list) { const k = `${x.d.getFullYear()}-${x.d.getMonth()}`; if (!by.has(k)) by.set(k, { d: x.d, s: 0, c: 0 }); if (x.v) { by.get(k).s += x.v; by.get(k).c++; } }
  return { list: [...by.values()].map((b) => ({ d: b.d, v: b.c ? Math.round((b.s / b.c) * 100) / 100 : 0 })), logged: logged.length, mean };
}
