/* A health assessment made in the RGB Health app, handed over to an athlete here.
 *
 * It arrives as text in the link (#rgb=..., never sent to a server) or pasted by hand. A link can come from
 * anybody, so everything in it is checked, cut to length and escaped, and nothing is saved before the athlete
 * has been chosen and Save pressed. It is filed beside the physical assessments with `rgb` set: its nine
 * answers and phone-squat estimates are not this app's tests, so it never gets this app's score. */
import { pt } from "./profiletext.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const txt = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const num = (v, lo, hi) => (typeof v === "number" && v >= lo && v <= hi ? v : null);
const FIRST = Date.UTC(2026, 0, 1);

/** The checked result, or null when it is not one. */
export function cleanRgb(o, now = Date.now()) {
  if (!o || typeof o !== "object" || o.v !== 1) return null;
  const t = num(o.t, FIRST, now + 864e5);
  if (t == null || !Array.isArray(o.s) || o.s.length !== 3) return null;
  // null: an area left open (only in results answered in this app)
  const s = o.s.map((x) => num(x, 0, 9));
  if (s.some((x, i) => x === null && o.s[i] !== null) || (s.every((x) => x === null) && !o.m)) return null;
  const row = (a, i, n) => (Array.isArray(a) && Array.isArray(a[i]) ? [0, 1, 2].map((k) => txt(a[i][k], n)) : ["", "", ""]);
  const m = o.m && typeof o.m === "object" ? { n: num(o.m.n, 1, 50), depth: num(o.m.depth, 0, 180), load: num(o.m.load, 0, 10), power: num(o.m.power, 0, 60) } : null;
  return { v: 1, t: Math.min(t, now), h: txt(o.h, 120), p: txt(o.p, 300), s,
           k: [0, 1, 2].map((i) => row(o.k, i, 600)), r: [0, 1].map((i) => row(o.r, i, 160)),
           m: m && [m.depth, m.load, m.power].some((x) => x != null) ? m : null };
}

/** From the link, the address or the bare code. */
export function decodeRgb(text, now) {
  const m = /(?:^|#rgb=)([A-Za-z0-9_-]{40,12000})\s*$/.exec(String(text || "").trim());
  if (!m) return null;
  try {
    const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
    return cleanRgb(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))), now);
  } catch { return null; }
}

/** The record that is filed; the same result twice is the same record. `u` is when it was added here: the
 *  account sync sends what changed since last time, and the assessment itself may be older than that. */
export function rgbRecord(rgb, profile, now = Date.now()) {
  const at = new Date(rgb.t).toISOString();
  return { profile, started: at, finished: at, u: new Date(now).toISOString(), tests: {}, targets: {}, note: "RGB Health",
           recorded: [], missing: [], short: [], score: null, attendanceOnly: false, rgb };
}

/** The same assessment already on file: a report PDF only knows the day, so the link and the PDF of one result
 *  differ in time but not in day, scores and advice. */
export function sameRgb(list, rgb) {
  const key = (r) => [new Date(r.t).toDateString(), r.s, r.k.map((a) => a[2])].join("|");
  return list.find((a) => a.rgb && key(a.rgb) === key(rgb)) || null;
}

/** Import pressed again on a result already on file: it counts as brought in now. */
export const again = (a, now = Date.now()) => ({ ...a, u: new Date(now).toISOString() });

/* Bands: depth is assess.js's; load Glitsch 2022 and instrumented implants; power Campitelli (chair rise). */
const SQUAT = [["depth", "\u00b0", 100, 130, 0], ["load", "", 2, 3, 1], ["power", " W/kg", 5, 8, 1]];
/** The squat numbers alone. */
export function squatHTML(m) {
  return `<table><tbody>${SQUAT.map(([k, u, lo, hi, dp]) => `<tr><td>${esc(pt("r_" + k))}</td>
      <td style="text-align:right">${m[k] == null ? "\u2014" : m[k].toFixed(dp) + u}</td>
      <td style="text-align:right;color:var(--muted)">${lo}\u2013${hi}</td></tr>`).join("")}</tbody></table>
    <p class="note">${esc(pt("rSquatNote"))}</p>`;
}
/** One area: its bar, what was said, what goes well, what to work on, and the range. */
export function areaHTML(r, i, head = true) {
  const line = (label, v) => (v ? `<p><small>${esc(pt(label))}</small>${esc(v)}</p>` : "");
  const v = r.s[i]; if (v == null) return "";
  return `<div class="rgbArea k${i}">${head ? `<div class="rgbHead"><b>${esc(pt("rArea" + i))}</b><span>${v} / 9</span></div>` : ""}
    <i class="rgbBar"><u style="width:${Math.max(3, v / 9 * 100).toFixed(0)}%"></u></i>
    ${line("rSaid", r.k[i][0])}${line("rWell", r.k[i][1])}${line("rNext", r.k[i][2])}${
      i < 2 && r.r[i][0] ? `<p><small>${esc(r.r[i][0])}</small>${esc(r.r[i][1])}${r.r[i][2] ? ` <span class="sub">(${esc(r.r[i][2])})</span>` : ""}</p>` : ""}</div>`;
}
/** The whole result. `own`: answered in this app rather than imported. */
export function rgbReportHTML(rgb, own = false) {
  const r = cleanRgb(rgb, Infinity); if (!r) return "";
  const areas = r.s.map((_, i) => areaHTML(r, i)).join("");
  const squat = r.m ? `<div class="daybox"><div style="font-weight:600">${esc(pt("rSquat"))}</div>
    ${squatHTML(r.m)}</div>` : "";
  return `${r.h ? `<p class="rgbLead">${esc(r.h)}</p>` : ""}${r.p ? `<p class="sub">${esc(r.p)}</p>` : ""}${areas}${squat}<p class="note">${esc(pt(own ? "rOwnNote" : "rNote"))}</p>`;
}
